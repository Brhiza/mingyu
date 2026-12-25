import type { Method } from '../../method-meta';
import { caseReverseRange } from './case-reverse-codec';
import { isChinaDstApplicable } from '../../systems/china-dst';
import { civilShichenHours } from '../../systems/shared/shichen';
import { lunarBirthToCivilDate } from '../../systems/lunar-birth-date';
import { listCivilTimeCandidates, type CivilDateTimeParts } from '../../systems/shared/civil-time';
import { BIRTH_TIME_OPTIONS, enrichPlaceCoordinates, hasInvalidCaseTimeZone, type PersonalCase } from './case-codec';
import { INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock, resolveTimeReverseMidpoint, type V2BirthClock } from './case-birth-validation';

export {
  INVALID_CASE_TIME_ZONE_MESSAGE, resolveCaseBirthClock, resolveTimeReverseMidpoint, validatePersonalBirthDate, validatePersonalCase,
  type ValidatePersonalCaseOptions, type ValidationResult, type V2BirthClock,
} from './case-birth-validation';

type BirthDate = { year: number; month: number; day: number };
type BirthTime = { hour: number; minute: number; second: number };
type BirthZone = { timeZoneId?: string; timezone?: number };
type BirthCalendar = { calendar?: 'solar' | 'lunar'; leapMonth?: boolean };
type BirthTimeStandard = { timeStandard?: 'civil' | 'true-solar' };
type BirthCoordinates = { latitude: number; longitude: number };

export interface V2BaziBirthPayload extends BirthDate, BirthZone, BirthCalendar, BirthTimeStandard {
  clock: V2BirthClock;
  longitude?: number;
  applyChinaDst?: boolean;
}
export interface V2AstroBirthPayload extends BirthDate, BirthTime, BirthZone, BirthCoordinates {
  name?: string;
  gender?: 'male' | 'female';
  locationName?: string;
  useTrueSolarTime?: boolean;
  coordinateAccuracy?: 'user-provided' | 'administrative-center' | 'province-approximation' | 'mixed' | 'unspecified';
}
export interface V2QizhengBirthPayload extends BirthDate, BirthTime, BirthZone, BirthTimeStandard, BirthCoordinates {}
export interface V2QimenLifetimeBirthPayload extends BirthDate, BirthTime, BirthZone, BirthCalendar, BirthTimeStandard {
  longitude?: number;
  applyChinaDst?: boolean;
}

export type V2BirthPayload =
  | V2BaziBirthPayload
  | V2AstroBirthPayload
  | V2QizhengBirthPayload
  | V2QimenLifetimeBirthPayload;

export interface ToV2BirthPayloadOptions {
  method?: Method | string;
  forcePreciseBirthPlace?: boolean;
  allowUnknownTime?: boolean;
}

export function hasExactBirthTime(person: Partial<PersonalCase>): boolean {
  return !person.reverseSource && !person.timeReverseBirthRange && person.birthTimeKind !== 'candidate-midpoint' &&
    resolveCaseBirthClock(person).kind === 'exact';
}

function resolveSolarYmd(
  year: number,
  month: number,
  day: number,
  calendar: 'solar' | 'lunar',
  isLeapMonth: boolean,
): BirthDate {
  if (calendar !== 'lunar') return { year, month, day };
  return lunarBirthToCivilDate(year, month, day, isLeapMonth);
}

export function listRepeatedCivilTimeOffsets(parts: CivilDateTimeParts, timeZoneId: string): number[] {
  try {
    const candidates = listCivilTimeCandidates({ ...parts, timeZoneId });
    return candidates.length > 1 ? candidates.map(({ offset }) => offset) : [];
  } catch {
    return [];
  }
}

export function selectRepeatedCivilTimeOffset(offsets: readonly number[], savedOffset?: number | null): number | undefined {
  return offsets.length > 1 ? offsets.find((offset) => offset === savedOffset) : undefined;
}

