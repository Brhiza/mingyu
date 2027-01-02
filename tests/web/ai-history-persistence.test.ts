import { setGlobal, createMemoryStorage } from '../fixtures/browser';
import { createHookRunner, findProps } from './react-harness';
import assert from 'node:assert/strict';
import { describe, it, type TestContext, test } from 'node:test';
import {
  buildLiveReadingKey,
  buildRecordReadingKey,
  buildTimeReverseReadingKey,
  clearChartReadingMemory,
  readChartReadingMemory,
  readChartReadingMemoryWithFallback,
  saveChartReadingMemory,
} from '../../src/app/components/shared/chart-reading-persistence';
import { setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import { loadStoredSingleReadings, MAX_STORED_SINGLE_READINGS, saveStoredSingleReading, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { mountSingleReading } from './reading-panel-harness';
import { streamAgentCompletion, streamChat, type AgentApiMessage, type AgentToolCall, type AiConfig } from '../../src/ai';
import { createDefaultPersonalCase, type PersonalCase } from '../../src/web/workspace/cases-store';
import { runAgentTurn, type RunAgentTurnResult } from '../../src/web/web-agent';
import { commitAgentSessions, createEmptyAgentSession, loadAgentSessions, type AgentHistoryMessage } from '../../src/web/web-agent-storage';
import React, { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentMarkdown, extractMarkdownSectionHeadings, type MarkdownSectionHeading } from '../../src/app/components/AgentMarkdown';
import { AiMessageList } from '../../src/app/components/shared/AiReadingBlocks';
import { ONLINE_REPORT_FORMAT_RULE, chartPromptMessages } from '../../src/app/components/shared/useStreamingChartReading';
import { parseAiReport } from '../../src/lib/ai-report-structure';
import { renderMarkdownContent } from '../../src/web/markdown-renderer';

describe("ai history persistence", () => {
  function installMemoryBrowser(t: TestContext) {
    const storage = createMemoryStorage();
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, setTimeout, clearTimeout, URL }));
    setGlobal(t, 'requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0));
    setGlobal(t, 'cancelAnimationFrame', clearTimeout);
    return storage;
  }

  async function waitFor(condition: () => boolean, timeoutMs = 1500) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (condition()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail('waitFor timed out');
  }

  function createControlledSseStream() {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) { controller = ctrl; },
    });
    return {
      response: new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
      pushChunk(content: string, finishReason: string | null = null) {
        const frame = { choices: [{ delta: { content }, finish_reason: finishReason }] };
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
      },
      done() {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
      error(err: unknown) {
        controller.error(err);
      },
    };
  }

  describe('AI 历史记录防丢与持久化恢复', () => {
    it('stop、incomplete 与部分输出后断网 failed 均保留并落盘，重挂完整还原且支持重试或续问', async (t) => {
      installMemoryBrowser(t);
      const streams: Array<ReturnType<typeof createControlledSseStream>> = [];
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (async () => {
        const sse = createControlledSseStream();
        streams.push(sse);
        return sse.response;
      }) as typeof fetch;
      t.after(() => { globalThis.fetch = prevFetch; });

      assert.equal(setWebAiMode('custom', true), true);
      assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', model: 'persist-test' }), true);

      const prompt = '六爻泽天夬 测试盘面';

      // 1. 生成中途停止 -> 已收到正文自动落盘并带 stopped 状态
      const first = mountSingleReading(t, prompt);
      first.start();
      await waitFor(() => streams.length === 1);
      streams[0]!.pushChunk('第一段已生成内容');
      await waitFor(() => Boolean(first.view()) && (findProps(first.view(), (p) => p.id === 'ai-output')?.children !== undefined));
      // 等待 rAF 刷新 text
      await new Promise((r) => setTimeout(r, 25));
      first.stop();
      await waitFor(() => (loadStoredSingleReadings()[0]?.messages.length ?? 0) === 1);
      const afterStop = loadStoredSingleReadings()[0]!;
      assert.equal(afterStop.messages[0]?.content, '第一段已生成内容');
      assert.equal(afterStop.messages[0]?.status, 'stopped');
      first.dispose();

      // 2. 重挂面板自动还原该 stopped 记录，并在其后继续追问（不覆盖前文）且遇到 incomplete（length）也保存
      const restored = mountSingleReading(t, prompt);
      restored.ask('继续追问应期');
      await waitFor(() => streams.length === 2);
      streams[1]!.pushChunk('第二轮半截追问', 'length');
      streams[1]!.done();
      await waitFor(() => (loadStoredSingleReadings()[0]?.messages.length ?? 0) === 3);
      const afterIncomplete = loadStoredSingleReadings()[0]!;
      assert.equal(afterIncomplete.messages[0]?.content, '第一段已生成内容');
      assert.equal(afterIncomplete.messages[1]?.content, '继续追问应期');
      assert.equal(afterIncomplete.messages[2]?.content, '第二轮半截追问');
      assert.equal(afterIncomplete.messages[2]?.status, 'incomplete');

      // 3. 点击「重试」应基于 baseTurns 替换最后一轮，而非再追加第 4 条
      const retryBtn = findProps(restored.view(), (p) => p.children === '重试' && typeof p.onClick === 'function');
      assert.ok(retryBtn, 'incomplete 后应显示重试按钮');
      retryBtn.onClick();
      await waitFor(() => streams.length === 3);
      streams[2]!.pushChunk('第三段中途断网输出');
      await new Promise((r) => setTimeout(r, 25));
      streams[2]!.error(new TypeError('network drop'));
      await waitFor(() => loadStoredSingleReadings()[0]?.messages[2]?.status === 'failed');
      const afterMidFail = loadStoredSingleReadings()[0]!;
      assert.equal(afterMidFail.messages.length, 3);
      assert.equal(afterMidFail.messages[2]?.content, '第三段中途断网输出');
      assert.equal(afterMidFail.messages[2]?.status, 'failed');
      restored.dispose();
    });

    it('流式已出字后提前卸载组件会抢救落盘；未出字前提前卸载不污染存储', async (t) => {
      installMemoryBrowser(t);
      const streams: Array<ReturnType<typeof createControlledSseStream>> = [];
      const prevFetch = globalThis.fetch;
      globalThis.fetch = (async () => {
        const sse = createControlledSseStream();
        streams.push(sse);
        return sse.response;
      }) as typeof fetch;
      t.after(() => { globalThis.fetch = prevFetch; });

      assert.equal(setWebAiMode('custom', true), true);
      assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', model: 'rescue-test' }), true);

      // 尚未收到任何 chunk 就卸载 -> 不应写入空白垃圾记录
      const emptyAbort = mountSingleReading(t, '未出字卸载盘面');
      emptyAbort.start();
      await waitFor(() => streams.length === 1);
      emptyAbort.dispose();
      assert.equal(loadStoredSingleReadings().length, 0);

      // 收到正文后不点停止直接卸载（模拟路由切换/刷新）-> 抢救落盘
      const partialUnmount = mountSingleReading(t, '已出字卸载盘面');
      partialUnmount.start();
      await waitFor(() => streams.length === 2);
      streams[1]!.pushChunk('尚未结束但很关键的半截推演');
      await new Promise((r) => setTimeout(r, 25));
      partialUnmount.dispose();

      const rescued = loadStoredSingleReadings();
      assert.equal(rescued.length, 1);
      assert.equal(rescued[0]?.messages[0]?.content, '尚未结束但很关键的半截推演');
      assert.equal(rescued[0]?.messages[0]?.status, 'stopped');
    });

    it('即时占卜与时辰逆推 key 与盘面绑定稳定且可增删恢复', (t) => {
      installMemoryBrowser(t);

      const k1 = buildLiveReadingKey('liuyao', 'liuyao:{"year":2026}:cast1');
      const k2 = buildLiveReadingKey('liuyao', 'liuyao:{"year":2026}:cast2');
      assert.ok(k1.startsWith('live_liuyao_'));
      assert.notEqual(k1, k2);
      assert.equal(buildLiveReadingKey('liuyao', ''), '');

      const trKey = buildTimeReverseReadingKey('时辰逆推提示词样本');
      assert.ok(trKey.startsWith('tr_'));

      assert.equal(saveChartReadingMemory(k1, {
        context: '补充背景',
        turns: [
          { role: 'user', content: '工作变动如何？' },
          { role: 'assistant', content: '宜先稳再动。', model: 'm1', status: 'stopped', restarted: true },
        ],
      }), true);

      const restored = readChartReadingMemory(k1);
      assert.ok(restored);
      assert.equal(restored.context, '补充背景');
      assert.equal(restored.turns[1]?.status, 'stopped');
      assert.equal(restored.turns[1]?.restarted, true);
      assert.equal(restored.turns[1]?.model, 'm1');
      assert.equal(readChartReadingMemory(k2), undefined);

      assert.equal(clearChartReadingMemory(k1), true);
      assert.equal(readChartReadingMemory(k1), undefined);
    });

    it('recordId 跨页共享同一占卜记录键，未传 recordId 时回退读 promptKey', (t) => {
      installMemoryBrowser(t);

      const recordKey = buildRecordReadingKey('rec_liuyao_123');
      assert.equal(recordKey, 'rec_rec_liuyao_123');
      assert.equal(buildRecordReadingKey(undefined), '');

      assert.equal(saveChartReadingMemory(recordKey, {
        context: '',
        turns: [
          { role: 'user', content: '此次换岗成败如何？' },
          { role: 'assistant', content: '世应比和，秋分后可成。', model: 'm-rec' },
        ],
      }), true);

      // 即使结果页 prompt 文本变化（promptKey 不同），凭借相同 recordId 仍精确命中
      const byRecord = readChartReadingMemoryWithFallback(recordKey, 'r_different_prompt_123');
      assert.equal(byRecord?.turns[1]?.content, '世应比和，秋分后可成。');

      // 无 recordId 时自动回退旧 promptKey
      saveChartReadingMemory('r_legacy_prompt_key', {
        context: '',
        turns: [{ role: 'assistant', content: '旧命盘解读' }],
      });
      const byFallback = readChartReadingMemoryWithFallback('', 'r_legacy_prompt_key');
      assert.equal(byFallback?.turns[0]?.content, '旧命盘解读');
    });

    it('QuotaExceededError 时自动淘汰最旧记录保住最新解读，普通写入报错仍返回 false', (t) => {
      const storage = installMemoryBrowser(t);
      assert.equal(MAX_STORED_SINGLE_READINGS, 60);

      assert.equal(saveStoredSingleReading({
        key: 'oldest-1',
        updatedAt: '2026-01-01T00:00:00Z',
        model: 'm',
        messages: [{ role: 'assistant', content: '最旧内容' }],
      }), true);
      assert.equal(saveStoredSingleReading({
        key: 'newer-2',
        updatedAt: '2026-02-01T00:00:00Z',
        model: 'm',
        messages: [{ role: 'assistant', content: '较新内容' }],
      }), true);

      const origSetItem = storage.setItem.bind(storage);
      let quotaThrows = 1;
      storage.setItem = (key: string, value: string) => {
        if (key === SINGLE_READINGS_STORAGE_KEY && quotaThrows > 0) {
          quotaThrows--;
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        origSetItem(key, value);
      };

      assert.equal(saveStoredSingleReading({
        key: 'latest-3',
        updatedAt: '2026-03-01T00:00:00Z',
        model: 'm',
        messages: [{ role: 'assistant', content: '必须保住的最新解读' }],
      }), true);

      const rows = loadStoredSingleReadings();
      assert.equal(rows.some((r) => r.key === 'latest-3'), true);
      assert.equal(rows.some((r) => r.key === 'newer-2'), true);
      assert.equal(rows.some((r) => r.key === 'oldest-1'), false);

      storage.setItem = () => { throw new Error('ReadOnlyStorage'); };
      assert.equal(saveStoredSingleReading({
        key: 'should-fail',
        updatedAt: '2026-04-01T00:00:00Z',
        model: 'm',
        messages: [{ role: 'assistant', content: '普通报错不误吞' }],
      }), false);
    });
  });
});

