/**
 * Pure TypeScript normalization & multi-signal duplicate matching utilities
 * for Track U17 ("Register Company via Scan": business cards, UAE trade licenses,
 * VAT/TRN certificates, letterheads, and email signatures).
 *
 * Zero React/DOM imports so this module runs cleanly in browser, Node, and tsx unit tests.
 */
import {
  type Company,
  type LegalSuffix,
  normalizePhoneNumber,
  isSamePhoneNumber,
  getCompanyPhones,
  getCompanyEmails,
  getContactPhones,
  getContactEmails,
} from '../types';
import { findDuplicateCompany } from './fuzzyMatch';

export type CompanyScanSourceType =
  | 'business_card'
  | 'trade_license'
  | 'trn_certificate'
  | 'letterhead'
  | 'email_signature'
  | 'other';

export type CompanyScanConfidence = 'high' | 'medium' | 'low';

export interface NormalizedUaeTrnResult {
  trn: string;
  isValidUaeTrn: boolean;
  warning?: string;
}

export interface NormalizedCompanyScanCompany {
  display_name: string;
  legal_suffix: LegalSuffix | '';
  aliases: string[];
  industry_type: string;
  website: string;
  address: string;
  city: string;
  country: string;
  country_code: string;
  trn: string;
  trn_valid: boolean;
  trade_license_no: string;
  trade_license_expiry: string;
  trade_license_authority: string;
  general_phones: string[];
  general_emails: string[];
  notes: string;
}

export interface NormalizedCompanyScanContact {
  full_name: string;
  designation: string;
  mobile: string;
  landline: string;
  email: string;
  whatsapp: string;
  is_primary: boolean;
}

export interface NormalizedCompanyScanResult {
  source_type: CompanyScanSourceType;
  company: NormalizedCompanyScanCompany;
  contacts: NormalizedCompanyScanContact[];
  confidence: CompanyScanConfidence;
  warnings: string[];
  _ai_model_used?: string;
}

export type CompanyScanDuplicateReason =
  | 'trn'
  | 'trade_license'
  | 'domain'
  | 'phone'
  | 'name_fuzzy';

export interface CompanyScanDuplicateMatch {
  company: Company;
  primaryReason: CompanyScanDuplicateReason;
  matchedReasons: CompanyScanDuplicateReason[];
  matchedValue: string;
  reasonLabel: string;
  score: number;
}

/**
 * Consumer / free email domains that must NEVER be treated as a corporate domain
 * for website or duplicate company matching.
 */
export const FREE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'me.com',
  'msn.com',
]);

/** Common two-part public suffixes so subdomains reduce to the registrable corporate domain. */
const MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'co.ae',
  'com.ae',
  'net.ae',
  'org.ae',
  'gov.ae',
  'com.sa',
  'co.sa',
  'com.qa',
  'com.om',
  'com.kw',
  'com.bh',
  'com.eg',
  'co.in',
  'com.au',
  'co.nz',
  'co.za',
  'com.sg',
  'com.my',
  'com.tr',
  'com.cn',
  'com.hk',
  'co.jp',
  'com.br',
]);

const VALID_SOURCE_TYPES: ReadonlySet<CompanyScanSourceType> = new Set([
  'business_card',
  'trade_license',
  'trn_certificate',
  'letterhead',
  'email_signature',
  'other',
]);

const VALID_CONFIDENCES: ReadonlySet<CompanyScanConfidence> = new Set([
  'high',
  'medium',
  'low',
]);

const UAE_EMIRATES_MAP: ReadonlyArray<{ canonical: string; patterns: RegExp[] }> = [
  {
    canonical: 'Dubai',
    patterns: [/\bdubai\b/i, /\bdxb\b/i, /\bjebel\s*ali\b/i, /\bdeira\b/i, /\bbur\s*dubai\b/i, /\bal\s*quoz\b/i, /\bdip\b/i],
  },
  {
    canonical: 'Abu Dhabi',
    patterns: [/\babu[\s-]*dhabi\b/i, /\bauh\b/i, /\bmussafah\b/i, /\bkhalifa\s*city\b/i, /\bal\s*ain\b/i],
  },
  {
    canonical: 'Sharjah',
    patterns: [/\bsharjah\b/i, /\bshj\b/i, /\bsaif\s*zone\b/i, /\bhamriyah\b/i],
  },
  {
    canonical: 'Ajman',
    patterns: [/\bajman\b/i, /\bajm\b/i],
  },
  {
    canonical: 'Ras Al Khaimah',
    patterns: [/\bras[\s-]*al[\s-]*khaimah\b/i, /\brak\b/i, /\brakez\b/i],
  },
  {
    canonical: 'Fujairah',
    patterns: [/\b(?:al[\s-]*)?fujairah\b/i, /\bfuj\b/i],
  },
  {
    canonical: 'Umm Al Quwain',
    patterns: [/\bumm[\s-]*al[\s-]*(?:quwain|qaiwain|quaiwain)\b/i, /\buaq\b/i],
  },
];

