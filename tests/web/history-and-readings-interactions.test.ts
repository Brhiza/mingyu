import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';

import { readSavedFortuneReports } from '../../src/app/components/fortune/fortune-storage';
import { buildFortuneCacheKey, hashFortuneInput, loadFortuneDataOnly } from '../../src/app/hooks/fortune-cache';

import { zhouyiInput } from '../../src/schemas/reference';
import { loadDivinationRecordResult, loadDivinationRecords, saveDivinationRecord } from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { normalizeWebAiDraft, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function installStorage(t: TestContext) {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() { return values.size; },
    key: (i) => [...values.keys()][i] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
  };
  setGlobal(t, 'localStorage', storage);
  return storage;
}

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const name = `r4-ui:${t.name}`;
  setGlobal(t, name, modules);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1) ?? '';
      const replacement = modules[parent]?.[specifier];
      if (!replacement) return next(specifier, context);
      const source = Object.keys(replacement).map((key) =>
        `export const ${key} = globalThis[${JSON.stringify(name)}][${JSON.stringify(parent)}][${JSON.stringify(specifier)}].${key};`,
      ).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

function hookHarness(t: TestContext) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  let cursor = 0;
  const equal = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) =>
    previous && next && previous.length === next.length && next.every((item, index) => Object.is(item, previous[index]));
  const useMemo = <T>(factory: () => T, deps: readonly unknown[]) => {
    const slot = cursor++;
    const entry = slots[slot] as { value: T; deps: readonly unknown[] } | undefined;
    if (entry && equal(entry.deps, deps)) return entry.value;
    const value = factory();
    slots[slot] = { value, deps };
    return value;
  };
  const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor++;
    if (equal(slots[slot] as readonly unknown[] | undefined, deps)) return;
    slots[slot] = deps;
    effects.push(() => {
      cleanups.get(slot)?.();
      const cleanup = run();
      if (cleanup) cleanups.set(slot, cleanup);
      else cleanups.delete(slot);
    });
  };
  const dispose = () => {
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
    slots.length = 0;
  };
  t.after(dispose);
  return {
    hooks: {
      useMemo, useEffect, useLayoutEffect: useEffect,
      useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps),
      useRef: <T>(current: T) => useMemo(() => ({ current }), []),
      useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
      useId: () => 'test-model',
      useState<T>(initial: T | (() => T)) {
        const slot = cursor++;
        if (!Object.hasOwn(slots, slot)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
        return [slots[slot] as T, (value: T | ((previous: T) => T)) => {
          slots[slot] = typeof value === 'function' ? (value as (previous: T) => T)(slots[slot] as T) : value;
        }];
      },
    },
    render<T>(component: () => T) {
      cursor = 0;
      const tree = component();
      for (const run of effects.splice(0)) run();
      return tree;
    },
    dispose,
  };
}

type Props = Record<string, unknown>;
function findProps(tree: unknown, match: (props: Props, type?: unknown) => boolean): Props | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, match);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const { props, type } = tree as { props: Props; type: unknown };
    return match(props, type) ? props : findProps(props.children, match);
  }
}

