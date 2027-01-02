import fortunePhrases from './fortune-phrases.json';
import { EARTHLY_BRANCHES } from '../systems/shared/ganzhi-constants';
import { addCivilDays as addDays, createUtcTimestamp, daysInGregorianMonth, getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';
import { lunarBirthToCivilDate, lunarYearForCivilDate } from '../systems/lunar-birth-date';
import { compilePatterns, parseCalendarNumber, replaceChineseYears } from './text-patterns';
import {
  BIRTH_DATE_PREFIX_TOKENS_SRC, CALENDAR_KEYWORD_BODY, CHINESE_WEEKDAYS, DATE_QUERY_JOIN_TOKENS_SRC,
  DATE_QUERY_SUFFIX, DATE_QUERY_VERB_SRC, FULL_DAY_PERIOD_SRC, linkDateQueries, LUNAR_CALENDAR_SRC, NUMERIC_DATE_SRC, RELATIVE_YEAR,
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
const LUNAR_DAY = String.raw`(?:\d{1,2}|初[一二三四五六七八九十]|[二三]?十[一二三四五六七八九]?|廿[一二三四五六七八九]?|一(?![般直整共些起个切带定])|[二三四五六七八九])(?![\d一二三四五六七八九十廿])`;
const LUNAR_DATE = String.raw`(?<!\d)(?:${LUNAR_PREFIX}(?:闰\s*)?${LUNAR_MONTH}\s*月\s*${LUNAR_DAY}|${LUNAR_CALENDAR_SRC}\s*${NUMERIC_DATE_SRC})\s*[日号]?`;
export const LUNAR_DATE_RE = new RegExp(LUNAR_DATE, 'g');
const LUNAR_MONTH_DAY_RE = new RegExp(String.raw`(?:(闰)\s*)?(${LUNAR_MONTH})\s*月\s*(${LUNAR_DAY})`);
export const LUNAR_YEAR_RE = /[12]\d{3}(?=\s*年)|前年|去年|今年|明年|后年/;
const LUNAR_MONTH_MENTION = String.raw`(?<!\d)(?:${LUNAR_PREFIX}(?:闰\s*)?${LUNAR_MONTH}|(?:${LUNAR_YEAR}\s*)?(?:闰\s*${LUNAR_MONTH}|(?<![转修校纠更矫改扶公真])正|(?<!立)冬|腊))\s*月`;
/** 完整农历日优先，防止同一句中的农历单月被公历正则截走。 */
export const LUNAR_PERIOD_RE = new RegExp(String.raw`${LUNAR_DATE}|${LUNAR_MONTH_MENTION}(?:\s*${LUNAR_DAY}\s*[日号]?)?`, 'g');
export const LUNAR_MONTH_PARTS_RE = new RegExp(String.raw`(闰)?\s*(${LUNAR_MONTH})\s*月`);
const LUNAR_RANGE_END = String.raw`(?:\s*(?:${LUNAR_PREFIX}|${LUNAR_YEAR}\s*)?(?:闰\s*)?${LUNAR_MONTH}\s*月(?:\s*${LUNAR_DAY}\s*[日号]?)?|${LUNAR_DAY}\s*[日号]?)`;
export const LUNAR_RANGE_RE = new RegExp(String.raw`(${LUNAR_PERIOD_RE.source})\s*(?:至|到|[-–—~～])\s*(${LUNAR_RANGE_END})`, 'g');
const LUNAR_LIST_ITEM = String.raw`(?:[、和与及或]|对比|比较)\s*(?:${LUNAR_CALENDAR_SRC}\s*)?(?:闰\s*)?${LUNAR_MONTH}\s*月(?:\s*${LUNAR_DAY}\s*[日号]?)?`;
const LUNAR_LIST_RE = new RegExp(String.raw`(${LUNAR_PERIOD_RE.source})((?:\s*${LUNAR_LIST_ITEM})+)`, 'g');
const LUNAR_LIST_MONTH_RE = new RegExp(String.raw`(?:${LUNAR_CALENDAR_SRC}\s*)?((?:闰\s*)?${LUNAR_MONTH}\s*月)`, 'g');

/** 只在紧邻并列月份中承接同一历法和显式年份，遇到“公历”、另一个年份或新分句即止。 */
export function expandLunarMonthLists(text: string): string {
  return text.replace(LUNAR_LIST_RE, (_, first: string, rest: string) => {
    const year = LUNAR_YEAR_RE.exec(first)?.[0] ?? /^\D*(\d{4})\s*[-/.]/u.exec(first)?.[1];
    const prefix = year ? year + (/^\d/u.test(year) ? '年' : '') : '';
    return first + rest.replace(LUNAR_LIST_MONTH_RE, `${prefix}农历$1`);
  });
}
const GREGORIAN_DATE = String.raw`(?<!\d)([12]\d{3})\s*(?:年|[-/.])\s*(\d{1,2})\s*(?:月|[-/.])\s*(\d{1,2})(?!\d)\s*[日号]?`;

const BIRTH_PREFIX = String.raw`(?:出生年(?:份)?|${BIRTH_DATE_PREFIX_TOKENS_SRC})\s*[:：]?\s*`;
const BIRTH_MARKER = String.raw`(?:出生|生人|生的|[生男女](?=[，。！？；,;!?\s]|$))`;
const BIRTH_PAUSE = String.raw`\s*[,，、]?\s*`;
const BIRTH_CLOCK_NUMBER = String.raw`(?:\d{1,2}|[零一二两三四五六七八九十百]{1,3})`;
const BIRTH_CLOCK = String.raw`(?:${FULL_DAY_PERIOD_SRC}\s*)?(?:\d{1,2}\s*[:：]\s*\d{2}(?:[:：]\d{2})?|${BIRTH_CLOCK_NUMBER}\s*[点时](?:\s*(?:半|${BIRTH_CLOCK_NUMBER}\s*分?))?|[${EARTHLY_BRANCHES.join('')}]\s*时)`;
const BIRTH_SUFFIX = String.raw`${BIRTH_PAUSE}(?:(?:${BIRTH_CLOCK}|${BIRTH_CLOCK_NUMBER}\s*分)${BIRTH_PAUSE})?${BIRTH_MARKER}`;
const LUNAR_BIRTH_MONTH_RE = new RegExp(String.raw`(?:${BIRTH_PREFIX}(?:${LUNAR_PERIOD_RE.source})|(?:${LUNAR_PERIOD_RE.source})${BIRTH_SUFFIX})`, 'g');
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
  const lastDay = daysInGregorianMonth(year, month);
  return Array.from({ length: lastDay }, (_, i) => ({ year, month, day: i + 1 }));
}

const LIKELY_BIRTH_FOLLOW_RE = /^\s*(?:(?:阳历|公历|农历|阴历)\s*(?:\d{1,2}\s*月\s*\d{1,2}[日号]?)?\s*)?(?:出生|生人|生的|生于|属[鼠牛虎兔龙蛇马羊猴鸡狗猪]|[早中上下午夜晚凌]|半夜|\d{1,2}[点时:]|[子丑寅卯辰巳午未申酉戌亥]时|[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])/;
const TWO_DIGIT_BIRTH_RE = /(?<!\d)(?:(?:我|他|她|男|女|老公|老婆|男友|女友|对象|闺女|儿子|女儿|妈妈|爸爸|助理|上司|朋友|孩子)\s*)?(?:[5-9]\d|0\d|1[0-4])年\s*(?:(?:农历|阴历|公历|阳历)\s*)?(?:(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})月(?:\s*(?:\d{1,2}|初[一二三四五六七八九十]|[二三]?十[一二三四五六七八九]?|廿[一二三四五六七八九]?)[日号]?)?|冬天|夏天|春天|秋天)(?:\s*(?:早上|上午|中午|下午|晚上|凌晨|半夜|傍晚|[早晚]|大概)?\s*(?:\d{1,2}[点时:]\d{0,2}|[零一二两三四五六七八九十]{1,2}[点时](?:半|\d{1,2}分)?|[子丑寅卯辰巳午未申酉戌亥]时初?)?)?(?:\s*(?:出生|生人|生的|生(?=[，。！？；,;!?\s]|$)|男|女))?/g;

