import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { type AgentApiMessage } from '../../src/ai';
import { runAgentTurn } from '../../src/web/web-agent';
import worker from '../../src/worker';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

describe("remote http and stream contracts", () => {
  const service = 'https://mingyu.example';
  const sseHeaders = { 'content-type': 'text/event-stream' };
  const encoder = new TextEncoder();

  function openEventStream(chunks: readonly (string | Uint8Array)[]) {
    let cancellations = 0;
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      },
      cancel() { cancellations++; },
    }), { headers: sseHeaders });
    return { response, get cancellations() { return cancellations; } };
  }

  function proxyChat() {
    return worker.fetch(new Request(service + '/api/ai/chat', {
      method: 'POST',
      headers: { origin: service, 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '你好' }] }),
      signal: AbortSignal.timeout(3_000),
    }), { AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'test-key', AI_TRUSTED_ORIGINS: service });
  }

  test('standalone MCP GET returns 405 with Allow, CORS, and security headers', async () => {
    for (const [path, accept] of [['/mcp', 'text/event-stream'], ['/mcp?mode=router', undefined]] as const) {
      const origin = 'https://client.example';
      const response = await worker.fetch(new Request(service + path, {
        method: 'GET', headers: { origin, ...(accept ? { accept } : {}) },
      }), { CORS_ORIGIN: origin });
      assert.equal(response.status, 405);
      assert.equal(response.headers.get('allow'), 'POST, DELETE, OPTIONS');
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/);
      assert.match((await response.json()).error.message, /Standalone MCP event streams/);
    }
  });

  test('SSE proxy forwards a whitespace-padded [DONE], closes, and cancels an open upstream', async (t) => {
    const terminal = 'data: [DONE] \n\n';
    const upstream = openEventStream([terminal + 'data: unexpected tail\n\n']);
    t.mock.method(globalThis, 'fetch', async () => upstream.response);

    const response = await proxyChat();
    assert.equal(response.status, 200);
    assert.equal(await response.text(), terminal);
    assert.equal(upstream.cancellations, 1);
  });

  test('SSE proxy forwards [DONE]foo and closes only on the subsequent exact trimmed sentinel', async (t) => {
    const before = 'data: [DONE]foo\n\ndata: next event\n\n';
    const padded = encoder.encode('\u00a0\t[DO');
    const upstream = openEventStream([before + 'da', 'ta:', padded.subarray(0, 1), padded.subarray(1), 'NE]\t\n', '\n']);
    t.mock.method(globalThis, 'fetch', async () => upstream.response);

    const response = await proxyChat();
    assert.equal(response.status, 200);
    assert.equal(await response.text(), before + 'data:\u00a0\t[DONE]\t\n\n');
    assert.equal(upstream.cancellations, 1);
  });

  const question = '请列出可用工具';
  const config = { baseUrl: 'https://provider.example/v1', model: 'agent-test' };
  const listCall = (index: number) => ({
    id: `list_${index}`, type: 'function', function: { name: 'list_methods', arguments: '{}' },
  });
  const event = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
  const completion = (message: object, finish_reason: string) => Response.json({ choices: [{ message, finish_reason }] });

  function runAgent(onAssistantUpdate: Parameters<typeof runAgentTurn>[0]['callbacks']['onAssistantUpdate'] = () => {}) {
    return runAgentTurn({
      userText: question, priorApiHistory: [], attachedCase: null, config,
      callbacks: { onAssistantUpdate }, signal: AbortSignal.timeout(5_000),
    });
  }

  function assertCapped(result: Awaited<ReturnType<typeof runAgentTurn>>, partialText?: string) {
    assert.equal(result.finishReason, 'tool_call_limit');
    assert.match(result.errorMessage ?? '', /超出单轮限制.*最多 8 次/);
    assert.deepEqual(result.toolTraces, []);
    assert.deepEqual(result.nextApiHistory, [
      { role: 'user', content: question },
      ...(partialText ? [{ role: 'assistant', content: partialText }] : []),
    ]);
  }

  test('Web Agent cancels a streamed round at the ninth distinct call and executes none of the batch', async (t) => {
    const partialText = '我先整理工具。';
    const calls = Array.from({ length: 8 }, (_, index) => ({ index, ...listCall(index) }));
    const upstream = openEventStream([
      event({ content: partialText, tool_calls: calls }),
      event({ tool_calls: [{ index: 8, ...listCall(8) }] }, 'tool_calls'),
      event({ content: 'unexpected tail' }, 'stop'),
    ]);
    const fetcher = t.mock.method(globalThis, 'fetch', async () => upstream.response);
    let maxPreviewCalls = 0;
    const result = await runAgent(({ toolTraces, statusText }) => {
      maxPreviewCalls = Math.max(maxPreviewCalls, toolTraces.length);
      assert.ok(!statusText?.startsWith('正在执行'));
      assert.ok(toolTraces.every(({ status }) => status === 'running'));
    });

    assertCapped(result, partialText);
    assert.equal(result.finalContent, partialText);
    assert.equal(maxPreviewCalls, 8);
    assert.equal(fetcher.mock.callCount(), 1);
    assert.equal(upstream.cancellations, 1);
  });

  test('Web Agent rejects nine calls in a non-streaming provider response', async (t) => {
    const fetcher = t.mock.method(globalThis, 'fetch', async () => completion({
      tool_calls: Array.from({ length: 9 }, (_, index) => listCall(index)),
    }, 'tool_calls'));
    assertCapped(await runAgent());
    assert.equal(fetcher.mock.callCount(), 1);
  });

  test('Web Agent accepts exactly eight calls and resubmits their complete tool history', async (t) => {
    const calls = Array.from({ length: 8 }, (_, index) => listCall(index));
    const outbound: AgentApiMessage[][] = [];
    t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
      outbound.push(JSON.parse(String(init.body)).messages);
      return outbound.length === 1 ? completion({ tool_calls: calls }, 'tool_calls') : completion({ content: '已整理。' }, 'stop');
    });

    const result = await runAgent();
    assert.equal(result.finishReason, 'stop');
    assert.equal(result.errorMessage, undefined);
    assert.equal(result.finalContent, '已整理。');
    assert.equal(outbound.length, 2);
    const history = outbound[1];
    assert.deepEqual(history[2], { role: 'assistant', content: null, tool_calls: calls });
    assert.deepEqual(history.flatMap((message) => message.role === 'tool' ? [message.tool_call_id] : []), calls.map(({ id }) => id));
    assert.deepEqual(result.toolTraces.map(({ status }) => status), Array(8).fill('success'));
  });

  test('Web Agent bounds aggregate argument fragments across streamed calls and cancels upstream', async (t) => {
    const first = { index: 0, id: 'reprompt_0', type: 'function', function: { name: 'reprompt', arguments: '{"question":"' + '甲'.repeat(96 * 1024) } };
    const second = { ...first, index: 1, id: 'reprompt_1' };
    const upstream = openEventStream([
      event({ tool_calls: [first, second] }),
      event({ tool_calls: [{ index: 0, function: { arguments: '乙'.repeat(96 * 1024) + '"}' } }] }),
    ]);
    const fetcher = t.mock.method(globalThis, 'fetch', async () => upstream.response);
    let largestPreview = 0;
    const result = await runAgent(({ toolTraces }) => {
      largestPreview = Math.max(largestPreview, toolTraces.reduce((size, trace) => size + (trace.argsText?.length ?? 0), 0));
    });

    assertCapped(result);
    assert.equal(largestPreview, 2 * first.function.arguments.length);
    assert.equal(fetcher.mock.callCount(), 1);
    assert.equal(upstream.cancellations, 1);
  });
});

