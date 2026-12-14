import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { embeddedEphemeris as engine } from '../../src/systems/astrology/ephemeris.ts';
import { DAY_MS as day, timestampToJulianDay } from '../../src/systems/shared/julian-day.ts';
import {
  OUTER_START_MS as start, OUTER_END_MS as end, OUTER_STEP_MS as step, OUTER_COUNT as count,
  OUTER_UNITS_PER_DEGREE as units, OUTER_ENVELOPE_UNITS_PER_DEGREE as envelopeUnits, outerRowHash, outerStationRate,
} from '../../src/systems/astronomy/outer-planet-format.ts';

const { values } = parseArgs({ options: { output: { type: 'string' } } });
const circle = 360 * units;
const wrap = (x) => x > 180 ? x - 360 : x < -180 ? x + 360 : x;
const time = (i) => Math.min(end, start + i * step);
const packed = {};

for (const body of ['saturn', 'uranus', 'chiron']) {
  const longitude = (ms) => engine.longitude(body, timestampToJulianDay(ms));
  const samples = Array.from({ length: count + 1 }, (_, i) => longitude(time(i)));
  const deltas = Buffer.alloc(count + 2);
  const fixed = (lon) => Math.round(lon * units) % circle;
  deltas.writeUInt16LE(fixed(samples[0]));
  let previousDelta = 0;
  for (let i = 0; i < count; i++) {
    const difference = fixed(samples[i + 1]) - fixed(samples[i]);
    const delta = ((difference + circle * 1.5) % circle) - circle / 2;
    deltas.writeInt8(delta - previousDelta, i + 2);
    previousDelta = delta;
  }

  const stations = Buffer.alloc(count);
  // One-byte outward rounding of the maximum observed excess beyond the packed
  // endpoints. Zero means no verified envelope and requires direct scanning.
  const envelopes = Buffer.alloc(count);
  const speed = (ms) => outerStationRate(body, ms, longitude, true);
  let firstSpeed = speed(start);
  for (let i = 0; i < count; i++) {
    const from = time(i), to = time(i + 1);
    const anchor = fixed(samples[i]) / units;
    const last = wrap(fixed(samples[i + 1]) / units - anchor);
    const low = Math.min(0, last), high = Math.max(0, last);
    let excursion = 0;
    const measure = (lon) => {
      const offset = wrap(lon - anchor);
      excursion = Math.max(excursion, low - offset, offset - high);
    };

    measure(samples[i]);
    const fromSpeed = firstSpeed;
    let previousTime = from, previousSpeed = fromSpeed;
    const stationTimes = [];
    for (let ms = Math.min(from + day, to); ; ms = Math.min(ms + day, to)) {
      const currentSpeed = speed(ms);
      measure(ms === to ? samples[i + 1] : longitude(ms));
      if (previousSpeed * currentSpeed < 0) {
        let left = previousTime, right = ms;
        while (right - left > 1000) {
          const mid = Math.floor((left + right) / 2);
          if (Math.sign(speed(mid)) === Math.sign(previousSpeed)) left = mid;
          else right = mid;
        }
        const station = (left + right) / 2;
        stationTimes.push(station);
        measure(longitude(station));
      }
      if (currentSpeed !== 0) {
        previousTime = ms;
        previousSpeed = currentSpeed;
      }
      if (ms === to) {
        firstSpeed = currentSpeed;
        break;
      }
    }

    // An endpoint with unresolved direction or multiple stations is scanned at
    // runtime. The extra unit covers numerical error in the extremum search.
    const margin = Math.ceil(excursion * envelopeUnits) + 1;
    if (firstSpeed === 0 || fromSpeed === 0 || stationTimes.length > 1 || margin > 255) continue;
    envelopes[i] = margin;
    if (stationTimes.length) stations[i] = 1 + Math.round(254 * (stationTimes[0] - from) / (to - from));
  }
  const row = {
    longitudes: deltas.toString('base64'),
    stations: stations.toString('base64'),
    envelopes: envelopes.toString('base64'),
  };
  packed[body] = { ...row, hash: outerRowHash(body, row) };
}

const payload = `// Generated with node --import tsx scripts/offline-generators/generate-hd-outer-table.mjs from embeddedEphemeris.
// Each longitude series starts with a little-endian uint16, then signed second differences in 1/${units}° units.
// Station bytes are zero or a 1-based fraction of the cell (1 through 255).
// Envelope bytes are outward margins in 1/${envelopeUnits} degrees, or zero if unverified.
export { OUTER_START_MS, OUTER_END_MS, OUTER_STEP_MS, OUTER_UNITS_PER_DEGREE } from './outer-planet-format';
export const OUTER_EPHEMERIS_TABLE = ${JSON.stringify(packed, null, 2)} as const;
`;
writeFileSync(values.output ?? new URL('../../src/systems/astronomy/outer-planet-table.ts', import.meta.url), payload);
console.log(`Slow-planet index: ${count} cells/body, ${gzipSync(payload).length} bytes gzipped`);
