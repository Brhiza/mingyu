import type { HistoryStoreOpsBridge } from './cases-store';
import { decodeRecordRows, setStorageValue } from '../browser-storage';
import { toast } from '../../components/ui/toast';
import { sameJsonValue } from '../../core/json-value';
import { methodLabels } from '../../method-meta';
import { HISTORY_RESULT_STORE, isHistoryTombstoneRow, type HistoryDbRecordShape, type HistoryTombstoneRow } from './history-db';
import {
  DIVINATION_RECORDS_STORAGE_KEY, MAX_DIVINATION_RECORDS, decodeHistoryMetadata, encodeDivinationRecord, extractSummaryTitleFromResult,
  hasRenderableDivinationResult, historyReplacementIds, planDivinationImport, pruneHistoryResultSnapshots, rememberHistoryResultVersion, sortDivinationRecords,
  type DivinationRecord, type NormalizedDivinationEntry,
} from './history-codec';
import {
  createHistoryWriteQueue, decodeStoredDivinationHistory, decodeStoredDivinationRecord,
  getHistoryLocalStorage, isIndexedDbAvailable, normalizeHistoryOriginal, originalAtRevision, readHistoryDb, readHistoryMetadata, readHistoryRowsFromStore,
  readHistoryRecordWithResultFromDb, readLocalHistoryDeletions, rememberHistoryDeletions, LOCAL_HISTORY_DELETIONS_KEY,
  readHistoryDbSnapshot, readLocalValueStrict, readStoredHistoryForImport, updateHistoryBatchInDb,
  writeHistoryMirror, writeLocalJson, type HistoryImportSummary, type StoredDivinationRecord, type StoredResultEntry,
} from './history-tx';

const LOCAL_STORAGE_HISTORY_MIRROR_LIMIT = 30;
const enqueueHistoryWrite = createHistoryWriteQueue();

export type DivinationSaveEntry = Omit<DivinationRecord, 'id' | 'createdAt' | 'updatedAt' | 'methodLabel' | 'type'> & {
  id?: string;
  requireExisting?: boolean;
  /** Independent casts keep their own history entry even when their results coincide. */
  deduplicate?: boolean;
  type?: 'divination' | 'instant';
  methodLabel?: string;
};

type MirrorRow = DivinationRecord & { fullResult?: unknown; replaces?: string[]; mirrored?: true; localOnly?: true };
type HistoryWrite = { meta: DivinationRecord; result?: unknown };

function encodeMirrorRow(meta: DivinationRecord, entry: NormalizedDivinationEntry | undefined, original: unknown): MirrorRow {
  return {
    ...encodeDivinationRecord(meta, original, entry?.replaces),
    ...(entry?.mirrored ? { mirrored: true as const } : {}),
    ...(entry?.localOnly ? { localOnly: true as const } : {}),
  };
}

function originalFromMirror(entry: NormalizedDivinationEntry | undefined, meta: DivinationRecord): unknown {
  return entry && entry.meta.updatedAt >= meta.updatedAt ? entry.fullResult : undefined;
}

function applyIndependentDrawMarkers(
  database: Iterable<DivinationRecord>,
  merged: ReadonlyMap<string, DivinationRecord>,
  writes: HistoryWrite[],
): DivinationRecord[] {
  return Array.from(database, (row) => {
    if (row.independentDraw || !merged.get(row.id)?.independentDraw) return row;
    const marked = { ...row, independentDraw: true as const };
    writes.push({ meta: marked });
    return marked;
  });
}

function blockedHistoryIds(ids: Iterable<string> = [], storage?: Storage): Set<string> {
  return new Set([...ids, ...readLocalHistoryDeletions(storage)]);
}

