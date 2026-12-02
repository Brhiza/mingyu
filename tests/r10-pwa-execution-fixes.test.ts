import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createAsyncGeneration } from '../src/lib/async-generation';
import { OFFLINE_CARD_BACKS } from '../src/shared/offline-manifest-rules';
import { browserStaticDataset, staticDataVersion } from '../src/static-data';
import { loadDivinationRecords } from '../src/v2-ui/cases-store';
import { BACKUP_FORMAT_TAG, importLocalDataBackup } from '../src/v2-ui/data-backup';
import { GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, saveGlobalRules } from '../src/web-settings';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else Reflect.deleteProperty(globalThis, key);
  });
}

test('a mounted quick cast uses and saves the time standard and place from an imported backup', async (t) => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  const window = Object.assign(new EventTarget(), { localStorage: storage });
  setGlobal(t, 'window', window);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'indexedDB', undefined);
  const initialRules = loadGlobalRules();
  saveGlobalRules(initialRules);

  // Retain hook state between renders while exercising the real execution and history code.
  let cursor = 0;
  const slots: unknown[] = [];
  let dispose: (() => void) | undefined;
  const useMemo = <T>(initialize: () => T): T => {
    const index = cursor++;
    if (!Object.hasOwn(slots, index)) slots[index] = initialize();
    return slots[index] as T;
  };
  const calculated: unknown[] = [];
  const mocks = {
    useMemo,
    useRef: <T>(current: T) => useMemo(() => ({ current })),
    useState<T>(initial: T | (() => T)) {
      const index = cursor;
      const value = useMemo(() => typeof initial === 'function' ? (initial as () => T)() : initial);
      return [value, (next: T) => { slots[index] = next; }];
    },
    useEffect: (setup: () => (() => void) | undefined) => useMemo(() => { dispose = setup(); }),
    async runCalculateInBackground(method: string, payload: unknown) {
      assert.equal(method, 'instant');
      calculated.push(payload);
      return { data: { calculated: true } };
    },
  };
  setGlobal(t, '__r10Mocks', mocks);
  const mockImports = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1);
      const keys = parent === 'useWorkspaceExecution.ts' && specifier === 'react'
        ? ['useMemo', 'useRef', 'useState', 'useEffect']
        : parent === 'workspace-home-actions.ts' && specifier === '../workers/calc-runner'
          ? ['runCalculateInBackground'] : [];
      if (!keys.length) return next(specifier, context);
      const source = keys.map((key) => `export const ${key} = globalThis.__r10Mocks.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => {
    dispose?.();
    mockImports.deregister();
  });

  const { useWorkspaceExecution } = await import('../src/app/hooks/useWorkspaceExecution');
  const resultOpenGeneration = createAsyncGeneration();
  const render = () => {
    cursor = 0;
    return useWorkspaceExecution(
      { resultOpenGeneration },
      { personalCases: [], setStoreRevision() {} },
      { navigateToRoute() {} } as never,
      {} as never,
      { async openResult() {} } as never,
      {} as never,
      {} as never,
    );
  };
  const mounted = render();
  assert.equal(mounted.homeInstantTimeStandard, 'beijing');
  await mounted.quickExecuteHomeTile('instant-bazi', 'Before restore');
  assert.equal(loadDivinationRecords()[0]?.timeStandard, 'beijing');

  const place = { displayName: '乌鲁木齐市', longitude: 87.6168, latitude: 43.8256 };
  const restored = importLocalDataBackup(JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: {
      [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({
        ...initialRules,
        time: {
          ...initialRules.time, defaultTimeStandard: 'true-solar',
          defaultPlaceDisplayName: place.displayName,
          defaultPlaceLongitude: place.longitude,
          defaultPlaceLatitude: place.latitude,
        },
      }),
    },
  }));
  assert.equal(restored.settingsRestored, 1);
  // Invoke the existing callback before any render can close over the restored state.
  await mounted.quickExecuteHomeTile('instant-bazi', 'After restore');
  const record = loadDivinationRecords().find(({ question }) => question === 'After restore');
  assert.equal(record?.timeStandard, 'true-solar');
  assert.ok(record?.inputJson);
  const input = JSON.parse(record.inputJson);
  assert.deepEqual(input, calculated[1]);
  const { timeStandard, locationName, longitude, latitude } = input.birth;
  assert.deepEqual({ timeStandard, locationName, longitude, latitude }, {
    timeStandard: 'true-solar', locationName: place.displayName, longitude: place.longitude, latitude: place.latitude,
  });
  const updated = render();
  assert.equal(updated.homeInstantTimeStandard, 'true-solar');
  assert.deepEqual(updated.homeInstantPlace, place);

  storage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(initialRules));
  const storageEvent = Object.assign(new Event('storage'), { key: GLOBAL_RULES_STORAGE_KEY });
  window.dispatchEvent(storageEvent);
  assert.equal(render().homeInstantTimeStandard, 'beijing');
  assert.deepEqual(render().homeInstantPlace, mounted.homeInstantPlace);
});

const origin = 'https://mingyu.example';
const swSource = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const entry = (version: string) => `/assets/index-${version}.js`;
const lazy = (version: string) => `/assets/lazy-${version}.js`;
const sharedScript = '/assets/shared.js';
const dataCacheName = 'mingyu-v2-data-v1';
const dataPrefix = (version: string) => `/static-data/${version.repeat(64)}/`;
const shell = (version: string) =>
  `<div id="v2-workspace-root"></div><script type="module" src="${entry(version)}"></script>`;
const asset = (body: string, type: string) => new Response(body, { headers: { 'content-type': type } });
const yilinDataset = {
  hexagrams: Array.from({ length: 64 }, (_, index) => String(index)),
  entries: Array.from({ length: 4096 }, () => '辞'),
};

function memoryCaches(
  afterMatch?: (name: string, url: string) => Promise<void> | undefined,
  afterPut?: (name: string, url: string) => Promise<void> | undefined,
) {
  const buckets = new Map<string, Map<string, Response>>();
  const cacheKey = (key: string | { url: string }) => new URL(typeof key === 'string' ? key : key.url, origin).href;
  return {
    keys: async () => [...buckets.keys()],
    delete: async (name: string) => buckets.delete(name),
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        keys: async () => [...bucket.keys()].map((url) => new Request(url)),
        delete: async (key: string | { url: string }) => bucket.delete(cacheKey(key)),
        match: async (key: string | { url: string }) => {
          const url = cacheKey(key);
          const hit = bucket.get(url)?.clone();
          await afterMatch?.(name, url);
          return hit;
        },
        put: async (key: string | { url: string }, response: Response) => {
          const url = cacheKey(key);
          bucket.set(url, response.clone());
          if (afterPut) await afterPut(name, url);
        },
      };
    },
  };
}

type TestWindow = Pick<Client, 'id' | 'postMessage'> & { url?: string };
type TestRequest = Pick<Request, 'url' | 'method' | 'mode' | 'destination' | 'cache'>;

function workspaceTab(version: string): TestWindow {
  return {
    id: `tab-${version}`, url: origin + '/chart',
    postMessage(_message: unknown, [port]: MessagePort[]) {
      port.postMessage({ type: 'MINGYU_CLIENT_BUILD', buildTag: entry(version) });
    },
  };
}

function startWorker(
  version: string,
  caches: ReturnType<typeof memoryCaches>,
  windows: TestWindow[],
  online: (path: string) => boolean = () => true,
  options: {
    dataPrefixes?: string[];
    sharedCode?: string;
    fetchAsset?: (path: string, init?: RequestInit) => Response | undefined;
  } = {},
) {
  type WorkerEvent = {
    source?: { id: string };
    data?: unknown;
    ports?: MessagePort[];
    request?: TestRequest;
    waitUntil?(work: Promise<unknown>): void;
    respondWith?(response: Promise<Response>): void;
  };
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  const script = `import('${lazy(version)}');`;
  const scripts = new Map([[entry(version), script]]);
  if (options.sharedCode) scripts.set(sharedScript, options.sharedCode);
  const worker = swSource
    .replace("'__MINGYU_SW_VERSION__'", JSON.stringify(version))
    .replace("'__MINGYU_DATA_PREFIXES__'", JSON.stringify(options.dataPrefixes ?? []))
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify([...scripts.keys()]))
    .replace("'__MINGYU_SHELL_INTEGRITY__'", JSON.stringify(Object.fromEntries(
      [...scripts].map(([path, code]) => [path, createHash('sha256').update(code).digest('hex')]),
    )));
  runInNewContext(worker, {
    URL, Response, MessageChannel, setTimeout, clearTimeout, crypto: webcrypto, caches,
    self: {
      location: { origin },
      addEventListener: listeners.set.bind(listeners),
      clients: {
        async matchAll(options: ClientQueryOptions) {
          assert.equal(options.type, 'window');
          assert.equal(options.includeUncontrolled, true);
          return windows;
        },
        async claim() {},
      },
    },
    async fetch(input: string | TestRequest, init?: RequestInit) {
      const path = typeof input === 'string' ? input : new URL(input.url).pathname;
      if (!online(path)) throw new Error(`Network unavailable for ${path}`);
      const override = options.fetchAsset?.(path, init);
      if (override) return override;
      if (path === '/') return asset(shell(version), 'text/html');
      if (path.endsWith('.js')) return asset(scripts.get(path) ?? `/* ${path} */`, 'application/javascript');
      if (path.endsWith('.png')) return asset('icon', 'image/png');
      if (path.endsWith('/yilin.json')) return Response.json(yilinDataset);
      if (path.endsWith('.json')) return Response.json({ path });
      return asset('{}', 'application/manifest+json');
    },
  });

  function lifecycle(type: 'install' | 'activate') {
    let pending!: Promise<unknown>;
    listeners.get(type)!({ waitUntil: (work) => { pending = work; } });
    return pending;
  }
  return {
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    announce(clientId: string, data: unknown) {
      listeners.get('message')!({ source: { id: clientId }, data });
    },
    postMessage(data: unknown, port: MessagePort) {
      let pending!: Promise<unknown>;
      listeners.get('message')!({ data, ports: [port], waitUntil: (work) => { pending = work; } });
      return pending;
    },
    fetch(path: string, destination: RequestDestination = '', cache: RequestCache = 'default') {
      let pending!: Promise<Response>;
      listeners.get('fetch')!({
        request: { url: origin + path, method: 'GET', mode: destination === 'document' ? 'navigate' : 'cors', destination, cache },
        waitUntil() {},
        respondWith: (response) => { pending = response; },
      });
      return pending;
    },
  };
}

test('A → B → C upgrades retain the open A tab’s assets and reclaim them after it closes', async (t) => {
  const ids = { a: 'aaaaaaaa', b: 'bbbbbbbb', c: 'cccccccc', d: 'dddddddd' };
  const caches = memoryCaches();
  const messages: unknown[] = [];
  const swContainer = Object.assign(new EventTarget(), {
    controller: { postMessage(data: unknown) { messages.push(data); a.announce('tab-a', data); } },
    async register() { return Object.assign(new EventTarget(), { active: swContainer.controller }); },
  });
  let queries = 0;
  const windows: TestWindow[] = [{
    id: 'tab-a',
    postMessage(data: unknown, ports: MessagePort[]) {
      assert.deepEqual(Object.keys(data as object), ['type']);
      assert.equal((data as { type: string }).type, 'MINGYU_REPORT_BUILD');
      queries++;
      swContainer.dispatchEvent(new MessageEvent('message', { data, ports }));
    },
  }];
  const a = startWorker(ids.a, caches, windows);
  await a.install();
  await a.activate();
  assert.equal((await a.fetch(lazy(ids.a))).status, 200);

  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    readyState: 'loading',
    querySelector: () => ({ getAttribute: () => entry(ids.a) }),
  });
  setGlobal(t, 'window', window);
  setGlobal(t, 'document', document);
  setGlobal(t, 'navigator', { onLine: true, serviceWorker: swContainer });
  const { initPwaLifecycle } = await import('../src/lib/pwa');
  initPwaLifecycle({ isProd: true });
  window.dispatchEvent(new Event('load'));
  await Promise.resolve();
  const report = { type: 'MINGYU_CLIENT_BUILD', buildTag: entry(ids.a) };
  assert.deepEqual(messages, [report, report]);

  const b = startWorker(ids.b, caches, windows);
  await b.install();
  await b.activate();
  assert.equal((await b.fetch(lazy(ids.b))).status, 200);
  swContainer.controller = { postMessage(data) { messages.push(data); b.announce('tab-a', data); } };
  swContainer.dispatchEvent(new Event('controllerchange'));
  assert.deepEqual(messages.at(-1), report);

  const c = startWorker(ids.c, caches, windows, (path) => path !== entry(ids.a) && path !== lazy(ids.a));
  await c.install();
  await c.activate();
  assert.equal(queries, 3);
  for (const version of [ids.a, ids.b]) {
    const keys = await caches.keys();
    assert.ok(keys.includes(`mingyu-v2-static-${version}`));
    assert.ok(keys.includes(`mingyu-v2-runtime-${version}`));
  }
  // A fresh worker global must still be able to find the retained build on disk.
  const restarted = startWorker(ids.c, caches, windows, () => false);
  const oldEntry = await restarted.fetch(entry(ids.a));
  assert.equal(oldEntry.status, 200);
  assert.equal(await oldEntry.text(), `import('${lazy(ids.a)}');`);
  const oldLazy = await restarted.fetch(lazy(ids.a));
  assert.equal(oldLazy.status, 200);
  assert.equal(await oldLazy.text(), `/* ${lazy(ids.a)} */`);

  // A suspended workspace tab may be unable to answer the activation query.
  windows.splice(0, 1, { id: 'tab-a', url: origin + '/', postMessage() {} });
  await restarted.activate();
  assert.ok((await caches.keys()).includes(`mingyu-v2-runtime-${ids.a}`));

  const d = startWorker(ids.d, caches, windows);
  await d.install();
  d.announce('tab-a', report);
  windows.length = 0;
  await d.activate();
  const keys = await caches.keys();
  assert.ok(keys.includes(`mingyu-v2-static-${ids.c}`));
  assert.ok(!keys.includes(`mingyu-v2-static-${ids.a}`));
  assert.ok(!keys.includes(`mingyu-v2-runtime-${ids.a}`));
});

test('C serves and caches the data version still needed by an open A tab through A → B → C', async () => {
  const caches = memoryCaches();
  const windows = [workspaceTab('a')];
  const oldPrefix = dataPrefix('a');
  const newPrefix = dataPrefix('b');
  const yilin = oldPrefix + 'yilin.json';
  const zhouyi = oldPrefix + 'zhouyi.json';

  const a = startWorker('a', caches, windows, undefined, { dataPrefixes: [oldPrefix] });
  await a.install();
  await a.activate();
  assert.deepEqual(await (await a.fetch(yilin)).json(), yilinDataset);
  const data = await caches.open(dataCacheName);
  assert.ok(await data.match(yilin));

  for (const version of ['b', 'c']) {
    const worker = startWorker(version, caches, windows, undefined, { dataPrefixes: [newPrefix] });
    await worker.install();
    await worker.activate();
  }
  assert.ok(await data.match(yilin), 'C must retain data needed by the open A tab');

  let online = false;
  const c = startWorker('c', caches, windows, () => online, { dataPrefixes: [newPrefix] });
  assert.deepEqual(await (await c.fetch(yilin)).json(), yilinDataset);
  online = true;
  assert.deepEqual(await (await c.fetch(zhouyi)).json(), { path: zhouyi });
  online = false;
  assert.deepEqual(await (await c.fetch(zhouyi)).json(), { path: zhouyi });

  windows.length = 0;
  online = true;
  const d = startWorker('d', caches, windows, () => online, { dataPrefixes: [newPrefix] });
  await d.install();
  await d.activate();
  assert.equal(await data.match(yilin), undefined);
  assert.equal(await data.match(zhouyi), undefined);
  await d.fetch(yilin);
  assert.equal(await data.match(yilin), undefined, 'a later request must not recache retired data');
  await data.put(yilin, Response.json({ fromStaleTab: true }));
  online = false;
  await assert.rejects(d.fetch(yilin), /Network unavailable/);
});

test('empty and malformed Zhouyi data cannot poison retries after the origin recovers', async (t) => {
  const caches = memoryCaches();
  const prefix = `/static-data/${staticDataVersion}/`;
  const datasetPath = prefix + 'zhouyi-texts.json';
  const data = await caches.open(dataCacheName);
  let body = '';
  const originCacheModes: Array<RequestCache | undefined> = [];
  let online = true;
  const worker = startWorker('a', caches, [], () => online, {
    dataPrefixes: [prefix],
    fetchAsset(path, init) {
      assert.equal(path, datasetPath);
      originCacheModes.push(init?.cache);
      return asset(body, 'application/json');
    },
  });
  setGlobal(t, 'fetch', (path: string, init?: RequestInit) => worker.fetch(path, '', init?.cache));

  for (const invalid of ['', '[']) {
    body = invalid;
    await assert.rejects(browserStaticDataset('zhouyi-texts'), /静态典籍资源格式无效/);
    assert.equal(await data.match(datasetPath), undefined, 'an invalid network response must bypass Cache Storage');

    // Repair entries already written by older workers even while the origin is still broken.
    await data.put(datasetPath, asset(invalid, 'application/json'));
    await assert.rejects(browserStaticDataset('zhouyi-texts'), /静态典籍资源格式无效/);
    assert.equal(await data.match(datasetPath), undefined, 'an invalid cached entry must be evicted');
  }
  assert.equal(originCacheModes.length, 4);

  body = readFileSync(new URL('../src/data/zhouyi/texts.json', import.meta.url), 'utf8');
  const recovered = await browserStaticDataset('zhouyi-texts');
  assert.ok(Array.isArray(recovered));
  assert.equal(recovered.length, 64);
  assert.deepEqual(originCacheModes, Array(5).fill('no-store'));

  online = false;
  assert.deepEqual(await (await worker.fetch(datasetPath)).json(), recovered);
});

test('offline preparation rejects schema-invalid Zhouyi data and rechecks old JSON validation markers', async (t) => {
  const version = 'aabbccdd';
  const datasetPath = `/static-data/${staticDataVersion}/zhouyi-texts.json`;
  const manifestPath = '/pwa-offline-manifest.json';
  const readyKey = 'mingyu.pwa.offlineReadyVersion';
  const caches = memoryCaches();
  const data = await caches.open(dataCacheName);
  const shellAssets = [entry(version), '/assets/index-aabbccdd.css'];
  const storage = new Map<string, string>();
  const window = Object.assign(new EventTarget(), { caches });
  const errors: string[] = [];
  window.addEventListener('mingyu:toast', (event) => {
    errors.push((event as CustomEvent<{ message: string }>).detail.message);
  });
  let shellChecks = 0;
  setGlobal(t, 'window', window);
  setGlobal(t, 'caches', caches);
  setGlobal(t, 'localStorage', { setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage) });
  setGlobal(t, 'navigator', { onLine: true, serviceWorker: {
    controller: {
      postMessage(_message: unknown, [port]: MessagePort[]) {
        shellChecks++;
        port.postMessage({ version, shell: true });
      },
    },
  } });
  let datasetBody = '{}';
  let datasetRequests = 0;
  setGlobal(t, 'fetch', async (path: string) => {
    if (path === manifestPath) return Response.json({
      version, shellAssets,
      coreAssets: [...shellAssets, ...OFFLINE_CARD_BACKS, datasetPath].map((url) => ({ url, bytes: 1 })),
      characterAssets: [],
    });
    if (path === datasetPath) {
      datasetRequests++;
      return asset(datasetBody, 'application/json');
    }
    if (path.endsWith('.js')) return asset('export {};', 'application/javascript');
    if (path.endsWith('.css')) return asset('body {}', 'text/css');
    return asset('card', 'image/webp');
  });
  const { getPwaSnapshot, prepareOfflinePack } = await import('../src/lib/pwa');

  for (const hadLegacyCache of [false, true]) {
    if (hadLegacyCache) {
      await data.put(datasetPath, Response.json({}, { headers: { 'x-mingyu-validated-json-version': version } }));
    }
    await prepareOfflinePack();
    assert.equal(await data.match(datasetPath), undefined);
    assert.equal(await data.match(manifestPath), undefined);
    assert.equal(storage.has(readyKey), false);
    assert.equal(getPwaSnapshot().offlinePhase, 'paused');
    assert.equal(shellChecks, 0);
    assert.equal(datasetRequests, hadLegacyCache ? 2 : 1);
    assert.match(errors.at(-1) ?? '', /离线.*格式无效.*zhouyi-texts/);
  }

  datasetBody = readFileSync(new URL('../src/data/zhouyi/texts.json', import.meta.url), 'utf8');
  await prepareOfflinePack();
  assert.equal((await data.match(datasetPath))?.status, 200);
  assert.equal(storage.get(readyKey), version);
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(shellChecks, 1);
});

test('clearing the offline pack resets another tab and preparing it again restores readiness', async (t) => {
  const version = '1122aabb';
  const readyKey = 'mingyu.pwa.offlineReadyVersion';
  const caches = memoryCaches();
  const values = new Map<string, string>();
  const events: Event[] = [];
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      const oldValue = this.getItem(key);
      values.set(key, value);
      notifyPeer(key, oldValue, value);
    },
    removeItem(key: string) {
      const oldValue = this.getItem(key);
      values.delete(key);
      notifyPeer(key, oldValue, null);
    },
  };
  const tabA = Object.assign(new EventTarget(), { caches, localStorage: storage });
  const tabB = Object.assign(new EventTarget(), { caches, localStorage: storage });
  function notifyPeer(key: string, oldValue: string | null, newValue: string | null) {
    if (window === tabB && oldValue !== newValue) {
      events.push(Object.assign(new Event('storage'), { key, oldValue, newValue, storageArea: storage }));
    }
  }
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  setGlobal(t, 'BroadcastChannel', undefined);
  setGlobal(t, 'document', document);
  setGlobal(t, 'window', tabA);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'caches', caches);
  setGlobal(t, 'navigator', { onLine: true, serviceWorker: { controller: {
    postMessage(_message: unknown, [port]: MessagePort[]) {
      port.postMessage({ version, shell: true });
    },
  } } });
  const shellAssets = [entry(version), '/assets/index-1122aabb.css'];
  let requests = 0;
  setGlobal(t, 'fetch', async (path: string) => {
    requests++;
    if (path === '/pwa-offline-manifest.json') return Response.json({
      version, shellAssets, characterAssets: [],
      coreAssets: [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 })),
    });
    if (path.endsWith('.js')) return asset('export {};', 'application/javascript');
    if (path.endsWith('.css')) return asset('body {}', 'text/css');
    return asset('card', 'image/webp');
  });

  const tabAModulePath = '../src/lib/pwa.ts?r10-cache-tab-a';
  const tabBModulePath = '../src/lib/pwa.ts?r10-cache-tab-b';
  const pwaA: typeof import('../src/lib/pwa') = await import(tabAModulePath);
  const pwaB: typeof import('../src/lib/pwa') = await import(tabBModulePath);
  pwaA.initPwaLifecycle({ isProd: false });
  await pwaA.prepareOfflinePack();
  assert.equal(pwaA.getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(storage.getItem(readyKey), version);

  const phases: string[] = [];
  const ready = Promise.withResolvers<void>();
  const unsubscribe = pwaA.subscribePwaStatus(() => {
    const { offlinePhase } = pwaA.getPwaSnapshot();
    phases.push(offlinePhase);
    if (offlinePhase === 'ready') ready.resolve();
  });
  t.after(unsubscribe);
  const global = globalThis as { window: unknown };
  global.window = tabB;
  await pwaB.clearOfflinePackCache();
  assert.equal(storage.getItem(readyKey), null);
  assert.ok(!(await caches.keys()).includes(dataCacheName));
  global.window = tabA;
  for (const event of events.splice(0)) tabA.dispatchEvent(event);
  assert.equal(pwaA.getPwaSnapshot().offlinePhase, 'idle');
  assert.equal(pwaA.getPwaSnapshot().offlinePercent, 0);
  assert.deepEqual(phases, ['idle']);

  global.window = tabB;
  await pwaB.prepareOfflinePack();
  const requestsAfterPrepare = requests;
  global.window = tabA;
  for (const event of events.splice(0)) tabA.dispatchEvent(event);
  await ready.promise;
  assert.equal(pwaA.getPwaSnapshot().offlinePercent, 100);
  assert.equal(requests, requestsAfterPrepare, 'Tab A verifies the shared pack from cache');

  global.window = tabB;
  await pwaB.clearOfflinePackCache();
  global.window = tabA;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(pwaA.getPwaSnapshot().offlinePhase, 'idle', 'visibility catches up before queued storage events');
  unsubscribe();
  for (const event of events.splice(0)) tabA.dispatchEvent(event);
  assert.deepEqual(phases, ['idle', 'ready', 'idle']);
});

for (const sync of ['BroadcastChannel', 'visibilitychange', 'offline', 'online', 'focus', 'subscribe'] as const) {
  test(`full localStorage clears peer offline readiness via ${sync}`, { timeout: 5000 }, async (t) => {
    const version = 'aabb1122';
    const manifestPath = '/pwa-offline-manifest.json';
    const caches = memoryCaches();
    const useBroadcast = sync === 'BroadcastChannel';
    const channels: BroadcastChannel[] = [];
    const quotaErrors: string[] = [];
    const storage = {
      getItem: () => null,
      setItem(key: string) {
        quotaErrors.push(key);
        throw new DOMException('localStorage is full', 'QuotaExceededError');
      },
      removeItem() {},
    };
    const tabA = Object.assign(new EventTarget(), { caches, localStorage: storage });
    const tabB = Object.assign(new EventTarget(), { caches, localStorage: storage });
    const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const shellChecks: boolean[] = [];
    const peerShellCheck = Promise.withResolvers<MessagePort>();
    const serviceWorker = Object.assign(new EventTarget(), { controller: {
      postMessage(message: { repair?: boolean }, [port]: MessagePort[]) {
        shellChecks.push(message.repair === true);
        if (useBroadcast && shellChecks.length === 2) peerShellCheck.resolve(port);
        else port.postMessage({ version, shell: true });
      },
    } });
    const navigator = { onLine: true, serviceWorker };
    const shellAssets = [entry(version), `/assets/index-${version}.css`];
    let requests = 0;

    setGlobal(t, 'BroadcastChannel', useBroadcast ? class extends BroadcastChannel {
      constructor(name: string) {
        super(name);
        channels.push(this);
      }
    } : undefined);
    t.after(() => channels.forEach((channel) => channel.close()));
    setGlobal(t, 'window', tabA);
    setGlobal(t, 'document', document);
    setGlobal(t, 'caches', caches);
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'navigator', navigator);
    setGlobal(t, 'fetch', async (path: string) => {
      requests++;
      if (path === manifestPath) return Response.json({
        version, shellAssets, characterAssets: [],
        coreAssets: [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 })),
      });
      if (path.endsWith('.js')) return asset('export {};', 'application/javascript');
      if (path.endsWith('.css')) return asset('body {}', 'text/css');
      return asset('card', 'image/webp');
    });

    const aPath = `../src/lib/pwa.ts?r10-quota-${sync}-a`;
    const bPath = `../src/lib/pwa.ts?r10-quota-${sync}-b`;
    const pwaA: typeof import('../src/lib/pwa') = await import(aPath);
    const pwaB: typeof import('../src/lib/pwa') = await import(bPath);
    const global = globalThis as { window: unknown };
    pwaA.initPwaLifecycle({ isProd: sync === 'online' });
    pwaA.initPwaLifecycle({ isProd: sync === 'online' });
    global.window = tabB;
    pwaB.initPwaLifecycle({ isProd: false });
    assert.equal(channels.length, useBroadcast ? 2 : 0);
    channels.forEach((channel) => channel.ref());
    global.window = tabA;

    const peerReady = Promise.withResolvers<void>();
    const peerCleared = Promise.withResolvers<void>();
    const readyAgain = Promise.withResolvers<void>();
    let sawClear = false;
    t.after(pwaB.subscribePwaStatus(() => {
      if (pwaB.getPwaSnapshot().offlinePhase === 'ready') peerReady.resolve();
    }));
    t.after(pwaA.subscribePwaStatus(() => {
      const { offlinePhase } = pwaA.getPwaSnapshot();
      if (offlinePhase === 'idle') {
        sawClear = true;
        peerCleared.resolve();
      } else if (offlinePhase === 'ready' && sawClear) {
        readyAgain.resolve();
      }
    }));
    await pwaA.prepareOfflinePack();
    assert.equal(pwaA.getPwaSnapshot().offlinePhase, 'ready');
    assert.deepEqual(quotaErrors, ['mingyu.pwa.offlineReadyVersion']);
    assert.ok(await (await caches.open(dataCacheName)).match(manifestPath));
    const requestsAfterPrepare = requests;
    if (useBroadcast) {
      const port = await peerShellCheck.promise;
      assert.equal(pwaB.getPwaSnapshot().offlinePhase, 'idle', 'the receiver waits for its controlling worker');
      port.postMessage({ version, shell: true });
      await peerReady.promise;
      assert.deepEqual(shellChecks, [true, false], 'the receiver checks its controlling worker');
      assert.equal(requests, requestsAfterPrepare, 'the receiver verifies readiness without fetching');
    }

    global.window = tabB;
    await pwaB.clearOfflinePackCache();
    assert.deepEqual(quotaErrors, ['mingyu.pwa.offlineReadyVersion', 'mingyu.pwa.offlineCacheClear']);
    assert.ok(!(await caches.keys()).includes(dataCacheName));
    global.window = tabA;

    if (!useBroadcast) {
      assert.equal(pwaA.getPwaSnapshot().offlinePhase, 'ready', 'no storage event reached Tab A');
      if (sync === 'visibilitychange') document.dispatchEvent(new Event(sync));
      else if (sync === 'subscribe') t.after(pwaA.subscribePwaStatus(() => {}));
      else {
        navigator.onLine = sync !== 'offline';
        tabA.dispatchEvent(new Event(sync));
      }
    }
    await peerCleared.promise;
    assert.equal(pwaA.getPwaSnapshot().offlinePhase, 'idle');
    assert.equal(pwaA.getPwaSnapshot().offlinePercent, 0);

    navigator.onLine = true;
    await pwaA.prepareOfflinePack(false);
    assert.equal(requests, requestsAfterPrepare, 'the clear pauses automatic preparation for this session');
    if (useBroadcast) {
      global.window = tabB;
      await pwaB.prepareOfflinePack();
      const requestsAfterRetry = requests;
      await readyAgain.promise;
      assert.equal(pwaA.getPwaSnapshot().offlinePercent, 100);
      assert.deepEqual(shellChecks, [true, false, true, false]);
      assert.equal(requests, requestsAfterRetry);
    }
  });
}

const quotaTabVersion = 'bbcc1122';
const offlineManifestPath = '/pwa-offline-manifest.json';

function replyWithOfflineShell(port: MessagePort) {
  port.postMessage({ version: quotaTabVersion, shell: true });
}

async function createQuotaOfflineTab(
  t: TestContext,
  id: string,
  caches: ReturnType<typeof memoryCaches>,
  onShellCheck: (port: MessagePort, message: unknown) => void = replyWithOfflineShell,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: () => null,
    setItem() { throw new DOMException('localStorage is full', 'QuotaExceededError'); },
    removeItem() {},
  },
) {
  const window = Object.assign(new EventTarget(), { caches });
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const navigator = { onLine: true, serviceWorker: { controller: {
    postMessage(message: unknown, [port]: MessagePort[]) { onShellCheck(port, message); },
  } } };
  const shellAssets = [entry(quotaTabVersion), `/assets/index-${quotaTabVersion}.css`];
  setGlobal(t, 'BroadcastChannel', undefined);
  setGlobal(t, 'window', window);
  setGlobal(t, 'document', document);
  setGlobal(t, 'caches', caches);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'navigator', navigator);
  setGlobal(t, 'fetch', async (path: string) => {
    if (path === offlineManifestPath) return Response.json({
      version: quotaTabVersion, shellAssets, characterAssets: [],
      coreAssets: [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 })),
    });
    if (path.endsWith('.js')) return asset('export {};', 'application/javascript');
    if (path.endsWith('.css')) return asset('body {}', 'text/css');
    return asset('card', 'image/webp');
  });

  const modulePath = `../src/lib/pwa.ts?r10-quota-core-${id}`;
  const pwa: typeof import('../src/lib/pwa') = await import(modulePath);
  pwa.initPwaLifecycle({ isProd: false });
  return { pwa, window, document, navigator };
}

for (const clearFrom of ['peer tab', 'same tab'] as const) {
  test(`full localStorage: a ${clearFrom} clear during shell verification prevents a manifest write`, { timeout: 5000 }, async (t) => {
    const shellCheck = Promise.withResolvers<MessagePort>();
    const caches = memoryCaches();
    const { pwa } = await createQuotaOfflineTab(t, clearFrom, caches, shellCheck.resolve);
    const peerPath = '../src/lib/pwa.ts?r10-quota-core-clearing-peer';
    const clearingTab: typeof pwa = clearFrom === 'same tab' ? pwa : await import(peerPath);
    const warm = pwa.prepareOfflinePack();
    const port = await shellCheck.promise;
    const data = await caches.open(dataCacheName);
    assert.ok(await data.match(OFFLINE_CARD_BACKS[0]!));
    assert.equal(await data.match(offlineManifestPath), undefined);

    await clearingTab.clearOfflinePackCache();
    replyWithOfflineShell(port);
    await warm;

    assert.deepEqual(await caches.keys(), []);
    assert.equal(await data.match(offlineManifestPath), undefined);
    assert.equal(pwa.getPwaSnapshot().offlinePhase, 'idle');
    assert.equal(pwa.getPwaSnapshot().offlinePercent, 0);
  });
}

test('offline preparation removes the manifest when core assets disappear during its write', { timeout: 5000 }, async (t) => {
  let manifestWrites = 0;
  const caches = memoryCaches(undefined, async (_name, url) => {
    if (new URL(url).pathname !== offlineManifestPath) return;
    manifestWrites++;
    await caches.delete(`mingyu-v2-runtime-${quotaTabVersion}`);
  });
  const { pwa } = await createQuotaOfflineTab(t, 'manifest-write', caches);
  await pwa.prepareOfflinePack();

  assert.equal(manifestWrites, 1);
  assert.equal(await (await caches.open(dataCacheName)).match(offlineManifestPath), undefined);
  assert.equal(pwa.getPwaSnapshot().offlinePhase, 'idle');
  assert.equal(pwa.getPwaSnapshot().offlinePercent, 0);
});

for (const useLocks of [true, false]) {
  test(`peer clear during final offline manifest verification ${useLocks ? 'with' : 'without'} Web Locks`, { timeout: 5000 }, async (t) => {
    const captured = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const clearRequested = Promise.withResolvers<void>();
    const events: string[] = [];
    let pauseManifest = true;
    const caches = memoryCaches((name, url) => {
      if (!pauseManifest || name !== dataCacheName || new URL(url).pathname !== offlineManifestPath) return;
      pauseManifest = false;
      captured.resolve();
      return resume.promise;
    });
    const deleteCache = caches.delete;
    t.mock.method(caches, 'delete', (name: string) => {
      if (name === dataCacheName) events.push('deleted');
      return deleteCache(name);
    });
    const { pwa, navigator, window } = await createQuotaOfflineTab(t, `final-clear-${useLocks}`, caches);
    if (useLocks) {
      let tail = Promise.resolve();
      let requests = 0;
      Object.assign(navigator, { locks: {
        request<T>(name: string, work: () => Promise<T>) {
          assert.equal(name, 'mingyu-pwa-offline-pack');
          if (++requests === 2) clearRequested.resolve();
          const next = tail.then(work);
          tail = next.then(() => {}, () => {});
          return next;
        },
      } });
    }
    const peerPath = `../src/lib/pwa.ts?r10-final-clear-peer-${useLocks}`;
    const peer: typeof pwa = await import(peerPath);
    const idle = Promise.withResolvers<void>();
    t.after(pwa.subscribePwaStatus(() => {
      const { offlinePhase, offlinePercent } = pwa.getPwaSnapshot();
      if (offlinePhase === 'ready') {
        assert.equal(offlinePercent, 100);
        events.push('ready');
      }
      if (offlinePhase === 'idle') idle.resolve();
    }));
    const warm = pwa.prepareOfflinePack();
    await captured.promise;
    const clear = peer.clearOfflinePackCache();
    await (useLocks ? clearRequested.promise : clear);
    assert.deepEqual(events, useLocks ? [] : ['deleted']);

    resume.resolve();
    await Promise.all([warm, clear]);
    assert.deepEqual(events, useLocks ? ['ready', 'deleted'] : ['deleted']);
    assert.deepEqual(await caches.keys(), []);

    window.dispatchEvent(new Event('focus'));
    await idle.promise;
    assert.equal(pwa.getPwaSnapshot().offlinePhase, 'idle');
    assert.equal(pwa.getPwaSnapshot().offlinePercent, 0);
  });
}

test('offline restoration rechecks core assets after the controlling worker replies', { timeout: 5000 }, async (t) => {
  const restoreShellCheck = Promise.withResolvers<MessagePort>();
  let shellChecks = 0;
  const caches = memoryCaches();
  const { pwa, navigator } = await createQuotaOfflineTab(t, 'restore', caches, (port) => {
    if (++shellChecks === 1) replyWithOfflineShell(port);
    else restoreShellCheck.resolve(port);
  });
  const peerPath = '../src/lib/pwa.ts?r10-quota-core-restoring-peer';
  const peer: typeof pwa = await import(peerPath);
  await pwa.prepareOfflinePack();
  assert.equal(pwa.getPwaSnapshot().offlinePhase, 'ready');

  navigator.onLine = false;
  const restore = pwa.prepareOfflinePack();
  const port = await restoreShellCheck.promise;
  await peer.clearOfflinePackCache();
  replyWithOfflineShell(port);
  await restore;

  assert.equal(pwa.getPwaSnapshot().offlinePhase, 'paused');
  assert.equal(pwa.getPwaSnapshot().offlinePercent, 0);
});

test('offline navigation shell eviction clears readiness even with the manifest and core assets intact', { timeout: 5000 }, async (t) => {
  const caches = memoryCaches();
  const version = quotaTabVersion;
  const readyKey = 'mingyu.pwa.offlineReadyVersion';
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  let online = true;
  const worker = startWorker(version, caches, [], () => online, {
    fetchAsset: (path) => path === '/chart' ? asset(shell(version), 'text/html') : undefined,
  });
  await worker.install();
  assert.equal((await worker.fetch('/chart', 'document')).status, 200);

  let holdOfflineProbe = false;
  const offlineProbe = Promise.withResolvers<MessagePort>();
  const { pwa, navigator, window } = await createQuotaOfflineTab(t, 'shell-eviction', caches, (port, message) => {
    if (holdOfflineProbe) {
      holdOfflineProbe = false;
      offlineProbe.resolve(port);
    } else {
      void worker.postMessage(message, port);
    }
  }, storage);
  const idle = Promise.withResolvers<void>();
  t.after(pwa.subscribePwaStatus(() => {
    if (pwa.getPwaSnapshot().offlinePhase === 'idle') idle.resolve();
  }));
  await pwa.prepareOfflinePack();
  assert.equal(pwa.getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(pwa.getPwaSnapshot().offlinePercent, 100);
  assert.equal(storage.getItem(readyKey), version);

  const staticCache = await caches.open(`mingyu-v2-static-${version}`);
  const navCache = await caches.open(`mingyu-v2-nav-${version}`);
  assert.ok(await staticCache.delete('/index.html'));
  assert.ok(await staticCache.delete('/'));
  assert.ok(await navCache.delete('/index.html'));
  const data = await caches.open(dataCacheName);
  const manifest = await data.match(offlineManifestPath);
  assert.ok(manifest);
  const { coreCached, coreTotal } = await pwa.inspectOfflinePackStatus(await manifest.json());
  assert.equal(coreCached, coreTotal);

  online = navigator.onLine = false;
  holdOfflineProbe = true;
  window.dispatchEvent(new Event('offline'));
  const supersededPort = await offlineProbe.promise;
  const close = t.mock.method(supersededPort, 'close');
  window.dispatchEvent(new Event('focus'));
  assert.equal(close.mock.callCount(), 1, 'focus immediately closes the superseded probe');
  assert.equal((await worker.fetch('/chart', 'document')).status, 503);
  await idle.promise;

  assert.equal(pwa.getPwaSnapshot().offlinePhase, 'idle');
  assert.equal(pwa.getPwaSnapshot().offlinePercent, 0);
  assert.equal(storage.getItem(readyKey), null);
  assert.ok(await data.match(offlineManifestPath));
});

for (const event of ['focus', 'visibilitychange'] as const) {
  test(`${event} resets offline readiness when the manifest remains but a core asset is missing`, { timeout: 5000 }, async (t) => {
    const caches = memoryCaches();
    const { pwa, window, document } = await createQuotaOfflineTab(t, event, caches);
    const idle = Promise.withResolvers<void>();
    t.after(pwa.subscribePwaStatus(() => {
      if (pwa.getPwaSnapshot().offlinePhase === 'idle') idle.resolve();
    }));
    await pwa.prepareOfflinePack();
    assert.equal(pwa.getPwaSnapshot().offlinePhase, 'ready');

    const data = await caches.open(dataCacheName);
    assert.ok(await data.delete(OFFLINE_CARD_BACKS[0]!));
    assert.ok(await data.match(offlineManifestPath));
    (event === 'focus' ? window : document).dispatchEvent(new Event(event));
    await idle.promise;

    assert.equal(pwa.getPwaSnapshot().offlinePhase, 'idle');
    assert.equal(pwa.getPwaSnapshot().offlinePercent, 0);
  });
}

test('an empty media response is skipped by the data cache', async () => {
  const caches = memoryCaches();
  const path = '/cards/retry.webp';
  let body = '';
  const worker = startWorker('a', caches, [], undefined, { fetchAsset: () => asset(body, 'image/webp') });
  const data = await caches.open(dataCacheName);
  assert.equal((await (await worker.fetch(path)).arrayBuffer()).byteLength, 0);
  assert.equal(await data.match(path), undefined);

  body = 'card';
  assert.equal(await (await worker.fetch(path)).text(), body);
  assert.equal(await (await data.match(path))?.text(), body);
});

test('schema-invalid static data retries once and reload replaces or purges poisoned entries', async (t) => {
  const caches = memoryCaches();
  const prefix = `/static-data/${staticDataVersion}/`;
  const path = prefix + 'zhouyi-wings.json';
  const data = await caches.open(dataCacheName);
  const errorBody = { error: 'origin unavailable' };
  const valid = [{ id: 'one', wing: '彖传', chapter: '上', title: '乾', text: '大哉乾元。' }];
  const invalidRow = [{ ...valid[0], text: '' }];
  const requestModes: Array<RequestCache | undefined> = [];
  let responses: Response[] = [];
  let online = true;
  const worker = startWorker('a', caches, [], () => online, {
    dataPrefixes: [prefix],
    fetchAsset(url, init) {
      assert.equal(url, path);
      assert.equal(init?.cache, 'no-store');
      const response = responses.shift();
      assert.ok(response, 'unexpected network request');
      return response;
    },
  });
  setGlobal(t, 'fetch', (url: string, init?: RequestInit) => {
    requestModes.push(init?.cache);
    return worker.fetch(url, '', init?.cache);
  });

  responses = [Response.json(errorBody), Response.json(invalidRow)];
  await assert.rejects(browserStaticDataset('zhouyi-wings'), /静态典籍资源格式无效/);
  assert.deepEqual(requestModes, [undefined, 'reload']);
  assert.equal(await data.match(path), undefined);

  for (const failed of [
    Response.json(errorBody, { status: 503 }),
    Response.json(invalidRow),
    asset('[', 'application/json'),
    asset('', 'application/json'),
  ]) {
    await data.put(path, Response.json(errorBody));
    responses = [failed];
    assert.equal(await worker.fetch(path, '', 'reload'), failed);
    assert.equal(await data.match(path), undefined);
  }

  // A default cache hit would return the old valid values. Reload must fetch and replace them.
  await data.put(path, Response.json(valid));
  const refreshed = [{ ...valid[0], text: '万物资始。' }];
  responses = [Response.json(refreshed)];
  assert.deepEqual(await (await worker.fetch(path, '', 'reload')).json(), refreshed);
  assert.deepEqual(await (await data.match(path))?.json(), refreshed);

  responses = [Response.json(errorBody, { status: 503 })];
  assert.equal((await worker.fetch(path, '', 'reload')).status, 503);
  online = false;
  assert.deepEqual(await (await worker.fetch(path)).json(), refreshed);

  online = true;
  await data.put(path, Response.json(errorBody));
  requestModes.length = 0;
  responses = [Response.json(errorBody), Response.json(valid)];
  assert.deepEqual(await browserStaticDataset('zhouyi-wings'), valid);
  assert.deepEqual(requestModes, [undefined, 'reload']);
  assert.deepEqual(await (await data.match(path))?.json(), valid);
});

test('overlapping data cache cleanup preserves a successful reload', async (t) => {
  for (const cacheMode of ['default', 'reload'] as const) {
    await t.test(cacheMode, async () => {
      const prefix = dataPrefix('a');
      const path = prefix + 'yilin.json';
      const readPoison = Promise.withResolvers<void>();
      const resumeCleanup = Promise.withResolvers<void>();
      let pause = true;
      const caches = memoryCaches((name, url) => {
        if (!pause || name !== dataCacheName || url !== origin + path) return;
        pause = false;
        readPoison.resolve();
        return resumeCleanup.promise;
      });
      const data = await caches.open(dataCacheName);
      await data.put(path, Response.json({ error: 'poisoned' }));
      let online = false;
      const worker = startWorker('a', caches, [], () => online, { dataPrefixes: [prefix] });
      const rejecting = assert.rejects(worker.fetch(path, '', cacheMode), /Network unavailable/);
      await readPoison.promise;
      online = true;
      assert.deepEqual(await (await worker.fetch(path, '', 'reload')).json(), yilinDataset);
      online = false;
      resumeCleanup.resolve();
      await rejecting;

      assert.deepEqual(await (await data.match(path))?.json(), yilinDataset);
      assert.deepEqual(await (await worker.fetch(path)).json(), yilinDataset);
    });
  }
});

test('a silent workspace tab preserves old offline data without a recorded prefix', async () => {
  const caches = memoryCaches();
  const windows = [workspaceTab('a')];
  const newPrefix = dataPrefix('b');
  const a = startWorker('a', caches, windows, undefined, { dataPrefixes: [newPrefix] });
  await a.install();
  await a.activate();

  const data = await caches.open(dataCacheName);
  const yilin = dataPrefix('a') + 'yilin.json';
  await data.put(yilin, Response.json(yilinDataset));
  await data.put(yilin + '?test=1', Response.json({ query: true }));
  windows[0] = { ...windows[0], postMessage() {} };
  const b = startWorker('b', caches, windows, undefined, { dataPrefixes: [newPrefix] });
  await b.install();
  await b.activate();
  assert.ok(await data.match(yilin));
  assert.equal(await data.match(yilin + '?test=1'), undefined);
  const restarted = startWorker('b', caches, windows, () => false, { dataPrefixes: [newPrefix] });
  assert.deepEqual(await (await restarted.fetch(yilin)).json(), yilinDataset);
});

test('superseded waiting B does not displace activated A as the offline predecessor of C', async () => {
  const caches = memoryCaches();
  const windows = [workspaceTab('a')];
  const a = startWorker('a', caches, windows);
  await a.install();
  await a.activate();
  assert.equal((await a.fetch(lazy('a'))).status, 200);

  await startWorker('b', caches, windows).install();
  assert.ok((await caches.keys()).includes('mingyu-v2-static-b'));
  const c = startWorker('c', caches, windows);
  await c.install();
  await c.activate();
  const keys = await caches.keys();
  assert.ok(!keys.includes('mingyu-v2-static-b'));
  assert.ok(keys.includes('mingyu-v2-runtime-a'));

  // Once the tab closes, A is still the last activated predecessor.
  windows.length = 0;
  const restarted = startWorker('c', caches, windows, () => false);
  await restarted.activate();
  assert.equal(await (await restarted.fetch(lazy('a'), 'script')).text(), `/* ${lazy('a')} */`);

  // A later waiting build cannot enter the retained set after a worker restart.
  await startWorker('d', caches, windows).install();
  const offline = startWorker('c', caches, windows, () => false);
  assert.equal((await offline.fetch(entry('d'), 'script')).type, 'error');
  assert.equal(await (await offline.fetch(lazy('a'), 'script')).text(), `/* ${lazy('a')} */`);
});

test('waiting B cannot displace the last activated legacy shell when C has no activation history', async () => {
  const caches = memoryCaches();
  const windows = [workspaceTab('a')];
  // A is already active with the cache layout from before activation records and shell pins.
  const legacyStatic = await caches.open('mingyu-v2-static-a');
  const legacyRuntime = await caches.open('mingyu-v2-runtime-a');
  const legacyScript = `import('${lazy('a')}');`;
  await legacyStatic.put('/index.html', asset(shell('a'), 'text/html'));
  await legacyStatic.put(entry('a'), asset(legacyScript, 'application/javascript'));
  await legacyRuntime.put(lazy('a'), asset('export const build = "A";', 'application/javascript'));

  await startWorker('b', caches, windows).install();
  let online = true;
  const c = startWorker('c', caches, windows, () => online);
  await c.install();
  assert.ok(!(await caches.keys()).includes('mingyu-v2-build-meta'));
  const active = await caches.open('mingyu-v2-static-c');
  await active.put(entry('c'), asset('export const damaged = true;', 'application/javascript'));
  windows.length = 0;
  await c.activate();
  online = false;

  const navigation = await c.fetch('/chart', 'document');
  assert.equal(navigation.status, 200);
  assert.equal(await navigation.text(), shell('a'));
  const meta = await caches.open('mingyu-v2-build-meta');
  const history = await meta.match('/_mingyu/cache-build-retention');
  assert.ok(history);
  const retention = await history.json();
  assert.deepEqual(retention.activated, ['c']);
  assert.deepEqual(retention.retained, ['a', 'b']);
  const retainedKeys = await caches.keys();
  for (const bucket of ['static', 'runtime']) {
    assert.ok(retainedKeys.includes(`mingyu-v2-${bucket}-a`));
  }

  const restarted = startWorker('c', caches, windows, () => false);
  assert.equal(await (await restarted.fetch('/chart', 'document')).text(), shell('a'));
  assert.equal(await (await restarted.fetch(entry('a'), 'script')).text(), legacyScript);
  assert.equal(await (await restarted.fetch(lazy('a'), 'script')).text(), 'export const build = "A";');

  const d = startWorker('d', caches, windows);
  await d.install();
  await d.activate();
  const keys = await caches.keys();
  assert.ok(keys.includes('mingyu-v2-static-c'));
  assert.ok(!keys.includes('mingyu-v2-static-b'));
  assert.ok(!keys.includes('mingyu-v2-static-a'));
  assert.ok(!keys.includes('mingyu-v2-runtime-a'));
});

test('waiting B ranks below a legacy A that served only precached assets', async () => {
  const caches = memoryCaches();
  const legacy = await caches.open('mingyu-v2-static-a');
  await legacy.put('/index.html', asset(shell('a'), 'text/html'));
  await legacy.put(entry('a'), asset('export const build = "A";', 'application/javascript'));

  await startWorker('b', caches, []).install();
  let online = true;
  const c = startWorker('c', caches, [], () => online);
  await c.install();
  assert.ok(!(await caches.keys()).includes('mingyu-v2-runtime-a'));
  await (await caches.open('mingyu-v2-static-c')).delete(entry('c'));
  await c.activate();
  online = false;

  const navigation = await c.fetch('/chart', 'document');
  assert.equal(navigation.status, 200);
  assert.equal(await navigation.text(), shell('a'));
  const meta = await caches.open('mingyu-v2-build-meta');
  const retention = await (await meta.match('/_mingyu/cache-build-retention'))?.json();
  assert.deepEqual(retention?.retained, ['a', 'b']);
});

test('offline navigation and scripts skip incomplete retained shells and verify each build independently', async () => {
  const caches = memoryCaches();
  const windows = [workspaceTab('a')];
  const scriptA = 'export const build = "A";';
  const scriptB = 'export const build = "B";';
  for (const [version, sharedCode] of [['a', scriptA], ['b', scriptB], ['c', undefined]] as const) {
    const worker = startWorker(version, caches, windows, undefined, { sharedCode });
    await worker.install();
    await worker.activate();
  }

  const active = await caches.open('mingyu-v2-static-c');
  const predecessor = await caches.open('mingyu-v2-static-b');
  for (const path of ['/', '/index.html']) await active.delete(path);
  const offline = startWorker('c', caches, windows, () => false);
  assert.equal(await (await offline.fetch('/chart', 'document')).text(), shell('b'));
  for (const path of ['/', '/index.html']) await predecessor.delete(path);
  assert.equal(await (await offline.fetch('/chart', 'document')).text(), shell('a'));

  await predecessor.put('/index.html', asset(shell('b'), 'text/html'));
  await predecessor.delete(sharedScript);
  assert.equal(await (await offline.fetch('/chart', 'document')).text(), shell('a'));
  assert.equal(await (await offline.fetch(sharedScript, 'script')).text(), scriptA);

  await predecessor.put(sharedScript, asset(scriptA, 'application/javascript'));
  assert.equal(await (await offline.fetch('/chart', 'document')).text(), shell('a'));
  assert.equal(await (await offline.fetch(sharedScript, 'script')).text(), scriptA);

  const older = await caches.open('mingyu-v2-static-a');
  await older.put(sharedScript, asset(scriptB, 'application/javascript'));
  assert.equal((await offline.fetch('/chart', 'document')).status, 503);
  assert.equal((await offline.fetch(sharedScript, 'script')).type, 'error');
});

test('a missing active pinned script can be recovered from an older retained build with the same digest', async () => {
  const caches = memoryCaches();
  const windows = [workspaceTab('a')];
  const scriptA = 'export const build = "A";';
  const scriptB = 'export const build = "B";';
  for (const [version, sharedCode] of [['a', scriptA], ['b', scriptB], ['c', scriptA]] as const) {
    const worker = startWorker(version, caches, windows, undefined, { sharedCode });
    await worker.install();
    await worker.activate();
  }

  const active = await caches.open('mingyu-v2-static-c');
  await active.delete(sharedScript);
  const offline = startWorker('c', caches, windows, () => false, { sharedCode: scriptA });
  assert.equal(await (await offline.fetch(sharedScript, 'script')).text(), scriptA);
  assert.equal(await (await offline.fetch('/chart', 'document')).text(), shell('c'));
});
