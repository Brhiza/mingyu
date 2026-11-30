import { mod, solarReturn, type HouseSystem } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schema';
import { resolveCivilTime } from './huangji/civil-time';
import { houseAt, westernChartAt } from './astrology/geometry';
import {
  calculateAstroProfection,
  calculateAstroZodiacalReleasing,
  calculateAstrocartographySummary,
} from './astrology/advanced';

type Input = z.infer<typeof astrolabeIndependentInput>;
type Flow = NonNullable<Input['flow']>;
export type Natal = { basis: { julianDay: number; utcDateTime: string; houseSystem: HouseSystem; requestedHouseSystem?: HouseSystem }; points: Array<{ id: string; name: string; longitude: number }>; derived: Array<{ id: string; name: string; longitude: number }>; angles: Array<{ id: string; name: string; longitude: number }>; houses: Array<{ house: number; longitude: number }> };
const engine = embeddedEphemeris;
const epoch = 2_440_587.5, dayMs = 86_400_000;
const norm = (n: number) => ((n % 360) + 360) % 360;
const labels: Record<string, string> = { sun: '太阳', moon: '月亮', mercury: '水星', venus: '金星', mars: '火星', jupiter: '木星', saturn: '土星', uranus: '天王星', neptune: '海王星', pluto: '冥王星', true_node: '北交点' };
const ids = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'mars', 'venus', 'mercury', 'sun', 'moon', 'true_node'];
const main = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const rules = [{ type: 'conjunction', label: '合相', angle: 0, orb: 8 }, { type: 'sextile', label: '六合', angle: 60, orb: 6 }, { type: 'square', label: '刑相', angle: 90, orb: 7 }, { type: 'trine', label: '拱相', angle: 120, orb: 8 }, { type: 'opposition', label: '冲相', angle: 180, orb: 8 }] as const;
const returnOrbs: Record<number, number> = { 0: 6, 60: 4, 90: 5, 120: 5, 180: 6 };
const iso = (jd: number) => new Date(Math.round((jd - epoch) * dayMs)).toISOString();
function atReference(flow: Flow, birth: Input['birth']) {
  const r = flow.reference;
  if (r.kind === 'instant') {
    const timestamp = Date.parse(r.at), utcYear = new Date(timestamp).getUTCFullYear();
    if (utcYear < 1900 || utcYear > 2100) throw new Error('推运参考瞬时 UTC 年份须在 1900 至 2100 之间。');
    return { kind: r.kind, utcDateTime: new Date(timestamp).toISOString(), timestamp, localDateTime: null, timezone: null };
  }
  const local = { year: r.year, month: r.kind === 'year' ? 7 : r.month, day: r.kind === 'year' ? 1 : r.kind === 'month' ? 15 : r.day, hour: 12, minute: 0, second: 0 };
  const resolved = resolveCivilTime({ ...local, ...(birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: birth.timezone }) });
  return { kind: r.kind, utcDateTime: resolved.utcDateTime, timestamp: resolved.utcTimestamp, localDateTime: resolved.localDateTime, timezone: resolved.timezone };
}
type Position = { id: string; name: string; longitude: number; speed?: number; retrograde?: boolean };
function pointsAt(jd: number, keys: string[]): Position[] {
  return keys.map((id) => { const value = engine.position(id, jd); return { id, name: labels[id] ?? id, longitude: value.lon, speed: value.speed, retrograde: value.retrograde }; });
}
export type AstrolabeFlowCache = {
  transits: Map<number, Position[]>;
};

