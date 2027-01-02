import { normalizeDegrees, signedDegreesDifference } from '../astronomy/circle-math';
import { findMatchingAspectRule } from '../astrology/aspects';
import { WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { synastryAspectRules } from '../astrology/natal-aspects';
import { transitArc } from '../astrology/transit-arc';
import { civilDateTimeToUtcTimestamp } from '../shared/fixed-offset-time';
import { uniqueFlowAxisContacts } from './synastry-axes';
import { simultaneousWindows, type AnnualSyncWindow } from './annual-windows';

type Point = { id: string; name: string; longitude: number };
const movingBodies = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node'] as const;
const offsets = synastryAspectRules.flatMap(({ angle }) => angle === 0 || angle === 180 ? [angle] : [angle, -angle]);

export function matchTransitPoints(moving: Point[], natalPoints: Point[], transitOrb: number) {
  const hits = moving.flatMap((tr) => natalPoints.flatMap((nat) => {
    const aspect = findMatchingAspectRule(tr.longitude, nat.longitude, synastryAspectRules, () => transitOrb);
    return aspect ? [{ transitBody: tr.id, transitName: tr.name, natalPoint: nat.id, natalName: nat.name, ...aspect }] : [];
  }));
  // 先依实际点位与容许度命中，再共轴合并。单选下降、天底或南交仍保留所选端。
  return uniqueFlowAxisContacts(hits).sort((a, b) => a.deviation - b.deviation);
}

type AnnualHit = ReturnType<typeof matchTransitPoints>[number] & { utcDateTime: string };

/** 一个公历年内木土天海冥与北交的可达黄经弧均短于半周。将目标提到年初所在的连续分支，
 * 同星同时引动的两项偏差中较大者，在两中心的中点或最靠近中点的可达端点取最小值。 */
export function simultaneousTransits(year: number, bothBornAt: number, p1: Point[], p2: Point[], transitOrb: number) {
  const jan1 = (y: number) => civilDateTimeToUtcTimestamp({ year: y, month: 1, day: 1 }, 8);
  const start = Math.max(jan1(year), bothBornAt), until = jan1(year + 1);
  const toPerson1: AnnualHit[] = [], toPerson2: AnnualHit[] = [], sharedBodies: string[] = [];
  const windows: AnnualSyncWindow[] = [];
  const result = { year, sharedBodies, toPerson1, toPerson2, windows, validFrom: start < until ? new Date(start).toISOString() : null };
  if (start >= until) return result;
  for (const id of movingBodies) {
    const track = transitArc(id, start, until);
    const name = WESTERN_PLANET_NAMES_ZH[id];
    const origin = track.sample(start);
    const extrema = track.extrema.map(at => ({ at, value: signedDegreesDifference(track.sample(at), origin) }));
    const low = Math.min(...extrema.map(e => e.value)), high = Math.max(...extrema.map(e => e.value));
    const clamp = (v: number) => Math.max(low, Math.min(high, v));
    const centers = (points: Point[]) => [...new Set(points.flatMap(p => offsets
      .map(delta => signedDegreesDifference(normalizeDegrees(p.longitude + delta), origin))
      .filter(c => c >= low - transitOrb && c <= high + transitOrb)))];
    const a = centers(p1), b = centers(p2);
    if (!a.length && !b.length) continue;
    const crossingCache = new Map<number, ReturnType<typeof track.crossings>>();
    const crossings = (shift: number) => {
      if (shift < low - 1e-9 || shift > high + 1e-9) return [];
      let cached = crossingCache.get(shift);
      if (!cached) {
        cached = track.crossings(normalizeDegrees(origin + shift));
        crossingCache.set(shift, cached);
      }
      return cached;
    };
    const when = (value: number) => {
      const crossing = crossings(value)[0];
      const at = crossing?.at ?? extrema.find(e => e.value === value)?.at;
      if (at === undefined) throw new Error('未能定位年度同步黄经的实际行运时刻。');
      return at;
    };
    const hits = (points: Point[], value: number, at: number) => {
      const moving = [{ id, name, longitude: normalizeDegrees(origin + value) }];
      return matchTransitPoints(moving, points, transitOrb).map(hit => ({ ...hit, utcDateTime: new Date(Math.floor(at)).toISOString() }));
    };
    let best: { value: number; score: number } | undefined;
    for (const x of a) for (const y of b) {
      const value = clamp((x + y) / 2);
      const score = Math.max(Math.abs(x - value), Math.abs(y - value));
      if (score <= transitOrb && (!best || score < best.score || (score === best.score && value < best.value))) best = { value, score };
    }
    if (best) {
      const at = when(best.value);
      const first = hits(p1, best.value, at), second = hits(p2, best.value, at);
      if (first.length && second.length) {
        sharedBodies.push(name);
        windows.push(...simultaneousWindows(track, name, origin, start, until, a, b, transitOrb, low, high));
        toPerson1.push(...first);
        toPerson2.push(...second);
        continue;
      }
    }
    const individual = (values: number[], points: Point[]) => {
      if (!values.length) return [];
      const closest = values.sort((x, y) => Math.abs(x - clamp(x)) - Math.abs(y - clamp(y)) || x - y)[0];
      const value = clamp(closest);
      return hits(points, value, when(value));
    };
    toPerson1.push(...individual(a, p1));
    toPerson2.push(...individual(b, p2));
  }
  for (const hits of [toPerson1, toPerson2]) hits.sort((a, b) => a.deviation - b.deviation);
  windows.sort((p, q) => p.from - q.from);
  return result;
}