export function stripBirthYearMentions(text: string, refYear: number): string {
  // 历法词出现在年、月之间时先归位，避免旧年份与月日拆成两段，丢失查询年或出生年。
  text = text.replace(/(公历|阳历)\s*((?:\d{4}年|前年|去年|今年|明年|后年)?)\s*(十[一二]?|[一二三四五六七八九])月/gu,
    (_, calendar: string, year: string, month: string) => calendar + year + parseCalendarNumber(month) + '月')
    .replace(/([12]\d{3}\s*年|前年|去年|今年|明年|后年)\s*(公历|阳历)\s*(?=\d{1,2}\s*月)/gu, '$2$1');
  text = text.replace(LUNAR_BIRTH_MONTH_RE, ' ');
  const mentions = Array.from(text.matchAll(DATE_MENTION_RE));
  const evidence = mentions.map((hit, index) => {
    const [match, birthPrefix, lunarDate, calendarPrefix, year, fullDate, birthSuffix] = hit;
    const previous = mentions[index - 1];
    const before = text.slice(previous ? previous.index + previous[0].length : 0, hit.index);
    const after = text.slice(hit.index + match.length);
    const mentionedYear = lunarDate ? /[12]\d{3}/.exec(lunarDate)?.[0] : year;
    const birth = Boolean(birthPrefix || birthSuffix);
    const likelyBirthDate = Number(mentionedYear) < refYear - 12 &&
      Boolean(lunarDate || calendarPrefix || fullDate || LIKELY_BIRTH_FOLLOW_RE.test(after));
    // “旧日期，旧日期运势”沿用双人资料判法；“日期的运势”、带历法或比较词的问期不受年份远近限制。
    const barePair = previous && previous[5] && !previous[1] && !previous[3] && !previous[6] &&
      Number(previous[4]) < refYear - 12 && likelyBirthDate && !calendarPrefix && !lunarDate &&
      /^\s*[,，]\s*$/.test(before) && /^\s*运势/.test(after);
    const monthQuery = /月\s*$/u.test(match) && (
      FULL_MONTH_DAILY_RE.test(match + after.split(/[，。！？,!?；;]/u, 1)[0]) ||
      /^\s*(?:与|和|跟|及|对比|比较)\s*(?:当下|目前|现在|当前|如今|今年|本年|明年|后年|去年|前年)/u.test(after)
    );
    const query = !birth && (DATE_QUERY_PREFIX_RE.test(before) || monthQuery || (!barePair && DATE_QUERY_SUFFIX.test(after)));
    return { birth, likelyBirthDate, query, joined: DATE_QUERY_JOIN_RE.test(before) };
  });
  linkDateQueries(evidence);
  let index = 0;
  const firstPass = text.replace(DATE_MENTION_RE, (match) => {
    const item = evidence[index++]!;
    return item.birth || (item.likelyBirthDate && !item.query) ? ' ' : match;
  });
  return firstPass.replace(TWO_DIGIT_BIRTH_RE, (match, offset: number) =>
    DATE_QUERY_PREFIX_RE.test(firstPass.slice(0, offset)) ? match : ' ',
  );
}

