import reference from './data/cycles.json';
import { DAY_MS as MS_PER_DAY } from '../astronomy/ephemeris';
import { normalizeDegrees as mod360, signedDegreesDifference as signedAngleDiff } from '../astronomy/circle-math';
import { OUTER_START_MS, OUTER_END_MS, findOuterPlanetWindows } from '../astronomy/outer-planet-index';
import { outerStationRate } from '../astronomy/outer-planet-format';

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

  const longitude = (time: number) => {
    const lon = longitudeAt(body, time);
    if (!Number.isFinite(lon)) throw new Error('回归求根所需的星历黄经无效。');
    return lon;
  };
  const at = (time: number): Sample => ({ time, difference: signedAngleDiff(longitude(time), target) });
  const slope = (time: number): Sample => ({
    time,
    difference: outerStationRate(body, time, longitude, useOuterIndex),
  });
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
  const roundoff = useOuterIndex && body !== 'sun' ? STATION_ROUNDOFF[body] : 0;
  const scanSplit = (left: Sample, right: Sample, station: Sample) => {
    if (Math.abs(station.difference) <= roundoff) {
      addPass(station, 'stationary');
      return;
    }
    scanMonotone(left, station);
    scanMonotone(station, right);
  };

  const scanWindow = (from: number, to: number) => {
    const step = Math.max(1, Math.round(stepDays * MS_PER_DAY));
    let left = at(from);
    let leftSlope = body === 'sun' ? null : slope(from);
    while (left.time < to) {
      let right = at(Math.min(left.time + step, to));
      // 回退扫描时，日格内部端点可能与切点只差数秒、经差低于分辨率。
      // 合并重叠的数值零点，让同一段的实际速度转向判定切点或双穿越。
      while (roundoff > 0 && right.time < to && Math.abs(right.difference) <= roundoff) {
        right = at(Math.min(right.time + step, to));
      }
      const rightSlope = body === 'sun' ? null : slope(right.time);
      if (leftSlope?.difference === 0) {
        scanSplit(left, right, left);
      } else if (rightSlope?.difference === 0) {
        scanSplit(left, right, right);
      } else if (leftSlope && rightSlope && leftSlope.difference * rightSlope.difference < 0) {
        scanSplit(left, right, at(refineCrossing(leftSlope, rightSlope, slope).time));
      } else {
        scanMonotone(left, right);
      }
      left = right;
      leftSlope = rightSlope;
    }
    if (from === to && left.difference === 0) addPass(left, !leftSlope || leftSlope.difference > 0 ? 'direct'
      : leftSlope.difference < 0 ? 'retrograde' : 'stationary');
  };

  if (useOuterIndex && body !== 'sun') {
    for (const { startMs, endMs, stationSeedMs: seed, scanRequired } of findOuterPlanetWindows(body, start, end, target)) {
      // 裁剪后只剩单个时刻时，两端黄经之差必为零，需与不使用索引时同样按实际速度判顺逆。
      if (scanRequired || startMs === endMs) {
        scanWindow(startMs, endMs);
        continue;
      }
      const left = at(startMs), right = at(endMs);
      if (seed === null) {
        scanMonotone(left, right);
        continue;
      }
      // 索引近似时刻只供夹根；两端实际速度未能包围停驻时回到原星历搜索。
      const startRate = slope(Math.max(OUTER_START_MS, Math.floor(seed - 7_200_000)));
      const endRate = slope(Math.min(OUTER_END_MS, Math.ceil(seed + 7_200_000)));
      if (startRate.difference * endRate.difference >= 0) {
        scanWindow(startMs, endMs);
        continue;
      }
      const station = at(refineCrossing(startRate, endRate, slope).time);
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
