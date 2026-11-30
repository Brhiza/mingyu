const RAW_VERSION = '__MINGYU_SW_VERSION__';
const RAW_PRECACHE = '__MINGYU_PRECACHE_ASSETS__';
const CACHE_VERSION = RAW_VERSION.startsWith('__') ? 'dev' : RAW_VERSION;
const PRECACHE_ASSETS = Array.isArray(RAW_PRECACHE) ? RAW_PRECACHE : [];

const STATIC_CACHE = `mingyu-v2-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `mingyu-v2-runtime-${CACHE_VERSION}`;
const NAVIGATION_CACHE = `mingyu-v2-nav-${CACHE_VERSION}`;
const DATA_CACHE = 'mingyu-v2-data-v1';
const REMOTE_ASSET_CACHE = 'mingyu-remote-assets-v1';
const VERIFIED_HASH_HEADER = 'x-mingyu-verified-asset-sha256';
const REMOTE_IMAGE_PATH = '/_mingyu/remote-image';
let previousBuildCaches;
const ACTIVE_CACHES = new Set([STATIC_CACHE, RUNTIME_CACHE, NAVIGATION_CACHE, DATA_CACHE]);

const SHELL_CORE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/theme-init.js',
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
    pathname.startsWith('/qizheng-period-data/') ||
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
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
      font-family: system-ui, -apple-system, 'PingFang SC', sans-serif;
      background: #f7f4ee; color: #1c1917;
    }
    .card {
      width: 100%; max-width: 360px; padding: 24px; border-radius: 16px;
      border: 1px solid rgba(120,108,92,.18); background: #fdfbf7; text-align: center;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #111110; color: #f5f1ea; }
      .card { background: #191816; border-color: rgba(185,173,156,.18); }
    }
    h1 { margin: 0 0 8px; font-size: 17px; }
    p { margin: 0 0 18px; font-size: 13px; opacity: .76; line-height: 1.5; }
    .btn {
      text-decoration: none; display: inline-flex; align-items: center; justify-content: center;
      height: 40px; padding: 0 20px; border: 0; border-radius: 10px;
      background: #9e2d20; color: #fff; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>当前处于离线状态</h1>
    <p>页面尚未完成离线缓存，连接网络后刷新即可继续使用。</p>
    <a class="btn" href="">重试</a>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function hasContentType(response, pattern) {
  return response?.status === 200 && response.body !== null &&
    pattern.test(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '');
}

function isShellAsset(url, response) {
  if (url === '/' || url === '/index.html') return hasContentType(response, /^text\/html$/);
  if (url.endsWith('.webmanifest')) return hasContentType(response, /^application\/(?:manifest\+)?json$/);
  if (url.endsWith('.png')) return hasContentType(response, /^image\/png$/);
  if (url.endsWith('.css')) return hasContentType(response, /^text\/css$/);
  if (/\.m?js$/.test(url)) return hasContentType(response, /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/);
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const files = await Promise.all(APP_SHELL.map(async (url) => {
      const response = await fetch(url, { cache: 'reload', redirect: 'error' });
      if (!(url === '/' ? await isWorkspaceShell(url, response) : isShellAsset(url, response))) {
        throw new Error(`Invalid application shell asset: ${url}`);
      }
      return [url, response];
    }));
    const root = files.find(([url]) => url === '/')[1];
    files.push(['/index.html', root.clone()]);
    const cache = await caches.open(STATIC_CACHE);
    await Promise.all(files.map(([url, response]) => cache.put(url, response)));
  })());
});

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }
  if (data.type === 'CHECK_OFFLINE_SHELL' && event.ports?.[0]) {
    event.waitUntil((async () => {
      let shell = false;
      try {
        shell = Boolean(await getCachedNavigationShell());
      } catch {}
      event.ports[0].postMessage({ version: CACHE_VERSION, shell });
    })());
    return;
  }
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_VERSION });
  }
});

async function findPreviousBuildCaches(keys) {
  for (const key of [...keys].reverse()) {
    if (key === STATIC_CACHE || !key.startsWith('mingyu-v2-static-')) continue;
    const cache = await caches.open(key);
    if (!isShellAsset('/index.html', await cache.match('/index.html'))) continue;
    const runtime = key.replace('mingyu-v2-static-', 'mingyu-v2-runtime-');
    return keys.includes(runtime) ? [key, runtime] : [key];
  }
  return [];
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      previousBuildCaches = await findPreviousBuildCaches(keys);
      await Promise.all(keys
        .filter((key) => key.startsWith('mingyu-v2-') && !ACTIVE_CACHES.has(key) && !previousBuildCaches.includes(key))
        .map((key) => caches.delete(key)));
    } finally {
      await self.clients.claim();
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === REMOTE_IMAGE_PATH) {
    event.respondWith(request.destination === 'image'
      ? handleRemoteImage(url)
      : Promise.resolve(new Response(null, { status: 404 })));
    return;
  }
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/mcp' ||
    url.pathname.startsWith('/mcp/') ||
    url.pathname.startsWith('/downloads/') ||
    url.pathname.startsWith('/api-docs') ||
    url.pathname === '/openapi.json' ||
    url.pathname === '/pwa-offline-manifest.json'
  ) {
    return;
  }

  if (request.mode === 'navigate' && (url.pathname === '/index.html' || !/\.[a-z0-9]+$/i.test(url.pathname))) {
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

async function isWorkspaceShell(url, response) {
  if (!isShellAsset(url, response)) return false;
  const html = await response.clone().text().catch(() => '');
  if (!/<div\b[^>]*\bid=["']v2-workspace-root["']/i.test(html)) return false;
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\btype=["']module["']/i.test(tag)) continue;
    const entry = /\bsrc=["'](\/assets\/[\w.-]+\.m?js)["']/i.exec(tag)?.[1];
    if (entry && (!PRECACHE_ASSETS.length || PRECACHE_ASSETS.includes(entry))) return true;
  }
  return false;
}

async function getCachedNavigationShell() {
  const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
  for (const url of ['/index.html', '/']) {
    const response = await staticCache?.match(url);
    if (await isWorkspaceShell(url, response)) return response;
  }
  const navCache = await caches.open(NAVIGATION_CACHE).catch(() => null);
  const response = await navCache?.match('/index.html');
  return await isWorkspaceShell('/index.html', response) ? response : null;
}

async function fetchAndCacheNavigation(request) {
  const response = await fetch(request);
  if (await isWorkspaceShell('/index.html', response)) {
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
      if (raceResult) return raceResult.status < 500 && isHtmlResponse(raceResult) ? raceResult : cached;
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
    const response = await networkPromise;
    return response.status < 500 && isHtmlResponse(response) ? response : buildOfflineFallbackResponse();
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
  if (cached && (isVersionedDataPath(pathname)
    ? hasContentType(cached, /^application\/json$/)
    : cached.status === 200 && !isHtmlResponse(cached))) {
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

function validBuildAsset(pathname, response) {
  if (/\.(?:css|m?js)$/.test(pathname)) return isShellAsset(pathname, response);
  return response?.status === 200 && response.body !== null && !isHtmlResponse(response);
}

async function handleAppAsset(request, pathname, event) {
  if (isBuildAssetPath(pathname)) {
    const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
    const staticHit = staticCache ? await staticCache.match(request) : null;
    if (validBuildAsset(pathname, staticHit)) return staticHit;
    const runtime = await caches.open(RUNTIME_CACHE).catch(() => null);
    const runtimeHit = runtime ? await runtime.match(request) : null;
    if (validBuildAsset(pathname, runtimeHit)) return runtimeHit;
    previousBuildCaches ??= await findPreviousBuildCaches(await caches.keys());
    for (const key of previousBuildCaches) {
      const hit = await (await caches.open(key)).match(request);
      if (validBuildAsset(pathname, hit)) return hit;
    }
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

async function handleRemoteImage(proxyUrl) {
  try {
    const source = new URL(proxyUrl.searchParams.get('src') ?? '');
    const hash = source.searchParams.get('asset');
    if (source.protocol !== 'https:' || source.username || source.password || source.hash ||
        !hash || !/^(?:[a-f0-9]{20}|[a-f0-9]{64})$/.test(hash) || source.search !== `?asset=${hash}` ||
        !/^\/(?:divination-themes\/[a-z0-9-]+\/(?:logo|banner|(?:cards\/(?:[a-z0-9-]+\/)*|fortune-status\/|xiaoliuren\/)[a-z0-9-]+)|card-decks\/(?:tarot|lenormand)\/[a-z0-9-]+\/[a-z0-9-]+)\.webp$/.test(source.pathname)) {
      return new Response(null, { status: 404 });
    }
    const cache = await caches.open(REMOTE_ASSET_CACHE).catch(() => null);
    const imageType = /^image\/webp$/;
    const verify = async (response, fromCache) => {
      if (!hasContentType(response, imageType)) return null;
      const body = await response.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', body);
      const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (!actual.startsWith(hash)) return null;
      if (!fromCache) await cache?.put(source.href, new Response(body, {
        headers: { 'content-type': 'image/webp', [VERIFIED_HASH_HEADER]: hash },
      })).catch(() => undefined);
      return body;
    };
    let body = await verify(await cache?.match(source.href), true);
    if (!body) {
      const network = await fetch(source.href, {
        mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      body = await verify(network, false);
    }
    if (!body) return new Response(null, { status: 404 });
    return new Response(body, {
      headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
