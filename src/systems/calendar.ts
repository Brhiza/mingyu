import tables from './data/calendar.json';
import { inputError } from '../core/domain-error-base';
import { DAY_MS } from './shared/julian-day';
import {
  civilDayGanZhi, dayGanZhiAtHour, dayHourFromCivilDay, getJulianDaySixtyCycleIndex,
  getProlepticGregorianDaySixtyCycle, prolepticGregorianDateToJulianDay,
} from './shared/day-cycle';
import { JulianDay, SolarDay, SolarTerm, SolarTime } from 'tyme4ts';
import {
  BEIJING_TIMEZONE_HOURS,
  civilDateTimeToUtcTimestamp,
  daysInGregorianMonth,
  getCivilDateTimeAtFixedOffset,
  validateCivilDate,
  type CivilDateTimeParts,
} from './shared/civil-time';
import {
  HEAVENLY_STEMS as BASE_HEAVENLY_STEMS,
  EARTHLY_BRANCHES as BASE_EARTHLY_BRANCHES,
  JIE_TERM_MONTH_INDEX,
  getSixtyCycleName,
  getSolarTermYearFromJie,
  getVoidBranches as baseGetVoidBranches,
  getYearMonthGanZhi,
  getYearSixtyCycle,
} from './ganzhi-foundation';

export const HEAVENLY_STEMS: readonly string[] = BASE_HEAVENLY_STEMS;
export const EARTHLY_BRANCHES: readonly string[] = BASE_EARTHLY_BRANCHES;
export function getVoidBranches(day: string): string[] { return baseGetVoidBranches(day); }

export {
  getBranchIndex,
  getBranchWuxing,
  getStemWuxing,
  getStemYinYang,
  isSheng,
  isKe,
  getSeasonState,
  isLiuhe as isHe,
  isLiuchong as isChong,
  isSanxing as isXing,
} from './ganzhi-foundation';

export { getJulianDaySixtyCycleIndex, getProlepticGregorianDaySixtyCycle };
const zhongqi: Record<string, string> = tables.zhongqi;

/** 混合历日期标签采用儒略历至 1582-10-04，格里历自 1582-10-15 起；1582-10-05 至 10-14 跳日非法。子初进次日。 */
export function getSolarYmdDaySixtyCycle(year: number, month: number, day: number, hour = 12): string {
  if (year === 1582 && month === 10 && day >= 5 && day <= 14) {
    throw inputError('该日期落在 1582 年 10 月儒略历改格里历跳日区间内，混合历表无此日（illegal solar day）。');
  }
  let jd: number;
  try {
    jd = SolarDay.fromYmd(year, month, day).getJulianDay().getDay();
  } catch {
    throw inputError(`混合历日期无效：${year}年${month}月${day}日不存在或超出历表支持范围。`);
  }
  return dayGanZhiAtHour(getSixtyCycleName(getJulianDaySixtyCycleIndex(jd)), hour);
}

/** 外推格里历（proleptic Gregorian，保留 1582-10-05..14、不含 1500-02-29）的日柱干支。 */
export function getNoonGregorianDaySixtyCycle(year: number, month: number, day: number): string {
  validateCivilDate({ year, month, day });
  return civilDayGanZhi({ year, month, day });
}

/** 将外推格里历的民用日期按连续日序映射到历表。 */
export function getProlepticGregorianSolarDay(local: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>): SolarDay {
  if (!Number.isInteger(local.year) || local.year < 1 || local.year > 9999) {
    throw inputError('历法日期须在公元 1 年至 9999 年之间。', 'divinationTime');
  }
  try {
    return JulianDay.fromJulianDay(prolepticGregorianDateToJulianDay(local)).getSolarDay();
  } catch {
    throw inputError('历法日期超出支持范围（公元 1 年至 9999 年）。', 'divinationTime');
  }
}

