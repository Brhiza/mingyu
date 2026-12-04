import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import type { AgentApiMessage } from '../../src/ai';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { runAgentTurn } from '../../src/web/web-agent';
import { WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import {
  AGENT_SESSIONS_STORAGE_KEY,
  commitAgentSessions,
  createEmptyAgentSession,
  loadAgentSessions,
  type AgentChatSession,
} from '../../src/web/web-agent-storage';
import worker from '../../src/worker';

const config = { baseUrl: 'https://provider.example/v1', model: 'agent' };
const service = 'https://mingyu.example';
const currentTime = '2026-06-15T12:00:00+08:00';
const alpha = createDefaultPersonalCase({
  id: 'alpha-profile', name: '甲档案独有姓名', birthPlace: '甲档案独有出生地',
  year: '1971', month: '11', day: '23', birthHour: '13', birthMinute: '47',
});
const beta = createDefaultPersonalCase({ id: 'beta-profile', name: '乙档案独有姓名' });
const redacted = { redacted: true, reason: '该档案已从当前对话解绑' };

const toolCall = (id: string, name: string, args: object) => ({
  id, type: 'function' as const, function: { name, arguments: JSON.stringify(args) },
});
const catalog = toolCall('catalog', 'list_methods', { category: 'divination' });
const listPersonal = toolCall('personal', 'list_personal_cases', {});
const calculateAlpha = toolCall('private-chart', 'calculate', { method: 'bazi', input: { caseId: alpha.id, currentTime } });
const completion = (message: object, finish_reason = 'stop') => Response.json({ choices: [{ message, finish_reason }] });
const withTools = (...tool_calls: ReturnType<typeof toolCall>[]) => completion({ tool_calls }, 'tool_calls');
const event = (delta: object, finish_reason: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
const sse = (body: BodyInit) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });

function requestMessages(init: RequestInit): AgentApiMessage[] {
  return JSON.parse(String(init.body)).messages;
}

function toolOutputs(messages: readonly AgentApiMessage[]) {
  return new Map(messages.flatMap((message) => message.role === 'tool'
    ? [[message.tool_call_id, JSON.parse(message.content)] as const] : []));
}

function run(options: Partial<Parameters<typeof runAgentTurn>[0]> = {}) {
  return runAgentTurn({
    config, userText: '请继续分析', priorApiHistory: [], attachedCase: null,
    callbacks: { onAssistantUpdate() {} }, ...options,
  });
}

function storedHistory(history: AgentApiMessage[], attachedCaseId: string | null) {
  let value: string | null = null;
  const storage = {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  } as unknown as Storage;
  assert.ok(commitAgentSessions(() => [{ ...createEmptyAgentSession(attachedCaseId), apiHistory: history }], storage));
  return loadAgentSessions(storage)[0].apiHistory;
}

function setGlobal(t: TestContext, key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
}

// Run the hook's effects and event handlers against real storage and the real agent.
function hookRenderer(t: TestContext) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups: Array<() => void> = [];
  let index = 0;
  const slot = <T>(initial: () => T): T => {
    const key = index++;
    if (!(key in slots)) slots[key] = initial();
    return slots[key] as T;
  };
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
  setGlobal(t, 'r8AgentHooks', hooks);
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'react' && context.parentURL?.endsWith('/useAgentChat.ts')) {
        const source = `export const { ${Object.keys(hooks).join(', ')} } = globalThis.r8AgentHooks;`;
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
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

function installBrowser(t: TestContext, session: AgentChatSession) {
  const values = new Map([
    [AGENT_SESSIONS_STORAGE_KEY, JSON.stringify([session])],
    [WEB_AI_STORAGE_KEYS.baseUrl, config.baseUrl],
    [WEB_AI_STORAGE_KEYS.model, config.model],
  ]);
  let rejectWrites = false;
  const window = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem(key: string, value: string) {
        if (rejectWrites && key === AGENT_SESSIONS_STORAGE_KEY) {
          throw new DOMException('storage is full', 'QuotaExceededError');
        }
        values.set(key, value);
      },
    },
  });
  const notices: string[] = [];
  window.addEventListener('mingyu:toast', (event) => {
    notices.push((event as CustomEvent<{ message: string }>).detail.message);
  });
  setGlobal(t, 'window', window);
  setGlobal(t, 'requestAnimationFrame', () => 1);
  setGlobal(t, 'cancelAnimationFrame', () => {});
  return {
    notices,
    rejectWrites(value: boolean) { rejectWrites = value; },
    read: () => loadAgentSessions()[0],
    externalWrite(next: AgentChatSession, emit: boolean) {
      values.set(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify([next]));
      if (emit) window.dispatchEvent(Object.assign(new Event('storage'), { key: AGENT_SESSIONS_STORAGE_KEY }));
    },
  };
}

