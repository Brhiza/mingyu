import { mod, type HouseSystem } from 'caelus';
import { julianDayToRoundedTimestamp as solarReturnTimestamp, jdToUtcIso as iso } from '../shared/julian-day';
import { monotoneJulianRoot } from '../astronomy/root-finder';
import { signedDegreesDifference } from '../astronomy/circle-math';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch, refineStationMotion } from '../astrology/ephemeris';
import { WESTERN_PLANETS as main, WESTERN_PLANET_NAMES_ZH as labels } from '../astrology/constants';
import { chartAxesAt, westernChartAt } from '../astrology/geometry';
import type { MajorAspectType } from '../astrology/natal-aspects';
import type { AspectPhase } from '../astrology/aspects';

const engine = embeddedEphemeris;
const solarReturnByBirthday = new Map<string, number>();
const solarReturnWindowCache = new Map<string, number[]>();

export type FlowPosition = { id: string; name: string; longitude: number; speed?: number; retrograde?: boolean };

export type ReturnAspect = {
  moving: string; movingName: string; natal: string; natalName: string;
  type: MajorAspectType;
  label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; strength: number;
  phase: AspectPhase | null;
};
type ReturnAspectsFn = (
  moving: FlowPosition[],
  natal: FlowPosition[],
  orbFor: (point: FlowPosition, base: number, angle: number) => number,
  minimumStrength: number,
  phases: boolean,
) => ReturnAspect[];

type CachedSolarReturnChart = {
  utcDateTime: string;
  julianDay: number;
  houseSystem: HouseSystem | null;
  houseSystemRequested: HouseSystem;
  points: Array<{ id: string; name: string; longitude: number; house: number | undefined; speed: number; retrograde: boolean }>;
  angles: Array<{ id: string; name: string; longitude: number }>;
  houses: number[];
  internalAspects: ReturnAspect[];
  rawMeridian?: { mc: number; ic: number };
  warnings: Array<ReturnType<typeof westernChartAt>['warnings'][number]>;
  axisStatus?: 'degenerate';
  axisDegeneracyReason?: string;
  houseFallbackReason?: string;
};

const solarReturnChartCache = new Map<string, CachedSolarReturnChart>();
const aspectsByReturnChart = new WeakMap<CachedSolarReturnChart, {
  key: string;
  calculate: ReturnAspectsFn;
  aspects: ReturnAspect[];
}>();

export { solarReturnTimestamp };

export function returnAngles(chart: ReturnType<typeof westernChartAt> | null) {
  if (!chart) return [];
  return [
    { id: 'asc', name: '上升', longitude: chart.angles.asc },
    { id: 'desc', name: '下降', longitude: mod(chart.angles.asc + 180, 360) },
    { id: 'mc', name: '天顶', longitude: chart.angles.mc },
    { id: 'ic', name: '天底', longitude: chart.angles.ic },
  ];
}

export function solarReturnsNearReference(natalJd: number, referenceJd: number) {
  const start = Math.max(natalJd, referenceJd - 370), end = referenceJd + 370;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];
  const epoch = getEmbeddedEphemerisEpoch();
  const step = 90;
  const windowStart = Math.floor(start / step) * step;
  const windowEnd = Math.floor(end / step);
  const windowKey = `${epoch}:${natalJd}:${windowStart}:${windowEnd}`;
  const cachedWindow = solarReturnWindowCache.get(windowKey);
  if (cachedWindow) {
    solarReturnWindowCache.delete(windowKey);
    solarReturnWindowCache.set(windowKey, cachedWindow);
    return cachedWindow.filter((hit) => hit >= start && hit <= end);
  }
  const target = engine.longitude('sun', natalJd);
  const residual = (jd: number) => {
    const angle = signedDegreesDifference(engine.longitude('sun', jd), target);
    if (!Number.isFinite(angle)) throw new Error('太阳返照所需的星历坐标无效。');
    return angle;
  };
  // 太阳视黄经顺行，90 天内行弧小于半周。负转正为返照，正转负为对冲处的折线。
  // 固定括区使相邻参考年复用同一根。交界根归右段，裁窗时包含两端与出生瞬间。
  const windowHits: number[] = [];
  let left = windowStart;
  let a = residual(left);
  for (; left <= end; left += step) {
    const right = left + step;
    const b = residual(right);
    if (a === 0 || (a < 0 && b > 0)) {
      const key = `${epoch}:${natalJd}:${left}`;
      let hit = solarReturnByBirthday.get(key);
      if (hit !== undefined) {
        solarReturnByBirthday.delete(key);
        solarReturnByBirthday.set(key, hit);
      } else {
        const root = left <= natalJd && natalJd < right ? natalJd :
          monotoneJulianRoot(residual, left, right, a, b);
        if (root === null) throw new Error('未能在太阳返照括区内求得交点。');
        hit = root;
        if (solarReturnByBirthday.size >= 256) solarReturnByBirthday.delete(solarReturnByBirthday.keys().next().value!);
        solarReturnByBirthday.set(key, hit);
      }
      windowHits.push(hit);
    }
    a = b;
  }
  if (solarReturnWindowCache.size >= 64) solarReturnWindowCache.delete(solarReturnWindowCache.keys().next().value!);
  solarReturnWindowCache.set(windowKey, windowHits);
  return windowHits.filter((hit) => hit >= start && hit <= end);
}

