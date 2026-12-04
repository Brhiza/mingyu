import { asNumber, asRecord, asString } from '../../lib/record-coerce';
import { canonicalRecordJson, decodeRecordRows, optionalString, parseJsonArray, pickStringFields, readJsonRecord, retryableModule, stringList } from '../browser-storage';
import { isHistoryTombstoneRow } from './history-db';
import { sameJsonValue } from '../../core/json-value';
import { SIXTY_CYCLE } from '../../systems/ganzhi-foundation';
import { methodLabels, type Method } from '../../method-meta';
import { isSynastryRelationship, type SynastryRelationship } from '../../systems/focus-presets';
import type { ExtractedBirthTimeKind } from '../../router-model/birth-extractor';

export { parseJsonArray } from '../browser-storage';

type LocationResolverModule = Pick<typeof import('../../systems/location'),
  'resolveLocationCoordinates' | 'searchLocations'>;

const locationResolver = retryableModule(async () => {
  const module = await import('../../systems/location');
  if (!module?.resolveLocationCoordinates || !module.searchLocations) throw new Error('地点数据不可用。');
  return module;
});
let locationAttempt: Promise<LocationResolverModule | null> | undefined;
export function ensureCaseLocationResolverLoaded(): Promise<LocationResolverModule | null> {
  return locationAttempt ??= locationResolver.load().catch(() => {
    locationAttempt = undefined;
    return null;
  });
}

export const PERSONAL_CASES_STORAGE_KEY = 'mingyu.v2.personal.cases';
export const ACTIVE_CASE_ID_STORAGE_KEY = 'mingyu.v2.activeCaseId';
export const TEMPORARY_CASE_STORAGE_KEY = 'mingyu.v2.temporary.case';
export const DIVINATION_RECORDS_STORAGE_KEY = 'mingyu.v2.history.records';
export const COMPATIBILITY_RECORDS_STORAGE_KEY = 'mingyu.v2.compatibility.records';

export const MAX_PERSONAL_CASES = 200;
export const MAX_COMPATIBILITY_RECORDS = 100;
export const MAX_DIVINATION_RECORDS = 5000;
export interface ShichenOption {
  index: number;
  branch: string;
  label: string;
  range: string;
  hour: number;
  minute: number;
}

const clockLabel = (hour: number) => String(hour).padStart(2, '0');

export const BIRTH_TIME_OPTIONS: readonly ShichenOption[] = Object.freeze(
  Array.from('子丑寅卯辰巳午未申酉戌亥子', (branch, index) => {
    const early = index === 0;
    const late = index === 12;
    const hour = late ? 23 : 2 * index;
    const start = early || late ? hour : hour - 1;
    return {
      index, branch, hour, minute: early || late ? 30 : 0,
      label: `${early ? '早' : late ? '晚' : ''}${branch}时`,
      range: `${clockLabel(start)}:00-${clockLabel(hour)}:59`,
    };
  }),
);

export interface BirthTimeDropdownOption {
  value: string;
  label: string;
}

export function getBirthTimeDropdownOptions(allowUnknownTime = true): BirthTimeDropdownOption[] {
  return [
    { value: '', label: '请选择时辰' },
    ...BIRTH_TIME_OPTIONS.map((item) => ({
      value: String(item.index),
      label: `${item.label}（${item.range}）`,
    })),
    ...(allowUnknownTime ? [{ value: 'unknown', label: '未知时辰' }] : []),
  ];
}

export function getTimeIndexFromClock(hour: number, minute = 0): number {
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 24) return -1;
  if (hour === 24 && minute !== 0) return -1;
  return Math.floor((hour + 1) / 2);
}

export function getTrueSolarTimeHintLabel(
  birthHour: number | string | undefined,
  birthMinute: number | string | undefined,
): string {
  if (birthHour === '' || birthHour === undefined || birthMinute === '' || birthMinute === undefined) {
    return '';
  }
  const hour = Number(birthHour);
  const minute = Number(birthMinute);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return '';
  }
  const idx = getTimeIndexFromClock(hour, minute);
  const matched = BIRTH_TIME_OPTIONS[idx];
  return matched ? `当前对应时辰：${matched.label}（${matched.range}）` : '';
}

export interface BaziReversePillars {
  year: string;
  month: string;
  day: string;
  hour: string;
}

export interface BaziReverseSource {
  pillars: BaziReversePillars;
  intervalStart: string;
  intervalEnd: string;
  startTimestamp?: number;
  endTimestamp?: number;
  endExclusive?: true;
  timezone?: 8;
  representativeYear?: number;
  representativeMonth?: number;
  representativeDay?: number;
  representativeHour?: number;
  representativeMinute?: number;
  representativeSecond?: number;
}

const reversePillars = new Set<string>(SIXTY_CYCLE);

function parseReverseEndpoint(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!match) return NaN;
  const civil = `${match[1]}T${match[2]}`;
  const date = new Date(`${civil}Z`);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(`${civil}.`)) return NaN;
  return Date.parse(civil + (match[3] ?? '+08:00'));
}

