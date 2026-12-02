import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { streamChat, type AgentApiMessage } from '../src/ai';
import { packRepromptToken } from '../src/compact';
import { calculate, reprompt } from '../src/core';
import { runAgentTurn } from '../src/web-agent';
import {
  AGENT_SESSIONS_STORAGE_KEY, createEmptyAgentSession, loadAgentSessions, type AgentChatSession,
} from '../src/web-agent-storage';
import { WEB_AI_STORAGE_KEYS } from '../src/web-ai';

const currentTime = '2026-06-15T04:00:00Z';
const divinationTime = '2026-06-15T04:00:10Z';
const followTime = '2026-06-20T08:00:00Z';
const question = '请看今天的工作';
const tamperedTime = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data.timestamp' };

test('五类新版点盘删除外层时间字段后仍校验原占时，历史显式盘可原样追问', async () => {
  for (const method of ['jinkoujue', 'liuren', 'liuyao', 'meihua', 'xiaoliuren'] as const) {
    for (const time of [undefined, divinationTime]) {
      const result = JSON.parse(JSON.stringify(await calculate(method, { question, currentTime, divinationTime: time })));
      const follow = { method, currentTime: followTime, question };
      const expected = await reprompt({ ...follow, result });
      const { timeBasis, pointTimeInput, ...withoutEnvelope } = result;
      assert.equal(withoutEnvelope.data.pointSnapshotTime.version, 1, method);
      assert.equal(withoutEnvelope.data.pointSnapshotTime.divinationTime, time, method);
      assert.deepEqual(await reprompt({ ...follow, result: withoutEnvelope }), expected, method);
      const moved = {
        ...withoutEnvelope,
        data: { ...result.data, timestamp: result.data.timestamp + 10_000 },
      };
      await assert.rejects(reprompt({ ...follow, result: moved }), tamperedTime, method);
      await assert.rejects(reprompt({ ...follow, repromptToken: await packRepromptToken(moved) }), tamperedTime, method);
      if (time !== undefined) {
        const { pointSnapshotTime, ...data } = withoutEnvelope.data;
        const { originalInput, ...oldBasis } = timeBasis;
        const archived = { ...withoutEnvelope, data };
        const old = { ...archived, timeBasis: oldBasis };
        assert.deepEqual(await reprompt({ ...follow, result: old }), expected, method);
        assert.deepEqual(await reprompt({ ...follow, repromptToken: await packRepromptToken(old) }), expected, method);
        await assert.rejects(reprompt({ ...follow, result: archived }), tamperedTime, method);
        await assert.rejects(reprompt({ ...follow, repromptToken: await packRepromptToken(archived) }), tamperedTime, method);
      }
    }
  }
});

test('真太阳时点盘独立核对排盘时钟与原始占时，且拒绝未知校验版本', async () => {
  for (const method of ['jinkoujue', 'liuren'] as const) {
    const result = JSON.parse(JSON.stringify(await calculate(method, {
      question, currentTime, divinationTime, [method]: { timeStandard: 'true-solar', longitude: 105 },
    })));
    const { timeBasis, pointTimeInput, ...stripped } = result;
    const { data } = stripped;
    const follow = { method, currentTime: followTime, question };
    assert.notEqual(data.timestamp, Date.parse(divinationTime));
    assert.equal(data.timeContext.referenceTimestamp, Date.parse(divinationTime));
    assert.deepEqual(await reprompt({ ...follow, result: stripped }), await reprompt({ ...follow, result }));
    for (const changed of [
      { ...data, timestamp: data.timestamp + 10_000 },
      { ...data, timeContext: { ...data.timeContext, referenceTimestamp: data.timeContext.referenceTimestamp + 10_000 } },
    ]) {
      await assert.rejects(reprompt({ ...follow, result: { ...stripped, data: changed } }), tamperedTime);
    }
    const wrongVersion = { ...data, pointSnapshotTime: { ...data.pointSnapshotTime, version: 999 } };
    await assert.rejects(reprompt({ ...follow, result: { ...stripped, data: wrongVersion } }),
      { code: tamperedTime.code, path: 'result.data.pointSnapshotTime.version' });
  }
});