const J2000_BEIJING_NOON_UTC = civilDateTimeToUtcTimestamp({ year: 2000, month: 1, day: 1, hour: 12 }, BEIJING_TIMEZONE_HOURS);
const GREGORIAN_REFORM_UTC = civilDateTimeToUtcTimestamp({ year: 1582, month: 10, day: 15 }, BEIJING_TIMEZONE_HOURS);

/** tyme4ts 的节气 JD 以北京时间标定。先换连续秒，再由 Date 表示 UTC。 */
export function beijingJulianDayToUtcTimestamp(julianDay: number): number {
  return J2000_BEIJING_NOON_UTC + Math.round((julianDay - JulianDay.J2000) * 86_400) * 1000;
}

function utcTimestampToBeijingJulianDay(utcTimestamp: number): number {
  return JulianDay.J2000 + (utcTimestamp - J2000_BEIJING_NOON_UTC) / DAY_MS;
}

const FIRST_SOLAR_DAY_JD = SolarDay.fromYmd(1, 1, 1).getJulianDay().getDay();

/** 历表中的北京日序可直接读取 JD，避开 Date 无法编码的儒略历闰日标签。 */
export function getHistoricalBeijingSolarDayAt(utcTimestamp: number): SolarDay {
  if (!Number.isFinite(new Date(utcTimestamp).getTime())) throw inputError('参考时间不是有效日期。');
  const dayJd = Math.floor(utcTimestampToBeijingJulianDay(utcTimestamp) + 0.5) - 0.5;
  if (dayJd < FIRST_SOLAR_DAY_JD) throw inputError('参考时间早于历表支持的公元 1 年。');
  return JulianDay.fromJulianDay(dayJd).getSolarDay();
}

const solarTermInstants = new Map<number, { jd: JulianDay; utcTimestamp: number; time?: SolarTime }>();

function solarTermInstant(term: SolarTerm) {
  const key = term.getYear() * 24 + term.getIndex();
  let instant = solarTermInstants.get(key);
  if (!instant) {
    const jd = term.getJulianDay();
    instant = { jd, utcTimestamp: beijingJulianDayToUtcTimestamp(jd.getDay()) };
    if (solarTermInstants.size >= 384) solarTermInstants.delete(solarTermInstants.keys().next().value!);
    solarTermInstants.set(key, instant);
  }
  return instant;
}

export function getSolarTermTime(term: SolarTerm): SolarTime {
  const instant = solarTermInstant(term);
  if (instant.time) return instant.time;
  const parts = getHistoricalBeijingDateTimeParts(instant.utcTimestamp);
  return instant.time = parts.year >= 1 ? solarTimeFromCivilParts(parts) : instant.jd.getSolarTime();
}

/** 从连续 JD 直接取整秒，与 getSolarTime 同口径，也支持公元 1 年前的冬至。 */
export function getUtcSolarTermTimestamp(term: SolarTerm): number {
  return solarTermInstant(term).utcTimestamp;
}

const solarTerms = new Map<number, SolarTerm>();

/** 索引可越过 24 项，按历表规则进入相邻节气年。 */
export function getSolarTerm(year: number, index: number): SolarTerm {
  const key = year * 24 + index;
  const cached = solarTerms.get(key);
  if (cached) return cached;
  const term = year <= 0 ? SolarTerm.fromIndex(1, index + (year - 1) * 24) : SolarTerm.fromIndex(year, index);
  if (solarTerms.size >= 384) solarTerms.delete(solarTerms.keys().next().value!);
  solarTerms.set(key, term);
  return term;
}

export function getSolarTermIndex(name: string): number {
  return SolarTerm.NAMES.indexOf(name);
}

type SolarTermBoundary = { term: SolarTerm; utcTimestamp: number };
type SolarTermSelection = 'all' | 'jie' | 'zhongqi' | 'solstice';

export function getSolarTermBoundary(year: number, index: number): SolarTermBoundary {
  const term = getSolarTerm(year, index);
  return { term, utcTimestamp: getUtcSolarTermTimestamp(term) };
}

