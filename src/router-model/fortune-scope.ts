import fortunePhrases from './fortune-phrases.json';
import { EARTHLY_BRANCHES } from '../systems/shared/ganzhi-constants';
import { addCivilDays as addDays, getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';
import { lunarToCivilDate } from '../systems/birth-time';
import { getLunarDayForSolarDate } from '../systems/lunar-calendar';
import { compilePatterns, parseCalendarNumber, replaceChineseYears } from './text-patterns';
import { resolveFortuneTimingMode, type FortuneTimingMode } from './fortune-timing-provider';

export type FortuneScopeFocus =
  | 'natal' | 'full-month-days' | 'full-week-days' | 'explicit-dates' | 'day-term' | 'month-term'
  | 'explicit-years' | 'short-term' | 'medium-term' | 'lifetime' | 'default';

export type FortuneGranularity = 'natal' | 'day' | 'month' | 'year' | 'lifetime';

export { setDefaultFortuneTimingModeProvider, type FortuneTimingMode, type FortuneTimingModeProvider } from './fortune-timing-provider';

export interface TargetMonth {
  year: number;
  month: number; // 1..12
}

export interface TargetDate extends TargetMonth {
  day: number; // 1..31
}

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
type YearRange = { minYear: number; maxYear: number };
const MAX_RETURNED_YEARS = 6;
const AGE_BOUNDS = { minYear: 1, maxYear: 100 };
const DEFAULT_YEAR_RANGE = { minYear: MIN_YEAR, maxYear: MAX_YEAR };

const {
  FULL_MONTH_DAILY_RE, FULL_WEEK_DAILY_RE, WEEKDAY_RE, EXPLICIT_DAILY_ASK_RE,
  MONTH_TERM_RE, LIFETIME_RE, MEDIUM_TERM_RE, SHORT_TERM_RE,
} = compilePatterns(fortunePhrases);

const CALENDAR_PREFIX = String.raw`(?:(公历|阳历|农历|阴历)\s*)?`;
const NUMERIC_DATE = String.raw`[12]\d{3}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}(?!\d)`;
const LUNAR_CALENDAR = '(?:农历|阴历)';
const LUNAR_YEAR = String.raw`(?:[12]\d{3}\s*年|(?:今年|明年|后年)(?:\s*的)?)`;
const LUNAR_PREFIX = String.raw`(?:${LUNAR_CALENDAR}\s*(?:${LUNAR_YEAR}\s*)?|${LUNAR_YEAR}\s*${LUNAR_CALENDAR}\s*)`;
const LUNAR_MONTH = String.raw`(?:\d{1,2}|正|冬|腊|十[一二]?|[一二三四五六七八九])`;
const LUNAR_DAY = String.raw`(?:\d{1,2}|初[一二三四五六七八九十]|[二三]?十[一二三四五六七八九]?|廿[一二三四五六七八九]?|[一二三四五六七八九])(?![\d一二三四五六七八九十廿])`;
const LUNAR_DATE = String.raw`(?<!\d)(?:${LUNAR_PREFIX}(?:闰\s*)?${LUNAR_MONTH}\s*月\s*${LUNAR_DAY}|${LUNAR_CALENDAR}\s*${NUMERIC_DATE})\s*[日号]?`;
const LUNAR_DATE_RE = new RegExp(LUNAR_DATE, 'g');
const LUNAR_MONTH_DAY_RE = new RegExp(String.raw`(?:(闰)\s*)?(${LUNAR_MONTH})\s*月\s*(${LUNAR_DAY})`);
const LUNAR_YEAR_RE = /[12]\d{3}(?=\s*年)|今年|明年|后年/;
const GREGORIAN_DATE = String.raw`(?<!\d)([12]\d{3})\s*(?:年|[-/.])\s*(\d{1,2})\s*(?:月|[-/.])\s*(\d{1,2})(?!\d)\s*[日号]?`;
const EXPLICIT_DATE_RE = new RegExp(String.raw`${LUNAR_DATE}|${GREGORIAN_DATE}`, 'g');

const BIRTH_PREFIX = String.raw`(?:出生(?:年月日|日期|时间|年月|于|在)?|生[于日])\s*[:：]?\s*`;
const BIRTH_MARKER = String.raw`(?:出生|生人|生的|[生男女](?=[，。！？；,;!?\s]|$))`;
const BIRTH_PAUSE = String.raw`\s*[,，、]?\s*`;
const BIRTH_CLOCK_NUMBER = String.raw`(?:\d{1,2}|[零一二两三四五六七八九十百]{1,3})`;
const BIRTH_CLOCK = String.raw`(?:(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里|深夜)\s*)?(?:\d{1,2}\s*[:：]\s*\d{2}(?:[:：]\d{2})?|${BIRTH_CLOCK_NUMBER}\s*[点时](?:\s*(?:半|${BIRTH_CLOCK_NUMBER}\s*分?))?|[${EARTHLY_BRANCHES.join('')}]\s*时)`;
const BIRTH_SUFFIX = String.raw`${BIRTH_PAUSE}(?:(?:${BIRTH_CLOCK}|${BIRTH_CLOCK_NUMBER}\s*分)${BIRTH_PAUSE})?${BIRTH_MARKER}`;
const DATE_QUERY_PREFIX_RE = /(?:回顾|复盘|回看|回溯|重温|查看|查询|看|查|问|比较|对比)(?:一下)?[\s，,、：:]*$/;
const DATE_QUERY_JOIN_RE = /^(?:[\s]*[，,、]+|[\s，,、]*(?:和|与|跟|及|以及|对比|比较|至|到|vs\.?))[\s，,、]*$/i;
const ISO_TIME = String.raw`T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?`;
const YEAR_DATE_MENTION = String.raw`([12]\d{3})(?!\d)(?:(\s*(?:年|[-/.])\s*\d{1,2}\s*(?:月|[-/.])\s*\d{1,2}(?!\d)(?:${ISO_TIME})?\s*[日号]?)|\s*年?(?:\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?)?)`;
const YEARLESS_DATE = String.raw`\d{1,2}\s*月\s*\d{1,2}\s*[日号]`;

const DATE_MENTION_RE = new RegExp(
  String.raw`(?<!\d)(${BIRTH_PREFIX})?(?:(${LUNAR_DATE})(?:${ISO_TIME})?|${CALENDAR_PREFIX}(?:${YEAR_DATE_MENTION}|${YEARLESS_DATE}))(${BIRTH_SUFFIX})?`,
  'gi',
);
const SHORT_YEAR = /(?<!\d)([23]\d)\s*年(?!龄|纪|了|多|来|前|后|间|头|内|经验|资历|工龄|婚龄)/g;
const YEAR_DURATION_PREFIX = /(?:工作|结婚|毕业|认识|待了|做了|干了|过了|还有|满|超过|近|约|大概|差不多|快|已经|将近|一共|总共|长达|第)\s*$/;

function normalizeChineseYears(text: string): string {
  const normalized = replaceChineseYears(text);
  return normalized.replace(SHORT_YEAR, (match, year: string, offset: number) => {
    const prefix = normalized.slice(Math.max(0, offset - 8), offset);
    return YEAR_DURATION_PREFIX.test(prefix) ? match : `20${year}年`;
  });
}

function getBeijingYMD(refTimestamp?: number): TargetDate {
  const ts = typeof refTimestamp === 'number' && Number.isFinite(refTimestamp) ? refTimestamp : Date.now();
  const { year, month, day } = getCivilDateTimeAtFixedOffset(new Date(ts));
  return { year, month, day };
}

function daysInMonth(year: number, month: number): TargetDate[] {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: lastDay }, (_, i) => ({ year, month, day: i + 1 }));
}

