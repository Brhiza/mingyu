import { LunarDay, SolarDay } from 'tyme4ts';
import { inputError } from '../core/domain-error-base';
import { beijingJulianDayToUtcTimestamp, getHistoricalBeijingSolarDayAt } from './calendar';
import { createUtcTimestamp, BEIJING_TIMEZONE_HOURS, assertFixedTimezoneHours, getCivilDateTimeAtFixedOffset, shiftUtcTimestampByTimezone, type CivilDateParts } from './shared/civil-time';

/**
 * 输入为历史混合历日期标签（儒略历至 1582-10-04，格里历自 1582-10-15 起；1582-10-05 至 10-14 跳日非法）。
 * 若持有外推格里历日期，请先通过 getProlepticGregorianSolarDay 转换后再取农历。
 */
export function getLunarDayForSolarDate({ year, month, day }: CivilDateParts): LunarDay {
  if (year === 1582 && month === 10 && day >= 5 && day <= 14) {
    throw inputError('该日期落在 1582 年 10 月儒略历改格里历跳日区间内，混合历表无此日（illegal solar day）。');
  }
  try {
    return SolarDay.fromYmd(year, month, day).getLunarDay();
  } catch {
    throw inputError(`混合历日期无效：${year}年${month}月${day}日不存在或超出历表支持范围。`);
  }
}

/**
 * 将 UTC 瞬时投影到指定固定时区偏移对应的民用日历标签，再读取农历日；子初换日由调用方决定。
 * 注意：底层朔望月与闰月定朔表始终按东八区（UTC+8）北京时间定朔，不随 timezone 参数重算海外当地朔日。
 */
export function getLunarDayAt(utcTimestamp: number, timezone = BEIJING_TIMEZONE_HOURS): LunarDay {
  assertFixedTimezoneHours(timezone);
  const shifted = shiftUtcTimestampByTimezone(utcTimestamp, timezone - BEIJING_TIMEZONE_HOURS);
  return getHistoricalBeijingSolarDayAt(shifted).getLunarDay();
}

/**
 * 农历转外推格里历公历日期（signedMonth 为负数表示闰月，与历表月序一致）。
 * 1582-10-15 之前已由儒略历连续换算为外推格里历日期。
 */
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
  const { year: sYear, month, day } = getSolarDateFromLunarDate(year, 1, 1);
  return createUtcTimestamp(sYear, month - 1, day, -BEIJING_TIMEZONE_HOURS);
}
