import { normalizeCivilClock, normalizeTimeZone, normalizeYear } from '../../../core/date-coord-normalize';
import { listRepeatedOffsetsForClock, resolveGlobalZoneOffset, toOffsetIso } from '../../../web/global-time';
import type { CalendarToolTabId } from './culture-types';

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
  kind: CalendarToolTabId, date: string, yearText: string, time: string, place: ObservationPlace,
): Record<string, unknown> | undefined {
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
    return { question: '请换算该时刻的儒略日 JD_UTC、ΔT 估算与近似地球力学时 JD_TT。', calendar: { kind, time: localClock } };
  }
  return kind === 'true-solar' ? {
    question: `请计算 ${displayName}（经度 ${longitude}°）在该钟表时刻的真太阳时修正。`,
    calendar: { kind, birth: { ...localClock, calendar: 'solar' }, longitude },
  } : {
    question: `请计算 ${displayName} 当日的日出日落、视太阳正午与光照高度。`,
    calendar: { kind, time: localClock, latitude, longitude },
  };
}
