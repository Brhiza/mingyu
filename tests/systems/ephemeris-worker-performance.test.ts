import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/calculate';
import { packRepromptToken } from '../../src/core/compact';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { qizhengRange } from '../../src/systems/qizheng-range';
import { REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';
import {
  currentTime, unknownBirth, location, env, post, request, date,
  success, failure, loadMinifiedWorker, measureWarmCpu,
} from './ephemeris-fixtures';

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

test('explicit Minglu exclusions take precedence over include.all for unknown-time full prompts', async (t) => {
  const minified = await loadMinifiedWorker();
  const include = { all: true, ziwei: false, astrolabe: false, bazhai: false, qizheng: false,
    qimenLifetime: false, vedic: false, suyao: false, humanDesign: false, maya: false };
  const input = { question: '今年事业', currentTime, birth: unknownBirth, gender: 'male', location, include,
    prompt: { detailMode: 'full' } };
  const send = (responseMode: 'full' | 'compact') =>
    minified.fetch(post('/api/calculate', { method: 'minglu', input, responseMode }), env);
  const result = await success(await send('full'));
  assert.deepEqual(result.data.sections.map(({ id }: { id: string }) => id), ['bazi']);
  await measureWarmCpu(t, 'Minglu unknown all with explicit exclusions', () => send('compact'), 200);
  await success(await request('/api/prompt', { method: 'minglu', result, question: input.question }));
});
