import { DEG, DIAMETER_KM, equatorial, gast, jdTT, mod, topocentricEcl, trueObliquity, type Engine } from 'caelus';

import { createTimezoneOffsetReader, HOUR_MS, type CivilTimeZoneInput } from '../shared/civil-time';

import { WEEKDAY_PLANET_RULERS as dayRulers, CHALDEAN_PLANET_ORDER as chaldean } from './constants';
import { julianDayToTimestamp } from '../astronomy/ephemeris';

const tau = 2 * Math.PI;
export const PLANETARY_HOUR_DAY_NIGHT_BASIS = 'apparent-sun-upper-limb' as const;

function createSolarHorizonEvaluator(engine: Engine, latitude: number, longitude: number) {
  const phi = latitude * DEG, sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const refraction = (34.076 / 60) * ((1013.25 / 1010) * (283 / (273 + 15))) * DEG;
  const altitudeCache = new Map<number, number>();
  return function horizon(t: number) {
    const previous = altitudeCache.get(t);
    if (previous !== undefined) return previous;
    const jde = jdTT(t), eps = trueObliquity(engine.data, jde);
    const [lon, lat, distance] = engine.ecliptic('sun', jde);
    const lst = mod(gast(engine.data, t) + longitude * DEG, tau);
    const [topoLon, topoLat, dist] = topocentricEcl(lon, lat, distance!, lst, phi, 0, eps);
    const [ra, dec] = equatorial(topoLon, topoLat, eps);
    const ha = mod(lst - ra + Math.PI, tau) - Math.PI;
    const altitude = Math.asin(sinPhi * Math.sin(dec) + cosPhi * Math.cos(dec) * Math.cos(ha));
    const radius = Math.asin(DIAMETER_KM.sun / (2 * dist * 149597870.7));
    const value = altitude + (refraction + radius);
    altitudeCache.set(t, value);
    return value;
  };
}

// Archived solver, used to verify snapshots produced before short nights were handled.
function previousSolarDayNightArc(engine: Engine, jd: number, latitude: number, longitude: number) {
  const phi = latitude * DEG, sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const horizon = createSolarHorizonEvaluator(engine, latitude, longitude);
  function refine(lo: number, hi: number, left: number, right: number) {
    if (left === 0) return lo;
    if (right === 0) return hi;
    let t0 = lo, v0 = left, t1 = hi, v1 = right;
    for (let i = 0; i < 28; i++) {
      const guess = t1 - v1 * (t1 - t0) / (v1 - v0);
      const t = guess > lo && guess < hi ? guess : (lo + hi) / 2;
      const value = horizon(t);
      if (Math.abs(value) < 1e-9 || hi - lo < 1e-8) return t;
      if (left * value > 0) { lo = t; left = value; }
      else hi = t;
      t0 = t1; v0 = v1; t1 = t; v1 = value;
    }
    return (lo + hi) / 2;
  }
  function crossing(start: number, end: number, rise: boolean) {
    const step = 1 / 48;
    let previous = horizon(start);
    for (let left = start; left < end;) {
      const right = Math.min(left + step, end), current = horizon(right);
      if (rise ? previous <= 0 && current >= 0 : previous >= 0 && current <= 0) {
        return refine(left, right, previous, current);
      }
      left = right;
      previous = current;
    }
    return null;
  }
  function onSolarDay(noon: number, rise: boolean) {
    const jde = jdTT(noon), eps = trueObliquity(engine.data, jde);
    const [lon, lat] = engine.ecliptic('sun', jde);
    const [ra, dec] = equatorial(lon, lat, eps);
    const meridianOffset = mod(ra - gast(engine.data, noon) - longitude * DEG + Math.PI, tau) - Math.PI;
    const cosine = (Math.sin(-0.8333 * DEG) - sinPhi * Math.sin(dec)) / (cosPhi * Math.cos(dec));
    const transit = noon + meridianOffset / tau;
    if (cosine < -1.05 || cosine > 1.05) return null;
    const guess = transit + (rise ? -1 : 1) * Math.acos(Math.max(-1, Math.min(1, cosine))) / tau;
    const left = guess - 0.025, right = guess + 0.025;
    const before = horizon(left), after = horizon(right);
    if (rise ? before < 0 && after >= 0 : before > 0 && after <= 0) return refine(left, right, before, after);
    return rise ? crossing(transit - 0.51, transit, true) : crossing(transit, transit + 0.51, false);
  }
  const localNoon = Math.floor(jd + 0.5 + longitude / 360) - longitude / 360;
  const riseToday = onSolarDay(localNoon, true);
  const noon = riseToday !== null && riseToday <= jd ? localNoon : localNoon - 1;
  const sunrise = noon === localNoon ? riseToday : onSolarDay(noon, true);
  const sunset = onSolarDay(noon, false);
  if (sunrise !== null && sunset !== null && sunrise <= jd && sunset > sunrise) {
    if (jd < sunset) return { sunrise, start: sunrise, end: sunset, isDay: true };
    const nextRise = noon === localNoon ? onSolarDay(noon + 1, true) : riseToday;
    if (nextRise !== null && nextRise > jd) return { sunrise, start: sunset, end: nextRise, isDay: false };
  }

  // Near a polar transition the containing arc can exist even if an adjoining
  // arc does not. Find the two crossings that bound the birth instant itself.
  const isDay = horizon(jd) >= 0;
  const crossings = (rise: boolean) => [-1, 0, 1].flatMap((offset) => {
    const at = onSolarDay(localNoon + offset, rise);
    return at === null ? [] : [at];
  });
  const rises = crossings(true), sets = crossings(false);
  const start = (isDay ? rises : sets).filter((at) => at <= jd).at(-1);
  const end = (isDay ? sets : rises).find((at) => at > jd);
  if (start === undefined || end === undefined) return null;
  return { sunrise: rises.filter((at) => at <= start).at(-1) ?? null, start, end, isDay };
}