function click(tree: unknown, label: string) {
  const button = findProps(tree, (props) =>
    typeof props.onClick === 'function' &&
    (props.children === label || Boolean(findProps(props.children, (child) => child.children === label))));
  assert.ok(button, `missing button ${label}`);
  (button.onClick as () => void)();
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

test('首页快起保留独立结果 ID，即使两次抽中的牌相同', async (t) => {
  installStorage(t);
  setGlobal(t, 'indexedDB', undefined);
  const cards = ['愚者', '世界', '世界'];
  mockImports(t, {
    'workspace-home-actions.ts': {
      '../workers/calc-runner': {
        runCalculateInBackground: async () => ({ data: { cards: [cards.shift()] } }),
      },
    },
  });
  const { quickExecuteHomeTileAction } = await import('../../src/app/workspace-home-actions');
  const opened: string[] = [];
  const deps: Parameters<typeof quickExecuteHomeTileAction>[0] = {
    isCurrent: () => true, personalCases: [],
    homeInstantTimeStandard: 'beijing', homeInstantPlace: { displayName: '', longitude: 0, latitude: 0 },
    openHomeTileWorkbench: () => assert.fail('应直接抽牌'),
    setPreferredPersonalChartTab() {}, setCurrentDivinationMethod() {},
    navigateToRoute(route, options) {
      assert.equal(route, 'result');
      assert.ok(options?.resultRef?.recordId);
      opened.push(options.resultRef.recordId);
    },
    async openResult() {},
  };
  for (let i = 0; i < 3; i++) await quickExecuteHomeTileAction(deps, 'tarot', '工作如何');
  assert.equal(new Set(opened).size, 3);
  assert.equal(loadDivinationRecords().length, 3);
  assert.deepEqual(await Promise.all(opened.map(loadDivinationRecordResult)), [
    { data: { cards: ['愚者'] } }, { data: { cards: ['世界'] } }, { data: { cards: ['世界'] } },
  ]);
});

test('历史同输入只合并相同盘面，指定已有 ID 时只更新该条记录', async (t) => {
  installStorage(t);
  setGlobal(t, 'indexedDB', undefined);
  const save = (id: string, card: string) => saveDivinationRecord({
    id, method: 'tarot', question: '工作如何', inputJson: '{}', result: { data: { cards: [card] } },
  });
  assert.equal((await save('a', '愚者'))?.id, 'a');
  assert.equal((await save('b', '世界'))?.id, 'b');
  assert.equal((await save('c', '世界'))?.id, 'c');
  assert.deepEqual(loadDivinationRecords().map(({ id }) => id).sort(), ['a', 'c']);
  const old = loadDivinationRecords().find(({ id }) => id === 'a');
  assert.equal((await save('a', '世界'))?.createdAt, old?.createdAt);
  assert.deepEqual(loadDivinationRecords().map(({ id }) => id).sort(), ['a', 'c']);
  assert.deepEqual(await loadDivinationRecordResult('a'), { data: { cards: ['世界'] } });
});

test('IndexedDB 事务与降级保存读取原盘后只替换真正重复的历史行', async (t) => {
  const storage = installStorage(t);
  type Row = { id: string; result?: unknown };
  const metadata = new Map<string, Row>();
  const originals = new Map<string, Row>();
  const request = <T>(result: T) => {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  };
  const db = {
    failWrites: false,
    transaction(_stores: string | string[], mode: string) {
      const stagedMeta = new Map(metadata);
      const stagedOriginals = new Map(originals);
      let aborted = false;
      const tx = {
        oncomplete() {},
        onabort() {},
        abort() { aborted = true; tx.onabort(); },
        objectStore(name: string) {
          assert.ok(name === HISTORY_META_STORE || name === HISTORY_RESULT_STORE);
          const rows = name === HISTORY_META_STORE ? stagedMeta : stagedOriginals;
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => rows.set(row.id, row),
            delete: (id: string) => rows.delete(id),
          };
        },
      };
      setImmediate(() => {
        if (aborted) return;
        if (mode === 'readwrite') {
          if (db.failWrites) {
            tx.abort();
            return;
          }
          for (const [target, staged] of [[metadata, stagedMeta], [originals, stagedOriginals]] as const) {
            target.clear();
            for (const [id, row] of staged) target.set(id, row);
          }
        }
        tx.oncomplete();
      });
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  const save = (id: string, data: object) => saveDivinationRecord({
    id, method: 'tarot', question: '工作如何', inputJson: '{}', result: { data },
  });
  assert.equal((await save('first', { cards: ['愚者'], spread: 'single' }))?.id, 'first');
  assert.equal((await save('second', { cards: ['世界'], spread: 'single' }))?.id, 'second');
  assert.equal((await save('duplicate', { spread: 'single', cards: ['世界'] }))?.id, 'duplicate');
  assert.deepEqual([...metadata.keys()].sort(), ['duplicate', 'first']);
  assert.deepEqual([...originals.keys()].sort(), ['duplicate', 'first']);
  assert.deepEqual(originals.get('first')?.result, { data: { cards: ['愚者'], spread: 'single' } });

  db.failWrites = true;
  assert.equal((await save('fallback-different', { cards: ['月亮'] }))?.id, 'fallback-different');
  assert.equal((await save('fallback-duplicate', { cards: ['世界'], spread: 'single' }))?.id, 'fallback-duplicate');
  const mirror = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as Array<{ id: string; replaces?: string[] }>;
  assert.equal(mirror.find(({ id }) => id === 'fallback-different')?.replaces, undefined);
  assert.deepEqual(mirror.find(({ id }) => id === 'fallback-duplicate')?.replaces, ['duplicate']);
  assert.deepEqual(await loadDivinationRecordResult('first'), { data: { cards: ['愚者'], spread: 'single' } });
  assert.equal(await loadDivinationRecordResult('duplicate'), undefined);
});

test('切换录爻或卸载时清除蓍草动画，迟到回调无法写入爻位', async (t) => {
  const harness = hookHarness(t);
  const timers = new Map<number, { delay: number; run: () => void }>();
  let sequence = 0;
  setGlobal(t, 'window', {
    setTimeout(run: () => void, delay: number) { timers.set(++sequence, { delay, run }); return sequence; },
    clearTimeout(id: number) { timers.delete(id); },
  });
  mockImports(t, { 'ManualCastStudio.tsx': { react: harness.hooks } });
  const { useInteractiveLiuyaoParts } = await import('../../src/app/components/divination/ManualCastStudio');
  const writes: unknown[] = [];
  const render = (mode: 'yarrow' | 'manual' | 'coins') => harness.render(() => useInteractiveLiuyaoParts({
    mode, coinThrows: [], manualYaos: [], yarrowLines: [], isShaking: false,
    onRequestShakeCoin() {}, onUpdateCoins() {}, onUpdateManual() {},
    onUpdateYarrow(next) { writes.push(next); },
  }));
  const begin = () => {
    const props = findProps(render('yarrow').leftExtra, (props) => typeof props.onSplitCast === 'function');
    assert.ok(props);
    (props.onSplitCast as (split: number) => void)(24);
    assert.deepEqual([...timers.values()].map(({ delay }) => delay), [210, 420, 640]);
    return [...timers.values()].at(-1)!.run;
  };

  const lateManual = begin();
  render('manual');
  assert.equal(timers.size, 0);
  const lateCoins = begin();
  render('coins');
  assert.equal(timers.size, 0);
  const lateUnmounted = begin();
  harness.dispose();
  assert.equal(timers.size, 0);
  lateManual();
  lateCoins();
  lateUnmounted();
  assert.deepEqual(writes, []);

  const active = begin();
  active();
  assert.equal(writes.length, 1);
  assert.equal(writes[0]?.length, 1);
});

test('周易深度解读使用已完成查询对应的输入和结果，忽略表单未提交的改动', async (t) => {
  const lookup = hookHarness(t);
  const execution = hookHarness(t);
  const response = { prompt: { text: '乾卦解读' }, data: { result: { kind: 'hexagram', hexagram: { id: 1 } } } };
  let submitted: unknown;
  const pending = Promise.withResolvers<typeof response>();
  mockImports(t, {
    'ZhouyiLookupPanel.tsx': {
      react: lookup.hooks,
      '../../workers/calc-runner': {
        runCalculateInBackground(method: string, payload: unknown) {
          assert.equal(method, 'zhouyi');
          submitted = payload;
          return pending.promise;
        },
      },
    },
    'useWorkspaceExecution.ts': { react: execution.hooks },
  });
  const { ZhouyiLookupPanel } = await import('../../src/app/components/ZhouyiLookupPanel');
  const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
  let opened: Props | undefined;
  const routes: string[] = [];
  const handler = execution.render(() => useWorkspaceExecution(
    {} as never, {} as never, { navigateToRoute: (route: string) => routes.push(route), routeStateRef: { current: {} } } as never,
    {} as never, { openResult: (result: Props) => { opened = result; } } as never, {} as never, {} as never,
  )).handleOpenZhouyiResult;
  const view = () => lookup.render(() => ZhouyiLookupPanel({
    onOpenInResult: (payload, result) => handler(payload, result as typeof response),
  }));
  const changeDraft = (value: string) => {
    const input = findProps(view(), (props) => String(props.placeholder).includes('当下做决定'));
    assert.ok(input);
    (input.onChange as (event: unknown) => void)({ target: { value } });
  };
  changeDraft('未提交的新问题');
  pending.resolve(response);
  await nextTurn();
  click(view(), '深度解读');

  assert.deepEqual(routes, ['result']);
  assert.deepEqual(opened?.initialPayload, submitted);
  assert.equal(opened?.initialResult, response);
  assert.equal(zhouyiInput.safeParse(opened?.initialPayload).success, true);
  assert.notEqual(opened?.question, '未提交的新问题');
});

test('停止运势 AI 流时同步缓存已收到的内容，流抛出 AbortError 后可重新打开', async (t) => {
  const harness = hookHarness(t);
  const localStorage = installStorage(t);
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage }));
  const frames = new Map<number, FrameRequestCallback>();
  setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(1, callback); return 1; });
  setGlobal(t, 'cancelAnimationFrame', (id: number) => frames.delete(id));
  const fixture = await loadFortuneDataOnly({ scope: 'daily', year: 2030, month: 1, day: 1, selectedCase: null });
  let rejected = false;
  mockImports(t, {
    'FortunePage.tsx': { react: harness.hooks },
    'useFortuneAiReport.ts': {
      react: harness.hooks,
      '../../ai': {
        streamChat(_config: unknown, _messages: unknown, onChunk: (text: string) => void, signal: AbortSignal) {
          onChunk('已经收到的');
          onChunk('报告内容');
          return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              rejected = true;
              reject(new DOMException('stopped', 'AbortError'));
              onChunk('取消后的内容');
            }, { once: true });
          });
        },
      },
      '../../web/web-ai': { isWebAiConfigured: () => true, isWebAiEnabled: () => true, readWebAiConfig: () => ({}) },
      '../hooks/fortune-cache': {
        getLegacyFortuneCacheKeys: () => [],
        buildFortuneCacheKey, hashFortuneInput,
        getCachedFortuneResult: () => ({ ...fixture, promptText: '【问题】\n今日如何？' }),
        ensureFortunePrompt: () => Promise.resolve(fixture),
        resolveLuckySwatchHex: () => '#ffffff',
      },
    },
    'useFortuneCalculation.ts': { react: harness.hooks,
      '../hooks/fortune-cache': {
        getLegacyFortuneCacheKeys: () => [],
        buildFortuneCacheKey, hashFortuneInput,
        getCachedFortuneResult: () => ({ ...fixture, promptText: '【问题】\n今日如何？' }),
        ensureFortunePrompt: () => Promise.resolve(fixture),
        resolveLuckySwatchHex: () => '#ffffff',
      },
    },
  });
  const { FortunePage } = await import('../../src/app/components/FortunePage');
  const render = () => {
    const view = harness.render(() => FortunePage({ cases: [] }));
    const section = findProps(view, (props) => typeof props.onGenerateReport === 'function');
    assert.ok(section);
    return section;
  };
  const report = render();
  (report.onGenerateReport as () => void)();
  assert.equal(frames.size, 1);
  (report.onStopStreaming as () => void)();
  assert.equal(frames.size, 0);
  assert.equal(rejected, true);
  const saved = Object.values(readSavedFortuneReports());
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0]?.messages, [
    { role: 'user', content: '请结合当前运势盘面做一次整体解读' },
    { role: 'assistant', content: '已经收到的报告内容' },
  ]);
  await nextTurn();
  harness.dispose();
  render();
  const reopened = render();
  assert.deepEqual(reopened.aiMessages, saved[0]?.messages);
  assert.match(String(reopened.aiStatus), /已恢复上次部分报告/);
});

