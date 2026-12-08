import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { readSavedFortuneReports } from '../../src/web/workspace/fortune-storage';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY, createDefaultPersonalCase } from '../../src/web/workspace/case-codec';
import { type DivinationRecord } from '../../src/web/workspace/divination-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import {
  AGENT_SESSIONS_STORAGE_KEY, createEmptyAgentSession, loadAgentSessions, commitAgentSessions,
} from '../../src/web/web-agent-storage';
import { checkForPwaUpdate, downloadOfflinePack, type PwaOfflineManifest } from '../../src/lib/pwa';
import { normalizeNumberEnergyInput, validateNumberEnergyInput } from '../../src/core/number-energy-input';

import { loadStoredSingleReadings, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import { ONLINE_REPORT_FORMAT_RULE } from '../../src/app/components/shared/useStreamingChartReading';
import { mountSingleReading } from './reading-panel-harness';
import type { RunAgentTurnCallbacks } from '../../src/web/web-agent';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function installStorage(t: TestContext) {
  const values = new Map<string, string>();
  const denied = new Set<string>();
  const windowTarget = new EventTarget();
  const notices: string[] = [];
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      if (denied.has(key)) throw new DOMException('test quota', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
  } as unknown as Storage;
  windowTarget.addEventListener('mingyu:toast', (event) =>
    notices.push((event as CustomEvent<{ message: string }>).detail.message));
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'window', Object.assign(windowTarget, { localStorage: storage }));
  return { storage, windowTarget, denied, notices };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const realSetTimeout = globalThis.setTimeout;
const nextTask = () => new Promise<void>((resolve) => setImmediate(resolve));
async function waitFor(predicate: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; attempt < 20; attempt++) {
    if (predicate()) return;
    await nextTask();
  }
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise<void>((resolve) => realSetTimeout(resolve, 5));
  }
  assert.ok(predicate(), '未等到预期状态');
}

const failedChunk = 'temporary chunk failure';
test('算盘、追问、错误提示、地点与结果样式在分片加载失败后可以重试', async (t) => {
  const modules = new Map([
    ['../calculate', 'export function calculate(_, payload) { if (!payload) throw Error("输入无效"); return "计算成功" }'],
    ['../reprompt', 'export function reprompt() { return "追问成功" }'],
    ['../core/input-error', 'export function formatInputError(error) { return "已格式化：" + error.message; }'],
    ['../../systems/location', 'export function resolveLocationCoordinates() {} export function searchLocations() {}'],
    ['../../../styles/result-workbench.css?url', 'export default "/assets/result-workbench.css";'],
    ['../../../styles/bazi-classics.css?url', 'export default "/assets/bazi-classics.css";'],
  ]);
  const attempts = new Map<string, number>();
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL ?? '';
      if (modules.has(specifier) && /\/(calc-runner|case-codec|case-location-loader|preload-result)\.ts/.test(parent)) {
        const count = (attempts.get(specifier) ?? 0) + 1;
        attempts.set(specifier, count);
        if (count === 1 && !specifier.includes('bazi-classics.css')) throw new Error(failedChunk);
        return { url: 'data:text/javascript,' + encodeURIComponent(modules.get(specifier)!), shortCircuit: true };
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
    },
  });
  t.after(() => hook.deregister());
  const runner = await import('../../src/workers/calc-runner');
  await assert.rejects(runner.runCalculateInBackground('bazi', {}), { message: '计算失败，请稍后重试。' });
  await assert.rejects(runner.runCalculateInBackground('bazi', null), /已格式化：输入无效/);
  assert.equal(await runner.runCalculateInBackground('bazi', {}), '计算成功');
  await assert.rejects(runner.runRepromptInBackground({}), /已格式化：temporary chunk failure/);
  assert.equal(await runner.runRepromptInBackground({}), '追问成功');

  const { ensureCaseLocationResolverLoaded } = await import('../../src/web/workspace/case-codec');
  assert.equal(await ensureCaseLocationResolverLoaded(), null);
  assert.equal(typeof (await ensureCaseLocationResolverLoaded())?.searchLocations, 'function');

  const requests: string[] = [];
  const attached = new Set<EventTarget>();
  class MockLink extends EventTarget {
    href = '';
    remove() { attached.delete(this); }
  }
  setGlobal(t, 'document', {
    createElement: () => new MockLink(),
    querySelector: () => null,
    head: { append(link: MockLink) {
      attached.add(link);
      requests.push(link.href);
      const event = new Event(requests.length === 1 ? 'error' : 'load');
      queueMicrotask(() => link.dispatchEvent(event));
    } },
  });
  const { preloadResultPageStyles } = await import('../../src/app/components/result/preload-result');
  preloadResultPageStyles();
  await waitFor(() => attempts.get('../../../styles/result-workbench.css?url') === 1);
  await nextTask();
  preloadResultPageStyles();
  await waitFor(() => requests.length === 2);
  await nextTask();
  assert.equal(attached.size, 0);
  preloadResultPageStyles();
  await waitFor(() => requests.length === 4);
  await nextTask();
  assert.equal(attached.size, 2);
  assert.deepEqual(requests.slice(2), ['/assets/result-workbench.css', '/assets/bazi-classics.css']);
});

