import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inputSchemas } from '../../src/schemas/index';
import { runAgentTurn } from '../../src/web/web-agent';
import { applyGlobalRulesToPayload, normalizeGlobalRules } from '../../src/web/web-settings';
import worker from '../../src/worker';

type WorkerEnv = Parameters<typeof worker.fetch>[1];
const env: WorkerEnv = { ASSETS: { fetch: async () => new Response('asset') } };
const now = '2026-06-15T12:00:00Z';
const question = '请说明重点';
const origin = 'https://worker.example';
const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 };
const range = { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:52+08:00' };

function post(path: string, body: unknown, settings = env, headers: Record<string, string> = {}) {
  return worker.fetch(new Request(origin + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json; charset=utf-8', accept: 'application/json, text/event-stream', ...headers },
  }), settings);
}

function rpc(name: string, args: object) {
  return { jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name, arguments: args } };
}

function assertSecurityHeaders(response: Response) {
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
}

test('远端七政年度周期仅使用 1900–2100 分片，范围月度扫描受限', async () => {
  let shardReads = 0;
  const settings: WorkerEnv = {
    ENABLED_METHODS: 'qizheng,qizheng-range', MINGYU_ASSET_CACHE_SCOPE: 'test-qizheng-budget',
    ASSETS: { async fetch(request) {
      shardReads++;
      assert.match(new URL(request.url).pathname, /\/shard-2075-2100\.json$/);
      const shard = await readFile(new URL('../../src/systems/qizheng/period-data/shard-2075-2100.json', import.meta.url), 'utf8');
      return new Response(shard, { headers: { 'content-type': 'application/json' } });
    } },
  };
  const input = { question, currentTime: now, birth, periodEvents: true };
  for (const [method, methodInput] of [['qizheng', input], ['qizheng-range', { ...input, range }]] as const) {
    const blocked = await post('/api/calculate', { method, input: { ...methodInput, flow: { kind: 'year', year: 2101 } } }, settings);
    assert.equal(blocked.status, 422);
    const error = await blocked.json();
    assert.equal(error.code, 'REMOTE_BUDGET_EXCEEDED');
    assert.match(error.message, /1900 至 2100 年.*关闭 periodEvents/);
  }
  const monthly = await post('/api/calculate', {
    method: 'qizheng-range',
    input: { ...input, range: { ...range, pageSize: 4 }, flow: { kind: 'month', year: 2100, month: 6 } },
  }, settings);
  assert.equal(monthly.status, 422);
  assert.match((await monthly.json()).message, /改用单日流曜/);
  assert.equal(shardReads, 0);

  const flow = { kind: 'year', year: 2100 };
  for (const [method, methodInput] of [['qizheng', input], ['qizheng-range', { ...input, range }]] as const) {
    const allowed = await post('/api/calculate', { method, input: { ...methodInput, flow } }, settings);
    const result = await allowed.json();
    assert.equal(allowed.status, 200, result.message);
    const chart = method === 'qizheng' ? result.data : result.data.branches[0].first;
    assert.equal(chart.flowing.period.mode, 'yearly');
  }
  assert.equal(shardReads, 1);
  const overPage = await post('/api/calculate', {
    method: 'qizheng-range', input: { ...input, flow, range: { ...range, pageSize: 3 } },
  }, settings);
  assert.equal(overPage.status, 422);
  const singleDay = await post('/api/calculate', {
    method: 'qizheng-range', input: { ...input, range, flow: { kind: 'day', year: 2100, month: 6, day: 15 } },
  }, settings);
  assert.equal(singleDay.status, 200);
});

test('远端 MCP 拒绝所有批次且 MCP 和 HTTP 各路径带安全响应头', async () => {
  const call = rpc('tarot', { question });
  for (const version of [undefined, '2025-03-26', '2025-11-25']) {
    const response = await post('/mcp', [call], env, version ? { 'mcp-protocol-version': version } : {});
    assert.equal(response.status, 400);
    assertSecurityHeaders(response);
    assert.deepEqual(await response.json(), {
      jsonrpc: '2.0', id: null, error: { code: -32600, message: 'JSON-RPC batches are not supported by remote MCP.' },
    });
  }
  const single = await post('/mcp', call, env, { 'mcp-protocol-version': '2025-03-26' });
  assert.equal(single.status, 200);
  assertSecurityHeaders(single);
  assert.equal((await single.json()).result.structuredContent.method, 'tarot');
  for (const path of ['/api/calculate', '/api/prompt']) {
    const rejected = await post(path, {}, env, { origin: 'https://other.example', 'content-type': 'text/plain' });
    assert.equal(rejected.status, 415);
    assertSecurityHeaders(rejected);
    const preflight = await worker.fetch(new Request(origin + path, { method: 'OPTIONS' }), env);
    assert.equal(preflight.status, 204);
    assertSecurityHeaders(preflight);
  }
});

test('CLI、HTTP 和 MCP Router 校验已禁用的随机占法并返回相同字段路径', async () => {
  const ENABLED_METHODS = 'random-divination,meihua';
  const method = 'random-divination';
  const input = { question, methods: ['tarot'] };
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'calculate', method, '--input', JSON.stringify(input)], {
    encoding: 'utf8', env: { ...process.env, ENABLED_METHODS },
  });
  assert.equal(cli.status, 1, cli.stderr);
  const cliBody = JSON.parse(cli.stderr);
  const http = await post('/api/calculate', { method, input }, { ...env, ENABLED_METHODS });
  assert.equal(http.status, 400);
  const response = await post('/mcp?mode=router', rpc('calculate', { method, input }), { ...env, ENABLED_METHODS });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.equal(result.isError, true);
  for (const body of [cliBody, await http.json(), result.structuredContent]) {
    assert.equal(body.code, 'INPUT_VALIDATION_ERROR');
    assert.equal(body.path, 'methods.0');
    assert.equal(body.issues[0].path, 'methods.0');
  }
  assert.equal(result.content[0].text, result.structuredContent.message);
  assert.match(result.content[0].text, /候选占法.*所选取值不在支持范围内/);
});

