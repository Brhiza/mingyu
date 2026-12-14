/**
 * 手动区间流日解析与压平渲染（支持自定义 1–31 天区间、整周 7 天、整月 28–31 天）
 *
 * 同一民用日内保留换日、交节、出生确认时刻两侧的事实，仅展示干支与已有盘面关系。
 */
import { inputError } from '../core/domain-error-base';
import { addCivilDays, BEIJING_TIMEZONE_HOURS, civilDateTimeToUtcTimestamp, formatCivilDate, getUtcDateParts, shiftUtcTimestampByTimezone } from './shared/civil-time';
import { isLiuchong } from './ganzhi-foundation';
import { baziDayHourFromCivilDay } from './bazi/day-hour';
import type { BaziRules } from './bazi/pillars';
import { civilDayGanZhi } from './shared/day-cycle';
import { formatBeijingInterval, splitTimeWindow } from './shared/flow-window';
import type { TargetDate } from '../router-model/fortune-scope';

export type DailyRangeInput =
  | { startDate: string; endDate: string }
  | { preset: 'week'; anchorDate?: string }
  | { preset: 'month'; year?: number; month?: number; anchorDate?: string };

export interface ResolvedDailyRange {
  startDate: string;
  endDate: string;
  daysCount: number;
  label: string;
  dates: TargetDate[];
  anchorDate?: string;
}

const MAX_RANGE_DAYS = 31;

function formatYMD(d: TargetDate): string {
  return formatCivilDate(d);
}

