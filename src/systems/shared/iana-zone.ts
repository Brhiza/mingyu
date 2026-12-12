import { inputError } from '../../core/domain-error-base';
import type { CivilDateTimeParts } from './fixed-offset-time';

const HOUR_MS = 3_600_000;
const bucketMs = 2 * HOUR_MS;
const firstCachedInstant = Date.UTC(1900, 0, 1);
const maxDateMs = 8_640_000_000_000_000;
const maxCachedZones = 128;
const maxCachedBuckets = 2_048;
type OffsetBucket = { start: number; end: number };
export type ZoneReader = { format: Intl.DateTimeFormat; readOffset: (instant: number) => number };
const zoneReaders = new Map<string, ZoneReader>();

function formatter(timeZoneId: string) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneId, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23', era: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  catch { throw inputError(`无法识别 IANA 时区 ${timeZoneId}。`, 'timeZoneId'); }
}

export function partsAt(format: Intl.DateTimeFormat, timestamp: number): CivilDateTimeParts {
  let year = NaN, month = NaN, day = NaN, hour = NaN, minute = NaN, second = NaN, bc = false;
  for (const { type, value } of format.formatToParts(new Date(timestamp))) {
    switch (type) {
      case 'year': year = Number(value); break;
      case 'month': month = Number(value); break;
      case 'day': day = Number(value); break;
      case 'hour': hour = Number(value); break;
      case 'minute': minute = Number(value); break;
      case 'second': second = Number(value); break;
      case 'era': bc = value === 'BC'; break;
    }
  }
  // Intl uses 1 BC for astronomical year zero. Offset probes can cross that
  // boundary even though the public civil-date input starts at 1 AD.
  return { year: bc ? 1 - year : year, month, day, hour, minute, second };
}

function utcFromParts(value: CivilDateTimeParts): number {
  const date = new Date(0);
  date.setUTCFullYear(value.year, value.month - 1, value.day);
  date.setUTCHours(value.hour, value.minute, value.second, 0);
  return date.getTime();
}

function offsetAt(format: Intl.DateTimeFormat, value: number) {
  return (utcFromParts(partsAt(format, value)) - Math.floor(value / 1000) * 1000) / HOUR_MS;
}

export function getZoneReader(timeZoneId: string): ZoneReader {
  const cached = zoneReaders.get(timeZoneId);
  if (cached) {
    zoneReaders.delete(timeZoneId);
    zoneReaders.set(timeZoneId, cached);
    return cached;
  }
  const format = formatter(timeZoneId);
  const buckets = new Map<number, OffsetBucket>();
  const readOffset = (instant: number) => {
    if (!Number.isFinite(instant) || Math.abs(instant) > maxDateMs) throw inputError('历史时区参考时间不是有效日期。');
    if (instant < firstCachedInstant || instant >= maxDateMs - 48 * HOUR_MS || (instant < 0 && !Number.isInteger(instant))) {
      return offsetAt(format, instant);
    }
    const index = Math.floor(instant / bucketMs);
    let bucket = buckets.get(index);
    if (!bucket) {
      const start = buckets.get(index - 1)?.end ?? offsetAt(format, index * bucketMs);
      const end = buckets.get(index + 1)?.start ?? offsetAt(format, (index + 1) * bucketMs);
      bucket = { start, end };
      if (buckets.size >= maxCachedBuckets) buckets.delete(buckets.keys().next().value!);
      buckets.set(index, bucket);
    }
    // Post-1900 tzdb transitions are separated by more than two hours. A
    // changed endpoint means the bucket needs an exact probe at the instant.
    return bucket.start === bucket.end ? bucket.start : offsetAt(format, instant);
  };
  if (zoneReaders.size >= maxCachedZones) zoneReaders.delete(zoneReaders.keys().next().value!);
  const reader = { format, readOffset };
  zoneReaders.set(timeZoneId, reader);
  return reader;
}

/** 对同一时区的多个瞬时复用格式器；返回小时为单位的历史偏移。 */
export function createTimezoneOffsetReader(timeZoneId: string) {
  const zone = timeZoneId?.trim();
  if (!zone) throw inputError('IANA 时区名不能为空。');
  return getZoneReader(zone).readOffset;
}

export function getHistoricalTimezoneOffsetAt(date: Date, timeZoneId: string) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw inputError('历史时区参考时间不是有效日期。');
  if (!timeZoneId?.trim()) throw inputError('IANA 时区名不能为空。');
  return createTimezoneOffsetReader(timeZoneId)(date.getTime());
}
