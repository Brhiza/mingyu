import {
  readBrowserStorage as getHistoryLocalStorage, readDatabaseRequest as readHistoryRequest, readLocalValue,
} from '../browser-storage';
import { HISTORY_DB_NAME, HISTORY_DB_VERSION, HISTORY_META_STORE, HISTORY_RESULT_STORE, isHistoryTombstoneRow, splitHistoryRows, type HistoryTombstoneRow, type HistoryDbRecordShape } from './history-db';
import {
  DIVINATION_RECORDS_STORAGE_KEY, decodeDivinationHistory, hasRenderableDivinationResult, parseJsonArray,
  type DivinationRecord, type NormalizedDivinationEntry,
} from './history-codec';

export {
  readBrowserStorage as getHistoryLocalStorage, readDatabaseRequest as readHistoryRequest, readLocalValue,
} from '../browser-storage';

export { decodeDivinationRecord as decodeStoredDivinationRecord, decodeDivinationHistory as decodeStoredDivinationHistory } from './history-codec';
export type StoredDivinationRecord = DivinationRecord;
const LOCAL_BACKUP_READ_ERROR = '读取本地备份记录失败，请检查浏览器存储状态后重试。';

export function isPolicyDeniedLocalStorageError(cause: unknown): boolean {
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
): NormalizedDivinationEntry[] | null {
  let raw: string | null;
  try {
    raw = (storage ?? globalThis.localStorage)?.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? null;
  } catch (cause) {
    if (allowPolicyDeniedLocalStorageFallback && isPolicyDeniedLocalStorageError(cause)) return null;
    throw new Error('读取本地占卜历史失败，请检查浏览器存储状态后重试。', { cause });
  }
  try {
    return decodeDivinationHistory(raw, { strict: true });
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
  processedIds?: string[];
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

export interface StoredResultEntry {
  id: string;
  result: unknown;
  updatedAt?: string;
}

let dbOpenPromise: Promise<IDBDatabase | null> | null = null;
let cachedDb: IDBDatabase | null = null;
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
    if (cachedDb) resetHistoryDbConnection(cachedDb);
    dbFactory = factory;
    dbOpenPromise = null;
  }
  if (dbOpenPromise) return dbOpenPromise;

  const attempt = new Promise<IDBDatabase | null>((resolve) => {
    let abandoned = false;
    const finish = (db: IDBDatabase | null) => {
      clearTimeout(timer);
      if (!db) {
        abandoned = true;
        if (dbOpenPromise === attempt) dbOpenPromise = null;
      }
      resolve(db);
    };
    const timer = setTimeout(() => finish(null), 5000);
    try {
      const request = factory.open(HISTORY_DB_NAME, HISTORY_DB_VERSION);
      request.onupgradeneeded = () => {
        if (abandoned) {
          request.transaction?.abort();
          return;
        }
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
        if (abandoned || dbOpenPromise !== attempt) { db.close?.(); return; }
        cachedDb = db;
        db.onversionchange = () => resetHistoryDbConnection(db);
        db.onclose = () => resetHistoryDbConnection(db);
        finish(db);
      };
      request.onerror = request.onblocked = () => finish(null);
    } catch {
      // Clear the cached attempt once it has been assigned.
      queueMicrotask(() => finish(null));
    }
  });
  dbOpenPromise = attempt;
  return attempt;
}

export function resetHistoryDbConnection(db: IDBDatabase): void {
  if (cachedDb === db) {
    cachedDb = null;
    dbOpenPromise = null;
  }
  db.close?.();
}

export function isClosedDbError(error: unknown): boolean {
  const detail = error as { name?: unknown; message?: unknown } | null | undefined;
  return detail?.name === 'InvalidStateError' ||
    (typeof detail?.message === 'string' && /connection.+(?:clos(?:ed|ing)|close.pending)|database.+(?:closed|closing)/i.test(detail.message));
}

export async function withHistoryDb<T>(operation: (db: IDBDatabase) => Promise<T>): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const db = await openHistoryDb();
    if (!db) return null;
    try {
      return await operation(db);
    } catch (error) {
      if (!isClosedDbError(error)) throw error;
      resetHistoryDbConnection(db);
    }
  }
  return null;
}