const COUNTRY_CODE_MAP: Record<string, { country: string; code: string }> = {
  uae: { country: 'UAE', code: 'UAE' },
  'u.a.e': { country: 'UAE', code: 'UAE' },
  'u.a.e.': { country: 'UAE', code: 'UAE' },
  'united arab emirates': { country: 'UAE', code: 'UAE' },
  ae: { country: 'UAE', code: 'UAE' },
  are: { country: 'UAE', code: 'UAE' },
  ksa: { country: 'Saudi Arabia', code: 'KSA' },
  'saudi arabia': { country: 'Saudi Arabia', code: 'KSA' },
  sa: { country: 'Saudi Arabia', code: 'KSA' },
  oman: { country: 'Oman', code: 'OMN' },
  omn: { country: 'Oman', code: 'OMN' },
  om: { country: 'Oman', code: 'OMN' },
  qatar: { country: 'Qatar', code: 'QAT' },
  qat: { country: 'Qatar', code: 'QAT' },
  qa: { country: 'Qatar', code: 'QAT' },
  kuwait: { country: 'Kuwait', code: 'KWT' },
  kwt: { country: 'Kuwait', code: 'KWT' },
  kw: { country: 'Kuwait', code: 'KWT' },
  bahrain: { country: 'Bahrain', code: 'BHR' },
  bhr: { country: 'Bahrain', code: 'BHR' },
  bh: { country: 'Bahrain', code: 'BHR' },
  india: { country: 'India', code: 'IND' },
  ind: { country: 'India', code: 'IND' },
  in: { country: 'India', code: 'IND' },
  uk: { country: 'United Kingdom', code: 'UK' },
  'united kingdom': { country: 'United Kingdom', code: 'UK' },
  gb: { country: 'United Kingdom', code: 'UK' },
  usa: { country: 'United States', code: 'USA' },
  'united states': { country: 'United States', code: 'USA' },
  us: { country: 'United States', code: 'USA' },
  egypt: { country: 'Egypt', code: 'EGY' },
  egy: { country: 'Egypt', code: 'EGY' },
  jordan: { country: 'Jordan', code: 'JOR' },
  jor: { country: 'Jordan', code: 'JOR' },
  germany: { country: 'Germany', code: 'GER' },
  china: { country: 'China', code: 'CHN' },
  italy: { country: 'Italy', code: 'ITA' },
  turkey: { country: 'Turkey', code: 'TUR' },
};

const UAE_AUTHORITY_REGEX =
  /\b(ded|added|saif\s*zone|shams|dmcc|jafza|difc|adgm|rakez|afza|hamriyah|dubai\s+economy|sharjah\s+economic|ajman\s+free|fujairah\s+free|uaq\s+ftz|fta)\b/i;

const LEGAL_SUFFIX_PATTERNS: ReadonlyArray<{ suffix: LegalSuffix; regex: RegExp }> = [
  { suffix: 'Co. LLC', regex: /(?:^|[\s,-]+)co\.?\s*l\.?\s*l\.?\s*c\.?\s*$/i },
  { suffix: 'LLC', regex: /(?:^|[\s,-]+)(?:l\.?\s*l\.?\s*c\.?|limited\s+liability\s+company)\s*$/i },
  { suffix: 'FZE', regex: /(?:^|[\s,-]+)f\.?\s*z\.?\s*e\.?\s*$/i },
  { suffix: 'FZC', regex: /(?:^|[\s,-]+)(?:f\.?\s*z\.?\s*c\.?\s*o?\.?|fzco)\s*$/i },
  { suffix: 'W.L.L.', regex: /(?:^|[\s,-]+)w\.?\s*l\.?\s*l\.?\s*$/i },
  { suffix: 'PrJSC', regex: /(?:^|[\s,-]+)pr\.?\s*j\.?\s*s\.?\s*c\.?\s*$/i },
  { suffix: 'PJSC', regex: /(?:^|[\s,-]+)p\.?\s*j\.?\s*s\.?\s*c\.?\s*$/i },
  { suffix: 'Est.', regex: /(?:^|[\s,-]+)(?:est\.?|establishment)\s*$/i },
  { suffix: 'Ltd', regex: /(?:^|[\s,-]+)(?:ltd\.?|limited)\s*$/i },
];