function stripBirthYearMentions(text: string, refYear: number): string {
  let lastKeptQueryDateEnd = -1;
  return text.replace(DATE_MENTION_RE, (match, birthPrefix, lunarDate, calendarPrefix, year, fullDate, birthSuffix, offset: number) => {
    if (birthPrefix || birthSuffix) return ' ';
    const mentionedYear = lunarDate ? /[12]\d{3}/.exec(lunarDate)?.[0] : year;
    const likelyBirthDate = (lunarDate || calendarPrefix || fullDate) && Number(mentionedYear) < refYear - 12;
    if (
      DATE_QUERY_PREFIX_RE.test(text.slice(0, offset)) ||
      (lastKeptQueryDateEnd >= 0 && DATE_QUERY_JOIN_RE.test(text.slice(lastKeptQueryDateEnd, offset)))
    ) {
      lastKeptQueryDateEnd = offset + match.length;
      return match;
    }
    return likelyBirthDate ? ' ' : match;
  });
}

const RELATIVE_YEAR: Record<string, number> = { 今年: 0, 明年: 1, 后年: 2 };

function resolveYear(term: string | undefined, reference: number, fallbackOffset = 0): number {
  if (!term) return reference + fallbackOffset;
  return term in RELATIVE_YEAR ? reference + RELATIVE_YEAR[term] : Number(term);
}

