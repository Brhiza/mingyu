import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const VERSION = 'ab12cd34';
const ORIGIN = 'https://mingyu.example';
const SHELL = `mingyu-v2-static-${VERSION}`;
const PACK = `mingyu-v2-runtime-${VERSION}`;
const MEDIA = `mingyu-v2-media-${VERSION}`;
const MANIFEST = '/pwa-offline-manifest.json';
const ENTRY = '/assets/index-unit.js';
const STYLE = '/assets/index-unit.css';
const HTML = `<!doctype html><script type="module" src="${ENTRY}"></script>`;
const DATA = `/static-data/${'a'.repeat(64)}/yilin.json`;
const QIZHENG = `/qizheng-period-data/${'b'.repeat(64)}/shard-2025-2049.json`;
const REVISION_HEADER = 'x-mingyu-qizheng-cache-revision';
const ICON = '/pwa-maskable-512x512.png';

function asset(body: string | Uint8Array, type: string, status = 200) {
  return new Response(body, { status, headers: { 'content-type': type } });
}

function shellResponse(url: string) {
  if (url === MANIFEST) return asset(JSON.stringify({ version: VERSION, shellAssets: [ENTRY, STYLE] }), 'application/json');
  if (url === '/') return asset(HTML, 'text/html');
  if (url.endsWith('.js')) return asset('export {};', 'text/javascript');
  if (url.endsWith('.css')) return asset('body {}', 'text/css');
  if (url.endsWith('.webmanifest')) return asset('{}', 'application/manifest+json');
  if (url.endsWith('.png')) return asset(new Uint8Array([137, 80, 78, 71]), 'image/png');
  return asset('missing', 'text/plain', 404);
}

const workerCode = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
  .replace('__MINGYU_SW_VERSION__', VERSION);