const EXACT_LEGAL_SUFFIX_LOOKUP: Record<string, LegalSuffix> = {
  llc: 'LLC',
  'l.l.c': 'LLC',
  'l.l.c.': 'LLC',
  'limited liability company': 'LLC',
  'co. llc': 'Co. LLC',
  'co llc': 'Co. LLC',
  'co. l.l.c.': 'Co. LLC',
  'co. l.l.c': 'Co. LLC',
  fze: 'FZE',
  'f.z.e': 'FZE',
  'f.z.e.': 'FZE',
  fzc: 'FZC',
  'f.z.c': 'FZC',
  'f.z.c.': 'FZC',
  fzco: 'FZC',
  'f.z.c.o': 'FZC',
  'f.z.c.o.': 'FZC',
  ltd: 'Ltd',
  'ltd.': 'Ltd',
  limited: 'Ltd',
  'w.l.l.': 'W.L.L.',
  'w.l.l': 'W.L.L.',
  wll: 'W.L.L.',
  'est.': 'Est.',
  est: 'Est.',
  establishment: 'Est.',
  pjsc: 'PJSC',
  'p.j.s.c.': 'PJSC',
  'p.j.s.c': 'PJSC',
  prjsc: 'PrJSC',
  'pr.j.s.c.': 'PrJSC',
  'pr.j.s.c': 'PrJSC',
};

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function cleanEmail(raw: unknown): string {
  const s = cleanText(raw).toLowerCase().replace(/^mailto:/i, '').replace(/[,;]+$/, '');
  if (!s || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return '';
  return s;
}

function cleanPhoneDisplay(raw: unknown): string {
  const s = cleanText(raw)
    .replace(/^(?:tel|phone|mob|mobile|whatsapp|wa|fax|dir|direct|landline|office)\s*[:.]?\s*/i, '')
    .trim();
  const digits = normalizePhoneNumber(s);
  if (digits.length < 6) return '';
  return s;
}

/**
 * Normalizes a UAE Tax Registration Number (TRN).
 * Fixes common OCR slips (`O`/`o` -> `0`, `I`/`l` -> `1`), strips non-digits,
 * and validates the UAE FTA format (exact 15 digits starting with `100`).
 */
export function normalizeUaeTrn(raw?: string): NormalizedUaeTrnResult {
  const trimmed = cleanText(raw);
  if (!trimmed) {
    return { trn: '', isValidUaeTrn: false };
  }

  // Strip common leading label prefixes so letters like "I" in "TIN:" aren't turned into "1"
  const withoutLabel = trimmed.replace(
    /^(?:tax\s+registration\s+(?:no\.?|number)|vat\s*(?:no\.?|number|id)?|trn\s*(?:no\.?|number)?|tin\s*(?:no\.?|number)?)\s*[:#-]?\s*/i,
    ''
  );

  // Repair OCR digit slips (O/o -> 0, I/l -> 1) and strip everything except digits
  const ocrFixed = withoutLabel.replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
  const digits = ocrFixed.replace(/\D/g, '');

  if (!digits) {
    return {
      trn: '',
      isValidUaeTrn: false,
      warning: `Could not extract numeric digits from TRN "${trimmed}".`,
    };
  }

  const isValidUaeTrn = digits.length === 15 && digits.startsWith('100');
  if (isValidUaeTrn) {
    return { trn: digits, isValidUaeTrn: true };
  }

  const reasons: string[] = [];
  if (digits.length !== 15) {
    reasons.push(`expected 15 digits, got ${digits.length}`);
  }
  if (!digits.startsWith('100')) {
    reasons.push('UAE TRN must start with "100"');
  }

  return {
    trn: digits,
    isValidUaeTrn: false,
    warning: `TRN "${digits}" may be invalid (${reasons.join('; ')}). Please verify against the FTA certificate.`,
  };
}

/**
 * Normalizes a website URL to a clean lowercase host with `https://` scheme.
 * Returns `''` for empty inputs, email addresses, or unparseable strings.
 */
export function normalizeWebsiteUrl(raw?: string): string {
  let s = cleanText(raw);
  if (!s) return '';

  // Reject bare email addresses accidentally placed in website field
  if (s.includes('@') && !/^https?:\/\//i.test(s)) {
    return '';
  }

  // Strip common prefix labels like "Web:" or "Website:"
  s = s.replace(/^(?:web(?:site)?|url)\s*[:.]?\s*/i, '').trim();
  if (!s) return '';

  // Remove trailing punctuation frequently captured in OCR/signatures
  s = s.replace(/[),.;]+$/, '');

  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(withScheme);
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host || !host.includes('.') || /\s/.test(host)) {
      return '';
    }
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    const search = parsed.search || '';
    const scheme = parsed.protocol === 'http:' ? 'http:' : 'https:';
    return `${scheme}//${host}${cleanPath}${search}`;
  } catch {
    return '';
  }
}

/**
 * Extracts the normalized lowercase corporate root domain from an email address or website URL.
 * Returns `null` for invalid inputs or free/consumer email providers (gmail.com, yahoo.com, etc.).
 */
