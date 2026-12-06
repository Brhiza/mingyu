import { asNumber, asRecord, asString } from '../../lib/record-coerce';
import { optionalString, pickStringFields, readJsonRecord } from '../browser-storage';
import { isSynastryRelationship, type SynastryRelationship } from '../../systems/focus-presets';
import type { ExtractedBirthTimeKind } from '../../router-model/birth-extractor';
import { caseRowId } from './archive-merge';
import {
  buildBirthText, normalizeCaseLifeEvents, normalizeTimeIndex,
  type CaseLifeEvent, type TimeIndexValue,
} from './case-display';
import { enrichPlaceCoordinates } from './case-location-loader';
import {
  decodeBaziReverseSource, decodeTimeReverseBirthRange, hasInvalidCaseTimeZone,
  readCaseReverseSources, type BaziReverseSource, type TimeReverseBirthRange,
} from './case-reverse-codec';

export { parseJsonArray } from '../browser-storage';
export { caseRowId, mergeArrayById, mergeUniqueArrayById, planArchiveMerge } from './archive-merge';
export {
  BIRTH_TIME_OPTIONS, buildBirthText, clampNumericField, formatBirthTimeText,
  formatCaseLifeEventsForPrompt, formatCaseSummary, getBirthTimeDropdownOptions,
  getTimeIndexFromClock, getTrueSolarTimeHintLabel, normalizeCaseLifeEvents, normalizeTimeIndex,
  type BirthTimeDropdownOption, type CaseLifeEvent, type ShichenOption, type TimeIndexValue,
} from './case-display';
export { enrichPlaceCoordinates, ensureCaseLocationResolverLoaded } from './case-location-loader';
export {
  decodeBaziReverseSource, hasInvalidCaseTimeZone, isValidIanaTimeZoneId, timeReverseRangePayload,
  type BaziReversePillars, type BaziReverseSource, type TimeReverseBirthRange,
} from './case-reverse-codec';

export const PERSONAL_CASES_STORAGE_KEY = 'mingyu.v2.personal.cases';
export const ACTIVE_CASE_ID_STORAGE_KEY = 'mingyu.v2.activeCaseId';
export const TEMPORARY_CASE_STORAGE_KEY = 'mingyu.v2.temporary.case';
export const DIVINATION_RECORDS_STORAGE_KEY = 'mingyu.v2.history.records';
export const COMPATIBILITY_RECORDS_STORAGE_KEY = 'mingyu.v2.compatibility.records';

export const MAX_PERSONAL_CASES = 200;
export const MAX_COMPATIBILITY_RECORDS = 100;
export const MAX_DIVINATION_RECORDS = 5000;
export const OLDEST_RECORD_REVISION = '1970-01-01T00:00:00.000Z';

export interface PersonalCase {
  id: string;
  name: string;
  gender: 'male' | 'female';
  calendar: 'solar' | 'lunar';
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

function legacyCoordinate(value: unknown): number | undefined {
  if (value === '' || value == null) return undefined;
  return asNumber(Number(value));
}

const BIRTH_CLOCK_FIELDS: readonly NonNullable<PersonalCase['birthTimeKind']>[] = [
  'exact', 'candidate-midpoint', 'range', 'unknown', 'invalid',
];

export function createDefaultPersonalCase(overrides: Partial<PersonalCase> = {}): PersonalCase {
  const now = new Date().toISOString();
  const calendar = overrides.calendar === 'lunar' ? 'lunar' : 'solar';
  const year = normalizeDigitString(overrides.year ?? '1990');
  const month = normalizeDigitString(overrides.month ?? '1');
  const day = normalizeDigitString(overrides.day ?? '1');
  const placeInfo = enrichPlaceCoordinates(overrides);

  const timeReverseBirthRange = decodeTimeReverseBirthRange(overrides.timeReverseBirthRange);
  return {
    id: overrides.id || 'temporary', name: optionalString(overrides.name) ?? '',
    gender: overrides.gender === 'female' ? 'female' : 'male', calendar,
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