function parseYMD(str: string): TargetDate {
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw inputError(`无效日期格式：${str}，请使用 YYYY-MM-DD`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = getUtcDateParts(new Date(civilDateTimeToUtcTimestamp({ year, month, day }, 0)));
  if (date.year !== year || date.month !== month || date.day !== day) {
    throw inputError(`不存在的公历日期：${str}`);
  }
  return { year, month, day };
}

function getBeijingCivilDate(timestamp: number): TargetDate {
  return getUtcDateParts(new Date(shiftUtcTimestampByTimezone(timestamp, BEIJING_TIMEZONE_HOURS)));
}

export function getExactDayGanZhi(year: number, month: number, day: number): string {
  return civilDayGanZhi({ year, month, day });
}

/** 将任意手动 dailyRange 参数解析为 1–31 天精确公历日期数组 */
export function resolveDailyRange(
  input: DailyRangeInput,
  referenceTimestamp?: number,
  referenceCivilDateAt: (timestamp: number) => TargetDate = getBeijingCivilDate,
): ResolvedDailyRange {
  if ('preset' in input) {
    const timestamp = typeof referenceTimestamp === 'number' && Number.isFinite(referenceTimestamp) ? referenceTimestamp : Date.now();
    const anchor = input.anchorDate ? parseYMD(input.anchorDate) : referenceCivilDateAt(timestamp);
    if (input.preset === 'week') {
      const dates = Array.from({ length: 7 }, (_, i) => addCivilDays(anchor, i));
      return {
        startDate: formatYMD(dates[0]),
        endDate: formatYMD(dates[dates.length - 1]),
        daysCount: dates.length,
        label: `整周流日（${formatYMD(dates[0])} 至 ${formatYMD(dates[6])}，共7天）`,
        dates,
        ...(!input.anchorDate ? { anchorDate: formatYMD(anchor) } : {}),
      };
    }
    // preset === 'month'
    const year = input.year ?? anchor.year;
    const month = input.month ?? anchor.month;
    if (!Number.isInteger(year) || year < 1 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw inputError(`无效的整月流日参数：${year}年${month}月`);
    }
    const lastDay = addCivilDays({ year, month: month + 1, day: 1 }, -1).day;
    const dates = Array.from({ length: lastDay }, (_, i) => ({ year, month, day: i + 1 }));
    return {
      startDate: formatYMD(dates[0]),
      endDate: formatYMD(dates[dates.length - 1]),
      daysCount: dates.length,
      label: `整月流日（${year}年${month}月，共${lastDay}天）`,
      dates,
      ...(!input.anchorDate && (input.year === undefined || input.month === undefined) ? { anchorDate: formatYMD(anchor) } : {}),
    };
  }

  const start = parseYMD(input.startDate);
  const end = parseYMD(input.endDate);
  const diff = Math.round(
    (civilDateTimeToUtcTimestamp(end, 0) - civilDateTimeToUtcTimestamp(start, 0)) /
      86_400_000,
  );
  if (diff < 0) {
    throw inputError(`流日区间结束日期（${input.endDate}）不能早于开始日期（${input.startDate}）`);
  }
  if (diff + 1 > MAX_RANGE_DAYS) {
    throw inputError(`单次手动区间流日最多支持 ${MAX_RANGE_DAYS} 天（当前请求 ${diff + 1} 天）`);
  }
  const dates = Array.from({ length: diff + 1 }, (_, i) => addCivilDays(start, i));
  return {
    startDate: input.startDate,
    endDate: input.endDate,
    daysCount: dates.length,
    label: `指定区间流日（${input.startDate} 至 ${input.endDate}，共${dates.length}天）`,
    dates,
  };
}

function dailyRows(tokens: string[], size: number): string[] {
  const rows: string[] = [];
  for (let i = 0; i < tokens.length; i += size) rows.push(tokens.slice(i, i + size).join('｜'));
  return rows;
}

type DailyPillars = { day: { zhi: string }; month: { zhi: string } };

type DailyRules = Pick<BaziRules, 'ziHourMode' | 'nightZiStemMode'>;

export function baziDaySegments(date: TargetDate, rules?: DailyRules, validFrom = -Infinity, validTo = Infinity) {
  const start = civilDateTimeToUtcTimestamp({ year: date.year, month: date.month, day: date.day }, BEIJING_TIMEZONE_HOURS);
  const end = start + 86_400_000, lateZi = start + 23 * 3600_000;
  const cuts = rules?.ziHourMode === 'split-zi' ? [validFrom, validTo] : [validFrom, validTo, lateZi];
  const civil = getExactDayGanZhi(date.year, date.month, date.day);
  return splitTimeWindow({ startTimestamp: start, endTimestamp: end }, cuts).map(part => ({
    ...part,
    covered: part.startTimestamp >= validFrom && part.startTimestamp < validTo,
    ganZhi: baziDayHourFromCivilDay(civil, part.startTimestamp >= lateZi ? 23 : 0, rules).day,
    span: part.startTimestamp === start && part.endTimestamp === end ? '' : formatBeijingInterval(part),
  }));
}

export function baziDayClashes(gz: string, pillars: readonly DailyPillars[]) {
  const clashes = new Set(pillars.map(({ day, month }) => {
    const clashDay = isLiuchong(gz[1], day.zhi);
    const clashMonth = isLiuchong(gz[1], month.zhi);
    return clashDay && clashMonth ? '冲月日支' : clashDay ? '冲日支' : clashMonth ? '冲月支' : '不冲';
  }));
  return clashes.size > 1 ? `${gz}(候选分歧：${[...clashes].join('/')})` : clashes.has('不冲') ? gz : `${gz}(${[...clashes].join('')})`;
}

export function baziDailyToken(date: TargetDate, pillars: readonly DailyPillars[], validFrom?: number, rules?: DailyRules) {
  return baziDaySegments(date, rules, validFrom).map(({ covered, span, ganZhi }) => {
    if (validFrom === undefined || !Number.isFinite(validFrom)) return `${span}${ganZhi}(仅列历法)`;
    return span + (covered ? baziDayClashes(ganZhi, pillars) : `${ganZhi}(出生未确认，仅列历法)`);
  }).join('、');
}

/** 压平渲染八字手动区间流日（不写逐日喜忌，仅标干支与月日支六冲） */
export function formatBaziDailyRangeBlock(
  resolved: ResolvedDailyRange,
  pillars: readonly DailyPillars[],
  validFrom: number,
  rules?: DailyRules,
): string {
  const tokens = resolved.dates.map(d => `${d.month}/${d.day}${baziDailyToken(d, pillars, validFrom, rules)}`);
  return ['【手动区间流日一览】', resolved.label, '按北京时间及原盘子时法分段，含起不含止，仅在已确定出生后比对月日支。', ...dailyRows(tokens, 4)].join('\n');
}

export interface ZiweiDailySegment {
  startTimestamp: number;
  endTimestamp: number;
  span: string;
  index: number;
  ganZhi: string;
  natalPalaceName: string;
  jiStar: string;
}

export function ziweiDailyText(part: ZiweiDailySegment) {
  return `${part.span}${part.ganZhi}(${part.natalPalaceName}·忌${part.jiStar})`;
}

export function formatZiweiDailyRangeBlock(resolved: ResolvedDailyRange, segments: readonly ZiweiDailySegment[][]): string {
  const tokens = resolved.dates.map((date, index) => {
    const rows = segments[index];
    const day = `${date.month}/${date.day}`;
    return rows?.length ? `${day}：${rows.map(ziweiDailyText).join('、')}` : `${day}(无有效区间)`;
  });
  return ['【手动区间流日一览】', resolved.label, '按出生地民用日期，依原盘换日、换月和出生下界分段定位流日命宫与化忌。', ...dailyRows(tokens, 3)].join('\n');
}
