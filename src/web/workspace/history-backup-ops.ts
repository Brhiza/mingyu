import type { HistoryStoreOpsBridge } from './cases-store';
import { decodeRecordRows, isQuotaExceededError } from '../browser-storage';
import { toast } from '../../components/ui/toast';
import { sameJsonValue } from '../../core/json-value';
import { methodLabels } from '../../method-meta';
import { HISTORY_RESULT_STORE, isHistoryTombstoneRow, type HistoryDbRecordShape, type HistoryTombstoneRow } from './history-db';
import { DIVINATION_RECORDS_STORAGE_KEY, MAX_DIVINATION_RECORDS } from './case-codec';
import { decodeHistoryMetadata, canonicalHistoryInput, encodeDivinationRecord, extractSummaryTitleFromResult, hasRenderableDivinationResult, planDivinationImport, pruneHistoryResultSnapshots, rememberHistoryResultVersion, sortDivinationRecords, type DivinationRecord } from './divination-codec';
import {
  createHistoryWriteQueue, decodeStoredDivinationHistory, decodeStoredDivinationRecord,
  getHistoryLocalStorage, isIndexedDbAvailable, migrateLegacyLocalHistoryToDb, normalizeHistoryOriginal, originalAtRevision,
  readHistoryDb, readHistoryMetadata, readHistoryRecordWithResultFromDb, readHistoryRowsFromStore, readLocalValue,
  readLocalValueStrict, readStoredHistoryForImport, updateHistoryBatchInDb, writeLocalJson,
  type HistoryImportSummary, type StoredDivinationRecord, type StoredResultEntry,
} from './history-tx';

const enqueueHistoryWrite = createHistoryWriteQueue();

export type DivinationSaveEntry = Omit<DivinationRecord, 'id' | 'createdAt' | 'updatedAt' | 'methodLabel' | 'type'> & {
  id?: string;
  requireExisting?: boolean;
  /** Independent casts keep their own history entry even when their results coincide. */
  deduplicate?: boolean;
  type?: 'divination' | 'instant';
  methodLabel?: string;
};

export async function loadDivinationRecordResultWithStore(
  bridge: HistoryStoreOpsBridge,
  id: string,
  expectedUpdatedAt?: string,
): Promise<unknown | undefined> {
  if (!id) return undefined;
  if (!isIndexedDbAvailable()) {
    const entries = decodeStoredDivinationHistory(readLocalValue(DIVINATION_RECORDS_STORAGE_KEY));
    const local = entries.find(({ meta }) => meta.id === id);
    if (!local || (expectedUpdatedAt && local.meta.updatedAt !== expectedUpdatedAt)) return undefined;
    return local.fullResult;
  }
  await migrateLegacyLocalHistoryToDb();
  const stored = await readHistoryRecordWithResultFromDb<DivinationRecord>(id);
  const current = stored?.meta;
  if (!current || isHistoryTombstoneRow(current)) return undefined;
  if ((expectedUpdatedAt && current.updatedAt !== expectedUpdatedAt) || stored?.result === undefined) return undefined;
  const key = `${id}:${current.updatedAt}`;
  const cached = bridge.getCachedDivinationResult(key);
  const result = cached ?? stored.result;
  if (result !== cached) bridge.cacheDivinationResultInMemory(key, result);
  return result;
}

