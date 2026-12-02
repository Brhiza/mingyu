import assert from 'node:assert/strict';
import { resolveObjectURL } from 'node:buffer';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { zhouyiInput } from '../src/schemas/reference';
import { OFFLINE_CARD_BACKS } from '../src/shared/offline-manifest-rules';
import { exportAllDivinationRecordsForBackup, loadDivinationRecordResult, saveDivinationRecord } from '../src/v2-ui/cases-store';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';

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

function installHistoryDb(t: TestContext) {
  type Row = { id: string };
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
      const staged = new Map([
        [HISTORY_META_STORE, new Map(metadata)], [HISTORY_RESULT_STORE, new Map(originals)],
      ]);
      let aborted = false;
      const transaction = {
        oncomplete() {},
        onabort() {},
        abort() { aborted = true; transaction.onabort(); },
        objectStore(name: string) {
          const rows = staged.get(name);
          assert.ok(rows);
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => rows.set(row.id, structuredClone(row)),
            delete: (id: string) => rows.delete(id),
          };
        },
      };
      setImmediate(() => {
        if (aborted) return;
        if (mode === 'readwrite') {
          if (db.failWrites) {
            transaction.abort();
            return;
          }
          for (const [target, name] of [[metadata, HISTORY_META_STORE], [originals, HISTORY_RESULT_STORE]] as const) {
            target.clear();
            for (const [id, row] of staged.get(name)!) target.set(id, row);
          }
        }
        transaction.oncomplete();
      });
      return transaction;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  return db;
}

test('later workspace saves deduplicate ordinary records and preserve Home draws in all storage paths', async (t) => {
  installStorage(t);
  const result = { data: { cards: ['世界'] } };
  mockImports(t, {
    'workspace-home-actions.ts': { '../workers/calc-runner': { runCalculateInBackground: async () => result } },
  });
  const { quickExecuteHomeTileAction } = await import('../src/app/workspace-home-actions');

  for (const path of ['localStorage', 'IndexedDB', 'IndexedDB write fallback']) {
    await t.test(path, async (storageTest) => {
      const storage = installStorage(storageTest);
      const db = path === 'localStorage' ? undefined : installHistoryDb(storageTest);
      if (!db) setGlobal(storageTest, 'indexedDB', undefined);
      const draws: string[] = [];
      const deps: Parameters<typeof quickExecuteHomeTileAction>[0] = {
        isCurrent: () => true, personalCases: [],
        homeInstantTimeStandard: 'beijing', homeInstantPlace: { displayName: '', longitude: 0, latitude: 0 },
        openHomeTileWorkbench: () => assert.fail('expected a quick draw'),
        setPreferredPersonalChartTab() {}, setCurrentDivinationMethod() {},
        navigateToRoute(_route, options) {
          const id = options?.resultRef?.recordId;
          assert.ok(id);
          draws.push(id);
        },
        async openResult() {},
      };
      await quickExecuteHomeTileAction(deps, 'tarot', '工作如何');
      await quickExecuteHomeTileAction(deps, 'tarot', '工作如何');
      const backup = await exportAllDivinationRecordsForBackup(storage);
      const cast = backup.find(({ id }) => id === draws[0]);
      assert.ok(cast);
      assert.equal(backup.length, 2);
      assert.ok(backup.every((row) => Reflect.get(row, 'independentDraw') === true));

      const entry = { method: cast.method, question: cast.question, inputJson: cast.inputJson, result };
      if (db && path === 'IndexedDB write fallback') db.failWrites = true;
      assert.ok(await saveDivinationRecord({ ...entry, id: draws[0] }));
      assert.ok(await saveDivinationRecord({ ...entry, id: 'ordinary-first' }));
      assert.ok(await saveDivinationRecord({ ...entry, id: 'ordinary-second' }));
      assert.equal(await loadDivinationRecordResult('ordinary-first'), undefined);
      for (const id of [...draws, 'ordinary-second']) {
        assert.deepEqual(await loadDivinationRecordResult(id), result);
      }
      const saved = await exportAllDivinationRecordsForBackup(storage);
      assert.deepEqual(saved.map(({ id }) => id).sort(), [...draws, 'ordinary-second'].sort());
      assert.deepEqual(saved.filter((row) => Reflect.get(row, 'independentDraw') === true).map(({ id }) => id).sort(), draws.sort());
    });
  }
});

