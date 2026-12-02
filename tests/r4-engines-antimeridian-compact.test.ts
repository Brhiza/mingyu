import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SolarTerm } from 'tyme4ts';
import { calculate } from '../src/calculate';
import { packRepromptToken, toCompactResult, unpackRepromptToken } from '../src/compact';
import type { QizhengPeriodShard } from '../src/qizheng-period-data';
import { prepareReprompt, reprompt, repromptPrepared } from '../src/reprompt';
import type { RuntimeContext } from '../src/runtime-context';
import { calculateStandaloneNatal } from '../src/systems/astrolabe';
import { calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';
import { trueSolarTime } from '../src/systems/astronomy/true-solar';
import { resolveBaziPillarClock } from '../src/systems/bazi/pillars';
import { resolveUnknownBaziSegments } from '../src/systems/bazi/unknown-time';
import { correctBirthClock, resolveBirthClock } from '../src/systems/birth-time';
import { resolveBaziRules } from '../src/systems/defaults';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { localStaticDataset } from '../src/systems/static-data-local';
import { ziweiBirthSegments } from '../src/systems/ziwei-birth-range';
import { checkRemoteRepromptBudget, remoteCalculationContext, RemoteBudgetError } from '../src/worker-budget';

const question = '核对盘面';
const currentTime = '2026-06-15T04:00:00Z';
const followup = { question: '请复核这张盘', currentTime };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data' };
const baseBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0 };
const solar = { timeStandard: 'true-solar' } as const;
const hourMs = 3_600_000;
const dayMs = 24 * hourMs;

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

test('Fiji ±180° uses the same Qimen term clock and intercalary palace layout', async () => {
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

  // The chart written just before the term-clock fix kept the wrapped birth clock.
  const archived = await calculateLifetime(west.data.input, { legacyTermClock: 'unwrapped' });
  assert.notEqual(archived.baseChart.juShu, a.juShu);
  assert.match((await remoteReprompt({ ...followup, method: west.method, result: { ...west, data: archived } })).prompt.text, /复核/);
});

const wallis = { ...solar, year: 2024, month: 6, day: 15, hour: 11, minute: 15, second: 0, timeZoneId: 'Pacific/Wallis', longitude: -176.2 };

test('an archived Wallis Qimen chart with an unwrapped day and stage date still verifies', async () => {
  const result = await calculate('qimen-lifetime', { question, currentTime, birth: wallis, juMethod: 'zhirun',
    periodRange: { startDate: '2025-06-01', endDate: '2025-06-03' },
  });
  const data = await calculateLifetime(result.data.input, { legacyUnwrappedClock: true, legacySolarStageDate: true });
  const raw = trueSolarTime(new Date(data.basis.birthTimestamp), wallis.longitude);
  assert.equal(data.baseChart.timestamp, raw.effectiveTimestamp - 4 * hourMs);
  assert.equal(result.data.baseChart.timestamp - data.baseChart.timestamp, dayMs);
  assert.equal(data.baseChart.termReferenceTimestamp, result.data.baseChart.termReferenceTimestamp);
  assert.notEqual(data.stages[0].calendarStart, result.data.stages[0].calendarStart);
  const saved = { ...result, data };
  const request = { ...followup, method: result.method, result: saved };
  const verified = await remoteReprompt(request);
  assert.match(verified.prompt.text, /复核/);
  assert.deepEqual(await remoteReprompt({ ...followup, repromptToken: await packRepromptToken(saved) }), verified);

  for (const alter of [
    (copy: typeof saved) => { copy.data.baseChart.termReferenceTimestamp! += 1000; },
    (copy: typeof saved) => { copy.data.baseChart.timestamp += 1000; },
    (copy: typeof saved) => { copy.data.baseChart.jiuGongGe[0].tianPan.stem = '甲'; },
  ]) {
    const copy = structuredClone(saved);
    alter(copy);
    await assert.rejects(remoteReprompt({ ...request, result: copy }), tampered);
  }
});

