import { getSolarDateFromLunarDate } from './lunar-calendar';
import type { trueSolarTime } from './astronomy/true-solar';
import {
  BEIJING_TIMEZONE_HOURS,
  createUtcTimestamp,
  shiftUtcTimestampByTimezone,
  formatCivilDateTime,
  getCivilDateTimeAtFixedOffset,
  createTimezoneOffsetReader,
  resolveCivilDayWindow,
  resolveCivilTime,
  type CivilDateTimeParts,
} from './shared/civil-time';
import { timezoneOffsetMinutes } from './time-offset';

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

  const t = createUtcTimestamp(year, month - 1, day, hour, minute);
  for (const { start, end } of CHINA_DST_RANGES) {
    if (start[0] !== year) continue;
    const startMs = createUtcTimestamp(start[0], start[1] - 1, start[2], start[3], 0);
    const endMs = createUtcTimestamp(end[0], end[1] - 1, end[2], end[3], 0);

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

export const chinaDstAdvisoryText = '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未启用夏令时校正）；若出生记录为当时夏令时钟表，实际标准北京时间应减 1 小时，可能影响时柱、起运或命宫，请核对后在出生地选择中国城市（使用对应历史时区）或于接口/命令行传入历史夏令时校正参数。';

export const legacyChinaDstAdvisoryText = '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未启用夏令时校正）；若出生记录为当时夏令时钟表，实际标准北京时间应减 1 小时，可能影响时柱、起运或命宫，请核对后在设置中开启历史夏令时校正或选择中国标准时区。';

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
  return getSolarDateFromLunarDate(year, leapMonth ? -month : month, day);
}

export function isBaziBirthRangeDuration(duration: number, timeStandard?: 'civil' | 'true-solar') {
  // 均时差变化与整秒端点取整可多出三秒，正排另以真太阳钟表复核超出两小时的 UTC 区间。
  return duration > 0 && duration <= (timeStandard === 'true-solar' ? 7_203_000 : 7_200_000);
}

export const birthTimezoneMinutes = timezoneOffsetMinutes;

// IANA backward links to Asia/Shanghai. Xinjiang's Asia/Urumqi and Asia/Kashgar have separate rules.
const chinaHistoricalDstZones = new Set(['asia/shanghai', 'prc', 'asia/chongqing', 'asia/chungking', 'asia/harbin']);

export function isChinaHistoricalDstZone(timeZoneId?: string): boolean {
  return chinaHistoricalDstZones.has(timeZoneId?.trim().toLowerCase() ?? '');
}

export function birthTimezoneOrDefault(timezone?: number) {
  return timezone ?? BEIJING_TIMEZONE_HOURS;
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
  options?: { legacyAsiaShanghaiDst?: boolean },
) {
  const zone = settings.timeZoneId?.trim();
  if (settings.timeZoneId !== undefined && !zone) throw new Error('IANA 时区名不能为空。');
  const fixed = zone ? undefined : birthTimezoneMinutes(birthTimezoneOrDefault(settings.timezone)) / 60;
  validateChinaDstSettings(settings);
  const window = resolveCivilDayWindow({ ...day, ...(zone ? { timeZoneId: zone } : { timezone: fixed }) });
  const readOffset = zone ? createTimezoneOffsetReader(zone) : () => fixed!;
  const offsetAt = (timestamp: number) => {
    const off = readOffset(timestamp);
    // Asia/Shanghai 在 1986–1991 历史夏令时期间民用表快 1 小时（UTC+9），排盘基准仍归算回标准东八区（UTC+8）。
    return !options?.legacyAsiaShanghaiDst && isChinaHistoricalDstZone(zone) && off === 9 ? 8 : off;
  };
  if (!settings.applyChinaDst) return { ...window, offsetAt, civilOffsetAt: readOffset };

  const civilOffsetAt = chinaDstCivilOffsetAt;
  // 历史换钟均远离午夜，午夜可用固定偏移下的瞬时核定所属时制。
  const midnight = (timestamp: number) => shiftUtcTimestampByTimezone(timestamp, 8 - civilOffsetAt(timestamp));
  const startUtcMs = midnight(window.startUtcMs);
  const endUtcMs = midnight(window.endUtcMs);
  return { startUtcMs, endUtcMs, endExclusive: true as const,
    intervals: [{ startUtcMs, endUtcMs, endExclusive: true as const }], offsetAt, civilOffsetAt };
}

