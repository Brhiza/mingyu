import { readBrowserStorage as getHistoryLocalStorage } from '../browser-storage';
import { DIVINATION_RECORDS_STORAGE_KEY } from './case-codec';
import {
  decodeDivinationHistory,
  hasRenderableDivinationResult,
  type DivinationRecord,
  type NormalizedDivinationEntry,
} from './divination-codec';
import {
  HISTORY_META_STORE,
  HISTORY_RESULT_STORE,
  splitHistoryRows,
  type HistoryDbRecordShape,
  type HistoryTombstoneRow,
} from './history-db';
import {
  HISTORY_STORES,
  getHistoryResultFromDb,
  isClosedDbError,
  isIndexedDbAvailable,
  normalizeHistoryOriginal,
  openHistoryDb,
  originalAtRevision,
  readAllHistoryRecordsFromDb,
  readHistoryDb,
  readHistoryDbSnapshot,
  readHistoryMetadata,
  readHistoryRecordWithResultFromDb,
  readHistoryRowsFromStore,
  resetHistoryDbConnection,
  withHistoryDb,
  type StoredResultEntry,
} from './history-idb-connection';

export {
  readBrowserStorage as getHistoryLocalStorage,
  readDatabaseRequest as readHistoryRequest,
  readLocalValue,
} from '../browser-storage';
export {
  decodeDivinationRecord as decodeStoredDivinationRecord,
  decodeDivinationHistory as decodeStoredDivinationHistory,
} from './divination-codec';
export {
  getHistoryResultFromDb,
  isClosedDbError,
  isIndexedDbAvailable,
  normalizeHistoryOriginal,
  openHistoryDb,
  originalAtRevision,
  readAllHistoryRecordsFromDb,
  readHistoryDb,
  readHistoryDbSnapshot,
  readHistoryMetadata,
  readHistoryRecordWithResultFromDb,
  readHistoryRowsFromStore,
  resetHistoryDbConnection,
  withHistoryDb,
  type StoredResultEntry,
};

export type StoredDivinationRecord = DivinationRecord;

export const LOCAL_BACKUP_READ_ERROR = '读取本地备份记录失败，请检查浏览器存储状态后重试。';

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
  options?: { onError?: (error: unknown) => void },
): Promise<R | null> {
  return withHistoryDb(async (db) => {
    const tx = db.transaction(HISTORY_STORES, 'readwrite');
    let settled = false;
    let resolveCompletion!: (value: boolean) => void;
    let failure: unknown;
    const completion = new Promise<boolean>((resolve) => {
      resolveCompletion = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      tx.oncomplete = () => resolveCompletion(true);
      tx.onerror = (event) => {
        const request = event?.target as IDBRequest | null;
        failure ??= request?.error ?? tx.error;
      };
      tx.onabort = () => resolveCompletion(false);
    });
    let result: R | null = null;
    const abort = (error: unknown) => {
      failure ??= error;
      try { tx.abort?.(); } catch {}
      resolveCompletion(false);
    };
    try {
      const metadata = tx.objectStore(HISTORY_META_STORE);
      const originals = tx.objectStore(HISTORY_RESULT_STORE);
      const request = metadata.getAll();
      request.onerror = () => { failure ??= request.error ?? tx.error; };
      request.onsuccess = () => {
        try {
          const rows = request.result;
          if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object' || typeof (row as { id?: unknown }).id !== 'string' || !(row as { id: string }).id)) {
            throw new Error('占卜历史数据损坏。');
          }
          const { records: existing, tombstones } = splitHistoryRows<T>(rows);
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
          const wanted = originalIds ? existing.filter(typeof originalIds === 'function'
            ? originalIds : ({ id }) => originalIds.has(id)) : [];
          let remaining = wanted.length;
          if (!remaining) commit();
          for (const row of wanted) {
            const req = originals.get(row.id);
            req.onerror = () => { failure ??= req.error ?? tx.error; };
            req.onsuccess = () => {
              try {
                const original = originalAtRevision(row, req.result);
                if (hasRenderableDivinationResult(original)) originalResults.set(row.id, original);
                if (--remaining === 0) commit();
              } catch (error) {
                abort(error);
              }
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
    const cause = failure ?? tx.error;
    if (isClosedDbError(cause)) throw cause;
    options?.onError?.(cause);
    return null;
  }).catch((error) => {
    options?.onError?.(error);
    return null;
  });
}
