import positionsData from './positions-tables.json';
import { Astronomy, type Body } from '../astronomy/engine';
import { inputError } from '../../core/domain-error-base';
import {
  J2000_JD,
  DAY_MS,
  normalizeDegrees as normalizeLongitude,
  signedDegreesDifference as signedAngle,
} from '../astronomy/ephemeris';
import { normalizeLongitude as normalizePeriodAngle } from '../astronomy/circle-math';
import { MOTION_HALF_STEP_DAYS } from '../astronomy/root-finder';
import { ziqiLongitude } from './ziqi';
const { MakeTime, Rotation_EQJ_ECT, GeoMoon, RotateState, StateVector } = Astronomy;

const JULIAN_CENTURY_DAYS = 36_525;
// Astronomy Engine 的数值时间是自 J2000 正午起的 UT 日数。Date 会把求根时刻朝零截到整毫秒。
const astroTimeAt = (utcMs: number) => MakeTime((utcMs - Date.UTC(2000, 0, 1, 12)) / DAY_MS);
const LUNAR_INCLINATION_DEGREES = 5.1453964;

function modArcSeconds(value: number): number {
  return ((value % 1_296_000) + 1_296_000) % 1_296_000;
}

/** Moshier mean lunar elements. Retain the original term order for rounding. */
function meanLunarElement(jd: number, { cycle, linear, correction, epoch, secular }: typeof positionsData.meanLunarElements.node) {
  const t = (jd - J2000_JD) / JULIAN_CENTURY_DAYS;
  const [quadratic, cubic, quartic] = secular;
  const arc = modArcSeconds(cycle * (t % 1) + linear * t - correction * t + epoch);
  return arc + ((quartic * t + cubic) * t + quadratic) * (t * t);
}

const meanLunarElements = positionsData.meanLunarElements;
function meanNodeOfDate(jdTt: number): number {
  const node = meanLunarElement(jdTt, meanLunarElements.node);
  const elongation = meanLunarElement(jdTt, meanLunarElements.elongation);
  return normalizeLongitude(((elongation - node) / 3600 + 360) % 360);
}

function meanApogeeOfDate(jdTt: number): number {
  const anomaly = meanLunarElement(jdTt, meanLunarElements.anomaly);
  const elongation = meanLunarElement(jdTt, meanLunarElements.elongation);
  return normalizeLongitude((modArcSeconds(elongation - anomaly + 648_000) / 3600 + 360) % 360);
}

/** 改用 TT 与黄经章动对齐真黄道之日（与西占 mean_node 同口径）。 */
function moshierMeanNodeLongitude(utcMs: number): number {
  const time = astroTimeAt(utcMs);
  const jdTt = time.tt + J2000_JD;
  const nutationDeg = Astronomy.e_tilt(time).dpsi / 3600;
  return normalizeLongitude(meanNodeOfDate(jdTt) + nutationDeg);
}

function trueNodeLongitude(utcMs: number, moonAt = GeoMoon): number {
  const time = astroTimeAt(utcMs);
  const rotation = Rotation_EQJ_ECT(time);
  const center = moonAt(time);
  // 极短的两点位置差分会在停逆附近放大舍入误差。
  // 在惯性系求四阶速度，随后按同一瞬时旋转r、v，保持真交点的r×v定义。
  const stepDays = 1 / 24;
  const before = moonAt(time.AddDays(-stepDays));
  const after = moonAt(time.AddDays(stepDays));
  const before2 = moonAt(time.AddDays(-2 * stepDays));
  const after2 = moonAt(time.AddDays(2 * stepDays));
  const velocity = (axis: 'x' | 'y' | 'z') =>
    (8 * (after[axis] - before[axis]) - (after2[axis] - before2[axis])) / (12 * stepDays);
  const state = RotateState(
    rotation,
    new StateVector(
      center.x,
      center.y,
      center.z,
      velocity('x'),
      velocity('y'),
      velocity('z'),
      time,
    ),
  );
  const hx = state.y * state.vz - state.z * state.vy;
  const hy = state.z * state.vx - state.x * state.vz;
  return normalizeLongitude(Math.atan2(hx, -hy) * (180 / Math.PI));
}

function moshierMeanLilithLongitude(utcMs: number): number {
  const time = astroTimeAt(utcMs);
  const jdTt = time.tt + J2000_JD;
  const node = meanNodeOfDate(jdTt);
  const apogee = meanApogeeOfDate(jdTt);
  const u = ((apogee - node) * Math.PI) / 180;
  const meanLon =
    node +
    Math.atan2(Math.cos((LUNAR_INCLINATION_DEGREES * Math.PI) / 180) * Math.sin(u), Math.cos(u)) *
      (180 / Math.PI);
  return normalizeLongitude(meanLon + Astronomy.e_tilt(time).dpsi / 3600);
}

