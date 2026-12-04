import {
  assertFixedTimezoneHours, createUtcTimestamp, formatCivilDateTime, formatFixedTimezoneOffset,
  resolveCivilTime, type CivilDateTimeParts,
} from '../shared/civil-time';
import {
  HUANGJI_SIX_DAY_CALENDAR_MODEL, HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
  type HuangjiSixDayCalendarModel, type HuangjiSixDayDateInput, type HuangjiSixDayExplicitDateInput,
  type ZonedDateTime,
} from './six-day-types';

const MILLISECONDS_PER_DAY = 86_400_000;

export function assertSixDayMillisecond(value: number | undefined): number {
  const millisecond = value ?? 0;
  if (!Number.isInteger(millisecond) || millisecond < 0 || millisecond > 999) throw new Error('六日逐爻毫秒必须为0至999的整数。');
  return millisecond;
}

function parseSixDayTimezoneOffset(value: string): number {
  if (value === 'Z') return 0;
  const sign = value.startsWith('-') ? -1 : 1;
  // The surrounding ISO pattern has already checked that each field is two digits.
  const [hours, minutes, seconds = 0] = value.slice(1).split(':').map(Number);
  if (minutes > 59 || seconds > 59) throw new Error('六日逐爻公历时间的时区偏移无效。');
  const offset = sign * (hours + minutes / 60 + seconds / 3600);
  assertFixedTimezoneHours(offset, '六日逐爻公历时间的 timezone');
  return offset;
}

type ParsedSixDayDateTime = CivilDateTimeParts & {
  millisecond: number;
  embeddedTimezone?: number;
};

const SIX_DAY_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2}(?::\d{2})?)?$/u;

function parseSixDayDateTimeParts(value: string, label: string): ParsedSixDayDateTime {
  if (typeof value !== 'string') throw new Error(`${label}必须是 ISO 8601 字符串。`);
  const match = SIX_DAY_DATETIME.exec(value);
  if (!match) {
    throw new Error(`${label}必须为 YYYY-MM-DDTHH:mm[:ss[.SSS]]，并明确提供时区偏移或 timeZoneId。`);
  }
  const [, year, month, day, hour, minute, second = '0', fraction = '', offset] = match;
  return {
    year: Number(year), month: Number(month), day: Number(day),
    hour: Number(hour), minute: Number(minute), second: Number(second),
    millisecond: Number(fraction.padEnd(3, '0')),
    ...(offset ? { embeddedTimezone: parseSixDayTimezoneOffset(offset) } : {}),
  };
}

function resolveParsedTimezone(
  targetTimezone: number | undefined,
  timezone: number | undefined,
  timeZoneId: string | undefined,
  epoch?: ParsedSixDayDateTime,
) {
  if (timezone !== undefined) assertFixedTimezoneHours(timezone, '六日逐爻公历时间的 timezone');
  const sameOffset = (offset: number | undefined, expected: number | undefined) =>
    offset === undefined || offset === expected;
  if (timeZoneId !== undefined) {
    if (timezone !== undefined && !sameOffset(targetTimezone, timezone)) {
      throw new Error(epoch
        ? 'sixDayDateTime 的时区偏移与 timezone 不一致。'
        : '六日逐爻公历时间内的时区偏移与 timezone 不一致。');
    }
    return timezone ?? targetTimezone;
  }
  const inferred = timezone ?? targetTimezone ?? epoch?.embeddedTimezone;
  if (inferred === undefined) throw new Error('timezone 与 timeZoneId 至少需要提供一项。');
  if (!sameOffset(targetTimezone, inferred) || !sameOffset(epoch?.embeddedTimezone, inferred)) {
    throw new Error(epoch
      ? 'sixDayDateTime 与 sixDayEpochDateTime 的时区偏移必须一致。'
      : '六日逐爻公历时间内的时区偏移与 timezone 不一致。');
  }
  return inferred;
}

function assertMidnight({ hour, minute, second, millisecond }: ParsedSixDayDateTime) {
  if (hour !== 0 || minute !== 0 || second !== 0 || millisecond !== 0) {
    throw new Error('六日逐爻显式历元必须是当地子半（00:00:00.000）。');
  }
}

/**
 * 解析六日逐爻专用的当地公历时间。
 *
 * 这个入口不改变既有 customDate 的年月日时算法。时间字符串可以自带 ISO 偏移；
 * 未带偏移时必须同时提供 timezone 或 timeZoneId，避免按宿主机时区猜测。显式历元模型
 * 还需提供当地子半历元；现代比例模型以冬至岁周自动确定换算区间。
 */
