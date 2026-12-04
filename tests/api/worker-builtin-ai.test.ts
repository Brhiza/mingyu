import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILTIN_CHAT_REQUEST_BYTES } from '../../src/ai';
import worker from '../../src/worker';

const baseEnv = {
  ASSETS: {
    async fetch() {
      return new Response('ok', { status: 200 });
    },
  },
};

test('内置 AI 默认关闭并返回 403 中文提示', async () => {
  const statusRes = await worker.fetch(new Request('https://example.com/api/ai/status'), baseEnv);
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { builtinEnabled: boolean };
  assert.equal(statusJson.builtinEnabled, false);

  const chatRes = await worker.fetch(
    new Request('https://example.com/api/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    }),
    baseEnv,
  );
  assert.equal(chatRes.status, 403);
  const chatJson = (await chatRes.json()) as { error: string };
  assert.ok(chatJson.error.includes('未开启'));
});

test('内置 AI 开启且携带来源校验时返回状态并在来源不符时拒绝', async () => {
  const enabledEnv = {
    ...baseEnv,
    AI_BUILTIN_ENABLED: 'true',
    AI_API_KEY: 'sk-test-token',
    AI_MODEL: 'deepseek-chat',
    AI_TRUSTED_ORIGINS: 'https://example.com',
  };

  const statusRes = await worker.fetch(new Request('https://example.com/api/ai/status'), enabledEnv);
  const statusJson = (await statusRes.json()) as { builtinEnabled: boolean; model?: string };
  assert.equal(statusJson.builtinEnabled, true);
  assert.equal(statusJson.model, 'deepseek-chat');

  const blockedRes = await worker.fetch(
    new Request('https://example.com/api/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    }),
    enabledEnv,
  );
  assert.equal(blockedRes.status, 403);
});

test('AI_TRUSTED_ORIGINS 格式缺少协议时返回 500 配置错误而非静默封死有效令牌请求', async () => {
  const badOriginEnv = {
    ...baseEnv,
    AI_BUILTIN_ENABLED: 'true',
    AI_API_KEY: 'sk-test-token',
    AI_ACCESS_TOKEN: 'secret-token',
    AI_TRUSTED_ORIGINS: 'example.com',
  };
  const res = await worker.fetch(
    new Request('https://example.com/api/ai/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://example.com',
        authorization: 'Bearer secret-token',
      },
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
    }),
    badOriginEnv,
  );
  assert.equal(res.status, 500);
  const body = (await res.json()) as { code?: string; error?: string };
  assert.equal(body.code, 'INTERNAL_ERROR');
  assert.match(body.error ?? '', /AI_TRUSTED_ORIGINS/);
});

const service = 'https://mingyu.example';
const enabledEnv = { ...baseEnv, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'test-key' };
const trustedEnv = { ...enabledEnv, AI_TRUSTED_ORIGINS: service };
const messages = [{ role: 'system', content: '原盘证据' }, { role: 'user', content: '你好' }];
const chatBody = JSON.stringify({ messages });
const sseHeaders = { 'content-type': 'text/event-stream' };

type WorkerEnv = Parameters<typeof worker.fetch>[1];

function chat(env: WorkerEnv = trustedEnv, body = chatBody, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return worker.fetch(new Request(service + '/api/ai/chat', {
    method: 'POST', body, signal,
    headers: { origin: service, 'content-type': 'application/json; charset=utf-8', ...headers },
  }), env);
}

test('内置 AI 默认转发 deepseek-flash 并保留显式配置的模型', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async (_url: string, _options: RequestInit) =>
    new Response('data: [DONE]\n\n', { headers: sseHeaders }));
  for (const env of [trustedEnv, { ...trustedEnv, AI_MODEL: 'deepseek-chat' }]) {
    const response = await chat(env);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'data: [DONE]\n\n');
  }
  assert.deepEqual(upstream.mock.calls.map(({ arguments: [, options] }) => JSON.parse(String(options.body)).model),
    ['deepseek-flash', 'deepseek-chat']);
});

test('无受信任来源时须验证专用或共享访问令牌', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('data: [DONE]\n\n', { headers: sseHeaders }));
  for (const env of [enabledEnv, { ...enabledEnv, AI_TRUSTED_ORIGINS: ' , ' }]) {
    const rejected = await chat(env);
    assert.equal(rejected.status, 403);
    assert.match((await rejected.json()).message, /受信任来源或有效的访问令牌/);
  }
  const status = await worker.fetch(new Request(service + '/api/ai/status'), enabledEnv);
  assert.equal((await status.json()).available, false);
  const credentials: [WorkerEnv, Record<string, string>][] = [
    [{ ...enabledEnv, AI_ACCESS_TOKEN: 'ai-token' }, { 'x-mingyu-ai-token': 'ai-token' }],
    [{ ...enabledEnv, ACCESS_TOKEN: 'shared-token' }, { authorization: 'Bearer shared-token' }],
  ];
  for (const [env, header] of credentials) {
    assert.equal((await chat(env)).status, 401);
    assert.equal((await chat(env, chatBody, { authorization: 'Bearer wrong' })).status, 401);
    const authorized = await chat(env, chatBody, header);
    assert.equal(authorized.status, 200);
    assert.equal(await authorized.text(), 'data: [DONE]\n\n');
  }
  assert.equal(upstream.mock.callCount(), 2);
});

