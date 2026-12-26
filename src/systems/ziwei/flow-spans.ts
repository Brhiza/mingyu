import { LunarDay } from 'tyme4ts';
import { createUtcTimestamp } from '../shared/fixed-offset-time';
import type { DayDivideMode } from './types';

const lunarYearBaseCache = new Map<number, number>();

export function lunarYearWallStart(year: number, dayDivide: DayDivideMode) {
  let base = lunarYearBaseCache.get(year);
  if (base === undefined) {
    const first = LunarDay.fromYmd(year, 1, 1).getSolarDay();
    base = createUtcTimestamp(first.getYear(), first.getMonth() - 1, first.getDay());
    if (lunarYearBaseCache.size >= 256) lunarYearBaseCache.delete(lunarYearBaseCache.keys().next().value!);
    lunarYearBaseCache.set(year, base);
  }
  return base - (dayDivide === 'forward' ? 3_600_000 : 0);
}

export { flowSpans } from '../shared/flow-window';