export function normalizeHistoryOriginal(result: unknown): unknown {
  try {
    const normalized: unknown = JSON.parse(JSON.stringify(result));
    if (hasRenderableDivinationResult(normalized)) return normalized;
  } catch {}
  throw new Error('占卜原盘无法编码为 JSON。');
}

function readHistoryTransaction<T>(tx: IDBTransaction, read: () => Promise<T>, requireCommit: boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    let committed = !requireCommit;
    let result: { value: T } | undefined;
    const finish = () => {
      if (committed && result) resolve(result.value);
    };
    tx.onabort = tx.onerror = (event) => {
      const request = event?.target as IDBRequest | null;
      reject(request?.error ?? tx.error ?? new Error('读取占卜历史事务失败。'));
    };
    if (requireCommit) tx.oncomplete = () => {
      committed = true;
      finish();
    };
    read().then((value) => {
      result = { value };
      finish();
    }, reject);
  });
}

export function originalAtRevision(meta: HistoryDbRecordShape, row?: StoredResultEntry): unknown {
  return row && (!meta.updatedAt || !row.updatedAt || meta.updatedAt === row.updatedAt) ? row.result : undefined;
}

const HISTORY_STORES = [HISTORY_META_STORE, HISTORY_RESULT_STORE];

export function readHistoryDb<T>(
  read: (tx: IDBTransaction) => Promise<T>,
  stores: string | string[] = HISTORY_STORES,
  requireCommit = false,
): Promise<T | null> {
  return withHistoryDb((db) => {
    const tx = db.transaction(stores, 'readonly');
    return readHistoryTransaction(tx, () => read(tx), requireCommit);
  });
}

export function readHistoryRowsFromStore<T>(tx: IDBTransaction, store: string): Promise<T[]> {
  return readHistoryRequest<T[]>(tx.objectStore(store).getAll());
}

export async function readHistoryMetadata<T extends HistoryDbRecordShape>(tx: IDBTransaction) {
  return splitHistoryRows<T>(await readHistoryRowsFromStore<T | HistoryTombstoneRow>(tx, HISTORY_META_STORE));
}

export async function readHistoryDbSnapshot<T extends HistoryDbRecordShape>() {
  return readHistoryDb(async (tx) => {
    const snapshot = await readHistoryMetadata<T>(tx);
    rememberHistoryDeletions(snapshot.tombstones.keys());
    snapshot.records.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    return snapshot;
  }, HISTORY_META_STORE).catch(() => null);
}

export async function readAllHistoryRecordsFromDb<T extends HistoryDbRecordShape>(): Promise<T[] | null> {
  return (await readHistoryDbSnapshot<T>())?.records ?? null;
}

export interface HistoryBatch<T, R> {
  entries: ReadonlyArray<{ meta: T; result?: unknown }>;
  deleteIds: readonly string[];
  tombstones?: readonly HistoryTombstoneRow[];
  result: R;
}

