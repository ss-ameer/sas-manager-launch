import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getStorage, ref, uploadBytes, getDownloadURL, uploadBytesResumable } from 'firebase/storage';
import {
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  QueryConstraint
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { syncEngine } from './services/SyncEngine';
import { sanitizeFirestorePayload } from './services/attachmentStorage';

const app = initializeApp(firebaseConfig);
const targetDatabaseId = firebaseConfig.firestoreDatabaseId || '(default)';

const isEmbeddedIframe = (() => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
})();

const canUsePersistentCache = (() => {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && !isEmbeddedIframe;
  } catch {
    return false;
  }
})();

export let isPersistentCacheEnabled = false;

let firestoreInstance: any;
if (canUsePersistentCache) {
  try {
    // Enable persistent multi-tab IndexedDB cache in normal browser sessions so reloads and
    // returning tabs serve cached documents locally instead of re-downloading entire collections.
    firestoreInstance = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        experimentalAutoDetectLongPolling: true
      },
      targetDatabaseId
    );
    isPersistentCacheEnabled = true;
  } catch (persistErr) {
    console.warn('[Firestore] persistentLocalCache unavailable, falling back to memoryLocalCache:', persistErr);
  }
}

if (!firestoreInstance) {
  try {
    // Safe fallback for embedded preview iframes, Node/test environments, or restricted IndexedDB contexts.
    firestoreInstance = initializeFirestore(
      app,
      {
        localCache: memoryLocalCache(),
        experimentalAutoDetectLongPolling: true
      },
      targetDatabaseId
    );
  } catch (err: any) {
    try {
      firestoreInstance = getFirestore(app, targetDatabaseId);
    } catch (_) {
      throw err;
    }
  }
}

export const db = firestoreInstance; /* CRITICAL: The app will break without this line */
export const auth = getAuth(app);
export const storage = getStorage(app);

// Optional manual connection check helper (not called unconditionally on module load to save boot quota)
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let quotaCircuitBrokenUntil = 0;

export function isQuotaCircuitBroken(): boolean {
  return Date.now() < quotaCircuitBrokenUntil;
}

export function tripQuotaCircuitBreaker(durationMs = 60_000): void {
  quotaCircuitBrokenUntil = Math.max(quotaCircuitBrokenUntil, Date.now() + durationMs);
}

export function resetQuotaCircuitBreaker(): void {
  quotaCircuitBrokenUntil = 0;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    resetQuotaCircuitBreaker();
  });
}

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isNonRetryableFirestoreError(error: unknown): boolean {
  const code = String((error as any)?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'permission-denied' ||
    code === 'invalid-argument' ||
    code === 'unauthenticated' ||
    msg.includes('permission-denied') ||
    msg.includes('insufficient permissions') ||
    msg.includes('invalid-argument') ||
    msg.includes('unauthenticated')
  );
}

export function isNotFoundFirestoreError(error: unknown): boolean {
  const code = String((error as any)?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'not-found' ||
    msg.includes('no document to update') ||
    msg.includes('not_found') ||
    msg.includes('not-found')
  );
}

export interface TerminalCloudWriteError extends Error {
  isTerminalCloudError: true;
  code: string;
  operationType: OperationType;
  path: string | null;
}

export function isTerminalCloudWriteError(error: unknown): error is TerminalCloudWriteError {
  return Boolean(
    error &&
      typeof error === 'object' &&
      (error as any).isTerminalCloudError === true
  );
}

function createTerminalCloudWriteError(
  message: string,
  code: string,
  operationType: OperationType,
  path: string | null
): TerminalCloudWriteError {
  const err = new Error(message) as TerminalCloudWriteError;
  err.name = 'TerminalCloudWriteError';
  err.isTerminalCloudError = true;
  err.code = code;
  err.operationType = operationType;
  err.path = path;
  return err;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMsg = error instanceof Error ? error.message : String(error);
  const isQuotaError = errMsg.includes('Quota limit exceeded') || errMsg.includes('quota') || errMsg.includes('resource-exhausted') || (error as any)?.code === 'resource-exhausted';
  const isUnavailable =
    errMsg.includes('unavailable') ||
    errMsg.includes('Could not reach Cloud Firestore backend') ||
    errMsg.includes("Backend didn't respond") ||
    errMsg.includes('client is offline') ||
    errMsg.includes('Connection failed') ||
    (error as any)?.code === 'unavailable';
  const isPermissionError = errMsg.includes('insufficient permissions') || errMsg.includes('permission-denied') || (error as any)?.code === 'permission-denied';

  if (isQuotaError || isUnavailable) {
    tripQuotaCircuitBreaker(60_000);
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };

  if (isPermissionError) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw createTerminalCloudWriteError(
      JSON.stringify(errInfo),
      'permission-denied',
      operationType,
      path
    );
  } else if (!isQuotaError && !isUnavailable) {
    console.warn('Firestore Operation Warning: ', JSON.stringify(errInfo));
  }

  return errInfo;
}

