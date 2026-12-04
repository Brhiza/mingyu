import { methodLabels } from '../../method-meta';
import { validatePersonalBirthDate } from './case-birth';
import { importLocalDataBackupAsync } from './data-backup';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  createDefaultPersonalCase,
  decodePersonalCase,
  encodeBackupPayload,
  getTimeIndexFromClock,
  hasInvalidCaseTimeZone,
  type DivinationRecord,
  type PersonalCase,
} from './history-codec';
import { getHistoryLocalStorage, readLocalValueStrict, writeLocalValue } from './history-tx';
import { CASES_STORE_EVENT, PERSONAL_CASE_PREFIX } from './cases-store';

export const LEGACY_SYDF_CASES_KEY = 'shiyue-cases';
export const LEGACY_SYDF_GUANGXING_BIRTH_KEY = 'guangxing-birth';
export const LEGACY_SYDF_ACTIVE_CASE_KEY = 'shiyue-active-case-v1';
export const LEGACY_SYDF_PREFERENCES_KEY = 'shiyue-preferences';
export const LEGACY_SYDF_AI_KEYS_KEY = 'shiyue-ai-keys-v1';
export const LEGACY_SYDF_HISTORY_KEYS = ['shiyue-history', 'sydf-history', 'guangxing-history'] as const;

const CUSTOM_ORACLE_ID = 'custom-oracle';
const CUSTOM_ORACLE_LABEL = '时月神谕';

const SUPPORTED_LEGACY_HISTORY_KINDS = new Set([
  'meihua',
  'liuyao',
  'ssgw',
  'xiaoliuren',
  'jinkoujue',
  'qimen',
  'liuren',
  'taiyi',
  'wuyun-liuqi',
  'huangji-jingshi',
  'almanac',
  'tarot',
  'lenormand',
  'runes',
  'shiyue-oracle',
  'custom-oracle',
]);

export interface LegacySydfDetection {
  hasLegacyData: boolean;
  casesCount: number;
  historyCount: number;
  hasLegacyAiKeys: boolean;
}

export interface LegacySydfImportSummary {
  personalCasesAdded: number;
  personalCasesSkippedCapacity: number;
  invalidCasesSkipped: number;
  historyAdded: number;
  historyConflicts: number;
  historySkippedCapacity: number;
  legacyAiKeysCleared: boolean;
  legacyKeysCleaned: boolean;
  failedItems: string[];
}

function asObject(raw: unknown): Record<string, unknown> | undefined {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : undefined;
}

