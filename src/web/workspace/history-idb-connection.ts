import { warnDev } from '../../lib/dev-log';
import { readDatabaseRequest as readHistoryRequest } from '../browser-storage';
import { hasRenderableDivinationResult } from './divination-codec';
import {
  HISTORY_DB_NAME,
  HISTORY_DB_VERSION,
  HISTORY_META_STORE,
  HISTORY_RESULT_STORE,
  isHistoryTombstoneRow,
  splitHistoryRows,
  type HistoryDbRecordShape,
  type HistoryTombstoneRow,
} from './history-db';

export const HISTORY_STORES = [HISTORY_META_STORE, HISTORY_RESULT_STORE];

export interface StoredResultEntry {
  id: string;
  result: unknown;
  updatedAt?: string;
}

export type HistoryDbStatus = 'unknown' | 'ready' | 'blocked' | 'unavailable';

let dbOpenPromise: Promise<IDBDatabase | null> | null = null;
let cachedDb: IDBDatabase | null = null;
let dbFactory: IDBFactory | undefined;
let dbOpenStatus: HistoryDbStatus = 'unknown';

export function getCachedHistoryDb(): IDBDatabase | null {
  return cachedDb;
}

export function getHistoryDbStatus(): HistoryDbStatus {
  return dbOpenStatus;
}

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

export function openHistoryDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) {
    dbOpenStatus = 'unavailable';
    return Promise.resolve(null);
  }
  const factory = indexedDB;
  if (dbFactory !== factory) {
    if (cachedDb) resetHistoryDbConnection(cachedDb);
    dbFactory = factory;
    dbOpenPromise = null;
    dbOpenStatus = 'unknown';
  }
  if (dbOpenPromise) return dbOpenPromise;

  const attempt = new Promise<IDBDatabase | null>((resolve) => {
    let abandoned = false;
    let settled = false;
    const finish = (db: IDBDatabase | null, status: HistoryDbStatus) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (dbOpenPromise === attempt) {
        dbOpenStatus = status;
        if (!db) dbOpenPromise = null;
      }
      if (!db) abandoned = true;
      resolve(db);
    };
    const timer = setTimeout(() => finish(null, 'unavailable'), 5000);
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
        finish(db, 'ready');
      };
      request.onblocked = () => {
        warnDev('history-idb', '占卜历史数据库被其他标签页占用，请关闭旧页面后重试');
        finish(null, 'blocked');
      };
      request.onerror = () => finish(null, 'unavailable');
    } catch {
      // Clear the cached attempt once it has been assigned.
      queueMicrotask(() => finish(null, 'unavailable'));
    }
  });
  dbOpenPromise = attempt;
  return attempt;
}

export function resetHistoryDbConnection(db: IDBDatabase): void {
  if (cachedDb === db) {
    cachedDb = null;
    dbOpenPromise = null;
    dbOpenStatus = 'unknown';
  }
  db.onversionchange = null;
  db.onclose = null;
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
    snapshot.records.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    return snapshot;
  }, HISTORY_META_STORE).catch(() => null);
}

export async function readAllHistoryRecordsFromDb<T extends HistoryDbRecordShape>(): Promise<T[] | null> {
  return (await readHistoryDbSnapshot<T>())?.records ?? null;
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
    return { meta, result: meta && !removed ? originalAtRevision(meta, original) : undefined };
  }).catch(() => null);
}

export async function getHistoryResultFromDb(id: string): Promise<unknown | undefined> {
  return (await readHistoryRecordWithResultFromDb(id))?.result;
}
