import { DAY_MS } from '../shared/julian-day';
import { normalizeDegrees, signedDegreesDifference } from './circle-math';
import { bracketedRoot, chordCanTurn, monotoneBracketedRoot, MOTION_HALF_STEP_DAYS } from './root-finder';

type Sample = (ms: number) => number;
type Orientation = -1 | 1;
type Hit = { at: number; direction: Orientation | 0 };
const minute = MOTION_HALF_STEP_DAYS * DAY_MS;
const angleEpsilon = 1e-10;

/** 时间默认 UTC 毫秒，儒略日调用传 unitsPerDay=1。速度、加速度分别用度/日与度/日²。
 * 加速度界来自当前星历表；差分窗内的极近双根仍受速度分辨率限制。 */
export function velocityTurns(
  left: number, right: number, sample: Sample, velocity: Sample,
  acceleration: number, resolution: number, unitsPerDay: number = DAY_MS,
) {
  const turns = new Set<number>();
  const rates = new Map<number, number>();
  const rate = (t: number) => {
    const cached = rates.get(t);
    if (cached !== undefined) return cached;
    const v = velocity(t);
    if (!Number.isFinite(v)) throw new Error('停驻搜索所需的星历速度无效。');
    rates.set(t, v);
    return v;
  };
  const visit = (a: number, b: number, start: number, end: number): void => {
    const days = (b - a) / unitsPerDay;
    if (!chordCanTurn(signedDegreesDifference(end, start), days, acceleration)) return;
    const split = () => {
      const mid = (a + b) / 2;
      if (!(mid > a && mid < b)) return;
      const value = sample(mid);
      visit(a, mid, start, value);
      visit(mid, b, value, end);
    };
    if (b - a > resolution) return split();
    const va = rate(a), vb = rate(b);
    // 端速同号不能排除两次折返。若存在零点，左右到零的速度变化合计最多 A Δt；
    // 中心差分是瞬时速度的移动平均，也满足相同的 Lipschitz 界。
    if (va * vb >= 0 && days > MOTION_HALF_STEP_DAYS) {
      if (va * vb > 0 && Math.abs(va) + Math.abs(vb) > acceleration * days + 1e-6) return;
      if (va !== 0 || vb !== 0 || rate((a + b) / 2) !== 0) return split();
    }
    if (va === 0 && vb === 0) return;
    if (va === 0) turns.add(a);
    if (vb === 0) turns.add(b);
    if (va * vb < 0) {
      const root = bracketedRoot(velocity, a, b, unitsPerDay / DAY_MS, va, vb);
      if (root === null) throw new Error('星历速度变号区间未能求得停驻时刻。');
      turns.add(root);
    }
  };
  visit(left, right, sample(left), sample(right));
  return [...turns].sort((a, b) => a - b);
}

/** 慢星在某一黄道下的黄经弧。所有本命目标和宫界共享同一组折返点。
 * 问期为 [start, end)，每段黄经变化须小于半周。均速交点不搜索停驻。 */