test('运势只读取完整报告，备份跳过坏 JSON 和错误结构，并保留有效报告', async (t) => {
  const { storage } = installStorage(t);
  const reports = 'mingyu.v2.fortune.reports';
  const prefs = 'mingyu_workspace_preferences_v5';
  const external = 'mingyu.v2.externalAiJump.v1';
  const rules = 'mingyu:global-rules:v1';
  const good = { messages: [{ role: 'assistant', content: '报告', reasoning: '思考过程' }], status: '完成', updatedAt: 1 };
  const mixed = JSON.stringify({
    good,
    wrongRole: { ...good, messages: [{ role: 'tool', content: '报告' }] },
    wrongContent: { ...good, messages: [{ role: 'assistant', content: {} }] },
    wrongReasoning: { ...good, messages: [{ role: 'assistant', content: '报告', reasoning: [] }] },
    wrongArray: { ...good, messages: {} },
    nil: null,
  });
  storage.setItem(reports, mixed);
  assert.deepEqual(readSavedFortuneReports(), { good });
  for (const key of [prefs, external, rules]) storage.setItem(key, '原来的设置');
  const backup = encodeBackupPayload({
    [reports]: mixed, [prefs]: '{bad', [external]: '{"enabled":true,"clients":[null]}',
    [rules]: '{"time":[]}', 'mingyu.v2.drawerPinned': '1',
  });
  const summary = await importLocalDataBackupAsync(JSON.stringify(backup), storage);
  assert.equal(summary.settingsRestored, 1);
  assert.deepEqual(new Set(summary.failedItems), new Set([reports, prefs, external, rules]));
  assert.equal(storage.getItem(reports), mixed);
  assert.deepEqual(readSavedFortuneReports(), { good });
  for (const key of [prefs, external, rules]) assert.equal(storage.getItem(key), '原来的设置');
});

test('备份导入持有对话写锁并保留先提交的对话', async (t) => {
  const { storage } = installStorage(t);
  const clipboard = createEmptyAgentSession(null);
  const live = createEmptyAgentSession(null);
  let callback: (() => void) | undefined;
  setGlobal(t, 'navigator', { locks: {
    request<T>(key: string, write: () => T): Promise<T> {
      assert.equal(key, AGENT_SESSIONS_STORAGE_KEY);
      return new Promise((resolve) => { callback = () => resolve(write()); });
    },
  } });
  const importing = importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
    [AGENT_SESSIONS_STORAGE_KEY]: JSON.stringify([clipboard]),
  })), storage);
  assert.ok(callback);
  assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), null);
  commitAgentSessions(() => [live], storage);
  callback();
  assert.equal((await importing).chatSessionsAdded, 1);
  assert.deepEqual(new Set(loadAgentSessions(storage).map(({ id }) => id)), new Set([clipboard.id, live.id]));
});

