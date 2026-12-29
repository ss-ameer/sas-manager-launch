import { db, auth, cleanUndefined, safeGetDocs, safeSetDoc, safeDeleteDoc, safeAddDoc, isQuotaCircuitBroken, resetQuotaCircuitBreaker, tripQuotaCircuitBreaker, isNonRetryableFirestoreError } from '../firebase';
import { doc, setDoc, updateDoc, deleteDoc, where } from 'firebase/firestore';
import { enqueueLocalMutation, getPendingMutations, removeLocalMutation, MutationItem } from './db';
import { sanitizeFirestorePayload } from './attachmentStorage';
import {
  WORKSPACE_BACKUP_COLLECTIONS,
  mergeDualWorkspaceKeyDocs,
  buildBackupManifest
} from '../utils/backupIsolation';
import packageJson from '../../package.json';

const APP_VERSION = packageJson.version || '0.75.0';

type SyncListener = (status: {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncedAt: Date | null;
  error: string | null;
}) => void;

class SyncEngine {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private lastSyncedAt: Date | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private timer: any = null;
  private nextRetryAtMap: Map<string, number> = new Map();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        resetQuotaCircuitBreaker();
        this.notify();
        this.processQueue();
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notify();
      });


      // Purge massive queue items that are blocking
      getPendingMutations().then(async (queue) => {
        for (const item of queue) {
          if (item.entity === 'audit_logs') {
            const size = JSON.stringify(item.payload).length;
            if (size > 800000) {
              console.warn(`[SyncEngine] Proactively dropping oversized audit_logs mutation from queue:`, item.id);
              await removeLocalMutation(item.id);
            }
          } else if (item.entity === 'enquiries') {
            const size = JSON.stringify(item.payload).length;
            if (size > 700000) {
              console.warn(`[SyncEngine] Sanitizing oversized enquiry payload in queue:`, item.id);
              item.payload = sanitizeFirestorePayload(item.payload);
            }
          }
        }
      });
      // Periodic queue check every 5 seconds
      this.timer = setInterval(() => {
        if (this.isOnline && !this.isSyncing) {
          this.processQueue();
        }
      }, 5000);
    }
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    // Initial emission
    this.getPendingCount().then((pendingCount) => {
      listener({
        isOnline: this.isOnline,
        isSyncing: this.isSyncing,
        pendingCount,
        lastSyncedAt: this.lastSyncedAt,
        error: this.lastError
      });
    });

    return () => {
      this.listeners.delete(listener);
    };
  }

  private async notify() {
    const pendingCount = await this.getPendingCount();
    const state = {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pendingCount,
      lastSyncedAt: this.lastSyncedAt,
      error: this.lastError
    };

    this.listeners.forEach((listener) => listener(state));
  }

  public async getPendingCount(): Promise<number> {
    const mutations = await getPendingMutations();
    return mutations.length;
  }

  /**
   * Enqueue a mutation for optimistic execution
   */
  public async enqueue(entity: string, action: 'create' | 'update' | 'delete' | 'set', docId: string, payload?: any): Promise<void> {
    const mutation: MutationItem = {
      id: `mut_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      entity,
      action,
      docId,
      payload: payload ? JSON.parse(JSON.stringify(payload)) : undefined,
      timestamp: Date.now(),
      retryCount: 0
    };

    await enqueueLocalMutation(mutation);
    this.notify();

    // Trigger immediate background sync attempt if online
    if (this.isOnline && !this.isSyncing) {
      this.processQueue();
    }
  }

  /**
   * Background process queue worker
   */
  public async processQueue(): Promise<void> {
    if (!this.isOnline || this.isSyncing || !auth.currentUser || isQuotaCircuitBroken()) return;

    const queue = await getPendingMutations();
    if (queue.length === 0) return;

    this.isSyncing = true;
    this.notify();

    try {
      const now = Date.now();
      // Process items sequentially to guarantee order per entity
      for (const item of queue) {
        if (!this.isOnline || isQuotaCircuitBroken()) break;

        const nextRetryAt = this.nextRetryAtMap.get(item.id) || 0;
        if (nextRetryAt > now) {
          continue;
        }

        try {
          const payload = item.payload ? cleanUndefined(sanitizeFirestorePayload(item.payload)) : item.payload;
          const docRef = doc(db, item.entity, item.docId);
          if (item.action === 'create' || item.action === 'set') {
            await setDoc(docRef, payload, { merge: true });
          } else if (item.action === 'update') {
            await updateDoc(docRef, payload);
          } else if (item.action === 'delete') {
            await deleteDoc(docRef);
          }

          // Successfully synchronized to Firestore
          await removeLocalMutation(item.id);
          this.nextRetryAtMap.delete(item.id);
          this.lastSyncedAt = new Date();
          this.lastError = null;
        } catch (err: any) {
          this.lastError = err?.message || 'Sync error occurred';

          // Immediately drop non-retryable errors (permission-denied, invalid-argument, unauthenticated)
          if (isNonRetryableFirestoreError(err)) {
            console.error(`[SyncEngine] Dropping non-retryable mutation ${item.id} (${item.entity}:${item.action}):`, err?.code || err?.message);
            await removeLocalMutation(item.id);
            this.nextRetryAtMap.delete(item.id);
            continue;
          }

          const errCode = String(err?.code || '').toLowerCase();
          const errMsg = String(err?.message || '').toLowerCase();
          if (errCode === 'resource-exhausted' || errMsg.includes('resource-exhausted') || errMsg.includes('quota')) {
            tripQuotaCircuitBreaker(60_000);
          }

          if (!item.retryCount) {
            console.debug(`[SyncEngine] Deferred sync for ${item.id} (${item.entity}:${item.action}) to local queue.`);
          }

          item.retryCount = (item.retryCount || 0) + 1;

          if (item.retryCount > 10) {
            console.error(`[SyncEngine] Dropping un-syncable mutation ${item.id} after 10 attempts.`);
            await removeLocalMutation(item.id);
            this.nextRetryAtMap.delete(item.id);
          } else {
            const backoffMs = Math.min(60_000, 5_000 * Math.pow(2, item.retryCount - 1));
            this.nextRetryAtMap.set(item.id, Date.now() + backoffMs);
            await enqueueLocalMutation(item);
          }
          break; // Stop loop and retry after backoff
        }
      }
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }
}

export const syncEngine = new SyncEngine();

/**
 * Fetch and compile full JSON export data for a workspace across all verified
 * workspace-scoped Firestore collections (dual-key queried & deduplicated).
 */
export async function exportWorkspaceData(wsId: string, wsName?: string): Promise<any> {
  const recordsMap: Record<string, any[]> = {};
  const counts: Record<string, number> = {};

  for (const col of WORKSPACE_BACKUP_COLLECTIONS) {
    try {
      const [snap1, snap2] = await Promise.all([
        safeGetDocs(col, where('workspace_id', '==', wsId)),
        safeGetDocs(col, where('workspaceId', '==', wsId))
      ]);

      const primaryDocs =
        snap1 && !snap1.empty
          ? snap1.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
          : [];
      const legacyDocs =
        snap2 && !snap2.empty
          ? snap2.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
          : [];

      const items = mergeDualWorkspaceKeyDocs(primaryDocs, legacyDocs, wsId);
      recordsMap[col] = items;
      counts[col] = items.length;
    } catch (err) {
      console.warn(`[SyncEngine] Skipping collection "${col}" during workspace export:`, err);
      recordsMap[col] = [];
      counts[col] = 0;
    }
  }

  const exportedAt = new Date().toISOString();
  const resolvedName = wsName || wsId;
  const manifest = buildBackupManifest(wsId, resolvedName, recordsMap, {
    exportedAt,
    appVersion: APP_VERSION
  });

  return {
    workspace_id: wsId,
    workspace_name: resolvedName,
    exported_at: exportedAt,
    app_version: APP_VERSION,
    manifest,
    data: recordsMap,
    counts
  };
}

const BACKUP_COLLECTION_ALT_KEYS: Partial<Record<string, string>> = {
  call_logs: 'callLogs',
  activity_logs: 'activityLogs',
  audit_logs: 'auditLogs',
  supplier_bills: 'supplierBills',
  stock_movements: 'stockMovements',
  workspace_document_profiles: 'workspaceDocumentProfiles',
  quotation_presets: 'quotationPresets',
  dropdown_enquiry_sources: 'enquirySources',
  dropdown_product_categories: 'productCategories',
  dropdown_units: 'units'
};

/**
 * Import workspace data from a JSON object and write all verified collections to Firestore under targetWsId
 */
export async function importWorkspaceData(
  targetWsId: string,
  jsonPayload: any,
  mode: 'merge' | 'replace' = 'merge',
  onProgress?: (msg: string) => void
): Promise<{ success: boolean; importedCounts: Record<string, number> }> {
  const importedCounts: Record<string, number> = {};
  const collections = WORKSPACE_BACKUP_COLLECTIONS.map((colName) => {
    importedCounts[colName] = 0;
    return {
      key: colName,
      altKey: BACKUP_COLLECTION_ALT_KEYS[colName] || colName,
      colName
    };
  });

  // If replace mode is requested, wipe all existing workspace records first
  if (mode === 'replace') {
    onProgress?.('Wiping existing workspace records...');
    for (const col of collections) {
      try {
        const docIdsToDelete = new Set<string>();
        const [snap1, snap2] = await Promise.all([
          safeGetDocs(col.colName, where('workspace_id', '==', targetWsId)),
          safeGetDocs(col.colName, where('workspaceId', '==', targetWsId))
        ]);

        if (snap1 && !snap1.empty) {
          for (const docSnap of snap1.docs) {
            docIdsToDelete.add(docSnap.id);
          }
        }
        if (snap2 && !snap2.empty) {
          for (const docSnap of snap2.docs) {
            docIdsToDelete.add(docSnap.id);
          }
        }

        for (const id of docIdsToDelete) {
          await safeDeleteDoc(col.colName, id);
        }
      } catch (err) {
        console.warn(`[SyncEngine] Error wiping collection "${col.colName}" during replace:`, err);
      }
    }
  }

  const dataMap = jsonPayload.data || jsonPayload;

  // Calculate total records to restore
  let totalRecords = 0;
  for (const col of collections) {
    const rawItems = dataMap[col.key] || dataMap[col.altKey] || [];
    if (Array.isArray(rawItems)) {
      totalRecords += rawItems.length;
    }
  }

  onProgress?.(`Restoring ${totalRecords} records...`);

  for (const col of collections) {
    const rawItems = dataMap[col.key] || dataMap[col.altKey] || [];
    if (Array.isArray(rawItems) && rawItems.length > 0) {
      for (const rawItem of rawItems) {
        const itemToSave = {
          ...rawItem,
          workspace_id: targetWsId,
          workspaceId: targetWsId
        };
        if (itemToSave.id) {
          await safeSetDoc(col.colName, itemToSave.id, itemToSave);
        } else {
          await safeAddDoc(col.colName, itemToSave);
        }
        importedCounts[col.key] = (importedCounts[col.key] || 0) + 1;
      }
    }
  }

  return { success: true, importedCounts };
}
