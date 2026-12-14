import horaryDataTables from '../astrology/horary-tables.json';
import type { Engine } from 'caelus';
import { shortestArcDegrees as separation, zodiacSignIndex } from '../astronomy/circle-math';
import {
  CHALDEAN_PLANET_ORDER,
  CLASSICAL_PLANETS,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import { sampledPlanetRate } from '../astrology/ephemeris';
import { angularVelocity, bracketedRoot, cyclicResidual, MOTION_HALF_STEP_DAYS as velocityStep } from '../astronomy/root-finder';
import { velocityTurns } from '../astronomy/longitude-arc';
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
  EXACT_ASPECT_TOLERANCE_DEG,
  eventRoot,
  horaryOrbDegrees,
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
  const phase = Math.abs(phaseOrb) < EXACT_ASPECT_TOLERANCE_DEG ? 'exact' : speedA === speedB ? 'unknown' : closing < 0 ? 'applying' : 'separating';
  return {
    from: a,
    to: b,
    aspect: aspDef.name,
    aspectDeg: aspDef.deg,
    orb: horaryOrbDegrees(orb),
    separation: distance,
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

/** 速度单位为度/日。先分到一小时，同号且仍可能折返时继续细分。 */
function turnsInCell(sample: (time: number) => number, left: number, right: number, acceleration: number,
  rate = (time: number) => angularVelocity(sample, time)) {
  return velocityTurns(left, right, sample, rate, acceleration, 1 / 24, 1);
}

function firstContactInCell(
  sample: (time: number) => number, target: number, left: number, right: number, acceleration: number,
  skipInitial: boolean, backward = false,
) {
  const residual = cyclicResidual(sample, sample(left), target);
  const a = residual(left), b = residual(right);
  if (a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > acceleration * (right - left) ** 2 / 8 + 1e-9) return null;
  const turns = turnsInCell(sample, left, right, acceleration);
  const cuts = [left, ...turns.filter(t => t > left && t < right), right];
  for (let i = 1; i < cuts.length; i++) {
    const index = backward ? cuts.length - i : i;
    const lo = cuts[index - 1], hi = cuts[index];
    const before = residual(lo), after = residual(hi);
    if (before * after > 0 || before === after || (skipInitial && lo === left && before === 0)) continue;
    return { exact: eventRoot(lo, hi, before, after, residual), side: Math.sign(before || -after) };
  }
  return null;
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
  const velocities = (body: ClassicalPlanet, time: number) => sampledPlanetRate(engine,body, t => at(body, t), time);
  const relativeVelocity = (time: number) => velocities(from, time) - velocities(to, time);
  const candidates = [from, to].flatMap((body) => CLASSICAL_PLANETS
    .filter((other) => other !== from && other !== to && !(body === recipient && other === otherCollectionLeg))
    .map((other) => ({ body, other,
      acceleration: maxAcceleration[body] + maxAcceleration[other] })));
  let before = residual(jd);
  for (let left = jd; left < jd + 120; left += 0.5) {
    const right = left + 0.5;
    const after = residual(right);
    let first: SignificatorPerfection | null = null;
    const consider = (event: SignificatorPerfection) => {
      if (!first || event.julianDay < first.julianDay) first = event;
    };
    const turns = turnsInCell(deltaAt, left, right, maxAcceleration[from] + maxAcceleration[to]);
    // 入相后同侧残差反增，实际端速变号优先于星历加速度上界的剪枝。
    if (!turns.length && before * after > 0 && Math.abs(after) > Math.abs(before)) {
      const firstRate = relativeVelocity(left), lastRate = relativeVelocity(right);
      if (closingSide * firstRate <= 0 && closingSide * lastRate > 0) {
        const turning = bracketedRoot(relativeVelocity, left, right, 1 / 86_400_000, firstRate, lastRate);
        if (turning !== null) turns.push(turning);
      }
    }
    let lo = left, error = before;
    for (const hi of [...turns.filter(t => t > left && t < right), right]) {
      const next = hi === right ? after : residual(hi);
      if (error * next <= 0) {
        consider({ status: 'perfects', julianDay: eventRoot(lo, hi, error, next, residual) });
        break;
      }
      if (turns.includes(hi) && closingSide * relativeVelocity(hi + velocityStep) > 0) {
        const changeFrom = velocities(from, hi) - velocities(from, lo);
        const changeTo = velocities(to, hi) - velocities(to, lo);
        const moving = closingSide * changeFrom >= -closingSide * changeTo ? from : to;
        const stationStart = Math.max(jd, hi - 7), stationEnd = hi + 7;
        const nearby = turnsInCell(t => at(moving, t), stationStart, stationEnd, maxAcceleration[moving], t => velocities(moving, t));
        nearby.sort((a, b) => Math.abs(a - hi) - Math.abs(b - hi));
        consider({ status: 'refranation', blocker: moving, julianDay: hi, stationJulianDay: nearby[0] ?? null });
        break;
      }
      lo = hi;
      error = next;
    }
    for (const body of [from, to]) {
      const sample = (t: number) => at(body, t);
      const changes = turnsInCell(sample, left, right, maxAcceleration[body], t => velocities(body, t));
      let start = left;
      for (const until of [...changes.filter(t => t > left && t < right), right]) {
        const lon = sample(start), end = sample(until);
        const sign = zodiacSignIndex(lon);
        if (sign !== zodiacSignIndex(end)) {
          const boundary = (sign + Number(wrap(end - lon) > 0)) * 30;
          const atBoundary = (time: number) => wrap(sample(time) - boundary);
          const time = eventRoot(start, until, wrap(lon - boundary), wrap(end - boundary), atBoundary);
          if (!changes.includes(time)) {
            consider({ status: 'sign_exit_before_perfection', blocker: body, julianDay: time });
            break;
          }
        }
        start = until;
      }
    }
    for (const { body, other, acceleration } of candidates) {
      const relative = (time: number) => at(body, time) - at(other, time);
      for (const contact of aspectTargets) {
        const hit = firstContactInCell(relative, contact.target, left, right, acceleration, left === jd);
        if (!hit) continue;
        const { exact, side } = hit;
        const bodyApplies = -side * velocities(body, exact) > side * velocities(other, exact);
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
    const acceleration = maxAcceleration[carrier] + maxAcceleration[aspect.to];
    const carrierSign = zodiacSignIndex(raw[carrier].lon);
    const otherSign = zodiacSignIndex(raw[aspect.to].lon);
    let time = jd;
    for (let i = 1; i <= 60; i++) {
      const next = jd + direction * i / 2;
      const left = Math.min(time, next), right = Math.max(time, next);
      // 同格内可能成相、折返、再成相。回溯取离现在最近的一次，前推取第一次。
      const contact = firstContactInCell(sample, target, left, right, acceleration, false, direction < 0);
      if (contact) {
        return { kind: 'exact_aspect', julianDay: contact.exact, other: aspect.to, aspect: aspect.aspect as ExactAspect['aspect'], aspectDeg: aspect.aspectDeg, orbDeg: Math.abs(aspect.orb) };
      }
      if (turnsInCell(sample, left, right, acceleration).length ||
          zodiacSignIndex(at(carrier, next)) !== carrierSign || zodiacSignIndex(at(aspect.to, next)) !== otherSign) break;
      time = next;
    }
    return null;
  };
  const eventA = leg(first);
  if (!eventA) return [];
  const eventB = leg(second);
  if (!eventB) return [];
  const [from, to] = eventA.julianDay <= eventB.julianDay ? [eventA, eventB] : [eventB, eventA];
  const relevant = [carrier, from.other, to.other];
  const otherTargets = CLASSICAL_PLANETS.filter(body => !relevant.includes(body));
  for (let left = from.julianDay; left < to.julianDay;) {
    const right = Math.min(left + 0.5, to.julianDay);
    for (const body of relevant) {
      if (zodiacSignIndex(at(body, left)) !== zodiacSignIndex(at(body, right))
        || turnsInCell(t => at(body, t), left, right, maxAcceleration[body],
          t => sampledPlanetRate(engine, body, atTime => at(body, atTime), t)).length) {
        return [];
      }
    }
    for (const body of otherTargets) {
      const sample = (time: number) => at(carrier, time) - at(body, time);
      for (const { target } of aspectTargets) {
        if (firstContactInCell(sample, target, left, right, maxAcceleration[carrier] + maxAcceleration[body], false)) return [];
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
