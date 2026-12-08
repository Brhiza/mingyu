import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import type { AgentApiMessage } from '../../src/ai';
import { createDefaultPersonalCase, readStoredPersonalCaseAvailability, setActiveCaseId } from '../../src/web/workspace/cases-store';
import { PERSONAL_CASES_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { runAgentTurn } from '../../src/web/web-agent';
import {
  AGENT_SESSIONS_STORAGE_KEY,
  createEmptyAgentSession,
  loadActiveAgentSessionId,
  loadAgentSessions,
  mergeAgentSessions,
  readAttachmentVersion,
  setAgentSessionAttachedCase,
  type AgentChatSession,
} from '../../src/web/web-agent-storage';
import { activateWebAiProfile, clearWebAiConfig, saveWebAiProfile, WEB_AI_STORAGE_KEYS, writeWebAiConfig } from '../../src/web/web-ai';
import worker from '../../src/worker';

const config = { baseUrl: 'https://provider.example/v1', model: 'agent' };
const service = 'https://mingyu.example';
const currentTime = '2026-06-15T12:00:00+08:00';
const alpha = createDefaultPersonalCase({ id: 'a-profile', name: 'AliceChen', birthPlace: 'PrivateBirthplace' });
const beta = createDefaultPersonalCase({ id: 'b-profile', name: 'BobChen' });
const alphaFields = [alpha.id, alpha.name, alpha.birthPlace];
const completion = () => Response.json({ choices: [{ message: { content: '完成' }, finish_reason: 'stop' }] });
const call = (id: string, name: string, args: object = {}) => ({
  id, type: 'function' as const, function: { name, arguments: JSON.stringify(args) },
});
const listCall = call('list', 'list_personal_cases');

function installGlobal(t: TestContext, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else Reflect.deleteProperty(globalThis, key);
  });
}

// Use the hook's actual storage subscriptions and agent runtime without a DOM renderer.
function hookRenderer(t: TestContext) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups: Array<() => void> = [];
  let index = 0;
  function slot<T>(initial: () => T): T {
    const key = index++;
    if (!(key in slots)) slots[key] = initial();
    return slots[key] as T;
  }
  function memo<T>(compute: () => T, deps: unknown[]) {
    const entry = slot(() => ({ value: compute(), deps }));
    if (deps.length !== entry.deps.length || deps.some((dep, i) => !Object.is(dep, entry.deps[i]))) {
      Object.assign(entry, { value: compute(), deps });
    }
    return entry.value;
  }
  const hooks = {
    useState<T>(initial: T | (() => T)) {
      const key = index;
      const value = slot(() => typeof initial === 'function' ? (initial as () => T)() : initial);
      return [value, (next: T) => { slots[key] = next; }];
    },
    useRef: <T>(current: T) => slot(() => ({ current })),
    useMemo: memo,
    useCallback: <T>(callback: T, deps: unknown[]) => memo(() => callback, deps),
    useEffect(effect: () => void | (() => void), deps: unknown[]) {
      memo(() => effects.push(() => {
        const cleanup = effect();
        if (cleanup) cleanups.push(cleanup);
      }), deps);
    },
  };
  installGlobal(t, 'r9AgentHooks', hooks);
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'react' && context.parentURL?.endsWith('/useAgentChat.ts')) {
        const exports = `export const { ${Object.keys(hooks).join(', ')} } = globalThis.r9AgentHooks;`;
        return { url: 'data:text/javascript,' + encodeURIComponent(exports), shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => loader.deregister());
  return {
    render<T>(draw: () => T): T {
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

function installBrowser(t: TestContext, attachedCaseId: string | null, persisted = true) {
  const session = createEmptyAgentSession(attachedCaseId);
  const values = new Map([
    [PERSONAL_CASES_STORAGE_KEY, JSON.stringify([alpha, beta])],
    [WEB_AI_STORAGE_KEYS.baseUrl, config.baseUrl],
    [WEB_AI_STORAGE_KEYS.model, config.model],
  ]);
  if (persisted) values.set(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify([session]));
  let rejectWrites = false;
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => { values.delete(key); },
    setItem(key: string, value: string) {
      if (rejectWrites && key === AGENT_SESSIONS_STORAGE_KEY) throw new DOMException('storage is full', 'QuotaExceededError');
      values.set(key, value);
    },
  };
  const window = Object.assign(new EventTarget(), { localStorage });
  installGlobal(t, 'window', window);
  installGlobal(t, 'localStorage', localStorage);
  let renderFrame: FrameRequestCallback | undefined;
  installGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    renderFrame = callback;
    return 1;
  });
  installGlobal(t, 'cancelAnimationFrame', () => { renderFrame = undefined; });
  const read = () => loadAgentSessions()[0];
  function emitStorage(key = AGENT_SESSIONS_STORAGE_KEY) {
    window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  }
  function externalWrite(update: (session: AgentChatSession) => AgentChatSession, emit: boolean) {
    const current = read();
    const updatedAt = new Date(Date.parse(current.updatedAt) + 1).toISOString();
    values.set(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify([{ ...update(current), updatedAt }]));
    if (emit) emitStorage();
  }
  return {
    session, read, emitStorage,
    flushFrame() {
      const callback = renderFrame;
      renderFrame = undefined;
      callback?.(performance.now());
    },
    rejectWrites(value: boolean) { rejectWrites = value; },
    deleteProfile(clearKey: boolean) {
      if (clearKey) values.delete(PERSONAL_CASES_STORAGE_KEY);
      else values.set(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([beta]));
    },
    externalAttach(caseId: string | null, emit = false) {
      externalWrite((current) => setAgentSessionAttachedCase(current, caseId), emit);
    },
    externalLegacyAttach(caseId: string | null, emit = false) {
      externalWrite((current) => ({ ...current, attachedCaseId: caseId, attachmentVersion: undefined }), emit);
    },
    externalReplaceSessions(sessions: AgentChatSession[]) {
      values.set(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
      emitStorage();
    },
    externalChatTurn(emit: boolean) {
      const question = '跨标签页提问';
      const reply = '跨标签页回复';
      externalWrite((current) => ({
        ...current,
        messages: [...current.messages,
          { id: 'external-user', role: 'user', content: question, createdAt: current.updatedAt },
          { id: 'external-assistant', role: 'assistant', content: reply, createdAt: current.updatedAt, status: 'done' },
        ],
        apiHistory: [...current.apiHistory, { role: 'user', content: question }, { role: 'assistant', content: reply }],
      }), emit);
    },
  };
}

function pendingToolCall(t: TestContext) {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const { promise: requested, resolve } = Promise.withResolvers<string>();
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = String(init.body);
    bodies.push(body);
    if (bodies.length > 1) return completion();
    const response = new Response(new ReadableStream<Uint8Array>({
      start(controller) { stream = controller; },
    }), { headers: { 'content-type': 'text/event-stream' } });
    resolve(body);
    return response;
  });
  return {
    bodies, requested,
    send(delta: object) {
      const event = JSON.stringify({ choices: [{ delta }] });
      stream.enqueue(new TextEncoder().encode(`data: ${event}\n\n`));
    },
    finish(delta: object = { tool_calls: [{ ...listCall, index: 0 }] }, finishReason = 'tool_calls') {
      const event = JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] });
      stream.enqueue(new TextEncoder().encode(`data: ${event}\n\ndata: [DONE]\n\n`));
      stream.close();
    },
  };
}

