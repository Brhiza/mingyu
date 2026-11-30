import { toast } from '../components/ui/toast';
import type { SynastryRelationship } from '../systems/focus-presets';
import type { ExtractedBirthTimeKind } from '../router-model/birth-extractor';
import { methodLabels, type Method } from '../method-meta';
import type { LocationEntry } from '../systems/location';
import {
  deleteHistoryRecordsFromDb,
  getAllHistoryResultsFromDb,
  getHistoryResultFromDb,
  isIndexedDbAvailable,
  updateHistoryBatchInDb,
  readAllHistoryRecordsFromDb,
} from './history-db';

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
        loadedLocationModule = {
          resolveLocationCoordinates: mod.resolveLocationCoordinates,
          searchLocations: mod.searchLocations,
        };
        return loadedLocationModule;
      })
      .catch(() => null);
  }
  return locationLoadPromise;
}

export const CASES_STORE_EVENT = 'mingyu:v2:cases-store';
export const HISTORY_RECORDS_EVENT = 'mingyu:history-records';

const PERSONAL_CASES_STORAGE_KEY = 'mingyu.v2.personal.cases';
const ACTIVE_CASE_ID_STORAGE_KEY = 'mingyu.v2.activeCaseId';
const TEMPORARY_CASE_STORAGE_KEY = 'mingyu.v2.temporary.case';
const DIVINATION_RECORDS_STORAGE_KEY = 'mingyu.v2.history.records';
const COMPATIBILITY_RECORDS_STORAGE_KEY = 'mingyu.v2.compatibility.records';

const MAX_PERSONAL_CASES = 200;
const MAX_COMPATIBILITY_RECORDS = 100;
export const MAX_DIVINATION_RECORDS = 5000;
const LOCAL_STORAGE_HISTORY_MIRROR_LIMIT = 30;
const HISTORY_RESULT_MEM_CACHE_LIMIT = 40;
const DEFAULT_CASE_NAME = '案例';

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
  birthTimeKind?: ExtractedBirthTimeKind;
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
  workspaceSource?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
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
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CaseSortMode = 'recent' | 'name' | 'birth';

function readStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function emitStoreChange(): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new Event(CASES_STORE_EVENT));
  window.dispatchEvent(new Event(HISTORY_RECORDS_EVENT));
}

function generateId(prefix = 'case'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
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
    return `${hh}:${mm}`;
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
        if (!timeZoneId && resolved.timeZoneId) timeZoneId = resolved.timeZoneId;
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
    ...(overrides.birthTimeKind ? { birthTimeKind: overrides.birthTimeKind } : {}),
    birthText: overrides.birthText || buildBirthText({ year, month, day }),
    reverseSource: overrides.reverseSource ?? null,
    ...(overrides.workspaceSource ? { workspaceSource: overrides.workspaceSource } : {}),
    ...(overrides.lifeEvents?.length ? { lifeEvents: normalizeCaseLifeEvents(overrides.lifeEvents) } : {}),
    createdAt: overrides.createdAt || now,
    updatedAt: overrides.updatedAt || now,
    ...(overrides.lastUsedAt ? { lastUsedAt: overrides.lastUsedAt } : {}),
  };

  return base;
}

function normalizeStoredPersonalCase(raw: unknown): PersonalCase | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  // 兼容 V1 PersonalHistoryRecord ({ id, name, gender, input: QueryInputState, ... })
  const inputObj =
    obj.input && typeof obj.input === 'object' ? (obj.input as Record<string, unknown>) : obj;

  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  if (!id) return null;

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

  let reverseSource: BaziReverseSource | null = null;
  if (obj.reverseSource && typeof obj.reverseSource === 'object') {
    reverseSource = obj.reverseSource as BaziReverseSource;
  } else if (typeof inputObj.birthReverseSource === 'string' && inputObj.birthReverseSource.trim()) {
    try {
      const parsed = JSON.parse(inputObj.birthReverseSource);
      if (parsed && typeof parsed === 'object' && parsed.pillars) {
        reverseSource = parsed as BaziReverseSource;
      }
    } catch {
      reverseSource = null;
    }
  }

  const calendar =
    inputObj.calendar === 'lunar' || inputObj.dateType === 'lunar' ? 'lunar' : 'solar';

  return createDefaultPersonalCase({
    id,
    name: typeof obj.name === 'string' ? obj.name : typeof inputObj.name === 'string' ? inputObj.name : '',
    gender: obj.gender === 'female' || inputObj.gender === 'female' ? 'female' : 'male',
    calendar,
    dateType: calendar,
    isLeapMonth: Boolean(inputObj.isLeapMonth),
    year: normalizeDigitString(inputObj.year),
    month: normalizeDigitString(inputObj.month),
    day: normalizeDigitString(inputObj.day),
    useTrueSolarTime: Boolean(inputObj.useTrueSolarTime),
    timeIndex: normalizeTimeIndex(inputObj.timeIndex),
    ...(inputObj.birthTimeKind === 'exact' || inputObj.birthTimeKind === 'range' || inputObj.birthTimeKind === 'unknown' || inputObj.birthTimeKind === 'invalid'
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
    workspaceSource: typeof obj.workspaceSource === 'string' ? obj.workspaceSource : undefined,
    ...(Array.isArray(obj.lifeEvents) ? { lifeEvents: normalizeCaseLifeEvents(obj.lifeEvents) } : {}),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
    lastUsedAt: typeof obj.lastUsedAt === 'string' ? obj.lastUsedAt : undefined,
  });
}

