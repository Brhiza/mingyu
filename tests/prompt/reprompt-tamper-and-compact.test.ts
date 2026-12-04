import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { calculate } from '../../src/calculate';
import { packRepromptToken, toCompactResult } from '../../src/core/compact';
import { distillPromptForUser } from '../../src/prompt/prompt-profile';
import { prepareReprompt, reprompt, repromptPrepared } from '../../src/reprompt';
import { REMOTE_COMPACT_BYTES, RemoteBudgetError } from '../../src/core/worker-budget';

const currentTime = '2026-06-15T04:00:00Z';
const otherTime = '2026-06-17T04:00:00Z';
const question = '今年工作如何？';
const followup = { question: '2030 年的事业如何？', currentTime };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data.timestamp' };
const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0 };

function tokenPayload(token: string) {
  return JSON.parse(inflateRawSync(Buffer.from(token.split(':').at(-1)!, 'base64url')).toString());
}

function encodeToken(format: 'd1' | 'd2', payload: unknown) {
  return `mingyu:v2:${format}:${deflateRawSync(JSON.stringify(payload)).toString('base64url')}`;
}

test('qimen rejects a replacement true-solar point chart and accepts its explicit original time', async () => {
  const qimen = { timeStandard: 'true-solar', longitude: 105 };
  const result = await calculate('qimen', { question, currentTime, qimen, divinationTime: otherTime });
  const replacement = await calculate('qimen', { question, currentTime, qimen });
  assert.notEqual(result.data.timestamp, Date.parse(otherTime));
  assert.match((await reprompt({ ...followup, method: 'qimen', result })).prompt.text, /2030/);
  assert.notEqual(result.data.timestamp, replacement.data.timestamp);
  await assert.rejects(reprompt({ ...followup, method: 'qimen', result: { ...result, data: replacement.data } }),
    { code: tampered.code });
});

for (const method of ['qimen', 'liuyao', 'meihua', 'liuren', 'jinkoujue', 'xiaoliuren'] as const) {
  test(`${method} requires the point time metadata in full and compact snapshots`, async () => {
    const result = await calculate(method, { question, currentTime });
    const replacement = await calculate(method, { question, currentTime: otherTime });
    const { timeBasis: _basis, pointTimeInput: _input, ...envelope } = result;
    const { pointSnapshotTime: _original, ...original } = result.data;
    const { pointSnapshotTime: _replacement, ...swapped } = replacement.data;
    const stripped = { ...envelope, data: original };
    const missingBasis = { code: tampered.code, path: 'result.data.pointSnapshotTime.version' };
    assert.match((await reprompt({ ...followup, method, result })).prompt.text, /2030/);
    await assert.rejects(reprompt({ ...followup, method, result: stripped }), missingBasis);
    await assert.rejects(reprompt({ ...followup, repromptToken: await packRepromptToken(stripped) }), missingBasis);
    await assert.rejects(reprompt({ ...followup, method, result: { ...result, data: { ...swapped, pointSnapshotTime: result.data.pointSnapshotTime } } }), tampered);
    await assert.rejects(reprompt({ ...followup, repromptToken: await packRepromptToken({ ...result, data: { ...swapped, pointSnapshotTime: result.data.pointSnapshotTime } }) }), tampered);
  });
}

