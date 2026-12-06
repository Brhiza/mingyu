import { addCivilDays as addDays } from '../systems/shared/fixed-offset-time';
import { resolveFortuneTimingMode, type FortuneTimingMode } from './fortune-timing-provider';
import {
  daysInMonth, EXPLICIT_DAILY_ASK_RE, extractExplicitDateRange, extractExplicitDates,
  extractExplicitMonths, extractSeasonalMonths, FULL_MONTH_DAILY_RE, getBeijingYMD,
  LIFETIME_RE, LUNAR_DATE_RE, MEDIUM_TERM_RE, mentionedNumbers, MONTH_TERM_RE,
  normalizeChineseYears, resolveYear, SHORT_TERM_RE, stripBirthYearMentions, weekWindow,
  type DayWindow, type MonthWindow, type TargetDate, type TargetMonth, type YearRange,
} from './date-range-parser';

export { setDefaultFortuneTimingModeProvider, type FortuneTimingMode, type FortuneTimingModeProvider } from './fortune-timing-provider';
export type { TargetDate, TargetMonth };

export type FortuneScopeFocus =
  | 'natal' | 'full-month-days' | 'full-week-days' | 'explicit-dates' | 'day-term' | 'month-term'
  | 'explicit-years' | 'short-term' | 'medium-term' | 'lifetime' | 'default';

export type FortuneGranularity = 'natal' | 'day' | 'month' | 'year' | 'lifetime';

export interface FortuneScope {
  focus: FortuneScopeFocus;
  granularity: FortuneGranularity;
  referenceYear: number;
  years: number[];
  explicitYears: number[];
  months: TargetMonth[];
  dates: TargetDate[];
  anchorDate?: TargetDate;
  reason: string;
}

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
const MAX_RETURNED_YEARS = 6;
const AGE_BOUNDS = { minYear: 1, maxYear: 100 };
const DEFAULT_YEAR_RANGE = { minYear: MIN_YEAR, maxYear: MAX_YEAR };
const RELATIVE_ANNUAL_TARGET = /(?:前年|去年)(?!\s*\d+\s*岁)|(?:明年|后年)(?=\s*的?\s*(?:全年|整体)?\s*(?:运势|年运|流年|财运|事业|感情|学业|健康))/g;

function sortedUnique(numbers: number[]): number[] {
  return [...new Set(numbers)].sort((left, right) => left - right);
}
function expandExplicitYears(years: number[], clamp: (year: number) => number): number[] {
  const neighbors = years.flatMap((year) => [clamp(year - 1), clamp(year + 1)]);
  const expanded = sortedUnique([...years, ...neighbors]);
  if (expanded.length <= MAX_RETURNED_YEARS) return expanded;
  return [...new Set([...years, ...neighbors])].slice(0, MAX_RETURNED_YEARS).sort((left, right) => left - right);
}

const NEXT_MONTH = /下个月|下月/;
const RELATIVE_DAYS: readonly [pattern: RegExp, offset: number | undefined, count: number, leadIn?: number][] = [
  [/大前天/, -3, 4], [/前天/, -2, 4], [/昨天|昨日/, -1, 4],
  [/大后天/, 3, 4, 1], [/后天/, 2, 4, 1], [/明天|明日/, 1, 5],
  [/十天半个月|半个月/, undefined, 10], [/今天|今日/, 0, 5],
];
type ScopePreset = readonly [FortuneScopeFocus, FortuneGranularity, string, number, number?, number?];
const MANUAL_WINDOWS: Record<Exclude<FortuneTimingMode, 'auto'>, ScopePreset> = {
  natal: ['natal', 'natal', '仅看原局（手动）', 0],
  years: ['default', 'year', '大运与近3年流年（手动）', 3],
  months: ['month-term', 'month', '近4个月流月与流年（手动）', 3, 4],
  days: ['full-week-days', 'day', '近7天流日与流月（手动）', 2, 2, 7],
};
const AUTO_WINDOWS: readonly [RegExp, ScopePreset][] = [
  [LIFETIME_RE, ['lifetime', 'lifetime', '长期大运走势（附近期3年流年）', 3]],
  [MEDIUM_TERM_RE, ['medium-term', 'year', '中期多年流年（5年窗）', 5]],
  [SHORT_TERM_RE, ['short-term', 'month', '近期流月与今明流年（3月+3年窗）', 3, 3]],
];