export function sortPersonalCases(
  records: readonly PersonalCase[],
  mode: CaseSortMode = 'recent',
): PersonalCase[] {
  return [...records].sort((left, right) => {
    if (Boolean(left.pinned) !== Boolean(right.pinned)) return left.pinned ? -1 : 1;
    if (mode === 'name') {
      return left.name.localeCompare(right.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
    }
    if (mode === 'birth') {
      const leftDate = Number(left.year) * 10000 + Number(left.month) * 100 + Number(left.day);
      const rightDate = Number(right.year) * 10000 + Number(right.month) * 100 + Number(right.day);
      return rightDate - leftDate;
    }
    const leftTime = left.lastUsedAt ?? left.updatedAt;
    const rightTime = right.lastUsedAt ?? right.updatedAt;
    return rightTime.localeCompare(leftTime);
  });
}

export function loadPersonalCases(): PersonalCase[] {
  const raw = readStorage(PERSONAL_CASES_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalized = parsed
      .map(normalizeStoredPersonalCase)
      .filter((item): item is PersonalCase => item !== null && Boolean(item.year && item.month && item.day));
    return sortPersonalCases(normalized, 'recent');
  } catch {
    return [];
  }
}

function persistPersonalCases(cases: readonly PersonalCase[]): boolean {
  const trimmed = cases.slice(0, MAX_PERSONAL_CASES);
  const ok = writeStorage(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(trimmed));
  if (ok) emitStoreChange();
  return ok;
}

export function getPersonalCaseById(id: string | null | undefined): PersonalCase | null {
  if (!id || id === 'temporary') return null;
  return loadPersonalCases().find((item) => item.id === id) ?? null;
}

/**
 * 读取当前选中的档案 ID；null 表示「临时档案」。
 */
export function getActiveCaseId(): string | null {
  const stored = readStorage(ACTIVE_CASE_ID_STORAGE_KEY);
  if (!stored || stored === 'temporary') return null;
  const exists = loadPersonalCases().some((item) => item.id === stored);
  return exists ? stored : null;
}

/**
 * 切换「临时档案」(null) 与已保存命例档案。
 */
export function setActiveCaseId(caseId: string | null): PersonalCase {
  if (!caseId || caseId === 'temporary') {
    removeStorage(ACTIVE_CASE_ID_STORAGE_KEY);
    emitStoreChange();
    return loadTemporaryCase();
  }
  const cases = loadPersonalCases();
  const target = cases.find((item) => item.id === caseId);
  if (!target) {
    removeStorage(ACTIVE_CASE_ID_STORAGE_KEY);
    emitStoreChange();
    return loadTemporaryCase();
  }
  const now = new Date().toISOString();
  const updated = cases.map((item) => (item.id === caseId ? { ...item, lastUsedAt: now } : item));
  writeStorage(ACTIVE_CASE_ID_STORAGE_KEY, caseId);
  persistPersonalCases(updated);
  return { ...target, lastUsedAt: now };
}

export function loadTemporaryCase(): PersonalCase {
  const raw = readStorage(TEMPORARY_CASE_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = normalizeStoredPersonalCase(JSON.parse(raw));
      if (parsed) return { ...parsed, id: 'temporary', isTemporary: true };
    } catch {
      // ignore
    }
  }
  return createDefaultPersonalCase({ id: 'temporary', isTemporary: true });
}