export function decodeBaziReverseSource(raw: unknown): BaziReverseSource | null {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const { pillars, intervalStart, intervalEnd, startTimestamp, endTimestamp, endExclusive, timezone, offsetHours } = value;
    if (!pillars || !(['year', 'month', 'day', 'hour'] as const).every((key) => reversePillars.has(pillars[key]))) return null;
    const start = parseReverseEndpoint(intervalStart);
    const end = parseReverseEndpoint(intervalEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return null;
    if ((startTimestamp !== undefined && !Number.isSafeInteger(startTimestamp)) ||
        (endTimestamp !== undefined && !Number.isSafeInteger(endTimestamp)) ||
        (startTimestamp !== undefined && endTimestamp !== undefined && startTimestamp >= endTimestamp) ||
        (endExclusive !== undefined && endExclusive !== true) ||
        (timezone !== undefined && timezone !== 8 && timezone !== 'Asia/Shanghai') ||
        (offsetHours !== undefined && offsetHours !== 8)) return null;
    // V1 labeled its fixed Beijing offset with the IANA name.
    return timezone === 'Asia/Shanghai' ? { ...value, timezone: 8 } : value as BaziReverseSource;
  } catch {
    return null;
  }
}

function readCaseReverseSources(obj: Record<string, unknown>, input: Record<string, unknown>): unknown[] {
  const sources = obj === input
    ? [obj.reverseSource, obj.birthReverseSource]
    : [obj.reverseSource, input.reverseSource, obj.birthReverseSource, input.birthReverseSource];
  return sources.filter((value) => value != null && (typeof value !== 'string' || value.trim()));
}

export interface TimeReverseBirthRange {
  startTimestamp: number;
  endTimestamp: number;
  endExclusive: true;
  timeStandard: 'civil' | 'true-solar';
  timezone?: number;
  timeZoneId?: string;
  longitude?: number;
}

export function isValidIanaTimeZoneId(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || /^[+-]/.test(value.trim())) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
}

export function hasInvalidCaseTimeZone(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const person = raw as Record<string, unknown>;
  return [person, person.input].some((source) => {
    if (!source || typeof source !== 'object') return false;
    const { timeZoneId, timeReverseBirthRange } = source as Record<string, unknown>;
    const rangeZone = (timeReverseBirthRange as Partial<TimeReverseBirthRange> | undefined)?.timeZoneId;
    return [timeZoneId, rangeZone].some((zone) => zone !== undefined && !isValidIanaTimeZoneId(zone));
  });
}

function decodeTimeReverseBirthRange(raw: unknown): TimeReverseBirthRange | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { startTimestamp, endTimestamp, endExclusive, timeStandard, timezone, timeZoneId, longitude } =
    raw as TimeReverseBirthRange;
  if (![startTimestamp, endTimestamp].every((value) => Number.isSafeInteger(value) && value % 1000 === 0 && Number.isFinite(new Date(value).getTime())) ||
      endExclusive !== true || (timeStandard !== 'civil' && timeStandard !== 'true-solar') ||
      endTimestamp <= startTimestamp ||
      // Allow the engine's three-second tolerance for apparent solar time.
      endTimestamp - startTimestamp > (timeStandard === 'true-solar' ? 7_203_000 : 7_200_000) ||
      (timeZoneId !== undefined
        ? typeof timeZoneId !== 'string' || !timeZoneId.trim() || timezone !== undefined
        : typeof timezone !== 'number' || !Number.isFinite(timezone) || timezone < -12 || timezone > 14) ||
      (timeStandard === 'true-solar'
        ? typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180
        : longitude !== undefined)) return;
  return { startTimestamp, endTimestamp, endExclusive, timeStandard, timezone, timeZoneId, longitude };
}

export function timeReverseRangePayload(range: TimeReverseBirthRange) {
  const { startTimestamp, endTimestamp, endExclusive: _endExclusive, ...basis } = range;
  return { ...basis, start: new Date(startTimestamp).toISOString(), end: new Date(endTimestamp).toISOString() };
}

export type TimeIndexValue = number | 'unknown' | '';

export interface CaseLifeEvent {
  year: number;
  summary: string;
}

export function normalizeCaseLifeEvents(raw: unknown): CaseLifeEvent[] {
  return decodeRecordRows(Array.isArray(raw) ? raw : [], (item) => {
    const event = asRecord(item);
    const year = Number(event?.year);
    const summary = optionalString(event?.summary)?.trim();
    return Number.isInteger(year) && year >= 1900 && year <= 2199 && summary ? { year, summary } : null;
  }).slice(0, 30);
}

export function formatCaseLifeEventsForPrompt(events: readonly CaseLifeEvent[] | undefined): string {
  if (!events?.length) return '';
  return `【已验证人生大事】\n${events.map((e) => `${e.year}年：${e.summary}`).join('；')}`;
}

