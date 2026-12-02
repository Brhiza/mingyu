/**
 * 轻量级智能岁运时间窗推断（同步正则与历法规则）
 *
 * 全面覆盖野生自然语言时间表达，自动决定附带的流日 / 流月 / 流年 / 大运粒度：
 * - 整月流日（如“12月整月流日”“下个月每天”）→ 自动展开整月 28–31 天
 * - 整周流日（如“下周每天”“本周每日”“接下来7天”）→ 自动展开 7 天
 * - 精确日期/星期（如“12月8日”“2026-12-08”“下周三”“本周末”“明天/后天/昨天”）→ 精确锚定公历日期
 * - 季节/季度/节庆/月份（如“最近几个月”“年底前”“过年前”“明年上半年”“Q2”“明年3月”“金九银十”）→ 精准映射目标流月
 * - 年龄换算（如“35岁那年”“30到35岁”，传入 birthYear 时）→ 自动换算对应公历年份
 * - 简写/汉字年份（如“二零二六年”“26年”“2028-2030年”）→ 自动提取并扩窗
 */
import { getCivilDateTimeAtFixedOffset } from '../systems/shared/fixed-offset-time';
import { lunarToCivilDate } from '../systems/birth-time';
import { getLunarDayForSolarDate } from '../systems/lunar-calendar';

export type FortuneScopeFocus =
  | 'natal'
  | 'full-month-days'
  | 'full-week-days'
  | 'explicit-dates'
  | 'day-term'
  | 'month-term'
  | 'explicit-years'
  | 'short-term'
  | 'medium-term'
  | 'lifetime'
  | 'default';

export type FortuneGranularity = 'natal' | 'day' | 'month' | 'year' | 'lifetime';

import {
  getDefaultFortuneTimingModeProvider,
  getTransientFortuneTimingMode,
  setDefaultFortuneTimingModeProvider,
  setTransientFortuneTimingMode,
  type FortuneTimingMode,
  type FortuneTimingModeProvider,
} from './fortune-timing-provider';

export {
  setDefaultFortuneTimingModeProvider,
  setTransientFortuneTimingMode,
  type FortuneTimingMode,
  type FortuneTimingModeProvider,
};

export interface TargetMonth {
  year: number;
  month: number; // 1..12
}

export interface TargetDate {
  year: number;
  month: number; // 1..12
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
  /** 明确请求的单日，流日窗口可包含相邻日期。 */
  anchorDate?: TargetDate;
  reason: string;
}

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
type YearRange = { minYear: number; maxYear: number };
const MAX_RETURNED_YEARS = 6;

const FULL_MONTH_DAILY_RE =
  /(?:整月|全月|整个月).{0,4}(?:流日|每天|每日|运势)|(?:这个月|本月|下个月|下月|\d{1,2}月).{0,3}(?:每天|每日|所有流日|全部流日)/;

const FULL_WEEK_DAILY_RE =
  /(?:(?:这周|本周|下周)(?![一二三四五六日天])|未来一周|这一周|下一周|接下来[7七]天|未来[7七]天).{0,4}(?:每天|每日|所有流日|全部流日|流日|安排|运势)?|(?:一周|7天|七天)(?:所有|全部)?流日/;

const WEEKDAY_RE = /(?:(这周|本周|下周|下个星期|这个星期|星期)(一|二|三|四|五|六|日|天|末)|(周)(一|二|三|四|五|六|日|末)(?!年|岁|期|边|围|到|转|折))/;

const DAY_TERM_RE =
  /(大前天|前天|昨天|昨日|今天|今日|明天|明日|后天|大后天|这几天|近几天|最近几天|未来几天|过几天|十天半个月|半个月|哪一天|哪天|挑个日子|选个日子|哪日|几号|具体日期)/;

const EXPLICIT_DAILY_ASK_RE =
  /(这几天|近几天|最近几天|未来几天|过几天|十天半个月|半个月|哪一天|哪天|挑个日子|选个日子|哪日|几号|具体日期)/;

const MONTH_TERM_RE =
  /(最近几个月|近几个月|未来几个月|这几个月|接下来几个月|未来[二两三四五六2-6]个月|近[二两三四五六2-6]个月|这[二两三四五六2-6]个月|下个月|下月|这个月|本月|当月|年底前|今年底|过年前|春节前|明年初|明年开春|开春|上半年|下半年|明年上半年|明年下半年|Q[1-4]|第[一二三四1-4]季度|金九银十|流月|哪个月|几月|今年[春夏秋冬]天|明年[春夏秋冬]天)/i;

