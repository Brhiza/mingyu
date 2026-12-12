import astrolabeFlowData from './astrolabe/astrolabe-flow-tables.json';
import { signedDegreesDifference, normalizeLongitude as norm, zodiacSignIndex } from './astronomy/circle-math';
import { DAY_MS as dayMs, TROPICAL_YEAR_DAYS, UNIX_EPOCH_JD as epoch, jdToUtcIso as iso, julianDayToTimestamp, timestampToJulianDay } from './astronomy/ephemeris';
import { WESTERN_PLANETS as main, WESTERN_SIGNS_ZH, WESTERN_PLANET_NAMES_ZH as labels } from './astrology/constants';
import { DEG, isDayChart, jdTT, mod, trueObliquity, type HouseSystem } from 'caelus';
import { inputError } from '../core/domain-error-base';
import { embeddedEphemeris, refineStationMotion } from './astrology/ephemeris';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schemas/index';
import { parseIsoTimestamp, resolveCivilTime } from './shared/civil-time';
import { evaluateAspectContact } from './astrology/aspects';
import { chartAxesAt, houseAt, westernChartAt } from './astrology/geometry';
import { calculateFirdaria, calculateFirdariaTimeline, DEFAULT_FIRDARIA_SCHOOL } from './astrology/firdaria';
import {
  buildSolarReturnChartsResult,
  returnAngles,
  solarReturnsNearReference,
  solarReturnTimestamp,
} from './astrolabe/solar-return-flow';
import {
  calculateAstroProfection,
  calculateAstroZodiacalReleasing,
  calculateAstrocartographySummary,
  calculateZodiacalReleasingSchedule,
  computeLoosingOfBondTimeline,
} from './astrology/advanced';

export {
  calculateAstroProfection,
  calculateAstroZodiacalReleasing,
  calculateFirdaria,
  calculateFirdariaTimeline,
  calculateZodiacalReleasingSchedule,
  computeLoosingOfBondTimeline,
};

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

