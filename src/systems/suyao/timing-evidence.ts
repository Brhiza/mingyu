import { LunarDay, LunarMonth } from 'tyme4ts';
import { siderealBirthWindows, siderealLocalLabel, siderealMoonAt } from './sidereal';
import { listCivilTimeCandidates, resolveCivilTime, type CivilDateParts, type CivilTimeZoneInput } from '../shared/civil-time';
import { formatCompactUtcOffset } from '../shared/fixed-offset-time';
import { mod } from '../shared/declarative';
import { LUNAR_MONTH_DAY1_INDEX27 } from './relations';
import { calculateSuyaoMonthFlow, evaluateSanKuWithRyohan, suyaoMonthRule, SUYAO_27_MANSIONS } from './ryohan';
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
  let monthDayCount: number | undefined;
  let ryohanSpan: MonthSpan | undefined;
  let upcomingRyohanSpan: MonthSpan | undefined;
  try {
    const lastDay = LunarMonth.fromYm(month.lunarYear, signedMonth).getDayCount();
    monthDayCount = lastDay;
    const solarDay = (d: number) => LunarDay.fromYmd(month.lunarYear, signedMonth, d).getSolarDay();
    const span = (start: number, end: number): MonthSpan => [solarDay(start), solarDay(Math.min(end, lastDay))];
    monthSpan = span(1, lastDay);
    if (month.ryohan) ryohanSpan = span(month.ryohan.startLunarDay, month.ryohan.endLunarDay);
    const natalIndex = data.person1.lunarMansion.index27;
    const { effectiveMonth: nextMonth, bounds } = suyaoMonthRule(signedMonth, 16, 'split_15');
    const upcomingInterval = splitLeapMonth && day.lunarDay < 16
      ? calculateSuyaoMonthFlow(month.lunarYear, signedMonth, natalIndex, nextMonth, bounds).ryohan
      : null;
    if (upcomingInterval) upcomingRyohanSpan = span(upcomingInterval.startLunarDay, upcomingInterval.endLunarDay);
    if (!includeDays) return { monthSpan, monthDayCount, ryohanSpan, upcomingRyohanSpan, dates, splitLeapMonth };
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
  return { monthSpan, monthDayCount, ryohanSpan, upcomingRyohanSpan, dates, splitLeapMonth };
}

type SiderealNatal = { clockProvided: boolean; siderealMansion: { index27: number } };

export function calculateSuyaoSiderealDayEvidence(
  referenceDate: CivilDateParts, person1: CivilTimeZoneInput, first: SiderealNatal, second: SiderealNatal | null,
) {
  const noon = { ...referenceDate, hour: 12, minute: 0, second: 0 };
  // 出生时的显式偏移只消除当时的回拨歧义，不能选定参考日的早晚两次正午。
  const candidates = person1.timeZoneId
    ? listCivilTimeCandidates({ ...noon, timeZoneId: person1.timeZoneId })
    : [{ ...resolveCivilTime({ ...noon, timezone: person1.timezone ?? 8 }), offset: person1.timezone ?? 8 }];
  const natalIndex = first.siderealMansion.index27;
  // 凌犯与六害来自农历历表。此处两端均为 Lahiri 月亮真宿，不能借用查表日的逆转标记。
  const evidence = (index: number) => ({
    mansion: { ...SUYAO_27_MANSIONS[index] },
    relation: evaluateSanKuWithRyohan(index - natalIndex, false),
    partner: second ? evaluateSanKuWithRyohan(index - second.siderealMansion.index27, false) : undefined,
  });
  const samples = candidates.map(({ utcTimestamp, offset }) => ({
    offset: formatCompactUtcOffset(offset), ...evidence(siderealMoonAt(utcTimestamp).index27),
  }));
  let windows: ReturnType<typeof siderealBirthWindows> = [];
  try {
    windows = siderealBirthWindows({ ...person1, ...referenceDate });
  } catch (error) {
    // 整日被时区跳过时不借用次日的月亮；保留其他历法的参考日。
    if (candidates.length || !(error instanceof Error) || !error.message.includes('整日不存在')) throw error;
  }
  const intervals = windows.flatMap(w => {
    const startUtcMs = Math.ceil(w.startUtcMs / 1000) * 1000;
    const endUtcMs = Math.ceil(w.endUtcMs / 1000) * 1000;
    if (startUtcMs >= endUtcMs) return [];
    return [{ startUtcMs, endUtcMs, startLabel: siderealLocalLabel(startUtcMs, person1), ...evidence(w.index27) }];
  });
  const noonSummary = !samples.length
    ? `参考日在 ${person1.timeZoneId} 无当地民用正午，不以历表代替`
    : samples.map(({ offset, mansion, relation, partner }) =>
      `${partner ? '甲方' : ''}参考日当地正午${samples.length > 1 ? '（' + offset + '）' : ''}月亮真宿${mansion.fullName}，同源三九为${relation.relation}${partner ? '，乙方同刻为' + partner.relation : ''}`
    ).join('；') + '，不套凌犯';
  const note = first.clockProvided && second?.clockProvided !== false ? '' : '（未知生时者仅按正午示例对应）';
  const timeline = intervals.map(({ startLabel, mansion, relation, partner }) =>
    `${startLabel}起${mansion.fullName}·${partner ? '甲' : ''}${relation.relation}${partner ? '/乙' + partner.relation : ''}`
  ).join(' → ');
  const detail = timeline ? `参考日真宿分段（${second ? '甲方' : '出生地'}当地整秒）${note}：${timeline}，不套农历凌犯或六害` : '';
  return { samples, intervals, detail, summary: [noonSummary, detail].filter(Boolean).join('；') };
}
