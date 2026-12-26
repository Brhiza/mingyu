import { DAY_MS as day } from '../astronomy/ephemeris';
import { signedDegreesDifference } from '../astronomy/circle-math';
import { chordCanTurn } from '../astronomy/root-finder';

export type PeriodCell = { left: number; right: number; from: number; to: number; monotone: boolean; singleRoot?: boolean };

export function chordCanReach(from: number, arc: number, days: number, acceleration: number, targets: readonly number[]) {
  // The deviation from linear interpolation is at most A * days² / 8.
  const margin = acceleration * days * days / 8 + 1e-9;
  const low = Math.min(0, arc) - margin, high = Math.max(0, arc) + margin;
  return targets.some((target) => {
    const delta = signedDegreesDifference(target, from);
    return delta >= low && delta <= high;
  });
}

// 相位只需要角距越过目标的时刻，不需要求出每次相对停驻的精确时刻。
// 先按位置包络排除不可能成相的子弧，再按速度界证明其余子弧单调。
// 极近的切触如仍无法分离，整格退回原速度切弧，避免丢掉同格二次成相。
export function splitRelativeCrossings(
  cells: PeriodCell[], sample: (time: number) => number, acceleration: number, targets: readonly number[],
  left: number, right: number, from: number, to: number,
) {
  function split(a: number, b: number, x: number, y: number): boolean {
    const days = (b - a) / day, arc = signedDegreesDifference(y, x);
    if (!chordCanReach(x, arc, days, acceleration, targets)) return true;
    if (!chordCanTurn(arc, days, acceleration)) {
      cells.push({ left: a, right: b, from: x, to: y, monotone: true });
      return true;
    }
    if (b - a < 60_000) return false;
    // 判据只依赖两经度的角加速度界之和，含真交点的相对角也适用。只对已证单根
    // 的目标提前求值，可能存在折返穿越时照常细分至原精度。
    // 两端位于目标同侧且中途触及目标时，必有一个越过目标或刚好相切的极值。
    // 异侧却有另一交点时，必有一个与净方向相反或速度为零的根。
    // 在该点展开并用原角加速度上界 A 约束两侧余项，距两端的时间至少为
    // √(2|p|/A) 和 √(2|q|/A)。总和超过弧长即排除这些情况。贴边仍细分。
    let crossing = false, unresolved = false;
    const reach = Math.sqrt(acceleration / 2) * days;
    for (const target of targets) {
      const p = signedDegreesDifference(x, target), q = p + arc;
      if (Math.sign(p) !== Math.sign(q)) crossing = true;
      if (Math.sqrt(Math.max(0, Math.abs(p) - 1e-8)) + Math.sqrt(Math.max(0, Math.abs(q) - 1e-8)) <= reach) {
        unresolved = true;
        break;
      }
    }
    if (!unresolved) {
      if (crossing) cells.push({ left: a, right: b, from: x, to: y, monotone: false, singleRoot: true });
      return true;
    }
    const mid = (a + b) / 2, z = sample(mid);
    return split(a, mid, x, z) && split(mid, b, z, y);
  }
  const count = cells.length;
  if (split(left, right, from, to)) return true;
  cells.length = count;
  return false;
}