test('chat hook stays detached after a failed write and checks storage during a stream', async (t) => {
  const renderer = hookRenderer(t);
  const { useAgentChat } = await import('../../src/app/hooks/useAgentChat');
  const mount = (child: TestContext) => {
    const session = createEmptyAgentSession(alpha.id);
    const browser = installBrowser(child, session);
    child.after(renderer.reset);
    const render = () => renderer.render(() => useAgentChat({
      initialChatSessionId: session.id, activeRoute: 'home', activeDomainHint: 'home', personalCases: [alpha, beta],
    }));
    return { browser, render };
  };

  for (const selection of [null, beta.id]) {
    await t.test(selection ? 'failed switch uses only the newly selected case' : 'failed detach never rereads the stale case', async (child) => {
      const { browser, render } = mount(child);
      browser.rejectWrites(true);
      const chat = render();
      chat.handleAgentSelectAttachedCase(selection);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, selection);
      await Promise.resolve();
      await Promise.resolve();
      assert.match(browser.notices[0], /档案选择暂未保存/);
      assert.equal(browser.read().attachedCaseId, alpha.id);
      browser.externalWrite({ ...browser.read(), title: '跨标签页更新' }, true);
      assert.equal(chat.agentSessionsRef.current[0].attachedCaseId, selection);

      const bodies: AgentApiMessage[][] = [];
      child.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        bodies.push(requestMessages(init));
        return bodies.length === 1 ? withTools(listPersonal, calculateAlpha) : completion({ content: '完成' });
      });
      // The event handler still has the render closure that originally showed Alpha.
      await chat.handleAgentSendMessage('测试修改档案');
      assert.equal(bodies.length, 2);
      assert.ok(!JSON.stringify(bodies[0]).includes(alpha.id));
      assert.ok(!JSON.stringify(bodies).includes(alpha.name));
      const outputs = toolOutputs(bodies[1]);
      if (selection) assert.deepEqual(outputs.get('personal').cases.map(({ id }: { id: string }) => id), [beta.id]);
      else assert.match(outputs.get('personal').error, /请先附加/);
      assert.match(outputs.get('private-chart').error, /本轮已附加/);
      assert.equal(chat.agentSessionsRef.current[0].messages.at(-1)?.status, 'done');
      assert.equal(browser.read().attachedCaseId, alpha.id);

      browser.rejectWrites(false);
      await render().handleAgentSendMessage('存储恢复后继续');
      assert.equal(browser.read().attachedCaseId, selection);
    });
  }

  await t.test('other tab detaches before SSE tool calls arrive, even without a storage event', async (child) => {
    const { browser, render } = mount(child);
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    let resolveFetch!: () => void;
    const fetched = new Promise<void>((resolve) => { resolveFetch = resolve; });
    const upstream = sse(new ReadableStream<Uint8Array>({
      start(controller) { stream = controller; },
    }));
    const fetchMock = child.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      assert.ok(String(init.body).includes(alpha.id));
      resolveFetch();
      return upstream;
    });
    const pending = render().handleAgentSendMessage('查看已附加档案');
    await fetched;
    browser.externalWrite({ ...browser.read(), attachedCaseId: null }, false);
    stream.enqueue(new TextEncoder().encode(event({
      tool_calls: [listPersonal, calculateAlpha].map((call, index) => ({ ...call, index })),
    }, 'tool_calls') + 'data: [DONE]\n\n'));
    stream.close();
    await pending;
    assert.equal(fetchMock.mock.callCount(), 1);
    const saved = browser.read();
    assert.equal(saved.attachedCaseId, null);
    assert.equal(saved.messages.at(-1)?.status, 'stopped');
    assert.ok(saved.messages.at(-1)?.toolTraces?.every(({ status }) => status === 'running'));
    assert.deepEqual(saved.apiHistory, []);
  });
});

