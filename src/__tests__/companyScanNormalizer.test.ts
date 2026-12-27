import assert from 'assert';
import type { Company } from '../types';
import {
  FREE_EMAIL_DOMAINS,
  normalizeUaeTrn,
  normalizeWebsiteUrl,
  extractCorporateDomain,
  normalizeUaeEmirate,
  normalizeTradeLicenseExpiry,
  normalizeCompanyScanResult,
  findCompanyScanDuplicates,
} from '../utils/companyScanNormalizer';
import { getCompanyScanSystemPrompt } from '../utils/aiExtractionPrompt';
import {
  MAX_COMPANY_SCAN_BASE64_BYTES,
  validateCompanyScanPayloadBudget,
} from '../utils/aiExtractionClient';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error(`    ${err?.message || err}`);
  }
}

function makeCompany(overrides: Partial<Company> & { id: string; display_name: string }): Company {
  return {
    canonical_name: overrides.display_name,
    aliases: [],
    country: 'UAE',
    city: 'Dubai',
    ...overrides,
  };
}

console.log('\nRunning Company Scan Normalizer & Duplicate Matcher (Track U17A) Tests...\n');

// ---------------------------------------------------------------------------
// 1. UAE TRN Normalization & Validation
// ---------------------------------------------------------------------------
test('validates clean 15-digit UAE TRN starting with 100', () => {
  const res = normalizeUaeTrn('100456789012303');
  assert.strictEqual(res.trn, '100456789012303');
  assert.strictEqual(res.isValidUaeTrn, true);
  assert.strictEqual(res.warning, undefined);
});

test('repairs OCR slips (O/o -> 0, I/l -> 1), strips labels, dashes, and spaces', () => {
  const res = normalizeUaeTrn('TRN: 1OO-l234-5678-9oI3');
  assert.strictEqual(res.trn, '100123456789013');
  assert.strictEqual(res.isValidUaeTrn, true);
  assert.strictEqual(res.warning, undefined);
});

test('emits warning when TRN length is not 15 digits', () => {
  const res = normalizeUaeTrn('1001234567890');
  assert.strictEqual(res.trn, '1001234567890');
  assert.strictEqual(res.isValidUaeTrn, false);
  assert.ok(res.warning && res.warning.includes('15 digits'));
});

test('emits warning when 15-digit TRN does not start with 100', () => {
  const res = normalizeUaeTrn('200456789012303');
  assert.strictEqual(res.trn, '200456789012303');
  assert.strictEqual(res.isValidUaeTrn, false);
  assert.ok(res.warning && res.warning.includes('100'));
});

test('handles blank TRN without emitting spurious warnings', () => {
  const res = normalizeUaeTrn('   ');
  assert.strictEqual(res.trn, '');
  assert.strictEqual(res.isValidUaeTrn, false);
  assert.strictEqual(res.warning, undefined);
});

// ---------------------------------------------------------------------------
// 2. Website Normalization & Free Email Domain Exclusion
// ---------------------------------------------------------------------------
test('normalizes website URLs and rejects bare email addresses', () => {
  assert.strictEqual(normalizeWebsiteUrl('www.GISCO.ae/'), 'https://www.gisco.ae');
  assert.strictEqual(normalizeWebsiteUrl('Web: https://Portal.Acme.com/contact/'), 'https://portal.acme.com/contact');
  assert.strictEqual(normalizeWebsiteUrl('sales@gisco.ae'), '');
  assert.strictEqual(normalizeWebsiteUrl(''), '');
});

test('extracts normalized corporate root domains from emails and URLs', () => {
  assert.strictEqual(extractCorporateDomain('ahmed@gisco.ae'), 'gisco.ae');
  assert.strictEqual(extractCorporateDomain('https://www.gisco.ae/about'), 'gisco.ae');
  assert.strictEqual(extractCorporateDomain('mail.portal.gisco.ae'), 'gisco.ae');
  assert.strictEqual(extractCorporateDomain('info@division.acme.co.uk'), 'acme.co.uk');
  assert.strictEqual(extractCorporateDomain('https://www.gulfwater.com.sa/rfq'), 'gulfwater.com.sa');
});

