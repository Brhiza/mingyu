import { toast } from '../components/ui/toast';
import { sameJsonValue } from '../json-value';
import { methodLabels } from '../method-meta';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE, type HistoryDbRecordShape } from './history-db';
import {
  DIVINATION_RECORDS_STORAGE_KEY, MAX_DIVINATION_RECORDS, encodeDivinationRecord, extractSummaryTitleFromResult,
  hasRenderableDivinationResult, historyReplacementIds, planDivinationImport, pruneHistoryResultSnapshots, rememberHistoryResultVersion, sortDivinationRecords,
  type DivinationRecord, type NormalizedDivinationEntry, type PersonalCase,
} from './history-codec';
import {
  awaitTransaction, createHistoryWriteQueue, decodeStoredDivinationHistory, decodeStoredDivinationRecord,
  getHistoryLocalStorage, getHistoryResultFromDb, isIndexedDbAvailable, openHistoryDb,
  readAllHistoryRecordsFromDb, readLocalValue, readLocalValueStrict, readStoredHistoryForImport, updateHistoryBatchInDb,
  writeHistoryMirror, writeLocalJson, type HistoryImportSummary, type StoredDivinationRecord,
} from './history-tx';

const LOCAL_STORAGE_HISTORY_MIRROR_LIMIT = 30;
const enqueueHistoryWrite = createHistoryWriteQueue();

interface StoredResultEntry {
  id: string;
  result: unknown;
  updatedAt: string;
}

export type DivinationSaveEntry = Omit<DivinationRecord, 'id' | 'createdAt' | 'updatedAt' | 'methodLabel' | 'type'> & {
  id?: string;
  /** Independent casts keep their own history entry even when their results coincide. */
  deduplicate?: boolean;
  type?: 'divination' | 'instant';
  methodLabel?: string;
};

export interface HistoryStoreOpsBridge {
  generateId: (prefix?: string) => string;
  getActiveCaseId: () => string | null;
  getPersonalCaseById: (id: string | null | undefined) => PersonalCase | null;
  ensureDivinationHistoryReady: () => Promise<DivinationRecord[]>;
  loadDivinationRecords: () => DivinationRecord[];
  readDivinationRecordsFromLocalStorageRaw: (storage?: Storage) => NormalizedDivinationEntry[];
  readHistoryForWrite: (storage?: Storage) => NormalizedDivinationEntry[];
  decodeHistoryMetadata: (rows: readonly DivinationRecord[]) => DivinationRecord[];
  mergeHistoryFallbacks: (
    records: readonly DivinationRecord[] | null,
    local: readonly NormalizedDivinationEntry[],
  ) => Map<string, DivinationRecord>;
  getCachedDivinationResult: (id: string) => unknown | undefined;
  cacheDivinationResultInMemory: (id: string, result: unknown) => void;
  publishHistory: (next: DivinationRecord[], deleteIds: ReadonlySet<string>, hydrated: boolean) => void;
  emitStoreChange: () => void;
  notifyHistoryDbChanged: () => void;
}

function readHistoryForWrite() {
  return decodeStoredDivinationHistory(readLocalValue(DIVINATION_RECORDS_STORAGE_KEY));
}

