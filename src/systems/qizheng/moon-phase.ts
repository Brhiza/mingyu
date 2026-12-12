import { normalizeLongitude as normalize, signedDegreesDifference } from '../astronomy/circle-math';
import { Astronomy } from '../astronomy/engine';
import { calculateMoonGeometry } from '../astronomy/moon-geometry';
import { calculateCivilMoonPhaseEvidence } from '../astronomy/moon-phase-evidence';
import { eightMoonPhaseName, PRINCIPAL_MOON_PHASES, SYNODIC_MONTH_DAYS } from '../astronomy/moon-phase-constants';
import { sampleLongitudes } from './positions';
const phaseAt = (timestamp: number) => { const values = sampleLongitudes(timestamp, ['太阳', '太阴']); return normalize(values[1].longitude - values[0].longitude); };

/** 以前后月相初值为窗口，用与七政同源的日月黄经求四正时刻。 */
function searchPhases(timestamp: number) {
  let quarter = Astronomy.SearchMoonQuarter(new Date(timestamp - 10 * 86_400_000));
  const events: Array<{ name: typeof PRINCIPAL_MOON_PHASES[number]; targetAngleDegrees: number; utcTimestamp: number; residualDegrees: number }> = [];
  for (let index = 0; index < 5 && quarter.time.date.getTime() <= timestamp + 10 * 86_400_000; index++, quarter = Astronomy.NextMoonQuarter(quarter)) {
    const targetAngleDegrees = quarter.quarter * 90, estimate = quarter.time.date.getTime();
    let left = estimate - 2 * 3_600_000, right = estimate + 2 * 3_600_000, leftValue = signedDegreesDifference(phaseAt(left), targetAngleDegrees);
    const rightValue = signedDegreesDifference(phaseAt(right), targetAngleDegrees);
    if (leftValue * rightValue > 0) throw new Error('无法包围四正月相交点。');
    while (right - left > 1) {
      const middle = Math.round((left + right) / 2), value = signedDegreesDifference(phaseAt(middle), targetAngleDegrees);
      if (leftValue * value <= 0) right = middle; else { left = middle; leftValue = value; }
    }
    const utcTimestamp = Math.round((left + right) / 2000) * 1000;
    events.push({ name: PRINCIPAL_MOON_PHASES[quarter.quarter], targetAngleDegrees, utcTimestamp, residualDegrees: Math.abs(signedDegreesDifference(phaseAt(utcTimestamp), targetAngleDegrees)) });
  }
  return events;
}
type Event = ReturnType<typeof searchPhases>[number];

function surrounding(events: readonly Event[], timestamp: number) {
  const previous = events.filter((event) => event.utcTimestamp < timestamp).at(-1), current = events.find((event) => event.utcTimestamp === timestamp) ?? null, next = events.find((event) => event.utcTimestamp > timestamp);
  return previous && next ? { previous, current, next } : undefined;
}

type NewMoonWindow = { prevNewMoonMs: number; prevNewMoonIso: string; safeUpperMs: number };
const FIRST_EVIDENCE_UTC = Date.UTC(1900, 0, 1) - 14 * 3_600_000;
const LAST_EVIDENCE_UTC_EXCLUSIVE = Date.UTC(2201, 0, 1) + 12 * 3_600_000;
const recentNewMoons = new Map<number, NewMoonWindow>();
const newMoonCacheSize = 32;

function findCachedNewMoon(timestamp: number): NewMoonWindow | undefined {
  for (const entry of recentNewMoons.values()) {
    if (timestamp >= entry.prevNewMoonMs && timestamp < entry.safeUpperMs) return entry;
  }
  return undefined;
}

