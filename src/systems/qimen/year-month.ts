import { mod } from '../shared/declarative';
import { SIXTY_CYCLE } from '../shared/ganzhi-constants';
import {
  beijingSolarTimeToUtcTimestamp,
  getHistoricalBeijingSolarDayAt,
  getSolarTermBoundaries,
  getSolarTermTime,
  solarTimeFromCivilParts,
} from '../calendar';
import { getQimenDayGanZhi } from './calendar-cache';

const cycle = SIXTY_CYCLE;
const baseYear = 1864;
function cycleIndex(value: string, label: string) {
  const index = cycle.indexOf(value);
  if (index < 0) throw new Error(`${label}无效：${value}`);
  return index;
}
function result(index: number) {
  return { isYangDun: false, juShu: [1, 4, 7][index], yuan: ['上元', '中元', '下元'][index] };
}
const MONTH_YUAN_BY_GROUP = [
  { isYangDun: false, juShu: 7, yuan: '中元' }, // 甲子/己卯/甲午/己酉（四仲）→ 中元阴七局
  { isYangDun: false, juShu: 1, yuan: '上元' }, // 己巳/甲申/己亥/甲寅（四孟）→ 上元阴一局
  { isYangDun: false, juShu: 4, yuan: '下元' }, // 甲戌/己丑/甲辰/己未（四季）→ 下元阴四局
] as const;
/** 月家按《奇门遁甲统宗》/《遁甲演义》五年三元定局：甲己遇四孟上元阴一、四仲中元阴七、四季下元阴四。 */
export function getMonthQimenJuShu(monthGanZhi: string, yearGanZhi: string) {
  cycleIndex(monthGanZhi, '月干支');
  return { ...MONTH_YUAN_BY_GROUP[Math.floor(cycleIndex(yearGanZhi, '年干支') / 5) % 3] };
}
/** 年家按实际年所处一百八十年周期取三元。 */
export function getYearQimenJuShu(yearGanZhi: string, solarYear?: number) {
  const index = cycleIndex(yearGanZhi, '年干支');
  if (solarYear !== undefined && !Number.isInteger(solarYear)) throw new Error(`无法识别公历年份：${solarYear}`);
  const year = solarYear === undefined ? baseYear + index : [solarYear, solarYear - 1, solarYear + 1].find((candidate) => mod(candidate - baseYear, 60) === index);
  if (year === undefined) throw new Error(`公历年与年干支不匹配：${solarYear}、${yearGanZhi}`);
  return result(Math.floor(mod(year - baseYear, 180) / 60));
}

const TONGZONG_DAY_JU = {
  冬至: [1, 7, 4],
  夏至: [9, 3, 6],
} as const;
const TONGZONG_YUAN_NAMES = ['上元', '中元', '下元'] as const;

/**
 * 《奇门遁甲统宗》日家奇门冬夏至甲子三元循环对照：
 * 冬至后首个甲子日起阳遁一七四、夏至后首个甲子日起阴遁九三六，每六十日为一元；
 * 至日后未交新甲子前，仍承上一至节下元。
 */
export function getTongzongDayQimenJuShu(solar: {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
}) {
  const parts = { hour: 12, minute: 0, second: 0, ...solar };
  const time = solarTimeFromCivilParts(parts);
  const today = parts.hour >= 23 ? time.getSolarDay().next(1) : time.getSolarDay();
  const timestamp = beijingSolarTimeToUtcTimestamp(time);
  const { active } = getSolarTermBoundaries(timestamp, 'solstice');
  if (!active) throw new Error('历表无法定位占时之前的冬至或夏至。');

  const solsticeDay = (term: typeof active.term) => {
    const t = getSolarTermTime(term);
    return t.getHour() >= 23 ? t.getSolarDay().next(1) : t.getSolarDay();
  };
  const firstJiaZiOnOrAfter = (day: ReturnType<typeof getHistoricalBeijingSolarDayAt>) => {
    const idx = cycleIndex(getQimenDayGanZhi(day), '日干支');
    return day.next((60 - idx) % 60);
  };
  const dayDiff = (from: ReturnType<typeof getHistoricalBeijingSolarDayAt>, to: ReturnType<typeof getHistoricalBeijingSolarDayAt>) =>
    Math.round(Number(to.getJulianDay()) - Number(from.getJulianDay()));

  const activeName = active.term.getName() as '冬至' | '夏至';
  const activeStart = firstJiaZiOnOrAfter(solsticeDay(active.term));
  let cycleSolstice = activeName;
  let cycleStart = activeStart;
  if (today.isBefore(activeStart)) {
    const prevTerm = active.term.next(-12);
    cycleSolstice = prevTerm.getName() as '冬至' | '夏至';
    cycleStart = firstJiaZiOnOrAfter(solsticeDay(prevTerm));
  }
  const daysElapsed = dayDiff(cycleStart, today);
  const yuanIndex = Math.min(2, Math.floor(daysElapsed / 60));
  const isYangDun = cycleSolstice === '冬至';
  return {
    isYangDun,
    juShu: TONGZONG_DAY_JU[cycleSolstice][yuanIndex],
    yuan: TONGZONG_YUAN_NAMES[yuanIndex],
    solstice: cycleSolstice,
    cycleStartDayGanZhi: getQimenDayGanZhi(cycleStart),
    daysIntoCycle: daysElapsed + 1,
  };
}
