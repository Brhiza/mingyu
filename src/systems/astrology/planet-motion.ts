import { signedDegreesDifference } from '../astronomy/circle-math';

// 一分钟差分在近停驻处可能只剩黄经末位数。内置行星和小天体采用六阶
// 中心差分，分开真交点解析速度、外部采样器自身速度与日月、恒星。
export const stationVelocityModel = 'planet-d6-4h';
export const stationStepDays = 1 / 6;
const planets = new Set(['mercury','venus','mars','jupiter','saturn','uranus','neptune','pluto',
  'chiron','ceres','pallas','juno','vesta']);
export function requiresStationRate(body: string, dailyRate: number) {
  return Math.abs(dailyRate) < 1e-6 && planets.has(body);
}

export function planetStationRate(longitude: (jd: number) => number, jd: number) {
  const pair = (n: number) => signedDegreesDifference(
    longitude(jd + n * stationStepDays), longitude(jd - n * stationStepDays));
  return (45 * pair(1) - 9 * pair(2) + pair(3)) / (60 * stationStepDays);
}
