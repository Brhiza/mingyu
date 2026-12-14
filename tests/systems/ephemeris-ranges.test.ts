import assert from 'node:assert/strict';
import test from 'node:test';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { calculate } from '../../src/calculate';
import { packRepromptToken } from '../../src/core/compact';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { calculateAstrolabeRangeData } from '../../src/systems/astrolabe-range';
import { qizhengRange } from '../../src/systems/qizheng-range';
import {
  currentTime, location, request, date,
  shanghaiSkyBirth, shanghaiRangeStart, repeatedBirth, success, failure,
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
