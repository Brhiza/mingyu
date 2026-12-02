import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import vm from 'node:vm';
import { inspectOfflinePackStatus, type PwaOfflineManifest } from '../src/lib/pwa';
import { OFFLINE_CARD_BACKS } from '../src/shared/offline-manifest-rules';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../src/v2-ui/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(t: TestContext) {
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  } as Storage;
  setGlobal(t, 'localStorage', storage);
  return storage;
}

const origin = 'https://mingyu.example';
const version = '8765abcd';
const entry = '/assets/index-test.js';
const stylesheet = '/assets/index-test.css';
const script = 'export const ready = true;';
const css = ':root { color: black; }';
const shell = `<div id="v2-workspace-root"></div><script type="module" src="${entry}"></script>`;
const dataName = 'mingyu-v2-data-v1';
const staticName = `mingyu-v2-static-${version}`;
const manifestUrl = '/pwa-offline-manifest.json';

function asset(body: string, type: string, headers: Record<string, string> = {}) {
  return new Response(body, { headers: { 'content-type': type, ...headers } });
}

function memoryCaches() {
  type Key = string | { url: string };
  const key = (request: Key) => new URL(typeof request === 'string' ? request : request.url, origin).href;
  const buckets = new Map<string, Map<string, Response>>();
  return {
    async keys() { return [...buckets.keys()]; },
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        async match(request: Key) { return bucket.get(key(request))?.clone(); },
        async put(request: Key, response: Response) { bucket.set(key(request), response.clone()); },
        async delete(request: Key) { return bucket.delete(key(request)); },
      };
    },
  };
}

function startWorker(
  caches: ReturnType<typeof memoryCaches>,
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  precache = [entry, stylesheet],
) {
  type RequestLike = { url: string; method: string; mode: string; destination: string };
  type WorkerEvent = {
    data?: unknown;
    request?: RequestLike;
    ports?: { postMessage(data: unknown): void }[];
    waitUntil(promise: Promise<unknown>): void;
    respondWith?(promise: Promise<Response>): void;
  };
  const handlers = new Map<string, (event: WorkerEvent) => void>();
  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
    .replace('__MINGYU_SW_VERSION__', version)
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify(precache));
  vm.runInNewContext(source, {
    caches, URL, Response, crypto: webcrypto, setTimeout, clearTimeout,
    fetch: (input: string | RequestLike, init?: RequestInit) => fetch(typeof input === 'string' ? input : new URL(input.url).pathname, init),
    self: {
      location: { origin },
      addEventListener: (name: string, fn: (event: WorkerEvent) => void) => handlers.set(name, fn),
    },
  }, { codeGeneration: { strings: false, wasm: false } });
  return {
    install() {
      let pending!: Promise<unknown>;
      handlers.get('install')!({ waitUntil: (promise) => { pending = promise; } });
      return pending;
    },
    async probe(repair = false) {
      let pending!: Promise<unknown>;
      let reply: unknown;
      handlers.get('message')!({
        data: { type: 'CHECK_OFFLINE_SHELL', repair },
        ports: [{ postMessage: (data) => { reply = data; } }],
        waitUntil: (promise) => { pending = promise; },
      });
      await pending;
      return (reply as { shell: boolean }).shell;
    },
    async fetch(path: string, destination: string) {
      let pending!: Promise<Response>;
      handlers.get('fetch')!({
        request: { url: origin + path, method: 'GET', mode: destination === 'document' ? 'navigate' : 'cors', destination },
        waitUntil() {},
        respondWith: (promise) => { pending = promise; },
      });
      return pending;
    },
  };
}

function onlineAsset(path: string) {
  if (path === entry) return asset(script, 'text/javascript', { 'content-length': String(script.length) });
  if (path === stylesheet) return asset(css, 'text/css', { 'content-encoding': 'br', 'content-length': '10' });
  if (path.endsWith('.js')) return asset('document.title = "App";', 'text/javascript');
  if (path.endsWith('.png')) return asset('icon', 'image/png');
  if (path.endsWith('.webmanifest')) return Response.json({});
  return asset(shell, 'text/html');
}

