export type RangeMetric = { first: number; last: number; min: number; max: number; circularPeriod?: number };

function circularShift(first: RangeMetric, second: RangeMetric): number {
  if (first.circularPeriod !== second.circularPeriod) throw new Error('连续指标周期不一致。');
  const period = first.circularPeriod;
  return period ? Math.round((first.last - second.first) / period) * period : 0;
}

function mergeShiftedMetric(first: RangeMetric, second: RangeMetric, shift: number): RangeMetric {
  return { ...first, last: second.last + shift, min: Math.min(first.min, second.min + shift), max: Math.max(first.max, second.max + shift) };
}

export function mergeRangeMetric(first: RangeMetric, second: RangeMetric): RangeMetric {
  return mergeShiftedMetric(first, second, circularShift(first, second));
}

function bandAnchorKey(key: string, period?: number): string | undefined {
  return period && /^flow\.astrocartography\.bodyLines\.[^.]+\.(?:asc|dsc)BandLonRange\.(?:min|max)Lon$/.test(key)
    ? key.replace(/(?:min|max)Lon$/, 'sampleMidLon')
    : undefined;
}

/** The endpoints of a migration line band move together with its midpoint. */
export function mergeRangeMetrics(first: Record<string, RangeMetric>, second: Record<string, RangeMetric>) {
  return Object.fromEntries(Object.entries(second).map(([key, next]) => {
    const previous = first[key];
    if (!previous) return [key, next];
    const anchor = bandAnchorKey(key, next.circularPeriod);
    if (anchor && (!first[anchor] || !second[anchor])) {
      throw new Error('迁移线带宽缺少中点锚点指标。');
    }
    return [key, anchor ? mergeShiftedMetric(previous, next, circularShift(first[anchor], second[anchor])) : mergeRangeMetric(previous, next)];
  }));
}

export function validateRangeMetric(value: RangeMetric) {
  if (!value) return false;
  const { first, last, min, max, circularPeriod } = value;
  return [first, last, min, max].every(Number.isFinite)
    && min <= first && first <= max && min <= last && last <= max
    && (circularPeriod === undefined || (Number.isFinite(circularPeriod) && circularPeriod > 0));
}

/** Check that every published metric matches the branch endpoint charts. */
export function validateBranchMetrics(metrics: Record<string, RangeMetric>, first: Array<[string, number, number?]>, last: Array<[string, number, number?]>, sampleCount: number) {
  const left = new Map(first.map(([key, value, period]) => [key, { value, period }]));
  const right = new Map(last.map(([key, value, period]) => [key, { value, period }]));
  if (left.size !== first.length || right.size !== last.length || Object.keys(metrics).length !== left.size || left.size !== right.size) return false;
  const equal = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-8;
  for (const [key, start] of left) {
    const end = right.get(key), metric = metrics[key];
    if (!end || !metric || !validateRangeMetric(metric) || start.period !== end.period || metric.circularPeriod !== start.period || !equal(metric.first, start.value)) return false;
    const difference = metric.last - end.value;
    const anchor = bandAnchorKey(key, start.period);
    if (anchor && (!right.has(anchor) || !metrics[anchor] || !equal(difference, metrics[anchor].last - right.get(anchor)!.value))) return false;
    if (!equal(difference, start.period ? Math.round(difference / start.period) * start.period : 0)) return false;
    if (sampleCount === 1 && (!equal(metric.min, metric.first) || !equal(metric.max, metric.first) || !equal(metric.last, metric.first))) return false;
  }
  return true;
}
