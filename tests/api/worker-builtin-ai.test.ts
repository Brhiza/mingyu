import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILTIN_AI_BASE_URL, BUILTIN_CHAT_REQUEST_BYTES, streamChat } from '../../src/ai';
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
    assert.deepEqual(body.messages, [{ role: 'system', content: '站点约束\n\n原盘证据' }, messages[1]]);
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

test('内置 AI 对小模型默认控温、支持 AI_TEMPERATURE 覆写并合并前置 system 消息', async (t) => {
  const seen: Array<{ temperature?: number; messages: Array<{ role: string; content: string }> }> = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    seen.push({ temperature: body.temperature, messages: body.messages });
    return new Response('data: [DONE]\n\n', { headers: sseHeaders });
  });

  const sysMessages = [
    { role: 'system', content: '契约一' },
    { role: 'user', content: '盘面' },
  ];
  assert.equal((await chat({ ...trustedEnv, AI_MODEL: 'gemini-3.5-flash-lite', AI_SYSTEM_PROMPT: '站点前缀' }, JSON.stringify({ messages: sysMessages }))).status, 200);
  assert.equal((await chat({ ...trustedEnv, AI_MODEL: 'gemma-4-31b-it' }, JSON.stringify({ messages }))).status, 200);
  assert.equal((await chat({ ...trustedEnv }, JSON.stringify({ messages }))).status, 200);
  assert.equal((await chat({ ...trustedEnv, AI_MODEL: 'gemini-3.5-flash-lite', AI_TEMPERATURE: '0.2' }, JSON.stringify({ messages }))).status, 200);
  assert.equal((await chat({ ...trustedEnv, AI_MODEL: 'gemini-3.5-flash-lite', AI_TEMPERATURE: 'off' }, JSON.stringify({ messages }))).status, 200);

  assert.equal(seen[0]?.temperature, 0.35);
  assert.deepEqual(seen[0]?.messages, [{ role: 'system', content: '站点前缀\n\n契约一' }, { role: 'user', content: '盘面' }]);
  assert.equal(seen[1]?.temperature, 0.35);
  assert.equal(seen[2]?.temperature, undefined);
  assert.equal(seen[3]?.temperature, 0.2);
  assert.equal(seen[4]?.temperature, undefined);

  const badTemp = await chat({ ...trustedEnv, AI_TEMPERATURE: '3' });
  assert.equal(badTemp.status, 500);
  assert.match((await badTemp.json()).message, /AI_TEMPERATURE/);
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

