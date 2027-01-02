import { DEG, angles, findAspects, type ChartOptions, type Engine } from 'caelus';
import { inputError } from '../../core/domain-error-base';

import { canonicalMeridian, houseCuspDirection as cuspDirection, locateInCyclicIntervals, normalizeDegrees as norm, normalizeLongitude } from '../astronomy/circle-math';
import { formatAstroHouseSystem } from '../prompt-format';
import { refineStationMotion } from './ephemeris';

export const polarAxisDegeneracy = '地理极点处四轴与宫位退化。';

export function hasDegenerateAxes(latitude: number): boolean {
  return Math.abs(latitude) === 90;
}

export function chartAxesAt(engine: Engine, jd: number, latitude: number, longitude: number) {
  if (!Number.isFinite(jd) || !Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude)) {
    throw inputError('星盘计算需要有效儒略日与经纬度（|纬度| ≤ 90°）。', 'birth.latitude');
  }
  if (hasDegenerateAxes(latitude)) return { axes: null, degeneracyReason: polarAxisDegeneracy };
  const axes = angles(engine.data, jd, latitude, canonicalMeridian(longitude));
  const [, , armc, eps] = axes;
  const phi = latitude * DEG;
  // These components give the cross product of the horizon and ecliptic normals.
  const x = Math.cos(phi) * Math.cos(armc);
  const y = Math.cos(phi) * Math.sin(armc) * Math.cos(eps) + Math.sin(phi) * Math.sin(eps);
  if (Math.hypot(x, y) < 1e-12) return { axes: null, degeneracyReason: '黄道与地平重合，无法确定上升点与宫位。' };
  return { axes, degeneracyReason: undefined };
}

/** House cusps are left-closed; snap numerical noise at an exact cusp. */
export function houseAt(longitude: number, cusps: readonly number[]) {
  if (cusps.length !== 12 || !Number.isFinite(longitude) || !cusps.every(Number.isFinite)) throw new Error('宫位计算需要有效的十二宫头与黄经。');
  const direction = cuspDirection(cusps);
  if (!direction) throw new Error('十二宫头混序或退化。');
  const index = locateInCyclicIntervals(longitude, cusps, direction, 1e-9);
  if (index < 0) throw new Error('无法确定星体所在宫位。');
  return index + 1;
}

/** Destination house when crossing a cusp in the given zodiacal direction. */
export function houseAfterCusp(cusps: readonly number[], cuspIndex: number, movement: 1 | -1) {
  const direction = cuspDirection(cusps);
  if (!direction) throw new Error('十二宫头混序或退化。');
  return (cuspIndex + (direction === movement ? 0 : 11)) % 12 + 1;
}

export function snapWholeSignCusps(cusps: readonly number[]): number[] {
  return cusps.map((cusp) => (((Math.round(norm(cusp) / 30) % 12) + 12) % 12) * 30);
}

export function resolveHouseCusps<T extends string>(cusps: number[], asc: number, houseSystem: T) {
  if (cuspDirection(cusps)) return { cusps, houseSystem, fallbackReason: undefined };
  const raw = wholeSignCusps(asc);
  return {
    cusps: raw,
    houseSystem: 'whole_sign' as const,
    fallbackReason: '指定宫制在该时刻与纬度产生混序宫头或宫头退化，已改用整宫制。',
  };
}

/** Integer sign boundaries avoid the round trip through radians. */
export function wholeSignCusps(asc: number) {
  const first = Math.floor(normalizeLongitude(asc) / 30);
  return Array.from({ length: 12 }, (_, index) => (first + index) % 12 * 30);
}

/** The cusp builders choose which meridian intersection serves as the MC. */
export function meridianAxes(rawMc: number, cusps: readonly number[], houseSystem: string) {
  const rawIc = norm(rawMc + 180);
  if (houseSystem === 'regiomontanus' || houseSystem === 'campanus' || houseSystem === 'polich_page') {
    return { mc: cusps[9], ic: cusps[3], rawMeridian: { mc: rawMc, ic: rawIc } };
  }
  return { mc: rawMc, ic: rawIc, rawMeridian: undefined };
}

