import { FORTUNE_REPORT_STORAGE_KEY, mergeFortuneReports, sanitizeFortuneReports } from '../app/components/fortune/fortune-storage';
import { applyWorkspaceTheme, BACKUP_SETTINGS_RESTORED_EVENT, initSavedDisplayThemeMode, readWorkspacePreferences } from '../app/workspace-catalog';
import {
  EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY, isSafeExternalAppUrl,
  isSafeExternalClientUrl, isSafeExternalWebUrl, loadExternalAiQuickJumpSettings,
} from '../external-ai-share';
import { isDivinationFormMethod, isPersonalChartMethod } from './chart-tabs';
import { AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY, mergeAgentSessions, withAgentSessionWriteLock } from '../web-agent-storage';
import {
  DEFAULT_GLOBAL_RULES, GLOBAL_RULES_STORAGE_KEY, normalizeGlobalRules, notifyGlobalRulesChanged, withSettingsWriteLock,
} from '../web-settings';
import {
  CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, caseRowId, ensureDivinationHistoryReady, exportAllDivinationRecordsForBackup,
  importDivinationRecords, mergeStoredPersonalCaseRows, persistCompatibilityRecords, rankStoredPersonalCaseRows, writePersonalCaseChanges,
} from './cases-store';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS, MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY,
  decodeCompatibilityRecord, decodePersonalCase, encodeBackupPayload, hasInvalidCaseTimeZone,
  mergeArrayById, mergeUniqueArrayById, parseAndValidateBackupPayload, parseJsonArray, rankPersonalCaseRows, type LocalDataBackupPayload,
} from './history-codec';
import { commitLocalDivinationImport, HISTORY_DB_BACKUP_UNAVAILABLE } from './history-backup-ops';
import { getHistoryLocalStorage, isIndexedDbAvailable, readLocalValueStrict, writeLocalValue } from './history-tx';

import { validatePersonalBirthDate } from './case-birth';

export { BACKUP_FORMAT_TAG, BACKUP_SCHEMA_VERSION, type LocalDataBackupPayload } from './history-codec';
export { HISTORY_DB_BACKUP_UNAVAILABLE };

export { BACKUP_SETTINGS_RESTORED_EVENT } from '../app/workspace-catalog';

/** 需要纳入导出/导入白名单的本地数据键（明确排除 AI 密钥等敏感凭据）。 */
export const BACKUP_ARRAY_KEYS = [
  PERSONAL_CASES_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  AGENT_SESSIONS_STORAGE_KEY,
] as const;

export const BACKUP_SCALAR_KEYS = [
  ACTIVE_CASE_ID_STORAGE_KEY,
  AGENT_ACTIVE_SESSION_KEY,
  FORTUNE_REPORT_STORAGE_KEY,
  'mingyu-theme-mode',
  GLOBAL_RULES_STORAGE_KEY,
  'mingyu_workspace_preferences_v5',
  'mingyu.v2.drawerPinned',
  EXTERNAL_AI_JUMP_STORAGE_KEY,
] as const;

const BACKUP_OBJECT_KEYS = new Set<string>([
  FORTUNE_REPORT_STORAGE_KEY, GLOBAL_RULES_STORAGE_KEY, 'mingyu_workspace_preferences_v5', EXTERNAL_AI_JUMP_STORAGE_KEY,
]);

function containsSettings(items: Record<string, unknown>): boolean {
  return BACKUP_SCALAR_KEYS.some((key) => Object.hasOwn(items, key));
}