function startWorker(
  network: (url: string, init?: RequestInit) => Response | Promise<Response> = shellResponse,
  options: { clients?: Array<{ id: string }> } = {},
) {
  const buckets = new Map<string, Map<string, Response>>();
  const listeners = new Map<string, (event: any) => void>();
  const requests: string[] = [];
  const lifecycle = { claims: 0, skips: 0 };
  const cacheKey = (request: string | Request) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  const bucket = (name: string) => {
    let entries = buckets.get(name);
    if (!entries) {
      entries = new Map();
      buckets.set(name, entries);
    }
    return entries;
  };
  runInNewContext(workerCode, {
    self: {
      location: { origin: ORIGIN },
      addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
      clients: {
        claim: async () => { lifecycle.claims++; },
        matchAll: async () => options.clients ?? [],
      },
      skipWaiting: async () => { lifecycle.skips++; },
    },
    caches: {
      keys: async () => [...buckets.keys()],
      delete: async (name: string) => buckets.delete(name),
      match: async (request: string | Request, { cacheName }: { cacheName: string }) =>
        buckets.get(cacheName)?.get(cacheKey(request))?.clone(),
      open: async (name: string) => {
        const entries = bucket(name);
        return {
          match: async (request: string | Request) => entries.get(cacheKey(request))?.clone(),
          put: async (request: string | Request, response: Response) => { entries.set(cacheKey(request), response); },
          delete: async (request: string | Request) => entries.delete(cacheKey(request)),
          keys: async () => Array.from(entries.keys(), (url) => ({ url })),
        };
      },
    },
    fetch: async (request: string | Request, init?: RequestInit) => {
      const url = typeof request === 'string' ? request : new URL(request.url).pathname;
      requests.push(url);
      return network(url, init);
    },
    AbortController, Headers, Response, URL, crypto, setTimeout, clearTimeout, console,
  }, { filename: 'sw.js' });

  async function dispatch(name: string, event: object = {}) {
    const pending: Promise<unknown>[] = [];
    listeners.get(name)!({ ...event, waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  }
  return {
    buckets, lifecycle, requests, dispatch,
    async checkShell() {
      let reply: { version: string; shell: boolean } | undefined;
      await dispatch('message', {
        data: { type: 'CHECK_OFFLINE_SHELL' },
        ports: [{ postMessage: (value: typeof reply) => { reply = value; } }],
      });
      assert.equal(reply?.version, VERSION);
      return reply?.shell;
    },
    fetch(path: string, options: { mode?: string; method?: string; cache?: string; destination?: string } = {}) {
      let response: Promise<Response> | undefined;
      listeners.get('fetch')!({
        request: { url: cacheKey(path), method: 'GET', ...options },
        respondWith: (value: Promise<Response>) => { response = value; },
      });
      return response;
    },
    put(name: string, path: string, response: Response) { bucket(name).set(cacheKey(path), response); },
    get(name: string, path: string) { return buckets.get(name)?.get(cacheKey(path))?.clone(); },
    remove(name: string, path: string) { return buckets.get(name)?.delete(cacheKey(path)); },
  };
}

test('install publishes a complete versioned shell and requires an explicit activation request', async () => {
  const sw = startWorker();
  assert.equal(await sw.checkShell(), false);
  await sw.dispatch('install');
  assert.equal(await sw.checkShell(), true);
  assert.equal(await sw.get(SHELL, '/index.html')?.text(), HTML);
  assert.equal(sw.lifecycle.skips, 0);
  await sw.dispatch('message', { data: { type: 'OTHER' } });
  assert.equal(sw.lifecycle.skips, 0);
  await sw.dispatch('message', { data: { type: 'SKIP_WAITING' } });
  assert.equal(sw.lifecycle.skips, 1);

  sw.remove(SHELL, ICON);
  assert.equal(await sw.checkShell(), false);
  sw.put(SHELL, ICON, asset('html fallback', 'text/html'));
  assert.equal(await sw.checkShell(), false);
});

test('install rejects incomplete, mismatched, empty, and wrong-MIME application shells', async () => {
  for (const [path, response, expected] of [
    [ICON, asset('missing', 'text/plain', 404), /Missing offline shell asset/],
    [STYLE, asset(HTML, 'text/html'), /Missing offline shell asset/],
    [ENTRY, asset('', 'text/javascript'), /Missing offline shell asset/],
    ['/', asset('<script src="/assets/index-other.js"></script>', 'text/html'), /does not match/],
    [MANIFEST, asset(JSON.stringify({ version: 'differed', shellAssets: [ENTRY, STYLE] }), 'application/json'), /does not match/],
  ] as const) {
    const sw = startWorker((url) => url === path ? response.clone() : shellResponse(url));
    await assert.rejects(sw.dispatch('install'), expected);
    assert.equal(sw.get(SHELL, MANIFEST), undefined);
    assert.equal(await sw.checkShell(), false);
  }
});

test('activation removes obsolete build caches when idle and keeps prior asset caches for open tabs', async () => {
  const sw = startWorker();
  await sw.dispatch('install');
  for (const name of [PACK, MEDIA, 'mingyu-v2-static-old', 'mingyu-v2-runtime-old', 'mingyu-v2-data-v1', 'external-cache', 'mingyu-remote-assets-v1']) {
    sw.put(name, DATA, asset('{}', 'application/json'));
  }
  await sw.dispatch('activate');
  assert.equal(sw.lifecycle.claims, 1);
  assert.deepEqual([...sw.buckets.keys()].sort(), [SHELL, PACK, MEDIA, 'external-cache', 'mingyu-remote-assets-v1'].sort());
  assert.equal(await sw.checkShell(), true);

  const liveSw = startWorker(() => {
    throw new Error('offline');
  }, { clients: [{ id: 'tab-old' }] });
  liveSw.put(SHELL, MANIFEST, asset(JSON.stringify({ version: VERSION, shellAssets: [ENTRY, STYLE] }), 'application/json'));
  liveSw.put('mingyu-v2-runtime-old', '/assets/bazi-old.js', asset('export const old = 1;', 'text/javascript'));
  liveSw.put('mingyu-v2-static-old', '/assets/index-old.js', asset('export {};', 'text/javascript'));
  liveSw.put('mingyu-v2-media-old', '/cards/back.webp', asset(new Uint8Array([1]), 'image/webp'));
  await liveSw.dispatch('activate');
  assert.equal(liveSw.buckets.has('mingyu-v2-runtime-old'), true);
  assert.equal(liveSw.buckets.has('mingyu-v2-static-old'), true);
  assert.equal(liveSw.buckets.has('mingyu-v2-media-old'), false);
  assert.equal(await (await liveSw.fetch('/assets/bazi-old.js'))?.text(), 'export const old = 1;');

  const pruneResult = await new Promise<{ removed?: number }>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close();
      channel.port2.close();
      resolve(data as { removed?: number });
    };
    void liveSw.dispatch('message', { data: { type: 'PRUNE_OBSOLETE_CACHES' }, ports: [channel.port2] });
  });
  assert.equal(pruneResult.removed, 2);
  assert.equal(liveSw.buckets.has('mingyu-v2-runtime-old'), false);
  assert.equal(liveSw.buckets.has('mingyu-v2-static-old'), false);
  assert.equal(liveSw.buckets.has(SHELL), true);
});