export function resolveYear(term: string | undefined, reference: number, fallbackOffset = 0): number {
  if (!term) return reference + fallbackOffset;
  return Object.hasOwn(RELATIVE_YEAR, term) ? reference + RELATIVE_YEAR[term] : Number(term);
}

export function resolveLunarTarget(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetDate | undefined {
  const chineseDate = LUNAR_MONTH_DAY_RE.exec(text);
  const numericParts = chineseDate ? undefined : text.match(/\d+/g);
  if (!chineseDate && (!numericParts || numericParts.length < 3)) return;
  const [yearTerm, monthText, dayText] = chineseDate
    ? [LUNAR_YEAR_RE.exec(text)?.[0], chineseDate[2], chineseDate[3]]
    : numericParts!;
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
const MONTH_PATTERN = /(?:([12]\d{3})\s*年|(前年|去年|今年|明年|后年)\s*的?)?\s*(\d{1,2})\s*月(?!\s*\d{1,2}\s*[日号])/g;
export const CALENDAR_MENTION = new RegExp(String.raw`${LUNAR_PERIOD_RE.source}|${GREGORIAN_DATE}|${MONTH_DAY_PATTERN.source}|${MONTH_PATTERN.source}|(?<!\d)(\d{1,2})\s*[日号]`, 'g');
const LIST_LINK = /^\s*(?:[、，,]|和|与|及|以及|对比|比较)\s*$/u;
/** 公历月和日用同一列举顺序承接明示年。跨年范围另行处理，不跨句或历法继承。 */
function* calendarMentions(text: string): Generator<
  { lunar: string } | { label: string | undefined; month: number; day: number | undefined }
> {
  let stop = -1, anchor: string | undefined, lastDayMonth: number | undefined;
  for (const match of text.matchAll(CALENDAR_MENTION)) {
    const [, year, month, day, relative, bareMonth, bareDay, monthYear, monthRelative, monthOnly, linkedDay] = match;
    if (linkedDay) {
      if (lastDayMonth && stop >= 0 && LIST_LINK.test(text.slice(stop, match.index))) {
        stop = match.index + match[0].length;
        yield { label: anchor, month: lastDayMonth, day: Number(linkedDay) };
      }
      continue;
    }
    if (!month && !bareMonth && !monthOnly) {
      anchor = undefined;
      stop = -1;
      if (!match[0].trim().endsWith('月')) yield { lunar: match[0] } as const;
      continue;
    }
    const label = year || relative || monthYear || monthRelative;
    const index = match.index!;
    if (label || stop < 0 || !LIST_LINK.test(text.slice(stop, index))) anchor = label;
    stop = index + match[0].length;
    lastDayMonth = monthOnly ? undefined : Number(month || bareMonth);
    yield { label: anchor, month: Number(month || bareMonth || monthOnly), day: monthOnly ? undefined : Number(day || bareDay) } as const;
  }
}

export function extractExplicitDates(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetDate[] {
  const found = new Map<number, TargetDate>();
  const pushDate = (year: number, month: number, day: number) => {
    if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) return;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      found.set(year * 10000 + month * 100 + day, { year, month, day });
    }
  };

  for (const mention of calendarMentions(text)) {
    if ('lunar' in mention) {
      const date = resolveLunarTarget(mention.lunar, ref, { minYear, maxYear });
      if (date) pushDate(date.year, date.month, date.day);
      continue;
    }
    const { month: m, day: d, label } = mention;
    if (d === undefined) continue;
    const passed = m < ref.month || (m === ref.month && d < ref.day - 7);
    pushDate(resolveYear(label, ref.year, Number(passed)), m, d);
  }
  return [...found.values()];
}

const RANGE_YEAR = String.raw`(?:([12]\d{3})\s*年\s*|(${Object.keys(RELATIVE_YEAR).join('|')})\s*的?\s*)?`;
const RANGE_MONTH = String.raw`(\d{1,2})\s*月\s*`;
const RANGE_DAY = String.raw`(\d{1,2})\s*[日号]`;
const RANGE_START = String.raw`(?:${NUMERIC_DATE_SRC}|${RANGE_YEAR}${RANGE_MONTH}${RANGE_DAY})`;
const RANGE_END = String.raw`(?:${NUMERIC_DATE_SRC}|${RANGE_YEAR}(?:${RANGE_MONTH})?${RANGE_DAY})`;
const DATE_RANGE_RE = new RegExp(String.raw`(?<!\d)(?<from>${RANGE_START})\s*(?:到|至|[-–—~～])\s*(?<to>${RANGE_END})`, 'g');
const RANGE_ENDPOINT_RE = new RegExp(String.raw`^${RANGE_YEAR}(?:${RANGE_MONTH})?${RANGE_DAY}$`);

const XUN_PATTERN = /(?:(?<year>[12]\d{3})\s*年\s*|(?<rel>前年|去年|今年|明年|后年)\s*的?\s*)?(?<month>\d{1,2})\s*月\s*(?<part>[上中下])旬/gu;
const MONTH_RANGE_RE = new RegExp(String.raw`(?<!\d)${RANGE_YEAR}${RANGE_MONTH}\s*(?:到|至|[-–—~～])\s*${RANGE_YEAR}${RANGE_MONTH}(?!\s*(?:\d{1,2}\s*[日号]|[上中下]旬))`, 'g');

function rangeEndpoint(text: string) {
  const chinese = RANGE_ENDPOINT_RE.exec(text);
  if (chinese) {
    const [, year, relative, month, day] = chinese;
    return { year: year ?? relative, month: month === undefined ? undefined : Number(month), day: Number(day) };
  }
  const [year, month, day] = text.split(/\s*[-/.]\s*/);
  return { year, month: Number(month), day: Number(day) };
}

/** 仅解析已排除农历词组的公历文本。保留每段起止，避免长区间默退为两天。 */
export function extractCivilRanges(text: string, ref: TargetDate, bounds: YearRange) {
  const spans: Array<{ start: TargetDate; end: TargetDate; days: number; monthRange: boolean }> = [];
  const invalid: string[] = [];
  const checkedTimestamp = (year: number, month: number, day: number) => {
    if (year < bounds.minYear || year > bounds.maxYear || month < 1 || month > 12 || day < 1) return NaN;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() : NaN;
  };
  const append = (raw: string, start: TargetDate, end: TargetDate, monthRange = false) => {
    const first = checkedTimestamp(start.year, start.month, start.day);
    const last = checkedTimestamp(end.year, end.month, end.day);
    const days = (last - first) / 86_400_000 + 1;
    if (days >= 1) spans.push({ start, end, days, monthRange });
    else invalid.push(raw);
  };
  for (const { groups, 0: raw } of text.matchAll(DATE_RANGE_RE)) {
    const from = rangeEndpoint(groups!.from);
    const to = rangeEndpoint(groups!.to);
    if (from.month === undefined) continue;
    const endMonth = to.month ?? from.month;
    const rollsYear = endMonth < from.month;
    // 无年输入按区间末端判定是否已过，不能把进行中的长窗推迟一年。
    const passed = endMonth < ref.month || (endMonth === ref.month && to.day < ref.day - 7);
    const startYear = from.year ? resolveYear(from.year, ref.year)
      : resolveYear(to.year, ref.year, Number(passed)) - Number(rollsYear);
    const endYear = to.year ? resolveYear(to.year, ref.year) : startYear + Number(rollsYear);
    append(raw, { year: startYear, month: from.month, day: from.day }, { year: endYear, month: endMonth, day: to.day });
  }
  const civilText = text.replace(DATE_RANGE_RE, ' ');
  for (const xunMatch of civilText.matchAll(XUN_PATTERN)) {
    if (!xunMatch.groups) continue;
    const month = Number(xunMatch.groups.month);
    const part = xunMatch.groups.part as '上' | '中' | '下';
    if (month >= 1 && month <= 12) {
      const explicitYear = xunMatch.groups.year ?? xunMatch.groups.rel;
      const startDay = part === '上' ? 1 : part === '中' ? 11 : 21;
      const partEnded = part === '上' ? ref.day > 10 : part === '中' && ref.day > 20;
      const baseYear = resolveYear(explicitYear, ref.year, Number(!explicitYear && (month < ref.month || (month === ref.month && partEnded))));
      const monthLastDay = new Date(Date.UTC(baseYear, month, 0)).getUTCDate();
      const endDay = part === '上' ? 10 : part === '中' ? 20 : monthLastDay;
      append(xunMatch[0], { year: baseYear, month, day: startDay }, { year: baseYear, month, day: endDay });
    } else invalid.push(xunMatch[0]);
  }
  const rest = civilText.replace(XUN_PATTERN, ' ');
  for (const [raw, year, relative, month, lastYear, lastRelative, lastMonth] of rest.matchAll(MONTH_RANGE_RE)) {
    const start = Number(month), end = Number(lastMonth);
    const rolls = Number(end < start);
    const fromYear = year || relative ? resolveYear(year || relative, ref.year)
      : resolveYear(lastYear || lastRelative, ref.year, Number(end < ref.month)) - rolls;
    const toYear = lastYear || lastRelative ? resolveYear(lastYear || lastRelative, ref.year) : fromYear + rolls;
    append(raw, { year: fromYear, month: start, day: 1 },
      { year: toYear, month: end, day: end >= 1 && end <= 12 ? daysInGregorianMonth(toYear, end) : 0 }, true);
  }
  return { spans, invalid, remaining: rest.replace(MONTH_RANGE_RE, ' ') };
}

export function extractExplicitMonths(text: string, ref: TargetDate, { minYear, maxYear }: YearRange, impliedYear?: (month: number) => number): TargetMonth[] {
  const found = new Map<number, TargetMonth>();
  for (const mention of calendarMentions(text)) {
    if ('lunar' in mention || mention.day !== undefined) continue;
    const { month, label } = mention;
    const year = !label && impliedYear
      ? impliedYear(month) : resolveYear(label, ref.year, Number(month < ref.month));
    if (year >= minYear && year <= maxYear && month >= 1 && month <= 12) {
      found.set(year * 100 + month, { year, month });
    }
  }
  return [...found.values()];
}

const SEASON_PATTERN = /(?:(?<!\d)(?<year>[12]\d{3})\s*年?\s*|(?<relative>前年|去年|今年|明年|后年)\s*)?(?<period>上半年|下半年|Q(?<q>[1-4])(?!\d)|第?(?<quarter>[一二三四1-4])季度|开春|初(?![一二三四五六七八九十\d])|(?<!立)[春夏秋冬](?:天|季|(?!节|分|至|运(?!势)))|金九银十)/gi;
const SEASON_START: Record<string, number> = { 初: 1, 春: 2, 夏: 5, 秋: 8, 冬: 11 };
const SEASON_WINDOWS: Record<string, [start: number, count: number]> = {
  上半年: [1, 6], 下半年: [7, 6], 金九银十: [9, 2],
};

/** 春节归正月初一所在年。这里只选公历采样月，各术数仍按自己的钟表、换日和换年规则裁取。 */
export function springFestivalWindow(text: string, ref: TargetDate, monthWindow: MonthWindow, bounds: YearRange) {
  const match = /(?:(?<!\d)(?<year>[12]\d{3})\s*年?\s*|(?<relative>前年|去年|今年|明年|后年)\s*)?(?:的\s*)?(?:\d{1,2}\s*月\s*)?(?:(?:春节|过年)(?<side>前后|前|后)|(?<end>农历年底前?))/u.exec(text);
  if (!match?.groups) return;
  const { year: named, relative, side: part, end } = match.groups;
  const side = part === '前后' ? 'around' as const : part === '后' ? 'after' as const : 'before' as const;
  const term = named ?? relative;
  let year = resolveYear(term, ref.year) + Number(Boolean(end));
  if (!term && side === 'before') {
    if (ref.year >= 1900 && ref.year <= 2199) year = lunarYearForCivilDate(ref.year, ref.month, ref.day) + 1;
    else if (ref.month > 2) year = ref.year + 1;
    else return;
  } else if (!term) {
    // 未指年且问节后或前后，取最近一次春节，避免十二月仍回看年初。
    if (ref.year < 1900 || ref.year >= 2199) return;
    const midnight = (d: TargetDate) => createUtcTimestamp(d.year, d.month - 1, d.day);
    const current = midnight(lunarBirthToCivilDate(ref.year, 1, 1));
    const next = midnight(lunarBirthToCivilDate(ref.year + 1, 1, 1));
    if (midnight(ref) >= (current + next) / 2) year++;
  }
  // 轻量历表范围外保留一、二月，由具备该年历表的引擎计算精确切点。
  const date = year >= 1900 && year <= 2199 ? lunarBirthToCivilDate(year, 1, 1) : undefined;
  const month = date?.month;
  const startMonth = year - 1 === ref.year && ref.month >= 9 ? ref.month : 10;
  const samples = side === 'before'
    ? monthWindow(13 - startMonth + (month ?? 2), 0, { year: year - 1, month: startMonth })
    : monthWindow(3, side === 'around' ? -1 : 0, { year, month: month ?? 1 });
  const explicitMonths = extractExplicitMonths(text, ref, bounds,
    m => year - Number(side === 'before' && m > (month ?? 2)));
  const months = explicitMonths.length ? explicitMonths : samples;
  return { springFestival: { year, side, ...(explicitMonths.length ? { explicitMonths: true } : {}) }, months, date };
}

export function extractSeasonalMonths(text: string, ref: TargetDate, monthWindow: MonthWindow): TargetMonth[] {
  const collected = new Map<number, TargetMonth>();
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
    for (let index = 0; index < count; index++) {
      const month = start + index;
      const entry = month > 12 ? { year: targetYear + 1, month: month - 12 } : { year: targetYear, month };
      collected.set(entry.year * 100 + entry.month, entry);
    }
  }
  if (collected.size) {
    return [...collected.entries()].sort((a, b) => a[0] - b[0]).map(([, entry]) => entry);
  }
  const yearEndMatch = text.match(/(?:(?<!\d)(?<year>[12]\d{3})\s*年?\s*|(?<relative>前|去|今|明|后)年?\s*)?年底(?<before>前)?/);
  if (yearEndMatch) {
    const { year, relative, before } = yearEndMatch.groups ?? {};
    const targetYear = resolveYear(relative ? relative + '年' : year, ref.year);
    const startMonth = targetYear === ref.year ? (before || ref.month === 9 ? ref.month : Math.max(ref.month, 10)) : before ? 1 : 10;
    const afterEnd = text.slice((yearEndMatch.index ?? 0) + yearEndMatch[0].length);
    const rangeEndMatch = afterEnd.match(/^\s*(?:至|到|—|-|~)\s*(?:(?<endYear>[12]\d{3})\s*年?|(?<endRel>明年|后年))/);
    const through = rangeEndMatch ? resolveYear(rangeEndMatch.groups?.endYear ?? rangeEndMatch.groups?.endRel, ref.year) : targetYear;
    const monthCount = (through - targetYear) * 12 + 13 - startMonth;
    if (monthCount <= 0) return [];
    return monthWindow(Math.min(monthCount, 2412), 0, { year: targetYear, month: startMonth });
  }
  return [];
}

