import { requireJsonArray } from '../browser-storage';
import { asRecord } from '../../lib/record-coerce';
import { decodeHouseProfilesStore, deleteFloorPlanImageBlob, floorPlanImageId, PROFILES_STORAGE_KEY } from '../../app/components/fengshui/fengshui-store';
import { decodeSingleReadings, MAX_STORED_SINGLE_READINGS, SINGLE_READINGS_STORAGE_KEY } from '../../app/components/single-reading-storage';
import { COMPAT_SYSTEMS_STORAGE_KEY, HECAN_STORAGE_KEY } from './system-preference-keys';
import { ROUTER_METHOD_COUNTS_KEY, ROUTER_SETTINGS_STORAGE_KEY } from '../../router-model/local-preferences';
import { DAILY_HEXAGRAM_STORAGE_KEY, FORTUNE_REPORT_STORAGE_KEY, mergeFortuneReports, sanitizeFortuneReports } from '../../app/components/fortune/fortune-storage';
import { applyWorkspaceTheme, BACKUP_SETTINGS_RESTORED_EVENT, DISPLAY_THEME_MODE_STORAGE_KEY, initSavedDisplayThemeMode, readWorkspacePreferences, WORKSPACE_PREFERENCES_STORAGE_KEY } from '../../app/workspace-catalog';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY, isSafeExternalAppUrl,
  isSafeExternalClientUrl, isSafeExternalWebUrl, loadExternalAiQuickJumpSettings,
} from '../external-ai-share';
import { isDivinationFormMethod, isPersonalChartMethod } from './chart-tabs';
import { AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY, mergeAgentSessions, sanitizeAgentSessions, withAgentSessionWriteLock } from '../web-agent-storage';
import {
  DEFAULT_GLOBAL_RULES, GLOBAL_RULES_STORAGE_KEY, normalizeGlobalRules, notifyGlobalRulesChanged, withSettingsWriteLock,
} from '../web-settings';
import {
  CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, ensureDivinationHistoryReady, exportAllDivinationRecordsForBackup,
  importDivinationRecords, mergeStoredPersonalCaseRows, persistCompatibilityRecords, rankStoredPersonalCaseRows, withCaseRecordsWriteLock, writePersonalCaseChanges,
} from './cases-store';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS, MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY,
  decodeCompatibilityRecord, decodeDivinationRecord, decodePersonalCase, encodeBackupPayload, hasInvalidCaseTimeZone,
  mergeArrayById, planArchiveMerge, parseAndValidateBackupPayload, parseJsonArray,
  type CompatibilityRecord, type LocalDataBackupPayload, type PersonalCase,
} from './history-codec';
import { commitLocalDivinationImport, HISTORY_DB_BACKUP_UNAVAILABLE } from './history-backup-ops';
import { getHistoryLocalStorage, isIndexedDbAvailable, readLocalHistoryDeletions, readLocalValueStrict, writeLocalValue, type HistoryImportSummary } from './history-tx';

import { warnDev } from '../../lib/dev-log';
import { validatePersonalBirthDate } from './case-birth';
import { collectFloorPlanImages, expectsFloorPlanImage, stageFloorPlanImages } from './floor-plan-backup';

export { BACKUP_FORMAT_TAG, BACKUP_SCHEMA_VERSION, type LocalDataBackupPayload } from './history-codec';
export { HISTORY_DB_BACKUP_UNAVAILABLE };

export { BACKUP_SETTINGS_RESTORED_EVENT } from '../../app/workspace-catalog';

/** 需要纳入导出/导入白名单的本地数据键（AI 密钥与站点访问令牌仅保存在当前浏览器）。 */
export const BACKUP_ARRAY_KEYS = [
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  AGENT_SESSIONS_STORAGE_KEY,
  SINGLE_READINGS_STORAGE_KEY,
] as const;

export const BACKUP_SCALAR_KEYS = [
  ACTIVE_CASE_ID_STORAGE_KEY,
  AGENT_ACTIVE_SESSION_KEY,
  FORTUNE_REPORT_STORAGE_KEY,
  DISPLAY_THEME_MODE_STORAGE_KEY,
  GLOBAL_RULES_STORAGE_KEY,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
  'mingyu.v2.drawerPinned',
  EXTERNAL_AI_JUMP_STORAGE_KEY,
  PROFILES_STORAGE_KEY,
  COMPAT_SYSTEMS_STORAGE_KEY,
  HECAN_STORAGE_KEY,
  ROUTER_SETTINGS_STORAGE_KEY,
  ROUTER_METHOD_COUNTS_KEY,
  DAILY_HEXAGRAM_STORAGE_KEY,
] as const;

