// 香港天文台公历农历对照表，数据生成和完整性检查见 scripts/import-hko-calendar.mjs。
import tables from './data/hko-calendar.json';
import { DAY_MS } from './shared/julian-day';
import { createUtcTimestamp, daysInGregorianMonth, formatCivilDate, getCivilDateTimeAtFixedOffset, getUtcDateParts, type CivilDateParts } from './shared/fixed-offset-time';

const years: Record<number, { starts: number[][]; solarTerms: number[] }> = tables;
type LunarDate = CivilDateParts & { leapMonth: boolean };

// Each January may belong to the preceding lunar year. The first published
// record (1901-01-01) is 十一月十一, so only part of that month is available.
function startsIn(year: number) {
  const records = years[year]?.starts ?? [];
  return records.map(([mmdd, month]) => {
    const civilMonth = Math.floor(mmdd / 100);
    return { start: createUtcTimestamp(year, civilMonth - 1, mmdd % 100), month,
      year: civilMonth <= 2 && Math.abs(month) >= 11 ? year - 1 : year };
  });
}

const starts = [{ start: createUtcTimestamp(1900, 11, 22), month: 11, year: 1900 },
  ...Object.keys(years).flatMap(y => startsIn(Number(y)))];
const byLunarMonth = new Map(starts.map(({ year, month }, index) => [year * 32 + month, index]));

export function hkoLunarDate(date: CivilDateParts): LunarDate | null {
  if (!years[date.year] || !Number.isInteger(date.month) || date.month < 1 || date.month > 12 ||
      !Number.isInteger(date.day) || date.day < 1 || date.day > daysInGregorianMonth(date.year, date.month)) return null;
  const timestamp = createUtcTimestamp(date.year, date.month - 1, date.day);
  let first = 0, end = starts.length;
  while (end - first > 1) {
    const mid = (first + end) >>> 1;
    if (starts[mid].start <= timestamp) first = mid;
    else end = mid;
  }
  const { start, month, year } = starts[first];
  return { year, month: Math.abs(month), leapMonth: month < 0, day: (timestamp - start) / DAY_MS + 1 };
}

export function hkoCivilDate({ year, month, leapMonth, day }: LunarDate): CivilDateParts | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  const index = byLunarMonth.get(year * 32 + (leapMonth ? -month : month));
  if (index === undefined || !Number.isInteger(day) || day < 1 || day > 30) return null;
  const timestamp = starts[index].start + (day - 1) * DAY_MS;
  if (timestamp >= (starts[index + 1]?.start ?? Infinity)) return null;
  const date = getUtcDateParts(new Date(timestamp));
  return years[date.year] ? date : null;
}

/** January 小寒 = 1 … December 冬至 = 24, in Gregorian year order. */
export function hkoSolarTermDate(year: number, index: number) {
  const day = years[year]?.solarTerms[index - 1];
  return day ? { year, month: Math.ceil(index / 2), day } : null;
}

const nearMidnightTerms = new Set(['2021-24', '2051-6', '2083-3', '2084-6']);

export function solarTermCalendarWarning(term: { utcTimestamp: number; index: number }) {
  const civil = getCivilDateTimeAtFixedOffset(new Date(term.utcTimestamp), 8);
  const index = term.index || 24;
  const reference = hkoSolarTermDate(civil.year, index);
  if (!reference) return undefined;
  if (reference.day !== civil.day || reference.month !== civil.month) {
    return `香港天文台列为 ${formatCivilDate(reference)}，与排盘历表跨日。排盘沿用上述交节时刻。`;
  }
  if (nearMidnightTerms.has(civil.year + '-' + index)) {
    return '交节接近东八区午夜，香港天文台与排盘历表目前同日。分钟级偏差可能影响日期。';
  }
  return undefined;
}