async function commitDivinationRecord(
  bridge: HistoryStoreOpsBridge,
  entry: DivinationSaveEntry,
): Promise<DivinationRecord> {
  const hasDb = isIndexedDbAvailable();
  const now = new Date().toISOString();
  const activeCaseId = bridge.getActiveCaseId();
  const activeCaseKey = entry.caseId || activeCaseId;
  const activeCase = activeCaseKey ? bridge.getPersonalCaseById(activeCaseKey) : null;
  const methodLabel =
    entry.methodLabel ||
    (methodLabels as Record<string, string>)[entry.method] ||
    String(entry.method);
  const cleanQuestion = entry.question?.trim() || `${methodLabel}排盘`;
  const targetId = entry.id || bridge.generateId('rec');
  const summaryTitle =
    (typeof entry.summaryTitle === 'string' && entry.summaryTitle.trim() ? entry.summaryTitle.trim() : undefined) ??
    extractSummaryTitleFromResult(entry.result);
  const fullResult = entry.result === undefined ? undefined : normalizeHistoryOriginal(entry.result);

  const independentDraw = entry.independentDraw === true || entry.deduplicate === false;
  const snapshot = independentDraw ? undefined : fullResult;
  const entryType = entry.type ?? (entry.method === 'instant' ? 'instant' : 'divination');
  const entryCaseId = (entry.caseId !== undefined ? entry.caseId : activeCase?.id ?? null) || null;
  const entryCaseName = (entry.caseName ?? activeCase?.name)?.trim() || '';
  const entryRequestedMethod = entry.requestedMethod ?? entry.method;
  const entrySupplementaryInfo = entry.supplementaryInfo ?? '';
  const canonicalEntryInput = canonicalHistoryInput(entry.inputJson);
  const matchesInput = (item: StoredDivinationRecord) =>
    snapshot !== undefined && !item.independentDraw && item.id !== targetId &&
    item.method === entry.method &&
    (item.type ?? (item.method === 'instant' ? 'instant' : 'divination')) === entryType &&
    item.question === cleanQuestion &&
    (item.requestedMethod ?? item.method) === entryRequestedMethod &&
    (item.caseId || null) === entryCaseId &&
    (entryCaseId !== null || (item.caseName?.trim() || '') === entryCaseName) &&
    item.instantType === entry.instantType &&
    item.timeStandard === entry.timeStandard &&
    sameJsonValue(item.promptOptions, entry.promptOptions) &&
    (item.supplementaryInfo ?? '') === entrySupplementaryInfo &&
    canonicalEntryInput !== undefined &&
    canonicalHistoryInput(item.inputJson) === canonicalEntryInput;

  function plan(
    records: StoredDivinationRecord[],
    originals: ReadonlyMap<string, unknown>,
  ) {
    const previous = records.find((item) => item.id === targetId);
    const replaced = previous ? [previous] : records.filter((item) =>
      matchesInput(item) && sameJsonValue(originals.get(item.id), snapshot),
    );
    const replacedIds = new Set(replaced.map(({ id }) => id));
    const deduped = records.filter(({ id }) => !replacedIds.has(id));
    const preservedCreatedAt = previous?.createdAt ?? replaced[0]?.createdAt ?? now;
    const updatedAt = previous && Date.parse(previous.updatedAt) >= Date.parse(now)
      ? new Date(Date.parse(previous.updatedAt) + 1).toISOString() : now;

    const meta: StoredDivinationRecord = {
      id: targetId,
      type: entryType,
      method: entry.method,
      methodLabel,
      ...(entry.requestedMethod ? { requestedMethod: entry.requestedMethod } : {}),
      question: cleanQuestion,
      ...(summaryTitle ? { summaryTitle } : {}),
      ...(entry.supplementaryInfo ? { supplementaryInfo: entry.supplementaryInfo } : {}),
      caseId: entryCaseId,
      ...(entry.caseName || activeCase?.name ? { caseName: entry.caseName ?? activeCase?.name } : {}),
      ...(entry.instantType ? { instantType: entry.instantType } : {}),
      ...(entry.timeStandard ? { timeStandard: entry.timeStandard } : {}),
      inputJson: entry.inputJson,
      ...(entry.promptOptions !== undefined ? { promptOptions: entry.promptOptions } : {}),
      ...(independentDraw || previous?.independentDraw ? { independentDraw: true } : {}),
      pinned: Boolean(entry.pinned ?? previous?.pinned ?? replaced.some((item) => item.pinned)),
      createdAt: preservedCreatedAt,
      updatedAt,
    };

    const ordered = sortDivinationRecords([meta, ...deduped]);
    const evictedIds: string[] = [];
    let overflow = ordered.length - MAX_DIVINATION_RECORDS;
    if (overflow > 0) {
      for (const pinnedPass of [false, true]) {
        for (let i = ordered.length - 1; i >= 0 && overflow > 0; i--) {
          const item = ordered[i];
          if (item.id === meta.id || Boolean(item.pinned) !== pinnedPass) continue;
          evictedIds.push(item.id);
          overflow--;
        }
      }
    }
    const droppedIds = [
      ...replaced.filter((item) => item.id !== meta.id).map((item) => item.id),
      ...evictedIds,
    ];

    return { meta, droppedIds };
  }

  const publishSaved = (
    meta: DivinationRecord,
    next: DivinationRecord[],
    deleteIds: Set<string>,
    hydrated: boolean,
    resolvedResult: unknown,
  ) => {
    rememberHistoryResultVersion(entry.result ?? resolvedResult, meta);
    bridge.cacheDivinationResultInMemory(`${meta.id}:${meta.updatedAt}`, resolvedResult);
    bridge.publishHistory(next, deleteIds, hydrated);
    return meta;
  };

  if (hasDb) {
    await migrateLegacyLocalHistoryToDb();
    let rejected = false;
    let txFailure: unknown;
    const committed = await updateHistoryBatchInDb(
      (existing: DivinationRecord[], _withOriginal, originals, deleted) => {
        const database = decodeHistoryMetadata(existing);
        const byId = new Map(database.map((row) => [row.id, row]));
        if (deleted.has(targetId) || (entry.requireExisting && !byId.has(targetId))) {
          rejected = true;
          throw new Error('该占卜历史已删除或被替换。');
        }
        const resolvedResult = fullResult ?? originals.get(targetId);
        const { meta, droppedIds } = plan(sortDivinationRecords(database), originals);
        const dropSet = new Set(droppedIds);
        dropSet.delete(targetId);
        const next = sortDivinationRecords([meta, ...database.filter(({ id }) => id !== meta.id && !dropSet.has(id))]);
        return {
          entries: [{ meta, result: resolvedResult }],
          deleteIds: [...dropSet],
          result: { meta, original: resolvedResult, database: next, deleteIds: new Set([...dropSet, ...deleted.keys()]) },
        };
      },
      (record) => (fullResult === undefined && record.id === targetId) || matchesInput(record),
      { onError: (error) => { txFailure = error; } },
    );

    if (rejected) throw new Error('该占卜历史已删除或被替换。');
    if (!committed) {
      throw new Error(isQuotaExceededError(txFailure)
        ? '占卜历史未保存，浏览器存储空间已满，请清理旧记录或释放空间后重试。'
        : '占卜历史未保存，IndexedDB 写入失败。');
    }
    bridge.notifyHistoryDbChanged();
    return publishSaved(committed.meta, committed.database, committed.deleteIds, true, committed.original);
  }

  const local = readStoredHistoryForImport() ?? [];
  const byId = new Map(local.map(({ meta, fullResult }) => [meta.id, fullResult]));
  if (entry.requireExisting && !byId.has(targetId)) {
    throw new Error('无法确认该占卜历史仍然存在。');
  }
  const result = fullResult ?? byId.get(targetId);
  const records = sortDivinationRecords(local.map(({ meta }) => meta));
  const { meta, droppedIds } = plan(records, byId);
  const dropSet = new Set(droppedIds);
  dropSet.delete(targetId);
  byId.set(meta.id, result);
  const next = sortDivinationRecords([meta, ...records.filter(({ id }) => id !== meta.id && !dropSet.has(id))]);
  const encoded = next.map((rec) => encodeDivinationRecord(rec, byId.get(rec.id)));
  if (!writeLocalJson(DIVINATION_RECORDS_STORAGE_KEY, encoded)) {
    throw new Error('占卜历史未保存，浏览器存储写入失败。');
  }
  return publishSaved(meta, next, dropSet, false, result);
}