test('存储满时保留原档案和设置，离线下载停止继续取资源', async (t) => {
  const { storage, denied, notices } = installStorage(t);
  const { upsertPersonalCase } = await import('../../src/web/workspace/cases-store');
  const original = upsertPersonalCase({ name: '原档案' });
  const raw = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
  denied.add(PERSONAL_CASES_STORAGE_KEY);
  assert.throws(() => upsertPersonalCase({ name: '编辑' }, original.id), /存储空间/);
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), raw);
  assert.ok(notices.some((message) => message.includes('档案保存失败')));

  const theme = 'mingyu-theme-mode';
  storage.setItem(theme, 'dark');
  denied.add(theme);
  const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({ [theme]: 'light' })), storage);
  assert.deepEqual(summary.failedItems, [theme]);
  assert.equal(summary.settingsRestored, 0);
  assert.equal(storage.getItem(theme), 'dark');

  const manifest = { version: 'a1b2c3d4', coreAssets: ['one', 'two', 'three', 'four', 'five'].map((name) => ({
    url: `/assets/${name}.js`, bytes: 10,
  })) } as PwaOfflineManifest;
  const cacheStorage = {
    keys: async () => [],
    open: async () => ({ match: async () => undefined, put: async () => { throw new DOMException('test quota', 'QuotaExceededError'); } }),
  } as unknown as CacheStorage;
  const fetched: string[] = [];
  const result = await downloadOfflinePack(manifest, 'core', undefined, {
    cacheStorage, concurrency: 2,
    fetcher: async (url) => {
      fetched.push(String(url));
      return new Response('export default 1', { headers: { 'content-type': 'text/javascript' } });
    },
  });
  assert.deepEqual(result, { downloaded: 0, skipped: 0, failed: 1 });
  assert.deepEqual(fetched, ['/assets/one.js', '/assets/two.js']);
  assert.ok(notices.some((message) => message.includes('存储空间已满')));
});

test('检查 PWA 更新超时或结束时移除本次监听', async (t) => {
  const listeners = new Set<EventListenerOrEventListenerObject>();
  const timers = new Map<number, () => void>();
  let installing: EventTarget & { state: string };
  const registration = Object.assign(new EventTarget(), {
    installing: null as typeof installing | null,
    waiting: null,
    async update() {
      installing = Object.assign(new EventTarget(), { state: 'installing' });
      const add = installing.addEventListener.bind(installing);
      const remove = installing.removeEventListener.bind(installing);
      installing.addEventListener = (type, listener, options) => {
        if (listener) listeners.add(listener);
        add(type, listener, options);
      };
      installing.removeEventListener = (type, listener, options) => {
        if (listener) listeners.delete(listener);
        remove(type, listener, options);
      };
      this.installing = installing;
    },
  });
  let timerId = 0;
  setGlobal(t, 'setTimeout', (callback: () => void) => { timers.set(++timerId, callback); return timerId; });
  setGlobal(t, 'clearTimeout', (id: number) => { timers.delete(id); });
  setGlobal(t, 'navigator', { serviceWorker: {
    controller: {},
    getRegistration: async () => registration,
  } });

  const timeout = checkForPwaUpdate();
  await waitFor(() => timers.size === 1);
  assert.equal(listeners.size, 1);
  timers.values().next().value!();
  assert.equal(await timeout, 'up-to-date');
  assert.equal(listeners.size, 0);

  const success = checkForPwaUpdate();
  await waitFor(() => timers.size === 1);
  installing!.state = 'installed';
  registration.waiting = installing;
  installing!.dispatchEvent(new Event('statechange'));
  assert.equal(await success, 'update-available');
  assert.equal(listeners.size, 0);
  assert.equal(timers.size, 0);
});