function decodeHistoryMetadata(rows: readonly StoredDivinationRecord[]) {
  return rows.flatMap((row) => decodeStoredDivinationRecord(row)?.meta ?? []);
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

  const next = sortDivinationRecords([...bridge.mergeHistoryFallbacks(database, retained).values()]);
  if (!canWrite) return { next, saved: false };

  const byId = new Map(retained.map((row) => [row.meta.id, row]));
  const dbById = new Map(database?.map((meta) => [meta.id, meta]));
  type MirrorRow = DivinationRecord & { fullResult?: unknown; replaces?: string[]; mirrored?: true; localOnly?: true };
  const rows = next.map<MirrorRow>((meta) => {
    const entry = byId.get(meta.id);
    const original = entry && entry.meta.updatedAt >= meta.updatedAt ? entry.fullResult : undefined;
    if (!dbById.has(meta.id) || entry?.replaces?.length || original !== undefined) {
      return database && original !== undefined
        ? { ...meta, fullResult: original, replaces: entry?.replaces }
        : {
            ...encodeDivinationRecord(meta, original, entry?.replaces),
            ...(entry?.mirrored ? { mirrored: true as const } : {}),
            ...(entry?.localOnly ? { localOnly: true as const } : {}),
          };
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
): Promise<unknown | undefined> {
  if (!id) return undefined;
  const rows = bridge.readDivinationRecordsFromLocalStorageRaw();
  if (historyReplacementIds(rows).has(id)) return undefined;
  const local = rows.find((entry) => entry.meta.id === id);
  if (isIndexedDbAvailable()) {
    const records = await bridge.ensureDivinationHistoryReady();
    const current = records.find((record) => record.id === id);
    if (local?.fullResult !== undefined && (!current || current.updatedAt <= local.meta.updatedAt)) {
      return local.fullResult;
    }
    if (!current && !local?.fullResult) return undefined;
    const cached = bridge.getCachedDivinationResult(id);
    if (cached !== undefined) return cached;
    const fromDb = await getHistoryResultFromDb(id);
    if (fromDb !== undefined) {
      bridge.cacheDivinationResultInMemory(id, fromDb);
      return fromDb;
    }
  }
  return local?.fullResult;
}

function normalizeSnapshotForComparison(result: unknown): unknown {
  if (!hasRenderableDivinationResult(result)) return undefined;
  try {
    return JSON.parse(JSON.stringify(result)) as unknown;
  } catch {
    return undefined;
  }
}

async function commitDivinationRecord(
  bridge: HistoryStoreOpsBridge,
  entry: DivinationSaveEntry,
): Promise<DivinationRecord> {
  const hasDb = isIndexedDbAvailable();
  const now = new Date().toISOString();
  const activeCaseId = bridge.getActiveCaseId();
  const activeCase = entry.caseId
    ? bridge.getPersonalCaseById(entry.caseId)
    : activeCaseId
      ? bridge.getPersonalCaseById(activeCaseId)
      : null;
  const methodLabel =
    entry.methodLabel ||
    (methodLabels as Record<string, string>)[entry.method] ||
    String(entry.method);
  const cleanQuestion = entry.question?.trim() || `${methodLabel}排盘`;
  const targetId = entry.id || bridge.generateId('rec');
  const summaryTitle =
    (typeof entry.summaryTitle === 'string' && entry.summaryTitle.trim() ? entry.summaryTitle.trim() : undefined) ??
    extractSummaryTitleFromResult(entry.result);
  const fullResult = hasRenderableDivinationResult(entry.result) ? entry.result : undefined;

  const independentDraw = entry.independentDraw === true || entry.deduplicate === false;
  const snapshot = independentDraw ? undefined : normalizeSnapshotForComparison(fullResult);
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
      const fallback = localById.get(item.id);
      const original = fallback && fallback.meta.updatedAt >= item.updatedAt && fallback.fullResult !== undefined
        ? fallback.fullResult : originals.get(item.id);
      return sameJsonValue(normalizeSnapshotForComparison(original), snapshot);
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

  const result = fullResult ?? await loadDivinationRecordResultWithStore(bridge, targetId);
  if (!hasRenderableDivinationResult(result)) throw new Error('占卜原盘无法保存。');

  function replacementIds(local: readonly NormalizedDivinationEntry[], droppedIds: string[]) {
    const replaced = new Set([targetId, ...droppedIds]);
    const chain = new Map(local.map((row) => [row.meta.id, row.replaces]));
    for (const id of [targetId, ...droppedIds]) {
      for (const previous of chain.get(id) ?? []) replaced.add(previous);
    }
    replaced.delete(targetId);
    return replaced;
  }

  const committed = hasDb ? await updateHistoryBatchInDb((existing: DivinationRecord[], _withOriginal, originals) => {
    const local = readHistoryForWrite();
    if (historyReplacementIds(local).has(targetId)) throw new Error('该占卜历史已被替换。');
    const database = decodeHistoryMetadata(existing);
    const merged = bridge.mergeHistoryFallbacks(database, local);
    const records = sortDivinationRecords([...merged.values()]);
    const { meta, droppedIds } = plan(records, local, originals);
    const deleteIds = replacementIds(local, droppedIds);
    const entries: { meta: DivinationRecord; result?: unknown }[] = [{ meta, result }];
    const retained = database.flatMap((row) => {
      if (row.id === meta.id || deleteIds.has(row.id)) return [];
      if (row.independentDraw || !merged.get(row.id)?.independentDraw) return [row];
      // Persist local markers before quota trimming can discard their mirror rows.
      const marked = { ...row, independentDraw: true as const };
      entries.push({ meta: marked });
      return [marked];
    });
    return {
      entries,
      deleteIds: [...deleteIds],
      result: { meta, database: [meta, ...retained], deleteIds, local },
    };
  }, snapshot === undefined ? undefined : matchesInput) : null;

  if (committed) {
    const { meta, database, deleteIds, local } = committed;
    const { next, saved } = refreshCommittedHistoryMirror(bridge, database, local, deleteIds, meta);
    bridge.notifyHistoryDbChanged();
    if (!saved) toast.error('占卜原盘已保存，但本地历史镜像未能更新。');
    rememberHistoryResultVersion(result, meta);
    bridge.cacheDivinationResultInMemory(meta.id, result);
    bridge.publishHistory(next, deleteIds, true);
    return meta;
  }

  const persisted = hasDb ? await readAllHistoryRecordsFromDb<DivinationRecord>() : null;
  const database = persisted && decodeHistoryMetadata(persisted);
  const originals = new Map(await Promise.all((database ?? []).filter(matchesInput).map(async ({ id }) =>
    [id, await getHistoryResultFromDb(id)] as const)));
  const local = readStoredHistoryForImport() ?? [];
  if (historyReplacementIds(local).has(targetId)) throw new Error('该占卜历史已被替换。');
  const records = sortDivinationRecords([...bridge.mergeHistoryFallbacks(database, local).values()]);
  const { meta, droppedIds } = plan(records, local, originals);
  const deleteIds = replacementIds(local, droppedIds);
  const fallback = { meta, fullResult: result, ...(hasDb && deleteIds.size ? { replaces: [...deleteIds] } : {}) };
  const { next, saved } = writeLocalStorageHistoryMirror(bridge, database, local, deleteIds, { fallback });
  if (!saved) throw new Error('占卜历史无法保存。');
  rememberHistoryResultVersion(result, meta);
  bridge.cacheDivinationResultInMemory(meta.id, result);
  bridge.publishHistory(next, deleteIds, database !== null);
  return meta;
}

export function saveDivinationRecordWithStore(
  bridge: HistoryStoreOpsBridge,
  entry: DivinationSaveEntry,
): Promise<DivinationRecord | null> {
  return enqueueHistoryWrite(() => commitDivinationRecord(bridge, entry)).catch(() => {
    toast.error('占卜历史未保存，浏览器存储写入失败。');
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
    const committed = hasDb ? await updateHistoryBatchInDb((existing: DivinationRecord[]) => {
      const local = readHistoryForWrite();
      const deleteIds = getDeleteIds(local);
      const database = decodeHistoryMetadata(existing).filter((row) => !deleteIds.has(row.id));
      return { entries: [], deleteIds: [...deleteIds], result: { database, deleteIds, local } };
    }) : null;
    if (hasDb && !committed) throw new Error('占卜历史移除失败。');
    const local = committed?.local ?? readStoredHistoryForImport() ?? [];
    const deleteIds = committed?.deleteIds ?? getDeleteIds(local);
    if (!hasDb && deleteIds.size > 1) {
      throw new Error('占卜历史移除失败。');
    }
    const mirror = committed
      ? refreshCommittedHistoryMirror(bridge, committed.database, local, deleteIds)
      : { ...writeLocalStorageHistoryMirror(bridge, null, local, deleteIds), local };
    const { next, saved } = mirror;
    if (committed) bridge.notifyHistoryDbChanged();
    if (!saved) {
      const hasLocalOriginal = mirror.local.some(({ meta, fullResult }) => deleteIds.has(meta.id) && fullResult !== undefined);
      if (!committed || hasLocalOriginal) throw new Error('占卜历史移除失败。');
    }
    pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode !== 'compatibility' && deleteIds.has(snapshot.recordId));
    try {
      const { markLegacyHistoryProcessed } = await import('./legacy-migration');
      markLegacyHistoryProcessed(deleteIds, getHistoryLocalStorage());
    } catch {}
    bridge.publishHistory(next, deleteIds, hasDb);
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
}> {
  const db = await openHistoryDb();
  const message = '无法读取 IndexedDB 中的完整占卜历史，备份未导出。';
  if (!db) throw historyBackupUnavailableError(message);
  try {
    const tx = db.transaction([HISTORY_META_STORE, HISTORY_RESULT_STORE], 'readonly');
    const completion = awaitTransaction(tx);
    const readAll = <R>(store: string) => new Promise<R[]>((resolve, reject) => {
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const [metadata, originals] = await Promise.all([
      readAll<T>(HISTORY_META_STORE),
      readAll<StoredResultEntry>(HISTORY_RESULT_STORE),
      completion.then((committed) => {
        if (!committed) throw new Error(message);
      }),
    ]);
    const results = new Map<string, unknown>();
    for (const row of originals) {
      if (row && typeof row.id === 'string' && row.result !== undefined) results.set(row.id, row.result);
    }
    return { metadata, results };
  } catch (cause) {
    throw historyBackupUnavailableError(message, cause);
  }
}

export function commitLocalDivinationImport(
  incoming: readonly unknown[],
  storage?: Storage,
): HistoryImportSummary {
  const valid = incoming.flatMap((row) => decodeStoredDivinationRecord(row) ?? []);
  const invalid = valid.length < incoming.length;
  if (!valid.length) return { added: 0, conflicts: 0, failed: invalid };
  const target = storage ?? getHistoryLocalStorage();
  const rows = readStoredHistoryForImport(target) ?? [];
  if (!target) return { added: 0, conflicts: 0, failed: true };
  const tombstones = historyReplacementIds(rows);
  const existing = rows.filter(({ meta }) => !tombstones.has(meta.id));
  const byId = new Map(existing.map((row) => [row.meta.id, row]));
  const originals = new Set(existing.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
  const { entries, result, conflicts, skippedCapacity, processedIds } = planDivinationImport(
    existing.map(({ meta }) => meta), originals, valid, tombstones,
  );
  const capacity = skippedCapacity ? { skippedCapacity } : {};
  if (entries.length) {
    for (const { meta, result } of entries) {
      const previous = byId.get(meta.id);
      byId.set(meta.id, {
        ...(result === undefined ? previous : undefined),
        meta,
        fullResult: result ?? previous?.fullResult,
        replaces: previous?.replaces,
        ...(result === undefined && !previous ? { localOnly: true as const } : {}),
      });
    }
    const saved = writeLocalJson(DIVINATION_RECORDS_STORAGE_KEY,
      result.map((meta) => {
        const row = byId.get(meta.id);
        const entry = encodeDivinationRecord(meta, row?.fullResult, row?.replaces);
        return {
          ...entry,
          ...(row?.mirrored ? { mirrored: true as const } : {}),
          ...(row?.localOnly ? { localOnly: true as const } : {}),
        };
      }), target);
    if (!saved) return { added: 0, conflicts, failed: true, ...capacity };
  }
  const failed = invalid || skippedCapacity > 0;
  return { added: entries.length, conflicts, failed, ...capacity, ...(failed ? { processedIds } : {}) };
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
    const records = sortDivinationRecords([...bridge.mergeHistoryFallbacks(metadata, rows).values()]);
    return records.map((rec) => {
      const fallback = local.get(rec.id);
      const fullResult = fallback && fallback.meta.updatedAt >= rec.updatedAt ? fallback.fullResult : undefined;
      // 备份随完整原盘保存 currentTime 和 timeBasis，旧盘缺省信封时原样导出。
      return encodeDivinationRecord(rec, fullResult ?? snapshot?.results.get(rec.id));
    });
  });
}

async function commitDivinationImport(
  bridge: HistoryStoreOpsBridge,
  incoming: readonly unknown[],
  storage?: Storage,
): Promise<HistoryImportSummary> {
  if (isIndexedDbAvailable() && (!storage || storage === getHistoryLocalStorage())) {
    const valid = incoming.flatMap((item) => decodeStoredDivinationRecord(item) ?? []);
    const invalid = valid.length < incoming.length;
    if (!valid.length) return { added: 0, conflicts: 0, failed: invalid };
    const originalIds = new Set(valid.filter(({ fullResult }) => fullResult !== undefined).map(({ meta }) => meta.id));
    let localReadFailure: unknown;
    const committed = await updateHistoryBatchInDb((existing: DivinationRecord[], withOriginal) => {
      let stored: ReturnType<typeof readStoredHistoryForImport>;
      try {
        stored = readStoredHistoryForImport(storage, true);
      } catch (cause) {
        localReadFailure = cause;
        throw cause;
      }
      const local = stored ?? [];
      const database = new Map(decodeHistoryMetadata(existing).map((row) => [row.id, row]));
      const merged = bridge.mergeHistoryFallbacks([...database.values()], local);
      for (const { meta, fullResult } of local) {
        // The merged metadata may be a copy even when the local result wins.
        const winner = merged.get(meta.id);
        if (winner && winner.updatedAt <= meta.updatedAt && fullResult !== undefined) {
          withOriginal.add(meta.id);
        }
      }
      const changes = planDivinationImport([...merged.values()], withOriginal, valid, historyReplacementIds(local));
      const entries = [...changes.entries];
      for (const { meta } of changes.entries) database.set(meta.id, meta);
      for (const [id, meta] of database) {
        if (meta.independentDraw || !merged.get(id)?.independentDraw) continue;
        // The local marker already counted as part of the merge. Persist it without replacing the stored result.
        const marked = { ...meta, independentDraw: true as const };
        entries.push({ meta: marked });
        database.set(id, marked);
      }
      return {
        entries, deleteIds: [],
        result: { ...changes, database: [...database.values()], localReadable: stored !== null },
      };
    }, originalIds);
    if (localReadFailure) throw localReadFailure;
    if (!committed) return { added: 0, conflicts: 0, failed: true };
    const { entries, conflicts, skippedCapacity, processedIds } = committed;
    const capacity = skippedCapacity ? { skippedCapacity } : {};
    const deleteIds = new Set<string>();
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
      : { next: sortDivinationRecords([...bridge.mergeHistoryFallbacks(committed.database, local).values()]), saved: true };
    for (const { meta, result } of entries) {
      if (result !== undefined) bridge.cacheDivinationResultInMemory(meta.id, result);
    }
    bridge.notifyHistoryDbChanged();
    bridge.publishHistory(mirror.next, deleteIds, true);
    const failed = invalid || skippedCapacity > 0 || !mirror.saved;
    return { added: entries.length, conflicts, failed, ...capacity, ...(failed ? { processedIds } : {}) };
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
