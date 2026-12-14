// node --import tsx scripts/offline-generators/generate-western-stations.mjs --output <file>
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { embeddedEphemeris as engine } from '../../src/systems/astrology/ephemeris.ts';
import { planetStationRate, requiresStationRate } from '../../src/systems/astrology/planet-motion.ts';
import { absoluteNodeCuts, maxAcceleration, nodeProbe, refinePlanetStation } from '../../src/systems/astrolabe/station-search.ts';
import { angularVelocity, bracketedRoot } from '../../src/systems/astronomy/root-finder.ts';
import { signedDegreesDifference } from '../../src/systems/astronomy/circle-math.ts';
import { DAY_MS as day, timestampToJulianDay } from '../../src/systems/shared/julian-day.ts';

import { gzipSync } from 'node:zlib';
import { fnv1a32 } from '../../src/systems/shared/hash.ts';
import { pathSize, restoreStation, stationBytes, stationEnd, stationModel, stationStart, stationStep } from '../../src/systems/astrolabe/station-format.ts';

const { values } = parseArgs({ options: { output: { type: 'string' } } });
const start = stationStart, end = stationEnd, step = stationStep;
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
assert.ok(stationModel.startsWith('caelus-' + pkg.dependencies.caelus + '/'), '先核对星历及地心模型版本');
const target = new URL('../../src/systems/astrolabe/station-index-tables.json', import.meta.url);
const bodies = Object.keys(maxAcceleration).filter(k => !['sun','moon'].includes(k));
const all = {};
for (const body of bodies) {
  const roots = [];
  const at = jd => engine.longitude(body, jd);
  const sample = t => at(timestampToJulianDay(t));
  const node = body === 'true_node';
  const speed = t => {
    const jd = timestampToJulianDay(t);
    if (node) return engine.position(body, jd).speed;
    const rate = angularVelocity(at, jd);
    return requiresStationRate(body, rate) ? planetStationRate(at, jd) : rate;
  };
  const direction = t => {
    if (!node) return Math.sign(speed(t + 60_000));
    return Math.sign(signedDegreesDifference(sample(t + nodeProbe), sample(t)));
  };
  let before = speed(start), cuts;
  for (let t = start; t < end; t += step) {
    if (node && (t - start) % (day * 366) === 0) cuts = absoluteNodeCuts(sample, speed, step);
    const after = speed(t + step);
    if (node) {
      for (const root of cuts(t, t + step)) if (root >= t && root < t + step) roots.push(root);
    } else if (before * after <= 0) {
      const root = bracketedRoot(speed, t, t + step, 1, before, after);
      if (root !== null && root >= t && root < t + step && speed(root - 60_000) * speed(root + 60_000) < 0) roots.push(refinePlanetStation(root, at));
    }
    before = after;
  }
  const signed = roots.map(t => [t, direction(t)]);
  for (let i = 1; i < signed.length; i++) {
    assert.ok(signed[i][0] > signed[i - 1][0] && signed[i][1] * signed[i - 1][1] === -1,
      body + ' 非交替停驻 ' + new Date(signed[i][0]).toISOString());
  }
  console.log(body, signed.length);
  all[body] = signed;
}

function pack(body, values) {
  const bytes = Buffer.alloc(values.length * stationBytes);
  let previous = 0;
  for (const [i, [t, sign]] of values.entries()) {
    const cell = Math.floor(t / stationStep) - stationStart / stationStep;
    const path = Math.round((t - (stationStart + cell * stationStep)) * pathSize / stationStep);
    assert.equal(restoreStation(cell, path), t, body + ' ' + new Date(t).toISOString());
    assert.ok(Math.abs(sign) === 1 && cell >= previous && cell - previous < 8192);
    // 13 位格距 + 26 位二分位置 + 1 位方向，按时间排序。
    const word = ((cell - previous) * pathSize + path) * 2 + Number(sign > 0);
    bytes.writeUIntLE(word, i * stationBytes, stationBytes);
    previous = cell;
  }
  const data = bytes.toString('base64');
  return { hash: fnv1a32(data), data };
}
const index = Object.fromEntries(Object.entries(all).map(([body, values]) => [body, pack(body, values)]));
const output = JSON.stringify({ model: stationModel, index }, null, 2) + '\n';
console.log('bytes', output.length, 'gzip', gzipSync(output).length);
if (values.output) writeFileSync(values.output, output);
else assert.equal(readFileSync(target, 'utf8'), output, '索引已变，请先核对模型和全域事件后用 --output 重新生成');
