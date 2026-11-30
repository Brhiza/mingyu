import { LunarHour } from 'tyme4ts';
import {
  assertFixedTimezoneHours,
  createUtcTimestamp,
  formatCivilDateTime,
  getCivilDateTimeAtFixedOffset,
  createTimezoneOffsetReader,
  resolveCivilDayWindow,
  resolveCivilTime,
  type CivilDateTimeParts,
} from './huangji/civil-time';

export interface BirthClock extends CivilDateTimeParts {
  calendar?: 'solar' | 'lunar';
  leapMonth?: boolean;
  timezone?: number;
  timeZoneId?: string;
  timeStandard?: 'civil' | 'true-solar';
  longitude?: number;
  applyChinaDst?: boolean;
}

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

export const CHINA_DST_YEARS = [1986, 1987, 1988, 1989, 1990, 1991] as const;

/** 中国历史夏令时（1986–1991）钟表时刻区间 [start, end)。 */
export const CHINA_DST_RANGES: ReadonlyArray<{ readonly start: DstBoundary; readonly end: DstBoundary }> = [
  { start: [1986, 5, 4, 3], end: [1986, 9, 14, 2] },
  { start: [1987, 4, 12, 3], end: [1987, 9, 13, 2] },
  { start: [1988, 4, 17, 3], end: [1988, 9, 11, 2] },
  { start: [1989, 4, 16, 3], end: [1989, 9, 17, 2] },
  { start: [1990, 4, 15, 3], end: [1990, 9, 16, 2] },
  { start: [1991, 4, 14, 3], end: [1991, 9, 15, 2] },
];

const HOUR_MS = 3_600_000;

/** 检测某个中国历史钟表时刻是否处于 1986–1991 年夏令时期间。 */
export function checkChinaDst(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
): ChinaDstCheckResult {
  const none: ChinaDstCheckResult = { inDst: false, offsetMinutes: 0, ambiguous: false, nonexistent: false };
  if (!(CHINA_DST_YEARS as readonly number[]).includes(year)) return none;

  const t = Date.UTC(year, month - 1, day, hour, minute);
  for (const { start, end } of CHINA_DST_RANGES) {
    if (start[0] !== year) continue;
    const startMs = Date.UTC(start[0], start[1] - 1, start[2], start[3], 0);
    const endMs = Date.UTC(end[0], end[1] - 1, end[2], end[3], 0);

    if (t >= startMs - HOUR_MS && t < startMs) {
      return { inDst: true, offsetMinutes: -60, ambiguous: false, nonexistent: true };
    }
    if (t >= startMs && t < endMs) {
      return {
        inDst: true,
        offsetMinutes: -60,
        ambiguous: t >= endMs - HOUR_MS,
        nonexistent: false,
      };
    }
  }
  return none;
}

export const lunar2057Warning = '2057 年 9 月 28 日至 10 月 27 日的农历日期在当前历表与香港天文台预测中相差一天；新月接近午夜，相关排盘需按历表口径另行核对。';
export const lunar2097Warning = '2097 年 8 月 7 日至 9 月 4 日的农历日期因朔日新月贴近东八区午夜（仅约 15 秒差值），不同历表对初一所属公历日可能相差一天；相关排盘需按历表口径另行核对。';
export function isLunarDateDiscrepancyWarning(text: string): boolean {
  return text === lunar2057Warning || text === lunar2097Warning;
}
export function lunarDateDiscrepancy(date: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>) {
  if (date.year === 2057 && ((date.month === 9 && date.day >= 28) || (date.month === 10 && date.day <= 27))) {
    return lunar2057Warning;
  }
  if (date.year === 2097 && ((date.month === 8 && date.day >= 7) || (date.month === 9 && date.day <= 4))) {
    return lunar2097Warning;
  }
}
export function beijingLunarDateDiscrepancy(timestamp: number) {
  return lunarDateDiscrepancy(getCivilDateTimeAtFixedOffset(new Date(timestamp), 8));
}

export const chinaDstAdvisoryText = '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未启用夏令时校正）；若出生记录为当时夏令时钟表，实际标准北京时间应减 1 小时，可能影响时柱、起运或命宫，请核对后在设置中开启历史夏令时校正或选择中国标准时区。';