const LIFETIME_RE =
  /(这辈子|一辈子|一生|终身|终生|什么时候发财|何时发财|什么时候结婚|何时结婚|什么时候转运|何时转运|哪步大运|哪一步大运|大运最好|人生转折|人生高峰|晚年运|中年运|大运走势|十年大运|整体命运|一生运势)/;

const MEDIUM_TERM_RE =
  /(未来[几二两三四五六七八九十2-9]|未来10年|未来[二两三四五2-5]年|近[几二两三四五2-5]年|这[几二两三四五2-5]年|今后[几三四五3-5]年|往后[几三四五3-5]年|接下来[几三四五3-5]年|两三年|三五年|3[-~到至]5年|五年内|三年内|中长期)/;

const SHORT_TERM_RE =
  /(今年|明年|后年|一两年|近期|最近|眼下|当下|这半年|半年内|很快|马上)/;

export type LegacyFortuneScope = 'pre-v22-calendar' | 'pre-v23-calendar';
let legacyFortuneScope: LegacyFortuneScope | undefined;

/** Synchronous caption rendering for archived Minglu digests. */
export function withLegacyFortuneScope<T>(scope: LegacyFortuneScope | undefined, render: () => T): T {
  if (!scope) return render();
  const previous = legacyFortuneScope;
  legacyFortuneScope = scope;
  try {
    return render();
  } finally {
    legacyFortuneScope = previous;
  }
}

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
const GREGORIAN_DATE_RE = new RegExp(GREGORIAN_DATE, 'g');
const EXPLICIT_DATE_RE = new RegExp(String.raw`${LUNAR_DATE}|${GREGORIAN_DATE}`, 'g');

const BIRTH_PREFIX = String.raw`(?:出生(?:年月日|日期|时间|年月|于|在)?|生[于日])\s*[:：]?\s*`;
const BIRTH_MARKER = String.raw`(?:出生|生人|生的|[生男女](?=[，。！？；,;!?\s]|$))`;
const BIRTH_PAUSE = String.raw`\s*[,，、]?\s*`;
const BIRTH_CLOCK_NUMBER = String.raw`(?:\d{1,2}|[零一二两三四五六七八九十百]{1,3})`;
function birthClock(number: string) {
  return String.raw`(?:(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里|深夜)\s*)?(?:\d{1,2}\s*[:：]\s*\d{2}(?:[:：]\d{2})?|${number}\s*[点时](?:\s*(?:半|${number}\s*分?))?|[子丑寅卯辰巳午未申酉戌亥]\s*时)`;
}
const BIRTH_SUFFIX = String.raw`${BIRTH_PAUSE}(?:(?:${birthClock(BIRTH_CLOCK_NUMBER)}|${BIRTH_CLOCK_NUMBER}\s*分)${BIRTH_PAUSE})?${BIRTH_MARKER}`;
const DATE_QUERY_PREFIX_RE = /(?:回顾|复盘|回看|回溯|重温|查看|查询|看|查|问|比较|对比)(?:一下)?[\s，,、：:]*$/;
const DATE_QUERY_JOIN_RE = /^(?:[\s]*[，,、]+|[\s，,、]*(?:和|与|跟|及|以及|对比|比较|至|到|vs\.?))[\s，,、]*$/i;
const ISO_TIME = String.raw`T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?`;
const YEAR_DATE_MENTION = String.raw`([12]\d{3})(?!\d)(?:(\s*(?:年|[-/.])\s*\d{1,2}\s*(?:月|[-/.])\s*\d{1,2}(?!\d)(?:${ISO_TIME})?\s*[日号]?)|\s*年?(?:\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?)?)`;
const YEARLESS_DATE = String.raw`\d{1,2}\s*月\s*\d{1,2}\s*[日号]`;

const DATE_MENTION_RE = new RegExp(
  String.raw`(?<!\d)(${BIRTH_PREFIX})?(?:(${LUNAR_DATE})(?:${ISO_TIME})?|${CALENDAR_PREFIX}(?:${YEAR_DATE_MENTION}|${YEARLESS_DATE}))(${BIRTH_SUFFIX})?`,
  'gi',
);
const PRE_V23_DATE_MENTION_RE = new RegExp(
  String.raw`(?<!\d)(${BIRTH_PREFIX})?${CALENDAR_PREFIX}${YEAR_DATE_MENTION}(\s*(?:${birthClock(String.raw`\d{1,2}`)}\s*)?${BIRTH_MARKER})?`,
  'gi',
);

