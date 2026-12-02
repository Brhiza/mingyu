import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { readSavedFortuneReports } from '../src/app/components/fortune/fortune-storage';
import { importLocalDataBackup, importLocalDataBackupAsync } from '../src/v2-ui/data-backup';
import {
  DIVINATION_RECORDS_STORAGE_KEY, PERSONAL_CASES_STORAGE_KEY, encodeBackupPayload,
  createDefaultPersonalCase, type DivinationRecord,
} from '../src/v2-ui/history-codec';
import {
  AGENT_SESSIONS_STORAGE_KEY, createEmptyAgentSession, loadAgentSessions, commitAgentSessions,
} from '../src/web-agent-storage';
import { checkForPwaUpdate, downloadOfflinePack, type PwaOfflineManifest } from '../src/lib/pwa';
import { normalizeNumberEnergyInput, validateNumberEnergyInput } from '../src/shared/number-energy-input';
import { createAsyncGeneration } from '../src/lib/async-generation';
import type { SingleChartAiHandle } from '../src/app/components/SingleChartAiPanel';
import type { RunAgentTurnCallbacks } from '../src/web-agent';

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

const nextTask = () => new Promise<void>((resolve) => setImmediate(resolve));
async function waitFor(predicate: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await nextTask();
  }
  assert.ok(predicate(), '未等到预期状态');
}

const failedChunk = 'temporary chunk failure';
test('算盘、追问、错误提示、地点与结果样式在分片加载失败后可以重试', async (t) => {
  const modules = new Map([
    ['../calculate', 'export function calculate(_, payload) { if (!payload) throw Error("输入无效"); return "计算成功" }'],
    ['../reprompt', 'export function reprompt() { return "追问成功" }'],
    ['../input-error', 'export function formatInputError(error) { return "已格式化：" + error.message; }'],
    ['../systems/location', 'export function resolveLocationCoordinates() {} export function searchLocations() {}'],
    ['../../styles/result-workbench.css?url', 'export default "/assets/result-workbench.css";'],
    ['../../styles/bazi-classics.css?url', 'export default "/assets/bazi-classics.css";'],
  ]);
  const attempts = new Map<string, number>();
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL ?? '';
      if (modules.has(specifier) && /\/(calc-runner|history-codec|layout)\.ts/.test(parent)) {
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
  const runner = await import('../src/workers/calc-runner');
  await assert.rejects(runner.runCalculateInBackground('bazi', {}), { message: '计算失败，请稍后重试。' });
  await assert.rejects(runner.runCalculateInBackground('bazi', null), /已格式化：输入无效/);
  assert.equal(await runner.runCalculateInBackground('bazi', {}), '计算成功');
  await assert.rejects(runner.runRepromptInBackground({}), /已格式化：temporary chunk failure/);
  assert.equal(await runner.runRepromptInBackground({}), '追问成功');

  const { ensureCaseLocationResolverLoaded } = await import('../src/v2-ui/history-codec');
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
  const { preloadResultPageStyles } = await import('../src/v2-ui/result-page/layout');
  preloadResultPageStyles();
  await waitFor(() => attempts.get('../../styles/result-workbench.css?url') === 1);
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

test('运势只读取完整报告，备份跳过坏 JSON 和错误结构，并保留有效报告', (t) => {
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
  const summary = importLocalDataBackup(JSON.stringify(backup), storage);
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
  const { upsertPersonalCase } = await import('../src/v2-ui/cases-store');
  const original = upsertPersonalCase({ name: '原档案' });
  const raw = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
  denied.add(PERSONAL_CASES_STORAGE_KEY);
  assert.throws(() => upsertPersonalCase({ name: '编辑' }, original.id), /存储空间/);
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), raw);
  assert.ok(notices.some((message) => message.includes('档案保存失败')));

  const theme = 'mingyu-theme-mode';
  storage.setItem(theme, 'dark');
  denied.add(theme);
  const summary = importLocalDataBackup(JSON.stringify(encodeBackupPayload({ [theme]: 'light' })), storage);
  assert.deepEqual(summary.failedItems, [theme]);
  assert.equal(summary.settingsRestored, 0);
  assert.equal(storage.getItem(theme), 'dark');

  const manifest = { version: 'a1b2c3d4', coreAssets: ['one', 'two', 'three', 'four', 'five'].map((name) => ({
    url: `/assets/${name}.js`, bytes: 10,
  })) } as PwaOfflineManifest;
  const cacheStorage = {
    keys: async () => [],
    open: async () => ({ put: async () => { throw new DOMException('test quota', 'QuotaExceededError'); } }),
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
  setGlobal(t, 'window', {
    setTimeout(callback: () => void) { timers.set(++timerId, callback); return timerId; },
    clearTimeout(id: number) { timers.delete(id); },
  });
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
  installing!.dispatchEvent(new Event('statechange'));
  assert.equal(await success, 'update-available');
  assert.equal(listeners.size, 0);
  assert.equal(timers.size, 0);
});

test('档案达到上限后保留置顶记录并提示淘汰', async (t) => {
  const { storage, notices } = installStorage(t);
  const { upsertPersonalCase, loadPersonalCases } = await import('../src/v2-ui/cases-store');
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

function findElement(tree: unknown, id: string): { onClick(): void; onChange(e: unknown): void } | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const match = findElement(child, id);
      if (match) return match;
    }
  }
  if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as { id?: string; children?: unknown; onClick(): void; onChange(e: unknown): void };
    return props.id === id ? props : findElement(props.children, id);
  }
}

