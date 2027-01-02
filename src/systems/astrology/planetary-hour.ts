import { DEG, DIAMETER_KM, equatorial, gast, jdTT, mod, topocentricEcl, trueObliquity, type Engine } from 'caelus';

import { sunriseWeekdayBasis } from '../shared/sky-clock';
import { createTimezoneOffsetReader, type CivilTimeZoneInput } from '../shared/civil-time';

import { WEEKDAY_PLANET_RULERS as dayRulers, CHALDEAN_PLANET_ORDER as chaldean } from './constants';
import { julianDayToTimestamp, timestampToJulianDay } from '../shared/julian-day';
import { canonicalMeridian, normalizeDegrees } from '../astronomy/circle-math';
import { monotoneJulianRoot } from '../astronomy/root-finder';

const tau = 2 * Math.PI;
export const PLANETARY_HOUR_DAY_NIGHT_BASIS = 'apparent-sun-upper-limb' as const;

function createSolarHorizonEvaluator(engine: Engine, latitude: number, longitude: number) {
  const phi = latitude * DEG, sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const refraction = (34.076 / 60) * ((1013.25 / 1010) * (283 / (273 + 15))) * DEG;
  const altitudeCache = new Map<number, number>();
  return function horizon(t: number) {
    const previous = altitudeCache.get(t);
    if (previous !== undefined) return previous;
    const jde = jdTT(t, engine.data), eps = trueObliquity(engine.data, jde);
    const [lon, lat, distance] = engine.ecliptic('sun', jde);
    const lst = mod(gast(engine.data, t) + longitude * DEG, tau);
    const [topoLon, topoLat, dist] = topocentricEcl(lon, lat, distance!, lst, phi, 0, eps);
    const [ra, dec] = equatorial(topoLon, topoLat, eps);
    const ha = mod(lst - ra + Math.PI, tau) - Math.PI;
    const sinAltitude = sinPhi * Math.sin(dec) + cosPhi * Math.cos(dec) * Math.cos(ha);
    const radius = Math.asin(DIAMETER_KM.sun / (2 * dist * 149597870.7));
    const value = sinAltitude + Math.sin(refraction + radius);
    if (!Number.isFinite(value)) throw new Error('日出日落所需的地平坐标无效。');
    altitudeCache.set(t, value);
    return value;
  };
}