test('excludes all consumer/free email providers from corporate domain matching', () => {
  const freeEmails = [
    'user@gmail.com',
    'user@yahoo.com',
    'user@hotmail.com',
    'user@outlook.com',
    'user@live.com',
    'user@icloud.com',
    'user@proton.me',
    'user@protonmail.com',
    'user@aol.com',
    'user@me.com',
    'user@msn.com',
  ];
  for (const email of freeEmails) {
    assert.strictEqual(
      extractCorporateDomain(email),
      null,
      `Expected free email "${email}" to return null corporate domain`
    );
  }
  assert.ok(FREE_EMAIL_DOMAINS.has('gmail.com'));
});

// ---------------------------------------------------------------------------
// 3. UAE Emirate Normalization, Date Parsing & Contact/Company Deduplication
// ---------------------------------------------------------------------------
test('normalizes UAE emirates and abbreviations into canonical emirate names', () => {
  assert.strictEqual(normalizeUaeEmirate('DXB'), 'Dubai');
  assert.strictEqual(normalizeUaeEmirate('Jebel Ali Free Zone'), 'Dubai');
  assert.strictEqual(normalizeUaeEmirate('AUH'), 'Abu Dhabi');
  assert.strictEqual(normalizeUaeEmirate('Abu-Dhabi'), 'Abu Dhabi');
  assert.strictEqual(normalizeUaeEmirate('SHJ'), 'Sharjah');
  assert.strictEqual(normalizeUaeEmirate('SAIF Zone'), 'Sharjah');
  assert.strictEqual(normalizeUaeEmirate('AJM'), 'Ajman');
  assert.strictEqual(normalizeUaeEmirate('RAK'), 'Ras Al Khaimah');
  assert.strictEqual(normalizeUaeEmirate('Al Fujairah'), 'Fujairah');
  assert.strictEqual(normalizeUaeEmirate('UAQ'), 'Umm Al Quwain');
  assert.strictEqual(normalizeUaeEmirate('Riyadh'), 'Riyadh');
});

test('parses trade license expiry dates to ISO YYYY-MM-DD when parseable', () => {
  assert.strictEqual(normalizeTradeLicenseExpiry('2027-03-15'), '2027-03-15');
  assert.strictEqual(normalizeTradeLicenseExpiry('15/03/2027'), '2027-03-15');
  assert.strictEqual(normalizeTradeLicenseExpiry('15-03-2027'), '2027-03-15');
  assert.strictEqual(normalizeTradeLicenseExpiry('15 Mar 2027'), '2027-03-15');
  assert.strictEqual(normalizeTradeLicenseExpiry('March 15, 2027'), '2027-03-15');
  assert.strictEqual(normalizeTradeLicenseExpiry('Perpetual'), 'Perpetual');
});