test('冷加载期间连续切档只打开最新档案，计算成功才提交引用', async (t) => {
  const { windowTarget } = installStorage(t);
  Object.assign(windowTarget, {
    location: { pathname: '/result/bazi', search: '' },
    history: { replaceState() {} },
  });
  const harness = createHookHarness();
  const loaded = deferred<void>();
  const computed = deferred<void>();
  const opened = deferred<void>();
  const attempts: string[] = [];
  const commits: string[] = [];
  let controllersCreated = 0;
  mockDirectImports(t, 'useWorkspaceResults.ts', {
    react: harness.hooks,
    '../preload-scheduler': { preloadChartExecution() {}, schedulePostMountIdlePrefetch() {} },
    '../../v2-ui/result-page': {
      createResultPageController(options: {
        onActiveResultChange: (method: string, payload: object, result: object) => void;
      }) {
        controllersCreated++;
        return {
          dispose() {},
          async openWithContext(ctx: { person: { id: string } }) {
            attempts.push(ctx.person.id);
            opened.resolve();
            await computed.promise;
            options.onActiveResultChange('bazi', {}, {});
          },
        };
      },
    },
    './useWorkspaceResultActions': {
      commitWorkspaceResult(ctx: { resultState: { activeResultMetaRef: { current: { caseId?: string } } } }) {
        commits.push(ctx.resultState.activeResultMetaRef.current.caseId ?? '');
      },
    },
    '../workspace-result-restore': {
      async restoreResultFromLocationAction() { await loaded.promise; },
    },
  });
  t.after(() => harness.unmount());
  const { useWorkspaceResults, workspaceCaseReopeners } = await import('../src/app/hooks/useWorkspaceResults');
  const meta = { current: { mode: 'personal' as const, caseId: 'original', featureId: 'bazi', domainHint: 'personal-chart' as const } };
  const initial = createDefaultPersonalCase({ id: 'original' });
  const setReady: boolean[] = [];
  const resultState = {
    resultStageRef: { current: {} }, resultOpenGeneration: createAsyncGeneration(),
    resultControllerRef: { current: null }, setResultControllerReady: (value: boolean) => { setReady.push(value); },
    lastResultContextRef: { current: { person: initial } }, activeResultMetaRef: meta, setMobileResultAssistantOpen() {},
  };
  const results = harness.render(() => useWorkspaceResults(
    { sharedAiPane: null, bridge: { clearReading() {}, setAiPrompt() {} } },
    resultState as never, { defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao' } as never,
    { activeRoute: 'result', activeMethod: 'bazi', initialLocation: { route: 'result', canonicalPath: '/result/bazi' } } as never,
    { navigateToRoute() { assert.fail('不应离开结果页'); } } as never,
    {} as never,
  ));
  const original = results.openResult({ mode: 'personal', activeMethod: 'bazi', person: initial });
  const reopen = workspaceCaseReopeners.get(meta)!;
  const first = reopen(createDefaultPersonalCase({ id: 'first' }), () => assert.fail('旧切档不应提交'));
  const latest = reopen(createDefaultPersonalCase({ id: 'latest' }));
  await opened.promise;
  assert.deepEqual(attempts, ['latest']);
  assert.equal(meta.current.caseId, 'original');
  assert.equal(resultState.lastResultContextRef.current.person.id, 'original');
  assert.deepEqual(commits, []);
  computed.resolve();
  loaded.resolve();
  await Promise.all([original, first, latest]);
  assert.equal(controllersCreated, 1);
  assert.deepEqual(setReady, [true]);
  assert.equal(meta.current.caseId, 'latest');
  assert.equal(resultState.lastResultContextRef.current.person.id, 'latest');
  assert.deepEqual(commits, ['latest']);
});

test('单盘缓存过滤损坏消息，切换提示词后旧追问无法写入，卸载会中止请求', async (t) => {
  const { storage } = installStorage(t);
  const harness = createHookHarness();
  const calls: Array<{
    messages: Array<{ content: string }>; signal: AbortSignal;
    reply: ReturnType<typeof deferred<{ content: string; finishReason: string }>>;
  }> = [];
  const modelRequests: AbortSignal[] = [];
  mockDirectImports(t, 'SingleChartAiPanel.tsx', {
    react: harness.hooks,
    '../../ai': {
      BUILTIN_AI_BASE_URL: 'builtin://site',
      streamChat: (_cfg: unknown, messages: Array<{ content: string }>, _delta: unknown, signal: AbortSignal) => {
        const reply = deferred<{ content: string; finishReason: string }>();
        calls.push({ messages, signal, reply });
        return reply.promise;
      },
      listModels: (_cfg: unknown, _fetch: unknown, signal: AbortSignal) => {
        modelRequests.push(signal);
        return deferred<string[]>().promise;
      },
    },
  });
  const { SingleChartAiPanel } = await import('../src/app/components/SingleChartAiPanel');
  const panel = SingleChartAiPanel as unknown as {
    render(props: object, ref: { current: SingleChartAiHandle | null }): unknown;
  };
  const ref = { current: null as SingleChartAiHandle | null };
  const view = () => harness.render(() => panel.render({}, ref));
  const storageKey = 'mingyu.v2.ai.singleReadings';
  const saved = () => JSON.parse(storage.getItem(storageKey) ?? '[]') as Array<{
    key: string; messages: Array<{ content: string; model?: string }>;
  }>;
  const finish = (index: number, content: string) => {
    calls[index]!.reply.resolve({ content, finishReason: 'stop' });
  };
  view();
  ref.current!.setAiPrompt({ text: '盘面提示 A' });
  findElement(view(), 'ai-start')!.onClick();
  finish(0, 'A 的原回答');
  await nextTask();
  const aKey = saved()[0]!.key;

  ref.current!.setAiPrompt({ text: '盘面提示 B' });
  findElement(view(), 'ai-model')!.onChange({ target: { value: 'model-B' } });
  findElement(view(), 'ai-start')!.onClick();
  finish(1, 'B 的原回答');
  await nextTask();
  const b = saved()[0]!;
  assert.notEqual(aKey, b.key);
  assert.equal(b.messages[0]?.model, 'model-B');
  storage.setItem(storageKey, JSON.stringify([
    { ...b, messages: [{ role: 'assistant', content: { bad: true } }] },
    { ...b, key: 'bad-role', messages: [{ role: 'tool', content: '作废' }] },
    { ...b, key: 'bad-reasoning', messages: [{ role: 'assistant', content: '作废', reasoning: 42 }] },
    ...saved(),
  ]));

  ref.current!.setAiPrompt({ text: '盘面提示 A' });
  findElement(view(), 'ai-question')!.onChange({ target: { value: '继续追问 A' } });
  findElement(view(), 'ai-ask')!.onClick();
  assert.ok(calls[2]!.messages.some(({ content }) => content === 'A 的原回答'));
  ref.current!.setAiPrompt({ text: '盘面提示 B' });
  assert.equal(calls[2]!.signal.aborted, true);
  finish(2, '迟到的 A 回复');
  await nextTask();
  assert.deepEqual(saved().find(({ key, messages }) => key === b.key && typeof messages[0]?.content === 'string'), b);
  assert.equal(saved().find(({ key }) => key === aKey)?.messages.length, 1);

  findElement(view(), 'ai-model')!.onChange({ target: { value: 'model-C' } });
  findElement(view(), 'ai-question')!.onChange({ target: { value: '继续追问 B' } });
  findElement(view(), 'ai-ask')!.onClick();
  assert.deepEqual(calls[3]!.messages.map(({ content }) => content), ['盘面提示 B', 'B 的原回答', '继续追问 B']);
  finish(3, 'B 的新回复');
  await nextTask();
  assert.equal(saved().length, 2);
  assert.equal(saved()[0]!.messages.at(-1)!.content, 'B 的新回复');
  assert.deepEqual(saved()[0]!.messages.map(({ model }) => model), ['model-B', undefined, 'model-C']);

  findElement(view(), 'ai-list')!.onClick();
  harness.unmount();
  assert.equal(modelRequests[0]?.aborted, true);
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
    '../../web-agent': {
      runAgentTurn: ({ signal, callbacks }: { signal: AbortSignal; callbacks: RunAgentTurnCallbacks }) => {
        const reply = deferred<{ finalContent: string; finishReason: string; toolTraces: []; nextApiHistory: [] }>();
        runs.push({ signal, callbacks, reply });
        return reply.promise;
      },
      compressApiHistoryToolOutputs: (messages: unknown) => messages,
    },
  });
  const { useAgentChat } = await import('../src/app/hooks/useAgentChat');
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
  const writer = await import('../src/v2-ui/cases-store?track-c-writer');
  const reader = await import('../src/v2-ui/cases-store?track-c-reader');
  const head = Array.from({ length: 30 }, (_, i): DivinationRecord => ({
    id: `head-${i}`, type: 'divination', method: 'liuyao', methodLabel: '六爻',
    question: `记录 ${i}`, inputJson: '{}', caseId: null,
    createdAt: new Date(Date.UTC(2200, 0, i + 1)).toISOString(),
    updatedAt: new Date(Date.UTC(2200, 0, i + 1)).toISOString(),
  }));
  assert.equal((await writer.importDivinationRecords(head)).added, 30);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 30);
  const mirror = storage.getItem(DIVINATION_RECORDS_STORAGE_KEY);
  assert.equal(JSON.parse(mirror!).length, 30);

  const original = { summary: { title: '镜像外的原盘' }, prompt: { text: '原盘' }, data: {} };
  const hidden = await writer.saveDivinationRecord({
    id: 'hidden', method: 'liuyao', caseId: null, inputJson: '{}', question: '镜像外的记录', result: original,
  });
  assert.equal(hidden?.id, 'hidden');
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), mirror);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 31);
  assert.deepEqual(await reader.loadDivinationRecordResult('hidden'), original);

  const imported = { ...head[0]!, id: 'imported', createdAt: '2000-01-01', updatedAt: '2000-01-01' };
  assert.equal((await writer.importDivinationRecords([imported])).added, 1);
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), mirror);
  assert.equal((await reader.ensureDivinationHistoryReady()).length, 32);

  deliverBroadcasts = false;
  await writer.deleteDivinationRecord('hidden');
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), mirror);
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