export interface LocalDataImportSummary {
  personalCasesAdded: number;
  compatibilityAdded: number;
  historyAdded: number;
  historyConflicts: number;
  historySkippedCapacity: number;
  chatSessionsAdded: number;
  settingsRestored: number;
  failedItems: string[];
  invalidCaseRecords?: Array<{ key: string; index: number; id?: string; message: string }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function validateStructuredSetting(key: string, value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  switch (key) {
    case GLOBAL_RULES_STORAGE_KEY:
      return Object.entries(DEFAULT_GLOBAL_RULES).every(([group, defaults]) => {
        const settings = value[group];
        return settings === undefined || (isRecord(settings) &&
          Object.entries(defaults).every(([name, fallback]) =>
            settings[name] === undefined || typeof settings[name] === typeof fallback));
      });
    case 'mingyu_workspace_preferences_v5':
      return (value.theme === undefined || (typeof value.theme === 'string' && /^[a-z0-9-]+$/.test(value.theme))) &&
        (value.defaultChartFeature === undefined || (typeof value.defaultChartFeature === 'string' && isPersonalChartMethod(value.defaultChartFeature))) &&
        (value.defaultDivinationFeature === undefined || (typeof value.defaultDivinationFeature === 'string' && isDivinationFormMethod(value.defaultDivinationFeature)));
    case EXTERNAL_AI_JUMP_STORAGE_KEY:
      return typeof value.enabled === 'boolean' && Array.isArray(value.clients) && value.clients.every((client) =>
        isRecord(client) && typeof client.id === 'string' && Boolean(client.id.trim()) &&
        typeof client.label === 'string' && Boolean(client.label.trim()) && typeof client.enabled === 'boolean' &&
        (client.builtIn === undefined || typeof client.builtIn === 'boolean') &&
        (client.appUrl === undefined || (typeof client.appUrl === 'string' && (!client.appUrl || isSafeExternalAppUrl(client.appUrl)))) &&
        (client.webUrl === undefined || (typeof client.webUrl === 'string' && (!client.webUrl || isSafeExternalWebUrl(client.webUrl)))) &&
        (client.url === undefined || (typeof client.url === 'string' && isSafeExternalClientUrl(client.url))) &&
        Boolean(client.url || client.appUrl || client.webUrl));
    default:
      return true;
  }
}

function parseBackupArray(key: string, raw: string | null): unknown[] {
  const rows = parseJsonArray(raw);
  if (rows === null) {
    if (key === DIVINATION_RECORDS_STORAGE_KEY) {
      throw new Error('读取本地备份记录失败，请检查浏览器存储状态后重试。');
    }
    throw new Error(`本地备份数据损坏（${key}），应为 JSON 数组。`);
  }
  return rows;
}

function parseBackupObject(key: string, raw: string): Record<string, unknown> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (cause) {
    throw new Error(`本地备份数据损坏（${key}），JSON 格式无效。`, { cause });
  }
  if (!isRecord(data)) throw new Error(`本地备份数据损坏（${key}），应为 JSON 对象。`);
  return data;
}

function collectBackupItems(storage?: Storage, allowPolicyDeniedLocalStorageFallback = false) {
  const items: Record<string, string> = {};
  const options = { allowPolicyDeniedLocalStorageFallback };
  for (const key of BACKUP_ARRAY_KEYS) {
    const raw = readLocalValueStrict(key, storage, options);
    if (key === PERSONAL_CASES_STORAGE_KEY) {
      const rows = parseBackupArray(key, raw);
      // Keep the recency in the case rows so older backups and importers use the same format.
      const cases = mergeStoredPersonalCaseRows(rows, storage, options);
      if (cases.length !== rows.length || cases.some((row, index) => row !== rows[index])) {
        items[key] = JSON.stringify(cases);
      } else if (raw !== null) {
        items[key] = raw;
      }
    } else if (raw !== null) {
      parseBackupArray(key, raw);
      items[key] = raw;
    }
  }
  for (const key of BACKUP_SCALAR_KEYS) {
    const raw = readLocalValueStrict(key, storage, options);
    if (raw === null) continue;
    if (BACKUP_OBJECT_KEYS.has(key)) parseBackupObject(key, raw);
    items[key] = raw;
  }
  return items;
}

/** 导出当前浏览器内的个人档案、合盘、占卜历史、对话记录与偏好设置（不含 AI 密钥）。 */
export function buildLocalDataBackup(storage?: Storage): LocalDataBackupPayload {
  return encodeBackupPayload(collectBackupItems(storage));
}

/** 将备份 JSON 文本导入当前浏览器（档案/历史按 ID 合并去重，不覆盖已有不冲突数据）。 */
export function importLocalDataBackup(
  rawText: string,
  storage: Storage | undefined = getHistoryLocalStorage(),
): LocalDataImportSummary {
  if (!storage) {
    throw new Error('当前环境不支持本地存储，无法导入备份。');
  }
  const { items } = parseAndValidateBackupPayload(rawText);
  return containsSettings(items)
    ? withSettingsWriteLock(() => restoreLocalItems(items, storage), true)
    : restoreLocalItems(items, storage);
}

