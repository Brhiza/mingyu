import { HISTORY_DB_NAME, HISTORY_DB_VERSION, HISTORY_META_STORE, HISTORY_RESULT_STORE, type HistoryDbRecordShape } from './history-db';
import {
  DIVINATION_RECORDS_STORAGE_KEY, decodeDivinationRecord, hasRenderableDivinationResult, parseJsonArray,
  type DivinationRecord, type NormalizedDivinationEntry,
} from './history-codec';

export type StoredDivinationRecord = DivinationRecord & { independentDraw?: true };
type StoredDivinationEntry = NormalizedDivinationEntry & { meta: StoredDivinationRecord };
const LOCAL_BACKUP_READ_ERROR = '读取本地备份记录失败，请检查浏览器存储状态后重试。';

export function decodeStoredDivinationRecord(raw: unknown): StoredDivinationEntry | null {
  const entry = decodeDivinationRecord(raw);
  if (!entry || (raw as Partial<StoredDivinationRecord>).independentDraw !== true) return entry;
  return { ...entry, meta: { ...entry.meta, independentDraw: true } };
}

export function decodeStoredDivinationHistory(raw: string | null, options?: { strict?: boolean }): StoredDivinationEntry[] {
  const parsed = parseJsonArray(raw);
  const rows = (parsed ?? []).flatMap((row) => decodeStoredDivinationRecord(row) ?? []);
  if (options?.strict && (parsed === null || rows.length !== parsed.length)) {
    throw new Error(LOCAL_BACKUP_READ_ERROR);
  }
  const replacements = new Map(rows.flatMap(({ meta, replaces }) =>
    replaces?.length ? [[meta.id, replaces] as const] : []));
  // Keep the codec's replacement-chain normalization when retaining the storage-only marker.
  for (const row of rows) {
    if (!row.replaces?.some((id) => replacements.has(id))) continue;
    const ids = new Set(row.replaces);
    for (const id of ids) {
      for (const previousId of replacements.get(id) ?? []) ids.add(previousId);
    }
    ids.delete(row.meta.id);
    row.replaces = [...ids];
  }
  return rows;
}

export function getHistoryLocalStorage(): Storage | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}

export function readLocalValue(key: string, storage = getHistoryLocalStorage()): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

function isPolicyDeniedLocalStorageError(cause: unknown): boolean {
  return typeof cause === 'object' && cause !== null && 'name' in cause && cause.name === 'SecurityError';
}

export function readLocalValueStrict(
  key: string,
  storage?: Storage,
  options?: { allowPolicyDeniedLocalStorageFallback?: boolean },
): string | null {
  try {
    return (storage ?? globalThis.localStorage)?.getItem(key) ?? null;
  } catch (cause) {
    if (options?.allowPolicyDeniedLocalStorageFallback && isPolicyDeniedLocalStorageError(cause)) {
      return null;
    }
    throw new Error(LOCAL_BACKUP_READ_ERROR, { cause });
  }
}

/** null indicates policy denial. A readable but absent history key decodes to an empty list. */
export function readStoredHistoryForImport(
  storage?: Storage,
  allowPolicyDeniedLocalStorageFallback = false,
): StoredDivinationEntry[] | null {
  let raw: string | null;
  try {
    raw = (storage ?? globalThis.localStorage)?.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? null;
  } catch (cause) {
    if (allowPolicyDeniedLocalStorageFallback && isPolicyDeniedLocalStorageError(cause)) return null;
    throw new Error('读取本地占卜历史失败，请检查浏览器存储状态后重试。', { cause });
  }
  try {
    return decodeStoredDivinationHistory(raw, { strict: true });
  } catch (cause) {
    throw new Error('本地占卜历史数据损坏，无法合并记录。', { cause });
  }
}

export function writeLocalValue(key: string, value: string, storage = getHistoryLocalStorage()): boolean {
  if (!storage) return false;
  try { storage.setItem(key, value); return true; } catch { return false; }
}

export function writeLocalJson(key: string, value: unknown, storage?: Storage): boolean {
  try {
    const encoded = JSON.stringify(value);
    return encoded !== undefined && writeLocalValue(key, encoded, storage);
  } catch {
    return false;
  }
}

export function removeLocalValue(key: string): void {
  try { getHistoryLocalStorage()?.removeItem(key); } catch {}
}

export interface HistoryImportSummary {
  added: number;
  conflicts: number;
  failed: boolean;
  skippedCapacity?: number;
}

export function createHistoryWriteQueue() {
  let tail = Promise.resolve();
  return function enqueue<T>(write: () => Promise<T>): Promise<T> {
    const pending = tail.then(async () => {
      const locks = globalThis.navigator?.locks;
      return typeof locks?.request === 'function' ? locks.request(DIVINATION_RECORDS_STORAGE_KEY, write) : write();
    });
    tail = pending.then(() => {}, () => {});
    return pending;
  };
}

/** 仅在配额不足时舍弃可从 IndexedDB 恢复的镜像元数据，保留本地独有的原盘。 */
export function writeHistoryMirror<T>(
  key: string,
  rows: readonly T[],
  isRecoverable: (row: T) => boolean,
): boolean {
  if (writeLocalJson(key, rows)) return true;
  const essential = rows.filter((row) => !isRecoverable(row));
  return essential.length < rows.length && writeLocalJson(key, essential);
}

interface StoredResultEntry {
  id: string;
  result: unknown;
  updatedAt: string;
}