export function inferFortuneScope(
  question: string,
  referenceYear?: number,
  reference?: number | TargetDate,
  birthYear?: number,
  explicitMode?: FortuneTimingMode,
  yearRange: YearRange = DEFAULT_YEAR_RANGE,
): FortuneScope {
  const { minYear, maxYear } = yearRange;
  const refDate = typeof reference === 'object' ? reference : getBeijingYMD(reference);
  const refYear = typeof referenceYear === 'number' && Number.isInteger(referenceYear) &&
    referenceYear >= minYear && referenceYear <= maxYear ? referenceYear : refDate.year;
  const ref = { ...refDate, year: refYear };
  const clampYear = (year: number) => Math.min(maxYear, Math.max(minYear, year));
  const yearWindow = (count: number, start = refYear) => Array.from({ length: count }, (_, i) => clampYear(start + i));
  const dayWindow: DayWindow = (count, offset = 0, start = ref) =>
    Array.from({ length: count }, (_, i) => addDays(start, offset + i));
  const monthWindow: MonthWindow = (count, offset = 0, start = ref) =>
    Array.from({ length: count }, (_, i) => {
      const total = start.year * 12 + start.month - 1 + offset + i;
      return { year: clampYear(Math.floor(total / 12)), month: ((total % 12) + 12) % 12 + 1 };
    });
  const scope = (
    focus: FortuneScopeFocus, granularity: FortuneGranularity, reason: string,
    details: Partial<Pick<FortuneScope, 'years' | 'explicitYears' | 'months' | 'dates' | 'anchorDate'>>,
  ): FortuneScope => ({
    focus, granularity, referenceYear: refYear, years: [], explicitYears: [], months: [], dates: [], reason,
    ...details,
  });
  const preset = ([focus, granularity, reason, years, months = 0, days = 0]: ScopePreset) =>
    scope(focus, granularity, reason, { years: yearWindow(years), months: monthWindow(months), dates: dayWindow(days) });

  const mode = resolveFortuneTimingMode(explicitMode);
  if (mode !== 'auto' && Object.hasOwn(MANUAL_WINDOWS, mode)) return preset(MANUAL_WINDOWS[mode]);
  const q = stripBirthYearMentions(normalizeChineseYears((question || '').trim()), refYear);

  const range = extractExplicitDateRange(q, ref, yearRange);
  if (range.length) {
    const years = sortedUnique(range.map(({ year }) => year));
    const months = range.filter(({ month }, index) => !index || range[index - 1].month !== month)
      .map(({ year, month }) => ({ year, month }));
    return scope('explicit-dates', 'day', `指定日期区间（${range.length}天）`, {
      years, explicitYears: years, months, dates: range,
    });
  }

  if (FULL_MONTH_DAILY_RE.test(q)) {
    const target = extractExplicitMonths(q, ref, yearRange)[0] ??
      (NEXT_MONTH.test(q) ? monthWindow(1, 1)[0] : { year: ref.year, month: ref.month });
    const dates = daysInMonth(target.year, target.month);
    return scope('full-month-days', 'day', `整月流日窗（${target.year}年${target.month}月共${dates.length}天）`, {
      years: [...new Set(yearWindow(2, target.year))], explicitYears: [target.year],
      months: [target, ...monthWindow(1, 1, target)], dates,
    });
  }
  const explicitDates = extractExplicitDates(q, ref, yearRange);
  if (explicitDates.length) {
    const anchor = explicitDates[0];
    const singleDate = explicitDates.length === 1;
    const labels = explicitDates.map(({ month, day }) => `${month}月${day}日`).join('、');
    const explicitYears = sortedUnique(explicitDates.map(({ year }) => year));
    return scope('explicit-dates', 'day', `指定日期流日窗（${labels}）`, {
      years: sortedUnique([...yearWindow(2, anchor.year), ...explicitYears]), explicitYears,
      months: monthWindow(3, 0, anchor),
      dates: singleDate ? dayWindow(3, -1, anchor) : explicitDates,
      ...(singleDate && { anchorDate: anchor }),
    });
  }
  const week = weekWindow(q, ref, dayWindow);
  if (week) {
    const { dates, focus, reason, anchorDate } = week;
    const months = dates.filter((date, index) => !index || date.month !== dates[index - 1].month)
      .map(({ year, month }) => ({ year, month }));
    return scope(focus, 'day', reason, {
      years: [...new Set(dates.map(({ year }) => year))], months, dates, ...(anchorDate && { anchorDate }),
    });
  }

  const rule = RELATIVE_DAYS.find(([pattern]) => pattern.test(q));
  const explicitDay = EXPLICIT_DAILY_ASK_RE.test(q);
  if (explicitDay || (rule && !LIFETIME_RE.test(q))) {
    const [, offset, count = 5, leadIn = 0] = rule ?? [];
    const dates = dayWindow(count, (offset ?? 0) - leadIn);
    return scope('day-term', 'day', `近日/择日流日窗（${count}天+3月）`, {
      years: yearWindow(2), months: monthWindow(3), dates,
      ...(offset !== undefined && { anchorDate: dates[leadIn] }),
    });
  }

  const explicitMonths = extractExplicitMonths(q, ref, yearRange);
  const seasonalMonths = explicitMonths.length ? [] :
    extractSeasonalMonths(q, ref, monthWindow).filter(({ year }) => year >= minYear && year <= maxYear);
  if (explicitMonths.length || seasonalMonths.length || MONTH_TERM_RE.test(q)) {
    let months = explicitMonths;
    if (months.length === 1) months = monthWindow(4, -1, months[0]);
    if (!months.length) {
      months = seasonalMonths.length ? seasonalMonths : monthWindow(
        /未来[五六56]个月|半年/.test(q) ? 6 : 4, Number(NEXT_MONTH.test(q)),
      );
    }
    const years = sortedUnique([...yearWindow(2), ...months.map(({ year }) => clampYear(year))]).slice(0, 3);
    return scope('month-term', 'month', `近期流月窗（${months.length}个月）`, { years, months });
  }

  const ages = mentionedNumbers(q, AGE_BOUNDS, true);
  const validAges = ages.filter((age) => age >= 1 && age <= 100);
  const invalidAge = validAges.length !== ages.length;
  const ageYears = birthYear && birthYear >= MIN_YEAR && birthYear <= (maxYear === MAX_YEAR ? 2050 : maxYear)
    ? sortedUnique(validAges.map((age) => clampYear(birthYear + age)))
    : [];
  const yearQuery = q.replace(LUNAR_DATE_RE, ' ');
  const relativeYears = [...yearQuery.matchAll(RELATIVE_ANNUAL_TARGET)]
    .map(([term]) => resolveYear(term, refYear)).filter((year) => year >= minYear && year <= maxYear);
  const explicitYears = ageYears.length ? ageYears : sortedUnique([...mentionedNumbers(yearQuery, yearRange), ...relativeYears]);
  if (explicitYears.length) {
    const label = explicitYears.join('、');
    const reason = ageYears.length
      ? `指定年龄换算流年（${label}）${invalidAge ? '，其余年龄超出 1–100 岁范围' : ''}`
      : `指定年份（${label}）前后扩窗`;
    return scope('explicit-years', 'year', reason, {
      years: expandExplicitYears(explicitYears, clampYear), explicitYears,
    });
  }
  const fallback = AUTO_WINDOWS.find(([pattern]) => pattern.test(q));
  return fallback ? preset(fallback[1]) : scope('default', 'year',
    invalidAge ? '指定年龄超出 1–100 岁范围，采用近期流年（3年窗）' : '常规默认近期流年（3年窗）',
    { years: yearWindow(3) });
}
