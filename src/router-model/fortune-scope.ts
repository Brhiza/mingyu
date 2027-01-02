import { resolveRelativeWindow, resolveRelativeWindows, type RelativeWindow } from './relative-window';
import { ageToSolarYearSpan, type AgeSolarYearSpan } from '../systems/shared/age-normalize';
import { futureDayReferences, relativeDayOffsets } from './relative-day';
import { calendarPeriodDates, maxDailyWindow, resolveCalendarPeriods, type CalendarPeriods } from './calendar-periods';
import { addCivilDays as addDays } from '../systems/shared/fixed-offset-time';
import { timingQuestion, PILLAR_RE } from './question-clean';
import { resolveJoinedDays } from './joined-days';
import { resolveFortuneTimingMode, type FortuneTimingMode } from './fortune-timing-provider';
import { getMultiTaskPredictor, type MultiTaskPrediction, type TimeIntentId } from './runtime-hook';
import {
  daysInMonth, EXPLICIT_DAILY_ASK_RE, extractExplicitDates,
  extractExplicitMonths, extractSeasonalMonths, FULL_MONTH_DAILY_RE, getBeijingYMD,
  LIFETIME_RE, LUNAR_DATE_RE, MEDIUM_TERM_RE, mentionedYears, MONTH_TERM_RE, requestedAges,
  normalizeChineseYears, resolveYear, SHORT_TERM_RE, springFestivalWindow, stripBirthYearMentions, weekWindow,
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
  /** 真正的岁界由各盘的出生钟表和年龄流派决定；不预转为整公历年。 */
  explicitAges?: number[];
  explicitAgeSystem?: 'fullYears' | 'nominalAge';
  /** 混合周岁/虚岁且已知出生年时，分别换算各自对应的公历年区间。 */
  explicitAgeSpans?: AgeSolarYearSpan[];
  /** 多目标、多年或回看等相对时间窗（含起点、不含终点）。 */
  relativeWindows?: RelativeWindow[];
  months: TargetMonth[];
  /** 原题指定的公历月份，不含补列的相邻流月。 */
  explicitMonths?: TargetMonth[];
  dates: TargetDate[];
  anchorDate?: TargetDate;
  /** day-term 中明确点名的连续日或多日，不含自动补全的相邻日期。 */
  requestedDaysOnly?: true;
  calendarPeriods?: CalendarPeriods;
  springFestival?: NonNullable<ReturnType<typeof springFestivalWindow>>['springFestival'];
  reason: string;
}

export function requestedFortuneDates(scope: FortuneScope): TargetDate[] {
  if (scope.anchorDate) return [scope.anchorDate];
  if (scope.calendarPeriods && scope.granularity !== 'day') return scope.calendarPeriods.explicitDates;
  return scope.requestedDaysOnly || scope.focus === 'explicit-dates' ||
    scope.focus === 'full-week-days' || scope.focus === 'full-month-days' ? scope.dates : [];
}

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
const BACKGROUND_YEAR_WINDOW = 6;
const DEFAULT_YEAR_RANGE = { minYear: MIN_YEAR, maxYear: MAX_YEAR };
const RELATIVE_ANNUAL_TARGET = /(?:前年|去年)(?!\s*\d+\s*岁)|(?:明年|后年)(?=\s*的?\s*(?:全年|整体)?\s*(?:运势|年运|流年|财运|事业|感情|学业|健康|适合|买房|卖房|置业|投资|理财|跳槽|换工作|结婚|创业|考试|搬家|签约|发展|机会|走势|怎么样))/g;

function sortedUnique(numbers: number[]): number[] {
  return [...new Set(numbers)].sort((left, right) => left - right);
}
function expandExplicitYears(years: number[], clamp: (year: number) => number): number[] {
  const neighbors = years.flatMap((year) => [clamp(year - 1), clamp(year + 1)]);
  const expanded = sortedUnique([...years, ...neighbors]);
  if (expanded.length <= BACKGROUND_YEAR_WINDOW) return expanded;
  return [...new Set([...years, ...neighbors])].slice(0, Math.max(years.length, BACKGROUND_YEAR_WINDOW)).sort((left, right) => left - right);
}