describe("ai provider reasoning", () => {
  type AssistantMessage = Extract<AgentApiMessage, { role: 'assistant' }>;

  const gemini = { baseUrl: 'https://gemini.example/v1/openai/', model: 'gemini-3-pro', apiKey: 'gemini-test-key' };
  const deepseek = { baseUrl: 'https://reasoner.example/v1', model: 'deepseek-v4-pro' };
  const plain = { baseUrl: 'https://plain.example/v1', model: 'plain-model' };
  const followup = '请根据之前的结果继续。';

  function call(id: string, name = 'get_current_time', args = {}): AgentToolCall {
    return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
  }

  function completion(message: object, finish_reason = 'stop') {
    return Response.json({ choices: [{ message, finish_reason }] });
  }

  function sse(...deltas: object[]) {
    return finishedSse('tool_calls', ...deltas);
  }

  function finishedSse(finishReason: string | null, ...deltas: object[]) {
    return chatSse(finishReason, true, ...deltas);
  }

  function chatSse(finishReason: string | null, done: boolean, ...deltas: object[]) {
    const frames = deltas.map((delta, index) => `data: ${JSON.stringify({
      choices: [{ delta, finish_reason: index === deltas.length - 1 ? finishReason : null }],
    })}\n\n`);
    return new Response(frames.join('') + (done ? 'data: [DONE]\n\n' : ''), { headers: { 'content-type': 'text/event-stream' } });
  }

  function run(config: AiConfig, priorApiHistory: AgentHistoryMessage[] = [], attachedCase: PersonalCase | null = null) {
    return runAgentTurn({ config, priorApiHistory, attachedCase, userText: followup, callbacks: { onAssistantUpdate() {} } });
  }

  function saveAndReload(turn: Pick<RunAgentTurnResult, 'nextApiHistory' | 'toolTraces'>) {
    let saved = '';
    const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } } as Storage;
    const session = createEmptyAgentSession();
    assert.ok(commitAgentSessions(() => [{
      ...session,
      apiHistory: turn.nextApiHistory,
      messages: [{ role: 'assistant', id: 'assistant', content: '', createdAt: session.createdAt, toolTraces: turn.toolTraces }],
    }], storage));
    return { session: loadAgentSessions(storage)[0], raw: saved };
  }

  function mockProvider(t: TestContext, handle: (messages: AgentApiMessage[], model: string, url: string) => Response) {
    return t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      const { messages, model } = JSON.parse(String(init.body));
      assert.ok(messages.every((message: object) => !Object.hasOwn(message, 'providerOrigin')));
      return handle(messages, model, url);
    });
  }

  function assistantCalls(messages: AgentApiMessage[]): AgentToolCall[] {
    return messages.flatMap((message) => message.role === 'assistant' ? message.tool_calls ?? [] : []);
  }

  test('Gemini SSE dispatches signed tool calls before stop and rejects a genuinely empty stop', async (t) => {
    const signed = { ...call('clock'), extra_content: { google: { thought_signature: 'CiQARQ==/+_' } } };
    let round = 0;
    const fetchMock = mockProvider(t, (messages) => {
      switch (++round) {
        case 1: return finishedSse('stop', { tool_calls: [signed] }, {});
        case 2:
          assert.deepEqual(assistantCalls(messages), [signed]);
          assert.deepEqual(messages.filter(({ role }) => role === 'tool').map(({ tool_call_id }) => tool_call_id), [signed.id]);
          return finishedSse('stop', { content: '已确认当前时间。' });
        case 3: return finishedSse('stop', {});
        default: return finishedSse('stop', {
          content: '先确认时间。',
          tool_calls: [{ ...signed, function: { ...signed.function, arguments: '{' } }],
        });
      }
    });

    const turn = await run(gemini);
    assert.equal(turn.finalContent, '已确认当前时间。');
    assert.equal(turn.errorMessage, undefined);
    assert.deepEqual(turn.toolTraces.map(({ id, status, extra_content }) => ({ id, status, extra_content })),
      [{ id: signed.id, status: 'success', extra_content: signed.extra_content }]);
    assert.deepEqual(assistantCalls(turn.nextApiHistory), [signed]);

    const empty = await run(gemini);
    assert.equal(empty.finishReason, 'stop');
    assert.equal(empty.finalContent, '');
    assert.match(empty.errorMessage ?? '', /未返回最终回复正文/);
    assert.deepEqual(empty.toolTraces, []);
    assert.deepEqual(empty.nextApiHistory, []);

    const invalid = await run(gemini);
    assert.match(invalid.errorMessage ?? '', /工具调用不完整/);
    assert.deepEqual(invalid.toolTraces, []);
    assert.deepEqual(invalid.nextApiHistory, []);
    assert.equal(fetchMock.mock.callCount(), 4);
  });

  test('Gemini SSE assembles parallel indexless calls by ID and keeps their signatures distinct', async (t) => {
    const clock = { ...call('clock'), extra_content: { google: { thought_signature: 'clock-signature' } } };
    const catalog = { ...call('catalog', 'list_methods', { category: 'divination' }),
      extra_content: { google: { thought_signature: 'catalog-signature' } } };
    let round = 0;
    const fetchMock = mockProvider(t, (messages) => {
      if (++round === 1) return sse(
        { tool_calls: [clock] },
        { tool_calls: [catalog] },
        { tool_calls: [{ id: clock.id, extra_content: clock.extra_content }] },
      );
      assert.deepEqual(assistantCalls(messages), [clock, catalog]);
      assert.deepEqual(messages.filter(({ role }) => role === 'tool').map(({ tool_call_id }) => tool_call_id),
        [clock.id, catalog.id]);
      return completion({ content: '已取得两个工具的结果。' });
    });
    const turn = await run(gemini);
    assert.equal(fetchMock.mock.callCount(), 2);
    assert.equal(turn.errorMessage, undefined);
    assert.deepEqual(turn.toolTraces.map(({ id, status, extra_content }) => ({ id, status, extra_content })),
      [clock, catalog].map(({ id, extra_content }) => ({ id, status: 'success', extra_content })));
  });

  test('Gemini SSE merges an indexless fragment into the indexed call with the same ID', async (t) => {
    const clock = { ...call('clock'), extra_content: { google: { thought_signature: 'clock-signature' } } };
    const catalog = { ...call('catalog', 'list_methods', { category: 'divination' }),
      extra_content: { google: { thought_signature: 'catalog-signature' } } };
    let round = 0;
    mockProvider(t, (messages) => {
      if (++round === 1) return finishedSse('stop',
        { tool_calls: [{ index: 0, id: clock.id, type: clock.type, function: { name: clock.function.name, arguments: '{' } }] },
        { tool_calls: [catalog] },
        { tool_calls: [{ id: clock.id, function: { arguments: '}' }, extra_content: clock.extra_content }] },
      );
      assert.deepEqual(assistantCalls(messages), [clock, catalog]);
      assert.deepEqual(messages.filter(({ role }) => role === 'tool').map(({ tool_call_id }) => tool_call_id),
        [clock.id, catalog.id]);
      return completion({ content: '两项工具均已执行。' });
    });
    const turn = await run(gemini);
    assert.equal(round, 2);
    assert.equal(turn.errorMessage, undefined);
    assert.deepEqual(assistantCalls(turn.nextApiHistory), [clock, catalog]);
    assert.deepEqual(turn.toolTraces.map(({ id, status, extra_content }) => ({ id, status, extra_content })),
      [clock, catalog].map(({ id, extra_content }) => ({ id, status: 'success', extra_content })));
  });

  test('Gemini SSE assigns a later index to the call with the same ID and replays it once', async (t) => {
    const signature = { google: { thought_signature: 'clock-signature' } };
    const fields = { google: { fields: ['clock'] } };
    const clock = { ...call('clock'), extra_content: { google: { ...signature.google, ...fields.google } } };
    const catalog = call('catalog', 'list_methods', { category: 'divination' });
    const answer = '两项工具均已执行。';
    const fetchMock = mockProvider(t, (messages) => {
      if (!assistantCalls(messages).length) return finishedSse('stop',
        { tool_calls: [{ ...clock, function: { ...clock.function, arguments: '{' }, extra_content: signature }] },
        { tool_calls: [{ ...catalog, index: 1 }] },
        { tool_calls: [{ index: 0, id: clock.id, function: { arguments: '}' } }] },
        { tool_calls: [{ index: 0, extra_content: fields }] },
      );
      assert.deepEqual(assistantCalls(messages), [clock, catalog]);
      assert.deepEqual(messages.filter(({ role }) => role === 'tool').map(({ tool_call_id }) => tool_call_id),
        [clock.id, catalog.id]);
      return completion({ content: answer });
    });

    const turn = await run(gemini);
    assert.equal(turn.errorMessage, undefined);
    assert.equal(turn.finalContent, answer);
    assert.deepEqual(turn.toolTraces.map(({ id, status }) => ({ id, status })),
      [clock, catalog].map(({ id }) => ({ id, status: 'success' })));
    const { session } = saveAndReload(turn);
    assert.deepEqual(assistantCalls(session.apiHistory), [clock, catalog]);
    assert.equal((await run(gemini, session.apiHistory)).finalContent, answer);
    assert.equal(fetchMock.mock.callCount(), 3);
  });

  test('Gemini SSE coalesces an occupied index when its ID arrives late', async (t) => {
    const clock = call('clock');
    clock.function.arguments = '{ }';
    const answer = '已确认当前时间。';
    let round = 0;
    mockProvider(t, (messages) => {
      if (++round === 1) return sse(
        { tool_calls: [{ id: clock.id, type: clock.type, function: { name: clock.function.name, arguments: '{' } }] },
        { tool_calls: [{ index: 0, function: { arguments: ' ' } }] },
        { tool_calls: [{ index: 0, id: clock.id, function: { arguments: '}' } }] },
      );
      assert.deepEqual(assistantCalls(messages), [clock]);
      assert.deepEqual(messages.filter(({ role }) => role === 'tool').map(({ tool_call_id }) => tool_call_id), [clock.id]);
      return completion({ content: answer });
    });

    const turn = await run(gemini);
    assert.equal(turn.errorMessage, undefined);
    assert.equal(turn.finalContent, answer);
    assert.equal(round, 2);
    assert.deepEqual(assistantCalls(turn.nextApiHistory), [clock]);
  });

  test('OpenAI SSE accepts null continuation fields and still rejects invalid overrides', async (t) => {
    const clock = call('clock');
    const start = { ...clock, index: 0, function: { ...clock.function, arguments: '{' } };
    const continuation = { index: 0, id: null, type: null, function: { name: null, arguments: '}' } };
    const cases = [
      ['null continuation fields', continuation, clock.id],
      ['non-string ID', { ...continuation, id: 42 }, ''],
      ['conflicting ID', { ...continuation, id: 'other' }, ''],
      ['invalid type', { ...continuation, type: 'other' }, ''],
      ['non-string name', { ...continuation, function: { name: false, arguments: '}' } }, ''],
    ] as const;

    for (const [label, delta, id] of cases) {
      await t.test(label, async () => {
        const result = await streamAgentCompletion(plain, [{ role: 'user', content: followup }], [], {}, undefined,
          async () => sse({ tool_calls: [start] }, { tool_calls: [delta] }));
        assert.equal(result.finishReason, 'tool_calls');
        assert.deepEqual(result.toolCalls, [{ ...clock, id }]);
      });
    }
  });

  test('OpenAI SSE reconciles four provisional indexes into a five-call batch', async () => {
    const calls = Array.from({ length: 5 }, (_, index) => call(`clock-${index}`));
    const indexed = calls.slice(0, 4);
    const result = await streamAgentCompletion(plain, [{ role: 'user', content: followup }], [], {}, undefined, async () => sse(
      { tool_calls: calls.map((entry) => ({ ...entry, function: { ...entry.function, arguments: '{' } })) },
      { tool_calls: indexed.map((_, index) => ({ index, function: { arguments: ' ' } })) },
      { tool_calls: [...indexed.map(({ id }, index) => ({ index, id, function: { arguments: '}' } })),
        { id: calls[4].id, function: { arguments: '}' } }] },
    ));
    assert.equal(result.finishReason, 'tool_calls');
    assert.deepEqual(result.toolCalls, calls.map((entry, index) => ({ ...entry,
      function: { ...entry.function, arguments: index < indexed.length ? '{ }' : '{}' },
    })));
  });

  test('OpenAI SSE rejects nine tool calls across frames', async (t) => {
    const calls = Array.from({ length: 9 }, (_, index) => call(`clock-${index}`));
    const indexed = calls.map((entry, index) => ({ ...entry, index }));
    const anonymous = indexed.map(({ index, function: fn }) => ({ index, function: fn }));
    const cases = [
      ['nine indexless IDs', calls.slice(0, 8), calls.slice(8), ''],
      ['nine anonymous indexes', anonymous.slice(0, 8), anonymous.slice(8), ''],
      ['nine identified calls in a mixed batch', calls.slice(0, 5), indexed.slice(5), ''],
      ['nine slots remaining after the stream ends', calls.slice(0, 5), anonymous.slice(5), '已收到部分正文。'],
    ] as const;

    for (const [label, first, second, content] of cases) {
      await t.test(label, async () => {
        const result = await streamAgentCompletion(plain, [{ role: 'user', content: followup }], [], {}, undefined, async () => sse(
          { tool_calls: first }, { tool_calls: second }, { content: '已收到部分正文。' },
        ));
        assert.deepEqual(result, { content, finishReason: 'tool_call_limit', toolCalls: [] });
      });
    }
  });

  test('Gemini SSE merges interleaved names, arguments and metadata and retains invalid fragments', async () => {
    for (const type of ['function', 'invalid']) {
      const result = await streamAgentCompletion(gemini, [{ role: 'user', content: followup }], [], {}, undefined, async () => sse(
        { tool_calls: [{ id: 'clock', function: { name: 'get_', arguments: '{' } }] },
        { tool_calls: [{ index: 0, type, function: { name: 'current_', arguments: ' ' },
          extra_content: { google: { thought_signature: 'early', fields: ['clock'] } } }] },
        { tool_calls: [{ id: 'clock', function: { name: 'time', arguments: '\t' },
          extra_content: { google: { thought_signature: 'late' } } }] },
        { tool_calls: [{ index: 0, id: 'clock', function: { arguments: '}' } }] },
      ));
      assert.deepEqual(result.toolCalls, [{
        id: type === 'function' ? 'clock' : '',
        type: 'function',
        function: { name: 'get_current_time', arguments: '{ \t}' },
        extra_content: { google: { thought_signature: 'late', fields: ['clock'] } },
      }]);
    }
  });

  test('Gemini SSE keeps the signed first call when a later call gains an index', async (t) => {
    const clock = { ...call('clock'), extra_content: { google: { thought_signature: 'clock-signature' } } };
    const catalog = call('catalog', 'list_methods');
    const partialCatalog = { ...catalog, function: { ...catalog.function, arguments: '{' } };
    const cases = [
      ['catalog gains index 1', [
        { tool_calls: [clock, partialCatalog] },
        { tool_calls: [{ index: 1, id: catalog.id, function: { arguments: '}' } }] },
      ]],
      ['catalog gains index 0', [
        { tool_calls: [clock, partialCatalog] },
        { tool_calls: [{ index: 0, id: catalog.id, function: { arguments: '}' } }] },
      ]],
      ['both calls later gain indexes in reverse order', [
        { tool_calls: [clock, partialCatalog] },
        { tool_calls: [{ index: 0, id: catalog.id, function: { arguments: '}' } }] },
        { tool_calls: [{ index: 1, id: clock.id }] },
      ]],
      ['both calls start indexed and arrive out of order', [
        { tool_calls: [{ ...catalog, index: 1 }] },
        { tool_calls: [{ ...clock, index: 0 }] },
      ]],
    ] as const;

    for (const [label, frames] of cases) {
      await t.test(label, async (child) => {
        let round = 0;
        mockProvider(child, (messages) => {
          if (++round === 1) return sse(...frames);
          assert.deepEqual(assistantCalls(messages), [clock, catalog]);
          assert.deepEqual(messages.filter(({ role }) => role === 'tool').map(({ tool_call_id }) => tool_call_id),
            [clock.id, catalog.id]);
          return completion({ content: '两项工具均已执行。' });
        });

        const turn = await run(gemini);
        assert.equal(turn.errorMessage, undefined);
        assert.equal(round, 2);
        assert.deepEqual(assistantCalls(turn.nextApiHistory), [clock, catalog]);
        assert.deepEqual(turn.toolTraces.map(({ id, status }) => ({ id, status })),
          [clock, catalog].map(({ id }) => ({ id, status: 'success' })));
      });
    }
  });

  test('Gemini SSE only accepts anonymous continuation with a sole indexless slot', async (t) => {
    const indexed = call('indexed');
    const clock = { ...call('indexless'), extra_content: { google: { thought_signature: 'indexless-signature' } } };
    const indexedDelta = { ...indexed, index: 0 };
    let response = sse(
      { tool_calls: [indexedDelta, { ...clock, extra_content: undefined, function: { ...clock.function, arguments: '{' } }] },
      { tool_calls: [{ id: '', function: { arguments: '}' } }] },
      { tool_calls: [{ extra_content: clock.extra_content }] },
    );
    const fetchMock = mockProvider(t, (messages) => {
      if (assistantCalls(messages).length) {
        assert.deepEqual(assistantCalls(messages), [indexed, clock]);
        return completion({ content: '已确认。' });
      }
      return response;
    });
    assert.equal((await run(gemini)).errorMessage, undefined);

    for (const calls of [[indexedDelta], [clock, call('other')]]) {
      const before = fetchMock.mock.callCount();
      response = sse({ tool_calls: calls }, { tool_calls: [{ function: { arguments: '' } }] });
      const turn = await run(gemini);
      assert.match(turn.errorMessage ?? '', /工具调用不完整/);
      assert.deepEqual(turn.toolTraces, []);
      assert.equal(fetchMock.mock.callCount() - before, 1);
    }
  });

  test('Agent reports a missing SSE finish reason after DONE or EOF, including final synthesis', async (t) => {
    const partial = '未完成的部分正文';
    const prior: AgentHistoryMessage[] = [
      { role: 'user', content: '上一轮提问' }, { role: 'assistant', content: '上一轮回复' },
    ];
    for (const done of [true, false]) {
      for (const toolRounds of [0, 8]) {
        await t.test(`${done ? 'DONE' : 'EOF'} after ${toolRounds} tool rounds`, async (child) => {
          let round = 0;
          child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
            const { tools } = JSON.parse(String(init.body));
            assert.equal(Array.isArray(tools), toolRounds === 0 || round < toolRounds);
            if (round++ < toolRounds) return completion({ tool_calls: [call(`clock-${round}`)] }, 'tool_calls');
            return chatSse(null, done, { content: partial });
          });
          const turn = await run(plain, prior);
          assert.equal(round, toolRounds + 1);
          assert.equal(turn.finishReason, 'missing_finish_reason');
          assert.equal(turn.finalContent, partial);
          assert.match(turn.errorMessage ?? '', /中断/);
          assert.deepEqual(turn.toolTraces.map(({ status }) => status), Array(toolRounds).fill('success'));
          assert.deepEqual(turn.nextApiHistory, prior);
        });
      }
    }
  });

  test('plain chat reports a missing finish reason when DONE follows partial text', async () => {
    const partial = '未完成的部分正文';
    const result = await streamChat(plain, [{ role: 'user', content: followup }], () => {}, undefined,
      async () => finishedSse(null, { content: partial }));
    assert.deepEqual(result, { content: partial, finishReason: 'missing_finish_reason' });
  });

  test('DeepSeek keeps length-limited replies in replay history and discards interrupted turns', async (t) => {
    const partial = '已收到的部分正文';
    const reasoning = '已收到的部分推理';
    const prior: AgentHistoryMessage[] = [
      { role: 'user', content: '上一轮提问' }, { role: 'assistant', content: '上一轮回复' },
    ];
    for (const [reason, error] of [
      ['insufficient_system_resource', /中断/], ['aborted', /中断/], ['pause_turn', /中断/],
      ['missing_finish_reason', /中断/], ['error', /中断/], ['unknown_finish_reason', /中断/],
      ['length', /长度/], ['content_filter', /审核/],
    ] as const) {
      for (const toolRounds of [0, 8]) {
        await t.test(`${reason} after ${toolRounds} tool rounds`, async (child) => {
          let rounds = 0;
          mockProvider(child, () => {
            if (rounds++ < toolRounds) return completion({
              reasoning_content: '先检查时间。',
              tool_calls: [call(`clock-${rounds}`)],
            }, 'tool_calls');
            return finishedSse(reason, { content: partial, reasoning_content: reasoning }, { tool_calls: [call('interrupted')] }, {});
          });
          const turn = await run(deepseek, prior);
          assert.equal(rounds, toolRounds + 1);
          assert.equal(turn.finishReason, reason);
          assert.equal(turn.finalContent, partial);
          assert.match(turn.errorMessage ?? '', error);
          assert.equal(turn.toolTraces.length, toolRounds);
          if (reason === 'length') {
            assert.deepEqual(turn.nextApiHistory.slice(0, prior.length), prior);
            assert.deepEqual(turn.nextApiHistory.at(-1), { role: 'assistant', content: partial, reasoning_content: reasoning });
            assert.equal(turn.nextApiHistory.filter(({ role }) => role === 'tool').length, toolRounds);
            assert.deepEqual(assistantCalls(turn.nextApiHistory).map(({ id }) => id),
              Array.from({ length: toolRounds }, (_, index) => `clock-${index + 1}`));
          } else {
            assert.deepEqual(turn.nextApiHistory, prior);
          }
        });
      }
    }
  });

  for (const format of ['SSE', 'JSON']) {
    test(`Gemini ${format} round-trips thought signatures and only replays them to the originating endpoint and model`, async (t) => {
      const signature = 'CiQARQ==/+_';
      const extra = { google: { thought_signature: signature, fields: [null, false, 7, { note: ' 保留 ' }] }, proxy: { version: 2 } };
      const signed = { ...call('clock'), extra_content: extra };
      const unsigned = call('clock-parallel');
      const signedRequest = (messages: AgentApiMessage[]) => {
        assert.deepEqual(assistantCalls(messages), [signed, unsigned]);
        assert.deepEqual(messages.filter((message) => message.role === 'tool').map(({ tool_call_id }) => tool_call_id),
          [signed.id, unsigned.id]);
      };
      const sameEndpoint = 'https://gemini.example/v1/openai/chat/completions';
      let round = 0;
      const fetchMock = mockProvider(t, (messages, model, url) => {
        if (++round === 1) {
          if (format === 'JSON') return completion({ tool_calls: [signed, unsigned] }, 'tool_calls');
          return sse(
            { tool_calls: [{ ...signed, index: 0, function: { name: signed.function.name, arguments: '{' },
              extra_content: { google: { thought_signature: signature } } }, { ...unsigned, index: 1 }] },
            { tool_calls: [{ index: 0, extra_content: { google: { fields: extra.google.fields }, proxy: extra.proxy } }] },
            { tool_calls: [{ index: 0, function: { arguments: '}' }, extra_content: { google: { thought_signature: signature } } }] },
          );
        }
        if (url === sameEndpoint && model === gemini.model) signedRequest(messages);
        else {
          assert.deepEqual(assistantCalls(messages), [call(signed.id), unsigned]);
          assert.equal(messages.filter((message) => message.role === 'tool').length, 2);
          assert.ok(!JSON.stringify(messages).includes(signature));
        }
        return completion({ content: '已收到工具结果。' });
      });

      const first = await run(gemini);
      assert.equal(first.finalContent, '已收到工具结果。');
      assert.equal(fetchMock.mock.callCount(), 2);
      const { session, raw } = saveAndReload(first);
      const history = session.apiHistory;
      const original = structuredClone(history);
      assert.deepEqual(assistantCalls(history), [signed, unsigned]);
      assert.deepEqual(session.messages[0].toolTraces?.map(({ extra_content }) => extra_content), [extra, undefined]);
      assert.deepEqual(history[0].role === 'user' && history[0].providerOrigin,
        { baseUrl: gemini.baseUrl.slice(0, -1), model: gemini.model });
      assert.ok(!raw.includes(gemini.apiKey));

      for (const config of [plain, { ...gemini, model: 'gemini-3-flash' }, { ...gemini, baseUrl: 'https://gemini.example/other' },
        { ...gemini, baseUrl: 'https://GEMINI.example:443/v1/openai', model: ` ${gemini.model} ` }]) {
        assert.equal((await run(config, history)).finalContent, '已收到工具结果。');
      }
      assert.equal(fetchMock.mock.callCount(), 6);
      assert.deepEqual(history, original);
    });
  }

  function acceptsThinkingHistory(messages: AgentApiMessage[]) {
    const pending = new Set<string>();
    for (const message of messages) {
      if (message.role === 'tool') {
        if (!pending.delete(message.tool_call_id)) return false;
      } else {
        if (pending.size > 0) return false;
        if (message.role === 'assistant') {
          if (typeof message.reasoning_content !== 'string') return false;
          for (const { id } of message.tool_calls ?? []) pending.add(id);
        }
      }
    }
    return pending.size === 0 && messages.at(-1)?.role !== 'assistant';
  }

  test('switching a text-only conversation to DeepSeek supplies empty reasoning without modifying stored history', async (t) => {
    const answer = '上一轮的非思考模型回复。';
    const continued = '已继续回答。';
    let round = 0;
    mockProvider(t, (messages, model) => {
      if (++round === 1) return completion({ content: answer });
      const assistants = messages.filter(({ role }) => role === 'assistant');
      if (model === deepseek.model) {
        if (!acceptsThinkingHistory(messages)) return new Response(null, { status: 400 });
        assert.deepEqual(assistants, [{ role: 'assistant', content: answer, reasoning_content: '' }]);
      } else {
        assert.deepEqual(assistants, [{ role: 'assistant', content: answer }]);
      }
      return completion({ content: continued });
    });

    const { session: { apiHistory } } = saveAndReload(await run(plain));
    const original = structuredClone(apiHistory);
    assert.deepEqual(apiHistory.filter(({ role }) => role === 'assistant'), [{ role: 'assistant', content: answer }]);
    assert.equal((await run(deepseek, apiHistory)).finalContent, continued);
    assert.equal((await run(plain, apiHistory)).finalContent, continued);
    assert.deepEqual(apiHistory, original);
    assert.equal(round, 3);
  });

  test('DeepSeek V4 Pro replays authorized foreign tool facts as text and round-trips same-origin native reasoning', async (t) => {
    const priorCalls = [call('prior-schema', 'get_method_schema', { method: 'tarot' }), call('prior-clock')];
    const native = call('native-clock');
    const chatAnswer = '上一轮使用塔罗。';
    const preamble = '先查询可用的输入项。';
    const nativeReasoning = ' 深度复核原生推理。\n';
    const finalReasoning = '原生结论依据。';
    const nativeAnswer = '整理好了。';
    const nativeMessage: AssistantMessage = { role: 'assistant', content: null, reasoning_content: nativeReasoning, tool_calls: [native] };
    let round = 0;
    const fetchMock = mockProvider(t, (messages, model, url) => {
      if (++round === 1) return completion({ content: preamble, tool_calls: priorCalls }, 'tool_calls');
      if (round === 2) return completion({ content: chatAnswer });
      assert.equal(model, deepseek.model);
      if (!acceptsThinkingHistory(messages)) return new Response(null, { status: 400 });
      const text = messages.filter((message) => message.role === 'assistant').map(({ content }) => content).join('\n');
      for (const expected of [preamble, chatAnswer, 'get_method_schema', 'get_current_time', '"method":"tarot"']) {
        assert.ok(text.includes(expected), expected);
      }
      assert.equal(messages[1].content, followup);
      assert.ok(!JSON.stringify(messages).includes('prior-schema'));
      if (round === 3) {
        assert.deepEqual(assistantCalls(messages), []);
        assert.ok(messages.filter(({ role }) => role === 'assistant').every(({ reasoning_content }) => reasoning_content === ''));
        return sse({ reasoning_content: nativeReasoning }, { tool_calls: [{ ...native, index: 0 }] });
      }
      if (url === 'https://another-reasoner.example/v1/chat/completions') {
        assert.deepEqual(assistantCalls(messages), []);
        assert.ok(messages.filter(({ role }) => role === 'assistant').every(({ reasoning_content }) => reasoning_content === ''));
        assert.ok(text.includes(nativeAnswer));
        return completion({ content: '切换后继续。' });
      }
      assert.deepEqual(messages.find((message) => message.role === 'assistant' && message.tool_calls?.length), nativeMessage);
      assert.deepEqual(messages.filter((message) => message.role === 'tool').map(({ tool_call_id }) => tool_call_id), [native.id]);
      if (round === 4) return completion({ content: nativeAnswer, reasoning_content: finalReasoning });
      assert.ok(messages.some((message) => message.role === 'assistant' &&
        message.content === nativeAnswer && message.reasoning_content === finalReasoning));
      return completion({ content: '已继续。' });
    });

    const originalTurn = await run(plain);
    assert.equal(originalTurn.finalContent, `${preamble}\n\n${chatAnswer}`);
    const { session: originalSession } = saveAndReload(originalTurn);
    assert.equal(Object.hasOwn(originalSession.apiHistory[0], 'providerOrigin'), false);
    const thinkingTurn = await run(deepseek, originalSession.apiHistory);
    assert.equal(thinkingTurn.finalContent, nativeAnswer);
    assert.equal(thinkingTurn.finalReasoning, nativeReasoning + finalReasoning);

    const { session: saved } = saveAndReload(thinkingTurn);
    const original = structuredClone(saved.apiHistory);
    assert.deepEqual(assistantCalls(saved.apiHistory), [...priorCalls, native]);
    assert.equal((await run({ ...deepseek, baseUrl: 'https://another-reasoner.example/v1' }, saved.apiHistory)).finalContent, '切换后继续。');
    assert.equal((await run(deepseek, saved.apiHistory)).finalContent, '已继续。');
    assert.equal(fetchMock.mock.callCount(), 6);
    assert.deepEqual(saved.apiHistory, original);
  });

  test('DeepSeek falls back to visible tool context when a same-origin call arrives without native reasoning', async (t) => {
    let round = 0;
    mockProvider(t, (messages) => {
      if (!acceptsThinkingHistory(messages)) return new Response(null, { status: 400 });
      if (++round === 1) return completion({ tool_calls: [call('clock')] }, 'tool_calls');
      assert.deepEqual(assistantCalls(messages), []);
      assert.ok(messages.every((message) => message.role !== 'tool'));
      assert.ok(messages.some((message) => message.role === 'assistant' && message.content?.includes('get_current_time')));
      if (round === 2) return completion({ content: '已查询。', reasoning_content: '原生结论依据。' });
      return completion({ content: '已继续。' });
    });

    const { session } = saveAndReload(await run(deepseek));
    assert.equal(session.apiHistory[0].role === 'user' && session.apiHistory[0].providerOrigin?.model, deepseek.model);
    assert.equal((await run(deepseek, session.apiHistory)).finalContent, '已继续。');
    assert.equal(round, 3);
  });

  test('DeepSeek flattens detached tool groups after stripping case facts, native reasoning, and opaque metadata', async (t) => {
    const record = createDefaultPersonalCase({ id: 'private-id', name: '私有档案姓名', birthPlace: '私有出生地' });
    const signature = 'private-thought-signature';
    const profileCall = {
      ...call('private-call', 'list_personal_cases'),
      extra_content: { google: { thought_signature: signature } },
    };
    let round = 0;
    mockProvider(t, (messages) => {
      if (!acceptsThinkingHistory(messages)) return new Response(null, { status: 400 });
      if (++round === 1) return completion({
        content: record.name, reasoning_content: record.birthPlace, tool_calls: [profileCall],
      }, 'tool_calls');
      const serialized = JSON.stringify(messages);
      if (round === 2) {
        assert.ok(serialized.includes(record.name));
        return completion({ content: record.name });
      }
      for (const secret of [record.id, record.name, record.birthPlace, signature, profileCall.id]) {
        assert.ok(!serialized.includes(secret), secret);
      }
      assert.ok(serialized.includes('该档案已从当前对话解绑'));
      assert.deepEqual(assistantCalls(messages), []);
      assert.ok(messages.every((message) => message.role !== 'tool'));
      return completion({ content: '已继续。' });
    });

    const { session } = saveAndReload(await run(deepseek, [], record));
    assert.equal((await run(deepseek, session.apiHistory)).finalContent, '已继续。');
    assert.equal(round, 3);
  });

  test('storage omits invalid or oversized metadata and rejects credential-bearing provenance', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.link = cyclic;
    const tooDeep = Array.from({ length: 30 }).reduce<unknown>((nested) => [nested], 'signature');
    const malformed = [[], { google: { value: Infinity } }, { google: { value: undefined } }, { cyclic },
      { tooDeep }, { google: { thought_signature: '签'.repeat(100_000) } }];
    const toolCalls = malformed.map((extra, index) => ({ ...call(`clock-${index}`), extra_content: extra as Record<string, unknown> }));
    const { session } = saveAndReload({
      nextApiHistory: [
        { role: 'user', content: followup, providerOrigin: { model: 'gemini-3-pro', baseUrl: 'https://user:secret@gemini.example/v1' } },
        { role: 'assistant', content: null, tool_calls: toolCalls },
        ...toolCalls.map(({ id }) => ({ role: 'tool' as const, tool_call_id: id, content: '{}' })),
      ],
      toolTraces: toolCalls.map(({ id, extra_content }) => ({
        id, name: 'get_current_time', argsText: '{}', status: 'success', label: '时刻', extra_content,
      })),
    });
    assert.deepEqual(session.apiHistory[0], { role: 'user', content: followup });
    assert.equal(assistantCalls(session.apiHistory).length, malformed.length);
    assert.ok(assistantCalls(session.apiHistory).every((item) => !Object.hasOwn(item, 'extra_content')));
    assert.ok(session.messages[0].toolTraces?.every((item) => !Object.hasOwn(item, 'extra_content')));
  });
});

