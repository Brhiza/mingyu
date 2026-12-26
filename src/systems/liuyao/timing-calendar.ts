import { timingQuestion } from '../../router-model/question-clean';
import { trueSolarTime } from '../astronomy/true-solar';
import { EARTHLY_BRANCHES, getSolarTermBoundaries, getSolarTermPillarsAt } from '../calendar';
import { resolveLiuyaoZiHourMode } from '../defaults';
import { getSixtyCycleIndex, getSixtyCycleName } from '../ganzhi-foundation';
import { formatBeijingDateTime } from '../shared/fixed-offset-time';
import { trueSolarClockTimestamp } from '../shared/resolved-instant';
import type { LiuyaoData } from './types';

function chartClock(data: LiuyaoData, timestamp: number) {
  const tc = data.timeContext;
  if (!tc) return new Date(timestamp + (data.timezoneOffsetMinutes ?? 480) * 60_000);
  const equation = timestamp === data.timestamp ? tc.equationOfTimeMinutes
    : trueSolarTime(new Date(timestamp), tc.longitude).equationOfTimeMinutes;
  return new Date(trueSolarClockTimestamp(timestamp, tc.longitude, equation));
}

/** 日柱的公历标签，23 点已经起次日柱时只前移一次。 */
function dayLabel(data: LiuyaoData, timestamp: number) {
  const clock = chartClock(data, timestamp);
  if (resolveLiuyaoZiHourMode(data.ziHourMode) === '23:00' && clock.getUTCHours() === 23) {
    clock.setUTCDate(clock.getUTCDate() + 1);
  }
  return clock.setUTCHours(0, 0, 0, 0);
}

/** 按十二支同余直接求各自首次到日。出月条件以实际交节所在日柱为下界。 */
export function formatNearestBranchDates(
  data: LiuyaoData,
  targets: readonly string[],
  options?: { requireNextXun?: boolean; fromTimestamp?: number; verbose?: boolean },
) {
  const current = getSixtyCycleIndex(data.ganzhi.day);
  const civilYear = chartClock(data, data.timestamp).getUTCFullYear();
  const start = dayLabel(data, data.timestamp);
  const first = Math.max(1, options?.requireNextXun ? 10 - current % 10 : 1,
    options?.fromTimestamp === undefined ? 1 : (dayLabel(data, options.fromTimestamp) - start) / 86_400_000);
  const offsets = [...new Set(targets)].map(b => EARTHLY_BRANCHES.indexOf(b)).filter(index => index >= 0)
    .map(index => first + (index - (current + first) % 12 + 12) % 12)
    .sort((a, b) => a - b);
  return offsets.map(offset => {
    const date = new Date(start + offset * 86_400_000);
    const prefix = date.getUTCFullYear() === civilYear
      ? '' : `${date.getUTCFullYear()}/`;
    const gz = getSixtyCycleName((current + offset) % 60);
    return `${prefix}${date.getUTCMonth() + 1}/${date.getUTCDate()}${options?.verbose ? ` ${gz}日` : gz}`;
  }).join('、');
}

export function brokenMonthTiming(data: LiuyaoData, branch: string, combine: string) {
  const next = getSolarTermBoundaries(data.timestamp, 'jie').next;
  const he = formatNearestBranchDates(data, [combine]);
  if (!next) return he;
  const fill = formatNearestBranchDates(data, [branch], { fromTimestamp: next.utcTimestamp });
  return `合破${he}；北京时间${formatBeijingDateTime(new Date(next.utcTimestamp))}交${next.term.getName()}后填实${fill}`;
}

export function remainingMonthWindow(data: LiuyaoData, question: string, describe: (branch: string) => string) {
  const text = timingQuestion(question);
  if (!/(?:年底前|今年底|(?<![\d一二三四五六七八九十两半多])年内)/u.test(text)
    || /农历|阴历|明年|后年|去年|\d{4}年/u.test(text)) return;
  const civil = /年底前|今年底|公历年内|今年内/u.test(text);
  const year = chartClock(data, data.timestamp).getUTCFullYear();
  const months: string[] = [];
  let cursor = data.timestamp;
  for (;;) {
    const next = getSolarTermBoundaries(cursor, 'jie').next;
    if (!next || next.utcTimestamp <= cursor) break;
    cursor = next.utcTimestamp;
    if (civil ? chartClock(data, cursor).getUTCFullYear() !== year : next.term.getName() === '立春') break;
    const branch = getSolarTermPillarsAt(cursor).month[1]!;
    months.push(`${describe(branch)}自${formatBeijingDateTime(new Date(cursor))}${next.term.getName()}`);
  }
  return `${civil ? '本盘公历年内' : '本立春岁内'}余月交节（北京时间）：${months.join('；') || '本月后无新交节'}`;
}
