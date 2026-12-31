import React, { Component } from 'react';
import {
  Quotation,
  CommercialDocumentType,
  WorkspaceDocumentProfile,
  QuotationPreset,
  QuotationPresetColumns,
  DocumentProfileBankAccount,
  BankAccountProfile,
  QuotationThemeAccent,
  QuotationSignatureStyle,
  QuotationLogoPosition,
  QuotationHeaderLayout,
  QuotationTableDensity,
  QuotationTableFontScale,
  QuotationFontSizeScale,
  QuotationBlockConfig,
  QuotationBlockPiece,
  QuotationTextFormatStyle,
  QuotationBlockId,
  StudioSelectedSection,
  QuotationHeaderConfig,
  QuotationHeaderFieldItem,
  QuotationPageHeaderOverride,
  QuotationRecipientConfig,
  QuotationFooterConfig,
  QuotationPageMode,
  QuotationLineItem,
  Attachment,
  QuotationDocumentFontFamily,
  QuotationTopAccentBarStyle,
  QuotationSectionHeaderStyle,
  QuotationSignatoryBlockAlign,
  QuotationSignatoryTextAlign,
  QuotationStampPlacement,
  QuotationSignatureVerticalSpacing,
  QuotationSignatureLineWidth,
  QuotationSignatoryCustomLine
} from '../../types';
import {
  amountToWords,
  amountToWordsAED,
  amountInWordsAED,
  formatAmountInWords
} from '../../utils/numberToWords';
import { isTechnicalSectionHeaderLine } from '../../utils/compositeBomUtils';
import {
  resolveSubComponentDisplayQty,
  formatSubComponentQty,
  resolveIsItemizedCompositeSet
} from '../../utils/subComponentQty';
import {
  buildInlineLineItemFieldKey,
  resolveInlineEditSeedValue
} from '../../utils/inlineQuickEdit';
import {
  resolveLineItemOptionBadges,
  shouldSuppressRowOptionGroupBadge,
  filterLineItemsForOptionDisplayMode,
  isOptionalQuotationLineItem,
  resolveLineItemSignedTotal,
  calculateOptionalItemsTotals,
  shouldShowAlternateTotalWithOptionals,
  DEFAULT_ALTERNATE_TOTAL_WITH_OPTIONALS_LABEL
} from '../../utils/optionalTotals';
import {
  computeSectionSubtotals,
  resolveSectionHeaderForItem,
  estimateSectionHeaderHeightMm,
  isNamedOptionGroup
} from '../../utils/quotationEngine';
import {
  resolveOptionalLineItemFlag,
  resolveRevisionNumber
} from '../../utils/quotationHydrationHelpers';
import {
  QuotationTokenContext,
  buildQuotationTokenMap,
  resolveQuotationTokens,
  renderResolvedQuotationText,
  shouldHideCustomRow,
  isFieldOmitted,
  formatCleanDocumentEnquiryRef,
  isSyntheticInternalId,
  combineCityCountry,
  isQuotationSnapshotFrozen
} from '../../utils/quotationTokenResolver';
import { QuotationRepository } from '../../services/repositories/QuotationRepository';
import { rasterizePdfToPageImages } from '../../services/attachmentStorage';
export { amountToWords, amountToWordsAED, amountInWordsAED, formatAmountInWords };
import {
  FileText,
  Building2,
  Calendar,
  Clock,
  Mail,
  Phone,
  Smartphone,
  MapPin,
  Hash,
  User,
  Globe,
  CheckCircle2,
  AlertCircle,
  Landmark,
  ShieldCheck,
  FileCheck,
  DollarSign
} from 'lucide-react';

const runtimePdfPageDataUrlCache = new Map<string, string>();

export interface PdfOrImageSheetRendererProps {
  url: string;
  name?: string;
  type?: string;
  pageNumber?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const PdfOrImageSheetRenderer: React.FC<PdfOrImageSheetRendererProps> = ({
  url,
  name,
  type,
  pageNumber = 1,
  className,
  style
}) => {
  const isPdf = Boolean(
    type?.toLowerCase().includes('pdf') ||
      /^data:application\/pdf/i.test(url || '') ||
      /\.pdf(\?|#|$)/i.test(url || '')
  );

  const cacheKey = `${url || ''}::p${pageNumber || 1}`;
  const [renderedDataUrl, setRenderedDataUrl] = React.useState<string | null>(() =>
    isPdf ? runtimePdfPageDataUrlCache.get(cacheKey) || null : null
  );
  const [renderFailed, setRenderFailed] = React.useState(false);

  React.useEffect(() => {
    if (!isPdf || !url) {
      setRenderedDataUrl(null);
      setRenderFailed(false);
      return;
    }
    const cached = runtimePdfPageDataUrlCache.get(cacheKey);
    if (cached) {
      setRenderedDataUrl(cached);
      setRenderFailed(false);
      return;
    }

    let cancelled = false;
    setRenderFailed(false);

    rasterizePdfToPageImages(url, {
      maxPages: Math.max(1, pageNumber || 1),
      scale: 1.75,
      quality: 0.86
    })
      .then((pages) => {
        if (cancelled) return;
        const target =
          pages.find((p) => p.pageNumber === (pageNumber || 1)) || pages[0];
        if (target?.dataUrl) {
          runtimePdfPageDataUrlCache.set(cacheKey, target.dataUrl);
          setRenderedDataUrl(target.dataUrl);
        } else {
          setRenderFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRenderFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isPdf, url, pageNumber, cacheKey]);

  if (!isPdf) {
    return (
      <img
        src={url}
        alt=""
        className={className}
        style={style}
      />
    );
  }

  if (renderedDataUrl) {
    return (
      <img
        src={renderedDataUrl}
        alt={name || 'PDF Page'}
        className={className}
        style={style}
      />
    );
  }

  if (renderFailed) {
    return (
      <div className="w-full h-full min-h-[240mm] flex flex-col items-center justify-center bg-white border border-slate-200 rounded p-4 text-slate-700">
        <object
          data={url}
          type="application/pdf"
          className="w-full h-full min-h-[240mm]"
        >
          <div className="flex flex-col items-center justify-center p-8 text-center">
            <FileText className="w-8 h-8 text-slate-400 mb-2" />
            <p className="text-xs font-semibold text-slate-800">
              {name || 'Attached PDF Document'}
            </p>
            <p className="text-[10px] text-slate-500 mt-1">
              PDF Annex Sheet
            </p>
          </div>
        </object>
      </div>
    );
  }

  return (
    <div className="w-full min-h-[180px] flex flex-col items-center justify-center bg-slate-50 border border-slate-200 rounded p-6 text-slate-600">
      <FileText className="w-6 h-6 text-slate-400 animate-pulse mb-2" />
      <span className="text-[11px] font-medium text-slate-600">
        Rendering PDF page...
      </span>
    </div>
  );
};

export const QUOTATION_THEMES: Record<
  QuotationThemeAccent,
  {
    name: string;
    primaryHex: string;
    darkHex: string;
    subtleBg: string;
    badgeBg: string;
    tableHeaderBg: string;
    borderColor: string;
  }
> = {
  navy: {
    name: 'Executive Navy',
    primaryHex: '#0f172a',
    darkHex: '#020617',
    subtleBg: '#f8fafc',
    badgeBg: 'bg-slate-900',
    tableHeaderBg: 'bg-slate-900',
    borderColor: '#0f172a'
  },
  emerald: {
    name: 'Industrial Emerald',
    primaryHex: '#065f46',
    darkHex: '#064e3b',
    subtleBg: '#f0fdf4',
    badgeBg: 'bg-emerald-800',
    tableHeaderBg: 'bg-emerald-800',
    borderColor: '#065f46'
  },
  blue: {
    name: 'Corporate Blue',
    primaryHex: '#1d4ed8',
    darkHex: '#1e40af',
    subtleBg: '#eff6ff',
    badgeBg: 'bg-blue-700',
    tableHeaderBg: 'bg-blue-700',
    borderColor: '#1d4ed8'
  },
  crimson: {
    name: 'Precision Crimson',
    primaryHex: '#9f1239',
    darkHex: '#881337',
    subtleBg: '#fff1f2',
    badgeBg: 'bg-rose-900',
    tableHeaderBg: 'bg-rose-900',
    borderColor: '#9f1239'
  },
  slate: {
    name: 'Modern Slate',
    primaryHex: '#334155',
    darkHex: '#1e293b',
    subtleBg: '#f8fafc',
    badgeBg: 'bg-slate-700',
    tableHeaderBg: 'bg-slate-700',
    borderColor: '#334155'
  },
  amber: {
    name: 'Industrial Amber',
    primaryHex: '#b45309',
    darkHex: '#92400e',
    subtleBg: '#fffbeb',
    badgeBg: 'bg-amber-700',
    tableHeaderBg: 'bg-amber-700',
    borderColor: '#b45309'
  },
  teal: {
    name: 'Marine Teal',
    primaryHex: '#0f766e',
    darkHex: '#115e59',
    subtleBg: '#f0fdfa',
    badgeBg: 'bg-teal-700',
    tableHeaderBg: 'bg-teal-700',
    borderColor: '#0f766e'
  }
};

export const DEFAULT_QUOTATION_BLOCKS: QuotationBlockConfig[] = [
  { id: 'terms', enabled: true, placement: 'left', style: 'framed', fontScale: 'standard', padding: 'standard' },
  { id: 'totals', enabled: true, placement: 'right', style: 'framed', fontScale: 'standard', padding: 'standard' },
  { id: 'remittance', enabled: true, placement: 'left', style: 'framed', fontScale: 'standard', padding: 'standard' },
  { id: 'signatory', enabled: true, placement: 'right', style: 'framed', fontScale: 'standard', padding: 'standard' },
  { id: 'acceptance', enabled: true, placement: 'full', style: 'framed', fontScale: 'standard', padding: 'standard' }
];

export interface QuotationTableChunk {
  items: QuotationLineItem[];
  startIndex: number;
  isContinuation: boolean;
  splitFromItemNumber?: number;
  estimatedHeightMm?: number;
}

export interface QuotationSheetPartition {
  sheetNumber: number;
  bodyPageNumber?: number;
  displayPageNumber?: number | null;
  excludedFromPageCount?: boolean;
  excludeFromPageCount?: boolean;
  totalSheets: number;
  pageLabel: string;
  blocks: QuotationBlockConfig[];
  pageBreakBlock?: QuotationBlockConfig;
  showContinuationHeader: boolean;
  tableChunk?: QuotationTableChunk;
  isTableContinuationSheet?: boolean;
  isLastDocumentSheet?: boolean;
}

export function normalizeQuotationBlockKind(block?: QuotationBlockConfig | null): string {
  if (!block) return '';
  const rawId = String(block.id || '').trim();
  return (
    block.type ||
    (rawId === 'page_break' || rawId.startsWith('break_') || rawId.startsWith('page_break_')
      ? 'page_break'
      : rawId === 'spacer' || rawId.startsWith('spacer_')
      ? 'spacer'
      : rawId)
  );
}

export interface CustomPieceVisibilityContext {
  quotation?: Quotation;
  enquiry?: any;
  tokenContext?: QuotationTokenContext;
  activeLogoUrl?: string;
  activeSealUrl?: string;
  activeSignatureUrl?: string;
}

/**
 * Evaluates whether a single custom block Lego piece produces visible rendered content
 * matching renderCustomPiece's runtime visibility rules (for preview, print, and pagination).
 */
export function isCustomBlockPieceRenderable(
  piece?: QuotationBlockPiece | null,
  ctx?: CustomPieceVisibilityContext
): boolean {
  if (!piece || piece.enabled === false) return false;

  if (piece.type === 'heading' || piece.type === 'rich_text') {
    const rawText = String(piece.text || '').trim();
    if (!rawText) return false;
    if (ctx?.tokenContext) {
      return resolveQuotationTokens(rawText, ctx.tokenContext).trim() !== '';
    }
    return true;
  }

  if (piece.type === 'list') {
    const rawList = piece.listItems || piece.items || [];
    return rawList.some((it) => {
      const trimmed = String(it || '').trim();
      if (!trimmed) return false;
      if (ctx?.tokenContext) {
        return resolveQuotationTokens(trimmed, ctx.tokenContext).trim() !== '';
      }
      return true;
    });
  }

  if (piece.type === 'field_rows') {
    const quotation = ctx?.quotation;
    const enquiry = ctx?.enquiry;
    const isFrozen = quotation ? isQuotationSnapshotFrozen(quotation) : false;
    const livePriceBasis = (
      quotation?.price_basis ||
      (!isFrozen ? enquiry?.price_basis : '') ||
      ''
    ).trim();
    const liveDeliveryPeriod = (
      quotation?.delivery_period ||
      (!isFrozen ? enquiry?.delivery_period : '') ||
      ''
    ).trim();
    const livePaymentTerms = (
      quotation?.payment_terms ||
      (!isFrozen ? enquiry?.payment_terms : '') ||
      ''
    ).trim();

    return (piece.fieldRows || []).some((r) => {
      if (!r || r.enabled === false) return false;
      const rawLabel = ctx?.tokenContext
        ? resolveQuotationTokens(r.label || '', ctx.tokenContext)
        : r.label || '';
      const cleanLbl = rawLabel.replace(/:$/, '').trim().toLowerCase();
      let rawVal = r.value || '';
      if (/^(?:price\s*basis|incoterms?)$/i.test(cleanLbl) && livePriceBasis) {
        rawVal = livePriceBasis;
      } else if (
        /^(?:delivery(?:\s*period|\s*time|\s*schedule|\s*terms|\s*lead\s*time)?|lead\s*time)$/i.test(
          cleanLbl
        ) &&
        liveDeliveryPeriod
      ) {
        rawVal = liveDeliveryPeriod;
      } else if (
        /^(?:payment(?:\s*terms)?|terms\s*of\s*payment)$/i.test(cleanLbl) &&
        livePaymentTerms
      ) {
        rawVal = livePaymentTerms;
      }
      const resolvedVal = (
        ctx?.tokenContext ? resolveQuotationTokens(rawVal, ctx.tokenContext) : rawVal
      ).trim();
      const isEmptyOrDash = !resolvedVal || resolvedVal === '—';
      if (r.hideIfEmpty && isEmptyOrDash) return false;
      return true;
    });
  }

  if (piece.type === 'table') {
    const headers = piece.tableHeaders || ['Milestone / Item', 'Schedule', 'Amount / Notes'];
    const hasHeaders = headers.some((h) => String(h || '').trim() !== '');
    const hasRows = (piece.tableRows || []).some(
      (r) => Array.isArray(r) && r.some((c) => String(c || '').trim() !== '')
    );
    const hasSummary = (piece.tableSummaryRow || []).some(
      (c) => String(c || '').trim() !== ''
    );
    return hasHeaders || hasRows || hasSummary;
  }

  if (piece.type === 'money_summary') {
    return (piece.moneyRows || []).some((r) => r && r.enabled !== false);
  }

  if (piece.type === 'image') {
    const src =
      piece.imageSource === 'company_logo'
        ? ctx?.activeLogoUrl ?? ctx?.quotation?.company_logo_url ?? ''
        : piece.imageSource === 'company_seal'
        ? ctx?.activeSealUrl ?? ctx?.quotation?.company_seal_url ?? ''
        : piece.imageSource === 'signature'
        ? ctx?.activeSignatureUrl ?? ctx?.quotation?.signature_image_url ?? ''
        : piece.imageUrl || '';
    const secondarySrc = piece.imageSecondaryUrl || '';
    return Boolean(String(src || '').trim() || String(secondarySrc || '').trim());
  }

  if (piece.type === 'signature_box' || piece.type === 'qr_code') {
    return true;
  }

  if (piece.type === 'divider') {
    const dStyle = piece.dividerStyle || 'solid';
    return dStyle !== 'space_only' && dStyle !== 'blank';
  }

  if (piece.type === 'columns') {
    if (Array.isArray(piece.leftPieces) || Array.isArray(piece.rightPieces)) {
      return (
        (piece.leftPieces || []).some((cp) => isCustomBlockPieceRenderable(cp, ctx)) ||
        (piece.rightPieces || []).some((cp) => isCustomBlockPieceRenderable(cp, ctx))
      );
    }
    return (piece.columnItems || []).some(
      (col) => Array.isArray(col) && col.some((cp) => isCustomBlockPieceRenderable(cp, ctx))
    );
  }

  return false;
}

/**
 * Determines whether a layout block produces actual visible content on a rendered sheet.
 * Returns false for page_break, spacer, disabled/hidden blocks, blocks excluded by document_type
 * or section visibility flags, and empty custom/signatory/acceptance blocks.
 */
export function isRenderableContentBlock(
  block?: QuotationBlockConfig | null,
  quotation?: Quotation,
  customPieceCtx?: CustomPieceVisibilityContext
): boolean {
  if (!block || block.enabled === false || block.is_visible === false) return false;
  const rawId = String(block.id || '').trim();
  const bType = normalizeQuotationBlockKind(block);
  if (!bType || bType === 'page_break' || bType === 'spacer') return false;

  const docType = quotation?.document_type || 'quotation';
  const isDeliveryNote = docType === 'delivery_note';
  const isPurchaseOrder = docType === 'purchase_order';
  const isReceiptVoucher = docType === 'receipt';
  const isPaymentVoucher = docType === 'payment_voucher';
  const isMaterialReturnNote =
    docType === 'material_return_note' || (docType as string) === 'material_return';
  const isDebitNote = docType === 'debit_note';

  if (bType === 'rec_amount_banner' || rawId === 'rec_amount_banner') {
    return isReceiptVoucher && quotation?.receipt_metadata?.show_amount_banner !== false;
  }
  if (bType === 'rec_payment_instrument' || rawId === 'rec_payment_instrument') {
    return isReceiptVoucher && quotation?.receipt_metadata?.show_instrument_card !== false;
  }
  if (bType === 'rec_balance_statement' || rawId === 'rec_balance_statement') {
    return isReceiptVoucher && quotation?.receipt_metadata?.show_balance_card !== false;
  }
  if (bType === 'pv_disbursed_banner' || rawId === 'pv_disbursed_banner') {
    return isPaymentVoucher && quotation?.payment_voucher_metadata?.show_amount_banner !== false;
  }
  if (bType === 'pv_bill_allocation' || rawId === 'pv_bill_allocation') {
    return isPaymentVoucher && quotation?.payment_voucher_metadata?.show_allocation_table !== false;
  }
  if (bType === 'pv_treasury_details' || rawId === 'pv_treasury_details') {
    return isPaymentVoucher && quotation?.payment_voucher_metadata?.show_treasury_card !== false;
  }
  if (bType === 'pv_beneficiary_details' || rawId === 'pv_beneficiary_details') {
    return isPaymentVoucher && quotation?.payment_voucher_metadata?.show_beneficiary_card !== false;
  }
  if (bType === 'pv_approval_matrix' || rawId === 'pv_approval_matrix') {
    return isPaymentVoucher && quotation?.payment_voucher_metadata?.show_approval_matrix !== false;
  }
  if (bType === 'do_dispatch_party' || rawId === 'do_dispatch_party') {
    return isDeliveryNote && (quotation?.delivery_metadata as any)?.show_dispatch_signoff_card !== false;
  }
  if (bType === 'do_receiving_party' || rawId === 'do_receiving_party') {
    return isDeliveryNote && (quotation?.delivery_metadata as any)?.show_receiver_signoff_card !== false;
  }
  if (bType === 'vendor_return_claim' || rawId === 'vendor_return_claim') {
    return (
      (isMaterialReturnNote || isDebitNote) &&
      (quotation?.vendor_return_metadata as any)?.show_issuer_signoff_card !== false
    );
  }
  if (bType === 'vendor_return_ack' || rawId === 'vendor_return_ack') {
    return (
      (isMaterialReturnNote || isDebitNote) &&
      (quotation?.vendor_return_metadata as any)?.show_vendor_ack_card !== false
    );
  }

  if (isDeliveryNote || isMaterialReturnNote) {
    if (
      bType === 'terms' ||
      rawId === 'terms' ||
      bType === 'totals' ||
      rawId === 'totals' ||
      bType === 'remittance' ||
      rawId === 'remittance' ||
      bType === 'acceptance' ||
      rawId === 'acceptance' ||
      bType === 'signatory' ||
      bType === 'signatories' ||
      rawId === 'signatory' ||
      rawId === 'signatories'
    ) {
      return false;
    }
  }
  if (isDebitNote) {
    if (
      bType === 'terms' ||
      rawId === 'terms' ||
      bType === 'remittance' ||
      rawId === 'remittance' ||
      bType === 'acceptance' ||
      rawId === 'acceptance' ||
      bType === 'signatory' ||
      bType === 'signatories' ||
      rawId === 'signatory' ||
      rawId === 'signatories'
    ) {
      return false;
    }
  }
  if (isReceiptVoucher || isPaymentVoucher) {
    if (
      bType === 'terms' ||
      rawId === 'terms' ||
      bType === 'totals' ||
      rawId === 'totals' ||
      bType === 'acceptance' ||
      rawId === 'acceptance' ||
      bType === 'remittance' ||
      rawId === 'remittance' ||
      (isPaymentVoucher &&
        (bType === 'signatory' ||
          bType === 'signatories' ||
          rawId === 'signatory' ||
          rawId === 'signatories'))
    ) {
      return false;
    }
  }

  const isCustomBlock =
    bType === 'custom' ||
    rawId.startsWith('custom_') ||
    (Array.isArray(block.pieces) && block.pieces.length > 0);
  if (isCustomBlock) {
    const pieces = Array.isArray(block.pieces) ? block.pieces : [];
    const effectiveCtx: CustomPieceVisibilityContext = customPieceCtx || { quotation };
    return pieces.some((p) => isCustomBlockPieceRenderable(p, effectiveCtx));
  }

  if (bType === 'terms' || rawId === 'terms') {
    if (quotation?.show_commercial_terms === false) return false;
    return true;
  }

  if (bType === 'totals' || rawId === 'totals') {
    return true;
  }

  if (bType === 'remittance' || rawId === 'remittance') {
    if (isPurchaseOrder && !quotation?.footer_config?.showBankRemittanceOnPo) {
      return false;
    }
    if (
      quotation?.footer_config?.showBankRemittance === false ||
      quotation?.showBankRemittance === false ||
      quotation?.show_bank_details === false
    ) {
      return false;
    }
    return true;
  }

  if (bType === 'acceptance' || rawId === 'acceptance') {
    if (
      quotation?.footer_config?.showCustomerAcceptance === false ||
      quotation?.showCustomerAcceptance === false ||
      quotation?.customer_acceptance_enabled === false
    ) {
      return false;
    }
    const vis = block.visibleFields || {};
    const defaultOnKeys = ['signature', 'name', 'date', 'stamp'];
    const defaultOffKeys = ['title', 'po_number'];
    const hasBuiltInSlot =
      defaultOnKeys.some((k) => vis[k] !== false) ||
      defaultOffKeys.some((k) => vis[k] === true);
    const hasCustomSlot =
      (Array.isArray(block.customAcceptanceSlots) &&
        block.customAcceptanceSlots.some((cs) => cs && cs.enabled !== false && Boolean(cs.label?.trim()))) ||
      (Array.isArray(block.customRows) &&
        block.customRows.some((cr) => cr && cr.enabled !== false && Boolean((cr.label || cr.value || '').trim())));
    const hasStatement = vis.statement !== false;
    const hasNote = Boolean(block.customNote && block.customNote.trim());
    const hasHeader = block.headerStyleOverride !== 'none' && block.showHeading !== false;
    if (!hasBuiltInSlot && !hasCustomSlot && !hasStatement && !hasNote && !hasHeader) {
      return false;
    }
    return true;
  }

  if (
    bType === 'signatory' ||
    bType === 'signatories' ||
    rawId === 'signatory' ||
    rawId === 'signatories'
  ) {
    const fc = quotation?.footer_config || {};
    if (fc.showSignatories === false || quotation?.showSignatories === false) {
      return false;
    }
    const sigMode = quotation?.signatory_type || (quotation as any)?.signatory_mode;
    const showSeal = quotation?.show_company_seal !== false;
    if (sigMode === 'none' && !showSeal) {
      return false;
    }
    const visLines = fc.visibleSignatoryLines || {};
    const bVis = block.visibleFields || {};
    const isDual = sigMode === 'dual';
    const sig0 = quotation?.signatories?.[0];
    const sig1 = quotation?.signatories?.[1];
    const col0StampOrSig =
      bVis.signatory_stamp_space === false
        ? false
        : sig0?.show_stamp_or_signature !== undefined
        ? sig0.show_stamp_or_signature
        : fc.primaryShowStampOrSignature !== undefined
        ? fc.primaryShowStampOrSignature !== false
        : quotation?.show_company_seal !== false;
    const col1StampOrSig =
      isDual &&
      (bVis.signatory_stamp_space === false
        ? false
        : sig1?.show_stamp_or_signature !== undefined
        ? sig1.show_stamp_or_signature
        : fc.secondaryShowStampOrSignature !== false);
    const anyStampOrSig = Boolean(col0StampOrSig || col1StampOrSig);
    const hasNameLine =
      visLines.name !== false && bVis.signatory_primary_name !== false;
    const hasTitleLine =
      visLines.title !== false && bVis.signatory_primary_title !== false;
    const hasPhoneLine =
      visLines.phone !== false &&
      Boolean(fc.showSignatoryPhone || sig0?.phone || (isDual && sig1?.phone));
    const hasEmailLine =
      visLines.email !== false &&
      Boolean(fc.showSignatoryEmail || sig0?.email || (isDual && sig1?.email));
    const hasDateLine = visLines.date !== false && Boolean(fc.showDateSignedLine);
    const hasCustomLines =
      visLines.custom !== false &&
      Array.isArray(fc.signatoryCustomLines) &&
      fc.signatoryCustomLines.some((l) => Boolean((l?.value || l?.label || '').trim()));
    const hasOpeningOrClosing = Boolean(
      (sig0?.opening_line ?? fc.primaryOpeningLine ?? '').trim() ||
        (sig0?.closing_salutation ?? fc.primaryClosingSalutation ?? '').trim() ||
        (isDual &&
          ((sig1?.opening_line ?? fc.secondaryOpeningLine ?? '').trim() ||
            (sig1?.closing_salutation ?? fc.secondaryClosingSalutation ?? '').trim()))
    );
    const footerLayoutMode = fc.footerLayoutMode || quotation?.footerLayoutMode || 'split';
    const hasForAndOnBehalf =
      bVis.signatory_company_header === false
        ? false
        : fc.showForAndOnBehalf !== undefined
        ? Boolean(fc.showForAndOnBehalf)
        : footerLayoutMode === 'seller_only';
    const hasTitleHeader =
      Boolean(block.titleOverride && block.titleOverride.trim()) &&
      block.headerStyleOverride !== 'none';

    if (
      !anyStampOrSig &&
      !hasNameLine &&
      !hasTitleLine &&
      !hasPhoneLine &&
      !hasEmailLine &&
      !hasDateLine &&
      !hasCustomLines &&
      !hasOpeningOrClosing &&
      !hasForAndOnBehalf &&
      !hasTitleHeader
    ) {
      return false;
    }
    return true;
  }

  return false;
}

export function estimateBlockHeightMm(
  block: QuotationBlockConfig,
  quotation?: Quotation
): number {
  const bType = block.type || block.id;
  if (bType === 'spacer') {
    return Math.max(4, Number(block.spacer_height_mm || 14));
  }
  if (bType === 'page_break') {
    return 0;
  }
  if (
    bType === 'rec_amount_banner' ||
    bType === 'pv_disbursed_banner' ||
    bType === 'return_reason_banner'
  ) {
    return 24;
  }
  if (
    bType === 'do_dispatch_party' ||
    bType === 'do_receiving_party' ||
    bType === 'vendor_return_claim' ||
    bType === 'vendor_return_ack' ||
    bType === 'return_dispatch_party' ||
    bType === 'return_receiving_vendor' ||
    bType === 'pv_treasury_details' ||
    bType === 'pv_beneficiary_details' ||
    bType === 'pv_instrument_details' ||
    bType === 'rec_payment_instrument' ||
    bType === 'rec_balance_statement'
  ) {
    return (block.placement || 'full') === 'full' ? 30 : 24;
  }
  if (bType === 'pv_bill_allocation') {
    const allocCount = quotation?.payment_voucher_metadata?.allocated_bills?.length || 1;
    return 22 + Math.min(6, allocCount) * 6;
  }
  if (bType === 'terms') {
    const customRowsCount = Array.isArray((block as any).customRows)
      ? ((block as any).customRows as Array<any>).filter((r) => r?.visible !== false).length
      : 5;
    const notesText = String(quotation?.notes || '').trim();
    const notesLines = notesText
      ? notesText
          .split(/\r?\n/)
          .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.trim().length / 55)), 0)
      : 0;
    return Math.min(85, 16 + customRowsCount * 4.5 + (notesLines > 0 ? 6 + notesLines * 3.6 : 0));
  }
  if (bType === 'totals') {
    const hasWords = quotation?.amount_in_words_enabled !== false;
    return hasWords ? 42 : 32;
  }
  if (bType === 'remittance') {
    return 40;
  }
  if (bType === 'signatory' || bType === 'signatories') {
    const sigSpaceMm = Number(
      (quotation?.footer_config as any)?.signatureSpaceHeightMm ?? 25
    );
    return Math.max(42, 24 + Math.min(45, Math.max(12, sigSpaceMm)));
  }
  if (bType === 'acceptance') {
    return 32;
  }
  if (
    bType === 'custom' ||
    String(block.id || '').startsWith('custom_') ||
    (Array.isArray(block.pieces) && block.pieces.length > 0)
  ) {
    const renderablePieces = (Array.isArray(block.pieces) ? block.pieces : []).filter((p) =>
      isCustomBlockPieceRenderable(p, { quotation })
    );
    if (renderablePieces.length === 0) return 0;
    return Math.min(75, 14 + renderablePieces.length * 9);
  }
  return (block.placement || 'full') === 'full' ? 28 : 24;
}

export function prepareOptionFilteredLineItems(
  lineItems: QuotationLineItem[] | undefined | null,
  optionDisplayMode: string = 'all_separate_tables'
): QuotationLineItem[] {
  const raw = Array.isArray(lineItems) ? lineItems : [];
  const tagged: QuotationLineItem[] = [];
  raw.forEach((it, originalIdx) => {
    if (!it) return;
    tagged.push({
      ...it,
      sourceLineIndex:
        typeof (it as any).sourceLineIndex === 'number'
          ? (it as any).sourceLineIndex
          : originalIdx
    });
  });

  return filterLineItemsForOptionDisplayMode(tagged, optionDisplayMode);
}

export function resolveCanonicalLineItemIndex(
  item: QuotationLineItem | undefined | null,
  fallbackIndex: number
): number {
  return typeof (item as any)?.sourceLineIndex === 'number'
    ? (item as any).sourceLineIndex
    : fallbackIndex;
}

export function resolveLineItemOptionalFlag(params: {
  effectiveOptionLabel?: string | null;
  explicitOptionalOverride?: boolean;
  compositeOverrideOptional?: boolean;
  itemIsOptional?: boolean;
}): boolean {
  return resolveOptionalLineItemFlag(params);
}

export function splitLineItemsIntoChunks(
  lineItems: QuotationLineItem[] = [],
  options?: {
    autoPaginate?: boolean;
    columnConfig?: QuotationPresetColumns;
    preTableOverheadMm?: number;
    quotation?: Quotation;
  } | boolean,
  _density?: 'compact' | 'comfortable' | 'spacious',
  preTableOverheadMm: number = 0
): QuotationTableChunk[] {
  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    return [
      {
        items: [],
        startIndex: 0,
        isContinuation: false,
        estimatedHeightMm: 0
      }
    ];
  }

  const autoPaginate =
    typeof options === 'boolean' ? options : Boolean(options?.autoPaginate);
  const colCfg = (typeof options === 'object' && options !== null ? options.columnConfig : undefined) || {};
  const quoteObj = typeof options === 'object' && options !== null ? options.quotation : undefined;
  const resolvedPreTableOverheadMm =
    typeof options === 'object' && options !== null && typeof options.preTableOverheadMm === 'number'
      ? options.preTableOverheadMm
      : preTableOverheadMm;
  const showImgs = Boolean(colCfg.showLineItemImages);
  const baseImgLayout = colCfg.lineItemImageLayout || 'inline_left';
  const baseImgSize = colCfg.lineItemImageSize || 'md';
  const customWidthPx = colCfg.lineItemImageCustomWidthPx || 72;
  const bomSubImgMode = colCfg.bomSubComponentImageMode || 'small';
  const showSubAttrsGlobal = colCfg.showBomSubComponentAttributes !== false;
  const showAttrs = colCfg.showItemAttributes !== false;
  const showBrand = colCfg.brand ?? true;
  const showModel = colCfg.model ?? true;
  const showOrigin = colCfg.origin ?? true;
  const showAvailability = colCfg.availability ?? true;
  const attrFormat = colCfg.attributeDisplayFormat || 'grid_2col_balanced';
  const balanceOrphan = colCfg.balanceOrphanAttributeRow ?? true;
  const hiddenAttrKeys = new Set(
    (colCfg.hiddenAttributeKeys || []).map((k) => String(k).trim().toLowerCase())
  );
  const showDedicatedImageCol =
    showImgs &&
    ((baseImgLayout as string) === 'Dedicated Column' || (baseImgLayout as string) === 'table_col');

  const rawFontScale = String(
    quoteObj?.table_font_scale ||
      (colCfg as any).tableFontScale ||
      quoteObj?.font_size_scale ||
      (quoteObj as any)?.fontSizeScale ||
      'standard'
  ).toLowerCase();
  const fontScaleMultiplier =
    rawFontScale === 'xs'
      ? 0.9
      : rawFontScale === 'sm' || rawFontScale === 'compact'
      ? 0.95
      : rawFontScale === 'lg' || rawFontScale === 'large'
      ? 1.09
      : rawFontScale === 'xl'
      ? 1.18
      : 1.0;

  const rawDensity = String(_density || quoteObj?.table_density || 'compact').toLowerCase();
  const densityExtraPadMm =
    rawDensity === 'spacious' ? 2.6 : rawDensity === 'comfortable' ? 1.1 : 0;

  const isFullRepeatContHeader =
    quoteObj?.header_config?.continuationHeaderMode === 'full_repeat';

  const resolveSizePx = (sizeKey?: string): number => {
    switch (sizeKey) {
      case 'xs':
        return 32;
      case 'sm':
      case 'compact':
        return 48;
      case 'md':
      case 'standard':
        return 72;
      case 'lg':
      case 'large':
        return 110;
      case 'xl':
        return 160;
      case 'custom':
        return Math.min(260, Math.max(24, Number(customWidthPx) || 72));
      default:
        return 72;
    }
  };

  const countWrappedLines = (text: string, charsPerLine: number): number => {
    const trimmed = (text || '').trim();
    if (!trimmed) return 0;
    const safeChars = Math.max(12, charsPerLine);
    return trimmed
      .split(/\r?\n/)
      .reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.trim().length / safeChars)), 0);
  };

  const canonicalEstimatorAttrKey = (rawKey: string): string => {
    const norm = String(rawKey || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\bcolours\b/g, 'color')
      .replace(/\bcolour\b/g, 'color')
      .replace(/\bdimensions\b/g, 'dimension');
    if (
      norm === 'brand' ||
      norm === 'make' ||
      norm === 'brand make' ||
      norm === 'make brand' ||
      norm === 'manufacturer' ||
      norm === 'brand manufacturer'
    ) {
      return 'brand';
    }
    if (
      norm === 'model' ||
      norm === 'model no' ||
      norm === 'part no' ||
      norm === 'part' ||
      norm === 'model part' ||
      norm === 'model part no'
    ) {
      return 'model';
    }
    if (
      norm === 'origin' ||
      norm === 'country' ||
      norm === 'country of origin' ||
      norm === 'origin country'
    ) {
      return 'origin';
    }
    if (
      norm === 'delivery' ||
      norm === 'availability' ||
      norm === 'delivery availability' ||
      norm === 'lead time' ||
      norm === 'lead time delivery' ||
      norm === 'delivery lead time' ||
      norm === 'delivery time' ||
      norm === 'delivery period'
    ) {
      return 'delivery';
    }
    return norm;
  };

  const SHEET_1_BUDGET_MM = Math.max(65, 172 - Math.max(0, resolvedPreTableOverheadMm));
  const CONTINUATION_SHEET_BUDGET_MM = isFullRepeatContHeader ? 184 : 206;
  const hasAnyBomSetInTable = lineItems.some(
    (it) => Array.isArray(it?.sub_components) && it.sub_components.length > 0
  );
  const TABLE_CONT_FOOTER_ROW_MM = 9.5;
  const MID_SET_CONT_NOTICE_ROW_MM = 7.5;

  const estimateParentRowHeightMm = (item: QuotationLineItem): number => {
    const itemOverride = item.image_display_override || 'inherit';
    const effectiveLayout =
      itemOverride !== 'inherit'
        ? itemOverride
        : showImgs
        ? baseImgLayout === 'inline'
          ? 'inline_left'
          : baseImgLayout
        : 'hidden';

    const hasVisual = Boolean(item.image_url || item.secondary_image_url);
    const effSizeKey =
      item.image_size_override && item.image_size_override !== 'inherit'
        ? item.image_size_override
        : baseImgSize;
    const px = resolveSizePx(effSizeKey);
    const hasInlineVisual =
      hasVisual &&
      !showDedicatedImageCol &&
      (effectiveLayout === 'inline_left' || effectiveLayout === 'inline_right');
    const inlineImgWidthMm = hasInlineVisual ? Math.ceil(px / 3.78) + 3.5 : 0;
    const textWidthRatio = hasInlineVisual
      ? Math.max(0.45, (94 - inlineImgWidthMm) / 94)
      : 1.0;

    const titleCharsPerLine = Math.max(
      26,
      Math.floor((58 / fontScaleMultiplier) * textWidthRatio)
    );
    const descCharsPerLine = Math.max(
      30,
      Math.floor((64 / fontScaleMultiplier) * textWidthRatio)
    );
    const pillCharsBudget2Col = Math.max(
      13,
      Math.floor((24 / fontScaleMultiplier) * textWidthRatio)
    );

    const { cleanDescription, extractedSpecsAttrs } =
      extractLineItemAttributesAndCleanDescription(item);
    const titleLines = Math.max(
      1,
      countWrappedLines(item.item_name || item.description || '', titleCharsPerLine)
    );
    const descLines =
      cleanDescription && cleanDescription.trim() !== (item.item_name || '').trim()
        ? countWrappedLines(cleanDescription, descCharsPerLine)
        : 0;
    const noteLines = countWrappedLines(item.row_note || '', descCharsPerLine);
    const hasSubs = Array.isArray(item.sub_components) && item.sub_components.length > 0;
    const spacerMm = !hasSubs ? Number(item.row_spacer_after_mm || 0) : 0;

    // Calculate technical attributes & metadata pills vertical height matching renderItemsTable
    let attributesHeightMm = 0;
    if (showAttrs) {
      const allAttrs: Array<{ key: string; value: string }> = [];
      if (showBrand && item.brand_make && item.brand_make.trim() && item.brand_make !== '—') {
        allAttrs.push({ key: 'Brand', value: item.brand_make.trim() });
      }
      if (showModel && item.model_part_no && item.model_part_no.trim() && item.model_part_no !== '—') {
        allAttrs.push({ key: 'Model', value: item.model_part_no.trim() });
      }
      if (showOrigin && item.country_of_origin && item.country_of_origin.trim() && item.country_of_origin !== '—') {
        allAttrs.push({ key: 'Origin', value: item.country_of_origin.trim() });
      }
      const effAvail =
        item.availability || (item as any).lead_time_note || (item as any).delivery_time;
      if (showAvailability && effAvail && String(effAvail).trim()) {
        allAttrs.push({ key: 'Delivery', value: String(effAvail).trim() });
      }

      const rawAttrs: Array<{ key: string; value: string }> = [];
      const itemAny = item as any;
      if (Array.isArray(item.attributes)) {
        item.attributes.forEach((a) => {
          if (a && (a.key || (a as any).name) && String(a.value ?? '').trim()) {
            rawAttrs.push({
              key: String(a.key || (a as any).name).trim(),
              value: String(a.value).trim()
            });
          }
        });
      } else if (itemAny.attributes && typeof itemAny.attributes === 'object') {
        Object.entries(itemAny.attributes).forEach(([k, v]) => {
          if (k && v !== undefined && v !== null && String(v).trim() !== '') {
            rawAttrs.push({ key: String(k).trim(), value: String(v).trim() });
          }
        });
      }
      if (Array.isArray(itemAny.specs)) {
        itemAny.specs.forEach((s: any) => {
          if (s && s.key && s.value) {
            rawAttrs.push({ key: String(s.key).trim(), value: String(s.value).trim() });
          }
        });
      }
      if (Array.isArray(itemAny.specifications)) {
        itemAny.specifications.forEach((s: any) => {
          if (s && s.key && s.value) {
            rawAttrs.push({ key: String(s.key).trim(), value: String(s.value).trim() });
          }
        });
      }
      extractedSpecsAttrs.forEach((ea) => {
        if (ea && ea.key && ea.value) {
          rawAttrs.push({ key: String(ea.key).trim(), value: String(ea.value).trim() });
        }
      });

      rawAttrs.forEach((attr) => {
        const cKey = canonicalEstimatorAttrKey(attr.key);
        if (cKey === 'brand' && !showBrand) return;
        if (cKey === 'model' && !showModel) return;
        if (cKey === 'origin' && !showOrigin) return;
        if (cKey === 'delivery' && !showAvailability) return;
        if (!allAttrs.some((a) => canonicalEstimatorAttrKey(a.key) === cKey)) {
          allAttrs.push(attr);
        }
      });

      const itemVisibleKeys = Array.isArray(item.visible_attributes)
        ? item.visible_attributes.map((k) => canonicalEstimatorAttrKey(k))
        : undefined;
      const itemHiddenKeys = Array.isArray(item.hidden_attributes)
        ? item.hidden_attributes.map((k) => canonicalEstimatorAttrKey(k))
        : undefined;

      const visibleAttrs = allAttrs.filter((attr) => {
        const kLower = attr.key.toLowerCase();
        const cKey = canonicalEstimatorAttrKey(attr.key);
        if (
          hiddenAttrKeys.has(kLower) ||
          Array.from(hiddenAttrKeys).some((hk) => canonicalEstimatorAttrKey(hk) === cKey)
        ) {
          return false;
        }
        if (itemVisibleKeys !== undefined) {
          return (
            itemVisibleKeys.includes(cKey) ||
            item.visible_attributes!.some((k) => String(k || '').toLowerCase() === kLower)
          );
        }
        if (itemHiddenKeys !== undefined) {
          return (
            !itemHiddenKeys.includes(cKey) &&
            !item.hidden_attributes!.some((k) => String(k || '').toLowerCase() === kLower)
          );
        }
        return true;
      });

      if (visibleAttrs.length > 0) {
        const effectiveOrderRaw =
          Array.isArray(item.attribute_order) && item.attribute_order.length > 0
            ? item.attribute_order
            : Array.isArray(colCfg.attributeLayoutOrder)
            ? colCfg.attributeLayoutOrder
            : [];
        const effectiveOrderCanonical = effectiveOrderRaw.map((k) =>
          canonicalEstimatorAttrKey(k)
        );
        const orderedVisibleAttrs =
          effectiveOrderCanonical.length > 0
            ? [...visibleAttrs].sort((a, b) => {
                const idxA = effectiveOrderCanonical.indexOf(canonicalEstimatorAttrKey(a.key));
                const idxB = effectiveOrderCanonical.indexOf(canonicalEstimatorAttrKey(b.key));
                if (idxA === -1 && idxB === -1) return 0;
                if (idxA === -1) return 1;
                if (idxB === -1) return -1;
                return idxA - idxB;
              })
            : visibleAttrs;

        const breakSet = new Set<string>(
          (
            Array.isArray(item.attribute_line_breaks_after)
              ? item.attribute_line_breaks_after
              : colCfg.attributeLineBreaksAfter || []
          ).map((k) => canonicalEstimatorAttrKey(k))
        );
        const fullWidthSet = new Set<string>(
          (
            Array.isArray(item.attribute_full_width_keys)
              ? item.attribute_full_width_keys
              : colCfg.attributeFullWidthKeys || []
          ).map((k) => canonicalEstimatorAttrKey(k))
        );

        const maxCols = attrFormat === 'grid_3col' ? 3 : 2;
        const rows: Array<Array<{ key: string; value: string; isFullWidth: boolean }>> = [];
        let curRow: Array<{ key: string; value: string; isFullWidth: boolean }> = [];

        orderedVisibleAttrs.forEach((attr) => {
          const cKey = canonicalEstimatorAttrKey(attr.key);
          const isFull = fullWidthSet.has(cKey);
          const hasBreak = breakSet.has(cKey);
          if (isFull) {
            if (curRow.length > 0) {
              rows.push(curRow);
              curRow = [];
            }
            rows.push([{ ...attr, isFullWidth: true }]);
            return;
          }
          curRow.push({ ...attr, isFullWidth: false });
          if (hasBreak || curRow.length >= maxCols) {
            rows.push(curRow);
            curRow = [];
          }
        });
        if (curRow.length > 0) {
          rows.push(curRow);
        }

        if (attrFormat === 'pills' || attrFormat === 'inline_text') {
          const totalChars = visibleAttrs.reduce(
            (sum, a) => sum + a.key.length + a.value.length + 5,
            0
          );
          const pillLines = Math.max(1, Math.ceil(totalChars / Math.max(24, descCharsPerLine - 4)));
          attributesHeightMm += 3.2 + pillLines * 4.4 * fontScaleMultiplier;
        } else {
          let gridHeightMm = 3.5;
          rows.forEach((r) => {
            if (r.length === 1 && (r[0].isFullWidth || balanceOrphan)) {
              const cellLen = r[0].key.length + 2 + r[0].value.length;
              const fullCharsBudget = pillCharsBudget2Col * 2 + 4;
              const lines = Math.max(1, Math.ceil(cellLen / fullCharsBudget));
              gridHeightMm += (4.8 + Math.max(0, lines - 1) * 3.6) * fontScaleMultiplier;
            } else {
              const cellBudget =
                maxCols === 3 ? Math.max(11, Math.floor(pillCharsBudget2Col * 0.66)) : pillCharsBudget2Col;
              const maxLinesInRow = r.reduce((m, cell) => {
                const cellLen = cell.key.length + 2 + cell.value.length;
                const lines = Math.max(1, Math.ceil(cellLen / cellBudget));
                return Math.max(m, lines);
              }, 1);
              gridHeightMm += (4.8 + Math.max(0, maxLinesInRow - 1) * 3.6) * fontScaleMultiplier;
            }
          });
          attributesHeightMm += gridHeightMm;
        }
      }
    }

    const textHeightMm =
      (10.0 +
        Math.max(0, titleLines - 1) * 3.9 +
        descLines * 3.7 +
        (noteLines > 0 ? Math.max(4.6, noteLines * 3.7) : 0)) *
        fontScaleMultiplier +
      attributesHeightMm +
      densityExtraPadMm;

    if (
      !hasVisual ||
      effectiveLayout === 'hidden' ||
      String(effectiveLayout) === 'none' ||
      effectiveLayout === 'photo_schedule'
    ) {
      return textHeightMm + spacerMm;
    }

    const captionExtraMm = item.image_caption || item.secondary_image_caption ? 4.5 : 0;
    const imgHeightMm = Math.ceil(px / 3.78) + 4 + captionExtraMm;

    if (effectiveLayout === 'below_specs') {
      return textHeightMm + imgHeightMm + spacerMm;
    }
    return Math.max(textHeightMm, imgHeightMm + 3.5) + spacerMm;
  };

  const estimateSubRowHeightMm = (sub: {
    item_name?: string;
    description?: string;
    brand_make?: string;
    model_part_no?: string;
    country_of_origin?: string;
    attributes?: Array<{ key: string; value: string }>;
    specifications?: Record<string, any>;
    show_attributes?: boolean;
    show_image?: boolean;
    technical_highlight?: string;
    remark?: string;
    row_note?: string;
    row_spacer_after_mm?: number;
    image_url?: string;
    image_caption?: string;
  }): number => {
    const subHasImg = bomSubImgMode !== 'off' && sub.show_image !== false && Boolean(sub.image_url);
    const subHasInlineImg = subHasImg && !showDedicatedImageCol;
    const subCharsPerLine = Math.max(
      28,
      Math.floor((subHasInlineImg ? 44 : 62) / fontScaleMultiplier)
    );
    const subPillCharsBudget = Math.max(
      12,
      Math.floor((subHasInlineImg ? 18 : 24) / fontScaleMultiplier)
    );

    const resolvedSubAttrs: Array<{ key: string; value: string }> = [];
    const subSeenKeys = new Set<string>();
    if (Array.isArray(sub.attributes)) {
      sub.attributes.forEach((a) => {
        const k = String(a?.key || '').trim();
        const v = String(a?.value || '').replace(/^[•▪▸\-*]\s*/, '').trim();
        if (k && v && !subSeenKeys.has(k.toLowerCase())) {
          subSeenKeys.add(k.toLowerCase());
          resolvedSubAttrs.push({ key: k, value: v });
        }
      });
    }
    if (sub.specifications && typeof sub.specifications === 'object') {
      Object.entries(sub.specifications).forEach(([kRaw, vRaw]) => {
        const k = String(kRaw || '').trim();
        const v = String(vRaw || '').replace(/^[•▪▸\-*]\s*/, '').trim();
        if (k && v && !subSeenKeys.has(k.toLowerCase())) {
          subSeenKeys.add(k.toLowerCase());
          resolvedSubAttrs.push({ key: k, value: v });
        }
      });
    }
    const subDescLines: string[] = [];
    if (sub.description && sub.description.trim()) {
      sub.description.split(/\r?\n/).forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        if (/^specs?\s*:/i.test(trimmed)) {
          const body = trimmed.replace(/^specs?\s*:\s*/i, '');
          body.split(/\s*[|;•]\s*/).forEach((seg) => {
            const kv = seg.match(/^([^:=]+)[:=]\s*(.+)$/);
            if (kv) {
              const k = kv[1].trim();
              const v = kv[2].replace(/^[•▪▸\-*]\s*/, '').trim();
              if (k && v && !subSeenKeys.has(k.toLowerCase())) {
                subSeenKeys.add(k.toLowerCase());
                resolvedSubAttrs.push({ key: k, value: v });
              }
            }
          });
          return;
        }
        subDescLines.push(trimmed);
      });
    }

    const nameLines = Math.max(1, countWrappedLines(sub.item_name || '', subCharsPerLine));
    const descClean = subDescLines.join('\n').trim();
    const descLines =
      descClean && descClean.toLowerCase() !== String(sub.item_name || '').trim().toLowerCase()
        ? countWrappedLines(descClean, subCharsPerLine)
        : 0;
    const subMetaText = [
      sub.brand_make ? `Brand: ${sub.brand_make}` : '',
      sub.model_part_no ? `Model: ${sub.model_part_no}` : '',
      sub.country_of_origin ? `Origin: ${sub.country_of_origin}` : ''
    ]
      .filter(Boolean)
      .join(' · ');
    const metaLines = subMetaText ? countWrappedLines(subMetaText, subCharsPerLine) : 0;
    const metaMm = metaLines * 3.5;

    let subAttrMm = 0;
    if (showSubAttrsGlobal && sub.show_attributes !== false && resolvedSubAttrs.length > 0) {
      subAttrMm += 2.8;
      for (let i = 0; i < resolvedSubAttrs.length; i += 2) {
        const c1 = resolvedSubAttrs[i];
        const c2 = resolvedSubAttrs[i + 1];
        const l1 = Math.max(1, Math.ceil((c1.key.length + 2 + c1.value.length) / subPillCharsBudget));
        const l2 = c2
          ? Math.max(1, Math.ceil((c2.key.length + 2 + c2.value.length) / subPillCharsBudget))
          : 1;
        const rowLines = Math.max(l1, l2);
        subAttrMm += (3.9 + Math.max(0, rowLines - 1) * 3.3) * fontScaleMultiplier;
      }
    }

    const highlightLines = sub.technical_highlight
      ? countWrappedLines(sub.technical_highlight, subCharsPerLine)
      : 0;
    const remarkLines = sub.remark && sub.remark.trim()
      ? countWrappedLines(`Remark : ${sub.remark.trim()}`, subCharsPerLine)
      : 0;
    const noteLines = countWrappedLines(sub.row_note || '', subCharsPerLine);
    const noteMm = noteLines > 0 ? Math.max(3.6, noteLines * 3.5) : 0;
    const captionMm = subHasImg && sub.image_caption ? 3.2 : 0;
    const spacerMm = Number(sub.row_spacer_after_mm || 0);

    const baseSubMm =
      (7.8 +
        Math.max(0, nameLines - 1) * 3.6 +
        descLines * 3.5 +
        metaMm +
        highlightLines * 3.5 +
        remarkLines * 3.5 +
        noteMm +
        captionMm) *
        fontScaleMultiplier +
      subAttrMm +
      densityExtraPadMm * 0.6;

    const minImgHeightMm =
      bomSubImgMode === 'match_parent' || String(bomSubImgMode) === 'medium' ? 16.5 : 12.5;
    return (subHasImg ? Math.max(baseSubMm, minImgHeightMm) : baseSubMm) + spacerMm;
  };

  // Pre-pass: assign stable parentItemNumber, globalOptionItemNumber, and sub_component IDs
  const optionCounters: Record<string, number> = {};
  const annotatedItems: QuotationLineItem[] = lineItems.map((item, idx) => {
    const optRaw = String(item.option || item.option_group || '').trim();
    const optKey = isNamedOptionGroup(optRaw) ? optRaw.toLowerCase() : 'baseline';
    optionCounters[optKey] = (optionCounters[optKey] || 0) + 1;
    const subs = Array.isArray(item.sub_components)
      ? item.sub_components.map((sub, sIdx) => ({
          ...sub,
          id: sub.id || `${item.id || `item_${idx}`}_sub_${sIdx}`
        }))
      : undefined;
    return {
      ...item,
      parentItemNumber: idx + 1,
      globalOptionItemNumber: optionCounters[optKey],
      sourceLineIndex:
        typeof (item as any).sourceLineIndex === 'number'
          ? (item as any).sourceLineIndex
          : idx,
      ...(subs !== undefined ? { sub_components: subs } : {})
    };
  });

  const resolvedOptionDisplayMode =
    quoteObj?.option_display_mode ||
    (quoteObj as any)?.presentation_preset?.option_display_mode ||
    'all_separate_tables';
  const multiPartSectionsSummary = computeSectionSubtotals(
    annotatedItems,
    resolvedOptionDisplayMode
  );
  const distinctOptionKeys = new Set(
    annotatedItems.map((it) => {
      const optRaw = String(it.option || it.option_group || '').trim();
      return isNamedOptionGroup(optRaw) ? optRaw.toLowerCase() : 'baseline';
    })
  );
  const shouldSplitByOptionTables =
    resolvedOptionDisplayMode === 'all_separate_tables' && distinctOptionKeys.size > 1;
  const lastItemByOptionGroup = new Map<string, QuotationLineItem>();

  const chunks: QuotationTableChunk[] = [];
  let currentItems: QuotationLineItem[] = [];
  let currentStartIndex = 0;
  let splitFromItemNumber: number | undefined = undefined;
  let runningHeightMm = 0;

  const flushChunk = (nextSplitFromItemNumber: number, nextStartIndex: number) => {
    if (currentItems.length === 0) return;
    chunks.push({
      items: currentItems,
      startIndex: currentStartIndex,
      isContinuation: chunks.length > 0,
      splitFromItemNumber,
      estimatedHeightMm: runningHeightMm
    });
    currentItems = [];
    currentStartIndex = nextStartIndex;
    splitFromItemNumber = nextSplitFromItemNumber;
    runningHeightMm = 0;
  };

  annotatedItems.forEach((item, idx) => {
    const isLastTopItem = idx === annotatedItems.length - 1;
    const subs = Array.isArray(item.sub_components) ? item.sub_components : [];
    const parentNum = item.parentItemNumber || idx + 1;

    const optRaw = String(item.option || item.option_group || '').trim();
    const sectionGroupKey = shouldSplitByOptionTables
      ? isNamedOptionGroup(optRaw)
        ? optRaw.toLowerCase()
        : 'baseline'
      : 'all';
    const previousItemForSection = lastItemByOptionGroup.get(sectionGroupKey) || null;
    const sectionHeaderInfo = resolveSectionHeaderForItem(
      item,
      previousItemForSection,
      multiPartSectionsSummary
    );
    const sectionHeaderH = estimateSectionHeaderHeightMm(
      sectionHeaderInfo,
      fontScaleMultiplier
    );
    lastItemByOptionGroup.set(sectionGroupKey, item);

    if (subs.length === 0) {
      const itemH = estimateParentRowHeightMm(item);
      const rawBudgetMm = chunks.length === 0 ? SHEET_1_BUDGET_MM : CONTINUATION_SHEET_BUDGET_MM;
      const footerReserveMm = !isLastTopItem && hasAnyBomSetInTable ? TABLE_CONT_FOOTER_ROW_MM : 0;
      const budgetMm = rawBudgetMm - footerReserveMm;
      // Account for PART N section divider height and push header + first item together to prevent orphans
      if (
        autoPaginate &&
        currentItems.length > 0 &&
        runningHeightMm + sectionHeaderH + itemH > budgetMm
      ) {
        flushChunk(Math.max(1, parentNum - 1), idx);
      }

      currentItems.push({
        ...item,
        isCompositeContinuation: false,
        hasMoreSubComponentsAfter: false,
        subComponentStartIndex: 0
      });
      runningHeightMm += sectionHeaderH + itemH;

      if (item.page_break_after === true && !isLastTopItem) {
        flushChunk(parentNum, idx + 1);
      }
      return;
    }

    // Composite BOM Set with sub_components
    const parentH = estimateParentRowHeightMm(item);
    const subHeights = subs.map((s) => estimateSubRowHeightMm(s));
    const firstSubH = subHeights[0] || 0;
    const totalSetH = sectionHeaderH + parentH + subHeights.reduce((a, b) => a + b, 0);
    const initialBudgetMm = chunks.length === 0 ? SHEET_1_BUDGET_MM : CONTINUATION_SHEET_BUDGET_MM;
    const initialMidSetReserveMm =
      runningHeightMm + totalSetH > initialBudgetMm
        ? MID_SET_CONT_NOTICE_ROW_MM + TABLE_CONT_FOOTER_ROW_MM
        : !isLastTopItem
        ? TABLE_CONT_FOOTER_ROW_MM
        : 0;

    // Orphan-free Set & Section header guard: keep PART N header, parent Set header, and first sub-row (1.1) together
    if (
      autoPaginate &&
      currentItems.length > 0 &&
      runningHeightMm + sectionHeaderH + parentH + firstSubH + initialMidSetReserveMm > initialBudgetMm
    ) {
      flushChunk(Math.max(1, parentNum - 1), idx);
    }

    let currentSliceSubs: typeof subs = [];
    let sliceStartSubIdx = 0;
    let isContinuationSlice = false;

    for (let sIdx = 0; sIdx < subs.length; sIdx++) {
      const sub = subs[sIdx];
      const subH = subHeights[sIdx];
      const activeBudgetMm = chunks.length === 0 ? SHEET_1_BUDGET_MM : CONTINUATION_SHEET_BUDGET_MM;
      const remainingSubsHeightFromHere =
        (currentSliceSubs.length === 0 && !isContinuationSlice ? sectionHeaderH + parentH : 0) +
        subHeights.slice(sIdx).reduce((a, b) => a + b, 0);
      const setCanFinishOnThisSheet =
        runningHeightMm + remainingSubsHeightFromHere <=
        activeBudgetMm - (!isLastTopItem ? TABLE_CONT_FOOTER_ROW_MM : TABLE_CONT_FOOTER_ROW_MM * 0.5);
      const activeContinuationReserveMm = setCanFinishOnThisSheet
        ? !isLastTopItem
          ? TABLE_CONT_FOOTER_ROW_MM
          : TABLE_CONT_FOOTER_ROW_MM * 0.5
        : MID_SET_CONT_NOTICE_ROW_MM + TABLE_CONT_FOOTER_ROW_MM;

      // Auto-paginate mid-Set split if adding this sub-row exceeds the active sheet budget minus continuation rows
      if (
        autoPaginate &&
        currentSliceSubs.length > 0 &&
        runningHeightMm + subH + activeContinuationReserveMm > activeBudgetMm
      ) {
        currentItems.push({
          ...item,
          sub_components: currentSliceSubs,
          subComponentStartIndex: sliceStartSubIdx,
          isCompositeContinuation: isContinuationSlice,
          hasMoreSubComponentsAfter: true,
          page_break_after: false,
          row_spacer_after_mm: 0
        });
        flushChunk(parentNum, idx);
        currentSliceSubs = [];
        sliceStartSubIdx = sIdx;
        isContinuationSlice = true;
        runningHeightMm = 10.5; // Continuation Set header row height
      }

      if (currentSliceSubs.length === 0 && !isContinuationSlice) {
        runningHeightMm += sectionHeaderH + parentH;
      }
      currentSliceSubs.push(sub);
      runningHeightMm += subH;

      // Explicit manual page break after this sub-component (for any sub-component before the last one)
      if (sub.page_break_after === true && sIdx < subs.length - 1) {
        currentItems.push({
          ...item,
          sub_components: currentSliceSubs,
          subComponentStartIndex: sliceStartSubIdx,
          isCompositeContinuation: isContinuationSlice,
          hasMoreSubComponentsAfter: true,
          page_break_after: false,
          row_spacer_after_mm: 0
        });
        flushChunk(parentNum, idx);
        currentSliceSubs = [];
        sliceStartSubIdx = sIdx + 1;
        isContinuationSlice = true;
        runningHeightMm = 10.5;
      }
    }

    if (currentSliceSubs.length > 0) {
      const lastSubBreak = Boolean(subs[subs.length - 1]?.page_break_after);
      const effectiveBreakAfterSet = Boolean(item.page_break_after || lastSubBreak);
      currentItems.push({
        ...item,
        sub_components: currentSliceSubs,
        subComponentStartIndex: sliceStartSubIdx,
        isCompositeContinuation: isContinuationSlice,
        hasMoreSubComponentsAfter: false,
        page_break_after: effectiveBreakAfterSet,
        row_spacer_after_mm: item.row_spacer_after_mm
      });
      runningHeightMm += Number(item.row_spacer_after_mm || 0);

      if (effectiveBreakAfterSet && !isLastTopItem) {
        flushChunk(parentNum, idx + 1);
      }
    }
  });

  if (currentItems.length > 0 || chunks.length === 0) {
    chunks.push({
      items: currentItems,
      startIndex: currentStartIndex,
      isContinuation: chunks.length > 0,
      splitFromItemNumber,
      estimatedHeightMm: runningHeightMm
    });
  }

  return chunks;
}

export function partitionBlocksIntoSheets(
  blocks: QuotationBlockConfig[],
  lineItems?: QuotationLineItem[],
  options?: {
    autoPaginate?: boolean;
    columnConfig?: QuotationPresetColumns;
    preTableOverheadMm?: number;
    quotation?: Quotation;
    customPieceCtx?: CustomPieceVisibilityContext;
  }
): QuotationSheetPartition[] {
  const activeBlocks = (blocks || []).filter((b) => {
    if (!b || b.enabled === false || b.is_visible === false) return false;
    const kind = normalizeQuotationBlockKind(b);
    if (kind === 'page_break' || kind === 'spacer') return true;
    return isRenderableContentBlock(b, options?.quotation, options?.customPieceCtx);
  });

  const preTableOverheadMm = options?.preTableOverheadMm ?? 0;
  const autoPaginate = Boolean(options?.autoPaginate);

  const tableChunks = splitLineItemsIntoChunks(
    lineItems || [],
    options,
    undefined,
    preTableOverheadMm
  );

  const rawSheets: Array<{
    sheetNumber: number;
    blocks: QuotationBlockConfig[];
    pageBreakBlock?: QuotationBlockConfig;
    showContinuationHeader: boolean;
    tableChunk?: QuotationTableChunk;
    isTableContinuationSheet?: boolean;
  }> = [
    {
      sheetNumber: 1,
      blocks: [],
      showContinuationHeader: false,
      tableChunk: tableChunks[0],
      isTableContinuationSheet: false
    }
  ];

  // Each subsequent table chunk spawns a fresh continuation sheet
  for (let i = 1; i < tableChunks.length; i++) {
    rawSheets.push({
      sheetNumber: rawSheets.length + 1,
      blocks: [],
      showContinuationHeader: true,
      tableChunk: tableChunks[i],
      isTableContinuationSheet: true
    });
  }

  // If the last line item (or its final sub-component) has page_break_after === true, split the closing blocks onto a new continuation sheet after the table ONLY when there is at least one renderable post-table content block
  const lastTopItem =
    Array.isArray(lineItems) && lineItems.length > 0
      ? lineItems[lineItems.length - 1]
      : undefined;
  const lastSubOfLastItem =
    lastTopItem && Array.isArray(lastTopItem.sub_components) && lastTopItem.sub_components.length > 0
      ? lastTopItem.sub_components[lastTopItem.sub_components.length - 1]
      : undefined;
  const hasBreakAfterLastLineItem = Boolean(
    lastTopItem && (lastTopItem.page_break_after === true || lastSubOfLastItem?.page_break_after === true)
  );
  const hasRenderablePostTableBlocks = activeBlocks.some((b) =>
    isRenderableContentBlock(b, options?.quotation, options?.customPieceCtx)
  );

  if (hasBreakAfterLastLineItem && hasRenderablePostTableBlocks) {
    rawSheets.push({
      sheetNumber: rawSheets.length + 1,
      blocks: [],
      showContinuationHeader: true,
      tableChunk: {
        items: [],
        startIndex: lineItems!.length,
        isContinuation: true,
        splitFromItemNumber: lineItems!.length,
        estimatedHeightMm: 0
      },
      isTableContinuationSheet: true
    });
  }

  // Group post-table activeBlocks into atomic visual rows so side-by-side left+right blocks
  // (e.g. Commercial Terms + Financial Totals, or Bank Details + Signatures & Stamp)
  // stay together when auto-paginating onto a continuation sheet.
  type BlockVisualRow =
    | { kind: 'page_break'; block: QuotationBlockConfig }
    | { kind: 'content_row'; blocks: QuotationBlockConfig[]; heightMm: number; isSpacerOnly: boolean };

  const visualRows: BlockVisualRow[] = [];
  let idx = 0;
  while (idx < activeBlocks.length) {
    const b = activeBlocks[idx];
    const bType = normalizeQuotationBlockKind(b);

    if (bType === 'page_break') {
      visualRows.push({ kind: 'page_break', block: b });
      idx++;
      continue;
    }

    const placement = b.placement || 'full';
    const nextB = idx + 1 < activeBlocks.length ? activeBlocks[idx + 1] : undefined;
    const nextType = nextB ? normalizeQuotationBlockKind(nextB) : undefined;
    const nextPlacement = nextB ? nextB.placement || 'full' : undefined;

    // Pair consecutive half-width blocks (left + right or right + left) as an atomic 2-column row
    if (
      bType !== 'spacer' &&
      (placement === 'left' || placement === 'right') &&
      nextB &&
      nextType !== 'page_break' &&
      nextType !== 'spacer' &&
      (nextPlacement === 'left' || nextPlacement === 'right') &&
      nextPlacement !== placement
    ) {
      const h1 = estimateBlockHeightMm(b, options?.quotation);
      const h2 = estimateBlockHeightMm(nextB, options?.quotation);
      visualRows.push({
        kind: 'content_row',
        blocks: [b, nextB],
        heightMm: Math.max(h1, h2) + 4,
        isSpacerOnly: false
      });
      idx += 2;
      continue;
    }

    visualRows.push({
      kind: 'content_row',
      blocks: [b],
      heightMm: estimateBlockHeightMm(b, options?.quotation) + (bType === 'spacer' ? 0 : 3),
      isSpacerOnly: bType === 'spacer'
    });
    idx++;
  }

  // Track vertical space consumed on the active sheet so post-table closing blocks
  // automatically flow onto a continuation sheet when autoPaginate is enabled.
  const sheet1TotalBudgetMm = Math.max(85, 195 - Math.max(0, preTableOverheadMm));
  const continuationTotalBudgetMm = 235;

  const activeLastSheet = rawSheets[rawSheets.length - 1];
  const lastChunkItemsCount = activeLastSheet.tableChunk?.items?.length || 0;
  let currentSheetUsedMm =
    lastChunkItemsCount > 0
      ? (activeLastSheet.tableChunk?.estimatedHeightMm || 0) + 12
      : 0;

  const hasSubsequentRenderableContent = (fromRowIdx: number): boolean => {
    for (let j = fromRowIdx + 1; j < visualRows.length; j++) {
      const candidate = visualRows[j];
      if (
        candidate.kind === 'content_row' &&
        candidate.blocks.some((rb) =>
          isRenderableContentBlock(rb, options?.quotation, options?.customPieceCtx)
        )
      ) {
        return true;
      }
    }
    return false;
  };

  visualRows.forEach((row, rowIdx) => {
    if (row.kind === 'page_break') {
      // Do NOT emit a new page if this page_break is followed only by hidden/disabled/empty sections or spacers
      if (!hasSubsequentRenderableContent(rowIdx)) {
        return;
      }
      const b = row.block;
      const currentSheet = rawSheets[rawSheets.length - 1];
      const isCurrentSheetEmptyContinuation =
        rawSheets.length > 1 &&
        !currentSheet.blocks.some((rb) =>
          isRenderableContentBlock(rb, options?.quotation, options?.customPieceCtx)
        ) &&
        (!currentSheet.tableChunk || currentSheet.tableChunk.items.length === 0) &&
        !currentSheet.pageBreakBlock;

      if (isCurrentSheetEmptyContinuation) {
        currentSheet.pageBreakBlock = b;
        currentSheet.showContinuationHeader = b.show_continuation_header !== false;
        currentSheet.isTableContinuationSheet = false;
      } else {
        rawSheets.push({
          sheetNumber: rawSheets.length + 1,
          blocks: [],
          pageBreakBlock: b,
          showContinuationHeader: b.show_continuation_header !== false,
          isTableContinuationSheet: false
        });
      }
      currentSheetUsedMm = 0;
      return;
    }

    const currentSheet = rawSheets[rawSheets.length - 1];
    const hasContentOnCurrentSheet =
      currentSheet.blocks.some((rb) =>
        isRenderableContentBlock(rb, options?.quotation, options?.customPieceCtx)
      ) ||
      Boolean(currentSheet.tableChunk && currentSheet.tableChunk.items.length > 0);
    const activeSheetBudgetMm =
      rawSheets.length === 1 ? sheet1TotalBudgetMm : continuationTotalBudgetMm;

    // Never allow a spacer row to overflow onto a new sheet
    if (
      autoPaginate &&
      !row.isSpacerOnly &&
      hasContentOnCurrentSheet &&
      currentSheetUsedMm + row.heightMm > activeSheetBudgetMm
    ) {
      rawSheets.push({
        sheetNumber: rawSheets.length + 1,
        blocks: [...row.blocks],
        showContinuationHeader: true,
        isTableContinuationSheet: false
      });
      currentSheetUsedMm = row.heightMm;
    } else {
      currentSheet.blocks.push(...row.blocks);
      if (!row.isSpacerOnly || hasSubsequentRenderableContent(rowIdx)) {
        currentSheetUsedMm += row.heightMm;
      }
    }
  });

  // Final defensive filter: any body sheet (idx > 0) that has zero visible renderable content blocks
  // and zero table items must be automatically pruned instead of rendering an empty header+footer ghost page.
  const sanitizedSheets = rawSheets.filter((sheet, idx) => {
    if (idx === 0) return true;
    const hasRenderableBlocks = sheet.blocks.some((b) =>
      isRenderableContentBlock(b, options?.quotation, options?.customPieceCtx)
    );
    const hasTableItems = Boolean(sheet.tableChunk && sheet.tableChunk.items.length > 0);
    return hasRenderableBlocks || hasTableItems;
  });

  const totalSheets = sanitizedSheets.length;
  return sanitizedSheets.map((s, idx) => {
    const sheetNumber = idx + 1;
    const isLast = idx === totalSheets - 1;
    return {
      ...s,
      sheetNumber,
      bodyPageNumber: sheetNumber,
      displayPageNumber: sheetNumber,
      excludedFromPageCount: false,
      excludeFromPageCount: false,
      totalSheets,
      pageLabel: `Page ${sheetNumber} of ${totalSheets}`,
      isLastDocumentSheet: isLast
    };
  });
}

export interface QuotationCoverSheetDescriptor {
  coverNumber: number;
  sheetNumber?: number;
  displayPageNumber: number | null;
  totalDocumentPages: number;
  attachment: Attachment;
  fullBleed: boolean;
  excludedFromPageCount: boolean;
  excludeFromPageCount: boolean;
  pageLabel: string;
  isLastDocumentSheet: boolean;
}

export interface QuotationAnnexSheetDescriptor {
  annexNumber: number;
  sheetNumber: number;
  displayPageNumber: number | null;
  excludedFromPageCount: boolean;
  excludeFromPageCount: boolean;
  totalDocumentPages: number;
  headerTitle: string;
  pageLabel: string;
  attachment: Attachment;
  fullBleed?: boolean;
  isLastDocumentSheet: boolean;
}

export interface UnifiedSheetPageNumberEntry {
  sheetKey: string;
  kind: 'cover' | 'body' | 'annex';
  kindIndex: number;
  physicalSheetNumber: number;
  excludedFromPageCount: boolean;
  displayPageNumber: number | null;
}

export interface QuotationSubmittalIndexEntry {
  indexNumber: number;
  id: string;
  name: string;
  url: string;
  renderAsAnnexPage: boolean;
  pagePlacement?: 'cover_before' | 'annex_after' | 'index_only';
  annexPageNumber?: number;
  badgeLabel: string;
}

export interface TopCardGridPosition {
  gridRowStart: number;
  gridColumnStart: number;
  gridColumnEnd: number;
  placementClass: string;
}

export interface ResolvedTopCardsLayout {
  recipientStyle: 'framed' | 'minimal';
  recipientPlacement: 'left' | 'full' | 'right';
  recipientWidth: '50' | '100';
  recipientRadius: 'rounded' | 'sharp';
  recipientColSpanClass: 'col-span-6 print:col-span-6' | 'col-span-12 print:col-span-12';
  recipientGridPosition: TopCardGridPosition;
  recipientCardClassName: string;
  offerStyle: 'framed' | 'minimal';
  offerPlacement: 'left' | 'full' | 'right';
  offerWidth: '50' | '100';
  offerRadius: 'rounded' | 'sharp';
  offerColSpanClass: 'col-span-6 print:col-span-6' | 'col-span-12 print:col-span-12';
  offerGridPosition: TopCardGridPosition;
  offerCardClassName: string;
  cardsOrder: 'recipient_first' | 'offer_first';
}

export function resolveTopCardsLayout(
  recipientConfig?: QuotationRecipientConfig,
  globalBlockStyle: 'framed' | 'minimal' = 'framed',
  globalCardRadius: 'rounded' | 'sharp' = 'rounded',
  cardsOrder: 'recipient_first' | 'offer_first' = 'recipient_first'
): ResolvedTopCardsLayout {
  const cfg = recipientConfig || {};
  const resolvedOrder: 'recipient_first' | 'offer_first' =
    cfg.cardsOrder || cardsOrder || 'recipient_first';

  const recipientStyle: 'framed' | 'minimal' =
    cfg.recipientCardStyle || cfg.style || globalBlockStyle || 'framed';
  const offerStyle: 'framed' | 'minimal' =
    cfg.offerCardStyle || cfg.style || globalBlockStyle || 'framed';

  const defaultRecipientPlacement: 'left' | 'right' =
    resolvedOrder === 'offer_first' ? 'right' : 'left';
  const defaultOfferPlacement: 'left' | 'right' =
    resolvedOrder === 'offer_first' ? 'left' : 'right';

  const recipientPlacement: 'left' | 'full' | 'right' =
    cfg.recipientPlacement ||
    (cfg.recipientCardWidth === '100' || cfg.layout === 'stacked'
      ? 'full'
      : defaultRecipientPlacement);

  const offerPlacement: 'left' | 'full' | 'right' =
    cfg.offerPlacement ||
    (cfg.offerCardWidth === '100' || cfg.layout === 'stacked'
      ? 'full'
      : defaultOfferPlacement);

  const recipientWidth: '50' | '100' = recipientPlacement === 'full' ? '100' : '50';
  const offerWidth: '50' | '100' = offerPlacement === 'full' ? '100' : '50';

  const recipientRadius: 'rounded' | 'sharp' =
    cfg.recipientCardRadius || cfg.globalCardRadius || globalCardRadius || 'rounded';
  const offerRadius: 'rounded' | 'sharp' =
    cfg.offerCardRadius || cfg.globalCardRadius || globalCardRadius || 'rounded';

  // Compute 2-column row-pairing positions matching renderBlocksGrid
  const orderedCards =
    resolvedOrder === 'offer_first'
      ? [
          { key: 'offer' as const, placement: offerPlacement },
          { key: 'recipient' as const, placement: recipientPlacement }
        ]
      : [
          { key: 'recipient' as const, placement: recipientPlacement },
          { key: 'offer' as const, placement: offerPlacement }
        ];

  let currentRow = 1;
  let rowHasLeft = false;
  let rowHasRight = false;
  const gridMap: Record<'recipient' | 'offer', TopCardGridPosition> = {
    recipient: {
      gridRowStart: 1,
      gridColumnStart: 1,
      gridColumnEnd: 2,
      placementClass: 'col-span-1 col-start-1'
    },
    offer: {
      gridRowStart: 1,
      gridColumnStart: 2,
      gridColumnEnd: 3,
      placementClass: 'col-span-1 col-start-2'
    }
  };

  orderedCards.forEach(({ key, placement }) => {
    if (placement === 'full') {
      if (rowHasLeft || rowHasRight) {
        currentRow++;
        rowHasLeft = false;
        rowHasRight = false;
      }
      const rowStart = currentRow;
      currentRow++;
      gridMap[key] = {
        gridRowStart: rowStart,
        gridColumnStart: 1,
        gridColumnEnd: 3,
        placementClass: 'col-span-2 col-start-1 w-full'
      };
    } else if (placement === 'left') {
      if (rowHasLeft) {
        currentRow++;
        rowHasLeft = false;
        rowHasRight = false;
      }
      const rowStart = currentRow;
      rowHasLeft = true;
      if (rowHasLeft && rowHasRight) {
        currentRow++;
        rowHasLeft = false;
        rowHasRight = false;
      }
      gridMap[key] = {
        gridRowStart: rowStart,
        gridColumnStart: 1,
        gridColumnEnd: 2,
        placementClass: 'col-span-1 col-start-1'
      };
    } else {
      if (rowHasRight) {
        currentRow++;
        rowHasLeft = false;
        rowHasRight = false;
      }
      const rowStart = currentRow;
      rowHasRight = true;
      if (rowHasLeft && rowHasRight) {
        currentRow++;
        rowHasLeft = false;
        rowHasRight = false;
      }
      gridMap[key] = {
        gridRowStart: rowStart,
        gridColumnStart: 2,
        gridColumnEnd: 3,
        placementClass: 'col-span-1 col-start-2'
      };
    }
  });

  const getCardClasses = (
    style: 'framed' | 'minimal',
    radius: 'rounded' | 'sharp',
    placement: 'left' | 'full' | 'right'
  ) => {
    if (style === 'minimal') {
      return 'border-0 rounded-none bg-transparent print:bg-transparent shadow-none pt-1 pb-1 px-0.5 h-full flex flex-col justify-start break-inside-avoid page-break-inside-avoid';
    }
    const radiusClass = radius === 'sharp' ? 'rounded-none' : 'rounded-lg';
    const padClass = placement === 'full' ? 'py-2 px-3' : 'p-3';
    return `border border-slate-200 bg-slate-50/50 print:bg-transparent print:border-slate-300 ${radiusClass} ${padClass} h-full flex flex-col justify-start break-inside-avoid page-break-inside-avoid`;
  };

  return {
    recipientStyle,
    recipientPlacement,
    recipientWidth,
    recipientRadius,
    recipientColSpanClass:
      recipientWidth === '100' ? 'col-span-12 print:col-span-12' : 'col-span-6 print:col-span-6',
    recipientGridPosition: gridMap.recipient,
    recipientCardClassName: getCardClasses(recipientStyle, recipientRadius, recipientPlacement),
    offerStyle,
    offerPlacement,
    offerWidth,
    offerRadius,
    offerColSpanClass:
      offerWidth === '100' ? 'col-span-12 print:col-span-12' : 'col-span-6 print:col-span-6',
    offerGridPosition: gridMap.offer,
    offerCardClassName: getCardClasses(offerStyle, offerRadius, offerPlacement),
    cardsOrder: resolvedOrder
  };
}

export function isSheetOverflowingA4(
  scrollHeightPx: number,
  clientWidthPx: number,
  tolerancePx: number = 6
): boolean {
  const a4HeightPx = clientWidthPx > 0 ? Math.ceil(clientWidthPx * (297 / 210)) : 1123;
  return scrollHeightPx > a4HeightPx + tolerancePx;
}

export function extractLineItemAttributesAndCleanDescription(item: QuotationLineItem): {
  cleanDescription: string;
  extractedSpecsAttrs: Array<{ key: string; value: string }>;
} {
  const rawDesc = item.description || '';
  const extractedSpecsAttrs: Array<{ key: string; value: string }> = [];
  const cleanLines: string[] = [];

  const canonicalizeSpecKey = (rawKey: string): string => {
    const norm = rawKey.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (norm === 'brand' || norm === 'make' || norm === 'brand make' || norm === 'make brand' || norm === 'manufacturer') {
      return 'brand';
    }
    if (norm === 'model' || norm === 'model no' || norm === 'part no' || norm === 'part number' || norm === 'model part no') {
      return 'model';
    }
    if (norm === 'origin' || norm === 'country' || norm === 'country of origin') {
      return 'origin';
    }
    if (
      norm === 'delivery' ||
      norm === 'availability' ||
      norm === 'delivery availability' ||
      norm === 'lead time' ||
      norm === 'lead time delivery' ||
      norm === 'delivery lead time' ||
      norm === 'delivery time' ||
      norm === 'delivery period'
    ) {
      return 'delivery';
    }
    return norm;
  };

  // Build set of canonical attribute keys already present on the item's structured fields/attributes
  const existingCanonicalKeys = new Set<string>();
  if (item.brand_make && item.brand_make.trim() && item.brand_make !== '—') existingCanonicalKeys.add('brand');
  if (item.model_part_no && item.model_part_no.trim() && item.model_part_no !== '—') existingCanonicalKeys.add('model');
  if (item.country_of_origin && item.country_of_origin.trim() && item.country_of_origin !== '—') existingCanonicalKeys.add('origin');
  if (item.availability && item.availability.trim()) existingCanonicalKeys.add('delivery');

  if (Array.isArray(item.attributes)) {
    item.attributes.forEach((a) => {
      const k = String(a?.key || (a as any)?.name || '').trim();
      if (k && a?.value) {
        existingCanonicalKeys.add(canonicalizeSpecKey(k));
      }
    });
  } else if ((item as any).attributes && typeof (item as any).attributes === 'object') {
    Object.entries((item as any).attributes).forEach(([k, v]) => {
      if (k && v !== undefined && v !== null && String(v).trim() !== '') {
        existingCanonicalKeys.add(canonicalizeSpecKey(k));
      }
    });
  }

  const itemTitleNorm = (item.item_name || (item as any).title || '').trim().toLowerCase();
  const rawLines = rawDesc.split('\n');
  const hasMultiSectionHeaders = rawLines.some((l) => isTechnicalSectionHeaderLine(l));

  rawLines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (itemTitleNorm && trimmed.replace(/[:\-–—]\s*$/, '').toLowerCase() === itemTitleNorm) {
      return;
    }
    const specsMatch = trimmed.match(/^specs:\s*(.+)$/i);
    if (specsMatch && specsMatch[1]) {
      const segments = specsMatch[1].split(/\s*[•|]\s*/);
      segments.forEach((seg) => {
        const colonIdx = seg.indexOf(':');
        if (colonIdx > 0) {
          const k = seg.slice(0, colonIdx).trim();
          const v = seg.slice(colonIdx + 1).trim();
          if (k && v) {
            extractedSpecsAttrs.push({ key: k, value: v });
          }
        }
      });
      return;
    }

    // Check if this line is a standalone "Key: Value" line that duplicates an existing structured attribute.
    const colonIdx = trimmed.indexOf(':');
    if (
      colonIdx > 0 &&
      colonIdx <= 38 &&
      !/^https?:/i.test(trimmed) &&
      !/^note:/i.test(trimmed) &&
      !isTechnicalSectionHeaderLine(trimmed)
    ) {
      const candidateKey = trimmed.replace(/^[•\-*]\s*/, '').slice(0, colonIdx).trim();
      const candidateVal = trimmed.slice(colonIdx + 1).trim();
      if (candidateKey && candidateVal) {
        const cKey = canonicalizeSpecKey(candidateKey);
        if (existingCanonicalKeys.has(cKey)) {
          return;
        }
        if (!hasMultiSectionHeaders) {
          extractedSpecsAttrs.push({ key: candidateKey, value: candidateVal });
          return;
        }
      }
    }

    cleanLines.push(line);
  });

  return {
    cleanDescription: cleanLines.join('\n').trim(),
    extractedSpecsAttrs
  };
}

export function isGenericAnnexFilename(name?: string | null): boolean {
  if (!name || !name.trim()) return true;
  const cleaned = name.trim().replace(/\.[^/.]+$/, '');
  return /^(whatsapp\s*(image|video|doc|audio)?|img[-_\s]|dsc[-_\s]|pxl[-_\s]|screenshot|screen\s*shot|photo[-_\s]?|image[-_\s]?\d*|dcim|vid[-_\s])/i.test(
    cleaned
  );
}

export function resolveAnnexHeaderTitle(att: Attachment, annexNumber: number): string {
  const showTitle =
    typeof att.show_title_on_annex === 'boolean'
      ? att.show_title_on_annex
      : !isGenericAnnexFilename(att.name);
  const cleanName = (att.name || '').trim();
  if (!showTitle || !cleanName) {
    return `TECHNICAL ANNEX ${annexNumber}`;
  }
  return `TECHNICAL ANNEX ${annexNumber}: ${cleanName}`;
}

export function resolveDocumentPaginationWithAnnexes(
  blocks: QuotationBlockConfig[],
  lineItems?: QuotationLineItem[],
  flyerAttachments?: Attachment[],
  showSubmittalsIndex: boolean = true,
  options?: {
    autoPaginate?: boolean;
    columnConfig?: QuotationPresetColumns;
    preTableOverheadMm?: number;
    quotation?: Quotation;
    customPieceCtx?: CustomPieceVisibilityContext;
    excludedPageIndices?: number[];
    excludedBodyPageIndices?: number[];
  }
): {
  coverSheetAttachments: Attachment[];
  coverSheets: QuotationCoverSheetDescriptor[];
  mainSheets: QuotationSheetPartition[];
  annexSheetAttachments: Attachment[];
  annexSheets: QuotationAnnexSheetDescriptor[];
  totalDocumentPages: number;
  totalNumberedPages: number;
  pageNumberingMap: UnifiedSheetPageNumberEntry[];
  showSubmittalsIndex: boolean;
  submittalsIndexEntries: QuotationSubmittalIndexEntry[];
} {
  const partitionedMainSheets = partitionBlocksIntoSheets(blocks, lineItems, options);
  const rawFlyers = (flyerAttachments || []).filter((att) => att && Boolean(att.url));
  const seenUrls = new Set<string>(rawFlyers.map((a) => a.url));
  const autoDatasheetAttachments: Attachment[] = [];

  (lineItems || []).forEach((item, idx) => {
    if (
      item &&
      item.include_datasheet_in_quote !== false &&
      item.datasheet_attachment &&
      item.datasheet_attachment.url &&
      !seenUrls.has(item.datasheet_attachment.url)
    ) {
      seenUrls.add(item.datasheet_attachment.url);
      autoDatasheetAttachments.push({
        ...item.datasheet_attachment,
        id: item.datasheet_attachment.id || `line_datasheet_${item.id || idx + 1}`,
        name:
          item.datasheet_attachment.name ||
          `${item.item_name || `Item ${idx + 1}`} - Technical Datasheet`,
        custom_title:
          item.datasheet_attachment.custom_title ||
          `${item.item_name || `Item ${idx + 1}`} — ${
            item.datasheet_attachment.name || 'Technical Datasheet'
          }`,
        page_placement: item.datasheet_attachment.page_placement || 'annex_after',
        render_as_annex_page: item.datasheet_attachment.render_as_annex_page !== false
      });
    }
  });

  const allAttachments = [...rawFlyers, ...autoDatasheetAttachments];

  const coverSheetAttachments = allAttachments.filter(
    (att) => att.page_placement === 'cover_before' && Boolean(att.url)
  );
  const annexSheetAttachments = allAttachments.filter((att) => {
    if (!Boolean(att.url)) return false;
    if (att.page_placement === 'cover_before' || att.page_placement === 'index_only') {
      return false;
    }
    if (att.page_placement === 'annex_after') return true;
    return att.render_as_annex_page !== false;
  });

  const isAttachmentExcludedFromNumbering = (att: Attachment): boolean =>
    Boolean(att.exclude_from_page_count || att.exclude_from_page_numbering);

  const rawExcludedBodyIndices =
    options?.excludedBodyPageIndices ??
    options?.excludedPageIndices ??
    options?.quotation?.excluded_page_indices ??
    options?.quotation?.footer_config?.excluded_page_indices ??
    [];
  const excludedBodyPageSet = new Set<number>(
    Array.isArray(rawExcludedBodyIndices)
      ? rawExcludedBodyIndices.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 1)
      : []
  );

  // Single Source of Truth for Page Numbering across Covers -> Pruned Body Sheets -> Annexes
  const pageNumberingMap: UnifiedSheetPageNumberEntry[] = [];
  let runningDisplayPage = 0;
  let runningPhysicalSheet = 0;

  const coverDisplayPageNums: Array<number | null> = coverSheetAttachments.map((att, cIdx) => {
    runningPhysicalSheet++;
    const excluded = isAttachmentExcludedFromNumbering(att);
    const displayPageNumber = excluded ? null : ++runningDisplayPage;
    pageNumberingMap.push({
      sheetKey: att.id || `cover_${cIdx + 1}`,
      kind: 'cover',
      kindIndex: cIdx + 1,
      physicalSheetNumber: runningPhysicalSheet,
      excludedFromPageCount: excluded,
      displayPageNumber
    });
    return displayPageNumber;
  });

  const bodyDisplayPageNums: Array<number | null> = partitionedMainSheets.map((_sheet, bIdx) => {
    runningPhysicalSheet++;
    const bodyPageNumber = bIdx + 1;
    const excluded = excludedBodyPageSet.has(bodyPageNumber);
    const displayPageNumber = excluded ? null : ++runningDisplayPage;
    pageNumberingMap.push({
      sheetKey: `body_${bodyPageNumber}`,
      kind: 'body',
      kindIndex: bodyPageNumber,
      physicalSheetNumber: runningPhysicalSheet,
      excludedFromPageCount: excluded,
      displayPageNumber
    });
    return displayPageNumber;
  });

  const annexDisplayPageNums: Array<number | null> = annexSheetAttachments.map((att, aIdx) => {
    runningPhysicalSheet++;
    const excluded = isAttachmentExcludedFromNumbering(att);
    const displayPageNumber = excluded ? null : ++runningDisplayPage;
    pageNumberingMap.push({
      sheetKey: att.id || `annex_${aIdx + 1}`,
      kind: 'annex',
      kindIndex: aIdx + 1,
      physicalSheetNumber: runningPhysicalSheet,
      excludedFromPageCount: excluded,
      displayPageNumber
    });
    return displayPageNumber;
  });

  const totalNumberedPages = runningDisplayPage;
  const totalDocumentPages = totalNumberedPages;
  const countedCoverCount = coverDisplayPageNums.filter((n) => n !== null).length;

  const coverSheets: QuotationCoverSheetDescriptor[] = coverSheetAttachments.map(
    (att, coverIdx) => {
      const displayPageNumber = coverDisplayPageNums[coverIdx];
      const excluded = displayPageNumber === null;
      return {
        coverNumber: coverIdx + 1,
        sheetNumber: displayPageNumber ?? undefined,
        displayPageNumber,
        totalDocumentPages,
        attachment: att,
        fullBleed: Boolean(att.full_bleed),
        excludedFromPageCount: excluded,
        excludeFromPageCount: excluded,
        pageLabel:
          excluded || displayPageNumber === null
            ? 'Cover Page'
            : `Page ${displayPageNumber} of ${totalDocumentPages}`,
        isLastDocumentSheet: false
      };
    }
  );

  const mainSheets: QuotationSheetPartition[] = partitionedMainSheets.map((sheet, idx) => {
    const isLastMain = idx === partitionedMainSheets.length - 1;
    const bodyPageNumber = idx + 1;
    const displayPageNumber = bodyDisplayPageNums[idx];
    const excluded = displayPageNumber === null;
    const effectiveSheetNumber = displayPageNumber ?? countedCoverCount + bodyPageNumber;
    return {
      ...sheet,
      bodyPageNumber,
      sheetNumber: effectiveSheetNumber,
      displayPageNumber,
      excludedFromPageCount: excluded,
      excludeFromPageCount: excluded,
      totalSheets: totalDocumentPages,
      pageLabel:
        excluded || displayPageNumber === null
          ? `Page ${bodyPageNumber} (Excluded)`
          : `Page ${displayPageNumber} of ${totalDocumentPages}`,
      isLastDocumentSheet: isLastMain && annexSheetAttachments.length === 0
    };
  });

  const countedBodyCount = bodyDisplayPageNums.filter((n) => n !== null).length;

  const annexSheets: QuotationAnnexSheetDescriptor[] = annexSheetAttachments.map(
    (att, annexIdx) => {
      const annexNumber = annexIdx + 1;
      const displayPageNumber = annexDisplayPageNums[annexIdx];
      const excluded = displayPageNumber === null;
      const fallbackPhysicalNum = countedCoverCount + countedBodyCount + annexNumber;
      const sheetNumber = displayPageNumber ?? fallbackPhysicalNum;
      const isLastAnnex = annexIdx === annexSheetAttachments.length - 1;
      return {
        annexNumber,
        sheetNumber,
        displayPageNumber,
        excludedFromPageCount: excluded,
        excludeFromPageCount: excluded,
        totalDocumentPages,
        headerTitle: resolveAnnexHeaderTitle(att, annexNumber),
        pageLabel:
          excluded || displayPageNumber === null
            ? `Annex ${annexNumber}`
            : `Page ${displayPageNumber} of ${totalDocumentPages}`,
        attachment: att,
        fullBleed: Boolean(att.full_bleed),
        isLastDocumentSheet: isLastAnnex
      };
    }
  );

  let runningAnnexCounter = 0;
  let runningCoverIndexCounter = 0;
  const submittalsIndexEntries: QuotationSubmittalIndexEntry[] = allAttachments.map(
    (att, idx) => {
      const placement: 'cover_before' | 'annex_after' | 'index_only' =
        att.page_placement ||
        (att.render_as_annex_page === false ? 'index_only' : 'annex_after');
      const isAnnex = placement === 'annex_after' && Boolean(att.url);
      const isCover = placement === 'cover_before' && Boolean(att.url);
      let annexPageNumber: number | undefined = undefined;
      let badgeLabel = 'Enclosed Document';

      if (isCover) {
        runningCoverIndexCounter++;
        const coverDesc = coverSheets[runningCoverIndexCounter - 1];
        badgeLabel =
          coverDesc?.excludedFromPageCount || coverDesc?.displayPageNumber === null
            ? 'Cover Page'
            : `Cover (Page ${coverDesc?.displayPageNumber || 1})`;
      } else if (isAnnex) {
        runningAnnexCounter++;
        const annexDesc = annexSheets[runningAnnexCounter - 1];
        if (annexDesc && !annexDesc.excludedFromPageCount && annexDesc.displayPageNumber !== null) {
          annexPageNumber = annexDesc.displayPageNumber;
          badgeLabel = `Annex Page ${annexPageNumber}`;
        } else {
          annexPageNumber = undefined;
          badgeLabel = `Annex ${runningAnnexCounter}`;
        }
      }

      return {
        indexNumber: idx + 1,
        id: att.id || `submittal_${idx + 1}`,
        name: att.name || `Technical Submittal ${idx + 1}`,
        url: att.url,
        renderAsAnnexPage: isAnnex || isCover,
        pagePlacement: placement,
        annexPageNumber,
        badgeLabel
      };
    }
  );

  return {
    coverSheetAttachments,
    coverSheets,
    mainSheets,
    annexSheetAttachments,
    annexSheets,
    totalDocumentPages,
    totalNumberedPages,
    pageNumberingMap,
    showSubmittalsIndex: allAttachments.length > 0 && showSubmittalsIndex !== false,
    submittalsIndexEntries
  };
}

export function resolveTableColumnLayout(
  columnConfig?: QuotationPresetColumns,
  itemsInTable?: QuotationLineItem[]
): {
  showUnitPrice: boolean;
  showUom: boolean;
  showLineTotal: boolean;
  showItemAttributes: boolean;
  showLineItemImages: boolean;
  lineItemImageLayout: 'column' | 'inline' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule';
  lineItemImageColumnPosition: 'before_desc' | 'after_desc';
  lineItemImageSize: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom';
  lineItemImagePx: number;
  showImageColumn: boolean;
  widths: {
    sl: string;
    image: string;
    description: string;
    qty: string;
    uom: string;
    unitPrice: string;
    lineTotal: string;
  };
  activeColumnCount: number;
} {
  const cfg = columnConfig || {};
  const showUnitPrice =
    cfg.showUnitPrice !== undefined ? cfg.showUnitPrice !== false : cfg.unit_price !== false;
  const showUom = cfg.showUom !== false;
  const showLineTotal = cfg.showLineTotal !== false;
  const showItemAttributes = cfg.showItemAttributes !== false;
  const showLineItemImages = Boolean(cfg.showLineItemImages);
  const rawLayout = cfg.lineItemImageLayout || 'inline_left';
  const lineItemImageLayout: 'column' | 'inline' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule' =
    rawLayout;
  const lineItemImageColumnPosition: 'before_desc' | 'after_desc' =
    cfg.lineItemImageColumnPosition === 'after_desc' ? 'after_desc' : 'before_desc';
  const lineItemImageSize: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom' =
    cfg.lineItemImageSize || 'md';

  const lineItemImagePx =
    lineItemImageSize === 'xs'
      ? 32
      : lineItemImageSize === 'sm'
      ? 48
      : lineItemImageSize === 'md'
      ? 72
      : lineItemImageSize === 'lg'
      ? 110
      : lineItemImageSize === 'xl'
      ? 160
      : Math.min(260, Math.max(24, Number(cfg.lineItemImageCustomWidthPx) || 72));

  const autoCollapseEmptyCol = cfg.lineItemImageAutoCollapseColumn !== false;
  const bomSubImgMode = cfg.bomSubComponentImageMode || 'small';

  const anyItemNeedsImageColumn = (() => {
    if (!Array.isArray(itemsInTable) || itemsInTable.length === 0) {
      return showLineItemImages && lineItemImageLayout === 'column';
    }
    return itemsInTable.some((it) => {
      const ovr = it.image_display_override || 'inherit';
      if (ovr === 'hidden') return false;
      const usesCol = ovr === 'column' || (ovr === 'inherit' && showLineItemImages && lineItemImageLayout === 'column');
      if (!usesCol) return false;
      if (!autoCollapseEmptyCol) return true;
      const hasParentImg = Boolean(it.image_url || it.secondary_image_url);
      const hasSubImg =
        bomSubImgMode !== 'off' &&
        Array.isArray(it.sub_components) &&
        it.sub_components.some((s) => s.show_image !== false && Boolean(s.image_url));
      return hasParentImg || hasSubImg;
    });
  })();

  const showImageColumn = anyItemNeedsImageColumn;

  const slWidth = 5;
  // Strictly cap image column width so numeric columns (Qty, UOM, Unit Price, Total) are NEVER crushed
  const imageWidth = showImageColumn
    ? lineItemImagePx >= 130
      ? 15
      : lineItemImagePx >= 95
      ? 13
      : lineItemImagePx >= 64
      ? 10
      : lineItemImagePx <= 36
      ? 7
      : 8
    : 0;
  const qtyWidth = 7;
  const uomWidth = showUom ? 9 : 0;
  const unitPriceWidth = showUnitPrice ? 13 : 0;
  const lineTotalWidth = showLineTotal ? 14 : 0;
  const descriptionWidth = Math.max(
    32,
    100 - (slWidth + imageWidth + qtyWidth + uomWidth + unitPriceWidth + lineTotalWidth)
  );

  const activeColumnCount =
    2 +
    (showImageColumn ? 1 : 0) +
    (showUom ? 1 : 0) +
    1 +
    (showUnitPrice ? 1 : 0) +
    (showLineTotal ? 1 : 0);

  return {
    showUnitPrice,
    showUom,
    showLineTotal,
    showItemAttributes,
    showLineItemImages,
    lineItemImageLayout,
    lineItemImageColumnPosition,
    lineItemImageSize,
    lineItemImagePx,
    showImageColumn,
    widths: {
      sl: `${slWidth}%`,
      image: `${imageWidth}%`,
      description: `${descriptionWidth}%`,
      qty: `${qtyWidth}%`,
      uom: `${uomWidth}%`,
      unitPrice: `${unitPriceWidth}%`,
      lineTotal: `${lineTotalWidth}%`
    },
    activeColumnCount
  };
}

export function resolveSpacerPresentation(block: QuotationBlockConfig): {
  heightStyle: string | undefined;
  className: string;
  badgeLabel: string;
} {
  const isFill = Boolean(block.spacer_fill_remaining);
  const mm = block.spacer_height_mm ?? 20;
  return {
    heightStyle: isFill ? undefined : `${mm}mm`,
    className: isFill ? 'flex-1 w-full min-h-[10mm]' : 'w-full shrink-0',
    badgeLabel: isFill ? '↕ Spacer: Fill' : `↕ Spacer: ${mm}mm`
  };
}

export function toggleBlockVisibilityInList(
  blocks: QuotationBlockConfig[],
  id: QuotationBlockId,
  enabled: boolean
): QuotationBlockConfig[] {
  return blocks.map((b) =>
    b.id === id ? { ...b, enabled, is_visible: enabled } : b
  );
}

export function resolveModularLayoutBlocks(
  rawBlocks: QuotationBlockConfig[] = DEFAULT_QUOTATION_BLOCKS,
  resolvedBlockStyle: 'framed' | 'minimal' = 'framed',
  options?: {
    hasExplicitLayoutBlocks?: boolean;
    showBankRemittance?: boolean;
    showSignatories?: boolean;
    showCustomerAcceptance?: boolean;
  }
): QuotationBlockConfig[] {
  const safeBlocks =
    Array.isArray(rawBlocks) && rawBlocks.length > 0
      ? rawBlocks.filter((b): b is QuotationBlockConfig => Boolean(b && typeof b === 'object'))
      : DEFAULT_QUOTATION_BLOCKS;

  return safeBlocks.map((b) => {
    let enabled = b.enabled !== false && b.is_visible !== false;
    const placement: 'left' | 'right' | 'full' = b.placement || 'full';

    if (b.id === 'remittance' || b.type === 'remittance') {
      if (options?.showBankRemittance === false) {
        enabled = false;
      }
    } else if (
      b.id === 'signatory' ||
      b.id === 'signatories' ||
      b.type === 'signatory' ||
      b.type === 'signatories'
    ) {
      if (options?.showSignatories === false) {
        enabled = false;
      }
    } else if (b.id === 'acceptance' || b.type === 'acceptance') {
      if (options?.showCustomerAcceptance === false) {
        enabled = false;
      }
    }

    return {
      ...b,
      enabled,
      is_visible: enabled,
      placement,
      style: b.style || resolvedBlockStyle,
      fontScale: b.fontScale || 'standard',
      padding: b.padding || 'standard'
    };
  });
}

export function ensureSpecializedDocumentBlocks(
  blocks: QuotationBlockConfig[],
  documentType?: CommercialDocumentType,
  defaultStyle: 'framed' | 'minimal' = 'framed'
): QuotationBlockConfig[] {
  const docType = documentType || 'quotation';
  const result = Array.isArray(blocks) ? [...blocks] : [...DEFAULT_QUOTATION_BLOCKS];
  const hasBlock = (idOrType: string) =>
    result.some((b) => b.id === idOrType || b.type === idOrType);

  if (docType === 'delivery_note') {
    if (!hasBlock('do_dispatch_party')) {
      result.push({
        id: 'do_dispatch_party',
        type: 'do_dispatch_party',
        enabled: true,
        is_visible: true,
        placement: 'left',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('do_receiving_party')) {
      result.push({
        id: 'do_receiving_party',
        type: 'do_receiving_party',
        enabled: true,
        is_visible: true,
        placement: 'right',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
  } else if (
    docType === 'material_return_note' ||
    (docType as string) === 'material_return' ||
    docType === 'debit_note'
  ) {
    if (!hasBlock('vendor_return_claim')) {
      result.push({
        id: 'vendor_return_claim',
        type: 'vendor_return_claim',
        enabled: true,
        is_visible: true,
        placement: 'left',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('vendor_return_ack')) {
      result.push({
        id: 'vendor_return_ack',
        type: 'vendor_return_ack',
        enabled: true,
        is_visible: true,
        placement: 'right',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
  } else if (docType === 'receipt') {
    if (!hasBlock('rec_amount_banner')) {
      result.unshift({
        id: 'rec_amount_banner',
        type: 'rec_amount_banner',
        enabled: true,
        is_visible: true,
        placement: 'full',
        zone: 'pre_table',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('rec_payment_instrument')) {
      result.push({
        id: 'rec_payment_instrument',
        type: 'rec_payment_instrument',
        enabled: true,
        is_visible: true,
        placement: 'left',
        zone: 'pre_table',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('rec_balance_statement')) {
      result.push({
        id: 'rec_balance_statement',
        type: 'rec_balance_statement',
        enabled: true,
        is_visible: true,
        placement: 'right',
        zone: 'pre_table',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
  } else if (docType === 'payment_voucher') {
    if (!hasBlock('pv_disbursed_banner')) {
      result.unshift({
        id: 'pv_disbursed_banner',
        type: 'pv_disbursed_banner',
        enabled: true,
        is_visible: true,
        placement: 'full',
        zone: 'pre_table',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('pv_bill_allocation')) {
      result.push({
        id: 'pv_bill_allocation',
        type: 'pv_bill_allocation',
        enabled: true,
        is_visible: true,
        placement: 'full',
        zone: 'pre_table',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('pv_treasury_details')) {
      result.push({
        id: 'pv_treasury_details',
        type: 'pv_treasury_details',
        enabled: true,
        is_visible: true,
        placement: 'left',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('pv_beneficiary_details')) {
      result.push({
        id: 'pv_beneficiary_details',
        type: 'pv_beneficiary_details',
        enabled: true,
        is_visible: true,
        placement: 'right',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
    if (!hasBlock('pv_approval_matrix')) {
      result.push({
        id: 'pv_approval_matrix',
        type: 'pv_approval_matrix',
        enabled: true,
        is_visible: true,
        placement: 'full',
        style: defaultStyle,
        fontScale: 'standard',
        padding: 'standard'
      });
    }
  }

  return result;
}

export const DEFAULT_HEADER_CONFIG: QuotationHeaderConfig = {
  alignment: 'split',
  headerLayoutMode: 'split_left',
  logoDisplayMode: 'logo_and_name',
  showLogo: true,
  showPhone: true,
  showEmail: true,
  showWebsite: true,
  showTrn: true,
  showCompanyName: true,
  showHeaderIcons: true,
  logoSpacing: 'normal',
  logoHeightPx: 48,
  logoMaxWidthPx: 260,
  repeatHeaderOnSubsequentPages: true,
  showLogoOnContinuationPages: true,
  continuationHeaderMode: 'compact',
  continuationLogoHeightPx: 22,
  showCompanyNameOnContinuation: true,
  showSubjectOnContinuation: true,
  showQuoteRefOnContinuation: true,
  showPageNumberOnContinuation: true,
  showContinuationDivider: true
};

export interface ResolvedHeaderBrandingConfig {
  activeLogoUrl: string;
  logoDisplayMode: 'logo_and_name' | 'logo_only' | 'full_banner' | 'no_logo';
  headerLayoutMode: 'split_left' | 'split_right' | 'centered' | 'banner';
  showLogo: boolean;
  showCompanyName: boolean;
  showHeaderIcons: boolean;
  logoHeightPx: number;
  logoMaxWidthPx: number;
  bannerMaxHeightPx: number;
  logoSpacing: 'none' | 'tight' | 'normal' | 'spacious';
  repeatHeaderOnSubsequentPages: boolean;
  showLogoOnContinuationPages: boolean;
  includeMiniLogoOnContinuation: boolean;
  continuationHeaderMode: 'compact' | 'full_repeat' | 'logo_only' | 'none';
  continuationLogoHeightPx: number;
  showCompanyNameOnContinuation: boolean;
  showSubjectOnContinuation: boolean;
  showQuoteRefOnContinuation: boolean;
  showPageNumberOnContinuation: boolean;
  showContinuationDivider: boolean;
  brandHorizontalAlign: 'left' | 'center' | 'right';
  brandVerticalAlign: 'top' | 'middle' | 'bottom';
  contactHorizontalAlign: 'left' | 'center' | 'right';
  contactVerticalAlign: 'top' | 'middle' | 'bottom';
}

/**
 * Pure deterministic resolver for the Corporate Logo & Letterhead Engine.
 * Resolves logo source priority (headerConfig.logoUrl -> quotation.company_logo_url -> profile.logo_url -> ''),
 * 4-way display mode, 4-way layout mode, aspect-ratio dimensions, 2D alignment, and Page 2+ running header options.
 */
export function resolveHeaderBrandingConfig(
  headerConfig?: QuotationHeaderConfig | null,
  quotation?: Partial<Quotation> | null,
  profile?: Partial<WorkspaceDocumentProfile> | null
): ResolvedHeaderBrandingConfig {
  const merged: QuotationHeaderConfig = {
    ...DEFAULT_HEADER_CONFIG,
    ...(profile?.header_config || {}),
    ...(quotation?.header_config || {}),
    ...(headerConfig || {})
  };

  const hasExplicitEmptyOverride =
    (headerConfig && headerConfig.logoUrl === '') ||
    (quotation && quotation.company_logo_url === '' && headerConfig?.logoUrl === '');

  const activeLogoUrl = hasExplicitEmptyOverride
    ? ''
    : (
        merged.logoUrl ||
        quotation?.header_config?.logoUrl ||
        quotation?.company_logo_url ||
        profile?.logo_url ||
        (profile as any)?.company_logo_url ||
        ''
      ).trim();

  let logoDisplayMode: 'logo_and_name' | 'logo_only' | 'full_banner' | 'no_logo' =
    merged.logoDisplayMode || 'logo_and_name';

  if (merged.showLogo === false || logoDisplayMode === 'no_logo') {
    logoDisplayMode = 'no_logo';
  }

  let headerLayoutMode: 'split_left' | 'split_right' | 'centered' | 'banner' =
    merged.headerLayoutMode ||
    (logoDisplayMode === 'full_banner'
      ? 'banner'
      : merged.alignment === 'centered' ||
        quotation?.header_layout === 'centered_banner' ||
        profile?.header_layout === 'centered_banner'
      ? 'centered'
      : (quotation?.logo_position || profile?.logo_position) === 'right'
      ? 'split_right'
      : 'split_left');

  if (logoDisplayMode === 'full_banner') {
    headerLayoutMode = 'banner';
  }

  const showLogo = merged.showLogo !== false && logoDisplayMode !== 'no_logo';
  const showCompanyName =
    logoDisplayMode !== 'logo_only' && merged.showCompanyName !== false;
  const showHeaderIcons = merged.showHeaderIcons !== false;

  const rawHeight = typeof merged.logoHeightPx === 'number' ? merged.logoHeightPx : 48;
  const logoHeightPx = Math.min(110, Math.max(28, rawHeight));

  const isBanner = logoDisplayMode === 'full_banner' || headerLayoutMode === 'banner';
  const explicitMaxWidth =
    headerConfig?.logoMaxWidthPx ??
    quotation?.header_config?.logoMaxWidthPx ??
    profile?.header_config?.logoMaxWidthPx;
  const logoMaxWidthPx =
    typeof explicitMaxWidth === 'number' && explicitMaxWidth > 0
      ? isBanner && explicitMaxWidth === 260
        ? 700
        : explicitMaxWidth
      : isBanner
      ? 700
      : 260;

  const bannerMaxHeightPx = Math.max(logoHeightPx, 80);
  const logoSpacing = merged.logoSpacing || 'normal';

  const rawContinuationMode = merged.continuationHeaderMode;
  const repeatHeaderOnSubsequentPages =
    rawContinuationMode === 'none'
      ? false
      : merged.repeatHeaderOnSubsequentPages !== false &&
        quotation?.repeatHeaderOnSubsequentPages !== false &&
        profile?.repeatHeaderOnSubsequentPages !== false;

  const continuationHeaderMode: 'compact' | 'full_repeat' | 'logo_only' | 'none' =
    !repeatHeaderOnSubsequentPages
      ? 'none'
      : rawContinuationMode || 'compact';

  const rawContLogoHeight =
    typeof merged.continuationLogoHeightPx === 'number'
      ? merged.continuationLogoHeightPx
      : 22;
  const continuationLogoHeightPx = Math.min(48, Math.max(16, rawContLogoHeight));

  const showLogoOnContinuationPages =
    continuationHeaderMode === 'logo_only'
      ? true
      : merged.showLogoOnContinuationPages !== false;
  const includeMiniLogoOnContinuation =
    Boolean(activeLogoUrl) && showLogo && showLogoOnContinuationPages;

  const showCompanyNameOnContinuation = merged.showCompanyNameOnContinuation !== false;
  const showSubjectOnContinuation = merged.showSubjectOnContinuation !== false;
  const showQuoteRefOnContinuation = merged.showQuoteRefOnContinuation !== false;
  const showPageNumberOnContinuation = merged.showPageNumberOnContinuation !== false;
  const showContinuationDivider = merged.showContinuationDivider !== false;

  const brandHorizontalAlign: 'left' | 'center' | 'right' =
    merged.brandHorizontalAlign ||
    (headerLayoutMode === 'centered' || headerLayoutMode === 'banner'
      ? 'center'
      : headerLayoutMode === 'split_right'
      ? 'right'
      : 'left');
  const brandVerticalAlign: 'top' | 'middle' | 'bottom' =
    merged.brandVerticalAlign || 'top';

  const contactHorizontalAlign: 'left' | 'center' | 'right' =
    merged.contactHorizontalAlign ||
    (headerLayoutMode === 'centered' || headerLayoutMode === 'banner'
      ? 'center'
      : headerLayoutMode === 'split_right'
      ? 'left'
      : 'right');
  const contactVerticalAlign: 'top' | 'middle' | 'bottom' =
    merged.contactVerticalAlign || 'top';

  return {
    activeLogoUrl,
    logoDisplayMode,
    headerLayoutMode,
    showLogo,
    showCompanyName,
    showHeaderIcons,
    logoHeightPx,
    logoMaxWidthPx,
    bannerMaxHeightPx,
    logoSpacing,
    repeatHeaderOnSubsequentPages,
    showLogoOnContinuationPages,
    includeMiniLogoOnContinuation,
    continuationHeaderMode,
    continuationLogoHeightPx,
    showCompanyNameOnContinuation,
    showSubjectOnContinuation,
    showQuoteRefOnContinuation,
    showPageNumberOnContinuation,
    showContinuationDivider,
    brandHorizontalAlign,
    brandVerticalAlign,
    contactHorizontalAlign,
    contactVerticalAlign
  };
}

export type EffectivePageHeaderMode = 'full_repeat' | 'compact' | 'logo_only' | 'none';

export interface ResolvedEffectivePageHeader {
  sheetKey: string;
  hasActiveOverride: boolean;
  mode: EffectivePageHeaderMode;
  customTitle: string;
  customRightText: string;
  showLogo: boolean;
  showCompanyName: boolean;
  showDate: boolean;
  showQuoteRef: boolean;
  showPageNumber: boolean;
  overrideShowLogo?: boolean;
  overrideShowCompanyName?: boolean;
  overrideShowDate?: boolean;
  overrideShowQuoteRef?: boolean;
  overrideShowPageNumber?: boolean;
  /** True only when page numbering is enabled globally + on this page AND displayPageNumber is a positive number (never null). */
  canRenderPageNumber: boolean;
  /** Resolved right-side metadata text (customRightText if set, else built from active date/ref/page tokens without dangling separators). */
  rightMetadataText: string;
}

/**
 * Canonical per-page header override key for 1-based physical body sheets (`body_1`, `body_2`, ...).
 */
export function getBodyPageHeaderKey(bodyPageNumber: number): string {
  const safeNum = Number.isFinite(bodyPageNumber) && bodyPageNumber >= 1 ? Math.floor(bodyPageNumber) : 1;
  return `body_${safeNum}`;
}

/**
 * Canonical per-page header override key for non-full-bleed annex sheets (`annex_<attachmentId>` or `annex_<1-based index>`).
 */
export function getAnnexPageHeaderKey(attachmentId?: string | null, annexIndex = 0): string {
  const cleanId = typeof attachmentId === 'string' ? attachmentId.trim() : '';
  if (cleanId) {
    return cleanId.startsWith('annex_') ? cleanId : `annex_${cleanId}`;
  }
  const safeIdx = Number.isFinite(annexIndex) && annexIndex >= 0 ? Math.floor(annexIndex) + 1 : 1;
  return `annex_${safeIdx}`;
}

/**
 * Returns true when a QuotationPageHeaderOverride has at least one active non-inherit override property.
 */
export function isPageHeaderOverrideActive(
  override?: QuotationPageHeaderOverride | null
): boolean {
  if (!override || typeof override !== 'object') return false;
  if (override.mode && override.mode !== 'inherit') return true;
  if (typeof override.customTitle === 'string' && override.customTitle.trim() !== '') return true;
  if (typeof override.customRightText === 'string' && override.customRightText.trim() !== '') {
    return true;
  }
  if (typeof override.showLogo === 'boolean') return true;
  if (typeof override.showCompanyName === 'boolean') return true;
  if (typeof override.showDate === 'boolean') return true;
  if (typeof override.showQuoteRef === 'boolean') return true;
  if (typeof override.showPageNumber === 'boolean') return true;
  return false;
}

/**
 * Pure deterministic resolver for per-page header presentation across Page 1, continuation body
 * pages (Page 2+), and non-full-bleed Technical Annex sheets.
 *
 * - Preserves 100% of global header behavior when no override exists or `mode === 'inherit'`.
 * - Resolves `@tag` dynamic tokens in `customTitle` and `customRightText`.
 * - Strictly respects `displayPageNumber === null` (excluded pages never render `Page  of Y` or dangling `•`).
 */
export function resolveEffectivePageHeader(params: {
  sheetKind: 'body_first' | 'body_continuation' | 'annex';
  bodyPageNumber?: number;
  annexAttachmentId?: string | null;
  annexIndex?: number;
  headerConfig?: QuotationHeaderConfig | null;
  headerBranding: ResolvedHeaderBrandingConfig;
  showPageNumbersGlobal: boolean;
  displayPageNumber: number | null | undefined;
  totalDocumentPages: number;
  defaultDateText?: string;
  defaultQuoteRef?: string;
  defaultCenterTitle?: string;
  tokenContext?: QuotationTokenContext | null;
  sheetShowContinuationHeader?: boolean;
}): ResolvedEffectivePageHeader {
  const {
    sheetKind,
    bodyPageNumber = 1,
    annexAttachmentId,
    annexIndex = 0,
    headerConfig,
    headerBranding,
    showPageNumbersGlobal,
    displayPageNumber,
    totalDocumentPages,
    defaultDateText = '',
    defaultQuoteRef = '',
    defaultCenterTitle = '',
    tokenContext,
    sheetShowContinuationHeader = true
  } = params;

  const overrides = headerConfig?.pageHeaderOverrides;
  const sheetKey =
    sheetKind === 'annex'
      ? getAnnexPageHeaderKey(annexAttachmentId, annexIndex)
      : getBodyPageHeaderKey(bodyPageNumber);

  const override: QuotationPageHeaderOverride | undefined =
    sheetKind === 'annex'
      ? overrides?.[sheetKey] ?? overrides?.[`annex_${annexIndex + 1}`]
      : overrides?.[sheetKey] ?? overrides?.[String(bodyPageNumber)] ?? overrides?.[bodyPageNumber];

  const hasActiveOverride = isPageHeaderOverrideActive(override);

  const globalDefaultMode: EffectivePageHeaderMode =
    sheetKind === 'body_first'
      ? 'full_repeat'
      : sheetKind === 'annex'
      ? 'compact'
      : !sheetShowContinuationHeader || !headerBranding.repeatHeaderOnSubsequentPages
      ? 'none'
      : headerBranding.continuationHeaderMode;

  const mode: EffectivePageHeaderMode =
    override?.mode && override.mode !== 'inherit' ? override.mode : globalDefaultMode;

  const showLogo =
    typeof override?.showLogo === 'boolean'
      ? override.showLogo && Boolean(headerBranding.activeLogoUrl)
      : mode === 'logo_only'
      ? Boolean(headerBranding.activeLogoUrl)
      : mode === 'full_repeat'
      ? headerBranding.showLogo && Boolean(headerBranding.activeLogoUrl)
      : headerBranding.includeMiniLogoOnContinuation;

  const showCompanyName =
    typeof override?.showCompanyName === 'boolean'
      ? override.showCompanyName
      : mode === 'full_repeat'
      ? headerBranding.showCompanyName
      : headerBranding.showCompanyNameOnContinuation;

  const showDate =
    typeof override?.showDate === 'boolean'
      ? override.showDate
      : mode === 'logo_only'
      ? false
      : sheetKind !== 'annex';

  const showQuoteRef =
    typeof override?.showQuoteRef === 'boolean'
      ? override.showQuoteRef
      : mode === 'logo_only'
      ? false
      : sheetKind === 'annex'
      ? true
      : headerBranding.showQuoteRefOnContinuation;

  const showPageNumber =
    typeof override?.showPageNumber === 'boolean'
      ? override.showPageNumber
      : headerBranding.showPageNumberOnContinuation !== false;

  const canRenderPageNumber =
    showPageNumber &&
    showPageNumbersGlobal &&
    typeof displayPageNumber === 'number' &&
    displayPageNumber > 0 &&
    totalDocumentPages > 0;

  const rawCustomTitle = typeof override?.customTitle === 'string' ? override.customTitle.trim() : '';
  const customTitle = rawCustomTitle
    ? resolveQuotationTokens(rawCustomTitle, tokenContext)
    : '';

  const rawCustomRight =
    typeof override?.customRightText === 'string' ? override.customRightText.trim() : '';
  const customRightText = rawCustomRight
    ? resolveQuotationTokens(rawCustomRight, tokenContext)
    : '';

  let rightMetadataText = '';
  if (rawCustomRight) {
    rightMetadataText = customRightText;
  } else {
    const tokens: string[] = [];
    if (showDate && defaultDateText) {
      tokens.push(defaultDateText);
    }
    if (showQuoteRef && defaultQuoteRef) {
      tokens.push(defaultQuoteRef);
    }
    if (canRenderPageNumber) {
      tokens.push(`Page ${displayPageNumber} of ${totalDocumentPages}`);
    }
    rightMetadataText = tokens.join(' • ');
  }

  // Keep defaultCenterTitle referenced in return path via customTitle fallback in renderer
  void defaultCenterTitle;

  return {
    sheetKey,
    hasActiveOverride,
    mode,
    customTitle,
    customRightText,
    showLogo,
    showCompanyName,
    showDate,
    showQuoteRef,
    showPageNumber,
    overrideShowLogo: typeof override?.showLogo === 'boolean' ? override.showLogo : undefined,
    overrideShowCompanyName:
      typeof override?.showCompanyName === 'boolean' ? override.showCompanyName : undefined,
    overrideShowDate: typeof override?.showDate === 'boolean' ? override.showDate : undefined,
    overrideShowQuoteRef:
      typeof override?.showQuoteRef === 'boolean' ? override.showQuoteRef : undefined,
    overrideShowPageNumber:
      typeof override?.showPageNumber === 'boolean' ? override.showPageNumber : undefined,
    canRenderPageNumber,
    rightMetadataText
  };
}

export interface ResolvedDocumentThemePalette {
  primaryHex: string;
  tintBg: string;
  tintStrongBg: string;
  borderTint: string;
  textAccent: string;
}

/**
 * Pure deterministic helper that builds a harmonized 5-token document color palette
 * from customThemeColor (if provided) or the active preset theme (navy, emerald, blue, crimson, slate).
 */
export function resolveDocumentThemePalette(
  themeAccent?: QuotationThemeAccent | null,
  customThemeColor?: string | null,
  profileAccentColor?: string | null
): ResolvedDocumentThemePalette {
  const cleanCustom = (customThemeColor || '').trim();
  const isHex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(cleanCustom);
  const presetTheme = themeAccent && QUOTATION_THEMES[themeAccent] ? QUOTATION_THEMES[themeAccent] : null;
  const rawPrimary = isHex
    ? cleanCustom
    : presetTheme
    ? presetTheme.primaryHex
    : profileAccentColor && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(profileAccentColor.trim())
    ? profileAccentColor.trim()
    : QUOTATION_THEMES.navy.primaryHex;

  // Expand 3-digit hex to 6-digit hex if needed
  const normalizedHex =
    rawPrimary.length === 4
      ? `#${rawPrimary[1]}${rawPrimary[1]}${rawPrimary[2]}${rawPrimary[2]}${rawPrimary[3]}${rawPrimary[3]}`.toLowerCase()
      : rawPrimary.toLowerCase();

  const r = parseInt(normalizedHex.slice(1, 3), 16) || 15;
  const g = parseInt(normalizedHex.slice(3, 5), 16) || 23;
  const b = parseInt(normalizedHex.slice(5, 7), 16) || 42;

  return {
    primaryHex: normalizedHex,
    tintBg: `rgba(${r}, ${g}, ${b}, 0.06)`,
    tintStrongBg: `rgba(${r}, ${g}, ${b}, 0.11)`,
    borderTint: `rgba(${r}, ${g}, ${b}, 0.24)`,
    textAccent: normalizedHex
  };
}

export interface ResolvedStampSignatureOverlayConfig {
  activeSealUrl: string;
  activeSignatureUrl: string;
  sealSizePx: number;
  sealRotationDeg: number;
  sealOffsetX: number;
  sealOffsetY: number;
  signatureSizePx: number;
  signatureRotationDeg: number;
  signatureOffsetX: number;
  signatureOffsetY: number;
  stampSignatureOverlapMode: 'side_by_side' | 'realistic_overlap' | 'stamp_over_name';
  inkMultiplyBlend: boolean;
  showCompanySealLabel: boolean;
  sealTransformStyle: string;
  signatureTransformStyle: string;
}

/**
 * Pure deterministic resolver for MS Word "In Front of Text" free-floating Stamp & Signature overlays.
 */
export function resolveStampSignatureOverlayConfig(
  footerConfig?: QuotationFooterConfig | null,
  quotation?: Partial<Quotation> | null,
  profile?: Partial<WorkspaceDocumentProfile> | null
): ResolvedStampSignatureOverlayConfig {
  const mergedFooter: QuotationFooterConfig = {
    ...(profile?.footer_config || {}),
    ...(quotation?.footer_config || {}),
    ...(footerConfig || {})
  };

  const activeSealUrl = (
    quotation?.company_seal_url ||
    mergedFooter.companySealUrl ||
    (quotation as any)?.companySettings?.company_seal_url ||
    profile?.company_seal_url ||
    profile?.stamp_seal_url ||
    quotation?.sender_snapshot?.stamp_seal_url ||
    ''
  ).trim();

  const activeSignatureUrl = (
    quotation?.signature_image_url ||
    quotation?.signatories?.[0]?.signature_url ||
    profile?.signature_image_url ||
    ''
  ).trim();

  const clamp = (val: number | undefined, min: number, max: number, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : fallback;

  const sealSizePx = clamp(mergedFooter.sealSizePx, 60, 180, 105);
  const sealRotationDeg = clamp(mergedFooter.sealRotationDeg, -35, 35, -6);
  const sealOffsetX = clamp(mergedFooter.sealOffsetX, -120, 120, 0);
  const sealOffsetY = clamp(mergedFooter.sealOffsetY, -80, 80, 0);

  const signatureSizePx = clamp(mergedFooter.signatureSizePx, 32, 130, 56);
  const signatureRotationDeg = clamp(mergedFooter.signatureRotationDeg, -25, 25, 0);
  const signatureOffsetX = clamp(mergedFooter.signatureOffsetX, -120, 120, 0);
  const signatureOffsetY = clamp(mergedFooter.signatureOffsetY, -80, 80, 0);

  const stampSignatureOverlapMode: 'side_by_side' | 'realistic_overlap' | 'stamp_over_name' =
    mergedFooter.stampSignatureOverlapMode || 'realistic_overlap';

  const inkMultiplyBlend = mergedFooter.inkMultiplyBlend !== false;
  const showCompanySealLabel = !Boolean(activeSealUrl);

  const modeExtraX =
    stampSignatureOverlapMode === 'realistic_overlap'
      ? 20
      : stampSignatureOverlapMode === 'stamp_over_name'
      ? 46
      : 0;
  const modeExtraY =
    stampSignatureOverlapMode === 'stamp_over_name' ? 14 : 0;

  const totalSealX = sealOffsetX + modeExtraX;
  const totalSealY = sealOffsetY + modeExtraY;

  return {
    activeSealUrl,
    activeSignatureUrl,
    sealSizePx,
    sealRotationDeg,
    sealOffsetX,
    sealOffsetY,
    signatureSizePx,
    signatureRotationDeg,
    signatureOffsetX,
    signatureOffsetY,
    stampSignatureOverlapMode,
    inkMultiplyBlend,
    showCompanySealLabel,
    sealTransformStyle: `translate(${totalSealX}px, ${totalSealY}px) rotate(${sealRotationDeg}deg)`,
    signatureTransformStyle: `translate(${signatureOffsetX}px, ${signatureOffsetY}px) rotate(${signatureRotationDeg}deg)`
  };
}

export interface ResolvedHeaderFieldRenderItem extends QuotationHeaderFieldItem {
  resolvedValue: string;
  fontSizeClass: string;
  fontWeightClass: string;
}

/**
 * Pure deterministic resolver for the Modular Header Field Composer.
 * Supports custom text overrides, custom fields (e.g. Secondary Mobile), zone routing
 * ('under_logo', 'under_name', 'contact_block', 'bottom_bar'), reordering, and per-field typography.
 */
export function interpolateDocumentDynamicTags(
  rawText?: string | null,
  tagMap?: Record<string, string> | null
): string {
  if (!rawText || typeof rawText !== 'string') return '';
  if (!rawText.includes('@') && !rawText.includes('{{')) return rawText;
  if (!tagMap || typeof tagMap !== 'object') return rawText;

  const lookup: Record<string, string> = {};
  for (const [k, v] of Object.entries(tagMap)) {
    const cleanKey = k.replace(/^@/, '').trim().toLowerCase();
    const safeVal = typeof v === 'string' && !/^\s*@[a-zA-Z_]/.test(v) ? v : '';
    lookup[cleanKey] = safeVal;
  }

  const aliasPairs: Array<[string, string]> = [
    ['contact_name', lookup.contact_person || ''],
    ['attention_to', lookup.contact_person || ''],
    ['attn', lookup.contact_person || ''],
    ['designation', lookup.contact_designation || ''],
    ['contact_role', lookup.contact_designation || ''],
    ['contact_title', lookup.contact_designation || ''],
    ['job_title', lookup.contact_designation || ''],
    ['customer_name', lookup.client_name || ''],
    ['company_name', lookup.client_name || ''],
    ['customer_address', lookup.client_address || ''],
    ['address', lookup.client_address || ''],
    ['customer_trn', lookup.client_trn || ''],
    ['trn', lookup.client_trn || ''],
    ['tax_id', lookup.client_trn || ''],
    ['contact_phone', lookup.client_phone || ''],
    ['customer_phone', lookup.client_phone || ''],
    ['phone', lookup.client_phone || ''],
    ['mobile', lookup.client_phone || ''],
    ['contact_email', lookup.client_email || ''],
    ['customer_email', lookup.client_email || ''],
    ['email', lookup.client_email || ''],
    ['quote_ref', lookup.quote_ref_no || ''],
    ['quote_number', lookup.quote_ref_no || ''],
    ['short_ref', lookup.quote_short_ref || ''],
    ['prepared_by', lookup.salesperson || ''],
    ['sales_rep', lookup.salesperson || '']
  ];
  for (const [alias, fallbackVal] of aliasPairs) {
    if (!lookup[alias] && fallbackVal) {
      lookup[alias] = fallbackVal;
    }
  }

  let output = rawText;
  for (let pass = 0; pass < 2; pass++) {
    const prev = output;
    output = output.replace(
      /\{\{\s*@?([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g,
      (full, keyName: string) => {
        const k = String(keyName || '').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(lookup, k)) {
          return lookup[k] ?? '';
        }
        return full;
      }
    );
    output = output.replace(
      /(^|[^a-zA-Z0-9_])@([a-zA-Z_][a-zA-Z0-9_]*)/g,
      (full, prefix: string, keyName: string) => {
        const k = String(keyName || '').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(lookup, k)) {
          return `${prefix}${lookup[k] ?? ''}`;
        }
        return full;
      }
    );
    if (output === prev) break;
  }

  return output
    .replace(/\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function resolveHeaderFields(
  headerConfig?: QuotationHeaderConfig | null,
  sender?: {
    address_line_1?: string;
    address_line_2?: string;
    city?: string;
    country?: string;
    address?: string;
    phone?: string;
    email?: string;
    website?: string;
    trn?: string;
  } | null,
  fallbackSender?: {
    address_line_1?: string;
    address_line_2?: string;
    city?: string;
    country?: string;
    address?: string;
    phone?: string;
    email?: string;
    website?: string;
    trn?: string;
  } | null,
  fontSizeScale: QuotationFontSizeScale = 'standard',
  tokenContext?: QuotationTokenContext | null
): {
  allFields: ResolvedHeaderFieldRenderItem[];
  underLogo: ResolvedHeaderFieldRenderItem[];
  underName: ResolvedHeaderFieldRenderItem[];
  contactBlock: ResolvedHeaderFieldRenderItem[];
  bottomBar: ResolvedHeaderFieldRenderItem[];
  brandHorizontalAlign: 'left' | 'center' | 'right';
  brandVerticalAlign: 'top' | 'middle' | 'bottom';
  contactHorizontalAlign: 'left' | 'center' | 'right';
  contactVerticalAlign: 'top' | 'middle' | 'bottom';
  showHeaderIcons: boolean;
} {
  const cfg = headerConfig || {};
  const s = {
    ...(fallbackSender || {}),
    ...(sender || {})
  };

  const cityCountry = [s.city, s.country].filter(Boolean).join(', ');
  const combinedParts = [s.address_line_1, s.address_line_2, cityCountry]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  const unifiedAddress =
    combinedParts.length > 0 ? combinedParts.join(', ') : (s.address || '').trim();
  const fallbackFullAddress =
    !s.address_line_1 && !s.address_line_2 && !cityCountry ? s.address || '' : '';

  const defaultValuesById: Record<string, string> = {
    trn: s.trn || '',
    address: unifiedAddress,
    address_line_1: s.address_line_1 || fallbackFullAddress || '',
    address_line_2: s.address_line_2 || '',
    city_country: cityCountry,
    phone: s.phone || '',
    email: s.email || '',
    website: s.website || ''
  };

  const defaultLabelsById: Record<string, string> = {
    trn: 'TRN / VAT Reg:',
    address: '',
    address_line_1: '',
    address_line_2: '',
    city_country: '',
    phone: 'Tel:',
    email: 'Email:',
    website: 'Web:'
  };

  const defaultIconsById: Record<string, QuotationHeaderFieldItem['icon']> = {
    trn: 'hash',
    address: 'map-pin',
    address_line_1: 'map-pin',
    address_line_2: 'map-pin',
    city_country: 'map-pin',
    phone: 'phone',
    email: 'mail',
    website: 'globe'
  };

  const hasCustomHeaderFields = Array.isArray(cfg.headerFields) && cfg.headerFields.length > 0;

  // Migrate/collapse legacy 3-part address_line_1 / address_line_2 / city_country into unified 'address' if no 'address' field exists yet
  const normalizedCustomFields = (() => {
    if (!hasCustomHeaderFields) return [];
    const list = cfg.headerFields!;
    const hasLegacyAddressParts = list.some(
      (f) => f.id === 'address_line_1' || f.id === 'address_line_2' || f.id === 'city_country'
    );
    const hasUnifiedAddress = list.some((f) => f.id === 'address');
    if (!hasLegacyAddressParts) return list;

    const legacyParts = list.filter(
      (f) => f.id === 'address_line_1' || f.id === 'address_line_2' || f.id === 'city_country'
    );
    const anyLegacyEnabled = legacyParts.some((f) => f.enabled !== false);
    const firstLegacy = legacyParts[0];
    const customOverrideParts = legacyParts
      .map((f) =>
        f.valueOverride !== undefined && f.valueOverride.trim() !== ''
          ? f.valueOverride.trim()
          : (defaultValuesById[f.id] || '').trim()
      )
      .filter(Boolean);
    const hasAnyExplicitOverride = legacyParts.some(
      (f) => f.valueOverride !== undefined && f.valueOverride.trim() !== ''
    );

    const out: QuotationHeaderFieldItem[] = [];
    let insertedAddress = hasUnifiedAddress;
    for (const f of list) {
      if (f.id === 'address_line_1' || f.id === 'address_line_2' || f.id === 'city_country') {
        if (!insertedAddress) {
          insertedAddress = true;
          out.push({
            id: 'address',
            label: firstLegacy?.label ?? '',
            valueOverride: hasAnyExplicitOverride ? customOverrideParts.join(', ') : undefined,
            enabled: anyLegacyEnabled,
            zone: firstLegacy?.zone || 'contact_block',
            fontSize: firstLegacy?.fontSize || 'xs',
            fontWeight: firstLegacy?.fontWeight || 'normal',
            icon: firstLegacy?.icon || 'map-pin',
            showIcon: firstLegacy?.showIcon ?? true
          });
        }
      } else {
        out.push(f);
      }
    }
    return out;
  })();

  const rawItems: QuotationHeaderFieldItem[] = hasCustomHeaderFields
    ? normalizedCustomFields
    : [
        {
          id: 'trn',
          label: 'TRN / VAT Reg:',
          enabled: cfg.showTrn !== false && Boolean(defaultValuesById.trn),
          zone: 'under_name',
          fontSize: 'xs',
          fontWeight: 'bold',
          icon: 'hash',
          showIcon: false
        },
        {
          id: 'address',
          label: '',
          enabled: Boolean(defaultValuesById.address),
          zone: 'contact_block',
          fontSize: 'xs',
          fontWeight: 'normal',
          icon: 'map-pin',
          showIcon: true
        },
        {
          id: 'phone',
          label: 'Tel:',
          enabled: cfg.showPhone !== false && Boolean(defaultValuesById.phone),
          zone: 'contact_block',
          fontSize: 'xs',
          fontWeight: 'normal',
          icon: 'phone',
          showIcon: true
        },
        {
          id: 'email',
          label: 'Email:',
          enabled: cfg.showEmail !== false && Boolean(defaultValuesById.email),
          zone: 'contact_block',
          fontSize: 'xs',
          fontWeight: 'normal',
          icon: 'mail',
          showIcon: true
        },
        {
          id: 'website',
          label: 'Web:',
          enabled: cfg.showWebsite !== false && Boolean(defaultValuesById.website),
          zone: 'contact_block',
          fontSize: 'xs',
          fontWeight: 'normal',
          icon: 'globe',
          showIcon: true
        }
      ];

  const fontSizeMapByScale: Record<QuotationFontSizeScale, Record<string, string>> = {
    compact: {
      xs: 'text-[8.5px] print:text-[8px]',
      sm: 'text-[9.5px] print:text-[8.5px]',
      base: 'text-[10.5px] print:text-[9.5px]',
      lg: 'text-xs print:text-[10.5px]'
    },
    standard: {
      xs: 'text-[9.5px] print:text-[8.5px]',
      sm: 'text-[10.5px] print:text-[9.5px]',
      base: 'text-xs print:text-[10.5px]',
      lg: 'text-sm print:text-xs'
    },
    comfortable: {
      xs: 'text-[10.5px] print:text-[9.5px]',
      sm: 'text-[11.5px] print:text-[10.5px]',
      base: 'text-[13px] print:text-[11.5px]',
      lg: 'text-base print:text-sm'
    },
    large: {
      xs: 'text-[11.5px] print:text-[10.5px]',
      sm: 'text-[12.5px] print:text-[11.5px]',
      base: 'text-sm print:text-xs',
      lg: 'text-lg print:text-base'
    }
  };
  const fontSizeMap = fontSizeMapByScale[fontSizeScale] || fontSizeMapByScale.standard;

  const fontWeightMap: Record<string, string> = {
    normal: 'font-normal',
    medium: 'font-medium',
    bold: 'font-bold'
  };

  const allFields: ResolvedHeaderFieldRenderItem[] = rawItems.map((item) => {
    const hasOverride = item.valueOverride !== undefined && item.valueOverride.trim() !== '';
    const rawValueCandidate = hasOverride
      ? item.valueOverride!.trim()
      : (defaultValuesById[item.id] || '').trim();
    const resolvedValue = tokenContext
      ? resolveQuotationTokens(
          interpolateDocumentDynamicTags(rawValueCandidate, tokenContext._cachedTokenMap),
          tokenContext
        ).trim()
      : rawValueCandidate;
    const rawLabelCandidate =
      item.label !== undefined ? item.label : (defaultLabelsById[item.id] ?? '');
    const resolvedLabel = tokenContext
      ? resolveQuotationTokens(
          interpolateDocumentDynamicTags(rawLabelCandidate, tokenContext._cachedTokenMap),
          tokenContext
        )
      : rawLabelCandidate;

    let effectiveEnabled = Boolean(item.enabled);
    if (!hasCustomHeaderFields) {
      effectiveEnabled = effectiveEnabled && Boolean(resolvedValue);
      if (item.id === 'phone' && cfg.showPhone === false) effectiveEnabled = false;
      if (item.id === 'email' && cfg.showEmail === false) effectiveEnabled = false;
      if (item.id === 'website' && cfg.showWebsite === false) effectiveEnabled = false;
      if (item.id === 'trn' && cfg.showTrn === false) effectiveEnabled = false;
    }

    const resolvedIcon: QuotationHeaderFieldItem['icon'] =
      item.icon ||
      defaultIconsById[item.id] ||
      (item.id.startsWith('custom_mob') ? 'smartphone' : 'none');

    const resolvedShowIcon =
      item.showIcon !== undefined
        ? Boolean(item.showIcon)
        : item.id === 'trn'
        ? false
        : resolvedIcon !== 'none';

    return {
      ...item,
      icon: resolvedIcon,
      showIcon: resolvedShowIcon,
      label: resolvedLabel,
      enabled: effectiveEnabled,
      resolvedValue,
      fontSizeClass: fontSizeMap[item.fontSize || 'xs'] || fontSizeMap.xs,
      fontWeightClass: fontWeightMap[item.fontWeight || 'normal'] || fontWeightMap.normal
    };
  });

  const active = allFields.filter((f) => f.enabled && Boolean(f.resolvedValue));

  return {
    allFields,
    underLogo: active.filter((f) => f.zone === 'under_logo'),
    underName: active.filter((f) => f.zone === 'under_name'),
    contactBlock: active.filter((f) => f.zone === 'contact_block'),
    bottomBar: active.filter((f) => f.zone === 'bottom_bar'),
    brandHorizontalAlign: cfg.brandHorizontalAlign || 'left',
    brandVerticalAlign: cfg.brandVerticalAlign || 'top',
    contactHorizontalAlign: cfg.contactHorizontalAlign || 'right',
    contactVerticalAlign: cfg.contactVerticalAlign || 'top',
    showHeaderIcons: cfg.showHeaderIcons !== false
  };
}

export function resolveFooterPresentation(
  footerConfig?: QuotationFooterConfig | null,
  fallbackCompanyName?: string
) {
  const cfg = footerConfig || {};
  const rawTagline = (cfg.footerPrefixText ?? cfg.systemTaglineText ?? '').trim();
  const isLegacyOmniWatermark =
    /^omni\s+suite\s+commercial\s+engine$/i.test(rawTagline) ||
    /^generated\s+via\s+marabi/i.test(rawTagline);
  const resolvedTagline = isLegacyOmniWatermark
    ? (fallbackCompanyName || '').trim()
    : rawTagline !== ''
    ? rawTagline
    : (fallbackCompanyName || '').trim();

  return {
    footerHorizontalAlign: cfg.footerHorizontalAlign || 'split',
    footerVerticalAlign: cfg.footerVerticalAlign || 'middle',
    showSystemTagline: cfg.showFooterPrefix !== false && cfg.showSystemTagline !== false,
    systemTaglineText: resolvedTagline,
    showReferenceInFooter: cfg.showReferenceInFooter !== false,
    showIssueDateInFooter: cfg.showIssueDateInFooter !== false,
    showPageNumbers: cfg.showPageNumbers !== false,
    showDisclaimer: cfg.showDisclaimer !== false,
    customDisclaimer:
      cfg.customDisclaimer ||
      'Computer-generated commercial document. Valid without manual signature when electronically issued.',
    customFooterPills: Array.isArray(cfg.customFooterPills)
      ? cfg.customFooterPills.map((p) => String(p).trim()).filter(Boolean)
      : []
  };
}

export const DEFAULT_FOOTER_CONFIG: QuotationFooterConfig = {
  showPageNumbers: true,
  showDisclaimer: true,
  customDisclaimer: 'Computer-generated commercial document. Valid without manual signature when electronically issued.',
  showBankRemittance: true,
  showCustomerAcceptance: true,
  showSignatories: true,
  footerLayoutMode: 'split',
  sealSizePx: 105,
  sealRotationDeg: -6,
  sealOffsetX: 0,
  sealOffsetY: 0,
  signatureSizePx: 56,
  signatureRotationDeg: 0,
  signatureOffsetX: 0,
  signatureOffsetY: 0,
  stampSignatureOverlapMode: 'realistic_overlap',
  signatureSpaceHeightMm: 25,
  inkMultiplyBlend: true,
  footerHorizontalAlign: 'split',
  footerVerticalAlign: 'middle',
  systemTaglineText: '',
  showSystemTagline: true,
  showFooterPrefix: true,
  showReferenceInFooter: true,
  showIssueDateInFooter: true,
  customFooterPills: []
};

export const DEFAULT_RECIPIENT_CONFIG: QuotationRecipientConfig = {
  layout: 'split',
  showAttention: true,
  showSalesRep: true,
  showValidity: true,
  showEnquiryRef: true,
  showSubject: true,
  recipientPlacement: 'left',
  recipientCardWidth: '50',
  offerPlacement: 'right',
  offerCardWidth: '50',
  showRevisionBadge: true,
  showOfferStatus: true,
  offerGridLayout: 'grid_2col'
};

export interface QuotationSheetPage {
  pageNumber: number;
  items: QuotationLineItem[];
  startIndex: number;
  hasClosingBlocks: boolean;
  isFirstPage: boolean;
  isLastPage: boolean;
}

export interface QuotationDocumentProps {
  quotation: Quotation;
  profile?: WorkspaceDocumentProfile | null;
  visibleColumns?: QuotationPresetColumns;
  columnConfig?: QuotationPresetColumns;
  isCompactView?: boolean;
  tableDensity?: QuotationTableDensity;
  tableFontScale?: QuotationTableFontScale;
  fontSizeScale?: QuotationFontSizeScale;
  headerConfig?: QuotationHeaderConfig;
  recipientConfig?: QuotationRecipientConfig;
  footerConfig?: QuotationFooterConfig;
  pageMode?: QuotationPageMode;
  showBankDetails?: boolean;
  showStampAndSignatures?: boolean;
  user?: { displayName?: string; name?: string; email?: string } | null;
  signatoryName?: string;
  signatoryTitle?: string;
  enquiry?: any;
  salesRepName?: string;
  blockStyle?: 'framed' | 'minimal';
  globalCardRadius?: 'rounded' | 'sharp';
  cardsOrder?: 'recipient_first' | 'offer_first';
  subjectPlacement?: 'above_cards' | 'below_cards';
  customThemeColor?: string;
  documentFontFamily?: QuotationDocumentFontFamily;
  topAccentBarStyle?: QuotationTopAccentBarStyle;
  tableHeaderStyle?: QuotationSectionHeaderStyle;
  blockHeaderStyle?: QuotationSectionHeaderStyle;
  layoutBlocks?: QuotationBlockConfig[];
  bankAccount?: any;
  salespersons?: any[];
  selectedBlockId?: StudioSelectedSection;
  selectedSection?: StudioSelectedSection;
  focusedItemIndex?: number | null;
  onSelectBlock?: (id: StudioSelectedSection) => void;
  onSelectSection?: (section: StudioSelectedSection, subTarget?: string) => void;
  onInlineFieldEdit?: (fieldKey: string, nextValue: string) => void;
  inlineQuickEditEnabled?: boolean;
  inlineRawFieldValues?: Record<string, string>;
  onToggleBodyPageNumbering?: (bodyPageNumber: number) => void;
  onEditPageHeader?: (sheetKey: string) => void;
  showPageBreakGuides?: boolean;
  /** Suppresses `id="quotation-printable-document"` for on-screen previews when a dedicated print portal owns that ID. */
  disablePrintableId?: boolean;
}

interface EditableCanvasTextProps {
  value: string;
  fieldKey: string;
  canEdit: boolean;
  onCommit?: (fieldKey: string, nextValue: string) => void;
  rawFieldValues?: Record<string, string>;
  className?: string;
  inputClassName?: string;
  multiline?: boolean;
  numeric?: boolean;
  align?: 'left' | 'center' | 'right';
  placeholder?: string;
  renderedDisplay?: React.ReactNode;
}

const EditableCanvasText: React.FC<EditableCanvasTextProps> = ({
  value,
  fieldKey,
  canEdit,
  onCommit,
  rawFieldValues,
  className = '',
  inputClassName = '',
  multiline = false,
  numeric = false,
  align,
  placeholder = 'Click to edit...',
  renderedDisplay
}) => {
  const seedValue = resolveInlineEditSeedValue(fieldKey, value || '', rawFieldValues);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(seedValue);
  const cancelledRef = React.useRef(false);

  React.useEffect(() => {
    if (!editing) {
      setDraft(seedValue);
    }
  }, [seedValue, editing]);

  React.useEffect(() => {
    if (!canEdit && editing) {
      if (!cancelledRef.current && draft !== seedValue && onCommit) {
        onCommit(fieldKey, draft);
      }
      cancelledRef.current = false;
      setEditing(false);
    }
  }, [canEdit, editing, draft, seedValue, onCommit, fieldKey]);

  const displayNode = renderedDisplay !== undefined ? renderedDisplay : value;

  if (!canEdit || !onCommit) {
    return <span className={`whitespace-pre-line ${className}`}>{displayNode}</span>;
  }

  const alignClass =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : '';

  if (editing) {
    const commit = () => {
      if (cancelledRef.current) {
        cancelledRef.current = false;
        return;
      }
      setEditing(false);
      if (draft !== seedValue) {
        onCommit(fieldKey, draft);
      }
    };

    const cancel = () => {
      cancelledRef.current = true;
      setDraft(seedValue);
      setEditing(false);
    };

    if (multiline) {
      const rowCount = Math.max(2, Math.min(8, (draft || '').split('\n').length));
      return (
        <>
          <textarea
            autoFocus
            value={draft}
            rows={rowCount}
            placeholder={placeholder}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cancel();
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                commit();
              } else {
                e.stopPropagation();
              }
            }}
            className={`bg-white text-slate-900 border border-blue-500 rounded-xs px-1 py-0.5 outline-none ring-2 ring-blue-300/60 w-full max-w-full font-inherit resize-y leading-snug print:hidden ${alignClass} ${className} ${inputClassName}`}
          />
          <span className={`hidden print:block whitespace-pre-line ${alignClass} ${className}`}>
            {displayNode}
          </span>
        </>
      );
    }

    return (
      <>
        <input
          type="text"
          inputMode={numeric ? 'decimal' : undefined}
          autoFocus
          value={draft}
          placeholder={placeholder}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              cancel();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              commit();
            } else {
              e.stopPropagation();
            }
          }}
          className={`bg-white text-slate-900 border border-blue-500 rounded-xs px-1 py-0 outline-none ring-2 ring-blue-300/60 max-w-full leading-tight print:hidden ${
            numeric ? 'w-full min-w-[44px]' : 'w-full min-w-[72px]'
          } ${alignClass} ${className} ${inputClassName}`}
        />
        <span className={`hidden print:inline whitespace-pre-line ${alignClass} ${className}`}>
          {displayNode}
        </span>
      </>
    );
  }

  return (
    <span
      title={
        multiline
          ? 'Click to edit directly (Enter saves · Shift+Enter newline · Esc cancels)'
          : 'Click to edit directly (Enter saves · Esc cancels)'
      }
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        cancelledRef.current = false;
        setDraft(seedValue);
        setEditing(true);
      }}
      className={`whitespace-pre-line cursor-text rounded-[2px] outline-1 outline-dashed outline-blue-400/55 hover:outline-blue-600 hover:bg-blue-50/75 transition-colors print:outline-none print:bg-transparent ${className}`}
    >
      {value || renderedDisplay ? (
        displayNode
      ) : (
        <span className="text-slate-400 italic font-normal print:hidden">{placeholder}</span>
      )}
    </span>
  );
};

const EMPTY_QUOTATION = {} as Quotation;
const EMPTY_VISIBLE_COLUMNS = {} as QuotationPresetColumns;
const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_OMITTED_FIELDS: Record<string, boolean> = {};

const QuotationDocumentInner: React.FC<QuotationDocumentProps> = ({
  quotation: rawQuotation,
  profile,
  visibleColumns: propVisibleColumns = EMPTY_VISIBLE_COLUMNS,
  columnConfig: propColumnConfig,
  isCompactView = true,
  tableDensity: propTableDensity,
  tableFontScale: propTableFontScale,
  fontSizeScale: propFontSizeScale,
  headerConfig: propHeaderConfig,
  recipientConfig: propRecipientConfig,
  footerConfig: propFooterConfig,
  pageMode: propPageMode,
  showBankDetails = true,
  showStampAndSignatures = true,
  user,
  signatoryName,
  signatoryTitle,
  enquiry,
  salesRepName,
  salespersons,
  blockStyle = 'framed',
  globalCardRadius: propGlobalCardRadius,
  cardsOrder: propCardsOrder,
  subjectPlacement: propSubjectPlacement,
  customThemeColor: propCustomThemeColor,
  documentFontFamily: propDocumentFontFamily,
  topAccentBarStyle: propTopAccentBarStyle,
  tableHeaderStyle: propTableHeaderStyle,
  blockHeaderStyle: propBlockHeaderStyle,
  layoutBlocks,
  bankAccount: propBankAccount,
  selectedBlockId,
  selectedSection,
  focusedItemIndex,
  onSelectBlock,
  onSelectSection,
  onInlineFieldEdit,
  inlineQuickEditEnabled = false,
  inlineRawFieldValues,
  onToggleBodyPageNumbering,
  onEditPageHeader,
  showPageBreakGuides = false,
  disablePrintableId = false
}: QuotationDocumentProps) => {
  const quotation = rawQuotation || EMPTY_QUOTATION;
  const [logoLoadFailed, setLogoLoadFailed] = React.useState(false);
  const currency = quotation.currency || quotation.applied_bank_account?.currency || 'AED';

  // Visual page-break cut line and multi-page pagination engine
  const sheetRef = React.useRef<HTMLElement | null>(null);
  const page2Ref = React.useRef<HTMLElement | null>(null);
  const tableRef = React.useRef<HTMLDivElement | null>(null);
  const sheetElsRef = React.useRef<Record<number, HTMLElement | null>>({});
  const [overflowingSheets, setOverflowingSheets] = React.useState<Record<number, boolean>>({});

  // Resolve presentation theme & block style
  const resolvedBlockStyle: 'framed' | 'minimal' =
    blockStyle ||
    quotation.block_style ||
    (quotation as any).presentation_preset?.block_style ||
    'framed';
  const isMinimal = resolvedBlockStyle === 'minimal';

  const resolvedFooterConfig: QuotationFooterConfig = React.useMemo(
    () => ({
      ...DEFAULT_FOOTER_CONFIG,
      ...(profile?.footer_config || {}),
      ...(quotation.footer_config || {}),
      ...(propFooterConfig || {})
    }),
    [profile?.footer_config, quotation.footer_config, propFooterConfig]
  );

  const showBankRemittance =
    propFooterConfig?.showBankRemittance ??
    quotation.footer_config?.showBankRemittance ??
    quotation.showBankRemittance ??
    quotation.show_bank_details ??
    profile?.footer_config?.showBankRemittance ??
    profile?.showBankRemittance ??
    profile?.show_bank_details ??
    showBankDetails ??
    true;

  const showCustomerAcceptance =
    propFooterConfig?.showCustomerAcceptance ??
    quotation.footer_config?.showCustomerAcceptance ??
    quotation.showCustomerAcceptance ??
    quotation.customer_acceptance_enabled ??
    profile?.footer_config?.showCustomerAcceptance ??
    profile?.showCustomerAcceptance ??
    profile?.customer_acceptance_enabled ??
    true;

  const showSignatories =
    propFooterConfig?.showSignatories ??
    quotation.footer_config?.showSignatories ??
    quotation.showSignatories ??
    showStampAndSignatures ??
    true;

  const footerLayoutMode: 'split' | 'stacked' | 'seller_only' =
    resolvedFooterConfig.footerLayoutMode ||
    quotation.footerLayoutMode ||
    profile?.footerLayoutMode ||
    'split';

  const resolvedOptionDisplayMode =
    quotation.option_display_mode ||
    (quotation as any).presentation_preset?.option_display_mode ||
    'all_separate_tables';

  const rawLineItems: QuotationLineItem[] = React.useMemo(
    () => prepareOptionFilteredLineItems(quotation?.line_items, resolvedOptionDisplayMode),
    [quotation?.line_items, resolvedOptionDisplayMode]
  );

  const multiPartSectionsSummary = React.useMemo(
    () => computeSectionSubtotals(rawLineItems, resolvedOptionDisplayMode),
    [rawLineItems, resolvedOptionDisplayMode]
  );

  const hasExplicitLayoutBlocks = Boolean(
    (Array.isArray(layoutBlocks) && layoutBlocks.length > 0) ||
    (Array.isArray(quotation?.layout_blocks) && quotation.layout_blocks.length > 0) ||
    (Array.isArray((quotation as any)?.presentation_preset?.layout_blocks) &&
      (quotation as any).presentation_preset.layout_blocks.length > 0)
  );

  // Resolve modular layout blocks using each block's own placement & visibility directly
  const resolvedBlocks: QuotationBlockConfig[] = React.useMemo(() => {
    const raw =
      (Array.isArray(layoutBlocks) && layoutBlocks.length > 0 ? layoutBlocks : undefined) ||
      (Array.isArray(quotation?.layout_blocks) && quotation.layout_blocks.length > 0
        ? quotation.layout_blocks
        : undefined) ||
      (Array.isArray((quotation as any)?.presentation_preset?.layout_blocks) &&
      (quotation as any).presentation_preset.layout_blocks.length > 0
        ? (quotation as any).presentation_preset.layout_blocks
        : undefined) ||
      DEFAULT_QUOTATION_BLOCKS;

    const withSpecialized = ensureSpecializedDocumentBlocks(
      raw,
      quotation.document_type || 'quotation',
      resolvedBlockStyle
    );

    return resolveModularLayoutBlocks(withSpecialized, resolvedBlockStyle, {
      hasExplicitLayoutBlocks,
      showBankRemittance,
      showSignatories,
      showCustomerAcceptance
    });
  }, [
    layoutBlocks,
    quotation?.layout_blocks,
    quotation?.document_type,
    (quotation as any)?.presentation_preset?.layout_blocks,
    resolvedBlockStyle,
    hasExplicitLayoutBlocks,
    showBankRemittance,
    showSignatories,
    showCustomerAcceptance
  ]);

  // Resolve theme accent & unified document theme palette
  const activeThemeKey: QuotationThemeAccent =
    quotation.theme_accent || profile?.theme_accent || 'navy';
  const theme = QUOTATION_THEMES[activeThemeKey] || QUOTATION_THEMES.navy;
  const resolvedCustomThemeColor =
    propCustomThemeColor ||
    quotation.customThemeColor ||
    profile?.customThemeColor ||
    undefined;
  const themePalette = React.useMemo(
    () =>
      resolveDocumentThemePalette(
        activeThemeKey,
        resolvedCustomThemeColor,
        profile?.accent_color
      ),
    [activeThemeKey, resolvedCustomThemeColor, profile?.accent_color]
  );
  const accentColor = themePalette.primaryHex;

  // Resolve presentation controls
  const logoPosition: QuotationLogoPosition =
    quotation.logo_position || profile?.logo_position || 'left';
  const headerLayout: QuotationHeaderLayout =
    quotation.header_layout || profile?.header_layout || 'split';
  const tableDensity: QuotationTableDensity =
    propTableDensity || quotation.table_density || profile?.table_density || (isCompactView ? 'compact' : 'comfortable');
  const tableFontScale: QuotationTableFontScale =
    propTableFontScale || quotation.table_font_scale || profile?.table_font_scale || (tableDensity === 'compact' ? 'compact' : 'standard');

  const fontSizeScale: 'compact' | 'standard' | 'comfortable' | 'large' =
    propFontSizeScale ||
    quotation.fontSizeScale ||
    quotation.font_size_scale ||
    profile?.fontSizeScale ||
    profile?.font_size_scale ||
    (tableFontScale === 'compact' ? 'compact' : tableFontScale === 'prominent' ? 'comfortable' : 'standard') ||
    'standard';

  const typoScale = React.useMemo(() => {
    switch (fontSizeScale) {
      case 'compact':
        return {
          h1: 'text-lg sm:text-xl print:text-lg',
          quoteRef: 'text-sm sm:text-base print:text-sm',
          entityTitle: 'text-xs print:text-[11px]',
          heading: 'text-[9.5px] print:text-[9px]',
          body: 'text-[8.5px] print:text-[8px]',
          sub: 'text-[8px] print:text-[7.5px]',
          micro: 'text-[7.5px] print:text-[7px]',
          rawBase: '8.5px'
        };
      case 'comfortable':
        return {
          h1: 'text-2xl sm:text-[26px] print:text-2xl',
          quoteRef: 'text-lg sm:text-xl print:text-lg',
          entityTitle: 'text-base print:text-sm',
          heading: 'text-[11.5px] print:text-[11px]',
          body: 'text-[10.5px] print:text-[10px]',
          sub: 'text-[9.5px] print:text-[9px]',
          micro: 'text-[9px] print:text-[8.5px]',
          rawBase: '10.5px'
        };
      case 'large':
        return {
          h1: 'text-2xl sm:text-3xl print:text-[26px]',
          quoteRef: 'text-xl sm:text-2xl print:text-xl',
          entityTitle: 'text-lg print:text-base',
          heading: 'text-[12.5px] print:text-[12px]',
          body: 'text-[11.5px] print:text-[11px]',
          sub: 'text-[10.5px] print:text-[10px]',
          micro: 'text-[9.5px] print:text-[9px]',
          rawBase: '11.5px'
        };
      case 'standard':
      default:
        return {
          h1: 'text-xl sm:text-2xl print:text-xl',
          quoteRef: 'text-base sm:text-lg print:text-base',
          entityTitle: 'text-sm print:text-xs',
          heading: 'text-[10.5px] print:text-[10px]',
          body: 'text-[9.5px] print:text-[9px]',
          sub: 'text-[8.5px] print:text-[8px]',
          micro: 'text-[8px] print:text-[7.5px]',
          rawBase: '9.5px'
        };
    }
  }, [fontSizeScale]);


  const resolvedShowBankDetails: boolean =
    quotation.show_bank_details ?? profile?.show_bank_details ?? showBankDetails;
  const resolvedShowCommercialTerms: boolean =
    quotation.show_commercial_terms ?? profile?.show_commercial_terms ?? true;
  const resolvedShowCompanySeal: boolean =
    quotation.show_company_seal ?? profile?.show_company_seal ?? true;

  const activeSelectedSection: StudioSelectedSection = selectedSection !== undefined ? selectedSection : (selectedBlockId as StudioSelectedSection);
  const isHeaderSelected = activeSelectedSection === 'header';
  const isRecipientSelected = activeSelectedSection === 'recipient_info' || activeSelectedSection === 'recipient_meta';
  const isQuoteMetaSelected = activeSelectedSection === 'quote_meta';
  const isTableSelected = activeSelectedSection === 'items_table';
  const isFooterSelected = activeSelectedSection === 'footer';
  const isInteractive = Boolean(onSelectSection || onSelectBlock);
  const canEditCanvasInline = Boolean(isInteractive && inlineQuickEditEnabled && onInlineFieldEdit);

  const resolvedHeaderConfig: QuotationHeaderConfig = React.useMemo(
    () => ({
      ...DEFAULT_HEADER_CONFIG,
      ...(profile?.header_config || {}),
      ...(quotation.header_config || {}),
      ...(propHeaderConfig || {})
    }),
    [profile?.header_config, quotation.header_config, propHeaderConfig]
  );

  // Resolve Sister-Company & Multi-Brand Visual Differentiation Styles
  const resolvedDocumentFontFamily: QuotationDocumentFontFamily =
    propDocumentFontFamily ||
    quotation.documentFontFamily ||
    resolvedHeaderConfig.documentFontFamily ||
    (quotation as any).presentation_preset?.documentFontFamily ||
    'sans';

  const documentFontClass =
    resolvedDocumentFontFamily === 'serif'
      ? 'font-serif'
      : resolvedDocumentFontFamily === 'technical'
      ? 'font-mono'
      : 'font-sans';

  const resolvedTopAccentBarStyle: QuotationTopAccentBarStyle =
    propTopAccentBarStyle ||
    quotation.topAccentBarStyle ||
    resolvedHeaderConfig.topAccentBarStyle ||
    (quotation as any).presentation_preset?.topAccentBarStyle ||
    'thick';

  const resolvedTableHeaderStyle: QuotationSectionHeaderStyle =
    propTableHeaderStyle ||
    quotation.tableHeaderStyle ||
    resolvedHeaderConfig.tableHeaderStyle ||
    (quotation as any).presentation_preset?.tableHeaderStyle ||
    'tinted';

  const resolvedBlockHeaderStyle: QuotationSectionHeaderStyle =
    propBlockHeaderStyle ||
    quotation.blockHeaderStyle ||
    resolvedHeaderConfig.blockHeaderStyle ||
    (quotation as any).presentation_preset?.blockHeaderStyle ||
    'underline';

  const renderTopAccentBar = () => {
    if (resolvedTopAccentBarStyle === 'none') return null;
    if (resolvedTopAccentBarStyle === 'double') {
      return (
        <div className="top-accent-bar absolute top-0 left-0 right-0 w-full print:w-full flex flex-col">
          <div className="h-1.5 w-full" style={{ backgroundColor: accentColor }} />
          <div className="h-0.5 w-full bg-white" />
          <div className="h-0.5 w-full" style={{ backgroundColor: accentColor, opacity: 0.7 }} />
        </div>
      );
    }
    if (resolvedTopAccentBarStyle === 'side_accent') {
      return (
        <div
          className="top-accent-bar absolute top-0 bottom-0 left-0 w-2 h-full"
          style={{ backgroundColor: accentColor }}
        />
      );
    }
    return (
      <div
        className="top-accent-bar absolute top-0 left-0 right-0 h-2 w-full print:w-full"
        style={{ backgroundColor: accentColor }}
      />
    );
  };

  const getBlockHeaderBannerStyle = (
    blockConfig?: QuotationBlockConfig
  ): { className: string; style: React.CSSProperties; iconColor: string; hidden?: boolean } => {
    const effectiveStyle =
      blockConfig?.headerStyleOverride && blockConfig.headerStyleOverride !== 'inherit'
        ? blockConfig.headerStyleOverride
        : resolvedBlockHeaderStyle;

    if (effectiveStyle === 'none') {
      return {
        className: 'hidden',
        style: {},
        iconColor: themePalette.textAccent,
        hidden: true
      };
    }
    if (effectiveStyle === 'solid') {
      return {
        className: 'px-2 py-1 rounded-xs mb-1.5',
        style: { backgroundColor: themePalette.primaryHex, color: '#ffffff' },
        iconColor: '#ffffff'
      };
    }
    if (effectiveStyle === 'tinted') {
      return {
        className: 'px-2 py-1 rounded-xs mb-1.5 border-l-2',
        style: {
          backgroundColor: themePalette.tintStrongBg,
          borderColor: themePalette.primaryHex,
          color: themePalette.textAccent
        },
        iconColor: themePalette.textAccent
      };
    }
    if (effectiveStyle === 'minimal') {
      return {
        className: 'pb-0.5 mb-1',
        style: { color: themePalette.textAccent },
        iconColor: themePalette.textAccent
      };
    }
    // default 'underline'
    return {
      className: 'pb-1 mb-1 border-b border-slate-200',
      style: { color: themePalette.textAccent, borderColor: themePalette.borderTint },
      iconColor: themePalette.textAccent
    };
  };

  const headerBranding = React.useMemo(
    () => resolveHeaderBrandingConfig(resolvedHeaderConfig, quotation, profile),
    [resolvedHeaderConfig, quotation, profile]
  );

  React.useEffect(() => {
    setLogoLoadFailed(false);
  }, [headerBranding.activeLogoUrl]);

  const repeatHeaderOnSubsequentPages = headerBranding.repeatHeaderOnSubsequentPages;

  const resolvedRecipientConfig: QuotationRecipientConfig = React.useMemo(
    () => ({
      ...DEFAULT_RECIPIENT_CONFIG,
      ...(profile?.recipient_config || {}),
      ...(quotation.recipient_config || {}),
      ...(propRecipientConfig || {})
    }),
    [profile?.recipient_config, quotation.recipient_config, propRecipientConfig]
  );


  // Table Density & Dedicated Table Typography Scale
  const isCompact = tableDensity === 'compact';
  const thPad = isCompact ? 'py-1.5' : 'py-2.5';
  const tdPad = isCompact ? 'py-1.5' : 'py-2.5';
  const explicitTableFont = propTableFontScale || quotation.table_font_scale || profile?.table_font_scale;
  const tableTypoScale = React.useMemo(() => {
    if (!explicitTableFont || explicitTableFont === 'inherit') {
      return {
        heading: typoScale.heading,
        body: typoScale.body,
        sub: typoScale.sub,
        micro: typoScale.micro
      };
    }
    switch (explicitTableFont) {
      case 'compact':
      case 'small':
        return {
          heading: 'text-[9.5px] print:text-[9px]',
          body: 'text-[8.5px] print:text-[8px]',
          sub: 'text-[8px] print:text-[7.5px]',
          micro: 'text-[7.5px] print:text-[7px]'
        };
      case 'medium':
      case 'prominent':
        return {
          heading: 'text-[11.5px] print:text-[11px]',
          body: 'text-[10.5px] print:text-[10px]',
          sub: 'text-[9.5px] print:text-[9px]',
          micro: 'text-[8.5px] print:text-[8px]'
        };
      case 'large':
        return {
          heading: 'text-[12.5px] print:text-[12px]',
          body: 'text-[11.5px] print:text-[11px]',
          sub: 'text-[10.5px] print:text-[10px]',
          micro: 'text-[9.5px] print:text-[9px]'
        };
      case 'standard':
      default:
        return {
          heading: 'text-[10.5px] print:text-[10px]',
          body: 'text-[9.5px] print:text-[9px]',
          sub: 'text-[8.5px] print:text-[8px]',
          micro: 'text-[8px] print:text-[7.5px]'
        };
    }
  }, [explicitTableFont, typoScale]);

  const tableFontSize = tableTypoScale.body;
  const tableHeadingSize = tableTypoScale.heading;
  const tableSubSize = tableTypoScale.sub;
  const tableMicroSize = tableTypoScale.micro;

  const showAmountInWords =
    quotation.showAmountInWords ??
    quotation.show_amount_in_words ??
    quotation.amount_in_words_enabled ??
    propVisibleColumns?.showAmountInWords ??
    profile?.showAmountInWords ??
    profile?.amount_in_words_enabled ??
    true;
  const amountInWordsEnabled = showAmountInWords;
  const customerAcceptanceEnabled =
    quotation.customer_acceptance_enabled ?? profile?.customer_acceptance_enabled ?? true;
  const signatoryType: 'single' | 'dual' | 'stamp_only' | 'none' =
    quotation.signatory_type ||
    quotation.signatory_mode ||
    profile?.signatory_type ||
    (quotation.signatories && quotation.signatories.length > 1 ? 'dual' : 'single');
  const signatureStyle: QuotationSignatureStyle =
    quotation.signature_style || profile?.signature_style || 'script';

  // Helper formatting numbers
  const formatCurrency = (val?: number) => {
    const num = Number(val) || 0;
    return `${currency} ${num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      if (isNaN(d.getTime())) return isoString;
      return d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return isoString;
    }
  };

  const effectiveIssueDateIso = (quotation.issue_date || quotation.created_at || '').trim();

  // Unified validity date: ensures Offer Details and Commercial Terms always show the exact same Valid Until date
  const resolvedValidUntilIso = React.useMemo(() => {
    const rawValid = (quotation.valid_until || '').trim();
    const rawCreated = (quotation.issue_date || quotation.created_at || '').trim();
    const vDays = Number(quotation.validity_days ?? profile?.default_validity_days ?? 30);
    const validFormatted = rawValid ? formatDate(rawValid) : '';
    const createdFormatted = rawCreated ? formatDate(rawCreated) : '';

    if (rawValid && (!createdFormatted || validFormatted !== createdFormatted || vDays <= 0)) {
      return rawValid;
    }
    const baseDate = new Date(rawCreated || rawValid || Date.now());
    if (!isNaN(baseDate.getTime()) && Number.isFinite(vDays) && vDays > 0) {
      baseDate.setDate(baseDate.getDate() + vDays);
      return baseDate.toISOString();
    }
    return rawValid;
  }, [quotation.valid_until, quotation.issue_date, quotation.created_at, quotation.validity_days, profile?.default_validity_days]);

  // Determine active columns & technical attributes config
  const columnConfig: QuotationPresetColumns = React.useMemo(
    () => propColumnConfig || propVisibleColumns || quotation.visible_columns || EMPTY_VISIBLE_COLUMNS,
    [propColumnConfig, propVisibleColumns, quotation.visible_columns]
  );
  const visibleColumns: QuotationPresetColumns = columnConfig;
  const showBrand = columnConfig.brand ?? true;
  const showModel = columnConfig.model ?? true;
  const showOrigin = columnConfig.origin ?? true;
  const showAvailability = columnConfig.availability ?? true;
  const documentType = quotation.document_type || 'quotation';
  const isDeliveryNote = documentType === 'delivery_note';
  const isPurchaseOrder = documentType === 'purchase_order';
  const isReceiptVoucher = documentType === 'receipt';
  const isPaymentVoucher = documentType === 'payment_voucher';
  const isMaterialReturnNote =
    documentType === 'material_return_note' || (documentType as string) === 'material_return';
  const isDebitNote = documentType === 'debit_note';
  const deliveryMeta = quotation.delivery_metadata;
  const poMeta = quotation.purchase_order_metadata;
  const receiptMeta = quotation.receipt_metadata;
  const pvMeta = quotation.payment_voucher_metadata;
  const returnMeta = quotation.vendor_return_metadata;

  const tableColLayout = React.useMemo(
    () => resolveTableColumnLayout(columnConfig, rawLineItems),
    [columnConfig, rawLineItems]
  );
  const showUnitPrice =
    isDeliveryNote || isMaterialReturnNote ? false : tableColLayout.showUnitPrice;
  const showUom = tableColLayout.showUom;
  const showLineTotal =
    isDeliveryNote || isMaterialReturnNote ? false : tableColLayout.showLineTotal;
  const showItemAttributes = tableColLayout.showItemAttributes;
  const showLineItemImages = tableColLayout.showLineItemImages;
  const lineItemImageLayout = tableColLayout.lineItemImageLayout;
  const lineItemImageColumnPosition = tableColLayout.lineItemImageColumnPosition;
  const lineItemImageSize = tableColLayout.lineItemImageSize;
  const showImageColumn = tableColLayout.showImageColumn;
  const lineItemImagePx = tableColLayout.lineItemImagePx;
  const lineItemImageAspectRatio = columnConfig.lineItemImageAspectRatio || '1:1';
  const lineItemImageObjectFit = columnConfig.lineItemImageObjectFit || 'contain';
  const lineItemImageBgFill = columnConfig.lineItemImageBgFill || 'transparent';
  const lineItemImageFrame = columnConfig.lineItemImageFrame || 'card';
  const bomSubComponentImageMode = columnConfig.bomSubComponentImageMode || 'small';
  const showBomSubComponentAttributes = columnConfig.showBomSubComponentAttributes !== false;
  const photoScheduleColumns = columnConfig.photoScheduleColumns || 2;
  const photoScheduleNewPage = Boolean(columnConfig.photoScheduleNewPage);
  const attributeDisplayFormat = columnConfig.attributeDisplayFormat || 'grid_2col_balanced';
  const hiddenAttributeKeys: string[] = columnConfig.hiddenAttributeKeys || EMPTY_STRING_ARRAY;

  // Dynamic Table Column Geometry & Predictable Allocation
  const colWidths = React.useMemo(() => {
    return {
      sl: { className: 'w-10' },
      desc: { className: 'w-auto' },
      brand: { className: 'w-20' },
      model: { className: 'w-20' },
      origin: { className: 'w-20' },
      delivery: { className: 'w-20' },
      qty: { className: 'w-14' },
      uom: { className: 'w-24' },
      unit: { className: 'w-24' },
      unitPrice: { className: 'w-28' },
      total: { className: 'w-28' }
    };
  }, []);

  // Resolve sender info from preset/header override first (Sister-Company support), then profile, then quotation.sender_snapshot
  const senderEntityName =
    (resolvedHeaderConfig.companyNameOverride && resolvedHeaderConfig.companyNameOverride.trim()) ||
    (quotation.companyNameOverride && quotation.companyNameOverride.trim()) ||
    ((quotation as any).presentation_preset?.companyNameOverride &&
      String((quotation as any).presentation_preset.companyNameOverride).trim()) ||
    profile?.legal_entity_name ||
    (profile as any)?.company_name ||
    quotation.sender_snapshot?.entity_name ||
    'Commercial Entity';
  const senderTrn =
    profile?.trn ||
    (profile as any)?.trn_vat_number ||
    quotation.sender_snapshot?.trn;
  const senderAddress =
    (profile as any)?.registered_address ||
    [
      profile?.address_line_1 || quotation.sender_snapshot?.address,
      profile?.address_line_2,
      profile?.city,
      profile?.country
    ]
      .filter(Boolean)
      .join(', ');
  const senderPhone = profile?.phone || quotation.sender_snapshot?.phone;
  const senderEmail = profile?.email || quotation.sender_snapshot?.email;
  const senderWebsite = profile?.website;

  // Bank account selection: prefer explicitly applied on quotation / selectedBank, then by remittanceBankId, then profile default, then first profile account
  const rawBank: any =
    propBankAccount ||
    quotation.selectedBank ||
    quotation.selected_bank ||
    propFooterConfig?.selectedBank ||
    (quotation.remittanceBankId || propFooterConfig?.remittanceBankId || quotation.remittance_bank_id
      ? profile?.bank_accounts?.find(
          (b) => b.id === (quotation.remittanceBankId || propFooterConfig?.remittanceBankId || quotation.remittance_bank_id)
        ) ||
        (profile as any)?.bankAccounts?.find(
          (b: any) => b.id === (quotation.remittanceBankId || propFooterConfig?.remittanceBankId || quotation.remittance_bank_id)
        )
      : undefined) ||
    quotation.applied_bank_account ||
    profile?.bank_accounts?.find((b) => b.is_default || (b as any).isDefault) ||
    profile?.bank_accounts?.[0] ||
    (profile as any)?.bankAccounts?.find((b: any) => b.isDefault || b.is_default) ||
    (profile as any)?.bankAccounts?.[0];

  const resolvedBank = React.useMemo(() => {
    if (!rawBank) return undefined;
    const bName = (rawBank.bankName || rawBank.bank_name || '').trim();
    const bAcctNo = (rawBank.accountNumber || rawBank.account_number || '').trim();
    const bIban = (rawBank.iban || '').trim();
    const bSwift = (rawBank.swiftCode || rawBank.swift_bic || rawBank.swift_code || '').trim();
    const bBranch = (rawBank.branchName || rawBank.branch_address || '').trim();
    const bBeneficiary = (
      rawBank.beneficiaryName ||
      rawBank.account_name ||
      rawBank.account_title ||
      profile?.legal_entity_name ||
      (profile as any)?.company_legal_name ||
      senderEntityName ||
      ''
    ).trim();

    if (!bName && !bAcctNo && !bIban && !bSwift) return undefined;

    return {
      bankName: bName || 'Corporate Bank',
      beneficiaryName: bBeneficiary || 'Account Holder',
      accountNumber: bAcctNo,
      iban: bIban,
      swiftCode: bSwift,
      branchName: bBranch,
      currency: rawBank.currency || currency || 'AED'
    };
  }, [rawBank, profile, senderEntityName, currency]);

  const bankAccount: DocumentProfileBankAccount | undefined = rawBank;
  const rawEnquiryRefCandidate =
    (enquiry as any)?.customer_reference_code ||
    (enquiry?.sn ? `ENQ-${String(enquiry.sn).padStart(4, '0')}` : '') ||
    (!isSyntheticInternalId((enquiry as any)?.quote_ref_no) ? (enquiry as any)?.quote_ref_no : '') ||
    (!isSyntheticInternalId(enquiry?.enquiry_number) ? enquiry?.enquiry_number : '') ||
    (!isSyntheticInternalId(enquiry?.reference) ? enquiry?.reference : '') ||
    (!isSyntheticInternalId(quotation.enquiry_id) ? quotation.enquiry_id : '') ||
    (!isSyntheticInternalId(enquiry?.id) ? enquiry?.id : '') ||
    quotation.enquiry_id ||
    enquiry?.id ||
    '';
  const enquiryRef = formatCleanDocumentEnquiryRef(
    rawEnquiryRefCandidate,
    quotation.document_type,
    poMeta?.requisition_ref ||
      pvMeta?.vendor_invoice_no ||
      returnMeta?.original_po_ref ||
      receiptMeta?.settlement_for_ref ||
      quotation.enquiry_id ||
      enquiry?.id
  );
  const expandRepNameOrInitials = (val?: string | null): string => {
    if (!val) return '';
    const trimmed = val.trim();
    if (!trimmed) return '';
    const upper = trimmed.toUpperCase();
    if (Array.isArray(salespersons) && salespersons.length > 0) {
      const sp = salespersons.find(
        (s) =>
          s.id === trimmed ||
          s.uid === trimmed ||
          (s.initials && s.initials.trim().toUpperCase() === upper) ||
          (s.full_name && s.full_name.trim().toUpperCase() === upper) ||
          (s.name && s.name.trim().toUpperCase() === upper)
      );
      if (sp) return sp.full_name || sp.name || sp.displayName || trimmed;
    }
    const KNOWN_MAP: Record<string, string> = {
      NS: 'Nitin Srivastava',
      SAS: 'Syed Ameer Sibuma',
      SA: 'Syed Ameer Sibuma',
      SS: 'Syed Ameer Sibuma'
    };
    if (KNOWN_MAP[upper]) return KNOWN_MAP[upper];
    return trimmed;
  };

  const resolvedEnquirySalesRep = expandRepNameOrInitials(
    salesRepName ||
      enquiry?.assigned_salesperson ||
      enquiry?.assignedSalesperson ||
      enquiry?.sales_representative ||
      enquiry?.salesperson ||
      enquiry?.sales_person ||
      enquiry?.assigned_to
  );

  const rawPreparedBy = expandRepNameOrInitials(quotation.prepared_by || (quotation as any)?.salesperson_name);
  const loggedInNamesLower = [user?.displayName, user?.name, (user as any)?.full_name]
    .filter(Boolean)
    .map((s) => String(s).trim().toLowerCase());

  const omittedFields = quotation.omitted_fields || EMPTY_OMITTED_FIELDS;

  const tokenContext = React.useMemo<QuotationTokenContext>(() => {
    const docType = quotation.document_type || 'quotation';
    const pvAllocSum = Array.isArray(quotation.payment_voucher_metadata?.allocated_bills)
      ? quotation.payment_voucher_metadata!.allocated_bills!.reduce(
          (sum, b) => sum + (Number(b.paid_this_voucher) || 0),
          0
        )
      : 0;
    const resolvedGrandTotal =
      quotation?.financial_totals?.grand_total ?? quotation?.grand_total ?? 0;
    const effectiveWordsAmount =
      docType === 'receipt'
        ? Number(quotation.receipt_metadata?.amount_received ?? resolvedGrandTotal)
        : docType === 'payment_voucher'
        ? Number(
            quotation.payment_voucher_metadata?.amount_paid ||
              pvAllocSum ||
              resolvedGrandTotal
          )
        : Number(resolvedGrandTotal);

    const baseCtx: QuotationTokenContext = {
      quotation,
      enquiry,
      profile,
      company: (quotation as any)?._resolved_company || undefined,
      contact: (quotation as any)?._resolved_contact || undefined,
      omittedFields: quotation.omitted_fields,
      activeBank: resolvedBank || undefined,
      amountInWordsText: amountToWords(effectiveWordsAmount, currency)
    };

    const baseMap = buildQuotationTokenMap(baseCtx);
    const dynamicTagMap = (quotation as any)?.dynamic_tag_map as Record<string, string> | undefined;
    const mergedMap: Record<string, string> = { ...baseMap };

    if (dynamicTagMap && typeof dynamicTagMap === 'object') {
      for (const [k, v] of Object.entries(dynamicTagMap)) {
        const cleanKey = k.replace(/^@/, '').trim();
        if (typeof v === 'string' && v.trim() !== '' && !/^\s*@[a-zA-Z_]/.test(v)) {
          mergedMap[cleanKey] = v;
        }
      }
    }

    // Populate common aliases on mergedMap so resolveQuotationTokens & interpolateDocumentDynamicTags resolve all variants
    if (mergedMap.contact_person && !mergedMap.contact_name) {
      mergedMap.contact_name = mergedMap.contact_person;
    }
    if (mergedMap.contact_designation && !mergedMap.designation) {
      mergedMap.designation = mergedMap.contact_designation;
    }
    if (mergedMap.client_phone && !mergedMap.phone) {
      mergedMap.phone = mergedMap.client_phone;
    }
    if (mergedMap.client_email && !mergedMap.email) {
      mergedMap.email = mergedMap.client_email;
    }
    if (mergedMap.client_address && !mergedMap.address) {
      mergedMap.address = mergedMap.client_address;
    }
    if (mergedMap.client_trn && !mergedMap.trn) {
      mergedMap.trn = mergedMap.client_trn;
    }

    return {
      ...baseCtx,
      _cachedTokenMap: mergedMap
    };
  }, [quotation, enquiry, profile, resolvedBank, currency]);

  const rawSalesRepCandidate =
    rawPreparedBy &&
    resolvedEnquirySalesRep &&
    loggedInNamesLower.includes(rawPreparedBy.toLowerCase()) &&
    !loggedInNamesLower.includes(resolvedEnquirySalesRep.toLowerCase())
      ? resolvedEnquirySalesRep
      : rawPreparedBy || resolvedEnquirySalesRep || user?.displayName || '';
  const resolvedSalesRep =
    resolveQuotationTokens(
      interpolateDocumentDynamicTags(rawSalesRepCandidate, tokenContext._cachedTokenMap),
      tokenContext
    ).trim() || rawSalesRepCandidate;

  const cleanResolvedRecipientField = (
    rawVal?: string | null,
    fieldKind?: 'trn' | 'phone' | 'email' | 'address' | 'contact' | 'entity'
  ): string => {
    if (!rawVal) return '';
    const preInterpolated = interpolateDocumentDynamicTags(
      String(rawVal),
      tokenContext._cachedTokenMap
    );
    let resolved = resolveQuotationTokens(preInterpolated, tokenContext).trim();
    if (!resolved || resolved === '—' || resolved.toLowerCase() === 'not registered') {
      return '';
    }
    if (fieldKind === 'trn') {
      resolved = resolved
        .replace(/^(?:tax\s*id\s*\/?\s*trn|trn|vat\s*no\.?|tax\s*id)\s*[:\-–—]?\s*/i, '')
        .trim();
    } else if (fieldKind === 'contact') {
      resolved = resolved.replace(/^(?:attn|attention(?:\s+to)?)\s*[:\-–—]?\s*/i, '').trim();
    } else if (fieldKind === 'phone') {
      resolved = resolved.replace(/^(?:tel|phone|mob|mobile)\s*[:\-–—]?\s*/i, '').trim();
    } else if (fieldKind === 'email') {
      resolved = resolved.replace(/^(?:email|e-mail)\s*[:\-–—]?\s*/i, '').trim();
    }
    // Strip any remaining unresolved @tag tokens while preserving surrounding delimiters like '(' and valid email addresses
    resolved = resolved
      .replace(/(^|[\s(\[{"'‘“_\-/.,:;])@[a-zA-Z_][a-zA-Z0-9_]*/g, '$1')
      .replace(/\(\s*\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      !resolved ||
      resolved === '—' ||
      resolved.toLowerCase() === 'not registered' ||
      /^[,•\-:;.\s]+$/.test(resolved)
    ) {
      return '';
    }
    return resolved;
  };

  // Resolved B2B Client Details (with universal @tag resolution & empty auto-hide cleaning)
  const rawClientEntityName =
    quotation.client_snapshot?.entity_name ||
    tokenContext._cachedTokenMap?.client_name ||
    enquiry?.company_name ||
    enquiry?.client_company ||
    'Client Name / Unspecified';
  const clientEntityName =
    cleanResolvedRecipientField(rawClientEntityName, 'entity') ||
    cleanResolvedRecipientField(tokenContext._cachedTokenMap?.client_name, 'entity') ||
    'Client Name / Unspecified';

  const rawClientContactPerson =
    quotation.client_contact_person ||
    quotation.client_snapshot?.client_contact_person ||
    quotation.client_snapshot?.contact_person ||
    tokenContext._cachedTokenMap?.contact_person ||
    enquiry?.contact_person_name ||
    (enquiry as any)?.contact_name ||
    enquiry?.concerned_person ||
    '';
  const clientContactPerson =
    cleanResolvedRecipientField(rawClientContactPerson, 'contact') ||
    cleanResolvedRecipientField(tokenContext._cachedTokenMap?.contact_person, 'contact');

  const rawCity =
    quotation.client_snapshot?.city ||
    (enquiry as any)?.city ||
    '';
  const rawCountry =
    quotation.client_snapshot?.country ||
    (enquiry as any)?.country ||
    '';
  const combinedCityCountry = combineCityCountry(
    resolveQuotationTokens(rawCity, tokenContext),
    resolveQuotationTokens(rawCountry, tokenContext)
  );

  const rawClientAddress =
    quotation.client_address ||
    quotation.client_snapshot?.client_address ||
    quotation.client_snapshot?.address ||
    tokenContext._cachedTokenMap?.client_address ||
    '';
  const resolvedRawAddress =
    cleanResolvedRecipientField(rawClientAddress, 'address') ||
    cleanResolvedRecipientField(tokenContext._cachedTokenMap?.client_address, 'address');
  const clientAddress = resolvedRawAddress || combinedCityCountry || '';

  const rawClientTrn =
    quotation.client_trn ||
    quotation.client_snapshot?.client_trn ||
    quotation.client_snapshot?.trn ||
    tokenContext._cachedTokenMap?.client_trn ||
    (enquiry as any)?.client_trn ||
    (enquiry as any)?.trn ||
    '';
  const clientTrn =
    cleanResolvedRecipientField(rawClientTrn, 'trn') ||
    cleanResolvedRecipientField(tokenContext._cachedTokenMap?.client_trn, 'trn');

  const rawClientPhone =
    quotation.client_phone ||
    quotation.client_snapshot?.client_phone ||
    quotation.client_snapshot?.phone ||
    tokenContext._cachedTokenMap?.client_phone ||
    (enquiry as any)?.contact_phone ||
    (enquiry as any)?.phone ||
    '';
  const clientPhone =
    cleanResolvedRecipientField(rawClientPhone, 'phone') ||
    cleanResolvedRecipientField(tokenContext._cachedTokenMap?.client_phone, 'phone');

  const rawClientEmail =
    quotation.client_email ||
    quotation.client_snapshot?.client_email ||
    quotation.client_snapshot?.email ||
    tokenContext._cachedTokenMap?.client_email ||
    (enquiry as any)?.contact_email ||
    (enquiry as any)?.email ||
    '';
  const clientEmail =
    cleanResolvedRecipientField(rawClientEmail, 'email') ||
    cleanResolvedRecipientField(tokenContext._cachedTokenMap?.client_email, 'email');

  // Resolved Signatories for executive signatory block
  const resolvedSignatories = React.useMemo(() => {
    const list: Array<{
      name: string;
      title: string;
      signature_url?: string;
      opening_line?: string;
      closing_salutation?: string;
      phone_prefix?: string;
      phone?: string;
      email_prefix?: string;
      email?: string;
      show_stamp_or_signature?: boolean;
    }> = [];

    // Helper to detect unpopulated or initial-only values (e.g. "SS", "PV", or <= 3 chars all uppercase)
    const isUnsetOrInitials = (val?: string | null): boolean => {
      if (!val) return true;
      const trimmed = val.trim();
      return !trimmed || trimmed === 'SS' || (trimmed.length <= 3 && trimmed === trimmed.toUpperCase());
    };

    const rawPName = expandRepNameOrInitials(
      resolveQuotationTokens(
        signatoryName ||
          quotation.primary_signatory_name ||
          quotation.signatories?.[0]?.name ||
          (quotation as any)?.presentation_preset?.primary_signatory_name,
        tokenContext
      )
    );

    let pName = rawPName;

    // If unset or initials only, resolve via 5-tier fallback hierarchy (expanding initials first!)
    if (isUnsetOrInitials(pName)) {
      const candidates = [
        resolvedEnquirySalesRep,
        salesRepName,
        enquiry?.sales_representative,
        enquiry?.salesperson,
        enquiry?.assignedSalesperson,
        enquiry?.sales_person,
        (quotation as any)?.salesperson_name,
        (quotation as any)?.assigned_to_name,
        profile?.primary_signatory_name,
        user?.displayName,
        user?.name
      ].map((c) => expandRepNameOrInitials(c));

      const match = candidates.find((c) => !isUnsetOrInitials(c));
      pName = match ? match.trim() : (senderEntityName ? `${senderEntityName} Authorized Signatory` : 'Authorized Signatory');
    }

    const pTitle =
      resolveQuotationTokens(
        signatoryTitle ||
          quotation.primary_signatory_title ||
          quotation.signatories?.[0]?.designation ||
          profile?.primary_signatory_title,
        tokenContext
      ).trim() || 'Authorized Representative';
    const sig0 = quotation.signatories?.[0];
    const pUrl = sig0?.signature_url;

    list.push({
      name: pName || 'Authorized Signatory',
      title: pTitle,
      signature_url: pUrl,
      opening_line: sig0?.opening_line ?? resolvedFooterConfig.primaryOpeningLine,
      closing_salutation: sig0?.closing_salutation ?? resolvedFooterConfig.primaryClosingSalutation,
      phone_prefix: sig0?.phone_prefix ?? resolvedFooterConfig.primaryPhonePrefix,
      phone: sig0?.phone ?? resolvedFooterConfig.signatoryPhone,
      email_prefix: sig0?.email_prefix ?? resolvedFooterConfig.primaryEmailPrefix,
      email: sig0?.email ?? resolvedFooterConfig.signatoryEmail,
      show_stamp_or_signature:
        sig0?.show_stamp_or_signature !== undefined
          ? sig0.show_stamp_or_signature
          : resolvedFooterConfig.primaryShowStampOrSignature
    });

    if (signatoryType === 'dual') {
      const sig1 = quotation.signatories?.[1];
      const sName =
        resolveQuotationTokens(
          quotation.secondary_signatory_name ||
            sig1?.name ||
            profile?.secondary_signatory_name,
          tokenContext
        ).trim() || 'Authorized Director';
      const sTitle =
        resolveQuotationTokens(
          quotation.secondary_signatory_title ||
            sig1?.designation ||
            profile?.secondary_signatory_title,
          tokenContext
        ).trim() || 'Commercial Approver';
      const sUrl = sig1?.signature_url || resolvedFooterConfig.secondarySignatureImageUrl;
      list.push({
        name: sName,
        title: sTitle,
        signature_url: sUrl,
        opening_line: sig1?.opening_line ?? resolvedFooterConfig.secondaryOpeningLine,
        closing_salutation: sig1?.closing_salutation ?? resolvedFooterConfig.secondaryClosingSalutation,
        phone_prefix: sig1?.phone_prefix ?? resolvedFooterConfig.secondaryPhonePrefix,
        phone: sig1?.phone ?? resolvedFooterConfig.secondarySignatoryPhone,
        email_prefix: sig1?.email_prefix ?? resolvedFooterConfig.secondaryEmailPrefix,
        email: sig1?.email ?? resolvedFooterConfig.secondarySignatoryEmail,
        show_stamp_or_signature:
          sig1?.show_stamp_or_signature !== undefined
            ? sig1.show_stamp_or_signature
            : resolvedFooterConfig.secondaryShowStampOrSignature
      });
    }
    return list;
  }, [
    signatoryName,
    signatoryTitle,
    salesRepName,
    enquiry?.sales_representative,
    enquiry?.salesperson,
    enquiry?.assignedSalesperson,
    enquiry?.sales_person,
    user?.displayName,
    user?.name,
    quotation.primary_signatory_name,
    quotation.primary_signatory_title,
    quotation.secondary_signatory_name,
    quotation.secondary_signatory_title,
    quotation.signatories,
    (quotation as any)?.salesperson_name,
    (quotation as any)?.assigned_to_name,
    profile?.primary_signatory_name,
    profile?.primary_signatory_title,
    profile?.secondary_signatory_name,
    profile?.secondary_signatory_title,
    senderEntityName,
    signatoryType,
    tokenContext
  ]);

  // Compact / Logo-Only running header rendered on Page 2+, overridden Page 1, or non-full-bleed Annex sheets
  const renderCompactRunningHeader = (
    pageNumber: number | null | undefined = 2,
    total = 2,
    extraClass = '',
    effectiveOverride?: ResolvedEffectivePageHeader,
    options?: {
      variant?: 'body' | 'annex';
      annexTitle?: string;
    }
  ) => {
    const isAnnexVariant = options?.variant === 'annex';
    const resolvedMode: EffectivePageHeaderMode =
      effectiveOverride?.mode ??
      (!repeatHeaderOnSubsequentPages
        ? 'none'
        : headerBranding.continuationHeaderMode);

    if (resolvedMode === 'none') {
      return null;
    }

    const quoteRef = quotation.formatted_quote_ref || quotation.quote_number || 'QT-DRAFT';
    const subjectText = resolveQuotationTokens(
      (quotation.subject || enquiry?.subject || '').trim(),
      tokenContext
    );
    const contLogoHeight = headerBranding.continuationLogoHeightPx || 20;
    const dividerClass =
      isAnnexVariant || headerBranding.showContinuationDivider
        ? 'border-b border-slate-200 pb-1.5'
        : 'pb-1';

    const showLogo =
      effectiveOverride !== undefined
        ? effectiveOverride.showLogo
        : resolvedMode === 'logo_only'
        ? Boolean(headerBranding.activeLogoUrl)
        : headerBranding.includeMiniLogoOnContinuation;
    const showCompanyName =
      effectiveOverride !== undefined
        ? effectiveOverride.showCompanyName
        : headerBranding.showCompanyNameOnContinuation;
    const hasValidPageNumber =
      effectiveOverride !== undefined
        ? effectiveOverride.canRenderPageNumber
        : headerBranding.showPageNumberOnContinuation &&
          footerPresentation.showPageNumbers &&
          typeof pageNumber === 'number' &&
          pageNumber > 0 &&
          total > 0;

    const rightText =
      effectiveOverride !== undefined
        ? effectiveOverride.rightMetadataText
        : (() => {
            if (resolvedMode === 'logo_only') {
              return hasValidPageNumber ? `Page ${pageNumber} of ${total}` : '';
            }
            const tokens: string[] = [];
            if (!isAnnexVariant) tokens.push(formatDate(quotation.created_at));
            if (isAnnexVariant || headerBranding.showQuoteRefOnContinuation) {
              tokens.push(quoteRef);
            }
            if (hasValidPageNumber) {
              tokens.push(`Page ${pageNumber} of ${total}`);
            }
            return tokens.join(' • ');
          })();

    if (resolvedMode === 'logo_only') {
      return (
        <div
          className={`compact-running-header flex justify-between items-center gap-3 ${dividerClass} ${
            isAnnexVariant ? 'mb-2' : 'mb-3'
          } w-full bg-white ${extraClass}`}
          style={{ minHeight: `${Math.max(24, contLogoHeight + 6)}px` }}
        >
          <div className="flex items-center flex-shrink-0">
            {showLogo && headerBranding.activeLogoUrl && !logoLoadFailed && (
              <img
                src={headerBranding.activeLogoUrl}
                alt={senderEntityName || ''}
                style={{ height: `${contLogoHeight}px`, maxWidth: '160px' }}
                className="w-auto object-contain flex-shrink-0"
                onError={() => setLogoLoadFailed(true)}
              />
            )}
          </div>
          {effectiveOverride?.customTitle ? (
            <div className={`${typoScale.sub} text-slate-600 font-medium truncate min-w-0 flex-1 text-center px-2`}>
              {effectiveOverride.customTitle}
            </div>
          ) : null}
          {rightText && (
            <div
              className={`${typoScale.micro} text-slate-500 font-mono text-right min-w-0 truncate ${
                effectiveOverride?.customTitle ? 'max-w-[44%]' : 'max-w-[60%]'
              }`}
              title={rightText}
            >
              {rightText}
            </div>
          )}
        </div>
      );
    }

    const centerText = effectiveOverride?.customTitle
      ? effectiveOverride.customTitle
      : isAnnexVariant
      ? options?.annexTitle || ''
      : headerBranding.showSubjectOnContinuation && subjectText
      ? subjectText
      : '';

    return (
      <div
        className={`compact-running-header flex justify-between items-center gap-3 ${dividerClass} ${
          isAnnexVariant ? 'mb-2' : 'mb-3'
        } w-full bg-white ${extraClass}`}
        style={{ minHeight: `${Math.max(26, contLogoHeight + 6)}px` }}
      >
        {/* Left: Mini Logo + Company Legal/Short Name */}
        <div className={`flex items-center flex-shrink-0 min-w-0 ${isAnnexVariant ? 'max-w-[34%]' : 'max-w-[36%]'}`}>
          {showLogo && headerBranding.activeLogoUrl && !logoLoadFailed && (
            <img
              src={headerBranding.activeLogoUrl}
              alt=""
              style={{
                height: `${contLogoHeight}px`,
                maxWidth: isAnnexVariant ? '110px' : '130px'
              }}
              className="w-auto object-contain mr-2 flex-shrink-0"
              onError={() => setLogoLoadFailed(true)}
            />
          )}
          {showCompanyName && (
            <div className={`${typoScale.sub} font-bold text-slate-800 tracking-tight uppercase truncate min-w-0`}>
              {senderEntityName || 'Company'}
            </div>
          )}
        </div>

        {/* Middle: Custom Title / Annex Title / Project Subject */}
        {centerText ? (
          <div
            className={
              isAnnexVariant
                ? `${typoScale.sub} font-bold uppercase tracking-wide truncate min-w-0 flex-1 text-center px-2`
                : `${typoScale.sub} text-slate-600 font-medium truncate min-w-0 flex-1 text-center px-2`
            }
            style={isAnnexVariant ? { color: accentColor } : undefined}
            title={centerText}
          >
            {centerText}
          </div>
        ) : null}

        {/* Right: Date, Quote Ref, Page indicator or Custom Right Metadata */}
        <div
          className={`${typoScale.micro} text-slate-500 font-mono text-right min-w-0 truncate ${
            centerText ? 'max-w-[42%]' : 'max-w-[58%]'
          }`}
          title={rightText}
        >
          {rightText}
        </div>
      </div>
    );
  };

  const footerPresentation = React.useMemo(
    () => resolveFooterPresentation(resolvedFooterConfig, senderEntityName),
    [resolvedFooterConfig, senderEntityName]
  );

  // Reusable micro-footer watermark helper
  const renderFooter = (pageNumber: number | null | undefined, totalPages: number) => {
    const hAlign = footerPresentation.footerHorizontalAlign;
    const vAlign = footerPresentation.footerVerticalAlign;
    const vAlignClass =
      vAlign === 'top' ? 'items-start' : vAlign === 'bottom' ? 'items-end' : 'items-center';
    const layoutClass =
      hAlign === 'center'
        ? `flex flex-col items-center text-center gap-1`
        : hAlign === 'left'
        ? `flex flex-col items-start text-left gap-1`
        : hAlign === 'right'
        ? `flex flex-col items-end text-right gap-1`
        : `flex flex-col sm:flex-row justify-between ${vAlignClass} print:flex-row print:justify-between`;

    const showRevInDoc =
      resolvedRecipientConfig?.showRevisionBadge !== false &&
      resolvedRecipientConfig?.revisionSuffixMode !== 'hidden';
    const revBadgeLabel =
      (resolvedRecipientConfig?.revisionBadgeTextOverride || '').trim() ||
      `Rev ${resolveRevisionNumber(quotation.revision_number)}`;
    const showStatusInDoc = resolvedRecipientConfig?.showOfferStatus !== false;
    const statusLabel =
      (resolvedRecipientConfig?.statusTextOverride || '').trim() ||
      String(quotation.status || 'Draft').toUpperCase();

    const metaTokens: React.ReactNode[] = [];
    if (footerPresentation.showSystemTagline && footerPresentation.systemTaglineText) {
      metaTokens.push(<span key="tagline">{footerPresentation.systemTaglineText}</span>);
    }
    if (footerPresentation.showReferenceInFooter) {
      metaTokens.push(
        <span key="ref" className="font-mono font-medium text-slate-500">
          Ref: {quotation.formatted_quote_ref || quotation.quote_number}
        </span>
      );
      if (showRevInDoc) {
        metaTokens.push(<span key="rev">{revBadgeLabel}</span>);
      }
      if (showStatusInDoc) {
        metaTokens.push(
          <span key="status" className="font-semibold uppercase text-slate-500">
            {statusLabel}
          </span>
        );
      }
      if (enquiryRef && enquiryRef !== 'Direct Commercial Offer') {
        metaTokens.push(<span key="enq">Enq: {enquiryRef}</span>);
      }
    }
    if (footerPresentation.showIssueDateInFooter) {
      metaTokens.push(<span key="date">Date: {formatDate(quotation.created_at)}</span>);
    }
    if (
      footerPresentation.showPageNumbers &&
      typeof pageNumber === 'number' &&
      pageNumber > 0 &&
      totalPages > 0
    ) {
      metaTokens.push(
        <span key="page" className={`font-mono ${typoScale.sub} text-slate-500`}>
          Page {pageNumber} of {totalPages}
        </span>
      );
    }
    footerPresentation.customFooterPills.forEach((pill, pIdx) => {
      metaTokens.push(
        <span key={`custom_pill_${pIdx}`} className="font-medium text-slate-500">
          {renderResolvedQuotationText(pill, tokenContext)}
        </span>
      );
    });

    const footerCardFmt = resolvedRecipientConfig.elementStyles?.['footer_card']
      ? applyTextFormatStyle(resolvedRecipientConfig.elementStyles['footer_card'])
      : { className: '', style: {} as React.CSSProperties };

    return (
      <footer
        className={`document-print-footer quotation-page-footer mt-auto pt-2 border-t border-slate-200 bg-white ${typoScale.sub} break-inside-avoid page-break-inside-avoid w-full print:mt-auto print:border-t print:border-slate-200 relative z-10 group transition-all duration-150 rounded-lg quotation-structural-section ${
          isInteractive ? 'cursor-pointer' : ''
        } ${
          isFooterSelected
            ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0 print:outline-none !print:outline-none print:shadow-none !print:shadow-none'
            : isInteractive
            ? 'hover:ring-1 hover:ring-blue-300 print:ring-0 !print:ring-0 print:outline-none !print:outline-none'
            : ''
        } ${footerCardFmt.className}`}
        onClick={
          isInteractive
            ? (e) => {
                e.stopPropagation();
                onSelectSection?.('footer', 'footer_card');
                onSelectBlock?.('footer' as any);
              }
            : undefined
        }
        style={{
          width: '100%',
          maxWidth: '100%',
          marginTop: 'auto',
          position: 'relative',
          zIndex: 1,
          backgroundColor: '#ffffff',
          paddingTop: '2mm',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
          ...footerCardFmt.style
        }}
      >
        {isInteractive && (
          <div
            className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
              isFooterSelected
                ? 'bg-blue-600 text-white opacity-100'
                : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
            }`}
          >
            Footer &amp; Legal
          </div>
        )}
        <div
          className={`${layoutClass} ${typoScale.sub} text-slate-400 w-full`}
          style={{ width: '100%', maxWidth: '100%' }}
        >
          {metaTokens.length > 0 && (
            <span
              className={`flex items-center gap-1.5 flex-wrap ${
                hAlign === 'center'
                  ? 'justify-center'
                  : hAlign === 'right'
                  ? 'justify-end'
                  : 'justify-start'
              }`}
            >
              {metaTokens.map((tok, tIdx) => (
                <React.Fragment key={tIdx}>
                  {tok}
                  {tIdx < metaTokens.length - 1 && <span>•</span>}
                </React.Fragment>
              ))}
            </span>
          )}
          {footerPresentation.showDisclaimer && (
            <span className="mt-1 sm:mt-0 italic">
              <EditableCanvasText
                value={footerPresentation.customDisclaimer}
                renderedDisplay={renderResolvedQuotationText(
                  footerPresentation.customDisclaimer,
                  tokenContext
                )}
                fieldKey="footer_disclaimer"
                canEdit={canEditCanvasInline}
                onCommit={onInlineFieldEdit}
                rawFieldValues={inlineRawFieldValues}
                multiline
                placeholder="Enter footer disclaimer..."
              />
            </span>
          )}
        </div>
      </footer>
    );
  };

  const customPieceVisibilityCtx = React.useMemo<CustomPieceVisibilityContext>(() => {
    const overlay = resolveStampSignatureOverlayConfig(resolvedFooterConfig, quotation, profile);
    return {
      quotation,
      enquiry,
      tokenContext,
      activeLogoUrl: headerBranding.activeLogoUrl,
      activeSealUrl: overlay.activeSealUrl,
      activeSignatureUrl: overlay.activeSignatureUrl
    };
  }, [resolvedFooterConfig, quotation, profile, enquiry, tokenContext, headerBranding.activeLogoUrl]);

  // Pre-table custom & specialized blocks rendered on Sheet 1 between Top Section and Line Items Table
  const preTableBlocks = React.useMemo(() => {
    return resolvedBlocks.filter((b) => {
      if (b.zone !== 'pre_table') return false;
      if (b.enabled === false || b.is_visible === false) return false;
      const bKind = normalizeQuotationBlockKind(b);
      if (bKind === 'page_break' || bKind === 'spacer') return true;
      return isRenderableContentBlock(b, quotation, customPieceVisibilityCtx);
    });
  }, [resolvedBlocks, quotation, customPieceVisibilityCtx]);

  const preTableOverheadMm = React.useMemo(() => {
    const blocksOverhead = preTableBlocks.reduce(
      (sum, b) => sum + estimateBlockHeightMm(b, quotation),
      0
    );
    const stackedCardsOverhead =
      resolvedRecipientConfig.recipientCardWidth === '100' ||
      resolvedRecipientConfig.offerCardWidth === '100' ||
      resolvedRecipientConfig.layout === 'stacked'
        ? 22
        : 0;
    return blocksOverhead + stackedCardsOverhead;
  }, [preTableBlocks, quotation, resolvedRecipientConfig]);

  // Partition active post-table layoutBlocks + lineItems + flyer_attachments into discrete A4 cover, main & annex sheets
  const paginationWithAnnexes = React.useMemo(() => {
    const quotationForPagination: Quotation = {
      ...quotation,
      block_style: resolvedBlockStyle,
      show_commercial_terms: resolvedShowCommercialTerms,
      show_bank_details: resolvedShowBankDetails,
      showBankRemittance: resolvedShowBankDetails,
      customer_acceptance_enabled: customerAcceptanceEnabled,
      showCustomerAcceptance: customerAcceptanceEnabled,
      showSignatories: showStampAndSignatures,
      footer_config: resolvedFooterConfig,
      excluded_page_indices:
        resolvedFooterConfig.excluded_page_indices ?? quotation.excluded_page_indices
    };

    const paginationCustomPieceCtx: CustomPieceVisibilityContext = {
      ...customPieceVisibilityCtx,
      quotation: quotationForPagination
    };

    const activeBlocks = resolvedBlocks.filter((b) => {
      if (b.zone === 'pre_table') return false;
      if (b.enabled === false || b.is_visible === false) return false;
      const bKind = normalizeQuotationBlockKind(b);
      if (bKind === 'page_break' || bKind === 'spacer') return true;
      return isRenderableContentBlock(b, quotationForPagination, paginationCustomPieceCtx);
    });

    return resolveDocumentPaginationWithAnnexes(
      activeBlocks,
      rawLineItems,
      quotation.flyer_attachments,
      quotation.show_submittals_index !== false,
      {
        autoPaginate: Boolean(quotation.auto_paginate_items),
        columnConfig,
        preTableOverheadMm,
        quotation: quotationForPagination,
        customPieceCtx: paginationCustomPieceCtx,
        excludedBodyPageIndices:
          resolvedFooterConfig.excluded_page_indices ?? quotation.excluded_page_indices
      }
    );
  }, [
    resolvedBlocks,
    rawLineItems,
    quotation.flyer_attachments,
    quotation.show_submittals_index,
    quotation.auto_paginate_items,
    columnConfig,
    layoutBlocks,
    quotation.layout_blocks,
    (quotation as any).presentation_preset?.layout_blocks,
    resolvedShowCommercialTerms,
    resolvedShowBankDetails,
    showStampAndSignatures,
    resolvedShowCompanySeal,
    customerAcceptanceEnabled,
    preTableBlocks,
    resolvedRecipientConfig,
    resolvedFooterConfig,
    resolvedBlockStyle,
    customPieceVisibilityCtx,
    preTableOverheadMm,
    quotation.table_font_scale,
    quotation.font_size_scale,
    quotation.table_density,
    quotation.header_config?.continuationHeaderMode,
    quotation.signatory_type,
    quotation.excluded_page_indices
  ]);

  const coverSheets = paginationWithAnnexes.coverSheets;
  const sheetPartitions = paginationWithAnnexes.mainSheets;
  const annexSheetAttachments = paginationWithAnnexes.annexSheetAttachments;
  const annexSheets = paginationWithAnnexes.annexSheets;
  const totalDocumentPages = paginationWithAnnexes.totalDocumentPages;
  const totalSheets = totalDocumentPages;
  const totalPages = totalDocumentPages;

  const sheetCount = sheetPartitions.length;
  const sheetPartitionKeys = React.useMemo(
    () =>
      sheetPartitions
        .map((sheet) => (sheet.pageBreakBlock ? sheet.pageBreakBlock.id : `sheet_${sheet.sheetNumber}`))
        .join('|'),
    [sheetPartitions]
  );
  const sheetCountRef = React.useRef(sheetCount);
  sheetCountRef.current = sheetCount;

  // Dynamically measure sheet height vs 297mm A4 boundary so the overflow warning only shows when a sheet actually overflows.
  // Only disconnect/re-observe when the mounted sheet count or sheet keys change — ResizeObserver handles content growth/shrink automatically without keystroke reflows.
  React.useEffect(() => {
    // Prune stale sheet indices when sheetCount shrinks
    Object.keys(sheetElsRef.current).forEach((idxStr) => {
      const idx = Number(idxStr);
      if (idx >= sheetCount || !sheetElsRef.current[idx]) {
        delete sheetElsRef.current[idx];
      }
    });

    const checkOverflows = () => {
      const activeSheetCount = sheetCountRef.current;
      const next: Record<number, boolean> = {};
      (Object.entries(sheetElsRef.current) as Array<[string, HTMLElement | null]>).forEach(
        ([idxStr, el]) => {
          const idx = Number(idxStr);
          if (el && idx < activeSheetCount) {
            next[idx] = isSheetOverflowingA4(el.scrollHeight, el.clientWidth, 6);
          }
        }
      );
      setOverflowingSheets((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => prev[Number(k)] === next[Number(k)])
        ) {
          return prev;
        }
        return next;
      });
    };

    checkOverflows();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => checkOverflows());
      (Object.values(sheetElsRef.current) as Array<HTMLElement | null>).forEach((el) => {
        if (el) ro.observe(el);
      });
      return () => ro.disconnect();
    }
  }, [sheetCount, sheetPartitionKeys]);

  // Render compact executive "Attached Technical Submittals & Enclosures" index strip
  const renderSubmittalsIndex = () => {
    if (!paginationWithAnnexes.showSubmittalsIndex || paginationWithAnnexes.submittalsIndexEntries.length === 0) {
      return null;
    }
    const radiusClass =
      (propGlobalCardRadius || quotation.globalCardRadius || profile?.globalCardRadius || resolvedRecipientConfig.globalCardRadius) === 'sharp'
        ? 'rounded-none'
        : 'rounded-lg';

    return (
      <section
        className={`quotation-submittals-index mb-3 print:mb-2 p-2.5 border border-slate-200 bg-slate-50/60 print:bg-transparent print:border-slate-300 break-inside-avoid ${radiusClass}`}
        style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
      >
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-1.5 mb-2">
          <span
            className={`${typoScale.heading} font-bold uppercase tracking-wider flex items-center gap-1.5`}
            style={{ color: accentColor }}
          >
            <FileText className="w-3 h-3 shrink-0" />
            <span>Attached Technical Submittals &amp; Enclosures</span>
          </span>
          <span className={`${typoScale.sub} font-mono text-slate-500`}>
            {paginationWithAnnexes.submittalsIndexEntries.length}{' '}
            {paginationWithAnnexes.submittalsIndexEntries.length === 1 ? 'Document' : 'Documents'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {paginationWithAnnexes.submittalsIndexEntries.map((entry) => (
            <div
              key={entry.id}
              className={`flex items-center justify-between gap-2 px-2 py-1 rounded bg-white border border-slate-200/80 print:border-slate-300 ${typoScale.body}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={`w-4 h-4 rounded bg-slate-100 text-slate-700 font-mono font-bold ${typoScale.sub} flex items-center justify-center shrink-0`}>
                  {entry.indexNumber}
                </span>
                <span className="font-medium text-slate-800 truncate" title={entry.name}>
                  {entry.name}
                </span>
              </div>
              <span
                className={`px-1.5 py-0.5 rounded font-mono ${typoScale.micro} font-semibold shrink-0 border ${
                  entry.renderAsAnnexPage
                    ? 'bg-blue-50 text-blue-700 border-blue-200 print:bg-transparent print:text-slate-800 print:border-slate-400'
                    : 'bg-slate-100 text-slate-600 border-slate-200 print:bg-transparent print:text-slate-700 print:border-slate-300'
                }`}
              >
                {entry.badgeLabel}
              </span>
            </div>
          ))}
        </div>
      </section>
    );
  };

  const applyTextFormatStyle = (
    fmt?: QuotationTextFormatStyle
  ): { className: string; style: React.CSSProperties } => {
    if (!fmt) {
      return { className: 'text-[var(--block-base)] text-slate-800 leading-snug', style: {} };
    }
    const cls: string[] = [];
    const st: React.CSSProperties = {};

    if (fmt.fontSize === 'xs') {
      cls.push('text-[calc(var(--block-base,10px)*0.84)] quotation-fmt-size');
      st.fontSize = '8.5px';
      (st as any)['--block-base'] = '8.5px';
    } else if (fmt.fontSize === 'sm') {
      cls.push('text-[calc(var(--block-base,10px)*0.93)] quotation-fmt-size');
      st.fontSize = '9.3px';
      (st as any)['--block-base'] = '9.3px';
    } else if (fmt.fontSize === 'lg') {
      cls.push('text-[calc(var(--block-base,10px)*1.14)] quotation-fmt-size');
      st.fontSize = '11.4px';
      (st as any)['--block-base'] = '11.4px';
    } else if (fmt.fontSize === 'xl') {
      cls.push('text-[calc(var(--block-base,10px)*1.28)] quotation-fmt-size');
      st.fontSize = '12.8px';
      (st as any)['--block-base'] = '12.8px';
    } else if (fmt.fontSize === '2xl') {
      cls.push('text-[calc(var(--block-base,10px)*1.48)] quotation-fmt-size');
      st.fontSize = '14.8px';
      (st as any)['--block-base'] = '14.8px';
    } else if (fmt.fontSize === 'base' || fmt.fontSize === 'md') {
      cls.push('text-[var(--block-base,10px)] quotation-fmt-size');
      st.fontSize = '10px';
      (st as any)['--block-base'] = '10px';
    }

    if (fmt.fontWeight === 'bold') {
      cls.push('font-bold quotation-fmt-bold');
      st.fontWeight = 700;
    } else if (fmt.fontWeight === 'semibold') {
      cls.push('font-semibold quotation-fmt-semibold');
      st.fontWeight = 600;
    } else if (fmt.fontWeight === 'medium') {
      cls.push('font-medium quotation-fmt-medium');
      st.fontWeight = 500;
    } else if (fmt.fontWeight === 'normal') {
      cls.push('font-normal quotation-fmt-normal');
      st.fontWeight = 400;
    }

    if (fmt.italic) {
      cls.push('italic quotation-fmt-italic');
      st.fontStyle = 'italic';
    }
    if (fmt.underline) {
      cls.push('underline underline-offset-2 quotation-fmt-underline');
      st.textDecoration = 'underline';
    }
    if (fmt.uppercase) {
      cls.push('uppercase tracking-wider quotation-fmt-uppercase');
      st.textTransform = 'uppercase';
    }

    if (fmt.textAlign === 'center') {
      cls.push('text-center quotation-fmt-align quotation-fmt-align-center');
      st.textAlign = 'center';
    } else if (fmt.textAlign === 'right') {
      cls.push('text-right quotation-fmt-align quotation-fmt-align-right');
      st.textAlign = 'right';
    } else if (fmt.textAlign === 'justify') {
      cls.push('text-justify quotation-fmt-align quotation-fmt-align-justify');
      st.textAlign = 'justify';
    } else if (fmt.textAlign === 'left') {
      cls.push('text-left quotation-fmt-align quotation-fmt-align-left');
      st.textAlign = 'left';
    }

    const effectiveColor = fmt.colorTone || fmt.textColor;
    if (effectiveColor === 'muted') {
      cls.push('text-slate-500 quotation-fmt-color');
      st.color = '#64748b';
    } else if (effectiveColor === 'accent') {
      cls.push('quotation-fmt-color');
      st.color = themePalette.textAccent;
    } else if (effectiveColor === 'emerald') {
      cls.push('text-emerald-700 quotation-fmt-color');
      st.color = '#047857';
    } else if (effectiveColor === 'amber') {
      cls.push('text-amber-700 quotation-fmt-color');
      st.color = '#b45309';
    } else if (effectiveColor === 'rose') {
      cls.push('text-rose-700 quotation-fmt-color');
      st.color = '#be123c';
    } else if (effectiveColor === 'custom' && fmt.customColorHex) {
      cls.push('quotation-fmt-color');
      st.color = fmt.customColorHex;
    } else if (effectiveColor === 'default' && (fmt.colorTone || fmt.textColor)) {
      cls.push('text-slate-900 quotation-fmt-color');
      st.color = '#0f172a';
    }

    if (fmt.highlightBg === 'SoftYellow' || fmt.highlightBg === 'soft_accent') {
      cls.push('!bg-amber-50/90 px-1.5 py-0.5 rounded');
      st.backgroundColor = '#fffbeb';
    } else if (fmt.highlightBg === 'SoftBlue') {
      cls.push('!bg-blue-50/90 px-1.5 py-0.5 rounded');
      st.backgroundColor = '#eff6ff';
    } else if (fmt.highlightBg === 'SoftEmerald') {
      cls.push('!bg-emerald-50/90 px-1.5 py-0.5 rounded');
      st.backgroundColor = '#ecfdf5';
    } else if (fmt.highlightBg === 'SoftRose') {
      cls.push('!bg-rose-50/90 px-1.5 py-0.5 rounded');
      st.backgroundColor = '#fff1f2';
    } else if (fmt.highlightBg === 'ThemeTint') {
      cls.push('px-1.5 py-0.5 rounded');
      st.backgroundColor = themePalette.tintBg;
    }

    if (fmt.lineHeight === 'tight') cls.push('leading-tight');
    else if (fmt.lineHeight === 'relaxed') cls.push('leading-relaxed');
    else if (fmt.lineHeight === 'normal') cls.push('leading-snug');

    if (fmt.letterSpacing === 'wide') cls.push('tracking-wide');
    else if (fmt.letterSpacing === 'uppercase_tracked') cls.push('uppercase tracking-wider quotation-fmt-uppercase');

    if (fmt.showAccentBar || fmt.accentBar) {
      cls.push('pl-2.5 !border-l-4');
      st.borderLeftWidth = '4px';
      st.borderLeftStyle = 'solid';
      st.borderLeftColor = themePalette.primaryHex;
    }

    return { className: cls.join(' '), style: st };
  };

  const renderFormattedInlineSegment = (raw: string): React.ReactNode => {
    if (!raw) return null;
    const tokenPattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*)/g;
    const parts = raw.split(tokenPattern);
    if (parts.length === 1) {
      return renderResolvedQuotationText(raw, tokenContext);
    }
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={idx} className="font-bold">
            {renderResolvedQuotationText(part.slice(2, -2), tokenContext)}
          </strong>
        );
      }
      if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
        return (
          <span key={idx} className="underline underline-offset-2">
            {renderResolvedQuotationText(part.slice(2, -2), tokenContext)}
          </span>
        );
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return (
          <em key={idx} className="italic">
            {renderResolvedQuotationText(part.slice(1, -1), tokenContext)}
          </em>
        );
      }
      return <React.Fragment key={idx}>{renderResolvedQuotationText(part, tokenContext)}</React.Fragment>;
    });
  };

  const renderOfflineQrCodeSvg = (payload: string, sizePx: number = 72) => {
    const normalized = (payload || 'QT').trim() || 'QT';
    const gridSize = 21;
    const matrix: boolean[][] = Array.from({ length: gridSize }, () =>
      Array(gridSize).fill(false)
    );
    const reserved: boolean[][] = Array.from({ length: gridSize }, () =>
      Array(gridSize).fill(false)
    );

    const drawFinder = (r0: number, c0: number) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r;
          const cc = c0 + c;
          if (rr >= 0 && rr < gridSize && cc >= 0 && cc < gridSize) {
            reserved[rr][cc] = true;
            const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
            const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
            const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
            matrix[rr][cc] = inOuter && (onBorder || inInner);
          }
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, gridSize - 7);
    drawFinder(gridSize - 7, 0);

    for (let i = 8; i < gridSize - 8; i++) {
      reserved[6][i] = true;
      reserved[i][6] = true;
      matrix[6][i] = i % 2 === 0;
      matrix[i][6] = i % 2 === 0;
    }

    let hash = 2166136261;
    const bytes: number[] = [];
    for (let i = 0; i < normalized.length; i++) {
      const code = normalized.charCodeAt(i) & 0xff;
      bytes.push(code);
      hash ^= code;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    if (bytes.length === 0) bytes.push(81);

    let bitIdx = 0;
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        if (reserved[r][c]) continue;
        const byteVal = bytes[bitIdx % bytes.length];
        const shift = bitIdx % 8;
        const bitA = (byteVal >> shift) & 1;
        const bitB = ((hash >> ((r * 7 + c * 13 + bitIdx) % 24)) & 1);
        matrix[r][c] = (bitA ^ bitB ^ ((r + c) % 2)) === 1;
        bitIdx++;
      }
    }

    const cells: React.ReactNode[] = [];
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        if (matrix[r][c]) {
          cells.push(<rect key={`${r}_${c}`} x={c + 1} y={r + 1} width={1} height={1} fill="#0f172a" />);
        }
      }
    }

    return (
      <svg
        width={sizePx}
        height={sizePx}
        viewBox={`0 0 ${gridSize + 2} ${gridSize + 2}`}
        shapeRendering="crispEdges"
        className="border border-slate-200 rounded bg-white p-0.5 shrink-0"
        aria-label={`QR Code: ${normalized}`}
      >
        <rect x={0} y={0} width={gridSize + 2} height={gridSize + 2} fill="#ffffff" />
        {cells}
      </svg>
    );
  };

  // ========================================================
  // MODULAR DOCUMENT BLOCKS GRID (CSS GRID ROW-SLOT ENGINE)
  // ========================================================
  const renderBlocksGrid = (blocksForSheet: QuotationBlockConfig[] = resolvedBlocks) => {
    const isTermsBlockSelected = activeSelectedSection === 'terms';
    const isRemittanceBlockSelected = activeSelectedSection === 'remittance';
    const isAcceptanceBlockSelected = activeSelectedSection === 'acceptance';

    const renderBlockSectionHeader = (
      blockConfig: QuotationBlockConfig | undefined,
      defaultTitle: string,
      IconComp: React.ComponentType<{ className?: string; style?: React.CSSProperties }>,
      defaultSubtitle?: string
    ) => {
      const blockHdr = getBlockHeaderBannerStyle(blockConfig);
      if (blockHdr.hidden) return null;
      const titleText =
        blockConfig?.titleOverride !== undefined && blockConfig.titleOverride.trim() !== ''
          ? blockConfig.titleOverride
          : blockConfig?.title && blockConfig.title.trim() !== '' && blockConfig.title !== defaultTitle
          ? blockConfig.title
          : defaultTitle;
      const subtitleText =
        blockConfig?.subtitleOverride !== undefined
          ? blockConfig.subtitleOverride
          : defaultSubtitle;
      const showIcon = blockConfig?.showHeaderIcon !== false;

      return (
        <div
          className={`flex items-center justify-between gap-2 ${blockHdr.className}`}
          style={blockHdr.style}
        >
          <span
            className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[calc(var(--block-base)*1.05)]"
            style={{ color: blockHdr.style.color || blockHdr.iconColor }}
          >
            {showIcon && <IconComp className="w-3.5 h-3.5 shrink-0" style={{ color: blockHdr.iconColor }} />}
            <span>{renderResolvedQuotationText(titleText, tokenContext)}</span>
          </span>
          {subtitleText && (
            <span
              className="text-[calc(var(--block-base)*0.85)] italic opacity-80 shrink-0"
              style={{ color: blockHdr.style.color || undefined }}
            >
              {renderResolvedQuotationText(subtitleText, tokenContext)}
            </span>
          )}
        </div>
      );
    };

    type StandardizedKeyValueRowItem = {
      key: string;
      label: string;
      value: React.ReactNode;
      isMono?: boolean;
      isBold?: boolean;
      isHighlight?: boolean;
      breakAfter?: boolean;
      fullWidth?: boolean;
    };

    const chunkKeyValueRows = (rows: StandardizedKeyValueRowItem[]): StandardizedKeyValueRowItem[][] => {
      const groupedRows: StandardizedKeyValueRowItem[][] = [];
      let currentRow: StandardizedKeyValueRowItem[] = [];
      rows.forEach((item) => {
        if (item.fullWidth) {
          if (currentRow.length > 0) {
            groupedRows.push(currentRow);
            currentRow = [];
          }
          groupedRows.push([item]);
        } else {
          currentRow.push(item);
          if (currentRow.length === 2 || item.breakAfter) {
            groupedRows.push(currentRow);
            currentRow = [];
          }
        }
      });
      if (currentRow.length > 0) {
        groupedRows.push(currentRow);
      }
      return groupedRows;
    };

    const renderStandardizedKeyValueRows = (
      blockConfig: QuotationBlockConfig | undefined,
      rows: StandardizedKeyValueRowItem[]
    ) => {
      if (rows.length === 0) return null;
      const layoutMode = blockConfig?.fieldLayoutMode || 'split';
      const showDividers = Boolean(blockConfig?.showRowDividers);
      const balanceOrphan = blockConfig?.balanceOrphanRow ?? true;
      const valAlign =
        blockConfig?.valueAlign || (layoutMode === 'split' ? 'right' : 'left');

      if (layoutMode === 'pills') {
        const groupedRows = chunkKeyValueRows(rows);
        return (
          <div className="space-y-1.5 text-[var(--block-base)] leading-snug mt-1.5">
            {groupedRows.map((rowGroup, rIdx) => (
              <div key={rIdx} className="flex flex-wrap items-center gap-1.5">
                {rowGroup.map((row) => (
                  <div
                    key={row.key}
                    className={`inline-flex items-baseline gap-1.5 px-2 py-0.5 rounded-md border ${
                      row.fullWidth ? 'w-full justify-between' : ''
                    } ${
                      row.isHighlight
                        ? 'bg-amber-50/90 border-amber-300 text-slate-900'
                        : 'bg-slate-100/90 border-slate-200/90 text-slate-800'
                    }`}
                  >
                    <span className="font-semibold text-slate-500 shrink-0">
                      {row.label.replace(/:$/, '')}:
                    </span>
                    <span
                      className={`${row.isMono ? 'font-mono tabular-nums' : ''} ${
                        row.isBold || row.isHighlight
                          ? 'font-bold text-slate-900'
                          : 'font-medium text-slate-800'
                      }`}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      }

      if (layoutMode === 'table_2col') {
        const groupedRows = chunkKeyValueRows(rows);
        return (
          <div className="mt-1.5 border border-slate-200 rounded-md overflow-hidden text-[var(--block-base)] leading-snug bg-white">
            {groupedRows.map((rowGroup, rIdx) => {
              const isSingle = rowGroup.length === 1;
              const singleItem = rowGroup[0];
              const spanFull =
                isSingle && (singleItem.fullWidth || balanceOrphan || singleItem.breakAfter);
              return (
                <div
                  key={rIdx}
                  className={`grid ${
                    spanFull ? 'grid-cols-1' : 'grid-cols-2 divide-x divide-slate-200'
                  } ${rIdx > 0 ? 'border-t border-slate-200' : ''}`}
                >
                  {rowGroup.map((row) => (
                    <div
                      key={row.key}
                      className={`px-2.5 py-1 flex items-baseline justify-between gap-2 ${
                        row.isHighlight ? 'bg-amber-50/80' : ''
                      }`}
                    >
                      <span className="font-semibold text-slate-500 shrink-0">
                        {row.label.replace(/:$/, '')}:
                      </span>
                      <span
                        className={`${valAlign === 'right' ? 'text-right' : 'text-left'} ${
                          row.isMono ? 'font-mono tabular-nums' : ''
                        } ${
                          row.isBold || row.isHighlight
                            ? 'font-bold text-slate-900'
                            : 'font-medium text-slate-800'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                  {!spanFull && isSingle && <div className="px-2.5 py-1 bg-slate-50/30" />}
                </div>
              );
            })}
          </div>
        );
      }

      if (layoutMode === 'grid_2col' || layoutMode === 'grid_2col_balanced') {
        const groupedRows = chunkKeyValueRows(rows);
        return (
          <div className="mt-1.5 space-y-1 text-slate-700 text-[var(--block-base)] leading-relaxed">
            {groupedRows.map((rowGroup, rIdx) => {
              const isSingle = rowGroup.length === 1;
              const singleItem = rowGroup[0];
              const spanFull =
                isSingle && (singleItem.fullWidth || balanceOrphan || singleItem.breakAfter);
              return (
                <div
                  key={rIdx}
                  className={`grid ${spanFull ? 'grid-cols-1' : 'grid-cols-2 gap-x-4'} ${
                    showDividers && rIdx < groupedRows.length - 1
                      ? 'border-b border-slate-200/70 pb-1'
                      : ''
                  }`}
                >
                  {rowGroup.map((row) => (
                    <div
                      key={row.key}
                      className={`flex items-baseline justify-between gap-2 ${
                        row.isHighlight
                          ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-0.5 rounded'
                          : ''
                      }`}
                    >
                      <span className="font-semibold text-slate-500 shrink-0">
                        {row.label.replace(/:$/, '')}:
                      </span>
                      <span
                        className={`${valAlign === 'right' ? 'text-right' : 'text-left'} ${
                          row.isMono ? 'font-mono tabular-nums' : ''
                        } ${
                          row.isBold || row.isHighlight
                            ? 'font-bold text-slate-900'
                            : 'font-medium text-slate-800'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        );
      }

      if (layoutMode === 'inline') {
        return (
          <div className="space-y-1 text-slate-700 text-[var(--block-base)] leading-relaxed mt-1.5">
            {rows.map((row, idx) => (
              <div
                key={row.key}
                className={`flex items-baseline gap-1.5 ${
                  valAlign === 'right' ? 'justify-end text-right' : 'justify-start text-left'
                } ${
                  row.isHighlight
                    ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-0.5 rounded'
                    : ''
                } ${
                  showDividers && idx < rows.length - 1
                    ? 'border-b border-slate-200/70 pb-1'
                    : ''
                }`}
              >
                <span className="font-semibold text-slate-500 shrink-0">
                  {row.label.replace(/:$/, '')}:
                </span>
                <span
                  className={`${row.isMono ? 'font-mono tabular-nums' : ''} ${
                    row.isBold || row.isHighlight
                      ? 'font-bold text-slate-900'
                      : 'font-medium text-slate-800'
                  }`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        );
      }

      // Default 'split' (Left Label / Right Value)
      return (
        <div className="space-y-1 text-slate-700 text-[var(--block-base)] leading-relaxed mt-1.5">
          {rows.map((row, idx) => (
            <div
              key={row.key}
              className={`flex items-baseline justify-between gap-3 ${
                row.isHighlight
                  ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-0.5 rounded'
                  : ''
              } ${
                showDividers && idx < rows.length - 1
                  ? 'border-b border-slate-200/70 pb-1'
                  : ''
              }`}
            >
              <span className="font-semibold text-slate-500 shrink-0">
                {row.label.replace(/:$/, '')}:
              </span>
              <span
                className={`${valAlign === 'left' ? 'text-left' : 'text-right'} ${
                  row.isMono ? 'font-mono tabular-nums' : ''
                } ${
                  row.isBold || row.isHighlight
                    ? 'font-bold text-slate-900'
                    : 'font-medium text-slate-800'
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      );
    };

    const renderTermsBlock = (blockConfig?: QuotationBlockConfig) => {
      const vis = blockConfig?.visibleFields || {};
      const labels = blockConfig?.fieldLabels || {};
      const rowOpts = blockConfig?.fieldRowOptions || {};
      const isFrozen = isQuotationSnapshotFrozen(quotation);
      const priceBasis = (
        quotation.price_basis ||
        (!isFrozen ? enquiry?.price_basis : '') ||
        ''
      ).trim() || undefined;
      const deliveryPeriod = (
        quotation.delivery_period ||
        (!isFrozen ? enquiry?.delivery_period : '') ||
        ''
      ).trim() || undefined;
      const paymentTerms = (
        quotation.payment_terms ||
        (!isFrozen ? enquiry?.payment_terms : '') ||
        ''
      ).trim() || undefined;
      const validityDaysVal =
        typeof quotation.validity_days === 'number' && quotation.validity_days > 0
          ? quotation.validity_days
          : !isFrozen && typeof enquiry?.validity_days === 'number' && enquiry.validity_days > 0
          ? enquiry.validity_days
          : undefined;
      const validityText =
        quotation.valid_until && quotation.valid_until.trim() !== ''
          ? `Valid until ${formatDate(quotation.valid_until)}`
          : validityDaysVal
          ? `${validityDaysVal} Days`
          : undefined;

      const rawCustomNotes =
        quotation.custom_notes && quotation.custom_notes.trim() !== ''
          ? quotation.custom_notes.trim()
          : quotation.applied_terms && quotation.applied_terms.trim() !== ''
          ? quotation.applied_terms.trim()
          : undefined;

      const customNotes = (() => {
        if (!rawCustomNotes) return undefined;
        const lines = rawCustomNotes.split('\n');
        const filtered = lines.filter((line) => {
          const trimmed = line.trim();
          const lower = trimmed.toLowerCase();
          const cleanLower = lower.replace(/^[•\-*0-9.)\s]+/, '').trim();
          if (!trimmed) return false;
          if (priceBasis) {
            if (
              cleanLower.startsWith('price basis:') ||
              cleanLower.startsWith('price basis -') ||
              cleanLower.startsWith('price basis')
            )
              return false;
            if (cleanLower === priceBasis.toLowerCase()) return false;
          }
          if (deliveryPeriod) {
            if (
              cleanLower.startsWith('delivery period:') ||
              cleanLower.startsWith('delivery period -') ||
              cleanLower.startsWith('delivery time:') ||
              cleanLower.startsWith('delivery terms:') ||
              cleanLower.startsWith('delivery:') ||
              cleanLower.startsWith('delivery -') ||
              cleanLower.startsWith('lead time:') ||
              cleanLower.startsWith('lead time -')
            )
              return false;
            if (cleanLower === deliveryPeriod.toLowerCase()) return false;
          }
          if (paymentTerms) {
            if (
              cleanLower.startsWith('payment terms:') ||
              cleanLower.startsWith('payment terms -') ||
              cleanLower.startsWith('payment:') ||
              cleanLower.startsWith('payment -')
            )
              return false;
            if (cleanLower === paymentTerms.toLowerCase()) return false;
          }
          if (validityText || quotation.valid_until) {
            if (
              cleanLower.startsWith('validity:') ||
              cleanLower.startsWith('validity -') ||
              cleanLower.startsWith('offer validity:') ||
              cleanLower.startsWith('valid until:') ||
              cleanLower.startsWith('valid until')
            )
              return false;
          }
          return true;
        });
        const cleaned = filtered.join('\n').trim();
        return cleaned.length > 0 ? cleaned : undefined;
      })();

      const unifiedRowMap: Record<string, StandardizedKeyValueRowItem | null> = {
        price_basis:
          vis.price_basis !== false &&
          !isFieldOmitted('price_basis', omittedFields) &&
          priceBasis
            ? {
                key: 'price_basis',
                label: (labels.price_basis || 'Price Basis').replace(/:$/, ''),
                value: (
                  <EditableCanvasText
                    value={priceBasis}
                    renderedDisplay={renderResolvedQuotationText(priceBasis, tokenContext)}
                    fieldKey="price_basis"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                  />
                ),
                breakAfter: rowOpts.price_basis?.breakAfter,
                fullWidth: rowOpts.price_basis?.fullWidth,
                isBold: rowOpts.price_basis?.isBold,
                isHighlight: rowOpts.price_basis?.isHighlight
              }
            : null,
        delivery_period:
          vis.delivery_period !== false &&
          !isFieldOmitted('delivery_lead_time', omittedFields) &&
          !isFieldOmitted('delivery_period', omittedFields) &&
          deliveryPeriod
            ? {
                key: 'delivery_period',
                label: (labels.delivery_period || 'Delivery Period').replace(/:$/, ''),
                value: (
                  <EditableCanvasText
                    value={deliveryPeriod}
                    renderedDisplay={renderResolvedQuotationText(deliveryPeriod, tokenContext)}
                    fieldKey="delivery_period"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                  />
                ),
                breakAfter: rowOpts.delivery_period?.breakAfter,
                fullWidth: rowOpts.delivery_period?.fullWidth,
                isBold: rowOpts.delivery_period?.isBold,
                isHighlight: rowOpts.delivery_period?.isHighlight
              }
            : null,
        payment_terms:
          vis.payment_terms !== false &&
          !isFieldOmitted('payment_terms', omittedFields) &&
          paymentTerms
            ? {
                key: 'payment_terms',
                label: (labels.payment_terms || 'Payment Terms').replace(/:$/, ''),
                value: (
                  <EditableCanvasText
                    value={paymentTerms}
                    renderedDisplay={renderResolvedQuotationText(paymentTerms, tokenContext)}
                    fieldKey="payment_terms"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                  />
                ),
                breakAfter: rowOpts.payment_terms?.breakAfter,
                fullWidth: rowOpts.payment_terms?.fullWidth,
                isBold: rowOpts.payment_terms?.isBold,
                isHighlight: rowOpts.payment_terms?.isHighlight
              }
            : null,
        validity:
          vis.validity !== false &&
          !isFieldOmitted('quote_validity', omittedFields) &&
          validityText
            ? {
                key: 'validity',
                label: (labels.validity || 'Validity').replace(/:$/, ''),
                value: (
                  <EditableCanvasText
                    value={validityText}
                    renderedDisplay={validityText}
                    fieldKey="offer_validity"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                    placeholder="e.g. 30 Days"
                  />
                ),
                breakAfter: rowOpts.validity?.breakAfter,
                fullWidth: rowOpts.validity?.fullWidth,
                isBold: rowOpts.validity?.isBold,
                isHighlight: rowOpts.validity?.isHighlight
              }
            : null
      };

      const customRowsList = blockConfig?.customRows || [];
      customRowsList.forEach((cr) => {
        const cleanLbl = resolveQuotationTokens(cr.label || '', tokenContext)
          .replace(/:$/, '')
          .trim()
          .toLowerCase();
        const isPriceBasisRow = /^(?:price\s*basis|incoterms?)$/i.test(cleanLbl);
        const isDeliveryRow = /^(?:delivery(?:\s*period|\s*time|\s*schedule|\s*terms|\s*lead\s*time)?|lead\s*time)$/i.test(cleanLbl);
        const isPaymentRow = /^(?:payment(?:\s*terms)?|terms\s*of\s*payment)$/i.test(cleanLbl);
        const isValidityRow = /^(?:(?:offer\s*|quote\s*)?validity(?:\s*period)?|valid\s*until)$/i.test(cleanLbl);

        // If a built-in row already renders this exact commercial term, suppress duplicate static customRow
        if (isPriceBasisRow && unifiedRowMap.price_basis) return;
        if (isDeliveryRow && unifiedRowMap.delivery_period) return;
        if (isPaymentRow && unifiedRowMap.payment_terms) return;
        if (isValidityRow && unifiedRowMap.validity) return;

        const dynamicValue =
          (isPriceBasisRow && priceBasis) ||
          (isDeliveryRow && deliveryPeriod) ||
          (isPaymentRow && paymentTerms) ||
          (isValidityRow && validityText) ||
          cr.value;

        const shouldHide =
          shouldHideCustomRow(cr, tokenContext) ||
          (cr.emptyBehavior === 'hide' && (!dynamicValue || !resolveQuotationTokens(dynamicValue, tokenContext).trim()));
        if (!shouldHide && cr.enabled !== false && (cr.label || dynamicValue)) {
          unifiedRowMap[cr.id] = {
            key: cr.id,
            label: resolveQuotationTokens(cr.label || 'Term', tokenContext).replace(/:$/, ''),
            value: renderResolvedQuotationText(dynamicValue, tokenContext),
            breakAfter: cr.breakAfter,
            fullWidth: cr.fullWidth,
            isBold: cr.isBold,
            isHighlight: cr.isHighlight
          };
        }
      });

      const defaultBuiltInOrder = ['price_basis', 'delivery_period', 'payment_terms', 'validity'];
      const allAvailableKeys = [
        ...defaultBuiltInOrder,
        ...customRowsList.map((r) => r.id)
      ];
      const savedOrder =
        blockConfig?.fieldOrder && blockConfig.fieldOrder.length > 0
          ? [...blockConfig.fieldOrder]
          : null;
      if (savedOrder && !savedOrder.includes('delivery_period')) {
        const pbIdx = savedOrder.indexOf('price_basis');
        if (pbIdx !== -1) {
          savedOrder.splice(pbIdx + 1, 0, 'delivery_period');
        } else {
          savedOrder.unshift('delivery_period');
        }
      }
      const rawOrder = savedOrder || allAvailableKeys;
      const unifiedOrder = [
        ...rawOrder.filter((k) => allAvailableKeys.includes(k)),
        ...allAvailableKeys.filter((k) => !rawOrder.includes(k))
      ];

      const orderedRows: StandardizedKeyValueRowItem[] = [];
      unifiedOrder.forEach((k) => {
        if (unifiedRowMap[k]) orderedRows.push(unifiedRowMap[k]!);
      });

      const showClauses = vis.clauses !== false && Boolean(customNotes);
      const clausesPos = blockConfig?.clausesPosition || 'below_rows';
      const hasAnyContent = orderedRows.length > 0 || showClauses;

      const renderClausesNode = (isAbove: boolean) => {
        if (!showClauses || !customNotes) return null;
        return (
          <div
            className={`whitespace-pre-line text-slate-600 text-[var(--block-base)] leading-relaxed ${
              isAbove
                ? orderedRows.length > 0
                  ? 'mt-1.5 mb-2 pb-2 border-b border-slate-200/60'
                  : 'mt-1.5'
                : orderedRows.length > 0
                ? 'mt-2 pt-2 border-t border-slate-200/60'
                : 'mt-1.5'
            }`}
          >
            <EditableCanvasText
              value={customNotes}
              renderedDisplay={renderResolvedQuotationText(customNotes, tokenContext)}
              fieldKey="custom_notes"
              canEdit={canEditCanvasInline}
              onCommit={onInlineFieldEdit}
              rawFieldValues={inlineRawFieldValues}
              multiline
            />
          </div>
        );
      };

      return (
        <div
          className="terms-card break-inside-avoid page-break-inside-avoid flex-1 flex flex-col justify-between w-full"
          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div>
            {renderBlockSectionHeader(
              blockConfig,
              'Commercial Terms & Conditions',
              FileCheck
            )}
            {clausesPos === 'above_rows' && renderClausesNode(true)}
            {renderStandardizedKeyValueRows(blockConfig, orderedRows)}
            {clausesPos !== 'above_rows' && renderClausesNode(false)}
            {!hasAnyContent && (
              <p className="text-slate-400 italic text-[calc(var(--block-base)*0.95)] py-1 mt-1">
                No commercial terms specified.
              </p>
            )}
          </div>
        </div>
      );
    };

    const renderTotalsBlock = (blockConfig?: QuotationBlockConfig, isMinimalBlock = false) => {
      const showDividers =
        blockConfig?.showRowDividers !== undefined
          ? blockConfig.showRowDividers
          : !isMinimalBlock;
      const rowBorderClass = showDividers ? 'border-t border-slate-100' : '';
      const labels = blockConfig?.fieldLabels || {};
      const vis = blockConfig?.visibleFields || {};
      const rowOpts = blockConfig?.fieldRowOptions || {};

      return (
        <div
          className="totals-card break-inside-avoid page-break-inside-avoid flex-1 space-y-1.5 w-full flex flex-col justify-between"
          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div className="space-y-1.5 w-full">
            {blockConfig?.titleOverride && (
              <div>
                {renderBlockSectionHeader(blockConfig, blockConfig.titleOverride, DollarSign)}
              </div>
            )}
            {(() => {
              let sharedBaselineSubtotal = 0;
              let combinedNonAddonSubtotal = 0;
              const optionSummaryMap = new Map<string, number>();

              rawLineItems.forEach((it) => {
                if (it.isCompositeContinuation) return;
                const rawOpt = String(it.option || it.option_group || '').trim();
                const optLower = rawOpt.toLowerCase();
                const lineVal = resolveLineItemSignedTotal(it);

                if (isNamedOptionGroup(rawOpt)) {
                  optionSummaryMap.set(rawOpt, (optionSummaryMap.get(rawOpt) || 0) + lineVal);
                  if (!optLower.includes('optional') && !optLower.includes('add-on')) {
                    combinedNonAddonSubtotal += lineVal;
                  }
                } else if (
                  !Boolean(it.is_optional) &&
                  !optLower.includes('optional') &&
                  !optLower.includes('add-on')
                ) {
                  sharedBaselineSubtotal += lineVal;
                  combinedNonAddonSubtotal += lineVal;
                }
              });

              const hasMultiOptions = optionSummaryMap.size > 1;
              const showCombinedGrandTotal = !hasMultiOptions || Boolean(quotation.show_combined_options_total);
              const taxRate = Number(quotation.tax_rate_percent ?? 5);
              const taxMode = quotation.tax_mode || 'taxes_extra';
              const isTaxCalculated = taxMode === 'tax_calculated';
              const cleanFreight = Math.round((Number(quotation.freight_amount) || 0) * 100) / 100;

              const computeTotalsForSubtotal = (subVal: number) => {
                const cleanSub = Math.round(subVal * 100) / 100;
                const customAdj = QuotationRepository.computeCustomRowsAdjustment(
                  blockConfig?.customRows,
                  cleanSub
                );
                const taxableBase = Math.round((cleanSub + cleanFreight) * 100) / 100;
                let vatVal = 0;
                let grandVal = taxableBase;
                if (taxMode === 'tax_exempt' || taxMode === 'vat_hidden' || taxRate <= 0) {
                  vatVal = 0;
                  grandVal = taxableBase;
                } else if (taxMode === 'vat_excluded_extra') {
                  vatVal = Math.round(taxableBase * (taxRate / 100) * 100) / 100;
                  grandVal = taxableBase;
                } else if (taxMode === 'tax_calculated') {
                  vatVal = Math.round((taxableBase - taxableBase / (1 + taxRate / 100)) * 100) / 100;
                  grandVal = taxableBase;
                } else if (taxMode === 'taxes_extra') {
                  vatVal = Math.round(taxableBase * (taxRate / 100) * 100) / 100;
                  grandVal = Math.round((taxableBase + vatVal) * 100) / 100;
                }
                const adjustedGrand = Math.max(0, Math.round((grandVal + customAdj) * 100) / 100);
                return { subtotal: cleanSub, vat: vatVal, grandTotal: adjustedGrand, unadjustedGrandTotal: grandVal, customAdj };
              };

              const rawQuoteSubtotal = Number(
                quotation?.subtotal ?? quotation?.financial_totals?.subtotal ?? 0
              );
              const rawQuoteTaxAmount = Number(
                quotation?.tax_amount ?? quotation?.financial_totals?.tax_amount ?? 0
              );
              const rawQuoteGrandTotal = Number(
                quotation?.grand_total ?? quotation?.financial_totals?.grand_total ?? 0
              );
              const combinedTotals = computeTotalsForSubtotal(combinedNonAddonSubtotal);
              const singleOptionCalc = computeTotalsForSubtotal(rawQuoteSubtotal);
              const singleOptionGrandTotal =
                singleOptionCalc.customAdj !== 0 &&
                Math.abs(rawQuoteGrandTotal - singleOptionCalc.unadjustedGrandTotal) < 0.02
                  ? singleOptionCalc.grandTotal
                  : rawQuoteGrandTotal;
              const displaySubtotal = hasMultiOptions ? combinedTotals.subtotal : rawQuoteSubtotal;
              const displayTaxAmount = hasMultiOptions ? combinedTotals.vat : rawQuoteTaxAmount;
              const displayGrandTotal = hasMultiOptions ? combinedTotals.grandTotal : singleOptionGrandTotal;
              const optionalTotalsCalc = calculateOptionalItemsTotals({
                lineItems: rawLineItems,
                baselineGrandTotal: displayGrandTotal,
                taxMode,
                taxRatePercent: taxRate
              });
              const showAlternateTotalRow = shouldShowAlternateTotalWithOptionals(
                blockConfig,
                optionalTotalsCalc
              );
              const alternateTotalRowNode = showAlternateTotalRow ? (
                <div className="mt-2 px-2.5 py-1.5 rounded-md bg-amber-50/80 border border-amber-200/90 space-y-0.5">
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="font-bold text-amber-950 text-[calc(var(--block-base)*1.02)] tracking-tight">
                      {(() => {
                        const rawAltLabel =
                          blockConfig?.alternateTotalWithOptionalsLabel?.trim() ||
                          DEFAULT_ALTERNATE_TOTAL_WITH_OPTIONALS_LABEL;
                        const resolvedAltLabel = resolveQuotationTokens(
                          rawAltLabel,
                          tokenContext
                        );
                        return `${resolvedAltLabel}${
                          resolvedAltLabel.trim().endsWith(':') ? '' : ':'
                        }`;
                      })()}
                    </span>
                    <span className="font-mono tabular-nums font-extrabold text-amber-950 text-[calc(var(--block-base)*1.12)] whitespace-nowrap">
                      {formatCurrency(optionalTotalsCalc.grandTotalWithOptionals)}
                    </span>
                  </div>
                  <div className="text-[calc(var(--block-base)*0.82)] text-amber-800/90 font-medium">
                    {(() => {
                      const optCountLabel =
                        optionalTotalsCalc.optionalItemCount === 1
                          ? 'optional item'
                          : `${optionalTotalsCalc.optionalItemCount} optional items`;
                      if (taxMode === 'taxes_extra' && optionalTotalsCalc.optionalVat > 0) {
                        return `Includes +${formatCurrency(optionalTotalsCalc.optionalSubtotal)} (${optCountLabel}) + ${formatCurrency(optionalTotalsCalc.optionalVat)} VAT (${taxRate}%)`;
                      }
                      if (taxMode === 'tax_calculated' && taxRate > 0) {
                        return `Includes +${formatCurrency(optionalTotalsCalc.optionalSubtotal)} (${optCountLabel}, incl. ${taxRate}% VAT)`;
                      }
                      if (taxMode === 'vat_excluded_extra' && taxRate > 0) {
                        return `Includes +${formatCurrency(optionalTotalsCalc.optionalSubtotal)} (${optCountLabel}, VAT ${taxRate}% extra as applicable)`;
                      }
                      return `Includes +${formatCurrency(optionalTotalsCalc.optionalSubtotal)} (${optCountLabel})`;
                    })()}
                  </div>
                </div>
              ) : null;

              return (
                <>
                  {hasMultiOptions && (
                    <div className="mb-2 pb-2 border-b border-slate-200 space-y-2">
                      <div className="text-[calc(var(--block-base)*0.88)] font-bold uppercase tracking-wider text-slate-500">
                        Commercial Summary by Option
                      </div>
                      {sharedBaselineSubtotal > 0 && (
                        <div className="flex justify-between items-center px-2 py-1 rounded bg-slate-100/80 border border-slate-200/80 text-[calc(var(--block-base)*0.9)] text-slate-700">
                          <span className="font-semibold">Shared Baseline Scope (Included in each option):</span>
                          <span className="font-mono tabular-nums font-bold">
                            {formatCurrency(sharedBaselineSubtotal)}
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-1 gap-1.5">
                        {Array.from(optionSummaryMap.entries()).map(([optName, optOnlySubtotal], oIdx) => {
                          const customOptTitle = quotation.option_group_titles?.[optName]?.trim();
                          const optEffectiveSubtotal = Math.round((optOnlySubtotal + sharedBaselineSubtotal) * 100) / 100;
                          const optCalc = computeTotalsForSubtotal(optEffectiveSubtotal);
                          return (
                            <div
                              key={optName}
                              className="p-2 rounded-lg bg-slate-50/90 border border-slate-200/90 space-y-0.5"
                            >
                              <div className="flex justify-between items-center text-[var(--block-base)]">
                                <span className="font-bold text-slate-900">
                                  {customOptTitle || `${optName} (${oIdx === 0 ? 'Baseline Offer' : 'Alternative Offer'})`}
                                </span>
                                <span
                                  className="font-mono tabular-nums font-extrabold text-[calc(var(--block-base)*1.08)]"
                                  style={{ color: themePalette.textAccent }}
                                >
                                  {formatCurrency(optCalc.grandTotal)}
                                </span>
                              </div>
                              {(isTaxCalculated || taxMode === 'taxes_extra' || sharedBaselineSubtotal > 0 || cleanFreight > 0) && (
                                <div className="flex items-center justify-between flex-wrap gap-x-2 text-[calc(var(--block-base)*0.86)] text-slate-500 font-mono">
                                  <span>
                                    Subtotal: {formatCurrency(optCalc.subtotal)}
                                    {sharedBaselineSubtotal > 0 ? ` (Option: ${formatCurrency(optOnlySubtotal)} + Shared: ${formatCurrency(sharedBaselineSubtotal)})` : ''}
                                  </span>
                                  {taxMode !== 'tax_exempt' && taxRate > 0 && (
                                    <span>VAT ({taxRate}%): {formatCurrency(optCalc.vat)}</span>
                                  )}
                                </div>
                              )}
                              {showAmountInWords !== false && !showCombinedGrandTotal && optCalc.grandTotal > 0 && (
                                <div className="text-[calc(var(--block-base)*0.84)] text-slate-600 pt-0.5 border-t border-slate-200/60">
                                  <span className="font-semibold">In Words ({currency || 'AED'}): </span>
                                  <span>{amountToWords(optCalc.grandTotal, currency)}</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {showCombinedGrandTotal && (
                    <>
                      {(() => {
                        const defaultStdOrder = ['subtotal', 'freight', 'tax'];
                        const aboveGrandCustomRows = (blockConfig?.customRows || []).filter(
                          (cr) => (cr.placement || cr.position || 'above_grand_total') === 'above_grand_total'
                        );
                        const allAboveKeys = [
                          ...defaultStdOrder,
                          ...aboveGrandCustomRows.map((cr) => cr.id)
                        ];
                        const rawOrder =
                          Array.isArray(blockConfig?.fieldOrder) && blockConfig!.fieldOrder!.length > 0
                            ? blockConfig!.fieldOrder!
                            : allAboveKeys;
                        const unifiedAboveOrder = [
                          ...rawOrder.filter((k) => allAboveKeys.includes(k)),
                          ...allAboveKeys.filter((k) => !rawOrder.includes(k))
                        ];

                        const renderedAboveNodes: React.ReactNode[] = [];

                        unifiedAboveOrder.forEach((rowKey) => {
                          const borderCls = renderedAboveNodes.length === 0 ? '' : rowBorderClass;
                          if (rowKey === 'subtotal') {
                            if (vis.subtotal === false) return;
                            const isRowBold = rowOpts.subtotal?.isBold || rowOpts.subtotal?.isHighlight;
                            const showMultiPartSectionRows =
                              multiPartSectionsSummary.isMultiPart &&
                              multiPartSectionsSummary.sections.length >= 2;
                            if (showMultiPartSectionRows) {
                              multiPartSectionsSummary.sections.forEach((sec, secIdx) => {
                                const secBorderCls =
                                  renderedAboveNodes.length === 0 && secIdx === 0 ? '' : rowBorderClass;
                                renderedAboveNodes.push(
                                  <div
                                    key={`section_subtotal_${sec.key}_${secIdx}`}
                                    className={`flex justify-between py-0.5 ${secBorderCls} text-[var(--block-base)] text-slate-600`}
                                  >
                                    <span>{sec.label} Subtotal:</span>
                                    <span className="font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                                      {formatCurrency(sec.subtotal)}
                                    </span>
                                  </div>
                                );
                              });
                            }
                            const defaultSubtotalLabel = showMultiPartSectionRows
                              ? taxMode === 'taxes_extra' || taxMode === 'vat_excluded_extra'
                                ? 'Combined Subtotal (Excl. VAT)'
                                : 'Combined Subtotal'
                              : 'Subtotal';
                            renderedAboveNodes.push(
                              <div
                                key="std_subtotal"
                                className={`flex justify-between py-0.5 ${
                                  showMultiPartSectionRows
                                    ? 'border-t border-slate-200 pt-1 mt-0.5'
                                    : borderCls
                                } text-[var(--block-base)] ${
                                  rowOpts.subtotal?.isHighlight
                                    ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                    : isRowBold || showMultiPartSectionRows
                                    ? 'font-bold text-slate-900'
                                    : 'text-slate-600'
                                }`}
                              >
                                <span>{(labels.subtotal || defaultSubtotalLabel).replace(/:$/, '')}:</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    isRowBold || showMultiPartSectionRows
                                      ? 'font-extrabold text-slate-950'
                                      : 'font-semibold text-slate-800'
                                  }`}
                                >
                                  {formatCurrency(displaySubtotal)}
                                </span>
                              </div>
                            );
                            return;
                          }
                          if (rowKey === 'freight') {
                            if (vis.freight === false || Number(quotation.freight_amount) <= 0) return;
                            const isRowBold = rowOpts.freight?.isBold || rowOpts.freight?.isHighlight;
                            renderedAboveNodes.push(
                              <div
                                key="std_freight"
                                className={`flex justify-between py-0.5 ${borderCls} text-[var(--block-base)] ${
                                  rowOpts.freight?.isHighlight
                                    ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                    : isRowBold
                                    ? 'font-bold text-slate-900'
                                    : 'text-slate-600'
                                }`}
                              >
                                <span>{(labels.freight || 'Freight / Logistics').replace(/:$/, '')}:</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    isRowBold ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                                  }`}
                                >
                                  {formatCurrency(quotation.freight_amount)}
                                </span>
                              </div>
                            );
                            return;
                          }
                          if (rowKey === 'tax') {
                            if (vis.tax === false || quotation.tax_mode === 'vat_hidden') return;
                            const isRowBold = rowOpts.tax?.isBold || rowOpts.tax?.isHighlight;
                            if (quotation.tax_mode === 'tax_calculated') {
                              renderedAboveNodes.push(
                                <div
                                  key="std_tax"
                                  className={`flex justify-between py-0.5 ${borderCls} text-[var(--block-base)] ${
                                    rowOpts.tax?.isHighlight
                                      ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                      : isRowBold
                                      ? 'font-bold text-slate-900'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  <span>
                                    {(labels.tax || `VAT (${taxRate}%)`).replace(/:$/, '')}:
                                  </span>
                                  <span
                                    className={`font-mono tabular-nums ${
                                      isRowBold ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                                    }`}
                                  >
                                    {formatCurrency(displayTaxAmount)}
                                  </span>
                                </div>
                              );
                              return;
                            }
                            if (quotation.tax_mode === 'vat_excluded_extra') {
                              renderedAboveNodes.push(
                                <div
                                  key="std_tax"
                                  className={`py-0.5 ${borderCls} text-slate-600 space-y-0.5 text-[var(--block-base)]`}
                                >
                                  <div
                                    className={`flex justify-between ${
                                      rowOpts.tax?.isHighlight
                                        ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                        : isRowBold
                                        ? 'font-bold text-slate-900'
                                        : ''
                                    }`}
                                  >
                                    <span>
                                      {(labels.tax || `VAT (${taxRate}% Extra as Applicable)`).replace(/:$/, '')}:
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums ${
                                        isRowBold ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                                      }`}
                                    >
                                      VAT Extra as Applicable
                                    </span>
                                  </div>
                                  <p className="text-[calc(var(--block-base)*0.85)] text-amber-700 not-italic font-medium">
                                    * VAT {taxRate}% Extra as Applicable to client account
                                  </p>
                                </div>
                              );
                              return;
                            }
                            if (quotation.tax_mode === 'taxes_extra') {
                              renderedAboveNodes.push(
                                <div
                                  key="std_tax"
                                  className={`py-0.5 ${borderCls} text-slate-600 space-y-0.5 text-[var(--block-base)]`}
                                >
                                  <div
                                    className={`flex justify-between ${
                                      rowOpts.tax?.isHighlight
                                        ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                        : isRowBold
                                        ? 'font-bold text-slate-900'
                                        : ''
                                    }`}
                                  >
                                    <span>
                                      {(labels.tax || `VAT (${taxRate}%)`).replace(/:$/, '')}:
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums ${
                                        isRowBold ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                                      }`}
                                    >
                                      {formatCurrency(displayTaxAmount)}
                                    </span>
                                  </div>
                                  {!isPurchaseOrder && !isDebitNote && !isMaterialReturnNote && !isPaymentVoucher && (
                                    <p className="text-[calc(var(--block-base)*0.85)] text-amber-700 not-italic">
                                      * Taxes EXTRA to client account as applicable
                                    </p>
                                  )}
                                </div>
                              );
                              return;
                            }
                            if (quotation.tax_mode === 'tax_exempt') {
                              renderedAboveNodes.push(
                                <div
                                  key="std_tax"
                                  className={`flex justify-between text-slate-600 py-0.5 ${borderCls} items-center text-[var(--block-base)]`}
                                >
                                  <span>Tax Status:</span>
                                  <span className="px-1.5 py-0.5 text-[calc(var(--block-base)*0.85)] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 rounded">
                                    0% Zero-Rated / Export
                                  </span>
                                </div>
                              );
                              return;
                            }
                            return;
                          }

                          // Otherwise check custom row in aboveGrandCustomRows
                          const cr = aboveGrandCustomRows.find((r) => r.id === rowKey);
                          if (!cr || cr.enabled === false) return;
                          if (shouldHideCustomRow(cr, tokenContext) || (!cr.label && !cr.value)) return;
                          const isBoldOrHighlight = Boolean(cr.isHighlight || cr.isBold);
                          renderedAboveNodes.push(
                            <div
                              key={cr.id}
                              className={`flex justify-between py-0.5 ${borderCls} text-[var(--block-base)] ${
                                cr.isHighlight
                                  ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                  : cr.isBold
                                  ? 'font-bold text-slate-900'
                                  : 'text-slate-600'
                              }`}
                            >
                              <span className={isBoldOrHighlight ? 'font-bold text-slate-900' : ''}>
                                {resolveQuotationTokens(cr.label, tokenContext)}
                                {cr.label && !cr.label.trim().endsWith(':') ? ':' : ''}
                              </span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isBoldOrHighlight ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                                }`}
                              >
                                {renderResolvedQuotationText(cr.value, tokenContext)}
                              </span>
                            </div>
                          );
                        });

                        return renderedAboveNodes;
                      })()}

                      {/* Grand Total */}
                      {vis.grand_total !== false && (
                        <div
                          className="flex justify-between items-center pt-2 mt-1 border-t-2 font-extrabold"
                          style={{ borderColor: themePalette.primaryHex }}
                        >
                          <span className="text-slate-900 uppercase tracking-tight text-[calc(var(--block-base)*1.15)]">
                            {hasMultiOptions
                              ? 'Combined Grand Total:'
                              : `${labels.grand_total || 'Grand Total'}${
                                  (labels.grand_total || 'Grand Total').trim().endsWith(':') ? '' : ':'
                                }`}
                          </span>
                          <span
                            className="font-mono tabular-nums font-bold text-[calc(var(--block-base)*1.35)]"
                            style={{ color: themePalette.textAccent }}
                          >
                            {formatCurrency(displayGrandTotal)}
                          </span>
                        </div>
                      )}

                      {/* Optional VAT / Tax Footnote Override Under Grand Total */}
                      {vis.vat_note !== false &&
                        blockConfig?.vatNoteOverride &&
                        blockConfig.vatNoteOverride.trim() !== '' && (
                          <div className="text-[calc(var(--block-base)*0.86)] text-slate-500 pt-0.5">
                            {renderResolvedQuotationText(blockConfig.vatNoteOverride, tokenContext)}
                          </div>
                        )}

                      {/* Auto-Calculated Alternate Total (Including Optional Items) — auto-hides when 0 optional items */}
                      {alternateTotalRowNode}

                      {/* Custom Financial Rows Below Grand Total (e.g. Less Advance, Net Payable, Rebate) */}
                      {(blockConfig?.customRows || [])
                        .filter((cr) => (cr.placement || cr.position) === 'below_grand_total')
                        .map((cr) => {
                          if (cr.enabled === false) return null;
                          if (shouldHideCustomRow(cr, tokenContext) || (!cr.label && !cr.value)) return null;
                          const isBoldOrHighlight = Boolean(cr.isHighlight || cr.isBold);
                          return (
                            <div
                              key={cr.id}
                              className={`flex justify-between py-0.5 mt-1 ${rowBorderClass} text-[var(--block-base)] ${
                                cr.isHighlight
                                  ? 'bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded font-bold text-slate-900'
                                  : cr.isBold
                                  ? 'font-bold text-slate-900'
                                  : 'text-slate-600'
                              }`}
                            >
                              <span className={isBoldOrHighlight ? 'font-bold text-slate-900' : ''}>
                                {resolveQuotationTokens(cr.label, tokenContext)}
                                {cr.label && !cr.label.trim().endsWith(':') ? ':' : ''}
                              </span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isBoldOrHighlight ? 'font-extrabold text-slate-950' : 'font-semibold text-slate-800'
                                }`}
                              >
                                {renderResolvedQuotationText(cr.value, tokenContext)}
                              </span>
                            </div>
                          );
                        })}

                      {/* Amount in Words */}
                      {showAmountInWords !== false && displayGrandTotal > 0 && (
                        <div
                          className={`text-[calc(var(--block-base)*0.95)] font-medium text-slate-700 not-italic ${rowBorderClass} pt-1.5 mt-1.5 break-words`}
                        >
                          <span className="font-semibold text-slate-800 not-italic">
                            Amount in Words ({currency || 'AED'}):{' '}
                          </span>
                          <span className="not-italic">{amountToWords(displayGrandTotal, currency)}</span>
                        </div>
                      )}
                    </>
                  )}
                  {!showCombinedGrandTotal && alternateTotalRowNode}
                </>
              );
            })()}
          </div>
        </div>
      );
    };

    const renderRemittanceBlock = (blockConfig?: QuotationBlockConfig) => {
      const vis = blockConfig?.visibleFields || {};
      const labels = blockConfig?.fieldLabels || {};
      const rowOpts = blockConfig?.fieldRowOptions || {};

      const normalizeBankKey = (rawKey: string): string => {
        if (rawKey === 'bankName') return 'bank_name';
        if (rawKey === 'beneficiaryName') return 'beneficiary';
        if (rawKey === 'accountNumber') return 'account_number';
        if (rawKey === 'swiftCode') return 'swift';
        if (rawKey === 'branchName') return 'branch';
        return rawKey;
      };

      const getBankRowOpt = (snakeKey: string, camelKey: string) =>
        rowOpts[snakeKey] || rowOpts[camelKey] || {};

      const unifiedRowMap: Record<string, StandardizedKeyValueRowItem | null> = resolvedBank
        ? {
            bank_name:
              vis.bankName !== false &&
              vis.bank_name !== false &&
              !isFieldOmitted('bank_name', omittedFields) &&
              resolvedBank.bankName
                ? {
                    key: 'bank_name',
                    label: (labels.bank_name || labels.bankName || 'Bank').replace(/:$/, ''),
                    value: resolvedBank.bankName,
                    isBold: getBankRowOpt('bank_name', 'bankName').isBold ?? true,
                    isHighlight: getBankRowOpt('bank_name', 'bankName').isHighlight,
                    breakAfter: getBankRowOpt('bank_name', 'bankName').breakAfter,
                    fullWidth: getBankRowOpt('bank_name', 'bankName').fullWidth
                  }
                : null,
            beneficiary:
              vis.beneficiaryName !== false &&
              vis.beneficiary !== false &&
              !isFieldOmitted('account_name', omittedFields) &&
              resolvedBank.beneficiaryName
                ? {
                    key: 'beneficiary',
                    label: (labels.beneficiary || labels.beneficiaryName || 'Beneficiary').replace(/:$/, ''),
                    value: resolvedBank.beneficiaryName,
                    isBold: getBankRowOpt('beneficiary', 'beneficiaryName').isBold,
                    isHighlight: getBankRowOpt('beneficiary', 'beneficiaryName').isHighlight,
                    breakAfter: getBankRowOpt('beneficiary', 'beneficiaryName').breakAfter,
                    fullWidth: getBankRowOpt('beneficiary', 'beneficiaryName').fullWidth
                  }
                : null,
            account_number:
              vis.accountNumber !== false &&
              vis.account_number !== false &&
              !isFieldOmitted('account_no', omittedFields) &&
              resolvedBank.accountNumber
                ? {
                    key: 'account_number',
                    label: (labels.account_number || labels.accountNumber || 'Account No').replace(/:$/, ''),
                    value: resolvedBank.accountNumber,
                    isMono: true,
                    isBold: getBankRowOpt('account_number', 'accountNumber').isBold,
                    isHighlight: getBankRowOpt('account_number', 'accountNumber').isHighlight,
                    breakAfter: getBankRowOpt('account_number', 'accountNumber').breakAfter,
                    fullWidth: getBankRowOpt('account_number', 'accountNumber').fullWidth
                  }
                : null,
            iban:
              vis.iban !== false &&
              !isFieldOmitted('iban', omittedFields) &&
              resolvedBank.iban
                ? {
                    key: 'iban',
                    label: (labels.iban || 'IBAN').replace(/:$/, ''),
                    value: resolvedBank.iban,
                    isMono: true,
                    isBold: getBankRowOpt('iban', 'iban').isBold ?? true,
                    isHighlight: getBankRowOpt('iban', 'iban').isHighlight,
                    breakAfter: getBankRowOpt('iban', 'iban').breakAfter,
                    fullWidth: getBankRowOpt('iban', 'iban').fullWidth
                  }
                : null,
            swift:
              vis.swiftCode !== false &&
              vis.swift !== false &&
              !isFieldOmitted('swift', omittedFields) &&
              resolvedBank.swiftCode
                ? {
                    key: 'swift',
                    label: (labels.swift || labels.swiftCode || 'SWIFT / BIC').replace(/:$/, ''),
                    value: resolvedBank.swiftCode,
                    isMono: true,
                    isBold: getBankRowOpt('swift', 'swiftCode').isBold,
                    isHighlight: getBankRowOpt('swift', 'swiftCode').isHighlight,
                    breakAfter: getBankRowOpt('swift', 'swiftCode').breakAfter,
                    fullWidth: getBankRowOpt('swift', 'swiftCode').fullWidth
                  }
                : null,
            branch:
              vis.branchName !== false &&
              vis.branch !== false &&
              resolvedBank.branchName
                ? {
                    key: 'branch',
                    label: (labels.branch || labels.branchName || 'Branch').replace(/:$/, ''),
                    value: resolvedBank.branchName,
                    isBold: getBankRowOpt('branch', 'branchName').isBold,
                    isHighlight: getBankRowOpt('branch', 'branchName').isHighlight,
                    breakAfter: getBankRowOpt('branch', 'branchName').breakAfter,
                    fullWidth: getBankRowOpt('branch', 'branchName').fullWidth
                  }
                : null,
            currency:
              vis.currency === true && resolvedBank.currency
                ? {
                    key: 'currency',
                    label: (labels.currency || 'Currency').replace(/:$/, ''),
                    value: resolvedBank.currency,
                    isMono: true,
                    isBold: getBankRowOpt('currency', 'currency').isBold,
                    isHighlight: getBankRowOpt('currency', 'currency').isHighlight,
                    breakAfter: getBankRowOpt('currency', 'currency').breakAfter,
                    fullWidth: getBankRowOpt('currency', 'currency').fullWidth
                  }
                : null
          }
        : {};

      const customRowsList = blockConfig?.customRows || [];
      customRowsList.forEach((cr) => {
        if (cr.enabled !== false && !shouldHideCustomRow(cr, tokenContext) && (cr.label || cr.value)) {
          unifiedRowMap[cr.id] = {
            key: cr.id,
            label: resolveQuotationTokens(cr.label || 'Detail', tokenContext).replace(/:$/, ''),
            value: renderResolvedQuotationText(cr.value, tokenContext),
            breakAfter: cr.breakAfter,
            fullWidth: cr.fullWidth,
            isBold: cr.isBold,
            isHighlight: cr.isHighlight
          };
        }
      });

      const defaultBuiltInOrder = [
        'bank_name',
        'beneficiary',
        'account_number',
        'iban',
        'swift',
        'branch',
        'currency'
      ];
      const allAvailableKeys = [
        ...defaultBuiltInOrder,
        ...customRowsList.map((r) => r.id)
      ];
      const normalizedRawOrder =
        blockConfig?.fieldOrder && blockConfig.fieldOrder.length > 0
          ? blockConfig.fieldOrder.map(normalizeBankKey)
          : allAvailableKeys;
      const unifiedOrder = [
        ...normalizedRawOrder.filter((k, i) => allAvailableKeys.includes(k) && normalizedRawOrder.indexOf(k) === i),
        ...allAvailableKeys.filter((k) => !normalizedRawOrder.includes(k))
      ];

      const orderedBankRows: StandardizedKeyValueRowItem[] = [];
      unifiedOrder.forEach((k) => {
        if (unifiedRowMap[k]) orderedBankRows.push(unifiedRowMap[k]!);
      });

      return (
        <div
          className="remittance-card break-inside-avoid page-break-inside-avoid flex-1 flex flex-col justify-between w-full"
          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div>
            {renderBlockSectionHeader(
              blockConfig,
              isPurchaseOrder ? 'Vendor Invoicing & Delivery Instructions' : 'Bank Remittance Details',
              Landmark,
              blockConfig?.subtitleOverride
            )}
            {orderedBankRows.length > 0 ? (
              renderStandardizedKeyValueRows(blockConfig, orderedBankRows)
            ) : (
              <div className="text-[var(--block-base)] text-slate-500 italic p-2 mt-1">
                Thank you for your business. Please contact us for electronic wire instructions.
              </div>
            )}
            {blockConfig?.customNote && blockConfig.customNote.trim() !== '' && (
              <p className="text-[calc(var(--block-base)*0.9)] text-slate-600 mt-2 pt-1.5 border-t border-slate-200/60 whitespace-pre-line">
                {renderResolvedQuotationText(blockConfig.customNote, tokenContext)}
              </p>
            )}
          </div>
        </div>
      );
    };

    const stampSigOverlay = resolveStampSignatureOverlayConfig(
      resolvedFooterConfig,
      quotation,
      profile
    );
    const resolvedCompanySealUrl = stampSigOverlay.activeSealUrl;

    const isSignatoryBlockSelected =
      activeSelectedSection === 'signatory' || activeSelectedSection === 'signatories';

    const renderSignatoryBlock = (blockConfig?: QuotationBlockConfig) => {
      const blockAlign: QuotationSignatoryBlockAlign =
        resolvedFooterConfig.signatoryBlockAlign ||
        (footerLayoutMode === 'seller_only' ? 'space_between' : 'right');

      const textAlign: QuotationSignatoryTextAlign =
        resolvedFooterConfig.signatoryTextAlign || 'center';

      const stampPlacement: QuotationStampPlacement =
        resolvedFooterConfig.stampPlacement || 'left';

      const verticalSpacing: QuotationSignatureVerticalSpacing =
        resolvedFooterConfig.signatureVerticalSpacing || 'standard';

      const lineWidth: QuotationSignatureLineWidth =
        resolvedFooterConfig.signatureLineWidth || 'standard';

      const showForAndOnBehalf =
        resolvedFooterConfig.showForAndOnBehalf !== undefined
          ? resolvedFooterConfig.showForAndOnBehalf
          : footerLayoutMode === 'seller_only';

      const forAndOnBehalfText = renderResolvedQuotationText(
        (resolvedFooterConfig.forAndOnBehalfText && resolvedFooterConfig.forAndOnBehalfText.trim()) ||
          `For and on behalf of ${senderEntityName || 'Company'}`,
        tokenContext
      );

      const showDateSignedLine = Boolean(resolvedFooterConfig.showDateSignedLine);
      const showSignatoryPhone = Boolean(resolvedFooterConfig.showSignatoryPhone);
      const showSignatoryEmail = Boolean(resolvedFooterConfig.showSignatoryEmail);
      const contactFormat = resolvedFooterConfig.signatoryContactFormat || 'icon';
      const visibleSigLines = resolvedFooterConfig.visibleSignatoryLines || {};
      const lineStyles = resolvedFooterConfig.signatoryLineStyles || {};
      const lineOrder: Array<'name' | 'title' | 'phone' | 'email' | 'custom' | 'date'> =
        resolvedFooterConfig.signatoryLineOrder && resolvedFooterConfig.signatoryLineOrder.length > 0
          ? resolvedFooterConfig.signatoryLineOrder
          : ['name', 'title', 'phone', 'email', 'custom', 'date'];

      const customLines: QuotationSignatoryCustomLine[] = Array.isArray(
        resolvedFooterConfig.signatoryCustomLines
      )
        ? resolvedFooterConfig.signatoryCustomLines
        : [];

      const getLineStyleInfo = (
        lineKey: string,
        defaultWeight: 'normal' | 'medium' | 'bold',
        defaultColor: 'default' | 'muted' | 'accent'
      ) => {
        const cfg = lineStyles[lineKey] || {};
        const w = cfg.weight || defaultWeight;
        const c = cfg.color || defaultColor;
        const weightClass =
          w === 'bold' ? 'font-bold' : w === 'medium' ? 'font-medium' : 'font-normal';
        const colorClass =
          c === 'muted'
            ? 'text-slate-500'
            : c === 'default'
            ? 'text-slate-800'
            : '';
        const colorStyle: React.CSSProperties =
          c === 'accent' ? { color: themePalette.textAccent } : {};
        return { weightClass, colorClass, colorStyle };
      };

      const containerJustifyClass =
        blockAlign === 'left'
          ? 'justify-start'
          : blockAlign === 'center'
          ? 'justify-center'
          : blockAlign === 'space_between'
          ? 'justify-between'
          : 'justify-end';

      const textAlignmentClass =
        textAlign === 'left'
          ? 'text-left items-start'
          : textAlign === 'right'
          ? 'text-right items-end'
          : 'text-center items-center';

      const signatureSpaceHeightMm =
        typeof resolvedFooterConfig.signatureSpaceHeightMm === 'number'
          ? Math.max(12, Math.min(60, resolvedFooterConfig.signatureSpaceHeightMm))
          : verticalSpacing === 'compact'
          ? 18
          : verticalSpacing === 'spacious'
          ? 32
          : 25;

      const sigAnchorHeightClass =
        verticalSpacing === 'compact'
          ? 'min-h-[18mm]'
          : verticalSpacing === 'spacious'
          ? 'min-h-[32mm]'
          : 'min-h-[25mm]';

      const sigLineClass =
        lineWidth === 'none'
          ? 'hidden'
          : lineWidth === 'narrow'
          ? 'w-20 border-b border-slate-300 mb-1.5'
          : lineWidth === 'wide'
          ? 'w-36 border-b border-slate-300 mb-1.5'
          : 'w-28 border-b border-slate-300 mb-1.5';

      const renderSealBox = (extraPositionClass = '') => {
        if (!resolvedShowCompanySeal) return null;
        return (
          <div
            onClick={
              isInteractive
                ? (e) => {
                    e.stopPropagation();
                    if (onSelectSection) {
                      onSelectSection('signatory', 'stamp');
                    } else if (onSelectBlock) {
                      onSelectBlock('signatory');
                    }
                  }
                : undefined
            }
            title={isInteractive ? 'Click to inspect & adjust Company Stamp / Seal' : undefined}
            style={{ minHeight: `${signatureSpaceHeightMm}mm` }}
            className={`company-seal-box w-20 ${sigAnchorHeightClass} shrink-0 flex flex-col items-center justify-center overflow-visible relative z-20 ${
              isInteractive ? 'cursor-pointer' : ''
            } ${extraPositionClass}`}
          >
            {resolvedCompanySealUrl ? (
              <img
                src={resolvedCompanySealUrl}
                alt="Company Seal"
                style={{
                  position: 'absolute',
                  bottom: '4px',
                  height: `${stampSigOverlay.sealSizePx}px`,
                  width: 'auto',
                  maxWidth: 'none',
                  transform: stampSigOverlay.sealTransformStyle,
                  mixBlendMode: stampSigOverlay.inkMultiplyBlend ? 'multiply' : 'normal'
                }}
                className={`object-contain mx-auto opacity-95 select-none z-20 ${
                  isInteractive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                }`}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            ) : (
              <>
                <div className="company-seal-placeholder h-12 w-12 rounded-full border border-dashed border-slate-300 flex items-center justify-center text-center p-1">
                  <span className={`${typoScale.micro} font-mono uppercase tracking-wider text-slate-400 leading-tight`}>
                    Official Seal
                  </span>
                </div>
                {stampSigOverlay.showCompanySealLabel && (
                  <span className="text-[calc(var(--block-base)*0.85)] text-slate-400 mt-0.5 uppercase tracking-wider">
                    Company Seal
                  </span>
                )}
              </>
            )}
          </div>
        );
      };

      const renderSingleSignatoryColumn = (
        sig: {
          name: string;
          title: string;
          signature_url?: string;
          opening_line?: string;
          closing_salutation?: string;
          phone_prefix?: string;
          phone?: string;
          email_prefix?: string;
          email?: string;
          show_stamp_or_signature?: boolean;
        },
        sIdx: number
      ) => {
        const resolvedSignatureImgUrl =
          (sIdx === 0 ? stampSigOverlay.activeSignatureUrl : resolvedFooterConfig.secondarySignatureImageUrl) ||
          sig.signature_url ||
          '';
        const showStampOrSigForCol =
          sig.show_stamp_or_signature !== undefined
            ? sig.show_stamp_or_signature
            : sIdx === 0
            ? resolvedFooterConfig.primaryShowStampOrSignature !== false
            : resolvedFooterConfig.secondaryShowStampOrSignature !== false;
        const useUploadedSignatureImage =
          showStampOrSigForCol &&
          Boolean(resolvedSignatureImgUrl) &&
          (signatureStyle === 'image' ||
            Boolean(quotation.signature_image_url) ||
            Boolean(stampSigOverlay.activeSignatureUrl) ||
            Boolean(sig.signature_url));
        const nameFieldKey = sIdx === 0 ? 'primary_signatory_name' : 'secondary_signatory_name';
        const titleFieldKey = sIdx === 0 ? 'primary_signatory_title' : 'secondary_signatory_title';

        const openingLine = (
          sig.opening_line ??
          (sIdx === 0 ? resolvedFooterConfig.primaryOpeningLine : resolvedFooterConfig.secondaryOpeningLine) ??
          ''
        ).trim();
        const closingSalutation = (
          sig.closing_salutation ??
          (sIdx === 0 ? resolvedFooterConfig.primaryClosingSalutation : resolvedFooterConfig.secondaryClosingSalutation) ??
          ''
        ).trim();

        const phonePrefix = (
          sig.phone_prefix ??
          (sIdx === 0 ? resolvedFooterConfig.primaryPhonePrefix : resolvedFooterConfig.secondaryPhonePrefix) ??
          'Mob:'
        ).trim();
        const emailPrefix = (
          sig.email_prefix ??
          (sIdx === 0 ? resolvedFooterConfig.primaryEmailPrefix : resolvedFooterConfig.secondaryEmailPrefix) ??
          'Email:'
        ).trim();

        const sigPhone = resolveQuotationTokens(
          sig.phone ||
            (sIdx === 0
              ? resolvedFooterConfig.signatoryPhone || senderPhone || ''
              : resolvedFooterConfig.secondarySignatoryPhone || ''),
          tokenContext
        ).trim();
        const sigEmail = resolveQuotationTokens(
          sig.email ||
            (sIdx === 0
              ? resolvedFooterConfig.signatoryEmail || senderEmail || user?.email || ''
              : resolvedFooterConfig.secondarySignatoryEmail || ''),
          tokenContext
        ).trim();

        const applicableCustomLines = customLines.filter((line) => {
          if (!line.value && !line.label) return false;
          const target = line.target || 'primary';
          if (target === 'both') return true;
          return sIdx === 0 ? target === 'primary' : target === 'secondary';
        });

        const nameStyle = getLineStyleInfo('name', 'bold', 'default');
        const titleStyle = getLineStyleInfo('title', 'normal', 'muted');
        const phoneStyle = getLineStyleInfo('phone', 'normal', 'muted');
        const emailStyle = getLineStyleInfo('email', 'normal', 'muted');
        const customStyle = getLineStyleInfo('custom', 'medium', 'default');

        const renderDetailLine = (lineType: 'name' | 'title' | 'phone' | 'email' | 'custom' | 'date') => {
          if (visibleSigLines[lineType] === false) return null;

          if (lineType === 'name') {
            return (
              <p
                key="sig-name"
                className={`${nameStyle.weightClass} ${nameStyle.colorClass} text-[calc(var(--block-base)*1.08)] leading-tight relative z-30`}
                style={nameStyle.colorStyle}
              >
                <EditableCanvasText
                  value={sig.name}
                  renderedDisplay={renderResolvedQuotationText(sig.name, tokenContext)}
                  fieldKey={nameFieldKey}
                  canEdit={canEditCanvasInline}
                  onCommit={onInlineFieldEdit}
                  rawFieldValues={inlineRawFieldValues}
                />
              </p>
            );
          }

          if (lineType === 'title' && sig.title && sig.title.trim()) {
            return (
              <p
                key="sig-title"
                className={`${titleStyle.weightClass} ${titleStyle.colorClass} text-[calc(var(--block-base)*0.95)] leading-tight mt-0.5 relative z-30`}
                style={titleStyle.colorStyle}
              >
                <EditableCanvasText
                  value={sig.title}
                  renderedDisplay={renderResolvedQuotationText(sig.title, tokenContext)}
                  fieldKey={titleFieldKey}
                  canEdit={canEditCanvasInline}
                  onCommit={onInlineFieldEdit}
                  rawFieldValues={inlineRawFieldValues}
                />
              </p>
            );
          }

          if (lineType === 'phone' && (showSignatoryPhone || Boolean(sig.phone)) && sigPhone) {
            const formattedPrefix = phonePrefix
              ? phonePrefix.endsWith(':')
                ? phonePrefix
                : `${phonePrefix}:`
              : 'Mob:';
            return (
              <p
                key="sig-phone"
                className={`${phoneStyle.weightClass} ${phoneStyle.colorClass} text-[calc(var(--block-base)*0.92)] leading-tight mt-0.5 flex items-center gap-1`}
                style={phoneStyle.colorStyle}
              >
                {contactFormat === 'icon' && <Phone className="w-2.5 h-2.5 text-slate-400 shrink-0" />}
                {contactFormat !== 'plain' && (
                  <span className="text-slate-700 font-semibold">{formattedPrefix}</span>
                )}
                <span>{renderResolvedQuotationText(sigPhone, tokenContext)}</span>
              </p>
            );
          }

          if (lineType === 'email' && (showSignatoryEmail || Boolean(sig.email)) && sigEmail) {
            const cleanMail = sigEmail.trim();
            const formattedEmailPrefix = emailPrefix
              ? emailPrefix.endsWith(':')
                ? emailPrefix
                : `${emailPrefix}:`
              : 'Email:';
            return (
              <p
                key="sig-email"
                className={`${emailStyle.weightClass} ${emailStyle.colorClass} text-[calc(var(--block-base)*0.92)] leading-tight mt-0.5 flex items-center gap-1 flex-wrap`}
                style={emailStyle.colorStyle}
              >
                {contactFormat === 'icon' && <Mail className="w-2.5 h-2.5 text-slate-400 shrink-0" />}
                {contactFormat !== 'plain' && (
                  <span className="text-slate-700 font-semibold">{formattedEmailPrefix}</span>
                )}
                <a
                  href={`mailto:${cleanMail}`}
                  onClick={(e) => e.stopPropagation()}
                  className="text-blue-600 underline hover:text-blue-800 font-medium break-all"
                >
                  {cleanMail}
                </a>
              </p>
            );
          }

          if (lineType === 'custom' && applicableCustomLines.length > 0) {
            return (
              <React.Fragment key="sig-custom">
                {applicableCustomLines.map((line) => (
                  <p
                    key={line.id}
                    className={`${customStyle.weightClass} ${customStyle.colorClass} text-[calc(var(--block-base)*0.88)] leading-tight mt-0.5`}
                    style={customStyle.colorStyle}
                  >
                    {line.label && contactFormat !== 'plain' ? (
                      <>
                        <span className="text-slate-400 font-medium">
                          {resolveQuotationTokens(line.label, tokenContext)}:{' '}
                        </span>
                        <span>{renderResolvedQuotationText(line.value, tokenContext)}</span>
                      </>
                    ) : (
                      <span>{renderResolvedQuotationText(line.value, tokenContext)}</span>
                    )}
                  </p>
                ))}
              </React.Fragment>
            );
          }

          if (lineType === 'date' && showDateSignedLine) {
            return (
              <p key="sig-date" className="text-[calc(var(--block-base)*0.85)] text-slate-500 mt-1.5 pt-0.5">
                Date: <span className="inline-block w-20 border-b border-slate-300 ml-1" />
              </p>
            );
          }

          return null;
        };

        return (
          <div
            key={sIdx}
            className={`flex flex-col ${textAlignmentClass} min-w-[140px] overflow-visible relative`}
          >
            {openingLine && (
              <p className="text-[calc(var(--block-base)*0.96)] font-medium text-slate-800 leading-snug mb-0.5">
                {renderResolvedQuotationText(openingLine, tokenContext)}
              </p>
            )}
            {closingSalutation && (
              <p
                className={`text-[calc(var(--block-base)*1.0)] font-bold text-slate-900 leading-snug ${
                  showStampOrSigForCol ? 'mb-1' : 'mb-1.5'
                }`}
              >
                {renderResolvedQuotationText(closingSalutation, tokenContext)}
              </p>
            )}

            {/* Dedicated signature & stamp space — completely collapsed when showStampOrSigForCol is false (Executive Text-Only Mode) */}
            {showStampOrSigForCol && (
              <>
                <div
                  onClick={
                    isInteractive
                      ? (e) => {
                          e.stopPropagation();
                          if (onSelectSection) {
                            onSelectSection('signatory', 'signature');
                          } else if (onSelectBlock) {
                            onSelectBlock('signatory');
                          }
                        }
                      : undefined
                  }
                  title={isInteractive ? 'Click to inspect & adjust Authorized Signature' : undefined}
                  style={{ minHeight: `${signatureSpaceHeightMm}mm` }}
                  className={`${sigAnchorHeightClass} w-32 flex items-end justify-center mb-1.5 pb-1 overflow-visible relative ${
                    isInteractive ? 'cursor-pointer' : ''
                  }`}
                >
                  {stampPlacement === 'overlay' && sIdx === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10 overflow-visible">
                      {renderSealBox('pointer-events-auto')}
                    </div>
                  )}
                  {useUploadedSignatureImage ? (
                    <img
                      src={resolvedSignatureImgUrl}
                      alt="Authorized Signature"
                      style={{
                        position: 'absolute',
                        bottom: '6px',
                        height: `${stampSigOverlay.signatureSizePx}px`,
                        width: 'auto',
                        maxWidth: 'none',
                        transform: stampSigOverlay.signatureTransformStyle,
                        mixBlendMode: stampSigOverlay.inkMultiplyBlend ? 'multiply' : 'normal'
                      }}
                      className={`object-contain mx-auto select-none z-20 ${
                        isInteractive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                      }`}
                    />
                  ) : signatureStyle === 'script' ? (
                    <span className="font-serif italic text-base text-slate-800 tracking-wide font-medium select-none transform -rotate-1 pb-1 z-20">
                      {sig.name}
                    </span>
                  ) : signatureStyle === 'image' ? (
                    <div className="h-8 w-24 border border-dashed border-slate-300 rounded flex items-center justify-center text-[calc(var(--block-base)*0.85)] text-slate-400 italic">
                      Digital Signature
                    </div>
                  ) : (
                    <div className="h-4" />
                  )}
                </div>

                <div className={sigLineClass} />
              </>
            )}

            {lineOrder.map((lineType) => renderDetailLine(lineType))}
          </div>
        );
      };

      const colGapClass =
        resolvedFooterConfig.signatoryColumnGap === 'compact'
          ? 'gap-6'
          : resolvedFooterConfig.signatoryColumnGap === 'wide'
          ? 'gap-12'
          : 'gap-8';

      const isDualSideBySide = resolvedSignatories.length === 2;
      const anySignatoryUsesStampBox = resolvedSignatories.some((sig, idx) =>
        sig.show_stamp_or_signature !== undefined
          ? sig.show_stamp_or_signature
          : idx === 0
          ? resolvedFooterConfig.primaryShowStampOrSignature !== false
          : resolvedFooterConfig.secondaryShowStampOrSignature !== false
      );

      return (
        <div
          className="signatory-card overflow-visible relative break-inside-avoid page-break-inside-avoid flex-1 flex flex-col justify-end w-full"
          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          {blockConfig?.titleOverride && (
            <div className="mb-1.5">
              {renderBlockSectionHeader(
                blockConfig,
                blockConfig.titleOverride,
                ShieldCheck,
                blockConfig.subtitleOverride
              )}
            </div>
          )}

          {/* When "For and on behalf of" is shown above a non-space_between layout */}
          {showForAndOnBehalf && (blockAlign !== 'space_between' || isDualSideBySide) && (
            <div
              className={`mb-1.5 ${
                blockAlign === 'left' || isDualSideBySide
                  ? 'text-left'
                  : blockAlign === 'center'
                  ? 'text-center'
                  : 'text-right'
              }`}
            >
              <p
                className="font-bold text-[calc(var(--block-base)*1.02)] uppercase tracking-wider"
                style={{ color: themePalette.textAccent }}
              >
                {forAndOnBehalfText}
              </p>
            </div>
          )}

          {isDualSideBySide ? (
            <div className={`grid grid-cols-2 ${colGapClass} items-start w-full overflow-visible relative`}>
              <div className="flex items-end gap-4 min-w-0">
                {stampPlacement === 'left' && anySignatoryUsesStampBox && renderSealBox()}
                {renderSingleSignatoryColumn(resolvedSignatories[0], 0)}
                {stampPlacement === 'center' && anySignatoryUsesStampBox && renderSealBox()}
              </div>
              <div className="flex items-end gap-4 min-w-0">
                {renderSingleSignatoryColumn(resolvedSignatories[1], 1)}
                {stampPlacement === 'right' && anySignatoryUsesStampBox && renderSealBox()}
              </div>
            </div>
          ) : (
            <div
              className={`flex items-center ${containerJustifyClass} gap-5 w-full overflow-visible relative`}
            >
              {blockAlign === 'space_between' && (
                <div className="text-left text-slate-600 pr-4">
                  {showForAndOnBehalf ? (
                    <>
                      <p
                        className="font-bold text-[calc(var(--block-base)*1.05)] uppercase tracking-wider"
                        style={{ color: themePalette.textAccent }}
                      >
                        {forAndOnBehalfText}
                      </p>
                      {anySignatoryUsesStampBox && (
                        <p className="text-slate-400 text-[calc(var(--block-base)*0.85)] mt-0.5">
                          {blockConfig?.subtitleOverride || 'Authorized Signatures & Official Seal'}
                        </p>
                      )}
                    </>
                  ) : anySignatoryUsesStampBox ? (
                    <p className="text-slate-400 text-[calc(var(--block-base)*0.85)] uppercase tracking-wider font-semibold">
                      {blockConfig?.subtitleOverride || 'Authorized Signatures'}
                    </p>
                  ) : null}
                </div>
              )}

              <div className="flex items-center gap-5 shrink-0 overflow-visible relative">
                {stampPlacement === 'left' && anySignatoryUsesStampBox && renderSealBox()}

                <div className={`flex items-end ${colGapClass} overflow-visible relative`}>
                  {stampPlacement === 'center' && anySignatoryUsesStampBox && renderSealBox()}
                  {resolvedSignatories.map((sig, sIdx) => renderSingleSignatoryColumn(sig, sIdx))}
                </div>

                {stampPlacement === 'right' && anySignatoryUsesStampBox && renderSealBox()}
              </div>
            </div>
          )}
        </div>
      );
    };

    const renderAcceptanceBlock = (
      blockConfig?: QuotationBlockConfig,
      placement: 'left' | 'right' | 'full' = 'full'
    ) => {
      const vis = blockConfig?.visibleFields || {};
      const labels = blockConfig?.fieldLabels || {};
      const rowOpts = blockConfig?.fieldRowOptions || {};

      type AcceptanceSlotEntry = {
        key: string;
        label: string;
        lineStyle: 'solid' | 'dotted' | 'box';
        fullWidth?: boolean;
      };

      const defaultSlotDefs: Array<{
        key: string;
        label: string;
        defaultLineStyle: 'solid' | 'dotted' | 'box';
        defaultOn: boolean;
      }> = [
        {
          key: 'signature',
          label: labels.signature || (isPurchaseOrder ? 'Authorized Vendor Signature' : 'Authorized Signature'),
          defaultLineStyle: 'solid',
          defaultOn: true
        },
        {
          key: 'name',
          label: labels.name || 'Signatory Name',
          defaultLineStyle: 'solid',
          defaultOn: true
        },
        {
          key: 'title',
          label: labels.title || 'Title / Designation',
          defaultLineStyle: 'solid',
          defaultOn: false
        },
        {
          key: 'po_number',
          label: labels.po_number || (isPurchaseOrder ? 'Supplier SO / Ref #' : 'PO Number'),
          defaultLineStyle: 'solid',
          defaultOn: false
        },
        {
          key: 'date',
          label: labels.date || 'Date',
          defaultLineStyle: 'solid',
          defaultOn: true
        },
        {
          key: 'stamp',
          label: labels.stamp || (isPurchaseOrder ? 'Vendor Stamp' : 'Company Stamp'),
          defaultLineStyle: 'dotted',
          defaultOn: true
        }
      ];

      const unifiedSlotMap: Record<string, AcceptanceSlotEntry | null> = {};
      defaultSlotDefs.forEach((slot) => {
        const isOn = vis[slot.key] !== undefined ? vis[slot.key] : slot.defaultOn;
        if (isOn) {
          unifiedSlotMap[slot.key] = {
            key: slot.key,
            label: slot.label,
            lineStyle: slot.defaultLineStyle,
            fullWidth: Boolean(rowOpts[slot.key]?.fullWidth)
          };
        }
      });

      const customSlots = blockConfig?.customAcceptanceSlots || [];
      customSlots.forEach((cs) => {
        if (cs.enabled !== false && cs.label) {
          const resolvedLbl = resolveQuotationTokens(cs.label, tokenContext);
          if (cs.emptyBehavior === 'hide' && !resolvedLbl.trim()) return;
          unifiedSlotMap[cs.id] = {
            key: cs.id,
            label: resolvedLbl || 'Field',
            lineStyle: cs.lineStyle || 'solid',
            fullWidth: Boolean(cs.fullWidth)
          };
        }
      });

      const legacyCustomRows = blockConfig?.customRows || [];
      legacyCustomRows.forEach((cr) => {
        if (
          !unifiedSlotMap[cr.id] &&
          cr.enabled !== false &&
          !shouldHideCustomRow(cr, tokenContext) &&
          (cr.label || cr.value)
        ) {
          unifiedSlotMap[cr.id] = {
            key: cr.id,
            label: resolveQuotationTokens(cr.label || cr.value || 'Field', tokenContext),
            lineStyle: 'solid',
            fullWidth: Boolean(cr.fullWidth)
          };
        }
      });

      const allSlotKeys = [
        ...defaultSlotDefs.map((s) => s.key),
        ...customSlots.map((cs) => cs.id),
        ...legacyCustomRows.map((cr) => cr.id).filter((id) => !customSlots.some((cs) => cs.id === id))
      ];
      const rawOrder =
        blockConfig?.fieldOrder && blockConfig.fieldOrder.length > 0
          ? blockConfig.fieldOrder
          : allSlotKeys;
      const unifiedOrder = [
        ...rawOrder.filter((k) => allSlotKeys.includes(k)),
        ...allSlotKeys.filter((k) => !rawOrder.includes(k))
      ];

      const activeSlots: AcceptanceSlotEntry[] = [];
      unifiedOrder.forEach((k) => {
        if (unifiedSlotMap[k]) activeSlots.push(unifiedSlotMap[k]!);
      });

      const effectiveLayout =
        blockConfig?.acceptanceLayout ||
        (placement === 'full' ? 'row_4col' : 'grid_2x2');

      const gridClass =
        effectiveLayout === 'compact'
          ? 'grid grid-cols-2 sm:grid-cols-3 gap-2 text-left pt-1.5'
          : effectiveLayout === 'grid_2x2' || placement !== 'full'
          ? 'grid grid-cols-2 gap-2.5 text-center pt-2'
          : activeSlots.length <= 3
          ? 'grid grid-cols-3 gap-3 text-center pt-2'
          : 'grid grid-cols-4 gap-3 text-center pt-2';

      return (
        <div
          className="acceptance-card break-inside-avoid page-break-inside-avoid w-full flex-1 flex flex-col justify-between"
          style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div>
            {renderBlockSectionHeader(
              blockConfig,
              isPurchaseOrder
                ? 'Supplier / Vendor Order Acknowledgment'
                : 'Customer Acceptance & Confirmation',
              FileCheck,
              isPurchaseOrder
                ? 'Sign & Return Copy to Confirm Order'
                : 'Sign & Return Copy with Purchase Order'
            )}
            {vis.statement !== false && (
              <p className="text-[var(--block-base)] text-slate-600 my-1 leading-snug">
                {blockConfig?.acceptanceStatementOverride &&
                blockConfig.acceptanceStatementOverride.trim() !== '' ? (
                  renderResolvedQuotationText(
                    blockConfig.acceptanceStatementOverride,
                    tokenContext
                  )
                ) : isPurchaseOrder ? (
                  <>
                    We hereby acknowledge and accept Purchase Order{' '}
                    <span className="font-semibold text-slate-800">
                      #{poMeta?.po_ref || quotation.formatted_quote_ref || quotation.quote_number}
                    </span>{' '}
                    in accordance with the specified items, prices, delivery schedule, and terms.
                  </>
                ) : (
                  <>
                    We hereby accept and approve this commercial offer{' '}
                    <span className="font-semibold text-slate-800">
                      #{quotation.formatted_quote_ref || quotation.quote_number}
                    </span>{' '}
                    in accordance with the specified quantities, prices, and terms.
                  </>
                )}
              </p>
            )}
          </div>

          {activeSlots.length > 0 && (
            <div className={`${gridClass} text-[var(--block-base)]`}>
              {activeSlots.map((slot) => (
                <div key={slot.key} className={slot.fullWidth ? 'col-span-full text-left' : ''}>
                  <span className="text-slate-400 text-[calc(var(--block-base)*0.85)] uppercase tracking-wider block">
                    {slot.label}
                  </span>
                  {slot.lineStyle === 'box' ? (
                    <div
                      className={`${
                        effectiveLayout === 'compact' ? 'h-5' : 'h-7'
                      } border border-dashed border-slate-300 rounded mt-1`}
                    />
                  ) : (
                    <div
                      className={`${
                        effectiveLayout === 'compact' ? 'h-3.5' : 'h-5'
                      } border-b border-slate-300 ${
                        slot.lineStyle === 'dotted' ? 'border-dotted' : ''
                      } mt-1`}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      );
    };

    const renderCustomPiece = (piece: QuotationBlockPiece): React.ReactNode => {
      if (!piece || piece.enabled === false) return null;
      const effectiveStyle = piece.textStyle || piece.style;
      const fmt = applyTextFormatStyle(effectiveStyle);

      if (piece.type === 'heading') {
        const headingFmt = applyTextFormatStyle({
          fontSize: effectiveStyle?.fontSize || 'lg',
          fontWeight: effectiveStyle?.fontWeight || 'bold',
          ...effectiveStyle
        });
        return (
          <div
            key={piece.id}
            className={`flex items-center gap-1.5 ${
              piece.showAccentBar !== false ? 'pb-1 border-b border-slate-200/80' : ''
            } ${headingFmt.className}`}
            style={headingFmt.style}
          >
            {piece.showAccentBar !== false && (
              <span
                className="w-1 h-3.5 rounded-full shrink-0"
                style={{ backgroundColor: themePalette.primaryHex }}
              />
            )}
            <span>{renderFormattedInlineSegment(piece.text || '')}</span>
          </div>
        );
      }

      if (piece.type === 'rich_text') {
        const paragraphs = String(piece.text || '').split('\n');
        return (
          <div key={piece.id} className={`space-y-1 ${fmt.className}`} style={fmt.style}>
            {paragraphs.map((line, lIdx) =>
              line.trim() === '' ? (
                <div key={lIdx} className="h-1.5" />
              ) : (
                <p key={lIdx}>{renderFormattedInlineSegment(line)}</p>
              )
            )}
          </div>
        );
      }

      if (piece.type === 'list') {
        const rawList = piece.listItems || piece.items || [];
        const items = rawList.filter((it) => String(it || '').trim() !== '');
        if (items.length === 0) return null;
        const lStyle = piece.listStyle || 'bullet';
        return (
          <div key={piece.id} className={`space-y-1 ${fmt.className}`} style={fmt.style}>
            {items.map((itemText, idx) => (
              <div key={idx} className="flex items-start gap-2">
                {lStyle === 'checkbox' || lStyle === 'check' ? (
                  <span
                    className="font-bold shrink-0"
                    style={{ color: themePalette.primaryHex }}
                  >
                    ✓
                  </span>
                ) : lStyle === 'numbered' ? (
                  <span className="font-mono font-semibold text-slate-500 shrink-0 min-w-[16px]">
                    {idx + 1}.
                  </span>
                ) : lStyle === 'dash' ? (
                  <span className="font-bold text-slate-400 shrink-0">—</span>
                ) : (
                  <span
                    className="font-bold shrink-0"
                    style={{ color: themePalette.primaryHex }}
                  >
                    •
                  </span>
                )}
                <span className="flex-1">{renderFormattedInlineSegment(itemText)}</span>
              </div>
            ))}
          </div>
        );
      }

      if (piece.type === 'field_rows') {
        const isFrozen = isQuotationSnapshotFrozen(quotation);
        const livePriceBasis = (quotation.price_basis || (!isFrozen ? enquiry?.price_basis : '') || '').trim();
        const liveDeliveryPeriod = (quotation.delivery_period || (!isFrozen ? enquiry?.delivery_period : '') || '').trim();
        const livePaymentTerms = (quotation.payment_terms || (!isFrozen ? enquiry?.payment_terms : '') || '').trim();
        const resolveFieldRowRawValue = (r: { label?: string; value?: string }) => {
          const cleanLbl = resolveQuotationTokens(r.label || '', tokenContext)
            .replace(/:$/, '')
            .trim()
            .toLowerCase();
          if (/^(?:price\s*basis|incoterms?)$/i.test(cleanLbl) && livePriceBasis) return livePriceBasis;
          if (/^(?:delivery(?:\s*period|\s*time|\s*schedule|\s*terms|\s*lead\s*time)?|lead\s*time)$/i.test(cleanLbl) && liveDeliveryPeriod) {
            return liveDeliveryPeriod;
          }
          if (/^(?:payment(?:\s*terms)?|terms\s*of\s*payment)$/i.test(cleanLbl) && livePaymentTerms) {
            return livePaymentTerms;
          }
          return r.value || '';
        };
        const activeRows = (piece.fieldRows || []).filter((r) => {
          if (r.enabled === false) return false;
          const resolvedVal = resolveQuotationTokens(resolveFieldRowRawValue(r), tokenContext).trim();
          const isEmptyOrDash = !resolvedVal || resolvedVal === '—';
          if (r.hideIfEmpty && isEmptyOrDash) return false;
          return true;
        });
        if (activeRows.length === 0) return null;
        const layout =
          piece.fieldLayout || (piece.gridColumns === 2 ? 'grid_2col' : 'split');
        const showDividers = piece.showRowDividers !== false;

        if (layout === 'table_4col') {
          return (
            <div key={piece.id} className="grid grid-cols-2 border border-slate-200 rounded overflow-hidden text-[var(--block-base)]">
              {activeRows.map((r, rIdx) => {
                const rawValToUse = resolveFieldRowRawValue(r);
                const resolvedVal = resolveQuotationTokens(rawValToUse, tokenContext).trim();
                const displayVal = resolvedVal ? renderFormattedInlineSegment(rawValToUse) : '—';
                return (
                  <div
                    key={r.id || rIdx}
                    className="grid grid-cols-2 border-b border-r border-slate-200 last:border-b-0"
                  >
                    <div className="px-2 py-1 bg-slate-50 font-semibold text-slate-600 truncate">
                      {renderFormattedInlineSegment(r.label)}
                    </div>
                    <div className={`px-2 py-1 bg-white ${r.valueBold ? 'font-bold text-slate-900' : 'text-slate-800'} truncate`}>
                      {displayVal}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        }

        const containerCls =
          layout === 'grid_2col'
            ? 'grid grid-cols-2 gap-x-4 gap-y-1'
            : 'space-y-1';

        return (
          <div key={piece.id} className={`${containerCls} ${fmt.className}`} style={fmt.style}>
            {activeRows.map((r, rIdx) => {
              const rawValToUse = resolveFieldRowRawValue(r);
              const resolvedVal = resolveQuotationTokens(rawValToUse, tokenContext).trim();
              const displayVal = resolvedVal ? renderFormattedInlineSegment(rawValToUse) : '—';
              return (
                <div
                  key={r.id || rIdx}
                  className={`flex items-baseline ${
                    layout === 'inline' ? 'justify-start gap-2' : 'justify-between gap-3'
                  } ${showDividers ? 'border-b border-slate-200/70 pb-1 last:border-b-0' : ''}`}
                >
                  <span className="font-semibold text-slate-500 shrink-0">
                    {renderFormattedInlineSegment(r.label)}
                    {r.label && !r.label.trim().endsWith(':') ? ':' : ''}
                  </span>
                  <span
                    className={`${layout === 'inline' ? 'text-left' : 'text-right'} ${
                      r.valueBold ? 'font-bold text-slate-900' : 'font-medium text-slate-800'
                    }`}
                  >
                    {displayVal}
                  </span>
                </div>
              );
            })}
          </div>
        );
      }

      if (piece.type === 'table') {
        const headers = piece.tableHeaders || ['Milestone / Item', 'Schedule', 'Amount / Notes'];
        const rows = piece.tableRows || [];
        const summaryRow = piece.tableSummaryRow;
        return (
          <div key={piece.id} className="w-full overflow-hidden rounded border border-slate-200">
            <table className="w-full border-collapse text-[var(--block-base)]">
              <thead>
                <tr
                  style={{
                    backgroundColor: themePalette.tintStrongBg,
                    color: themePalette.textAccent
                  }}
                >
                  {headers.map((h, hIdx) => (
                    <th
                      key={hIdx}
                      className={`px-2.5 py-1.5 font-bold uppercase tracking-wider border-b border-slate-200 ${
                        hIdx === headers.length - 1 && headers.length > 1 ? 'text-right' : 'text-left'
                      }`}
                    >
                      {renderFormattedInlineSegment(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, rIdx) => (
                  <tr key={rIdx} className="border-b border-slate-100 last:border-b-0 bg-white">
                    {headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-2.5 py-1.5 text-slate-800 ${
                          cIdx === headers.length - 1 && headers.length > 1
                            ? 'text-right font-mono tabular-nums'
                            : 'text-left'
                        }`}
                      >
                        {renderFormattedInlineSegment(r[cIdx] || '')}
                      </td>
                    ))}
                  </tr>
                ))}
                {summaryRow && summaryRow.some((cell) => String(cell || '').trim() !== '') && (
                  <tr
                    className="font-bold border-t border-slate-300"
                    style={{ backgroundColor: themePalette.tintBg }}
                  >
                    {headers.map((_, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-2.5 py-1.5 text-slate-900 ${
                          cIdx === headers.length - 1 && headers.length > 1
                            ? 'text-right font-mono tabular-nums'
                            : 'text-left'
                        }`}
                      >
                        {renderFormattedInlineSegment(summaryRow[cIdx] || '')}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        );
      }

      if (piece.type === 'money_summary') {
        const rows = (piece.moneyRows || []).filter((r) => r.enabled !== false);
        if (rows.length === 0) return null;

        const totalsBlockCfg = resolvedBlocks.find(
          (b) => b.id === 'totals' || b.type === 'totals'
        );
        const taxRateVal = Number(quotation.tax_rate_percent ?? 5);
        const taxModeVal = quotation.tax_mode || 'taxes_extra';
        const cleanFreightVal = Math.round((Number(quotation.freight_amount) || 0) * 100) / 100;

        let combinedNonAddonSub = 0;
        let discountLineItemsAmt = 0;
        const optSummaryMap = new Map<string, number>();

        rawLineItems.forEach((it) => {
          if (it.isCompositeContinuation) return;
          const rawOpt = String(it.option || it.option_group || '').trim();
          const optLower = rawOpt.toLowerCase();
          const lineVal = resolveLineItemSignedTotal(it);
          const isDiscountRow =
            (it as any).item_type === 'discount' ||
            (it as any).classification === 'Discount / Rebate';
          const isOptItem =
            Boolean(it.is_optional) ||
            optLower.includes('optional') ||
            optLower.includes('add-on');

          if (isDiscountRow && !isOptItem) {
            discountLineItemsAmt += Math.abs(lineVal);
          }

          if (isNamedOptionGroup(rawOpt)) {
            optSummaryMap.set(rawOpt, (optSummaryMap.get(rawOpt) || 0) + lineVal);
            if (!optLower.includes('optional') && !optLower.includes('add-on')) {
              combinedNonAddonSub += lineVal;
            }
          } else if (!isOptItem) {
            combinedNonAddonSub += lineVal;
          }
        });

        const hasMultiOpts = optSummaryMap.size > 1;
        const computePieceTotals = (subVal: number) => {
          const cleanSub = Math.round(subVal * 100) / 100;
          const customAdj = QuotationRepository.computeCustomRowsAdjustment(
            totalsBlockCfg?.customRows,
            cleanSub
          );
          const taxableBase = Math.round((cleanSub + cleanFreightVal) * 100) / 100;
          let vatVal = 0;
          let grandVal = taxableBase;
          if (taxModeVal === 'tax_exempt' || taxModeVal === 'vat_hidden' || taxRateVal <= 0) {
            vatVal = 0;
            grandVal = taxableBase;
          } else if (taxModeVal === 'vat_excluded_extra') {
            vatVal = Math.round(taxableBase * (taxRateVal / 100) * 100) / 100;
            grandVal = taxableBase;
          } else if (taxModeVal === 'tax_calculated') {
            vatVal = Math.round((taxableBase - taxableBase / (1 + taxRateVal / 100)) * 100) / 100;
            grandVal = taxableBase;
          } else if (taxModeVal === 'taxes_extra') {
            vatVal = Math.round(taxableBase * (taxRateVal / 100) * 100) / 100;
            grandVal = Math.round((taxableBase + vatVal) * 100) / 100;
          }
          const adjustedGrand = Math.max(0, Math.round((grandVal + customAdj) * 100) / 100);
          return {
            subtotal: cleanSub,
            vat: vatVal,
            grandTotal: adjustedGrand,
            unadjustedGrandTotal: grandVal,
            customAdj
          };
        };

        const rawSubVal = Number(quotation?.subtotal ?? quotation?.financial_totals?.subtotal ?? 0);
        const rawTaxVal = Number(quotation?.tax_amount ?? quotation?.financial_totals?.tax_amount ?? 0);
        const rawGrandVal = Number(quotation?.grand_total ?? quotation?.financial_totals?.grand_total ?? 0);
        const combinedPieceCalc = computePieceTotals(combinedNonAddonSub);
        const singlePieceCalc = computePieceTotals(rawSubVal);
        const singlePieceGrand =
          singlePieceCalc.customAdj !== 0 &&
          Math.abs(rawGrandVal - singlePieceCalc.unadjustedGrandTotal) < 0.02
            ? singlePieceCalc.grandTotal
            : rawGrandVal;
        const resolvedDisplaySubtotal = hasMultiOpts ? combinedPieceCalc.subtotal : rawSubVal;
        const resolvedDisplayTax = hasMultiOpts ? combinedPieceCalc.vat : rawTaxVal;
        const resolvedDisplayGrandTotal = hasMultiOpts
          ? combinedPieceCalc.grandTotal
          : singlePieceGrand;
        const activeCustomAdj = hasMultiOpts
          ? combinedPieceCalc.customAdj
          : singlePieceCalc.customAdj;
        const customDiscountAmt = activeCustomAdj < 0 ? Math.abs(activeCustomAdj) : 0;
        const resolvedDiscountAmount =
          Math.round((discountLineItemsAmt + customDiscountAmt) * 100) / 100 ||
          Math.abs(Number(quotation?.financial_totals?.total_discount ?? 0) || 0);

        return (
          <div key={piece.id} className="space-y-1 text-[var(--block-base)]">
            {rows.map((r) => {
              let liveVal = r.value || '';
              if (r.rowType === 'subtotal') liveVal = formatCurrency(resolvedDisplaySubtotal);
              else if (r.rowType === 'discount') {
                liveVal =
                  resolvedDiscountAmount > 0
                    ? `-${formatCurrency(resolvedDiscountAmount)}`
                    : formatCurrency(0);
              } else if (r.rowType === 'freight') {
                liveVal = formatCurrency(cleanFreightVal);
              } else if (r.rowType === 'tax') {
                liveVal =
                  taxModeVal === 'tax_exempt'
                    ? 'Tax Exempt (0%)'
                    : formatCurrency(resolvedDisplayTax);
              } else if (r.rowType === 'grand_total') {
                liveVal = formatCurrency(resolvedDisplayGrandTotal);
              } else if (r.rowType === 'amount_in_words') {
                liveVal = amountToWords(resolvedDisplayGrandTotal, currency);
              } else {
                liveVal = resolveQuotationTokens(r.value || '', tokenContext);
              }

              if (r.rowType === 'amount_in_words') {
                return (
                  <div
                    key={r.id}
                    className="pt-1.5 mt-1 border-t border-slate-200/80 text-[calc(var(--block-base)*0.9)] text-slate-600"
                  >
                    <span className="font-semibold text-slate-700">
                      {renderFormattedInlineSegment(r.label || `Amount in Words (${currency || 'AED'})`)}:{' '}
                    </span>
                    <span className="italic">{liveVal}</span>
                  </div>
                );
              }

              const isGrand =
                r.rowType === 'grand_total' || r.isHighlight || r.isGrandTotal;
              return (
                <div
                  key={r.id}
                  className={`flex items-center justify-between gap-3 ${
                    isGrand
                      ? 'pt-1.5 mt-1 border-t-2 font-extrabold text-[calc(var(--block-base)*1.12)]'
                      : 'py-0.5 border-b border-slate-100 text-slate-700'
                  }`}
                  style={isGrand ? { borderColor: themePalette.primaryHex } : undefined}
                >
                  <span className={isGrand ? 'text-slate-900 uppercase tracking-tight' : 'font-medium text-slate-600'}>
                    {renderFormattedInlineSegment(r.label)}
                  </span>
                  <span
                    className={`font-mono tabular-nums ${isGrand ? 'font-extrabold' : 'font-semibold text-slate-900'}`}
                    style={isGrand ? { color: themePalette.textAccent } : undefined}
                  >
                    {liveVal}
                  </span>
                </div>
              );
            })}
          </div>
        );
      }

      if (piece.type === 'image') {
        const src =
          piece.imageSource === 'company_logo'
            ? headerBranding.activeLogoUrl
            : piece.imageSource === 'company_seal'
            ? resolvedCompanySealUrl
            : piece.imageSource === 'signature'
            ? stampSigOverlay.activeSignatureUrl
            : piece.imageUrl || '';
        const secondarySrc = piece.imageSecondaryUrl || '';
        const hPx =
          piece.imageHeightPx ||
          (piece.imageHeightMm ? Math.round(piece.imageHeightMm * 3.2) : 84);
        const widthPct = piece.imageWidthPercent || 100;
        const alignCls =
          piece.imageAlign === 'center'
            ? 'items-center text-center mx-auto'
            : piece.imageAlign === 'right'
            ? 'items-end text-right ml-auto'
            : 'items-start text-left mr-auto';
        const frameCls =
          piece.imageFrameStyle === 'card'
            ? 'rounded-lg border border-slate-200 bg-white p-1.5'
            : piece.imageFrameStyle === 'rounded'
            ? 'rounded-xl overflow-hidden border border-slate-200/70'
            : piece.imageFrameStyle === 'shadow'
            ? 'rounded-lg border border-slate-200 bg-white p-1.5 shadow-sm'
            : '';
        const fitCls = piece.imageObjectFit === 'cover' ? 'object-cover' : 'object-contain';

        return (
          <div
            key={piece.id}
            style={{ width: `${widthPct}%`, maxWidth: '100%' }}
            className={`flex flex-col ${alignCls} gap-1.5 my-1`}
          >
            {src || secondarySrc ? (
              <div
                className={`w-full ${
                  secondarySrc ? 'grid grid-cols-2 gap-3 items-start' : 'flex flex-col'
                } ${alignCls}`}
              >
                {src && (
                  <div className={`flex flex-col ${alignCls} gap-1 w-full`}>
                    <div className={`w-full flex ${piece.imageAlign === 'center' ? 'justify-center' : piece.imageAlign === 'right' ? 'justify-end' : 'justify-start'} ${frameCls}`}>
                      <img
                        src={src}
                        alt={piece.imageCaption || 'Block Visual'}
                        style={{ maxHeight: `${hPx}px` }}
                        className={`w-auto max-w-full ${fitCls}`}
                      />
                    </div>
                    {piece.imageCaption && (
                      <span className="text-[calc(var(--block-base)*0.86)] text-slate-500 italic">
                        {renderFormattedInlineSegment(piece.imageCaption)}
                      </span>
                    )}
                  </div>
                )}
                {secondarySrc && (
                  <div className={`flex flex-col ${alignCls} gap-1 w-full`}>
                    <div className={`w-full flex ${piece.imageAlign === 'center' ? 'justify-center' : piece.imageAlign === 'right' ? 'justify-end' : 'justify-start'} ${frameCls}`}>
                      <img
                        src={secondarySrc}
                        alt={piece.imageSecondaryCaption || 'Secondary Visual'}
                        style={{ maxHeight: `${hPx}px` }}
                        className={`w-auto max-w-full ${fitCls}`}
                      />
                    </div>
                    {piece.imageSecondaryCaption && (
                      <span className="text-[calc(var(--block-base)*0.86)] text-slate-500 italic">
                        {renderFormattedInlineSegment(piece.imageSecondaryCaption)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{ height: `${hPx}px` }}
                className="px-4 rounded border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-[10px] font-mono text-slate-400 print:hidden"
              >
                {piece.imageSource === 'company_seal'
                  ? 'Company Seal Placeholder'
                  : piece.imageSource === 'signature'
                  ? 'Signature Placeholder'
                  : piece.imageSource === 'company_logo'
                  ? 'Company Logo Placeholder'
                  : 'Upload Custom Image in Inspector'}
              </div>
            )}
          </div>
        );
      }

      if (piece.type === 'signature_box') {
        const isDual = piece.signatureLayout === 'dual';
        const primaryHeader = piece.signerLabel || piece.leftTitle || `For @company_name`;
        const primaryName = piece.signerName || piece.leftName || '@signatory_name';
        const primaryRole = piece.signerTitle || piece.leftRole || '@signatory_title';
        return (
          <div
            key={piece.id}
            className={`grid ${isDual ? 'grid-cols-2 gap-6' : 'grid-cols-1'} pt-2 mt-1 text-[var(--block-base)]`}
          >
            <div className="flex flex-col justify-between space-y-3">
              <div className="text-[calc(var(--block-base)*0.88)] font-bold uppercase tracking-wider text-slate-500">
                {renderFormattedInlineSegment(primaryHeader)}
              </div>
              <div className="min-h-[48px] flex items-center gap-4">
                {piece.showSignatureImg !== false && stampSigOverlay.activeSignatureUrl && (
                  <img
                    src={stampSigOverlay.activeSignatureUrl}
                    alt="Signature"
                    className="h-11 w-auto object-contain"
                  />
                )}
                {piece.showSeal !== false && resolvedCompanySealUrl && (
                  <img
                    src={resolvedCompanySealUrl}
                    alt="Company Seal"
                    className="h-12 w-auto object-contain opacity-90"
                  />
                )}
              </div>
              <div className="border-t border-slate-300 pt-1">
                <div className="font-bold text-slate-900">
                  {renderFormattedInlineSegment(primaryName)}
                </div>
                <div className="text-[calc(var(--block-base)*0.88)] text-slate-500">
                  {renderFormattedInlineSegment(primaryRole)}
                </div>
              </div>
            </div>

            {isDual && (
              <div className="flex flex-col justify-between space-y-3">
                <div className="text-[calc(var(--block-base)*0.88)] font-bold uppercase tracking-wider text-slate-500">
                  {renderFormattedInlineSegment(piece.rightTitle || `Accepted By (@client_name)`)}
                </div>
                <div className="min-h-[48px] flex items-end">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-slate-300">
                    Signature &amp; Company Stamp
                  </span>
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <div className="font-bold text-slate-900">
                    {renderFormattedInlineSegment(piece.rightName || '@contact_person')}
                  </div>
                  <div className="text-[calc(var(--block-base)*0.88)] text-slate-500">
                    {renderFormattedInlineSegment(piece.rightRole || 'Authorized Client Representative')}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      }

      if (piece.type === 'qr_code') {
        const resolvedQrText = resolveQuotationTokens(
          piece.qrValue || '@quote_ref | @company_name | @grand_total',
          tokenContext
        );
        const qrSize =
          piece.qrSizePx ||
          (piece.qrSizeMm ? Math.round(piece.qrSizeMm * 3.1) : 68);
        const qrTitle = piece.qrCaption || piece.qrLabel || 'Document Verification QR';
        return (
          <div key={piece.id} className="flex items-center gap-3 py-1">
            {renderOfflineQrCodeSvg(resolvedQrText, qrSize)}
            <div className="min-w-0 space-y-0.5">
              <div className="font-bold text-slate-800 text-[var(--block-base)]">
                {renderFormattedInlineSegment(qrTitle)}
              </div>
              <div className="font-mono text-[calc(var(--block-base)*0.84)] text-slate-500 break-all">
                {resolvedQrText}
              </div>
            </div>
          </div>
        );
      }

      if (piece.type === 'divider') {
        const dStyle = piece.dividerStyle || 'solid';
        const gapMm = piece.spacerMm ?? piece.spacingMm ?? 3;
        if (dStyle === 'space_only' || dStyle === 'blank') {
          return <div key={piece.id} style={{ height: `${gapMm}mm` }} />;
        }
        return (
          <div key={piece.id} style={{ paddingTop: `${gapMm / 2}mm`, paddingBottom: `${gapMm / 2}mm` }}>
            <hr
              className={`border-0 border-t ${
                dStyle === 'dashed'
                  ? 'border-dashed border-slate-300'
                  : dStyle === 'double'
                  ? 'border-double border-t-4 border-slate-300'
                  : 'border-slate-200'
              }`}
            />
          </div>
        );
      }

      if (piece.type === 'columns') {
        if (Array.isArray(piece.leftPieces) || Array.isArray(piece.rightPieces)) {
          const ratio = piece.columnRatio || '50_50';
          const gridCls =
            ratio === '60_40'
              ? 'grid-cols-[3fr_2fr]'
              : ratio === '40_60'
              ? 'grid-cols-[2fr_3fr]'
              : 'grid-cols-2';
          return (
            <div key={piece.id} className={`grid ${gridCls} gap-3 items-start`}>
              <div className="space-y-1.5 min-w-0">
                {(piece.leftPieces || []).map((childPiece) => renderCustomPiece(childPiece))}
              </div>
              <div className="space-y-1.5 min-w-0">
                {(piece.rightPieces || []).map((childPiece) => renderCustomPiece(childPiece))}
              </div>
            </div>
          );
        }
        const colCount = piece.columnCount || 2;
        const cols = piece.columnItems || [];
        const gridColsCls =
          colCount === 4
            ? 'grid-cols-4'
            : colCount === 3
            ? 'grid-cols-3'
            : 'grid-cols-2';
        return (
          <div key={piece.id} className={`grid ${gridColsCls} gap-3 items-start`}>
            {Array.from({ length: colCount }).map((_, cIdx) => (
              <div key={cIdx} className="space-y-1.5 min-w-0">
                {(cols[cIdx] || []).map((childPiece) => renderCustomPiece(childPiece))}
              </div>
            ))}
          </div>
        );
      }

      return null;
    };

    const renderCustomBlock = (blockConfig: QuotationBlockConfig) => {
      const pieces = Array.isArray(blockConfig.pieces) ? blockConfig.pieces : [];
      const activePieces = pieces.filter((p) =>
        isCustomBlockPieceRenderable(p, customPieceVisibilityCtx)
      );
      if (activePieces.length === 0) return null;
      const renderedPieces = activePieces
        .map((piece) => renderCustomPiece(piece))
        .filter((node) => node !== null && node !== undefined && node !== false);
      if (renderedPieces.length === 0) return null;
      const hasHeadingPiece = activePieces.some((p) => p.type === 'heading');
      const showContainerHeader =
        blockConfig.showContainerHeader !== undefined
          ? blockConfig.showContainerHeader
          : Boolean(blockConfig.titleOverride && blockConfig.titleOverride.trim() !== '') && !hasHeadingPiece;
      const hasHeaderTitle =
        showContainerHeader &&
        ((blockConfig.titleOverride !== undefined && blockConfig.titleOverride.trim() !== '') ||
          (blockConfig.title !== undefined && blockConfig.title.trim() !== ''));

      return (
        <div
          className={`custom-block-card ${
            blockConfig.allowPageSplit ? '' : 'break-inside-avoid page-break-inside-avoid'
          } w-full flex-1 flex flex-col justify-between space-y-2`}
          style={
            blockConfig.allowPageSplit
              ? undefined
              : { breakInside: 'avoid', pageBreakInside: 'avoid' }
          }
        >
          <div className="space-y-2 w-full">
            {hasHeaderTitle &&
              renderBlockSectionHeader(
                blockConfig,
                blockConfig.titleOverride || blockConfig.title || 'Custom Section',
                FileText,
                blockConfig.subtitleOverride
              )}
            <div className="space-y-2">{renderedPieces}</div>
          </div>
        </div>
      );
    };

    const renderDoDispatchPartyBlock = (blockConfig: QuotationBlockConfig) => {
      const dispatchedBy =
        deliveryMeta?.prepared_by_override ||
        deliveryMeta?.dispatched_by_name ||
        resolvedSalesRep ||
        resolvedSignatories[0]?.name ||
        'Authorized Officer';
      const dispatchedTitle =
        deliveryMeta?.dispatched_by_title ||
        resolvedSignatories[0]?.title ||
        'Warehouse & Logistics Officer';
      const heading =
        (blockConfig.titleOverride || deliveryMeta?.signoff_left_heading || '').trim() ||
        `Dispatched & Released By — ${senderEntityName}`;
      const showStampCircle = deliveryMeta?.show_dispatch_stamp_circle !== false;
      const sigHeightMm = Number(deliveryMeta?.signature_box_height_mm) || 0;
      const sigHeightPx = sigHeightMm > 0 ? Math.round(sigHeightMm * 3.78) : 32;
      const doStampSigOverlay = resolveStampSignatureOverlayConfig(
        resolvedFooterConfig,
        quotation,
        profile
      );
      const doCompanySealUrl = doStampSigOverlay.activeSealUrl;
      const resolvedVehicleNo =
        deliveryMeta?.vehicle_plate_no || (deliveryMeta as any)?.vehicle_number || '__________________';
      const resolvedDriverPhone =
        deliveryMeta?.driver_phone || (deliveryMeta as any)?.driver_contact || '';

      return (
        <div className="flex flex-col justify-between h-full w-full">
          <div>
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1.5 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
            <div className={`grid grid-cols-2 gap-1.5 ${typoScale.body} text-slate-700`}>
              {(deliveryMeta as any)?.show_signoff_prepared !== false && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Prepared / Checked By</span>
                  <span className="font-semibold text-slate-900 block">{dispatchedBy}</span>
                  {dispatchedTitle && (
                    <span className={`${typoScale.micro} text-slate-500 block`}>{dispatchedTitle}</span>
                  )}
                </div>
              )}
              {(deliveryMeta as any)?.show_signoff_mode !== false && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Dispatch Mode</span>
                  <span className="font-semibold text-slate-900">
                    {deliveryMeta?.dispatch_mode || 'Company Transport'}
                  </span>
                </div>
              )}
              {(deliveryMeta as any)?.show_signoff_vehicle !== false && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Vehicle / Plate #</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {resolvedVehicleNo}
                  </span>
                </div>
              )}
              {(deliveryMeta as any)?.show_signoff_driver !== false && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Driver Name &amp; Tel</span>
                  <span className="font-semibold text-slate-900">
                    {[deliveryMeta?.driver_name, resolvedDriverPhone].filter(Boolean).join(' • ') ||
                      '__________________'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="pt-2.5 mt-2 border-t border-slate-200/80 flex items-end justify-between gap-3">
            <div className="flex-1">
              <div style={{ minHeight: `${sigHeightPx}px` }} className="flex items-end">
                {doStampSigOverlay.activeSignatureUrl ? (
                  <img
                    src={doStampSigOverlay.activeSignatureUrl}
                    alt="Authorized Dispatch Signature"
                    className="h-7 w-auto object-contain"
                  />
                ) : (
                  <span className="font-serif italic text-sm text-slate-700">{dispatchedBy}</span>
                )}
              </div>
              <div className="border-t border-slate-300 pt-1 mt-1">
                <div className={`${typoScale.sub} font-bold text-slate-800`}>
                  Authorized Dispatch Signature
                </div>
                <div className={`${typoScale.micro} text-slate-500`}>For {senderEntityName}</div>
              </div>
            </div>
            {resolvedShowCompanySeal && showStampCircle && (
              <div className="w-14 h-12 flex items-center justify-center shrink-0">
                {doCompanySealUrl ? (
                  <img
                    src={doCompanySealUrl}
                    alt="Official Seal"
                    className="h-12 w-auto object-contain opacity-90"
                  />
                ) : (
                  <div className="h-11 w-11 rounded-full border border-dashed border-slate-300 flex items-center justify-center text-center p-1">
                    <span className="text-[7px] font-mono uppercase text-slate-400 leading-tight">
                      Dispatch Stamp
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    };

    const renderDoReceivingPartyBlock = (blockConfig: QuotationBlockConfig) => {
      const consigneeEntity =
        (deliveryMeta?.consignee_company_override || '').trim() || clientEntityName;
      const receivedBy = deliveryMeta?.received_by_name || '';
      const explicitReceivedTitle =
        deliveryMeta?.received_by_title || (deliveryMeta as any)?.received_by_designation || '';
      const receivedTitle = explicitReceivedTitle || 'Site / Receiving Officer';
      const receivedDateTime =
        (deliveryMeta?.received_date_time || '').trim() || '____ / ____ / 20____';
      const goodsClause =
        deliveryMeta?.goods_received_clause?.trim() ||
        'Received the above items in good order and condition as per the specified quantities.';
      const heading =
        (blockConfig.titleOverride || deliveryMeta?.signoff_right_heading || '').trim() ||
        `Goods Received Acknowledgment — ${consigneeEntity}`;
      const showReceivingStampBox = deliveryMeta?.show_receiving_stamp_box !== false;
      const sigHeightMm = Number(deliveryMeta?.signature_box_height_mm) || 0;
      const sigHeightPx = sigHeightMm > 0 ? Math.round(sigHeightMm * 3.78) : 32;

      return (
        <div className="flex flex-col justify-between h-full w-full">
          <div>
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
            {(deliveryMeta as any)?.show_goods_clause !== false && (
              <p className={`${typoScale.sub} text-slate-700 italic leading-snug mb-1.5`}>
                {goodsClause}
              </p>
            )}
            <div className={`grid grid-cols-2 gap-1.5 ${typoScale.body} text-slate-700`}>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Received By (Name)</span>
                <span className="font-semibold text-slate-900">
                  {receivedBy || '______________________'}
                </span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Designation / ID</span>
                <span className="font-semibold text-slate-900">
                  {receivedBy || explicitReceivedTitle
                    ? receivedTitle
                    : '______________________'}
                </span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Date &amp; Time Received</span>
                <span className="font-mono text-slate-800">{receivedDateTime}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Contact / Mobile</span>
                <span className="font-mono text-slate-800">
                  {deliveryMeta?.site_contact_phone || '______________________'}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-2.5 mt-2 border-t border-slate-200/80 flex items-end justify-between gap-3">
            <div className="flex-1">
              <div style={{ minHeight: `${sigHeightPx}px` }} />
              <div className="border-t border-slate-300 pt-1 mt-1">
                <div className={`${typoScale.sub} font-bold text-slate-800`}>Receiver Signature</div>
                <div className={`${typoScale.micro} text-slate-500`}>
                  Consignee / Site Representative ({consigneeEntity})
                </div>
              </div>
            </div>
            {showReceivingStampBox && (
              <div className="w-18 h-12 rounded border border-dashed border-slate-300 flex items-center justify-center text-center p-1 shrink-0 bg-white/70">
                <span className="text-[7px] font-mono uppercase text-slate-400 leading-tight">
                  Receiving Stamp
                </span>
              </div>
            )}
          </div>
        </div>
      );
    };

    const renderVendorReturnClaimBlock = (blockConfig: QuotationBlockConfig) => {
      const isDn = isDebitNote || returnMeta?.return_mode === 'debit_note';
      const returnedBy =
        returnMeta?.dispatched_by ||
        returnMeta?.returned_by_name ||
        resolvedSalesRep ||
        resolvedSignatories[0]?.name ||
        'Warehouse / QA Officer';
      const returnedTitle =
        (returnMeta as any)?.returned_by_title ||
        returnMeta?.dispatched_by_title ||
        'Authorized Procurement / Warehouse Signature';
      const resolvedCarrier =
        returnMeta?.carrier_or_vehicle ||
        returnMeta?.vehicle_or_courier ||
        (returnMeta as any)?.carrier_details ||
        '__________________';
      const heading =
        (blockConfig.titleOverride || returnMeta?.signoff_left_heading || '').trim() ||
        (isDn
          ? `Debit Claim Issued By — ${senderEntityName}`
          : `Material Dispatched By — ${senderEntityName}`);
      const retStampSigOverlay = resolveStampSignatureOverlayConfig(
        resolvedFooterConfig,
        quotation,
        profile
      );

      return (
        <div className="flex flex-col justify-between h-full w-full">
          <div>
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1.5 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
            <div className={`grid grid-cols-2 gap-1.5 ${typoScale.body} text-slate-700`}>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Prepared / QA Officer</span>
                <span className="font-semibold text-slate-900">{returnedBy}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Return Reason</span>
                <span className="font-semibold text-rose-700">
                  {returnMeta?.return_reason || 'Defective / Non-Conforming'}
                </span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Requested Resolution</span>
                <span className="font-semibold text-slate-900">
                  {returnMeta?.resolution_type ||
                    (isDn ? 'Credit Note / Bill Deduction' : 'Replacement Dispatch')}
                </span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Carrier / Vehicle</span>
                <span className="font-mono font-semibold text-slate-900">
                  {resolvedCarrier}
                </span>
              </div>
            </div>
          </div>
          <div className="pt-2.5 mt-2 border-t border-slate-200/80 flex items-end justify-between gap-3">
            <div className="flex-1">
              <div className="h-7 flex items-end">
                {retStampSigOverlay.activeSignatureUrl ? (
                  <img
                    src={retStampSigOverlay.activeSignatureUrl}
                    alt="Authorized Signature"
                    className="h-6 w-auto object-contain"
                  />
                ) : (
                  <span className="font-serif italic text-sm text-slate-700">{returnedBy}</span>
                )}
              </div>
              <div className="border-t border-slate-300 pt-1 mt-1">
                <div className={`${typoScale.sub} font-bold text-slate-800`}>{returnedTitle}</div>
                <div className={`${typoScale.micro} text-slate-500`}>For {senderEntityName}</div>
              </div>
            </div>
            {resolvedShowCompanySeal && retStampSigOverlay.activeSealUrl && (
              <img
                src={retStampSigOverlay.activeSealUrl}
                alt="Official Seal"
                className="h-11 w-auto object-contain opacity-90 shrink-0"
              />
            )}
          </div>
        </div>
      );
    };

    const renderVendorReturnAckBlock = (blockConfig: QuotationBlockConfig) => {
      const isDn = isDebitNote || returnMeta?.return_mode === 'debit_note';
      const vendorAck =
        (returnMeta as any)?.vendor_signatory_name ||
        returnMeta?.received_by_vendor ||
        returnMeta?.accepted_by_vendor_name ||
        '';
      const resolvedCreditNoteRef =
        (returnMeta as any)?.credit_note_ref ||
        returnMeta?.vendor_credit_note_no ||
        '______________________';
      const vendorEntity =
        returnMeta?.supplier_name || returnMeta?.vendor_name || clientEntityName;
      const heading =
        (blockConfig.titleOverride || returnMeta?.signoff_right_heading || '').trim() ||
        `Vendor Return / Debit Acknowledgment — ${vendorEntity}`;
      const ackClause =
        ((returnMeta as any)?.acknowledgment_clause || '').trim() ||
        (isDn
          ? 'We acknowledge receipt of this Debit Note and confirm adjustment against our account / invoice balance.'
          : 'Received the above returned material for inspection, replacement, or credit note issuance.');
      const showVendorStampBox = returnMeta?.show_vendor_stamp_box !== false;

      return (
        <div className="flex flex-col justify-between h-full w-full">
          <div>
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
            {(returnMeta as any)?.show_ack_clause !== false && (
              <p className={`${typoScale.sub} text-slate-700 italic leading-snug mb-1.5`}>
                {ackClause}
              </p>
            )}
            <div className={`grid grid-cols-2 gap-1.5 ${typoScale.body} text-slate-700`}>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Accepted By (Vendor Rep)</span>
                <span className="font-semibold text-slate-900">
                  {vendorAck || '______________________'}
                </span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Vendor Credit Note #</span>
                <span className="font-mono text-slate-800">
                  {resolvedCreditNoteRef}
                </span>
              </div>
            </div>
          </div>
          <div className="pt-2.5 mt-2 border-t border-slate-200/80 flex items-end justify-between gap-3">
            <div className="flex-1">
              <div className="h-7" />
              <div className="border-t border-slate-300 pt-1 mt-1">
                <div className={`${typoScale.sub} font-bold text-slate-800`}>
                  {returnMeta?.vendor_signatory_title || 'Vendor Representative Signature & Stamp'}
                </div>
                <div className={`${typoScale.micro} text-slate-500`}>Date: ____ / ____ / 20____</div>
              </div>
            </div>
            {showVendorStampBox && (
              <div className="w-18 h-11 rounded border border-dashed border-slate-300 flex items-center justify-center text-center p-1 shrink-0 bg-white/70">
                <span className="text-[7px] font-mono uppercase text-slate-400 leading-tight">
                  Vendor Stamp
                </span>
              </div>
            )}
          </div>
        </div>
      );
    };

    const renderPvTreasuryDetailsBlock = (blockConfig: QuotationBlockConfig) => {
      const payMethod = pvMeta?.payment_method || 'Bank Transfer / TT';
      const txnRef =
        (pvMeta as any)?.transaction_ref ||
        pvMeta?.utr_or_cheque_no ||
        pvMeta?.bank_txn_ref ||
        pvMeta?.cheque_no ||
        '—';
      const disbursingBankLabel =
        (pvMeta as any)?.paid_from_bank_name ||
        pvMeta?.disbursing_bank_name ||
        pvMeta?.disbursing_bank_label ||
        (resolvedBank
          ? `${resolvedBank.bankName} — ${resolvedBank.iban || resolvedBank.accountNumber || resolvedBank.currency}`
          : 'Corporate Treasury Account');
      const linkedPoRef = formatCleanDocumentEnquiryRef(
        pvMeta?.linked_po_ref || poMeta?.po_ref || quotation.quote_number,
        'payment_voucher',
        '—'
      );
      const heading =
        (blockConfig.titleOverride || pvMeta?.treasury_card_heading || '').trim() ||
        'Disbursing Treasury & Instrument Details';
      const showPayMode =
        (pvMeta as any)?.show_pv_method !== false && (pvMeta as any)?.show_payment_mode !== false;
      const showDisbursingBank =
        (pvMeta as any)?.show_pv_bank !== false && (pvMeta as any)?.show_disbursing_account !== false;
      const showTxRef =
        (pvMeta as any)?.show_pv_tx_ref !== false && (pvMeta as any)?.show_utr_ref !== false;
      const showPoRef = (pvMeta as any)?.show_pv_po_ref !== false;

      return (
        <div className="flex flex-col justify-between h-full w-full">
          <div>
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1.5 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
            <div className={`space-y-1 ${typoScale.body} text-slate-700`}>
              {showPayMode && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Payment Mode:</span>
                  <span className="font-bold text-slate-900">{payMethod}</span>
                </div>
              )}
              {showDisbursingBank && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Disbursing Account:</span>
                  <span className="font-medium text-slate-800 text-right">{disbursingBankLabel}</span>
                </div>
              )}
              {showTxRef && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Bank Wire / UTR / Cheque #:</span>
                  <span className="font-mono font-semibold text-slate-900">{txnRef}</span>
                </div>
              )}
              {showPoRef && linkedPoRef && linkedPoRef !== '—' && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Linked PO / Reference:</span>
                  <span className="font-mono font-semibold text-slate-900">{linkedPoRef}</span>
                </div>
              )}
              {(payMethod === 'Cheque' || pvMeta?.cleared_date || pvMeta?.cheque_date) && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Cleared / Instrument Date:</span>
                  <span className="font-semibold text-slate-900">
                    {[
                      pvMeta?.cheque_bank_name,
                      pvMeta?.cleared_date
                        ? formatDate(pvMeta.cleared_date)
                        : pvMeta?.cheque_date
                        ? formatDate(pvMeta.cheque_date)
                        : ''
                    ]
                      .filter(Boolean)
                      .join(' • ') || '—'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    };

    const renderPvBeneficiaryDetailsBlock = (blockConfig: QuotationBlockConfig) => {
      const benBank = pvMeta?.beneficiary_bank_details || poMeta?.beneficiary_bank_details || {};
      const heading =
        (blockConfig.titleOverride || pvMeta?.beneficiary_card_heading || '').trim() ||
        'Vendor Beneficiary Bank Account';
      const resolvedSwift = (benBank as any).swift || benBank.swift_code || '';

      return (
        <div className="flex flex-col justify-between h-full w-full">
          <div>
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1.5 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
            <div className={`space-y-1 ${typoScale.body} text-slate-700`}>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-500">Beneficiary Name:</span>
                <span className="font-bold text-slate-900 text-right">
                  {(benBank as any).account_name ||
                    benBank.beneficiary_name ||
                    pvMeta?.payee_name ||
                    pvMeta?.paid_to_vendor_name ||
                    clientEntityName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-500">Bank Name:</span>
                <span className="font-semibold text-slate-800 text-right">
                  {benBank.bank_name || 'As per Vendor File'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-500">IBAN / Account No:</span>
                <span className="font-mono font-semibold text-slate-900 text-right">
                  {benBank.iban || benBank.account_number || '—'}
                </span>
              </div>
              {resolvedSwift && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">SWIFT / BIC:</span>
                  <span className="font-mono font-semibold text-slate-900">{resolvedSwift}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    };

    const renderPvApprovalMatrixBlock = (blockConfig: QuotationBlockConfig) => {
      const radiusClass =
        (propGlobalCardRadius ||
          quotation.globalCardRadius ||
          profile?.globalCardRadius ||
          resolvedRecipientConfig.globalCardRadius) === 'sharp'
          ? 'rounded-none'
          : 'rounded-lg';
      const preparedByName =
        pvMeta?.prepared_by_name ||
        pvMeta?.prepared_by ||
        resolvedSalesRep ||
        resolvedSignatories[0]?.name ||
        'Accounts Officer';
      const reviewedByName =
        (pvMeta as any)?.verified_by_name ||
        pvMeta?.verified_by ||
        pvMeta?.reviewed_by_name ||
        'Finance / Accounts Reviewer';
      const approvedByName =
        pvMeta?.approved_by_name ||
        pvMeta?.approved_by ||
        resolvedSignatories[0]?.name ||
        'Authorized Approver';
      const receiverName =
        (pvMeta as any)?.received_by_name ||
        pvMeta?.received_by_payee ||
        pvMeta?.received_by_vendor_name ||
        pvMeta?.payee_name ||
        pvMeta?.paid_to_vendor_name ||
        clientEntityName;

      const visFields = blockConfig.visibleFields || {};
      const defaultApprovalCols = [
        {
          label: (pvMeta as any)?.col1_heading || 'Prepared By',
          name: preparedByName,
          role: 'Accounts / Procurement',
          visible: visFields.col1 !== false
        },
        {
          label: (pvMeta as any)?.col2_heading || 'Reviewed / Verified By',
          name: reviewedByName,
          role: 'Finance Verification',
          visible: visFields.col2 !== false
        },
        {
          label: (pvMeta as any)?.col3_heading || 'Approved By',
          name: approvedByName,
          role: 'Authorized Signatory',
          visible: visFields.col3 !== false
        },
        {
          label: (pvMeta as any)?.col4_heading || 'Payee Receiver Signature',
          name: receiverName,
          role: 'Vendor Acknowledgment',
          visible: visFields.col4 !== false
        }
      ];
      const directNameOverrides = [
        pvMeta?.prepared_by_name,
        (pvMeta as any)?.verified_by_name,
        pvMeta?.approved_by_name,
        (pvMeta as any)?.received_by_name
      ];
      const directHeadOverrides = [
        (pvMeta as any)?.col1_heading,
        (pvMeta as any)?.col2_heading,
        (pvMeta as any)?.col3_heading,
        (pvMeta as any)?.col4_heading
      ];
      const approvalCols =
        Array.isArray(pvMeta?.approval_columns) && pvMeta!.approval_columns!.length > 0
          ? pvMeta!.approval_columns!.map((col, idx) => {
              const visKey = `col${idx + 1}`;
              const explicitVis = visFields[visKey];
              return {
                label:
                  directHeadOverrides[idx] ||
                  col.label ||
                  defaultApprovalCols[idx]?.label ||
                  `Signatory ${idx + 1}`,
                name:
                  directNameOverrides[idx] ||
                  col.name ||
                  defaultApprovalCols[idx]?.name ||
                  '',
                role: col.role || defaultApprovalCols[idx]?.role || '',
                visible:
                  explicitVis !== undefined ? explicitVis !== false : col.visible !== false
              };
            })
          : defaultApprovalCols;
      const visibleApprovalCols = approvalCols.filter((c) => c.visible !== false);
      const heading = (blockConfig.titleOverride || pvMeta?.approval_matrix_heading || '').trim();
      const isHalfWidth = blockConfig.placement === 'left' || blockConfig.placement === 'right';
      const gridColsClass =
        visibleApprovalCols.length <= 1
          ? 'grid-cols-1'
          : visibleApprovalCols.length === 2 || (isHalfWidth && visibleApprovalCols.length > 2)
          ? 'grid-cols-2'
          : visibleApprovalCols.length === 3
          ? 'grid-cols-3'
          : 'grid-cols-4';

      return (
        <div className="w-full space-y-1.5">
          {heading && (
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {heading}
            </div>
          )}
          <div className={`grid ${gridColsClass} gap-2`}>
            {visibleApprovalCols.map((slot, sIdx) => (
              <div
                key={`${slot.label}-${sIdx}`}
                className={`p-2 border border-slate-200 bg-white/80 ${radiusClass} flex flex-col justify-between min-h-[70px]`}
              >
                <span
                  className={`${typoScale.micro} font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-0.5`}
                >
                  {slot.label}
                </span>
                <div className="h-6 flex items-end">
                  {sIdx === 2 && quotation.signature_image_url ? (
                    <img
                      src={quotation.signature_image_url}
                      alt="Approved Signature"
                      className="h-6 w-auto object-contain"
                    />
                  ) : null}
                </div>
                <div className="border-t border-slate-300 pt-0.5">
                  <div className={`${typoScale.sub} font-bold text-slate-900 truncate`}>{slot.name}</div>
                  <div className={`${typoScale.micro} text-slate-500 truncate`}>{slot.role}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    };

    const renderRecAmountBannerBlock = (blockConfig: QuotationBlockConfig) => {
      const amtReceived = Number(receiptMeta?.amount_received ?? quotation.grand_total ?? 0);
      const settlementFor = formatCleanDocumentEnquiryRef(
        receiptMeta?.settlement_for_ref || enquiryRef,
        'receipt',
        quotation.quote_number || 'Direct Account Settlement'
      );
      const rawProjectTitle =
        receiptMeta?.project_title || receiptMeta?.payment_for || quotation.subject || enquiry?.subject || '';
      const projectTitle =
        rawProjectTitle && !rawProjectTitle.includes('_gap_') && !/^[A-Za-z0-9]{18,}$/.test(rawProjectTitle.trim())
          ? rawProjectTitle
          : quotation.subject || enquiry?.subject || 'Commercial Supply & Services';
      const bannerHeading =
        (blockConfig.titleOverride || receiptMeta?.amount_banner_heading || '').trim() ||
        `Amount Received (${currency})`;
      const showNarration =
        blockConfig.visibleFields?.narration !== undefined
          ? blockConfig.visibleFields.narration
          : (receiptMeta as any)?.show_narration !== false;
      const showWords =
        blockConfig.visibleFields?.amount_in_words !== undefined
          ? blockConfig.visibleFields.amount_in_words
          : amountInWordsEnabled;

      return (
        <div className="flex flex-col gap-1 w-full">
          <div className="flex items-center justify-between gap-4">
            <div>
              <span
                className={`${typoScale.heading} font-extrabold uppercase tracking-wider block`}
                style={{ color: themePalette.textAccent }}
              >
                {renderResolvedQuotationText(bannerHeading, tokenContext)}
              </span>
              {showNarration && (
                <span className={`${typoScale.sub} text-slate-600`}>
                  {receiptMeta?.narration_override && receiptMeta.narration_override.trim() !== '' ? (
                    renderResolvedQuotationText(receiptMeta.narration_override, tokenContext)
                  ) : (
                    <>
                      In settlement of <span className="font-mono font-bold text-slate-800">{settlementFor}</span> — {projectTitle}
                    </>
                  )}
                </span>
              )}
            </div>
            <div
              className="font-mono tabular-nums font-extrabold text-xl sm:text-2xl px-3 py-1 rounded bg-white border border-slate-200 shadow-2xs shrink-0"
              style={{ color: themePalette.textAccent }}
            >
              {formatCurrency(amtReceived)}
            </div>
          </div>
          {showWords && (
            <div className={`pt-1 border-t border-slate-200/80 ${typoScale.body} text-slate-800`}>
              <span className="font-bold text-slate-900">Amount in Words ({currency}): </span>
              <span className="font-semibold italic">{amountToWords(amtReceived, currency)}</span>
            </div>
          )}
        </div>
      );
    };

    const renderRecPaymentInstrumentBlock = (blockConfig: QuotationBlockConfig) => {
      const payMethod = receiptMeta?.payment_method || 'Bank Wire Transfer';
      const txnRef = receiptMeta?.bank_txn_ref || receiptMeta?.transaction_ref || '—';
      const depositAcct =
        receiptMeta?.deposit_account ||
        receiptMeta?.deposit_account_label ||
        (resolvedBank
          ? `${resolvedBank.bankName} — ${resolvedBank.iban || resolvedBank.accountNumber || resolvedBank.currency}`
          : 'Corporate Treasury Account');
      const instrumentHeading =
        (blockConfig.titleOverride || receiptMeta?.instrument_card_heading || '').trim() ||
        'Payment Instrument & Reference Details';
      const showMode =
        blockConfig.visibleFields?.payment_mode !== undefined
          ? blockConfig.visibleFields.payment_mode
          : (receiptMeta as any)?.show_payment_mode !== false;
      const showTxnRef =
        blockConfig.visibleFields?.txn_ref !== undefined
          ? blockConfig.visibleFields.txn_ref
          : (receiptMeta as any)?.show_txn_ref !== false;
      const showCreditedAcct =
        blockConfig.visibleFields?.credited_account !== undefined
          ? blockConfig.visibleFields.credited_account
          : (receiptMeta as any)?.show_credited_account !== false;
      const showRemarks =
        blockConfig.visibleFields?.remarks !== undefined
          ? blockConfig.visibleFields.remarks
          : true;

      return (
        <div>
          {blockConfig.showHeading !== false && (
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1.5 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {renderResolvedQuotationText(instrumentHeading, tokenContext)}
            </div>
          )}
          <div className={`space-y-1 ${typoScale.body} text-slate-700`}>
            {showMode && (
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-500">Payment Mode:</span>
                <span className="font-bold text-slate-900">{payMethod}</span>
              </div>
            )}
            {showTxnRef && (
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-500">Transaction / Bank Ref:</span>
                <span className="font-mono font-semibold text-slate-900">{txnRef}</span>
              </div>
            )}
            {payMethod === 'Cheque' && (
              <>
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Cheque Number:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {receiptMeta?.cheque_no || '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-500">Drawee Bank &amp; Date:</span>
                  <span className="font-semibold text-slate-900">
                    {[
                      receiptMeta?.cheque_bank_name,
                      receiptMeta?.cheque_date ? formatDate(receiptMeta.cheque_date) : ''
                    ]
                      .filter(Boolean)
                      .join(' • ') || '—'}
                  </span>
                </div>
              </>
            )}
            {showCreditedAcct && (
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-slate-500">Credited Account:</span>
                <span className="font-medium text-slate-800 text-right">{depositAcct}</span>
              </div>
            )}
            {showRemarks && receiptMeta?.receipt_notes && (
              <div className="pt-1 mt-1 border-t border-slate-200/70">
                <span className="font-semibold text-slate-500 block">Remarks / Allocation Notes:</span>
                <span className="text-slate-700 whitespace-pre-line">{receiptMeta.receipt_notes}</span>
              </div>
            )}
          </div>
        </div>
      );
    };

    const renderRecBalanceStatementBlock = (blockConfig: QuotationBlockConfig) => {
      const amtReceived = Number(receiptMeta?.amount_received ?? quotation.grand_total ?? 0);
      const totalOrderVal = Number(receiptMeta?.total_order_value ?? quotation.grand_total ?? amtReceived);
      const prevReceived = Number(receiptMeta?.previously_received ?? 0);
      const balanceDue =
        receiptMeta?.balance_outstanding !== undefined
          ? Number(receiptMeta.balance_outstanding)
          : receiptMeta?.balance_due !== undefined
          ? Number(receiptMeta.balance_due)
          : Math.max(0, totalOrderVal - prevReceived - amtReceived);
      const balanceHeading =
        (blockConfig.titleOverride || receiptMeta?.balance_card_heading || '').trim() ||
        'Account Settlement & Balance Statement';
      const showContractVal =
        blockConfig.visibleFields?.contract_value !== undefined
          ? blockConfig.visibleFields.contract_value
          : (receiptMeta as any)?.show_contract_value !== false;
      const showPrevReceived =
        blockConfig.visibleFields?.previously_received !== undefined
          ? blockConfig.visibleFields.previously_received
          : (receiptMeta as any)?.show_previously_received !== false;
      const showBalanceDue =
        blockConfig.visibleFields?.balance_due !== undefined
          ? blockConfig.visibleFields.balance_due
          : (receiptMeta as any)?.show_balance_due !== false;

      return (
        <div>
          {blockConfig.showHeading !== false && (
            <div
              className={`${typoScale.heading} font-extrabold uppercase tracking-wider pb-1 mb-1.5 border-b border-slate-200`}
              style={{ color: themePalette.textAccent }}
            >
              {renderResolvedQuotationText(balanceHeading, tokenContext)}
            </div>
          )}
          <div className={`space-y-1 ${typoScale.body}`}>
            {showContractVal && (
              <div className="flex justify-between items-center text-slate-700">
                <span className="font-semibold text-slate-500">Total Order / Contract Value:</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatCurrency(totalOrderVal)}
                </span>
              </div>
            )}
            {showPrevReceived && (
              <div className="flex justify-between items-center text-slate-700 border-t border-slate-200/60 pt-1">
                <span className="font-semibold text-slate-500">Less: Previously Received:</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  {formatCurrency(prevReceived)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-center text-emerald-800 bg-emerald-50/80 px-2 py-0.5 rounded border border-emerald-200">
              <span className="font-bold">Current Receipt Amount:</span>
              <span className="font-mono tabular-nums font-extrabold">
                {formatCurrency(amtReceived)}
              </span>
            </div>
            {showBalanceDue && (
              <div
                className="flex justify-between items-center pt-1.5 mt-1 border-t-2 font-extrabold"
                style={{ borderColor: themePalette.primaryHex }}
              >
                <span className="uppercase tracking-tight text-slate-900">Balance Outstanding:</span>
                <span
                  className={`font-mono tabular-nums text-base ${
                    balanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(balanceDue)}
                </span>
              </div>
            )}
          </div>
        </div>
      );
    };

    const renderPvDisbursedBannerBlock = (blockConfig: QuotationBlockConfig) => {
      const rawAllocs = pvMeta?.allocated_bills || pvMeta?.allocations || [];
      const allocations = Array.isArray(rawAllocs) ? rawAllocs : [];
      const amtPaid = Number(
        pvMeta?.amount_paid ??
          (allocations.length > 0
            ? allocations.reduce((sum, a) => sum + (Number(a.paid_this_voucher) || 0), 0)
            : quotation.grand_total ?? 0)
      );
      const rawNarration =
        pvMeta?.payment_narration ||
        pvMeta?.being_payment_for ||
        quotation.subject ||
        (pvMeta?.vendor_invoice_no
          ? `Settlement against Vendor Invoice ${pvMeta.vendor_invoice_no}`
          : 'Outbound Supplier Account Settlement');
      const narration =
        rawNarration && !rawNarration.includes('_gap_')
          ? rawNarration
          : 'Outbound Supplier Account Settlement';
      const bannerHeading =
        (blockConfig.titleOverride || pvMeta?.amount_banner_heading || '').trim() ||
        `Amount Disbursed / Paid (${currency})`;
      const showNarration =
        blockConfig.visibleFields?.narration !== undefined
          ? blockConfig.visibleFields.narration
          : (pvMeta as any)?.show_narration !== false;
      const showWords =
        blockConfig.visibleFields?.amount_in_words !== undefined
          ? blockConfig.visibleFields.amount_in_words
          : amountInWordsEnabled;

      return (
        <div className="flex flex-col gap-1 w-full">
          <div className="flex items-center justify-between gap-4">
            <div>
              <span
                className={`${typoScale.heading} font-extrabold uppercase tracking-wider block`}
                style={{ color: themePalette.textAccent }}
              >
                {renderResolvedQuotationText(bannerHeading, tokenContext)}
              </span>
              {showNarration && (
                <span className={`${typoScale.sub} text-slate-600`}>
                  {renderResolvedQuotationText(narration, tokenContext)}
                </span>
              )}
            </div>
            <div
              className="font-mono tabular-nums font-extrabold text-xl sm:text-2xl px-3 py-1 rounded bg-white border border-slate-200 shadow-2xs shrink-0"
              style={{ color: themePalette.textAccent }}
            >
              {formatCurrency(amtPaid)}
            </div>
          </div>
          {showWords && (
            <div className={`pt-1 border-t border-slate-200/80 ${typoScale.body} text-slate-800`}>
              <span className="font-bold text-slate-900">Amount in Words ({currency}): </span>
              <span className="font-semibold italic">{amountToWords(amtPaid, currency)}</span>
            </div>
          )}
        </div>
      );
    };

    const renderPvBillAllocationBlock = (blockConfig: QuotationBlockConfig) => {
      const rawAllocs = pvMeta?.allocated_bills || pvMeta?.allocations || [];
      const allocations = Array.isArray(rawAllocs) ? rawAllocs : [];
      const amtPaid = Number(
        pvMeta?.amount_paid ??
          (allocations.length > 0
            ? allocations.reduce((sum, a) => sum + (Number(a.paid_this_voucher) || 0), 0)
            : quotation.grand_total ?? 0)
      );
      const totalPayable = Number(
        pvMeta?.total_payable_amount ??
          (allocations.length > 0
            ? allocations.reduce((sum, a) => sum + (Number(a.bill_total) || 0), 0)
            : quotation.grand_total ?? amtPaid)
      );
      const prevPaid = Number(
        pvMeta?.previously_paid ??
          (allocations.length > 0
            ? allocations.reduce((sum, a) => sum + (Number(a.previously_paid) || 0), 0)
            : 0)
      );
      const creditsApplied = allocations.reduce(
        (sum, a) => sum + (Number(a.credits_applied) || 0),
        0
      );
      const balanceRemaining =
        pvMeta?.balance_remaining !== undefined
          ? Number(pvMeta.balance_remaining)
          : Math.max(0, totalPayable - creditsApplied - prevPaid - amtPaid);
      const allocHeading =
        (blockConfig.titleOverride || pvMeta?.allocation_table_heading || '').trim() ||
        'Outbound Bill Settlement & Allocation Schedule';

      return (
        <div className="w-full overflow-hidden">
          {blockConfig.showHeading !== false && (
            <div
              className={`px-2.5 py-1 border-b border-slate-200 flex items-center justify-between ${typoScale.heading} font-extrabold uppercase tracking-wider`}
              style={{
                backgroundColor: themePalette.tintStrongBg,
                color: themePalette.textAccent
              }}
            >
              <span>{renderResolvedQuotationText(allocHeading, tokenContext)}</span>
              <span className={`${typoScale.micro} font-mono`}>
                {pvMeta?.settlement_type === 'advance_payment'
                  ? 'VENDOR ADVANCE PAYMENT'
                  : pvMeta?.settlement_type === 'multi_bill' || allocations.length > 1
                  ? `MULTI-BILL ALLOCATION (${allocations.length})`
                  : 'BILL / PO SETTLEMENT'}
              </span>
            </div>
          )}
          <table className={`w-full border-collapse text-left ${tableFontSize}`}>
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                <th className="py-1 px-2.5">Bill / PO Ref</th>
                <th className="py-1 px-2">Vendor Invoice #</th>
                <th className="py-1 px-2 text-right font-mono">Bill Total</th>
                <th className="py-1 px-2 text-right font-mono">Credits / DN</th>
                <th className="py-1 px-2 text-right font-mono">Previously Paid</th>
                <th className="py-1 px-2 text-right font-mono">Paid This Voucher</th>
                <th className="py-1 px-2.5 text-right font-mono">Remaining Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {allocations.length > 0 ? (
                allocations.map((row, rIdx) => (
                  <tr key={row.bill_id || rIdx} className="hover:bg-slate-50/50">
                    <td className="py-1 px-2.5 font-mono font-semibold text-slate-800">
                      {formatCleanDocumentEnquiryRef(row.bill_ref || row.bill_number || row.po_ref, 'payment_voucher', '—')}
                    </td>
                    <td className="py-1 px-2 font-mono text-slate-700">
                      {row.vendor_invoice_no || '—'}
                    </td>
                    <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-800">
                      {formatCurrency(row.bill_total)}
                    </td>
                    <td className="py-1 px-2 text-right font-mono tabular-nums text-rose-700">
                      {Number(row.credits_applied) > 0 ? `-${formatCurrency(row.credits_applied)}` : '0.00'}
                    </td>
                    <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-600">
                      {formatCurrency(row.previously_paid)}
                    </td>
                    <td className="py-1 px-2 text-right font-mono tabular-nums font-bold text-indigo-900 bg-indigo-50/40">
                      {formatCurrency(row.paid_this_voucher)}
                    </td>
                    <td className="py-1 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-800">
                      {formatCurrency(row.remaining_balance)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-800">
                    {formatCleanDocumentEnquiryRef(pvMeta?.linked_po_ref || poMeta?.po_ref || quotation.quote_number, 'payment_voucher', 'Advance / PO')}
                  </td>
                  <td className="py-1.5 px-2 font-mono text-slate-700">
                    {pvMeta?.vendor_invoice_no || '—'}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-800">
                    {formatCurrency(totalPayable)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-500">
                    0.00
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600">
                    {formatCurrency(prevPaid)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold text-indigo-900 bg-indigo-50/40">
                    {formatCurrency(amtPaid)}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-800">
                    {formatCurrency(balanceRemaining)}
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100/90 border-t-2 border-slate-300 font-bold text-slate-900">
                <td colSpan={2} className="py-1 px-2.5 uppercase">
                  Total Settlement Summary
                </td>
                <td className="py-1 px-2 text-right font-mono tabular-nums">
                  {formatCurrency(totalPayable)}
                </td>
                <td className="py-1 px-2 text-right font-mono tabular-nums text-rose-700">
                  {creditsApplied > 0 ? `-${formatCurrency(creditsApplied)}` : '0.00'}
                </td>
                <td className="py-1 px-2 text-right font-mono tabular-nums">
                  {formatCurrency(prevPaid)}
                </td>
                <td className="py-1 px-2 text-right font-mono tabular-nums text-indigo-900">
                  {formatCurrency(amtPaid)}
                </td>
                <td className="py-1 px-2.5 text-right font-mono tabular-nums">
                  {formatCurrency(balanceRemaining)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      );
    };

    const targetBlocks = blocksForSheet.filter((b) => {
      if (b.enabled === false || b.is_visible === false) return false;
      const bType = b.type || b.id;
      if (bType === 'rec_amount_banner' || b.id === 'rec_amount_banner') {
        if (!isReceiptVoucher) return false;
        if (receiptMeta?.show_amount_banner === false) return false;
        return true;
      }
      if (bType === 'rec_payment_instrument' || b.id === 'rec_payment_instrument') {
        if (!isReceiptVoucher) return false;
        if (receiptMeta?.show_instrument_card === false) return false;
        return true;
      }
      if (bType === 'rec_balance_statement' || b.id === 'rec_balance_statement') {
        if (!isReceiptVoucher) return false;
        if (receiptMeta?.show_balance_card === false) return false;
        return true;
      }
      if (bType === 'pv_disbursed_banner' || b.id === 'pv_disbursed_banner') {
        if (!isPaymentVoucher) return false;
        if (pvMeta?.show_amount_banner === false) return false;
        return true;
      }
      if (bType === 'pv_bill_allocation' || b.id === 'pv_bill_allocation') {
        if (!isPaymentVoucher) return false;
        if (pvMeta?.show_allocation_table === false) return false;
        return true;
      }
      if (bType === 'do_dispatch_party' || b.id === 'do_dispatch_party') {
        if (!isDeliveryNote) return false;
        if ((deliveryMeta as any)?.show_dispatch_signoff_card === false) return false;
        return true;
      }
      if (bType === 'do_receiving_party' || b.id === 'do_receiving_party') {
        if (!isDeliveryNote) return false;
        if ((deliveryMeta as any)?.show_receiver_signoff_card === false) return false;
        return true;
      }
      if (bType === 'vendor_return_claim' || b.id === 'vendor_return_claim') {
        if (!isMaterialReturnNote && !isDebitNote) return false;
        if ((returnMeta as any)?.show_issuer_signoff_card === false) return false;
        return true;
      }
      if (bType === 'vendor_return_ack' || b.id === 'vendor_return_ack') {
        if (!isMaterialReturnNote && !isDebitNote) return false;
        if ((returnMeta as any)?.show_vendor_ack_card === false) return false;
        return true;
      }
      if (bType === 'pv_treasury_details' || b.id === 'pv_treasury_details') {
        if (!isPaymentVoucher) return false;
        if (pvMeta?.show_treasury_card === false) return false;
        return true;
      }
      if (bType === 'pv_beneficiary_details' || b.id === 'pv_beneficiary_details') {
        if (!isPaymentVoucher) return false;
        if (pvMeta?.show_beneficiary_card === false) return false;
        return true;
      }
      if (bType === 'pv_approval_matrix' || b.id === 'pv_approval_matrix') {
        if (!isPaymentVoucher) return false;
        if (pvMeta?.show_approval_matrix === false) return false;
        return true;
      }
      if (isDeliveryNote || isMaterialReturnNote) {
        if (
          bType === 'terms' ||
          b.id === 'terms' ||
          bType === 'totals' ||
          b.id === 'totals' ||
          bType === 'remittance' ||
          b.id === 'remittance' ||
          bType === 'acceptance' ||
          b.id === 'acceptance' ||
          bType === 'signatory' ||
          bType === 'signatories' ||
          b.id === 'signatory' ||
          b.id === 'signatories'
        ) {
          return false;
        }
      }
      if (isDebitNote) {
        if (
          bType === 'terms' ||
          b.id === 'terms' ||
          bType === 'remittance' ||
          b.id === 'remittance' ||
          bType === 'acceptance' ||
          b.id === 'acceptance' ||
          bType === 'signatory' ||
          bType === 'signatories' ||
          b.id === 'signatory' ||
          b.id === 'signatories'
        ) {
          return false;
        }
      }
      if (isReceiptVoucher || isPaymentVoucher) {
        if (
          bType === 'terms' ||
          b.id === 'terms' ||
          bType === 'totals' ||
          b.id === 'totals' ||
          bType === 'acceptance' ||
          b.id === 'acceptance' ||
          bType === 'remittance' ||
          b.id === 'remittance' ||
          (isPaymentVoucher &&
            (bType === 'signatory' ||
              bType === 'signatories' ||
              b.id === 'signatory' ||
              b.id === 'signatories'))
        ) {
          return false;
        }
      }
      if (isPurchaseOrder && (bType === 'remittance' || b.id === 'remittance')) {
        if (!resolvedFooterConfig.showBankRemittanceOnPo) {
          return false;
        }
      }
      if (b.id === 'terms' && !resolvedShowCommercialTerms) return false;
      if (b.id === 'remittance' && !resolvedShowBankDetails) return false;
      if ((b.id === 'signatory' || b.id === 'signatories') && !showStampAndSignatures) return false;
      if (b.id === 'acceptance' && !customerAcceptanceEnabled) return false;
      const bKind = normalizeQuotationBlockKind(b);
      const isCustomSlot =
        bKind === 'custom' ||
        bType === 'custom' ||
        String(b.id || '').startsWith('custom_') ||
        (Array.isArray(b.pieces) && b.pieces.length > 0);
      if (isCustomSlot) {
        const pieces = Array.isArray(b.pieces) ? b.pieces : [];
        const hasVisiblePiece = pieces.some((p) =>
          isCustomBlockPieceRenderable(p, customPieceVisibilityCtx)
        );
        if (!hasVisiblePiece) return false;
      }
      if (bKind !== 'page_break' && bKind !== 'spacer') {
        if (
          !isRenderableContentBlock(
            b,
            {
              ...quotation,
              block_style: resolvedBlockStyle,
              show_commercial_terms: resolvedShowCommercialTerms,
              show_bank_details: resolvedShowBankDetails,
              showBankRemittance: resolvedShowBankDetails,
              customer_acceptance_enabled: customerAcceptanceEnabled,
              showCustomerAcceptance: customerAcceptanceEnabled,
              showSignatories: showStampAndSignatures,
              footer_config: resolvedFooterConfig
            },
            customPieceVisibilityCtx
          )
        ) {
          return false;
        }
      }
      return true;
    });

    if (targetBlocks.length === 0) return null;

    type BlockSegment =
      | { kind: 'spacer'; block: QuotationBlockConfig }
      | { kind: 'grid'; blocks: QuotationBlockConfig[] };

    const segments: BlockSegment[] = [];
    targetBlocks.forEach((b) => {
      const bType = b.type || (b.id?.startsWith('spacer_') ? 'spacer' : b.id);
      if (bType === 'spacer') {
        segments.push({ kind: 'spacer', block: b });
      } else {
        const lastSeg = segments[segments.length - 1];
        if (lastSeg && lastSeg.kind === 'grid') {
          lastSeg.blocks.push(b);
        } else {
          segments.push({ kind: 'grid', blocks: [b] });
        }
      }
    });

    return (
      <>
        {segments.map((seg, segIdx) => {
          if (seg.kind === 'spacer') {
            const b = seg.block;
            const isSelected = activeSelectedSection === b.id;
            const isInteractive = Boolean(onSelectSection || onSelectBlock);
            const spacerMeta = resolveSpacerPresentation(b);
            const showGuides = isInteractive && showPageBreakGuides !== false;
            return (
              <div
                key={b.id}
                onClick={isInteractive ? () => (onSelectSection ? onSelectSection(b.id) : onSelectBlock?.(b.id)) : undefined}
                style={{
                  height: spacerMeta.heightStyle
                }}
                className={`quotation-spacer-block ${spacerMeta.className} ${
                  showGuides
                    ? 'cursor-pointer rounded-lg border border-dashed border-transparent hover:border-blue-300 hover:bg-blue-50/30 print:border-none print:bg-transparent transition-all relative group'
                    : isInteractive
                    ? 'cursor-pointer relative group'
                    : ''
                } ${
                  isSelected
                    ? 'ring-2 ring-blue-500 border-blue-300 bg-blue-50/30 print:ring-0 print:border-none print:bg-transparent'
                    : ''
                }`}
              >
                {showGuides && (
                  <div
                    className={`quotation-canvas-guide absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity print:hidden ${
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <span
                      className={`px-2 py-0.5 rounded text-[9px] font-mono shadow-2xs border ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600 font-semibold'
                          : 'bg-blue-50/95 text-blue-700 border-blue-200 font-medium'
                      }`}
                    >
                      ↕ Spacer:{' '}
                      {b.spacer_fill_remaining
                        ? 'Fill Remaining'
                        : `${b.spacer_height_mm || 20}mm`}{' '}
                      (Non-Printing)
                    </span>
                  </div>
                )}
              </div>
            );
          }

          let currentRow = 1;
          let rowHasLeft = false;
          let rowHasRight = false;

          const positionedBlocks = seg.blocks.map((b) => {
            if (b.placement === 'full') {
              if (rowHasLeft || rowHasRight) {
                currentRow++;
                rowHasLeft = false;
                rowHasRight = false;
              }
              const rowStart = currentRow;
              currentRow++;
              return {
                b,
                gridRowStart: rowStart,
                gridColumnStart: 1,
                gridColumnEnd: 3,
                placementClass: 'col-span-2 col-start-1 w-full'
              };
            } else if (b.placement === 'left') {
              if (rowHasLeft) {
                currentRow++;
                rowHasLeft = false;
                rowHasRight = false;
              }
              const rowStart = currentRow;
              rowHasLeft = true;
              if (rowHasLeft && rowHasRight) {
                currentRow++;
                rowHasLeft = false;
                rowHasRight = false;
              }
              return {
                b,
                gridRowStart: rowStart,
                gridColumnStart: 1,
                gridColumnEnd: 2,
                placementClass: 'col-span-1 col-start-1'
              };
            } else {
              if (rowHasRight) {
                currentRow++;
                rowHasLeft = false;
                rowHasRight = false;
              }
              const rowStart = currentRow;
              rowHasRight = true;
              if (rowHasLeft && rowHasRight) {
                currentRow++;
                rowHasLeft = false;
                rowHasRight = false;
              }
              return {
                b,
                gridRowStart: rowStart,
                gridColumnStart: 2,
                gridColumnEnd: 3,
                placementClass: 'col-span-1 col-start-2'
              };
            }
          });

          return (
            <section key={`grid_seg_${segIdx}`} className="mb-3 w-full print:mb-2 overflow-visible" style={{ width: '100%', maxWidth: '100%' }}>
              <div
                className="quotation-blocks-grid grid grid-cols-2 gap-3 items-stretch w-full overflow-visible"
                style={{ width: '100%', maxWidth: '100%' }}
              >
                {positionedBlocks.map(({ b, gridRowStart, gridColumnStart, gridColumnEnd, placementClass }) => {
                  const baseFontSize = b.fontScale === 'compact' ? '8.5px' : b.fontScale === 'prominent' ? '11.5px' : typoScale.rawBase;
                  const borderOverride = b.borderStyleOverride || 'inherit';
                  const isMinimalBlock =
                    borderOverride === 'minimal' ||
                    (borderOverride === 'inherit' && b.style === 'minimal');
                  const isSelected = activeSelectedSection === b.id;
                  const isInteractive = Boolean(onSelectSection || onSelectBlock);
                  const bType = b.type || b.id;
                  const isCustomBlock =
                    bType === 'custom' || (Array.isArray(b.pieces) && b.pieces.length > 0);
                  const isSignatorySlot =
                    !isCustomBlock &&
                    (bType === 'signatory' ||
                      bType === 'signatories' ||
                      b.id === 'signatory' ||
                      b.id === 'signatories');
                  const radiusCls =
                    (propGlobalCardRadius ||
                      quotation.globalCardRadius ||
                      profile?.globalCardRadius ||
                      resolvedRecipientConfig.globalCardRadius) === 'sharp'
                      ? 'rounded-none'
                      : 'rounded-lg';
                  const isAmountBannerSlot =
                    !isCustomBlock &&
                    (bType === 'rec_amount_banner' ||
                      b.id === 'rec_amount_banner' ||
                      bType === 'pv_disbursed_banner' ||
                      b.id === 'pv_disbursed_banner');
                  const isBillAllocationSlot =
                    !isCustomBlock &&
                    (bType === 'pv_bill_allocation' || b.id === 'pv_bill_allocation');

                  const padClass = isBillAllocationSlot
                    ? 'p-0'
                    : isMinimalBlock
                    ? 'pt-1 pb-1 px-0.5'
                    : b.padding === 'compact'
                    ? 'p-2'
                    : 'p-3';

                  const boxPresentationClass =
                    borderOverride === 'minimal'
                      ? 'rounded-none border-0 bg-transparent print:bg-transparent shadow-none'
                      : borderOverride === 'left_accent'
                      ? `${radiusCls} border border-slate-200/80 border-l-4 bg-slate-50/40`
                      : borderOverride === 'tinted'
                      ? `${radiusCls} border border-slate-200/90`
                      : isMinimalBlock
                      ? 'rounded-none border-0 bg-transparent print:bg-transparent shadow-none'
                      : isAmountBannerSlot
                      ? `${radiusCls} border-2`
                      : isBillAllocationSlot
                      ? `${radiusCls} border border-slate-200 bg-white overflow-hidden`
                      : `${radiusCls} border border-slate-200 bg-slate-50/50`;

                  const cardStyleClass = [
                    padClass,
                    boxPresentationClass,
                    'h-full flex flex-col justify-between transition-all duration-150',
                    isSignatorySlot ? 'overflow-visible relative' : '',
                    isInteractive ? 'cursor-pointer' : '',
                    isSelected
                      ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0 print:outline-none !print:outline-none print:shadow-none !print:shadow-none'
                      : isInteractive
                      ? 'hover:ring-1 hover:ring-blue-300 print:ring-0 !print:ring-0 print:outline-none !print:outline-none'
                      : ''
                  ].filter(Boolean).join(' ');

                  const allowSplit = Boolean(b.allowPageSplit);
                  const avoidBreakCls = allowSplit
                    ? 'quotation-block-allow-split'
                    : 'break-inside-avoid page-break-inside-avoid';

                  const legacyStyleKeyMap: Record<string, string> = {
                    do_dispatch_party: 'do_signoff_left',
                    do_receiving_party: 'do_signoff_right',
                    vendor_return_claim: 'return_signoff_left',
                    vendor_return_ack: 'return_signoff_right',
                    pv_treasury_details: 'pv_treasury_card',
                    pv_beneficiary_details: 'pv_beneficiary_card',
                    pv_approval_matrix: 'pv_approval_matrix',
                    rec_amount_banner: 'receipt_amount_banner',
                    rec_payment_instrument: 'receipt_instrument_card',
                    rec_balance_statement: 'receipt_balance_card',
                    pv_disbursed_banner: 'pv_amount_banner',
                    pv_bill_allocation: 'pv_allocation_table'
                  };
                  const legacyStyleKey = legacyStyleKeyMap[b.id] || legacyStyleKeyMap[bType];
                  const mergedBlockStyle = {
                    ...(legacyStyleKey ? resolvedRecipientConfig.elementStyles?.[legacyStyleKey] : {}),
                    ...(resolvedRecipientConfig.elementStyles?.[`block:${b.id}`] || {})
                  };
                  const blockElemFmt = applyTextFormatStyle(
                    Object.keys(mergedBlockStyle).length > 0 ? mergedBlockStyle : undefined
                  );

                  return (
                    <div
                      key={b.id}
                      className={`${placementClass} ${avoidBreakCls} quotation-block-slot ${b.id}-card ${
                        isSignatorySlot ? 'overflow-visible relative' : ''
                      }`}
                      style={{
                        ...(allowSplit ? {} : { breakInside: 'avoid', pageBreakInside: 'avoid' }),
                        gridRowStart,
                        gridColumnStart,
                        gridColumnEnd
                      }}
                    >
                      <div
                        className={`${cardStyleClass} ${avoidBreakCls} ${blockElemFmt.className} relative group`}
                        onClick={isInteractive ? () => (onSelectSection ? onSelectSection(b.id, `block:${b.id}`) : onSelectBlock?.(b.id)) : undefined}
                        style={{
                          ...(allowSplit ? {} : { breakInside: 'avoid', pageBreakInside: 'avoid' }),
                          ...(borderOverride === 'left_accent'
                            ? { borderLeftColor: themePalette.primaryHex }
                            : borderOverride === 'tinted' || (isAmountBannerSlot && !isMinimalBlock)
                            ? { backgroundColor: themePalette.tintBg, borderColor: themePalette.primaryHex }
                            : {}),
                          ['--block-base' as any]: baseFontSize,
                          fontSize: 'var(--block-base)',
                          ...blockElemFmt.style
                        }}
                      >
                        {isInteractive && (
                          <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                            isSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
                          }`}>
                            {bType === 'acceptance' && isPurchaseOrder
                              ? 'Click to Customize Vendor Order Acknowledgment'
                              : 'Click to Inspect & Customize'}
                          </div>
                        )}
                        {isCustomBlock ? (
                          renderCustomBlock(b)
                        ) : (
                          <>
                            {(bType === 'terms' || b.id === 'terms') && renderTermsBlock(b)}
                            {(bType === 'totals' || b.id === 'totals') && renderTotalsBlock(b, isMinimalBlock)}
                            {(bType === 'remittance' || b.id === 'remittance') && renderRemittanceBlock(b)}
                            {isSignatorySlot && renderSignatoryBlock(b)}
                            {(bType === 'acceptance' || b.id === 'acceptance') && renderAcceptanceBlock(b, b.placement)}
                            {(bType === 'do_dispatch_party' || b.id === 'do_dispatch_party') && renderDoDispatchPartyBlock(b)}
                            {(bType === 'do_receiving_party' || b.id === 'do_receiving_party') && renderDoReceivingPartyBlock(b)}
                            {(bType === 'vendor_return_claim' || b.id === 'vendor_return_claim') && renderVendorReturnClaimBlock(b)}
                            {(bType === 'vendor_return_ack' || b.id === 'vendor_return_ack') && renderVendorReturnAckBlock(b)}
                            {(bType === 'pv_treasury_details' || b.id === 'pv_treasury_details') && renderPvTreasuryDetailsBlock(b)}
                            {(bType === 'pv_beneficiary_details' || b.id === 'pv_beneficiary_details') && renderPvBeneficiaryDetailsBlock(b)}
                            {(bType === 'pv_approval_matrix' || b.id === 'pv_approval_matrix') && renderPvApprovalMatrixBlock(b)}
                            {(bType === 'rec_amount_banner' || b.id === 'rec_amount_banner') && renderRecAmountBannerBlock(b)}
                            {(bType === 'rec_payment_instrument' || b.id === 'rec_payment_instrument') && renderRecPaymentInstrumentBlock(b)}
                            {(bType === 'rec_balance_statement' || b.id === 'rec_balance_statement') && renderRecBalanceStatementBlock(b)}
                            {(bType === 'pv_disbursed_banner' || b.id === 'pv_disbursed_banner') && renderPvDisbursedBannerBlock(b)}
                            {(bType === 'pv_bill_allocation' || b.id === 'pv_bill_allocation') && renderPvBillAllocationBlock(b)}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </>
    );
  };

  const renderHeaderBrandingElement = (
    isContinuationRepeat = false,
    pageOverride?: ResolvedEffectivePageHeader
  ) => {
    const {
      activeLogoUrl,
      logoDisplayMode,
      headerLayoutMode,
      showLogo: baseShowLogo,
      showCompanyName: baseShowCompanyName,
      logoHeightPx: logoHeight,
      logoMaxWidthPx,
      bannerMaxHeightPx,
      logoSpacing,
      brandHorizontalAlign,
      brandVerticalAlign,
      contactHorizontalAlign,
      contactVerticalAlign,
      showHeaderIcons
    } = headerBranding;
    const showLogo =
      pageOverride?.overrideShowLogo !== undefined ? pageOverride.overrideShowLogo : baseShowLogo;
    const showCompanyName =
      pageOverride?.overrideShowCompanyName !== undefined
        ? pageOverride.overrideShowCompanyName
        : baseShowCompanyName;
    const isBannerHeader =
      headerLayoutMode === 'banner' || logoDisplayMode === 'full_banner';
    const isCenteredHeader = headerLayoutMode === 'centered';
    const isSplitRight = headerLayoutMode === 'split_right';

    const resolvedHeaderFieldsMap = resolveHeaderFields(
      resolvedHeaderConfig,
      {
        address_line_1: profile?.address_line_1,
        address_line_2: profile?.address_line_2,
        city: profile?.city,
        country: profile?.country,
        address: senderAddress,
        phone: senderPhone,
        email: senderEmail,
        website: senderWebsite,
        trn: senderTrn
      },
      undefined,
      fontSizeScale,
      tokenContext
    );

    // Logo Padding applied directly to the Logo wrapper container, keeping <header> bottom rhythm tight above TRN/metadata
    const logoWrapperPaddingClass =
      logoSpacing === 'none'
        ? 'p-0'
        : logoSpacing === 'tight'
        ? 'py-0.5 px-0'
        : logoSpacing === 'spacious'
        ? 'py-2 px-0.5'
        : 'py-1 px-0';
    const logoGapClass =
      logoSpacing === 'none'
        ? 'gap-1.5'
        : logoSpacing === 'tight'
        ? 'gap-2.5'
        : logoSpacing === 'spacious'
        ? 'gap-5'
        : 'gap-3.5';

    const brandVAlignClass =
      brandVerticalAlign === 'middle'
        ? 'items-center'
        : brandVerticalAlign === 'bottom'
        ? 'items-end'
        : 'items-start';
    const brandColumnVJustifyClass =
      brandVerticalAlign === 'middle'
        ? 'justify-center'
        : brandVerticalAlign === 'bottom'
        ? 'justify-end'
        : 'justify-start';
    const brandHAlignClass =
      brandHorizontalAlign === 'center'
        ? 'text-center items-center'
        : brandHorizontalAlign === 'right'
        ? 'text-right items-end'
        : 'text-left items-start';
    const brandRowJustifyClass =
      brandHorizontalAlign === 'center'
        ? 'justify-center'
        : brandHorizontalAlign === 'right'
        ? isSplitRight
          ? 'justify-start'
          : 'justify-end'
        : isSplitRight
        ? 'justify-end'
        : 'justify-start';

    const contactVAlignClass =
      contactVerticalAlign === 'middle'
        ? 'justify-center'
        : contactVerticalAlign === 'bottom'
        ? 'justify-end'
        : 'justify-start';
    const contactHAlignClass =
      contactHorizontalAlign === 'center'
        ? 'text-center items-center'
        : contactHorizontalAlign === 'left'
        ? 'text-left items-start'
        : 'text-right items-end';

    const renderFieldIcon = (iconName?: string) => {
      if (!showHeaderIcons || !iconName || iconName === 'none') return null;
      const cls = 'w-3 h-3 text-slate-400 shrink-0';
      switch (iconName) {
        case 'map-pin':
          return <MapPin className={cls} />;
        case 'phone':
          return <Phone className={cls} />;
        case 'smartphone':
          return <Smartphone className={cls} />;
        case 'mail':
          return <Mail className={cls} />;
        case 'globe':
          return <Globe className={cls} />;
        case 'building':
          return <Building2 className={cls} />;
        case 'hash':
          return <Hash className={cls} />;
        case 'user':
          return <User className={cls} />;
        case 'shield':
          return <ShieldCheck className={cls} />;
        default:
          return null;
      }
    };

    const renderFieldItemNode = (field: ResolvedHeaderFieldRenderItem, inlineMode = false) => {
      const iconNode = field.showIcon ? renderFieldIcon(field.icon) : null;

      return (
        <span
          key={field.id}
          onClick={
            isInteractive && !isContinuationRepeat
              ? (e) => {
                  e.stopPropagation();
                  if (onSelectSection) {
                    onSelectSection('header', `field:${field.id}`);
                  } else if (onSelectBlock) {
                    onSelectBlock('header' as any);
                  }
                }
              : undefined
          }
          title={isInteractive && !isContinuationRepeat ? `Click to configure ${field.label || field.id} in Header Inspector` : undefined}
          className={`${inlineMode ? 'inline-flex items-center' : 'block'} ${field.fontSizeClass} ${field.fontWeightClass} text-slate-600 print:text-black leading-snug break-words whitespace-normal max-w-full ${
            isInteractive && !isContinuationRepeat ? 'cursor-pointer hover:text-slate-900 rounded-xs transition-colors' : ''
          }`}
        >
          {iconNode && (
            <span className="inline-flex items-center align-[-2px] mr-1.5 shrink-0">
              {iconNode}
            </span>
          )}
          {field.label ? (
            <span className="text-slate-500 font-medium mr-1">
              {renderResolvedQuotationText(field.label, tokenContext)}
            </span>
          ) : null}
          <span className={field.id === 'trn' ? 'font-mono text-slate-800' : 'text-slate-700'}>
            <EditableCanvasText
              value={field.resolvedValue}
              renderedDisplay={renderResolvedQuotationText(field.resolvedValue, tokenContext)}
              fieldKey={`header_field:${field.id}`}
              canEdit={canEditCanvasInline && !isContinuationRepeat}
              onCommit={onInlineFieldEdit}
              rawFieldValues={inlineRawFieldValues}
            />
          </span>
        </span>
      );
    };

    const allStackedHeaderFields = [
      ...resolvedHeaderFieldsMap.underLogo,
      ...resolvedHeaderFieldsMap.underName,
      ...resolvedHeaderFieldsMap.contactBlock,
      ...resolvedHeaderFieldsMap.bottomBar
    ];

    const stackedBrandFieldsWhenLogoOnly = [
      ...resolvedHeaderFieldsMap.underLogo,
      ...resolvedHeaderFieldsMap.underName
    ];

    const headerCardFmt = applyTextFormatStyle(
      resolvedRecipientConfig.elementStyles?.['header_card']
    );

    return (
      <header
        className={`quotation-header-branding border-b border-slate-200 pb-3 mb-3 w-full header-flex-container relative group transition-all duration-150 rounded-lg quotation-structural-section px-1 box-border ${
          isInteractive && !isContinuationRepeat ? 'cursor-pointer' : ''
        } ${
          isHeaderSelected && !isContinuationRepeat
            ? 'ring-2 ring-inset ring-blue-500 shadow-sm print:ring-0 !print:ring-0 print:outline-none !print:outline-none print:shadow-none !print:shadow-none'
            : isInteractive && !isContinuationRepeat
            ? 'hover:ring-1 hover:ring-inset hover:ring-blue-300 print:ring-0 !print:ring-0 print:outline-none !print:outline-none'
            : ''
        } ${headerCardFmt.className}`}
        onClick={
          isInteractive && !isContinuationRepeat
            ? (e) => {
                e.stopPropagation();
                if (onSelectSection) {
                  onSelectSection('header', 'header_card');
                } else if (onSelectBlock) {
                  onSelectBlock('header' as any);
                }
              }
            : undefined
        }
        style={{ width: '100%', maxWidth: '100%', ...headerCardFmt.style }}
      >
        {isInteractive && !isContinuationRepeat && (
          <div
            className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
              isHeaderSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
            }`}
          >
            Header &amp; Branding
          </div>
        )}

        {isBannerHeader || isCenteredHeader ? (
          /* Full Letterhead Banner Mode OR Centered Executive Stack */
          <div
            className="flex flex-col items-center text-center space-y-1.5 w-full"
            style={{ width: '100%', maxWidth: '100%' }}
          >
            {showLogo && (
              <div
                onClick={
                  isInteractive && !isContinuationRepeat
                    ? (e) => {
                        e.stopPropagation();
                        onSelectSection?.('header', 'logo');
                      }
                    : undefined
                }
                title={isInteractive && !isContinuationRepeat ? 'Click to adjust Corporate Logo in Header Inspector' : undefined}
                className={`w-full flex flex-col items-center justify-center ${logoWrapperPaddingClass}`}
              >
                {activeLogoUrl && !logoLoadFailed ? (
                  <img
                    src={activeLogoUrl}
                    alt={senderEntityName}
                    style={
                      isBannerHeader
                        ? {
                            maxHeight: `${bannerMaxHeightPx}px`,
                            maxWidth: `${logoMaxWidthPx || 700}px`
                          }
                        : {
                            height: `${logoHeight}px`,
                            maxWidth: `${logoMaxWidthPx || 260}px`
                          }
                    }
                    className={
                      isBannerHeader
                        ? 'w-full h-auto object-contain mx-auto'
                        : 'w-auto object-contain shrink-0 mx-auto'
                    }
                    onError={() => setLogoLoadFailed(true)}
                  />
                ) : (
                  <div
                    className="rounded-lg flex items-center justify-center text-white font-bold text-xl shadow-sm"
                    style={{
                      backgroundColor: accentColor,
                      width: `${Math.max(40, logoHeight)}px`,
                      height: `${Math.max(40, logoHeight)}px`
                    }}
                  >
                    <Building2 className="w-6 h-6" />
                  </div>
                )}
                {resolvedHeaderFieldsMap.underLogo.length > 0 && (
                  <div className="flex flex-col items-center gap-0.5 mt-1">
                    {resolvedHeaderFieldsMap.underLogo.map((f) => renderFieldItemNode(f, true))}
                  </div>
                )}
              </div>
            )}
            {showCompanyName && (
              <h1 className={`${typoScale.h1} font-bold tracking-tight text-slate-900 leading-tight`}>
                {senderEntityName}
              </h1>
            )}
            {allStackedHeaderFields.filter((f) => f.zone !== 'under_logo').length > 0 && (
              <div className={`flex flex-wrap justify-center items-center gap-x-2.5 gap-y-1 ${typoScale.body} text-slate-500 pt-0.5 leading-relaxed`}>
                {allStackedHeaderFields
                  .filter((f) => f.zone !== 'under_logo')
                  .map((f, idx, arr) => (
                    <span key={f.id} className="inline-flex items-center gap-2">
                      {renderFieldItemNode(f, true)}
                      {idx < arr.length - 1 && (
                        <span className="text-slate-300 font-bold select-none shrink-0" aria-hidden="true">
                          •
                        </span>
                      )}
                    </span>
                  ))}
              </div>
            )}
          </div>
        ) : (
          /* Split Classic (Logo Left / Contacts Right) or Split Reversed (Contacts Left / Logo Right) via 12-Col Grid */
          <>
            <div
              className="grid grid-cols-12 gap-4 w-full items-stretch"
              style={{ width: '100%', maxWidth: '100%' }}
            >
              {/* Brand Lockup Zone (col-span-7) */}
              {!showCompanyName ? (
                /* Logo-Only Mode: Stack underLogo + underName fields directly below the logo & align logo box via Brand Zone 2D controls */
                <div
                  className={`${
                    isSplitRight
                      ? 'col-span-7 col-start-6 row-start-1'
                      : 'col-span-7 col-start-1 row-start-1'
                  } min-w-0 h-full flex flex-col ${brandColumnVJustifyClass} ${brandHAlignClass}`}
                >
                  {showLogo && (
                    <div
                      onClick={
                        isInteractive && !isContinuationRepeat
                          ? (e) => {
                              e.stopPropagation();
                              onSelectSection?.('header', 'logo');
                            }
                          : undefined
                      }
                      title={isInteractive && !isContinuationRepeat ? 'Click to adjust Corporate Logo in Header Inspector' : undefined}
                      className={`flex flex-col ${brandHAlignClass} shrink-0 ${logoWrapperPaddingClass}`}
                    >
                      {activeLogoUrl && !logoLoadFailed ? (
                        <img
                          src={activeLogoUrl}
                          alt={senderEntityName}
                          style={{
                            height: `${logoHeight}px`,
                            maxWidth: `${logoMaxWidthPx || 260}px`
                          }}
                          className="w-auto object-contain shrink-0"
                          onError={() => setLogoLoadFailed(true)}
                        />
                      ) : (
                        <div
                          className="rounded-lg flex items-center justify-center text-white font-bold text-xl shadow-sm shrink-0"
                          style={{
                            backgroundColor: accentColor,
                            width: `${Math.max(40, logoHeight)}px`,
                            height: `${Math.max(40, logoHeight)}px`
                          }}
                        >
                          <Building2 className="w-6 h-6" />
                        </div>
                      )}
                    </div>
                  )}
                  {stackedBrandFieldsWhenLogoOnly.length > 0 && (
                    <div className={`flex flex-col gap-0.5 mt-0.5 ${brandHAlignClass}`}>
                      {stackedBrandFieldsWhenLogoOnly.map((f) => renderFieldItemNode(f))}
                    </div>
                  )}
                </div>
              ) : (
                /* Logo + Company Name Lockup Mode */
                <div
                  className={`${
                    isSplitRight
                      ? 'col-span-7 col-start-6 row-start-1 flex-row-reverse'
                      : 'col-span-7 col-start-1 row-start-1 flex-row'
                  } min-w-0 h-full flex ${brandRowJustifyClass} ${brandVAlignClass} ${logoGapClass}`}
                >
                  {showLogo && (
                    <div
                      onClick={
                        isInteractive && !isContinuationRepeat
                          ? (e) => {
                              e.stopPropagation();
                              onSelectSection?.('header', 'logo');
                            }
                          : undefined
                      }
                      title={isInteractive && !isContinuationRepeat ? 'Click to adjust Corporate Logo in Header Inspector' : undefined}
                      className={`flex flex-col ${brandHAlignClass} shrink-0 ${logoWrapperPaddingClass}`}
                    >
                      {activeLogoUrl && !logoLoadFailed ? (
                        <img
                          src={activeLogoUrl}
                          alt={senderEntityName}
                          style={{
                            height: `${logoHeight}px`,
                            maxWidth: `${logoMaxWidthPx || 260}px`
                          }}
                          className="w-auto object-contain shrink-0"
                          onError={() => setLogoLoadFailed(true)}
                        />
                      ) : (
                        <div
                          className="rounded-lg flex items-center justify-center text-white font-bold text-xl shadow-sm shrink-0"
                          style={{
                            backgroundColor: accentColor,
                            width: `${Math.max(40, logoHeight)}px`,
                            height: `${Math.max(40, logoHeight)}px`
                          }}
                        >
                          <Building2 className="w-6 h-6" />
                        </div>
                      )}
                      {resolvedHeaderFieldsMap.underLogo.length > 0 && (
                        <div className={`flex flex-col gap-0.5 mt-0.5 ${brandHAlignClass}`}>
                          {resolvedHeaderFieldsMap.underLogo.map((f) => renderFieldItemNode(f))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className={`min-w-0 flex flex-col ${brandHAlignClass}`}>
                    {showCompanyName && (
                      <h1 className={`${typoScale.h1} font-bold tracking-tight text-slate-900 leading-tight break-words`}>
                        {senderEntityName}
                      </h1>
                    )}
                    {resolvedHeaderFieldsMap.underName.length > 0 && (
                      <div className={`flex flex-col gap-0.5 ${showCompanyName ? 'mt-0.5' : 'mt-0'} ${brandHAlignClass}`}>
                        {resolvedHeaderFieldsMap.underName.map((f) => renderFieldItemNode(f))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Contact Block Zone (col-span-5) */}
              <div
                className={`${
                  isSplitRight
                    ? 'col-span-5 col-start-1 row-start-1 pl-1'
                    : 'col-span-5 col-start-8 row-start-1 pr-1.5'
                } min-w-0 h-full flex flex-col space-y-0.5 box-border max-w-full ${contactVAlignClass} ${contactHAlignClass}`}
              >
                {resolvedHeaderFieldsMap.contactBlock.map((f) => renderFieldItemNode(f))}
              </div>
            </div>

            {/* Optional Full-Width Bottom Header Bar Zone */}
            {resolvedHeaderFieldsMap.bottomBar.length > 0 && (
              <div className="w-full pt-2 mt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                {resolvedHeaderFieldsMap.bottomBar.map((f) => renderFieldItemNode(f, true))}
              </div>
            )}
          </>
        )}

        {/* Per-Page Custom Header Title / Right Metadata Sub-Bar (when set on a full letterhead page) */}
        {pageOverride &&
          (pageOverride.customTitle ||
            pageOverride.customRightText ||
            (pageOverride.hasActiveOverride &&
              (pageOverride.overrideShowDate !== undefined ||
                pageOverride.overrideShowQuoteRef !== undefined ||
                pageOverride.overrideShowPageNumber !== undefined) &&
              pageOverride.rightMetadataText)) && (
            <div className="w-full pt-1.5 mt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <div className={`${typoScale.sub} font-semibold text-slate-700 truncate`}>
                {pageOverride.customTitle || ''}
              </div>
              {(pageOverride.customRightText ||
                pageOverride.overrideShowDate !== undefined ||
                pageOverride.overrideShowQuoteRef !== undefined ||
                pageOverride.overrideShowPageNumber !== undefined) &&
                pageOverride.rightMetadataText && (
                  <div className={`${typoScale.micro} text-slate-500 font-mono text-right shrink-0`}>
                    {pageOverride.rightMetadataText}
                  </div>
                )}
            </div>
          )}
      </header>
    );
  };

  const renderTopSection = (
    page1Header?: ResolvedEffectivePageHeader,
    page1DisplayNum?: number | null
  ) => {
    const resolvedGlobalRadius =
      propGlobalCardRadius ||
      quotation.globalCardRadius ||
      profile?.globalCardRadius ||
      resolvedRecipientConfig.globalCardRadius ||
      'rounded';
    const globalRadiusClass = resolvedGlobalRadius === 'sharp' ? 'rounded-none' : 'rounded-lg';

    const resolvedCardsOrder =
      propCardsOrder ||
      quotation.cardsOrder ||
      profile?.cardsOrder ||
      resolvedRecipientConfig.cardsOrder ||
      'recipient_first';

    const resolvedSubjectPlacement =
      propSubjectPlacement ||
      quotation.subjectPlacement ||
      profile?.subjectPlacement ||
      resolvedRecipientConfig.subjectPlacement ||
      'below_cards';

    const topCardsLayout = resolveTopCardsLayout(
      resolvedRecipientConfig,
      resolvedBlockStyle,
      resolvedGlobalRadius,
      resolvedCardsOrder
    );

    const showAttention =
      resolvedRecipientConfig.showAttention !== false &&
      !isFieldOmitted('contact_person', omittedFields) &&
      Boolean(clientContactPerson);
    const showSalesRep =
      resolvedRecipientConfig.showSalesRep !== false &&
      !isFieldOmitted('sales_person', omittedFields);
    const showValidity =
      resolvedRecipientConfig.showValidity !== false &&
      !isFieldOmitted('valid_until', omittedFields);
    const showEnquiryRef =
      resolvedRecipientConfig.showEnquiryRef !== false &&
      !isFieldOmitted('enquiry_ref', omittedFields);
    const showClientTrn =
      resolvedRecipientConfig.showCustomerTrn !== false &&
      resolvedRecipientConfig.showTrn !== false &&
      !isFieldOmitted('client_trn', omittedFields) &&
      Boolean(clientTrn);
    const showClientAddress =
      resolvedRecipientConfig.showAddress !== false &&
      !isFieldOmitted('client_address', omittedFields) &&
      Boolean(clientAddress && clientAddress !== '—');
    const showClientPhone =
      Boolean(resolvedRecipientConfig.showPhone) &&
      !isFieldOmitted('client_phone', omittedFields) &&
      Boolean(clientPhone);
    const showClientEmail =
      Boolean(resolvedRecipientConfig.showEmail) &&
      !isFieldOmitted('client_email', omittedFields) &&
      Boolean(clientEmail);

    const recipientElementStyles = resolvedRecipientConfig.elementStyles || {};
    const getElemFmt = (key: string) => {
      const s = recipientElementStyles[key];
      if (!s) return { className: '', style: {} as React.CSSProperties };
      return applyTextFormatStyle(s);
    };
    const recipientCardFmt = getElemFmt('recipient_card');
    const offerCardFmt = getElemFmt('offer_card');
    const recipientCardBase = `${topCardsLayout.recipientCardClassName} ${recipientCardFmt.className}`;
    const offerCardBase = `${topCardsLayout.offerCardClassName} ${offerCardFmt.className}`;
    const isRecipientFullWidth = topCardsLayout.recipientPlacement === 'full';
    const isOfferFullWidth = topCardsLayout.offerPlacement === 'full';

    const renderSubjectBanner = () => {
      if (
        !Boolean(quotation.subject || enquiry?.subject) ||
        resolvedRecipientConfig.showSubject === false ||
        isFieldOmitted('scope_summary', omittedFields)
      ) {
        return null;
      }
      const isSubjectSelected = activeSelectedSection === 'subject';
      const rawSubj = quotation.subject || enquiry?.subject || '';
      const subjFmt = getElemFmt('subject_banner');
      return (
        <div
          className={`mb-3 ${
            isMinimal
              ? 'border-0 border-l-2 bg-transparent rounded-none pl-2.5 py-1'
              : `px-3 py-1.5 border border-slate-200 ${globalRadiusClass}`
          } ${typoScale.heading} font-medium text-slate-800 relative group transition-all duration-150 print:bg-transparent ${
            isInteractive ? 'cursor-pointer hover:border-slate-400' : ''
          } ${
            isSubjectSelected
              ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0'
              : ''
          } ${subjFmt.className}`}
          style={{
            ...(isMinimal
              ? { borderLeftColor: themePalette.primaryHex }
              : {
                  backgroundColor: themePalette.tintBg,
                  borderLeftWidth: '3px',
                  borderLeftColor: themePalette.primaryHex
                }),
            ...subjFmt.style
          }}
          onClick={isInteractive ? (e) => {
            e.stopPropagation();
            onSelectSection?.('subject', 'subject_banner');
          } : undefined}
        >
          {isInteractive && (
            <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
              isSubjectSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
            }`}>
              Subject Banner
            </div>
          )}
          <span className="font-semibold mr-1.5" style={{ color: themePalette.textAccent }}>
            Subject:
          </span>
          <span className="text-slate-800 font-semibold whitespace-pre-line">
            <EditableCanvasText
              value={rawSubj}
              renderedDisplay={renderResolvedQuotationText(rawSubj, tokenContext)}
              fieldKey="subject"
              canEdit={canEditCanvasInline}
              onCommit={onInlineFieldEdit}
              rawFieldValues={inlineRawFieldValues}
              multiline
              placeholder="Enter quotation subject..."
            />
          </span>
        </div>
      );
    };

    const recipientHeadingText =
      (resolvedRecipientConfig.recipientHeadingOverride || '').trim() ||
      'Submitted To / Attention To';
    const recipientHeadingFmt = getElemFmt('recipient_heading');
    const recipientNameFmt = getElemFmt('recipient_entity_name');
    const recipientAttnFmt = getElemFmt('recipient_attention');
    const recipientAddrFmt = getElemFmt('recipient_address');
    const recipientTrnFmt = getElemFmt('recipient_trn');
    const recipientContactFmt = getElemFmt('recipient_contact');

    const customRecipientRows = Array.isArray(resolvedRecipientConfig.recipientFieldRows)
      ? resolvedRecipientConfig.recipientFieldRows.filter((r) => {
          if (r.enabled === false) return false;
          const resolvedVal = cleanResolvedRecipientField(r.value);
          return Boolean(resolvedVal);
        })
      : [];

    const renderRecipientCard = () => (
      <div
        key="recipient_card"
        className={`quotation-recipient-info relative group transition-all duration-150 quotation-structural-section ${
          recipientCardBase
        } ${isInteractive ? 'cursor-pointer' : ''} ${
          isRecipientSelected
            ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0 print:outline-none !print:outline-none print:shadow-none !print:shadow-none'
            : isInteractive
            ? 'hover:ring-1 hover:ring-blue-300 print:ring-0 !print:ring-0 print:outline-none !print:outline-none'
            : ''
        }`}
        onClick={isInteractive ? (e) => {
          e.stopPropagation();
          onSelectSection?.('recipient_info', 'recipient_card');
          onSelectBlock?.('recipient_info' as any);
        } : undefined}
        style={{ width: '100%', maxWidth: '100%', ...recipientCardFmt.style }}
      >
        {isInteractive && (
          <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
            isRecipientSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
          }`}>
            Submitted To
          </div>
        )}
        {isRecipientFullWidth ? (
          /* Compact 100% Full-Width Horizontal Strip Layout */
          <div>
            <div
              onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
              className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
              style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
            >
              {renderResolvedQuotationText(recipientHeadingText, tokenContext)}
            </div>
            <div className="flex flex-row items-baseline justify-between gap-4">
              <div className="min-w-0">
                {!isFieldOmitted('client_name', omittedFields) && (
                  <span
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                    className={`${typoScale.entityTitle} font-bold text-slate-900 mr-2 ${recipientNameFmt.className}`}
                    style={recipientNameFmt.style}
                  >
                    <EditableCanvasText
                      value={rawClientEntityName}
                      renderedDisplay={clientEntityName}
                      fieldKey="client_name"
                      canEdit={canEditCanvasInline}
                      onCommit={onInlineFieldEdit}
                      rawFieldValues={inlineRawFieldValues}
                    />
                  </span>
                )}
                {showAttention && (
                  <span
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                    className={`${typoScale.body} text-slate-700 font-medium ${recipientAttnFmt.className}`}
                    style={recipientAttnFmt.style}
                  >
                    • Attn:{' '}
                    <span className="text-slate-900 font-semibold">
                      <EditableCanvasText
                        value={rawClientContactPerson || clientContactPerson}
                        renderedDisplay={clientContactPerson}
                        fieldKey="client_contact_person"
                        canEdit={canEditCanvasInline}
                        onCommit={onInlineFieldEdit}
                        rawFieldValues={inlineRawFieldValues}
                      />
                    </span>
                  </span>
                )}
                {showClientAddress && (
                  <p
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                    className={`${typoScale.body} text-slate-600 mt-0.5 whitespace-pre-line ${recipientAddrFmt.className}`}
                    style={recipientAddrFmt.style}
                  >
                    <EditableCanvasText
                      value={rawClientAddress || clientAddress}
                      renderedDisplay={clientAddress}
                      fieldKey="client_address"
                      canEdit={canEditCanvasInline}
                      onCommit={onInlineFieldEdit}
                      rawFieldValues={inlineRawFieldValues}
                      multiline
                    />
                  </p>
                )}
                {customRecipientRows.map((row) => {
                  const rowFmt = applyTextFormatStyle(row.textStyle);
                  return (
                    <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                      {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                      <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                        {cleanResolvedRecipientField(row.value)}
                      </span>
                    </p>
                  );
                })}
              </div>
              <div className={`text-right shrink-0 ${typoScale.body} text-slate-600 space-y-0.5`}>
                {showClientTrn && (
                  <p
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                    className={recipientTrnFmt.className}
                    style={recipientTrnFmt.style}
                  >
                    <span className={`${typoScale.sub} text-slate-500 font-medium`}>
                      TRN:{' '}
                      <span className="text-slate-700 font-mono">
                        <EditableCanvasText
                          value={rawClientTrn || clientTrn}
                          renderedDisplay={clientTrn}
                          fieldKey="client_trn"
                          canEdit={canEditCanvasInline}
                          onCommit={onInlineFieldEdit}
                          rawFieldValues={inlineRawFieldValues}
                        />
                      </span>
                    </span>
                  </p>
                )}
                {((showClientPhone && clientPhone) || (showClientEmail && clientEmail)) && (
                  <p
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_contact'); } : undefined}
                    className={`text-slate-500 ${typoScale.sub} ${recipientContactFmt.className}`}
                    style={recipientContactFmt.style}
                  >
                    {[showClientPhone ? clientPhone : '', showClientEmail ? clientEmail : '']
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Standard 50% Half-Width Vertical Card Layout */
          <>
            <div>
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
              >
                {renderResolvedQuotationText(recipientHeadingText, tokenContext)}
              </div>
              {!isFieldOmitted('client_name', omittedFields) && (
                <h3
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                  className={`${typoScale.entityTitle} font-bold text-slate-900 whitespace-pre-line ${recipientNameFmt.className}`}
                  style={recipientNameFmt.style}
                >
                  <EditableCanvasText
                    value={rawClientEntityName}
                    renderedDisplay={clientEntityName}
                    fieldKey="client_name"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                  />
                </h3>
              )}
              {showAttention && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                  className={`${typoScale.body} text-slate-700 font-medium mt-0.5 whitespace-pre-line ${recipientAttnFmt.className}`}
                  style={recipientAttnFmt.style}
                >
                  Attn:{' '}
                  <span className="text-slate-900 font-semibold">
                    <EditableCanvasText
                      value={rawClientContactPerson || clientContactPerson}
                      renderedDisplay={clientContactPerson}
                      fieldKey="client_contact_person"
                      canEdit={canEditCanvasInline}
                      onCommit={onInlineFieldEdit}
                      rawFieldValues={inlineRawFieldValues}
                    />
                  </span>
                </p>
              )}
              {showClientAddress && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                  className={`${typoScale.body} text-slate-600 mt-0.5 whitespace-pre-line ${recipientAddrFmt.className}`}
                  style={recipientAddrFmt.style}
                >
                  <EditableCanvasText
                    value={rawClientAddress || clientAddress}
                    renderedDisplay={clientAddress}
                    fieldKey="client_address"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                    multiline
                  />
                </p>
              )}
              {customRecipientRows.map((row) => {
                const rowFmt = applyTextFormatStyle(row.textStyle);
                return (
                  <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                    {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                    <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                      {cleanResolvedRecipientField(row.value)}
                    </span>
                  </p>
                );
              })}
            </div>
            {(showClientTrn || (showClientPhone && clientPhone) || (showClientEmail && clientEmail)) && (
              <div className={`${typoScale.body} text-slate-600 space-y-0.5 ${isMinimal ? 'pt-1 mt-1' : 'pt-1.5 mt-1.5 border-t border-slate-200/60'}`}>
                {showClientTrn && (
                  <p
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                    className={recipientTrnFmt.className}
                    style={recipientTrnFmt.style}
                  >
                    <span className={`${typoScale.sub} text-slate-500 font-medium`}>
                      TRN:{' '}
                      <span className="text-slate-700">
                        <EditableCanvasText
                          value={rawClientTrn || clientTrn}
                          renderedDisplay={clientTrn}
                          fieldKey="client_trn"
                          canEdit={canEditCanvasInline}
                          onCommit={onInlineFieldEdit}
                          rawFieldValues={inlineRawFieldValues}
                        />
                      </span>
                    </span>
                  </p>
                )}
                {((showClientPhone && clientPhone) || (showClientEmail && clientEmail)) && (
                  <p
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_contact'); } : undefined}
                    className={`text-slate-500 ${typoScale.sub} ${recipientContactFmt.className}`}
                    style={recipientContactFmt.style}
                  >
                    {[showClientPhone ? clientPhone : '', showClientEmail ? clientEmail : '']
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );

    const offerHeadingText =
      (resolvedRecipientConfig.offerHeadingOverride || '').trim() || 'Commercial Offer';
    const showRevBadge =
      resolvedRecipientConfig.showRevisionBadge !== false &&
      resolvedRecipientConfig.revisionSuffixMode !== 'hidden';
    const revBadgeText = resolveQuotationTokens(
      (resolvedRecipientConfig.revisionBadgeTextOverride || '').trim() ||
        `Rev ${resolveRevisionNumber(quotation.revision_number)}`,
      tokenContext
    );
    const showStatusRow = resolvedRecipientConfig.showOfferStatus !== false;
    const offerStatusText = resolveQuotationTokens(
      (resolvedRecipientConfig.statusTextOverride || '').trim() ||
        String(quotation.status || 'Draft').toUpperCase(),
      tokenContext
    );
    const offerGridLayout = resolvedRecipientConfig.offerGridLayout || 'grid_2col';

    const offerHeadingFmt = getElemFmt('offer_heading');
    const offerRefFmt = getElemFmt('offer_quote_ref');
    const offerMetaGridFmt = getElemFmt('offer_meta_grid');
    const customOfferRows = Array.isArray(resolvedRecipientConfig.offerFieldRows)
      ? resolvedRecipientConfig.offerFieldRows.filter((r) => {
          if (r.enabled === false) return false;
          const resolvedVal = resolveQuotationTokens(r.value, tokenContext).trim();
          return Boolean(resolvedVal && resolvedVal !== '—');
        })
      : [];

    const getOfferCardRefFontClass = (refStr?: string) => {
      const refLen = String(refStr || '').trim().length;
      if (resolvedRecipientConfig.offerCardWidth !== '100' && refLen > 24) {
        return 'text-xs sm:text-sm tracking-tight break-all';
      }
      return `${typoScale.quoteRef} break-words`;
    };

    const renderOfferCard = () => {
      const rawOfferRefStr = quotation.formatted_quote_ref || quotation.quote_number || '';
      const activeOfferRefStr = resolveQuotationTokens(rawOfferRefStr, tokenContext) || rawOfferRefStr;
      return (
      <div
        key="offer_card"
        className={`quotation-quote-meta relative group transition-all duration-150 quotation-structural-section ${
          offerCardBase
        } ${isInteractive ? 'cursor-pointer' : ''} ${
          isQuoteMetaSelected
            ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0 print:outline-none !print:outline-none print:shadow-none !print:shadow-none'
            : isInteractive
            ? 'hover:ring-1 hover:ring-blue-300 print:ring-0 !print:ring-0 print:outline-none !print:outline-none'
            : ''
        }`}
        onClick={isInteractive ? (e) => {
          e.stopPropagation();
          onSelectSection?.('quote_meta', 'offer_card');
          onSelectBlock?.('quote_meta' as any);
        } : undefined}
        style={{ width: '100%', maxWidth: '100%', ...offerCardFmt.style }}
      >
        {isInteractive && (
          <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
            isQuoteMetaSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
          }`}>
            Commercial Offer
          </div>
        )}
        {isOfferFullWidth ? (
          /* Compact 100% Full-Width 4-Column Horizontal Metadata Strip */
          <div>
            <div className={`${isMinimal ? 'pb-1' : 'pb-1.5 border-b border-slate-200/60'} flex items-center justify-between gap-2`}>
              <span
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold shrink-0 ${offerHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
              >
                <EditableCanvasText
                  value={offerHeadingText}
                  renderedDisplay={renderResolvedQuotationText(offerHeadingText, tokenContext)}
                  fieldKey="document_title"
                  canEdit={canEditCanvasInline}
                  onCommit={onInlineFieldEdit}
                  rawFieldValues={inlineRawFieldValues}
                />
              </span>
              <div className="flex items-center justify-end gap-2 min-w-0 flex-1">
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className={`${typoScale.quoteRef} font-mono font-bold text-slate-900 break-words min-w-0 text-right leading-tight ${offerRefFmt.className}`}
                  style={offerRefFmt.style}
                >
                  <EditableCanvasText
                    value={rawOfferRefStr}
                    renderedDisplay={activeOfferRefStr}
                    fieldKey="quote_ref"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                  />
                </span>
                {showRevBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/80 shrink-0`}>
                    {revBadgeText}
                  </span>
                )}
              </div>
            </div>
            <div className={`grid grid-cols-4 gap-3 pt-1.5 ${typoScale.body} items-center ${offerMetaGridFmt.className}`} style={offerMetaGridFmt.style}>
              {!isFieldOmitted('issue_date', omittedFields) && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Date</span>
                  <span className="font-semibold text-slate-800">{formatDate(effectiveIssueDateIso)}</span>
                </div>
              )}
              {showValidity && resolvedValidUntilIso && resolvedValidUntilIso.trim() !== '' ? (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Valid Until</span>
                  <span className="font-semibold text-slate-800">{formatDate(resolvedValidUntilIso)}</span>
                </div>
              ) : showEnquiryRef && enquiryRef ? (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Enquiry Ref</span>
                  <span className="font-semibold text-slate-800 font-mono truncate block">{enquiryRef}</span>
                </div>
              ) : null}
              {showSalesRep && resolvedSalesRep && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Prepared By</span>
                  <span className="font-semibold text-slate-800 truncate block">
                    <EditableCanvasText
                      value={rawSalesRepCandidate}
                      renderedDisplay={resolvedSalesRep}
                      fieldKey="prepared_by"
                      canEdit={canEditCanvasInline}
                      onCommit={onInlineFieldEdit}
                      rawFieldValues={inlineRawFieldValues}
                    />
                  </span>
                </div>
              )}
              {showStatusRow && (
                <div className="text-right">
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Status</span>
                  <span className={`font-bold text-slate-700 uppercase tracking-wider ${typoScale.heading}`}>
                    {offerStatusText}
                  </span>
                </div>
              )}
              {customOfferRows.map((row) => (
                <div key={row.id}>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                    {renderResolvedQuotationText(row.label, tokenContext)}
                  </span>
                  <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} block`}>
                    {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Standard 50% Half-Width Vertical Card Layout */
          <>
            <div>
              <div className={`${isMinimal ? 'pb-0.5' : 'pb-1 border-b border-slate-200/60'} flex items-center justify-between gap-2`}>
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                  className={`${typoScale.heading} uppercase tracking-wider font-extrabold ${offerHeadingFmt.className}`}
                  style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
                >
                  <EditableCanvasText
                    value={offerHeadingText}
                    renderedDisplay={renderResolvedQuotationText(offerHeadingText, tokenContext)}
                    fieldKey="document_title"
                    canEdit={canEditCanvasInline}
                    onCommit={onInlineFieldEdit}
                    rawFieldValues={inlineRawFieldValues}
                  />
                </span>
                {showRevBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/80`}>
                    {revBadgeText}
                  </span>
                )}
              </div>
              {!isFieldOmitted('quote_ref', omittedFields) && (
                <div
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className={`py-1.5 text-center ${offerRefFmt.className}`}
                  style={offerRefFmt.style}
                >
                  <div className={`${getOfferCardRefFontClass(activeOfferRefStr)} font-mono font-bold text-slate-900 break-words leading-tight`}>
                    <EditableCanvasText
                      value={rawOfferRefStr}
                      renderedDisplay={activeOfferRefStr}
                      fieldKey="quote_ref"
                      canEdit={canEditCanvasInline}
                      onCommit={onInlineFieldEdit}
                      rawFieldValues={inlineRawFieldValues}
                      align="center"
                    />
                  </div>
                </div>
              )}
            </div>

            {offerGridLayout === 'table_1col' ? (
              <div className={`space-y-1 ${isMinimal ? 'pt-1' : 'pt-1.5 border-t border-slate-200/60'} ${typoScale.body} ${offerMetaGridFmt.className}`} style={offerMetaGridFmt.style}>
                {!isFieldOmitted('issue_date', omittedFields) && (
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>Date</span>
                    <span className="font-semibold text-slate-800">{formatDate(effectiveIssueDateIso)}</span>
                  </div>
                )}
                {showValidity && resolvedValidUntilIso && resolvedValidUntilIso.trim() !== '' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>Valid Until</span>
                    <span className="font-semibold text-slate-800">{formatDate(resolvedValidUntilIso)}</span>
                  </div>
                )}
                {showSalesRep && resolvedSalesRep && (
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>Prepared By</span>
                    <span className="font-semibold text-slate-800">
                      <EditableCanvasText
                        value={rawSalesRepCandidate}
                        renderedDisplay={resolvedSalesRep}
                        fieldKey="prepared_by"
                        canEdit={canEditCanvasInline}
                        onCommit={onInlineFieldEdit}
                        rawFieldValues={inlineRawFieldValues}
                      />
                    </span>
                  </div>
                )}
                {showEnquiryRef && enquiryRef && (
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>Enquiry Ref</span>
                    <span className="font-semibold text-slate-800 font-mono">{enquiryRef}</span>
                  </div>
                )}
                {customOfferRows.map((row) => (
                  <div key={row.id} className="flex items-center justify-between gap-2">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>
                      {renderResolvedQuotationText(row.label, tokenContext)}
                    </span>
                    <span className={row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </div>
                ))}
                {showStatusRow && (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>Status</span>
                    <span className={`font-bold text-slate-700 uppercase tracking-wider ${typoScale.heading}`}>
                      {offerStatusText}
                    </span>
                  </div>
                )}
              </div>
            ) : offerGridLayout === 'minimal_inline' ? (
              <div className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-1 ${isMinimal ? 'pt-1' : 'pt-1.5 border-t border-slate-200/60'} ${typoScale.sub} text-slate-600 ${offerMetaGridFmt.className}`} style={offerMetaGridFmt.style}>
                {!isFieldOmitted('issue_date', omittedFields) && (
                  <span><strong className="text-slate-500 uppercase">Date:</strong> {formatDate(effectiveIssueDateIso)}</span>
                )}
                {showValidity && resolvedValidUntilIso && resolvedValidUntilIso.trim() !== '' && (
                  <span>• <strong className="text-slate-500 uppercase">Valid:</strong> {formatDate(resolvedValidUntilIso)}</span>
                )}
                {showSalesRep && resolvedSalesRep && (
                  <span>
                    • <strong className="text-slate-500 uppercase">By:</strong>{' '}
                    <EditableCanvasText
                      value={rawSalesRepCandidate}
                      renderedDisplay={resolvedSalesRep}
                      fieldKey="prepared_by"
                      canEdit={canEditCanvasInline}
                      onCommit={onInlineFieldEdit}
                      rawFieldValues={inlineRawFieldValues}
                    />
                  </span>
                )}
                {showEnquiryRef && enquiryRef && (
                  <span>• <strong className="text-slate-500 uppercase">Ref:</strong> <span className="font-mono">{enquiryRef}</span></span>
                )}
                {customOfferRows.map((row) => (
                  <span key={row.id}>
                    • <strong className="text-slate-500 uppercase">{renderResolvedQuotationText(row.label, tokenContext)}:</strong> {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                ))}
                {showStatusRow && (
                  <span>• <strong className="text-slate-700 uppercase">{offerStatusText}</strong></span>
                )}
              </div>
            ) : (
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_meta_grid'); } : undefined}
                className={`grid grid-cols-2 gap-1.5 ${isMinimal ? 'pt-1' : 'pt-1.5 border-t border-slate-200/60'} ${typoScale.body} ${offerMetaGridFmt.className}`}
                style={offerMetaGridFmt.style}
              >
                {!isFieldOmitted('issue_date', omittedFields) && (
                  <div>
                    <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Date</span>
                    <span className="font-semibold text-slate-800">{formatDate(effectiveIssueDateIso)}</span>
                  </div>
                )}
                {showValidity && resolvedValidUntilIso && resolvedValidUntilIso.trim() !== '' && (
                  <div>
                    <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Valid Until</span>
                    <span className="font-semibold text-slate-800">{formatDate(resolvedValidUntilIso)}</span>
                  </div>
                )}
                {showSalesRep && resolvedSalesRep && (
                  <div>
                    <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Prepared By</span>
                    <span className="font-semibold text-slate-800 truncate block">
                      <EditableCanvasText
                        value={rawSalesRepCandidate}
                        renderedDisplay={resolvedSalesRep}
                        fieldKey="prepared_by"
                        canEdit={canEditCanvasInline}
                        onCommit={onInlineFieldEdit}
                        rawFieldValues={inlineRawFieldValues}
                      />
                    </span>
                  </div>
                )}
                {showEnquiryRef && enquiryRef && (
                  <div>
                    <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Enquiry Ref</span>
                    <span className="font-semibold text-slate-800 font-mono truncate block">{enquiryRef}</span>
                  </div>
                )}
                {customOfferRows.map((row) => (
                  <div key={row.id}>
                    <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                      {renderResolvedQuotationText(row.label, tokenContext)}
                    </span>
                    <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} truncate block`}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </div>
                ))}
                {showStatusRow && (
                  <div className="col-span-2 pt-0.5 flex items-center justify-between">
                    <span className={`text-slate-400 ${typoScale.sub} uppercase`}>Status</span>
                    <span className={`font-bold text-slate-700 uppercase tracking-wider ${typoScale.heading}`}>
                      {offerStatusText}
                    </span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
      );
    };

    const interactiveRecipientClass = isInteractive
      ? `cursor-pointer group relative transition-all ${
          isRecipientSelected
            ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0'
            : 'hover:ring-1 hover:ring-blue-400 print:ring-0 !print:ring-0'
        }`
      : '';
    const interactiveMetaClass = isInteractive
      ? `cursor-pointer group relative transition-all ${
          isQuoteMetaSelected
            ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0'
            : 'hover:ring-1 hover:ring-blue-400 print:ring-0 !print:ring-0'
        }`
      : '';
    const handleClickRecipientCard = isInteractive
      ? (e: React.MouseEvent) => {
          e.stopPropagation();
          onSelectSection?.('recipient_info', 'recipient_card');
          onSelectBlock?.('recipient_info' as any);
        }
      : undefined;
    const handleClickMetaCard = isInteractive
      ? (e: React.MouseEvent) => {
          e.stopPropagation();
          onSelectSection?.('quote_meta', 'offer_card');
          onSelectBlock?.('quote_meta' as any);
        }
      : undefined;

    const renderDeliveryNoteTopCards = () => {
      const doRef =
        deliveryMeta?.delivery_ref || quotation.formatted_quote_ref || quotation.quote_number;
      const doDate = formatDate(deliveryMeta?.delivery_date || quotation.created_at);
      const relatedQuote = formatCleanDocumentEnquiryRef(
        deliveryMeta?.related_quote_ref || quotation.quote_number || '—',
        'delivery_note',
        '—'
      );
      const custPo = deliveryMeta?.customer_po_no || (enquiry as any)?.po_number || '—';
      const siteContact = deliveryMeta?.site_contact_name || clientContactPerson || 'Site / Receiving Officer';
      const sitePhone = deliveryMeta?.site_contact_phone || clientPhone || '';
      const siteAddress = deliveryMeta?.delivery_address || clientAddress;
      const dispatchMode = deliveryMeta?.dispatch_mode || 'Company Transport';
      const vehicleNo = deliveryMeta?.vehicle_plate_no || '—';
      const driverInfo =
        [deliveryMeta?.driver_name, deliveryMeta?.driver_phone].filter(Boolean).join(' • ') || '—';
      const dispatchedBy =
        deliveryMeta?.dispatched_by_name || resolvedSalesRep || senderEntityName;
      const leftHeading =
        (deliveryMeta?.left_card_heading || resolvedRecipientConfig.recipientHeadingOverride || '').trim() ||
        'Consignee & Delivery Destination';
      const rightHeading =
        (deliveryMeta?.right_card_heading || resolvedRecipientConfig.offerHeadingOverride || '').trim() ||
        'Delivery Note / Order';
      const showDoBadge = deliveryMeta?.show_badge !== false && showRevBadge;
      const doBadgeText =
        (deliveryMeta?.badge_text || resolvedRecipientConfig.revisionBadgeTextOverride || '').trim() ||
        (columnConfig.showUnitPrice ? 'PRICED DISPATCH' : 'UNPRICED DISPATCH');

      return (
        <div
          className="w-full mb-2.5 quotation-client-offer-grid grid grid-cols-2 gap-3 print:grid print:grid-cols-2 print:gap-3 items-stretch break-inside-avoid page-break-inside-avoid print:mb-2.5"
          style={{ width: '100%', maxWidth: '100%', breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div
            className={`${recipientCardBase} ${interactiveRecipientClass} flex flex-col justify-between`}
            style={recipientCardFmt.style}
            onClick={handleClickRecipientCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isRecipientSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Consignee
              </div>
            )}
            <div>
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
              >
                {renderResolvedQuotationText(leftHeading, tokenContext)}
              </div>
              {!isFieldOmitted('client_name', omittedFields) && (
                <h3
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                  className={`${typoScale.entityTitle} font-bold text-slate-900 ${recipientNameFmt.className}`}
                  style={recipientNameFmt.style}
                >
                  {clientEntityName}
                </h3>
              )}
              {showAttention && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                  className={`${typoScale.body} text-slate-700 font-medium mt-0.5 ${recipientAttnFmt.className}`}
                  style={recipientAttnFmt.style}
                >
                  Site Contact: <span className="text-slate-900 font-semibold">{siteContact}</span>
                  {sitePhone ? ` • ${sitePhone}` : ''}
                </p>
              )}
              {showClientAddress && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                  className={`${typoScale.body} text-slate-600 mt-1 whitespace-pre-line ${recipientAddrFmt.className}`}
                  style={recipientAddrFmt.style}
                >
                  <span className="font-semibold text-slate-700">Delivery Address: </span>
                  {siteAddress}
                </p>
              )}
              {customRecipientRows.map((row) => {
                const rowFmt = applyTextFormatStyle(row.textStyle);
                return (
                  <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                    {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                    <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </p>
                );
              })}
            </div>
            <div className={`${typoScale.body} text-slate-600 pt-1.5 mt-1.5 border-t border-slate-200/60 flex items-center justify-between gap-2`}>
              <span>
                <span className={`${typoScale.sub} text-slate-500 font-medium`}>Customer PO #: </span>
                <span className="font-mono font-bold text-slate-800">{custPo}</span>
              </span>
              {showClientTrn && clientTrn && (
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                  className={`${typoScale.sub} text-slate-500 font-mono ${recipientTrnFmt.className}`}
                  style={recipientTrnFmt.style}
                >
                  Tax ID: {clientTrn}
                </span>
              )}
            </div>
          </div>

          <div
            className={`${offerCardBase} ${interactiveMetaClass} flex flex-col justify-between`}
            style={offerCardFmt.style}
            onClick={handleClickMetaCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isQuoteMetaSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Dispatch Details
              </div>
            )}
            <div>
              <div className="pb-1 border-b border-slate-200/60 flex items-center justify-between gap-2">
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                  className={`${typoScale.heading} uppercase tracking-wider font-extrabold ${offerHeadingFmt.className}`}
                  style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
                >
                  {renderResolvedQuotationText(rightHeading, tokenContext)}
                </span>
                {showDoBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200`}>
                    {doBadgeText}
                  </span>
                )}
              </div>
              {!isFieldOmitted('quote_ref', omittedFields) && (
                <div
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className="py-1 text-center"
                >
                  <div className={`${getOfferCardRefFontClass(doRef)} font-mono font-bold text-slate-900 ${offerRefFmt.className}`} style={offerRefFmt.style}>
                    {doRef}
                  </div>
                </div>
              )}
            </div>
            <div
              onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_meta_grid'); } : undefined}
              className={`grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/60 ${typoScale.body} ${offerMetaGridFmt.className}`}
              style={offerMetaGridFmt.style}
            >
              {!isFieldOmitted('issue_date', omittedFields) && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Delivery Date</span>
                  <span className="font-semibold text-slate-800">{doDate}</span>
                </div>
              )}
              {showEnquiryRef && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Quote Ref</span>
                  <span className="font-mono font-semibold text-slate-800 truncate block">{relatedQuote}</span>
                </div>
              )}
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Dispatch Mode</span>
                <span className="font-semibold text-slate-800 truncate block">{dispatchMode}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Vehicle / Carrier</span>
                <span className="font-mono font-semibold text-slate-800 truncate block">{vehicleNo}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Driver Contact</span>
                <span className="font-semibold text-slate-800 truncate block">{driverInfo}</span>
              </div>
              {showSalesRep && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Dispatched By</span>
                  <span className="font-semibold text-slate-800 truncate block">{dispatchedBy}</span>
                </div>
              )}
              {customOfferRows.map((row) => (
                <div key={row.id}>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                    {renderResolvedQuotationText(row.label, tokenContext)}
                  </span>
                  <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} truncate block`}>
                    {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    };

    const renderPurchaseOrderTopCards = () => {
      const isOrderAck = poMeta?.po_variant === 'order_acknowledgment';
      const poRef = poMeta?.po_ref || quotation.formatted_quote_ref || quotation.quote_number;
      const poDate = formatDate(poMeta?.po_date || quotation.created_at);
      const vendorName = isOrderAck
        ? clientEntityName
        : poMeta?.supplier_name || clientEntityName;
      const vendorAttn = isOrderAck
        ? clientContactPerson
        : poMeta?.supplier_contact || clientContactPerson || 'Order Desk / Commercial Dept.';
      const vendorAddress = isOrderAck
        ? clientAddress
        : poMeta?.supplier_address || clientAddress;
      const vendorTrn = isOrderAck
        ? clientTrn
        : poMeta?.supplier_trn || poMeta?.supplier_tax_id || clientTrn;
      const vendorContactLine = [
        isOrderAck ? clientPhone : poMeta?.supplier_phone || clientPhone,
        isOrderAck ? clientEmail : poMeta?.supplier_email || clientEmail
      ]
        .filter(Boolean)
        .join(' • ');
      const shipDestLabel =
        poMeta?.shipping_destination === 'project_site' || poMeta?.shipping_destination === 'Direct Client Site'
          ? 'Direct to Project Site'
          : poMeta?.shipping_destination === 'custom'
          ? 'Designated Delivery Point'
          : 'Warehouse / Receiving Office';
      const shipAddress =
        poMeta?.shipping_address || poMeta?.ship_to_address || senderAddress || 'As per shipping instructions';
      const cleanReqRef = formatCleanDocumentEnquiryRef(
        poMeta?.requisition_ref || enquiryRef,
        'purchase_order',
        'Stock Replenishment'
      );
      const leftHeading =
        (poMeta?.left_card_heading || resolvedRecipientConfig.recipientHeadingOverride || '').trim() ||
        (isOrderAck ? 'Customer / Ordering Entity' : 'Vendor / Supplier Details');
      const rightHeading =
        (poMeta?.right_card_heading || resolvedRecipientConfig.offerHeadingOverride || '').trim() ||
        (isOrderAck ? 'Order Acknowledgment' : 'Purchase Order');
      const showPoBadge = poMeta?.show_badge !== false && showRevBadge;
      const poBadgeText =
        (poMeta?.badge_text || resolvedRecipientConfig.revisionBadgeTextOverride || '').trim() ||
        `Rev ${resolveRevisionNumber(quotation.revision_number)}`;

      return (
        <div
          className="w-full mb-2.5 quotation-client-offer-grid grid grid-cols-2 gap-3 print:grid print:grid-cols-2 print:gap-3 items-stretch break-inside-avoid page-break-inside-avoid print:mb-2.5"
          style={{ width: '100%', maxWidth: '100%', breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div
            className={`${recipientCardBase} ${interactiveRecipientClass} flex flex-col justify-between`}
            style={recipientCardFmt.style}
            onClick={handleClickRecipientCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isRecipientSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Vendor &amp; Shipping
              </div>
            )}
            <div>
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
              >
                {renderResolvedQuotationText(leftHeading, tokenContext)}
              </div>
              {!isFieldOmitted('client_name', omittedFields) && (
                <h3
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                  className={`${typoScale.entityTitle} font-bold text-slate-900 ${recipientNameFmt.className}`}
                  style={recipientNameFmt.style}
                >
                  {vendorName}
                </h3>
              )}
              {showAttention && vendorAttn && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                  className={`${typoScale.body} text-slate-700 font-medium mt-0.5 ${recipientAttnFmt.className}`}
                  style={recipientAttnFmt.style}
                >
                  Attn: <span className="text-slate-900 font-semibold">{vendorAttn}</span>
                </p>
              )}
              {showClientAddress && vendorAddress && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                  className={`${typoScale.body} text-slate-600 mt-0.5 whitespace-pre-line ${recipientAddrFmt.className}`}
                  style={recipientAddrFmt.style}
                >
                  {vendorAddress}
                </p>
              )}
              {((showClientTrn && vendorTrn) || vendorContactLine) && (
                <div className={`${typoScale.sub} text-slate-500 mt-1 space-y-0.5`}>
                  {showClientTrn && vendorTrn && (
                    <div
                      onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                      className={recipientTrnFmt.className}
                      style={recipientTrnFmt.style}
                    >
                      Tax ID / TRN: <span className="font-mono text-slate-700">{vendorTrn}</span>
                    </div>
                  )}
                  {vendorContactLine && (
                    <div
                      onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_contact'); } : undefined}
                      className={recipientContactFmt.className}
                      style={recipientContactFmt.style}
                    >
                      {vendorContactLine}
                    </div>
                  )}
                </div>
              )}
              {customRecipientRows.map((row) => {
                const rowFmt = applyTextFormatStyle(row.textStyle);
                return (
                  <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                    {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                    <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </p>
                );
              })}
            </div>
            <div className={`${typoScale.body} text-slate-700 pt-1.5 mt-1.5 border-t border-slate-200/70 space-y-1`}>
              {!isOrderAck &&
                poMeta?.beneficiary_bank_details &&
                (poMeta.beneficiary_bank_details.bank_name ||
                  poMeta.beneficiary_bank_details.iban ||
                  poMeta.beneficiary_bank_details.account_number) && (
                  <div className="pb-1 border-b border-slate-200/60">
                    <span className={`${typoScale.sub} uppercase font-bold text-slate-500 block`}>
                      Vendor Beneficiary Bank:
                    </span>
                    <div className={`${typoScale.sub} text-slate-700 font-mono leading-snug`}>
                      {[
                        poMeta.beneficiary_bank_details.beneficiary_name,
                        poMeta.beneficiary_bank_details.bank_name,
                        poMeta.beneficiary_bank_details.iban ||
                          poMeta.beneficiary_bank_details.account_number,
                        poMeta.beneficiary_bank_details.swift_code
                          ? `SWIFT: ${poMeta.beneficiary_bank_details.swift_code}`
                          : ''
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  </div>
                )}
              <div className="flex items-center justify-between gap-2">
                <span className={`${typoScale.sub} uppercase font-bold text-slate-500`}>
                  Ship To ({shipDestLabel}):
                </span>
              </div>
              <p className={`${typoScale.sub} text-slate-700 font-medium mt-0.5 leading-snug`}>
                {shipAddress}
              </p>
            </div>
          </div>

          <div
            className={`${offerCardBase} ${interactiveMetaClass} flex flex-col justify-between`}
            style={offerCardFmt.style}
            onClick={handleClickMetaCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isQuoteMetaSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit PO Terms &amp; Dates
              </div>
            )}
            <div>
              <div className="pb-1 border-b border-slate-200/60 flex items-center justify-between gap-2">
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                  className={`${typoScale.heading} uppercase tracking-wider font-extrabold ${offerHeadingFmt.className}`}
                  style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
                >
                  {renderResolvedQuotationText(rightHeading, tokenContext)}
                </span>
                {showPoBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200`}>
                    {poBadgeText}
                  </span>
                )}
              </div>
              {!isFieldOmitted('quote_ref', omittedFields) && (
                <div
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className="py-1 text-center"
                >
                  <div className={`${getOfferCardRefFontClass(poRef)} font-mono font-bold text-slate-900 ${offerRefFmt.className}`} style={offerRefFmt.style}>
                    {poRef}
                  </div>
                </div>
              )}
            </div>
            <div
              onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_meta_grid'); } : undefined}
              className={`grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/60 ${typoScale.body} ${offerMetaGridFmt.className}`}
              style={offerMetaGridFmt.style}
            >
              {!isFieldOmitted('issue_date', omittedFields) && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>PO Date</span>
                  <span className="font-semibold text-slate-800">{poDate}</span>
                </div>
              )}
              {showEnquiryRef && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Requisition / Ref</span>
                  <span className="font-mono font-semibold text-slate-800 truncate block">
                    {cleanReqRef}
                  </span>
                </div>
              )}
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Incoterms</span>
                <span className="font-semibold text-slate-800 truncate block">
                  {poMeta?.incoterms || quotation.price_basis || 'Ex-Works'}
                </span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Payment Terms</span>
                <span className="font-semibold text-slate-800 truncate block">
                  {poMeta?.payment_terms || quotation.payment_terms || 'Standard'}
                </span>
              </div>
              {showValidity && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Target Delivery</span>
                  <span className="font-semibold text-slate-800 truncate block">
                    {poMeta?.expected_delivery_date || poMeta?.target_delivery_date
                      ? formatDate((poMeta.expected_delivery_date || poMeta.target_delivery_date)!)
                      : 'Immediate / As Agreed'}
                  </span>
                </div>
              )}
              {showSalesRep && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Issued By</span>
                  <span className="font-semibold text-slate-800 truncate block">
                    {poMeta?.requisitioner_name || resolvedSalesRep || senderEntityName}
                  </span>
                </div>
              )}
              {customOfferRows.map((row) => (
                <div key={row.id}>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                    {renderResolvedQuotationText(row.label, tokenContext)}
                  </span>
                  <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} truncate block`}>
                    {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    };

    const renderReceiptTopCards = () => {
      const recRef =
        receiptMeta?.receipt_ref || quotation.formatted_quote_ref || quotation.quote_number;
      const recDate = formatDate(receiptMeta?.receipt_date || quotation.created_at);
      const payerName = receiptMeta?.received_from || clientEntityName;
      const settlementFor = formatCleanDocumentEnquiryRef(
        receiptMeta?.settlement_for_ref || enquiryRef,
        'receipt',
        quotation.quote_number || 'Direct Account Settlement'
      );
      const payMethod = receiptMeta?.payment_method || 'Bank Transfer';
      const txnRef = receiptMeta?.bank_txn_ref || receiptMeta?.transaction_ref || receiptMeta?.cheque_no || '—';
      const leftHeading =
        (receiptMeta?.left_card_heading || resolvedRecipientConfig.recipientHeadingOverride || '').trim() ||
        'Received With Thanks From';
      const rightHeading =
        (receiptMeta?.right_card_heading || resolvedRecipientConfig.offerHeadingOverride || '').trim() ||
        'Official Payment Receipt';
      const showRecBadge = receiptMeta?.show_badge !== false && showRevBadge;
      const recBadgeText =
        (receiptMeta?.badge_text || resolvedRecipientConfig.revisionBadgeTextOverride || '').trim() ||
        'RECEIPT VOUCHER';

      return (
        <div
          className="w-full mb-2.5 quotation-client-offer-grid grid grid-cols-2 gap-3 print:grid print:grid-cols-2 print:gap-3 items-stretch break-inside-avoid page-break-inside-avoid print:mb-2.5"
          style={{ width: '100%', maxWidth: '100%', breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div
            className={`${recipientCardBase} ${interactiveRecipientClass} flex flex-col justify-between`}
            style={recipientCardFmt.style}
            onClick={handleClickRecipientCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isRecipientSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Payer
              </div>
            )}
            <div>
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
              >
                {renderResolvedQuotationText(leftHeading, tokenContext)}
              </div>
              {!isFieldOmitted('client_name', omittedFields) && (
                <h3
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                  className={`${typoScale.entityTitle} font-bold text-slate-900 ${recipientNameFmt.className}`}
                  style={recipientNameFmt.style}
                >
                  {payerName}
                </h3>
              )}
              {showAttention && clientContactPerson && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                  className={`${typoScale.body} text-slate-700 font-medium mt-0.5 ${recipientAttnFmt.className}`}
                  style={recipientAttnFmt.style}
                >
                  Attn: <span className="text-slate-900 font-semibold">{clientContactPerson}</span>
                </p>
              )}
              {showClientAddress && clientAddress && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                  className={`${typoScale.body} text-slate-600 mt-0.5 whitespace-pre-line ${recipientAddrFmt.className}`}
                  style={recipientAddrFmt.style}
                >
                  {clientAddress}
                </p>
              )}
              {customRecipientRows.map((row) => {
                const rowFmt = applyTextFormatStyle(row.textStyle);
                return (
                  <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                    {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                    <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </p>
                );
              })}
            </div>
            {((showClientTrn && clientTrn) || clientPhone || clientEmail) && (
              <div className={`${typoScale.sub} text-slate-500 pt-1.5 mt-1.5 border-t border-slate-200/60 flex items-center justify-between gap-2`}>
                {showClientTrn && clientTrn && (
                  <span
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                    className={`font-mono ${recipientTrnFmt.className}`}
                    style={recipientTrnFmt.style}
                  >
                    Tax ID / TRN: {clientTrn}
                  </span>
                )}
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_contact'); } : undefined}
                  className={recipientContactFmt.className}
                  style={recipientContactFmt.style}
                >
                  {[clientPhone, clientEmail].filter(Boolean).join(' • ')}
                </span>
              </div>
            )}
          </div>

          <div
            className={`${offerCardBase} ${interactiveMetaClass} flex flex-col justify-between`}
            style={offerCardFmt.style}
            onClick={handleClickMetaCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isQuoteMetaSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Receipt Details
              </div>
            )}
            <div>
              <div className="pb-1 border-b border-slate-200/60 flex items-center justify-between gap-2">
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                  className={`${typoScale.heading} uppercase tracking-wider font-extrabold ${offerHeadingFmt.className}`}
                  style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
                >
                  {renderResolvedQuotationText(rightHeading, tokenContext)}
                </span>
                {showRecBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200`}>
                    {recBadgeText}
                  </span>
                )}
              </div>
              {!isFieldOmitted('quote_ref', omittedFields) && (
                <div
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className="py-1 text-center"
                >
                  <div className={`${getOfferCardRefFontClass(recRef)} font-mono font-bold text-slate-900 ${offerRefFmt.className}`} style={offerRefFmt.style}>
                    {recRef}
                  </div>
                </div>
              )}
            </div>
            <div
              onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_meta_grid'); } : undefined}
              className={`grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/60 ${typoScale.body} ${offerMetaGridFmt.className}`}
              style={offerMetaGridFmt.style}
            >
              {!isFieldOmitted('issue_date', omittedFields) && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Receipt Date</span>
                  <span className="font-semibold text-slate-800">{recDate}</span>
                </div>
              )}
              {showEnquiryRef && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Settlement Ref</span>
                  <span className="font-mono font-semibold text-slate-800 truncate block">{settlementFor}</span>
                </div>
              )}
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Payment Mode</span>
                <span className="font-semibold text-slate-800 truncate block">{payMethod}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Transaction / Ref</span>
                <span className="font-mono font-semibold text-slate-800 truncate block">{txnRef}</span>
              </div>
              {customOfferRows.map((row) => (
                <div key={row.id}>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                    {renderResolvedQuotationText(row.label, tokenContext)}
                  </span>
                  <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} truncate block`}>
                    {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    };

    const renderPaymentVoucherTopCards = () => {
      const pvRef =
        pvMeta?.voucher_ref || pvMeta?.pv_ref || quotation.formatted_quote_ref || quotation.quote_number;
      const pvDate = formatDate(pvMeta?.voucher_date || pvMeta?.pv_date || quotation.created_at);
      const payeeName =
        pvMeta?.payee_name || pvMeta?.paid_to_vendor_name || poMeta?.supplier_name || clientEntityName;
      const payeeAttn =
        pvMeta?.payee_contact || pvMeta?.vendor_contact || poMeta?.supplier_contact || clientContactPerson;
      const payeeAddress =
        pvMeta?.payee_address || pvMeta?.vendor_address || poMeta?.supplier_address || clientAddress;
      const payeeTrn =
        pvMeta?.payee_trn || pvMeta?.vendor_trn || poMeta?.supplier_trn || clientTrn;
      const payMethod = pvMeta?.payment_method || 'Bank Transfer / TT';
      const txnRef = pvMeta?.utr_or_cheque_no || pvMeta?.bank_txn_ref || pvMeta?.cheque_no || '—';
      const allocList = pvMeta?.allocated_bills || pvMeta?.allocations || [];
      const rawLinkedRef =
        pvMeta?.vendor_invoice_no ||
        pvMeta?.linked_po_ref ||
        (Array.isArray(allocList) && allocList.length > 0
          ? allocList.length === 1
            ? allocList[0].vendor_invoice_no || allocList[0].bill_ref || allocList[0].bill_number
            : `${allocList.length} Vendor Bills`
          : enquiryRef);
      const linkedRef = formatCleanDocumentEnquiryRef(
        rawLinkedRef,
        'payment_voucher',
        'Direct Vendor Settlement'
      );
      const leftHeading =
        (pvMeta?.left_card_heading || resolvedRecipientConfig.recipientHeadingOverride || '').trim() ||
        'Paid To (Beneficiary / Vendor)';
      const rightHeading =
        (pvMeta?.right_card_heading || resolvedRecipientConfig.offerHeadingOverride || '').trim() ||
        'Outbound Payment Voucher';
      const showPvBadge = pvMeta?.show_badge !== false && showRevBadge;
      const pvBadgeText =
        (pvMeta?.badge_text || resolvedRecipientConfig.revisionBadgeTextOverride || '').trim() ||
        'PAYMENT VOUCHER';

      return (
        <div
          className="w-full mb-2.5 quotation-client-offer-grid grid grid-cols-2 gap-3 print:grid print:grid-cols-2 print:gap-3 items-stretch break-inside-avoid page-break-inside-avoid print:mb-2.5"
          style={{ width: '100%', maxWidth: '100%', breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div
            className={`${recipientCardBase} ${interactiveRecipientClass} flex flex-col justify-between`}
            style={recipientCardFmt.style}
            onClick={handleClickRecipientCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isRecipientSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Payee / Vendor
              </div>
            )}
            <div>
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
              >
                {renderResolvedQuotationText(leftHeading, tokenContext)}
              </div>
              {!isFieldOmitted('client_name', omittedFields) && (
                <h3
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                  className={`${typoScale.entityTitle} font-bold text-slate-900 ${recipientNameFmt.className}`}
                  style={recipientNameFmt.style}
                >
                  {payeeName}
                </h3>
              )}
              {showAttention && payeeAttn && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                  className={`${typoScale.body} text-slate-700 font-medium mt-0.5 ${recipientAttnFmt.className}`}
                  style={recipientAttnFmt.style}
                >
                  Attn: <span className="text-slate-900 font-semibold">{payeeAttn}</span>
                </p>
              )}
              {showClientAddress && payeeAddress && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                  className={`${typoScale.body} text-slate-600 mt-0.5 whitespace-pre-line ${recipientAddrFmt.className}`}
                  style={recipientAddrFmt.style}
                >
                  {payeeAddress}
                </p>
              )}
              {customRecipientRows.map((row) => {
                const rowFmt = applyTextFormatStyle(row.textStyle);
                return (
                  <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                    {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                    <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </p>
                );
              })}
            </div>
            {((showClientTrn && payeeTrn) || pvMeta?.vendor_phone || pvMeta?.vendor_email || clientPhone || clientEmail) && (
              <div className={`${typoScale.sub} text-slate-500 pt-1.5 mt-1.5 border-t border-slate-200/60 flex items-center justify-between gap-2`}>
                {showClientTrn && payeeTrn && (
                  <span
                    onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                    className={`font-mono ${recipientTrnFmt.className}`}
                    style={recipientTrnFmt.style}
                  >
                    Tax ID / TRN: {payeeTrn}
                  </span>
                )}
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_contact'); } : undefined}
                  className={recipientContactFmt.className}
                  style={recipientContactFmt.style}
                >
                  {[pvMeta?.vendor_phone || clientPhone, pvMeta?.vendor_email || clientEmail].filter(Boolean).join(' • ')}
                </span>
              </div>
            )}
          </div>

          <div
            className={`${offerCardBase} ${interactiveMetaClass} flex flex-col justify-between`}
            style={offerCardFmt.style}
            onClick={handleClickMetaCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isQuoteMetaSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Voucher &amp; Allocations
              </div>
            )}
            <div>
              <div className="pb-1 border-b border-slate-200/60 flex items-center justify-between gap-2">
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                  className={`${typoScale.heading} uppercase tracking-wider font-extrabold ${offerHeadingFmt.className}`}
                  style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
                >
                  {renderResolvedQuotationText(rightHeading, tokenContext)}
                </span>
                {showPvBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200`}>
                    {pvBadgeText}
                  </span>
                )}
              </div>
              {!isFieldOmitted('quote_ref', omittedFields) && (
                <div
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className="py-1 text-center"
                >
                  <div className={`${getOfferCardRefFontClass(pvRef)} font-mono font-bold text-slate-900 ${offerRefFmt.className}`} style={offerRefFmt.style}>
                    {pvRef}
                  </div>
                </div>
              )}
            </div>
            <div
              onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_meta_grid'); } : undefined}
              className={`grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/60 ${typoScale.body} ${offerMetaGridFmt.className}`}
              style={offerMetaGridFmt.style}
            >
              {!isFieldOmitted('issue_date', omittedFields) && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Voucher Date</span>
                  <span className="font-semibold text-slate-800">{pvDate}</span>
                </div>
              )}
              {showEnquiryRef && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Vendor Inv / PO Ref</span>
                  <span className="font-mono font-semibold text-slate-800 truncate block">{linkedRef}</span>
                </div>
              )}
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Disbursement Mode</span>
                <span className="font-semibold text-slate-800 truncate block">{payMethod}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>UTR / Cheque Ref</span>
                <span className="font-mono font-semibold text-slate-800 truncate block">{txnRef}</span>
              </div>
              {customOfferRows.map((row) => (
                <div key={row.id}>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                    {renderResolvedQuotationText(row.label, tokenContext)}
                  </span>
                  <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} truncate block`}>
                    {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    };

    const renderVendorReturnTopCards = () => {
      const isDn = isDebitNote || returnMeta?.return_mode === 'debit_note';
      const retRef = returnMeta?.return_ref || quotation.formatted_quote_ref || quotation.quote_number;
      const retDate = formatDate(returnMeta?.return_date || quotation.created_at);
      const vendorName =
        returnMeta?.supplier_name || returnMeta?.vendor_name || poMeta?.supplier_name || clientEntityName;
      const vendorAttn =
        returnMeta?.supplier_contact || returnMeta?.vendor_contact || poMeta?.supplier_contact || clientContactPerson;
      const vendorAddress =
        returnMeta?.supplier_address || returnMeta?.vendor_address || poMeta?.supplier_address || clientAddress;
      const vendorTrn =
        returnMeta?.supplier_trn || returnMeta?.vendor_trn || poMeta?.supplier_trn || clientTrn;
      const origPo = formatCleanDocumentEnquiryRef(
        returnMeta?.original_po_ref || poMeta?.po_ref,
        quotation.document_type,
        '—'
      );
      const origGrnOrInv = returnMeta?.vendor_invoice_no || returnMeta?.original_grn_ref || '—';
      const reason = returnMeta?.return_reason || 'Defective / Non-Conforming';
      const resolution = returnMeta?.resolution_type || (isDn ? 'Credit Note / Bill Deduction' : 'Replacement Dispatch');
      const leftHeading =
        (returnMeta?.left_card_heading || resolvedRecipientConfig.recipientHeadingOverride || '').trim() ||
        (isDn ? 'Debit Note Issued To (Vendor)' : 'Material Returned To (Vendor)');
      const rightHeading =
        (returnMeta?.right_card_heading || resolvedRecipientConfig.offerHeadingOverride || '').trim() ||
        (isDn ? 'Vendor Debit Note' : 'Material Return Note');
      const showRetBadge = returnMeta?.show_badge !== false && showRevBadge;
      const retBadgeText =
        (returnMeta?.badge_text || resolvedRecipientConfig.revisionBadgeTextOverride || '').trim() ||
        (isDn ? 'DEBIT NOTE (CLAIM)' : 'UNPRICED MRN');

      return (
        <div
          className="w-full mb-2.5 quotation-client-offer-grid grid grid-cols-2 gap-3 print:grid print:grid-cols-2 print:gap-3 items-stretch break-inside-avoid page-break-inside-avoid print:mb-2.5"
          style={{ width: '100%', maxWidth: '100%', breakInside: 'avoid', pageBreakInside: 'avoid' }}
        >
          <div
            className={`${recipientCardBase} ${interactiveRecipientClass} flex flex-col justify-between`}
            style={recipientCardFmt.style}
            onClick={handleClickRecipientCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isRecipientSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Vendor &amp; Reason
              </div>
            )}
            <div>
              <div
                onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_heading'); } : undefined}
                className={`${typoScale.heading} uppercase tracking-wider font-extrabold mb-1 ${recipientHeadingFmt.className}`}
                style={{ color: themePalette.textAccent, ...recipientHeadingFmt.style }}
              >
                {renderResolvedQuotationText(leftHeading, tokenContext)}
              </div>
              {!isFieldOmitted('client_name', omittedFields) && (
                <h3
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_entity_name'); } : undefined}
                  className={`${typoScale.entityTitle} font-bold text-slate-900 ${recipientNameFmt.className}`}
                  style={recipientNameFmt.style}
                >
                  {vendorName}
                </h3>
              )}
              {showAttention && vendorAttn && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_attention'); } : undefined}
                  className={`${typoScale.body} text-slate-700 font-medium mt-0.5 ${recipientAttnFmt.className}`}
                  style={recipientAttnFmt.style}
                >
                  Attn: <span className="text-slate-900 font-semibold">{vendorAttn}</span>
                </p>
              )}
              {showClientAddress && vendorAddress && (
                <p
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_address'); } : undefined}
                  className={`${typoScale.body} text-slate-600 mt-0.5 whitespace-pre-line ${recipientAddrFmt.className}`}
                  style={recipientAddrFmt.style}
                >
                  {vendorAddress}
                </p>
              )}
              {customRecipientRows.map((row) => {
                const rowFmt = applyTextFormatStyle(row.textStyle);
                return (
                  <p key={row.id} className={`${typoScale.body} text-slate-700 mt-0.5 whitespace-pre-line ${rowFmt.className}`} style={rowFmt.style}>
                    {row.label ? <span className="font-semibold text-slate-600">{renderResolvedQuotationText(row.label, tokenContext)}: </span> : null}
                    <span className={row.valueBold ? 'font-bold text-slate-900' : ''}>
                      {renderResolvedQuotationText(row.value, tokenContext)}
                    </span>
                  </p>
                );
              })}
            </div>
            <div className={`${typoScale.sub} text-slate-600 pt-1.5 mt-1.5 border-t border-slate-200/60 flex items-center justify-between gap-2`}>
              <span>
                Primary Reason: <strong className="text-rose-700">{reason}</strong>
              </span>
              {showClientTrn && vendorTrn && (
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('recipient_info', 'recipient_trn'); } : undefined}
                  className={`font-mono ${recipientTrnFmt.className}`}
                  style={recipientTrnFmt.style}
                >
                  TRN: {vendorTrn}
                </span>
              )}
            </div>
          </div>

          <div
            className={`${offerCardBase} ${interactiveMetaClass} flex flex-col justify-between`}
            style={offerCardFmt.style}
            onClick={handleClickMetaCard}
          >
            {isInteractive && (
              <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
                isQuoteMetaSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
              }`}>
                Click to Edit Return / Debit Details
              </div>
            )}
            <div>
              <div className="pb-1 border-b border-slate-200/60 flex items-center justify-between gap-2">
                <span
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_heading'); } : undefined}
                  className={`${typoScale.heading} uppercase tracking-wider font-extrabold ${offerHeadingFmt.className}`}
                  style={{ color: themePalette.textAccent, ...offerHeadingFmt.style }}
                >
                  {renderResolvedQuotationText(rightHeading, tokenContext)}
                </span>
                {showRetBadge && (
                  <span className={`${typoScale.sub} font-mono font-bold text-rose-800 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200`}>
                    {retBadgeText}
                  </span>
                )}
              </div>
              {!isFieldOmitted('quote_ref', omittedFields) && (
                <div
                  onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_quote_ref'); } : undefined}
                  className="py-1 text-center"
                >
                  <div className={`${getOfferCardRefFontClass(retRef)} font-mono font-bold text-slate-900 ${offerRefFmt.className}`} style={offerRefFmt.style}>
                    {retRef}
                  </div>
                </div>
              )}
            </div>
            <div
              onClick={isInteractive ? (e) => { e.stopPropagation(); onSelectSection?.('quote_meta', 'offer_meta_grid'); } : undefined}
              className={`grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-200/60 ${typoScale.body} ${offerMetaGridFmt.className}`}
              style={offerMetaGridFmt.style}
            >
              {!isFieldOmitted('issue_date', omittedFields) && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Issue Date</span>
                  <span className="font-semibold text-slate-800">{retDate}</span>
                </div>
              )}
              {showEnquiryRef && (
                <div>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Original PO Ref</span>
                  <span className="font-mono font-semibold text-slate-800 truncate block">{origPo}</span>
                </div>
              )}
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Vendor Inv / GRN</span>
                <span className="font-mono font-semibold text-slate-800 truncate block">{origGrnOrInv}</span>
              </div>
              <div>
                <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>Resolution Mode</span>
                <span className="font-semibold text-slate-800 truncate block">{resolution}</span>
              </div>
              {customOfferRows.map((row) => (
                <div key={row.id}>
                  <span className={`text-slate-400 ${typoScale.sub} uppercase block`}>
                    {renderResolvedQuotationText(row.label, tokenContext)}
                  </span>
                  <span className={`${row.valueBold ? 'font-bold text-slate-900' : 'font-semibold text-slate-800'} truncate block`}>
                    {renderResolvedQuotationText(row.value, tokenContext)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    };

    return (
      <>
        {!page1Header || page1Header.mode === 'full_repeat'
          ? renderHeaderBrandingElement(false, page1Header)
          : page1Header.mode === 'none'
          ? null
          : renderCompactRunningHeader(
              page1DisplayNum,
              totalDocumentPages,
              '',
              page1Header,
              { variant: 'body' }
            )}

        {resolvedSubjectPlacement === 'above_cards' && renderSubjectBanner()}
        {isDeliveryNote ? (
          renderDeliveryNoteTopCards()
        ) : isPurchaseOrder ? (
          renderPurchaseOrderTopCards()
        ) : isReceiptVoucher ? (
          renderReceiptTopCards()
        ) : isPaymentVoucher ? (
          renderPaymentVoucherTopCards()
        ) : isMaterialReturnNote || isDebitNote ? (
          renderVendorReturnTopCards()
        ) : (
          <div
            className="w-full mb-3 quotation-client-offer-grid grid grid-cols-2 gap-3 print:grid print:grid-cols-2 print:gap-3 items-stretch break-inside-avoid page-break-inside-avoid print:mb-3"
            style={{ width: '100%', maxWidth: '100%', breakInside: 'avoid', pageBreakInside: 'avoid' }}
          >
            <div
              className={`${topCardsLayout.recipientGridPosition.placementClass} flex flex-col break-inside-avoid page-break-inside-avoid`}
              style={{
                gridRowStart: topCardsLayout.recipientGridPosition.gridRowStart,
                gridColumnStart: topCardsLayout.recipientGridPosition.gridColumnStart,
                gridColumnEnd: topCardsLayout.recipientGridPosition.gridColumnEnd,
                breakInside: 'avoid',
                pageBreakInside: 'avoid'
              }}
            >
              {renderRecipientCard()}
            </div>
            <div
              className={`${topCardsLayout.offerGridPosition.placementClass} flex flex-col break-inside-avoid page-break-inside-avoid`}
              style={{
                gridRowStart: topCardsLayout.offerGridPosition.gridRowStart,
                gridColumnStart: topCardsLayout.offerGridPosition.gridColumnStart,
                gridColumnEnd: topCardsLayout.offerGridPosition.gridColumnEnd,
                breakInside: 'avoid',
                pageBreakInside: 'avoid'
              }}
            >
              {renderOfferCard()}
            </div>
          </div>
        )}
        {resolvedSubjectPlacement === 'below_cards' && renderSubjectBanner()}
      </>
    );
  };

  // Pre-compute global option groups, full option totals, and final sheet index per option across all unchunked line items
  const globalOptionPaginationMeta = React.useMemo(() => {
    const distinctOptionGroupsAll: string[] = [];
    const fullOptionGroupTotals: Record<string, number> = { all: 0, baseline: 0, active: 0 };
    const firstItemTitleByOptionKey: Record<string, string> = {};
    let hasOptionalOrAddonItems = false;

    rawLineItems.forEach((it) => {
      if (it.isCompositeContinuation) return;
      const rawItemVal = Number(
        it.total_price ??
          it.line_total ??
          (Number(it.quantity) || 1) * (Number(it.unit_price) || 0)
      );
      const isDiscount =
        it.item_type === 'discount' ||
        (it as any).classification === 'Discount / Rebate';
      const itemTotal = isDiscount ? -Math.abs(rawItemVal) : rawItemVal;
      fullOptionGroupTotals.all = (fullOptionGroupTotals.all || 0) + itemTotal;

      const optRaw = String(it.option || it.option_group || '').trim();
      const optLower = optRaw.toLowerCase();
      if (Boolean(it.is_optional) || optLower.includes('optional') || optLower.includes('add-on')) {
        hasOptionalOrAddonItems = true;
      }

      if (isNamedOptionGroup(optRaw)) {
        const existingMatch = distinctOptionGroupsAll.find(
          (g) => g.toLowerCase() === optRaw.toLowerCase()
        );
        const canonicalOpt = existingMatch || optRaw;
        if (!existingMatch) {
          distinctOptionGroupsAll.push(canonicalOpt);
        }
        const lowerKey = canonicalOpt.toLowerCase();
        fullOptionGroupTotals[lowerKey] = (fullOptionGroupTotals[lowerKey] || 0) + itemTotal;
        if (!firstItemTitleByOptionKey[lowerKey] && it.item_name) {
          firstItemTitleByOptionKey[lowerKey] = it.item_name;
        }
      } else if (!Boolean(it.is_optional) && !optLower.includes('optional') && !optLower.includes('add-on')) {
        fullOptionGroupTotals.baseline = (fullOptionGroupTotals.baseline || 0) + itemTotal;
      }
    });

    const unchunkedNonContItems = rawLineItems.filter((it) => !it.isCompositeContinuation);
    const activeCalcSubtotal = QuotationRepository.calculateTotals(
      unchunkedNonContItems,
      0,
      quotation.tax_mode || 'taxes_extra',
      Number(quotation.tax_rate_percent ?? 5),
      quotation.option_display_mode
    ).subtotal;
    fullOptionGroupTotals.active =
      distinctOptionGroupsAll.length > 1 || hasOptionalOrAddonItems
        ? activeCalcSubtotal
        : fullOptionGroupTotals.all;

    const finalChunkIndexByOptionKey: Record<string, number> = {};
    const firstChunkIndexByOptionKey: Record<string, number> = {};
    sheetPartitions.forEach((sheet, sIdx) => {
      const itemsOnSheet = sheet.tableChunk?.items || [];
      if (itemsOnSheet.length > 0) {
        finalChunkIndexByOptionKey.all = sIdx;
        if (firstChunkIndexByOptionKey.all === undefined) {
          firstChunkIndexByOptionKey.all = sIdx;
        }
      }
      itemsOnSheet.forEach((it) => {
        const optRaw = String(it.option || it.option_group || '').trim();
        const key = isNamedOptionGroup(optRaw) ? optRaw.toLowerCase() : 'baseline';
        finalChunkIndexByOptionKey[key] = sIdx;
        if (firstChunkIndexByOptionKey[key] === undefined) {
          firstChunkIndexByOptionKey[key] = sIdx;
        }
      });
    });

    return {
      distinctOptionGroupsAll,
      fullOptionGroupTotals,
      firstItemTitleByOptionKey,
      finalChunkIndexByOptionKey,
      firstChunkIndexByOptionKey
    };
  }, [rawLineItems, sheetPartitions]);

  const renderItemsTable = (
    pageItems: QuotationLineItem[],
    startIndex: number,
    showEmptyPlaceholder: boolean,
    isContinuation: boolean = false,
    chunkIndex: number = 0
  ) => {
    const resolvedTableRadiusClass =
      (propGlobalCardRadius || quotation.globalCardRadius || profile?.globalCardRadius || resolvedRecipientConfig.globalCardRadius) === 'sharp'
        ? 'rounded-none'
        : 'rounded-lg';

    const {
      distinctOptionGroupsAll,
      fullOptionGroupTotals,
      firstItemTitleByOptionKey,
      finalChunkIndexByOptionKey,
      firstChunkIndexByOptionKey
    } = globalOptionPaginationMeta;

    const shouldSplitByOptionTables =
      resolvedOptionDisplayMode === 'all_separate_tables' && distinctOptionGroupsAll.length > 1;

    const tableGroups: Array<{
      optionKey: string;
      optionBannerTitle?: string;
      items: QuotationLineItem[];
    }> = shouldSplitByOptionTables
      ? (() => {
          const groups: Array<{
            optionKey: string;
            optionBannerTitle?: string;
            items: QuotationLineItem[];
          }> = [];
          const baselineWithoutOption = pageItems.filter((it) => {
            const opt = String(it.option || it.option_group || '').trim();
            return !isNamedOptionGroup(opt);
          });
          if (baselineWithoutOption.length > 0) {
            const isBaselineCont =
              firstChunkIndexByOptionKey.baseline !== undefined &&
              chunkIndex > firstChunkIndexByOptionKey.baseline;
            groups.push({
              optionKey: 'baseline',
              optionBannerTitle: isBaselineCont
                ? 'BASELINE COMMERCIAL SCHEDULE (CONTINUED)'
                : 'BASELINE COMMERCIAL SCHEDULE',
              items: baselineWithoutOption
            });
          }
          distinctOptionGroupsAll.forEach((optGroup, gIdx) => {
            const lowerOpt = optGroup.toLowerCase();
            const groupItems = pageItems.filter(
              (it) => String(it.option || it.option_group || '').trim().toLowerCase() === lowerOpt
            );
            if (groupItems.length > 0) {
              const customTitle = quotation.option_group_titles?.[optGroup]?.trim();
              const firstTitle =
                firstItemTitleByOptionKey[lowerOpt] || groupItems[0]?.item_name || '';
              const isOptCont =
                firstChunkIndexByOptionKey[lowerOpt] !== undefined &&
                chunkIndex > firstChunkIndexByOptionKey[lowerOpt];
              const baseBanner =
                customTitle ||
                `OPTION ${gIdx + 1} (${optGroup.toUpperCase()})${firstTitle ? ` — ${firstTitle}` : ''}`;
              groups.push({
                optionKey: optGroup,
                optionBannerTitle: isOptCont ? `${baseBanner} (CONTINUED)` : baseBanner,
                items: groupItems
              });
            }
          });
          return groups;
        })()
      : [
          {
            optionKey: 'all',
            optionBannerTitle:
              distinctOptionGroupsAll.length === 1 &&
              isNamedOptionGroup(distinctOptionGroupsAll[0]) &&
              resolvedOptionDisplayMode !== 'combined_table' &&
              !rawLineItems.some(
                (it) =>
                  !it.isCompositeContinuation &&
                  !isOptionalQuotationLineItem(it) &&
                  !isNamedOptionGroup(String(it.option || it.option_group || '').trim())
              )
                ? (() => {
                    const singleOpt = distinctOptionGroupsAll[0];
                    const lowerSingle = singleOpt.toLowerCase();
                    const baseSingle =
                      quotation.option_group_titles?.[singleOpt]?.trim() ||
                      `${singleOpt.toUpperCase()} — ${
                        firstItemTitleByOptionKey[lowerSingle] ||
                        pageItems[0]?.item_name ||
                        'COMMERCIAL SCHEDULE'
                      }`;
                    return isContinuation ? `${baseSingle} (CONTINUED)` : baseSingle;
                  })()
                : undefined,
            items: pageItems
          }
        ];

    return (
      <section
        ref={!isContinuation ? tableRef : undefined}
        className={`quotation-items-section mb-3 print:mb-2 w-full transition-all duration-150 ${
          isMinimal ? 'rounded-none' : resolvedTableRadiusClass
        } quotation-structural-section relative group ${
          isInteractive ? 'cursor-pointer' : ''
        } ${
          isTableSelected
            ? 'ring-2 ring-blue-500 ring-offset-2 shadow-sm print:ring-0 !print:ring-0 print:outline-none !print:outline-none print:shadow-none !print:shadow-none'
            : isInteractive
            ? 'hover:ring-1 hover:ring-blue-300 print:ring-0 !print:ring-0 print:outline-none !print:outline-none'
            : ''
        }`}
        onClick={isInteractive ? (e) => {
          e.stopPropagation();
          if (onSelectSection) {
            onSelectSection('items_table');
          } else if (onSelectBlock) {
            onSelectBlock('items_table' as any);
          }
        } : undefined}
        style={{ width: '100%', maxWidth: '100%' }}
      >
        {isInteractive && !isContinuation && (
          <div className={`quotation-canvas-guide absolute -top-2.5 right-3 px-2 py-0.5 rounded text-[9px] font-semibold tracking-wide uppercase shadow-xs transition-opacity print:hidden z-10 ${
            isTableSelected ? 'bg-blue-600 text-white opacity-100' : 'bg-slate-200 text-slate-700 opacity-0 group-hover:opacity-100'
          }`}>
            {isTableSelected ? 'Editing Table Layout' : 'Click to Inspect Table'}
          </div>
        )}
        <div className="space-y-4 w-full" style={{ width: '100%', maxWidth: '100%' }}>
          {tableGroups.map((group, groupIdx) => {
            const normGroupKey = group.optionKey.toLowerCase();
            const groupTotal = group.items.reduce((acc, it) => {
              if (it.isCompositeContinuation) return acc;
              const rawItemVal = Number(
                it.total_price ??
                  it.line_total ??
                  (Number(it.quantity) || 1) * (Number(it.unit_price) || 0)
              );
              const signedVal = it.item_type === 'discount' ? -Math.abs(rawItemVal) : rawItemVal;
              return acc + signedVal;
            }, 0);
            const fullGroupTotal =
              !shouldSplitByOptionTables && normGroupKey === 'all'
                ? fullOptionGroupTotals.active ?? fullOptionGroupTotals.all ?? groupTotal
                : fullOptionGroupTotals[normGroupKey] ?? groupTotal;
            const lastChunkIdxForGroup =
              finalChunkIndexByOptionKey[normGroupKey] ?? Math.max(0, sheetPartitions.length - 1);
            const isFinalChunkForGroup = chunkIndex >= lastChunkIdxForGroup;

            const groupScopeNotes = group.items
              .filter((it) => !it.hasMoreSubComponentsAfter)
              .map((it) => (it.option_scope_notes || '').trim())
              .filter(Boolean);

            const isImgColBeforeDesc = lineItemImageColumnPosition !== 'after_desc';

            const resolveItemEffectiveLayout = (
              it: QuotationLineItem
            ): 'column' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule' | 'hidden' => {
              const ovr = it.image_display_override || 'inherit';
              if (ovr !== 'inherit') return ovr;
              if (!showLineItemImages) return 'hidden';
              if (lineItemImageLayout === 'inline') return 'inline_left';
              return lineItemImageLayout;
            };

            const resolveItemImageDimensions = (
              it: QuotationLineItem,
              mode: 'column' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule'
            ): { widthPx: number; heightPx?: number; aspectRatio: '1:1' | '4:3' | '16:9' | 'auto' } => {
              const rawSizeKey =
                it.image_size_override && it.image_size_override !== 'inherit'
                  ? (it.image_size_override as string)
                  : lineItemImageSize;
              const sizeKey =
                rawSizeKey === 'compact'
                  ? 'sm'
                  : rawSizeKey === 'standard'
                  ? 'md'
                  : rawSizeKey === 'large'
                  ? 'lg'
                  : rawSizeKey;
              const widthPx =
                sizeKey === 'xs'
                  ? 32
                  : sizeKey === 'sm'
                  ? 48
                  : sizeKey === 'md'
                  ? 72
                  : sizeKey === 'lg'
                  ? 110
                  : sizeKey === 'xl'
                  ? 160
                  : lineItemImagePx;
              const rawAspect =
                it.image_aspect_override && it.image_aspect_override !== 'inherit'
                  ? (it.image_aspect_override as string)
                  : lineItemImageAspectRatio;
              const aspectRatio: '1:1' | '4:3' | '16:9' | 'auto' =
                rawAspect === 'square'
                  ? '1:1'
                  : rawAspect === 'natural' || rawAspect === 'contain'
                  ? 'auto'
                  : (rawAspect as '1:1' | '4:3' | '16:9' | 'auto');

              // Cap width in dedicated column (108px) and inline_left/inline_right (128px) so a large
              // 220px global size never crushes the item title & 15 technical spec attributes.
              // In below_specs (Below Specs Banner) and photo_schedule, allow the full widthPx (up to 260px).
              const effectiveW =
                mode === 'column'
                  ? Math.min(widthPx, 108)
                  : mode === 'inline_left' || mode === 'inline_right'
                  ? Math.min(widthPx, 128)
                  : widthPx;

              if (aspectRatio === 'auto') {
                return { widthPx: effectiveW, heightPx: undefined, aspectRatio };
              }
              const ratioFactor =
                aspectRatio === '16:9' ? 9 / 16 : aspectRatio === '4:3' ? 3 / 4 : 1;
              return {
                widthPx: effectiveW,
                heightPx: Math.round(effectiveW * ratioFactor),
                aspectRatio
              };
            };

            const getFrameClasses = (it: QuotationLineItem) => {
              const bgFill =
                (it as any).image_bg_mode ||
                it.image_adjustments?.bgFill ||
                lineItemImageBgFill ||
                'transparent';
              const isTransparent = bgFill === 'transparent' || bgFill === 'clear';
              const bgCls = isTransparent
                ? 'bg-transparent print:bg-transparent'
                : bgFill === 'slate'
                ? 'bg-slate-50'
                : 'bg-white';
              const frame = lineItemImageFrame || 'card';
              const borderCls = isTransparent
                ? 'border-transparent shadow-none'
                : frame === 'minimal'
                ? 'rounded-xs'
                : frame === 'rounded'
                ? 'rounded-lg border border-slate-200/80 p-0.5'
                : frame === 'shadow'
                ? 'rounded-md border border-slate-200 p-0.5 shadow-2xs'
                : 'rounded border border-slate-200 p-0.5';
              return `${bgCls} ${borderCls} overflow-hidden flex items-center justify-center`;
            };

            const renderItemVisualBlock = (
              it: QuotationLineItem,
              itemNumber: number,
              mode: 'column' | 'inline_left' | 'inline_right' | 'below_specs'
            ) => {
              const hasPrimary = Boolean(it.image_url);
              const hasSecondary = Boolean(it.secondary_image_url);
              if (!hasPrimary && !hasSecondary) return null;

              const { widthPx, heightPx } = resolveItemImageDimensions(it, mode);
              const frameCls = getFrameClasses(it);
              const fitMode = it.image_adjustments?.objectFit || lineItemImageObjectFit || 'contain';
              const fitCls = fitMode === 'cover' ? 'object-cover' : 'object-contain';
              const rot = it.image_adjustments?.rotation || 0;
              const scl = it.image_adjustments?.scale || 1;
              const transformStyle =
                rot !== 0 || scl !== 1
                  ? { transform: `rotate(${rot}deg) scale(${scl})` }
                  : undefined;

              const isBelowBanner = mode === 'below_specs';

              const bgFill =
                (it as any).image_bg_mode ||
                it.image_adjustments?.bgFill ||
                lineItemImageBgFill ||
                'transparent';
              const isTransparent = bgFill === 'transparent' || bgFill === 'clear';
              const transparentImgStyle: React.CSSProperties = isTransparent
                ? {
                    mixBlendMode: 'multiply',
                    WebkitPrintColorAdjust: 'exact',
                    printColorAdjust: 'exact'
                  }
                : {};
              const primaryImgStyle: React.CSSProperties = {
                ...transformStyle,
                ...transparentImgStyle
              };
              const secondaryImgStyle: React.CSSProperties = {
                ...transparentImgStyle
              };
              const blendCls = isTransparent ? 'mix-blend-multiply print:bg-transparent' : '';

              return (
                <div
                  className={`${
                    mode === 'inline_right'
                      ? 'float-right ml-3 mb-1.5 shrink-0'
                      : mode === 'inline_left'
                      ? 'shrink-0 mt-0.5'
                      : mode === 'below_specs'
                      ? 'mt-2 pt-1.5 border-t border-slate-100 w-full'
                      : 'mx-auto'
                  } flex flex-col ${mode === 'column' ? 'items-center' : 'items-start'} gap-1`}
                >
                  <div
                    className={`flex flex-wrap ${
                      mode === 'column' ? 'justify-center' : 'justify-start'
                    } items-start gap-2`}
                  >
                    {hasPrimary && (
                      <div className="flex flex-col items-center max-w-full">
                        <div
                          className={frameCls}
                          style={{
                            width: isBelowBanner && widthPx >= 110 ? `${widthPx}px` : `${widthPx}px`,
                            height: heightPx ? `${heightPx}px` : undefined,
                            maxHeight: !heightPx ? `${Math.round(widthPx * 1.15)}px` : undefined
                          }}
                        >
                          <img
                            src={it.image_url}
                            alt={it.item_name || `Item ${itemNumber}`}
                            className={`w-full h-full ${fitCls} ${blendCls}`}
                            style={primaryImgStyle}
                          />
                        </div>
                        {it.image_caption && (
                          <span
                            className="text-[8px] leading-tight text-slate-500 italic mt-0.5 text-center break-words"
                            style={{ maxWidth: `${Math.max(widthPx, 80)}px` }}
                          >
                            {it.image_caption}
                          </span>
                        )}
                      </div>
                    )}
                    {hasSecondary && (
                      <div className="flex flex-col items-center max-w-full">
                        <div
                          className={frameCls}
                          style={{
                            width: `${widthPx}px`,
                            height: heightPx ? `${heightPx}px` : undefined,
                            maxHeight: !heightPx ? `${Math.round(widthPx * 1.15)}px` : undefined
                          }}
                        >
                          <img
                            src={it.secondary_image_url}
                            alt={`${it.item_name || `Item ${itemNumber}`} Diagram`}
                            className={`w-full h-full ${fitCls} ${blendCls}`}
                            style={secondaryImgStyle}
                          />
                        </div>
                        {(it.secondary_image_caption || (!it.image_caption && isBelowBanner)) && (
                          <span
                            className="text-[8px] leading-tight text-slate-500 italic mt-0.5 text-center break-words"
                            style={{ maxWidth: `${Math.max(widthPx, 80)}px` }}
                          >
                            {it.secondary_image_caption || 'Technical Diagram'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            };

            // Collect items for Bottom Photo Schedule if enabled (either table-wide or on final chunk)
            const photoScheduleItems = isFinalChunkForGroup
              ? rawLineItems
                  .filter((rawIt) => {
                    if (rawIt.isCompositeContinuation) return false;
                    if (shouldSplitByOptionTables) {
                      const opt = String(rawIt.option || rawIt.option_group || '').trim();
                      const key = isNamedOptionGroup(opt) ? opt.toLowerCase() : 'baseline';
                      if (key !== normGroupKey) return false;
                    }
                    const effMode = resolveItemEffectiveLayout(rawIt);
                    return (
                      effMode === 'photo_schedule' &&
                      Boolean(rawIt.image_url || rawIt.secondary_image_url)
                    );
                  })
              : [];

            return (
              <div
                key={group.optionKey || groupIdx}
                className={`${
                  isMinimal
                    ? 'border-b border-slate-200/80 rounded-none'
                    : `${resolvedTableRadiusClass} border border-slate-200`
                } overflow-hidden w-full break-inside-avoid-page`}
                style={{ width: '100%', maxWidth: '100%' }}
              >
                {group.optionBannerTitle && (
                  <div
                    className={`px-3 py-1.5 border-b flex items-center justify-between gap-2 ${tableHeadingSize} font-extrabold uppercase tracking-wider`}
                    style={{
                      backgroundColor: themePalette.tintStrongBg,
                      borderColor: themePalette.primaryHex,
                      color: themePalette.textAccent
                    }}
                  >
                    <span>{group.optionBannerTitle}</span>
                    {group.items[0]?.hs_code && (
                      <span className="font-mono text-[9px] px-2 py-0.5 rounded bg-white/90 border border-slate-300 text-slate-800 shrink-0">
                        HSN/SAC Code: {group.items[0].hs_code}
                      </span>
                    )}
                  </div>
                )}
                <table
                  className={`w-full border-collapse table-fixed text-left ${tableFontSize}`}
                  style={{ tableLayout: 'fixed', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                >
                  <colgroup>
                    {isDeliveryNote ? (
                      <>
                        <col style={{ width: '6%' }} />
                        {showImageColumn && isImgColBeforeDesc && <col style={{ width: '11%' }} />}
                        <col
                          style={{
                            width: `${
                              100 -
                              6 -
                              (showImageColumn ? 11 : 0) -
                              11 -
                              12 -
                              11 -
                              (showUom ? 8 : 0)
                            }%`
                          }}
                        />
                        {showImageColumn && !isImgColBeforeDesc && <col style={{ width: '11%' }} />}
                        <col style={{ width: '11%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '11%' }} />
                        {showUom && <col style={{ width: '8%' }} />}
                      </>
                    ) : (
                      <>
                        <col style={{ width: tableColLayout.widths.sl }} />
                        {showImageColumn && isImgColBeforeDesc && (
                          <col style={{ width: tableColLayout.widths.image }} />
                        )}
                        <col style={{ width: tableColLayout.widths.description }} />
                        {showImageColumn && !isImgColBeforeDesc && (
                          <col style={{ width: tableColLayout.widths.image }} />
                        )}
                        <col style={{ width: tableColLayout.widths.qty }} />
                        {showUom && <col style={{ width: tableColLayout.widths.uom }} />}
                        {showUnitPrice && <col style={{ width: tableColLayout.widths.unitPrice }} />}
                        {showLineTotal && <col style={{ width: tableColLayout.widths.lineTotal }} />}
                      </>
                    )}
                  </colgroup>
                  <thead style={{ display: 'table-header-group' }}>
                    {(() => {
                      const isSolidHdr = resolvedTableHeaderStyle === 'solid';
                      const isUnderlineHdr = resolvedTableHeaderStyle === 'underline';
                      const isMinimalHdr = resolvedTableHeaderStyle === 'minimal';
                      const thTextColor = isSolidHdr ? '#ffffff' : themePalette.textAccent;
                      const thBorderClass = isSolidHdr
                        ? 'border-r border-white/20 last:border-r-0'
                        : isMinimalHdr
                        ? 'border-r-0'
                        : 'border-r border-slate-200/80 last:border-r-0';
                      const trStyle: React.CSSProperties = isSolidHdr
                        ? {
                            backgroundColor: themePalette.primaryHex,
                            borderBottom: `2px solid ${themePalette.darkHex || themePalette.primaryHex}`,
                            color: '#ffffff',
                            breakInside: 'avoid',
                            pageBreakInside: 'avoid'
                          }
                        : isUnderlineHdr
                        ? {
                            backgroundColor: '#ffffff',
                            borderBottom: `2px solid ${themePalette.primaryHex}`,
                            color: themePalette.textAccent,
                            breakInside: 'avoid',
                            pageBreakInside: 'avoid'
                          }
                        : isMinimalHdr
                        ? {
                            backgroundColor: 'transparent',
                            borderBottom: '1px solid #cbd5e1',
                            color: themePalette.textAccent,
                            breakInside: 'avoid',
                            pageBreakInside: 'avoid'
                          }
                        : {
                            backgroundColor: themePalette.tintStrongBg,
                            borderBottom: `2px solid ${themePalette.primaryHex}`,
                            color: themePalette.textAccent,
                            breakInside: 'avoid',
                            pageBreakInside: 'avoid'
                          };

                      return (
                        <tr className="font-semibold border-b" style={trStyle}>
                          <th
                            className={`${thPad} px-1.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center whitespace-nowrap`}
                            style={{ color: thTextColor }}
                          >
                            #
                          </th>
                          {showImageColumn && isImgColBeforeDesc && (
                            <th
                              className={`${thPad} px-1.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center whitespace-nowrap`}
                              style={{ color: thTextColor }}
                            >
                              Image
                            </th>
                          )}
                          <th
                            className={`${thPad} px-2.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-left`}
                            style={{ color: thTextColor }}
                          >
                            Description &amp; Technical Specifications
                          </th>
                          {showImageColumn && !isImgColBeforeDesc && (
                            <th
                              className={`${thPad} px-1.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center whitespace-nowrap`}
                              style={{ color: thTextColor }}
                            >
                              Image
                            </th>
                          )}
                          {isDeliveryNote ? (
                            <>
                              <th
                                className={`${thPad} px-1 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center font-mono whitespace-nowrap`}
                                style={{ color: thTextColor }}
                              >
                                Ordered
                              </th>
                              <th
                                className={`${thPad} px-1 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center font-mono whitespace-nowrap`}
                                style={{ color: thTextColor }}
                              >
                                Delivered
                              </th>
                              <th
                                className={`${thPad} px-1 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center font-mono whitespace-nowrap`}
                                style={{ color: thTextColor }}
                              >
                                Balance
                              </th>
                              {showUom && (
                                <th
                                  className={`${thPad} px-1.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider text-center whitespace-nowrap`}
                                  style={{ color: thTextColor }}
                                >
                                  UOM
                                </th>
                              )}
                            </>
                          ) : (
                            <>
                              <th
                                className={`${thPad} px-1.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center font-mono whitespace-nowrap`}
                                style={{ color: thTextColor }}
                              >
                                Qty
                              </th>
                              {showUom && (
                                <th
                                  className={`${thPad} px-1.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-center whitespace-nowrap`}
                                  style={{ color: thTextColor }}
                                >
                                  UOM
                                </th>
                              )}
                              {showUnitPrice && (
                                <th
                                  className={`${thPad} pl-2 pr-3.5 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider ${thBorderClass} text-right whitespace-nowrap`}
                                  style={{ paddingRight: !showLineTotal ? '16px' : undefined, color: thTextColor }}
                                >
                                  Unit Price
                                </th>
                              )}
                              {showLineTotal && (
                                <th
                                  className={`${thPad} pl-3 pr-4 py-2 ${tableHeadingSize} font-bold uppercase tracking-wider text-right whitespace-nowrap`}
                                  style={{ paddingRight: '16px', color: thTextColor }}
                                >
                                  Total ({currency})
                                </th>
                              )}
                            </>
                          )}
                        </tr>
                      );
                    })()}
                  </thead>
                  <tbody className="divide-y divide-slate-200/80" style={{ display: 'table-row-group' }}>
                    {group.items.length > 0 ? (
                      group.items.map((item, idx) => {
                        const itemNumber = shouldSplitByOptionTables
                          ? item.globalOptionItemNumber || idx + 1
                          : item.parentItemNumber || startIndex + idx + 1;
                        const rowSpacerMm =
                          !item.hasMoreSubComponentsAfter &&
                          item.row_spacer_after_mm &&
                          item.row_spacer_after_mm > 0
                            ? item.row_spacer_after_mm
                            : 0;
                        const hasCompositeSubRows =
                          Array.isArray(item.sub_components) && item.sub_components.length > 0;
                        const { isItemizedSet } = resolveIsItemizedCompositeSet(item);
                        const isSetContinuation = Boolean(item.isCompositeContinuation);
                        const itemEffLayout = resolveItemEffectiveLayout(item);
                        const hasAnyItemImage = Boolean(item.image_url || item.secondary_image_url);
                        const absoluteItemIdx = resolveCanonicalLineItemIndex(item, startIndex + idx);
                        const isRowFocused = typeof focusedItemIndex === 'number' && focusedItemIndex === absoluteItemIdx;

                        const renderDedicatedImageCell = () => (
                          <td className={`${tdPad} px-1.5 text-center align-top`}>
                            {itemEffLayout === 'column' && hasAnyItemImage ? (
                              renderItemVisualBlock(item, itemNumber, 'column')
                            ) : (
                              <span className="text-[9px] font-mono text-slate-300 print:hidden select-none">
                                —
                              </span>
                            )}
                          </td>
                        );

                        const previousNonContinuationItem: QuotationLineItem | null = (() => {
                          if (!multiPartSectionsSummary.isMultiPart || isSetContinuation) return null;
                          for (let pIdx = idx - 1; pIdx >= 0; pIdx--) {
                            const cand = group.items[pIdx];
                            if (cand && !cand.isCompositeContinuation) return cand;
                          }
                          if (absoluteItemIdx > 0) {
                            for (let rIdx = absoluteItemIdx - 1; rIdx >= 0; rIdx--) {
                              const cand = rawLineItems[rIdx];
                              if (!cand || cand.isCompositeContinuation) continue;
                              if (shouldSplitByOptionTables) {
                                const opt = String(cand.option || cand.option_group || '').trim();
                                const key = isNamedOptionGroup(opt) ? opt.toLowerCase() : 'baseline';
                                if (key !== normGroupKey) continue;
                              }
                              return cand;
                            }
                          }
                          return null;
                        })();
                        const sectionHeaderInfo = resolveSectionHeaderForItem(
                          item,
                          previousNonContinuationItem,
                          multiPartSectionsSummary
                        );

                        return (
                          <React.Fragment key={`${item.id || itemNumber}_${item.subComponentStartIndex || 0}`}>
                            {sectionHeaderInfo && (
                              <tr
                                className="break-inside-avoid break-after-avoid border-y border-slate-200/90"
                                style={{
                                  backgroundColor: themePalette.tintBg,
                                  borderTopColor: themePalette.primaryHex,
                                  breakInside: 'avoid',
                                  pageBreakInside: 'avoid',
                                  breakAfter: 'avoid',
                                  pageBreakAfter: 'avoid'
                                }}
                              >
                                <td
                                  colSpan={tableColLayout.activeColumnCount}
                                  className="px-3 py-1.5 font-extrabold uppercase tracking-wider text-left"
                                  style={{ color: themePalette.textAccent }}
                                >
                                  <span className={`${tableHeadingSize} inline-flex items-center gap-2`}>
                                    <span>
                                      {sectionHeaderInfo.partNumber > 0
                                        ? `PART ${sectionHeaderInfo.partNumber}: ${sectionHeaderInfo.label}`
                                        : sectionHeaderInfo.label}
                                    </span>
                                  </span>
                                </td>
                              </tr>
                            )}
                            {isSetContinuation ? (
                              <tr
                                className="bg-slate-100/90 font-semibold break-inside-avoid"
                                style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                              >
                                <td className={`${tdPad} px-1.5 text-center font-mono text-slate-600 font-bold align-top ${typoScale.sub} whitespace-nowrap`}>
                                  {itemNumber} (Cont.)
                                </td>
                                {showImageColumn && isImgColBeforeDesc && <td className={`${tdPad} px-1.5`} />}
                                <td className={`${tdPad} px-2.5 align-top break-words`}>
                                  <div className={`font-bold text-slate-800 flex flex-wrap items-center gap-1.5 leading-snug ${tableFontSize}`}>
                                    <span>{item.item_name || 'Composite Package'} (Continued)</span>
                                    <span className={`px-1.5 py-0.5 ${typoScale.micro} font-mono uppercase tracking-wider bg-white text-slate-600 border border-slate-200 rounded shrink-0`}>
                                      Set #{itemNumber} Continuation
                                    </span>
                                  </div>
                                </td>
                                {showImageColumn && !isImgColBeforeDesc && <td className={`${tdPad} px-1.5`} />}
                                {isDeliveryNote ? (
                                  <>
                                    <td className={`${tdPad} px-1 text-center font-mono text-slate-400 align-top ${tableFontSize}`}>—</td>
                                    <td className={`${tdPad} px-1 text-center font-mono text-slate-400 align-top ${tableFontSize}`}>—</td>
                                    <td className={`${tdPad} px-1 text-center font-mono text-slate-400 align-top ${tableFontSize}`}>—</td>
                                    {showUom && (
                                      <td className={`${tdPad} px-1 text-center font-mono text-slate-500 uppercase align-top ${tableFontSize}`}>
                                        SET
                                      </td>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    <td className={`${tdPad} px-1 text-center font-mono text-slate-400 align-top ${tableFontSize}`}>
                                      —
                                    </td>
                                    {showUom && (
                                      <td className={`${tdPad} px-1 text-center font-mono text-slate-500 uppercase align-top ${tableFontSize}`}>
                                        SET
                                      </td>
                                    )}
                                    {showUnitPrice && (
                                      <td
                                        className={`${tdPad} pl-2 pr-3.5 text-right font-mono text-slate-400 align-top ${typoScale.micro} italic whitespace-nowrap`}
                                        style={{ paddingRight: !showLineTotal ? '16px' : undefined }}
                                      >
                                        —
                                      </td>
                                    )}
                                    {showLineTotal && (
                                      <td
                                        className={`${tdPad} pl-3 pr-4 text-right font-mono text-slate-400 align-top ${typoScale.micro} italic whitespace-nowrap`}
                                        style={{ paddingRight: '16px' }}
                                      >
                                        Included above
                                      </td>
                                    )}
                                  </>
                                )}
                              </tr>
                            ) : (
                              <tr
                                className={`break-inside-avoid transition-colors ${
                                  isInteractive ? 'cursor-pointer' : ''
                                } ${
                                  isRowFocused
                                    ? 'ring-2 ring-blue-500 ring-inset bg-blue-50/60 shadow-xs'
                                    : item.row_highlight
                                    ? 'bg-amber-50/80 hover:bg-amber-100/70'
                                    : hasCompositeSubRows
                                    ? 'bg-slate-50/90 font-semibold hover:bg-slate-100/80'
                                    : isOptionalQuotationLineItem(item)
                                    ? 'bg-amber-50/50 hover:bg-amber-100/70'
                                    : 'hover:bg-blue-50/20'
                                } ${item.row_bold ? 'font-bold' : ''}`}
                                style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                                onClick={isInteractive ? (e) => {
                                  e.stopPropagation();
                                  if (onSelectSection) {
                                    onSelectSection('items_table', `item:${absoluteItemIdx}`);
                                  } else if (onSelectBlock) {
                                    onSelectBlock('items_table' as any);
                                  }
                                } : undefined}
                                title={isInteractive ? `Click to inspect Item #${itemNumber} in the Right Sidebar` : undefined}
                              >
                                <td className={`${tdPad} px-1.5 text-center font-mono text-slate-600 font-bold align-top ${tableFontSize} whitespace-nowrap`}>
                                  {itemNumber}
                                </td>
                                {showImageColumn && isImgColBeforeDesc && renderDedicatedImageCell()}
                                <td className={`${tdPad} px-2.5 align-top break-words`}>
                                  <div
                                    className={
                                      itemEffLayout === 'inline_left' && hasAnyItemImage
                                        ? 'flex items-start gap-2.5'
                                        : 'block clearfix'
                                    }
                                  >
                                    {itemEffLayout === 'inline_left' &&
                                      hasAnyItemImage &&
                                      renderItemVisualBlock(item, itemNumber, 'inline_left')}
                                    {itemEffLayout === 'inline_right' &&
                                      hasAnyItemImage &&
                                      renderItemVisualBlock(item, itemNumber, 'inline_right')}
                                    <div className="min-w-0 flex-1">
                                      <div className={`font-bold text-slate-900 flex flex-wrap items-center gap-1.5 leading-snug ${tableFontSize} break-words`}>
                                        <EditableCanvasText
                                          value={item.item_name || ''}
                                          renderedDisplay={renderResolvedQuotationText(
                                            item.item_name || 'Standard Line Item',
                                            tokenContext
                                          )}
                                          fieldKey={buildInlineLineItemFieldKey(absoluteItemIdx, 'item_name')}
                                          canEdit={canEditCanvasInline}
                                          onCommit={onInlineFieldEdit}
                                          rawFieldValues={inlineRawFieldValues}
                                          placeholder="Item name / heading..."
                                        />
                                        {item.hs_code && !group.optionBannerTitle && (
                                          <span className={`px-1.5 py-0.5 ${typoScale.micro} font-mono bg-slate-100 text-slate-700 border border-slate-200 rounded shrink-0`}>
                                            HSN/SAC: {item.hs_code}
                                          </span>
                                        )}
                                        {(() => {
                                          const { optionGroupBadge, optionalBadge } =
                                            resolveLineItemOptionBadges(
                                              item,
                                              shouldSuppressRowOptionGroupBadge(
                                                shouldSplitByOptionTables,
                                                group.optionBannerTitle
                                              )
                                            );
                                          return (
                                            <>
                                              {optionGroupBadge && (
                                                <span className={`px-1.5 py-0.5 ${typoScale.micro} uppercase font-bold tracking-wider bg-blue-100 text-blue-900 rounded shrink-0`}>
                                                  {optionGroupBadge}
                                                </span>
                                              )}
                                              {optionalBadge && (
                                                <span className={`px-1.5 py-0.5 ${typoScale.micro} uppercase font-bold tracking-wider bg-amber-200 text-amber-900 rounded shrink-0`}>
                                                  {optionalBadge}
                                                </span>
                                              )}
                                            </>
                                          );
                                        })()}
                                      </div>
                                      {(() => {
                                        const { cleanDescription, extractedSpecsAttrs } =
                                          extractLineItemAttributesAndCleanDescription(item);
                                        const formattedDescDisplay = cleanDescription ? (
                                          <>
                                            {cleanDescription.split('\n').map((descLine, dIdx) => {
                                              const trimmedLine = descLine.trim();
                                              if (!trimmedLine) {
                                                return <div key={dIdx} className="h-1" />;
                                              }
                                              if (isTechnicalSectionHeaderLine(trimmedLine)) {
                                                return (
                                                  <span
                                                    key={dIdx}
                                                    className="font-bold text-slate-900 mt-1.5 first:mt-0 block tracking-tight"
                                                  >
                                                    {renderResolvedQuotationText(trimmedLine, tokenContext)}
                                                  </span>
                                                );
                                              }
                                              return (
                                                <span key={dIdx} className="block">
                                                  {renderResolvedQuotationText(descLine, tokenContext)}
                                                </span>
                                              );
                                            })}
                                          </>
                                        ) : undefined;

                                        return (
                                          <>
                                            {(cleanDescription || canEditCanvasInline) && (
                                              <div className={`${tableFontSize} text-slate-600 mt-1 leading-snug break-words ${item.row_bold ? 'font-semibold text-slate-800' : 'font-normal'} ${!cleanDescription ? 'print:hidden' : ''}`}>
                                                <EditableCanvasText
                                                  value={item.description || ''}
                                                  renderedDisplay={formattedDescDisplay}
                                                  fieldKey={buildInlineLineItemFieldKey(absoluteItemIdx, 'description')}
                                                  canEdit={canEditCanvasInline}
                                                  onCommit={onInlineFieldEdit}
                                                  rawFieldValues={inlineRawFieldValues}
                                                  multiline
                                                  placeholder="+ Add description / scope note..."
                                                  className="block"
                                                />
                                              </div>
                                            )}
                                            {item.row_note && item.row_note.trim() && (
                                              <div className={`${tableSubSize} italic text-slate-700 mt-1 pl-2 border-l-2 border-amber-400/80 leading-snug break-words whitespace-pre-line font-normal`}>
                                                Note: {renderResolvedQuotationText(item.row_note, tokenContext)}
                                              </div>
                                            )}
                                            {/* Technical Specifications & Attributes Block */}
                                            {(() => {
                                              if (!showItemAttributes) return null;
                                              const canonicalAttrKey = (rawKey: string): string => {
                                                const norm = rawKey
                                                  .toLowerCase()
                                                  .replace(/[^a-z0-9]+/g, ' ')
                                                  .trim()
                                                  .replace(/\bcolours\b/g, 'color')
                                                  .replace(/\bcolour\b/g, 'color')
                                                  .replace(/\bdimensions\b/g, 'dimension');
                                                if (
                                                  norm === 'brand' ||
                                                  norm === 'make' ||
                                                  norm === 'brand make' ||
                                                  norm === 'make brand' ||
                                                  norm === 'manufacturer' ||
                                                  norm === 'brand manufacturer'
                                                ) {
                                                  return 'brand';
                                                }
                                                if (
                                                  norm === 'model' ||
                                                  norm === 'model no' ||
                                                  norm === 'part no' ||
                                                  norm === 'part' ||
                                                  norm === 'model part' ||
                                                  norm === 'model part no'
                                                ) {
                                                  return 'model';
                                                }
                                                if (
                                                  norm === 'origin' ||
                                                  norm === 'country' ||
                                                  norm === 'country of origin' ||
                                                  norm === 'origin country'
                                                ) {
                                                  return 'origin';
                                                }
                                                if (
                                                  norm === 'delivery' ||
                                                  norm === 'availability' ||
                                                  norm === 'delivery availability' ||
                                                  norm === 'lead time' ||
                                                  norm === 'lead time delivery' ||
                                                  norm === 'delivery lead time' ||
                                                  norm === 'delivery time' ||
                                                  norm === 'delivery period'
                                                ) {
                                                  return 'delivery';
                                                }
                                                return norm;
                                              };

                                              const allAttrs: Array<{ key: string; value: string }> = [];

                                              if (showBrand && item.brand_make && item.brand_make.trim() && item.brand_make !== '—') {
                                                allAttrs.push({ key: 'Brand', value: item.brand_make.trim() });
                                              }
                                              if (showModel && item.model_part_no && item.model_part_no.trim() && item.model_part_no !== '—') {
                                                allAttrs.push({ key: 'Model', value: item.model_part_no.trim() });
                                              }
                                              if (showOrigin && item.country_of_origin && item.country_of_origin.trim() && item.country_of_origin !== '—') {
                                                allAttrs.push({ key: 'Origin', value: item.country_of_origin.trim() });
                                              }
                                              const effAvail =
                                                item.availability ||
                                                (item as any).lead_time_note ||
                                                (item as any).delivery_time;
                                              if (showAvailability && effAvail && String(effAvail).trim()) {
                                                allAttrs.push({ key: 'Delivery', value: String(effAvail).trim() });
                                              }

                                              const rawAttrs: Array<{ key: string; value: string }> = [];
                                              const itemAny = item as any;
                                              const isLegacySampleAttr = (_k: string, _v: string) => false;

                                              if (Array.isArray(item.attributes)) {
                                                item.attributes.forEach((attr) => {
                                                  if (attr && (attr.key || (attr as any).name) && attr.value) {
                                                    const k = String(attr.key || (attr as any).name).trim();
                                                    const v = String(attr.value).trim();
                                                    if (!isLegacySampleAttr(k, v)) {
                                                      rawAttrs.push({ key: k, value: v });
                                                    }
                                                  }
                                                });
                                              } else if (itemAny.attributes && typeof itemAny.attributes === 'object') {
                                                Object.entries(itemAny.attributes).forEach(([k, v]) => {
                                                  if (v !== undefined && v !== null && String(v).trim() !== '') {
                                                    const kTrim = k.trim();
                                                    const vTrim = String(v).trim();
                                                    if (!isLegacySampleAttr(kTrim, vTrim)) {
                                                      rawAttrs.push({ key: kTrim, value: vTrim });
                                                    }
                                                  }
                                                });
                                              }

                                              if (Array.isArray(itemAny.specs)) {
                                                itemAny.specs.forEach((s: any) => {
                                                  if (s && s.key && s.value) {
                                                    rawAttrs.push({ key: String(s.key).trim(), value: String(s.value).trim() });
                                                  }
                                                });
                                              }

                                              if (Array.isArray(itemAny.specifications)) {
                                                itemAny.specifications.forEach((s: any) => {
                                                  if (s && s.key && s.value) {
                                                    rawAttrs.push({ key: String(s.key).trim(), value: String(s.value).trim() });
                                                  }
                                                });
                                              }

                                              extractedSpecsAttrs.forEach((ea) => {
                                                if (ea && ea.key && ea.value) {
                                                  rawAttrs.push({ key: String(ea.key).trim(), value: String(ea.value).trim() });
                                                }
                                              });

                                              rawAttrs.forEach((attr) => {
                                                const cKey = canonicalAttrKey(attr.key);
                                                const vNorm = attr.value.toLowerCase().trim();
                                                if (cKey === 'brand' && !showBrand) return;
                                                if (cKey === 'model' && !showModel) return;
                                                if (cKey === 'origin' && !showOrigin) return;
                                                if (cKey === 'delivery' && !showAvailability) return;
                                                const alreadyExists = allAttrs.some(
                                                  (a) =>
                                                    canonicalAttrKey(a.key) === cKey ||
                                                    (canonicalAttrKey(a.key) === cKey && a.value.toLowerCase().trim() === vNorm)
                                                );
                                                if (!alreadyExists) {
                                                  allAttrs.push(attr);
                                                }
                                              });

                                              const itemVisibleKeys = Array.isArray(item.visible_attributes)
                                                ? item.visible_attributes.map((k) => canonicalAttrKey(k))
                                                : undefined;
                                              const itemHiddenKeys = Array.isArray(item.hidden_attributes)
                                                ? item.hidden_attributes.map((k) => canonicalAttrKey(k))
                                                : undefined;

                                              const visibleAttrs = allAttrs.filter((attr) => {
                                                const kLower = attr.key.toLowerCase();
                                                const cKey = canonicalAttrKey(attr.key);
                                                if (
                                                  hiddenAttributeKeys.some(
                                                    (k) => k.toLowerCase() === kLower || canonicalAttrKey(k) === cKey
                                                  )
                                                ) {
                                                  return false;
                                                }
                                                if (itemVisibleKeys !== undefined) {
                                                  return itemVisibleKeys.includes(cKey) || item.visible_attributes!.some((k) => k.toLowerCase() === kLower);
                                                }
                                                if (itemHiddenKeys !== undefined) {
                                                  return !itemHiddenKeys.includes(cKey) && !item.hidden_attributes!.some((k) => k.toLowerCase() === kLower);
                                                }
                                                return true;
                                              });

                                              if (visibleAttrs.length === 0) return null;

                                              const effectiveOrderRaw =
                                                Array.isArray(item.attribute_order) && item.attribute_order.length > 0
                                                  ? item.attribute_order
                                                  : Array.isArray(visibleColumns.attributeLayoutOrder)
                                                  ? visibleColumns.attributeLayoutOrder
                                                  : [];
                                              const effectiveOrderCanonical = effectiveOrderRaw.map((k) => canonicalAttrKey(k));

                                              const itemAttrs = [...visibleAttrs].sort((a, b) => {
                                                const idxA = effectiveOrderCanonical.indexOf(canonicalAttrKey(a.key));
                                                const idxB = effectiveOrderCanonical.indexOf(canonicalAttrKey(b.key));
                                                if (idxA === -1 && idxB === -1) return 0;
                                                if (idxA === -1) return 1;
                                                if (idxB === -1) return -1;
                                                return idxA - idxB;
                                              });

                                              const breakSet = new Set<string>(
                                                (
                                                  Array.isArray(item.attribute_line_breaks_after)
                                                    ? item.attribute_line_breaks_after
                                                    : visibleColumns.attributeLineBreaksAfter || []
                                                ).map((k) => canonicalAttrKey(k))
                                              );

                                              const fullWidthSet = new Set<string>(
                                                (
                                                  Array.isArray(item.attribute_full_width_keys)
                                                    ? item.attribute_full_width_keys
                                                    : visibleColumns.attributeFullWidthKeys || []
                                                ).map((k) => canonicalAttrKey(k))
                                              );

                                              const enrichedAttrs = itemAttrs.map((a) => {
                                                const cKey = canonicalAttrKey(a.key);
                                                return {
                                                  key: a.key,
                                                  value: a.value,
                                                  canonicalKey: cKey,
                                                  hasBreakAfter: breakSet.has(cKey),
                                                  isFullWidth: fullWidthSet.has(cKey)
                                                };
                                              });

                                              const buildAttributeRows = (
                                                attrs: typeof enrichedAttrs,
                                                maxCols: number
                                              ): Array<typeof enrichedAttrs> => {
                                                const rows: Array<typeof enrichedAttrs> = [];
                                                let currentRow: typeof enrichedAttrs = [];
                                                attrs.forEach((attr) => {
                                                  if (attr.isFullWidth) {
                                                    if (currentRow.length > 0) {
                                                      rows.push(currentRow);
                                                      currentRow = [];
                                                    }
                                                    rows.push([attr]);
                                                    return;
                                                  }
                                                  currentRow.push(attr);
                                                  if (attr.hasBreakAfter || currentRow.length >= maxCols) {
                                                    rows.push(currentRow);
                                                    currentRow = [];
                                                  }
                                                });
                                                if (currentRow.length > 0) {
                                                  rows.push(currentRow);
                                                }
                                                return rows;
                                              };

                                              const balanceOrphan = visibleColumns.balanceOrphanAttributeRow ?? true;

                                              if (attributeDisplayFormat === 'grid_2col_balanced') {
                                                const rows2 = buildAttributeRows(enrichedAttrs, 2);
                                                return (
                                                  <div className="mt-1.5 flex flex-col gap-1 w-full font-normal">
                                                    {rows2.map((row, rIdx) => {
                                                      if (row.length === 1) {
                                                        const single = row[0];
                                                        const spanFull = single.isFullWidth || balanceOrphan;
                                                        return spanFull ? (
                                                          <div key={rIdx} className="w-full min-w-0">
                                                            <div className={`flex items-baseline gap-x-1.5 min-w-0 overflow-hidden px-2 py-0.5 rounded border border-slate-200 bg-slate-50/90 ${tableSubSize} leading-snug w-full`}>
                                                              <span className="font-semibold text-slate-500 whitespace-nowrap shrink-0">{single.key}:</span>
                                                              <span className="font-bold text-slate-800 min-w-0 break-words">{String(single.value)}</span>
                                                            </div>
                                                          </div>
                                                        ) : (
                                                          <div key={rIdx} className="grid grid-cols-2 gap-1.5 w-full">
                                                            <div className={`flex items-baseline gap-x-1.5 min-w-0 overflow-hidden px-2 py-0.5 rounded border border-slate-200 bg-slate-50/90 ${tableSubSize} leading-snug w-full`}>
                                                              <span className="font-semibold text-slate-500 whitespace-nowrap shrink-0">{single.key}:</span>
                                                              <span className="font-bold text-slate-800 min-w-0 break-words">{String(single.value)}</span>
                                                            </div>
                                                          </div>
                                                        );
                                                      }
                                                      return (
                                                        <div key={rIdx} className="grid grid-cols-2 gap-1.5 w-full">
                                                          {row.map((cell, cIdx) => (
                                                            <div
                                                              key={cIdx}
                                                              className={`flex items-baseline gap-x-1.5 min-w-0 overflow-hidden px-2 py-0.5 rounded border border-slate-200 bg-slate-50/90 ${tableSubSize} leading-snug w-full`}
                                                            >
                                                              <span className="font-semibold text-slate-500 whitespace-nowrap shrink-0">{cell.key}:</span>
                                                              <span className="font-bold text-slate-800 min-w-0 break-words">{String(cell.value)}</span>
                                                            </div>
                                                          ))}
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                );
                                              }

                                              if (attributeDisplayFormat === 'table_2col') {
                                                const rows2 = buildAttributeRows(enrichedAttrs, 2);
                                                return (
                                                  <div className={`mt-1.5 w-full border border-slate-200 rounded overflow-hidden divide-y divide-slate-200 ${tableSubSize} bg-white font-normal`}>
                                                    {rows2.map((row, rIdx) => {
                                                      if (row.length === 1) {
                                                        const single = row[0];
                                                        const spanFull = single.isFullWidth || balanceOrphan;
                                                        return spanFull ? (
                                                          <div
                                                            key={rIdx}
                                                            className="flex items-baseline justify-between gap-2 px-2 py-1 w-full bg-white"
                                                          >
                                                            <span className="font-semibold text-slate-500 bg-slate-50/70 px-1 rounded whitespace-nowrap shrink-0">
                                                              {single.key}:
                                                            </span>
                                                            <span className="font-bold text-slate-800 text-right break-words">
                                                              {String(single.value)}
                                                            </span>
                                                          </div>
                                                        ) : (
                                                          <div key={rIdx} className="grid grid-cols-2 divide-x divide-slate-200 w-full">
                                                            <div className="flex items-baseline justify-between gap-2 px-2 py-1 bg-white">
                                                              <span className="font-semibold text-slate-500 bg-slate-50/70 px-1 rounded whitespace-nowrap shrink-0">
                                                                {single.key}:
                                                              </span>
                                                              <span className="font-bold text-slate-800 text-right break-words">
                                                                {String(single.value)}
                                                              </span>
                                                            </div>
                                                            <div className="bg-slate-50/30" />
                                                          </div>
                                                        );
                                                      }
                                                      return (
                                                        <div key={rIdx} className="grid grid-cols-2 divide-x divide-slate-200 w-full">
                                                          {row.map((cell, cIdx) => (
                                                            <div
                                                              key={cIdx}
                                                              className="flex items-baseline justify-between gap-2 px-2 py-1 bg-white"
                                                            >
                                                              <span className="font-semibold text-slate-500 bg-slate-50/70 px-1 rounded whitespace-nowrap shrink-0">
                                                                {cell.key}:
                                                              </span>
                                                              <span className="font-bold text-slate-800 text-right break-words">
                                                                {String(cell.value)}
                                                              </span>
                                                            </div>
                                                          ))}
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                );
                                              }

                                              if (attributeDisplayFormat === 'grid_3col') {
                                                const rows3 = buildAttributeRows(enrichedAttrs, 3);
                                                return (
                                                  <div className="mt-1.5 flex flex-col gap-1 w-full font-normal">
                                                    {rows3.map((row, rIdx) => {
                                                      const gridColsClass =
                                                        row.length === 1 && (row[0].isFullWidth || balanceOrphan)
                                                          ? 'grid-cols-1'
                                                          : row.length === 2 && balanceOrphan
                                                          ? 'grid-cols-2'
                                                          : 'grid-cols-3';
                                                      return (
                                                        <div key={rIdx} className={`grid ${gridColsClass} gap-1 w-full`}>
                                                          {row.map((cell, cIdx) => (
                                                            <div
                                                              key={cIdx}
                                                              className={`flex items-baseline gap-x-1.5 min-w-0 overflow-hidden px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50/90 ${tableSubSize} leading-snug w-full`}
                                                            >
                                                              <span className="font-semibold text-slate-500 whitespace-nowrap shrink-0">{cell.key}:</span>
                                                              <span className="font-bold text-slate-800 min-w-0 break-words">{String(cell.value)}</span>
                                                            </div>
                                                          ))}
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                );
                                              }

                                              if (attributeDisplayFormat === 'inline_text') {
                                                const inlineLines: Array<typeof enrichedAttrs> = [];
                                                let curLine: typeof enrichedAttrs = [];
                                                enrichedAttrs.forEach((attr) => {
                                                  if (attr.isFullWidth) {
                                                    if (curLine.length > 0) {
                                                      inlineLines.push(curLine);
                                                      curLine = [];
                                                    }
                                                    inlineLines.push([attr]);
                                                    return;
                                                  }
                                                  curLine.push(attr);
                                                  if (attr.hasBreakAfter) {
                                                    inlineLines.push(curLine);
                                                    curLine = [];
                                                  }
                                                });
                                                if (curLine.length > 0) {
                                                  inlineLines.push(curLine);
                                                }
                                                return (
                                                  <div className="mt-1 space-y-0.5 font-normal">
                                                    {inlineLines.map((lineAttrs, lIdx) => (
                                                      <div key={lIdx} className={`${tableSubSize} text-slate-600 leading-relaxed`}>
                                                        {lIdx === 0 && (
                                                          <span className="font-semibold text-slate-500">Specs: </span>
                                                        )}
                                                        {lineAttrs.map((a) => `${a.key}: ${a.value}`).join(' • ')}
                                                      </div>
                                                    ))}
                                                  </div>
                                                );
                                              }

                                              return (
                                                <div className="flex flex-wrap gap-1.5 mt-1.5 print:mt-1 font-normal">
                                                  {enrichedAttrs.map((attr, aIdx) => (
                                                    <React.Fragment key={aIdx}>
                                                      <span
                                                        className={`inline-flex flex-wrap items-baseline gap-x-1 ${
                                                          attr.isFullWidth ? 'w-full justify-between' : ''
                                                        } ${tableSubSize} font-mono bg-slate-50 text-slate-800 px-1.5 py-0.5 rounded border border-slate-200 print:bg-transparent print:border-slate-300 print:text-black leading-tight`}
                                                      >
                                                        <span className="text-slate-700 font-semibold whitespace-nowrap shrink-0">{attr.key}:</span>
                                                        <span className="font-semibold text-slate-900 break-words">{attr.value}</span>
                                                      </span>
                                                      {attr.hasBreakAfter && <div className="basis-full h-0" />}
                                                    </React.Fragment>
                                                  ))}
                                                </div>
                                              );
                                            })()}

                                            {/* Below Description Technical Diagram / Showcase Banner */}
                                            {itemEffLayout === 'below_specs' &&
                                              hasAnyItemImage &&
                                              renderItemVisualBlock(item, itemNumber, 'below_specs')}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  </div>
                                </td>
                                {showImageColumn && !isImgColBeforeDesc && renderDedicatedImageCell()}
                                {isDeliveryNote ? (
                                  (() => {
                                    const ordQty = Number(item.qty_ordered ?? item.quantity ?? 0);
                                    const delQty = Number(item.qty_delivered ?? item.quantity ?? 0);
                                    const balQty =
                                      item.qty_balance !== undefined
                                        ? Number(item.qty_balance)
                                        : Math.max(0, ordQty - delQty);
                                    return (
                                      <>
                                        <td className={`${tdPad} px-1 text-center font-mono text-slate-600 align-top ${tableFontSize} whitespace-nowrap`}>
                                          {isItemizedSet ? '' : ordQty}
                                        </td>
                                        <td className={`${tdPad} px-1 text-center font-mono font-bold text-slate-900 align-top ${tableFontSize} whitespace-nowrap`}>
                                          {isItemizedSet ? '' : delQty}
                                        </td>
                                        <td className={`${tdPad} px-1 text-center font-mono ${balQty > 0 ? 'text-amber-700 font-bold' : 'text-slate-500'} align-top ${tableFontSize} whitespace-nowrap`}>
                                          {isItemizedSet ? '' : balQty}
                                        </td>
                                        {showUom && (
                                          <td className={`${tdPad} px-1 text-center font-mono text-slate-700 align-top ${tableFontSize} break-words`}>
                                            <span className="block px-1 text-center uppercase" title={item.unit || 'pcs'}>
                                              {isItemizedSet ? 'SET' : item.unit || 'pcs'}
                                            </span>
                                          </td>
                                        )}
                                      </>
                                    );
                                  })()
                                ) : (
                                  <>
                                    <td className={`${tdPad} px-1 text-center font-mono font-bold text-slate-800 align-top ${tableFontSize} whitespace-nowrap`}>
                                      {isItemizedSet ? (
                                        ''
                                      ) : (
                                        <EditableCanvasText
                                          value={String(item.quantity ?? 0)}
                                          renderedDisplay={String(item.quantity ?? 0)}
                                          fieldKey={buildInlineLineItemFieldKey(absoluteItemIdx, 'quantity')}
                                          canEdit={canEditCanvasInline}
                                          onCommit={onInlineFieldEdit}
                                          numeric
                                          align="center"
                                        />
                                      )}
                                    </td>
                                    {showUom && (
                                      <td className={`${tdPad} px-1 text-center font-mono text-slate-700 align-top ${tableFontSize} break-words`}>
                                        <span className="block px-1 text-center uppercase" title={item.unit || 'pcs'}>
                                          {isItemizedSet ? (
                                            'SET'
                                          ) : (
                                            <EditableCanvasText
                                              value={item.unit || 'pcs'}
                                              renderedDisplay={item.unit || 'pcs'}
                                              fieldKey={buildInlineLineItemFieldKey(absoluteItemIdx, 'unit')}
                                              canEdit={canEditCanvasInline}
                                              onCommit={onInlineFieldEdit}
                                              align="center"
                                            />
                                          )}
                                        </span>
                                      </td>
                                    )}
                                    {showUnitPrice && (
                                      <td
                                        className={`${tdPad} pl-2 pr-3.5 text-right font-mono text-slate-700 align-top ${tableFontSize} tabular-nums whitespace-nowrap`}
                                        style={{ paddingRight: !showLineTotal ? '16px' : undefined }}
                                      >
                                        {item.hide_row_price ? (
                                          <span className={`${typoScale.micro} text-slate-400 italic`}>—</span>
                                        ) : isItemizedSet ? (
                                          <span className={`${typoScale.micro} text-slate-400 uppercase font-sans font-semibold`}>
                                            Itemized Below
                                          </span>
                                        ) : (
                                          <EditableCanvasText
                                            value={String(Number(item.unit_price || 0))}
                                            renderedDisplay={Number(item.unit_price || 0).toLocaleString('en-US', {
                                              minimumFractionDigits: 2,
                                              maximumFractionDigits: 2
                                            })}
                                            fieldKey={buildInlineLineItemFieldKey(absoluteItemIdx, 'unit_price')}
                                            canEdit={canEditCanvasInline}
                                            onCommit={onInlineFieldEdit}
                                            numeric
                                            align="right"
                                          />
                                        )}
                                      </td>
                                    )}
                                    {showLineTotal && (
                                      <td
                                        className={`${tdPad} pl-3 pr-4 text-right font-mono font-bold text-slate-900 align-top ${tableFontSize} tabular-nums whitespace-nowrap`}
                                        style={{ paddingRight: '16px' }}
                                      >
                                        {item.hide_row_price ? (
                                          <span className={`${typoScale.micro} text-emerald-700 font-sans font-medium`}>
                                            Included
                                          </span>
                                        ) : isItemizedSet ? (
                                          <span className={`${typoScale.micro} text-slate-500 font-mono`}>
                                            ({item.sub_components?.length} items)
                                          </span>
                                        ) : isOptionalQuotationLineItem(item) ? (
                                          <span className={`text-amber-700 ${tableFontSize} italic font-normal`}>
                                            {Number(item.total_price || 0).toLocaleString('en-US', {
                                              minimumFractionDigits: 2,
                                              maximumFractionDigits: 2
                                            })}{' '}
                                            [Opt]
                                          </span>
                                        ) : (
                                          Number(item.total_price || 0).toLocaleString('en-US', {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2
                                          })
                                        )}
                                      </td>
                                    )}
                                  </>
                                )}
                              </tr>
                            )}

                            {/* Render Sub-Components (BOM Rows + Included Accessories) */}
                            {hasCompositeSubRows &&
                              item.sub_components!.map((sub, subIdx) => {
                                const subSn = `${itemNumber}.${(item.subComponentStartIndex || 0) + subIdx + 1}`;
                                const isAcc = Boolean(sub.is_included_accessory);
                                const subSpacerMm =
                                  sub.row_spacer_after_mm && sub.row_spacer_after_mm > 0
                                    ? sub.row_spacer_after_mm
                                    : 0;
                                const showSubImg =
                                  bomSubComponentImageMode !== 'off' &&
                                  sub.show_image !== false &&
                                  Boolean(sub.image_url);
                                const subImgPx =
                                  bomSubComponentImageMode === 'match_parent'
                                    ? Math.min(lineItemImagePx, 56)
                                    : 30;

                                const subBgFill =
                                  (sub as any).image_bg_mode ||
                                  lineItemImageBgFill ||
                                  'transparent';
                                const isSubTransparent =
                                  subBgFill === 'transparent' || subBgFill === 'clear';
                                const subFrameCls = getFrameClasses(sub as any);
                                const subImgStyle: React.CSSProperties = isSubTransparent
                                  ? {
                                      mixBlendMode: 'multiply',
                                      WebkitPrintColorAdjust: 'exact',
                                      printColorAdjust: 'exact'
                                    }
                                  : {};

                                // Resolve sub-component clean description & structured attributes
                                const resolvedSubAttrs: Array<{ key: string; value: string }> = [];
                                const subSeenKeys = new Set<string>();
                                if (Array.isArray(sub.attributes)) {
                                  sub.attributes.forEach((a) => {
                                    const k = String(a?.key || '').trim();
                                    const v = String(a?.value || '').replace(/^[•▪▸\-*]\s*/, '').trim();
                                    if (k && v && !subSeenKeys.has(k.toLowerCase())) {
                                      subSeenKeys.add(k.toLowerCase());
                                      resolvedSubAttrs.push({ key: k, value: v });
                                    }
                                  });
                                }
                                if (sub.specifications && typeof sub.specifications === 'object') {
                                  Object.entries(sub.specifications).forEach(([kRaw, vRaw]) => {
                                    const k = String(kRaw || '').trim();
                                    const v = String(vRaw || '').replace(/^[•▪▸\-*]\s*/, '').trim();
                                    if (k && v && !subSeenKeys.has(k.toLowerCase())) {
                                      subSeenKeys.add(k.toLowerCase());
                                      resolvedSubAttrs.push({ key: k, value: v });
                                    }
                                  });
                                }
                                const subDescLines: string[] = [];
                                if (sub.description && sub.description.trim()) {
                                  sub.description.split(/\r?\n/).forEach((line) => {
                                    const trimmed = line.trim();
                                    if (!trimmed) return;
                                    if (/^specs?\s*:/i.test(trimmed)) {
                                      const body = trimmed.replace(/^specs?\s*:\s*/i, '');
                                      body.split(/\s*[|;•]\s*/).forEach((seg) => {
                                        const kv = seg.match(/^([^:=]+)[:=]\s*(.+)$/);
                                        if (kv) {
                                          const k = kv[1].trim();
                                          const v = kv[2].replace(/^[•▪▸\-*]\s*/, '').trim();
                                          if (k && v && !subSeenKeys.has(k.toLowerCase())) {
                                            subSeenKeys.add(k.toLowerCase());
                                            resolvedSubAttrs.push({ key: k, value: v });
                                          }
                                        }
                                      });
                                      return;
                                    }
                                    subDescLines.push(trimmed);
                                  });
                                }
                                const cleanSubDesc = subDescLines.join('\n').trim();
                                const showSubDesc =
                                  Boolean(cleanSubDesc) &&
                                  cleanSubDesc.toLowerCase() !== String(sub.item_name || '').trim().toLowerCase();
                                const subMetaParts = [
                                  sub.brand_make ? `Brand: ${sub.brand_make}` : '',
                                  sub.model_part_no ? `Model: ${sub.model_part_no}` : '',
                                  sub.country_of_origin ? `Origin: ${sub.country_of_origin}` : ''
                                ].filter(Boolean);
                                const showSubAttrsBlock =
                                  showBomSubComponentAttributes &&
                                  sub.show_attributes !== false &&
                                  resolvedSubAttrs.length > 0;

                                const renderSubImageCell = () => (
                                  <td className="py-1.5 px-1.5 text-center align-top">
                                    {showSubImg && sub.image_url ? (
                                      <div
                                        className={`mx-auto ${subFrameCls}`}
                                        style={{ width: `${subImgPx}px`, height: `${subImgPx}px` }}
                                      >
                                        <img
                                          src={sub.image_url}
                                          alt={sub.item_name || subSn}
                                          className={`w-full h-full object-contain ${isSubTransparent ? 'mix-blend-multiply print:bg-transparent' : ''}`}
                                          style={subImgStyle}
                                        />
                                      </div>
                                    ) : null}
                                  </td>
                                );

                                return (
                                  <React.Fragment key={sub.id || subSn}>
                                    <tr
                                      className={`break-inside-avoid ${
                                        sub.row_highlight
                                          ? 'bg-amber-50/75 text-slate-900'
                                          : isAcc
                                          ? 'bg-slate-50/40 text-slate-600'
                                          : 'bg-white hover:bg-slate-50/50'
                                      } ${sub.row_bold ? 'font-bold' : ''}`}
                                      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                                    >
                                      <td className={`py-1.5 px-1.5 text-center font-mono ${sub.row_bold ? 'text-slate-700 font-bold' : 'text-slate-400'} align-top ${tableSubSize} whitespace-nowrap`}>
                                        {subSn}
                                      </td>
                                      {showImageColumn && isImgColBeforeDesc && renderSubImageCell()}
                                      <td className="py-1.5 px-2.5 pl-4 align-top break-words">
                                        <div className={!showImageColumn && showSubImg ? 'flex items-start gap-2' : ''}>
                                          {!showImageColumn && showSubImg && sub.image_url && (
                                            <div
                                              className={`shrink-0 ${subFrameCls} mt-0.5`}
                                              style={{ width: `${subImgPx}px`, height: `${subImgPx}px` }}
                                            >
                                              <img
                                                src={sub.image_url}
                                                alt={sub.item_name || subSn}
                                                className={`w-full h-full object-contain ${isSubTransparent ? 'mix-blend-multiply print:bg-transparent' : ''}`}
                                                style={subImgStyle}
                                              />
                                            </div>
                                          )}
                                          <div className="min-w-0 flex-1">
                                            <div className={`${tableFontSize} ${sub.row_bold ? 'font-bold text-slate-950' : 'font-medium text-slate-800'} leading-snug`}>
                                              {sub.item_name}
                                            </div>
                                            {subMetaParts.length > 0 && (
                                              <div className={`${tableSubSize} font-mono text-slate-500 mt-0.5 leading-tight`}>
                                                {subMetaParts.join(' · ')}
                                              </div>
                                            )}
                                            {showSubDesc && (
                                              <div className={`${tableSubSize} text-slate-600 mt-0.5 leading-snug whitespace-pre-line font-normal`}>
                                                {renderResolvedQuotationText(cleanSubDesc, tokenContext)}
                                              </div>
                                            )}
                                            {showSubAttrsBlock && (
                                              <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 bg-slate-50/80 border border-slate-200/80 rounded px-2 py-1">
                                                {resolvedSubAttrs.map((attr, aIdx) => (
                                                  <div
                                                    key={aIdx}
                                                    className={`${tableSubSize} leading-tight text-slate-700 break-words`}
                                                  >
                                                    <span className="font-semibold text-slate-900">{attr.key}:</span>{' '}
                                                    <span className="font-normal">{attr.value}</span>
                                                  </div>
                                                ))}
                                              </div>
                                            )}
                                            {sub.remark && (
                                              <div className={`${tableSubSize} font-bold text-slate-700 mt-0.5`}>
                                                Remark : {renderResolvedQuotationText(sub.remark, tokenContext)}
                                              </div>
                                            )}
                                            {sub.row_note && sub.row_note.trim() && (
                                              <div className={`${tableSubSize} italic text-slate-700 mt-0.5 pl-2 border-l-2 border-amber-400/80 leading-snug whitespace-pre-line font-normal`}>
                                                Note: {renderResolvedQuotationText(sub.row_note, tokenContext)}
                                              </div>
                                            )}
                                            {sub.image_caption && showSubImg && (
                                              <div className="text-[8px] text-slate-500 italic mt-0.5">
                                                {sub.image_caption}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      </td>
                                      {showImageColumn && !isImgColBeforeDesc && renderSubImageCell()}
                                      {isDeliveryNote ? (
                                        (() => {
                                          const parentOrdSets = Math.max(
                                            1,
                                            Number(item.qty_ordered ?? item.quantity) || 1
                                          );
                                          const parentDelSets = Math.max(
                                            0,
                                            item.qty_delivered !== undefined
                                              ? Number(item.qty_delivered)
                                              : Number(item.quantity ?? parentOrdSets)
                                          );
                                          const perSetSubQty = Math.max(0, Number(sub.quantity ?? 0));
                                          const isFixedSub = sub.qty_mode === 'fixed';
                                          const isAlreadyMultiplied = Boolean((sub as any)._do_qty_multiplied);
                                          const subOrd = isFixedSub
                                            ? sub.qty_ordered !== undefined
                                              ? Number(sub.qty_ordered)
                                              : perSetSubQty
                                            : isAlreadyMultiplied && sub.qty_ordered !== undefined
                                            ? Number(sub.qty_ordered)
                                            : sub.qty_ordered !== undefined &&
                                              !(
                                                parentOrdSets > 1 &&
                                                Number(sub.qty_ordered) === perSetSubQty
                                              )
                                            ? Number(sub.qty_ordered)
                                            : Math.round(perSetSubQty * parentOrdSets * 100) / 100;
                                          const subDel = isFixedSub
                                            ? sub.qty_delivered !== undefined
                                              ? Number(sub.qty_delivered)
                                              : parentDelSets > 0
                                              ? perSetSubQty
                                              : 0
                                            : isAlreadyMultiplied && sub.qty_delivered !== undefined
                                            ? Number(sub.qty_delivered)
                                            : sub.qty_delivered !== undefined &&
                                              !(
                                                parentDelSets > 1 &&
                                                Number(sub.qty_delivered) === perSetSubQty
                                              )
                                            ? Number(sub.qty_delivered)
                                            : Math.round(perSetSubQty * parentDelSets * 100) / 100;
                                          const subBal = isFixedSub
                                            ? sub.qty_balance !== undefined
                                              ? Number(sub.qty_balance)
                                              : Math.max(0, Math.round((subOrd - subDel) * 100) / 100)
                                            : isAlreadyMultiplied && sub.qty_balance !== undefined
                                            ? Number(sub.qty_balance)
                                            : sub.qty_balance !== undefined &&
                                              !(
                                                (parentOrdSets > 1 || parentDelSets !== parentOrdSets) &&
                                                Number(sub.qty_ordered ?? perSetSubQty) === perSetSubQty
                                              )
                                            ? Number(sub.qty_balance)
                                            : Math.max(0, Math.round((subOrd - subDel) * 100) / 100);
                                          return (
                                            <>
                                              <td className={`py-1.5 px-1 text-center font-mono text-slate-600 align-top ${tableFontSize} whitespace-nowrap`}>
                                                <div>{subOrd}</div>
                                                {!isFixedSub && parentOrdSets > 1 && perSetSubQty > 0 && (
                                                  <div className="text-[7.5px] text-slate-400 leading-none mt-0.5">
                                                    ({perSetSubQty}/set)
                                                  </div>
                                                )}
                                              </td>
                                              <td className={`py-1.5 px-1 text-center font-mono font-bold text-slate-800 align-top ${tableFontSize} whitespace-nowrap`}>
                                                <div>{subDel}</div>
                                                {!isFixedSub && parentDelSets > 1 && perSetSubQty > 0 && (
                                                  <div className="text-[7.5px] font-normal text-slate-400 leading-none mt-0.5">
                                                    ({perSetSubQty}/set)
                                                  </div>
                                                )}
                                              </td>
                                              <td className={`py-1.5 px-1 text-center font-mono ${subBal > 0 ? 'text-amber-700 font-bold' : 'text-slate-500'} align-top ${tableFontSize} whitespace-nowrap`}>
                                                {subBal}
                                              </td>
                                              {showUom && (
                                                <td className={`py-1.5 px-1 text-center font-mono text-slate-700 uppercase align-top ${tableFontSize}`}>
                                                  {sub.unit || 'NOS'}
                                                </td>
                                              )}
                                            </>
                                          );
                                        })()
                                      ) : (
                                        (() => {
                                          const subQtyInfo = resolveSubComponentDisplayQty(
                                            sub,
                                            Number(item.quantity ?? 1),
                                            Boolean(item.scale_sub_components_with_parent)
                                          );
                                          const displayedSubLineTotal = item.scale_sub_components_with_parent
                                            ? Math.round(
                                                subQtyInfo.effectiveQty * Number(sub.unit_price || 0) * 100
                                              ) / 100
                                            : Number(sub.total_price || 0);
                                          return (
                                            <>
                                              <td className={`py-1.5 px-1 text-center font-mono font-bold text-slate-800 align-top ${tableFontSize} whitespace-nowrap`}>
                                                <div>{formatSubComponentQty(subQtyInfo.effectiveQty)}</div>
                                                {subQtyInfo.isScaled && subQtyInfo.perUnitQty > 0 && (
                                                  <div className="text-[7.5px] font-normal text-slate-400 leading-none mt-0.5">
                                                    {formatSubComponentQty(subQtyInfo.perUnitQty)}/unit
                                                  </div>
                                                )}
                                              </td>
                                              {showUom && (
                                                <td className={`py-1.5 px-1 text-center font-mono text-slate-700 uppercase align-top ${tableFontSize}`}>
                                                  {sub.unit || 'NOS'}
                                                </td>
                                              )}
                                              {showUnitPrice && (
                                                <td
                                                  className={`py-1.5 pl-2 pr-3.5 text-right font-mono text-slate-700 align-top ${tableFontSize} tabular-nums whitespace-nowrap`}
                                                  style={{ paddingRight: !showLineTotal ? '16px' : undefined }}
                                                >
                                                  {isAcc || sub.hide_row_price ? (
                                                    <span className={`${typoScale.micro} text-slate-400 italic`}>—</span>
                                                  ) : !isItemizedSet ? (
                                                    <span className={`${typoScale.micro} text-slate-400 italic`}>Included</span>
                                                  ) : (
                                                    Number(sub.unit_price || 0).toLocaleString('en-US', {
                                                      minimumFractionDigits: 2,
                                                      maximumFractionDigits: 2
                                                    })
                                                  )}
                                                </td>
                                              )}
                                              {showLineTotal && (
                                                <td
                                                  className={`py-1.5 pl-3 pr-4 text-right font-mono font-semibold text-slate-900 align-top ${tableFontSize} tabular-nums whitespace-nowrap`}
                                                  style={{ paddingRight: '16px' }}
                                                >
                                                  {isAcc || sub.hide_row_price ? (
                                                    <span className={`${typoScale.micro} text-emerald-700 font-sans font-medium`}>
                                                      Included
                                                    </span>
                                                  ) : !isItemizedSet ? (
                                                    <span className={`${typoScale.micro} text-slate-400 italic`}>
                                                      Included in Set
                                                    </span>
                                                  ) : (
                                                    displayedSubLineTotal.toLocaleString('en-US', {
                                                      minimumFractionDigits: 2,
                                                      maximumFractionDigits: 2
                                                    })
                                                  )}
                                                </td>
                                              )}
                                            </>
                                          );
                                        })()
                                      )}
                                    </tr>
                                    {subSpacerMm > 0 && (
                                      <tr className="quotation-row-spacer border-none" style={{ height: `${subSpacerMm}mm` }}>
                                        <td colSpan={tableColLayout.activeColumnCount} className="p-0 border-none" />
                                      </tr>
                                    )}
                                  </React.Fragment>
                                );
                              })}

                            {/* Continuation Notice when Set sub-components continue onto the next sheet */}
                            {item.hasMoreSubComponentsAfter && (
                              <tr className="bg-slate-50/70 border-t border-dashed border-slate-200 break-inside-avoid">
                                <td
                                  colSpan={tableColLayout.activeColumnCount}
                                  className={`py-1.5 px-3 text-right font-mono italic text-slate-500 ${typoScale.sub}`}
                                >
                                  ↳ Set #{itemNumber} ({item.item_name}) continued on next page...
                                </td>
                              </tr>
                            )}

                            {/* Inline Scope Notes for Single-Table Composite Item (only on final slice of Set) */}
                            {!shouldSplitByOptionTables && !item.hasMoreSubComponentsAfter && item.option_scope_notes && (
                              <tr className="bg-slate-50/70 break-inside-avoid">
                                <td colSpan={tableColLayout.activeColumnCount} className="px-3 py-2 text-left">
                                  {(() => {
                                    const rawNotes = String(item.option_scope_notes || '').trim();
                                    const alreadyStartsWithNote = /^notes?\s*[:\-–—]/i.test(rawNotes);
                                    const rawOpt = String(item.option || '').trim();
                                    const isDefaultOpt =
                                      !rawOpt ||
                                      /^(default\s*\/\s*included|baseline\s*\/\s*included|default|standard|included|baseline\s*\/\s*all|all|none)$/i.test(
                                        rawOpt
                                      );
                                    return (
                                      <>
                                        {!alreadyStartsWithNote && (
                                          <div className={`${tableSubSize} font-bold text-slate-800 mb-0.5`}>
                                            {isDefaultOpt ? 'Note:' : `Note (${rawOpt}):`}
                                          </div>
                                        )}
                                        <div className={`${tableSubSize} text-slate-700 whitespace-pre-line leading-relaxed`}>
                                          {renderResolvedQuotationText(rawNotes, tokenContext)}
                                        </div>
                                      </>
                                    );
                                  })()}
                                </td>
                              </tr>
                            )}

                            {rowSpacerMm > 0 && (
                              <tr className="quotation-row-spacer border-none" style={{ height: `${rowSpacerMm}mm` }}>
                                <td colSpan={tableColLayout.activeColumnCount} className="p-0 border-none" />
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    ) : showEmptyPlaceholder ? (
                      <tr
                        onClick={
                          onSelectSection
                            ? () => onSelectSection('items_table')
                            : onSelectBlock
                            ? () => onSelectBlock('items_table')
                            : undefined
                        }
                        className={onSelectSection || onSelectBlock ? 'cursor-pointer hover:bg-blue-50/40' : ''}
                      >
                        <td
                          colSpan={tableColLayout.activeColumnCount}
                          className="py-8 text-center text-slate-400 italic"
                        >
                          {isPurchaseOrder || isMaterialReturnNote || isDebitNote
                            ? 'No line items added yet — click here or open Deal Data & Content to add items.'
                            : 'No line items specified for this offer.'}
                        </td>
                      </tr>
                    ) : null}

                    {/* Option / Package Subtotal Footer Row (suppressed on final chunk when Unpriced / Line Total hidden) */}
                    {group.items.length > 0 &&
                      (showLineTotal || !isFinalChunkForGroup) &&
                      (shouldSplitByOptionTables ||
                        group.items.some((it) => Array.isArray(it.sub_components) && it.sub_components.length > 0)) && (
                        <tr
                          className="border-t-2 font-bold break-inside-avoid"
                          style={{
                            backgroundColor: themePalette.tintBg,
                            borderColor: themePalette.primaryHex
                          }}
                        >
                          <td
                            colSpan={
                              showLineTotal
                                ? Math.max(1, tableColLayout.activeColumnCount - 1)
                                : tableColLayout.activeColumnCount
                            }
                            className="py-2 px-3 text-right uppercase tracking-wider text-slate-800"
                          >
                            {isFinalChunkForGroup
                              ? shouldSplitByOptionTables
                                ? `${group.optionKey.toUpperCase()} TOTAL (${currency})`
                                : `TOTAL (${currency})`
                              : shouldSplitByOptionTables
                              ? `${group.optionKey.toUpperCase()} — Continued on next page`
                              : `Schedule continued on next page`}
                          </td>
                          {showLineTotal && (
                            <td
                              className="py-2 pl-3 pr-4 text-right font-mono font-extrabold text-slate-900 tabular-nums whitespace-nowrap"
                              style={{ paddingRight: '16px', color: themePalette.textAccent }}
                            >
                              {isFinalChunkForGroup ? (
                                fullGroupTotal.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2
                                })
                              ) : (
                                <span className={`${typoScale.sub} font-mono font-semibold text-slate-500 italic`}>
                                  Cont.
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      )}
                  </tbody>
                </table>

                {/* Option Scope Notes Footer Block when Split by Option Tables (only on final chunk for that Option) */}
                {shouldSplitByOptionTables && isFinalChunkForGroup && groupScopeNotes.length > 0 && (
                  <div className="px-3.5 py-2.5 bg-slate-50/90 border-t border-slate-200 text-left">
                    {(() => {
                      const isDefaultGroupOpt =
                        !group.optionKey ||
                        /^(default\s*\/\s*included|baseline\s*\/\s*included|default|standard|included|baseline\s*\/\s*all|all|none)$/i.test(
                          group.optionKey.trim()
                        );
                      return (
                        <div className={`${tableSubSize} font-bold text-slate-900 uppercase tracking-wide mb-1`}>
                          {isDefaultGroupOpt ? 'Note:' : `Note (${group.optionKey}):`}
                        </div>
                      );
                    })()}
                    <div className={`${tableSubSize} text-slate-700 whitespace-pre-line leading-relaxed`}>
                      {renderResolvedQuotationText(groupScopeNotes.join('\n'), tokenContext)}
                    </div>
                  </div>
                )}

                {/* Bottom Photo Schedule / Visual Grid (when Photo Schedule mode is active) */}
                {photoScheduleItems.length > 0 && (
                  <div
                    className={`p-3 bg-slate-50/50 border-t border-slate-200 ${
                      photoScheduleNewPage ? 'break-before-page page-break-before-always' : 'break-inside-avoid'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-extrabold uppercase tracking-wider mb-2.5 pb-1 border-b border-slate-200 flex items-center justify-between`}
                      style={{ color: themePalette.textAccent }}
                    >
                      <span>Product Visual &amp; Technical Photo Schedule</span>
                      <span className="font-mono text-[9px] text-slate-500">
                        {photoScheduleItems.length} {photoScheduleItems.length === 1 ? 'Visual Item' : 'Visual Items'}
                      </span>
                    </div>
                    <div
                      className={`grid ${
                        photoScheduleColumns === 3 ? 'grid-cols-3' : 'grid-cols-2'
                      } gap-3`}
                    >
                      {photoScheduleItems.map((schedItem, sIdx) => {
                        const schedItemNum = shouldSplitByOptionTables
                          ? schedItem.globalOptionItemNumber || sIdx + 1
                          : schedItem.parentItemNumber || sIdx + 1;
                        return (
                          <div
                            key={schedItem.id || `sched_${schedItemNum}`}
                            className="rounded-lg border border-slate-200 bg-white p-2.5 flex flex-col justify-between break-inside-avoid"
                          >
                            <div className="flex items-start justify-between gap-2 mb-2 pb-1 border-b border-slate-100">
                              <div className="min-w-0">
                                <span
                                  className="inline-block px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold mr-1.5"
                                  style={{
                                    backgroundColor: themePalette.tintStrongBg,
                                    color: themePalette.textAccent
                                  }}
                                >
                                  Item #{schedItemNum}
                                </span>
                                <span className={`font-bold text-slate-900 ${typoScale.body}`}>
                                  {schedItem.item_name}
                                </span>
                              </div>
                              {(schedItem.model_part_no || schedItem.sku) && (
                                <span className="text-[8.5px] font-mono text-slate-500 shrink-0">
                                  {schedItem.model_part_no || schedItem.sku}
                                </span>
                              )}
                            </div>

                            <div
                              className={`grid ${
                                schedItem.image_url && schedItem.secondary_image_url
                                  ? 'grid-cols-2 gap-2'
                                  : 'grid-cols-1'
                              } items-center my-1`}
                            >
                              {schedItem.image_url && (
                                <div className="flex flex-col items-center">
                                  <div
                                    className="w-full rounded border border-slate-100 bg-white flex items-center justify-center p-1 overflow-hidden"
                                    style={{ height: `${Math.max(lineItemImagePx, 96)}px` }}
                                  >
                                    <img
                                      src={schedItem.image_url}
                                      alt={schedItem.item_name}
                                      className="max-w-full max-h-full object-contain"
                                      style={
                                        schedItem.image_adjustments?.rotation
                                          ? {
                                              transform: `rotate(${schedItem.image_adjustments.rotation}deg) scale(${
                                                schedItem.image_adjustments.scale || 1
                                              })`
                                            }
                                          : undefined
                                      }
                                    />
                                  </div>
                                  {schedItem.image_caption && (
                                    <span className="text-[8.5px] text-slate-500 italic mt-1 text-center">
                                      {schedItem.image_caption}
                                    </span>
                                  )}
                                </div>
                              )}
                              {schedItem.secondary_image_url && (
                                <div className="flex flex-col items-center">
                                  <div
                                    className="w-full rounded border border-slate-100 bg-white flex items-center justify-center p-1 overflow-hidden"
                                    style={{ height: `${Math.max(lineItemImagePx, 96)}px` }}
                                  >
                                    <img
                                      src={schedItem.secondary_image_url}
                                      alt={`${schedItem.item_name} Diagram`}
                                      className="max-w-full max-h-full object-contain"
                                    />
                                  </div>
                                  <span className="text-[8.5px] text-slate-500 italic mt-1 text-center">
                                    {schedItem.secondary_image_caption || 'Technical Diagram'}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };


  return (
    <div
      id={disablePrintableId ? undefined : 'quotation-printable-document'}
      className="quotation-document-container w-[210mm] min-w-[210mm] max-w-[210mm] shrink-0 flex-shrink-0 flex flex-col items-center bg-transparent text-slate-900 text-left print:p-0 print:bg-white print:w-[210mm] print:min-w-[210mm] print:max-w-none print:m-0 print:block"
      style={{ colorScheme: 'light' }}
    >
      {/* Scoped Print & Formatting Inheritance Stylesheet */}
      <style>{`
        .quotation-fmt-size span:not(.quotation-no-cascade),
        .quotation-fmt-size p:not(.quotation-no-cascade),
        .quotation-fmt-size div:not(.quotation-no-cascade),
        .quotation-fmt-size *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          font-size: inherit !important;
        }
        .quotation-fmt-bold,
        .quotation-fmt-bold span:not(.quotation-no-cascade),
        .quotation-fmt-bold p:not(.quotation-no-cascade),
        .quotation-fmt-bold div:not(.quotation-no-cascade),
        .quotation-fmt-bold *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          font-weight: 700 !important;
        }
        .quotation-fmt-semibold,
        .quotation-fmt-semibold span:not(.quotation-no-cascade),
        .quotation-fmt-semibold p:not(.quotation-no-cascade),
        .quotation-fmt-semibold div:not(.quotation-no-cascade),
        .quotation-fmt-semibold *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          font-weight: 600 !important;
        }
        .quotation-fmt-medium,
        .quotation-fmt-medium span:not(.quotation-no-cascade),
        .quotation-fmt-medium p:not(.quotation-no-cascade),
        .quotation-fmt-medium div:not(.quotation-no-cascade),
        .quotation-fmt-medium *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          font-weight: 500 !important;
        }
        .quotation-fmt-normal,
        .quotation-fmt-normal span:not(.quotation-no-cascade),
        .quotation-fmt-normal p:not(.quotation-no-cascade),
        .quotation-fmt-normal div:not(.quotation-no-cascade),
        .quotation-fmt-normal *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          font-weight: 400 !important;
        }
        .quotation-fmt-italic,
        .quotation-fmt-italic span:not(.quotation-no-cascade),
        .quotation-fmt-italic p:not(.quotation-no-cascade),
        .quotation-fmt-italic div:not(.quotation-no-cascade),
        .quotation-fmt-italic *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          font-style: italic !important;
        }
        .quotation-fmt-underline,
        .quotation-fmt-underline span:not(.quotation-no-cascade),
        .quotation-fmt-underline p:not(.quotation-no-cascade),
        .quotation-fmt-underline div:not(.quotation-no-cascade),
        .quotation-fmt-underline *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-decoration: underline !important;
        }
        .quotation-fmt-uppercase,
        .quotation-fmt-uppercase span:not(.quotation-no-cascade),
        .quotation-fmt-uppercase p:not(.quotation-no-cascade),
        .quotation-fmt-uppercase div:not(.quotation-no-cascade),
        .quotation-fmt-uppercase *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-transform: uppercase !important;
        }
        .quotation-fmt-align span:not(.quotation-no-cascade),
        .quotation-fmt-align p:not(.quotation-no-cascade),
        .quotation-fmt-align div:not(.quotation-no-cascade),
        .quotation-fmt-align *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-align: inherit !important;
        }
        .quotation-fmt-align-left,
        .quotation-fmt-align-left span:not(.quotation-no-cascade),
        .quotation-fmt-align-left p:not(.quotation-no-cascade),
        .quotation-fmt-align-left div:not(.quotation-no-cascade),
        .quotation-fmt-align-left *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-align: left !important;
        }
        .quotation-fmt-align-center,
        .quotation-fmt-align-center span:not(.quotation-no-cascade),
        .quotation-fmt-align-center p:not(.quotation-no-cascade),
        .quotation-fmt-align-center div:not(.quotation-no-cascade),
        .quotation-fmt-align-center *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-align: center !important;
        }
        .quotation-fmt-align-right,
        .quotation-fmt-align-right span:not(.quotation-no-cascade),
        .quotation-fmt-align-right p:not(.quotation-no-cascade),
        .quotation-fmt-align-right div:not(.quotation-no-cascade),
        .quotation-fmt-align-right *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-align: right !important;
        }
        .quotation-fmt-align-justify,
        .quotation-fmt-align-justify span:not(.quotation-no-cascade),
        .quotation-fmt-align-justify p:not(.quotation-no-cascade),
        .quotation-fmt-align-justify div:not(.quotation-no-cascade),
        .quotation-fmt-align-justify *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          text-align: justify !important;
        }
        .quotation-fmt-color span:not(.quotation-no-cascade),
        .quotation-fmt-color p:not(.quotation-no-cascade),
        .quotation-fmt-color div:not(.quotation-no-cascade),
        .quotation-fmt-color *:not(.quotation-canvas-guide):not(.quotation-canvas-guide *):not(.quotation-no-cascade) {
          color: inherit !important;
        }
        @media print {
          @page {
            size: A4 portrait;
            margin: 0 !important;
          }
          * {
            outline: none !important;
          }
          .quotation-running-header-print {
            display: none !important;
          }
          .quotation-header-branding {
            position: relative !important;
            z-index: 20 !important;
            background: #ffffff !important;
          }
          .quotation-page-sheet {
            width: 210mm !important;
            height: 296.5mm !important;
            min-height: 296.5mm !important;
            max-height: 296.5mm !important;
            overflow: hidden !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            margin: 0 !important;
            padding-top: 10mm !important;
            padding-bottom: 8mm !important;
            padding-left: 14mm !important;
            padding-right: 14mm !important;
            box-shadow: none !important;
            border: none !important;
            box-sizing: border-box !important;
            background: #ffffff !important;
            page-break-after: always !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .quotation-page-sheet.quotation-full-bleed-sheet {
            padding: 0 !important;
            min-height: 296.5mm !important;
            height: 296.5mm !important;
            max-height: 296.5mm !important;
            overflow: hidden !important;
          }
          .quotation-page-sheet:last-child,
          .quotation-page-sheet:last-of-type,
          .quotation-page-sheet.quotation-last-sheet {
            page-break-after: auto !important;
            break-after: auto !important;
          }
          .quotation-canvas-guide {
            display: none !important;
          }
          .quotation-spacer-block {
            border: none !important;
            background: transparent !important;
            box-shadow: none !important;
          }
          .break-inside-avoid {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .quotation-block-slot,
          .quotation-block-slot > div,
          .quotation-structural-section,
          .quotation-header-branding,
          .quotation-recipient-meta,
          .quotation-recipient-info,
          .quotation-quote-meta,
          .quotation-client-offer-grid,
          .document-print-footer,
          header,
          section,
          table,
          [class*="ring-"] {
            outline: none !important;
            box-shadow: none !important;
            --tw-ring-shadow: none !important;
            --tw-ring-offset-shadow: none !important;
          }
          html, body, #root, .quotation-modal-container {
            width: 210mm !important;
            max-width: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            gap: 0 !important;
            border: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #quotation-print-portal,
          #quotation-printable-document,
          .quotation-document-container {
            width: 210mm !important;
            min-width: 210mm !important;
            max-width: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            gap: 0 !important;
            border: none !important;
            position: static !important;
            background: #ffffff !important;
            box-sizing: border-box !important;
            display: block !important;
          }
          .preview-canvas-wrapper {
            transform: none !important;
            width: 210mm !important;
            max-width: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            gap: 0 !important;
          }
          .quotation-client-offer-grid {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .document-print-footer,
          .quotation-page-footer {
            position: relative !important;
            z-index: 1 !important;
            width: 100% !important;
            background: #ffffff !important;
            padding-top: 2mm !important;
            padding-bottom: 1mm !important;
            border-top: 1px solid #e2e8f0 !important;
            page-break-before: avoid !important;
            break-before: avoid !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            margin-top: auto !important;
          }
          .quotation-page-sheet table,
          .quotation-page-sheet .terms-card,
          .quotation-page-sheet .remittance-card,
          .quotation-page-sheet header,
          .quotation-page-sheet footer,
          .quotation-page-sheet section,
          .quotation-page-sheet .top-accent-bar,
          .quotation-page-sheet .header-flex-container {
            width: 100% !important;
            max-width: 100% !important;
          }
          thead {
            display: table-header-group !important;
          }
          tbody {
            display: table-row-group !important;
          }
          tfoot {
            display: table-footer-group !important;
          }
          tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .break-inside-avoid,
          .terms-card,
          .remittance-card,
          .totals-card,
          .signatory-card,
          .acceptance-card,
          .quotation-block-slot:not(.quotation-block-allow-split),
          .quotation-block-slot:not(.quotation-block-allow-split) > div {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .grid-print-2col,
          .quotation-blocks-grid {
            display: grid !important;
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 0.75rem !important;
            width: 100% !important;
          }
        }
      `}</style>

      {/* ========================================================
          FULL-PAGE A4 COVER SHEETS (BEFORE PAGE 1)
         ======================================================== */}
      {coverSheets.map((cover, coverIdx) => {
        const att = cover.attachment;
        const isFullBleed = cover.fullBleed;
        return (
          <article
            key={att.id || `cover_sheet_${coverIdx + 1}`}
            className={`quotation-page-sheet quotation-cover-sheet ${
              isFullBleed
                ? 'quotation-full-bleed-sheet p-0 print:p-0 overflow-hidden h-[297mm]'
                : 'p-[14mm] print:px-[14mm] print:pt-[10mm] print:pb-[8mm]'
            } relative w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[297mm] bg-white text-slate-800 shadow-xl border border-slate-200/80 ${documentFontClass} box-border flex flex-col justify-between mx-auto mb-8 print:shadow-none print:border-none print:m-0 print:mb-0 print:break-after-page print:h-[296.5mm] print:min-h-[296.5mm] print:max-h-[296.5mm] print:overflow-hidden`}
            style={{ boxSizing: 'border-box' }}
          >
            {isFullBleed ? (
              <PdfOrImageSheetRenderer
                url={att.url}
                name={att.name || `Cover Page ${coverIdx + 1}`}
                type={att.type}
                className="w-[210mm] h-[297mm] object-cover block m-0 p-0"
              />
            ) : (
              <>
                {renderTopAccentBar()}
                <div className="flex-1 flex flex-col items-center justify-center w-full my-2 overflow-hidden">
                  {att.show_title_on_annex === true && att.name && (
                    <div
                      className={`${typoScale.heading} font-bold uppercase tracking-wider mb-3 text-center`}
                      style={{ color: accentColor }}
                    >
                      {att.name.replace(/\.(png|jpe?g|webp|gif|bmp|svg|pdf)$/i, '')}
                    </div>
                  )}
                  <PdfOrImageSheetRenderer
                    url={att.url}
                    name={att.name || `Cover Page ${coverIdx + 1}`}
                    type={att.type}
                    className="max-h-[245mm] max-w-full w-auto h-auto object-contain rounded border border-slate-200/80"
                  />
                </div>
                {renderFooter(
                  cover.excludeFromPageCount ? null : cover.displayPageNumber,
                  totalDocumentPages
                )}
              </>
            )}
          </article>
        );
      })}

      {/* ========================================================
          DYNAMIC DISCRETE A4 SHEETS (PARTITIONED BY PAGE BREAKS)
         ======================================================== */}
      {sheetPartitions.map((sheet, sheetIdx) => {
        const isFirst = sheetIdx === 0;
        const isLastMainSheet = sheetIdx === sheetPartitions.length - 1;
        const isVeryLastDocumentSheet = isLastMainSheet && annexSheets.length === 0;
        const isContinuation = !isFirst;
        const isBreakSelected = Boolean(sheet.pageBreakBlock && activeSelectedSection === sheet.pageBreakBlock.id);
        const sheetKey = sheet.pageBreakBlock ? sheet.pageBreakBlock.id : `sheet_${sheet.sheetNumber}`;
        const bodyPageNum = sheet.bodyPageNumber || sheetIdx + 1;
        const displayPageNum = sheet.excludedFromPageCount ? null : sheet.displayPageNumber;
        const pageBadgeLabel =
          displayPageNum !== null
            ? `Page ${displayPageNum} of ${totalDocumentPages}`
            : `Body Sheet ${bodyPageNum} (Unnumbered)`;

        const bodySheetHeaderKey = getBodyPageHeaderKey(bodyPageNum);
        const bodyQuoteRef = quotation.formatted_quote_ref || quotation.quote_number || 'QT-DRAFT';
        const bodySubjectText = resolveQuotationTokens(
          (quotation.subject || enquiry?.subject || '').trim(),
          tokenContext
        );
        const effectiveBodyHeader = resolveEffectivePageHeader({
          sheetKind: isFirst ? 'body_first' : 'body_continuation',
          bodyPageNumber: bodyPageNum,
          headerConfig: resolvedHeaderConfig,
          headerBranding,
          showPageNumbersGlobal: footerPresentation.showPageNumbers,
          displayPageNumber: displayPageNum,
          totalDocumentPages,
          defaultDateText: formatDate(quotation.created_at),
          defaultQuoteRef: bodyQuoteRef,
          defaultCenterTitle: bodySubjectText,
          tokenContext,
          sheetShowContinuationHeader: sheet.showContinuationHeader
        });

        return (
          <React.Fragment key={sheetKey}>
            {/* Interactive Page Break Studio Divider Rendered in Gray Workspace Gap OUTSIDE White A4 Sheet */}
            {isContinuation &&
              isInteractive &&
              showPageBreakGuides !== false &&
              (sheet.pageBreakBlock || sheet.isTableContinuationSheet) && (
                <div
                  onClick={() => {
                    if (sheet.pageBreakBlock) {
                      onSelectSection
                        ? onSelectSection(sheet.pageBreakBlock.id)
                        : onSelectBlock?.(sheet.pageBreakBlock.id);
                    } else {
                      onSelectSection
                        ? onSelectSection('items_table')
                        : onSelectBlock?.('items_table');
                    }
                  }}
                  className={`quotation-canvas-guide w-[210mm] max-w-[210mm] -mt-4 mb-4 px-3.5 py-1.5 rounded-xl border border-dashed flex items-center justify-between text-[10.5px] font-mono cursor-pointer transition shadow-xs print:hidden ${
                    isBreakSelected || (sheet.isTableContinuationSheet && isTableSelected)
                      ? 'bg-amber-100 border-amber-500 text-amber-950 ring-2 ring-amber-400/60'
                      : 'bg-amber-50/95 hover:bg-amber-100/90 border-amber-400 text-amber-900'
                  }`}
                >
                  <span className="font-semibold flex items-center gap-1.5">
                    {sheet.isTableContinuationSheet
                      ? `📄 Table Split Continuation (After Item #${sheet.tableChunk?.splitFromItemNumber || sheet.tableChunk?.startIndex || 1}) • ${pageBadgeLabel}`
                      : `✂ Page Break • ${pageBadgeLabel}`}
                  </span>
                  <span className="text-[9.5px] font-bold underline">
                    {sheet.isTableContinuationSheet ? 'Inspect Line Items Table' : 'Inspect Page Break'}
                  </span>
                </div>
              )}

            <article
              ref={(el) => {
                sheetElsRef.current[sheetIdx] = el;
                if (isFirst) sheetRef.current = el;
                else if (sheetIdx === 1) page2Ref.current = el;
              }}
              className={`quotation-page-sheet quotation-page-${sheet.sheetNumber} relative w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[297mm] bg-white text-slate-800 shadow-xl border border-slate-200/80 ${documentFontClass} box-border p-[14mm] flex flex-col justify-between mx-auto mb-8 print:shadow-none print:border-none print:m-0 print:mb-0 print:px-[14mm] print:pt-[10mm] print:pb-[8mm] ${
                isVeryLastDocumentSheet
                  ? 'quotation-last-sheet print:break-after-auto'
                  : 'print:break-after-page'
              } print:h-[296.5mm] print:min-h-[296.5mm] print:max-h-[296.5mm] print:overflow-hidden`}
              style={{ boxSizing: 'border-box' }}
            >
              {/* Non-printing Interactive Per-Page Header & Numbering Toggle Pills in Studio Preview */}
              {isInteractive && (onToggleBodyPageNumbering || onEditPageHeader) && (
                <div className="quotation-canvas-guide absolute top-1.5 right-3 z-20 print:hidden flex items-center gap-1.5">
                  {onEditPageHeader && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditPageHeader(bodySheetHeaderKey);
                      }}
                      title={
                        effectiveBodyHeader.hasActiveOverride
                          ? `Custom header override active on Page ${bodyPageNum} — click to edit`
                          : `Customize header specifically for Page ${bodyPageNum}`
                      }
                      className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold border transition shadow-2xs flex items-center gap-1 cursor-pointer ${
                        effectiveBodyHeader.hasActiveOverride
                          ? 'bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100'
                          : 'bg-slate-100/90 text-slate-600 border-slate-200/90 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300'
                      }`}
                    >
                      <span>{effectiveBodyHeader.hasActiveOverride ? '✎ Header • Custom' : '✎ Header'}</span>
                    </button>
                  )}
                  {onToggleBodyPageNumbering && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleBodyPageNumbering(bodyPageNum);
                      }}
                      title={
                        sheet.excludedFromPageCount
                          ? `Click to include Body Sheet ${bodyPageNum} in Page X of Y numbering`
                          : `Click to exclude Body Sheet ${bodyPageNum} from Page X of Y numbering`
                      }
                      className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold border transition shadow-2xs flex items-center gap-1 cursor-pointer ${
                        sheet.excludedFromPageCount
                          ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                          : 'bg-slate-100/90 text-slate-600 border-slate-200/90 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300'
                      }`}
                    >
                      <span>{sheet.excludedFromPageCount ? '⊘ Page # Excluded' : `# ${pageBadgeLabel}`}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Top Accent Stripe */}
              {renderTopAccentBar()}

              {/* Subtle Non-Printing 297mm A4 Height Limit Boundary Guide Line — Rendered ONLY when sheet actually overflows 297mm */}
              {showPageBreakGuides !== false && overflowingSheets[sheetIdx] === true && (
                <div
                  className="quotation-canvas-guide pointer-events-none absolute left-0 right-0 top-[297mm] border-t-2 border-dashed border-rose-400/80 z-30 print:hidden flex justify-end pr-3"
                  aria-hidden="true"
                >
                  <span className="-mt-2.5 px-2 py-0.5 rounded-full bg-rose-600/95 text-white text-[8.5px] font-mono font-semibold shadow-xs">
                    ⚠️ 297mm A4 Page Boundary — Add a Page Break or reduce Spacer height to prevent extra print page
                  </span>
                </div>
              )}

              {/* Page Body Content */}
              <div className="flex-1 flex flex-col justify-start w-full">
                {isFirst ? (
                  <>
                    {renderTopSection(effectiveBodyHeader, displayPageNum)}
                    {preTableBlocks.length > 0 && renderBlocksGrid(preTableBlocks)}
                    {sheet.tableChunk &&
                      (!isReceiptVoucher || Boolean(receiptMeta?.show_line_items_table)) &&
                      (!isPaymentVoucher || Boolean(pvMeta?.show_line_items_table)) &&
                      renderItemsTable(
                        sheet.tableChunk.items,
                        sheet.tableChunk.startIndex,
                        rawLineItems.length === 0,
                        false,
                        sheetIdx
                      )}
                  </>
                ) : (
                  <>
                    {effectiveBodyHeader.mode !== 'none' && (
                      <div className={`quotation-page${sheet.sheetNumber}-continuation-header w-full mb-3`}>
                        {effectiveBodyHeader.mode === 'full_repeat'
                          ? renderHeaderBrandingElement(true, effectiveBodyHeader)
                          : renderCompactRunningHeader(
                              displayPageNum,
                              totalDocumentPages,
                              '',
                              effectiveBodyHeader,
                              { variant: 'body' }
                            )}
                      </div>
                    )}
                    {sheet.tableChunk &&
                      sheet.tableChunk.items.length > 0 &&
                      (!isReceiptVoucher || Boolean(receiptMeta?.show_line_items_table)) &&
                      (!isPaymentVoucher || Boolean(pvMeta?.show_line_items_table)) &&
                      renderItemsTable(
                        sheet.tableChunk.items,
                        sheet.tableChunk.startIndex,
                        false,
                        true,
                        sheetIdx
                      )}
                  </>
                )}

                {renderBlocksGrid(sheet.blocks)}
                {isLastMainSheet && renderSubmittalsIndex()}
              </div>

              {/* Sheet Micro-Footer: Strictly in Document Flex Flow */}
              {renderFooter(displayPageNum, totalDocumentPages)}
            </article>
          </React.Fragment>
        );
      })}

      {/* Interactive Studio Guide for Trailing Page Break(s) Appended Below the Last Block */}
      {isInteractive &&
        showPageBreakGuides !== false &&
        (() => {
          const activeList = resolvedBlocks.filter(
            (b) => b.enabled !== false && b.is_visible !== false
          );
          const lastActive = activeList[activeList.length - 1];
          const isLastTrailingBreak =
            lastActive &&
            (lastActive.type === 'page_break' || lastActive.id?.startsWith('break_'));
          if (!isLastTrailingBreak) return null;
          const isTrailingSelected = activeSelectedSection === lastActive.id;
          return (
            <div
              onClick={() => {
                onSelectSection
                  ? onSelectSection(lastActive.id)
                  : onSelectBlock?.(lastActive.id);
              }}
              className={`quotation-canvas-guide w-[210mm] max-w-[210mm] -mt-4 mb-6 px-3.5 py-2 rounded-xl border border-dashed flex items-center justify-between text-[10.5px] font-mono cursor-pointer transition shadow-xs print:hidden ${
                isTrailingSelected
                  ? 'bg-amber-100 border-amber-500 text-amber-950 ring-2 ring-amber-400/60'
                  : 'bg-amber-50/95 hover:bg-amber-100/90 border-amber-400 text-amber-900'
              }`}
            >
              <span className="font-semibold flex items-center gap-1.5">
                ✂ Page Break (Below Last Section — Move Up in Left Panel to Split Blocks onto Next Page)
              </span>
              <span className="text-[9.5px] font-bold underline">Inspect Page Break</span>
            </div>
          );
        })()}

      {/* ========================================================
          FULL-PAGE A4 TECHNICAL ANNEX SHEETS
         ======================================================== */}
      {annexSheets.map((annexDescriptor, annexIdx) => {
        const att = annexDescriptor.attachment;
        const annexPageNumber = annexDescriptor.excludeFromPageCount
          ? null
          : annexDescriptor.displayPageNumber;
        const isLastAnnexSheet = annexIdx === annexSheets.length - 1;
        const quoteRef = quotation.formatted_quote_ref || quotation.quote_number || 'QT-DRAFT';
        const annexHeaderTitle = annexDescriptor.headerTitle;
        const isFullBleed = annexDescriptor.fullBleed;
        const annexSheetHeaderKey = getAnnexPageHeaderKey(att.id, annexIdx);
        const effectiveAnnexHeader = !isFullBleed
          ? resolveEffectivePageHeader({
              sheetKind: 'annex',
              annexAttachmentId: att.id,
              annexIndex: annexIdx,
              headerConfig: resolvedHeaderConfig,
              headerBranding,
              showPageNumbersGlobal: footerPresentation.showPageNumbers,
              displayPageNumber: annexPageNumber,
              totalDocumentPages,
              defaultDateText: formatDate(quotation.created_at),
              defaultQuoteRef: quoteRef,
              defaultCenterTitle: annexHeaderTitle,
              tokenContext
            })
          : null;

        return (
          <article
            key={att.id || `annex_sheet_${annexIdx + 1}`}
            className={`quotation-page-sheet quotation-annex-sheet quotation-page-${annexDescriptor.sheetNumber} ${
              isFullBleed
                ? 'quotation-full-bleed-sheet p-0 print:p-0 overflow-hidden h-[297mm]'
                : 'p-[14mm] print:px-[14mm] print:pt-[10mm] print:pb-[8mm]'
            } relative w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[297mm] bg-white text-slate-800 shadow-xl border border-slate-200/80 ${documentFontClass} box-border flex flex-col justify-between mx-auto mb-8 print:shadow-none print:border-none print:m-0 print:mb-0 ${
              isLastAnnexSheet
                ? 'quotation-last-sheet print:break-after-auto'
                : 'print:break-after-page'
            } print:h-[296.5mm] print:min-h-[296.5mm] print:max-h-[296.5mm] print:overflow-hidden`}
            style={{ boxSizing: 'border-box' }}
          >
            {isFullBleed ? (
              <PdfOrImageSheetRenderer
                url={att.url}
                name={att.name || `Technical Annex ${annexIdx + 1}`}
                type={att.type}
                className="w-[210mm] h-[297mm] object-cover block m-0 p-0"
              />
            ) : (
              <>
                {/* Non-printing Interactive Per-Page Header Quick-Jump Pill on Annex Sheets */}
                {isInteractive && onEditPageHeader && effectiveAnnexHeader && (
                  <div className="quotation-canvas-guide absolute top-1.5 right-3 z-20 print:hidden flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditPageHeader(annexSheetHeaderKey);
                      }}
                      title={
                        effectiveAnnexHeader.hasActiveOverride
                          ? `Custom header override active on Annex ${annexIdx + 1} — click to edit`
                          : `Customize header specifically for Annex ${annexIdx + 1}`
                      }
                      className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold border transition shadow-2xs flex items-center gap-1 cursor-pointer ${
                        effectiveAnnexHeader.hasActiveOverride
                          ? 'bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100'
                          : 'bg-slate-100/90 text-slate-600 border-slate-200/90 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300'
                      }`}
                    >
                      <span>{effectiveAnnexHeader.hasActiveOverride ? '✎ Header • Custom' : '✎ Header'}</span>
                    </button>
                  </div>
                )}

                {/* Top Accent Stripe */}
                {renderTopAccentBar()}

                {/* Per-Page Resolved Running Header for Technical Annex */}
                {effectiveAnnexHeader && effectiveAnnexHeader.mode !== 'none' && (
                  <div className="w-full">
                    {effectiveAnnexHeader.mode === 'full_repeat'
                      ? renderHeaderBrandingElement(true, effectiveAnnexHeader)
                      : renderCompactRunningHeader(
                          annexPageNumber,
                          totalDocumentPages,
                          '',
                          effectiveAnnexHeader,
                          { variant: 'annex', annexTitle: annexHeaderTitle }
                        )}
                  </div>
                )}

                {/* Bounded Flex-1 Image Viewport */}
                <div className="flex-1 flex flex-col items-center justify-center w-full my-2 overflow-hidden">
                  <PdfOrImageSheetRenderer
                    url={att.url}
                    name={att.name || `Technical Annex ${annexIdx + 1}`}
                    type={att.type}
                    className="max-h-[235mm] max-w-full w-auto h-auto object-contain rounded border border-slate-200/80"
                  />
                </div>

                {/* Locked Bottom Micro-Footer */}
                {renderFooter(annexPageNumber, totalDocumentPages)}
              </>
            )}
          </article>
        );
      })}
    </div>
  );
};

interface QuotationDocumentErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface QuotationDocumentErrorBoundaryState {
  hasError: boolean;
  errorMessage?: string;
}

class QuotationDocumentErrorBoundary extends Component<
  QuotationDocumentErrorBoundaryProps,
  QuotationDocumentErrorBoundaryState
> {
  declare props: QuotationDocumentErrorBoundaryProps;
  declare state: QuotationDocumentErrorBoundaryState;
  declare setState: (updater: any) => void;

  constructor(props: QuotationDocumentErrorBoundaryProps) {
    super(props);
    this.props = props;
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): QuotationDocumentErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected template rendering error'
    };
  }

  componentDidUpdate(prevProps: { children: React.ReactNode; resetKey?: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: undefined });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-[210mm] max-w-full min-h-[180px] rounded-xl border border-amber-200 bg-amber-50/90 p-6 text-center flex flex-col items-center justify-center gap-2 shadow-sm">
          <div className="text-sm font-bold text-amber-900">
            Preview unavailable with current mock settings
          </div>
          {this.state.errorMessage && (
            <div className="text-xs text-amber-700 font-mono max-w-md truncate">
              {this.state.errorMessage}
            </div>
          )}
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: undefined })}
            className="mt-1 px-3 py-1 rounded-lg bg-white border border-amber-300 text-amber-800 text-xs font-semibold hover:bg-amber-100 transition cursor-pointer"
          >
            Retry Preview
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const QuotationDocument: React.FC<QuotationDocumentProps> = (props) => {
  const resetKey = `${props.quotation?.id || 'doc'}_${resolveRevisionNumber(props.quotation?.revision_number)}_${
    Array.isArray(props.quotation?.line_items) ? props.quotation.line_items.length : 0
  }`;
  return (
    <QuotationDocumentErrorBoundary resetKey={resetKey}>
      <QuotationDocumentInner {...props} />
    </QuotationDocumentErrorBoundary>
  );
};