function applySimulations() {
  const isQuota = typeof window !== 'undefined' && localStorage.getItem('omni_sim_firebase_quota') === 'true';
  const isOffline = typeof window !== 'undefined' && localStorage.getItem('omni_sim_offline_mode') === 'true';
  const latency = typeof window !== 'undefined' ? parseInt(localStorage.getItem('omni_sim_latency_ms') || '0', 10) : 0;
  return { isQuota, isOffline, latency };
}

const READ_MICRO_CACHE_TTL_MS = 5_000;
const inFlightReadMap = new Map<string, Promise<any>>();
const recentReadCacheMap = new Map<string, { collectionPath: string; value: any; expiresAt: number }>();

function serializeConstraint(c: any): string {
  if (!c || typeof c !== 'object') return String(c);
  try {
    const type = c.type || '';
    const field =
      c._field?.segments?.join('.') ||
      c.field?.segments?.join('.') ||
      c._field ||
      c.field ||
      '';
    const op = c._op || c.op || '';
    const val = c._value !== undefined ? c._value : c.value !== undefined ? c.value : c._limit ?? '';
    return `${type}:${field}:${op}:${JSON.stringify(val)}`;
  } catch {
    return String(c);
  }
}

export function invalidateReadMicroCache(collectionPath?: string): void {
  if (!collectionPath) {
    inFlightReadMap.clear();
    recentReadCacheMap.clear();
    return;
  }
  const prefixDoc = `doc:${collectionPath}/`;
  const prefixCol = `col:${collectionPath}:`;
  for (const key of Array.from(inFlightReadMap.keys())) {
    if (key.startsWith(prefixDoc) || key.startsWith(prefixCol)) {
      inFlightReadMap.delete(key);
    }
  }
  for (const [key, entry] of Array.from(recentReadCacheMap.entries())) {
    if (entry.collectionPath === collectionPath || key.startsWith(prefixDoc) || key.startsWith(prefixCol)) {
      recentReadCacheMap.delete(key);
    }
  }
}

// Wrapped safe helper methods to easily ensure error reporting + 5s micro-cache & in-flight deduplication
export async function safeGetDoc(collectionPath: string, docId: string, ...subPathSegments: string[]) {
  const path = [collectionPath, docId, ...subPathSegments].join('/');
  if (isQuotaCircuitBroken() || isBrowserOffline() || !auth.currentUser) {
    return null;
  }
  const { isQuota, isOffline, latency } = applySimulations();
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  if (isQuota || isOffline) {
    handleFirestoreError(new Error(`[SIMULATION] Firestore ${isQuota ? 'Quota Limit Exceeded' : 'Forced Offline'}`), OperationType.GET, path);
    return null;
  }

  const cacheKey = `doc:${path}`;
  const now = Date.now();
  const cached = recentReadCacheMap.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const existingInFlight = inFlightReadMap.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const reqPromise = (async () => {
    try {
      const docRef = doc(db, collectionPath, docId, ...subPathSegments);
      const snap = await getDoc(docRef);
      if (snap) {
        recentReadCacheMap.set(cacheKey, {
          collectionPath,
          value: snap,
          expiresAt: Date.now() + READ_MICRO_CACHE_TTL_MS
        });
      }
      return snap;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
      return null;
    } finally {
      inFlightReadMap.delete(cacheKey);
    }
  })();

  inFlightReadMap.set(cacheKey, reqPromise);
  return reqPromise;
}

