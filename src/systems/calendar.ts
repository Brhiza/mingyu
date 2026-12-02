import { JulianDay, SolarDay, SolarTerm, SolarTime } from 'tyme4ts';
import {
  BEIJING_TIMEZONE_HOURS,
  civilDateTimeToUtcTimestamp,
  getCivilDateTimeAtFixedOffset,
  validateCivilDate,
  type CivilDateTimeParts,
} from './shared/civil-time';
import {
  HEAVENLY_STEMS as BASE_HEAVENLY_STEMS,
  EARTHLY_BRANCHES as BASE_EARTHLY_BRANCHES,
  JIE_TERM_MONTH_INDEX,
  getHourSixtyCycle,
  getSixtyCycleIndex,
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

const DAY_GANZHI_ANCHOR_SOLAR = SolarDay.fromYmd(1900, 1, 1);
const DAY_GANZHI_ANCHOR_INDEX = getSixtyCycleIndex('甲戌');
const zhongqi: Record<string, string> = { 雨水: '亥', 春分: '戌', 谷雨: '酉', 小满: '申', 夏至: '未', 大暑: '午', 处暑: '巳', 秋分: '辰', 霜降: '卯', 小雪: '寅', 冬至: '丑', 大寒: '子' };

/** 历表日期采用儒略历至 1582-10-04，格里历自 1582-10-15 起。子初进次日。 */
export function getSolarYmdDaySixtyCycle(year: number, month: number, day: number, hour = 12): string {
  return getSixtyCycleName(getJulianDaySixtyCycleIndex(SolarDay.fromYmd(year, month, day).getJulianDay().getDay()) + (hour >= 23 ? 1 : 0));
}

const DAY_GANZHI_ANCHOR_JDN = Math.floor(DAY_GANZHI_ANCHOR_SOLAR.getJulianDay().getDay() + 0.5);

export function getJulianDaySixtyCycleIndex(julianDay: number): number {
  const index = DAY_GANZHI_ANCHOR_INDEX + Math.floor(julianDay + 0.5) - DAY_GANZHI_ANCHOR_JDN;
  return ((index % 60) + 60) % 60;
}

/** IANA 和 ISO 民用钟表使用外推格里历，含 1582-10-05 至 1582-10-14。 */
export function getProlepticGregorianDaySixtyCycle(local: Pick<CivilDateTimeParts, 'year' | 'month' | 'day' | 'hour'>): string {
  const day = civilDateTimeToUtcTimestamp({ year: local.year, month: local.month, day: local.day }, 0) / 86_400_000 + 2_440_587.5;
  return getSixtyCycleName(getJulianDaySixtyCycleIndex(day) + (local.hour >= 23 ? 1 : 0));
}

const J2000_BEIJING_NOON_UTC = civilDateTimeToUtcTimestamp({ year: 2000, month: 1, day: 1, hour: 12 }, BEIJING_TIMEZONE_HOURS);
const GREGORIAN_REFORM_UTC = civilDateTimeToUtcTimestamp({ year: 1582, month: 10, day: 15 }, BEIJING_TIMEZONE_HOURS);

/** tyme4ts 的节气 JD 以北京时间标定。先换连续秒，再由 Date 表示 UTC。 */
export function beijingJulianDayToUtcTimestamp(julianDay: number): number {
  return J2000_BEIJING_NOON_UTC + Math.round((julianDay - JulianDay.J2000) * 86_400) * 1000;
}

/** 历表中的北京日序可直接读取 JD，避开 Date 无法编码的儒略历闰日标签。 */
export function getHistoricalBeijingSolarDayAt(utcTimestamp: number): SolarDay {
  if (!Number.isFinite(new Date(utcTimestamp).getTime())) throw new Error('参考时间不是有效日期。');
  const jd = JulianDay.J2000 + (utcTimestamp - J2000_BEIJING_NOON_UTC) / 86_400_000;
  return JulianDay.fromJulianDay(Math.floor(jd + 0.5) - 0.5).getSolarDay();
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
  return instant.time ??= instant.jd.getSolarTime();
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
  const term = SolarTerm.fromIndex(year, index);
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

/** 按顺序返回立春、其后各月交节及下一年的立春。 */
export function getLichunYearBoundaries(year: number) {
  return Array.from({ length: 13 }, (_, index) => {
    const { term, utcTimestamp } = getSolarTermBoundary(year, 3 + 2 * index);
    return { name: term.getName(), timestamp: utcTimestamp };
  });
}

/** 返回 UTC 瞬时所属的半开节气区间。索引 0 是上一历年的冬至。 */
export function getSolarTermBoundaries(utcTimestamp: number, selection: SolarTermSelection = 'all') {
  if (!Number.isFinite(new Date(utcTimestamp).getTime())) throw new Error('交节查询时间无效。');
  const { year } = getCivilDateTimeAtFixedOffset(new Date(utcTimestamp));
  if (year < 0 || year > 10000) throw new Error('交节查询时间超出支持的历表范围。');
  // Adjacent term years can straddle the civil labels at both ends of the
  // supported calendar. JD boundaries do not require a SolarDay in those years.
  let active: SolarTermBoundary | undefined;
  const firstIndex = selection === 'jie' ? 1 : 0;
  const step = selection === 'all' ? 1 : selection === 'solstice' ? 12 : 2;
  for (let termYear = Math.max(0, year - 1); termYear <= year + 1; termYear++) {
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
  if (!Number.isFinite(date.getTime())) throw new Error('起课时间无效。');
  const p = getCivilDateTimeAtFixedOffset(date);
  return beijingSolarTimeToUtcTimestamp(solarTimeFromCivilParts(p));
}

export function solarTimeFromCivilParts({ year, month, day, hour, minute, second }: CivilDateTimeParts): SolarTime {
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
  // 历表无法构造公元 0 年的 SolarTime。用公元 1 年元旦锚点延伸相邻冬至段。
  const firstBeijingLabel = civilDateTimeToUtcTimestamp({ year: 1, month: 1, day: 1 }, BEIJING_TIMEZONE_HOURS);
  const firstInstant = historicalBeijingLabelToUtcTimestamp(firstBeijingLabel);
  if (utcTimestamp < firstInstant) {
    return getCivilDateTimeAtFixedOffset(new Date(firstBeijingLabel + (utcTimestamp - firstInstant)), BEIJING_TIMEZONE_HOURS);
  }
  const jd = JulianDay.J2000 + (utcTimestamp - J2000_BEIJING_NOON_UTC) / 86_400_000;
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

/** 将连续 UTC 瞬时投影为历表混合历制的东八区标签，并以 Date 编码。 */
export function utcTimestampToHistoricalBeijingLabel(utcTimestamp: number): number {
  if (utcTimestamp >= GREGORIAN_REFORM_UTC) return utcTimestamp;
  return civilDateTimeToUtcTimestamp(getHistoricalBeijingDateTimeParts(utcTimestamp), BEIJING_TIMEZONE_HOURS);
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
  const ganzhi = getSolarYmdDaySixtyCycle(year, month, day, hour);
  return { day: ganzhi, hour: getHourSixtyCycle(ganzhi, hour) };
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
  if (!Number.isInteger(timezoneOffsetMinutes) || timezoneOffsetMinutes < -720 || timezoneOffsetMinutes > 840) throw new Error('时区偏移必须是 -720 至 840 分钟的整数。');
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp)) throw new Error('起课时间无效。');
  const local = getCivilDateTimeAtFixedOffset(date, timezoneOffsetMinutes / 60);
  validateCivilDate(local);
  const { year, month } = getSolarTermPillarsAt(timestamp);
  const day = getProlepticGregorianDaySixtyCycle(local);
  return { ganzhi: { year, month, day, hour: getHourSixtyCycle(day, local.hour) }, timestamp, timezoneOffsetMinutes };
}
/** 按历法改革前旧式儒略历标签口径推导四柱，仅用于历史存盘验真。 */
export function getLegacyDivinationTime(date: Date, timezoneOffsetMinutes = 480) {
  if (!Number.isInteger(timezoneOffsetMinutes) || timezoneOffsetMinutes < -720 || timezoneOffsetMinutes > 840) throw new Error('时区偏移必须是 -720 至 840 分钟的整数。');
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp)) throw new Error('起课时间无效。');
  const p = getCivilDateTimeAtFixedOffset(date);
  const local = getCivilDateTimeAtFixedOffset(date, timezoneOffsetMinutes / 60);
  return { ganzhi: getSplitSolarPillars(p, local), timestamp, timezoneOffsetMinutes };
}
export function getMonthLeaderByZhongqi(timestamp: number) {
  const name = getSolarTermBoundaries(timestamp, 'zhongqi').active?.term.getName();
  if (!name || !zhongqi[name]) throw new Error('历表无法定位占时之前已交的中气。');
  return zhongqi[name];
}
export function getLegacyMonthLeaderByZhongqi(timestamp: number) {
  return getMonthLeaderByZhongqi(historicalBeijingLabelToUtcTimestamp(timestamp));
}
/** 最近已交节气，按实际 UTC 交节秒数定位。 */
export function getSolarTermName(timestamp: number) {
  const active = getSolarTermBoundaries(timestamp).active;
  if (!active) throw new Error('历表无法定位占时之前已交的节气。');
  return active.term.getName();
}
export function getLegacySolarTermName(timestamp: number) {
  return solarTimeFromCivilParts(getCivilDateTimeAtFixedOffset(new Date(timestamp))).getTerm().getName();
}
