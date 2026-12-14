import { getTwentyEightStarSevenStar } from '../ganzhi-foundation';
import { angularSeparation } from '../astrology/aspects';
import { locateInCyclicIntervals, normalizeDegrees, shortestArcDegrees } from '../astronomy/circle-math';
import { type resolveQizhengOptions } from '../defaults';
import { mansionBoundaries } from './mansions';
import { positionsAt } from './positions';
import { qizhengSolarState } from './solar-state';
import { qizhengDignityLabels, qizhengDignityStates } from './tradition';
import { QIZHENG_SIGN_BRANCHES as signs } from './sign-order';
import qizhengData from './qizheng-tables.json';

const aspects = qizhengData.aspects as readonly { type: '同宫' | '六合' | '四正' | '三方' | '对照'; angle: 0 | 60 | 90 | 120 | 180; orb: number }[];

type Palace = { palace: string; signIndex: number; signBranch: string };
export { qizhengSolarState };

export function starsAt(natalPalaces: ReadonlyMap<number, Palace>, { positions, boundaries, mansionLongitudes }: FlowSky) {
  const sunLon = positions[0]?.longitude;
  return positions.map((star) => {
    // These longitudes come from the sorted, continuous mansion model. Share
    // the longitude table across every star in this sample.
    const target = normalizeDegrees(star.longitude);
    const mansion = boundaries[locateInCyclicIntervals(target, mansionLongitudes, 1, 1e-9)];
    const xiuDegree = shortestArcDegrees(target, mansion.longitude) <= 1e-9 ? 0 : normalizeDegrees(target - mansion.longitude);
    const nearMansionEdge = xiuDegree <= 0.5 || mansion.widthDegrees - xiuDegree <= 0.5;
    const signIndex = Math.floor(target / 30) % 12, signBranch = signs[signIndex];
    const dignityStates = star.key ? qizhengDignityStates(star.key, signBranch) : [];
    const solar = qizhengSolarState(star.key, target, sunLon);
    return { ...star, xiu: mansion.mansion, xiuDegree, nearMansionEdge, sevenStar: getTwentyEightStarSevenStar(mansion.mansion), signIndex, signBranch,
      palace: natalPalaces.get(signIndex)!.palace, dignityStates, dignity: star.key ? dignityStates.map((state) => qizhengDignityLabels[state]).join('/') || '平' : '—',
      ...solar };
  });
}
export type Star = ReturnType<typeof starsAt>[number];
export function matchAspect(first: Star, second: Star, cross: boolean) {
  const angle = angularSeparation(first.longitude, second.longitude);
  // The aspect windows are disjoint, so at most one rule can match.
  const rule = aspects.find(({ angle: exact, orb }) => Math.abs(angle - exact) <= orb);
  if (!rule) return [];
  const deviation = Math.abs(angle - rule.angle);
  const ratio = deviation / rule.orb;
  return [{ star1: `${cross ? '流曜' : ''}${first.name}`, star2: `${cross ? '本命' : ''}${second.name}`, type: rule.type, exactAngle: rule.angle,
    actualAngle: angle, orb: deviation, allowedOrb: rule.orb, orbRatio: ratio,
    closeness: ratio <= 1 / 3 ? '紧密' as const : ratio <= 2 / 3 ? '中等' as const : '宽松' as const,
    precisionClass: first.precision === '现代天文计算' && second.precision === '现代天文计算' ? '同层现代天文' as const : '混合模型' as const }];
}
export const sortAspects = (items: ReturnType<typeof matchAspect>) => items.sort((a, b) => a.orbRatio - b.orbRatio || a.orb - b.orb);

export type FlowSky = {
  positions: ReturnType<typeof positionsAt>;
  boundaries: ReturnType<typeof mansionBoundaries>;
  mansionLongitudes: number[];
};
const recentSky = new Map<string, FlowSky>();

export function exactSky(timestamp: number, options: ReturnType<typeof resolveQizhengOptions>) {
  // Geocentric samples depend only on the instant and node model. They contain
  // no palaces or request-specific data, and starsAt copies them for each chart.
  const key = `${options.nodeModel}:${timestamp}`;
  let sky = recentSky.get(key);
  if (!sky) {
    const boundaries = mansionBoundaries(new Date(timestamp));
    sky = { positions: positionsAt(timestamp, options), boundaries, mansionLongitudes: boundaries.map(({ longitude }) => longitude) };
    if (recentSky.size >= 128) recentSky.delete(recentSky.keys().next().value!);
    recentSky.set(key, sky);
  }
  return sky;
}
