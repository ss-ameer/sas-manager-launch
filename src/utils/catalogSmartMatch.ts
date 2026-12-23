import { LineItem, Product, ProductAttribute, ProductSpecVariant } from '../types';
import { levenshteinDistance } from './fuzzyMatch';

export interface CatalogSmartMatchResult {
  product: Product;
  variant?: ProductSpecVariant;
  score: number;
  matchedLabel: string;
}

export interface NormalizedSpecProfile {
  wordTokens: Set<string>;
  specFamilies: Map<string, Set<string>>;
  inlineCodes: Set<string>;
  explicitCodes: Set<string>;
  brandTokens: Set<string>;
}

const GENERIC_FILLER_WORDS = new Set<string>([
  'the',
  'and',
  'for',
  'with',
  'without',
  'of',
  'in',
  'to',
  'a',
  'an',
  'by',
  'on',
  'at',
  'as',
  'per',
  'from',
  'into',
  'or',
  'nos',
  'no',
  'pcs',
  'pc',
  'set',
  'sets',
  'unit',
  'units',
  'lot',
  'item',
  'items',
  'custom',
  'standard',
  'std',
  'supply',
  'complete',
  'type',
  'model',
  'size',
  'grade',
  'series',
  'make',
  'brand',
  'origin',
  'other',
  'general',
  'equipment',
  'system',
  'systems',
  'assembly',
  'kit',
  'pack',
  'default',
  'included',
  'optional',
]);

const UNIT_FAMILY_MAP: Record<string, { family: string; canonicalUnit: string }> = {
  // Pressure
  bar: { family: 'pressure', canonicalUnit: 'bar' },
  psi: { family: 'pressure', canonicalUnit: 'psi' },
  kpa: { family: 'pressure', canonicalUnit: 'kpa' },
  mpa: { family: 'pressure', canonicalUnit: 'mpa' },
  // Power
  w: { family: 'power', canonicalUnit: 'w' },
  watt: { family: 'power', canonicalUnit: 'w' },
  watts: { family: 'power', canonicalUnit: 'w' },
  kw: { family: 'power', canonicalUnit: 'kw' },
  mw: { family: 'power', canonicalUnit: 'mw' },
  hp: { family: 'power', canonicalUnit: 'hp' },
  kva: { family: 'power', canonicalUnit: 'kva' },
  // Voltage
  v: { family: 'voltage', canonicalUnit: 'v' },
  volt: { family: 'voltage', canonicalUnit: 'v' },
  volts: { family: 'voltage', canonicalUnit: 'v' },
  vac: { family: 'voltage', canonicalUnit: 'vac' },
  vdc: { family: 'voltage', canonicalUnit: 'vdc' },
  // Current / Frequency
  a: { family: 'current', canonicalUnit: 'a' },
  amp: { family: 'current', canonicalUnit: 'a' },
  amps: { family: 'current', canonicalUnit: 'a' },
  hz: { family: 'frequency', canonicalUnit: 'hz' },
  // Length / Diameter
  mm: { family: 'length_mm', canonicalUnit: 'mm' },
  cm: { family: 'length_cm', canonicalUnit: 'cm' },
  ft: { family: 'length_ft', canonicalUnit: 'ft' },
  in: { family: 'size_in', canonicalUnit: 'in' },
  inch: { family: 'size_in', canonicalUnit: 'in' },
  inches: { family: 'size_in', canonicalUnit: 'in' },
  // Mass / Weight
  kg: { family: 'weight', canonicalUnit: 'kg' },
  kgs: { family: 'weight', canonicalUnit: 'kg' },
  g: { family: 'weight', canonicalUnit: 'g' },
  gm: { family: 'weight', canonicalUnit: 'g' },
  gms: { family: 'weight', canonicalUnit: 'g' },
  mg: { family: 'weight', canonicalUnit: 'mg' },
  lb: { family: 'weight', canonicalUnit: 'lb' },
  lbs: { family: 'weight', canonicalUnit: 'lb' },
  ton: { family: 'weight', canonicalUnit: 'ton' },
  tons: { family: 'weight', canonicalUnit: 'ton' },
  mt: { family: 'weight', canonicalUnit: 'ton' },
  // Volume
  l: { family: 'volume', canonicalUnit: 'l' },
  ltr: { family: 'volume', canonicalUnit: 'l' },
  ltrs: { family: 'volume', canonicalUnit: 'l' },
  liter: { family: 'volume', canonicalUnit: 'l' },
  liters: { family: 'volume', canonicalUnit: 'l' },
  litre: { family: 'volume', canonicalUnit: 'l' },
  litres: { family: 'volume', canonicalUnit: 'l' },
  ml: { family: 'volume', canonicalUnit: 'ml' },
  gal: { family: 'volume', canonicalUnit: 'gal' },
  // Flow
  lph: { family: 'flow', canonicalUnit: 'lph' },
  lpm: { family: 'flow', canonicalUnit: 'lpm' },
  lps: { family: 'flow', canonicalUnit: 'lps' },
  gpm: { family: 'flow', canonicalUnit: 'gpm' },
  usgpm: { family: 'flow', canonicalUnit: 'gpm' },
  m3h: { family: 'flow', canonicalUnit: 'm3h' },
  // Filtration / Temperature / Speed
  micron: { family: 'micron', canonicalUnit: 'micron' },
  microns: { family: 'micron', canonicalUnit: 'micron' },
  um: { family: 'micron', canonicalUnit: 'micron' },
  rpm: { family: 'speed', canonicalUnit: 'rpm' },
};

