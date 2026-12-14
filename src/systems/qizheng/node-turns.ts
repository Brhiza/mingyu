import accelerationTable from '../astrolabe/astrolabe-period-tables.json';
import { velocityTurns } from '../astronomy/longitude-arc';
import { bracketedRoot } from '../astronomy/root-finder';
import { signedDegreesDifference } from '../astronomy/circle-math';
import { DAY_MS } from '../astronomy/ephemeris';
import { motionDelta, MOTION_HALF_STEP_MS } from './positions';
import type { PeriodSampleCache } from './period-events';

// 与西占共用真交点黄经加速度的搜索余量（度/日²），并非星历服务的误差保证。
const acceleration = accelerationTable.maxAcceleration.true_node;
export const isNode = (name: string) => name === '罗睺(火余)' || name === '计都(土余)';

/** 罗计本为对宫，速度同向。按相同的中心差分和噪声带验证实际变号，剔除只触零的点。
 * 只搜索本次请求的窗口；年片已有的格点黄经可直接复用，无须每个本命目标重新求根。 */
export function nodeTurns(grid: readonly number[], at: PeriodSampleCache) {
  const name = '罗睺(火余)';
  const longitude = (t: number) => at(t, [name]).get(name)!;
  const h = MOTION_HALF_STEP_MS;
  const speed = (t: number) => motionDelta(longitude(t - h), longitude(t + h)) * DAY_MS / (2 * h);
  const residual = (t: number) => signedDegreesDifference(longitude(t + h), longitude(t - h));
  const cuts = new Set<number>();
  const start = grid[0], end = grid[grid.length - 1];
  // 若问期首尾本身就在零速带内，带的另一端可能在窗外，不能只等相邻格点异号。
  if (!speed(start)) cuts.add(start);
  if (!speed(end)) cuts.add(end);
  for (let i = 1; i < grid.length; i++) {
    const roots = velocityTurns(grid[i - 1], grid[i], longitude, speed, acceleration, h);
    for (const t of roots) if (t >= start && t <= end) cuts.add(t);
  }
  // 差分噪声带可能覆盖相邻格点。对连续的零速区只比较两侧一次，
  // 否则分别检查两个端点都会遇到零速，真实的顺逆转换反而被过滤。
  const bands: { first: number; last: number }[] = [];
  for (const t of [...cuts].sort((a, b) => a - b)) {
    const prev = bands.at(-1);
    if (prev && speed(prev.last) === 0 && speed(t) === 0 && speed((prev.last + t) / 2) === 0) prev.last = t;
    else bands.push({ first: t, last: t });
  }
  // 相邻切点中线之外可能是另一场停逆。只在本带两侧扩大到首次可判向处，
  // 防止窗口截在较宽零速带内时，固定前后一分钟仍在带内而漏掉变向。
  const probe = (edge: number, limit: number) => {
    const distance = Math.abs(limit - edge), direction = Math.sign(limit - edge);
    for (let delta = h; delta < distance; delta *= 2) {
      const point = edge + direction * delta;
      if (speed(point) !== 0) return point;
    }
    return limit;
  };
  return bands.flatMap(({ first, last }, i) => {
    const left = probe(first, i ? (bands[i - 1].last + first) / 2 : first - DAY_MS);
    const right = probe(last, i + 1 < bands.length ? (last + bands[i + 1].first) / 2 : last + DAY_MS);
    const b = speed(right);
    if (!(speed(left) * b < 0)) return [];
    // 噪声带仅用于判明方向，时间由未量化的两侧黄经差求根。
    // 当极慢折返恰在边界，差分的浮点零带可跨越数毫秒。先查共同端点，
    // 避免两个问窗从不同侧二分得到不同的归属，甚至把整秒事件记到前一秒。
    const boundary = [start, end].find(t => t >= first && t <= last && residual(t) === 0);
    const time = boundary ?? bracketedRoot(residual, left, right, 1);
    if (time === null) throw new Error('真交点停驻时刻未能收敛。');
    if (time < start || time >= end) return [];
    return [{ at: time, direction: b < 0 ? '逆行' as const : '顺行' as const }];
  });
}
