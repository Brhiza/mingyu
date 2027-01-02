import { warnDev } from '../../lib/dev-log';
import { asRecord } from '../../lib/record-coerce';
import { DIVINATION_RECORDS_STORAGE_KEY, parseJsonArray } from './case-codec';
import { decodeDivinationRecord, decodeHistoryMetadata, planDivinationImport, type DivinationRecord, type NormalizedDivinationEntry } from './divination-codec';
import type { HistoryTombstoneRow } from './history-db';
import { getCachedHistoryDb, isIndexedDbAvailable } from './history-idb-connection';
import {
  LOCAL_BACKUP_READ_ERROR,
  getHistoryLocalStorage,
  isPolicyDeniedLocalStorageError,
  updateHistoryBatchInDb,
} from './history-tx-core';

const LEGACY_HISTORY_DELETIONS_KEY = 'mingyu.v2.history.deleted';

const migratedLegacyHistoryByDb = new WeakMap<
  IDBDatabase,
  WeakMap<Storage, { rawRecords: string | null; rawDeleted: string | null }>
>();

/** 一次性将旧版 localStorage 占卜历史镜像与删除标记迁入 IndexedDB，并清理旧键。 */
export async function migrateLegacyLocalHistoryToDb(
  storage: Storage | undefined = getHistoryLocalStorage(),
  options?: { strict?: boolean },
): Promise<boolean> {
  if (!isIndexedDbAvailable() || !storage) return true;
  let rawRecords: string | null = null;
  let rawDeleted: string | null = null;
  try {
    rawRecords = storage.getItem(DIVINATION_RECORDS_STORAGE_KEY);
    rawDeleted = storage.getItem(LEGACY_HISTORY_DELETIONS_KEY);
  } catch (cause) {
    if (isPolicyDeniedLocalStorageError(cause)) return true;
    if (options?.strict) throw new Error(LOCAL_BACKUP_READ_ERROR, { cause });
    warnDev('history-tx', '读取旧版占卜历史失败，已跳过迁移', cause);
    return false;
  }
  if (rawRecords === null && rawDeleted === null) return true;
  const cachedDb = getCachedHistoryDb();
  if (cachedDb) {
    const cached = migratedLegacyHistoryByDb.get(cachedDb)?.get(storage);
    if (cached && cached.rawRecords === rawRecords && cached.rawDeleted === rawDeleted) return true;
  }

  const parsedRecords = rawRecords === null ? [] : parseJsonArray(rawRecords);
  if (rawRecords !== null && !parsedRecords) {
    if (options?.strict) throw new Error(LOCAL_BACKUP_READ_ERROR);
    warnDev('history-tx', '旧版占卜历史 JSON 无效，已跳过迁移');
    return false;
  }
  const deletedIds = new Set<string>(
    (parseJsonArray(rawDeleted) ?? []).filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const replacements = new Map<string, string[]>();
  const rawEntries: Array<{ entry: NormalizedDivinationEntry; isStub: boolean }> = [];
  for (const item of parsedRecords ?? []) {
    const obj = asRecord(item);
    const entry = decodeDivinationRecord(item);
    if (!entry) {
      if (options?.strict) throw new Error(LOCAL_BACKUP_READ_ERROR);
      continue;
    }
    if (Array.isArray(obj?.replaces)) {
      const list = obj.replaces.filter((id): id is string => typeof id === 'string' && id.length > 0);
      if (list.length) replacements.set(entry.meta.id, list);
    }
    const isStub = entry.fullResult === undefined && obj?.localOnly !== true && entry.meta.independentDraw !== true;
    rawEntries.push({ entry, isStub });
  }
  for (const [ownerId, replaced] of replacements) {
    const chain = new Set(replaced);
    for (const id of chain) {
      for (const prev of replacements.get(id) ?? []) chain.add(prev);
    }
    chain.delete(ownerId);
    for (const id of chain) deletedIds.add(id);
  }
  const survivingEntries = rawEntries
    .filter(({ entry, isStub }) => !isStub && !deletedIds.has(entry.meta.id))
    .map(({ entry }) => entry);

  const now = new Date().toISOString();
  const originalIds = new Set(survivingEntries.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
  const committed = await updateHistoryBatchInDb<DivinationRecord, boolean>((existing, withOriginal, originals, tombstones) => {
    const blocked = new Set([...tombstones.keys(), ...deletedIds]);
    const database = decodeHistoryMetadata(existing).filter(({ id }) => !deletedIds.has(id));
    const plan = planDivinationImport(database, withOriginal, survivingEntries, blocked, originals);
    const tombstoneRows: HistoryTombstoneRow[] = [...deletedIds]
      .filter((id) => !tombstones.has(id))
      .map((id) => ({ id, updatedAt: now, deletedAt: now, tombstoned: true as const }));
    return {
      entries: plan.entries,
      deleteIds: [...deletedIds],
      tombstones: tombstoneRows,
      result: true,
    };
  }, originalIds);

  if (!committed) {
    if (options?.strict) {
      throw new Error('旧版占卜历史迁移至本地数据库失败，请稍后重试。');
    }
    return false;
  }
  const activeDb = getCachedHistoryDb();
  if (activeDb) {
    let byStorage = migratedLegacyHistoryByDb.get(activeDb);
    if (!byStorage) {
      byStorage = new WeakMap();
      migratedLegacyHistoryByDb.set(activeDb, byStorage);
    }
    byStorage.set(storage, { rawRecords, rawDeleted });
  }
  for (const key of [DIVINATION_RECORDS_STORAGE_KEY, LEGACY_HISTORY_DELETIONS_KEY]) {
    try {
      storage.removeItem(key);
    } catch (error) {
      warnDev('history-tx', '清理已迁移的旧版占卜历史键失败', error);
    }
  }
  return true;
}
