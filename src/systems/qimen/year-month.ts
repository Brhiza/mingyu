import { mod } from '../shared/declarative';
import { SIXTY_CYCLE } from '../shared/ganzhi-constants';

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
