import { inputError } from '../../core/domain-error-base';
import { getHistoricalTimezoneOffsetAt } from './iana-zone';

export interface CivilDateTimeParts { year: number; month: number; day: number; hour: number; minute: number; second: number }
export interface CivilTimeZoneInput { timezone?: number; timeZoneId?: string }
export type CivilDateParts = Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>;
export const HOUR_MS = 3_600_000;
export const BEIJING_TIMEZONE_HOURS = 8;
export const pad2 = (value: number) => String(value).padStart(2, '0');

export function createUtcTimestamp(year: number, monthIndex: number, day = 1, hour = 0, minute = 0, second = 0) {
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getTime();
}

/** Encode a wall clock with UTC fields. Pass a negative offset to recover the instant. */
export function shiftUtcTimestampByTimezone(utcTimestamp: number, timezone: number): number {
  const offsetMs = timezone * HOUR_MS;
  const wholeMs = Math.round(offsetMs);
  // 去掉整毫秒偏移从小时表示转回时的浮点误差，避免纪元附近落入相邻秒。
  const exactOffset = Math.abs(offsetMs - wholeMs) <= Math.abs(offsetMs) * Number.EPSILON ? wholeMs : offsetMs;
  return utcTimestamp + exactOffset;
}

/** Resolve parts using a known fixed offset. The caller decides how to validate the wall clock. */
export function civilDateTimeToUtcTimestamp(
  value: CivilDateParts & Partial<Pick<CivilDateTimeParts, 'hour' | 'minute' | 'second'>>,
  timezone: number,
): number {
  const { year, month, day, hour, minute, second } = value;
  return shiftUtcTimestampByTimezone(createUtcTimestamp(year, month - 1, day, hour, minute, second), -timezone);
}

