import copy from './astrology/data/horary-interpretation.json';
import horaryDataTables from './astrology/horary-tables.json';
import horaryData from './classics/data/horary.json';
import {
  type Engine,
  DEG,
  angles,
  housesRegiomontanus,
  housesAlcabitius,
  housesWholeSign,
  angularity,
  azAlt,
  jdTT,
} from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { hasDegenerateAxes, houseAt, meridianAxes, polarAxisDegeneracy, resolveHouseCusps, wholeSignCusps } from './astrology/geometry';
import { normalizeDegrees, normalizeLongitude as normDeg, shortestArcDegrees as separation, signedDegreesDifference, zodiacSignIndex } from './astronomy/circle-math';
import { jdToUtcIso, timestampToJulianDay, julianDayToTimestamp } from './astronomy/ephemeris';
import { CLASSICAL_PLANETS, type ClassicalPlanet, WESTERN_SIGNS as SIGNS, WESTERN_SIGNS_ZH,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH, TRADITIONAL_RULER_BY_SIGN,
  CHALDEAN_PLANET_ORDER } from './astrology/constants';
import { classicalRulersAt, CLASSICAL_DIGNITY_SCORING } from './astrology/dignities';
import { cyclicResidual } from './astronomy/root-finder';
import type { CivilTimeZoneInput } from './shared/civil-time';
import { solarPlanetaryHour } from './astrology/planetary-hour';
import type { z } from 'zod';
import { sameJsonValue } from '../core/json-value';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { horaryInput } from '../schemas/index';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics/index';
import { bulletList, formatSections, kvLines, matchRules } from './shared/declarative';
import { buildMethodSituationDigest } from './situation-digest';

export { CLASSICAL_PLANETS, type ClassicalPlanet } from './astrology/constants';
export type HoraryHouseSystem = 'regiomontanus' | 'alcabitius' | 'whole_sign';
export type ZodiacElement = 'fire' | 'earth' | 'air' | 'water';

const HORARY_CLASSICS = horaryData as readonly ClassicExcerpt[];

export function formatHoraryClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(HORARY_CLASSICS, '典籍片段', copy.classics)
    : '';
}

export const HORARY_SCHOOL_LABELS = horaryDataTables.HORARY_SCHOOL_LABELS;

export interface StrictureItem {
  code:
    | 'asc_early'
    | 'asc_late'
    | 'saturn_h1'
    | 'saturn_h7'
    | 'via_combusta_moon'
    | 'via_combusta_asc'
    | 'moon_voc'
    | 'not_radical'
    | 'degenerate_axes';
  severity: 'warning' | 'caution';
  messageZh: string;
}

export interface PlanetHoraryStatus {
  planet: ClassicalPlanet;
  nameZh: string;
  lon: number;
  sign: string;
  signZh: string;
  signIndex: number;
  signDeg: number;
  formattedDeg: string;
  house: number | null;
  angularity: 'angular' | 'succedent' | 'cadent' | null;
  speed: number;
  retrograde: boolean;
  solarCondition: 'cazimi' | 'combust' | 'under_beams' | null;
  inSect: boolean;
  viaCombusta: boolean;
  dignities: string[];
  dignityBreakdown: ReturnType<typeof horaryDignityScore>;
}

export interface HoraryAspectRecord {
  from: ClassicalPlanet;
  to: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orb: number;
  separation: number;
  phase: 'applying' | 'separating' | 'exact';
  perfection?: SignificatorPerfection | null;
}

export type SignificatorPerfection =
  | { status: 'perfects'; julianDay: number }
  | { status: 'prohibited' | 'frustrated'; julianDay: number; blocker: ClassicalPlanet; intervened: ClassicalPlanet; aspect: string }
  | { status: 'refranation'; julianDay: number; blocker: ClassicalPlanet; stationJulianDay: number | null }
  | { status: 'sign_exit_before_perfection'; julianDay: number; blocker: ClassicalPlanet };

export interface MoonAspectScanItem {
  other: ClassicalPlanet;
  aspect: string;
  aspectDeg: number;
  orbDeg: number;
  phase: 'applying' | 'separating';
  julianDay: number;
}

export interface ReceptionDetail {
  from: ClassicalPlanet;
  to: ClassicalPlanet;
  dignitiesHeld: Array<'rulership' | 'exaltation' | 'triplicity' | 'term' | 'face'>;
  totalWeight: number;
  isMajorReception: boolean;
  descriptionZh: string;
}

export interface MutualReceptionResult {
  planetA: ClassicalPlanet;
  planetB: ClassicalPlanet;
  type: 'major_mutual' | 'mixed_mutual';
  aInB: ReceptionDetail;
  bInA: ReceptionDetail;
  descriptionZh: string;
}

export interface LightTransferRecord {
  kind: 'translation' | 'collection';
  carrier: ClassicalPlanet;
  planetA: ClassicalPlanet;
  planetB: ClassicalPlanet;
  aspectA: string;
  aspectB: string;
  descriptionZh: string;
  status?: 'ongoing' | 'completed';
  collectionEvidence?: { planetAJulianDay: number; planetBJulianDay: number; receptions: ReceptionDetail[] };
  exactSequence?: { separationJulianDay: number; perfectionJulianDay: number; completed: boolean };
}

const SIGNS_ORDER = SIGNS.map((sign) => sign.toLowerCase());
const SIGN_ZH = Object.fromEntries(SIGNS_ORDER.map((sign, index) => [sign, `${WESTERN_SIGNS_ZH[index]}座`]));

const SIGN_ELEMENT: Record<string, ZodiacElement> = horaryDataTables.SIGN_ELEMENT as Record<string, ZodiacElement>;

const PLANET_TEMPERAMENT_ELEMENT: Record<ClassicalPlanet, ZodiacElement[]> = horaryDataTables.PLANET_TEMPERAMENT_ELEMENT as Record<ClassicalPlanet, ZodiacElement[]>;

const TRIPLICITY_RULERS: Record<ZodiacElement, readonly ClassicalPlanet[]> = horaryDataTables.TRIPLICITY_RULERS as Record<ZodiacElement, readonly ClassicalPlanet[]>;

const HOUSE_TOPIC_ZH: Record<number, string> = horaryDataTables.HOUSE_TOPIC_ZH;

const DEFAULT_HORARY_ORBS = horaryDataTables.DEFAULT_HORARY_ORBS;

