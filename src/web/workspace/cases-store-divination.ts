import { onStorageChange, retryableModule } from '../browser-storage';
import { toast } from '../../components/ui/toast';
import { warnDev } from '../../lib/dev-log';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY, TEMPORARY_CASE_STORAGE_KEY, parseJsonArray, type PersonalCase,
} from './case-codec';
import {
  decodeDivinationHistory, decodeHistoryMetadata, encodeDivinationRecord,
  hasRenderableDivinationResult, pruneHistoryResultSnapshots, sortDivinationRecords,
  type DivinationRecord,
} from './divination-codec';
import {
  getHistoryLocalStorage, isIndexedDbAvailable, migrateLegacyLocalHistoryToDb,
  readHistoryDbSnapshot, readLocalValueStrict, type HistoryImportSummary,
} from './history-tx';
import type { DivinationSaveEntry } from './history-backup-ops';
import {
  CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, HISTORY_RESULT_MEM_CACHE_LIMIT,
  HISTORY_SYNC_KEY, createHistorySyncChannel, emitHistoryChange, generateId, readStorage,
} from './cases-store-shared';
import { getActiveCaseId, getPersonalCaseById, loadPersonalCases } from './cases-store-personal';
import { loadCompatibilityRecords } from './cases-store-compat';

export interface HistoryStoreOpsBridge {
  generateId: typeof generateId;
  getActiveCaseId: () => string | null;
  getPersonalCaseById: (id: string | null | undefined) => PersonalCase | null;
  loadDivinationRecords: () => DivinationRecord[];
  getCachedDivinationResult: (id: string) => unknown;
  cacheDivinationResultInMemory: (id: string, result: unknown) => void;
  publishHistory: (next: DivinationRecord[], deleteIds: ReadonlySet<string>, hydrated: boolean) => void;
  emitStoreChange: () => void;
  notifyHistoryDbChanged: () => void;
}

function readLocalDivinationRecords(storage?: Storage): DivinationRecord[] {
  const entries = decodeDivinationHistory(readStorage(DIVINATION_RECORDS_STORAGE_KEY, storage));
  const byId = new Map(entries.map(({ meta, fullResult }) => [meta.id, fullResult]));
  return sortDivinationRecords(entries.map(({ meta }) => meta))
    .map((meta) => encodeDivinationRecord(meta, byId.get(meta.id)));
}

function pruneStaleHistorySnapshots(records: readonly DivinationRecord[], checkRevision = false) {
  const versions = new Map(records.map(({ id, updatedAt }) => [id, updatedAt]));
  pruneHistoryResultSnapshots(({ recordId, recordUpdatedAt, mode }) => recordId !== undefined && mode !== 'compatibility' &&
    (!versions.has(recordId) || Boolean(checkRevision && recordUpdatedAt && versions.get(recordId) !== recordUpdatedAt)));
}

