import tables from './data/birth-time.json';
import { inputError } from '../core/domain-error-base';
import { assertUnambiguousLunarBirthDate } from './lunar-birth-date';
import { getSolarDateFromLunarDate } from './lunar-calendar';
import type { trueSolarTime } from './astronomy/true-solar';
import {
  BEIJING_TIMEZONE_HOURS,
  HOUR_MS,
  createUtcTimestamp,
  shiftUtcTimestampByTimezone,
  formatCivilDateTime,
  getCivilDateTimeAtFixedOffset,
  createTimezoneOffsetReader,
  resolveCivilDayWindow,
  resolveCivilTime,
  type CivilDateTimeParts,
} from './shared/civil-time';
import { normalizeFixedOffsetMinutes } from './shared/resolved-instant';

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

export const lunar2057Warning = '2057 年 9 月 28 日至 10 月 27 日的农历日期在当前历表与香港天文台预测中相差一天；新月接近午夜，相关排盘需按历表口径另行核对。';
const nearMidnight = '朔时接近东八区午夜，排盘历表与香港天文台目前同日，远期预测仍可能跨日。';
export const lunar2089Warning = '2089 年 9 月 4 日至 10 月 3 日所在农历月的' + nearMidnight;
export const lunar2097Warning = '2097 年 8 月 7 日至 9 月 5 日所在农历月的' + nearMidnight;
export function isLunarDateDiscrepancyWarning(text: string): boolean {
  return text === lunar2057Warning || text === lunar2089Warning || text === lunar2097Warning;
}
export function lunarDateDiscrepancy(date: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>) {
  if (date.year === 2057 && ((date.month === 9 && date.day >= 28) || (date.month === 10 && date.day <= 27))) {
    return lunar2057Warning;
  }
  if (date.year === 2089 && ((date.month === 9 && date.day >= 4) || (date.month === 10 && date.day <= 3))) {
    return lunar2089Warning;
  }
  if (date.year === 2097 && ((date.month === 8 && date.day >= 7) || (date.month === 9 && date.day <= 5))) {
    return lunar2097Warning;
  }
}
export function beijingLunarDateDiscrepancy(timestamp: number) {
  return lunarDateDiscrepancy(getCivilDateTimeAtFixedOffset(new Date(timestamp), 8));
}

export const chinaDstAdvisoryText = '出生时刻落于 1986–1991 年中国大陆历史夏令时区间（当前未启用夏令时校正）；若出生记录为当时夏令时钟表，实际标准北京时间应减 1 小时，可能影响时柱、起运或命宫，请核对后在出生地选择中国城市（使用对应历史时区）或于接口/命令行传入历史夏令时校正参数。';


type DstAdvisoryDate = Pick<BirthClock, 'year' | 'month' | 'day' | 'calendar' | 'leapMonth' | 'timezone' | 'timeZoneId' | 'applyChinaDst'>;

function uncorrectedChinaDate(birth: DstAdvisoryDate) {
  if (birth.applyChinaDst || birth.timeZoneId) return undefined;
  if (birth.timezone !== undefined && birth.timezone !== 8) return undefined;
  return birth.calendar === 'lunar' ? lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth) : birth;
}

const dstCaution = '若出生记录使用中国大陆历史夏令时（1986–1991 年，当前未启用校正），';

function dstTransitionNotice(dst: ChinaDstCheckResult) {
  if (dst.nonexistent) return dstCaution + '所选时间涉及跳时缺口，缺口内的钟表时刻不存在，须先核对原始记录。';
  if (dst.ambiguous) return dstCaution + '所选时间涉及回拨重复时段，须区分两次钟表时刻，不能统一减一小时。';
}

/** 仅在非切换时段允许各体系给出常规减时提示。 */
export function chinaDstAdvisory(
  birth: DstAdvisoryDate & Pick<BirthClock, 'hour' | 'minute'>,
  ordinaryText: string = chinaDstAdvisoryText,
): string | undefined {
  const date = uncorrectedChinaDate(birth);
  if (!date) return;
  const dst = checkChinaDst(date.year, date.month, date.day, birth.hour, birth.minute);
  if (dst.inDst) return dstTransitionNotice(dst) ?? ordinaryText;
}

/** 八字、紫微的民用时段均为半开区间。夏令时切点为整点，早晚子各只检查当日的一小时。 */
export function chinaDstWindowAdvisory(birth: DstAdvisoryDate, shichen?: { startHour: number; endHour: number }) {
  const date = uncorrectedChinaDate(birth);
  if (!date || !chinaDstTransitions.has(date.year)) return '';
  const { startHour, endHour } = shichen ?? { startHour: 0, endHour: 24 };
  let affected = false;
  for (let hour = startHour; hour < endHour; hour++) {
    const dst = checkChinaDst(date.year, date.month, date.day, hour);
    const notice = dstTransitionNotice(dst);
    if (notice) return '⚠️ ' + notice;
    affected ||= dst.inDst;
  }
  if (!affected) return '';
  const caution = '⚠️ ' + dstCaution;
  if (!shichen) return caution + '须核对是否已从钟表时间扣减一小时，再比较各候选。';
  if (startHour === 0) return caution + '早子时扣减一小时落在前一民用日的晚子时，须按所选换日规则重排。';
  return caution + (startHour === 23 ? '晚子时' : '所选时辰的前一小时') + '扣减一小时进入上一民用时辰，须重新核对候选。';
}

