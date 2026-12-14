import { resolveCivilDateThreshold, type CivilDateParts, type CivilTimeZoneInput } from '../shared/civil-time';

/** 当地公历日区间 [first, limit) 的完整 UTC 原像。年月界回拨到前一日时，
 * 首日的回拨间隙属于窗外，终点日的回拨间隙属于窗内；整日跳过可以没有交集。
 * 此处按日期判断，生日换岁等一次性钟点另按周年规则处理。 */
export function skyCivilIntervals(first: CivilDateParts, limit: CivilDateParts, zone: CivilTimeZoneInput) {
  const start = resolveCivilDateThreshold({ ...zone, ...first });
  const end = resolveCivilDateThreshold({ ...zone, ...limit });
  const intervals = [...start.earlyIntervals];
  if (start.mainStartUtcMs < end.firstStartUtcMs) {
    intervals.push({ startUtcMs: start.mainStartUtcMs, endUtcMs: end.firstStartUtcMs, endExclusive: true });
  }
  intervals.push(...end.rollbackGaps);
  return intervals;
}
