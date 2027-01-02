import dignitiesData from './dignities-tables.json';
import { MAJOR_ASPECT_TYPES } from './natal-aspects';
import { normalizeDegrees, shortestArcDegrees, signedDegreesDifference, zodiacSignIndex } from '../astronomy/circle-math';
import type { PLANETARY_HOUR_DAY_NIGHT_BASIS } from './planetary-hour';

import { CLASSICAL_PLANETS, type ClassicalPlanet, TRADITIONAL_RULER_BY_SIGN as DOMICILES, CLASSICAL_EXALTATION_BY_SIGN as EXALTATIONS, WESTERN_PLANETS } from './constants';

export { CLASSICAL_PLANETS, type ClassicalPlanet } from './constants';

// Dorothean sect rulers (day, night), ordered by element: fire, earth, air, water.
// Note: horary overrides water triplicity to Mars day & night per William Lilly (see horary/radicality-dignity.ts).
const TRIPLICITIES = dignitiesData.TRIPLICITIES as readonly (readonly ClassicalPlanet[])[];

// Egyptian bounds (Tetrabiblos I.20) and Ptolemaic bounds (unified to F. E. Robbins Loeb 1940 Tetrabiblos I.21).
// Each endpoint is exclusive. Note: William Lilly's Christian Astrology (1647) differs slightly in several signs.
export type TermsMode = 'egyptian' | 'ptolemaic';
type TermTable = readonly (readonly { planet: ClassicalPlanet; end: number }[])[];
const EGYPTIAN_TERMS: TermTable = dignitiesData.EGYPTIAN_TERMS as TermTable;
const PTOLEMAIC_TERMS: TermTable = dignitiesData.PTOLEMAIC_TERMS as TermTable;

const FACE_SEQUENCE = ['mars', 'sun', 'venus', 'mercury', 'moon', 'saturn', 'jupiter'] as const;
const weights = Object.freeze({ domicile: 5, exaltation: 4, triplicity: 3, term: 2, face: 1,
  detriment: -5, fall: -4, peregrine: -5 });

// The essential score stacks peregrine with any debilities. The Ibn Ezra-style
// Almuten uses only the positive weights at five places plus day and hour.
export const CLASSICAL_DIGNITY_SCORING = Object.freeze({
  essentialModel: 'lilly-style',
  almutenModel: 'ibn-ezra-five-places',
  triplicities: 'dorothean-sect-ruler',
  terms: 'egyptian',
  faces: 'chaldean',
  weights,
  almutenDayWeight: 7,
  almutenHourWeight: 6,
} as const);

const SIGN_DIGNITIES = DOMICILES.map((domicile, sign) => {
  const opposite = (sign + 6) % 12;
  return Object.freeze({
    domicile, exaltation: EXALTATIONS[sign],
    detriment: DOMICILES[opposite], fall: EXALTATIONS[opposite],
  });
});

export function classicalSignDignities(sign: number) {
  return SIGN_DIGNITIES[sign];
}

export function classicalRulersAt(longitude: number, dayChart: boolean, termsMode: TermsMode = 'egyptian') {
  const lon = normalizeDegrees(longitude);
  const sign = zodiacSignIndex(lon);
  const { domicile, exaltation, detriment, fall } = classicalSignDignities(sign);
  const degree = lon - sign * 30;
  const terms = termsMode === 'ptolemaic' ? PTOLEMAIC_TERMS : EGYPTIAN_TERMS;
  return {
    domicile, exaltation,
    triplicity: TRIPLICITIES[sign % 4][dayChart ? 0 : 1],
    term: terms[sign].find(({ end }) => degree < end)!.planet,
    face: FACE_SEQUENCE[Math.floor(lon / 10) % FACE_SEQUENCE.length],
    detriment, fall,
  };
}

const honors = ['domicile', 'exaltation', 'triplicity', 'term', 'face'] as const;
const debilities = ['detriment', 'fall'] as const;
type DignityKind = keyof typeof weights;
type PlanetPlacement = { id: ClassicalPlanet; longitude: number };

export const CAZIMI_DEG = 17 / 60;
export const COMBUST_DEG = 8.5;
export const UNDER_BEAMS_DEG = 17;
export const DIURNAL_SECT_PLANETS = new Set<ClassicalPlanet>(['sun', 'jupiter', 'saturn']);