test('offline navigation and manifest use the installed shell while API, MCP, and downloads bypass caching', async () => {
  let mode: 'online' | 'offline' | 'unavailable' | 'wrong-type' = 'online';
  const sw = startWorker((url) => {
    if (mode === 'offline') throw Error('offline');
    if (mode === 'unavailable') return asset('unavailable', 'text/plain', 503);
    if (mode === 'wrong-type') return asset('{"wrong":true}', 'application/json');
    return shellResponse(url);
  });
  await sw.dispatch('install');
  for (const state of ['offline', 'unavailable', 'wrong-type'] as const) {
    mode = state;
    assert.equal(await (await sw.fetch('/chart', { mode: 'navigate' }))?.text(), HTML);
  }
  mode = 'offline';
  assert.equal((await (await sw.fetch(MANIFEST))?.json()).version, VERSION);
  assert.equal(await (await sw.fetch(ENTRY))?.text(), 'export {};');
  for (const path of ['/api/health', '/api-docs', '/api-docs.md', '/openapi.json', '/mcp?mode=router', '/downloads/mingyu.mjs']) {
    assert.equal(sw.fetch(path, { mode: 'navigate' }), undefined, path);
  }
  assert.equal(sw.fetch('/chart', { method: 'POST' }), undefined);
  assert.equal(sw.fetch('https://other.example/assets/index-unit.js'), undefined);
  sw.remove(SHELL, '/index.html');
  const fallback = await sw.fetch('/chart', { mode: 'navigate' });
  assert.equal(fallback?.status, 503);
  assert.match(await fallback!.text(), /当前离线/);
});

test('versioned data and media keep correct MIME responses and bypass the cache on reload and no-store', async () => {
  let body = '{"version":1}';
  let mime = 'application/json';
  const sw = startWorker((url, init) => {
    if (url === DATA) {
      if (init) assert.equal(init.cache, 'no-store');
      return asset(body, mime);
    }
    return asset('image', 'image/webp');
  });
  assert.deepEqual(await (await sw.fetch(DATA))?.json(), { version: 1 });
  mime = 'text/html';
  body = HTML;
  assert.deepEqual(await (await sw.fetch(DATA))?.json(), { version: 1 });
  assert.equal(await (await sw.fetch(DATA, { cache: 'reload' }))?.text(), HTML);
  assert.deepEqual(await sw.get(PACK, DATA)?.json(), { version: 1 });
  mime = 'application/json';
  body = '{"version":2}';
  assert.deepEqual(await (await sw.fetch(DATA, { cache: 'no-store' }))?.json(), { version: 2 });
  assert.deepEqual(await sw.get(PACK, DATA)?.json(), { version: 1 });
  assert.deepEqual(await (await sw.fetch(DATA, { cache: 'reload' }))?.json(), { version: 2 });
  assert.deepEqual(await sw.get(PACK, DATA)?.json(), { version: 2 });

  const cardBack = '/cards/lenormand/back.webp';
  sw.put(PACK, cardBack, asset('preloaded card back', 'image/webp'));
  assert.equal(await (await sw.fetch(cardBack))?.text(), 'preloaded card back');
  for (let index = 0; index <= 256; index++) await sw.fetch(`/cards/tarot/${index}.webp`);
  assert.equal(sw.buckets.get(MEDIA)?.size, 256);
  assert.equal(sw.get(MEDIA, '/cards/tarot/0.webp'), undefined);
  assert.equal(await sw.get(PACK, cardBack)?.text(), 'preloaded card back');
});

test('Qizheng eviction removes only the reported cache revision', async () => {
  const sw = startWorker(() => asset('{"valid":"shard"}', 'application/json'));
  const first = await sw.fetch(QIZHENG);
  const second = await sw.fetch(QIZHENG, { cache: 'reload' });
  const old = first?.headers.get(REVISION_HEADER);
  const current = second?.headers.get(REVISION_HEADER);
  assert.ok(old && current);
  assert.notEqual(current, old);
  const evict = (revision: string, version: string, digest?: string) => sw.dispatch('message', {
    data: { type: 'MINGYU_EVICT_QIZHENG_SHARD', url: QIZHENG, version, revision, digest },
  });
  await evict(old, 'b'.repeat(64));
  await evict(current, 'a'.repeat(64));
  await evict(current, 'b'.repeat(64), '0'.repeat(64));
  assert.equal(sw.get(PACK, QIZHENG)?.headers.get(REVISION_HEADER), current);
  await evict(current, 'b'.repeat(64));
  assert.equal(sw.get(PACK, QIZHENG), undefined);
});

