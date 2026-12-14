import { lunarBirthMonthLength, lunarBirthToCivilDate, lunarYearForCivilDate } from '../systems/lunar-birth-date';
import { addCivilDays } from '../systems/shared/fixed-offset-time';
import {
  LUNAR_DATE_RE, LUNAR_MONTH_PARTS_RE, LUNAR_PERIOD_RE, LUNAR_RANGE_RE, LUNAR_YEAR_RE, daysInMonth, expandLunarMonthLists,
  extractExplicitDates, extractCivilRanges, extractExplicitMonths, resolveLunarTarget, resolveYear,
  type TargetDate, type YearRange,
} from './date-range-parser';
import { parseCalendarNumber } from './text-patterns';

/** 仅为日历日期，起止均含。各术数按自身时区与换日法裁剪。 */
type CalendarRange = { start: TargetDate; end: TargetDate };
export type CalendarPeriods = { note: string; ranges: CalendarRange[]; explicitDates: TargetDate[]; shortCivilRange?: true };
const key = (d: TargetDate) => d.year * 10_000 + d.month * 100 + d.day;
const label = (d: TargetDate) => `${d.year}年${d.month}月${d.day}日`;

function lunarMonth(text: string, ref: TargetDate, part?: string) {
  const parts = LUNAR_MONTH_PARTS_RE.exec(text);
  if (!parts) return;
  const month = parseCalendarNumber(parts[2], true);
  const leap = Boolean(parts[1]);
  const yearTerm = LUNAR_YEAR_RE.exec(text)?.[0];
  if (!yearTerm && (ref.year < 1900 || ref.year > 2199)) return;
  const year = yearTerm ? resolveYear(yearTerm, ref.year) : lunarYearForCivilDate(ref.year, ref.month, ref.day);
  const resolve = (year: number) => {
    const days = lunarBirthMonthLength(year, month, leap);
    if (!days) return;
    try {
      const from = part === '中旬' ? 11 : part === '下旬' ? 21 : 1;
      const through = part === '上旬' ? 10 : part === '中旬' ? 20 : days;
      return { start: lunarBirthToCivilDate(year, month, from, leap), end: lunarBirthToCivilDate(year, month, through, leap) };
    } catch {
      // 闰月不符或月界在项目两套历表间有异，不把该请求改按公历月。
      return;
    }
  };
  const interval = resolve(year);
  return !yearTerm && interval && key(interval.end) < key(ref) ? resolve(year + 1) : interval;
}

/** 连续的无年区间按末日滚年。正月内问腊月至正月，起点属于上一农历年。 */
function lunarRange(first: string, last: string, ref: TargetDate, bounds: YearRange): Partial<CalendarRange> {
  const fromMonth = LUNAR_MONTH_PARTS_RE.exec(first);
  const numeric = /([12]\d{3})\s*[-/.]\s*(\d{1,2})\s*[-/.]/u.exec(first);
  const month = fromMonth ? fromMonth[0] : numeric ? `${numeric[2]}月` : '';
  const startTerm = LUNAR_YEAR_RE.exec(first)?.[0] ?? numeric?.[1];
  const endTerm = LUNAR_YEAR_RE.exec(last)?.[0];
  const toMonth = LUNAR_MONTH_PARTS_RE.exec(last);
  if (!month || (!startTerm && !endTerm && (ref.year < 1900 || ref.year > 2199))) return {};
  const startNumber = fromMonth ? parseCalendarNumber(fromMonth[2], true) : Number(numeric?.[2]);
  const rolls = Number(Boolean(toMonth && parseCalendarNumber(toMonth[2], true) < startNumber));
  const startYear = startTerm ? resolveYear(startTerm, ref.year) : undefined;
  let endYear = endTerm ? resolveYear(endTerm, ref.year)
    : startYear !== undefined ? startYear + rolls : lunarYearForCivilDate(ref.year, ref.month, ref.day);
  const endAt = (year: number) => {
    const text = endTerm ? last : `${year}年${toMonth ? '' : month}${last}`;
    return text.endsWith('月') ? lunarMonth(text, ref)?.end : resolveLunarTarget(text, ref, bounds);
  };
  let end = endAt(endYear);
  if (!startTerm && !endTerm && end && key(end) < key(last.endsWith('月') ? ref : addCivilDays(ref, -7))) {
    endYear++;
    end = endAt(endYear);
  }
  const text = startTerm ? first : `${endYear - rolls}年${first}`;
  return { start: text.endsWith('月') ? lunarMonth(text, ref)?.start : resolveLunarTarget(text, ref, bounds), end };
}

