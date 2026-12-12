import reference from './data/cycles.json';
import { DAY_MS as MS_PER_DAY } from '../astronomy/ephemeris';
import { normalizeDegrees as mod360, signedDegreesDifference as signedAngleDiff } from '../astronomy/circle-math';
import { OUTER_START_MS, OUTER_END_MS, findOuterPlanetWindows } from '../astronomy/outer-planet-index';

// Observed longitude roundoff near embedded-ephemeris stations, in degrees.
// A sampled extremum inside this noise floor does not establish a sign.
const STATION_ROUNDOFF = reference.stationRoundoff;

export type ReturnBody = 'sun' | 'saturn' | 'uranus' | 'chiron';
export type ReturnComputeStatus = 'ok' | 'partial_range' | 'out_of_range' | 'not_found';

export interface ReturnPass {
  exactTimeUtc: string;
  exactTimeMs: number;
  longitude: number;
  direction: 'direct' | 'retrograde' | 'stationary';
}

export interface PlanetaryReturnResult {
  status: ReturnComputeStatus;
  body: ReturnBody;
  targetLongitude: number | null;
  windowStartUtc: string;
  windowEndUtc: string;
  passes: ReturnPass[];
  primaryPass: ReturnPass | null;
}

export type LongitudeAt = (body: ReturnBody, utcMs: number) => number;
type Sample = { time: number; difference: number };

function refineCrossing(first: Sample, last: Sample, at: (time: number) => Sample) {
  let left = first, right = last;
  let previous = left, current = right;
  for (let i = 0; right.time - left.time > 1; i++) {
    const estimate = Math.round(current.time - current.difference * (current.time - previous.time) / (current.difference - previous.difference));
    const next = estimate === current.time && i % 8 !== 7
      ? current.time + (current.time === left.time ? 1 : -1)
      : estimate > left.time && estimate < right.time && i % 8 !== 7
        ? estimate
        : Math.floor((left.time + right.time) / 2);
    const sample = at(next);
    if (sample.difference === 0) return sample;
    if (Math.sign(sample.difference) === Math.sign(left.difference)) left = sample;
    else right = sample;
    previous = current;
    current = sample;
  }
  return Math.abs(left.difference) <= Math.abs(right.difference) ? left : right;
}

function refineStation(start: number, end: number, at: (time: number) => Sample, isMaximum: boolean, seed?: number) {
  // Parabolic interpolation of the exact longitude near a station. Fall back to a
  // bracketed extremum search if the stationary point is close to a range endpoint.
  if (seed !== undefined) {
    let center = Math.round(seed);
    let refined: Sample | undefined;
    for (const radius of [7_200_000, 600_000, 30_000]) {
      if (center - radius < start || center + radius > end) break;
      const middle = at(center);
      const before = at(center - radius).difference - middle.difference;
      const after = at(center + radius).difference - middle.difference;
      const curvature = before + after;
      const shift = radius * (before - after) / (2 * curvature);
      if (!Number.isFinite(shift) || Math.abs(shift) > radius || (curvature < 0) !== isMaximum) break;
      center += Math.round(shift);
      refined = at(center);
    }
    if (refined) return refined;
  }
  let left = start, right = end;
  while (right - left > 1000) {
    const a = Math.floor((2 * left + right) / 3), b = Math.ceil((left + 2 * right) / 3);
    if ((at(a).difference < at(b).difference) === isMaximum) left = a;
    else right = b;
  }
  return at(Math.round((left + right) / 2));
}