/** 西占七曜日照状态。仅焦伤要求与太阳同座，日核优先。 */
export function classicalSolarCondition(planet: string, longitude: number, sunLongitude: number): 'cazimi' | 'combust' | 'under_beams' | null {
  if (planet === 'sun' || !(CLASSICAL_PLANETS as readonly string[]).includes(planet)) return null;
  const sunDist = shortestArcDegrees(longitude, sunLongitude);
  if (sunDist <= CAZIMI_DEG) return 'cazimi';
  if (sunDist <= COMBUST_DEG && zodiacSignIndex(longitude) === zodiacSignIndex(sunLongitude)) return 'combust';
  return sunDist <= UNDER_BEAMS_DEG ? 'under_beams' : null;
}

export function evaluateClassicalSolarAndSectState(
  planet: ClassicalPlanet,
  longitude: number,
  sunLongitude: number,
  dayChart: boolean,
  mercuryLongitude?: number,
): { solarCondition: ReturnType<typeof classicalSolarCondition>; inSect: boolean } {
  const solarCondition = classicalSolarCondition(planet, longitude, sunLongitude);
  const mercuryElongation = signedDegreesDifference(mercuryLongitude ?? longitude, sunLongitude);
  const inSect = planet === 'mercury'
    ? mercuryElongation !== 0 && (mercuryElongation < 0) === dayChart
    : DIURNAL_SECT_PLANETS.has(planet) === dayChart;
  return { solarCondition, inSect };
}

export function scoreClassicalDignity(
  planet: ClassicalPlanet,
  longitude: number,
  dayChart: boolean,
  termsMode: TermsMode = 'egyptian',
) {
  const rulers = classicalRulersAt(longitude, dayChart, termsMode);
  const dignities = honors.filter((kind) => rulers[kind] === planet);
  const peregrine = dignities.length === 0;
  const kinds: DignityKind[] = [...dignities, ...debilities.filter((kind) => rulers[kind] === planet)];
  if (peregrine) kinds.push('peregrine');
  const details = kinds.map((kind) => ({ kind, points: weights[kind] }));
  return { planet, longitude, score: details.reduce((sum, item) => sum + item.points, 0), peregrine, details };
}

export type ReceptionDignity = 'domicile' | 'exaltation' | 'triplicity' | 'term' | 'face';
const majorReceptionDignities = ['domicile', 'exaltation'] as const;
const allReceptionDignities = ['domicile', 'exaltation', 'triplicity', 'term', 'face'] as const;

export interface ClassicalReceptionOptions {
  dayChart?: boolean;
  termsMode?: TermsMode;
  includeMinor?: boolean;
}

export function calculateClassicalReceptions(
  planets: readonly PlanetPlacement[],
  aspects: readonly { first: string; second: string; type: string }[],
  options: ClassicalReceptionOptions = {},
) {
  const { dayChart = true, termsMode = 'egyptian', includeMinor = false } = options;
  const activeDignities: readonly ReceptionDignity[] = includeMinor ? allReceptionDignities : majorReceptionDignities;
  const placements = planets.map((planet) => ({ ...planet, rulers: classicalRulersAt(planet.longitude, dayChart, termsMode) }));
  return placements.flatMap((first, index) => placements.slice(index + 1).flatMap((second) => {
    const receivedByFirst = activeDignities.filter((kind) => second.rulers[kind] === first.id);
    const receivedBySecond = activeDignities.filter((kind) => first.rulers[kind] === second.id);
    const directions: Array<{ host: ClassicalPlanet; guest: ClassicalPlanet; by: ReceptionDignity[] }> = [];
    if (receivedByFirst.length) directions.push({ host: first.id, guest: second.id, by: receivedByFirst });
    if (receivedBySecond.length) directions.push({ host: second.id, guest: first.id, by: receivedBySecond });
    if (!directions.length) return [];
    const mutual = directions.length === 2;
    const mutualTypes = mutual ? [
      ...activeDignities.filter((kind) => receivedByFirst.includes(kind) && receivedBySecond.includes(kind)),
      ...(receivedByFirst.some((a) => receivedBySecond.some((b) => a !== b)) ? ['mixed' as const] : []),
    ] : [];
    const aspect = aspects.find((a) => MAJOR_ASPECT_TYPES.has(a.type) &&
      ((a.first === first.id && a.second === second.id) || (a.first === second.id && a.second === first.id)));
    return [{ first: first.id, second: second.id, mutual, mutualTypes, directions, hasAspect: !!aspect, aspect: aspect?.type ?? null }];
  }));
}

type AlmutenPlaces = Record<'sun' | 'moon' | 'asc' | 'fortune' | 'syzygy', number>;
type PlanetaryRulers = { dayRuler: string; ruler: string; dayNightBasis?: typeof PLANETARY_HOUR_DAY_NIGHT_BASIS };

