import { signedDegreesDifference } from './circle-math';

type Sample = (time: number) => number;

/** 采样时间以儒略日计，黄经以度计。使用同一中心差分判定停逆、相对入出相和成相转折。 */
export const MOTION_HALF_STEP_DAYS = 1 / 1440;
export function angularVelocity(sample: Sample, jd: number): number {
  const h = MOTION_HALF_STEP_DAYS;
  return signedDegreesDifference(sample(jd + h), sample(jd - h)) / (2 * h);
}

/** 在给定角加速度上界下，端点的中心差分速度与弦平均速度之差不超过 A*(days+h)/2。 */
export function chordCanTurn(arc: number, days: number, acceleration: number) {
  return Math.abs(arc) <= acceleration * days * (days + MOTION_HALF_STEP_DAYS) / 2 + 1e-9;
}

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

/** Accelerate a monotonic sign-changing bracket via secant prediction while reproducing
 * the exact IEEE-754 midpoint of `bracketedRoot`. Falls back to bisection on mismatch. */
export function monotoneBracketedRoot(
  sample: Sample, left: number, right: number, timeTolerance: number,
  before = sample(left), after = sample(right), coarseBand = 16 * timeTolerance,
): number | null {
  if (!Number.isFinite(left) || !Number.isFinite(right) || right < left || !(timeTolerance > 0)) return null;
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  if (before === 0) return after === 0 ? null : left;
  if (after === 0) return right;
  if (Math.sign(before) === Math.sign(after)) return null;
  if (Number.isFinite(coarseBand) && coarseBand > 0 && right - left > coarseBand) {
    const estimate = secantCandidate(
      sample, left, right, before, after, 8,
      Math.min(coarseBand / 2, Math.max(timeTolerance * 8, Number.EPSILON)),
    );
    if (estimate !== undefined && estimate > left && estimate < right) {
      let lo = left, hi = right;
      while (hi - lo > timeTolerance) {
        const mid = lo + (hi - lo) / 2;
        if (mid === lo || mid === hi) break;
        if (estimate > mid) lo = mid;
        else hi = mid;
      }
      const a = lo === left ? before : sample(lo);
      const b = hi === right ? after : sample(hi);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        if (a === 0) return lo;
        if (b === 0) return hi;
        if (Math.sign(a) === Math.sign(before) && Math.sign(b) === Math.sign(after)) return lo + (hi - lo) / 2;
      }
      let clo = left, chi = right;
      const stopBand = Math.max(coarseBand, timeTolerance);
      while (chi - clo > stopBand) {
        const mid = clo + (chi - clo) / 2;
        if (mid === clo || mid === chi || Math.abs(mid - estimate) < stopBand / 2) break;
        if (mid < estimate) clo = mid;
        else chi = mid;
      }
      const ca = clo === left ? before : sample(clo);
      const cb = chi === right ? after : sample(chi);
      if (Number.isFinite(ca) && Number.isFinite(cb) && Math.sign(ca) === Math.sign(before) && Math.sign(cb) === Math.sign(after)) {
        return bracketedRoot(sample, clo, chi, timeTolerance, ca, cb);
      }
    }
  }
  return bracketedRoot(sample, left, right, timeTolerance, before, after);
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
  return undefined;
}

/** Lift one small angular arc onto the same branch as its left endpoint. */
export function cyclicResidual(sample: Sample, origin: number, target: number): Sample {
  const initial = signedDegreesDifference(origin, target);
  return (time) => initial + signedDegreesDifference(sample(time), origin);
}

/** 已知单调弧中的日月交点。割线只用于缩窄括区，复核两侧后再二分至相邻可表示 JD，
 * 取角残差较小的一侧。此为求解分辨率，并非星历观测精度。 */
export function monotoneJulianRoot(
  sample: Sample, left: number, right: number, before = sample(left), after = sample(right),
): number | null {
  if (![left, right, before, after].every(Number.isFinite) || right < left) return null;
  if (before === 0) return after === 0 ? null : left;
  if (after === 0) return right;
  if (Math.sign(before) === Math.sign(after)) return null;
  const trial = secantCandidate(sample, left, right, before, after, 7, 1e-9);
  if (trial !== undefined) {
    const lo = Math.max(left, trial - 1e-9), hi = Math.min(right, trial + 1e-9);
    const a = sample(lo), b = sample(hi);
    if (a === 0) return lo;
    if (b === 0) return hi;
    if (Math.sign(a) === Math.sign(before) && Math.sign(b) === Math.sign(after)) {
      left = lo; right = hi; before = a; after = b;
    }
  }
  for (let i = 0; i < 64; i++) {
    const mid = left + (right - left) / 2;
    if (mid === left || mid === right) return Math.abs(before) <= Math.abs(after) ? left : right;
    const value = sample(mid);
    if (!Number.isFinite(value)) return null;
    if (value === 0) return mid;
    if (Math.sign(value) === Math.sign(before)) { left = mid; before = value; }
    else { right = mid; after = value; }
  }
  return null;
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