export function saveDivinationRecordWithStore(
  bridge: HistoryStoreOpsBridge,
  entry: DivinationSaveEntry,
): Promise<DivinationRecord | null> {
  return enqueueHistoryWrite(() => commitDivinationRecord(bridge, entry)).catch((error: unknown) => {
    toast.error(error instanceof Error ? error.message : '占卜历史未保存，浏览器存储写入失败。');
    return null;
  });
}

export function deleteDivinationRecordWithStore(
  bridge: HistoryStoreOpsBridge,
  id: string,
): Promise<DivinationRecord[]> {
  return enqueueHistoryWrite(async () => {
    const hasDb = isIndexedDbAvailable();
    const date = new Date().toISOString();
    if (hasDb) {
      await migrateLegacyLocalHistoryToDb();
      const committed = await updateHistoryBatchInDb((existing: DivinationRecord[], _original, _results, deleted) => {
        const database = sortDivinationRecords(decodeHistoryMetadata(existing).filter((row) => row.id !== id));
        return {
          entries: [],
          deleteIds: [],
          tombstones: [{ id, updatedAt: date, deletedAt: date, tombstoned: true as const }],
          result: { database, deleteIds: new Set([id, ...deleted.keys()]) },
        };
      });
      if (!committed) throw new Error('占卜历史移除失败。');
      bridge.notifyHistoryDbChanged();
      pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode !== 'compatibility' && snapshot.recordId === id);
      bridge.publishHistory(committed.database, committed.deleteIds, true);
      return committed.database;
    }

    const storage = getHistoryLocalStorage();
    const rows = readStoredHistoryForImport(storage) ?? [];
    const remaining = rows.filter(({ meta }) => meta.id !== id);
    const encoded = remaining.map(({ meta, fullResult }) => encodeDivinationRecord(meta, fullResult));
    if (!writeLocalJson(DIVINATION_RECORDS_STORAGE_KEY, encoded, storage)) {
      throw new Error('占卜历史移除失败。');
    }
    const next = sortDivinationRecords(remaining.map(({ meta }) => meta));
    pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode !== 'compatibility' && snapshot.recordId === id);
    bridge.publishHistory(next, new Set([id]), false);
    return next;
  }).catch(() => {
    toast.error('占卜历史移除失败，请重试。');
    return bridge.loadDivinationRecords();
  });
}

