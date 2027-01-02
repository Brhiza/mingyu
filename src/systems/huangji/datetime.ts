import { inputError } from '../../core/domain-error-base';
import tables from './data/calendar-data.json';
// Beijing-time annual, monthly, daily and hourly hexagrams.
import { getUtcDateTimeParts, BEIJING_TIMEZONE_HOURS, HOUR_MS, type CivilDateTimeParts } from '../shared/fixed-offset-time';
import { EARTHLY_BRANCHES, getSolarTermBoundaries } from '../calendar';
import { NEXT_AFTER_CARDINAL, getHexagramByShortName, summarizeHexagram, assertHexagramLine, flipHexagramLine } from './hexagram';
import { HUANGJI_CIRCLE_HEXAGRAMS, getCircleHexagramIndex, calculateStandardHuangjiForecast, type HuangjiHexagramSummary } from './standard';
const MILLISECONDS_PER_DAY = 86_400_000;

export interface HuangjiDerivedHexagram extends HuangjiHexagramSummary {
  derivedFrom?: string;
  changedLine?: number;
  changedLineText?: string;
  sequenceOffset?: number;
  sequenceStart?: string;
}

export interface HuangjiDateTimeForecast {
  model: '经纬卦年月日时推衍';
  civilTime: CivilDateTimeParts & {
    dateTime: string;
    /** 真太阳时起盘时，用于确定节气的实际占时。 */
    termReferenceDateTime?: string;
    timezone: '北京时间（UTC+8）';
  };
  calendar: {
    forecastYear: number;
    activeSolarTerm: string;
    actualDayInSolarTerm: number;
    mappedDayInSolarTerm: number;
    monthIndex: number;
    monthBranch: string;
    dayOfMonth: number;
    dayOfYear: number;
    hourSegment: number;
    hourRange: string;
    nextSwitches?: {
      nextHourJingAt: string;
      nextDailyAt?: string;
      nextXunWeiAt?: string;
      nextMonthJingAt?: string;
      nextSolarTermName?: string;
      nextSolarTermAt?: string;
    };
  };
  hexagrams: {
    annual: HuangjiHexagramSummary & { year: number; ganzhi: string };
    monthJing: HuangjiDerivedHexagram;
    xunWei: HuangjiDerivedHexagram;
    daily: HuangjiDerivedHexagram;
    hourJing: HuangjiDerivedHexagram;
  };
  calculationChain: string[];
  sources: Array<{ title: string; scope: string }>;
  limitations: string[];
}

export function changeLine(source: HuangjiHexagramSummary, line: number): HuangjiDerivedHexagram {
  assertHexagramLine(line);
  const sourceHexagram = getHexagramByShortName(source.shortName);
  const changedLineText = sourceHexagram.yaoCi?.[line - 1];
  return {
    ...summarizeHexagram(flipHexagramLine(sourceHexagram, line)),
    derivedFrom: source.shortName,
    changedLine: line,
    ...(changedLineText ? { changedLineText } : {}),
  };
}

function getCircleStartIndex(source: HuangjiHexagramSummary): number {
  const normalizedName = NEXT_AFTER_CARDINAL[source.shortName] || source.shortName;
  const index = getCircleHexagramIndex(normalizedName);
  if (index < 0) throw new Error(`先天六十卦序缺少${source.shortName}卦。`);
  return index;
}

function advanceInCircle(source: HuangjiHexagramSummary, offset: number): HuangjiDerivedHexagram {
  if (!Number.isInteger(offset) || offset < 0 || offset >= 60) throw new Error('皇极六十卦序偏移必须介于0至59。');
  const startIndex = getCircleStartIndex(source);
  const sequenceStart = HUANGJI_CIRCLE_HEXAGRAMS[startIndex];
  const targetName = HUANGJI_CIRCLE_HEXAGRAMS[(startIndex + offset) % 60];
  return {
    ...summarizeHexagram(getHexagramByShortName(targetName)),
    derivedFrom: source.shortName,
    sequenceOffset: offset,
    sequenceStart,
  };
}

export function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function fourHourRange(segment: number) {
  return `${pad((segment - 1) * 4)}:00—${pad(segment * 4)}:00`;
}

function getBeijingDate(date: Date): Date {
  return new Date(date.getTime() + BEIJING_TIMEZONE_HOURS * HOUR_MS);
}