function aspects(moving: Position[], natal: Position[], orbFor: (point: Position, base: number, angle: number) => number, minimumStrength: number, phases: boolean) {
  const matches: Array<{
    moving: string; movingName: string; natal: string; natalName: string; type: (typeof rules)[number]['type'];
    label: string; angle: number; actualAngle: number; deviation: number; allowedOrb: number; strength: number;
    phase: 'exact' | 'applying' | 'separating' | 'unknown' | null;
  }> = [];
  for (const a of moving) {
    const rawSpeed = a.speed ?? 0;
    const speed = -rawSpeed;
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

function progressedSolarArcAngles(natalJd: number, progressedJd: number, latitude: number, longitude: number, houseSystem?: string) {
  const { axes, degeneracyReason } = chartAxesAt(engine, natalJd, latitude, longitude);
  if (!axes || degeneracyReason) return [];
  const natalSunRa = engine.position('sun', natalJd).ra;
  const progSunRa = engine.position('sun', progressedJd).ra;
  const arcRaDeg = signedDegreesDifference(progSunRa, natalSunRa);
  const armc = norm(axes[2] / DEG + arcRaDeg) * DEG;
  const eps = trueObliquity(engine.data, jdTT(progressedJd));
  const phi = latitude * DEG;
  let mc = mod(Math.atan2(Math.sin(armc), Math.cos(armc) * Math.cos(eps)), 2 * Math.PI);
  if (houseSystem === 'regiomontanus' || houseSystem === 'campanus' || houseSystem === 'polich_page') {
    const decMc = Math.asin(Math.max(-1, Math.min(1, Math.sin(eps) * Math.sin(mc))));
    if (Math.cos(phi - decMc) < 0) mc = mod(mc + Math.PI, 2 * Math.PI);
  }
  const x = Math.cos(phi) * Math.cos(armc);
  const y = Math.cos(phi) * Math.sin(armc) * Math.cos(eps) + Math.sin(phi) * Math.sin(eps);
  let asc = Math.atan2(x, -y);
  const east = -Math.sin(armc) * Math.cos(asc) + Math.cos(armc) * Math.sin(asc) * Math.cos(eps);
  if (east < 0) asc += Math.PI;
  asc = mod(asc, 2 * Math.PI);
  const ascDeg = norm(asc / DEG);
  const mcDeg = norm(mc / DEG);
  return [
    { id: 'asc', name: '上升', longitude: ascDeg },
    { id: 'desc', name: '下降', longitude: norm(ascDeg + 180) },
    { id: 'mc', name: '天顶', longitude: mcDeg },
    { id: 'ic', name: '天底', longitude: norm(mcDeg + 180) },
  ];
}

export const TROPICAL_LUNAR_MONTH_DAYS = 27.321582;

/**
 * 三限（Tertiary Progressions，Troinski 1日 = 1回归太阴月 27.321582日）底层计算。
 * 纯函数，无破坏性扩展；覆盖十大星体、真北交点、推进四轴及对本命交角相位。
 */
export function calculateTertiaryProgressions(
  natalJd: number,
  referenceJd: number,
  latitude: number,
  longitude: number,
  natalPoints: Position[],
  houseSystem: Parameters<typeof westernChartAt>[4]['houseSystem'] = 'placidus',
) {
  if (referenceJd < natalJd) return { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' };
  const elapsedDays = referenceJd - natalJd;
  const lunarMonthsElapsed = elapsedDays / TROPICAL_LUNAR_MONTH_DAYS;
  const progressedJd = natalJd + lunarMonthsElapsed;
  const points = pointsAt(progressedJd, [...main, 'true_node']);
  const { degeneracyReason } = chartAxesAt(engine, progressedJd, latitude, longitude);
  const chart = degeneracyReason ? null : westernChartAt(engine, progressedJd, latitude, longitude, { houseSystem, aspects: {} });
  const angles = returnAngles(chart);
  const angleSet = new Set(['asc', 'desc', 'mc', 'ic']);
  return {
    status: 'calculated' as const,
    lunarMonthLengthDays: TROPICAL_LUNAR_MONTH_DAYS,
    lunarMonthsElapsed,
    progressedJd,
    progressedUtcDateTime: iso(progressedJd),
    points,
    angles,
    aspects: aspects([...points, ...angles], natalPoints, (point) => point.id === 'moon' || angleSet.has(point.id) ? 1 : 0.5, 0, false),
  };
}

export function calculateAstrolabeFlowHighlights(
  flow: Flow,
  birth: Input['birth'],
  natalJd: number,
  natalPoints: Position[],
  natalCusps?: readonly number[],
) {
  const referenceTimestamp = atReference(flow, birth).timestamp;
  const referenceJd = timestampToJulianDay(referenceTimestamp);
  const dailyIds = ['moon', 'sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
  const activeIds = flow.reference.kind === 'day' ? dailyIds : ids;
  const sampledPoints = pointsAt(referenceJd, activeIds);
  const rawAspectsAll = aspects(sampledPoints, natalPoints, (_, base) => base, 35, true);
  const rawAspects = flow.reference.kind === 'day'
    ? rawAspectsAll.filter((a) => (a.moving !== 'jupiter' && a.moving !== 'saturn') || a.deviation <= 2.0)
    : rawAspectsAll;
  const dedupedAspects: typeof rawAspects = [];
  const seenNodeAxis = new Set<string>();
  for (const a of rawAspects) {
    if (a.natal === 'true_node' || a.natal === 'south_node') {
      const axisKey = `${a.moving}:${a.angle === 90 ? 90 : 0}`;
      if (a.angle === 90) {
        if (seenNodeAxis.has(axisKey)) continue;
        seenNodeAxis.add(axisKey);
        dedupedAspects.push({ ...a, natalName: '南北交点轴线' });
        continue;
      }
      if (a.natal === 'south_node' && seenNodeAxis.has(axisKey)) continue;
      seenNodeAxis.add(axisKey);
    }
    dedupedAspects.push(a);
  }
  const pickedList: typeof dedupedAspects = [];
  const addPick = (item?: (typeof dedupedAspects)[number]) => {
    if (item && !pickedList.includes(item)) pickedList.push(item);
  };
  addPick(dedupedAspects.find((a) => a.moving === 'moon'));
  addPick(dedupedAspects.find((a) => (a.moving === 'saturn' || a.moving === 'jupiter') && a.deviation <= 2.0));
  for (const lum of dedupedAspects.filter((a) => a.moving === 'sun' || a.moving === 'moon' || a.natal === 'sun' || a.natal === 'moon')) {
    if (pickedList.length < 7) addPick(lum);
  }
  for (const a of dedupedAspects) {
    if (pickedList.length < 7) addPick(a);
  }
  const picked = pickedList;
  const topAspects = picked
    .map((a) => ({ movingName: a.movingName, aspectLabel: a.label, natalName: a.natalName, strength: Math.round(a.strength), orb: Math.round(a.deviation * 10) / 10, phase: a.phase }));
  const transitMoon = sampledPoints.find((p) => p.id === 'moon') ?? pointsAt(referenceJd, ['moon'])[0]!;
  const transitSun = sampledPoints.find((p) => p.id === 'sun') ?? pointsAt(referenceJd, ['sun'])[0]!;
  const elong = ((transitMoon.longitude - transitSun.longitude) % 360 + 360) % 360;
  const lunationTag = Math.abs(elong - 180) <= 15 ? '·近满月' : (elong <= 15 || elong >= 345) ? '·近新月' : '';
  const moonSign = WESTERN_SIGNS_ZH[zodiacSignIndex(transitMoon.longitude)] ?? '';
  const moonHouse = natalCusps?.length === 12 ? houseAt(transitMoon.longitude, [...natalCusps]) : null;
  const transitMoonSummary = flow.reference.kind === 'instant'
    ? `${moonSign}${moonHouse ? `（本命第${moonHouse}宫${lunationTag}）` : lunationTag ? `（${lunationTag.slice(1)}）` : ''}`
    : `${moonSign}${moonHouse ? `（本命第${moonHouse}宫${lunationTag}·12:00采样）` : `（12:00采样${lunationTag}）`}`;
  if (!flow.techniques?.includes('solar-return') || referenceJd < natalJd) return { transitMoonSummary, topAspects };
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
  return { transitMoonSummary, topAspects, solarReturnHighlights };
}

export async function calculateAstrolabeFlow(flow: Flow, birth: Input['birth'], natal: Natal, cache?: AstrolabeFlowCache) {
  const reference = atReference(flow, birth), referenceJd = timestampToJulianDay(reference.timestamp), natalJd = natal.basis.julianDay;
  const selected = flow.techniques ?? [...DEFAULT_FLOW_TECHNIQUES];
  const natalPoints = [...natal.points.filter((point) => [...main, 'true_node'].includes(point.id)), ...natal.derived.filter((point) => point.id === 'south_node'), ...natal.angles.filter((point) => ['asc', 'mc'].includes(point.id))];
  const allNatals = [...natal.points.filter((point) => (main as readonly string[]).includes(point.id)), ...natal.angles];
  const beforeBirth = referenceJd < natalJd;
  const natalTimestamp = parseIsoTimestamp(natal.basis.utcDateTime);
  const age = (reference.timestamp - natalTimestamp) / (TROPICAL_YEAR_DAYS * dayMs);
  const progressedTimestamp = new Date(natalTimestamp + age * dayMs).getTime();
  const progressedJd = progressedTimestamp / dayMs + epoch;
  const progressed = !beforeBirth && selected.includes('secondary')
    ? pointsAt(progressedJd, [...main])
    : !beforeBirth && selected.includes('solar-arc')
      ? pointsAt(progressedJd, ['sun'])
      : [];
  const natalHouseSystem = natal.basis.requestedHouseSystem ?? natal.basis.houseSystem;
  const progressedAngles = !beforeBirth && selected.includes('secondary')
    ? progressedSolarArcAngles(natalJd, progressedJd, birth.latitude, birth.longitude, natalHouseSystem)
    : [];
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
  const secondaryAngleIds = new Set(['asc', 'desc', 'mc', 'ic']);
  const secondary = technique('secondary', () => ({
    ...progress(), points: progressed, angles: progressedAngles, yearLengthDays: TROPICAL_YEAR_DAYS,
    aspects: aspects([...progressed, ...progressedAngles], natalPoints, (point) => point.id === 'moon' || secondaryAngleIds.has(point.id) ? 1 : 0.5, 0, false),
  }));
  const tertiary = technique('tertiary', () => calculateTertiaryProgressions(
    natalJd, referenceJd, birth.latitude, birth.longitude, natalPoints, natalHouseSystem,
  ));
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
  const returns = technique('solar-return', () => buildSolarReturnChartsResult({
    natalJd,
    referenceJd,
    referenceTimestamp: reference.timestamp,
    houseSystemRequested: natal.basis.requestedHouseSystem ?? natal.basis.houseSystem,
    location: flow.solarReturnLocation ?? { latitude: birth.latitude, longitude: birth.longitude },
    hasCustomLocation: Boolean(flow.solarReturnLocation),
    natalPoints,
    returnOrbs,
    aspectsFn: aspects,
  }));
  const period = flow.period
    ? await import('./astrolabe-period').then(({ scanAstrolabePeriod }) => scanAstrolabePeriod(flow.period!, birth, natal))
    : null;
  const profection = technique('profection', () =>
    calculateAstroProfection(natalJd, referenceJd, birth.latitude, birth.longitude, 'tropical', engine, natal.placements, birth));
  const zodiacalReleasing = technique('zodiacal-releasing', () => {
    const fortunePt = natal.derived.find((d) => d.id === 'fortune');
    const spiritPt = natal.derived.find((d) => d.id === 'spirit');
    const precomputedLots =
      typeof natal.basis.dayChart === 'boolean' && fortunePt && spiritPt
        ? {
            dayChart: natal.basis.dayChart,
            fortuneSignIndex: zodiacSignIndex(fortunePt.longitude),
            spiritSignIndex: zodiacSignIndex(spiritPt.longitude),
          }
        : undefined;
    return calculateAstroZodiacalReleasing(
      natalJd,
      referenceJd,
      birth.latitude,
      birth.longitude,
      'tropical',
      engine,
      natal.input?.options?.lotOfFortuneMode ?? 'sect-reversed',
      precomputedLots,
    );
  });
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
    tertiary,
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
