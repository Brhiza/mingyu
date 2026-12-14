import { OUTER_COUNT, OUTER_ENVELOPE_UNITS_PER_DEGREE, outerRowHash } from './outer-planet-format';
import { normalizeDegrees, signedDegreesDifference } from './circle-math';
import {
  OUTER_START_MS,
  OUTER_END_MS,
  OUTER_STEP_MS,
  OUTER_UNITS_PER_DEGREE,
  OUTER_EPHEMERIS_TABLE,
} from './outer-planet-table';

export {
  OUTER_START_MS,
  OUTER_END_MS,
  OUTER_STEP_MS,
  OUTER_UNITS_PER_DEGREE,
  OUTER_EPHEMERIS_TABLE,
};

export type IndexedOuterPlanet = keyof typeof OUTER_EPHEMERIS_TABLE;

export function isIndexedOuterPlanet(body: string): body is IndexedOuterPlanet {
  return Object.hasOwn(OUTER_EPHEMERIS_TABLE, body);
}

export interface OuterPlanetWindow {
  startMs: number;
  endMs: number;
  /** Approximate station in the original cell, possibly outside the clipped window. */
  stationSeedMs: number | null;
  /** Without an envelope, the caller scans this cell without index pruning. */
  scanRequired?: true;
}

type Row = { longitudes: string; stations: string; envelopes: string; hash: number };
const indices = new Map<IndexedOuterPlanet, { packed: Row; longitudes: Uint16Array; stations: string; envelopes: string }>();
const sampleTime = (i: number) => Math.min(OUTER_END_MS, OUTER_START_MS + i * OUTER_STEP_MS);

function decodeIndex(body: IndexedOuterPlanet) {
  const packed = OUTER_EPHEMERIS_TABLE[body];
  const cached = indices.get(body);
  if (cached && cached.packed.hash === packed.hash && cached.packed.longitudes === packed.longitudes
    && cached.packed.stations === packed.stations && cached.packed.envelopes === packed.envelopes) return cached;
  if (outerRowHash(body, packed) !== packed.hash) return;
  const bytes = atob(packed.longitudes);
  const stations = atob(packed.stations);
  const envelopes = atob(packed.envelopes);
  if (bytes.length !== OUTER_COUNT + 2 || stations.length !== OUTER_COUNT || envelopes.length !== OUTER_COUNT) return;
  const longitudes = new Uint16Array(bytes.length - 1);
  longitudes[0] = bytes.charCodeAt(0) | (bytes.charCodeAt(1) << 8);
  const circle = 360 * OUTER_UNITS_PER_DEGREE;
  let delta = 0;
  for (let i = 1; i < longitudes.length; i++) {
    delta += (bytes.charCodeAt(i + 1) << 24) >> 24;
    longitudes[i] = (longitudes[i - 1] + delta + circle) % circle;
  }
  const index = { packed: { ...packed }, longitudes, stations, envelopes };
  indices.set(body, index);
  return index;
}

/** Find conservative candidate cells for a closed, forward zodiac arc, or a single boundary.
 * Time windows are clipped to index coverage. Callers refine crossings with their ephemeris.
 */
export function findOuterPlanetWindows(
  body: IndexedOuterPlanet, fromMs: number, toMs: number, startLongitude: number, endLongitude = startLongitude,
): OuterPlanetWindow[] {
  if (![fromMs, toMs, startLongitude, endLongitude].every(Number.isFinite)) return [];
  const start = Math.max(fromMs, OUTER_START_MS), end = Math.min(toMs, OUTER_END_MS);
  if (start > end) return [];
  const width = Math.abs(endLongitude - startLongitude) >= 360 ? 360 : normalizeDegrees(endLongitude - startLongitude);
  const index = decodeIndex(body);
  if (!index) return [{ startMs: start, endMs: end, stationSeedMs: null, scanRequired: true }];
  const { longitudes, stations, envelopes } = index;
  const cells = longitudes.length - 1;
  const first = Math.min(cells - 1, Math.floor((start - OUTER_START_MS) / OUTER_STEP_MS));
  const windows: OuterPlanetWindow[] = [];
  for (let i = first; i < cells; i++) {
    const cellStart = sampleTime(i), cellEnd = sampleTime(i + 1);
    if (cellStart > end) break;
    const startMs = Math.max(start, cellStart), endMs = Math.min(end, cellEnd);
    const bound = envelopes.charCodeAt(i);
    const station = stations.charCodeAt(i);
    if (!bound || !Number.isFinite(station)) {
      windows.push({ startMs, endMs, stationSeedMs: null, scanRequired: true });
      continue;
    }
    const lon = longitudes[i] / OUTER_UNITS_PER_DEGREE;
    const from = signedDegreesDifference(lon, startLongitude);
    const to = from + signedDegreesDifference(longitudes[i + 1] / OUTER_UNITS_PER_DEGREE, lon);
    const margin = bound / OUTER_ENVELOPE_UNITS_PER_DEGREE;
    const low = Math.min(from, to) - margin, high = Math.max(from, to) + margin;
    if (Math.ceil((low - width) / 360) > Math.floor(high / 360)) continue;
    windows.push({
      startMs,
      endMs,
      stationSeedMs: station ? cellStart + (cellEnd - cellStart) * (station - 1) / 254 : null,
    });
  }
  return windows;
}