/** Bracket crossings between adjacent extrema so even a very short night has two distinct roots. */
export function solarDayNightArc(engine: Engine, jd: number, latitude: number, longitude: number) {
  if (Math.abs(latitude) < 60) {
    const fast = previousSolarDayNightArc(engine, jd, latitude, longitude);
    if (fast !== null) return fast;
  }
  const horizon = createSolarHorizonEvaluator(engine, latitude, longitude);
  const noon = Math.floor(jd + 0.5 + longitude / 360) - longitude / 360;
  const step = 1 / 12;
  const times = Array.from({ length: 43 }, (_, i) => noon - 1.75 + i * step);
  const altitudes = times.map(horizon);
  const extrema = [times[0]];
  for (let i = 1; i < times.length - 1; i++) {
    const rising = altitudes[i] > altitudes[i - 1];
    if (rising === (altitudes[i + 1] > altitudes[i])) continue;
    if (Math.min(Math.abs(altitudes[i - 1]), Math.abs(altitudes[i]), Math.abs(altitudes[i + 1])) > 0.15) {
      extrema.push(times[i]);
      continue;
    }
    let left = times[i - 1], right = times[i + 1];
    while (right - left > 1e-8) {
      const third = (right - left) / 3;
      if ((horizon(left + third) < horizon(right - third)) === rising) left += third;
      else right -= third;
    }
    extrema.push((left + right) / 2);
  }
  extrema.push(times.at(-1)!);

  const events: Array<{ at: number; rise: boolean }> = [];
  for (let i = 1; i < extrema.length; i++) {
    let left = extrema[i - 1], right = extrema[i];
    const below = horizon(left) < 0;
    if (below === (horizon(right) < 0)) continue;
    while (right - left > 1e-9) {
      const mid = (left + right) / 2;
      if ((horizon(mid) < 0) === below) left = mid;
      else right = mid;
    }
    events.push({ at: (left + right) / 2, rise: below });
  }
  const next = events.findIndex(({ at }) => at > jd);
  if (next < 1) return null;
  const start = events[next - 1], end = events[next];
  const sunrise = events.slice(0, next).filter(({ rise }) => rise).at(-1)?.at ?? null;
  return { sunrise, start: start.at, end: end.at, isDay: start.rise };
}

