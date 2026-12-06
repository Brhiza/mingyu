import copy from '../astrology/data/horary-interpretation.json';
import horaryDataTables from '../astrology/horary-tables.json';
import type { Engine } from 'caelus';
import { normalizeDegrees, normalizeLongitude as normDeg, shortestArcDegrees as separation, signedDegreesDifference, zodiacSignIndex } from '../astronomy/circle-math';
import { julianDayToTimestamp, timestampToJulianDay } from '../astronomy/ephemeris';
import {
  CHALDEAN_PLANET_ORDER, CLASSICAL_PLANETS, TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH, WESTERN_SIGNS as SIGNS, WESTERN_SIGNS_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import { CLASSICAL_DIGNITY_SCORING, classicalRulersAt } from '../astrology/dignities';
import { cyclicResidual } from '../astronomy/root-finder';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { solarPlanetaryHour } from '../astrology/planetary-hour';
import { matchRules } from '../shared/declarative';

export type HoraryHouseSystem = 'regiomontanus' | 'alcabitius' | 'whole_sign';
export type ZodiacElement = 'fire' | 'earth' | 'air' | 'water';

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

export const SIGNS_ORDER = SIGNS.map((sign) => sign.toLowerCase());
export const SIGN_ZH = Object.fromEntries(SIGNS_ORDER.map((sign, index) => [sign, `${WESTERN_SIGNS_ZH[index]}座`]));
const SIGN_ELEMENT: Record<string, ZodiacElement> = horaryDataTables.SIGN_ELEMENT as Record<string, ZodiacElement>;
const PLANET_TEMPERAMENT_ELEMENT: Record<ClassicalPlanet, ZodiacElement[]> = horaryDataTables.PLANET_TEMPERAMENT_ELEMENT as Record<ClassicalPlanet, ZodiacElement[]>;
const TRIPLICITY_RULERS: Record<ZodiacElement, readonly ClassicalPlanet[]> = horaryDataTables.TRIPLICITY_RULERS as Record<ZodiacElement, readonly ClassicalPlanet[]>;
export const HOUSE_TOPIC_ZH: Record<number, string> = horaryDataTables.HOUSE_TOPIC_ZH;
export const DEFAULT_HORARY_ORBS = horaryDataTables.DEFAULT_HORARY_ORBS;
export const PTOLEMAIC_ASPECTS = horaryDataTables.PTOLEMAIC_ASPECTS as readonly { name: 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition'; deg: 0 | 60 | 90 | 120 | 180 }[];
export const ASPECT_NAME_ZH: Record<string, string> = horaryDataTables.ASPECT_NAME_ZH;

export function signFromLon(lon: number) {
  const n = normDeg(lon);
  const idx = zodiacSignIndex(n);
  return { sign: SIGNS_ORDER[idx]!, signIndex: idx, signDeg: n - idx * 30 };
}

export function formatSignDeg(signZh: string, signDeg: number): string {
  const d = Math.floor(signDeg);
  const m = Math.round((signDeg - d) * 60);
  const adjD = m === 60 ? d + 1 : d;
  const adjM = m === 60 ? 0 : m;
  return `${signZh} ${adjD}°${String(adjM).padStart(2, '0')}'`;
}

export function isViaCombusta(lon: number): boolean {
  const n = normDeg(lon);
  return n >= 195 && n <= 225;
}

export function getClassicalSignRulerByIndex(signIndex: number): ClassicalPlanet {
  return TRADITIONAL_RULER_BY_SIGN[normalizeDegrees(signIndex, 12)];
}

const ELEMENT_ZH: Record<ZodiacElement, string> = horaryDataTables.ELEMENT_ZH as Record<ZodiacElement, string>;

export function evaluateRadicality(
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
export const DIURNAL_PLANETS = new Set<ClassicalPlanet>(['sun', 'jupiter', 'saturn']);
export const CAZIMI_DEG = 0.2833;
export const COMBUST_DEG = 8.5;
export const UNDER_BEAMS_DEG = 17;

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

const maxAcceleration = horaryDataTables.maxAcceleration;
type MoonWindow = { events: CarrierEvent[]; start: number; end: number; exit: number | null };
const moonWindows = new WeakMap<Engine, Map<number, MoonWindow>>();

function scanMoonWindow(engine: Engine, jd: number, raw: PlanetPositions, sign: number): MoonWindow {
  const moonLon = raw.moon.lon;
  const moonAt = (time: number) => time === jd ? moonLon : engine.longitude('moon', time);
  const moonBoundary = (target: number, past: boolean) => {
    const residual = (time: number) => wrap(moonAt(time) - target);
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
    } else {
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

export function translationsFromEvents(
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

export function samplePlanetLongitudes(engine: Pick<Engine, 'longitude'>, raw: PlanetPositions, jd: number) {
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

export function detectLightTransfers(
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
export type RulersByPlanet = Record<ClassicalPlanet, Rulers>;

const receptionDignities = copy.receptionDignities as Record<ReceptionDetail['dignitiesHeld'][number], Exclude<keyof Rulers, 'detriment' | 'fall'>>;
const heldDignities = Object.keys(receptionDignities) as Array<keyof typeof receptionDignities>;
const dignityZhMap = horaryDataTables.dignityZhMap;
const { weights } = CLASSICAL_DIGNITY_SCORING;

export function horaryDignityScore(planet: ClassicalPlanet, rulers: Rulers) {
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

export function evaluateReceptionBetween(from: ClassicalPlanet, to: ClassicalPlanet, rulers: RulersByPlanet): ReceptionDetail | null {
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

const recentPlanetaryHours = new Map<string, NonNullable<ReturnType<typeof solarPlanetaryHour>>>();

export function planetaryHourAt(engine: Engine, jd: number, latitude: number, longitude: number, zone: CivilTimeZoneInput) {
  const key = JSON.stringify([latitude, longitude, zone.timeZoneId, zone.timezone]);
  const previous = recentPlanetaryHours.get(key);
  const tolerance = 1e-8;
  if (previous && jd > previous.start + tolerance && jd < previous.end - tolerance) return previous;
  const result = solarPlanetaryHour(engine, jd, latitude, longitude, zone);
  if (result) {
    if (!previous && recentPlanetaryHours.size >= 32) recentPlanetaryHours.delete(recentPlanetaryHours.keys().next().value!);
    recentPlanetaryHours.set(key, result);
  }
  return result;
}
