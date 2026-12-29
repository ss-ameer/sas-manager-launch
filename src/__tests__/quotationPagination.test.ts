/**
 * Unit Test Suite for Track EXP-3:
 * - Multi-part `PART N:` section header height estimation & auto-pagination accounting
 * - Orphan-header protection for both simple items and composite BOM sets
 * - Single-part quotation pagination invariance
 * - `resolvePdfFilename` sanitization, 120-char max-length cap, and fallback behavior
 *
 * Execute via `npx tsx src/__tests__/quotationPagination.test.ts`.
 */

import assert from 'node:assert/strict';
import { splitLineItemsIntoChunks } from '../components/quotations/QuotationDocument';
import {
  estimateSectionHeaderHeightMm,
  computeSectionSubtotals,
  resolveSectionHeaderForItem
} from '../utils/quotationEngine';
import {
  resolvePdfFilename,
  MAX_PDF_FILENAME_LENGTH
} from '../utils/quotationTokenResolver';
import type { QuotationLineItem } from '../types';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`        ${err?.message || err}`);
  }
}

function makeSimpleItem(
  idx: number,
  overrides: Partial<QuotationLineItem> = {}
): QuotationLineItem {
  return {
    id: `item_${idx}`,
    item_name: `Standard Valve Assembly ${idx}`,
    description: `Industrial stainless steel control valve unit ${idx}`,
    quantity: 2,
    unit: 'Nos',
    unit_price: 500,
    total_price: 1000,
    ...overrides
  };
}

console.log('Running quotationPagination.test.ts (Track EXP-3)...');

test('estimateSectionHeaderHeightMm returns 0 for null/undefined and positive height for PART headers', () => {
  assert.equal(estimateSectionHeaderHeightMm(null), 0);
  assert.equal(estimateSectionHeaderHeightMm(undefined), 0);

  const h1 = estimateSectionHeaderHeightMm({ partNumber: 1, label: 'ELECTRICAL WORKS' }, 1.0);
  assert.ok(h1 >= 8 && h1 <= 10, `Expected single-line header ~8.5mm, got ${h1}`);

  const hScaled = estimateSectionHeaderHeightMm(
    { partNumber: 1, label: 'ELECTRICAL WORKS' },
    1.18
  );
  assert.ok(hScaled > h1, `Expected larger font scale (${hScaled}) > standard (${h1})`);

  const longLabel =
    'SUPPLY, INSTALLATION, TESTING AND COMMISSIONING OF HIGH-VOLTAGE SWITCHGEAR PANELS AND TRANSFORMER SUBSTATION EQUIPMENT';
  const hWrapped = estimateSectionHeaderHeightMm({ partNumber: 2, label: longLabel }, 1.0);
  assert.ok(
    hWrapped > h1 + 3.5,
    `Expected wrapped section header (${hWrapped}) to account for multiple lines vs ${h1}`
  );
});

test('Single-part quotations remain invariant (zero section header overhead)', () => {
  const untaggedItems = Array.from({ length: 6 }, (_, i) => makeSimpleItem(i + 1));
  const singleSectionItems = Array.from({ length: 6 }, (_, i) =>
    makeSimpleItem(i + 1, { section: 'General Supply' })
  );

  const chunksUntagged = splitLineItemsIntoChunks(untaggedItems, { autoPaginate: true });
  const chunksSingle = splitLineItemsIntoChunks(singleSectionItems, { autoPaginate: true });

  assert.equal(chunksUntagged.length, chunksSingle.length);
  assert.equal(chunksUntagged[0].estimatedHeightMm, chunksSingle[0].estimatedHeightMm);
  assert.equal(chunksUntagged[0].items.length, chunksSingle[0].items.length);
});

test('Multi-part quotations include PART N section header heights in estimatedHeightMm', () => {
  const singlePart = [
    makeSimpleItem(1),
    makeSimpleItem(2),
    makeSimpleItem(3),
    makeSimpleItem(4)
  ];
  const multiPart = [
    makeSimpleItem(1, { section: 'Mechanical Works' }),
    makeSimpleItem(2, { section: 'Mechanical Works' }),
    makeSimpleItem(3, { section: 'Electrical Works' }),
    makeSimpleItem(4, { section: 'Electrical Works' })
  ];

  const singleChunks = splitLineItemsIntoChunks(singlePart, { autoPaginate: true });
  const multiChunks = splitLineItemsIntoChunks(multiPart, { autoPaginate: true });

  assert.equal(singleChunks.length, 1);
  assert.equal(multiChunks.length, 1);

  const expectedDelta =
    estimateSectionHeaderHeightMm({ partNumber: 1, label: 'Mechanical Works' }, 1.0) +
    estimateSectionHeaderHeightMm({ partNumber: 2, label: 'Electrical Works' }, 1.0);

  const actualDelta = Number(
    (multiChunks[0].estimatedHeightMm - singleChunks[0].estimatedHeightMm).toFixed(2)
  );
  assert.equal(
    actualDelta,
    Number(expectedDelta.toFixed(2)),
    `Expected multi-part height delta ${expectedDelta}mm, got ${actualDelta}mm`
  );
});