export function listCaseBirthRepeatedOffsets(
  person: Partial<PersonalCase>,
  timeZoneId = enrichPlaceCoordinates(person).timeZoneId,
): number[] {
  if (!timeZoneId || person.timeReverseBirthRange || person.reverseSource || person.birthTimeKind === 'candidate-midpoint') return [];
  const clock = resolveCaseBirthClock(person);
  if (clock.kind !== 'exact') return [];
  try {
    const solar = resolveSolarYmd(Number(person.year), Number(person.month), Number(person.day),
      person.calendar === 'lunar' ? 'lunar' : 'solar', Boolean(person.isLeapMonth));
    return listRepeatedCivilTimeOffsets({ ...solar, ...clock }, timeZoneId);
  } catch {
    return [];
  }
}

export function resolveCaseTimeZoneFields(
  person: Partial<PersonalCase>,
  placeInfo = enrichPlaceCoordinates(person),
  midpoint = person.timeReverseBirthRange ? resolveTimeReverseMidpoint(person.timeReverseBirthRange) : undefined,
): BirthZone {
  if (person.reverseSource) return { timezone: 8 };
  const timeZoneId = person.timeReverseBirthRange ? person.timeReverseBirthRange.timeZoneId : placeInfo.timeZoneId;
  const savedFoldOffset = timeZoneId && person.timezone !== undefined
    ? selectRepeatedCivilTimeOffset(listCaseBirthRepeatedOffsets(person, timeZoneId), person.timezone)
    : undefined;
  const timezone = midpoint?.timezone ?? (timeZoneId ? savedFoldOffset : placeInfo.timezone ?? 8);
  return { ...(timeZoneId ? { timeZoneId } : {}), ...(timezone !== undefined ? { timezone } : {}) };
}

export function isCaseChinaDstApplicable(
  person: Partial<PersonalCase>,
  zone = resolveCaseTimeZoneFields(person),
): boolean {
  if (person.reverseSource || person.timeReverseBirthRange || zone.timeZoneId) return false;
  const year = Number(person.year);
  const month = Number(person.month);
  const day = Number(person.day);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const clock = resolveCaseBirthClock(person);
  return isChinaDstApplicable({
    year,
    month,
    day,
    calendar: person.calendar === 'lunar' ? 'lunar' : 'solar',
    leapMonth: person.calendar === 'lunar' ? Boolean(person.isLeapMonth) : false,
    timezone: zone.timezone,
    timeZoneId: zone.timeZoneId,
    ...(clock.kind === 'exact'
      ? { hour: clock.hour, minute: clock.minute }
      : clock.kind === 'shichen'
        ? { shichen: civilShichenHours(clock.index) }
        : {}),
  });
}

export function resolveCaseCoordinateAccuracy(
  person: Partial<PersonalCase>,
  place = enrichPlaceCoordinates(person),
): V2AstroBirthPayload['coordinateAccuracy'] {
  if (place.latitude === undefined || place.longitude === undefined) return undefined;
  if (Number.isFinite(person.latitude) && Number.isFinite(person.longitude) &&
      !person.provinceId && !person.cityId && !person.districtId && !person.birthPlace?.trim()) {
    return 'user-provided';
  }
  return 'administrative-center';
}

export function readCaseBirthDate(person: Partial<PersonalCase>): BirthDate {
  const range = caseReverseRange(person);
  if (range) {
    const { year, month, day } = resolveTimeReverseMidpoint(range);
    return { year, month, day };
  }
  const datePart = (value: string | undefined, max: number) =>
    Math.min(max, Math.max(1, Math.trunc(Number(value) || 1)));
  return {
    year: Math.trunc(Number(person.year) || 1990),
    month: datePart(person.month, 12),
    day: datePart(person.day, 31),
  };
}

type BaziBirthMethod = 'bazi' | 'ziwei' | 'bazi-ziwei' | 'minglu' | 'bazi-synastry' | 'ziwei-synastry' | 'chinese-name' | 'chinese-naming';
const ASTRO_BIRTH_METHODS = ['astrolabe', 'astrolabe-synastry', 'astrolabe-range', 'vedic', 'human-design'] as const;
const QIZHENG_BIRTH_METHODS = ['qizheng', 'qizheng-range'] as const;
type AstroBirthMethod = (typeof ASTRO_BIRTH_METHODS)[number];
type QizhengBirthMethod = (typeof QIZHENG_BIRTH_METHODS)[number];

