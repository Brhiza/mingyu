import type { FortuneScope } from '../../router-model/fortune-scope';
import { formatCivilDate, formatCivilDateTime, getCivilDateTimeAtFixedOffset, type CivilDateParts } from './fixed-offset-time';

type Window = { startTimestamp: number; endTimestamp: number };

/** 先核用户所问日期，再考虑支撑解读的相邻日、月、年。跨出生日期仍交给各盘按秒裁剪。 */
export function personalFlowScope(scope: FortuneScope, firstDay: CivilDateParts, clock: string): FortuneScope {
  if (scope.granularity === 'natal' || scope.explicitAges?.length) return scope;
  const first = formatCivilDate(firstDay);
  const dates = scope.calendarPeriods ? scope.calendarPeriods.ranges.map(range => range.end)
    : scope.anchorDate ? [scope.anchorDate] : scope.dates;
  const months = scope.explicitMonths;
  const before = dates.length ? dates.every(day => formatCivilDate(day) < first)
    : months?.length && months.every(m => m.year * 12 + m.month < firstDay.year * 12 + firstDay.month);
  if (!before || scope.calendarPeriods?.ranges.length === 0) return scope;
  const note = `所问日期早于出生日期（${clock}${first}），不列个人岁运，不用相邻日期替代。`;
  return { ...scope, dates: [], months: [], years: [], calendarPeriods: { note, ranges: [], explicitDates: [] } };
}

/** 可跨午夜回拨的月、年窗口。每个阈值从未到达开始，遇一处切点翻转一次。 */
export function flowSpans(starts: number | readonly number[], ends: number | readonly number[]) {
  // 回拨可将结束阈值的首次越界排在开始阈值的再次越界以前。跳时跨过
  // 两个阈值时相同切点翻转两次，排序后保留重复项即可消去该空段。
  const cuts = [...(typeof starts === 'number' ? [starts] : starts), ...(typeof ends === 'number' ? [ends] : ends)]
    .sort((a, b) => a - b);
  const spans: Array<{ startTimestamp: number; endTimestamp: number }> = [];
  for (let i = 0; i + 1 < cuts.length; i += 2) {
    if (cuts[i] < cuts[i + 1]) spans.push({ startTimestamp: cuts[i], endTimestamp: cuts[i + 1] });
  }
  return spans;
}

/** 年份与岁窗独立取交集，保留每一处真实开始和结束。 */
export function clipFlowWindow<T extends Window>(interval: T, range: Window): T[] {
  const startTimestamp = Math.max(interval.startTimestamp, range.startTimestamp);
  const endTimestamp = Math.min(interval.endTimestamp, range.endTimestamp);
  return startTimestamp < endTimestamp ? [{ ...interval, startTimestamp, endTimestamp }] : [];
}

/** 切点由调用方按各自流派给出，交界秒归右段。 */
export function splitTimeWindow({ startTimestamp, endTimestamp }: Window, cuts: readonly number[]) {
  if (startTimestamp >= endTimestamp) return [];
  const boundaries = [startTimestamp, ...new Set(cuts.filter(t => startTimestamp < t && t < endTimestamp)), endTimestamp]
    .sort((a, b) => a - b);
  return boundaries.slice(1).map((end, index) => ({ startTimestamp: boundaries[index]!, endTimestamp: end }));
}

/** 同题明列流年和年龄时，交集只列一次，同时保留年龄标签及该年其余时段。 */
export function annualAgeParts<T extends Window>(period: T, ages: readonly (Window & { ageLabel: string })[], wholeYear: boolean) {
  const cuts = ages.flatMap(age => [age.startTimestamp, age.endTimestamp]);
  return splitTimeWindow(period, cuts).flatMap(part => {
    const age = ages.find(a => a.startTimestamp <= part.startTimestamp && part.startTimestamp < a.endTimestamp);
    return wholeYear || age ? [{ ...period, ...part, ageLabel: age?.ageLabel ?? '' }] : [];
  });
}

export function formatBeijingInterval({ startTimestamp, endTimestamp }: Window) {
  const stamp = (ts: number) => formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(ts), 8)).replace('T', ' ');
  const left = stamp(startTimestamp), right = stamp(endTimestamp);
  const skip = left.slice(0, 10) === right.slice(0, 10) ? 11 : left.slice(0, 4) === right.slice(0, 4) ? 5 : 0;
  return `[北京${left}～${right.slice(skip)})`;
}