const config = { baseUrl: 'https://reasoner.example/v1', model: 'deepseek-reasoner' };
const call = {
  id: 'chart', type: 'function' as const,
  function: { name: 'calculate', arguments: JSON.stringify({ method: 'xiaoliuren', input: { question, currentTime } }) },
};
const complete = (message: object, finish_reason = 'stop') => Response.json({ choices: [{ message, finish_reason }] });
const run = (priorApiHistory: AgentApiMessage[] = []) => runAgentTurn({
  userText: question, priorApiHistory, attachedCase: null, config, callbacks: { onAssistantUpdate() {} },
});

function assertToolHistory(history: AgentApiMessage[]) {
  assert.deepEqual(history.map(({ role }) => role), ['user', 'assistant', 'tool', 'assistant']);
  assert.deepEqual(history[1], { role: 'assistant', content: null, reasoning_content: '先排盘', tool_calls: [call] });
  assert.equal(history[2].role, 'tool');
  assert.equal(history[2].tool_call_id, call.id);
  assert.equal(JSON.parse(history[2].content).method, 'xiaoliuren');
  assert.deepEqual(history[3], { role: 'assistant', content: '', reasoning_content: '继续复核' });
}

test('SSE 只返回推理后 stop，保留成功工具组与推理并标记正文失败', async (t) => {
  const outbound: AgentApiMessage[][] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    outbound.push(JSON.parse(String(init.body)).messages);
    if (outbound.length === 1) return complete({ content: null, reasoning_content: '先排盘', tool_calls: [call] }, 'tool_calls');
    if (outbound.length === 2) return new Response(
      'data: {"choices":[{"delta":{"content":null,"reasoning_content":"继续"},"finish_reason":null}]}\n\n' +
      'data: {"choices":[{"delta":{"reasoning_content":"复核"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
    return complete({ content: '复核已完成' });
  });
  const result = await run();
  assert.equal(result.finalContent, '');
  assert.equal(result.finalReasoning, '先排盘继续复核');
  assert.equal(result.finishReason, 'stop');
  assert.equal(result.errorMessage, '模型未返回最终回复正文。');
  assert.equal(result.toolTraces[0]?.status, 'success');
  assertToolHistory(result.nextApiHistory);
  const prefix = '\x1emingyu:agent-turn:v1:';
  const persisted = result.nextApiHistory[0].content;
  assert.ok(typeof persisted === 'string' && persisted.startsWith(prefix));
  assert.deepEqual(JSON.parse(persisted.slice(prefix.length)), { text: question, attachedCaseIds: [] });
  assert.equal((await run(result.nextApiHistory)).finalContent, '复核已完成');
  assert.deepEqual(outbound[2].slice(1, -1), [
    { role: 'user', content: question }, ...result.nextApiHistory.slice(1),
  ]);
});

test('达到工具轮数上限时，纯推理终轮也保留全部成功工具组', async (t) => {
  let index = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const { tools } = JSON.parse(String(init.body));
    return tools ? complete({ content: null, tool_calls: [{
      id: `clock-${++index}`, type: 'function', function: { name: 'get_current_time', arguments: '{}' },
    }] }, 'tool_calls') : complete({ content: null, reasoning_content: '终轮复核' });
  });
  const result = await run();
  assert.ok(index > 0);
  assert.equal(result.nextApiHistory.filter(({ role }) => role === 'tool').length, index);
  assert.ok(result.toolTraces.every(({ status }) => status === 'success'));
  assert.equal(result.errorMessage, '模型未返回最终回复正文。');
  assert.equal(result.finalReasoning, '终轮复核');
  assert.deepEqual(result.nextApiHistory.at(-1), { role: 'assistant', content: '', reasoning_content: '终轮复核' });
});

test('普通聊天仍拒绝没有正文的 stop', async () => {
  await assert.rejects(streamChat(config, [{ role: 'user', content: question }], () => {}, undefined,
    async () => complete({ content: null, reasoning_content: '只有推理' })), /模型未返回文本内容/);
});

