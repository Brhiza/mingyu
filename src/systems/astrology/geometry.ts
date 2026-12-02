import { DEG, angles, housesWholeSign, type Engine } from 'caelus';

import { locateInCyclicIntervals, normalizeDegrees as norm, normalizeLongitude as legacyNorm } from '../astronomy/circle-math';

export const polarAxisDegeneracy = '地理极点处四轴与宫位退化。';

export function hasDegenerateAxes(latitude: number): boolean {
  return Math.abs(latitude) === 90;
}

function cuspDirection(cusps: readonly number[]) {
  if (cusps.length !== 12 || !cusps.every(Number.isFinite)) return 0;
  let forwardSpan = 0;
  for (let i = 0; i < cusps.length; i++) {
    const arc = norm(cusps[(i + 1) % cusps.length] - cusps[i]);
    if (Math.min(arc, 360 - arc) < 1e-9) return 0;
    forwardSpan += arc;
  }
  if (Math.abs(forwardSpan - 360) < 1e-8) return 1;
  return Math.abs(cusps.length * 360 - forwardSpan - 360) < 1e-8 ? -1 : 0;
}

function legacyCuspDirection(cusps: readonly number[]) {
  let span = 0;
  for (let i = 0; i < cusps.length; i++) {
    const arc = legacyNorm(cusps[(i + 1) % cusps.length] - cusps[i] + 180) - 180;
    if (Math.abs(arc) < 1e-9 || (span !== 0 && Math.sign(arc) !== Math.sign(span))) return 0;
    span += arc;
  }
  return Math.abs(Math.abs(span) - 360) < 1e-8 ? Math.sign(span) : 0;
}