export function buildSolarReturnChartsResult(params: {
  natalJd: number;
  referenceJd: number;
  referenceTimestamp: number;
  houseSystemRequested: HouseSystem;
  location: { latitude: number; longitude: number };
  hasCustomLocation: boolean;
  natalPoints: FlowPosition[];
  returnOrbs: Record<number, number>;
  aspectsFn: ReturnAspectsFn;
}) {
  const { natalJd, referenceJd, referenceTimestamp, houseSystemRequested, location, hasCustomLocation, natalPoints, returnOrbs, aspectsFn } = params;
  const hits = solarReturnsNearReference(natalJd, referenceJd).sort((a, b) => a - b);
  // Classify each event at the same millisecond published by jdToUtcIso.
  const nextIndex = hits.findIndex((jd) => solarReturnTimestamp(jd) > referenceTimestamp);
  const previous = (nextIndex < 0 ? hits.at(-1) : hits[nextIndex - 1]) ?? null;
  const next = hits[nextIndex] ?? null;
  if (previous === null && next === null) throw new Error('未找到参考时刻附近的太阳返照。');
  const chartDates = [previous, next].filter((jd) => jd !== null);
  const natalKey = JSON.stringify([natalPoints, returnOrbs]);
  const epoch = getEmbeddedEphemerisEpoch();
  const charts = chartDates.map((jd) => {
    const chartKey = JSON.stringify([jd, houseSystemRequested, location.latitude, location.longitude, epoch]);
    let base = solarReturnChartCache.get(chartKey);
    if (base) {
      solarReturnChartCache.delete(chartKey);
      solarReturnChartCache.set(chartKey, base);
    } else {
      const { degeneracyReason } = chartAxesAt(engine, jd, location.latitude, location.longitude);
      const chart = degeneracyReason ? null : westernChartAt(engine, jd, location.latitude, location.longitude, { houseSystem: houseSystemRequested, aspects: {} });
      const points = main.map((id) => {
        const chartPoint = chart?.bodies[id];
        const point = chartPoint ?? refineStationMotion(engine.position(id, jd), engine, id, jd);
        return { id, name: labels[id], longitude: point.lon, house: chartPoint?.house, speed: point.speed, retrograde: point.retrograde };
      });
      const angles = returnAngles(chart);
      const all = [...points, ...angles];
      const internalAspects = all.flatMap((point, index) => index < points.length ? aspectsFn([point], all.slice(index + 1), (_, _orb, angle) => returnOrbs[angle], 0, false) : []);
      base = {
        utcDateTime: iso(jd), julianDay: jd, houseSystem: chart?.houseSystem ?? null, houseSystemRequested: chart?.houseSystemRequested ?? houseSystemRequested,
        points, angles, houses: chart?.cusps ?? [], internalAspects,
        ...(chart?.rawMeridian ? { rawMeridian: { ...chart.rawMeridian } } : {}),
        warnings: chart?.warnings.map((warning) => warning.kind === 'outside_validated_range'
          ? { ...warning, validated: { ...warning.validated } } : { ...warning }) ?? [],
        ...(degeneracyReason ? { axisStatus: 'degenerate' as const, axisDegeneracyReason: degeneracyReason } : {}),
        ...(chart?.fallbackReason ? { houseFallbackReason: chart.fallbackReason } : {}),
      };
      if (solarReturnChartCache.size >= 64) solarReturnChartCache.delete(solarReturnChartCache.keys().next().value!);
      solarReturnChartCache.set(chartKey, base);
    }
    const points = base.points.map((point) => ({ ...point }));
    const angles = base.angles.map((angle) => ({ ...angle }));
    let link = aspectsByReturnChart.get(base);
    if (link?.key !== natalKey || link.calculate !== aspectsFn) {
      link = { key: natalKey, calculate: aspectsFn,
        aspects: aspectsFn([...points, ...angles], natalPoints, (_, _orb, angle) => returnOrbs[angle], 0, false) };
      aspectsByReturnChart.set(base, link);
    }
    return {
      utcDateTime: base.utcDateTime, julianDay: base.julianDay, houseSystem: base.houseSystem, houseSystemRequested: base.houseSystemRequested,
      points, angles, houses: [...base.houses], internalAspects: base.internalAspects.map((aspect) => ({ ...aspect })),
      ...(base.rawMeridian ? { rawMeridian: { ...base.rawMeridian } } : {}),
      natalAspects: link.aspects.map((aspect) => ({ ...aspect })),
      warnings: base.warnings.map((warning) => warning.kind === 'outside_validated_range'
        ? { ...warning, validated: { ...warning.validated } } : { ...warning }),
      ...(base.axisStatus ? { axisStatus: base.axisStatus, axisDegeneracyReason: base.axisDegeneracyReason } : {}),
      ...(base.houseFallbackReason ? { houseFallbackReason: base.houseFallbackReason } : {}),
    };
  });
  return {
    previousUtcDateTime: previous === null ? null : iso(previous),
    nextUtcDateTime: next === null ? null : iso(next),
    charts,
    location: { ...location, meaning: hasCustomLocation ? '指定地点' : '出生地' },
  };
}