export async function safeGetDocs(collectionPath: string, ...constraints: QueryConstraint[]) {
  if (isQuotaCircuitBroken() || isBrowserOffline() || !auth.currentUser) {
    return null;
  }
  const { isQuota, isOffline, latency } = applySimulations();
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  if (isQuota || isOffline) {
    handleFirestoreError(new Error(`[SIMULATION] Firestore ${isQuota ? 'Quota Limit Exceeded' : 'Forced Offline'}`), OperationType.LIST, collectionPath);
    return null;
  }

  const serializedConstraints = constraints.map(serializeConstraint).join('|');
  const cacheKey = `col:${collectionPath}:${serializedConstraints}`;
  const now = Date.now();
  const cached = recentReadCacheMap.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const existingInFlight = inFlightReadMap.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const reqPromise = (async () => {
    try {
      const colRef = collection(db, collectionPath);
      const q = query(colRef, ...constraints);
      const snap = await getDocs(q);
      if (snap) {
        recentReadCacheMap.set(cacheKey, {
          collectionPath,
          value: snap,
          expiresAt: Date.now() + READ_MICRO_CACHE_TTL_MS
        });
      }
      return snap;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, collectionPath);
      return null;
    } finally {
      inFlightReadMap.delete(cacheKey);
    }
  })();

  inFlightReadMap.set(cacheKey, reqPromise);
  return reqPromise;
}

export function cleanUndefined(obj: any): any {
  if (obj === undefined) {
    return null;
  }
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(cleanUndefined);
  }
  const result: any = {};
  for (const key of Object.keys(obj)) {
    result[key] = cleanUndefined(obj[key]);
  }
  return result;
}

export async function safeAddDoc(collectionPath: string, data: any) {
  invalidateReadMicroCache(collectionPath);
  const { isQuota, isOffline, latency } = applySimulations();
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  const localId = 'local_' + Date.now();
  const cleanedData = sanitizeFirestorePayload(cleanUndefined(data));

  if (isQuota || isOffline || isBrowserOffline() || !auth.currentUser) {
    if (isQuota || isOffline) {
      handleFirestoreError(new Error(`[SIMULATION] Firestore ${isQuota ? 'Quota Limit Exceeded' : 'Forced Offline'}`), OperationType.CREATE, collectionPath);
    }
    await syncEngine.enqueue(collectionPath, 'set', localId, cleanedData);
    return { id: localId } as any;
  }

  try {
    const colRef = collection(db, collectionPath);
    return await addDoc(colRef, cleanedData);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const isSizeError = errMsg.includes('maximum allowed size') || errMsg.includes('exceeds') || errMsg.includes('bytes');

    if (collectionPath === 'audit_logs' && isSizeError) {
      console.warn('[Firestore] Dropping massive audit log write to avoid offline queue blocking.');
      return { id: localId } as any;
    }

    if (isSizeError) {
      console.warn(`[Firestore] Document size exceeded 1MB on safeAddDoc for '${collectionPath}'. Forcing sanitized retry...`);
      try {
        const sanitized = sanitizeFirestorePayload(cleanedData);
        const colRef = collection(db, collectionPath);
        return await addDoc(colRef, sanitized);
      } catch (retryErr) {
        console.error('[Firestore] Sanitized retry on safeAddDoc failed:', retryErr);
      }
    }

    handleFirestoreError(error, OperationType.CREATE, collectionPath);
    if (!isNonRetryableFirestoreError(error)) {
      await syncEngine.enqueue(collectionPath, 'set', localId, cleanedData);
    }
    return { id: localId } as any;
  }
}

