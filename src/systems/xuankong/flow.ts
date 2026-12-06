import { inputError } from '../../core/domain-error-base';
import tables from './flow-data.json';
import { SolarDay } from 'tyme4ts';
import { getSolarDayHourPillars, getSolarTerm, getSolarTermPillarsAt, getSolarTermTime } from '../calendar';
import { getSolarDayNineStar, isSolarDayNineStarYangDun } from '../almanac/rules';
import { getBranchIndex, getMonthNineStar, getYearNineStar } from '../ganzhi-foundation';
import { resolveCivilTime } from '../shared/civil-time';
import { flyStars } from './foundation';

const starNames = tables.starNames;

function annual(year: number) {
  const centerStar = getYearNineStar(year);
  return { year, centerStar, starName: starNames[centerStar - 1], plate: flyStars(centerStar, '顺飞') };
}

/** 流年按立春节气年取星，不把公历年初自动当作新流年。 */
export function yearFlyingStar(year: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw inputError('流年须在 1900 至 2100 之间。', 'flow.year');
  return { ...annual(year), rule: '以所指定立春节气年取年紫白，顺飞九宫。' };
}

/** 按给定瞬时所属节气月取月紫白。 */
export function monthFlyingStarAt(utcTimestamp: number) {
  const pillars = getSolarTermPillarsAt(utcTimestamp);
  const { solarTermYear } = pillars;
  const yearBranch = pillars.year[1];
  const monthBranch = pillars.month[1];
  const centerStar = getMonthNineStar(yearBranch, monthBranch);
  return { solarTermYear, monthBranch,
    centerStar, starName: starNames[centerStar - 1], plate: flyStars(centerStar, '顺飞'), yearPlate: annual(solarTermYear) };
}

/** 流月按北京时间所给整点取盘；日期精度取正午。 */
export function monthFlyingStar(year: number, month: number, day: number, hour?: number) {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw inputError('流月年份须在 1900 至 2100 之间。', 'flow.year');
  const instant = resolveCivilTime({ year, month, day, hour: hour ?? 12, minute: 0, second: 0, timezone: 8 }).utcTimestamp;
  const jie = getSolarTerm(year, month * 2 - 1);
  const jieDay = getSolarTermTime(jie).getSolarDay();
  const onJieDay = jieDay.getMonth() === month && jieDay.getDay() === day;
  return { date: { year, month, day, ...(hour !== undefined ? { hour } : {}) }, ...monthFlyingStarAt(instant),
    rule: `按北京时间${hour === undefined ? '正午' : `${hour}时`}所属节气月取月紫白${onJieDay ? `；该日${jie.getName()}交节，前后可能属不同节气月` : ''}。` };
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
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw inputError('流日年份须在 1900 至 2100 之间。', 'flow.year');
  resolveCivilTime({ year, month, day, hour: hour ?? 12, minute: 0, second: 0, timezone: 8 });
  const baseDay = SolarDay.fromYmd(year, month, day);
  const solarDay = hour === 23 ? baseDay.next(1) : baseDay;
  const isYangDun = isSolarDayNineStarYangDun(solarDay);
  const nine = getSolarDayNineStar(solarDay);
  const centerStar = ['一', '二', '三', '四', '五', '六', '七', '八', '九'].indexOf(nine.name) + 1;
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

/** 流时紫白九星（冬至后甲己仲日一白起子顺飞、夏至后九紫起子逆飞）。 */
export function hourFlyingStar(year: number, month: number, day: number, hour: number, hourDunMode: 'solstice' | 'nearest-jiazi' = 'solstice') {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw inputError('流时年份须在 1900 至 2100 之间。', 'flow.year');
  resolveCivilTime({ year, month, day, hour, minute: 0, second: 0, timezone: 8 });
  const baseDay = SolarDay.fromYmd(year, month, day);
  const solarDay = hour === 23 ? baseDay.next(1) : baseDay;
  const isYangDun = hourDunMode === 'nearest-jiazi' ? isSolarDayNineStarYangDun(solarDay) : isYangDunSolarDay(solarDay);
  const dayBranch = getSolarDayHourPillars({ year, month, day, hour }).day[1];
  const hourBranchIndex = Math.floor((hour + 1) / 2) % 12;
  const baseIdx = [8, 5, 2][getBranchIndex(dayBranch) % 3];
  const rawIndex = isYangDun ? 8 + hourBranchIndex - baseIdx : baseIdx - hourBranchIndex;
  const centerStar = (((rawIndex % 9) + 9) % 9) + 1;
  const direction = isYangDun ? '顺飞' as const : '逆飞' as const;
  return {
    date: { year, month, day, hour },
    dayBranch,
    centerStar,
    starName: starNames[centerStar - 1],
    direction,
    plate: flyStars(centerStar, direction),
    rule: hourDunMode === 'nearest-jiazi'
      ? `流时与日家紫白按同一公历日，以${isYangDun ? '冬至前后最近甲子日换阳遁顺飞' : '夏至前后最近甲子日换阴遁逆飞'}，按日支仲孟季起星${hour === 23 ? '，23时按子初换入次日日支' : ''}。`
      : `按${isYangDun ? '冬至后阳遁顺飞' : '夏至后阴遁逆飞'}与日支仲孟季起流时紫白（以节气日换遁，${hour === 23 ? '23时按子初换入次日日支，' : ''}与日家紫白按最近甲子日换遁口径不同）。`,
  };
}
