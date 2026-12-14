import { normalizeDegrees } from '../astronomy/circle-math';

/** 半圈对点。先加 180 再取模会丢失原值低位，尤会把 360° 前一格推到 0°。 */
export function oppositeSiderealLongitude(longitude: number) {
  const lon = normalizeDegrees(longitude);
  return lon >= 180 ? lon - 180 : Math.min(359.99999999999994, lon + 180);
}

/** 黄经要能反推出盘内同一星宿和足，临界点保留未舍入值。 */
export function siderealDisplayLongitude(lon: number | undefined, digits = 4) {
  if (lon === undefined) return '?';
  const rounded = Number(lon.toFixed(digits));
  return rounded < 360 && locateNakshatraPada(rounded).padaIndex === locateNakshatraPada(lon).padaIndex ? rounded : lon;
}

/** The 108 padas share start-inclusive, end-exclusive boundaries with the D9 and nakshatras. */
export function locateNakshatraPada(longitude: number) {
  const lon = normalizeDegrees(longitude);
  let padaIndex = Math.min(107, Math.floor(lon * 3 / 10));
  // Multiplication can round a longitude just below a boundary up to the next index.
  // Compare against the actual rational boundary rounded only once, including on exact cusps.
  if (lon < padaIndex * 10 / 3) padaIndex--;
  else if (lon >= (padaIndex + 1) * 10 / 3) padaIndex++;
  const index = Math.floor(padaIndex / 4);
  const start = index * 40 / 3;
  const end = (index + 1) * 40 / 3;
  return { index, padaIndex, pada: padaIndex % 4 + 1, d9SignIndex: padaIndex % 12, remaining: (end - lon) / (end - start) };
}
