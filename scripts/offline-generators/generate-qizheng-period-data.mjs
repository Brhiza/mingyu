import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';
import { qizhengPeriodSpecs } from '../qizheng-period-version.mjs';

register();
const { resolveFlowTime, resolveFlowWindow } = await import('../../src/systems/qizheng/flow-time.ts');
const { annualBodies, createPeriodSampleCache, prepareWindow, scanPeriodEvents, unpackPrecomputedYearlyWindow } = await import('../../src/systems/qizheng/period-events.ts');
const { sampleLongitudes } = await import('../../src/systems/qizheng/positions.ts');
const root = fileURLToPath(new URL('../..', import.meta.url));
const birth = { year: 1900, month: 1, day: 1, hour: 12, minute: 0, longitude: 116.4, latitude: 39.9, timezone: 8 };
const planetNames = annualBodies.slice(0, -1);
const node = annualBodies.at(-1);
const models = ['true', 'mean'];

function windowInput(year, nodeModel) {
  const flow = { kind: 'year', year };
  return { ...resolveFlowWindow(flow, birth, resolveFlowTime(flow, birth)), nodeModel };
}

function encodeSamples(values) {
  const mask = Buffer.alloc(Math.ceil(values.length / 8));
  const bytes = Buffer.allocUnsafe(values.length * 7);
  const exceptions = [];
  const scratch = Buffer.allocUnsafe(8);
  values.forEach((value, index) => {
    assert.ok(Number.isFinite(value));
    scratch.writeDoubleLE(value);
    scratch.copy(bytes, index * 7, 0, 7);
    if (scratch[7] !== 0x40) {
      mask[index >> 3] |= 1 << (index & 7);
      exceptions.push(scratch[7]);
    }
  });
  return Buffer.concat([mask, bytes, Buffer.from(exceptions)]).toString('base64');
}

function setSample(samples, time, value) {
  if (samples.has(time)) assert.equal(samples.get(time), value);
  else samples.set(time, value);
}

function packYear(year) {
  const { startUtcMs: start, endUtcMs: end } = windowInput(year, 'true');
  const planets = new Map(planetNames.map((name) => [name, new Map()]));
  const packed = { start, end };
  for (const nodeModel of models) {
    let coarse;
    const realtime = prepareWindow(windowInput(year, nodeModel), undefined, false, (count) => { coarse = count; });
    const { stations, segments } = realtime;
    const nodeSamples = new Map();
    const ingresses = Buffer.allocUnsafe(segments.length * 10);
    let ingressOffset = 0;
    segments.forEach(({ name, left, right, before, after, ingress }, index) => {
      const samples = name === node ? nodeSamples : planets.get(name);
      setSample(samples, left, before);
      setSample(samples, right, after);
      if (ingress) {
        ingresses.writeUInt16LE((index << 4) | ingress.sign, ingressOffset);
        ingresses.writeDoubleLE(ingress.at, ingressOffset + 2);
        ingressOffset += 10;
      }
    });
    const nodeTimes = [...nodeSamples.keys()].sort((a, b) => a - b);
    const stationBytes = Buffer.allocUnsafe(stations.length * 9);
    stations.forEach(({ name, at, direction }, index) => {
      stationBytes.writeUInt8((annualBodies.indexOf(name) << 1) | Number(direction === '逆行'), index * 9);
      stationBytes.writeDoubleLE(at, index * 9 + 1);
    });
    packed[nodeModel] = {
      coarse,
      node: encodeSamples(nodeTimes.map((time) => nodeSamples.get(time))),
      stations: stationBytes.toString('base64'),
      ingresses: ingresses.toString('base64', 0, ingressOffset),
    };
  }
  const times = [...planets.get(planetNames[0]).keys()].sort((a, b) => a - b);
  packed.planets = encodeSamples(times.flatMap((time) => planetNames.map((name) => planets.get(name).get(time))));
  return packed;
}

for (const { startYear, endYear, relativePath, fileName } of qizhengPeriodSpecs) {
  const years = {};
  for (let year = startYear; year <= endYear; year++) years[year] = packYear(year);
  const json = JSON.stringify({ years });
  writeFileSync(join(root, relativePath), json);
  console.log(`${fileName}  ${Buffer.byteLength(json).toLocaleString('en-US')} B`);
}
execFileSync(process.execPath, [join(root, 'scripts/qizheng-period-version.mjs'), '--write'], { stdio: 'inherit' });

const natalStars = [
  { name: '太阳', longitude: 54.25 }, { name: '太阴', longitude: 305.13 },
  { name: '岁星(木)', longitude: 32.7 }, { name: '镇星(土)', longitude: 290.45 },
];
const palaces = [...'戌酉申未午巳辰卯寅丑子亥'].map((signBranch, signIndex) => ({ signBranch, signIndex, palace: `宫${signIndex + 1}` }));
for (const year of [1900, 1945, 1990, 2026, 2050, 2100]) {
  const spec = qizhengPeriodSpecs.find(({ startYear, endYear }) => year >= startYear && year <= endYear);
  const shard = JSON.parse(readFileSync(join(root, spec.relativePath), 'utf8'));
  for (const nodeModel of models) {
    const window = windowInput(year, nodeModel);
    const sample = createPeriodSampleCache((time, names) => sampleLongitudes(time, names, { nodeModel }));
    const realtime = prepareWindow(window, sample);
    const restored = unpackPrecomputedYearlyWindow(shard, year, nodeModel, window.startUtcMs, window.endUtcMs);
    assert.deepEqual(restored, realtime, `${year} ${nodeModel} 采样窗口`);
    const input = { ...window, timezone: 8, natalStars, palaces };
    assert.deepEqual(scanPeriodEvents({ ...input, precomputedWindow: restored }), scanPeriodEvents({ ...input, precomputedWindow: realtime }), `${year} ${nodeModel} 周期事件`);
  }
}
console.log('六个抽样年、两种交点模型的窗口及周期事件深度一致。');
