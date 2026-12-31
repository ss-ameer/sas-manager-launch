import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 1. Node shims before importing services that touch browser globals
const storageMap = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, value: string) => storageMap.set(key, String(value)),
    removeItem: (key: string) => storageMap.delete(key),
    clear: () => storageMap.clear()
  };
}
if (typeof globalThis.window === 'undefined') {
  (globalThis as any).window = {
    localStorage: globalThis.localStorage,
    indexedDB: undefined,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
}

import { QuotationRepository } from '../repositories/QuotationRepository';
import { resolveRevisionNumber } from '../../utils/quotationHydrationHelpers';
import { resolveLineItemSignedTotal } from '../../utils/optionalTotals';
import { buildQuotationTokenMap } from '../../utils/quotationTokenResolver';
import {
  mergeRehydratedLineItemBlobs,
  mergeRehydratedAttachmentsBlobs
} from '../../utils/blobRehydrationMerge';
import type { Quotation } from '../../types';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(err);
  }
}

async function runSuite() {
  console.log('\n================================================');
  console.log('Running Phase 1 Batch 2 Data Integrity Tests');
  console.log('================================================\n');

  const runTag = `b2_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // ------------------------------------------------------------------
  // (a) Finding #1: financial_totals sync & top-level total precedence
  // ------------------------------------------------------------------
  console.log('Group A: Stale financial_totals Sync & Top-Level Totals Precedence');

  await test('updateQuotation automatically rebuilds financial_totals (including taxable_amount = subtotal + freight)', async () => {
    const capturedUpdates: Array<{ id: string; payload: any }> = [];
    QuotationRepository.setRemoteWriteHooksForTests({
      setDoc: async () => {},
      updateDoc: async (_col, id, payload) => {
        capturedUpdates.push({ id, payload });
      }
    });

    try {
      const created = await QuotationRepository.createQuotation(
        {
          workspace_id: `ws_${runTag}`,
          enquiry_id: `enq_${runTag}_1`,
          quote_number: `QT-${runTag}-01`,
          formatted_quote_ref: `QT-${runTag}-01`,
          currency: 'AED',
          tax_mode: 'taxes_extra',
          tax_rate_percent: 5,
          freight_amount: 200,
          line_items: [
            {
              id: 'li_1',
              item_name: 'Centrifugal Pump',
              description: 'Centrifugal Pump',
              quantity: 1,
              unit: 'No.',
              unit_price: 1000,
              total_price: 1000,
              line_total: 1000
            }
          ]
        }
      );

      // Simulate an enquiry sync updating top-level subtotal/tax/grand_total/freight without financial_totals
      const updated = await QuotationRepository.updateQuotation(created.id!, {
        subtotal: 2500,
        freight_amount: 300,
        tax_amount: 140,
        grand_total: 2940
      });

      assert.ok(updated, 'Expected updated quotation');
      assert.equal(updated!.subtotal, 2500);
      assert.equal(updated!.freight_amount, 300);
      assert.equal(updated!.tax_amount, 140);
      assert.equal(updated!.grand_total, 2940);
      assert.ok(updated!.financial_totals, 'financial_totals should be rebuilt');
      assert.equal(updated!.financial_totals!.subtotal, 2500);
      assert.equal(
        updated!.financial_totals!.taxable_amount,
        2800,
        'taxable_amount must equal roundCurrency(subtotal + freight)'
      );
      assert.equal(updated!.financial_totals!.tax_amount, 140);
      assert.equal(updated!.financial_totals!.grand_total, 2940);

      assert.equal(capturedUpdates.length, 1);
      assert.equal(capturedUpdates[0].payload.financial_totals.taxable_amount, 2800);
      assert.equal(capturedUpdates[0].payload.financial_totals.grand_total, 2940);
    } finally {
      QuotationRepository.setRemoteWriteHooksForTests(null);
    }
  });

  await test('saveQuotation sets financial_totals.taxable_amount = roundCurrency(subtotal + freight)', async () => {
    QuotationRepository.setRemoteWriteHooksForTests({
      setDoc: async () => {},
      updateDoc: async () => {}
    });
    try {
      const saved = await QuotationRepository.saveQuotation({
        id: `q_save_${runTag}`,
        workspace_id: `ws_${runTag}`,
        enquiry_id: `enq_${runTag}_2`,
        quote_number: `QT-${runTag}-02`,
        formatted_quote_ref: `QT-${runTag}-02`,
        revision_number: 1,
        status: 'Draft',
        currency: 'AED',
        tax_mode: 'taxes_extra',
        tax_rate_percent: 5,
        subtotal: 4000,
        freight_amount: 250.5,
        tax_amount: 212.53,
        grand_total: 4463.03,
        line_items: []
      } as Quotation);

      assert.equal(saved.financial_totals?.subtotal, 4000);
      assert.equal(saved.financial_totals?.taxable_amount, 4250.5);
      assert.equal(saved.financial_totals?.tax_amount, 212.53);
      assert.equal(saved.financial_totals?.grand_total, 4463.03);
    } finally {
      QuotationRepository.setRemoteWriteHooksForTests(null);
    }
  });

  await test('buildQuotationTokenMap prefers canonical top-level totals over stale nested financial_totals', () => {
    const tokens = buildQuotationTokenMap({
      quotation: {
        id: 'q_tok_1',
        currency: 'AED',
        tax_mode: 'taxes_extra',
        tax_rate_percent: 5,
        subtotal: 5000,
        tax_amount: 250,
        grand_total: 5250,
        financial_totals: {
          subtotal: 1000,
          total_discount: 0,
          taxable_amount: 1000,
          tax_amount: 50,
          grand_total: 1050
        },
        line_items: []
      } as any
    });

    assert.equal(tokens.subtotal, 'AED 5,000.00');
    assert.equal(tokens.vat_amount, 'AED 250.00');
    assert.equal(tokens.grand_total, 'AED 5,250.00');
    assert.ok(
      tokens.amount_in_words.toLowerCase().includes('five thousand two hundred'),
      `Expected amount_in_words to match 5,250, got: ${tokens.amount_in_words}`
    );
  });

  // ------------------------------------------------------------------
  // (b) Finding #4: resolveRevisionNumber preserves R0 (0) vs R1 (1)
  // ------------------------------------------------------------------
  console.log('\nGroup B: Nullish/Finite-Safe resolveRevisionNumber (R0 vs R1)');

  await test('resolveRevisionNumber preserves 0 while defaulting undefined/null/NaN to 1', () => {
    assert.equal(resolveRevisionNumber(0), 0);
    assert.equal(resolveRevisionNumber(1), 1);
    assert.equal(resolveRevisionNumber(4), 4);
    assert.equal(resolveRevisionNumber(undefined), 1);
    assert.equal(resolveRevisionNumber(null), 1);
    assert.equal(resolveRevisionNumber(Number.NaN), 1);
    assert.equal(resolveRevisionNumber(Number.POSITIVE_INFINITY), 1);
    assert.equal(resolveRevisionNumber('0' as any), 1);
    assert.equal(resolveRevisionNumber(undefined, 0), 0);
  });

  await test('R0 and R1 stay distinct in byRev deduplication and R0 clones cleanly to R1', () => {
    const r0 = {
      id: 'q_r0',
      document_type: 'quotation',
      revision_number: 0,
      status: 'Superseded',
      quote_number: 'QT-100',
      formatted_quote_ref: 'QT-100'
    } as Quotation;
    const r1 = {
      id: 'q_r1',
      document_type: 'quotation',
      revision_number: 1,
      status: 'Draft',
      quote_number: 'QT-100',
      formatted_quote_ref: 'QT-100-R1'
    } as Quotation;

    const byRev = new Map<number, Quotation>();
    for (const q of [r1, r0]) {
      byRev.set(resolveRevisionNumber(q.revision_number), q);
    }

    assert.equal(byRev.size, 2, 'R0 and R1 must not collide in byRev map');
    assert.equal(byRev.get(0)?.id, 'q_r0');
    assert.equal(byRev.get(1)?.id, 'q_r1');

    const sorted = Array.from(byRev.values()).sort(
      (a, b) => resolveRevisionNumber(a.revision_number) - resolveRevisionNumber(b.revision_number)
    );
    assert.deepEqual(
      sorted.map((q) => resolveRevisionNumber(q.revision_number)),
      [0, 1]
    );

    const clonedFromR0 = QuotationRepository.cloneQuotationAsNextRevision(r0, [r0]);
    assert.equal(clonedFromR0.revision_number, 1, 'Cloning R0 must produce R1');
  });

  // ------------------------------------------------------------------
  // (c) Finding #5: 0%-rated quotation renders 0% (not 5%)
  // ------------------------------------------------------------------
  console.log('\nGroup C: 0%-Rated Quotation VAT Labels');

  await test('0% tax_rate_percent resolves as 0% (not 5%) in tokens and QuotationDocument totals labels', () => {
    const tokensExtra = buildQuotationTokenMap({
      quotation: {
        id: 'q_vat0_1',
        currency: 'AED',
        tax_mode: 'taxes_extra',
        tax_rate_percent: 0,
        subtotal: 1000,
        tax_amount: 0,
        grand_total: 1000,
        line_items: []
      } as any
    });
    assert.equal(tokensExtra.tax_rate, '0%');
    assert.equal(tokensExtra.vat_mode, '0% Standard VAT');

    const tokensIncl = buildQuotationTokenMap({
      quotation: {
        id: 'q_vat0_2',
        currency: 'AED',
        tax_mode: 'tax_calculated',
        tax_rate_percent: 0,
        subtotal: 1000,
        tax_amount: 0,
        grand_total: 1000,
        line_items: []
      } as any
    });
    assert.equal(tokensIncl.tax_rate, '0%');
    assert.equal(tokensIncl.vat_mode, 'VAT Inclusive (0%)');

    const docSource = fs.readFileSync(
      path.resolve('src/components/quotations/QuotationDocument.tsx'),
      'utf8'
    );
    assert.equal(
      /quotation\.tax_rate_percent\s*\|\|\s*5/.test(docSource),
      false,
      'QuotationDocument.tsx must not contain falsy-zero quotation.tax_rate_percent || 5 fallbacks'
    );
    assert.ok(
      docSource.includes('`VAT (${taxRate}%)`'),
      'QuotationDocument.tsx totals VAT label must interpolate nullish-safe taxRate'
    );
    assert.ok(
      docSource.includes('`VAT (${taxRate}% Extra as Applicable)`'),
      'QuotationDocument.tsx vat_excluded_extra label must interpolate nullish-safe taxRate'
    );
  });

  // ------------------------------------------------------------------
  // (d) Finding #9: Composite sets, quantity: 0, and docToQuotation VAT modes
  // ------------------------------------------------------------------
  console.log('\nGroup D: Composite Set Rollups, Explicit quantity: 0 & docToQuotation VAT Modes');

  await test('resolveLineItemSignedTotal & calculateTotals roll up itemized composite sets consistently', () => {
    const compositeItem = {
      id: 'comp_1',
      item_name: 'Booster Pump Assembly',
      quantity: 2,
      unit_price: 0,
      total_price: 0,
      package_pricing_mode: 'itemized' as const,
      sub_components: [
        { id: 'sc_1', item_name: 'Main Pump', quantity: 1, unit: 'No.', unit_price: 1200, total_price: 1200 },
        { id: 'sc_2', item_name: 'Control Panel', quantity: 1, unit: 'No.', unit_price: 300, total_price: 300 },
        {
          id: 'sc_3',
          item_name: 'Included Gaskets',
          quantity: 1,
          unit: 'Set',
          unit_price: 50,
          total_price: 50,
          is_included_accessory: true
        }
      ]
    };

    // Sub-components (excl. included accessory) = 1200 + 300 = 1500; parent qty 2 => 3000
    assert.equal(resolveLineItemSignedTotal(compositeItem), 3000);

    const totals = QuotationRepository.calculateTotals([compositeItem], 0, 'taxes_extra', 5);
    assert.equal(totals.subtotal, 3000);
    assert.equal(totals.tax_amount, 150);
    assert.equal(totals.grand_total, 3150);
  });

  await test('explicit quantity: 0 yields 0 for both regular and itemized composite items', () => {
    const zeroRegular = {
      id: 'li_zero_reg',
      item_name: 'Optional Spare Seal',
      quantity: 0,
      unit_price: 450
    };
    assert.equal(resolveLineItemSignedTotal(zeroRegular), 0);

    const zeroComposite = {
      id: 'li_zero_comp',
      item_name: 'Zero-Qty Kit',
      quantity: 0,
      unit_price: 0,
      total_price: 0,
      package_pricing_mode: 'itemized' as const,
      sub_components: [
        { id: 'sc_z1', item_name: 'Valve', quantity: 1, unit: 'No.', unit_price: 600, total_price: 600 }
      ]
    };
    assert.equal(resolveLineItemSignedTotal(zeroComposite), 0);

    const totals = QuotationRepository.calculateTotals(
      [
        zeroRegular,
        zeroComposite,
        { id: 'li_active', item_name: 'Active Item', quantity: 2, unit_price: 500 }
      ],
      0,
      'taxes_extra',
      5
    );
    assert.equal(totals.subtotal, 1000);
    assert.equal(totals.grand_total, 1050);
  });

  await test('docToQuotation fallback grand_total does NOT double-add VAT on tax_calculated or vat_excluded_extra', () => {
    const inclusiveQuote = QuotationRepository.docToQuotation('q_incl', {
      workspace_id: 'ws_1',
      document_type: 'quotation',
      tax_mode: 'tax_calculated',
      tax_rate_percent: 5,
      subtotal: 1050,
      freight_amount: 0,
      tax_amount: 50,
      grand_total: 0,
      line_items: []
    });
    assert.equal(
      inclusiveQuote.grand_total,
      1050,
      'tax_calculated fallback must not add embedded tax_amount again'
    );

    const extraExcludedQuote = QuotationRepository.docToQuotation('q_excl_extra', {
      workspace_id: 'ws_1',
      document_type: 'quotation',
      tax_mode: 'vat_excluded_extra',
      tax_rate_percent: 5,
      subtotal: 2000,
      freight_amount: 100,
      tax_amount: 105,
      grand_total: 0,
      line_items: []
    });
    assert.equal(
      extraExcludedQuote.grand_total,
      2100,
      'vat_excluded_extra fallback must not add VAT into numerical grand_total'
    );

    const taxesExtraQuote = QuotationRepository.docToQuotation('q_taxes_extra', {
      workspace_id: 'ws_1',
      document_type: 'quotation',
      tax_mode: 'taxes_extra',
      tax_rate_percent: 5,
      subtotal: 2000,
      freight_amount: 100,
      tax_amount: 105,
      grand_total: 0,
      line_items: []
    });
    assert.equal(
      taxesExtraQuote.grand_total,
      2205,
      'taxes_extra fallback must add tax_amount on top of subtotal + freight'
    );
  });

  // ------------------------------------------------------------------
  // (e) Finding #7: Non-destructive blob rehydration merge preserves user edits
  // ------------------------------------------------------------------
  console.log('\nGroup E: Non-Destructive Async Blob Rehydration Merge');

  await test('mergeRehydratedLineItemBlobs and mergeRehydratedAttachmentsBlobs preserve concurrent user edits', () => {
    const editedLineItems = [
      {
        id: 'li_edit_1',
        item_name: 'User Renamed Pump',
        unit_price: 9999,
        image_storage_key: 'blob_key_1',
        image_url: ''
      }
    ];
    const staleRehydratedItems = [
      {
        id: 'li_edit_1',
        item_name: 'Old Snapshot Pump',
        unit_price: 1000,
        image_storage_key: 'blob_key_1',
        image_url: 'data:image/png;base64,ABC'
      }
    ];

    const mergedItems = mergeRehydratedLineItemBlobs(editedLineItems, staleRehydratedItems);
    assert.equal(mergedItems[0].item_name, 'User Renamed Pump');
    assert.equal(mergedItems[0].unit_price, 9999);
    assert.equal(mergedItems[0].image_url, 'data:image/png;base64,ABC');

    // User deleted att_2 before async attachment resolution completed
    const currentAttachments = [
      { id: 'att_1', name: 'RFQ.pdf', storageKey: 'att_key_1', url: '' }
    ];
    const resolvedAttachments = [
      { id: 'att_1', name: 'RFQ.pdf', storageKey: 'att_key_1', url: 'blob:rfq-1' },
      { id: 'att_2', name: 'Deleted.pdf', storageKey: 'att_key_2', url: 'blob:del-2' }
    ];
    const mergedAtts = mergeRehydratedAttachmentsBlobs(currentAttachments, resolvedAttachments);
    assert.equal(mergedAtts.length, 1, 'Deleted attachment must not be resurrected');
    assert.equal(mergedAtts[0].url, 'blob:rfq-1');
  });

  console.log('\n------------------------------------------------');
  console.log(`Batch 2 Data Integrity Tests: ${passed} passed, ${failed} failed`);
  console.log('------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
