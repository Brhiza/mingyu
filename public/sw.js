const RAW_VERSION = '__MINGYU_SW_VERSION__';
const RAW_PRECACHE = '__MINGYU_PRECACHE_ASSETS__';
const RAW_SHELL_INTEGRITY = '__MINGYU_SHELL_INTEGRITY__';
const RAW_DATA_PREFIXES = '__MINGYU_DATA_PREFIXES__';
const RAW_CARD_BACKS = '__MINGYU_CARD_BACKS__';
const DATA_PREFIXES = Array.isArray(RAW_DATA_PREFIXES) ? RAW_DATA_PREFIXES : [];
const CARD_BACKS = new Set(Array.isArray(RAW_CARD_BACKS) ? RAW_CARD_BACKS : []);
const MEDIA_CACHE_LIMIT = 256;

const CACHE_VERSION = RAW_VERSION.startsWith('__') ? 'dev' : RAW_VERSION;
const PRECACHE_ASSETS = Array.isArray(RAW_PRECACHE) ? RAW_PRECACHE : [];
const PINNED_SHELL_INTEGRITY = typeof RAW_SHELL_INTEGRITY === 'object' && RAW_SHELL_INTEGRITY !== null
  ? RAW_SHELL_INTEGRITY : {};

const STATIC_CACHE = `mingyu-v2-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `mingyu-v2-runtime-${CACHE_VERSION}`;
const NAVIGATION_CACHE = `mingyu-v2-nav-${CACHE_VERSION}`;
const DATA_CACHE = 'mingyu-v2-data-v1';
const DATA_PREFIX_MANIFEST = '/_mingyu/cache-data-prefixes';
// Clearing an offline pack can delete DATA_CACHE while the installed builds still need their activation history.
const BUILD_META_CACHE = 'mingyu-v2-build-meta';
const BUILD_RETENTION_URL = '/_mingyu/cache-build-retention';
const BUILD_STATE_URL = '/_mingyu/cache-build-state';
const SHELL_INTEGRITY_URL = '/_mingyu/cache-shell-integrity';
const SHELL_HASH_HEADER = 'x-mingyu-shell-sha256';
const REMOTE_ASSET_CACHE = 'mingyu-remote-assets-v1';
const REMOTE_IMAGE_CACHE = 'mingyu-remote-images-v1';
const VERIFIED_HASH_HEADER = 'x-mingyu-verified-asset-sha256';
const REMOTE_IMAGE_PATH = '/_mingyu/remote-image';
const clientBuildMap = new Map();
const dataCacheEntries = new Map();
let buildRetention;
let retainedDataPolicy;
let shellIntegrity;
let shellIntegrityWrite = Promise.resolve();
const ACTIVE_CACHES = new Set([STATIC_CACHE, RUNTIME_CACHE, NAVIGATION_CACHE, DATA_CACHE, BUILD_META_CACHE]);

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

function isShellCode(url) {
  return /\.(?:css|m?js)$/.test(url);
}

async function readShellCodeHash(response) {
  try {
    const encoding = response.headers.get('content-encoding')?.toLowerCase();
    const length = response.headers.get('content-length');
    const body = await response.clone().arrayBuffer();
    const { byteLength } = body;
    if ((!encoding || encoding === 'identity') && length !== null &&
        (!/^\d+$/.test(length) || Number(length) !== byteLength)) return null;
    // Cache API bodies are decoded, while the HTTP length can describe the compressed bytes.
    if (typeof crypto === 'undefined' || !crypto.subtle) return { hash: '', byteLength };
    const digest = await crypto.subtle.digest('SHA-256', body);
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return { hash, byteLength };
  } catch {
    return null;
  }
}

async function readShellIntegrity(cache) {
  const response = await cache.match(SHELL_INTEGRITY_URL);
  const integrity = await response?.json();
  return integrity && typeof integrity === 'object' && !Array.isArray(integrity) ? integrity : {};
}

async function getShellIntegrity() {
  shellIntegrity ??= caches.open(STATIC_CACHE).then(readShellIntegrity).catch(() => ({}));
  return shellIntegrity;
}

async function isVerifiedShellCode(url, response, expectedHash) {
  if (!isShellAsset(url, response)) return false;
  const code = await readShellCodeHash(response);
  const expected = expectedHash ?? response.headers.get(SHELL_HASH_HEADER);
  return Boolean(code?.byteLength && (expected === null || expected === code.hash));
}

function cacheMetadataResponse(data) {
  return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}

async function cacheShellCode(cache, key, url, response) {
  const hash = response.headers.get(SHELL_HASH_HEADER);
  await cache.put(key, response);
  if (!hash || !APP_SHELL.includes(url)) return;
  const integrity = await getShellIntegrity();
  if (integrity[url] === hash) return;
  integrity[url] = hash;
  // Persist repairs in order so concurrent replacements cannot leave an older hash on disk.
  shellIntegrityWrite = shellIntegrityWrite.catch(() => undefined).then(async () => {
    const staticCache = await caches.open(STATIC_CACHE);
    await staticCache.put(SHELL_INTEGRITY_URL, cacheMetadataResponse(integrity));
  });
  await shellIntegrityWrite;
}

async function fetchShellCode(url, request, expectedHash = PINNED_SHELL_INTEGRITY[url]) {
  const response = await fetch(request, { cache: 'reload', redirect: 'error' });
  if (!isShellAsset(url, response)) return;
  const code = await readShellCodeHash(response);
  // Runtime hashes detect cache corruption. The build pins are authoritative for fresh bytes.
  if (!code?.byteLength || (expectedHash && code.hash !== expectedHash)) return;
  const { hash } = code;
  if (!hash) return response;
  const headers = new Map(response.headers);
  headers.set(SHELL_HASH_HEADER, hash);
  return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const integrity = {};
    const files = await Promise.all(APP_SHELL.map(async (url) => {
      if (isShellCode(url)) {
        const response = await fetchShellCode(url, url);
        if (!response) throw new Error(`Invalid application shell asset: ${url}`);
        const hash = response.headers.get(SHELL_HASH_HEADER);
        if (hash) integrity[url] = hash;
        return [url, response];
      }
      const response = await fetch(url, { cache: 'reload', redirect: 'error' });
      if (!(url === '/' ? await isWorkspaceShell(url, response) : isShellAsset(url, response))) {
        throw new Error(`Invalid application shell asset: ${url}`);
      }
      return [url, response];
    }));
    const root = files.find(([url]) => url === '/')[1];
    files.push(['/index.html', root.clone()]);
    files.push([DATA_PREFIX_MANIFEST, cacheMetadataResponse(DATA_PREFIXES)]);
    files.push([SHELL_INTEGRITY_URL, cacheMetadataResponse(integrity)]);
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(BUILD_STATE_URL, cacheMetadataResponse('installed'));
    await Promise.all(files.map(([url, response]) => cache.put(url, response)));
    shellIntegrity = Promise.resolve(integrity);
  })());
});

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }
  if (data.type === 'MINGYU_CLIENT_BUILD') {
    if (event.source?.id && isClientBuildTag(data.buildTag)) {
      clientBuildMap.set(event.source.id, data.buildTag);
    }
    return;
  }
  if (data.type === 'CHECK_OFFLINE_SHELL' && event.ports?.[0]) {
    event.waitUntil((async () => {
      let shell = false;
      try {
        shell = (await hasReadableOfflineShell()) || (data.repair === true && (await repairOfflineShell()));
      } catch {}
      event.ports[0].postMessage({ version: CACHE_VERSION, shell });
    })());
    return;
  }
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: CACHE_VERSION });
  }
});

function isBuildVersion(tag) {
  return typeof tag === 'string' && /^[\w-]{1,64}$/.test(tag);
}

function isClientBuildTag(tag) {
  return typeof tag === 'string' && (BUILD_SCRIPT_URL.test(tag) || isBuildVersion(tag));
}

function queryClientBuild(client) {
  if (typeof MessageChannel === 'undefined' || typeof client.postMessage !== 'function') return;
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (tag) => {
      clearTimeout(timer);
      port1.close();
      port2.close();
      resolve(tag);
    };
    const timer = setTimeout(() => finish(), 150);
    port1.onmessage = ({ data }) => {
      if (data?.type === 'MINGYU_CLIENT_BUILD' && isClientBuildTag(data.buildTag)) finish(data.buildTag);
    };
    try {
      client.postMessage({ type: 'MINGYU_REPORT_BUILD' }, [port2]);
    } catch {
      finish();
    }
  });
}

async function getLiveClientBuilds() {
  if (!self.clients?.matchAll) return { tags: new Set(), hasUnknownWorkspace: false };
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  const ids = new Set(clients.map(({ id }) => id));
  for (const id of clientBuildMap.keys()) {
    if (!ids.has(id)) clientBuildMap.delete(id);
  }
  await Promise.all(clients.map(async (client) => {
    if (clientBuildMap.has(client.id)) return;
    const tag = await queryClientBuild(client);
    if (tag && !clientBuildMap.has(client.id)) clientBuildMap.set(client.id, tag);
  }));
  const hasUnknownWorkspace = clients.some((client) => {
    if (clientBuildMap.has(client.id) || !client.url?.startsWith(`${self.location.origin}/`)) return false;
    const url = new URL(client.url);
    return isWorkspaceNavigationPath(url.pathname) && !isBypassedPath(url.pathname);
  });
  return { tags: new Set(clientBuildMap.values()), hasUnknownWorkspace };
}

function groupOlderBuildCaches(keys) {
  const groups = new Map();
  for (const key of keys) {
    const match = /^mingyu-v2-(static|runtime)-([\w-]+)$/.exec(key);
    if (!match || !isBuildVersion(match[2]) || match[2] === CACHE_VERSION) continue;
    const [, kind, version] = match;
    const group = groups.get(version) ?? [];
    if (kind === 'static') group.unshift(key);
    else group.push(key);
    groups.set(version, group);
  }
  return groups;
}

async function findClientBuilds(groups, buildTags) {
  const entryTags = [...buildTags].filter((tag) => BUILD_SCRIPT_URL.test(tag));
  const versions = await Promise.all([...groups].map(async ([version, group]) => {
    if (buildTags.has(version)) return version;
    const cache = entryTags.length && await openStaticBuildCache(group);
    if (!cache) return;
    for (const path of ['/index.html', '/']) {
      const shell = await getWorkspaceShellEntry(path, await cache.match(path).catch(() => undefined), []);
      if (shell) return buildTags.has(shell.entry) ? version : undefined;
    }
    // Shell HTML may have been evicted independently of the build's code.
    const integrity = await readShellIntegrity(cache).catch(() => ({}));
    if (entryTags.some((tag) => Object.hasOwn(integrity, tag))) return version;
  }));
  return versions.filter(Boolean);
}

async function findUnrecordedFallbacks(keys) {
  const activated = [];
  const staticOnly = [];
  const installed = [];
  const cacheNames = new Set(keys);
  for (const key of [...keys].reverse()) {
    if (key === STATIC_CACHE || !key.startsWith('mingyu-v2-static-')) continue;
    const version = key.slice('mingyu-v2-static-'.length);
    if (!isBuildVersion(version)) continue;
    const cache = await caches.open(key).catch(() => null);
    for (const path of ['/index.html', '/']) {
      if (isShellAsset(path, await cache?.match(path).catch(() => undefined))) {
        const marker = await cache.match(BUILD_STATE_URL).catch(() => undefined);
        const state = await marker?.json().catch(() => undefined);
        // Older workers have no marker. Their runtime cache is evidence they served the build.
        const served = state === 'activated' || cacheNames.has(`mingyu-v2-runtime-${version}`);
        const versions = state === 'installed' ? installed : served ? activated : staticOnly;
        versions.push(version);
        break;
      }
    }
  }
  return [...activated, ...staticOnly, ...installed];
}

async function readBuildRetention(keys) {
  if (!keys.includes(BUILD_META_CACHE)) return;
  const cache = await caches.open(BUILD_META_CACHE).catch(() => null);
  const response = await cache?.match(BUILD_RETENTION_URL).catch(() => undefined);
  const record = await response?.json().catch(() => null);
  if (Array.isArray(record?.activated) && record.activated.length && record.activated.every(isBuildVersion) &&
      Array.isArray(record.retained) && record.retained.every(isBuildVersion)) return record;
}

async function resolveBuildRetention(keys, live) {
  const record = await readBuildRetention(keys);
  const groups = groupOlderBuildCaches(keys);
  const predecessor = record?.activated.find((version) => version !== CACHE_VERSION);
  let retained;
  let unknownLiveClient;
  if (!live && record?.activated[0] === CACHE_VERSION) {
    retained = record.retained;
    unknownLiveClient = record.unknownLiveClient === true;
  } else {
    unknownLiveClient = live?.hasUnknownWorkspace ?? false;
    // Legacy or suspended workspace tabs can miss the query deadline.
    const clients = live && !unknownLiveClient ? await findClientBuilds(groups, live.tags) : [...groups.keys()];
    // Installed builds can leave caches while waiting. Only an activation record establishes a predecessor.
    const fallbacks = predecessor ? [predecessor] : record?.retained ?? await findUnrecordedFallbacks(keys);
    retained = [...new Set([...fallbacks, ...clients])];
  }
  return {
    predecessor, retained, unknownLiveClient,
    groups: retained.map((version) => groups.get(version) ?? []),
  };
}

function getBuildRetention() {
  buildRetention ??= caches.keys().then(resolveBuildRetention);
  return buildRetention;
}

function openStaticBuildCache(keys) {
  if (keys[0]?.startsWith('mingyu-v2-static-')) return caches.open(keys[0]).catch(() => null);
}

async function openBuildCaches(keys) {
  const staticCache = await openStaticBuildCache(keys);
  const runtimeKey = keys.find((key) => key.startsWith('mingyu-v2-runtime-'));
  const runtime = runtimeKey && await caches.open(runtimeKey).catch(() => null);
  return { staticCache, runtime };
}

function isShellHash(hash) {
  return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);
}

async function findBuildShellCode(build, url, request, hash) {
  let fallback;
  for (const cache of [build.staticCache, build.runtime]) {
    const hit = await cache?.match(request).catch(() => undefined);
    if (!await isVerifiedShellCode(url, hit, hash)) continue;
    const verifiedHash = hash ?? hit.headers.get(SHELL_HASH_HEADER);
    if (verifiedHash) return { hash: verifiedHash, response: hit };
    fallback ??= hit;
  }
  return { hash, response: fallback };
}

async function findRetainedShellCode(url, request, expected) {
  const { groups } = await getBuildRetention();
  let knownHash = expected;
  let unsigned;
  for (const keys of groups) {
    const build = await openBuildCaches(keys);
    const integrity = build.staticCache ? await readShellIntegrity(build.staticCache).catch(() => ({})) : {};
    const ownHash = integrity[url];
    if (Object.hasOwn(integrity, url) && (!isShellHash(ownHash) || (expected && ownHash !== expected))) continue;
    const result = await findBuildShellCode(build, url, request, ownHash ?? expected);
    if (result.hash && result.response) return result;
    knownHash ??= result.hash;
    unsigned ??= result.response;
  }
  // Keep a manifest digest for network repairs when every cached copy is missing or corrupt.
  return { hash: knownHash, response: knownHash ? undefined : unsigned };
}

async function readDataPrefixes(keys) {
  const cache = await openStaticBuildCache(keys);
  const response = await cache?.match(DATA_PREFIX_MANIFEST).catch(() => undefined);
  const prefixes = await response?.json().catch(() => null);
  if (Array.isArray(prefixes) && prefixes.every((prefix) =>
    typeof prefix === 'string' && isVersionedDataPath(prefix))) return prefixes;
}

function getRetainedDataPolicy() {
  retainedDataPolicy ??= getBuildRetention().then(async ({ groups, unknownLiveClient }) => {
    const manifests = await Promise.all(groups.map(readDataPrefixes));
    return {
      prefixes: [...new Set([...DATA_PREFIXES, ...manifests.flatMap((prefixes) => prefixes ?? [])])],
      // Preserve cached versions for silent tabs and retained builds with legacy or evicted manifests.
      preserveUnknown: unknownLiveClient || manifests.some((prefixes) => !prefixes),
    };
  });
  return retainedDataPolicy;
}

function isRetainedDataPath(pathname, policy) {
  return !DATA_PREFIXES.length || policy.prefixes.some((prefix) => pathname.startsWith(prefix));
}

async function trimMediaCache(cache, isMutable = () => true) {
  const keys = (await cache.keys()).filter(isMutable);
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MEDIA_CACHE_LIMIT)).map((key) => cache.delete(key)));
}

function isMutableMedia(request) {
  const url = new URL(request.url);
  return isMediaDataPath(url.pathname) && (url.search || !CARD_BACKS.has(url.pathname));
}

async function pruneDataCaches(keys) {
  if (keys.includes(DATA_CACHE)) {
    const policy = await getRetainedDataPolicy();
    const cache = await caches.open(DATA_CACHE);
    const entries = await cache.keys();
    await Promise.all(entries.filter((request) => {
      const url = new URL(request.url);
      return isVersionedDataPath(url.pathname) &&
        (url.search || (!policy.preserveUnknown && !isRetainedDataPath(url.pathname, policy)));
    }).map((request) => cache.delete(request)));
    await trimMediaCache(cache, isMutableMedia);
  }
  if (keys.includes(REMOTE_IMAGE_CACHE)) await trimMediaCache(await caches.open(REMOTE_IMAGE_CACHE));
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      const retention = await resolveBuildRetention(keys, await getLiveClientBuilds());
      if (keys.includes(STATIC_CACHE)) {
        const cache = await caches.open(STATIC_CACHE);
        await cache.put(BUILD_STATE_URL, cacheMetadataResponse('activated'));
      }
      buildRetention = Promise.resolve(retention);
      retainedDataPolicy = undefined;
      const retained = new Set([...ACTIVE_CACHES, ...retention.groups.flat()]);
      await Promise.all(keys
        .filter((key) => key.startsWith('mingyu-v2-') && !retained.has(key))
        .map((key) => caches.delete(key)));
      await pruneDataCaches(keys);
      if (keys.includes(STATIC_CACHE) || keys.includes(BUILD_META_CACHE)) {
        const { predecessor, unknownLiveClient } = retention;
        // Only the newest activation and its predecessor are needed for the next worker.
        const activated = predecessor ? [CACHE_VERSION, predecessor] : [CACHE_VERSION];
        const meta = await caches.open(BUILD_META_CACHE);
        await meta.put(BUILD_RETENTION_URL, cacheMetadataResponse({
          activated, retained: retention.retained, unknownLiveClient,
        }));
      }
    } finally {
      await self.clients.claim();
    }
  })());
});

function isBypassedPath(pathname) {
  return pathname === '/api' || pathname.startsWith('/api/') ||
    pathname === '/mcp' || pathname.startsWith('/mcp/') ||
    pathname.startsWith('/downloads/') ||
    pathname.startsWith('/api-docs') ||
    pathname === '/openapi.json' || pathname === '/pwa-offline-manifest.json';
}

function isWorkspaceNavigationPath(pathname) {
  return pathname === '/index.html' || !/\.[a-z0-9]+$/i.test(pathname);
}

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
  if (isBypassedPath(url.pathname)) return;

  if (request.mode === 'navigate' && isWorkspaceNavigationPath(url.pathname)) {
    event.respondWith(handleNavigation(request, event).then(async (response) => {
      if (event.resultingClientId) {
        const shell = await getWorkspaceShellEntry('/index.html', response, []);
        if (shell) clientBuildMap.set(event.resultingClientId, shell.entry);
      }
      return response;
    }));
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

function readHtmlAttributes(html, cursor) {
  const attributes = new Map();
  const space = /[\t\n\f\r ]/;
  const name = /[^\t\n\f\r />=]+/y;
  const unquoted = /[^\t\n\f\r >]*/y;
  while (cursor < html.length) {
    if (html[cursor] === '>') return { attributes, end: cursor + 1, selfClosing: false };
    if (html.startsWith('/>', cursor)) return { attributes, end: cursor + 2, selfClosing: true };
    name.lastIndex = cursor;
    const match = name.exec(html);
    if (!match) {
      cursor++;
      continue;
    }
    const key = match[0].toLowerCase();
    cursor = name.lastIndex;
    while (space.test(html[cursor])) cursor++;
    let value = '';
    if (html[cursor] === '=') {
      cursor++;
      while (space.test(html[cursor])) cursor++;
      const quote = html[cursor];
      if (quote === '"' || quote === "'") {
        const end = html.indexOf(quote, cursor + 1);
        if (end === -1) return;
        value = html.slice(cursor + 1, end);
        cursor = end + 1;
      } else {
        unquoted.lastIndex = cursor;
        value = unquoted.exec(html)[0];
        cursor = unquoted.lastIndex;
      }
    }
    // HTML keeps the first occurrence of a duplicate attribute.
    if (!attributes.has(key)) attributes.set(key, value);
  }
}

const RAW_TEXT_TAGS = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
const FOREIGN_TAGS = new Set(['svg', 'math']);
const SVG_HTML_POINTS = new Set(['desc', 'foreignobject', 'title']);
const MATH_TEXT_POINTS = new Set(['mi', 'mo', 'mn', 'ms', 'mtext']);

function findRawTextEnd(html, cursor, name) {
  const token = name === 'script'
    ? /<!--|-->|<\/?script(?=[\t\n\f\r />])/gi
    : new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
  token.lastIndex = cursor;
  let state = 'data';
  for (let match; (match = token.exec(html));) {
    const value = match[0].toLowerCase();
    if (value === '<!--') {
      if (state === 'data') state = 'escaped';
      // The last two dashes can also start an escape-ending `-->`.
      token.lastIndex -= 2;
    } else if (value === '-->') {
      state = 'data';
    } else if (value === '<script') {
      if (state === 'escaped') state = 'double-escaped';
    } else if (state === 'double-escaped') {
      // The first `</script` in double-escaped text only returns to escaped text.
      state = 'escaped';
    } else {
      return readHtmlAttributes(html, token.lastIndex)?.end;
    }
  }
}

function* scanHtmlStartTags(html) {
  const tagName = /[a-z][^\t\n\f\r />]*/iy;
  const foreign = [];
  let cursor = 0;
  let templateDepth = 0;
  while ((cursor = html.indexOf('<', cursor)) !== -1) {
    const start = cursor++;
    if (html.startsWith('<!--', start)) {
      const end = html.indexOf('-->', cursor + 3);
      if (end === -1) return;
      cursor = end + 3;
      continue;
    }
    if (foreign.length && html.startsWith('<![CDATA[', start)) {
      const end = html.indexOf(']]>', start + 9);
      if (end === -1) return;
      cursor = end + 3;
      continue;
    }
    if (html[cursor] === '!' || html[cursor] === '?') {
      const end = html.indexOf('>', cursor + 1);
      if (end === -1) return;
      cursor = end + 1;
      continue;
    }
    const closing = html[cursor] === '/';
    tagName.lastIndex = closing ? cursor + 1 : cursor;
    const match = tagName.exec(html);
    if (!match) continue;
    const name = match[0].toLowerCase();
    const tag = readHtmlAttributes(html, tagName.lastIndex);
    if (!tag) return;
    cursor = tag.end;
    const foreignParent = foreign.at(-1);
    if (closing && name === foreignParent) {
      foreign.pop();
      continue;
    }
    // HTML integration points can contain raw text with apparent foreign end tags.
    const htmlIntegration = (foreignParent === 'svg' && SVG_HTML_POINTS.has(name)) ||
      (foreignParent === 'math' && (MATH_TEXT_POINTS.has(name) ||
        (name === 'annotation-xml' && /^(?:text\/html|application\/xhtml\+xml)$/i.test(tag.attributes.get('encoding')))));
    if (!closing && (FOREIGN_TAGS.has(name) || htmlIntegration)) {
      if (!tag.selfClosing) foreign.push(name);
      continue;
    }
    if (FOREIGN_TAGS.has(foreignParent)) continue;
    if (!foreignParent && name === 'template') templateDepth = closing ? Math.max(0, templateDepth - 1) : templateDepth + 1;
    if (closing) continue;
    if (name === 'plaintext') return;
    if (RAW_TEXT_TAGS.has(name)) {
      const end = findRawTextEnd(html, cursor, name);
      if (end === undefined) return;
      cursor = end;
    }
    if (!foreignParent && !templateDepth) yield { name, attributes: tag.attributes };
  }
}

const BUILD_SCRIPT_URL = /^\/assets\/[\w.-]+\.m?js$/i;
const BUILD_STYLE_URL = /^\/assets\/[\w.-]+\.css$/i;

async function getWorkspaceShellEntry(url, response, precacheAssets = PRECACHE_ASSETS) {
  if (!isShellAsset(url, response)) return;
  const html = await response.clone().text().catch(() => '');
  let hasRoot = false;
  let entry;
  const linkedCode = new Set();
  for (const { name, attributes } of scanHtmlStartTags(html)) {
    if (name === 'div' && attributes.get('id') === 'v2-workspace-root') hasRoot = true;
    if (name === 'script' && !entry && attributes.get('type')?.toLowerCase() === 'module') {
      const src = attributes.get('src');
      if (src && BUILD_SCRIPT_URL.test(src) && (!precacheAssets.length || precacheAssets.includes(src))) entry = src;
    }
    if (name === 'link') {
      const href = attributes.get('href');
      const rel = attributes.get('rel')?.toLowerCase().split(/[\t\n\f\r ]+/);
      if (href && (rel?.includes('stylesheet') && BUILD_STYLE_URL.test(href) ||
                   rel?.includes('modulepreload') && BUILD_SCRIPT_URL.test(href))) linkedCode.add(href);
    }
  }
  if (!hasRoot || !entry) return;
  if (precacheAssets.length && [...linkedCode].some((url) => !precacheAssets.includes(url))) return;
  return { entry, linkedCode };
}

async function isWorkspaceShell(url, response) {
  return Boolean(await getWorkspaceShellEntry(url, response));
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

async function getRetainedNavigationShell() {
  const { groups } = await getBuildRetention();
  for (const keys of groups) {
    const build = await openBuildCaches(keys);
    if (!build.staticCache) continue;
    const integrity = await readShellIntegrity(build.staticCache).catch(() => null);
    if (!integrity) continue;
    const files = Object.entries(integrity);
    if (!files.every(([url, hash]) => isShellCode(url) && isShellHash(hash))) continue;
    if (!files.length) {
      // Modern installs write both manifests. An unsigned legacy shell predates both.
      const manifests = await Promise.all([SHELL_INTEGRITY_URL, DATA_PREFIX_MANIFEST]
        .map((path) => build.staticCache.match(path))).catch(() => null);
      if (!manifests || manifests.some(Boolean)) continue;
    }
    const urls = Object.keys(integrity);
    for (const path of ['/index.html', '/']) {
      const response = await build.staticCache.match(path).catch(() => undefined);
      const shell = await getWorkspaceShellEntry(path, response, urls);
      if (!shell) continue;
      const code = files.length ? files : [...new Set([shell.entry, ...shell.linkedCode])].map((url) => [url]);
      const hits = await Promise.all(code.map(([url, hash]) => findBuildShellCode(build, url, url, hash)));
      if (hits.every(({ response }) => response)) return response;
      if (files.length) break;
    }
  }
}

async function hasReadableOfflineShell() {
  if (!PRECACHE_ASSETS.length || !await getCachedNavigationShell()) return false;
  const staticCache = await caches.open(STATIC_CACHE);
  const runtime = await caches.open(RUNTIME_CACHE);
  const resources = await Promise.all(APP_SHELL.filter((url) => url !== '/')
    .map(async (url) => Boolean(await findCachedShellAsset(url, staticCache, runtime))));
  return resources.every(Boolean);
}

async function findCachedShellAsset(url, staticCache, runtime) {
  const code = isShellCode(url);
  const buildAsset = isBuildAssetPath(url);
  const activeHash = code ? PINNED_SHELL_INTEGRITY[url] ?? (await getShellIntegrity())[url] : undefined;
  let expected = activeHash;
  if (code && buildAsset && !expected) {
    const retained = await findRetainedShellCode(url, url).catch(() => ({}));
    if (retained.hash && retained.response) return retained.response;
    expected = retained.hash;
  }
  const valid = (response) => code ? isVerifiedShellCode(url, response, expected) : isShellAsset(url, response);
  const fromStatic = await staticCache?.match(url);
  if (await valid(fromStatic)) return fromStatic;
  const fromRuntime = buildAsset ? await runtime?.match(url) : undefined;
  if (await valid(fromRuntime)) return fromRuntime;
  if (activeHash) return (await findRetainedShellCode(url, url, activeHash)).response;
}

async function repairOfflineShell() {
  if (!PRECACHE_ASSETS.length) return false;
  const staticCache = await caches.open(STATIC_CACHE);
  const runtime = await caches.open(RUNTIME_CACHE);
  const tasks = [];
  if (!(await getCachedNavigationShell())) {
    tasks.push((async () => {
      const response = await fetch('/', { cache: 'reload', redirect: 'error' });
      if (!(await isWorkspaceShell('/', response))) {
        throw new Error('Invalid application shell asset: /');
      }
      await staticCache.put('/', response.clone());
      await staticCache.put('/index.html', response);
    })());
  }
  for (const url of APP_SHELL) {
    if (url === '/') continue;
    tasks.push((async () => {
      if (await findCachedShellAsset(url, staticCache, runtime)) return;
      if (isShellCode(url)) {
        const response = await fetchShellCode(url, url);
        if (!response) throw new Error(`Invalid application shell asset: ${url}`);
        await cacheShellCode(staticCache, url, url, response);
        return;
      }
      const response = await fetch(url, { cache: 'reload', redirect: 'error' });
      if (!isShellAsset(url, response)) {
        throw new Error(`Invalid application shell asset: ${url}`);
      }
      await staticCache.put(url, response);
    })());
  }
  await Promise.all(tasks);
  return hasReadableOfflineShell();
}

async function fetchAndCacheNavigation(request) {
  const response = await fetch(request);
  const workspaceShell = await isWorkspaceShell('/index.html', response);
  if (workspaceShell) {
    const cache = await caches.open(NAVIGATION_CACHE).catch(() => null);
    if (cache) await cache.put('/index.html', response.clone()).catch(() => undefined);
  }
  return { response, workspaceShell };
}

async function handleNavigation(request, event) {
  const cached = await getCachedNavigationShell().catch(() => null);
  const retained = cached ? null : await getRetainedNavigationShell().catch(() => null);
  const networkPromise = fetchAndCacheNavigation(request);
  const findFallbackShell = async () => {
    if (!cached) return retained;
    const shell = await getWorkspaceShellEntry('/index.html', cached);
    if (shell) {
      const [staticCache, runtime] = await Promise.all([
        caches.open(STATIC_CACHE).catch(() => null), caches.open(RUNTIME_CACHE).catch(() => null),
      ]);
      const code = new Set([shell.entry, ...shell.linkedCode, ...APP_SHELL.filter(isShellCode)]);
      const hits = await Promise.all([...code].map(async (url) => {
        const hit = await findCachedShellAsset(url, staticCache, runtime);
        if (hit || PRECACHE_ASSETS.length) return Boolean(hit);
        // Legacy workers can have a cached navigation shell without any precached code.
        return !(await staticCache?.match(url) || await runtime?.match(url));
      })).catch(() => []);
      if (hits.length && hits.every(Boolean)) return cached;
    }
    return getRetainedNavigationShell().catch(() => null);
  };
  const fallback = async () => (await findFallbackShell()) ?? buildOfflineFallbackResponse();

  let timer;
  try {
    const result = cached || retained
      ? await Promise.race([
        networkPromise,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), NAVIGATION_TIMEOUT_MS);
        }),
      ])
      : await networkPromise;
    if (result) {
      const { response, workspaceShell } = result;
      if (response.status >= 500 || !isHtmlResponse(response)) return fallback();
      if (response.status === 200 && !workspaceShell) return (await findFallbackShell()) ?? response;
      return response;
    }
    event?.waitUntil?.(networkPromise.catch(() => undefined));
  } catch {
  } finally {
    if (timer) clearTimeout(timer);
  }
  return fallback();
}

// The worker is served as a classic script. Keep these cache checks in sync with src/static-data.ts.
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const nonemptyText = (value) => typeof value === 'string' && value.trim().length > 0;
const textList = (value) => Array.isArray(value) && value.every(nonemptyText);
const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const listOf = (value, check) => Array.isArray(value) && value.length > 0 && value.every(check);
const hasText = (value, fields) => fields.every((key) => nonemptyText(value[key]));
const hasUniqueField = (rows, field) => new Set(rows.map((row) => row[field])).size === rows.length;
const hasSequentialIds = (rows, length) => rows.length === length && hasUniqueField(rows, 'id') &&
  rows.every(({ id }) => id >= 1 && id <= length);

function validClimatePolicy(value) {
  if (!isPlainObject(value) || !['reference', 'conditional', 'within-balance'].includes(String(value.mode))) return false;
  if (value.mode === 'conditional' || value.source !== undefined) {
    if (!isPlainObject(value.source) || !hasText(value.source, ['title', 'section', 'excerpt', 'url'])) return false;
  }
  return (value.mode !== 'conditional' && value.effects === undefined) || listOf(value.effects, (effect) =>
    isPlainObject(effect) && hasText(effect, ['stem', 'wuxing', 'role']) &&
    (effect.targetStems === undefined || textList(effect.targetStems)) && (effect.rank === undefined || nonemptyText(effect.rank)));
}

function validClimateRule(value) {
  if (!isPlainObject(value) || !hasText(value, ['id', 'label', 'usefulWuxing', 'hint']) ||
      !Number.isFinite(value.priority) || !textList(value.months) || !value.months.length ||
      !textList(value.dayMasters) || !value.dayMasters.length) return false;
  return Object.entries(value).every(([key, item]) => {
    if (['id', 'label', 'usefulWuxing', 'hint', 'description'].includes(key)) return nonemptyText(item);
    if (key === 'priority') return Number.isFinite(item);
    if (key === 'policy') return validClimatePolicy(item);
    if (/^(min|max)CompanionVisibleCount$/u.test(key)) return count(item);
    if (/^(min|max)(VisibleStem|HiddenStem|StemTotal|Wuxing|TenGodCategory(VisibleDistinct|TotalDistinct|Visible|Hidden|Total))Counts$/u.test(key)) {
      return isPlainObject(item) && Object.values(item).every(count);
    }
    if (key === 'distinctStemGroupCounts') return Array.isArray(item) && item.every((group) =>
      isPlainObject(group) && textList(group.stems) && group.stems.length > 0 &&
      ['visible', 'hidden', 'total'].includes(String(group.scope)) &&
      (group.minDistinctCount === undefined || count(group.minDistinctCount)) &&
      (group.maxDistinctCount === undefined || count(group.maxDistinctCount)));
    const pair = /^(?:required|optional|forbidden)(VisibleStemPillarPairs|VisibleStemBranchPairs|VisibleStemDistancePairs|BranchPillarPairs|HiddenStemBranchPairs)$/u.exec(key)?.[1];
    if (pair) return Array.isArray(item) && item.every((entry) => {
      if (!isPlainObject(entry)) return false;
      const pillars = (field) => entry[field] === undefined || textList(entry[field]);
      if (pair === 'VisibleStemDistancePairs') return textList(entry.stems) && entry.stems.length === 2 &&
        pillars('leftPillars') && pillars('rightPillars') &&
        (entry.minDistance === undefined || count(entry.minDistance)) && (entry.maxDistance === undefined || count(entry.maxDistance));
      return pillars('pillars') && (pair === 'BranchPillarPairs' || nonemptyText(entry.stem)) &&
        (pair === 'VisibleStemPillarPairs' || nonemptyText(entry.branch));
    });
    return (/^(strengths|yearStems|months|hourBranches|dayMasters|dayStems|currentJieqi|favorableOrder|recommendationStems|traceHints)$/u.test(key) ||
      /^(?:required|optional|forbidden)(VisibleStems|HiddenStems|FormationWuxings|FormationTenGodCategories)$/u.test(key)) && textList(item);
  });
}

function isValidStaticDataset(pathname, data) {
  switch (pathname.split('/').at(-1)) {
    case 'yilin.json':
      return isPlainObject(data) && textList(data.hexagrams) && data.hexagrams.length === 64 && new Set(data.hexagrams).size === 64 &&
        textList(data.entries) && data.entries.length === data.hexagrams.length ** 2;
    case 'bazi-climate-rules.json':
      return listOf(data, validClimateRule) && hasUniqueField(data, 'id');
    case 'bazi-climate-details.json':
      return isPlainObject(data) && listOf(Object.entries(data), ([id, row]) =>
        nonemptyText(id) && isPlainObject(row) && nonemptyText(row.description) &&
        (row.traceHints === undefined || textList(row.traceHints)));
    case 'zhuge-signs.json':
      return Array.isArray(data) && data.length === 384 && listOf(data, (row, index) =>
        isPlainObject(row) && row.number === index + 1 && hasText(row, ['poem', 'summary']) &&
        isPlainObject(row.interpretation) && hasText(row.interpretation, ['quote', 'imageMeaning', 'interpretation', 'condition']) &&
        (row.interpretation.classicalImage === undefined || nonemptyText(row.interpretation.classicalImage)));
    case 'ssgw-data.json':
      return listOf(data, (row) => isPlainObject(row) && positiveInt(row.id) &&
        hasText(row, ['title', 'qianwen', 'story']) && isPlainObject(row.details) && hasText(row.details, ['吉凶', '解签总论']) &&
        Object.values(row.details).every(nonemptyText)) && hasSequentialIds(data, 92);
    case 'zhouyi-texts.json':
      return listOf(data, (row) => isPlainObject(row) && positiveInt(row.id) && positiveInt(row.sourceRevision) &&
        hasText(row, ['name', 'shortName', 'upper', 'lower', 'palace', 'guaCi', 'tuanCi', 'daXiang']) &&
        (row.wenYan === undefined || nonemptyText(row.wenYan)) && (row.yongCi === undefined || nonemptyText(row.yongCi)) &&
        Array.isArray(row.yaos) && row.yaos.length === 6 && row.yaos.every((line, index) =>
          isPlainObject(line) && line.position === index + 1 && hasText(line, ['positionName', 'yaoCi', 'xiaoXiang']) &&
          (line.explanation === undefined || nonemptyText(line.explanation)))) &&
        hasSequentialIds(data, 64) && hasUniqueField(data, 'name') && hasUniqueField(data, 'shortName');
    case 'zhouyi-wings.json':
      return listOf(data, (row) => isPlainObject(row) && hasText(row, ['id', 'wing', 'chapter', 'title', 'text']) &&
        (row.trigrams === undefined || textList(row.trigrams))) && hasUniqueField(data, 'id');
    default:
      return true;
  }
}

async function hasCacheableDataBody(response, pathname) {
  if (!response?.ok || isHtmlResponse(response)) return false;
  try {
    if (!isVersionedDataPath(pathname)) return (await response.clone().arrayBuffer()).byteLength > 0;
    if (!hasContentType(response, /^application\/json$/)) return false;
    const data = await response.clone().json();
    return !pathname.startsWith('/static-data/') || isValidStaticDataset(pathname, data);
  } catch {
    return false;
  }
}

function mutateDataCache(entry, mutate) {
  const pending = entry.mutation.then(mutate);
  entry.mutation = pending.catch(() => undefined);
  return pending;
}

function deleteRejectedDataEntry(cache, request, entry, writeVersion) {
  // The comparison and deletion share a queue with writes, including while Cache.delete is pending.
  return mutateDataCache(entry, () => {
    if (entry.writeVersion === writeVersion) return cache.delete(request);
  }).catch(() => undefined);
}

async function fetchAndCacheNonHtml(request, cache, trim, { reload = false, cacheable = true, dataEntry } = {}) {
  const { pathname } = new URL(request.url);
  // A rejected dataset may already have an immutable entry in the HTTP cache.
  const purgeRejectedEntry = async () => {
    if (!reload || !cache || !dataEntry) return;
    const { writeVersion } = dataEntry;
    const previous = await cache.match(request).catch(() => undefined);
    if (previous && !await hasCacheableDataBody(previous, pathname)) {
      await deleteRejectedDataEntry(cache, request, dataEntry, writeVersion);
    }
  };
  let response;
  try {
    response = await fetch(request, isVersionedDataPath(pathname) ? { cache: 'no-store' } : undefined);
  } catch (error) {
    await purgeRejectedEntry();
    throw error;
  }
  if (cache) {
    if (await hasCacheableDataBody(response, pathname)) {
      if (cacheable) {
        const put = async () => {
          await cache.put(request, response.clone());
          if (dataEntry) dataEntry.writeVersion++;
        };
        const write = dataEntry ? mutateDataCache(dataEntry, put) : put();
        await write.then(() => trim?.(cache)).catch(() => undefined);
      }
    } else {
      await purgeRejectedEntry();
    }
  }
  return response;
}

async function handleDataAsset(request, pathname, event) {
  const versioned = isVersionedDataPath(pathname);
  const reload = request.cache === 'reload';
  let cacheable = true;
  if (versioned) {
    if (new URL(request.url).search) return fetch(request);
    const policy = await getRetainedDataPolicy();
    cacheable = isRetainedDataPath(pathname, policy);
    if (!cacheable && !policy.preserveUnknown && !reload) return fetch(request);
  }
  const trim = !versioned && isMutableMedia(request) ? (cache) => trimMediaCache(cache, isMutableMedia) : undefined;
  const dataCache = await caches.open(DATA_CACHE).catch(() => null);
  if (!dataCache) return fetchAndCacheNonHtml(request, null);

  const dataEntry = dataCacheEntries.get(request.url) ?? { users: 0, writeVersion: 0, mutation: Promise.resolve() };
  dataCacheEntries.set(request.url, dataEntry);
  dataEntry.users++;
  const release = () => {
    if (--dataEntry.users === 0) dataCacheEntries.delete(request.url);
  };
  let refresh;
  try {
    if (reload) return await fetchAndCacheNonHtml(request, dataCache, trim, { reload, cacheable, dataEntry });
    const { writeVersion } = dataEntry;
    const cached = await dataCache.match(request).catch(() => undefined);
    if (versioned && cached) {
      if (await hasCacheableDataBody(cached, pathname)) return cached;
      await deleteRejectedDataEntry(dataCache, request, dataEntry, writeVersion);
    } else if (cached?.status === 200 && !isHtmlResponse(cached)) {
      refresh = fetchAndCacheNonHtml(request, dataCache, trim, { dataEntry }).catch(() => undefined);
      event?.waitUntil?.(refresh);
      return cached;
    }
    return await fetchAndCacheNonHtml(request, cacheable ? dataCache : null, trim, { dataEntry });
  } finally {
    if (refresh) void refresh.then(release);
    else release();
  }
}

function validBuildAsset(response) {
  return response?.status === 200 && response.body !== null && !isHtmlResponse(response);
}

async function handleShellCode(request, pathname, event) {
  const buildAsset = isBuildAssetPath(pathname);
  const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
  const runtime = buildAsset ? await caches.open(RUNTIME_CACHE).catch(() => null) : null;
  const activeHash = PINNED_SHELL_INTEGRITY[pathname] ?? (await getShellIntegrity())[pathname];
  const retained = buildAsset && !activeHash
    ? await findRetainedShellCode(pathname, request).catch(() => ({})) : undefined;
  if (retained?.hash && retained.response) return retained.response;
  const expected = activeHash ?? retained?.hash;
  const target = !buildAsset || PRECACHE_ASSETS.includes(pathname) ? staticCache : runtime;
  const refresh = async () => {
    const response = await fetchShellCode(pathname, request, retained?.hash);
    if (!response) return;
    if (target) await cacheShellCode(target, request, pathname, response.clone()).catch(() => undefined);
    return response;
  };
  let fallback;
  for (const cache of [staticCache, runtime]) {
    const hit = await cache?.match(request).catch(() => undefined);
    if (!await isVerifiedShellCode(pathname, hit, expected)) continue;
    if (buildAsset && (expected || hit.headers.has(SHELL_HASH_HEADER))) return hit;
    if (!buildAsset && hit.headers.has(SHELL_HASH_HEADER)) {
      const update = refresh().catch(() => undefined);
      event.waitUntil?.(update);
      return hit;
    }
    fallback ??= hit;
  }
  // Revalidate legacy code through the network before using an unsigned cache fallback.
  const network = await refresh().catch(() => undefined);
  if (network) return network;
  if (fallback) return fallback;
  if (buildAsset || PINNED_SHELL_INTEGRITY[pathname]) {
    const { response: hit } = retained ?? await findRetainedShellCode(pathname, request, expected);
    if (hit) return hit;
  }
  return Response.error();
}

async function handleAppAsset(request, pathname, event) {
  if (isShellCode(pathname) && (isBuildAssetPath(pathname) || SHELL_CORE_URLS.includes(pathname))) {
    return handleShellCode(request, pathname, event);
  }
  if (isBuildAssetPath(pathname)) {
    const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
    const staticHit = staticCache ? await staticCache.match(request) : null;
    if (validBuildAsset(staticHit)) return staticHit;
    const runtime = await caches.open(RUNTIME_CACHE).catch(() => null);
    const runtimeHit = runtime ? await runtime.match(request) : null;
    if (validBuildAsset(runtimeHit)) return runtimeHit;
    const { groups } = await getBuildRetention();
    for (const key of groups.flat()) {
      const hit = await (await caches.open(key)).match(request);
      if (validBuildAsset(hit)) return hit;
    }
    return fetchAndCacheNonHtml(request, runtime);
  }

  if (SHELL_CORE_URLS.includes(pathname)) {
    const staticCache = await caches.open(STATIC_CACHE).catch(() => null);
    const cached = staticCache ? await staticCache.match(request) : null;
    if (isShellAsset(pathname, cached)) {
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
        !/^\/divination-themes\/[a-z0-9-]+\/(?:logo|banner|(?:cards\/(?:[a-z0-9-]+\/)*|fortune-status\/|xiaoliuren\/)[a-z0-9-]+)\.webp$/.test(source.pathname)) {
      return new Response(null, { status: 404 });
    }
    const assetCache = await caches.open(REMOTE_ASSET_CACHE).catch(() => null);
    const imageCache = await caches.open(REMOTE_IMAGE_CACHE).catch(() => null);
    const imageType = /^image\/webp$/;
    const verify = async (response, fromCache) => {
      if (!hasContentType(response, imageType)) return null;
      const body = await response.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', body);
      const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (!actual.startsWith(hash)) return null;
      if (!fromCache) await imageCache?.put(source.href, new Response(body, {
        headers: { 'content-type': 'image/webp', [VERIFIED_HASH_HEADER]: hash },
      })).then(() => trimMediaCache(imageCache)).catch(() => undefined);
      return body;
    };
    let body = await verify(await assetCache?.match(source.href), true)
      ?? await verify(await imageCache?.match(source.href), true);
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
