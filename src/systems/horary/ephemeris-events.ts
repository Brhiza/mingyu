import horaryDataTables from '../astrology/horary-tables.json';
import type { Engine } from 'caelus';
import { shortestArcDegrees as separation, zodiacSignIndex } from '../astronomy/circle-math';
import {
  CHALDEAN_PLANET_ORDER,
  CLASSICAL_PLANETS,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import { cyclicResidual } from '../astronomy/root-finder';
import {
  ASPECT_NAME_ZH,
  CAZIMI_DEG,
  COMBUST_DEG,
  DEFAULT_HORARY_ORBS,
  DIURNAL_PLANETS,
  HORARY_SCHOOL_LABELS,
  HOUSE_TOPIC_ZH,
  PTOLEMAIC_ASPECTS,
  SIGNS_ORDER,
  SIGN_ZH,
  UNDER_BEAMS_DEG,
  aspectTargets,
  evaluateRadicality,
  evaluateReceptionBetween,
  formatSignDeg,
  getClassicalSignRulerByIndex,
  horaryDignityScore,
  isViaCombusta,
  planetaryHourAt,
  signFromLon,
  type HoraryAspectRecord,
  type HoraryHouseSystem,
  type LightTransferRecord,
  type MoonAspectScanItem,
  type MutualReceptionResult,
  type PlanetHoraryStatus,
  type PlanetPositions,
  type ReceptionDetail,
  type RulersByPlanet,
  type SignificatorPerfection,
  type StrictureItem,
  type ZodiacElement,
} from './radicality-dignity';
import {
  eventRoot,
  scanHoraryMoonEvents,
  translationsFromEvents,
  wrapHoraryAngle as wrap,
  type CarrierEvent,
  type ExactAspect,
} from './moon-events';

export {
  ASPECT_NAME_ZH,
  CAZIMI_DEG,
  COMBUST_DEG,
  DEFAULT_HORARY_ORBS,
  DIURNAL_PLANETS,
  HORARY_SCHOOL_LABELS,
  HOUSE_TOPIC_ZH,
  PTOLEMAIC_ASPECTS,
  SIGNS_ORDER,
  SIGN_ZH,
  UNDER_BEAMS_DEG,
  aspectTargets,
  evaluateRadicality,
  evaluateReceptionBetween,
  formatSignDeg,
  getClassicalSignRulerByIndex,
  horaryDignityScore,
  isViaCombusta,
  planetaryHourAt,
  scanHoraryMoonEvents,
  signFromLon,
  translationsFromEvents,
  type HoraryAspectRecord,
  type HoraryHouseSystem,
  type LightTransferRecord,
  type MoonAspectScanItem,
  type MutualReceptionResult,
  type PlanetHoraryStatus,
  type PlanetPositions,
  type ReceptionDetail,
  type RulersByPlanet,
  type SignificatorPerfection,
  type StrictureItem,
  type ZodiacElement,
};

const maxAcceleration = horaryDataTables.maxAcceleration;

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
  const phase = Math.abs(phaseOrb) < 1e-9 ? 'exact' : speedA === speedB ? 'unknown' : closing < 0 ? 'applying' : 'separating';
  return {
    from: a,
    to: b,
    aspect: aspDef.name,
    aspectDeg: aspDef.deg,
    orb: Number(Math.abs(orb).toFixed(3)),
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
    if (before * after > 0 && Math.abs(after - before) <= speedBound) {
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
    const carrierSign = zodiacSignIndex(raw[carrier].lon);
    const otherSign = zodiacSignIndex(raw[aspect.to].lon);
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
          zodiacSignIndex(at(carrier, next)) !== carrierSign || zodiacSignIndex(at(aspect.to, next)) !== otherSign) break;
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
