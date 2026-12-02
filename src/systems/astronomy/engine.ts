import * as AstronomyEngine from 'astronomy-engine';

const namespace = AstronomyEngine as unknown as Record<string, unknown>;
const engine = (Reflect.get(namespace, 'default') ?? AstronomyEngine) as typeof AstronomyEngine;
const sentinels = [engine.MakeTime(-10_000), engine.MakeTime(10_000)] as const;
const awayFrom = (time: AstronomyEngine.AstroTime) => sentinels[time.tt < 0 ? 1 : 0];

// Astronomy Engine reuses nutation for any TT within 1e-6 days of the cached sample.
// Keep the fast path for exact hits and cache misses; only evict a reused near neighbor.
function exactTilt(time: AstronomyEngine.AstroTime) {
  const tilt = engine.e_tilt(time);
  if (tilt.tt === time.tt) return tilt;
  engine.e_tilt(awayFrom(time));
  return engine.e_tilt(time);
}

let siderealFromSearch = false;
function siderealInput(date: AstronomyEngine.FlexibleDateTime) {
  const time = engine.MakeTime(date);
  if (siderealFromSearch) {
    // Searches can leave GAST at an internal sample computed with a nearby sample's tilt.
    engine.SiderealTime(awayFrom(time));
    siderealFromSearch = false;
  }
  exactTilt(time);
  return time;
}

function searchStart(date: AstronomyEngine.FlexibleDateTime) {
  const time = siderealInput(date);
  siderealFromSearch = true;
  return time;
}

export const Astronomy: typeof AstronomyEngine = {
  ...engine,
  e_tilt: exactTilt,
  SiderealTime: (date) => engine.SiderealTime(siderealInput(date)),
  Rotation_EQJ_EQD(date) {
    const time = engine.MakeTime(date);
    exactTilt(time);
    return engine.Rotation_EQJ_EQD(time);
  },
  Rotation_EQJ_ECT(date) {
    const time = engine.MakeTime(date);
    exactTilt(time);
    return engine.Rotation_EQJ_ECT(time);
  },
  Ecliptic(vector) {
    exactTilt(vector.t);
    return engine.Ecliptic(vector);
  },
  EclipticGeoMoon(date) {
    const time = engine.MakeTime(date);
    exactTilt(time);
    return engine.EclipticGeoMoon(time);
  },
  Equator: (body, date, ...args) => engine.Equator(body, siderealInput(date), ...args),
  Horizon: (date, ...args) => engine.Horizon(siderealInput(date), ...args),
  SearchHourAngle: (body, observer, angle, date, direction) => engine.SearchHourAngle(body, observer, angle, searchStart(date), direction),
  SearchRiseSet: (body, observer, direction, date, ...args) => engine.SearchRiseSet(body, observer, direction, searchStart(date), ...args),
  SearchAltitude: (body, observer, direction, date, ...args) => engine.SearchAltitude(body, observer, direction, searchStart(date), ...args),
  SearchMoonQuarter(date) {
    const time = engine.MakeTime(date);
    exactTilt(time);
    return engine.SearchMoonQuarter(time);
  },
  NextMoonQuarter(quarter) {
    // The upstream search starts six days after the previous quarter, at millisecond precision.
    return Astronomy.SearchMoonQuarter(new Date(quarter.time.date.getTime() + 6 * 86_400_000));
  },
};
export type { Body } from 'astronomy-engine';