const CN_DIGIT_MAP: Record<string, string> = {
  零: '0', 〇: '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9',
};

function normalizeChineseYears(text: string): string {
  // 二零二六年 / 二〇二七年 -> 2026年 / 2027年
  let out = text.replace(/([一二][零〇一二三四五六七八九]{3})\s*年/g, (_, cn: string) => {
    const digits = [...cn].map((ch) => CN_DIGIT_MAP[ch] ?? ch).join('');
    return `${digits}年`;
  });
  // 26年 / 27年 -> 2026年 / 2027年，排除工龄/婚龄/年龄/时长表述（如“工作20年了”“结婚25年”“20多年”）
  out = out.replace(/(?<!\d)([23]\d)\s*年(?!龄|纪|了|多|来|前|后|间|头|内|经验|资历|工龄|婚龄)/g, (match, yy: string, offset: number) => {
    const before = out.slice(Math.max(0, offset - 8), offset);
    if (/(?:工作|结婚|毕业|认识|待了|做了|干了|过了|还有|满|超过|近|约|大概|差不多|快|已经|将近|一共|总共|长达|第)\s*$/.test(before)) {
      return match;
    }
    return `20${yy}年`;
  });
  return out;
}

function getBeijingYMD(refTimestamp?: number): TargetDate {
  const ts = typeof refTimestamp === 'number' && Number.isFinite(refTimestamp) ? refTimestamp : Date.now();
  const { year, month, day } = getCivilDateTimeAtFixedOffset(new Date(ts));
  return { year, month, day };
}

function addDays(base: TargetDate, delta: number): TargetDate {
  const d = new Date(Date.UTC(base.year, base.month - 1, base.day + delta));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function daysInMonth(year: number, month: number): TargetDate[] {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: lastDay }, (_, i) => ({ year, month, day: i + 1 }));
}

