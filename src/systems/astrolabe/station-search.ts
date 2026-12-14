import astrolabePeriodData from './astrolabe-period-tables.json';
import { planetStationRate } from '../astrology/planet-motion';
import { DAY_MS as day, timestampToJulianDay } from '../shared/julian-day';
import { signedDegreesDifference } from '../astronomy/circle-math';
import { bracketedRoot, chordCanTurn, findStations, MOTION_HALF_STEP_DAYS } from '../astronomy/root-finder';
import { velocityTurns } from '../astronomy/longitude-arc';
import { pathSize, restoreStation, stationStart, stationStep } from './station-format';

// Conservative upper bounds on apparent longitude curvature (degrees/day²)
// for the embedded ephemeris over 1900–2100. These leave over threefold
// headroom over the largest half-day second differences in that interval.
export const { maxAcceleration } = astrolabePeriodData;

export const nodeProbe = 15 * 60_000;

/** 外部采样器不能使用内置星历的加速度界。普通弧沿原二分路径细分六小时格至 1/32；
 * 涉及真交点的绝对及相对运动继续细分至中心差分半步。仅保证可分辨的变号。 */
export function sampledStationCuts(left: number, right: number, speed: (time: number) => number, includesNode: boolean) {
  const span = right - left;
  const resolution = day * (includesNode ? MOTION_HALF_STEP_DAYS : 1 / 128);
  const n = 2 ** Math.max(0, Math.ceil(Math.log2(span / resolution)));
  const roots = findStations(Array.from({ length: n + 1 }, (_, i) => left + span * i / n), speed, 1);
  // 探针恰逢零速不一定反向。同向通过的零速点仍可跨宫、换座，不能当成相切点排除。
  const probe = Math.min(60_000, span / (2 * n));
  return roots.filter(t => speed(t - probe) * speed(t + probe) < 0);
}

// 1900–2100 年及两端探测日，audit-western-node 每三小时共 587 329 点，最大三阶差分约 0.02464°/日³。
// 0.2 是星历实测搜索余量，非理论误差保证，日速另留 1e-4 噪声余量。
export const nodeJerk = 0.2;
export const nodeSpeedMargin = 1e-4;
export function nodeMayTurn(start: number, end: number, from: number, arc: number, sample: (t: number) => number) {
  // 三点二次插值得端速误差 J d²/12，端速间线性插值再加 J d²/8。
  const days = (end - start) / day;
  const half = signedDegreesDifference(sample((start + end) / 2), from);
  const slope = arc / days, spread = Math.abs(4 * half - 2 * arc) / days;
  return Math.abs(slope) - spread <= nodeJerk * days ** 2 * (1 / 12 + 1 / 8) + nodeSpeedMargin + 1e-8 / days;
}

function representableStation(refined: number, start: number) {
  const path = Math.round((refined - start) * pathSize / stationStep);
  if (path <= 0 || path >= pathSize) return refined;
  const cell = (start - stationStart) / stationStep;
  const at = restoreStation(cell, path);
  // 26 位夹根路径间距约 0.322 ms。若最近路径刚好越过半秒，
  // 应在同一舍入秒内取最近路径，确保分页归属不被压缩改变。
  const shift = Math.round(refined / 1000) - Math.round(at / 1000);
  return shift ? restoreStation(cell, path + shift) : at;
}

// 极慢行星在半秒附近，单次差分的末位噪声可能改变整秒的归属。
// 对称割线外推抵消二阶曲率，再对不同时距求平均，避免将一个星历浮点尾数当作趋势。
export function refinePlanetStation(t: number, longitude: (jd: number) => number) {
  const speed = (time: number) => planetStationRate(longitude, timestampToJulianDay(time));
  const half = Math.floor(t / 1000) * 1000 + 500;
  if (Math.abs(t - half) > 5) return t;
  const estimate = (d: number) => {
    const a = speed(half - d), b = speed(half + d);
    return a*b < 0 ? -d*(a+b)/(b-a) : NaN;
  };
  let sum = 0;
  for (let d=1000; d<=24_000; d+=1000) sum += (4 * estimate(d) - estimate(2*d)) / 3;
  const offset = sum / 24;
  if (!Number.isFinite(offset) || Math.abs(offset)>10) return t;
  return representableStation(half + offset, Math.floor(t / stationStep) * stationStep);
}

/** 内置真交点采用瞬时解析速度。停驻与切弧共用 UTC 固定格，分页不改变根的位置。
 * 两端同号不能排除双转折。仅单次变号时直接夹根，否则保留自适应拆格。 */
