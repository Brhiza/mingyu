import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { DEFAULT_WORKSPACE_PREFERENCES } from '../../src/app/workspace-catalog';
import { parseWorkspaceLocation } from '../../src/app/workspace-router';
import { buildDivinationPayload, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import { computeDayangThreeChanges } from '../../src/app/components/divination/ritual-rng';
import {
  addFloorPlanMarker, commitHouseProfilesStore, createDefaultHouseProfile, loadHouseProfilesStore,
  MAX_FLOOR_PLAN_MARKERS, saveHouseProfilesStore, updateHouseProfile, type FloorPlanMarker,
} from '../../src/app/components/fengshui/fengshui-store';
import { calculate, reprompt } from '../../src/core';
import { DomainError } from '../../src/core/domain-error';
import { fetchJsonAssetWithReload, parseJsonObjectAsset } from '../../src/data/loaders/json-asset';
import { splitPromptQuestion } from '../../src/prompt/prompt-question';

import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { listCaseBirthRepeatedOffsets, resolveCaseTimeZoneFields } from '../../src/web/workspace/case-birth';
import { createDefaultPersonalCase } from '../../src/web/workspace/history-codec';
import { formatPromptForTier } from '../../src/app/components/result/result-prompt';
import { WEB_AI_STORAGE_KEYS, writeWebAiConfig } from '../../src/web/web-ai';
import { setGlobal } from '../fixtures/board-dom';

const currentTime = '2026-06-15T00:00:00Z';
const question = '原问题';

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const registry = 'batch11-imports';
  setGlobal(t, registry, modules);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const filename = context.parentURL?.split('/').at(-1) ?? '';
      const replacement = modules[filename]?.[specifier];
      if (!replacement) return next(specifier, context);
      const path = [registry, filename, specifier].map((part) => `[${JSON.stringify(part)}]`).join('');
      const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
    load(url, context, next) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
    },
  });
  t.after(() => hook.deregister());
}

function hookRenderer(t: TestContext, ...files: string[]) {
  let cursor = 0;
  const slots: unknown[] = [];
  const cleanups = new Map<number, () => void>();
  const pending: Array<() => void> = [];
  const remember = <T>(slot: number, make: () => T): T => {
    if (!(slot in slots)) slots[slot] = make();
    return slots[slot] as T;
  };
  const useMemo = <T>(make: () => T, deps?: readonly unknown[]): T => {
    const slot = cursor++;
    const old = slots[slot] as { deps?: readonly unknown[]; value: T } | undefined;
    if (deps && old?.deps?.length === deps.length && deps.every((dep, index) => Object.is(dep, old.deps?.[index]))) return old.value;
    const value = make();
    slots[slot] = { deps, value };
    return value;
  };
  const useEffect = (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor;
    useMemo(() => pending.push(() => {
      cleanups.get(slot)?.();
      const cleanup = effect();
      if (cleanup) cleanups.set(slot, cleanup);
      else cleanups.delete(slot);
    }), deps);
  };
  const hooks = {
    forwardRef: (render: unknown) => ({ render }),
    lazy: () => () => null,
    Suspense: () => null,
    useId: () => 'test-id-' + cursor++,
    useMemo,
    useCallback: <T>(fn: T, deps?: readonly unknown[]) => useMemo(() => fn, deps),
    useEffect,
    useLayoutEffect: useEffect,
    useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
    useState<T>(init: T | (() => T)) {
      const slot = cursor++;
      return [remember(slot, () => typeof init === 'function' ? (init as () => T)() : init),
        (next: T | ((previous: T) => T)) => {
          slots[slot] = typeof next === 'function' ? (next as (value: T) => T)(slots[slot] as T) : next;
        }];
    },
    useImperativeHandle<T>(ref: { current: T }, make: () => T) { if (ref) ref.current = make(); },
  };
  const reset = () => {
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
    slots.length = 0;
  };
  mockImports(t, Object.fromEntries(files.map((file) => [file, { react: hooks }])));
  t.after(reset);
  return {
    reset,
    render<T>(render: () => T) {
      cursor = 0;
      const tree = render();
      for (const effect of pending.splice(0)) effect();
      return tree;
    },
  };
}

type Props = Record<string, any>;
function findProps(tree: unknown, predicate: (props: Props) => boolean): Props | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, predicate);
      if (found) return found;
    }
  }
  if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as Props;
    return predicate(props) ? props : findProps(props.children, predicate);
  }
}

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}

