import horaryDataTables from '../astrology/horary-tables.json';
import type { Engine } from 'caelus';
import { shortestArcDegrees as separation, signedDegreesDifference, zodiacSignIndex } from '../astronomy/circle-math';
import { jdToUtcIso } from '../shared/julian-day';
import { sampledPlanetRate } from '../astrology/ephemeris';
import { monotoneJulianRoot } from '../astronomy/root-finder';
import { velocityTurns } from '../astronomy/longitude-arc';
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
export const EXACT_ASPECT_TOLERANCE_DEG = 1e-9;
const JD_SECOND = 1 / 86_400;
const maxAcceleration = horaryDataTables.maxAcceleration;

export function horaryOrbDegrees(orb: number) {
  return Math.abs(orb);
}

export function eventRoot(
  left: number,
  right: number,
  before: number,
  after: number,
  residual: (time: number) => number,
) {
  if (left > right || ![left, right, before, after].every(Number.isFinite)) {
    throw new Error('卜卦事件缺少有效求根区间。');
  }
  if (before === 0) return left;
  if (after === 0) return right;
  const root = monotoneJulianRoot(residual, left, right, before, after);
  if (root === null) throw new Error('卜卦事件求根未收敛，无法确定事件时刻。');
  return root;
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
    const at = (time: number) => time === jd ? raw[body].lon : engine.longitude(body, time);
    const first = at(start), last = at(end);
    // 对七曜中的其它六星，地心月亮相对黄经单调递增；用实际入、出座坐标夹根。
    const from = moonStart - first;
    const arc = wrapHoraryAngle(moonEnd - last - from);
    for (const { name, deg, target } of aspectTargets) {
      const left = wrapHoraryAngle(from - target), right = left + arc;
      if (left > 0 || right <= 0) continue;
      const exact = eventRoot(start, end, left, right, (time) => wrapHoraryAngle(moonAt(time) - at(time) - target));
      if (exact >= end) continue;
      events.push({ kind: 'exact_aspect', julianDay: exact, other: body, aspect: name, aspectDeg: deg, orbDeg: 0 });
    }

    const velocity = (time: number) => sampledPlanetRate(engine, body, at, time);
    const stations = body === 'sun' ? [] :
      velocityTurns(start, end, at, velocity, maxAcceleration[body], 1 / 24, 1);
    let left = start, before = first;
    for (const right of [...stations.filter(t => t < end), end]) {
      if (right < end) {
        const prior = velocity(right - JD_SECOND), next = velocity(right + JD_SECOND);
        if (prior * next < 0) events.push({ kind: 'station', julianDay: right, body, direction: next < 0 ? 'retrograde' : 'direct' });
      }
      const after = right === end ? last : at(right);
      const fromSign = zodiacSignIndex(before), toSign = zodiacSignIndex(after);
      if (fromSign !== toSign) {
        const target = (fromSign + Number(wrapHoraryAngle(after - before) > 0)) * 30;
        const time = eventRoot(left, right, wrapHoraryAngle(before - target), wrapHoraryAngle(after - target), (t) => wrapHoraryAngle(at(t) - target));
        if (time < end && !stations.includes(time)) events.push({ kind: 'ingress', julianDay: time, body, sign: SIGNS[toSign] });
      }
      left = right;
      before = after;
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
    const exactNow = orb < EXACT_ASPECT_TOLERANCE_DEG;
    const aspect = { ...event, julianDay: exactNow ? jd : event.julianDay, orbDeg: horaryOrbDegrees(orb) };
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
    lastAspect: last ? scanItem(last, last.julianDay === jd ? 'exact' : 'separating') : null,
    nextAspectBeforeSignExit: next ? scanItem(next, 'applying') : null,
    finalIntervalAspects,
  };
}

export function blocksTransfer(
  event: { kind?: string; other?: ClassicalPlanet; body?: ClassicalPlanet },
  carrier: ClassicalPlanet, first: ClassicalPlanet, second: ClassicalPlanet,
) {
  if (event.kind === 'exact_aspect') return event.other !== first && event.other !== second;
  return event.body === carrier || event.body === first || event.body === second;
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
      return blocksTransfer(event, carrier, previous.other, to.other);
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
        && (event.kind === 'exact_aspect' || blocksTransfer(event, carrier, previous.other, to.other)));
      if (preBlocked) continue;
    }
    results.push({
      kind: 'translation', carrier, planetA: previous.other, planetB: to.other, aspectA: previous.aspect, aspectB: to.aspect,
      status: completed ? 'completed' : 'ongoing',
      exactSequence: { separationJulianDay: previous.julianDay, perfectionJulianDay: to.julianDay, completed },
      descriptionZh: isProspective
        ? `${PLANET_ZH[carrier]}将在后续先后与${PLANET_ZH[previous.other]}（UTC ${jdToUtcIso(previous.julianDay)}）及${PLANET_ZH[to.other]}连续成相（预计传光转接于 UTC ${jdToUtcIso(to.julianDay)}）。`
        : `${PLANET_ZH[carrier]}由${PLANET_ZH[previous.other]}出离后与${PLANET_ZH[to.other]}成相，${completed ? '已完成' : '正在传光，预计完成'}于 UTC ${jdToUtcIso(to.julianDay)}。`,
    });
  }
  return results;
}
