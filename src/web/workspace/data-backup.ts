import { decodeHouseProfilesStore, deleteFloorPlanImageBlob, floorPlanImageId, PROFILES_STORAGE_KEY } from './fengshui-store';
import { decodeSingleReadings, MAX_STORED_SINGLE_READINGS, SINGLE_READINGS_STORAGE_KEY } from './single-reading-storage';
import { COMPAT_SYSTEMS_STORAGE_KEY, HECAN_STORAGE_KEY } from './system-preference-keys';
import { ROUTER_METHOD_COUNTS_KEY } from '../../router-model/local-preferences';
import { DAILY_HEXAGRAM_STORAGE_KEY, FORTUNE_REPORT_STORAGE_KEY, mergeFortuneReports, sanitizeFortuneReports } from './fortune-storage';
import {
  applyWorkspaceTheme, BACKUP_SETTINGS_RESTORED_EVENT, DISPLAY_THEME_MODE_STORAGE_KEY,
  DRAWER_PINNED_STORAGE_KEY, initSavedDisplayThemeMode, readWorkspacePreferences, WORKSPACE_PREFERENCES_STORAGE_KEY,
} from './workspace-preferences';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY, loadExternalAiQuickJumpSettings,
} from '../external-ai-share';
import { AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY, mergeAgentSessions, sanitizeAgentSessions, withAgentSessionWriteLock } from '../web-agent-storage';
import { GLOBAL_RULES_STORAGE_KEY, normalizeGlobalRules, notifyGlobalRulesChanged, withSettingsWriteLock } from '../web-settings';
import {
  CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, ensureDivinationHistoryReady, exportAllDivinationRecordsForBackup,
  importDivinationRecords, persistCompatibilityRecords, readStoredPersonalCaseRows, withCaseRecordsWriteLock, writePersonalCaseRows,
} from './cases-store';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS, MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY,
  decodePersonalCase, ensureCaseLocationResolverLoaded, mergeArrayById, parseJsonArray, planArchiveMerge,
} from './case-codec';
import { decodeDivinationRecord } from './divination-codec';
import { encodeBackupPayload, parseAndValidateBackupPayload, type LocalDataBackupPayload } from './workspace-migrations';
import { HISTORY_DB_BACKUP_UNAVAILABLE } from './history-backup-ops';
import { getHistoryLocalStorage, isIndexedDbAvailable, readLocalValueStrict, writeLocalValue } from './history-tx';
import { warnDev } from '../../lib/dev-log';
import { collectFloorPlanImages, expectsFloorPlanImage, stageFloorPlanImages } from './floor-plan-backup';
import {
  BACKUP_ARRAY_KEYS, BACKUP_OBJECT_KEYS, BACKUP_SCALAR_KEYS, backupArrayKeys, backupHouseProfiles,
  compatibilityArchive, containsSettings, decodeArchiveRows, emptyImportSummary, isInvalidHistory,
  parseBackupArray, parseBackupObject, personalArchive, preflightStorage, readBackupObject,
  readIncomingArray, recordHistoryImport, validateStructuredSetting, type LocalDataImportSummary,
} from './backup-validation';

export { BACKUP_FORMAT_TAG, BACKUP_SCHEMA_VERSION, type LocalDataBackupPayload } from './workspace-migrations';
export { HISTORY_DB_BACKUP_UNAVAILABLE };
export { BACKUP_SETTINGS_RESTORED_EVENT } from './workspace-preferences';
export { BACKUP_ARRAY_KEYS, BACKUP_SCALAR_KEYS, type LocalDataImportSummary } from './backup-validation';

function collectBackupItems(storage?: Storage, allowPolicyDeniedLocalStorageFallback = false) {
  const items: Record<string, string> = {};
  const options = { allowPolicyDeniedLocalStorageFallback };
  for (const key of [...BACKUP_ARRAY_KEYS, ...BACKUP_SCALAR_KEYS]) {
    if (allowPolicyDeniedLocalStorageFallback && key === DIVINATION_RECORDS_STORAGE_KEY) continue;
    if (key === PERSONAL_CASES_STORAGE_KEY) {
      const raw = readLocalValueStrict(key, storage, options);
      if (raw !== null) parseBackupArray(key, raw);
      const cases = readStoredPersonalCaseRows(storage, options);
      if (raw !== null || cases.length > 0) {
        items[key] = JSON.stringify(cases);
      }
      continue;
    }
    const raw = readLocalValueStrict(key, storage, options);
    if (raw !== null) {
      if (backupArrayKeys.has(key)) parseBackupArray(key, raw);
      else if (BACKUP_OBJECT_KEYS.has(key)) parseBackupObject(key, raw);
      items[key] = raw;
    }
  }
  return items;
}