test('all four range engines keep a terminal question and retain every branch and comparison rule when cleared', async () => {
  const range = { start: '2026-06-15T22:40:00+08:00', end: '2026-06-16T00:40:00+08:00' };
  const followUp = '追问原话\n\n【任务】\n保留标题\n\n【问题】\n也保留这一行';
  const methods = [
    ['qimen', { qimen: { scope: 'hour', method: 'feipan' } }],
    ['liuren', {}],
    ['taiyi', { taiyi: { scope: 'hour' } }],
    ['huangji-jingshi', { huangji: { mode: 'datetime' } }],
  ] as const;
  for (const [method, settings] of methods) {
    const result = await calculate(method, { range, ...settings, question, currentTime });
    const count = result.data.branches.length;
    assert.ok(count > 1, method);
    assert.equal([...result.prompt.text.matchAll(/^【问题】$/gm)].length, 1, method);
    const replay = await reprompt({ method, result, question: followUp, currentTime });
    for (const [raw, expectedQuestion] of [[result.prompt.text, question], [replay.prompt.text, followUp]]) {
      const { body, questionSection } = splitPromptQuestion(raw);
      assert.equal(questionSection, `【问题】\n${expectedQuestion}`, method);
      assert.match(body, /【范围任务】/);
      for (const tier of ['brief', 'standard', 'deep'] as const) {
        const cleared = formatPromptForTier(raw, tier, '');
        assert.equal([...cleared.matchAll(/^【分支 \d+】$/gm)].length, count, method + ' ' + tier);
        assert.match(cleared, /【范围任务】/);
        assert.doesNotMatch(cleared, /【问题】|追问原话|原问题/);
        assert.ok(formatPromptForTier(raw, tier, expectedQuestion).endsWith(questionSection));
      }
    }
  }
});

test('flat and wrapped dual-person births reconcile embedded offsets with numeric and IANA fields', () => {
  const birth = { year: 2024, month: 2, day: 4, clock: '08:00+08:00' };
  const conflict = (path: string) => (error: unknown) =>
    error instanceof DomainError && error.path === path && /冲突/.test(error.message);
  for (const method of ['bazi-synastry', 'ziwei-synastry', 'astrolabe-synastry', 'maya', 'suyao'] as const) {
    for (const fields of [{ timezone: 9 }, { timeZoneId: 'America/Los_Angeles' }]) {
      for (const [person, path] of [
        [{ ...birth, ...fields }, 'person2.timezone'],
        [{ birth: { ...birth, ...fields } }, 'person2.birth.timezone'],
        [{ birth, ...fields }, 'person2.birth.timezone'],
        [{ ...fields, birth: '2024-02-04 08:00+08:00' }, 'person2.birth.timezone'],
      ] as const) {
        assert.throws(() => normalizeAgentToolInput(method, { person2: person }), conflict(path), method);
      }
    }
    for (const person of [
      { ...birth, clock: '01:30-08:00', month: 11, day: 3, timezone: '-8', timeZoneId: 'America/Los_Angeles' },
      { birth: { ...birth, clock: '08:00Z' }, timeZoneId: 'Etc/UTC' },
    ]) {
      const { person1 } = normalizeAgentToolInput(method, { person1: person });
      const normalized = method === 'ziwei-synastry' ? (person1 as Props).birth : person1 as Props;
      assert.equal(normalized.timezone, 'birth' in person ? 0 : -8);
    }
  }
});

