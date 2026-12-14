import { resolveBirthCivilDay } from '../birth-time';
import { civilBirthdayInYear, resolveCivilDateThreshold, type CivilDateParts } from '../shared/civil-time';
import { flowSpans } from '../shared/flow-window';
import { baziFlowYearForPillar, baziYearWindow, flowYearAtBeijingInstant, type BaziFlowRules } from './flow-boundaries';

/** 周岁取出生地民用生日。虚岁由已核定的年柱起算，流运换年按原盘配置。 */
export function baziAgeWindows(age: number, fullYears: boolean, birth: CivilDateParts,
  zone: { timezone: number; timeZoneId?: string; applyChinaDst?: boolean },
  birthTimestamp: number, birthYearGanZhi: string, rules?: BaziFlowRules) {
  if (!fullYears) {
    const year = baziFlowYearForPillar(birth.year, birthYearGanZhi) + age - 1;
    if (year < 1899 || year > 2200) return [];
    const period = baziYearWindow(year, year + 1, rules);
    // 出生地与北京在换年日可能不同步，虚岁一岁还包括出生后至首个北京年界的零段。
    period.startTimestamp = age === 1 ? birthTimestamp : Math.max(birthTimestamp, period.startTimestamp);
    return period.startTimestamp < period.endTimestamp ? [period] : [];
  }
  const birthday = (years: number) => {
    const day = civilBirthdayInYear(birth, birth.year + years);
    if (zone.applyChinaDst) return [resolveBirthCivilDay(day, zone).startUtcMs];
    const threshold = resolveCivilDateThreshold({ ...day, ...(zone.timeZoneId ? { timeZoneId: zone.timeZoneId } : { timezone: zone.timezone }) });
    return [...threshold.earlyIntervals.flatMap(i => [i.startUtcMs, i.endUtcMs]), threshold.mainStartUtcMs];
  };
  return flowSpans(birthday(age), birthday(age + 1));
}

export function yearsInBaziWindow(window: { startTimestamp: number; endTimestamp: number }, rules?: BaziFlowRules) {
  const first = flowYearAtBeijingInstant(window.startTimestamp, rules);
  const last = flowYearAtBeijingInstant(window.endTimestamp - 1000, rules);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
