import { AGENT_SESSIONS_STORAGE_KEY, mergeAgentSessions } from '../web-agent-storage';
import { GLOBAL_RULES_STORAGE_KEY, normalizeGlobalRules, notifyGlobalRulesChanged } from '../web-settings';
import {
  exportAllDivinationRecordsForBackup,
  MAX_DIVINATION_RECORDS,
  importDivinationRecords,
} from './cases-store';

export const BACKUP_FORMAT_TAG = 'mingyu-local-backup';
export const BACKUP_SCHEMA_VERSION = 1;

/** 需要纳入导出/导入白名单的本地数据键（明确排除 AI 密钥等敏感凭据）。 */
export const BACKUP_ARRAY_KEYS = [
  'mingyu.v2.personal.cases',
  'mingyu.v2.compatibility.records',
  'mingyu.v2.history.records',
  AGENT_SESSIONS_STORAGE_KEY,
] as const;

export const BACKUP_SCALAR_KEYS = [
  'mingyu.v2.activeCaseId',
  'mingyu.v2.agent.activeSessionId',
  'mingyu.v2.fortune.reports',
  'mingyu-theme-mode',
  GLOBAL_RULES_STORAGE_KEY,
  'mingyu_workspace_preferences_v5',
  'mingyu.v2.drawerPinned',
  'mingyu.v2.externalAiJump.v1',
] as const;

const ALLOWED_BACKUP_KEYS = new Set<string>([...BACKUP_ARRAY_KEYS, ...BACKUP_SCALAR_KEYS]);

export interface LocalDataBackupPayload {
  format: typeof BACKUP_FORMAT_TAG;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  items: Record<string, string>;
}

export interface LocalDataImportSummary {
  personalCasesAdded: number;
  compatibilityAdded: number;
  historyAdded: number;
  chatSessionsAdded: number;
  settingsRestored: number;
  failedItems: string[];
}

function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: Storage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function parseJsonArray(raw: string | null): unknown[] | null {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function mergeArrayById(existing: unknown[], incoming: unknown[], maxLimit: number): {
  merged: unknown[];
  added: number;
  invalid: boolean;
} {
  const seenIds = new Set<string>();
  const merged: unknown[] = [];

  for (const item of existing) {
    merged.push(item);
    if (item && typeof item === 'object') {
      const id = (item as { id?: unknown }).id;
      if (typeof id === 'string' && id.trim()) seenIds.add(id.trim());
    }
  }

  let invalid = false;
  for (const item of incoming) {
    if (!item || typeof item !== 'object') { invalid = true; continue; }
    const id = (item as { id?: unknown }).id;
    const key = typeof id === 'string' ? id.trim() : '';
    if (!key) { invalid = true; continue; }
    if (seenIds.has(key)) continue;
    merged.push(item);
    seenIds.add(key);
  }

  const retained = merged.slice(0, maxLimit);
  return { merged: retained, added: Math.max(0, retained.length - existing.length), invalid: invalid || merged.length > maxLimit };
}

/** 导出当前浏览器内的个人档案、合盘、占卜历史、对话记录与偏好设置（不含 AI 密钥）。 */
export function buildLocalDataBackup(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): LocalDataBackupPayload {
  const items: Record<string, string> = {};
  if (storage) {
    for (const key of ALLOWED_BACKUP_KEYS) {
      const raw = safeGet(storage, key);
      if (raw !== null) {
        items[key] = raw;
      }
    }
  }
  return {
    format: BACKUP_FORMAT_TAG,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    items,
  };
}

function parseAndValidateBackupPayload(rawText: string): { items: Record<string, unknown> } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('备份文件格式无效，请选择正确的命语 JSON 备份文件。');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as { format?: unknown }).format !== BACKUP_FORMAT_TAG ||
    !(parsed as { items?: unknown }).items ||
    typeof (parsed as { items?: unknown }).items !== 'object' ||
    Array.isArray((parsed as { items?: unknown }).items)
  ) {
    throw new Error('这不是有效的命语本地备份文件，无法导入。');
  }

  return { items: (parsed as { items: Record<string, unknown> }).items };
}

