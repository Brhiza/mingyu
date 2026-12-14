import { inputError } from '../../core/domain-error-base';
import { hourBranchIndex } from '../shared/shichen';
import tables from './flow-data.json';
import { SolarDay } from 'tyme4ts';
import { getJulianDaySixtyCycleIndex, getSolarTerm, getSolarTermBoundary, getSolarTermPillarsAt, getSolarTermTime } from '../calendar';
import { solarDayNineStarPosition } from '../almanac/rules';
import { EARTHLY_BRANCHES, getMonthNineStar, getYearNineStar } from '../ganzhi-foundation';
import { createUtcTimestamp, resolveCivilTime } from '../shared/civil-time';
import { formatBeijingInterval, splitTimeWindow } from '../shared/flow-window';
import { flyStars } from './foundation';

const starNames = tables.starNames;

export function solarYearPlate(year: number) {
  const centerStar = getYearNineStar(year);
  return { year, centerStar, starName: starNames[centerStar - 1], plate: flyStars(centerStar, '顺飞') };
}

/** 流年按立春节气年取星，不把公历年初自动当作新流年。 */
export function yearFlyingStar(year: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw inputError('流年须在 1900 至 2100 之间。', 'flow.year');
  return { ...solarYearPlate(year), rule: '以所指定立春节气年取年紫白，顺飞九宫。' };
}

/** 按给定瞬时所属节气月取月紫白。 */
export function monthFlyingStarAt(utcTimestamp: number) {
  const pillars = getSolarTermPillarsAt(utcTimestamp);
  const { solarTermYear } = pillars;
  const yearBranch = pillars.year[1];
  const monthBranch = pillars.month[1];
  const centerStar = getMonthNineStar(yearBranch, monthBranch);
  return { solarTermYear, monthBranch, monthGanZhi: pillars.month,
    centerStar, starName: starNames[centerStar - 1], plate: flyStars(centerStar, '顺飞'), yearPlate: solarYearPlate(solarTermYear) };
}

/** 公历月只含一次交节，前后按实际节月所属流年重取年星。 */
export function monthFlyingStarSegments(year: number, month: number) {
  const jie = getSolarTermBoundary(year, month * 2 - 1);
  const window = {
    startTimestamp: createUtcTimestamp(year, month - 1, 1, -8),
    endTimestamp: createUtcTimestamp(year, month, 1, -8),
  };
  return splitTimeWindow(window, [jie.utcTimestamp]).map(part => ({
    ...part,
    span: formatBeijingInterval(part),
    jie: jie.term.getName(),
    ...monthFlyingStarAt(part.startTimestamp),
  }));
}

function resolveFlowDate(year: number, month: number, day: number, hour: number | undefined, scope: '流月' | '流日' | '流时', minute?: number, second?: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw inputError(`${scope}年份须在 1900 至 2100 之间。`, 'flow.year');
  if (hour === undefined && minute !== undefined || minute === undefined && second !== undefined) {
    throw inputError('流时须依次提供时、分、秒。', 'flow');
  }
  const instant = resolveCivilTime({ year, month, day, hour: hour ?? 12, minute: minute ?? 0, second: second ?? 0, timezone: 8 }).utcTimestamp;
  const base = SolarDay.fromYmd(year, month, day);
  const clock = hour === undefined ? '正午（未提供时刻，不排流时）'
    : [hour, minute ?? 0, second ?? 0].map(value => String(value).padStart(2, '0')).join(':');
  return { year, month, day, hour, minute: minute ?? 0, second: second ?? 0, clock, instant, solarDay: hour === 23 ? base.next(1) : base };
}

type FlowDate = ReturnType<typeof resolveFlowDate>;

/** 流月按所给北京时刻取盘；仅传日期取正午。 */
export function monthFlyingStar(year: number, month: number, day: number, hour?: number, minute?: number, second?: number) {
  return monthAt(resolveFlowDate(year, month, day, hour, '流月', minute, second));
}

function monthAt({ year, month, day, hour, minute, second, instant, clock }: FlowDate) {
  const jie = getSolarTerm(year, month * 2 - 1);
  const jieDay = getSolarTermTime(jie).getSolarDay();
  const onJieDay = jieDay.getMonth() === month && jieDay.getDay() === day;
  return { date: { year, month, day, ...(hour !== undefined ? { hour, minute, second } : {}) }, clock, ...monthFlyingStarAt(instant),
    rule: `按北京时间${year}年${month}月${day}日${clock}所属节气月取月紫白${onJieDay ? `；该日${jie.getName()}交节，前后属不同节气月` : ''}。` };
}

