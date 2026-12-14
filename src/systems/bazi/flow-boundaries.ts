import { getYearSixtyCycle, stepSixtyCycle } from '../ganzhi-foundation';
import { getSolarTermBoundary, getSolarTermPillarsAt } from '../calendar';
import { lunarYearStartBeijing } from '../lunar-calendar';
import { chinaParts, chinaTimestamp } from '../luck';
import { splitTimeWindow } from '../shared/flow-window';
import type { BaziRules } from './pillars';
import { cycleCoverage } from './decadal-window';
import { resolveBaziDayHour } from './day-hour';

export type BaziFlowRules = Pick<BaziRules, 'yearBoundary' | 'solarTermMode' | 'ziHourMode' | 'nightZiStemMode'>;

type CycleWindow = { startTimestamp: number; endTimestamp: number; latestStartTimestamp?: number; earliestEndTimestamp?: number };

export function cycleAt<T extends CycleWindow>(cycles: readonly T[] | undefined, timestamp: number) {
  return cycles?.find(c => cycleCoverage(c, timestamp) === 'certain');
}

/** 未知时辰须把可能交运与全体已交运分开。 */
export function baziCycleCuts(cycles: readonly CycleWindow[] = []) {
  return cycles.flatMap(c => [c.startTimestamp, c.latestStartTimestamp ?? c.startTimestamp,
    c.earliestEndTimestamp ?? c.endTimestamp, c.endTimestamp]);
}

export function baziCycleWindows<T extends CycleWindow>(window: CycleWindow, cycles: readonly T[] = []) {
  return splitTimeWindow(window, baziCycleCuts(cycles)).map(segment => ({
    ...segment,
    cycle: cycleAt(cycles, segment.startTimestamp),
    uncertain: cycles.some(c => cycleCoverage(c, segment.startTimestamp) === 'possible'),
  }));
}

/** 大运交脱只数相邻两步之间的转换，起运本身不算。窗口可不连续。 */
export function baziCycleTransitions<T extends { startTimestamp: number; latestStartTimestamp?: number }>(cycles: readonly T[], windows: readonly CycleWindow[]) {
  return cycles.flatMap((current, i) => i > 0 && windows.some((window) =>
    current.startTimestamp < window.endTimestamp && (current.latestStartTimestamp ?? current.startTimestamp) >= window.startTimestamp)
    ? [{ previous: cycles[i - 1], current }] : []);
}

export function baziYearWindow(firstYear: number, endYearExclusive: number, rules?: BaziFlowRules): CycleWindow {
  return {
    startTimestamp: getBaziFortuneYearStart(firstYear, rules?.yearBoundary, rules?.solarTermMode),
    endTimestamp: getBaziFortuneYearStart(endYearExclusive, rules?.yearBoundary, rules?.solarTermMode),
  };
}

export function baziChinaCivilMidnight(timestamp: number) {
  const { year, month, day } = chinaParts(timestamp);
  return chinaTimestamp({ year, month, day, hour: 0, minute: 0, second: 0 });
}

/** 同一交节瞬时，依原盘选择精确秒或北京时间当日零点。 */
export function baziBeijingTermCut(timestamp: number, rules?: Pick<BaziFlowRules, 'solarTermMode'>) {
  return rules?.solarTermMode === 'civil-day' ? baziChinaCivilMidnight(timestamp) : timestamp;
}

export function getBaziFortuneYearStart(
  year: number,
  yearBoundary: BaziRules['yearBoundary'] = 'lichun',
  solarTermMode: BaziRules['solarTermMode'] = 'exact-instant',
): number {
  if (yearBoundary === 'lunar-new-year') return lunarYearStartBeijing(year);
  // 节气年索引 0 是公历上一年的冬至。
  const { utcTimestamp } = getSolarTermBoundary(year, yearBoundary === 'dongzhi' ? 0 : 3);
  return baziBeijingTermCut(utcTimestamp, { solarTermMode });
}

export function flowYearAtBeijingInstant(timestamp: number, rules?: BaziFlowRules) {
  const year = chinaParts(timestamp).year;
  const boundary = rules?.yearBoundary;
  if (timestamp < getBaziFortuneYearStart(year, boundary, rules?.solarTermMode)) return year - 1;
  if (boundary === 'dongzhi' && timestamp >= getBaziFortuneYearStart(year + 1, boundary, rules?.solarTermMode)) return year + 1;
  return year;
}

/** 个人流柱以北京时间为基准。年、月取各自边界，日时读取采样时刻本身。 */
export function baziFlowAtBeijingInstant(timestamp: number, rules?: BaziFlowRules) {
  const termTs = rules?.solarTermMode === 'civil-day' ? baziChinaCivilMidnight(timestamp) + 86_399_000 : timestamp;
  const flowYear = flowYearAtBeijingInstant(timestamp, rules);
  const month = getSolarTermPillarsAt(termTs).month;
  return { termTs, flowYear, year: getYearSixtyCycle(flowYear), month, ...resolveBaziDayHour(chinaParts(timestamp), rules ?? {}) };
}

export function baziFlowYearForPillar(civilYear: number, yearGanZhi: string) {
  return yearGanZhi === getYearSixtyCycle(civilYear)
    ? civilYear
    : yearGanZhi === getYearSixtyCycle(civilYear + 1)
      ? civilYear + 1
      : civilYear - 1;
}

export function baziSmallFortuneGanZhi(natalHour: string, nominalAge: number, direction: 'forward' | 'backward') {
  return stepSixtyCycle(natalHour, direction === 'forward' ? nominalAge : -nominalAge);
}
