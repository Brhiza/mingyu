import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { BUILTIN_CHAT_REQUEST_BYTES, listModels, streamChat, type AgentApiMessage } from '../../src/ai';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { AGENT_CONTEXT_MAX_BYTES, runAgentTurn } from '../../src/web/web-agent';
import { clearWebAiConfig, fetchBuiltinAiStatus, readBuiltinAiToken, readWebAiConfig, setBuiltinAiToken, setWebAiMode, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import { buildLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import worker from '../../src/worker';

type Env = Parameters<typeof worker.fetch>[1];
const site = 'https://mingyu.example';
const other = 'https://other.example';
const currentTime = '2026-06-15T04:00:00.000Z';
const env: Env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const aiEnv: Env = { ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'provider-key', AI_TRUSTED_ORIGINS: site };
const chatMessages = [{ role: 'user', content: '测试' }] as const;
const chatBody = JSON.stringify({ messages: chatMessages });
const provider = { baseUrl: 'https://provider.example/v1', model: 'example' };

function post(path: string, value: unknown, deployment = env) {
  return worker.fetch(new Request(site + path, {
    method: 'POST',
    body: JSON.stringify(value),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  }), deployment);
}

async function mcpTool(name: string, args: unknown, mode = 'full', deployment = env) {
  const response = await post('/mcp?mode=' + mode, {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  }, deployment);
  assert.equal(response.status, 200);
  return (await response.json()).result;
}

function installWindow(t: TestContext) {
  const entries = new Map<string, string>();
  const localStorage: Storage = {
    get length() { return entries.size; },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => { entries.delete(key); },
    setItem: (key, value) => { entries.set(key, value); },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage }) });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  return localStorage;
}

test('站点令牌可用于状态检查与内置对话，且只保存在站点本地', async (t) => {
  const storage = installWindow(t);
  const upstream = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/v1/chat/completions');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('authorization'), 'Bearer provider-key');
    assert.equal(headers.get('x-mingyu-ai-token'), null);
    return new Response('data: {"choices":[{"delta":{"content":"收到"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  for (const credential of ['AI_ACCESS_TOKEN', 'ACCESS_TOKEN'] as const) {
    const deployment = { ...aiEnv, AI_REQUIRE_TOKEN: 'true', [credential]: 'site-test-token' };
    const browser: typeof fetch = async (path, init) => {
      const headers = new Headers(init?.headers);
      headers.set('origin', site);
      return worker.fetch(new Request(site + path, { ...init, headers }), deployment);
    };
    assert.equal(setBuiltinAiToken(''), true);
    assert.deepEqual(await fetchBuiltinAiStatus(browser), { builtinEnabled: false, tokenRequired: true });
    const refused = await browser('/api/ai/chat', { method: 'POST', body: chatBody, headers: { 'content-type': 'application/json' } });
    assert.equal(refused.status, 401);
    assert.equal(setBuiltinAiToken(' site-test-token '), true);
    assert.equal(setWebAiMode('builtin', true), true);
    assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.builtinToken), 'site-test-token');
    assert.equal((await fetchBuiltinAiStatus(browser)).builtinEnabled, true);
    assert.equal((await streamChat(readWebAiConfig(), chatMessages, () => {}, undefined, browser)).content, '收到');
  }
  assert.equal(upstream.mock.callCount(), 2);
  assert.ok(!JSON.stringify(await buildLocalDataBackupAsync(storage)).includes('site-test-token'));
  assert.equal(setWebAiMode('custom'), true);
  assert.equal(readWebAiConfig().builtinToken, undefined);
  assert.equal(clearWebAiConfig(), true);
  assert.equal(readBuiltinAiToken(), '');
});

