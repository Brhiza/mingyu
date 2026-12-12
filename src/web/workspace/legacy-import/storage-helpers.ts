import { getTimeIndexFromClock, isValidIanaTimeZoneId } from '../case-codec';
import { getHistoryLocalStorage, writeLocalValue } from '../history-tx';
import {
  LEGACY_SYDF_AI_KEYS_KEY,
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  LEGACY_SYDF_HISTORY_KEYS,
  LEGACY_SYDF_PREFERENCES_KEY,
  LEGACY_V1_AI_SETTINGS_KEY,
  LEGACY_V1_COMPAT_KEY,
  LEGACY_V1_HISTORY_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  asLegacyObject,
  hasLegacyAiCredentials,
  hasObjectApiKey,
  hasValidGuangxingBirthObj,
  parseLegacyJson,
} from '../legacy-sydf-keys';

const CHINA_FIXED_OFFSET_ZONES = new Set(['Asia/Shanghai', 'PRC', 'Asia/Chongqing']);

export interface LegacySydfDetection {
  hasLegacyData: boolean;
  casesCount: number;
  compatibilityCount: number;
  historyCount: number;
  hasLegacyAiKeys: boolean;
}

export function safeGet(storage: Storage | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeRemove(storage: Storage, key: string): boolean {
  try {
    if (storage.getItem(key) === null) return false;
    storage.removeItem(key);
    return storage.getItem(key) === null;
  } catch {
    return false;
  }
}

export function stripObjectApiKey(value: unknown): boolean {
  const obj = asLegacyObject(value);
  if (!obj || !('apiKey' in obj)) return false;
  delete obj.apiKey;
  return true;
}

export function detectLegacySydfStorage(
  storage: Storage | undefined = getHistoryLocalStorage(),
): LegacySydfDetection {
  if (!storage) {
    return { hasLegacyData: false, casesCount: 0, compatibilityCount: 0, historyCount: 0, hasLegacyAiKeys: false };
  }
  const vueCases = parseLegacyJson<unknown>(safeGet(storage, LEGACY_SYDF_CASES_KEY));
  const birthRaw = parseLegacyJson<unknown>(safeGet(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY));
  const v1Cases = parseLegacyJson<unknown>(safeGet(storage, LEGACY_V1_PERSONAL_CASES_KEY));
  const casesCount =
    (Array.isArray(vueCases) && vueCases.length > 0 ? vueCases.length : hasValidGuangxingBirthObj(birthRaw) ? 1 : 0) +
    (Array.isArray(v1Cases) ? v1Cases.length : 0);

  const v1Compat = parseLegacyJson<unknown>(safeGet(storage, LEGACY_V1_COMPAT_KEY));
  const compatibilityCount = Array.isArray(v1Compat) ? v1Compat.length : 0;

  let historyCount = 0;
  for (const key of [...LEGACY_SYDF_HISTORY_KEYS, LEGACY_V1_HISTORY_KEY]) {
    const rows = parseLegacyJson<unknown>(safeGet(storage, key));
    if (Array.isArray(rows)) historyCount += rows.length;
  }

  const hasLegacyAiKeys = hasLegacyAiCredentials(storage);

  return {
    hasLegacyData: casesCount > 0 || compatibilityCount > 0 || historyCount > 0 || hasLegacyAiKeys,
    casesCount,
    compatibilityCount,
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
    cleared = safeRemove(storage, LEGACY_SYDF_AI_KEYS_KEY);
  }
  const v1Ai = asLegacyObject(parseLegacyJson<unknown>(safeGet(storage, LEGACY_V1_AI_SETTINGS_KEY)));
  if (v1Ai && hasObjectApiKey(v1Ai) && stripObjectApiKey(v1Ai)) {
    if (writeLocalValue(LEGACY_V1_AI_SETTINGS_KEY, JSON.stringify(v1Ai), storage)) {
      cleared = true;
    }
  }
  const prefs = asLegacyObject(parseLegacyJson<unknown>(safeGet(storage, LEGACY_SYDF_PREFERENCES_KEY)));
  if (!prefs) return cleared;
  let prefsChanged = stripObjectApiKey(prefs.aiConfig);
  if (Array.isArray(prefs.aiChannels)) {
    for (const channel of prefs.aiChannels) {
      if (stripObjectApiKey(channel)) prefsChanged = true;
    }
  }
  if (prefsChanged && writeLocalValue(LEGACY_SYDF_PREFERENCES_KEY, JSON.stringify(prefs), storage)) {
    cleared = true;
  }
  return cleared;
}

export function parseDateSegments(
  rawDate: unknown,
  obj?: Record<string, unknown>,
): { year: string; month: string; day: string } | null {
  let yearNum = NaN;
  let monthNum = NaN;
  let dayNum = NaN;

  if (typeof rawDate === 'string') {
    const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(rawDate.trim());
    if (match) {
      yearNum = Number.parseInt(match[1]!, 10);
      monthNum = Number.parseInt(match[2]!, 10);
      dayNum = Number.parseInt(match[3]!, 10);
    }
  }
  if (!Number.isInteger(yearNum) && obj) {
    yearNum = Number(obj.year);
    monthNum = Number(obj.month);
    dayNum = Number(obj.day);
  }
  if (!Number.isInteger(yearNum) || yearNum < 1900 || yearNum > 2199 ||
      !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12 ||
      !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
    return null;
  }
  return { year: String(yearNum), month: String(monthNum), day: String(dayNum) };
}

export function parseTimeSegments(rawTime: unknown): {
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
  if (hourNum === 24 && minuteNum === 0 && (!Number.isInteger(secondNum) || secondNum === 0)) {
    return { hour: '23', minute: '59', second: '59', timeIndex: 12 };
  }
  const timeIndex = getTimeIndexFromClock(hourNum, minuteNum);
  if (timeIndex < 0) return { hour: '', minute: '', second: '', timeIndex: 'unknown' };
  return {
    hour: String(hourNum),
    minute: String(minuteNum),
    second: Number.isInteger(secondNum) && secondNum >= 0 && secondNum <= 59 ? String(secondNum) : '',
    timeIndex,
  };
}

export function parseOptionalFiniteNumber(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

export function parseLegacyTimezone(value: unknown): { timezone?: number; timeZoneId?: string } {
  const numeric = parseOptionalFiniteNumber(value);
  if (numeric !== undefined && numeric >= -12 && numeric <= 14) {
    return { timezone: numeric };
  }
  if (typeof value !== 'string') return {};
  const trimmed = value.trim();
  if (!trimmed) return {};
  const offsetMatch = /^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(trimmed);
  if (offsetMatch) {
    const sign = offsetMatch[1] === '-' ? -1 : 1;
    const hours = Number.parseInt(offsetMatch[2]!, 10);
    const minutes = offsetMatch[3] ? Number.parseInt(offsetMatch[3], 10) : 0;
    const offset = sign * (hours + minutes / 60);
    if (Number.isFinite(offset) && offset >= -12 && offset <= 14) {
      return { timezone: offset };
    }
  }
  if (CHINA_FIXED_OFFSET_ZONES.has(trimmed)) {
    return { timezone: 8 };
  }
  return isValidIanaTimeZoneId(trimmed) ? { timeZoneId: trimmed } : {};
}

export function sanitizeV1TimeZoneFields(source: Record<string, unknown>): Record<string, unknown> {
  const next = { ...source };
  const rawZone = next.timeZoneId;
  if (rawZone === null || (typeof rawZone === 'string' && !rawZone.trim())) {
    delete next.timeZoneId;
  } else if (typeof rawZone === 'string' && CHINA_FIXED_OFFSET_ZONES.has(rawZone.trim())) {
    delete next.timeZoneId;
    if (next.timezone === undefined || next.timezone === null || next.timezone === '') {
      next.timezone = 8;
    }
  }
  if (asLegacyObject(next.timeReverseBirthRange)) {
    const range = { ...(next.timeReverseBirthRange as Record<string, unknown>) };
    if (range.timeZoneId === null || (typeof range.timeZoneId === 'string' && !range.timeZoneId.trim())) {
      delete range.timeZoneId;
    }
    next.timeReverseBirthRange = range;
  }
  return next;
}

export function toIsoTimestamp(value: unknown): string | undefined {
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