let dbOpenPromise: Promise<IDBDatabase | null> | null = null;
let dbFactory: IDBFactory | undefined;

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

export function openHistoryDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  const factory = indexedDB;
  if (dbFactory !== factory) {
    dbFactory = factory;
    dbOpenPromise = null;
  }
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = factory.open(HISTORY_DB_NAME, HISTORY_DB_VERSION);
      let abandoned = false;
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(HISTORY_META_STORE)) {
          const metaStore = db.createObjectStore(HISTORY_META_STORE, { keyPath: 'id' });
          metaStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(HISTORY_RESULT_STORE)) {
          db.createObjectStore(HISTORY_RESULT_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        if (abandoned) { db.close(); return; }
        db.onversionchange = () => {
          db.close();
          if (dbOpenPromise === attempt) dbOpenPromise = null;
        };
        db.onclose = () => {
          if (dbOpenPromise === attempt) dbOpenPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => {
        abandoned = true;
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });

  const attempt = dbOpenPromise;
  void attempt.then((db) => {
    if (!db && dbOpenPromise === attempt) dbOpenPromise = null;
  });
  return attempt;
}

/** 清理无法被 IndexedDB Structured Clone 序列化的字段（如函数、DOM 节点等）。 */
function sanitizeForStructuredClone<T>(value: T): T {
  if (value === undefined || value === null) return value;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

export function awaitTransaction(tx: IDBTransaction): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onabort = () => resolve(false);
  });
}

export async function readAllHistoryRecordsFromDb<T extends HistoryDbRecordShape>(): Promise<T[] | null> {
  const db = await openHistoryDb();
  if (!db) return null;

  return new Promise<T[] | null>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_META_STORE, 'readonly');
      tx.onabort = () => resolve(null);
      const store = tx.objectStore(HISTORY_META_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as T[]) : [];
        list.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
        resolve(list);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}


export interface HistoryBatch<T, R> {
  entries: ReadonlyArray<{ meta: T; result?: unknown }>;
  deleteIds: readonly string[];
  result: R;
}

/** 在同一读写事务内规划并提交元数据、原盘与淘汰记录。 */
export async function updateHistoryBatchInDb<T extends HistoryDbRecordShape, R>(
  plan: (existing: T[], withOriginal: Set<string>, originalResults: ReadonlyMap<string, unknown>) => HistoryBatch<T, R>,
  originalIds?: ReadonlySet<string> | ((record: T) => boolean),
): Promise<R | null> {
  const db = await openHistoryDb();
  if (!db) return null;
  try {
    const tx = db.transaction([HISTORY_META_STORE, HISTORY_RESULT_STORE], 'readwrite');
    const completion = awaitTransaction(tx);
    let result: R | null = null;
    try {
      const metadata = tx.objectStore(HISTORY_META_STORE);
      const originals = tx.objectStore(HISTORY_RESULT_STORE);
      const request = metadata.getAll();
      request.onsuccess = () => {
        const existing = request.result as T[];
        const withOriginal = new Set<string>();
        const originalResults = new Map<string, unknown>();
        const commit = () => {
          try {
            const changes = plan(existing, withOriginal, originalResults);
            for (const { meta, result: original } of changes.entries) {
              metadata.put(sanitizeForStructuredClone(meta));
              if (original !== undefined) {
                originals.put({
                  id: meta.id,
                  updatedAt: meta.updatedAt,
                  result: sanitizeForStructuredClone(original),
                } satisfies StoredResultEntry);
              }
            }
            for (const id of changes.deleteIds) {
              metadata.delete(id);
              originals.delete(id);
            }
            result = changes.result;
          } catch {
            tx.abort();
          }
        };
        try {
          const needsResult = typeof originalIds === 'function' ? originalIds : undefined;
          const ids = typeof originalIds === 'function'
            ? existing.filter(originalIds).map(({ id }) => id)
            : originalIds?.size ? existing.map(({ id }) => id).filter((id) => originalIds.has(id)) : [];
          let remaining = ids.length;
          if (!remaining) commit();
          for (const id of ids) {
            const request = originals.get(id);
            request.onsuccess = () => {
              const original = (request.result as StoredResultEntry | undefined)?.result;
              if (hasRenderableDivinationResult(original)) {
                withOriginal.add(id);
                if (needsResult) originalResults.set(id, original);
              }
              if (--remaining === 0) commit();
            };
          }
        } catch {
          tx.abort();
        }
      };
    } catch {
      tx.abort();
    }
    return await completion ? result : null;
  } catch {
    return null;
  }
}

export async function deleteHistoryRecordsFromDb(ids: readonly string[]): Promise<boolean> {
  return ids.length === 0 || (await updateHistoryBatchInDb(() => ({
    entries: [], deleteIds: ids, result: true,
  }))) === true;
}

export async function getHistoryResultFromDb(id: string): Promise<unknown | undefined> {
  const db = await openHistoryDb();
  if (!db) return undefined;

  return new Promise<unknown | undefined>((resolve) => {
    let settled = false;
    const finish = (result?: unknown) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      const tx = db.transaction(HISTORY_RESULT_STORE, 'readonly');
      tx.onabort = () => finish();
      tx.onerror = () => finish();
      const req = tx.objectStore(HISTORY_RESULT_STORE).get(id);
      req.onsuccess = () => {
        const row = req.result as StoredResultEntry | undefined;
        finish(row?.result);
      };
      req.onerror = () => finish();
    } catch {
      finish();
    }
  });
}
