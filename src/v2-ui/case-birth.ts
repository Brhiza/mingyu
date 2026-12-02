import { SolarDay } from 'tyme4ts';
import type { Method } from '../method-meta';
import { lunarToCivilDate } from '../systems/birth-time';
import { getHistoricalTimezoneOffsetAt, listCivilTimeCandidates, type CivilDateTimeParts } from '../systems/huangji/civil-time';
import { hasInvalidCaseTimeZone, type TimeReverseBirthRange } from './history-codec';
import {
  BIRTH_TIME_OPTIONS,
  enrichPlaceCoordinates,
  normalizeTimeIndex,
  type PersonalCase,
} from './cases-store';

export interface ValidatePersonalCaseOptions {
  label?: string;
  forcePreciseBirthPlace?: boolean;
  allowUnknownTime?: boolean;
  inputMode?: 'solar' | 'lunar' | 'pillars';
}

export type ValidationResult = { ok: true } | { ok: false; message: string };
export const INVALID_CASE_TIME_ZONE_MESSAGE = '出生资料含无效时区，请重新选择出生地。';

export function validatePersonalCase(
  person: Partial<PersonalCase>,
  options: ValidatePersonalCaseOptions = {},
): ValidationResult {
  const label = options.label || '出生资料';
  if (options.inputMode === 'pillars' && !person.reverseSource) {
    return { ok: false, message: `请先为${label}选择一个可回填的四柱候选时段` };
  }

  const date = validatePersonalBirthDate(person, label);
  if (!date.ok) return date;
  if (hasInvalidCaseTimeZone(person)) return { ok: false, message: INVALID_CASE_TIME_ZONE_MESSAGE };

  const needPrecise = Boolean(person.useTrueSolarTime || options.forcePreciseBirthPlace);
  const hasHourMinute = resolveCaseBirthClock(person).kind === 'exact';

  if (needPrecise) {
    if (!hasHourMinute) {
      return { ok: false, message: `请填写${label}的精准出生时间（时:分）` };
    }
    const enriched = enrichPlaceCoordinates(person);
    if (!person.birthPlace?.trim() || enriched.longitude === undefined) {
      return { ok: false, message: `请先为${label}选择出生地` };
    }
  } else if (options.allowUnknownTime === false && resolveCaseBirthClock(person).kind === 'unknown') {
    return { ok: false, message: `请选择${label}的出生时辰` };
  }
  return { ok: true };
}

export function validatePersonalBirthDate(person: Partial<PersonalCase>, label = '出生资料', maxYear = 2100): ValidationResult {
  const yearStr = String(person.year ?? '').trim();
  const monthStr = String(person.month ?? '').trim();
  const dayStr = String(person.day ?? '').trim();
  if (!yearStr || !monthStr || !dayStr) {
    return { ok: false, message: `请填写完整的${label}年、月、日` };
  }

  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!Number.isInteger(year) || year < 1900 || year > maxYear) {
    return { ok: false, message: `${label}年份需在 1900–${maxYear} 之间` };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { ok: false, message: `${label}月份需在 1–12 之间` };
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return { ok: false, message: `${label}日期需在 1–31 之间` };
  }

  const calendar = (person.calendar ?? person.dateType) === 'lunar' ? 'lunar' : 'solar';
  const isLeapMonth = calendar === 'lunar' && Boolean(person.isLeapMonth);
  try {
    if (calendar === 'lunar') {
      lunarToCivilDate(year, month, day, isLeapMonth);
    } else {
      SolarDay.fromYmd(year, month, day);
    }
  } catch (err) {
    if (calendar === 'lunar' && err instanceof Error && err.message.includes('2057')) {
      return { ok: false, message: err.message };
    }
    return {
      ok: false,
      message:
        calendar === 'lunar'
          ? `${label}农历日期不存在（请检查大小月或闰月设置）`
          : `${label}公历日期不存在（请检查当月天数）`,
    };
  }

  return { ok: true };
}

export type V2BirthClock =
  | { kind: 'exact'; hour: number; minute: number; second: number }
  | { kind: 'shichen'; index: number }
  | { kind: 'unknown' };

export interface V2BaziBirthPayload {
  year: number;
  month: number;
  day: number;
  clock: V2BirthClock;
  calendar?: 'solar' | 'lunar';
  leapMonth?: boolean;
  timezone?: number;
  timeZoneId?: string;
  timeStandard?: 'civil' | 'true-solar';
  longitude?: number;
}

