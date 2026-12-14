// node --import tsx scripts/offline-generators/generate-western-phases.mjs [--output <file>]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { signedDegreesDifference as signed } from '../../src/systems/astronomy/circle-math.ts';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris.ts';
import { timestampToJulianDay as jd } from '../../src/systems/shared/julian-day.ts';
import { fnv1a32 } from '../../src/systems/shared/hash.ts';
import { phaseModel, phaseSpacing, phaseTicks, stationStart, stationEnd } from '../../src/systems/astrolabe/station-format.ts';

const { values } = parseArgs({ options: { output: { type: 'string' } } });
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
assert.ok(phaseModel.startsWith('caelus-' + pkg.dependencies.caelus + '/'), '先核对日月黄经模型版本');
const target = new URL('../../src/systems/astrolabe/phase-index-tables.json', import.meta.url);
const difference = t => embeddedEphemeris.longitude('moon', t) - embeddedEphemeris.longitude('sun', t);
const times = [];
let first, margin = Infinity;
for (let a = jd(stationStart); a < jd(stationEnd); a++) {
  const b = a + 1, x = difference(a);
  const arc = signed(difference(b), x);
  assert.ok(arc > 9 && arc < 18, '月日黄经差非单调');
  const index = Math.floor(x / 90) + 1;
  if (x + arc < index * 90) continue;
  first ??= (index + 4) % 4;
  assert.equal((first + times.length) % 4, (index + 4) % 4);
  let lo = a, hi = b;
  const offset = index * 90;
  while ((hi - lo) * phaseTicks > 1) {
    const mid = (lo + hi) / 2;
    if (signed(difference(mid), offset) > 0) hi = mid;
    else lo = mid;
  }
  // 每一个输入秒格实际由原始角残差所在的相邻两个 JD 唯一决定。
  margin = Math.min(margin, signed(difference(hi), offset), -signed(difference(lo), offset));
  times.push(hi * phaseTicks);
}
assert.ok(margin >= 0, '存在未确认变号区间');
const deltas = times.map((value, i) => value - i * phaseSpacing);
const zero = Math.floor((Math.max(...deltas) + Math.min(...deltas)) / 2);
const bytes = Buffer.alloc(times.length * 4);
deltas.forEach((delta, i) => bytes.writeInt32LE(delta - zero, i * 4));
const data = bytes.toString('base64');
const output = JSON.stringify({ model: phaseModel, first, zero, hash: fnv1a32(data), data }, null, 2) + '\n';
console.log(times.length, 'quarters;', output.length, 'bytes; minimum residual', margin);
if (values.output) writeFileSync(values.output, output);
else assert.equal(readFileSync(target, 'utf8'), output, '朔弦望历表需复核并重新生成');

if (!values.output) {
  // 另取整秒起算的六小时段，独立重走全部二分步骤，逐项比较未舍入时刻。
  const { indexedPhaseRoot } = await import('../../src/systems/astrolabe/phase-index.ts');
  const { julianDayToTimestamp: toMs } = await import('../../src/systems/shared/julian-day.ts');
  for (const [index, tick] of times.entries()) {
    const target = [0, 90, 180, -90][(first + index) % 4];
    const start = Math.floor(toMs(tick / phaseTicks) / 1000) * 1000 - (60 + (index * 7919) % 21480) * 1000;
    const end = start + 21600000;
    const x = difference(jd(start));
    const residual = t => signed(x, target) + signed(difference(jd(t)), x);
    assert.ok(residual(start) < 0 && residual(end) > 0);
    let a = start, b = end;
    while (b - a > 10) {
      const m = a + (b - a) / 2;
      const angle = residual(m);
      if (angle === 0) { a = b = m; break; }
      if (angle < 0) a = m;
      else b = m;
    }
    assert.equal(indexedPhaseRoot([start, end], start, end, target, residual), a + (b - a) / 2, 'phase #' + index);
  }
  console.log(times.length, 'original page bisection midpoints matched');
}
