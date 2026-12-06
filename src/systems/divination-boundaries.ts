import { inputError } from '../core/domain-error-base';
import { SolarTerm } from 'tyme4ts';
import { createTimezoneOffsetReader } from './shared/civil-time';
import { getUtcSolarTermTimestamp, historicalBeijingLabelToUtcTimestamp, utcTimestampToHistoricalBeijingLabel } from './calendar';
import { scanDiscreteTimeSegments } from './shared/time-segments';
import { trueSolarClockTimestamp } from './shared/divination-clock';

const HOUR = 3_600_000, DAY = 24 * HOUR, OFFSET = 8 * HOUR;
export type TrueSolarClockBasis = 'utc' | 'historical-beijing-label' | 'local-apparent';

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
      if (allowIanaOffsetSeconds && settings.timeZoneId && Number.isFinite(offset) && offset >= -12 && offset <= 14) {
        return Math.round(offset * 3600) * 1000;
      }
      if (!Number.isFinite(offset) || offset < -12 || offset > 14 || Math.abs(offset * 60 - Math.round(offset * 60)) >= 1e-8) throw inputError('地方时区须为 UTC-12 至 UTC+14 的整分钟偏移。', 'timezone');
      return Math.round(offset * 60) * 60_000;
    };
    for (const { startTimestamp: from, endTimestamp: to, state: { key: offset } } of scanDiscreteTimeSegments(start, end, (timestamp) => ({ key: offsetAt(timestamp) }))) {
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
        return utcTimestampToHistoricalBeijingLabel(
          trueSolarTime(new Date(historicalBeijingLabelToUtcTimestamp(raw)), longitude).effectiveTimestamp,
        );
      }
      const solar = trueSolarTime(new Date(raw), longitude);
      // 六爻的日时柱与历法背景使用同一当地整秒钟表。
      return trueSolarClockBasis === 'local-apparent'
        ? trueSolarClockTimestamp(raw, longitude, solar.equationOfTimeMinutes)
        : solar.effectiveTimestamp;
    };
    const firstSecond = start / 1000, lastSecond = end / 1000 - 1;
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
  const year = new Date(start + OFFSET).getUTCFullYear();
  const termYears = termTimestampBasis === 'historical-beijing-label'
    ? [year - 1, year, year + 1].filter((termYear) => termYear >= 1 && termYear <= 10000)
    : [year, year + 1];
  for (const termYear of termYears) for (let index = termYear === 1 ? 1 : 0; index < (termYear === 10000 ? 1 : 24); index++) {
    const utcInstant = getUtcSolarTermTimestamp(SolarTerm.fromIndex(termYear, index));
    const instant = termTimestampBasis === 'historical-beijing-label' ? utcTimestampToHistoricalBeijingLabel(utcInstant) : utcInstant;
    for (const days of termOffsetsDays) add(instant + days * DAY);
  }
  return [...result].sort((a, b) => a - b);
}