function writeLocalStorageHistoryMirror(
  bridge: HistoryStoreOpsBridge,
  database: readonly DivinationRecord[] | null,
  local: readonly NormalizedDivinationEntry[],
  deleteIds: ReadonlySet<string>,
  { fallback, committed, canWrite = true }: {
    fallback?: NormalizedDivinationEntry;
    committed?: DivinationRecord;
    canWrite?: boolean;
  } = {},
) {
  const retained = local.filter(({ meta }) =>
    !deleteIds.has(meta.id) && meta.id !== fallback?.meta.id &&
    (meta.id !== committed?.id || meta.updatedAt > committed.updatedAt));
  if (fallback) retained.unshift(fallback);

  const next = bridge.sortedHistory(database?.filter(({ id }) => !deleteIds.has(id)) ?? null, retained);
  if (!canWrite) return { next, saved: false };

  const byId = new Map(retained.map((row) => [row.meta.id, row]));
  const dbById = new Map(database?.map((meta) => [meta.id, meta]));
  const rows = next.map<MirrorRow>((meta) => {
    const entry = byId.get(meta.id);
    const original = originalFromMirror(entry, meta);
    if (!dbById.has(meta.id) || entry?.replaces?.length || original !== undefined) {
      return database && original !== undefined
        ? { ...meta, fullResult: original, replaces: entry?.replaces, localOnly: entry?.localOnly }
        : encodeMirrorRow(meta, entry, original);
    }
    return { ...meta, mirrored: true };
  });
  if (!database) return { next, saved: writeLocalJson(DIVINATION_RECORDS_STORAGE_KEY, rows) };

  // The local marker remains essential until IndexedDB commits it, even when the original is already there.
  const isRecoverable = (row: MirrorRow) => {
    const persisted = dbById.get(row.id);
    return row.mirrored === true && !row.localOnly && row.fullResult === undefined && row.result === undefined &&
      !row.replaces?.length && Boolean(persisted && (!row.independentDraw || persisted.independentDraw));
  };
  let mirrorSlots = LOCAL_STORAGE_HISTORY_MIRROR_LIMIT - rows.filter((row) => !isRecoverable(row)).length;
  const capped = rows.filter((row) => !isRecoverable(row) || mirrorSlots-- > 0);
  const saved = writeHistoryMirror(DIVINATION_RECORDS_STORAGE_KEY, capped, isRecoverable);
  return { next, saved };
}

function refreshCommittedHistoryMirror(
  bridge: HistoryStoreOpsBridge,
  database: readonly DivinationRecord[],
  beforeCommit: readonly NormalizedDivinationEntry[],
  deleteIds: ReadonlySet<string>,
  committed?: DivinationRecord,
) {
  let local: NormalizedDivinationEntry[] | null;
  try {
    local = readStoredHistoryForImport(undefined, true);
  } catch {
    local = null;
  }
  // The earlier snapshot can still be displayed, but only a fresh, readable mirror may be replaced.
  return {
    ...writeLocalStorageHistoryMirror(bridge, database, local ?? beforeCommit, deleteIds, {
      committed, canWrite: local !== null,
    }),
    local: local ?? beforeCommit,
  };
}

