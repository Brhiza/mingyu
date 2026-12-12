import { mod, solarReturn, type HouseSystem } from 'caelus';
import { julianDayToTimestamp, jdToUtcIso as iso, UNIX_EPOCH_JD as epoch, DAY_MS as dayMs } from '../astronomy/ephemeris';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch, refineStationMotion } from '../astrology/ephemeris';
import { WESTERN_PLANETS as main, WESTERN_PLANET_NAMES_ZH as labels } from '../astrology/constants';
import { chartAxesAt, westernChartAt } from '../astrology/geometry';

const engine = embeddedEphemeris;
const solarReturnByBirthday = new Map<string, number>();

export type FlowPosition = { id: string; name: string; longitude: number; speed?: number; retrograde?: boolean };

export type ReturnAspect = {
  moving: string; movingName: string; natal: string; natalName: string;
  type: 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition';
  label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; strength: number;
  phase: 'exact' | 'applying' | 'separating' | 'unknown' | null;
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

export const solarReturnTimestamp = (jd: number) => Math.round(julianDayToTimestamp(jd));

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
  const start = Math.max(natalJd - 1 / 86400, referenceJd - 370), end = referenceJd + 370;
  const birth = new Date(Math.round(julianDayToTimestamp(natalJd)));
  const firstYear = new Date((start - epoch - 5) * dayMs).getUTCFullYear();
  const lastYear = new Date((end - epoch + 5) * dayMs).getUTCFullYear();
  const target = engine.longitude('sun', natalJd);
  const residual = (jd: number) => mod(engine.longitude('sun', jd) - target + 180, 360) - 180;
  const verified: number[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const birthday = new Date(birth);
    birthday.setUTCFullYear(year);
    const center = birthday.getTime() / dayMs + epoch;
    // Keep Caelus' original one-day grid so its bisection yields the same JD.
    const left = start + Math.floor(center - 5 - start), right = start + Math.ceil(center + 5 - start);
    if (right < start || left > end) continue;
    const a = residual(left), b = residual(right);
    if (!(a < 0 && b > 0 && b - a < 180)) return solarReturn(engine, natalJd, start, end);
    const clippedLeft = Math.max(start, left);
    const steps = Math.floor(Math.min(right, end) - clippedLeft);
    if (steps < 1) continue;
    let lower = 0, upper = steps;
    let low = clippedLeft === left ? a : residual(clippedLeft);
    let high = clippedLeft + steps === right ? b : residual(clippedLeft + steps);
    // In this short window the Sun moves forward across the target. Find the
    // same pair of one-day samples as Caelus before passing it the bracket.
    while (low < 0 && high > 0 && upper - lower > 1) {
      const offset = Math.floor((lower + upper) / 2);
      const value = residual(clippedLeft + offset);
      if (value < 0) {
        lower = offset;
        low = value;
      } else {
        upper = offset;
        high = value;
      }
    }
    if (low < 0 && high > 0) {
      const first = clippedLeft + lower, last = clippedLeft + upper;
      const key = `${getEmbeddedEphemerisEpoch()}:${natalJd}:${year}`;
      const cached = solarReturnByBirthday.get(key);
      // Caelus' 45 bisections reduce the bracket to adjacent representable
      // JDs. A shifted reference preserves the root inside a valid bracket.
      if (cached !== undefined && cached > first && cached < last) {
        verified.push(cached);
      } else {
        const [hit] = solarReturn(engine, natalJd, first, last);
        if (hit === undefined) continue;
        if (solarReturnByBirthday.size >= 256) solarReturnByBirthday.delete(solarReturnByBirthday.keys().next().value!);
        solarReturnByBirthday.set(key, hit);
        verified.push(hit);
      }
    }
  }
  return verified.length ? verified : solarReturn(engine, natalJd, start, end);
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