function safeGet(storage: Storage | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemove(storage: Storage | undefined, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {}
}

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function hasObjectApiKey(value: unknown): boolean {
  const obj = asObject(value);
  return typeof obj?.apiKey === 'string' ? obj.apiKey.trim().length > 0 : Boolean(obj && 'apiKey' in obj && obj.apiKey);
}

function stripObjectApiKey(value: unknown): boolean {
  const obj = asObject(value);
  if (!obj || !('apiKey' in obj)) return false;
  delete obj.apiKey;
  return true;
}

export function detectLegacySydfStorage(
  storage: Storage | undefined = getHistoryLocalStorage(),
): LegacySydfDetection {
  if (!storage) {
    return { hasLegacyData: false, casesCount: 0, historyCount: 0, hasLegacyAiKeys: false };
  }
  const casesList = parseJson<unknown>(safeGet(storage, LEGACY_SYDF_CASES_KEY));
  const birthObj = asObject(parseJson<unknown>(safeGet(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY)));
  const casesCount = Array.isArray(casesList) && casesList.length > 0 ? casesList.length : birthObj ? 1 : 0;

  let historyCount = 0;
  for (const key of LEGACY_SYDF_HISTORY_KEYS) {
    const rows = parseJson<unknown>(safeGet(storage, key));
    if (Array.isArray(rows)) historyCount += rows.length;
  }

  const prefs = asObject(parseJson<unknown>(safeGet(storage, LEGACY_SYDF_PREFERENCES_KEY)));
  const hasLegacyAiKeys = Boolean(safeGet(storage, LEGACY_SYDF_AI_KEYS_KEY)) ||
    hasObjectApiKey(prefs?.aiConfig) ||
    (Array.isArray(prefs?.aiChannels) && prefs.aiChannels.some(hasObjectApiKey));

  return {
    hasLegacyData: casesCount > 0 || historyCount > 0 || hasLegacyAiKeys,
    casesCount,
    historyCount,
    hasLegacyAiKeys,
  };
}

export function clearLegacySydfAiCredentials(
  storage: Storage | undefined = getHistoryLocalStorage(),
): boolean {
  if (!storage) return false;
  let cleared = false;
  if (safeGet(storage, LEGACY_SYDF_AI_KEYS_KEY) !== null) {
    safeRemove(storage, LEGACY_SYDF_AI_KEYS_KEY);
    cleared = true;
  }
  const prefs = asObject(parseJson<unknown>(safeGet(storage, LEGACY_SYDF_PREFERENCES_KEY)));
  if (!prefs) return cleared;
  let prefsChanged = stripObjectApiKey(prefs.aiConfig);
  if (Array.isArray(prefs.aiChannels)) {
    for (const channel of prefs.aiChannels) {
      if (stripObjectApiKey(channel)) prefsChanged = true;
    }
  }
  if (prefsChanged) {
    writeLocalValue(LEGACY_SYDF_PREFERENCES_KEY, JSON.stringify(prefs), storage);
    cleared = true;
  }
  return cleared;
}

function parseDateSegments(rawDate: unknown): { year: string; month: string; day: string } | null {
  if (typeof rawDate !== 'string') return null;
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(rawDate.trim());
  if (!match) return null;
  const yearNum = Number.parseInt(match[1]!, 10);
  const monthNum = Number.parseInt(match[2]!, 10);
  const dayNum = Number.parseInt(match[3]!, 10);
  if (!Number.isInteger(yearNum) || yearNum < 1900 || yearNum > 2199 ||
      !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12 ||
      !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
    return null;
  }
  return { year: String(yearNum), month: String(monthNum), day: String(dayNum) };
}

function parseTimeSegments(rawTime: unknown): {
  hour: string;
  minute: string;
  second: string;
  timeIndex: number | 'unknown';
} {
  if (typeof rawTime !== 'string' || !rawTime.trim()) {
    return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  }
  const match = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(rawTime.trim());
  if (!match) return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  const hourNum = Number.parseInt(match[1]!, 10);
  const minuteNum = Number.parseInt(match[2]!, 10);
  const secondNum = match[3] !== undefined ? Number.parseInt(match[3], 10) : NaN;
  const timeIndex = getTimeIndexFromClock(hourNum, minuteNum);
  if (timeIndex < 0) return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  return {
    hour: String(hourNum),
    minute: String(minuteNum),
    second: Number.isInteger(secondNum) && secondNum >= 0 && secondNum <= 59 ? String(secondNum) : '',
    timeIndex,
  };
}

function parseOptionalFiniteNumber(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function convertLegacyCaseToPersonalCase(raw: unknown, index: number): PersonalCase | null {
  const obj = asObject(raw);
  if (!obj) return null;
  const dateParts = parseDateSegments(obj.date);
  if (!dateParts) return null;

  const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `legacy-case-${index + 1}`;
  const calendar = obj.dateType === 'lunar' ? 'lunar' : 'solar';
  const timeParts = parseTimeSegments(obj.time);
  const rawName =
    (typeof obj.name === 'string' && obj.name.trim()) ||
    (typeof obj.label === 'string' && obj.label.trim()) ||
    '案例';
  const birthPlace = typeof obj.locationName === 'string' ? obj.locationName.trim() : '';
  const longitude = parseOptionalFiniteNumber(obj.longitude);
  const latitude = parseOptionalFiniteNumber(obj.latitude);
  const timezone = parseOptionalFiniteNumber(obj.timezone);

  const candidate = createDefaultPersonalCase({
    id: rawId,
    name: rawName,
    gender: obj.gender === 'female' ? 'female' : 'male',
    calendar,
    dateType: calendar,
    isLeapMonth: calendar === 'lunar' && Boolean(obj.isLeapMonth),
    year: dateParts.year,
    month: dateParts.month,
    day: dateParts.day,
    useTrueSolarTime: obj.timeBasis === 'trueSolar',
    timeIndex: timeParts.timeIndex,
    birthHour: timeParts.hour,
    birthMinute: timeParts.minute,
    birthSecond: timeParts.second,
    birthPlace,
    ...(typeof obj.provinceId === 'string' && obj.provinceId.trim() ? { provinceId: obj.provinceId.trim() } : {}),
    ...(typeof obj.cityId === 'string' && obj.cityId.trim() ? { cityId: obj.cityId.trim() } : {}),
    ...(typeof obj.regionId === 'string' && obj.regionId.trim() ? { districtId: obj.regionId.trim() } : {}),
    ...(longitude !== undefined ? { longitude } : {}),
    ...(latitude !== undefined ? { latitude } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    pinned: Boolean(obj.isDefault),
  });

  if (hasInvalidCaseTimeZone(candidate) || !validatePersonalBirthDate(candidate, '出生资料', 2199).ok) {
    return null;
  }
  return candidate;
}

function collectLegacyCases(storage: Storage): { cases: PersonalCase[]; invalidCount: number } {
  const rawList = parseJson<unknown>(safeGet(storage, LEGACY_SYDF_CASES_KEY));
  let legacyItems: unknown[] = Array.isArray(rawList) ? rawList : [];
  if (legacyItems.length === 0) {
    const oldBirth = asObject(parseJson<unknown>(safeGet(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY)));
    if (oldBirth) legacyItems = [{ ...oldBirth, id: 'legacy-guangxing-birth', isDefault: true }];
  }

  const cases: PersonalCase[] = [];
  const seenIds = new Set<string>();
  let invalidCount = 0;
  for (let i = 0; i < legacyItems.length; i++) {
    const converted = convertLegacyCaseToPersonalCase(legacyItems[i], i);
    if (!converted) {
      invalidCount += 1;
      continue;
    }
    if (seenIds.has(converted.id)) continue;
    seenIds.add(converted.id);
    cases.push(converted);
  }
  return { cases, invalidCount };
}

function toIsoTimestamp(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
  }
  return undefined;
}

function legacySummaryTitle(obj: Record<string, unknown>, resultObj?: Record<string, unknown>): string | undefined {
  const original = asObject(resultObj?.data) ?? resultObj;
  const candidates = [
    obj.summaryTitle,
    original?.originalName,
    asObject(original?.mainHexagram)?.name,
    original?.title,
    original?.patternName,
    asObject(resultObj?.summary)?.title,
    resultObj?.summary,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const firstLine = candidate.trim().split('\n')[0]?.trim();
      if (firstLine) return firstLine;
    }
  }
  return undefined;
}

function buildLegacyInputJson(obj: Record<string, unknown>): string {
  if (typeof obj.inputJson === 'string' && obj.inputJson.trim()) return obj.inputJson;
  const rawInput = asObject(obj.inputJson) ?? asObject(obj.input);
  if (rawInput) return JSON.stringify(rawInput);
  if (typeof obj.spreadId === 'string' || Array.isArray(obj.cardIds)) {
    return JSON.stringify({
      ...(typeof obj.spreadId === 'string' ? { spreadId: obj.spreadId } : {}),
      ...(Array.isArray(obj.cardIds) ? { cardIds: obj.cardIds } : {}),
    });
  }
  return '{}';
}

function convertLegacyHistoryRows(storage: Storage): Array<DivinationRecord & { result: Record<string, unknown> }> {
  const seenIds = new Set<string>();
  const records: Array<DivinationRecord & { result: Record<string, unknown> }> = [];

  for (const key of LEGACY_SYDF_HISTORY_KEYS) {
    const rows = parseJson<unknown>(safeGet(storage, key));
    if (!Array.isArray(rows)) continue;
    for (const rawRow of rows) {
      const obj = asObject(rawRow);
      if (!obj) continue;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const rawKind = typeof obj.kind === 'string' ? obj.kind.trim() : typeof obj.method === 'string' ? obj.method.trim() : '';
      if (!id || !rawKind || !SUPPORTED_LEGACY_HISTORY_KINDS.has(rawKind) || seenIds.has(id)) continue;
      seenIds.add(id);

      const method = rawKind === 'shiyue-oracle' ? CUSTOM_ORACLE_ID : rawKind;
      const methodLabel =
        (typeof obj.methodLabel === 'string' && obj.methodLabel.trim()) ||
        (method === CUSTOM_ORACLE_ID ? CUSTOM_ORACLE_LABEL : (methodLabels as Record<string, string>)[method]) ||
        method;
      const isoTime = toIsoTimestamp(obj.createdAt) ?? toIsoTimestamp(obj.updatedAt) ?? new Date().toISOString();
      const question = (typeof obj.question === 'string' && obj.question.trim()) || `${methodLabel}排盘`;
      const resultObj = asObject(obj.result);
      const summaryTitle = legacySummaryTitle(obj, resultObj);
      const notice = '旧版原盘快照，仅作历史存档回看。';

      records.push({
        id,
        type: 'divination',
        method,
        methodLabel,
        question,
        ...(summaryTitle ? { summaryTitle } : {}),
        ...(typeof obj.caseId === 'string' && obj.caseId.trim() ? { caseId: obj.caseId.trim() } : {}),
        inputJson: buildLegacyInputJson(obj),
        pinned: Boolean(obj.pinned),
        createdAt: isoTime,
        updatedAt: toIsoTimestamp(obj.updatedAt) ?? isoTime,
        result: {
          summary: {
            title: summaryTitle || methodLabel,
            lines: [notice, `占问：${question}`, `时间：${isoTime}`],
          },
          prompt: {
            text: [
              `【旧版记录回放 · ${methodLabel}】`,
              notice,
              `所问：${question}`,
              `记录时间：${isoTime}`,
              ...(summaryTitle ? [`摘要：${summaryTitle}`] : []),
              `原始快照：\n${JSON.stringify(obj, null, 2)}`,
            ].join('\n'),
          },
        },
      });
    }
  }
  return records;
}

function restoreLegacyActiveCaseId(
  storage: Storage,
  cases: readonly PersonalCase[],
): void {
  if (!cases.length) return;
  try {
    if (readLocalValueStrict(ACTIVE_CASE_ID_STORAGE_KEY, storage)?.trim()) return;
  } catch {
    return;
  }
  const legacyActiveId = safeGet(storage, LEGACY_SYDF_ACTIVE_CASE_KEY)?.trim() ?? '';
  const pinnedCaseId = cases.find((item) => item.pinned)?.id ?? '';
  const candidateId = legacyActiveId || pinnedCaseId || cases[0]?.id || '';
  if (!candidateId) return;

  const existsInList = parseJson<unknown[]>(safeGet(storage, PERSONAL_CASES_STORAGE_KEY))
    ?.some((row) => decodePersonalCase(row)?.id === candidateId);
  const existsPerCase = Boolean(decodePersonalCase(parseJson<unknown>(safeGet(storage, PERSONAL_CASE_PREFIX + candidateId))));
  if (!existsInList && !existsPerCase) return;

  if (writeLocalValue(ACTIVE_CASE_ID_STORAGE_KEY, candidateId, storage) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CASES_STORE_EVENT));
  }
}

