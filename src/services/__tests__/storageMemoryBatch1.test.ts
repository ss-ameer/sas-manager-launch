import assert from 'node:assert';
import {
  BoundedBlobLruCache,
  sharedBlobMemoryCache,
  BLOB_MEMORY_CACHE_MAX_BYTES,
  BLOB_MEMORY_CACHE_MAX_ENTRIES,
  saveAttachmentBlob,
  deleteAttachmentBlob
} from '../db';
import {
  offloadDataUriToLocalStore,
  getCachedBlobSync,
  purgeEntityStorageAssets,
  WorkspaceStorageSettings
} from '../attachmentStorage';

if (typeof globalThis.window === 'undefined') {
  (globalThis as any).window = {
    indexedDB: undefined
  };
}

let passedCount = 0;
let failedCount = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err?.message || err}`);
    if (err?.stack) {
      console.error(err.stack.split('\n').slice(1, 3).join('\n'));
    }
    failedCount++;
  }
}

async function runSuite() {
  console.log('\n======================================================');
  console.log('Running Phase 2 Batch 1 Storage & Memory Unit Tests');
  console.log('======================================================\n');

  const originalFetch = globalThis.fetch;
  let deletedCloudUrls: string[] = [];

  const installMockFetch = () => {
    deletedCloudUrls = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (init?.method === 'DELETE') {
        deletedCloudUrls.push(urlStr);
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({}),
        text: async () => ''
      } as Response;
    }) as any;
  };

  const wsSettings: WorkspaceStorageSettings = {
    storage: {
      enabled: true,
      provider: 'supabase',
      bucket: 'tenant-bucket',
      supabaseUrl: 'https://tenant.supabase.co',
      supabaseAnonKey: 'tenant-anon-key'
    }
  };

  // --------------------------------------------------------------------------
  // Group 1: Unified Bounded LRU Memory Blob Cache
  // --------------------------------------------------------------------------
  console.log('Group 1: Unified Bounded LRU Memory Blob Cache');

  await test('default shared cache enforces 25 MB byte cap and 60 max entries', () => {
    assert.strictEqual(BLOB_MEMORY_CACHE_MAX_BYTES, 25 * 1024 * 1024);
    assert.strictEqual(BLOB_MEMORY_CACHE_MAX_ENTRIES, 60);
    assert.strictEqual(sharedBlobMemoryCache.maxBytes, BLOB_MEMORY_CACHE_MAX_BYTES);
    assert.strictEqual(sharedBlobMemoryCache.maxEntries, BLOB_MEMORY_CACHE_MAX_ENTRIES);
  });

  await test('evicts least-recently-used entry when maxEntries is exceeded and refreshes recency on get()', () => {
    const cache = new BoundedBlobLruCache(10_000, 3);
    cache.set('k1', 'aaaa');
    cache.set('k2', 'bbbb');
    cache.set('k3', 'cccc');
    assert.strictEqual(cache.size, 3);

    // Touch k1 so k2 becomes the least recently used entry
    assert.strictEqual(cache.get('k1'), 'aaaa');

    // Adding k4 must evict k2 (not k1)
    cache.set('k4', 'dddd');
    assert.strictEqual(cache.size, 3);
    assert.strictEqual(cache.has('k2'), false, 'k2 should have been evicted as LRU');
    assert.strictEqual(cache.has('k1'), true, 'k1 recency was refreshed on get()');
    assert.strictEqual(cache.has('k3'), true);
    assert.strictEqual(cache.has('k4'), true);
    assert.strictEqual(cache.totalBytes, 12);
  });

  await test('evicts oldest entries to enforce maxBytes budget and skips single oversized entries', () => {
    const cache = new BoundedBlobLruCache(100, 10);
    cache.set('a', 'x'.repeat(40));
    cache.set('b', 'y'.repeat(40));
    assert.strictEqual(cache.totalBytes, 80);

    // Adding 35 bytes exceeds 100 -> must evict 'a' (40 bytes), leaving 'b' (40) + 'c' (35) = 75
    cache.set('c', 'z'.repeat(35));
    assert.strictEqual(cache.has('a'), false, 'Oldest entry should be evicted for byte budget');
    assert.strictEqual(cache.has('b'), true);
    assert.strictEqual(cache.has('c'), true);
    assert.strictEqual(cache.totalBytes, 75);

    // Single entry > maxBytes must not be pinned in RAM or evict existing valid cache
    cache.set('huge', 'h'.repeat(120));
    assert.strictEqual(cache.has('huge'), false, 'Oversized single blob must not be pinned in RAM');
    assert.strictEqual(cache.totalBytes, 75);
  });

  await test('deleteAttachmentBlob immediately evicts blobs written via offloadDataUriToLocalStore and saveAttachmentBlob', async () => {
    sharedBlobMemoryCache.clear();
    const sampleData = 'data:image/jpeg;base64,' + 'A'.repeat(256);
    const key1 = offloadDataUriToLocalStore(sampleData, 'blob_test_offload_1');
    await saveAttachmentBlob('blob_test_direct_2', sampleData);

    assert.strictEqual(getCachedBlobSync(key1), sampleData);
    assert.strictEqual(sharedBlobMemoryCache.has(key1), true);
    assert.strictEqual(sharedBlobMemoryCache.has('blob_test_direct_2'), true);

    await deleteAttachmentBlob(key1);
    await deleteAttachmentBlob('blob_test_direct_2');

    assert.strictEqual(sharedBlobMemoryCache.has(key1), false, 'offloaded key must be evicted on delete');
    assert.strictEqual(sharedBlobMemoryCache.has('blob_test_direct_2'), false, 'direct key must be evicted on delete');
    assert.strictEqual(getCachedBlobSync(key1), '', 'sync lookup must return empty string after delete');
    assert.strictEqual(sharedBlobMemoryCache.totalBytes, 0);
  });

  // --------------------------------------------------------------------------
  // Group 2: Orphan Asset Key Harvesting & Shared-Catalog Protection
  // --------------------------------------------------------------------------
  console.log('\nGroup 2: Orphan Asset Key Harvesting & Shared-Catalog Protection');

  await test('purgeEntityStorageAssets harvests rendered_page_keys, owned preview_url, and unlinked line-item media on quotation', async () => {
    installMockFetch();
    sharedBlobMemoryCache.clear();

    const localKeys = [
      'blob_flyer_main',
      'blob_flyer_page_1',
      'blob_flyer_page_2',
      'blob_unlinked_img',
      'blob_unlinked_sec_img',
      'blob_unlinked_ds',
      'blob_unlinked_ds_att',
      'blob_unlinked_ds_page_1',
      'blob_unlinked_sub_img'
    ];
    for (const k of localKeys) {
      sharedBlobMemoryCache.set(k, 'data:image/jpeg;base64,AAAA');
    }

    const quotation = {
      id: 'quote_1',
      pdf_download_url:
        'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/q1.pdf',
      flyer_attachments: [
        {
          id: 'flyer_1',
          name: 'brochure.pdf',
          url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/brochure.pdf',
          preview_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/brochure_preview.jpg',
          storageKey: 'blob_flyer_main',
          rendered_page_keys: ['blob_flyer_page_1', 'blob_flyer_page_2']
        },
        {
          id: 'ext_1',
          name: 'external_ref.pdf',
          url: '',
          preview_url: 'https://cdn.thirdparty.example.com/do-not-delete.jpg'
        }
      ],
      line_items: [
        {
          id: 'li_unlinked',
          item_name: 'Custom Fabricated Skid',
          // No product_id => unlinked custom item
          image_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/skid_main.jpg',
          secondary_image_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/skid_sec.jpg',
          datasheet_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/skid_ds.pdf',
          image_storage_key: 'blob_unlinked_img',
          secondary_image_storage_key: 'blob_unlinked_sec_img',
          datasheet_storage_key: 'blob_unlinked_ds',
          datasheet_attachment: {
            id: 'ds_att_1',
            name: 'skid_sheet.pdf',
            url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/skid_att.pdf',
            storageKey: 'blob_unlinked_ds_att',
            rendered_page_keys: ['blob_unlinked_ds_page_1']
          },
          sub_components: [
            {
              name: 'Control Valve',
              image_url:
                'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/valve.jpg',
              image_storage_key: 'blob_unlinked_sub_img'
            }
          ]
        }
      ]
    };

    await purgeEntityStorageAssets('quotation', quotation, wsSettings);

    for (const k of localKeys) {
      assert.strictEqual(
        sharedBlobMemoryCache.has(k),
        false,
        `Local blob key "${k}" should be purged`
      );
    }

    const expectedCloudFragments = [
      'quotations/q1.pdf',
      'quotations/brochure.pdf',
      'quotations/brochure_preview.jpg',
      'quotations/skid_main.jpg',
      'quotations/skid_sec.jpg',
      'quotations/skid_ds.pdf',
      'quotations/skid_att.pdf',
      'quotations/valve.jpg'
    ];
    for (const frag of expectedCloudFragments) {
      assert.ok(
        deletedCloudUrls.some((u) => u.includes(frag)),
        `Expected cloud DELETE for ${frag}, got: ${JSON.stringify(deletedCloudUrls)}`
      );
    }
    assert.ok(
      !deletedCloudUrls.some((u) => u.includes('thirdparty.example.com')),
      'External non-bucket preview_url must not trigger cloud DELETE'
    );
  });

  await test('CRITICAL GUARD: skips remote cloud deletion for catalog-linked (product_id) line-item media while still cleaning entity-scoped local keys', async () => {
    installMockFetch();
    sharedBlobMemoryCache.clear();

    sharedBlobMemoryCache.set('blob_prod_shared_img', 'data:image/jpeg;base64,PROD');
    sharedBlobMemoryCache.set('blob_enq_override_img', 'data:image/jpeg;base64,OVERRIDE');
    sharedBlobMemoryCache.set('blob_enq_att_1', 'data:application/pdf;base64,ENQ');
    sharedBlobMemoryCache.set('blob_enq_att_page_1', 'data:image/jpeg;base64,PAGE1');

    const enquiry = {
      id: 'enq_99',
      attachments: [
        {
          id: 'att_enq_1',
          name: 'rfq.pdf',
          url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/enquiries/rfq_99.pdf',
          storageKey: 'blob_enq_att_1',
          rendered_page_keys: ['blob_enq_att_page_1']
        }
      ],
      line_items: [
        {
          id: 'li_catalog',
          product_id: 'prod_pump_500',
          item_name: 'Catalog Centrifugal Pump',
          image_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/products/pump_500.jpg',
          secondary_image_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/products/pump_500_dim.jpg',
          datasheet_url:
            'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/products/pump_500_ds.pdf',
          image_storage_key: 'blob_prod_shared_img',
          secondary_image_storage_key: 'blob_enq_override_img',
          datasheet_attachment: {
            id: 'prod_ds_att',
            name: 'pump_500.pdf',
            url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/products/pump_500_att.pdf',
            storageKey: 'blob_prod_shared_ds'
          },
          sub_components: [
            {
              name: 'Motor',
              image_url:
                'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/products/motor.jpg',
              image_storage_key: 'blob_prod_motor'
            }
          ]
        }
      ]
    };

    await purgeEntityStorageAssets('enquiry', enquiry, wsSettings);

    // Enquiry's own attachment MUST be purged
    assert.strictEqual(deletedCloudUrls.length, 1, `Only enquiry attachment should be deleted from cloud; got: ${JSON.stringify(deletedCloudUrls)}`);
    assert.ok(deletedCloudUrls[0].includes('enquiries/rfq_99.pdf'));

    // Shared catalog product URLs must NEVER be deleted
    assert.ok(
      !deletedCloudUrls.some((u) => u.includes('/products/')),
      'Catalog-linked line-item cloud URLs must NEVER be deleted when purging an enquiry'
    );

    // Shared product local cache key preserved, entity-scoped keys purged
    assert.strictEqual(sharedBlobMemoryCache.has('blob_prod_shared_img'), true, 'Shared blob_prod_* key should be preserved');
    assert.strictEqual(sharedBlobMemoryCache.has('blob_enq_override_img'), false, 'Entity-scoped local key should be purged');
    assert.strictEqual(sharedBlobMemoryCache.has('blob_enq_att_1'), false);
    assert.strictEqual(sharedBlobMemoryCache.has('blob_enq_att_page_1'), false);
  });

  await test('purgeEntityStorageAssets handles project attachments, documents, deliverables, and milestone attachments', async () => {
    installMockFetch();
    sharedBlobMemoryCache.clear();

    const projectKeys = [
      'blob_proj_att',
      'blob_proj_att_p1',
      'blob_proj_doc',
      'blob_proj_deliv',
      'blob_proj_deliv_nested',
      'blob_proj_ms_att'
    ];
    for (const k of projectKeys) {
      sharedBlobMemoryCache.set(k, 'data:image/jpeg;base64,PROJ');
    }

    const project = {
      id: 'prj_42',
      project_number: 'PRJ-2026-0042',
      attachments: [
        {
          id: 'p_att_1',
          name: 'site_plan.pdf',
          url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/enquiries/site_plan.pdf',
          storageKey: 'blob_proj_att',
          rendered_page_keys: ['blob_proj_att_p1']
        }
      ],
      documents: [
        {
          id: 'p_doc_1',
          name: 'handover.pdf',
          url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/handover.pdf',
          storageKey: 'blob_proj_doc'
        }
      ],
      deliverables: [
        {
          id: 'p_del_1',
          name: 'commissioning_cert.pdf',
          url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/cert.pdf',
          storageKey: 'blob_proj_deliv',
          attachments: [
            {
              id: 'p_del_nested',
              name: 'photo.jpg',
              url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/photo.jpg',
              storageKey: 'blob_proj_deliv_nested'
            }
          ]
        }
      ],
      milestones: [
        {
          id: 'ms_1',
          title: 'FAT Signoff',
          attachments: [
            {
              id: 'ms_att_1',
              name: 'fat_report.pdf',
              url: 'https://tenant.supabase.co/storage/v1/object/public/tenant-bucket/quotations/fat_report.pdf',
              storageKey: 'blob_proj_ms_att'
            }
          ]
        }
      ]
    };

    await purgeEntityStorageAssets('project', project, wsSettings);

    for (const k of projectKeys) {
      assert.strictEqual(sharedBlobMemoryCache.has(k), false, `Project key "${k}" should be purged`);
    }
    for (const frag of ['site_plan.pdf', 'handover.pdf', 'cert.pdf', 'photo.jpg', 'fat_report.pdf']) {
      assert.ok(
        deletedCloudUrls.some((u) => u.includes(frag)),
        `Expected cloud DELETE for project asset ${frag}`
      );
    }
  });

  // Restore fetch & clear test cache
  globalThis.fetch = originalFetch;
  sharedBlobMemoryCache.clear();

  console.log('\n======================================================');
  console.log(`Results: ${passedCount} passed, ${failedCount} failed`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    throw new Error(`Batch 1 storage/memory tests failed with ${failedCount} failure(s)`);
  }
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