test('the image proxy rejects invalid URLs and verifies downloaded and cached bytes', async () => {
  const { createHash } = await import('node:crypto');
  const body = 'test webp bytes';
  const hash = createHash('sha256').update(body).digest('hex');
  const source = `https://assets.example/divination-themes/jade/logo.webp?asset=${hash}`;
  const proxy = (url: string) => '/_mingyu/remote-image?src=' + encodeURIComponent(url);
  let delivered = 'forged bytes';
  const sw = startWorker((url, init) => {
    assert.equal(url, source);
    assert.equal(init?.mode, 'cors');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.referrerPolicy, 'no-referrer');
    return asset(delivered, 'image/webp');
  });
  const image = { destination: 'image' };
  const bucket = 'mingyu-remote-images-v1';
  const forged = asset('poisoned cache', 'image/webp');
  forged.headers.set('x-mingyu-verified', 'true');
  sw.put(bucket, source, forged);
  assert.equal((await sw.fetch(proxy(source)))?.status, 404);
  for (const url of [source.replace('https:', 'http:'), source + '&extra=1', source.replace('logo.webp', 'secret.webp'), source.replace('assets.example', 'user@assets.example')]) {
    assert.equal((await sw.fetch(proxy(url), image))?.status, 404);
  }
  assert.deepEqual(sw.requests, []);
  assert.equal((await sw.fetch(proxy(source), image))?.status, 404);
  delivered = body;
  assert.equal(await (await sw.fetch(proxy(source), image))?.text(), body);
  delivered = 'wrong network bytes';
  assert.equal(await (await sw.fetch(proxy(source), image))?.text(), body);
  assert.equal(sw.requests.length, 2);
});

test('skin eviction aborts only matching in-flight image requests and preserves the other skin', async () => {
  const { createHash } = await import('node:crypto');
  const body = 'test webp bytes';
  const hash = createHash('sha256').update(body).digest('hex');
  const sources = ['jade', 'amber'].map((name) => `https://assets.example/divination-themes/${name}/logo.webp?asset=${hash}`);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const seen = new Map<string, AbortSignal>();
  const sw = startWorker(async (url, init) => {
    assert.ok(init?.signal);
    seen.set(url, init.signal);
    if (seen.size === 2) started.resolve();
    await release.promise;
    return asset(body, 'image/webp');
  });
  const pending = sources.map((src) => sw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(src), { destination: 'image' }));
  await started.promise;
  let acknowledged = false;
  await sw.dispatch('message', {
    data: { type: 'MINGYU_EVICT_REMOTE_IMAGES', prefix: '/divination-themes/jade/' },
    ports: [{ postMessage: (saved: boolean) => { acknowledged = saved; } }],
  });
  assert.equal(acknowledged, true);
  assert.equal(seen.get(sources[0])?.aborted, true);
  assert.equal(seen.get(sources[1])?.aborted, false);
  release.resolve();
  assert.deepEqual((await Promise.all(pending)).map((response) => response?.status), [404, 200]);
  assert.equal(sw.get('mingyu-remote-images-v1', sources[0]), undefined);
  assert.equal(await sw.get('mingyu-remote-images-v1', sources[1])?.text(), body);
});

test('remote image cache eviction is bounded and does not trim explicitly downloaded theme packs', async () => {
  const { createHash } = await import('node:crypto');
  const bytes = 'test webp bytes';
  const hash = createHash('sha256').update(bytes).digest('hex');
  const sw = startWorker(() => asset(bytes, 'image/webp'));
  const pack = 'mingyu-remote-assets-v1';
  const runtime = 'mingyu-remote-images-v1';
  const sources = Array.from({ length: 266 }, (_, index) =>
    `https://assets.example/divination-themes/jade/cards/tarot/${index}.webp?asset=${hash}`);
  for (const source of sources.slice(0, -1)) {
    sw.put(pack, source, asset(bytes, 'image/webp'));
    sw.put(runtime, source, asset(bytes, 'image/webp'));
  }
  const latest = sources.at(-1)!;
  const downloaded = await sw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(latest), { destination: 'image' });
  assert.equal(downloaded?.status, 200);
  assert.equal(sw.buckets.get(pack)?.size, 265);
  assert.equal(sw.buckets.get(runtime)?.size, 256);
});