/** 冬至至夏至前（含跨公历年冬至后）为阳遁顺飞，夏至至冬至前为阴遁逆飞。 */
function isYangDunSolarDay(solarDay: SolarDay): boolean {
  const year = solarDay.getYear();
  const prevDongZhi = getSolarTermTime(getSolarTerm(year, 0)).getSolarDay();
  const xiaZhi = getSolarTermTime(getSolarTerm(year, 12)).getSolarDay();
  const nextDongZhi = getSolarTermTime(getSolarTerm(year + 1, 0)).getSolarDay();
  return !solarDay.isBefore(nextDongZhi) || (!solarDay.isBefore(prevDongZhi) && solarDay.isBefore(xiaZhi));
}

/** 流日紫白九星（与值日九星统一以冬至/夏至前后最近甲子日分阳遁顺飞、阴遁逆飞；传入 23 时按子初换入次日）。 */
export function dayFlyingStar(year: number, month: number, day: number, hour?: number) {
  const date = resolveFlowDate(year, month, day, hour, '流日');
  return dayAt(date, solarDayNineStarPosition(date.solarDay));
}

function dayAt({ year, month, day, hour }: FlowDate, { yang: isYangDun, index }: ReturnType<typeof solarDayNineStarPosition>) {
  const centerStar = index + 1;
  const direction = isYangDun ? '顺飞' as const : '逆飞' as const;
  return {
    date: { year, month, day },
    centerStar,
    starName: starNames[centerStar - 1],
    direction,
    plate: flyStars(centerStar, direction),
    rule: `按${isYangDun ? '冬至前后最近甲子日阳遁顺飞' : '夏至前后最近甲子日阴遁逆飞'}起流日紫白${hour === 23 ? '（23时按子初换入次日）' : ''}。`,
  };
}

/** 流时紫白九星（仲、季、孟日子时，阳遁一、四、七起顺飞，阴遁九、六、三起逆飞）。 */
export function hourFlyingStar(year: number, month: number, day: number, hour: number, hourDunMode: 'solstice' | 'nearest-jiazi' = 'solstice') {
  return hourAt(resolveFlowDate(year, month, day, hour, '流时'), hourDunMode);
}

function hourAt({ year, month, day, hour, minute, second, clock, solarDay }: FlowDate, hourDunMode: 'solstice' | 'nearest-jiazi', dailyYang?: boolean) {
  if (hour === undefined) throw inputError('流时须提供小时。', 'flow.hour');
  const isYangDun = hourDunMode === 'nearest-jiazi' ? dailyYang ?? solarDayNineStarPosition(solarDay).yang : isYangDunSolarDay(solarDay);
  const dayIndex = getJulianDaySixtyCycleIndex(solarDay.getJulianDay().getDay()) % 12;
  const dayBranch = EARTHLY_BRANCHES[dayIndex];
  const hourIndex = hourBranchIndex(hour);
  const baseIdx = [8, 5, 2][dayIndex % 3];
  const rawIndex = isYangDun ? 8 + hourIndex - baseIdx : baseIdx - hourIndex;
  const centerStar = (((rawIndex % 9) + 9) % 9) + 1;
  const direction = isYangDun ? '顺飞' as const : '逆飞' as const;
  return {
    date: { year, month, day, hour, minute, second }, clock,
    dayBranch,
    centerStar,
    starName: starNames[centerStar - 1],
    direction,
    plate: flyStars(centerStar, direction),
    rule: hourDunMode === 'nearest-jiazi'
      ? `流时与日家紫白按同一日界，以${isYangDun ? '冬至前后最近甲子日换阳遁顺飞' : '夏至前后最近甲子日换阴遁逆飞'}，按日支仲、季、孟起星${hour === 23 ? '，23时按子初换入次日日支' : ''}。`
      : `按${isYangDun ? '冬至后阳遁顺飞' : '夏至后阴遁逆飞'}与日支仲、季、孟起流时紫白（以节气日换遁，${hour === 23 ? '23时按子初换入次日日支，' : ''}与日家紫白按最近甲子日换遁口径不同）。`,
  };
}

/** 年月依真实交节，日时依子初；仅最近甲子流时法与流日共用换遁点。 */
export function dateFlyingStars(date: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number }, hourDunMode: 'solstice' | 'nearest-jiazi' = 'solstice') {
  const basis = resolveFlowDate(date.year, date.month, date.day, date.hour, '流月', date.minute, date.second);
  const month = monthAt(basis);
  const position = solarDayNineStarPosition(basis.solarDay);
  return {
    year: month.yearPlate, month, day: dayAt(basis, position),
    hour: date.hour === undefined ? null : hourAt(basis, hourDunMode, position.yang),
  };
}
