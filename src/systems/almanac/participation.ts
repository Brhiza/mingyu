import { BEIJING_TIMEZONE_HOURS, HOUR_MS, civilShichenHours } from '../shared/civil-time';
import type { participantProfile } from './participants';
import { evaluateBaziElementMatch, participantScreeningReasons } from './screening';

type Participant = Awaited<ReturnType<typeof participantProfile>>;

function screeningGroup(people: Participant[], includeBaziMatch: boolean) {
  const reasons = new Map<string, ReturnType<typeof participantScreeningReasons>>();
  const elements = new Map<string, ReturnType<typeof evaluateBaziElementMatch>>();
  return {
    people,
    reasons(branch: string, scope: 'hour' | 'day') {
      const key = scope + branch;
      if (!reasons.has(key)) reasons.set(key, participantScreeningReasons(branch, people, scope));
      return reasons.get(key);
    },
    match(ganzhi: string) {
      if (!includeBaziMatch) return undefined;
      if (!elements.has(ganzhi)) elements.set(ganzhi, evaluateBaziElementMatch(ganzhi, people));
      return elements.get(ganzhi);
    },
  };
}

/** 人员只会随时间加入，同一人数对应同一组，地支和五行只在组内复用。 */
export function createParticipationReader(people: Participant[], includeBaziMatch: boolean, preferences: { withinWorkHours: boolean }[]) {
  const pins = people.map(({ basis, variants }) => basis.utcTimestamp
    ?? Math.max(...variants.flatMap(v => v.intervals.map(i => i.endTimestamp - 1000))));
  const confirmedAt = Math.max(...pins);
  const all = screeningGroup(people, includeBaziMatch);
  const groups = new Map<number, ReturnType<typeof screeningGroup>>();
  const at = (timestamp: number) => {
    if (timestamp >= confirmedAt) return all;
    const active = people.filter((_, i) => timestamp >= pins[i]);
    const cached = groups.get(active.length);
    if (cached) return cached;
    const group = screeningGroup(active, includeBaziMatch);
    groups.set(active.length, group);
    return group;
  };
  const starts = preferences.map((_, i) => civilShichenHours(i).startHour);
  const allowedStarts = starts.filter((_, i) => preferences[i].withinWorkHours);
  return (dateLabel: number) => {
    const midnight = dateLabel - BEIJING_TIMEZONE_HOURS * HOUR_MS;
    const hour = (i: number) => at(midnight + starts[i] * HOUR_MS);
    if (midnight >= confirmedAt) return { hour, day: all, window: undefined };
    // 不拆开时辰。日级比对仅纳入至少有一个完整候选时辰的人，保留其他人的独立依据。
    const first = allowedStarts.find(start => midnight + start * HOUR_MS >= confirmedAt);
    const lastStart = allowedStarts.at(-1);
    const day = lastStart === undefined ? screeningGroup([], includeBaziMatch) : at(midnight + lastStart * HOUR_MS);
    const excludedIds = people.filter(p => !day.people.includes(p)).map(p => p.id);
    const note = first === undefined
      ? `所选时段无全员均已出生的完整时辰，参与人编号${excludedIds.join('、')}未纳入日级比对，不作共同择日推荐`
      : `按全部出生候选核对，限北京时间${String(first).padStart(2, '0')}:00起的完整时辰共同择日`;
    return { hour, day, window: { excludedIds, note } };
  };
}
