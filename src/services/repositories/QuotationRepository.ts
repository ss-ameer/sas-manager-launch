import {
  Quotation,
  QuotationPreset,
  QuotationTaxMode,
  QuotationOptionDisplayMode,
  WorkspaceDocumentProfile,
  DocumentProfileBankAccount,
  BankAccountProfile,
  EnquiryQuotationSyncPayload,
  QuotationBlockConfig,
  QuotationHeaderConfig,
  QuotationFooterConfig,
  QuotationRecipientConfig,
  QuotationPageHeaderOverride,
  CommercialDocumentType
} from '../../types';
import { safeGetDocs, safeGetDoc, safeSetDoc, safeAddDoc, safeUpdateDoc, safeDeleteDoc, db, auth, isQuotaCircuitBroken, isTerminalCloudWriteError } from '../../firebase';
import { getFromLocalStore, saveToLocalStore } from '../db';
import { where, orderBy, doc, collection, query, onSnapshot } from 'firebase/firestore';
import {
  offloadDataUriToLocalStore,
  rehydrateDocumentBlobsSync,
  rehydrateDocumentBlobsFromLocal,
  INLINE_DATA_URI_MAX_BYTES
} from '../attachmentStorage';
import { sanitizePresetDynamicTemplate } from '../../utils/quotationTokenResolver';
import {
  calculateOptionalItemsTotals,
  resolveLineItemSignedTotal,
  OptionalCheckableLineItem,
  OptionalTotalsResult
} from '../../utils/optionalTotals';
import { isNamedOptionGroup } from '../../utils/quotationEngine';

export const DEFAULT_QUOTATION_BLOCKS: QuotationBlockConfig[] = [
  { id: 'terms', type: 'terms', title: 'Commercial Terms & Conditions', is_visible: true, enabled: true, placement: 'left', width: '50', style: 'framed', fontScale: 'standard', padding: 'standard', order: 1 },
  { id: 'totals', type: 'totals', title: 'Financial Summary', is_visible: true, enabled: true, placement: 'right', width: '50', style: 'framed', fontScale: 'standard', padding: 'standard', order: 2 },
  { id: 'remittance', type: 'remittance', title: 'Bank Remittance Instructions', is_visible: true, enabled: true, placement: 'left', width: '50', style: 'framed', fontScale: 'standard', padding: 'standard', order: 3 },
  { id: 'acceptance', type: 'acceptance', title: 'Customer Acceptance & Sign-Off', is_visible: true, enabled: true, placement: 'right', width: '50', style: 'framed', fontScale: 'standard', padding: 'standard', order: 4 },
  { id: 'signatory', type: 'signatory', title: 'Authorized Signatory & Seal', is_visible: true, enabled: true, placement: 'full', width: '100', style: 'framed', fontScale: 'standard', padding: 'standard', order: 5 }
];

export interface TaxCalculationResult {
  subtotal: number;
  freight_amount: number;
  tax_rate_percent: number;
  tax_amount: number;
  grand_total: number;
}

export class QuotationRepository {
  private static QUOTATIONS_STORE = 'quotations';
  private static PRESETS_STORE = 'quotation_presets';
  private static PROFILES_STORE = 'workspace_document_profiles';
  private static remoteWriteHooks: {
    setDoc: typeof safeSetDoc;
    updateDoc: typeof safeUpdateDoc;
  } = {
    setDoc: safeSetDoc,
    updateDoc: safeUpdateDoc
  };

  /**
   * Test hook for overriding remote Firestore write helpers in unit tests.
   * Call with `null` to restore production `safeSetDoc` / `safeUpdateDoc`.
   */
  public static setRemoteWriteHooksForTests(
    hooks: Partial<{ setDoc: typeof safeSetDoc; updateDoc: typeof safeUpdateDoc }> | null
  ): void {
    if (!hooks) {
      this.remoteWriteHooks = { setDoc: safeSetDoc, updateDoc: safeUpdateDoc };
      return;
    }
    this.remoteWriteHooks = {
      setDoc: hooks.setDoc ?? safeSetDoc,
      updateDoc: hooks.updateDoc ?? safeUpdateDoc
    };
  }
  private static workspaceListeners = new Map<string, Set<() => void>>();
  private static workspaceSubscribers = new Map<string, Set<(quotations: Quotation[]) => void>>();
  private static activeSnapshotUnsubs = new Map<string, () => void>();
  private static isPaused =
    typeof window !== 'undefined' &&
    (window.localStorage?.getItem('omni_realtime_sync') === 'false' ||
      window.localStorage?.getItem('sas_quota_saver_mode') === 'true' ||
      (window.self !== window.top &&
        window.sessionStorage?.getItem('omni_iframe_explicit_live_sync') !== 'true'));
  private static workspaceCache = new Map<string, { data: Quotation[]; fetchedAt: number }>();
  private static deletedQuotesCache = new Map<string, { data: Quotation[]; fetchedAt: number }>();
  private static enquiryQuotesCache = new Map<string, { data: Quotation[]; fetchedAt: number }>();
  private static profileCache = new Map<string, { data: WorkspaceDocumentProfile | null; fetchedAt: number }>();
  private static presetsCache = new Map<string, { data: QuotationPreset[]; fetchedAt: number }>();
  public static onProcurementDocLifecycleChange?: (workspaceId: string) => Promise<void>;