test('normalizes scan result: strips duplicate legal suffix, deduplicates phones/emails across company & contacts, infers UAE', () => {
  const result = normalizeCompanyScanResult(
    {
      source_type: 'business_card',
      confidence: 'high',
      company: {
        display_name: 'Gulf Industrial Solutions L.L.C.',
        legal_suffix: 'L.L.C.',
        aliases: ['GISCO', 'Gulf Industrial Solutions', 'gisco'],
        industry_type: 'water treatment',
        website: 'www.GISCO.ae/',
        address: 'Warehouse 12, Al Quoz Industrial Area 3',
        city: 'DXB',
        country: '',
        country_code: '',
        trn: 'TRN 100O12345678903',
        trade_license_no: 'License No: CN-1098234',
        trade_license_expiry: '31/12/2027',
        trade_license_authority: 'DED Dubai',
        general_phones: [
          '+971 4 333 4444',
          '04-333-4444', // duplicate landline in local format
          '+971 50 777 8888', // same as contact mobile -> should be removed from company general_phones
        ],
        general_emails: [
          'INFO@GISCO.AE',
          'info@gisco.ae', // duplicate case variant
          'ahmed@gisco.ae', // same as contact email -> should be removed from company general_emails
        ],
        notes: 'Front + back card merged',
      },
      contacts: [
        {
          full_name: 'Ahmed Al Mansoori',
          designation: 'Procurement Manager',
          mobile: '+971 50 777 8888',
          landline: '+971 4 333 4455',
          email: 'Ahmed@GISCO.ae',
          whatsapp: '+971 50 777 8888',
          is_primary: true,
        },
        {
          // Duplicate card back side for same contact
          full_name: 'Ahmed Al Mansoori',
          designation: '',
          mobile: '0507778888',
          landline: '',
          email: 'ahmed@gisco.ae',
          whatsapp: '',
          is_primary: true,
        },
      ],
      warnings: [],
    },
    ['Water Treatment', 'Oil & Gas', 'MEP Contracting']
  );

  assert.strictEqual(result.source_type, 'business_card');
  assert.strictEqual(result.company.display_name, 'Gulf Industrial Solutions');
  assert.strictEqual(result.company.legal_suffix, 'LLC');
  assert.deepStrictEqual(result.company.aliases, ['GISCO']);
  assert.strictEqual(result.company.industry_type, 'Water Treatment');
  assert.strictEqual(result.company.website, 'https://www.gisco.ae');
  assert.strictEqual(result.company.city, 'Dubai');
  assert.strictEqual(result.company.country, 'UAE');
  assert.strictEqual(result.company.country_code, 'UAE');
  assert.strictEqual(result.company.trn, '100012345678903');
  assert.strictEqual(result.company.trn_valid, true);
  assert.strictEqual(result.company.trade_license_no, 'CN-1098234');
  assert.strictEqual(result.company.trade_license_expiry, '2027-12-31');
  assert.strictEqual(result.company.trade_license_authority, 'DED Dubai');

  // Contact deduplicated to 1 primary record
  assert.strictEqual(result.contacts.length, 1);
  assert.strictEqual(result.contacts[0].email, 'ahmed@gisco.ae');
  assert.strictEqual(result.contacts[0].is_primary, true);

  // Company phones/emails deduplicated both internally and against contact
  assert.deepStrictEqual(result.company.general_phones, ['+971 4 333 4444']);
  assert.deepStrictEqual(result.company.general_emails, ['info@gisco.ae']);
});

// ---------------------------------------------------------------------------
// 4. Multi-Signal Duplicate Matcher Priority Ordering
// ---------------------------------------------------------------------------
test('findCompanyScanDuplicates ranks matches strictly: trn > trade_license > domain > phone > name_fuzzy', () => {
  const companies: Company[] = [
    makeCompany({
      id: 'cmp-fuzzy',
      display_name: 'AquaFlow Engineering',
      canonical_name: 'AquaFlow Engineering',
      website: 'https://other-site.com',
    }),
    makeCompany({
      id: 'cmp-phone',
      display_name: 'Desert Pumps Trading',
      general_phone: '+971 4 888 9999',
    }),
    makeCompany({
      id: 'cmp-domain',
      display_name: 'Middle East Filters',
      website: 'https://www.aquaflow-me.ae',
    }),
    makeCompany({
      id: 'cmp-license',
      display_name: 'Emirates Hydro Tech',
      trade_license_no: 'DED-776655',
    }),
    makeCompany({
      id: 'cmp-trn',
      display_name: 'Completely Different Legal Entity',
      tax_registration_no: '100999888777663', // legacy tax_registration_no field
    }),
    makeCompany({
      id: 'cmp-deleted',
      display_name: 'Deleted Duplicate',
      trn: '100999888777663',
      is_deleted: true,
    }),
  ];

  const scan = normalizeCompanyScanResult({
    source_type: 'trade_license',
    company: {
      display_name: 'AquaFlow Engineering LLC',
      trn: '100-999-888-777-663',
      trade_license_no: 'DED 776655',
      website: 'aquaflow-me.ae',
      general_phones: ['048889999'],
      general_emails: ['sales@aquaflow-me.ae'],
    },
    contacts: [],
    confidence: 'high',
    warnings: [],
  });

  const matches = findCompanyScanDuplicates(scan, companies);
  assert.strictEqual(matches.length, 5, 'Should match all 5 active companies and ignore deleted one');
  assert.deepStrictEqual(
    matches.map((m) => ({ id: m.company.id, reason: m.primaryReason })),
    [
      { id: 'cmp-trn', reason: 'trn' },
      { id: 'cmp-license', reason: 'trade_license' },
      { id: 'cmp-domain', reason: 'domain' },
      { id: 'cmp-phone', reason: 'phone' },
      { id: 'cmp-fuzzy', reason: 'name_fuzzy' },
    ]
  );
});

