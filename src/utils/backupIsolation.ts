/**
 * Canonical workspace backup collection registry, strict tenant-isolation filters,
 * dual-key (`workspace_id` / legacy `workspaceId`) deduplication, manifest builder,
 * and safe backup filename formatting.
 *
 * Pure TypeScript module (zero React or Firebase imports) so it can be shared across
 * services, UI components, and Node unit tests.
 */

import { sanitizeFilenamePart } from './csvExport';

/**
 * Complete, codebase-verified list of workspace-scoped Firestore collections.
 * Every collection name here corresponds directly to an active Firestore read/write
 * path in `src/` (note: Purchase Orders, Delivery Notes, Payment Vouchers, Proforma
 * Invoices, Tax Invoices, Receipts, and Credit Notes are stored in `quotations`).
 */
export const WORKSPACE_BACKUP_COLLECTIONS = [
  // 6 legacy core collections (preserved in original order for backward compatibility)
  'companies',
  'contacts',
  'enquiries',
  'call_logs',
  'products',
  'salespersons',
  // Expanded verified business collections
  'activity_logs',
  'quotations',
  'projects',
  'supplier_bills',
  'stock_movements',
  'workspace_document_profiles',
  'quotation_presets',
  'audit_logs',
  'invites',
  // Verified workspace dropdown & configuration collections
  'dropdown_configs',
  'dropdown_enquiry_sources',
  'dropdown_product_categories',
  'dropdown_units',
  'dropdown_call_statuses',
  'dropdown_call_outcomes',
  'dropdown_call_purposes',
  'dropdown_company_relationships',
  'dropdown_company_temperatures'
] as const;

export type WorkspaceBackupCollectionName =
  (typeof WORKSPACE_BACKUP_COLLECTIONS)[number];

export interface FilterWorkspaceRecordsOptions {
  /**
   * When `false` (default), records with `is_deleted === true` or `deleted === true`
   * are excluded from workspace exports and active views.
   */
  includeDeleted?: boolean;
  /**
   * When `true` AND `workspaceId === 'ws_default'`, legacy records that have neither
   * `workspace_id` nor `workspaceId` are included. Defaults to `false` (strict isolation).
   */
  allowUnscopedForDefaultWorkspace?: boolean;
}

/**
 * Resolves a record's owning workspace identifier across both canonical `workspace_id`
 * and legacy `workspaceId` fields, returning `undefined` when missing or blank.
 */
export function getRecordWorkspaceId(record: unknown): string | undefined {
  if (!record || typeof record !== 'object') return undefined;
  const rec = record as Record<string, unknown>;
  const raw =
    typeof rec.workspace_id === 'string' && rec.workspace_id.trim() !== ''
      ? rec.workspace_id.trim()
      : typeof rec.workspaceId === 'string' && rec.workspaceId.trim() !== ''
      ? rec.workspaceId.trim()
      : undefined;
  return raw;
}

/**
 * Returns `true` when a record is soft-deleted (`is_deleted === true` or legacy `deleted === true`).
 */
export function isRecordSoftDeleted(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const rec = record as Record<string, unknown>;
  return rec.is_deleted === true || rec.deleted === true;
}

/**
 * Strictly scopes an array of records to a single workspace (`workspace_id` or legacy
 * `workspaceId`), rejecting other workspaces and unassigned/unscoped leaks by default,
 * and excluding soft-deleted records unless `includeDeleted: true` is explicitly passed.
 *
 * Fail-closed: if `workspaceId` is missing/blank, returns `[]`.
 */
export function filterRecordsForWorkspace<T extends Record<string, any>>(
  records: readonly T[] | null | undefined,
  workspaceId: string | null | undefined,
  options?: FilterWorkspaceRecordsOptions
): T[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  const targetWsId = String(workspaceId || '').trim();
  if (!targetWsId) return [];

  const includeDeleted = Boolean(options?.includeDeleted);
  const allowUnscopedDefault =
    Boolean(options?.allowUnscopedForDefaultWorkspace) && targetWsId === 'ws_default';

  return records.filter((rec) => {
    if (!rec || typeof rec !== 'object') return false;
    if (!includeDeleted && isRecordSoftDeleted(rec)) return false;

    const recWsId = getRecordWorkspaceId(rec);
    if (!recWsId) {
      return allowUnscopedDefault;
    }
    return recWsId === targetWsId;
  });
}

