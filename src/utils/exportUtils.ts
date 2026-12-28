import { Company, Contact, getCompanyPhones, getCompanyEmails, getContactPhones, getContactEmails } from '../types';
import { getReferenceId } from './refId';
import { getParentIndustry } from './taxonomy';
import { sanitizeCsvCell, serializeCsv, sanitizeFilenamePart } from './csvExport';
import { downloadCsvFile } from './download';

/**
 * Escapes a cell value for standard CSV formatting.
 * Delegates to canonical `sanitizeCsvCell`.
 */
export function escapeCsvCell(val: unknown): string {
  return sanitizeCsvCell(val);
}

/**
 * Finds the primary contact or first contact associated with a company.
 */
export function getPrimaryContactForCompany(
  companyId?: string,
  contacts: Contact[] = []
): Contact | undefined {
  if (!companyId) return undefined;
  const companyContacts = contacts.filter((ct) => !ct.is_deleted && !(ct as any).deleted && ct.company_id === companyId);
  return companyContacts.find((ct) => ct.is_primary) || companyContacts[0];
}

/**
 * Exports an array of companies and their associated contacts to a UTF-8 CSV with BOM.
 * Filename format: Company_Directory_[Sector/Filter]_[YYYY-MM-DD].csv
 */
export function exportCompaniesToCSV({
  companies,
  contacts = [],
  filterLabel = 'All'
}: {
  companies: Company[];
  contacts?: Contact[];
  filterLabel?: string;
}): boolean {
  if (!companies || companies.length === 0) return false;

  const headers = [
    'Ref ID',
    'Company Name',
    'Internal / Entity Type',
    'Parent Sector',
    'Child Sub-Type',
    'Status',
    'Temperature',
    'UAE TRN',
    'Trade License No',
    'Trade License Expiry',
    'Trade License Authority',
    'City',
    'Address',
    'Phone',
    'Company Email',
    'Website',
    'Primary Contact Name',
    'Primary Contact Designation',
    'Primary Contact Phone',
    'Primary Contact Email'
  ];

  const rows: unknown[][] = companies.map((c) => {
    const refId = getReferenceId('CMP', c, companies);
    const entityType = c.isInternalCompany ? 'Our Company / Internal' : 'Client / External';
    const parentObj = getParentIndustry(c.industry_parent);
    const parentLabel = parentObj ? `${parentObj.icon} ${parentObj.label}` : (c.industry_parent || 'Unspecified');
    const childSubType = c.business_type_raw || c.industry || c.industry_type || 'Unspecified';
    const status = c.relationship || c.relationship_type || 'Prospect';
    const temperature = c.temperature || 'Warm';
    const trn = c.trn || c.tax_registration_no || '';
    const tradeLicenseNo = c.trade_license_no || '';
    const tradeLicenseExpiry = c.trade_license_expiry || '';
    const tradeLicenseAuthority = c.trade_license_authority || '';
    const city = c.city || '';
    const address = c.address || [c.city, c.country].filter(Boolean).join(', ');

    // Primary company phone & email resolution
    const phone = c.general_phone || c.phone || getCompanyPhones(c)[0]?.value || '';
    const companyEmail = c.general_email || c.email || getCompanyEmails(c)[0]?.value || '';
    const website = c.website || '';

    const primaryContact = getPrimaryContactForCompany(c.id, contacts);
    const contactName = primaryContact?.full_name || '';
    const contactDesignation = primaryContact?.designation || '';
    const contactPhone =
      primaryContact?.mobile ||
      primaryContact?.landline ||
      getContactPhones(primaryContact)[0]?.value ||
      '';
    const contactEmail =
      primaryContact?.email ||
      getContactEmails(primaryContact)[0]?.value ||
      '';

    return [
      refId,
      c.display_name || c.canonical_name,
      entityType,
      parentLabel,
      childSubType,
      status,
      temperature,
      trn,
      tradeLicenseNo,
      tradeLicenseExpiry,
      tradeLicenseAuthority,
      city,
      address,
      phone,
      companyEmail,
      website,
      contactName,
      contactDesignation,
      contactPhone,
      contactEmail
    ];
  });

  const csvWithBom = serializeCsv(headers, rows);

  // Sanitize filename
  const cleanFilter = sanitizeFilenamePart(filterLabel, 'All', 50);
  const today = new Date().toISOString().split('T')[0];
  const filename = `Company_Directory_${cleanFilter}_${today}.csv`;

  downloadCsvFile(filename, csvWithBom);
  return true;
}