function stripBirthYearMentions(text: string, refYear: number, legacyScope: LegacyFortuneScope | undefined): string {
  if (legacyScope === 'pre-v22-calendar') {
    return text
      .replace(/(?:出生[于在]?|生于|公历|阳历|农历|阴历)\s*[12]\d{3}\s*年?(?:\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?)?/g, ' ')
      .replace(/[12]\d{3}\s*年?\s*(?:出生|生人|生的|生(?=[，。,\s]|$)|[男女](?=[，。,\s]|$))/g, ' ')
      .replace(/([12]\d{3})\s*(?:年|[-/.])\s*\d{1,2}\s*(?:月|[-/.])\s*\d{1,2}\s*[日号]?/g,
        (match, year: string) => Number(year) < refYear - 12 ? ' ' : match);
  }
  if (legacyScope === 'pre-v23-calendar') {
    return text.replace(PRE_V23_DATE_MENTION_RE, (match, birthPrefix, calendarPrefix, year, fullDate, birthSuffix, offset: number) => {
      if (birthPrefix || birthSuffix) return ' ';
      const likelyBirthDate = (calendarPrefix || fullDate) && Number(year) < refYear - 12;
      return !likelyBirthDate || /(?:看|查|问|回顾|比较|对比|复盘)\s*$/.test(text.slice(0, offset)) ? match : ' ';
    });
  }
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

function lunarDateNumber(text: string): number {
  if (/^\d+$/.test(text)) return Number(text);
  if (text === '正') return 1;
  if (text === '冬') return 11;
  if (text === '腊') return 12;
  const digits = text.replace(/^初/, '');
  if (digits.startsWith('廿')) return 20 + Number(CN_DIGIT_MAP[digits[1]] ?? 0);
  if (!digits.includes('十')) return Number(CN_DIGIT_MAP[digits]);
  const [tens, units] = digits.split('十');
  return 10 * Number(CN_DIGIT_MAP[tens] ?? 1) + Number(CN_DIGIT_MAP[units] ?? 0);
}

function resolveLunarTarget(text: string, ref: TargetDate, { minYear, maxYear }: YearRange): TargetDate | undefined {
  const chineseDate = LUNAR_MONTH_DAY_RE.exec(text);
  const [yearTerm, monthText, dayText] = chineseDate
    ? [LUNAR_YEAR_RE.exec(text)?.[0], chineseDate[2], chineseDate[3]]
    : text.match(/\d+/g)!;
  const month = lunarDateNumber(monthText);
  const day = lunarDateNumber(dayText);
  if (month < 1 || month > 12 || day < 1 || day > 30) return;

  let year: number;
  if (yearTerm === '今年') year = ref.year;
  else if (yearTerm === '明年') year = ref.year + 1;
  else if (yearTerm === '后年') year = ref.year + 2;
  else if (yearTerm) year = Number(yearTerm);
  else year = getLunarDayForSolarDate(addDays(ref, 0)).getLunarMonth().getYear();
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

function extractExplicitDates(text: string, ref: TargetDate, { minYear, maxYear }: YearRange, parseLunar: boolean): TargetDate[] {
  const found: TargetDate[] = [];
  const seen = new Set<string>();
  const pushDate = (y: number, m: number, d: number) => {
    if (y < minYear || y > maxYear || m < 1 || m > 12 || d < 1 || d > 31) return;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return;
    const key = `${y}-${m}-${d}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ year: y, month: m, day: d });
  };

  // Consume the full lunar token even if conversion fails.
  const remaining = text.replace(parseLunar ? EXPLICIT_DATE_RE : GREGORIAN_DATE_RE, (match, year: string | undefined, month: string, day: string) => {
    if (year) {
      pushDate(Number(year), Number(month), Number(day));
    } else {
      const date = resolveLunarTarget(match, ref, { minYear, maxYear });
      if (date) pushDate(date.year, date.month, date.day);
    }
    return ' '.repeat(match.length);
  });

  const mdRe = /(明年|后年|今年)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;
  for (const m of remaining.matchAll(mdRe)) {
    const prefix = m[1] || '';
    const month = Number(m[2]);
    const day = Number(m[3]);
    let year = ref.year;
    if (prefix === '明年') year = ref.year + 1;
    else if (prefix === '后年') year = ref.year + 2;
    else if (!prefix && (month < ref.month || (month === ref.month && day < ref.day - 7))) {
      year = ref.year + 1;
    }
    pushDate(year, month, day);
  }

  return found.slice(0, 5);
}

function extractExplicitMonths(text: string, ref: TargetDate, { minYear, maxYear }: YearRange, parseLunar: boolean): TargetMonth[] {
  const cleaned = (parseLunar ? text.replace(LUNAR_DATE_RE, ' ') : text)
    .replace(/(?:[12]\d{3}\s*年|明年|后年|今年)?\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g, ' ');
  const found: TargetMonth[] = [];
  const seen = new Set<string>();
  const pushM = (y: number, m: number) => {
    if (y < minYear || y > maxYear || m < 1 || m > 12) return;
    const key = `${y}-${m}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ year: y, month: m });
  };

  const re = /(?:([12]\d{3})\s*年|(明年|后年|今年))?\s*(\d{1,2})\s*月(?!\s*\d{1,2}\s*[日号])/g;
  for (const m of cleaned.matchAll(re)) {
    const month = Number(m[3]);
    if (month < 1 || month > 12) continue;
    let year = ref.year;
    if (m[1]) year = Number(m[1]);
    else if (m[2] === '明年') year = ref.year + 1;
    else if (m[2] === '后年') year = ref.year + 2;
    else if (!m[1] && !m[2] && month < ref.month) year = ref.year + 1;
    pushM(year, month);
  }
  return found.slice(0, 6);
}

function extractSeasonalOrQuarterMonths(text: string, ref: TargetDate, addMonths: (year: number, month: number, delta: number) => TargetMonth): TargetMonth[] {
  const targetYear = /明年/.test(text) ? ref.year + 1 : ref.year;
  const quarter = /(?:([12]\d{3})\s*年?\s*|(明年|后年|今年)\s*)?(?:Q([1-4])(?!\d)|第([一二三四1-4])季度)/i.exec(text);
  if (quarter) {
    const year = quarter[1] ? Number(quarter[1]) : quarter[2] === '后年' ? ref.year + 2 : quarter[2] === '今年' ? ref.year : targetYear;
    const number = quarter[3] ? Number(quarter[3]) : '一二三四'.includes(quarter[4]) ? '一二三四'.indexOf(quarter[4]) + 1 : Number(quarter[4]);
    return [1, 2, 3].map((month) => ({ year, month: month + (number - 1) * 3 }));
  }
  if (/明年上半年/.test(text)) return [1, 2, 3, 4, 5, 6].map((m) => ({ year: ref.year + 1, month: m }));
  if (/明年下半年/.test(text)) return [7, 8, 9, 10, 11, 12].map((m) => ({ year: ref.year + 1, month: m }));
  if (/上半年/.test(text)) return [1, 2, 3, 4, 5, 6].map((m) => ({ year: targetYear, month: m }));
  if (/下半年/.test(text)) return [7, 8, 9, 10, 11, 12].map((m) => ({ year: targetYear, month: m }));
  if (/明年初|明年开春|开春/.test(text)) return [2, 3, 4].map((m) => ({ year: ref.year + 1, month: m }));
  if (/年底前|今年底|过年前|春节前/.test(text)) {
    return [0, 1, 2].map((i) => addMonths(ref.year, ref.month, i));
  }
  if (/金九银十/.test(text)) return [{ year: targetYear, month: 9 }, { year: targetYear, month: 10 }];
  if (/春天/.test(text)) return [2, 3, 4].map((m) => ({ year: targetYear, month: m }));
  if (/夏天/.test(text)) return [5, 6, 7].map((m) => ({ year: targetYear, month: m }));
  if (/秋天/.test(text)) return [8, 9, 10].map((m) => ({ year: targetYear, month: m }));
  if (/冬天/.test(text)) return [{ year: targetYear, month: 11 }, { year: targetYear, month: 12 }, { year: targetYear + 1, month: 1 }];
  return [];
}

