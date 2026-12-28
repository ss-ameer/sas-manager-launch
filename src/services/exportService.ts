import { Enquiry, Company, Contact, Salesperson } from '../types';
import { BRAND_CONFIG } from '../config';
import { sanitizeCsvCell, serializeCsv, sanitizeFilenamePart } from '../utils/csvExport';
import { downloadCsvFile } from '../utils/download';

/**
 * Escapes a cell value for RFC 4180 compliant CSV output.
 * Delegates to the canonical `sanitizeCsvCell` utility.
 */
export function sanitizeCsvValue(val: unknown): string {
  return sanitizeCsvCell(val);
}

export interface EnquiryExportOptions {
  enquiries: Enquiry[];
  totalAvailableCount?: number;
  companies: Company[];
  contacts?: Contact[];
  salespersons?: Salesperson[];
  scope?: 'filtered' | 'all';
  mode?: 'flattened' | 'summary';
  filterLabels?: string[];
  searchQuery?: string;
  customFilename?: string;
}

export interface EnquiryExportResult {
  success: boolean;
  filename: string;
  enquiriesCount: number;
  lineItemsCount: number;
  totalValueAed: number;
}

/**
 * Exports enquiries to a standardized, clean CSV file with UTF-8 BOM encoding.
 */
export function exportEnquiriesToCSV({
  enquiries,
  companies,
  contacts = [],
  salespersons = [],
  scope = 'filtered',
  mode = 'flattened',
  customFilename
}: EnquiryExportOptions): EnquiryExportResult {
  if (!enquiries || enquiries.length === 0) {
    throw new Error('No enquiry records available to export.');
  }

  // Pre-index companies for O(1) lookup
  const companyMap = new Map<string, Company>();
  companies.forEach((c) => {
    if (c.id) companyMap.set(c.id, c);
  });

  // Pre-index salespersons for clean name resolution
  const salespersonMap = new Map<string, string>();
  salespersons.forEach((sp) => {
    if (sp.id) salespersonMap.set(sp.id, sp.full_name);
    if (sp.initials) salespersonMap.set(sp.initials, sp.full_name);
  });

  // Pre-index primary contacts per company
  const primaryContactMap = new Map<string, Contact>();
  contacts.forEach((ct) => {
    if (ct.is_deleted || (ct as any).deleted || !ct.company_id) return;
    const existing = primaryContactMap.get(ct.company_id);
    if (!existing || ct.is_primary) {
      primaryContactMap.set(ct.company_id, ct);
    }
  });

  const isFlattened = mode === 'flattened';

  // Define comprehensive CSV Headers
  const headers = isFlattened
    ? [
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
      ]
    : [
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
        'Line Items Count',
        'Scope & Products Summary',
        'Total Quoted Value (AED)',
        'Currency',
        'Lump Sum Quote',
        'Invoice / PO No',
        'Payment Status',
        'Remarks & Scope Notes',
        'Attachments Count'
      ];

  const rows: unknown[][] = [];
  let totalValueAed = 0;
  let totalLineItemsCount = 0;

  enquiries.forEach((e) => {
    totalValueAed += Number(e.value_aed) || 0;
    const company = e.company_id ? companyMap.get(e.company_id) : undefined;
    const compName = company?.display_name || company?.canonical_name || 'Unknown Account';

    // Resolve contact details
    const contact = e.company_id ? primaryContactMap.get(e.company_id) : undefined;
    const contactName = contact?.full_name || e.concerned_person || '';
    const contactEmail = contact?.email || company?.general_email || '';
    let contactPhone = contact?.mobile || contact?.landline || '';
    if (!contactPhone && company) {
      contactPhone = company.general_phone || (Array.isArray(company.phones) && company.phones[0]?.number) || '';
    }

    const companyPhone = company?.general_phone || (Array.isArray(company?.phones) && company?.phones[0]?.number) || '';
    const salesPersonName = salespersonMap.get(e.sales_person) || e.sales_person || 'Unassigned';
    const revisionText = e.revision_number ? `Rev-${e.revision_number}` : 'Original (Rev-0)';
    const attachmentsCount = Array.isArray(e.attachments) ? e.attachments.length : 0;
    const isLumpSum = e.is_lump_sum ? 'Yes' : 'No';

    const lineItems = Array.isArray(e.line_items) ? e.line_items : [];
    totalLineItemsCount += lineItems.length;

    if (isFlattened) {
      if (lineItems.length > 0) {
        lineItems.forEach((item, itemIdx) => {
          rows.push([
            e.sn ?? '',
            e.quote_ref_no || '',
            revisionText,
            e.enquiry_date || '',
            e.projected_order_date || '—',
            e.next_followup_date || '—',
            compName,
            companyPhone,
            contactName,
            contactEmail,
            contactPhone,
            e.country || '',
            e.project_location || '',
            salesPersonName,
            e.status || '',
            e.enquiry_source || '',
            e.subject || '',
            e.customer_reference_code || '',
            itemIdx + 1,
            item.section || '',
            item.option || item.item_option || item.option_designation || '',
            item.sku || item.product_sku || '',
            item.brand_make || '',
            item.product_type || '',
            item.description || '',
            item.quantity ?? 0,
            item.unit || 'Nos',
            item.unit_price ?? 0,
            item.total_price ?? 0,
            item.lead_time_note || '—',
            e.value_aed ?? 0,
            e.currency || 'AED',
            isLumpSum,
            e.invoice_po_no || '—',
            e.payment_status || '—',
            e.remarks || '',
            attachmentsCount
          ]);
        });
      } else {
        rows.push([
          e.sn ?? '',
          e.quote_ref_no || '',
          revisionText,
          e.enquiry_date || '',
          e.projected_order_date || '—',
          e.next_followup_date || '—',
          compName,
          companyPhone,
          contactName,
          contactEmail,
          contactPhone,
          e.country || '',
          e.project_location || '',
          salesPersonName,
          e.status || '',
          e.enquiry_source || '',
          e.subject || '',
          e.customer_reference_code || '',
          1,
          '',
          '',
          '',
          '',
          'General Package',
          e.subject || 'Package Scope',
          1,
          'Lot',
          e.value_aed ?? 0,
          e.value_aed ?? 0,
          '—',
          e.value_aed ?? 0,
          e.currency || 'AED',
          isLumpSum,
          e.invoice_po_no || '—',
          e.payment_status || '—',
          e.remarks || '',
          attachmentsCount
        ]);
      }
    } else {
      // Summary mode (one line per enquiry)
      const productsSummary = lineItems.length > 0
        ? lineItems.map((li) => `${li.quantity}x ${li.description || li.product_type}`).join('; ')
        : (e.subject || 'Lump sum proposal');

      rows.push([
        e.sn ?? '',
        e.quote_ref_no || '',
        revisionText,
        e.enquiry_date || '',
        e.projected_order_date || '—',
        e.next_followup_date || '—',
        compName,
        companyPhone,
        contactName,
        contactEmail,
        contactPhone,
        e.country || '',
        e.project_location || '',
        salesPersonName,
        e.status || '',
        e.enquiry_source || '',
        e.subject || '',
        e.customer_reference_code || '',
        lineItems.length,
        productsSummary,
        e.value_aed ?? 0,
        e.currency || 'AED',
        isLumpSum,
        e.invoice_po_no || '—',
        e.payment_status || '—',
        e.remarks || '',
        attachmentsCount
      ]);
    }
  });

  const csvContent = serializeCsv(headers, rows);

  // Generate clean filename
  const today = new Date().toISOString().split('T')[0];
  const brand = sanitizeFilenamePart(BRAND_CONFIG.shortName, 'CRM', 30);
  const scopeSuffix = scope === 'filtered' ? 'Filtered' : 'All';
  const modeSuffix = isFlattened ? 'LineItems' : 'Summary';
  const defaultFilename = `${brand}_Enquiries_${scopeSuffix}_${modeSuffix}_${today}.csv`;
  const filename = customFilename
    ? `${sanitizeFilenamePart(customFilename.replace(/\.csv$/i, ''), 'Enquiries_Export', 100)}.csv`
    : defaultFilename;

  downloadCsvFile(filename, csvContent);

  return {
    success: true,
    filename,
    enquiriesCount: enquiries.length,
    lineItemsCount: totalLineItemsCount,
    totalValueAed
  };
}