test('attachment versions are normalized on storage reads and backup merges', () => {
  const versions = [undefined, 0, 3, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '3', null];
  const sessions = versions.map((attachmentVersion) => ({ ...createEmptyAgentSession(), attachmentVersion }));
  let value = JSON.stringify(sessions);
  const storage = {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  } as unknown as Storage;
  const assertVersions = () => {
    const restored = loadAgentSessions(storage);
    assert.deepEqual(restored.map(readAttachmentVersion), [0, 0, 3, 0, 0, 0, 0, 0]);
    assert.deepEqual(restored.map((session) => Object.hasOwn(session, 'attachmentVersion')),
      [false, true, true, false, false, false, false, false]);
  };
  assertVersions();
  value = '[]';
  assert.deepEqual(mergeAgentSessions(sessions, storage), { added: sessions.length, failed: false });
  assertVersions();
});

test('chat hook checks live profile storage and reconciles failed attachment writes', async (t) => {
  const renderer = hookRenderer(t);
  const { useAgentChat } = await import('../../src/app/hooks/useAgentChat');
  function mount(child: TestContext, attachedCaseId: string | null, persisted = true) {
    const browser = installBrowser(child, attachedCaseId, persisted);
    child.after(renderer.reset);
    const render = () => renderer.render(() => useAgentChat({
      initialChatSessionId: browser.session.id, activeRoute: 'home', activeDomainHint: 'home', personalCases: [alpha, beta],
    }));
    return { browser, chat: render(), render };
  }

  for (const change of ['detach event', 'detach event followed by reattachment', 'profile deletion event', 'interrupted write retry'] as const) {
    await t.test(`revoked partial content, reasoning, and traces are cleared on ${change}`, async (child) => {
      const { browser, chat } = mount(child, alpha.id);
      const content = 'Private detail from Detached Profile';
      const reasoning = `Reasoning about ${alpha.name}`;
      const tool = call('private-preview', 'calculate', { caseId: alpha.id });
      const delta = { content, reasoning_content: reasoning, tool_calls: [{ ...tool, index: 0 }] };
      const { promise: requested, resolve: markRequested } = Promise.withResolvers<AbortSignal>();
      child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        assert.ok(String(init.body).includes(alpha.id));
        const response = new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`));
          },
        }), { headers: { 'content-type': 'text/event-stream' } });
        markRequested(init.signal!);
        return response;
      });
      const pending = chat.handleAgentSendMessage('查看当前档案');
      const signal = await requested;
      await new Promise<void>((resolve) => setImmediate(resolve));
      browser.flushFrame();
      const preview = chat.agentSessionsRef.current[0].messages.at(-1);
      assert.equal(preview?.status, 'streaming');
      assert.equal(preview.content, content);
      assert.equal(preview.reasoning, reasoning);
      assert.equal(preview.toolTraces?.[0]?.argsText, tool.function.arguments);

      if (change === 'interrupted write retry') {
        browser.rejectWrites(true);
        chat.handleAgentStop();
        await pending;
        assert.equal(chat.agentSessionsRef.current[0].messages.at(-1)?.content, content);
        browser.externalAttach(null);
        browser.rejectWrites(false);
        chat.addAgentSession(createEmptyAgentSession());
      } else {
        if (change === 'profile deletion event') {
          browser.deleteProfile(false);
          browser.emitStorage(PERSONAL_CASES_STORAGE_KEY);
        } else browser.externalAttach(null, true);
        assert.equal(signal.aborted, true);
        // Restore the attachment before the asynchronous settlement checks live storage.
        if (change === 'detach event followed by reattachment') browser.externalAttach(alpha.id);
        await pending;
      }

      const saved = loadAgentSessions().find(({ id }) => id === browser.session.id);
      assert.ok(saved);
      assert.equal(saved.attachedCaseId, change === 'detach event' || change === 'interrupted write retry' ? null : alpha.id);
      const assistant = saved.messages.at(-1);
      assert.equal(assistant?.status, 'stopped');
      assert.equal(assistant.content, '');
      assert.equal(assistant.reasoning, undefined);
      assert.deepEqual(assistant.toolTraces, []);
      assert.equal(assistant.errorMessage, undefined);
      assert.deepEqual(saved.apiHistory, []);
    });
  }

  for (const selectProfile of [true, false]) {
    await t.test(selectProfile ? 'a fresh draft keeps its failed attachment after an unrelated storage event'
      : 'an untouched initial draft is replaced by the first stored session', (child) => {
      const { browser, chat, render } = mount(child, null, false);
      const draft = chat.activeAgentSession;
      assert.ok(draft);
      browser.rejectWrites(true);
      if (selectProfile) chat.handleAgentSelectAttachedCase(beta.id);
      assert.deepEqual(loadAgentSessions(), []);

      const external = createEmptyAgentSession();
      browser.externalReplaceSessions([external]);

      const updated = render();
      assert.deepEqual(updated.agentSessions.map(({ id }) => id), selectProfile ? [external.id, draft.id] : [external.id]);
      assert.equal(updated.activeAgentSession?.id, selectProfile ? draft.id : external.id);
      assert.equal(updated.activeAgentSession?.attachedCaseId, selectProfile ? beta.id : null);
      assert.deepEqual(loadAgentSessions().map(({ id }) => id), [external.id]);
    });
  }

  for (const cancel of [false, true]) {
    await t.test(cancel ? 'cancelling the first send before the lock releases discards the queued draft write'
      : 'the first send from an empty draft survives an unrelated storage event while waiting for the lock', async (child) => {
      const { browser, chat, render } = mount(child, null, false);
      const draft = chat.activeAgentSession;
      assert.ok(draft);
      const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
      let requests = 0;
      installGlobal(child, 'navigator', { locks: {
        async request<T>(_key: string, write: () => T) {
          requests++;
          await locked;
          return write();
        },
      } });
      const provider = child.mock.method(globalThis, 'fetch', async () => completion());
      const pending = chat.handleAgentSendMessage('从初始草稿发送首条消息');
      const external = createEmptyAgentSession(beta.id);
      try {
        assert.equal(requests, 1);
        if (cancel) chat.handleAgentStop();
        browser.externalReplaceSessions([external]);
        assert.equal(render().activeAgentSession?.id, cancel ? external.id : draft.id);
        assert.deepEqual(loadAgentSessions().map(({ id }) => id), [external.id]);
        assert.equal(provider.mock.callCount(), 0);
      } finally {
        unlock();
        await pending;
      }

      const saved = loadAgentSessions();
      assert.equal(provider.mock.callCount(), cancel ? 0 : 1);
      assert.deepEqual(saved.find(({ id }) => id === external.id)?.messages, []);
      assert.deepEqual(saved.find(({ id }) => id === draft.id)?.messages.map(({ content }) => content),
        cancel ? undefined : ['从初始草稿发送首条消息', '完成']);
      assert.equal(render().activeAgentSession?.id, cancel ? external.id : draft.id);
    });
  }

  for (const initialConfig of ['valid', 'missing', 'invalid'] as const) {
    await t.test(`a queued first send keeps its ${initialConfig} provider settings through a profile switch`, async (child) => {
      const { browser, chat } = mount(child, null, false);
      const draft = chat.activeAgentSession;
      assert.ok(draft);
      const providerB = saveWebAiProfile({ id: 'b', baseUrl: 'https://other.example/v1', model: 'other', apiKey: 'key-b' });
      const providerA = { ...config, apiKey: 'key-a' };
      if (initialConfig === 'valid') saveWebAiProfile({ id: 'a', ...providerA });
      else if (initialConfig === 'missing') clearWebAiConfig();
      else writeWebAiConfig({ ...providerA, baseUrl: 'invalid-url' });

      const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
      let lockRequests = 0;
      installGlobal(child, 'navigator', { locks: {
        async request<T>(_key: string, write: () => T) {
          lockRequests++;
          await locked;
          return write();
        },
      } });
      const requests: Array<{ url: string; model: string; authorization: string | null; question: string }> = [];
      child.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const { messages, model } = JSON.parse(String(init.body));
        requests.push({ url, model, authorization: new Headers(init.headers).get('authorization'), question: messages.at(-1).content });
        return completion();
      });
      const question = '排队中的私人提问';
      const pending = chat.handleAgentSendMessage(question);
      try {
        assert.equal(lockRequests, 1);
        assert.equal(requests.length, 0);
        assert.equal(activateWebAiProfile(providerB.id)?.id, providerB.id);
        browser.emitStorage(WEB_AI_STORAGE_KEYS.activeProfileId);
      } finally {
        unlock();
        await pending;
      }

      const saved = browser.read();
      assert.equal(saved.id, draft.id);
      assert.equal(saved.messages[0]?.content, question);
      if (initialConfig === 'valid') {
        assert.deepEqual(requests, [{
          url: `${providerA.baseUrl}/chat/completions`, model: providerA.model, authorization: `Bearer ${providerA.apiKey}`, question,
        }]);
        assert.equal(saved.messages.at(-1)?.status, 'done');
      } else {
        assert.deepEqual(requests, []);
        assert.equal(saved.messages.at(-1)?.status, 'error');
        assert.equal(saved.messages.at(-1)?.errorMessage, '模型请求失败，请稍后重试。');
        assert.deepEqual(saved.apiHistory, []);
        assert.deepEqual(saved.apiHistoryTurnIds, []);
      }

      const nextQuestion = '切换后的新提问';
      await chat.handleAgentSendMessage(nextQuestion);
      assert.deepEqual(requests.at(-1), {
        url: `${providerB.baseUrl}/chat/completions`, model: providerB.model, authorization: `Bearer ${providerB.apiKey}`, question: nextQuestion,
      });
      assert.equal(browser.read().messages.at(-1)?.status, 'done');
    });
  }

  await t.test('a queued first send does not recreate a draft deleted after it appeared in storage', async (child) => {
    const { browser, chat, render } = mount(child, null, false);
    const draft = chat.activeAgentSession;
    assert.ok(draft);
    const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
    installGlobal(child, 'navigator', { locks: {
      async request<T>(_key: string, write: () => T) {
        await locked;
        return write();
      },
    } });
    const provider = child.mock.method(globalThis, 'fetch', async () => completion());
    const pending = chat.handleAgentSendMessage('从初始草稿发送首条消息');
    const external = createEmptyAgentSession(beta.id);
    browser.externalReplaceSessions([draft, external]);
    browser.externalReplaceSessions([external]);
    unlock();
    await pending;

    assert.equal(provider.mock.callCount(), 0);
    assert.deepEqual(loadAgentSessions().map(({ id }) => id), [external.id]);
    assert.equal(render().activeAgentSession?.id, external.id);
  });

  for (const action of ['stop', 'switch away and back', 'delete'] as const) {
    await t.test(`a queued send to a persisted session handles ${action} before the lock releases`, async (child) => {
      const { browser, chat } = mount(child, null);
      const other = createEmptyAgentSession();
      browser.externalReplaceSessions([browser.session, other]);
      const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
      installGlobal(child, 'navigator', { locks: {
        async request<T>(_key: string, write: () => T) {
          await locked;
          return write();
        },
      } });
      const provider = child.mock.method(globalThis, 'fetch', async () => completion());
      const question = '等待写锁期间发送的消息';
      const pending = chat.handleAgentSendMessage(question);
      try {
        if (action === 'switch away and back') {
          chat.setActiveAgentSessionId(other.id);
          chat.setActiveAgentSessionId(browser.session.id);
        } else {
          chat.handleAgentStop();
          if (action === 'delete') browser.externalReplaceSessions([other]);
        }
      } finally {
        unlock();
        await pending;
      }

      assert.equal(provider.mock.callCount(), 0);
      const saved = loadAgentSessions().find(({ id }) => id === browser.session.id);
      assert.deepEqual(saved?.messages.map(({ role, content, status, turnSequence }) => [role, content, status, turnSequence]),
        action === 'delete' ? undefined : action === 'stop' ? [
          ['user', question, undefined, undefined], ['assistant', '', 'stopped', 1],
        ] : []);
      assert.deepEqual(saved?.apiHistory, action === 'delete' ? undefined : []);
    });
  }

  for (const reason of ['insufficient_system_resource', 'aborted']) {
    await t.test(`a provider finish of ${reason} saves visible partial text without adding a replay turn`, async (child) => {
      const { browser, chat } = mount(child, null);
      browser.externalChatTurn(false);
      browser.externalReplaceSessions([{ ...browser.read(), apiHistoryTurnIds: ['external-assistant'] }]);
      const before = browser.read();
      const provider = pendingToolCall(child);
      const interruptedQuestion = '这条提问的回复中断了';
      const partial = '只收到一部分回复';
      const reasoning = '已收到部分思考';
      const pending = chat.handleAgentSendMessage(interruptedQuestion);
      await provider.requested;
      provider.send({ content: partial, reasoning_content: reasoning });
      provider.finish({}, reason);
      await pending;

      const saved = browser.read();
      const assistant = saved.messages.at(-1);
      assert.equal(assistant?.status, 'error');
      assert.equal(assistant.content, partial);
      assert.equal(assistant.reasoning, reasoning);
      assert.match(assistant.errorMessage ?? '', /中断/);
      assert.deepEqual(saved.apiHistory, before.apiHistory);
      assert.deepEqual(saved.apiHistoryTurnIds, before.apiHistoryTurnIds);

      await chat.handleAgentSendMessage('另一个问题');
      assert.equal(provider.bodies.length, 2);
      for (const interruptedText of [interruptedQuestion, partial, reasoning]) {
        assert.ok(!provider.bodies[1].includes(interruptedText));
      }
      assert.equal(browser.read().messages.at(-1)?.status, 'done');
    });
  }

  for (const toolRounds of [0, 8]) {
    await t.test(`DONE without a finish reason after ${toolRounds} tool rounds preserves only the visible reply`, async (child) => {
      const { browser, chat } = mount(child, null);
      browser.externalChatTurn(false);
      browser.externalReplaceSessions([{ ...browser.read(), apiHistoryTurnIds: ['external-assistant'] }]);
      const before = browser.read();
      const question = '中断轮次的提问';
      const partial = '只收到部分正文';
      const reasoning = '只收到部分推理';
      const bodies: string[] = [];
      child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        const body = String(init.body);
        const round = bodies.push(body);
        if (round <= toolRounds) return Response.json({ choices: [{ message: {
          tool_calls: [call(`interrupted-clock-${round}`, 'get_current_time')],
        }, finish_reason: 'tool_calls' }] });
        if (round > toolRounds + 1) return completion();
        assert.equal(Array.isArray(JSON.parse(body).tools), toolRounds === 0);
        const event = JSON.stringify({ choices: [{ delta: { content: partial, reasoning_content: reasoning }, finish_reason: null }] });
        return new Response(`data: ${event}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
      });

      await chat.handleAgentSendMessage(question);
      assert.equal(bodies.length, toolRounds + 1);
      const saved = browser.read();
      const assistant = saved.messages.at(-1);
      assert.equal(assistant?.status, 'error');
      assert.equal(assistant.content, partial);
      assert.equal(assistant.reasoning, reasoning);
      assert.match(assistant.errorMessage ?? '', /中断/);
      assert.deepEqual(assistant.toolTraces?.map(({ status }) => status), Array(toolRounds).fill('success'));
      const visible = chat.agentSessionsRef.current.find(({ id }) => id === saved.id)?.messages.at(-1);
      assert.equal(visible?.status, 'error');
      assert.equal(visible.content, partial);
      assert.equal(visible.reasoning, reasoning);
      assert.deepEqual(saved.apiHistory, before.apiHistory);
      assert.deepEqual(saved.apiHistoryTurnIds, before.apiHistoryTurnIds);

      await chat.handleAgentSendMessage('中断后继续提问');
      assert.equal(bodies.length, toolRounds + 2);
      for (const interruptedText of [question, partial, reasoning, 'interrupted-clock-']) {
        assert.ok(!bodies.at(-1)?.includes(interruptedText));
      }
      assert.equal(browser.read().messages.at(-1)?.status, 'done');
    });
  }

  await t.test('New Chat stays selected while storage and a queued write update the session list', async (child) => {
    const { browser, chat, render } = mount(child, alpha.id);
    browser.externalChatTurn(false);
    const populated = browser.read();
    const unrelated = createEmptyAgentSession(beta.id);
    browser.externalReplaceSessions([populated, unrelated]);
    const current = render();
    assert.equal(current.activeAgentSession?.id, populated.id);
    assert.ok(current.activeAgentSession.messages.length > 0);

    const { promise: priorLock, resolve: unlockPrior } = Promise.withResolvers<void>();
    const { promise: newChatLock, resolve: unlockNewChat } = Promise.withResolvers<void>();
    let requests = 0;
    installGlobal(child, 'navigator', { locks: {
      async request<T>(_key: string, write: () => T) {
        await (++requests === 1 ? priorLock : newChatLock);
        return write();
      },
    } });
    current.handleAgentSelectAttachedCase(alpha.id);
    current.handleAgentNewChat();

    const fresh = current.agentSessionsRef.current[0];
    assert.notEqual(fresh.id, populated.id);
    assert.notEqual(fresh.id, unrelated.id);
    assert.equal(fresh.attachedCaseId, alpha.id);
    assert.deepEqual(fresh.messages, []);
    assert.equal(loadActiveAgentSessionId(), populated.id);
    assert.equal(render().activeAgentSession?.id, fresh.id);
    assert.deepEqual(loadAgentSessions().map(({ id }) => id), [populated.id, unrelated.id]);

    browser.emitStorage();
    assert.equal(render().activeAgentSession?.id, fresh.id);
    unlockPrior();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(browser.read().id, populated.id);
    assert.equal(render().activeAgentSession?.id, fresh.id);
    assert.ok(!loadAgentSessions().some(({ id }) => id === fresh.id));

    const fetch = child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      const body = String(init.body);
      assert.ok(body.includes(alpha.id));
      assert.ok(!body.includes(beta.id) && !body.includes(beta.name));
      return completion();
    });
    const pending = render().handleAgentSendMessage('查看新对话的档案');
    assert.equal(fetch.mock.callCount(), 0);
    unlockNewChat();
    await pending;

    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(loadActiveAgentSessionId(), fresh.id);
    const saved = loadAgentSessions();
    assert.equal(render().activeAgentSession?.id, fresh.id);
    assert.deepEqual(saved.find(({ id }) => id === fresh.id)?.messages.map(({ content }) => content), ['查看新对话的档案', '完成']);
    assert.deepEqual(saved.find(({ id }) => id === unrelated.id)?.messages, []);
  });

  for (const emit of [true, false]) {
    await t.test(`detach and reattach revokes the original turn during SSE with ${emit ? 'a delayed' : 'no'} storage event`, async (child) => {
      const { browser, chat } = mount(child, alpha.id);
      browser.externalAttach(alpha.id);
      assert.equal(browser.read().attachmentVersion, 1);
      const provider = pendingToolCall(child);
      const pending = chat.handleAgentSendMessage('查看当前档案');
      assert.ok((await provider.requested).includes(alpha.id));
      const content = `已读取 ${alpha.name} 的档案`;
      const reasoning = `出生地 ${alpha.birthPlace}`;
      provider.send({ content, reasoning_content: reasoning, tool_calls: [{ ...listCall, index: 0 }] });
      await new Promise<void>((resolve) => setImmediate(resolve));
      browser.flushFrame();
      assert.equal(chat.agentSessionsRef.current[0].messages.at(-1)?.content, content);
      assert.equal(chat.agentSessionsRef.current[0].messages.at(-1)?.reasoning, reasoning);
      assert.equal(chat.agentSessionsRef.current[0].messages.at(-1)?.toolTraces?.[0]?.name, listCall.function.name);

      browser.externalAttach(null);
      browser.externalAttach(alpha.id);
      assert.equal(browser.read().attachmentVersion, 3);
      if (emit) browser.emitStorage();
      provider.finish({});
      await pending;

      assert.equal(provider.bodies.length, 1);
      const saved = browser.read();
      assert.equal(saved.attachedCaseId, alpha.id);
      assert.equal(saved.attachmentVersion, 3);
      const assistant = saved.messages.at(-1);
      assert.equal(assistant?.status, 'stopped');
      assert.equal(assistant.content, '');
      assert.equal(assistant.reasoning, undefined);
      assert.deepEqual(assistant.toolTraces, []);
      assert.deepEqual(saved.apiHistory, []);
    });
  }

  for (const clearKey of [false, true]) {
    await t.test(clearKey ? 'profile storage key removed during SSE' : 'profile deleted during SSE with a stale React snapshot', async (child) => {
      const { browser, chat } = mount(child, alpha.id);
      const provider = pendingToolCall(child);
      const pending = chat.handleAgentSendMessage('查看当前档案');
      assert.ok((await provider.requested).includes(alpha.id));
      browser.deleteProfile(clearKey);
      assert.equal(browser.read().attachedCaseId, alpha.id);
      provider.finish();
      await pending;
      assert.equal(provider.bodies.length, 1);
      const saved = browser.read();
      assert.equal(saved.messages.at(-1)?.status, 'stopped');
      assert.ok(saved.messages.at(-1)?.toolTraces?.every(({ status }) => status === 'running'));
      assert.deepEqual(saved.apiHistory, []);
    });
  }

  await t.test('a newer detach supersedes a failed switch through a storage event', async (child) => {
    const { browser, chat } = mount(child, null);
    browser.rejectWrites(true);
    chat.handleAgentSelectAttachedCase(beta.id);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);
    assert.equal(browser.read().attachedCaseId, null);
    browser.externalAttach(beta.id, true);
    browser.externalAttach(null, true);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, null);

    browser.rejectWrites(false);
    const fetch = child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      assert.ok(!String(init.body).includes(beta.id));
      return completion();
    });
    await chat.handleAgentSendMessage('继续');
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(browser.read().attachedCaseId, null);
  });

  await t.test('a live read revokes a failed switch during SSE without receiving a storage event', async (child) => {
    const { browser, chat } = mount(child, alpha.id);
    browser.rejectWrites(true);
    chat.handleAgentSelectAttachedCase(beta.id);
    assert.equal(browser.read().attachedCaseId, alpha.id);
    const provider = pendingToolCall(child);
    const pending = chat.handleAgentSendMessage('查看新选中的档案');
    assert.ok((await provider.requested).includes(beta.id));
    browser.externalAttach(beta.id);
    browser.externalAttach(null);
    browser.rejectWrites(false);
    provider.finish();
    await pending;
    assert.equal(provider.bodies.length, 1);
    assert.equal(browser.read().attachedCaseId, null);
    assert.equal(browser.read().messages.at(-1)?.status, 'stopped');
    assert.deepEqual(browser.read().apiHistory, []);
  });

  for (const emit of [true, false]) {
    for (const { base, selection, name } of [
      { base: null, selection: beta.id, name: 'stale switch after remote detach' },
      { base: alpha.id, selection: null, name: 'stale detach after remote reattachment' },
    ]) {
      await t.test(`${name} during SSE with ${emit ? 'a delayed' : 'no'} storage event`, async (child) => {
        const { browser, chat } = mount(child, base);
        browser.rejectWrites(true);
        chat.handleAgentSelectAttachedCase(selection);
        assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, selection);
        assert.equal(browser.read().attachmentVersion, undefined);
        const provider = pendingToolCall(child);
        const pending = chat.handleAgentSendMessage('查看当前档案');
        const first = await provider.requested;
        assert.equal(first.includes(beta.id), selection === beta.id);
        assert.ok(!first.includes(alpha.id));

        browser.externalAttach(selection);
        browser.externalAttach(base);
        if (emit) browser.emitStorage();
        browser.rejectWrites(false);
        provider.finish();
        await pending;

        assert.equal(browser.read().attachedCaseId, base);
        assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, base);
        assert.equal(browser.read().attachmentVersion, 2);
        assert.ok(provider.bodies.every((body) => !body.includes(beta.name)));
        assert.equal(provider.bodies.length, 1);
        assert.equal(browser.read().messages.at(-1)?.status, 'stopped');
        assert.deepEqual(browser.read().apiHistory, []);

        await chat.handleAgentSendMessage('继续');
        assert.equal(provider.bodies.at(-1)?.includes(alpha.id), base === alpha.id);
        assert.ok(!provider.bodies.at(-1)?.includes(beta.id));
        assert.equal(browser.read().attachmentVersion, 2);
      });
    }
  }

  for (const locallySaved of [true, false]) {
    await t.test(`a pending attachment ${locallySaved ? 'survives its own commit' : 'is revoked by a matching external commit'}`, async (child) => {
      const { browser, chat } = mount(child, alpha.id);
      browser.rejectWrites(true);
      chat.handleAgentSelectAttachedCase(beta.id);
      const provider = pendingToolCall(child);
      const pending = chat.handleAgentSendMessage('查看新选中的档案');
      assert.ok((await provider.requested).includes(beta.id));
      assert.equal(browser.read().attachedCaseId, alpha.id);
      browser.rejectWrites(false);

      if (locallySaved) chat.addAgentSession(createEmptyAgentSession());
      else browser.externalAttach(beta.id);
      assert.equal(loadAgentSessions().find(({ id }) => id === browser.session.id)?.attachmentVersion, 1);
      provider.finish();
      await pending;

      assert.equal(provider.bodies.length, locallySaved ? 2 : 1);
      const saved = loadAgentSessions().find(({ id }) => id === browser.session.id);
      assert.equal(saved?.attachedCaseId, beta.id);
      assert.equal(saved.attachmentVersion, 1);
      assert.equal(saved.messages.at(-1)?.status, locallySaved ? 'done' : 'stopped');
      if (!locallySaved) assert.deepEqual(saved.apiHistory, []);
    });
  }

  await t.test('same-case selections advance the version and supersede a queued switch', async (child) => {
    const { browser, chat } = mount(child, alpha.id);
    chat.handleAgentSelectAttachedCase(alpha.id);
    assert.equal(browser.read().attachmentVersion, 1);

    const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
    installGlobal(child, 'navigator', { locks: {
      async request<T>(_key: string, write: () => T) {
        await locked;
        return write();
      },
    } });
    chat.handleAgentSelectAttachedCase(beta.id);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);
    browser.externalAttach(alpha.id);
    const fetch = child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      assert.ok(String(init.body).includes(alpha.id));
      return completion();
    });
    const pending = chat.handleAgentSendMessage('继续');
    unlock();
    await pending;

    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(browser.read().attachedCaseId, alpha.id);
    assert.equal(browser.read().attachmentVersion, 2);
  });

  await t.test('a differing legacy attachment supersedes a failed switch without a new version', async (child) => {
    const { browser, chat } = mount(child, alpha.id);
    browser.rejectWrites(true);
    chat.handleAgentSelectAttachedCase(beta.id);
    browser.externalLegacyAttach(null);
    browser.rejectWrites(false);
    const fetch = child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      const body = String(init.body);
      assert.ok(!body.includes(alpha.id) && !body.includes(beta.id));
      return completion();
    });
    await chat.handleAgentSendMessage('继续');
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(browser.read().attachedCaseId, null);
    assert.equal(browser.read().attachmentVersion, undefined);
  });

  await t.test('restoring a deleted detached session does not revive a failed attach', async (child) => {
    const { browser, chat } = mount(child, null);
    browser.rejectWrites(true);
    chat.handleAgentSelectAttachedCase(beta.id);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);
    const backup = browser.read();
    assert.equal(backup.attachedCaseId, null);

    browser.externalReplaceSessions([]);
    assert.ok(chat.agentSessionsRef.current.every(({ id }) => id !== backup.id));
    browser.externalReplaceSessions([backup]);

    assert.equal(chat.agentSessionsRef.current[0].id, backup.id);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, null);
  });

  await t.test('observing a legacy attach to the selected case retires the failed attach before a legacy detach', async (child) => {
    const { browser, chat } = mount(child, null);
    browser.rejectWrites(true);
    chat.handleAgentSelectAttachedCase(beta.id);
    assert.equal(browser.read().attachedCaseId, null);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);

    browser.externalLegacyAttach(beta.id, true);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);
    browser.externalLegacyAttach(null, true);

    assert.equal(browser.read().attachmentVersion, undefined);
    assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, null);
  });

  for (const { change, retry } of [
    { change: 'detach', retry: false },
    { change: 'delete profile', retry: false },
    { change: 'detach and reattach', retry: false },
    { change: 'detach', retry: true },
    { change: 'detach and reattach', retry: true },
  ]) {
    await t.test(`a ${retry ? 'retried' : 'queued'} final write stops after an unseen ${change}`, async (child) => {
      const { browser, chat } = mount(child, alpha.id);
      const { promise: queued, resolve: markQueued } = Promise.withResolvers<void>();
      const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
      let requests = 0;
      installGlobal(child, 'navigator', { locks: {
        async request<T>(_key: string, write: () => T) {
          if (++requests === 2) {
            markQueued();
            await locked;
          }
          return write();
        },
      } });
      const privateReply = `已分析 ${alpha.name} 的档案`;
      const fetch = child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        assert.ok(String(init.body).includes(alpha.id));
        return Response.json({ choices: [{ message: { content: privateReply }, finish_reason: 'stop' }] });
      });

      const pending = chat.handleAgentSendMessage('查看当前档案');
      await Promise.race([queued, pending]);
      assert.equal(requests, 2);
      assert.equal(fetch.mock.callCount(), 1);
      assert.equal(browser.read().messages.at(-1)?.content, '');

      if (retry) {
        browser.rejectWrites(true);
        unlock();
        await pending;
        assert.equal(chat.agentSessionsRef.current[0].messages.at(-1)?.status, 'done');
        assert.equal(browser.read().messages.at(-1)?.content, '');
      }

      if (change === 'delete profile') browser.deleteProfile(false);
      else {
        browser.externalAttach(null);
        if (change === 'detach and reattach') browser.externalAttach(alpha.id);
      }
      if (retry) {
        browser.rejectWrites(false);
        chat.addAgentSession(createEmptyAgentSession());
        assert.equal(requests, 3);
      } else {
        assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, alpha.id);
        unlock();
        await pending;
      }

      const saved = loadAgentSessions().find(({ id }) => id === browser.session.id);
      assert.ok(saved);
      assert.equal(saved.attachedCaseId, change === 'detach' ? null : alpha.id);
      const assistant = saved.messages.at(-1);
      assert.equal(assistant?.status, 'stopped');
      assert.equal(assistant.content, '');
      assert.deepEqual(saved.apiHistory, []);
    });
  }

  await t.test('a chat-only commit preserves a detach queued behind the write lock', async (child) => {
    const { browser, chat } = mount(child, alpha.id);
    const { promise: locked, resolve: unlock } = Promise.withResolvers<void>();
    installGlobal(child, 'navigator', { locks: {
      async request<T>(_key: string, write: () => T) {
        await locked;
        return write();
      },
    } });
    const bodies: string[] = [];
    child.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return completion();
    });

    chat.handleAgentSelectAttachedCase(null);
    const pending = chat.handleAgentSendMessage('解绑后继续');
    browser.externalChatTurn(true);
    const external = browser.read();
    const localCaseId = chat.agentSessionsRef.current[0].attachedCaseId;
    unlock();
    await pending;

    assert.equal(external.attachedCaseId, alpha.id);
    assert.ok(external.updatedAt > browser.session.updatedAt);
    assert.equal(bodies.length, 1);
    assert.deepEqual(alphaFields.filter((field) => bodies.some((body) => body.includes(field))), []);
    assert.equal(localCaseId, null);
    const saved = browser.read();
    assert.equal(saved.attachedCaseId, null);
    assert.equal(saved.attachmentVersion, 1);
    assert.deepEqual(saved.messages.map(({ content }) => content), ['跨标签页提问', '跨标签页回复', '解绑后继续', '完成']);
  });

  for (const emit of [true, false]) {
    await t.test(`a chat-only commit preserves a failed detach during SSE ${emit ? 'with' : 'without'} a storage event`, async (child) => {
      const { browser, chat } = mount(child, alpha.id);
      browser.rejectWrites(true);
      chat.handleAgentSelectAttachedCase(null);
      const provider = pendingToolCall(child);
      const pending = chat.handleAgentSendMessage('解绑后继续');
      await provider.requested;

      browser.externalChatTurn(emit);
      const external = browser.read();
      const localCaseId = chat.agentSessionsRef.current[0].attachedCaseId;
      browser.rejectWrites(false);
      provider.finish();
      await pending;

      assert.equal(external.attachedCaseId, alpha.id);
      assert.ok(external.updatedAt > browser.session.updatedAt);
      assert.equal(provider.bodies.length, 2);
      assert.deepEqual(alphaFields.filter((field) => provider.bodies.some((body) => body.includes(field))), []);
      assert.equal(localCaseId, null);
      const saved = browser.read();
      assert.equal(saved.attachedCaseId, null);
      assert.equal(saved.attachmentVersion, 1);
      assert.deepEqual(saved.messages.map(({ content }) => content), ['跨标签页提问', '跨标签页回复', '解绑后继续', '完成']);
      assert.equal(saved.messages.at(-1)?.status, 'done');
    });
  }

  await t.test('syncDraftAttachedCase updates untouched drafts without overriding manual choices or persisted sessions', async (suite) => {
    await suite.test('untouched draft follows syncDraftAttachedCase until manually selected', (child) => {
      const { chat } = mount(child, null, false);
      chat.syncDraftAttachedCase(beta.id);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);
      chat.syncDraftAttachedCase(null);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, null);

      chat.handleAgentSelectAttachedCase(alpha.id);
      chat.syncDraftAttachedCase(beta.id);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, alpha.id);
    });

    await suite.test('manually detached draft stays detached across syncDraftAttachedCase', (child) => {
      const { chat } = mount(child, null, false);
      chat.handleAgentSelectAttachedCase(null);
      chat.syncDraftAttachedCase(beta.id);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, null);
    });

    await suite.test('persisted session ignores syncDraftAttachedCase', (child) => {
      const { chat } = mount(child, alpha.id, true);
      chat.syncDraftAttachedCase(beta.id);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, alpha.id);
    });

    await suite.test('home ignores stale persisted empty or offline sessions and starts with active case draft', (child) => {
      const browser = installBrowser(child, alpha.id, true);
      setActiveCaseId(beta.id);
      child.after(renderer.reset);
      const chat = renderer.render(() => useAgentChat({
        activeRoute: 'home', activeDomainHint: 'home', personalCases: [alpha, beta], onlineAiActive: false,
      }));
      assert.notEqual(chat.activeAgentSession?.id, browser.session.id);
      assert.equal(chat.activeAgentSession?.attachedCaseId, beta.id);

      chat.syncDraftAttachedCase(alpha.id);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, alpha.id);

      chat.handleAgentSelectAttachedCase(beta.id);
      chat.syncDraftAttachedCase(alpha.id);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, beta.id);
    });
  });
});

