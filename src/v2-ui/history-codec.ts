import { SIXTY_CYCLE } from '../systems/ganzhi-foundation';
import { methodLabels, type Method } from '../method-meta';
import { isSynastryRelationship, type SynastryRelationship } from '../systems/focus-presets';
import type { ExtractedBirthTimeKind } from '../router-model/birth-extractor';
import type { LocationEntry } from '../systems/location';

type LocationResolverModule = {
  resolveLocationCoordinates: (province: string, city?: string, district?: string) => LocationEntry | null;
  searchLocations: (query: string, limit?: number) => LocationEntry[];
};

let loadedLocationModule: LocationResolverModule | null = null;
let locationLoadPromise: Promise<LocationResolverModule | null> | null = null;

export function ensureCaseLocationResolverLoaded(): Promise<LocationResolverModule | null> {
  if (loadedLocationModule) return Promise.resolve(loadedLocationModule);
  if (!locationLoadPromise) {
    locationLoadPromise = import('../systems/location')
      .then((mod) => {
        if (!mod?.resolveLocationCoordinates || !mod.searchLocations) return null;
        loadedLocationModule = {
          resolveLocationCoordinates: mod.resolveLocationCoordinates,
          searchLocations: mod.searchLocations,
        };
        return loadedLocationModule;
      })
      .catch(() => null)
      .then((mod) => {
        if (!mod) locationLoadPromise = null;
        return mod;
      });
  }
  return locationLoadPromise;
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

/**
 * 1:1 复刻 V1 十二时辰（早子时 0..晚子时 12）定义与显示区间。
 */
export const BIRTH_TIME_OPTIONS: readonly ShichenOption[] = Object.freeze([
  { index: 0, branch: '子', label: '早子时', range: '00:00-00:59', hour: 0, minute: 30 },
  { index: 1, branch: '丑', label: '丑时', range: '01:00-02:59', hour: 2, minute: 0 },
  { index: 2, branch: '寅', label: '寅时', range: '03:00-04:59', hour: 4, minute: 0 },
  { index: 3, branch: '卯', label: '卯时', range: '05:00-06:59', hour: 6, minute: 0 },
  { index: 4, branch: '辰', label: '辰时', range: '07:00-08:59', hour: 8, minute: 0 },
  { index: 5, branch: '巳', label: '巳时', range: '09:00-10:59', hour: 10, minute: 0 },
  { index: 6, branch: '午', label: '午时', range: '11:00-12:59', hour: 12, minute: 0 },
  { index: 7, branch: '未', label: '未时', range: '13:00-14:59', hour: 14, minute: 0 },
  { index: 8, branch: '申', label: '申时', range: '15:00-16:59', hour: 16, minute: 0 },
  { index: 9, branch: '酉', label: '酉时', range: '17:00-18:59', hour: 18, minute: 0 },
  { index: 10, branch: '戌', label: '戌时', range: '19:00-20:59', hour: 20, minute: 0 },
  { index: 11, branch: '亥', label: '亥时', range: '21:00-22:59', hour: 22, minute: 0 },
  { index: 12, branch: '子', label: '晚子时', range: '23:00-23:59', hour: 23, minute: 30 },
]);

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
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59 ||
    hour < 0 ||
    hour > 24
  ) {
    return -1;
  }
  if (hour === 24) return minute === 0 ? 12 : -1;
  if (hour === 23) return 12;
  if (hour === 0) return 0;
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
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const year = Number(obj.year);
      const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
      if (!Number.isInteger(year) || year < 1900 || year > 2199 || !summary) return null;
      return { year, summary };
    })
    .filter((item): item is CaseLifeEvent => item !== null)
    .slice(0, 30);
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
  const leftUpdated = caseTimestamp(left.updatedAt);
  const rightUpdated = caseTimestamp(right.updatedAt);
  const leftCreated = caseTimestamp(left.createdAt);
  const rightCreated = caseTimestamp(right.createdAt);
  const leftRecent = caseTimestamp(left.lastUsedAt) ?? leftUpdated ?? leftCreated ?? -Infinity;
  const rightRecent = caseTimestamp(right.lastUsedAt) ?? rightUpdated ?? rightCreated ?? -Infinity;
  return Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)) ||
    rightRecent - leftRecent ||
    (rightUpdated ?? -Infinity) - (leftUpdated ?? -Infinity) ||
    (rightCreated ?? -Infinity) - (leftCreated ?? -Infinity) ||
    (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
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
  let longitude = typeof draft.longitude === 'number' && Number.isFinite(draft.longitude) ? draft.longitude : undefined;
  let latitude = typeof draft.latitude === 'number' && Number.isFinite(draft.latitude) ? draft.latitude : undefined;
  let timezone = typeof draft.timezone === 'number' && Number.isFinite(draft.timezone) ? draft.timezone : undefined;
  let timeZoneId = typeof draft.timeZoneId === 'string' && draft.timeZoneId.trim() ? draft.timeZoneId.trim() : undefined;
  let provinceName = draft.provinceName?.trim() ?? '';
  let cityName = draft.cityName?.trim() ?? '';
  let districtName = draft.districtName?.trim() ?? '';

  const placeText = draft.birthPlace?.trim() ?? '';
  if (placeText && (longitude === undefined || latitude === undefined || (timezone === undefined && !timeZoneId) || !provinceName)) {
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

export function createDefaultPersonalCase(overrides: Partial<PersonalCase> = {}): PersonalCase {
  const now = new Date().toISOString();
  const calendar = (overrides.calendar ?? overrides.dateType) === 'lunar' ? 'lunar' : 'solar';
  const year = normalizeDigitString(overrides.year ?? '1990');
  const month = normalizeDigitString(overrides.month ?? '1');
  const day = normalizeDigitString(overrides.day ?? '1');
  const placeInfo = enrichPlaceCoordinates(overrides);

  const timeReverseBirthRange = decodeTimeReverseBirthRange(overrides.timeReverseBirthRange);
  const base: PersonalCase = {
    id: overrides.id || 'temporary',
    name: typeof overrides.name === 'string' ? overrides.name : '',
    gender: overrides.gender === 'female' ? 'female' : 'male',
    calendar,
    dateType: calendar,
    isLeapMonth: calendar === 'lunar' ? Boolean(overrides.isLeapMonth) : false,
    year,
    month,
    day,
    useTrueSolarTime: Boolean(overrides.useTrueSolarTime),
    timeIndex: overrides.timeIndex !== undefined ? normalizeTimeIndex(overrides.timeIndex) : 6,
    birthHour: normalizeDigitString(overrides.birthHour ?? ''),
    birthMinute: normalizeDigitString(overrides.birthMinute ?? ''),
    birthSecond: normalizeDigitString(overrides.birthSecond ?? ''),
    birthPlace: typeof overrides.birthPlace === 'string' ? overrides.birthPlace.trim() : '',
    provinceId: overrides.provinceId ?? placeInfo.provinceName,
    provinceName: placeInfo.provinceName,
    cityId: overrides.cityId ?? placeInfo.cityName,
    cityName: placeInfo.cityName,
    districtId: overrides.districtId ?? placeInfo.districtName,
    districtName: placeInfo.districtName,
    ...(placeInfo.longitude !== undefined ? { longitude: placeInfo.longitude } : {}),
    ...(placeInfo.latitude !== undefined ? { latitude: placeInfo.latitude } : {}),
    ...(placeInfo.timezone !== undefined ? { timezone: placeInfo.timezone } : {}),
    ...(placeInfo.timeZoneId ? { timeZoneId: placeInfo.timeZoneId } : {}),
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

  return base;
}

export function decodePersonalCase(raw: unknown, strict = false): PersonalCase | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  // 兼容 V1 PersonalHistoryRecord ({ id, name, gender, input: QueryInputState, ... })
  const inputObj =
    obj.input && typeof obj.input === 'object' ? (obj.input as Record<string, unknown>) : obj;

  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  if (!id) return null;
  if (strict && (hasInvalidCaseTimeZone(obj) ||
      (obj.timeReverseBirthRange !== undefined && !decodeTimeReverseBirthRange(obj.timeReverseBirthRange)))) return null;

  const rawLong = inputObj.longitude ?? inputObj.birthLongitude;
  const rawLat = inputObj.latitude ?? inputObj.birthLatitude;
  const longitude =
    rawLong !== '' && rawLong !== null && rawLong !== undefined && Number.isFinite(Number(rawLong))
      ? Number(rawLong)
      : undefined;
  const latitude =
    rawLat !== '' && rawLat !== null && rawLat !== undefined && Number.isFinite(Number(rawLat))
      ? Number(rawLat)
      : undefined;

  const reverseSources = readCaseReverseSources(obj, inputObj).map(decodeBaziReverseSource);
  if (strict && reverseSources.some((source) => source === null)) return null;
  const reverseSource = reverseSources.find((source) => source !== null) ?? null;

  let date = [inputObj.year, inputObj.month, inputObj.day];
  // Some V1 four-pillar cases saved their civil date only in the reverse interval.
  const legacyReverseOnly = reverseSource && date.every((part) => part == null || part === '');
  if (legacyReverseOnly) date = reverseSource.intervalStart.slice(0, 10).split('-');
  const calendar =
    !legacyReverseOnly && (inputObj.calendar === 'lunar' || inputObj.dateType === 'lunar') ? 'lunar' : 'solar';

  if (strict && !date.every((part) => typeof part === 'number'
    ? Number.isInteger(part)
    : typeof part === 'string' && /^\d+$/.test(part.trim()))) return null;

  const createdAt = typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : undefined;
  const updatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : undefined;
  const oldest = '1970-01-01T00:00:00.000Z';
  return createDefaultPersonalCase({
    id,
    name: typeof obj.name === 'string' ? obj.name : typeof inputObj.name === 'string' ? inputObj.name : '',
    gender: obj.gender === 'female' || inputObj.gender === 'female' ? 'female' : 'male',
    calendar,
    dateType: calendar,
    isLeapMonth: Boolean(inputObj.isLeapMonth),
    year: normalizeDigitString(date[0]),
    month: normalizeDigitString(date[1]),
    day: normalizeDigitString(date[2]),
    useTrueSolarTime: Boolean(inputObj.useTrueSolarTime),
    timeIndex: normalizeTimeIndex(inputObj.timeIndex),
    ...(inputObj.birthTimeKind === 'exact' || inputObj.birthTimeKind === 'candidate-midpoint' || inputObj.birthTimeKind === 'range' || inputObj.birthTimeKind === 'unknown' || inputObj.birthTimeKind === 'invalid'
      ? { birthTimeKind: inputObj.birthTimeKind }
      : {}),
    birthHour: normalizeDigitString(inputObj.birthHour),
    birthMinute: normalizeDigitString(inputObj.birthMinute),
    birthSecond: normalizeDigitString(inputObj.birthSecond),
    birthPlace: typeof inputObj.birthPlace === 'string' ? inputObj.birthPlace : '',
    provinceId: typeof inputObj.provinceId === 'string' ? inputObj.provinceId : undefined,
    provinceName: typeof inputObj.provinceName === 'string' ? inputObj.provinceName : undefined,
    cityId: typeof inputObj.cityId === 'string' ? inputObj.cityId : undefined,
    cityName: typeof inputObj.cityName === 'string' ? inputObj.cityName : undefined,
    districtId: typeof inputObj.districtId === 'string' ? inputObj.districtId : undefined,
    districtName: typeof inputObj.districtName === 'string' ? inputObj.districtName : undefined,
    longitude,
    latitude,
    timezone: typeof inputObj.timezone === 'number' ? inputObj.timezone : undefined,
    timeZoneId: typeof inputObj.timeZoneId === 'string' ? inputObj.timeZoneId : undefined,
    pinned: Boolean(obj.pinned),
    generatedName: Boolean(obj.generatedName),
    reverseSource,
    timeReverseBirthRange: decodeTimeReverseBirthRange(obj.timeReverseBirthRange),
    workspaceSource: typeof obj.workspaceSource === 'string' ? obj.workspaceSource : undefined,
    ...(Array.isArray(obj.lifeEvents) ? { lifeEvents: normalizeCaseLifeEvents(obj.lifeEvents) } : {}),
    createdAt: createdAt ?? updatedAt ?? oldest,
    updatedAt: updatedAt ?? createdAt ?? oldest,
    lastUsedAt: typeof obj.lastUsedAt === 'string' ? obj.lastUsedAt : undefined,
  });
}

export function decodeHistoryInput(input: unknown): Record<string, unknown> {
  try {
    const value: unknown = typeof input === 'string' ? JSON.parse(input) : input;
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {}
  return {};
}

export function decodeCompatibilityRecord(raw: unknown, strict = false): CompatibilityRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id.trim()) return null;
  try {
    const person1 = decodePersonalCase(record.person1, strict);
    const person2 = decodePersonalCase(record.person2, strict);
    if (!person1 || !person2) return null;
    person1.isTemporary = (record.person1 as Partial<PersonalCase>).isTemporary === true;
    person2.isTemporary = (record.person2 as Partial<PersonalCase>).isTemporary === true;
    const saved = decodeHistoryInput(record.inputJson);
    const relationship = typeof record.relationship === 'string' && isSynastryRelationship(record.relationship) ? record.relationship
      : typeof saved.relationship === 'string' && isSynastryRelationship(saved.relationship) ? saved.relationship : undefined;
    const createdAt = typeof record.createdAt === 'string' ? record.createdAt : '';
    return {
      id: record.id,
      type: 'compatibility',
      name: typeof record.name === 'string' ? record.name : `${person1.name} 和 ${person2.name}`,
      primaryName: typeof record.primaryName === 'string' ? record.primaryName : person1.name,
      partnerName: typeof record.partnerName === 'string' ? record.partnerName : person2.name,
      person1,
      person2,
      method: typeof record.method === 'string' ? record.method : 'bazi-synastry',
      question: typeof record.question === 'string' ? record.question : undefined,
      inputJson: typeof record.inputJson === 'string' ? record.inputJson : undefined,
      relationship,
      result: record.result,
      pinned: Boolean(record.pinned),
      createdAt,
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : createdAt,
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
  if (!item || typeof item !== 'object') return null;
  const rec = item as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id || typeof rec.method !== 'string' || !rec.method) return null;

  const createdAt = typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString();
  const updatedAt = typeof rec.updatedAt === 'string' ? rec.updatedAt : createdAt;
  const method = rec.method;
  const methodLabel =
    typeof rec.methodLabel === 'string' && rec.methodLabel
      ? rec.methodLabel
      : (methodLabels as Record<string, string>)[method] ?? method;
  const summaryTitle =
    (typeof rec.summaryTitle === 'string' && rec.summaryTitle.trim() ? rec.summaryTitle.trim() : undefined) ??
    extractSummaryTitleFromResult(rec.fullResult) ?? extractSummaryTitleFromResult(rec.result);
  const fullResult = hasRenderableDivinationResult(rec.fullResult) ? rec.fullResult
    : hasRenderableDivinationResult(rec.result) ? rec.result : undefined;

  const meta: DivinationRecord = {
    id: rec.id,
    type: rec.type === 'instant' ? 'instant' : 'divination',
    method,
    methodLabel,
    ...(typeof rec.requestedMethod === 'string' ? { requestedMethod: rec.requestedMethod } : {}),
    question: typeof rec.question === 'string' && rec.question.trim() ? rec.question.trim() : '综合排盘分析',
    ...(summaryTitle ? { summaryTitle } : {}),
    ...(typeof rec.supplementaryInfo === 'string' ? { supplementaryInfo: rec.supplementaryInfo } : {}),
    ...(typeof rec.caseId === 'string' ? { caseId: rec.caseId } : {}),
    ...(typeof rec.caseName === 'string' ? { caseName: rec.caseName } : {}),
    ...(typeof rec.instantType === 'string'
      ? { instantType: rec.instantType as DivinationRecord['instantType'] }
      : {}),
    ...(rec.timeStandard === 'true-solar' || rec.timeStandard === 'beijing'
      ? { timeStandard: rec.timeStandard }
      : {}),
    inputJson: typeof rec.inputJson === 'string' ? rec.inputJson : '{}',
    ...(rec.promptOptions !== undefined ? { promptOptions: rec.promptOptions } : {}),
    ...(rec.independentDraw === true ? { independentDraw: true } : {}),
    pinned: Boolean(rec.pinned),
    createdAt,
    updatedAt,
  };

  return {
    meta,
    ...(fullResult !== undefined ? { fullResult } : {}),
    ...(Array.isArray(rec.replaces) ? { replaces: rec.replaces.filter((id): id is string => typeof id === 'string') } : {}),
    ...(rec.mirrored === true ? { mirrored: true as const } : {}),
    ...(rec.localOnly === true ? { localOnly: true as const } : {}),
  };
}

export function sortDivinationRecords(records: readonly DivinationRecord[]): DivinationRecord[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function canonicalHistoryInput(inputJson: string): string | undefined {
  const input = decodeHistoryInput(inputJson);
  if (!Object.keys(input).length) return undefined;

  return JSON.stringify(input, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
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
    if (previous && !backfill && !markIndependent) continue;
    if (previous && !matchesHistoryIdentity(previous, meta)) {
      conflicts++;
      continue;
    }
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


export function parseJsonArray(raw: string | null): unknown[] | null {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function mergeUniqueArrayById(existing: readonly unknown[], incoming: readonly unknown[]): {
  merged: unknown[];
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

  return { merged, invalid };
}

export function mergeArrayById(existing: readonly unknown[], incoming: readonly unknown[], maxLimit: number): {
  merged: unknown[];
  added: number;
  invalid: boolean;
} {
  const { merged, invalid } = mergeUniqueArrayById(existing, incoming);
  const retained = merged.slice(0, Math.max(existing.length, maxLimit));
  return { merged: retained, added: Math.max(0, retained.length - existing.length), invalid: invalid || merged.length > maxLimit };
}

export const BACKUP_FORMAT_TAG = 'mingyu-local-backup';
export const BACKUP_SCHEMA_VERSION = 1;

export interface LocalDataBackupPayload {
  format: typeof BACKUP_FORMAT_TAG;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  items: Record<string, string>;
}

export function parseAndValidateBackupPayload(rawText: string): { items: Record<string, unknown> } {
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

  const { items, schemaVersion } = parsed as { items: Record<string, unknown>; schemaVersion?: unknown };
  // 早期备份未写版本号，items 的字符串编码与 v1 一致。
  if (schemaVersion !== undefined && schemaVersion !== 0 && schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error('不支持此命语备份版本，无法导入。');
  }
  return { items };
}


export function encodeBackupPayload(items: Record<string, string>): LocalDataBackupPayload {
  return { format: BACKUP_FORMAT_TAG, schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: new Date().toISOString(), items };
}

export function decodeDivinationHistory(raw: string | null): NormalizedDivinationEntry[] {
  const rows = (parseJsonArray(raw) ?? []).flatMap((row) => decodeDivinationRecord(row) ?? []);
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