export function weekWindow(query: string, ref: TargetDate, dayWindow: DayWindow) {
  const weekday = WEEKDAY_RE.exec(query);
  const term = weekday ? undefined : FULL_WEEK_DAILY_RE.exec(query)?.[0];
  if (!weekday && !term) return;
  const day = (new Date(createUtcTimestamp(ref.year, ref.month - 1, ref.day)).getUTCDay() + 6) % 7;
  if (!weekday) {
    const offset = /^下/.test(term!) ? 7 - day : /^上/.test(term!) ? -7 - day : /^[这本]/.test(term!) ? -day : 0;
    return { dates: dayWindow(7, offset), focus: 'full-week-days', reason: '整周流日窗（7天）' } as const;
  }
  const prefix = weekday[0];
  const char = weekday[1];
  const weekShift = prefix.startsWith('下') ? 7 : prefix.startsWith('上') ? -7 : 0;
  const delta = (char === '末' ? 5 : CHINESE_WEEKDAYS.indexOf(char === '天' ? '日' : char)) - day;
  if (char === '末') {
    return { dates: dayWindow(2, delta + weekShift), focus: 'day-term', reason: '指定星期流日窗（2天）' } as const;
  }
  const offset = delta + (weekShift || (delta < 0 && !/^[这本]/.test(prefix) ? 7 : 0));
  const dates = dayWindow(3, offset - 1);
  return { dates, anchorDate: dates[1], focus: 'day-term', reason: '指定星期流日窗（3天）' } as const;
}