test('a provider switch rewrites private call IDs and preserves authorized tool pairs', async (t) => {
  const tagged = (id: string) => '\x1emingyu:agent-turn:v1:' + JSON.stringify({ text: '看盘', attachedCaseIds: [id] });
  const toolGroup = (...tool_calls: ReturnType<typeof call>[]): AgentApiMessage[] => [
    { role: 'assistant', content: null, tool_calls },
    ...tool_calls.map(({ id, function: { name } }) => ({
      role: 'tool' as const, tool_call_id: id, name, content: JSON.stringify({ profile: alpha.name }),
    })),
  ];
  const privateId = `call_${alpha.name}_123`;
  const authorized = toolGroup(call('redacted-call-1', 'calculate', { caseId: beta.id }));
  authorized[1] = { role: 'tool', tool_call_id: 'redacted-call-1', name: 'calculate', content: JSON.stringify({ profile: beta.name }) };
  const history: AgentApiMessage[] = [
    { role: 'user', content: tagged(beta.id) }, ...authorized,
    { role: 'user', content: tagged(alpha.id) },
    ...toolGroup(call(privateId, 'list_personal_cases'), call(`chart_${alpha.name}`, 'calculate', { name: alpha.name })),
    ...toolGroup(call(privateId, 'reprompt', { question: alpha.name })),
    { role: 'user', content: '列出工具' },
    ...toolGroup(call(`legacy_${alpha.name}`, 'list_methods', { category: 'divination' })),
  ];
  const original = structuredClone(history);
  const outbound: AgentApiMessage[][] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, config.baseUrl + '/chat/completions');
    const messages: AgentApiMessage[] = JSON.parse(String(init.body)).messages;
    assert.ok(!JSON.stringify(messages).includes(alpha.name));
    outbound.push(messages.slice(1, -1));
    return completion();
  });
  for (let i = 0; i < 2; i++) {
    await runAgentTurn({ config, userText: '继续', priorApiHistory: history, attachedCase: beta, callbacks: { onAssistantUpdate() {} } });
  }
  assert.deepEqual(outbound[0], outbound[1]);
  assert.deepEqual(outbound[0].slice(1, 3), authorized);
  assert.deepEqual(history, original);
  const redactedHistory = outbound[0].slice(3);
  const callIds = redactedHistory.flatMap((message) => message.role === 'assistant' ? message.tool_calls?.map(({ id }) => id) ?? [] : []);
  const results = redactedHistory.filter((message) => message.role === 'tool');
  assert.deepEqual(callIds, ['redacted-call-2', 'redacted-call-3', 'redacted-call-4', 'redacted-call-5']);
  assert.deepEqual(results.map(({ tool_call_id }) => tool_call_id), callIds);
  for (const result of results.slice(0, -1)) {
    assert.deepEqual(JSON.parse(result.content), { redacted: true, reason: '该档案已从当前对话解绑' });
  }
  assert.equal(JSON.parse(results.at(-1)!.content).categories[0].id, 'divination');
});

