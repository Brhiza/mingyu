import { inputError } from '../core/domain-error-base';
import { civilOffsetSegments, createTimezoneOffsetReader } from './shared/civil-time';
import { getSolarTerm, getUtcSolarTermTimestamp, historicalBeijingLabelToUtcTimestamp, utcTimestampToHistoricalBeijingLabel } from './calendar';
import { normalizeFixedOffsetHours, normalizeFixedOffsetMinutes } from './shared/resolved-instant';
import { trueSolarClockTimestamp } from './shared/divination-clock';

const HOUR = 3_600_000, DAY = 24 * HOUR, OFFSET = 8 * HOUR;
export type TrueSolarClockBasis = 'utc' | 'historical-beijing-label' | 'local-apparent';

/** 1900 年后共用民用时区跃变求界。更早的记录不套用跃变间距前提，逐一核对整秒。 */
function* clockSegments(start: number, end: number, readOffset: (timestamp: number) => number, fixed: boolean) {
  let from = start, offset = readOffset(start);
  if (!fixed && start < Date.UTC(1900, 0, 1)) {
    for (let stamp = start + 1000; stamp < end; stamp += 1000) {
      const next = readOffset(stamp);
      if (next === offset) continue;
      yield { from, to: stamp, offset };
      from = stamp;
      offset = next;
    }
  } else if (!fixed) {
    for (const part of civilOffsetSegments(start, end, readOffset)) {
      if (part.offset === offset) continue;
      yield { from, to: part.start, offset };
      from = part.start;
      offset = part.offset;
    }
  }
  yield { from, to: end, offset };
}

export async function divinationBoundaries(
  start: number,
  end: number,
  settings: { timeStandard?: 'beijing' | 'civil' | 'true-solar'; longitude?: number; timezone?: number; timeZoneId?: string },
  termOffsetsDays: number[] = [0],
  clockHours: number[] = [0, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23],
  termTimestampBasis: 'utc' | 'historical-beijing-label' = 'utc',
  trueSolarClockBasis: TrueSolarClockBasis = 'utc',
  allowIanaOffsetSeconds = false,
) {
  const result = new Set([start, end]);
  const add = (value: number) => { if (value > start && value < end) result.add(value); };
  const firstDay = Math.floor((start + OFFSET) / DAY) * DAY - OFFSET;
  const lastDay = Math.floor((end - 1000 + OFFSET) / DAY) * DAY - OFFSET;
  for (let day = firstDay; day <= lastDay; day += DAY) for (const hour of clockHours) add(day + hour * HOUR);
  if (settings.timeStandard === 'civil') {
    const read = settings.timeZoneId ? createTimezoneOffsetReader(settings.timeZoneId) : () => settings.timezone!;
    const offsetAt = (timestamp: number) => {
      const offset = read(timestamp);
      if (allowIanaOffsetSeconds && settings.timeZoneId && Number.isFinite(offset)) {
        return Math.round(offset * 3600) * 1000;
      }
      if (settings.timeZoneId && Number.isFinite(offset)) {
        return normalizeFixedOffsetMinutes(offset) * 60_000;
      }
      return normalizeFixedOffsetHours(offset) * 3_600_000;
    };
    for (const { from, to, offset } of clockSegments(start, end, offsetAt, !settings.timeZoneId)) {
      add(from);
      const first = Math.floor((from + offset) / DAY) * DAY - offset, last = Math.floor((to - 1000 + offset) / DAY) * DAY - offset;
      for (let day = first; day <= last; day += DAY) for (const hour of clockHours) {
        const boundary = day + hour * HOUR;
        if (boundary > from && boundary < to) add(boundary);
      }
    }
  }
  if (settings.timeStandard === 'true-solar') {
    const longitude = settings.longitude;
    if (longitude === undefined) throw inputError('真太阳时必须提供经度。', 'longitude');
    const { trueSolarTime } = await import('./astronomy/true-solar');
    const clockOffset = trueSolarClockBasis === 'local-apparent' ? 0 : OFFSET;
    const effective = (seconds: number) => {
      const raw = seconds * 1000;
      if (trueSolarClockBasis === 'historical-beijing-label') {
        return trueSolarTime(new Date(historicalBeijingLabelToUtcTimestamp(raw)), longitude).effectiveTimestamp;
      }
      const solar = trueSolarTime(new Date(raw), longitude);
      // 六爻的日时柱与历法背景使用同一当地整秒钟表。
      return trueSolarClockBasis === 'local-apparent'
        ? trueSolarClockTimestamp(raw, longitude, solar.equationOfTimeMinutes)
        : solar.effectiveTimestamp;
    };
    const firstSecond = Math.ceil(start / 1000), lastSecond = Math.floor((end - 1) / 1000);
    if (firstSecond <= lastSecond) {
      const firstSolar = effective(firstSecond), lastSolar = effective(lastSecond);
      const firstSolarDay = Math.floor((firstSolar + clockOffset) / DAY) * DAY - clockOffset;
      const lastSolarDay = Math.floor((lastSolar + clockOffset) / DAY) * DAY - clockOffset;
      for (let day = firstSolarDay; day <= lastSolarDay; day += DAY) for (const hour of clockHours) {
        const threshold = day + hour * HOUR;
        if (threshold <= firstSolar || threshold > lastSolar) continue;
        // Find the first actual second whose corrected clock reaches the boundary.
        let low = firstSecond, high = lastSecond;
        while (high - low > 1) {
          const mid = Math.floor((low + high) / 2);
          if (effective(mid) >= threshold) high = mid; else low = mid;
        }
        add(high * 1000);
      }
    }
  }
  const startYear = new Date(start + OFFSET).getUTCFullYear();
  const endYear = new Date(Math.max(start, end - 1000) + OFFSET).getUTCFullYear();
  const termYears: number[] = [];
  for (let termYear = Math.max(0, startYear - 1); termYear <= Math.min(10000, endYear + 1); termYear++) {
    termYears.push(termYear);
  }
  for (const termYear of termYears) for (let index = 0; index < 24; index++) {
    const utcInstant = getUtcSolarTermTimestamp(getSolarTerm(termYear, index));
    const instant = termTimestampBasis === 'historical-beijing-label' ? utcTimestampToHistoricalBeijingLabel(utcInstant) : utcInstant;
    for (const days of termOffsetsDays) add(instant + days * DAY);
  }
  return [...result].sort((a, b) => a - b);
}