function pack(): PwaOfflineManifest {
  const coreAssets = [
    { url: entry, bytes: script.length },
    { url: stylesheet, bytes: css.length },
    ...OFFLINE_CARD_BACKS.map((url) => ({ url, bytes: 4 })),
  ];
  return {
    version, shellAssets: [entry, stylesheet], coreAssets,
    coreCount: coreAssets.length, coreBytes: coreAssets.reduce((total, item) => total + item.bytes, 0),
    characterAssets: [], characterCount: 0, characterBytes: 0,
  };
}

test('same-length corrupt shell code fails the worker probe and page inspection and heals on online navigation', async () => {
  const caches = memoryCaches();
  const requests: Array<[string, RequestCache | undefined]> = [];
  let online = true;
  const fetcher = async (path: string, init?: RequestInit) => {
    requests.push([path, init?.cache]);
    if (!online) throw new Error('offline');
    return onlineAsset(path);
  };
  await startWorker(caches, fetcher).install();
  const worker = startWorker(caches, fetcher);
  const staticCache = await caches.open(staticName);
  const cacheStorage = caches as unknown as CacheStorage;
  assert.equal((await staticCache.match(entry))?.headers.get('x-mingyu-shell-sha256'), createHash('sha256').update(script).digest('hex'));
  assert.equal(await worker.probe(), true);

  const corrupted = script.slice(0, -5) + '????;';
  assert.equal(corrupted.length, script.length);
  await staticCache.put(entry, asset(corrupted, 'text/javascript', { 'content-length': String(script.length) }));
  online = false;
  assert.equal(await worker.probe(), false);
  assert.equal((await worker.fetch('/', 'document')).status, 503);
  assert.equal((await worker.fetch(entry, 'script')).type, 'error');
  assert.equal((await inspectOfflinePackStatus(pack(), cacheStorage)).coreCached, 1);
  assert.equal(await staticCache.match(entry), undefined);

  // Runtime requests also repair corrupted static entries when no page has run inspection.
  await staticCache.put(entry, asset(corrupted, 'text/javascript'));
  online = true;
  assert.equal(await (await worker.fetch('/index.html', 'document')).text(), shell);
  assert.equal(await (await worker.fetch(entry, 'script')).text(), script);
  assert.ok(requests.some(([url, cache]) => url === entry && cache === 'reload'));
  assert.equal(await (await staticCache.match(entry))?.text(), script);

  await staticCache.put(stylesheet, asset('broken stylesheet', 'text/css'));
  assert.equal(await worker.probe(), false);
  assert.equal(await worker.probe(true), true);
  assert.equal(await (await staticCache.match(stylesheet))?.text(), css);
  online = false;
  assert.equal(await (await worker.fetch('/', 'document')).text(), shell);
  assert.equal(await (await worker.fetch(entry, 'script')).text(), script);
});

test('legacy shell code uses Content-Length and refreshes a same-MIME cache hit online', async () => {
  const caches = memoryCaches();
  const fetches: string[] = [];
  await startWorker(caches, async (path) => onlineAsset(path)).install();
  const cache = await caches.open(staticName);
  await cache.delete('/_mingyu/cache-shell-integrity');
  await cache.put(entry, asset('export const', 'text/javascript', { 'content-length': String(script.length) }));
  assert.equal((await inspectOfflinePackStatus(pack(), caches as unknown as CacheStorage)).coreCached, 1);

  await cache.put(entry, asset('export const', 'text/javascript'));
  const worker = startWorker(caches, async (path) => {
    fetches.push(path);
    return onlineAsset(path);
  });
  assert.equal(await (await worker.fetch(entry, 'script')).text(), script);
  assert.deepEqual(fetches, [entry]);
  assert.equal(await (await cache.match(entry))?.text(), script);
});