export async function safeSetDoc(collectionPath: string, docId: string, data: any, options: { merge?: boolean } = { merge: true }) {
  if (!docId || docId === 'undefined' || typeof docId !== 'string' || docId.trim() === '') {
    console.warn(`[safeSetDoc] Aborted write: invalid or undefined docId provided for collection '${collectionPath}'.`);
    return null;
  }
  const cleanId = docId.trim();
  const path = `${collectionPath}/${cleanId}`;
  invalidateReadMicroCache(collectionPath);
  const { isQuota, isOffline, latency } = applySimulations();
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  const cleanedData = sanitizeFirestorePayload(cleanUndefined(data));

  if (isQuota || isOffline || isBrowserOffline() || !auth.currentUser) {
    if (isQuota || isOffline) {
      handleFirestoreError(new Error(`[SIMULATION] Firestore ${isQuota ? 'Quota Limit Exceeded' : 'Forced Offline'}`), OperationType.WRITE, path);
    }
    await syncEngine.enqueue(collectionPath, 'set', docId, cleanedData);
    return null;
  }

  try {
    const docRef = doc(db, collectionPath, docId);
    return await (options?.merge === false
      ? setDoc(docRef, cleanedData)
      : setDoc(docRef, cleanedData, options));
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const isSizeError = errMsg.includes('maximum allowed size') || errMsg.includes('exceeds') || errMsg.includes('bytes');

    if (collectionPath === 'audit_logs' && isSizeError) {
      console.warn('[Firestore] Dropping massive audit log write to avoid offline queue blocking.');
      return null;
    }

    if (isSizeError) {
      console.warn(`[Firestore] Document size exceeded 1MB on safeSetDoc for '${path}'. Forcing sanitized retry...`);
      try {
        const sanitized = sanitizeFirestorePayload(cleanedData);
        const docRef = doc(db, collectionPath, docId);
        return await (options?.merge === false
          ? setDoc(docRef, sanitized)
          : setDoc(docRef, sanitized, options));
      } catch (retryErr) {
        console.error(`[Firestore] Sanitized retry on safeSetDoc failed for '${path}':`, retryErr);
        throw createTerminalCloudWriteError(
          `Cloud save rejected: document '${path}' exceeds the 1MB Firestore size limit even after media sanitization.`,
          'document-size-exceeded',
          OperationType.WRITE,
          path
        );
      }
    }

    handleFirestoreError(error, OperationType.WRITE, path);
    if (isNonRetryableFirestoreError(error)) {
      const code = String((error as any)?.code || 'non-retryable').toLowerCase();
      throw createTerminalCloudWriteError(
        `Cloud save rejected (${code}) for '${path}': ${errMsg}`,
        code,
        OperationType.WRITE,
        path
      );
    }
    await syncEngine.enqueue(collectionPath, 'set', docId, cleanedData);
    return null;
  }
}

export async function safeUpdateDoc(collectionPath: string, docId: string, data: any) {
  if (!docId || docId === 'undefined' || typeof docId !== 'string' || docId.trim() === '') {
    console.warn(`[safeUpdateDoc] Aborted update: invalid or undefined docId provided for collection '${collectionPath}'.`);
    return null;
  }
  const cleanId = docId.trim();
  const path = `${collectionPath}/${cleanId}`;
  invalidateReadMicroCache(collectionPath);
  const { isQuota, isOffline, latency } = applySimulations();
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  const cleanedData = sanitizeFirestorePayload(cleanUndefined(data));

  if (isQuota || isOffline || isBrowserOffline() || !auth.currentUser) {
    if (isQuota || isOffline) {
      handleFirestoreError(new Error(`[SIMULATION] Firestore ${isQuota ? 'Quota Limit Exceeded' : 'Forced Offline'}`), OperationType.UPDATE, path);
    }
    await syncEngine.enqueue(collectionPath, 'update', docId, cleanedData);
    return null;
  }

  try {
    const docRef = doc(db, collectionPath, docId);
    return await updateDoc(docRef, cleanedData);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const isSizeError = errMsg.includes('maximum allowed size') || errMsg.includes('exceeds') || errMsg.includes('bytes');

    if (isSizeError) {
      console.warn(`[Firestore] Document size exceeded 1MB on safeUpdateDoc for '${path}'. Forcing sanitized setDoc retry...`);
      try {
        const sanitized = sanitizeFirestorePayload(cleanedData);
        const docRef = doc(db, collectionPath, docId);
        return await setDoc(docRef, sanitized, { merge: true });
      } catch (retryErr) {
        console.error(`[Firestore] Sanitized retry on safeUpdateDoc failed for '${path}':`, retryErr);
        throw createTerminalCloudWriteError(
          `Cloud update rejected: document '${path}' exceeds the 1MB Firestore size limit even after media sanitization.`,
          'document-size-exceeded',
          OperationType.UPDATE,
          path
        );
      }
    }

    handleFirestoreError(error, OperationType.UPDATE, path);
    if (isNonRetryableFirestoreError(error)) {
      const code = String((error as any)?.code || 'non-retryable').toLowerCase();
      throw createTerminalCloudWriteError(
        `Cloud update rejected (${code}) for '${path}': ${errMsg}`,
        code,
        OperationType.UPDATE,
        path
      );
    }
    if (isNotFoundFirestoreError(error)) {
      try {
        const docRef = doc(db, collectionPath, docId);
        return await setDoc(docRef, cleanedData, { merge: true });
      } catch (fallbackErr) {
        if (isNonRetryableFirestoreError(fallbackErr)) {
          const fallbackCode = String((fallbackErr as any)?.code || 'non-retryable').toLowerCase();
          const fallbackMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
          throw createTerminalCloudWriteError(
            `Cloud update fallback rejected (${fallbackCode}) for '${path}': ${fallbackMsg}`,
            fallbackCode,
            OperationType.UPDATE,
            path
          );
        }
        await syncEngine.enqueue(collectionPath, 'set', docId, cleanedData);
        return null;
      }
    }
    await syncEngine.enqueue(collectionPath, 'update', docId, cleanedData);
    return null;
  }
}

