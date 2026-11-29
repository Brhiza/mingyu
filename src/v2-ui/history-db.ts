export const HISTORY_DB_NAME = 'mingyu-local-db';
export const HISTORY_DB_VERSION = 1;
export const HISTORY_META_STORE = 'divination_records';
export const HISTORY_RESULT_STORE = 'divination_results';

export interface HistoryDbRecordShape {
  id: string;
  updatedAt: string;
}

interface StoredResultEntry {
  id: string;
  result: unknown;
  updatedAt: string;
}

let dbOpenPromise: Promise<IDBDatabase | null> | null = null;

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function openHistoryDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(HISTORY_DB_NAME, HISTORY_DB_VERSION);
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
        db.onversionchange = () => {
          db.close();
          dbOpenPromise = null;
        };
        db.onclose = () => {
          dbOpenPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbOpenPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        dbOpenPromise = null;
        resolve(null);
      };
    } catch {
      dbOpenPromise = null;
      resolve(null);
    }
  });

  return dbOpenPromise;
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

function awaitTransaction(tx: IDBTransaction): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

export async function readAllHistoryRecordsFromDb<T extends HistoryDbRecordShape>(): Promise<T[] | null> {
  const db = await openHistoryDb();
  if (!db) return null;

  return new Promise<T[] | null>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_META_STORE, 'readonly');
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

export async function putHistoryRecordToDb<T extends HistoryDbRecordShape>(
  meta: T,
  result?: unknown,
): Promise<boolean> {
  const db = await openHistoryDb();
  if (!db) return false;

  try {
    const stores = result !== undefined ? [HISTORY_META_STORE, HISTORY_RESULT_STORE] : [HISTORY_META_STORE];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(HISTORY_META_STORE).put(sanitizeForStructuredClone(meta));
    if (result !== undefined) {
      const resultEntry: StoredResultEntry = {
        id: meta.id,
        result: sanitizeForStructuredClone(result),
        updatedAt: meta.updatedAt,
      };
      tx.objectStore(HISTORY_RESULT_STORE).put(resultEntry);
    }
    return await awaitTransaction(tx);
  } catch {
    return false;
  }
}

export async function putHistoryBatchToDb<T extends HistoryDbRecordShape>(
  entries: ReadonlyArray<{ meta: T; result?: unknown }>,
): Promise<boolean> {
  if (entries.length === 0) return true;
  const db = await openHistoryDb();
  if (!db) return false;

  try {
    const hasAnyResult = entries.some((e) => e.result !== undefined);
    const stores = hasAnyResult ? [HISTORY_META_STORE, HISTORY_RESULT_STORE] : [HISTORY_META_STORE];
    const tx = db.transaction(stores, 'readwrite');
    const metaStore = tx.objectStore(HISTORY_META_STORE);
    const resultStore = hasAnyResult ? tx.objectStore(HISTORY_RESULT_STORE) : null;

    for (const entry of entries) {
      metaStore.put(sanitizeForStructuredClone(entry.meta));
      if (resultStore && entry.result !== undefined) {
        const resultEntry: StoredResultEntry = {
          id: entry.meta.id,
          result: sanitizeForStructuredClone(entry.result),
          updatedAt: entry.meta.updatedAt,
        };
        resultStore.put(resultEntry);
      }
    }
    return await awaitTransaction(tx);
  } catch {
    return false;
  }
}

export async function deleteHistoryRecordsFromDb(ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  const db = await openHistoryDb();
  if (!db) return false;

  try {
    const tx = db.transaction([HISTORY_META_STORE, HISTORY_RESULT_STORE], 'readwrite');
    const metaStore = tx.objectStore(HISTORY_META_STORE);
    const resultStore = tx.objectStore(HISTORY_RESULT_STORE);
    for (const id of ids) {
      metaStore.delete(id);
      resultStore.delete(id);
    }
    return await awaitTransaction(tx);
  } catch {
    return false;
  }
}

export async function getHistoryResultFromDb(id: string): Promise<unknown | undefined> {
  const db = await openHistoryDb();
  if (!db) return undefined;

  return new Promise<unknown | undefined>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_RESULT_STORE, 'readonly');
      const req = tx.objectStore(HISTORY_RESULT_STORE).get(id);
      req.onsuccess = () => {
        const row = req.result as StoredResultEntry | undefined;
        resolve(row?.result);
      };
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function getAllHistoryResultsFromDb(): Promise<Map<string, unknown>> {
  const resultMap = new Map<string, unknown>();
  const db = await openHistoryDb();
  if (!db) return resultMap;

  return new Promise<Map<string, unknown>>((resolve) => {
    try {
      const tx = db.transaction(HISTORY_RESULT_STORE, 'readonly');
      const req = tx.objectStore(HISTORY_RESULT_STORE).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as StoredResultEntry[]) : [];
        for (const row of rows) {
          if (row && typeof row.id === 'string' && row.result !== undefined) {
            resultMap.set(row.id, row.result);
          }
        }
        resolve(resultMap);
      };
      req.onerror = () => resolve(resultMap);
    } catch {
      resolve(resultMap);
    }
  });
}
