import { findMatchingAspectRule } from './aspects';
import { synastryAspectRules } from './natal-aspects';
import copy from './data/advanced-interpretation.json';
import { hasDegenerateAxes, polarAxisDegeneracy, snapWholeSignCusps, westernChartAt } from './geometry';
import { type Engine, DEG, type HouseSystem, type Zodiac } from 'caelus';
import { jdToUtcIso as jdToIsoUtc } from '../astronomy/ephemeris';
import { WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, WESTERN_PLANETS } from './constants';
import { embeddedEphemeris } from './ephemeris';
import { canonicalMeridian as canonicalLongitude, normalizeDegrees, zodiacSignIndex as getSignIndex } from '../astronomy/circle-math';

export const DERIVED_ASPECT_LIMIT = 15;

export interface GeoMidpointResult {
  latitude: number;
  longitude: number;
  isAntipodalDegenerate: boolean;
  isPolarDegenerate?: boolean;
  warning: string | null;
}

type GeoVector = readonly [number, number, number];

function unitGeoVector(latitude: number, longitude: number): GeoVector {
  if (hasDegenerateAxes(latitude)) return [0, 0, Math.sign(latitude)];
  const phi = latitude * DEG;
  const lambda = canonicalLongitude(longitude) * DEG;
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
}

function geoMidpoint(a: GeoVector, b: GeoVector, fallbackLongitude: number) {
  const x = a[0] + b[0], y = a[1] + b[1], z = a[2] + b[2];
  const horizontal = Math.hypot(x, y), length = Math.hypot(horizontal, z);
  if (length < 1e-12) {
    const longitude = canonicalLongitude(fallbackLongitude);
    return {
      geo: { latitude: 0, longitude, isAntipodalDegenerate: true, warning: copy.antipodalWarning },
      vector: unitGeoVector(0, longitude),
    };
  }
  if (horizontal / length < 1e-12) {
    return {
      geo: { latitude: Math.sign(z) * 90, longitude: 0, isAntipodalDegenerate: false, isPolarDegenerate: true, warning: polarAxisDegeneracy },
      vector: [0, 0, Math.sign(z)] as const,
    };
  }
  const latitude = Math.atan2(z, horizontal) / DEG;
  return {
    geo: {
      latitude,
      longitude: canonicalLongitude(Math.atan2(y, x) / DEG),
      isAntipodalDegenerate: false,
      warning: null,
    },
    vector: [x / length, y / length, z / length] as const,
  };
}

export function sphericalGeoMidpoint(latA: number, lonEastA: number, latB: number, lonEastB: number): GeoMidpointResult {
  return geoMidpoint(unitGeoVector(latA, lonEastA), unitGeoVector(latB, lonEastB), (canonicalLongitude(lonEastA) + canonicalLongitude(lonEastB)) / 2).geo;
}

