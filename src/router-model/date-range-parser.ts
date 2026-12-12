import fortunePhrases from './fortune-phrases.json';
import { EARTHLY_BRANCHES } from '../systems/shared/ganzhi-constants';
import { addCivilDays as addDays, getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';
import { lunarBirthToCivilDate, lunarYearForCivilDate } from '../systems/lunar-birth-date';
import { compilePatterns, parseCalendarNumber, replaceChineseYears } from './text-patterns';
import {
  BIRTH_DATE_PREFIX_TOKENS_SRC, CALENDAR_KEYWORD_BODY, CHINESE_WEEKDAYS, DATE_QUERY_JOIN_TOKENS_SRC,
  DATE_QUERY_VERB_SRC, FULL_DAY_PERIOD_SRC, LUNAR_CALENDAR_SRC, NUMERIC_DATE_SRC, RELATIVE_YEAR,
} from './chinese-time-patterns';

export interface TargetMonth {
  year: number;
  month: number; // 1..12
}

export interface TargetDate extends TargetMonth {
  day: number; // 1..31
}

export type YearRange = { minYear: number; maxYear: number };
export type DayWindow = (count: number, offset?: number, start?: TargetDate) => TargetDate[];
export type MonthWindow = (count: number, offset?: number, start?: TargetMonth) => TargetMonth[];

export const {
  FULL_MONTH_DAILY_RE, FULL_WEEK_DAILY_RE, WEEKDAY_RE, EXPLICIT_DAILY_ASK_RE,
  MONTH_TERM_RE, LIFETIME_RE, MEDIUM_TERM_RE, SHORT_TERM_RE,
} = compilePatterns(fortunePhrases);

const CALENDAR_PREFIX = String.raw`(?:(${CALENDAR_KEYWORD_BODY})\s*)?`;
const LUNAR_YEAR = String.raw`(?:[12]\d{3}\s*年|(?:前年|去年|今年|明年|后年)(?:\s*的)?)`;
const LUNAR_PREFIX = String.raw`(?:${LUNAR_CALENDAR_SRC}\s*(?:${LUNAR_YEAR}\s*)?|${LUNAR_YEAR}\s*${LUNAR_CALENDAR_SRC}\s*)`;
const LUNAR_MONTH = String.raw`(?:\d{1,2}|正|冬|腊|十[一二]?|[一二三四五六七八九])`;
const LUNAR_DAY = String.raw`(?:\d{1,2}|初[一二三四五六七八九十]|[二三]?十[一二三四五六七八九]?|廿[一二三四五六七八九]?|[一二三四五六七八九])(?![\d一二三四五六七八九十廿])`;
const LUNAR_DATE = String.raw`(?<!\d)(?:${LUNAR_PREFIX}(?:闰\s*)?${LUNAR_MONTH}\s*月\s*${LUNAR_DAY}|${LUNAR_CALENDAR_SRC}\s*${NUMERIC_DATE_SRC})\s*[日号]?`;
export const LUNAR_DATE_RE = new RegExp(LUNAR_DATE, 'g');
const LUNAR_MONTH_DAY_RE = new RegExp(String.raw`(?:(闰)\s*)?(${LUNAR_MONTH})\s*月\s*(${LUNAR_DAY})`);
const LUNAR_YEAR_RE = /[12]\d{3}(?=\s*年)|前年|去年|今年|明年|后年/;
const GREGORIAN_DATE = String.raw`(?<!\d)([12]\d{3})\s*(?:年|[-/.])\s*(\d{1,2})\s*(?:月|[-/.])\s*(\d{1,2})(?!\d)\s*[日号]?`;
const EXPLICIT_DATE_RE = new RegExp(String.raw`${LUNAR_DATE}|${GREGORIAN_DATE}`, 'g');

const BIRTH_PREFIX = String.raw`${BIRTH_DATE_PREFIX_TOKENS_SRC}\s*[:：]?\s*`;
const BIRTH_MARKER = String.raw`(?:出生|生人|生的|[生男女](?=[，。！？；,;!?\s]|$))`;
const BIRTH_PAUSE = String.raw`\s*[,，、]?\s*`;
const BIRTH_CLOCK_NUMBER = String.raw`(?:\d{1,2}|[零一二两三四五六七八九十百]{1,3})`;
const BIRTH_CLOCK = String.raw`(?:${FULL_DAY_PERIOD_SRC}\s*)?(?:\d{1,2}\s*[:：]\s*\d{2}(?:[:：]\d{2})?|${BIRTH_CLOCK_NUMBER}\s*[点时](?:\s*(?:半|${BIRTH_CLOCK_NUMBER}\s*分?))?|[${EARTHLY_BRANCHES.join('')}]\s*时)`;
const BIRTH_SUFFIX = String.raw`${BIRTH_PAUSE}(?:(?:${BIRTH_CLOCK}|${BIRTH_CLOCK_NUMBER}\s*分)${BIRTH_PAUSE})?${BIRTH_MARKER}`;
const DATE_QUERY_PREFIX_RE = new RegExp(`${DATE_QUERY_VERB_SRC}$`);
const DATE_QUERY_JOIN_RE = new RegExp(String.raw`^(?:[\s]*[，,、]+|[\s，,、]*${DATE_QUERY_JOIN_TOKENS_SRC})[\s，,、]*$`, 'i');
const ISO_TIME = String.raw`T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?`;
const YEAR_DATE_MENTION = String.raw`([12]\d{3})(?!\d)(?:(\s*(?:年|[-/.])\s*\d{1,2}\s*(?:月|[-/.])\s*\d{1,2}(?!\d)(?:${ISO_TIME})?\s*[日号]?)|\s*年?(?:\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?)?)`;
const YEARLESS_DATE = String.raw`\d{1,2}\s*月\s*\d{1,2}\s*[日号]`;

const DATE_MENTION_RE = new RegExp(
  String.raw`(?<!\d)(${BIRTH_PREFIX})?(?:(${LUNAR_DATE})(?:${ISO_TIME})?|${CALENDAR_PREFIX}(?:${YEAR_DATE_MENTION}|${YEARLESS_DATE}))(${BIRTH_SUFFIX})?`,
  'gi',
);
const SHORT_YEAR = /(?<!\d)([23]\d)\s*年(?!龄|纪|了|多|来|前|后|间|头|内|经验|资历|工龄|婚龄)/g;
const YEAR_DURATION_PREFIX = /(?:工作|结婚|毕业|认识|待了|做了|干了|过了|还有|满|超过|近|约|大概|差不多|快|已经|将近|一共|总共|长达|第)\s*$/;

export function normalizeChineseYears(text: string): string {
  const normalized = replaceChineseYears(text);
  return normalized.replace(SHORT_YEAR, (match, year: string, offset: number) => {
    const prefix = normalized.slice(Math.max(0, offset - 8), offset);
    return YEAR_DURATION_PREFIX.test(prefix) ? match : `20${year}年`;
  });
}

export function getBeijingYMD(refTimestamp?: number): TargetDate {
  const ts = typeof refTimestamp === 'number' && Number.isFinite(refTimestamp) ? refTimestamp : Date.now();
  const { year, month, day } = getCivilDateTimeAtFixedOffset(new Date(ts));
  return { year, month, day };
}

export function daysInMonth(year: number, month: number): TargetDate[] {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: lastDay }, (_, i) => ({ year, month, day: i + 1 }));
}