describe("ai report rendering", () => {
  class MockText {
    nodeType = 3;
    constructor(public textContent: string) {}
  }

  class MockFragment {
    children: Array<MockElement | MockText> = [];
    append(...nodes: Array<MockElement | MockText>) {
      this.children.push(...nodes);
    }
  }

  class MockElement {
    nodeType = 1;
    tagName: string;
    className = '';
    children: Array<MockElement | MockText> = [];
    attributes = new Map<string, string>();
    dataset: Record<string, string> = new Proxy({}, {
      set: (target, prop: string, val: string) => {
        target[prop] = String(val);
        const attr = `data-${prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
        this.attributes.set(attr, String(val));
        return true;
      },
    });
    ownerDocument: { createDocumentFragment(): MockFragment };

    constructor(tag: string, ownerDoc: { createDocumentFragment(): MockFragment }) {
      this.tagName = tag.toUpperCase();
      this.ownerDocument = ownerDoc;
    }

    get textContent(): string {
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(value: string) {
      this.children = value ? [new MockText(value)] : [];
    }
    get lastElementChild(): MockElement | null {
      for (let i = this.children.length - 1; i >= 0; i--) {
        if (this.children[i] instanceof MockElement) return this.children[i] as MockElement;
      }
      return null;
    }
    append(...nodes: Array<MockElement | MockText>) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes: Array<MockElement | MockText | MockFragment>) {
      this.children = [];
      for (const node of nodes) {
        if (node instanceof MockFragment) this.children.push(...node.children);
        else this.children.push(node);
      }
    }
    setAttribute(name: string, value: string) {
      this.attributes.set(name, value);
    }
  }

  function createMockDocument() {
    const doc = {
      createElement(tag: string) {
        return new MockElement(tag, doc);
      },
      createTextNode(text: string) {
        return new MockText(text);
      },
      createDocumentFragment() {
        return new MockFragment();
      },
    };
    return doc;
  }

  function installMockDom(t: TestContext) {
    const doc = createMockDocument();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = doc;
    t.after(() => {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    });
    return doc;
  }

  function collectTags(node: MockElement): string[] {
    const tags: string[] = [];
    for (const child of node.children) {
      if (child instanceof MockElement) tags.push(child.tagName, ...collectTags(child));
    }
    return tags;
  }

  describe('AI 流式报告排版与目录提取', () => {
    it('AiMessageList 保持无顶层 Hook 直接可调，区分首轮报告与后续追问区', () => {
      const directTree = AiMessageList({
        messages: [{ role: 'user', content: '原始提示词', displayContent: '今年事业怎么走？' }],
        variant: 'result',
      });
      assert.ok(directTree);

      const html = renderToStaticMarkup(
        React.createElement(AiMessageList, {
          variant: 'result',
          messages: [
            { role: 'user', content: '原始提示词', displayContent: '今年事业怎么走？' },
            { role: 'assistant', content: '> 今年事业整体稳中有进，重点把握秋分前后节奏。\n\n## 核心判断\n今年**稳中有进**。\n\n## 行动建议\n- 先稳主业' },
            { role: 'user', content: '几月份适合变动？' },
            { role: 'assistant', content: '农历八月前后机会较明显。' },
          ],
        }),
      );

      assert.match(html, /ai-message-user/);
      assert.match(html, /ai-report-article/);
      assert.match(html, /ai-report-header/);
      assert.match(html, /解读报告/);
      assert.match(html, /ai-report-toc/);
      assert.match(html, /ai-report-summary/);
      assert.match(html, /ai-report-section-card/);
      assert.match(html, /data-report-section="0"/);
      assert.match(html, />01<\/span>/);
      assert.match(html, />02<\/span>/);
      assert.match(html, /ai-report-body/);
      assert.match(html, /ai-followup-divider/);
      assert.match(html, /追问/);
      assert.match(html, /ai-followup-body/);
      assert.match(html, /复制回复/);
    });

    it('chartPromptMessages 统一在 system 注入轻量在线报告排版约定', () => {
      const bare = chartPromptMessages('仅盘面事实');
      assert.equal(bare[0]?.role, 'system');
      assert.equal(bare[0]?.content, ONLINE_REPORT_FORMAT_RULE);
      assert.equal(bare[1]?.role, 'user');
    });

    it('AgentMarkdown 流式阶段实时输出结构化 DOM，并正确提取顶层章节目录', async (t) => {
      const doc = installMockDom(t);
      const runner = createHookRunner();
      t.after(() => runner.dispose());

      const host = doc.createElement('div');
      let latestSections: ReadonlyArray<MarkdownSectionHeading> = [];

      const renderAgentMd = (AgentMarkdown as unknown as { type: (props: Parameters<typeof AgentMarkdown>[0]) => ReactElement<{ className?: string }> }).type;
      const streamEl = runner.render(() => renderAgentMd({
        content: '',
        streaming: true,
        onSectionsChange: (sections) => { latestSections = sections; },
      })) as ReactElement<{ className?: string }>;

      assert.match(streamEl.props.className ?? '', /is-streaming-md/);
      const divRef = (streamEl as unknown as { ref?: (node: unknown) => void }).ref;
      assert.equal(typeof divRef, 'function');
      divRef!(host as unknown as HTMLDivElement);

      const chunk1 = '## 局势总断\n**核心结论**：宜守不宜躁。\n- 关键一：稳住节奏\n\n## 应期判断\n> 留意秋分前后。\n\n```md\n## 代码块内假标题\n```';
      runner.render(() => renderAgentMd({
        content: chunk1,
        streaming: true,
        onSectionsChange: (sections) => { latestSections = sections; },
      }));

      const tags = collectTags(host);
      assert.ok(tags.includes('H2'), '流式阶段应直接渲染 h2');
      assert.ok(tags.includes('STRONG'), '流式阶段应直接渲染加粗');
      assert.ok(tags.includes('UL'), '流式阶段应直接渲染列表');
      assert.ok(tags.includes('PRE'), '流式阶段应直接渲染代码块');
      assert.doesNotMatch(host.textContent, /\*\*|##\s*局势总断|##\s*应期判断/);

      assert.deepEqual(latestSections, [
        { index: 0, level: 2, text: '局势总断' },
        { index: 1, level: 2, text: '应期判断' },
      ]);
      assert.equal(host.children[0] instanceof MockElement ? host.children[0].dataset.reportSection : undefined, '0');

      // 验证 75ms 节流窗内新到达的流式增量会在尾随定时器后自动刷新
      const chunk2 = `${chunk1}\n\n## 应对策略\n- 稳扎稳打`;
      runner.render(() => renderAgentMd({
        content: chunk2,
        streaming: true,
        onSectionsChange: (sections) => { latestSections = sections; },
      }));
      await new Promise((resolve) => setTimeout(resolve, 95));
      assert.equal(latestSections.length, 3);
      assert.equal(latestSections[2]?.text, '应对策略');
    });

    it('AgentMarkdown 4-backtick 外层围栏内含 3-backtick 与空行时不误拆，超过 64 KiB 时流式回退完整截断预算', async (t) => {
      const doc = installMockDom(t);
      const runner = createHookRunner();
      t.after(() => runner.dispose());
      const host = doc.createElement('div');
      const renderAgentMd = (AgentMarkdown as unknown as { type: (props: Parameters<typeof AgentMarkdown>[0]) => ReactElement }).type;

      const mount = runner.render(() => renderAgentMd({ content: '', streaming: true })) as ReactElement;
      (mount as unknown as { ref?: (node: unknown) => void }).ref!(host as unknown as HTMLDivElement);

      const nestedFence = '````markdown\n```js\nconst a = 1;\n\nconst b = 2;\n```\n````\n\n结尾段落';
      runner.render(() => renderAgentMd({ content: nestedFence, streaming: true }));
      const tags = collectTags(host);
      assert.equal(tags.filter((tag) => tag === 'PRE').length, 1, '4-backtick 外层围栏不应被内部 3-backtick 与空行拆成多个块');
      assert.match(host.textContent, /const a = 1;/);
      assert.match(host.textContent, /const b = 2;/);
      assert.match(host.textContent, /结尾段落/);

      const oversized = `${'段落一\n\n'.repeat(14_000)}尾部内容`;
      assert.ok(oversized.length > 65_536);
      await new Promise((resolve) => setTimeout(resolve, 95));
      runner.render(() => renderAgentMd({ content: oversized, streaming: true }));
      assert.ok(
        host.children.some((node) => node instanceof MockElement && node.className === 'markdown-truncated'),
        '流式内容超过 64 KiB 应回退完整 renderMarkdownContent 截断保护',
      );
    });

    it('extractMarkdownSectionHeadings 支持【小标题】清洗、H3 回退及单标题不生成目录', (t) => {
      const doc = installMockDom(t);

      // 单标题返回空目录
      const singleRoot = doc.createElement('div');
      const h2Only = doc.createElement('h2');
      h2Only.textContent = '唯一章节';
      singleRoot.append(h2Only);
      assert.deepEqual(extractMarkdownSectionHeadings(singleRoot as unknown as HTMLElement), []);

      // H3 回退 + 【小标题】去括弧
      const multiRoot = doc.createElement('div');
      const pSub = doc.createElement('p');
      pSub.className = 'report-subheading';
      pSub.textContent = '【用神取象】';
      const h3Second = doc.createElement('h3');
      h3Second.textContent = '流月走势';
      multiRoot.append(pSub, h3Second);

      const extracted = extractMarkdownSectionHeadings(multiRoot as unknown as HTMLElement);
      assert.deepEqual(extracted, [
        { index: 0, level: 2, text: '用神取象' },
        { index: 1, level: 3, text: '流月走势' },
      ]);
    });

    it('识别模型常见的圈号与中文序号分节标题并提取完整目录，同时不误伤普通列表与句子', (t) => {
      const doc = installMockDom(t);
      const root = doc.createElement('div');
      const modelOutput = [
        '**① 核心结论**',
        '此卦整体偏稳，下半年见成效。',
        '',
        '② 关键依据：',
        '1. **世应比和**：适合稳步推进合作，不宜仓促定案。',
        '① 这是一句带句号的普通提示语，不该被误判成标题。',
        '',
        '**三、阻力与反转征兆**',
        '留意八月前后的节奏调整。',
        '',
        '### 四、具体建议',
        '- 先落书面边界，再谈后续投入。',
      ].join('\n');

      renderMarkdownContent(root as unknown as HTMLElement, modelOutput);
      const headings = extractMarkdownSectionHeadings(root as unknown as HTMLElement);
      assert.deepEqual(headings, [
        { index: 0, level: 2, text: '① 核心结论' },
        { index: 1, level: 2, text: '② 关键依据' },
        { index: 2, level: 2, text: '三、阻力与反转征兆' },
        { index: 3, level: 3, text: '四、具体建议' },
      ]);
    });

    it('parseAiReport 稳定解析标准格式、同行冒号格式、防误切嵌套列表与无标题长文兜底', () => {
      // 1. 标准 > 摘要 + ## 分节 + 防误切建议内序号列表
      const standard = [
        '# 事业变动深度解读',
        '',
        '> 上半年机会虽多但谈成阻力偏大，先稳住现岗再图突破。',
        '',
        '## 核心依据',
        '世爻临静而官鬼伏藏，短期时机未熟。',
        '',
        '### 盘面细节',
        '- 子孙持世利于积累',
        '',
        '## 阻力与反转征兆',
        '留意八月申酉金旺之后的转折窗口。',
        '',
        '## 具体建议',
        '1. **稳住现岗**：先把手头项目做出可量化成果。',
        '2. **拓展渠道**：九月后再主动对接外部机会。',
      ].join('\n');
      const parsedStd = parseAiReport(standard);
      assert.equal(parsedStd.reportTitle, '事业变动深度解读');
      assert.equal(parsedStd.summary, '上半年机会虽多但谈成阻力偏大，先稳住现岗再图突破。');
      assert.deepEqual(parsedStd.sections.map((s) => [s.number, s.title]), [
        ['01', '核心依据'],
        ['02', '阻力与反转征兆'],
        ['03', '具体建议'],
      ]);
      assert.match(parsedStd.sections[0]!.body, /### 盘面细节/);
      assert.match(parsedStd.sections[2]!.body, /1\. \*\*稳住现岗\*\*/);

      // 2. 真实豆包同行冒号格式
      const doubaoInline = [
        '① 核心结论：你这次换工作上半年机会看起来多，但实际谈成阻力偏大，建议先稳住现有岗位。',
        '② 关键依据：世爻逢空而动爻生克交错，表面邀约多但核心条件尚未落定。',
        '③ 阻力与反转征兆：若对方连续两次推迟终面或薪资压低两成以上，说明窗口未开。',
        '④ 具体建议：先打磨作品集，等到秋季金旺之时再择优谈判。',
      ].join('\n');
      const parsedInline = parseAiReport(doubaoInline);
      assert.equal(parsedInline.summary, '');
      assert.equal(parsedInline.sections.length, 4);
      assert.equal(parsedInline.sections[0]?.isLead, true);
      assert.deepEqual(parsedInline.sections.map((s) => [s.number, s.title]), [
        ['01', '核心结论'],
        ['02', '关键依据'],
        ['03', '阻力与反转征兆'],
        ['04', '具体建议'],
      ]);
      assert.match(parsedInline.sections[0]!.body, /^你这次换工作/);

      // 3. 编号加粗同行格式
      const numberedBold = [
        '1. **核心结论**：整体走势偏稳，重在积蓄势能。',
        '2. **关键依据**：主星得地，贵人助力集中在下季度。',
      ].join('\n');
      const parsedNumBold = parseAiReport(numberedBold);
      assert.deepEqual(parsedNumBold.sections.map((s) => s.title), ['核心结论', '关键依据']);
      assert.match(parsedNumBold.sections[0]!.body, /整体走势偏稳/);

      // 4. 代码块内 ## 不触发分节
      const withCode = [
        '## 概述',
        '先看整体框架。',
        '```md',
        '## 假标题',
        '```',
        '## 建议',
        '谨慎推进。',
      ].join('\n');
      const parsedCode = parseAiReport(withCode);
      assert.deepEqual(parsedCode.sections.map((s) => s.title), ['概述', '建议']);
      assert.match(parsedCode.sections[0]!.body, /## 假标题/);

      // 5. 纯段落无标题长文自动提炼首段作摘要
      const plainParagraphs = [
        '这一阶段整体气机偏向收敛与蓄力，先稳固基本盘比盲目扩张更容易获得长期回报。',
        '从细节来看，目前内部协作仍存在磨合成本，贸然变更赛道容易分散精力，先把核心交付跑顺更为稳妥。',
      ].join('\n\n');
      const parsedPlain = parseAiReport(plainParagraphs);
      assert.equal(parsedPlain.sections.length, 0);
      assert.match(parsedPlain.summary, /^这一阶段整体气机/);
      assert.match(parsedPlain.fallbackBody, /^从细节来看/);
    });
  });

  describe('web report markdown', () => {
    class MockTextNode {
      textContent: string;
      constructor(text: string) {
        this.textContent = text;
      }
    }

    class MockElement {
      tagName: string;
      className = '';
      children: Array<MockElement | MockTextNode> = [];
      attributes: Record<string, string> = {};
      href = '';
      target = '';
      rel = '';

      constructor(tagName: string) {
        this.tagName = tagName.toUpperCase();
      }

      append(...nodes: Array<MockElement | MockTextNode | string>) {
        for (const node of nodes) {
          if (typeof node === 'string') {
            this.children.push(new MockTextNode(node));
          } else {
            this.children.push(node);
          }
        }
      }

      get lastElementChild(): MockElement | null {
        for (let i = this.children.length - 1; i >= 0; i--) {
          const child = this.children[i];
          if (child instanceof MockElement) return child;
        }
        return null;
      }

      set textContent(value: string) {
        this.children = value ? [new MockTextNode(value)] : [];
      }

      get textContent(): string {
        return this.children.map((c) => c.textContent).join('');
      }
    }

    function withMockDocument(fn: () => void) {
      const prev = (globalThis as { document?: unknown }).document;
      (globalThis as { document: unknown }).document = {
        createElement: (tag: string) => new MockElement(tag),
        createTextNode: (text: string) => new MockTextNode(text),
      };
      try {
        fn();
      } finally {
        if (prev === undefined) {
          delete (globalThis as { document?: unknown }).document;
        } else {
          (globalThis as { document?: unknown }).document = prev;
        }
      }
    }

    function collectTags(node: MockElement): string[] {
      const tags: string[] = [];
      for (const child of node.children) {
        if (child instanceof MockElement) {
          tags.push(child.tagName, ...collectTags(child));
        }
      }
      return tags;
    }

    test('renderMarkdownContent 无多余 md 符号：支持紧邻标题、有序/无序嵌套列表、引用、表格、分隔线与行内样式', () => {
      withMockDocument(() => {
        const root = new MockElement('div');
        const sample = [
          '### **一、核心命局总论**',
          '此造日主偏旺，喜**火土**调候，忌*金水*过盛。',
          '1. **事业方向**：宜选文化、设计或互联网。',
          '   - 重点关注今年下半年',
          '   - 注意避免盲目扩张',
          '2. **感情建议**：保持耐心沟通，参考[命理说明](https://example.com/guide)。',
          '---',
          '> 注：以上结论结合大运流年综合推演，详见下表。',
          '| 维度 | 倾向 | 建议 |',
          '| --- | --- | --- |',
          '| 事业 | **稳中求进** | 忌冲动转行 |',
          '```txt',
          '甲木参天',
          '```',
          '补充说明：这是\\*转义星号\\*与`内联代码`和~~旧方案~~。',
        ].join('\n');

        renderMarkdownContent(root as unknown as HTMLElement, sample);

        const renderedText = root.textContent;
        const tags = collectTags(root);

        assert.ok(tags.includes('H3'), '应渲染三级标题');
        assert.ok(tags.includes('OL'), '应渲染有序列表');
        assert.ok(tags.includes('UL'), '应渲染嵌套无序列表');
        assert.ok(tags.includes('HR'), '应渲染分隔线');
        assert.ok(tags.includes('BLOCKQUOTE'), '应渲染引用块');
        assert.ok(tags.includes('TABLE'), '应渲染表格');
        assert.ok(tags.includes('PRE'), '应渲染代码块');
        assert.ok(tags.includes('STRONG'), '应渲染加粗');
        assert.ok(tags.includes('EM'), '应渲染斜体');
        assert.ok(tags.includes('DEL'), '应渲染删除线');
        assert.ok(tags.includes('A'), '应渲染安全链接');

        assert.doesNotMatch(renderedText, /###|\*\*|~~|```|\|\s*---/);
        assert.doesNotMatch(renderedText, /^>\s/m);
        assert.match(renderedText, /一、核心命局总论/);
        assert.match(renderedText, /这是\*转义星号\*/);
      });
    });

    test('renderMarkdownContent 链接标题、平衡括号、协议拦截、ATX 标题与 ReDoS 防护', () => {
      function collectElements(node: MockElement, tag: string): MockElement[] {
        const matched: MockElement[] = [];
        for (const child of node.children) {
          if (child instanceof MockElement) {
            if (child.tagName === tag.toUpperCase()) matched.push(child);
            matched.push(...collectElements(child, tag));
          }
        }
        return matched;
      }

      withMockDocument(() => {
        const root = new MockElement('div');
        const sample = [
          '### C# 教程',
          '### 正常标题 ###',
          '[易经](https://zh.wikipedia.org/wiki/易经_(典籍) "古典 \\"易经\\"")',
          "[单引号](https://example.com/a '标题') 与 [尖括号](<https://example.com/b(1)> (说明))",
          '**[粗体链接](https://example.com/bold "粗")** 与 [**内粗体**](https://example.com/inner)',
          '[邮箱](mailto:test@example.com "联系")',
          '[拦截JS](javascript:alert(1)) [拦截Data](data:text/html,<script>alert(1)</script>) [拦截VBS](vbscript:msgbox(1))',
          '[控制符](https://example.com/\tfoo) [空白](https://example.com/a b)',
          '`[代码内](https://example.com/code)`',
          '[a](https://example.com/one) 与 [未闭合](https://example.com/two',
        ].join('\n');

        renderMarkdownContent(root as unknown as HTMLElement, sample);

        const headings = collectElements(root, 'H3').map((el) => el.textContent);
        assert.deepEqual(headings, ['C# 教程', '正常标题']);

        const links = collectElements(root, 'A') as unknown as Array<MockElement & { href?: string; title?: string; rel?: string; target?: string }>;
        assert.equal(links.length, 7);
        assert.equal(links[0]!.href, 'https://zh.wikipedia.org/wiki/易经_(典籍)');
        assert.equal(links[0]!.title, '古典 "易经"');
        assert.equal(links[0]!.rel, 'noopener noreferrer');
        assert.equal(links[0]!.target, '_blank');
        assert.equal(links[1]!.href, 'https://example.com/a');
        assert.equal(links[1]!.title, '标题');
        assert.equal(links[2]!.href, 'https://example.com/b(1)');
        assert.equal(links[2]!.title, '说明');
        assert.equal(links[3]!.href, 'https://example.com/bold');
        assert.equal(links[3]!.title, '粗');
        assert.equal(links[4]!.href, 'https://example.com/inner');
        assert.ok(collectElements(links[4]!, 'STRONG').length === 1);
        assert.equal(links[5]!.href, 'mailto:test@example.com');
        assert.equal(links[5]!.title, '联系');
        assert.equal(links[6]!.href, 'https://example.com/one');

        const strongs = collectElements(root, 'STRONG');
        assert.ok(strongs.some((el) => collectElements(el, 'A').length === 1));

        const text = root.textContent;
        assert.match(text, /拦截JS/);
        assert.match(text, /拦截Data/);
        assert.match(text, /拦截VBS/);
        assert.match(text, /控制符/);
        assert.match(text, /\[代码内\]\(https:\/\/example\.com\/code\)/);

        // Surrogate pair truncation check (emoji right at boundary 4000)
        const truncatedRoot = new MockElement('div');
        const emojiBorder = `${'a'.repeat(3999)}🔮${'b'.repeat(70_000)}`;
        renderMarkdownContent(truncatedRoot as unknown as HTMLElement, emojiBorder);
        const previewText = truncatedRoot.textContent;
        assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(previewText), '截断不应留下孤立代理项');

        // ReDoS sanity check on pathological unclosed tokens and heading hashes
        const t0 = Date.now();
        const hostile = [
          '[a](b'.repeat(800),
          '# ' + ' #'.repeat(2000),
          '[a'.repeat(1500) + '](x)',
        ].join('\n');
        const hostileRoot = new MockElement('div');
        renderMarkdownContent(hostileRoot as unknown as HTMLElement, hostile);
        assert.ok(Date.now() - t0 < 500, '病态 Markdown 应在线性时间内完成渲染');
      });
    });

    it('系统性加固：get_current_time 整秒、fitAgentContext 思考字段、applyChinaDst 指纹、builtin 删方案保活与风水 clock 校验', async (t) => {
      const { executeAgentToolCall } = await import('../../src/web/web-agent-tools');
      const { parseWholeSecondIso } = await import('../../src/core/whole-second-iso');
      const { fitAgentContext } = await import('../../src/web/web-agent-context');
      const { personalCaseFingerprintFields } = await import('../../src/web/workspace/result-cache');
      const { decodeHouseProfilesStore } = await import('../../src/web/workspace/fengshui-store');
      const { setWebAiMode, getWebAiMode, saveWebAiProfile, deleteWebAiProfile } = await import('../../src/web/web-ai');

      const timeRes = await executeAgentToolCall({ id: 't1', type: 'function', function: { name: 'get_current_time', arguments: '{}' } }, {}, {
        allowedCaseIds: new Set(), cases: new Map(), attachedCaseId: null,
      });
      const parsedTime = JSON.parse(timeRes.contentForModel) as { iso: string };
      assert.ok(Number.isFinite(parseWholeSecondIso(parsedTime.iso)), `get_current_time 须返回整秒 ISO，实际：${parsedTime.iso}`);

      const huge = 'x'.repeat(130_000);
      const fitted = fitAgentContext(
        'sys',
        [],
        [
          { role: 'user', content: 'hi' },
          { role: 'assistant', content: 'calling', reasoning_content: '' },
          { role: 'tool', tool_call_id: 'c1', content: huge },
        ],
        'go',
        true,
      );
      const synth = fitted.find((m) => m.role === 'assistant');
      assert.equal(synth?.reasoning_content, '');

      const baseCase = {
        id: 'c1', name: '甲', gender: 'male' as const, calendar: 'solar' as const, isLeapMonth: false,
        year: 1990, month: 5, day: 15, birthTimeKind: 'exact' as const, timeIndex: 7,
        birthHour: 14, birthMinute: 30, birthSecond: 0, useTrueSolarTime: false,
        birthPlace: '北京', longitude: 116.4, latitude: 39.9, timezone: 8,
        createdAt: '', updatedAt: '', lastUsedAt: '', birthText: '', applyChinaDst: false,
      };
      assert.notDeepEqual(
        personalCaseFingerprintFields({ ...baseCase, applyChinaDst: false }),
        personalCaseFingerprintFields({ ...baseCase, applyChinaDst: true }),
      );

      const decoded = decodeHouseProfilesStore({
        activeId: 'h1',
        profiles: [{
          id: 'h1', name: '测试宅', sitMountain: '子',
          residents: [{ id: 'r1', name: '甲', birthYear: 1990, birthMonth: 5, birthDay: 15, gender: 'male', applyChinaDst: true, clock: { kind: 'shichen', index: 99 } }],
        }],
      });
      assert.ok(decoded);
      assert.ok(!decoded.readFailed);
      assert.equal(decoded.profiles[0]?.residents[0]?.clock, undefined);

      const entries = new Map<string, string>();
      const localStorage: Storage = {
        get length() { return entries.size; },
        clear: () => entries.clear(),
        getItem: (k) => entries.get(k) ?? null,
        key: (i) => [...entries.keys()][i] ?? null,
        removeItem: (k) => { entries.delete(k); },
        setItem: (k, v) => { entries.set(k, v); },
      };
      const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
      Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { localStorage }) });
      t.after(() => {
        if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
        else Reflect.deleteProperty(globalThis, 'window');
      });
      const prof = saveWebAiProfile({ baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm', name: 'P1' });
      setWebAiMode('builtin', true);
      deleteWebAiProfile(prof.id);
      assert.equal(getWebAiMode(), 'builtin');
    });
  });
});
