import { fnv1a32 } from '../shared/hash';
import { getEmbeddedEphemerisEpoch } from '../astrology/ephemeris';
import { pathSize, restoreStation, stationBytes, stationEnd, stationModel, stationStart, stationStep } from './station-format';
import table from './station-index-tables.json';

type Row = { hash: number; data: string };
type Turns = { cells: Uint32Array; paths: Uint32Array };
const MAX_STATION_CACHE = 256;
const cache = new Map<string, Turns>();

/** 仅对内置地心回归黄道使用。索引覆盖范围、模型或校验值不匹配时返回 undefined 实时计算。
 * 存储的仅是天体绝对停驻；本命相位、相对速度与宫界不允许由它替代。 */
export function westernStations(body: string, start: number, end: number) {
  if (getEmbeddedEphemerisEpoch() || start < stationStart || end >= stationEnd || table.model !== stationModel) return;
  let turns = cache.get(body);
  if (turns) {
    cache.delete(body);
    cache.set(body, turns);
  } else {
    if (!Object.hasOwn(table.index, body)) return;
    const row = (table.index as Record<string, Row>)[body];
    if (!row || !row.data || fnv1a32(row.data) !== row.hash) return;
    const binary = atob(row.data);
    if (binary.length % stationBytes) return;
    const count = binary.length / stationBytes;
    const cells = new Uint32Array(count), paths = new Uint32Array(count);
    let cell = 0;
    for (let i = 0; i < count; i++) {
      const k = i * stationBytes;
      const low = binary.charCodeAt(k) | (binary.charCodeAt(k + 1) << 8)
        | (binary.charCodeAt(k + 2) << 16) | (binary.charCodeAt(k + 3) << 24);
      cell += (low >>> 27) + (binary.charCodeAt(k + 4) << 5);
      cells[i] = cell;
      paths[i] = low & (pathSize * 2 - 1);
    }
    turns = { cells, paths };
    if (cache.size >= MAX_STATION_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(body, turns);
  }
  const { cells, paths } = turns;
  const first = Math.floor((start - stationStart) / stationStep);
  const last = Math.floor((end - stationStart) / stationStep);
  let lo = 0, hi = cells.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cells[mid] < first) lo = mid + 1;
    else hi = mid;
  }
  const found: Array<{ at: number; direction: 'direct' | 'retrograde' }> = [];
  for (let i = lo; i < cells.length && cells[i] <= last; i++) {
    const at = restoreStation(cells[i], paths[i] >>> 1);
    if (at >= start && at <= end) found.push({ at, direction: paths[i] & 1 ? 'direct' : 'retrograde' });
  }
  return found;
}