/** 当东八区民用钟表落入 1986–1991 中国历史夏令时且未启用夏令时校正时返回提示。 */
export function chinaDstAdvisory(
  birth: Pick<BirthClock, 'year' | 'month' | 'day' | 'hour' | 'minute' | 'calendar' | 'leapMonth' | 'timezone' | 'timeZoneId' | 'applyChinaDst'>,
): string | undefined {
  if (birth.applyChinaDst || birth.timeZoneId) return undefined;
  if (birth.timezone !== undefined && birth.timezone !== 8) return undefined;
  let year = birth.year, month = birth.month, day = birth.day;
  if (birth.calendar === 'lunar') {
    ({ year, month, day } = lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth));
  }
  const dst = checkChinaDst(year, month, day, birth.hour, birth.minute);
  return dst.inDst ? chinaDstAdvisoryText : undefined;
}

/** 农历日期按当前历表转为公历；存在已知一日分歧时要求明确公历。 */
export function lunarToCivilDate(year: number, month: number, day: number, leapMonth?: boolean) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('农历月份须在 1 至 12 之间。');
  // 香港天文台指出 2057 年 9 月新月接近午夜；其历表和当前 tyme4ts 相差一日。
  if (year === 2057 && !leapMonth && ((month === 8 && day === 30) || month === 9)) {
    throw new Error('2057 年农历八月三十或九月的日期在不同历表中相差一天；请核对出生记录并使用公历日期。');
  }
  const solar = LunarHour.fromYmdHms(year, leapMonth ? -month : month, day, 12, 0, 0).getSolarTime();
  return { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() };
}

export function isBaziBirthRangeDuration(duration: number, timeStandard?: 'civil' | 'true-solar') {
  // 均时差变化与整秒端点取整可多出三秒，正排另以真太阳钟表复核超出两小时的 UTC 区间。
  return duration > 0 && duration <= (timeStandard === 'true-solar' ? 7_203_000 : 7_200_000);
}

export function birthTimezoneMinutes(timezone: number): number {
  assertFixedTimezoneHours(timezone);
  const minutes = timezone * 60;
  const rounded = Math.round(minutes);
  if (Math.abs(minutes - rounded) > 1e-9) throw new Error('当前排盘仅支持整分钟 UTC 偏移。');
  return rounded;
}

const chinaDstTransitions = CHINA_DST_RANGES.map(({ start, end }) => ({
  start: createUtcTimestamp(start[0], start[1] - 1, start[2], start[3] - 9),
  end: createUtcTimestamp(end[0], end[1] - 1, end[2], end[3] - 9),
}));
const chinaDstCivilOffsetAt = (timestamp: number) =>
  chinaDstTransitions.some(({ start, end }) => timestamp >= start && timestamp < end) ? 9 : 8;

/** 民用日的真实 UTC 窗口与民用、排盘两种钟表偏移。 */
export function resolveBirthCivilDay(
  day: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>,
  settings: Pick<BirthClock, 'timezone' | 'timeZoneId' | 'applyChinaDst'>,
) {
  const zone = settings.timeZoneId?.trim();
  if (settings.timeZoneId !== undefined && !zone) throw new Error('IANA 时区名不能为空。');
  const fixed = birthTimezoneMinutes(settings.timezone ?? 8) / 60;
  validateChinaDstSettings(settings);
  const window = resolveCivilDayWindow({ ...day, ...(zone ? { timeZoneId: zone } : { timezone: fixed }) });
  const readOffset = zone ? createTimezoneOffsetReader(zone) : () => fixed;
  const offsetAt = (timestamp: number) => birthTimezoneMinutes(readOffset(timestamp)) / 60;
  if (!settings.applyChinaDst) return { ...window, offsetAt, civilOffsetAt: offsetAt };

  const civilOffsetAt = chinaDstCivilOffsetAt;
  // 历史换钟均远离午夜，午夜可用固定偏移下的瞬时核定所属时制。
  const midnight = (timestamp: number) => timestamp - (civilOffsetAt(timestamp) - 8) * HOUR_MS;
  return { startUtcMs: midnight(window.startUtcMs), endUtcMs: midnight(window.endUtcMs), offsetAt, civilOffsetAt };
}

function validateChinaDstSettings(settings: Pick<BirthClock, 'timezone' | 'timeZoneId' | 'applyChinaDst'>) {
  if (!settings.applyChinaDst) return;
  if (settings.timeZoneId) throw new Error('timeZoneId 已包含历史夏令时规则，不能同时启用 applyChinaDst。');
  if (settings.timezone !== undefined && birthTimezoneMinutes(settings.timezone) !== 480) throw new Error('中国历史夏令时校正仅适用于东八区钟表时间。');
}