/** 给定年界及半开候选时段。年界所在秒已经属于新年。 */
export function yearsAtBoundary(year: number, start: number, end: number, boundary: number): number[] {
  if (start >= end) return [];
  if (end <= boundary) return [year - 1];
  return start < boundary ? [year - 1, year] : [year];
}

/** 按顺序返回立春、其后各月交节及下一年的立春。 */
export function getLichunYearBoundaries(year: number) {
  return Array.from({ length: 13 }, (_, index) => {
    const { term, utcTimestamp } = getSolarTermBoundary(year, 3 + 2 * index);
    return { name: term.getName(), timestamp: utcTimestamp };
  });
}

/** 返回 UTC 瞬时所属的半开节气区间。索引 0 是上一历年的冬至。 */
export function getSolarTermBoundaries(utcTimestamp: number, selection: SolarTermSelection = 'all') {
  if (!Number.isFinite(new Date(utcTimestamp).getTime())) throw inputError('交节查询时间无效。');
  const { year, month } = getCivilDateTimeAtFixedOffset(new Date(utcTimestamp));
  if (year < 0 || (year === 0 && month < 12) || year > 10000) throw inputError('交节查询时间超出支持的历表范围。');
  // Adjacent term years can straddle the civil labels at both ends of the
  // supported calendar. JD boundaries do not require a SolarDay in those years.
  let active: SolarTermBoundary | undefined;
  const firstIndex = selection === 'jie' ? 1 : 0;
  const step = selection === 'all' ? 1 : selection === 'solstice' ? 12 : 2;
  for (let termYear = year - 1; termYear <= year + 1; termYear++) {
    const startIndex = termYear < year ? (selection === 'jie' ? 23 : 24 - step) : firstIndex;
    for (let index = startIndex; index < 24; index += step) {
      const boundary = getSolarTermBoundary(termYear, index);
      if (boundary.utcTimestamp > utcTimestamp) return { active, next: boundary };
      active = boundary;
    }
  }
  return { active, next: undefined };
}

export function isPreGregorianReformUtc(utcTimestamp: number): boolean {
  return utcTimestamp < GREGORIAN_REFORM_UTC;
}

/** 混合历标签省略 1582-10-05 至 1582-10-14，转换后按连续 UTC 瞬时比较。 */
export function historicalBeijingLabelToUtcTimestamp(label: number): number {
  if (label >= GREGORIAN_REFORM_UTC) return label;
  const date = new Date(label);
  if (!Number.isFinite(date.getTime())) throw inputError('起课时间无效。');
  const p = getCivilDateTimeAtFixedOffset(date);
  if (p.year === 1582 && p.month === 10 && p.day >= 5 && p.day <= 14) {
    throw inputError('该日期落在 1582 年 10 月儒略历改格里历跳日区间内，历表无此日（illegal solar day）。');
  }
  if (p.year <= 0) {
    const firstBeijingLabel = civilDateTimeToUtcTimestamp({ year: 1, month: 1, day: 1 }, BEIJING_TIMEZONE_HOURS);
    const firstInstant = beijingSolarTimeToUtcTimestamp(SolarTime.fromYmdHms(1, 1, 1, 0, 0, 0));
    return firstInstant + (label - firstBeijingLabel);
  }
  return beijingSolarTimeToUtcTimestamp(solarTimeFromCivilParts(p));
}

/** 构造历史混合历 SolarTime（1582-10-05 至 10-14 为非法跳日，外推格里历请先通过 getProlepticGregorianSolarDay 转换）。 */
export function solarTimeFromCivilParts({ year, month, day, hour, minute, second }: CivilDateTimeParts): SolarTime {
  if (year === 1582 && month === 10 && day >= 5 && day <= 14) {
    throw inputError('该日期落在 1582 年 10 月儒略历改格里历跳日区间内，混合历表无此日（illegal solar day）。');
  }
  return SolarTime.fromYmdHms(year, month, day, hour, minute, second);
}

export function beijingSolarTimeToUtcTimestamp(time: SolarTime): number {
  return beijingJulianDayToUtcTimestamp(time.getJulianDay().getDay());
}