// 只在已证单调或已证仅单个交点的弧上使用。二次插值只提出测点，落秒判据用真实星历。
// 已知两点的直线在 t 的插值/外推误差 <= A |t-t₁| |t-t₂| / 2。
// 两侧各留 10ms（原二分格宽），无法证明时保留六小时原格重算。
export function verifiedSecond(
  sample: (t: number) => number, left: number, right: number, a: number, b: number, acceleration: number,
  times: number[], guess: (time: number) => number,
): number | undefined {
  const dt = right - left, half = (left + right) / 2, m = sample(half);
  const q = 2 * (a + b - 2 * m), s = b - a - q;
  const det = s * s - 4 * q * a;
  if (!(det > 0)) return undefined;
  let time = left - dt * 2 * a / (s + Math.sign(b - a) * Math.sqrt(det));
  const derivative = (s + 2 * q * (time - left) / dt) / dt;
  const estimate = time - guess(time) / derivative;
  if (estimate > left && estimate < right) time = estimate;
  // 试点接近半秒门槛时直接在原格判定边实测，避免先测一轮几乎重合的经度。
  function edgeAt(boundary: number) {
    const index = times.findIndex(t => t >= boundary);
    let lo = times[index - 1], hi = times[index];
    if (left > lo && times.includes(right)) lo = left;
    if (right < hi && times.includes(left)) hi = right;
    while (hi - lo > 10) {
      const mid = lo + (hi - lo) / 2;
      if (mid < boundary) lo = mid; else hi = mid;
    }
    return lo + (hi - lo) / 2 < boundary ? hi : lo;
  }
  const near = Math.floor(time / 1000) * 1000 + 500;
  if (near > left + 10 && near < right - 10 && Math.abs(time - near) < 125) time = edgeAt(near);
  const useMid = Math.abs(time - half) < dt / 4;
  let last = useMid ? half : time < half ? left : right, value = useMid ? m : time < half ? a : b;
  for (let n = 0; n < 3 && time > left && time < right; n++) {
    const measured = sample(time);
    const slope = (measured - value) / (time - last);
    const root = time - measured / slope;
    const second = Math.round(root / 1000) * 1000;
    const certifies = (t: number, sign: number, x: number, y: number) => {
      const delta = (t - time) / (time - x);
      const bound = acceleration / 2 * Math.abs((t - time) / day * ((t - x) / day));
      const noise = 1e-8 * (1 + 2 * Math.abs(delta));
      return sign * (measured + (measured - y) * delta) > bound + noise;
    };
    const proves = (t: number, sign: number) => certifies(t, sign, last, value) ||
      certifies(t, sign, left, a) || certifies(t, sign, half, m) || certifies(t, sign, right, b);
    if ((second - 490 <= left || proves(second - 490, Math.sign(a))) &&
        (second + 490 >= right || proves(second + 490, Math.sign(b)))) return second;
    if (!Number.isFinite(root)) return undefined;
    if (Math.abs(root - time) < 20 || n === 2 || (Math.abs(time - near) < 5 && Math.abs(root - near) < 400)) {
      // 与半秒界重合时，定位原 10ms 二分格中会让中点舍入换秒的那条边。
      // 直接测这条边等价于判别原二分结果落在哪一秒，不用把整段重新逐层平分。
      const boundary = second + (root >= second ? 500 : -500);
      if (boundary <= left || boundary >= right) return undefined;
      const edge = edgeAt(boundary);
      if (edge < left || edge > right) return undefined;
      const atEdge = edge === time ? measured : sample(edge);
      if (atEdge === 0) return edge;
      if (Math.sign(atEdge) === Math.sign(a)) {
        if (boundary + 990 >= right || proves(boundary + 990, Math.sign(b)) || Math.sign(sample(boundary + 990)) === Math.sign(b)) return boundary + 500;
      } else if (boundary - 990 <= left || proves(boundary - 990, Math.sign(a)) || Math.sign(sample(boundary - 990)) === Math.sign(a)) return boundary - 500;
      return undefined;
    }
    last = time; value = measured; time = root;
  }
  return undefined;
}

// 跨事件只复用这一页已实际测过的经度。插值误差与最终判据无关，仅影响首个试测点。
// 选相距足够远的观测值，避免把上一个根附近的密集采样当成差商分母。
export function predictLongitude(points: Map<number, number>, time: number, left: number, right: number) {
  const support: [number, number][] = [];
  const span = right - left;
  const separation = span > day / 2 ? Math.max(60_000, span / 600) : span / 20;
  for (const pair of points) {
    if (pair[0] < left || pair[0] > right) continue;
    if (support.every(([t]) => Math.abs(t - pair[0]) > separation)) support.push(pair);
    if (support.length === 6) break;
  }
  // 若当前弧内试点较少，用相邻弧已知点补足导数预测；不外推任何判定。
  if (support.length < 5 && span > day / 2) {
    for (const pair of points) {
      if (pair[0] < left - span || pair[0] > right + span) continue;
      if (support.every(([t]) => Math.abs(t - pair[0]) > separation)) support.push(pair);
      if (support.length === 5) break;
    }
  }
  const origin = support[0][1];
  let value = origin;
  for (let i = 1; i < support.length; i++) {
    let factor = 1;
    for (let j = 0; j < support.length; j++) {
      if (i !== j) factor *= (time - support[j][0]) / (support[i][0] - support[j][0]);
    }
    value += signedDegreesDifference(support[i][1], origin) * factor;
  }
  return value;
}