const backupArrayKeys = new Set<string>(BACKUP_ARRAY_KEYS);
const readIncomingArray = (raw: unknown) => typeof raw === 'string' ? parseJsonArray(raw) : null;

const BACKUP_OBJECT_KEYS = new Set<string>([
  FORTUNE_REPORT_STORAGE_KEY, GLOBAL_RULES_STORAGE_KEY, WORKSPACE_PREFERENCES_STORAGE_KEY, EXTERNAL_AI_JUMP_STORAGE_KEY,
  PROFILES_STORAGE_KEY, ROUTER_SETTINGS_STORAGE_KEY, ROUTER_METHOD_COUNTS_KEY, DAILY_HEXAGRAM_STORAGE_KEY,
]);

function containsSettings(items: Record<string, unknown>): boolean {
  return BACKUP_SCALAR_KEYS.some((key) => Object.hasOwn(items, key));
}

export interface LocalDataImportSummary {
  personalCasesAdded: number;
  personalCasesSkippedCapacity: number;
  compatibilityAdded: number;
  historyAdded: number;
  historyConflicts: number;
  historySkippedCapacity: number;
  chatSessionsAdded: number;
  singleReadingsSkippedCapacity: number;
  floorPlanImagesMissing: number;
  settingsRestored: number;
  failedItems: string[];
  invalidCaseRecords?: Array<{ key: string; index: number; id?: string; message: string }>;
}

function validateStructuredSetting(key: string, value: Record<string, unknown>): boolean {
  switch (key) {
    case PROFILES_STORAGE_KEY: {
      const decoded = decodeHouseProfilesStore(value);
      return Boolean(decoded && !decoded.readFailed);
    }
    case DAILY_HEXAGRAM_STORAGE_KEY:
      return typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
        typeof value.name === 'string' && Boolean(value.name.trim()) &&
        typeof value.promptText === 'string' && typeof value.drawnAt === 'number' && Number.isFinite(value.drawnAt);
    case ROUTER_METHOD_COUNTS_KEY:
      return asRecord(value.counts) !== undefined && typeof value.updatedAt === 'string' &&
        Object.values(value.counts as Record<string, unknown>).every((count) => Number.isInteger(count) && Number(count) >= 0 && Number(count) <= 50);
    case ROUTER_SETTINGS_STORAGE_KEY:
      return ['preferredChart', 'preferredDivination'].every((field) => value[field] === undefined || value[field] === null || typeof value[field] === 'string') &&
        (value.disabledMethods === undefined || (Array.isArray(value.disabledMethods) && value.disabledMethods.every((method) => typeof method === 'string'))) &&
        (value.traditionPref === undefined || ['any', 'eastern', 'western_cards', 'folk_signs'].includes(String(value.traditionPref))) &&
        (value.preferenceWeight === undefined || ['off', 'mild', 'strong'].includes(String(value.preferenceWeight))) &&
        (value.learnFromHistory === undefined || typeof value.learnFromHistory === 'boolean');
    case GLOBAL_RULES_STORAGE_KEY:
      return (Object.keys(DEFAULT_GLOBAL_RULES) as Array<keyof typeof DEFAULT_GLOBAL_RULES>).every((group) => {
        const defaults = DEFAULT_GLOBAL_RULES[group];
        const settings = asRecord(value[group]);
        return value[group] === undefined || Boolean(settings && Object.entries(defaults).every(([name, fallback]) =>
          settings[name] === undefined || typeof settings[name] === typeof fallback));
      });
    case WORKSPACE_PREFERENCES_STORAGE_KEY:
      return (value.theme === undefined || (typeof value.theme === 'string' && /^[a-z0-9-]+$/.test(value.theme))) &&
        (value.defaultChartFeature === undefined || (typeof value.defaultChartFeature === 'string' && isPersonalChartMethod(value.defaultChartFeature))) &&
        (value.defaultDivinationFeature === undefined || (typeof value.defaultDivinationFeature === 'string' && isDivinationFormMethod(value.defaultDivinationFeature)));
    case EXTERNAL_AI_JUMP_STORAGE_KEY:
      return typeof value.enabled === 'boolean' && Array.isArray(value.clients) && value.clients.every((entry) => {
        const client = asRecord(entry);
        if (!client || typeof client.id !== 'string' || !client.id.trim() ||
            typeof client.label !== 'string' || !client.label.trim() || typeof client.enabled !== 'boolean' ||
            (client.builtIn !== undefined && typeof client.builtIn !== 'boolean')) return false;
        const { appUrl, webUrl, url } = client;
        return Boolean(appUrl || webUrl || url) &&
          (appUrl === undefined || appUrl === '' || (typeof appUrl === 'string' && isSafeExternalAppUrl(appUrl))) &&
          (webUrl === undefined || webUrl === '' || (typeof webUrl === 'string' && isSafeExternalWebUrl(webUrl))) &&
          (url === undefined || (typeof url === 'string' && isSafeExternalClientUrl(url)));
      });
    default:
      return true;
  }
}

