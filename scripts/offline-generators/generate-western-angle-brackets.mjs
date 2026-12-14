// node --import tsx scripts/offline-generators/generate-western-angle-brackets.mjs [--output /tmp/brackets.json]
// 此表只加快已由实际弧端确认的单根求解。漏项不影响结果；半秒阈值或数值不确定的一律不收。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { fnv1a32 } from '../../src/systems/shared/hash.ts';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris.ts';
import { signedDegreesDifference as signed } from '../../src/systems/astronomy/circle-math.ts';
import { DAY_MS as day, timestampToJulianDay as jd } from '../../src/systems/shared/julian-day.ts';
import { stationStart, stationEnd, angleModel, angleOffsets, angleSpan, angleMargin } from '../../src/systems/astrolabe/station-format.ts';

const { values } = parseArgs({ options: { output: { type: 'string' } } });
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
assert.ok(angleModel.startsWith('caelus-' + pkg.dependencies.caelus + '/'));
const target = new URL('../../src/systems/astrolabe/angle-brackets.json', import.meta.url);
const planets = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const read = (body, time) => embeddedEphemeris.longitude(body, jd(time));
const grid = planets.map(p => Float64Array.from({ length: (stationEnd - stationStart) / day + 1 }, (_, i) => read(p, stationStart + i * day)));
const index = {};
let skipped = 0, count = 0;
for (const [i, p] of planets.entries()) for (const [j, q] of planets.entries()) {
  if (p >= q) continue;
  const positions = [];
  const difference = time => read(p, time) - read(q, time);
  let previous = stationStart;
  for (let k = 1; k < grid[i].length; k++) {
    const x = grid[i][k - 1] - grid[j][k - 1];
    const arc = signed(grid[i][k] - grid[j][k], x);
    assert.ok(Math.abs(arc) < 12);
    for (const [code, angle] of angleOffsets.entries()) {
      const a = signed(x, angle);
      if ((a < 0) === (a + arc < 0)) continue;
      let lo = stationStart + (k - 1) * day, hi = lo + day;
      while (hi - lo > 10) {
        const mid = lo + (hi - lo) / 2;
        if ((signed(difference(mid), angle) < 0) === (a < 0)) lo = mid;
        else hi = mid;
      }
      const second = Math.round((lo + hi) / 2000) * 1000;
      const left = signed(difference(second - angleMargin), angle);
      const right = signed(difference(second + angleMargin), angle);
      if (left * right >= 0 || Math.min(Math.abs(left), Math.abs(right)) < 1e-10) { skipped++; continue; }
      let gap = (second - previous) / 1000;
      assert.ok(gap > 0);
      while (gap > angleSpan) { positions.push(0); gap -= angleSpan; }
      positions.push(gap * 8 + code);
      previous = second;
      count++;
    }
  }
  if (!positions.length) continue;
  const bytes = Buffer.alloc(4 * positions.length);
  positions.forEach((n, k) => bytes.writeUInt32LE(n, k * 4));
  const data = bytes.toString('base64');
  index[p + '/' + q] = { data, hash: fnv1a32(data) };
}
const output = JSON.stringify({ model: angleModel, index }, null, 2) + '\n';
console.log({ count, skipped, raw: output.length, gzip: gzipSync(output).length });
if (values.output) writeFileSync(values.output, output);
else assert.equal(readFileSync(target, 'utf8'), output, '地心角差夹根表待复核');

if (!values.output) {
  // 独立检查压缩、星体顺序反转和用户起始格变化。若弧里有第二根，运行时不会以单根调用。
  const { bracketedAngleSecond } = await import('../../src/systems/astrolabe/angle-brackets.ts');
  let verified = 0;
  for (const [key, row] of Object.entries(index)) {
    const [p, q] = key.split('/');
    const bytes = Buffer.from(row.data, 'base64');
    let timestamp = stationStart;
    for (let i = 0; i < bytes.length; i += 4) {
      const word = bytes.readUInt32LE(i);
      timestamp += (word ? Math.floor(word / 8) : angleSpan) * 1000;
      if (!word) continue;
      const angle = angleOffsets[word % 8];
      const reversed = angle === 180 ? 180 : -angle;
      const residual = time => signed(read(q, time) - read(p, time), reversed);
      const left = timestamp - 490, right = timestamp + 490;
      assert.equal(bracketedAngleSecond(p, q, angle, left, right), timestamp);
      assert.equal(bracketedAngleSecond(q, p, reversed, left, right), timestamp);
      assert.equal(bracketedAngleSecond(p, q, angle, timestamp, right), undefined);
      assert.equal(bracketedAngleSecond(p, q, angle, left, timestamp), undefined);
      assert.ok(residual(left) * residual(right) < 0);
      let a = timestamp - (60 + verified * 7919 % 21480) * 1000;
      let b = a + 21600000;
      const start = residual(a);
      if (start * residual(b) < 0) {
        while (b - a > 10) {
          const t = (a + b) / 2;
          if (start * residual(t) > 0) a = t; else b = t;
        }
        assert.equal(Math.round((a + b) / 2000) * 1000, timestamp, key + ' ' + timestamp);
      }
      verified++;
    }
  }
  assert.equal(verified, count);
  console.log(verified, 'reversed and independently bracketed angular crossings');
}