test('empty network shell code cannot be installed, repaired, or cached on request', async () => {
  const caches = memoryCaches();
  const fetcher = async (path: string) => path === entry ? asset('', 'text/javascript') : onlineAsset(path);
  await assert.rejects(startWorker(caches, fetcher).install(), /Invalid application shell asset/);
  assert.deepEqual(await caches.keys(), []);

  await startWorker(caches, async (path) => onlineAsset(path)).install();
  const cache = await caches.open(staticName);
  await cache.delete(entry);
  await cache.delete('/_mingyu/cache-shell-integrity');
  const worker = startWorker(caches, fetcher);
  assert.equal(await worker.probe(true), false);
  assert.equal((await worker.fetch(entry, 'script')).type, 'error');
  assert.equal(await cache.match(entry), undefined);
});

test('offline navigation allows missing code only for a legacy shell and rejects corrupt cached code', async () => {
  const caches = memoryCaches();
  const navigation = await caches.open(`mingyu-v2-nav-${version}`);
  await navigation.put('/index.html', asset(shell, 'text/html'));
  const offline = async () => { throw new Error('offline'); };
  const legacy = startWorker(caches, offline, []);
  const production = startWorker(caches, offline);
  assert.equal(await (await legacy.fetch('/', 'document')).text(), shell);
  assert.equal((await production.fetch('/', 'document')).status, 503);

  const runtime = await caches.open(`mingyu-v2-runtime-${version}`);
  await runtime.put(entry, asset('', 'text/javascript', { 'content-length': String(script.length) }));
  assert.equal((await legacy.fetch('/', 'document')).status, 503);
  await runtime.put(entry, asset(script, 'text/javascript'));
  assert.equal(await (await legacy.fetch('/', 'document')).text(), shell);
});

test('offline startup rebuilds readiness from CacheStorage and the matching controller without a storage marker', async (t) => {
  const storage = memoryStorage(t);
  const caches = memoryCaches();
  const manifest = pack();
  const data = await caches.open(dataName);
  await data.put(manifestUrl, Response.json(manifest));
  for (const path of OFFLINE_CARD_BACKS) await data.put(path, asset('card', 'image/webp'));
  await startWorker(caches, async (path) => onlineAsset(path)).install();
  const worker = startWorker(caches, async () => assert.fail('offline worker must not fetch'));
  let controlledVersion = version;
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: {
      async postMessage(message: { repair?: boolean }, [port]: MessagePort[]) {
        assert.equal(message.repair, undefined);
        port!.postMessage({ version: controlledVersion, shell: await worker.probe() });
      },
    },
    async register() { throw new Error('offline'); },
  });
  setGlobal(t, 'navigator', { onLine: false, serviceWorker });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { caches }));
  setGlobal(t, 'document', Object.assign(new EventTarget(), { readyState: 'complete' }));
  setGlobal(t, 'caches', caches);
  setGlobal(t, 'fetch', () => assert.fail('offline startup must not fetch'));
  const coldStart = async (key: string) => {
    const pwa: typeof import('../src/lib/pwa') = await import(`../src/lib/pwa.ts?${key}`);
    pwa.initPwaLifecycle({ isProd: true });
    await pwa.prepareOfflinePack();
    const { offlinePhase, offlinePercent } = pwa.getPwaSnapshot();
    return [offlinePhase, offlinePercent];
  };

  assert.equal(storage.getItem('mingyu.pwa.offlineReadyVersion'), null);
  assert.deepEqual(await coldStart('no-marker'), ['ready', 100]);
  assert.equal(storage.getItem('mingyu.pwa.offlineReadyVersion'), version);
  controlledVersion = '1234abcd';
  assert.deepEqual(await coldStart('wrong-controller'), ['paused', 0]);
  controlledVersion = version;
  await data.delete(OFFLINE_CARD_BACKS[0]);
  assert.deepEqual(await coldStart('missing-core'), ['paused', 0]);
});