test('档案达到上限后保留置顶记录并提示淘汰', async (t) => {
  const { storage, notices } = installStorage(t);
  const { upsertPersonalCase, loadPersonalCases } = await import('../../src/web/workspace/cases-store');
  const cases = Array.from({ length: 200 }, (_, index) => createDefaultPersonalCase({
    id: `case-${index}`, name: `档案 ${index}`, pinned: index === 0,
    updatedAt: new Date(index * 1000).toISOString(), lastUsedAt: new Date(index * 1000).toISOString(),
  }));
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(cases));
  const added = upsertPersonalCase({ name: '新档案' });
  const ids = new Set(loadPersonalCases().map(({ id }) => id));
  assert.equal(ids.size, 200);
  assert.ok(ids.has(added.id));
  assert.ok(ids.has('case-0'));
  assert.ok(!ids.has('case-1'));
  assert.ok(notices.some((message) => message.includes('已移除')));
});

test('数字能量校验沿用全角、空白、连字符与长度规则', () => {
  const error = (value: string) => validateNumberEnergyInput(normalizeNumberEnergyInput(value));
  assert.equal(error('Ａ － １'), null);
  assert.equal(error('1-'.repeat(64)), null);
  assert.match(error('1'.repeat(65))!, /64/);
  assert.match(error(' - ')!, /64/);
  assert.match(error('中文'), /数字或英文字母/);
});

// Run the component and hook callbacks without a DOM or a new React renderer dependency.
function createHookHarness() {
  let cursor = 0;
  const slots: unknown[] = [];
  const cleanups = new Map<number, () => void>();
  const effects: Array<() => void> = [];
  const remember = <T>(slot: number, read: () => T): T => {
    if (!(slot in slots)) slots[slot] = read();
    return slots[slot] as T;
  };
  const changed = (old: readonly unknown[] | undefined, deps: readonly unknown[] | undefined) =>
    !old || !deps || old.length !== deps.length || old.some((value, index) => !Object.is(value, deps[index]));

  const useMemo = <T>(read: () => T, deps: readonly unknown[]): T => {
    const slot = cursor++;
    const entry = remember(slot, () => ({ value: read(), deps }));
    if (changed(entry.deps, deps)) Object.assign(entry, { value: read(), deps });
    return entry.value;
  };
  const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor++;
    if (!changed(slots[slot] as readonly unknown[] | undefined, deps)) return;
    slots[slot] = deps;
    effects.push(() => {
      cleanups.get(slot)?.();
      const cleanup = run();
      if (cleanup) cleanups.set(slot, cleanup);
      else cleanups.delete(slot);
    });
  };
  return {
    hooks: {
      useState<T>(initial: T | (() => T)) {
        const slot = cursor++;
        const value = remember(slot, () => typeof initial === 'function' ? (initial as () => T)() : initial);
        return [value, (next: T | ((old: T) => T)) => {
          slots[slot] = typeof next === 'function' ? (next as (old: T) => T)(slots[slot] as T) : next;
        }];
      },
      useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
      useMemo,
      useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps),
      useEffect,
      useLayoutEffect: useEffect,
      forwardRef: <T>(render: T) => ({ render }),
      useImperativeHandle<T>(ref: { current: T | null }, read: () => T, deps: readonly unknown[]) {
        useEffect(() => {
          ref.current = read();
          return () => { ref.current = null; };
        }, deps);
      },
    },
    render<T>(render: () => T): T {
      cursor = 0;
      const output = render();
      for (const effect of effects.splice(0)) effect();
      return output;
    },
    unmount() {
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
    },
  };
}

function mockDirectImports(
  t: TestContext,
  parent: string,
  replacements: Record<string, object>,
) {
  const key = `trackC:${parent}`;
  setGlobal(t, key, replacements);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.includes(parent) && Object.hasOwn(replacements, specifier)) {
        const target = `globalThis[${JSON.stringify(key)}][${JSON.stringify(specifier)}]`;
        const source = Object.keys(replacements[specifier]!).map((name) =>
          `export const ${name} = ${target}.${name};`).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hook.deregister());
}

