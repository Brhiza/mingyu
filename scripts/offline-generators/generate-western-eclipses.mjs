// node --import tsx scripts/offline-generators/generate-western-eclipses.mjs [--output <file>]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { lunarEclipses, solarEclipses } from 'caelus';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris.ts';
import { julianDayToTimestamp as toMs, timestampToJulianDay as jd } from '../../src/systems/shared/julian-day.ts';
import { fnv1a32 } from '../../src/systems/shared/hash.ts';
import { eclipseBytes, eclipseKinds, eclipseModel, stationStart, stationEnd } from '../../src/systems/astrolabe/station-format.ts';

const { values } = parseArgs({ options: { output: { type: 'string' } } });
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
assert.ok(eclipseModel.startsWith('caelus-' + pkg.dependencies.caelus + '/'), '先核对日月食模型版本');
const target = new URL('../../src/systems/astrolabe/eclipse-index-tables.json', import.meta.url);
const start = jd(stationStart), end = jd(stationEnd);
function maxima(first, limit) {
  return [
    ...solarEclipses(embeddedEphemeris, first, limit).map(e => [e.tMax, 'solar_' + e.type]),
    ...lunarEclipses(embeddedEphemeris, first, limit).map(e => [e.tMax, 'lunar_' + e.type]),
  ].sort(([a], [b]) => a - b);
}

const events = maxima(start, end);
const shifted = [];
for (let first = start; first < end; first += 367) {
  const limit = Math.min(end, first + 367);
  shifted.push(...maxima(first - 1.25, limit + 1.25).filter(([t]) => t >= first && t < limit));
}
const seconds = rows => rows.map(([t, k]) => [Math.round(toMs(t) / 1000), k]);
assert.deepEqual(seconds(shifted), seconds(events));
const bytes = Buffer.alloc(events.length * eclipseBytes);
for (const [i, [t, kind]] of events.entries()) {
  const code = eclipseKinds.indexOf(kind);
  assert.ok(code >= 0 && (!i || events[i - 1][0] < t));
  bytes.writeDoubleLE(t, i * eclipseBytes);
  bytes[i * eclipseBytes + 8] = code;
}
const data = bytes.toString('base64');
const output = JSON.stringify({ model: eclipseModel, hash: fnv1a32(data), data }, null, 2) + '\n';
console.log(events.length, 'maxima;', output.length, 'bytes');
if (values.output) writeFileSync(values.output, output);
else assert.equal(readFileSync(target, 'utf8'), output, '全球食甚历表需复核并重新生成');