test('Zhouyi result opening matches schema validation and keeps accepted alias spelling', async (t) => {
  const execution = hookHarness(t);
  mockImports(t, { 'useWorkspaceExecution.ts': { react: execution.hooks } });
  const { useWorkspaceExecution } = await import('../src/app/hooks/useWorkspaceExecution');
  let opened: unknown;
  const handler = execution.render(() => useWorkspaceExecution(
    {} as never, {} as never, { navigateToRoute() {} } as never,
    {} as never, { openResult: (options: { initialPayload: unknown }) => { opened = options.initialPayload; } } as never,
    {} as never, {} as never,
  )).handleOpenZhouyiResult;

  const aliases = [
    ...'乾☰天兑☱泽离☲火震☳雷巽☴风坎☵水艮☶山坤☷地離兌風澤',
  ];
  const inputs = [
    ...aliases.flatMap((alias) => [alias, `　${alias}卦 `]),
    '乾 卦', '乾卦卦', '乾坤', '☷☰', 'constructor', '艮　卦', '卦', '', '离离离离离离离离离', null, 1, undefined,
  ].map((trigram) => ({ query: { kind: 'wings', trigram, wing: ' 说卦 ' }, outputLanguage: ' zh-TW ' }));
  const payloads = [
    ...inputs,
    { query: { kind: 'hexagram', name: ' 乾 ', line: 6 }, currentTime: '2024-02-29T12:34+08:00' },
    { query: { kind: 'hexagram', name: '乾', id: 1 } },
    { query: { kind: 'hexagram', id: 65 } },
    { query: { kind: 'search', text: '　元亨　', offset: 64, limit: 20 } },
    { query: { kind: 'search', text: '元亨', offset: 65 } },
    { query: { kind: 'search', text: '元亨' }, currentTime: '2023-02-29T00:00Z' },
    { query: { kind: 'search', text: '元亨', extra: true } },
  ];
  for (const input of payloads) {
    opened = undefined;
    handler(input, { data: {} });
    const expected = zhouyiInput.safeParse(input);
    assert.deepEqual(opened, expected.success ? expected.data : undefined, JSON.stringify(input));
  }
});

test('unmount abort persists buffered Fortune text before the first render frame', async (t) => {
  const harness = hookHarness(t);
  const storage = installStorage(t);
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage }));
  const cancelledFrames: number[] = [];
  setGlobal(t, 'requestAnimationFrame', () => 1);
  setGlobal(t, 'cancelAnimationFrame', (id: number) => cancelledFrames.push(id));
  const { buildFortuneCacheKey, hashFortuneInput, loadFortuneDataOnly } = await import('../src/app/hooks/fortune-cache');
  const { readSavedFortuneReports } = await import('../src/app/components/fortune/fortune-storage');
  const fixture = {
    ...await loadFortuneDataOnly({ scope: 'daily', year: 2030, month: 1, day: 1, selectedCase: null }),
    promptText: '【问题】\n今日如何？',
  };
  let streamSignal: AbortSignal | undefined;
  mockImports(t, {
    'FortunePage.tsx': {
      react: harness.hooks,
      '../../ai': {
        streamChat(_config: unknown, _messages: unknown, onChunk: (text: string) => void, signal: AbortSignal) {
          streamSignal = signal;
          onChunk('第一段');
          onChunk('和第二段');
          return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
            onChunk('迟到文本');
            reject(signal.reason);
          }, { once: true }));
        },
      },
      '../../web-ai': { isWebAiConfigured: () => true, isWebAiEnabled: () => true, readWebAiConfig: () => ({}) },
      '../hooks/fortune-cache': {
        buildFortuneCacheKey, hashFortuneInput, getCachedFortuneResult: () => fixture,
        ensureFortunePrompt: async () => fixture, resolveLuckySwatchHex: () => '#ffffff',
      },
    },
  });
  const { FortunePage } = await import('../src/app/components/FortunePage');
  const render = () => {
    const section = findProps(harness.render(() => FortunePage({ cases: [], onBackHome() {} })),
      (props) => typeof props.onGenerateReport === 'function');
    assert.ok(section);
    return section;
  };

  (render().onGenerateReport as () => void)();
  assert.equal(streamSignal?.aborted, false);
  harness.dispose();
  assert.equal(streamSignal?.aborted, true);
  assert.deepEqual(cancelledFrames, [1]);
  const reports = Object.values(readSavedFortuneReports());
  assert.equal(reports.length, 1);
  assert.equal(reports[0]?.messages.at(-1)?.content, '第一段和第二段');
  await nextTurn();
  render();
  const restored = render();
  assert.deepEqual(restored.aiMessages, reports[0]?.messages);
  assert.match(String(restored.aiStatus), /已恢复上次部分报告/);
});