export async function safeDeleteDoc(collectionPath: string, docId: string): Promise<boolean> {
  if (!docId || typeof docId !== 'string' || docId.trim() === '') {
    console.error(`[safeDeleteDoc Error] Missing or invalid docId for collection '${collectionPath}':`, docId);
    return false;
  }
  const cleanId = docId.trim();
  const path = `${collectionPath}/${cleanId}`;
  invalidateReadMicroCache(collectionPath);
  console.log(`[safeDeleteDoc] Initiating delete for document: ${path}`);

  const { isQuota, isOffline, latency } = applySimulations();
  if (latency > 0) await new Promise((r) => setTimeout(r, latency));

  if (isQuota || isOffline || isBrowserOffline() || !auth.currentUser) {
    if (isQuota || isOffline) {
      handleFirestoreError(new Error(`[SIMULATION] Firestore ${isQuota ? 'Quota Limit Exceeded' : 'Forced Offline'}`), OperationType.DELETE, path);
      console.warn(`[safeDeleteDoc] Operating in offline/quota simulation mode for ${path}. Enqueued local delete.`);
    }
    await syncEngine.enqueue(collectionPath, 'delete', cleanId);
    return true;
  }

  try {
    const docRef = doc(db, collectionPath, cleanId);
    await deleteDoc(docRef);
    console.log(`[safeDeleteDoc Success] Successfully deleted document: ${path}`);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    if (!isNonRetryableFirestoreError(error)) {
      console.error(`[safeDeleteDoc Failure] Failed to delete document ${path}. Enqueuing to syncEngine.`);
      await syncEngine.enqueue(collectionPath, 'delete', cleanId);
    }
    return false;
  }
}

export async function uploadAttachment(file: File, path: string): Promise<string> {
  return uploadAttachmentWithProgress(file, path, () => {});
}

export function uploadAttachmentWithProgress(
  file: File,
  path: string,
  onProgress: (percent: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    let completed = false;
    
    // Fallback helper
    const fallbackLocal = () => {
      if (completed) return;
      completed = true;
      console.warn("Using local FileReader fallback for attachment upload...");
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          onProgress(100);
          resolve(reader.result);
        } else {
          reject(new Error("Failed to convert file to data URL"));
        }
      };
      reader.onerror = (err) => reject(err || new Error("Failed to read file"));
      reader.readAsDataURL(file);
    };

    // INTENTIONAL OPTIMIZATION: Since the app is in the "Starter Tier" where Firebase Cloud Storage
    // is disabled/unprovisioned by Google (resulting in 404/CORS block), we directly trigger
    // the local FileReader fallback. This saves the user from waiting for a 4-second timeout,
    // avoids network/CORS error logs in the console, and provides instant, 100% free offline file attachment capability.
    const BYPASS_STORAGE = true;
    if (BYPASS_STORAGE) {
      fallbackLocal();
      return;
    }

    // Set a timeout of 4 seconds (4000ms). If Firebase storage takes longer or hangs, trigger fallback immediately!
    const timer = setTimeout(() => {
      if (!completed) {
        console.warn("Firebase Storage upload timed out after 4s, falling back to local storage sync...");
        fallbackLocal();
      }
    }, 4000);

    try {
      const fileRef = ref(storage, path);
      const uploadTask = uploadBytesResumable(fileRef, file);

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (completed) return;
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          onProgress(Math.round(progress));
        },
        (error) => {
          clearTimeout(timer);
          if (completed) return;
          console.warn("Firebase Storage upload failed:", error);
          fallbackLocal();
        },
        async () => {
          clearTimeout(timer);
          if (completed) return;
          completed = true;
          try {
            const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
            resolve(downloadUrl);
          } catch (urlErr) {
            console.warn("Failed to get download URL, falling back:", urlErr);
            fallbackLocal();
          }
        }
      );
    } catch (error) {
      clearTimeout(timer);
      fallbackLocal();
    }
  });
}
