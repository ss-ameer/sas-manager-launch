import assert from 'node:assert/strict';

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

import { importWorkspaceData } from '../SyncEngine';
import { QuotationRepository } from '../repositories/QuotationRepository';
import { ProcurementRepository } from '../repositories/ProcurementRepository';
import {
  claimNextEnquirySequence,
  setSequenceTransactionRunnerForTests,
  clearSequenceCountersCacheForTests,
  getSequencePeriodKey
} from '../enquirySequences';
import { isTerminalCloudWriteError, OperationType } from '../../firebase';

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

function makeTerminalError(code: string, message: string) {
  const err = new Error(message) as any;
  err.name = 'TerminalCloudWriteError';
  err.isTerminalCloudError = true;
  err.code = code;
  err.operationType = OperationType.WRITE;
  err.path = 'quotations/test';
  return err;
}

async function runSuite() {
  console.log('\n================================================');
  console.log('Running Phase 1 Batch 1 Data Integrity Tests');
  console.log('================================================\n');

  const runTag = `b1_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  // ------------------------------------------------------------------
  // (a) Finding #2: SyncEngine.importWorkspaceData pre-wipe validation
  // ------------------------------------------------------------------
  console.log('Group A: SyncEngine.importWorkspaceData Validation & Partial Failure Reporting');

  await test('replace mode aborts BEFORE any Firestore reads/deletes when payload is empty', async () => {
    const getDocsCalls: string[] = [];
    const deleteCalls: string[] = [];
    const setCalls: string[] = [];

    await assert.rejects(
      () =>
        importWorkspaceData(
          `ws_${runTag}`,
          { data: {} },
          'replace',
          undefined,
          {
            getDocs: (async (col: string) => {
              getDocsCalls.push(col);
              return { empty: false, docs: [{ id: 'existing_1' }] } as any;
            }) as any,
            deleteDoc: (async (col: string, id: string) => {
              deleteCalls.push(`${col}/${id}`);
              return true;
            }) as any,
            setDoc: (async (col: string, id: string) => {
              setCalls.push(`${col}/${id}`);
              return null;
            }) as any
          }
        ),
      /0 restorable records/i
    );

    assert.equal(getDocsCalls.length, 0, 'Must not query collections for deletion on empty payload');
    assert.equal(deleteCalls.length, 0, 'Must not delete any documents when payload is empty');
    assert.equal(setCalls.length, 0, 'Must not write any documents when payload is empty');
  });

  await test('replace mode aborts BEFORE any deletes when payload or collection shape is malformed', async () => {
    let deleteCount = 0;
    const mockDeps = {
      getDocs: (async () => ({ empty: false, docs: [{ id: 'doc_1' }] }) as any) as any,
      deleteDoc: (async () => {
        deleteCount += 1;
        return true;
      }) as any,
      setDoc: (async () => null) as any
    };

    // 1. Non-object root payload
    await assert.rejects(
      () => importWorkspaceData(`ws_${runTag}`, null, 'replace', undefined, mockDeps),
      /Invalid workspace backup payload/i
    );

    // 2. Collection is not an array
    await assert.rejects(
      () =>
        importWorkspaceData(
          `ws_${runTag}`,
          { data: { companies: { notAnArray: true } } },
          'replace',
          undefined,
          mockDeps
        ),
      /must be an array/i
    );

    // 3. Collection contains a non-object primitive record
    await assert.rejects(
      () =>
        importWorkspaceData(
          `ws_${runTag}`,
          { data: { companies: [{ id: 'c1', name: 'Ok' }, 'corrupted_entry'] } },
          'replace',
          undefined,
          mockDeps
        ),
      /malformed record/i
    );

    assert.equal(deleteCount, 0, 'Zero deletes must happen across all malformed payload attempts');
  });

  await test('reports partial write failures cleanly with success: false and failed record details', async () => {
    const writtenIds: string[] = [];

    const result = await importWorkspaceData(
      `ws_${runTag}`,
      {
        data: {
          companies: [
            { id: 'comp_ok', name: 'Good Corp' },
            { id: 'comp_bad', name: 'Oversized Corp' }
          ],
          enquiries: [{ id: 'enq_ok', subject: 'RO Plant' }]
        }
      },
      'merge',
      undefined,
      {
        setDoc: (async (col: string, id: string) => {
          if (id === 'comp_bad') {
            throw new Error('Document exceeds 1MB limit');
          }
          writtenIds.push(`${col}/${id}`);
          return null;
        }) as any
      }
    );

    assert.equal(result.success, false, 'Result must report success: false on partial write failures');
    assert.equal(result.totalFailed, 1);
    assert.equal(result.importedCounts.companies, 1);
    assert.equal(result.importedCounts.enquiries, 1);
    assert.equal(result.failedCounts.companies, 1);
    assert.equal(result.failedRecords.length, 1);
    assert.equal(result.failedRecords[0].collection, 'companies');
    assert.equal(result.failedRecords[0].id, 'comp_bad');
    assert.match(result.failedRecords[0].error, /1MB limit/i);
    assert.deepEqual(writtenIds, ['companies/comp_ok', 'enquiries/enq_ok']);
  });

  // ------------------------------------------------------------------
  // (b) Finding #3: QuotationRepository write order & terminal errors
  // ------------------------------------------------------------------
  console.log('\nGroup B: QuotationRepository Revision Write Order & Terminal Cloud Errors');

  await test('createRevision persists child revision BEFORE marking parent Superseded', async () => {
    const wsId = `ws_rev_order_${runTag}`;
    const callOrder: string[] = [];

    try {
      const parent = await QuotationRepository.createQuotation({
        workspace_id: wsId,
        workspaceId: wsId,
        enquiry_id: `enq_order_${runTag}`,
        quote_number: 'QT-2026-9001',
        status: 'Sent',
        line_items: [{ item_name: 'Pump', description: 'Industrial booster pump', quantity: 1, unit: 'pcs', unit_price: 1000, total_price: 1000 }],
        subtotal: 1000,
        tax_mode: 'taxes_extra',
        tax_rate_percent: 5,
        tax_amount: 50,
        grand_total: 1050
      });

      QuotationRepository.setRemoteWriteHooksForTests({
        setDoc: (async (_col: string, id: string) => {
          callOrder.push(`setDoc:${id}`);
          return null;
        }) as any,
        updateDoc: (async (_col: string, id: string) => {
          callOrder.push(`updateDoc:${id}`);
          return null;
        }) as any
      });

      const child = await QuotationRepository.createRevision(parent.id!);
      assert.equal(callOrder.length, 2);
      assert.equal(callOrder[0], `setDoc:${child.id}`, 'Child revision setDoc MUST run first');
      assert.equal(callOrder[1], `updateDoc:${parent.id}`, 'Parent Superseded updateDoc MUST run second');
    } finally {
      QuotationRepository.setRemoteWriteHooksForTests(null);
    }
  });

  await test('createRevision aborts and does NOT supersede parent when child write fails with terminal error', async () => {
    const wsId = `ws_rev_abort_${runTag}`;
    let parentUpdateCalled = false;

    try {
      const parent = await QuotationRepository.createQuotation({
        workspace_id: wsId,
        workspaceId: wsId,
        enquiry_id: `enq_abort_${runTag}`,
        quote_number: 'QT-2026-9002',
        status: 'Sent',
        line_items: [{ item_name: 'Valve', description: 'SS316 control valve', quantity: 2, unit: 'pcs', unit_price: 500, total_price: 1000 }],
        subtotal: 1000,
        tax_mode: 'taxes_extra',
        tax_rate_percent: 5,
        tax_amount: 50,
        grand_total: 1050
      });

      QuotationRepository.setRemoteWriteHooksForTests({
        setDoc: (async () => {
          throw makeTerminalError('document-size-exceeded', 'Document exceeds 1MB limit');
        }) as any,
        updateDoc: (async () => {
          parentUpdateCalled = true;
          return null;
        }) as any
      });

      await assert.rejects(
        () => QuotationRepository.createRevision(parent.id!),
        (err: any) => isTerminalCloudWriteError(err) && err.code === 'document-size-exceeded'
      );

      assert.equal(parentUpdateCalled, false, 'Parent must NEVER be marked Superseded when child write fails');
      const reloadedParent = await QuotationRepository.getQuotationById(parent.id!);
      assert.equal(reloadedParent?.status, 'Sent', 'Local parent status must remain Sent');
    } finally {
      QuotationRepository.setRemoteWriteHooksForTests(null);
    }
  });

  await test('terminal cloud errors propagate from saveQuotation/updateQuotation while non-terminal offline errors degrade locally', async () => {
    const wsId = `ws_term_${runTag}`;
    try {
      // 1. Non-terminal offline error should NOT throw (preserves local fallback)
      QuotationRepository.setRemoteWriteHooksForTests({
        setDoc: (async () => {
          throw new Error('offline transient failure');
        }) as any,
        updateDoc: (async () => {
          throw new Error('offline transient failure');
        }) as any
      });

      const offlineCreated = await QuotationRepository.createQuotation({
        workspace_id: wsId,
        workspaceId: wsId,
        enquiry_id: `enq_off_${runTag}`,
        quote_number: 'QT-2026-9003',
        status: 'Draft',
        line_items: [{ item_name: 'Sensor', description: 'Pressure transmitter', quantity: 1, unit: 'pcs', unit_price: 200, total_price: 200 }],
        subtotal: 200,
        tax_mode: 'taxes_extra',
        tax_rate_percent: 5,
        tax_amount: 10,
        grand_total: 210
      });
      assert.ok(offlineCreated.id, 'Offline fallback must still persist and return quotation');

      // 2. Terminal permission-denied error MUST propagate out of saveQuotation & updateQuotation
      QuotationRepository.setRemoteWriteHooksForTests({
        setDoc: (async () => {
          throw makeTerminalError('permission-denied', 'Missing or insufficient permissions');
        }) as any,
        updateDoc: (async () => {
          throw makeTerminalError('invalid-argument', 'Invalid document field');
        }) as any
      });

      await assert.rejects(
        () => QuotationRepository.saveQuotation(offlineCreated),
        (err: any) => isTerminalCloudWriteError(err) && err.code === 'permission-denied'
      );

      await assert.rejects(
        () => QuotationRepository.updateQuotation(offlineCreated.id!, { status: 'Sent' }),
        (err: any) => isTerminalCloudWriteError(err) && err.code === 'invalid-argument'
      );
    } finally {
      QuotationRepository.setRemoteWriteHooksForTests(null);
    }
  });

  // ------------------------------------------------------------------
  // (c) Finding #6: ProcurementRepository multi-currency AED bill + USD PV
  // ------------------------------------------------------------------
  console.log('\nGroup C: ProcurementRepository Foreign-Currency Payment Voucher on AED Bill');

  await test('paying an AED bill (exRate=1) with a direct USD PV (exRate=3.6725) settles full balance to 0 / paid', async () => {
    const wsId = `ws_proc_fx_${runTag}`;

    const aedBill = await ProcurementRepository.saveSupplierBill({
      workspace_id: wsId,
      bill_number: `BILL-AED-${runTag}`,
      vendor_invoice_no: `INV-USD-PAY-${runTag}`,
      supplier_id: 'vend_001',
      vendor_company_id: 'vend_001',
      supplier_name: 'Global Membranes Inc.',
      vendor_name: 'Global Membranes Inc.',
      currency: 'AED',
      exchange_rate: 1,
      subtotal: 36725,
      tax_rate_percent: 0,
      tax_amount: 0,
      grand_total: 36725,
      line_items: []
    });

    await QuotationRepository.createQuotation({
      workspace_id: wsId,
      workspaceId: wsId,
      document_type: 'payment_voucher',
      quote_number: `PV-USD-${runTag}`,
      formatted_quote_ref: `PV-USD-${runTag}`,
      currency: 'USD',
      status: 'Sent',
      line_items: [],
      subtotal: 10000,
      tax_mode: 'tax_exempt',
      tax_rate_percent: 0,
      tax_amount: 0,
      grand_total: 10000,
      payment_voucher_metadata: {
        voucher_ref: `PV-USD-${runTag}`,
        vendor_invoice_no: `INV-USD-PAY-${runTag}`,
        vendor_company_id: 'vend_001',
        payee_name: 'Global Membranes Inc.',
        currency: 'USD',
        exchange_rate: 3.6725,
        amount_paid: 10000
      } as any
    });

    const updatedBills = await ProcurementRepository.recalculateWorkspaceSupplierBillBalances(wsId);
    const target = updatedBills.find((b) => b.id === aedBill.id);

    assert.ok(target, 'Recalculated AED bill must be returned');
    assert.equal(target.amount_paid, 36725, 'USD 10,000 * 3.6725 must credit AED 36,725');
    assert.equal(target.balance_due, 0, 'Balance due must be 0');
    assert.equal(target.payment_status, 'paid', 'Payment status must be paid');
  });

  await test('paying a USD bill (exRate=3.6725) with a direct AED PV (exRate=1) still settles balance to 0 / paid', async () => {
    const wsId = `ws_proc_fx_rev_${runTag}`;

    const usdBill = await ProcurementRepository.saveSupplierBill({
      workspace_id: wsId,
      bill_number: `BILL-USD-${runTag}`,
      vendor_invoice_no: `INV-AED-PAY-${runTag}`,
      supplier_id: 'vend_002',
      vendor_company_id: 'vend_002',
      supplier_name: 'Euro Valves GmbH',
      vendor_name: 'Euro Valves GmbH',
      currency: 'USD',
      exchange_rate: 3.6725,
      subtotal: 10000,
      tax_rate_percent: 0,
      tax_amount: 0,
      grand_total: 10000,
      line_items: []
    });

    await QuotationRepository.createQuotation({
      workspace_id: wsId,
      workspaceId: wsId,
      document_type: 'payment_voucher',
      quote_number: `PV-AED-${runTag}`,
      formatted_quote_ref: `PV-AED-${runTag}`,
      currency: 'AED',
      status: 'Sent',
      line_items: [],
      subtotal: 36725,
      tax_mode: 'tax_exempt',
      tax_rate_percent: 0,
      tax_amount: 0,
      grand_total: 36725,
      payment_voucher_metadata: {
        voucher_ref: `PV-AED-${runTag}`,
        vendor_invoice_no: `INV-AED-PAY-${runTag}`,
        vendor_company_id: 'vend_002',
        payee_name: 'Euro Valves GmbH',
        currency: 'AED',
        exchange_rate: 1,
        amount_paid: 36725
      } as any
    });

    const updatedBills = await ProcurementRepository.recalculateWorkspaceSupplierBillBalances(wsId);
    const target = updatedBills.find((b) => b.id === usdBill.id);

    assert.ok(target, 'Recalculated USD bill must be returned');
    assert.equal(target.amount_paid, 10000, 'AED 36,725 / 3.6725 must credit USD 10,000');
    assert.equal(target.balance_due, 0);
    assert.equal(target.payment_status, 'paid');
  });

  // ------------------------------------------------------------------
  // (d) Finding #8: enquirySequences atomic transaction & offline fallback
  // ------------------------------------------------------------------
  console.log('\nGroup D: claimNextEnquirySequence Atomic Transaction & Offline Fallback');

  await test('online atomic transaction reads live server counter before writing and ignores stale local cache', async () => {
    const wsId = `ws_seq_tx_${runTag}`;
    const fixedDate = new Date('2026-12-15T10:00:00.000Z');
    const periodKey = getSequencePeriodKey('monthly', fixedDate);

    // Seed a STALE local cache stuck at sn=5, seq=105
    globalThis.localStorage.setItem(
      `sas_seq_counters_${wsId}`,
      JSON.stringify({
        prefix: 'AVENTURA',
        pattern: '{PREFIX}/{MM}/{YYYY}/{SEQ}',
        resetCadence: 'monthly',
        lastSnNumber: 5,
        sequences: { [periodKey]: 105 },
        updatedAt: fixedDate.toISOString(),
        updatedBy: 'stale_user'
      })
    );
    globalThis.localStorage.setItem(
      `sas_seq_counters_fetched_at_${wsId}`,
      String(Date.now())
    );

    // Live server state is already ahead at sn=12, seq=112
    let serverDoc: any = {
      prefix: 'AVENTURA',
      pattern: '{PREFIX}/{MM}/{YYYY}/{SEQ}',
      resetCadence: 'monthly',
      lastSnNumber: 12,
      sequences: { [periodKey]: 112 },
      updatedAt: fixedDate.toISOString(),
      updatedBy: 'rep_a'
    };
    const txOps: string[] = [];

    try {
      setSequenceTransactionRunnerForTests(
        async (updateFn) => {
          return await updateFn({
            get: async () => {
              txOps.push('get');
              return { exists: () => Boolean(serverDoc), data: () => ({ ...serverDoc, sequences: { ...serverDoc.sequences } }) };
            },
            set: (_ref, data) => {
              txOps.push('set');
              serverDoc = { ...serverDoc, ...data };
            }
          });
        },
        { forceOnlineAuth: true }
      );

      const claim1 = await claimNextEnquirySequence(wsId, 'SA', 'rep_b', fixedDate);
      const claim2 = await claimNextEnquirySequence(wsId, 'SA', 'rep_c', fixedDate);

      assert.deepEqual(txOps, ['get', 'set', 'get', 'set'], 'Every transaction must read strictly before writing');
      assert.equal(claim1.sn, 13, 'Must increment live server counter (12 -> 13), ignoring stale cache (5)');
      assert.equal(claim1.sequence, 113);
      assert.equal(claim1.quoteRef, 'AVENTURA/12/2026/113');

      assert.equal(claim2.sn, 14, 'Second atomic claim must increment to 14');
      assert.equal(claim2.sequence, 114);
      assert.equal(claim2.quoteRef, 'AVENTURA/12/2026/114');
    } finally {
      setSequenceTransactionRunnerForTests(null);
      clearSequenceCountersCacheForTests(wsId);
    }
  });

  await test('falls back gracefully to cached sequence claim when transaction throws unavailable/offline error', async () => {
    const wsId = `ws_seq_fb_${runTag}`;
    const fixedDate = new Date('2026-12-15T10:00:00.000Z');
    const periodKey = getSequencePeriodKey('monthly', fixedDate);

    globalThis.localStorage.setItem(
      `sas_seq_counters_${wsId}`,
      JSON.stringify({
        prefix: 'ANRW',
        pattern: '{PREFIX}/{MM}/{YYYY}/{SEQ}',
        resetCadence: 'monthly',
        lastSnNumber: 20,
        sequences: { [periodKey]: 220 },
        updatedAt: fixedDate.toISOString(),
        updatedBy: 'cached_user'
      })
    );
    globalThis.localStorage.setItem(
      `sas_seq_counters_fetched_at_${wsId}`,
      String(Date.now())
    );

    let txAttempted = false;
    try {
      setSequenceTransactionRunnerForTests(
        async () => {
          txAttempted = true;
          const err: any = new Error('Firestore backend unavailable');
          err.code = 'unavailable';
          throw err;
        },
        { forceOnlineAuth: true }
      );

      const fallbackClaim = await claimNextEnquirySequence(wsId, 'MK', 'rep_offline', fixedDate);
      assert.equal(txAttempted, true, 'Online path must attempt transaction first');
      assert.equal(fallbackClaim.sn, 21, 'Fallback must increment from cached lastSnNumber (20 -> 21)');
      assert.equal(fallbackClaim.sequence, 221);
      assert.equal(fallbackClaim.quoteRef, 'ANRW/12/2026/221');
    } finally {
      setSequenceTransactionRunnerForTests(null);
      clearSequenceCountersCacheForTests(wsId);
    }
  });

  console.log('\n================================================');
  console.log(`Batch 1 Results: ${passed} passed, ${failed} failed`);
  console.log('================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