const LIKELY_BIRTH_FOLLOW_RE = /^\s*(?:(?:阳历|公历|农历|阴历)\s*(?:\d{1,2}\s*月\s*\d{1,2}[日号]?)?\s*)?(?:出生|生人|生的|生于|属[鼠牛虎兔龙蛇马羊猴鸡狗猪]|[早中上下午夜晚凌]|半夜|\d{1,2}[点时:]|[子丑寅卯辰巳午未申酉戌亥]时|[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])/;
const TWO_DIGIT_BIRTH_RE = /(?<!\d)(?:(?:我|他|她|男|女|老公|老婆|男友|女友|对象|闺女|儿子|女儿|妈妈|爸爸|助理|上司|朋友|孩子)\s*)?(?:[5-9]\d|0\d|1[0-4])年\s*(?:(?:农历|阴历|公历|阳历)\s*)?(?:(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})月(?:\s*(?:\d{1,2}|初[一二三四五六七八九十]|[二三]?十[一二三四五六七八九]?|廿[一二三四五六七八九]?)[日号]?)?|冬天|夏天|春天|秋天)(?:\s*(?:早上|上午|中午|下午|晚上|凌晨|半夜|傍晚|[早晚]|大概)?\s*(?:\d{1,2}[点时:]\d{0,2}|[零一二两三四五六七八九十]{1,2}[点时](?:半|\d{1,2}分)?|[子丑寅卯辰巳午未申酉戌亥]时初?)?)?(?:\s*(?:出生|生人|生的|生(?=[，。！？；,;!?\s]|$)|男|女))?/g;