test('findCompanyScanDuplicates never false-matches companies sharing gmail.com / free email providers', () => {
  const companies: Company[] = [
    makeCompany({
      id: 'cmp-gmail-1',
      display_name: 'Alpha Carpentry Works',
      general_email: 'alpha.carpentry@gmail.com',
    }),
    makeCompany({
      id: 'cmp-corp-1',
      display_name: 'GISCO Trading',
      general_email: 'info@gisco.ae',
    }),
  ];

  const gmailScan = normalizeCompanyScanResult({
    source_type: 'business_card',
    company: {
      display_name: 'Zeta Plumbing Services',
      general_emails: ['zeta.plumbing@gmail.com'],
    },
    contacts: [{ full_name: 'Ali', email: 'ali.zeta@gmail.com' }],
    confidence: 'high',
    warnings: [],
  });

  assert.strictEqual(findCompanyScanDuplicates(gmailScan, companies).length, 0);

  const corpScan = normalizeCompanyScanResult({
    source_type: 'email_signature',
    company: {
      display_name: 'Unrelated Brand Name',
    },
    contacts: [{ full_name: 'Tariq', email: 'tariq@gisco.ae' }],
    confidence: 'high',
    warnings: [],
  });

  const corpMatches = findCompanyScanDuplicates(corpScan, companies);
  assert.strictEqual(corpMatches.length, 1);
  assert.strictEqual(corpMatches[0].company.id, 'cmp-corp-1');
  assert.strictEqual(corpMatches[0].primaryReason, 'domain');
  assert.strictEqual(corpMatches[0].matchedValue, 'gisco.ae');
});

// ---------------------------------------------------------------------------
// 5. Payload Size Guard & Prompt Contract
// ---------------------------------------------------------------------------
test('validateCompanyScanPayloadBudget enforces 3.8 MB base64 ceiling before POST', () => {
  const underBudget = validateCompanyScanPayloadBudget([
    {
      fileName: 'front.jpg',
      mimeType: 'image/jpeg',
      content: 'a'.repeat(500_000),
      isBase64: true,
    },
    {
      fileName: 'back.jpg',
      mimeType: 'image/jpeg',
      content: 'data:image/jpeg;base64,' + 'b'.repeat(500_000),
      isBase64: true,
    },
  ]);
  assert.strictEqual(underBudget.totalBase64Bytes, 1_000_000);

  assert.throws(
    () =>
      validateCompanyScanPayloadBudget([
        {
          fileName: 'huge.pdf',
          mimeType: 'application/pdf',
          content: 'x'.repeat(MAX_COMPANY_SCAN_BASE64_BYTES + 1),
          isBase64: true,
        },
      ]),
    /3\.80 MB/
  );
});

test('getCompanyScanSystemPrompt includes UAE license/TRN schema and optional industry list', () => {
  const prompt = getCompanyScanSystemPrompt(['Water Treatment', 'MEP']);
  assert.ok(prompt.includes('trade_license_no'));
  assert.ok(prompt.includes('trade_license_expiry'));
  assert.ok(prompt.includes('trade_license_authority'));
  assert.ok(prompt.includes('"trn"'));
  assert.ok(prompt.includes('Water Treatment, MEP'));
});

console.log(`\nCompany Scan Normalizer Tests Complete: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
