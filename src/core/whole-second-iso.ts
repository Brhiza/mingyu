import { parseIsoTimestamp } from '../systems/shared/fixed-offset-time';

/** Parse ISO times without letting Date.parse truncate nonzero fractional seconds. */
export function parseWholeSecondIso(value: string): number {
  const trimmed = value.trim();
  if (/\.\d*[1-9]\d*(?:$|Z|[+-])/i.test(trimmed)) return NaN;
  const timestamp = parseIsoTimestamp(trimmed);
  return timestamp % 1000 === 0 ? timestamp : NaN;
}

/** 将日期或时间戳向下取整到整秒，输出不含小数秒的 UTC ISO 字符串（YYYY-MM-DDTHH:mm:ssZ）。 */
export function toWholeSecondIso(input: Date | number = Date.now()): string {
  const ms = input instanceof Date ? input.getTime() : input;
  const safe = Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : Date.now();
  return new Date(Math.floor(safe / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

const OFFSET_ISO_DATETIME_RE =
  /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d+)?(?:Z|[+-]([01]\d|2[0-3]):([0-5]\d))$/;

/** 严格匹配 Zod 4 的 z.iso.datetime({ offset: true })，避免运行时校验器引入 Zod。 */
export function isValidOffsetIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = OFFSET_ISO_DATETIME_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** 返回当前时刻的整秒 UTC ISO 字符串。 */
export function nowWholeSecondIso(): string {
  return toWholeSecondIso(Date.now());
}