/** 指定民用时辰在当天所占的小时区间，晚子时截于午夜。 */
export function civilShichenHours(index?: number) {
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index > 12)) throw new Error('出生时辰索引须在 0 至 12 之间。');
  const startHour = index === undefined || index === 0 ? 0 : 2 * index - 1;
  const endHour = index === undefined || index === 12 ? 24 : index === 0 ? 1 : startHour + 2;
  return { startHour, endHour };
}

/** 将公历或农历出生钟表解析为真实瞬时；冲突和夏令时歧义不作猜测。 */
export function resolveBirthClock(birth: BirthClock) {
  if (!birth || !['solar', 'lunar'].includes(birth.calendar ?? 'solar')) throw new Error('出生历法须为公历或农历。');
  if (!['civil', 'true-solar'].includes(birth.timeStandard ?? 'civil')) throw new Error('未知出生时间标准。');
  if (birth.calendar !== 'lunar' && birth.leapMonth !== undefined) throw new Error('只有农历可指定闰月。');
  if (birth.timeStandard === 'true-solar' ? birth.longitude === undefined : birth.longitude !== undefined) throw new Error('真太阳时必须提供经度；民用时间不接受经度。');
  validateChinaDstSettings(birth);
  let civil: CivilDateTimeParts = { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, minute: birth.minute, second: birth.second };
  if (birth.calendar === 'lunar') {
    civil = { ...lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth), hour: birth.hour, minute: birth.minute, second: birth.second };
  }
  const timezone = birth.timezone ?? (birth.timeZoneId ? undefined : 8);
  const civilTime = resolveCivilTime({ ...civil, timezone: timezone === undefined ? undefined : birthTimezoneMinutes(timezone) / 60, timeZoneId: birth.timeZoneId });
  const offsetMinutes = birthTimezoneMinutes(civilTime.timezone);
  const utcTimestampAtOffset = createUtcTimestamp(civil.year, civil.month - 1, civil.day, civil.hour, civil.minute, civil.second)
    - offsetMinutes * 60_000;
  const resolved = {
    ...civilTime, timezone: offsetMinutes / 60,
    utcTimestamp: utcTimestampAtOffset, utcDateTime: new Date(utcTimestampAtOffset).toISOString(),
  };
  if (!birth.applyChinaDst) return resolved;

  const dst = checkChinaDst(civil.year, civil.month, civil.day, civil.hour, civil.minute);
  if (dst.nonexistent) throw new Error('该中国历史钟表时间处于夏令时跳时缺口，实际并不存在。');
  if (dst.ambiguous) throw new Error('该中国历史钟表时间处于夏令时回拨重复时段，无法唯一定时。');
  if (!dst.inDst) return { ...resolved, usedChinaDstCorrection: false };

  const utcTimestamp = resolved.utcTimestamp - HOUR_MS;
  const localTime = getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), 8);
  return {
    ...resolved,
    localTime,
    localDateTime: formatCivilDateTime(localTime),
    utcTimestamp,
    utcDateTime: new Date(utcTimestamp).toISOString(),
    usedChinaDstCorrection: true,
  };
}

/** 已从民用日窗口解析的中国历史钟表候选，包含回拨的两个瞬时。 */
export function resolveChinaDstCandidateClock(timestamp: number) {
  const localTime = getCivilDateTimeAtFixedOffset(new Date(timestamp), 8);
  const usedChinaDstCorrection = chinaDstCivilOffsetAt(timestamp) === 9;
  return { localTime, localDateTime: formatCivilDateTime(localTime), timezone: 8,
    utcTimestamp: timestamp, utcDateTime: new Date(timestamp).toISOString(), usedChinaDstCorrection };
}

/** 真太阳时用于日时钟表；不改变真实出生瞬时或年月节气基准。 */
export async function correctBirthClock(birth: BirthClock, resolved: ReturnType<typeof resolveBirthClock>) {
  if (birth.timeStandard !== 'true-solar') return { timestamp: resolved.utcTimestamp, correction: undefined };
  const { trueSolarTime } = await import('./astronomy/true-solar');
  const solar = trueSolarTime(new Date(resolved.utcTimestamp), birth.longitude!);
  const offsetCorrectionMinutes = 480 - birthTimezoneMinutes(resolved.timezone);
  const longitudeCorrectionMinutes = solar.longitudeCorrectionMinutes + offsetCorrectionMinutes;
  return {
    timestamp: solar.effectiveTimestamp + offsetCorrectionMinutes * 60_000,
    correction: { longitude: solar.longitude, longitudeCorrectionMinutes, equationOfTimeMinutes: solar.equationOfTimeMinutes, totalCorrectionMinutes: longitudeCorrectionMinutes + solar.equationOfTimeMinutes },
  };
}
