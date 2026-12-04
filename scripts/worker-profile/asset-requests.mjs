import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { calendarExamples, methodExamples } from '../method-examples.mjs';

export async function checkAsteroidRequests(root, { request, loadFreshWorker }, { env, asteroidRequests, setMissingAsteroid }) {
  const asteroidInput = { ...methodExamples.astrolabe, currentTime: '2025-01-01T00:00:00Z', options: { includeAsteroids: true } };
  const withoutAsteroids = await request('/api/calculate', { method: 'astrolabe', input: { ...asteroidInput, options: { includeAsteroids: false } } });
  assert.equal(withoutAsteroids.status, 200);
  assert.equal(asteroidRequests.length, 0, '普通本命盘不应加载小行星星历');
  setMissingAsteroid(true);
  const unavailable = await request('/api/calculate', { method: 'astrolabe', input: asteroidInput });
  assert.equal(unavailable.status, 503); assert.match(unavailable.json.error, /星历资源缺失/);
  setMissingAsteroid(false);
  asteroidRequests.length = 0;
  const asteroidResult = await request('/api/calculate', { method: 'astrolabe', input: asteroidInput });
  assert.equal(asteroidResult.status, 200, JSON.stringify(asteroidResult.json));
  assert.equal(asteroidResult.json.data.points.length, 17);
  assert.equal(asteroidRequests.length, 4);
  const localResult = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `import {calculate} from './src/core.ts'; console.log(JSON.stringify(await calculate('astrolabe', ${JSON.stringify(asteroidInput)})));`], { cwd: root, encoding: 'utf8' }));
  assert.deepEqual(asteroidResult.json, localResult, 'Worker 小行星盘与本地实现不一致');
  assert.equal((await request('/api/prompt', { method: 'astrolabe', result: asteroidResult.json, question: '继续追问' })).status, 200);
  assert.equal(asteroidRequests.length, 4, '同一 Worker 实例的后续追问应复用已加载星历');
  for (const method of ['astrolabe-synastry', 'astrolabe-range']) {
    const fresh = await loadFreshWorker(method);
    const input = { ...methodExamples[method], currentTime: '2025-01-01T00:00:00Z', ...(method === 'astrolabe-range' ? { options: { includeAsteroids: true } } : {}) };
    setMissingAsteroid(true);
    const missing = await request('/api/calculate', { method, input }, env, fresh);
    assert.equal(missing.status, 503, method); assert.match(missing.json.error, /星历资源缺失/, method);
    setMissingAsteroid(false);
    asteroidRequests.length = 0;
    const computed = await request('/api/calculate', { method, input }, env, fresh);
    assert.equal(computed.status, 200, JSON.stringify(computed.json));
    assert.equal(asteroidRequests.length, 4, method);
    const local = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      `import {calculate} from './src/core.ts'; console.log(JSON.stringify(await calculate(${JSON.stringify(method)}, ${JSON.stringify(input)})));`], { cwd: root, encoding: 'utf8' }));
    assert.deepEqual(computed.json, local, `Worker ${method} 与本地实现不一致`);
    assert.equal((await request('/api/prompt', { method, result: computed.json, question: '继续追问' }, env, fresh)).status, 200, method);
  }
  const mcpFresh = await loadFreshWorker('mcp-asteroids');
  asteroidRequests.length = 0;
  const mcpAsteroid = await request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe', arguments: asteroidInput } }, env, mcpFresh);
  assert.equal(mcpAsteroid.status, 200);
  assert.deepEqual(mcpAsteroid.json.result.structuredContent, localResult);
  assert.equal(asteroidRequests.length, 4, '远程 MCP 首次调用应按需加载小行星星历');
  const mcpFollow = await request('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'reprompt', arguments: { method: 'astrolabe', result: mcpAsteroid.json.result.structuredContent, question: '继续追问' } } }, env, mcpFresh);
  assert.equal(mcpFollow.status, 200); assert.match(mcpFollow.json.result.structuredContent.prompt.text, /继续追问/);
  assert.equal(asteroidRequests.length, 4);
}

export async function checkCalendarAndClassics(request) {
  for (const [method, input] of [
    ['almanac', { question: '问题', topic: 'travel', startDate: '2057-09-28', endDate: '2057-09-28' }],
    ['qimen', { question: '问题', range: { start: '2057-09-27T15:30:00Z', end: '2057-09-27T16:30:00Z' }, qimen: { scope: 'month' } }],
  ]) {
    const result = await request('/api/calculate', { method, input });
    assert.equal(result.status, 200, method); assert.match(result.json.prompt.text, /香港天文台预测中相差一天/);
    const follow = await request('/api/prompt', { method, result: result.json, question: '继续问' });
    assert.equal(follow.status, 200, method); assert.match(follow.json.prompt.text, /香港天文台预测中相差一天/);
  }
  for (const calendar of calendarExamples) {
    const input = { question: '问题', calendar };
    const result = await request('/api/calculate', { method: 'calendar', input });
    assert.equal(result.status, 200, `${calendar.kind} 计算失败`);
    assert.equal(result.json.data.result.kind, calendar.kind);
    assert.equal((await request('/api/prompt', { method: 'calendar', result: result.json, question: '继续问' })).status, 200);
    const mcp = await request('/mcp', { jsonrpc: '2.0', id: 51, method: 'tools/call', params: { name: 'calendar', arguments: input } });
    assert.equal(mcp.json.result.structuredContent.data.result.kind, calendar.kind);
  }
  const zhouyiSearch = await request('/api/calculate', { method: 'zhouyi', input: { query: { kind: 'search', text: '天行健' }, question: '问题' } });
  assert.equal(zhouyiSearch.status, 200);
  assert.ok(zhouyiSearch.json.data.result.items.some((item) => item.id === 1));
  for (const method of ['liuyao', 'meihua']) {
    const result = await request('/api/calculate', { method, input: { ...methodExamples[method], prompt: { includeClassics: true } } });
    assert.equal(result.status, 200); assert.match(result.json.prompt.text, /经文来源.*CC BY-SA 4\.0/);
    const follow = await request('/api/prompt', { method, result: result.json, question: '继续问', prompt: { includeClassics: true } });
    assert.equal(follow.status, 200); assert.match(follow.json.prompt.text, /经文来源/);
  }
}