function resolveTrueMoonAge(timestamp: number, next: Event, cachedWindow?: NewMoonWindow) {
  const hit = cachedWindow && timestamp >= cachedWindow.prevNewMoonMs && timestamp < cachedWindow.safeUpperMs
    ? cachedWindow
    : findCachedNewMoon(timestamp);
  if (hit) {
    return {
      trueMoonAgeDays: Number(Math.max(0, (timestamp - hit.prevNewMoonMs) / 86_400_000).toFixed(4)),
      previousNewMoonUtcDateTime: hit.prevNewMoonIso,
      window: hit,
    };
  }
  if (timestamp < FIRST_EVIDENCE_UTC || timestamp >= LAST_EVIDENCE_UTC_EXCLUSIVE) {
    return { trueMoonAgeDays: undefined, previousNewMoonUtcDateTime: undefined, window: undefined };
  }
  const evidence = calculateCivilMoonPhaseEvidence(timestamp);
  const prevNewMoonIso = evidence.previousNewMoonUtcDateTime;
  const trueMoonAgeDays = evidence.trueMoonAgeDays;
  if (!prevNewMoonIso || trueMoonAgeDays === undefined) {
    return { trueMoonAgeDays, previousNewMoonUtcDateTime: prevNewMoonIso, window: undefined };
  }
  const prevNewMoonMs = Date.parse(prevNewMoonIso);
  // 临近下次真朔前 2 秒退出缓存，保证边界求根由 moon-phase-evidence 精确判定。
  const safeUpperMs = next.name === '朔' ? Math.max(prevNewMoonMs, next.utcTimestamp - 2000) : prevNewMoonMs + 28 * 86_400_000;
  const window: NewMoonWindow = { prevNewMoonMs, prevNewMoonIso, safeUpperMs };
  if (!recentNewMoons.has(prevNewMoonMs)) {
    if (recentNewMoons.size >= newMoonCacheSize) recentNewMoons.delete(recentNewMoons.keys().next().value!);
    recentNewMoons.set(prevNewMoonMs, window);
  }
  return { trueMoonAgeDays, previousNewMoonUtcDateTime: prevNewMoonIso, window };
}

function atTime(
  timestamp: number,
  getEvents: (timestamp: number) => { previous: Event; current: Event | null; next: Event },
  cachedWindow?: NewMoonWindow,
  onWindow?: (window: NewMoonWindow | undefined) => void,
) {
  if (!Number.isFinite(timestamp)) throw new Error('月相需要有效出生时刻。');
  const time = Astronomy.MakeTime(new Date(timestamp)), sun = Astronomy.Ecliptic(Astronomy.GeoVector(Astronomy.Body.Sun, time, true)), moon = Astronomy.EclipticGeoMoon(time);
  const phaseAngleDegrees = normalize(moon.lon - sun.elon), geometry = calculateMoonGeometry({ sunLongitude: sun.elon, sunLatitude: sun.elat, sunDistance: sun.vec.Length(), moonLongitude: moon.lon, moonLatitude: moon.lat, moonDistance: moon.dist });
  const { previous, current, next } = getEvents(timestamp);
  const { trueMoonAgeDays, previousNewMoonUtcDateTime, window } = resolveTrueMoonAge(timestamp, next, cachedWindow);
  onWindow?.(window);
  return { phaseAngleDegrees, elongationDegrees: geometry.elongationDegrees, illuminationFraction: geometry.illuminationFraction,
    eightPhaseName: eightMoonPhaseName(phaseAngleDegrees), waxing: phaseAngleDegrees < 180,
    approximateMoonAgeDays: phaseAngleDegrees / 360 * SYNODIC_MONTH_DAYS,
    ...(trueMoonAgeDays !== undefined ? { trueMoonAgeDays } : {}),
    ...(previousNewMoonUtcDateTime !== undefined ? { previousNewMoonUtcDateTime } : {}),
    previous: { ...previous }, current: current ? { ...current } : null, next: { ...next },
    limitation: '真实月龄起算自上一真实朔日瞬时，平均朔望月近似月龄仅作相位角参考；照明为地心几何近似，求根分辨率不等于观测精度。' };
}

function requireSurrounding(events: readonly Event[], timestamp: number) {
  const result = surrounding(events, timestamp);
  if (!result) throw new Error('无法确定前后四正月相。');
  return result;
}

const recentQuarterEvents = new Map<number, Event[]>();
const quarterCacheSize = 64;

function cachedSearchPhases(timestamp: number) {
  const cached = recentQuarterEvents.get(timestamp);
  if (cached) recentQuarterEvents.delete(timestamp);
  const events = cached ?? searchPhases(timestamp);
  if (recentQuarterEvents.size >= quarterCacheSize) recentQuarterEvents.delete(recentQuarterEvents.keys().next().value!);
  recentQuarterEvents.set(timestamp, events);
  return events;
}

export function qizhengMoonPhase(timestamp: number) {
  return atTime(timestamp, (time) => requireSurrounding(cachedSearchPhases(time), time));
}

/** 仅在一次范围请求内复用已求根事件，跨越已缓存区间时重新搜索。 */
export function createQizhengMoonPhaseCalculator() {
  let events: Event[] = [];
  let newMoonWindow: NewMoonWindow | undefined;
  return (timestamp: number) => atTime(timestamp, (time) => {
    const found = surrounding(events, time);
    if (found) return found;
    events = cachedSearchPhases(time);
    return requireSurrounding(events, time);
  }, newMoonWindow, (window) => { newMoonWindow = window; });
}
