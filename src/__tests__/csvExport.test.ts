import assert from 'node:assert/strict';
import {
  UTF8_BOM,
  sanitizeCsvCell,
  serializeCsv,
  parseCsvRfc4180,
  stripFormulaGuard,
  detectDelimitedSeparator,
  detectEnquiryImportColumns,
  sanitizeFilenamePart
} from '../utils/csvExport';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(err);
  }
}

console.log('Running csvExport unit tests...');

test('serializeCsv prepends UTF-8 BOM and joins rows with RFC 4180 CRLF', () => {
  const csv = serializeCsv(['Name', 'City'], [['Acme', 'Dubai'], ['Beta', 'Abu Dhabi']]);
  assert.equal(csv.startsWith(UTF8_BOM), true);
  assert.equal(csv.slice(1), 'Name,City\r\nAcme,Dubai\r\nBeta,Abu Dhabi');
});

test('sanitizeCsvCell handles null, undefined, commas, internal quotes, newlines, and leading/trailing whitespace', () => {
  assert.equal(sanitizeCsvCell(null), '');
  assert.equal(sanitizeCsvCell(undefined), '');
  assert.equal(sanitizeCsvCell('Plain'), 'Plain');
  assert.equal(sanitizeCsvCell('Dubai, UAE'), '"Dubai, UAE"');
  assert.equal(sanitizeCsvCell('Pipe 2" Sch 80'), '"Pipe 2"" Sch 80"');
  assert.equal(sanitizeCsvCell('Line 1\r\nLine 2'), '"Line 1\nLine 2"');
  assert.equal(sanitizeCsvCell('Line 1\nLine 2'), '"Line 1\nLine 2"');
  assert.equal(sanitizeCsvCell(' leading'), '" leading"');
  assert.equal(sanitizeCsvCell('trailing '), '"trailing "');
});

test('sanitizeCsvCell neutralizes formula injection (=, +, -, @, \\t, \\r) without emitting unescaped =', () => {
  const triggers = [
    '=CMD|\' /C calc\'!A0',
    '=SUM(A1:A10)',
    '+1+1',
    '+971 50 123 4567',
    '-2+3',
    '@SUM(1+1)',
    '\t=1+1',
    '\r=1+1'
  ];

  for (const payload of triggers) {
    const cell = sanitizeCsvCell(payload);
    // Unwrap quotes if quoted to inspect actual cell content
    const unquoted = cell.startsWith('"') && cell.endsWith('"')
      ? cell.slice(1, -1).replace(/""/g, '"')
      : cell;
    assert.equal(unquoted.startsWith("'"), true, `Expected leading single-quote guard for: ${JSON.stringify(payload)}`);
    assert.equal(cell.startsWith('='), false, `Must never emit unescaped '=' for: ${JSON.stringify(payload)}`);
  }
});

test('sanitizeCsvCell preserveLeadingPlus option allows safe phone while still blocking dangerous + formulas', () => {
  assert.equal(sanitizeCsvCell('+971 50 123 4567', { preserveLeadingPlus: true }), '+971 50 123 4567');
  assert.equal(sanitizeCsvCell('+cmd|\' /C calc\'!A0', { preserveLeadingPlus: true }), "'+cmd|' /C calc'!A0");
  assert.equal(sanitizeCsvCell('+1+1', { preserveLeadingPlus: true }), "'+1+1");
  assert.equal(sanitizeCsvCell('=1+1', { preserveLeadingPlus: true }), "'=1+1");
});

test('sanitizeCsvCell preserves #, %, and & characters intact without URI truncation', () => {
  const raw = 'Unit #4 — 100% SS316L & EPDM Seals';
  const csv = serializeCsv(['Item'], [[raw]]);
  assert.equal(csv.includes(raw), true);
  const parsed = parseCsvRfc4180(csv);
  assert.equal(parsed[1][0], raw);
});

test('stripFormulaGuard strips leading apostrophe ONLY before formula triggers', () => {
  assert.equal(stripFormulaGuard("'+971 50 123 4567"), '+971 50 123 4567');
  assert.equal(stripFormulaGuard("'=SUM(A1:A2)"), '=SUM(A1:A2)');
  assert.equal(stripFormulaGuard("'-100"), '-100');
  assert.equal(stripFormulaGuard("'@handle"), '@handle');
  assert.equal(stripFormulaGuard("'\tindented"), '\tindented');
  assert.equal(stripFormulaGuard("'\rleadingCR"), '\rleadingCR');

  // Ordinary apostrophes must remain untouched
  assert.equal(stripFormulaGuard("O'Brien"), "O'Brien");
  assert.equal(stripFormulaGuard("'QuotedTitle"), "'QuotedTitle");
  assert.equal(stripFormulaGuard('Plain Text'), 'Plain Text');
});

