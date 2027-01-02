import { getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { fnv1a32 } from '../shared/hash';
import { angleModel, angleOffsets, angleMargin, angleSpan, stationStart, stationEnd } from './station-format';
import table from './angle-brackets.json';

const MAX_ANGLE_BRACKET_CACHE = 256;
const cache = new Map<string, Float64Array>();

/**
 * 仅在已实测异号、已证明单根的弧内加快落秒。表中是特定行星黄经差变号的 UTC 夹区：
 * 在整秒两侧 ±488ms 的真实残差异号，原 10ms 二分格中点也一定舍入此秒。
 * 无提示、夹区超出当前弧、角度不符均继续实时求根。表不参与判断有无相位。
 */
export function bracketedAngleSecond(p: string, q: string, offset: number, left: number, right: number) {
  if (getEmbeddedEphemerisEpoch() || left < stationStart || right >= stationEnd || table.model !== angleModel) return undefined;
  const key = p < q ? p + '/' + q : q + '/' + p;
  const angle = p < q || offset === 180 ? offset : -offset;
  let roots = cache.get(key);
  if (roots) {
    cache.delete(key);
    cache.set(key, roots);
  } else {
    if (!Object.hasOwn(table.index, key)) return undefined;
    const row = (table.index as Record<string, { data: string; hash: number }>)[key];
    if (!row?.data || fnv1a32(row.data) !== row.hash) return undefined;
    const raw = atob(row.data);
    if (raw.length % 4) return undefined;
    const decoded = [];
    let seconds = 0;
    for (let i = 0; i < raw.length; i += 4) {
      const word = raw.charCodeAt(i) | (raw.charCodeAt(i + 1) << 8) |
        (raw.charCodeAt(i + 2) << 16) | (raw.charCodeAt(i + 3) << 24);
      if (!word) { seconds += angleSpan; continue; }
      seconds += word >>> 3;
      decoded.push(seconds * 8 + (word & 7));
    }
    if (cache.size >= MAX_ANGLE_BRACKET_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(key, roots = Float64Array.from(decoded));
  }
  const threshold = (left - stationStart) / 1000 * 8;
  let lo = 0, hi = roots.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (roots[mid] < threshold) lo = mid + 1;
    else hi = mid;
  }
  for (; lo < roots.length; lo++) {
    const time = stationStart + Math.floor(roots[lo] / 8) * 1000;
    if (time + angleMargin >= right) break;
    if (time - angleMargin > left && angleOffsets[roots[lo] % 8] === angle) return time;
  }
  return undefined;
}