const planets: readonly [string, Body, string][] = [
  ['太阳', Astronomy.Body.Sun, '日'], ['太阴', Astronomy.Body.Moon, '月'], ['辰星(水)', Astronomy.Body.Mercury, '水'],
  ['太白(金)', Astronomy.Body.Venus, '金'], ['荧惑(火)', Astronomy.Body.Mars, '火'], ['岁星(木)', Astronomy.Body.Jupiter, '木'], ['镇星(土)', Astronomy.Body.Saturn, '土'],
];
const MEAN_FIVE_PLANET_SPEED: Readonly<Record<string, number>> = {
  水: 0.9856,
  金: 0.9856,
  火: 0.5240,
  木: 0.0831,
  土: 0.0335,
};
export type QizhengMotionState = '留' | '逆' | '迟' | '顺' | '疾';
// 与周期停逆求根取完全相同的前后一分钟。真交点本身的惯性系导数另用四阶差分。
export const MOTION_HALF_STEP_MS = MOTION_HALF_STEP_DAYS * DAY_MS;
/** 与周期扫描保持相同的噪声带。120 秒差的 1e-10° 对应日速 7.2e-8°，独立于传统留态的均速 5%。 */
export function motionDelta(before: number, after: number) {
  const turn = normalizePeriodAngle(after - before);
  const arc = turn > 180 ? turn - 360 : turn;
  return Math.abs(arc) < 1e-10 ? 0 : arc;
}
function classifyFivePlanetMotion(key: string, speedDegPerDay: number): QizhengMotionState {
  const mean = MEAN_FIVE_PLANET_SPEED[key] ?? 0.5;
  const ratio = Math.abs(speedDegPerDay) / mean;
  if (ratio <= 0.05) return '留';
  if (speedDegPerDay < 0) return '逆';
  if (ratio < 0.75) return '迟';
  if (ratio <= 1.25) return '顺';
  return '疾';
}

function planetLongitude(body: Body, time: ReturnType<typeof MakeTime>) {
  return body === Astronomy.Body.Moon ? Astronomy.EclipticGeoMoon(time).lon : Astronomy.Ecliptic(Astronomy.GeoVector(body, time, true)).elon;
}

/** 周期搜索只读取指定星曜的黄经，避免为每次求根重复计算所有星体与逆行状态。 */
export function sampleLongitudes(timestamp: number, names: readonly string[], options?: { nodeModel?: 'true' | 'mean' }, moonAt?: typeof GeoMoon) {
  if (!Number.isFinite(timestamp)) throw inputError('星位计算时刻无效。', 'birth');
  const wanted = new Set(names), byName = new Map<string, number>();
  let time: ReturnType<typeof MakeTime> | undefined;
  for (const [name, body] of planets) if (wanted.has(name)) {
    // 年片普通行星由同一整毫秒时标生成。真交点另由本次搜索在连续 UT 上重建。
    time ??= MakeTime(new Date(timestamp));
    byName.set(name, normalizeLongitude(planetLongitude(body, time)));
  }
  if (wanted.has('罗睺(火余)') || wanted.has('计都(土余)')) {
    const node = options?.nodeModel === 'mean'
      ? moshierMeanNodeLongitude(timestamp)
      : trueNodeLongitude(timestamp, moonAt);
    if (wanted.has('罗睺(火余)')) byName.set('罗睺(火余)', node);
    if (wanted.has('计都(土余)')) byName.set('计都(土余)', normalizeLongitude(node + 180));
  }
  if (wanted.has('月孛(水余)')) byName.set('月孛(水余)', moshierMeanLilithLongitude(timestamp));
  if (wanted.has('紫炁(木余)')) byName.set('紫炁(木余)', ziqiLongitude(timestamp));
  if (byName.size !== wanted.size) throw new Error('周期采样包含未知星曜。');
  return names.map((name) => ({ name, longitude: byName.get(name)! }));
}

export function createPeriodLongitudeSampler() {
  const lunarVectors = new Map<number, ReturnType<typeof GeoMoon>>();
  const moonAt: typeof GeoMoon = (date) => {
    const time = MakeTime(date);
    // GeoMoon's inertial coordinates depend on TT; reuse only exact TT matches.
    let vector = lunarVectors.get(time.tt);
    if (!vector) {
      vector = GeoMoon(time);
      if (lunarVectors.size >= 16_384) lunarVectors.clear();
      lunarVectors.set(time.tt, vector);
    }
    return vector;
  };
  return (timestamp: number, names: readonly string[]) => sampleLongitudes(timestamp, names, undefined, moonAt);
}

function remaindersAt(timestamp: number, useMeanNode: boolean) {
  const lilith = moshierMeanLilithLongitude(timestamp);
  const node = useMeanNode
    ? moshierMeanNodeLongitude(timestamp)
    : trueNodeLongitude(timestamp);
  const nodeRetrograde = useMeanNode || motionDelta(
    trueNodeLongitude(timestamp - MOTION_HALF_STEP_MS), trueNodeLongitude(timestamp + MOTION_HALF_STEP_MS),
  ) < 0;
  return [
    { name: '罗睺(火余)', longitude: node, retrograde: nodeRetrograde, source: useMeanNode ? 'Moshier 平均月交点' : 'Astronomy Engine 真月交点', precision: '现代天文计算' as const },
    { name: '计都(土余)', longitude: normalizeLongitude(node + 180), retrograde: nodeRetrograde, source: useMeanNode ? '平均月交点对宫' : '真月交点对宫', precision: '现代天文计算' as const },
    { name: '月孛(水余)', longitude: lilith, retrograde: signedAngle(moshierMeanLilithLongitude(timestamp + 86_400_000), moshierMeanLilithLongitude(timestamp - 86_400_000)) < 0, source: 'Moshier 平均月孛模型', precision: '现代天文计算' as const },
    { name: '紫炁(木余)', longitude: ziqiLongitude(timestamp), retrograde: false, source: '《七政算内篇》紫炁均速模型', precision: '传统均速模型' as const },
  ].map((item) => ({ ...item, kind: '四余' as const, key: null }));
}

