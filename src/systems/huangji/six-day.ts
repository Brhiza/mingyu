import { inputError } from '../../core/domain-error-base';
import tables from './data/six-day-data.json';
// Six-day mapping with explicit epoch or proportional winter-solstice years.
import { getSolarTermBoundary } from '../calendar';
import { BEIJING_TIMEZONE_HOURS, createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, resolveCivilDateThreshold, resolveCivilTime } from '../shared/civil-time';
import { HUANGJI_CIRCLE_HEXAGRAMS } from './standard';
import { summarizeHexagram, getHexagramByShortName } from './hexagram';
import { resolveWinterSolsticeAnchors } from './six-day-solstice';
import { changeLine, fourHourRange, resolveCalendar } from './datetime';
import {
  HUANGJI_SIX_DAY_CALENDAR_MODEL, HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
  type HuangjiSixDayCycleInput, type HuangjiSixDayCycleResult,
  type HuangjiSixDayDateInput, type HuangjiSixDayDateResult, type HuangjiSixDayExplicitDateInput,
  type HuangjiSixDayExplicitDateResult, type HuangjiSixDayProportionalDateInput, type HuangjiSixDayProportionalDateResult,
} from './six-day-types';
import {
  assertSixDayMillisecond, buildCivilSnapshot, formatLocalDateTime, resolveExplicitEpoch,
  unsupportedCalendar, zonedDateTime,
} from './six-day-civil';
import { renderNote } from '../school-algorithms/shared';

export {
  HUANGJI_SIX_DAY_CALENDAR_MODEL, HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
  type HuangjiSixDayCalendarModel, type HuangjiSixDayCycleInput, type HuangjiSixDayCycleResult,
  type HuangjiSixDayDateInput, type HuangjiSixDayDateResult, type HuangjiSixDayExplicitDateInput,
  type HuangjiSixDayExplicitDateResult, type HuangjiSixDayProportionalDateInput, type HuangjiSixDayProportionalDateResult,
} from './six-day-types';
export { parseHuangjiSixDayDateTime } from './six-day-civil';

const HUANGJI_SOLAR_TERM_TIMEZONE = BEIJING_TIMEZONE_HOURS;
const HUANGJI_LOGICAL_DAYS = 360;
const MILLISECONDS_PER_DAY = 86400000;

function describeCycle(model: 'explicit' | 'proportional', clockNote: string, facts: Record<string, unknown>) {
  return {
    calculationChain: [clockNote, ...tables.calculationChain[model].map((template) => renderNote(template, facts))],
    sources: tables.HUANGJI_SIX_DAY_SOURCES.map((source) => ({ ...source })),
    limitations: [...tables.limitations[model]],
  };
}

/** 《皇极经世书绪言》卷一的三百六十日坐标；起点由调用者另行校定。 */
export function calculateHuangjiSixDayCycle(
  input: HuangjiSixDayCycleInput,
): HuangjiSixDayCycleResult {
  if (!input || !Number.isInteger(input.elapsedDays) || input.elapsedDays < 0 || input.elapsedDays >= HUANGJI_LOGICAL_DAYS) {
    throw inputError('六日逐爻已经过日数必须为0至359的整数。', 'huangji.elapsedDays');
  }
  if (!Number.isInteger(input.hour) || input.hour < 0 || input.hour > 23) throw inputError('六日逐爻小时必须为0至23的整数。', 'huangji.hour');
  const jingIndex = Math.floor(input.elapsedDays / 6);
  const dayLine = (input.elapsedDays % 6) + 1;
  const hourLine = Math.floor(input.hour / 4) + 1;
  const jing = summarizeHexagram(getHexagramByShortName(HUANGJI_CIRCLE_HEXAGRAMS[jingIndex]));
  const daily = changeLine(jing, dayLine);
  return {
    model: '书绪言六日逐爻',
    elapsedDays: input.elapsedDays,
    hour: input.hour,
    dayOfCycle: input.elapsedDays + 1,
    jingIndex: jingIndex + 1,
    dayLine,
    hourLine,
    hourRange: fourHourRange(hourLine),
    hexagrams: { jing, daily, hourly: changeLine(daily, hourLine) },
  };
}

