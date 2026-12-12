import assert from 'node:assert/strict';
import test from 'node:test';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { calculate } from '../../src/calculate';
import { packRepromptToken } from '../../src/core/compact';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { qizhengRange } from '../../src/systems/qizheng-range';
import { REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';
import {
  currentTime, birth, unknownBirth, location, env, post, request, date,
  shanghaiSkyBirth, shanghaiRangeStart, repeatedBirth, success, failure, loadMinifiedWorker, measureWarmCpu,
} from './ephemeris-fixtures';

test('repeated 47-hour civil day stays available locally and fails the Worker budget before issuing a snapshot', async () => {
  const method = 'bazi-ziwei';
  const input = { birth: repeatedBirth, question: '今年事业如何', currentTime, gender: 'female' };
  const local = await calculate(method, input);
  assert.ok(Buffer.byteLength(JSON.stringify(local)) > 1024 * 1024);
  for (const responseMode of ['full', 'compact']) {
    await failure(await request('/api/calculate', { method, input, responseMode }), 422, 'REMOTE_BUDGET_EXCEEDED', /回拨.*全天候选/u);
  }
  const token = await packRepromptToken(local, 4096);
  await failure(await request('/api/prompt', { repromptToken: token, question: '继续' }), 422, 'REMOTE_BUDGET_EXCEEDED', /回拨/u);
});

test('a two-second return and releasing page with over 512 metrics round-trips through full JSON and d1', async () => {
  const method = 'astrolabe-range';
  const input = { birth: shanghaiSkyBirth, currentTime, question: '运势',
    range: { start: shanghaiRangeStart, end: '1990-05-15T05:30:02Z', pageSize: 2 },
    flow: { reference: { kind: 'year', year: 2025 }, techniques: ['solar-return', 'zodiacal-releasing'] } };
  const result = await success(await request('/api/calculate', { method, input }));
  const metrics = result.data.branches[0].metrics;
  const metricCount = Object.keys(metrics).length;
  assert.ok(metricCount > 512 && metricCount <= 1024);
  assert.equal(result.data.range.endIndex, 2);
  const { repromptToken } = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
  assert.match(repromptToken, /^mingyu:v2:d1:/u);
  const followup = { method, question: '继续', currentTime };
  const full = await success(await request('/api/prompt', { ...followup, result }));
  assert.deepEqual(await success(await request('/api/prompt', { ...followup, repromptToken })), full);

  const firstKey = Object.keys(metrics)[0]!;
  const invalidMaps = [
    { ...metrics, [firstKey]: { first: { value: 1 }, last: 1, min: 1, max: 1 } },
    Object.fromEntries(Array.from({ length: 1025 }, (_, index) => [`metric.${index}`, metrics[firstKey]])),
  ];
  for (const invalid of invalidMaps) {
    result.data.branches[0].metrics = invalid;
    await failure(await request('/api/prompt', { ...followup, result }), 400, 'INPUT_VALIDATION_ERROR', /超过远端校验限制/u);
    await failure(await request('/api/prompt', { ...followup, repromptToken: await packRepromptToken(result) }), 400,
      'INPUT_VALIDATION_ERROR', /超过远端校验限制/u);
  }
});

test('remote true-solar all-day candidates are guarded while a selected shichen can run', async (t) => {
  const minified = await loadMinifiedWorker();
  for (const method of ['bazi', 'ziwei', 'bazi-ziwei'] as const) {
    const input = { question: '今年事业', currentTime, gender: 'male',
      birth: { ...unknownBirth, timeStandard: 'true-solar', longitude: location.longitude } };
    const send = (responseMode: 'full' | 'compact', source: unknown = input) =>
      minified.fetch(post('/api/calculate', { method, input: source, responseMode }), env);
    for (const mode of ['full', 'compact'] as const) {
      await failure(await send(mode), 422, 'REMOTE_BUDGET_EXCEEDED', /真太阳时.*全天候选/u);
    }
    await measureWarmCpu(t, `${method} fixed-offset true-solar unknown rejection`, () => send('compact'), 422);
    await success(await send('compact', { ...input, birth: { ...input.birth, clock: { kind: 'shichen', index: 7 } } }));
    const result = await calculate(method, input);
    await failure(await request('/api/prompt', { method, result, question: input.question }),
      422, 'REMOTE_BUDGET_EXCEEDED', /真太阳时.*全天候选/u);
  }
});

test('remote merged range reprompts apply the calculation caps to total coverage', async () => {
  const question = '比较出生范围';
  const skyBirth = { ...date, ...location, timezone: 8, hour: 14, minute: 30, second: 0 };
  const range = { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:04Z', pageSize: 2 };
  const astro = { question, currentTime, birth: skyBirth, range, options: { includeAsteroids: true },
    flow: { reference: { kind: 'year', year: 2026 },
      techniques: ['transit', 'solar-return', 'secondary', 'solar-arc', 'profection', 'zodiacal-releasing', 'astrocartography', 'firdaria'] } };
  const seven = { question, currentTime, birth: skyBirth, range, flow: { kind: 'year', year: 2026 }, periodEvents: true };
  const western = await collectAstrolabeRange(astro, (input) => calculateAstrolabeRangeData(input));
  const qizheng = await collectQizhengRange(seven, async (input) => (await qizhengRange(input)).data);
  for (const result of [western, qizheng]) {
    assert.equal(result.data.range.merged, true);
    assert.equal(result.data.range.endIndex, 4);
    await failure(await request('/api/prompt', { method: result.method, result, question }), 422, 'REMOTE_BUDGET_EXCEEDED', /合并/u);
    const repromptToken = await packRepromptToken(result);
    await failure(await request('/api/prompt', { repromptToken, question }), 422, 'REMOTE_BUDGET_EXCEEDED', /合并/u);
  }
  const short = await collectQizhengRange({ ...seven, range: { ...range, pageSize: 1, end: '1990-05-15T06:30:02Z' } },
    async (input) => (await qizhengRange(input)).data);
  await success(await request('/api/prompt', { method: short.method, result: short, question }));
});

test('daily Qizheng period calculation caps Los Angeles true-solar pages at one second', async (t) => {
  const method = 'qizheng-range';
  const minified = await loadMinifiedWorker();
  const range = { start: '1990-05-15T21:30:00Z', end: '1990-05-15T21:30:06Z' };
  const input = { question: '比较出生范围', currentTime, gender: 'male',
    birth: { ...date, hour: 14, minute: 30, second: 0, latitude: 34.05, longitude: -118.25,
      timeZoneId: 'America/Los_Angeles', timeStandard: 'true-solar' },
    flow: { kind: 'day', year: 2026, month: 6, day: 15 }, periodEvents: true };
  for (const responseMode of ['full', 'compact'] as const) {
    const send = (pageSize: number) => minified.fetch(post('/api/calculate', {
      method, input: { ...input, range: { ...range, pageSize } }, responseMode,
    }), env);
    await failure(await send(4), 422, 'REMOTE_BUDGET_EXCEEDED', /每页最多 1 秒/u);
    await measureWarmCpu(t, `Qizheng daily LA true-solar four-second ${responseMode}`, () => send(4), 422, 5, process.env.CI ? 3 : 1);
    const result = await success(await send(1));
    const page = responseMode === 'full' ? result.data.range : result.pagination.range;
    assert.equal(page.nextCursor, 1);
    assert.match(result.prompt.text, /周期事件出生范围/u);
    await measureWarmCpu(t, `Qizheng daily LA true-solar one-second ${responseMode}`, () => send(1), 200);
  }
});

test('merged daily Qizheng period replay rejects four seconds while a one-second page still works', async (t) => {
  const method = 'qizheng-range';
  const minified = await loadMinifiedWorker();
  const question = '比较出生范围';
  const input = { question, currentTime, gender: 'male' as const,
    birth: { ...date, ...location, timezone: 8, hour: 14, minute: 30, second: 0 },
    range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:04Z', pageSize: 1 },
    flow: { kind: 'day' as const, year: 2026, month: 6, day: 15 }, periodEvents: true };
  const merged = await collectQizhengRange(input, async (page) => (await qizhengRange(page)).data);
  assert.equal(merged.data.range.endIndex, 4);
  const token = await packRepromptToken(merged, REMOTE_COMPACT_BYTES);
  assert.match(token, /^mingyu:v2:d1:/u);
  const send = (payload: unknown) => minified.fetch(post('/api/prompt', payload), env);
  const replay = () => send({ repromptToken: token, question, currentTime });
  await failure(await replay(), 422, 'REMOTE_BUDGET_EXCEEDED', /合并总长最多 1 秒/u);
  await failure(await send({ method, result: merged, question, currentTime }), 422, 'REMOTE_BUDGET_EXCEEDED', /合并总长最多 1 秒/u);
  await measureWarmCpu(t, 'Qizheng daily merged four-second d1 replay', replay, 422, 8, process.env.CI ? 10 : 3);
  const page = await calculate(method, input);
  assert.equal(page.data.range.endIndex, 1);
  const repromptToken = await packRepromptToken(page, REMOTE_COMPACT_BYTES);
  const single = () => send({ repromptToken, question, currentTime });
  assert.equal((await success(await single())).prompt.text, page.prompt.text);
  await measureWarmCpu(t, 'Qizheng daily single-second d1 replay', single, 200);
});
