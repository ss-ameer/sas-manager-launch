// Local IndexedDB & Storage helper for Omni Suite

const DB_NAME = 'omni_suite_db';
const DB_VERSION = 4;

const ALL_STORES = [
  'enquiries',
  'companies',
  'contacts',
  'call_logs',
  'activity_logs',
  'products',
  'metadata',
  'mutation_queue',
  'attachment_blobs',
  'quotations',
  'quotation_presets',
  'workspace_document_profiles',
  'projects'
];

export interface MutationItem {
  id: string;
  entity: string;
  action: 'create' | 'update' | 'delete' | 'set';
  docId: string;
  payload?: any;
  timestamp: number;
  retryCount: number;
}

export const BLOB_MEMORY_CACHE_MAX_BYTES = 25 * 1024 * 1024; // ~25 MB estimated string length
export const BLOB_MEMORY_CACHE_MAX_ENTRIES = 60;

/**
 * Bounded LRU in-memory cache for attachment base64 strings.
 * Caps both total estimated string length and entry count; IndexedDB remains
 * the durable backing store on cache miss.
 */
export class BoundedBlobLruCache {
  private readonly entries = new Map<string, string>();
  private currentBytes = 0;

  constructor(
    public readonly maxBytes: number = BLOB_MEMORY_CACHE_MAX_BYTES,
    public readonly maxEntries: number = BLOB_MEMORY_CACHE_MAX_ENTRIES
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get totalBytes(): number {
    return this.currentBytes;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): string | undefined {
    const existing = this.entries.get(key);
    if (existing === undefined) return undefined;
    // Refresh recency (move to most-recently-used tail)
    this.entries.delete(key);
    this.entries.set(key, existing);
    return existing;
  }

  set(key: string, value: string): void {
    if (!key || typeof value !== 'string') return;
    const prev = this.entries.get(key);
    if (prev !== undefined) {
      this.currentBytes = Math.max(0, this.currentBytes - prev.length);
      this.entries.delete(key);
    }

    const entryBytes = value.length;
    // Never pin a single blob larger than the entire RAM budget; IndexedDB still stores it
    if (entryBytes > this.maxBytes || this.maxEntries <= 0) {
      return;
    }

    // Evict least-recently-used entries until both entry count and byte budget allow insertion
    while (
      this.entries.size > 0 &&
      (this.entries.size >= this.maxEntries || this.currentBytes + entryBytes > this.maxBytes)
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldestVal !== undefined) {
        this.currentBytes = Math.max(0, this.currentBytes - oldestVal.length);
      }
    }

    this.entries.set(key, value);
    this.currentBytes += entryBytes;
  }

  delete(key: string): boolean {
    const existing = this.entries.get(key);
    if (existing === undefined) return false;
    this.entries.delete(key);
    this.currentBytes = Math.max(0, this.currentBytes - existing.length);
    return true;
  }

  clear(): void {
    this.entries.clear();
    this.currentBytes = 0;
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;
export const sharedBlobMemoryCache = new BoundedBlobLruCache(
  BLOB_MEMORY_CACHE_MAX_BYTES,
  BLOB_MEMORY_CACHE_MAX_ENTRIES
);

function getDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported in this environment'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      ALL_STORES.forEach((storeName) => {
        if (!db.objectStoreNames.contains(storeName)) {
          if (storeName === 'attachment_blobs') {
            db.createObjectStore(storeName, { keyPath: 'key' });
          } else {
            db.createObjectStore(storeName, { keyPath: 'id' });
          }
        }
      });
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      console.warn('IndexedDB failed to open, falling back to localStorage / memory');
      reject(request.error);
    };
  });

  return dbPromise;
}

export async function saveToLocalStore(storeName: string, items: any[]): Promise<void> {
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains(storeName)) {
      localStorage.setItem(`omni_idb_fallback_${storeName}`, JSON.stringify(items));
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const item of items) {
        if (item && item.id) {
          store.put(item);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    // Fallback to localStorage
    try {
      localStorage.setItem(`omni_idb_fallback_${storeName}`, JSON.stringify(items));
    } catch (_) {}
  }
}