/** 农历日期按当前历表转为公历；存在已知一日分歧时要求明确公历。 */
export function lunarToCivilDate(year: number, month: number, day: number, leapMonth?: boolean) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw inputError('农历月份须在 1 至 12 之间。');
  assertUnambiguousLunarBirthDate(year, month, day, leapMonth);
  return getSolarDateFromLunarDate(year, leapMonth ? -month : month, day);
}

export function isBaziBirthRangeDuration(duration: number, timeStandard?: 'civil' | 'true-solar') {
  // 均时差变化与整秒端点取整可多出三秒，正排另以真太阳钟表复核超出两小时的 UTC 区间。
  return duration > 0 && duration <= (timeStandard === 'true-solar' ? 7_203_000 : 7_200_000);
}

export const birthTimezoneMinutes = normalizeFixedOffsetMinutes;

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

export function birthTimezoneOrDefault(timezone?: number) {
  return timezone ?? BEIJING_TIMEZONE_HOURS;
}

/** 民用日的真实 UTC 窗口与民用、排盘两种钟表偏移。 */
export function resolveBirthCivilDay(
  day: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>,
  settings: Pick<BirthClock, 'timezone' | 'timeZoneId' | 'applyChinaDst'>,
) {
  const zone = settings.timeZoneId?.trim();
  if (settings.timeZoneId !== undefined && !zone) throw inputError('IANA 时区名不能为空。');
  const fixed = zone ? undefined : birthTimezoneMinutes(birthTimezoneOrDefault(settings.timezone)) / 60;
  validateChinaDstSettings(settings);
  const window = resolveCivilDayWindow({ ...day, ...(zone ? { timeZoneId: zone } : { timezone: fixed }) });
  const readOffset = zone ? createTimezoneOffsetReader(zone) : () => fixed!;
  const offsetAt = (timestamp: number) =>
    // Asia/Shanghai 在 1986–1991 历史夏令时期间民用表快 1 小时（UTC+9），排盘基准仍归算回标准东八区（UTC+8）。
    normalizeChinaHistoricalDstOffset(zone, readOffset(timestamp), timestamp);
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
  if (settings.timeZoneId) throw inputError('timeZoneId 已包含历史夏令时规则，不能同时启用 applyChinaDst。');
  if (settings.timezone !== undefined && birthTimezoneMinutes(settings.timezone) !== 480) throw inputError('中国历史夏令时校正仅适用于东八区钟表时间。');
}

export { civilShichenHours } from './shared/civil-time';

function beijingBirthClock(timestamp: number) {
  const localTime = getCivilDateTimeAtFixedOffset(new Date(timestamp), BEIJING_TIMEZONE_HOURS);
  return { localTime, localDateTime: formatCivilDateTime(localTime) };
}

/** 将公历或农历出生钟表解析为真实瞬时；冲突和夏令时歧义不作猜测。 */
export function resolveBirthClock(birth: BirthClock) {
  if (!birth || !['solar', 'lunar'].includes(birth.calendar ?? 'solar')) throw inputError('出生历法须为公历或农历。');
  if (!['civil', 'true-solar'].includes(birth.timeStandard ?? 'civil')) throw inputError('未知出生时间标准。');
  if (birth.calendar !== 'lunar' && birth.leapMonth !== undefined) throw inputError('只有农历可指定闰月。');
  if (birth.timeStandard === 'true-solar' ? birth.longitude === undefined : birth.longitude !== undefined) throw inputError('真太阳时必须提供经度；民用时间不接受经度。');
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
  if (normalizeChinaHistoricalDstOffset(birth.timeZoneId, resolved.timezone, resolved.utcTimestamp) !== resolved.timezone) {
    return {
      ...resolved,
      ...beijingBirthClock(resolved.utcTimestamp),
      timezone: 8,
      civilTimezone: 9,
      usedChinaDstCorrection: true,
    };
  }
  if (!birth.applyChinaDst) return resolved;

  const dst = checkChinaDst(civil.year, civil.month, civil.day, civil.hour, civil.minute);
  if (dst.nonexistent) throw inputError('该中国历史钟表时间处于夏令时跳时缺口，实际并不存在。');
  if (dst.ambiguous) throw inputError('该中国历史钟表时间处于夏令时回拨重复时段，无法唯一定时。');
  if (!dst.inDst) return { ...resolved, usedChinaDstCorrection: false };

  const utcTimestamp = resolved.utcTimestamp - HOUR_MS;
  return {
    ...resolved,
    ...beijingBirthClock(utcTimestamp),
    civilTimezone: 9,
    utcTimestamp,
    utcDateTime: new Date(utcTimestamp).toISOString(),
    usedChinaDstCorrection: true,
  };
}

/** 已从民用日窗口解析的中国历史钟表候选，包含回拨的两个瞬时。 */
export function resolveChinaDstCandidateClock(timestamp: number) {
  const usedChinaDstCorrection = chinaDstCivilOffsetAt(timestamp) === 9;
  return { ...beijingBirthClock(timestamp), timezone: 8,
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