export const HISTORY_DB_BACKUP_UNAVAILABLE = 'HISTORY_DB_BACKUP_UNAVAILABLE';

function historyBackupUnavailableError(message: string, cause?: unknown): Error {
  return Object.assign(new Error(message, cause === undefined ? undefined : { cause }), {
    code: HISTORY_DB_BACKUP_UNAVAILABLE,
  });
}

export async function readHistoryBackupFromDb<T extends HistoryDbRecordShape>(): Promise<{
  metadata: T[];
  results: Map<string, unknown>;
  tombstones: Map<string, HistoryTombstoneRow>;
}> {
  const message = '无法读取 IndexedDB 中的完整占卜历史，备份未导出。';
  try {
    const snapshot = await readHistoryDb(async (tx) => {
      const [{ records: metadata, tombstones }, originals] = await Promise.all([
        readHistoryMetadata<T>(tx),
        readHistoryRowsFromStore<StoredResultEntry>(tx, HISTORY_RESULT_STORE),
      ]);
      const byId = new Map(originals.map((row) => [row.id, row]));
      const results = new Map<string, unknown>();
      for (const meta of metadata) {
        const result = originalAtRevision(meta, byId.get(meta.id));
        if (hasRenderableDivinationResult(result)) results.set(meta.id, result);
      }
      return { metadata, results, tombstones };
    }, undefined, true);
    if (!snapshot) throw new Error(message);
    return snapshot;
  } catch (cause) {
    throw historyBackupUnavailableError(message, cause);
  }
}

function importOutcome(
  { entries, conflicts, skippedCapacity }: ReturnType<typeof planDivinationImport>,
  invalid: boolean,
): HistoryImportSummary {
  const failed = invalid || skippedCapacity > 0;
  return {
    added: entries.length, conflicts, failed,
    ...(skippedCapacity ? { skippedCapacity } : {}),
  };
}