export interface PersonalCase {
  id: string;
  name: string;
  gender: 'male' | 'female';
  calendar: 'solar' | 'lunar';
  /** V1 兼容别名，与 calendar 同步 */
  dateType: 'solar' | 'lunar';
  isLeapMonth: boolean;
  year: string;
  month: string;
  day: string;
  useTrueSolarTime: boolean;
  /** 0..12 为早子时至晚子时，'unknown' 为未知时辰，'' 为未选择 */
  timeIndex: TimeIndexValue;
  birthTimeKind?: ExtractedBirthTimeKind | 'candidate-midpoint';
  birthHour: string;
  birthMinute: string;
  birthSecond: string;
  birthPlace: string;
  provinceId: string;
  provinceName: string;
  cityId: string;
  cityName: string;
  districtId: string;
  districtName: string;
  longitude?: number;
  latitude?: number;
  lifeEvents?: CaseLifeEvent[];
  timezone?: number;
  timeZoneId?: string;
  pinned?: boolean;
  generatedName?: boolean;
  isTemporary?: boolean;
  birthText: string;
  reverseSource?: BaziReverseSource | null;
  timeReverseBirthRange?: TimeReverseBirthRange;
  workspaceSource?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
}

function caseTimestamp(value: string | undefined): number | undefined {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) ? time : undefined;
}

