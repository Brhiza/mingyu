import { birthTimezoneMinutes } from '../birth-time';
import { inputError } from '../../core/domain-error-base';
import { getSolarTermBoundary } from '../calendar';
import type { z } from 'zod';
import type { qizhengInput } from '../../schemas/index';
import { createTimezoneOffsetReader, formatCivilDateTime, getCivilDateTimeAtFixedOffset, parseIsoTimestamp, resolveCivilDayWindow, resolveCivilTime } from '../shared/civil-time';
import { skyCivilIntervals } from '../astronomy/civil-windows';

type Input = z.infer<typeof qizhengInput>;
type Flow = NonNullable<Input['flow']>;
const lichun = (year: number) => getSolarTermBoundary(year, 3).utcTimestamp;

/** 流曜使用目标日期的时区偏移；出生时用于夏令时消歧的偏移不沿用到流年。 */
export function resolveFlowTime(flow: Flow, birth: Input['birth']) {
  const zone = birth.timeZoneId;
  const offsetAt = zone ? createTimezoneOffsetReader(zone) : () => birthTimezoneMinutes(birth.timezone!) / 60;
  let timestamp: number, flowYear: number, note: string;
  if (flow.kind === 'year') {
    timestamp = lichun(flow.year);
    flowYear = flow.year; note = '年度流曜取立春交节瞬时；不代表整年。';
  } else if (flow.kind === 'instant') {
    timestamp = parseIsoTimestamp(flow.at);
    const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), offsetAt(timestamp));
    if (local.year < 1900 || local.year > 2200) throw inputError('流曜当地年份须在 1900 至 2200 之间。', 'flow');
    flowYear = local.year; note = '流曜取指定瞬时；不代表整日或整个周期。';
  } else {
    const clock = flow.kind === 'day' ? flow.clock : undefined;
    const time = resolveCivilTime({ year: flow.year, month: flow.month, day: flow.kind === 'day' ? flow.day : 15,
      hour: clock?.hour ?? 12, minute: clock?.minute ?? 0, second: clock?.second ?? 0,
      ...(zone ? { timeZoneId: zone, ...(flow.kind === 'day' && flow.timezone !== undefined ? { timezone: flow.timezone } : {}) } : { timezone: birth.timezone }) });
    timestamp = time.utcTimestamp; flowYear = flow.year;
    note = flow.kind === 'month' ? '月度流曜取当地 15 日正午；不代表整月。' : clock ? '日度流曜取指定当地时刻；不代表整日。' : '日度流曜取当地正午；不代表整日。';
  }
  const timezone = offsetAt(timestamp);
  const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  return { kind: flow.kind, flowYear, timestamp, utcDateTime: new Date(timestamp).toISOString(), localDateTime: formatCivilDateTime(local), timezone, note };
}

/** 年度按立春，月度与日度按当地公历边界。跨午夜回拨时按实际日期归属分段。 */
export function resolveFlowWindow(flow: Flow, birth: Input['birth'], target: ReturnType<typeof resolveFlowTime>) {
  if (flow.kind === 'year') return { mode: 'yearly' as const, startUtcMs: lichun(flow.year), endUtcMs: lichun(flow.year + 1) };
  const zone = birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: birth.timezone };
  const local = getCivilDateTimeAtFixedOffset(new Date(target.timestamp), target.timezone);
  if (flow.kind === 'month') {
    const intervals = skyCivilIntervals({ year: flow.year, month: flow.month, day: 1 },
      { year: flow.year + Number(flow.month === 12), month: flow.month % 12 + 1, day: 1 }, zone);
    if (!intervals.length) throw inputError('流曜月份没有有效的当地日期。', 'flow');
    return { mode: 'monthly' as const, startUtcMs: intervals[0].startUtcMs, endUtcMs: intervals.at(-1)!.endUtcMs, intervals };
  }
  const window = resolveCivilDayWindow({ year: local.year, month: local.month, day: local.day, ...zone });
  return { mode: 'daily' as const, startUtcMs: window.startUtcMs, endUtcMs: window.endUtcMs, intervals: window.intervals };
}
