import advancedData from './advanced-tables.json';
import { type Engine, DEG, gast, planetLines } from 'caelus';
import { WESTERN_PLANET_NAMES_ZH as PLANET_NAMES_ZH, WESTERN_PLANETS } from './constants';
import { embeddedEphemeris } from './ephemeris';
import { shortestArcDegrees as lonDeltaDeg, signedDegreesDifference } from '../astronomy/circle-math';

export const DEFAULT_ACG_CITIES = advancedData.DEFAULT_ACG_CITIES;

export function calculateAstrocartographySummary(
  natalJd: number,
  options?: {
    bodies?: string[];
    latBand?: [number, number];
    maxOrbDeg?: number;
  },
  engine: Engine = embeddedEphemeris,
) {
  const bodies = options?.bodies ?? WESTERN_PLANETS;
  const latBand: [number, number] = options?.latBand ?? [20, 55];
  const maxOrbDeg = options?.maxOrbDeg ?? 2.5;

  const siderealTime = gast(engine.data, natalJd) / DEG;
  const equatorial = new Map(bodies.map((body) => [body, engine.position(body, natalJd)]));
  const [minLat, maxLat] = latBand;
  const midLat = (minLat + maxLat) / 2;
  const latitudes = [...new Set([minLat, midLat, maxLat])].filter((lat) => lat >= minLat && lat <= maxLat && Math.abs(lat) < 90);
  const rawAcg = Object.fromEntries([...equatorial].map(([body, { ra, dec }]) => {
    const samples = latitudes.map((lat) => planetLines(ra, dec, siderealTime, lat, lat));
    const { mc, ic } = samples[0] ?? planetLines(ra, dec, siderealTime, 0, 0);
    return [body, { mc, ic, asc: samples.flatMap((line) => line.asc), dsc: samples.flatMap((line) => line.dsc) }];
  }));

  const toRange = (points: Array<[number, number]>) => {
    if (!points.length) return null;
    const lons = [points[0][0]];
    for (let i = 1; i < points.length; i++) {
      lons.push(lons[i - 1] + signedDegreesDifference(points[i][0], points[i - 1][0]));
    }
    const midIndex = points.findIndex(([, lat]) => lat === midLat);
    // Endpoints share a continuous branch and may extend beyond ±180°.
    return {
      minLon: Number(Math.min(...lons).toFixed(2)),
      maxLon: Number(Math.max(...lons).toFixed(2)),
      sampleMidLon: Number(lons[midIndex < 0 ? Math.floor(lons.length / 2) : midIndex].toFixed(2)),
      crossesAntimeridian: lons.some((lon) => lon < -180 || lon > 180),
    };
  };
  const bodyLines = bodies.flatMap((body) => {
    const line = rawAcg[body];
    return line ? [{
      body, bodyZh: PLANET_NAMES_ZH[body] ?? body,
      mcLonEast: Number(line.mc.toFixed(2)), icLonEast: Number(line.ic.toFixed(2)),
      ascBandLonRange: toRange(line.asc), dscBandLonRange: toRange(line.dsc),
    }] : [];
  });

  const cityHits: Array<{
    city: string;
    lat: number;
    lonEast: number;
    hits: Array<{ body: string; bodyZh: string; angle: 'MC' | 'IC' | 'ASC' | 'DSC'; lonDeltaDeg: number }>;
  }> = [];

  for (const city of DEFAULT_ACG_CITIES) {
    const hits: Array<{ body: string; bodyZh: string; angle: 'MC' | 'IC' | 'ASC' | 'DSC'; lonDeltaDeg: number }> = [];
    for (const body of bodies) {
      const line = rawAcg[body];
      if (!line) continue;
      const bodyZh = PLANET_NAMES_ZH[body] ?? body;

      const { ra, dec } = equatorial.get(body)!;
      const atLatitude = planetLines(ra, dec, siderealTime, city.lat, city.lat);
      const candidates = [['MC', line.mc], ['IC', line.ic], ['ASC', atLatitude.asc[0]?.[0]], ['DSC', atLatitude.dsc[0]?.[0]]] as const;
      for (const [angle, longitude] of candidates) {
        if (longitude === undefined) continue;
        const delta = lonDeltaDeg(city.lonEast, longitude);
        if (delta <= maxOrbDeg) hits.push({ body, bodyZh, angle, lonDeltaDeg: Number(delta.toFixed(2)) });
      }
    }
    if (hits.length > 0) {
      hits.sort((a, b) => a.lonDeltaDeg - b.lonDeltaDeg);
      cityHits.push({ city: city.nameZh, lat: city.lat, lonEast: city.lonEast, hits });
    }
  }

  const hitDesc = cityHits
    .map((c) => `${c.city}(${c.hits.map((h) => `${h.bodyZh}-${h.angle} 距${h.lonDeltaDeg}°`).join('、')})`)
    .join('；');

  const latBandText = latBand[0] >= 0 && latBand[1] >= 0
    ? `${latBand[0]}°–${latBand[1]}°N`
    : latBand[0] <= 0 && latBand[1] <= 0
      ? `${Math.abs(latBand[0])}°–${Math.abs(latBand[1])}°S`
      : `${Math.abs(latBand[0])}°${latBand[0] < 0 ? 'S' : 'N'}–${Math.abs(latBand[1])}°${latBand[1] < 0 ? 'S' : 'N'}`;

  return {
    latBand,
    bodyLines,
    cityHits,
    summaryText: hitDesc
      ? `城市能量线命中（容许度≤${maxOrbDeg}°）：${hitDesc}`
      : `预设主要城市均未在 ≤${maxOrbDeg}° 内紧贴四轴能量线，可依据各星 MC/IC 经度与 ${latBandText} 经度带筛选。`,
  };
}