export function longitudeArc(start: number, end: number, source: Sample,
  acceleration: number | ((at: number, longitude: number, days: number) => number), trueNode = false, speed?: Sample,
  precomputedTurns?: readonly number[]) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('黄经求根需有效的起止时刻。');
  const memo = new Map<number, number>();
  const sample = (time: number) => {
    const stored = memo.get(time);
    if (stored !== undefined) return stored;
    const value = source(time);
    if (!Number.isFinite(value)) throw new Error('黄经求根所需的星历坐标无效。');
    if (memo.size >= 4096) memo.delete(memo.keys().next().value!);
    memo.set(time, value);
    return value;
  };
  const velocity = speed ?? ((time: number) =>
    signedDegreesDifference(sample(time + minute), sample(time - minute)) / (2 * MOTION_HALF_STEP_DAYS));
  const coarse = (trueNode ? 1 : 10) * DAY_MS;
  const cuts = new Set([start, end]);
  const turns = new Set<number>();
  if (precomputedTurns) {
    for (let t = start; t < end; t += coarse) {
      cuts.add(Math.min(end, t + coarse));
    }
    for (const at of precomputedTurns) {
      if (!(at > start && at < end)) continue;
      let turn = at;
      const lo = Math.max(start, at - 4);
      const hi = Math.min(end, at + 4);
      if (lo < hi) {
        const va = velocity(lo), vb = velocity(hi);
        if (va * vb < 0) {
          turn = bracketedRoot(velocity, lo, hi, 1, va, vb) ?? at;
        }
      }
      turns.add(turn);
      cuts.add(turn);
    }
  } else {
    for (let t = start; t < end; t += coarse) {
      const right = Math.min(end, t + coarse);
      cuts.add(right);
      if (!acceleration) continue;
      const bound = typeof acceleration === 'number' ? acceleration : acceleration(t, sample(t), (right - t) / DAY_MS);
      for (const at of velocityTurns(t, right, sample, velocity, bound, trueNode ? DAY_MS / 48 : DAY_MS / 4)) {
        turns.add(at);
        cuts.add(at);
      }
    }
  }
  const times = [...cuts].sort((a, b) => a - b);
  const segments = times.slice(1).map((right, i) => {
    const left = times[i], from = sample(left);
    const to = sample(right);
    const arc = signedDegreesDifference(to, from);
    return { left, right, from, to, arc, minRel: Math.min(0, arc), maxRel: Math.max(0, arc) };
  });
  const crossings = (target: number, fromTime = start, toTime = end): Hit[] => {
    const hits: Hit[] = [];
    for (const [index, { left: segmentStart, right: segmentEnd, from, to, arc, minRel, maxRel }] of segments.entries()) {
      if (segmentEnd <= fromTime || segmentStart >= toTime) continue;
      // 先裁单调段再求根。先求根再比较毫秒会把恰在参考瞬时的接触舍到窗外。
      const left = Math.max(segmentStart, fromTime);
      const right = Math.min(segmentEnd, toTime);
      if (left === segmentStart && right === segmentEnd) {
        const rel = signedDegreesDifference(target, from);
        if (rel < minRel - 1e-7 || rel > maxRel + 1e-7) continue;
      }
      const a = signedDegreesDifference(left === segmentStart ? from : sample(left), target);
      const b = signedDegreesDifference(right === segmentEnd ? to : sample(right), target);
      if (Math.abs(b - a) > 180) continue; // 越过的是对点
      // 共享端点只由右段收录；入宫须穿越，驻点相切可以构成相位。
      if (a === 0 || (turns.has(left) && Math.abs(a) <= angleEpsilon)) {
        const touch = turns.has(left) && (index > 0
          ? segments[index - 1].arc * arc < 0
          : velocity(left - minute) * velocity(left + minute) <= 0);
        hits.push({ at: left, direction: touch ? 0 : arc < 0 ? -1 : 1 });
      } else if (a * b < 0 && !(turns.has(right) && Math.abs(b) <= angleEpsilon)) {
        const at = monotoneBracketedRoot(t => signedDegreesDifference(sample(t), target), left, right, 1, a, b);
        if (at === null) throw new Error('黄经跨界区间未能收敛。');
        hits.push({ at, direction: arc < 0 ? -1 : 1 });
      }
    }
    return hits;
  };
  const ingresses = () => Array.from({ length: 12 }, (_, i) => crossings(i * 30)
    .flatMap(({ at, direction }) => direction === 0 ? [] : [{
      at, direction, sign: normalizeDegrees(i - Number(direction < 0), 12),
    }])).flat().sort((a, b) => a.at - b.at);
  // 单调段上到固定目标的最近点只会是精确交点、停驻或问期端点。末端取最后一个有效毫秒。
  const extrema = Object.freeze([...new Set([start, ...turns, end - 1])].filter(t => t >= start && t < end).sort((a, b) => a - b));
  return { sample, crossings, ingresses, extrema };
}