/** 在同一读写事务内规划并提交元数据、原盘与淘汰记录。 */
export async function updateHistoryBatchInDb<T extends HistoryDbRecordShape, R>(
  plan: (existing: T[], withOriginal: Set<string>, originalResults: ReadonlyMap<string, unknown>, tombstones: ReadonlyMap<string, HistoryTombstoneRow>) => HistoryBatch<T, R>,
  originalIds?: ReadonlySet<string> | ((record: T) => boolean),
): Promise<R | null> {
  return withHistoryDb(async (db) => {
    const tx = db.transaction(HISTORY_STORES, 'readwrite');
    const completion = new Promise<boolean>((resolve) => {
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
    });
    let result: R | null = null;
    let failure: unknown;
    const abort = (error: unknown) => { failure = error; tx.abort(); };
    try {
      const metadata = tx.objectStore(HISTORY_META_STORE);
      const originals = tx.objectStore(HISTORY_RESULT_STORE);
      const request = metadata.getAll();
      request.onsuccess = () => {
        const { records: existing, tombstones } = splitHistoryRows<T>(request.result);
        const byId = new Map(existing.map((row) => [row.id, row]));
        const originalResults = new Map<string, unknown>();
        const commit = () => {
          try {
            const changes = plan(existing, new Set(originalResults.keys()), originalResults, tombstones);
            for (const { meta, result: original } of changes.entries) {
              if (tombstones.has(meta.id)) throw new Error('该占卜历史已删除。');
              metadata.put(JSON.parse(JSON.stringify(meta)));
              const previous = byId.get(meta.id);
              if (original === undefined && previous && previous.updatedAt !== meta.updatedAt) originals.delete(meta.id);
              if (original !== undefined) {
                originals.put({
                  id: meta.id,
                  updatedAt: meta.updatedAt,
                  result: normalizeHistoryOriginal(original),
                } satisfies StoredResultEntry);
              }
            }
            for (const id of changes.deleteIds) {
              if (!tombstones.has(id)) metadata.delete(id);
              originals.delete(id);
            }
            for (const row of changes.tombstones ?? []) {
              metadata.put(row);
              originals.delete(row.id);
            }
            result = changes.result;
          } catch (error) {
            abort(error);
          }
        };
        try {
          const wanted = originalIds ? existing.filter(typeof originalIds === 'function'
            ? originalIds : ({ id }) => originalIds.has(id)) : [];
          let remaining = wanted.length;
          if (!remaining) commit();
          for (const row of wanted) {
            const request = originals.get(row.id);
            request.onsuccess = () => {
              const original = originalAtRevision(row, request.result);
              if (hasRenderableDivinationResult(original)) originalResults.set(row.id, original);
              if (--remaining === 0) commit();
            };
          }
        } catch (error) {
          abort(error);
        }
      };
    } catch (error) {
      abort(error);
    }
    if (await completion) return result;
    if (isClosedDbError(failure ?? tx.error)) throw failure ?? tx.error;
    return null;
  }).catch(() => null);
}

export async function readHistoryRecordWithResultFromDb<T extends HistoryDbRecordShape>(id: string) {
  return readHistoryDb(async (tx) => {
    const metadata = tx.objectStore(HISTORY_META_STORE);
    const [meta, original] = await Promise.all([
      typeof metadata.get === 'function'
        ? readHistoryRequest<T | HistoryTombstoneRow | undefined>(metadata.get(id))
        : readHistoryRowsFromStore<T | HistoryTombstoneRow>(tx, HISTORY_META_STORE).then((rows) => rows.find((row) => row.id === id)),
      readHistoryRequest<StoredResultEntry | undefined>(tx.objectStore(HISTORY_RESULT_STORE).get(id)),
    ]);
    const removed = isHistoryTombstoneRow(meta);
    if (removed) rememberHistoryDeletions([id]);
    return { meta, result: meta && !removed ? originalAtRevision(meta, original) : undefined };
  }).catch(() => null);
}

export async function getHistoryResultFromDb(id: string): Promise<unknown | undefined> {
  return (await readHistoryRecordWithResultFromDb(id))?.result;
}

export const LOCAL_HISTORY_DELETIONS_KEY = 'mingyu.v2.history.deleted';

const knownHistoryDeletions = new WeakMap<Storage, Set<string>>();

export function rememberHistoryDeletions(ids: Iterable<string>, storage = getHistoryLocalStorage()): void {
  if (!storage) return;
  const known = knownHistoryDeletions.get(storage) ?? new Set<string>();
  for (const id of ids) known.add(id);
  knownHistoryDeletions.set(storage, known);
}

export function readLocalHistoryDeletions(storage = getHistoryLocalStorage()): Set<string> {
  const stored = parseJsonArray(readLocalValue(LOCAL_HISTORY_DELETIONS_KEY, storage)) ?? [];
  const known = storage ? knownHistoryDeletions.get(storage) : undefined;
  return new Set([...stored.filter((id): id is string => typeof id === 'string'), ...(known ?? [])]);
}
