import { Astronomy } from './engine';
import { inputError } from '../../core/domain-error-base';
import { createTimezoneOffsetReader, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/civil-time';

/** 太阳上中天时角为零；民用重历日可有多个正午。 */
export function solarNoons(
  start: number,
  end: number,
  latitude: number,
  longitude: number,
  timezone: number,
  timeZoneId?: string,
  intervals?: ReadonlyArray<{ startUtcMs: number; endUtcMs: number }>,
) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    throw inputError('太阳正午查询范围无效。', 'range');
  }
  if (!Number.isFinite(latitude) || Math.abs(latitude) >= 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw inputError('太阳正午计算不支持南北极点（|纬度| >= 90°）或无效经纬度。', !Number.isFinite(latitude) || Math.abs(latitude) >= 90 ? 'latitude' : 'longitude');
  }
  const observer = new Astronomy.Observer(latitude, longitude, 0);
  const offsetAt = timeZoneId ? createTimezoneOffsetReader(timeZoneId) : () => timezone;
  const events: Array<{ utcTimestamp: number; utcDateTime: string; localDateTime: string; timezone: number }> = [];
  const maxEvents = Math.max(16, Math.ceil((end - start) / 86_400_000) * 2 + 4);
  for (let cursor = start; cursor < end;) {
    const instant = Astronomy.SearchHourAngle(Astronomy.Body.Sun, observer, 0, new Date(cursor), 1).time.date.getTime();
    if (instant >= end) break;
    if (instant < cursor) throw new Error('太阳正午搜索未按真实瞬时递增。');
    if (!intervals || intervals.some((span) => instant >= span.startUtcMs && instant < span.endUtcMs)) {
      const offset = offsetAt(instant);
      events.push({ utcTimestamp: instant, utcDateTime: new Date(instant).toISOString(), timezone: offset,
        localDateTime: formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(instant), offset)) });
      if (events.length > maxEvents) throw new Error('太阳正午数量异常。');
    }
    cursor = instant + 1000;
  }
  return events;
}