function memoryHistoryDb(t: TestContext) {
  type Row = { id: string; updatedAt: string; result?: unknown };
  const metadata = new Map<string, Row>();
  const results = new Map<string, Row>();
  const stores = new Map([[HISTORY_META_STORE, metadata], [HISTORY_RESULT_STORE, results]]);
  const request = <T>(result: T) => {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  };
  const db = {
    transaction() {
      const tx = {
        oncomplete() {},
        objectStore(name: string) {
          const rows = stores.get(name)!;
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => rows.set(row.id, structuredClone(row)),
            delete: (id: string) => rows.delete(id),
          };
        },
      };
      setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  return { metadata, results };
}

test('backup backfill keeps independentDraw sticky in localStorage and IndexedDB, including marker-only imports', async (t) => {
  const { importDivinationRecords, exportAllDivinationRecordsForBackup, saveDivinationRecord } = await import('../src/v2-ui/cases-store');
  const original = { data: { cards: ['世界'] } };
  const differentResult = { data: { cards: ['星星'] } };
  const record = {
    id: 'independent', type: 'divination', method: 'tarot', methodLabel: '塔罗', question: '工作如何',
    inputJson: '{"question":"工作如何"}', updatedAt: '2025-01-01T00:00:00.000Z',
  };

  for (const useIndexedDb of [false, true]) {
    await t.test(useIndexedDb ? 'IndexedDB' : 'localStorage', async (subtest) => {
      const storage = memoryStorage(subtest);
      const db = useIndexedDb ? memoryHistoryDb(subtest) : undefined;
      if (!db) setGlobal(subtest, 'indexedDB', undefined);
      const tagged = { ...record, id: 'already-marked', independentDraw: true };
      const complete = { ...record, id: 'already-complete', result: original, pinned: true };
      const markerOnly = { ...complete, id: 'marker-only' };
      const rows = [{ ...record, pinned: true }, tagged, complete, markerOnly];
      if (db) {
        for (const { result, ...meta } of rows.map((row) => ({ result: undefined, ...row }))) {
          db.metadata.set(meta.id, meta);
          if (result) db.results.set(meta.id, { id: meta.id, updatedAt: meta.updatedAt, result });
        }
      } else storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(rows));

      const result = await importDivinationRecords([
        { ...record, result: original, independentDraw: true },
        { ...record, id: tagged.id, result: original },
        { ...complete, result: differentResult, independentDraw: true },
        { ...record, id: markerOnly.id, independentDraw: true },
      ], storage);
      assert.deepEqual(result, { added: 4, conflicts: 0, failed: false });
      const incompatible = await importDivinationRecords([
        { ...record, id: complete.id, question: '不同问题', independentDraw: true },
      ], storage);
      assert.equal(incompatible.added, 0);

      const restored = await exportAllDivinationRecordsForBackup(storage);
      assert.equal(restored.length, 4);
      for (const row of restored) {
        assert.equal(row.independentDraw, true);
        assert.deepEqual(row.result, original);
        assert.equal(row.pinned, row.id !== tagged.id);
        if (db) assert.equal(Reflect.get(db.metadata.get(row.id)!, 'independentDraw'), true);
      }
      await saveDivinationRecord({ ...record, id: 'ordinary', result: original });
      const saved = await exportAllDivinationRecordsForBackup(storage);
      assert.equal(saved.length, 5);
      assert.equal(saved.find((row) => row.id === record.id)?.pinned, true);
      assert.equal(saved.find((row) => row.id === complete.id)?.pinned, true);
    });
  }
});

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const name = `r6-test:${t.name}`;
  setGlobal(t, name, modules);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1) ?? '';
      const replacement = modules[parent]?.[specifier];
      if (!replacement) return next(specifier, context);
      const path = [name, parent, specifier].map((key) => '[' + JSON.stringify(key) + ']').join('');
      const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

class TestElement extends EventTarget {
  children: TestElement[] = [];
  classList = { toggle() {}, remove() {} };
  textContent = '';
  value = '';
  attributes = new Map<string, string>();