function formatBeijingDateTime(beijing: Date): string {
  const { year, month, day, hour, minute, second } = getUtcDateTimeParts(beijing);
  const millisecond = beijing.getUTCMilliseconds();
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}${millisecond ? `.${String(millisecond).padStart(3, '0')}` : ''}`;
}

export function resolveCalendar(
  date: Date,
  termReferenceDate: Date = date,
): HuangjiDateTimeForecast['civilTime'] & HuangjiDateTimeForecast['calendar'] {
  const beijing = getBeijingDate(date);
  const parts = getUtcDateTimeParts(beijing);
  const { year, hour } = parts;
  const targetTimestamp = termReferenceDate.getTime();
  const active = getSolarTermBoundaries(targetTimestamp).active;
  const activeTerm = active && {
    year: active.term.getYear(),
    index: active.term.getIndex(),
    name: active.term.getName(),
    utcTimestamp: active.utcTimestamp,
  };
  const referenceYear = getUtcDateTimeParts(getBeijingDate(termReferenceDate)).year;
  if (!activeTerm || (activeTerm.year === 1 && activeTerm.index === 0)) {
    if (year <= 1 || referenceYear <= 1) {
      throw inputError('历表仅支持公元 1 年小寒起（0001-01-06 前的跨年冬至段受历表下界限制暂不支持）。', 'huangji.date');
    }
    throw inputError('无法定位起盘时间所属的皇极节气（可能超出历表支持范围）。', 'huangji.date');
  }

  const actualDayInSolarTerm =
    Math.floor((targetTimestamp - activeTerm.utcTimestamp) / MILLISECONDS_PER_DAY) + 1;
  const mappedDayInSolarTerm = Math.max(1, Math.min(actualDayInSolarTerm, 15));
  const dayOfYear = activeTerm.index * 15 + mappedDayInSolarTerm;
  const monthIndex = Math.floor((dayOfYear - 1) / 30) + 1;
  const dayOfMonth = ((dayOfYear - 1) % 30) + 1;
  const hourSegment = Math.floor(hour / 4) + 1;

  return {
    dateTime: formatBeijingDateTime(beijing),
    timezone: '北京时间（UTC+8）',
    ...parts,
    forecastYear: activeTerm.year,
    activeSolarTerm: activeTerm.name,
    actualDayInSolarTerm,
    mappedDayInSolarTerm,
    monthIndex,
    monthBranch: EARTHLY_BRANCHES[monthIndex - 1],
    dayOfMonth,
    dayOfYear,
    hourSegment,
    hourRange: fourHourRange(hourSegment),
  };
}

export function calculateHuangjiDateTimeForecast(
  date: Date,
  termReferenceDate?: Date,
): HuangjiDateTimeForecast {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw inputError('皇极经世年月日时起盘时间不是有效日期。', 'huangji.date');
  if (
    termReferenceDate !== undefined &&
    (!(termReferenceDate instanceof Date) || Number.isNaN(termReferenceDate.getTime()))
  ) {
    throw inputError('皇极经世实际占时不是有效日期。', 'huangji.date');
  }

  const resolved = resolveCalendar(date, termReferenceDate);
  const referenceDateTime = termReferenceDate
    ? formatBeijingDateTime(getBeijingDate(termReferenceDate))
    : undefined;
  const { dateTime, timezone, year, month, day, hour, minute, second, ...calendar } = resolved;
  const annual = calculateStandardHuangjiForecast(calendar.forecastYear).hexagrams.annual;
  const dayIndex = resolved.dayOfYear - 1;
  const monthJingLine = Math.floor(dayIndex / 60) + 1;
  const monthJing = changeLine(annual, monthJingLine);
  const dayInJing = dayIndex % 60;
  const xunWeiLine = Math.floor(dayInJing / 10) + 1;
  const xunWei = changeLine(monthJing, xunWeiLine);
  const daily = advanceInCircle(monthJing, dayInJing);
  const hourJing = changeLine(daily, resolved.hourSegment);
  const nextSwitches = (() => {
    const beijing = getBeijingDate(date);
    const msIntoBlock = ((hour % 4) * 3600 + minute * 60 + second) * 1000 + beijing.getUTCMilliseconds();
    const nextHourJingAt = formatBeijingDateTime(getBeijingDate(new Date(date.getTime() + (4 * HOUR_MS - msIntoBlock))));
    const refTs = (termReferenceDate ?? date).getTime();
    const bounds = getSolarTermBoundaries(refTs);
    const active = bounds.active;
    const nextTerm = bounds.next;
    const fmtUtc = (ts?: number) => ts !== undefined ? formatBeijingDateTime(getBeijingDate(new Date(ts))) : undefined;
    const resolveTargetDayUtc = (targetDayIndex: number) => {
      if (!active) return undefined;
      const wrappedIndex = targetDayIndex % 360;
      const targetTermIndex = Math.floor(wrappedIndex / 15);
      const targetDayInTerm = (wrappedIndex % 15) + 1;
      let cursor = active;
      for (let step = 0; step < 6; step++) {
        if (cursor.term.getIndex() === targetTermIndex && (targetDayIndex < 360 || step > 0)) {
          const termNext = getSolarTermBoundaries(cursor.utcTimestamp + 1000).next;
          const raw = cursor.utcTimestamp + (targetDayInTerm - 1) * MILLISECONDS_PER_DAY;
          return fmtUtc(termNext && raw >= termNext.utcTimestamp ? termNext.utcTimestamp : raw);
        }
        const upcoming = getSolarTermBoundaries(cursor.utcTimestamp + 1000).next;
        if (!upcoming) return undefined;
        cursor = upcoming;
      }
      return undefined;
    };
    const nextDailyTs = active
      ? (resolved.actualDayInSolarTerm < 15
          ? (() => {
              const raw = active.utcTimestamp + resolved.actualDayInSolarTerm * MILLISECONDS_PER_DAY;
              return nextTerm && raw >= nextTerm.utcTimestamp ? nextTerm.utcTimestamp : raw;
            })()
          : nextTerm?.utcTimestamp)
      : undefined;
    const nextXunWeiDayIndex = (Math.floor(dayInJing / 10) + 1) * 10 + Math.floor(dayIndex / 60) * 60;
    const nextMonthJingDayIndex = (Math.floor(dayIndex / 60) + 1) * 60;
    return {
      nextHourJingAt,
      ...(nextDailyTs !== undefined ? { nextDailyAt: fmtUtc(nextDailyTs) } : {}),
      ...(resolveTargetDayUtc(nextXunWeiDayIndex) ? { nextXunWeiAt: resolveTargetDayUtc(nextXunWeiDayIndex) } : {}),
      ...(resolveTargetDayUtc(nextMonthJingDayIndex) ? { nextMonthJingAt: resolveTargetDayUtc(nextMonthJingDayIndex) } : {}),
      ...(nextTerm ? { nextSolarTermName: nextTerm.term.getName(), nextSolarTermAt: fmtUtc(nextTerm.utcTimestamp) } : {}),
    };
  })();

  return {
    model: '经纬卦年月日时推衍',
    civilTime: {
      dateTime, ...(referenceDateTime ? { termReferenceDateTime: referenceDateTime } : {}),
      timezone, year, month, day, hour, minute, second,
    },
    calendar: { ...calendar, nextSwitches },
    hexagrams: { annual, monthJing, xunWei, daily, hourJing },
    calculationChain: [
      `${resolved.dateTime}按${referenceDateTime ? `真太阳时钟表起盘，节气参照实际占时${referenceDateTime}` : '北京时间起盘'}，定位于${resolved.activeSolarTerm}后第${resolved.actualDayInSolarTerm}日，对应皇极${resolved.monthBranch}月第${resolved.dayOfMonth}日`,
      `${annual.shortName}值年卦第${monthJingLine}爻变为${monthJing.shortName}月经卦，统${monthJingLine * 2 - 1}至${monthJingLine * 2}月`,
      `${monthJing.shortName}月经卦第${xunWeiLine}爻变为${xunWei.shortName}旬纬卦，日卦再由月经卦顺行六十卦序第${dayInJing + 1}位得${daily.shortName}卦`,
      `${daily.shortName}日卦第${resolved.hourSegment}爻变为${hourJing.shortName}时经卦，对应${resolved.hourRange}`,
    ],
    sources: tables.dateTimeSources.map((source) => ({ ...source })),
    limitations: [...tables.dateTimeLimitations],
  };
}
