import type { QuotationOptionDisplayMode } from '../types';

export interface SectionableLineItem {
  section?: string;
  item_name?: string;
  description?: string;
  total_price?: number;
  line_total?: number;
  quantity?: number;
  unit_price?: number;
  is_optional?: boolean;
  isCompositeContinuation?: boolean;
  option?: string;
  option_group?: string;
  option_designation?: string;
  item_type?: string;
  classification?: string;
}

export interface SectionSubtotalEntry {
  /** 1-based part number in order of first appearance (1, 2, 3...) */
  partNumber: number;
  /** Clean display label (e.g. "550 CMD SWRO", "80 CMD BWRO") */
  label: string;
  /** Normalized lowercase lookup key */
  key: string;
  /** Net section subtotal rounded to 2 decimal places (integer-fils exact) */
  subtotal: number;
  /** Count of active non-continuation items contributing to this section */
  itemCount: number;
}

export interface MultiPartSectionsSummary {
  /** Active ONLY when 2 or more distinct non-empty sections are present */
  isMultiPart: boolean;
  /** Ordered per-section subtotals (empty when isMultiPart is false) */
  sections: SectionSubtotalEntry[];
  /** Lookup map from normalized section key -> 1-based partNumber */
  partNumberByKey: Record<string, number>;
  /** Exact sum of all active line items (equals sum of section subtotals to the cent) */
  combinedSubtotal: number;
}

const LEADING_BRACKET_TAG_RE = /^\s*\[([^\[\]]{1,120})\]/;
const WRAPPED_BRACKET_RE = /^\s*\[([^\[\]]{1,120})\]\s*$/;
const OPTIONAL_BRACKET_TAG_RE =
  /^(?:opt\.?|optional(?:\s*\/\s*add-?on)?|add-?on|elective|recommended\s+spares?)$/i;
const FALLBACK_UNTAGGED_SECTION_LABEL = 'General / Other Scope';
const FALLBACK_UNTAGGED_SECTION_KEY = '__untagged_general_scope__';

/**
 * Returns true ONLY for competing named commercial option groups (e.g. "Option A",
 * "Option B", "Option 1", "Option-A", "Option B — Premium") and strictly FALSE for
 * standalone optional/add-on tags ("Optional", "Optional / Add-On", "Add-On", "Default / Included").
 */
export function isNamedOptionGroup(rawOpt?: string | null): boolean {
  const opt = String(rawOpt || '').trim();
  if (!opt) return false;
  const lower = opt.toLowerCase();
  if (
    lower.startsWith('optional') ||
    lower.includes('optional') ||
    lower.includes('add-on') ||
    lower === 'default / included' ||
    lower === 'baseline / all'
  ) {
    return false;
  }
  return /^option(?:\s+|-|#)?(?:[a-z](?:\b|[\s\-–—:(\/])|[0-9]+(?:\b|[\s\-–—:(\/]))/i.test(opt);
}

function roundCurrency(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Math.sign(val || 1) * Number.EPSILON) * 100) / 100;
}

/**
 * Resolves a line item's clean section/part label:
 * 1. Explicit `item.section?.trim()` (unwrapping optional surrounding `[...]` brackets)
 * 2. Fallback to a leading `[Section Name]` tag on `item.item_name` or `item.description`
 *    (ignoring optional item markers like `[Opt]`, `[Optional]`, `[Add-On]`)
 * Returns `""` when no section label is present.
 */
export function resolveLineItemSectionLabel(
  item?: Pick<SectionableLineItem, 'section' | 'item_name' | 'description'> | null
): string {
  if (!item) return '';

  const explicit = typeof item.section === 'string' ? item.section.trim() : '';
  if (explicit) {
    const wrappedMatch = explicit.match(WRAPPED_BRACKET_RE);
    const cleaned = (wrappedMatch ? wrappedMatch[1] : explicit).trim();
    if (cleaned && !OPTIONAL_BRACKET_TAG_RE.test(cleaned)) {
      return cleaned;
    }
  }

  const name = typeof item.item_name === 'string' ? item.item_name : '';
  if (name) {
    const nameMatch = name.match(LEADING_BRACKET_TAG_RE);
    const candidate = nameMatch ? nameMatch[1].trim() : '';
    if (candidate && !OPTIONAL_BRACKET_TAG_RE.test(candidate)) {
      return candidate;
    }
  }

  const desc = typeof item.description === 'string' ? item.description : '';
  if (desc) {
    const descMatch = desc.match(LEADING_BRACKET_TAG_RE);
    const candidate = descMatch ? descMatch[1].trim() : '';
    if (candidate && !OPTIONAL_BRACKET_TAG_RE.test(candidate)) {
      return candidate;
    }
  }

  return '';
}