/** 将连续 UTC 瞬时投影为历表混合历制的东八区日期时间字段（直接读取儒略历字段，避免 1500-02-29 等儒略闰日经公历 Date 进位为 3 月 1 日）。 */
export function getHistoricalBeijingDateTimeParts(utcTimestamp: number): CivilDateTimeParts {
  if (utcTimestamp >= GREGORIAN_REFORM_UTC) {
    return getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), BEIJING_TIMEZONE_HOURS);
  }
  const flooredUtc = Math.floor(utcTimestamp / 1000) * 1000;
  // 历表无法构造公元 0 年的 SolarTime。用公元 1 年元旦锚点延伸相邻冬至段。
  const firstBeijingLabel = civilDateTimeToUtcTimestamp({ year: 1, month: 1, day: 1 }, BEIJING_TIMEZONE_HOURS);
  const firstInstant = historicalBeijingLabelToUtcTimestamp(firstBeijingLabel);
  if (flooredUtc < firstInstant) {
    return getCivilDateTimeAtFixedOffset(new Date(firstBeijingLabel + (flooredUtc - firstInstant)), BEIJING_TIMEZONE_HOURS);
  }
  const jd = utcTimestampToBeijingJulianDay(flooredUtc);
  const time = JulianDay.fromJulianDay(jd).getSolarTime();
  return {
    year: time.getYear(),
    month: time.getMonth(),
    day: time.getDay(),
    hour: time.getHour(),
    minute: time.getMinute(),
    second: time.getSecond(),
  };
}

/**
 * 将连续 UTC 瞬时投影为历表混合历制的东八区标签，并以格里历 Date 编码。
 * 注意：JS Date 使用外推格里历，无法无损表示 1582 年前的儒略历百年闰日（如 1500-02-29）；
 * 遇此类日期显式抛错拒绝静默溢出为 3 月 1 日，需读取无损字段请改用 getHistoricalBeijingDateTimeParts。
 */
export function utcTimestampToHistoricalBeijingLabel(utcTimestamp: number): number {
  if (utcTimestamp >= GREGORIAN_REFORM_UTC) return utcTimestamp;
  const parts = getHistoricalBeijingDateTimeParts(utcTimestamp);
  if (parts.month === 2 && parts.day === 29 && daysInGregorianMonth(parts.year, 2) < 29) {
    throw inputError(
      `儒略历百年闰日 ${parts.year}-02-29 无法以格里历 Date 标签无损编码（会溢出为 3 月 1 日），请改用 getHistoricalBeijingDateTimeParts。`,
    );
  }
  return civilDateTimeToUtcTimestamp(parts, BEIJING_TIMEZONE_HOURS);
}

export function resolveActiveJieAt(utcTimestamp: number) {
  const { active } = getSolarTermBoundaries(utcTimestamp, 'jie');
  if (!active) throw new Error('历表无法定位占时之前已交的节。');
  return { jie: active.term, beforeYear1XiaoHan: false };
}

/** 从历表日期标签读取交节，以连续 UTC 比较瞬时。 */
export function resolveActiveJie(st: SolarTime) {
  return resolveActiveJieAt(beijingSolarTimeToUtcTimestamp(st));
}

function jiePillars({ jie }: ReturnType<typeof resolveActiveJie>) {
  const jieName = jie.getName();
  const monthIdx = JIE_TERM_MONTH_INDEX[jieName];
  if (monthIdx === undefined) throw new Error(`历表节气名称异常：${jieName}`);
  const astronomicalYear = getSolarTermYearFromJie(jie.getYear(), jie.getIndex());
  return {
    year: getYearSixtyCycle(astronomicalYear),
    month: getYearMonthGanZhi(astronomicalYear, monthIdx),
    // The year label uses civil numbering. Ganzhi arithmetic uses astronomical numbering.
    solarTermYear: astronomicalYear <= 0 ? astronomicalYear - 1 : astronomicalYear,
    jieName,
  };
}

export function getSolarTermPillarsAt(utcTimestamp: number) {
  return jiePillars(resolveActiveJieAt(utcTimestamp));
}

