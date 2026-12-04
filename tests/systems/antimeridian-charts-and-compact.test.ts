import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SolarTerm } from 'tyme4ts';
import { calculate } from '../../src/calculate';
import { packRepromptToken, toCompactResult, unpackRepromptToken } from '../../src/core/compact';
import type { QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';
import { prepareReprompt, reprompt, repromptPrepared } from '../../src/reprompt';
import type { RuntimeContext } from '../../src/core/runtime-context';

import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { resolveBaziPillarClock } from '../../src/systems/bazi/pillars';
import { resolveUnknownBaziSegments } from '../../src/systems/bazi/unknown-time';
import { correctBirthClock, resolveBirthClock } from '../../src/systems/birth-time';
import { resolveBaziRules } from '../../src/systems/defaults';

import { ziweiBirthSegments } from '../../src/systems/ziwei-birth-range';
import { checkRemoteRepromptBudget, remoteCalculationContext, RemoteBudgetError } from '../../src/core/worker-budget';

const question = '核对盘面';
const currentTime = '2026-06-15T04:00:00Z';
const followup = { question: '请复核这张盘', currentTime };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data' };
const baseBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0 };
const solar = { timeStandard: 'true-solar' } as const;

async function remoteReprompt(request: unknown, context: RuntimeContext = {}) {
  const prepared = await prepareReprompt(request, undefined, { context, remote: true });
  checkRemoteRepromptBudget(prepared.method, prepared.result.data, prepared.prompt ?? prepared.result.promptOptions);
  return repromptPrepared(prepared, remoteCalculationContext(prepared.method, context));
}

test('Adak ±180° agrees in standard time and DST for exact Bazi and Bazi/Ziwei candidate boundaries', async () => {
  for (const [month, offset] of [[1, -10], [7, -9]] as const) {
    const date = { year: 2024, month, day: 15, timeZoneId: 'America/Adak' };
    const clock = { hour: 1, minute: 30, second: 0 };
    const births = [-180, 180].map((longitude) => ({ ...date, ...solar, longitude }));
    const [west, east] = await Promise.all(births.map(async (birth) => {
      const exact = { ...birth, ...clock };
      const resolved = resolveBirthClock(exact);
      assert.equal(resolved.timezone, offset);
      const corrected = await correctBirthClock(exact, resolved);
      const bazi = await resolveBaziPillarClock({ ...birth, clock: { kind: 'exact', ...clock } });
      const { states } = await resolveUnknownBaziSegments(birth, resolveBaziRules());
      const { segments } = await ziweiBirthSegments({ ...birth, clock: { kind: 'unknown' } });
      assert.equal(corrected.correction?.longitudeCorrectionMinutes, (-12 - offset) * 60);
      assert.equal(bazi.calculationClock.day, 14);
      return { timestamp: corrected.timestamp, wall: bazi.calculationClock, pillars: bazi.names, states, segments };
    }));
    assert.deepEqual(west, east);
  }
  for (const longitude of [-118, -157.8]) {
    const birth = { ...baseBirth, ...solar, timezone: 8, longitude };
    const resolved = resolveBirthClock(birth);
    const corrected = await correctBirthClock(birth, resolved);
    assert.equal(corrected.dateLineDays, 0);
    assert.equal(corrected.timestamp, trueSolarTime(new Date(resolved.utcTimestamp), longitude).effectiveTimestamp);
  }
});

test("Fiji ±180° uses the same Qimen term clock and intercalary palace layout", async () => {
  const birth = { ...solar, year: 2013, month: 6, day: 12, hour: 12, minute: 0, second: 0, timeZoneId: 'Pacific/Fiji' };
  const input = { question, currentTime, birth: { ...birth, longitude: -180 }, juMethod: 'zhirun' } as const;
  const [west, east] = await Promise.all([
    calculate('qimen-lifetime', input),
    calculate('qimen-lifetime', { ...input, birth: { ...birth, longitude: 180 } }),
  ]);
  const [a, b] = [west.data.baseChart, east.data.baseChart];
  assert.equal(a.timestamp, b.timestamp);
  assert.equal(a.termReferenceTimestamp, b.termReferenceTimestamp);
  assert.equal(a.timeInfo.solarTerm, '芒种');
  assert.equal(a.juShu, 6);
  assert.equal(a.timeInfo.isZhiRun, 'true');
  assert.deepEqual(a.timeInfo, b.timeInfo);
  assert.deepEqual(a.ganzhi, b.ganzhi);
  assert.deepEqual(a.jiuGongGe, b.jiuGongGe);
  assert.match((await remoteReprompt({ ...followup, method: west.method, result: west })).prompt.text, /复核/);
});