test('live attachment is rechecked immediately before local tools and subsequent provider requests', async (t) => {
  for (const revokeAt of ['正在执行', '已完成']) {
    await t.test(revokeAt, async (child) => {
      let allowedCaseIds = [alpha.id];
      const fetchMock = child.mock.method(globalThis, 'fetch', async () => withTools(listPersonal));
      let profilesRead = 0;
      const monitored = { ...alpha, get name() { profilesRead++; return alpha.name; } };
      await assert.rejects(run({
        attachedCase: monitored,
        getAllowedCaseIds: () => allowedCaseIds,
        callbacks: { onAssistantUpdate({ statusText }) {
          if (statusText?.startsWith(revokeAt)) allowedCaseIds = [];
        } },
      }), { name: 'AbortError' });
      assert.equal(fetchMock.mock.callCount(), 1);
      assert.equal(Boolean(profilesRead), revokeAt === '已完成');
    });
  }
});

test('stored two-case turn redacts both chart overrides and schema echoes after detaching either case', async (t) => {
  const inline = toolCall('inline', 'calculate', {
    method: 'bazi',
    input: {
      caseId: beta.id,
      question: `请看 ${alpha.name}`,
      birth: { year: 1971, month: 11, day: 23, timezone: 8, clock: { kind: 'exact', hour: 13, minute: 47 } },
      currentTime,
    },
  });
  const schemaError = toolCall('schema-error', 'get_method_schema', { method: alpha.name });
  const schema = toolCall('schema', 'get_method_schema', { method: 'tarot' });
  let first = true;
  let captured: AgentApiMessage[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    captured = requestMessages(init);
    if (first) {
      first = false;
      return withTools(inline, schemaError, schema, catalog);
    }
    return completion({ content: alpha.name, reasoning_content: alpha.birthPlace });
  });

  const turn = await run({ attachedCase: beta, attachedPartnerCase: alpha });
  const outputs = toolOutputs(captured);
  assert.equal(outputs.get('inline')?.method, 'bazi');
  assert.match(outputs.get('inline').promptText, /1971/);
  assert.match(outputs.get('schema-error').error, new RegExp(alpha.name));
  assert.ok(outputs.get('schema').inputSchema);
  assert.ok(outputs.get('catalog').categories.length);

  const reloaded = storedHistory(turn.nextApiHistory, beta.id);
  const original = structuredClone(reloaded);
  await run({ priorApiHistory: reloaded, attachedCase: beta, attachedPartnerCase: alpha });
  const sameScope = toolOutputs(captured);
  assert.equal(sameScope.get('inline').repromptToken, outputs.get('inline').repromptToken);
  for (const id of ['schema-error', 'schema', 'catalog']) assert.deepEqual(sameScope.get(id), outputs.get(id));
  assert.equal(captured[1].content, '请继续分析');

  for (const attachedCase of [beta, null]) {
    await run({ priorApiHistory: reloaded, attachedCase });
    const outbound = JSON.stringify(captured);
    for (const secret of [alpha.id, alpha.name, alpha.birthPlace, '1971', outputs.get('inline').repromptToken]) {
      assert.ok(!outbound.includes(secret), secret);
    }
    const results = toolOutputs(captured);
    for (const id of ['inline', 'schema-error', 'schema', 'catalog']) assert.equal(results.get(id), undefined, id);
    const redactedIds = ['redacted-call-1', 'redacted-call-2', 'redacted-call-3'];
    for (const id of redactedIds) assert.deepEqual(results.get(id), redacted, id);
    assert.deepEqual(results.get('redacted-call-4'), outputs.get('catalog'));
    const historyCalls = captured.flatMap((message) => message.role === 'assistant' ? message.tool_calls ?? [] : []);
    assert.deepEqual(historyCalls.map(({ id }) => id), [...redactedIds, 'redacted-call-4']);
    for (const call of historyCalls.slice(0, 3)) assert.equal(call.function.arguments, '{}');
  }
  assert.deepEqual(reloaded, original);
});