function restoreLocalItems(incomingItems: Record<string, unknown>, storage: Storage): LocalDataImportSummary {
  const restoresCurrentStorage = storage === getHistoryLocalStorage();
  const restoredSettings = new Set<string>();
  const summary: LocalDataImportSummary = {
    personalCasesAdded: 0,
    compatibilityAdded: 0,
    historyAdded: 0,
    historyConflicts: 0,
    historySkippedCapacity: 0,
    chatSessionsAdded: 0,
    settingsRestored: 0,
    failedItems: [],
  };

  for (const key of BACKUP_ARRAY_KEYS) {
    if (!Object.hasOwn(incomingItems, key)) continue;
    const rawValue = incomingItems[key];
    const incomingList = typeof rawValue === 'string' ? parseJsonArray(rawValue) : null;
    if (!incomingList) {
      summary.failedItems.push(key);
      continue;
    }
    if (!incomingList.length) continue;
    try {
      const existingRaw = readLocalValueStrict(key, storage);
      const existingList = parseBackupArray(key, existingRaw);
      if (key === AGENT_SESSIONS_STORAGE_KEY) {
        const result = mergeAgentSessions(incomingList, storage);
        summary.chatSessionsAdded = result.added;
        if (result.failed) summary.failedItems.push(key);
        continue;
      }
      if (key === DIVINATION_RECORDS_STORAGE_KEY) {
        const result = commitLocalDivinationImport(incomingList, storage);
        summary.historyAdded = result.added;
        summary.historyConflicts = result.conflicts;
        summary.historySkippedCapacity = result.skippedCapacity ?? 0;
        if (result.failed || result.conflicts) summary.failedItems.push(key);
        continue;
      }
      const isCompatibility = key === COMPATIBILITY_RECORDS_STORAGE_KEY;
      const decode = isCompatibility ? decodeCompatibilityRecord : decodePersonalCase;
      const incoming = incomingList.flatMap((row, index) => {
        const record = decode(row, true);
        let message = '档案字段不完整或格式有误。';
        const people = isCompatibility && isRecord(row) ? [row.person1, row.person2] : [row];
        if (people.some(hasInvalidCaseTimeZone)) {
          message = '出生资料或反推出生区间含无效的 IANA 时区。';
        } else if (record) {
          const people = 'person1' in record
            ? [[record.person1, '甲方出生日期'], [record.person2, '乙方出生日期']] as const
            : [[record, '出生日期']] as const;
          const invalidDate = people.map(([person, label]) => validatePersonalBirthDate(person, label, 2199))
            .find((date) => !date.ok);
          if (!invalidDate) return [record];
          message = invalidDate.message;
        }
        (summary.invalidCaseRecords ??= []).push({
          key, index, message,
          ...(isRecord(row) && typeof row.id === 'string' ? { id: row.id } : {}),
        });
        return [];
      });
      if (isCompatibility) {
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
        const existing = rankStoredPersonalCaseRows(existingList, storage, {}).map(({ row }) => row);
        const { merged, invalid } = mergeUniqueArrayById(existing, incoming);
        const overflow = merged.length > MAX_PERSONAL_CASES;
        const ranked = overflow ? rankPersonalCaseRows(merged) : [];
        const ordered = overflow ? ranked.map(({ row }) => row) : merged;
        const retained = ordered.slice(0, MAX_PERSONAL_CASES);
        const localRows = new Set(existing);
        const added = retained.flatMap((row) => localRows.has(row) ? [] : decodePersonalCase(row) ?? []);
        const evicted = ranked.slice(MAX_PERSONAL_CASES).filter(({ row }) => localRows.has(row));
        const expectedEvictions = evicted.flatMap(({ row }) => decodePersonalCase(row) ?? []);
        const saved = (!added.length && existing.length <= MAX_PERSONAL_CASES) ||
          writePersonalCaseChanges(retained, added, evicted.map(({ row }) => caseRowId(row)).filter(Boolean), storage, expectedEvictions);
        if (invalid || overflow || incoming.length < incomingList.length || !saved) summary.failedItems.push(key);
        if (saved) summary.personalCasesAdded = added.length;
      }
    } catch {
      summary.failedItems.push(key);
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
      if ((key === 'mingyu-theme-mode' && rawValue !== 'light' && rawValue !== 'dark') ||
          (key === 'mingyu.v2.drawerPinned' && rawValue !== '0' && rawValue !== '1') ||
          (key === AGENT_ACTIVE_SESSION_KEY && !rawValue.trim())) throw new Error();

      let value = rawValue;
      let rules: ReturnType<typeof normalizeGlobalRules> | undefined;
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
          const rawLocal = readLocalValueStrict(key, storage);
          const local = rawLocal === null ? {} : sanitizeFortuneReports(parseBackupObject(key, rawLocal));
          const merged = mergeFortuneReports(local, reports);
          if (!merged.changed) continue;
          value = JSON.stringify(merged.reports);
        }
      }
      if (!writeLocalValue(key, value, storage)) throw new Error();
      restoredSettings.add(key);
      summary.settingsRestored++;
      if (rules && restoresCurrentStorage) notifyGlobalRulesChanged(rules);
    } catch {
      if (!summary.failedItems.includes(key)) summary.failedItems.push(key);
    }
  }

  if (restoresCurrentStorage && summary.historyAdded > 0) void ensureDivinationHistoryReady(true);
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    if (restoresCurrentStorage) {
      if (typeof document !== 'undefined') {
        if (restoredSettings.has('mingyu-theme-mode')) initSavedDisplayThemeMode();
        if (restoredSettings.has('mingyu_workspace_preferences_v5')) applyWorkspaceTheme(readWorkspacePreferences().theme);
      }
      if (restoredSettings.has(EXTERNAL_AI_JUMP_STORAGE_KEY)) {
        window.dispatchEvent(new CustomEvent(EXTERNAL_AI_JUMP_CHANGED_EVENT, {
          detail: loadExternalAiQuickJumpSettings(storage),
        }));
      }
      if (restoredSettings.size) {
        window.dispatchEvent(new CustomEvent(BACKUP_SETTINGS_RESTORED_EVENT, { detail: restoredSettings }));
      }
    }
    window.dispatchEvent(new Event(CASES_STORE_EVENT));
    window.dispatchEvent(new Event(HISTORY_RECORDS_EVENT));
  }

  return summary;
}