describe("stdio profile", () => {
  for (const mode of ['full', 'router'] as const) {
    test(`MCP stdio ${mode} exposes and runs only the enabled methods`, async () => {
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'src/mcp-stdio.ts'],
        env: { ...process.env, ENABLED_METHODS: 'zhouyi', MINGYU_MCP_MODE: mode } as Record<string, string>,
        stderr: 'pipe',
      });
      const client = new Client({ name: 'stdio-profile-test', version: '1' });
      try {
        await client.connect(transport);
        const { tools } = await client.listTools();
        const names = tools.map(({ name }) => name);
        assert.ok(names.includes('reprompt'));
        assert.equal(names.includes('tarot'), false);
        assert.equal(names.includes('zhouyi'), mode === 'full');
        assert.equal(names.includes('calculate'), mode === 'router');
        if (mode === 'router') assert.equal(names.length, 4);
        const input = { question: '查乾卦', query: { kind: 'hexagram', id: 1 } };
        const reading = await client.callTool(mode === 'full' ? { name: 'zhouyi', arguments: input }
          : { name: 'calculate', arguments: { method: 'zhouyi', input } });
        assert.equal(Boolean(reading.isError), false);
        assert.equal((reading.structuredContent as { method: string }).method, 'zhouyi');
        if (mode === 'router') {
          const disabled = await client.callTool({ name: 'calculate', arguments: { method: 'tarot', input: { question: '是否可调用' } } });
          assert.equal(disabled.isError, true);
        }
      } finally {
        await client.close();
      }
    });
  }
});