function mapSolarYearToLogicalDay(
  actualElapsedMilliseconds: number,
  yearLengthMilliseconds: number,
) {
  if (
    !Number.isFinite(actualElapsedMilliseconds) ||
    actualElapsedMilliseconds < 0 ||
    !Number.isFinite(yearLengthMilliseconds) ||
    yearLengthMilliseconds <= 0
  ) {
    throw inputError('六日逐爻公历时间不在冬至子半至下一冬至子半的单年范围内。', 'huangji.dateTime');
  }
  // 冬至发生在当地日子半之后时，冬至当地日期的子半会先于真实节气。
  // 该日期的节气前尾段仍归上一冬至岁周，逻辑位置在上一岁周末端封顶。
  const boundedElapsedMilliseconds = Math.min(
    actualElapsedMilliseconds,
    yearLengthMilliseconds - 1,
  );
  // 单岁毫秒数乘 360 仍为安全整数。先取整商及余数，避免先除后减在岁末消去日内尾数。
  const numerator = boundedElapsedMilliseconds * HUANGJI_LOGICAL_DAYS;
  const remainder = numerator % yearLengthMilliseconds;
  return {
    logicalPosition: numerator / yearLengthMilliseconds,
    logicalElapsedDays: (numerator - remainder) / yearLengthMilliseconds,
    logicalDayFraction: remainder / yearLengthMilliseconds,
    endpointClamped: actualElapsedMilliseconds >= yearLengthMilliseconds,
  };
}

function formatAtTargetZone(utc: number, fallbackOffsetHours: number, timeZoneId?: string): string {
  const offset = timeZoneId ? createTimezoneOffsetReader(timeZoneId)(utc) : fallbackOffsetHours;
  return formatLocalDateTime(getCivilDateTimeAtFixedOffset(new Date(utc), offset), 0, offset).replace('T', ' ');
}

function resolveNextCivilDayUtc(target: ReturnType<typeof resolveCivilTime>, targetTimestamp: number, millisecond: number): number {
  if (!target.timeZoneId) {
    const msIntoDay = (target.localTime.hour * 3600 + target.localTime.minute * 60 + target.localTime.second) * 1000 + millisecond;
    return targetTimestamp + (86_400_000 - msIntoDay);
  }
  const nextCal = new Date(Date.UTC(target.localTime.year, target.localTime.month - 1, target.localTime.day + 1));
  return resolveCivilDateThreshold({
    year: nextCal.getUTCFullYear(),
    month: nextCal.getUTCMonth() + 1,
    day: nextCal.getUTCDate(),
    timeZoneId: target.timeZoneId,
  }).firstStartUtcMs;
}

function resolveNextHourLineUtc(target: ReturnType<typeof resolveCivilTime>, targetTimestamp: number, millisecond: number): number {
  const nextHour = (Math.floor(target.localTime.hour / 4) + 1) * 4;
  if (!target.timeZoneId) {
    const msIntoBlock = ((target.localTime.hour % 4) * 3600 + target.localTime.minute * 60 + target.localTime.second) * 1000 + millisecond;
    return targetTimestamp + (4 * 3_600_000 - msIntoBlock);
  }
  if (nextHour >= 24) return resolveNextCivilDayUtc(target, targetTimestamp, millisecond);
  const read = createTimezoneOffsetReader(target.timeZoneId);
  const targetWallUtc = Date.UTC(target.localTime.year, target.localTime.month - 1, target.localTime.day, nextHour, 0, 0, 0);
  let guess = targetWallUtc - Math.round(target.timezone * 3_600_000);
  for (let i = 0; i < 3; i++) {
    guess = targetWallUtc - Math.round(read(guess) * 3_600_000);
  }
  return guess > targetTimestamp ? guess : targetTimestamp + (4 * 3_600_000 - (((target.localTime.hour % 4) * 3600 + target.localTime.minute * 60 + target.localTime.second) * 1000 + millisecond));
}