test('户型导出在懒加载前克隆罗盘，导出器在图纸解码前也捕获 SVG', async (t) => {
  const harness = hookHarness(t);
  const { computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
  const { createDefaultHouseProfile } = await import('../../src/app/components/fengshui/fengshui-store');
  const { exportFloorPlanCanvas } = await import('../../src/app/components/fengshui/exportFloorPlanCanvas');
  type ExportOptions = Parameters<typeof exportFloorPlanCanvas>[0];
  const exported = Promise.withResolvers<ExportOptions>();
  let liveShape = '点击时的罗盘';
  let clones = 0;
  const svg = {
    cloneNode(deep: boolean) {
      assert.equal(deep, true);
      clones++;
      return { shape: liveShape, removeAttribute() {}, setAttribute() {} };
    },
  };
  class ImageStub {
    naturalWidth = 640;
    naturalHeight = 480;
    onload?: () => void;
    set src(_value: string) { this.onload?.(); }
  }
  setGlobal(t, 'Image', ImageStub);
  mockImports(t, {
    'FloorPlanOverlayTab.tsx': {
      react: harness.hooks,
      './fengshui-store': {
        ...await import('../../src/app/components/fengshui/fengshui-store'),
        loadFloorPlanImageBlob: async () => new Blob(['image']),
      },
      './exportFloorPlanCanvas': {
        exportFloorPlanCanvas: async (options: ExportOptions) => exported.resolve(options),
      },
    },
  });
  const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab');
  const profile = createDefaultHouseProfile();
  Object.assign(profile.floorPlan, { imageWidth: 640, imageHeight: 480, topDirection: 'north' });
  const snapshot = computeWorkbenchSnapshot(profile);
  const render = () => harness.render(() => FloorPlanOverlayTab({
    profile, snapshot, isDefaultProfile: false, onUpdateProfile() {},
  }));
  render();
  await nextTurn();
  const view = render();
  const overlay = findProps(view, (props) => props.layers === profile.floorPlan);
  assert.ok(overlay);
  (overlay.ref as { current: unknown }).current = svg;
  click(view, '导出标注图');
  assert.equal(clones, 1);
  liveShape = '点击后编辑的罗盘';
  const options = await exported.promise;
  assert.equal((options.compassSvg as unknown as { shape: string }).shape, '点击时的罗盘');

  const decoded = Promise.withResolvers<HTMLImageElement>();
  let serialized: string | undefined;
  class Serializer {
    serializeToString(node: { shape: string }) { serialized = node.shape; return '<svg/>'; }
  }
  setGlobal(t, 'XMLSerializer', Serializer);
  setGlobal(t, 'window', { setTimeout() {} });
  setGlobal(t, 'document', {
    body: { appendChild() {} },
    createElement(tag: string) {
      if (tag === 'a') return { click() {}, remove() {} };
      assert.equal(tag, 'canvas');
      return {
        getContext: () => ({ drawImage() {}, save() {}, translate() {}, rotate() {}, restore() {} }),
        toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])),
      };
    },
  });
  const image = new ImageStub() as unknown as HTMLImageElement;
  const task = exportFloorPlanCanvas({
    ...options, compassSvg: svg as unknown as SVGSVGElement,
    loadImage: async (url) => url === options.imageUrl ? decoded.promise : image,
  });
  liveShape = '解码期间编辑的罗盘';
  decoded.resolve(image);
  await task;
  assert.equal(serialized, '点击后编辑的罗盘');
});