type StructuredSettingMergeContext = {
  key: string;
  parsed: Record<string, unknown>;
  storage: Storage;
  summary: LocalDataImportSummary;
  restoredImages?: ReadonlyMap<string, string | null>;
};
type StructuredSettingMergeResult =
  | { skip: true }
  | { skip?: false; value: string; rules?: ReturnType<typeof normalizeGlobalRules> };

const STRUCTURED_SETTING_MERGERS: Readonly<Record<string, (ctx: StructuredSettingMergeContext) => StructuredSettingMergeResult>> = {
  [GLOBAL_RULES_STORAGE_KEY]: ({ parsed }) => {
    const rules = normalizeGlobalRules(parsed);
    return { value: JSON.stringify(rules), rules };
  },
  [FORTUNE_REPORT_STORAGE_KEY]: ({ key, parsed, storage, summary }) => {
    const reports = sanitizeFortuneReports(parsed);
    if (Object.keys(reports).length < Object.keys(parsed).length) summary.failedItems.push(key);
    const current = readBackupObject(key, storage);
    const local = current ? sanitizeFortuneReports(current) : {};
    const merged = mergeFortuneReports(local, reports);
    return merged.changed ? { value: JSON.stringify(merged.reports) } : { skip: true };
  },
  [PROFILES_STORAGE_KEY]: ({ key, parsed, storage, summary, restoredImages }) => {
    const incoming = decodeHouseProfilesStore(parsed)!;
    const current = readBackupObject(key, storage);
    const local = current && decodeHouseProfilesStore(current);
    if (current && (!local || local.readFailed)) throw new Error();
    const byId = new Map(local?.profiles.map((profile) => [profile.id, profile]));
    for (const profile of incoming.profiles) {
      const existing = byId.get(profile.id);
      const imageId = restoredImages?.get(profile.id);
      if (imageId === null || (!restoredImages && !existing && expectsFloorPlanImage(profile))) {
        summary.floorPlanImagesMissing++;
      }
      if (imageId || !existing) {
        const owner = existing ?? profile;
        byId.set(profile.id, { ...owner, floorPlan: { ...owner.floorPlan, imageId: imageId ?? '' } });
      }
    }
    return { value: JSON.stringify({ ...incoming, activeId: local?.activeId ?? incoming.activeId, profiles: [...byId.values()] }) };
  },
  [DAILY_HEXAGRAM_STORAGE_KEY]: ({ key, parsed, storage }) => {
    const local = readBackupObject(key, storage);
    return local && validateStructuredSetting(key, local) && String(local.date) >= String(parsed.date)
      ? { skip: true }
      : { value: JSON.stringify(parsed) };
  },
  [ROUTER_METHOD_COUNTS_KEY]: ({ key, parsed, storage }) => {
    const current = readBackupObject(key, storage) ?? { counts: {}, updatedAt: '' };
    if (!validateStructuredSetting(key, current)) throw new Error();
    const counts = { ...current.counts as Record<string, number> };
    for (const [method, count] of Object.entries(parsed.counts as Record<string, number>)) {
      Object.defineProperty(counts, method, {
        value: Math.max(Object.hasOwn(counts, method) ? counts[method]! : 0, count),
        enumerable: true,
        configurable: true,
      });
    }
    return { value: JSON.stringify({ counts, updatedAt: [current.updatedAt, parsed.updatedAt].sort().at(-1) }) };
  },
};

