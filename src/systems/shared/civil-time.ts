// Resolve fixed offsets and IANA wall-clock times without retaining timezone diagnostic scaffolding.
import { inputError } from '../../core/domain-error-base';
import {
  HOUR_MS,
  assertFixedTimezoneHours,
  civilDateTimeToUtcTimestamp,
  formatCivilDateTime,
  formatFixedTimezoneOffset,
  getCivilDateTimeAtFixedOffset,
  parseIsoOffsetHours,
  parseIsoTimestamp,
  shiftUtcTimestampByTimezone,
  validateCivilDate,
  type CivilDateParts,
  type CivilDateTimeParts,
  type CivilTimeZoneInput,
} from './fixed-offset-time';

import {
  createTimezoneOffsetReader,
  getHistoricalTimezoneOffsetAt,
  getZoneReader,
  partsAt,
  type ZoneReader,
} from './iana-zone';

export * from './fixed-offset-time';
export { createTimezoneOffsetReader, getHistoricalTimezoneOffsetAt };

type CivilInput = CivilDateTimeParts & CivilTimeZoneInput;
const firstCachedInstant = Date.UTC(1900, 0, 1);
const pad = (value: number) => String(value).padStart(2, '0');
function validate(value: CivilDateTimeParts) {
  validateCivilDate(value);
  if (![value.hour, value.minute, value.second].every(Number.isInteger) || value.hour < 0 || value.hour > 23 || value.minute < 0 || value.minute > 59 || value.second < 0 || value.second > 59) throw inputError('当地钟表时间需使用有效的 24 小时时分秒。');
}
function timestamp(value: CivilDateTimeParts) { return civilDateTimeToUtcTimestamp(value, 0); }
/** Resolve the civil day at a reference instant, preferring the native's zone. */
export function civilDateAtReference(reference: string | Date, zone: CivilTimeZoneInput = {}, defaultOffset = 0): CivilDateParts {
  const date = typeof reference === 'string' ? new Date(parseIsoTimestamp(reference)) : reference;
  const isoOffset = typeof reference === 'string' ? parseIsoOffsetHours(reference) : undefined;
  const offset = zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId)(date.getTime())
    : zone.timezone ?? isoOffset ?? defaultOffset;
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
  if (!timeZoneId) throw inputError('IANA 时区名不能为空。');
  return candidates(localTime, getZoneReader(timeZoneId)).map(({ offset, timestamp: utcTimestamp }) => ({ offset, utcTimestamp }));
}
export function resolveCivilTime(input: CivilInput) {
  const localTime = { year: input.year, month: input.month, day: input.day, hour: input.hour, minute: input.minute, second: input.second };
  validate(localTime);
  if (input.timezone !== undefined && !input.timeZoneId?.trim()) assertFixedTimezoneHours(input.timezone);
  const timeZoneId = input.timeZoneId?.trim();
  if (input.timeZoneId !== undefined && !timeZoneId) throw inputError('IANA 时区名不能为空。');
  let timezone = input.timezone, utcTimestamp: number;
  if (timeZoneId) {
    const matches = candidates(localTime, getZoneReader(timeZoneId));
    if (!matches.length) throw inputError(`${timeZoneId} 的当地钟表时间 ${formatCivilDateTime(localTime)} 不存在，通常由夏令时跳时造成。`);
    if (matches.length > 1 && timezone === undefined) throw inputError(`${timeZoneId} 的当地钟表时间 ${formatCivilDateTime(localTime)} 存在夏令时回拨歧义，请同时提供与原始记录一致的 timezone 固定偏移。`);
    const selected = timezone === undefined ? matches[0] : matches.find((item) => Math.abs(item.offset - timezone!) <= 1 / 3600);
    if (!selected) throw inputError(`timezone 固定偏移 UTC${formatFixedTimezoneOffset(timezone!)} 与 ${timeZoneId} 在该当地时刻的历史偏移不一致。`);
    timezone = selected.offset;
    utcTimestamp = selected.timestamp;
  } else {
    if (timezone === undefined) throw inputError('timezone 与 timeZoneId 至少需要提供一项。');
    utcTimestamp = civilDateTimeToUtcTimestamp(localTime, timezone);
  }
  return { localTime, localDateTime: formatCivilDateTime(localTime), timezone, ...(timeZoneId ? { timeZoneId } : {}), utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString() };
}
/** 按回拨取首次出现、跳时按偏移差顺延的策略，将墙上钟毫秒反解为唯一 UTC 瞬时。 */
export function resolveWallClockWithDstPolicy(wallMs: number, offsetAt: (timestamp: number) => number): number {
  const candidates = [-36, 36].map((hours) => shiftUtcTimestampByTimezone(wallMs, -offsetAt(wallMs + hours * HOUR_MS)));
  const exact = candidates.filter((instant) => shiftUtcTimestampByTimezone(instant, offsetAt(instant)) === wallMs);
  return exact.length ? Math.min(...exact) : Math.max(...candidates);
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

/** UTC 整秒半开区间内按偏移分段。每小时探测，遇跳时或回拨二分定位到第一秒。 */
export function* civilOffsetSegments(startUtcMs: number, limit: number, readOffset: (timestamp: number) => number) {
  for (let start = startUtcMs; start < limit;) {
    const offset = readOffset(start);
    let end = Math.min(start + HOUR_MS, limit);
    if (readOffset(end - 1000) !== offset) {
      let left = start;
      while (end - left > 1000) {
        const mid = left + Math.floor((end - left) / 2000) * 1000;
        if (readOffset(mid) === offset) left = mid;
        else end = mid;
      }
    }
    yield { start, end, offset };
    start = end;
  }
}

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
    if (zone.timezone === undefined) throw inputError('timezone 与 timeZoneId 至少需要提供一项。');
    assertFixedTimezoneHours(zone.timezone);
    const startUtcMs = shiftUtcTimestampByTimezone(wallStart, -zone.timezone);
    const endUtcMs = wallEnd !== undefined ? shiftUtcTimestampByTimezone(wallEnd, -zone.timezone) : shiftUtcTimestampByTimezone(wallStart, 36);
    append(startUtcMs, endUtcMs);
  } else {
    const readOffset = createTimezoneOffsetReader(zone.timeZoneId);
    const probeEnd = wallEnd ?? wallStart;
    const limit = shiftUtcTimestampByTimezone(probeEnd, 36);
    for (const { start, end, offset } of civilOffsetSegments(shiftUtcTimestampByTimezone(wallStart, -36), limit, readOffset)) {
      append(
        Math.max(start, shiftUtcTimestampByTimezone(wallStart, -offset)),
        wallEnd !== undefined ? Math.min(end, shiftUtcTimestampByTimezone(wallEnd, -offset)) : end,
      );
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
  if (!intervals.length) throw inputError(`${input.timeZoneId} 的当地公历日 ${input.year}-${pad(input.month)}-${pad(input.day)} 整日不存在。`);
  return { startUtcMs: intervals[0].startUtcMs, endUtcMs: intervals.at(-1)!.endUtcMs, endExclusive: true as const, intervals };
}

/** 按时区跳变拆分当地日期零点阈值：跨午夜回拨时会产生早段与回拨间隙。 */
export function resolveCivilDateThreshold(input: CivilDateParts & CivilTimeZoneInput) {
  validateCivilDate(input);
  const wallCutoff = civilDateTimeToUtcTimestamp({ year: input.year, month: input.month, day: input.day }, 0);
  const intervals = collectWallIntervals(wallCutoff, undefined, input);
  if (!intervals.length) throw inputError(`${input.timeZoneId} 的当地公历日 ${input.year}-${pad(input.month)}-${pad(input.day)} 阈值不存在。`);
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