const NEXT_MONTH = /下个月|下月/;
const dailyLimitNote = `逐日展开超过${maxDailyWindow}天，请分段提问。本次保留完整日期区间与对应月份。`;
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
  yearRange: YearRange & { maximumAge?: number } = DEFAULT_YEAR_RANGE,
): FortuneScope {
  const { minYear, maxYear } = yearRange;
  const refDate = typeof reference === 'object' ? reference : getBeijingYMD(reference);
  const refYear = typeof referenceYear === 'number' && Number.isInteger(referenceYear) &&
    referenceYear >= minYear && referenceYear <= maxYear ? referenceYear : refDate.year;
  const ref = { ...refDate, year: refYear };
  const clampYear = (year: number) => Math.min(maxYear, Math.max(minYear, year));
  const supported = (year: number) => year >= minYear && year <= maxYear;
  const yearWindow = (count: number, start = refYear) => Array.from({ length: count }, (_, i) => start + i).filter(supported);
  const dayWindow: DayWindow = (count, offset = 0, start = ref) =>
    Array.from({ length: count }, (_, i) => addDays(start, offset + i));
  const monthWindow: MonthWindow = (count, offset = 0, start = ref) =>
    Array.from({ length: count }, (_, i) => {
      const total = start.year * 12 + start.month - 1 + offset + i;
      return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 };
    });
  const scope = (
    focus: FortuneScopeFocus, granularity: FortuneGranularity, reason: string,
    details: Partial<Pick<FortuneScope, 'years' | 'explicitYears' | 'months' | 'explicitMonths' | 'dates' | 'anchorDate'>>,
  ): FortuneScope => ({
    focus, granularity, referenceYear: refYear, reason,
    years: (details.years ?? []).filter(supported),
    explicitYears: (details.explicitYears ?? []).filter(supported),
    months: (details.months ?? []).filter(({ year }) => supported(year)),
    ...(details.explicitMonths?.length && { explicitMonths: details.explicitMonths.filter(({ year }) => supported(year)) }),
    dates: (details.dates ?? []).filter(({ year }) => supported(year)),
    ...(details.anchorDate && supported(details.anchorDate.year) && { anchorDate: details.anchorDate }),
  });
  const preset = ([focus, granularity, reason, years, months = 0, days = 0]: ScopePreset) =>
    scope(focus, granularity, reason, { years: yearWindow(years), months: monthWindow(months), dates: dayWindow(days) });

  const mode = resolveFortuneTimingMode(explicitMode);
  if (mode !== 'auto' && Object.hasOwn(MANUAL_WINDOWS, mode)) return preset(MANUAL_WINDOWS[mode]);
  const scopeText = resolveJoinedDays(stripBirthYearMentions(normalizeChineseYears(timingQuestion(question || '')), refYear), ref, yearRange);
  const { ages, entries: ageEntries, system, mixed, invalid: invalidAge } = requestedAges(scopeText, yearRange.maximumAge);

  const calendarPeriods = resolveCalendarPeriods(scopeText, ref, yearRange);
  if (calendarPeriods) {
    const daily = FULL_MONTH_DAILY_RE.test(scopeText) || /(?:每天|每日|逐日|所有流日|全部流日)/u.test(scopeText);
    const { dates, months, exceedsDailyLimit } = calendarPeriodDates(calendarPeriods, daily);
    const years = sortedUnique(months.map(m => m.year));
    if (calendarPeriods.shortCivilRange) {
      return scope('explicit-dates', 'day', `指定日期区间（${dates.length}天）`, { years, explicitYears: years, months, dates });
    }
    if (exceedsDailyLimit) calendarPeriods.note += dailyLimitNote;
    const byDay = daily && !exceedsDailyLimit;
    return {
      ...scope(byDay ? 'full-month-days' : 'month-term', byDay ? 'day' : 'month', calendarPeriods.note,
        { years, explicitYears: years, months, dates }),
      calendarPeriods,
    };
  }

  if (FULL_MONTH_DAILY_RE.test(scopeText) && !ages.length && !invalidAge) {
    const explicitMonths = extractExplicitMonths(scopeText, ref, yearRange);
    if (explicitMonths.length > 1) {
      const ranges = explicitMonths.map(({ year, month }) => {
        const days = daysInMonth(year, month);
        return { start: days[0], end: days[days.length - 1] };
      });
      const years = sortedUnique(explicitMonths.map(({ year }) => year));
      const periods: CalendarPeriods = { ranges, explicitDates: [], note: dailyLimitNote };
      const { dates, exceedsDailyLimit } = calendarPeriodDates(periods, true);
      if (exceedsDailyLimit) {
        return { ...scope('month-term', 'month', dailyLimitNote,
          { years, explicitYears: years, months: explicitMonths, explicitMonths }), calendarPeriods: periods };
      }
      return scope('full-month-days', 'day', `指定${explicitMonths.length}个月的逐日窗口（共${dates.length}天）`, {
        years, explicitYears: years, months: explicitMonths, explicitMonths, dates,
      });
    }
    const target = explicitMonths[0] ??
      (NEXT_MONTH.test(scopeText) ? monthWindow(1, 1)[0] : { year: ref.year, month: ref.month });
    const dates = daysInMonth(target.year, target.month);
    return scope('full-month-days', 'day', `整月流日窗（${target.year}年${target.month}月共${dates.length}天）`, {
      years: [...new Set(yearWindow(2, target.year))], explicitYears: [target.year],
      months: [target, ...monthWindow(1, 1, target)], explicitMonths, dates,
    });
  }
  const explicitDates = extractExplicitDates(scopeText, ref, yearRange);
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
  const week = weekWindow(scopeText, ref, dayWindow);
  if (week) {
    const { dates, focus, reason, anchorDate } = week;
    const months = dates.filter((date, index) => !index || date.month !== dates[index - 1].month)
      .map(({ year, month }) => ({ year, month }));
    return { ...scope(focus, 'day', reason, {
      years: [...new Set(dates.map(({ year }) => year))], months, dates, ...(anchorDate && { anchorDate }),
    }), ...(focus === 'day-term' && !anchorDate && { requestedDaysOnly: true as const }) };
  }

  const isFourPillarNote = (scopeText.match(PILLAR_RE)?.length ?? 0) >= 3 ||
    /(?:四柱|干支).{0,8}(?:反推|倒推|反查)|(?:反推|倒推|反查)/.test(scopeText);
  const isDateLookupAsk =
    /(?:出生|生日|阳历|公历|农历|阴历|换算|对应|交节|节气|反推|倒推|反查).{0,16}(?:哪一天|哪天|哪日|几号|具体日期|哪年哪月哪日)|(?:哪一天|哪天|哪日|几号).{0,6}(?:出生|生人|交节)|几月几号|哪年哪月哪日/.test(scopeText);
  const hasDailyRangeAsk = /(?:这几天|近几天|最近几天|未来几天|过几天|十天半个月|半个月|挑个日子|选个日子)/.test(scopeText);

  const days = relativeDayOffsets(scopeText);
  const explicitDay = hasDailyRangeAsk ||
    (EXPLICIT_DAILY_ASK_RE.test(scopeText) && !isFourPillarNote && !isDateLookupAsk);
  const festival = springFestivalWindow(scopeText, ref, monthWindow, yearRange);
  if (festival && supported(festival.springFestival.year)) {
    const { springFestival, months, date } = festival;
    const side = springFestival.side === 'around' ? '前后' : springFestival.side === 'after' ? '后' : '前';
    const dates = explicitDay && date
      ? dayWindow(5, side === '前' ? -5 : side === '后' ? 0 : -2, date)
          .filter(d => !springFestival.explicitMonths || months.some(m => m.year === d.year && m.month === d.month))
      : [];
    const reason = `${springFestival.year}年春节${side}（${dates.length ? `相邻${dates.length}日` : '按公历月采样'}）`;
    return {
      ...scope(dates.length ? 'day-term' : 'month-term', dates.length ? 'day' : 'month', reason, {
        years: sortedUnique([...months, ...dates].map(item => item.year)), months, dates,
      }),
      springFestival,
    };
  }
  if ((explicitDay && !ages.length && !invalidAge) || (days.length && !LIFETIME_RE.test(scopeText))) {
    if (days.length > 1) {
      const dates = days.map(offset => addDays(ref, offset));
      return { ...scope('day-term', 'day', '指定相对日期对照', {
        years: sortedUnique(dates.map(day => day.year)),
        months: dates.filter((d, i) => !i || d.month !== dates[i - 1].month).map(({ year, month }) => ({ year, month })),
        dates,
      }), requestedDaysOnly: true };
    }
    const offset = days[0];
    const hasOffset = offset !== undefined;
    const count = hasOffset && offset < 0 ? 4 : /半个月/.test(scopeText) ? 10 : hasOffset && offset > 1 ? 4 : 5;
    const leadIn = hasOffset && offset > 1 ? 1 : 0;
    const dates = dayWindow(count, (offset ?? 0) - leadIn);
    const anchor = offset !== undefined ? dates[leadIn] : undefined;
    return scope('day-term', 'day', `近日/择日流日窗（${count}天+3月）`, {
      years: yearWindow(2, anchor?.year), months: monthWindow(3, 0, anchor), dates,
      ...(anchor && { anchorDate: anchor }),
    });
  }

  const window = resolveRelativeWindow(scopeText, ref);
  if (window?.rollingMonthCount) {
    const months = monthWindow(window.rollingMonthCount);
    const years = sortedUnique([...yearWindow(2), ...months.map((item) => item.year)]);
    return { ...scope('month-term', 'month', `${window.label}（${window.start} 至 ${window.endExclusive}，终点不含）`, { months, years }), relativeWindows: [window] };
  }
  const relativeWindows = resolveRelativeWindows(scopeText, ref);
  const yearQuery = scopeText.replace(LUNAR_DATE_RE, ' ');
  const relativeYears = [...yearQuery.matchAll(RELATIVE_ANNUAL_TARGET)]
    .map(([term]) => resolveYear(term, refYear)).filter((year) => year >= minYear && year <= maxYear);
  const explicitYears = sortedUnique([...mentionedYears(yearQuery, yearRange), ...relativeYears]);
  const explicitMonths = extractExplicitMonths(scopeText, ref, yearRange);
  const seasonalMonths = explicitMonths.length ? [] :
    extractSeasonalMonths(scopeText, ref, monthWindow).filter(({ year }) => year >= minYear && year <= maxYear);
  if (explicitMonths.length || seasonalMonths.length || (!ages.length && !invalidAge && MONTH_TERM_RE.test(scopeText) && !isDateLookupAsk)) {
    let months = explicitMonths;
    if (months.length === 1) months = monthWindow(4, -1, months[0]);
    if (!months.length) {
      months = seasonalMonths.length ? seasonalMonths : monthWindow(
        /未来[五六56]个月|半年/.test(scopeText) ? 6 : 4, Number(NEXT_MONTH.test(scopeText)),
      );
    }
    // 单月以目标年为流年背景，并问当下仍保留当前年。跨年邻月与背景不算用户明示。
    const comparedWithNow = /当下|目前|现在|当前|如今|今年|本年/u.test(scopeText);
    const askedYears = explicitMonths.length ? explicitYears : [];
    const monthYears = sortedUnique([...months.map(({ year }) => year).filter(supported), ...askedYears]);
    const targetYear = explicitMonths.length === 1 && !comparedWithNow ? explicitMonths[0].year : refYear;
    const background = yearWindow(2, targetYear).filter(year => !monthYears.includes(year));
    const years = sortedUnique([...monthYears, ...background.slice(0, Math.max(0, 3 - monthYears.length))]);
    const reason = seasonalMonths.length
      ? `所问时段连续流月窗（共${months.length}个月）`
      : `近期流月窗（${months.length}个月）`;
    return scope('month-term', 'month', reason, { years, months, explicitMonths, explicitYears: askedYears });
  }

  if (ages.length || invalidAge) {
    const hasBirthYear = Boolean(birthYear && Number.isInteger(birthYear));
    const unavailable = invalidAge ? `年龄须为1–${yearRange.maximumAge ?? 100}岁的整数，年龄区间请从小到大填写。`
      : !hasBirthYear ? '未确定所问命主，请指定出生资料或改用公历年份。' : '';
    if (unavailable) {
      return { ...scope('explicit-years', 'year', unavailable, {}),
        calendarPeriods: { note: unavailable, ranges: [], explicitDates: [] } };
    }
    if (mixed) {
      const seenSpan = new Set<string>();
      const spans: AgeSolarYearSpan[] = [];
      const pushSpan = (age: number, sys: 'fullYears' | 'nominalAge') => {
        const key = `${age}:${sys}`;
        if (seenSpan.has(key)) return;
        seenSpan.add(key);
        spans.push(ageToSolarYearSpan(birthYear!, age, sys));
      };
      for (const entry of ageEntries) {
        if (entry.system) pushSpan(entry.age, entry.system);
        else {
          // 混合口径问句中未显式标口径的年龄按周/虚双轨并列保留，禁止静默丢弃。
          pushSpan(entry.age, 'nominalAge');
          pushSpan(entry.age, 'fullYears');
        }
      }
      const spanYears = spans.flatMap((s) => s.years).filter(supported);
      const mergedYears = sortedUnique([...explicitYears, ...spanYears]);
      const reason = `混合年龄并列对照：${spans.map((s) => s.label).join('、')}` + (explicitYears.length ? `，另含公历${explicitYears.join('、')}年` : '');
      return { ...scope('explicit-years', 'year', reason, { years: mergedYears, explicitYears }),
        explicitAges: ages, explicitAgeSpans: spans };
    }
    const rule = system === 'fullYears' ? '周岁' : system === 'nominalAge' ? '虚岁' : '岁（按所选命盘口径）';
    const reason = `指定年龄${ages.join('、')}${rule}` + (explicitYears.length ? `，并列公历${explicitYears.join('、')}年` : '');
    return { ...scope('explicit-years', 'year', reason, { years: explicitYears, explicitYears }),
      explicitAges: ages, ...(system && { explicitAgeSystem: system }) };
  }
  if (explicitYears.length) {
    const label = explicitYears.join('、');
    const reason = `指定年份（${label}）前后扩窗`;
    return scope('explicit-years', 'year', reason, {
      years: expandExplicitYears(explicitYears, clampYear), explicitYears,
    });
  }
  const fallback = AUTO_WINDOWS.find(([pattern]) => pattern.test(scopeText));
  if (fallback) {
    const [focus, granularity, , yearsCount, , daysCount = 0] = fallback[1];
    if (focus === 'short-term' && /(?:今年|本年|年底前)/.test(scopeText)) {
      const monthsThroughWinter = Math.max(3, Math.min(6, 14 - ref.month));
      return scope(focus, granularity, `近期流月与今明流年（${monthsThroughWinter}月+${yearsCount}年窗）`, {
        years: yearWindow(yearsCount),
        months: monthWindow(monthsThroughWinter),
        dates: dayWindow(daysCount),
      });
    }
    return preset(fallback[1]);
  }
  const isStaticOrReverseNote = isFourPillarNote ||
    /(?:卦辞|爻辞|象传|彖传|原文|康熙字典|几画.*五行|五行.*几画|交节气|交节时间|对应公历)/.test(scopeText);
  const isTimelessNatalAsk =
    /(?:命局特点|性格特点|本命.*特点|偏财格|命录|看财)/.test(scopeText) &&
    !/(?:大运|走势|一辈子|一生|未来|以后|晚年|下半辈子|什么时候)/.test(scopeText);
  const predictor = getMultiTaskPredictor();
  if (predictor && scopeText && !isStaticOrReverseNote && !isTimelessNatalAsk) {
    const pred = predictor(scopeText);
    if (pred.timeIntent.top === 'instant_event' && pred.timeIntent.confidence >= 0.85) {
      return preset(['day-term', 'day', '即时/近日流日窗（智能识别，5天+3月）', 2, 3, 5]);
    }
    if (pred.timeIntent.top === 'lifetime' && pred.timeIntent.confidence >= 0.85) {
      return preset(['lifetime', 'lifetime', '长期大运走势（智能识别，附近期3年流年）', 3]);
    }
    if (pred.timeIntent.confidence >= 0.65) {
      if (pred.timeIntent.top === 'medium_term') {
        return preset(['medium-term', 'year', '中期多年流年（智能识别，5年窗）', 5]);
      }
      if (pred.timeIntent.top === 'short_term') {
        return preset(['short-term', 'month', '近期流月与今明流年（智能识别，3月+3年窗）', 3, 3]);
      }
    }
  }
  if (relativeWindows.length && !explicitYears.length) {
    const spanYears = sortedUnique(relativeWindows.flatMap((w) => {
      const sy = Number(w.start.slice(0, 4));
      const ey = Number(w.endExclusive.slice(0, 4)) - (w.endExclusive.endsWith('-01-01') ? 1 : 0);
      return Array.from({ length: Math.max(0, ey - sy + 1) }, (_, i) => sy + i);
    })).filter(supported);
    if (spanYears.length) {
      const summary = relativeWindows.map((w) => `${w.label}（${w.start}至${w.endExclusive}，终点不含）`).join('；');
      const hasRollingMonths = relativeWindows.length === 1 && relativeWindows[0]!.rollingMonthCount;
      const focus: FortuneScopeFocus = hasRollingMonths ? 'month-term' : relativeWindows.length === 1 && spanYears.length === 1 ? 'explicit-years' : 'medium-term';
      return {
        ...scope(focus, hasRollingMonths ? 'month' : 'year', `相对时段锁窗：${summary}`, {
          years: spanYears,
          ...(hasRollingMonths ? { months: monthWindow(relativeWindows[0]!.rollingMonthCount!) } : {}),
        }),
        relativeWindows,
      };
    }
  }
  return scope('default', 'year', '常规默认近期流年（3年窗）', { years: yearWindow(3) });
}