function parseBackupArray(key: string, raw: string | null): unknown[] {
  return requireJsonArray(raw, key === DIVINATION_RECORDS_STORAGE_KEY
    ? '读取本地备份记录失败，请检查浏览器存储状态后重试。'
    : `本地备份数据损坏（${key}），应为 JSON 数组。`);
}

function parseBackupObject(key: string, raw: string): Record<string, unknown> {
  let data: Record<string, unknown> | undefined;
  try {
    data = asRecord(JSON.parse(raw));
  } catch (cause) {
    throw new Error(`本地备份数据损坏（${key}），JSON 格式无效。`, { cause });
  }
  if (!data) throw new Error(`本地备份数据损坏（${key}），应为 JSON 对象。`);
  return data;
}

function readBackupObject(key: string, storage: Storage): Record<string, unknown> | null {
  const raw = readLocalValueStrict(key, storage);
  return raw === null ? null : parseBackupObject(key, raw);
}

function collectBackupItems(storage?: Storage, allowPolicyDeniedLocalStorageFallback = false) {
  const items: Record<string, string> = {};
  const options = { allowPolicyDeniedLocalStorageFallback };
  for (const key of [...BACKUP_ARRAY_KEYS, ...BACKUP_SCALAR_KEYS]) {
    const raw = readLocalValueStrict(key, storage, options);
    if (key === PERSONAL_CASES_STORAGE_KEY) {
      const rows = parseBackupArray(key, raw);
      // Keep recency in the case rows so older importers can read it.
      const cases = mergeStoredPersonalCaseRows(rows, storage, options);
      if (cases.length !== rows.length || cases.some((row, index) => row !== rows[index])) {
        items[key] = JSON.stringify(cases);
        continue;
      }
    } else if (raw !== null) {
      if (backupArrayKeys.has(key)) parseBackupArray(key, raw);
      else if (BACKUP_OBJECT_KEYS.has(key)) parseBackupObject(key, raw);
    }
    if (raw !== null) items[key] = raw;
  }
  return items;
}

/** 导出当前浏览器内的个人档案、合盘、占卜历史、对话记录与偏好设置（不含 AI 密钥）。 */
export function buildLocalDataBackup(storage?: Storage): LocalDataBackupPayload {
  const items = collectBackupItems(storage);
  const history = items[DIVINATION_RECORDS_STORAGE_KEY];
  if (history !== undefined) {
    const deleted = readLocalHistoryDeletions(storage);
    if (deleted.size) items[DIVINATION_RECORDS_STORAGE_KEY] = JSON.stringify(
      parseBackupArray(DIVINATION_RECORDS_STORAGE_KEY, history)
        .filter((row) => {
          const id = asRecord(row)?.id;
          return typeof id !== 'string' || !deleted.has(id);
        }),
    );
  }
  return encodeDataBackup(items);
}

/** 将备份 JSON 文本导入当前浏览器（档案/历史按 ID 合并去重，不覆盖已有不冲突数据）。 */
export function importLocalDataBackup(
  rawText: string,
  storage: Storage | undefined = getHistoryLocalStorage(),
): LocalDataImportSummary {
  if (!storage) throw new Error('当前环境不支持本地存储，无法导入备份。');
  const { items } = parseAndValidateBackupPayload(rawText);
  return containsSettings(items)
    ? withSettingsWriteLock(() => restoreLocalItems(items, storage), true)
    : restoreLocalItems(items, storage);
}

function emptyImportSummary(): LocalDataImportSummary {
  return {
    personalCasesAdded: 0,
    personalCasesSkippedCapacity: 0,
    compatibilityAdded: 0,
    historyAdded: 0,
    historyConflicts: 0,
    historySkippedCapacity: 0,
    chatSessionsAdded: 0,
    singleReadingsSkippedCapacity: 0,
    floorPlanImagesMissing: 0,
    settingsRestored: 0,
    failedItems: [],
  };
}