export function parseHuangjiSixDayDateTime(
  value: string,
  timezone?: number,
  timeZoneId?: string,
  calendarModel?: HuangjiSixDayCalendarModel,
  epochDateTime?: string,
): HuangjiSixDayDateInput {
  if (calendarModel !== HUANGJI_SIX_DAY_CALENDAR_MODEL && calendarModel !== HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL) {
    throw unsupportedCalendar();
  }
  const { embeddedTimezone, ...civil } = parseSixDayDateTimeParts(value, '六日逐爻公历时间');
  const zoneFields = (offset: number | undefined) => ({
    ...(offset !== undefined ? { timezone: offset } : {}),
    ...(timeZoneId !== undefined ? { timeZoneId } : {}),
  });
  if (calendarModel === HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL) {
    if (epochDateTime !== undefined) {
      throw new Error('six-day-seven-part 现代比例模型不使用 sixDayEpochDateTime；需要显式历元时应选择 six-day-explicit-epoch。');
    }
    return { ...civil, ...zoneFields(resolveParsedTimezone(embeddedTimezone, timezone, timeZoneId)), calendarModel };
  }
  if (typeof epochDateTime !== 'string' || !epochDateTime.trim()) {
    throw new Error('六日逐爻公历时间必须同时提供经校定的 sixDayEpochDateTime。');
  }
  const epoch = parseSixDayDateTimeParts(epochDateTime, '六日逐爻显式历元');
  const inferred = resolveParsedTimezone(embeddedTimezone, timezone, timeZoneId, epoch);
  assertMidnight(epoch);
  return { ...civil, ...zoneFields(inferred), calendarModel, epochDateTime };
}

export function formatLocalDateTime(
  value: CivilDateTimeParts,
  millisecond: number,
  timezone: number,
): string {
  return `${formatCivilDateTime(value)}${millisecond ? `.${String(millisecond).padStart(3, '0')}` : ''}${formatFixedTimezoneOffset(timezone)}`;
}

function civilDayNumber(value: CivilDateTimeParts): number {
  return createUtcTimestamp(value.year, value.month - 1, value.day) / MILLISECONDS_PER_DAY;
}

export function zonedDateTime(target: ReturnType<typeof resolveCivilTime>, millisecond: number): ZonedDateTime {
  return {
    dateTime: formatLocalDateTime(target.localTime, millisecond, target.timezone),
    utcDateTime: new Date(target.utcTimestamp + millisecond).toISOString(),
    timezone: target.timezone,
    ...(target.timeZoneId ? { timeZoneId: target.timeZoneId } : {}),
  };
}

export function buildCivilSnapshot(target: ReturnType<typeof resolveCivilTime>, millisecond: number) {
  const civilTime = { ...zonedDateTime(target, millisecond), ...target.localTime, millisecond };
  const clockNote = `${civilTime.dateTime}解析为 UTC${formatFixedTimezoneOffset(target.timezone)} 的当地公历时刻，保留真实 UTC 瞬时点。`;
  return { civilTime, clockNote };
}

export function resolveExplicitEpoch(input: HuangjiSixDayExplicitDateInput, targetMillisecond: number) {
  const epochParts = parseSixDayDateTimeParts(input.epochDateTime, '六日逐爻显式历元');
  if (
    input.timeZoneId === undefined &&
    input.timezone !== undefined &&
    epochParts.embeddedTimezone !== undefined &&
    epochParts.embeddedTimezone !== input.timezone
  ) {
    throw new Error('sixDayEpochDateTime 的时区偏移与 timezone 不一致。');
  }
  assertMidnight(epochParts);
  const epochTimezone =
    input.timeZoneId !== undefined ? epochParts.embeddedTimezone : input.timezone;
  const target = resolveCivilTime(input);
  const epoch = resolveCivilTime({ ...epochParts, timezone: epochTimezone, timeZoneId: input.timeZoneId });
  const actualElapsedDays = civilDayNumber(target.localTime) - civilDayNumber(epoch.localTime);
  if (!Number.isInteger(actualElapsedDays)) throw new Error('六日逐爻公历历元与目标日期无法形成完整的当地公历日坐标。');
  if (actualElapsedDays < 0 || actualElapsedDays >= 360) throw new Error('六日逐爻公历时间超出显式历元后0至359日的已定义坐标范围。');
  const targetTimestamp = target.utcTimestamp + targetMillisecond;
  const epochTimestamp = epoch.utcTimestamp;
  if (targetTimestamp < epochTimestamp) throw new Error('六日逐爻目标真实瞬时不能早于显式历元起点。');
  return { target, epoch, targetTimestamp, epochTimestamp, actualElapsedDays };
}

export function unsupportedCalendar() {
  return new Error(`六日逐爻公历换算暂只支持${HUANGJI_SIX_DAY_CALENDAR_MODEL}或${HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL}模型。`);
}