function solarReturnsNearReference(natalJd: number, referenceJd: number) {
  const start = Math.max(natalJd - 1 / 86400, referenceJd - 370), end = referenceJd + 370;
  const birth = new Date(Math.round((natalJd - epoch) * dayMs));
  const firstYear = new Date((start - epoch - 5) * dayMs).getUTCFullYear();
  const lastYear = new Date((end - epoch + 5) * dayMs).getUTCFullYear();
  const target = engine.longitude('sun', natalJd);
  const residual = (jd: number) => mod(engine.longitude('sun', jd) - target + 180, 360) - 180;
  const verified: number[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const birthday = new Date(birth);
    birthday.setUTCFullYear(year);
    const center = birthday.getTime() / dayMs + epoch;
    // Keep Caelus' original one-day grid so its bisection yields the same JD.
    const left = start + Math.floor(center - 5 - start), right = start + Math.ceil(center + 5 - start);
    if (right < start || left > end) continue;
    const a = residual(left), b = residual(right);
    if (!(a < 0 && b > 0 && b - a < 180)) return solarReturn(engine, natalJd, start, end);
    const clippedLeft = Math.max(start, left), clippedRight = Math.min(right, end);
    if (clippedRight - clippedLeft >= 1) verified.push(...solarReturn(engine, natalJd, clippedLeft, clippedRight));
  }
  return verified.length ? verified : solarReturn(engine, natalJd, start, end);
}

function aspects(moving: Position[], natal: Position[], orbFor: (point: Position, base: number, angle: number) => number, minimumStrength: number, phases: boolean) {
  return moving.flatMap((a) => natal.flatMap((b) => {
    const direct = norm(b.longitude - a.longitude), actualAngle = Math.min(direct, 360 - direct);
    return rules.flatMap((rule) => {
      const allowedOrb = orbFor(a, rule.orb, rule.angle), deviation = Math.abs(actualAngle - rule.angle), strength = 100 * (1 - deviation / allowedOrb);
      if (strength < minimumStrength) return [];
      const speed = -(a.speed ?? 0), separationSpeed = (direct > 180 ? -1 : 1) * speed;
      const applying = speed === 0 || actualAngle === rule.angle ? null : (actualAngle - rule.angle) * separationSpeed < 0;
      const phase = !phases ? null : deviation < 0.005 ? 'exact' : applying === null ? 'unknown' : applying ? 'applying' : 'separating';
      return [{ moving: a.id, movingName: a.name, natal: b.id, natalName: b.name, type: rule.type, label: rule.label, angle: rule.angle, actualAngle, deviation, allowedOrb, strength, phase }];
    });
  })).sort((a, b) => b.strength - a.strength || a.deviation - b.deviation);
}
function houseFor(natal: Natal, longitude: number) {
  return houseAt(longitude, natal.houses.map((house) => house.longitude));
}
export function calculateAstrolabeFlowHighlights(flow: Flow, birth: Input['birth'], natalJd: number, natalPoints: Position[]) {
  const referenceJd = atReference(flow, birth).timestamp / dayMs + epoch;
  const topAspects = aspects(pointsAt(referenceJd, ids), natalPoints, (_, base) => base, 35, true).slice(0, 6)
    .map((a) => ({ movingName: a.movingName, aspectLabel: a.label, natalName: a.natalName, strength: Math.round(a.strength), phase: a.phase }));
  if (!flow.techniques?.includes('solar-return') || referenceJd < natalJd) return { topAspects };
  const hits = solarReturnsNearReference(natalJd, referenceJd);
  if (!hits.length) throw new Error('未找到参考时刻附近的太阳返照。');
  const jd = Math.min(...hits);
  const chart = westernChartAt(engine, jd, birth.latitude, birth.longitude, { houseSystem: 'placidus' });
  const points: Position[] = main.map((id) => {
    const point = chart.bodies[id];
    if (!point) throw new Error(`返照盘缺少 ${id}。`);
    return { id, name: labels[id], longitude: point.lon, speed: point.speed };
  });
  points.push(
    { id: 'asc', name: '上升', longitude: chart.angles.asc },
    { id: 'desc', name: '下降', longitude: norm(chart.angles.asc + 180) },
    { id: 'mc', name: '天顶', longitude: chart.angles.mc },
    { id: 'ic', name: '天底', longitude: norm(chart.angles.mc + 180) },
  );
  const solarReturnHighlights = aspects(points, natalPoints, (_, _orb, angle) => returnOrbs[angle], 0, false)
    .slice(0, 4).map((x) => `返照${x.movingName}${x.label}本命${x.natalName}`);
  return { topAspects, solarReturnHighlights };
}

