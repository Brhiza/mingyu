import { J2000_JD, timestampToJulianDay } from '../shared/julian-day';
import { normalizeDegrees } from './circle-math';

export * from './circle-math';

export * from '../shared/julian-day';

/** 回归年标准天数（J2000 基准 365.24219 日）。 */
export const TROPICAL_YEAR_DAYS = 365.24219;
export const TROPICAL_YEAR_MS = TROPICAL_YEAR_DAYS * 86_400_000;

/** Meeus/NOAA 太阳视黄经低阶公式；用于节气独立核验与交叉巡检，不取代主星历。 */
export function apparentSunLongitudeMeeus(utcTimestamp: number): number {
  if (!Number.isFinite(utcTimestamp)) throw new RangeError('太阳视黄经参考时间无效。');
  const julianDay = timestampToJulianDay(utcTimestamp);
  const t = (julianDay - J2000_JD) / 36525;
  const geometricMeanLongitude = normalizeDegrees(
    280.46646 + 36000.76983 * t + 0.0003032 * t ** 2,
  );
  const meanAnomaly = normalizeDegrees(
    357.52911 + 35999.05029 * t - 0.0001537 * t ** 2 + t ** 3 / 24490000,
  );
  const anomalyRadians = (meanAnomaly * Math.PI) / 180;
  const equationOfCenter =
    (1.914602 - 0.004817 * t - 0.000014 * t ** 2) * Math.sin(anomalyRadians) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * anomalyRadians) +
    0.000289 * Math.sin(3 * anomalyRadians);
  const trueLongitude = geometricMeanLongitude + equationOfCenter;
  const omega = ((125.04 - 1934.136 * t) * Math.PI) / 180;
  return normalizeDegrees(trueLongitude - 0.00569 - 0.00478 * Math.sin(omega));
}
