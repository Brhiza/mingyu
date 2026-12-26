import observations from './time-observations.json';
import { DAY_MS } from '../shared/julian-day';

const { daily: changes, predictions, startMjd, predictedErrors, lastObservedMjd, historical } = observations;
let cumulative = 0;
const daily = Int32Array.from(changes, change => cumulative += change);
// USNO historic_deltat.data：1899.000 起每 0.5 年一项，最后一项为
// 1973.000。沿用项目公历年进度，半年点在该年实际天数的中点。
const historicalDates = historical.map((_, i) => {
  const year = 1899 + (i >> 1);
  const start = Date.UTC(year, 0, 1);
  return (i % 2 ? (start + Date.UTC(year + 1, 0, 1)) / 2 : start) / DAY_MS + 40587;
});
export const firstHistoricalMjd = historicalDates[0];
export const dailyEndMjd = startMjd + daily.length - 1;
export const [forecastEndMjd, forecastEndSeconds] = predictions.at(-1)!;
export { mjdDate } from './clock-coverage';
const interpolate = (a: number, b: number, fraction: number) => a + (b - a) * fraction;

// UTC midnight samples of TT−UT1. Unlike TAI−UTC this curve spans leap seconds
// continuously. Do not round fractional days in position or speed evaluations.
export function tabulatedDeltaT(mjd: number) {
  if (mjd >= firstHistoricalMjd && mjd < startMjd) {
    let lo = 0, hi = historical.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (historicalDates[mid] <= mjd) lo = mid;
      else hi = mid;
    }
    const end = historicalDates[hi] ?? startMjd;
    return interpolate(historical[lo], historical[hi] ?? daily[0] / 1e5,
      (mjd - historicalDates[lo]) / (end - historicalDates[lo]));
  }
  if (mjd >= startMjd && mjd <= dailyEndMjd) {
    const i = Math.floor(mjd - startMjd);
    return interpolate(daily[i], daily[i + 1] ?? daily[i], mjd % 1) / 1e5;
  }
  if (mjd > dailyEndMjd) {
    let from = dailyEndMjd, value = daily.at(-1)! / 1e5;
    for (const [to, next] of predictions) {
      if (mjd <= to) return interpolate(value, next, (mjd - from) / (to - from));
      from = to;
      value = next;
    }
  }
  throw new RangeError('ΔT 查询超出历史、逐日及季度资料范围。');
}

// Values published at the bracketing forecast anchors, not a confidence bound
// on interpolation, long-term UTC or the positional model.
export function predictedErrorReference(mjd: number) {
  if (mjd <= lastObservedMjd || mjd > forecastEndMjd) return undefined;
  if (mjd <= dailyEndMjd) {
    const i = Math.ceil(mjd - lastObservedMjd) - 1;
    return Math.max(predictedErrors[i], predictedErrors[i-1] ?? 0) / 1e7;
  }
  let before = predictedErrors.at(-1)! / 1e7;
  for (const [to, , error] of predictions) {
    if (mjd <= to) return Math.max(before, error);
    before = error;
  }
  return undefined;
}