export function findExactLongitudePasses(
  body: ReturnBody,
  targetLon: number | null,
  rawStartMs: number,
  rawEndMs: number,
  longitudeAt: LongitudeAt,
  stepDays = body === 'sun' ? 0.5 : 1,
  useOuterIndex = false,
): PlanetaryReturnResult {
  // The public return window is bounded by the generated 1900–2100 coverage.
  // The embedded VSOP and Chiron packs both cover this whole window.
  const start = Math.max(Math.ceil(rawStartMs), OUTER_START_MS);
  const end = Math.min(Math.floor(rawEndMs), OUTER_END_MS);
  const target = targetLon !== null && Number.isFinite(targetLon) ? mod360(targetLon) : null;
  const result: PlanetaryReturnResult = {
    body,
    targetLongitude: target,
    status: 'out_of_range',
    windowStartUtc: new Date(start <= end ? start : rawStartMs).toISOString(),
    windowEndUtc: new Date(start <= end ? end : rawEndMs).toISOString(),
    passes: [],
    primaryPass: null,
  };
  if (target === null || start > end) return result;

  const at = (time: number): Sample => ({ time, difference: signedAngleDiff(longitudeAt(body, time), target) });
  const addPass = ({ time, difference }: Sample, direction: ReturnPass['direction']) => {
    if (result.passes.at(-1)?.exactTimeMs === time) return;
    result.passes.push({ exactTimeUtc: new Date(time).toISOString(), exactTimeMs: time, longitude: mod360(target + difference), direction });
  };
  const crosses = (left: Sample, right: Sample) =>
    left.difference * right.difference < 0 && Math.abs(left.difference - right.difference) < 180;
  const scanMonotone = (left: Sample, right: Sample) => {
    const direction = right.difference >= left.difference ? 'direct' : 'retrograde';
    if (left.difference === 0) addPass(left, direction);
    if (crosses(left, right)) {
      addPass(refineCrossing(left, right, at), direction);
    }
    if (right.difference === 0) addPass(right, direction);
  };
  const scanSplit = (left: Sample, right: Sample, station: Sample) => {
    const roundoff = useOuterIndex && body !== 'sun' ? STATION_ROUNDOFF[body] : 0;
    const resolvedStationSign = Math.abs(station.difference) > roundoff;
    const hasCrossing = resolvedStationSign && (crosses(left, station) || crosses(station, right));
    if (!hasCrossing && Math.abs(station.difference) <= 2e-11) {
      addPass(station, 'stationary');
      return;
    }
    scanMonotone(left, station);
    scanMonotone(station, right);
  };

  const scanWindow = (from: number, to: number) => {
    const step = Math.max(1, Math.round(stepDays * MS_PER_DAY));
    const slope = (time: number) => signedAngleDiff(
      longitudeAt(body, Math.min(OUTER_END_MS, time + 1000)),
      longitudeAt(body, Math.max(OUTER_START_MS, time - 1000)),
    );
    let left = at(from);
    let leftSlope = body === 'sun' ? 1 : slope(from);
    while (left.time < to) {
      const right = at(Math.min(left.time + step, to));
      const rightSlope = body === 'sun' ? 1 : slope(right.time);
      if (leftSlope * rightSlope < 0 && Math.min(Math.abs(left.difference), Math.abs(right.difference)) < 10) {
        scanSplit(left, right, refineStation(left.time, right.time, at, leftSlope > 0));
      } else {
        scanMonotone(left, right);
      }
      left = right;
      leftSlope = rightSlope;
    }
    if (from === to) scanMonotone(left, left);
  };

  if (useOuterIndex && body !== 'sun') {
    for (const { startMs, endMs, stationSeedMs: seed, scanRequired } of findOuterPlanetWindows(body, start, end, target)) {
      if (scanRequired) {
        scanWindow(startMs, endMs);
        continue;
      }
      const left = at(startMs), right = at(endMs);
      if (seed === null) {
        scanMonotone(left, right);
        continue;
      }
      const stationStart = Math.max(OUTER_START_MS, Math.floor(seed - 7_200_000));
      const stationEnd = Math.min(OUTER_END_MS, Math.ceil(seed + 7_200_000));
      const isMaximum = at(stationStart).difference < at(Math.round(seed)).difference;
      const station = refineStation(Math.max(OUTER_START_MS, stationStart - 7_200_000),
        Math.min(OUTER_END_MS, stationEnd + 7_200_000), at, isMaximum, seed);
      if (station.time >= left.time && station.time <= right.time) scanSplit(left, right, station);
      else scanMonotone(left, right);
    }
  } else {
    scanWindow(start, end);
  }

  result.primaryPass = result.passes[0] ?? null;
  result.status = start !== Math.ceil(rawStartMs) || end !== Math.floor(rawEndMs) ? 'partial_range' : result.primaryPass ? 'ok' : 'not_found';
  return result;
}
