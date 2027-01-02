import { findPrenatalSyzygy } from '../astrology/advanced';
import {
  CLASSICAL_DIGNITY_SCORING,
  CLASSICAL_PLANETS,
  buildDispositorChain,
  calculateAlmutenFiguris,
  calculateClassicalReceptions,
  evaluateClassicalSolarAndSectState,
  scoreClassicalDignity,
  type TermsMode,
} from '../astrology/dignities';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { calculateArabicParts, evaluateFixedStarConjunctions, FIXED_STAR_RULE } from '../astrology/lots-and-stars';
import { PLANETARY_HOUR_DAY_NIGHT_BASIS, solarPlanetaryHour } from '../astrology/planetary-hour';

export interface ClassicalDignitiesInput {
  input: {
    birth: { latitude: number; longitude: number; timeZoneId?: string };
    options?: { termsMode?: TermsMode; lotOfFortuneMode?: 'sect-reversed' | 'ptolemy-constant' };
  };
  basis: { dayChart: boolean; julianDay: number; timezone: number };
  points: Array<{
    id: string; name: string; longitude: number; sign: string; signIndex: number; degreeInSign: number;
    house: number; retrograde: boolean;
  }>;
  derived: Array<{ id: string; longitude: number }>;
  angles: Array<{ id: string; name: string; longitude: number; sign: string; signIndex: number; degreeInSign: number; house: number }>;
  houses: Array<{ longitude: number }>;
  aspects: Parameters<typeof calculateClassicalReceptions>[1];
}

const classicalSkyCache = new Map<string, {
  syzygy: ReturnType<typeof findPrenatalSyzygy>;
  hour: ReturnType<typeof solarPlanetaryHour>;
}>();

function classicalPlacements(data: ClassicalDignitiesInput) {
  const points = new Map<string, ClassicalDignitiesInput['points'][number]>();
  for (const point of data.points) {
    if (!points.has(point.id)) points.set(point.id, point);
  }
  return CLASSICAL_PLANETS.map((id) => ({ id, longitude: points.get(id)!.longitude }));
}

export function buildClassicalDignities(data: ClassicalDignitiesInput) {
  const { dayChart, julianDay, timezone } = data.basis;
  const { latitude, longitude, timeZoneId } = data.input.birth;
  // The root solves depend on sky coordinates, civil zone and solver version.
  // Keep a bounded cache of those facts and copy anything returned to callers.
  const key = JSON.stringify([julianDay, latitude, longitude, timeZoneId ?? timezone, getEmbeddedEphemerisEpoch()]);
  let sky = classicalSkyCache.get(key);
  if (sky) {
    classicalSkyCache.delete(key);
    classicalSkyCache.set(key, sky);
  } else {
    sky = {
      syzygy: findPrenatalSyzygy(julianDay),
      hour: solarPlanetaryHour(embeddedEphemeris, julianDay, latitude, longitude, { timeZoneId, timezone }),
    };
    if (classicalSkyCache.size >= 128) classicalSkyCache.delete(classicalSkyCache.keys().next().value!);
    classicalSkyCache.set(key, sky);
  }
  const syzygy = { ...sky.syzygy };
  const hour = sky.hour && Object.defineProperty({ ...sky.hour }, 'dayNightBasis', {
    value: PLANETARY_HOUR_DAY_NIGHT_BASIS, enumerable: false, writable: false, configurable: true,
  });
  const classicalPlanets = classicalPlacements(data);
  const termsMode = data.input.options?.termsMode ?? 'egyptian';
  const lotOfFortuneMode = data.input.options?.lotOfFortuneMode ?? 'sect-reversed';
  const scoring = termsMode === 'ptolemaic'
    ? { ...CLASSICAL_DIGNITY_SCORING, terms: 'ptolemaic' as const }
    : CLASSICAL_DIGNITY_SCORING;
  const receptions = calculateClassicalReceptions(classicalPlanets, data.aspects, { dayChart, termsMode });
  const majorPairSet = new Set(receptions.filter((r) => r.mutual).map((r) => `${r.first}:${r.second}`));
  const minorReceptions = calculateClassicalReceptions(classicalPlanets, data.aspects, {
    dayChart, termsMode, includeMinor: true,
  }).filter((r) => {
    const hasMinor = r.directions.some((d) => d.by.some((b) => b === 'triplicity' || b === 'term' || b === 'face'));
    return hasMinor && (r.mutual || r.hasAspect) && !majorPairSet.has(`${r.first}:${r.second}`);
  });
  const dispositorChain = buildDispositorChain(data.points);
  const byPointId = new Map(data.points.map((p) => [p.id, p]));
  const ascLon = data.angles.find(({ id }) => id === 'asc')!.longitude;
  const mcLon = data.angles.find(({ id }) => id === 'mc')!.longitude;
  const arabicParts = calculateArabicParts({
    asc: ascLon,
    mc: mcLon,
    sun: byPointId.get('sun')!.longitude,
    moon: byPointId.get('moon')!.longitude,
    venus: byPointId.get('venus')!.longitude,
    saturn: byPointId.get('saturn')!.longitude,
    dayChart,
    lotOfFortuneMode,
    cusps: data.houses.map((h) => h.longitude),
  });
  const fixedStars = evaluateFixedStarConjunctions(julianDay, [
    ...data.points,
    ...data.angles.filter(({ id }) => id === 'asc' || id === 'mc'),
  ]);
  const result = {
    sect: dayChart ? 'day' as const : 'night' as const,
    scoring,
    planets: classicalPlanets.map(({ id, longitude: lon }) => ({
      ...scoreClassicalDignity(id, lon, dayChart, termsMode),
      ...evaluateClassicalSolarAndSectState(id, lon, classicalPlanets[0].longitude, dayChart, classicalPlanets[3].longitude),
    })),
    receptions,
    minorReceptions,
    dispositorChain,
    arabicParts,
    fixedStarRule: FIXED_STAR_RULE,
    fixedStars,
    syzygy,
    almutenFiguris: calculateAlmutenFiguris({
      sun: classicalPlanets[0].longitude, moon: classicalPlanets[1].longitude,
      asc: ascLon,
      fortune: data.derived.find(({ id }) => id === 'fortune')!.longitude, syzygy: syzygy.longitude,
    }, dayChart, hour, termsMode),
  };
  return Object.defineProperties(result, {
    scoring: { enumerable: false, writable: false },
    minorReceptions: { enumerable: false, writable: false },
    dispositorChain: { enumerable: false, writable: false },
    arabicParts: { enumerable: false, writable: false },
  });
}

export type AstrolabeClassicalDignities = ReturnType<typeof buildClassicalDignities>;