test('内置 AI 状态接口暴露去重后的兜底模型并支持在限流、5xx 或网络异常时自动切换', async (t) => {
  const statusRes = await worker.fetch(
    new Request(`${service}/api/ai/status`, { headers: { origin: service } }),
    { ...trustedEnv, AI_MODEL: 'gemma-4-31b-it', AI_FALLBACK_MODEL: 'gemma-4-31b-it, gemini-3.5-flash-lite' },
  );
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { model?: string; fallbackModel?: string };
  assert.equal(statusJson.model, 'gemma-4-31b-it');
  assert.equal(statusJson.fallbackModel, 'gemini-3.5-flash-lite');

  const sameStatusRes = await worker.fetch(
    new Request(`${service}/api/ai/status`, { headers: { origin: service } }),
    { ...trustedEnv, AI_MODEL: 'gemma-4-31b-it', AI_FALLBACK_MODEL: 'gemma-4-31b-it' },
  );
  const sameStatusJson = (await sameStatusRes.json()) as { fallbackModel?: string };
  assert.equal(sameStatusJson.fallbackModel, undefined);

  const calls: Array<{ model: string; temperature?: number }> = [];
  let mode: '429-then-ok' | 'network-then-ok' | '401-stop' | 'all-fail' | 'multi-fallback' = '429-then-ok';
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body)) as { model: string; temperature?: number };
    calls.push({ model: body.model, temperature: body.temperature });
    if (mode === '429-then-ok') {
      if (calls.length === 1) return new Response('rate limited', { status: 429 });
      return new Response('data: {"choices":[{"delta":{"content":"fallback-ok"}}]}\n\ndata: [DONE]\n\n', { headers: sseHeaders });
    }
    if (mode === 'network-then-ok') {
      if (calls.length === 1) throw new Error('ECONNRESET');
      return new Response('data: [DONE]\n\n', { headers: sseHeaders });
    }
    if (mode === '401-stop') {
      return new Response('unauthorized', { status: 401 });
    }
    if (mode === 'multi-fallback') {
      if (calls.length <= 2) return new Response('unavailable', { status: 503 });
      return new Response('data: [DONE]\n\n', { headers: sseHeaders });
    }
    return new Response('unavailable', { status: 503 });
  });

  const fallbackEnv = {
    ...trustedEnv,
    AI_MODEL: 'gemma-4-31b-it',
    AI_FALLBACK_MODEL: 'gemini-3.5-flash-lite',
  };

  const res429 = await chat(fallbackEnv);
  assert.equal(res429.status, 200);
  assert.match(await res429.text(), /fallback-ok/);
  assert.deepEqual(calls, [
    { model: 'gemma-4-31b-it', temperature: 0.35 },
    { model: 'gemini-3.5-flash-lite', temperature: 0.35 },
  ]);

  calls.length = 0;
  mode = 'network-then-ok';
  const resNet = await chat(fallbackEnv);
  assert.equal(resNet.status, 200);
  assert.deepEqual(calls.map((c) => c.model), ['gemma-4-31b-it', 'gemini-3.5-flash-lite']);

  calls.length = 0;
  mode = '401-stop';
  const res401 = await chat(fallbackEnv);
  assert.equal(res401.status, 502);
  assert.deepEqual(calls.map((c) => c.model), ['gemma-4-31b-it']);

  calls.length = 0;
  mode = 'all-fail';
  const resFail = await chat(fallbackEnv);
  assert.equal(resFail.status, 502);
  assert.deepEqual(calls.map((c) => c.model), ['gemma-4-31b-it', 'gemini-3.5-flash-lite']);

  calls.length = 0;
  mode = 'multi-fallback';
  const resMulti = await chat({
    ...trustedEnv,
    AI_MODEL: 'gemma-4-31b-it',
    AI_FALLBACK_MODEL: 'gemma-4-31b-it, deepseek-chat, gemini-3.5-flash-lite, deepseek-chat',
  });
  assert.equal(resMulti.status, 200);
  assert.deepEqual(calls, [
    { model: 'gemma-4-31b-it', temperature: 0.35 },
    { model: 'deepseek-chat', temperature: undefined },
    { model: 'gemini-3.5-flash-lite', temperature: 0.35 },
  ]);

  calls.length = 0;
  const abortedController = new AbortController();
  abortedController.abort();
  const resAborted = await chat(fallbackEnv, chatBody, {}, abortedController.signal);
  assert.equal(resAborted.status, 502);
  assert.equal(calls.length, 0);
});

test('内置 AI 在主模型返回响应头后立即清除建联超时，不会中途切断慢速流式响应', async (t) => {
  const scheduled: Array<{ delay?: number; timer: unknown; cleared: boolean }> = [];
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  t.mock.method(globalThis, 'setTimeout', ((fn: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    const timer = originalSetTimeout(fn, delay, ...args);
    if (typeof delay === 'number' && delay >= 30_000) {
      scheduled.push({ delay, timer, cleared: false });
    }
    return timer;
  }) as typeof setTimeout);
  t.mock.method(globalThis, 'clearTimeout', ((timer?: ReturnType<typeof setTimeout>) => {
    for (const item of scheduled) {
      if (item.timer === timer) item.cleared = true;
    }
    return originalClearTimeout(timer);
  }) as typeof clearTimeout);

  let streamSignal: AbortSignal | undefined;
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    streamSignal = options.signal;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"流式"}}]}\n\n'));
        await new Promise((resolve) => originalSetTimeout(resolve, 15));
        assert.equal(streamSignal?.aborted, false);
        assert.equal(scheduled.length, 1);
        assert.equal(scheduled[0]?.cleared, true);
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"完整"}}]}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    return new Response(stream, { headers: sseHeaders });
  });

  const res = await chat({
    ...trustedEnv,
    AI_MODEL: 'gemma-4-31b-it',
    AI_FALLBACK_MODEL: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /流式/);
  assert.match(text, /完整/);
  assert.match(text, /\[DONE\]/);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0]?.delay, 40_000);
  assert.equal(scheduled[0]?.cleared, true);
});