export function resolveCalendarPeriods(text: string, ref: TargetDate, bounds: YearRange): CalendarPeriods | undefined {
  const ranges: CalendarRange[] = [];
  const explicitDates = new Map<number, TargetDate>();
  const notes: string[] = [];
  const expanded = expandLunarMonthLists(text);
  let requiresPeriods = expanded !== text;
  let count = 0;
  const singles = expanded.replace(LUNAR_RANGE_RE, (raw, left: string, right: string) => {
    count++;
    requiresPeriods = true;
    const first = left.trim(), last = right.trim();
    const { start, end } = lunarRange(first, last, ref, bounds);
    // 保留整段，包含期间闰月；逐日展开的预算在合并区间后统一判断。
    if (!start || !end || start.year < bounds.minYear || end.year > bounds.maxYear || key(end) < key(start)) {
      notes.push(`${raw}未取用，请核实农历起止、闰月和支持年份`);
    } else {
      notes.push(`${raw}对应公历${label(start)}至${label(end)}`);
      ranges.push({ start, end });
      if (!first.endsWith('月') && !last.endsWith('月') && key(end) < key(addCivilDays(start, 31))) {
        for (let day = start; key(day) <= key(end); day = addCivilDays(day, 1)) explicitDates.set(key(day), day);
      }
    }
    return ' ';
  });
  const civil = singles.replace(LUNAR_PERIOD_RE, (raw, index: number) => {
    count++;
    const monthOnly = raw.trim().endsWith('月');
    const part = monthOnly ? /^\s*([上中下]旬)/u.exec(singles.slice(index + raw.length))?.[1] : undefined;
    const mention = raw.trim() + (part ?? '');
    const date = monthOnly ? undefined : resolveLunarTarget(mention, ref, bounds);
    const interval = monthOnly ? lunarMonth(mention, ref, part) : date && { start: date, end: date };
    if (!interval || interval.start.year < bounds.minYear || interval.end.year > bounds.maxYear) {
      requiresPeriods = true;
      notes.push(`${mention}未取用，请核实农历年、闰月和日期，历表有异或超出范围时请提供公历日期`);
    } else {
      if (monthOnly || ![...mention.matchAll(LUNAR_DATE_RE)].length) requiresPeriods = true;
      notes.push(`${mention}对应公历${label(interval.start)}${monthOnly ? '至' + label(interval.end) : ''}`);
      ranges.push(interval);
      if (!monthOnly) explicitDates.set(key(interval.start), interval.start);
    }
    return ' ';
  });
  const { spans, invalid, remaining: individuals } = extractCivilRanges(civil, ref, bounds);
  if (!count && !spans.length && !invalid.length && !/\d\s*月/u.test(individuals)) return;
  const civilMonths = extractExplicitMonths(individuals, ref, bounds);
  const civilDates = extractExplicitDates(individuals, ref, bounds);
  if (!count && !spans.length && !invalid.length && (!civilMonths.length || !civilDates.length)) return;
  // 单独询问的有效农历日仍复用完整日期的前后日窗。
  if (!requiresPeriods && !spans.length && !invalid.length && !civilMonths.length) return;
  for (const raw of invalid) notes.push(`${raw}未取用，请核实公历日期、先后与支持年份`);
  const shortCivilRange = !count && !invalid.length && !civilMonths.length && !civilDates.length &&
    spans.length === 1 && !spans[0].monthRange && spans[0].days <= 31;
  for (const month of civilMonths) {
    const days = daysInMonth(month.year, month.month);
    ranges.push({ start: days[0], end: days[days.length - 1] });
    notes.push(`公历${month.year}年${month.month}月`);
  }
  for (const { start, end, days, monthRange } of spans) {
    ranges.push({ start, end });
    notes.push(`公历${label(start)}至${label(end)}`);
    if (!monthRange && days <= 31) {
      for (let date = start; key(date) <= key(end); date = addCivilDays(date, 1)) explicitDates.set(key(date), date);
    }
  }
  for (const day of civilDates) {
    if (explicitDates.has(key(day))) continue;
    ranges.push({ start: day, end: day });
    explicitDates.set(key(day), day);
    notes.push(`另取公历${label(day)}`);
  }
  const merged: CalendarRange[] = [];
  for (const range of ranges.sort((a, b) => key(a.start) - key(b.start))) {
    const last = merged.at(-1);
    if (!last || key(last.end) < key(range.start)) merged.push(range);
    else if (key(last.end) < key(range.end)) last.end = range.end;
  }
  return { ranges: merged, explicitDates: [...explicitDates.values()].sort((a, b) => key(a) - key(b)),
    ...(shortCivilRange && { shortCivilRange: true as const }),
    note: `问期（公历起止均含）：${notes.join('；')}。` };
}

export const maxDailyWindow = 180;
export function calendarPeriodDates(periods: CalendarPeriods, daily: boolean) {
  const dates: TargetDate[] = [];
  const months = new Map<number, { year: number; month: number }>();
  let exceedsDailyLimit = false;
  for (const { start, end } of periods.ranges) {
    for (let index = start.year * 12 + start.month - 1; index < end.year * 12 + end.month; index++) {
      months.set(index, { year: Math.floor(index / 12), month: index % 12 + 1 });
    }
    if (daily && !exceedsDailyLimit) {
      for (let date = start; key(date) <= key(end); date = addCivilDays(date, 1)) {
        if (dates.length >= maxDailyWindow) { exceedsDailyLimit = true; break; }
        dates.push(date);
      }
    }
  }
  return { dates: exceedsDailyLimit ? [] : daily ? dates : periods.explicitDates, months: [...months.values()], exceedsDailyLimit };
}