test('单盘缓存过滤损坏消息，切换盘面卸载时中止旧追问并保护两个命例', async (t) => {
  const { storage } = installStorage(t);
  const calls: Array<{
    messages: Array<{ content: string }>; signal: AbortSignal; model: string;
    reply: ReturnType<typeof deferred<Response>>;
  }> = [];
  setGlobal(t, 'fetch', async (input: RequestInfo | URL, init: RequestInit) => {
    assert.equal(String(input), 'https://model.example/v1/chat/completions');
    const { messages, model } = JSON.parse(String(init.body));
    const reply = deferred<Response>();
    calls.push({ messages, signal: init.signal!, model, reply });
    return reply.promise;
  });
  assert.equal(setWebAiMode('custom', true), true);
  const configure = (model: string) => assert.equal(
    writeWebAiConfig({ baseUrl: 'https://model.example/v1', model }), true,
  );
  const finish = (index: number, content: string) => {
    const frame = { choices: [{ delta: { content }, finish_reason: 'stop' }] };
    calls[index]!.reply.resolve(new Response(
      `data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`,
      { headers: { 'content-type': 'text/event-stream' } },
    ));
  };
  const saved = loadStoredSingleReadings;
  const submitted = (index: number) => calls[index]!.messages.map(({ content }) =>
    content.split('\n\n【本次发送时间（UTC）】\n')[0]);
  const aPrompt = '盘面提示 A';
  const bPrompt = '盘面提示 B';
  configure('model-A');
  const firstA = mountSingleReading(t, aPrompt);
  firstA.start();
  finish(0, 'A 的原回答');
  await waitFor(() => saved()[0]?.messages[0]?.content === 'A 的原回答');
  const a = saved()[0]!;
  firstA.dispose();

  configure('model-B');
  const firstB = mountSingleReading(t, bPrompt);
  firstB.start();
  finish(1, 'B 的原回答');
  await waitFor(() => saved()[0]?.messages[0]?.content === 'B 的原回答');
  const b = saved()[0]!;
  assert.notEqual(a.key, b.key);
  assert.equal(b.messages[0]?.model, 'model-B');
  firstB.dispose();
  storage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify([
    { ...a, messages: [{ role: 'assistant', content: { bad: true } }] },
    { ...b, key: 'bad-role', messages: [{ role: 'tool', content: '作废' }] },
    { ...b, key: 'bad-reasoning', messages: [{ role: 'assistant', content: '作废', reasoning: 42 }] },
    b, a,
  ]));
  assert.deepEqual(saved(), [b, a]);

  const restoredA = mountSingleReading(t, aPrompt);
  restoredA.ask('继续追问 A');
  assert.deepEqual(submitted(2), [ONLINE_REPORT_FORMAT_RULE, aPrompt, 'A 的原回答', '继续追问 A']);
  restoredA.dispose();
  assert.equal(calls[2]!.signal.aborted, true);
  finish(2, '迟到的 A 回复');
  await nextTask();
  assert.deepEqual(saved(), [b, a]);

  configure('model-C');
  const restoredB = mountSingleReading(t, bPrompt);
  restoredB.ask('继续追问 B');
  assert.deepEqual(submitted(3), [ONLINE_REPORT_FORMAT_RULE, bPrompt, 'B 的原回答', '继续追问 B']);
  assert.equal(calls[3]!.model, 'model-C');
  finish(3, 'B 的新回复');
  await waitFor(() => saved()[0]?.messages.at(-1)?.content === 'B 的新回复');
  assert.equal(saved().length, 2);
  assert.deepEqual(saved()[0]!.messages.map(({ model }) => model), ['model-B', undefined, 'model-C']);
  assert.deepEqual(saved()[1], a);
  restoredB.dispose();
});

