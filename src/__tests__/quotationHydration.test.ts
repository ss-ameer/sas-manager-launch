import assert from 'node:assert/strict';
import {
  isPendingOrZeroPriceExtractedItem,
  findSafeCatalogMatchForExtractedItem,
  findLinkedStudioCatalogProduct,
  resolveOptionalLineItemFlag,
  resolveInitialQuotationNotes,
  shouldPreserveCustomNotesOnPresetApply,
  DEFAULT_FALLBACK_QUOTATION_NOTES
} from '../utils/quotationHydrationHelpers';
import { resolveLineItemOptionBadges } from '../utils/optionalTotals';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err?.message || err}`);
  }
}

console.log('\nRunning Quotation Hydration (Batch B) Tests...\n');

// ---------------------------------------------------------------------------
// 1. Optional Flag Preservation vs. Competing Option A/B Isolation (Issue 3)
// ---------------------------------------------------------------------------
test('preserves is_optional: true when option defaults to "Default / Included", "Baseline", or "Included"', () => {
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Default / Included',
      itemIsOptional: true
    }),
    true
  );
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Baseline / All',
      itemIsOptional: true
    }),
    true
  );
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Included',
      itemIsOptional: true
    }),
    true
  );
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Default / Included',
      itemIsOptional: false
    }),
    false
  );

  // Downstream badge rendering produces clean single Optional badge
  const isOpt = resolveOptionalLineItemFlag({
    effectiveOptionLabel: 'Default / Included',
    itemIsOptional: true
  });
  const badges = resolveLineItemOptionBadges(
    { option: 'Default / Included', is_optional: isOpt },
    false
  );
  assert.equal(badges.optionalBadge, 'Optional');
  assert.equal(badges.optionGroupBadge, null);
});

test('keeps competing Option A / Option B / Option 1 groups isolated from is_optional', () => {
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Option A',
      itemIsOptional: true
    }),
    false
  );
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Option B - Premium',
      itemIsOptional: true
    }),
    false
  );
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Option 1',
      itemIsOptional: true
    }),
    false
  );
  // Explicit user toggle override still takes precedence
  assert.equal(
    resolveOptionalLineItemFlag({
      effectiveOptionLabel: 'Option A',
      explicitOptionalOverride: true,
      itemIsOptional: false
    }),
    true
  );
});

// ---------------------------------------------------------------------------
// 2. Custom Notes Resolution & Preset Protection (Issue 5)
// ---------------------------------------------------------------------------
test('resolveInitialQuotationNotes prioritizes quote.custom_notes > enquiry.remarks > profile.default_notes > fallback', () => {
  assert.equal(
    resolveInitialQuotationNotes({
      quoteCustomNotes: 'Quote-specific commercial note',
      enquiryRemarks: 'NOTES & EXCLUSIONS: Excludes civil works.',
      profileDefaultNotes: 'Legacy Bag filters note'
    }),
    'Quote-specific commercial note'
  );

  assert.equal(
    resolveInitialQuotationNotes({
      quoteCustomNotes: '',
      quoteAppliedTerms: '',
      enquiryRemarks: 'NOTES & EXCLUSIONS: Excludes civil works.',
      profileDefaultNotes: 'Legacy Bag filters note'
    }),
    'NOTES & EXCLUSIONS: Excludes civil works.'
  );

  assert.equal(
    resolveInitialQuotationNotes({
      quoteCustomNotes: '   ',
      enquiryRemarks: '   ',
      profileDefaultNotes: 'Standard workspace profile note'
    }),
    'Standard workspace profile note'
  );

  assert.equal(
    resolveInitialQuotationNotes({
      quoteCustomNotes: '',
      enquiryRemarks: '',
      profileDefaultNotes: ''
    }),
    DEFAULT_FALLBACK_QUOTATION_NOTES
  );
});

test('shouldPreserveCustomNotesOnPresetApply protects non-empty enquiry.remarks from legacy preset.notes_template', () => {
  // New/baseline quote with RFQ remarks MUST NOT be overwritten by legacy preset.notes_template ("Bag filters")
  assert.equal(
    shouldPreserveCustomNotesOnPresetApply({
      isBaselineQuote: true,
      activeQuoteCustomNotes: '',
      enquiryRemarks: 'DEVIATIONS: Offered SS316 impeller vs. cast iron.'
    }),
    true
  );

  // Non-baseline quote with explicit custom_notes is protected even without enquiry.remarks
  assert.equal(
    shouldPreserveCustomNotesOnPresetApply({
      isBaselineQuote: false,
      activeQuoteCustomNotes: 'User edited quote notes',
      enquiryRemarks: ''
    }),
    true
  );

  // When both custom_notes and enquiry.remarks are empty, preset.notes_template fallback still applies
  assert.equal(
    shouldPreserveCustomNotesOnPresetApply({
      isBaselineQuote: true,
      activeQuoteCustomNotes: '',
      enquiryRemarks: '   '
    }),
    false
  );
});

// ---------------------------------------------------------------------------
// 3. Blocking Unlinked Catalog Overwrites on Pending / 0.00 Items (Issue 1)
// ---------------------------------------------------------------------------
const catalogProducts = [
  {
    id: 'prod_mixer_1',
    sku: 'AQM-300',
    model_part_no: 'AMX-300',
    name: 'Anoxic Tank Mixer',
    brand_make: 'AQUAMIX',
    unit_price: 12500,
    image_url: 'https://cdn.example.com/aquamix.png',
    scale_sub_components_with_parent: true
  },
  {
    id: 'prod_pump_2',
    sku: 'PMP-500',
    model_part_no: 'SSP-500',
    name: 'Submersible Sewage Pump',
    brand_make: 'GRUNDFOS',
    unit_price: 9200,
    image_url: 'https://cdn.example.com/pump.png',
    scale_sub_components_with_parent: true
  }
];

test('findSafeCatalogMatchForExtractedItem blocks name-only and 0.00/pending catalog overwrites while permitting explicit SKU/model links on priced items', () => {
  // Pending / 0.00 item with exact catalog name MUST NOT match (prevents phantom AQUAMIX + 12,500 + media)
  assert.equal(
    isPendingOrZeroPriceExtractedItem({
      item_name: 'Anoxic Tank Mixer',
      unit_price: 0,
      lead_time_note: 'Awaited from factory'
    }),
    true
  );
  assert.equal(
    findSafeCatalogMatchForExtractedItem(
      {
        item_name: 'Anoxic Tank Mixer',
        unit_price: 0,
        lead_time_note: 'Awaited from factory'
      },
      catalogProducts
    ),
    undefined
  );

  // Even with a matching SKU/model, an explicit 0.00 / TBA item must NOT be overwritten with catalog price/brand
  assert.equal(
    findSafeCatalogMatchForExtractedItem(
      {
        sku: 'AQM-300',
        model_part_no: 'AMX-300',
        item_name: 'Anoxic Tank Mixer',
        unit_price: 0,
        lead_time_note: 'TBA'
      },
      catalogProducts
    ),
    undefined
  );

  // Priced item with name-only overlap (no SKU/model) does NOT auto-link (left to catalogSmartMatch)
  assert.equal(
    findSafeCatalogMatchForExtractedItem(
      {
        item_name: 'Submersible Sewage Pump',
        unit_price: 8900,
        lead_time_note: '6-8 Weeks'
      },
      catalogProducts
    ),
    undefined
  );

  // Priced item with explicit SKU or model match safely resolves the catalog product
  const matchedByModel = findSafeCatalogMatchForExtractedItem(
    {
      model_part_no: 'SSP-500',
      item_name: 'Submersible Sewage Pump',
      unit_price: 9200,
      lead_time_note: '6-8 Weeks'
    },
    catalogProducts
  );
  assert.equal(matchedByModel?.id, 'prod_pump_2');
});

test('findLinkedStudioCatalogProduct skips unlinked name-only backfill in QuotationStudioModal', () => {
  // Unlinked item with identical catalog name ("Anoxic Tank Mixer") MUST return undefined
  assert.equal(
    findLinkedStudioCatalogProduct(
      { product_id: undefined, sku: undefined },
      undefined,
      false,
      catalogProducts
    ),
    undefined
  );

  // Explicitly unlinked item returns undefined even if item still has legacy sku
  assert.equal(
    findLinkedStudioCatalogProduct(
      { product_id: 'prod_mixer_1', sku: 'AQM-300' },
      undefined,
      true,
      catalogProducts
    ),
    undefined
  );

  // Explicitly linked by product_id or sku resolves cleanly
  assert.equal(
    findLinkedStudioCatalogProduct(
      { product_id: 'prod_mixer_1' },
      'prod_mixer_1',
      false,
      catalogProducts
    )?.id,
    'prod_mixer_1'
  );
  assert.equal(
    findLinkedStudioCatalogProduct(
      { sku: 'PMP-500' },
      undefined,
      false,
      catalogProducts
    )?.id,
    'prod_pump_2'
  );
});

console.log(`\nQuotation Hydration (Batch B) Tests Complete: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) {
  process.exit(1);
}