export function stripBirthYearMentions(text: string, refYear: number): string {
  let lastKeptQueryDateEnd = -1;
  const firstPass = text.replace(DATE_MENTION_RE, (match, birthPrefix, lunarDate, calendarPrefix, year, fullDate, birthSuffix, offset: number) => {
    if (birthPrefix || birthSuffix) return ' ';
    const mentionedYear = lunarDate ? /[12]\d{3}/.exec(lunarDate)?.[0] : year;
    const after = text.slice(offset + match.length);
    const likelyBirthDate =
      ((lunarDate || calendarPrefix || fullDate) && Number(mentionedYear) < refYear - 12) ||
      (Boolean(mentionedYear) && Number(mentionedYear) < refYear - 12 && LIKELY_BIRTH_FOLLOW_RE.test(after));
    if (
      DATE_QUERY_PREFIX_RE.test(text.slice(0, offset)) ||
      (lastKeptQueryDateEnd >= 0 && DATE_QUERY_JOIN_RE.test(text.slice(lastKeptQueryDateEnd, offset)))
    ) {
      lastKeptQueryDateEnd = offset + match.length;
      return match;
    }
    return likelyBirthDate ? ' ' : match;
  });
  return firstPass.replace(TWO_DIGIT_BIRTH_RE, (match, offset: number) =>
    DATE_QUERY_PREFIX_RE.test(firstPass.slice(0, offset)) ? match : ' ',
  );
}