/** 将备份 JSON 文本导入当前浏览器（档案/历史按 ID 合并去重，不覆盖已有不冲突数据）。 */
export function importLocalDataBackup(
  rawText: string,
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): LocalDataImportSummary {
  if (!storage) {
    throw new Error('当前环境不支持本地存储，无法导入备份。');
  }
  const { items: incomingItems } = parseAndValidateBackupPayload(rawText);
  const summary: LocalDataImportSummary = {
    personalCasesAdded: 0,
    compatibilityAdded: 0,
    historyAdded: 0,
    chatSessionsAdded: 0,
    settingsRestored: 0,
    failedItems: [],
  };

  const arrayLimits: Record<Exclude<(typeof BACKUP_ARRAY_KEYS)[number], typeof AGENT_SESSIONS_STORAGE_KEY>, number> = {
    'mingyu.v2.personal.cases': 200,
    'mingyu.v2.compatibility.records': 100,
    'mingyu.v2.history.records': MAX_DIVINATION_RECORDS,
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
    if (key === AGENT_SESSIONS_STORAGE_KEY) {
      const result = mergeAgentSessions(incomingList, storage);
      summary.chatSessionsAdded = result.added;
      if (result.failed) summary.failedItems.push(key);
      continue;
    }
    try {
      const existingList = parseJsonArray(storage.getItem(key)) ?? [];
      const { merged, added, invalid } = mergeArrayById(existingList, incomingList, arrayLimits[key]);
      const saved = added === 0 || safeSet(storage, key, JSON.stringify(merged));
      if (invalid || !saved) summary.failedItems.push(key);
      if (!saved) continue;
      if (key === 'mingyu.v2.personal.cases') summary.personalCasesAdded = added;
      else if (key === 'mingyu.v2.compatibility.records') summary.compatibilityAdded = added;
      else summary.historyAdded = added;
    } catch {
      summary.failedItems.push(key);
    }
  }

  for (const key of BACKUP_SCALAR_KEYS) {
    if (!Object.hasOwn(incomingItems, key)) continue;
    try {
      const rawValue = incomingItems[key];
      if (typeof rawValue !== 'string') throw new Error();
      const rules = key === GLOBAL_RULES_STORAGE_KEY ? normalizeGlobalRules(JSON.parse(rawValue)) : null;
      if (safeSet(storage, key, rules ? JSON.stringify(rules) : rawValue)) {
        summary.settingsRestored++;
        if (rules && typeof window !== 'undefined' && storage === window.localStorage) notifyGlobalRulesChanged(rules);
      } else {
        summary.failedItems.push(key);
      }
    } catch {
      summary.failedItems.push(key);
    }
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event('mingyu:v2:cases-store'));
    window.dispatchEvent(new Event('mingyu:history-records'));
  }

  return summary;
}

function triggerBackupDownload(payload: LocalDataBackupPayload): { fileName: string; itemCount: number } {
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `mingyu-backup-${stamp}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return { fileName, itemCount: Object.keys(payload.items).length };
}

/** 触发浏览器下载 JSON 备份文件。 */
export function downloadLocalDataBackup(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): { fileName: string; itemCount: number } {
  return triggerBackupDownload(buildLocalDataBackup(storage));
}

/** 导出包含 IndexedDB 全部占卜历史的完整本地备份。 */
export async function buildLocalDataBackupAsync(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): Promise<LocalDataBackupPayload> {
  const payload = buildLocalDataBackup(storage);
  const allHistory = await exportAllDivinationRecordsForBackup();
  if (allHistory.length > 0) {
    payload.items['mingyu.v2.history.records'] = JSON.stringify(allHistory);
  }
  return payload;
}

/** 触发下载包含 IndexedDB 全量占卜历史的 JSON 备份文件。 */
export async function downloadLocalDataBackupAsync(
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): Promise<{ fileName: string; itemCount: number }> {
  const payload = await buildLocalDataBackupAsync(storage);
  return triggerBackupDownload(payload);
}

/** 导入本地备份（档案与设置进 localStorage，历史记录完整写入 IndexedDB 并按 ID 去重）。 */
export async function importLocalDataBackupAsync(
  rawText: string,
  storage: Storage | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined,
): Promise<LocalDataImportSummary> {
  if (!storage) {
    throw new Error('当前环境不支持本地存储，无法导入备份。');
  }
  const { items: incomingItems } = parseAndValidateBackupPayload(rawText);
  const rawHistory = incomingItems['mingyu.v2.history.records'];
  const incomingHistory = typeof rawHistory === 'string' ? parseJsonArray(rawHistory) : null;

  const { 'mingyu.v2.history.records': _ignoredHistory, ...otherItems } = incomingItems;
  const summary = importLocalDataBackup(
    JSON.stringify({
      format: BACKUP_FORMAT_TAG,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      items: otherItems,
    }),
    storage,
  );

  if (incomingHistory?.length) {
    const result = await importDivinationRecords(incomingHistory, storage);
    summary.historyAdded = result.added;
    if (result.failed) summary.failedItems.push('mingyu.v2.history.records');
  } else if (incomingHistory === null && Object.hasOwn(incomingItems, 'mingyu.v2.history.records')) {
    summary.failedItems.push('mingyu.v2.history.records');
  }

  return summary;
}
