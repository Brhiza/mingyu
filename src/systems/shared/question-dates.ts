import { resolveCalendarPeriods } from '../../router-model/calendar-periods';
import { daysInMonth, extractExplicitDates, extractExplicitMonths,
  getBeijingYMD, normalizeChineseYears, stripBirthYearMentions, weekWindow, type TargetDate } from '../../router-model/date-range-parser';
import { relativeDayOffsets } from '../../router-model/relative-day';
import { resolveJoinedDays } from '../../router-model/joined-days';
import { timingQuestion } from '../../router-model/question-clean';
import { addCivilDays, civilDateTimeToUtcTimestamp } from './fixed-offset-time';

const bounds = { minYear: 1900, maxYear: 2200 };
const midnight = (date: TargetDate) => civilDateTimeToUtcTimestamp(date, 8);

/** 北京时间起盘，只取明确问期。以次日零点为开端点，保留月末当天全部交节。 */
export function beijingQuestionDates(question: string, timestamp: number, annualYear?: number) {
  const now = getBeijingYMD(timestamp);
  const original = stripBirthYearMentions(normalizeChineseYears(timingQuestion(question)), now.year);
  // 指定年度盘的无年公历月日归所排年，避免在查询日经过该月后自动跳到次年。
  // 相对时间、明示年份和农历仍由原问期解析器按真实参考日解读。
  const useChartYear = annualYear !== undefined && annualYear >= bounds.minYear && annualYear <= bounds.maxYear &&
    /\d{1,2}\s*月/u.test(original) && !/(?:\d{4}|前年|去年|今年|明年|后年|农历|阴历|夏历|闰|正月|冬月|腊月)/u.test(original);
  const text = resolveJoinedDays(original, now, bounds);
  const ref = useChartYear ? { year: annualYear, month: 1, day: 1 } : now;
  const periods = resolveCalendarPeriods(text, ref, bounds);
  const ranges = periods?.ranges ?? [];
  if (!periods) {
    const months = extractExplicitMonths(text, ref, bounds);
    const days = extractExplicitDates(text, ref, bounds);
    if (!months.length && !days.length) {
      const week = weekWindow(text, now, (length, offset = 0) => Array.from({ length }, (_, i) => addCivilDays(now, offset + i)));
      if (week?.anchorDate) days.push(week.anchorDate);
      else if (week) ranges.push({ start: week.dates[0], end: week.dates.at(-1)! });
      else days.push(...relativeDayOffsets(text).map(offset => addCivilDays(now, offset)));
    }
    for (const day of days) ranges.push({ start: day, end: day });
    if (!months.length && !ranges.length && /下个?月|次月/u.test(text)) {
      months.push({ year: ref.year + Number(ref.month === 12), month: ref.month % 12 + 1 });
    }
    for (const { year, month } of months) {
      const dates = daysInMonth(year, month);
      ranges.push({ start: dates[0], end: dates[dates.length - 1] });
    }
  }
  return { text, note: periods?.note, intervals: ranges.map(({ start, end }) =>
    ({ start, end, from: midnight(start), until: midnight(end) + 86_400_000 })) };
}
