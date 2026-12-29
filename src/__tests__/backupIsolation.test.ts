import assert from 'node:assert/strict';
import {
  WORKSPACE_BACKUP_COLLECTIONS,
  getRecordWorkspaceId,
  isRecordSoftDeleted,
  filterRecordsForWorkspace,
  mergeDualWorkspaceKeyDocs,
  buildBackupManifest,
  buildWorkspaceBackupFilename
} from '../utils/backupIsolation';
import { sanitizeFilenamePart } from '../utils/csvExport';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(err);
  }
}

console.log('Running backupIsolation unit tests...');

test('WORKSPACE_BACKUP_COLLECTIONS contains all 6 legacy + 18 expanded verified collections with no duplicates or phantom names', () => {
  assert.equal(WORKSPACE_BACKUP_COLLECTIONS.length, 24);
  const unique = new Set(WORKSPACE_BACKUP_COLLECTIONS);
  assert.equal(unique.size, WORKSPACE_BACKUP_COLLECTIONS.length);

  const requiredLegacy = [
    'companies',
    'contacts',
    'enquiries',
    'call_logs',
    'products',
    'salespersons'
  ];
  for (const col of requiredLegacy) {
    assert.equal(WORKSPACE_BACKUP_COLLECTIONS.includes(col as any), true, `Missing legacy collection ${col}`);
  }

  const requiredExpanded = [
    'activity_logs',
    'quotations',
    'projects',
    'supplier_bills',
    'stock_movements',
    'workspace_document_profiles',
    'quotation_presets',
    'audit_logs',
    'invites',
    'dropdown_configs',
    'dropdown_enquiry_sources',
    'dropdown_product_categories',
    'dropdown_units',
    'dropdown_call_statuses',
    'dropdown_call_outcomes',
    'dropdown_call_purposes',
    'dropdown_company_relationships',
    'dropdown_company_temperatures'
  ];
  for (const col of requiredExpanded) {
    assert.equal(WORKSPACE_BACKUP_COLLECTIONS.includes(col as any), true, `Missing verified collection ${col}`);
  }

  // Verify no unverified/phantom collection names leaked in
  const phantomNames = [
    'purchase_orders',
    'delivery_notes',
    'goods_receipt_notes',
    'payment_vouchers',
    'document_profiles'
  ];
  for (const col of phantomNames) {
    assert.equal(WORKSPACE_BACKUP_COLLECTIONS.includes(col as any), false, `Unexpected phantom collection ${col}`);
  }
});

test('getRecordWorkspaceId prefers canonical workspace_id, falls back to legacy workspaceId, trims whitespace', () => {
  assert.equal(getRecordWorkspaceId({ workspace_id: 'ws_alpha' }), 'ws_alpha');
  assert.equal(getRecordWorkspaceId({ workspaceId: 'ws_legacy' }), 'ws_legacy');
  assert.equal(getRecordWorkspaceId({ workspace_id: '  ws_primary  ', workspaceId: 'ws_legacy' }), 'ws_primary');
  assert.equal(getRecordWorkspaceId({ workspace_id: '   ', workspaceId: 'ws_fallback' }), 'ws_fallback');
  assert.equal(getRecordWorkspaceId({ workspace_id: '', workspaceId: '' }), undefined);
  assert.equal(getRecordWorkspaceId({ id: 'no_ws' }), undefined);
  assert.equal(getRecordWorkspaceId(null), undefined);
});

test('isRecordSoftDeleted detects both is_deleted and legacy deleted boolean flags', () => {
  assert.equal(isRecordSoftDeleted({ is_deleted: true }), true);
  assert.equal(isRecordSoftDeleted({ deleted: true }), true);
  assert.equal(isRecordSoftDeleted({ is_deleted: false, deleted: false }), false);
  assert.equal(isRecordSoftDeleted({ is_deleted: 'true' }), false);
  assert.equal(isRecordSoftDeleted({}), false);
  assert.equal(isRecordSoftDeleted(null), false);
});