const wallis = { ...solar, year: 2024, month: 6, day: 15, hour: 11, minute: 15, second: 0, timeZoneId: 'Pacific/Wallis', longitude: -176.2 };

test('remote Qimen rejects bad birth anchors before term work and bounds plausible historical replays', async (t) => {
  const result = await calculate('qimen-lifetime', { question, currentTime, juMethod: 'zhirun',
    birth: { ...baseBirth, ...solar, timeZoneId: 'Asia/Shanghai', longitude: 121.5 } });
  const termSteps = t.mock.method(SolarTerm.prototype, 'next');
  const call = (saved: typeof result) => remoteReprompt({ ...followup, method: result.method, result: saved });
  const badAnchor = structuredClone(result);
  badAnchor.data.basis.birthTimestamp += 1000;
  await assert.rejects(call(badAnchor), tampered);
  assert.equal(termSteps.mock.callCount(), 0);

  await call(result);
  const onePass = termSteps.mock.callCount();
  assert(onePass > 0);
  termSteps.mock.resetCalls();
  const forged = structuredClone(result);
  forged.data.stages[0].calendarStart = '1900-01-01';
  await assert.rejects(call(forged), tampered);
  assert(termSteps.mock.callCount() <= 2 * onePass);
});

test('remote Qizheng rejects a bad endpoint before fetching the annual ephemeris', async () => {
  const shard: QizhengPeriodShard = JSON.parse(await readFile(
    new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8',
  ));
  let loads = 0;
  const context = { qizhengPeriodData: async () => { loads++; return shard; } };
  const result = await calculate('qizheng-range', { question, currentTime, birth: { ...wallis, latitude: -13.3 },
    flow: { kind: 'year', year: 2026 }, periodEvents: true,
    range: { start: '2024-06-14T23:15:00Z', end: '2024-06-14T23:15:01Z' },
  }, context);
  const call = () => remoteReprompt({ ...followup, method: result.method, result }, context);
  loads = 0;
  await call();
  assert.equal(loads, 1);
  loads = 0;
  result.data.branches[0].first.basis.utcDateTime = '2024-06-13T23:15:00.000Z';
  await assert.rejects(call(), tampered);
  assert.equal(loads, 0);
});

test("remote astrolabe checks birth anchors before loading asteroid data", async () => {
  const input = {
    question, currentTime, birth: { ...baseBirth, latitude: 31.2, longitude: 121.5, timeZoneId: 'PRC' },
    options: { houseSystem: 'whole_sign', includeAsteroids: true },
    flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['profection'],
      period: { start: '2026-06-15T00:00:00Z', end: '2026-06-16T00:00:00Z', pageDays: 1, bodies: ['moon'], kinds: ['house_ingress'] } },
  } as const;
  const result = await calculate('astrolabe', input);
  const methods = {
    ceres: () => import('../../src/systems/astrology/data/ceres_cheb.js'),
    pallas: () => import('../../src/systems/astrology/data/pallas_cheb.js'),
    juno: () => import('../../src/systems/astrology/data/juno_cheb.js'),
    vesta: () => import('../../src/systems/astrology/data/vesta_cheb.js'),
  };
  let loads = 0;
  const context: RuntimeContext = { asteroidData: async (name) => { loads++; return (await methods[name]()).default; } };
  const call = (saved: typeof result) => remoteReprompt({ ...followup, method: result.method, result: saved }, context);

  const badAnchor = structuredClone(result);
  badAnchor.data.basis.utcDateTime = '1990-05-15T00:00:00.000Z';
  await assert.rejects(call(badAnchor), tampered);
  assert.equal(loads, 0);
  const forged = structuredClone(result);
  forged.data.limitations.push('伪造');
  await assert.rejects(call(forged), tampered);
  assert.equal(loads, 4);
});

test('user prompts retain the actual UTC instant and the true-solar clock basis for three methods', async () => {
  const divinationTime = '2024-06-20T20:50:50Z';
  for (const method of ['qimen', 'liuren', 'jinkoujue'] as const) {
    const result = await calculate(method, { question, currentTime, divinationTime, [method]: { ...solar, longitude: 105 } },
      { promptProfile: 'user' });
    const text = result.prompt.text;
    assert.match(text, /实际起[局课]：2024-06-20T20:50:50\.000Z/);
    assert.match(text, /真太阳时钟表：2024-06-21 [\d:]+（[^）]*北京时间钟表口径[^）]*）/);
    assert.doesNotMatch(text, /经度修正|均时差|提示词时间/);
    assert.match(text, /节气[^。\n]*实际起[局课]/);
  }
});