test('remote d2 checks early and reuses a verified snapshot only for its prepared request', async () => {
  const method = 'bazi-ziwei';
  const result = await calculate(method, { question, currentTime, gender: 'female', prompt: { candidateIndex: 0 },
    birth: { year: birth.year, month: birth.month, day: birth.day, timezone: 8, clock: { kind: 'unknown' } } });
  const compact = await toCompactResult(result, REMOTE_COMPACT_BYTES);
  assert.match(compact.repromptToken, /^mingyu:v2:d2:/);
  const recipe = tokenPayload(compact.repromptToken);
  const remote = { remote: true };
  await assert.rejects(prepareReprompt({ ...followup, repromptToken: encodeToken('d2', {
    ...recipe, input: { ...recipe.input, extra: 'x'.repeat(REMOTE_COMPACT_BYTES) },
  }) }, undefined, remote), RemoteBudgetError);
  // An invalid source would fail differently if reconstruction ran before the method check.
  await assert.rejects(prepareReprompt({ ...followup, method: 'minglu', repromptToken: encodeToken('d2', {
    ...recipe, input: {},
  }) }, undefined, remote), { code: 'REPROMPT_METHOD_MISMATCH' });
  for (const prompt of [{}, { candidateIndex: 1, topic: 'career' }, undefined]) {
    const options = { ...followup, prompt };
    const prepared = await prepareReprompt({ ...options, repromptToken: compact.repromptToken }, [method], remote);
    assert.deepEqual(await repromptPrepared(prepared), await reprompt({ ...options, method, result }));
    prepared.result.data.alignment = { kind: 'forged' };
    await assert.rejects(repromptPrepared(prepared), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  }
});

test('Minglu d2 renders a new question and detail mode with one aggregate calculation', async () => {
  const method = 'minglu';
  const result = await calculate(method, { question, currentTime, gender: 'female', referenceTime: currentTime,
    birth: { year: birth.year, month: birth.month, day: birth.day, timezone: 8,
      clock: { kind: 'exact', hour: birth.hour, minute: birth.minute, second: birth.second } },
    location: { latitude: 31.2, longitude: 121.5 }, astroOptions: { includeAsteroids: true }, include: { all: true },
  });
  const repromptToken = await packRepromptToken(result, 4096);
  assert.match(repromptToken, /^mingyu:v2:d2:/);
  const calls: string[] = [];
  const context = {
    async asteroidData(name: 'ceres' | 'pallas' | 'juno' | 'vesta') {
      calls.push(name);
      const packs = {
        ceres: () => import('../../src/systems/astrology/data/ceres_cheb.js'),
        pallas: () => import('../../src/systems/astrology/data/pallas_cheb.js'),
        juno: () => import('../../src/systems/astrology/data/juno_cheb.js'),
        vesta: () => import('../../src/systems/astrology/data/vesta_cheb.js'),
      };
      return (await packs[name]()).default;
    },
  };
  const follow = { ...followup, prompt: { detailMode: 'full', topic: 'career' } };
  const prepared = await prepareReprompt({ ...follow, repromptToken }, [method], { remote: true, context });
  const compact = await repromptPrepared(prepared, context);
  assert.deepEqual(calls, ['ceres', 'pallas', 'juno', 'vesta']);
  assert.deepEqual(compact, await reprompt({ ...follow, method, result }, context));
});

test('d1 drops derived evidence in point and range tokens and regenerates identical prompts', async () => {
  const range = { start: currentTime, end: '2026-06-15T04:00:02Z' };
  const results = await Promise.all([
    ...(['meihua', 'liuyao', 'liuren', 'qimen', 'jinkoujue'] as const).map((method) => calculate(method, { question, currentTime })),
    calculate('taiyi', { question, currentTime, taiyi: { scope: 'hour', date: currentTime } }),
    calculate('qimen', { question, currentTime, range }),
    calculate('taiyi', { question, currentTime, range, taiyi: { scope: 'hour' } }),
  ]);
  for (const result of results) {
    const compact = await toCompactResult(result);
    assert.match(compact.repromptToken, /^mingyu:v2:d1:/);
    const payload = tokenPayload(compact.repromptToken);
    assert.doesNotMatch(JSON.stringify(payload.data), /"evidenceAnalysis":/);
    assert.match(JSON.stringify(result.data), /"evidenceAnalysis":/);
    assert.ok(compact.repromptToken.length < encodeToken('d1', { ...payload, data: result.data }).length, result.method);
    assert.deepEqual(await reprompt({ ...followup, repromptToken: compact.repromptToken }),
      await reprompt({ ...followup, method: result.method, result }));
  }
});

test('qimen-lifetime uses the original currentTime for follow-ups without a reference', async () => {
  const method = 'qimen-lifetime';
  const result = await calculate(method, { question, currentTime, birth: { ...birth, timezone: 8 }, gender: 'male' });
  const request = { method, result, question };
  const implicit = await reprompt(request);
  assert.deepEqual(implicit.prompt, (await reprompt({ ...request, currentTime })).prompt);
  assert.match(implicit.prompt.text, /提示词时间：2026-06-15T04:00:00Z/);
  assert.notDeepEqual(implicit.prompt, (await reprompt({ ...request, currentTime: '2030-07-01T04:00:00Z' })).prompt);
});

test('standard and English user prompts preserve IANA IDs and non-Beijing ranges stay in UTC', async () => {
  for (const promptProfile of ['standard', 'user'] as const) {
    const result = await calculate('bazi', { question, currentTime, outputLanguage: 'en',
      birth: { year: birth.year, month: birth.month, day: birth.day, timeZoneId: 'Asia/Shanghai',
        clock: { kind: 'exact', hour: birth.hour, minute: birth.minute, second: birth.second } } }, { promptProfile });
    assert.match(result.prompt.text, /Asia\/Shanghai/);
    assert.match(distillPromptForUser(result.prompt.text), /Asia\/Shanghai/);
  }
  const start = '2024-11-03T01:59:59-04:00';
  const end = '2024-11-03T01:00:01-05:00';
  const result = await calculate('qizheng-range', { question, currentTime,
    birth: { year: 2024, month: 11, day: 3, hour: 1, minute: 59, second: 59, latitude: 40.7, longitude: -74,
      timeZoneId: 'America/New_York', timezone: -4 }, range: { start, end } }, { promptProfile: 'user' });
  assert.ok(result.prompt.text.includes(`UTC ${new Date(start).toISOString()} 至 ${new Date(end).toISOString()}`));
  assert.doesNotMatch(result.prompt.text, /UTC\+08:00/);
});