function restoreLocalItems(
  incomingItems: Record<string, unknown>, storage: Storage, preflight = false,
  restoredImages?: ReadonlyMap<string, string | null>,
): LocalDataImportSummary {
  const restoresCurrentStorage = storage === getHistoryLocalStorage();
  const restoredSettings = new Set<string>();
  const summary = emptyImportSummary();

  for (const key of BACKUP_ARRAY_KEYS) {
    if (key === DIVINATION_RECORDS_STORAGE_KEY || !Object.hasOwn(incomingItems, key)) continue;
    const incomingList = readIncomingArray(incomingItems[key]);
    if (!incomingList) {
      summary.failedItems.push(key);
      continue;
    }
    if (!incomingList.length) continue;
    try {
      const existingRaw = readLocalValueStrict(key, storage);
      const existingList = parseBackupArray(key, existingRaw);
      if (key === SINGLE_READINGS_STORAGE_KEY) {
        const readings = decodeSingleReadings(incomingList);
        const live = decodeSingleReadings(existingList);
        const byKey = new Map(live.map((item) => [item.key, item]));
        const skipped = new Set<string>();
        for (const reading of readings) {
          const previous = byKey.get(reading.key);
          if (!previous && byKey.size >= MAX_STORED_SINGLE_READINGS) {
            skipped.add(reading.key);
            continue;
          }
          if (!previous || (Date.parse(reading.updatedAt) || 0) > (Date.parse(previous.updatedAt) || 0)) {
            byKey.set(reading.key, reading);
          }
        }
        summary.singleReadingsSkippedCapacity = skipped.size;
        const merged = [...existingList.filter((item) => decodeSingleReadings([item]).length === 0), ...byKey.values()];
        if (readings.length !== incomingList.length || !writeLocalValue(key, JSON.stringify(merged), storage)) {
          summary.failedItems.push(key);
        }
        continue;
      }
      if (key === AGENT_SESSIONS_STORAGE_KEY) {
        const result = mergeAgentSessions(incomingList, storage);
        summary.chatSessionsAdded = result.added;
        if (result.failed) summary.failedItems.push(key);
        continue;
      }
      if (key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
        const incoming = decodeArchiveRows(compatibilityArchive, incomingList, summary);
        const { added, invalid } = persistCompatibilityRecords((live, before) => {
          // IDs present when the import started were already duplicates, even if since deleted.
          const existingIds = new Set(before.map(({ id }) => id));
          const additions = incoming.filter(({ id }) => !existingIds.has(id));
          const { merged, added, invalid } = mergeArrayById(live, additions, MAX_COMPATIBILITY_RECORDS);
          return { records: added ? merged : undefined, value: { added, invalid } };
        }, storage, existingRaw);
        if (invalid || incoming.length < incomingList.length) summary.failedItems.push(key);
        summary.compatibilityAdded = added;
      } else {
        const incoming = decodeArchiveRows(personalArchive, incomingList, summary);
        const existing = readStoredPersonalCaseRows(storage, {});
        const { merged, invalidRows, skippedCapacity } = planArchiveMerge(existing, incoming, MAX_PERSONAL_CASES);
        const added = merged.slice(existing.length).flatMap((row) => decodePersonalCase(row) ?? []);
        summary.personalCasesSkippedCapacity = skippedCapacity;
        const saved = !added.length || writePersonalCaseRows([...existing, ...added], storage, existingRaw, {
          disallowImplicitEviction: true,
        });
        if (invalidRows || skippedCapacity || incoming.length < incomingList.length || !saved) summary.failedItems.push(key);
        if (saved) summary.personalCasesAdded = added.length;
      }
    } catch (error) {
      warnDev('data-backup', `恢复本地备份记录失败（${key}）`, error);
      summary.failedItems.push(key);
    }
  }

  for (const key of BACKUP_SCALAR_KEYS) {
    if (!Object.hasOwn(incomingItems, key)) continue;
    try {
      const rawValue = incomingItems[key];
      if (typeof rawValue !== 'string') throw new Error();
      if (key === ACTIVE_CASE_ID_STORAGE_KEY && rawValue !== 'temporary' &&
        !readStoredPersonalCaseRows(storage, {}).some((row) => decodePersonalCase(row)?.id === rawValue)) {
        throw new Error();
      }
      if ((key === DISPLAY_THEME_MODE_STORAGE_KEY && rawValue !== 'light' && rawValue !== 'dark') ||
          (key === DRAWER_PINNED_STORAGE_KEY && rawValue !== '0' && rawValue !== '1') ||
          (key === AGENT_ACTIVE_SESSION_KEY && !rawValue.trim())) throw new Error();

      let value = rawValue;
      let rules: ReturnType<typeof normalizeGlobalRules> | undefined;
      if ((key === COMPAT_SYSTEMS_STORAGE_KEY || key === HECAN_STORAGE_KEY) &&
          !parseJsonArray(rawValue)?.every((system) => typeof system === 'string')) throw new Error();
      if (BACKUP_OBJECT_KEYS.has(key)) {
        const parsed = parseBackupObject(key, rawValue);
        if (!validateStructuredSetting(key, parsed)) throw new Error();
        const merger = STRUCTURED_SETTING_MERGERS[key];
        if (merger) {
          const outcome = merger({ key, parsed, storage, summary, restoredImages });
          if (outcome.skip) continue;
          value = outcome.value;
          rules = outcome.rules;
        }
      }
      if (!writeLocalValue(key, value, storage)) throw new Error();
      restoredSettings.add(key);
      summary.settingsRestored++;
      if (rules && restoresCurrentStorage) notifyGlobalRulesChanged(rules);
    } catch (error) {
      warnDev('data-backup', `恢复工作台设置失败（${key}）`, error);
      if (!summary.failedItems.includes(key)) summary.failedItems.push(key);
    }
  }

  if (restoresCurrentStorage && summary.historyAdded > 0) void ensureDivinationHistoryReady(true);
  if (!preflight && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    if (restoresCurrentStorage && restoredSettings.size) {
      if (typeof document !== 'undefined') {
        if (restoredSettings.has(DISPLAY_THEME_MODE_STORAGE_KEY)) initSavedDisplayThemeMode();
        if (restoredSettings.has(WORKSPACE_PREFERENCES_STORAGE_KEY)) applyWorkspaceTheme(readWorkspacePreferences().theme);
      }
      if (restoredSettings.has(EXTERNAL_AI_JUMP_STORAGE_KEY)) {
        window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, {
          detail: loadExternalAiQuickJumpSettings(storage),
        }));
      }
      window.dispatchEvent(new CustomEvent(BACKUP_SETTINGS_RESTORED_EVENT, { detail: restoredSettings }));
    }
    window.dispatchEvent(new Event(CASES_STORE_EVENT));
    window.dispatchEvent(new Event(HISTORY_RECORDS_EVENT));
  }

  return summary;
}