test('全局八字 earthRule 通过规则映射传递，显式载荷规则优先', () => {
  const settings = normalizeGlobalRules({ bazi: { earthRule: 'follow-water' } });
  const payload = { question };
  assert.equal(normalizeGlobalRules({ bazi: {} }).bazi.earthRule, 'follow-fire');
  assert.equal(normalizeGlobalRules({ bazi: { earthRule: 'invalid' } }).bazi.earthRule, 'follow-fire');
  assert.deepEqual(applyGlobalRulesToPayload('bazi', payload, false, settings),
    { ...payload, rules: { earthRule: 'follow-water' } });
  assert.deepEqual(applyGlobalRulesToPayload('minglu', payload, false, settings),
    { ...payload, baziRules: { earthRule: 'follow-water' } });
  const explicit = { ...payload, rules: { earthRule: 'independent' } };
  assert.deepEqual(applyGlobalRulesToPayload('bazi', explicit, false, settings), explicit);
});

test('四柱反推接受分早晚子时规则并可按保存结果追问', async () => {
  const input = {
    pillars: { year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' },
    startYear: 2024, endYear: 2024, currentTime: now,
    rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
  };
  const response = await post('/api/calculate', { method: 'bazi-reverse', input });
  const result = await response.json();
  assert.equal(response.status, 200, result.message);
  assert.deepEqual(result.data.input.rules, input.rules);
  assert.match(result.data.policy.dayChange, /分早晚子时.*当日/);
  const follow = await post('/api/prompt', { method: 'bazi-reverse', result, question });
  assert.equal(follow.status, 200);
  assert.equal(inputSchemas['bazi-reverse'].safeParse({ ...input, rules: { ...input.rules, typo: true } }).success, false);
});

test('JSON Schema 接受牌数和时区名称长度上限，拒绝超限', () => {
  const cards = Array.from({ length: 78 }, (_, i) => ({ id: i + 1, reversed: false }));
  const ids = Array.from({ length: 36 }, (_, i) => i + 1);
  for (const [schema, max, valid, invalid, path] of [
    [inputSchemas.tarot, 78, { tarot: { manualCards: cards } }, { tarot: { manualCards: [...cards, cards[0]] } }, ['tarot', 'manualCards']],
    [inputSchemas.lenormand, 36, { lenormand: { manualCardIds: ids } }, { lenormand: { manualCardIds: [...ids, ids[0]] } }, ['lenormand', 'manualCardIds']],
    [inputSchemas.astrolabe, 100, { birth: { ...birth, timeZoneId: 'x'.repeat(100) } }, { birth: { ...birth, timeZoneId: 'x'.repeat(101) } }, ['birth', 'timeZoneId']],
  ] as const) {
    assert.equal(schema.safeParse({ question, ...valid }).success, true);
    const result = schema.safeParse({ question, ...invalid });
    assert.equal(result.success, false);
    const [issue] = result.error.issues;
    assert.equal(issue.code, 'too_big');
    assert.equal(issue.maximum, max);
    assert.deepEqual(issue.path, path);
  }
});

test('网页 Agent 将工具参数中的输出语言和追问时间传入计算', async (t) => {
  const completion = (delta: object, finish_reason: string) =>
    new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\ndata: [DONE]\n\n`,
      { headers: { 'content-type': 'text/event-stream' } });
  const tool = (name: string, args: object) =>
    completion({ tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls');
  const followTime = '2026-06-16T10:00:00+08:00';
  let turn = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const request = JSON.parse(String(options.body));
    switch (++turn) {
      case 1: {
        const properties = (name: string) => request.tools.find((item: { function: { name: string } }) => item.function.name === name).function.parameters.properties;
        assert.equal(properties('calculate').outputLanguage.type, 'string');
        assert.equal(properties('reprompt').outputLanguage.type, 'string');
        assert.equal(properties('reprompt').currentTime.format, 'date-time');
        return tool('calculate', { method: 'tarot', input: { question, currentTime: now }, outputLanguage: 'vi' });
      }
      case 2: {
        const calculated = JSON.parse(request.messages.at(-1).content);
        assert.match(calculated.promptText, /tiếng Việt/);
        return tool('reprompt', { repromptToken: calculated.repromptToken, question, outputLanguage: 'en', currentTime: followTime });
      }
      default: {
        const followed = JSON.parse(request.messages.at(-1).content);
        assert.match(followed.promptText, /English/);
        assert.equal(new Date(followed.currentTime).toISOString(), new Date(followTime).toISOString());
        return completion({ content: 'Done' }, 'stop');
      }
    }
  });
  const result = await runAgentTurn({
    config: { baseUrl: 'https://model.example/v1', model: 'test' },
    userText: question, attachedCase: null, priorApiHistory: [], callbacks: { onAssistantUpdate() {} },
  });
  assert.equal(result.finalContent, 'Done');
  assert.deepEqual(result.toolTraces.map((trace) => trace.status), ['success', 'success']);
  assert.equal(turn, 3);
});