/** 从经校定历元与当地公历时间直接适配书绪言六日逐爻坐标。 */
function calculateHuangjiSixDayCycleFromExplicitDate(
  input: HuangjiSixDayExplicitDateInput
): HuangjiSixDayExplicitDateResult {
  const millisecond = assertSixDayMillisecond(input.millisecond);
  const { target, epoch, targetTimestamp, epochTimestamp, actualElapsedDays } = resolveExplicitEpoch(input, millisecond);
  const actualElapsedSeconds = Math.floor((targetTimestamp - epochTimestamp) / 1000);
  const cycle = calculateHuangjiSixDayCycle({ elapsedDays: actualElapsedDays, hour: target.localTime.hour });
  const { civilTime, clockNote } = buildCivilSnapshot(target, millisecond);
  const epochTime = zonedDateTime(epoch, 0);
  const beijingYear = getCivilDateTimeAtFixedOffset(new Date(targetTimestamp), HUANGJI_SOLAR_TERM_TIMEZONE).year;
  const lowerBound = getSolarTermBoundary(1, 1).utcTimestamp;
  if (beijingYear < 1 || (beijingYear === 1 && targetTimestamp < lowerBound)) {
    throw inputError('六日逐爻显式历元模型的北京时间年标缺少前冬至锚（历表下界）。', 'huangji.dateTime');
  }
  if (beijingYear > 9999) throw inputError('六日逐爻显式历元模型的北京时间年标缺少后冬至锚（历表上界）。', 'huangji.dateTime');
  const nextHourLineUtc = resolveNextHourLineUtc(target, targetTimestamp, millisecond);
  const nextDayLineUtc = resolveNextCivilDayUtc(target, targetTimestamp, millisecond);
  const calendar: HuangjiSixDayExplicitDateResult['calendar'] = {
    model: HUANGJI_SIX_DAY_CALENDAR_MODEL,
    mapping: 'explicit-epoch-civil-days',
    targetYear: resolveCalendar(new Date(targetTimestamp)).forecastYear,
    actualElapsedDays,
    actualElapsedSeconds,
    logicalElapsedDays: actualElapsedDays,
    logicalDayFraction: 0,
    coordinateSpanDays: HUANGJI_LOGICAL_DAYS,
    cycleDay: cycle.dayOfCycle,
    nextSwitches: {
      nextHourLineAt: formatAtTargetZone(nextHourLineUtc, target.timezone, target.timeZoneId),
      nextDayLineAt: formatAtTargetZone(nextDayLineUtc, target.timezone, target.timeZoneId),
      nextDayLineKind: 'civil',
    },
  };
  return {
    ...cycle,
    model: '书绪言六日逐爻·显式历元',
    civilTime,
    anchor: { kind: 'explicit-epoch', ...epochTime, dayBoundary: '当地子半' },
    calendar,
    ...describeCycle('explicit', clockNote, {
      epochDateTime: epochTime.dateTime,
      ...cycle, ...calendar,
      hourly: cycle.hexagrams.hourly.shortName,
    }),
  };
}

/**
 * 以实际冬至岁周承载“六日七分”的现代公历比例换算。
 *
 * 节气瞬时用于决定所属冬至岁周；该冬至所在地点的当地公历日首点作为
 * 现代换算起点，至下一冬至当地公历日首点的真实 UTC 间隔等分为360个逻辑日。
 */