export interface SemanticTimeIntentResult {
  intent: TimeIntentId;
  confidence: number;
  source: 'rule' | 'neural' | 'fallback';
  reason: string;
}

const CURRENT_AGE_DISTRACTOR_RE = /(?:今年|明年|目前|现在)?\s*(?:都|才|刚|已经|满)?\s*(?:\d{1,2}|[二三四五]十.?)\s*岁/g;
const PAST_DURATION_DISTRACTOR_RE = /(?:工作|干|处|认识|结婚|住|谈|待|学|开|做)了?\s*[一二两三四五六七八九十\d]{1,2}\s*年/g;
const STATIC_LOOKUP_RE =
  /(?:交节时间|交节气|交节|对应公历|阳历几号|公历几号|农历.{0,6}公历|原文|卦辞|爻辞|象传|彖传|康熙字典|几画.{0,4}五行|起名|取名|测名字|测一下.{0,4}名|测测.{0,4}名)/;
const TIMELESS_NATAL_RE = /(?:性格特点|命局特点|本命盘.{0,6}性格|本命.{0,6}特点|原局.{0,6}喜用神|喜用神.{0,6}原局|缺什么五行|五行缺[啥什么])/;
const ANY_EXPLICIT_TIME_RE =
  /(?:今天|今日|今晚|此刻|此时|当下|刚才|刚刚|这周|本周|下周|周末|本月|这个月|下个月|几个月|半年|今年|明年|后年|流年|年运|大运|一辈子|一生|这辈子|未来|以后|晚年|什么时候|何时)/;
