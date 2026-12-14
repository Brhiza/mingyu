import { fnv1a32 } from '../shared/hash';
import { timestampToJulianDay } from '../shared/julian-day';
import { getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { phaseModel, phaseTicks, phaseSpacing, stationStart, stationEnd } from './station-format';
import table from './phase-index-tables.json';

let offsets: DataView | undefined;

/** 朔望、上下弦只取地心视黄经差，不用日月食食甚代替。索引存相邻 JD 中首次转正的 JD。
 * 用户页格可以任意起算，触点偏差要用该页原始二分的中点，不能用整秒或索引时刻替代。
 */
export function indexedPhaseRoot(times: number[], left: number, right: number, target: number,
  residual: (t: number) => number) {
  if (getEmbeddedEphemerisEpoch() || left < stationStart || right >= stationEnd || table.model !== phaseModel) return;
  if (!offsets) {
    if (!table.data || fnv1a32(table.data) !== table.hash) return;
    const raw = atob(table.data);
    if (raw.length % 4) return;
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    offsets = new DataView(bytes.buffer);
  }
  const tick = (t: number) => timestampToJulianDay(t) * phaseTicks;
  const offset = target / 90 - table.first;
  const cycles = ((tick((left + right) / 2) - table.zero) / phaseSpacing - offset) / 4;
  const i = Math.round(cycles) * 4 + offset;
  if (i < 0 || i * 4 >= offsets.byteLength) return;
  const crossing = table.zero + i * phaseSpacing + offsets.getInt32(i * 4, true);
  // 每页上限 7 天，同一相位在页内至多一次。null 表示确定不在窗内，
  // undefined 表示历表不适用或贴近格端，调用者须恢复实时求根。
  if (crossing < tick(left) - 3 || crossing > tick(right) + 3) return null;
  const j = times.findIndex(t => tick(t) >= crossing);
  if (j <= 0) return;
  let lo = times[j - 1], hi = times[j];
  if (lo < left || hi > right || crossing - tick(lo) < 4 || tick(hi) - crossing < 4) return;
  while (hi - lo > 10) {
    const mid = lo + (hi - lo) / 2;
    const distance = tick(mid) - crossing;
    // 给浮点函数、角度归一及端值恰等留余量。贴近零点时仍在原格上实测。
    const value = Math.abs(distance) <= 3 ? residual(mid) : distance;
    if (value === 0) return mid;
    if (value < 0) lo = mid;
    else hi = mid;
  }
  return lo + (hi - lo) / 2;
}
