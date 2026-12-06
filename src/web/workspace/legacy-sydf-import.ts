import { sameJsonValue } from '../../core/json-value';
import { methodIds, methodLabels } from '../../method-meta';
import { findCascadeDistrictByPlace, getBirthPlaceCascadeIndex } from './birth-place-index';
import { importLocalDataBackupAsync } from './data-backup';
import { listCaseBirthRepeatedOffsets } from './case-birth';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  createDefaultPersonalCase,
  decodeCompatibilityRecord,
  decodePersonalCase,
  ensureCaseLocationResolverLoaded,
  getTimeIndexFromClock,
  isValidIanaTimeZoneId,
  normalizeTimeIndex,
  type CompatibilityRecord,
  type PersonalCase,
} from './case-codec';
import { decodeDivinationRecord, type DivinationRecord } from './divination-codec';
import { encodeBackupPayload, validateCanonicalPersonalCase } from './workspace-migrations';
import { getHistoryLocalStorage, readLocalValueStrict, writeLocalValue } from './history-tx';
import {
  CASES_STORE_EVENT,
  HISTORY_RECORDS_EVENT,
  exportAllDivinationRecordsForBackup,
  readStoredPersonalCaseRows,
} from './cases-store';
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
  asLegacyObject,
  hasAnyLegacySydfStorageKey,
  hasLegacyAiCredentials,
  hasLegacyProfileKeys,
  hasObjectApiKey,
  hasValidGuangxingBirthObj,
  parseLegacyJson,
} from './legacy-sydf-keys';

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
  hasAnyLegacySydfStorageKey,
  hasLegacyProfileKeys,
};

const CUSTOM_ORACLE_ID = 'custom-oracle';
const CUSTOM_ORACLE_LABEL = '时月神谕';
const CHINA_FIXED_OFFSET_ZONES = new Set(['Asia/Shanghai', 'PRC', 'Asia/Chongqing']);

const LEGACY_HISTORY_ALIASES = new Map([
  ['daily', 'fortune'],
  ['shiyue-oracle', CUSTOM_ORACLE_ID],
  ['huangji', 'huangji-jingshi'],
  ['wuyun', 'wuyun-liuqi'],
]);
const LEGACY_HISTORY_LABELS = new Map<string, string>([
  [CUSTOM_ORACLE_ID, CUSTOM_ORACLE_LABEL],
  ['kongming', '孔明神数'],
]);
const SUPPORTED_LEGACY_HISTORY_METHODS = new Set<string>([...methodIds, CUSTOM_ORACLE_ID, 'kongming']);

export interface LegacySydfDetection {
  hasLegacyData: boolean;
  casesCount: number;
  compatibilityCount: number;
  historyCount: number;
  hasLegacyAiKeys: boolean;
}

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

const asObject = asLegacyObject;
const parseJson = parseLegacyJson;