const FUTURE_FORTUNE_RE = /(?:运势|流年|大运|一辈子|一生|这辈子|未来.{0,3}年)/;
const ANNUAL_OR_MULTIYEAR_RE = /(?:明后年|后年|明年|来年|流年|年运|20[2-9]\d年?|今年)/;
const SUBANNUAL_OR_DAY_OVERRIDE_RE =
  /(?:今天|今日|今晚|下周|这周|本周|本月|这个月|下个月|Q[1-4]|\d{1,2}月\d{1,2}[日号]|年底前|今年底|上半年|下半年|春天|开春|年初)/i;
const INSTANT_NOW_RE =
  /(?:此时此刻|此刻|此时|当下|按这秒|现在这一刻|按现在.{0,6}时刻|刚才|刚刚|半小时前|十分钟前|刚丢|跑丢|凭空消失|今天|今日|今晚|今早|这会儿)/;
const FUTURE_HORIZON_OVERRIDE_RE = /(?:下周|这周|本周|下个月|未来.{0,3}年|明年|后年)/;
const EXPLICIT_SHORT_HORIZON_RE =
  /(?:这几天|近几天|最近几天|未来几天|过几天|十天半个月|半个月|这周|本周|下周|周末|本月|这个月|下个月|下月|未来?[二两三四五六2-6]个月|近几个月|最近几个月|这几个月|这半年|半年内|Q[1-4]|第[一二三四1-4]季度|金九银十)/i;