function installWindow(t: TestContext, initial: AgentChatSession[]) {
  const values = new Map([
    [AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(initial)],
    [WEB_AI_STORAGE_KEYS.baseUrl, config.baseUrl],
    [WEB_AI_STORAGE_KEYS.model, config.model],
  ]);
  let quotaFailures = 0;
  let locked = false;
  const notices: string[] = [];
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (key === AGENT_SESSIONS_STORAGE_KEY) {
        assert.ok(locked, '会话写入应持有写锁');
        if (quotaFailures > 0) {
          quotaFailures--;
          throw new DOMException('storage is full', 'QuotaExceededError');
        }
      }
      values.set(key, value);
    },
  };
  const window = Object.assign(new EventTarget(), { localStorage: storage });
  window.addEventListener('mingyu:toast', (event) => {
    notices.push((event as CustomEvent<{ message: string }>).detail.message);
  });
  for (const [name, value] of Object.entries({
    window,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    navigator: { locks: { async request<T>(key: string, write: () => T) {
      assert.equal(key, AGENT_SESSIONS_STORAGE_KEY);
      assert.equal(locked, false);
      locked = true;
      try { return write(); } finally { locked = false; }
    } } },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name));
  }
  return {
    notices,
    failNextWrites(count: number) { quotaFailures = count; },
    stored: loadAgentSessions,
    externalWrite(sessions: AgentChatSession[], emit = true) {
      values.set(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
      if (emit) window.dispatchEvent(Object.assign(new Event('storage'), { key: AGENT_SESSIONS_STORAGE_KEY }));
    },
  };
}

// Use the hook's real persistence and model code in Node without a React renderer.
function mockHookRenderer(t: TestContext) {
  let index = 0;
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups: Array<() => void> = [];
  const slot = <T>(get: () => T): T => {
    const key = index++;
    if (!(key in slots)) slots[key] = get();
    return slots[key] as T;
  };
  const memo = <T>(get: () => T, deps: unknown[]): T => {
    const entry = slot(() => ({ value: get(), deps }));
    if (deps.some((dep, i) => !Object.is(dep, entry.deps[i]))) Object.assign(entry, { value: get(), deps });
    return entry.value;
  };
  const hooks = {
    useState<T>(initial: T | (() => T)) {
      const key = index;
      return [slot(() => typeof initial === 'function' ? (initial as () => T)() : initial),
        (value: T) => { slots[key] = value; }];
    },
    useRef: <T>(current: T) => slot(() => ({ current })),
    useMemo: memo,
    useCallback: <T>(fn: T, deps: unknown[]) => memo(() => fn, deps),
    useEffect(effect: () => void | (() => void), deps: unknown[]) {
      memo(() => effects.push(() => {
        const cleanup = effect();
        if (cleanup) cleanups.push(cleanup);
      }), deps);
    },
  };
  const bridge = Object.assign(globalThis, { r4AgentTestHooks: hooks });
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'react' && context.parentURL?.includes('/useAgentChat.ts')) {
        const source = Object.keys(hooks).map((key) => `export const ${key} = globalThis.r4AgentTestHooks.${key};`).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => {
    loader.deregister();
    Reflect.deleteProperty(bridge, 'r4AgentTestHooks');
  });
  return {
    render<T>(draw: () => T) {
      index = 0;
      const result = draw();
      for (const effect of effects.splice(0)) effect();
      return result;
    },
    reset() {
      for (const cleanup of cleanups.splice(0)) cleanup();
      slots.length = 0;
    },
  };
}

