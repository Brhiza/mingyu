import { indexedPhaseRoot } from './astrolabe/phase-index';
import { bracketedAngleSecond } from './astrolabe/angle-brackets';
import { chordCanReach, splitRelativeCrossings, verifiedSecond, predictLongitude, type PeriodCell } from './astrolabe/period-crossing';
import { absoluteNodeCuts, maxAcceleration, nodeMayTurn, nodeProbe, nodeSpeedMargin, refinePlanetStation, sampledStationCuts } from './astrolabe/station-search';
import { DAY_MS as day, timestampToJulianDay as toJd } from './astronomy/ephemeris';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH as labels } from './astrology/constants';
import { countAstrolabePeriodSamples, createRemoteAstrolabePeriodBudget, DEFAULT_ASTROLABE_PERIOD_BODIES } from '../core/worker-budget';
import { inputError } from '../core/domain-error-base';
import { indexedEclipses, realtimeEclipses } from './astrolabe/eclipse-index';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch } from './astrology/ephemeris';
import { solarArcAcceleration } from './astrology/solar-deflection';
import { planetStationRate, requiresStationRate, stationStepDays } from './astrology/planet-motion';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schemas/index';
import type { Natal } from './astrolabe-flow';
import { createTimezoneOffsetReader, formatCivilDateTime, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from './shared/civil-time';
import { houseAfterCusp } from './astrology/geometry';
import { majorAspectRules as rules } from './astrology/natal-aspects';
import { nodeTurnPrecision } from './astrology/event-labels';
import { normalizeDegrees as norm, signedDegreesDifference, shortestArcDegrees } from './astronomy/circle-math';
import { findOuterPlanetWindows, isIndexedOuterPlanet, OUTER_START_MS, OUTER_END_MS } from './astronomy/outer-planet-index';
import { angularVelocity, bracketedRoot, chordCanTurn, MOTION_HALF_STEP_DAYS as speedHalfStep, secantCandidate } from './astronomy/root-finder';
import { velocityTurns } from './astronomy/longitude-arc';
import { westernStations } from './astrolabe/station-index';

type Input = z.infer<typeof astrolabeIndependentInput>;
type Period = NonNullable<NonNullable<Input['flow']>['period']>;
type Kind = NonNullable<Period['kinds']>[number];
type Body = NonNullable<Period['bodies']>[number];
type Event = { kind: Kind; utcTimestamp: number; utcDateTime: string; localDateTime: string; timezone: number; moving?: Body; movingName?: string; target?: string; targetName?: string; aspect?: string; aspectName?: string; direction?: string; sign?: string; house?: number; phase?: string; eclipse?: string; touches?: Array<{ point: string; pointName: string; aspect: string; deviation: number }> };
const engine = embeddedEphemeris;
const bodies: readonly Body[] = DEFAULT_ASTROLABE_PERIOD_BODIES;
const kinds: Kind[] = ['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress', 'moon_phase', 'eclipse'];
const offsets = (angle: number) => angle === 0 || angle === 180 ? [angle] : [angle, -angle];
const aspectTargets = rules.flatMap((rule) => offsets(rule.angle).map((offset) => ({
  rule, offset, phase: offset === 0 ? '朔' : offset === 90 ? '上弦' : offset === 180 ? '望' : offset === -90 ? '下弦' : null,
})));
const phaseTargets = aspectTargets.filter(({ phase }) => phase !== null);
const skyOffsets = aspectTargets.map(({ offset }) => offset);
const phaseOffsets = phaseTargets.map(({ offset }) => offset);

const signBoundaries = signs.map((_, index) => index * 30);
// 只对普通行星缩短速度根的二分路径。
const planetStationBand = 2_000;
const embeddedSamples = new WeakSet<object>();
const sampleLimit = 2048;
function createLongitudeCache() {
  const longitudes = new Map<string, Map<number, number>>();
  return (body: string, jd: number) => {
    let byTime = longitudes.get(body);
    if (!byTime) longitudes.set(body, byTime = new Map());
    let value = byTime.get(jd);
    if (value === undefined) {
      value = engine.longitude(body, jd);
      if (byTime.size >= sampleLimit) byTime.delete(byTime.keys().next().value!);
      byTime.set(jd, value);
    }
    return value;
  };
}

export function createAstrolabePeriodCache(source?: ReturnType<typeof createLongitudeCache>) {
  let longitude = source ?? createLongitudeCache();
  const speeds = new Map<Body, Map<number, { rate: number; refined: boolean }>>();
  let epoch = getEmbeddedEphemerisEpoch();
  function ensureModel() {
    if (!source && epoch !== getEmbeddedEphemerisEpoch()) {
      epoch = getEmbeddedEphemerisEpoch();
      longitude = createLongitudeCache();
      speeds.clear();
    }
  }
  const samples = {
    longitude: (body: Body, time: number) => {
      ensureModel();
      return longitude(body, toJd(time));
    },
    speed: (body: Body, time: number, count?: (body: Body, jd: number) => void) => {
      ensureModel();
      let byTime = speeds.get(body);
      if (!byTime) speeds.set(body, byTime = new Map());
      const jd = toJd(time);
      let entry = byTime.get(time);
      if (!entry) {
        const at = (t: number) => longitude(body, t);
        let value = angularVelocity(at, jd);
        const refined = !source && !epoch && requiresStationRate(body,value);
        if (refined) value = planetStationRate(at, jd);
        if (!source && !epoch && body === 'true_node') {
          // 保留双侧黄经实测校验。近停驻时双侧差商易受消减误差影响，优先用同刻解析导数。
          const analytic = engine.position(body, jd).speed;
          if (Math.abs(value - analytic) <= nodeSpeedMargin) value = analytic;
        }
        if (byTime.size >= sampleLimit) byTime.delete(byTime.keys().next().value!);
        byTime.set(time, entry = { rate: value, refined });
      }
      if (count && entry.refined) {
        for (let n = 1; n <= 3; n++) {
          count(body, jd + n * stationStepDays);
          count(body, jd - n * stationStepDays);
        }
      }
      return entry.rate;
    },
  };
  if (!source) embeddedSamples.add(samples);
  return samples;
}

// Ephemeris samples depend only on body and UTC time. Reuse them across
// different natal charts without retaining chart data, events, or input objects.
const defaultSamples = createAstrolabePeriodCache();

// 原始二分路径由格端和每步取中唯一决定。先选候选叶格，再实测其两端，
// 即可复现单调弧上同一根的原始中点（含恰在舍入边界两侧的情形）。
function originalLeaf(sample: (time: number) => number, left: number, right: number,
  before: number, after: number, estimate: number) {
  if (!(estimate > left && estimate < right)) return undefined;
  while (right - left > 10) {
    const mid = left + (right - left) / 2;
    if (estimate > mid) left = mid;
    else right = mid;
  }
  const a = sample(left), b = sample(right);
  if (a === 0) return left;
  if (b === 0) return right;
  if (Math.sign(a) === Math.sign(before) && Math.sign(b) === Math.sign(after)) return left + (right - left) / 2;
  return undefined;
}

function gridRoot(sample: (time: number) => number, left: number, right: number, before: number, after: number, band = 160) {
  const estimate = before * after < 0 ? secantCandidate(sample, left, right, before, after, 5, band / 2) : undefined;
  if (estimate !== undefined) {
    if (band === 160) {
      const leaf = originalLeaf(sample, left, right, before, after, estimate);
      if (leaf !== undefined) return leaf;
    }
    // Reconstruct a cell on the original bisection path. Matching signs
    // certify the skipped steps when there is a single sign change.
    let lo = left, hi = right;
    while (hi - lo > band) {
      const mid = lo + (hi - lo) / 2;
      if (Math.abs(mid - estimate) < band / 2) break;
      if (mid < estimate) lo = mid;
      else hi = mid;
    }
    const a = lo === left ? before : sample(lo), b = hi === right ? after : sample(hi);
    if (Math.sign(a) === Math.sign(before) && Math.sign(b) === Math.sign(after)) {
      return bracketedRoot(sample, lo, hi, 10, a, b);
    }
  }
  return bracketedRoot(sample, left, right, 10, before, after);
}

/** Scan one bounded page on a fixed UTC grid; end is exclusive. */
export function scanAstrolabePeriod(period: Period, birth: Input['birth'], natal: Natal, samples = defaultSamples) {
  const scopeStart = parseIsoTimestamp(period.start), scopeEnd = parseIsoTimestamp(period.end), cursor = period.cursor ? parseIsoTimestamp(period.cursor) : scopeStart;
  const pageDays = period.pageDays ?? 7, pageMs = pageDays * day;
  if (!Number.isInteger(pageDays) || pageDays < 1) throw inputError('周期每页天数须为正整数。', 'flow.period.pageDays');
  if (!Number.isFinite(scopeStart) || !Number.isFinite(scopeEnd) || scopeEnd <= scopeStart || scopeEnd - scopeStart > 370 * day) throw inputError('周期终点须晚于起点，且整个周期不得超过 370 日。', 'flow.period');
  if (scopeStart < Date.UTC(1900, 0, 1) || scopeEnd > Date.UTC(2101, 0, 1)) throw inputError('周期窗口须位于 UTC 1900-01-01 至 2101-01-01 之间。', 'flow.period');
  if (!Number.isFinite(cursor) || cursor < scopeStart || cursor >= scopeEnd || (cursor - scopeStart) % pageMs !== 0) throw inputError('周期游标须在范围内且按当前 pageDays 对齐；建议使用返回的 nextCursor。', 'flow.period.cursor');
  const end = Math.min(scopeEnd, cursor + pageMs), selected = period.bodies ?? bodies, selectedKinds = period.kinds ?? kinds;
  const scanTransits = selectedKinds.includes('transit_aspect');
  const scanSky = selectedKinds.includes('sky_aspect');
  const scanPhases = selectedKinds.includes('moon_phase');
  const natalPoints = scanTransits || scanPhases
    ? [...natal.points.filter((p) => bodies.includes(p.id as Body)), ...natal.derived.filter((p) => p.id === 'south_node'), ...natal.angles.filter((p) => p.id === 'asc' || p.id === 'mc')]
    : [];
  const managedSamples = embeddedSamples.has(samples);
  const embedded = managedSamples && !getEmbeddedEphemerisEpoch();
  const budget = managedSamples && typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__
    ? createRemoteAstrolabePeriodBudget(Boolean(birth.timeZoneId || birth.useTrueSolarTime),
        natal.points.some(({ id }) => id === 'ceres'), (scanTransits || scanSky) ? (selected.includes('moon') ? 'lunar' : 'planetary') : undefined)
    : undefined;
  const countSample = budget && countAstrolabePeriodSamples(budget);
  const measurements = new Map<Body, Map<number, number>>();
  const longitude = (body: Body, time: number) => {
    countSample?.(body, toJd(time));
    const value = samples.longitude(body, time);
    if (embedded) {
      let measured = measurements.get(body);
      if (!measured) measurements.set(body, measured = new Map());
      measured.set(time, value);
    }
    return value;
  };
  const speed = countSample ? (body: Body, time: number) => {
    const jd = toJd(time);
    countSample(body, jd + speedHalfStep);
    countSample(body, jd - speedHalfStep);
    if (embedded && body === 'true_node') countSample(body, jd);
    return samples.speed(body, time, countSample);
  } : samples.speed;
  // The legacy midpoint was at most 5 ms from a bracketed root. Reuse its
  // rounded second only when the whole uncertainty stays inside that second.
  const aspectRoot = (left: number, right: number, f: (t: number) => number, a: number, b: number, acceleration: number) => {
    if (Math.abs(a) < 1e-10) return left;
    if (Math.abs(b) < 1e-10) return right;
    // 割线已有末次实测残差；角加速度界给出整段速度下界。
    // 只有误差包络（含旧二分分辨率）完整落在同一秒格时才省去两侧复测。
    let measured = right, residual = b;
    const estimate = secantCandidate((t) => { measured = t; return residual = f(t); }, left, right, a, b, 6, 100);
    if (estimate !== undefined || (embedded && measured !== right)) {
      const second = Math.round((estimate ?? measured) / 1000) * 1000;
      const days = (right - left) / day;
      const minSpeed = Math.abs(b - a) / days - acceleration * days / 2;
      if (embedded && minSpeed > 0 && Math.abs(measured - second) + (Math.abs(residual) + 1e-8) * day / minSpeed < 490) return second;
      const lo = second - 490, hi = second + 490;
      if (lo > left && hi < right && Math.sign(f(lo)) === Math.sign(a) && Math.sign(f(hi)) === Math.sign(b)) return second;
      // 靠近整秒舍入界时仍走原二分路径。只跳过两侧实测同号所证实的前缀。
      if (embedded && minSpeed > 0) return gridRoot(f, left, right, a, b);
    }
    return bracketedRoot(f, left, right, 10, a, b);
  };
  type Sampler = ((t: number) => number) & { predict: (t: number, a: number, b: number) => number };
  const sampler = (x: Body, y?: Body): Sampler => Object.assign(
    (t: number) => longitude(x, t) - (y ? longitude(y, t) : 0),
    { predict: (t: number, a: number, b: number) => predictLongitude(measurements.get(x)!, t, a, b)
        - (y ? predictLongitude(measurements.get(y)!, t, a, b) : 0) },
  );
  const refineCrossing = (sample: Sampler, left: number, right: number,
    from: number, before: number, after: number, roundOnly: boolean, acceleration: number, exactFast = false) => {
    const residual = (time: number) => before + signedDegreesDifference(sample(time), from);

    if (embedded && (right - left > step || (roundOnly && !chordCanTurn(after - before, (right - left) / day, acceleration)))) {
      const result = roundOnly ? verifiedSecond(residual, left, right, before, after, acceleration, times, t => before + signedDegreesDifference(sample.predict(t, left, right), from)) : undefined;
      if (result !== undefined) return result;
      // 若结果紧靠舍入边界，恢复原格上的二分路径。
      let lo = times.indexOf(left), hi = times.indexOf(right);
      if (lo < 0 || hi < 0) return aspectRoot(left, right, residual, before, after, acceleration);
      while (hi - lo > 1) {
        const middle = (lo + hi) >>> 1;
        if (Math.sign(residual(times[middle])) === Math.sign(before)) lo = middle;
        else hi = middle;
      }
      const start = times[lo], stop = times[hi], origin = sample(start);
      const a = signedDegreesDifference(origin, from - before);
      const f = (t: number) => a + signedDegreesDifference(sample(t), origin);
      const b = a + signedDegreesDifference(sample(stop), origin);
      return roundOnly ? aspectRoot(start, stop, f, a, b, acceleration) : gridRoot(f, start, stop, a, b);
    }
    return roundOnly ? aspectRoot(left, right, residual, before, after, acceleration)
      : exactFast ? gridRoot(residual, left, right, before, after)
        : bracketedRoot(residual, left, right, 10, before, after);
  };
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => birth.timezone!;
  const events: Event[] = [], seen = new Set<string>();
  const add = (raw: number, fields: Omit<Event, 'utcTimestamp' | 'utcDateTime' | 'localDateTime' | 'timezone'>) => {
    // Round before applying the half-open boundary, so neighboring pages
    // consistently assign an event whose numerical root is near the boundary.
    const utcTimestamp = Math.round(raw / 1000) * 1000;
    if (utcTimestamp < cursor || utcTimestamp >= end) return;
    const timezone = offsetAt(utcTimestamp);
    const key = [fields.kind, fields.moving, fields.target, fields.aspect, fields.direction, fields.sign, fields.house, fields.phase, fields.eclipse, utcTimestamp].join(':');
    if (seen.has(key)) return; seen.add(key);
    events.push({ ...fields, utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString(), localDateTime: formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), timezone)), timezone });
  };
  const step = 6 * 3_600_000, times = [cursor - 60_000, cursor];
  for (let t = cursor + step; t < end; t += step) times.push(t);
  times.push(end, end + 60_000);
  const longitudeGrid = new Map<Body, (index: number) => number>();
  const longitudesAt = (body: Body) => {
    let at = longitudeGrid.get(body);
    if (!at) {
      const grid: number[] = [];
      at = (index) => grid[index] ??= longitude(body, times[index]);
      longitudeGrid.set(body, at);
    }
    return at;
  };
  const scanGrid = (at: (index: number) => number, sample: (time: number) => number, acceleration: number,
    targets: readonly number[], velocity: ((time: number) => number) | undefined, stationBand: number | undefined, reportStation?: (time: number) => void, nodeCuts?: (from: number, to: number) => number[], indexed?: number[], pair = false) => {
    const cells: PeriodCell[] = [];
    const stations = new Set<number>();
    // Reject whole groups of cells with their endpoint bounds. Surviving
    // leaves retain the original six-hour endpoints and station brackets.
    const visit = (first: number, last: number) => {
      const left = times[first], right = times[last], days = (right - left) / day;
      const from = at(first), to = at(last), arc = signedDegreesDifference(to, from);
      const canTurn = velocity && (indexed ? indexed.some(t => t >= left && t <= right) : !embedded || (chordCanTurn(arc, days, acceleration)
        && (!nodeCuts || days > 1 || nodeMayTurn(left, right, from, arc, sample))));
      const canCross = targets.length && (!embedded || chordCanReach(from, arc, days, acceleration, targets));
      if (!(canCross || (reportStation && canTurn))) return;
      if (embedded && pair && canTurn && splitRelativeCrossings(cells, sample, acceleration, targets, left, right, from, to)) return;
      if (last - first > 1) {
        if (embedded && !canTurn && (indexed || !chordCanTurn(arc, days, acceleration)) && (days < 4.5 || targets === phaseOffsets)) {
          cells.push({ left, right, from, to, monotone: true });
          return;
        }
        const middle = (first + last) >>> 1;
        visit(first, middle);
        visit(middle, last);
        return;
      }
      const cuts = [left];
      if (canTurn) {
        // 同一六小时格内可能两次变号，尤其是交点与相对速度。普通异号格保留快速夹根。
        const roots = indexed ? indexed.filter(t => t >= left && t <= right)
          : !embedded ? sampledStationCuts(left, right, velocity, stationBand === undefined)
          : nodeCuts ? nodeCuts(left, right)
          : stationBand !== undefined && velocity(left) * velocity(right) < 0
            ? [gridRoot(velocity, left, right, velocity(left), velocity(right), stationBand)]
            : velocityTurns(left, right, sample, velocity, acceleration, stationBand === undefined ? day / 48 : day / 4);
        for (const at of roots) {
          if (at === null) continue;
          if (!stations.has(at)) {
            stations.add(at);
            reportStation?.(at);
          }
          if (at > left && at < right) cuts.push(at);
        }
      }
      if (!canCross) return;
      cuts.push(right);
      let previous = from;
      for (let i = 1; i < cuts.length; i++) {
        const next = cuts[i] === right ? to : sample(cuts[i]);
        cells.push({ left: cuts[i - 1], right: cuts[i], from: previous, to: next, monotone: embedded && !canTurn });
        previous = next;
      }
    };
    visit(0, times.length - 1);
    return (crossings: (left: number, right: number, from: number, to: number, monotone: boolean, stations: ReadonlySet<number>, singleRoot: boolean) => void) => {
      for (const { left, right, from, to, monotone, singleRoot } of cells) crossings(left, right, from, to, monotone, stations, monotone || !!singleRoot);
    };
  };
  const scanSigns = selectedKinds.includes('sign_ingress');
  const scanHouses = selectedKinds.includes('house_ingress');
  const scanStations = selectedKinds.includes('station');
  const gridStart = times[0], gridEnd = times.at(-1)!;
  const bounds = new Map<Body, number>();
  const accelerationOf = (body: Body) => {
    const cached = bounds.get(body);
    if (cached !== undefined) return cached;
    const bound = embedded ? solarArcAcceleration(body, maxAcceleration[body], (gridEnd-gridStart)/day,
      () => signedDegreesDifference(longitudesAt(body)(0), longitudesAt('sun')(0))) : maxAcceleration[body];
    bounds.set(body,bound);
    return bound;
  };
  const useIndex = embedded && !getEmbeddedEphemerisEpoch() && gridStart >= OUTER_START_MS && gridEnd <= OUTER_END_MS;
  const houseCusps = scanHouses ? natal.houses.map((house) => house.longitude) : [];
  const transitTargets = scanTransits ? natalPoints.flatMap((point) => aspectTargets.map(({ rule, offset }) => ({
    point, rule, target: norm(point.longitude + offset), direction: offset < 0 ? 'negative' : 'positive',
  }))) : [];
  const natalTargets = [...transitTargets.map(({ target }) => target), ...houseCusps];
  for (const body of selected) {
    const targets = !scanSigns ? [] : useIndex && isIndexedOuterPlanet(body)
      ? signBoundaries.filter((longitude) => findOuterPlanetWindows(body, gridStart, gridEnd, longitude).length > 0)
      : signBoundaries;
    const luminary = body === 'sun' || body === 'moon';
    const reportStation = scanStations && !luminary;
    const indexed = embedded && !luminary ? westernStations(body, gridStart, gridEnd) : undefined;
    if (reportStation && indexed) {
      for (const { at, direction } of indexed) add(at, { kind: 'station', moving: body, movingName: labels[body], direction });
    }
    if ((!reportStation || indexed) && !natalTargets.length && !targets.length) continue;
    const sample = sampler(body);
    const velocity = (time: number) => speed(body, time);
    const scan = scanGrid(longitudesAt(body), sample, accelerationOf(body), [...natalTargets, ...targets],
      embedded && luminary ? undefined : velocity, body === 'true_node' ? undefined : planetStationBand, reportStation && !indexed ? (time) => {
        // 内置真交点优先按解析速度，外部采样器使用其自身速度。
        // 变号定位仍用原日速，判向复核则用实际黄经在根两侧的净移动。
        if (embedded && body === 'true_node') {
          const after = signedDegreesDifference(sample(time + nodeProbe), sample(time));
          add(time, { kind: 'station', moving: body, movingName: labels[body], direction: after < 0 ? 'retrograde' : 'direct' });
          return;
        }
        if (embedded) time = refinePlanetStation(time, jd => {
          countSample?.(body, jd);
          return engine.longitude(body, jd);
        });
        const before = velocity(time - 60_000), after = velocity(time + 60_000);
        if (before * after < 0) add(time, { kind: 'station', moving: body, movingName: labels[body], direction: after < 0 ? 'retrograde' : 'direct' });
      } : undefined, body === 'true_node' && embedded && !indexed ? absoluteNodeCuts(sample, velocity, step) : undefined,
      indexed?.map(turn => turn.at));
    scan((left, right, from, to, monotone, stations) => {
      const arc = signedDegreesDifference(to, from);
      const direction = arc < 0 ? 'retrograde' : 'direct';
      // 同一弧内，合天顶与过十宫头等可能对应完全相同的目标。只复用同一落秒策略、
      // 同一残差的根。跨停驻分段、近切点需完整二分的分支及实际事件均保持独立。
      let roots: Map<number, number | null> | undefined;
      const solve = (before: number, after: number, roundOnly: boolean) => {
        if (roundOnly && roots?.has(before)) return roots.get(before)!;
        const root = refineCrossing(sample, left, right, from, before, after, roundOnly, accelerationOf(body));
        if (roundOnly) (roots ??= new Map()).set(before, root);
        return root;
      };
      // Lift the right endpoint onto the left endpoint's angular branch. A
      // normalized right endpoint could look like a crossing at the antipode.
      for (const { point, rule, target, direction } of transitTargets) {
        const before = signedDegreesDifference(from, target), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        const t = solve(before, after, true);
        if (t !== null) add(t, { kind: 'transit_aspect', moving: body, movingName: labels[body], target: point.id, targetName: point.name, aspect: rule.type, aspectName: rule.label, direction });
      }
      if (arc === 0) return;
      const leftStation = stations.has(left), rightStation = stations.has(right);
      for (const boundary of targets) {
        const before = signedDegreesDifference(from, boundary), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        // A stationary touch at a cusp does not enter the other interval.
        if ((leftStation && Math.abs(before) <= 1e-10) ||
            (rightStation && shortestArcDegrees(to, boundary) <= 1e-10)) continue;
        const sign = boundary / 30;
        const t = solve(before, after, (monotone || Boolean(indexed)) && Math.abs(before) >= 1e-10 && Math.abs(after) >= 1e-10);
        if (t !== null) add(t, { kind: 'sign_ingress', moving: body, movingName: labels[body], sign: signs[(sign + (arc < 0 ? 11 : 0)) % 12], direction });
      }
      for (let index = 0; index < houseCusps.length; index++) {
        const cusp = houseCusps[index];
        const before = signedDegreesDifference(from, cusp), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        if ((leftStation && Math.abs(before) <= 1e-10) ||
            (rightStation && shortestArcDegrees(to, cusp) <= 1e-10)) continue;
        const t = solve(before, after, (monotone || Boolean(indexed)) && Math.abs(before) >= 1e-10 && Math.abs(after) >= 1e-10);
        if (t !== null) {
          const house = houseAfterCusp(houseCusps, index, arc < 0 ? -1 : 1);
          add(t, { kind: 'house_ingress', moving: body, movingName: labels[body], house, direction });
        }
      }
    });
  }
  const scanPair = (first: Body, second: Body, phases: boolean) => {
    const sample = sampler(first, second);
    const relative = (t: number) => speed(first, t) - speed(second, t);
    const includeSky = scanSky && (!phases || (selected.includes(first) && selected.includes(second)));
    const targets = includeSky ? aspectTargets : phaseTargets;
    const addPhase = (t: number, phase: string) => {
      // Reserve room for exact phase refinement and the natal touch list.
      budget?.charge(400);
      const moon = longitude('moon', t);
      const touches = natalPoints.filter((p) => ['sun', 'moon', 'asc', 'mc', 'true_node', 'south_node'].includes(p.id)).flatMap((p) => {
        const separation = shortestArcDegrees(moon, p.longitude);
        return rules.filter((rule) => [0, 90, 180].includes(rule.angle)).flatMap((rule) => Math.abs(separation - rule.angle) <= 3 ? [{ point: p.id, pointName: p.name, aspect: rule.label, deviation: Math.abs(separation - rule.angle) }] : []);
      }).sort((a, b) => a.deviation - b.deviation);
      add(t, { kind: 'moon_phase', moving: first, movingName: labels[first], target: second, targetName: labels[second], phase, touches });
    };
    if (phases && embedded && !includeSky) {
      // 仅需朔弦望时，直接在原用户页格定位，只有星历证据不足的页才重新采样。
      const roots = phaseTargets.map(({ offset, phase }) => ({
        phase, t: indexedPhaseRoot(times, gridStart, gridEnd, offset, t => signedDegreesDifference(sample(t), offset)),
      }));
      if (roots.every(root => root.t !== undefined)) {
        for (const { phase, t } of roots) if (phase && typeof t === 'number') addPhase(t, phase);
        return;
      }
    }
    const firstAt = longitudesAt(first), secondAt = longitudesAt(second);
    // The embedded Moon moves eastward faster than every other selected body.
    // Keep the station scan for callers supplying their own ephemeris samples.
    const scan = scanGrid((i) => firstAt(i) - secondAt(i), sample, accelerationOf(first) + accelerationOf(second),
      includeSky ? skyOffsets : phaseOffsets, embedded && (first === 'moon' || second === 'moon') ? undefined : relative,
      first === 'true_node' || second === 'true_node' ? undefined : planetStationBand,
      undefined, undefined, undefined, true);
    scan((left, right, from, to, _monotone, _stations, singleRoot) => {
      const arc = signedDegreesDifference(to, from);
      for (const { rule, offset, phase: lunarPhase } of targets) {
        const before = signedDegreesDifference(from, offset), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        const phase = phases && lunarPhase;
        const indexed = embedded && phase ? indexedPhaseRoot(times, left, right, offset,
          t => before + signedDegreesDifference(sample(t), from))
          : embedded && singleRoot ? bracketedAngleSecond(first, second, offset, left, right) : undefined;
        const t = indexed ?? refineCrossing(sample, left, right, from, before, after, !phase,
          accelerationOf(first) + accelerationOf(second), embedded && Boolean(phase));
        if (t === null) continue;
        if (includeSky) add(t, { kind: 'sky_aspect', moving: first, movingName: labels[first], target: second, targetName: labels[second], aspect: rule.type, aspectName: rule.label, direction: offset < 0 ? 'negative' : 'positive' });
        if (scanPhases && phase) addPhase(t, phase);
      }
    });
  };
  if (scanSky) for (let i = 0; i < selected.length; i++) for (let j = i + 1; j < selected.length; j++) {
    const first = selected[i], second = selected[j];
    if ((first === 'sun' && second === 'moon') || (first === 'moon' && second === 'sun')) continue;
    scanPair(first, second, false);
  }
  if (scanPhases || (scanSky && selected.includes('sun') && selected.includes('moon'))) scanPair('moon', 'sun', true);
  if (selectedKinds.includes('eclipse')) {
    // 索引也保留页边界外侧的取整余量，归属统一由 add 按整秒判定。
    const indexed = embedded ? indexedEclipses(cursor - 1000, end + 1000) : undefined;
    const maxima = indexed ?? realtimeEclipses(cursor, end, budget && countAstrolabePeriodSamples(budget, 0.65));
    for (const { at, eclipse } of maxima) {
      const solar = eclipse.startsWith('solar_');
      add(at, { kind: 'eclipse', moving: solar ? 'sun' : 'moon', movingName: solar ? '太阳' : '月亮',
        target: solar ? 'moon' : 'sun', targetName: solar ? '月亮' : '太阳', eclipse });
    }
  }
  events.sort((a, b) => a.utcTimestamp - b.utcTimestamp || a.kind.localeCompare(b.kind) || (a.moving ?? '').localeCompare(b.moving ?? '') || (a.target ?? '').localeCompare(b.target ?? ''));
  return { scope: { start: new Date(scopeStart).toISOString(), end: new Date(scopeEnd).toISOString(), endExclusive: true as const },
    page: { start: new Date(cursor).toISOString(), end: new Date(end).toISOString(), endExclusive: true as const, pageDays, nextCursor: end < scopeEnd ? new Date(end).toISOString() : null },
    bodies: [...selected], kinds: [...selectedKinds], sampleHours: 6, events,
    limitations: ['以6小时为基础分段，按速度转向拆段并数值求根，真交点及其相对运动在可能折返处继续细分。结果按秒归属半开窗口，极近的双折返仍需独立核验。',
      ...(events.some(e => e.kind === 'station' && e.moving === 'true_node') ? [nodeTurnPrecision] : []),
      '朔望和交食分别列出；交食为全球事件，不代表出生地可见。', '事件列表不等于现实事件或固定应期；须按 nextCursor 读取全部页面。'] };
}

