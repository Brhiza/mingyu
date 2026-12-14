import mansionsData from './mansions-tables.json';
import { locateInCyclicIntervals, normalizeDegrees as normalize, shortestArcDegrees } from '../astronomy/circle-math';
import { Astronomy } from '../astronomy/engine';

export interface QizhengMansionStar {
  mansion: string;
  chineseName: string;
  simbadId: string;
  raJ2000Degrees: number;
  decJ2000Degrees: number;
  pmRaMasPerYear: number;
  pmDecMasPerYear: number;
}

export interface QizhengMansionBoundary extends QizhengMansionStar {
  longitude: number;
  widthDegrees: number;
}

/** SIMBAD J2000 距星和自行；按乾隆修订的二十八宿次序。 */
export const MANSION_STARS: readonly QizhengMansionStar[] = mansionsData.MANSION_STARS;



const AU_PER_DAY_SPEED_OF_LIGHT = 173.14463267424034;

/** 公共星历库旋转替代自维护岁差、章动矩阵并补齐恒星周年光行差；输入为实际 UTC。 */
export function mansionBoundaries(date: Date): QizhengMansionBoundary[] {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) throw new Error('距星边界日期无效。');
  const time = Astronomy.MakeTime(date), rotation = Astronomy.Rotation_EQJ_ECT(time);
  // 自行以 J2000.0 TT 起算的儒略年为单位，pmRA 已含 cosδ。只给定切向自行，
  // 按无径向分量的直线运动外推方向，不能补造距离、视差或径向速度。
  const mas = time.tt / 365.25 * Math.PI / (180 * 3_600_000);
  const earth = Astronomy.HelioState(Astronomy.Body.Earth, time);
  const bx = earth.vx / AU_PER_DAY_SPEED_OF_LIGHT;
  const by = earth.vy / AU_PER_DAY_SPEED_OF_LIGHT;
  const bz = earth.vz / AU_PER_DAY_SPEED_OF_LIGHT;
  const inverseGamma = Math.sqrt(1 - (bx * bx + by * by + bz * bz));
  const boundaries = MANSION_STARS.map((star) => {
    const dec = star.decJ2000Degrees * Math.PI / 180, ra = star.raJ2000Degrees * Math.PI / 180;
    const east = star.pmRaMasPerYear * mas, north = star.pmDecMasPerYear * mas;
    const scale = Math.hypot(1, east, north);
    const radial = Math.cos(dec) - north * Math.sin(dec);
    const ux = (radial * Math.cos(ra) - east * Math.sin(ra)) / scale;
    const uy = (radial * Math.sin(ra) + east * Math.cos(ra)) / scale;
    const uz = (Math.sin(dec) + north * Math.cos(dec)) / scale;
    // 地球瞬时日心速度施加周年光行差。洛伦兹变换的公共分母由方向归一化消去。
    const factor = 1 + (ux * bx + uy * by + uz * bz) / (1 + inverseGamma);
    const ax = ux * inverseGamma + bx * factor, ay = uy * inverseGamma + by * factor, az = uz * inverseGamma + bz * factor;
    const len = Math.hypot(ax, ay, az);
    const vector = new Astronomy.Vector(ax / len, ay / len, az / len, time);
    const ecliptic = Astronomy.RotateVector(rotation, vector);
    return { ...star, longitude: normalize(Math.atan2(ecliptic.y, ecliptic.x) * 180 / Math.PI), widthDegrees: 0 };
  }).sort((a, b) => a.longitude - b.longitude);
  return boundaries.map((star, index) => ({ ...star, widthDegrees: normalize(boundaries[(index + 1) % 28].longitude - star.longitude) }));
}

/** 黄经落在本距星及下一距星之间；输入边界必须完整连续。 */
export function locateMansion(longitude: number, boundaries: readonly QizhengMansionBoundary[]) {
  if (!Number.isFinite(longitude) || boundaries.length !== 28) throw new Error('宿度需要有效黄经及完整二十八宿边界。');
  const sorted = [...boundaries].sort((a, b) => a.longitude - b.longitude), target = normalize(longitude);
  if (new Set(sorted.map((star) => star.mansion)).size !== 28 || sorted.some((star, i) => !Number.isFinite(star.longitude) || !Number.isFinite(star.widthDegrees) || star.widthDegrees <= 0 || Math.abs(normalize(sorted[(i + 1) % 28].longitude - star.longitude) - star.widthDegrees) > 1e-7)) throw new Error('距星边界缺失或不连续。');
  // 浮点变换在重复调用中可能有约 1e-11° 的差异；微角秒级范围统一归入距星边界。
  const star = sorted[locateInCyclicIntervals(target, sorted.map((item) => item.longitude), 1, 1e-9)];
  return { xiu: star.mansion, xiuDegree: shortestArcDegrees(target, star.longitude) <= 1e-9 ? 0 : normalize(target - star.longitude) };
}
