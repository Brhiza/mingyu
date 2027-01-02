import type { LocalDataImportSummary } from './backup-validation';
import { sameJsonValue } from '../../core/json-value';
import {
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  decodeCompatibilityRecord,
  decodePersonalCase,
  ensureCaseLocationResolverLoaded,
} from './case-codec';
import { CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, exportAllDivinationRecordsForBackup, readStoredPersonalCaseRows } from './cases-store';
import { decodeDivinationRecord } from './divination-codec';
import { getHistoryLocalStorage } from './history-tx';
import { collectLegacyCases, restoreLegacyActiveCaseId } from './legacy-import/case-converters';
import { collectLegacyCompatibility, convertLegacyHistoryRow } from './legacy-import/record-converters';
import {
  clearLegacySydfAiCredentials,
  detectLegacySydfStorage,
  safeGet,
  safeRemove,
  type LegacySydfDetection,
} from './legacy-import/storage-helpers';
import {
  LEGACY_SYDF_ACTIVE_CASE_KEY,
  LEGACY_SYDF_AI_KEYS_KEY,
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  LEGACY_SYDF_HISTORY_KEYS,
  LEGACY_SYDF_PREFERENCES_KEY,
  LEGACY_V1_ACTIVE_CASE_KEY,
  LEGACY_V1_AI_SETTINGS_KEY,
  LEGACY_V1_COMPAT_KEY,
  LEGACY_V1_HISTORY_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  hasAnyLegacySydfStorageKey,
  hasLegacyProfileKeys,
  parseLegacyJson,
} from './legacy-sydf-keys';
import { encodeBackupPayload } from './workspace-migrations';

export {
  LEGACY_SYDF_ACTIVE_CASE_KEY,
  LEGACY_SYDF_AI_KEYS_KEY,
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  LEGACY_SYDF_HISTORY_KEYS,
  LEGACY_SYDF_PREFERENCES_KEY,
  LEGACY_V1_ACTIVE_CASE_KEY,
  LEGACY_V1_AI_SETTINGS_KEY,
  LEGACY_V1_COMPAT_KEY,
  LEGACY_V1_HISTORY_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  clearLegacySydfAiCredentials,
  detectLegacySydfStorage,
  hasAnyLegacySydfStorageKey,
  hasLegacyProfileKeys,
  type LegacySydfDetection,
};

export interface LegacySydfImportSummary {
  personalCasesAdded: number;
  personalCasesSkippedCapacity: number;
  invalidCasesSkipped: number;
  compatibilityAdded: number;
  historyAdded: number;
  historyConflicts: number;
  historySkippedCapacity: number;
  legacyAiKeysCleared: boolean;
  legacyKeysCleaned: boolean;
  failedItems: string[];
}