/** Near the polar circle, bracket the Placidus semi-arc equation in right ascension. */
function placidusCusps(asc: number, mc: number, armc: number, latitude: number, eps: number, normalize = norm, zodiacOffset = 0) {
  const cusp = (offset: number, fraction: number) => {
    const base = armc + offset * DEG;
    let lo = base - fraction * Math.PI / 2, hi = base + fraction * Math.PI / 2;
    for (let i = 0; i < 50; i++) {
      const ra = (lo + hi) / 2;
      const sineArg = Math.max(-1, Math.min(1, Math.tan(latitude) * Math.tan(eps) * Math.sin(ra)));
      const ascensionalDifference = Math.asin(sineArg);
      if (ra - base - fraction * ascensionalDifference < 0) lo = ra;
      else hi = ra;
    }
    const ra = (lo + hi) / 2;
    return normalize(Math.atan2(Math.sin(ra), Math.cos(ra) * Math.cos(eps)) / DEG + zodiacOffset);
  };
  const h2 = cusp(120, 2 / 3), h3 = cusp(150, 1 / 3), h11 = cusp(30, 1 / 3), h12 = cusp(60, 2 / 3);
  return [asc, h2, h3, normalize(mc + 180), normalize(h11 + 180), normalize(h12 + 180),
    normalize(asc + 180), normalize(h2 + 180), normalize(h3 + 180), mc, h11, h12];
}

export function westernChartAt(engine: Engine, jd: number, latitude: number, longitude: number, options: ChartOptions) {
  const { axes, degeneracyReason } = chartAxesAt(engine, jd, latitude, longitude);
  if (!axes) throw inputError(degeneracyReason ?? polarAxisDegeneracy, 'birth.latitude');
  longitude = canonicalMeridian(longitude);
  const chart = engine.chartAt(jd, latitude, longitude, options);
  if (!Number.isFinite(chart.angles.asc) || !Number.isFinite(chart.angles.mc)) {
    throw inputError('星盘四轴计算结果无效，请核对出生时刻与纬度。', 'birth.latitude');
  }
  // Refine near-station velocities consistently for full engines; skip minimal stubs without longitude().
  if (typeof engine.longitude === 'function') {
    const calc = options.topocentric ? { ...options, observer: options.observer ?? { lat: latitude, lonEast: longitude, altM: 0 } } : options;
    let refined = false;
    for (const [body, point] of Object.entries(chart.bodies)) {
      if (!point) continue;
      const precise = refineStationMotion(point, engine, body, jd, calc);
      if (precise !== point) {
        point.speed = precise.speed;
        point.retrograde = precise.retrograde;
        refined = true;
      }
    }
    if (refined && chart.aspects.length) {
      const definedBodies = Object.fromEntries(
        Object.entries(chart.bodies).filter((entry): entry is [string, NonNullable<typeof entry[1]>] => entry[1] !== undefined),
      );
      chart.aspects = findAspects(definedBodies, options.orbs, options);
    }
  }
  if (chart.houseSystemRequested === 'placidus' && chart.houseSystem === 'whole_sign') {
    const [, tropicalMcRad, armc, eps] = axes;
    if (Math.abs(Math.tan(latitude * DEG) * Math.tan(eps)) < 1 - 1e-12) {
      const zodiacOffset = chart.angles.mc - norm(tropicalMcRad / DEG);
      chart.cusps = placidusCusps(chart.angles.asc, chart.angles.mc, armc, latitude * DEG, eps, norm, zodiacOffset);
      chart.houseSystem = 'placidus';
    }
  }
  const resolved = resolveHouseCusps(chart.cusps, chart.angles.asc, chart.houseSystem);
  const fallbackReason = chart.houseSystem === 'polich_page' && resolved.fallbackReason
    ? '波利希-佩奇宫制在该时刻与纬度产生混序宫头，已改用整宫制。'
    : resolved.fallbackReason
      ?? (resolved.houseSystem !== chart.houseSystemRequested
        ? `所选${formatAstroHouseSystem(chart.houseSystemRequested)}宫位制在该纬度不可用，已改用${formatAstroHouseSystem(resolved.houseSystem)}。`
        : undefined);
  chart.cusps = resolved.houseSystem === 'whole_sign' ? wholeSignCusps(chart.angles.asc) : resolved.cusps;
  chart.houseSystem = resolved.houseSystem;
  for (const point of Object.values(chart.bodies)) if (point) point.house = houseAt(point.lon, chart.cusps);
  const meridian = meridianAxes(chart.angles.mc, chart.cusps, chart.houseSystem);
  return { ...chart, angles: { ...chart.angles, mc: meridian.mc, ic: meridian.ic }, rawMeridian: meridian.rawMeridian, fallbackReason };
}