export function resolveYear(term: string | undefined, reference: number, fallbackOffset = 0): number {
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

  let year: number;
  if (yearTerm) {
    year = resolveYear(yearTerm, ref.year);
  } else {
    const normalizedRef = addDays(ref, 0);
    if (normalizedRef.year < 1900 || normalizedRef.year > 2199) return;
    year = lunarYearForCivilDate(normalizedRef.year, normalizedRef.month, normalizedRef.day);
  }
  const convert = (lunarYear: number) => {
    if (lunarYear < minYear - 1 || lunarYear > maxYear) return;
    try {
      return lunarBirthToCivilDate(lunarYear, month, day, Boolean(chineseDate?.[1]));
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

const MONTH_DAY_PATTERN = /(?:(前年|去年|今年|明年|后年)\s*的?)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;
const DATE_MONTH_EXCLUSION = /(?:[12]\d{3}\s*年|(?:前年|去年|今年|明年|后年)\s*的?)?\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g;
const MONTH_PATTERN = /(?:([12]\d{3})\s*年|(前年|去年|今年|明年|后年)\s*的?)?\s*(\d{1,2})\s*月(?!\s*\d{1,2}\s*[日号])/g;

export function extractExplicitDates(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetDate[] {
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

const RANGE_YEAR = String.raw`(?:([12]\d{3})\s*年\s*|(${Object.keys(RELATIVE_YEAR).join('|')})\s*的?\s*)?`;
const RANGE_MONTH = String.raw`(\d{1,2})\s*月\s*`;
const RANGE_DAY = String.raw`(\d{1,2})\s*[日号]`;
const RANGE_START = String.raw`(?:${NUMERIC_DATE_SRC}|${RANGE_YEAR}${RANGE_MONTH}${RANGE_DAY})`;
const RANGE_END = String.raw`(?:${NUMERIC_DATE_SRC}|${RANGE_YEAR}(?:${RANGE_MONTH})?${RANGE_DAY})`;
const DATE_RANGE_RE = new RegExp(String.raw`(?<!\d)(?<from>${RANGE_START})\s*(?:到|至|[-–—~～])\s*(?<to>${RANGE_END})`, 'g');
const RANGE_ENDPOINT_RE = new RegExp(String.raw`^${RANGE_YEAR}(?:${RANGE_MONTH})?${RANGE_DAY}$`);

function rangeEndpoint(text: string) {
  const chinese = RANGE_ENDPOINT_RE.exec(text);
  if (chinese) {
    const [, year, relative, month, day] = chinese;
    return { year: year ?? relative, month: month === undefined ? undefined : Number(month), day: Number(day) };
  }
  const [year, month, day] = text.split(/\s*[-/.]\s*/);
  return { year, month: Number(month), day: Number(day) };
}

export function extractExplicitDateRange(text: string, ref: TargetDate, bounds: YearRange): TargetDate[] {
  const checkedTimestamp = (year: number, month: number, day: number) => {
    if (year < bounds.minYear || year > bounds.maxYear || month < 1 || month > 12 || day < 1) return NaN;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() : NaN;
  };
  // Leave lunar dates to the calendar-aware single-date parser.
  const civilText = text.replace(LUNAR_DATE_RE, ' ');
  for (const { groups } of civilText.matchAll(DATE_RANGE_RE)) {
    const from = rangeEndpoint(groups!.from);
    const to = rangeEndpoint(groups!.to);
    if (from.month === undefined) continue;
    const endMonth = to.month ?? from.month;
    const rollsYear = endMonth < from.month;
    const passed = from.month < ref.month || (from.month === ref.month && from.day < ref.day - 7);
    const startYear = to.year && !from.year
      ? resolveYear(to.year, ref.year) - Number(rollsYear)
      : resolveYear(from.year, ref.year, Number(passed));
    const endYear = to.year ? resolveYear(to.year, ref.year) : startYear + Number(rollsYear);
    const start = checkedTimestamp(startYear, from.month, from.day);
    const end = checkedTimestamp(endYear, endMonth, to.day);
    const days = (end - start) / 86_400_000 + 1;
    if (days >= 1 && days <= 31) {
      const first = { year: startYear, month: from.month, day: from.day };
      return Array.from({ length: days }, (_, index) => addDays(first, index));
    }
  }
  const xunMatch = /(?:(?<year>[12]\d{3})\s*年\s*|(?<rel>前年|去年|今年|明年|后年)\s*的?\s*)?(?<month>\d{1,2})\s*月\s*(?<part>[上中下])旬/u.exec(civilText);
  if (xunMatch?.groups) {
    const month = Number(xunMatch.groups.month);
    const part = xunMatch.groups.part as '上' | '中' | '下';
    if (month >= 1 && month <= 12) {
      const explicitYear = xunMatch.groups.year ?? xunMatch.groups.rel;
      const startDay = part === '上' ? 1 : part === '中' ? 11 : 21;
      const baseYear = resolveYear(explicitYear, ref.year, Number(!explicitYear && (month < ref.month || (month === ref.month && ref.day > startDay + 10))));
      const monthLastDay = new Date(Date.UTC(baseYear, month, 0)).getUTCDate();
      const endDay = part === '上' ? 10 : part === '中' ? 20 : monthLastDay;
      if (baseYear >= bounds.minYear && baseYear <= bounds.maxYear) {
        return Array.from({ length: endDay - startDay + 1 }, (_, i) => ({ year: baseYear, month, day: startDay + i }));
      }
    }
  }
  return [];
}

export function extractExplicitMonths(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetMonth[] {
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

const SEASON_PATTERN = /(?:(?<!\d)(?<year>[12]\d{3})\s*年?\s*|(?<relative>前年|去年|今年|明年|后年)\s*)?(?<period>上半年|下半年|Q(?<q>[1-4])(?!\d)|第?(?<quarter>[一二三四1-4])季度|开春|初|(?<!立)[春夏秋冬](?:天|季|(?!节|运(?!势)))|金九银十)/gi;
const SEASON_START: Record<string, number> = { 春: 2, 夏: 5, 秋: 8, 冬: 11 };
const SEASON_WINDOWS: Record<string, [start: number, count: number]> = {
  上半年: [1, 6], 下半年: [7, 6], 金九银十: [9, 2],
};

export function extractSeasonalMonths(text: string, ref: TargetDate, monthWindow: MonthWindow): TargetMonth[] {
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
  const yearEndMatch = text.match(/(?:(?<!\d)(?<year>[12]\d{3})\s*年?\s*|(?<relative>前年|去年|今年|明年|后年)\s*)?(?:年底前|年底|过年前|春节前)/);
  if (yearEndMatch) {
    const { year, relative } = yearEndMatch.groups ?? {};
    const targetYear = resolveYear(year ?? relative, ref.year, 0);
    const startMonth = targetYear === ref.year ? (ref.month === 9 ? 9 : Math.max(ref.month, 10)) : 10;
    const months: TargetMonth[] = [];
    for (let m = startMonth; m <= 13; m++) {
      months.push(m > 12 ? { year: targetYear + 1, month: m - 12 } : { year: targetYear, month: m });
    }
    const afterEnd = text.slice((yearEndMatch.index ?? 0) + yearEndMatch[0].length);
    const rangeEndMatch = afterEnd.match(/^\s*(?:至|到|—|-|~)\s*(?:(?<endYear>[12]\d{3})\s*年?|(?<endRel>明年|后年))/);
    if (rangeEndMatch) {
      const endTargetYear = resolveYear(rangeEndMatch.groups?.endYear ?? rangeEndMatch.groups?.endRel, ref.year, 0);
      if (endTargetYear > targetYear) {
        for (let y = targetYear + 1; y <= endTargetYear; y++) {
          const yearMonths = y === targetYear + 1 ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [2, 5, 8, 11];
          for (const qm of yearMonths) {
            if (!months.some((item) => item.year === y && item.month === qm)) {
              months.push({ year: y, month: qm });
            }
          }
        }
        if (!months.some((item) => item.year === endTargetYear + 1 && item.month === 1)) {
          months.push({ year: endTargetYear + 1, month: 1 });
        }
      }
    }
    return months;
  }
  return [];
}

export function weekWindow(query: string, ref: TargetDate, dayWindow: DayWindow) {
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
  const delta = (char === '末' ? 5 : CHINESE_WEEKDAYS.indexOf(char === '天' ? '日' : char)) - day;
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

export function mentionedNumbers(text: string, bounds: YearRange, age = false): number[] {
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
