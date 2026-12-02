// Resolve fixed offsets and IANA wall-clock times without retaining timezone diagnostic scaffolding.
import {
  HOUR_MS,
  assertFixedTimezoneHours,
  civilDateTimeToUtcTimestamp,
  formatCivilDateTime,
  formatFixedTimezoneOffset,
  getCivilDateTimeAtFixedOffset,
  shiftUtcTimestampByTimezone,
  validateCivilDate,
  type CivilDateParts,
  type CivilDateTimeParts,
  type CivilTimeZoneInput,
} from './fixed-offset-time';

export * from './fixed-offset-time';

type CivilInput = CivilDateTimeParts & CivilTimeZoneInput;
const pad = (value: number) => String(value).padStart(2, '0');
const bucketMs = 2 * HOUR_MS;
const firstCachedInstant = Date.UTC(1900, 0, 1);
const maxDateMs = 8_640_000_000_000_000;
const maxCachedZones = 128;
const maxCachedBuckets = 2_048;
type OffsetBucket = { start: number; end: number };
type ZoneReader = { format: Intl.DateTimeFormat; readOffset: (instant: number) => number };
const zoneReaders = new Map<string, ZoneReader>();

function validate(value: CivilDateTimeParts) {
  validateCivilDate(value);
  if (![value.hour, value.minute, value.second].every(Number.isInteger) || value.hour < 0 || value.hour > 23 || value.minute < 0 || value.minute > 59 || value.second < 0 || value.second > 59) throw new Error('当地钟表时间需使用有效的 24 小时时分秒。');
}
function formatter(timeZoneId: string) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneId, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23', era: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  catch { throw new RangeError(`无法识别 IANA 时区 ${timeZoneId}。`); }
}
function partsAt(format: Intl.DateTimeFormat, timestamp: number): CivilDateTimeParts {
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
function timestamp(value: CivilDateTimeParts) { return civilDateTimeToUtcTimestamp(value, 0); }
function offsetAt(format: Intl.DateTimeFormat, value: number) { return (timestamp(partsAt(format, value)) - Math.floor(value / 1000) * 1000) / HOUR_MS; }
function getZoneReader(timeZoneId: string): ZoneReader {
  const cached = zoneReaders.get(timeZoneId);
  if (cached) {
    zoneReaders.delete(timeZoneId);
    zoneReaders.set(timeZoneId, cached);
    return cached;
  }
  const format = formatter(timeZoneId);
  const buckets = new Map<number, OffsetBucket>();
  const readOffset = (instant: number) => {
    if (!Number.isFinite(instant) || Math.abs(instant) > maxDateMs) throw new Error('历史时区参考时间不是有效日期。');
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
  if (!zone) throw new Error('IANA 时区名不能为空。');
  return getZoneReader(zone).readOffset;
}
/** Resolve the civil day at a reference instant, preferring the native's zone. */
export function civilDateAtReference(reference: string | Date, zone: CivilTimeZoneInput = {}, defaultOffset = 0): CivilDateParts {
  const date = typeof reference === 'string' ? new Date(reference) : reference;
  const isoOffset = typeof reference === 'string' ? /([+-])(\d{2}):?(\d{2})$/.exec(reference) : null;
  const offset = zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId)(date.getTime())
    : zone.timezone ?? (isoOffset ? (isoOffset[1] === '-' ? -1 : 1) * (Number(isoOffset[2]) + Number(isoOffset[3]) / 60) : defaultOffset);
  const { year, month, day } = getCivilDateTimeAtFixedOffset(date, offset);
  return { year, month, day };
}

function candidates(value: CivilDateTimeParts, { format, readOffset }: ZoneReader) {
  const wall = timestamp(value), offsets = new Set<number>();
  // The ±24-hour search covers every IANA offset, including date-line moves.
  // Six-hour probes collect both sides of any transition in that search.
  const historical = wall - 24 * HOUR_MS < firstCachedInstant;
  const span = historical ? 36 : 24;
  for (let hour = -span; hour <= span; hour += historical ? 1 : 6) offsets.add(readOffset(wall + hour * HOUR_MS));
  return [...offsets].map((offset) => ({ offset, timestamp: shiftUtcTimestampByTimezone(wall, -offset) }))
    .filter((item) => timestamp(partsAt(format, item.timestamp)) === wall)
    .sort((a, b) => a.timestamp - b.timestamp);
}
export function listCivilTimeCandidates(input: CivilDateTimeParts & { timeZoneId: string }) {
  const localTime = { year: input.year, month: input.month, day: input.day, hour: input.hour, minute: input.minute, second: input.second };
  validate(localTime);
  const timeZoneId = input.timeZoneId?.trim();
  if (!timeZoneId) throw new Error('IANA 时区名不能为空。');
  return candidates(localTime, getZoneReader(timeZoneId)).map(({ offset, timestamp: utcTimestamp }) => ({ offset, utcTimestamp }));
}
export function getHistoricalTimezoneOffsetAt(date: Date, timeZoneId: string) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('历史时区参考时间不是有效日期。');
  if (!timeZoneId?.trim()) throw new Error('IANA 时区名不能为空。');
  return createTimezoneOffsetReader(timeZoneId)(date.getTime());
}
export function resolveCivilTime(input: CivilInput) {
  const localTime = { year: input.year, month: input.month, day: input.day, hour: input.hour, minute: input.minute, second: input.second };
  validate(localTime);
  if (input.timezone !== undefined) assertFixedTimezoneHours(input.timezone);
  const timeZoneId = input.timeZoneId?.trim();
  if (input.timeZoneId !== undefined && !timeZoneId) throw new Error('IANA 时区名不能为空。');
  let timezone = input.timezone, utcTimestamp: number;
  if (timeZoneId) {
    const matches = candidates(localTime, getZoneReader(timeZoneId));
    if (!matches.length) throw new Error(`${timeZoneId} 的当地钟表时间 ${formatCivilDateTime(localTime)} 不存在，通常由夏令时跳时造成。`);
    if (matches.length > 1 && timezone === undefined) throw new Error(`${timeZoneId} 的当地钟表时间 ${formatCivilDateTime(localTime)} 存在夏令时回拨歧义，请同时提供与原始记录一致的 timezone 固定偏移。`);
    const selected = timezone === undefined ? matches[0] : matches.find((item) => Math.abs(item.offset - timezone!) <= 1 / 3600);
    if (!selected) throw new Error(`timezone 固定偏移 UTC${formatFixedTimezoneOffset(timezone!)} 与 ${timeZoneId} 在该当地时刻的历史偏移不一致。`);
    timezone = selected.offset;
    utcTimestamp = selected.timestamp;
  } else {
    if (timezone === undefined) throw new Error('timezone 与 timeZoneId 至少需要提供一项。');
    utcTimestamp = civilDateTimeToUtcTimestamp(localTime, timezone);
  }
  return { localTime, localDateTime: formatCivilDateTime(localTime), timezone, ...(timeZoneId ? { timeZoneId } : {}), utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString() };
}
export function resolveCivilDayStart(input: CivilDateParts & CivilTimeZoneInput) {
  const midnight = { year: input.year, month: input.month, day: input.day, hour: 0, minute: 0, second: 0 };
  const timeZoneId = input.timeZoneId?.trim();
  if (!timeZoneId) return resolveCivilTime({ ...midnight, timezone: input.timezone, timeZoneId: input.timeZoneId });
  const { startUtcMs } = resolveCivilDayWindow(input);
  const { format, readOffset } = getZoneReader(timeZoneId);
  return resolveCivilTime({ ...partsAt(format, startUtcMs), timeZoneId, timezone: input.timezone ?? readOffset(startUtcMs) });
}

