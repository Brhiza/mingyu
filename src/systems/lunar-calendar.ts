import { LunarDay, SolarDay } from 'tyme4ts';
import { getHistoricalBeijingSolarDayAt } from './calendar';
import { BEIJING_TIMEZONE_HOURS, assertFixedTimezoneHours, shiftUtcTimestampByTimezone, type CivilDateParts } from './shared/civil-time';

/** 输入为历表日期标签，沿用儒略历至 1582-10-04、格里历自 1582-10-15 起。 */
export function getLunarDayForSolarDate({ year, month, day }: CivilDateParts): LunarDay {
  return SolarDay.fromYmd(year, month, day).getLunarDay();
}

/** 将瞬时投影到指定偏移的历表日期，子初换日由调用方决定。 */
export function getLunarDayAt(utcTimestamp: number, timezone = BEIJING_TIMEZONE_HOURS): LunarDay {
  assertFixedTimezoneHours(timezone);
  const shifted = shiftUtcTimestampByTimezone(utcTimestamp, timezone - BEIJING_TIMEZONE_HOURS);
  return getHistoricalBeijingSolarDayAt(shifted).getLunarDay();
}

/** signedMonth 为负数时表示闰月，与历表的月序一致。 */
export function getSolarDateFromLunarDate(year: number, signedMonth: number, day: number): CivilDateParts {
  const solar = LunarDay.fromYmd(year, signedMonth, day).getSolarDay();
  return { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() };
}

/** 以历表同一农历月的首日与月长复用朔、闰月计算。 */
export function createLunarDateReader() {
  let month: { year: number; signedMonth: number; start: SolarDay; length: number; label: string } | undefined;
  return (solar: SolarDay) => {
    let offset = month ? solar.subtract(month.start) : -1;
    if (!month || offset < 0 || offset >= month.length) {
      const lunar = solar.getLunarDay();
      const lunarMonth = lunar.getLunarMonth();
      offset = lunar.getDay() - 1;
      month = { year: lunar.getYear(), signedMonth: lunar.getMonth(), start: solar.next(-offset),
        length: lunarMonth.getDayCount(), label: lunarMonth.toString() };
    }
    return { year: month.year, signedMonth: month.signedMonth, day: offset + 1, monthLength: month.length,
      label: month.label + LunarDay.NAMES[offset] };
  };
}
