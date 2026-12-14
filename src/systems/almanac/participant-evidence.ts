type Outcome = { intervals?: readonly { startTimestamp: number; endTimestamp: number }[] };

function outcomeDurations(outcomes: readonly Outcome[]) {
  const durations = outcomes.map(o => {
    const span = o.intervals?.reduce((sum, it) => sum + Math.max(0, it.endTimestamp - it.startTimestamp), 0) ?? 0;
    return span > 0 ? span : 1;
  });
  const total = durations.reduce((sum, value) => sum + value, 0);
  return { durations, total };
}

export function computeOutcomeRatios(outcomes: readonly Outcome[]) {
  const { durations, total } = outcomeDurations(outcomes);
  return durations.map(value => value / total);
}

/** 是否共现用候选集合判断，时长占比只描述已给定的时间窗。 */
export function conflictCoverage<T extends Outcome>(outcomes: readonly T[], labels: (outcome: T, index: number) => readonly string[]) {
  const { durations, total } = outcomeDurations(outcomes);
  const sets = outcomes.map((outcome, i) => new Set(labels(outcome, i)));
  return [...new Set(sets.flatMap(set => [...set]))].map(label => ({
    label,
    common: sets.every(set => set.has(label)),
    ratio: sets.reduce((sum, set, i) => sum + (set.has(label) ? durations[i]! : 0), 0) / total,
  }));
}

export function coverageText(ratio: number) {
  if (ratio < 0.01) return '不足1%';
  if (ratio > 0.99) return '超过99%';
  return `约${Math.round(ratio * 100)}%`;
}