export function absoluteNodeCuts(sample: (t: number) => number, speed: (t: number) => number, step: number) {
  const cache = new Map<number, number[]>();
  // 极慢转向处最后一毫秒内的日速可能因舍入反复变号。用两组对称割线消去
  // 斜率变化带来的二阶偏移，保留原索引分辨率。两侧不再变号时不移动原根。
  const refine = (t: number, start: number) => {
    const estimate = (d: number) => {
      const a = speed(t - d), b = speed(t + d);
      return a * b < 0 ? -d * (a + b) / (b - a) : NaN;
    };
    const offset = (4 * estimate(500) - estimate(1000)) / 3;
    if (!Number.isFinite(offset) || Math.abs(offset) > 2) return t;
    const refined = t + offset;
    if (step !== stationStep) return refined;
    return representableStation(refined, start);
  };
  const cell = (start: number) => {
    const end = start + step;
    const arc = signedDegreesDifference(sample(end), sample(start));
    if (!chordCanTurn(arc, step / day, maxAcceleration.true_node)) return [];
    const a = speed(start), b = speed(end);
    // 同号时用线性插值误差 J Δ² / 8 排除零点；
    // 异号且弦速差超过 J Δ² / 2 时为单调段，否则继续拆分，不能漏掉同格内的双根。
    const jerk = nodeJerk, margin = nodeSpeedMargin;
    const search = (lo: number, hi: number, va: number, vb: number): number[] => {
      const error = jerk * ((hi - lo) / day) ** 2;
      if (va * vb > 0 && Math.min(Math.abs(va), Math.abs(vb)) > error / 8 + margin) return [];
      if (va * vb < 0 && Math.abs(va - vb) > error / 2 + 2 * margin) {
        const root = bracketedRoot(speed, lo, hi, 1, va, vb);
        return root === null ? [] : [root];
      }
      if (hi - lo <= day / 48) return velocityTurns(lo, hi, sample, speed, maxAcceleration.true_node, day / 48);
      const mid = (lo + hi) / 2, v = speed(mid);
      return [...search(lo, mid, va, v), ...search(mid, hi, v, vb)];
    };
    const roots = search(start, end, a, b);
    const cuts: number[] = [];
    let previous = 0;
    for (const root of roots) {
      if (root === null) continue;
      const center = sample(root);
      const before = signedDegreesDifference(center, sample(root - nodeProbe));
      const after = signedDegreesDifference(sample(root + nodeProbe), center);
      if (before * after >= 0 || (previous * after > 0 && root - cuts.at(-1)! <= 2 * nodeProbe)) continue;
      cuts.push(root);
      previous = after;
    }
    // 极慢转向时，黄经净变化可能接近浮点噪声。
    // 若整格两端已确认变向，但所有近场探针都未确认，则扩大净位移探针再复核。
    if (!cuts.length && a * b < 0) {
      const root = bracketedRoot(speed, start, end, 1, a, b);
      if (root !== null) {
        const center = sample(root);
        const before = signedDegreesDifference(center, sample(root - 2 * nodeProbe));
        const after = signedDegreesDifference(sample(root + 2 * nodeProbe), center);
        if (a * before > 0 && b * after > 0) cuts.push(root);
      }
    }
    return cuts.map(t => refine(t, start));
  };
  const cutsAt = (start: number) => {
    let cuts = cache.get(start);
    if (!cuts) cache.set(start, cuts = cell(start));
    return cuts;
  };
  const direction = (t: number) => Math.sign(signedDegreesDifference(sample(t + nodeProbe), sample(t)));
  const duplicate = (time: number, start: number) => {
    // 极值可能紧贴六小时边界。两格都找到同向转折且探测窗重叠时，
    // 优先两端速度确实异号的一格，其次取较早根；按相邻固定格复核，不依赖本页看见哪些事件。
    const edge = time - start < step / 2 ? start : start + step;
    if (Math.abs(time - edge) > 2 * nodeProbe) return false;
    const adjacent = edge === start ? start - step : start + step;
    const bracket = (t: number) => speed(t) * speed(t + step) < 0;
    if (bracket(start) && !bracket(adjacent)) return false;
    return cutsAt(adjacent).some(other => other !== time && Math.abs(time - other) <= 2 * nodeProbe
      && direction(other) === direction(time)
      && (bracket(start) !== bracket(adjacent) ? bracket(adjacent) : other < time));
  };
  return (from: number, to: number) => {
    const result = new Set<number>();
    for (let start = Math.floor(from / step) * step; start < to; start += step) {
      for (const time of cutsAt(start)) {
        if (time >= from && time <= to && !duplicate(time, start)) result.add(time);
      }
    }
    return [...result];
  };
}