test('停止可以抢在占位消息提交前生效，切换会话后的旧请求无法干扰新轮次，增量按帧发布', async (t) => {
  const { storage } = installStorage(t);
  const a = createEmptyAgentSession(null);
  const b = createEmptyAgentSession(null);
  commitAgentSessions(() => [a, b], storage);

  const firstLock = deferred<void>();
  let lockCalls = 0;
  setGlobal(t, 'navigator', { locks: {
    async request<T>(_key: string, write: () => T) {
      if (++lockCalls === 1) await firstLock.promise;
      return write();
    },
  } });

  const harness = createHookHarness();
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  setGlobal(t, 'cancelAnimationFrame', (id: number) => frames.delete(id));
  const renderFrame = (time: number) => {
    const scheduled = [...frames.values()];
    frames.clear();
    for (const callback of scheduled) callback(time);
  };

  const runs: Array<{
    signal: AbortSignal; callbacks: RunAgentTurnCallbacks;
    reply: ReturnType<typeof deferred<{ finalContent: string; finishReason: string; toolTraces: []; nextApiHistory: [] }>>;
  }> = [];
  mockDirectImports(t, 'useAgentChat.ts', {
    react: harness.hooks,
    '../../web/web-agent': {
      runAgentTurn: ({ signal, callbacks }: { signal: AbortSignal; callbacks: RunAgentTurnCallbacks }) => {
        const reply = deferred<{ finalContent: string; finishReason: string; toolTraces: []; nextApiHistory: [] }>();
        runs.push({ signal, callbacks, reply });
        return reply.promise;
      },
      compressApiHistoryToolOutputs: (messages: unknown) => messages,
    },
  });
  const { useAgentChat } = await import('../../src/app/hooks/useAgentChat');
  const view = () => harness.render(() => useAgentChat({
    initialChatSessionId: a.id, activeRoute: 'home', activeDomainHint: 'home', personalCases: [],
  }));
  const pending = view().handleAgentSendMessage('写入前停止');
  assert.equal(view().agentRunning, true);
  view().handleAgentStop();
  assert.equal(view().agentRunning, false);
  firstLock.resolve();
  await pending;
  assert.equal(runs.length, 0);
  assert.equal(view().activeAgentSession?.messages.at(-1)?.status, 'stopped');

  const oldTurn = view().handleAgentSendMessage('旧会话');
  await waitFor(() => runs.length === 1);
  const emit = (index: number, content: string) => runs[index]!.callbacks.onAssistantUpdate({
    content, toolTraces: [],
  });
  emit(0, '旧会话已收到的内容');
  assert.equal(frames.size, 1);
  view().setActiveAgentSessionId(b.id);
  assert.equal(runs[0]!.signal.aborted, true);
  assert.equal(frames.size, 0);
  assert.equal(view().agentRunning, false);

  const newTurn = view().handleAgentSendMessage('新会话');
  await waitFor(() => runs.length === 2);
  for (let i = 1; i <= 50; i++) emit(1, '字'.repeat(i));
  const lastReply = () => view().activeAgentSession?.messages.at(-1);
  assert.equal(frames.size, 1);
  assert.equal(lastReply()?.content, '');
  renderFrame(0);
  assert.equal(lastReply()?.content.length, 50);
  emit(1, '字'.repeat(51));
  renderFrame(16);
  assert.equal(lastReply()?.content.length, 50);
  renderFrame(34);
  assert.equal(lastReply()?.content.length, 51);
  emit(1, '字'.repeat(52));

  runs[0]!.reply.resolve({ finalContent: '不应覆盖已停止的内容', finishReason: 'stop', toolTraces: [], nextApiHistory: [] });
  await oldTurn;
  assert.equal(view().agentRunning, true);
  assert.equal(lastReply()?.content.length, 51);
  assert.equal(lastReply()?.status, 'streaming');
  const oldMessage = view().agentSessions.find(({ id }) => id === a.id)?.messages.at(-1);
  assert.equal(oldMessage?.status, 'stopped');
  assert.equal(oldMessage?.content, '旧会话已收到的内容');

  runs[1]!.reply.resolve({ finalContent: '完整的新回答', finishReason: 'stop', toolTraces: [], nextApiHistory: [] });
  await newTurn;
  assert.equal(view().agentRunning, false);
  assert.equal(lastReply()?.status, 'done');
  assert.equal(lastReply()?.content, '完整的新回答');
  assert.equal(frames.size, 0);
  harness.unmount();
});