/** 创建带独立内存缓存、跨标签广播通道与分片重连能力的占卜历史存储实例。 */
export function createDivinationStore() {
  const { historySyncChannel, notifyHistoryDbChanged } = createHistorySyncChannel();
  let divinationRecordsCache: DivinationRecord[] | null = null;
  const divinationResultMemCache = new Map<string, unknown>();
  let historyHydratePromise: Promise<DivinationRecord[]> | null = null;
  let historyHydrated = false;
  let historyGeneration = 0;

  function cacheDivinationResultInMemory(id: string, result: unknown): void {
    if (!hasRenderableDivinationResult(result)) return;
    divinationResultMemCache.delete(id);
    divinationResultMemCache.set(id, result);
    if (divinationResultMemCache.size > HISTORY_RESULT_MEM_CACHE_LIMIT) {
      divinationResultMemCache.delete(divinationResultMemCache.keys().next().value!);
    }
  }

  function retainCachedResults(records: readonly DivinationRecord[]) {
    if (!divinationResultMemCache.size) return;
    const liveKeys = new Set(records.map(({ id, updatedAt }) => `${id}:${updatedAt}`));
    for (const key of divinationResultMemCache.keys()) {
      if (!liveKeys.has(key)) divinationResultMemCache.delete(key);
    }
  }

  function hasAuthoritativeDivinationHistory(): boolean {
    if (isIndexedDbAvailable()) return historyHydrated;
    try {
      const storage = getHistoryLocalStorage();
      return Boolean(storage && parseJsonArray(readLocalValueStrict(DIVINATION_RECORDS_STORAGE_KEY, storage)));
    } catch (error) {
      warnDev('cases-store', '检查本地占卜历史可用性失败', error);
      return false;
    }
  }

  /**
   * 异步打开 IndexedDB 并加载 V2 占卜历史记录；
   * 若运行环境不支持 IndexedDB（如 Node 单测或受限沙盒），使用 localStorage 单源存储。
   */
  async function ensureDivinationHistoryReady(fresh = false): Promise<DivinationRecord[]> {
    if (!isIndexedDbAvailable()) {
      return divinationRecordsCache = sortDivinationRecords(
        decodeDivinationHistory(readStorage(DIVINATION_RECORDS_STORAGE_KEY)).map(({ meta }) => meta),
      );
    }

    if (!fresh && historyHydrated && divinationRecordsCache) {
      return divinationRecordsCache;
    }

    if (!historyHydratePromise) {
      const generation = historyGeneration;
      const pending = (async () => {
        await migrateLegacyLocalHistoryToDb();
        const snapshot = await readHistoryDbSnapshot<DivinationRecord>();
        if (!snapshot) {
          warnDev('cases-store', '读取 IndexedDB 占卜历史失败');
          divinationRecordsCache ??= [];
          historyHydrated = false;
          return divinationRecordsCache;
        }
        const finalList = sortDivinationRecords(decodeHistoryMetadata(snapshot.records));
        if (generation !== historyGeneration) return ensureDivinationHistoryReady();
        const previous = divinationRecordsCache;
        retainCachedResults(finalList);
        pruneStaleHistorySnapshots(finalList, true);
        divinationRecordsCache = finalList;
        historyHydrated = true;
        const fields = ['id', 'updatedAt', 'summaryTitle', 'question', 'independentDraw'] as const;
        if ((previous?.length ?? 0) !== finalList.length ||
            finalList.some((row, index) => fields.some((field) => previous?.[index]?.[field] !== row[field]))) {
          emitHistoryChange();
        }
        return finalList;
      })().finally(() => {
        if (historyHydratePromise === pending) historyHydratePromise = null;
      });
      historyHydratePromise = pending;
    }

    return historyHydratePromise;
  }

  function loadDivinationRecords(): DivinationRecord[] {
    if (!isIndexedDbAvailable()) {
      return readLocalDivinationRecords();
    }

    if (divinationRecordsCache === null) {
      divinationRecordsCache = [];
      void ensureDivinationHistoryReady();
    }
    return divinationRecordsCache;
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const seenNonces = new Set<string>();
    const refreshHistory = (nonce: string | null) => {
      if (nonce !== null) {
        if (seenNonces.has(nonce)) return;
        seenNonces.add(nonce);
        if (seenNonces.size > 64) seenNonces.delete(seenNonces.values().next().value!);
      }
      historyGeneration++;
      historyHydrated = false;
      historyHydratePromise = null;
      divinationResultMemCache.clear();
      void ensureDivinationHistoryReady().catch((error) => {
        warnDev('cases-store', '同步其他标签页的占卜历史失败', error);
      });
    };
    window.addEventListener('storage', (e) => {
      if (e.key === HISTORY_SYNC_KEY) {
        if (isIndexedDbAvailable()) refreshHistory(e.newValue);
      } else if ((e.key === DIVINATION_RECORDS_STORAGE_KEY || e.key === null) && !isIndexedDbAvailable()) {
        pruneStaleHistorySnapshots(loadDivinationRecords());
      }
      if (e.key === PERSONAL_CASES_STORAGE_KEY || e.key === null) {
        const ids = new Set(loadPersonalCases().map(({ id }) => id));
        pruneHistoryResultSnapshots((snapshot) => snapshot.caseId !== undefined && !ids.has(snapshot.caseId));
      }
      if (e.key === COMPATIBILITY_RECORDS_STORAGE_KEY || e.key === null) {
        const ids = new Set(loadCompatibilityRecords().map(({ id }) => id));
        pruneHistoryResultSnapshots((snapshot) => snapshot.recordId !== undefined && snapshot.mode === 'compatibility' && !ids.has(snapshot.recordId));
      }
    });
    historySyncChannel?.addEventListener('message', (e) => {
      if (typeof e.data === 'string' && isIndexedDbAvailable()) refreshHistory(e.data);
    });
  }

  function publishHistory(next: DivinationRecord[], deleteIds: ReadonlySet<string>, hydrated: boolean) {
    historyGeneration++;
    historyHydratePromise = null;
    divinationRecordsCache = next;
    historyHydrated = hydrated;
    if (deleteIds.size) retainCachedResults(next);
    emitHistoryChange();
  }

  const historyOpsBridge: HistoryStoreOpsBridge = {
    generateId,
    getActiveCaseId,
    getPersonalCaseById,
    loadDivinationRecords,
    getCachedDivinationResult: (id: string) => divinationResultMemCache.get(id),
    cacheDivinationResultInMemory,
    publishHistory,
    emitStoreChange: emitHistoryChange,
    notifyHistoryDbChanged,
  };

  type HistoryOps = typeof import('./history-backup-ops');
  const historyOps = retryableModule(async () => {
    const module = await import('./history-backup-ops');
    if (!module?.saveDivinationRecordWithStore) throw new Error('history-backup-ops chunk unavailable');
    return module;
  });

  async function runHistoryOperation<T>(
    operation: (module: HistoryOps, store: HistoryStoreOpsBridge) => Promise<T>,
    failure: string,
    fallback: () => T,
  ): Promise<T> {
    try {
      return await operation(await historyOps.load(), historyOpsBridge);
    } catch (error) {
      warnDev('cases-store', failure, error);
      return fallback();
    }
  }

  const loadDivinationRecordResultAtRevision = (id: string, expectedUpdatedAt?: string): Promise<unknown | undefined> => {
    if (!id) return Promise.resolve(undefined);
    return runHistoryOperation((module, store) => module.loadDivinationRecordResultWithStore(store, id, expectedUpdatedAt),
      '读取占卜历史原盘失败', () => undefined);
  };

  const loadDivinationRecordResult = (id: string) => loadDivinationRecordResultAtRevision(id);

  const saveDivinationRecord = (entry: DivinationSaveEntry): Promise<DivinationRecord | null> =>
    runHistoryOperation((module, store) => module.saveDivinationRecordWithStore(store, entry), '保存占卜历史失败', () => null);

  const deleteDivinationRecord = (id: string): Promise<DivinationRecord[]> =>
    runHistoryOperation((module, store) => module.deleteDivinationRecordWithStore(store, id), '删除占卜历史失败', () => {
      toast.error('占卜历史移除失败，请重试。');
      return loadDivinationRecords();
    });

  const exportAllDivinationRecordsForBackup = async (
    storage = getHistoryLocalStorage(),
    options?: { localOnly?: boolean },
  ): Promise<DivinationRecord[]> =>
    (await historyOps.load()).exportAllDivinationRecordsForBackupWithStore(historyOpsBridge, storage, options);

  const importDivinationRecords = async (
    incoming: readonly unknown[],
    storage?: Storage,
  ): Promise<HistoryImportSummary> =>
    (await historyOps.load()).importDivinationRecordsWithStore(historyOpsBridge, incoming, storage);

  const CASES_STORE_STORAGE_KEYS: readonly string[] = [
    PERSONAL_CASES_STORAGE_KEY,
    ACTIVE_CASE_ID_STORAGE_KEY,
    TEMPORARY_CASE_STORAGE_KEY,
    COMPATIBILITY_RECORDS_STORAGE_KEY,
  ];

  const onCasesStoreChange = (listener: () => void): () => void => {
    const include = (key: string | null) =>
      key === null ||
      CASES_STORE_STORAGE_KEYS.includes(key) ||
      (!isIndexedDbAvailable() && key === DIVINATION_RECORDS_STORAGE_KEY);
    return onStorageChange(include, [CASES_STORE_EVENT, HISTORY_RECORDS_EVENT], listener);
  };

  return {
    deleteDivinationRecord,
    ensureDivinationHistoryReady,
    exportAllDivinationRecordsForBackup,
    hasAuthoritativeDivinationHistory,
    importDivinationRecords,
    loadDivinationRecordResult,
    loadDivinationRecordResultAtRevision,
    loadDivinationRecords,
    onCasesStoreChange,
    saveDivinationRecord,
  };
}
