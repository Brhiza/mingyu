import { SolarDay } from 'tyme4ts';

type LunarPhase = { index: number; name: string };
type DayFacts = { ganZhi?: string; phase?: LunarPhase };
// Retain a year of day facts when ranging or revisiting dates.
const calendarDayLimit = 512;
const calendarDays = new Map<number, DayFacts>();

function factsForKey(key: number) {
  let facts = calendarDays.get(key);
  if (!facts) {
    facts = {};
    if (calendarDays.size >= calendarDayLimit) calendarDays.delete(calendarDays.keys().next().value!);
    calendarDays.set(key, facts);
  }
  return facts;
}

function factsForDay(day: SolarDay) {
  return factsForKey(day.getYear() * 10_000 + day.getMonth() * 100 + day.getDay());
}

export function getQimenDayGanZhi(day: SolarDay) {
  const facts = factsForDay(day);
  return facts.ganZhi ??= day.getLunarDay().getSixtyCycle().getName();
}

export function getQimenLunarPhase(day: SolarDay) {
  const facts = factsForDay(day);
  if (!facts.phase) {
    const phase = day.getLunarDay().getPhase();
    facts.phase = Object.freeze({ index: phase.getIndex(), name: phase.getName() });
  }
  return facts.phase;
}

export function getQimenLunarPhaseByYmd(year: number, month: number, day: number) {
  const key = year * 10_000 + month * 100 + day;
  const cached = calendarDays.get(key)?.phase;
  if (cached) return cached;
  const facts = factsForKey(key);
  const phase = SolarDay.fromYmd(year, month, day).getLunarDay().getPhase();
  facts.phase = Object.freeze({ index: phase.getIndex(), name: phase.getName() });
  return facts.phase;
}

export const qimenDayDifference = (from: SolarDay, to: SolarDay) =>
  Math.round(to.getJulianDay().getDay() - from.getJulianDay().getDay());

/** 茅山定局与节气背景按真实交节瞬时每五日换段；拆补、置闰另按符头。 */
export const termPhaseDays = 5;
export const qimenTermPhaseIndex = (timestamp: number, start: number) =>
  Math.min(2, Math.floor((timestamp - start) / (termPhaseDays * 86_400_000)));
