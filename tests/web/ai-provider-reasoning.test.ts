import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { streamAgentCompletion, streamChat, type AgentApiMessage, type AgentToolCall, type AiConfig } from '../../src/ai';
import { createDefaultPersonalCase, type PersonalCase } from '../../src/web/workspace/cases-store';
import { runAgentTurn, type RunAgentTurnResult } from '../../src/web/web-agent';
import {
  commitAgentSessions,
  createEmptyAgentSession,
  loadAgentSessions,
  type AgentHistoryMessage,
} from '../../src/web/web-agent-storage';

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