export function createActiveJieReader() {
  let cached: { start: number; end: number; value: ReturnType<typeof resolveActiveJie> } | undefined;
  return (time: SolarTime) => {
    const timestamp = beijingSolarTimeToUtcTimestamp(time);
    if (cached && cached.start <= timestamp && timestamp < cached.end) return cached.value;
    const value = resolveActiveJieAt(timestamp);
    cached = { start: getUtcSolarTermTimestamp(value.jie), end: getUtcSolarTermTimestamp(getSolarTerm(value.jie.getYear(), value.jie.getIndex() + 2)), value };
    return value;
  };
}

/** 仅向 tyme4ts 读取交节瞬时以定位当前节，四柱全部由自研干支算子（五虎遁/五鼠遁/连续日序）推导。 */
export function getSolarYmdHmsPillars(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  readJie = resolveActiveJie,
): { year: string; month: string; day: string; hour: string; solarTermYear: number; jieName: string } {
  const st = solarTimeFromCivilParts({ year, month, day, hour, minute, second });
  return {
    ...jiePillars(readJie(st)),
    ...getSolarDayHourPillars({ year, month, day, hour }),
  };
}

export function getSolarDayHourPillars({ year, month, day, hour }: Pick<CivilDateTimeParts, 'year' | 'month' | 'day' | 'hour'>) {
  return dayHourFromCivilDay(getSolarYmdDaySixtyCycle(year, month, day), hour);
}

/** 分离读取年月柱（按交节时刻）与日时柱（按当地/排盘时钟）。 */
export function getSplitSolarPillars(
  termClock: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  dayClock: { year: number; month: number; day: number; hour: number },
): { year: string; month: string; day: string; hour: string } {
  const { year, month } = jiePillars(resolveActiveJie(solarTimeFromCivilParts(termClock)));
  return { year, month, ...getSolarDayHourPillars(dayClock) };
}

export function getDivinationTime(date: Date, timezoneOffsetMinutes = 480) {
  if (!Number.isInteger(timezoneOffsetMinutes) || timezoneOffsetMinutes < -720 || timezoneOffsetMinutes > 840) throw inputError('时区偏移必须是 -720 至 840 分钟的整数。');
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp)) throw inputError('起课时间无效。');
  const local = getCivilDateTimeAtFixedOffset(date, timezoneOffsetMinutes / 60);
  if (!Number.isInteger(local.year) || local.year < 1 || local.year > 9999) {
    throw inputError('起课日期须在公元 1 年至 9999 年之间。', 'divinationTime');
  }
  validateCivilDate(local);
  let termPillars: { year: string; month: string };
  try {
    termPillars = getSolarTermPillarsAt(timestamp);
  } catch {
    throw inputError('起课日期超出历表支持范围（公元 1 年至 9999 年）。', 'divinationTime');
  }
  return { ganzhi: { year: termPillars.year, month: termPillars.month, ...dayHourFromCivilDay(civilDayGanZhi(local), local.hour) }, timestamp, timezoneOffsetMinutes };
}
/** 冬至起偶数项为中气，随后一节沿用前一中气的月将。必须传实际已交节气。 */
export function getMonthLeaderForSolarTerm(name: string): string | undefined {
  const index = getSolarTermIndex(name);
  return index < 0 ? undefined : zhongqi[SolarTerm.NAMES[index - index % 2]];
}

export function getMonthLeaderByZhongqi(timestamp: number) {
  const name = getSolarTermBoundaries(timestamp, 'zhongqi').active?.term.getName();
  if (!name || !zhongqi[name]) throw new Error('历表无法定位占时之前已交的中气。');
  return zhongqi[name];
}
/** 最近已交节气，按实际 UTC 交节秒数定位。 */
export function getSolarTermName(timestamp: number) {
  const active = getSolarTermBoundaries(timestamp).active;
  if (!active) throw new Error('历表无法定位占时之前已交的节气。');
  return active.term.getName();
}