export async function loadDivinationRecordResultWithStore(
  bridge: HistoryStoreOpsBridge,
  id: string,
  expectedUpdatedAt?: string,
): Promise<unknown | undefined> {
  if (!id) return undefined;
  const rows = bridge.readDivinationRecordsFromLocalStorageRaw();
  if (readLocalHistoryDeletions().has(id) || historyReplacementIds(rows).has(id)) return;
  const local = rows.find(({ meta }) => meta.id === id);
  const stored = isIndexedDbAvailable() ? await readHistoryRecordWithResultFromDb<DivinationRecord>(id) : null;
  const current = stored?.meta;
  if (isHistoryTombstoneRow(current)) return;
  const matchesRevision = (revision: string | undefined) => !expectedUpdatedAt || revision === expectedUpdatedAt;
  if (!current || (local?.fullResult !== undefined && current.updatedAt <= local.meta.updatedAt)) {
    return matchesRevision(local?.meta.updatedAt) ? local?.fullResult : undefined;
  }
  if (!matchesRevision(current.updatedAt) || stored?.result === undefined) return;
  const key = `${id}:${current.updatedAt}`;
  const cached = bridge.getCachedDivinationResult(key);
  if (cached !== undefined) return cached;
  bridge.cacheDivinationResultInMemory(key, stored.result);
  return stored.result;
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
  const matchesInput = (item: StoredDivinationRecord) =>
    snapshot !== undefined && !item.independentDraw && item.id !== targetId &&
    item.method === entry.method && item.question === cleanQuestion && item.inputJson === entry.inputJson;

  function plan(
    records: StoredDivinationRecord[],
    local: readonly NormalizedDivinationEntry[],
    originals: ReadonlyMap<string, unknown>,
  ) {
    const previous = records.find((item) => item.id === targetId);
    const localById = new Map(local.map((row) => [row.meta.id, row]));
    const replaced = previous ? [previous] : records.filter((item) => {
      if (!matchesInput(item)) return false;
      const localOriginal = originalFromMirror(localById.get(item.id), item);
      return sameJsonValue(localOriginal === undefined ? originals.get(item.id) : localOriginal, snapshot);
    });
    const replacedIds = new Set(replaced.map(({ id }) => id));
    const deduped = records.filter(({ id }) => !replacedIds.has(id));
    const preservedCreatedAt = previous?.createdAt ?? replaced[0]?.createdAt ?? now;
    const updatedAt = previous && Date.parse(previous.updatedAt) >= Date.parse(now)
      ? new Date(Date.parse(previous.updatedAt) + 1).toISOString() : now;

    const meta: StoredDivinationRecord = {
      id: targetId,
      type: entry.type ?? (entry.method === 'instant' ? 'instant' : 'divination'),
      method: entry.method,
      methodLabel,
      ...(entry.requestedMethod ? { requestedMethod: entry.requestedMethod } : {}),
      question: cleanQuestion,
      ...(summaryTitle ? { summaryTitle } : {}),
      ...(entry.supplementaryInfo ? { supplementaryInfo: entry.supplementaryInfo } : {}),
      caseId: entry.caseId !== undefined ? entry.caseId : activeCase?.id ?? null,
      ...(entry.caseName || activeCase?.name ? { caseName: entry.caseName ?? activeCase?.name } : {}),
      ...(entry.instantType ? { instantType: entry.instantType } : {}),
      ...(entry.timeStandard ? { timeStandard: entry.timeStandard } : {}),
      inputJson: entry.inputJson,
      ...(entry.promptOptions !== undefined ? { promptOptions: entry.promptOptions } : {}),
      ...(independentDraw || previous?.independentDraw ? { independentDraw: true } : {}),
      pinned: Boolean(entry.pinned ?? previous?.pinned),
      createdAt: preservedCreatedAt,
      updatedAt,
    };

    const merged = [meta, ...deduped];
    const droppedIds = [
      ...replaced.filter((item) => item.id !== meta.id).map((item) => item.id),
      ...merged.slice(MAX_DIVINATION_RECORDS).map((item) => item.id),
    ];

    return { meta, droppedIds };
  }

  const result = fullResult ?? normalizeHistoryOriginal(await loadDivinationRecordResultWithStore(bridge, targetId));

  function replacementIds(local: readonly NormalizedDivinationEntry[], droppedIds: string[]) {
    const changed = new Set([targetId, ...droppedIds]);
    const replaced = new Set([...droppedIds, ...historyReplacementIds(local.filter(({ meta }) => changed.has(meta.id)))]);
    replaced.delete(targetId);
    return replaced;
  }

  const publishSaved = (meta: DivinationRecord, next: DivinationRecord[], deleteIds: Set<string>, hydrated: boolean) => {
    rememberHistoryResultVersion(entry.result ?? result, meta);
    bridge.cacheDivinationResultInMemory(`${meta.id}:${meta.updatedAt}`, result);
    bridge.publishHistory(next, deleteIds, hydrated);
    return meta;
  };

  let rejected = false;
  const committed = hasDb ? await updateHistoryBatchInDb((existing: DivinationRecord[], _withOriginal, originals, deleted) => {
    const local = bridge.readDivinationRecordsFromLocalStorageRaw();
    const blocked = blockedHistoryIds(deleted.keys());
    const database = decodeHistoryMetadata(existing);
    const merged = bridge.mergeHistoryFallbacks(database, local, blocked);
    if (blocked.has(targetId) || historyReplacementIds(local).has(targetId) ||
        (entry.requireExisting && !merged.has(targetId))) {
      rejected = true;
      throw new Error('该占卜历史已删除或被替换。');
    }
    const records = sortDivinationRecords([...merged.values()]);
    const { meta, droppedIds } = plan(records, local, originals);
    const deleteIds = replacementIds(local, droppedIds);
    const entries: HistoryWrite[] = [{ meta, result }];
    const retained = applyIndependentDrawMarkers(
      database.filter(({ id }) => id !== meta.id && !deleteIds.has(id)), merged, entries,
    );
    return {
      entries,
      deleteIds: [...deleteIds],
      result: { meta, database: [meta, ...retained], deleteIds: new Set([...deleteIds, ...blocked]), local },
    };
  }, snapshot === undefined ? undefined : matchesInput) : null;

  if (rejected) throw new Error('该占卜历史已删除或被替换。');
  if (committed) {
    const { meta, database, deleteIds, local } = committed;
    const { next, saved } = refreshCommittedHistoryMirror(bridge, database, local, deleteIds, meta);
    bridge.notifyHistoryDbChanged();
    if (!saved) toast.error('占卜原盘已保存，但本地历史镜像未能更新。');
    return publishSaved(meta, next, deleteIds, true);
  }

  const persisted = hasDb ? await readHistoryDbSnapshot<DivinationRecord>() : null;
  const database = persisted && decodeHistoryMetadata(persisted.records);
  const tombstones = blockedHistoryIds(persisted?.tombstones.keys());
  const originals = new Map(await Promise.all((database ?? []).filter(matchesInput).map(async ({ id, updatedAt }) => {
    const stored = await readHistoryRecordWithResultFromDb(id);
    return [id, stored?.meta?.updatedAt === updatedAt ? stored?.result : undefined] as const;
  })));
  const local = readStoredHistoryForImport() ?? [];
  const merged = bridge.mergeHistoryFallbacks(database, local, tombstones);
  if (tombstones.has(targetId) || historyReplacementIds(local).has(targetId) ||
      (entry.requireExisting && !merged.has(targetId)) ||
      (hasDb && !persisted && entry.id && !local.some((row) => row.meta.id === targetId && row.localOnly))) {
    throw new Error('无法确认该占卜历史仍然存在。');
  }
  const records = sortDivinationRecords([...merged.values()]);
  const { meta, droppedIds } = plan(records, local, originals);
  const replaced = replacementIds(local, droppedIds);
  const deleteIds = new Set([...replaced, ...tombstones]);
  const fallback = { meta, fullResult: result, ...(!database || !database.some((row) => row.id === meta.id) ? { localOnly: true as const } : {}), ...(hasDb && replaced.size ? { replaces: [...replaced] } : {}) };
  const { next, saved } = writeLocalStorageHistoryMirror(bridge, database, local, deleteIds, { fallback });
  if (!saved) throw new Error('占卜历史未保存，浏览器存储写入失败。');
  bridge.notifyHistoryDbChanged();
  return publishSaved(meta, next, deleteIds, database !== null);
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
    const getDeleteIds = (local: readonly NormalizedDivinationEntry[]) =>
      new Set([id, ...(local.find(({ meta }) => meta.id === id)?.replaces ?? [])]);
    const date = new Date().toISOString();
    const committed = hasDb ? await updateHistoryBatchInDb((existing: DivinationRecord[], _original, _results, deleted) => {
      const local = bridge.readDivinationRecordsFromLocalStorageRaw();
      const deleteIds = getDeleteIds(local);
      const database = decodeHistoryMetadata(existing).filter((row) => !deleteIds.has(row.id));
      return {
        entries: [], deleteIds: [],
        tombstones: [...deleteIds].map((id) => ({ id, updatedAt: date, deletedAt: date, tombstoned: true as const })),
        result: { database, deleteIds: blockedHistoryIds([...deleteIds, ...deleted.keys()]), local },
      };
    }) : null;
    const local = committed?.local ?? readStoredHistoryForImport() ?? [];
    const deleteIds = committed?.deleteIds ?? getDeleteIds(local);
    if (!committed) {
      const target = local.find((row) => row.meta.id === id);
      if (deleteIds.size > 1 || !target || target.mirrored || (hasDb && !target.localOnly)) {
        throw new Error('占卜历史移除失败。');
      }
    }
    const storage = getHistoryLocalStorage();
    const localDeletions = readLocalHistoryDeletions(storage);
    for (const deletedId of deleteIds) localDeletions.add(deletedId);
    const previousJournal = committed ? null : readLocalValueStrict(LOCAL_HISTORY_DELETIONS_KEY, storage);
    const saveJournal = () => writeLocalJson(LOCAL_HISTORY_DELETIONS_KEY, [...localDeletions], storage);
    if (!committed && !saveJournal()) throw new Error('占卜历史移除失败。');

    const mirror = committed
      ? refreshCommittedHistoryMirror(bridge, committed.database, local, deleteIds)
      : writeLocalStorageHistoryMirror(bridge, null, local, deleteIds);
    const { next, saved } = mirror;
    if (!saved && !committed) {
      if (storage) setStorageValue(storage, LOCAL_HISTORY_DELETIONS_KEY, previousJournal);
      throw new Error('占卜历史移除失败。');
    }
    if (committed) saveJournal();
    rememberHistoryDeletions(deleteIds);
    bridge.notifyHistoryDbChanged();
    pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode !== 'compatibility' && deleteIds.has(snapshot.recordId));
    bridge.publishHistory(next, deleteIds, committed !== null);
    if (!saved) toast.info('占卜历史已移除，但本地历史镜像未能更新。');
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
  { entries, conflicts, processedIds, skippedCapacity }: ReturnType<typeof planDivinationImport>,
  invalid: boolean,
): HistoryImportSummary {
  const failed = invalid || skippedCapacity > 0;
  return {
    added: entries.length, conflicts, failed,
    ...(skippedCapacity ? { skippedCapacity } : {}),
    ...(failed ? { processedIds } : {}),
  };
}