test('filterRecordsForWorkspace enforces strict tenant isolation across workspace_id and legacy workspaceId', () => {
  const mixedRecords = [
    { id: 'c1', workspace_id: 'ws_alpha', name: 'Alpha Co' },
    { id: 'c2', workspaceId: 'ws_alpha', name: 'Alpha Legacy Co' },
    { id: 'c3', workspace_id: 'ws_beta', name: 'Beta Co (leak)' },
    { id: 'c4', workspaceId: 'ws_beta', name: 'Beta Legacy (leak)' },
    { id: 'c5', workspace_id: 'unassigned', name: 'Unassigned (leak)' },
    { id: 'c6', name: 'Missing Workspace (leak)' },
    { id: 'c7', workspace_id: '', name: 'Empty Workspace (leak)' }
  ];

  const scoped = filterRecordsForWorkspace(mixedRecords, 'ws_alpha');
  assert.deepEqual(
    scoped.map((r) => r.id),
    ['c1', 'c2']
  );
});

test('filterRecordsForWorkspace fails closed when workspaceId is empty, null, or undefined', () => {
  const records = [
    { id: 'r1', workspace_id: 'ws_alpha' },
    { id: 'r2' }
  ];
  assert.deepEqual(filterRecordsForWorkspace(records, ''), []);
  assert.deepEqual(filterRecordsForWorkspace(records, '   '), []);
  assert.deepEqual(filterRecordsForWorkspace(records, null), []);
  assert.deepEqual(filterRecordsForWorkspace(records, undefined), []);
  assert.deepEqual(filterRecordsForWorkspace(null, 'ws_alpha'), []);
});

test('filterRecordsForWorkspace excludes soft-deleted records by default and includes them when includeDeleted is true', () => {
  const records = [
    { id: 'active_1', workspace_id: 'ws_alpha', is_deleted: false },
    { id: 'active_2', workspaceId: 'ws_alpha' },
    { id: 'trash_1', workspace_id: 'ws_alpha', is_deleted: true },
    { id: 'trash_2', workspaceId: 'ws_alpha', deleted: true },
    { id: 'other_trash', workspace_id: 'ws_beta', is_deleted: true }
  ];

  const defaultFiltered = filterRecordsForWorkspace(records, 'ws_alpha');
  assert.deepEqual(
    defaultFiltered.map((r) => r.id),
    ['active_1', 'active_2']
  );

  const explicitFalse = filterRecordsForWorkspace(records, 'ws_alpha', { includeDeleted: false });
  assert.deepEqual(
    explicitFalse.map((r) => r.id),
    ['active_1', 'active_2']
  );

  const withDeleted = filterRecordsForWorkspace(records, 'ws_alpha', { includeDeleted: true });
  assert.deepEqual(
    withDeleted.map((r) => r.id),
    ['active_1', 'active_2', 'trash_1', 'trash_2']
  );
});

test('filterRecordsForWorkspace allowUnscopedForDefaultWorkspace applies strictly to ws_default only', () => {
  const records = [
    { id: 'def_explicit', workspace_id: 'ws_default' },
    { id: 'def_unscoped' },
    { id: 'other_ws', workspace_id: 'ws_other' }
  ];

  assert.deepEqual(
    filterRecordsForWorkspace(records, 'ws_default', { allowUnscopedForDefaultWorkspace: true }).map((r) => r.id),
    ['def_explicit', 'def_unscoped']
  );
  // Strict default: unscoped rejected even on ws_default unless opted in
  assert.deepEqual(
    filterRecordsForWorkspace(records, 'ws_default').map((r) => r.id),
    ['def_explicit']
  );
  // Non-default workspace NEVER receives unscoped records even if flag is passed
  assert.deepEqual(
    filterRecordsForWorkspace(records, 'ws_other', { allowUnscopedForDefaultWorkspace: true }).map((r) => r.id),
    ['other_ws']
  );
});

