const VERSION = '__MINGYU_SW_VERSION__';
const SHELL_CACHE = `mingyu-v2-static-${VERSION}`;
const PACK_CACHE = `mingyu-v2-runtime-${VERSION}`;
const MEDIA_CACHE = `mingyu-v2-media-${VERSION}`;
const REMOTE_IMAGE_CACHE = 'mingyu-remote-images-v1';
const REMOTE_ASSET_CACHE = 'mingyu-remote-assets-v1';
const MANIFEST_URL = '/pwa-offline-manifest.json';
const INDEX_URL = '/index.html';
// Only sweep caches present at activation. A waiting worker can already own newer caches.
const RETAINED_BUILDS = '/_mingyu/retained-builds';
const SHELL_FILES = [
  '/theme-init.js', '/manifest.webmanifest', '/favicon.png', '/apple-touch-icon.png',
  '/pwa-192x192.png', '/pwa-512x512.png', '/pwa-maskable-192x192.png', '/pwa-maskable-512x512.png',
];
const SHELL_ASSET = /^\/assets\/[\w.-]+\.(?:m?js|css)$/;
const VERSIONED_DATA = /^\/(?:character-data|asteroid-data|qizheng-period-data|static-data)\/[a-f0-9]{64}\/[a-z0-9-]+\.json$/;
const QIZHENG_SHARD = /^\/qizheng-period-data\/([a-f0-9]{64})\/shard-\d{4}-\d{4}\.json$/;
const QIZHENG_REVISION = 'x-mingyu-qizheng-cache-revision';

function cancelBody(response) {
  try {
    const body = response?.body;
    if (body && !body.locked && typeof body.cancel === 'function') {
      void Promise.resolve(body.cancel()).catch(() => undefined);
    }
  } catch {
    // Ignore already-consumed or test mock response bodies.
  }
}

function validAsset(path, response) {
  const type = response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (response?.status !== 200 || !response.body || !type) return false;
  if (path === INDEX_URL) return type === 'text/html';
  if (path.endsWith('.json')) return type === 'application/json';
  if (/\.m?js$/.test(path)) return /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(type);
  if (path.endsWith('.css')) return type === 'text/css';
  if (/\.(?:ico|png|webp|jpe?g|avif|svg)$/.test(path)) return type.startsWith('image/');
  return !['text/html', 'application/xhtml+xml'].includes(type);
}

async function validShellAsset(path, response, manifest) {
  if (!validAsset(path, response)) return false;
  if (path === INDEX_URL) {
    const html = await response.clone().text();
    const entry = html.match(/<script\b[^>]*\ssrc=["'](\/assets\/index-[\w-]+\.m?js)["']/i)?.[1];
    const style = html.match(/<link\b[^>]*\shref=["'](\/assets\/index-[\w-]+\.css)["']/i)?.[1];
    return manifest.shellAssets.includes(entry) && manifest.shellAssets.includes(style);
  }
  return (await response.clone().arrayBuffer()).byteLength > 0;
}

async function readManifest(response) {
  if (!validAsset(MANIFEST_URL, response)) {
    cancelBody(response);
    throw new Error('Missing offline manifest');
  }
  const manifest = await response.json();
  const { shellAssets } = manifest;
  if (manifest.version !== VERSION || !Array.isArray(shellAssets) || new Set(shellAssets).size !== shellAssets.length ||
      !shellAssets.every((url) => typeof url === 'string' && SHELL_ASSET.test(url)) ||
      !shellAssets.some((url) => /^\/assets\/index-[\w-]+\.m?js$/.test(url)) ||
      !shellAssets.some((url) => /^\/assets\/index-[\w-]+\.css$/.test(url))) {
    throw new Error('Offline manifest does not match the service worker');
  }
  return manifest;
}

self.addEventListener('install', (event) => event.waitUntil((async () => {
  const options = { cache: 'reload', redirect: 'error' };
  const response = await fetch(MANIFEST_URL, options);
  let cacheOpened = false;
  try {
    const manifest = await readManifest(response.clone());
    const cache = await caches.open(SHELL_CACHE);
    cacheOpened = true;
    const files = [INDEX_URL, ...SHELL_FILES, ...new Set(manifest.shellAssets)];
    await Promise.all(files.map(async (path) => {
      const asset = await fetch(path === INDEX_URL ? '/' : path, options);
      try {
        if (!await validShellAsset(path, asset, manifest)) {
          if (path === INDEX_URL) throw new Error('Offline manifest does not match the application shell');
          throw new Error(`Missing offline shell asset: ${path}`);
        }
        // Drain each body before waiting for peers. Browsers can throttle outstanding install fetches.
        await cache.put(path, asset);
      } catch (error) {
        cancelBody(asset);
        throw error;
      }
    }));
    // Publish the manifest only after all writes succeed.
    await cache.put(MANIFEST_URL, response);
  } catch (error) {
    cancelBody(response);
    if (cacheOpened) await caches.delete(SHELL_CACHE);
    throw error;
  }
})()));

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const clients = (await self.clients.matchAll?.({ type: 'window', includeUncontrolled: true })) ?? [];
  const current = [SHELL_CACHE, PACK_CACHE, MEDIA_CACHE];
  const retained = [];
  const obsolete = (await caches.keys()).filter((key) => {
    if (!key.startsWith('mingyu-v2-') || current.includes(key)) return false;
    // Preserve prior static/runtime/media caches while older tabs remain open so lazy chunks and artwork stay resolvable.
    if (clients.length > 0 && (key.startsWith('mingyu-v2-static-') || key.startsWith('mingyu-v2-runtime-') || key.startsWith('mingyu-v2-media-'))) {
      retained.push(key);
      return false;
    }
    return true;
  });
  if (retained.length) {
    const record = { retained, clientIds: clients.map(client => client.id) };
    await (await caches.open(SHELL_CACHE)).put(RETAINED_BUILDS, new Response(JSON.stringify(record)))
      .catch(error => console.warn('[pwa] Deferring cache cleanup', error));
  }
  await Promise.all(obsolete.map((key) => caches.delete(key)));
  await self.clients.claim();
})()));