test('chart history stores Zi Wei and restores it on Back, Forward, and reload', async (t) => {
  const browser = new EventTarget();
  const stack = [{ url: new URL('https://batch11.example/'), state: null as any }];
  let index = 0;
  const history = {
    get state() { return stack[index].state; },
    pushState(state: unknown, _unused: string, url: string) {
      stack.splice(index + 1, stack.length, { state: structuredClone(state), url: new URL(url, stack[index].url) });
      index++;
    },
    replaceState(state: unknown, _unused: string, url: string) {
      stack[index] = { state: structuredClone(state), url: new URL(url, stack[index].url) };
    },
    go(delta: number) { index += delta; browser.dispatchEvent(new Event('popstate')); },
  };
  const renderer = hookRenderer(t, 'useWorkspaceRouteState.ts', 'useWorkspaceNavigation.ts', 'useWorkspaceBrowserNavigation.ts', 'useEdgeSwipeBack.ts');
  Object.defineProperty(browser, 'location', { get: () => stack[index].url });
  setGlobal(t, 'window', Object.assign(browser, { history, innerWidth: 1000 }));
  const [{ useWorkspaceRouteState }, { useWorkspaceNavigation }, { useWorkspaceBrowserNavigation }] = await Promise.all([
    import('../../src/app/hooks/useWorkspaceRouteState'), import('../../src/app/hooks/useWorkspaceNavigation'),
    import('../../src/app/hooks/useWorkspaceBrowserNavigation'),
  ]);
  const prefs = { ...DEFAULT_WORKSPACE_PREFERENCES, defaultChartFeature: 'bazi' as const };
  const noop = () => {};
  const chat = { agentRunningRef: { current: true }, activeAgentSessionId: '', agentSessionsRef: { current: [] },
    setActiveAgentSessionId: noop, addAgentSession: noop };
  const result = { mobileResultAssistantOpen: false, resultControllerRef: { current: null },
    activeResultMetaRef: { current: {} }, lastResultContextRef: { current: {} },
    resultOpenGeneration: { invalidate: noop }, setMobileResultAssistantOpen: noop };
  const dialogs = { consumeModalBackPopState: () => false, hasOpenWorkspaceModal: false,
    setDrawerTab: noop, setDrawerFillTarget: noop, setChartError: noop, setTimeReverseContext: noop };
  const view = () => renderer.render(() => {
    const route = useWorkspaceRouteState(prefs);
    const navigation = useWorkspaceNavigation(route, chat, result as never, dialogs, { setStoreRevision: noop });
    const ui = useWorkspaceBrowserNavigation(route, result as never, dialogs, prefs, chat, navigation,
      { restoreResultFromLocation: async () => {}, callbacksRef: { current: {} } } as never);
    return { route, navigation, ui };
  });
  view().navigation.navigateToRoute('chart-input', { featureId: 'ziwei', method: 'ziwei', domain: 'personal-chart' });
  assert.equal(history.state.mingyuNavigation.chartMethod, 'ziwei');
  view().ui.domainTabs.find(({ id }) => id === 'tools')!.onClick();
  history.go(-1);
  assert.equal(view().route.preferredPersonalChartTab, 'ziwei');
  assert.equal(view().route.activeMethod, 'ziwei');
  history.go(1);
  assert.equal(view().route.activeRoute, 'tools');
  view().navigation.navigateToRoute('chart-input', { featureId: 'qizheng', method: 'qizheng', domain: 'personal-chart' });
  history.go(-2);
  assert.equal(view().route.activeMethod, 'ziwei');
  history.go(2);
  assert.equal(view().route.activeMethod, 'qizheng');
  renderer.reset();
  assert.equal(view().route.preferredPersonalChartTab, 'qizheng');
  assert.equal(parseWorkspaceLocation('/chart', '', prefs).method, 'bazi');
  assert.equal(parseWorkspaceLocation('/chart', '', prefs, { mingyuNavigation: { chartMethod: 'tarot' } }).method, 'bazi');
});

test('switching New York to Chicago clears the overlapping DST selection in the person draft', async (t) => {
  const renderer = hookRenderer(t, 'PersonFormCard.tsx', 'usePersonFormCard.ts', 'ChartInputView.tsx');
  const [{ PersonFormCard }, { ChartInputView }] = await Promise.all([
    import('../../src/app/components/person/PersonFormCard'), import('../../src/app/views/ChartInputView'),
  ]);
  let confirm: ((selection: Props) => void) | undefined;
  const birthPlaceModal = { open: (options: Props) => { confirm = options.onConfirm; } };
  const initialCase = createDefaultPersonalCase({
    year: '2024', month: '11', day: '3', birthHour: '01', birthMinute: '30',
    birthPlace: 'New York', timeZoneId: 'America/New_York', timezone: -5, longitude: -74, latitude: 40.71,
  });
  type Person = typeof initialCase;
  let updated: Person | undefined;
  const view = () => renderer.render(() => (PersonFormCard as unknown as { render(props: Props): unknown }).render({
    initialCase, birthPlaceModal, onChange: (person: Person) => { updated = person; },
  }));
  const choose = (displayName: string, timeZoneId: string, timezone: number) => {
    findProps(view(), (props) => props.id === 'self-birth-place-input')!.onClick();
    confirm!({ displayName, timeZoneId, timezone, longitude: -87.63, latitude: 41.88,
      provinceId: '', provinceName: '', cityId: '', cityName: '', districtId: '', districtName: '' });
  };
  choose('New York area', 'America/New_York', -4);
  assert.equal(resolveCaseTimeZoneFields(updated!).timezone, -5);
  choose('Chicago', 'America/Chicago', -6);
  assert.equal(updated!.timeZoneId, 'America/Chicago');
  assert.deepEqual(listCaseBirthRepeatedOffsets(updated!), [-5, -6]);
  assert.equal(updated!.timezone, undefined);
  assert.equal(resolveCaseTimeZoneFields(updated!).timezone, undefined);
  renderer.reset();
  const onSubmit = () => {};
  const chart = renderer.render(() => ChartInputView({
    seededPerson: updated!, personFormReady: true, onSubmit,
  } as Parameters<typeof ChartInputView>[0]));
  assert.equal(findProps(chart, (props) => Boolean(findProps(props.children, (child) =>
    child.children === '选择回拨前或回拨后')) && typeof props.onChange === 'function')?.value, '');
  assert.equal(findProps(chart, (props) => props.onClick === onSubmit)?.disabled, true);
});