type CivilDayInterval = { startUtcMs: number; endUtcMs: number; endExclusive: true };

function collectWallIntervals(
  wallStart: number,
  wallEnd: number | undefined,
  zone: CivilTimeZoneInput,
): CivilDayInterval[] {
  const intervals: CivilDayInterval[] = [];
  const append = (startUtcMs: number, endUtcMs: number) => {
    if (startUtcMs >= endUtcMs) return;
    const previous = intervals.at(-1);
    if (previous?.endUtcMs === startUtcMs) previous.endUtcMs = endUtcMs;
    else intervals.push({ startUtcMs, endUtcMs, endExclusive: true });
  };
  if (zone.timeZoneId === undefined) {
    if (zone.timezone === undefined) throw new Error('timezone 与 timeZoneId 至少需要提供一项。');
    assertFixedTimezoneHours(zone.timezone);
    const startUtcMs = shiftUtcTimestampByTimezone(wallStart, -zone.timezone);
    const endUtcMs = wallEnd !== undefined ? shiftUtcTimestampByTimezone(wallEnd, -zone.timezone) : shiftUtcTimestampByTimezone(wallStart, 36);
    append(startUtcMs, endUtcMs);
  } else {
    const readOffset = createTimezoneOffsetReader(zone.timeZoneId);
    const probeEnd = wallEnd ?? wallStart;
    const limit = shiftUtcTimestampByTimezone(probeEnd, 36);
    // Probe offsets hourly, then locate each IANA transition to the second.
    for (let start = shiftUtcTimestampByTimezone(wallStart, -36); start < limit;) {
      const offset = readOffset(start);
      let end = Math.min(start + HOUR_MS, limit);
      if (readOffset(end) !== offset) {
        let left = start;
        while (end - left > 1000) {
          const mid = left + Math.floor((end - left) / 2000) * 1000;
          if (readOffset(mid) === offset) left = mid;
          else end = mid;
        }
      }
      append(
        Math.max(start, shiftUtcTimestampByTimezone(wallStart, -offset)),
        wallEnd !== undefined ? Math.min(end, shiftUtcTimestampByTimezone(wallEnd, -offset)) : end,
      );
      start = end;
    }
  }
  return intervals;
}

