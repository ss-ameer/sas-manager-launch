/**
 * Pure, DOM/Firebase-free helpers for Quotation & Enquiry hydration (Batch B):
 * 1. Guarding AI-extracted & Studio line items against unlinked name-only catalog overwrites
 *    (especially on explicit `0.00` / pending items).
 * 2. Preserving explicit `is_optional: true` even when option defaults to `'Default / Included'`,
 *    while keeping competing `Option A` / `Option B` groups strictly isolated.
 * 3. Resolving initial quotation `custom_notes` with priority:
 *    `quoteCustomNotes` > `quoteAppliedTerms` > `enquiryRemarks` > `profileDefaultNotes` > fallback,
 *    and protecting non-empty `enquiry.remarks` from legacy `preset.notes_template` overwrites.
 */

export const PENDING_PRICE_CUE_RE = /\b(?:awaited|tba|tbd|pending|on\s+request)\b/i;

export const COMPETING_OPTION_GROUP_RE = /^Option\s+[A-Z0-9]+/i;

export const DEFAULT_FALLBACK_QUOTATION_NOTES =
  'All prices are subject to availability at the time of firm order.';

export interface PendingCheckableItem {
  unit_price?: number | string | null;
  lead_time_note?: string | null;
  availability?: string | null;
  description?: string | null;
  item_name?: string | null;
  name?: string | null;
}

/**
 * Returns true when an AI-extracted item explicitly has `unit_price === 0`
 * or carries pending-pricing cues (`awaited`, `tba`, `tbd`, `pending`, `on request`)
 * in its lead time, description, or title.
 */
