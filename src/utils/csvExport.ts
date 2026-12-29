/**
 * Canonical RFC 4180 CSV serialization, parsing, formula-injection hardening,
 * and safe filename sanitization utilities.
 *
 * Pure TypeScript module (zero React or DOM imports) so it can be reused across
 * client components, services, and Node unit tests.
 */

export const UTF8_BOM = '\uFEFF';

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const FORMULA_GUARDED_RE = /^'[=+\-@\t\r]/;
const SAFE_LEADING_PLUS_PHONE_RE = /^\+\d[\d\s()]*$/;

export interface SanitizeCsvCellOptions {
  /**
   * When true, a safe international phone number starting with `+` containing
   * only digits, spaces, and parentheses (no operators or formula tokens) is
   * left without a leading `'` guard. Defaults to `false` (always guard `+`).
   */
  preserveLeadingPlus?: boolean;
}

/**
 * Sanitizes and formats a single value as an RFC 4180 CSV cell.
 * - Converts `null` and `undefined` to empty string `""`.
 * - Normalizes CRLF (`\r\n`) to `\n` safely without bypassing leading-CR checks.
 * - Neutralizes spreadsheet formula injection for leading `=`, `+`, `-`, `@`, `\t`, `\r`
 *   by prefixing with `'` (never emits unescaped `=`).
 * - Wraps in RFC 4180 double quotes (with internal `"` doubled as `""`) whenever
 *   the cell contains `,`, `"`, `\n`, `\r`, or leading/trailing whitespace.
 */
export function sanitizeCsvCell(
  value: unknown,
  options?: SanitizeCsvCellOptions
): string {
  if (value === null || value === undefined) return '';

  let str = String(value);

  // Neutralize formula triggers BEFORE normalizing CRLF so leading `\r` is always caught.
  if (FORMULA_TRIGGER_RE.test(str)) {
    const allowSafePlus =
      Boolean(options?.preserveLeadingPlus) &&
      str.startsWith('+') &&
      SAFE_LEADING_PLUS_PHONE_RE.test(str);

    if (!allowSafePlus) {
      str = `'${str}`;
    }
  }

  // Normalize CRLF inside content to LF safely (bare leading CR was already guarded above)
  if (str.includes('\r\n')) {
    str = str.replace(/\r\n/g, '\n');
  }

  const needsQuoting = /[",\n\r]/.test(str) || /^\s|\s$/.test(str);
  if (needsQuoting) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes headers and rows into an RFC 4180 CSV string with a leading UTF-8 BOM (`\uFEFF`)
 * so Windows Excel renders Arabic names, em-dashes, currency symbols, and emojis cleanly.
 */
export function serializeCsv(
  headers: string[],
  rows: unknown[][],
  options?: SanitizeCsvCellOptions
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h, options)).join(',');
  const dataLines = rows.map((row) =>
    row.map((cell) => sanitizeCsvCell(cell, options)).join(',')
  );
  return UTF8_BOM + [headerLine, ...dataLines].join('\r\n');
}

/**
 * Strips a leading spreadsheet formula guard (`'`) ONLY when it is immediately
 * followed by `=`, `+`, `-`, `@`, `\t`, or `\r`, allowing clean CRM re-import round-trips
 * while leaving ordinary apostrophes (e.g. `O'Brien`, `'hello`) untouched.
 */
export function stripFormulaGuard(value: string): string {
  if (typeof value !== 'string') return '';
  return FORMULA_GUARDED_RE.test(value) ? value.slice(1) : value;
}

/**
 * Stateful RFC 4180 CSV/DSV parser.
 * - Strips leading UTF-8 BOM (`\uFEFF`).
 * - Preserves embedded newlines inside quoted fields (normalizing `\r\n` -> `\n`).
 * - Unescapes doubled quotes `""` inside quoted fields to `"`.
 * - Handles CRLF (`\r\n`), LF (`\n`), and CR (`\r`) row endings cleanly without
 *   appending phantom empty rows at EOF.
 */
