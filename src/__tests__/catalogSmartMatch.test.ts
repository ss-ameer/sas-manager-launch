/**
 * Unit Test Suite for Pure Client-Side Smart Catalog Match Suggestions
 * and Strict Non-Destructive "Link SKU & Photo Only" Patch (`src/utils/catalogSmartMatch.ts`).
 *
 * Execute directly via `npx tsx src/__tests__/catalogSmartMatch.test.ts`.
 */

import assert from 'assert';
import {
  findBestCatalogMatchForLineItem,
  buildStrictSkuAndPhotoPatch,
  normalizeCatalogText,
  CATALOG_SMART_MATCH_THRESHOLD,
} from '../utils/catalogSmartMatch';
import { LineItem, Product } from '../types';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.message || err}`);
  }
}

console.log('\nRunning Smart Catalog Match Suggestions (Track U15B) Tests...\n');

// Shared test catalog (covers standalone products, child variant products, and inline spec_variants)
const TEST_PRODUCTS: Product[] = [
  {
    id: 'prod_dosing_akl800',
    name: 'Seko Tekna EVO Electromagnetic Dosing Pump',
    product_type: 'Dosing Pumps',
    description: 'Analogue constant dosing pump PVDF head',
    unit: 'Nos',
    unit_price: 1850,
    sku: 'SK-AKL800',
    brand_make: 'Seko',
    model_part_no: 'AKL800NHP1000',
    image_url: 'https://cdn.example.com/seko-akl800.jpg',
    secondary_image_url: 'https://cdn.example.com/seko-akl800-dim.jpg',
    image_caption: 'Tekna EVO AKL800',
    default_availability: 'Ex-Stock',
    attributes: [
      { key: 'Flow Rate', value: '7 LPH' },
      { key: 'Max Pressure', value: '16 bar' },
    ],
  },
  {
    id: 'prod_frp_parent',
    name: 'FRP Pressure Vessel',
    product_type: 'FRP Vessels',
    description: 'Filament wound composite FRP pressure vessel',
    unit: 'Nos',
    unit_price: 0,
    sku: 'FRP-PV-BASE',
    brand_make: 'Aventura',
    image_url: 'https://cdn.example.com/frp-vessel-parent.jpg',
    datasheet_attachment: {
      id: 'ds_frp_1',
      name: 'FRP_Vessel_Datasheet.pdf',
      url: 'https://cdn.example.com/frp-datasheet.pdf',
      type: 'application/pdf',
      uploadedAt: '2026-01-01T00:00:00Z',
    },
    attributes: [{ key: 'Design Pressure', value: '10 bar' }],
  },
  {
    id: 'prod_frp_1354',
    name: 'FRP Pressure Vessel 13" x 54"',
    product_type: 'FRP Vessels',
    description: '2.5" top opening vessel',
    unit: 'Nos',
    unit_price: 680,
    sku: 'FRP-1354',
    brand_make: 'Aventura',
    variant_parent_id: 'prod_frp_parent',
    attributes: [
      { key: 'Dimensions', value: '13" x 54"' },
      { key: 'Opening', value: '2.5"' },
    ],
    ...({ variant_label: '13" x 54"' } as any),
  },
  {
    id: 'prod_frp_1465',
    name: 'FRP Pressure Vessel 14" x 65"',
    product_type: 'FRP Vessels',
    description: '2.5" top opening vessel',
    unit: 'Nos',
    unit_price: 920,
    sku: 'FRP-1465',
    brand_make: 'Aventura',
    variant_parent_id: 'prod_frp_parent',
    attributes: [
      { key: 'Dimensions', value: '14" x 65"' },
      { key: 'Opening', value: '2.5"' },
    ],
    ...({ variant_label: '14" x 65"' } as any),
  },
  {
    id: 'prod_pump_parent',
    name: 'Submersible Drainage Pump',
    product_type: 'Pumps',
    description: 'Stainless steel submersible pump',
    unit: 'Nos',
    unit_price: 950,
    sku: 'SDP-BASE',
    brand_make: 'Grundfos',
    image_url: 'https://cdn.example.com/submersible-pump.jpg',
    spec_variants: [
      {
        id: 'var_sdp_500w',
        variant_name: '500 W / 240V',
        sku: 'SDP-500W',
        unit_price: 950,
        attributes: [
          { key: 'Power', value: '500 W' },
          { key: 'Voltage', value: '240 V' },
        ],
      },
      {
        id: 'var_sdp_1200w',
        variant_name: '1200 W / 240V',
        sku: 'SDP-1200W',
        unit_price: 1650,
        image_url: 'https://cdn.example.com/submersible-1200w.jpg',
        attributes: [
          { key: 'Power', value: '1200 W' },
          { key: 'Voltage', value: '240 V' },
        ],
      },
    ],
  },
  {
    id: 'prod_booster_10bar',
    name: 'Multistage Booster Pump 10 bar',
    product_type: 'Pumps',
    description: 'Vertical multistage booster pump rated 10 bar',
    unit: 'Nos',
    unit_price: 3200,
    sku: 'MBP-10BAR',
    brand_make: 'Lowara',
    attributes: [{ key: 'Working Pressure', value: '10 bar' }],
  },
  {
    id: 'prod_valve_generic',
    name: 'Automatic Multiport Valve Clack WS2',
    product_type: 'Control Valves',
    description: '2 inch top mount valve',
    unit: 'Nos',
    unit_price: 4200,
    sku: 'CL-WS2',
    brand_make: 'Clack',
    model_part_no: 'WS2',
  },
];

// 1. Domain-agnostic normalization check
test('normalizes dimensions, inches, and rated units canonically', () => {
  assert.ok(normalizeCatalogText('FRP Tank 13" x 54" 2.5" 10 bar 25 kg 500 W').includes('13x54'));
  assert.ok(normalizeCatalogText('FRP Tank 13x54 2.5 in 10bar 25kg 500w').includes('13x54'));
  assert.ok(normalizeCatalogText('2.5" Opening').includes('2.5in'));
  assert.ok(normalizeCatalogText('2.5 in Opening').includes('2.5in'));
  assert.ok(normalizeCatalogText('Rated 10 bar / 500 W / 25 kg').includes('10bar'));
  assert.ok(normalizeCatalogText('Rated 10 bar / 500 W / 25 kg').includes('500w'));
  assert.ok(normalizeCatalogText('Rated 10 bar / 500 W / 25 kg').includes('25kg'));
});

// 2. Exact SKU / Model code match
test('matches exact model/SKU code strongly (e.g. AKL800NHP1000)', () => {
  const res = findBestCatalogMatchForLineItem(
    {
      item_name: 'Chemical Dosing Pump AKL800NHP1000',
      description: 'PVDF head electromagnetic pump',
      model_part_no: 'AKL800NHP1000',
      product_type: 'Dosing Pumps',
    },
    TEST_PRODUCTS
  );

  assert.ok(res, 'Expected match for exact model code');
  assert.strictEqual(res!.product.id, 'prod_dosing_akl800');
  assert.ok(res!.score >= 80, `Expected high score >= 80, got ${res!.score}`);
});

// 3. Variant-level selection (child variant Product & inline ProductSpecVariant)
test('selects exact child variant Product (13" x 54") over generic parent and sibling (14" x 65")', () => {
  const res = findBestCatalogMatchForLineItem(
    {
      item_name: 'FRP Pressure Vessel 13x54',
      description: 'Aventura 13" x 54" with 2.5 in top opening',
      product_type: 'FRP Vessels',
    },
    TEST_PRODUCTS
  );

  assert.ok(res, 'Expected match for 13x54 FRP vessel');
  assert.strictEqual(res!.product.id, 'prod_frp_1354');
  assert.strictEqual(res!.product.sku, 'FRP-1354');
  assert.ok(res!.score >= CATALOG_SMART_MATCH_THRESHOLD);
  assert.ok(res!.matchedLabel.includes('13" x 54"'));
});

test('selects exact inline ProductSpecVariant (1200 W) when specs match variant rating', () => {
  const res = findBestCatalogMatchForLineItem(
    {
      item_name: 'Grundfos Submersible Drainage Pump 1200W',
      description: '240V single phase stainless steel pump',
      product_type: 'Pumps',
    },
    TEST_PRODUCTS
  );

  assert.ok(res, 'Expected inline variant match');
  assert.strictEqual(res!.product.id, 'prod_pump_parent');
  assert.strictEqual(res!.variant?.id, 'var_sdp_1200w');
  assert.strictEqual(res!.variant?.sku, 'SDP-1200W');
  assert.ok(res!.score >= CATALOG_SMART_MATCH_THRESHOLD);
});

// 4. Conflicting spec/identifier penalties (dimension, wattage, pressure)
test('suppresses wrong-dimension suggestion when scanned item is 16" x 65" and catalog only has 13" x 54" & 14" x 65"', () => {
  const onlySmallVessels = TEST_PRODUCTS.filter(
    (p) => p.id === 'prod_frp_1354' || p.id === 'prod_frp_1465'
  );
  const res = findBestCatalogMatchForLineItem(
    {
      item_name: 'FRP Pressure Vessel 16" x 65"',
      description: 'Aventura FRP Vessel 16x65',
      brand_make: 'Aventura',
      product_type: 'FRP Vessels',
    },
    onlySmallVessels
  );

  assert.strictEqual(res, null, 'Expected null when dimensions conflict (16x65 vs 13x54/14x65)');
});

test('suppresses wrong-wattage suggestion (500W vs 1200W)', () => {
  const only1200W: Product[] = [
    {
      id: 'prod_only_1200w',
      name: 'Submersible Drainage Pump 1200 W',
      product_type: 'Pumps',
      description: 'Stainless steel submersible pump 1200W',
      unit: 'Nos',
      sku: 'SDP-1200W',
      brand_make: 'Grundfos',
      attributes: [{ key: 'Power', value: '1200 W' }],
    },
  ];

  const res = findBestCatalogMatchForLineItem(
    {
      item_name: 'Submersible Drainage Pump 500W',
      description: 'Grundfos submersible pump 500 W',
      brand_make: 'Grundfos',
      product_type: 'Pumps',
    },
    only1200W
  );

  assert.strictEqual(res, null, 'Expected null when wattage conflicts (500W vs 1200W)');
});

test('suppresses wrong-pressure suggestion (6 bar vs 10 bar)', () => {
  const res = findBestCatalogMatchForLineItem(
    {
      item_name: 'Multistage Booster Pump 6 bar',
      description: 'Lowara vertical multistage booster pump 6 bar',
      brand_make: 'Lowara',
      product_type: 'Pumps',
    },
    TEST_PRODUCTS
  );

  assert.strictEqual(res, null, 'Expected null when pressure rating conflicts (6 bar vs 10 bar)');
});

// 5. Low-signal / generic 1-word item suppression & charge/discount exclusion
test('suppresses low-signal generic 1-word item ("Valve") and charges/discounts', () => {
  const genericValve = findBestCatalogMatchForLineItem(
    {
      item_name: 'Valve',
      description: '',
      product_type: 'Other',
    },
    TEST_PRODUCTS
  );
  assert.strictEqual(genericValve, null, '1-word generic "Valve" must return null');

  const chargeRow = findBestCatalogMatchForLineItem(
    {
      item_type: 'charge',
      item_name: 'Seko Tekna EVO Electromagnetic Dosing Pump AKL800NHP1000',
      description: 'Installation & freight',
      product_type: 'Service / Charge',
    },
    TEST_PRODUCTS
  );
  assert.strictEqual(chargeRow, null, 'Charge rows must never suggest catalog SKUs');
});

// 6. Strictly non-destructive buildStrictSkuAndPhotoPatch
test('buildStrictSkuAndPhotoPatch patches ONLY identity & missing media, leaving commercial & technical fields 100% untouched', () => {
  const existingScannedItem: LineItem = {
    id: 'li_scan_1',
    item_type: 'product',
    product_type: 'Custom',
    item_name: 'Scanned FRP Tank 13x54 Custom Spec',
    description: 'Exact scanned PDF description',
    quantity: 4,
    unit: 'Set',
    unit_price: 1250,
    cost_price: 900,
    total_price: 5000,
    lead_time_note: '6-8 Weeks Ex-Factory',
    brand_make: 'Scanned Brand',
    attributes: [{ key: 'Flow Rate', value: '5 m³/hr' }],
    is_composite_set: true,
    scale_sub_components_with_parent: true,
    sub_components: [
      {
        id: 'sub_1',
        item_name: 'Top and bottom distribution system',
        quantity: 1,
        qty_mode: 'per_unit',
        unit: 'Nos',
        unit_price: 0,
        total_price: 0,
        is_included_accessory: true,
      },
    ],
  };

  // Matched child variant product has no image_url of its own, so it inherits parent image & datasheet
  const matchedChild = TEST_PRODUCTS.find((p) => p.id === 'prod_frp_1354')!;
  const patch = buildStrictSkuAndPhotoPatch(existingScannedItem, matchedChild, undefined, TEST_PRODUCTS);
  const merged: LineItem = { ...existingScannedItem, ...patch };

  // Identity & missing media attached
  assert.strictEqual(patch.product_id, 'prod_frp_1354');
  assert.strictEqual(patch.sku, 'FRP-1354');
  assert.strictEqual(patch.product_sku, 'FRP-1354');
  assert.strictEqual(patch.image_url, 'https://cdn.example.com/frp-vessel-parent.jpg');
  assert.strictEqual(patch.datasheet_attachment?.url, 'https://cdn.example.com/frp-datasheet.pdf');

  // Commercial & technical fields MUST NOT exist in patch and MUST remain 100% untouched
  assert.strictEqual('unit_price' in patch, false);
  assert.strictEqual('cost_price' in patch, false);
  assert.strictEqual('total_price' in patch, false);
  assert.strictEqual('quantity' in patch, false);
  assert.strictEqual('unit' in patch, false);
  assert.strictEqual('item_name' in patch, false);
  assert.strictEqual('description' in patch, false);
  assert.strictEqual('attributes' in patch, false);
  assert.strictEqual('sub_components' in patch, false);
  assert.strictEqual('scale_sub_components_with_parent' in patch, false);
  assert.strictEqual('brand_make' in patch, false);
  assert.strictEqual('lead_time_note' in patch, false);

  assert.strictEqual(merged.unit_price, 1250);
  assert.strictEqual(merged.quantity, 4);
  assert.strictEqual(merged.total_price, 5000);
  assert.strictEqual(merged.lead_time_note, '6-8 Weeks Ex-Factory');
  assert.deepStrictEqual(merged.attributes, existingScannedItem.attributes);
  assert.deepStrictEqual(merged.sub_components, existingScannedItem.sub_components);
  assert.strictEqual(merged.scale_sub_components_with_parent, true);
});

test('buildStrictSkuAndPhotoPatch preserves existing image_url and attaches inline variant identity & photo when missing', () => {
  const parentPump = TEST_PRODUCTS.find((p) => p.id === 'prod_pump_parent')!;
  const variant1200 = parentPump.spec_variants![1];

  // Case A: existing item already has a photo -> MUST preserve existing photo
  const withExistingPhoto: Partial<LineItem> = {
    item_name: 'Custom Pump 1200W',
    image_url: 'https://custom.example.com/my-existing-photo.png',
    unit_price: 2100,
    quantity: 2,
  };
  const patchKeepPhoto = buildStrictSkuAndPhotoPatch(withExistingPhoto, parentPump, variant1200);
  assert.strictEqual(patchKeepPhoto.product_id, 'prod_pump_parent');
  assert.strictEqual(patchKeepPhoto.sku, 'SDP-1200W');
  assert.strictEqual(patchKeepPhoto.variant_id, 'var_sdp_1200w');
  assert.strictEqual(patchKeepPhoto.variant_name, '1200 W / 240V');
  assert.strictEqual('image_url' in patchKeepPhoto, false, 'Existing image_url must NOT be overwritten');

  // Case B: existing item has no photo -> attaches variant photo
  const withoutPhoto: Partial<LineItem> = {
    item_name: 'Custom Pump 1200W',
    unit_price: 0,
    quantity: 1,
  };
  const patchAddPhoto = buildStrictSkuAndPhotoPatch(withoutPhoto, parentPump, variant1200);
  assert.strictEqual(patchAddPhoto.image_url, 'https://cdn.example.com/submersible-1200w.jpg');
  assert.strictEqual('unit_price' in patchAddPhoto, false, 'Even zero unit_price must NOT be filled');
});

console.log(`\nSmart Catalog Match Suggestions Tests Complete: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) {
  process.exit(1);
}
