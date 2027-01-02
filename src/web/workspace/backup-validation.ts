import { requireJsonArray } from '../browser-storage';
import { asRecord } from '../../lib/record-coerce';
import { decodeHouseProfilesStore, PROFILES_STORAGE_KEY } from './fengshui-store';
import { SINGLE_READINGS_STORAGE_KEY } from './single-reading-storage';
import { COMPAT_SYSTEMS_STORAGE_KEY, HECAN_STORAGE_KEY } from './system-preference-keys';
import { ROUTER_METHOD_COUNTS_KEY, ROUTER_SETTINGS_STORAGE_KEY } from '../../router-model/local-preferences';
import { DAILY_HEXAGRAM_STORAGE_KEY, FORTUNE_REPORT_STORAGE_KEY } from './fortune-storage';
import {
  DISPLAY_THEME_MODE_STORAGE_KEY, DRAWER_PINNED_STORAGE_KEY,
  isBaziColumnsMode, isShenshaLabelMode, isShenshaSortMode, isTenGodDisplayMode, isWuxingColorMode,
  VALID_REMOTE_SKIN_ID, WORKSPACE_PREFERENCES_STORAGE_KEY,
} from './workspace-preferences';
import {
  decodeExternalAiQuickJumpSettings, EXTERNAL_AI_JUMP_STORAGE_KEY,
} from '../external-ai-share-codec';
import { isDivinationFormMethod, isPersonalChartMethod } from './chart-tabs';
import { AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY } from '../web-agent-storage';
import { DEFAULT_GLOBAL_RULES, GLOBAL_RULES_STORAGE_KEY } from '../web-settings';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  decodeCompatibilityRecord, decodePersonalCase, hasInvalidCaseTimeZone, parseJsonArray,
  type CompatibilityRecord, type PersonalCase,
} from './case-codec';
import { decodeDivinationRecord } from './divination-codec';
import { validateCanonicalPersonalCase } from './workspace-migrations';
import { readLocalValueStrict, type HistoryImportSummary } from './history-tx';
import { warnDev } from '../../lib/dev-log';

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
  DRAWER_PINNED_STORAGE_KEY,
  EXTERNAL_AI_JUMP_STORAGE_KEY,
  PROFILES_STORAGE_KEY,
  COMPAT_SYSTEMS_STORAGE_KEY,
  HECAN_STORAGE_KEY,
  ROUTER_SETTINGS_STORAGE_KEY,
  ROUTER_METHOD_COUNTS_KEY,
  DAILY_HEXAGRAM_STORAGE_KEY,
] as const;

export const backupArrayKeys = new Set<string>(BACKUP_ARRAY_KEYS);
export const readIncomingArray = (raw: unknown) => typeof raw === 'string' ? parseJsonArray(raw) : null;

export const BACKUP_OBJECT_KEYS = new Set<string>([
  FORTUNE_REPORT_STORAGE_KEY, GLOBAL_RULES_STORAGE_KEY, WORKSPACE_PREFERENCES_STORAGE_KEY, EXTERNAL_AI_JUMP_STORAGE_KEY,
  PROFILES_STORAGE_KEY, ROUTER_SETTINGS_STORAGE_KEY, ROUTER_METHOD_COUNTS_KEY, DAILY_HEXAGRAM_STORAGE_KEY,
]);

export function containsSettings(items: Record<string, unknown>): boolean {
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

type StructuredSettingValidator = (value: Record<string, unknown>) => boolean;

const SAFE_ROUTER_METHOD_KEY_RE = /^[a-z0-9-]{1,40}$/;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ROUTER_METHOD_COUNTS = 100;
const MAX_DAILY_HEXAGRAM_NAME_LENGTH = 80;
const MAX_DAILY_HEXAGRAM_PROMPT_LENGTH = 32_768;

export function isSafeRouterMethodCountKey(key: string): boolean {
  return !DANGEROUS_OBJECT_KEYS.has(key) && SAFE_ROUTER_METHOD_KEY_RE.test(key);
}

const STRUCTURED_SETTING_VALIDATORS: Readonly<Record<string, StructuredSettingValidator>> = {
  [PROFILES_STORAGE_KEY]: (value) => {
    const decoded = decodeHouseProfilesStore(value);
    return Boolean(decoded && !decoded.readFailed);
  },
  [DAILY_HEXAGRAM_STORAGE_KEY]: (value) =>
    typeof value.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.date) &&
    typeof value.name === 'string' && Boolean(value.name.trim()) && value.name.length <= MAX_DAILY_HEXAGRAM_NAME_LENGTH &&
    typeof value.promptText === 'string' && value.promptText.length <= MAX_DAILY_HEXAGRAM_PROMPT_LENGTH &&
    typeof value.drawnAt === 'number' && Number.isFinite(value.drawnAt),
  [ROUTER_METHOD_COUNTS_KEY]: (value) => {
    const counts = asRecord(value.counts);
    if (!counts || typeof value.updatedAt !== 'string' || value.updatedAt.length > 64) return false;
    const entries = Object.entries(counts);
    return entries.length <= MAX_ROUTER_METHOD_COUNTS &&
      entries.every(([method, count]) => isSafeRouterMethodCountKey(method) && Number.isInteger(count) && Number(count) >= 0 && Number(count) <= 50);
  },
  [ROUTER_SETTINGS_STORAGE_KEY]: (value) =>
    ['preferredChart', 'preferredDivination'].every((field) => value[field] === undefined || value[field] === null || typeof value[field] === 'string') &&
    (value.disabledMethods === undefined || (Array.isArray(value.disabledMethods) && value.disabledMethods.every((method) => typeof method === 'string'))) &&
    (value.traditionPref === undefined || ['any', 'eastern', 'western_cards', 'folk_signs'].includes(String(value.traditionPref))) &&
    (value.preferenceWeight === undefined || ['off', 'mild', 'strong'].includes(String(value.preferenceWeight))) &&
    (value.learnFromHistory === undefined || typeof value.learnFromHistory === 'boolean'),
  [GLOBAL_RULES_STORAGE_KEY]: (value) =>
    (Object.keys(DEFAULT_GLOBAL_RULES) as Array<keyof typeof DEFAULT_GLOBAL_RULES>).every((group) => {
      const defaults = DEFAULT_GLOBAL_RULES[group];
      const settings = asRecord(value[group]);
      return value[group] === undefined || Boolean(settings && Object.entries(defaults).every(([name, fallback]) =>
        settings[name] === undefined || typeof settings[name] === typeof fallback));
    }),
  [WORKSPACE_PREFERENCES_STORAGE_KEY]: (value) =>
    (value.theme === undefined || (typeof value.theme === 'string' && VALID_REMOTE_SKIN_ID.test(value.theme))) &&
    (value.defaultChartFeature === undefined || (typeof value.defaultChartFeature === 'string' && isPersonalChartMethod(value.defaultChartFeature))) &&
    (value.defaultDivinationFeature === undefined || (typeof value.defaultDivinationFeature === 'string' && isDivinationFormMethod(value.defaultDivinationFeature))) &&
    (value.shenshaSortMode === undefined || isShenshaSortMode(value.shenshaSortMode)) &&
    (value.shenshaLabelMode === undefined || isShenshaLabelMode(value.shenshaLabelMode)) &&
    (value.wuxingColorMode === undefined || isWuxingColorMode(value.wuxingColorMode)) &&
    (value.tenGodDisplayMode === undefined || isTenGodDisplayMode(value.tenGodDisplayMode)) &&
    (value.baziDefaultColumns === undefined || isBaziColumnsMode(value.baziDefaultColumns)),
  [EXTERNAL_AI_JUMP_STORAGE_KEY]: (value) => decodeExternalAiQuickJumpSettings(value, true) !== null,
};

