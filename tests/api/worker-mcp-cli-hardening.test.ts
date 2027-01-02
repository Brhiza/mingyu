import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { listModels } from '../../src/ai';
import { runCli } from '../../src/cli-runner';
import { withDeadline } from '../../src/lib/abort';
import { decodeCompletion } from '../../src/lib/ai-completion';
import { createToolCallAccumulator } from '../../src/lib/ai-completion-tools';
import { parseAiReport } from '../../src/lib/ai-report-structure';
import { readCliFile } from '../../src/lib/cli-options';
import { readStreamWithLimit } from '../../src/lib/limited-stream';
import { createStreamFrame } from '../../src/lib/stream-frame';
import worker from '../../src/worker';
import {
  resolveBuiltinChatUrl,
  resolveConfiguredOrigins,
} from '../../src/workers/builtin-ai-policy';
import { proxyEventStream } from '../../src/workers/builtin-ai-stream';
import { scanRange } from '../../src/workers/scan-range';

describe('worker / mcp / cli hardening regressions', () => {
  const site = 'https://mingyu.example';
  const assets = { fetch: async () => new Response('asset') };
  const aiEnv = {
    ASSETS: assets,
    AI_BUILTIN_ENABLED: 'true',
    AI_API_KEY: 'test-key',
    AI_TRUSTED_ORIGINS: site,
  };

  test('resolveBuiltinChatUrl blocks cloud metadata and link-local hosts while keeping loopback', () => {
    for (const blocked of [
      'http://169.254.169.254/v1',
      'https://169.254.169.254/v1',
      'http://169.254.170.2/v1',
      'http://0xa9fea9fe/v1',
      'http://2852039166/v1',
      'http://[::ffff:169.254.169.254]/v1',
      'http://100.100.100.200/v1',
      'http://0.0.0.0:8080/v1',
      'http://[::]:8080/v1',
      'http://[fd00:ec2::254]/v1',
      'http://[fe80::1]/v1',
      'https://metadata.google.internal/v1',
      'https://metadata.google.internal./v1',
      'https://metadata.azure.internal/v1',
    ]) {
      assert.throws(
        () => resolveBuiltinChatUrl(blocked, true),
        /元数据或链路本地地址/,
        blocked,
      );
    }

    assert.equal(resolveBuiltinChatUrl('http://localhost:8080/v1', false), 'http://localhost:8080/v1/chat/completions');
    assert.equal(resolveBuiltinChatUrl('http://127.0.0.1:8080/v1', false), 'http://127.0.0.1:8080/v1/chat/completions');
    assert.equal(resolveBuiltinChatUrl('http://[::1]:8080/v1', false), 'http://[::1]:8080/v1/chat/completions');
  });

  test('CORS_ORIGIN normalizes case/default port and fails closed when all entries are invalid', async () => {
    const normalized = resolveConfiguredOrigins(' HTTPS://Example.COM:443/ , https://*.SUB.Example/ ');
    assert.equal(normalized.configured, true);
    assert.equal(normalized.invalid, undefined);
    assert.deepEqual(normalized.origins, ['https://example.com', 'https://*.sub.example']);

    const caseMatch = await worker.fetch(
      new Request(site + '/api/methods', { headers: { origin: 'https://example.com' } }),
      { ASSETS: assets, CORS_ORIGIN: 'https://Example.COM:443/' },
    );
    assert.equal(caseMatch.status, 200);
    assert.equal(caseMatch.headers.get('access-control-allow-origin'), 'https://example.com');

    const badCorsEnv = { ASSETS: assets, CORS_ORIGIN: 'not-an-origin' };
    const apiRes = await worker.fetch(
      new Request(site + '/api/methods', { headers: { origin: 'https://other.example' } }),
      badCorsEnv,
    );
    assert.equal(apiRes.status, 200);
    assert.equal(apiRes.headers.get('access-control-allow-origin'), null);
    assert.match(apiRes.headers.get('vary') ?? '', /\borigin\b/i);

    const mcpRes = await worker.fetch(
      new Request(site + '/mcp', {
        method: 'POST',
        headers: { origin: 'https://other.example', 'content-type': 'application/json' },
        body: '{"jsonrpc":"2.0","id":1,"method":"ping"}',
      }),
      badCorsEnv,
    );
    assert.equal(mcpRes.status, 403);
  });

  test('/api/ai/chat rejects deeply nested JSON before JSON.parse while preserving 413 for >128 messages', async () => {
    const deep = '{"a":'.repeat(40) + '{}' + '}'.repeat(40);
    const deepRes = await worker.fetch(
      new Request(site + '/api/ai/chat', {
        method: 'POST',
        headers: { origin: site, 'content-type': 'application/json' },
        body: deep,
      }),
      aiEnv,
    );
    assert.equal(deepRes.status, 400);
    assert.equal((await deepRes.json()).code, 'INPUT_VALIDATION_ERROR');

    const tooManyMessages = JSON.stringify({
      messages: Array.from({ length: 129 }, () => ({ role: 'user', content: 'hi' })),
    });
    const manyRes = await worker.fetch(
      new Request(site + '/api/ai/chat', {
        method: 'POST',
        headers: { origin: site, 'content-type': 'application/json' },
        body: tooManyMessages,
      }),
      aiEnv,
    );
    assert.equal(manyRes.status, 413);
    assert.equal((await manyRes.json()).code, 'PAYLOAD_TOO_LARGE');
  });

  test('proxyEventStream calls onClose once across DONE/abort/error and /api/ai/chat normalizes SSE content-type', async (t) => {
    const encoder = new TextEncoder();
    let doneCloses = 0;
    const sse = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      },
    });
    const proxied = proxyEventStream(sse, new AbortController().signal, () => { doneCloses++; });
    assert.equal(await new Response(proxied).text(), 'data: [DONE]\n\n');
    assert.equal(doneCloses, 1);

    let abortCloses = 0;
    const abortController = new AbortController();
    const stalled = new ReadableStream<Uint8Array>({ pull() { return new Promise(() => {}); } });
    const abortedStream = proxyEventStream(stalled, abortController.signal, () => { abortCloses++; });
    const abortRead = assert.rejects(new Response(abortedStream).text(), /超时或取消/);
    abortController.abort();
    await abortRead;
    assert.equal(abortCloses, 1);

    let errorCloses = 0;
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) { controller.error(new Error('reset')); },
    });
    const erroredStream = proxyEventStream(broken, new AbortController().signal, () => { errorCloses++; });
    await assert.rejects(new Response(erroredStream).text(), /上游流中断/);
    assert.equal(errorCloses, 1);

    t.mock.method(globalThis, 'fetch', async () => new Response('data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream; x-extra=1' },
    }));
    const chatRes = await worker.fetch(
      new Request(site + '/api/ai/chat', {
        method: 'POST',
        headers: { origin: site, 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
      }),
      aiEnv,
    );
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    await chatRes.text();
  });

  test('readStreamWithLimit aborts promptly even if stream ignores cancel', async () => {
    let canceled = 0;
    const stubborn = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {});
      },
      cancel() {
        canceled++;
        return new Promise(() => {});
      },
    });
    const controller = new AbortController();
    const read = readStreamWithLimit(stubborn, 1024, () => new Error('too big'), controller.signal);
    controller.abort(new DOMException('canceled', 'AbortError'));
    await assert.rejects(read, { name: 'AbortError' });
    assert.equal(canceled, 1);
  });

  test('listModels cancels late body on abort and returns Chinese errors for bad key/JSON', async () => {
    await assert.rejects(
      listModels({ baseUrl: 'https://provider.example/v1', apiKey: '秘密密钥' }),
      /ASCII/,
    );
    await assert.rejects(
      listModels({ baseUrl: 'https://provider.example/v1' }, async () => new Response('not-json')),
      /有效 JSON/,
    );

    let lateCanceled = 0;
    let resolveFetch!: (response: Response) => void;
    const controller = new AbortController();
    const pending = listModels(
      { baseUrl: 'https://provider.example/v1' },
      () => new Promise<Response>((resolve) => { resolveFetch = resolve; }),
      controller.signal,
    );
    controller.abort(new DOMException('stop', 'AbortError'));
    await assert.rejects(pending, { name: 'AbortError' });
    resolveFetch(new Response(new ReadableStream<Uint8Array>({ cancel() { lateCanceled++; } })));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(lateCanceled, 1);
  });

  test('createToolCallAccumulator drops extra_content when merged size exceeds limit', () => {
    const accumulator = createToolCallAccumulator(true);
    const big = 'a'.repeat(160 * 1024);
    accumulator.consume([{
      index: 0, id: 'c1', type: 'function',
      function: { name: 'list_methods', arguments: '{}' },
      extra_content: { part1: big },
    }], true);
    assert.ok(accumulator.snapshot()[0]?.extra_content?.part1);

    accumulator.consume([{
      index: 0,
      extra_content: { part2: big },
    }], true);
    assert.equal(accumulator.snapshot()[0]?.extra_content, undefined);
  });

  test('decodeCompletion skips splitter.end when callback throws mid-stream', async () => {
    const emitted: string[] = [];
    const body = 'data: {"choices":[{"delta":{"content":"hello <th"}}]}\n\ndata: {"choices":[{"delta":{"content":"boom"}}]}\n\ndata: [DONE]\n\n';
    await assert.rejects(
      decodeCompletion(
        'https://provider.example/v1/chat/completions',
        {},
        {
          onText(text) {
            emitted.push(text);
            if (text.includes('hello')) throw new Error('UI_CRASH');
          },
        },
        undefined,
        async () => new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
        false,
      ),
      /UI_CRASH/,
    );
    assert.deepEqual(emitted, ['hello ']);
  });

  test('parseAiReport does not duplicate entire report when >12 sections have empty tail bodies', () => {
    const report = Array.from({ length: 14 }, (_, i) => `## 章节${i + 1}`).join('\n');
    const parsed = parseAiReport(report);
    assert.equal(parsed.sections.length, 12);
    assert.doesNotMatch(parsed.sections[11].body, /章节1(?:\D|$)/);
  });

  test('createStreamFrame renders immediately if rAF timestamp goes backwards', () => {
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    const queue: FrameRequestCallback[] = [];
    globalThis.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
    globalThis.cancelAnimationFrame = () => {};
    try {
      let renders = 0;
      const frame = createStreamFrame(() => { renders++; });
      frame.schedule();
      queue.shift()!(100);
      assert.equal(renders, 1);
      frame.schedule();
      queue.shift()!(50);
      assert.equal(renders, 2);
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancel;
    }
  });

  test('withDeadline does not schedule a timer when parent signal is already aborted', async (t) => {
    let timers = 0;
    const realSetTimeout = globalThis.setTimeout;
    t.mock.method(globalThis, 'setTimeout', ((fn: () => void, ms?: number) => {
      timers++;
      return realSetTimeout(fn, ms);
    }) as typeof setTimeout);
    const parent = new AbortController();
    parent.abort(new DOMException('already aborted', 'AbortError'));
    let sawAborted = false;
    await withDeadline(async (signal) => { sawAborted = signal.aborted; }, parent.signal);
    assert.equal(sawAborted, true);
    assert.equal(timers, 0);
  });

  test('CLI handles ENOTDIR input paths and array reprompt results cleanly', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'mingyu-cli-hardening-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'plain.txt');
    writeFileSync(file, 'not a dir', 'utf8');

    await assert.rejects(
      readCliFile(join(file, 'child.json'), '输入文件'),
      /父路径包含非目录文件/,
    );

    const errors: string[] = [];
    const code = await runCli(['reprompt', '--result', '[]', '--question', '测试'], {
      stdout: () => {},
      stderr: (chunk) => errors.push(chunk),
    });
    assert.equal(code, 1);
    assert.equal(JSON.parse(errors.join('')).code, 'INPUT_VALIDATION_ERROR');
  });

  test('scanRange rejects unknown kind with explicit Chinese error', async () => {
    await assert.rejects(
      scanRange('invalid-range' as 'astrolabe-range', {}, {}),
      /不支持的范围扫描类型/,
    );
  });
});
