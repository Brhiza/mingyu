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
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return new Date(Math.floor(safe / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

/** 返回当前时刻的整秒 UTC ISO 字符串。 */
export function nowWholeSecondIso(): string {
  return toWholeSecondIso(Date.now());
}
