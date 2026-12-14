import { birthTimezoneMinutes, chinaDstCivilOffsetAt, type BirthClock } from '../../birth-time';
import { civilDateTimeToUtcTimestamp, civilOffsetSegments, createTimezoneOffsetReader, formatCivilDateTime,
  formatFixedTimezoneOffset, getCivilDateTimeAtFixedOffset, shiftUtcTimestampByTimezone, type CivilDateTimeParts } from '../../shared/civil-time';

export type LifetimeZone = Pick<BirthClock, 'timezone' | 'timeZoneId' | 'applyChinaDst'>;

/** 生日、分限和流运按各自瞬时的当地钟表，排盘回拨后的偏移不能用于显示民用日期。 */
export function lifetimeCivilOffsetAt(timestamp: number, zone: LifetimeZone) {
  if (zone.applyChinaDst) return chinaDstCivilOffsetAt(timestamp);
  if (!zone.timeZoneId) return birthTimezoneMinutes(zone.timezone ?? 8) / 60;
  return createTimezoneOffsetReader(zone.timeZoneId)(timestamp);
}

export function lifetimeLocalTime(timestamp: number, zone: LifetimeZone) {
  const offset = lifetimeCivilOffsetAt(timestamp, zone);
  return formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(timestamp), offset)) + formatFixedTimezoneOffset(offset);
}

/** 分限为连续时间轴。周年回拨取首次抵达，跳时取越过目标的首秒；出生本身直接使用已消歧的瞬时。 */
export function firstLifetimeWallBoundary(parts: CivilDateTimeParts, zone: LifetimeZone) {
  const wall = civilDateTimeToUtcTimestamp(parts, 0);
  const readOffset = (instant: number) => lifetimeCivilOffsetAt(instant, zone);
  if (!zone.timeZoneId && !zone.applyChinaDst) return shiftUtcTimestampByTimezone(wall, -readOffset(wall));
  const from = shiftUtcTimestampByTimezone(wall, -36), to = shiftUtcTimestampByTimezone(wall, 36);
  for (const { start, end, offset } of civilOffsetSegments(from, to, readOffset)) {
    const candidate = Math.max(start, shiftUtcTimestampByTimezone(wall, -offset));
    if (candidate < end) return candidate;
  }
  throw new RangeError('未能定位分限的当地民用时刻。');
}

export function lifetimeStageTime(startTimestamp: number, endTimestamp: number, zone: LifetimeZone) {
  const startDateTime = lifetimeLocalTime(startTimestamp, zone);
  return { startTimestamp, endTimestamp, endExclusive: true as const, startDateTime,
    endDateTimeExclusive: lifetimeLocalTime(endTimestamp, zone),
    calendarStart: startDateTime.slice(0, 10), calendarEnd: lifetimeLocalTime(endTimestamp - 1, zone).slice(0, 10) };
}