export function isPendingOrZeroPriceExtractedItem(item: PendingCheckableItem): boolean {
  if (item.unit_price !== undefined && item.unit_price !== null && item.unit_price !== '') {
    const numericPrice = Number(item.unit_price);
    if (Number.isFinite(numericPrice) && numericPrice === 0) {
      return true;
    }
  }
  const cueText = [
    item.lead_time_note,
    item.availability,
    item.description,
    item.item_name,
    item.name
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');
  return PENDING_PRICE_CUE_RE.test(cueText);
}

/**
 * Strict catalog matcher for AI-extracted enquiry line items (`EnquiryForm.applyExtractedData`).
 * - Blocks auto-linking whenever the item has explicit `unit_price === 0` or pending pricing cues
 *   so pending items never receive phantom catalog prices, brands, media, or scaling flags.
 * - Requires an explicit SKU or model_part_no match (never loose name/substring matching);
 *   name-only candidates are left for user-confirmed `catalogSmartMatch` suggestions.
 */
export function findSafeCatalogMatchForExtractedItem<
  T extends {
    id?: string;
    is_deleted?: boolean;
    sku?: string;
    model_part_no?: string;
    name?: string;
  }
>(
  item: PendingCheckableItem & {
    sku?: string | null;
    model_part_no?: string | null;
  },
  products: T[] | undefined | null
): T | undefined {
  if (!Array.isArray(products) || products.length === 0) return undefined;
  if (isPendingOrZeroPriceExtractedItem(item)) return undefined;

  const skuLower = String(item.sku || '').trim().toLowerCase();
  const modelLower = String(item.model_part_no || '').trim().toLowerCase();
  if (!skuLower && !modelLower) return undefined;

  return products.find((p) => {
    if (!p || p.is_deleted) return false;
    if (skuLower && p.sku && p.sku.trim().toLowerCase() === skuLower) return true;
    if (modelLower && p.model_part_no && p.model_part_no.trim().toLowerCase() === modelLower) {
      return true;
    }
    return false;
  });
}

/**
 * Strict catalog matcher for Quotation Studio hydration (`QuotationStudioModal`).
 * - Only links against `workspaceProducts` when the line item has an explicit `product_id`
 *   (or override) or `sku` link.
 * - Skips unlinked name-only backfill of `brand_make`, `model_part_no`, `country_of_origin`,
 *   `image_url`/media, and `scale_sub_components_with_parent`.
 */
export function findLinkedStudioCatalogProduct<
  T extends {
    id?: string;
    sku?: string;
  }
>(
  item: { product_id?: string | null; sku?: string | null },
  effectiveProductId: string | undefined,
  isExplicitlyUnlinked: boolean,
  workspaceProducts: T[] | undefined | null
): T | undefined {
  if (isExplicitlyUnlinked || !Array.isArray(workspaceProducts) || workspaceProducts.length === 0) {
    return undefined;
  }
  const linkedId = String(effectiveProductId || '').trim();
  const linkedSku = String(item.sku || '').trim().toLowerCase();
  if (!linkedId && !linkedSku) return undefined;

  return workspaceProducts.find(
    (p) =>
      (linkedId && p.id === linkedId) ||
      (linkedSku && p.sku && p.sku.trim().toLowerCase() === linkedSku)
  );
}

/**
 * Resolves whether a line item is optional.
 * Suppresses `is_optional` ONLY for competing lettered/numbered option groups (`Option A`, `Option 1`, etc.),
 * never for generic default/baseline strings (`Default / Included`, `Baseline`, `Included`),
 * so explicit `is_optional: true` always survives form hydration and Studio sync.
 */
export function resolveOptionalLineItemFlag(params: {
  effectiveOptionLabel?: string | null;
  explicitOptionalOverride?: boolean;
  compositeOverrideOptional?: boolean;
  itemIsOptional?: boolean;
}): boolean {
  if (typeof params.explicitOptionalOverride === 'boolean') {
    return params.explicitOptionalOverride;
  }
  if (typeof params.compositeOverrideOptional === 'boolean') {
    return params.compositeOverrideOptional;
  }
  const effectiveOptLabel = String(params.effectiveOptionLabel || '').trim();
  if (COMPETING_OPTION_GROUP_RE.test(effectiveOptLabel)) {
    return false;
  }
  return /optional|add-?on/i.test(effectiveOptLabel) || Boolean(params.itemIsOptional);
}

/**
 * Resolves initial quotation Important Notes / Custom Notes using strict precedence:
 * 1. `quoteCustomNotes` (explicitly saved on the quotation)
 * 2. `quoteAppliedTerms` (legacy quotation terms field)
 * 3. `enquiryRemarks` (RFQ-extracted NOTES, DEVIATIONS & EXCLUSIONS)
 * 4. `profileDefaultNotes` (workspace document profile default)
 * 5. `fallbackNotes` (standard boilerplate fallback)
 */
export function resolveInitialQuotationNotes(params: {
  quoteCustomNotes?: string | null;
  quoteAppliedTerms?: string | null;
  enquiryRemarks?: string | null;
  profileDefaultNotes?: string | null;
  fallbackNotes?: string;
}): string {
  const quoteNotes = String(params.quoteCustomNotes || '').trim();
  if (quoteNotes) return quoteNotes;

  const appliedTerms = String(params.quoteAppliedTerms || '').trim();
  if (appliedTerms) return appliedTerms;

  const enquiryRemarks = String(params.enquiryRemarks || '').trim();
  if (enquiryRemarks) return enquiryRemarks;

  const profileNotes = String(params.profileDefaultNotes || '').trim();
  if (profileNotes) return profileNotes;

  return params.fallbackNotes ?? DEFAULT_FALLBACK_QUOTATION_NOTES;
}

/**
 * Determines whether applying a workspace preset should preserve existing custom notes
 * instead of overwriting them with `preset.notes_template`.
 * Non-empty `enquiry.remarks` (RFQ exclusions/deviations) always protects custom notes
 * from being clobbered by a legacy preset template.
 */
export function shouldPreserveCustomNotesOnPresetApply(params: {
  isBaselineQuote: boolean;
  activeQuoteCustomNotes?: string | null;
  enquiryRemarks?: string | null;
}): boolean {
  if (String(params.enquiryRemarks || '').trim().length > 0) {
    return true;
  }
  if (!params.isBaselineQuote && String(params.activeQuoteCustomNotes || '').trim().length > 0) {
    return true;
  }
  return false;
}

/**
 * Resolves a quotation revision number while preserving explicit `0` (R0).
 * Only falls back (default `1`) when `rev` is undefined, null, NaN, or non-finite.
 */
export function resolveRevisionNumber(rev: unknown, fallback = 1): number {
  return typeof rev === 'number' && Number.isFinite(rev) ? rev : fallback;
}