test('AI 表单限制接口地址并在切换配置和卸载时取消模型发现', async (t) => {
  const harness = hookHarness(t);
  const model = 'model';
  for (const baseUrl of ['https://remote.example/v1', 'http://localhost:11434/v1', 'http://127.0.0.1:11434/v1']) {
    assert.equal(normalizeWebAiDraft({ baseUrl, model }).baseUrl, baseUrl);
  }
  const blocked = /HTTPS.*localhost.*127\.0\.0\.1/;
  for (const baseUrl of ['http://remote.example/v1', 'http://192.168.1.5/v1', 'http://localhost.example/v1']) {
    assert.throws(() => normalizeWebAiDraft({ baseUrl, model }), blocked);
  }
  const localStorage = installStorage(t);
  const host = Object.assign(new EventTarget(), { localStorage });
  setGlobal(t, 'window', host);
  mockImports(t, { 'WebAiConfigForm.tsx': { react: harness.hooks } });
  const { WebAiConfigForm } = await import('../../src/app/components/WebAiConfigForm');
  const render = () => harness.render(() => WebAiConfigForm({}));
  const address = findProps(render(), (props) => props.type === 'url');
  assert.ok(address);
  (address.onChange as (event: unknown) => void)({ target: { value: 'http://remote.example/v1' } });
  click(render(), '保存模型');
  const message = findProps(render(), (props) => props.role === 'status');
  assert.match(String(message?.children), blocked);
  assert.equal(localStorage.getItem(WEB_AI_STORAGE_KEYS.baseUrl), null);

  const requests: AbortSignal[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/ai/status') return Response.json({ available: false });
    assert.ok(init.signal);
    requests.push(init.signal);
    return new Promise<Response>(() => {});
  });
  const changeAddress = (value: string) => {
    const field = findProps(render(), (props) => props.type === 'url');
    (field?.onChange as (event: unknown) => void)({ target: { value } });
  };
  changeAddress('https://first.example/v1');
  click(render(), '获取模型');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].aborted, false);

  changeAddress('https://second.example/v1');
  assert.equal(requests[0].aborted, true);
  click(render(), '获取模型');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].aborted, false);

  localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'builtin');
  click(render(), '获取模型');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].aborted, true);
  const emitModeChange = () => host.dispatchEvent(Object.assign(new Event('storage'), { key: WEB_AI_STORAGE_KEYS.mode }));
  emitModeChange();
  assert.equal(findProps(render(), (props) => props.type === 'url'), undefined);

  localStorage.setItem(WEB_AI_STORAGE_KEYS.mode, 'custom');
  localStorage.setItem(WEB_AI_STORAGE_KEYS.baseUrl, 'https://other-tab.example/v1');
  emitModeChange();
  assert.equal(findProps(render(), (props) => props.type === 'url')?.value, 'https://other-tab.example/v1');
  click(render(), '获取模型');
  assert.equal(requests.length, 3);
  harness.dispose();
  assert.equal(requests[2].aborted, true);
  await nextTurn();
});

