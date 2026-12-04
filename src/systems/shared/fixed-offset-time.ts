export interface CivilDateTimeParts { year: number; month: number; day: number; hour: number; minute: number; second: number }
export interface CivilTimeZoneInput { timezone?: number; timeZoneId?: string }
export type CivilDateParts = Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>;
export const HOUR_MS = 3_600_000;
export const BEIJING_TIMEZONE_HOURS = 8;
const pad = (value: number) => String(value).padStart(2, '0');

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

export function getUtcDateTimeParts(date: Date): CivilDateTimeParts {
  return { ...getUtcDateParts(date), hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() };
}

/** Advance the Gregorian label independently of the length of a local day. */
export function addCivilDays(value: CivilDateParts, days: number): CivilDateParts {
  return getUtcDateParts(new Date(createUtcTimestamp(value.year, value.month - 1, value.day + days)));
}

/** 指定民用时辰在当天所占的小时区间，晚子时截于午夜。 */
export function civilShichenHours(index?: number) {
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index > 12)) throw new Error('出生时辰索引须在 0 至 12 之间。');
  const startHour = index === undefined || index === 0 ? 0 : 2 * index - 1;
  const endHour = index === undefined || index === 12 ? 24 : index === 0 ? 1 : startHour + 2;
  return { startHour, endHour };
}

export function assertFixedTimezoneHours(value: number, label = 'timezone') {
  if (!Number.isFinite(value) || value < -12 || value > 14) throw new Error(`${label} 需在 UTC-12 到 UTC+14 之间。`);
}

export function formatFixedTimezoneOffset(value: number) {
  assertFixedTimezoneHours(value);
  const total = Math.round(Math.abs(value) * 3600), hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
  return `${value >= 0 ? '+' : '-'}${pad(hours)}:${pad(minutes)}${seconds ? `:${pad(seconds)}` : ''}`;
}

export function formatCivilDateTime(value: CivilDateTimeParts) {
  return `${String(value.year).padStart(4, '0')}-${pad(value.month)}-${pad(value.day)}T${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}`;
}

/** 民用输入采用外推格里历，1582 年 10 月保留全部日号。 */
export function validateCivilDate(value: CivilDateParts) {
  if (!Number.isInteger(value.year) || value.year < 1 || value.year > 9999) throw new Error('公历年份需在 1-9999 之间。');
  if (!Number.isInteger(value.month) || value.month < 1 || value.month > 12) throw new Error('月份需在 1-12 之间。');
  const leap = value.year % 4 === 0 && (value.year % 100 !== 0 || value.year % 400 === 0);
  const max = value.month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(value.month) ? 30 : 31;
  if (!Number.isInteger(value.day) || value.day < 1 || value.day > max) throw new Error(`${value.year}年${value.month}月不存在第${value.day}日。`);
}

export function getCivilDateTimeAtFixedOffset(date: Date, timezone = BEIJING_TIMEZONE_HOURS): CivilDateTimeParts {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('参考时间不是有效日期。');
  assertFixedTimezoneHours(timezone);
  return getUtcDateTimeParts(new Date(shiftUtcTimestampByTimezone(date.getTime(), timezone)));
}

export function getBeijingYear(date = new Date()): number {
  return getCivilDateTimeAtFixedOffset(date, BEIJING_TIMEZONE_HOURS).year;
}

export function formatBeijingDateTime(date: Date): string {
  return formatCivilDateTime(getCivilDateTimeAtFixedOffset(date)).replace('T', ' ');
}
