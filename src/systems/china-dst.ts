import tables from './data/birth-time.json';
import { lunarBirthToCivilDate } from './lunar-birth-date';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, createUtcTimestamp } from './shared/fixed-offset-time';

export interface ChinaDstCheckResult {
  /** 输入的钟表时刻是否处于夏令时期间。 */
  inDst: boolean;
  /** 应施加的分钟修正（夏令时内为 -60，否则 0）。 */
  offsetMinutes: number;
  /** 是否落在结束日 01:00-02:00 的重复时段。 */
  ambiguous: boolean;
  /** 是否落在开始日 02:00-03:00 的不存在时段。 */
  nonexistent: boolean;
}

type DstBoundary = readonly [year: number, month: number, day: number, hour: number];

/** 中国历史夏令时（1986–1991）钟表时刻区间 [start, end)。 */
export const CHINA_DST_RANGES = tables.CHINA_DST_RANGES as unknown as readonly {
  readonly start: DstBoundary;
  readonly end: DstBoundary;
}[];

export const CHINA_DST_YEARS = Object.freeze(CHINA_DST_RANGES.map(({ start }) => start[0]));

// 两个端点均按夏令钟表标定。民用标签用于识别缺口/回拨，UTC 瞬时供正排和反推共用。
export const chinaDstTransitions: ReadonlyMap<number, {
  readonly wallStart: number; readonly wallEnd: number; readonly start: number; readonly end: number;
}> = new Map(CHINA_DST_RANGES.map(({ start, end }) => {
  const wallStart = createUtcTimestamp(start[0], start[1] - 1, start[2], start[3]);
  const wallEnd = createUtcTimestamp(end[0], end[1] - 1, end[2], end[3]);
  return [start[0], { wallStart, wallEnd, start: wallStart - 9 * HOUR_MS, end: wallEnd - 9 * HOUR_MS }] as const;
}));

const chinaDstIntervals = [...chinaDstTransitions.values()];
export const chinaDstCivilOffsetAt = (timestamp: number) =>
  chinaDstIntervals.some(({ start, end }) => timestamp >= start && timestamp < end) ? 9 : 8;

/** 检测某个中国历史钟表时刻是否处于 1986–1991 年夏令时期间。 */
export function checkChinaDst(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
): ChinaDstCheckResult {
  const none: ChinaDstCheckResult = { inDst: false, offsetMinutes: 0, ambiguous: false, nonexistent: false };
  const interval = chinaDstTransitions.get(year);
  if (
    !interval
    || !Number.isInteger(month) || month < 1 || month > 12
    || !Number.isInteger(day) || day < 1 || day > 31
    || !Number.isInteger(hour) || hour < 0 || hour > 23
    || !Number.isInteger(minute) || minute < 0 || minute > 59
  ) return none;

  const t = createUtcTimestamp(year, month - 1, day, hour, minute);
  if (new Date(t).getUTCMonth() !== month - 1) return none;
  const { wallStart, wallEnd } = interval;
  if (t < wallStart - HOUR_MS || t >= wallEnd) return none;
  return { inDst: true, offsetMinutes: -60, ambiguous: t >= wallEnd - HOUR_MS, nonexistent: t < wallStart };
}

export interface ChinaDstApplicabilityInput {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  shichen?: { startHour: number; endHour: number };
  calendar?: 'solar' | 'lunar';
  leapMonth?: boolean;
  timezone?: number;
  timeZoneId?: string;
}

/** 判定给定日期/钟表是否落于 1986–1991 年中国大陆历史夏令时适用范围（东八区且无 IANA 时区）。 */
export function isChinaDstApplicable(input: ChinaDstApplicabilityInput): boolean {
  if (input.timeZoneId?.trim()) return false;
  if (input.timezone !== undefined && (!Number.isFinite(input.timezone) || Math.abs(input.timezone - BEIJING_TIMEZONE_HOURS) > 1e-6)) {
    return false;
  }
  if (!Number.isInteger(input.year) || !Number.isInteger(input.month) || !Number.isInteger(input.day)) return false;
  let solar: { year: number; month: number; day: number };
  if (input.calendar === 'lunar') {
    try {
      solar = lunarBirthToCivilDate(input.year, input.month, input.day, input.leapMonth);
    } catch {
      return false;
    }
  } else {
    if (input.month < 1 || input.month > 12 || input.day < 1 || input.day > 31) return false;
    const probe = new Date(createUtcTimestamp(input.year, input.month - 1, input.day));
    if (probe.getUTCFullYear() !== input.year || probe.getUTCMonth() !== input.month - 1 || probe.getUTCDate() !== input.day) {
      return false;
    }
    solar = { year: input.year, month: input.month, day: input.day };
  }
  if (!chinaDstTransitions.has(solar.year)) return false;
  if (input.hour !== undefined) {
    return checkChinaDst(solar.year, solar.month, solar.day, input.hour, input.minute ?? 0).inDst;
  }
  const { startHour, endHour } = input.shichen ?? { startHour: 0, endHour: 24 };
  for (let hour = startHour; hour < endHour; hour++) {
    if (checkChinaDst(solar.year, solar.month, solar.day, hour).inDst) return true;
  }
  return false;
}

// IANA backward links to Asia/Shanghai. Xinjiang's Asia/Urumqi and Asia/Kashgar have separate rules.
const chinaHistoricalDstZones = new Set(tables.chinaHistoricalDstZones);

export function isChinaHistoricalDstZone(timeZoneId?: string): boolean {
  return chinaHistoricalDstZones.has(timeZoneId?.trim().toLowerCase() ?? '');
}

/** 1986–1991 中国历史夏令时期间（UTC+9），排盘基准统一归算回标准东八区（UTC+8）。 */
export function normalizeChinaHistoricalDstOffset(
  timeZoneId: string | undefined,
  offsetHours: number,
  utcTimestamp?: number,
): number {
  if (!isChinaHistoricalDstZone(timeZoneId) || offsetHours !== 9) return offsetHours;
  if (utcTimestamp !== undefined && chinaDstCivilOffsetAt(utcTimestamp) !== 9) return offsetHours;
  return 8;
}