/**
 * 推断问题语义上的时间意图（`none` / `instant_event` / `short_term` / `medium_term` / `lifetime`），
 * 与排盘引擎内部使用的 `inferFortuneScope`（流日/流月/流年计算窗口）职责解耦。
 */
export function inferSemanticTimeIntent(
  question: string,
  options?: { referenceYear?: number; neural?: MultiTaskPrediction },
): SemanticTimeIntentResult {
  const refYear = options?.referenceYear ?? getBeijingYMD().year;
  const raw = (question || '').trim();
  if (!raw) {
    return { intent: 'none', confidence: 0.5, source: 'fallback', reason: '未提供问题文本' };
  }

  const normalized = stripBirthYearMentions(normalizeChineseYears(timingQuestion(raw)), refYear)
    .replace(CURRENT_AGE_DISTRACTOR_RE, ' ')
    .replace(PAST_DURATION_DISTRACTOR_RE, ' ');

  const isFourPillarReverse =
    (normalized.match(PILLAR_RE)?.length ?? 0) >= 3 ||
    /(?:四柱|干支).{0,8}(?:反推|倒推|反查)|(?:反推|倒推|反查)/.test(normalized);
  if ((isFourPillarReverse || STATIC_LOOKUP_RE.test(normalized)) && !FUTURE_FORTUNE_RE.test(normalized)) {
    return { intent: 'none', confidence: 0.92, source: 'rule', reason: '静态查盘/工具查询（无时间跨度）' };
  }
  const futureDay = futureDayReferences(normalized).length > 0;
  if (TIMELESS_NATAL_RE.test(normalized) && !futureDay && !ANY_EXPLICIT_TIME_RE.test(normalized)) {
    return { intent: 'none', confidence: 0.9, source: 'rule', reason: '静态原局/性格特点查询（无时间跨度）' };
  }
  if (LIFETIME_RE.test(normalized)) {
    return { intent: 'lifetime', confidence: 0.94, source: 'rule', reason: '明确长期/一生大运跨度' };
  }
  if (
    MEDIUM_TERM_RE.test(normalized) ||
    (ANNUAL_OR_MULTIYEAR_RE.test(normalized) && !futureDay && !SUBANNUAL_OR_DAY_OVERRIDE_RE.test(normalized))
  ) {
    return { intent: 'medium_term', confidence: 0.9, source: 'rule', reason: '明确年度/多年中期跨度' };
  }
  if (INSTANT_NOW_RE.test(normalized) && !futureDay && !FUTURE_HORIZON_OVERRIDE_RE.test(normalized)) {
    return { intent: 'instant_event', confidence: 0.9, source: 'rule', reason: '明确当下/今日即时事件' };
  }
  if (futureDay || EXPLICIT_SHORT_HORIZON_RE.test(normalized)) {
    return { intent: 'short_term', confidence: 0.88, source: 'rule', reason: '明确近日/周/月短期跨度' };
  }

  const neural = options?.neural ?? getMultiTaskPredictor()?.(raw);
  if (neural) {
    return {
      intent: neural.timeIntent.top,
      confidence: neural.timeIntent.confidence,
      source: 'neural',
      reason: '语义时间意图识别',
    };
  }
  return { intent: 'none', confidence: 0.5, source: 'fallback', reason: '未识别到明确时间跨度' };
}
