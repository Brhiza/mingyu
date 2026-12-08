import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { DomainError } from '../../src/core/domain-error';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { splitPromptQuestion } from '../../src/prompt/prompt-question';
import { formatPromptForTier, transformResultPrompt } from '../../src/app/components/result/result-prompt';
import { buildDivinationPayload, validateDivinationFormInput, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import type { DayangLineResult } from '../../src/app/components/divination/ritual-rng';
import { numberEnergyInput } from '../../src/schemas/index';
import { createShuffledLenormandDeck, createShuffledTarotDeck } from '../../src/interactive';
import { getDivinationTime, getProlepticGregorianSolarDay } from '../../src/systems/calendar';
import { getLunarDayAt } from '../../src/systems/lunar-calendar';
import { DEFAULT_WORKSPACE_PREFERENCES } from '../../src/app/workspace-catalog';
import { setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import { loadStoredSingleReadings } from '../../src/web/workspace/single-reading-storage';
import { runRangeScanInBackground } from '../../src/workers/range-runner';
import type { RangeWorkerRequest, RangeWorkerResponse } from '../../src/workers/range.worker';
import { browserQizhengPeriodDataset } from '../../src/data/loaders/qizheng-period-data';

const currentTime = '2026-06-15T00:00:00Z';
const question = '怎样平衡工作和家庭？';
const manualLiuyao = { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] };

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function hookRenderer(t: TestContext, ...files: string[]) {
  let cursor = 0;
  const state: unknown[] = [];
  const effects = new Map<number, () => void>();
  const pendingEffects: Array<() => void> = [];
  const remember = <T>(slot: number, init: () => T): T => {
    if (!(slot in state)) state[slot] = init();
    return state[slot] as T;
  };
  const memo = <T>(make: () => T, deps?: readonly unknown[]): T => {
    const slot = cursor++;
    const previous = state[slot] as { deps?: readonly unknown[]; value: T } | undefined;
    if (deps && previous?.deps?.length === deps.length && deps.every((dep, index) => Object.is(dep, previous.deps?.[index]))) return previous.value;
    const value = make();
    state[slot] = { deps, value };
    return value;
  };
  const effect = (run: () => (() => void) | void, deps?: readonly unknown[]) => {
    const slot = cursor;
    memo(() => pendingEffects.push(() => {
      effects.get(slot)?.();
      const cleanup = run();
      if (cleanup) effects.set(slot, cleanup);
      else effects.delete(slot);
    }), deps);
  };
  const hooks = {
    forwardRef: (render: unknown) => ({ render }),
    lazy: () => () => null,
    useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
    useState<T>(init: T | (() => T)) {
      const slot = cursor++;
      return [remember(slot, () => typeof init === 'function' ? (init as () => T)() : init),
        (next: T | ((previous: T) => T)) => {
          state[slot] = typeof next === 'function' ? (next as (value: T) => T)(state[slot] as T) : next;
        }];
    },
    useMemo: memo,
    useCallback: <T>(callback: T, deps?: readonly unknown[]) => memo(() => callback, deps),
    useEffect: effect,
    useLayoutEffect: effect,
    useImperativeHandle<T>(ref: { current: T }, make: () => T) { ref.current = make(); },
  };
  const key = `batch10:${files[0]}`;
  setGlobal(t, key, hooks);
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== 'react' || !files.some((file) => context.parentURL?.endsWith('/' + file))) return next(specifier, context);
      const source = Object.keys(hooks).map((name) => `export const ${name} = globalThis[${JSON.stringify(key)}].${name};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
    load(url, context, next) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
    },
  });
  t.after(() => {
    for (const cleanup of effects.values()) cleanup();
    loader.deregister();
  });
  return <T>(render: () => T): T => {
    cursor = 0;
    const tree = render();
    for (const run of pendingEffects.splice(0)) run();
    return tree;
  };
}

type ElementProps = Record<string, any>;
function findProps(tree: unknown, match: (props: ElementProps) => boolean): ElementProps | undefined {
  if (Array.isArray(tree)) {
    for (const part of tree) {
      const found = findProps(part, match);
      if (found) return found;
    }
  }
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return;
  const props = tree.props as ElementProps;
  return match(props) ? props : findProps(props.children, match);
}

test('range Worker aborts stalled asteroid fetches and the shard loader also times out a stalled body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const messages: RangeWorkerResponse[] = [];
  const worker = {
    postMessage(message: RangeWorkerResponse) { messages.push(message); },
    onmessage: undefined as undefined | ((event: { data: RangeWorkerRequest }) => Promise<void>),
  };
  setGlobal(t, 'self', worker);
  setGlobal(t, '__MINGYU_BROWSER_ASSETS__', true);
  const requests: { url: string; signal?: AbortSignal | null }[] = [];
  const fourRequests = Promise.withResolvers<void>();
  const fifthRequest = Promise.withResolvers<void>();
  setGlobal(t, 'fetch', (url: string, init?: RequestInit) => {
    requests.push({ url, signal: init?.signal });
    if (requests.length === 4) fourRequests.resolve();
    if (requests.length === 5) fifthRequest.resolve();
    if (url.startsWith('/qizheng-period-data/')) {
      // A response with headers and a body stream that never yields.
      return Promise.resolve(new Response(new ReadableStream(), { headers: { 'content-type': 'application/json' } }));
    }
    return new Promise<Response>(() => {});
  });
  await import('../../src/workers/range.worker');
  const pending = worker.onmessage!({ data: {
    id: 20, kind: 'astrolabe-range',
    payload: { question, currentTime, birth: { year: 1990, month: 6, day: 15, hour: 12, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
      range: { start: '1990-06-15T04:00:00Z', end: '1990-06-15T04:00:02Z' }, options: { includeAsteroids: true } },
  } });
  await Promise.race([fourRequests.promise, pending]);
  assert.deepEqual(messages.map(({ type }) => type), ['ready']);
  assert.equal(requests.length, 4);
  assert.ok(requests.every(({ url, signal }) => url.startsWith('/asteroid-data/') && signal && !signal.aborted));
  t.mock.timers.tick(15_000);
  await pending;
  assert.equal(messages.at(-1)?.type, 'error');
  assert.match((messages.at(-1) as Extract<RangeWorkerResponse, { type: 'error' }>).error, /资源加载超时/);
  assert.ok(requests.every(({ signal }) => signal?.aborted));

  const shard = browserQizhengPeriodDataset('shard-2025-2049');
  await Promise.race([fifthRequest.promise, shard.catch(() => {})]);
  t.mock.timers.tick(15_000);
  await assert.rejects(shard, /资源加载超时/);
  assert.equal(requests.length, 5);
  assert.equal(requests.at(-1)?.signal?.aborted, true);
});

test('dual-person loose births merge timezone and coordinates before defaults, and report conflicts', async () => {
  const person2 = { birth: '1992-05-12 10:30+08:00', timezone: '8', gender: '女' };
  const loose = { question, currentTime, person1: { birth: '2024-02-04 08:00', timeZoneId: 'America/Los_Angeles', gender: '男' }, person2 };
  const input = normalizeAgentToolInput('bazi-synastry', loose);
  const result = await calculate('bazi-synastry', input);
  const chart = result.data.charts.person1;
  assert.equal(chart.basis.utcTimestamp, Date.parse('2024-02-04T16:00:00Z'));
  assert.equal(chart.pillars.year.ganZhi, '甲辰');
  assert.equal(chart.pillars.month.ganZhi, '丙寅');
  assert.equal(result.data.input.person1.timezone, undefined);
  assert.equal(result.data.input.person2.timezone, 8);
  assert.equal(result.data.input.person2.gender, 'female');

  const astro = normalizeAgentToolInput('astrolabe-synastry', {
    ...loose, person1: { ...loose.person1, latitude: '34.05', longitude: '-118.24' },
  });
  assert.deepEqual(astro.person1, {
    year: 2024, month: 2, day: 4, hour: 8, minute: 0, second: 0, timeZoneId: 'America/Los_Angeles',
    latitude: 34.05, longitude: -118.24, gender: 'male',
  });
  await calculate('astrolabe-synastry', astro);
  const ziwei = normalizeAgentToolInput('ziwei-synastry', loose);
  assert.deepEqual(ziwei.person1, { gender: 'male', birth: {
    year: 2024, month: 2, day: 4, timeZoneId: 'America/Los_Angeles', clock: { kind: 'exact', hour: 8, minute: 0, second: 0 },
  } });
  const maya = normalizeAgentToolInput('maya', loose);
  assert.equal((maya.person1 as Record<string, unknown>).timeZoneId, 'America/Los_Angeles');
  for (const [method, person, field] of [
    ['bazi-synastry', { birth: '1992-05-12 10:30+08:00', timezone: 9 }, 'timezone'],
    ['bazi-synastry', { birth: '2024-02-04 08:00+08:00', timeZoneId: 'America/Los_Angeles' }, 'timezone'],
    ['bazi-synastry', { birth: { timeZoneId: 'Asia/Shanghai' }, timeZoneId: 'America/Los_Angeles' }, 'timeZoneId'],
    ['astrolabe-synastry', { birth: { longitude: 30 }, longitude: 50 }, 'longitude'],
    ['ziwei-synastry', { birth: { clock: { hour: 8 } }, clock: { hour: 9 } }, 'clock.hour'],
  ] as const) {
    assert.throws(() => normalizeAgentToolInput(method, { ...loose, person2: person }),
      (error: unknown) => error instanceof DomainError && error.code === 'INPUT_VALIDATION_ERROR'
        && error.path === `person2.birth.${field}` && /冲突/.test(error.message));
  }
  const fallBack = normalizeAgentToolInput('bazi-synastry', { ...loose,
    person1: { birth: '2024-11-03 01:30-07:00', timeZoneId: 'America/Los_Angeles' },
  });
  assert.equal((await calculate('bazi-synastry', fallBack)).data.charts.person1.basis.utcTimestamp,
    Date.parse('2024-11-03T08:30:00Z'));
});

test('range calculations and reprompts preserve every branch and comparison rule at every prompt tier', async () => {
  const custom = '我想问下一步怎么做。\n\n【任务】\n保留用户的标题。\n\n【问题】\n这是原话。';
  const cases = [
    { method: 'liuyao', rule: '范围解读要求', count: 3, range: { start: '2026-06-15T22:40:00+08:00', end: '2026-06-16T00:40:00+08:00' },
      settings: { liuyao: { ...manualLiuyao, ziHourMode: '00:00' } } },
    { method: 'jinkoujue', rule: '范围任务', count: 2, range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' },
      settings: { jinkoujue: { method: 'branch', branch: '午' } } },
  ] as const;
  for (const { method, rule, count, range, settings } of cases) {
    const result = await calculate(method, { question, currentTime, range, ...settings });
    const follow = await reprompt({ method, result, question: custom, currentTime });
    assert.equal(result.data.branches.length, count);
    assert.equal([...result.prompt.text.matchAll(/^【问题】$/gm)].length, 1);
    assert.equal(splitPromptQuestion(follow.prompt.text).questionSection, `【问题】\n${custom}`);
    for (const tier of ['brief', 'standard', 'deep'] as const) {
      const empty = formatPromptForTier(follow.prompt.text, tier, '');
      assert.equal([...empty.matchAll(/^【分支 \d+】$/gm)].length, count);
      assert.ok(empty.includes(`【${rule}】`));
      assert.doesNotMatch(empty, /【问题】|我想问下一步|保留用户的标题/);
      const formatted = transformResultPrompt(follow.prompt.text, method, {
        questionDraft: custom, promptDensityTier: tier, currentCtx: { mode: 'divination', question: custom },
      } as Parameters<typeof transformResultPrompt>[2]);
      assert.ok(formatted.includes(`【${rule}】`));
      assert.ok(formatted.endsWith(`【问题】\n${custom}`));
    }
  }
  assert.equal(formatPromptForTier('【事实】\n盘面\n\n【问题】', 'standard', ''), '【事实】\n盘面');
});

test('Tarot and Lenormand retain shown cards, shuffle mode and supplied draw provenance', async () => {
  for (const [reversalMode, selectionMode, drawMethod] of [
    ['upright-only', 'interactive', '用户逐张抽取牌面'],
    ['balanced', 'random', '界面随机抽取牌面'],
    ['realistic', 'manual', '用户按牌位手工录入'],
  ] as const) {
    const cards = (await createShuffledTarotDeck({ reversalMode })).slice(0, 3);
    const input = buildDivinationPayload({
      method: 'tarot', question, liveNowDate: new Date(currentTime), tarotSpreadId: 'three', tarotDeckScope: 'all',
      tarotDrawMode: selectionMode, tarotReversalMode: reversalMode, tarotDrawnCards: cards,
    } as DivinationFormStateSnapshot);
    const result = await calculate('tarot', { ...input, currentTime });
    assert.equal(result.data.draw.reversalMode, selectionMode === 'manual' ? undefined : reversalMode);
    assert.equal(result.data.draw.method, drawMethod);
    assert.deepEqual(result.data.cards.map(({ id, reversed }) => ({ id, reversed })), cards.map(({ id, reversed }) => ({ id, reversed })));
    const follow = await reprompt({ method: result.method, result, question, currentTime });
    if (reversalMode === 'upright-only') {
      assert.match(follow.prompt.text, /仅正位/);
      assert.doesNotMatch(follow.prompt.text, /约 30% 逆位/);
    }
  }
  await assert.rejects(() => calculate('tarot', { question, currentTime, tarot: {
    reversalMode: 'upright-only', selectionMode: 'random', manualCards: [{ id: 1, reversed: true }],
  } }), /与仅正位设置不一致/);
  const cards = (await createShuffledLenormandDeck()).slice(0, 3);
  for (const [mode, label] of [['random', '界面随机抽取牌面'], ['manual', '用户按牌位手工录入'], ['interactive', '用户逐张抽取牌面']] as const) {
    const payload = buildDivinationPayload({
      method: 'lenormand', question, liveNowDate: new Date(currentTime), lenormandSpreadId: 'three', lenormandDrawMode: mode, lenormandDrawnCards: cards,
    } as DivinationFormStateSnapshot);
    const result = await calculate('lenormand', { ...payload, currentTime });
    assert.equal(result.data.draw.method, label);
    assert.deepEqual(result.data.cards.map(({ id }) => id), cards.map(({ id }) => id));
    await reprompt({ method: result.method, result, question, currentTime });
  }
});

test('interactive and one-click yarrow casts submit the exact eighteen splits and replay six lines', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  setGlobal(t, 'window', { setTimeout, clearTimeout });
  const render = hookRenderer(t, 'ManualCastStudio.tsx');
  const { useInteractiveLiuyaoParts } = await import('../../src/app/components/divination/ManualCastStudio');
  let yarrowLines: DayangLineResult[] = [];
  const view = () => render(() => useInteractiveLiuyaoParts({
    mode: 'yarrow', yarrowLines, coinThrows: [], manualYaos: [], isShaking: false,
    onRequestShakeCoin() {}, onUpdateCoins() {}, onUpdateManual() {},
    onUpdateYarrow(next) { yarrowLines = next; },
  }));
  const select = findProps(view().leftExtra, (props) => typeof props.onSplitCast === 'function')!;
  select.onSplitCast(24);
  t.mock.timers.tick(210);
  const second = findProps(view().leftExtra, (props) => props.activeSplitInfo?.step === 2);
  assert.ok(second);
  assert.equal(second.activeSplitInfo.left + second.activeSplitInfo.right, second.activeSplitInfo.before);
  t.mock.timers.tick(430);
  assert.equal(yarrowLines[0].changes[0].left, 24);
  assert.equal(yarrowLines[0].changes.length, 3);
  const snapshot = () => ({
    method: 'liuyao', question, timeMode: 'now', liveNowDate: new Date(currentTime), liuyaoCastMode: 'yarrow', liuyaoYarrowLines: yarrowLines,
    liuyaoTimeStandard: 'beijing', liuyaoTimezoneOffsetMinutes: 480,
  } as DivinationFormStateSnapshot);
  assert.match(validateDivinationFormInput(snapshot())!, /演满六爻/);
  findProps(view().actions, (props) => props.children === '连演六爻')!.onClick();
  assert.ok(view().isComplete);
  assert.equal(validateDivinationFormInput(snapshot()), null);
  const payload = buildDivinationPayload(snapshot());
  const splits = yarrowLines.flatMap((line) => line.changes.map(({ left }) => left));
  assert.equal(splits.length, 18);
  assert.deepEqual(payload.liuyao, { ...payload.liuyao as object, method: 'yarrow', yarrowSplits: splits });
  assert.equal(Object.hasOwn(payload.liuyao as object, 'yaos'), false);
  const result = await calculate('liuyao', { ...payload, currentTime });
  assert.equal(result.data.generation.method, 'yarrow');
  assert.deepEqual(result.data.yaoArray, yarrowLines.map(({ value }) => value));
  assert.deepEqual(result.data.generation.yarrow.lines.flatMap(({ changes }) => changes.map(({ left }) => left)), splits);
  assert.match((await reprompt({ method: result.method, result, currentTime, question })).prompt.text, /蓍草/);
});

function fakeHistory() {
  const entries = [{ state: null as any, url: 'https://workspace.example/' }];
  let index = 0;
  const target = new EventTarget();
  const urlAt = (url?: string) => new URL(url ?? entries[index].url, entries[index].url).href;
  const history = {
    get state() { return entries[index].state; },
    pushState(state: unknown, _unused: string, url?: string) {
      entries.splice(index + 1, entries.length, { state: structuredClone(state), url: urlAt(url) });
      index++;
    },
    replaceState(state: unknown, _unused: string, url?: string) {
      entries[index] = { state: structuredClone(state), url: urlAt(url) };
    },
    go(delta: number) {
      assert.ok(entries[index + delta]);
      index += delta;
      target.dispatchEvent(new Event('popstate'));
    },
  };
  return Object.assign(target, {
    history, innerWidth: 390,
    location: {
      get pathname() { return new URL(entries[index].url).pathname; },
      get search() { return new URL(entries[index].url).search; },
      get href() { return entries[index].url; },
    },
  });
}

test('browser Back and Forward restore the mobile back stack for the exact navigation entry', async (t) => {
  const browser = fakeHistory();
  const render = hookRenderer(t, 'useWorkspaceNavigation.ts', 'useWorkspaceBrowserNavigation.ts', 'useEdgeSwipeBack.ts');
  setGlobal(t, 'window', browser);
  const { useWorkspaceNavigation } = await import('../../src/app/hooks/useWorkspaceNavigation');
  const { useWorkspaceBrowserNavigation } = await import('../../src/app/hooks/useWorkspaceBrowserNavigation');
  const noop = () => {};
  const route: Record<string, any> = {
    activeRoute: 'home', activeMethod: 'bazi', activeFeatureId: '', activeDomainHint: 'home', activeDomain: 'home',
    fortuneScope: 'daily', currentUtilityMainTab: 'name-char', currentAlmanacSubTab: 'calendar',
    currentNameCharSubTab: 'character-query', compatibilityMethod: 'bazi-synastry',
    preferredPersonalChartTab: 'bazi', currentDivinationMethod: 'liuyao',
    setCompatibilityEditSelf: noop, setCurrentDivinationMethod: noop, setPreferredPersonalChartTab: noop, setCompatibilityMethod: noop,
  };
  for (const key of ['activeRoute', 'activeMethod', 'activeFeatureId', 'activeDomainHint', 'fortuneScope',
    'currentUtilityMainTab', 'currentAlmanacSubTab', 'currentNameCharSubTab']) {
    route['set' + key[0].toUpperCase() + key.slice(1)] = (value: unknown) => {
      route[key] = value;
      if (key === 'activeDomainHint') route.activeDomain = value;
    };
  }
  const chat = { agentRunningRef: { current: true }, activeAgentSessionId: '', agentSessionsRef: { current: [] },
    setActiveAgentSessionId: noop, addAgentSession: noop };
  const resultState = { mobileResultAssistantOpen: false, resultControllerRef: { current: null },
    activeResultMetaRef: { current: {} }, lastResultContextRef: { current: {} },
    resultOpenGeneration: { invalidate: noop }, setMobileResultAssistantOpen: noop };
  const dialogs = { consumeModalBackPopState: () => false, hasOpenWorkspaceModal: false,
    setDrawerTab: noop, setDrawerFillTarget: noop, setChartError: noop, setTimeReverseContext: noop };
  const results = { restoreResultFromLocation: async () => {}, callbacksRef: { current: {} } };
  const view = () => render(() => {
    const nav = useWorkspaceNavigation(route as Parameters<typeof useWorkspaceNavigation>[0], chat,
      resultState as Parameters<typeof useWorkspaceNavigation>[2], dialogs, { setStoreRevision: noop });
    const ui = useWorkspaceBrowserNavigation(route as Parameters<typeof useWorkspaceBrowserNavigation>[0],
      resultState as Parameters<typeof useWorkspaceBrowserNavigation>[1], dialogs, DEFAULT_WORKSPACE_PREFERENCES, chat, nav,
      results as Parameters<typeof useWorkspaceBrowserNavigation>[6]);
    return { nav, ui };
  });
  view().ui.domainTabs.find(({ id }) => id === 'tools')!.onClick();
  view().nav.navigateToUtilities('character-query');
  const dictionaryEntryId = browser.history.state.mingyuNavigation.id;
  view().nav.navigateToUtilities('zhouyi');
  view().nav.navigateToUtilities('terms');
  const termsEntryId = browser.history.state.mingyuNavigation.id;
  assert.notEqual(termsEntryId, dictionaryEntryId);

  browser.history.go(-2);
  assert.equal(route.currentNameCharSubTab, 'character-query');
  assert.deepEqual(view().nav.navBackStackRef.current.map(({ route }) => route), ['tools']);
  browser.history.go(2);
  assert.equal(browser.history.state.mingyuNavigation.id, termsEntryId);
  assert.equal(view().nav.navBackStackRef.current.at(-1)?.nameCharSubTab, 'zhouyi');

  browser.history.go(-2);
  view().ui.handleMobileBack();
  assert.equal(route.activeRoute, 'tools');
  assert.equal(browser.location.pathname, '/tools');
  assert.equal(browser.history.state.mingyuNavigation.id, dictionaryEntryId);
});

test('stopping a real single-chart follow-up exports the submitted question, partial answer and stop status', async (t) => {
  const rows = new Map<string, string>();
  const storage = {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { rows.set(key, value); },
    removeItem: (key: string) => { rows.delete(key); },
  };
  const browser = Object.assign(new EventTarget(), { localStorage: storage, setTimeout() {} });
  setGlobal(t, 'window', browser);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'indexedDB', undefined);
  let downloaded: Blob | undefined;
  let clicks = 0;
  setGlobal(t, 'document', { createElement: () => ({ click: () => { clicks++; } }) });
  t.mock.method(URL, 'createObjectURL', (blob: Blob) => { downloaded = blob; return 'blob:test'; });

  let requests = 0;
  let pendingSignal: AbortSignal | undefined;
  setGlobal(t, 'fetch', async (_input: string, init: RequestInit) => {
    requests++;
    const complete = requests === 1;
    pendingSignal = init.signal ?? undefined;
    const response = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = { choices: [{ delta: { content: complete ? '整体解读正文' : '已收到的追问残答' }, finish_reason: complete ? 'stop' : null }] };
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
        if (complete) controller.close();
        else init.signal?.addEventListener('abort', () => controller.close(), { once: true });
      },
    });
    return new Response(response, { headers: { 'content-type': 'text/event-stream' } });
  });
  assert.equal(setWebAiMode('custom', true), true);
  assert.equal(writeWebAiConfig({ baseUrl: 'https://model.example/v1', model: 'mock-model' }), true);
  const { mountSingleReading } = await import('./reading-panel-harness');
  const reading = mountSingleReading(t, '【盘面】\n本命盘资料');
  reading.start();
  await new Promise(setImmediate);
  assert.equal(loadStoredSingleReadings()[0]?.messages[0]?.content, '整体解读正文');

  reading.ask('下一步职业选择？');
  await new Promise(setImmediate);
  reading.stop();
  assert.equal(pendingSignal?.aborted, true);
  reading.export();
  assert.equal(clicks, 1);
  const md = await downloaded!.text();
  assert.equal([...md.matchAll(/^## 核心盘面解读$/gm)].length, 1);
  assert.match(md, /## 追问 1\n\n下一步职业选择？/);
  assert.match(md, /## 追问回复 1\n\n- 状态：已停止[\s\S]*已收到的追问残答/);
  const savedAfterStop = loadStoredSingleReadings()[0]?.messages ?? [];
  assert.equal(savedAfterStop.length, 3);
  assert.equal(savedAfterStop[2]?.content, '已收到的追问残答');
  assert.equal(savedAfterStop[2]?.status, 'stopped');

  reading.start();
  reading.stop();
  reading.export();
  const restarted = await downloaded!.text();
  assert.equal(loadStoredSingleReadings()[0]?.messages.length, 3);
  assert.equal(loadStoredSingleReadings()[0]?.messages[0]?.content, '整体解读正文');
  assert.match(restarted, /## 重新解读\n\n- 状态：已停止/);
});

test('range runner times out startup and stalled scans, renewing only on valid progress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let worker!: FakeWorker;
  class FakeWorker {
    onmessage?: (event: { data: unknown }) => void;
    request!: RangeWorkerRequest;
    terminations = 0;
    constructor() { worker = this; }
    postMessage(request: RangeWorkerRequest) { this.request = request; }
    terminate() { this.terminations++; }
    send(message: Record<string, unknown>) { this.onmessage?.({ data: { id: this.request.id, ...message } }); }
  }
  setGlobal(t, 'window', {});
  setGlobal(t, 'Worker', FakeWorker);
  const startup = runRangeScanInBackground('astrolabe-range', {});
  worker.send({ id: -1, type: 'ready' });
  worker.send({ type: 'progress', completed: 2, total: 1 });
  t.mock.timers.tick(30_000);
  await assert.rejects(startup, { code: 'WORKER_START_TIMEOUT', message: /启动超时/ });
  assert.equal(worker.terminations, 1);

  const seen: number[] = [];
  const stalled = runRangeScanInBackground('qizheng-range', {}, { onProgress: (completed) => seen.push(completed) });
  worker.send({ type: 'ready' });
  t.mock.timers.tick(45_000);
  worker.send({ type: 'progress', completed: 5, total: 10 });
  t.mock.timers.tick(59_999);
  worker.send({ type: 'ready' });
  worker.send({ type: 'progress', completed: 5, total: 10 });
  worker.send({ type: 'progress', completed: 6, total: 11 });
  assert.equal(worker.terminations, 0);
  t.mock.timers.tick(1);
  await assert.rejects(stalled, { code: 'WORKER_IDLE_TIMEOUT', message: /没有进展/ });
  assert.deepEqual(seen, [5]);
  assert.equal(worker.terminations, 1);

  const completed = runRangeScanInBackground('qizheng-range', {});
  worker.send({ type: 'progress', completed: 1, total: 1 });
  worker.send({ type: 'result', result: '完成' });
  assert.equal(await completed, '完成');
  t.mock.timers.tick(60_000);
  assert.equal(worker.terminations, 1);
  const abort = new AbortController();
  const canceled = runRangeScanInBackground('qizheng-range', {}, { signal: abort.signal });
  abort.abort();
  await assert.rejects(canceled, { name: 'AbortError' });
  t.mock.timers.tick(60_000);
  assert.equal(worker.terminations, 1);
});

test("historical ISO instants use continuous day math", async () => {
  const at = '1582-10-10T04:00:00Z';
  const options = { question, currentTime, ssgw: { method: 'manual', number: 1 } };
  const sign = await calculate('ssgw', { ...options, divinationTime: at });
  const expected = getDivinationTime(new Date(at)).ganzhi;
  assert.deepEqual(sign.data.ganzhi, expected);
  assert.equal(getProlepticGregorianSolarDay({ year: 1582, month: 10, day: 10 }).toString(), '1582年9月30日');
  await reprompt({ method: 'ssgw', result: sign, question, currentTime });
  const range = { start: at, end: '1582-10-10T04:02:00Z' };
  const scan = await calculate('liuyao', { question, currentTime, range, liuyao: manualLiuyao });
  const branch = scan.data.branches[0];
  assert.deepEqual(branch.data.ganzhi, expected);
  assert.deepEqual(branch.background.solar, { year: 1582, month: 10, day: 10 });
  assert.equal(branch.background.lunar.day, getLunarDayAt(Date.parse(at)).getDay());
  await reprompt({ method: 'liuyao', result: scan, question, currentTime });

  const early = '1582-10-01T04:00:00Z';
});

test('CLI calculate and reprompt validate language overrides using canonical aliases', () => {
  const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { encoding: 'utf8' });
  for (const field of ['outputLanguage', 'lang', 'language']) {
    const mismatch = cli('calculate', 'tarot', '--lang', 'en', '--input', JSON.stringify({ question, currentTime, [field]: 'ja' }));
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /语言参数冲突.*outputLanguage/);
    assert.equal(mismatch.stdout, '');
  }
  const aliased = cli('calculate', 'tarot', '--lang', 'English', '--output-language', 'en',
    '--input', JSON.stringify({ question, currentTime, outputLanguage: 'eng' }));
  assert.equal(aliased.status, 0, aliased.stderr);
  const result = JSON.parse(aliased.stdout);
  assert.equal(result.outputLanguage, 'en');
  const body = JSON.stringify({ result, question, currentTime, outputLanguage: 'Japanese' });
  const follow = cli('reprompt', 'tarot', '--lang', 'ja', '--input', body);
  assert.equal(follow.status, 0, follow.stderr);
  assert.equal(JSON.parse(follow.stdout).outputLanguage, 'ja');
  const conflict = cli('reprompt', 'tarot', '--lang', 'en', '--input', body);
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /语言参数冲突.*outputLanguage/);
});

test('number-energy form and strict schema accept 64 formatted digits and reject 65', async (t) => {
  const render = hookRenderer(t, 'UtilitiesView.tsx');
  const { UtilitiesView } = await import('../../src/app/views/UtilitiesView');
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  const noop = () => {};
  const view = () => render(() => UtilitiesView({
    currentUtilityMainTab: 'number-energy', currentAlmanacSubTab: 'calendar', currentNameCharSubTab: 'zhouyi',
    personalCases: [], divinationLatestPayloadRef: { current: {} }, onNavigateHome: noop, onNavigateToUtilities: noop,
    onOpenAlmanacPreset: noop, onOpenZhouyiResult: noop,
    onExecuteDivination: (method, payload) => { calls.push({ method, payload }); },
  }));
  const enter = (value: string) => findProps(view(), (props) => props.type === 'text' && typeof props.onChange === 'function')!.onChange({ target: { value } });
  const submit = () => findProps(view(), (props) => props.children === '解析数字')!.onClick();
  const formatted = Array(64).fill('１').join('-');
  assert.equal(formatted.length, 127);
  enter(formatted);
  submit();
  assert.equal(calls[0].method, 'number-energy');
  const result = await calculate('number-energy', calls[0].payload);
  assert.equal(result.data.input.value, formatted);
  assert.equal(result.data.normalized, '1'.repeat(64));
  await reprompt({ method: result.method, result, question, currentTime });
  enter(formatted + '-1');
  submit();
  assert.equal(calls.length, 1);
  assert.ok(findProps(view(), ({ children }) => children === '请输入 1 至 64 位号码。'));
  assert.equal(numberEnergyInput.safeParse({ question, value: formatted + '-1' }).success, false);
  assert.equal(numberEnergyInput.safeParse({ question, value: '- -' }).success, false);
});

test('Zhouyi search and Ten Wings give an accurate range for populated pages and a notice for empty pages', async () => {
  for (const query of [{ kind: 'search', text: '乾' }, { kind: 'wings' }]) {
    const first = await calculate('zhouyi', { question, currentTime, query: { ...query, offset: 0, limit: 1 } });
    const total = first.data.result.total;
    assert.ok(total > 0);
    assert.match(first.prompt.text, /当前展示第 1–1/);
    for (const offset of [total, 64]) {
      const empty = await calculate('zhouyi', { question, currentTime, query: { ...query, offset, limit: 1 } });
      assert.equal(empty.data.result.total, total);
      assert.deepEqual(empty.data.result.items, []);
      assert.match(empty.prompt.text, /当前页无结果/);
      assert.doesNotMatch(empty.prompt.text, /当前展示第/);
      assert.match((await reprompt({ method: 'zhouyi', result: empty, question, currentTime })).prompt.text, /当前页无结果/);
    }
  }
  const noHits = await calculate('zhouyi', { question, currentTime, query: { kind: 'search', text: 'Unmatched by any hexagram' } });
  assert.match(noHits.prompt.text, /共匹配 0 卦（当前页无结果/);
});
