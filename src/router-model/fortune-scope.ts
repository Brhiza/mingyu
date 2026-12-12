import { addCivilDays as addDays } from '../systems/shared/fixed-offset-time';
import { NEGATED_CLAUSE_RE, PILLAR_RE } from './feature-query';
import { resolveFortuneTimingMode, type FortuneTimingMode } from './fortune-timing-provider';
import { getMultiTaskPredictor, type MultiTaskPrediction, type TimeIntentId } from './runtime-hook';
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
const RELATIVE_ANNUAL_TARGET = /(?:前年|去年)(?!\s*\d+\s*岁)|(?:明年|后年)(?=\s*的?\s*(?:全年|整体)?\s*(?:运势|年运|流年|财运|事业|感情|学业|健康|适合|买房|卖房|置业|投资|理财|跳槽|换工作|结婚|创业|考试|搬家|签约|发展|机会|走势|怎么样))/g;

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
  const scopeText = q.replace(NEGATED_CLAUSE_RE, ' ');

  const range = extractExplicitDateRange(scopeText, ref, yearRange);
  if (range.length) {
    const years = sortedUnique(range.map(({ year }) => year));
    const months = range.filter(({ month }, index) => !index || range[index - 1].month !== month)
      .map(({ year, month }) => ({ year, month }));
    return scope('explicit-dates', 'day', `指定日期区间（${range.length}天）`, {
      years, explicitYears: years, months, dates: range,
    });
  }

  if (FULL_MONTH_DAILY_RE.test(scopeText)) {
    const target = extractExplicitMonths(scopeText, ref, yearRange)[0] ??
      (NEXT_MONTH.test(scopeText) ? monthWindow(1, 1)[0] : { year: ref.year, month: ref.month });
    const dates = daysInMonth(target.year, target.month);
    return scope('full-month-days', 'day', `整月流日窗（${target.year}年${target.month}月共${dates.length}天）`, {
      years: [...new Set(yearWindow(2, target.year))], explicitYears: [target.year],
      months: [target, ...monthWindow(1, 1, target)], dates,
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
    return scope(focus, 'day', reason, {
      years: [...new Set(dates.map(({ year }) => year))], months, dates, ...(anchorDate && { anchorDate }),
    });
  }

  const isFourPillarNote = (scopeText.match(PILLAR_RE)?.length ?? 0) >= 3 ||
    /(?:四柱|干支).{0,8}(?:反推|倒推|反查)|(?:反推|倒推|反查)/.test(scopeText);
  const isDateLookupAsk =
    /(?:出生|生日|阳历|公历|农历|阴历|换算|对应|交节|节气|反推|倒推|反查).{0,16}(?:哪一天|哪天|哪日|几号|具体日期|哪年哪月哪日)|(?:哪一天|哪天|哪日|几号).{0,6}(?:出生|生人|交节)|几月几号|哪年哪月哪日/.test(scopeText);
  const hasDailyRangeAsk = /(?:这几天|近几天|最近几天|未来几天|过几天|十天半个月|半个月|挑个日子|选个日子)/.test(scopeText);

  const rule = RELATIVE_DAYS.find(([pattern]) => pattern.test(scopeText));
  const explicitDay = hasDailyRangeAsk ||
    (EXPLICIT_DAILY_ASK_RE.test(scopeText) && !isFourPillarNote && !isDateLookupAsk);
  if (explicitDay || (rule && !LIFETIME_RE.test(scopeText))) {
    const [, offset, count = 5, leadIn = 0] = rule ?? [];
    const dates = dayWindow(count, (offset ?? 0) - leadIn);
    return scope('day-term', 'day', `近日/择日流日窗（${count}天+3月）`, {
      years: yearWindow(2), months: monthWindow(3), dates,
      ...(offset !== undefined && { anchorDate: dates[leadIn] }),
    });
  }

  const explicitMonths = extractExplicitMonths(scopeText, ref, yearRange);
  const seasonalMonths = explicitMonths.length ? [] :
    extractSeasonalMonths(scopeText, ref, monthWindow).filter(({ year }) => year >= minYear && year <= maxYear);
  if (explicitMonths.length || seasonalMonths.length || (MONTH_TERM_RE.test(scopeText) && !isDateLookupAsk)) {
    let months = explicitMonths;
    if (months.length === 1) months = monthWindow(4, -1, months[0]);
    if (!months.length) {
      months = seasonalMonths.length ? seasonalMonths : monthWindow(
        /未来[五六56]个月|半年/.test(scopeText) ? 6 : 4, Number(NEXT_MONTH.test(scopeText)),
      );
    }
    const years = sortedUnique([...yearWindow(2), ...months.map(({ year }) => clampYear(year))]).slice(0, 3);
    const hasQuarterSampling = !explicitMonths.length && seasonalMonths.length > 5 && /(?:年底前|年底|过年前|春节前)/.test(scopeText);
    const hasFullNextYear = hasQuarterSampling && new Set(months.filter((m) => m.year > ref.year).map((m) => m.month)).size >= 10;
    const reason = hasFullNextYear
      ? `近期至次年连续全流月窗（共${months.length}个月）`
      : hasQuarterSampling
        ? `近期连续+次年跨季代表月窗（共${months.length}个采样月）`
        : `近期流月窗（${months.length}个月）`;
    return scope('month-term', 'month', reason, { years, months });
  }

  const ages = mentionedNumbers(scopeText, AGE_BOUNDS, true);
  const validAges = ages.filter((age) => age >= 1 && age <= 100);
  const invalidAge = validAges.length !== ages.length;
  const ageYears = birthYear && birthYear >= MIN_YEAR && birthYear <= (maxYear === MAX_YEAR ? 2050 : maxYear)
    ? sortedUnique(validAges.map((age) => clampYear(birthYear + age)))
    : [];
  const yearQuery = scopeText.replace(LUNAR_DATE_RE, ' ');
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
  const fallback = AUTO_WINDOWS.find(([pattern]) => pattern.test(scopeText));
  if (fallback) {
    const [focus, granularity, reason, yearsCount, monthsCount = 0, daysCount = 0] = fallback[1];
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
  if (predictor && !invalidAge && q && !isStaticOrReverseNote && !isTimelessNatalAsk) {
    const pred = predictor(q);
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
  return scope('default', 'year',
    invalidAge ? '指定年龄超出 1–100 岁范围，采用近期流年（3年窗）' : '常规默认近期流年（3年窗）',
    { years: yearWindow(3) });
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
  /(?:今天|今日|今晚|此刻|此时|当下|刚才|刚刚|明天|明日|后天|这周|本周|下周|周末|本月|这个月|下个月|几个月|半年|今年|明年|后年|流年|年运|大运|一辈子|一生|这辈子|未来|以后|晚年|什么时候|何时)/;
const FUTURE_FORTUNE_RE = /(?:运势|流年|大运|一辈子|一生|这辈子|未来.{0,3}年)/;
const ANNUAL_OR_MULTIYEAR_RE = /(?:明后年|后年|明年|来年|流年|年运|202[6-9]年?|203\d年?|今年)/;
const SUBANNUAL_OR_DAY_OVERRIDE_RE =
  /(?:今天|今日|今晚|明天|明日|后天|下周|这周|本周|本月|这个月|下个月|Q[1-4]|\d{1,2}月\d{1,2}[日号]|年底前|今年底|上半年|下半年|春天|开春|年初)/i;
const INSTANT_NOW_RE =
  /(?:此时此刻|此刻|此时|当下|按这秒|现在这一刻|按现在.{0,6}时刻|刚才|刚刚|半小时前|十分钟前|刚丢|跑丢|凭空消失|今天|今日|今晚|今早|这会儿)/;
const FUTURE_HORIZON_OVERRIDE_RE = /(?:明天|明日|后天|大后天|下周|这周|本周|下个月|未来.{0,3}年|明年|后年)/;
const EXPLICIT_SHORT_HORIZON_RE =
  /(?:明天|明日|后天|大后天|这几天|近几天|最近几天|未来几天|过几天|十天半个月|半个月|这周|本周|下周|周末|本月|这个月|下个月|下月|未来?[二两三四五六2-6]个月|近几个月|最近几个月|这几个月|这半年|半年内|Q[1-4]|第[一二三四1-4]季度|金九银十)/i;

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

  const normalized = stripBirthYearMentions(normalizeChineseYears(raw), refYear)
    .replace(NEGATED_CLAUSE_RE, ' ')
    .replace(CURRENT_AGE_DISTRACTOR_RE, ' ')
    .replace(PAST_DURATION_DISTRACTOR_RE, ' ');

  const isFourPillarReverse =
    (normalized.match(PILLAR_RE)?.length ?? 0) >= 3 ||
    /(?:四柱|干支).{0,8}(?:反推|倒推|反查)|(?:反推|倒推|反查)/.test(normalized);
  if ((isFourPillarReverse || STATIC_LOOKUP_RE.test(normalized)) && !FUTURE_FORTUNE_RE.test(normalized)) {
    return { intent: 'none', confidence: 0.92, source: 'rule', reason: '静态查盘/工具查询（无时间跨度）' };
  }
  if (TIMELESS_NATAL_RE.test(normalized) && !ANY_EXPLICIT_TIME_RE.test(normalized)) {
    return { intent: 'none', confidence: 0.9, source: 'rule', reason: '静态原局/性格特点查询（无时间跨度）' };
  }
  if (LIFETIME_RE.test(normalized)) {
    return { intent: 'lifetime', confidence: 0.94, source: 'rule', reason: '明确长期/一生大运跨度' };
  }
  if (
    MEDIUM_TERM_RE.test(normalized) ||
    (ANNUAL_OR_MULTIYEAR_RE.test(normalized) && !SUBANNUAL_OR_DAY_OVERRIDE_RE.test(normalized))
  ) {
    return { intent: 'medium_term', confidence: 0.9, source: 'rule', reason: '明确年度/多年中期跨度' };
  }
  if (INSTANT_NOW_RE.test(normalized) && !FUTURE_HORIZON_OVERRIDE_RE.test(normalized)) {
    return { intent: 'instant_event', confidence: 0.9, source: 'rule', reason: '明确当下/今日即时事件' };
  }
  if (EXPLICIT_SHORT_HORIZON_RE.test(normalized)) {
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