test('legacy saved analyze and schema tool output is denied without trustworthy turn provenance', async (t) => {
  const legacyCalls = [
    toolCall('analysis', 'analyze_bazi', { birthPlace: alpha.birthPlace }),
    toolCall('schema', 'get_method_schema', { method: alpha.name }),
    toolCall('chart', 'calculate', { method: 'bazi', input: { caseId: beta.id, birth: { year: 1971 } } }),
    catalog,
  ];
  const legacy = storedHistory([
    { role: 'user', content: '看盘' },
    { role: 'assistant', content: alpha.name, reasoning_content: alpha.birthPlace, tool_calls: legacyCalls },
    ...legacyCalls.map((call) => ({
      role: 'tool' as const, tool_call_id: call.id,
      name: call.function.name,
      content: JSON.stringify(call.id === 'schema' ? { error: alpha.name } : { promptText: alpha.birthPlace }),
    })),
  ], beta.id);
  const original = structuredClone(legacy);
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const body = String(init.body);
    for (const secret of [alpha.name, alpha.birthPlace, '1971']) assert.ok(!body.includes(secret), secret);
    const messages = requestMessages(init);
    const outputs = toolOutputs(messages);
    for (const id of ['analysis', 'schema', 'chart', 'catalog']) assert.equal(outputs.get(id), undefined, id);
    const redactedIds = ['redacted-call-1', 'redacted-call-2', 'redacted-call-3'];
    const callIds = messages.flatMap((message) =>
      message.role === 'assistant' ? message.tool_calls?.map(({ id }) => id) ?? [] : []);
    assert.deepEqual(callIds, [...redactedIds, 'redacted-call-4']);
    for (const id of redactedIds) assert.deepEqual(outputs.get(id), redacted, id);
    assert.equal(outputs.get('redacted-call-4').categories[0].id, 'divination');
    return completion({ content: '完成' });
  });
  await run({ attachedCase: beta, priorApiHistory: legacy });
  await run({ priorApiHistory: legacy });
  assert.equal(fetchMock.mock.callCount(), 2);
  assert.deepEqual(legacy, original);
});

test('explicitly empty stored attachment scope preserves ordinary schema follow-ups', async (t) => {
  const schema = toolCall('schema', 'get_method_schema', { method: 'tarot' });
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    if (++count === 1) return withTools(schema);
    const messages = requestMessages(init);
    assert.equal(toolOutputs(messages).get('schema').method, 'tarot');
    assert.equal(messages.find(({ role }) => role === 'user')?.content, '请继续分析');
    return completion({ content: '完成' });
  });
  const first = await run();
  await run({ priorApiHistory: storedHistory(first.nextApiHistory, null) });
  assert.equal(count, 3);
});

test('SSE caps nine raw tool entries in one event but permits many legitimate fragments across events', async (t) => {
  const entries = [
    { index: 0, ...catalog },
    ...Array.from({ length: 8 }, () => ({ index: 0, function: { arguments: '' } })),
  ];
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => sse(
    event({ tool_calls: entries }, 'tool_calls') + 'data: [DONE]\n\n',
  ));
  const capped = await run();
  assert.equal(capped.finishReason, 'tool_call_limit');
  assert.deepEqual(capped.toolTraces, []);
  assert.equal(fetchMock.mock.callCount(), 1);

  const fragments = [...catalog.function.arguments].map((character, index) => event({
    tool_calls: [{
      index: 0,
      ...(index === 0 ? { id: catalog.id, type: 'function' } : {}),
      function: { ...(index === 0 ? { name: catalog.function.name } : {}), arguments: character },
    }],
  }, index === catalog.function.arguments.length - 1 ? 'tool_calls' : null));
  assert.ok(fragments.length > 8);
  let count = 0;
  fetchMock.mock.mockImplementation(async () => ++count === 1
    ? sse(fragments.join('') + 'data: [DONE]\n\n') : completion({ content: '已列出工具' }));
  const accepted = await run();
  assert.equal(count, 2);
  assert.equal(accepted.finishReason, 'stop');
  assert.deepEqual(accepted.toolTraces.map(({ status }) => status), ['success']);
});

const env = { ASSETS: { fetch: async () => new Response('') } };

