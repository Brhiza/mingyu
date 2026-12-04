import type { SolarDay, SolarTerm, SolarTime } from 'tyme4ts';
import { freezeJsonValue } from '../../core/json-value';
import { getSolarTermTime } from '../calendar';

type LunarPhase = { index: number; name: string };
type DayFacts = { term?: SolarTerm; ganZhi?: string; phase?: LunarPhase };
// Retain a year of day facts when ranging or revisiting dates.
const calendarDayLimit = 512;
const calendarDays = new Map<number, DayFacts>();

function factsForDay(day: SolarDay) {
  const key = day.getYear() * 10_000 + day.getMonth() * 100 + day.getDay();
  let facts = calendarDays.get(key);
  if (!facts) {
    facts = {};
    if (calendarDays.size >= calendarDayLimit) calendarDays.delete(calendarDays.keys().next().value!);
    calendarDays.set(key, facts);
  }
  return facts;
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

function isolateTerm(term: SolarTerm): SolarTerm {
  // SolarTerm 实例持有库共享的节气名表。先分离实例数据，再保留原型上的历法方法。
  return freezeJsonValue(Object.assign(Object.create(Object.getPrototypeOf(term)), structuredClone(term)));
}

/** Match SolarTime.getTerm(): the day gives a candidate, the clock decides the exact boundary. */
export function getQimenSolarTerm(time: SolarTime) {
  const day = time.getSolarDay();
  const facts = factsForDay(day);
  const term = facts.term ??= isolateTerm(day.getTerm());
  return time.isBefore(getSolarTermTime(term)) ? isolateTerm(term.next(-1)) : term;
}