test('mergeDualWorkspaceKeyDocs merges workspace_id + legacy workspaceId query results without duplicating shared IDs', () => {
  type DualDoc = { id: string; workspace_id?: string; workspaceId?: string; label: string };
  const primaryDocs: DualDoc[] = [
    { id: 'doc_1', workspace_id: 'ws_alpha', label: 'Primary Copy' },
    { id: 'doc_2', workspace_id: 'ws_alpha', label: 'Primary Only' }
  ];
  const legacyDocs: DualDoc[] = [
    { id: 'doc_1', workspaceId: 'ws_alpha', label: 'Legacy Duplicate' },
    { id: 'doc_3', workspaceId: 'ws_alpha', label: 'Legacy Only' }
  ];

  const merged = mergeDualWorkspaceKeyDocs(primaryDocs, legacyDocs, 'ws_alpha');
  assert.deepEqual(
    merged.map((d) => ({ id: d.id, label: d.label })),
    [
      { id: 'doc_1', label: 'Primary Copy' },
      { id: 'doc_2', label: 'Primary Only' },
      { id: 'doc_3', label: 'Legacy Only' }
    ]
  );
});

test('mergeDualWorkspaceKeyDocs enforces expectedWorkspaceId defense-in-depth and preserves no-id docs safely', () => {
  const primaryDocs = [
    { id: 'ok_1', workspace_id: 'ws_alpha' },
    { id: 'leak_1', workspace_id: 'ws_beta' },
    { workspace_id: 'ws_alpha', note: 'no-id-doc' } as any
  ];
  const legacyDocs = [
    { id: 'ok_2', workspaceId: 'ws_alpha' },
    { id: 'leak_2', workspaceId: 'unassigned' }
  ];

  const merged = mergeDualWorkspaceKeyDocs(primaryDocs, legacyDocs, 'ws_alpha');
  assert.equal(merged.length, 3);
  assert.equal(merged.some((d) => d.id === 'leak_1' || d.id === 'leak_2'), false);
  assert.equal(merged.some((d) => (d as any).note === 'no-id-doc'), true);
});

test('buildBackupManifest computes accurate per-collection counts, totalRecords, and metadata', () => {
  const manifest = buildBackupManifest(
    'ws_dubai',
    'Dubai HVAC LLC',
    {
      companies: [{ id: 'c1' }, { id: 'c2' }],
      quotations: [{ id: 'q1' }],
      projects: [],
      audit_logs: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }]
    },
    {
      exportedAt: '2026-12-29T00:00:00.000Z',
      appVersion: '0.75.0',
      includeDeleted: false
    }
  );

  assert.equal(manifest.exportedAt, '2026-12-29T00:00:00.000Z');
  assert.equal(manifest.workspaceId, 'ws_dubai');
  assert.equal(manifest.workspaceName, 'Dubai HVAC LLC');
  assert.equal(manifest.appVersion, '0.75.0');
  assert.equal(manifest.includeDeleted, false);
  assert.deepEqual(manifest.collections, ['companies', 'quotations', 'projects', 'audit_logs']);
  assert.deepEqual(manifest.counts, {
    companies: 2,
    quotations: 1,
    projects: 0,
    audit_logs: 3
  });
  assert.equal(manifest.totalRecords, 6);
});

test('buildWorkspaceBackupFilename and sanitizeFilenamePart neutralize forbidden characters and traversal', () => {
  const filename = buildWorkspaceBackupFilename(
    'Crm_Backup',
    'Al-Futtaim / Trading: "UAE" * <LLC> ../etc\\passwd',
    '2026-12-29'
  );
  assert.equal(filename.endsWith('.json'), true);
  assert.equal(/[\/\\:*?"<>|\x00-\x1f]/.test(filename), false);
  assert.equal(filename.includes('..'), false);
  assert.equal(filename.startsWith('Crm_Backup_'), true);
  assert.equal(filename.endsWith('_2026-12-29.json'), true);

  // Fallback when workspace name has only illegal characters
  const fallbackName = buildWorkspaceBackupFilename('backup', '///:::***???', '2026-12-29');
  assert.equal(fallbackName, 'backup_workspace_2026-12-29.json');

  // Verify sanitizeFilenamePart directly on empty/whitespace & maxLength
  assert.equal(sanitizeFilenamePart('   ', 'fallback'), 'fallback');
  assert.equal(sanitizeFilenamePart('A'.repeat(120), 'fallback', 32).length <= 32, true);
});

console.log(`backupIsolation tests complete: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