/**
 * Merges and deduplicates documents fetched via dual Firestore queries
 * (`where('workspace_id', '==', wsId)` + legacy `where('workspaceId', '==', wsId)`),
 * preserving primary query records on ID collision and optionally enforcing workspace
 * match as defense-in-depth.
 */
export function mergeDualWorkspaceKeyDocs<T extends { id?: string; [key: string]: any }>(
  primaryDocs: readonly T[] | null | undefined,
  legacyDocs: readonly T[] | null | undefined,
  expectedWorkspaceId?: string
): T[] {
  const byId = new Map<string, T>();
  const noIdDocs: T[] = [];
  const targetWs = expectedWorkspaceId ? String(expectedWorkspaceId).trim() : '';

  const ingest = (list: readonly T[] | null | undefined) => {
    if (!Array.isArray(list)) return;
    for (const doc of list) {
      if (!doc || typeof doc !== 'object') continue;
      if (targetWs) {
        const recWs = getRecordWorkspaceId(doc);
        if (recWs !== targetWs) continue;
      }
      const id = typeof doc.id === 'string' && doc.id.trim() !== '' ? doc.id.trim() : '';
      if (id) {
        if (!byId.has(id)) {
          byId.set(id, doc);
        }
      } else {
        noIdDocs.push(doc);
      }
    }
  };

  ingest(primaryDocs);
  ingest(legacyDocs);

  return [...Array.from(byId.values()), ...noIdDocs];
}

export interface WorkspaceBackupManifest {
  exportedAt: string;
  workspaceId: string;
  workspaceName: string;
  appVersion?: string;
  includeDeleted?: boolean;
  collections: string[];
  counts: Record<string, number>;
  totalRecords: number;
}

/**
 * Builds a structured summary manifest for workspace JSON backups so callers and
 * restore wizards can verify completeness across all backed-up collections.
 */
export function buildBackupManifest(
  workspaceId: string,
  workspaceName: string,
  recordsMap: Record<string, readonly unknown[]>,
  options?: {
    exportedAt?: string;
    appVersion?: string;
    includeDeleted?: boolean;
  }
): WorkspaceBackupManifest {
  const exportedAt = options?.exportedAt || new Date().toISOString();
  const collections = Object.keys(recordsMap);
  const counts: Record<string, number> = {};
  let totalRecords = 0;

  for (const col of collections) {
    const len = Array.isArray(recordsMap[col]) ? recordsMap[col].length : 0;
    counts[col] = len;
    totalRecords += len;
  }

  return {
    exportedAt,
    workspaceId,
    workspaceName: workspaceName || workspaceId,
    ...(options?.appVersion ? { appVersion: options.appVersion } : {}),
    ...(typeof options?.includeDeleted === 'boolean'
      ? { includeDeleted: options.includeDeleted }
      : {}),
    collections,
    counts,
    totalRecords
  };
}

/**
 * Formats a sanitized `.json` filename for workspace backups using `sanitizeFilenamePart`.
 */
export function buildWorkspaceBackupFilename(
  prefix: string,
  workspaceNameOrId: string,
  dateStamp?: string
): string {
  const safePrefix = sanitizeFilenamePart(prefix, 'workspace_backup', 40);
  const safeWs = sanitizeFilenamePart(workspaceNameOrId, 'workspace', 48);
  const dateStr =
    dateStamp && dateStamp.trim()
      ? sanitizeFilenamePart(dateStamp, new Date().toISOString().slice(0, 10), 20)
      : new Date().toISOString().slice(0, 10);
  return `${safePrefix}_${safeWs}_${dateStr}.json`;
}
