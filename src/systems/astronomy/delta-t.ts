import { inputError } from '../../core/domain-error-base';
import { J2000_JD } from '../shared/julian-day';

export const DELTA_T_VALID_YEAR_RANGE = [-500, 2201] as const;

const MODERN_BASE_YEAR = 2025;
const MODERN_BASE_SECONDS = 69.2;
const MODERN_LINEAR_RATE = -0.04;
const MODERN_QUADRATIC_COEFF = 32;

/** 与 Caelus 远期自转模型同式的现代二次外推（2025 后：69.2 − 0.04·Δy + 32·(Δy/100)²）。 */
export function modernFutureDeltaTSeconds(decimalYear: number): number {
  const dy = decimalYear - MODERN_BASE_YEAR;
  return MODERN_BASE_SECONDS + MODERN_LINEAR_RATE * dy + MODERN_QUADRATIC_COEFF * (dy / 100) ** 2;
}

/** 锚定末次观测/预报锚点，消除接缝阶跃并保证 time-scales 与 western-clock 共享同一远期曲线。 */
export function postForecastDeltaTSeconds(jdUt: number, anchorJdUt: number, anchorSeconds: number): number {
  const yearAt = (jd: number) => 2000 + (jd - J2000_JD) / 365.25;
  return anchorSeconds + (modernFutureDeltaTSeconds(yearAt(jdUt)) - modernFutureDeltaTSeconds(yearAt(anchorJdUt)));
}

/**
 * 估算 TT−UT1（ΔT）秒数：
 * - 1900 年前与 1900–2005：NASA/Espenak–Meeus 历史分段多项式；
 * - 2005–2025：三次 Hermite 平滑衔接至现代基准（2025 = 69.2s，斜率 -0.04s/年）；
 * - 2025 及以后：与 Caelus / western-clock 统一的现代长期二次外推曲线。
 */
export function estimateDeltaTSeconds(decimalYear: number) {
  if (!Number.isFinite(decimalYear)) {
    throw inputError('ΔT 估算的 UTC 年份必须是有限数值。', 'year');
  }
  let value: number;
  if (decimalYear < -500) {
    const u = (decimalYear - 1820) / 100;
    value = -20 + 32 * u ** 2;
  } else if (decimalYear < 500) {
    const u = decimalYear / 100;
    value =
      10583.6 -
      1014.41 * u +
      33.78311 * u ** 2 -
      5.952053 * u ** 3 -
      0.1798452 * u ** 4 +
      0.022174192 * u ** 5 +
      0.0090316521 * u ** 6;
  } else if (decimalYear < 1600) {
    const u = (decimalYear - 1000) / 100;
    value =
      1574.2 -
      556.01 * u +
      71.23472 * u ** 2 +
      0.319781 * u ** 3 -
      0.8503463 * u ** 4 -
      0.005050998 * u ** 5 +
      0.0083572073 * u ** 6;
  } else if (decimalYear < 1700) {
    const t = decimalYear - 1600;
    value = 120 - 0.9808 * t - 0.01532 * t ** 2 + t ** 3 / 7129;
  } else if (decimalYear < 1800) {
    const t = decimalYear - 1700;
    value = 8.83 + 0.1603 * t - 0.0059285 * t ** 2 + 0.00013336 * t ** 3 - t ** 4 / 1174000;
  } else if (decimalYear < 1860) {
    const t = decimalYear - 1800;
    value =
      13.72 -
      0.332447 * t +
      0.0068612 * t ** 2 +
      0.0041116 * t ** 3 -
      0.00037436 * t ** 4 +
      0.0000121272 * t ** 5 -
      0.0000001699 * t ** 6 +
      0.000000000875 * t ** 7;
  } else if (decimalYear < 1900) {
    const t = decimalYear - 1860;
    value =
      7.62 +
      0.5737 * t -
      0.251754 * t ** 2 +
      0.01680668 * t ** 3 -
      0.0004473624 * t ** 4 +
      t ** 5 / 233174;
  } else if (decimalYear < 1920) {
    const t = decimalYear - 1900;
    value = -2.79 + 1.494119 * t - 0.0598939 * t ** 2 + 0.0061966 * t ** 3 - 0.000197 * t ** 4;
  } else if (decimalYear < 1941) {
    const t = decimalYear - 1920;
    value = 21.2 + 0.84493 * t - 0.0761 * t ** 2 + 0.0020936 * t ** 3;
  } else if (decimalYear < 1961) {
    const t = decimalYear - 1950;
    value = 29.07 + 0.407 * t - t ** 2 / 233 + t ** 3 / 2547;
  } else if (decimalYear < 1986) {
    const t = decimalYear - 1975;
    value = 45.45 + 1.067 * t - t ** 2 / 260 - t ** 3 / 718;
  } else if (decimalYear < 2005) {
    const t = decimalYear - 2000;
    value =
      63.86 +
      0.3345 * t -
      0.060374 * t ** 2 +
      0.0017275 * t ** 3 +
      0.000651814 * t ** 4 +
      0.00002373599 * t ** 5;
  } else if (decimalYear < MODERN_BASE_YEAR) {
    // 三次 Hermite 连接 2005（64.670s，斜率 0.37806s/年）与 2025（69.2s，斜率 -0.04s/年）
    const span = MODERN_BASE_YEAR - 2005;
    const u = (decimalYear - 2005) / span;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    value = h00 * 64.668575 + h10 * (0.37806 * span) + h01 * MODERN_BASE_SECONDS + h11 * (MODERN_LINEAR_RATE * span);
  } else {
    value = modernFutureDeltaTSeconds(decimalYear);
  }
  return Number(value.toFixed(3));
}