test('AI_REQUIRE_TOKEN 缺少凭证时拒绝，HTTP 上游须为环回地址或显式允许', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () =>
    new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }));
  const request = (deployment: Env, path = 'chat') => worker.fetch(new Request(site + '/api/ai/' + path, {
    ...(path === 'chat' ? { method: 'POST', body: chatBody } : {}),
    headers: { origin: site, 'content-type': 'application/json' },
  }), deployment);
  for (const path of ['status', 'chat']) {
    const denied = await request({ ...aiEnv, AI_REQUIRE_TOKEN: 'true' }, path);
    assert.equal(denied.status, 500);
    assert.match((await denied.json()).message, /AI_ACCESS_TOKEN 或 ACCESS_TOKEN/);
  }
  const insecure = { ...aiEnv, AI_BASE_URL: 'http://provider.example/v1' };
  assert.equal((await request(insecure, 'status')).status, 200);
  assert.equal((await (await request(insecure, 'status')).json()).available, false);
  assert.equal((await request(insecure)).status, 500);
  assert.equal(upstream.mock.callCount(), 0);
  for (const deployment of [aiEnv, { ...insecure, AI_ALLOW_INSECURE_HTTP: 'true' }, ...['localhost', '127.0.0.1', '[::1]'].map(
    (hostname) => ({ ...aiEnv, AI_BASE_URL: `http://${hostname}:8080/v1` }),
  )]) {
    const response = await request(deployment);
    assert.equal(response.status, 200);
    await response.text();
  }
});

test('MCP 校验同源与多来源 CORS，返回区分语法、结构和传输失败的 JSON-RPC 信封', async () => {
  const ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}';
  const request = (origin: string | undefined, body = ping, deployment = env, method = 'POST', headers?: HeadersInit) => {
    const requestHeaders = new Headers(headers);
    requestHeaders.set('accept', 'application/json, text/event-stream');
    requestHeaders.set('content-type', 'application/json');
    if (origin) requestHeaders.set('origin', origin);
    return worker.fetch(new Request(site + '/mcp', {
      method, headers: requestHeaders, ...(method === 'POST' ? { body } : {}),
    }), deployment);
  };
  async function expectError(response: Response, status: number, code: number, reason?: string) {
    assert.equal(response.status, status);
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ['error', 'id', 'jsonrpc']);
    assert.equal(body.jsonrpc, '2.0');
    assert.equal(body.id, null);
    assert.equal(body.error.code, code);
    if (reason) assert.equal(body.error.data.code, reason);
  }
  for (const origin of [site, undefined]) assert.equal((await request(origin)).status, 200);
  await expectError(await request(other), 403, -32000, 'FORBIDDEN');
  const crossPreflight = await request(other, '', env, 'OPTIONS');
  assert.equal(crossPreflight.status, 204);
  assert.equal(crossPreflight.headers.get('access-control-allow-origin'), null);
  const wideJson = '{"jsonrpc":"2.0","id":1,"method":"ping","params":{' + Array.from({ length: 520 }, (_, i) => `"k${i}":1`).join(',') + '}}';
  await expectError(await request(site, wideJson), 400, -32602, 'INPUT_VALIDATION_ERROR');
  const restricted = { ...env, CORS_ORIGIN: ` ${site}, ${other} ` };
  for (const origin of [site, other]) {
    const response = await request(origin, ping, restricted);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.match(response.headers.get('vary') ?? '', /\borigin\b/i);
  }
  const denied = await request('https://unlisted.example', ping, restricted);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  await expectError(denied, 403, -32000, 'FORBIDDEN');
  assert.equal((await request(other, ping, { ...env, CORS_ORIGIN: '*' })).headers.get('access-control-allow-origin'), '*');
  await expectError(await request(site, '{'), 400, -32700);
  for (const value of [null, { jsonrpc: '2.0' }, { jsonrpc: '1.0', method: 'ping' }, { jsonrpc: '2.0', method: 'ping', id: {} }]) {
    await expectError(await request(site, JSON.stringify(value)), 400, -32600);
  }
  await expectError(await request(site, ping, env, 'POST', { 'content-length': String(BUILTIN_CHAT_REQUEST_BYTES + 1) }), 413, -32000, 'PAYLOAD_TOO_LARGE');
  await expectError(await request(site, ' '.repeat(BUILTIN_CHAT_REQUEST_BYTES + 1)), 413, -32000, 'PAYLOAD_TOO_LARGE');
});

