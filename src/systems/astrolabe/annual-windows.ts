import { normalizeDegrees, signedDegreesDifference } from '../astronomy/circle-math';
import type { transitArc } from '../astrology/transit-arc';

export type AnnualSyncWindow = {
  transitName: string;
  from: number;
  until: number;
  endExclusive: boolean;
  centerPasses: number[];
};

/** 每对相位中心各自左右扩展容许度；求交后合并，得到同星同时引动任一双方点位的黄经集合。
 * 每个合并区间的两个边界、以及每对中心的等偏差点都沿实际黄经弧求根。 */
export function simultaneousWindows(
  track: ReturnType<typeof transitArc>, name: string, origin: number, start: number, end: number,
  a: number[], b: number[], orb: number, trackLow = -Infinity, trackHigh = Infinity,
) {
  const pairs = a.flatMap(x => b.flatMap(y => {
    const low = Math.max(x, y) - orb, high = Math.min(x, y) + orb;
    return low <= high ? [{ low, high, center: (x + y) / 2 }] : [];
  }));
  const bands: Array<{ low: number; high: number }> = [];
  for (const { low, high } of pairs.sort((p, q) => p.low - q.low)) {
    const last = bands.at(-1);
    if (last && last.high >= low) last.high = Math.max(last.high, high);
    else bands.push({ low, high });
  }
  const crossingCache = new Map<number, number[]>();
  const crossings = (shift: number) => {
    if (shift < trackLow - 1e-9 || shift > trackHigh + 1e-9) return [];
    let cached = crossingCache.get(shift);
    if (!cached) {
      cached = track.crossings(normalizeDegrees(origin + shift)).map(hit => hit.at);
      crossingCache.set(shift, cached);
    }
    return cached;
  };
  const passes = [...new Set(pairs.map(pair => pair.center))].flatMap(crossings).sort((x, y) => x - y);
  const windows: AnnualSyncWindow[] = [];
  const append = (from: number, until: number) => {
    const prev = windows.at(-1);
    if (prev && prev.until === from) {
      prev.until = until;
      prev.endExclusive = until === end;
    } else windows.push({ transitName: name, from, until, endExclusive: until === end, centerPasses: [] });
  };
  const boundaries = [...new Set(bands.flatMap(({ low, high }) => [...crossings(low), ...crossings(high)]))];
  const edges = new Set(boundaries);
  const cuts = [...new Set([start, ...boundaries, end])].sort((x, y) => x - y);
  for (let i = 1; i < cuts.length; i++) {
    const from = cuts[i - 1], until = cuts[i];
    // 容许度含等号，单独保留与容许度边界相切但两侧都不命中的瞬间。
    if (edges.has(from)) append(from, from);
    const shift = signedDegreesDifference(track.sample((from + until) / 2), origin);
    if (bands.some(({ low, high }) => shift >= low && shift <= high)) append(from, until);
  }
  for (const window of windows) {
    window.centerPasses = [...new Set(passes.filter(t => t >= window.from && t <= window.until).map(Math.floor))];
    window.from = Math.floor(window.from);
    window.until = Math.floor(window.until);
  }
  return windows;
}