test('Bazi-Ziwei returns the same candidateIndex validation on full and d2 reprompts', async () => {
  for (const clock of [{ kind: 'unknown' }, { kind: 'exact', hour: 14, minute: 30, second: 0 }]) {
    const result = await calculate('bazi-ziwei', { question, currentTime, gender: 'female',
      birth: { year: 1990, month: 5, day: 15, timezone: 8, clock } });
    const token = await packRepromptToken(result, 4096);
    assert.match(token, /^mingyu:v2:d2:/);
    const prompt = { candidateIndex: clock.kind === 'exact' ? 0 : 200 };
    const error = { code: 'INPUT_VALIDATION_ERROR', path: 'prompt.candidateIndex',
      message: clock.kind === 'exact' ? '精确出生不接受候选索引。' : '合参出生候选索引超出范围。' };
    await assert.rejects(remoteReprompt({ ...followup, prompt, method: result.method, result }), error);
    await assert.rejects(remoteReprompt({ ...followup, prompt, repromptToken: token }), error);
  }
});

test('compacting detaches prompt and summary and captures each in-flight d1 point snapshot', async () => {
  const result = await calculate('qimen', { question, currentTime, divinationTime: '2026-06-17T04:00:00Z',
    qimen: { ...solar, longitude: 105 } });
  const original = structuredClone(result);
  const compact = await toCompactResult(result);
  const compactSummary = compact.summary as typeof result.summary;
  compactSummary.lines.push('caller edit');
  compact.prompt.text = 'caller edit';
  assert.deepEqual(result.prompt, original.prompt);
  assert.deepEqual(result.summary, original.summary);

  const first = packRepromptToken(result);
  result.currentTime = '2026-06-18T04:00:00Z';
  result.data.pointSnapshotTime.timestamp += 1000;
  const second = packRepromptToken(result);
  const [firstToken, secondToken] = await Promise.all([first, second]);
  assert.match(firstToken, /^mingyu:v2:d1:/);
  const [a, b] = await Promise.all([unpackRepromptToken(firstToken), unpackRepromptToken(secondToken)]);
  assert.deepEqual(a.timeBasis, original.timeBasis);
  assert.deepEqual(a.pointTimeInput, original.pointTimeInput);
  assert.deepEqual(a.data.pointSnapshotTime, original.data.pointSnapshotTime);
  assert.deepEqual(b.data.pointSnapshotTime, result.data.pointSnapshotTime);
  assert.equal(a.currentTime, original.currentTime);
  assert.equal(b.currentTime, result.currentTime);
  assert.deepEqual(await reprompt({ ...followup, repromptToken: firstToken }),
    await reprompt({ ...followup, method: original.method, result: original }));
});

test('overlapping d2 recipes snapshot their time, envelope metadata and byte limit', async () => {
  const point = await calculate('qimen', { question, currentTime, divinationTime: '2026-06-17T04:00:00Z' });
  const natal = await calculate('bazi-ziwei', { question, currentTime, gender: 'female',
    birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'unknown' } } });
  // d2 recipes are reserved for birth methods. Test that their optional envelope metadata also survives.
  const result = { ...natal, timeBasis: structuredClone(point.timeBasis), pointTimeInput: point.pointTimeInput };
  const originalBasis = structuredClone(result.timeBasis);
  const first = packRepromptToken(result, 4096);
  result.currentTime = '2026-06-18T04:00:00Z';
  result.timeBasis.originalInput.timezoneOffsetMinutes = 0;
  const second = packRepromptToken(result, 4096);
  await assert.rejects(packRepromptToken(result, 50), RemoteBudgetError);
  const [a, b] = await Promise.all([first, second].map(async (pending) => {
    const token = await pending;
    assert.match(token, /^mingyu:v2:d2:/);
    return unpackRepromptToken(token);
  }));
  assert.equal(a.currentTime, currentTime);
  assert.equal(b.currentTime, result.currentTime);
  assert.deepEqual(a.timeBasis, originalBasis);
  assert.deepEqual(b.timeBasis, result.timeBasis);
  assert.deepEqual(a.pointTimeInput, point.pointTimeInput);
  assert.deepEqual(b.pointTimeInput, point.pointTimeInput);
});