export async function calculateAstrolabeFlow(flow: Flow, birth: Input['birth'], natal: Natal, cache?: AstrolabeFlowCache) {
  const reference = atReference(flow, birth), referenceJd = reference.timestamp / dayMs + epoch, natalJd = natal.basis.julianDay;
  const selected = flow.techniques ?? ['transit', 'solar-return', 'secondary', 'solar-arc'];
  const natalPoints = [...natal.points.filter((point) => [...main, 'true_node'].includes(point.id)), ...natal.derived.filter((point) => point.id === 'south_node'), ...natal.angles.filter((point) => ['asc', 'mc'].includes(point.id))];
  const allNatals = [...natal.points.filter((point) => main.includes(point.id)), ...natal.angles];
  const beforeBirth = referenceJd < natalJd;
  const natalTimestamp = Date.parse(natal.basis.utcDateTime);
  const age = (reference.timestamp - natalTimestamp) / (365.2425 * dayMs);
  const progressedTimestamp = new Date(natalTimestamp + age * dayMs).getTime();
  const progressedJd = progressedTimestamp / dayMs + epoch;
  const progressed = !beforeBirth && (selected.includes('secondary') || selected.includes('solar-arc')) ? pointsAt(progressedJd, ['sun', 'moon', 'mercury', 'venus', 'mars']) : [];
  let transitPoints: Array<Position & { natalHouse: number }> = [];
  if (selected.includes('transit')) {
    let sampled = cache?.transits.get(referenceJd);
    if (!sampled) { sampled = pointsAt(referenceJd, ids); cache?.transits.set(referenceJd, sampled); }
    transitPoints = sampled.map((point) => ({ ...point, natalHouse: houseFor(natal, point.longitude) }));
  }
  const transit = selected.includes('transit') ? { at: reference.utcDateTime, points: transitPoints, aspects: aspects(transitPoints, natalPoints, (_, base) => base, 35, true) } : null;
  const secondary = selected.includes('secondary') ? beforeBirth ? { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' } : {
    status: 'calculated' as const, ageYears: age, progressedUtcDateTime: new Date(progressedTimestamp).toISOString(), points: progressed,
    aspects: aspects(progressed, natalPoints, (point) => point.id === 'moon' ? 1 : 0.5, 0, false), yearLengthDays: 365.2425,
  } : null;
  const solarArc = selected.includes('solar-arc') ? beforeBirth ? { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' } : (() => {
    const sun = natal.points.find((point) => point.id === 'sun')!, arc = norm(progressed.find((point) => point.id === 'sun')!.longitude - sun.longitude);
    const points = allNatals.map((point) => ({ ...point, longitude: norm(point.longitude + arc) }));
    return { status: 'calculated' as const, ageYears: age, progressedUtcDateTime: new Date(progressedTimestamp).toISOString(), arcDegrees: arc, points, aspects: aspects(points, natalPoints, () => 1, 0, false) };
  })() : null;
  const returns = selected.includes('solar-return') ? beforeBirth ? { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' } : (() => {
    const hits = solarReturnsNearReference(natalJd, referenceJd).sort((a, b) => a - b);
    const previous = hits.filter((jd) => jd <= referenceJd).at(-1) ?? null, next = hits.find((jd) => jd > referenceJd) ?? null;
    if (previous === null && next === null) throw new Error('未找到参考时刻附近的太阳返照。');
    const location = flow.solarReturnLocation ?? { latitude: birth.latitude, longitude: birth.longitude };
    const charts = hits.map((jd) => {
      const chart = westernChartAt(engine, jd, location.latitude, location.longitude, { houseSystem: natal.basis.requestedHouseSystem ?? natal.basis.houseSystem });
      const points = main.map((id) => { const point = chart.bodies[id]; if (!point) throw new Error(`返照盘缺少 ${id}。`); return { id, name: labels[id], longitude: point.lon, house: point.house, speed: point.speed, retrograde: point.retrograde }; });
      const angles = [{ id: 'asc', name: '上升', longitude: chart.angles.asc }, { id: 'desc', name: '下降', longitude: norm(chart.angles.asc + 180) }, { id: 'mc', name: '天顶', longitude: chart.angles.mc }, { id: 'ic', name: '天底', longitude: norm(chart.angles.mc + 180) }];
      const all = [...points, ...angles];
      const internalAspects = all.flatMap((point, index) => index < points.length ? aspects([point], all.slice(index + 1), (_, _orb, angle) => returnOrbs[angle], 0, false) : []);
      return { utcDateTime: iso(jd), julianDay: jd, houseSystem: chart.houseSystem, houseSystemRequested: chart.houseSystemRequested,
        points, angles, houses: chart.cusps, internalAspects, natalAspects: aspects(all, natalPoints, (_, _orb, angle) => returnOrbs[angle], 0, false), warnings: chart.warnings, ...(chart.fallbackReason ? { houseFallbackReason: chart.fallbackReason } : {}) };
    });
    return { status: 'calculated' as const, previousUtcDateTime: previous === null ? null : iso(previous), nextUtcDateTime: next === null ? null : iso(next), charts,
      location: { ...location, meaning: flow.solarReturnLocation ? '指定地点' : '出生地' } };
  })() : null;
  const period = flow.period ? (await import('./astrolabe-period')).scanAstrolabePeriod(flow.period, birth, natal) : null;
  const profection = selected.includes('profection')
    ? beforeBirth
      ? { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' }
      : {
          status: 'calculated' as const,
          ...calculateAstroProfection(natalJd, referenceJd, birth.latitude, birth.longitude, 'tropical', engine),
        }
    : null;
  const zodiacalReleasing = selected.includes('zodiacal-releasing')
    ? beforeBirth
      ? { status: 'not-applicable' as const, reason: '参考时刻早于出生瞬时。' }
      : {
          status: 'calculated' as const,
          ...calculateAstroZodiacalReleasing(natalJd, referenceJd, birth.latitude, birth.longitude, 'tropical', engine),
        }
    : null;
  const astrocartographyReport = selected.includes('astrocartography')
    ? {
        status: 'calculated' as const,
        ...calculateAstrocartographySummary(natalJd, undefined, engine),
      }
    : null;
  return {
    reference,
    selected,
    transit,
    solarReturn: returns,
    secondary,
    solarArc,
    profection,
    zodiacalReleasing,
    astrocartography: astrocartographyReport,
    period,
    limitations: [
      '行运是参考瞬时的快照，不代表整年、整月或整日的全部变化。',
      '次限采用回归年 365.2425 日换算一岁一日；太阳弧采用推进太阳与本命太阳黄经之差。',
      flow.solarReturnLocation ? '太阳返照宫位按指定地点计算；年、月、日参考时点仍按出生地时区定位。' : '太阳返照宫位按出生地计算；可指定返照地点经纬度。',
      ...(selected.includes('zodiacal-releasing') ? ['黄道释放采用希腊化 360 日/年标准，解绑转折（LB）按 Valens 对宫跳跃规则定位。'] : []),
      ...(selected.includes('astrocartography') ? ['星图地理为主要城市与纬度带四轴能量线摘要，实际落脚仍须核对全盘。'] : []),
      ...(period ? [] : ['未启用周期事件扫描。']),
      '出生时间范围比较需使用西洋星盘出生范围；传统推运不能保证现实事件。',
    ],
  };
}