const env = { ASSETS: { fetch: async () => new Response('') } };
const accept = 'application/json, text/event-stream';

function post(path: string, payload: object) {
  return worker.fetch(new Request(service + path, {
    method: 'POST', headers: { origin: service, 'content-type': 'application/json', accept }, body: JSON.stringify(payload),
  }), env);
}

test('MCP 405 responses advertise POST, DELETE, and OPTIONS', async () => {
  const request = (method: string) => worker.fetch(new Request(service + '/mcp', {
    method, headers: { origin: service, accept, 'mcp-protocol-version': '2025-03-26' },
  }), env);
  for (const method of ['PUT', 'HEAD', 'PATCH', 'GET']) {
    const response = await request(method);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST, DELETE, OPTIONS', method);
    assert.equal(response.headers.get('access-control-allow-origin'), service);
    if (method !== 'HEAD') assert.equal((await response.json()).error.code, -32000);
  }
  assert.equal((await request('DELETE')).status, 200);
  assert.equal((await request('OPTIONS')).status, 204);
  const response = await post('/mcp', {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'r9-test', version: '1' } },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.protocolVersion, '2025-03-26');
});

test('CLI stdin method null reaches shared validation even with --method', async () => {
  const method = 'xiaoliuren';
  const input = { question: '测试日程', currentTime };
  const full = await post('/api/calculate', { method, input });
  const compact = await post('/api/calculate', { method, input, responseMode: 'compact' });
  assert.equal(full.status, 200);
  assert.equal(compact.status, 200);
  const result = await full.json();
  const { repromptToken } = await compact.json();
  assert.equal(typeof repromptToken, 'string');
  const cli = (payload: object, ...args: string[]) => spawnSync(process.execPath,
    ['--import', 'tsx', 'src/cli.ts', 'reprompt', '--stdin', ...args], {
      encoding: 'utf8', input: JSON.stringify(payload), timeout: 30_000,
    });
  const options = { question: '继续追问', currentTime };
  for (const source of [{ result }, { repromptToken }]) {
    const payload = { ...source, ...options, method: null };
    const response = await post('/api/prompt', payload);
    assert.equal(response.status, 400);
    const { code, path } = await response.json();
    assert.deepEqual({ code, path }, { code: 'UNSUPPORTED_METHOD', path: 'method' });
    const mcp = await post('/mcp?mode=router', {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: payload },
    });
    const mcpResult = (await mcp.json()).result;
    assert.equal(mcpResult.isError, true);
    assert.equal(mcpResult.structuredContent.code, code);
    assert.equal(mcpResult.structuredContent.path, path);
    for (const args of [['--method', method], [method]]) {
      const command = cli(payload, ...args);
      assert.ifError(command.error);
      assert.equal(command.status, 1, command.stdout);
      assert.equal(command.stdout, '');
      const error = JSON.parse(command.stderr);
      assert.equal(error.code, code);
      assert.equal(error.path, path);
    }
  }
  const omitted = cli({ repromptToken, ...options }, '--method', method);
  assert.equal(omitted.status, 0, omitted.stderr);
  assert.equal(JSON.parse(omitted.stdout).method, method);
  const conflicting = cli({ result, ...options, method }, '--method', 'tarot');
  assert.equal(conflicting.status, 1);
  assert.equal(JSON.parse(conflicting.stderr).code, 'REPROMPT_METHOD_MISMATCH');
});

test('readStoredPersonalCaseAvailability honors per-case deletion tombstones and split records', () => {
  const store = new Map<string, string>();
  const storage = {
    get length() { return store.size; },
    clear() { store.clear(); },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  } satisfies Storage;

  const legacyPrefix = 'mingyu.v2.personalCase:';
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([alpha]));
  storage.setItem(legacyPrefix + alpha.id, 'null');
  assert.deepEqual(readStoredPersonalCaseAvailability(alpha.id, storage), { hasStorage: true, available: false });

  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([]));
  storage.setItem(legacyPrefix + beta.id, JSON.stringify(beta));
  assert.deepEqual(readStoredPersonalCaseAvailability(beta.id, storage), { hasStorage: true, available: true });
});