  constructor(readonly tag: string) { super(); }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key) ?? null; }
  removeAttribute(key: string) { this.attributes.delete(key); }
  append(...children: TestElement[]) { this.children.push(...children); }
  appendChild(child: TestElement) { this.append(child); }
  replaceChildren(...children: TestElement[]) { this.children = children; }
  querySelectorAll(selector: string): TestElement[] {
    return this.children.flatMap((child) => [
      ...(child.tag === selector ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

test('a rejected compatibility question clear leaves its prior result, preview, and applied question available for retry', async (t) => {
  const first = Promise.withResolvers<never>();
  const published = Promise.withResolvers<void>();
  const copied: string[] = [];
  const questions: string[] = [];
  const question = '原来的问题';
  const result = { data: { kind: 'multi-compat' }, prompt: { text: `原来的合盘结果\n\n【问题】\n${question}` } };
  const newResult = { ...result, prompt: { text: '重试后的合盘结果' } };
  mockImports(t, {
    'calculation.ts': {
      '../multi-compat': {
        normalizeCompatibilityPayload() {},
        saveCompatSystems() {},
        async runMultiCompat({ question }: { question: string }) {
          questions.push(question);
          return questions.length === 1 ? first.promise : { result: newResult };
        },
      },
      '../../web-boards/compat-overview-board': { renderCompatOverviewBoard() {} },
    },
  });
  setGlobal(t, 'document', {
    createElement: (tag: string) => new TestElement(tag),
    createElementNS: (_namespace: string, tag: string) => new TestElement(tag),
  });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  setGlobal(t, 'navigator', { clipboard: { async writeText(text: string) { copied.push(text); } } });

  const { createResultCalculation } = await import('../src/v2-ui/result-page/calculation');
  const { createResultState } = await import('../src/v2-ui/result-page/state');
  const { createResultPrompt } = await import('../src/v2-ui/result-page/prompt');
  const method = 'bazi-synastry';
  const payload = { question };
  const state = createResultState(() => '默认问题');
  state.currentCtx = {
    mode: 'compatibility', activeMethod: method, question,
    person: { id: 'first' } as never, partner: { id: 'second' } as never,
  };
  state.questionDraft = question;
  state.lastAppliedQuestion = question;
  const options = {
    container: {} as HTMLElement, sharedAiPane: null, onBackToForm() {},
    onActiveResultChange() { published.resolve(); },
  };
  const loadingBanner = new TestElement('div');
  const board = {
    boardContainer: new TestElement('div'), loadingBanner,
    showLoadingError: (message: string) => { loadingBanner.textContent = `排盘计算失败：${message}`; },
    resetReport() {}, syncInteractiveControlsBar() {}, applyChartViewMode() {},
  } as unknown as Parameters<typeof createResultCalculation>[2];
  const prompt = createResultPrompt(options, state, board, () => calculation.loadAndRenderActiveTab());
  const calculation = createResultCalculation(options, state, board, prompt, {} as never, {} as never);
  t.after(() => {
    state.lifetime.abort();
    prompt.cancelPendingWork();
  });
  prompt.syncResultPromptDisplay(method, payload, result);
  const preview = prompt.promptDeliverySection.querySelector('pre');
  assert.ok(preview);
  const previousResult = state.latestResult;
  const previousPreview = preview.textContent;
  const previousRawPrompt = state.latestRawPromptText;
  const previousFollowUps = [{ label: '关系', question: '还有哪些关系重点？' }];
  state.latestFollowUps = previousFollowUps;
  assert.match(previousPreview, /【问题】\n原来的问题/);
  const clear = prompt.questionTextarea;
  clear.value = '';
  clear.dispatchEvent(new Event('input'));
  clear.dispatchEvent(new Event('blur'));
  assert.equal(state.latestResult, null);
  assert.deepEqual(state.latestPayload, {});
  assert.equal(loadingBanner.textContent, '计算中…');
  assert.equal(preview.textContent, '');
  assert.equal(prompt.deliveryCopyBtn.disabled, true);
  first.reject(new Error('计算超时'));
  await nextTurn();
  assert.equal(loadingBanner.textContent, '排盘计算失败：计算超时');
  assert.equal(state.currentCtx.question, question);
  assert.equal(state.lastAppliedQuestion, question);
  assert.equal(state.latestPayload, payload);
  assert.equal(state.latestResult, previousResult);
  assert.equal(state.latestRawPromptText, previousRawPrompt);
  assert.deepEqual(state.latestFollowUps, previousFollowUps);
  assert.equal(preview.textContent, previousPreview);
  assert.equal(prompt.deliveryCopyBtn.disabled, false);
  prompt.deliveryCopyBtn.dispatchEvent(new Event('click'));
  assert.deepEqual(copied, [previousPreview]);

  clear.dispatchEvent(new Event('blur'));
  await published.promise;
  await nextTurn();
  assert.deepEqual(questions, ['', '']);
  assert.equal(state.currentCtx.question, '');
  assert.equal(state.lastAppliedQuestion, '');
  assert.equal(state.latestPayload.question, '');
  assert.match(preview.textContent ?? '', /重试后的合盘结果/);
});

function reactHarness(t: TestContext) {
  const slots: unknown[] = [];
  const effects: (() => void)[] = [];
  const cleanups: (() => void)[] = [];
  let cursor = 0;
  const useState = <T>(initial: T | (() => T)) => {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [slots[slot] as T, (value: T | ((current: T) => T)) => {
      slots[slot] = typeof value === 'function' ? (value as (current: T) => T)(slots[slot] as T) : value;
    }] as const;
  };
  const useEffect = (run: () => void | (() => void)) => {
    const slot = cursor++;
    if (slot in slots) return;
    slots[slot] = true;
    effects.push(() => {
      const cleanup = run();
      if (cleanup) cleanups.push(cleanup);
    });
  };
  t.after(() => cleanups.reverse().forEach((cleanup) => cleanup()));
  return {
    hooks: {
      useState, useEffect, useLayoutEffect: useEffect,
      useRef: <T>(current: T) => useState({ current })[0],
      useCallback: <T>(callback: T) => useState(() => callback)[0],
    },
    render<T>(component: () => T) {
      cursor = 0;
      const view = component();
      effects.splice(0).forEach((run) => run());
      return view;
    },
  };
}

test('restoring the backup accent updates workspace preferences and survives immediate Settings dismissal', async (t) => {
  const preferences = reactHarness(t);
  const modal = reactHarness(t);
  const storage = memoryStorage(t);
  const root = new TestElement('html');
  setGlobal(t, 'document', { documentElement: root });
  setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, requestAnimationFrame: () => 1 }));
  setGlobal(t, 'navigator', { onLine: false });
  mockImports(t, {
    'useWorkspacePreferences.ts': { react: preferences.hooks },
    'SettingsModal.tsx': { react: modal.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
  });
  const catalog = await import('../src/app/workspace-catalog');
  const { useWorkspacePreferences } = await import('../src/app/hooks/useWorkspacePreferences');
  const { SettingsModal } = await import('../src/app/components/SettingsModal');
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../src/v2-ui/data-backup');
  const original = { ...catalog.DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
  catalog.saveWorkspacePreferences(original);
  const saved = preferences.render(useWorkspacePreferences);
  assert.equal(saved.preferences.theme, 'jade');
  const closeHandlerRef = { current: null as (() => void) | null };
  let closed = false;
  modal.render(() => SettingsModal({
    open: true, preferences: saved.preferences, closeHandlerRef,
    birthPlaceModal: {} as never, onOpenChange: () => { closed = true; },
    onSaveAll() {}, onOpenAiConnect() {},
  }));

  catalog.applyWorkspaceTheme('blossom');
  assert.equal(preferences.render(useWorkspacePreferences).preferences.theme, 'jade');
  const restored = importLocalDataBackup(JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: { mingyu_workspace_preferences_v5: JSON.stringify({ ...original, theme: 'indigo' }) },
  }));
  assert.equal(restored.settingsRestored, 1);
  assert.equal(root.getAttribute('data-accent-theme'), 'indigo');
  catalog.applyWorkspaceTheme('blossom');
  assert.ok(closeHandlerRef.current);
  closeHandlerRef.current();
  assert.equal(closed, true);
  assert.equal(root.getAttribute('data-accent-theme'), 'indigo');
  assert.equal(preferences.render(useWorkspacePreferences).preferences.theme, 'indigo');
});