function pendingImportRows(rows: readonly NormalizedDivinationEntry[], processed?: ReadonlySet<string> | 'all') {
  return processed === 'all' ? [] : processed ? rows.filter(({ meta }) => !processed.has(meta.id)) : rows;
}

export function commitLocalDivinationImport(
  incoming: readonly unknown[],
  storage?: Storage,
  expectedOriginals?: ReadonlyMap<string, unknown>,
  processed?: ReadonlySet<string> | 'all',
): HistoryImportSummary {
  const decoded = decodeRecordRows(incoming, decodeStoredDivinationRecord);
  const valid = pendingImportRows(decoded, processed);
  const invalid = processed !== 'all' && !processed?.has('') && decoded.length < incoming.length;
  if (!valid.length) return { added: 0, conflicts: 0, failed: invalid };
  const target = storage ?? getHistoryLocalStorage();
  const rows = readStoredHistoryForImport(target) ?? [];
  if (!target) return { added: 0, conflicts: 0, failed: true };
  const tombstones = blockedHistoryIds(historyReplacementIds(rows), target);
  const existing = rows.filter(({ meta }) => !tombstones.has(meta.id));
  const byId = new Map(existing.map((row) => [row.meta.id, row]));
  const withOriginal = new Set(existing.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
  const originals = new Map(existing.map(({ meta, fullResult }) => [meta.id, fullResult]));
  const plan = planDivinationImport(existing.map(({ meta }) => meta), withOriginal, valid, tombstones, originals, expectedOriginals);
  const { entries, result, conflicts, skippedCapacity } = plan;
  if (entries.length) {
    const localOnlyImport = !isIndexedDbAvailable() || target !== getHistoryLocalStorage();
    for (const { meta, result } of entries) {
      const previous = byId.get(meta.id);
      byId.set(meta.id, {
        ...(result === undefined ? previous : undefined),
        meta,
        fullResult: result ?? previous?.fullResult,
        replaces: previous?.replaces,
        ...(previous?.localOnly || (!previous && (localOnlyImport || result === undefined)) ? { localOnly: true as const } : {}),
      });
    }
    const encoded = result.map((meta) => {
      const row = byId.get(meta.id);
      return encodeMirrorRow(meta, row, row?.fullResult);
    });
    const saved = writeLocalJson(DIVINATION_RECORDS_STORAGE_KEY, encoded, target);
    if (!saved) return { added: 0, conflicts, failed: true, ...(skippedCapacity ? { skippedCapacity } : {}) };
  }
  return importOutcome(plan, invalid);
}

export function exportAllDivinationRecordsForBackupWithStore(
  bridge: HistoryStoreOpsBridge,
  storage = getHistoryLocalStorage(),
  options?: { localOnly?: boolean },
): Promise<DivinationRecord[]> {
  return enqueueHistoryWrite(async () => {
    const snapshot = !options?.localOnly && isIndexedDbAvailable() && storage === getHistoryLocalStorage()
      ? await readHistoryBackupFromDb<DivinationRecord>() : undefined;
    const rows = decodeStoredDivinationHistory(
      readLocalValueStrict(DIVINATION_RECORDS_STORAGE_KEY, storage, {
        allowPolicyDeniedLocalStorageFallback: snapshot !== undefined,
      }), { strict: true },
    );
    const local = new Map(rows.map((entry) => [entry.meta.id, entry]));
    const metadata = snapshot ? decodeHistoryMetadata(snapshot.metadata) : null;
    const dbVersions = new Map(metadata?.map(({ id, updatedAt }) => [id, updatedAt]));
    const blocked = blockedHistoryIds(snapshot?.tombstones.keys(), storage);
    const records = bridge.sortedHistory(metadata, rows, blocked);
    return records.map((rec) => {
      const fullResult = originalFromMirror(local.get(rec.id), rec);
      // 备份随完整原盘保存 currentTime 和 timeBasis，旧盘缺省信封时原样导出。
      const dbResult = dbVersions.get(rec.id) === rec.updatedAt
        ? snapshot?.results.get(rec.id) : undefined;
      return encodeDivinationRecord(rec, fullResult ?? dbResult);
    });
  });
}

async function commitDivinationImport(
  bridge: HistoryStoreOpsBridge,
  incoming: readonly unknown[],
  storage?: Storage,
  readProcessedIds?: () => ReadonlySet<string> | 'all',
  expectedOriginals?: ReadonlyMap<string, unknown>,
): Promise<HistoryImportSummary> {
  if (isIndexedDbAvailable() && (!storage || storage === getHistoryLocalStorage())) {
    const valid = incoming.flatMap((item) => {
      const row = decodeStoredDivinationRecord(item);
      return row ? [{ ...row, fullResult: row.fullResult === undefined ? undefined : normalizeHistoryOriginal(row.fullResult) }] : [];
    });
    const invalid = valid.length < incoming.length;
    if (!valid.length) return { added: 0, conflicts: 0, failed: invalid };
    const originalIds = new Set(valid.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
    let localReadFailure: unknown;
    const committed = await updateHistoryBatchInDb((existing: DivinationRecord[], withOriginal, originals, deleted) => {
      const liveOriginals = new Map(originals);
      let stored: ReturnType<typeof readStoredHistoryForImport>;
      try {
        stored = readStoredHistoryForImport(storage, !expectedOriginals);
      } catch (cause) {
        localReadFailure = cause;
        throw cause;
      }
      const local = stored ?? [];
      const database = new Map(decodeHistoryMetadata(existing).map((row) => [row.id, row]));
      const blocked = blockedHistoryIds(deleted.keys(), storage);
      const merged = bridge.mergeHistoryFallbacks([...database.values()], local, blocked);
      for (const { meta, fullResult } of local) {
        // The merged metadata may be a copy even when the local result wins.
        const winner = merged.get(meta.id);
        if (winner && winner.updatedAt <= meta.updatedAt && fullResult !== undefined) {
          withOriginal.add(meta.id);
          liveOriginals.set(meta.id, fullResult);
        }
      }
      const pending = pendingImportRows(valid, readProcessedIds?.());
      const changes = planDivinationImport([...merged.values()], withOriginal, pending,
        new Set([...blocked, ...historyReplacementIds(local)]), liveOriginals, expectedOriginals);
      const entries = [...changes.entries];
      for (const { meta } of changes.entries) database.set(meta.id, meta);
      const metadata = applyIndependentDrawMarkers(database.values(), merged, entries);
      return {
        entries, deleteIds: [],
        result: { ...changes, database: metadata, localReadable: stored !== null, blocked, changed: entries.length > 0 },
      };
    }, originalIds);
    if (localReadFailure) throw localReadFailure;
    if (!committed) return { added: 0, conflicts: 0, failed: true };
    const { entries } = committed;
    const deleteIds = committed.blocked;
    const markedIds = new Set(entries.filter(({ meta }) => meta.independentDraw).map(({ meta }) => meta.id));
    let stored: ReturnType<typeof readStoredHistoryForImport>;
    try {
      stored = readStoredHistoryForImport(storage, true);
    } catch (cause) {
      // IndexedDB has committed, but the local mirror cannot safely be replaced.
      bridge.notifyHistoryDbChanged();
      throw cause;
    }
    const local = (stored ?? []).map((row) => markedIds.has(row.meta.id) && !row.meta.independentDraw
      ? { ...row, meta: { ...row.meta, independentDraw: true as const } }
      : row);
    const mirror = entries.length && committed.localReadable && stored !== null
      ? writeLocalStorageHistoryMirror(bridge, committed.database, local, deleteIds)
      : { next: bridge.sortedHistory(committed.database, local, deleteIds), saved: true };
    for (const { meta, result } of entries) {
      if (result !== undefined) bridge.cacheDivinationResultInMemory(`${meta.id}:${meta.updatedAt}`, result);
    }
    if (committed.changed) bridge.notifyHistoryDbChanged();
    bridge.publishHistory(mirror.next, deleteIds, true);
    return importOutcome(committed, invalid || !mirror.saved);
  }

  const summary = commitLocalDivinationImport(incoming, storage, expectedOriginals, readProcessedIds?.());
  if (summary.added) {
    if (expectedOriginals && (!storage || storage === getHistoryLocalStorage())) {
      const local = readStoredHistoryForImport(storage) ?? [];
      bridge.notifyHistoryDbChanged();
      bridge.publishHistory(bridge.sortedHistory(null, local), new Set(), false);
    } else {
      bridge.emitStoreChange();
    }
  }
  return summary;
}

export function importDivinationRecordsWithStore(
  bridge: HistoryStoreOpsBridge,
  incoming: readonly unknown[],
  storage?: Storage,
  readProcessedIds?: () => ReadonlySet<string> | 'all',
  expectedOriginals?: ReadonlyMap<string, unknown>,
): Promise<HistoryImportSummary> {
  return enqueueHistoryWrite(() => commitDivinationImport(bridge, incoming, storage, readProcessedIds, expectedOriginals));
}