function encodeDataBackup(items: Record<string, string>): LocalDataBackupPayload {
  const history = parseJsonArray(items[DIVINATION_RECORDS_STORAGE_KEY] ?? null) ?? [];
  const historyWithoutOriginal = history.filter((row) => decodeDivinationRecord(row)?.fullResult === undefined).length;
  const floorPlanImagesMissing = backupHouseProfiles(items[PROFILES_STORAGE_KEY]).filter(expectsFloorPlanImage).length;
  return { ...encodeBackupPayload(items), historyWithoutOriginal, floorPlanImagesMissing };
}

interface BackupDownload {
  fileName: string;
  itemCount: number;
  historyWithoutOriginal: number;
  floorPlanImagesMissing: number;
}

function triggerBackupDownload(payload: LocalDataBackupPayload, filePrefix = 'mingyu-backup'): BackupDownload {
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${filePrefix}-${stamp}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  return {
    fileName, itemCount: Object.keys(payload.items).length,
    historyWithoutOriginal: payload.historyWithoutOriginal ?? 0,
    floorPlanImagesMissing: payload.floorPlanImagesMissing ?? 0,
  };
}

/** 导出包含 IndexedDB 全部占卜历史的完整本地备份。 */
export async function buildLocalDataBackupAsync(
  storage?: Storage,
  options?: { localOnly?: boolean },
): Promise<LocalDataBackupPayload> {
  const currentStorage = getHistoryLocalStorage();
  const target = storage ?? currentStorage;
  const canReadIndexedDb = !options?.localOnly && target === currentStorage && isIndexedDbAvailable();
  const items = collectBackupItems(target, canReadIndexedDb);
  const allHistory = await exportAllDivinationRecordsForBackup(target, options);
  if (allHistory.length > 0 || Object.hasOwn(items, DIVINATION_RECORDS_STORAGE_KEY)) {
    items[DIVINATION_RECORDS_STORAGE_KEY] = JSON.stringify(allHistory);
  }
  const payload = encodeDataBackup(items);
  if (options?.localOnly || target !== currentStorage) return payload;
  const profiles = backupHouseProfiles(items[PROFILES_STORAGE_KEY]);
  return profiles.length ? { ...payload, ...await collectFloorPlanImages(profiles) } : payload;
}

/** 触发下载包含 IndexedDB 全量占卜历史的 JSON 备份文件。 */
export async function downloadLocalDataBackupAsync(
  storage?: Storage,
  options?: { localOnly?: boolean },
): Promise<BackupDownload> {
  const payload = await buildLocalDataBackupAsync(storage, options);
  return triggerBackupDownload(payload, options?.localOnly ? 'mingyu-local-only-backup' : 'mingyu-backup');
}