export function calculateAlmutenFiguris(
  places: AlmutenPlaces,
  dayChart: boolean,
  planetaryRulers: PlanetaryRulers | null,
  termsMode: TermsMode = 'egyptian',
) {
  // The five places vote with positive essential dignities. The sunrise-based
  // planetary day and hour add their respective Ibn Ezra-style weights.
  const votes = (Object.keys(places) as Array<keyof AlmutenPlaces>).map((id) => {
    const longitude = places[id], rulers = classicalRulersAt(longitude, dayChart, termsMode);
    return { id, longitude, votes: honors.flatMap((kind) => {
      const planet = rulers[kind];
      return planet ? [{ planet, kind, points: weights[kind] }] : [];
    }) };
  });
  const scores = CLASSICAL_PLANETS.map((planet) => {
    const essential = votes.reduce((total, place) => total + place.votes.reduce(
      (sum, vote) => sum + (vote.planet === planet ? vote.points : 0), 0), 0);
    const day = planetaryRulers?.dayRuler === planet ? CLASSICAL_DIGNITY_SCORING.almutenDayWeight : 0;
    const hour = planetaryRulers?.ruler === planet ? CLASSICAL_DIGNITY_SCORING.almutenHourWeight : 0;
    return { planet, essential, day, hour, score: essential + day + hour };
  }).sort((a, b) => b.score - a.score);
  const winners = scores.filter(({ score }) => score === scores[0].score).map(({ planet }) => planet);
  return { winners, score: scores[0].score, placements: votes, scores, planetaryRulers };
}

export interface DispositorChainResult {
  links: Record<ClassicalPlanet, ClassicalPlanet>;
  selfRulers: ClassicalPlanet[];
  finalDispositors: ClassicalPlanet[];
  cycles: ClassicalPlanet[][];
  sunPath: ClassicalPlanet[];
  moonPath: ClassicalPlanet[];
  paths: Record<ClassicalPlanet, ClassicalPlanet[]>;
  outerDispositors: Partial<Record<'uranus' | 'neptune' | 'pluto', ClassicalPlanet>>;
}

/**
 * 渲染期纯函数：基于古典七星入庙守护关系计算定位星链、终局定位星、定位树与互容闭环。
 */
export function buildDispositorChain(
  points: ReadonlyArray<{ id: string; signIndex: number }>,
): DispositorChainResult | null {
  const byId = new Map<string, number>();
  for (const pt of points) {
    if (WESTERN_PLANETS.includes(pt.id as (typeof WESTERN_PLANETS)[number])) {
      byId.set(pt.id, normalizeDegrees(pt.signIndex, 12));
    }
  }
  if (!CLASSICAL_PLANETS.every((id) => byId.has(id))) return null;
  const links = Object.fromEntries(
    CLASSICAL_PLANETS.map((id) => [id, DOMICILES[byId.get(id)!]]),
  ) as Record<ClassicalPlanet, ClassicalPlanet>;

  const selfRulers = CLASSICAL_PLANETS.filter((id) => links[id] === id);
  const cycles: ClassicalPlanet[][] = [];
  const seenCycleKeys = new Set<string>();

  const trace = (start: ClassicalPlanet): ClassicalPlanet[] => {
    const path: ClassicalPlanet[] = [start];
    let cur = start;
    while (true) {
      const next = links[cur];
      if (next === cur) break;
      const loopIdx = path.indexOf(next);
      path.push(next);
      if (loopIdx >= 0) {
        const loop = path.slice(loopIdx, -1);
        if (loop.length >= 2) {
          const minIdx = loop.indexOf([...loop].sort()[0]);
          const canonical = [...loop.slice(minIdx), ...loop.slice(0, minIdx)];
          const key = canonical.join('>');
          if (!seenCycleKeys.has(key)) {
            seenCycleKeys.add(key);
            cycles.push(canonical);
          }
        }
        break;
      }
      cur = next;
    }
    return path;
  };

  const paths = Object.fromEntries(CLASSICAL_PLANETS.map((p) => [p, trace(p)])) as Record<ClassicalPlanet, ClassicalPlanet[]>;
  const outerDispositors: Partial<Record<'uranus' | 'neptune' | 'pluto', ClassicalPlanet>> = {};
  for (const outer of ['uranus', 'neptune', 'pluto'] as const) {
    const signIdx = byId.get(outer);
    if (signIdx !== undefined) outerDispositors[outer] = DOMICILES[signIdx];
  }
  const finalDispositors = selfRulers.length === 1 && cycles.length === 0 ? selfRulers : [];
  return {
    links,
    selfRulers,
    finalDispositors,
    cycles,
    sunPath: paths.sun,
    moonPath: paths.moon,
    paths,
    outerDispositors,
  };
}