export interface V2AstroBirthPayload {
  name?: string;
  gender?: 'male' | 'female';
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  latitude: number;
  longitude: number;
  timezone?: number;
  timeZoneId?: string;
  locationName?: string;
  useTrueSolarTime?: boolean;
  coordinateAccuracy?: 'user-provided' | 'administrative-center' | 'province-approximation' | 'mixed' | 'unspecified';
}

export interface V2QizhengBirthPayload {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  latitude: number;
  longitude: number;
  timezone?: number;
  timeZoneId?: string;
  timeStandard?: 'civil' | 'true-solar';
}

export interface V2QimenLifetimeBirthPayload {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  calendar?: 'solar' | 'lunar';
  leapMonth?: boolean;
  timezone?: number;
  timeZoneId?: string;
  timeStandard?: 'civil' | 'true-solar';
  longitude?: number;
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

function resolveSolarYmd(
  year: number,
  month: number,
  day: number,
  calendar: 'solar' | 'lunar',
  isLeapMonth: boolean,
): { year: number; month: number; day: number } {
  if (calendar !== 'lunar') return { year, month, day };
  return lunarToCivilDate(year, month, day, isLeapMonth);
}

export function resolveTimeReverseMidpoint(range: TimeReverseBirthRange) {
  const timestamp = range.startTimestamp + Math.floor((range.endTimestamp - range.startTimestamp) / 2000) * 1000;
  const timezone = range.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(timestamp), range.timeZoneId)
    : range.timezone ?? 8;
  const local = new Date(timestamp + Math.round(timezone * 3600) * 1000);
  return {
    timestamp, timezone, year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(),
    hour: local.getUTCHours(), minute: local.getUTCMinutes(), second: local.getUTCSeconds(),
  };
}

export function resolveCaseBirthClock(person: Partial<PersonalCase>): V2BirthClock {
  if (person.timeReverseBirthRange && !hasInvalidCaseTimeZone(person)) {
    try {
      const { hour, minute, second } = resolveTimeReverseMidpoint(person.timeReverseBirthRange);
      return { kind: 'exact', hour, minute, second };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  const index = normalizeTimeIndex(person.timeIndex);
  if (person.birthTimeKind === 'unknown' || person.birthTimeKind === 'invalid' || index === 'unknown') {
    return { kind: 'unknown' };
  }
  const rawHour = String(person.birthHour ?? '').trim();
  const rawMinute = String(person.birthMinute ?? '').trim();
  const rawSecond = String(person.birthSecond ?? '').trim();
  const hour = Number(rawHour);
  const minute = Number(rawMinute);
  const second = Number(rawSecond);
  if (person.birthTimeKind !== 'range' && rawHour && rawMinute &&
      [hour, minute, second].every(Number.isInteger) &&
      hour >= 0 && hour < 24 && minute >= 0 && minute < 60 && second >= 0 && second < 60) {
    return { kind: 'exact', hour, minute, second };
  }
  return typeof index === 'number' ? { kind: 'shichen', index } : { kind: 'unknown' };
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
      (person.calendar ?? person.dateType) === 'lunar' ? 'lunar' : 'solar', Boolean(person.isLeapMonth));
    return listRepeatedCivilTimeOffsets({ ...solar, ...clock }, timeZoneId);
  } catch {
    return [];
  }
}