export function saveTemporaryCase(draft: Partial<PersonalCase>): PersonalCase {
  const normalized = createDefaultPersonalCase({
    ...loadTemporaryCase(),
    ...draft,
    id: 'temporary',
    isTemporary: true,
    updatedAt: new Date().toISOString(),
  });
  writeStorage(TEMPORARY_CASE_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export function getActiveOrTemporaryCase(): PersonalCase {
  const activeId = getActiveCaseId();
  if (activeId) {
    const found = getPersonalCaseById(activeId);
    if (found) return found;
  }
  return loadTemporaryCase();
}

function resolveAvailableCaseName(existingCases: readonly PersonalCase[]): string {
  const used = new Set(existingCases.map((item) => item.name.trim().toLowerCase()));
  if (!used.has(DEFAULT_CASE_NAME.toLowerCase())) return DEFAULT_CASE_NAME;
  let index = 2;
  while (used.has(`${DEFAULT_CASE_NAME}${index}`.toLowerCase())) {
    index += 1;
  }
  return `${DEFAULT_CASE_NAME}${index}`;
}

function isSamePersonalCaseIdentity(a: PersonalCase, name: string, draft: PersonalCase): boolean {
  return (
    a.name.trim().toLowerCase() === name.trim().toLowerCase() &&
    a.gender === draft.gender &&
    a.calendar === draft.calendar &&
    a.year === draft.year &&
    a.month === draft.month &&
    a.day === draft.day
  );
}

/**
 * 新增或编辑个人命例档案（保存后自动设为当前激活案例）。
 */
export function upsertPersonalCase(
  input: Partial<PersonalCase>,
  existingId?: string | null,
): PersonalCase {
  const cases = loadPersonalCases();
  const targetId = existingId && existingId !== 'temporary' ? existingId : undefined;
  const existing = targetId ? cases.find((item) => item.id === targetId) : undefined;

  const explicitName = (input.name ?? existing?.name ?? '').trim();
  const generatedName = !explicitName;
  const finalName = explicitName || existing?.name || resolveAvailableCaseName(cases);
  const now = new Date().toISOString();

  const candidate = createDefaultPersonalCase({
    ...existing,
    ...input,
    name: finalName,
    generatedName,
    isTemporary: false,
    updatedAt: now,
    lastUsedAt: now,
  });

  const duplicate =
    existing ?? cases.find((item) => isSamePersonalCaseIdentity(item, finalName, candidate));

  const id = duplicate?.id ?? (targetId || generateId('case'));
  const saved: PersonalCase = {
    ...candidate,
    id,
    createdAt: duplicate?.createdAt ?? now,
    pinned: input.pinned !== undefined ? Boolean(input.pinned) : Boolean(duplicate?.pinned),
    birthText: buildBirthText(candidate),
  };

  const next = [
    saved,
    ...cases.filter((item) => item.id !== id && !isSamePersonalCaseIdentity(item, finalName, saved)),
  ];
  persistPersonalCases(next);
  writeStorage(ACTIVE_CASE_ID_STORAGE_KEY, saved.id);
  emitStoreChange();
  return saved;
}

export function togglePersonalCasePin(id: string): PersonalCase[] {
  const cases = loadPersonalCases();
  const next = cases.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item));
  persistPersonalCases(next);
  return sortPersonalCases(next, 'recent');
}

export function deletePersonalCase(id: string): PersonalCase[] {
  const cases = loadPersonalCases();
  const next = cases.filter((item) => item.id !== id);
  if (getActiveCaseId() === id) {
    removeStorage(ACTIVE_CASE_ID_STORAGE_KEY);
  }
  persistPersonalCases(next);
  return next;
}

// ==================== 双人合盘历史管理 ====================

export function loadCompatibilityRecords(): CompatibilityRecord[] {
  const raw = readStorage(COMPATIBILITY_RECORDS_STORAGE_KEY);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is CompatibilityRecord =>
            Boolean(item && typeof item === 'object' && typeof (item as CompatibilityRecord).id === 'string'),
        );
      }
    } catch {
      // ignore
    }
  }
  return [];
}

function persistCompatibilityRecords(records: readonly CompatibilityRecord[]): void {
  writeStorage(
    COMPATIBILITY_RECORDS_STORAGE_KEY,
    JSON.stringify(records.slice(0, MAX_COMPATIBILITY_RECORDS)),
  );
  emitStoreChange();
}