/** 外层起终点是搜索范围。intervals 精确列出当地日期所属的 UTC 半开区间。 */
export function resolveCivilDayWindow(input: CivilDateParts & CivilTimeZoneInput) {
  validateCivilDate(input);
  const { year, month, day } = input;
  const wallStart = civilDateTimeToUtcTimestamp({ year, month, day }, 0);
  const wallEnd = shiftUtcTimestampByTimezone(wallStart, 24);
  const intervals = collectWallIntervals(wallStart, wallEnd, input);
  if (!intervals.length) throw new Error(`${input.timeZoneId} 的当地公历日 ${input.year}-${pad(input.month)}-${pad(input.day)} 整日不存在。`);
  return { startUtcMs: intervals[0].startUtcMs, endUtcMs: intervals.at(-1)!.endUtcMs, endExclusive: true as const, intervals };
}

/** 按时区跳变拆分当地日期零点阈值：跨午夜回拨时会产生早段与回拨间隙。 */
export function resolveCivilDateThreshold(input: CivilDateParts & CivilTimeZoneInput) {
  validateCivilDate(input);
  const wallCutoff = civilDateTimeToUtcTimestamp({ year: input.year, month: input.month, day: input.day }, 0);
  const intervals = collectWallIntervals(wallCutoff, undefined, input);
  if (!intervals.length) throw new Error(`${input.timeZoneId} 的当地公历日 ${input.year}-${pad(input.month)}-${pad(input.day)} 阈值不存在。`);
  const rollbackGaps: CivilDayInterval[] = [];
  for (let i = 0; i + 1 < intervals.length; i++) {
    rollbackGaps.push({ startUtcMs: intervals[i].endUtcMs, endUtcMs: intervals[i + 1].startUtcMs, endExclusive: true });
  }
  return {
    firstStartUtcMs: intervals[0].startUtcMs,
    mainStartUtcMs: intervals.at(-1)!.startUtcMs,
    earlyIntervals: intervals.slice(0, -1),
    rollbackGaps,
  };
}

/** 还原旧版仅按起讫当地零点（及跨整日跳过）推算的单区间民用日窗口，供历史快照复问校验。 */
export function resolveLegacyCivilDayWindow(input: CivilDateParts & CivilTimeZoneInput) {
  validateCivilDate(input);
  const startUtcMs = resolveCivilDayStart(input).utcTimestamp;
  const zone = input.timeZoneId ? { timeZoneId: input.timeZoneId } : { timezone: input.timezone };
  const base = civilDateTimeToUtcTimestamp({ year: input.year, month: input.month, day: input.day, hour: 0, minute: 0, second: 0 }, 0);
  for (let delta = 1; delta <= 3; delta++) {
    const next = getCivilDateTimeAtFixedOffset(new Date(base + delta * 24 * HOUR_MS), 0);
    try {
      const endUtcMs = resolveCivilDayStart({ year: next.year, month: next.month, day: next.day, ...zone }).utcTimestamp;
      if (endUtcMs > startUtcMs) return { startUtcMs, endUtcMs, endExclusive: true as const };
    } catch {
      // 忽略整日跳过（例如 Pacific/Apia 2011-12-30），继续探测下一日零点。
    }
  }
  throw new Error(`无法确定 ${input.year}-${pad(input.month)}-${pad(input.day)} 的旧版民用日窗口终点。`);
}