function recordHistoryImport(summary: LocalDataImportSummary, result: HistoryImportSummary): boolean {
  summary.historyAdded = result.added;
  summary.historyConflicts = result.conflicts;
  summary.historySkippedCapacity = result.skippedCapacity ?? 0;
  if (result.failed || result.conflicts) summary.failedItems.push(DIVINATION_RECORDS_STORAGE_KEY);
  return result.failed && !result.skippedCapacity && !result.added;
}

type ArchiveKey = typeof PERSONAL_CASES_STORAGE_KEY | typeof COMPATIBILITY_RECORDS_STORAGE_KEY;
type ArchiveSpec<Row> = {
  key: ArchiveKey;
  decode: (raw: unknown, strict?: boolean) => Row | null;
  people: (record: Row) => ReadonlyArray<readonly [PersonalCase, label: string]>;
  rawPeople: (raw: unknown) => unknown[];
};

const personalArchive: ArchiveSpec<PersonalCase> = {
  key: PERSONAL_CASES_STORAGE_KEY,
  decode: decodePersonalCase,
  people: (person) => [[person, '出生日期']],
  rawPeople: (row) => [row],
};

const compatibilityArchive: ArchiveSpec<CompatibilityRecord> = {
  key: COMPATIBILITY_RECORDS_STORAGE_KEY,
  decode: decodeCompatibilityRecord,
  people: ({ person1, person2 }) => [[person1, '甲方出生日期'], [person2, '乙方出生日期']],
  rawPeople: (row) => {
    const record = asRecord(row);
    return record ? [record.person1, record.person2] : [row];
  },
};

function decodeArchiveRows<Row>(spec: ArchiveSpec<Row>, rows: readonly unknown[], summary: LocalDataImportSummary): Row[] {
  return rows.flatMap((row, index) => {
    const record = spec.decode(row, true);
    const invalidZone = spec.rawPeople(row).some(hasInvalidCaseTimeZone);
    let message = '档案字段不完整或格式有误。';
    if (invalidZone) message = '出生资料或反推出生区间含无效的 IANA 时区。';
    else if (record) {
      const invalidDate = spec.people(record).map(([person, label]) => validatePersonalBirthDate(person, label, 2199))
        .find((result) => !result.ok);
      if (!invalidDate) return [record];
      message = invalidDate.message;
    }
    const id = asRecord(row)?.id;
    (summary.invalidCaseRecords ??= []).push({ key: spec.key, index, message, ...(typeof id === 'string' && { id }) });
    return [];
  });
}

const isInvalidHistory = (list: readonly unknown[] | null) => !list || list.some((row) => !decodeDivinationRecord(row));

