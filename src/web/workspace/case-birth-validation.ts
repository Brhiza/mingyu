import { getHistoricalTimezoneOffsetAt, listCivilTimeCandidates, resolveCivilTime, validateCivilDate } from '../../systems/shared/civil-time';
import { assertUnambiguousLunarBirthDate, lunarBirthCivilDate, lunarBirthMonthLength } from '../../systems/lunar-birth-date';
import { enrichPlaceCoordinates, hasInvalidCaseTimeZone, normalizeTimeIndex, type PersonalCase, type TimeReverseBirthRange } from './history-codec';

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
  const clock = resolveCaseBirthClock(person);

  if (needPrecise) {
    if (clock.kind !== 'exact') {
      return { ok: false, message: `请填写${label}的精准出生时间（时:分）` };
    }
    const enriched = enrichPlaceCoordinates(person);
    if (!person.birthPlace?.trim() || enriched.longitude === undefined) {
      return { ok: false, message: `请先为${label}选择出生地` };
    }
  } else if (options.allowUnknownTime === false && clock.kind === 'unknown') {
    return { ok: false, message: `请选择${label}的出生时辰` };
  }
  return { ok: true };
}

/** Check the exact clock after validating the complete birth date. */
export function validatePersonalCaseCivilClock(person: Partial<PersonalCase>): ValidationResult {
  const clock = resolveCaseBirthClock(person);
  if (clock.kind !== 'exact' || person.timeReverseBirthRange) return { ok: true };
  const { timeZoneId, timezone } = enrichPlaceCoordinates(person);
  try {
    const ymd = { year: Number(person.year), month: Number(person.month), day: Number(person.day) };
    const civilDate = (person.calendar ?? person.dateType) === 'lunar'
      ? lunarBirthCivilDate(ymd.year, ymd.month, ymd.day, Boolean(person.isLeapMonth)) : ymd;
    const local = { ...civilDate, ...clock };
    if (timeZoneId) {
      const candidates = listCivilTimeCandidates({ ...local, timeZoneId });
      // A saved fixed offset selects a repeated time, but can be stale after a date edit.
      if (candidates.length !== 1) resolveCivilTime({ ...local, timeZoneId, timezone: candidates.length ? timezone : undefined });
    } else {
      resolveCivilTime({ ...local, timezone: timezone ?? 8 });
    }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '出生时刻无效，请重新填写。' };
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
      assertUnambiguousLunarBirthDate(year, month, day, isLeapMonth);
      if (day > lunarBirthMonthLength(year, month, isLeapMonth)) throw new Error('不存在的农历日期');
    } else {
      validateCivilDate({ year, month, day });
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

export function candidateMidpointTimestamp(start: number, end: number): number {
  return start + Math.floor((end - start) / 2000) * 1000;
}

export function resolveTimeReverseMidpoint(range: TimeReverseBirthRange) {
  const timestamp = candidateMidpointTimestamp(range.startTimestamp, range.endTimestamp);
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