test('内置 AI 支持 AI_STREAM_MODE=fallback-stream 与 non-stream 并在主模型空回复或超时时切换兜底流', async (t) => {
  const badMode = await chat({ ...trustedEnv, AI_STREAM_MODE: 'invalid-mode' });
  assert.equal(badMode.status, 500);
  assert.match((await badMode.json()).message, /AI_STREAM_MODE/);

  const calls: Array<{ model: string; stream: boolean }> = [];
  let scenario: 'primary-json' | 'primary-503' | 'primary-empty-json' | 'primary-timeout' | 'non-stream-both' = 'primary-json';

  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body)) as { model: string; stream: boolean };
    calls.push({ model: body.model, stream: body.stream });

    if (scenario === 'primary-json') {
      return new Response(
        JSON.stringify({
          id: 'cmpl-1',
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: '主模型非流式完整结论' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
      );
    }

    if (scenario === 'primary-503' && calls.length === 1) {
      return new Response('unavailable', { status: 503 });
    }

    if (scenario === 'primary-empty-json' && calls.length === 1) {
      return new Response(
        JSON.stringify({ id: 'cmpl-empty', choices: [{ index: 0, message: { role: 'assistant', content: '   ' }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }

    if (scenario === 'primary-timeout' && calls.length === 1) {
      throw new DOMException('attempt timed out', 'TimeoutError');
    }

    if (scenario === 'non-stream-both') {
      if (calls.length === 1) return new Response('unavailable', { status: 503 });
      return new Response(
        JSON.stringify({
          id: 'cmpl-2',
          model: body.model,
          choices: [{ index: 0, message: { role: 'assistant', content: '兜底非流式完整结论' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }

    return new Response(
      'data: {"choices":[{"delta":{"content":"兜底流式完整结论"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      { status: 200, headers: sseHeaders },
    );
  });

  const env = {
    ...trustedEnv,
    AI_MODEL: 'sydf-v2-flash',
    AI_FALLBACK_MODEL: 'sydf-v2',
    AI_STREAM_MODE: 'fallback-stream',
  };

  // 1. Primary non-stream JSON succeeds and browser streamChat decodes it cleanly.
  const streamedChunks: string[] = [];
  const browserResult = await streamChat(
    { baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' },
    messages,
    (chunk) => streamedChunks.push(chunk),
    undefined,
    (input, init) => {
      const requestHeaders = new Headers(init?.headers);
      requestHeaders.set('origin', service);
      return worker.fetch(new Request(service + String(input), { ...init, headers: requestHeaders }), env);
    },
  );
  assert.equal(browserResult.content, '主模型非流式完整结论');
  assert.deepEqual(streamedChunks, ['主模型非流式完整结论']);
  assert.deepEqual(calls, [{ model: 'sydf-v2-flash', stream: false }]);

  // 2. Primary 503 -> fallback uses stream: true.
  calls.length = 0;
  scenario = 'primary-503';
  const res503 = await chat(env);
  assert.equal(res503.status, 200);
  assert.match(await res503.text(), /兜底流式完整结论/);
  assert.deepEqual(calls, [{ model: 'sydf-v2-flash', stream: false }, { model: 'sydf-v2', stream: true }]);

  // 3. Primary empty JSON -> fallback uses stream: true.
  calls.length = 0;
  scenario = 'primary-empty-json';
  const resEmpty = await chat(env);
  assert.equal(resEmpty.status, 200);
  assert.match(await resEmpty.text(), /兜底流式完整结论/);
  assert.deepEqual(calls, [{ model: 'sydf-v2-flash', stream: false }, { model: 'sydf-v2', stream: true }]);

  // 4. Primary attempt timeout -> fallback uses stream: true.
  calls.length = 0;
  scenario = 'primary-timeout';
  const resTimeout = await chat(env);
  assert.equal(resTimeout.status, 200);
  assert.match(await resTimeout.text(), /兜底流式完整结论/);
  assert.deepEqual(calls, [{ model: 'sydf-v2-flash', stream: false }, { model: 'sydf-v2', stream: true }]);

  // 5. non-stream mode uses stream: false on both primary and fallback.
  calls.length = 0;
  scenario = 'non-stream-both';
  const resNonStream = await chat({ ...env, AI_STREAM_MODE: 'non-stream' });
  assert.equal(resNonStream.status, 200);
  const nonStreamJson = (await resNonStream.json()) as { choices: Array<{ message: { content: string } }> };
  assert.equal(nonStreamJson.choices[0]?.message.content, '兜底非流式完整结论');
  assert.deepEqual(calls, [{ model: 'sydf-v2-flash', stream: false }, { model: 'sydf-v2', stream: false }]);
});