export function comparePersonalCaseRetention(left: PersonalCase, right: PersonalCase): number {
  const retention = ({ lastUsedAt, updatedAt, createdAt, pinned }: PersonalCase) => {
    const updated = caseTimestamp(updatedAt);
    const created = caseTimestamp(createdAt) ?? -Infinity;
    return [Number(Boolean(pinned)), caseTimestamp(lastUsedAt) ?? updated ?? created, updated ?? -Infinity, created];
  };
  const a = retention(left);
  const b = retention(right);
  for (const [index, value] of b.entries()) {
    if (value !== a[index]) return value - a[index];
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function rankPersonalCaseRows(rows: readonly unknown[]): Array<{ row: unknown; person: PersonalCase | null }> {
  return rows.map((row) => {
    const person = decodePersonalCase(row);
    return { row, person: person?.year && person.month && person.day ? person : null };
  }).sort((left, right) => {
    if (left.person && right.person) return comparePersonalCaseRetention(left.person, right.person);
    return Number(Boolean(right.person)) - Number(Boolean(left.person));
  });
}

export interface CompatibilityRecord {
  id: string;
  type: 'compatibility';
  name: string;
  primaryName: string;
  partnerName: string;
  person1: PersonalCase;
  person2: PersonalCase;
  method: string;
  question?: string;
  inputJson?: string;
  relationship?: SynastryRelationship;
  result?: unknown;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DivinationRecord {
  id: string;
  type: 'divination' | 'instant';
  method: Method | string;
  methodLabel: string;
  requestedMethod?: string;
  question: string;
  summaryTitle?: string;
  supplementaryInfo?: string;
  caseId?: string | null;
  caseName?: string;
  instantType?: 'bazi' | 'ziwei' | 'bazi-ziwei' | 'astrolabe' | 'qizheng';
  timeStandard?: 'beijing' | 'true-solar';
  inputJson: string;
  result?: unknown;
  promptOptions?: unknown;
  independentDraw?: true;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export function normalizeTimeIndex(raw: unknown): TimeIndexValue {
  if (raw === 'unknown' || raw === -1 || raw === '-1') return 'unknown';
  if (raw === '' || raw === null || raw === undefined) return '';
  const num = Number(raw);
  if (Number.isInteger(num) && num >= 0 && num <= 12) return num;
  return '';
}

function normalizeDigitString(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === 'string') return value.trim();
  return '';
}

const dateFields = ['year', 'month', 'day'] as const;
const clockFields = ['birthHour', 'birthMinute', 'birthSecond'] as const;

function digitFields<Key extends string>(source: Record<string, unknown>, keys: readonly Key[]): Record<Key, string> {
  return Object.fromEntries(keys.map((key) => [key, normalizeDigitString(source[key])])) as Record<Key, string>;
}

export function buildBirthText(person: Pick<PersonalCase, 'year' | 'month' | 'day'>): string {
  const y = String(person.year || '').trim();
  const m = String(person.month || '').trim();
  const d = String(person.day || '').trim();
  if (!y || !m || !d) return '日期未完整';
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function formatBirthTimeText(person: Partial<PersonalCase>): string {
  if (person.useTrueSolarTime || (person.birthHour !== '' && person.birthHour !== undefined && person.birthMinute !== '' && person.birthMinute !== undefined)) {
    if (person.birthHour === '' || person.birthHour === undefined || person.birthMinute === '' || person.birthMinute === undefined) {
      return '时间待补充';
    }
    const hh = String(person.birthHour).padStart(2, '0');
    const mm = String(person.birthMinute).padStart(2, '0');
    return `${hh}:${mm}${person.birthTimeKind === 'candidate-midpoint' || person.timeReverseBirthRange ? '（候选区间中点）' : ''}`;
  }
  if (person.timeIndex === 'unknown') return '未知时辰';
  if (person.timeIndex === '' || person.timeIndex === undefined) return '时辰待补充';
  return BIRTH_TIME_OPTIONS[Number(person.timeIndex)]?.label ?? '时辰待补充';
}

export function formatCaseSummary(person: Partial<PersonalCase>): string {
  const calLabel = person.reverseSource
    ? '四柱日期'
    : (person.calendar ?? person.dateType) === 'lunar'
      ? `农历${person.isLeapMonth ? '闰' : ''}`
      : '公历';
  const datePart = buildBirthText({
    year: String(person.year ?? ''),
    month: String(person.month ?? ''),
    day: String(person.day ?? ''),
  });
  const timePart = formatBirthTimeText(person);
  const placePart = person.birthPlace?.trim() ? ` · ${person.birthPlace.trim()}` : '';
  return `${calLabel} ${datePart} · ${timePart}${placePart}`;
}

export function enrichPlaceCoordinates(draft: Partial<PersonalCase>): {
  longitude?: number;
  latitude?: number;
  lifeEvents?: CaseLifeEvent[];
  timezone?: number;
  timeZoneId?: string;
  provinceName: string;
  cityName: string;
  districtName: string;
} {
  let longitude = asNumber(draft.longitude);
  let latitude = asNumber(draft.latitude);
  let timezone = asNumber(draft.timezone);
  let timeZoneId = typeof draft.timeZoneId === 'string' && draft.timeZoneId.trim() ? draft.timeZoneId.trim() : undefined;
  let provinceName = draft.provinceName?.trim() ?? '';
  let cityName = draft.cityName?.trim() ?? '';
  let districtName = draft.districtName?.trim() ?? '';

  const placeText = draft.birthPlace?.trim() ?? '';
  if (placeText && (longitude === undefined || latitude === undefined || (timezone === undefined && !timeZoneId) || !provinceName)) {
    const loadedLocationModule = locationResolver.loaded;
    if (!loadedLocationModule) {
      void ensureCaseLocationResolverLoaded();
    } else {
      const parts = placeText.split(/[\s/]+/).filter(Boolean);
      const resolved =
        loadedLocationModule.resolveLocationCoordinates(parts[0] ?? '', parts[1], parts[2]) ??
        loadedLocationModule.searchLocations(placeText, 1)[0] ??
        null;
      if (resolved) {
        if (longitude === undefined) longitude = resolved.longitude;
        if (latitude === undefined && resolved.latitude !== undefined) latitude = resolved.latitude;
        if (timezone === undefined && resolved.timezone !== undefined) timezone = resolved.timezone;
        if (!timeZoneId && draft.timezone === undefined && resolved.timeZoneId) timeZoneId = resolved.timeZoneId;
        if (!provinceName) provinceName = resolved.province ?? (resolved.level === 'overseas' ? '海外城市' : '');
        if (!cityName) cityName = resolved.city ?? (resolved.level === 'overseas' ? resolved.country : '');
        if (!districtName) districtName = resolved.district ?? resolved.name;
      }
    }
  }

  return {
    ...(longitude !== undefined ? { longitude } : {}),
    ...(latitude !== undefined ? { latitude } : {}),
    ...(timezone !== undefined ? { timezone } : {}),
    ...(timeZoneId ? { timeZoneId } : {}),
    provinceName,
    cityName,
    districtName,
  };
}

function legacyCoordinate(value: unknown): number | undefined {
  if (value === '' || value == null) return undefined;
  return asNumber(Number(value));
}

const OLDEST_RECORD_REVISION = '1970-01-01T00:00:00.000Z';
const BIRTH_CLOCK_FIELDS: readonly NonNullable<PersonalCase['birthTimeKind']>[] = [
  'exact', 'candidate-midpoint', 'range', 'unknown', 'invalid',
];

export function createDefaultPersonalCase(overrides: Partial<PersonalCase> = {}): PersonalCase {
  const now = new Date().toISOString();
  const calendar = (overrides.calendar ?? overrides.dateType) === 'lunar' ? 'lunar' : 'solar';
  const year = normalizeDigitString(overrides.year ?? '1990');
  const month = normalizeDigitString(overrides.month ?? '1');
  const day = normalizeDigitString(overrides.day ?? '1');
  const placeInfo = enrichPlaceCoordinates(overrides);

  const timeReverseBirthRange = decodeTimeReverseBirthRange(overrides.timeReverseBirthRange);
  return {
    id: overrides.id || 'temporary', name: optionalString(overrides.name) ?? '',
    gender: overrides.gender === 'female' ? 'female' : 'male', calendar, dateType: calendar,
    isLeapMonth: calendar === 'lunar' ? Boolean(overrides.isLeapMonth) : false,
    year, month, day,
    useTrueSolarTime: Boolean(overrides.useTrueSolarTime),
    timeIndex: overrides.timeIndex !== undefined ? normalizeTimeIndex(overrides.timeIndex) : 6,
    ...digitFields(overrides, clockFields),
    birthPlace: typeof overrides.birthPlace === 'string' ? overrides.birthPlace.trim() : '',
    provinceId: overrides.provinceId ?? placeInfo.provinceName,
    cityId: overrides.cityId ?? placeInfo.cityName,
    districtId: overrides.districtId ?? placeInfo.districtName,
    ...placeInfo,
    pinned: Boolean(overrides.pinned),
    generatedName: Boolean(overrides.generatedName),
    isTemporary: Boolean(overrides.isTemporary),
    ...(timeReverseBirthRange
      ? { birthTimeKind: 'candidate-midpoint' as const }
      : overrides.birthTimeKind ? { birthTimeKind: overrides.birthTimeKind } : {}),
    birthText: overrides.birthText || buildBirthText({ year, month, day }),
    reverseSource: decodeBaziReverseSource(overrides.reverseSource),
    ...(timeReverseBirthRange ? { timeReverseBirthRange } : {}),
    ...(overrides.workspaceSource ? { workspaceSource: overrides.workspaceSource } : {}),
    ...(overrides.lifeEvents?.length ? { lifeEvents: normalizeCaseLifeEvents(overrides.lifeEvents) } : {}),
    createdAt: overrides.createdAt || now,
    updatedAt: overrides.updatedAt || now,
    ...(overrides.lastUsedAt ? { lastUsedAt: overrides.lastUsedAt } : {}),
  };
}

export function decodePersonalCase(raw: unknown, strict = false): PersonalCase | null {
  const obj = asRecord(raw);
  const id = caseRowId(obj);
  if (!obj || !id) return null;
  // V1 keeps the birth fields under input.
  const inputObj = obj.input && typeof obj.input === 'object' ? obj.input as Record<string, unknown> : obj;
  const timeReverseBirthRange = decodeTimeReverseBirthRange(obj.timeReverseBirthRange);
  if (strict && (hasInvalidCaseTimeZone(obj) || (obj.timeReverseBirthRange !== undefined && !timeReverseBirthRange))) return null;

  const reverseSources = readCaseReverseSources(obj, inputObj).map(decodeBaziReverseSource);
  if (strict && reverseSources.some((source) => source === null)) return null;
  const reverseSource = reverseSources.find((source) => source !== null) ?? null;

  let date = dateFields.map((key) => inputObj[key]);
  // Some V1 four-pillar cases saved their civil date only in the reverse interval.
  const legacyReverseOnly = reverseSource && date.every((part) => part == null || part === '');
  if (legacyReverseOnly) date = reverseSource.intervalStart.slice(0, 10).split('-');
  const calendar =
    !legacyReverseOnly && (inputObj.calendar === 'lunar' || inputObj.dateType === 'lunar') ? 'lunar' : 'solar';

  if (strict && !date.every((part) => typeof part === 'number'
    ? Number.isInteger(part)
    : typeof part === 'string' && /^\d+$/.test(part.trim()))) return null;

  const createdAt = asString(obj.createdAt);
  const updatedAt = asString(obj.updatedAt);
  const birthTimeKind = BIRTH_CLOCK_FIELDS.find((kind) => kind === inputObj.birthTimeKind);
  return createDefaultPersonalCase({
    id,
    name: optionalString(obj.name) ?? optionalString(inputObj.name) ?? '',
    gender: obj.gender === 'female' || inputObj.gender === 'female' ? 'female' : 'male',
    calendar,
    isLeapMonth: Boolean(inputObj.isLeapMonth),
    ...Object.fromEntries(dateFields.map((key, index) => [key, normalizeDigitString(date[index])])),
    useTrueSolarTime: Boolean(inputObj.useTrueSolarTime),
    timeIndex: normalizeTimeIndex(inputObj.timeIndex),
    birthTimeKind,
    ...digitFields(inputObj, clockFields),
    ...pickStringFields(inputObj, ['birthPlace', 'provinceId', 'provinceName', 'cityId', 'cityName', 'districtId', 'districtName', 'timeZoneId']),
    longitude: legacyCoordinate(inputObj.longitude ?? inputObj.birthLongitude),
    latitude: legacyCoordinate(inputObj.latitude ?? inputObj.birthLatitude),
    timezone: asNumber(inputObj.timezone),
    pinned: Boolean(obj.pinned),
    generatedName: Boolean(obj.generatedName),
    reverseSource,
    timeReverseBirthRange,
    ...pickStringFields(obj, ['workspaceSource', 'lastUsedAt']),
    ...(Array.isArray(obj.lifeEvents) ? { lifeEvents: normalizeCaseLifeEvents(obj.lifeEvents) } : {}),
    createdAt: createdAt ?? updatedAt ?? OLDEST_RECORD_REVISION,
    updatedAt: updatedAt ?? createdAt ?? OLDEST_RECORD_REVISION,
  });
}

export function decodeHistoryInput(input: unknown): Record<string, unknown> {
  return (typeof input === 'string' ? readJsonRecord(input) : asRecord(input)) ?? {};
}

export function decodeCompatibilityRecord(raw: unknown, strict = false): CompatibilityRecord | null {
  const record = asRecord(raw);
  if (typeof record?.id !== 'string' || !record.id.trim()) return null;
  try {
    const person1 = decodePersonalCase(record.person1, strict);
    const person2 = decodePersonalCase(record.person2, strict);
    if (!person1 || !person2) return null;
    person1.isTemporary = (record.person1 as Partial<PersonalCase>).isTemporary === true;
    person2.isTemporary = (record.person2 as Partial<PersonalCase>).isTemporary === true;
    const saved = decodeHistoryInput(record.inputJson);
    const relationship = typeof record.relationship === 'string' && isSynastryRelationship(record.relationship) ? record.relationship
      : typeof saved.relationship === 'string' && isSynastryRelationship(saved.relationship) ? saved.relationship : undefined;
    const createdAt = optionalString(record.createdAt) ?? '';
    return {
      id: record.id,
      type: 'compatibility',
      name: optionalString(record.name) ?? `${person1.name} 和 ${person2.name}`,
      primaryName: optionalString(record.primaryName) ?? person1.name,
      partnerName: optionalString(record.partnerName) ?? person2.name,
      person1,
      person2,
      method: optionalString(record.method) ?? 'bazi-synastry',
      ...pickStringFields(record, ['question', 'inputJson']),
      relationship,
      result: record.result,
      pinned: Boolean(record.pinned),
      createdAt,
      updatedAt: optionalString(record.updatedAt) ?? createdAt,
    };
  } catch {
    return null;
  }
}

export function extractSummaryTitleFromResult(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  const raw = (result as { summary?: { title?: unknown } }).summary?.title;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/** 完整原盘随历史保存，起盘时间信封仅在计算结果已提供时存在。 */
export interface HistoryResultSnapshot {
  currentTime?: string;
  timeBasis?: unknown;
  pointTimeInput?: unknown;
  outputLanguage?: string;
  summary?: unknown;
  prompt?: { text: string };
  data?: unknown;
  promptOptions?: unknown;
}

export function hasRenderableDivinationResult(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const candidate = result as { data?: unknown; prompt?: { text?: unknown } };
  if (candidate.data != null) return true;
  return typeof candidate.prompt?.text === 'string' && candidate.prompt.text.trim().length > 0;
}

export interface NormalizedDivinationEntry {
  meta: DivinationRecord;
  fullResult?: unknown;
  replaces?: string[];
  mirrored?: true;
  localOnly?: true;
}

export function decodeDivinationRecord(item: unknown): NormalizedDivinationEntry | null {
  const rec = asRecord(item);
  if (!rec || isHistoryTombstoneRow(rec) || typeof rec.id !== 'string' || !rec.id || typeof rec.method !== 'string' || !rec.method) return null;

  const createdAt = asString(rec.createdAt) ?? OLDEST_RECORD_REVISION;
  const updatedAt = asString(rec.updatedAt) ?? createdAt;
  const method = rec.method;
  const methodLabel = asString(rec.methodLabel) ?? (methodLabels as Record<string, string>)[method] ?? method;
  const summaryTitle =
    (optionalString(rec.summaryTitle)?.trim() || undefined) ??
    extractSummaryTitleFromResult(rec.fullResult) ?? extractSummaryTitleFromResult(rec.result);
  const fullResult = hasRenderableDivinationResult(rec.fullResult) ? rec.fullResult
    : hasRenderableDivinationResult(rec.result) ? rec.result : undefined;

  const metadata = pickStringFields(rec, ['requestedMethod', 'supplementaryInfo', 'caseId', 'caseName']);
  const meta: DivinationRecord = {
    id: rec.id,
    type: rec.type === 'instant' ? 'instant' : 'divination',
    method,
    methodLabel,
    ...metadata,
    question: optionalString(rec.question)?.trim() || '综合排盘分析',
    ...(summaryTitle ? { summaryTitle } : {}),
    ...(typeof rec.instantType === 'string' ? { instantType: rec.instantType as DivinationRecord['instantType'] } : {}),
    ...(rec.timeStandard === 'true-solar' || rec.timeStandard === 'beijing'
      ? { timeStandard: rec.timeStandard }
      : {}),
    inputJson: optionalString(rec.inputJson) ?? '{}',
    ...(rec.promptOptions !== undefined ? { promptOptions: rec.promptOptions } : {}),
    ...(rec.independentDraw === true ? { independentDraw: true } : {}),
    pinned: Boolean(rec.pinned),
    createdAt,
    updatedAt,
  };

  const replaces = stringList(rec.replaces);
  return {
    meta,
    ...(fullResult !== undefined ? { fullResult } : {}),
    ...(replaces ? { replaces } : {}),
    ...(rec.mirrored === true ? { mirrored: true as const } : {}),
    ...(rec.localOnly === true ? { localOnly: true as const } : {}),
  };
}

export function sortDivinationRecords(records: readonly DivinationRecord[]): DivinationRecord[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function canonicalHistoryInput(inputJson: string): string | undefined {
  let input: unknown;
  try { input = JSON.parse(inputJson); } catch { return undefined; }
  return asRecord(input) ? canonicalRecordJson(input) : undefined;
}

export function matchesHistoryIdentity(existing: DivinationRecord, incoming: DivinationRecord): boolean {
  if (
    existing.method !== incoming.method || existing.type !== incoming.type ||
    existing.question !== incoming.question ||
    (existing.requestedMethod ?? existing.method) !== (incoming.requestedMethod ?? incoming.method) ||
    (existing.caseId ?? null) !== (incoming.caseId ?? null) ||
    (!existing.caseId && (existing.caseName?.trim() || '') !== (incoming.caseName?.trim() || '')) ||
    existing.instantType !== incoming.instantType || existing.timeStandard !== incoming.timeStandard
  ) return false;
  const input = canonicalHistoryInput(existing.inputJson);
  return input !== undefined && input === canonicalHistoryInput(incoming.inputJson);
}

export function planDivinationImport(
  existing: readonly DivinationRecord[],
  withOriginal: Set<string>,
  incoming: readonly NormalizedDivinationEntry[],
  tombstones: ReadonlySet<string> = new Set(),
  originals: ReadonlyMap<string, unknown> = new Map(),
  expectedOriginals?: ReadonlyMap<string, unknown>,
) {
  const records = new Map(existing.map((meta) => [meta.id, meta]));
  const changes = new Map<string, { meta: DivinationRecord; result?: unknown }>();
  const skippedIds = new Set<string>();
  let conflicts = 0;
  for (const { meta, fullResult } of incoming) {
    if (tombstones.has(meta.id)) continue;
    const previous = records.get(meta.id);
    const backfill = fullResult !== undefined && !withOriginal.has(meta.id);
    const markIndependent = meta.independentDraw && !previous?.independentDraw;
    const previousResult = changes.get(meta.id)?.result ?? originals.get(meta.id);
    if (expectedOriginals) {
      const updatedAt = Date.parse(previous?.updatedAt ?? '') + 1;
      if (previous && fullResult !== undefined && previousResult !== undefined &&
          Number.isFinite(new Date(updatedAt).getTime()) &&
          previous.createdAt === meta.createdAt && matchesHistoryIdentity(previous, meta) &&
          expectedOriginals.has(meta.id) && sameJsonValue(previousResult, expectedOriginals.get(meta.id))) {
        const updated = { ...previous, updatedAt: new Date(updatedAt).toISOString() };
        changes.set(meta.id, { meta: updated, result: fullResult });
        records.set(meta.id, updated);
      }
      continue;
    }
    if (previous && (!matchesHistoryIdentity(previous, meta) ||
        previous.supplementaryInfo !== meta.supplementaryInfo ||
        !sameJsonValue(previous.promptOptions, meta.promptOptions))) {
      conflicts++;
      continue;
    }
    if (fullResult !== undefined && previousResult !== undefined && !sameJsonValue(previousResult, fullResult)) {
      conflicts++;
      if (!markIndependent) continue;
    }
    if (previous && !backfill && !markIndependent) continue;
    if (!previous && records.size >= MAX_DIVINATION_RECORDS) {
      skippedIds.add(meta.id);
      continue;
    }
    const kept = previous ? {
      ...previous,
      ...(backfill ? { summaryTitle: previous.summaryTitle ?? meta.summaryTitle } : {}),
      ...(markIndependent ? { independentDraw: true as const } : {}),
    } : meta;
    records.set(meta.id, kept);
    const result = backfill ? fullResult : changes.get(meta.id)?.result;
    changes.set(meta.id, { meta: kept, result });
    if (result !== undefined) withOriginal.add(meta.id);
  }
  return {
    entries: [...changes.values()],
    skippedCapacity: skippedIds.size,
    processedIds: [...new Set(incoming.map(({ meta }) => meta.id))].filter((id) => !skippedIds.has(id)),
    conflicts,
    result: sortDivinationRecords([...records.values()]),
  };
}

export function caseRowId(row: unknown): string {
  const id = (row as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' ? id.trim() : '';
}

export function mergeUniqueArrayById(existing: readonly unknown[], incoming: readonly unknown[]): {
  merged: unknown[];
  invalid: boolean;
} {
  const seenIds = new Set(existing.map(caseRowId));
  const merged = [...existing];
  let invalid = false;
  for (const item of incoming) {
    const key = item && typeof item === 'object' ? caseRowId(item) : '';
    if (!key) {
      invalid = true;
    } else if (!seenIds.has(key)) {
      seenIds.add(key);
      merged.push(item);
    }
  }
  return { merged, invalid };
}

export function mergeArrayById(existing: readonly unknown[], incoming: readonly unknown[], maxLimit: number): {
  merged: unknown[];
  added: number;
  invalid: boolean;
} {
  const { merged, invalidRows, skippedCapacity, alreadyOverCapacity } = planArchiveMerge(existing, incoming, maxLimit);
  return { merged, added: Math.max(0, merged.length - existing.length), invalid: invalidRows || skippedCapacity > 0 || alreadyOverCapacity };
}

export function planArchiveMerge(existing: readonly unknown[], incoming: readonly unknown[], capacity: number) {
  const { merged, invalid: invalidRows } = mergeUniqueArrayById(existing, incoming);
  const limit = Math.max(existing.length, capacity);
  return {
    merged: merged.slice(0, limit), invalidRows,
    skippedCapacity: Math.max(0, merged.length - limit), alreadyOverCapacity: existing.length > capacity,
  };
}

export const BACKUP_FORMAT_TAG = 'mingyu-local-backup';
export const BACKUP_SCHEMA_VERSION = 1;

export interface FloorPlanBackupImage {
  profileId?: string;
  imageId: string;
  mime: string;
  base64: string;
}

export interface LocalDataBackupPayload {
  format: typeof BACKUP_FORMAT_TAG;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  historyWithoutOriginal?: number;
  floorPlanImages?: FloorPlanBackupImage[];
  floorPlanImagesMissing?: number;
  items: Record<string, string>;
}

export function parseAndValidateBackupPayload(rawText: string): { items: Record<string, unknown>; floorPlanImages?: unknown } {
  let backup: Record<string, unknown> | undefined;
  try {
    backup = asRecord(JSON.parse(rawText));
  } catch {
    throw new Error('备份文件格式无效，请选择正确的命语 JSON 备份文件。');
  }
  const items = asRecord(backup?.items);
  if (backup?.format !== BACKUP_FORMAT_TAG || !items) {
    throw new Error('这不是有效的命语本地备份文件，无法导入。');
  }
  const { schemaVersion, floorPlanImages } = backup;
  // 早期备份未写版本号，items 的字符串编码与 v1 一致。
  if (schemaVersion !== undefined && schemaVersion !== 0 && schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error('不支持此命语备份版本，无法导入。');
  }
  return { items, ...(floorPlanImages !== undefined ? { floorPlanImages } : {}) };
}

export function encodeBackupPayload(items: Record<string, string>): LocalDataBackupPayload {
  return { format: BACKUP_FORMAT_TAG, schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: new Date().toISOString(), items };
}

export function decodeDivinationHistory(raw: string | null, options?: { strict?: boolean }): NormalizedDivinationEntry[] {
  const parsed = parseJsonArray(raw);
  const rows = decodeHistoryRows(parsed ?? []);
  if (options?.strict && rows.length !== parsed?.length) {
    throw new Error('读取本地备份记录失败，请检查浏览器存储状态后重试。');
  }
  return rows;
}

export function decodeHistoryMetadata(rows: readonly DivinationRecord[]): DivinationRecord[] {
  return decodeRecordRows(rows, decodeDivinationRecord).map(({ meta }) => meta);
}

export function decodeHistoryRows(parsed: readonly unknown[]): NormalizedDivinationEntry[] {
  const rows = decodeRecordRows(parsed, decodeDivinationRecord);
  const replacements = new Map(rows.flatMap(({ meta, replaces }) =>
    replaces?.length ? [[meta.id, replaces] as const] : []));
  // 中间记录被写出镜像时，最终替换记录仍需屏蔽整条链。
  for (const row of rows) {
    if (!row.replaces?.some((id) => replacements.has(id))) continue;
    const ids = new Set(row.replaces);
    for (const id of ids) {
      for (const previousId of replacements.get(id) ?? []) ids.add(previousId);
    }
    ids.delete(row.meta.id);
    row.replaces = [...ids];
  }
  return rows;
}

export function historyReplacementIds(rows: readonly NormalizedDivinationEntry[]): Set<string> {
  return new Set(rows.flatMap(({ replaces }) => replaces ?? []));
}

export function encodeDivinationRecord(
  meta: DivinationRecord, result?: unknown, replaces?: string[],
): DivinationRecord & { replaces?: string[] } {
  return { ...meta, ...(result !== undefined ? { result } : {}), ...(replaces?.length ? { replaces } : {}) };
}

const originalResultVersions = new WeakMap<object, { id: string; updatedAt: string }>();

function originalResultIdentity(result: unknown): object | undefined {
  if (!result || typeof result !== 'object') return;
  const { data } = result as { data?: unknown };
  return data && typeof data === 'object' ? data : result;
}

export function rememberHistoryResultVersion(result: unknown, record: { id: string; updatedAt: string }): void {
  const identity = originalResultIdentity(result);
  if (identity) originalResultVersions.set(identity, record);
}

export function readHistoryResultVersion(result: unknown, id: string): string | undefined {
  const identity = originalResultIdentity(result);
  const record = identity && originalResultVersions.get(identity);
  return record?.id === id ? record.updatedAt : undefined;
}

export const RESULT_SNAPSHOT_STORAGE_KEY = 'mingyu.v2.activeResultSnapshot';

interface ResultSnapshotReference {
  recordId?: string;
  recordUpdatedAt?: string;
  caseId?: string;
  mode?: string;
}

export function pruneHistoryResultSnapshots(shouldRemove: (snapshot: ResultSnapshotReference) => boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const storage = window.sessionStorage;
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (!key || (key !== RESULT_SNAPSHOT_STORAGE_KEY && !key.startsWith(`${RESULT_SNAPSHOT_STORAGE_KEY}:`))) continue;
      try {
        const snapshot = JSON.parse(storage.getItem(key) ?? 'null') as ResultSnapshotReference | null;
        if ((snapshot?.recordId || snapshot?.caseId) && shouldRemove(snapshot)) storage.removeItem(key);
      } catch {}
    }
  } catch {}
}