export function toV2BirthPayload(person: Partial<PersonalCase>, options?: ToV2BirthPayloadOptions & { method?: BaziBirthMethod }): V2BaziBirthPayload;
export function toV2BirthPayload(person: Partial<PersonalCase>, options: ToV2BirthPayloadOptions & { method: AstroBirthMethod }): V2AstroBirthPayload;
export function toV2BirthPayload(person: Partial<PersonalCase>, options: ToV2BirthPayloadOptions & { method: QizhengBirthMethod }): V2QizhengBirthPayload;
export function toV2BirthPayload(person: Partial<PersonalCase>, options: ToV2BirthPayloadOptions & { method: 'qimen-lifetime' }): V2QimenLifetimeBirthPayload;
export function toV2BirthPayload(person: Partial<PersonalCase>, options?: ToV2BirthPayloadOptions): V2BirthPayload;
export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options: ToV2BirthPayloadOptions = {},
): V2BirthPayload {
  if (hasInvalidCaseTimeZone(person)) throw new RangeError(INVALID_CASE_TIME_ZONE_MESSAGE);
  const range = caseReverseRange(person);
  const midpoint = range && resolveTimeReverseMidpoint(range);
  const { year, month, day } = midpoint ?? readCaseBirthDate(person);
  const calendar = !midpoint && person.calendar === 'lunar' ? 'lunar' : 'solar';
  const isLeapMonth = calendar === 'lunar' ? Boolean(person.isLeapMonth) : false;

  const placeInfo = enrichPlaceCoordinates(person);
  const longitude = range?.longitude ?? placeInfo.longitude ?? 116.4074;
  const latitude = placeInfo.latitude ?? 39.9042;
  const zone = resolveCaseTimeZoneFields(person, placeInfo, midpoint);
  const clock: V2BirthClock = midpoint
    ? { kind: 'exact', hour: midpoint.hour, minute: midpoint.minute, second: midpoint.second }
    : resolveCaseBirthClock(person);
  // These engines require a clock even for a natal estimate.
  const representative = clock.kind === 'shichen' ? BIRTH_TIME_OPTIONS[clock.index] : undefined;
  const { hour, minute, second } = clock.kind === 'exact' ? clock : {
    hour: representative?.hour ?? 12,
    minute: representative?.minute ?? 0,
    second: 0,
  };
  const useTrueSolar = clock.kind === 'exact' && (range ? range.timeStandard === 'true-solar' : Boolean(person.useTrueSolarTime));
  const method = options.method;
  const placeBased = (ASTRO_BIRTH_METHODS as readonly string[]).includes(method ?? '');
  const qizheng = (QIZHENG_BIRTH_METHODS as readonly string[]).includes(method ?? '');
  if (placeBased || qizheng) {
    const solar = resolveSolarYmd(year, month, day, calendar, isLeapMonth);
    const birth = { ...solar, hour, minute, second, latitude, longitude, ...zone };
    if (qizheng) {
      return { ...birth, timeStandard: useTrueSolar ? 'true-solar' : 'civil' };
    }
    return {
      ...(!person.generatedName && person.name?.trim() ? { name: person.name.trim() } : {}),
      ...(person.gender ? { gender: person.gender } : {}),
      ...birth,
      ...(person.birthPlace?.trim() ? { locationName: person.birthPlace.trim() } : {}),
      ...(useTrueSolar ? { useTrueSolarTime: true } : {}),
      coordinateAccuracy: resolveCaseCoordinateAccuracy(person, placeInfo) ?? 'unspecified',
    };
  }

  const basis: Omit<V2BaziBirthPayload, 'year' | 'month' | 'day' | 'clock'> = {
    calendar,
    ...(calendar === 'lunar' ? { leapMonth: isLeapMonth } : {}),
    ...zone,
    ...(!range && person.applyChinaDst && isCaseChinaDstApplicable(person, zone) ? { applyChinaDst: true } : {}),
    ...(useTrueSolar ? { timeStandard: 'true-solar' as const, longitude } : { timeStandard: 'civil' as const }),
  };
  if (method === 'qimen-lifetime') {
    return { year, month, day, hour, minute, second, ...basis };
  }
  return { year, month, day, clock, ...basis };
}