function resolveLunarTarget(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetDate | undefined {
  const chineseDate = LUNAR_MONTH_DAY_RE.exec(text);
  const [yearTerm, monthText, dayText] = chineseDate
    ? [LUNAR_YEAR_RE.exec(text)?.[0], chineseDate[2], chineseDate[3]]
    : text.match(/\d+/g)!;
  const month = parseCalendarNumber(monthText, true);
  const day = parseCalendarNumber(dayText, true);
  if (month < 1 || month > 12 || day < 1 || day > 30) return;

  const year = yearTerm ? resolveYear(yearTerm, ref.year) :
    getLunarDayForSolarDate(addDays(ref, 0)).getLunarMonth().getYear();
  const convert = (lunarYear: number) => {
    if (lunarYear < minYear - 1 || lunarYear > maxYear) return;
    try {
      return lunarToCivilDate(lunarYear, month, day, Boolean(chineseDate?.[1]));
    } catch {
      // 无效的闰月或超出当月天数的日期不生成流日。
      return;
    }
  };
  const date = convert(year);
  if (!yearTerm && date && Date.UTC(date.year, date.month - 1, date.day) < Date.UTC(ref.year, ref.month - 1, ref.day - 7)) {
    return convert(year + 1);
  }
  return date;
}

function extractExplicitDates(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetDate[] {
  const found = new Map<number, TargetDate>();
  const pushDate = (year: number, month: number, day: number) => {
    if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) return;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      found.set(year * 10000 + month * 100 + day, { year, month, day });
    }
  };

  const remaining = text.replace(EXPLICIT_DATE_RE, (match, year: string | undefined, month: string, day: string) => {
    if (year) {
      pushDate(Number(year), Number(month), Number(day));
    } else {
      const date = resolveLunarTarget(match, ref, { minYear, maxYear });
      if (date) pushDate(date.year, date.month, date.day);
    }
    return ' '.repeat(match.length);
  });

  for (const [, prefix, monthText, dayText] of remaining.matchAll(MONTH_DAY_PATTERN)) {
    const month = Number(monthText);
    const day = Number(dayText);
    const passed = month < ref.month || (month === ref.month && day < ref.day - 7);
    pushDate(resolveYear(prefix, ref.year, Number(passed)), month, day);
  }
  return [...found.values()].slice(0, 5);
}

const MONTH_DAY_PATTERN = /(明年|后年|今年)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;
const DATE_MONTH_EXCLUSION = /(?:[12]\d{3}\s*年|明年|后年|今年)?\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g;
const MONTH_PATTERN = /(?:([12]\d{3})\s*年|(明年|后年|今年))?\s*(\d{1,2})\s*月(?!\s*\d{1,2}\s*[日号])/g;