test('offline startup restores readiness from the prepared cache and detects eviction', async (t) => {
  const version = '1234abcd';
  const shellAssets = ['/assets/index-test.js', '/assets/index-test.css'];
  const coreData = `/static-data/${'a'.repeat(64)}/tables.json`;
  const charData = `/character-data/${'b'.repeat(64)}/index.json`;
  const manifestUrl = '/pwa-offline-manifest.json';
  const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS, coreData].map((url) => ({ url, bytes: 4 }));
  const storage = installStorage(t);
  const buckets = new Map<string, Map<string, Response>>();
  const cacheStorage = {
    async keys() { return [...buckets.keys()]; },
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        async match(url: string) { return bucket.get(url)?.clone(); },
        async put(url: string, response: Response) { bucket.set(url, response.clone()); },
        async delete(url: string) { return bucket.delete(url); },
      };
    },
  };
  const shellChecks: Array<{ type: string; repair?: boolean }> = [];
  const workers = Object.assign(new EventTarget(), {
    controller: {
      postMessage(message: { type: string; repair?: boolean }, [port]: MessagePort[]) {
        shellChecks.push(message);
        port!.postMessage({ version, shell: true });
      },
    },
    async register() { throw new Error('network unavailable on restart'); },
  });
  const navigator = { onLine: true, serviceWorker: workers };
  setGlobal(t, 'window', Object.assign(new EventTarget(), { caches: cacheStorage }));
  setGlobal(t, 'document', Object.assign(new EventTarget(), { readyState: 'complete' }));
  setGlobal(t, 'caches', cacheStorage);
  setGlobal(t, 'navigator', navigator);
  let networkCalls = 0;
  setGlobal(t, 'fetch', async (url: string) => {
    networkCalls++;
    assert.ok(navigator.onLine, 'offline restoration must not fetch the manifest or assets');
    if (url === manifestUrl) {
      return Response.json({ version, shellAssets, coreAssets, characterAssets: [{ url: charData, bytes: 4 }] });
    }
    const type = url.endsWith('.webp') ? 'image/webp' : url.endsWith('.js') ? 'text/javascript' : 'text/css';
    return url === coreData ? Response.json({}) : new Response('asset', { headers: { 'content-type': type } });
  });

  const online = await import('../src/lib/pwa');
  await online.prepareOfflinePack();
  assert.equal(online.getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(storage.getItem('mingyu.pwa.offlineReadyVersion'), version);
  const callsBeforeRestart = networkCalls;
  navigator.onLine = false;

  const restart = async (id: string): Promise<typeof online> => {
    const path = `../src/lib/pwa.ts?${id}`;
    const module: typeof online = await import(path);
    const ready = Promise.withResolvers<void>();
    const unsubscribe = module.subscribePwaStatus(() => {
      if (module.getPwaSnapshot().offlinePhase !== 'idle') ready.resolve();
    });
    module.initPwaLifecycle({ isProd: true });
    await ready.promise;
    unsubscribe();
    return module;
  };
  const offline = await restart('cached-core');
  assert.deepEqual([
    offline.getPwaSnapshot().isOnline,
    offline.getPwaSnapshot().offlinePhase,
    offline.getPwaSnapshot().offlinePercent,
  ], [false, 'ready', 100]);
  assert.deepEqual(shellChecks, [{ type: 'CHECK_OFFLINE_SHELL', repair: true }, { type: 'CHECK_OFFLINE_SHELL' }]);
  assert.ok(buckets.get('mingyu-v2-data-v1')?.delete(coreData));
  const afterEviction = await restart('evicted-core');
  assert.equal(afterEviction.getPwaSnapshot().offlinePhase, 'paused');
  assert.equal(afterEviction.getPwaSnapshot().offlinePercent, 0);
  assert.equal(networkCalls, callsBeforeRestart);
});