export function resolveCaseTimeZoneFields(
  person: Partial<PersonalCase>,
  placeInfo = enrichPlaceCoordinates(person),
  midpoint = person.timeReverseBirthRange ? resolveTimeReverseMidpoint(person.timeReverseBirthRange) : undefined,
): { timeZoneId?: string; timezone?: number } {
  const timeZoneId = person.timeReverseBirthRange ? person.timeReverseBirthRange.timeZoneId : placeInfo.timeZoneId;
  const savedFoldOffset = timeZoneId && person.timezone !== undefined
    ? selectRepeatedCivilTimeOffset(listCaseBirthRepeatedOffsets(person, timeZoneId), person.timezone)
    : undefined;
  const timezone = midpoint?.timezone ?? (timeZoneId ? savedFoldOffset : placeInfo.timezone ?? 8);
  return { ...(timeZoneId ? { timeZoneId } : {}), ...(timezone !== undefined ? { timezone } : {}) };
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

export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options?: ToV2BirthPayloadOptions & { method?: 'bazi' | 'ziwei' | 'bazi-ziwei' | 'minglu' | 'bazi-synastry' | 'ziwei-synastry' | 'chinese-name' | 'chinese-naming' | undefined },
): V2BaziBirthPayload;
export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options: ToV2BirthPayloadOptions & { method: 'astrolabe' | 'astrolabe-synastry' | 'astrolabe-range' | 'vedic' | 'human-design' },
): V2AstroBirthPayload;
export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options: ToV2BirthPayloadOptions & { method: 'qizheng' | 'qizheng-range' },
): V2QizhengBirthPayload;
export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options: ToV2BirthPayloadOptions & { method: 'qimen-lifetime' },
): V2QimenLifetimeBirthPayload;
export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options?: ToV2BirthPayloadOptions,
): V2BirthPayload;
export function toV2BirthPayload(
  person: Partial<PersonalCase>,
  options: ToV2BirthPayloadOptions = {},
): V2BirthPayload {
  if (hasInvalidCaseTimeZone(person)) throw new RangeError(INVALID_CASE_TIME_ZONE_MESSAGE);
  const range = person.timeReverseBirthRange;
  const midpoint = range && resolveTimeReverseMidpoint(range);
  const year = midpoint?.year ?? Math.trunc(Number(person.year) || 1990);
  const month = midpoint?.month ?? Math.min(12, Math.max(1, Math.trunc(Number(person.month) || 1)));
  const day = midpoint?.day ?? Math.min(31, Math.max(1, Math.trunc(Number(person.day) || 1)));
  const calendar = !midpoint && (person.calendar ?? person.dateType) === 'lunar' ? 'lunar' : 'solar';
  const isLeapMonth = calendar === 'lunar' ? Boolean(person.isLeapMonth) : false;

  const placeInfo = enrichPlaceCoordinates(person);
  const longitude = placeInfo.longitude ?? 116.4074;
  const latitude = placeInfo.latitude ?? 39.9042;
  const zone = resolveCaseTimeZoneFields(person, placeInfo, midpoint);
  const { timeZoneId } = zone;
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
  const useTrueSolar = clock.kind === 'exact' && Boolean(person.useTrueSolarTime);
  const method = options.method;

  if (method === 'astrolabe' || method === 'astrolabe-synastry' || method === 'astrolabe-range' || method === 'vedic' || method === 'human-design') {
    const solar = resolveSolarYmd(year, month, day, calendar, isLeapMonth);
    const astroPayload: V2AstroBirthPayload = {
      ...(person.name?.trim() ? { name: person.name.trim() } : {}),
      ...(person.gender ? { gender: person.gender } : {}),
      year: solar.year,
      month: solar.month,
      day: solar.day,
      hour,
      minute,
      second,
      latitude,
      longitude,
      ...zone,
      ...(person.birthPlace?.trim() ? { locationName: person.birthPlace.trim() } : {}),
      ...(useTrueSolar ? { useTrueSolarTime: true } : {}),
      coordinateAccuracy: resolveCaseCoordinateAccuracy(person, placeInfo) ?? 'unspecified',
    };
    return astroPayload;
  }

  if (method === 'qizheng' || method === 'qizheng-range') {
    const solar = resolveSolarYmd(year, month, day, calendar, isLeapMonth);
    const qizhengPayload: V2QizhengBirthPayload = {
      year: solar.year,
      month: solar.month,
      day: solar.day,
      hour,
      minute,
      second,
      latitude,
      longitude,
      ...zone,
      timeStandard: useTrueSolar ? 'true-solar' : 'civil',
    };
    return qizhengPayload;
  }

  if (method === 'qimen-lifetime') {
    const qimenBirth: V2QimenLifetimeBirthPayload = {
      year,
      month,
      day,
      hour,
      minute,
      second,
      calendar,
      ...(calendar === 'lunar' ? { leapMonth: isLeapMonth } : {}),
      ...zone,
      ...(useTrueSolar
        ? { timeStandard: 'true-solar', longitude }
        : { timeStandard: 'civil' }),
    };
    return qimenBirth;
  }

  const baziPayload: V2BaziBirthPayload = {
    year,
    month,
    day,
    clock,
    calendar,
    ...(calendar === 'lunar' ? { leapMonth: isLeapMonth } : {}),
    ...zone,
    ...(useTrueSolar
      ? { timeStandard: 'true-solar', longitude }
      : { timeStandard: 'civil' }),
  };

  return baziPayload;
}