function commitLocalDivinationImport(
  incoming: readonly unknown[],
  storage?: Storage,
): HistoryImportSummary {
  const valid = decodeRecordRows(incoming, decodeStoredDivinationRecord);
  const invalid = valid.length < incoming.length;
  if (!valid.length) return { added: 0, conflicts: 0, failed: invalid };
  const target = storage ?? getHistoryLocalStorage();
  const rows = readStoredHistoryForImport(target) ?? [];
  if (!target) return { added: 0, conflicts: 0, failed: true };
  const byId = new Map(rows.map((row) => [row.meta.id, row]));
  const withOriginal = new Set(rows.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
  const originals = new Map(rows.map(({ meta, fullResult }) => [meta.id, fullResult]));
  const plan = planDivinationImport(rows.map(({ meta }) => meta), withOriginal, valid, new Set(), originals);
  const { entries, result, conflicts, skippedCapacity } = plan;
  if (entries.length) {
    for (const { meta, result: entryResult } of entries) {
      const previous = byId.get(meta.id);
      byId.set(meta.id, {
        meta,
        fullResult: entryResult ?? previous?.fullResult,
      });
    }
    const encoded = result.map((meta) => encodeDivinationRecord(meta, byId.get(meta.id)?.fullResult));
    const saved = writeLocalJson(DIVINATION_RECORDS_STORAGE_KEY, encoded, target);
    if (!saved) return { added: 0, conflicts, failed: true, ...(skippedCapacity ? { skippedCapacity } : {}) };
  }
  return importOutcome(plan, invalid);
}

export function exportAllDivinationRecordsForBackupWithStore(
  _bridge: HistoryStoreOpsBridge,
  storage = getHistoryLocalStorage(),
  options?: { localOnly?: boolean },
): Promise<DivinationRecord[]> {
  return enqueueHistoryWrite(async () => {
    if (!options?.localOnly && isIndexedDbAvailable() && storage === getHistoryLocalStorage()) {
      await migrateLegacyLocalHistoryToDb(storage, { strict: true });
      const snapshot = await readHistoryBackupFromDb<DivinationRecord>();
      const metadata = sortDivinationRecords(decodeHistoryMetadata(snapshot.metadata));
      const validIds = new Map(metadata.map(({ id, updatedAt }) => [id, updatedAt]));
      return metadata.map((rec) => {
        const result = validIds.get(rec.id) === rec.updatedAt ? snapshot.results.get(rec.id) : undefined;
        return encodeDivinationRecord(rec, result);
      });
    }
    const rows = decodeStoredDivinationHistory(
      readLocalValueStrict(DIVINATION_RECORDS_STORAGE_KEY, storage),
      { strict: true },
    );
    const byId = new Map(rows.map(({ meta, fullResult }) => [meta.id, fullResult]));
    return sortDivinationRecords(rows.map(({ meta }) => meta))
      .map((rec) => encodeDivinationRecord(rec, byId.get(rec.id)));
  });
}

async function commitDivinationImport(
  bridge: HistoryStoreOpsBridge,
  incoming: readonly unknown[],
  storage?: Storage,
): Promise<HistoryImportSummary> {
  if (isIndexedDbAvailable() && (!storage || storage === getHistoryLocalStorage())) {
    const valid = incoming.flatMap((item) => {
      const row = decodeStoredDivinationRecord(item);
      if (!row) return [];
      if (row.fullResult === undefined) return [row];
      try {
        return [{ ...row, fullResult: normalizeHistoryOriginal(row.fullResult) }];
      } catch {
        return [];
      }
    });
    const invalid = valid.length < incoming.length;
    if (!valid.length) return { added: 0, conflicts: 0, failed: invalid };
    await migrateLegacyLocalHistoryToDb(storage, { strict: true });
    const originalIds = new Set(valid.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
    const committed = await updateHistoryBatchInDb((existing: DivinationRecord[], withOriginal, originals, deleted) => {
      const database = new Map(decodeHistoryMetadata(existing).map((row) => [row.id, row]));
      const blocked = new Set(deleted.keys());
      const changes = planDivinationImport([...database.values()], withOriginal, valid, blocked, originals);
      for (const { meta } of changes.entries) database.set(meta.id, meta);
      return {
        entries: changes.entries,
        deleteIds: [],
        result: {
          ...changes,
          database: sortDivinationRecords([...database.values()]),
          blocked,
          changed: changes.entries.length > 0,
        },
      };
    }, originalIds);
    if (!committed) return { added: 0, conflicts: 0, failed: true };
    for (const { meta, result } of committed.entries) {
      if (result !== undefined) bridge.cacheDivinationResultInMemory(`${meta.id}:${meta.updatedAt}`, result);
    }
    if (committed.changed) bridge.notifyHistoryDbChanged();
    bridge.publishHistory(committed.database, committed.blocked, true);
    return importOutcome(committed, invalid);
  }

  const summary = commitLocalDivinationImport(incoming, storage);
  if (summary.added) bridge.emitStoreChange();
  return summary;
}

export function importDivinationRecordsWithStore(
  bridge: HistoryStoreOpsBridge,
  incoming: readonly unknown[],
  storage?: Storage,
): Promise<HistoryImportSummary> {
  return enqueueHistoryWrite(() => commitDivinationImport(bridge, incoming, storage));
}