/** House cusps are left-closed; snap numerical noise at an exact cusp. */
export function houseAt(longitude: number, cusps: readonly number[], legacyGeometry = false) {
  if (cusps.length !== 12 || !Number.isFinite(longitude) || !cusps.every(Number.isFinite)) throw new Error('宫位计算需要有效的十二宫头与黄经。');
  if (legacyGeometry) {
    const boundary = cusps.findIndex((cusp) => Math.abs(legacyNorm(longitude - cusp + 180) - 180) < 1e-9);
    if (boundary >= 0) return boundary + 1;
    const direction = legacyCuspDirection(cusps) || 1;
    const index = cusps.findIndex((cusp, i) => legacyNorm(direction * (longitude - cusp)) < legacyNorm(direction * (cusps[(i + 1) % 12] - cusp)));
    if (index < 0) throw new Error('无法确定星体所在宫位。');
    return index + 1;
  }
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

export function resolveHouseCusps<T extends string>(cusps: number[], asc: number, houseSystem: T, unsnappedWholeSign = false) {
  if (cuspDirection(cusps)) return { cusps, houseSystem, fallbackReason: undefined };
  const raw = unsnappedWholeSign ? housesWholeSign(asc * DEG).map((value) => norm(value / DEG)) : wholeSignCusps(asc);
  return {
    cusps: raw,
    houseSystem: 'whole_sign' as const,
    fallbackReason: '指定宫制在该时刻与纬度产生混序宫头或宫头退化，已改用整宫制。',
  };
}

/** Integer sign boundaries avoid the round trip through radians. */
export function wholeSignCusps(asc: number) {
  const first = Math.floor(norm(asc) / 30);
  return Array.from({ length: 12 }, (_, index) => (first + index) % 12 * 30);
}

/** The cusp builders choose which meridian intersection serves as the MC. */
export function meridianAxes(rawMc: number, cusps: readonly number[], houseSystem: string) {
  const rawIc = norm(rawMc + 180);
  if (houseSystem === 'regiomontanus' || houseSystem === 'campanus') {
    return { mc: cusps[9], ic: cusps[3], rawMeridian: { mc: rawMc, ic: rawIc } };
  }
  return { mc: rawMc, ic: rawIc, rawMeridian: undefined };
}

/** Near the polar circle, bracket the Placidus semi-arc equation in right ascension. */
function placidusCusps(asc: number, mc: number, armc: number, latitude: number, eps: number, normalize = norm) {
  const cusp = (offset: number, fraction: number) => {
    const base = armc + offset * DEG;
    let lo = base - fraction * Math.PI / 2, hi = base + fraction * Math.PI / 2;
    for (let i = 0; i < 50; i++) {
      const ra = (lo + hi) / 2;
      const ascensionalDifference = Math.asin(Math.tan(latitude) * Math.tan(eps) * Math.sin(ra));
      if (ra - base - fraction * ascensionalDifference < 0) lo = ra;
      else hi = ra;
    }
    const ra = (lo + hi) / 2;
    return normalize(Math.atan2(Math.sin(ra), Math.cos(ra) * Math.cos(eps)) / DEG);
  };
  const h2 = cusp(120, 2 / 3), h3 = cusp(150, 1 / 3), h11 = cusp(30, 1 / 3), h12 = cusp(60, 2 / 3);
  return [asc, h2, h3, normalize(mc + 180), normalize(h11 + 180), normalize(h12 + 180),
    normalize(asc + 180), normalize(h2 + 180), normalize(h3 + 180), mc, h11, h12];
}

export function westernChartAt(engine: Engine, jd: number, latitude: number, longitude: number, options: NonNullable<Parameters<Engine['chartAt']>[3]>, unsnappedWholeSign = false, legacyGeometry = false) {
  const chart = engine.chartAt(jd, latitude, longitude, options);
  let revised = false;
  if (chart.houseSystemRequested === 'placidus' && chart.houseSystem === 'whole_sign') {
    const [, , armc, eps] = angles(engine.data, jd, latitude, longitude);
    if (Math.abs(latitude) < 90 - eps / DEG) {
      chart.cusps = placidusCusps(chart.angles.asc, chart.angles.mc, armc, latitude * DEG, eps, legacyGeometry ? legacyNorm : norm);
      chart.houseSystem = 'placidus';
      revised = true;
    }
  }
  if (legacyGeometry) {
    // 旧盘只对混序的波利希-佩奇宫头降级，并保留星历原始四轴。
    let fallbackReason: string | undefined;
    if (chart.houseSystem === 'polich_page' && !legacyCuspDirection(chart.cusps)) {
      chart.cusps = housesWholeSign(chart.angles.asc * DEG).map((value) => value / DEG);
      chart.houseSystem = 'whole_sign';
      fallbackReason = '波利希-佩奇宫制在该时刻与纬度产生混序宫头，已改用整宫制。';
    }
    if (revised || fallbackReason || legacyCuspDirection(chart.cusps) === -1) {
      for (const point of Object.values(chart.bodies)) if (point) point.house = houseAt(point.lon, chart.cusps, true);
    }
    return { ...chart, angles: { ...chart.angles, ic: legacyNorm(chart.angles.mc + 180) }, rawMeridian: undefined, fallbackReason };
  }
  const resolved = resolveHouseCusps(chart.cusps, chart.angles.asc, chart.houseSystem, unsnappedWholeSign);
  const fallbackReason = chart.houseSystem === 'polich_page' && resolved.fallbackReason
    ? '波利希-佩奇宫制在该时刻与纬度产生混序宫头，已改用整宫制。'
    : resolved.fallbackReason;
  chart.cusps = !unsnappedWholeSign && resolved.houseSystem === 'whole_sign' ? wholeSignCusps(chart.angles.asc) : resolved.cusps;
  chart.houseSystem = resolved.houseSystem;
  if (revised || fallbackReason || cuspDirection(chart.cusps) === -1) {
    for (const point of Object.values(chart.bodies)) if (point) point.house = houseAt(point.lon, chart.cusps);
  }
  const meridian = meridianAxes(chart.angles.mc, chart.cusps, chart.houseSystem);
  return { ...chart, angles: { ...chart.angles, mc: meridian.mc, ic: meridian.ic }, rawMeridian: meridian.rawMeridian, fallbackReason };
}