export async function importLegacySydfDataAsync(
  options?: { storage?: Storage; cleanupLegacy?: boolean },
): Promise<LegacySydfImportSummary> {
  const storage = options?.storage ?? getHistoryLocalStorage();
  if (!storage) {
    throw new Error('当前环境不支持本地存储，无法导入旧版数据。');
  }

  await ensureCaseLocationResolverLoaded();
  const { cases, invalidCount, vueInvalidCount, v1InvalidCount } = collectLegacyCases(storage);
  const { records: compatRecords, invalidCount: compatInvalidCount } = collectLegacyCompatibility(storage);
  const historySources = [...LEGACY_SYDF_HISTORY_KEYS, LEGACY_V1_HISTORY_KEY].flatMap((key) => {
    const raw = safeGet(storage, key);
    const rows = parseLegacyJson<unknown>(raw);
    return Array.isArray(rows) && rows.length ? [{ key, raw, rows: rows.map(convertLegacyHistoryRow) }] : [];
  });
  const historyRows = historySources.flatMap(({ rows }) => rows.filter((row) => row !== null));
  const items: Record<string, string> = {};
  if (cases.length > 0) items[PERSONAL_CASES_STORAGE_KEY] = JSON.stringify(cases);
  if (compatRecords.length > 0) items[COMPATIBILITY_RECORDS_STORAGE_KEY] = JSON.stringify(compatRecords);
  if (historyRows.length > 0) items[DIVINATION_RECORDS_STORAGE_KEY] = JSON.stringify(historyRows);

  let imported: LocalDataImportSummary | undefined;
  if (Object.keys(items).length > 0) {
    const { importLocalDataBackupAsync } = await import('./backup-import-transaction');
    imported = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload(items)), storage);
  }

  const failedItems = imported?.failedItems ?? [];
  const personalCasesSkippedCapacity = imported?.personalCasesSkippedCapacity ?? 0;
  const compatibilityAdded = imported?.compatibilityAdded ?? 0;
  const historyAdded = imported?.historyAdded ?? 0;
  const historyConflicts = imported?.historyConflicts ?? 0;
  const historySkippedCapacity = imported?.historySkippedCapacity ?? 0;

  if (!failedItems.includes(PERSONAL_CASES_STORAGE_KEY)) {
    restoreLegacyActiveCaseId(storage, cases);
  }

  const legacyAiKeysCleared = clearLegacySydfAiCredentials(storage);
  const shouldCleanup = options?.cleanupLegacy !== false;
  let legacyKeysCleaned = legacyAiKeysCleared;

  if (shouldCleanup) {
    const canCleanCasesBase =
      !failedItems.includes(PERSONAL_CASES_STORAGE_KEY) &&
      personalCasesSkippedCapacity === 0;
    const storedCaseIds = canCleanCasesBase && cases.length > 0
      ? new Set(readStoredPersonalCaseRows(storage).map((row) => decodePersonalCase(row)?.id).filter(Boolean))
      : undefined;
    const allCasesPersisted = cases.length === 0 || (storedCaseIds !== undefined && cases.every((item) => storedCaseIds.has(item.id)));
    const canCleanCases = canCleanCasesBase && allCasesPersisted;
    if (canCleanCases && vueInvalidCount === 0) {
      for (const key of [LEGACY_SYDF_CASES_KEY, LEGACY_SYDF_GUANGXING_BIRTH_KEY, LEGACY_SYDF_ACTIVE_CASE_KEY]) {
        if (safeRemove(storage, key)) legacyKeysCleaned = true;
      }
    }
    if (canCleanCases && v1InvalidCount === 0) {
      for (const key of [LEGACY_V1_PERSONAL_CASES_KEY, LEGACY_V1_ACTIVE_CASE_KEY]) {
        if (safeRemove(storage, key)) legacyKeysCleaned = true;
      }
    }
    if (!failedItems.includes(COMPATIBILITY_RECORDS_STORAGE_KEY) && compatInvalidCount === 0 && compatRecords.length > 0) {
      const storedCompatRows = parseLegacyJson<unknown[]>(safeGet(storage, COMPATIBILITY_RECORDS_STORAGE_KEY)) ?? [];
      const storedCompatIds = new Set(
        storedCompatRows.map((row) => decodeCompatibilityRecord(row)?.id).filter(Boolean),
      );
      if (compatRecords.every((item) => storedCompatIds.has(item.id)) && safeRemove(storage, LEGACY_V1_COMPAT_KEY)) {
        legacyKeysCleaned = true;
      }
    }

    if (historyAdded > 0) {
      const stored = await exportAllDivinationRecordsForBackup(storage).catch(() => []);
      const byId = new Map(stored.map((row) => [row.id, decodeDivinationRecord(row)]));
      for (const { key, raw, rows } of historySources) {
        if (rows.every((row) => row !== null && sameJsonValue(decodeDivinationRecord(row), byId.get(row.id))) &&
            safeGet(storage, key) === raw) {
          if (safeRemove(storage, key)) legacyKeysCleaned = true;
        }
      }
    }
  }

  return {
    personalCasesAdded: imported?.personalCasesAdded ?? 0,
    personalCasesSkippedCapacity,
    invalidCasesSkipped: invalidCount,
    compatibilityAdded,
    historyAdded,
    historyConflicts,
    historySkippedCapacity,
    legacyAiKeysCleared,
    legacyKeysCleaned,
    failedItems,
  };
}

const pendingMigrations = new WeakMap<Storage, Promise<LegacySydfImportSummary | null>>();

export function ensureLegacySydfMigrated(
  storage: Storage | undefined = getHistoryLocalStorage(),
): Promise<LegacySydfImportSummary | null> {
  if (!storage || !hasAnyLegacySydfStorageKey(storage) || !detectLegacySydfStorage(storage).hasLegacyData) {
    return Promise.resolve(null);
  }
  const existing = pendingMigrations.get(storage);
  if (existing) return existing;

  const task = importLegacySydfDataAsync({ storage })
    .then((summary) => {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' &&
          (summary.personalCasesAdded > 0 || summary.compatibilityAdded > 0 || summary.historyAdded > 0)) {
        window.dispatchEvent(new Event(CASES_STORE_EVENT));
        window.dispatchEvent(new Event(HISTORY_RECORDS_EVENT));
      }
      return summary;
    })
    .finally(() => {
      pendingMigrations.delete(storage);
    });

  pendingMigrations.set(storage, task);
  return task;
}
