import { julianDayToTimestamp } from '../shared/julian-day';
import {
  getHistoricalBeijingDateTimeParts, getSolarTerm, getSolarTermBoundary, getSolarTermPillarsAt,
  getSolarTermTime, getSolarYmdDaySixtyCycle, historicalBeijingLabelToUtcTimestamp,
} from '../calendar';
import { getLunarDayForSolarDate } from '../lunar-calendar';
import {
  BEIJING_TIMEZONE_HOURS, civilShichenHours, formatCivilDateTime,
  shiftUtcTimestampByTimezone,
} from '../shared/civil-time';
import { EARTHLY_BRANCHES, JIE_TERM_MONTH_INDEX, getHourSixtyCycle, getYearMonthGanZhi, stepSixtyCycle } from '../ganzhi-foundation';

interface FlowInterval {
  startTimestamp: number;
  endTimestamp: number;
  dayGanZhi: string;
  monthGanZhi: string;
}

const HOUR_MS = 3_600_000;

export interface BaziFlowDayItem {
  key: string;
  shortDate: string;
  lunarLabel: string;
  year: number;
  month: number;
  day: number;
  ganZhi: string;
  /** 公历日内的半开区间，逢交节或 23:00 改换干支。 */
  segments: FlowInterval[];
  /** 该公历日与所选节气月的半开交集。 */
  monthOverlap: { startTimestamp: number; endTimestamp: number };
}

export interface BaziFlowMonthStartMeta {
  termName: string;
  shortDate: string;
}

