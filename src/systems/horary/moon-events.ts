import horaryDataTables from '../astrology/horary-tables.json';
import type { Engine } from 'caelus';
import { shortestArcDegrees as separation, signedDegreesDifference, zodiacSignIndex } from '../astronomy/circle-math';
import { julianDayToTimestamp, timestampToJulianDay } from '../astronomy/ephemeris';
import {
  CLASSICAL_PLANETS,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  WESTERN_SIGNS as SIGNS,
  type ClassicalPlanet,
} from '../astrology/constants';
import {
  aspectTargets,
  type HoraryAspectRecord,
  type LightTransferRecord,
  type MoonAspectScanItem,
  type PlanetPositions,
  type PTOLEMAIC_ASPECTS,
} from './radicality-dignity';

export type ExactAspect = Omit<MoonAspectScanItem, 'phase' | 'aspect'> & {
  kind: 'exact_aspect';
  aspect: (typeof PTOLEMAIC_ASPECTS)[number]['name'];
};
export type CarrierEvent = ExactAspect
  | { kind: 'ingress'; julianDay: number; body: ClassicalPlanet; sign: string }
  | { kind: 'station'; julianDay: number; body: ClassicalPlanet; direction: 'direct' | 'retrograde' };

export const wrapHoraryAngle = (angle: number) => signedDegreesDifference(angle, 0);
const JD_SECOND = 1 / 86_400;
const maxAcceleration = horaryDataTables.maxAcceleration;

export function eventRoot(
  left: number,
  right: number,
  before: number,
  after: number,
  residual: (time: number) => number,
  tolerance = 1e-7,
) {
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

type MoonWindow = { events: CarrierEvent[]; start: number; end: number; exit: number | null };
const moonWindows = new WeakMap<Engine, Map<number, MoonWindow>>();

function scanMoonWindow(engine: Engine, jd: number, raw: PlanetPositions, sign: number): MoonWindow {
  const moonLon = raw.moon.lon;
  const moonAt = (time: number) => time === jd ? moonLon : engine.longitude('moon', time);
  const moonBoundary = (target: number, past: boolean) => {
    const residual = (time: number) => wrapHoraryAngle(moonAt(time) - target);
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
    const estimatedArc = wrapHoraryAngle(moonEnd - estimatedEnd - estimate);
    for (const { name, deg, target } of aspectTargets) {
      const approximate = wrapHoraryAngle(estimate - target);
      if (approximate > startError || approximate + estimatedArc < -endError) continue;
      const from = moonStart - atStart();
      const left = wrapHoraryAngle(from - target), right = left + wrapHoraryAngle(moonEnd - atEnd() - from);
      if (left > 0 || right <= 0) continue;
      const root = eventRoot(start, end, left, right, (time) => wrapHoraryAngle(rel(time) - target));
      const exact = timestampToJulianDay(Math.round(julianDayToTimestamp(root)));
      if (exact >= end) continue;
      events.push({ kind: 'exact_aspect', julianDay: exact, other: body, aspect: name, aspectDeg: deg, orbDeg: 0 });
    }

    let station: number | undefined;
    if (body !== 'sun' && Math.abs(speed) <= acceleration * Math.max(-startOffset, endOffset)) {
      const h = 1 / 1440;
      const velocity = (time: number) => wrapHoraryAngle(at(time + h) - at(time - h)) / (2 * h);
      const left = velocity(start), right = velocity(end);
      if (left * right <= 0 && left !== right) {
        station = eventRoot(start, end, left, right, velocity, 1e-6);
        if (station < end) events.push({ kind: 'station', julianDay: station, body, direction: right < left ? 'retrograde' : 'direct' });
      }
    }
    const scanIngress = (left: number, right: number, first: number, last: number) => {
      const fromSign = Math.floor(first / 30), toSign = Math.floor(last / 30);
      if (fromSign === toSign) return;
      const target = (fromSign + Number(wrapHoraryAngle(last - first) > 0)) * 30;
      const time = eventRoot(left, right, wrapHoraryAngle(first - target), wrapHoraryAngle(last - target), (t) => wrapHoraryAngle(at(t) - target));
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
  const sign = zodiacSignIndex(raw.moon.lon);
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
    if (!previous || previous.julianDay >= to.julianDay || previous.other === to.other ||
      ![first, second].includes(previous.other) || ![first, second].includes(to.other)) continue;
    const blocked = events.some((event) => {
      if (event === previous || event === to || event.julianDay < previous.julianDay || event.julianDay > to.julianDay) return false;
      if (event.kind === 'exact_aspect') return event.other !== previous.other && event.other !== to.other;
      return event.body === carrier || event.body === previous.other || event.body === to.other;
    });
    if (blocked) continue;
    const completed = to.julianDay <= jd;
    const isProspective = previous.julianDay > jd;
    if (!completed && !isProspective) {
      const separating = currentAspect(previous.other), applying = currentAspect(to.other);
      if (separating?.aspect !== previous.aspect || separating.phase !== 'separating' ||
        applying?.aspect !== to.aspect || applying.phase !== 'applying') continue;
    } else if (isProspective) {
      const preBlocked = events.some((event) =>
        event !== previous && event.julianDay > jd && event.julianDay < previous.julianDay
        && (event.kind === 'exact_aspect' || event.body === carrier || event.body === previous.other));
      if (preBlocked) continue;
    }
    results.push({
      kind: 'translation', carrier, planetA: previous.other, planetB: to.other, aspectA: previous.aspect, aspectB: to.aspect,
      status: completed ? 'completed' : 'ongoing',
      exactSequence: { separationJulianDay: previous.julianDay, perfectionJulianDay: to.julianDay, completed },
      descriptionZh: isProspective
        ? `${PLANET_ZH[carrier]}将在后续先后与${PLANET_ZH[previous.other]}（UTC ${new Date(julianDayToTimestamp(previous.julianDay)).toISOString()}）及${PLANET_ZH[to.other]}连续成相（预计传光转接于 UTC ${new Date(julianDayToTimestamp(to.julianDay)).toISOString()}）。`
        : `${PLANET_ZH[carrier]}由${PLANET_ZH[previous.other]}出离后与${PLANET_ZH[to.other]}成相，${completed ? '已完成' : '正在传光，预计完成'}于 UTC ${new Date(julianDayToTimestamp(to.julianDay)).toISOString()}。`,
    });
  }
  return results;
}
