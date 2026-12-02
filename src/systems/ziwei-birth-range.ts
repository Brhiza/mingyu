import { SolarTime } from 'tyme4ts';
import type { z } from 'zod';
import { applyBirthSolarCorrection, birthTimezoneMinutes, civilShichenHours, lunarToCivilDate, resolveBirthCivilDay } from './birth-time';
import type { ziweiIndependentInput } from '../schema';
import { getCivilDateTimeAtFixedOffset } from './huangji/civil-time';
import { resolveActiveJie } from './calendar';
import { termTimestamp } from './bazi/season';
import { normalizeZiweiRules, type ZiweiEngineRules } from './ziwei/index';
import { scanDiscreteTimeSegments } from './shared/time-segments';

type Birth = z.infer<typeof ziweiIndependentInput>['birth'];
type Clock = ReturnType<typeof getCivilDateTimeAtFixedOffset>;
const dateKey = (value: Pick<Clock, 'year' | 'month' | 'day'>) => `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`;
const timeIndex = (hour: number) => hour === 23 ? 12 : Math.floor((hour + 1) / 2);

/** 将指定当地日或民用时辰按时区、排盘日期及时辰分成半开整秒区间。 */
export async function ziweiBirthSegments(birth: Birth, rules: ZiweiEngineRules = normalizeZiweiRules(), options?: { legacyAsiaShanghaiDst?: boolean }) {
  if (birth.clock.kind === 'exact') throw new Error('精确出生不需要时段候选。');
  if ((birth.calendar ?? 'solar') !== 'lunar' && birth.leapMonth !== undefined) throw new Error('只有农历可指定闰月。');
  let day = { year: birth.year, month: birth.month, day: birth.day };
  if (birth.calendar === 'lunar') {
    day = lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth);
  }
  const zone = birth.timeZoneId?.trim();
  if (birth.timeZoneId !== undefined && !zone) throw new Error('IANA 时区名不能为空。');
  const fixed = birthTimezoneMinutes(birth.timezone ?? 8) / 60;
  const window = resolveBirthCivilDay(day, birth, options);
  if (window.endUtcMs - window.startUtcMs > 49 * 3_600_000) throw new Error('无法确定当地出生日期的完整时间范围。');
  const exactCuts: number[] = [];
  if (rules.yearDivide === 'exact' || rules.horoscopeDivide === 'exact') {
    const start = getCivilDateTimeAtFixedOffset(new Date(window.startUtcMs), 8);
    const { jie } = resolveActiveJie(SolarTime.fromYmdHms(start.year, start.month, start.day, start.hour, start.minute, start.second));
    for (let term = jie; ; term = term.next(2)) {
      const cutoff = termTimestamp(term);
      if (cutoff >= window.endUtcMs) break;
      if (cutoff > window.startUtcMs && (rules.horoscopeDivide === 'exact' || term.getName() === '立春')) exactCuts.push(cutoff);
    }
  }
  const solarTime = birth.timeStandard === 'true-solar' ? (await import('./astronomy/true-solar')).trueSolarTime : undefined;
  const { startHour, endHour } = civilShichenHours(birth.clock.kind === 'shichen' ? birth.clock.index : undefined);
  const expectedDay = dateKey(day);
  const at = (timestamp: number) => {
    const offset = window.offsetAt(timestamp);
    const civilOffset = window.civilOffsetAt(timestamp);
    const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), civilOffset);
    if (dateKey(local) !== expectedDay || local.hour < startHour || local.hour >= endHour || (zone && birth.timezone !== undefined && civilOffset !== fixed)) return { key: 'excluded', local };
    const adjusted = solarTime ? applyBirthSolarCorrection(solarTime(new Date(timestamp), birth.longitude!), offset).timestamp : timestamp;
    const corrected = getCivilDateTimeAtFixedOffset(new Date(adjusted), offset);
    const termSegment = exactCuts.findIndex((cutoff) => timestamp < cutoff);
    return { key: `${civilOffset}:${dateKey(corrected)}:${timeIndex(corrected.hour)}:${termSegment}`, timezone: civilOffset, local, corrected };
  };
  type Segment = { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: number; localStart: Clock; correctedStart: Clock };
  const segments: Segment[] = [];
  let excludedSeconds = 0;
  for (const { startTimestamp, endTimestamp, state } of scanDiscreteTimeSegments(window.startUtcMs, window.endUtcMs, at)) {
    if (state.corrected) segments.push({ startTimestamp, endTimestamp, endExclusive: true, timezone: state.timezone, localStart: state.local, correctedStart: state.corrected });
    else excludedSeconds += (endTimestamp - startTimestamp) / 1000;
  }
  if (!segments.length) throw new Error('指定当地日、时辰或时区偏移没有有效候选时刻。');
  return { source: { solarDate: expectedDay, startTimestamp: window.startUtcMs, endTimestamp: window.endUtcMs, endExclusive: true as const,
    ...(birth.clock.kind === 'shichen' ? { shichen: { index: birth.clock.index, startHour, endHour, clock: 'civil' as const } } : {}),
    ...(zone ? { timeZoneId: zone } : { timezone: fixed }), ...(zone && birth.timezone !== undefined ? { requiredTimezone: fixed } : {}), excludedSeconds }, segments };
}