export const PTOLEMAIC_ASPECTS = horaryDataTables.PTOLEMAIC_ASPECTS as readonly { name: 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition'; deg: 0 | 60 | 90 | 120 | 180 }[];

export const ASPECT_NAME_ZH: Record<string, string> = horaryDataTables.ASPECT_NAME_ZH;

function signFromLon(lon: number) {
  const n = normDeg(lon);
  const idx = zodiacSignIndex(n);
  return { sign: SIGNS_ORDER[idx]!, signIndex: idx, signDeg: n - idx * 30 };
}

function formatSignDeg(signZh: string, signDeg: number): string {
  const d = Math.floor(signDeg);
  const m = Math.round((signDeg - d) * 60);
  const adjD = m === 60 ? d + 1 : d;
  const adjM = m === 60 ? 0 : m;
  return `${signZh} ${adjD}°${String(adjM).padStart(2, '0')}'`;
}

function isViaCombusta(lon: number): boolean {
  const n = normDeg(lon);
  return n >= 195 && n <= 225;
}

function getClassicalSignRulerByIndex(signIndex: number): ClassicalPlanet {
  return TRADITIONAL_RULER_BY_SIGN[normalizeDegrees(signIndex, 12)];
}

const ELEMENT_ZH: Record<ZodiacElement, string> = horaryDataTables.ELEMENT_ZH as Record<ZodiacElement, string>;

function evaluateRadicality(
  hourRulerRaw: string | null,
  dayRulerRaw: string | null,
  hourKind: string | null,
  ascLord: ClassicalPlanet,
  ascSign: string,
) {
  const hourRuler = hourRulerRaw ? hourRulerRaw.toLowerCase() as ClassicalPlanet : null;
  const base = { hourRuler, dayRuler: dayRulerRaw, hourKind, ascLord };
  if (!hourRuler) return { ...base, isRadical: false, reasonZh: copy.noPlanetaryHour };
  const sharedTemp = PLANET_TEMPERAMENT_ELEMENT[hourRuler]?.find((el) => PLANET_TEMPERAMENT_ELEMENT[ascLord]?.includes(el));
  const ascElement = SIGN_ELEMENT[ascSign];
  const reasons = matchRules(null, [
    { when: () => hourRuler === ascLord, produce: () => `完全合根：行星时主星（${PLANET_ZH[hourRuler]}）与上升主星为同一星体` },
    { when: () => Boolean(sharedTemp), produce: () => `同性合根：行星时主星（${PLANET_ZH[hourRuler]}）与上升主星（${PLANET_ZH[ascLord]}）同属${ELEMENT_ZH[sharedTemp!]}性情` },
    { when: () => Boolean(ascElement && TRIPLICITY_RULERS[ascElement].includes(hourRuler)),
      produce: () => `三分合根：行星时主星（${PLANET_ZH[hourRuler]}）为上升星座（${SIGN_ZH[ascSign]}）三分主星之一` },
  ]);
  return { ...base, isRadical: reasons.length > 0, reasonZh: reasons[0] ??
    `未显古典合根：行星时主星（${PLANET_ZH[hourRuler] ?? hourRuler}）与上升主星（${PLANET_ZH[ascLord]}）非同星、非同性且非上升三分主` };
}

type ExactAspect = Omit<MoonAspectScanItem, 'phase' | 'aspect'> & {
  kind: 'exact_aspect';
  aspect: (typeof PTOLEMAIC_ASPECTS)[number]['name'];
};
type CarrierEvent = ExactAspect
  | { kind: 'ingress'; julianDay: number; body: ClassicalPlanet; sign: string }
  | { kind: 'station'; julianDay: number; body: ClassicalPlanet; direction: 'direct' | 'retrograde' };

export const aspectTargets = PTOLEMAIC_ASPECTS.flatMap(({ name, deg }) =>
  (deg === 0 || deg === 180 ? [deg] : [deg, -deg]).map((target) => ({ name, deg, target })));
const wrap = (angle: number) => signedDegreesDifference(angle, 0);
const JD_SECOND = 1 / 86_400;
const DIURNAL_PLANETS = new Set<ClassicalPlanet>(['sun', 'jupiter', 'saturn']);
const CAZIMI_DEG = 0.2833;
const COMBUST_DEG = 8.5;
const UNDER_BEAMS_DEG = 15;

// Secant interpolation converges rapidly for short ephemeris arcs. Keep a bracket for stations.
function eventRoot(left: number, right: number, before: number, after: number, residual: (time: number) => number, tolerance = 1e-7) {
  if (before === 0) return left;
  if (after === 0) return right;
  let lastTime = left, lastValue = before;
  let time = right, value = after;
  for (let i = 0; i < 24; i++) {
    const secant = time - value * (time - lastTime) / (value - lastValue);
    const next = secant > left && secant < right ? secant : (left + right) / 2;
    if (Math.abs(next - time) < JD_SECOND / 1000) return next;
    const nextValue = residual(next);
    if (Math.abs(nextValue) < tolerance) {
      const refined = next - nextValue * (next - time) / (nextValue - value);
      return refined >= left && refined <= right ? refined : next;
    }
    if (right - left < JD_SECOND / 200) return next;
    if (before * nextValue > 0) { left = next; before = nextValue; }
    else right = next;
    lastTime = time;
    lastValue = value;
    time = next;
    value = nextValue;
  }
  return (left + right) / 2;
}

// Conservative daily acceleration envelopes for the six apparent geocentric longitudes.
const maxAcceleration = horaryDataTables.maxAcceleration;

type MoonWindow = { events: CarrierEvent[]; start: number; end: number; exit: number | null };
const moonWindows = new WeakMap<Engine, Map<number, MoonWindow>>();

function scanMoonWindow(engine: Engine, jd: number, raw: PlanetPositions, sign: number): MoonWindow {
  const moonLon = raw.moon.lon;
  const moonAt = (time: number) => time === jd ? moonLon : engine.longitude('moon', time);
  const moonBoundary = (target: number, past: boolean) => {
    const residual = (time: number) => wrap(moonAt(time) - target);
    // Bracket on the same integer JD grid from every instant in the sign.
    const day = Math.floor(jd);
    let left = past ? day - 4 : day, before = residual(left);
    const end = past ? day + 1 : day + 5;
    for (let right = left + 1; right <= end; right++) {
      const after = residual(right);
      if (before <= 0 && after >= 0) return eventRoot(left, right, before, after, residual);
      left = right;
      before = after;
    }
    return null;
  };
  const entry = moonBoundary(sign * 30, true);
  const exit = moonBoundary((sign + 1) * 30, false);
  const start = entry ?? jd - 4, end = exit ?? jd + 4;
  const moonStart = moonAt(start), moonEnd = moonAt(end);
  const events: CarrierEvent[] = [];
  if (entry !== null) events.push({ kind: 'ingress', julianDay: entry, body: 'moon', sign: SIGNS[sign] });
  if (exit !== null) events.push({ kind: 'ingress', julianDay: exit, body: 'moon', sign: SIGNS[(sign + 1) % 12] });

  for (const body of CLASSICAL_PLANETS) {
    if (body === 'moon') continue;
    const { lon, speed } = raw[body];
    const at = (time: number) => time === jd ? lon : engine.longitude(body, time);
    const acceleration = maxAcceleration[body];
    const startOffset = start - jd, endOffset = end - jd;
    const estimatedStart = lon + speed * startOffset, estimatedEnd = lon + speed * endOffset;
    const startError = acceleration * startOffset ** 2 / 2, endError = acceleration * endOffset ** 2 / 2;
    let before: number | undefined, after: number | undefined;
    const atStart = () => before ??= at(start);
    const atEnd = () => after ??= at(end);
    const rel = (time: number) => moonAt(time) - at(time);
    const estimate = moonStart - estimatedStart;
    const estimatedArc = wrap(moonEnd - estimatedEnd - estimate);
    for (const { name, deg, target } of aspectTargets) {
      const approximate = wrap(estimate - target);
      if (approximate > startError || approximate + estimatedArc < -endError) continue;
      // The Moon gains longitude on each classical planet throughout this interval.
      const from = moonStart - atStart();
      const left = wrap(from - target), right = left + wrap(moonEnd - atEnd() - from);
      if (left > 0 || right <= 0) continue;
      const root = eventRoot(start, end, left, right, (time) => wrap(rel(time) - target));
      const exact = timestampToJulianDay(Math.round(julianDayToTimestamp(root)));
      if (exact >= end) continue;
      events.push({ kind: 'exact_aspect', julianDay: exact, other: body, aspect: name, aspectDeg: deg, orbDeg: 0 });
    }

    let station: number | undefined;
    if (body !== 'sun' && Math.abs(speed) <= acceleration * Math.max(-startOffset, endOffset)) {
      const h = 1 / 1440;
      const velocity = (time: number) => wrap(at(time + h) - at(time - h)) / (2 * h);
      const left = velocity(start), right = velocity(end);
      if (left * right <= 0 && left !== right) {
        station = eventRoot(start, end, left, right, velocity, 1e-6);
        if (station < end) events.push({ kind: 'station', julianDay: station, body, direction: right < left ? 'retrograde' : 'direct' });
      }
    }
    const scanIngress = (left: number, right: number, first: number, last: number) => {
      const fromSign = Math.floor(first / 30), toSign = Math.floor(last / 30);
      if (fromSign === toSign) return;
      const target = (fromSign + Number(wrap(last - first) > 0)) * 30;
      const time = eventRoot(left, right, wrap(first - target), wrap(last - target), (t) => wrap(at(t) - target));
      if (time < end) events.push({ kind: 'ingress', julianDay: time, body, sign: SIGNS[toSign] });
    };
    const possibleIngress =
      Math.floor(Math.min(estimatedStart - startError, estimatedEnd - endError, lon) / 30) !==
      Math.floor(Math.max(estimatedStart + startError, estimatedEnd + endError, lon) / 30);
    if (station === undefined || station === start || station === end) {
      if (possibleIngress) scanIngress(start, end, atStart(), atEnd());
    }
    else {
      const turned = at(station);
      scanIngress(start, station, atStart(), turned);
      scanIngress(station, end, turned, atEnd());
    }
  }

  events.sort((a, b) => a.julianDay - b.julianDay);
  return { events, start, end, exit };
}

export function scanHoraryMoonEvents(engine: Engine, jd: number, raw: PlanetPositions) {
  const sign = Math.floor(raw.moon.lon / 30);
  let windows = moonWindows.get(engine);
  if (!windows) moonWindows.set(engine, windows = new Map());
  let window = windows.get(sign);
  if (!window || jd < window.start || jd >= window.end) {
    window = scanMoonWindow(engine, jd, raw, sign);
    if (window.exit !== null && window.events[0]?.kind === 'ingress' && window.events[0].body === 'moon') windows.set(sign, window);
  }
  const { start, end, exit } = window;
  // The events are shared by the whole sign passage; their orbs belong to the chart.
  const events: CarrierEvent[] = [];
  const aspects: ExactAspect[] = [];
  const finalIntervalAspects: MoonAspectScanItem[] = [];
  const finalIntervalStart = exit === null ? Infinity : jd + Math.floor((exit - jd) / 0.125) * 0.125;
  let last: ExactAspect | undefined;
  let next: ExactAspect | undefined;
  const scanItem = ({ kind: _kind, ...event }: ExactAspect, phase: MoonAspectScanItem['phase']): MoonAspectScanItem =>
    ({ ...event, phase });

  for (const event of window.events) {
    if (event.kind !== 'exact_aspect') {
      events.push({ ...event });
      continue;
    }
    const orb = Math.abs(separation(raw.moon.lon, raw[event.other].lon) - event.aspectDeg);
    const aspect = { ...event, orbDeg: Number(orb.toFixed(3)) };
    events.push(aspect);
    aspects.push(aspect);
    if (aspect.julianDay <= jd) last = aspect;
    else {
      next ??= aspect;
      if (aspect.julianDay >= finalIntervalStart) finalIntervalAspects.push(scanItem(aspect, 'applying'));
    }
  }
  return {
    events, aspects, window: { start, end }, sign: SIGNS[sign], signExit: exit,
    lastAspect: last ? scanItem(last, 'separating') : null,
    nextAspectBeforeSignExit: next ? scanItem(next, 'applying') : null,
    finalIntervalAspects,
  };
}

function translationsFromEvents(
  carrier: ClassicalPlanet, events: readonly CarrierEvent[], jd: number, first: ClassicalPlanet, second: ClassicalPlanet,
  currentAspect: (planet: ClassicalPlanet) => HoraryAspectRecord | null,
): LightTransferRecord[] {
  const results: LightTransferRecord[] = [];
  let from: ExactAspect | undefined;
  for (const to of events) {
    if (to.kind !== 'exact_aspect') continue;
    const previous = from;
    from = to;
    if (!previous || previous.julianDay > jd || previous.julianDay >= to.julianDay || previous.other === to.other ||
      ![first, second].includes(previous.other) || ![first, second].includes(to.other)) continue;
    const blocked = events.some((event) => {
      if (event === previous || event === to || event.julianDay < previous.julianDay || event.julianDay > to.julianDay) return false;
      if (event.kind === 'exact_aspect') return event.other !== previous.other && event.other !== to.other;
      return event.body === carrier || event.body === previous.other || event.body === to.other;
    });
    if (blocked) continue;
    const completed = to.julianDay <= jd;
    if (!completed) {
      const separating = currentAspect(previous.other), applying = currentAspect(to.other);
      if (separating?.aspect !== previous.aspect || separating.phase !== 'separating' ||
        applying?.aspect !== to.aspect || applying.phase !== 'applying') continue;
    }
    results.push({
      kind: 'translation', carrier, planetA: previous.other, planetB: to.other, aspectA: previous.aspect, aspectB: to.aspect,
      status: completed ? 'completed' : 'ongoing',
      exactSequence: { separationJulianDay: previous.julianDay, perfectionJulianDay: to.julianDay, completed },
      descriptionZh: `${PLANET_ZH[carrier]}由${PLANET_ZH[previous.other]}出离后与${PLANET_ZH[to.other]}成相，${completed ? '已完成' : '正在传光，预计完成'}于 UTC ${new Date(julianDayToTimestamp(to.julianDay)).toISOString()}。`,
    });
  }
  return results;
}

export type PlanetPositions = Record<ClassicalPlanet, { lon: number; speed: number }>;
export function queryPairAspect(
  a: ClassicalPlanet,
  b: ClassicalPlanet,
  raw: PlanetPositions,
  orbs: Record<string, number>,
  phaseSource: PlanetPositions = raw,
): HoraryAspectRecord | null {
  if (a === b) return null;
  const distance = separation(raw[a].lon, raw[b].lon);
  let aspDef: (typeof PTOLEMAIC_ASPECTS)[number] | undefined;
  let orb = Infinity;
  for (const candidate of PTOLEMAIC_ASPECTS) {
    const difference = distance - candidate.deg;
    if (Math.abs(difference) <= (orbs[candidate.name] ?? 0) && Math.abs(difference) < Math.abs(orb)) {
      aspDef = candidate;
      orb = difference;
    }
  }
  if (!aspDef) return null;
  const { lon: lonA, speed: speedA } = phaseSource[a];
  const { lon: lonB, speed: speedB } = phaseSource[b];
  const angle = wrap(lonA - lonB);
  const phaseOrb = Math.abs(angle) - aspDef.deg;
  const closing = (phaseOrb >= 0 ? 1 : -1) * (angle >= 0 ? 1 : -1) * (speedA - speedB);
  const phase = Math.abs(phaseOrb) < 1e-9 ? 'exact' : closing < 0 ? 'applying' : 'separating';
  return {
    from: a,
    to: b,
    aspect: aspDef.name,
    aspectDeg: aspDef.deg,
    orb: Number(orb.toFixed(3)),
    separation: Number(distance.toFixed(3)),
    phase,
  };
}

function samplePlanetLongitudes(engine: Pick<Engine, 'longitude'>, raw: PlanetPositions, jd: number) {
  const cache = new Map<ClassicalPlanet, Map<number, number>>();
  return (body: ClassicalPlanet, time: number) => {
    if (time === jd) return raw[body].lon;
    let values = cache.get(body);
    if (!values) cache.set(body, values = new Map());
    const existing = values.get(time);
    if (existing !== undefined) return existing;
    const longitude = engine.longitude(body, time);
    values.set(time, longitude);
    return longitude;
  };
}

function nearestAspectTarget(delta: number, angle: number) {
  return angle === 0 || angle === 180 || Math.abs(wrap(delta - angle)) <= Math.abs(wrap(delta + angle))
    ? angle : -angle;
}

/** Find the first exact event that resolves an applying leg. */
export function evaluateSignificatorPerfection(
  engine: Pick<Engine, 'longitude'>, raw: PlanetPositions, jd: number, aspect: HoraryAspectRecord,
  otherCollectionLeg?: ClassicalPlanet,
  at = samplePlanetLongitudes(engine, raw, jd),
): SignificatorPerfection | null {
  if (aspect.phase !== 'applying') return null;
  const { from, to } = aspect;
  const deltaAt = (time: number) => at(from, time) - at(to, time);
  const initialDelta = deltaAt(jd);
  const target = nearestAspectTarget(initialDelta, aspect.aspectDeg);
  const residual = cyclicResidual(deltaAt, initialDelta, target);
  const closingSide = Math.sign(residual(jd));
  const recipient = -closingSide * raw[from].speed >= closingSide * raw[to].speed ? to : from;
  const velocities = (body: ClassicalPlanet, time: number) => {
    const step = 1 / 1440;
    return wrap(at(body, time + step) - at(body, time - step)) / (2 * step);
  };
  const relativeVelocity = (time: number) => velocities(from, time) - velocities(to, time);
  const candidates = [from, to].flatMap((body) => CLASSICAL_PLANETS
    .filter((other) => other !== from && other !== to && !(body === recipient && other === otherCollectionLeg))
    .map((other) => ({ body, other, delta: raw[body].lon - raw[other].lon, speed: raw[body].speed - raw[other].speed,
      acceleration: maxAcceleration[body] + maxAcceleration[other] })));
  let before = residual(jd);
  for (let left = jd; left < jd + 120; left += 0.5) {
    const right = left + 0.5;
    const after = residual(right);
    let first: SignificatorPerfection | null = null;
    const consider = (event: SignificatorPerfection) => {
      if (!first || event.julianDay < first.julianDay) first = event;
    };
    if (before * after <= 0) {
      consider({ status: 'perfects', julianDay: eventRoot(left, right, before, after, residual) });
    }
    for (const body of [from, to]) {
      const start = at(body, left), end = at(body, right);
      const sign = zodiacSignIndex(start);
      if (sign === zodiacSignIndex(end)) continue;
      const boundary = (sign + Number(wrap(end - start) > 0)) * 30;
      const atBoundary = (time: number) => wrap(at(body, time) - boundary);
      consider({ status: 'sign_exit_before_perfection', blocker: body,
        julianDay: eventRoot(left, right, wrap(start - boundary), wrap(end - boundary), atBoundary) });
    }

    // Check a possible reversal even if both grid points remain on the same side
    // of the exact aspect. An extremum can conceal two contacts within one step.
    const speedBound = (maxAcceleration[from] + maxAcceleration[to]) * (right - left);
    if (before * after > 0 && Math.abs(after - before) <= speedBound * (right - left)) {
      const startSpeed = relativeVelocity(left), endSpeed = relativeVelocity(right);
      if (closingSide * startSpeed <= 0 && closingSide * endSpeed > 0) {
        const turn = eventRoot(left, right, startSpeed, endSpeed, relativeVelocity, 1e-6);
        const atTurn = residual(turn);
        if (before * atTurn <= 0) {
          consider({ status: 'perfects', julianDay: eventRoot(left, turn, before, atTurn, residual) });
        } else {
          const changeFrom = velocities(from, right) - velocities(from, left);
          const changeTo = velocities(to, right) - velocities(to, left);
          const moving = closingSide * changeFrom >= -closingSide * changeTo ? from : to;
          const speedAt = (time: number) => velocities(moving, time);
          // Relative motion can reverse before the planet's own station.
          const stationStart = Math.max(jd, turn - 7), stationEnd = turn + 7;
          const a = speedAt(stationStart), b = speedAt(stationEnd);
          consider({ status: 'refranation', blocker: moving, julianDay: turn,
            stationJulianDay: a * b < 0 ? eventRoot(stationStart, stationEnd, a, b, speedAt, 1e-6) : null });
        }
      }
    }
    for (const { body, other, delta, speed, acceleration } of candidates) {
      const endDays = right - jd;
      const drift = speed * (left - jd);
      const margin = acceleration * endDays ** 2 / 2 + Math.abs(speed) * (right - left);
      if (!aspectTargets.some(({ target }) => Math.abs(wrap(delta + drift - target)) <= margin)) continue;
      const relative = (time: number) => at(body, time) - at(other, time);
      const start = relative(left), end = relative(right);
      const motion = wrap(end - start);
      if (motion === 0) continue;
      for (const contact of aspectTargets) {
        const a = wrap(start - contact.target), b = a + motion;
        if (a * b > 0 || (a === 0 && left === jd)) continue;
        const exact = eventRoot(left, right, a, b, (time) => wrap(relative(time) - contact.target));
        const bodyApplies = -Math.sign(a) * wrap(at(body, right) - at(body, left)) > Math.sign(a) * wrap(at(other, right) - at(other, left));
        consider({ status: body === recipient && bodyApplies ? 'frustrated' : 'prohibited',
          julianDay: exact, blocker: other, intervened: body, aspect: contact.name });
      }
    }
    if (first) return first;
    before = after;
  }
  return null;
}

/** Refine the two candidate legs, then check intervening aspects and sign changes. */
function carrierSequence(
  engine: Engine, raw: PlanetPositions, jd: number, carrier: ClassicalPlanet,
  first: HoraryAspectRecord, second: HoraryAspectRecord,
): CarrierEvent[] {
  const at = samplePlanetLongitudes(engine, raw, jd);
  const leg = (aspect: HoraryAspectRecord): ExactAspect | null => {
    const direction = aspect.phase === 'applying' ? 1 : -1;
    const sample = (t: number) => at(carrier, t) - at(aspect.to, t);
    const target = nearestAspectTarget(sample(jd), aspect.aspectDeg);
    const residual = cyclicResidual(sample, sample(jd), target);
    // A relevant sign change during either leg already interrupts the transfer.
    const carrierSign = Math.floor(raw[carrier].lon / 30);
    const otherSign = Math.floor(raw[aspect.to].lon / 30);
    let time = jd, value = residual(time);
    for (let i = 1; i <= 60; i++) {
      const next = jd + direction * i / 2;
      const after = residual(next);
      if (value * after <= 0) {
        const julianDay = direction > 0 ? eventRoot(time, next, value, after, residual)
          : eventRoot(next, time, after, value, residual);
        return { kind: 'exact_aspect', julianDay, other: aspect.to, aspect: aspect.aspect as ExactAspect['aspect'], aspectDeg: aspect.aspectDeg, orbDeg: Math.abs(aspect.orb) };
      }
      if (Math.abs(after) >= Math.abs(value) ||
          Math.floor(at(carrier, next) / 30) !== carrierSign || Math.floor(at(aspect.to, next) / 30) !== otherSign) break;
      time = next;
      value = after;
    }
    return null;
  };
  const eventA = leg(first);
  if (!eventA) return [];
  const eventB = leg(second);
  if (!eventB) return [];
  const [from, to] = eventA.julianDay <= eventB.julianDay ? [eventA, eventB] : [eventB, eventA];
  const relevant = [carrier, from.other, to.other];
  const otherTargets = CLASSICAL_PLANETS.filter((body) => !relevant.includes(body)).flatMap((body) => {
    const delta = raw[carrier].lon - raw[body].lon;
    const speed = raw[carrier].speed - raw[body].speed;
    const left = from.julianDay - jd, right = to.julianDay - jd;
    const error = (maxAcceleration[carrier] + maxAcceleration[body]) * Math.max(left ** 2, right ** 2) / 2;
    const estimatedStart = speed * left, estimatedEnd = speed * right;
    const min = Math.min(estimatedStart, estimatedEnd) - error;
    const max = Math.max(estimatedStart, estimatedEnd) + error;
    const targets = aspectTargets.filter(({ target }) => {
      const distance = wrap(target - delta);
      return (min <= distance && distance <= max) || (min <= distance + 360 && distance + 360 <= max) ||
        (min <= distance - 360 && distance - 360 <= max);
    });
    return targets.length ? [{ body, targets }] : [];
  });
  for (let left = from.julianDay; left < to.julianDay;) {
    const right = Math.min(left + 0.5, to.julianDay);
    for (const body of relevant) {
      if (Math.floor(at(body, left) / 30) !== Math.floor(at(body, right) / 30)) {
        return [];
      }
    }
    for (const { body, targets } of otherTargets) {
      const sample = (time: number) => at(carrier, time) - at(body, time);
      const before = sample(left), after = sample(right);
      for (const { target } of targets) {
        const a = wrap(before - target), b = a + wrap(after - before);
        if (a * b <= 0 && a !== b) return [];
      }
    }
    left = right;
  }
  return [from, to];
}

function detectLightTransfers(
  engine: Engine,
  jd: number,
  raw: PlanetPositions,
  querent: ClassicalPlanet,
  quesited: ClassicalPlanet,
  orbs: Record<string, number>,
  rulers: RulersByPlanet,
  at: ReturnType<typeof samplePlanetLongitudes>,
): LightTransferRecord[] {
  if (querent === quesited) return [];
  const results: LightTransferRecord[] = [];
  const speedA = Math.abs(raw[querent].speed);
  const speedB = Math.abs(raw[quesited].speed);

  for (const c of CLASSICAL_PLANETS) {
    if (c === querent || c === quesited) continue;
    const speedC = Math.abs(raw[c].speed);
    const aspCA = queryPairAspect(c, querent, raw, orbs);
    const aspCB = queryPairAspect(c, quesited, raw, orbs);
    if (!aspCA || !aspCB) continue;

    if (c !== 'moon' && speedC > speedA && speedC > speedB &&
      (aspCA.phase === 'separating' || aspCB.phase === 'separating')) {
      const events = carrierSequence(engine, raw, jd, c, aspCA, aspCB);
      results.push(...translationsFromEvents(c, events, jd, querent, quesited, (body) => body === querent ? aspCA : aspCB));
    }

    if (speedC < speedA && speedC < speedB && aspCA.phase === 'applying' && aspCB.phase === 'applying') {
      let collectionEvidence: LightTransferRecord['collectionEvidence'];
      const weight = CHALDEAN_PLANET_ORDER.indexOf(c);
      if (weight >= Math.min(CHALDEAN_PLANET_ORDER.indexOf(querent), CHALDEAN_PLANET_ORDER.indexOf(quesited))) continue;
      const receptionA = evaluateReceptionBetween(querent, c, rulers);
      const receptionB = evaluateReceptionBetween(quesited, c, rulers);
      if (!receptionA || !receptionB) continue;
      const first = evaluateSignificatorPerfection(engine, raw, jd, aspCA, quesited, at);
      if (first?.status !== 'perfects') continue;
      const second = evaluateSignificatorPerfection(engine, raw, jd, aspCB, querent, at);
      if (second?.status !== 'perfects') continue;
      collectionEvidence = { planetAJulianDay: first.julianDay, planetBJulianDay: second.julianDay, receptions: [receptionA, receptionB] };
      results.push({
        kind: 'collection',
        ...(collectionEvidence ? { collectionEvidence } : {}),
        carrier: c,
        planetA: querent,
        planetB: quesited,
        aspectA: aspCA.aspect,
        aspectB: aspCB.aspect,
        descriptionZh: `光线收集：${PLANET_ZH[querent]}（${ASPECT_NAME_ZH[aspCA.aspect] ?? aspCA.aspect}）与 ${PLANET_ZH[quesited]}（${ASPECT_NAME_ZH[aspCB.aspect] ?? aspCB.aspect}）均入相重星 ${PLANET_ZH[c]}`,
      });
    }
  }
  return results;
}

type Rulers = ReturnType<typeof classicalRulersAt>;
type RulersByPlanet = Record<ClassicalPlanet, Rulers>;

const receptionDignities = copy.receptionDignities as Record<ReceptionDetail['dignitiesHeld'][number], Exclude<keyof Rulers, 'detriment' | 'fall'>>;
const heldDignities = Object.keys(receptionDignities) as Array<keyof typeof receptionDignities>;
const dignityZhMap = horaryDataTables.dignityZhMap;
const { weights } = CLASSICAL_DIGNITY_SCORING;

function horaryDignityScore(planet: ClassicalPlanet, rulers: Rulers) {
  const points = (kind: keyof Rulers) => rulers[kind] === planet ? weights[kind] : 0;
  const rulership = points('domicile'), exaltation = points('exaltation');
  const triplicity = points('triplicity'), term = points('term'), face = points('face');
  const detriment = points('detriment'), fall = points('fall');
  const positive = rulership + exaltation + triplicity + term + face;
  const peregrine = positive === 0;
  return {
    rulership, exaltation, triplicity, term, face, detriment, fall,
    total: positive + detriment + fall + (peregrine ? weights.peregrine : 0),
    peregrine,
  };
}

function evaluateReceptionBetween(from: ClassicalPlanet, to: ClassicalPlanet, rulers: RulersByPlanet): ReceptionDetail | null {
  if (from === to) return null;
  const held = heldDignities.filter((kind) => rulers[from][receptionDignities[kind]] === to);
  if (!held.length) return null;
  const weight = held.reduce((total, kind) => total + weights[receptionDignities[kind]], 0);
  return {
    from,
    to,
    dignitiesHeld: held,
    totalWeight: weight,
    isMajorReception: held.includes('rulership') || held.includes('exaltation'),
    descriptionZh: `${PLANET_ZH[from]} 落于 ${PLANET_ZH[to]} 的 ${held.map((h) => dignityZhMap[h]).join(' + ')}（${PLANET_ZH[to]} 接纳 ${PLANET_ZH[from]}）`,
  };
}

type Input = z.infer<typeof horaryInput>;

export interface HoraryCalculationSource {
  divinationTime: string;
  horary: CivilTimeZoneInput & {
    latitude: number;
    longitude: number;
    quesitedHouse: number;
    houseSystem: HoraryHouseSystem;
    aspectOrbs?: Partial<Record<keyof typeof DEFAULT_HORARY_ORBS, number>>;
  };
}

const recentPlanetaryHours = new Map<string, NonNullable<ReturnType<typeof solarPlanetaryHour>>>();

function planetaryHourAt(engine: Engine, jd: number, latitude: number, longitude: number, zone: CivilTimeZoneInput) {
  const key = JSON.stringify([latitude, longitude, zone.timeZoneId, zone.timezone]);
  const previous = recentPlanetaryHours.get(key);
  // Defer boundary instants to the solar calculation because its phase input
  // and returned endpoints each involve independent floating-point rounding.
  const tolerance = 1e-8;
  if (previous && jd > previous.start + tolerance && jd < previous.end - tolerance) return previous;
  const result = solarPlanetaryHour(engine, jd, latitude, longitude, zone);
  if (result) {
    if (!previous && recentPlanetaryHours.size >= 32) recentPlanetaryHours.delete(recentPlanetaryHours.keys().next().value!);
    recentPlanetaryHours.set(key, result);
  }
  return result;
}

export function calculateHoraryData(input: HoraryCalculationSource) {
  return calculateHoraryChart(input).chart;
}

export function calculateHoraryChart(input: HoraryCalculationSource) {
  const lat = input.horary.latitude;
  const lon = input.horary.longitude;
  const quesitedHouse = input.horary.quesitedHouse;
  const houseSystem = input.horary.houseSystem;

  const d = new Date(Date.parse(input.divinationTime));
  if (Number.isNaN(d.getTime())) throw new Error('无效的卜卦时间。');
  const jdUt = timestampToJulianDay(d.getTime());
  const engine = embeddedEphemeris;
  const degenerate = hasDegenerateAxes(lat);
  const axes = degenerate ? null : angles(engine.data, jdUt, lat, lon);
  const degrees = (rad: number) => normalizeDegrees(rad / DEG, 360);
  const ascLon = axes ? degrees(axes[0]) : null;
  const houses = axes && ascLon !== null ? (() => {
    const [asc, , armc, eps] = axes;
    const requestedCusps = houseSystem === 'whole_sign' ? wholeSignCusps(ascLon)
      : (houseSystem === 'regiomontanus' ? housesRegiomontanus(armc, lat * DEG, eps)
      : houseSystem === 'alcabitius' ? housesAlcabitius(armc, lat * DEG, eps) : housesWholeSign(asc)).map(degrees);
    return resolveHouseCusps(requestedCusps, ascLon, houseSystem);
  })() : null;
  const cusps = houses?.cusps ?? [];
  const rawMc = axes ? degrees(axes[1]) : null;
  const meridian = rawMc !== null && houses ? meridianAxes(rawMc, cusps, houses.houseSystem) : null;
  const mcLon = meridian?.mc ?? rawMc;
  const jde = jdTT(jdUt), beforeJde = jdTT(jdUt - 0.25), afterJde = jdTT(jdUt + 0.25);
  // Reuse the same three TT frames for the classical planets, with Caelus' half-day speed stencil.
  const raw = {} as Record<ClassicalPlanet, { lon: number; lat: number; speed: number; retrograde: boolean }>;
  for (const body of CLASSICAL_PLANETS) {
    const [longitude, latitude] = engine.ecliptic(body, jde);
    const before = engine.ecliptic(body, beforeJde)[0] / DEG;
    const after = engine.ecliptic(body, afterJde)[0] / DEG;
    const speed = signedDegreesDifference(after, before) / 0.5;
    raw[body] = { lon: longitude / DEG, lat: latitude / DEG, speed, retrograde: speed < 0 };
  }
  const dayFlag = azAlt(engine.data, raw.sun.lon, raw.sun.lat, jdUt, lat, lon)[1] > 0;
  const sect: 'day' | 'night' = dayFlag ? 'day' : 'night';

  const axisPosition = (lon: number | null) => {
    if (lon === null) return null;
    const { sign, signDeg } = signFromLon(lon);
    const signZh = SIGN_ZH[sign] ?? sign;
    return { lon: Number(lon.toFixed(4)), sign, signZh, signDeg: Number(signDeg.toFixed(4)), formattedDeg: formatSignDeg(signZh, signDeg) };
  };
  const ascRaw = ascLon === null ? null : signFromLon(ascLon);
  const asc = axisPosition(ascLon);
  const ascLord = ascRaw ? getClassicalSignRulerByIndex(ascRaw.signIndex) : null;
  const quesitedSignIndex = houses && ascRaw
    ? houses.houseSystem === 'whole_sign'
      ? (cusps[0] / 30 + quesitedHouse - 1) % 12
      : signFromLon(cusps[quesitedHouse - 1]).signIndex
    : null;
  const quesitedLord = quesitedSignIndex === null ? null : getClassicalSignRulerByIndex(quesitedSignIndex);

  const planets = {} as Record<ClassicalPlanet, PlanetHoraryStatus>;
  const rulers = {} as RulersByPlanet;
  for (const p of CLASSICAL_PLANETS) {
    const body = raw[p];
    const house = houses ? houseAt(body.lon, cusps) : null;
    const sInfo = signFromLon(body.lon);
    const sZh = SIGN_ZH[sInfo.sign] ?? sInfo.sign;
    rulers[p] = classicalRulersAt(body.lon, dayFlag);
    const dScore = horaryDignityScore(p, rulers[p]);
    const basicDignities = [
      dScore.rulership ? 'domicile' : null, dScore.exaltation ? 'exaltation' : null,
      dScore.detriment ? 'detriment' : null, dScore.fall ? 'fall' : null,
    ].filter((kind): kind is string => kind !== null);
    const sunDistance = separation(body.lon, raw.sun.lon);
    const solarCond = sunDistance <= CAZIMI_DEG ? 'cazimi' : sunDistance <= COMBUST_DEG ? 'combust'
      : sunDistance <= UNDER_BEAMS_DEG ? 'under_beams' : null;
    const sectMatched = p !== 'mercury' && DIURNAL_PLANETS.has(p) === dayFlag;

    planets[p] = {
      planet: p,
      nameZh: PLANET_ZH[p],
      lon: Number(body.lon.toFixed(4)),
      sign: sInfo.sign,
      signZh: sZh,
      signIndex: sInfo.signIndex,
      signDeg: Number(sInfo.signDeg.toFixed(4)),
      formattedDeg: formatSignDeg(sZh, sInfo.signDeg),
      house,
      angularity: house === null ? null : angularity(house),
      speed: Number(body.speed.toFixed(5)),
      retrograde: body.retrograde,
      solarCondition: p === 'sun' ? null : solarCond,
      inSect: sectMatched,
      viaCombusta: isViaCombusta(body.lon),
      dignities: basicDignities,
      dignityBreakdown: dScore,
    };
  }

  // Resolve planetary-hour weekday from the observation site's explicit civil zone
  // or mean solar longitude, independent of the caller's ISO offset formatting.
  const zone = { timeZoneId: input.horary.timeZoneId, timezone: input.horary.timezone };
  const pHour = degenerate ? null : planetaryHourAt(engine, jdUt, lat, lon, zone);
  const radicality = ascLord && asc ? evaluateRadicality(
    pHour?.ruler ?? null,
    pHour?.dayRuler ?? null,
    pHour?.kind ?? null,
    ascLord,
    asc.sign,
  ) : { isRadical: false, hourRuler: null, dayRuler: null, hourKind: null, ascLord: null, reasonZh: polarAxisDegeneracy };

  const lunar = scanHoraryMoonEvents(engine, jdUt, raw);
  const moonFlow = { lastAspect: lunar.lastAspect, nextAspectBeforeSignExit: lunar.nextAspectBeforeSignExit };
  const isVoid = !lunar.nextAspectBeforeSignExit;

  const degree = ascRaw?.signDeg;
  const viaCombusta = ascLon !== null && isViaCombusta(ascLon);
  const strictureInputs: Record<StrictureItem['code'], [boolean, StrictureItem['severity'], string]> = {
    degenerate_axes: [degenerate, 'warning', polarAxisDegeneracy],
    asc_early: [degree !== undefined && degree < 3, 'warning', `上升点仅 ${degree?.toFixed(2)}°（< 3°）：问事时机过早、变数未熟`],
    asc_late: [degree !== undefined && degree > 27, 'warning', `上升点达 ${degree?.toFixed(2)}°（> 27°）：大局已定或错失最佳介入时机`],
    saturn_h1: [planets.saturn.house === 1, 'caution', horaryDataTables.strictures.saturn_h1],
    saturn_h7: [planets.saturn.house === 7, 'warning', horaryDataTables.strictures.saturn_h7],
    via_combusta_moon: [planets.moon.viaCombusta, 'warning', `月亮落燃烧之路（${planets.moon.formattedDeg}，天秤15°~天蝎15°）：情绪波动与局势动荡`],
    via_combusta_asc: [viaCombusta, 'caution', `上升点落燃烧之路（${asc?.formattedDeg}）`],
    moon_voc: [isVoid, 'warning', `月亮空亡（Void of Course，离开${planets.moon.signZh}前无正相位入相）：事态多维持现状`],
    not_radical: [!radicality.isRadical && Boolean(pHour), 'caution', radicality.reasonZh],
  };
  const strictures = (Object.keys(strictureInputs) as StrictureItem['code'][]).flatMap((code) => {
    const [applies, severity, messageZh] = strictureInputs[code];
    return applies ? [{ code, severity, messageZh }] : [];
  });

  const orbs = { ...DEFAULT_HORARY_ORBS, ...input.horary.aspectOrbs };
  const pairAspect = (first: ClassicalPlanet | null, second: ClassicalPlanet | null) =>
    first && second ? queryPairAspect(first, second, raw, orbs, raw) : null;
  const at = samplePlanetLongitudes(engine, raw, jdUt);
  const withPerfection = (aspect: HoraryAspectRecord | null) =>
    aspect?.phase === 'applying'
      ? { ...aspect, perfection: evaluateSignificatorPerfection(engine, raw, jdUt, aspect, undefined, at) } : aspect;
  const significatorAspects = {
    querentToQuesited: withPerfection(pairAspect(ascLord, quesitedLord)),
    moonToQuesited: withPerfection(pairAspect('moon', quesitedLord)),
    moonToQuerent: withPerfection(pairAspect('moon', ascLord)),
  };
  const transfers = (first: ClassicalPlanet, second: ClassicalPlanet) =>
    detectLightTransfers(engine, jdUt, raw, first, second, orbs, rulers, at);

  const lightTransfers = ascLord && quesitedLord ? [
    ...(ascLord !== quesitedLord && ascLord !== 'moon' && quesitedLord !== 'moon'
      ? translationsFromEvents('moon', lunar.events, jdUt, ascLord, quesitedLord, (body) => pairAspect('moon', body))
      : []),
    ...transfers(ascLord, quesitedLord),
    ...(ascLord !== 'moon' && quesitedLord !== 'moon'
      ? transfers('moon', quesitedLord)
      : []),
  ] : [];

  const receptions: ReceptionDetail[] = [];
  const mutualReceptions: MutualReceptionResult[] = [];
  const keyPlanets = [...new Set([ascLord, 'moon' as const, quesitedLord])].filter((p) => p !== null);

  const mirrorOrb = 1;
  const mirrorContacts = (axis: number) => keyPlanets.flatMap((target, index) =>
    keyPlanets.slice(index + 1).flatMap((source) => {
      const longitude = normDeg(axis - raw[source].lon);
      const deviation = separation(raw[target].lon, longitude);
      return deviation <= mirrorOrb ? [{ source, target, longitude, deviation, allowedOrb: mirrorOrb }] : [];
    }));
  const significatorAntiscia = {
    antiscia: mirrorContacts(180),
    contraAntiscia: mirrorContacts(0),
  };

  const mutualFor = (a: ClassicalPlanet, b: ClassicalPlanet, outer: boolean) => {
    const rAB = evaluateReceptionBetween(a, b, rulers), rBA = evaluateReceptionBetween(b, a, rulers);
    if (!outer) {
      if (rAB) receptions.push(rAB);
      if (rBA) receptions.push(rBA);
    }
    if (!rAB || !rBA || !(rAB.isMajorReception || rBA.isMajorReception)) return;
    const bothMajor = rAB.isMajorReception && rBA.isMajorReception;
    if (outer && !bothMajor) return;
    mutualReceptions.push({
      planetA: a, planetB: b, type: bothMajor ? 'major_mutual' : 'mixed_mutual', aInB: rAB, bInA: rBA,
      descriptionZh: outer
        ? `外围庙/旺互容：${PLANET_ZH[a]} 与 ${PLANET_ZH[b]} 互相拥有主要主权`
        : `${bothMajor ? '强互容（庙/旺互容）' : '混合互容'}：${PLANET_ZH[a]} 与 ${PLANET_ZH[b]} 互相接纳`,
    });
  };
  keyPlanets.forEach((a, i) => keyPlanets.slice(i + 1).forEach((b) => mutualFor(a, b, false)));
  CLASSICAL_PLANETS.forEach((a, i) => CLASSICAL_PLANETS.slice(i + 1).forEach((b) => {
    if (!mutualReceptions.some(({ planetA, planetB }) => (planetA === a && planetB === b) || (planetA === b && planetB === a))) {
      mutualFor(a, b, true);
    }
  }));

  const chart = {
    input,
    planetaryHourWeekdayBasis: 'civil-sunrise' as const,
    utcIso: d.toISOString(),
    jdUt,
    location: { lat, lon },
    houseSystemRequested: houseSystem,
    houseSystem: houses?.houseSystem ?? null,
    ...(houses?.fallbackReason ? { houseSystemFallbackReason: houses.fallbackReason } : {}),
    ...(meridian?.rawMeridian ? { rawMeridian: meridian.rawMeridian, ic: { lon: Number(meridian.ic.toFixed(4)) } } : {}),
    ...(degenerate ? { axisStatus: 'degenerate' as const, axisDegeneracyReason: polarAxisDegeneracy } : {}),
    sect,
    asc: asc && { ...asc, viaCombusta, lord: ascLord },
    mc: axisPosition(mcLon),
    cusps: cusps.map((c) => Number(c.toFixed(4))),
    quesitedHouse,
    quesitedHouseLabelZh: HOUSE_TOPIC_ZH[quesitedHouse] ?? `第${quesitedHouse}宫`,
    querentLord: ascLord,
    quesitedLord,
    sameSignificatorFallbackToMoon: ascLord !== null && ascLord === quesitedLord,
    planetaryHour: pHour
      ? { ruler: String(pHour.ruler), kind: String(pHour.kind), hour: Number(pHour.hour), dayRuler: String(pHour.dayRuler), start: pHour.start, end: pHour.end }
      : null,
    radicality,
    strictures,
    isChartFitForJudgment: !strictures.some((s) => s.severity === 'warning'),
    voidOfCourse: { isVoid, sign: lunar.sign, signExit: lunar.signExit, nextAspect: lunar.nextAspectBeforeSignExit?.julianDay ?? null,
      ...(lunar.finalIntervalAspects.length ? { finalIntervalAspects: lunar.finalIntervalAspects } : {}) },
    moonEvents: lunar.events,
    moonEventWindow: lunar.window,
    moonFlow,
    planets,
    significatorAspects,
    ...(significatorAntiscia ? { significatorAntiscia } : {}),
    lightTransfers,
    receptions,
    mutualReceptions,
    limitations: [...horaryDataTables.limitations],
  };
  return { chart };
}

export type HoraryData = ReturnType<typeof calculateHoraryData>;

function normalizeHorarySource(input: Input, now: string): HoraryCalculationSource {
  return {
    divinationTime: input.divinationTime ?? now,
    horary: {
      latitude: input.horary?.latitude ?? 39.9042,
      longitude: input.horary?.longitude ?? 116.4074,
      ...(input.horary?.timezone === undefined ? {} : { timezone: input.horary.timezone }),
      ...(input.horary?.timeZoneId === undefined ? {} : { timeZoneId: input.horary.timeZoneId }),
      quesitedHouse: input.horary?.quesitedHouse ?? 7,
      houseSystem: input.horary?.houseSystem ?? 'regiomontanus',
    },
  };
}

const HOUSE_SYSTEM_ZH: Record<HoraryHouseSystem, string> = horaryDataTables.HOUSE_SYSTEM_ZH as Record<HoraryHouseSystem, string>;

const ANGULARITY_ZH: Record<string, string> = horaryDataTables.ANGULARITY_ZH;

const PHASE_ZH: Record<string, string> = horaryDataTables.PHASE_ZH;

type RenderableHoraryMoonItem = Omit<MoonAspectScanItem, 'julianDay'> & { julianDay?: number };
export type RenderableHoraryData = Omit<
  HoraryData,
  'planetaryHourWeekdayBasis' | 'houseSystemRequested' | 'moonEvents' | 'moonEventWindow' | 'moonFlow'
> & {
  moonFlow: {
    lastAspect: RenderableHoraryMoonItem | null;
    nextAspectBeforeSignExit: RenderableHoraryMoonItem | null;
  };
};

export function renderHoraryPrompt(data: RenderableHoraryData, question: string, options?: Input['prompt']) {
  const fmtMoonItem = (m: RenderableHoraryMoonItem | null) =>
    !m
      ? '无'
      : typeof m.julianDay === 'number' && Number.isFinite(m.julianDay)
        ? `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（起盘距正相 ${m.orbDeg}°，成相 UTC ${jdToUtcIso(m.julianDay)}）`
        : `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（容许度 ${m.orbDeg}°）`;
  const perfectionLabels = copy.perfectionLabels;
  const fmtAsp = (a: HoraryAspectRecord | null, label: string) =>
    a
      ? `- ${label}：${PLANET_ZH[a.from]} ${ASPECT_NAME_ZH[a.aspect] ?? a.aspect} ${PLANET_ZH[a.to]} ｜ 状态=${PHASE_ZH[a.phase] ?? a.phase} ｜ 容许度=${a.orb}°${a.perfection ? ` ｜ ${perfectionLabels[a.perfection.status]} UTC ${jdToUtcIso(a.perfection.julianDay)}${'blocker' in a.perfection ? `（${PLANET_ZH[a.perfection.blocker]}）` : ''}` : ''}`
      : `- ${label}：无容许度内托勒密相位`;

  const planetLines = CLASSICAL_PLANETS.map((p) => {
    const st = data.planets[p];
    const flags: string[] = [];
    if (st.retrograde) flags.push('逆行℞');
    if (st.solarCondition) flags.push(st.solarCondition === 'cazimi' ? '日心' : st.solarCondition === 'combust' ? '焦伤' : '日光掩蔽');
    if (st.viaCombusta) flags.push('燃烧之路');
    flags.push(st.inSect ? '得时' : '失时');
    if (st.dignityBreakdown.peregrine) flags.push('游走');
    return `- ${st.nameZh}：${st.formattedDeg} ｜ ${st.house && st.angularity ? `第${st.house}宫(${ANGULARITY_ZH[st.angularity] ?? st.angularity})` : '宫位退化'} ｜ 尊贵分=${st.dignityBreakdown.total} (庙${st.dignityBreakdown.rulership}/旺${st.dignityBreakdown.exaltation}/三${st.dignityBreakdown.triplicity}/界${st.dignityBreakdown.term}/面${st.dignityBreakdown.face}/陷${st.dignityBreakdown.detriment + st.dignityBreakdown.fall}) ｜ ${flags.join('，')}`;
  }).join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, HORARY_SCHOOL_LABELS, copy.school);
  const digestLines = buildMethodSituationDigest('horary', data, question);

  const mirrors = data.significatorAntiscia;
  const mirrorLines = mirrors ? Object.entries(copy.mirrors).flatMap(([key, label]) =>
    mirrors[key as keyof typeof copy.mirrors].map(({ source, target, deviation }) =>
      `- ${label}：${PLANET_ZH[source]} → ${PLANET_ZH[target]}，偏差 ${deviation.toFixed(4)}°。`)) : [];

  const text = formatSections([
    { lines: [`【古典卜卦占星（William Lilly 体系）】\n起卦 UTC ${data.utcIso}；坐标 (${data.location.lat}, ${data.location.lon})；${data.houseSystem ? `${HOUSE_SYSTEM_ZH[data.houseSystem] ?? data.houseSystem}宫位制` : polarAxisDegeneracy}；${data.sect === 'day' ? '日生盘' : '夜生盘'}。\n- 上升点：${data.asc?.formattedDeg ?? '退化'}（1宫主：${data.querentLord ? PLANET_ZH[data.querentLord] : '无'}）｜ 中天：${data.mc?.formattedDeg ?? '退化'}\n- 事体宫位：${data.quesitedHouseLabelZh}（事体主：${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'}${data.sameSignificatorFallbackToMoon ? '；同主星由月亮代领问卜者' : ''}）\n- 合根性：${data.radicality.reasonZh}`] },
    { lines: [data.houseSystemFallbackReason] },
    { title: '局势要点', lines: digestLines },
    { title: '审盘警示与月亮动向', lines: [
      ...(data.strictures.length ? bulletList(data.strictures.map(({ severity, messageZh }) => `[${severity === 'warning' ? '高警' : '提示'}] ${messageZh}`)) : ['- 盘面清澈有效。']),
      `- 月亮：${data.planets.moon.formattedDeg}${data.planets.moon.house ? `（第${data.planets.moon.house}宫）` : ''}｜ 空亡：${data.voidOfCourse.isVoid ? '是' : '否'}`,
      ...kvLines([['- 月亮上一出离相位', fmtMoonItem(data.moonFlow.lastAspect)],
        ['- 月亮下一入相位', fmtMoonItem(data.moonFlow.nextAspectBeforeSignExit)]]),
    ] },
    { title: '征象星成事与互容接纳', lines: [
      fmtAsp(data.significatorAspects.querentToQuesited, '1宫主 ↔ 事体主'),
      fmtAsp(data.significatorAspects.moonToQuesited, '月亮 ↔ 事体主'),
      fmtAsp(data.significatorAspects.moonToQuerent, '月亮 ↔ 1宫主'),
      ...kvLines([
        ['- 光线传递/收集', data.lightTransfers.map(({ descriptionZh }) => descriptionZh).join('；')],
        ['- 互容', data.mutualReceptions.map(({ descriptionZh }) => descriptionZh).join('；')],
        ['- 单向接纳', data.receptions.map(({ descriptionZh }) => descriptionZh).join('；')],
      ]),
    ] },
    { title: 'Lilly 映点与反映点', lines: mirrorLines },
    { title: '古典七星明细', lines: [planetLines] },
    { lines: [schoolSection] },
    { lines: [formatHoraryClassics(options?.includeClassics)] },
    { title: '任务', lines: [copy.task] },
    { title: '限制', lines: data.limitations },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}

export async function horary(input: Input, now = new Date().toISOString()) {
  const source = normalizeHorarySource(input, now);
  const data = calculateHoraryData(source);
  return {
    data,
    summary: {
      title: `卜卦占星 · ${data.quesitedHouseLabelZh.split('（')[0]}`,
      lines: [
        `1宫主 ${data.querentLord ? PLANET_ZH[data.querentLord] : '无'} vs 事体主 ${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'} · ${data.voidOfCourse.isVoid ? '月亮空亡' : '月亮有传相'}`,
        data.strictures.length ? `审盘提示 ${data.strictures.length} 项 · ${data.asc?.formattedDeg ?? '退化'}` : `盘面有效 · ${data.asc?.formattedDeg ?? '退化'}`,
      ],
    },
    prompt: renderHoraryPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedHorary(
  data: unknown,
  input: Input,
  now = new Date().toISOString(),
) {
  const saved = (data && typeof data === 'object' ? data : undefined) as Partial<HoraryData> | undefined;
  const source = normalizeHorarySource(input, now);
  if (!sameJsonValue(saved?.input, source)) throw new Error('卜卦盘面与保存的起卦时刻资料不一致。');
  const expected = calculateHoraryData(source);
  if (!sameJsonValue(data, expected, 1e-9)) throw new Error('卜卦盘面与保存的起卦时刻资料不一致。');
  return renderHoraryPrompt(expected, input.question, input.prompt);
}