async function readOfflineShellStatus() {
  const cache = await caches.open(SHELL_CACHE);
  const manifest = await readManifest(await cache.match(MANIFEST_URL));
  const files = [INDEX_URL, ...SHELL_FILES, ...manifest.shellAssets];
  const shell = (await Promise.all(files.map(async (path) => {
    const cached = await cache.match(path);
    try {
      return await validShellAsset(path, cached, manifest);
    } finally {
      cancelBody(cached);
    }
  }))).every(Boolean);
  return { version: VERSION, shell, shellAssets: manifest.shellAssets };
}

async function networkFirst(request, fallback, timeout = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response.status < 500 && (response.status >= 400 || validAsset(fallback, response))) return response;
    cancelBody(response);
  } catch {
    // A failed or slow connection falls back to the installed shell.
  } finally {
    clearTimeout(timer);
  }
  try {
    const hit = await (await caches.open(SHELL_CACHE)).match(fallback);
    if (validAsset(fallback, hit)) return hit;
    cancelBody(hit);
  } catch (error) {
    console.warn('[pwa] Offline shell read failed', error);
  }
  return new Response('当前离线，资源暂不可用。', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

async function trimMedia(cache, maxEntries = 256) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - maxEntries)).map((key) => cache.delete(key)));
}

async function cacheFirst(request, path, bucket) {
  const isData = VERSIONED_DATA.test(path);
  if (request.cache === 'no-store') return fetch(request);
  let cache;
  try {
    cache = await caches.open(bucket);
    if (request.cache !== 'reload') {
      const precached = bucket === MEDIA_CACHE ? await caches.match(request, { cacheName: PACK_CACHE })
        : path.startsWith('/assets/') ? await caches.match(request, { cacheName: SHELL_CACHE }) : undefined;
      if (validAsset(path, precached)) return precached;
      cancelBody(precached);
      const hit = await cache.match(request);
      if (validAsset(path, hit)) return hit;
      cancelBody(hit);
      if (isData || path.startsWith('/assets/')) {
        // Only reuse immutable URLs from builds retained at activation, never a waiting build.
        const record = await caches.match(RETAINED_BUILDS, { cacheName: SHELL_CACHE });
        const data = record ? await record.json() : undefined;
        const retained = Array.isArray(data?.retained) ? data.retained : [];
        for (const name of retained) {
          const prior = await caches.match(request, { cacheName: name });
          if (validAsset(path, prior)) return prior;
          cancelBody(prior);
        }
      }
    }
  } catch (error) {
    console.warn('[pwa] Cache read failed', error);
  }
  let response = await fetch(request, isData ? { cache: 'no-store' } : undefined);
  if (cache && validAsset(path, response)) {
    try {
      if (QIZHENG_SHARD.test(path)) {
        const headers = new Headers(response.headers);
        headers.set(QIZHENG_REVISION, crypto.randomUUID());
        response = new Response(response.body, { status: response.status, headers });
      }
      await cache.put(request, response.clone());
      if (bucket === MEDIA_CACHE) await trimMedia(cache, 256);
    } catch (error) {
      console.warn('[pwa] Cache write failed', error);
    }
  }
  return response;
}

async function evictQizheng({ url, version, revision, digest }) {
  if (typeof url !== 'string' || typeof version !== 'string' || !version || QIZHENG_SHARD.exec(url)?.[1] !== version) return;
  const cache = await caches.open(PACK_CACHE);
  const hit = await cache.match(url);
  if (!hit) return;
  const cachedRevision = hit.headers.get(QIZHENG_REVISION);
  if (revision ? cachedRevision !== revision : cachedRevision) {
    cancelBody(hit);
    return;
  }
  if (digest && await sha256(await hit.arrayBuffer()) !== digest) return;
  if (!digest) cancelBody(hit);
  await cache.delete(url);
}

