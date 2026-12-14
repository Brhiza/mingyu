import { LunarDay } from 'tyme4ts';
import { createUtcTimestamp } from '../shared/fixed-offset-time';
import type { DayDivideMode } from './types';

export function lunarYearWallStart(year: number, dayDivide: DayDivideMode) {
  const first = LunarDay.fromYmd(year, 1, 1).getSolarDay();
  return createUtcTimestamp(first.getYear(), first.getMonth() - 1, first.getDay()) - (dayDivide === 'forward' ? 3_600_000 : 0);
}

export { flowSpans } from '../shared/flow-window';