export function solarPlanetaryHour(engine: Engine, jd: number, latitude: number, longitude: number, zone: CivilTimeZoneInput = {}, previousSolver = false) {
  const arc = (previousSolver ? previousSolarDayNightArc : solarDayNightArc)(engine, jd, latitude, longitude);
  if (!arc || arc.sunrise === null) return null;
  const { start: anchor, end, sunrise, isDay } = arc;
  const span = (end - anchor) / 12;
  const index = Math.max(0, Math.min(Math.floor((jd - anchor) / span), 11));
  const hour = index + (isDay ? 0 : 12);
  // The weekday is that of the sunrise at the observation site, even during the nocturnal hours.
  const riseTimestamp = Math.round(julianDayToTimestamp(sunrise));
  const offset = zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId)(riseTimestamp)
    : zone.timezone ?? longitude / 15;
  const localSunrise = new Date(riseTimestamp + offset * HOUR_MS);
  const dayRuler = dayRulers[localSunrise.getUTCDay()];
  const start = anchor + index * span;
  const result = { ruler: chaldean[(chaldean.indexOf(dayRuler) + hour) % 7], kind: isDay ? 'day' as const : 'night' as const,
    hour: hour + 1, dayRuler, start, end: start + span, dayNightBasis: PLANETARY_HOUR_DAY_NIGHT_BASIS };
  // Keep the original Caelus-compatible JSON shape of the hour record.
  return Object.defineProperty(result, 'dayNightBasis', { enumerable: false, writable: false });
}

/** Pre-upgrade contiguous sunrise solver for verifying archived horary snapshots near polar transitions. */
export function legacySolarPlanetaryHour(engine: Engine, jd: number, latitude: number, longitude: number) {
  const horizon = createSolarHorizonEvaluator(engine, latitude, longitude);
  function crossing(start: number, rise: boolean) {
    const step = 1 / 48;
    let previous = horizon(start);
    for (let t = start + step; t <= start + 2; t += step) {
      const current = horizon(t);
      if (rise ? previous < 0 && current >= 0 : previous > 0 && current <= 0) {
        let lo = t - step, hi = t, value = horizon(lo);
        for (let i = 0; i < 45; i++) {
          const mid = (lo + hi) / 2;
          if (mid === lo || mid === hi) break;
          const next = horizon(mid);
          if (value * next <= 0) hi = mid;
          else { lo = mid; value = next; }
        }
        return (lo + hi) / 2;
      }
      previous = current;
    }
    return null;
  }
  let sunrise = crossing(jd - 1, true);
  if (sunrise === null || sunrise > jd) return null;
  for (;;) {
    const next = crossing(sunrise + 0.01, true);
    if (next === null || next > jd) break;
    sunrise = next;
  }
  const sunset = crossing(sunrise + 0.01, false);
  if (sunset === null) return null;
  const nextRise = crossing(sunset + 0.01, true);
  if (nextRise === null) return null;
  const isDay = jd < sunset;
  const anchor = isDay ? sunrise : sunset;
  const span = ((isDay ? sunset : nextRise) - anchor) / 12;
  const index = Math.min(Math.floor((jd - anchor) / span), 11);
  const hour = index + (isDay ? 0 : 12);
  const dayRuler = dayRulers[Math.floor(sunrise + 1.5) % 7];
  const start = anchor + index * span;
  return {
    ruler: chaldean[(chaldean.indexOf(dayRuler) + hour) % 7],
    kind: isDay ? 'day' as const : 'night' as const,
    hour: hour + 1,
    dayRuler,
    start,
    end: start + span,
  };
}