test('round-trip serializeCsv -> parseCsvRfc4180 + stripFormulaGuard preserves Arabic, UAE phone, 15-digit TRN, and multi-line descriptions', () => {
  const headers = ['Company Name', 'Phone', 'UAE TRN', 'Item Description', 'Notes'];
  const originalRows = [
    [
      'شركة الإمارات للمياه ذ.م.م',
      '+971 50 123 4567',
      '100239485700003',
      '550 CMD SWRO Plant\nIncl. "Grade-A" Membrane #1 & 100% FAT\nWith 2" Valve',
      'Delivery: 4–6 weeks, Ex-Works Jebel Ali'
    ],
    [
      "O'Brien & Sons, LLC",
      '+971 4 888 9999',
      '100456789012345',
      'Booster Pump Set\r\n2x 15kW VFD — 50% Duty / 50% Standby',
      'PO #8841 & 5% VAT'
    ]
  ];

  const csv = serializeCsv(headers, originalRows);
  assert.equal(csv.startsWith(UTF8_BOM), true);

  const parsed = parseCsvRfc4180(csv).map((row) => row.map(stripFormulaGuard));
  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed[0], headers);
  assert.deepEqual(parsed[1], originalRows[0]);
  assert.deepEqual(parsed[2], [
    "O'Brien & Sons, LLC",
    '+971 4 888 9999',
    '100456789012345',
    'Booster Pump Set\n2x 15kW VFD — 50% Duty / 50% Standby',
    'PO #8841 & 5% VAT'
  ]);
});

test('parseCsvRfc4180 strips BOM, handles trailing newlines without phantom rows, and supports TSV delimiter', () => {
  const csvWithTrailingNewline = `${UTF8_BOM}A,B,C\r\n1,"two,2","three""3"""\r\n`;
  const rows = parseCsvRfc4180(csvWithTrailingNewline);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ['A', 'B', 'C']);
  assert.deepEqual(rows[1], ['1', 'two,2', 'three"3"']);

  const tsv = 'S/N\tQuote Ref No\tClient Company\n101\tQ-2026-101\t"Multi\nLine Client"';
  assert.equal(detectDelimitedSeparator(tsv), '\t');
  const tsvRows = parseCsvRfc4180(tsv, '\t');
  assert.equal(tsvRows.length, 2);
  assert.deepEqual(tsvRows[1], ['101', 'Q-2026-101', 'Multi\nLine Client']);
});

test('detectDelimitedSeparator ignores tabs inside quoted CSV cells', () => {
  const csvWithQuotedTab = serializeCsv(['Name', 'Note'], [['Alpha', '\tTabbed note']]);
  assert.equal(detectDelimitedSeparator(csvWithQuotedTab), ',');
});

test('detectEnquiryImportColumns maps Flattened & Summary exported headers without ambiguous overwrites', () => {
  const flattenedHeaders = [
    'S/N',
    'Quote Ref No',
    'Revision No',
    'Enquiry Date',
    'Target Order Date',
    'Next Followup Date',
    'Client Company',
    'Company Phone',
    'Primary Contact Name',
    'Primary Contact Email',
    'Primary Contact Phone',
    'Country',
    'Project Location',
    'Sales Person',
    'Status',
    'Enquiry Source',
    'Subject / Title',
    'Client Ref Code',
    'Item #',
    'Part / Section',
    'Option',
    'SKU',
    'Brand / Make',
    'Product Type',
    'Item Description',
    'Qty',
    'Unit',
    'Unit Price (AED)',
    'Item Total (AED)',
    'Lead Time Note',
    'Total Quoted Value (AED)',
    'Currency',
    'Lump Sum Quote',
    'Invoice / PO No',
    'Payment Status',
    'Scope Notes & Remarks',
    'Attachments Count'
  ];

  const mapped = detectEnquiryImportColumns(flattenedHeaders);
  assert.equal(mapped.sn, 0);
  assert.equal(mapped.quote_ref, 1);
  assert.equal(mapped.date, 3);
  assert.equal(mapped.client, 6);
  assert.equal(mapped.sales_person, 13);
  assert.equal(mapped.status, 14);
  assert.equal(mapped.value, 30);
});

test('sanitizeFilenamePart strips forbidden characters, control chars, collapses spaces, and enforces maxLength', () => {
  assert.equal(sanitizeFilenamePart('Dubai / Abu Dhabi: Q1*2026?'), 'Dubai_Abu_Dhabi_Q12026');
  assert.equal(sanitizeFilenamePart('..\\..\\secret<script>|"\x00\x1f'), 'secretscript');
  assert.equal(sanitizeFilenamePart('   ///   ', 'Fallback'), 'Fallback');
  assert.equal(sanitizeFilenamePart('Very_Long_Company_Directory_Export_Filter_Name_Exceeding_Cap', 'All', 20).length <= 20, true);
  assert.equal(sanitizeFilenamePart('Alpha   Beta\tGamma', 'Export', 12), 'Alpha_Beta_G');
});

console.log(`csvExport tests complete: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