const AGE = String.raw`(?:\d+|[一二两三四五六七八九]百(?:零?[一二两三四五六七八九十]{1,3})?|[一二两三四五六七八九十]{1,3})`;
const AGE_AFTER_SYSTEM = new RegExp(String.raw`([周实虚]岁)\s*(${AGE})(?![\d一二两三四五六七八九十年月日号岁])`, 'gu');
const AGE_EXPR = new RegExp(String.raw`(?<![\d一二两三四五六七八九十百])(?:(${AGE})\s*(?:[周实虚]?岁)?\s*(?:[-—~～]|到|至)\s*)?(${AGE})\s*[周实虚]?岁`, 'gu');
const SELF_REPORTED_AGE = /(?:我|本人|目前|现在|今年|现年|刚满|年龄|年纪|岁数|男|女)(?:是|为|已满|已经|已|才)?\s*[:：]?\s*(?:虚岁|周岁|实岁)?\s*$/u;
export function requestedAges(text: string, maximumAge = 100) {
  const ages = new Set<number>();
  const entryMap = new Map<string, { age: number; system?: 'fullYears' | 'nominalAge' }>();
  const query = text.replace(AGE_AFTER_SYSTEM, '$1$2岁');
  let invalid = false, full = false, nominal = false;
  const numberOf = (value: string) => {
    const text = value.replaceAll('两', '二');
    if (!text.includes('百')) return parseCalendarNumber(text);
    const [hundreds, rest] = text.split('百');
    return parseCalendarNumber(hundreds) * 100 + (rest ? parseCalendarNumber(rest.replace(/^零/, '')) : 0);
  };
  for (const match of query.matchAll(AGE_EXPR)) {
    const prefix = query.slice(0, match.index);
    const after = query.slice(match.index + match[0].length);
    if (!match[1] && !prefix.trim() && /^\s*(?:了|[，,、；;。])\s*(?:我|现在|想|请|问|男|女|本人|目前)/u.test(after)) continue;
    if (!match[1] && SELF_REPORTED_AGE.test(prefix) && !/^\s*(?:那年|的?(?:运势|财运|事业|婚姻|工作)|时|的时候|左右|前后|前|后|适合|会|能否|怎么样|好不好|明年|后年|去年|前年|以及|和|与|或|至|到|(?:\d+|[一二两三四五六七八九十]{1,3})\s*[周实虚]?岁)/u.test(after)) continue;
    const raw = match[0];
    const startPart = match[1] ? raw.slice(0, raw.search(/(?:[-—~～]|到|至)/u)) : '';
    const endPart = match[1] ? raw.slice(raw.search(/(?:[-—~～]|到|至)/u) + 1) : raw;
    const startQual = (/[周实虚]岁\s*$/u.exec(prefix)?.[0] ?? '') + startPart;
    const endQual = endPart + (/^\s*[（(]?(?:按)?[周实虚]岁/u.exec(after)?.[0] ?? '');
    const detectSys = (q: string): 'fullYears' | 'nominalAge' | undefined => {
      const hasFull = /周岁|实岁/u.test(q);
      const hasNominal = /虚岁/u.test(q);
      return hasNominal && !hasFull ? 'nominalAge' : hasFull && !hasNominal ? 'fullYears' : undefined;
    };
    const firstSys = match[1] ? detectSys(startQual) : undefined;
    const lastSys = detectSys(endQual);
    full ||= /周岁|实岁/u.test(startQual + endQual);
    nominal ||= /虚岁/u.test(startQual + endQual);
    const first = numberOf(match[1] ?? match[2]), last = numberOf(match[2]);
    if (!(first >= 1 && first <= last && last <= maximumAge)) { invalid = true; continue; }
    const pushAge = (age: number, sys?: 'fullYears' | 'nominalAge') => {
      ages.add(age);
      const key = `${age}:${sys ?? ''}`;
      if (!entryMap.has(key)) entryMap.set(key, { age, ...(sys && { system: sys }) });
    };
    if (match[1] && firstSys && lastSys && firstSys !== lastSys) {
      // 「28周岁至29虚岁」两端显式口径不同时，按两个独立年龄保留，不合并成 undefined。
      pushAge(first, firstSys);
      pushAge(last, lastSys);
      continue;
    }
    const itemSystem = lastSys ?? firstSys;
    for (let age = first; age <= last; age++) pushAge(age, itemSystem);
  }
  return { ages: [...ages], entries: [...entryMap.values()], mixed: full && nominal, invalid,
    system: nominal ? 'nominalAge' as const : full ? 'fullYears' as const : undefined };
}
const YEAR_RANGE = /([12]\d{3})\s*年?\s*(?:-|~|～|到|至)\s*([12]\d{3})\s*年?/g;
const YEAR_SINGLE = /(?<!\d)([12]\d{3})(?!\d)/g;

export function mentionedYears(text: string, bounds: YearRange): number[] {
  const found = new Set<number>();
  for (const [, first, last] of text.matchAll(YEAR_RANGE)) {
    const start = Number(first);
    const end = Number(last);
    if (start >= bounds.minYear && end <= bounds.maxYear) {
      for (let value = start; value <= end; value++) found.add(value);
    }
  }
  for (const match of text.matchAll(YEAR_SINGLE)) {
    const number = Number(match[1]);
    if (number < bounds.minYear || number > bounds.maxYear) continue;
    found.add(number);
  }
  return [...found];
}