test('Agent Hook 持久化保留整轮消息，尊重其他标签页删除', async (t) => {
  const renderer = mockHookRenderer(t);
  const { useAgentChat } = await import('../src/app/hooks/useAgentChat');
  const view = (id?: string) => renderer.render(() => useAgentChat({
    initialChatSessionId: id, activeRoute: 'home', activeDomainHint: 'home', personalCases: [],
  }));
  const prepare = (child: TestContext, initial: AgentChatSession[]) => {
    const browser = installWindow(child, initial);
    child.after(renderer.reset);
    view(initial[0]?.id);
    return browser;
  };

  await t.test('首写配额失败，终写补齐用户、错误回复、推理与工具 API 历史', async (t) => {
    const session = createEmptyAgentSession();
    const other = createEmptyAgentSession();
    const browser = prepare(t, [session]);
    browser.failNextWrites(1);
    let count = 0;
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      const { messages } = JSON.parse(String(init.body)) as { messages: AgentApiMessage[] };
      if (++count === 1) {
        assert.equal(browser.stored()[0].messages.length, 0);
        browser.externalWrite([session, other]);
        assert.equal(view().agentSessionsRef.current[0].messages.length, 2);
        return complete({ content: null, reasoning_content: '先排盘', tool_calls: [call] }, 'tool_calls');
      }
      if (count === 2) return complete({ content: null, reasoning_content: '继续复核' });
      assertToolHistory(messages.slice(1, -1));
      return complete({ content: '正常追问' });
    });
    await view().handleAgentSendMessage(question);
    assert.equal(count, 2);
    const stored = browser.stored();
    assert.deepEqual(stored.map(({ id }) => id), [session.id, other.id]);
    assert.deepEqual(stored[0].messages.map(({ role, content }) => [role, content]), [['user', question], ['assistant', '']]);
    assert.equal(stored[0].messages[1].status, 'error');
    assert.equal(stored[0].messages[1].errorMessage, '模型未返回最终回复正文。');
    assert.equal(stored[0].messages[1].reasoning, '先排盘继续复核');
    assert.equal(stored[0].messages[1].toolTraces?.[0].status, 'success');
    assertToolHistory(stored[0].apiHistory);
    assert.deepEqual(browser.notices, []);
    await view().handleAgentSendMessage('追问');
    assert.equal(count, 3);
    assert.equal(browser.stored()[0].messages.at(-1)?.content, '正常追问');
  });

  await t.test('两次写入都超配额时在内存保留完整新会话，并可在后续对话补写', async (t) => {
    const browser = prepare(t, []);
    browser.failNextWrites(2);
    let count = 0;
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      const { messages } = JSON.parse(String(init.body));
      if (++count === 1) return complete({ content: '第一轮完整正文', reasoning_content: '第一轮推理' });
      assert.deepEqual(messages.slice(1).map(({ content }: AgentApiMessage) => content),
        [question, '第一轮完整正文', '继续问']);
      return complete({ content: '第二轮完整正文' });
    });
    await view().handleAgentSendMessage(question);
    assert.deepEqual(browser.stored(), []);
    browser.externalWrite([]);
    const pending = view().activeAgentSession!;
    assert.deepEqual(pending.messages.map(({ content }) => content), [question, '第一轮完整正文']);
    assert.equal(pending.messages[1].status, 'done');
    assert.equal(pending.apiHistory.length, 2);
    assert.match(browser.notices[0], /暂未保存到浏览器.*仍保留本轮内容/);
    await view().handleAgentSendMessage('继续问');
    assert.equal(count, 2);
    const [stored] = browser.stored();
    assert.deepEqual(stored.messages.map(({ content }) => content), [question, '第一轮完整正文', '继续问', '第二轮完整正文']);
    assert.equal(stored.apiHistoryTurnIds?.length, 2);
  });

  for (const deletion of ['首写失败后删除会话', '首写成功后删除回复占位', '首写成功后删除用户消息']) {
    await t.test(deletion + '，终写不恢复被删除内容', async (t) => {
      const session = createEmptyAgentSession();
      const other = createEmptyAgentSession();
      const browser = prepare(t, [session, other]);
      if (deletion.includes('首写失败')) browser.failNextWrites(1);
      const removeSession = deletion.includes('删除会话');
      const removeUser = deletion.includes('删除用户');
      t.mock.method(globalThis, 'fetch', async () => {
        const [current] = browser.stored();
        browser.externalWrite(removeSession ? [other] : [
          { ...current, messages: current.messages.filter(({ role }) => role !== (removeUser ? 'user' : 'assistant')) }, other,
        ], removeSession);
        return complete({ content: '迟到的回答' });
      });
      await view().handleAgentSendMessage(question);
      const stored = browser.stored();
      const current = stored.find(({ id }) => id === session.id);
      assert.deepEqual(stored.map(({ id }) => id), removeSession ? [other.id] : [session.id, other.id]);
      if (!removeSession) {
        assert.deepEqual(current?.messages.map(({ role }) => role), [removeUser ? 'assistant' : 'user']);
        assert.deepEqual(current?.apiHistory, []);
      }
      assert.ok(view().agentSessions.every(({ messages }) => messages.every(({ content }) => content !== '迟到的回答')));
      assert.deepEqual(browser.notices, []);
    });
  }
});
