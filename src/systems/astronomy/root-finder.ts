import { signedDegreesDifference } from './circle-math';

type Sample = (time: number) => number;

/** Refine a sign-changing bracket, in the caller's time units. */
export function bracketedRoot(
  sample: Sample, left: number, right: number, timeTolerance: number,
  before = sample(left), after = sample(right),
): number | null {
  if (!Number.isFinite(left) || !Number.isFinite(right) || right < left || !(timeTolerance > 0)) return null;
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  if (before === 0) return after === 0 ? null : left;
  if (after === 0) return right;
  if (Math.sign(before) === Math.sign(after)) return null;
  while (right - left > timeTolerance) {
    const mid = left + (right - left) / 2;
    if (mid === left || mid === right) break;
    const value = sample(mid);
    if (!Number.isFinite(value)) return null;
    if (value === 0) return mid;
    if (Math.sign(value) === Math.sign(before)) left = mid;
    else right = mid;
  }
  return left + (right - left) / 2;
}

/** Return a converged secant trial inside the bracket for the caller to verify. */
export function secantCandidate(
  sample: Sample, left: number, right: number, before: number, after: number,
  iterations: number, tolerance: number,
) {
  if (!Number.isFinite(left) || !Number.isFinite(right) || !Number.isFinite(before) || !Number.isFinite(after) || !(iterations > 0) || !(tolerance > 0)) {
    return undefined;
  }
  let previous = left, current = right;
  let previousValue = before, value = after;
  for (let i = 0; i < iterations; i++) {
    const estimate = current - value * ((current - previous) / (value - previousValue));
    if (!(estimate > left && estimate < right)) return undefined;
    if (Math.abs(estimate - current) < tolerance) return estimate;
    previous = current;
    previousValue = value;
    current = estimate;
    value = sample(current);
  }
}

/** Lift one small angular arc onto the same branch as its left endpoint. */
export function cyclicResidual(sample: Sample, origin: number, target: number): Sample {
  const initial = signedDegreesDifference(origin, target);
  return (time) => initial + signedDegreesDifference(sample(time), origin);
}

/** The sampling grid must isolate at most one velocity zero per cell. */
export function findStations(times: readonly number[], velocity: Sample, timeTolerance: number): number[] {
  const stations: number[] = [];
  if (times.length < 2) return stations;
  let before = velocity(times[0]);
  for (let i = 1; i < times.length; i++) {
    const after = velocity(times[i]);
    const root = bracketedRoot(velocity, times[i - 1], times[i], timeTolerance, before, after);
    if (root !== null && root !== stations.at(-1)) stations.push(root);
    before = after;
  }
  return stations;
}

export function splitAtStations(times: readonly number[], stations: readonly number[]): number[] {
  return [...new Set([...times, ...stations])].sort((a, b) => a - b);
}