function directSolarDayNightArc(engine: Engine, jd: number, latitude: number, longitude: number) {
  const phi = latitude * DEG, sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const horizon = createSolarHorizonEvaluator(engine, latitude, longitude);
  // 与极区共用相邻可表示 JD 的求解精度，低纬近似时角只负责初始夹根。
  function onSolarDay(noon: number, rise: boolean) {
    const jde = jdTT(noon, engine.data), eps = trueObliquity(engine.data, jde);
    const [lon, lat] = engine.ecliptic('sun', jde);
    const [ra, dec] = equatorial(lon, lat, eps);
    const meridianOffset = mod(ra - gast(engine.data, noon) - longitude * DEG + Math.PI, tau) - Math.PI;
    const cosine = (Math.sin(-0.8333 * DEG) - sinPhi * Math.sin(dec)) / (cosPhi * Math.cos(dec));
    const transit = noon + meridianOffset / tau;
    if (cosine < -1.05 || cosine > 1.05) return null;
    const guess = transit + (rise ? -1 : 1) * Math.acos(Math.max(-1, Math.min(1, cosine))) / tau;
    const left = guess - 0.025, right = guess + 0.025;
    const before = horizon(left), after = horizon(right);
    if (!(rise ? before < 0 && after >= 0 : before > 0 && after <= 0)) return null;
    return monotoneJulianRoot(horizon, left, right, before, after);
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
  return null;
}

/** 先在低纬常规日弧上直接夹根；极圈附近从高度正弦弦线的偏差界排除未触地平线的区段。 */
export function solarDayNightArc(engine: Engine, jd: number, latitude: number, longitude: number) {
  longitude = canonicalMeridian(longitude);
  if (Math.abs(latitude) < 60) {
    const fast = directSolarDayNightArc(engine, jd, latitude, longitude);
    if (fast !== null) return fast;
  }
  const horizon = createSolarHorizonEvaluator(engine, latitude, longitude);
  const noon = Math.floor(jd + 0.5 + longitude / 360) - longitude / 360;
  // 单位为日⁻²。周日项约 (2π)² cosφ，余量含赤纬、视半径及站心修正。
  // 这是当前太阳模型的搜索裕量，不适用于任意外部星历或时变折射。
  const acceleration = 52 * Math.abs(Math.cos(latitude * DEG)) + 0.002;
  const events: Array<{ at: number; rise: boolean }> = [];
  const visit = (left: number, right: number, a: number, b: number) => {
    const span = right - left;
    const curvature = acceleration * span * span;
    const below = a < 0;
    const crosses = below !== (b < 0);
    if (!crosses && Math.min(Math.abs(a), Math.abs(b)) > curvature / 8 + 8 * Number.EPSILON) return;
    // 与弦斜率的最大偏差 A Δt/2。未能排除折返时，同号与异号区间均继续二分。
    const mid = left + span / 2;
    if (mid === left || mid === right || Math.abs(b - a) > curvature / 2 + 8 * Number.EPSILON) {
      if (!crosses) return;
      const at = monotoneJulianRoot(horizon, left, right, a, b);
      if (at === null) throw new Error('日出日落交点未能收敛。');
      if (events.at(-1)?.at === at) events.pop(); // 恰在网格端点相切
      else events.push({ at, rise: below });
      return;
    }
    const value = horizon(mid);
    visit(left, mid, a, value);
    visit(mid, right, value, b);
  };
  const startSearch = noon - 1.75, endSearch = noon + 1.75;
  visit(startSearch, endSearch, horizon(startSearch), horizon(endSearch));
  const next = events.findIndex(({ at }) => at > jd);
  if (next < 1) return null;
  const start = events[next - 1], end = events[next];
  const sunrise = events.slice(0, next).filter(({ rise }) => rise).at(-1)?.at ?? null;
  return { sunrise, start: start.at, end: end.at, isDay: start.rise };
}

/** 当地历日按日出时区折算，无民用时区则用原始经度，保留日期线两侧的星期。 */
export function localSolarDayNumber(jd: number, longitude: number, zone: CivilTimeZoneInput = {}, dayStartHour = 0) {
  const ms = julianDayToTimestamp(jd);
  const nearest = Math.round(ms);
  const epoch = timestampToJulianDay(nearest) === jd ? nearest : Math.floor(ms);
  const offset = sunriseWeekdayBasis(zone) === 'longitude-sunrise' ? longitude / 15
    : zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId)(epoch) : zone.timezone!;
  return Math.floor(jd + 0.5 + (offset - dayStartHour) / 24);
}

/** 同一 JD 同时用来判段和输出，避免减去大数后再除时长把精确交界错归上一段。 */
export function solarArcPartition(jd: number, arc: { start: number; end: number }, count: 3 | 12) {
  const boundary = (i: number) => i === count ? arc.end : arc.start + (arc.end - arc.start) * i / count;
  let index = 0;
  while (index + 1 < count && jd >= boundary(index + 1)) index++;
  return { index, start: boundary(index), end: boundary(index + 1) };
}

export function solarPlanetaryHour(engine: Engine, jd: number, latitude: number, longitude: number, zone: CivilTimeZoneInput = {}) {
  const arc = solarDayNightArc(engine, jd, latitude, longitude);
  if (!arc || arc.sunrise === null) return null;
  const { sunrise, isDay } = arc;
  const { index, start, end } = solarArcPartition(jd, arc, 12);
  const hour = index + (isDay ? 0 : 12);
  // The weekday is that of the sunrise at the observation site, even during the nocturnal hours.
  const dayRuler = dayRulers[normalizeDegrees(localSolarDayNumber(sunrise, longitude, zone) + 1, 7)];
  const result = { ruler: chaldean[(chaldean.indexOf(dayRuler) + hour) % 7], kind: isDay ? 'day' as const : 'night' as const,
    hour: hour + 1, dayRuler, start, end, dayNightBasis: PLANETARY_HOUR_DAY_NIGHT_BASIS };
  // Keep the original Caelus-compatible JSON shape of the hour record.
  return Object.defineProperty(result, 'dayNightBasis', { enumerable: false, writable: false });
}