test('Wallis Qizheng range verifies the old wall date at the same UTC instant throughout a page', async () => {
  const result = await calculate('qizheng-range', { question, currentTime, birth: { ...wallis, latitude: -13.3 },
    range: { start: '2024-06-14T23:15:00Z', end: '2024-06-14T23:15:03Z' } });
  const saved = structuredClone(result);
  for (const { first, last } of saved.data.branches) {
    for (const { basis } of new Set([first, last])) {
      assert.equal(basis.palaceClock.day, 15);
      basis.palaceClock.day--;
      const correction = basis.trueSolarCorrection!;
      correction.longitudeCorrectionMinutes -= 1440;
      correction.totalCorrectionMinutes = correction.longitudeCorrectionMinutes + correction.equationOfTimeMinutes;
    }
  }
  const request = { ...followup, method: result.method };
  const verified = await remoteReprompt({ ...request, result: saved });
  assert.deepEqual(verified, await remoteReprompt({ ...request, result }));
  assert.deepEqual(verified, await remoteReprompt({ ...followup, repromptToken: await packRepromptToken(saved) }));

  for (const alter of [
    (copy: typeof saved) => { copy.data.branches[0].first.basis.utcTimestamp -= dayMs; },
    (copy: typeof saved) => { copy.data.branches[0].first.basis.palaceClock.minute++; },
    (copy: typeof saved) => { copy.data.branches[0].last.stars[0].longitude += 0.1; },
  ]) {
    const copy = structuredClone(saved);
    alter(copy);
    await assert.rejects(remoteReprompt({ ...request, result: copy }), tampered);
  }
});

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
    new URL('../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8',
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

test('remote astrolabe checks birth anchors before asteroid loads and selects a single historical timing replay', async () => {
  const input = {
    question, currentTime, birth: { ...baseBirth, latitude: 31.2, longitude: 121.5, timeZoneId: 'PRC' },
    options: { houseSystem: 'whole_sign', includeAsteroids: true },
    flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['profection'],
      period: { start: '2026-06-15T00:00:00Z', end: '2026-06-16T00:00:00Z', pageDays: 1, bodies: ['moon'], kinds: ['house_ingress'] } },
  } as const;
  const result = await calculate('astrolabe', input);
  const methods = {
    ceres: () => import('../src/systems/astrology/data/ceres_cheb.js'),
    pallas: () => import('../src/systems/astrology/data/pallas_cheb.js'),
    juno: () => import('../src/systems/astrology/data/juno_cheb.js'),
    vesta: () => import('../src/systems/astrology/data/vesta_cheb.js'),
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

  const legacy = await calculateStandaloneNatal(result.data.input, undefined, { legacyTiming: true, legacyAsiaShanghaiDst: true });
  assert.equal(legacy.basis.timezone, 9);
  loads = 0;
  assert.match((await call({ ...result, data: legacy })).prompt.text, /复核/);
  assert.equal(loads, 8);

  const rangeInput = { ...input, range: { start: '1990-05-15T05:30:00Z', end: '1990-05-15T05:30:01Z' } };
  const range = await calculate('astrolabe-range', rangeInput);
  const oldRange = await calculateAstrolabeRangeData(rangeInput, undefined,
    { legacyFlow: true, legacyTiming: true, legacyAsiaShanghaiDst: true });
  loads = 0;
  const archived = { ...range, data: oldRange };
  const checkRange = () => remoteReprompt({ ...followup, method: range.method, result: archived }, context);
  assert.match((await checkRange()).prompt.text, /复核/);
  assert.equal(loads, 8);
  loads = 0;
  archived.data.branches[0].last.basis.utcDateTime = '1990-05-15T05:30:01.000Z';
  await assert.rejects(checkRange(), tampered);
  assert.equal(loads, 4);
});

test('remote almanac projects old strict screening with a single participant calculation', async () => {
  const input = {
    question, currentTime, topic: 'travel', startDate: '2024-05-18', endDate: '2024-05-18',
    includeBaziMatch: true,
    participants: [{ name: '甲', birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } }],
  };
  const [result, oldHours] = await Promise.all([
    calculate('almanac', { ...input, screeningMode: 'strict' }),
    calculate('almanac', input),
  ]);
  const saved = structuredClone(result);
  saved.data.days[0].hours = oldHours.data.days[0].hours;
  saved.data.recommendations = oldHours.data.recommendations;
  saved.data.days[0].screening = { ...oldHours.data.days[0].screening, limitation: saved.data.days[0].screening.limitation };
  let loads = 0;
  const call = () => remoteReprompt({ ...followup, method: result.method, result: saved }, {
    staticDataset: async (name) => { loads++; return localStaticDataset(name); },
  });
  assert.match((await call()).prompt.text, /复核/);
  assert.equal(loads, 1);
  loads = 0;
  saved.data.days[0].ganzhi.day = '伪造';
  await assert.rejects(call(), tampered);
  assert.equal(loads, 1);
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