test('文档的复制按钮快速连点只保留单个计时器，失败和迟到结果不会卡住按钮文案', async () => {
  class Element {
    dataset = {};
    textContent: string;
    classes = new Set<string>();
    classList = {
      toggle: (name: string, enabled: boolean) => enabled ? this.classes.add(name) : this.classes.delete(name),
      remove: (name: string) => this.classes.delete(name),
    };
    listeners = new Map<string, () => void>();
    constructor(label = '') { this.textContent = label; }
    addEventListener(event: string, fn: () => void) { this.listeners.set(event, fn); }
    click() { this.listeners.get('click')!.call(this); }
  }
  const first = new Element('复制 Markdown 链接');
  const second = new Element('复制 AI 提示词');
  const elements = new Map([
    ['live-origin-label', new Element()], ['ai-prompt-text', new Element()],
    ['copy-md-url-btn', first], ['copy-ai-prompt-btn', second],
    ['copy-full-md-btn', new Element()], ['doc-search', new Element()],
  ]);
  const requests: Array<ReturnType<typeof Promise.withResolvers<void>>> = [];
  const timers = new Map<number, () => void>();
  let sequence = 0;
  runInNewContext(readFileSync(new URL('../../public/api-docs/app.js', import.meta.url), 'utf8'), {
    window: { location: { origin: 'https://example.test' } },
    document: { getElementById: (id: string) => elements.get(id), querySelectorAll: () => [] },
    navigator: { clipboard: { writeText() {
      const request = Promise.withResolvers<void>();
      requests.push(request);
      return request.promise;
    } } },
    setTimeout(callback: () => void, delay: number) {
      assert.equal(delay, 1600);
      timers.set(++sequence, callback);
      return sequence;
    },
    clearTimeout(id: number) { timers.delete(id); },
  });
  first.click();
  requests[0]!.resolve();
  await nextTurn();
  assert.equal(first.textContent, '✓ 已复制');
  assert.equal(timers.size, 1);

  first.click();
  first.click();
  second.click();
  requests[2]!.resolve();
  requests[1]!.reject(new Error('stale clipboard request'));
  requests[3]!.reject(new Error('clipboard permission denied'));
  await nextTurn();
  assert.equal(first.textContent, '✓ 已复制');
  assert.equal(second.textContent, '复制失败');
  assert.deepEqual([...timers.keys()], [2, 3]);

  for (const reset of timers.values()) reset();
  assert.equal(first.textContent, '复制 Markdown 链接');
  assert.equal(second.textContent, '复制 AI 提示词');
  assert.equal(first.classes.has('is-copied'), false);
});
