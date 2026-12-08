import astrolabeFlowData from './astrolabe/astrolabe-flow-tables.json';
import { normalizeLongitude as norm, zodiacSignIndex } from './astronomy/circle-math';
import { DAY_MS as dayMs, UNIX_EPOCH_JD as epoch, jdToUtcIso as iso, julianDayToTimestamp, timestampToJulianDay } from './astronomy/ephemeris';
import { WESTERN_PLANETS as main, WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as labels } from './astrology/constants';
import { isDayChart, mod, solarReturn, type HouseSystem } from 'caelus';
import { inputError } from '../core/domain-error-base';
import { embeddedEphemeris, refineStationMotion } from './astrology/ephemeris';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schemas/index';
import { parseIsoTimestamp, resolveCivilTime } from './shared/civil-time';
import { evaluateAspectContact } from './astrology/aspects';
import { chartAxesAt, houseAt, westernChartAt } from './astrology/geometry';
import { calculateFirdaria, DEFAULT_FIRDARIA_SCHOOL } from './astrology/firdaria';
import {
  calculateAstroProfection,
  calculateAstroZodiacalReleasing,
  calculateAstrocartographySummary,
} from './astrology/advanced';

type Input = z.infer<typeof astrolabeIndependentInput>;
export type AstrolabeFlow = NonNullable<Input['flow']>;
type Flow = AstrolabeFlow;
export const DEFAULT_FLOW_TECHNIQUES: readonly NonNullable<Flow['techniques']>[number][] = astrolabeFlowData.DEFAULT_FLOW_TECHNIQUES as readonly NonNullable<Flow['techniques']>[number][];
export type Natal = { placements?: ReturnType<typeof westernChartAt>; input?: { options?: { lotOfFortuneMode?: 'sect-reversed' | 'ptolemy-constant' } }; basis: { julianDay: number; utcDateTime: string; houseSystem: HouseSystem; requestedHouseSystem?: HouseSystem; dayChart?: boolean }; points: Array<{ id: string; name: string; longitude: number }>; derived: Array<{ id: string; name: string; longitude: number }>; angles: Array<{ id: string; name: string; longitude: number }>; houses: Array<{ house: number; longitude: number }> };
const engine = embeddedEphemeris;
const notes = astrolabeFlowData.limitations;
const ids = astrolabeFlowData.ids;
const rules = astrolabeFlowData.rules as readonly { type: 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition'; label: string; angle: number; orb: number }[];
const returnOrbs: Record<number, number> = astrolabeFlowData.returnOrbs as Record<number, number>;
function atReference(flow: Flow, birth: Input['birth']) {
  const r = flow.reference;
  if (r.kind === 'instant') {
    const timestamp = parseIsoTimestamp(r.at), utcYear = new Date(timestamp).getUTCFullYear();
    if (utcYear < 1900 || utcYear > 2100) throw inputError('推运参考瞬时 UTC 年份须在 1900 至 2100 之间。', 'flow.reference');
    return { kind: r.kind, utcDateTime: new Date(timestamp).toISOString(), timestamp, localDateTime: null, timezone: null };
  }
  const local = { year: r.year, month: r.kind === 'year' ? 7 : r.month, day: r.kind === 'year' ? 1 : r.kind === 'month' ? 15 : r.day, hour: 12, minute: 0, second: 0 };
  const resolved = resolveCivilTime({ ...local, ...(birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: birth.timezone }) });
  return { kind: r.kind, utcDateTime: resolved.utcDateTime, timestamp: resolved.utcTimestamp, localDateTime: resolved.localDateTime, timezone: resolved.timezone };
}
type Position = { id: string; name: string; longitude: number; speed?: number; retrograde?: boolean };
function pointsAt(jd: number, keys: string[]): Position[] {
  return keys.map((id) => {
    const value = refineStationMotion(engine.position(id, jd), engine, id, jd);
    return { id, name: labels[id] ?? id, longitude: value.lon, speed: value.speed, retrograde: value.retrograde };
  });
}
export type AstrolabeFlowCache = {
  transits: Map<number, Position[]>;
};