export async function getFromLocalStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains(storeName)) {
      const saved = localStorage.getItem(`omni_idb_fallback_${storeName}`);
      return saved ? JSON.parse(saved) : [];
    }
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror = () => resolve([]);
    });
  } catch (e) {
    try {
      const saved = localStorage.getItem(`omni_idb_fallback_${storeName}`);
      return saved ? JSON.parse(saved) : [];
    } catch (_) {
      return [];
    }
  }
}

// Queue Storage Operations
export async function enqueueLocalMutation(mutation: MutationItem): Promise<void> {
  try {
    const db = await getDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('mutation_queue', 'readwrite');
      const store = tx.objectStore('mutation_queue');
      store.put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    const queue = getFallbackQueue();
    const existingIdx = queue.findIndex((m) => m.id === mutation.id);
    if (existingIdx >= 0) {
      queue[existingIdx] = mutation;
    } else {
      queue.push(mutation);
    }
    saveFallbackQueue(queue);
  }
}

export async function getPendingMutations(): Promise<MutationItem[]> {
  try {
    const db = await getDB();
    return new Promise((resolve) => {
      const tx = db.transaction('mutation_queue', 'readonly');
      const store = tx.objectStore('mutation_queue');
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result as MutationItem[]);
      req.onerror = () => resolve(getFallbackQueue());
    });
  } catch (e) {
    return getFallbackQueue();
  }
}

export async function removeLocalMutation(id: string): Promise<void> {
  try {
    const db = await getDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('mutation_queue', 'readwrite');
      const store = tx.objectStore('mutation_queue');
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    let queue = getFallbackQueue();
    queue = queue.filter((m) => m.id !== id);
    saveFallbackQueue(queue);
  }
}

function getFallbackQueue(): MutationItem[] {
  try {
    const saved = localStorage.getItem('omni_mutation_queue');
    return saved ? JSON.parse(saved) : [];
  } catch (_) {
    return [];
  }
}

function saveFallbackQueue(queue: MutationItem[]) {
  try {
    localStorage.setItem('omni_mutation_queue', JSON.stringify(queue));
  } catch (_) {}
}

export async function clearAllLocalStores(): Promise<void> {
  sharedBlobMemoryCache.clear();
  try {
    const db = await getDB();
    for (const storeName of ALL_STORES) {
      if (db.objectStoreNames.contains(storeName)) {
        try {
          await new Promise<void>((resolve) => {
            const tx = db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
        } catch (_) {}
      }
    }
  } catch (e) {
    console.warn('Failed clearing IndexedDB stores:', e);
  }
  try {
    localStorage.clear();
  } catch (_) {}
}

// Blob & File Attachment Local Storage (Unlimited local size in IDB, bounded LRU cache in RAM)
export async function saveAttachmentBlob(key: string, dataUrl: string): Promise<void> {
  if (!key || !dataUrl) return;
  sharedBlobMemoryCache.set(key, dataUrl);
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains('attachment_blobs')) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('attachment_blobs', 'readwrite');
      const store = tx.objectStore('attachment_blobs');
      store.put({ key, dataUrl, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('[saveAttachmentBlob] Storing in memory fallback:', e);
  }
}

export async function getAttachmentBlob(key: string): Promise<string | null> {
  if (!key) return null;
  const cached = sharedBlobMemoryCache.get(key);
  if (cached !== undefined) {
    return cached || null;
  }
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains('attachment_blobs')) return null;
    return new Promise((resolve) => {
      const tx = db.transaction('attachment_blobs', 'readonly');
      const store = tx.objectStore('attachment_blobs');
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result && req.result.dataUrl) {
          sharedBlobMemoryCache.set(key, req.result.dataUrl);
          resolve(req.result.dataUrl);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return sharedBlobMemoryCache.get(key) || null;
  }
}

export async function deleteAttachmentBlob(key: string): Promise<void> {
  if (!key) return;
  sharedBlobMemoryCache.delete(key);
  try {
    const db = await getDB();
    if (!db.objectStoreNames.contains('attachment_blobs')) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('attachment_blobs', 'readwrite');
      const store = tx.objectStore('attachment_blobs');
      store.delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn('[deleteAttachmentBlob] Failed to delete from IndexedDB:', e);
  }
}