function resolveWeekdayWindow(text: string, ref: TargetDate): Pick<FortuneScope, 'dates' | 'anchorDate'> | undefined {
  const m = text.match(WEEKDAY_RE);
  if (!m) return undefined;
  const prefix = m[1] || m[3] || '';
  const dayChar = m[2] || m[4] || '';
  const curDow = new Date(Date.UTC(ref.year, ref.month - 1, ref.day)).getUTCDay(); // 0=Sun..6=Sat
  const curMonBased = curDow === 0 ? 7 : curDow; // 1=Mon..7=Sun
  const isNextWeek = prefix.startsWith('下');

  if (dayChar === '末') {
    const satDelta = (6 - curMonBased) + (isNextWeek ? 7 : curMonBased > 6 ? 7 : 0);
    return { dates: [addDays(ref, satDelta), addDays(ref, satDelta + 1)] };
  }
  const map: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
  const targetDow = map[dayChar];
  if (!targetDow) return undefined;
  let delta = targetDow - curMonBased;
  if (isNextWeek) delta += 7;
  else if (delta < 0 && !prefix.startsWith('这') && !prefix.startsWith('本')) delta += 7;
  const anchorDate = addDays(ref, delta);
  return { dates: [addDays(anchorDate, -1), anchorDate, addDays(anchorDate, 1)], anchorDate };
}

function extractAgeYears(text: string, birthYear: number | undefined, maxBirthYear: number, clampYear: (year: number) => number): number[] {
  if (!birthYear || birthYear < 1900 || birthYear > maxBirthYear) return [];
  const found = new Set<number>();
  const rangeRe = /(\d{1,2})\s*岁?\s*(?:-|~|～|到|至)\s*(\d{1,2})\s*岁/g;
  for (const m of text.matchAll(rangeRe)) {
    const a1 = Number(m[1]);
    const a2 = Number(m[2]);
    if (a1 >= 1 && a2 <= 100 && a2 >= a1 && a2 - a1 <= 8) {
      for (let a = a1; a <= a2; a++) found.add(clampYear(birthYear + a));
    }
  }
  const singleRe = /(\d{1,2})\s*岁(?:那年|的时候|左右|前后|运势|怎么样|好不好|适合)?/g;
  for (const m of text.matchAll(singleRe)) {
    const offset = m.index ?? 0;
    const before = text.slice(Math.max(0, offset - 6), offset);
    // 排除自报当前年龄（如“我今年32岁，想看以后发展”），仅保留明确问某岁运势的表述
    if (/(?:我|本人|目前|现在|今年|刚满|虚岁|周岁)\s*$/.test(before) && !/那年|运势/.test(m[0])) {
      continue;
    }
    const a = Number(m[1]);
    if (a >= 1 && a <= 100) found.add(clampYear(birthYear + a));
  }
  return [...found].sort((a, b) => a - b);
}

function extractExplicitYears(text: string, { minYear, maxYear }: YearRange, parseLunar: boolean): number[] {
  const cleaned = parseLunar ? text.replace(LUNAR_DATE_RE, ' ') : text;
  const found = new Set<number>();

  const rangeRe = /([12]\d{3})\s*年?\s*(?:-|~|～|到|至)\s*([12]\d{3})\s*年?/g;
  for (const m of cleaned.matchAll(rangeRe)) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (start >= minYear && end <= maxYear && end >= start && end - start <= 10) {
      for (let y = start; y <= end; y++) found.add(y);
    }
  }

  const singleRe = /(?<!\d)([12]\d{3})(?!\d)/g;
  for (const m of cleaned.matchAll(singleRe)) {
    const y = Number(m[1]);
    if (y >= minYear && y <= maxYear) found.add(y);
  }

  return [...found].sort((a, b) => a - b);
}