const solarReturnByBirthday = new Map<string, number>();
type CachedSolarReturnChart = {
  utcDateTime: string;
  julianDay: number;
  houseSystem: HouseSystem | null;
  houseSystemRequested: HouseSystem;
  points: Array<{ id: string; name: string; longitude: number; house: number | undefined; speed: number; retrograde: boolean }>;
  angles: ReturnType<typeof returnAngles>;
  houses: number[];
  internalAspects: ReturnType<typeof aspects>;
  rawMeridian?: { mc: number; ic: number };
  warnings: Array<ReturnType<typeof westernChartAt>['warnings'][number]>;
  axisStatus?: 'degenerate';
  axisDegeneracyReason?: string;
  houseFallbackReason?: string;
};
const solarReturnChartCache = new Map<string, CachedSolarReturnChart>();
const solarReturnTimestamp = (jd: number) => Math.round(julianDayToTimestamp(jd));

function solarReturnsNearReference(natalJd: number, referenceJd: number) {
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
      const key = `${natalJd}:${year}`;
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

function aspects(moving: Position[], natal: Position[], orbFor: (point: Position, base: number, angle: number) => number, minimumStrength: number, phases: boolean) {
  const matches: Array<{
    moving: string; movingName: string; natal: string; natalName: string; type: (typeof rules)[number]['type'];
    label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; strength: number;
    phase: 'exact' | 'applying' | 'separating' | 'unknown' | null;
  }> = [];
  for (const a of moving) {
    const speed = -(a.speed ?? 0);
    for (const b of natal) {
      for (const rule of rules) {
        const allowedOrb = orbFor(a, rule.orb, rule.angle);
        const contact = evaluateAspectContact(a.longitude, b.longitude, rule.angle, allowedOrb, speed);
        if (contact.strength < minimumStrength) continue;
        matches.push({
          moving: a.id, movingName: a.name, natal: b.id, natalName: b.name, type: rule.type, label: rule.label,
          angle: rule.angle, actualAngle: contact.separation, deviation: contact.deviation, allowedOrb,
          strength: contact.strength, phase: phases ? contact.phase : null,
        });
      }
    }
  }
  return matches.sort((a, b) => b.strength - a.strength || a.deviation - b.deviation);
}
function houseFor(natal: Natal, longitude: number) {
  return houseAt(longitude, natal.houses.map((house) => house.longitude));
}
function returnAngles(chart: ReturnType<typeof westernChartAt> | null) {
  if (!chart) return [];
  return [
    { id: 'asc', name: '上升', longitude: chart.angles.asc },
    { id: 'desc', name: '下降', longitude: norm(chart.angles.asc + 180) },
    { id: 'mc', name: '天顶', longitude: chart.angles.mc },
    { id: 'ic', name: '天底', longitude: chart.angles.ic },
  ];
}

export function calculateAstrolabeFlowHighlights(flow: Flow, birth: Input['birth'], natalJd: number, natalPoints: Position[]) {
  const referenceTimestamp = atReference(flow, birth).timestamp;
  const referenceJd = timestampToJulianDay(referenceTimestamp);
  const topAspects = aspects(pointsAt(referenceJd, ids), natalPoints, (_, base) => base, 35, true).slice(0, 6)
    .map((a) => ({ movingName: a.movingName, aspectLabel: a.label, natalName: a.natalName, strength: Math.round(a.strength), phase: a.phase }));
  if (!flow.techniques?.includes('solar-return') || referenceJd < natalJd) return { topAspects };
  const hits = solarReturnsNearReference(natalJd, referenceJd);
  if (!hits.length) throw new Error('未找到参考时刻附近的太阳返照。');
  const jd = hits.filter((hit) => solarReturnTimestamp(hit) <= referenceTimestamp).at(-1) ?? hits[0];
  const location = flow.solarReturnLocation ?? birth;
  const chart = chartAxesAt(engine, jd, location.latitude, location.longitude).degeneracyReason ? null
    : westernChartAt(engine, jd, location.latitude, location.longitude, { houseSystem: 'placidus', aspects: {} });
  const points: Position[] = main.map((id) => {
    const point = chart?.bodies[id] ?? refineStationMotion(engine.position(id, jd), engine, id, jd);
    return { id, name: labels[id], longitude: point.lon, speed: point.speed };
  });
  points.push(...returnAngles(chart));
  const solarReturnHighlights = aspects(points, natalPoints, (_, _orb, angle) => returnOrbs[angle], 0, false)
    .slice(0, 4).map((x) => `返照${x.movingName}${x.label}本命${x.natalName}`);
  return { topAspects, solarReturnHighlights };
}

export async function calculateAstrolabeFlow(flow: Flow, birth: Input['birth'], natal: Natal, cache?: AstrolabeFlowCache) {
  const reference = atReference(flow, birth), referenceJd = timestampToJulianDay(reference.timestamp), natalJd = natal.basis.julianDay;
  const selected = flow.techniques ?? [...DEFAULT_FLOW_TECHNIQUES];
  const natalPoints = [...natal.points.filter((point) => [...main, 'true_node'].includes(point.id)), ...natal.derived.filter((point) => point.id === 'south_node'), ...natal.angles.filter((point) => ['asc', 'mc'].includes(point.id))];
  const allNatals = [...natal.points.filter((point) => (main as readonly string[]).includes(point.id)), ...natal.angles];
  const beforeBirth = referenceJd < natalJd;
  const natalTimestamp = parseIsoTimestamp(natal.basis.utcDateTime);
  const age = (reference.timestamp - natalTimestamp) / (365.2425 * dayMs);
  const progressedTimestamp = new Date(natalTimestamp + age * dayMs).getTime();
  const progressedJd = progressedTimestamp / dayMs + epoch;
  const progressed = !beforeBirth && (selected.includes('secondary') || selected.includes('solar-arc')) ? pointsAt(progressedJd, ['sun', 'moon', 'mercury', 'venus', 'mars']) : [];
  let transitPoints: Array<Position & { natalHouse: number }> = [];
  if (selected.includes('transit')) {
    let sampled = cache?.transits.get(referenceJd);
    if (!sampled) { sampled = pointsAt(referenceJd, ids); cache?.transits.set(referenceJd, sampled); }
    transitPoints = sampled.map((point) => ({ ...point, natalHouse: houseFor(natal, point.longitude) }));
  }
  const transit = selected.includes('transit') ? { at: reference.utcDateTime, points: transitPoints, aspects: aspects(transitPoints, natalPoints, (_, base) => base, 35, true) } : null;
  function technique<T>(id: NonNullable<Flow['techniques']>[number], calculate: () => T) {
    if (!selected.includes(id)) return null;
    if (beforeBirth) return { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' };
    return { status: 'calculated' as const, ...calculate() };
  }
  const progress = () => ({ ageYears: age, progressedUtcDateTime: new Date(progressedTimestamp).toISOString() });
  const secondary = technique('secondary', () => ({
    ...progress(), points: progressed, yearLengthDays: 365.2425,
    aspects: aspects(progressed, natalPoints, (point) => point.id === 'moon' ? 1 : 0.5, 0, false),
  }));
  const solarArc = technique('solar-arc', () => {
    const sun = natal.points.find((point) => point.id === 'sun')!;
    const arcDegrees = norm(progressed.find((point) => point.id === 'sun')!.longitude - sun.longitude);
    const points = allNatals.map(({ id, name, longitude: natalLongitude }) => {
      const longitude = norm(natalLongitude + arcDegrees);
      const signIndex = zodiacSignIndex(longitude), sign = WESTERN_SIGNS_ZH[signIndex];
      return { id, name, longitude, signIndex, sign, signZh: sign, degreeInSign: longitude - 30 * signIndex,
        natalHouse: houseFor(natal, longitude) };
    });
    return { ...progress(), arcDegrees, points, aspects: aspects(points, natalPoints, () => 1, 0, false) };
  });
  const returns = technique('solar-return', () => {
    const hits = solarReturnsNearReference(natalJd, referenceJd).sort((a, b) => a - b);
    // Classify each event at the same millisecond published by jdToUtcIso.
    const nextIndex = hits.findIndex((jd) => solarReturnTimestamp(jd) > reference.timestamp);
    const previous = (nextIndex < 0 ? hits.at(-1) : hits[nextIndex - 1]) ?? null;
    const next = hits[nextIndex] ?? null;
    if (previous === null && next === null) throw new Error('未找到参考时刻附近的太阳返照。');
    const location = flow.solarReturnLocation ?? { latitude: birth.latitude, longitude: birth.longitude };
    const chartDates = [previous, next].filter((jd) => jd !== null);
    const charts = chartDates.map((jd) => {
      const houseSystemRequested = natal.basis.requestedHouseSystem ?? natal.basis.houseSystem;
      const chartKey = JSON.stringify([jd, houseSystemRequested, location.latitude, location.longitude]);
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
        const internalAspects = all.flatMap((point, index) => index < points.length ? aspects([point], all.slice(index + 1), (_, _orb, angle) => returnOrbs[angle], 0, false) : []);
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
      const all = [...points, ...angles];
      return {
        utcDateTime: base.utcDateTime, julianDay: base.julianDay, houseSystem: base.houseSystem, houseSystemRequested: base.houseSystemRequested,
        points, angles, houses: [...base.houses], internalAspects: base.internalAspects.map((aspect) => ({ ...aspect })),
        ...(base.rawMeridian ? { rawMeridian: { ...base.rawMeridian } } : {}),
        natalAspects: aspects(all, natalPoints, (_, _orb, angle) => returnOrbs[angle], 0, false),
        warnings: base.warnings.map((warning) => warning.kind === 'outside_validated_range'
          ? { ...warning, validated: { ...warning.validated } } : { ...warning }),
        ...(base.axisStatus ? { axisStatus: base.axisStatus, axisDegeneracyReason: base.axisDegeneracyReason } : {}),
        ...(base.houseFallbackReason ? { houseFallbackReason: base.houseFallbackReason } : {}),
      };
    });
    return { previousUtcDateTime: previous === null ? null : iso(previous), nextUtcDateTime: next === null ? null : iso(next), charts,
      location: { ...location, meaning: flow.solarReturnLocation ? '指定地点' : '出生地' } };
  });
  const period = flow.period
    ? await import('./astrolabe-period').then(({ scanAstrolabePeriod }) => scanAstrolabePeriod(flow.period!, birth, natal))
    : null;
  const profection = technique('profection', () =>
    calculateAstroProfection(natalJd, referenceJd, birth.latitude, birth.longitude, 'tropical', engine, natal.placements, birth));
  const zodiacalReleasing = technique('zodiacal-releasing', () =>
    calculateAstroZodiacalReleasing(
      natalJd,
      referenceJd,
      birth.latitude,
      birth.longitude,
      'tropical',
      engine,
      natal.input?.options?.lotOfFortuneMode ?? 'sect-reversed',
    ));
  const astrocartographyReport = selected.includes('astrocartography')
    ? {
        status: 'calculated' as const,
        ...calculateAstrocartographySummary(natalJd, undefined, engine),
      }
    : null;
  return {
    reference,
    selected,
    transit,
    solarReturn: returns,
    secondary,
    solarArc,
    ...(selected.includes('firdaria') ? {
      firdaria: calculateFirdaria(natal.basis.utcDateTime, reference.utcDateTime,
        natal.basis.dayChart ?? isDayChart(engine, natalJd, birth.latitude, birth.longitude), flow.firdariaSchool ?? DEFAULT_FIRDARIA_SCHOOL),
    } : {}),
    profection,
    zodiacalReleasing,
    astrocartography: astrocartographyReport,
    period,
    limitations: [
      notes.transit, notes.solarArc, flow.solarReturnLocation ? notes.customLocation : notes.birthLocation,
      ...(zodiacalReleasing !== null ? [notes.zodiacalReleasing] : []),
      ...(astrocartographyReport !== null ? [notes.astrocartography] : []),
      ...(period ? [] : [notes.withoutPeriod]), notes.range,
    ],
  };
}