/**
 * Filters line items using the exact same baseline/option/optional rules as
 * `QuotationRepository.calculateTotals` so section subtotals sum identically to
 * the quotation subtotal.
 */
function filterItemsForSubtotalParity<T extends SectionableLineItem>(
  lineItems: T[],
  optionDisplayMode?: QuotationOptionDisplayMode
): T[] {
  const allItems = lineItems.filter((it) => Boolean(it) && !it.isCompositeContinuation);

  const isStrictlyOptionalItem = (item: T) => {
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

  if (
    filteredItems.length === 0 &&
    allItems.length > 0 &&
    optionDisplayMode !== 'option_a_only' &&
    optionDisplayMode !== 'option_b_only' &&
    optionDisplayMode !== 'option_c_only'
  ) {
    const optionBItems = allItems.filter((item) => {
      const opt = String(item.option || item.option_group || item.option_designation || '').trim();
      return (
        !isStrictlyOptionalItem(item) &&
        (/^option\s*b\b/i.test(opt) || /^option\s*2\b/i.test(opt))
      );
    });
    if (optionBItems.length > 0) {
      filteredItems = optionBItems;
    } else {
      const optionCItems = allItems.filter((item) => {
        const opt = String(item.option || item.option_group || item.option_designation || '').trim();
        return (
          !isStrictlyOptionalItem(item) &&
          (/^option\s*c\b/i.test(opt) || /^option\s*3\b/i.test(opt))
        );
      });
      if (optionCItems.length > 0) {
        filteredItems = optionCItems;
      }
    }
  }

  return filteredItems;
}

function computeSignedLineFils(item: SectionableLineItem): number {
  const rawLineTotal =
    item.total_price !== undefined && item.total_price !== null
      ? Number(item.total_price) || 0
      : item.line_total !== undefined && item.line_total !== null
      ? Number(item.line_total) || 0
      : (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
  const isDiscount =
    item.item_type === 'discount' || item.classification === 'Discount / Rebate';
  const signedLineTotal = isDiscount ? -Math.abs(rawLineTotal) : rawLineTotal;
  return Math.round((signedLineTotal + Math.sign(signedLineTotal || 1) * Number.EPSILON) * 100);
}

/**
 * Pure multi-part quotation section grouping & subtotal engine.
 *
 * - Resolves each item's section from `item.section?.trim()` or leading `[Section]` tag on
 *   `item.item_name` / `item.description`.
 * - Activates multi-part mode (`isMultiPart: true`) ONLY when 2 or more distinct non-empty
 *   sections exist on the quotation.
 * - Accumulates in integer subunits (fils) using the exact same signed-line math as
 *   `QuotationRepository.calculateTotals` so `sum(sectionSubtotals) === combinedSubtotal`
 *   always holds to the exact cent.
 */
export function computeSectionSubtotals(
  items?: SectionableLineItem[] | null,
  optionDisplayMode?: QuotationOptionDisplayMode
): MultiPartSectionsSummary {
  const raw = Array.isArray(items) ? items : [];
  const activeItems = filterItemsForSubtotalParity(raw, optionDisplayMode);

  // Detect distinct non-empty section labels across all non-continuation items (including active scope)
  const distinctNonEmptyKeys = new Set<string>();
  for (const item of activeItems) {
    const label = resolveLineItemSectionLabel(item);
    if (label) {
      distinctNonEmptyKeys.add(label.toLowerCase());
    }
  }

  const totalFils = activeItems.reduce((sum, item) => sum + computeSignedLineFils(item), 0);
  const combinedSubtotal = roundCurrency(totalFils / 100);

  if (distinctNonEmptyKeys.size < 2) {
    return {
      isMultiPart: false,
      sections: [],
      partNumberByKey: {},
      combinedSubtotal
    };
  }

  // Group in order of first appearance using integer fils accumulation
  const buckets = new Map<
    string,
    { label: string; fils: number; itemCount: number; isFallback: boolean }
  >();

  for (const item of activeItems) {
    const resolved = resolveLineItemSectionLabel(item);
    const key = resolved ? resolved.toLowerCase() : FALLBACK_UNTAGGED_SECTION_KEY;
    const label = resolved || FALLBACK_UNTAGGED_SECTION_LABEL;
    const existing = buckets.get(key);
    const lineFils = computeSignedLineFils(item);
    if (existing) {
      existing.fils += lineFils;
      existing.itemCount += 1;
    } else {
      buckets.set(key, {
        label,
        fils: lineFils,
        itemCount: 1,
        isFallback: !resolved
      });
    }
  }

  const sections: SectionSubtotalEntry[] = [];
  const partNumberByKey: Record<string, number> = {};
  let nextPartNumber = 1;

  for (const [key, bucket] of buckets.entries()) {
    const partNumber = bucket.isFallback ? 0 : nextPartNumber++;
    partNumberByKey[key] = partNumber;
    sections.push({
      partNumber,
      label: bucket.label,
      key,
      subtotal: roundCurrency(bucket.fils / 100),
      itemCount: bucket.itemCount
    });
  }

  return {
    isMultiPart: true,
    sections,
    partNumberByKey,
    combinedSubtotal
  };
}

/**
 * Resolves the section header descriptor for a given item row inside a multi-part table,
 * returning `null` when multi-part mode is inactive or when the section has not changed
 * compared to the previous non-continuation item.
 */
export function resolveSectionHeaderForItem(
  currentItem: SectionableLineItem,
  previousItem: SectionableLineItem | null | undefined,
  summary: MultiPartSectionsSummary
): { partNumber: number; label: string; key: string } | null {
  if (!summary.isMultiPart || !currentItem || currentItem.isCompositeContinuation) {
    return null;
  }

  const currLabel = resolveLineItemSectionLabel(currentItem);
  const currKey = currLabel ? currLabel.toLowerCase() : FALLBACK_UNTAGGED_SECTION_KEY;

  if (previousItem && !previousItem.isCompositeContinuation) {
    const prevLabel = resolveLineItemSectionLabel(previousItem);
    const prevKey = prevLabel ? prevLabel.toLowerCase() : FALLBACK_UNTAGGED_SECTION_KEY;
    if (prevKey === currKey) {
      return null;
    }
  }

  const matched = summary.sections.find((s) => s.key === currKey);
  if (matched) {
    return { partNumber: matched.partNumber, label: matched.label, key: matched.key };
  }

  // Fallback for an optional item that has a section tag not in the baseline subtotal summary
  if (currLabel) {
    return {
      partNumber: summary.partNumberByKey[currKey] || 0,
      label: currLabel,
      key: currKey
    };
  }

  return {
    partNumber: 0,
    label: FALLBACK_UNTAGGED_SECTION_LABEL,
    key: FALLBACK_UNTAGGED_SECTION_KEY
  };
}

/**
 * Estimates the vertical height (in mm) of a rendered multi-part `PART N: <label>`
 * section divider row inside the A4 quotation table so auto-pagination accounts for
 * section headers and prevents orphaned headers or bottom-row clipping.
 */
export function estimateSectionHeaderHeightMm(
  sectionHeader: { partNumber: number; label: string } | null | undefined,
  fontScaleMultiplier: number = 1.0
): number {
  if (!sectionHeader) return 0;
  const safeScale =
    Number.isFinite(fontScaleMultiplier) && fontScaleMultiplier > 0
      ? fontScaleMultiplier
      : 1.0;
  const displayText =
    sectionHeader.partNumber > 0
      ? `PART ${sectionHeader.partNumber}: ${sectionHeader.label || ''}`
      : String(sectionHeader.label || '');
  const trimmed = displayText.trim();
  const charsPerLine = Math.max(36, Math.floor(72 / safeScale));
  const lines = trimmed
    ? trimmed
        .split(/\r?\n/)
        .reduce(
          (sum, seg) => sum + Math.max(1, Math.ceil(seg.trim().length / charsPerLine)),
          0
        )
    : 1;
  // Base vertical cell padding (py-1.5) + top/bottom borders (~4.3mm) + uppercase line height
  return Number((4.3 + lines * 4.2 * safeScale).toFixed(2));
}