test('the first floor-plan export retains its image through unmount and releases it after download', async (t) => {
  const harness = hookHarness(t);
  const store = await import('../src/app/components/fengshui/fengshui-store');
  const { computeWorkbenchSnapshot } = await import('../src/app/components/fengshui/fengshui-engine');
  const file = new Blob(['floor plan'], { type: 'image/png' });
  const exported = Promise.withResolvers<void>();
  let sourceUrl = '';
  let sourceDraws = 0;
  class ImageStub {
    naturalWidth = 640;
    naturalHeight = 480;
    onload?: () => void;
    onerror?: () => void;
    source?: string;

    set src(url: string) {
      const blob = resolveObjectURL(url);
      if (!blob) {
        this.onerror?.();
        return;
      }
      if (blob.type === 'image/png') sourceUrl = url;
      this.source = url;
      this.onload?.();
    }
  }
  setGlobal(t, 'Image', ImageStub);
  setGlobal(t, 'XMLSerializer', class { serializeToString() { return '<svg/>'; } });
  setGlobal(t, 'window', { setTimeout: (fn: () => void) => fn() });
  setGlobal(t, 'document', {
    body: { appendChild() {} },
    createElement(tag: string) {
      if (tag === 'a') return { click: () => exported.resolve(), remove() {} };
      assert.equal(tag, 'canvas');
      return {
        getContext: () => ({
          drawImage(image: ImageStub) { if (image.source === sourceUrl) sourceDraws++; },
          save() {}, translate() {}, rotate() {}, restore() {},
        }),
        toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])),
      };
    },
  });
  mockImports(t, {
    'FloorPlanOverlayTab.tsx': {
      react: harness.hooks,
      './fengshui-store': { ...store, loadFloorPlanImageBlob: async () => file },
    },
  });
  const { FloorPlanOverlayTab } = await import('../src/app/components/fengshui/FloorPlanOverlayTab');
  const profile = store.createDefaultHouseProfile();
  Object.assign(profile.floorPlan, {
    imageWidth: 640, imageHeight: 480, topDirection: 'north',
    showCompass: true, showNineGrid: false, showMarkers: false,
    showBazhaiLayer: false, showXuankongLayer: false,
  });
  const snapshot = computeWorkbenchSnapshot(profile);
  const render = () => harness.render(() => FloorPlanOverlayTab({
    profile, snapshot, isDefaultProfile: false, onUpdateProfile() {},
  }));
  render();
  await nextTurn();
  const view = render();
  const overlay = findProps(view, (props) => props.layers === profile.floorPlan);
  assert.ok(overlay);
  const svg = { cloneNode: () => svg, removeAttribute() {}, setAttribute() {} };
  (overlay.ref as { current: unknown }).current = svg;

  assert.ok(resolveObjectURL(sourceUrl));
  click(view, '导出标注图');
  harness.dispose();
  assert.ok(resolveObjectURL(sourceUrl), 'closing during import must keep the source URL alive');
  await exported.promise;
  await nextTurn();
  assert.equal(sourceDraws, 1);
  assert.equal(resolveObjectURL(sourceUrl), undefined);
});

class PromptElement extends EventTarget {
  children: PromptElement[] = [];
  classList = { toggle() {}, remove() {} };
  textContent = '';
  value = '';