function triggerBackupDownload(
  payload: LocalDataBackupPayload,
  filePrefix = 'mingyu-backup',
): { fileName: string; itemCount: number } {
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
  return { fileName, itemCount: Object.keys(payload.items).length };
}

/** 触发浏览器下载 JSON 备份文件。 */
export function downloadLocalDataBackup(
  storage?: Storage,
): { fileName: string; itemCount: number } {
  return triggerBackupDownload(buildLocalDataBackup(storage));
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
  return encodeBackupPayload(items);
}

/** 触发下载包含 IndexedDB 全量占卜历史的 JSON 备份文件。 */
export async function downloadLocalDataBackupAsync(
  storage?: Storage,
  options?: { localOnly?: boolean },
): Promise<{ fileName: string; itemCount: number }> {
  const payload = await buildLocalDataBackupAsync(storage, options);
  return triggerBackupDownload(payload, options?.localOnly ? 'mingyu-local-only-backup' : 'mingyu-backup');
}

/** 导入本地备份（档案与设置进 localStorage，历史记录完整写入 IndexedDB 并按 ID 去重）。 */
export async function importLocalDataBackupAsync(
  rawText: string,
  storage: Storage | undefined = getHistoryLocalStorage(),
): Promise<LocalDataImportSummary> {
  if (!storage) {
    throw new Error('当前环境不支持本地存储，无法导入备份。');
  }
  const { items: incomingItems } = parseAndValidateBackupPayload(rawText);
  const rawHistory = incomingItems[DIVINATION_RECORDS_STORAGE_KEY];
  const incomingHistory = typeof rawHistory === 'string' ? parseJsonArray(rawHistory) : null;

  const { [DIVINATION_RECORDS_STORAGE_KEY]: _ignoredHistory, ...otherItems } = incomingItems;
  const restore = () => containsSettings(otherItems)
    ? withSettingsWriteLock(() => restoreLocalItems(otherItems, storage))
    : restoreLocalItems(otherItems, storage);
  const summary = Object.hasOwn(otherItems, AGENT_SESSIONS_STORAGE_KEY)
    ? await withAgentSessionWriteLock(restore)
    : await restore();

  if (incomingHistory?.length) {
    const result = await importDivinationRecords(incomingHistory, storage);
    summary.historyAdded = result.added;
    summary.historyConflicts = result.conflicts;
    summary.historySkippedCapacity = result.skippedCapacity ?? 0;
    if (result.failed || result.conflicts > 0) summary.failedItems.push(DIVINATION_RECORDS_STORAGE_KEY);
  } else if (incomingHistory === null && Object.hasOwn(incomingItems, DIVINATION_RECORDS_STORAGE_KEY)) {
    summary.failedItems.push(DIVINATION_RECORDS_STORAGE_KEY);
  }

  return summary;
}