function safeGet(storage: Storage | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemove(storage: Storage, key: string): boolean {
  try {
    if (storage.getItem(key) === null) return false;
    storage.removeItem(key);
    return storage.getItem(key) === null;
  } catch {
    return false;
  }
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
    return { hasLegacyData: false, casesCount: 0, compatibilityCount: 0, historyCount: 0, hasLegacyAiKeys: false };
  }
  const vueCases = parseJson<unknown>(safeGet(storage, LEGACY_SYDF_CASES_KEY));
  const birthRaw = parseJson<unknown>(safeGet(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY));
  const v1Cases = parseJson<unknown>(safeGet(storage, LEGACY_V1_PERSONAL_CASES_KEY));
  const casesCount =
    (Array.isArray(vueCases) && vueCases.length > 0 ? vueCases.length : hasValidGuangxingBirthObj(birthRaw) ? 1 : 0) +
    (Array.isArray(v1Cases) ? v1Cases.length : 0);

  const v1Compat = parseJson<unknown>(safeGet(storage, LEGACY_V1_COMPAT_KEY));
  const compatibilityCount = Array.isArray(v1Compat) ? v1Compat.length : 0;

  let historyCount = 0;
  for (const key of [...LEGACY_SYDF_HISTORY_KEYS, LEGACY_V1_HISTORY_KEY]) {
    const rows = parseJson<unknown>(safeGet(storage, key));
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
  const v1Ai = asObject(parseJson<unknown>(safeGet(storage, LEGACY_V1_AI_SETTINGS_KEY)));
  if (v1Ai && hasObjectApiKey(v1Ai) && stripObjectApiKey(v1Ai)) {
    if (writeLocalValue(LEGACY_V1_AI_SETTINGS_KEY, JSON.stringify(v1Ai), storage)) {
      cleared = true;
    }
  }
  const prefs = asObject(parseJson<unknown>(safeGet(storage, LEGACY_SYDF_PREFERENCES_KEY)));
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

function parseDateSegments(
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

function parseOptionalFiniteNumber(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function parseLegacyTimezone(value: unknown): { timezone?: number; timeZoneId?: string } {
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

function sanitizeV1TimeZoneFields(source: Record<string, unknown>): Record<string, unknown> {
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
  if (asObject(next.timeReverseBirthRange)) {
    const range = { ...(next.timeReverseBirthRange as Record<string, unknown>) };
    if (range.timeZoneId === null || (typeof range.timeZoneId === 'string' && !range.timeZoneId.trim())) {
      delete range.timeZoneId;
    }
    next.timeReverseBirthRange = range;
  }
  return next;
}

function finalizeLegacyPersonalCase(person: PersonalCase, label = '出生资料'): PersonalCase | null {
  let resolved = person;
  if (resolved.timezone === undefined) {
    const offsets = listCaseBirthRepeatedOffsets(resolved);
    if (offsets.length > 0) {
      resolved = { ...resolved, timezone: offsets[0] };
    }
  }
  return validateCanonicalPersonalCase(resolved, { label, maxYear: 2199, checkCivilClock: true }).ok
    ? resolved
    : null;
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

function convertLegacyCaseToPersonalCase(raw: unknown, index: number): PersonalCase | null {
  const obj = asObject(raw);
  if (!obj) return null;
  const dateParts = parseDateSegments(obj.date, obj);
  if (!dateParts) return null;

  const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `legacy-case-${index + 1}`;
  const calendar = obj.dateType === 'lunar' || obj.calendar === 'lunar' ? 'lunar' : 'solar';
  let timeParts = parseTimeSegments(obj.time);
  if (!timeParts.hour) {
    const fallbackHour = parseOptionalFiniteNumber(obj.birthHour ?? obj.hour);
    const fallbackMinute = parseOptionalFiniteNumber(obj.birthMinute ?? obj.minute);
    const fallbackSecond = parseOptionalFiniteNumber(obj.birthSecond ?? obj.second);
    if (fallbackHour !== undefined && fallbackMinute !== undefined) {
      timeParts = parseTimeSegments(
        `${Math.trunc(fallbackHour)}:${Math.trunc(fallbackMinute)}${fallbackSecond !== undefined ? `:${Math.trunc(fallbackSecond)}` : ''}`,
      );
    }
  }
  if (!timeParts.hour && timeParts.timeIndex === 'unknown') {
    const explicitIndex = normalizeTimeIndex(obj.timeIndex);
    if (typeof explicitIndex === 'number') {
      timeParts = { ...timeParts, timeIndex: explicitIndex };
    }
  }
  const rawName =
    (typeof obj.name === 'string' && obj.name.trim()) ||
    (typeof obj.label === 'string' && obj.label.trim()) ||
    '案例';
  const birthPlace =
    (typeof obj.locationName === 'string' && obj.locationName.trim()) ||
    (typeof obj.birthPlace === 'string' && obj.birthPlace.trim()) ||
    '';
  const matchedDistrict = birthPlace ? findCascadeDistrictByPlace(birthPlace) : null;
  const { districtById } = getBirthPlaceCascadeIndex();

  const longitude = parseOptionalFiniteNumber(obj.longitude) ?? matchedDistrict?.longitude;
  const latitude = parseOptionalFiniteNumber(obj.latitude) ?? matchedDistrict?.latitude;
  const parsedZone = parseLegacyTimezone(obj.timeZoneId ?? obj.timezone);
  const timezone = parsedZone.timezone ?? (parsedZone.timeZoneId ? undefined : matchedDistrict?.timezone);
  const timeZoneId = parsedZone.timeZoneId ?? (timezone === undefined ? matchedDistrict?.timeZoneId : undefined);

  const legacyRegionId = typeof obj.regionId === 'string' ? obj.regionId.trim() : '';
  const hasCanonicalRegionId = Boolean(legacyRegionId && districtById.has(legacyRegionId));
  const provinceId = matchedDistrict?.provinceId ?? (hasCanonicalRegionId && typeof obj.provinceId === 'string' ? obj.provinceId.trim() : '');
  const cityId = matchedDistrict?.cityId ?? (hasCanonicalRegionId && typeof obj.cityId === 'string' ? obj.cityId.trim() : '');
  const districtId = matchedDistrict?.id ?? (hasCanonicalRegionId ? legacyRegionId : '');
  const createdAt = toIsoTimestamp(obj.createdAt);
  const updatedAt = toIsoTimestamp(obj.updatedAt);

  const candidate = createDefaultPersonalCase({
    id: rawId,
    name: rawName,
    gender: obj.gender === 'female' || obj.gender === '女' ? 'female' : 'male',
    calendar,
    isLeapMonth: calendar === 'lunar' && Boolean(obj.isLeapMonth),
    year: dateParts.year,
    month: dateParts.month,
    day: dateParts.day,
    useTrueSolarTime: obj.timeBasis === 'trueSolar' || Boolean(obj.useTrueSolarTime),
    timeIndex: timeParts.timeIndex,
    birthHour: timeParts.hour,
    birthMinute: timeParts.minute,
    birthSecond: timeParts.second,
    birthPlace: birthPlace || matchedDistrict?.displayName || '',
    ...(provinceId ? { provinceId } : {}),
    ...(matchedDistrict?.provinceLabel ? { provinceName: matchedDistrict.provinceLabel } : {}),
    ...(cityId ? { cityId } : {}),
    ...(matchedDistrict?.cityLabel ? { cityName: matchedDistrict.cityLabel } : {}),
    ...(districtId ? { districtId } : {}),
    ...(matchedDistrict?.label ? { districtName: matchedDistrict.label } : {}),
    ...(longitude !== undefined ? { longitude } : {}),
    ...(latitude !== undefined ? { latitude } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(timeZoneId ? { timeZoneId } : {}),
    pinned: Boolean(obj.isDefault || obj.pinned),
    ...(createdAt ? { createdAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  });

  return finalizeLegacyPersonalCase(candidate);
}

function convertV1PersonalCase(raw: unknown): PersonalCase | null {
  const obj = asObject(raw);
  if (!obj) return null;
  const sanitized = sanitizeV1TimeZoneFields(obj);
  const inputObj = asObject(sanitized.input);
  if (inputObj) sanitized.input = sanitizeV1TimeZoneFields(inputObj);
  const decoded = decodePersonalCase(sanitized, true);
  if (!decoded) return null;
  return finalizeLegacyPersonalCase(decoded);
}

function collectCasesFromSource(
  items: readonly unknown[],
  convert: (row: unknown, index: number) => PersonalCase | null,
  seenIds: Set<string>,
): { cases: PersonalCase[]; invalidCount: number } {
  const cases: PersonalCase[] = [];
  let invalidCount = 0;
  for (let i = 0; i < items.length; i++) {
    const converted = convert(items[i], i);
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

function collectLegacyCases(storage: Storage): {
  cases: PersonalCase[];
  invalidCount: number;
  vueInvalidCount: number;
  v1InvalidCount: number;
} {
  const rawList = parseJson<unknown>(safeGet(storage, LEGACY_SYDF_CASES_KEY));
  let vueItems: unknown[] = Array.isArray(rawList) ? rawList : [];
  if (vueItems.length === 0) {
    const oldBirth = asObject(parseJson<unknown>(safeGet(storage, LEGACY_SYDF_GUANGXING_BIRTH_KEY)));
    if (oldBirth) vueItems = [{ ...oldBirth, id: 'legacy-guangxing-birth', isDefault: true }];
  }

  const seenIds = new Set<string>();
  const vueResult = collectCasesFromSource(vueItems, convertLegacyCaseToPersonalCase, seenIds);

  const rawV1List = parseJson<unknown>(safeGet(storage, LEGACY_V1_PERSONAL_CASES_KEY));
  const v1Items: unknown[] = Array.isArray(rawV1List) ? rawV1List : [];
  const v1Result = collectCasesFromSource(v1Items, (row) => convertV1PersonalCase(row), seenIds);

  return {
    cases: [...vueResult.cases, ...v1Result.cases],
    invalidCount: vueResult.invalidCount + v1Result.invalidCount,
    vueInvalidCount: vueResult.invalidCount,
    v1InvalidCount: v1Result.invalidCount,
  };
}

function convertV1CompatRecord(raw: unknown): CompatibilityRecord | null {
  const obj = asObject(raw);
  const input = asObject(obj?.input);
  const id = typeof obj?.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  if (!obj || !input || !id) return null;

  const updatedAt = toIsoTimestamp(obj.updatedAt) ?? '1970-01-01T00:00:00.000Z';
  const person1Input = {
    id: `${id}-p1`,
    name: typeof obj.primaryName === 'string' && obj.primaryName.trim() ? obj.primaryName.trim() : (typeof input.name === 'string' ? input.name : ''),
    gender: input.gender,
    generatedName: Boolean(obj.primaryNameGenerated),
    input,
    updatedAt,
  };
  const person2Input = {
    id: `${id}-p2`,
    name: typeof obj.partnerName === 'string' && obj.partnerName.trim() ? obj.partnerName.trim() : (typeof input.partnerName === 'string' ? input.partnerName : ''),
    gender: input.partnerGender,
    generatedName: Boolean(obj.partnerNameGenerated),
    dateType: input.partnerDateType,
    year: input.partnerYear,
    month: input.partnerMonth,
    day: input.partnerDay,
    isLeapMonth: input.partnerIsLeapMonth,
    timeIndex: input.partnerTimeIndex,
    birthHour: input.partnerBirthHour,
    birthMinute: input.partnerBirthMinute,
    birthSecond: input.partnerBirthSecond,
    birthPlace: input.partnerBirthPlace,
    birthLongitude: input.partnerBirthLongitude,
    birthLatitude: input.partnerBirthLatitude,
    useTrueSolarTime: input.partnerUseTrueSolarTime,
    birthReverseSource: input.partnerBirthReverseSource,
    updatedAt,
  };

  const chartType = input.chartType === 'ziwei' ? 'ziwei-synastry'
    : input.chartType === 'astrolabe' ? 'astrolabe-synastry'
      : 'bazi-synastry';

  return decodeCompatibilityRecord({
    id,
    type: 'compatibility',
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `${person1Input.name || '甲方'} × ${person2Input.name || '乙方'}`,
    primaryName: person1Input.name || '命主一',
    partnerName: person2Input.name || '命主二',
    person1: sanitizeV1TimeZoneFields({ ...person1Input, input: sanitizeV1TimeZoneFields(input) }),
    person2: sanitizeV1TimeZoneFields(person2Input),
    method: chartType,
    pinned: Boolean(obj.pinned),
    createdAt: updatedAt,
    updatedAt,
  }, true);
}

function collectLegacyCompatibility(storage: Storage): { records: CompatibilityRecord[]; invalidCount: number } {
  const rawList = parseJson<unknown>(safeGet(storage, LEGACY_V1_COMPAT_KEY));
  if (!Array.isArray(rawList) || rawList.length === 0) return { records: [], invalidCount: 0 };
  const records: CompatibilityRecord[] = [];
  let invalidCount = 0;
  for (const row of rawList) {
    const converted = convertV1CompatRecord(row);
    if (!converted) {
      invalidCount += 1;
      continue;
    }
    const person1 = finalizeLegacyPersonalCase(converted.person1, '甲方出生资料');
    const person2 = finalizeLegacyPersonalCase(converted.person2, '乙方出生资料');
    if (!person1 || !person2) {
      invalidCount += 1;
      continue;
    }
    records.push({ ...converted, person1, person2 });
  }
  return { records, invalidCount };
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

const LEGACY_TOP_LEVEL_INPUT_KEYS = [
  'spreadId', 'cardIds', 'instantType', 'timeStandard', 'timeBasis',
  'date', 'time', 'year', 'month', 'day', 'hour', 'minute', 'second',
  'locationName', 'longitude', 'latitude', 'timezone',
] as const;

function buildLegacyInputJson(obj: Record<string, unknown>): string {
  if (typeof obj.inputJson === 'string' && obj.inputJson.trim()) return obj.inputJson;
  const rawInput = asObject(obj.inputJson) ?? asObject(obj.input) ?? asObject(obj.draft);
  if (rawInput) return JSON.stringify(rawInput);
  const extracted: Record<string, unknown> = {};
  for (const key of LEGACY_TOP_LEVEL_INPUT_KEYS) {
    if (obj[key] !== undefined) extracted[key] = obj[key];
  }
  return Object.keys(extracted).length > 0 ? JSON.stringify(extracted) : '{}';
}

function convertLegacyHistoryRow(raw: unknown) {
  const obj = asObject(raw);
  const id = typeof obj?.id === 'string' ? obj.id.trim() : '';
  if (!obj || !id) return null;
  const method = [obj.kind, obj.method, obj.requestedMethod, obj.instantType, obj.type].flatMap((value) => {
    if (typeof value !== 'string') return [];
    const kind = value.trim();
    const mapped = LEGACY_HISTORY_ALIASES.get(kind) ?? kind;
    return SUPPORTED_LEGACY_HISTORY_METHODS.has(mapped) ? [mapped] : [];
  })[0];
  if (!method) return null;
  const methodLabel =
    (typeof obj.methodLabel === 'string' && obj.methodLabel.trim()) ||
    LEGACY_HISTORY_LABELS.get(method) ||
    (methodLabels as Record<string, string>)[method] ||
    method;
  const isoTime = toIsoTimestamp(obj.createdAt) ?? toIsoTimestamp(obj.timestamp) ?? toIsoTimestamp(obj.updatedAt) ?? '1970-01-01T00:00:00.000Z';
  const question = (typeof obj.question === 'string' && obj.question.trim()) || `${methodLabel}排盘`;
  const resultObj = asObject(obj.result);
  const summaryTitle = legacySummaryTitle(obj, resultObj);
  const notice = '旧版原盘快照，仅作历史存档回看。';
  const recordType = obj.type === 'instant' ? 'instant' : 'divination';
  const instantType = typeof obj.instantType === 'string' &&
    (['bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng'] as const).includes(obj.instantType as NonNullable<DivinationRecord['instantType']>)
    ? obj.instantType as NonNullable<DivinationRecord['instantType']>
    : undefined;
  const timeStandard = obj.timeStandard === 'true-solar' || obj.timeBasis === 'trueSolar'
    ? 'true-solar'
    : obj.timeStandard === 'beijing'
      ? 'beijing'
      : undefined;

  return {
    id,
    type: recordType,
    method,
    methodLabel,
    ...(instantType ? { instantType } : {}),
    ...(timeStandard ? { timeStandard } : {}),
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
  } satisfies DivinationRecord & { result: Record<string, unknown> };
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
  const legacyActiveId =
    safeGet(storage, LEGACY_SYDF_ACTIVE_CASE_KEY)?.trim() ||
    safeGet(storage, LEGACY_V1_ACTIVE_CASE_KEY)?.trim() ||
    '';
  const pinnedCaseId = cases.find((item) => item.pinned)?.id ?? '';
  const storedIds = new Set(readStoredPersonalCaseRows(storage).map((row) => decodePersonalCase(row)?.id).filter(Boolean));
  const candidateId = [legacyActiveId, pinnedCaseId, cases[0]?.id ?? ''].find((id) => Boolean(id && storedIds.has(id)));
  if (!candidateId) return;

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

  await ensureCaseLocationResolverLoaded();
  const { cases, invalidCount, vueInvalidCount, v1InvalidCount } = collectLegacyCases(storage);
  const { records: compatRecords, invalidCount: compatInvalidCount } = collectLegacyCompatibility(storage);
  const historySources = [...LEGACY_SYDF_HISTORY_KEYS, LEGACY_V1_HISTORY_KEY].flatMap((key) => {
    const raw = safeGet(storage, key);
    const rows = parseJson<unknown>(raw);
    return Array.isArray(rows) && rows.length ? [{ key, raw, rows: rows.map(convertLegacyHistoryRow) }] : [];
  });
  const historyRows = historySources.flatMap(({ rows }) => rows.filter((row) => row !== null));
  const items: Record<string, string> = {};
  if (cases.length > 0) items[PERSONAL_CASES_STORAGE_KEY] = JSON.stringify(cases);
  if (compatRecords.length > 0) items[COMPATIBILITY_RECORDS_STORAGE_KEY] = JSON.stringify(compatRecords);
  if (historyRows.length > 0) items[DIVINATION_RECORDS_STORAGE_KEY] = JSON.stringify(historyRows);

  const imported = Object.keys(items).length > 0
    ? await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload(items)), storage)
    : null;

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
    const canCleanCases =
      !failedItems.includes(PERSONAL_CASES_STORAGE_KEY) &&
      personalCasesSkippedCapacity === 0;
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
      const storedCompatRows = parseJson<unknown[]>(safeGet(storage, COMPATIBILITY_RECORDS_STORAGE_KEY)) ?? [];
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