const location = { latitude: 39.9, longitude: 116.4 };
const rangeBirth = { ...location, year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8 };
const range = { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:25:08Z' };
const rangeSource = { question: '核对分页', currentTime, birth: rangeBirth, range };
const mingluSource = {
  question: '事业如何', currentTime, location, gender: 'male', include: { all: true },
  birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
};

test('七政远端回显 12、10、6 秒的有效页长，收集器接受且校验远端分页', async () => {
  const method = 'qizheng-range';
  const fetchPage = async (input: unknown) => {
    const response = await post('/api/calculate', { method, input });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  for (const [input, size] of [
    [rangeSource, 12],
    [{ ...rangeSource, birth: { ...rangeBirth, timeZoneId: 'Asia/Shanghai' } }, 10],
    [{ ...rangeSource, flow: { kind: 'day', year: 2026, month: 6, day: 15 } }, 6],
  ] as const) {
    const first = await fetchPage(input);
    assert.equal(first.input.range.pageSize, size);
    assert.equal(first.range.nextCursor, size);
    const mcp = await mcpTool(method, input);
    assert.equal(mcp.structuredContent.data.input.range.pageSize, size);
    const oversized = { ...input, range: { ...range, cursor: 19, pageSize: size + 1 } };
    const refused = await post('/api/calculate', { method, input: oversized });
    assert.equal(refused.status, 422);
    assert.equal((await mcpTool(method, oversized)).structuredContent.code, 'REMOTE_BUDGET_EXCEEDED');
  }
  const compact = await mcpTool('calculate', { method, input: rangeSource }, 'router');
  assert.equal(compact.structuredContent.pagination.range.pageSize, 12);
  const collected = await collectQizhengRange(rangeSource, fetchPage);
  assert.equal(collected.data.range.endIndex, 20);
  await assert.rejects(collectQizhengRange(rangeSource, async (input) => {
    const page = await fetchPage(input);
    page.input.range.pageSize++;
    return page;
  }), /分页输入不一致/);
});

test('Worker 和 MCP 在计算前拒绝七政月度扫描及超预算命录精简请求', async (t) => {
  const qizheng = { question: '看流曜', birth: rangeBirth, flow: { kind: 'month', year: 2026, month: 6 }, periodEvents: true };
  const blocked = await post('/api/calculate', { method: 'qizheng', input: qizheng });
  assert.equal(blocked.status, 422);
  assert.match((await blocked.json()).message, /月度周期事件/);
  assert.equal((await mcpTool('qizheng', qizheng)).structuredContent.code, 'REMOTE_BUDGET_EXCEEDED');

  const assets = { fetch: async () => new Response(null, { status: 404 }) };
  const fetchAsset = t.mock.method(assets, 'fetch');
  const deployment = { ...env, ASSETS: assets, MINGYU_ASSET_CACHE_SCOPE: 'batch3-minglu' };
  const input = { ...mingluSource, prompt: { detailMode: 'full' }, astroOptions: { includeAsteroids: true } };
  const args = { method: 'minglu', input, responseMode: 'compact' };
  const response = await post('/api/calculate', args, deployment);
  assert.equal(response.status, 422);
  assert.match((await response.json()).message, /指定 referenceTime/);
  assert.equal((await mcpTool('calculate', args, 'router', deployment)).structuredContent.code, 'REMOTE_BUDGET_EXCEEDED');
  assert.equal(fetchAsset.mock.callCount(), 0);
  assert.equal((await post('/api/calculate', { ...args, responseMode: 'full' }, deployment)).status, 503);
  assert.ok(fetchAsset.mock.callCount() > 0);
});

test('命录 d2 的摘要校验限于一次远端重建', async (t) => {
  const response = await post('/api/calculate', {
    method: 'minglu', input: { ...mingluSource, referenceTime: currentTime }, responseMode: 'compact',
  });
  assert.equal(response.status, 200);
  const { repromptToken } = await response.json();
  const prefix = 'mingyu:v2:d2:';
  assert.ok(repromptToken.startsWith(prefix));
  const recipe = JSON.parse(inflateRawSync(Buffer.from(repromptToken.slice(prefix.length), 'base64url')).toString());
  const digest = t.mock.method(crypto.subtle, 'digest');
  assert.equal((await post('/api/prompt', { repromptToken, question: '继续' })).status, 200);
  assert.equal(digest.mock.callCount(), 1);

  const wrong = { ...recipe, digest: 'A'.repeat(43) };
  const badToken = prefix + deflateRawSync(JSON.stringify(wrong)).toString('base64url');
  for (const get of [
    async () => (await (await post('/api/prompt', { repromptToken: badToken, question: '继续' })).json()),
    async () => (await mcpTool('reprompt', { repromptToken: badToken, question: '继续' })).structuredContent,
  ]) {
    digest.mock.resetCalls();
    const rejected = await get();
    assert.equal(rejected.code, 'REPROMPT_TOKEN_INVALID');
    assert.match(rejected.message, /重建盘面与原盘摘要不一致/);
    assert.equal(digest.mock.callCount(), 1);
  }
});

test('模型发现按字节限流并取消超限、超时或调用方中止的响应', async (t) => {
  const limit = 2 * 1024 * 1024;
  const json = '{"data":[{"id":"example"}]}';
  const padded = json + ' '.repeat(limit - Buffer.byteLength(json));
  assert.deepEqual(await listModels(provider, async () => new Response(padded)), ['example']);
  let canceled = 0;
  const bytes = new TextEncoder().encode(padded);
  await assert.rejects(listModels(provider, async () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(bytes); controller.enqueue(Uint8Array.of(32)); },
    cancel() { canceled++; },
  }))), /超过 2 MiB/);
  assert.equal(canceled, 1);

  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  const connection = listModels(provider, async () => new Promise<Response>(() => {}));
  deadline.abort();
  await assert.rejects(connection, { name: 'TimeoutError' });

  for (const timedOut of [true, false]) {
    const bodyDeadline = new AbortController();
    t.mock.method(AbortSignal, 'timeout', () => bodyDeadline.signal);
    const caller = new AbortController();
    const reading = Promise.withResolvers<void>();
    const pending = listModels(provider, async () => new Response(new ReadableStream({
      pull() { reading.resolve(); },
      cancel() { canceled++; },
    })), caller.signal);
    await reading.promise;
    (timedOut ? bodyDeadline : caller).abort();
    await assert.rejects(pending, { name: timedOut ? 'TimeoutError' : 'AbortError' });
  }
  assert.equal(canceled, 3);
});