function extractExplicitMonths(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetMonth[] {
  const cleaned = text.replace(LUNAR_DATE_RE, ' ').replace(DATE_MONTH_EXCLUSION, ' ');
  const found = new Map<number, TargetMonth>();
  for (const [, yearText, relative, monthText] of cleaned.matchAll(MONTH_PATTERN)) {
    const month = Number(monthText);
    const year = resolveYear(yearText || relative, ref.year, Number(month < ref.month));
    if (year >= minYear && year <= maxYear && month >= 1 && month <= 12) {
      found.set(year * 100 + month, { year, month });
    }
  }
  return [...found.values()].slice(0, 6);
}

const SEASON_PATTERN = /(?:(?<!\d)(?<year>[12]\d{3})\s*年?\s*|(?<relative>今年|明年|后年)\s*)?(?<period>上半年|下半年|Q(?<q>[1-4])(?!\d)|第?(?<quarter>[一二三四1-4])季度|开春|初|[春夏秋冬](?:天|季|(?!节|运(?!势)))|金九银十)/gi;
const SEASON_START: Record<string, number> = { 春: 2, 夏: 5, 秋: 8, 冬: 11 };
const SEASON_WINDOWS: Record<string, [start: number, count: number]> = {
  上半年: [1, 6], 下半年: [7, 6], 金九银十: [9, 2],
};

function extractSeasonalMonths(text: string, ref: TargetDate, monthWindow: MonthWindow): TargetMonth[] {
  for (const match of text.matchAll(SEASON_PATTERN)) {
    const { year, relative, period, q, quarter } = match.groups!;
    const yearBound = year !== undefined || relative !== undefined;
    if (period === '初' && !yearBound) continue;
    if (/^[春夏秋冬]$/.test(period) && !yearBound &&
      !/^(?:运势|流月|[，。？！\s]|$)/.test(text.slice(match.index + match[0].length))) continue;

    const targetYear = resolveYear(year ?? relative, ref.year, Number(period === '开春'));
    const [start, count] = q || quarter ? [(parseCalendarNumber(q ?? quarter) - 1) * 3 + 1, 3] :
      SEASON_WINDOWS[period] ?? [SEASON_START[period[0]] ?? 2, 3];
    // Preserve the actual calendar rollover here. The caller filters against the requested year bounds.
    return Array.from({ length: count }, (_, index) => {
      const month = start + index;
      return month > 12 ? { year: targetYear + 1, month: month - 12 } : { year: targetYear, month };
    });
  }
  return /年底前|今年底|过年前|春节前/.test(text) ? monthWindow(3) : [];
}

type DayWindow = (count: number, offset?: number, start?: TargetDate) => TargetDate[];
function weekWindow(query: string, ref: TargetDate, dayWindow: DayWindow) {
  const weekday = WEEKDAY_RE.exec(query);
  const term = weekday ? undefined : FULL_WEEK_DAILY_RE.exec(query)?.[0];
  if (!weekday && !term) return;
  const day = (new Date(Date.UTC(ref.year, ref.month - 1, ref.day)).getUTCDay() + 6) % 7;
  if (!weekday) {
    const offset = /^下(?:一)?周/.test(term!) ? 7 - day : /^(?:这(?:一)?周|本周)/.test(term!) ? -day : 0;
    return { dates: dayWindow(7, offset), focus: 'full-week-days', reason: '整周流日窗（7天）' } as const;
  }
  const prefix = weekday[1] || weekday[3];
  const char = weekday[2] || weekday[4];
  const next = prefix.startsWith('下');
  const delta = (char === '末' ? 5 : '一二三四五六日'.indexOf(char === '天' ? '日' : char)) - day;
  if (char === '末') {
    return { dates: dayWindow(2, delta + (next ? 7 : 0)), focus: 'day-term', reason: '指定星期流日窗（2天）' } as const;
  }
  const offset = delta + (next || (delta < 0 && !/^[这本]/.test(prefix)) ? 7 : 0);
  const dates = dayWindow(3, offset - 1);
  return { dates, anchorDate: dates[1], focus: 'day-term', reason: '指定星期流日窗（3天）' } as const;
}

const AGE_RANGE = /(\d+)\s*岁?\s*(?:-|~|～|到|至)\s*(\d+)\s*岁/g;
const AGE_SINGLE = /(\d+)\s*岁(?:那年|的时候|左右|前后|运势|怎么样|好不好|适合)?/g;
const YEAR_RANGE = /([12]\d{3})\s*年?\s*(?:-|~|～|到|至)\s*([12]\d{3})\s*年?/g;
const YEAR_SINGLE = /(?<!\d)([12]\d{3})(?!\d)/g;
const SELF_REPORTED_AGE = /(?:我|本人|目前|现在|今年|刚满|虚岁|周岁)\s*$/;

function mentionedNumbers(text: string, bounds: YearRange, age = false): number[] {
  const found = new Set<number>();
  for (const [, first, last] of text.matchAll(age ? AGE_RANGE : YEAR_RANGE)) {
    const start = Number(first);
    const end = Number(last);
    if (age && (start < 1 || start > 100)) found.add(start);
    if (start >= bounds.minYear && end <= bounds.maxYear && end - start <= (age ? 8 : 10)) {
      for (let value = start; value <= end; value++) found.add(value);
    }
  }
  for (const match of text.matchAll(age ? AGE_SINGLE : YEAR_SINGLE)) {
    const number = Number(match[1]);
    if (age) {
      if (SELF_REPORTED_AGE.test(text.slice(Math.max(0, match.index - 6), match.index)) && !/那年|运势/.test(match[0])) continue;
    } else if (number < bounds.minYear || number > bounds.maxYear) continue;
    found.add(number);
  }
  return [...found];
}

function sortedUnique(numbers: number[]): number[] {
  return [...new Set(numbers)].sort((left, right) => left - right);
}
function expandExplicitYears(years: number[], clamp: (year: number) => number): number[] {
  const neighbors = years.flatMap((year) => [clamp(year - 1), clamp(year + 1)]);
  const expanded = sortedUnique([...years, ...neighbors]);
  if (expanded.length <= MAX_RETURNED_YEARS) return expanded;
  return [...new Set([...years, ...neighbors])].slice(0, MAX_RETURNED_YEARS).sort((left, right) => left - right);
}

type MonthWindow = (count: number, offset?: number, start?: TargetMonth) => TargetMonth[];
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
    return scope('explicit-dates', 'day', `指定日期流日窗（${labels}）`, {
      years: [...new Set(yearWindow(2, anchor.year))], explicitYears: [anchor.year],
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
  const explicitYears = ageYears.length ? ageYears : mentionedNumbers(q.replace(LUNAR_DATE_RE, ' '), yearRange).sort((a, b) => a - b);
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