export async function importLegacySydfDataAsync(
  options?: { storage?: Storage; cleanupLegacy?: boolean },
): Promise<LegacySydfImportSummary> {
  const storage = options?.storage ?? getHistoryLocalStorage();
  if (!storage) {
    throw new Error('当前环境不支持本地存储，无法导入旧版数据。');
  }

  const { cases, invalidCount } = collectLegacyCases(storage);
  const historyRows = convertLegacyHistoryRows(storage);
  const items: Record<string, string> = {};
  if (cases.length > 0) items[PERSONAL_CASES_STORAGE_KEY] = JSON.stringify(cases);
  if (historyRows.length > 0) items[DIVINATION_RECORDS_STORAGE_KEY] = JSON.stringify(historyRows);

  const imported = Object.keys(items).length > 0
    ? await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload(items)), storage)
    : null;

  const failedItems = imported?.failedItems ?? [];
  const personalCasesSkippedCapacity = imported?.personalCasesSkippedCapacity ?? 0;
  const historyConflicts = imported?.historyConflicts ?? 0;
  const historySkippedCapacity = imported?.historySkippedCapacity ?? 0;

  if (!failedItems.includes(PERSONAL_CASES_STORAGE_KEY)) {
    restoreLegacyActiveCaseId(storage, cases);
  }

  const legacyAiKeysCleared = clearLegacySydfAiCredentials(storage);
  const shouldCleanup = options?.cleanupLegacy !== false;
  let legacyKeysCleaned = legacyAiKeysCleared;

  if (shouldCleanup) {
    const canCleanCases =
      !failedItems.includes(PERSONAL_CASES_STORAGE_KEY) &&
      personalCasesSkippedCapacity === 0 &&
      invalidCount === 0;
    if (canCleanCases) {
      safeRemove(storage, LEGACY_SYDF_CASES_KEY);
      safeRemove(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY);
      safeRemove(storage, LEGACY_SYDF_ACTIVE_CASE_KEY);
      legacyKeysCleaned = true;
    }

    const canCleanHistory =
      !failedItems.includes(DIVINATION_RECORDS_STORAGE_KEY) &&
      historySkippedCapacity === 0 &&
      historyConflicts === 0;
    if (canCleanHistory) {
      for (const key of LEGACY_SYDF_HISTORY_KEYS) safeRemove(storage, key);
      legacyKeysCleaned = true;
    }
  }

  return {
    personalCasesAdded: imported?.personalCasesAdded ?? 0,
    personalCasesSkippedCapacity,
    invalidCasesSkipped: invalidCount,
    historyAdded: imported?.historyAdded ?? 0,
    historyConflicts,
    historySkippedCapacity,
    legacyAiKeysCleared,
    legacyKeysCleaned,
    failedItems,
  };
}