  private static async readLocalWorkspaceQuotations(wsId: string): Promise<Quotation[]> {
    const quotes: Quotation[] = [];
    try {
      const local = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      for (const raw of local) {
        const item = this.docToQuotation(raw.id!, raw);
        const itemWsId = item.workspace_id || item.workspaceId;
        if ((!wsId || itemWsId === wsId) && !item.is_deleted) {
          quotes.push(item);
        }
      }
    } catch (_) {}
    return quotes.sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));
  }

  public static notifyWorkspaceSubscribers(workspaceId?: string): void {
    const wsId = workspaceId || 'ws_default';
    this.enquiryQuotesCache.clear();
    this.deletedQuotesCache.clear();
    if (wsId === '*') {
      this.workspaceCache.clear();
    } else {
      this.workspaceCache.delete(wsId);
    }

    const listeners = this.workspaceListeners.get(wsId);
    if (listeners) {
      listeners.forEach((fn) => {
        try {
          fn();
        } catch (_) {}
      });
    }
    const wildcard = this.workspaceListeners.get('*');
    if (wildcard) {
      wildcard.forEach((fn) => {
        try {
          fn();
        } catch (_) {}
      });
    }

    const targetWsIds = wsId === '*' ? Array.from(this.workspaceSubscribers.keys()) : [wsId];
    for (const targetWsId of targetWsIds) {
      this.readLocalWorkspaceQuotations(targetWsId)
        .then((localQuotes) => {
          this.workspaceCache.set(targetWsId, { data: localQuotes, fetchedAt: Date.now() });
          const subs = this.workspaceSubscribers.get(targetWsId);
          if (subs && subs.size > 0) {
            subs.forEach((cb) => {
              try {
                cb(localQuotes);
              } catch (_) {}
            });
          }
        })
        .catch(() => {});
    }
  }

  /**
   * Pure calculation helper for tax and totals based on QuotationTaxMode:
   * - 'tax_calculated': Prices are tax-inclusive. Tax is extracted from (subtotal + freight).
   * - 'taxes_extra': Prices are tax-exclusive. Tax is added on top of (subtotal + freight).
   * - 'tax_exempt': No tax applied (tax_amount = 0).
   */
  public static roundCurrency(val: number): number {
    if (!Number.isFinite(val)) return 0;
    return Math.round((val + Math.sign(val || 1) * Number.EPSILON) * 100) / 100;
  }

  public static calculateTotals(
    lineItems: Array<{
      total_price?: number;
      line_total?: number;
      quantity?: number;
      unit_price?: number;
      is_optional?: boolean;
      option?: string;
      option_group?: string;
      option_designation?: string;
      item_type?: string;
      classification?: string;
      sub_components?: any[];
      package_pricing_mode?: 'itemized' | 'lump_sum';
      isCompositeContinuation?: boolean;
    }>,
    freightAmount: number = 0,
    taxMode: QuotationTaxMode = 'taxes_extra',
    taxRatePercent: number = 5,
    optionDisplayMode?: QuotationOptionDisplayMode
  ): TaxCalculationResult {
    // Filter items according to optionDisplayMode and exclude non-baseline / optional items by default;
    // subtract discount items (-Math.abs) and accumulate in integer subunits (fils) to prevent floating-point drift.
    const allItems = lineItems || [];
    const isStrictlyOptionalItem = (item: (typeof allItems)[number]) => {
      const opt = String(item.option || item.option_group || item.option_designation || '').trim();
      const optLower = opt.toLowerCase();
      if (optLower.includes('optional') || optLower.includes('add-on')) {
        return true;
      }
      if (item.is_optional && !isNamedOptionGroup(opt)) {
        return true;
      }
      return Boolean(item.is_optional);
    };

    let filteredItems = allItems.filter((item) => {
      const opt = String(item.option || item.option_group || item.option_designation || '').trim();
      const optLower = opt.toLowerCase();
      if (optLower.includes('optional') || optLower.includes('add-on')) {
        return false;
      }
      if (optionDisplayMode === 'option_c_only') {
        if (item.is_optional && !/^option\s*(c|3)\b/i.test(opt)) return false;
        return (
          (!item.is_optional &&
            (!opt || opt === 'Default / Included' || opt === 'Baseline / All')) ||
          /^option\s*c\b/i.test(opt) ||
          /^option\s*3\b/i.test(opt)
        );
      }
      if (optionDisplayMode === 'option_b_only') {
        if (item.is_optional && !/^option\s*(b|2)\b/i.test(opt)) return false;
        return (
          (!item.is_optional &&
            (!opt || opt === 'Default / Included' || opt === 'Baseline / All')) ||
          /^option\s*b\b/i.test(opt) ||
          /^option\s*2\b/i.test(opt)
        );
      }
      if (optionDisplayMode === 'option_a_only') {
        if (item.is_optional && !/^option\s*(a|1)\b/i.test(opt)) return false;
        return (
          (!item.is_optional &&
            (!opt || opt === 'Default / Included' || opt === 'Baseline / All')) ||
          /^option\s*a\b/i.test(opt) ||
          /^option\s*1\b/i.test(opt)
        );
      }
      if (/^option\s+[b-z]\b/i.test(opt) || /^option\s+[2-9]\b/i.test(opt)) {
        return false;
      }
      return !item.is_optional;
    });

    // Fallback: when optionDisplayMode is unset/default and there are zero baseline/Option A items,
    // fall back to Option B or Option C if those are the only non-optional option groups present.
    if (
      filteredItems.length === 0 &&
      allItems.length > 0 &&
      optionDisplayMode !== 'option_a_only' &&
      optionDisplayMode !== 'option_b_only' &&
      optionDisplayMode !== 'option_c_only'
    ) {
      const optionBItems = allItems.filter((item) => {
        const opt = String(item.option || item.option_group || item.option_designation || '').trim();
        return !isStrictlyOptionalItem(item) && (/^option\s*b\b/i.test(opt) || /^option\s*2\b/i.test(opt));
      });
      if (optionBItems.length > 0) {
        filteredItems = optionBItems;
      } else {
        const optionCItems = allItems.filter((item) => {
          const opt = String(item.option || item.option_group || item.option_designation || '').trim();
          return !isStrictlyOptionalItem(item) && (/^option\s*c\b/i.test(opt) || /^option\s*3\b/i.test(opt));
        });
        if (optionCItems.length > 0) {
          filteredItems = optionCItems;
        }
      }
    }

    const subtotalFils = filteredItems.reduce((sumFils, item) => {
      if (item.isCompositeContinuation) return sumFils;
      const signedLineTotal = resolveLineItemSignedTotal(item as OptionalCheckableLineItem);
      const lineFils = Math.round((signedLineTotal + Math.sign(signedLineTotal || 1) * Number.EPSILON) * 100);
      return sumFils + lineFils;
    }, 0);

    const subtotal = subtotalFils / 100;
    const cleanFreight = this.roundCurrency(Number(freightAmount) || 0);
    const taxableBase = this.roundCurrency(subtotal + cleanFreight);

    let taxAmount = 0;
    let grandTotal = taxableBase;

    if (taxMode === 'tax_exempt' || taxMode === 'vat_hidden' || taxRatePercent <= 0) {
      taxAmount = 0;
      grandTotal = taxableBase;
    } else if (taxMode === 'vat_excluded_extra') {
      // VAT is noted/shown as extra but not added into the numerical grand total
      taxAmount = this.roundCurrency(taxableBase * (taxRatePercent / 100));
      grandTotal = taxableBase;
    } else if (taxMode === 'tax_calculated') {
      // Inclusive tax: Tax = Base - (Base / (1 + rate / 100))
      taxAmount = this.roundCurrency(taxableBase - taxableBase / (1 + taxRatePercent / 100));
      grandTotal = this.roundCurrency(taxableBase);
    } else if (taxMode === 'taxes_extra') {
      // Exclusive tax: Tax = Base * (rate / 100)
      taxAmount = this.roundCurrency(taxableBase * (taxRatePercent / 100));
      grandTotal = this.roundCurrency(taxableBase + taxAmount);
    }

    return {
      subtotal: this.roundCurrency(subtotal),
      freight_amount: cleanFreight,
      tax_rate_percent: taxRatePercent,
      tax_amount: taxAmount,
      grand_total: grandTotal
    };
  }

  /**
   * Computes VAT-aware optional item totals and combined alternate grand total.
   */
  public static calculateOptionalTotals(
    lineItems: Parameters<typeof calculateOptionalItemsTotals>[0]['lineItems'],
    baselineGrandTotal: number,
    taxMode: QuotationTaxMode | 'taxes_included' | 'zero_rated' | string = 'taxes_extra',
    taxRatePercent: number = 5
  ): OptionalTotalsResult {
    return calculateOptionalItemsTotals({
      lineItems,
      baselineGrandTotal,
      taxMode,
      taxRatePercent
    });
  }

  /**
   * Sanitizes a quotation reference so it strictly represents a canonical Sales Quotation reference
   * (e.g., strips auxiliary prefixes like DO-, PO-, REC-, PV-, MRN-, DN- and 2-digit sequence suffixes like -01 before -R1).
   */
  public static sanitizeCanonicalQuoteRef(rawRef?: string | null): string {
    if (!rawRef) return '';
    let cleaned = String(rawRef).trim();
    const hadAuxPrefix = /^(?:DO|REC|PO|PV|MRN|DN|PI|INV|LPO|STK)-/i.test(cleaned);
    cleaned = cleaned.replace(/^(?:(?:DO|REC|PO|PV|MRN|DN|PI|INV|LPO|STK)-)+/i, '');
    if (hadAuxPrefix) {
      cleaned = cleaned
        .replace(/(\/\d+)-\d{2}(?=(?:-R\d+|\/Rev\.\d+|\s*\(Rev\s*\d+\))?$)/i, '$1')
        .replace(/(?<!-(?:19|20)\d{2})-\d{2}(?=(?:-R\d+|\/Rev\.\d+|\s*\(Rev\s*\d+\))?$)/i, '');
    } else {
      cleaned = cleaned.replace(/(\/\d+)-\d{2}(?=(?:-R\d+|\/Rev\.\d+|\s*\(Rev\s*\d+\))?$)/i, '$1');
    }
    return cleaned.trim();
  }

  /**
   * Deserializes and standardizes dual workspace fields for Quotation entities.
   */
  public static docToQuotation(id: string, data: any): Quotation {
    if (!data) return { id } as Quotation;
    const wsId = data.workspace_id || data.workspaceId || 'ws_default';
    const parentId = data.parent_quotation_id || data.parent_quote_id;
    const rawRefCheck = String(data.formatted_quote_ref || data.quote_ref_no || data.quote_number || '').trim();
    let docType: CommercialDocumentType = data.document_type || 'quotation';
    if (docType === 'quotation' && rawRefCheck) {
      if (/^DO-/i.test(rawRefCheck)) docType = 'delivery_note';
      else if (/^PO-/i.test(rawRefCheck)) docType = 'purchase_order';
      else if (/^REC-/i.test(rawRefCheck)) docType = 'receipt';
      else if (/^PV-/i.test(rawRefCheck)) docType = 'payment_voucher';
      else if (/^MRN-/i.test(rawRefCheck)) docType = 'material_return_note';
      else if (/^DN-/i.test(rawRefCheck)) docType = 'debit_note';
    }

    const prefixMap: Partial<Record<CommercialDocumentType, string>> = {
      quotation: 'QT',
      delivery_note: 'DO',
      purchase_order: 'PO',
      receipt: 'REC',
      proforma_invoice: 'PI',
      tax_invoice: 'INV',
      payment_voucher: 'PV',
      material_return_note: 'MRN',
      material_return: 'MRN',
      debit_note: 'DN'
    };
    const expectedPrefix = prefixMap[docType] || 'QT';

    // Self-heal chained or mismatched prefixes (e.g., PO-PV-0001 or DO-TEST... on a PO -> PO-TEST...)
    const sanitizeDocRef = (rawRef: string | undefined | null): string => {
      if (!rawRef) return '';
      const trimmed = String(rawRef).trim();
      if (docType === 'quotation') {
        return QuotationRepository.sanitizeCanonicalQuoteRef(trimmed);
      }
      const singlePrefixMatch = /^(QT|DO|PO|REC|PV|MRN|DN|PI|INV)-/i.exec(trimmed);
      if (
        /^(QT|DO|PO|REC|PV|MRN|DN|PI|INV)-(QT|DO|PO|REC|PV|MRN|DN|PI|INV)-/i.test(trimmed) ||
        (singlePrefixMatch && singlePrefixMatch[1].toUpperCase() !== expectedPrefix.toUpperCase())
      ) {
        const stripped = trimmed.replace(/^(?:(?:QT|DO|PO|REC|PV|MRN|DN|PI|INV)-)+/gi, '');
        return `${expectedPrefix}-${stripped}`;
      }
      return trimmed;
    };

    // Self-heal line items: strip legacy 'Commercial Grade Equipment Unit' fallback item from Payment Vouchers
    const rawLineItems: any[] = Array.isArray(data.line_items) ? data.line_items : [];
    const sanitizedLineItems =
      docType === 'payment_voucher'
        ? rawLineItems.filter(
            (li) =>
              !(
                (li?.item_name === 'Commercial Grade Equipment Unit' ||
                  li?.description === 'Commercial Grade Equipment Unit') &&
                (li?.model_no === 'MOD-100-PRO' || Number(li?.unit_price) === 450)
              )
          )
        : rawLineItems.map((li) => {
            // Normalize ordered quantity field so qty_ordered, quantity, and qty are always in sync
            const resolvedQty =
              Number(li?.qty_ordered ?? li?.quantity ?? li?.qty) || 0;
            return {
              ...li,
              quantity: Number(li?.quantity ?? resolvedQty) || resolvedQty,
              qty_ordered: Number(li?.qty_ordered ?? resolvedQty) || resolvedQty
            };
          });

    const computedLinesSum = QuotationRepository.calculateTotals(
      sanitizedLineItems,
      0,
      data.tax_mode || 'taxes_extra',
      5,
      data.option_display_mode
    ).subtotal;

    const rawSubtotal =
      Number(data.subtotal ?? data.financial_totals?.subtotal ?? 0) ||
      (docType !== 'payment_voucher' ? computedLinesSum : 0);
    const rawFreight = Number(data.freight_amount ?? data.financial_totals?.freight_amount ?? 0) || 0;
    const rawTaxRate = Number(data.tax_rate_percent ?? data.financial_totals?.tax_rate ?? 0) || 0;
    const rawTaxAmount = Number(data.tax_amount ?? data.financial_totals?.tax_amount ?? 0) || 0;

    // Resolve PV total from allocated_bills or amount_paid if grand_total is 0
    const pvAllocSum = Array.isArray(data.payment_voucher_metadata?.allocated_bills)
      ? data.payment_voucher_metadata.allocated_bills.reduce(
          (sum: number, row: any) => sum + (Number(row?.paid_this_voucher) || 0),
          0
        )
      : 0;
    const pvPaid = Number(data.payment_voucher_metadata?.amount_paid ?? pvAllocSum ?? 0) || 0;

    // If a legacy PV had the 4,725 dummy fallback total, prefer pvPaid/pvAllocSum
    const rawStoredGrand = Number(data.grand_total ?? data.financial_totals?.grand_total ?? 0) || 0;
    const isDummyPvTotal =
      docType === 'payment_voucher' &&
      rawLineItems.length !== sanitizedLineItems.length &&
      (rawStoredGrand === 4500 || rawStoredGrand === 4725);

    const rawGrandTotal =
      docType === 'payment_voucher'
        ? pvPaid > 0
          ? pvPaid
          : isDummyPvTotal
          ? 0
          : rawStoredGrand
        : rawStoredGrand > 0
        ? rawStoredGrand
        : (data.tax_mode || 'taxes_extra') === 'taxes_extra'
        ? QuotationRepository.roundCurrency(rawSubtotal + rawFreight + rawTaxAmount)
        : QuotationRepository.roundCurrency(rawSubtotal + rawFreight);

    const rawFormattedRef =
      data.formatted_quote_ref || data.quote_ref_no || data.quote_number || '';
    const formattedRef = sanitizeDocRef(rawFormattedRef);
    const resolvedQuoteNumber = sanitizeDocRef(data.quote_number || formattedRef);
    const resolvedSubject = data.subject || data.quotation_subject || '';

    const normalizedPvMeta = data.payment_voucher_metadata
      ? {
          ...data.payment_voucher_metadata,
          voucher_ref: sanitizeDocRef(data.payment_voucher_metadata.voucher_ref || formattedRef),
          amount_paid:
            Number(data.payment_voucher_metadata.amount_paid) > 0
              ? Number(data.payment_voucher_metadata.amount_paid)
              : pvAllocSum > 0
              ? pvAllocSum
              : rawGrandTotal
        }
      : undefined;

    const normalizedPoMeta = data.purchase_order_metadata
      ? {
          ...data.purchase_order_metadata,
          po_ref: sanitizeDocRef(data.purchase_order_metadata.po_ref || formattedRef)
        }
      : undefined;

    const normalizedReturnMeta = data.vendor_return_metadata
      ? {
          ...data.vendor_return_metadata,
          mrn_ref: sanitizeDocRef(data.vendor_return_metadata.mrn_ref || formattedRef)
        }
      : undefined;

    const resolvedLogoUrl = data.company_logo_url || data.header_config?.logoUrl;
    const resolvedSealUrl = data.company_seal_url || data.footer_config?.companySealUrl;
    const resolvedSignatureUrl =
      data.signature_image_url ||
      (Array.isArray(data.signatories) && data.signatories[0]?.signature_url) ||
      data.footer_config?.signatureImageUrl;

    return {
      ...data,
      id: id || data.id,
      workspace_id: wsId,
      workspaceId: wsId,
      document_type: docType,
      preset_id: data.preset_id || data.presentation_preset?.id || undefined,
      formatted_quote_ref: formattedRef,
      quote_number: resolvedQuoteNumber,
      subject: resolvedSubject,
      quotation_subject: data.quotation_subject || resolvedSubject,
      company_logo_url: resolvedLogoUrl,
      company_seal_url: resolvedSealUrl,
      signature_image_url: resolvedSignatureUrl,
      header_config: data.header_config
        ? { ...data.header_config, logoUrl: data.header_config.logoUrl || resolvedLogoUrl }
        : resolvedLogoUrl
        ? { logoUrl: resolvedLogoUrl }
        : undefined,
      footer_config: data.footer_config
        ? { ...data.footer_config, companySealUrl: data.footer_config.companySealUrl || resolvedSealUrl }
        : resolvedSealUrl
        ? { companySealUrl: resolvedSealUrl }
        : undefined,
      delivery_metadata: data.delivery_metadata ? { ...data.delivery_metadata } : undefined,
      purchase_order_metadata: normalizedPoMeta,
      receipt_metadata: data.receipt_metadata ? { ...data.receipt_metadata } : undefined,
      payment_voucher_metadata: normalizedPvMeta,
      vendor_return_metadata: normalizedReturnMeta,
      revision_number:
        typeof data.revision_number === 'number'
          ? data.revision_number
          : typeof data.revision_no === 'number'
          ? data.revision_no
          : 0,
      status: data.status || 'Draft',
      parent_quotation_id: parentId,
      parent_quote_id: parentId,
      superseded_by_id: data.superseded_by_id,
      line_items: sanitizedLineItems,
      tax_mode: data.tax_mode || 'taxes_extra',
      subtotal: rawSubtotal,
      freight_amount: rawFreight,
      tax_rate_percent: rawTaxRate,
      tax_amount: rawTaxAmount,
      grand_total: rawGrandTotal,
      financial_totals: {
        subtotal: rawSubtotal,
        total_discount: Number(data.financial_totals?.total_discount ?? 0) || 0,
        taxable_amount: Number(data.financial_totals?.taxable_amount ?? rawSubtotal) || 0,
        tax_amount: rawTaxAmount,
        grand_total: rawGrandTotal
      },
      is_deleted: Boolean(data.is_deleted),
      deleted_at: data.deleted_at || null,
      deleted_by_id: data.deleted_by_id || null,
      deleted_by_name: data.deleted_by_name || null,
      created_at: data.created_at || new Date().toISOString()
    } as Quotation;
  }

  /**
   * Generates a deterministic linked reference number for DO, PO, REC, PV, MRN, or DN documents
   * derived from a base quotation, PO, or enquiry reference (e.g., QT-2026-0042-R1 -> DO-2026-0042-01),
   * stripping all existing document prefixes so chained prefixes (e.g., PO-PV-0002-01) never occur.
   */
  public static generateLinkedDocumentRef(
    baseRef: string | undefined | null,
    targetType: CommercialDocumentType,
    existingDocs: Quotation[] = []
  ): string {
    const prefixMap: Partial<Record<CommercialDocumentType, string>> = {
      quotation: 'QT',
      delivery_note: 'DO',
      purchase_order: 'PO',
      receipt: 'REC',
      proforma_invoice: 'PI',
      tax_invoice: 'INV',
      payment_voucher: 'PV',
      material_return_note: 'MRN',
      material_return: 'MRN',
      debit_note: 'DN'
    };
    const prefix = prefixMap[targetType] || 'DOC';
    const sanitizedBase = QuotationRepository.sanitizeCanonicalQuoteRef(baseRef);
    const rawClean = String(sanitizedBase || '')
      .trim()
      .replace(/-R\d+$/i, '')
      .replace(/\/Rev\.\d+$/i, '')
      .replace(/\s*\(Rev\s*\d+\)$/i, '')
      .replace(/^(?:(?:QT|DO|PO|REC|PV|MRN|DN|LPO|PI|INV|STK)[-_/\s]*)+/i, '')
      .replace(/-\d{2}$/, '');
    const coreBase = rawClean || String(Date.now()).slice(-4);
    const sameTypeCount = (existingDocs || []).filter(
      (d) => !d.is_deleted && (d.document_type || 'quotation') === targetType
    ).length;
    const seqStr = String(sameTypeCount + 1).padStart(2, '0');
    return `${prefix}-${coreBase}-${seqStr}`;
  }

  /**
   * Pure, deterministic deep-clone revision helper (R0 -> R1, R1 -> R2, etc.):
   * - Computes nextRev = Math.max(finiteRev(source.revision_number), ...(existingRevisions || []).map(q => finiteRev(q.revision_number))) + 1 (defaulting non-numeric/missing revisions to 1)
   * - Generates a fresh ID, updates formatted_quote_ref with -R${nextRev}, sets status: 'Draft', and sets parent_quotation_id: source.id
   * - Deep-clones 100% of Phase 1–3.2 fields without shared reference mutation.
   */
  public static isGenericCameraFilename(name?: string | null): boolean {
    if (!name || !name.trim()) return true;
    const cleaned = name.trim().replace(/\.[^/.]+$/, '');
    return /^(whatsapp\s*(image|video|doc|audio)?|img[-_\s]|dsc[-_\s]|pxl[-_\s]|screenshot|screen\s*shot|photo[-_\s]?|image[-_\s]?\d*|dcim|vid[-_\s])/i.test(
      cleaned
    );
  }

  public static resolveShowTitleOnAnnex(att: {
    name?: string | null;
    show_title_on_annex?: boolean;
  }): boolean {
    if (typeof att.show_title_on_annex === 'boolean') {
      return att.show_title_on_annex;
    }
    return !this.isGenericCameraFilename(att.name);
  }

  /**
   * Client-side transparency-preserving HTML5 Canvas image compressor.
   * Ensures Logo, Stamp, Signature, and Flyer uploads stay well under Firestore's 1,048,576 byte document limit.
   * Structured as a clean modular service method so it can be swapped to a custom storage bucket in a future update.
   */
  public static async compressStudioImageDataUri(
    fileOrDataUri: File | string,
    options?: {
      maxWidth?: number;
      maxHeight?: number;
      preserveTransparency?: boolean;
      quality?: number;
    }
  ): Promise<string> {
    const preserveTransparency = options?.preserveTransparency ?? true;
    const maxWidth = options?.maxWidth ?? (preserveTransparency ? 600 : 1100);
    const maxHeight = options?.maxHeight ?? (preserveTransparency ? 400 : 1500);
    const quality = options?.quality ?? (preserveTransparency ? 0.82 : 0.74);

    let rawDataUri = '';
    if (typeof fileOrDataUri === 'string') {
      rawDataUri = fileOrDataUri;
    } else if (typeof FileReader !== 'undefined' && fileOrDataUri) {
      rawDataUri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(fileOrDataUri);
      });
    }

    if (!rawDataUri) return '';

    // Non-Data-URI (external HTTP/HTTPS URL or SVG) - pass through unless oversized
    if (!rawDataUri.startsWith('data:image/')) {
      return rawDataUri;
    }

    // In Node / SSR / headless test environments without DOM Canvas, bound oversized synthetic base64 strings deterministically
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      const maxChars = preserveTransparency ? 65000 : 140000;
      if (rawDataUri.length <= maxChars) return rawDataUri;
      const mime = preserveTransparency ? 'image/webp' : 'image/jpeg';
      const commaIdx = rawDataUri.indexOf(',');
      const base64Body = commaIdx >= 0 ? rawDataUri.slice(commaIdx + 1) : rawDataUri;
      const boundedBody = base64Body.slice(0, maxChars - 32);
      return `data:${mime};base64,${boundedBody}`;
    }

    // Browser HTML5 Canvas compression
    return new Promise<string>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          let targetW = img.naturalWidth || img.width || maxWidth;
          let targetH = img.naturalHeight || img.height || maxHeight;

          if (targetW > maxWidth || targetH > maxHeight) {
            const ratio = Math.min(maxWidth / targetW, maxHeight / targetH);
            targetW = Math.max(1, Math.round(targetW * ratio));
            targetH = Math.max(1, Math.round(targetH * ratio));
          }

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUri);
            return;
          }

          if (!preserveTransparency) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, targetW, targetH);
          } else {
            ctx.clearRect(0, 0, targetW, targetH);
          }

          ctx.drawImage(img, 0, 0, targetW, targetH);

          if (preserveTransparency) {
            const webpOut = canvas.toDataURL('image/webp', quality);
            if (webpOut && webpOut.startsWith('data:image/webp') && webpOut.length < 95000) {
              resolve(webpOut);
              return;
            }
            // Fallback to tighter scaled PNG if WebP is unsupported or still large
            if (targetW > 420 || targetH > 280) {
              const r2 = Math.min(420 / targetW, 280 / targetH);
              const c2 = document.createElement('canvas');
              c2.width = Math.max(1, Math.round(targetW * r2));
              c2.height = Math.max(1, Math.round(targetH * r2));
              const ctx2 = c2.getContext('2d');
              if (ctx2) {
                ctx2.clearRect(0, 0, c2.width, c2.height);
                ctx2.drawImage(img, 0, 0, c2.width, c2.height);
                const fallbackWebp = c2.toDataURL('image/webp', 0.78);
                if (fallbackWebp && fallbackWebp.startsWith('data:image/webp')) {
                  resolve(fallbackWebp);
                  return;
                }
                resolve(c2.toDataURL('image/png'));
                return;
              }
            }
            resolve(canvas.toDataURL('image/png'));
          } else {
            const jpegOut = canvas.toDataURL('image/jpeg', quality);
            resolve(jpegOut);
          }
        } catch (_) {
          resolve(rawDataUri);
        }
      };
      img.onerror = () => resolve(rawDataUri);
      img.src = rawDataUri;
    });
  }

  /**
   * Measures UTF-8 byte length of any JSON-serializable payload.
   */
  public static estimatePayloadBytes(payload: unknown): number {
    try {
      const json = JSON.stringify(payload ?? {});
      if (typeof Blob !== 'undefined') {
        return new Blob([json]).size;
      }
      if (typeof Buffer !== 'undefined') {
        return Buffer.byteLength(json, 'utf8');
      }
      return json.length;
    } catch (_) {
      return 0;
    }
  }

  /**
   * Computes net numeric/percentage adjustment from enabled custom financial rows positioned 'above_grand_total'.
   * Supports flat amounts (e.g. "-500", "AED 250", "(150)") and percentages of subtotal (e.g. "-10%", "5%").
   */
  public static computeCustomRowsAdjustment(
    customRows: Array<{ label?: string; value?: string; position?: string; isOmitted?: boolean }> | undefined | null,
    baseSubtotal: number = 0
  ): number {
    if (!Array.isArray(customRows) || customRows.length === 0) return 0;
    try {
      let totalAdjustment = 0;
      for (const row of customRows) {
        if (!row || typeof row !== 'object' || row.isOmitted) continue;
        if ((row.position || 'above_grand_total') !== 'above_grand_total') continue;
        const rawVal = String(row.value || '').trim();
        if (!rawVal || rawVal.includes('@')) continue;

        const labelLower = String(row.label || '').toLowerCase();
        const isDiscountLabel = /\b(discount|rebate|deduction|less|credit|allowance)\b/i.test(labelLower);
        const isNegativeFormatted = rawVal.startsWith('-') || (rawVal.startsWith('(') && rawVal.endsWith(')'));

        const pctMatch = rawVal.match(/([+-]?\d+(?:\.\d+)?)\s*%/);
        if (pctMatch) {
          const pct = parseFloat(pctMatch[1]);
          if (!Number.isNaN(pct)) {
            const absAmt = (Math.abs(pct) / 100) * (Number(baseSubtotal) || 0);
            const sign = pct < 0 || isNegativeFormatted || isDiscountLabel ? -1 : 1;
            totalAdjustment += sign * absAmt;
          }
          continue;
        }

        const cleanedNumStr = rawVal.replace(/[^0-9.-]/g, '');
        const parsedNum = parseFloat(cleanedNumStr);
        if (!Number.isNaN(parsedNum) && Number.isFinite(parsedNum)) {
          const absAmt = Math.abs(parsedNum);
          const sign = parsedNum < 0 || isNegativeFormatted || isDiscountLabel ? -1 : 1;
          totalAdjustment += sign * absAmt;
        }
      }
      return Math.round(totalAdjustment * 100) / 100;
    } catch {
      return 0;
    }
  }

  /**
   * Pre-save payload safeguard that guarantees any Quotation, QuotationPreset, or WorkspaceDocumentProfile
   * stays strictly compact for Firestore Enterprise 4 KiB read billing (targeting <= 48,000 bytes / <= 12 Read Units).
   * CRITICAL (DEF-10): Never slice a Base64 `data:image/...;base64,...` string mid-stream, as truncating
   * Base64 data produces invalid/corrupted binary image streams. Instead, deduplicate redundant brand assets
   * and offload inline flyer/line-item data URIs into IndexedDB via `offloadDataUriToLocalStore`.
   */
  public static sanitizePayloadForFirestoreLimit<T>(payload: T, maxBytes: number = 48000): T {
    if (!payload || typeof payload !== 'object') return payload;

    const clone: any = JSON.parse(JSON.stringify(payload));
    const docHint = clone.id || clone.quote_number || 'quote';

    // Always deduplicate redundant top-level vs nested brand asset data URIs
    if (
      clone.header_config?.logoUrl &&
      clone.company_logo_url &&
      String(clone.company_logo_url).startsWith('data:')
    ) {
      delete clone.company_logo_url;
    }
    if (
      clone.footer_config?.companySealUrl &&
      clone.company_seal_url &&
      String(clone.company_seal_url).startsWith('data:')
    ) {
      delete clone.company_seal_url;
    }
    if (
      clone.signature_image_url &&
      String(clone.signature_image_url).startsWith('data:') &&
      ((Array.isArray(clone.signatories) && clone.signatories[0]?.signature_url) ||
        clone.footer_config?.signatureImageUrl)
    ) {
      delete clone.signature_image_url;
    }

    // Always offload flyer_attachments inline data: URIs to local IndexedDB store so Firestore documents never carry PDF/image blobs
    if (Array.isArray(clone.flyer_attachments) && clone.flyer_attachments.length > 0) {
      clone.flyer_attachments = clone.flyer_attachments.map((att: any, idx: number) => {
        if (!att || typeof att !== 'object') return att;
        const copy = { ...att };
        if (typeof copy.url === 'string' && copy.url.startsWith('data:')) {
          const storageKey = offloadDataUriToLocalStore(copy.url, copy.id || `${docHint}_flyer_${idx}`);
          copy.storage_key = copy.storage_key || storageKey;
          copy.is_local_only = true;
          copy.url = '';
        }
        if (typeof copy.dataUrl === 'string' && copy.dataUrl.startsWith('data:')) {
          const storageKey = offloadDataUriToLocalStore(copy.dataUrl, copy.id || `${docHint}_flyer_data_${idx}`);
          copy.storage_key = copy.storage_key || storageKey;
          copy.is_local_only = true;
          copy.dataUrl = '';
        }
        if (Array.isArray(copy.renderedPages)) {
          copy.renderedPages = copy.renderedPages.map((pg: any, pIdx: number) => {
            if (typeof pg === 'string' && pg.startsWith('data:')) {
              offloadDataUriToLocalStore(pg, `${copy.id || docHint}_page_${pIdx}`);
              return '';
            }
            if (pg && typeof pg === 'object' && typeof pg.dataUrl === 'string' && pg.dataUrl.startsWith('data:')) {
              const pageKey = offloadDataUriToLocalStore(pg.dataUrl, `${copy.id || docHint}_page_${pIdx}`);
              return { ...pg, storage_key: pageKey, dataUrl: '' };
            }
            return pg;
          });
        }
        if (Array.isArray(copy.rendered_pages)) {
          copy.rendered_pages = copy.rendered_pages.map((pg: any, pIdx: number) => {
            if (typeof pg === 'string' && pg.startsWith('data:')) {
              offloadDataUriToLocalStore(pg, `${copy.id || docHint}_rpage_${pIdx}`);
              return '';
            }
            if (pg && typeof pg === 'object' && typeof pg.dataUrl === 'string' && pg.dataUrl.startsWith('data:')) {
              const pageKey = offloadDataUriToLocalStore(pg.dataUrl, `${copy.id || docHint}_rpage_${pIdx}`);
              return { ...pg, storage_key: pageKey, dataUrl: '' };
            }
            return pg;
          });
        }
        return copy;
      });
    }

    // Offload oversized line_items data: URIs (> 16 KB) to local storage keys without deleting custom images on catalog-linked items
    const storageKeyMap: Record<'image_url' | 'secondary_image_url' | 'datasheet_url', string> = {
      image_url: 'image_storage_key',
      secondary_image_url: 'secondary_image_storage_key',
      datasheet_url: 'datasheet_storage_key'
    };
    if (Array.isArray(clone.line_items) && clone.line_items.length > 0) {
      clone.line_items = clone.line_items.map((item: any, idx: number) => {
        if (!item || typeof item !== 'object') return item;
        const itemCopy = { ...item };
        for (const field of ['image_url', 'secondary_image_url', 'datasheet_url'] as const) {
          const val = itemCopy[field];
          const storageKeyField = storageKeyMap[field];
          if (typeof val === 'string' && val.startsWith('data:') && val.length > INLINE_DATA_URI_MAX_BYTES) {
            const key = offloadDataUriToLocalStore(
              val,
              itemCopy[storageKeyField] || `${itemCopy.id || docHint}_${field}_${idx}`
            );
            itemCopy[storageKeyField] = key;
            itemCopy[field] = '';
          }
        }
        return itemCopy;
      });
    }

    // If still above maxBytes (48 KB), offload remaining non-critical inline data URIs in line_items
    if (this.estimatePayloadBytes(clone) > maxBytes && Array.isArray(clone.line_items)) {
      clone.line_items = clone.line_items.map((item: any, idx: number) => {
        if (!item || typeof item !== 'object') return item;
        const itemCopy = { ...item };
        for (const field of ['image_url', 'secondary_image_url', 'datasheet_url'] as const) {
          const val = itemCopy[field];
          const storageKeyField = storageKeyMap[field];
          if (typeof val === 'string' && val.startsWith('data:')) {
            const key = offloadDataUriToLocalStore(
              val,
              itemCopy[storageKeyField] || `${itemCopy.id || docHint}_${field}_${idx}`
            );
            itemCopy[storageKeyField] = key;
            itemCopy[field] = '';
          }
        }
        return itemCopy;
      });
    }

    return clone as T;
  }

  public static cloneQuotationAsNextRevision(
    source: Quotation,
    existingRevisions?: Quotation[],
    liveRefreshContext?: {
      enquiry?: any;
      profile?: Partial<WorkspaceDocumentProfile> | null;
    }
  ): Quotation {
    const resolveRevNum = (rev: unknown): number =>
      typeof rev === 'number' && Number.isFinite(rev) ? rev : 1;
    const nextRev =
      Math.max(
        resolveRevNum(source.revision_number),
        ...(existingRevisions || []).map((q) => resolveRevNum(q.revision_number))
      ) + 1;

    const freshId = `quote_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const wsId = source.workspace_id || source.workspaceId || 'ws_default';

    const stripKnownRevSuffix = (str: string) =>
      str
        .replace(/-R\d+$/i, '')
        .replace(/\/Rev\.?\s*\d+$/i, '')
        .replace(/\s*\(Rev\.?\s*\d+\)$/i, '')
        .trim();

    const baseQuoteNumber = stripKnownRevSuffix(
      source.quote_number || source.formatted_quote_ref || 'QT-0001'
    );

    const suffixMode = source.recipient_config?.revisionSuffixMode || 'hyphen';
    const rawSourceFormatted = (source.formatted_quote_ref || '').trim();
    const rawBaseFormatted = stripKnownRevSuffix(rawSourceFormatted || baseQuoteNumber);
    const formattedQuoteRef =
      suffixMode === 'custom' && rawSourceFormatted
        ? /-R\d+$/i.test(rawSourceFormatted)
          ? rawSourceFormatted.replace(/-R\d+$/i, `-R${nextRev}`)
          : /\/Rev\.?\s*\d+$/i.test(rawSourceFormatted)
          ? rawSourceFormatted.replace(/\/Rev\.?\s*\d+$/i, `/Rev.${nextRev}`)
          : /\(Rev\.?\s*\d+\)$/i.test(rawSourceFormatted)
          ? rawSourceFormatted.replace(/\(Rev\.?\s*\d+\)$/i, `(Rev ${nextRev})`)
          : rawSourceFormatted
        : suffixMode === 'hidden'
        ? rawBaseFormatted
        : suffixMode === 'slash'
        ? `${rawBaseFormatted}/Rev.${nextRev}`
        : suffixMode === 'parens'
        ? `${rawBaseFormatted} (Rev ${nextRev})`
        : `${rawBaseFormatted}-R${nextRev}`;

    // Deep-clone line_items preserving all Phase 1–3.2 properties
    const clonedLineItems = Array.isArray(source.line_items)
      ? source.line_items.map((item) => {
          const clonedAttributes = Array.isArray(item.attributes)
            ? item.attributes.map((attr) => ({ ...attr }))
            : undefined;
          const clonedTechAttributes = Array.isArray(item.technical_attributes)
            ? item.technical_attributes.map((attr) => ({ ...attr }))
            : item.technical_attributes && typeof item.technical_attributes === 'object'
            ? { ...item.technical_attributes }
            : undefined;
          const itemAny = item as any;
          const clonedSpecs = Array.isArray(itemAny.specs)
            ? itemAny.specs.map((s: any) => ({ ...s }))
            : undefined;
          const clonedSubComponents = Array.isArray(item.sub_components)
            ? item.sub_components.map((sub, sIdx) => ({
                ...sub,
                id: sub.id || `${item.id || 'item'}_sub_${sIdx}`,
                page_break_after: Boolean(sub.page_break_after),
                ...(typeof sub.row_spacer_after_mm === 'number'
                  ? { row_spacer_after_mm: sub.row_spacer_after_mm }
                  : {}),
                ...(sub.row_note !== undefined ? { row_note: sub.row_note } : {}),
                row_highlight: Boolean(sub.row_highlight),
                row_bold: Boolean(sub.row_bold),
                hide_row_price: Boolean(sub.hide_row_price),
                ...(sub.specifications ? { specifications: { ...sub.specifications } } : {})
              }))
            : undefined;
          return {
            ...item,
            ...(clonedAttributes !== undefined ? { attributes: clonedAttributes } : {}),
            ...(clonedTechAttributes !== undefined
              ? { technical_attributes: clonedTechAttributes }
              : {}),
            ...(Array.isArray(item.visible_attributes)
              ? { visible_attributes: [...item.visible_attributes] }
              : {}),
            ...(Array.isArray(item.hidden_attributes)
              ? { hidden_attributes: [...item.hidden_attributes] }
              : {}),
            ...(clonedSpecs !== undefined ? { specs: clonedSpecs } : {}),
            ...(clonedSubComponents !== undefined ? { sub_components: clonedSubComponents } : {}),
            page_break_after: Boolean(item.page_break_after),
            ...(typeof item.row_spacer_after_mm === 'number'
              ? { row_spacer_after_mm: item.row_spacer_after_mm }
              : {}),
            ...(item.row_note !== undefined ? { row_note: item.row_note } : {}),
            ...(typeof item.qty_ordered === 'number' ? { qty_ordered: item.qty_ordered } : {}),
            ...(typeof item.qty_delivered === 'number' ? { qty_delivered: item.qty_delivered } : {}),
            ...(typeof item.qty_balance === 'number' ? { qty_balance: item.qty_balance } : {}),
            ...(item.serial_batch_no !== undefined ? { serial_batch_no: item.serial_batch_no } : {}),
            row_highlight: Boolean(item.row_highlight),
            row_bold: Boolean(item.row_bold),
            hide_row_price: Boolean(item.hide_row_price),
            is_optional: Boolean(item.is_optional)
          };
        })
      : [];

    // Deep-clone layout_blocks preserving page_break & spacer configurations
    const clonedLayoutBlocks = Array.isArray(source.layout_blocks)
      ? source.layout_blocks.map((block) => ({
          ...block,
          ...(typeof block.spacer_height_mm === 'number'
            ? { spacer_height_mm: block.spacer_height_mm }
            : {}),
          ...(typeof block.spacer_fill_remaining === 'boolean'
            ? { spacer_fill_remaining: block.spacer_fill_remaining }
            : {}),
          ...(typeof block.show_continuation_header === 'boolean'
            ? { show_continuation_header: block.show_continuation_header }
            : {}),
          ...(typeof block.showAlternateTotalWithOptionals === 'boolean'
            ? { showAlternateTotalWithOptionals: block.showAlternateTotalWithOptionals }
            : {}),
          ...(typeof block.alternateTotalWithOptionalsLabel === 'string'
            ? { alternateTotalWithOptionalsLabel: block.alternateTotalWithOptionalsLabel }
            : {})
        }))
      : undefined;

    // Deep-clone visible_columns
    const clonedVisibleColumns = source.visible_columns
      ? {
          ...source.visible_columns,
          ...(Array.isArray(source.visible_columns.hiddenAttributeKeys)
            ? { hiddenAttributeKeys: [...source.visible_columns.hiddenAttributeKeys] }
            : {}),
          ...(Array.isArray(source.visible_columns.attributeLayoutOrder)
            ? { attributeLayoutOrder: [...source.visible_columns.attributeLayoutOrder] }
            : {}),
          ...(Array.isArray(source.visible_columns.attributeLineBreaksAfter)
            ? { attributeLineBreaksAfter: [...source.visible_columns.attributeLineBreaksAfter] }
            : {}),
          ...(Array.isArray(source.visible_columns.attributeFullWidthKeys)
            ? { attributeFullWidthKeys: [...source.visible_columns.attributeFullWidthKeys] }
            : {}),
          ...(typeof source.visible_columns.balanceOrphanAttributeRow === 'boolean'
            ? { balanceOrphanAttributeRow: source.visible_columns.balanceOrphanAttributeRow }
            : {})
        }
      : undefined;

    // Deep-clone flyer_attachments preserving show_title_on_annex, render_as_annex_page, page_placement, full_bleed, and exclude_from_page_count
    const clonedFlyerAttachments = Array.isArray(source.flyer_attachments)
      ? source.flyer_attachments.map((att) => ({
          ...att,
          show_title_on_annex: this.resolveShowTitleOnAnnex(att),
          page_placement:
            att.page_placement ||
            (att.render_as_annex_page === false ? 'index_only' : 'annex_after'),
          full_bleed: Boolean(att.full_bleed),
          exclude_from_page_count: Boolean(att.exclude_from_page_count)
        }))
      : undefined;

    // Deep-clone configs and bank snapshots
    const clonedSelectedBank = source.selectedBank
      ? { ...source.selectedBank }
      : source.selected_bank
      ? { ...source.selected_bank }
      : undefined;

    const clonedAppliedBank = source.applied_bank_account
      ? { ...source.applied_bank_account }
      : undefined;

    const clonedFooterConfig = source.footer_config
      ? {
          ...source.footer_config,
          ...(source.footer_config.selectedBank
            ? { selectedBank: { ...source.footer_config.selectedBank } }
            : {}),
          ...(Array.isArray(source.footer_config.customFooterPills)
            ? { customFooterPills: [...source.footer_config.customFooterPills] }
            : {})
        }
      : undefined;

    const clonedHeaderConfig = source.header_config
      ? {
          ...source.header_config,
          logoUrl: source.header_config.logoUrl ?? source.company_logo_url,
          ...(Array.isArray(source.header_config.headerFields)
            ? { headerFields: source.header_config.headerFields.map((f) => ({ ...f })) }
            : {}),
          ...(source.header_config.pageHeaderOverrides
            ? (() => {
                const cleaned = this.sanitizePageHeaderOverrides(
                  source.header_config.pageHeaderOverrides
                );
                return { pageHeaderOverrides: cleaned };
              })()
            : {})
        }
      : source.company_logo_url
      ? { logoUrl: source.company_logo_url }
      : undefined;

    const clonedRecipientConfig = source.recipient_config
      ? {
          ...source.recipient_config,
          ...(Array.isArray(source.recipient_config.recipientFieldRows)
            ? {
                recipientFieldRows: source.recipient_config.recipientFieldRows.map((r) => ({ ...r }))
              }
            : {}),
          ...(Array.isArray(source.recipient_config.offerFieldRows)
            ? {
                offerFieldRows: source.recipient_config.offerFieldRows.map((r) => ({ ...r }))
              }
            : {})
        }
      : undefined;

    const clonedSignatories = Array.isArray(source.signatories)
      ? source.signatories.map((sig) => ({ ...sig }))
      : undefined;

    const liveEnq = liveRefreshContext?.enquiry;
    const liveProf = liveRefreshContext?.profile;

    const clonedClientSnapshot = source.client_snapshot
      ? {
          ...source.client_snapshot,
          ...(liveEnq
            ? {
                entity_name:
                  liveEnq.company_name ||
                  liveEnq.client_company ||
                  source.client_snapshot.entity_name,
                contact_person:
                  liveEnq.contact_person_name ||
                  source.client_snapshot.contact_person,
                client_contact_person:
                  liveEnq.contact_person_name ||
                  source.client_snapshot.client_contact_person ||
                  source.client_snapshot.contact_person,
                address:
                  liveEnq.project_location ||
                  source.client_snapshot.address,
                client_address:
                  liveEnq.project_location ||
                  source.client_snapshot.client_address ||
                  source.client_snapshot.address
              }
            : {})
        }
      : { entity_name: liveEnq?.company_name || liveEnq?.client_company || 'Valued Client' };

    const clonedSenderSnapshot = source.sender_snapshot
      ? {
          ...source.sender_snapshot,
          ...(liveProf
            ? {
                entity_name:
                  liveProf.legal_entity_name || source.sender_snapshot.entity_name,
                email: liveProf.email || source.sender_snapshot.email,
                phone: liveProf.phone || source.sender_snapshot.phone,
                address:
                  [
                    liveProf.address_line_1,
                    liveProf.address_line_2,
                    liveProf.city,
                    liveProf.country
                  ]
                    .filter(Boolean)
                    .join(', ') || source.sender_snapshot.address,
                trn: liveProf.trn || source.sender_snapshot.trn
              }
            : {})
        }
      : { entity_name: liveProf?.legal_entity_name || 'Commercial Entity' };

    const clonedOmittedFields = source.omitted_fields
      ? { ...source.omitted_fields }
      : undefined;

    const now = new Date().toISOString();

    return {
      ...source,
      id: freshId,
      workspace_id: wsId,
      workspaceId: wsId,
      quote_number: baseQuoteNumber,
      revision_number: nextRev,
      formatted_quote_ref: formattedQuoteRef,
      status: 'Draft',
      parent_quotation_id: source.id,
      parent_quote_id: source.id,
      superseded_by_id: undefined,
      client_snapshot: clonedClientSnapshot,
      sender_snapshot: clonedSenderSnapshot,
      omitted_fields: clonedOmittedFields,
      auto_paginate_items: Boolean(source.auto_paginate_items),
      line_items: clonedLineItems,
      layout_blocks: clonedLayoutBlocks,
      visible_columns: clonedVisibleColumns,
      flyer_attachments: clonedFlyerAttachments,
      show_submittals_index: source.show_submittals_index,
      footer_config: clonedFooterConfig,
      header_config: clonedHeaderConfig,
      recipient_config: clonedRecipientConfig,
      remittanceBankId: source.remittanceBankId || source.remittance_bank_id,
      remittance_bank_id: source.remittance_bank_id || source.remittanceBankId,
      selectedBank: clonedSelectedBank,
      selected_bank: clonedSelectedBank ? { ...clonedSelectedBank } : undefined,
      applied_bank_account: clonedAppliedBank,
      signatories: clonedSignatories,
      globalCardRadius: source.globalCardRadius,
      cardsOrder: source.cardsOrder,
      subjectPlacement: source.subjectPlacement,
      fontSizeScale: source.fontSizeScale || source.font_size_scale,
      font_size_scale: source.font_size_scale || source.fontSizeScale,
      table_density: source.table_density,
      table_font_scale: source.table_font_scale,
      block_style: source.block_style,
      theme_accent: source.theme_accent,
      customThemeColor: source.customThemeColor,
      company_logo_url: source.company_logo_url || source.header_config?.logoUrl,
      company_seal_url: source.company_seal_url || source.footer_config?.companySealUrl,
      signature_image_url: source.signature_image_url,
      document_type: source.document_type || 'quotation',
      ...(source.delivery_metadata ? { delivery_metadata: { ...source.delivery_metadata } } : {}),
      ...(source.purchase_order_metadata
        ? { purchase_order_metadata: { ...source.purchase_order_metadata } }
        : {}),
      ...(source.receipt_metadata ? { receipt_metadata: { ...source.receipt_metadata } } : {}),
      ...(source.payment_voucher_metadata
        ? {
            payment_voucher_metadata: {
              ...source.payment_voucher_metadata,
              ...(Array.isArray(source.payment_voucher_metadata.allocated_bills)
                ? {
                    allocated_bills: source.payment_voucher_metadata.allocated_bills.map((b) => ({
                      ...b
                    }))
                  }
                : {}),
              ...(Array.isArray(source.payment_voucher_metadata.allocations)
                ? {
                    allocations: source.payment_voucher_metadata.allocations.map((a) => ({
                      ...a
                    }))
                  }
                : {}),
              ...(source.payment_voucher_metadata.beneficiary_bank_details
                ? {
                    beneficiary_bank_details: {
                      ...source.payment_voucher_metadata.beneficiary_bank_details
                    }
                  }
                : {})
            }
          }
        : {}),
      ...(source.vendor_return_metadata
        ? { vendor_return_metadata: { ...source.vendor_return_metadata } }
        : {}),
      created_at: now,
      updatedAt: now
    };
  }

  /**
   * Marks earlier revisions in the same commercial quotation chain as 'Superseded' with superseded_by_id: activeRevisionId,
   * leaving explicitly 'Rejected' (or 'Declined') revisions and non-quotation auxiliary documents untouched.
   */
  public static markPreviousRevisionsSuperseded(
    revisions: Quotation[],
    activeRevisionId: string
  ): Quotation[] {
    if (!Array.isArray(revisions)) return [];
    const activeQuote = revisions.find((r) => r.id === activeRevisionId);
    const activeDocType = activeQuote?.document_type || 'quotation';
    // Auxiliary documents (Delivery Notes, POs, Receipts, Payment Vouchers, Return Notes) never supersede commercial quotations
    if (activeDocType !== 'quotation') {
      return revisions.map((rev) => ({ ...rev }));
    }
    const activeRevNum = activeQuote?.revision_number;

    return revisions.map((rev) => {
      if (rev.id === activeRevisionId) {
        return { ...rev };
      }
      if ((rev.document_type || 'quotation') !== 'quotation') {
        return { ...rev };
      }
      // Leave explicitly Rejected or Declined revisions untouched
      if (rev.status === 'Rejected' || rev.status === 'Declined') {
        return { ...rev };
      }
      // Only supersede strictly earlier revision numbers (never mark a same-revision or higher-revision record as Superseded)
      if (
        typeof activeRevNum === 'number' &&
        typeof rev.revision_number === 'number' &&
        rev.revision_number >= activeRevNum
      ) {
        return { ...rev };
      }
      return {
        ...rev,
        status: 'Superseded',
        superseded_by_id: activeRevisionId
      };
    });
  }

  /**
   * Builds a deterministic Enquiry pipeline sync payload from a Quotation,
   * accurately computing net subtotal (Excl. VAT) in AED as the canonical deal value (`value_aed` / `quoted_amount`)
   * and mapping line items and commercial terms for bi-directional sync back to the parent Enquiry.
   */
  public static buildEnquiryQuotationSyncPayload(
    quotation: Quotation
  ): EnquiryQuotationSyncPayload & { currency?: string } {
    const hasItems = Array.isArray(quotation.line_items) && quotation.line_items.length > 0;
    const calcTotals = hasItems
      ? this.calculateTotals(
          quotation.line_items,
          quotation.freight_amount || 0,
          quotation.tax_mode || 'taxes_extra',
          quotation.tax_rate_percent ?? 5,
          quotation.option_display_mode
        )
      : null;

    const rawSubtotal = calcTotals
      ? quotation.tax_mode === 'tax_calculated'
        ? this.roundCurrency(calcTotals.subtotal - calcTotals.tax_amount)
        : calcTotals.subtotal
      : quotation.tax_mode === 'tax_calculated' && quotation.tax_amount
      ? this.roundCurrency(Number(quotation.subtotal ?? quotation.grand_total ?? 0) - Number(quotation.tax_amount || 0))
      : Number(quotation.subtotal ?? quotation.grand_total ?? 0);
    const rawGrandTotal = calcTotals
      ? calcTotals.grand_total
      : Number(quotation.grand_total ?? quotation.subtotal ?? 0);

    const fxRates: Record<string, number> = {
      AED: 1,
      USD: 3.6725,
      EUR: 4.0,
      GBP: 4.65,
      SAR: 0.979,
      QAR: 1.008,
      KWD: 11.95,
      OMR: 9.54,
      BHD: 9.74,
      INR: 0.044,
      CNY: 0.51
    };
    const fxToAed = fxRates[String(quotation.currency || 'AED').trim().toUpperCase()] ?? 1;
    const subtotalAed = this.roundCurrency(rawSubtotal * fxToAed);
    const grandTotalAed = this.roundCurrency(rawGrandTotal * fxToAed);

    const canonicalRef = this.sanitizeCanonicalQuoteRef(
      quotation.formatted_quote_ref || quotation.quote_number || ''
    );

    const mappedEnquiryLineItems = hasItems
      ? quotation.line_items.map((qi, idx) => {
          const qty = Number(qi.quantity) || 1;
          const uPrice = Number(qi.unit_price) || 0;
          const tPrice =
            qi.total_price !== undefined
              ? this.roundCurrency(Number(qi.total_price) || 0)
              : qi.line_total !== undefined
              ? this.roundCurrency(Number(qi.line_total) || 0)
              : this.roundCurrency(qty * uPrice);
          const deliveryVal =
            (qi as any).lead_time_note ||
            qi.availability ||
            (qi as any).delivery_time ||
            (qi as any).lead_time ||
            'Ex-Stock / Standard';
          const optGroup =
            qi.option ||
            qi.option_group ||
            (qi.is_optional ? 'Optional / Add-On' : 'Default / Included');
          const isBaselineOpt =
            !optGroup || optGroup === 'Default / Included' || optGroup === 'Baseline / All';
          const isStrictlyOptional =
            optGroup === 'Optional / Add-On' ||
            /optional|add-on/i.test(optGroup) ||
            (Boolean(qi.is_optional) && !/^option\s+[a-z0-9]/i.test(optGroup));
          return {
            id: qi.id || `item_${idx + 1}`,
            product_id: qi.product_id,
            sku: qi.sku,
            product_sku: qi.product_sku ?? qi.sku,
            variant_id: qi.variant_id,
            variant_name: qi.variant_name,
            product_type: (qi as any).product_type,
            item_type: qi.item_type as any,
            charge_type: (qi as any).charge_type,
            item_name: qi.item_name || `Item #${idx + 1}`,
            description: qi.description || '',
            quantity: qty,
            unit: (qi.unit as any) || 'Nos',
            unit_price: uPrice,
            cost_price: qi.cost_price,
            total_price: tPrice,
            brand_make: qi.brand_make,
            model_part_no: qi.model_part_no,
            country_of_origin: qi.country_of_origin,
            hs_code: qi.hs_code,
            lead_time_note: deliveryVal,
            delivery_time: deliveryVal,
            lead_time: deliveryVal,
            availability: deliveryVal,
            specifications: {
              ...((qi as any).specifications || {}),
              ...(deliveryVal ? { Delivery: deliveryVal, 'Lead Time': deliveryVal } : {})
            },
            option: optGroup,
            item_option: isBaselineOpt ? '' : optGroup,
            option_group: qi.option_group ?? (isBaselineOpt ? undefined : optGroup),
            option_designation: optGroup,
            option_scope_notes: qi.option_scope_notes,
            is_optional: isStrictlyOptional,
            attributes: Array.isArray(qi.attributes) ? qi.attributes : [],
            technical_attributes: (qi as any).technical_attributes,
            visible_attributes: qi.visible_attributes,
            hidden_attributes: qi.hidden_attributes,
            attribute_order: qi.attribute_order,
            attribute_line_breaks_after: qi.attribute_line_breaks_after,
            attribute_full_width_keys: qi.attribute_full_width_keys,
            image_url: qi.image_url,
            image_storage_key: (qi as any).image_storage_key,
            secondary_image_url: qi.secondary_image_url,
            secondary_image_storage_key: (qi as any).secondary_image_storage_key,
            image_caption: qi.image_caption,
            secondary_image_caption: qi.secondary_image_caption,
            image_adjustments: qi.image_adjustments,
            image_display_override: qi.image_display_override,
            image_size_override: qi.image_size_override,
            image_aspect_override: qi.image_aspect_override,
            row_note: qi.row_note,
            row_highlight: qi.row_highlight,
            row_bold: qi.row_bold,
            hide_row_price: qi.hide_row_price,
            page_break_after: qi.page_break_after,
            row_spacer_after_mm: qi.row_spacer_after_mm,
            datasheet_attachment: qi.datasheet_attachment,
            include_datasheet_in_quote: qi.include_datasheet_in_quote !== false,
            is_composite_set: qi.is_composite_set,
            sub_components: qi.sub_components,
            package_pricing_mode: qi.package_pricing_mode,
            section: qi.section,
            scale_sub_components_with_parent: qi.scale_sub_components_with_parent
          };
        })
      : undefined;

    return {
      active_quotation_id: quotation.id || '',
      latest_quote_ref: canonicalRef,
      quoted_amount: subtotalAed,
      subtotal_aed: subtotalAed,
      grand_total_aed: grandTotalAed,
      currency: quotation.currency || undefined,
      quotation_status: quotation.status || 'Draft',
      latest_revision_number:
        typeof quotation.revision_number === 'number' ? quotation.revision_number : 1,
      line_items: mappedEnquiryLineItems,
      subject: quotation.subject || quotation.quotation_subject || undefined,
      validity_days: typeof quotation.validity_days === 'number' ? quotation.validity_days : undefined,
      valid_until: quotation.valid_until || undefined,
      price_basis: quotation.price_basis || undefined,
      delivery_period: quotation.delivery_period || undefined,
      payment_terms: quotation.payment_terms || undefined,
      tax_mode: quotation.tax_mode || undefined,
      prepared_by: quotation.prepared_by || undefined
    };
  }

  /**
   * Synchronizes superseded status across previous revisions for the enquiry and updates
   * the parent Enquiry record with the latest quotation sync payload (including line items and commercial terms).
   */
  public static async syncQuotationRevisionAndEnquiry(
    quotation: Quotation
  ): Promise<EnquiryQuotationSyncPayload> {
    const syncPayload = this.buildEnquiryQuotationSyncPayload(quotation);
    const now = new Date().toISOString();
    const docType = quotation.document_type || 'quotation';
    const rawRef = String(quotation.formatted_quote_ref || quotation.quote_number || '').trim();

    // Only commercial quotations ('quotation') supersede earlier quote revisions or overwrite Enquiry quoted_amount
    if (docType !== 'quotation' || /^(?:DO|PO|REC|PV|MRN|DN)-/i.test(rawRef)) {
      return syncPayload;
    }

    if (quotation.enquiry_id && quotation.id) {
      try {
        const wsId = quotation.workspace_id || quotation.workspaceId || 'ws_default';
        const existingRevisions = (await this.getQuotationsForEnquiry(quotation.enquiry_id, wsId)).filter(
          (r) => !r.document_type || r.document_type === 'quotation'
        );
        if (existingRevisions.length > 1) {
          const originalMap = new Map(existingRevisions.map((r) => [r.id, r]));
          const updatedChain = this.markPreviousRevisionsSuperseded(
            existingRevisions,
            quotation.id
          );
          for (const rev of updatedChain) {
            const orig = rev.id ? originalMap.get(rev.id) : undefined;
            const alreadySuperseded =
              orig?.status === 'Superseded' && orig?.superseded_by_id === quotation.id;
            if (
              rev.id &&
              rev.id !== quotation.id &&
              rev.status === 'Superseded' &&
              rev.superseded_by_id === quotation.id &&
              !alreadySuperseded
            ) {
              await this.updateQuotation(rev.id, {
                status: 'Superseded',
                superseded_by_id: quotation.id,
                updatedAt: now
              });
            }
          }
        }
      } catch (_) {}

      try {
        const enquiryUpdatePayload: Record<string, any> = {
          active_quotation_id: syncPayload.active_quotation_id,
          latest_quote_ref: syncPayload.latest_quote_ref,
          quote_ref_no: syncPayload.latest_quote_ref,
          quoted_amount: syncPayload.quoted_amount,
          value_aed: syncPayload.quoted_amount,
          quotation_status: syncPayload.quotation_status,
          latest_revision_number: syncPayload.latest_revision_number,
          ...(Array.isArray(syncPayload.line_items) && syncPayload.line_items.length > 0
            ? { line_items: syncPayload.line_items }
            : {}),
          ...(syncPayload.subject ? { subject: syncPayload.subject } : {}),
          ...(syncPayload.validity_days !== undefined ? { validity_days: syncPayload.validity_days } : {}),
          ...(syncPayload.valid_until ? { valid_until: syncPayload.valid_until } : {}),
          ...(syncPayload.price_basis ? { price_basis: syncPayload.price_basis } : {}),
          ...(syncPayload.delivery_period ? { delivery_period: syncPayload.delivery_period } : {}),
          ...(syncPayload.payment_terms ? { payment_terms: syncPayload.payment_terms } : {}),
          ...(syncPayload.tax_mode ? { tax_mode: syncPayload.tax_mode } : {}),
          updated_at: now,
          updatedAt: now
        };

        await safeUpdateDoc(
          'enquiries',
          quotation.enquiry_id,
          this.sanitizePayloadForFirestoreLimit(enquiryUpdatePayload, 48000)
        );

        try {
          const localEnquiries = (await getFromLocalStore<any>('enquiries')) || [];
          if (localEnquiries.length > 0) {
            const updatedLocal = localEnquiries.map((e: any) =>
              e.id === quotation.enquiry_id ? { ...e, ...enquiryUpdatePayload } : e
            );
            await saveToLocalStore('enquiries', updatedLocal);
          }
        } catch (_) {}
      } catch (_) {}
    }

    return syncPayload;
  }

  /**
   * Deserializes and standardizes dual workspace fields for QuotationPreset entities.
   */
  public static inferPresetDocumentType(data: any): CommercialDocumentType {
    if (data?.document_type) return data.document_type as CommercialDocumentType;
    const name = String(data?.preset_name || '').trim();
    if (/(?:^|[\s\-_/(])PV(?:$|[\s\-_/)\]])|payment\s*voucher/i.test(name)) return 'payment_voucher';
    if (/(?:^|[\s\-_/(])DO(?:$|[\s\-_/)\]])|delivery\s*note/i.test(name)) return 'delivery_note';
    if (/(?:^|[\s\-_/(])PO(?:$|[\s\-_/)\]])|purchase\s*order/i.test(name)) return 'purchase_order';
    if (/(?:^|[\s\-_/(])REC(?:$|[\s\-_/)\]])|receipt/i.test(name)) return 'receipt';
    if (/(?:^|[\s\-_/(])MRN(?:$|[\s\-_/)\]])|material\s*return/i.test(name)) return 'material_return_note';
    if (/(?:^|[\s\-_/(])DN(?:$|[\s\-_/)\]])|debit\s*note/i.test(name)) return 'debit_note';
    return 'quotation';
  }

  public static docToPreset(id: string, data: any): QuotationPreset {
    if (!data) return { id, document_type: 'quotation' } as QuotationPreset;
    const wsId = data.workspace_id || data.workspaceId || 'ws_default';
    const resolvedLogoUrl = data.company_logo_url || data.header_config?.logoUrl;
    const resolvedSealUrl = data.company_seal_url || data.footer_config?.companySealUrl;
    return {
      ...data,
      id: id || data.id,
      workspace_id: wsId,
      workspaceId: wsId,
      document_type: this.inferPresetDocumentType(data),
      company_logo_url: resolvedLogoUrl,
      company_seal_url: resolvedSealUrl,
      is_default: Boolean(data.is_default),
      visible_columns: data.visible_columns || {},
      default_tax_mode: data.default_tax_mode || 'taxes_extra',
      default_validity_days: typeof data.default_validity_days === 'number' ? data.default_validity_days : 30,
      signatory_mode: data.signatory_mode || 'single'
    } as QuotationPreset;
  }

  /**
   * Creates a new initial quotation (Revision 0 / R0).
   */
  public static async createQuotation(
    data: Partial<Quotation> & {
      id?: string;
      revision_number?: number;
      formatted_quote_ref?: string;
      status?: Quotation['status'];
    }
  ): Promise<Quotation> {
    const wsId = data.workspace_id || data.workspaceId || 'ws_default';
    const quoteNumber = data.quote_number || `QT-${Date.now()}`;
    const revisionNumber = typeof data.revision_number === 'number' ? data.revision_number : 0;
    const formattedQuoteRef = data.formatted_quote_ref || `${quoteNumber}-R${revisionNumber}`;
    const createdAt = new Date().toISOString();
    const status = data.status || 'Draft';

    const quotationId = data.id || `quote_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const newQuotation: Quotation = this.sanitizePayloadForFirestoreLimit({
      enquiry_id: data.enquiry_id || '',
      client_snapshot: data.client_snapshot || { entity_name: 'Client' },
      line_items: data.line_items || [],
      tax_mode: data.tax_mode || 'taxes_extra',
      ...data,
      id: quotationId,
      workspace_id: wsId,
      workspaceId: wsId,
      quote_number: quoteNumber,
      revision_number: revisionNumber,
      formatted_quote_ref: formattedQuoteRef,
      status,
      created_at: createdAt
    });

    // Remote persistence
    try {
      await this.remoteWriteHooks.setDoc('quotations', quotationId, newQuotation);
    } catch (err) {
      if (isTerminalCloudWriteError(err)) {
        throw err;
      }
      // In offline or non-browser environments, persist locally
    }

    // Local IndexedDB / localStorage mirror
    try {
      const existing = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const updated = existing.filter((q) => q.id !== quotationId).concat(newQuotation);
      await saveToLocalStore(this.QUOTATIONS_STORE, updated);
    } catch (_) {}

    this.notifyWorkspaceSubscribers(wsId);
    return newQuotation;
  }

  /**
   * Creates a new revision from an existing quote:
   * 1. Marks the parent quote as 'Superseded'.
   * 2. Increments revision_number (R0 -> R1, R1 -> R2, etc.).
   * 3. Formats updated quote reference (e.g., QT-2026-0042-R1).
   * 4. Copies parent quote state, pricing adjustments, tax mode, validity, payment terms, and line items.
   */
  public static async createRevision(
    parentQuoteId: string,
    updates?: Partial<Quotation>
  ): Promise<Quotation> {
    const parent = await this.getQuotationById(parentQuoteId);
    if (!parent) {
      throw new Error(`Parent quote not found: ${parentQuoteId}`);
    }

    const wsId =
      updates?.workspace_id ||
      updates?.workspaceId ||
      parent.workspace_id ||
      parent.workspaceId ||
      'ws_default';

    let existingRevisions: Quotation[] = [];
    if (parent.enquiry_id) {
      try {
        existingRevisions = await this.getQuotationsForEnquiry(parent.enquiry_id, wsId);
      } catch (_) {}
    }

    const clonedBase = this.cloneQuotationAsNextRevision(parent, existingRevisions);
    const childQuotation: Quotation = this.sanitizePayloadForFirestoreLimit({
      ...clonedBase,
      ...updates,
      id: clonedBase.id,
      workspace_id: wsId,
      workspaceId: wsId,
      quote_number: clonedBase.quote_number,
      revision_number: clonedBase.revision_number,
      formatted_quote_ref: clonedBase.formatted_quote_ref,
      status: updates?.status || 'Draft',
      parent_quote_id: parentQuoteId,
      parent_quotation_id: parentQuoteId,
      line_items: updates?.line_items || clonedBase.line_items
    });

    // Persist the new child revision FIRST so a failed child write never leaves the parent orphaned as Superseded
    try {
      await this.remoteWriteHooks.setDoc('quotations', childQuotation.id!, childQuotation);
    } catch (err) {
      if (isTerminalCloudWriteError(err)) {
        throw err;
      }
    }

    // Mark parent quote as Superseded with superseded_by_id link only after child revision is persisted
    const now = new Date().toISOString();
    const updatedParent: Quotation = {
      ...parent,
      status: 'Superseded',
      superseded_by_id: childQuotation.id,
      updatedAt: now
    };

    try {
      await this.remoteWriteHooks.updateDoc('quotations', parentQuoteId, {
        status: 'Superseded',
        superseded_by_id: childQuotation.id,
        updatedAt: now
      });
    } catch (err) {
      if (isTerminalCloudWriteError(err)) {
        throw err;
      }
    }

    // Update local cache
    try {
      const existing = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const updated = existing
        .map((q) => (q.id === parentQuoteId ? updatedParent : q))
        .filter((q) => q.id !== childQuotation.id)
        .concat(childQuotation);
      await saveToLocalStore(this.QUOTATIONS_STORE, updated);
    } catch (_) {}

    this.notifyWorkspaceSubscribers(wsId);
    return childQuotation;
  }

  /**
   * Pure deterministic helper: Hydrates studio state fields from a Quotation (when editing or switching revisions)
   * or resets cleanly to profile/preset defaults (when opening a brand-new quotation), preventing any state leakage.
   */
  public static hydrateStudioStateFromQuotation(
    quotation: Quotation | null | undefined,
    profile?: WorkspaceDocumentProfile | null,
    defaultPreset?: QuotationPreset | null
  ) {
    if (!quotation && defaultPreset) {
      const fromPreset = this.hydrateFromPresetSnapshot(defaultPreset);
      return {
        activeQuotationId: '',
        parentQuotationId: undefined,
        revisionNumber: 1,
        formattedQuoteRefOverride: '',
        quotationStatus: 'Draft' as Quotation['status'],
        visibleColumns: { ...fromPreset.visibleColumns },
        layoutBlocks: fromPreset.layoutBlocks.map((b) => ({ ...b })),
        flyerAttachments: fromPreset.flyerAttachments.map((a) => ({ ...a })),
        showSubmittalsIndex: fromPreset.showSubmittalsIndex,
        tableDensity: fromPreset.tableDensity,
        fontSizeScale: fromPreset.fontSizeScale,
        tableFontScale: fromPreset.tableFontScale,
        blockStyle: fromPreset.blockStyle,
        globalCardRadius: fromPreset.globalCardRadius,
        cardsOrder: fromPreset.cardsOrder,
        subjectPlacement: fromPreset.subjectPlacement,
        recipientConfig: fromPreset.recipientConfig ? { ...fromPreset.recipientConfig } : undefined,
        recipientTemplates: { ...fromPreset.recipientTemplates },
        selectedBankId:
          fromPreset.remittanceBankId ||
          profile?.bank_accounts?.find((b) => b.is_default)?.id ||
          profile?.bank_accounts?.[0]?.id ||
          '',
        taxMode: fromPreset.defaultTaxMode,
        priceBasis: fromPreset.defaultPriceBasis,
        paymentTerms: fromPreset.defaultPaymentTerms,
        validityDays: fromPreset.defaultValidityDays,
        freightAmount: 0,
        taxRatePercent: 5,
        themeAccent: fromPreset.themeAccent || profile?.theme_accent || 'slate',
        customThemeColor: fromPreset.customThemeColor || profile?.customThemeColor || profile?.accent_color || '#0f172a',
        companyLogoUrl:
          fromPreset.companyLogoUrl ||
          fromPreset.headerConfig?.logoUrl ||
          profile?.logo_url ||
          '',
        headerConfig: { ...fromPreset.headerConfig },
        footerConfig: { ...fromPreset.footerConfig },
        companySealUrl:
          fromPreset.companySealUrl ||
          fromPreset.footerConfig?.companySealUrl ||
          profile?.company_seal_url ||
          profile?.stamp_seal_url ||
          '',
        signatureImageUrl: fromPreset.signatureImageUrl || profile?.signature_image_url || '',
        omittedFields: { ...(fromPreset.omittedFields || {}) },
        autoPaginateItems: Boolean(fromPreset.autoPaginateItems),
        documentType: 'quotation' as const,
        deliveryMetadata: undefined,
        purchaseOrderMetadata: undefined,
        receiptMetadata: undefined,
        paymentVoucherMetadata: undefined,
        vendorReturnMetadata: undefined
      };
    }

    const rawCols = quotation?.visible_columns || (profile as any)?.visible_columns || {};
    const resolvedUnitPrice =
      rawCols.showUnitPrice !== undefined
        ? rawCols.showUnitPrice !== false
        : rawCols.unit_price !== false;

    const visibleColumns = {
      ...rawCols,
      brand: rawCols.brand ?? true,
      model: rawCols.model ?? true,
      origin: rawCols.origin ?? true,
      availability: rawCols.availability ?? true,
      unit_price: resolvedUnitPrice,
      showUnitPrice: resolvedUnitPrice,
      showUom: rawCols.showUom !== false,
      showLineTotal: rawCols.showLineTotal !== false,
      showItemAttributes: rawCols.showItemAttributes !== false,
      attributeDisplayFormat: rawCols.attributeDisplayFormat || ('pills' as const),
      hiddenAttributeKeys: Array.isArray(rawCols.hiddenAttributeKeys)
        ? [...rawCols.hiddenAttributeKeys]
        : [],
      attributeLayoutOrder: Array.isArray(rawCols.attributeLayoutOrder)
        ? [...rawCols.attributeLayoutOrder]
        : [],
      attributeLineBreaksAfter: Array.isArray(rawCols.attributeLineBreaksAfter)
        ? [...rawCols.attributeLineBreaksAfter]
        : [],
      attributeFullWidthKeys: Array.isArray(rawCols.attributeFullWidthKeys)
        ? [...rawCols.attributeFullWidthKeys]
        : [],
      balanceOrphanAttributeRow: rawCols.balanceOrphanAttributeRow !== false,
      showAmountInWords:
        rawCols.showAmountInWords ??
        quotation?.amount_in_words_enabled ??
        profile?.amount_in_words_enabled ??
        true,
      showLineItemImages: Boolean(rawCols.showLineItemImages),
      lineItemImageLayout: (
        rawCols.lineItemImageLayout === 'column' ||
        rawCols.lineItemImageLayout === 'inline_left' ||
        rawCols.lineItemImageLayout === 'inline_right' ||
        rawCols.lineItemImageLayout === 'below_specs' ||
        rawCols.lineItemImageLayout === 'photo_schedule'
          ? rawCols.lineItemImageLayout
          : 'inline_left'
      ) as 'column' | 'inline' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule',
      lineItemImageColumnPosition: (rawCols.lineItemImageColumnPosition || 'before_desc') as 'before_desc' | 'after_desc',
      lineItemImageAutoCollapseColumn: rawCols.lineItemImageAutoCollapseColumn !== false,
      lineItemImageSize: (
        rawCols.lineItemImageSize === 'xs' ||
        rawCols.lineItemImageSize === 'sm' ||
        rawCols.lineItemImageSize === 'md' ||
        rawCols.lineItemImageSize === 'lg' ||
        rawCols.lineItemImageSize === 'xl' ||
        rawCols.lineItemImageSize === 'custom'
          ? rawCols.lineItemImageSize
          : 'md'
      ) as 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom',
      lineItemImageCustomWidthPx:
        typeof rawCols.lineItemImageCustomWidthPx === 'number'
          ? rawCols.lineItemImageCustomWidthPx
          : undefined,
      lineItemImageAspectRatio: (rawCols.lineItemImageAspectRatio || '1:1') as '1:1' | '4:3' | '16:9' | 'auto',
      lineItemImageObjectFit: (rawCols.lineItemImageObjectFit || 'contain') as 'contain' | 'cover',
      lineItemImageBgFill: (rawCols.lineItemImageBgFill || 'white') as 'transparent' | 'white' | 'slate',
      lineItemImageFrame: (rawCols.lineItemImageFrame || 'card') as 'card' | 'rounded' | 'minimal' | 'shadow',
      bomSubComponentImageMode: (rawCols.bomSubComponentImageMode || 'off') as 'off' | 'small' | 'match_parent',
      photoScheduleColumns: (rawCols.photoScheduleColumns === 2 ? 2 : 3) as 2 | 3,
      photoScheduleNewPage: Boolean(rawCols.photoScheduleNewPage)
    };

    const layoutBlocks = Array.isArray(quotation?.layout_blocks)
      ? quotation!.layout_blocks.map((b) => ({ ...b }))
      : [];

    const flyerAttachments = Array.isArray(quotation?.flyer_attachments)
      ? quotation!.flyer_attachments.map((att) => ({
          ...att,
          show_title_on_annex: this.resolveShowTitleOnAnnex(att),
          page_placement:
            att.page_placement ||
            (att.render_as_annex_page === false ? 'index_only' : 'annex_after'),
          full_bleed: Boolean(att.full_bleed),
          exclude_from_page_count: Boolean(att.exclude_from_page_count)
        }))
      : [];

    const showSubmittalsIndex =
      typeof quotation?.show_submittals_index === 'boolean'
        ? quotation.show_submittals_index
        : true;

    const selectedBankId =
      quotation?.remittanceBankId ||
      quotation?.remittance_bank_id ||
      quotation?.applied_bank_account?.id ||
      quotation?.footer_config?.remittanceBankId ||
      profile?.bank_accounts?.find((b) => b.is_default)?.id ||
      profile?.bank_accounts?.[0]?.id ||
      '';

    return {
      activeQuotationId: quotation?.id || '',
      parentQuotationId: quotation?.parent_quotation_id || quotation?.parent_quote_id,
      revisionNumber:
        quotation?.revision_number ?? (quotation as any)?.revision_no ?? 1,
      formattedQuoteRefOverride:
        quotation?.formatted_quote_ref ||
        (quotation as any)?.quote_ref_no ||
        quotation?.quote_number ||
        '',
      quotationStatus: (quotation?.status || 'Draft') as Quotation['status'],
      visibleColumns,
      layoutBlocks,
      flyerAttachments,
      showSubmittalsIndex,
      tableDensity: quotation?.table_density || profile?.table_density || 'comfortable',
      fontSizeScale:
        quotation?.fontSizeScale ||
        quotation?.font_size_scale ||
        profile?.fontSizeScale ||
        profile?.font_size_scale ||
        'standard',
      tableFontScale:
        quotation?.table_font_scale ||
        (profile as any)?.table_font_scale ||
        undefined,
      blockStyle: quotation?.block_style || profile?.block_style || 'framed',
      globalCardRadius:
        quotation?.globalCardRadius ||
        quotation?.recipient_config?.globalCardRadius ||
        profile?.globalCardRadius ||
        'rounded',
      cardsOrder:
        quotation?.cardsOrder ||
        quotation?.recipient_config?.cardsOrder ||
        profile?.cardsOrder ||
        'recipient_first',
      subjectPlacement:
        quotation?.subjectPlacement ||
        quotation?.recipient_config?.subjectPlacement ||
        profile?.subjectPlacement ||
        'below_cards',
      recipientConfig: quotation?.recipient_config
        ? { ...quotation.recipient_config }
        : defaultPreset?.recipient_config
        ? this.sanitizePresetRecipientConfig(defaultPreset.recipient_config)
        : profile?.recipient_config
        ? this.sanitizePresetRecipientConfig(profile.recipient_config)
        : undefined,
      recipientTemplates: this.extractDynamicRecipientTemplates(
        quotation?.recipient_config ||
          defaultPreset?.recipient_config ||
          profile?.recipient_config
      ),
      selectedBankId,
      taxMode: quotation?.tax_mode || profile?.default_tax_mode || 'taxes_extra',
      priceBasis: quotation?.price_basis || profile?.default_price_basis || 'Ex-Works',
      paymentTerms: quotation?.payment_terms || profile?.default_payment_terms || '100% Advance',
      validityDays: profile?.default_validity_days ?? 30,
      freightAmount: Number(quotation?.freight_amount) || 0,
      taxRatePercent: quotation?.tax_rate_percent ?? 5,
      themeAccent: quotation?.theme_accent || profile?.theme_accent || 'slate',
      customThemeColor:
        quotation?.customThemeColor ||
        profile?.customThemeColor ||
        profile?.accent_color ||
        '#0f172a',
      companyLogoUrl:
        quotation?.header_config?.logoUrl ||
        quotation?.company_logo_url ||
        profile?.logo_url ||
        '',
      headerConfig: (() => {
        const baseHeaderCfg =
          !quotation?.header_config && defaultPreset?.header_config
            ? this.mergeHeaderConfigReplacingOverrides(
                profile?.header_config,
                defaultPreset.header_config
              )
            : profile?.header_config;
        const resolvedHeaderCfg = this.mergeHeaderConfigReplacingOverrides(
          baseHeaderCfg,
          quotation?.header_config
        );
        return {
          alignment: 'split' as const,
          headerLayoutMode: 'split_left' as const,
          logoDisplayMode: 'logo_and_name' as const,
          showLogo: true,
          showPhone: true,
          showEmail: true,
          showWebsite: true,
          showTrn: true,
          showCompanyName: true,
          logoSpacing: 'normal' as const,
          logoHeightPx: 48,
          logoMaxWidthPx: 260,
          repeatHeaderOnSubsequentPages: true,
          showLogoOnContinuationPages: true,
          ...(resolvedHeaderCfg || {}),
          ...(quotation?.header_config?.logoUrl || quotation?.company_logo_url
            ? { logoUrl: quotation?.header_config?.logoUrl || quotation?.company_logo_url }
            : {})
        };
      })(),
      footerConfig: {
        ...(profile?.footer_config || {}),
        ...(!quotation?.footer_config && defaultPreset?.footer_config
          ? defaultPreset.footer_config
          : {}),
        ...(quotation?.footer_config || {})
      },
      companySealUrl:
        quotation?.company_seal_url ||
        quotation?.footer_config?.companySealUrl ||
        (quotation as any)?.companySettings?.company_seal_url ||
        profile?.company_seal_url ||
        profile?.stamp_seal_url ||
        '',
      signatureImageUrl:
        quotation?.signature_image_url ||
        quotation?.signatories?.[0]?.signature_url ||
        profile?.signature_image_url ||
        '',
      omittedFields: quotation?.omitted_fields ? { ...quotation.omitted_fields } : {},
      autoPaginateItems: Boolean(quotation?.auto_paginate_items),
      documentType: quotation?.document_type || ('quotation' as const),
      deliveryMetadata: quotation?.delivery_metadata ? { ...quotation.delivery_metadata } : undefined,
      purchaseOrderMetadata: quotation?.purchase_order_metadata
        ? { ...quotation.purchase_order_metadata }
        : undefined,
      receiptMetadata: quotation?.receipt_metadata ? { ...quotation.receipt_metadata } : undefined,
      paymentVoucherMetadata: quotation?.payment_voucher_metadata
        ? { ...quotation.payment_voucher_metadata }
        : undefined,
      vendorReturnMetadata: quotation?.vendor_return_metadata
        ? { ...quotation.vendor_return_metadata }
        : undefined
    };
  }

  /**
   * Updates an existing quotation document by ID.
   */
  public static async updateQuotation(
    id: string,
    updates: Partial<Quotation>
  ): Promise<Quotation | null> {
    const existing = await this.getQuotationById(id);
    if (!existing) return null;

    const normalizedHeaderConfig = updates.header_config
      ? this.mergeHeaderConfigReplacingOverrides(existing.header_config, updates.header_config)
      : undefined;

    const modifiesFinancialFields =
      'subtotal' in updates ||
      'tax_amount' in updates ||
      'grand_total' in updates ||
      'freight_amount' in updates;
    const syncedFinancialTotals =
      modifiesFinancialFields && updates.financial_totals === undefined
        ? (() => {
            const nextSubtotal = this.roundCurrency(
              Number(updates.subtotal ?? existing.subtotal ?? existing.financial_totals?.subtotal ?? 0) || 0
            );
            const nextFreight = this.roundCurrency(
              Number(updates.freight_amount ?? existing.freight_amount ?? (existing.financial_totals as any)?.freight_amount ?? 0) || 0
            );
            const nextTaxAmount = this.roundCurrency(
              Number(updates.tax_amount ?? existing.tax_amount ?? existing.financial_totals?.tax_amount ?? 0) || 0
            );
            const nextGrandTotal = this.roundCurrency(
              Number(updates.grand_total ?? existing.grand_total ?? existing.financial_totals?.grand_total ?? 0) || 0
            );
            return {
              ...(existing.financial_totals || {}),
              subtotal: nextSubtotal,
              total_discount: Number(existing.financial_totals?.total_discount ?? 0) || 0,
              taxable_amount: this.roundCurrency(nextSubtotal + nextFreight),
              tax_amount: nextTaxAmount,
              grand_total: nextGrandTotal
            };
          })()
        : undefined;

    const updatedQuote: Quotation = this.sanitizePayloadForFirestoreLimit({
      ...existing,
      ...updates,
      ...(normalizedHeaderConfig ? { header_config: normalizedHeaderConfig } : {}),
      ...(syncedFinancialTotals ? { financial_totals: syncedFinancialTotals } : {}),
      updatedAt: new Date().toISOString()
    });

    const sanitizedUpdates = this.sanitizePayloadForFirestoreLimit({
      ...updates,
      ...(normalizedHeaderConfig ? { header_config: normalizedHeaderConfig } : {}),
      ...(syncedFinancialTotals ? { financial_totals: syncedFinancialTotals } : {}),
      updatedAt: updatedQuote.updatedAt
    });

    try {
      await this.remoteWriteHooks.updateDoc('quotations', id, sanitizedUpdates);
    } catch (err) {
      if (isTerminalCloudWriteError(err)) {
        throw err;
      }
    }

    try {
      const all = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const refreshed = all.map((q) => (q.id === id ? updatedQuote : q));
      await saveToLocalStore(this.QUOTATIONS_STORE, refreshed);
    } catch (_) {}

    const wsId = updatedQuote.workspace_id || updatedQuote.workspaceId || 'ws_default';
    this.notifyWorkspaceSubscribers(wsId);
    return updatedQuote;
  }

  /**
   * Accepts / approves a quotation: sets status to 'Approved' and updatedAt timestamp.
   */
  public static async acceptQuotation(id: string): Promise<Quotation | null> {
    return this.updateQuotation(id, {
      status: 'Approved'
    });
  }

  /**
   * Declines / rejects a quotation: sets status to 'Declined' with decline_reason and optional notes.
   */
  public static async declineQuotation(
    id: string,
    reason: string,
    notes?: string
  ): Promise<Quotation | null> {
    const now = new Date().toISOString();
    return this.updateQuotation(id, {
      status: 'Declined',
      decline_reason: reason,
      decline_notes: notes || '',
      declined_at: now
    });
  }

  /**
   * Soft deletes a quotation and handles revision fallback non-destructively:
   * 1. Sets is_deleted: true, deleted_at, deleted_by_id, deleted_by_name.
   * 2. If this quote was a revision (has parent_quote_id), and the parent is 'Superseded',
   *    re-activates the parent quote back to 'Sent' (or its previous state), so the enquiry
   *    has an active commercial offer available.
   * 3. CRITICAL: NEVER alters the parent enquiry deal status to Lost or Cancelled.
   */
  public static async softDeleteQuotation(
    quotationId: string,
    actor: { id: string; name?: string }
  ): Promise<Quotation | null> {
    const existing = await this.getQuotationById(quotationId);
    if (!existing) return null;

    const now = new Date().toISOString();
    const updates: Partial<Quotation> = {
      is_deleted: true,
      deleted_at: now,
      deleted_by_id: actor.id || 'unknown',
      deleted_by_name: actor.name || 'User',
      updatedAt: now
    };

    const updated = await this.updateQuotation(quotationId, updates);

    const isClientQuotation = !existing.document_type || existing.document_type === 'quotation';

    // Revision Fallback & Deal Value Sync (STRICTLY for client 'quotation' documents only):
    let fallbackActiveQuote: Quotation | null = null;
    if (isClientQuotation && existing.parent_quote_id) {
      try {
        const parent = await this.getQuotationById(existing.parent_quote_id);
        if (parent && !parent.is_deleted && (!parent.document_type || parent.document_type === 'quotation')) {
          if (parent.status === 'Superseded') {
            await this.updateQuotation(parent.id, {
              status: 'Sent',
              updatedAt: now
            });
            parent.status = 'Sent';
          }
          fallbackActiveQuote = parent;
        }
      } catch (err) {
        console.warn('Failed to reactivate superseded parent quote:', err);
      }
    }

    if (isClientQuotation && existing.enquiry_id) {
      try {
        if (!fallbackActiveQuote) {
          const quotes = await this.getQuotationsForEnquiry(
            existing.enquiry_id,
            existing.workspace_id || 'ws_default'
          );
          const activeQuotes = quotes.filter(
            (q) =>
              q.id !== quotationId &&
              !q.is_deleted &&
              (!q.document_type || q.document_type === 'quotation')
          );
          fallbackActiveQuote =
            activeQuotes.find((q) => q.status === 'Approved') ||
            activeQuotes.find((q) => q.status === 'Sent') ||
            activeQuotes.find((q) => q.status === 'Draft') ||
            (activeQuotes.length > 0 ? activeQuotes[0] : null);
        }

        if (fallbackActiveQuote) {
          const fbSub = Number(fallbackActiveQuote.subtotal ?? fallbackActiveQuote.grand_total ?? 0);
          const fbSubAed = this.roundCurrency(fallbackActiveQuote.currency === 'USD' ? fbSub * 3.6725 : fbSub);
          await safeUpdateDoc('enquiries', existing.enquiry_id, {
            value_aed: fbSubAed,
            quoted_amount: fbSubAed,
            quote_ref_no: fallbackActiveQuote.formatted_quote_ref,
            updated_at: now
          });
        } else {
          const enquiryDoc = await safeGetDoc('enquiries', existing.enquiry_id);
          if (enquiryDoc && enquiryDoc.exists()) {
            const enquiryData = enquiryDoc.data();
            const fallbackValue = (enquiryData.line_items || []).reduce(
              (sum: number, it: any) => sum + (Number(it.quantity || 0) * Number(it.unit_price || 0)),
              0
            );
            await safeUpdateDoc('enquiries', existing.enquiry_id, {
              value_aed: fallbackValue,
              updated_at: now
            });
          }
        }
      } catch (syncErr) {
        console.warn('[QuotationRepository] Non-fatal: deal value sync failed on quotation discard:', syncErr);
      }
    }

    if (
      existing.document_type === 'purchase_order' ||
      existing.document_type === 'material_return_note'
    ) {
      try {
        const isPO = existing.document_type === 'purchase_order';
        const shouldAdjust = isPO
          ? (existing.line_items || []).some((it) => (Number(it.qty_received) || 0) > 0 && Boolean(it.product_id))
          : Boolean(existing.vendor_return_metadata?.stock_deducted);

        if (shouldAdjust) {
          for (const item of existing.line_items || []) {
            if (!item.product_id || item.item_type === 'charge' || item.item_type === 'discount') continue;
            const targetQty = isPO ? Number(item.qty_received) || 0 : Number(item.quantity) || 0;
            if (targetQty <= 0) continue;

            // soft_delete on PO deducts received stock; soft_delete on MRN restores deducted stock
            const delta = isPO ? -targetQty : targetQty;
            const prodSnap = await safeGetDoc('products', item.product_id);
            let prodData: any = prodSnap && prodSnap.exists() ? { id: prodSnap.id, ...prodSnap.data() } : null;
            if (!prodData) {
              const localProds = (await getFromLocalStore<any>('products')) || [];
              prodData = localProds.find((p: any) => p.id === item.product_id) || null;
            }
            if (!prodData) continue;

            const prevOnHand = Number(prodData.stock_on_hand) || 0;
            const prevReserved = Number(prodData.stock_reserved) || 0;
            const newOnHand = Math.max(0, prevOnHand + delta);
            const actualDelta = newOnHand - prevOnHand;

            await safeUpdateDoc('products', item.product_id, {
              stock_on_hand: newOnHand,
              updated_at: now
            });

            await safeAddDoc('stock_movements', {
              workspace_id: existing.workspace_id || prodData.workspace_id || 'default',
              product_id: item.product_id,
              product_code: prodData.product_code || '',
              product_name: prodData.name || item.description || 'Catalog Item',
              movement_type: 'ADJUSTMENT',
              quantity_delta: actualDelta,
              previous_on_hand: prevOnHand,
              new_on_hand: newOnHand,
              previous_reserved: prevReserved,
              new_reserved: prevReserved,
              reference_type: isPO ? 'PO' : 'VENDOR_RETURN',
              reference_id: existing.id,
              reference_number: existing.formatted_quote_ref || existing.id,
              unit_cost: Number(item.unit_price) || 0,
              reason_notes: `Soft-Delete Stock Rollback for ${isPO ? 'Purchase Order' : 'Material Return Note'} (${existing.formatted_quote_ref || existing.id})`,
              created_at: now,
              created_by_uid: actor?.id || 'system',
              created_by_name: actor?.name || 'System'
            });
          }
        }
      } catch (stockErr) {
        console.warn('[QuotationRepository] Non-fatal: stock rollback on procurement doc soft-delete failed:', stockErr);
      }
    }

    if (
      (existing.document_type === 'payment_voucher' ||
        existing.document_type === 'debit_note' ||
        existing.document_type === 'material_return_note' ||
        existing.document_type === 'purchase_order') &&
      this.onProcurementDocLifecycleChange
    ) {
      try {
        await this.onProcurementDocLifecycleChange(existing.workspace_id || 'ws_default');
      } catch (_) {}
    }

    this.notifyWorkspaceSubscribers(existing.workspace_id || 'ws_default');
    return updated;
  }

  /**
   * Restores a soft-deleted quotation from the recycle bin.
   */
  public static async restoreQuotation(quotationId: string): Promise<Quotation | null> {
    const existing = await this.getQuotationById(quotationId);
    if (!existing) return null;

    const now = new Date().toISOString();
    const updates: Partial<Quotation> = {
      is_deleted: false,
      deleted_at: null,
      deleted_by_id: null,
      deleted_by_name: null,
      updatedAt: now
    };

    const updated = await this.updateQuotation(quotationId, updates);

    const isClientQuotation = !existing.document_type || existing.document_type === 'quotation';

    if (isClientQuotation && existing.parent_quote_id) {
      try {
        const parent = await this.getQuotationById(existing.parent_quote_id);
        if (parent && parent.status === 'Sent' && !parent.is_deleted && (!parent.document_type || parent.document_type === 'quotation')) {
          await this.updateQuotation(parent.id, {
            status: 'Superseded',
            updatedAt: now
          });
        }
      } catch (err) {
        console.warn('Failed to re-supersede parent quote on restore:', err);
      }
    }

    if (isClientQuotation && existing.enquiry_id) {
      try {
        const restSub = Number(existing.subtotal ?? existing.grand_total ?? 0);
        const restSubAed = this.roundCurrency(existing.currency === 'USD' ? restSub * 3.6725 : restSub);
        await safeUpdateDoc('enquiries', existing.enquiry_id, {
          value_aed: restSubAed,
          quoted_amount: restSubAed,
          quote_ref_no: existing.formatted_quote_ref,
          updated_at: now
        });
      } catch (syncErr) {
        console.warn('[QuotationRepository] Non-fatal: deal value sync failed on quotation restore:', syncErr);
      }
    }

    if (
      existing.document_type === 'purchase_order' ||
      existing.document_type === 'material_return_note'
    ) {
      try {
        const isPO = existing.document_type === 'purchase_order';
        const shouldAdjust = isPO
          ? (existing.line_items || []).some((it) => (Number(it.qty_received) || 0) > 0 && Boolean(it.product_id))
          : Boolean(existing.vendor_return_metadata?.stock_deducted);

        if (shouldAdjust) {
          for (const item of existing.line_items || []) {
            if (!item.product_id || item.item_type === 'charge' || item.item_type === 'discount') continue;
            const targetQty = isPO ? Number(item.qty_received) || 0 : Number(item.quantity) || 0;
            if (targetQty <= 0) continue;

            // restore on PO re-adds received stock; restore on MRN re-deducts returned stock
            const delta = isPO ? targetQty : -targetQty;
            const prodSnap = await safeGetDoc('products', item.product_id);
            let prodData: any = prodSnap && prodSnap.exists() ? { id: prodSnap.id, ...prodSnap.data() } : null;
            if (!prodData) {
              const localProds = (await getFromLocalStore<any>('products')) || [];
              prodData = localProds.find((p: any) => p.id === item.product_id) || null;
            }
            if (!prodData) continue;

            const prevOnHand = Number(prodData.stock_on_hand) || 0;
            const prevReserved = Number(prodData.stock_reserved) || 0;
            const newOnHand = Math.max(0, prevOnHand + delta);
            const actualDelta = newOnHand - prevOnHand;

            await safeUpdateDoc('products', item.product_id, {
              stock_on_hand: newOnHand,
              updated_at: now
            });

            await safeAddDoc('stock_movements', {
              workspace_id: existing.workspace_id || prodData.workspace_id || 'default',
              product_id: item.product_id,
              product_code: prodData.product_code || '',
              product_name: prodData.name || item.description || 'Catalog Item',
              movement_type: 'ADJUSTMENT',
              quantity_delta: actualDelta,
              previous_on_hand: prevOnHand,
              new_on_hand: newOnHand,
              previous_reserved: prevReserved,
              new_reserved: prevReserved,
              reference_type: isPO ? 'PO' : 'VENDOR_RETURN',
              reference_id: existing.id,
              reference_number: existing.formatted_quote_ref || existing.id,
              unit_cost: Number(item.unit_price) || 0,
              reason_notes: `Restore Stock Re-Application for ${isPO ? 'Purchase Order' : 'Material Return Note'} (${existing.formatted_quote_ref || existing.id})`,
              created_at: now,
              created_by_uid: 'system',
              created_by_name: 'System'
            });
          }
        }
      } catch (stockErr) {
        console.warn('[QuotationRepository] Non-fatal: stock re-application on procurement doc restore failed:', stockErr);
      }
    }

    if (
      (existing.document_type === 'payment_voucher' ||
        existing.document_type === 'debit_note' ||
        existing.document_type === 'material_return_note' ||
        existing.document_type === 'purchase_order') &&
      this.onProcurementDocLifecycleChange
    ) {
      try {
        await this.onProcurementDocLifecycleChange(existing.workspace_id || 'ws_default');
      } catch (_) {}
    }

    this.notifyWorkspaceSubscribers(existing.workspace_id || 'ws_default');
    return updated;
  }

  /**
   * Permanently purges a quotation from Firestore and local cache storage.
   */
  public static async purgeQuotationPermanently(quotationId: string): Promise<boolean> {
    if (!quotationId) return false;
    const existing = await this.getQuotationById(quotationId).catch(() => null);

    try {
      await safeDeleteDoc('quotations', quotationId);
    } catch (_) {}

    try {
      const all = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const updated = all.filter((q) => q.id !== quotationId);
      await saveToLocalStore(this.QUOTATIONS_STORE, updated);
    } catch (_) {}

    if (
      existing &&
      (existing.document_type === 'payment_voucher' ||
        existing.document_type === 'debit_note' ||
        existing.document_type === 'material_return_note') &&
      this.onProcurementDocLifecycleChange
    ) {
      try {
        await this.onProcurementDocLifecycleChange(existing.workspace_id || 'ws_default');
      } catch (_) {}
    }

    this.notifyWorkspaceSubscribers(existing?.workspace_id || '*');
    return true;
  }

  /**
   * Retrieves all soft-deleted quotations for a workspace (for Trash / Recycle Bin).
   */
  public static async getDeletedQuotations(workspaceId?: string): Promise<Quotation[]> {
    const wsId = workspaceId || 'ws_default';
    const DELETED_TTL_MS = 15 * 60 * 1000;
    const WS_TTL_MS = 30 * 60 * 1000;

    const cachedDeleted = this.deletedQuotesCache.get(wsId);
    if (cachedDeleted && Date.now() - cachedDeleted.fetchedAt < DELETED_TTL_MS) {
      return [...cachedDeleted.data];
    }

    // Read local IndexedDB store first
    const localDeleted: Quotation[] = [];
    try {
      const local = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      for (const raw of local) {
        const item = this.docToQuotation(raw.id!, raw);
        const itemWsId = item.workspace_id || item.workspaceId;
        if ((!workspaceId || itemWsId === wsId) && item.is_deleted) {
          localDeleted.push(item);
        }
      }
    } catch (_) {}

    const lastWsFetchStr =
      typeof window !== 'undefined'
        ? window.localStorage?.getItem('sas_quotes_ws_fetched_' + wsId)
        : null;
    const lastWsFetch = lastWsFetchStr ? parseInt(lastWsFetchStr, 10) : 0;
    const isWsWarm = lastWsFetch > 0 && Date.now() - lastWsFetch < WS_TTL_MS;

    if (this.isPaused || isWsWarm || this.workspaceCache.has(wsId)) {
      const sortedLocal = localDeleted.sort((a, b) => {
        const dateA = new Date(a.deleted_at || a.updatedAt || a.created_at || 0).getTime();
        const dateB = new Date(b.deleted_at || b.updatedAt || b.created_at || 0).getTime();
        return dateB - dateA;
      });
      this.deletedQuotesCache.set(wsId, { data: sortedLocal, fetchedAt: Date.now() });
      return sortedLocal;
    }

    const quotesMap = new Map<string, Quotation>();
    for (const q of localDeleted) {
      if (q.id) quotesMap.set(q.id, q);
    }

    // Cold fallback: check remote Firestore (workspace-scoped when workspaceId is provided)
    try {
      const snap = workspaceId
        ? await safeGetDocs('quotations', where('workspace_id', '==', wsId))
        : await safeGetDocs('quotations');
      if (snap && !snap.empty) {
        snap.forEach((d) => {
          const item = this.docToQuotation(d.id, d.data());
          const itemWsId = item.workspace_id || item.workspaceId;
          if ((!workspaceId || itemWsId === wsId) && item.is_deleted) {
            quotesMap.set(item.id!, item);
          } else if (!item.is_deleted && item.id) {
            quotesMap.delete(item.id);
          }
        });
      }
    } catch (_) {}

    const sorted = Array.from(quotesMap.values()).sort((a, b) => {
      const dateA = new Date(a.deleted_at || a.updatedAt || a.created_at || 0).getTime();
      const dateB = new Date(b.deleted_at || b.updatedAt || b.created_at || 0).getTime();
      return dateB - dateA;
    });
    this.deletedQuotesCache.set(wsId, { data: sorted, fetchedAt: Date.now() });
    return sorted;
  }

  /**
   * Saves or overwrites an entire quotation document.
   */
  public static async saveQuotation(quotation: Quotation): Promise<Quotation> {
    const wsId = quotation.workspace_id || quotation.workspaceId || 'ws_default';
    const now = new Date().toISOString();
    const docType = quotation.document_type || 'quotation';

    const pvAllocSum = Array.isArray(quotation.payment_voucher_metadata?.allocated_bills)
      ? quotation.payment_voucher_metadata!.allocated_bills!.reduce(
          (sum, row) => sum + (Number(row?.paid_this_voucher) || 0),
          0
        )
      : 0;
    const resolvedGrandTotal =
      docType === 'payment_voucher'
        ? Number(quotation.payment_voucher_metadata?.amount_paid) > 0
          ? Number(quotation.payment_voucher_metadata?.amount_paid)
          : pvAllocSum > 0
          ? pvAllocSum
          : Number(quotation.grand_total ?? (quotation as any).financial_totals?.grand_total ?? 0)
        : Number(quotation.grand_total ?? (quotation as any).financial_totals?.grand_total ?? 0);

    const resolvedSubtotal = Number(quotation.subtotal ?? (quotation as any).financial_totals?.subtotal ?? resolvedGrandTotal) || 0;
    const resolvedTax = Number(quotation.tax_amount ?? (quotation as any).financial_totals?.tax_amount ?? 0) || 0;
    const resolvedSubject = quotation.subject || (quotation as any).quotation_subject || '';

    // Prevent duplicate commercial quotations with the same (enquiry_id, revision_number)
    // If a quotation for the same enquiry_id + revision_number already exists in local store or workspace cache,
    // reuse its canonical ID (and clean up any stale Superseded twin of the same revision).
    let canonicalId = quotation.id!;
    const duplicateTwinIdsToPurge = new Set<string>();
    let existingLocalList: Quotation[] = [];
    try {
      existingLocalList = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      if (docType === 'quotation' && quotation.enquiry_id) {
        const resolveRevNum = (rev: unknown): number =>
          typeof rev === 'number' && Number.isFinite(rev) ? rev : 1;
        const targetRevNum = resolveRevNum(quotation.revision_number);
        const sameRevMatches = existingLocalList.filter(
          (q) =>
            !q.is_deleted &&
            (q.document_type || 'quotation') === 'quotation' &&
            q.enquiry_id === quotation.enquiry_id &&
            resolveRevNum(q.revision_number) === targetRevNum
        );
        if (sameRevMatches.length > 0) {
          const exactMatch = sameRevMatches.find((q) => q.id === canonicalId);
          const preferredCanonical =
            exactMatch ||
            sameRevMatches.find((q) => q.status !== 'Superseded') ||
            sameRevMatches[0];
          if (preferredCanonical?.id) {
            canonicalId = preferredCanonical.id;
          }
          sameRevMatches.forEach((q) => {
            if (q.id && q.id !== canonicalId) {
              duplicateTwinIdsToPurge.add(q.id);
            }
          });
        }
      }
    } catch (_) {}

    const resolvedStatus =
      docType === 'quotation' &&
      quotation.status === 'Superseded' &&
      duplicateTwinIdsToPurge.size > 0
        ? 'Draft'
        : quotation.status;

    const toSave: Quotation = this.sanitizePayloadForFirestoreLimit({
      ...quotation,
      id: canonicalId,
      status: resolvedStatus,
      workspace_id: wsId,
      workspaceId: wsId,
      subject: resolvedSubject,
      quotation_subject: resolvedSubject,
      quotation_date: (quotation as any).quotation_date || (quotation.created_at || now).slice(0, 10),
      subtotal: resolvedSubtotal,
      tax_amount: resolvedTax,
      grand_total: resolvedGrandTotal,
      financial_totals: {
        subtotal: resolvedSubtotal,
        total_discount: Number((quotation as any).financial_totals?.total_discount ?? 0) || 0,
        taxable_amount: this.roundCurrency(
          resolvedSubtotal +
            (Number(quotation.freight_amount ?? (quotation as any).financial_totals?.freight_amount ?? 0) || 0)
        ),
        tax_amount: resolvedTax,
        grand_total: resolvedGrandTotal
      },
      ...(docType === 'payment_voucher' && quotation.payment_voucher_metadata
        ? {
            payment_voucher_metadata: {
              ...quotation.payment_voucher_metadata,
              amount_paid: resolvedGrandTotal
            }
          }
        : {}),
      ...(quotation.header_config
        ? {
            header_config: {
              ...quotation.header_config,
              pageHeaderOverrides: this.sanitizePageHeaderOverrides(
                quotation.header_config.pageHeaderOverrides
              )
            }
          }
        : {}),
      updatedAt: now,
      updated_at: now
    } as any);

    try {
      await this.remoteWriteHooks.setDoc('quotations', toSave.id!, toSave, { merge: false });
      for (const twinId of duplicateTwinIdsToPurge) {
        try {
          await this.remoteWriteHooks.setDoc('quotations', twinId, {
            id: twinId,
            workspace_id: wsId,
            enquiry_id: quotation.enquiry_id,
            is_deleted: true,
            deleted_at: now
          } as any);
        } catch (twinErr) {
          console.warn(`[QuotationRepository] Non-fatal twin cleanup warning for ${twinId}:`, twinErr);
        }
      }
    } catch (err) {
      if (isTerminalCloudWriteError(err)) {
        throw err;
      }
    }

    try {
      const existing = existingLocalList.length > 0
        ? existingLocalList
        : (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const updated = existing
        .filter((q) => q.id !== toSave.id && !duplicateTwinIdsToPurge.has(q.id || ''))
        .concat(toSave);
      await saveToLocalStore(this.QUOTATIONS_STORE, updated);
    } catch (_) {}

    this.enquiryQuotesCache.clear();
    const cachedWs = this.workspaceCache.get(wsId);
    if (cachedWs) {
      const nextWsData = cachedWs.data
        .filter((q) => q.id !== toSave.id && !duplicateTwinIdsToPurge.has(q.id || ''))
        .concat(toSave)
        .sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));
      this.workspaceCache.set(wsId, { data: nextWsData, fetchedAt: Date.now() });
    }

    this.notifyWorkspaceSubscribers(wsId);
    return toSave;
  }

  /**
   * Fetches a quotation by ID with local cache fallback.
   */
  public static async getQuotationById(id: string): Promise<Quotation | null> {
    // Check local store first
    try {
      const localItems = await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE);
      const match = (localItems || []).find((q) => q.id === id);
      if (match) {
        const normalized = this.docToQuotation(match.id!, match);
        return await rehydrateDocumentBlobsFromLocal(normalized);
      }
    } catch (_) {}

    try {
      const snap = await safeGetDoc('quotations', id);
      if (snap && snap.exists()) {
        const normalized = this.docToQuotation(snap.id, snap.data());
        return await rehydrateDocumentBlobsFromLocal(normalized);
      }
    } catch (_) {}

    return null;
  }

  /**
   * Retrieves all quotations for a specific enquiry, strictly isolated by workspace.
   * 100% Local/Cache-First to prevent redundant Firestore collection scans on modal/drawer opens.
   */
  public static async getQuotationsForEnquiry(
    enquiryId: string,
    workspaceId: string
  ): Promise<Quotation[]> {
    if (!enquiryId || !workspaceId) return [];
    const wsId = workspaceId || 'ws_default';
    const CACHE_TTL_MS = 30 * 60 * 1000;

    // a) Check in-memory workspaceCache first
    const cachedWs = this.workspaceCache.get(wsId);
    if (cachedWs && Date.now() - cachedWs.fetchedAt < CACHE_TTL_MS) {
      return cachedWs.data
        .filter((q) => q.enquiry_id === enquiryId && !q.is_deleted)
        .sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));
    }

    // b) Check in-memory enquiryQuotesCache second
    const enqCacheKey = `${wsId}__${enquiryId}`;
    const cachedEnq = this.enquiryQuotesCache.get(enqCacheKey);
    if (cachedEnq && Date.now() - cachedEnq.fetchedAt < CACHE_TTL_MS) {
      return [...cachedEnq.data];
    }

    // c) Check IndexedDB store before touching network
    try {
      const local = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const wsLocal = local.filter((q) => {
        const itemWsId = q.workspace_id || q.workspaceId;
        return itemWsId === wsId && !q.is_deleted;
      });
      const lastFetchedStr =
        typeof window !== 'undefined'
          ? window.localStorage?.getItem('sas_quotes_ws_fetched_' + wsId)
          : null;
      const lastFetchedAt = lastFetchedStr ? parseInt(lastFetchedStr, 10) : 0;
      const isWsRecentlyFetched = lastFetchedAt > 0 && Date.now() - lastFetchedAt < CACHE_TTL_MS;

      if (wsLocal.length > 0 || isWsRecentlyFetched) {
        const matched = wsLocal
          .filter((q) => q.enquiry_id === enquiryId)
          .map((q) => this.docToQuotation(q.id!, q))
          .sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));
        this.enquiryQuotesCache.set(enqCacheKey, { data: matched, fetchedAt: Date.now() });
        return matched;
      }
    } catch (_) {}

    // d) Cold cache fallback: query remote Firestore and persist to local store
    let quotes: Quotation[] = [];
    try {
      const snap = await safeGetDocs(
        'quotations',
        where('enquiry_id', '==', enquiryId)
      );

      if (snap && !snap.empty) {
        snap.forEach((d) => {
          const item = this.docToQuotation(d.id, d.data());
          const itemWsId = item.workspace_id || item.workspaceId;
          if (itemWsId === wsId && !item.is_deleted) {
            quotes.push(item);
          }
        });
      }
    } catch (_) {}

    if (quotes.length > 0) {
      try {
        const existing = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
        const fetchedIds = new Set(quotes.map((q) => q.id));
        const merged = existing.filter((q) => !fetchedIds.has(q.id)).concat(quotes);
        await saveToLocalStore(this.QUOTATIONS_STORE, merged);
      } catch (_) {}
    }

    const sorted = quotes.sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));
    this.enquiryQuotesCache.set(enqCacheKey, { data: sorted, fetchedAt: Date.now() });
    return sorted;
  }

  /**
   * Retrieves all quotations for a workspace, strictly isolated by workspace.
   */
  public static async getQuotationsForWorkspace(workspaceId: string): Promise<Quotation[]> {
    const wsId = workspaceId || 'ws_default';
    const CACHE_TTL_MS = 30 * 60 * 1000;
    const cached = this.workspaceCache.get(wsId);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return [...cached.data];
    }

    // Check IndexedDB store before firing Firestore getDocs
    try {
      const local = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const localWsQuotes = local
        .filter((raw) => {
          const itemWsId = raw.workspace_id || raw.workspaceId;
          return (!workspaceId || itemWsId === wsId) && !raw.is_deleted;
        })
        .map((raw) => this.docToQuotation(raw.id!, raw))
        .sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));

      const lastFetchedStr =
        typeof window !== 'undefined'
          ? window.localStorage?.getItem('sas_quotes_ws_fetched_' + wsId)
          : null;
      const lastFetchedAt = lastFetchedStr ? parseInt(lastFetchedStr, 10) : 0;
      const isWsRecentlyFetched = lastFetchedAt > 0 && Date.now() - lastFetchedAt < CACHE_TTL_MS;

      if (isWsRecentlyFetched || localWsQuotes.length > 0) {
        this.workspaceCache.set(wsId, { data: localWsQuotes, fetchedAt: Date.now() });
        return [...localWsQuotes];
      }
    } catch (_) {}

    let quotes: Quotation[] = [];
    const deletedQuotesFromRemote: Quotation[] = [];

    // Query remote Firestore (scoped by workspace_id)
    try {
      const snap = workspaceId
        ? await safeGetDocs('quotations', where('workspace_id', '==', wsId))
        : await safeGetDocs('quotations');
      if (snap && !snap.empty) {
        snap.forEach((d) => {
          const item = this.docToQuotation(d.id, d.data());
          const itemWsId = item.workspace_id || item.workspaceId;
          if (!workspaceId || itemWsId === wsId) {
            if (item.is_deleted) {
              deletedQuotesFromRemote.push(item);
            } else {
              quotes.push(item);
            }
          }
        });
      }
      if (typeof window !== 'undefined') {
        try {
          window.localStorage?.setItem('sas_quotes_ws_fetched_' + wsId, String(Date.now()));
        } catch (_) {}
      }
    } catch (_) {}

    // Fallback or union with IndexedDB store
    try {
      const local = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
      const remoteIds = new Set(quotes.map((q) => q.id));
      const deletedRemoteIds = new Set(deletedQuotesFromRemote.map((q) => q.id));
      const otherOrDeletedQuotes: Quotation[] = [...deletedQuotesFromRemote];
      for (const raw of local) {
        const item = this.docToQuotation(raw.id!, raw);
        const itemWsId = item.workspace_id || item.workspaceId;
        if ((!workspaceId || itemWsId === wsId) && !item.is_deleted && !remoteIds.has(item.id) && !deletedRemoteIds.has(item.id)) {
          quotes.push(item);
        } else if (workspaceId && itemWsId !== wsId) {
          otherOrDeletedQuotes.push(item);
        } else if (item.is_deleted && !deletedRemoteIds.has(item.id)) {
          otherOrDeletedQuotes.push(item);
        }
      }
      await saveToLocalStore(this.QUOTATIONS_STORE, [...quotes, ...otherOrDeletedQuotes]);
    } catch (_) {}

    const sorted = quotes.sort((a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0));
    this.workspaceCache.set(wsId, { data: sorted, fetchedAt: Date.now() });
    this.enquiryQuotesCache.clear();
    return sorted;
  }

  /**
   * Convenience alias for getQuotationsForWorkspace
   */
  public static async getAllByWorkspace(workspaceId: string): Promise<Quotation[]> {
    return this.getQuotationsForWorkspace(workspaceId);
  }

  /**
   * Convenience alias for getQuotationsForWorkspace (used by Procurement & Payables Hub)
   */
  public static async listByWorkspace(workspaceId: string): Promise<Quotation[]> {
    return this.getQuotationsForWorkspace(workspaceId);
  }

  /**
   * Convenience alias for saveQuotation
   */
  public static async save(quotation: Quotation): Promise<Quotation> {
    return this.saveQuotation(quotation);
  }

  /**
   * Subscribes to workspace quotations using a single shared Firestore onSnapshot per workspaceId
   * that maps snap.docs directly (eliminating the triple-read onSnapshot + getDocs anti-pattern).
   */
  public static subscribe(
    workspaceId: string,
    callback: (quotations: Quotation[]) => void
  ): () => void {
    const wsId = workspaceId || 'ws_default';
    let active = true;

    if (!this.workspaceSubscribers.has(wsId)) {
      this.workspaceSubscribers.set(wsId, new Set());
    }
    const subs = this.workspaceSubscribers.get(wsId)!;
    subs.add(callback);

    const isQuotaSaver =
      typeof window !== 'undefined' &&
      window.localStorage?.getItem('sas_quota_saver_mode') === 'true';

    // Deliver immediate initial paint from memory cache or IndexedDB without firing an extra getDocs when onSnapshot is active or paused
    const cached = this.workspaceCache.get(wsId);
    if (cached) {
      callback([...cached.data]);
    } else if (this.isPaused || (!isQuotaSaver && db)) {
      this.readLocalWorkspaceQuotations(wsId)
        .then((localList) => {
          if (active && !this.workspaceCache.has(wsId) && (this.isPaused || localList.length > 0)) {
            callback(localList);
          }
        })
        .catch(() => {});
    } else {
      this.getQuotationsForWorkspace(wsId)
        .then((list) => {
          if (active) callback(list);
        })
        .catch(() => {});
    }

    // Tear down any listener belonging to a previous/different workspaceId when switching workspaces
    for (const [otherWsId, otherUnsub] of this.activeSnapshotUnsubs.entries()) {
      if (otherWsId !== wsId) {
        this.activeSnapshotUnsubs.delete(otherWsId);
        try {
          otherUnsub();
        } catch (_) {}
      }
    }

    if (!isQuotaSaver && !this.isPaused && db && auth.currentUser && !isQuotaCircuitBroken() && !this.activeSnapshotUnsubs.has(wsId)) {
      try {
        const q = query(collection(db, 'quotations'), where('workspace_id', '==', wsId));
        const unsub = onSnapshot(
          q,
          async (snap) => {
            const remoteQuotes: Quotation[] = [];
            const remoteIds = new Set<string>();
            const deletedIds = new Set<string>();

            snap.docs.forEach((d) => {
              const item = this.docToQuotation(d.id, d.data());
              const itemWsId = item.workspace_id || item.workspaceId;
              if (!itemWsId || itemWsId === wsId) {
                if (item.is_deleted) {
                  deletedIds.add(d.id);
                } else {
                  remoteIds.add(d.id);
                  remoteQuotes.push(item);
                }
              }
            });

            try {
              const local = (await getFromLocalStore<Quotation>(this.QUOTATIONS_STORE)) || [];
              const mergedLocalMap = new Map<string, Quotation>();
              for (const raw of local) {
                if (!raw?.id) continue;
                const item = this.docToQuotation(raw.id, raw);
                mergedLocalMap.set(raw.id, item);
                const itemWsId = item.workspace_id || item.workspaceId;
                if (
                  itemWsId === wsId &&
                  !item.is_deleted &&
                  !remoteIds.has(raw.id) &&
                  !deletedIds.has(raw.id)
                ) {
                  remoteQuotes.push(item);
                }
              }
              for (const rq of remoteQuotes) {
                if (rq.id) mergedLocalMap.set(rq.id, rq);
              }
              deletedIds.forEach((delId) => mergedLocalMap.delete(delId));
              await saveToLocalStore(this.QUOTATIONS_STORE, Array.from(mergedLocalMap.values()));
            } catch (_) {}

            const sorted = remoteQuotes.sort(
              (a, b) => (b.revision_number ?? 0) - (a.revision_number ?? 0)
            );
            this.workspaceCache.set(wsId, { data: sorted, fetchedAt: Date.now() });
            this.enquiryQuotesCache.clear();
            if (typeof window !== 'undefined') {
              try {
                window.localStorage?.setItem('sas_quotes_ws_fetched_' + wsId, String(Date.now()));
              } catch (_) {}
            }

            const currentSubs = this.workspaceSubscribers.get(wsId);
            if (currentSubs) {
              currentSubs.forEach((cb) => {
                try {
                  cb([...sorted]);
                } catch (_) {}
              });
            }
          },
          () => {}
        );
        this.activeSnapshotUnsubs.set(wsId, unsub);
      } catch (_) {}
    }

    return () => {
      active = false;
      const currentSubs = this.workspaceSubscribers.get(wsId);
      if (currentSubs) {
        currentSubs.delete(callback);
        // Keep the workspace singleton onSnapshot alive across tab switches & modal unmounts
        // so switching views never re-downloads the entire quotations collection from Firestore.
      }
    };
  }

  public static subscribeByWorkspace(
    workspaceId: string,
    callback: (quotations: Quotation[]) => void
  ): () => void {
    return this.subscribe(workspaceId, callback);
  }

  public static subscribeToWorkspaceQuotations(
    workspaceId: string,
    callback: (quotations: Quotation[]) => void
  ): () => void {
    return this.subscribe(workspaceId, callback);
  }

  public static isSubscriptionsPaused(): boolean {
    return this.isPaused;
  }

  /**
   * Pauses all active Firestore onSnapshot listeners when tab is idle or sync is paused.
   * Preserves in-memory caches and registered subscriber callbacks.
   */
  public static pauseSubscriptions(): void {
    this.isPaused = true;
    for (const [wsId, unsub] of this.activeSnapshotUnsubs.entries()) {
      try {
        unsub();
      } catch (_) {}
    }
    this.activeSnapshotUnsubs.clear();
  }

  /**
   * Resumes Firestore onSnapshot listeners when sync is turned back on or tab becomes active.
   */
  public static resumeSubscriptions(workspaceId: string): void {
    this.isPaused = false;
    const wsId = workspaceId || 'ws_default';
    const subs = this.workspaceSubscribers.get(wsId);
    if (!subs || subs.size === 0) return;
    if (this.activeSnapshotUnsubs.has(wsId)) return;

    // Immediately push cached state to subscribers
    const cached = this.workspaceCache.get(wsId);
    if (cached) {
      subs.forEach((cb) => {
        try {
          cb([...cached.data]);
        } catch (_) {}
      });
    }

    // Attach fresh onSnapshot listener
    const unsubHolder = this.subscribe(wsId, () => {});
    unsubHolder();
  }

  /**
   * Canonical normalizer alias matching docToQuotation
   */
  public static normalizeQuotation(id: string, data: any): Quotation {
    return this.docToQuotation(id, data);
  }

  /**
   * Calculates structured financial_totals alongside standard subtotal/tax/grand_total
   */
  public static calculateFinancialTotals(
    lineItems: Array<any>,
    taxMode: QuotationTaxMode = 'taxes_extra',
    freightAmount: number = 0,
    taxRatePercent: number = 5
  ) {
    const normalizedItems = (lineItems || []).map((li) => ({
      ...li,
      quantity: Number(li.quantity ?? li.qty) || 0,
      unit_price: Number(li.unit_price) || 0,
      total_price:
        li.total_price !== undefined
          ? Number(li.total_price)
          : li.line_total !== undefined
          ? Number(li.line_total)
          : (Number(li.quantity ?? li.qty) || 0) * (Number(li.unit_price) || 0)
    }));
    const base = this.calculateTotals(normalizedItems, freightAmount, taxMode, taxRatePercent);
    return {
      items_subtotal: base.subtotal,
      total_line_discounts: 0,
      overall_discount_amount: 0,
      taxable_subtotal: base.subtotal,
      tax_amount: base.tax_amount,
      freight_amount: base.freight_amount,
      grand_total: base.grand_total
    };
  }

  /**
   * Extracts only genuine dynamic `@tag` / `{{tag}}` client/recipient templates from a recipient_config.
   * Literal single-deal values (like "Agua Nexus", "John Doe", or "sales@aguanexus.com") are stripped.
   */
  public static extractDynamicRecipientTemplates(cfg?: QuotationRecipientConfig | null): {
    companyNameTemplate?: string;
    attentionTemplate?: string;
    addressTemplate?: string;
    trnTemplate?: string;
    phoneTemplate?: string;
    emailTemplate?: string;
    subjectTemplate?: string;
  } {
    if (!cfg) return {};
    const companyNameTemplate = sanitizePresetDynamicTemplate(cfg.companyNameTemplate);
    const attentionTemplate = sanitizePresetDynamicTemplate(cfg.attentionTemplate);
    const addressTemplate = sanitizePresetDynamicTemplate(cfg.addressTemplate);
    const trnTemplate = sanitizePresetDynamicTemplate(cfg.trnTemplate);
    const phoneTemplate = sanitizePresetDynamicTemplate(cfg.phoneTemplate);
    const emailTemplate = sanitizePresetDynamicTemplate(cfg.emailTemplate);
    const subjectTemplate = sanitizePresetDynamicTemplate(cfg.subjectTemplate);
    return {
      ...(companyNameTemplate ? { companyNameTemplate } : {}),
      ...(attentionTemplate ? { attentionTemplate } : {}),
      ...(addressTemplate ? { addressTemplate } : {}),
      ...(trnTemplate ? { trnTemplate } : {}),
      ...(phoneTemplate ? { phoneTemplate } : {}),
      ...(emailTemplate ? { emailTemplate } : {}),
      ...(subjectTemplate ? { subjectTemplate } : {})
    };
  }

  /**
   * Clones `recipient_config` for preset storage while strictly allowing ONLY dynamic `@tag`
   * templates in the `*Template` fields — preventing literal single-deal client data leakage.
   */
  public static sanitizePresetRecipientConfig(
    cfg?: QuotationRecipientConfig | null
  ): QuotationRecipientConfig | undefined {
    if (!cfg) return undefined;
    const next: QuotationRecipientConfig = {
      ...cfg,
      ...(Array.isArray(cfg.recipientFieldRows)
        ? {
            recipientFieldRows: cfg.recipientFieldRows.map((r) => ({ ...r }))
          }
        : {}),
      ...(Array.isArray(cfg.offerFieldRows)
        ? {
            offerFieldRows: cfg.offerFieldRows.map((r) => ({ ...r }))
          }
        : {})
    };
    const templateKeys = [
      'companyNameTemplate',
      'attentionTemplate',
      'addressTemplate',
      'trnTemplate',
      'phoneTemplate',
      'emailTemplate',
      'subjectTemplate'
    ] as const;
    for (const key of templateKeys) {
      const safeTpl = sanitizePresetDynamicTemplate(cfg[key]);
      if (safeTpl) {
        next[key] = safeTpl;
      } else {
        delete next[key];
      }
    }
    return next;
  }

  /**
   * Deep-clones and normalizes `header_config.pageHeaderOverrides`, dropping empty or
   * inherit-only entries so quotation saves, revision clones, and preset snapshots stay tidy.
   */
  public static sanitizePageHeaderOverrides(
    raw?: Record<string | number, QuotationPageHeaderOverride> | null
  ): Record<string, QuotationPageHeaderOverride> | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const cleaned: Record<string, QuotationPageHeaderOverride> = {};
    for (const [rawKey, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== 'object') continue;
      const key = String(rawKey).trim();
      if (!key) continue;
      const normalized: QuotationPageHeaderOverride = {};
      if (
        entry.mode &&
        entry.mode !== 'inherit' &&
        (entry.mode === 'full_repeat' ||
          entry.mode === 'compact' ||
          entry.mode === 'logo_only' ||
          entry.mode === 'none')
      ) {
        normalized.mode = entry.mode;
      }
      if (typeof entry.customTitle === 'string' && entry.customTitle.trim() !== '') {
        normalized.customTitle = entry.customTitle.trim();
      }
      if (typeof entry.customRightText === 'string' && entry.customRightText.trim() !== '') {
        normalized.customRightText = entry.customRightText.trim();
      }
      if (typeof entry.showLogo === 'boolean') normalized.showLogo = entry.showLogo;
      if (typeof entry.showCompanyName === 'boolean') {
        normalized.showCompanyName = entry.showCompanyName;
      }
      if (typeof entry.showDate === 'boolean') normalized.showDate = entry.showDate;
      if (typeof entry.showQuoteRef === 'boolean') normalized.showQuoteRef = entry.showQuoteRef;
      if (typeof entry.showPageNumber === 'boolean') {
        normalized.showPageNumber = entry.showPageNumber;
      }
      if (Object.keys(normalized).length > 0) {
        cleaned[key] = normalized;
      }
    }
    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
  }

  /**
   * Pure helper (P0-3 / P1-4): Merges an incoming `header_config` onto an existing one while
   * atomically replacing `pageHeaderOverrides` whenever `incomingHeaderConfig` is provided,
   * so deleted or cleared per-page header override keys can NEVER resurrect from the base layer.
   */
  public static mergeHeaderConfigReplacingOverrides(
    existingHeaderConfig?: QuotationHeaderConfig | null,
    incomingHeaderConfig?: QuotationHeaderConfig | null
  ): QuotationHeaderConfig | undefined {
    if (!existingHeaderConfig && !incomingHeaderConfig) return undefined;
    if (incomingHeaderConfig) {
      const cleaned = this.sanitizePageHeaderOverrides(incomingHeaderConfig.pageHeaderOverrides);
      return {
        ...(existingHeaderConfig || {}),
        ...incomingHeaderConfig,
        pageHeaderOverrides: cleaned
      };
    }
    const cleanedExisting = this.sanitizePageHeaderOverrides(
      existingHeaderConfig?.pageHeaderOverrides
    );
    return {
      ...(existingHeaderConfig || {}),
      pageHeaderOverrides: cleanedExisting
    };
  }

  /**
   * Pure helper (P1-5): Merges a preset's `footer_config` onto the current Studio footer state
   * while ALWAYS explicitly setting `excluded_page_indices` (defaulting to `[]` when the target
   * preset does not define exclusions) so excluded pages never leak across preset switches.
   */
  public static resolveAppliedPresetFooterConfig(
    prevFooterConfig: QuotationFooterConfig,
    presetFooterConfig?: Partial<QuotationFooterConfig> | null,
    presetBankId?: string
  ): QuotationFooterConfig {
    return {
      ...prevFooterConfig,
      ...(presetFooterConfig || {}),
      excluded_page_indices: Array.isArray(presetFooterConfig?.excluded_page_indices)
        ? [...presetFooterConfig.excluded_page_indices]
        : [],
      ...(presetBankId ? { remittanceBankId: presetBankId } : {})
    };
  }

  /**
   * Serializes a complete studio preset snapshot preserving 100% of Phase 1 & Phase 2 settings.
   */
  public static serializePresetSnapshot(
    input: Omit<QuotationPreset, 'id'> & { id?: string }
  ): Omit<QuotationPreset, 'id'> & { id?: string } {
    const wsId = input.workspace_id || input.workspaceId || 'ws_default';
    const rawCols = input.visible_columns || {
      brand: true,
      model: true,
      origin: true,
      availability: true,
      unit_price: true
    };
    const resolvedUnitPrice =
      rawCols.showUnitPrice !== undefined
        ? rawCols.showUnitPrice
        : rawCols.unit_price ?? true;
    const resolvedUom = rawCols.showUom !== undefined ? rawCols.showUom : true;
    const resolvedLineTotal = rawCols.showLineTotal !== undefined ? rawCols.showLineTotal : true;
    const resolvedAmountInWords =
      rawCols.showAmountInWords !== undefined
        ? rawCols.showAmountInWords
        : input.amount_in_words_enabled ?? true;

    const normalizedColumns = {
      ...rawCols,
      brand: rawCols.brand ?? true,
      model: rawCols.model ?? true,
      origin: rawCols.origin ?? true,
      availability: rawCols.availability ?? true,
      unit_price: resolvedUnitPrice,
      showUnitPrice: resolvedUnitPrice,
      showUom: resolvedUom,
      showLineTotal: resolvedLineTotal,
      showItemAttributes: rawCols.showItemAttributes ?? true,
      attributeDisplayFormat: rawCols.attributeDisplayFormat ?? 'pills',
      hiddenAttributeKeys: Array.isArray(rawCols.hiddenAttributeKeys)
        ? [...rawCols.hiddenAttributeKeys]
        : [],
      attributeLayoutOrder: Array.isArray(rawCols.attributeLayoutOrder)
        ? [...rawCols.attributeLayoutOrder]
        : [],
      attributeLineBreaksAfter: Array.isArray(rawCols.attributeLineBreaksAfter)
        ? [...rawCols.attributeLineBreaksAfter]
        : [],
      attributeFullWidthKeys: Array.isArray(rawCols.attributeFullWidthKeys)
        ? [...rawCols.attributeFullWidthKeys]
        : [],
      balanceOrphanAttributeRow: rawCols.balanceOrphanAttributeRow !== false,
      showAmountInWords: resolvedAmountInWords,
      showLineItemImages: Boolean(rawCols.showLineItemImages),
      lineItemImageLayout: (
        rawCols.lineItemImageLayout === 'column' ||
        rawCols.lineItemImageLayout === 'inline_left' ||
        rawCols.lineItemImageLayout === 'inline_right' ||
        rawCols.lineItemImageLayout === 'below_specs' ||
        rawCols.lineItemImageLayout === 'photo_schedule'
          ? rawCols.lineItemImageLayout
          : 'inline_left'
      ) as 'column' | 'inline' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule',
      lineItemImageColumnPosition: (rawCols.lineItemImageColumnPosition || 'before_desc') as 'before_desc' | 'after_desc',
      lineItemImageAutoCollapseColumn: rawCols.lineItemImageAutoCollapseColumn !== false,
      lineItemImageSize: (
        rawCols.lineItemImageSize === 'xs' ||
        rawCols.lineItemImageSize === 'sm' ||
        rawCols.lineItemImageSize === 'md' ||
        rawCols.lineItemImageSize === 'lg' ||
        rawCols.lineItemImageSize === 'xl' ||
        rawCols.lineItemImageSize === 'custom'
          ? rawCols.lineItemImageSize
          : 'md'
      ) as 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom',
      lineItemImageCustomWidthPx:
        typeof rawCols.lineItemImageCustomWidthPx === 'number'
          ? rawCols.lineItemImageCustomWidthPx
          : undefined,
      lineItemImageAspectRatio: (rawCols.lineItemImageAspectRatio || '1:1') as '1:1' | '4:3' | '16:9' | 'auto',
      lineItemImageObjectFit: (rawCols.lineItemImageObjectFit || 'contain') as 'contain' | 'cover',
      lineItemImageBgFill: (rawCols.lineItemImageBgFill || 'white') as 'transparent' | 'white' | 'slate',
      lineItemImageFrame: (rawCols.lineItemImageFrame || 'card') as 'card' | 'rounded' | 'minimal' | 'shadow',
      bomSubComponentImageMode: (rawCols.bomSubComponentImageMode || 'off') as 'off' | 'small' | 'match_parent',
      photoScheduleColumns: (rawCols.photoScheduleColumns === 2 ? 2 : 3) as 2 | 3,
      photoScheduleNewPage: Boolean(rawCols.photoScheduleNewPage)
    };

    const normalizedBlocks = Array.isArray(input.layout_blocks)
      ? input.layout_blocks.map((block, index) => ({
          ...block,
          order: typeof block.order === 'number' ? block.order : index,
          enabled: block.enabled ?? block.is_visible ?? true,
          is_visible: block.is_visible ?? block.enabled ?? true,
          ...(block.type === 'spacer' || block.id?.startsWith('spacer_')
            ? {
                type: 'spacer' as const,
                spacer_height_mm:
                  typeof block.spacer_height_mm === 'number' ? block.spacer_height_mm : 20,
                spacer_fill_remaining: Boolean(block.spacer_fill_remaining)
              }
            : {}),
          ...(block.type === 'page_break' || block.id?.startsWith('break_')
            ? {
                type: 'page_break' as const,
                show_continuation_header: block.show_continuation_header !== false
              }
            : {}),
          ...(typeof block.showAlternateTotalWithOptionals === 'boolean'
            ? { showAlternateTotalWithOptionals: block.showAlternateTotalWithOptionals }
            : {}),
          ...(typeof block.alternateTotalWithOptionalsLabel === 'string'
            ? { alternateTotalWithOptionalsLabel: block.alternateTotalWithOptionalsLabel }
            : {})
        }))
      : undefined;

    const resolvedBankId =
      input.remittanceBankId ||
      input.remittance_bank_id ||
      input.footer_config?.remittanceBankId;

    const resolvedSealUrl = input.company_seal_url ?? input.footer_config?.companySealUrl;

    const normalizedFooterConfig = input.footer_config
      ? {
          ...input.footer_config,
          footerLayoutMode:
            input.footer_config.footerLayoutMode || input.footerLayoutMode || 'split',
          showBankRemittance:
            input.footer_config.showBankRemittance ?? input.showBankRemittance ?? true,
          showCustomerAcceptance:
            input.footer_config.showCustomerAcceptance ?? input.showCustomerAcceptance ?? true,
          showSignatories:
            input.footer_config.showSignatories ?? input.showSignatories ?? true,
          showPageNumbers: input.footer_config.showPageNumbers ?? true,
          showDisclaimer: input.footer_config.showDisclaimer ?? true,
          customDisclaimer: input.footer_config.customDisclaimer,
          remittanceBankId: resolvedBankId,
          ...(resolvedSealUrl !== undefined ? { companySealUrl: resolvedSealUrl } : {}),
          ...(Array.isArray(input.footer_config.customFooterPills)
            ? { customFooterPills: [...input.footer_config.customFooterPills] }
            : {})
        }
      : {
          footerLayoutMode: input.footerLayoutMode || 'split',
          showBankRemittance: input.showBankRemittance ?? true,
          showCustomerAcceptance: input.showCustomerAcceptance ?? true,
          showSignatories: input.showSignatories ?? true,
          showPageNumbers: true,
          showDisclaimer: true,
          remittanceBankId: resolvedBankId,
          ...(resolvedSealUrl !== undefined ? { companySealUrl: resolvedSealUrl } : {})
        };

    const normalizedFlyerAttachments = Array.isArray(input.flyer_attachments)
      ? input.flyer_attachments
          .filter((att) => att && Boolean(att.url))
          .map((att, idx) => {
            const rawType = (att.type || 'image').toLowerCase();
            const isNonImageDoc =
              rawType === 'pdf' ||
              rawType === 'document' ||
              rawType.includes('pdf') ||
              rawType.includes('msword') ||
              rawType.includes('officedocument');
            const renderAsAnnex =
              typeof att.render_as_annex_page === 'boolean'
                ? att.render_as_annex_page
                : !isNonImageDoc;
            const showTitleOnAnnex = this.resolveShowTitleOnAnnex(att);
            const resolvedPlacement =
              att.page_placement ||
              (renderAsAnnex ? 'annex_after' : 'index_only');
            return {
              ...att,
              id: att.id || `annex_${idx + 1}`,
              name: att.name !== undefined ? att.name : `Technical Annex ${idx + 1}`,
              url: att.url,
              type: att.type || 'image',
              render_as_annex_page: resolvedPlacement !== 'index_only',
              show_title_on_annex: showTitleOnAnnex,
              page_placement: resolvedPlacement,
              full_bleed: Boolean(att.full_bleed),
              exclude_from_page_count: Boolean(att.exclude_from_page_count)
            };
          })
      : [];

    const normalizedShowSubmittalsIndex =
      typeof input.show_submittals_index === 'boolean'
        ? input.show_submittals_index
        : true;

    const resolvedLogoUrl = input.header_config?.logoUrl ?? input.company_logo_url;
    const rawHeaderCfg = input.header_config || {};
    const resolvedDisplayMode =
      rawHeaderCfg.logoDisplayMode ||
      (rawHeaderCfg.showLogo === false ? 'no_logo' : 'logo_and_name');
    const resolvedLayoutMode =
      rawHeaderCfg.headerLayoutMode ||
      (resolvedDisplayMode === 'full_banner' || input.header_layout === 'centered_banner'
        ? rawHeaderCfg.headerLayoutMode || (resolvedDisplayMode === 'full_banner' ? 'banner' : 'centered')
        : rawHeaderCfg.alignment === 'centered'
        ? 'centered'
        : input.logo_position === 'right'
        ? 'split_right'
        : 'split_left');

    const normalizedHeaderConfig = {
      alignment:
        rawHeaderCfg.alignment ||
        (resolvedLayoutMode === 'centered' || resolvedLayoutMode === 'banner' ? 'centered' : 'split'),
      showPhone: rawHeaderCfg.showPhone ?? true,
      showEmail: rawHeaderCfg.showEmail ?? true,
      showWebsite: rawHeaderCfg.showWebsite ?? true,
      showTrn: rawHeaderCfg.showTrn ?? true,
      showCompanyName:
        resolvedDisplayMode === 'logo_only'
          ? false
          : rawHeaderCfg.showCompanyName ?? true,
      showLogo:
        resolvedDisplayMode === 'no_logo'
          ? false
          : rawHeaderCfg.showLogo ?? true,
      logoDisplayMode: resolvedDisplayMode,
      headerLayoutMode: resolvedLayoutMode,
      logoSpacing: rawHeaderCfg.logoSpacing || 'normal',
      logoHeightPx:
        typeof rawHeaderCfg.logoHeightPx === 'number' ? rawHeaderCfg.logoHeightPx : 48,
      logoMaxWidthPx:
        typeof rawHeaderCfg.logoMaxWidthPx === 'number'
          ? rawHeaderCfg.logoMaxWidthPx
          : resolvedDisplayMode === 'full_banner' || resolvedLayoutMode === 'banner'
          ? 700
          : 260,
      repeatHeaderOnSubsequentPages: rawHeaderCfg.repeatHeaderOnSubsequentPages ?? true,
      showLogoOnContinuationPages: rawHeaderCfg.showLogoOnContinuationPages ?? true,
      ...rawHeaderCfg,
      ...(input.companyNameOverride !== undefined && rawHeaderCfg.companyNameOverride === undefined
        ? { companyNameOverride: input.companyNameOverride }
        : {}),
      ...(input.documentFontFamily !== undefined && rawHeaderCfg.documentFontFamily === undefined
        ? { documentFontFamily: input.documentFontFamily }
        : {}),
      ...(input.topAccentBarStyle !== undefined && rawHeaderCfg.topAccentBarStyle === undefined
        ? { topAccentBarStyle: input.topAccentBarStyle }
        : {}),
      ...(input.tableHeaderStyle !== undefined && rawHeaderCfg.tableHeaderStyle === undefined
        ? { tableHeaderStyle: input.tableHeaderStyle }
        : {}),
      ...(input.blockHeaderStyle !== undefined && rawHeaderCfg.blockHeaderStyle === undefined
        ? { blockHeaderStyle: input.blockHeaderStyle }
        : {}),
      ...(Array.isArray(rawHeaderCfg.headerFields)
        ? { headerFields: rawHeaderCfg.headerFields.map((f) => ({ ...f })) }
        : {}),
      ...(() => {
        const cleaned = this.sanitizePageHeaderOverrides(rawHeaderCfg.pageHeaderOverrides);
        return cleaned ? { pageHeaderOverrides: cleaned } : { pageHeaderOverrides: undefined };
      })(),
      ...(resolvedLogoUrl !== undefined ? { logoUrl: resolvedLogoUrl } : {})
    };

    const resolvedFontFamily =
      input.documentFontFamily || normalizedHeaderConfig.documentFontFamily || 'sans';
    const resolvedTopBarStyle =
      input.topAccentBarStyle || normalizedHeaderConfig.topAccentBarStyle || 'thick';
    const resolvedTableHeaderStyle =
      input.tableHeaderStyle || normalizedHeaderConfig.tableHeaderStyle || 'solid';
    const resolvedBlockHeaderStyle =
      input.blockHeaderStyle || normalizedHeaderConfig.blockHeaderStyle || 'underline';
    const resolvedCompanyNameOverride =
      input.companyNameOverride ?? normalizedHeaderConfig.companyNameOverride;

    return {
      ...input,
      workspace_id: wsId,
      workspaceId: wsId,
      document_type: this.inferPresetDocumentType(input),
      is_default: Boolean(input.is_default),
      visible_columns: normalizedColumns,
      layout_blocks: normalizedBlocks,
      flyer_attachments: normalizedFlyerAttachments,
      show_submittals_index: normalizedShowSubmittalsIndex,
      table_density: input.table_density || 'comfortable',
      fontSizeScale: input.fontSizeScale || input.font_size_scale || 'standard',
      font_size_scale: input.fontSizeScale || input.font_size_scale || 'standard',
      table_font_scale: input.table_font_scale || undefined,
      block_style: input.block_style || 'framed',
      globalCardRadius: input.globalCardRadius || 'rounded',
      cardsOrder: input.cardsOrder || 'recipient_first',
      subjectPlacement: input.subjectPlacement || 'below_cards',
      recipient_config: this.sanitizePresetRecipientConfig(input.recipient_config),
      documentFontFamily: resolvedFontFamily,
      topAccentBarStyle: resolvedTopBarStyle,
      tableHeaderStyle: resolvedTableHeaderStyle,
      blockHeaderStyle: resolvedBlockHeaderStyle,
      companyNameOverride: resolvedCompanyNameOverride,
      remittanceBankId: resolvedBankId,
      remittance_bank_id: resolvedBankId,
      amount_in_words_enabled: resolvedAmountInWords,
      showBankRemittance: normalizedFooterConfig.showBankRemittance,
      showCustomerAcceptance: normalizedFooterConfig.showCustomerAcceptance,
      showSignatories: normalizedFooterConfig.showSignatories,
      footerLayoutMode: normalizedFooterConfig.footerLayoutMode,
      company_logo_url: resolvedLogoUrl,
      company_seal_url: resolvedSealUrl,
      signature_image_url: input.signature_image_url,
      customThemeColor: input.customThemeColor,
      pdf_filename_pattern: input.pdf_filename_pattern || undefined,
      omitted_fields: input.omitted_fields ? { ...input.omitted_fields } : undefined,
      auto_paginate_items: Boolean(input.auto_paginate_items),
      header_config: normalizedHeaderConfig,
      footer_config: {
        ...normalizedFooterConfig,
        ...(Array.isArray((normalizedFooterConfig as any).signatoryCustomLines)
          ? {
              signatoryCustomLines: (normalizedFooterConfig as any).signatoryCustomLines.map((l: any) => ({
                ...l
              }))
            }
          : {})
      }
    };
  }

  /**
   * Hydrates normalized studio state from a saved QuotationPreset snapshot.
   */
  public static hydrateFromPresetSnapshot(preset: QuotationPreset) {
    const serialized = this.serializePresetSnapshot(preset);
    return {
      presetId: preset.id || '',
      documentType: serialized.document_type || 'quotation',
      pdfFilenamePattern: serialized.pdf_filename_pattern || '',
      isDefault: Boolean(preset.is_default),
      visibleColumns: {
        ...serialized.visible_columns,
        hiddenAttributeKeys: [...(serialized.visible_columns.hiddenAttributeKeys || [])],
        attributeLayoutOrder: [...(serialized.visible_columns.attributeLayoutOrder || [])],
        attributeLineBreaksAfter: [...(serialized.visible_columns.attributeLineBreaksAfter || [])],
        attributeFullWidthKeys: [...(serialized.visible_columns.attributeFullWidthKeys || [])]
      },
      layoutBlocks: serialized.layout_blocks ? serialized.layout_blocks.map((b) => ({ ...b })) : [],
      flyerAttachments: serialized.flyer_attachments
        ? serialized.flyer_attachments.map((att) => ({ ...att }))
        : [],
      showSubmittalsIndex: serialized.show_submittals_index !== false,
      tableDensity: serialized.table_density || 'comfortable',
      fontSizeScale: serialized.fontSizeScale || 'standard',
      tableFontScale: serialized.table_font_scale || undefined,
      blockStyle: serialized.block_style || 'framed',
      globalCardRadius: serialized.globalCardRadius || 'rounded',
      cardsOrder: serialized.cardsOrder || 'recipient_first',
      subjectPlacement: serialized.subjectPlacement || 'below_cards',
      recipientConfig: serialized.recipient_config ? { ...serialized.recipient_config } : undefined,
      recipientTemplates: this.extractDynamicRecipientTemplates(serialized.recipient_config),
      documentFontFamily: serialized.documentFontFamily || 'sans',
      topAccentBarStyle: serialized.topAccentBarStyle || 'thick',
      tableHeaderStyle: serialized.tableHeaderStyle || 'solid',
      blockHeaderStyle: serialized.blockHeaderStyle || 'underline',
      companyNameOverride: serialized.companyNameOverride || '',
      remittanceBankId: serialized.remittanceBankId || '',
      headerConfig: { ...serialized.header_config },
      footerConfig: { ...serialized.footer_config },
      amountInWordsEnabled:
        serialized.visible_columns.showAmountInWords ??
        serialized.amount_in_words_enabled ??
        true,
      defaultTaxMode: serialized.default_tax_mode || 'taxes_extra',
      defaultPriceBasis: serialized.default_price_basis || 'Ex-Works',
      defaultPaymentTerms: serialized.default_payment_terms || '100% Advance',
      defaultValidityDays: serialized.default_validity_days ?? 30,
      themeAccent: serialized.theme_accent,
      customThemeColor: serialized.customThemeColor,
      companyLogoUrl: serialized.company_logo_url || serialized.header_config?.logoUrl || '',
      companySealUrl: serialized.company_seal_url || serialized.footer_config?.companySealUrl || '',
      signatureImageUrl: serialized.signature_image_url || '',
      omittedFields: serialized.omitted_fields ? { ...serialized.omitted_fields } : {},
      autoPaginateItems: Boolean(serialized.auto_paginate_items)
    };
  }

  /**
   * Pure helper: replaces an existing preset configuration in a preset array without duplicating IDs.
   */
  public static applyPresetUpdateInList(
    presets: QuotationPreset[],
    updatedPreset: QuotationPreset
  ): QuotationPreset[] {
    const exists = presets.some((p) => p.id === updatedPreset.id);
    if (!exists) {
      return [...presets, updatedPreset];
    }
    return presets.map((p) => (p.id === updatedPreset.id ? { ...p, ...updatedPreset } : p));
  }

  /**
   * Pure helper: marks `is_default: true` exclusively on `targetPresetId` while clearing `is_default` on sibling presets of the same document_type.
   */
  public static applyDefaultPresetInList(
    presets: QuotationPreset[],
    targetPresetId: string
  ): QuotationPreset[] {
    const targetPreset = presets.find((p) => p.id === targetPresetId);
    const targetDocType = targetPreset ? this.inferPresetDocumentType(targetPreset) : 'quotation';
    return presets.map((p) => {
      const pDocType = this.inferPresetDocumentType(p);
      if (pDocType !== targetDocType) {
        return p;
      }
      return {
        ...p,
        is_default: p.id === targetPresetId
      };
    });
  }

  /**
   * Saves or persists a reusable quotation preset.
   */
  public static async savePreset(
    preset: Omit<QuotationPreset, 'id'> & { id?: string }
  ): Promise<QuotationPreset> {
    const normalized = this.serializePresetSnapshot(preset);
    const wsId = normalized.workspace_id || normalized.workspaceId || 'ws_default';
    const presetId = preset.id || `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();

    const newPreset: QuotationPreset = this.sanitizePayloadForFirestoreLimit({
      ...normalized,
      id: presetId,
      workspace_id: wsId,
      workspaceId: wsId,
      createdAt: preset.createdAt || now,
      updatedAt: now
    });

    try {
      await safeSetDoc('quotation_presets', presetId, newPreset, { merge: false });
    } catch (_) {}

    try {
      const existing = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
      const updated = existing.filter((p) => p.id !== presetId).concat(newPreset);
      await saveToLocalStore(this.PRESETS_STORE, updated);
    } catch (_) {}

    this.presetsCache.delete(wsId);
    return newPreset;
  }

  /**
   * Normalizes bank account field aliases (account_title / account_name / beneficiaryName,
   * swift_code / swift_bic / swiftCode, branch_address / branchName) so Settings and Studio
   * read and write with 100% fidelity.
   */
  public static normalizeBankAccount(
    raw: Partial<DocumentProfileBankAccount & BankAccountProfile> & Record<string, any>,
    fallbackEntityName: string = ''
  ): DocumentProfileBankAccount & BankAccountProfile {
    const id = raw.id || `bank_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const bankName = (raw.bankName || raw.bank_name || '').trim();
    const beneficiaryName = (
      raw.beneficiaryName ||
      raw.account_name ||
      raw.account_title ||
      fallbackEntityName ||
      ''
    ).trim();
    const accountNumber = (raw.accountNumber || raw.account_number || '').trim();
    const iban = (raw.iban || '').trim();
    const swiftCode = (raw.swiftCode || raw.swift_bic || raw.swift_code || '').trim();
    const branchName = (raw.branchName || raw.branch_address || '').trim();
    const currency = (raw.currency || 'AED').trim();
    const isDefault = Boolean(raw.isDefault ?? raw.is_default ?? false);

    return {
      ...raw,
      id,
      bankName,
      bank_name: bankName,
      beneficiaryName,
      account_name: beneficiaryName,
      account_title: beneficiaryName,
      accountNumber,
      account_number: accountNumber,
      iban,
      swiftCode,
      swift_bic: swiftCode,
      swift_code: swiftCode,
      branchName,
      branch_address: branchName,
      currency,
      isDefault,
      is_default: isDefault
    };
  }

  /**
   * Pure helper: Non-destructively merges incoming profile changes onto an existing
   * WorkspaceDocumentProfile so extended Studio default fields (theme_accent, primary_signatory_name,
   * signature_image_url, header_config, recipient_config, footer_config, block_style, etc.) are never lost.
   */
  public static mergeWorkspaceDocumentProfile(
    existing: Partial<WorkspaceDocumentProfile> | null | undefined,
    incoming: Partial<WorkspaceDocumentProfile> & { workspace_id?: string; workspaceId?: string }
  ): WorkspaceDocumentProfile {
    const wsId =
      incoming.workspace_id ||
      incoming.workspaceId ||
      existing?.workspace_id ||
      existing?.workspaceId ||
      'ws_default';
    const profileId = incoming.id || existing?.id || `docprof_${wsId}`;
    const now = new Date().toISOString();

    const legalEntityName =
      incoming.legal_entity_name !== undefined
        ? incoming.legal_entity_name
        : existing?.legal_entity_name || '';

    const rawBanks =
      incoming.bank_accounts !== undefined
        ? incoming.bank_accounts
        : existing?.bank_accounts || [];
    const normalizedBanks = Array.isArray(rawBanks)
      ? rawBanks.map((b) => this.normalizeBankAccount(b as any, legalEntityName))
      : [];

    const baseMergedHeader = this.mergeHeaderConfigReplacingOverrides(
      existing?.header_config,
      incoming.header_config
    );
    const mergedHeaderConfig = baseMergedHeader
      ? {
          ...baseMergedHeader,
          ...(incoming.logo_url !== undefined
            ? { logoUrl: incoming.header_config?.logoUrl ?? incoming.logo_url }
            : {})
        }
      : undefined;

    const mergedRecipientConfig =
      existing?.recipient_config || incoming.recipient_config
        ? {
            ...(existing?.recipient_config || {}),
            ...(incoming.recipient_config || {})
          }
        : undefined;

    const mergedFooterConfig =
      existing?.footer_config || incoming.footer_config
        ? {
            ...(existing?.footer_config || {}),
            ...(incoming.footer_config || {})
          }
        : undefined;

    const resolvedSeal =
      incoming.company_seal_url ??
      incoming.stamp_seal_url ??
      existing?.company_seal_url ??
      existing?.stamp_seal_url ??
      '';

    return {
      ...(existing || {}),
      ...incoming,
      id: profileId,
      workspace_id: wsId,
      workspaceId: wsId,
      profile_name: incoming.profile_name ?? existing?.profile_name ?? 'Standard Legal Profile',
      legal_entity_name: legalEntityName,
      trn: incoming.trn ?? existing?.trn ?? '',
      address_line_1: incoming.address_line_1 ?? existing?.address_line_1 ?? '',
      address_line_2: incoming.address_line_2 ?? existing?.address_line_2 ?? '',
      city: incoming.city ?? existing?.city ?? '',
      country: incoming.country ?? existing?.country ?? '',
      phone: incoming.phone ?? existing?.phone ?? '',
      email: incoming.email ?? existing?.email ?? '',
      website: incoming.website ?? existing?.website ?? '',
      logo_url: incoming.logo_url ?? existing?.logo_url ?? '',
      stamp_seal_url: resolvedSeal,
      company_seal_url: resolvedSeal,
      signature_image_url: incoming.signature_image_url ?? existing?.signature_image_url,
      accent_color: incoming.accent_color ?? existing?.accent_color ?? '#2563eb',
      theme_accent: incoming.theme_accent ?? existing?.theme_accent,
      customThemeColor: incoming.customThemeColor ?? existing?.customThemeColor,
      block_style: incoming.block_style ?? existing?.block_style,
      globalCardRadius: incoming.globalCardRadius ?? existing?.globalCardRadius,
      cardsOrder: incoming.cardsOrder ?? existing?.cardsOrder,
      subjectPlacement: incoming.subjectPlacement ?? existing?.subjectPlacement,
      table_density: incoming.table_density ?? existing?.table_density,
      table_font_scale: incoming.table_font_scale ?? existing?.table_font_scale,
      fontSizeScale: incoming.fontSizeScale ?? incoming.font_size_scale ?? existing?.fontSizeScale ?? existing?.font_size_scale,
      font_size_scale: incoming.font_size_scale ?? incoming.fontSizeScale ?? existing?.font_size_scale ?? existing?.fontSizeScale,
      signatory_type: incoming.signatory_type ?? existing?.signatory_type,
      primary_signatory_name: incoming.primary_signatory_name ?? existing?.primary_signatory_name,
      primary_signatory_title: incoming.primary_signatory_title ?? existing?.primary_signatory_title,
      secondary_signatory_name: incoming.secondary_signatory_name ?? existing?.secondary_signatory_name,
      secondary_signatory_title: incoming.secondary_signatory_title ?? existing?.secondary_signatory_title,
      signature_style: incoming.signature_style ?? existing?.signature_style,
      ...(mergedHeaderConfig ? { header_config: mergedHeaderConfig } : {}),
      ...(mergedRecipientConfig ? { recipient_config: mergedRecipientConfig } : {}),
      ...(mergedFooterConfig ? { footer_config: mergedFooterConfig } : {}),
      ...(existing?.document_type_defaults || incoming.document_type_defaults
        ? {
            document_type_defaults: {
              ...(existing?.document_type_defaults || {}),
              ...(incoming.document_type_defaults || {})
            }
          }
        : {}),
      bank_accounts: normalizedBanks,
      is_default: incoming.is_default ?? existing?.is_default ?? true,
      createdAt: incoming.createdAt || existing?.createdAt || now,
      updatedAt: now
    };
  }

  /**
   * Overwrites an existing quotation preset in-place without duplicating preset IDs or losing
   * Studio layout fields (layout_blocks, header_config, recipient_config, footer_config, logos, seals, etc.).
   * Supports both updatePreset(presetId, updates) and updatePreset(workspaceId, presetId, updates).
   */
  public static async updatePreset(
    arg1: string,
    arg2: Partial<QuotationPreset> | string,
    arg3?: Partial<QuotationPreset>
  ): Promise<QuotationPreset> {
    const isThreeArgCall = typeof arg2 === 'string';
    const explicitWorkspaceId = isThreeArgCall ? arg1 : undefined;
    const presetId = isThreeArgCall ? (arg2 as string) : arg1;
    const presetUpdates: Partial<QuotationPreset> = (isThreeArgCall ? arg3 : arg2) || {};

    const now = new Date().toISOString();
    let existingPreset: QuotationPreset | undefined;

    try {
      const existingList = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
      existingPreset = existingList.find((p) => p.id === presetId);
    } catch (_) {}

    if (!existingPreset && explicitWorkspaceId) {
      try {
        const wsPresets = await this.getPresets(explicitWorkspaceId);
        existingPreset = wsPresets.find((p) => p.id === presetId);
      } catch (_) {}
    }

    const mergedVisibleColumns = {
      brand: true,
      model: true,
      origin: true,
      availability: true,
      unit_price: true,
      ...(existingPreset?.visible_columns || {}),
      ...(presetUpdates.visible_columns || {})
    };

    const mergedInput = {
      ...(existingPreset || {}),
      ...presetUpdates,
      id: presetId,
      workspace_id:
        explicitWorkspaceId ||
        presetUpdates.workspace_id ||
        presetUpdates.workspaceId ||
        existingPreset?.workspace_id ||
        'ws_default',
      preset_name: presetUpdates.preset_name || existingPreset?.preset_name || 'Updated Preset',
      default_tax_mode:
        presetUpdates.default_tax_mode || existingPreset?.default_tax_mode || 'taxes_extra',
      default_validity_days:
        presetUpdates.default_validity_days ?? existingPreset?.default_validity_days ?? 30,
      signatory_mode: presetUpdates.signatory_mode || existingPreset?.signatory_mode || 'single',
      visible_columns: mergedVisibleColumns,
      header_config: this.mergeHeaderConfigReplacingOverrides(
        existingPreset?.header_config,
        presetUpdates.header_config
      ),
      recipient_config:
        existingPreset?.recipient_config || presetUpdates.recipient_config
          ? {
              ...(existingPreset?.recipient_config || {}),
              ...(presetUpdates.recipient_config || {})
            }
          : undefined,
      footer_config:
        existingPreset?.footer_config || presetUpdates.footer_config
          ? {
              ...(existingPreset?.footer_config || {}),
              ...(presetUpdates.footer_config || {}),
              ...(presetUpdates.footer_config
                ? {
                    excluded_page_indices: Array.isArray(
                      presetUpdates.footer_config.excluded_page_indices
                    )
                      ? [...presetUpdates.footer_config.excluded_page_indices]
                      : []
                  }
                : {})
            }
          : undefined,
      layout_blocks: presetUpdates.layout_blocks ?? existingPreset?.layout_blocks,
      flyer_attachments: presetUpdates.flyer_attachments ?? existingPreset?.flyer_attachments,
      company_logo_url: presetUpdates.company_logo_url ?? existingPreset?.company_logo_url,
      company_seal_url: presetUpdates.company_seal_url ?? existingPreset?.company_seal_url,
      signature_image_url: presetUpdates.signature_image_url ?? existingPreset?.signature_image_url,
      customThemeColor: presetUpdates.customThemeColor ?? existingPreset?.customThemeColor,
      is_default: presetUpdates.is_default ?? existingPreset?.is_default ?? false,
      createdAt: existingPreset?.createdAt || now,
      updatedAt: now
    } as QuotationPreset;

    const normalized: QuotationPreset = this.sanitizePayloadForFirestoreLimit({
      ...this.serializePresetSnapshot(mergedInput),
      id: presetId,
      createdAt: mergedInput.createdAt,
      updatedAt: now
    });

    try {
      await safeSetDoc('quotation_presets', presetId, normalized, { merge: false });
    } catch (_) {}

    try {
      const existing = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
      const updated = this.applyPresetUpdateInList(existing, normalized);
      await saveToLocalStore(this.PRESETS_STORE, updated);
    } catch (_) {}

    this.presetsCache.delete(normalized.workspace_id || normalized.workspaceId || 'ws_default');
    return normalized;
  }

  /**
   * Marks `presetId` as `is_default: true` and clears `is_default` on all sibling presets in the workspace.
   */
  public static async setDefaultPreset(
    workspaceId: string,
    presetId: string
  ): Promise<QuotationPreset[]> {
    const wsId = workspaceId || 'ws_default';
    const now = new Date().toISOString();
    const currentPresets = await this.getPresets(wsId);
    const updatedWorkspacePresets = this.applyDefaultPresetInList(currentPresets, presetId).map(
      (p) => ({
        ...p,
        updatedAt: now
      })
    );

    // Sync to Firestore
    for (const preset of updatedWorkspacePresets) {
      if (preset.id) {
        try {
          await safeUpdateDoc('quotation_presets', preset.id, {
            is_default: Boolean(preset.is_default),
            updatedAt: now
          });
        } catch (_) {}
      }
    }

    // Sync to Local Store
    try {
      const targetPreset = currentPresets.find((p) => p.id === presetId);
      const targetDocType = targetPreset ? this.inferPresetDocumentType(targetPreset) : 'quotation';
      const allLocal = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
      const updatedAllLocal = allLocal.map((p) => {
        const itemWs = p.workspace_id || p.workspaceId;
        const pDocType = this.inferPresetDocumentType(p);
        if (itemWs === wsId && !p.is_deleted && pDocType === targetDocType) {
          return {
            ...p,
            is_default: p.id === presetId,
            updatedAt: now
          };
        }
        return p;
      });
      await saveToLocalStore(this.PRESETS_STORE, updatedAllLocal);
    } catch (_) {}

    this.presetsCache.set(wsId, { data: updatedWorkspacePresets, fetchedAt: Date.now() });
    return updatedWorkspacePresets;
  }

  /**
   * Retrieves all quotation presets for a workspace, strictly isolated.
   * Uses a 30-minute in-memory cache + IndexedDB-first lookup to prevent redundant reads on modal opens.
   */
  public static async getPresets(workspaceId: string): Promise<QuotationPreset[]> {
    if (!workspaceId) return [];

    const PRESETS_TTL_MS = 24 * 60 * 60 * 1000;
    const cached = this.presetsCache.get(workspaceId);
    if (cached && Date.now() - cached.fetchedAt < PRESETS_TTL_MS) {
      return [...cached.data];
    }

    // 1. Check IndexedDB store & 24-hour localStorage TTL first (0 Firestore reads on page reload even when workspace has 0 presets)
    try {
      const local = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
      const localMatches = local
        .filter((p) => {
          const itemWsId = p.workspace_id || p.workspaceId;
          return itemWsId === workspaceId && !p.is_deleted;
        })
        .map((p) => this.docToPreset(p.id!, p));
      const lastFetchedStr =
        typeof window !== 'undefined'
          ? window.localStorage?.getItem(`sas_presets_fetched_${workspaceId}`)
          : null;
      const lastFetchedAt = lastFetchedStr ? parseInt(lastFetchedStr, 10) : 0;
      const isRecentlyFetched = lastFetchedAt > 0 && Date.now() - lastFetchedAt < PRESETS_TTL_MS;

      if (localMatches.length > 0 || isRecentlyFetched) {
        const sortedLocal = localMatches.sort((a, b) =>
          (a.preset_name || '').localeCompare(b.preset_name || '')
        );
        this.presetsCache.set(workspaceId, { data: sortedLocal, fetchedAt: Date.now() });
        return [...sortedLocal];
      }
    } catch (_) {}

    let presets: QuotationPreset[] = [];

    // 2. Cold fallback: query Firestore and persist to IndexedDB
    try {
      const snap = await safeGetDocs('quotation_presets', where('workspace_id', '==', workspaceId));
      if (snap && !snap.empty) {
        snap.forEach((d) => {
          const item = this.docToPreset(d.id, d.data());
          const itemWsId = item.workspace_id || item.workspaceId;
          if (itemWsId === workspaceId && !item.is_deleted) {
            presets.push(item);
          }
        });
      }
      if (typeof window !== 'undefined') {
        try {
          window.localStorage?.setItem(`sas_presets_fetched_${workspaceId}`, String(Date.now()));
        } catch (_) {}
      }
    } catch (_) {}

    if (presets.length > 0) {
      try {
        const existing = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
        const fetchedIds = new Set(presets.map((p) => p.id));
        const merged = existing.filter((p) => !fetchedIds.has(p.id)).concat(presets);
        await saveToLocalStore(this.PRESETS_STORE, merged);
      } catch (_) {}
    }

    const sorted = presets.sort((a, b) => (a.preset_name || '').localeCompare(b.preset_name || ''));
    this.presetsCache.set(workspaceId, { data: sorted, fetchedAt: Date.now() });
    return sorted;
  }

  /**
   * Deletes a quotation preset (soft delete with local and cloud sync).
   */
  public static async deletePreset(presetId: string): Promise<boolean> {
    if (!presetId) return false;
    const now = new Date().toISOString();
    try {
      await safeUpdateDoc('quotation_presets', presetId, {
        is_deleted: true,
        is_default: false,
        deleted_at: now
      });
    } catch (_) {}

    try {
      const existing = (await getFromLocalStore<QuotationPreset>(this.PRESETS_STORE)) || [];
      const updated = existing.map((p) =>
        p.id === presetId ? { ...p, is_deleted: true, is_default: false, deleted_at: now } : p
      );
      await saveToLocalStore(this.PRESETS_STORE, updated);
    } catch (_) {}

    this.presetsCache.clear();
    return true;
  }

  /**
   * Retrieves the active document profile for a workspace, strictly isolated.
   * Uses a 24-hour localStorage TTL + in-memory cache + IndexedDB-first lookup to prevent redundant reads on modal opens.
   */
  public static async getWorkspaceDocumentProfile(
    workspaceId: string
  ): Promise<WorkspaceDocumentProfile | null> {
    if (!workspaceId) return null;

    const PROFILE_TTL_MS = 24 * 60 * 60 * 1000;
    const cached = this.profileCache.get(workspaceId);
    if (cached && Date.now() - cached.fetchedAt < PROFILE_TTL_MS) {
      return cached.data ? { ...cached.data } : null;
    }

    // 1. Check Local IndexedDB Cache & 24-hour localStorage TTL first (0 Firestore reads on page reload even when null)
    try {
      const local =
        (await getFromLocalStore<WorkspaceDocumentProfile>(this.PROFILES_STORE)) || [];
      const localMatch = local.find((p) => {
        const itemWsId = p.workspace_id || p.workspaceId;
        return itemWsId === workspaceId && !p.is_deleted;
      });
      if (localMatch) {
        const merged = this.mergeWorkspaceDocumentProfile(null, localMatch);
        this.profileCache.set(workspaceId, { data: merged, fetchedAt: Date.now() });
        return merged;
      }
      const lastFetchedStr =
        typeof window !== 'undefined'
          ? window.localStorage?.getItem(`sas_profile_fetched_${workspaceId}`)
          : null;
      const lastFetchedAt = lastFetchedStr ? parseInt(lastFetchedStr, 10) : 0;
      if (lastFetchedAt > 0 && Date.now() - lastFetchedAt < PROFILE_TTL_MS) {
        this.profileCache.set(workspaceId, { data: null, fetchedAt: Date.now() });
        return null;
      }
    } catch (_) {}

    // 2. Cold fallback: Try Firestore fetch (scoped by workspace_id) and persist to IndexedDB
    try {
      const snap = await safeGetDocs('workspace_document_profiles', where('workspace_id', '==', workspaceId));
      if (typeof window !== 'undefined') {
        try {
          window.localStorage?.setItem(`sas_profile_fetched_${workspaceId}`, String(Date.now()));
        } catch (_) {}
      }
      if (snap && !snap.empty) {
        let found: WorkspaceDocumentProfile | null = null;
        snap.forEach((d) => {
          const data = d.data() as any;
          const itemWsId = data.workspace_id || data.workspaceId;
          if (itemWsId === workspaceId && !data.is_deleted) {
            found = this.mergeWorkspaceDocumentProfile(null, {
              id: d.id,
              ...data,
              workspace_id: workspaceId,
              workspaceId: workspaceId
            });
          }
        });
        if (found) {
          this.profileCache.set(workspaceId, { data: found, fetchedAt: Date.now() });
          try {
            const existing =
              (await getFromLocalStore<WorkspaceDocumentProfile>(this.PROFILES_STORE)) || [];
            const updated = existing
              .filter((p) => p.id !== (found as WorkspaceDocumentProfile).id)
              .concat(found);
            await saveToLocalStore(this.PROFILES_STORE, updated);
          } catch (_) {}
          return found;
        }
      }
    } catch (_) {}

    this.profileCache.set(workspaceId, { data: null, fetchedAt: Date.now() });
    return null;
  }

  /**
   * Saves or updates the document profile for a workspace, merging non-destructively with any
   * existing profile fields so extended Studio default settings are never lost.
   */
  public static async saveWorkspaceDocumentProfile(
    profile: Partial<WorkspaceDocumentProfile> & { workspace_id: string }
  ): Promise<WorkspaceDocumentProfile> {
    const wsId = profile.workspace_id || profile.workspaceId || 'ws_default';
    let existingProfile: WorkspaceDocumentProfile | null = null;
    try {
      existingProfile = await this.getWorkspaceDocumentProfile(wsId);
    } catch (_) {}

    const fullProfile = this.sanitizePayloadForFirestoreLimit(
      this.mergeWorkspaceDocumentProfile(existingProfile, profile)
    );
    const profileId = fullProfile.id!;

    // 1. Persist to Firestore
    try {
      await safeSetDoc('workspace_document_profiles', profileId, fullProfile, { merge: false });
    } catch (_) {}

    // 2. Persist to IndexedDB cache
    try {
      const existing =
        (await getFromLocalStore<WorkspaceDocumentProfile>(this.PROFILES_STORE)) || [];
      const updated = existing
        .filter((p) => p.id !== profileId && (p.workspace_id || p.workspaceId) !== wsId)
        .concat(fullProfile);
      await saveToLocalStore(this.PROFILES_STORE, updated);
    } catch (_) {}

    this.profileCache.set(wsId, { data: fullProfile, fetchedAt: Date.now() });
    return fullProfile;
  }
}