export interface BaziFlowHourItem {
  index: number;
  branch: string;
  label: string;
  range: string;
  ganZhi: string;
  dayGanZhi: string;
  segments?: FlowInterval[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function displayBeijingTime(timestamp: number) {
  return formatCivilDateTime(getHistoricalBeijingDateTimeParts(timestamp)).slice(11, 19);
}

/** 按北京时间返回流时列表索引（0=早子，1–11=丑至亥，12=晚子）。 */
export function getShichenIndexForBeijingHour(hour24: number): number {
  const normalized = ((Math.floor(hour24) % 24) + 24) % 24;
  return Math.floor((normalized + 1) / 2);
}

/** 获取指定干支流年与节气月序（0=寅月立春..11=丑月小寒）的起月节气名与公历日期。 */
export function getFlowMonthStartMeta(flowYear: number, monthIndex: number): BaziFlowMonthStartMeta {
  const idx = Math.max(0, Math.min(11, Math.floor(monthIndex)));
  const term = getSolarTerm(flowYear, 3 + idx * 2);
  const sd = getSolarTermTime(term);
  return {
    termName: term.getName(),
    shortDate: `${sd.getMonth()}/${sd.getDay()}`,
  };
}

/** 按指定干支流年与节气月序（0=寅月立春..11=丑月小寒）枚举该流月包含的全部流日。 */
export function getFlowMonthDays(flowYear: number, monthIndex: number): BaziFlowDayItem[] {
  const idx = Math.max(0, Math.min(11, Math.floor(monthIndex)));
  const { term: startTerm, utcTimestamp: startTimestamp } = getSolarTermBoundary(flowYear, 3 + idx * 2);
  const { utcTimestamp: endTimestamp } = getSolarTermBoundary(flowYear, 5 + idx * 2);
  const currentMonth = getYearMonthGanZhi(flowYear, idx);
  const previousMonth = getYearMonthGanZhi(idx === 0 ? flowYear - 1 : flowYear, (idx + 11) % 12);
  const nextMonth = getYearMonthGanZhi(idx === 11 ? flowYear + 1 : flowYear, (idx + 1) % 12);

  const result: BaziFlowDayItem[] = [];
  let cur = getSolarTermTime(startTerm).getSolarDay();
  for (let step = 0; step < 36; step++, cur = cur.next(1)) {
    const y = cur.getYear(), m = cur.getMonth(), d = cur.getDay();
    const dayStart = Math.round(julianDayToTimestamp(cur.getJulianDay().getDay())) - BEIJING_TIMEZONE_HOURS * HOUR_MS;
    if (dayStart >= endTimestamp) break;
    const dayEnd = dayStart + 24 * HOUR_MS;
    const key = `${y}-${pad2(m)}-${pad2(d)}`;
    const ganZhi = getSolarYmdDaySixtyCycle(y, m, d);
    const lunar = getLunarDayForSolarDate({ year: y, month: m, day: d });
    const lunarLabel = lunar.getDay() === 1 ? lunar.getLunarMonth().getName() : lunar.getName();
    const cuts = [dayStart, ...[startTimestamp, endTimestamp].filter((t) => t > dayStart && t < dayEnd), dayEnd - HOUR_MS, dayEnd];
    const boundaries = [...new Set(cuts)].sort((a, b) => a - b);
    const segments = boundaries.slice(0, -1).map((start, index) => {
      const dayGanZhi = start >= dayEnd - HOUR_MS ? stepSixtyCycle(ganZhi, 1) : ganZhi;
      const monthGanZhi = start < startTimestamp ? previousMonth : start >= endTimestamp ? nextMonth : currentMonth;
      return { startTimestamp: start, endTimestamp: boundaries[index + 1], dayGanZhi, monthGanZhi };
    });
    const monthOverlap = { startTimestamp: Math.max(dayStart, startTimestamp), endTimestamp: Math.min(dayEnd, endTimestamp) };
    const partialLabel = monthOverlap.startTimestamp > dayStart
      ? `（${displayBeijingTime(monthOverlap.startTimestamp)}起）`
      : monthOverlap.endTimestamp < dayEnd ? `（${displayBeijingTime(monthOverlap.endTimestamp)}前）` : '';
    result.push({ key, shortDate: `${m}/${d}${partialLabel}`, lunarLabel, year: y, month: m, day: d, ganZhi, segments, monthOverlap });
  }
  return result;
}

/** 按公历日顺序列出流时。传入流日条目时同时给出时辰内的干支月交界。 */
export function getFlowDayHours(day: string | BaziFlowDayItem): BaziFlowHourItem[] {
  const dayGanZhi = typeof day === 'string' ? day : day.ganZhi;
  const midnight = typeof day === 'string' ? 0 : day.segments[0].startTimestamp;
  return [...EARTHLY_BRANCHES, '子'].map((branch, index) => {
    const { startHour: hour, endHour } = civilShichenHours(index);
    const hourDayGanZhi = index === 12 ? stepSixtyCycle(dayGanZhi, 1) : dayGanZhi;
    const label = index === 0 ? '早子时' : index === 12 ? '晚子时' : `${branch}时`;
    const segments = typeof day === 'string' ? undefined : day.segments.flatMap((segment) => {
      const startTimestamp = Math.max(segment.startTimestamp, midnight + hour * HOUR_MS);
      const endTimestamp = Math.min(segment.endTimestamp, midnight + endHour * HOUR_MS);
      return startTimestamp < endTimestamp ? [{ ...segment, startTimestamp, endTimestamp }] : [];
    });
    return {
      index, branch, label, range: `${pad2(hour)}-${pad2(endHour)}`,
      ganZhi: getHourSixtyCycle(hourDayGanZhi, hour), dayGanZhi: hourDayGanZhi,
      ...(segments ? { segments } : {}),
    };
  });
}

/** 列出所选节气月内的时辰，保留索引并把交节时辰裁到实际起止。 */
export function getFlowDayHoursForDay(day: BaziFlowDayItem) {
  const { startTimestamp: start, endTimestamp: end } = day.monthOverlap;
  return getFlowDayHours(day).flatMap((hour) => {
    const segments = hour.segments!.flatMap((segment) => {
      const startTimestamp = Math.max(start, segment.startTimestamp);
      const endTimestamp = Math.min(end, segment.endTimestamp);
      return startTimestamp < endTimestamp ? [{ ...segment, startTimestamp, endTimestamp }] : [];
    });
    if (!segments.length) return [];
    const first = segments[0].startTimestamp, last = segments.at(-1)!.endTimestamp;
    const original = hour.segments!;
    const range = first === original[0].startTimestamp && last === original.at(-1)!.endTimestamp ? hour.range
      : `${displayBeijingTime(first)}–${last === day.segments.at(-1)!.endTimestamp ? '24:00:00' : displayBeijingTime(last)}`;
    return [{ ...hour, range, segments }];
  });
}

/** 结合节气交节精确计算当前北京时间所属干支流年与节气月序（0=寅月..11=丑月）。 */
export function getCurrentSolarTermMonthIndex(beijingDate: Date): {
  flowYear: number;
  monthIndex: number;
} {
  const label = shiftUtcTimestampByTimezone(beijingDate.getTime(), -BEIJING_TIMEZONE_HOURS);
  const pillars = getSolarTermPillarsAt(historicalBeijingLabelToUtcTimestamp(label));
  return { flowYear: pillars.solarTermYear, monthIndex: JIE_TERM_MONTH_INDEX[pillars.jieName] ?? 0 };
}