function recordedTurn(text: string) {
  return '\x1emingyu:agent-turn:v1:' + JSON.stringify({ text, attachedCaseIds: [] });
}

function toolCall(id: string) {
  return { id, type: 'function' as const, function: { name: 'list_methods', arguments: '{}' } };
}

test('Web Agent 每次发送前裁剪完整轮次，保留有效工具配对并约束最终总结', async (t) => {
  const sent: AgentApiMessage[][] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(body.messages);
    const round = sent.length;
    return body.tools ? Response.json({ choices: [{
      message: { content: null, ...(round === 8 && { reasoning_content: '思'.repeat(50_000) }), tool_calls: [toolCall(`current-${round}`)] },
      finish_reason: 'tool_calls',
    }] }) : Response.json({ choices: [{ message: { content: '完成' }, finish_reason: 'stop' }] });
  });

  const result = await runAgentTurn({
    userText: '本轮问题', config: provider, attachedCase: null, callbacks: { onAssistantUpdate() {} },
    priorApiHistory: [
      { role: 'user', content: recordedTurn('淘汰整轮') },
      { role: 'assistant', content: '旧答'.repeat(40_000) },
      { role: 'user', content: recordedTurn('近期问题') },
      { role: 'assistant', content: null, tool_calls: [toolCall('kept')] },
      { role: 'tool', content: '有效工具返回', tool_call_id: 'kept' },
      { role: 'assistant', content: null, tool_calls: [toolCall('partial'), toolCall('missing')] },
      { role: 'tool', content: '不完整批次', tool_call_id: 'partial' },
    ],
  });
  assert.equal(result.finalContent, '完成');
  assert.equal(sent.length, 9);
  assert.ok(sent[0].some((message) => message.role === 'tool' && message.tool_call_id === 'kept'));
  assert.ok(sent[1].some((message) => message.role === 'tool' && message.tool_call_id === 'current-1'));
  for (const messages of sent) {
    const json = JSON.stringify(messages);
    assert.ok(Buffer.byteLength(json) <= AGENT_CONTEXT_MAX_BYTES);
    assert.ok(!/淘汰整轮|不完整批次|missing/.test(json));
    assert.ok(messages.some(({ content }) => content === '本轮问题'));
    const pending = new Set<string>();
    for (const message of messages) {
      if (message.role === 'tool') assert.ok(pending.delete(message.tool_call_id));
      else {
        assert.equal(pending.size, 0);
        if (message.role === 'assistant') message.tool_calls?.forEach(({ id }) => pending.add(id));
      }
    }
    assert.equal(pending.size, 0);
  }
  assert.match(JSON.stringify(sent.at(-1)), /本轮工具结果节选/);
  assert.match(sent.at(-1)?.at(-1)?.content ?? '', /完整清晰的总结/);
});