export function extractCorporateDomain(emailOrUrl?: string): string | null {
  const raw = cleanText(emailOrUrl).toLowerCase();
  if (!raw) return null;

  let host = '';
  if (raw.includes('@') && !/^https?:\/\//i.test(raw)) {
    const emailPart = raw.replace(/^mailto:/i, '').split('@');
    if (emailPart.length !== 2 || !emailPart[1]) return null;
    host = emailPart[1].replace(/[),.;:]+$/, '').trim();
  } else {
    const normalizedUrl = normalizeWebsiteUrl(raw);
    if (!normalizedUrl) return null;
    try {
      host = new URL(normalizedUrl).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  host = host.replace(/^www\./, '').replace(/\.+$/, '');
  if (!host || !host.includes('.') || /[^a-z0-9.-]/.test(host)) {
    return null;
  }

  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return null;

  let rootDomain = host;
  if (labels.length >= 3) {
    const lastTwo = `${labels[labels.length - 2]}.${labels[labels.length - 1]}`;
    if (MULTI_PART_TLDS.has(lastTwo)) {
      rootDomain = `${labels[labels.length - 3]}.${lastTwo}`;
    } else {
      rootDomain = lastTwo;
    }
  }

  if (FREE_EMAIL_DOMAINS.has(host) || FREE_EMAIL_DOMAINS.has(rootDomain)) {
    return null;
  }

  return rootDomain;
}

/**
 * Maps UAE emirate names, common abbreviations (DXB, AUH, SHJ, AJM, RAK, FUJ, UAQ),
 * and major free-zone/district names to the canonical emirate name.
 * Non-UAE cities are returned trimmed as-is.
 */
export function normalizeUaeEmirate(raw?: string): string {
  const s = cleanText(raw);
  if (!s) return '';

  for (const entry of UAE_EMIRATES_MAP) {
    if (entry.patterns.some((re) => re.test(s))) {
      return entry.canonical;
    }
  }
  return s;
}

export function isCanonicalUaeEmirate(city?: string): boolean {
  if (!city) return false;
  return UAE_EMIRATES_MAP.some((e) => e.canonical.toLowerCase() === city.trim().toLowerCase());
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Parses common trade-license expiry date formats (ISO, DD/MM/YYYY, DD-MM-YYYY,
 * DD Mon YYYY, Month DD YYYY) into ISO `YYYY-MM-DD`; preserves trimmed original if unparseable.
 */
export function normalizeTradeLicenseExpiry(raw?: string): string {
  const s = cleanText(raw);
  if (!s) return '';

  // ISO: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T.*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // UAE standard: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    let d = Number(dmyMatch[1]);
    let m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    // Handle MM/DD/YYYY fallback only if second number > 12
    if (m > 12 && d <= 12) {
      const tmp = d;
      d = m;
      m = tmp;
    }
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // "15 Mar 2027" or "15-Mar-2027"
  const dMonY = s.match(/^(\d{1,2})[\s,-]+([A-Za-z]+)[\s,-]+(\d{4})$/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_NAME_MAP[dMonY[2].toLowerCase()];
    const y = Number(dMonY[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // "March 15, 2027"
  const monDY = s.match(/^([A-Za-z]+)[\s-]+(\d{1,2}),?[\s-]+(\d{4})$/);
  if (monDY) {
    const m = MONTH_NAME_MAP[monDY[1].toLowerCase()];
    const d = Number(monDY[2]);
    const y = Number(monDY[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return s;
}

function normalizeLegalSuffixValue(raw?: string): LegalSuffix | '' {
  const s = cleanText(raw);
  if (!s) return '';
  const key = s.toLowerCase().replace(/\s+/g, ' ');
  if (key === 'none' || key === 'none / other' || key === 'none / to be added later') {
    return '';
  }
  if (EXACT_LEGAL_SUFFIX_LOOKUP[key]) {
    return EXACT_LEGAL_SUFFIX_LOOKUP[key];
  }
  for (const { suffix, regex } of LEGAL_SUFFIX_PATTERNS) {
    if (regex.test(s)) {
      return suffix;
    }
  }
  return '';
}

function sanitizeCompanyNameAndSuffix(
  rawName: string,
  rawSuffix: string
): { display_name: string; legal_suffix: LegalSuffix | '' } {
  let displayName = cleanText(rawName).replace(/[,;\s-]+$/, '');
  let legalSuffix = normalizeLegalSuffixValue(rawSuffix);

  if (displayName) {
    // Check if displayName ends with a legal suffix; strip it from display_name
    // to prevent duplicated suffixes like "Al Futtaim LLC LLC"
    for (const { suffix, regex } of LEGAL_SUFFIX_PATTERNS) {
      if (regex.test(displayName)) {
        const stripped = displayName.replace(regex, '').replace(/[,;\s-]+$/, '').trim();
        if (stripped.length >= 2) {
          displayName = stripped;
          if (!legalSuffix) {
            legalSuffix = suffix;
          }
        }
        break;
      }
    }
  }

  return { display_name: displayName, legal_suffix: legalSuffix };
}

function resolveCountryAndCode(
  rawCountry: string,
  rawCountryCode: string,
  signals: {
    isUaeCity: boolean;
    hasValidUaeTrn: boolean;
    hasUaeAuthority: boolean;
    hasUaePhone: boolean;
  }
): { country: string; country_code: string } {
  const cLower = cleanText(rawCountry).toLowerCase();
  const codeLower = cleanText(rawCountryCode).toLowerCase();

  if (cLower && COUNTRY_CODE_MAP[cLower]) {
    return {
      country: COUNTRY_CODE_MAP[cLower].country,
      country_code: COUNTRY_CODE_MAP[cLower].code,
    };
  }
  if (codeLower && COUNTRY_CODE_MAP[codeLower]) {
    return {
      country: COUNTRY_CODE_MAP[codeLower].country,
      country_code: COUNTRY_CODE_MAP[codeLower].code,
    };
  }

  const trimmedCountry = cleanText(rawCountry);
  const trimmedCode = cleanText(rawCountryCode).toUpperCase();
  if (trimmedCountry) {
    return {
      country: trimmedCountry,
      country_code: trimmedCode || trimmedCountry.slice(0, 3).toUpperCase(),
    };
  }

  if (
    signals.isUaeCity ||
    signals.hasValidUaeTrn ||
    signals.hasUaeAuthority ||
    signals.hasUaePhone
  ) {
    return { country: 'UAE', country_code: 'UAE' };
  }

  return { country: '', country_code: trimmedCode };
}

function normalizeTradeLicenseNumberForCompare(raw?: string): string {
  const s = cleanText(raw)
    .replace(/^(?:trade\s*licen[sc]e|licen[sc]e|reg(?:istration)?)\s*(?:no\.?|number|#)?\s*[:#-]?\s*/i, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return s;
}

/**
 * Wraps `isSamePhoneNumber` with leading-trunk-0 normalization so local UAE formats
 * (e.g. `04 888 9999`, `050 777 8888`) match international formats (`+971 4 888 9999`, `+971 50 777 8888`).
 */
function areEquivalentScanPhones(phoneA?: string, phoneB?: string): boolean {
  if (!phoneA || !phoneB) return false;
  if (isSamePhoneNumber(phoneA, phoneB)) return true;
  const digitsA = normalizePhoneNumber(phoneA).replace(/^0+/, '');
  const digitsB = normalizePhoneNumber(phoneB).replace(/^0+/, '');
  if (digitsA.length < 7 || digitsB.length < 7) return false;
  return isSamePhoneNumber(digitsA, digitsB);
}

/**
 * Normalizes raw Gemini JSON output from `company_scan` mode into a clean,
 * deduplicated, UAE-aware `NormalizedCompanyScanResult`.
 */
export function normalizeCompanyScanResult(
  raw: unknown,
  industryOptions?: string[]
): NormalizedCompanyScanResult {
  const obj: Record<string, any> =
    raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const rawCompany: Record<string, any> =
    obj.company && typeof obj.company === 'object' ? obj.company : {};

  const warnings: string[] = [];
  if (Array.isArray(obj.warnings)) {
    for (const w of obj.warnings) {
      const cleaned = cleanText(w);
      if (cleaned && !warnings.includes(cleaned)) {
        warnings.push(cleaned);
      }
    }
  }

  // Source type
  const rawSourceType = cleanText(obj.source_type).toLowerCase() as CompanyScanSourceType;
  const source_type: CompanyScanSourceType = VALID_SOURCE_TYPES.has(rawSourceType)
    ? rawSourceType
    : 'other';

  // Confidence
  const rawConfidence = cleanText(obj.confidence).toLowerCase() as CompanyScanConfidence;
  const confidence: CompanyScanConfidence = VALID_CONFIDENCES.has(rawConfidence)
    ? rawConfidence
    : 'medium';

  // Company name + legal suffix
  const { display_name, legal_suffix } = sanitizeCompanyNameAndSuffix(
    cleanText(rawCompany.display_name || rawCompany.name || rawCompany.company_name),
    cleanText(rawCompany.legal_suffix)
  );

  // Aliases (deduplicated, excluding exact match to display_name)
  const rawAliases: unknown[] = Array.isArray(rawCompany.aliases) ? rawCompany.aliases : [];
  const aliases: string[] = [];
  const aliasSeen = new Set<string>(display_name ? [display_name.toLowerCase()] : []);
  for (const a of rawAliases) {
    const cleaned = cleanText(a);
    if (cleaned && !aliasSeen.has(cleaned.toLowerCase())) {
      aliasSeen.add(cleaned.toLowerCase());
      aliases.push(cleaned);
    }
  }

  // Industry matching against workspace options (case-insensitive)
  let industry_type = cleanText(rawCompany.industry_type || rawCompany.industry);
  if (industry_type && Array.isArray(industryOptions) && industryOptions.length > 0) {
    const exact = industryOptions.find(
      (opt) => opt.trim().toLowerCase() === industry_type.toLowerCase()
    );
    if (exact) {
      industry_type = exact.trim();
    }
  }

  // TRN normalization
  const trnResult = normalizeUaeTrn(
    cleanText(rawCompany.trn || rawCompany.tax_registration_no || rawCompany.vat_no)
  );
  if (trnResult.warning && !warnings.includes(trnResult.warning)) {
    warnings.push(trnResult.warning);
  }

  // Trade license fields
  const trade_license_no = cleanText(
    rawCompany.trade_license_no || rawCompany.license_no
  ).replace(/^(?:trade\s*licen[sc]e|licen[sc]e)\s*(?:no\.?|number|#)?\s*[:#-]?\s*/i, '').trim();
  const trade_license_expiry = normalizeTradeLicenseExpiry(
    cleanText(rawCompany.trade_license_expiry || rawCompany.license_expiry)
  );
  const trade_license_authority = cleanText(
    rawCompany.trade_license_authority || rawCompany.licensing_authority
  );

  // Website
  const website = normalizeWebsiteUrl(cleanText(rawCompany.website));

  // Address & UAE emirate
  const address = cleanText(rawCompany.address);
  let city = normalizeUaeEmirate(cleanText(rawCompany.city || rawCompany.emirate));
  if (!city && address) {
    const inferredCity = normalizeUaeEmirate(address);
    if (isCanonicalUaeEmirate(inferredCity)) {
      city = inferredCity;
    }
  }
  if (!city && trade_license_authority) {
    const inferredFromAuthority = normalizeUaeEmirate(trade_license_authority);
    if (isCanonicalUaeEmirate(inferredFromAuthority)) {
      city = inferredFromAuthority;
    }
  }

  // Normalize & deduplicate contacts first so company general_phones / general_emails
  // never duplicate a personal contact's numbers or email.
  const rawContacts: unknown[] = Array.isArray(obj.contacts) ? obj.contacts : [];
  const contacts: NormalizedCompanyScanContact[] = [];

  for (const item of rawContacts) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, any>;
    const full_name = cleanText(c.full_name || c.name);
    const designation = cleanText(c.designation || c.title || c.role);
    const mobile = cleanPhoneDisplay(c.mobile);
    const landline = cleanPhoneDisplay(c.landline || c.phone || c.direct_line);
    const whatsapp = cleanPhoneDisplay(c.whatsapp);
    const email = cleanEmail(c.email);
    const is_primary = Boolean(c.is_primary);

    // Drop completely empty contact stubs
    if (!full_name && !mobile && !landline && !whatsapp && !email) {
      continue;
    }

    // Deduplicate against already-added contacts (same email, same phone, or same full_name)
    const existing = contacts.find((ex) => {
      if (email && ex.email && email === ex.email) return true;
      if (mobile && ex.mobile && areEquivalentScanPhones(mobile, ex.mobile)) return true;
      if (
        full_name &&
        ex.full_name &&
        full_name.toLowerCase() === ex.full_name.toLowerCase()
      ) {
        return true;
      }
      return false;
    });

    if (existing) {
      if (!existing.full_name && full_name) existing.full_name = full_name;
      if (!existing.designation && designation) existing.designation = designation;
      if (!existing.mobile && mobile) existing.mobile = mobile;
      if (!existing.landline && landline) existing.landline = landline;
      if (!existing.whatsapp && whatsapp) existing.whatsapp = whatsapp;
      if (!existing.email && email) existing.email = email;
      if (is_primary) existing.is_primary = true;
    } else {
      contacts.push({
        full_name,
        designation,
        mobile,
        landline: landline && !areEquivalentScanPhones(landline, mobile) ? landline : '',
        email,
        whatsapp,
        is_primary,
      });
    }
  }

  // Enforce at most one primary contact (defaulting first contact if none flagged)
  if (contacts.length > 0) {
    const primaryIdx = contacts.findIndex((c) => c.is_primary);
    const chosenIdx = primaryIdx >= 0 ? primaryIdx : 0;
    contacts.forEach((c, idx) => {
      c.is_primary = idx === chosenIdx;
    });
  }

  // Collect all contact phones and emails for deduplication against company-level fields
  const contactPhones: string[] = [];
  const contactEmails = new Set<string>();
  for (const c of contacts) {
    if (c.mobile) contactPhones.push(c.mobile);
    if (c.landline) contactPhones.push(c.landline);
    if (c.whatsapp) contactPhones.push(c.whatsapp);
    if (c.email) contactEmails.add(c.email.toLowerCase());
  }

  // Deduplicate company general_phones (internally AND vs. contact phones)
  const rawCompanyPhones: unknown[] = Array.isArray(rawCompany.general_phones)
    ? rawCompany.general_phones
    : Array.isArray(rawCompany.phones)
    ? rawCompany.phones
    : rawCompany.phone
    ? [rawCompany.phone]
    : [];
  const general_phones: string[] = [];
  for (const p of rawCompanyPhones) {
    const cleaned = cleanPhoneDisplay(typeof p === 'object' && p ? (p as any).value || (p as any).number : p);
    if (!cleaned) continue;
    const isInContacts = contactPhones.some((cp) => areEquivalentScanPhones(cp, cleaned));
    if (isInContacts) continue;
    const alreadyAdded = general_phones.some((gp) => areEquivalentScanPhones(gp, cleaned));
    if (!alreadyAdded) {
      general_phones.push(cleaned);
    }
  }

  // Deduplicate company general_emails (internally AND vs. contact emails)
  const rawCompanyEmails: unknown[] = Array.isArray(rawCompany.general_emails)
    ? rawCompany.general_emails
    : Array.isArray(rawCompany.emails)
    ? rawCompany.emails
    : rawCompany.email
    ? [rawCompany.email]
    : [];
  const general_emails: string[] = [];
  const seenCompanyEmails = new Set<string>();
  for (const e of rawCompanyEmails) {
    const cleaned = cleanEmail(typeof e === 'object' && e ? (e as any).value || (e as any).email : e);
    if (!cleaned) continue;
    if (contactEmails.has(cleaned)) continue;
    if (!seenCompanyEmails.has(cleaned)) {
      seenCompanyEmails.add(cleaned);
      general_emails.push(cleaned);
    }
  }

  // Detect UAE phone signal (+971 or 00971)
  const allPhones = [...general_phones, ...contactPhones];
  const hasUaePhone = allPhones.some((p) => {
    const digits = normalizePhoneNumber(p);
    return digits.startsWith('971') || digits.startsWith('00971');
  });

  const { country, country_code } = resolveCountryAndCode(
    cleanText(rawCompany.country),
    cleanText(rawCompany.country_code),
    {
      isUaeCity: isCanonicalUaeEmirate(city),
      hasValidUaeTrn: trnResult.isValidUaeTrn,
      hasUaeAuthority: UAE_AUTHORITY_REGEX.test(trade_license_authority),
      hasUaePhone,
    }
  );

  const notes = cleanText(rawCompany.notes);

  return {
    source_type,
    company: {
      display_name,
      legal_suffix,
      aliases,
      industry_type,
      website,
      address,
      city,
      country,
      country_code,
      trn: trnResult.trn,
      trn_valid: trnResult.isValidUaeTrn,
      trade_license_no,
      trade_license_expiry,
      trade_license_authority,
      general_phones,
      general_emails,
      notes,
    },
    contacts,
    confidence,
    warnings,
    ...(typeof obj._ai_model_used === 'string' && obj._ai_model_used.trim()
      ? { _ai_model_used: obj._ai_model_used.trim() }
      : {}),
  };
}

const REASON_PRIORITY: Record<CompanyScanDuplicateReason, number> = {
  trn: 1,
  trade_license: 2,
  domain: 3,
  phone: 4,
  name_fuzzy: 5,
};

const REASON_LABEL: Record<CompanyScanDuplicateReason, string> = {
  trn: 'Exact UAE TRN Match',
  trade_license: 'Exact Trade License Match',
  domain: 'Corporate Domain Match',
  phone: 'Phone Number Match',
  name_fuzzy: 'Similar Company Name',
};

function collectExistingCompanyDomains(company: Company): string[] {
  const domains = new Set<string>();
  const addDomain = (val?: string) => {
    const d = extractCorporateDomain(val);
    if (d) domains.add(d);
  };

  addDomain(company.website);
  if (Array.isArray(company.links)) {
    for (const link of company.links) {
      addDomain(link?.url);
    }
  }
  for (const em of getCompanyEmails(company)) {
    addDomain(em.value || em.email);
  }
  if (Array.isArray(company.contacts)) {
    for (const contact of company.contacts) {
      for (const em of getContactEmails(contact)) {
        addDomain(em.value || em.email);
      }
    }
  }

  return Array.from(domains);
}

function collectExistingCompanyPhones(company: Company): string[] {
  const phones: string[] = [];
  for (const p of getCompanyPhones(company)) {
    const val = p.value || p.number;
    if (val && normalizePhoneNumber(val).length >= 7) {
      phones.push(val);
    }
  }
  if (Array.isArray(company.contacts)) {
    for (const contact of company.contacts) {
      for (const p of getContactPhones(contact)) {
        const val = p.value || p.number;
        if (val && normalizePhoneNumber(val).length >= 7) {
          phones.push(val);
        }
      }
    }
  }
  return phones;
}

/**
 * Pure multi-signal duplicate matcher for company scans.
 * Evaluates signals in strict priority order:
 *   1. Exact normalized 15-digit UAE TRN (`company.trn` or `company.tax_registration_no`)
 *   2. Exact normalized `trade_license_no`
 *   3. Exact corporate domain match (excluding free email domains like gmail.com)
 *   4. Exact phone match (`isSamePhoneNumber`)
 *   5. Fuzzy company name / alias match (`findDuplicateCompany`)
 */
export function findCompanyScanDuplicates(
  scan: NormalizedCompanyScanResult,
  companies: Company[]
): CompanyScanDuplicateMatch[] {
  if (!scan || !Array.isArray(companies) || companies.length === 0) {
    return [];
  }

  const activeCompanies = companies.filter((c) => c && !c.is_deleted && !c.deleted);
  if (activeCompanies.length === 0) {
    return [];
  }

  // Prepare normalized scan signals
  const scanTrnInfo = normalizeUaeTrn(scan.company.trn);
  const scanTrn = scanTrnInfo.trn.length === 15 ? scanTrnInfo.trn : '';

  const scanTradeLicense = normalizeTradeLicenseNumberForCompare(scan.company.trade_license_no);

  const scanDomains = new Set<string>();
  const addScanDomain = (val?: string) => {
    const d = extractCorporateDomain(val);
    if (d) scanDomains.add(d);
  };
  addScanDomain(scan.company.website);
  for (const em of scan.company.general_emails) addScanDomain(em);
  for (const c of scan.contacts) addScanDomain(c.email);

  const scanPhones: string[] = [];
  const addScanPhone = (val?: string) => {
    if (val && normalizePhoneNumber(val).length >= 7) {
      scanPhones.push(val);
    }
  };
  for (const p of scan.company.general_phones) addScanPhone(p);
  for (const c of scan.contacts) {
    addScanPhone(c.mobile);
    addScanPhone(c.landline);
    addScanPhone(c.whatsapp);
  }

  // Track matches keyed by company id (or fallback index key)
  const matchMap = new Map<string, CompanyScanDuplicateMatch>();
  const keyForCompany = (c: Company, fallbackIdx: number) =>
    c.id || `${c.canonical_name || c.display_name || 'company'}#${fallbackIdx}`;

  const recordMatch = (
    key: string,
    company: Company,
    reason: CompanyScanDuplicateReason,
    matchedValue: string,
    score: number
  ) => {
    const existing = matchMap.get(key);
    if (!existing) {
      matchMap.set(key, {
        company,
        primaryReason: reason,
        matchedReasons: [reason],
        matchedValue,
        reasonLabel: REASON_LABEL[reason],
        score,
      });
      return;
    }

    if (!existing.matchedReasons.includes(reason)) {
      existing.matchedReasons.push(reason);
      existing.matchedReasons.sort((a, b) => REASON_PRIORITY[a] - REASON_PRIORITY[b]);
    }
    if (REASON_PRIORITY[reason] < REASON_PRIORITY[existing.primaryReason]) {
      existing.primaryReason = reason;
      existing.matchedValue = matchedValue;
      existing.reasonLabel = REASON_LABEL[reason];
      existing.score = score;
    }
  };

  // Signals 1-4: deterministic identifier & contact matches across all active companies
  activeCompanies.forEach((company, idx) => {
    const key = keyForCompany(company, idx);

    // 1. Exact normalized 15-digit TRN
    if (scanTrn) {
      const existingTrns = [
        normalizeUaeTrn(company.trn).trn,
        normalizeUaeTrn(company.tax_registration_no).trn,
      ].filter((t) => t.length === 15);
      if (existingTrns.includes(scanTrn)) {
        recordMatch(key, company, 'trn', scanTrn, 1.0);
      }
    }

    // 2. Exact normalized Trade License number
    if (scanTradeLicense.length >= 4 && company.trade_license_no) {
      const existingLic = normalizeTradeLicenseNumberForCompare(company.trade_license_no);
      if (existingLic.length >= 4 && existingLic === scanTradeLicense) {
        recordMatch(key, company, 'trade_license', company.trade_license_no.trim(), 0.98);
      }
    }

    // 3. Exact corporate domain match (free email providers already excluded)
    if (scanDomains.size > 0) {
      const existingDomains = collectExistingCompanyDomains(company);
      const matchedDomain = existingDomains.find((d) => scanDomains.has(d));
      if (matchedDomain) {
        recordMatch(key, company, 'domain', matchedDomain, 0.93);
      }
    }

    // 4. Exact phone match via isSamePhoneNumber (+ UAE trunk-0 equivalence)
    if (scanPhones.length > 0) {
      const existingPhones = collectExistingCompanyPhones(company);
      let matchedPhone = '';
      for (const sp of scanPhones) {
        const hit = existingPhones.find((ep) => areEquivalentScanPhones(sp, ep));
        if (hit) {
          matchedPhone = hit;
          break;
        }
      }
      if (matchedPhone) {
        recordMatch(key, company, 'phone', matchedPhone, 0.9);
      }
    }
  });

  // 5. Existing fuzzy name / alias match (findDuplicateCompany)
  const searchName = scan.company.display_name.trim();
  if (searchName.length >= 2) {
    // First check across all active companies
    const primaryFuzzy = findDuplicateCompany(searchName, activeCompanies);
    if (primaryFuzzy?.match) {
      const idx = activeCompanies.indexOf(primaryFuzzy.match);
      const key = keyForCompany(primaryFuzzy.match, idx >= 0 ? idx : 0);
      recordMatch(
        key,
        primaryFuzzy.match,
        'name_fuzzy',
        primaryFuzzy.match.display_name || primaryFuzzy.match.canonical_name || searchName,
        primaryFuzzy.similarity
      );
    }

    // Also check remaining unmatched companies so a fuzzy-name match isn't hidden
    // behind a different company that matched via TRN/domain/phone
    const unmatchedCompanies = activeCompanies.filter(
      (c, idx) => !matchMap.has(keyForCompany(c, idx))
    );
    if (unmatchedCompanies.length > 0) {
      const secondaryFuzzy = findDuplicateCompany(searchName, unmatchedCompanies);
      if (secondaryFuzzy?.match) {
        const idx = activeCompanies.indexOf(secondaryFuzzy.match);
        const key = keyForCompany(secondaryFuzzy.match, idx >= 0 ? idx : 0);
        recordMatch(
          key,
          secondaryFuzzy.match,
          'name_fuzzy',
          secondaryFuzzy.match.display_name || secondaryFuzzy.match.canonical_name || searchName,
          secondaryFuzzy.similarity
        );
      }
    }
  }

  return Array.from(matchMap.values()).sort((a, b) => {
    const prioDiff = REASON_PRIORITY[a.primaryReason] - REASON_PRIORITY[b.primaryReason];
    if (prioDiff !== 0) return prioDiff;
    if (b.score !== a.score) return b.score - a.score;
    return b.matchedReasons.length - a.matchedReasons.length;
  });
}