export function validateStructuredSetting(key: string, value: Record<string, unknown>): boolean {
  const validate = STRUCTURED_SETTING_VALIDATORS[key];
  return validate ? validate(value) : true;
}

export function parseBackupArray(key: string, raw: string | null): unknown[] {
  return requireJsonArray(raw, key === DIVINATION_RECORDS_STORAGE_KEY
    ? '读取本地备份记录失败，请检查浏览器存储状态后重试。'
    : `本地备份数据损坏（${key}），应为 JSON 数组。`);
}

export function parseBackupObject(key: string, raw: string): Record<string, unknown> {
  let data: Record<string, unknown> | undefined;
  try {
    data = asRecord(JSON.parse(raw));
  } catch (cause) {
    throw new Error(`本地备份数据损坏（${key}），JSON 格式无效。`, { cause });
  }
  if (!data) throw new Error(`本地备份数据损坏（${key}），应为 JSON 对象。`);
  return data;
}

export function readBackupObject(key: string, storage: Storage): Record<string, unknown> | null {
  const raw = readLocalValueStrict(key, storage);
  return raw === null ? null : parseBackupObject(key, raw);
}

export function emptyImportSummary(): LocalDataImportSummary {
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

export function recordHistoryImport(summary: LocalDataImportSummary, result: HistoryImportSummary): boolean {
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

export const personalArchive: ArchiveSpec<PersonalCase> = {
  key: PERSONAL_CASES_STORAGE_KEY,
  decode: decodePersonalCase,
  people: (person) => [[person, '出生日期']],
  rawPeople: (row) => [row],
};

export const compatibilityArchive: ArchiveSpec<CompatibilityRecord> = {
  key: COMPATIBILITY_RECORDS_STORAGE_KEY,
  decode: decodeCompatibilityRecord,
  people: ({ person1, person2 }) => [[person1, '甲方出生日期'], [person2, '乙方出生日期']],
  rawPeople: (row) => {
    const record = asRecord(row);
    return record ? [record.person1, record.person2] : [row];
  },
};

export function decodeArchiveRows<Row>(spec: ArchiveSpec<Row>, rows: readonly unknown[], summary: LocalDataImportSummary): Row[] {
  return rows.flatMap((row, index) => {
    const record = spec.decode(row, true);
    const invalidZone = spec.rawPeople(row).some(hasInvalidCaseTimeZone);
    let message = '档案字段不完整或格式有误。';
    if (invalidZone) message = '出生资料或反推出生区间含无效的 IANA 时区。';
    else if (record) {
      const invalidBirth = spec.people(record)
        .map(([person, label]) => validateCanonicalPersonalCase(person, { label, maxYear: 2199 }))
        .find((result) => !result.ok);
      if (!invalidBirth) return [record];
      message = invalidBirth.message;
    }
    const id = asRecord(row)?.id;
    (summary.invalidCaseRecords ??= []).push({ key: spec.key, index, message, ...(typeof id === 'string' && { id }) });
    return [];
  });
}

export const isInvalidHistory = (list: readonly unknown[] | null) => !list || list.some((row) => !decodeDivinationRecord(row));

export function preflightStorage(storage: Storage): Storage {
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

export function backupHouseProfiles(raw: unknown) {
  if (typeof raw !== 'string') return [];
  try {
    const decoded = decodeHouseProfilesStore(parseBackupObject(PROFILES_STORAGE_KEY, raw));
    return decoded && !decoded.readFailed ? decoded.profiles : [];
  } catch (error) {
    warnDev('data-backup', '备份中的风水方案无法解析', error);
    return [];
  }
}