test('Orphan-header protection pushes PART 2 header + first item together to chunk 2 when sheet 1 is nearly full', () => {
  // Build enough PART 1 items to fill sheet 1 close to its 172mm budget, then transition to PART 2
  // First measure a single item height via chunking
  const probe = splitLineItemsIntoChunks([makeSimpleItem(1)], { autoPaginate: true });
  const singleItemH = probe[0].estimatedHeightMm;
  assert.ok(singleItemH > 0);

  // Use preTableOverheadMm so sheet 1 budget is exact: 172 - preTableOverheadMm
  // Place 3 items in PART 1 (plus PART 1 header) and leave space for 1 item WITHOUT PART 2 header,
  // but NOT enough space for PART 2 header + item 4.
  const part1HeaderH = estimateSectionHeaderHeightMm(
    { partNumber: 1, label: 'PART ONE SCOPE' },
    1.0
  );
  const part2HeaderH = estimateSectionHeaderHeightMm(
    { partNumber: 2, label: 'PART TWO SCOPE' },
    1.0
  );
  const usedByPart1 = part1HeaderH + 3 * singleItemH;
  // Target budget = usedByPart1 + singleItemH + 2mm (fits item 4 alone, does NOT fit part2HeaderH + item 4)
  const targetBudget = usedByPart1 + singleItemH + 2;
  const preTableOverheadMm = Math.max(0, 172 - targetBudget);

  // Control: same 4 items WITHOUT multi-part section transition fit on 1 sheet
  const singlePartItems = [1, 2, 3, 4].map((n) => makeSimpleItem(n));
  const controlChunks = splitLineItemsIntoChunks(singlePartItems, {
    autoPaginate: true,
    preTableOverheadMm
  });
  assert.equal(
    controlChunks.length,
    1,
    `Control single-part items should fit on 1 sheet (height ${controlChunks[0].estimatedHeightMm} vs budget ${172 - preTableOverheadMm})`
  );

  // Multi-part: item 4 introduces PART 2 header -> exceeds sheet 1 budget -> moves to chunk 2
  const multiPartItems = [
    makeSimpleItem(1, { section: 'PART ONE SCOPE' }),
    makeSimpleItem(2, { section: 'PART ONE SCOPE' }),
    makeSimpleItem(3, { section: 'PART ONE SCOPE' }),
    makeSimpleItem(4, { section: 'PART TWO SCOPE' }),
    makeSimpleItem(5, { section: 'PART TWO SCOPE' })
  ];
  const multiChunks = splitLineItemsIntoChunks(multiPartItems, {
    autoPaginate: true,
    preTableOverheadMm
  });

  assert.equal(multiChunks.length, 2, 'PART 2 transition should push onto chunk 2');
  assert.equal(multiChunks[0].items.length, 3, 'Chunk 1 should hold only the 3 PART 1 items');
  assert.equal(
    multiChunks[1].items[0].section,
    'PART TWO SCOPE',
    'Chunk 2 should start with the first item of PART 2 (header + first item kept together)'
  );
  assert.ok(
    multiChunks[0].estimatedHeightMm <= 172 - preTableOverheadMm + 0.01,
    `Chunk 1 estimatedHeightMm (${multiChunks[0].estimatedHeightMm}) must not exceed budget (${172 - preTableOverheadMm})`
  );

  // Verify resolveSectionHeaderForItem renders PART 2 header on chunk 2's first item
  const summary = computeSectionSubtotals(multiPartItems);
  const headerOnChunk2FirstItem = resolveSectionHeaderForItem(
    multiChunks[1].items[0],
    multiChunks[0].items[multiChunks[0].items.length - 1],
    summary
  );
  assert.equal(headerOnChunk2FirstItem?.partNumber, 2);
  assert.equal(headerOnChunk2FirstItem?.label, 'PART TWO SCOPE');
});