export function parseCsvRfc4180(text: string, delimiter = ','): string[][] {
  if (!text) return [];

  const input = text.startsWith(UTF8_BOM) ? text.slice(1) : text;
  if (input.length === 0) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let fieldStarted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < input.length && input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else if (ch === '\r') {
        if (i + 1 < input.length && input[i + 1] === '\n') {
          currentField += '\n';
          i += 1;
        } else {
          currentField += '\r';
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    // Outside quotes
    if (ch === '"' && !fieldStarted && currentField.length === 0) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
      fieldStarted = false;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < input.length && input[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      fieldStarted = false;
    } else {
      currentField += ch;
      fieldStarted = true;
    }
  }

  // Push final field/row unless input ended cleanly on a row terminator
  if (fieldStarted || currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Detects whether pasted delimited text is tab-separated (TSV from Excel/Sheets)
 * or comma-separated (CSV), inspecting only unquoted characters on the first record
 * so embedded tabs inside quoted CSV cells never cause false TSV classification.
 */
export function detectDelimitedSeparator(text: string): '\t' | ',' {
  const input = text.startsWith(UTF8_BOM) ? text.slice(1) : text;
  let inQuotes = false;
  let tabs = 0;
  let commas = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < input.length && input[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === '\n' || ch === '\r') {
      break;
    } else if (ch === '\t') {
      tabs += 1;
    } else if (ch === ',') {
      commas += 1;
    }
  }

  return tabs > 0 && tabs >= commas ? '\t' : ',';
}

export interface DetectedEnquiryColumnMapping {
  sn: number;
  quote_ref: number;
  date: number;
  sales_person: number;
  client: number;
  value: number;
  status: number;
}

/**
 * Deterministically maps CSV/TSV header columns to Enquiry import fields using
 * specificity scoring so exact headers (`Quote Ref No`, `Total Quoted Value (AED)`,
 * `Enquiry Date`, `Client Company`, `Status`) are never overwritten by later
 * ambiguous columns (`Client Ref Code`, `Unit Price (AED)`, `Item Total (AED)`,
 * `Target Order Date`, `Company Phone`, `Lump Sum Quote`, `Payment Status`).
 */
export function detectEnquiryImportColumns(headers: string[]): DetectedEnquiryColumnMapping {
  const result: DetectedEnquiryColumnMapping = {
    sn: 0,
    quote_ref: 1,
    date: 2,
    sales_person: 3,
    client: 4,
    value: -1,
    status: -1
  };

  const scores: Record<keyof DetectedEnquiryColumnMapping, number> = {
    sn: 0,
    quote_ref: 0,
    date: 0,
    sales_person: 0,
    client: 0,
    value: 0,
    status: 0
  };

  const consider = (field: keyof DetectedEnquiryColumnMapping, idx: number, score: number) => {
    if (score > scores[field]) {
      scores[field] = score;
      result[field] = idx;
    }
  };

  headers.forEach((rawHeader, idx) => {
    const low = stripFormulaGuard(rawHeader || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!low) return;

    // 1. S/N
    if (['s/n', 'sn', 's.n', 'serial', 'serial no', 'serial number', 'enquiry sn'].includes(low)) {
      consider('sn', idx, 3);
    } else if (/^(s\/n|sn\b|serial\b)/.test(low)) {
      consider('sn', idx, 2);
    } else if (low.includes('s/n') || /\bsn\b/.test(low) || low.includes('serial')) {
      consider('sn', idx, 1);
    }

    // 2. Quote Ref No (explicitly exclude Client/Customer Ref Code & Lump Sum Quote)
    const isClientRef = low.includes('client ref') || low.includes('customer ref');
    const isLumpSum = low.includes('lump sum');
    const isQuotedValue = low.includes('value') || low.includes('aed') || low.includes('amount');
    if (!isClientRef && !isLumpSum && !isQuotedValue) {
      if ([
        'quote ref no',
        'quote ref',
        'quote reference',
        'quote no',
        'quote number',
        'quotation ref',
        'quotation ref no',
        'quotation no',
        'ref no',
        'reference no'
      ].includes(low)) {
        consider('quote_ref', idx, 3);
      } else if (low.includes('quote ref') || low.includes('quotation ref') || low.includes('quote no')) {
        consider('quote_ref', idx, 2);
      } else if (low.includes('quote') || low.includes('ref') || low.includes('reference')) {
        consider('quote_ref', idx, 1);
      }
    }

    // 3. Enquiry Date (exclude follow-up, target/projected order, expiry, delivery dates)
    const isSecondaryDate =
      low.includes('target') ||
      low.includes('projected') ||
      low.includes('followup') ||
      low.includes('follow-up') ||
      low.includes('follow up') ||
      low.includes('expiry') ||
      low.includes('delivery');
    if (!isSecondaryDate) {
      if (['enquiry date', 'inquiry date', 'date', 'logged date', 'received date', 'quote date'].includes(low)) {
        consider('date', idx, 3);
      } else if (low.includes('enquiry date') || low.includes('logged date') || low.includes('received date')) {
        consider('date', idx, 2);
      } else if (low.includes('date') || low.includes('listed') || low.includes('received') || low.includes('log')) {
        consider('date', idx, 1);
      }
    }

    // 4. Sales Person (exclude Contact Person)
    if (!low.includes('contact')) {
      if (['sales person', 'salesperson', 'sales rep', 'rep', 'initials', 'sales agent'].includes(low)) {
        consider('sales_person', idx, 3);
      } else if (low.includes('sales person') || low.includes('salesperson') || low.includes('sales rep')) {
        consider('sales_person', idx, 2);
      } else if (low.includes('sales') || low.includes('person') || /\brep\b/.test(low) || low.includes('initials')) {
        consider('sales_person', idx, 1);
      }
    }

    // 5. Client Company (exclude phone/email/ref/code/contact/trn/license/address)
    const isCompanyMetadata =
      low.includes('phone') ||
      low.includes('email') ||
      low.includes('ref') ||
      low.includes('code') ||
      low.includes('contact') ||
      low.includes('address') ||
      low.includes('trn') ||
      low.includes('license');
    if (!isCompanyMetadata) {
      if ([
        'client company',
        'company name',
        'client name',
        'client',
        'company',
        'customer',
        'customer name',
        'account',
        'account name'
      ].includes(low)) {
        consider('client', idx, 3);
      } else if (low.includes('client company') || low.includes('company name') || low.includes('client name')) {
        consider('client', idx, 2);
      } else if (low.includes('client') || low.includes('company') || low.includes('customer') || low.includes('account')) {
        consider('client', idx, 1);
      }
    }

    // 6. Total Quoted Value (AED) — prioritize total quoted value over Unit Price / Item Total
    const isUnitOrItemPrice = low.includes('unit price') || low.includes('item total') || low.includes('cost');
    if ([
      'total quoted value (aed)',
      'total quoted value',
      'total value (aed)',
      'total value',
      'value (aed)',
      'value_aed',
      'quoted value',
      'grand total',
      'total amount'
    ].includes(low)) {
      consider('value', idx, 3);
    } else if (
      !isUnitOrItemPrice &&
      (low.includes('total quoted') || low.includes('quoted value') || low.includes('total value') || low.includes('grand total'))
    ) {
      consider('value', idx, 2);
    } else if (
      !isUnitOrItemPrice &&
      !low.includes('currency') &&
      (low.includes('value') || low.includes('amount') || low.includes('aed') || low.includes('price'))
    ) {
      consider('value', idx, 1);
    } else if (isUnitOrItemPrice && !low.includes('cost')) {
      consider('value', idx, 0.5);
    }

    // 7. Status (exclude Payment Status, DNC Status, Fulfillment Status)
    const isOtherStatus =
      low.includes('payment') ||
      low.includes('dnc') ||
      low.includes('fulfillment');
    if (!isOtherStatus) {
      if (['status', 'enquiry status', 'stage', 'pipeline stage'].includes(low)) {
        consider('status', idx, 3);
      } else if (low.includes('enquiry status') || low.includes('pipeline status') || low.includes('stage')) {
        consider('status', idx, 2);
      } else if (low.includes('status')) {
        consider('status', idx, 1);
      }
    }
  });

  return result;
}

/**
 * Sanitizes a raw string for safe use as a filename segment:
 * - Strips path separators, forbidden filesystem characters (`/\:*?"<>|`), and control chars.
 * - Collapses whitespace to `_` and trims leading/trailing underscores, dashes, and dots.
 * - Caps length safely and falls back if empty.
 */
export function sanitizeFilenamePart(
  raw: string,
  fallback = 'Export',
  maxLength = 60
): string {
  const safeMax = Math.max(1, Math.floor(maxLength));
  const cleaned = String(raw ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/[/\\:*?"<>|]/g, '')
    .replace(/\.{2,}/g, '_')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (!cleaned) {
    return fallback.slice(0, safeMax);
  }

  const capped = cleaned.slice(0, safeMax).replace(/[._-]+$/g, '');
  return capped || fallback.slice(0, safeMax);
}