export function getUtcDateParts(date: Date): CivilDateParts {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** 北京正午取样。只读日期，不能带入调用者的时、分、秒。 */
export function beijingNoonForDate({ year, month, day }: CivilDateParts) {
  return civilDateTimeToUtcTimestamp({ year, month, day, hour: 12 }, BEIJING_TIMEZONE_HOURS);
}

/** 生日按公历月日到达换岁。闰日生人在平年到 3 月 1 日才换岁，与月末截断法分开。 */
export function civilBirthdayInYear({ month, day }: Pick<CivilDateParts, 'month' | 'day'>, year: number): CivilDateParts {
  return month === 2 && day === 29 && daysInGregorianMonth(year, 2) !== 29
    ? { year, month: 3, day: 1 } : { year, month, day };
}

export function completedCivilYears(birth: CivilDateParts, ref: CivilDateParts) {
  const birthday = civilBirthdayInYear(birth, ref.year);
  const before = ref.month < birthday.month || (ref.month === birthday.month && ref.day < birthday.day);
  return ref.year - birth.year - Number(before);
}

export function getUtcDateTimeParts(date: Date): CivilDateTimeParts {
  return { ...getUtcDateParts(date), hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() };
}

/** Advance the Gregorian label independently of the length of a local day. */
export function addCivilDays(value: CivilDateParts, days: number): CivilDateParts {
  return getUtcDateParts(new Date(createUtcTimestamp(value.year, value.month - 1, value.day + days)));
}

/** 公历月份平移，目标月不存在原日时取该月末日。始终从原日期计算，避免连续平移累积误差。 */
export function addCivilMonths(value: CivilDateParts, months: number): CivilDateParts {
  const index = value.month - 1 + months;
  const year = value.year + Math.floor(index / 12);
  const month = ((index % 12) + 12) % 12 + 1;
  if (!Number.isInteger(months) || year < 1 || year > 9999) throw new RangeError('公历日期超出支持的年份。');
  return { year, month, day: Math.min(value.day, daysInGregorianMonth(year, month)) };
}

export { civilShichenHours } from './shichen';

export function assertFixedTimezoneHours(value: number, label = 'timezone') {
  if (!Number.isFinite(value) || value < -12 || value > 14) throw inputError(`${label} 需在 UTC-12 到 UTC+14 之间。`);
}

export function formatFixedTimezoneOffset(value: number) {
  assertFixedTimezoneHours(value);
  const total = Math.round(Math.abs(value) * 3600), hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
  return `${value >= 0 ? '+' : '-'}${pad2(hours)}:${pad2(minutes)}${seconds ? `:${pad2(seconds)}` : ''}`;
}

export function formatCompactUtcOffset(offset: number): string {
  if (Number.isInteger(offset)) return `UTC${offset >= 0 ? '+' : ''}${offset}`;
  return `UTC${formatFixedTimezoneOffset(offset)}`;
}

/** 从 ISO-8601 字符串末尾提取偏移小时（支持 ±HH:MM、±HHMM、±HH:MM:SS 与 Z）。 */
export function parseIsoOffsetHours(value: string): number | undefined {
  const trimmed = value.trim();
  if (/Z$/i.test(trimmed)) return 0;
  const match = /([+-])(\d{2}):?(\d{2})(?::([0-5]\d))?$/.exec(trimmed);
  if (!match) return undefined;
  const [, sign, hourStr, minuteStr, secondStr] = match;
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  const second = secondStr ? Number(secondStr) : 0;
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const hours = hour + minute / 60 + second / 3600;
  return sign === '-' ? -hours : hours;
}

/** 解析 ISO-8601 时间戳为 UTC 毫秒；兼容带历史秒级偏移（如 +00:09:21）的字符串。 */
export function parseIsoTimestamp(value: string): number {
  if (typeof value !== 'string') return NaN;
  const trimmed = value.trim();
  const secondOffset = /([+-])(\d{2}):([0-5]\d):([0-5]\d)$/.exec(trimmed);
  if (!secondOffset) return Date.parse(trimmed);
  const [, sign, hourStr, minuteStr, secondStr] = secondOffset;
  if (Number(hourStr) > 23) return NaN;
  const offsetMs = (Number(hourStr) * 3600 + Number(minuteStr) * 60 + Number(secondStr)) * 1000;
  const baseMs = Date.parse(`${trimmed.slice(0, secondOffset.index)}Z`);
  return Number.isFinite(baseMs) ? baseMs - (sign === '+' ? offsetMs : -offsetMs) : NaN;
}

export function formatCivilDate(value: CivilDateParts) {
  return `${String(value.year).padStart(4, '0')}-${pad2(value.month)}-${pad2(value.day)}`;
}

export function formatCivilDateTime(value: CivilDateTimeParts) {
  return `${formatCivilDate(value)}T${pad2(value.hour)}:${pad2(value.minute)}:${pad2(value.second)}`;
}

/** 同一偏移下的半开候选段。只在两端都落在整分钟时省略秒。 */
export function formatCandidateInterval(start: string, end: string) {
  const precision = start.endsWith(':00') && end.endsWith(':00') ? 16 : 19;
  const startTime = start.slice(11, precision) || '—';
  const endClock = end.slice(11, precision) || '—';
  const crossesDay = start.length === 19 && end.length === 19 && start.slice(0, 10) !== end.slice(0, 10);
  const endTime = !crossesDay ? endClock : end.endsWith('00:00:00')
    ? (precision === 16 ? '24:00' : '24:00:00')
    : `次日${endClock}`;
  return { startTime, endTime };
}

/** 返回公历指定年月的最大天数（外推格里历闰年规则）。 */
export function daysInGregorianMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return month === 2 ? (leap ? 29 : 28) : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** 民用输入采用外推格里历，1582 年 10 月保留全部日号。 */
export function validateCivilDate(value: CivilDateParts) {
  if (!Number.isInteger(value.year) || value.year < 1 || value.year > 9999) throw inputError('公历年份需在 1-9999 之间。');
  if (!Number.isInteger(value.month) || value.month < 1 || value.month > 12) throw inputError('月份需在 1-12 之间。');
  const max = daysInGregorianMonth(value.year, value.month);
  if (!Number.isInteger(value.day) || value.day < 1 || value.day > max) throw inputError(`${value.year}年${value.month}月不存在第${value.day}日。`);
}

export function getCivilDateTimeAtFixedOffset(date: Date, timezone = BEIJING_TIMEZONE_HOURS): CivilDateTimeParts {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw inputError('参考时间不是有效日期。');
  assertFixedTimezoneHours(timezone);
  return getUtcDateTimeParts(new Date(shiftUtcTimestampByTimezone(date.getTime(), timezone)));
}

export function getBeijingYear(date: Date | number = new Date()): number {
  return getCivilDateTimeAtFixedOffset(typeof date === 'number' ? new Date(date) : date).year;
}

export function formatBeijingDateTime(date: Date): string {
  return formatCivilDateTime(getCivilDateTimeAtFixedOffset(date)).replace('T', ' ');
}

/** 面向提示词输出的时间格式化：默认北京时间（无毫秒）；非北京时区或显式 IANA 时区保留原口径。 */
export function formatPromptInstant(
  isoOrDate: string | Date,
  opts?: { timezone?: number; timeZoneId?: string },
): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(parseIsoTimestamp(isoOrDate));
  if (Number.isNaN(date.getTime())) return String(isoOrDate);
  const timeZoneId = opts?.timeZoneId?.trim();
  if (timeZoneId) {
    const offset = getHistoricalTimezoneOffsetAt(date, timeZoneId);
    if (timeZoneId === 'Asia/Shanghai' && offset === BEIJING_TIMEZONE_HOURS) {
      return `北京时间 ${formatBeijingDateTime(date)}`;
    }
    return `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(date, offset)).replace('T', ' ')}（${timeZoneId}）`;
  }
  if (opts?.timezone !== undefined && opts.timezone !== BEIJING_TIMEZONE_HOURS) {
    const tz = `UTC${formatFixedTimezoneOffset(opts.timezone)}`;
    return `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(date, opts.timezone)).replace('T', ' ')}（${tz}）`;
  }
  return `北京时间 ${formatBeijingDateTime(date)}`;
}