test('超过前 30 条镜像的 IndexedDB 提交、导入和删除也会跨标签同步', async (t) => {
  const { storage, windowTarget } = installStorage(t);
  const meta = new Map<string, DivinationRecord>();
  const originals = new Map<string, { id: string; result: unknown }>();
  const request = <T>(read: () => T) => {
    const req = { result: undefined as T | undefined, onsuccess: undefined as (() => void) | undefined };
    queueMicrotask(() => {
      req.result = read();
      req.onsuccess?.();
    });
    return req;
  };
  const database = {
    transaction(_stores: unknown, mode: string) {
      const tx = {
        oncomplete: undefined as (() => void) | undefined,
        onabort: undefined as (() => void) | undefined,
        abort: () => tx.onabort?.(),
        objectStore(name: string) {
          const rows: Map<string, { id: string }> = name === 'divination_records' ? meta : originals;
          return {
            getAll: () => request(() => [...rows.values()]),
            get: (id: string) => request(() => rows.get(id)),
            put: (row: { id: string }) => rows.set(row.id, row),
            delete: (id: string) => rows.delete(id),
          };
        },
      };
      if (mode === 'readwrite') setImmediate(() => tx.oncomplete?.());
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(() => database) });

  const channelName = 'mingyu:history-sync';
  const pings: string[] = [];
  const channels: EventTarget[] = [];
  let deliverBroadcasts = true;
  class MockBroadcastChannel extends EventTarget {
    constructor(name: string) {
      super();
      assert.equal(name, channelName);
      channels.push(this);
    }
    postMessage(data: string) {
      pings.push(data);
      if (!deliverBroadcasts) return;
      for (const channel of channels) {
        if (channel !== this) channel.dispatchEvent(new MessageEvent('message', { data }));
      }
    }
  }
  setGlobal(t, 'BroadcastChannel', MockBroadcastChannel);

  // Give each tab its own module state and history cache, while sharing browser storage.
  const writer = await import('../../src/web/workspace/cases-store?track-c-writer');
  const reader = await import('../../src/web/workspace/cases-store?track-c-reader');
  const head = Array.from({ length: 30 }, (_, i): DivinationRecord => ({
    id: `head-${i}`, type: 'divination', method: 'liuyao', methodLabel: '六爻',
    question: `记录 ${i}`, inputJson: '{}', caseId: null,
    createdAt: new Date(Date.UTC(2200, 0, i + 1)).toISOString(),
    updatedAt: new Date(Date.UTC(2200, 0, i + 1)).toISOString(),
  }));
  assert.equal((await writer.importDivinationRecords(head)).added, 30);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 30);
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

  const original = { summary: { title: '镜像外的原盘' }, prompt: { text: '原盘' }, data: {} };
  const hidden = await writer.saveDivinationRecord({
    id: 'hidden', method: 'liuyao', caseId: null, inputJson: '{}', question: '镜像外的记录', result: original,
  });
  assert.equal(hidden?.id, 'hidden');
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 31);
  assert.deepEqual(await reader.loadDivinationRecordResult('hidden'), original);

  const imported = { ...head[0]!, id: 'imported', createdAt: '2000-01-01', updatedAt: '2000-01-01' };
  assert.equal((await writer.importDivinationRecords([imported])).added, 1);
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 32);

  deliverBroadcasts = false;
  await writer.deleteDivinationRecord('hidden');
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 32);
  windowTarget.dispatchEvent(Object.assign(new Event('storage'), {
    key: channelName,
    newValue: storage.getItem(channelName),
  }));
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 31);
  assert.equal(await reader.loadDivinationRecordResult('hidden'), undefined);
  assert.equal(pings.length, 4);
  assert.equal(storage.getItem(channelName), pings.at(-1));
  assert.ok(pings.every((ping, index) => index === 0 ||
    Number(ping.split(':')[0]) > Number(pings[index - 1]!.split(':')[0])));
});