  constructor(readonly tag: string) { super(); }
  setAttribute() {}
  append(...children: PromptElement[]) { this.children.push(...children); }
  appendChild(child: PromptElement) { this.append(child); }
  replaceChildren(...children: PromptElement[]) { this.children = children; }
  querySelectorAll(selector: string): PromptElement[] {
    return this.children.flatMap((child) => [
      ...(child.tag === selector ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

test('a rejected question clear leaves the committed prompt and payload intact and can be retried', async (t) => {
  const requests: Array<{ question: unknown }> = [];
  const pending = Promise.withResolvers<never>();
  mockImports(t, {
    'prompt.ts': {
      '../../workers/calc-runner': {
        async runRepromptInBackground(request: { question: unknown }) {
          requests.push(request);
          return requests.length === 1 ? pending.promise : { prompt: { text: '重试后的盘面' } };
        },
      },
    },
  });
  const { createResultPrompt } = await import('../src/v2-ui/result-page/prompt');
  const { createResultState, NO_RESULT_QUESTION } = await import('../src/v2-ui/result-page/state');
  const copied: string[] = [];
  setGlobal(t, 'document', {
    createElement: (tag: string) => new PromptElement(tag),
    createElementNS: (_namespace: string, tag: string) => new PromptElement(tag),
  });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  setGlobal(t, 'navigator', { clipboard: { async writeText(text: string) { copied.push(text); } } });

  const method = 'liuyao';
  const question = '原来的问题';
  const payload = { question };
  const result = { data: {}, prompt: { text: `原来的盘面\n\n【问题】\n${question}` } };
  const state = createResultState(() => '默认问题');
  state.currentCtx = { mode: 'divination', activeMethod: method, question };
  state.questionDraft = question;
  state.lastAppliedQuestion = question;
  state.promptDensityTier = 'standard';
  const published: Array<{ payload: Record<string, unknown>; text?: string }> = [];
  const prompt = createResultPrompt({
    container: {} as HTMLElement, sharedAiPane: null, onBackToForm() {},
    onActiveResultChange: (_method, next, update) => { published.push({ payload: next, text: update.prompt?.text }); },
  }, state, { refreshReport() {} } as unknown as Parameters<typeof createResultPrompt>[2],
  async () => assert.fail('reprompt should preserve the original draw'));
  t.after(() => {
    state.lifetime.abort();
    prompt.cancelPendingWork();
  });
  prompt.syncResultPromptDisplay(method, payload, result);
  const preview = prompt.promptDeliverySection.querySelector('pre');
  assert.ok(preview);
  const originalText = preview.textContent;
  const originalLabel = prompt.divinationCurrentQuestionStrong.textContent;

  prompt.questionTextarea.value = '';
  prompt.questionTextarea.dispatchEvent(new Event('input'));
  prompt.questionTextarea.dispatchEvent(new Event('blur'));
  assert.equal(requests[0]?.question, NO_RESULT_QUESTION);
  pending.reject(new Error('worker unavailable'));
  await nextTurn();
  assert.equal(state.currentCtx.question, question);
  assert.equal(state.lastAppliedQuestion, question);
  assert.equal(state.latestPayload.question, question);
  assert.equal(preview.textContent, originalText);
  assert.equal(prompt.divinationCurrentQuestionStrong.textContent, originalLabel);
  assert.deepEqual(published, []);
  prompt.deliveryCopyBtn.dispatchEvent(new Event('click'));
  assert.deepEqual(copied, [originalText]);

  prompt.questionTextarea.dispatchEvent(new Event('blur'));
  await nextTurn();
  assert.equal(requests.length, 2);
  assert.equal(requests[1]?.question, NO_RESULT_QUESTION);
  assert.equal(state.currentCtx.question, '');
  assert.equal(state.lastAppliedQuestion, '');
  assert.equal(state.latestPayload.question, '');
  assert.match(preview.textContent ?? '', /^重试后的盘面/);
  assert.doesNotMatch(preview.textContent ?? '', /原来的问题/);
  prompt.deliveryCopyBtn.dispatchEvent(new Event('click'));
  assert.deepEqual(copied, [originalText, preview.textContent]);
  assert.deepEqual(published, [{ payload: state.latestPayload, text: preview.textContent }]);
});

test('unmounting settings restores the saved accent after a preview', async (t) => {
  const settings = hookHarness(t);
  const general = hookHarness(t);
  const attributes = new Map<string, string>();
  setGlobal(t, 'document', {
    documentElement: {
      getAttribute: (key: string) => attributes.get(key) ?? null,
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      removeAttribute: (key: string) => attributes.delete(key),
    },
  });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { requestAnimationFrame: () => 1 }));
  const { DEFAULT_WORKSPACE_PREFERENCES, applyWorkspaceTheme } = await import('../src/app/workspace-catalog');
  mockImports(t, {
    'SettingsModal.tsx': {
      react: settings.hooks,
      './settings/SettingsAiTab': { SettingsAiTab() {} },
    },
    'SettingsGeneralTab.tsx': { react: general.hooks },
  });
  const { SettingsModal } = await import('../src/app/components/SettingsModal');
  const { SettingsGeneralTab } = await import('../src/app/components/settings/SettingsGeneralTab');
  applyWorkspaceTheme('jade');
  const modal = settings.render(() => SettingsModal({
    open: true,
    preferences: { ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' },
    birthPlaceModal: {} as never,
    onOpenChange() { assert.fail('unmount should not request a close'); },
    onSaveAll() { assert.fail('preview should not save preferences'); },
    onOpenAiConnect() {},
  }));
  const props = findProps(modal, (_props, component) => component === SettingsGeneralTab);
  assert.ok(props);
  const tab = general.render(() => SettingsGeneralTab(props as unknown as Parameters<typeof SettingsGeneralTab>[0]));
  const preview = findProps(tab, (props) => props.role === 'radio' && props['aria-checked'] === false);
  assert.ok(preview);
  (preview.onClick as () => void)();
  assert.notEqual(attributes.get('data-accent-theme'), 'jade');
  settings.dispose();
  assert.equal(attributes.get('data-accent-theme'), 'jade');
});
