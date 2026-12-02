import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { calculate } from '../src/core';
import { clearOfflinePackCache, getPwaSnapshot, hasControlledOfflineShell, prepareOfflinePack } from '../src/lib/pwa';
import { OFFLINE_CARD_BACKS } from '../src/shared/offline-manifest-rules';
import { renderQizhengBoard } from '../src/web-boards/qizheng-board';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
  };
}

class MiniDomNode extends EventTarget {
  className = '';
  text = '';
  hidden = false;
  type = '';
  children: MiniDomNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly style = { cssText: '', setProperty() {} };
  readonly dataset: Record<string, string> = {};
  readonly classList = {
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    add: (name: string) => this.classList.toggle(name, true),
    remove: (name: string) => this.classList.toggle(name, false),
    toggle: (name: string, present: boolean) => {
      const names = new Set(this.className.split(/\s+/).filter(Boolean));
      if (present) names.add(name);
      else names.delete(name);
      this.className = [...names].join(' ');
    },
  };
  constructor(readonly tag: string) { super(); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  append(...nodes: Array<MiniDomNode | string>) {
    for (const node of nodes) {
      this.children.push(typeof node === 'string' ? Object.assign(new MiniDomNode('#text'), { text: node }) : node);
    }
  }
  replaceChildren(...nodes: Array<MiniDomNode | string>) {
    this.children = [];
    this.append(...nodes);
  }
  get textContent(): string {
    return this.tag === '#text' ? this.text : (this.text || this.children.map((c) => c.textContent).join(''));
  }
  set textContent(value: string) {
    this.text = value;
    this.children = [];
  }
  matches(selector: string): boolean {
    if (selector.startsWith('.')) return selector.slice(1).split('.').every((part) => this.classList.contains(part));
    return this.tag === selector;
  }
  querySelectorAll(selector: string): MiniDomNode[] {
    return this.children.flatMap((child) => [
      ...(selector.split(',').some((part) => child.matches(part.trim())) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

function setupSwHarness(
  version: string,
  shellAssets: string[],
  fetchHandler: (url: string, init?: RequestInit) => Promise<Response>,
) {
  const swSource = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
    .replace("'__MINGYU_SW_VERSION__'", JSON.stringify(version))
    .replace("'__MINGYU_PRECACHE_ASSETS__'", JSON.stringify(shellAssets));
  const buckets = new Map<string, Map<string, Response>>();
  const ensureBucket = (name: string) => {
    let map = buckets.get(name);
    if (!map) {
      map = new Map();
      buckets.set(name, map);
    }
    return map;
  };
  const cacheStorage = {
    async keys() { return [...buckets.keys()]; },
    async delete(name: string) { return buckets.delete(name); },
    async open(name: string) {
      const map = ensureBucket(name);
      return {
        async match(req: RequestInfo | URL) {
          const key = typeof req === 'string' ? req : req instanceof URL ? req.pathname : new URL(req.url, 'https://local').pathname;
          return map.get(key)?.clone();
        },
        async put(req: RequestInfo | URL, res: Response) {
          const key = typeof req === 'string' ? req : req instanceof URL ? req.pathname : new URL(req.url, 'https://local').pathname;
          map.set(key, res.clone());
        },
      };
    },
  } as unknown as CacheStorage;

  const listeners = new Map<string, (event: unknown) => void>();
  runInNewContext(swSource, {
    Response,
    URL,
    setTimeout,
    clearTimeout,
    fetch: fetchHandler,
    caches: cacheStorage,
    self: {
      location: { origin: 'https://local' },
      addEventListener: (event: string, handler: (event: unknown) => void) => listeners.set(event, handler),
    },
  });
  const controller = {
    postMessage(data: unknown, ports: MessagePort[]) {
      listeners.get('message')!({
        data,
        ports,
        waitUntil: (promise: Promise<unknown>) => void promise,
      });
    },
  } as unknown as ServiceWorker;
  return { buckets, ensureBucket, cacheStorage, controller };
}

test('R31-1: prepareOfflinePack 在 shell 图标（如 pwa-maskable-512x512.png）缺失时自动补齐并就绪，校验失败则保持暂停', async (t) => {
  const version = 'abcd9876';
  const shellAssets = ['/assets/index-test.js', '/assets/index-test.css'];
  const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 4 }));
  const fetchedUrls: string[] = [];
  let failMaskable = false;

  const { ensureBucket, cacheStorage, controller } = setupSwHarness(
    version,
    shellAssets,
    async (url, init) => {
      fetchedUrls.push(`${url}:${init?.cache ?? ''}:${init?.redirect ?? ''}`);
      if (url === '/pwa-maskable-512x512.png' && failMaskable) {
        return new Response('<html>not found</html>', { headers: { 'content-type': 'text/html' } });
      }
      if (url.endsWith('.png')) return new Response('png', { headers: { 'content-type': 'image/png' } });
      if (url.endsWith('.js')) return new Response('js', { headers: { 'content-type': 'text/javascript' } });
      if (url.endsWith('.css')) return new Response('css', { headers: { 'content-type': 'text/css' } });
      if (url === '/manifest.webmanifest') return new Response('{}', { headers: { 'content-type': 'application/manifest+json' } });
      return new Response('', { status: 404 });
    },
  );

  const staticBucket = ensureBucket(`mingyu-v2-static-${version}`);
  staticBucket.set('/index.html', new Response(
    `<div id="v2-workspace-root"></div><script type="module" src="${shellAssets[0]}"></script>`,
    { headers: { 'content-type': 'text/html' } },
  ));
  staticBucket.set('/manifest.webmanifest', new Response('{}', { headers: { 'content-type': 'application/manifest+json' } }));
  staticBucket.set('/theme-init.js', new Response('init', { headers: { 'content-type': 'text/javascript' } }));
  for (const icon of ['favicon', 'apple-touch-icon', 'pwa-192x192', 'pwa-512x512', 'pwa-maskable-192x192']) {
    staticBucket.set(`/${icon}.png`, new Response('png', { headers: { 'content-type': 'image/png' } }));
  }
  // Pre-seed runtime + data caches so all coreAssets are already present while /pwa-maskable-512x512.png is missing.
  const runtimeBucket = ensureBucket(`mingyu-v2-runtime-${version}`);
  runtimeBucket.set(shellAssets[0]!, new Response('js', { headers: { 'content-type': 'text/javascript' } }));
  runtimeBucket.set(shellAssets[1]!, new Response('css', { headers: { 'content-type': 'text/css' } }));
  const dataBucket = ensureBucket('mingyu-v2-data-v1');
  for (const back of OFFLINE_CARD_BACKS) {
    dataBucket.set(back, new Response('webp', { headers: { 'content-type': 'image/webp' } }));
  }

  const service = { controller };
  assert.equal(await hasControlledOfflineShell(version, service), false);
  assert.equal(fetchedUrls.length, 0);

  const storage = memoryStorage();
  setGlobal(t, 'window', { caches: cacheStorage });
  setGlobal(t, 'caches', cacheStorage);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'navigator', { onLine: true, serviceWorker: service });
  setGlobal(t, 'fetch', async (url: string) => {
    if (url === '/pwa-offline-manifest.json') {
      return Response.json({ version, shellAssets, coreAssets, characterAssets: [] });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  // Fail repair when network serves invalid HTML for the missing PNG: stays paused and does not cache invalid HTML.
  failMaskable = true;
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'paused');
  assert.equal(staticBucket.has('/pwa-maskable-512x512.png'), false);

  // Repair succeeds when valid PNG is returned: refills only the missing asset and transitions to ready.
  fetchedUrls.length = 0;
  failMaskable = false;
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(storage.getItem('mingyu.pwa.offlineReadyVersion'), version);
  assert.deepEqual(fetchedUrls, ['/pwa-maskable-512x512.png:reload:error']);
  assert.equal(await hasControlledOfflineShell(version, service), true);

  await clearOfflinePackCache();
});

test('R31-2: 七政看板对含 completedAge/minorLimitBasis 的新版显示「生日小限」，对旧版立春快照显示「立春年支对照」', async (t) => {
  class MiniBtn extends MiniDomNode {}
  const makeEl = (tag: string) => (tag === 'button' ? new MiniBtn(tag) : new MiniDomNode(tag));
  setGlobal(t, 'document', {
    createElement: makeEl,
    createElementNS: (_ns: string, tag: string) => makeEl(tag),
    createTextNode: (text: string) => Object.assign(makeEl('#text'), { text }),
    querySelector: () => null,
    head: { append: () => {} },
  });
  setGlobal(t, 'HTMLButtonElement', MiniBtn);
  setGlobal(t, 'requestAnimationFrame', (cb: () => void) => { cb(); return 1; });

  const modern = await calculate('qizheng', {
    question: '事业运势如何',
    birth: { year: 1995, month: 6, day: 15, hour: 10, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    gender: 'female',
    flow: { kind: 'instant', at: '2026-06-15T12:00:00+08:00' },
  });
  const modernHost = new MiniDomNode('div');
  assert.equal(renderQizhengBoard(modernHost as unknown as HTMLElement, 'qizheng', modern.data), true);
  const modernDetail = modernHost.querySelector('.bazi-fortune-detail')?.textContent ?? '';
  assert.match(modernDetail, /生日小限/);

  const preUpgrade = JSON.parse(JSON.stringify(modern.data)) as {
    timeLords: {
      minorLimitBasis?: unknown;
      lichunMinorLimit?: { palace: string; signBranch: string };
      annualGanZhi?: unknown;
      currentMinorLimit?: Record<string, unknown>;
    };
  };
  const savedBranch = preUpgrade.timeLords.lichunMinorLimit?.signBranch;
  if (preUpgrade.timeLords.lichunMinorLimit && preUpgrade.timeLords.currentMinorLimit) {
    preUpgrade.timeLords.currentMinorLimit = { ...preUpgrade.timeLords.lichunMinorLimit };
  }
  delete preUpgrade.timeLords.minorLimitBasis;
  delete preUpgrade.timeLords.lichunMinorLimit;
  delete preUpgrade.timeLords.annualGanZhi;
  if (preUpgrade.timeLords.currentMinorLimit) {
    delete preUpgrade.timeLords.currentMinorLimit.completedAge;
  }

  const legacyHost = new MiniDomNode('div');
  assert.equal(renderQizhengBoard(legacyHost as unknown as HTMLElement, 'qizheng', preUpgrade), true);
  const legacyDetail = legacyHost.querySelector('.bazi-fortune-detail')?.textContent ?? '';
  assert.match(legacyDetail, /立春年支对照/);
  assert.doesNotMatch(legacyDetail, /生日小限/);
  if (savedBranch) assert.ok(legacyDetail.includes(`立春年支对照${savedBranch}`));
});
