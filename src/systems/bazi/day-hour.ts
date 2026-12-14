import { civilDayGanZhi, dayHourFromCivilDay } from '../shared/day-cycle';
import type { CivilDateTimeParts } from '../shared/fixed-offset-time';
import type { BaziRules } from './pillars';

type Rules = Pick<BaziRules, 'ziHourMode' | 'nightZiStemMode'>;

/** 日干支取自当天未进晚子的民用日，起时干与换日同时按原盘规则处理。 */
export function baziDayHourFromCivilDay(day: string, hour: number, rules?: Rules) {
  return dayHourFromCivilDay(day, hour, rules?.ziHourMode === 'split-zi' ? '00:00' : '23:00', rules?.nightZiStemMode);
}

export function resolveBaziDayHour(
  clock: Pick<CivilDateTimeParts, 'year' | 'month' | 'day' | 'hour'>,
  rules: Rules,
) {
  return baziDayHourFromCivilDay(civilDayGanZhi(clock), clock.hour, rules);
}
