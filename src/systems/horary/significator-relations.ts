import { normalizeLongitude as normDeg, shortestArcDegrees as separation } from '../astronomy/circle-math';
import { CLASSICAL_PLANETS, type ClassicalPlanet, WESTERN_PLANET_NAMES_ZH as PLANET_ZH } from '../astrology/constants';
import { evaluateReceptionBetween, type MutualReceptionResult, type ReceptionDetail, type RulersByPlanet } from './ephemeris-events';
import type { PlanetPositions } from './ephemeris-events';

export function buildHorarySignificatorRelations(
  ascLord: ClassicalPlanet | null,
  quesitedLord: ClassicalPlanet | null,
  raw: PlanetPositions,
  rulers: RulersByPlanet,
) {
  const receptions: ReceptionDetail[] = [];
  const mutualReceptions: MutualReceptionResult[] = [];
  const keyPlanets = [...new Set([ascLord, 'moon' as const, quesitedLord])].filter((p) => p !== null);

  const mirrorOrb = 1;
  const mirrorContacts = (axis: number) => {
    const out: Array<{ source: ClassicalPlanet; target: ClassicalPlanet; longitude: number; deviation: number; allowedOrb: number }> = [];
    const seen = new Set<string>();
    for (const target of keyPlanets) {
      for (const source of keyPlanets) {
        if (source === target) continue;
        const pairKey = [source, target].sort().join(':');
        if (seen.has(pairKey)) continue;
        const longitude = normDeg(axis - raw[source].lon);
        const deviation = separation(raw[target].lon, longitude);
        if (deviation <= mirrorOrb) {
          seen.add(pairKey);
          out.push({ source, target, longitude, deviation, allowedOrb: mirrorOrb });
        }
      }
    }
    for (const source of keyPlanets) {
      for (const target of CLASSICAL_PLANETS) {
        if (source === target) continue;
        const pairKey = [source, target].sort().join(':');
        if (seen.has(pairKey)) continue;
        const longitude = normDeg(axis - raw[source].lon);
        const deviation = separation(raw[target].lon, longitude);
        if (deviation <= mirrorOrb) {
          seen.add(pairKey);
          out.push({ source, target, longitude, deviation, allowedOrb: mirrorOrb });
        }
      }
    }
    return out;
  };
  const significatorAntiscia = {
    antiscia: mirrorContacts(180),
    contraAntiscia: mirrorContacts(0),
  };
  const mutualFor = (a: ClassicalPlanet, b: ClassicalPlanet, outer: boolean) => {
    const rAB = evaluateReceptionBetween(a, b, rulers), rBA = evaluateReceptionBetween(b, a, rulers);
    if (!outer) {
      if (rAB) receptions.push(rAB);
      if (rBA) receptions.push(rBA);
    }
    if (!rAB || !rBA || !(rAB.isMajorReception || rBA.isMajorReception)) return;
    const bothMajor = rAB.isMajorReception && rBA.isMajorReception;
    if (outer && !bothMajor) return;
    mutualReceptions.push({
      planetA: a, planetB: b, type: bothMajor ? 'major_mutual' : 'mixed_mutual', aInB: rAB, bInA: rBA,
      descriptionZh: outer
        ? `外围庙/旺互容：${PLANET_ZH[a]} 与 ${PLANET_ZH[b]} 互相拥有主要主权`
        : `${bothMajor ? '强互容（庙/旺互容）' : '混合互容'}：${PLANET_ZH[a]} 与 ${PLANET_ZH[b]} 互相接纳`,
    });
  };
  keyPlanets.forEach((a, i) => keyPlanets.slice(i + 1).forEach((b) => mutualFor(a, b, false)));
  CLASSICAL_PLANETS.forEach((a, i) => CLASSICAL_PLANETS.slice(i + 1).forEach((b) => {
    if (!mutualReceptions.some(({ planetA, planetB }) => (planetA === a && planetB === b) || (planetA === b && planetB === a))) {
      mutualFor(a, b, true);
    }
  }));

  return { significatorAntiscia, receptions, mutualReceptions };
}