const KNOWN_UNIT_KEYS = new Set<string>(Object.keys(UNIT_FAMILY_MAP));

const UNIT_PATTERN_STR = Object.keys(UNIT_FAMILY_MAP)
  .sort((a, b) => b.length - a.length)
  .join('|');

const RATED_UNIT_REGEX = new RegExp(
  `\\b(\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN_STR})\\b`,
  'gi'
);

const DIMENSION_REGEX =
  /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*(?:"|''|(?:in|inch(?:es)?|mm|cm)\b)?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(?:"|''|(?:in|inch(?:es)?|mm|cm)\b)?(?:\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(?:"|''|(?:in|inch(?:es)?|mm|cm)\b)?)?(?![a-z0-9])/gi;

const INCH_QUOTE_REGEX = /(\d+(?:\.\d+)?)\s*(?:"|'')/g;
const DN_REGEX = /\bdn\s*[-]?\s*(\d+(?:\.\d+)?)\b/gi;
const FLOW_SLASH_REGEX = /\b(\d+(?:\.\d+)?)\s*(?:m3|m³)\s*\/\s*(?:hr|h)\b/gi;
const LITER_SLASH_REGEX = /\b(\d+(?:\.\d+)?)\s*l\s*\/\s*(h|hr|min|m|s|sec)\b/gi;

function normalizeNumericString(raw: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  return String(n);
}

function addSpec(map: Map<string, Set<string>>, family: string, value: string): void {
  let set = map.get(family);
  if (!set) {
    set = new Set<string>();
    map.set(family, set);
  }
  set.add(value);
}

function normalizeCompactCode(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function isLikelyIdentifierCode(token: string): boolean {
  if (!token || token.length < 3) return false;
  // Must contain both at least one letter and at least one digit
  if (!/[a-z]/.test(token) || !/\d/.test(token)) return false;
  // Exclude pure dimension patterns like 13x54
  if (/^\d+(?:\.\d+)?x\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)?$/.test(token)) return false;
  // Exclude pure numeric+unit tokens like 10bar, 500w, 25kg, 2.5in
  const unitMatch = token.match(/^(\d+(?:\.\d+)?)([a-z]+)$/);
  if (unitMatch && KNOWN_UNIT_KEYS.has(unitMatch[2])) return false;
  // Exclude DN sizes like dn50
  if (/^dn\d+$/.test(token)) return false;
  return true;
}

/**
 * Domain-agnostic normalizer for catalog and line-item text.
 * Canonicalizes dimensions (`13" x 54"` -> `13x54`), inches (`2.5"` -> `2.5in`),
 * and rated engineering/commercial units (`10 bar` -> `10bar`, `500 W` -> `500w`, `25 kg` -> `25kg`).
 */
export function normalizeCatalogText(raw: string): string {
  if (!raw) return '';
  let text = String(raw)
    .toLowerCase()
    .replace(/[″“”]/g, '"')
    .replace(/[′‘’]/g, "'")
    .replace(/[×]/g, 'x')
    .replace(/μm/g, 'um');

  // Flow slash notations (m³/hr -> m3h, l/h -> lph, l/min -> lpm, l/s -> lps)
  text = text.replace(FLOW_SLASH_REGEX, (_, num) => ` ${normalizeNumericString(num)}m3h `);
  text = text.replace(LITER_SLASH_REGEX, (_, num, unit) => {
    const u = String(unit).toLowerCase();
    const mapped = u.startsWith('h') ? 'lph' : u.startsWith('m') ? 'lpm' : 'lps';
    return ` ${normalizeNumericString(num)}${mapped} `;
  });

  // Dimensions (e.g. 13" x 54", 13x54, 48" x 72", 100 x 200 x 50)
  text = text.replace(DIMENSION_REGEX, (_, d1, d2, d3) => {
    const a = normalizeNumericString(d1);
    const b = normalizeNumericString(d2);
    if (d3) {
      return ` ${a}x${b}x${normalizeNumericString(d3)} `;
    }
    return ` ${a}x${b} `;
  });

  // Standalone inch quotes (e.g. 2.5" -> 2.5in)
  text = text.replace(INCH_QUOTE_REGEX, (_, num) => ` ${normalizeNumericString(num)}in `);

  // DN pipe/flange sizes (e.g. DN50 / DN 50 -> 50dn)
  text = text.replace(DN_REGEX, (_, num) => ` dn${normalizeNumericString(num)} `);

  // Generic rated units (e.g. 10 bar -> 10bar, 500 W -> 500w, 25 kg -> 25kg)
  text = text.replace(RATED_UNIT_REGEX, (_, num, rawUnit) => {
    const info = UNIT_FAMILY_MAP[String(rawUnit).toLowerCase()];
    if (!info) return `${num}${rawUnit}`;
    return ` ${normalizeNumericString(num)}${info.canonicalUnit} `;
  });

  // Strip punctuation except decimals inside numbers and hyphens between alphanumerics
  text = text
    .replace(/(?<![0-9])\.|\.(?![0-9])/g, ' ')
    .replace(/[^a-z0-9.\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

/**
 * Extracts normalized word tokens, structured spec families, inline identifier codes,
 * explicit SKU/model codes, and brand tokens from text + optional structured fields.
 */
export function extractNormalizedSpecProfile(input: {
  texts: Array<string | null | undefined>;
  explicitCodes?: Array<string | null | undefined>;
  brand?: string | null;
  attributes?: ProductAttribute[];
}): NormalizedSpecProfile {
  const wordTokens = new Set<string>();
  const specFamilies = new Map<string, Set<string>>();
  const inlineCodes = new Set<string>();
  const explicitCodes = new Set<string>();
  const brandTokens = new Set<string>();

  for (const codeRaw of input.explicitCodes || []) {
    const compact = normalizeCompactCode(codeRaw);
    if (compact.length >= 3) {
      explicitCodes.add(compact);
    }
  }

  if (input.brand) {
    const normBrand = normalizeCatalogText(input.brand);
    for (const tok of normBrand.split(/\s+/)) {
      const clean = tok.replace(/^-+|-+$/g, '');
      if (clean.length >= 2 && !GENERIC_FILLER_WORDS.has(clean)) {
        brandTokens.add(clean);
      }
    }
  }

  const allTextParts: string[] = [];
  for (const t of input.texts) {
    if (t && String(t).trim()) {
      allTextParts.push(String(t));
    }
  }
  if (Array.isArray(input.attributes)) {
    for (const attr of input.attributes) {
      const k = String(attr?.key || '').trim();
      const v = String(attr?.value ?? '').trim();
      if (k || v) {
        allTextParts.push(`${k} ${v}`);
      }
    }
  }

  const normalized = normalizeCatalogText(allTextParts.join(' '));
  const rawTokens = normalized ? normalized.split(/\s+/) : [];

  for (const rawTok of rawTokens) {
    const tok = rawTok.replace(/^-+|-+$/g, '');
    if (!tok) continue;

    // 1. Dimension spec token (e.g. 13x54, 14x65, 10x20x30)
    if (/^\d+(?:\.\d+)?x\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)?$/.test(tok)) {
      addSpec(specFamilies, 'dim', tok);
      continue;
    }

    // 2. DN nominal diameter token (e.g. dn50)
    const dnMatch = tok.match(/^dn(\d+(?:\.\d+)?)$/);
    if (dnMatch) {
      addSpec(specFamilies, 'length_mm', `${dnMatch[1]}mm`);
      continue;
    }

    // 3. Rated unit spec token (e.g. 10bar, 500w, 25kg, 2.5in, 240v, 50mm)
    const ratedMatch = tok.match(/^(\d+(?:\.\d+)?)([a-z]+)$/);
    if (ratedMatch) {
      const unitInfo = UNIT_FAMILY_MAP[ratedMatch[2]];
      if (unitInfo) {
        const canonVal = `${normalizeNumericString(ratedMatch[1])}${unitInfo.canonicalUnit}`;
        addSpec(specFamilies, unitInfo.family, canonVal);
        continue;
      }
    }

    // 4. Hyphenated or compact alphanumeric model/part code (e.g. AV-9150 -> av9150, AKL800NHP1000)
    const compactTok = tok.replace(/-/g, '');
    if (isLikelyIdentifierCode(compactTok)) {
      inlineCodes.add(compactTok);
      // Also split hyphenated pieces into words if alpha-only prefix is meaningful (>= 3 chars)
      if (tok.includes('-')) {
        for (const sub of tok.split('-')) {
          if (sub.length >= 3 && /^[a-z]+$/.test(sub) && !GENERIC_FILLER_WORDS.has(sub)) {
            wordTokens.add(sub);
          }
        }
      }
      continue;
    }

    // 5. Meaningful descriptive/brand word token (skip bare numbers & single-char noise)
    if (/^\d+(?:\.\d+)?$/.test(compactTok)) continue;
    if (compactTok.length < 2) continue;
    if (GENERIC_FILLER_WORDS.has(compactTok)) continue;
    wordTokens.add(compactTok);
  }

  return {
    wordTokens,
    specFamilies,
    inlineCodes,
    explicitCodes,
    brandTokens,
  };
}

function countTotalSpecs(specFamilies: Map<string, Set<string>>): number {
  let count = 0;
  specFamilies.forEach((s) => {
    count += s.size;
  });
  return count;
}

function extractLeadingAlphaPrefix(code: string): string {
  const m = code.match(/^([a-z]{2,})/);
  return m ? m[1] : '';
}

function scoreProfilePair(
  itemProfile: NormalizedSpecProfile,
  candProfile: NormalizedSpecProfile
): number {
  let score = 0;
  let hasCodeMatch = false;
  let matchedSpecFamiliesCount = 0;
  let conflictingSpecFamiliesCount = 0;

  // -------------------------------------------------------------------------
  // 1. Explicit SKU / Model / Part Code Matching
  // -------------------------------------------------------------------------
  const itemAllCodes = new Set<string>([
    ...itemProfile.explicitCodes,
    ...itemProfile.inlineCodes,
  ]);
  const candAllCodes = new Set<string>([
    ...candProfile.explicitCodes,
    ...candProfile.inlineCodes,
  ]);

  let exactExplicitCodeHit = false;
  let exactInlineCodeHit = false;
  let fuzzyCodeHit = false;

  for (const ic of itemAllCodes) {
    if (candProfile.explicitCodes.has(ic)) {
      exactExplicitCodeHit = true;
      break;
    }
    if (candProfile.inlineCodes.has(ic)) {
      exactInlineCodeHit = true;
    }
  }

  if (!exactExplicitCodeHit && !exactInlineCodeHit && itemAllCodes.size > 0 && candAllCodes.size > 0) {
    // Check substring containment for long codes (>= 6 chars) or 1-edit Levenshtein (>= 6 chars)
    for (const ic of itemAllCodes) {
      if (ic.length < 6) continue;
      for (const cc of candAllCodes) {
        if (cc.length < 6) continue;
        if (cc.includes(ic) || ic.includes(cc)) {
          exactInlineCodeHit = true;
          break;
        }
        if (Math.abs(ic.length - cc.length) <= 1 && levenshteinDistance(ic, cc) === 1) {
          fuzzyCodeHit = true;
        }
      }
      if (exactInlineCodeHit) break;
    }
  }

  if (exactExplicitCodeHit) {
    score += 82;
    hasCodeMatch = true;
  } else if (exactInlineCodeHit) {
    score += 65;
    hasCodeMatch = true;
  } else if (fuzzyCodeHit) {
    score += 42;
    hasCodeMatch = true;
  } else if (itemProfile.explicitCodes.size > 0 && candProfile.explicitCodes.size > 0) {
    // Both explicitly specify a SKU/model and none matched — penalize conflicting model numbers
    score -= 32;
  } else if (itemAllCodes.size > 0 && candAllCodes.size > 0) {
    // Detect same-family conflicting model codes (e.g., WS2 vs WS3, AKL603 vs AKL800)
    let hasSamePrefixConflict = false;
    for (const ic of itemAllCodes) {
      const ip = extractLeadingAlphaPrefix(ic);
      if (!ip) continue;
      for (const cc of candAllCodes) {
        const cp = extractLeadingAlphaPrefix(cc);
        if (cp && cp === ip && ic !== cc) {
          hasSamePrefixConflict = true;
          break;
        }
      }
      if (hasSamePrefixConflict) break;
    }
    if (hasSamePrefixConflict) {
      score -= 35;
    }
  }

  // -------------------------------------------------------------------------
  // 2. Domain-Agnostic Spec Family Overlap & Conflicting Spec Penalty
  // -------------------------------------------------------------------------
  const allFamilies = new Set<string>([
    ...itemProfile.specFamilies.keys(),
    ...candProfile.specFamilies.keys(),
  ]);

  for (const family of allFamilies) {
    const itemSet = itemProfile.specFamilies.get(family);
    const candSet = candProfile.specFamilies.get(family);

    // One-sided spec token rule: if only one side specifies this family, no penalty
    if (!itemSet || itemSet.size === 0 || !candSet || candSet.size === 0) {
      continue;
    }

    let overlap = 0;
    itemSet.forEach((v) => {
      if (candSet.has(v)) overlap += 1;
    });

    if (overlap > 0) {
      matchedSpecFamiliesCount += 1;
      const baseBoost = family === 'dim' ? 28 : 22;
      const fullCoverageBonus = overlap === itemSet.size ? 4 : 0;
      score += baseBoost + fullCoverageBonus;
    } else {
      // Both sides explicitly declare a spec in the same family and they DO NOT overlap
      // (e.g. 13x54 vs 14x65, 6bar vs 10bar, 500w vs 1200w)
      conflictingSpecFamiliesCount += 1;
      score -= family === 'dim' ? 52 : 46;
    }
  }

  // -------------------------------------------------------------------------
  // 3. Descriptive Word & Brand Overlap
  // -------------------------------------------------------------------------
  const itemWords = Array.from(itemProfile.wordTokens);
  const candWords = Array.from(candProfile.wordTokens);

  if (itemWords.length > 0 && candWords.length > 0) {
    let matchedItemWeight = 0;
    let exactOrNearMatches = 0;

    for (const iw of itemWords) {
      if (candProfile.wordTokens.has(iw)) {
        matchedItemWeight += 1.0;
        exactOrNearMatches += 1;
        continue;
      }
      // Tight typo / plural tolerance for longer words (>= 5 chars)
      if (iw.length >= 5) {
        let bestWordSim = 0;
        for (const cw of candWords) {
          if (cw.length < 5) continue;
          if (Math.abs(iw.length - cw.length) <= 1 && levenshteinDistance(iw, cw) === 1) {
            bestWordSim = 0.85;
            break;
          }
        }
        if (bestWordSim > 0) {
          matchedItemWeight += bestWordSim;
          exactOrNearMatches += 1;
        }
      }
    }

    if (exactOrNearMatches > 0) {
      let matchedCandCount = 0;
      for (const cw of candWords) {
        if (itemProfile.wordTokens.has(cw)) {
          matchedCandCount += 1;
          continue;
        }
        if (cw.length >= 5) {
          const near = itemWords.some(
            (iw) => iw.length >= 5 && Math.abs(iw.length - cw.length) <= 1 && levenshteinDistance(iw, cw) === 1
          );
          if (near) matchedCandCount += 1;
        }
      }

      const recallItem = matchedItemWeight / itemWords.length;
      const recallCand = matchedCandCount / candWords.length;
      const f1 = recallItem + recallCand > 0 ? (2 * recallItem * recallCand) / (recallItem + recallCand) : 0;

      // Blend F1 and item recall so descriptive parent+variant names with extra specs still match cleanly
      const blendedWordSim = f1 * 0.65 + recallItem * 0.35;
      let wordScore = blendedWordSim * 52;

      // Single-word overlap without any code/spec reinforcement must never cross threshold alone
      if (exactOrNearMatches < 2 && !hasCodeMatch && matchedSpecFamiliesCount === 0) {
        wordScore = Math.min(wordScore, 34);
      }

      score += wordScore;
    }
  }

  // Brand overlap bonus (either explicit brand match or brand token present in item text)
  if (candProfile.brandTokens.size > 0) {
    let brandHit = false;
    candProfile.brandTokens.forEach((bt) => {
      if (itemProfile.brandTokens.has(bt) || itemProfile.wordTokens.has(bt)) {
        brandHit = true;
      }
    });
    if (brandHit) {
      score += 10;
    }
  }

  // Hard guard: if any spec family conflicted and there was NO exact explicit SKU/model match,
  // cap score well below the 60 suggestion threshold so wrong size/rating is never suggested.
  if (conflictingSpecFamiliesCount > 0 && !exactExplicitCodeHit) {
    score = Math.min(score, 45);
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

function resolveProductWithParentMedia(
  product: Product,
  productById: Map<string, Product>
): { resolved: Product; parent?: Product } {
  const parentId = (product as any).parent_product_id || product.variant_parent_id || null;
  if (!parentId || parentId === product.id) {
    return { resolved: product };
  }
  const parent = productById.get(parentId);
  if (!parent || parent.is_deleted) {
    return { resolved: product };
  }

  // Inherit missing descriptive/media fields from parent (pure, without mutating original)
  const mergedAttrs: ProductAttribute[] = [];
  const seenKeys = new Set<string>();
  for (const attr of product.attributes || []) {
    const k = String(attr?.key || '').trim().toLowerCase();
    if (k) seenKeys.add(k);
    mergedAttrs.push(attr);
  }
  for (const attr of parent.attributes || []) {
    const k = String(attr?.key || '').trim().toLowerCase();
    if (k && !seenKeys.has(k)) {
      seenKeys.add(k);
      mergedAttrs.push(attr);
    }
  }

  const resolved: Product = {
    ...product,
    brand_make: product.brand_make?.trim() ? product.brand_make : parent.brand_make,
    image_url: product.image_url?.trim() ? product.image_url : parent.image_url,
    secondary_image_url: product.secondary_image_url?.trim()
      ? product.secondary_image_url
      : parent.secondary_image_url,
    image_caption: product.image_caption?.trim() ? product.image_caption : parent.image_caption,
    secondary_image_caption: product.secondary_image_caption?.trim()
      ? product.secondary_image_caption
      : parent.secondary_image_caption,
    image_adjustments: product.image_adjustments || parent.image_adjustments,
    datasheet_attachment: product.datasheet_attachment?.url
      ? product.datasheet_attachment
      : parent.datasheet_attachment || product.datasheet_attachment,
    attributes: mergedAttrs,
  };
  return { resolved, parent };
}

function buildMatchedLabel(product: Product, parent?: Product, inlineVariant?: ProductSpecVariant): string {
  const baseName = String(product.name || product.product_type || product.sku || 'Catalog Item').trim();
  if (inlineVariant) {
    const vName = String(inlineVariant.variant_name || inlineVariant.sku || '').trim();
    return vName ? `${baseName} — ${vName}` : baseName;
  }
  const variantLabel = String((product as any).variant_label || '').trim();
  if (variantLabel) {
    const parentName = String(parent?.name || baseName).trim();
    if (parentName.toLowerCase().includes(variantLabel.toLowerCase())) {
      return parentName;
    }
    return `${parentName} — ${variantLabel}`;
  }
  return baseName;
}

export const CATALOG_SMART_MATCH_THRESHOLD = 60;

/**
 * Pure client-side catalog matcher operating strictly in-memory against `products[]`.
 * Scores standalone products, child variant products (`variant_parent_id`), and inline
 * `spec_variants` / `variants`, returning the highest-scoring match when `score >= 60`.
 */
export function findBestCatalogMatchForLineItem(
  item: Partial<LineItem> | null | undefined,
  products: Product[] | null | undefined
): CatalogSmartMatchResult | null {
  if (!item || !Array.isArray(products) || products.length === 0) {
    return null;
  }

  // Never suggest catalog SKUs for charges, services, or discounts
  if (item.item_type === 'charge' || item.item_type === 'discount') {
    return null;
  }

  const itemProfile = extractNormalizedSpecProfile({
    texts: [
      item.item_name,
      item.description,
      item.variant_name,
      item.brand_make,
      item.model_part_no,
      item.part_no,
      item.sku,
      item.product_sku,
      item.product_type && item.product_type !== 'Other' && item.product_type !== 'Custom'
        ? item.product_type
        : undefined,
    ],
    explicitCodes: [item.sku, item.product_sku, item.model_part_no, item.part_no],
    brand: item.brand_make,
    attributes: item.attributes,
  });

  // Minimum Signal Guard: require >= 2 meaningful tokens OR >= 1 exact SKU/model/spec token
  const totalItemSpecs = countTotalSpecs(itemProfile.specFamilies);
  const hasExplicitOrSpecSignal =
    itemProfile.explicitCodes.size > 0 ||
    itemProfile.inlineCodes.size > 0 ||
    totalItemSpecs > 0;
  const meaningfulTokenCount =
    itemProfile.wordTokens.size + totalItemSpecs + itemProfile.inlineCodes.size + itemProfile.explicitCodes.size;

  if (meaningfulTokenCount < 2 && !hasExplicitOrSpecSignal) {
    return null;
  }

  const activeProducts = products.filter((p) => p && !p.is_deleted);
  if (activeProducts.length === 0) return null;

  const productById = new Map<string, Product>();
  const parentIdsWithChildren = new Set<string>();
  for (const p of activeProducts) {
    if (p.id) productById.set(p.id, p);
    const parentId = (p as any).parent_product_id || p.variant_parent_id;
    if (parentId && parentId !== p.id) {
      parentIdsWithChildren.add(parentId);
    }
  }

  let best: (CatalogSmartMatchResult & { isSpecificVariant: boolean; specCount: number }) | null = null;

  const considerCandidate = (
    product: Product,
    candProfile: NormalizedSpecProfile,
    matchedLabel: string,
    isSpecificVariant: boolean,
    inlineVariant?: ProductSpecVariant
  ) => {
    const score = scoreProfilePair(itemProfile, candProfile);
    if (score < CATALOG_SMART_MATCH_THRESHOLD) return;

    const specCount = countTotalSpecs(candProfile.specFamilies) + candProfile.explicitCodes.size;
    if (
      !best ||
      score > best.score ||
      (score === best.score && isSpecificVariant && !best.isSpecificVariant) ||
      (score === best.score && isSpecificVariant === best.isSpecificVariant && specCount > best.specCount)
    ) {
      best = {
        product,
        ...(inlineVariant ? { variant: inlineVariant } : {}),
        score,
        matchedLabel,
        isSpecificVariant,
        specCount,
      };
    }
  };

  for (const rawProd of activeProducts) {
    const { resolved, parent } = resolveProductWithParentMedia(rawProd, productById);
    const variantLabel = String((rawProd as any).variant_label || '').trim();
    const isChildVariant = Boolean(parent);

    // Build candidate profile for this product (standalone, parent, or child variant product)
    const prodProfile = extractNormalizedSpecProfile({
      texts: [
        parent?.name,
        resolved.name,
        variantLabel,
        resolved.description,
        resolved.brand_make || resolved.brand,
        resolved.model_part_no,
        resolved.part_no,
        resolved.sku,
        resolved.product_code,
        resolved.product_type && resolved.product_type !== 'Other' && resolved.product_type !== 'Custom'
          ? resolved.product_type
          : undefined,
      ],
      explicitCodes: [resolved.sku, resolved.model_part_no, resolved.part_no, resolved.product_code],
      brand: resolved.brand_make || resolved.brand,
      attributes: resolved.attributes,
    });

    const hasInlineVariants =
      (Array.isArray(rawProd.spec_variants) && rawProd.spec_variants.length > 0) ||
      (Array.isArray(rawProd.variants) && rawProd.variants.length > 0);
    const isParentWithVariants = Boolean(rawProd.id && parentIdsWithChildren.has(rawProd.id)) || hasInlineVariants;

    considerCandidate(
      resolved,
      prodProfile,
      buildMatchedLabel(resolved, parent),
      isChildVariant && !isParentWithVariants
    );

    // Also score each inline spec_variant / variant entry under this product
    if (hasInlineVariants) {
      const seenVariantIds = new Set<string>();
      const inlineList: ProductSpecVariant[] = [];
      for (const v of [...(rawProd.spec_variants || []), ...(rawProd.variants || [])]) {
        if (!v || !v.id || seenVariantIds.has(v.id)) continue;
        seenVariantIds.add(v.id);
        inlineList.push(v);
      }

      for (const variant of inlineList) {
        const mergedVariantAttrs: ProductAttribute[] = [];
        const seenAttrKeys = new Set<string>();
        for (const a of variant.attributes || []) {
          const k = String(a?.key || '').trim().toLowerCase();
          if (k) seenAttrKeys.add(k);
          mergedVariantAttrs.push(a);
        }
        for (const a of resolved.attributes || []) {
          const k = String(a?.key || '').trim().toLowerCase();
          if (k && !seenAttrKeys.has(k)) {
            seenAttrKeys.add(k);
            mergedVariantAttrs.push(a);
          }
        }

        const variantProfile = extractNormalizedSpecProfile({
          texts: [
            resolved.name,
            variant.variant_name,
            variant.description,
            resolved.description,
            resolved.brand_make || resolved.brand,
            variant.model_part_no,
            resolved.model_part_no,
            variant.sku,
            resolved.sku,
            resolved.product_type && resolved.product_type !== 'Other' && resolved.product_type !== 'Custom'
              ? resolved.product_type
              : undefined,
          ],
          explicitCodes: [variant.sku, variant.model_part_no, resolved.sku, resolved.model_part_no],
          brand: resolved.brand_make || resolved.brand,
          attributes: mergedVariantAttrs,
        });

        considerCandidate(
          resolved,
          variantProfile,
          buildMatchedLabel(resolved, parent, variant),
          true,
          variant
        );
      }
    }
  }

  if (!best) return null;
  return {
    product: best.product,
    ...(best.variant ? { variant: best.variant } : {}),
    score: best.score,
    matchedLabel: best.matchedLabel,
  };
}

/**
 * Builds a STRICTLY NON-DESTRUCTIVE patch linking ONLY catalog identity (`product_id`, `sku`,
 * `product_sku`, optional `variant_id`/`variant_name`) and MISSING media fields
 * (`image_url`, `secondary_image_url`, `image_caption`, `secondary_image_caption`,
 * `image_adjustments`, `datasheet_attachment`).
 *
 * Guarantees commercial & technical fields (`unit_price`, `cost_price`, `total_price`,
 * `quantity`, `unit`, `item_name`, `description`, `attributes`, `sub_components`,
 * `scale_sub_components_with_parent`, `brand_make`, `lead_time_note`) are 100% untouched.
 */
export function buildStrictSkuAndPhotoPatch(
  existingItem: Partial<LineItem>,
  matchedProduct: Product,
  matchedVariant?: ProductSpecVariant,
  allProducts?: Product[]
): Partial<LineItem> {
  let effectiveProduct = matchedProduct;
  if (Array.isArray(allProducts) && allProducts.length > 0) {
    const byId = new Map<string, Product>();
    for (const p of allProducts) {
      if (p?.id) byId.set(p.id, p);
    }
    effectiveProduct = resolveProductWithParentMedia(matchedProduct, byId).resolved;
  }

  const patch: Partial<LineItem> = {};

  // 1. Identity fields ONLY
  if (effectiveProduct.id) {
    patch.product_id = effectiveProduct.id;
  }

  const resolvedSku = String(matchedVariant?.sku || effectiveProduct.sku || '').trim();
  if (resolvedSku) {
    patch.sku = resolvedSku;
    patch.product_sku = resolvedSku;
  }

  if (matchedVariant?.id) {
    patch.variant_id = matchedVariant.id;
    if (matchedVariant.variant_name?.trim()) {
      patch.variant_name = matchedVariant.variant_name.trim();
    }
  }

  // 2. Missing media ONLY — never overwrite existing media on existingItem
  const candidateImageUrl = String(matchedVariant?.image_url || effectiveProduct.image_url || '').trim();
  if (!String(existingItem?.image_url || '').trim() && candidateImageUrl) {
    patch.image_url = candidateImageUrl;
  }

  const candidateSecondaryImage = String(effectiveProduct.secondary_image_url || '').trim();
  if (!String(existingItem?.secondary_image_url || '').trim() && candidateSecondaryImage) {
    patch.secondary_image_url = candidateSecondaryImage;
  }

  const candidateImageCaption = String(effectiveProduct.image_caption || '').trim();
  if (!String(existingItem?.image_caption || '').trim() && candidateImageCaption) {
    patch.image_caption = candidateImageCaption;
  }

  const candidateSecondaryCaption = String(effectiveProduct.secondary_image_caption || '').trim();
  if (!String(existingItem?.secondary_image_caption || '').trim() && candidateSecondaryCaption) {
    patch.secondary_image_caption = candidateSecondaryCaption;
  }

  if (!existingItem?.image_adjustments && effectiveProduct.image_adjustments) {
    patch.image_adjustments = effectiveProduct.image_adjustments;
  }

  if (!existingItem?.datasheet_attachment?.url && effectiveProduct.datasheet_attachment?.url) {
    patch.datasheet_attachment = effectiveProduct.datasheet_attachment;
  }

  return patch;
}
