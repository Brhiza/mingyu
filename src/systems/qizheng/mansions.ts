import mansionsData from './mansions-tables.json';
import { locateInCyclicIntervals, normalizeDegrees as normalize, shortestArcDegrees } from '../astronomy/circle-math';
import { Astronomy } from '../astronomy/engine';
import { estimateDeltaTSeconds } from '../astronomy/delta-t';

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



/** 公共星历库旋转替代自维护岁差、章动矩阵；输入为实际 UTC。 */
export function mansionBoundaries(date: Date): QizhengMansionBoundary[] {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) throw new Error('距星边界日期无效。');
  const year = date.getUTCFullYear(), start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
  const decimalYear = year + (date.getTime() - start) / (end - start), years = decimalYear - 2000;
  const tt = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86_400_000 + estimateDeltaTSeconds(decimalYear) / 86_400;
  const time = Astronomy.AstroTime.FromTerrestrialTime(tt), rotation = Astronomy.Rotation_EQJ_ECT(time);
  const boundaries = MANSION_STARS.map((star) => {
    const dec = (star.decJ2000Degrees + star.pmDecMasPerYear * years / 3_600_000) * Math.PI / 180;
    const ra = (star.raJ2000Degrees + star.pmRaMasPerYear * years / (3_600_000 * Math.cos(star.decJ2000Degrees * Math.PI / 180))) * Math.PI / 180;
    const vector = new Astronomy.Vector(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec), time);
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