export function buildDerivedChartSummary(
  title: string,
  jdUt: number,
  geo: GeoMidpointResult,
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  aspectLimit = DERIVED_ASPECT_LIMIT,
) {
  const degenerate = geo.isPolarDegenerate || hasDegenerateAxes(geo.latitude);
  const chart = degenerate ? null : westernChartAt(engine, jdUt, geo.latitude, geo.longitude, { houseSystem, zodiac });
  const position = (longitude: number) => {
    const lon = normalizeDegrees(longitude), signIndex = getSignIndex(lon);
    return { longitude: lon, signIndex, sign: WESTERN_SIGNS_ZH[signIndex], degreeInSign: lon % 30 };
  };
  const axis = (longitude: number) => {
    const { signIndex: _signIndex, ...formatted } = position(longitude);
    return formatted;
  };
  const bodies = WESTERN_PLANETS.flatMap((key) => {
    const placed = chart?.bodies[key];
    const body = chart ? placed : engine.position(key, jdUt, { zodiac });
    return body ? [{
      id: key, name: PLANET_NAMES_ZH[key] ?? key, longitude: body.lon,
      house: placed?.house, retrograde: body.retrograde,
    }] : [];
  });

  const tightAspects: Array<{
    point1: string;
    point2: string;
    point1Name: string;
    point2Name: string;
    label: string;
    type?: string;
    deviation: number;
  }> = [];

  const generationalOuter = new Set(['uranus', 'neptune', 'pluto']);
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      if (generationalOuter.has(a.id) && generationalOuter.has(b.id)) continue;
      const hit = findMatchingAspectRule(a.longitude, b.longitude, synastryAspectRules, (rule) => rule.orb);
      if (!hit) continue;
      tightAspects.push({
        point1: a.id,
        point2: b.id,
        point1Name: a.name,
        point2Name: b.name,
        label: hit.label,
        type: hit.type,
        deviation: hit.deviation,
      });
    }
  }
  tightAspects.sort((x, y) => x.deviation - y.deviation);

  const ascendant = chart ? axis(chart.angles.asc) : null;
  const mc = chart ? axis(chart.angles.mc) : null;
  const cusps = chart?.cusps.slice(0, 12) ?? [];
  const houses = (chart?.houseSystem === 'whole_sign' ? snapWholeSignCusps(cusps) : cusps)
    .map((cusp, index) => ({ house: index + 1, ...axis(cusp) }));
  const angles = chart && ascendant && mc ? [
    { id: 'ascendant', name: '上升', ...ascendant },
    { id: 'midheaven', name: '天顶', ...mc },
    { id: 'descendant', name: '下降', ...axis(chart.angles.asc + 180) },
    { id: 'imum_coeli', name: '天底', ...axis(chart.angles.ic) },
  ] : [];

  return {
    title,
    utcDateTime: jdToIsoUtc(jdUt),
    julianDay: jdUt,
    coordinates: geo,
    houseSystemRequested: chart?.houseSystemRequested ?? houseSystem,
    houseSystem: chart?.houseSystem ?? null,
    ...(chart?.fallbackReason ? { houseSystemFallbackReason: chart.fallbackReason } : {}),
    ...(chart?.rawMeridian ? { rawMeridian: chart.rawMeridian } : {}),
    ...(degenerate ? { axisStatus: 'degenerate' as const, axisDegeneracyReason: polarAxisDegeneracy } : {}),
    ascendant,
    mc,
    angles,
    houses,
    points: bodies.map(({ id, name, longitude, house, retrograde }) => ({ id, name, ...position(longitude), house, retrograde })),
    tightAspects: tightAspects.slice(0, aspectLimit),
  };
}

export function calculateDavisonChart(
  person1: { julianDay: number; latitude: number; longitude: number },
  person2: { julianDay: number; latitude: number; longitude: number },
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  aspectLimit = DERIVED_ASPECT_LIMIT,
) {
  const jdDavison = (person1.julianDay + person2.julianDay) / 2;
  const geoDavison = sphericalGeoMidpoint(
    person1.latitude,
    person1.longitude,
    person2.latitude,
    person2.longitude,
  );
  return buildDerivedChartSummary(copy.davisonTitle, jdDavison, geoDavison, houseSystem, zodiac, engine, aspectLimit);
}

export function calculateMarksCharts(
  person1: { label: string; julianDay: number; latitude: number; longitude: number },
  person2: { label: string; julianDay: number; latitude: number; longitude: number },
  houseSystem: HouseSystem = 'placidus',
  zodiac: Zodiac = 'tropical',
  engine: Engine = embeddedEphemeris,
  aspectLimit = DERIVED_ASPECT_LIMIT,
) {
  const jdDavison = (person1.julianDay + person2.julianDay) / 2;
  const a = unitGeoVector(person1.latitude, person1.longitude);
  const b = unitGeoVector(person2.latitude, person2.longitude);
  const davison = geoMidpoint(a, b, (canonicalLongitude(person1.longitude) + canonicalLongitude(person2.longitude)) / 2);
  const midway = davison.vector;

  const marksGeo = (person: typeof person1, vector: GeoVector): GeoMidpointResult => {
    const { geo } = geoMidpoint(vector, midway, (canonicalLongitude(person.longitude) + davison.geo.longitude) / 2);
    if (!davison.geo.isAntipodalDegenerate) return geo;
    return { ...geo, isAntipodalDegenerate: true, warning: [copy.marksAntipodalWarning, geo.warning].filter(Boolean).join(' ') };
  };
  const marks = (person: typeof person1, other: typeof person2, vector: GeoVector) =>
    buildDerivedChartSummary(`${person.label}对${other.label} 马克思盘（内心投射盘）`,
      (person.julianDay + jdDavison) / 2, marksGeo(person, vector), houseSystem, zodiac, engine, aspectLimit);
  return { person1ToPerson2: marks(person1, person2, a), person2ToPerson1: marks(person2, person1, b) };
}
