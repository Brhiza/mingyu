const RAW_VERSION = '__MINGYU_SW_VERSION__';
const RAW_PRECACHE = '__MINGYU_PRECACHE_ASSETS__';
const CACHE_VERSION = RAW_VERSION.startsWith('__') ? 'dev' : RAW_VERSION;
const PRECACHE_ASSETS = Array.isArray(RAW_PRECACHE) ? RAW_PRECACHE : [];

const STATIC_CACHE = `mingyu-v2-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `mingyu-v2-runtime-${CACHE_VERSION}`;
const NAVIGATION_CACHE = `mingyu-v2-nav-${CACHE_VERSION}`;
const DATA_CACHE = 'mingyu-v2-data-v1';
const ACTIVE_CACHES = new Set([STATIC_CACHE, RUNTIME_CACHE, NAVIGATION_CACHE, DATA_CACHE]);

const SHELL_CORE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-192x192.png',
  '/pwa-maskable-512x512.png',
];

const APP_SHELL = [...new Set([...SHELL_CORE_URLS, ...PRECACHE_ASSETS])];
const NAVIGATION_TIMEOUT_MS = 3000;

function isVersionedDataPath(pathname) {
  return (
    pathname.startsWith('/character-data/') ||
    pathname.startsWith('/asteroid-data/') ||
    pathname.startsWith('/static-data/')
  );
}

function isMediaDataPath(pathname) {
  return pathname.startsWith('/cards/') || pathname.startsWith('/divination-assets/');
}

function isBuildAssetPath(pathname) {
  return pathname.startsWith('/assets/');
}

function isHtmlResponse(response) {
  return Boolean(response && response.headers && response.headers.get('content-type')?.includes('text/html'));
}

function buildOfflineFallbackResponse() {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>当前离线</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
      font-family: system-ui, -apple-system, 'PingFang SC', sans-serif;
      background: #f7f4ee; color: #1c1917;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #111110; color: #f5f1ea; }
      .card { background: #191816; border-color: rgba(185,173,156,.18); }
    }
    .card {
      width: 100%; max-width: 360px; padding: 24px; border-radius: 16px;
      border: 1px solid rgba(120,108,92,.18); background: #fdfbf7; text-align: center;
    }
    h1 { margin: 0 0 8px; font-size: 17px; }
    p { margin: 0 0 18px; font-size: 13px; opacity: .76; line-height: 1.5; }
    button {
      height: 40px; padding: 0 20px; border: 0; border-radius: 10px;
      background: #9e2d20; color: #fff; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>当前处于离线状态</h1>
    <p>页面尚未完成离线缓存，连接网络后刷新即可继续使用。</p>
    <button type="button" onclick="location.reload()">重试</button>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.allSettled(APP_SHELL.map((url) => cache.add(url))),
      )
      .catch(() => undefined),
  );
});

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_VERSION });
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('mingyu-v2-') && !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/mcp' ||
    url.pathname.startsWith('/mcp/') ||
    url.pathname.startsWith('/downloads/') ||
    url.pathname.startsWith('/api-docs') ||
    url.pathname === '/pwa-offline-manifest.json'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, event));
    return;
  }

  if (isVersionedDataPath(url.pathname) || isMediaDataPath(url.pathname)) {
    event.respondWith(handleDataAsset(request, url.pathname, event));
    return;
  }

  if (
    isBuildAssetPath(url.pathname) ||
    request.destination === 'script' ||
    request.destination === 'style' ||
    request.destination === 'image' ||
    request.destination === 'font' ||
    request.destination === 'manifest' ||
    request.destination === 'worker'
  ) {
    event.respondWith(handleAppAsset(request, url.pathname, event));
  }
});

async function getCachedNavigationShell() {
  const navCache = await caches.open(NAVIGATION_CACHE).catch(() => null);
  const navCached = navCache ? await navCache.match('/index.html') : null;
  if (navCached) return navCached;
  const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
  if (!staticCache) return null;
  return (await staticCache.match('/index.html')) || (await staticCache.match('/'));
}

async function fetchAndCacheNavigation(request) {
  const response = await fetch(request);
  if (response && response.ok && isHtmlResponse(response)) {
    const cache = await caches.open(NAVIGATION_CACHE).catch(() => null);
    if (cache) await cache.put('/index.html', response.clone()).catch(() => undefined);
  }
  return response;
}

async function handleNavigation(request, event) {
  const cached = await getCachedNavigationShell();
  const networkPromise = fetchAndCacheNavigation(request);

  if (cached) {
    let timer;
    try {
      const raceResult = await Promise.race([
        networkPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), NAVIGATION_TIMEOUT_MS);
        }),
      ]);
      if (timer) clearTimeout(timer);
      if (raceResult) return raceResult;
      if (event && typeof event.waitUntil === 'function') {
        event.waitUntil(networkPromise.catch(() => undefined));
      }
      return cached;
    } catch {
      if (timer) clearTimeout(timer);
      return cached;
    }
  }

  try {
    return await networkPromise;
  } catch {
    return buildOfflineFallbackResponse();
  }
}

async function fetchAndCacheNonHtml(request, cache) {
  const response = await fetch(request);
  if (response && response.ok && !isHtmlResponse(response) && cache) {
    await cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

async function handleDataAsset(request, pathname, event) {
  const dataCache = await caches.open(DATA_CACHE).catch(() => null);
  const cached = dataCache ? await dataCache.match(request) : null;
  if (cached) {
    if (!isVersionedDataPath(pathname)) {
      const refresh = fetchAndCacheNonHtml(request, dataCache).catch(() => undefined);
      if (event && typeof event.waitUntil === 'function') {
        event.waitUntil(refresh);
      }
    }
    return cached;
  }
  return fetchAndCacheNonHtml(request, dataCache);
}

async function handleAppAsset(request, pathname, event) {
  if (isBuildAssetPath(pathname)) {
    const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
    const staticHit = staticCache ? await staticCache.match(request) : null;
    if (staticHit) return staticHit;
    const runtime = await caches.open(RUNTIME_CACHE).catch(() => null);
    const runtimeHit = runtime ? await runtime.match(request) : null;
    if (runtimeHit) return runtimeHit;
    return fetchAndCacheNonHtml(request, runtime);
  }

  if (SHELL_CORE_URLS.includes(pathname)) {
    const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
    const cached = staticCache ? await staticCache.match(request) : null;
    if (cached) {
      const refresh = fetchAndCacheNonHtml(request, staticCache).catch(() => undefined);
      if (event && typeof event.waitUntil === 'function') {
        event.waitUntil(refresh);
      }
      return cached;
    }
    return fetchAndCacheNonHtml(request, staticCache);
  }

  const runtime = await caches.open(RUNTIME_CACHE).catch(() => null);
  const cached = runtime ? await runtime.match(request) : null;
  if (cached) {
    const refresh = fetchAndCacheNonHtml(request, runtime).catch(() => undefined);
    if (event && typeof event.waitUntil === 'function') {
      event.waitUntil(refresh);
    }
    return cached;
  }
  return fetchAndCacheNonHtml(request, runtime);
}
