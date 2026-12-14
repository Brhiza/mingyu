import { fnv1a32 } from '../shared/hash';
import { DAY_MS, timestampToJulianDay, julianDayToTimestamp } from '../shared/julian-day';
import { planetStationRate, requiresStationRate, stationStepDays, stationVelocityModel } from '../astrology/planet-motion';
import { signedDegreesDifference } from './circle-math';
import { MOTION_HALF_STEP_DAYS } from './root-finder';
import { westernClockModel } from '../astrology/western-clock';
import { solarDeflectionModel } from '../astrology/solar-deflection';
import chiron from '../astrology/data/chiron-series.json';

export const OUTER_START_MS = Date.UTC(1900, 0, 1);
export const OUTER_END_MS = Date.UTC(2101, 0, 1) - 1;
export const OUTER_STEP_MS = 15 * DAY_MS;
export const OUTER_UNITS_PER_DEGREE = 8;
export const OUTER_ENVELOPE_UNITS_PER_DEGREE = 1024;
export const OUTER_COUNT = Math.ceil((OUTER_END_MS - OUTER_START_MS) / OUTER_STEP_MS);

export function outerRowHash(body: string, row: { longitudes: string; stations: string; envelopes: string }) {
  return fnv1a32([body, body === 'chiron' ? chiron.version : '', westernClockModel, solarDeflectionModel, stationVelocityModel,
    OUTER_START_MS, OUTER_END_MS, OUTER_STEP_MS, OUTER_UNITS_PER_DEGREE,
    OUTER_ENVELOPE_UNITS_PER_DEGREE, row.longitudes, row.stations, row.envelopes].join(':'));
}

/** 索引建表与回归求根使用同一度/日速度。外部采样和超出表界的六阶探针不外推。 */
export function outerStationRate(body: string, time: number, longitudeAt: (time: number) => number, embedded: boolean) {
  const half = MOTION_HALF_STEP_DAYS * DAY_MS;
  const before = Math.max(OUTER_START_MS, time - half), after = Math.min(OUTER_END_MS, time + half);
  const rate = signedDegreesDifference(longitudeAt(after), longitudeAt(before)) * DAY_MS / (after - before);
  const radius = 3 * stationStepDays * DAY_MS;
  if (!embedded || !requiresStationRate(body, rate) || time - radius < OUTER_START_MS || time + radius > OUTER_END_MS) return rate;
  return planetStationRate(jd => longitudeAt(julianDayToTimestamp(jd)), timestampToJulianDay(time));
}
