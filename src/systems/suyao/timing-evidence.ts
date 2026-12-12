import { LunarDay, LunarMonth } from 'tyme4ts';
import { nakshatraAt } from 'caelus';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { resolveBirthClock } from '../birth-time';
import { mod } from '../shared/declarative';
import { LUNAR_MONTH_DAY1_INDEX27 } from './relations';
import { calculateSuyaoMonthFlow, evaluateSanKuWithRyohan, SUYAO_27_MANSIONS } from './ryohan';
import type { SuyaoData } from '../suyao';

type SolarDay = ReturnType<LunarDay['getSolarDay']>;
type MonthSpan = readonly [SolarDay, SolarDay];

export function calculateSuyaoMonthEvidence(data: SuyaoData, includeDays: boolean) {
  const { month, day } = data.timing;
  const rawMonth = month.rawLunarMonth ?? month.lunarMonth;
  const signedMonth = month.isLeapMonth ? -rawMonth : rawMonth;
  const splitLeapMonth = month.isLeapMonth && data.input.options?.leapMonthPolicy === 'split_15';
  const dates: Array<{
    lunarDay: number;
    solarDay: SolarDay;
    relation: ReturnType<typeof evaluateSanKuWithRyohan>;
    inRyohan: boolean;
    inReferenceInterval: boolean;
  }> = [];
  let monthSpan: MonthSpan | undefined;
  let ryohanSpan: MonthSpan | undefined;
  let upcomingRyohanSpan: MonthSpan | undefined;
  try {
    const lastDay = LunarMonth.fromYm(month.lunarYear, signedMonth).getDayCount();
    const solarDay = (d: number) => LunarDay.fromYmd(month.lunarYear, signedMonth, d).getSolarDay();
    const span = (start: number, end: number): MonthSpan => [solarDay(start), solarDay(Math.min(end, lastDay))];
    monthSpan = span(1, lastDay);
    if (month.ryohan) ryohanSpan = span(month.ryohan.startLunarDay, month.ryohan.endLunarDay);
    const natalIndex = data.person1.lunarMansion.index27;
    const nextMonth = rawMonth === 12 ? 1 : rawMonth + 1;
    const upcomingInterval = splitLeapMonth && day.lunarDay < 16
      ? calculateSuyaoMonthFlow(month.lunarYear, signedMonth, natalIndex, nextMonth, [16, lastDay]).ryohan
      : null;
    if (upcomingInterval) upcomingRyohanSpan = span(upcomingInterval.startLunarDay, upcomingInterval.endLunarDay);
    if (!includeDays) return { monthSpan, ryohanSpan, upcomingRyohanSpan, dates, splitLeapMonth };
    for (let d = day.lunarDay; d <= lastDay; d++) {
      const useUpcomingRule = splitLeapMonth && day.lunarDay < 16 && d >= 16;
      const interval = useUpcomingRule ? upcomingInterval : month.ryohan;
      const inRyohan = !!interval && d >= interval.startLunarDay && d <= interval.endLunarDay;
      const effectiveMonth = useUpcomingRule ? nextMonth : month.lunarMonth;
      const dayOneIndex = LUNAR_MONTH_DAY1_INDEX27[effectiveMonth] ?? day.mansion.index27 - (day.lunarDay - 1);
      const relation = evaluateSanKuWithRyohan(mod(dayOneIndex + d - 1, 27) - natalIndex, inRyohan);
      dates.push({ lunarDay: d, solarDay: solarDay(d), relation, inRyohan, inReferenceInterval: inRyohan && !useUpcomingRule });
    }
  } catch {
    dates.length = 0;
  }
  return { monthSpan, ryohanSpan, upcomingRyohanSpan, dates, splitLeapMonth };
}

export function calculateSuyaoSiderealDayEvidence(data: SuyaoData) {
  const { referenceDate, day } = data.timing;
  const { person1 } = data.input;
  const noon = resolveBirthClock({
    ...referenceDate, hour: 12, minute: 0, second: 0,
    timezone: person1.timezone ?? (person1.timeZoneId ? undefined : 8),
    timeZoneId: person1.timeZoneId,
  }).utcTimestamp;
  const nakshatra = nakshatraAt(embeddedEphemeris, timestampToJulianDay(noon), 'moon', 'sidereal:lahiri');
  const index = mod(nakshatra.index + 14, 27);
  const natalIndex = data.person1.siderealMansion.index27;
  if (natalIndex === data.person1.lunarMansion.index27 && index === day.mansion.index27) return null;
  return { mansion: SUYAO_27_MANSIONS[index], relation: evaluateSanKuWithRyohan(index - natalIndex, day.isRyohan) };
}
