import { inputError } from '../../core/domain-error-base';
import {
  BEIJING_TIMEZONE_HOURS,
  createTimezoneOffsetReader,
  formatCivilDateTime,
  getCivilDateTimeAtFixedOffset,
  getUtcDateTimeParts,
  parseIsoOffsetHours,
  parseIsoTimestamp,
  assertFixedTimezoneHours,
  type CivilDateTimeParts,
  type CivilTimeZoneInput,
} from './civil-time';

export { parseIsoOffsetHours, parseIsoTimestamp };

export interface ResolvedInstant {
  /** 物理世界唯一的不可变 UTC 毫秒瞬时。 */
  readonly utcMs: number;
  /** 瞬时生效的民用偏移（小时，含历史秒偏移与夏令时）。 */
  readonly offsetHours: number;
  readonly timeZoneId?: string;
  /** 当地民用钟表（UTC 瞬时 + offsetHours 的只读投影）。 */
  readonly civilParts: CivilDateTimeParts;
  readonly utcIso: string;
  readonly civilIso: string;
}

/** 校验并返回以分钟为单位的固定时区偏移（整数分钟，支持 ±1e-6 浮点容差）。 */
export function normalizeFixedOffsetMinutes(hours: number, message = '当前排盘仅支持整分钟 UTC 偏移。'): number {
  assertFixedTimezoneHours(hours);
  const minutes = hours * 60;
  const rounded = Math.round(minutes);
  if (Math.abs(minutes - rounded) >= 1e-6) throw inputError(message);
  return rounded === 0 ? 0 : rounded;
}

/** 将可接受的固定偏移归一为整分钟对应的小时浮点数（只取整一次，避免端点与候选投影分歧）。 */
export function normalizeFixedOffsetHours(hours: number, message = '当前排盘仅支持整分钟 UTC 偏移。'): number {
  return normalizeFixedOffsetMinutes(hours, message) / 60;
}

/** 根据唯一 UTC 瞬时与时区配置解析当时生效的偏移小时。 */
export function resolveOffsetAtInstant(utcMs: number, zone: CivilTimeZoneInput = {}, message?: string): number {
  if (!Number.isFinite(utcMs)) throw inputError('参考时间不是有效瞬时。');
  if (zone.timeZoneId?.trim()) {
    return createTimezoneOffsetReader(zone.timeZoneId)(utcMs);
  }
  return normalizeFixedOffsetHours(zone.timezone ?? BEIJING_TIMEZONE_HOURS, message);
}

/** 将唯一 UTC 毫秒瞬时投影为当地民用钟表视图。 */
export function resolveInstantFromUtc(utcMs: number, zone: CivilTimeZoneInput = {}, message?: string): ResolvedInstant {
  const timeZoneId = zone.timeZoneId?.trim() || undefined;
  const offsetHours = resolveOffsetAtInstant(utcMs, timeZoneId ? { timeZoneId } : zone, message);
  const civilParts = getCivilDateTimeAtFixedOffset(new Date(utcMs), offsetHours);
  return {
    utcMs,
    offsetHours,
    ...(timeZoneId ? { timeZoneId } : {}),
    civilParts,
    utcIso: new Date(utcMs).toISOString(),
    civilIso: formatCivilDateTime(civilParts),
  };
}

/** 用 UTC 整秒时间戳表示当地视太阳时钟表。经度每度 4 分钟，东经为正。 */
export function trueSolarClockTimestamp(utcTimestamp: number, longitude: number, equationOfTimeMinutes: number): number {
  return Math.floor((utcTimestamp + (longitude * 4 + equationOfTimeMinutes) * 60_000) / 1000) * 1000;
}

/** 先按当地真太阳时取整秒，再转换为东八区接口读取的时间戳，避免两种加法在秒界分叉。 */
export function trueSolarBeijingTimestamp(utcTimestamp: number, longitude: number, equationOfTimeMinutes: number) {
  return trueSolarClockTimestamp(utcTimestamp, longitude, equationOfTimeMinutes) - BEIJING_TIMEZONE_HOURS * 3_600_000;
}

/** 将唯一 UTC 瞬时按经度与均时差投影为当地整秒真太阳时只读视图。 */
export function projectInstantToTrueSolarClock(utcTimestamp: number, longitude: number, equationOfTimeMinutes: number) {
  const clockTimestamp = trueSolarClockTimestamp(utcTimestamp, longitude, equationOfTimeMinutes);
  return { clockTimestamp, ...getUtcDateTimeParts(new Date(clockTimestamp)) };
}
