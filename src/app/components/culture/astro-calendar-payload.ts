import { normalizeCivilClock, normalizeTimeZone, normalizeYear } from '../../../core/date-coord-normalize';
import { listRepeatedOffsetsForClock, resolveGlobalZoneOffset, toOffsetIso } from '../../../web/global-time';
import { daysInGregorianMonth } from '../../../systems/shared/fixed-offset-time';
import type { CalendarToolTabId } from './culture-types';

export type ConversionDraft = { from: 'solar' | 'lunar'; year: string; month: string; day: string; leapMonth: boolean };

export function conversionDraft(date: string): ConversionDraft {
  const [year, month, day] = date.split('-');
  return { from: 'solar', year, month, day, leapMonth: false };
}

export interface ObservationPlace {
  displayName: string; longitude: number; latitude: number;
  timeZoneId?: string; timezone?: number;
}

export function getRepeatedCivilTimeOffsets(
  date: string, time: string, timeZoneId?: string,
): number[] {
  const candidates = listRepeatedOffsetsForClock(date, time, timeZoneId);
  return candidates.length > 1 ? candidates : [];
}

function matchRepeatedOffset(offsets: readonly number[], preferred?: number): number | undefined {
  if (typeof preferred !== 'number' || !Number.isFinite(preferred)) return undefined;
  return offsets.find((offset) => Math.abs(offset - preferred) <= 1 / 3600);
}

export function resolveObservationPlace(
  date: string, time: string, basePlace: ObservationPlace, preferredOffset?: number,
): { place: ObservationPlace; selectedOffset?: number } {
  const zoneId = basePlace.timeZoneId?.trim();
  const offsets = getRepeatedCivilTimeOffsets(date, time, zoneId);
  if (offsets.length > 1) {
    const selectedOffset = matchRepeatedOffset(offsets, preferredOffset ?? basePlace.timezone) ?? offsets[0];
    return { selectedOffset, place: { ...basePlace, timeZoneId: zoneId, timezone: selectedOffset } };
  }
  if (zoneId) {
    const { timezone: _staleTimezone, ...zonePlace } = basePlace;
    return { place: { ...zonePlace, timeZoneId: zoneId } };
  }
  return { place: basePlace };
}

export function buildAstroCalendarPayload(
  kind: CalendarToolTabId, date: string, yearText: string, time: string, place: ObservationPlace, conversion?: ConversionDraft,
): Record<string, unknown> | undefined {
  if (kind === 'lunar-conversion') {
    const values = conversion ?? conversionDraft(date);
    const { from, leapMonth } = values;
    const year = Number(values.year), month = Number(values.month), day = Number(values.day);
    if (!/^\d{4}$/.test(values.year) || !/^\d{1,2}$/.test(values.month) || !/^\d{1,2}$/.test(values.day)
      || year < (from === 'lunar' ? 1900 : 1901) || year > 2100 || month < 1 || month > 12
      || day < 1 || day > (from === 'lunar' ? 30 : daysInGregorianMonth(year, month))) return;
    return { question: '请核对公历和农历日期，并说明两份历表是否一致。',
      calendar: { kind, from, year, month, day, ...(from === 'lunar' && leapMonth ? { leapMonth } : {}) } };
  }
  if (kind === 'solar-term') {
    const year = normalizeYear(yearText, 'solar-term');
    if (year === undefined) return undefined;
    return { question: `请列出 ${year} 年二十四节气精确交节时刻。`, calendar: { kind, year } };
  }
  const clock = normalizeCivilClock(date, time);
  if (!clock) return undefined;

  const { displayName, longitude, latitude } = place;
  const zoneId = place.timeZoneId?.trim();
  const repeatedOffsets = getRepeatedCivilTimeOffsets(date, time, zoneId);
  const disambiguatedOffset = repeatedOffsets.length > 1 ? matchRepeatedOffset(repeatedOffsets, place.timezone) : undefined;
  const resolvedZone = resolveGlobalZoneOffset(date, time, { timeZoneId: zoneId, timezone: place.timezone }, disambiguatedOffset ?? place.timezone);
  if (resolvedZone.error) return undefined;
  const localClock = {
    ...clock,
    ...(zoneId && disambiguatedOffset !== undefined
      ? { timeZoneId: zoneId, timezone: disambiguatedOffset }
      : normalizeTimeZone(place)),
  };
  if (kind === 'moon-phase') {
    return { question: '请解释该时刻的月相、月龄与前后朔望交点。', calendar: { kind, at: toOffsetIso(date, time, resolvedZone.offsetHours) } };
  }
  if (kind === 'time-scales') {
    return { question: '请换算该时刻的JD_UTC、JD_UT1 和 JD_TT，并说明 ΔT 的依据。', calendar: { kind, time: localClock } };
  }
  return kind === 'true-solar' ? {
    question: `请计算 ${displayName}（经度 ${longitude}°）在该钟表时刻的真太阳时修正。`,
    calendar: { kind, birth: { ...localClock, calendar: 'solar' }, longitude },
  } : {
    question: `请计算 ${displayName} 当日的日出日落、视太阳正午与光照高度。`,
    calendar: { kind, time: localClock, latitude, longitude },
  };
}