export function upsertCompatibilityRecord(
  person1Draft: Partial<PersonalCase>,
  person2Draft: Partial<PersonalCase>,
  options: {
    method?: string;
    question?: string;
    inputJson?: string;
    relationship?: SynastryRelationship;
    result?: unknown;
  } = {},
): CompatibilityRecord {
  const records = loadCompatibilityRecords();
  const p1 = createDefaultPersonalCase({
    ...person1Draft,
    name: person1Draft.name?.trim() || '命主一',
  });
  const p2 = createDefaultPersonalCase({
    ...person2Draft,
    name: person2Draft.name?.trim() || '命主二',
  });
  const id = [
    p1.name.toLowerCase(),
    p2.name.toLowerCase(),
    p1.gender,
    p2.gender,
    p1.year,
    p1.month,
    p1.day,
    p2.year,
    p2.month,
    p2.day,
  ].join('|');
  const existing = records.find((item) => item.id === id);
  const now = new Date().toISOString();
  const record: CompatibilityRecord = {
    id,
    type: 'compatibility',
    name: `${p1.name} 和 ${p2.name}`,
    primaryName: p1.name,
    partnerName: p2.name,
    person1: p1,
    person2: p2,
    method: options.method || existing?.method || 'bazi-synastry',
    question: options.question ?? existing?.question,
    inputJson: options.inputJson ?? existing?.inputJson,
    relationship: options.relationship ?? existing?.relationship,
    result: options.result ?? existing?.result,
    pinned: Boolean(existing?.pinned),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const next = [record, ...records.filter((item) => item.id !== id)].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  persistCompatibilityRecords(next);
  return record;
}

export function deleteCompatibilityRecord(id: string): CompatibilityRecord[] {
  const next = loadCompatibilityRecords().filter((item) => item.id !== id);
  persistCompatibilityRecords(next);
  return next;
}

// ==================== 占问历史记录管理 ====================

export function extractSummaryTitleFromResult(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  const raw = (result as { summary?: { title?: unknown } }).summary?.title;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

export function hasRenderableDivinationResult(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const candidate = result as { data?: unknown; prompt?: { text?: unknown } };
  if (candidate.data != null) return true;
  return typeof candidate.prompt?.text === 'string' && candidate.prompt.text.trim().length > 0;
}

interface NormalizedDivinationEntry {
  meta: DivinationRecord;
  fullResult?: unknown;
  replaces?: string[];
}

function normalizeRawDivinationRecord(item: unknown): NormalizedDivinationEntry | null {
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
    extractSummaryTitleFromResult(rec.result);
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
    pinned: Boolean(rec.pinned),
    createdAt,
    updatedAt,
  };

  return {
    meta,
    ...(fullResult !== undefined ? { fullResult } : {}),
    ...(Array.isArray(rec.replaces) ? { replaces: rec.replaces.filter((id): id is string => typeof id === 'string') } : {}),
  };
}

function sortDivinationRecords(records: readonly DivinationRecord[]): DivinationRecord[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function readDivinationRecordsFromLocalStorageRaw(): NormalizedDivinationEntry[] {
  const raw = readStorage(DIVINATION_RECORDS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: NormalizedDivinationEntry[] = [];
    for (const item of parsed) {
      const normalized = normalizeRawDivinationRecord(item);
      if (normalized) entries.push(normalized);
    }
    return entries;
  } catch {
    return [];
  }
}

let divinationRecordsCache: DivinationRecord[] | null = null;
const divinationResultMemCache = new Map<string, unknown>();
let historyHydratePromise: Promise<DivinationRecord[]> | null = null;
let historyHydrated = false;
let historySaveQueue = Promise.resolve();

function cacheDivinationResultInMemory(id: string, result: unknown): void {
  if (!hasRenderableDivinationResult(result)) return;
  if (divinationResultMemCache.has(id)) {
    divinationResultMemCache.delete(id);
  }
  divinationResultMemCache.set(id, result);
  while (divinationResultMemCache.size > HISTORY_RESULT_MEM_CACHE_LIMIT) {
    const oldestKey = divinationResultMemCache.keys().next().value;
    if (typeof oldestKey === 'string') {
      divinationResultMemCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

function mergeHistoryFallbacks(records: readonly DivinationRecord[], local: readonly NormalizedDivinationEntry[]) {
  const merged = new Map(records.map((record) => [record.id, record]));
  for (const { meta, fullResult, replaces } of local) {
    if (fullResult === undefined) continue;
    const existing = merged.get(meta.id);
    if (existing && existing.updatedAt > meta.updatedAt) continue;
    for (const id of replaces ?? []) merged.delete(id);
    merged.set(meta.id, meta);
  }
  return merged;
}

function writeLocalStorageHistoryMirror(
  records: readonly DivinationRecord[],
  fallback?: NormalizedDivinationEntry,
  committedId?: string,
): boolean {
  const local = new Map(readDivinationRecordsFromLocalStorageRaw().map((entry) => [entry.meta.id, entry]));
  return writeHistoryToLocalStorage(records.flatMap((meta, index) => {
    const entry = meta.id === fallback?.meta.id ? fallback : local.get(meta.id);
    if (meta.id !== committedId && entry?.fullResult !== undefined && entry.meta.updatedAt >= meta.updatedAt) {
      return [{ ...meta, fullResult: entry.fullResult, replaces: entry.replaces }];
    }
    return index < LOCAL_STORAGE_HISTORY_MIRROR_LIMIT ? [meta] : [];
  }));
}

function recordsSignatureChanged(prev: readonly DivinationRecord[] | null, next: readonly DivinationRecord[]): boolean {
  if (!prev) return next.length > 0;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i]!;
    const b = next[i]!;
    if (a.id !== b.id || a.updatedAt !== b.updatedAt || a.summaryTitle !== b.summaryTitle || a.question !== b.question) {
      return true;
    }
  }
  return false;
}

/**
 * 异步打开 IndexedDB 并加载 V2 占卜历史记录；
 * 若运行环境不支持 IndexedDB（如 Node 单测或受限沙盒），安全退回 localStorage。
 */
export async function ensureDivinationHistoryReady(): Promise<DivinationRecord[]> {
  if (!isIndexedDbAvailable()) {
    const ls = readDivinationRecordsFromLocalStorageRaw();
    const list = sortDivinationRecords(ls.map((e) => e.meta)).slice(0, MAX_DIVINATION_RECORDS);
    divinationRecordsCache = list;
    return list;
  }

  if (historyHydrated && divinationRecordsCache) {
    return divinationRecordsCache;
  }

  if (!historyHydratePromise) {
    historyHydratePromise = (async () => {
      const dbRecords = await readAllHistoryRecordsFromDb<DivinationRecord>();
      const ls = readDivinationRecordsFromLocalStorageRaw();

      if (dbRecords === null) {
        const fallback = sortDivinationRecords(ls.map((e) => e.meta)).slice(0, MAX_DIVINATION_RECORDS);
        const prev = divinationRecordsCache;
        divinationRecordsCache = fallback;
        if (recordsSignatureChanged(prev, fallback)) emitStoreChange();
        return fallback;
      }

      const mergedMap = mergeHistoryFallbacks(
        dbRecords.flatMap((row) => normalizeRawDivinationRecord(row)?.meta ?? []), ls,
      );

      const sorted = sortDivinationRecords(Array.from(mergedMap.values()));
      const finalList = sorted.slice(0, MAX_DIVINATION_RECORDS);
      const excessIds = sorted.slice(MAX_DIVINATION_RECORDS).map((r) => r.id);

      if (excessIds.length > 0) {
        await deleteHistoryRecordsFromDb(excessIds);
      }

      const mirrorTarget = finalList.slice(0, LOCAL_STORAGE_HISTORY_MIRROR_LIMIT);
      const currentMirror = ls.slice(0, LOCAL_STORAGE_HISTORY_MIRROR_LIMIT).map((e) => e.meta);
      if (
        ls.length > LOCAL_STORAGE_HISTORY_MIRROR_LIMIT ||
        recordsSignatureChanged(currentMirror, mirrorTarget)
      ) {
        writeLocalStorageHistoryMirror(finalList);
      }

      const prev = divinationRecordsCache;
      divinationRecordsCache = finalList;
      historyHydrated = true;

      if (recordsSignatureChanged(prev, finalList)) {
        emitStoreChange();
      }
      return finalList;
    })().finally(() => {
      if (!historyHydrated) {
        historyHydratePromise = null;
      }
    });
  }

  return historyHydratePromise;
}

if (typeof window !== 'undefined' && isIndexedDbAvailable()) {
  window.addEventListener('storage', (e) => {
    if (e.key === DIVINATION_RECORDS_STORAGE_KEY || e.key === null) {
      historyHydrated = false;
      historyHydratePromise = null;
      divinationResultMemCache.clear();
      void ensureDivinationHistoryReady();
    }
  });
}

export function loadDivinationRecords(): DivinationRecord[] {
  if (!isIndexedDbAvailable()) {
    const ls = readDivinationRecordsFromLocalStorageRaw();
    return sortDivinationRecords(
      ls.map((e) => (e.fullResult !== undefined ? { ...e.meta, result: e.fullResult } : e.meta)),
    ).slice(0, MAX_DIVINATION_RECORDS);
  }

  if (divinationRecordsCache === null) {
    const ls = readDivinationRecordsFromLocalStorageRaw();
    divinationRecordsCache = sortDivinationRecords(ls.map((e) => e.meta)).slice(0, MAX_DIVINATION_RECORDS);
    void ensureDivinationHistoryReady();
  }
  return divinationRecordsCache;
}

export async function loadDivinationRecordResult(id: string): Promise<unknown | undefined> {
  if (!id) return undefined;
  const local = readDivinationRecordsFromLocalStorageRaw().find((entry) => entry.meta.id === id);
  if (isIndexedDbAvailable()) {
    const cached = divinationResultMemCache.get(id);
    if (cached !== undefined) return cached;
    const records = await ensureDivinationHistoryReady();
    if (local?.fullResult !== undefined) {
      const current = records.find((record) => record.id === id);
      if (!current || current.updatedAt <= local.meta.updatedAt) return local.fullResult;
    }
    const fromDb = await getHistoryResultFromDb(id);
    if (fromDb !== undefined) {
      cacheDivinationResultInMemory(id, fromDb);
      return fromDb;
    }
  }
  return local?.fullResult;
}

function writeHistoryToLocalStorage(records: readonly unknown[]): boolean {
  try {
    return writeStorage(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    return false;
  }
}

type DivinationSaveEntry = Omit<DivinationRecord, 'id' | 'createdAt' | 'updatedAt' | 'methodLabel' | 'type'> & {
  id?: string;
  type?: 'divination' | 'instant';
  methodLabel?: string;
};

export function saveDivinationRecord(entry: DivinationSaveEntry): Promise<DivinationRecord | null> {
  const save = historySaveQueue.then(() => commitDivinationRecord(entry)).catch(() => {
    toast.error('占卜历史未保存，浏览器存储写入失败。');
    return null;
  });
  historySaveQueue = save.then(() => {});
  return save;
}

async function commitDivinationRecord(entry: DivinationSaveEntry): Promise<DivinationRecord> {
  const hasDb = isIndexedDbAvailable();
  const records = await ensureDivinationHistoryReady();
  const now = new Date().toISOString();
  const activeCase = entry.caseId
    ? getPersonalCaseById(entry.caseId)
    : getActiveCaseId()
      ? getPersonalCaseById(getActiveCaseId())
      : null;
  const methodLabel =
    entry.methodLabel ||
    (methodLabels as Record<string, string>)[entry.method] ||
    String(entry.method);
  const cleanQuestion = entry.question?.trim() || `${methodLabel}排盘`;
  const targetId = entry.id || generateId('rec');
  const summaryTitle =
    (typeof entry.summaryTitle === 'string' && entry.summaryTitle.trim() ? entry.summaryTitle.trim() : undefined) ??
    extractSummaryTitleFromResult(entry.result);
  const fullResult = hasRenderableDivinationResult(entry.result) ? entry.result : undefined;

  const matchesTarget = (item: DivinationRecord) =>
    item.id === targetId ||
    (item.method === entry.method && item.question === cleanQuestion && item.inputJson === entry.inputJson);

  function plan(records: DivinationRecord[]) {
    const replaced = records.filter(matchesTarget);
    const deduped = records.filter((item) => !matchesTarget(item));
    const preservedCreatedAt =
      records.find((item) => item.id === targetId)?.createdAt ?? replaced[0]?.createdAt ?? now;

    const meta: DivinationRecord = {
      id: targetId,
      type: entry.type ?? (entry.method === 'instant' ? 'instant' : 'divination'),
      method: entry.method,
      methodLabel,
      ...(entry.requestedMethod ? { requestedMethod: entry.requestedMethod } : {}),
      question: cleanQuestion,
      ...(summaryTitle ? { summaryTitle } : {}),
      ...(entry.supplementaryInfo ? { supplementaryInfo: entry.supplementaryInfo } : {}),
      caseId: entry.caseId !== undefined ? entry.caseId : activeCase?.id ?? null,
      ...(entry.caseName || activeCase?.name ? { caseName: entry.caseName ?? activeCase?.name } : {}),
      ...(entry.instantType ? { instantType: entry.instantType } : {}),
      ...(entry.timeStandard ? { timeStandard: entry.timeStandard } : {}),
      inputJson: entry.inputJson,
      ...(entry.promptOptions !== undefined ? { promptOptions: entry.promptOptions } : {}),
      pinned: Boolean(entry.pinned ?? records.find((item) => item.id === targetId)?.pinned),
      createdAt: preservedCreatedAt,
      updatedAt: now,
    };

    const merged = [meta, ...deduped];
    const next = merged.slice(0, MAX_DIVINATION_RECORDS);
    const droppedIds = [
      ...replaced.filter((item) => item.id !== meta.id).map((item) => item.id),
      ...merged.slice(MAX_DIVINATION_RECORDS).map((item) => item.id),
    ];

    return { meta, next, droppedIds };
  }

  const result = fullResult ?? await loadDivinationRecordResult(targetId);
  if (!hasRenderableDivinationResult(result)) throw new Error('占卜原盘无法保存。');

  function replacementIds(local: readonly NormalizedDivinationEntry[], droppedIds: string[]) {
    const replaced = new Set(droppedIds);
    for (const row of local) {
      if (row.meta.id === targetId || replaced.has(row.meta.id)) {
        for (const id of row.replaces ?? []) replaced.add(id);
      }
    }
    replaced.delete(targetId);
    return [...replaced];
  }

  const committed = hasDb ? await updateHistoryBatchInDb<DivinationRecord, ReturnType<typeof plan>>((existing) => {
    const local = readDivinationRecordsFromLocalStorageRaw();
    const merged = mergeHistoryFallbacks(
      existing.flatMap((row) => normalizeRawDivinationRecord(row)?.meta ?? []), local,
    );
    const changes = plan(sortDivinationRecords([...merged.values()]));
    return {
      entries: [{ meta: changes.meta, result }],
      deleteIds: replacementIds(local, changes.droppedIds),
      result: changes,
    };
  }) : null;

  const local = readDivinationRecordsFromLocalStorageRaw();
  const { meta, next, droppedIds } = committed ?? plan(sortDivinationRecords([
    ...mergeHistoryFallbacks(divinationRecordsCache ?? records, local).values(),
  ]));
  if (committed) {
    writeLocalStorageHistoryMirror(next, undefined, meta.id);
  } else {
    const fallback = { meta, fullResult: result, replaces: replacementIds(local, droppedIds) };
    const localResults = new Map(local.map((row) => [row.meta.id, row.fullResult]));
    const saved = hasDb
      ? writeLocalStorageHistoryMirror(next, fallback)
      : writeHistoryToLocalStorage(next.map((item) => ({
          ...item,
          result: item.id === meta.id ? result : localResults.get(item.id),
        })));
    if (!saved) throw new Error('占卜历史无法保存。');
  }

  divinationRecordsCache = next;
  for (const id of droppedIds) divinationResultMemCache.delete(id);
  cacheDivinationResultInMemory(meta.id, result);
  emitStoreChange();
  return meta;
}

export function deleteDivinationRecord(id: string): Promise<DivinationRecord[]> {
  const deletion = historySaveQueue.then(async () => {
    const records = await ensureDivinationHistoryReady();
    const local = readDivinationRecordsFromLocalStorageRaw();
    const replaces = local.find(({ meta }) => meta.id === id)?.replaces ?? [];
    const hasDb = isIndexedDbAvailable();
    if ((hasDb || replaces.length > 0) && !await deleteHistoryRecordsFromDb([id, ...replaces])) {
      toast.error('占卜历史移除失败，请重试。');
      return records;
    }
    const next = (divinationRecordsCache ?? records).filter((item) => item.id !== id);
    const localSaved = hasDb
      ? writeLocalStorageHistoryMirror(next)
      : writeHistoryToLocalStorage(loadDivinationRecords().filter((item) => item.id !== id));
    if (!localSaved && (!hasDb || local.some((row) => row.meta.id === id && row.fullResult !== undefined))) {
      toast.error('占卜历史移除失败，请重试。');
      return records;
    }
    divinationRecordsCache = next;
    divinationResultMemCache.delete(id);
    emitStoreChange();
    return next;
  });
  historySaveQueue = deletion.then(() => {}, () => {});
  return deletion;
}

export async function exportAllDivinationRecordsForBackup(): Promise<DivinationRecord[]> {
  const records = await ensureDivinationHistoryReady();
  const local = new Map(readDivinationRecordsFromLocalStorageRaw().map((entry) => [entry.meta.id, entry]));
  const resultsMap = isIndexedDbAvailable() ? await getAllHistoryResultsFromDb() : undefined;
  return records.map((rec) => {
    const fallback = local.get(rec.id);
    const fullResult = fallback && fallback.meta.updatedAt >= rec.updatedAt ? fallback.fullResult : undefined;
    const res = divinationResultMemCache.get(rec.id) ?? fullResult ?? resultsMap?.get(rec.id);
    return res !== undefined ? { ...rec, result: res } : rec;
  });
}

export async function importDivinationRecords(
  incoming: readonly unknown[],
  storage?: Storage,
): Promise<{ added: number; failed: boolean }> {
  const valid = incoming.flatMap((item) => normalizeRawDivinationRecord(item) ?? []);
  const invalid = valid.length < incoming.length;
  if (!valid.length) return { added: 0, failed: invalid };

  function plan(existing: readonly DivinationRecord[]) {
    const seen = new Set(existing.map((item) => item.id));
    const toAdd = valid.filter(({ meta }) => {
      if (seen.has(meta.id)) return false;
      seen.add(meta.id);
      return true;
    });
    const sorted = sortDivinationRecords([...existing, ...toAdd.map(({ meta }) => meta)]);
    const retained = sorted.slice(0, MAX_DIVINATION_RECORDS);
    const ids = new Set(retained.map(({ id }) => id));
    return {
      entries: toAdd.filter(({ meta }) => ids.has(meta.id)).map(({ meta, fullResult }) => ({ meta, result: fullResult })),
      deleteIds: existing.filter(({ id }) => !ids.has(id)).map(({ id }) => id),
      withoutRoom: toAdd.some(({ meta }) => !ids.has(meta.id)),
      result: retained,
    };
  }

  if (isIndexedDbAvailable() && (!storage || storage === globalThis.localStorage)) {
    if (historyHydratePromise) await historyHydratePromise;
    const before = new Map((divinationRecordsCache ?? []).map((row) => [row.id, row]));
    const committed = await updateHistoryBatchInDb<DivinationRecord, ReturnType<typeof plan>>((existing) => {
      const merged = mergeHistoryFallbacks(existing.flatMap((row) => normalizeRawDivinationRecord(row)?.meta ?? []),
        readDivinationRecordsFromLocalStorageRaw());
      const changes = plan([...merged.values()]);
      return { ...changes, result: changes };
    });
    if (!committed) return { added: 0, failed: true };
    const records = new Map(committed.result.map((row) => [row.id, row]));
    // An ordinary save made while the transaction was pending may already be in the UI.
    const current = new Map((divinationRecordsCache ?? []).map((row) => [row.id, row]));
    const dropped = new Set(committed.deleteIds);
    for (const id of before.keys()) if (!current.has(id)) records.delete(id);
    for (const [id, row] of current) if (!dropped.has(id) && row !== before.get(id)) records.set(id, row);
    divinationRecordsCache = sortDivinationRecords([...records.values()]).slice(0, MAX_DIVINATION_RECORDS);
    for (const id of committed.deleteIds) divinationResultMemCache.delete(id);
    for (const { meta, result } of committed.entries) {
      if (result !== undefined) cacheDivinationResultInMemory(meta.id, result);
    }
    historyHydrated = true;
    const mirrored = writeLocalStorageHistoryMirror(divinationRecordsCache);
    emitStoreChange();
    return { added: committed.entries.length, failed: invalid || committed.withoutRoom || !mirrored };
  }

  try {
    const target = storage ?? globalThis.localStorage;
    const stored = target.getItem(DIVINATION_RECORDS_STORAGE_KEY);
    let raw: unknown;
    try { raw = stored ? JSON.parse(stored) : []; } catch { raw = []; }
    const existing = Array.isArray(raw) ? raw.flatMap((item) => normalizeRawDivinationRecord(item) ?? []) : [];
    const { entries, result, withoutRoom } = plan(existing.map(({ meta }) => meta));
    if (!entries.length) return { added: 0, failed: invalid || withoutRoom };
    const results = new Map(existing.map(({ meta, fullResult }) => [meta.id, fullResult]));
    for (const entry of entries) results.set(entry.meta.id, entry.result);
    target.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(result.map((meta) => ({ ...meta, result: results.get(meta.id) }))));
    emitStoreChange();
    return { added: entries.length, failed: invalid || withoutRoom };
  } catch {
    return { added: 0, failed: true };
  }
}

export async function mergeDivinationRecordsIntoStore(incoming: readonly unknown[]): Promise<number> {
  return (await importDivinationRecords(incoming)).added;
}

export function onCasesStoreChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(CASES_STORE_EVENT, handler);
  window.addEventListener(HISTORY_RECORDS_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(CASES_STORE_EVENT, handler);
    window.removeEventListener(HISTORY_RECORDS_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

// ==================== 数值字段裁剪 ====================

export function clampNumericField(
  key: 'year' | 'month' | 'day' | 'birthHour' | 'birthMinute' | 'birthSecond',
  rawValue: string,
): string {
  const digits = rawValue.replace(/\D+/g, '');
  if (!digits) return '';
  if (key === 'year') return digits.slice(0, 4);
  const sliced = digits.slice(0, 2);
  const num = Number(sliced);
  if (key === 'month' && num > 12) return '12';
  if (key === 'day' && num > 31) return '31';
  if (key === 'birthHour' && num > 23) return '23';
  if ((key === 'birthMinute' || key === 'birthSecond') && num > 59) return '59';
  return sliced;
}