test('内置 AI 在读取和转发前拒绝简单跨域 POST、畸形 JSON 和超限请求', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('unexpected'));
  const origin = 'https://trusted.example';
  const remoteEnv = { ...trustedEnv, AI_TRUSTED_ORIGINS: origin };
  for (const contentType of ['text/plain; charset=utf-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=abc']) {
    const response = await chat(remoteEnv, chatBody, { origin, 'content-type': contentType, 'sec-fetch-site': 'cross-site' });
    assert.equal(response.status, 415);
    assert.match((await response.json()).message, /application\/json/);
  }
  assert.equal((await chat(trustedEnv, chatBody, { 'content-type': 'text/plain', 'sec-fetch-site': 'same-origin' })).status, 415);
  const malformed = await chat(trustedEnv, '{broken');
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).code, 'INVALID_JSON');
  for (const response of [
    await chat(trustedEnv, chatBody, { 'content-length': String(BUILTIN_CHAT_REQUEST_BYTES + 1) }),
    await chat(trustedEnv, 'x'.repeat(BUILTIN_CHAT_REQUEST_BYTES + 1)),
  ]) {
    assert.equal(response.status, 413);
    assert.equal((await response.json()).code, 'PAYLOAD_TOO_LARGE');
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test('内置 AI 校验上游 URL、保留系统消息并应用令牌上限', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://model.example/v1/chat/completions');
    assert.equal(options.redirect, 'manual');
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer test-key');
    const body = JSON.parse(String(options.body));
    assert.deepEqual(body.messages, [{ role: 'system', content: '站点约束' }, ...messages]);
    assert.equal(body.stream, true);
    return new Response('data: [DONE]\n\n', { headers: sseHeaders });
  });
  for (const AI_BASE_URL of ['not-a-url', 'ftp://model.example/v1', 'https://user:secret@model.example/v1', 'https://model.example/v1?token=secret', 'https://model.example/v1#fragment']) {
    const response = await chat({ ...trustedEnv, AI_BASE_URL });
    assert.equal(response.status, 500);
    assert.match((await response.json()).message, /接口地址/);
  }
  const env = {
    ...trustedEnv, AI_BASE_URL: ' https://model.example/v1/chat/completions/ ',
    AI_MAX_TOKENS: '128', AI_SYSTEM_PROMPT: '站点约束',
  };
  const invalid = await chat(env, JSON.stringify({ messages, max_tokens: 0 }));
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).path, 'max_tokens');
  for (const tokens of [undefined, 64, 1_000_000]) {
    const response = await chat(env, JSON.stringify({ messages, max_tokens: tokens }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(await response.text(), 'data: [DONE]\n\n');
  }
  assert.deepEqual(upstream.mock.calls.map(({ arguments: [, options] }) => JSON.parse(String(options.body)).max_tokens), [128, 64, 128]);
});

test('内置 AI 将上游 5xx 和连接超时转换为 502 和 504', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('private upstream diagnostics', { status: 503 }));
  const unavailable = await chat();
  assert.equal(unavailable.status, 502);
  const error = await unavailable.json();
  assert.equal(error.code, 'UPSTREAM_ERROR');
  assert.doesNotMatch(error.message, /private upstream diagnostics/);

  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => {
    assert.equal(milliseconds, 90_000);
    return deadline.signal;
  });
  upstream.mock.mockImplementationOnce(async (_url: string, options: RequestInit) => {
    deadline.abort(new DOMException('timed out', 'TimeoutError'));
    options.signal?.throwIfAborted();
    throw new Error('missing timeout');
  });
  const timedOut = await chat();
  assert.equal(timedOut.status, 504);
  assert.equal((await timedOut.json()).code, 'UPSTREAM_TIMEOUT');
});

test('内置 AI 中止、超时和 SSE 超限时关闭上游流', async (t) => {
  const requestAbort = new AbortController();
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  let upstreamCancelled = 0;
  let source: ReadableStreamDefaultController<Uint8Array>;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) { source = controller; },
    cancel() { upstreamCancelled++; },
  }), { headers: sseHeaders }));

  const aborted = await chat(trustedEnv, chatBody, {}, requestAbort.signal);
  assert.equal(aborted.status, 200);
  const abortedBody = assert.rejects(aborted.text(), /超时或取消/);
  requestAbort.abort();
  await abortedBody;

  const limit = 2 * 1024 * 1024;
  const large = await chat();
  const reader = large.body!.getReader();
  source!.enqueue(new Uint8Array(limit));
  assert.equal((await reader.read()).value?.byteLength, limit);
  source!.enqueue(new Uint8Array(1));
  await assert.rejects(reader.read(), /2 MiB/);

  const slow = await chat();
  const slowBody = assert.rejects(slow.text(), /超时或取消/);
  deadline.abort();
  await slowBody;
  assert.equal(upstreamCancelled, 3);
});