test('Composite BOM Set starting a new PART section accounts for PART header in orphan-free guard', () => {
  const bomSetItem = makeSimpleItem(3, {
    section: 'HVAC Systems',
    item_name: 'Chiller Plant Package',
    sub_components: [
      { id: 's1', item_name: 'Primary Chiller Unit', quantity: 1, unit: 'Nos', unit_price: 0, total_price: 0 },
      { id: 's2', item_name: 'Chilled Water Pump', quantity: 2, unit: 'Nos', unit_price: 0, total_price: 0 }
    ]
  });

  const probeSimple = splitLineItemsIntoChunks([makeSimpleItem(1)], { autoPaginate: true });
  const simpleH = probeSimple[0].estimatedHeightMm;

  const part1H = estimateSectionHeaderHeightMm({ partNumber: 1, label: 'Plumbing' }, 1.0);
  const part2H = estimateSectionHeaderHeightMm({ partNumber: 2, label: 'HVAC Systems' }, 1.0);

  // Measure the BOM set alone (parent + first sub + reserve)
  const probeBom = splitLineItemsIntoChunks([bomSetItem], { autoPaginate: true });
  const bomTotalH = probeBom[0].estimatedHeightMm;

  // Set sheet 1 budget so 2 simple items + part1H + bomTotalH fits WITHOUT part2H,
  // but overflows WITH part2H (pushing the whole BOM set + PART 2 header to sheet 2).
  const budgetWithoutPart2 = part1H + 2 * simpleH + bomTotalH - 1;
  const preTableOverheadMm = Math.max(0, 172 - budgetWithoutPart2);

  const items = [
    makeSimpleItem(1, { section: 'Plumbing' }),
    makeSimpleItem(2, { section: 'Plumbing' }),
    bomSetItem
  ];

  const chunks = splitLineItemsIntoChunks(items, {
    autoPaginate: true,
    preTableOverheadMm
  });

  assert.ok(chunks.length >= 2, 'BOM set starting PART 2 should break cleanly to sheet 2');
  assert.equal(chunks[0].items.length, 2, 'Sheet 1 should contain only the 2 Plumbing items');
  assert.equal(
    chunks[1].items[0].id,
    bomSetItem.id,
    'Sheet 2 should start with the PART 2 BOM set and its PART 2 header'
  );
  assert.equal(
    chunks[1].items[0].isCompositeContinuation,
    false,
    'BOM set should start fresh on sheet 2 rather than splitting its parent header from sub 1.1'
  );
  assert.ok(part2H > 0);
});

test('resolvePdfFilename sanitizes illegal characters, collapses separators, and preserves fallback', () => {
  const clean = resolvePdfFilename('@QuoteNo - @ClientName / @ProjectName', {
    quotation: {
      quote_number: 'QT/2026:001',
      client_name: 'Al Futtaim * Trading? LLC',
      subject: 'Phase <1> | "Main" Tower'
    } as any
  });
  assert.ok(!/[/\\:*?"<>|]/.test(clean), `Illegal chars remained in "${clean}"`);
  assert.ok(!/--|__|\s{2,}/.test(clean), `Repeated separators remained in "${clean}"`);

  const fallback = resolvePdfFilename('///:::???***   ___---...', {
    quotation: {} as any
  });
  assert.equal(fallback, 'Quotation_Proposal');
});

test('resolvePdfFilename enforces 120-character max-length cap and trims trailing punctuation', () => {
  assert.equal(MAX_PDF_FILENAME_LENGTH, 120);

  const veryLongProject = `${'A'.repeat(110)} - ${'B'.repeat(80)}`;
  const resolved = resolvePdfFilename('@QuoteNo_@ProjectName', {
    quotation: {
      quote_number: 'QT-2026-0099',
      subject: veryLongProject
    } as any
  });

  assert.ok(
    resolved.length <= MAX_PDF_FILENAME_LENGTH,
    `Expected length <= ${MAX_PDF_FILENAME_LENGTH}, got ${resolved.length}: "${resolved}"`
  );
  assert.ok(
    !/[._\-\s]$/.test(resolved),
    `Truncated filename must not end with trailing separator: "${resolved}"`
  );

  // Boundary case where character 120 lands on a separator after collapsing
  const separatorAtBoundary = `${'X'.repeat(119)}_TRAILING_TEXT`;
  const resolvedBoundary = resolvePdfFilename(separatorAtBoundary, {
    quotation: {} as any
  });
  assert.equal(resolvedBoundary, 'X'.repeat(119));
  assert.ok(resolvedBoundary.length <= MAX_PDF_FILENAME_LENGTH);
});

console.log(`\nquotationPagination.test.ts: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