function expandExplicitYears(explicitYears: number[], clampYear: (year: number) => number): number[] {
  const expanded = new Set<number>();
  for (const y of explicitYears) {
    expanded.add(clampYear(y - 1));
    expanded.add(clampYear(y));
    expanded.add(clampYear(y + 1));
  }
  const sorted = [...expanded].sort((a, b) => a - b);
  if (sorted.length <= MAX_RETURNED_YEARS) return sorted;

  const kept = new Set<number>(explicitYears.slice(0, MAX_RETURNED_YEARS));
  for (const y of explicitYears) {
    for (const neighbor of [y - 1, y + 1]) {
      if (kept.size >= MAX_RETURNED_YEARS) break;
      kept.add(clampYear(neighbor));
    }
  }
  return [...kept].sort((a, b) => a - b);
}

/**
 * 根据用户自然语言问题（或手动指定时间窗模式）自动推断岁运流日/流月/流年/大运时间窗。
 */
export function inferFortuneScope(
  question: string,
  referenceYear?: number,
  reference?: number | TargetDate,
  birthYear?: number,
  explicitMode?: FortuneTimingMode,
  yearRange: YearRange = { minYear: MIN_YEAR, maxYear: MAX_YEAR },
): FortuneScope {
  const { minYear, maxYear } = yearRange;
  const clampYear = (year: number) => Math.min(maxYear, Math.max(minYear, year));
  const addMonths = (year: number, month: number, delta: number): TargetMonth => {
    const total = year * 12 + (month - 1) + delta;
    const y = Math.floor(total / 12);
    const m = ((total % 12) + 12) % 12 + 1;
    return { year: clampYear(y), month: m };
  };
  const refDate = typeof reference === 'object' ? reference : getBeijingYMD(reference);
  const refYear =
    typeof referenceYear === 'number' && Number.isInteger(referenceYear) && referenceYear >= minYear && referenceYear <= maxYear
      ? referenceYear
      : refDate.year;
  const effectiveRef: TargetDate = { year: refYear, month: refDate.month, day: refDate.day };

  const mode =
    explicitMode ?? getTransientFortuneTimingMode() ?? getDefaultFortuneTimingModeProvider()?.() ?? 'auto';
  if (mode === 'natal') {
    return {
      focus: 'natal',
      granularity: 'natal',
      referenceYear: refYear,
      years: [],
      explicitYears: [],
      months: [],
      dates: [],
      reason: '仅看原局（手动）',
    };
  }
  if (mode === 'years') {
    return {
      focus: 'default',
      granularity: 'year',
      referenceYear: refYear,
      years: [refYear, refYear + 1, refYear + 2].map(clampYear),
      explicitYears: [],
      months: [],
      dates: [],
      reason: '大运与近3年流年（手动）',
    };
  }
  if (mode === 'months') {
    const months = [0, 1, 2, 3].map((i) => addMonths(effectiveRef.year, effectiveRef.month, i));
    return {
      focus: 'month-term',
      granularity: 'month',
      referenceYear: refYear,
      years: [refYear, refYear + 1, refYear + 2].map(clampYear),
      explicitYears: [],
      months,
      dates: [],
      reason: '近4个月流月与流年（手动）',
    };
  }
  if (mode === 'days') {
    const dates = Array.from({ length: 7 }, (_, i) => addDays(effectiveRef, i));
    const months = [0, 1].map((i) => addMonths(effectiveRef.year, effectiveRef.month, i));
    return {
      focus: 'full-week-days',
      granularity: 'day',
      referenceYear: refYear,
      years: [refYear, refYear + 1].map(clampYear),
      explicitYears: [],
      months,
      dates,
      reason: '近7天流日与流月（手动）',
    };
  }

  const parseLunar = legacyFortuneScope === undefined;
  const q = stripBirthYearMentions(normalizeChineseYears((question || '').trim()), refYear, legacyFortuneScope);

  // 1. 整月流日请求（如“12月整月流日”“下个月每天运势”）
  if (FULL_MONTH_DAILY_RE.test(q)) {
    const explicitM = extractExplicitMonths(q, effectiveRef, yearRange, parseLunar);
    const targetM =
      explicitM[0] ??
      (/下个月|下月/.test(q) ? addMonths(effectiveRef.year, effectiveRef.month, 1) : { year: effectiveRef.year, month: effectiveRef.month });
    const dates = daysInMonth(targetM.year, targetM.month);
    const months = [targetM, addMonths(targetM.year, targetM.month, 1)];
    return {
      focus: 'full-month-days',
      granularity: 'day',
      referenceYear: refYear,
      years: [...new Set([targetM.year, targetM.year + 1].map(clampYear))],
      explicitYears: [targetM.year],
      months,
      dates,
      reason: `整月流日窗（${targetM.year}年${targetM.month}月共${dates.length}天）`,
    };
  }

  // 2. 明确具体日期（含 ISO 时间戳的日期部分）优先于相对周、日。
  const explicitDates = extractExplicitDates(q, effectiveRef, yearRange, parseLunar);
  if (explicitDates.length > 0) {
    const anchor = explicitDates[0];
    const singleDate = explicitDates.length === 1;
    const dates = singleDate ? [addDays(anchor, -1), anchor, addDays(anchor, 1)] : explicitDates;
    const months = [0, 1, 2].map((i) => addMonths(anchor.year, anchor.month, i));
    const years = [...new Set([anchor.year, anchor.year + 1].map(clampYear))];
    return {
      focus: 'explicit-dates',
      granularity: 'day',
      referenceYear: refYear,
      years,
      explicitYears: [anchor.year],
      months,
      dates,
      ...(singleDate && { anchorDate: anchor }),
      reason: `指定日期流日窗（${explicitDates.map((d) => `${d.month}月${d.day}日`).join('、')}）`,
    };
  }

  // 3. 整周 7 天流日请求（如“下周每天”“本周每日”“未来一周每天”）
  if (FULL_WEEK_DAILY_RE.test(q)) {
    const curDow = new Date(Date.UTC(effectiveRef.year, effectiveRef.month - 1, effectiveRef.day)).getUTCDay();
    const curMonBased = curDow === 0 ? 7 : curDow;
    const startOffset = /下周|下一周/.test(q) ? 8 - curMonBased : 0;
    const dates = Array.from({ length: 7 }, (_, i) => addDays(effectiveRef, startOffset + i));
    const months = [0, 1].map((i) => addMonths(effectiveRef.year, effectiveRef.month, i));
    return {
      focus: 'full-week-days',
      granularity: 'day',
      referenceYear: refYear,
      years: [refYear, refYear + 1].map(clampYear),
      explicitYears: [],
      months,
      dates,
      reason: '整周流日窗（7天）',
    };
  }

  // 4. 明确星期/周末（如“下周三”“本周末”“这周五”）
  const weekdayWindow = resolveWeekdayWindow(q, effectiveRef);
  if (weekdayWindow) {
    const months = [0, 1].map((i) => addMonths(effectiveRef.year, effectiveRef.month, i));
    return {
      focus: 'day-term',
      granularity: 'day',
      referenceYear: refYear,
      years: [refYear, refYear + 1].map(clampYear),
      explicitYears: [],
      months,
      ...weekdayWindow,
      reason: `指定星期流日窗（${weekdayWindow.dates.length}天）`,
    };
  }

  // 5. 相对日期/挑日子（若句中同时出现终身/大运诉求且无明确挑日子意图，不被“今天想算一辈子”误劫持）
  if (DAY_TERM_RE.test(q) && (!LIFETIME_RE.test(q) || EXPLICIT_DAILY_ASK_RE.test(q))) {
    let targetOffset: number | undefined;
    let leadIn = 0;
    let count = 5;
    if (/大前天/.test(q)) { targetOffset = -3; count = 4; }
    else if (/前天/.test(q)) { targetOffset = -2; count = 4; }
    else if (/昨天|昨日/.test(q)) { targetOffset = -1; count = 4; }
    else if (/大后天/.test(q)) { targetOffset = 3; leadIn = 1; count = 4; }
    else if (/后天/.test(q)) { targetOffset = 2; leadIn = 1; count = 4; }
    else if (/明天|明日/.test(q)) { targetOffset = 1; }
    else if (/十天半个月|半个月/.test(q)) { count = 10; }
    else if (/今天|今日/.test(q)) { targetOffset = 0; }
    const startOffset = (targetOffset ?? 0) - leadIn;
    const dates = Array.from({ length: count }, (_, i) => addDays(effectiveRef, startOffset + i));
    const months = [0, 1, 2].map((i) => addMonths(effectiveRef.year, effectiveRef.month, i));
    return {
      focus: 'day-term',
      granularity: 'day',
      referenceYear: refYear,
      years: [refYear, refYear + 1].map(clampYear),
      explicitYears: [],
      months,
      dates,
      ...(targetOffset !== undefined && { anchorDate: dates[leadIn] }),
      reason: `近日/择日流日窗（${count}天+3月）`,
    };
  }

  // 6. 明确月份 / 季节 / 季度 / 最近几个月
  const explicitMonths = extractExplicitMonths(q, effectiveRef, yearRange, parseLunar);
  const seasonalMonths = extractSeasonalOrQuarterMonths(q, effectiveRef, addMonths)
    .filter(({ year }) => year >= minYear && year <= maxYear);
  if (explicitMonths.length > 0 || seasonalMonths.length > 0 || MONTH_TERM_RE.test(q)) {
    let months: TargetMonth[];
    if (explicitMonths.length >= 2) {
      months = explicitMonths.slice(0, 6);
    } else if (explicitMonths.length === 1) {
      const m0 = explicitMonths[0];
      months = [-1, 0, 1, 2].map((i) => addMonths(m0.year, m0.month, i));
    } else if (seasonalMonths.length > 0) {
      months = seasonalMonths.slice(0, 6);
    } else {
      const count = /未来[五六56]个月|半年/.test(q) ? 6 : 4;
      const startOff = /下个月|下月/.test(q) ? 1 : 0;
      months = Array.from({ length: count }, (_, i) => addMonths(effectiveRef.year, effectiveRef.month, startOff + i));
    }
    const years = [...new Set([refYear, refYear + 1, ...months.map((m) => m.year)].map(clampYear))].sort((a, b) => a - b).slice(0, 3);
    return {
      focus: 'month-term',
      granularity: 'month',
      referenceYear: refYear,
      years,
      explicitYears: [],
      months,
      dates: [],
      reason: `近期流月窗（${months.length}个月）`,
    };
  }

  // 7. 年龄换算年份（如“35岁那年”“30到35岁”）
  const ageYears = extractAgeYears(q, birthYear, maxYear === MAX_YEAR ? 2050 : maxYear, clampYear);
  if (ageYears.length > 0) {
    const years = expandExplicitYears(ageYears, clampYear);
    return {
      focus: 'explicit-years',
      granularity: 'year',
      referenceYear: refYear,
      years,
      explicitYears: ageYears,
      months: [],
      dates: [],
      reason: `指定年龄换算流年（${ageYears.join('、')}）`,
    };
  }

  // 8. 明确年份
  const explicitYears = extractExplicitYears(q, yearRange, parseLunar);
  if (explicitYears.length > 0) {
    const years = expandExplicitYears(explicitYears, clampYear);
    return {
      focus: 'explicit-years',
      granularity: 'year',
      referenceYear: refYear,
      years,
      explicitYears,
      months: [],
      dates: [],
      reason: `指定年份（${explicitYears.join('、')}）前后扩窗`,
    };
  }

  // 9. 长期大运
  if (LIFETIME_RE.test(q)) {
    return {
      focus: 'lifetime',
      granularity: 'lifetime',
      referenceYear: refYear,
      years: [refYear, refYear + 1, refYear + 2].map(clampYear),
      explicitYears: [],
      months: [],
      dates: [],
      reason: '长期大运走势（附近期3年流年）',
    };
  }

  // 10. 中期多年
  if (MEDIUM_TERM_RE.test(q)) {
    return {
      focus: 'medium-term',
      granularity: 'year',
      referenceYear: refYear,
      years: [refYear, refYear + 1, refYear + 2, refYear + 3, refYear + 4].map(clampYear),
      explicitYears: [],
      months: [],
      dates: [],
      reason: '中期多年流年（5年窗）',
    };
  }

  // 11. 近期行动节点（3年流年 + 3个月流月）
  if (SHORT_TERM_RE.test(q)) {
    const months = [0, 1, 2].map((i) => addMonths(effectiveRef.year, effectiveRef.month, i));
    return {
      focus: 'short-term',
      granularity: 'month',
      referenceYear: refYear,
      years: [refYear, refYear + 1, refYear + 2].map(clampYear),
      explicitYears: [],
      months,
      dates: [],
      reason: '近期流月与今明流年（3月+3年窗）',
    };
  }

  return {
    focus: 'default',
    granularity: 'year',
    referenceYear: refYear,
    years: [refYear, refYear + 1, refYear + 2].map(clampYear),
    explicitYears: [],
    months: [],
    dates: [],
    reason: '常规默认近期流年（3年窗）',
  };
}
