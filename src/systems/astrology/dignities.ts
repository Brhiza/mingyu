import { normalizeDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import type { PLANETARY_HOUR_DAY_NIGHT_BASIS } from './planetary-hour';

import { CLASSICAL_PLANETS, type ClassicalPlanet, TRADITIONAL_RULER_BY_SIGN as DOMICILES, CLASSICAL_EXALTATION_BY_SIGN as EXALTATIONS } from './constants';

export { CLASSICAL_PLANETS, type ClassicalPlanet } from './constants';

// Dorothean sect rulers, ordered by element: fire, earth, air, water.
const TRIPLICITIES = [
  ['sun', 'jupiter'], ['venus', 'moon'], ['saturn', 'mercury'], ['venus', 'mars'],
] as const;

// Egyptian bounds, Tetrabiblos I.20. Each endpoint is exclusive.
const EGYPTIAN_TERMS: ReadonlyArray<ReadonlyArray<readonly [ClassicalPlanet, number]>> = [
  [['jupiter', 6], ['venus', 12], ['mercury', 20], ['mars', 25], ['saturn', 30]],
  [['venus', 8], ['mercury', 14], ['jupiter', 22], ['saturn', 27], ['mars', 30]],
  [['mercury', 6], ['jupiter', 12], ['venus', 17], ['mars', 24], ['saturn', 30]],
  [['mars', 7], ['venus', 13], ['mercury', 19], ['jupiter', 26], ['saturn', 30]],
  [['jupiter', 6], ['venus', 11], ['saturn', 18], ['mercury', 24], ['mars', 30]],
  [['mercury', 7], ['venus', 17], ['jupiter', 21], ['mars', 28], ['saturn', 30]],
  [['saturn', 6], ['mercury', 14], ['jupiter', 21], ['venus', 28], ['mars', 30]],
  [['mars', 7], ['venus', 11], ['mercury', 19], ['jupiter', 24], ['saturn', 30]],
  [['jupiter', 12], ['venus', 17], ['mercury', 21], ['saturn', 26], ['mars', 30]],
  [['mercury', 7], ['jupiter', 14], ['venus', 22], ['saturn', 26], ['mars', 30]],
  [['mercury', 7], ['venus', 13], ['jupiter', 20], ['mars', 25], ['saturn', 30]],
  [['venus', 12], ['jupiter', 16], ['mercury', 19], ['mars', 28], ['saturn', 30]],
];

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

export function classicalRulersAt(longitude: number, dayChart: boolean) {
  const lon = normalizeDegrees(longitude);
  const sign = zodiacSignIndex(lon), opposite = (sign + 6) % 12;
  const degree = lon - sign * 30;
  return {
    domicile: DOMICILES[sign],
    exaltation: EXALTATIONS[sign],
    triplicity: TRIPLICITIES[sign % 4][dayChart ? 0 : 1],
    term: EGYPTIAN_TERMS[sign].find(([, end]) => degree < end)![0],
    face: FACE_SEQUENCE[Math.floor(lon / 10) % FACE_SEQUENCE.length],
    detriment: DOMICILES[opposite],
    fall: EXALTATIONS[opposite],
  };
}

const honors = ['domicile', 'exaltation', 'triplicity', 'term', 'face'] as const;
const debilities = ['detriment', 'fall'] as const;
type DignityKind = keyof typeof weights;
type PlanetPlacement = { id: ClassicalPlanet; longitude: number };

export function scoreClassicalDignity(planet: ClassicalPlanet, longitude: number, dayChart: boolean) {
  const rulers = classicalRulersAt(longitude, dayChart);
  const dignities = honors.filter((kind) => rulers[kind] === planet);
  const peregrine = dignities.length === 0;
  const kinds: DignityKind[] = [...dignities, ...debilities.filter((kind) => rulers[kind] === planet)];
  if (peregrine) kinds.push('peregrine');
  const details = kinds.map((kind) => ({ kind, points: weights[kind] }));
  return { planet, longitude, score: details.reduce((sum, item) => sum + item.points, 0), peregrine, details };
}

type ReceptionDignity = 'domicile' | 'exaltation';
const receptionDignities = ['domicile', 'exaltation'] as const;
const majorAspects = new Set(['conjunction', 'sextile', 'square', 'trine', 'opposition']);

export function calculateClassicalReceptions(
  planets: readonly PlanetPlacement[], aspects: readonly { first: string; second: string; type: string }[],
) {
  const placements = planets.map((planet) => ({ ...planet, rulers: classicalRulersAt(planet.longitude, true) }));
  return placements.flatMap((first, index) => placements.slice(index + 1).flatMap((second) => {
    const receivedByFirst = receptionDignities.filter((kind) => second.rulers[kind] === first.id);
    const receivedBySecond = receptionDignities.filter((kind) => first.rulers[kind] === second.id);
    const directions: Array<{ host: ClassicalPlanet; guest: ClassicalPlanet; by: ReceptionDignity[] }> = [];
    if (receivedByFirst.length) directions.push({ host: first.id, guest: second.id, by: receivedByFirst });
    if (receivedBySecond.length) directions.push({ host: second.id, guest: first.id, by: receivedBySecond });
    if (!directions.length) return [];
    const mutual = directions.length === 2;
    const mutualTypes = mutual ? [
      ...receptionDignities.filter((kind) => receivedByFirst.includes(kind) && receivedBySecond.includes(kind)),
      ...(receivedByFirst.some((a) => receivedBySecond.some((b) => a !== b)) ? ['mixed' as const] : []),
    ] : [];
    const aspect = aspects.find((a) => majorAspects.has(a.type) &&
      ((a.first === first.id && a.second === second.id) || (a.first === second.id && a.second === first.id)));
    return [{ first: first.id, second: second.id, mutual, mutualTypes, directions, hasAspect: !!aspect, aspect: aspect?.type ?? null }];
  }));
}

type AlmutenPlaces = Record<'sun' | 'moon' | 'asc' | 'fortune' | 'syzygy', number>;
type PlanetaryRulers = { dayRuler: string; ruler: string; dayNightBasis?: typeof PLANETARY_HOUR_DAY_NIGHT_BASIS };

export function calculateAlmutenFiguris(places: AlmutenPlaces, dayChart: boolean, planetaryRulers: PlanetaryRulers | null) {
  // The five places vote with positive essential dignities. The sunrise-based
  // planetary day and hour add their respective Ibn Ezra-style weights.
  const votes = (Object.keys(places) as Array<keyof AlmutenPlaces>).map((id) => {
    const longitude = places[id], rulers = classicalRulersAt(longitude, dayChart);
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
