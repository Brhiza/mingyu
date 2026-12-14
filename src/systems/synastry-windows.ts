import type { FortuneScope } from '../router-model/fortune-scope';
import { lunarYearStartBeijing } from './lunar-calendar';
import { BEIJING_TIMEZONE_HOURS, createUtcTimestamp, getBeijingYear } from './shared/fixed-offset-time';
import { clipFlowWindow } from './shared/flow-window';

type Window = { startTimestamp: number; endTimestamp: number };
const midnight = (year: number, month: number, day = 1) => createUtcTimestamp(year, month - 1, day, -BEIJING_TIMEZONE_HOURS);

/** 自动合盘以北京时间解释题中公历日。年号仍按各自原盘规则，不能把公历一月直接套在同号流年上。 */
export function synastryCivilWindows(scope: FortuneScope) {
  let windows: Window[];
  if (scope.calendarPeriods) {
    windows = scope.calendarPeriods.ranges.map(({ start, end }) => ({
      startTimestamp: midnight(start.year, start.month, start.day),
      endTimestamp: midnight(end.year, end.month, end.day + 1),
    }));
  } else if (scope.dates.length) {
    const dates = scope.anchorDate ? [scope.anchorDate] : scope.dates;
    windows = dates.map(({ year, month, day }) => ({
      startTimestamp: midnight(year, month, day), endTimestamp: midnight(year, month, day + 1),
    }));
  } else if (scope.explicitMonths?.length || scope.springFestival || scope.focus === 'month-term') {
    windows = (scope.explicitMonths?.length ? scope.explicitMonths : scope.months).map(({ year, month }) => ({
      startTimestamp: midnight(year, month), endTimestamp: midnight(year, month + 1),
    }));
  } else return undefined;
  const festival = scope.springFestival;
  const boundary = festival && lunarYearStartBeijing(festival.year);
  const merged: Window[] = [];
  for (const part of windows.sort((a, b) => a.startTimestamp - b.startTimestamp)) {
    if (boundary !== undefined && festival?.side === 'before') part.endTimestamp = Math.min(part.endTimestamp, boundary);
    if (boundary !== undefined && festival?.side === 'after') part.startTimestamp = Math.max(part.startTimestamp, boundary);
    if (part.endTimestamp <= part.startTimestamp) continue;
    const last = merged.at(-1);
    if (last && part.startTimestamp <= last.endTimestamp) last.endTimestamp = Math.max(last.endTimestamp, part.endTimestamp);
    else merged.push(part);
  }
  return merged;
}

/** 紫微的出生地时钟、换年法可不同，同一公历年初可能仍在前一流年。 */
export function ziweiYearsForWindows(windows: readonly Window[]) {
  const years = new Set<number>();
  for (const part of windows) {
    const last = getBeijingYear(part.endTimestamp - 1);
    for (let year = getBeijingYear(part.startTimestamp) - 1; year <= last; year++) years.add(year);
  }
  return [...years].sort((a, b) => a - b);
}

export function withinSynastryWindows<T extends Window>(part: T, windows?: readonly Window[]) {
  return windows ? windows.flatMap(window => clipFlowWindow(part, window)) : [part];
}

export function synastryCoverage(windows: readonly Window[], periods: readonly Window[]) {
  const duration = (parts: readonly Window[]) => parts.reduce((ms, p) => ms + p.endTimestamp - p.startTimestamp, 0);
  return !periods.length ? '问期内没有双方共同可用的岁运区间。'
    : duration(periods) < duration(windows) ? '仅列问期与双方岁运实际重合的部分。' : '';
}