/** 导入本地备份（档案与设置进 localStorage，历史记录完整写入 IndexedDB 并按 ID 去重）。 */
export async function importLocalDataBackupAsync(
  rawText: string,
  storage: Storage | undefined = getHistoryLocalStorage(),
): Promise<LocalDataImportSummary> {
  if (!storage) throw new Error('当前环境不支持本地存储，无法导入备份。');
  const { items: incomingItems, floorPlanImages } = parseAndValidateBackupPayload(rawText);
  const { [DIVINATION_RECORDS_STORAGE_KEY]: rawHistory, ...otherItems } = incomingItems;
  const incomingHistory = readIncomingArray(rawHistory);
  // Invalid or unavailable history must be detected before unrelated local writes.
  const hasHistory = Object.hasOwn(incomingItems, DIVINATION_RECORDS_STORAGE_KEY);
  const summary = emptyImportSummary();
  if (hasHistory && isInvalidHistory(incomingHistory)) {
    summary.failedItems.push(DIVINATION_RECORDS_STORAGE_KEY);
    return summary;
  }
  if ([PERSONAL_CASES_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY].some((key) => Object.hasOwn(otherItems, key))) {
    await ensureCaseLocationResolverLoaded();
  }
  if (incomingHistory?.length) {
    const malformedArrays = BACKUP_ARRAY_KEYS.filter((key) => {
      if (key === DIVINATION_RECORDS_STORAGE_KEY || !Object.hasOwn(otherItems, key)) return false;
      const list = readIncomingArray(otherItems[key]);
      if (!list) return true;
      if (key === SINGLE_READINGS_STORAGE_KEY) return decodeSingleReadings(list).length !== list.length;
      if (key === AGENT_SESSIONS_STORAGE_KEY) return list.some((row) => !sanitizeAgentSessions([row]).length);
      return false;
    });
    if (malformedArrays.length) return { ...summary, failedItems: malformedArrays };
    const checked = restoreLocalItems(otherItems, preflightStorage(storage), true);
    const invalidCases = new Set(checked.invalidCaseRecords?.map(({ key }) => key));
    const malformed = checked.failedItems.filter((key) => invalidCases.has(key) ||
      (key === PERSONAL_CASES_STORAGE_KEY && !checked.personalCasesSkippedCapacity) ||
      BACKUP_SCALAR_KEYS.some((item) => item === key));
    if (malformed.length) return { ...summary, failedItems: malformed, invalidCaseRecords: checked.invalidCaseRecords };
    if (recordHistoryImport(summary, await importDivinationRecords(incomingHistory, storage))) return summary;
  }

  const needsSettingsLock = containsSettings(otherItems) || Object.hasOwn(otherItems, SINGLE_READINGS_STORAGE_KEY);
  const restoreSettings = () => needsSettingsLock
    ? withSettingsWriteLock(async () => {
      const profiles = backupHouseProfiles(otherItems[PROFILES_STORAGE_KEY]);
      if (!profiles.length) return restoreLocalItems(otherItems, storage);
      let rawLocal: string | null;
      try {
        rawLocal = readLocalValueStrict(PROFILES_STORAGE_KEY, storage);
      } catch (error) {
        warnDev('data-backup', '读取现有风水方案失败，已跳过户型图预写入', error);
        return restoreLocalItems(otherItems, storage);
      }
      const local = new Map(backupHouseProfiles(rawLocal).map((profile) => [profile.id, profile]));
      if (rawLocal !== null && !local.size) return restoreLocalItems(otherItems, storage);
      const { restored, written } = await stageFloorPlanImages(profiles, local, floorPlanImages);
      try {
        return restoreLocalItems(otherItems, storage, false, restored);
      } finally {
        if (written.size) {
          try {
            const rawLive = readLocalValueStrict(PROFILES_STORAGE_KEY, storage);
            const liveProfiles = backupHouseProfiles(rawLive);
            if (rawLive !== null && !liveProfiles.length) throw new Error('无法解析当前风水方案。');
            const live = new Set(liveProfiles.map(floorPlanImageId));
            const obsolete = new Set([...written, ...[...local.values()].map(floorPlanImageId)]);
            const cleanup = await Promise.allSettled(
              [...obsolete].filter((id) => id && !live.has(id)).map((id) => deleteFloorPlanImageBlob(id)),
            );
            for (const result of cleanup) {
              if (result.status === 'rejected') warnDev('data-backup', '清理导入后未引用的户型图失败', result.reason);
            }
          } catch (error) {
            warnDev('data-backup', '无法确认户型图的当前引用，已跳过清理', error);
          }
        }
      }
    })
    : restoreLocalItems(otherItems, storage);
  const restore = () => Object.hasOwn(otherItems, PERSONAL_CASES_STORAGE_KEY) || Object.hasOwn(otherItems, COMPATIBILITY_RECORDS_STORAGE_KEY)
    ? withCaseRecordsWriteLock(restoreSettings) : restoreSettings();
  const restored = Object.hasOwn(otherItems, AGENT_SESSIONS_STORAGE_KEY)
    ? await withAgentSessionWriteLock(restore)
    : await restore();
  return {
    ...restored,
    historyAdded: summary.historyAdded,
    historyConflicts: summary.historyConflicts,
    historySkippedCapacity: summary.historySkippedCapacity,
    failedItems: [...summary.failedItems, ...restored.failedItems],
  };
}