test('新对话草稿保留在内存，刷新从校验后的活动会话恢复', async (t) => {
  const { storage, windowTarget } = installStorage(t);
  Object.assign(windowTarget, { history: { replaceState() {} } });
  const existing = Array.from({ length: 25 }, (_, index) => ({
    ...createEmptyAgentSession(),
    messages: [{ id: `old-${index}`, role: 'user' as const, content: '已保存问题', createdAt: '2025-02-01' }],
  }));
  commitAgentSessions(() => existing, storage);
  const activeKey = 'mingyu.v2.agent.activeSessionId';
  storage.setItem(activeKey, existing[1]!.id);
  const before = storage.getItem(AGENT_SESSIONS_STORAGE_KEY);
  const harness = createHookHarness();
  mockDirectImports(t, 'useAgentChat.ts?batch1-draft', { react: harness.hooks });
  const { useAgentChat } = await import('../../src/app/hooks/useAgentChat.ts?batch1-draft');
  const view = () => harness.render(() => useAgentChat({
    activeRoute: 'chat', activeDomainHint: 'home', personalCases: [],
  }));
  assert.equal(view().activeAgentSession?.id, existing[1]!.id);
  view().handleAgentNewChat();
  const draft = view().activeAgentSession;
  assert.deepEqual(draft?.messages, []);
  assert.equal(storage.getItem(activeKey), existing[1]!.id);
  assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), before);
  await view().handleAgentSendMessage('新问题');
  assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), before);
  assert.equal(view().activeAgentSession?.id, draft?.id);
  assert.deepEqual(view().activeAgentSession?.messages, []);
  harness.unmount();
});

test('每日一卦同时确认历史和当日本地键，重试沿用已提交的原盘', async (t) => {
  const { storage, denied } = installStorage(t);
  const harness = createHookHarness();
  const dailyKey = 'mingyu.v2.daily-hexagram.v1';
  let calculations = 0;
  let failHistory = true;
  let committed: { id: string; method: string; result: unknown; createdAt: string } | undefined;
  mockDirectImports(t, 'DailyHexagramCard.tsx', {
    react: harness.hooks,
    '../../../workers/calc-runner': {
      runCalculateInBackground: async () => {
        calculations++;
        return { data: { originalName: '乾为天', yaoArray: [7, 7, 7, 7, 7, 7] }, prompt: { text: '提示词' } };
      },
    },
    '../../../web/workspace/cases-store': {
      ensureDivinationHistoryReady: async () => committed ? [committed] : [],
      loadDivinationRecordResultAtRevision: async () => committed?.result,
      saveDivinationRecord: async (entry: NonNullable<typeof committed>) => {
        if (failHistory) return null;
        committed = { ...entry, createdAt: '2025-02-01T12:00:00Z' };
        return committed;
      },
    },
  });
  const { DailyHexagramCard } = await import('../../src/app/components/fortune/DailyHexagramCard');
  const selected: unknown[] = [];
  const onHexagramChange = (value: unknown) => selected.push(value);
  const view = () => harness.render(() => DailyHexagramCard({
    todayStr: '2025-02-01', todayLabel: '2月1日', onHexagramChange,
  }));
  const findButton = (tree: unknown): (() => void) | undefined => {
    if (Array.isArray(tree)) return tree.map(findButton).find(Boolean);
    if (tree && typeof tree === 'object' && 'props' in tree) {
      const props = tree.props as { onClick?: () => void; type?: string; children?: unknown };
      if (props.type === 'button' && props.onClick) return props.onClick;
      return findButton(props.children);
    }
  };
  const cast = async () => {
    const click = findButton(view());
    assert.ok(click);
    click();
    await nextTask();
  };
  await cast();
  assert.equal(storage.getItem(dailyKey), null);
  assert.equal(committed, undefined);
  failHistory = false;
  denied.add(dailyKey);
  await cast();
  assert.ok(committed);
  assert.equal(storage.getItem(dailyKey), null);
  denied.delete(dailyKey);
  await cast();
  assert.equal(calculations, 2);
  assert.equal(storage.getItem(dailyKey), JSON.stringify(selected.at(-1)));
  harness.unmount();
});