export function formatDispositorChain(
  points: ReadonlyArray<{ id: string; signIndex: number }>,
  names: Record<string, string>,
  options?: { detailed?: boolean },
): string {
  const chain = buildDispositorChain(points);
  if (!chain) return '';
  const fmt = (id: ClassicalPlanet) => names[id] ?? id;
  const finals = chain.finalDispositors.length === 1
    ? `终局定位星：${fmt(chain.finalDispositors[0])}（七星归聚）`
    : chain.selfRulers.length > 0
      ? `无单一终局定位星（多中心分流：独立入庙 ${chain.selfRulers.map(fmt).join('、')}）`
      : '无单一终局定位星（无入庙自守星）';
  const mutualCycles = chain.cycles.filter((c) => c.length === 2);
  const multiCycles = chain.cycles.filter((c) => c.length >= 3);
  const mutualText = mutualCycles.length
    ? `；互容闭环：${mutualCycles.map((c) => c.map(fmt).join('→') + `→${fmt(c[0])}`).join('、')}`
    : '';
  const multiText = multiCycles.length
    ? `；多星循环链：${multiCycles.map((c) => c.map(fmt).join('→') + `→${fmt(c[0])}`).join('、')}`
    : '';
  const sunNote = `太阳链：${chain.sunPath.map(fmt).join('→')}`;
  const moonNote = `月亮链：${chain.moonPath.map(fmt).join('→')}`;
  if (!options?.detailed) {
    return `定位星链（古典守护）：${finals}${mutualText}${multiText}；${sunNote}；${moonNote}。`;
  }
  const restPaths = (['mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const)
    .map((p) => `${fmt(p)}链：${chain.paths[p].map(fmt).join('→')}`)
    .join('；');
  const outerEntries = (['uranus', 'neptune', 'pluto'] as const)
    .flatMap((o) => chain.outerDispositors[o] ? [`${names[o] ?? o}→${fmt(chain.outerDispositors[o]!)}`] : []);
  const outerNote = outerEntries.length ? `；三王星古典定位：${outerEntries.join('、')}` : '';
  return `定位星链（古典守护）：${finals}${mutualText}${multiText}；${sunNote}；${moonNote}；${restPaths}${outerNote}。`;
}

export function summarizeCoreHouseRulers(
  houses: ReadonlyArray<{ house: number; sign: string; signIndex: number }>,
  points: ReadonlyArray<{ id: string; name: string; sign: string; house: number }>,
  aspects: ReadonlyArray<{ first: string; second: string; name: string; type: string; deviation: number }>,
  dignities: ReadonlyArray<{ planet: string; score: number; details: ReadonlyArray<{ kind: string }> }> | undefined,
  houseDomains: readonly string[],
  coreHouses: readonly number[] = [1, 2, 5, 7, 10],
): string {
  const byId = new Map(points.map((p) => [p.id, p]));
  const digById = new Map((dignities ?? []).map((d) => [d.planet, d]));
  const benefics = new Set(['venus', 'jupiter']);
  const malefics = new Set(['mars', 'saturn']);
  const hardSet = new Set(['conjunction', 'square', 'opposition']);
  const softSet = new Set(['trine', 'sextile', 'conjunction']);

  const tagZh: Record<string, string> = { domicile: '入庙', exaltation: '曜升', detriment: '失势', fall: '落陷', peregrine: '游离' };

  return houses
    .filter((h) => coreHouses.includes(h.house))
    .map((h) => {
      const rulerId = DOMICILES[h.signIndex];
      const pt = byId.get(rulerId);
      const dig = digById.get(rulerId);
      const digTags = dig?.details.map((d) => tagZh[d.kind]).filter(Boolean) ?? [];
      const contacts = aspects
        .filter((a) => (a.first === rulerId || a.second === rulerId) && a.deviation <= 5)
        .flatMap((a) => {
          const other = a.first === rulerId ? a.second : a.first;
          const otherName = byId.get(other)?.name ?? other;
          if (malefics.has(other) && hardSet.has(a.type)) return [`受${otherName}${a.name}克(${a.deviation.toFixed(1)}°)`];
          if (benefics.has(other) && softSet.has(a.type)) return [`得${otherName}${a.name}助(${a.deviation.toFixed(1)}°)`];
          return [];
        })
        .slice(0, 2);
      const statusStr = [digTags.length ? digTags.join('/') : '', ...contacts].filter(Boolean).join('；');
      const placeStr = pt ? `${pt.name}飞第${pt.house}宫（${pt.sign}）` : rulerId;
      const domain = (houseDomains[h.house - 1] ?? '').split('/')[0] || `第${h.house}宫`;
      return `第${h.house}宫（${domain}·${h.sign}）：${placeStr}${statusStr ? `［${statusStr}］` : ''}`;
    })
    .join('\n');
}
