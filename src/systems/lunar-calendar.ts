import { LunarDay, SolarDay } from 'tyme4ts';
import { inputError } from '../core/domain-error-base';
import { beijingJulianDayToUtcTimestamp, getHistoricalBeijingSolarDayAt } from './calendar';
import { createUtcTimestamp, BEIJING_TIMEZONE_HOURS, assertFixedTimezoneHours, getCivilDateTimeAtFixedOffset, shiftUtcTimestampByTimezone, type CivilDateParts } from './shared/civil-time';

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
  if (!Number.isInteger(year) || !Number.isInteger(signedMonth) || !Number.isInteger(day)) {
    throw inputError('农历年月日须为整数。', 'birth');
  }
  let solar: SolarDay;
  try {
    solar = LunarDay.fromYmd(year, signedMonth, day).getSolarDay();
  } catch {
    const monthLabel = `${signedMonth < 0 ? '闰' : ''}${Math.abs(signedMonth)}月`;
    throw inputError(`农历日期无效：${year}年${monthLabel}${day}日不存在或超出历表支持范围。`, 'birth');
  }
  const sYear = solar.getYear(), sMonth = solar.getMonth(), sDay = solar.getDay();
  if (sYear > 1582 || (sYear === 1582 && (sMonth > 10 || (sMonth === 10 && sDay >= 15)))) {
    return { year: sYear, month: sMonth, day: sDay };
  }
  const { year: gYear, month: gMonth, day: gDay } = getCivilDateTimeAtFixedOffset(
    new Date(beijingJulianDayToUtcTimestamp(solar.getJulianDay().getDay())),
    BEIJING_TIMEZONE_HOURS,
  );
  return { year: gYear, month: gMonth, day: gDay };
}

/** 以历表同一农历月的首日与月长复用朔、闰月计算。 */
export function createLunarDateReader() {
  type CachedMonth = { year: number; signedMonth: number; start: SolarDay; length: number; label: string };
  const months: CachedMonth[] = [];
  return (solar: SolarDay) => {
    for (let i = 0; i < months.length; i++) {
      const month = months[i]!;
      const offset = solar.subtract(month.start);
      if (offset >= 0 && offset < month.length) {
        if (i > 0) {
          months.splice(i, 1);
          months.unshift(month);
        }
        return { year: month.year, signedMonth: month.signedMonth, day: offset + 1, monthLength: month.length,
          label: month.label + LunarDay.NAMES[offset] };
      }
    }
    const lunar = solar.getLunarDay();
    const lunarMonth = lunar.getLunarMonth();
    const offset = lunar.getDay() - 1;
    const solarYear = solar.getYear(), solarMonth = solar.getMonth(), solarDay = solar.getDay();
    if (solarYear === 1 && solarMonth === 1 && offset >= solarDay) {
      return { year: lunar.getYear(), signedMonth: lunar.getMonth(), day: offset + 1,
        monthLength: lunarMonth.getDayCount(), label: lunarMonth.toString() + LunarDay.NAMES[offset] };
    }
    const month: CachedMonth = { year: lunar.getYear(), signedMonth: lunar.getMonth(), start: solar.next(-offset),
      length: lunarMonth.getDayCount(), label: lunarMonth.toString() };
    months.unshift(month);
    if (months.length > 16) months.pop();
    return { year: month.year, signedMonth: month.signedMonth, day: offset + 1, monthLength: month.length,
      label: month.label + LunarDay.NAMES[offset] };
  };
}

/** 农历正月初一零点，固定东八区，对照八宅命卦和八字岁运。 */
export function lunarYearStartBeijing(year: number): number {
  const day = LunarDay.fromYmd(year, 1, 1).getSolarDay();
  return createUtcTimestamp(day.getYear(), day.getMonth() - 1, day.getDay(), -BEIJING_TIMEZONE_HOURS);
}