function restoreLocalItems(
  incomingItems: Record<string, unknown>, storage: Storage, preflight = false,
  restoredImages?: ReadonlyMap<string, string | null>,
): LocalDataImportSummary {
  const restoresCurrentStorage = storage === getHistoryLocalStorage();
  const restoredSettings = new Set<string>();
  const summary = emptyImportSummary();

  for (const key of BACKUP_ARRAY_KEYS) {
    if (!Object.hasOwn(incomingItems, key)) continue;
    const incomingList = readIncomingArray(incomingItems[key]);
    if (!incomingList) {
      summary.failedItems.push(key);
      if (key === DIVINATION_RECORDS_STORAGE_KEY) return summary;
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
      if (key === DIVINATION_RECORDS_STORAGE_KEY) {
        if (isInvalidHistory(incomingList)) {
          summary.failedItems.push(key);
          return summary;
        }
        if (recordHistoryImport(summary, commitLocalDivinationImport(incomingList, storage))) return summary;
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
        const existing = rankStoredPersonalCaseRows(existingList, storage, {}).map(({ row }) => row);
        const { merged, invalidRows, skippedCapacity } = planArchiveMerge(existing, incoming, MAX_PERSONAL_CASES);
        const added = merged.slice(existing.length).flatMap((row) => decodePersonalCase(row) ?? []);
        summary.personalCasesSkippedCapacity = skippedCapacity;
        const saved = !added.length || writePersonalCaseChanges([...existing, ...added], added, [], storage,
          undefined, undefined, new Map([[PERSONAL_CASES_STORAGE_KEY, existingRaw]]), true);
        if (invalidRows || skippedCapacity || incoming.length < incomingList.length || !saved) summary.failedItems.push(key);
        if (saved) summary.personalCasesAdded = added.length;
      }
    } catch (error) {
      warnDev('data-backup', `恢复本地备份记录失败（${key}）`, error);
      summary.failedItems.push(key);
      if (key === DIVINATION_RECORDS_STORAGE_KEY) return summary;
    }
  }

  for (const key of BACKUP_SCALAR_KEYS) {
    if (!Object.hasOwn(incomingItems, key)) continue;
    try {
      const rawValue = incomingItems[key];
      if (typeof rawValue !== 'string') throw new Error();
      if (key === ACTIVE_CASE_ID_STORAGE_KEY && rawValue !== 'temporary' &&
        !mergeStoredPersonalCaseRows(
          parseBackupArray(PERSONAL_CASES_STORAGE_KEY, readLocalValueStrict(PERSONAL_CASES_STORAGE_KEY, storage)), storage, {},
        ).some((row) => decodePersonalCase(row)?.id === rawValue)) {
        throw new Error();
      }
      if ((key === DISPLAY_THEME_MODE_STORAGE_KEY && rawValue !== 'light' && rawValue !== 'dark') ||
          (key === 'mingyu.v2.drawerPinned' && rawValue !== '0' && rawValue !== '1') ||
          (key === AGENT_ACTIVE_SESSION_KEY && !rawValue.trim())) throw new Error();

      let value = rawValue;
      let rules: ReturnType<typeof normalizeGlobalRules> | undefined;
      if ((key === COMPAT_SYSTEMS_STORAGE_KEY || key === HECAN_STORAGE_KEY) &&
          !parseJsonArray(rawValue)?.every((system) => typeof system === 'string')) throw new Error();
      if (BACKUP_OBJECT_KEYS.has(key)) {
        const parsed = parseBackupObject(key, rawValue);
        if (!validateStructuredSetting(key, parsed)) throw new Error();
        if (key === GLOBAL_RULES_STORAGE_KEY) {
          rules = normalizeGlobalRules(parsed);
          value = JSON.stringify(rules);
        } else if (key === FORTUNE_REPORT_STORAGE_KEY) {
          const reports = sanitizeFortuneReports(parsed);
          if (Object.keys(reports).length < Object.keys(parsed).length) {
            summary.failedItems.push(key);
          }
          const current = readBackupObject(key, storage);
          const local = current ? sanitizeFortuneReports(current) : {};
          const merged = mergeFortuneReports(local, reports);
          if (!merged.changed) continue;
          value = JSON.stringify(merged.reports);
        } else if (key === PROFILES_STORAGE_KEY) {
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
          value = JSON.stringify({ ...incoming, activeId: local?.activeId ?? incoming.activeId, profiles: [...byId.values()] });
        } else if (key === DAILY_HEXAGRAM_STORAGE_KEY) {
          const local = readBackupObject(key, storage);
          if (local && validateStructuredSetting(key, local) && String(local.date) >= String(parsed.date)) continue;
        } else if (key === ROUTER_METHOD_COUNTS_KEY) {
          const current = readBackupObject(key, storage) ?? { counts: {}, updatedAt: '' };
          if (!validateStructuredSetting(key, current)) throw new Error();
          const counts = { ...current.counts as Record<string, number> };
          for (const [method, count] of Object.entries(parsed.counts as Record<string, number>)) {
            Object.defineProperty(counts, method, { value: Math.max(Object.hasOwn(counts, method) ? counts[method]! : 0, count), enumerable: true, configurable: true });
          }
          value = JSON.stringify({ counts, updatedAt: [current.updatedAt, parsed.updatedAt].sort().at(-1) });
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

function preflightStorage(storage: Storage): Storage {
  const overrides = new Map<string, string | null>();
  const keys = () => {
    const live = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key) => key !== null);
    return [...new Set([...live, ...overrides.keys()])].filter((key) => overrides.get(key) !== null);
  };
  return {
    get length() { return keys().length; },
    key: (index) => keys()[index] ?? null,
    getItem: (key) => overrides.has(key) ? overrides.get(key)! : storage.getItem(key),
    setItem: (key, value) => { overrides.set(key, value); },
    removeItem: (key) => { overrides.set(key, null); },
    clear: () => { for (const key of keys()) overrides.set(key, null); },
  };
}

function backupHouseProfiles(raw: unknown) {
  if (typeof raw !== 'string') return [];
  try {
    const decoded = decodeHouseProfilesStore(parseBackupObject(PROFILES_STORAGE_KEY, raw));
    return decoded && !decoded.readFailed ? decoded.profiles : [];
  } catch (error) {
    warnDev('data-backup', '备份中的风水方案无法解析', error);
    return [];
  }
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

  const restoreSettings = () => containsSettings(otherItems)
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
