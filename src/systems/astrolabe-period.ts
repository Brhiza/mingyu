import { DAY_MS as day, timestampToJulianDay as toJd, julianDayToTimestamp as toMs } from './astronomy/ephemeris';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH as labels } from './astrology/constants';
import { countAstrolabePeriodSamples, createRemoteAstrolabePeriodBudget, createRemoteLegacyAstrolabePeriodBudget, DEFAULT_ASTROLABE_PERIOD_BODIES } from '../worker-budget';
import { DEG, jdTT, lunarPhases, mod, solarEclipses, lunarEclipses } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schema';
import type { Natal } from './astrolabe-flow';
import { createTimezoneOffsetReader, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './huangji/civil-time';
import { houseAfterCusp, houseAt } from './astrology/geometry';
import { normalizeDegrees as norm, signedDegreesDifference, shortestArcDegrees } from './astronomy/circle-math';
import { findOuterPlanetWindows, isIndexedOuterPlanet, OUTER_START_MS, OUTER_END_MS } from './astronomy/outer-planet-index';
import { bracketedRoot } from './astronomy/root-finder';

type Input = z.infer<typeof astrolabeIndependentInput>;
type Period = NonNullable<NonNullable<Input['flow']>['period']>;
type Kind = NonNullable<Period['kinds']>[number];
type Body = NonNullable<Period['bodies']>[number];
type Event = { kind: Kind; utcTimestamp: number; utcDateTime: string; localDateTime: string; timezone: number; moving?: Body; movingName?: string; target?: string; targetName?: string; aspect?: string; aspectName?: string; direction?: string; sign?: string; house?: number; phase?: string; eclipse?: string; touches?: Array<{ point: string; pointName: string; aspect: string; deviation: number }> };
const engine = embeddedEphemeris;
const bodies: readonly Body[] = DEFAULT_ASTROLABE_PERIOD_BODIES;
const kinds: Kind[] = ['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress', 'moon_phase', 'eclipse'];
const rules = [{ id: 'conjunction', name: '合相', angle: 0 }, { id: 'sextile', name: '六合', angle: 60 }, { id: 'square', name: '刑相', angle: 90 }, { id: 'trine', name: '拱相', angle: 120 }, { id: 'opposition', name: '冲相', angle: 180 }] as const;
const offsets = (angle: number) => angle === 0 || angle === 180 ? [angle] : [angle, -angle];
const aspectTargets = rules.flatMap((rule) => offsets(rule.angle).map((offset) => ({
  rule, offset, phase: offset === 0 ? '朔' : offset === 90 ? '上弦' : offset === 180 ? '望' : offset === -90 ? '下弦' : null,
})));
const phaseTargets = aspectTargets.filter(({ phase }) => phase !== null);
const skyOffsets = aspectTargets.map(({ offset }) => offset);
const phaseOffsets = phaseTargets.map(({ offset }) => offset);

const signBoundaries = signs.map((_, index) => index * 30);
const speedHalfStep = 1 / 1440;
// The true node is itself derived numerically. Keep a wider part of the
// original bisection path for its finite-difference speed.
const planetStationBand = 2_000;
// Conservative upper bounds on apparent longitude curvature (degrees/day²)
// for the embedded ephemeris over 1900–2100. These leave over threefold
// headroom over the largest half-day second differences in that interval.
const maxAcceleration: Record<Body, number> = {
  sun: 0.004, moon: 2, mercury: 0.75, venus: 0.2, mars: 0.075,
  jupiter: 0.016, saturn: 0.009, uranus: 0.004, neptune: 0.003, pluto: 0.0025, true_node: 0.2,
};
const embeddedSamples = new WeakSet<object>();
const sampleLimit = 2048;
const eclipsePages = new Map<string, { solar: ReturnType<typeof solarEclipses>; lunar: ReturnType<typeof lunarEclipses>; cost: number }>();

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

export function createAstrolabePeriodCache(longitude = createLongitudeCache()) {
  const speeds = new Map<Body, Map<number, number>>();
  const samples = {
    longitude: (body: Body, time: number) => longitude(body, toJd(time)),
    speed: (body: Body, time: number) => {
      let byTime = speeds.get(body);
      if (!byTime) speeds.set(body, byTime = new Map());
      let value = byTime.get(time);
      if (value === undefined) {
        const jd = toJd(time);
        const h = speedHalfStep;
        value = signedDegreesDifference(longitude(body, jd + h), longitude(body, jd - h)) / (2 * h);
        if (byTime.size >= sampleLimit) byTime.delete(byTime.keys().next().value!);
        byTime.set(time, value);
      }
      return value;
    },
  };
  embeddedSamples.add(samples);
  return samples;
}

// Ephemeris samples depend only on body and UTC time. Reuse them across
// different natal charts without retaining chart data, events, or input objects.
const defaultLongitude = createLongitudeCache();
const defaultSamples = createAstrolabePeriodCache(defaultLongitude);

function chordCanTurn(arc: number, days: number, acceleration: number) {
  // Each endpoint's centered speed is an average over ±1 minute. Its
  // distance from the chord's mean speed is bounded by A * (days + h) / 2.
  return Math.abs(arc) <= acceleration * days * (days + speedHalfStep) / 2 + 1e-9;
}

function chordCanReach(from: number, arc: number, days: number, acceleration: number, targets: readonly number[]) {
  // The deviation from linear interpolation is at most A * days² / 8.
  const margin = acceleration * days * days / 8 + 1e-9;
  const low = Math.min(0, arc) - margin, high = Math.max(0, arc) + margin;
  return targets.some((target) => {
    const delta = signedDegreesDifference(target, from);
    return delta >= low && delta <= high;
  });
}

function gridRoot(sample: (time: number) => number, left: number, right: number, before: number, after: number, band = 160) {
  if (before * after < 0) {
    let previous = left, previousValue = before, current = right, value = after;
    for (let i = 0; i < 5; i++) {
      const estimate = current - value * ((current - previous) / (value - previousValue));
      if (!(estimate > left && estimate < right)) break;
      if (Math.abs(estimate - current) < band / 2) {
        // Reconstruct a cell on the original bisection path. For a single
        // sign change, matching signs certify every skipped bisection step.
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
        break;
      }
      previous = current; previousValue = value;
      current = estimate; value = sample(current);
    }
  }
  return bracketedRoot(sample, left, right, 10, before, after);
}

function canHaveEclipse(ephemeris: typeof engine, cursor: number, end: number, angle: number) {
  // Caelus minimizes within 0.4 day of syzygy. Include the rounded-second
  // boundary and leave slack for its numerical syzygy root.
  const left = toJd(cursor) - 0.41, right = toJd(end) + 0.41;
  const elongation = (jd: number) => ephemeris.longitude('moon', jd) - ephemeris.longitude('sun', jd);
  const from = elongation(left), before = signedDegreesDifference(from, angle);
  const after = before + signedDegreesDifference(elongation(right), from);
  if (before > 0 || after < 0) return false;
  const guess = left - before * (right - left) / (after - before);
  // Elongation advances by more than 9°/day, while lunar latitude varies
  // by less than 2°/day. The shadow geometry requires |latitude| < 1.8°.
  const error = Math.abs(signedDegreesDifference(elongation(guess), angle)) / 9;
  const latitude = ephemeris.ecliptic('moon', jdTT(guess))[1] / DEG;
  return Math.abs(latitude) <= 1.8 + 2 * (error + 0.41);
}

/** Scan one bounded page on a fixed UTC grid; end is exclusive. */
export function scanAstrolabePeriod(period: Period, birth: Input['birth'], natal: Natal, samples = defaultSamples) {
  const scopeStart = Date.parse(period.start), scopeEnd = Date.parse(period.end), cursor = period.cursor ? Date.parse(period.cursor) : scopeStart;
  const pageDays = period.pageDays ?? 7, pageMs = pageDays * day;
  if (scopeEnd <= scopeStart || scopeEnd - scopeStart > 370 * day) throw new Error('周期终点须晚于起点，且整个周期不得超过 370 日。');
  if (scopeStart < Date.UTC(1900, 0, 1) || scopeEnd > Date.UTC(2101, 0, 1)) throw new Error('周期窗口须位于 UTC 1900-01-01 至 2101-01-01 之间。');
  if (cursor < scopeStart || cursor >= scopeEnd || (cursor - scopeStart) % pageMs !== 0) throw new Error('周期游标须在范围内且按当前 pageDays 对齐；建议使用返回的 nextCursor。');
  const end = Math.min(scopeEnd, cursor + pageMs), selected = period.bodies ?? bodies, selectedKinds = period.kinds ?? kinds;
  const scanTransits = selectedKinds.includes('transit_aspect');
  const scanSky = selectedKinds.includes('sky_aspect');
  const scanPhases = selectedKinds.includes('moon_phase');
  const natalPoints = scanTransits || scanPhases
    ? [...natal.points.filter((p) => bodies.includes(p.id as Body)), ...natal.derived.filter((p) => p.id === 'south_node'), ...natal.angles.filter((p) => p.id === 'asc' || p.id === 'mc')]
    : [];
  const embedded = embeddedSamples.has(samples);
  const budget = embedded && typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__
    ? createRemoteAstrolabePeriodBudget(Boolean(birth.timeZoneId || birth.useTrueSolarTime),
        natal.points.some(({ id }) => id === 'ceres'), (scanTransits || scanSky) ? (selected.includes('moon') ? 'lunar' : 'planetary') : undefined)
    : undefined;
  const countSample = budget && countAstrolabePeriodSamples(budget);
  const longitude = countSample ? (body: Body, time: number) => {
    countSample(body, toJd(time));
    return samples.longitude(body, time);
  } : samples.longitude;
  const speed = countSample ? (body: Body, time: number) => {
    const jd = toJd(time);
    countSample(body, jd + speedHalfStep);
    countSample(body, jd - speedHalfStep);
    return samples.speed(body, time);
  } : samples.speed;
  // The legacy midpoint was at most 5 ms from a bracketed root. Reuse its
  // rounded second only when the whole uncertainty stays inside that second.
  const aspectRoot = (left: number, right: number, f: (t: number) => number, a: number, b: number) => {
    if (Math.abs(a) < 1e-10) return left;
    if (Math.abs(b) < 1e-10) return right;
    let previous = left, previousValue = a, current = right, value = b;
    for (let i = 0; i < 6; i++) {
      const estimate = current - value * ((current - previous) / (value - previousValue));
      if (!(estimate > left && estimate < right)) break;
      if (Math.abs(estimate - current) < 100) {
        const second = Math.round(estimate / 1000) * 1000;
        const lo = second - 490, hi = second + 490;
        if (lo > left && hi < right && Math.sign(f(lo)) === Math.sign(a) && Math.sign(f(hi)) === Math.sign(b)) return second;
        break;
      }
      previous = current; previousValue = value;
      current = estimate; value = f(current);
    }
    return bracketedRoot(f, left, right, 10, a, b);
  };
  const refineCrossing = (sample: (t: number) => number, left: number, right: number,
    from: number, before: number, after: number, roundOnly: boolean, exactFast = false) => {
    const residual = (time: number) => before + signedDegreesDifference(sample(time), from);
    return roundOnly ? aspectRoot(left, right, residual, before, after)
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
    targets: readonly number[], velocity: ((time: number) => number) | undefined, stationBand: number | undefined, reportStation?: (time: number) => void) => {
    const cells: Array<{ left: number; right: number; from: number; to: number; station: number | null; monotone: boolean }> = [];
    const stations = new Set<number>();
    // Reject whole groups of cells with their endpoint bounds. Surviving
    // leaves retain the original six-hour endpoints and station brackets.
    const visit = (first: number, last: number) => {
      const left = times[first], right = times[last], days = (right - left) / day;
      const from = at(first), to = at(last), arc = signedDegreesDifference(to, from);
      const canTurn = velocity && (!embedded || chordCanTurn(arc, days, acceleration));
      const canCross = targets.length && (!embedded || chordCanReach(from, arc, days, acceleration, targets));
      if (!(canCross || (reportStation && canTurn))) return;
      if (last - first > 1) {
        const middle = (first + last) >>> 1;
        visit(first, middle);
        visit(middle, last);
        return;
      }
      let station = null;
      if (canTurn) {
        const before = velocity(left), after = velocity(right);
        // True-node speed can reverse more than once in a six-hour cell.
        station = embedded && stationBand !== undefined ? gridRoot(velocity, left, right, before, after, stationBand)
          : bracketedRoot(velocity, left, right, 10, before, after);
      }
      if (station !== null && !stations.has(station)) {
        stations.add(station);
        reportStation?.(station);
      }
      if (canCross) cells.push({ left, right, from, to, station, monotone: embedded && !canTurn });
    };
    visit(0, times.length - 1);
    return (crossings: (left: number, right: number, from: number, to: number, monotone: boolean, stations: ReadonlySet<number>) => void) => {
      for (const { left, right, from, to, station, monotone } of cells) {
        if (station !== null && station > left && station < right) {
          const turn = sample(station);
          crossings(left, station, from, turn, false, stations);
          crossings(station, right, turn, to, false, stations);
        } else crossings(left, right, from, to, monotone, stations);
      }
    };
  };
  const scanSigns = selectedKinds.includes('sign_ingress');
  const scanHouses = selectedKinds.includes('house_ingress');
  const scanStations = selectedKinds.includes('station');
  const gridStart = times[0], gridEnd = times.at(-1)!;
  const useIndex = embedded && gridStart >= OUTER_START_MS && gridEnd <= OUTER_END_MS;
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
    const reportStation = scanStations && !luminary && (body !== 'true_node' || period.bodies?.includes(body));
    if (!reportStation && !natalTargets.length && !targets.length) continue;
    const sample = (t: number) => longitude(body, t);
    const velocity = (time: number) => speed(body, time);
    const scan = scanGrid(longitudesAt(body), sample, maxAcceleration[body], [...natalTargets, ...targets],
      embedded && luminary ? undefined : velocity, body === 'true_node' ? undefined : planetStationBand, reportStation ? (time) => {
        const before = velocity(time - 60_000), after = velocity(time + 60_000);
        if (before * after < 0) add(time, { kind: 'station', moving: body, movingName: labels[body], direction: after < 0 ? 'retrograde' : 'direct' });
      } : undefined);
    scan((left, right, from, to, monotone, stations) => {
      const arc = signedDegreesDifference(to, from);
      const direction = arc < 0 ? 'retrograde' : 'direct';
      // Lift the right endpoint onto the left endpoint's angular branch. A
      // normalized right endpoint could look like a crossing at the antipode.
      for (const { point, rule, target, direction } of transitTargets) {
        const before = signedDegreesDifference(from, target), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        const t = refineCrossing(sample, left, right, from, before, after, true);
        if (t !== null) add(t, { kind: 'transit_aspect', moving: body, movingName: labels[body], target: point.id, targetName: point.name, aspect: rule.id, aspectName: rule.name, direction });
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
        const t = refineCrossing(sample, left, right, from, before, after, monotone && Math.abs(before) >= 1e-10 && Math.abs(after) >= 1e-10);
        if (t !== null) add(t, { kind: 'sign_ingress', moving: body, movingName: labels[body], sign: signs[(sign + (arc < 0 ? 11 : 0)) % 12], direction });
      }
      for (let index = 0; index < houseCusps.length; index++) {
        const cusp = houseCusps[index];
        const before = signedDegreesDifference(from, cusp), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        if ((leftStation && Math.abs(before) <= 1e-10) ||
            (rightStation && shortestArcDegrees(to, cusp) <= 1e-10)) continue;
        const t = refineCrossing(sample, left, right, from, before, after, monotone && Math.abs(before) >= 1e-10 && Math.abs(after) >= 1e-10);
        if (t !== null) {
          const house = houseAfterCusp(houseCusps, index, arc < 0 ? -1 : 1);
          add(t, { kind: 'house_ingress', moving: body, movingName: labels[body], house, direction });
        }
      }
    });
  }
  const scanPair = (first: Body, second: Body, phases: boolean) => {
    const sample = (t: number) => longitude(first, t) - longitude(second, t);
    const relative = (t: number) => speed(first, t) - speed(second, t);
    const includeSky = scanSky && (!phases || (selected.includes(first) && selected.includes(second)));
    const targets = includeSky ? aspectTargets : phaseTargets;
    const firstAt = longitudesAt(first), secondAt = longitudesAt(second);
    // The embedded Moon moves eastward faster than every other selected body.
    // Keep the station scan for callers supplying their own ephemeris samples.
    const scan = scanGrid((i) => firstAt(i) - secondAt(i), sample, maxAcceleration[first] + maxAcceleration[second],
      includeSky ? skyOffsets : phaseOffsets, embedded && (first === 'moon' || second === 'moon') ? undefined : relative,
      first === 'true_node' || second === 'true_node' ? undefined : planetStationBand);
    scan((left, right, from, to) => {
      const arc = signedDegreesDifference(to, from);
      for (const { rule, offset, phase: lunarPhase } of targets) {
        const before = signedDegreesDifference(from, offset), after = before + arc;
        if (Math.sign(before) === Math.sign(after)) continue;
        const phase = phases && lunarPhase;
        const t = refineCrossing(sample, left, right, from, before, after, !phase, embedded && Boolean(phase));
        if (t === null) continue;
        if (includeSky) add(t, { kind: 'sky_aspect', moving: first, movingName: labels[first], target: second, targetName: labels[second], aspect: rule.id, aspectName: rule.name, direction: offset < 0 ? 'negative' : 'positive' });
        if (scanPhases && phase) {
          // Reserve room for exact phase refinement and the natal touch list.
          budget?.charge(400);
          const moon = longitude('moon', t);
          const touches = natalPoints.filter((p) => ['sun', 'moon', 'asc', 'mc', 'true_node', 'south_node'].includes(p.id)).flatMap((p) => {
            const separation = shortestArcDegrees(moon, p.longitude);
            return rules.filter((rule) => [0, 90, 180].includes(rule.angle)).flatMap((rule) => Math.abs(separation - rule.angle) <= 3 ? [{ point: p.id, pointName: p.name, aspect: rule.name, deviation: Math.abs(separation - rule.angle) }] : []);
          }).sort((a, b) => a.deviation - b.deviation);
          add(t, { kind: 'moon_phase', moving: first, movingName: labels[first], target: second, targetName: labels[second], phase, touches });
        }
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
    const key = `${cursor}:${end}`;
    let hits = eclipsePages.get(key);
    if (hits) budget?.charge(hits.cost);
    else {
      const startJd = toJd(cursor) - 0.75, endJd = toJd(end) + 0.75;
      const before = budget?.used ?? 0;
      // Eclipse geometry evaluates Sun and Moon at the same instants and
      // reuses the embedded frame across both evaluations.
      const countEclipseSample = budget && countAstrolabePeriodSamples(budget, 0.65);
      const ephemeris: typeof engine = countEclipseSample ? Object.assign(Object.create(engine), {
        ecliptic(body: string, jde: number) {
          countEclipseSample(body, jde);
          return engine.ecliptic(body, jde);
        },
      }) : engine;
      const solar = canHaveEclipse(ephemeris, cursor, end, 0) ? solarEclipses(ephemeris, startJd, endJd) : [];
      const lunar = canHaveEclipse(ephemeris, cursor, end, 180) ? lunarEclipses(ephemeris, startJd, endJd) : [];
      hits = {
        solar, lunar, cost: (budget?.used ?? 0) - before,
      };
      if (eclipsePages.size >= 32) eclipsePages.delete(eclipsePages.keys().next().value!);
      eclipsePages.set(key, hits);
    }
    for (const event of hits.solar) add(toMs(event.tMax), { kind: 'eclipse', moving: 'sun', movingName: '太阳', target: 'moon', targetName: '月亮', eclipse: `solar_${event.type}` });
    for (const event of hits.lunar) add(toMs(event.tMax), { kind: 'eclipse', moving: 'moon', movingName: '月亮', target: 'sun', targetName: '太阳', eclipse: `lunar_${event.type}` });
  }
  events.sort((a, b) => a.utcTimestamp - b.utcTimestamp || a.kind.localeCompare(b.kind) || (a.moving ?? '').localeCompare(b.moving ?? '') || (a.target ?? '').localeCompare(b.target ?? ''));
  return { scope: { start: new Date(scopeStart).toISOString(), end: new Date(scopeEnd).toISOString(), endExclusive: true as const },
    page: { start: new Date(cursor).toISOString(), end: new Date(end).toISOString(), endExclusive: true as const, pageDays, nextCursor: end < scopeEnd ? new Date(end).toISOString() : null },
    bodies: [...selected], kinds: [...selectedKinds], sampleHours: 6, events,
    limitations: ['逐 6 小时取样并在速度转向处补点与求根；结果按秒归属半开窗口，接近停滞的极端情况仍需独立核验。', '朔望和交食分别列出；交食为全球事件，不代表出生地可见。', '事件列表不等于现实事件或固定应期；须按 nextCursor 读取全部页面。'] };
}

/** Exact pre-upgrade (`a791a181`) period scanner used solely for verifying archived legacy results. */
export function scanLegacyAstrolabePeriod(period: Period, birth: Input['birth'], natal: Natal) {
  const scopeStart = Date.parse(period.start), scopeEnd = Date.parse(period.end), cursor = period.cursor ? Date.parse(period.cursor) : scopeStart;
  const pageDays = period.pageDays ?? 7, pageMs = pageDays * day;
  if (scopeEnd <= scopeStart || scopeEnd - scopeStart > 370 * day) throw new Error('周期终点须晚于起点，且整个周期不得超过 370 日。');
  if (scopeStart < Date.UTC(1900, 0, 1) || scopeEnd > Date.UTC(2101, 0, 1)) throw new Error('周期窗口须位于 UTC 1900-01-01 至 2101-01-01 之间。');
  if (cursor < scopeStart || cursor >= scopeEnd || (cursor - scopeStart) % pageMs !== 0) throw new Error('周期游标须在范围内且按当前 pageDays 对齐；建议使用返回的 nextCursor。');
  const end = Math.min(scopeEnd, cursor + pageMs), selected = period.bodies ?? bodies, selectedKinds = period.kinds ?? kinds;
  const natalPoints = [...natal.points.filter((p) => bodies.includes(p.id as Body)), ...natal.derived.filter((p) => p.id === 'south_node'), ...natal.angles.filter((p) => p.id === 'asc' || p.id === 'mc')];
  const budget = typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__
    ? createRemoteLegacyAstrolabePeriodBudget() : undefined;
  const countSample = budget && countAstrolabePeriodSamples(budget);
  const rawLon = countSample ? (body: string, jd: number) => {
    countSample(body, jd);
    return defaultLongitude(body, jd);
  } : defaultLongitude;
  // Phase and eclipse helpers also evaluate ephemeris samples. Keep their
  // historical brackets and charge those evaluations to the same budget.
  const countEclipseSample = budget && countAstrolabePeriodSamples(budget);
  const ephemeris: typeof engine = Object.assign(Object.create(engine), {
    longitude: rawLon,
    ecliptic(body: string, jde: number) {
      countEclipseSample?.(body, jde);
      return engine.ecliptic(body, jde);
    },
  });
  const longitude = (body: Body, time: number) => rawLon(body, toJd(time));
  const speed = (body: Body, time: number) => {
    const jd = toJd(time);
    return (mod(rawLon(body, jd + 0.25) - rawLon(body, jd - 0.25) + 540, 360) - 180) / 0.5;
  };
  const legacyNorm = (n: number) => ((n % 360) + 360) % 360;
  const wrap = (n: number) => legacyNorm(n + 180) - 180;
  const root = (left: number, right: number, f: (t: number) => number) => {
    let a = left, b = right, av = f(a), bv = f(b);
    if (Math.abs(av) < 1e-10) return a;
    if (Math.abs(bv) < 1e-10) return b;
    for (let i = 0; i < 45 && b - a > 10; i++) {
      const mid = (a + b) / 2, value = f(mid);
      if (Math.sign(av) === Math.sign(value)) { a = mid; av = value; } else { b = mid; bv = value; }
    }
    return (a + b) / 2;
  };
  const aspectRoot = (left: number, right: number, f: (t: number) => number, a: number, b: number) => {
    if (Math.abs(a) < 1e-10) return left;
    if (Math.abs(b) < 1e-10) return right;
    let previous = left, previousValue = a, current = right, value = b;
    for (let i = 0; i < 6; i++) {
      const estimate = current - value * ((current - previous) / (value - previousValue));
      if (!(estimate > left && estimate < right)) break;
      if (Math.abs(estimate - current) < 100) {
        const second = Math.round(estimate / 1000) * 1000;
        const lo = second - 490, hi = second + 490;
        if (lo > left && hi < right && Math.sign(f(lo)) === Math.sign(a) && Math.sign(f(hi)) === Math.sign(b)) return second;
        break;
      }
      previous = current; previousValue = value;
      current = estimate; value = f(current);
    }
    return root(left, right, f);
  };
  const crosses = (a: number, b: number) => (Math.abs(a) < 1e-10 || Math.abs(b) < 1e-10 || Math.sign(a) !== Math.sign(b)) && Math.abs(a - b) < 180 && !(Math.abs(a) < 1e-10 && Math.abs(b) < 1e-10);
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => birth.timezone!;
  const events: Event[] = [], seen = new Set<string>();
  const add = (raw: number, fields: Omit<Event, 'utcTimestamp' | 'utcDateTime' | 'localDateTime' | 'timezone'>) => {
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
  const turns = new Map<Body, number[]>();
  if (selectedKinds.some((kind) => ['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress'].includes(kind))) {
    for (const body of selected) {
      const found: number[] = [];
      for (let i = 1; i < times.length; i++) {
        const left = times[i - 1], right = times[i], a = speed(body, left), b = speed(body, right);
        if (!crosses(a, b)) continue;
        const time = root(left, right, (t) => speed(body, t));
        if (!found.some((v) => Math.abs(v - time) < 1000)) found.push(time);
        if (selectedKinds.includes('station') && !['sun', 'moon', 'true_node'].includes(body)) {
          const before = speed(body, time - 60_000), after = speed(body, time + 60_000);
          if (before * after < 0) add(time, { kind: 'station', moving: body, movingName: labels[body], direction: after < 0 ? 'retrograde' : 'direct' });
        }
      }
      turns.set(body, found);
    }
  }
  const houseCusps = natal.houses.map((house) => house.longitude);
  for (const body of selected) {
    if (!selectedKinds.some((kind) => ['transit_aspect', 'sign_ingress', 'house_ingress'].includes(kind))) break;
    const frames = [...new Set([...times, ...(turns.get(body) ?? [])])].sort((a, b) => a - b);
    for (let i = 1; i < frames.length; i++) {
      const left = frames[i - 1], right = frames[i], from = longitude(body, left), to = longitude(body, right);
      const crossing = (target: number, roundOnly = false) => {
        const a = wrap(from - target), b = wrap(to - target);
        if (!crosses(a, b)) return null;
        const residual = (t: number) => wrap(longitude(body, t) - target);
        return roundOnly ? aspectRoot(left, right, residual, a, b) : root(left, right, residual);
      };
      if (selectedKinds.includes('transit_aspect')) for (const natalPoint of natalPoints) for (const rule of rules) for (const offset of offsets(rule.angle)) {
        const t = crossing(legacyNorm(natalPoint.longitude + offset), true);
        if (t !== null) add(t, { kind: 'transit_aspect', moving: body, movingName: labels[body], target: natalPoint.id, targetName: natalPoint.name, aspect: rule.id, aspectName: rule.name, direction: offset < 0 ? 'negative' : 'positive' });
      }
      if (selectedKinds.includes('sign_ingress')) for (let sign = 0; sign < 12; sign++) {
        const t = crossing(sign * 30); if (t === null) continue;
        const before = Math.floor(legacyNorm(longitude(body, t - 60_000)) / 30), after = Math.floor(legacyNorm(longitude(body, t + 60_000)) / 30);
        if (before !== after) add(t, { kind: 'sign_ingress', moving: body, movingName: labels[body], sign: signs[after], direction: speed(body, t) < 0 ? 'retrograde' : 'direct' });
      }
      if (selectedKinds.includes('house_ingress')) for (let index = 0; index < 12; index++) {
        const t = crossing(natal.houses[index].longitude); if (t === null) continue;
        const locate = (longitude: number) => houseAt(longitude, houseCusps);
        const before = locate(longitude(body, t - 60_000)), after = locate(longitude(body, t + 60_000));
        if (before && after && before !== after) add(t, { kind: 'house_ingress', moving: body, movingName: labels[body], house: after, direction: speed(body, t) < 0 ? 'retrograde' : 'direct' });
      }
    }
  }
  if (selectedKinds.includes('sky_aspect')) for (let i = 0; i < selected.length; i++) for (let j = i + 1; j < selected.length; j++) {
    const first = selected[i], second = selected[j];
    if ((first === 'sun' && second === 'moon') || (first === 'moon' && second === 'sun')) continue;
    const extra: number[] = [];
    for (let k = 1; k < times.length; k++) {
      const l = times[k - 1], r = times[k], relative = (t: number) => speed(first, t) - speed(second, t);
      if (crosses(relative(l), relative(r))) extra.push(root(l, r, relative));
    }
    const frames = [...new Set([...times, ...extra])].sort((a, b) => a - b);
    for (let k = 1; k < frames.length; k++) {
      const left = frames[k - 1], right = frames[k];
      for (const rule of rules) for (const offset of offsets(rule.angle)) {
        const residual = (t: number) => wrap(longitude(first, t) - longitude(second, t) - offset), a = residual(left), b = residual(right);
        if (crosses(a, b)) add(aspectRoot(left, right, residual, a, b), { kind: 'sky_aspect', moving: first, movingName: labels[first], target: second, targetName: labels[second], aspect: rule.id, aspectName: rule.name, direction: offset < 0 ? 'negative' : 'positive' });
      }
    }
  }
  if (selectedKinds.includes('moon_phase')) {
    const phaseNames: Record<string, string> = { new: '朔', first_quarter: '上弦', full: '望', last_quarter: '下弦' };
    for (const [jd, phase] of lunarPhases(ephemeris, toJd(cursor) - 0.5, toJd(end) + 0.5)) {
      const t = toMs(jd), moon = rawLon('moon', jd);
      const touches = natalPoints.filter((p) => ['sun', 'moon', 'asc', 'mc', 'true_node', 'south_node'].includes(p.id)).flatMap((p) => {
        const separation = Math.abs(wrap(moon - p.longitude));
        return [{ name: '合相', angle: 0 }, { name: '刑相', angle: 90 }, { name: '冲相', angle: 180 }].flatMap((rule) => Math.abs(separation - rule.angle) <= 3 ? [{ point: p.id, pointName: p.name, aspect: rule.name, deviation: Math.abs(separation - rule.angle) }] : []);
      }).sort((a, b) => a.deviation - b.deviation);
      add(t, { kind: 'moon_phase', moving: 'moon', movingName: '月亮', target: 'sun', targetName: '太阳', phase: phaseNames[phase], touches });
    }
  }
  if (selectedKinds.includes('eclipse')) {
    const startJd = toJd(cursor) - 0.75, endJd = toJd(end) + 0.75;
    for (const event of solarEclipses(ephemeris, startJd, endJd)) add(toMs(event.tMax), { kind: 'eclipse', moving: 'sun', movingName: '太阳', target: 'moon', targetName: '月亮', eclipse: `solar_${event.type}` });
    for (const event of lunarEclipses(ephemeris, startJd, endJd)) add(toMs(event.tMax), { kind: 'eclipse', moving: 'moon', movingName: '月亮', target: 'sun', targetName: '太阳', eclipse: `lunar_${event.type}` });
  }
  events.sort((a, b) => a.utcTimestamp - b.utcTimestamp || a.kind.localeCompare(b.kind) || (a.moving ?? '').localeCompare(b.moving ?? '') || (a.target ?? '').localeCompare(b.target ?? ''));
  return { scope: { start: new Date(scopeStart).toISOString(), end: new Date(scopeEnd).toISOString(), endExclusive: true as const },
    page: { start: new Date(cursor).toISOString(), end: new Date(end).toISOString(), endExclusive: true as const, pageDays, nextCursor: end < scopeEnd ? new Date(end).toISOString() : null },
    bodies: [...selected], kinds: [...selectedKinds], sampleHours: 6, events,
    limitations: ['逐 6 小时取样并在速度转向处补点与求根；结果按秒归属半开窗口，接近停滞的极端情况仍需独立核验。', '朔望和交食分别列出；交食为全球事件，不代表出生地可见。', '事件列表不等于现实事件或固定应期；须按 nextCursor 读取全部页面。'] };
}