function post(path: string, payload: object, settings: Parameters<typeof worker.fetch>[1] = env) {
  return worker.fetch(new Request(service + path, {
    method: 'POST',
    headers: { origin: service, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(payload),
  }), settings);
}

test('default MCP CORS rejects URL-shaped values that are not serialized HTTP origins', async () => {
  const request = (origin: string, method = 'GET') => worker.fetch(
    new Request(service + '/mcp', { method, headers: { origin } }), env,
  );
  for (const origin of [
    'https://client.invalid/path', 'https://client.invalid/', 'https://client.invalid?query',
    'https://client.invalid#fragment', 'https://client.invalid:443', 'ftp://client.invalid', 'blob:https://client.invalid',
  ]) {
    for (const method of ['GET', 'OPTIONS']) {
      const response = await request(origin, method);
      assert.equal(response.status, 403, `${method} ${origin}`);
      const body = await response.json();
      assert.equal(method === 'OPTIONS' ? body.code : body.error.data.code, 'FORBIDDEN');
    }
  }
  assert.equal((await request('https://client.invalid')).status, 403);
  assert.equal((await request(service)).status, 405);
  assert.equal((await request('https://client.invalid:8443', 'OPTIONS')).status, 204);
});

test('built-in AI status and chat share upstream URL validation', async (t) => {
  const settings = { ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'key', AI_TRUSTED_ORIGINS: service };
  const statusRequest = new Request(service + '/api/ai/status', { headers: { origin: service } });
  const messages = { messages: [{ role: 'user', content: '你好' }] };
  const upstream = t.mock.method(globalThis, 'fetch', async () => sse('data: [DONE]\n\n'));
  for (const invalid of ['invalid URL', 'ftp://provider.example', 'https://user:pass@provider.example', 'https://provider.example?key=1', 'https://provider.example#fragment']) {
    const config = { ...settings, AI_BASE_URL: invalid };
    const status = await worker.fetch(statusRequest, config);
    assert.equal(status.status, 200);
    const payload = await status.json();
    assert.equal(payload.configured, true);
    assert.equal(payload.available, false);
    assert.match(payload.reason, /模型接口地址/);
    assert.equal((await post('/api/ai/chat', messages, config)).status, 500);
  }
  assert.equal(upstream.mock.callCount(), 0);
  const valid = { ...settings, AI_BASE_URL: 'https://provider.example/v1/' };
  assert.equal((await (await worker.fetch(statusRequest, valid)).json()).available, true);
  const chat = await post('/api/ai/chat', messages, valid);
  assert.equal(chat.status, 200);
  assert.equal(await chat.text(), 'data: [DONE]\n\n');
  assert.equal(upstream.mock.calls[0].arguments[0], 'https://provider.example/v1/chat/completions');
});

test('CLI reprompt rejects explicit null on the same method field as HTTP and MCP', async () => {
  const input = { question: '测试日程', currentTime };
  const method = 'xiaoliuren';
  const calculate = (responseMode?: string) => post('/api/calculate', { method, input, responseMode });
  const result = await (await calculate()).json();
  const { repromptToken } = await (await calculate('compact')).json();
  assert.equal(typeof repromptToken, 'string');
  const cli = (payload: object) => spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'reprompt', '--stdin'], {
    encoding: 'utf8', input: JSON.stringify(payload), timeout: 30_000,
  });
  for (const source of [{ repromptToken }, { result }]) {
    const payload = { ...source, question: '继续追问', currentTime, method: null };
    const response = await post('/api/prompt', payload);
    assert.equal(response.status, 400);
    const http = await response.json();
    assert.equal(http.path, 'method');
    const rpc = await post('/mcp?mode=router', {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: payload },
    });
    assert.equal(rpc.status, 200);
    const mcp = (await rpc.json()).result;
    assert.equal(mcp.isError, true);
    assert.equal(mcp.structuredContent.code, http.code);
    assert.equal(mcp.structuredContent.path, http.path);
    const command = cli(payload);
    assert.ifError(command.error);
    assert.equal(command.status, 1, command.stdout);
    assert.equal(command.stdout, '');
    const error = JSON.parse(command.stderr);
    assert.equal(error.code, http.code);
    assert.equal(error.path, http.path);
  }
  const omitted = cli({ repromptToken, question: '继续追问', currentTime });
  assert.equal(omitted.status, 0, omitted.stderr);
  assert.equal(JSON.parse(omitted.stdout).method, method);
});