function positionsFor(selected: typeof planets, timestamp: number, options?: { nodeModel?: 'true' | 'mean' }) {
  if (!Number.isFinite(timestamp)) throw inputError('星位计算时刻无效。', 'birth');
  const center = MakeTime(new Date(timestamp));
  const before = MakeTime(new Date(timestamp - MOTION_HALF_STEP_MS));
  const after = MakeTime(new Date(timestamp + MOTION_HALF_STEP_MS));
  const regular = selected.map(([name, body, key]) => {
    const isLuminary = body === Astronomy.Body.Sun || body === Astronomy.Body.Moon;
    const rawSpeed = isLuminary ? undefined : motionDelta(planetLongitude(body, before), planetLongitude(body, after))
      * DAY_MS / (2 * MOTION_HALF_STEP_MS);
    const retrograde = rawSpeed !== undefined && rawSpeed < 0;
    return {
      name, kind: '七政' as const, key, longitude: normalizeLongitude(planetLongitude(body, center)),
      retrograde,
      ...(rawSpeed !== undefined ? { speedDegPerDay: rawSpeed, motionState: classifyFivePlanetMotion(key, rawSpeed) } : {}),
      source: 'Astronomy Engine 地心视黄经', precision: '现代天文计算' as const,
    };
  });
  return [...regular, ...remaindersAt(timestamp, options?.nodeModel === 'mean')];
}

const slowPlanets = planets.filter(([, body]) => body === Astronomy.Body.Jupiter || body === Astronomy.Body.Saturn);
export function slowPositionsAt(timestamp: number, options?: { nodeModel?: 'true' | 'mean' }) {
  return positionsFor(slowPlanets, timestamp, options);
}

/** 七政使用现代星历；月交点（支持真交点与平均交点）、平均月孛和紫炁分别标记来源。 */
export function positionsAt(timestamp: number, options?: { nodeModel?: 'true' | 'mean' }) {
  return positionsFor(planets, timestamp, options);
}

/** 计算出生地地平真上升点（Ascendant）视黄经。 */
export function ascendantLongitude(timestamp: number, latitude: number, longitude: number): number {
  if (!Number.isFinite(timestamp)) throw inputError('计算地平真上升点（ASC）需要有效时刻。', 'birth');
  if (!Number.isFinite(latitude) || Math.abs(latitude) >= 90) {
    throw inputError('计算地平真上升点（ASC）不支持南北极点（|纬度| >= 90°）。', 'birth.latitude');
  }
  if (!Number.isFinite(longitude)) {
    throw inputError('计算地平真上升点（ASC）需要有效经度。', 'birth.longitude');
  }
  const time = MakeTime(new Date(timestamp));
  const gst = Astronomy.SiderealTime(time);
  const ramc = normalizeLongitude(gst * 15 + longitude) * (Math.PI / 180);
  const eps = Astronomy.e_tilt(time).tobl * (Math.PI / 180);
  const phi = latitude * (Math.PI / 180);
  const x = Math.cos(phi) * Math.cos(ramc);
  const y = Math.cos(phi) * Math.sin(ramc) * Math.cos(eps) + Math.sin(phi) * Math.sin(eps);
  if (Math.hypot(x, y) < 1e-12) throw inputError('黄道与地平重合，无法确定地平真上升点（ASC）。', 'birth.latitude');
  const intersection = Math.atan2(x, -y);
  // Dot the equatorial intersection vector with the local east direction.
  const east = -Math.sin(ramc) * Math.cos(intersection) + Math.cos(ramc) * Math.sin(intersection) * Math.cos(eps);
  return normalizeLongitude((intersection + (east < 0 ? Math.PI : 0)) * (180 / Math.PI));
}

export function skyAt(timestamp: number, latitude: number, longitude: number) {
  if (!Number.isFinite(timestamp) || !Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude)) {
    throw inputError('太阳地平高度计算需要有效时刻及经纬度。', 'birth');
  }
  const time = Astronomy.MakeTime(new Date(timestamp)), observer = new Astronomy.Observer(latitude, longitude, 0);
  const equatorial = Astronomy.Equator(Astronomy.Body.Sun, time, observer, true, true);
  const horizon = Astronomy.Horizon(time, observer, equatorial.ra, equatorial.dec, 'normal');
  return { sunAltitudeDegrees: horizon.altitude, sunAzimuthDegrees: horizon.azimuth,
    limitation: '太阳视高度采用标准大气折射和海拔零米，不等于实际可见光照或日出日落时刻。' };
}