function validateChinaDstSettings(settings: Pick<BirthClock, 'timezone' | 'timeZoneId' | 'applyChinaDst'>) {
  if (!settings.applyChinaDst) return;
  if (settings.timeZoneId) throw new Error('timeZoneId 已包含历史夏令时规则，不能同时启用 applyChinaDst。');
  if (settings.timezone !== undefined && birthTimezoneMinutes(settings.timezone) !== 480) throw new Error('中国历史夏令时校正仅适用于东八区钟表时间。');
}

export { civilShichenHours } from './shared/civil-time';

/** 将公历或农历出生钟表解析为真实瞬时；冲突和夏令时歧义不作猜测。 */
export function resolveBirthClock(birth: BirthClock, options?: { legacyAsiaShanghaiDst?: boolean }) {
  if (!birth || !['solar', 'lunar'].includes(birth.calendar ?? 'solar')) throw new Error('出生历法须为公历或农历。');
  if (!['civil', 'true-solar'].includes(birth.timeStandard ?? 'civil')) throw new Error('未知出生时间标准。');
  if (birth.calendar !== 'lunar' && birth.leapMonth !== undefined) throw new Error('只有农历可指定闰月。');
  if (birth.timeStandard === 'true-solar' ? birth.longitude === undefined : birth.longitude !== undefined) throw new Error('真太阳时必须提供经度；民用时间不接受经度。');
  validateChinaDstSettings(birth);
  let civil: CivilDateTimeParts = { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, minute: birth.minute, second: birth.second };
  if (birth.calendar === 'lunar') {
    civil = { ...lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth), hour: birth.hour, minute: birth.minute, second: birth.second };
  }
  const timezone = birth.timeZoneId ? birth.timezone : birthTimezoneOrDefault(birth.timezone);
  const resolved = resolveCivilTime({ ...civil,
    timezone: birth.timeZoneId || timezone === undefined ? timezone : birthTimezoneMinutes(timezone) / 60,
    timeZoneId: birth.timeZoneId,
  });
  if (!options?.legacyAsiaShanghaiDst && isChinaHistoricalDstZone(birth.timeZoneId) && resolved.timezone === 9) {
    const localTime = getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 8);
    return {
      ...resolved,
      localTime,
      localDateTime: formatCivilDateTime(localTime),
      timezone: 8,
      civilTimezone: 9,
      usedChinaDstCorrection: true,
    };
  }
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
export async function correctBirthClock(birth: BirthClock, resolved: Pick<ReturnType<typeof resolveBirthClock>, 'utcTimestamp' | 'timezone'>) {
  if (birth.timeStandard !== 'true-solar') return { timestamp: resolved.utcTimestamp, correction: undefined, dateLineDays: 0 };
  const { trueSolarTime } = await import('./astronomy/true-solar');
  return applyBirthSolarCorrection(trueSolarTime(new Date(resolved.utcTimestamp), birth.longitude!), resolved.timezone);
}

export function birthSolarDateLineDays(longitude: number, timezone: number) {
  // Only wrap neighboring civil zones. Other inputs may deliberately use a distant civil clock.
  return timezone > 11 && longitude < -150 ? 1 : timezone <= -9 && longitude > 150 ? -1 : 0;
}

/** 将东八区口径的真太阳时结果转换为出生时区口径。 */
export function applyBirthSolarCorrection(solar: ReturnType<typeof trueSolarTime>, timezone: number) {
  const { longitude, equationOfTimeMinutes } = solar;
  const dateLineDays = birthSolarDateLineDays(longitude, timezone);
  const offsetCorrectionMs = (BEIJING_TIMEZONE_HOURS + dateLineDays * 24) * HOUR_MS - Math.round(timezone * HOUR_MS);
  const longitudeCorrectionMinutes = solar.longitudeCorrectionMinutes + offsetCorrectionMs / 60_000;
  return {
    timestamp: solar.effectiveTimestamp + offsetCorrectionMs,
    dateLineDays,
    correction: { longitude, longitudeCorrectionMinutes, equationOfTimeMinutes, totalCorrectionMinutes: longitudeCorrectionMinutes + equationOfTimeMinutes },
  };
}

/** Reconstruct the clock recorded before the birth date-line correction was added. */
export function legacyUnwrappedBirthClock(corrected: Awaited<ReturnType<typeof correctBirthClock>>) {
  const { timestamp, correction, dateLineDays } = corrected;
  if (!correction || !dateLineDays) return corrected;
  const minutes = dateLineDays * 1440;
  const longitudeCorrectionMinutes = correction.longitudeCorrectionMinutes - minutes;
  return { timestamp: timestamp - minutes * 60_000, dateLineDays: 0, correction: {
    ...correction, longitudeCorrectionMinutes, totalCorrectionMinutes: longitudeCorrectionMinutes + correction.equationOfTimeMinutes,
  } };
}