test('JSON asset failure cancels unread responses and aborts each attempt before retry or rejection', async (t) => {
  const signals: AbortSignal[] = [];
  const canceled: Array<RequestCache | undefined> = [];
  const caches: Array<RequestCache | undefined> = [];
  let wrongMime = true;
  setGlobal(t, 'fetch', async (_url: string, init: RequestInit) => {
    if (signals.length) assert.equal(signals.at(-1)!.aborted, true);
    if (!wrongMime && init.cache === 'reload') return Response.json({ valid: true });
    caches.push(init.cache);
    signals.push(init.signal!);
    return wrongMime
      ? new Response(new ReadableStream({ cancel() { canceled.push(init.cache); } }),
        { headers: { 'content-type': 'text/html' } })
      : new Response('{', { headers: { 'content-type': 'application/json' } });
  });
  const parse = (response: Response) => parseJsonObjectAsset(response, '资源不可用', '格式有误');
  await assert.rejects(fetchJsonAssetWithReload('/asset.json', parse), /资源不可用/);
  assert.deepEqual(caches, [undefined, 'reload']);
  assert.deepEqual(canceled, caches);
  assert.ok(signals.every((signal) => signal.aborted));

  wrongMime = false;
  assert.deepEqual(await fetchJsonAssetWithReload('/asset.json', parse), { valid: true });
});

test('concurrent marker writes check the shared floor plan at the 30-marker limit', async (t) => {
  const storage = memoryStorage();
  setGlobal(t, 'window', { localStorage: storage });
  const marker = (index: number): FloorPlanMarker => ({ id: `m${index}`, kind: 'door', label: '门', x: 50, y: 50 });
  const profile = createDefaultHouseProfile({ id: 'house' });
  profile.floorPlan.markers = Array.from({ length: MAX_FLOOR_PLAN_MARKERS - 1 }, (_, index) => marker(index));
  assert.ok(saveHouseProfilesStore({ profiles: [profile], activeId: profile.id }));
  const add = (index: number) => commitHouseProfilesStore((live) =>
    updateHouseProfile(live, profile.id, (current) => addFloorPlanMarker(current, marker(index))));
  const [first, second] = await Promise.all([add(29), add(30)]);
  for (const store of [first, second, loadHouseProfilesStore()]) {
    const markers = store!.profiles[0].floorPlan.markers;
    assert.equal(markers.length, 30);
    assert.equal(markers.at(-1)!.id, 'm29');
  }
});

test('cross-tab mode changes replace the pending AI request status in both actions', { timeout: 10_000 }, async (t) => {
  const renderer = hookRenderer(t, 'WebAiConfigForm.tsx');
  const storage = memoryStorage();
  const browser = Object.assign(new EventTarget(), { localStorage: storage, location: new URL('https://batch11.example/') });
  setGlobal(t, 'window', browser);
  setGlobal(t, 'localStorage', storage);
  assert.ok(writeWebAiConfig({ baseUrl: 'https://example.com/v1', apiKey: 'test', model: 'test' }));
  const changeMode = (mode: string) => {
    storage.setItem(WEB_AI_STORAGE_KEYS.mode, mode);
    const event = Object.assign(new Event('storage'), { key: WEB_AI_STORAGE_KEYS.mode });
    browser.dispatchEvent(event);
  };
  let started = Promise.withResolvers<AbortSignal>();
  let response = Promise.withResolvers<Response>();
  setGlobal(t, 'fetch', async (url: string, init: RequestInit) => {
    if (!String(url).endsWith('/models')) return Response.json({ builtinEnabled: true });
    started.resolve(init.signal!);
    return response.promise;
  });
  const { WebAiConfigForm } = await import('../../src/app/components/WebAiConfigForm');
  const view = () => renderer.render(() => WebAiConfigForm({}));
  const button = (label: string) => findProps(view(), (props) => typeof props.onClick === 'function'
    && Boolean(findProps(props.children, (child) => child.children === label)))!;
  const status = () => findProps(view(), (props) => props.role === 'status')?.children;
  for (const [label, pendingText] of [['获取模型', '获取中…'], ['测试连通', '检测中…']]) {
    const request = button(label).onClick() as Promise<void>;
    const signal = await started.promise;
    assert.equal(status(), pendingText);
    changeMode('builtin');
    view();
    assert.equal(signal.aborted, true);
    changeMode('custom');
    assert.match(status(), /其他标签页.*已取消/);
    assert.equal(button(label).disabled, false);
    response.resolve(Response.json({ data: [{ id: 'test' }] }));
    await request;
    assert.match(status(), /其他标签页.*已取消/);
    started = Promise.withResolvers<AbortSignal>();
    response = Promise.withResolvers<Response>();
  }
});

