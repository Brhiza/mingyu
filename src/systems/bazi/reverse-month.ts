import { inputError } from '../../core/domain-error-base';
import { getSolarTerm, getSolarTermPillarsAt, getUtcSolarTermTimestamp, historicalBeijingLabelToUtcTimestamp } from '../calendar';
import { getMonthStemIndex, getYearSixtyCycle } from '../ganzhi-foundation';
import { baziBeijingTermCut, baziChinaCivilMidnight, getBaziFortuneYearStart } from './flow-boundaries';
import type { BaziRules } from './pillars';

type Rules = Pick<BaziRules, 'yearBoundary' | 'solarTermMode'>;
const DAY = 86_400_000;

function boundary(year: number, rules: Rules) {
  const lunar = rules.yearBoundary === 'lunar-new-year';
  if (lunar && year < 1) return -Infinity;
  const start = getBaziFortuneYearStart(year, rules.yearBoundary, rules.solarTermMode);
  // 正月初一是历表日期标签，交节已是连续瞬时，不得再作历法投影。
  return lunar ? historicalBeijingLabelToUtcTimestamp(start) : start;
}

/** 年柱可另选正月、冬至。月柱的五虎遁仍由对应的立春年干起寅。 */
export function reverseTermYearOffset(yearIndex: number, monthIndex: number, monthStem: number, rules: Rules) {
  for (const offset of [0, -1, 1]) {
    if (offset === -1 && !(rules.yearBoundary === 'lunar-new-year' && monthIndex === 11
      || rules.yearBoundary === 'dongzhi' && monthIndex >= 10)) continue;
    if (offset === 1 && !(rules.yearBoundary === 'lunar-new-year' && monthIndex === 0)) continue;
    if (getMonthStemIndex(yearIndex + offset, monthIndex) === monthStem) return offset;
  }
  throw inputError('年柱与月柱不符合五虎遁排月规则。');
}

export function reverseMonthWindow(termYear: number, yearOffset: number, monthIndex: number, rules: Rules) {
  const term = getSolarTerm(termYear, 3 + monthIndex * 2);
  const start = baziBeijingTermCut(getUtcSolarTermTimestamp(term), rules);
  const end = baziBeijingTermCut(getUtcSolarTermTimestamp(term.next(2)), rules);
  if (!rules.yearBoundary || rules.yearBoundary === 'lichun') return { start, end };
  const targetYear = termYear - yearOffset;
  return { start: Math.max(start, boundary(targetYear, rules)), end: Math.min(end, boundary(targetYear + 1, rules)) };
}

/** 历史混合历按连续时间定位节气日，避免把公历改革前的钟表标签当 ISO。 */
export function historicalReverseYearMonth(timestamp: number, rules: Rules) {
  const effective = rules.solarTermMode === 'civil-day' ? baziChinaCivilMidnight(timestamp) + DAY - 1000 : timestamp;
  const { year, month, solarTermYear } = getSolarTermPillarsAt(effective);
  if (!rules.yearBoundary || rules.yearBoundary === 'lichun') return { year, month };
  const y = solarTermYear < 0 ? solarTermYear + 1 : solarTermYear;
  const yearIndex = effective < boundary(y, rules) ? y - 1 : effective >= boundary(y + 1, rules) ? y + 1 : y;
  return { year: getYearSixtyCycle(yearIndex), month };
}