export async function checkDictionaryAndNaming({ request, loadFreshWorker }, env) {
  const missingStaticWorker = await loadFreshWorker('missing-static');
  const missingStaticRes = await request('/api/calculate', { method: 'zhuge', input: methodExamples.zhuge }, { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } }, missingStaticWorker);
  assert.equal(missingStaticRes.status, 503);
  assert.match(missingStaticRes.json.error, /静态典籍资源缺失或无效/);
  const missingDictionary = await request('/api/calculate', { method: 'character-query', input: methodExamples['character-query'] }, { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } });
  assert.equal(missingDictionary.status, 503);
  assert.match(missingDictionary.json.error, /字库资源缺失或无效/);
  const characterSearch = await request('/api/calculate', { method: 'character-query', input: { question: '问题', query: { kind: 'search', wuxing: '木', limit: 20 } } });
  assert.equal(characterSearch.status, 200);
  assert.equal(characterSearch.json.data.result.items.length, 20);
  assert.ok(characterSearch.json.data.result.items.every((item) => item.wuxing === '木' && item.definition));
  let dictionaryReads = 0;
  const measuredEnv = { ASSETS: { fetch: async (request) => { dictionaryReads++; return env.ASSETS.fetch(request); } } };
  const manyNames = await request('/api/calculate', { method: 'chinese-naming', input: { surname: '张', limit: 50, question: '问题' } }, measuredEnv);
  assert.equal(manyNames.status, 200); assert.equal(manyNames.json.data.candidates.length, 50);
  assert.ok(dictionaryReads <= 34, `姓名候选应批量读取字库（含 2 个索引文件与最多 32 个分片），实际读取 ${dictionaryReads} 次`);
  const namingBirth = { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timeZoneId: 'America/New_York', timeStandard: 'true-solar', longitude: -74 };
  const namingRange = await request('/api/calculate', { method: 'chinese-name', input: { fullName: '张知远', birth: namingBirth, question: '问题' } });
  assert.equal(namingRange.status, 200); assert.ok(namingRange.json.data.birthContext.segments.length > 1);
  assert.match(namingRange.json.prompt.text, /真太阳时/);
  assert.equal((await request('/api/prompt', { method: 'chinese-name', result: namingRange.json, question: '继续追问' })).status, 200);
  const namingWindow = { start: '2024-02-04T16:20:00+08:00', end: '2024-02-04T16:35:00+08:00' };
  const namingWindowResult = await request('/api/calculate', { method: 'chinese-name', input: { fullName: '张知远', birthRange: namingWindow, question: '问题' } });
  assert.equal(namingWindowResult.status, 200); assert.equal(namingWindowResult.json.data.birthContext.segments.length, 2);
  assert.equal((await request('/api/prompt', { method: 'chinese-name', result: namingWindowResult.json, question: '继续追问' })).status, 200);
  const namingWindowMcp = await request('/mcp', { jsonrpc: '2.0', id: 49, method: 'tools/call', params: { name: 'chinese-name', arguments: { fullName: '张知远', birthRange: namingWindow, question: '问题' } } });
  assert.equal(namingWindowMcp.status, 200); assert.deepEqual(namingWindowMcp.json.result.structuredContent.data.birthContext, namingWindowResult.json.data.birthContext);
  const reversed = await request('/api/calculate', { method: 'bazi-reverse', input: { ...methodExamples['bazi-reverse'], startYear: 1900, endYear: 2100 } });
  assert.equal(reversed.status, 200); assert.equal(reversed.json.data.candidateCount, 3);
  const baziRangeInput = { question: '问题', birthRange: reversed.json.data.candidates[2].birthRange, gender: 'female' };
  const baziRange = await request('/api/calculate', { method: 'bazi', input: baziRangeInput });
  assert.equal(baziRange.status, 200); assert.equal(baziRange.json.data.chart, null);
  assert.ok(baziRange.json.data.unknown.segments.every((segment) => segment.shensha.included.length === 71));
  const baziRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 491, method: 'tools/call', params: { name: 'bazi', arguments: baziRangeInput } });
  assert.deepEqual(baziRangeMcp.json.result.structuredContent.data, baziRange.json.data);
  assert.equal((await request('/api/prompt', { method: 'bazi', result: baziRange.json, question: '继续追问' })).status, 200);
  const namingFromReverse = await request('/api/calculate', { method: 'chinese-naming', input: { surname: '张', limit: 3, question: '问题', birthRange: reversed.json.data.candidates[2].birthRange } });
  assert.equal(namingFromReverse.status, 200); assert.ok(namingFromReverse.json.data.birthContext.segments.every((item) => item.pillars.join(' ') === '甲辰 丙寅 戊戌 庚申'));
}
