import type { calculateDecadalRange } from '../luck';

type Range = ReturnType<typeof calculateDecadalRange>;
type Comparison = Pick<Range['cycles'][number], 'startTimestamp' | 'endTimestamp'>
  & Partial<Pick<Range['cycles'][number], 'latestStartTimestamp' | 'earliestEndTimestamp'>>;

/** 半开交集才是所有出生候选都在本运，外包区间仅供浏览。精确盘两者相同。 */
export function cycleCoverage(cycle: Comparison, timestamp: number) {
  if (timestamp < cycle.startTimestamp || timestamp >= cycle.endTimestamp) return 'outside';
  return (cycle.latestStartTimestamp ?? cycle.startTimestamp) <= timestamp
    && timestamp < (cycle.earliestEndTimestamp ?? cycle.endTimestamp) ? 'certain' : 'possible';
}

export function formatDecadalAge(age?: Partial<Range['minStartAge']> | null) {
  const { years, months, days, hours, minutes } = age ?? {};
  return `${years ?? 0}岁${months ? `${months}月` : ''}${days ? `${days}天` : ''}${hours ? `${hours}小时` : ''}${minutes ? `${minutes}分` : ''}`;
}

export function formatDecadalAgeRange(range: Pick<Range, 'minStartAge' | 'maxStartAge'>) {
  const min = formatDecadalAge(range.minStartAge), max = formatDecadalAge(range.maxStartAge);
  return min === max ? min : `${min}～${max}`;
}