function calculateHuangjiSixDayCycleFromProportionalDate(
  input: HuangjiSixDayProportionalDateInput
): HuangjiSixDayProportionalDateResult {
  const millisecond = assertSixDayMillisecond(input.millisecond);
  const target = resolveCivilTime(input);
  const targetTimestamp = target.utcTimestamp + millisecond;
  const { anchor, nextAnchor } = resolveWinterSolsticeAnchors(target, targetTimestamp);
  const yearLengthMilliseconds = nextAnchor.dayStart.utcTimestamp - anchor.dayStart.utcTimestamp;
  const actualElapsedMilliseconds = targetTimestamp - anchor.dayStart.utcTimestamp;
  const actualElapsedDays = Math.floor(actualElapsedMilliseconds / MILLISECONDS_PER_DAY);
  const actualElapsedSeconds = Math.floor(actualElapsedMilliseconds / 1000);
  const mapped = mapSolarYearToLogicalDay(actualElapsedMilliseconds, yearLengthMilliseconds);
  // 冬至子半起地雷复（逻辑日 0）；冬至当天的日干支仅作历法背景保留，不偏移三百六十日卦气圈。
  const cycleElapsedDays = mapped.logicalElapsedDays;
  const cycle = calculateHuangjiSixDayCycle({ elapsedDays: cycleElapsedDays, hour: target.localTime.hour });
  const cardinalSeasons = tables.cardinalSeasons as HuangjiSixDayProportionalDateResult['calendar']['cardinalSeason'][];
  const cardinalIndex = Math.floor(mapped.logicalElapsedDays / 90);
  const { civilTime, clockNote } = buildCivilSnapshot(target, millisecond);
  const anchorDateTime = formatLocalDateTime(anchor.civilTime, 0, HUANGJI_SOLAR_TERM_TIMEZONE);
  const anchorLocalDateTime = formatLocalDateTime(anchor.localTermTime, 0, anchor.localTermTimezone);
  const anchorDayStartDateTime = formatLocalDateTime(anchor.dayStart.localTime, 0, anchor.dayStart.timezone);
  const nextHourLineUtc = resolveNextHourLineUtc(target, targetTimestamp, millisecond);
  const nextLogicalDayUtc = mapped.endpointClamped
    ? nextAnchor.utcTimestamp
    : Math.ceil(anchor.dayStart.utcTimestamp + ((mapped.logicalElapsedDays + 1) * yearLengthMilliseconds) / HUANGJI_LOGICAL_DAYS);
  const calendar: HuangjiSixDayProportionalDateResult['calendar'] = {
    model: HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
    mapping: 'winter-solstice-proportional-360',
    targetYear: anchor.termYear,
    actualElapsedDays,
    actualElapsedMilliseconds,
    actualElapsedSeconds,
    ...mapped,
    coordinateSpanDays: HUANGJI_LOGICAL_DAYS,
    yearLengthDays: yearLengthMilliseconds / MILLISECONDS_PER_DAY,
    yearLengthMilliseconds,
    yearLengthSeconds: yearLengthMilliseconds / 1000,
    logicalDayLengthSeconds: yearLengthMilliseconds / 1000 / HUANGJI_LOGICAL_DAYS,
    cycleDay: cycle.dayOfCycle,
    cardinalSeason: cardinalSeasons[Math.min(cardinalIndex, cardinalSeasons.length - 1)],
    cardinalDay: (mapped.logicalElapsedDays % 90) + 1,
    nextSwitches: {
      nextHourLineAt: formatAtTargetZone(nextHourLineUtc, target.timezone, target.timeZoneId),
      nextDayLineAt: formatAtTargetZone(nextLogicalDayUtc, target.timezone, target.timeZoneId),
      nextDayLineKind: 'proportional',
    },
  };
  return {
    ...cycle,
    model: '书绪言六日逐爻·现代冬至岁周换算',
    civilTime,
    anchor: {
      kind: 'winter-solstice-civil-midnight',
      term: '冬至',
      winterSolsticeGregorianYear: anchor.civilTime.year,
      dateTime: anchorDateTime,
      utcDateTime: anchor.utcDateTime,
      timezone: HUANGJI_SOLAR_TERM_TIMEZONE,
      localDateTime: anchorLocalDateTime,
      localTimezone: anchor.localTermTimezone,
      dayStartDateTime: anchorDayStartDateTime,
      dayStartUtcDateTime: anchor.dayStart.utcDateTime,
      dayStartTimezone: anchor.dayStart.timezone,
      dayGanZhi: anchor.dayGanZhi,
      dayIndex: anchor.dayIndex,
      dayBoundary: anchor.dayBoundary,
    },
    calendar,
    ...describeCycle('proportional', clockNote, {
      anchorDateTime,
      termYear: anchor.termYear,
      anchorLocalDateTime,
      anchorDayStartDateTime,
      dayBoundary: anchor.dayBoundary === '当地子半' ? '子半' : '首个实际时刻',
      yearLengthDays: (yearLengthMilliseconds / MILLISECONDS_PER_DAY).toFixed(6),
      yearLengthMilliseconds, actualElapsedSeconds, actualElapsedDays,
      logicalPosition: mapped.logicalPosition.toFixed(9),
      logicalDay: mapped.logicalElapsedDays + 1,
      logicalDayFraction: mapped.logicalDayFraction.toFixed(9),
      dayGanZhi: anchor.dayGanZhi,
      dayOfCycle: cycle.dayOfCycle,
      hourRange: cycle.hourRange,
    }),
  };
}

/** 从带时区的真实公历时间定位六日逐爻坐标；两种模型共用此入口。 */
export function calculateHuangjiSixDayCycleFromDate(
  input: HuangjiSixDayDateInput,
): HuangjiSixDayDateResult {
  if (!input || typeof input !== 'object') throw inputError('六日逐爻公历输入不能为空。', 'huangji');
  if (input.calendarModel === HUANGJI_SIX_DAY_CALENDAR_MODEL) {
    return calculateHuangjiSixDayCycleFromExplicitDate(input);
  }
  if (input.calendarModel === HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL) {
    return calculateHuangjiSixDayCycleFromProportionalDate(input);
  }
  throw unsupportedCalendar();
}
