import { getHourSixtyCycle, getSixtyCycleIndex, getSixtyCycleName, stepSixtyCycle } from '../ganzhi-foundation';
import { civilDateTimeToUtcTimestamp, type CivilDateParts, type CivilDateTimeParts } from './fixed-offset-time';
import { J2000_JD, timestampToJulianDay } from './julian-day';

// 同一连续日序：2000-01-01 正午为戊午，回退 36524 天即 1900-01-01 甲戌。
const J2000_DAY_INDEX = getSixtyCycleIndex('戊午');
type DayClock = Pick<CivilDateTimeParts, 'year' | 'month' | 'day' | 'hour'>;

/** 输入已经投影到目标历日的 JD。午夜换日，时辰规则另计。 */
export function getJulianDaySixtyCycleIndex(julianDay: number): number {
  const index = J2000_DAY_INDEX + Math.floor(julianDay + 0.5) - J2000_JD;
  return ((index % 60) + 60) % 60;
}

/** ISO/IANA 民用日期走外推格里历，不调用混合历表的年月日构造器。 */
export function prolepticGregorianDateToJulianDay({ year, month, day }: CivilDateParts) {
  return timestampToJulianDay(civilDateTimeToUtcTimestamp({ year, month, day }, 0));
}

export function civilDayGanZhi(date: CivilDateParts) {
  return getSixtyCycleName(getJulianDaySixtyCycleIndex(prolepticGregorianDateToJulianDay(date)));
}

export function dayGanZhiAtHour(civilDay: string, hour: number, midnight = false) {
  return !midnight && hour >= 23 ? stepSixtyCycle(civilDay, 1) : civilDay;
}

export function getProlepticGregorianDaySixtyCycle(local: DayClock): string {
  return dayGanZhiAtHour(civilDayGanZhi(local), local.hour);
}

/** 入参必须是民用当天的日干支。零点换日时允许另选晚子时干按哪一天起。 */
export function dayHourFromCivilDay(
  civilDay: string, hour: number, boundary: '23:00' | '00:00' = '23:00',
  lateZiStem: 'current-day' | 'next-day' = 'next-day',
) {
  const day = dayGanZhiAtHour(civilDay, hour, boundary === '00:00');
  const stemDay = hour === 23 && boundary === '00:00' && lateZiStem === 'next-day'
    ? stepSixtyCycle(civilDay, 1) : day;
  return { day, hour: getHourSixtyCycle(stemDay, hour) };
}