test('simulated and mixed yarrow casts replay all splits and retain their source in both prompt paths', async () => {
  for (const source of ['simulated', 'mixed'] as const) {
    const lines = Array.from({ length: 6 }, (_, index) =>
      computeDayangThreeChanges(source === 'mixed' && index === 0 ? 23 : undefined, () => 0.42));
    const { liuyao } = buildDivinationPayload({
      method: 'liuyao', liuyaoCastMode: 'yarrow', liuyaoYarrowLines: lines, question, liveNowDate: new Date(currentTime),
    } as DivinationFormStateSnapshot) as { liuyao: Props };
    assert.equal(liuyao.yarrowSplitSource, source);
    const splits = lines.flatMap(({ changes }) => changes.map(({ left }) => left));
    assert.equal(splits.length, 18);
    assert.deepEqual(liuyao.yarrowSplits, splits);
    const label = source === 'mixed' ? /手工与程序模拟混合/ : /程序随机模拟蓍草/;
    const input = { liuyao, question, currentTime };
    const result = await calculate('liuyao', input);
    assert.deepEqual(result.data.yaoArray, lines.map(({ value }) => value));
    assert.equal(result.data.generation.yarrow.splitSource, source);
    assert.deepEqual(result.data.generation.yarrow.lines.flatMap(({ changes }: Props) => changes.map(({ left }: Props) => left)), splits);
    for (const saved of [result, await calculate('liuyao', { ...input, range: {
      start: '2026-06-15T00:00:00Z', end: '2026-06-15T00:02:00Z',
    } })]) {
      const replay = await reprompt({ method: 'liuyao', result: saved, question, currentTime });
      for (const text of [saved.prompt.text, replay.prompt.text]) {
        assert.match(text, label);
        assert.doesNotMatch(text, /分堆方式：手工分堆/);
      }
    }
    const { yarrowSplitSource: _source, ...oldSettings } = liuyao;
    const legacy = await calculate('liuyao', { ...input, liuyao: oldSettings });
    assert.match((await reprompt({ method: 'liuyao', result: legacy, question, currentTime })).prompt.text, /分堆方式：手工分堆/);
  }
});

test('CLI checks every supplied language alias before collapsing the fields', () => {
  const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { encoding: 'utf8' });
  const input = (fields: object) => JSON.stringify({ question, currentTime, ...fields });
  for (const fields of [{ outputLanguage: 'en', lang: 'ja' }, { outputLanguage: 'en', lang: 'English', language: 'ja' }]) {
    const run = cli('calculate', 'tarot', '--lang', 'en', '--input', input(fields));
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /语言参数冲突/);
  }
  assert.throws(() => normalizeAgentToolInput('tarot', { lang: 'zh-CN', language: 'en' }), /语言参数冲突/);
  const equivalent = cli('calculate', 'tarot', '--lang', 'eng', '--input', input({
    outputLanguage: 'en', lang: 'English', language: 'eng',
  }));
  assert.equal(equivalent.status, 0, equivalent.stderr);
  assert.equal(JSON.parse(equivalent.stdout).outputLanguage, 'en');
  const conflict = cli('reprompt', 'tarot', '--lang', 'en', '--input',
    input({ result: JSON.parse(equivalent.stdout), outputLanguage: 'English', lang: 'ja' }));
  assert.equal(conflict.status, 1, conflict.stdout);
  assert.match(conflict.stderr, /语言参数冲突/);
});