async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const remoteOperations = new Set();
const remotePrefix = /^\/divination-themes\/[a-z0-9-]+\//;
const remoteFile = /^\/divination-themes\/[a-z0-9-]+\/(?:logo|banner|(?:cards\/(?:[a-z0-9-]+\/)*|fortune-status\/|xiaoliuren\/)[a-z0-9-]+)\.webp$/;
const notFound = () => new Response(null, { status: 404 });

async function readRemoteImage(response, hash) {
  if (response?.status !== 200 || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'image/webp') {
    cancelBody(response);
    return;
  }
  const bytes = await response.arrayBuffer();
  if ((await sha256(bytes)).startsWith(hash)) {
    return new Response(bytes, { headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' } });
  }
}

async function remoteImage(proxyUrl) {
  let operation;
  try {
    const source = new URL(proxyUrl.searchParams.get('src') ?? '');
    const hash = source.searchParams.get('asset');
    if (source.protocol !== 'https:' || source.username || source.password || source.hash ||
        !/^(?:[a-f0-9]{20}|[a-f0-9]{64})$/.test(hash ?? '') || source.search !== `?asset=${hash}` ||
        !remoteFile.test(source.pathname)) return notFound();
    operation = { prefix: remotePrefix.exec(source.pathname)[0], controller: new AbortController() };
    remoteOperations.add(operation);
    const { signal } = operation.controller;
    let cache;
    try {
      cache = await caches.open(REMOTE_IMAGE_CACHE);
      for (const bucket of [await caches.open(REMOTE_ASSET_CACHE), cache]) {
        const hit = await readRemoteImage(await bucket.match(source.href), hash);
        if (hit) return hit;
      }
    } catch (error) {
      console.warn('[pwa] Remote image cache read failed', error);
    }
    const response = await fetch(source.href, {
      signal, mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    if (signal.aborted) {
      cancelBody(response);
      return notFound();
    }
    const image = await readRemoteImage(response, hash);
    if (!image || signal.aborted) return notFound();
    if (cache) {
      operation.write = cache.put(source.href, image.clone()).then(() => trimMedia(cache, 128));
      await operation.write.catch((error) => console.warn('[pwa] Remote image cache write failed', error));
    }
    return image;
  } catch {
    return notFound();
  } finally {
    remoteOperations.delete(operation);
  }
}

async function pruneObsoleteAssetCaches() {
  const shell = await caches.open(SHELL_CACHE);
  const record = await shell.match(RETAINED_BUILDS);
  if (!record) return 0;
  const { retained, clientIds } = await record.json();
  if (!Array.isArray(retained) || !Array.isArray(clientIds)) return 0;
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (clients.some(client => clientIds.includes(client.id))) return 0;
  const removed = await Promise.all(retained.map(key => caches.delete(key)));
  await shell.delete(RETAINED_BUILDS);
  return removed.filter(Boolean).length;
}

self.addEventListener('message', (event) => {
  const { data, ports } = event;
  if (data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (data?.type === 'PRUNE_OBSOLETE_CACHES') {
    event.waitUntil(pruneObsoleteAssetCaches().catch(() => 0).then((removed) => ports?.[0]?.postMessage({ removed })));
  }
  if (data?.type === 'CHECK_OFFLINE_SHELL' && ports?.[0]) {
    event.waitUntil(readOfflineShellStatus()
      .catch(() => ({ version: VERSION, shell: false, shellAssets: [] }))
      .then((status) => ports[0].postMessage(status)));
  }
  if (data?.type === 'MINGYU_EVICT_QIZHENG_SHARD') event.waitUntil(evictQizheng(data));
  if (data?.type === 'MINGYU_EVICT_REMOTE_IMAGES' && ports?.[0] &&
      (data.prefix === '' || /^\/divination-themes\/[a-z0-9-]+\/$/.test(data.prefix))) {
    const writes = [];
    for (const operation of remoteOperations) {
      if (data.prefix && data.prefix !== operation.prefix) continue;
      operation.controller.abort();
      if (operation.write) writes.push(operation.write);
    }
    event.waitUntil(Promise.allSettled(writes).then(() => ports[0].postMessage(true)));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname, search } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (pathname === '/_mingyu/remote-image') {
    event.respondWith(request.destination === 'image' ? remoteImage(new URL(request.url)) : notFound());
    return;
  }
  if (/^\/(?:api(?:-docs(?:\.md)?)?|mcp|downloads)(?:\/|$)/.test(pathname) || pathname === '/openapi.json') return;
  if (pathname === MANIFEST_URL || SHELL_FILES.includes(pathname)) {
    event.respondWith(networkFirst(request, pathname));
  } else if (request.mode === 'navigate' && (pathname === INDEX_URL || !/\.[a-z0-9]+$/i.test(pathname))) {
    event.respondWith(networkFirst(request, INDEX_URL));
  } else if ((!search && VERSIONED_DATA.test(pathname)) || pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, pathname, PACK_CACHE));
  } else if (pathname.startsWith('/cards/') || pathname.startsWith('/divination-assets/')) {
    event.respondWith(cacheFirst(request, pathname, MEDIA_CACHE));
  }
});
