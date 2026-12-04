import { createClientId } from '../lib/client-id';
import { warnDev } from '../lib/dev-log';
import { readDatabaseRequest } from './browser-storage';
import {
  ASSET_CACHE_NAME, REMOTE_IMAGE_CACHE_NAME, REMOTE_MANIFEST_PATH, buildRemoteAssetUrl, formatAssetPackageLabel,
  getAssetOrigin, isDevLocalAssetMode, isEssentialSkinAssetPath, loadAssetManifest, makeAbortError, manifestFilesForOrigin,
  openOptionalCache, packagePrefix, readResponseBytes, throwIfAborted,
  type AssetSyncOptions, type CachedAssetPackageStat, type RemoteAssetFile, type RemoteAssetManifest, type RemoteAssetPackage,
} from './remote-assets';

async function cleanupOutdatedCacheEntries(cache: Cache, origin: string): Promise<void> {
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (url.origin !== origin || url.pathname === REMOTE_MANIFEST_PATH) continue;
    const files = manifestFilesForOrigin(origin);
    if (!files) return;
    if (url.searchParams.get('asset') !== files.get(url.pathname)?.hash) await cache.delete(request);
  }
}

async function openCurrentAssetCache(storage: CacheStorage, origin: string): Promise<Cache> {
  const cache = await storage.open(ASSET_CACHE_NAME);
  await cleanupOutdatedCacheEntries(cache, origin);
  return cache;
}

const VERIFIED_HASH_HEADER = 'x-mingyu-verified-asset-sha256';

function isAssetResponse(file: RemoteAssetFile, response: Response | undefined): boolean {
  const contentType = response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  return response?.status === 200 && response.body !== null &&
    contentType === (file.path.endsWith('.webp') ? 'image/webp' : 'application/json');
}

function isCachedAsset(file: RemoteAssetFile, response: Response | undefined): boolean {
  return isAssetResponse(file, response) && response?.headers.get(VERIFIED_HASH_HEADER) === file.hash;
}

class AssetCacheScope {
  generation = 0;
  evictions = 0;
  readonly writes = new Set<Promise<void>>();

  async evict<T>(remove: () => Promise<T>): Promise<T> {
    this.generation++;
    this.evictions++;
    try {
      // Cache.put cannot be cancelled once started. Finish those writes before deleting.
      await Promise.allSettled(this.writes);
      return await remove();
    } finally {
      this.evictions--;
    }
  }
}

const cacheScopes = new WeakMap<CacheStorage, Map<string, AssetCacheScope>>();

function assetCacheScope(storage: CacheStorage, packageId = '', origin = ''): AssetCacheScope {
  let scopes = cacheScopes.get(storage);
  if (!scopes) cacheScopes.set(storage, scopes = new Map());
  const key = JSON.stringify([packageId, origin]);
  let scope = scopes.get(key);
  if (!scope) scopes.set(key, scope = new AssetCacheScope());
  return scope;
}

// The page and the classic service worker share these Cache Storage keys and lock.
const REMOTE_CACHE_COORDINATION = 'mingyu-remote-cache-coordination-v1';
const remoteGenerationUrl = (prefix: string) =>
  `https://mingyu-cache.invalid/remote-generation/${encodeURIComponent(prefix)}`;

// A readwrite IndexedDB transaction provides the same exclusion on browsers
// without Web Locks. Keep it active until Cache Storage finishes the mutation.
async function withRemoteCacheTransaction<T>(database: IDBFactory, work: () => Promise<T>): Promise<T> {
  const open = database.open(REMOTE_CACHE_COORDINATION, 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('lock');
  };
  const db = await readDatabaseRequest(open);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('lock', 'readwrite');
      const store = tx.objectStore('lock');
      let result: Promise<T> | undefined;
      let settled = false;
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(result!);
      const keepAlive = () => {
        store.get('cache').onsuccess = () => {
          if (!result) {
            result = work();
            void result.then(() => { settled = true; }, () => { settled = true; });
          }
          if (!settled) keepAlive();
        };
      };
      keepAlive();
    });
  } finally {
    db.close();
  }
}

async function withRemoteCacheLock<T>(mode: LockMode, work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request === 'function') return await locks.request(REMOTE_CACHE_COORDINATION, { mode }, work);
  return typeof indexedDB !== 'undefined' ? withRemoteCacheTransaction(indexedDB, work) : work();
}

async function remoteGeneration(storage: CacheStorage, prefix: string): Promise<string> {
  const states = await storage.open(REMOTE_CACHE_COORDINATION);
  const entries = await Promise.all(['', prefix].map((key) => states.match(remoteGenerationUrl(key))));
  return entries.map((response) => response?.headers.get('x-mingyu-generation') ?? '').join(':');
}

async function invalidateRemoteGeneration(storage: CacheStorage, prefix: string): Promise<void> {
  const states = await storage.open(REMOTE_CACHE_COORDINATION);
  await states.put(remoteGenerationUrl(prefix), new Response(null, {
    headers: { 'x-mingyu-generation': createClientId('evict') },
  }));
}

function captureAssetCacheAccess(storage: CacheStorage, packageId: string, origin: string) {
  const scopes = [assetCacheScope(storage), assetCacheScope(storage, packageId), assetCacheScope(storage, packageId, origin)];
  const prefix = packagePrefix(packageId) ?? '';
  const captured = remoteGeneration(storage, prefix);
  // A cache provider may fail before there is a network response to cache.
  void captured.catch(() => {});
  const allowed = scopes.every((scope) => scope.evictions === 0);
  const generations = scopes.map((scope) => scope.generation);
  const isCurrent = () => allowed && scopes.every((scope, i) => scope.evictions === 0 && scope.generation === generations[i]);
  const check = () => { if (!isCurrent()) throw makeAbortError(); };
  return {
    isCurrent,
    check,
    async ready() {
      await captured;
      check();
    },
    async put(cache: Cache, url: string, response: Response) {
      const generation = await captured;
      const pending = withRemoteCacheLock('shared', async () => {
        check();
        if (await remoteGeneration(storage, prefix) !== generation) throw makeAbortError();
        check();
        await cache.put(url, response);
      });
      for (const scope of scopes) scope.writes.add(pending);
      try {
        await pending;
        check();
      } finally {
        for (const scope of scopes) scope.writes.delete(pending);
      }
    },
  };
}

function cachePackageManifest(cache: Cache, cacheAccess: ReturnType<typeof captureAssetCacheAccess>, origin: string, manifest: RemoteAssetManifest) {
  return cacheAccess.put(cache, `${origin}${REMOTE_MANIFEST_PATH}`, new Response(JSON.stringify(manifest), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  }));
}

async function fetchAndCacheFiles(
  files: readonly RemoteAssetFile[],
  options: {
    origin: string;
    cache: Cache;
    cacheAccess: ReturnType<typeof captureAssetCacheAccess>;
    fetcher: typeof fetch;
    signal?: AbortSignal;
    concurrency?: number;
    onFileDone?: (file: RemoteAssetFile) => void;
  },
): Promise<number> {
  if (!files.length) return 0;
  if (globalThis.navigator?.onLine === false) {
    throw new Error('当前处于离线状态，无法下载皮肤资源');
  }
  const controller = new AbortController();
  const abortBatch = () => controller.abort();
  throwIfAborted(options.signal);
  options.signal?.addEventListener('abort', abortBatch, { once: true });
  let cursor = 0;
  let downloaded = 0;
  const workerCount = Math.min(options.concurrency ?? 8, files.length);
  const worker = async () => {
    while (cursor < files.length) {
      throwIfAborted(controller.signal);
      options.cacheAccess.check();
      const file = files[cursor++];
      if (!file) return;
      const url = buildRemoteAssetUrl(file.path, file.hash, options.origin);
      const response = await options.fetcher(url, {
        cache: 'force-cache',
        mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!isAssetResponse(file, response)) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error(`资源下载失败（${response.status}）：${file.path}`);
      }
      const content = await readResponseBytes(response, file.bytes, `资源校验失败，超出字节上限：${file.path}`, controller.signal);
      if (content.byteLength !== file.bytes) throw new Error(`资源校验失败：${file.path}`);
      options.cacheAccess.check();
      const digest = await crypto.subtle.digest('SHA-256', content);
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (!hash.startsWith(file.hash)) {
        throw new Error(`资源校验失败：${file.path}`);
      }
      throwIfAborted(controller.signal);
      await options.cacheAccess.put(options.cache, url, new Response(content, {
        headers: {
          'content-type': response.headers.get('content-type')!,
          [VERIFIED_HASH_HEADER]: file.hash,
        },
      }));
      throwIfAborted(controller.signal);
      downloaded += 1;
      options.onFileDone?.(file);
    }
  };
  let firstError: { cause: unknown } | undefined;
  try {
    await Promise.all(Array.from({ length: workerCount }, () => worker().catch((error) => {
      firstError ??= { cause: error };
      controller.abort();
    })));
    if (firstError) throw firstError.cause;
    throwIfAborted(controller.signal);
  } finally {
    options.signal?.removeEventListener('abort', abortBatch);
  }
  return downloaded;
}

async function scanPackageCache(
  assetPackage: RemoteAssetPackage, origin: string, cache: Cache, signal?: AbortSignal,
  cachedImages?: { urls: ReadonlySet<string>; cache: Cache | null },
) {
  const pending: Array<{ file: RemoteAssetFile; index: number }> = [];
  let cachedBytes = 0;
  for (const [index, file] of assetPackage.files.entries()) {
    throwIfAborted(signal);
    const url = buildRemoteAssetUrl(file.path, file.hash, origin);
    const cached = (!cachedImages || cachedImages.urls.has(url)) && (
      isCachedAsset(file, await cache.match(url)) ||
      (cachedImages?.cache && isCachedAsset(file, await cachedImages.cache.match(url)))
    );
    if (cached) cachedBytes += file.bytes;
    else pending.push({ file, index });
  }
  return { pending, cachedBytes, cachedFiles: assetPackage.files.length - pending.length };
}

type PackageSource = { origin: string; cacheStorage: CacheStorage; fetcher: typeof fetch };
async function fetchPackage(
  packageId: string, source: PackageSource, access: ReturnType<typeof captureAssetCacheAccess>, signal?: AbortSignal,
) {
  await access.ready();
  const manifest = await loadAssetManifest(source);
  throwIfAborted(signal);
  access.check();
  const assetPackage = manifest?.packages[packageId];
  return manifest && assetPackage ? { manifest, assetPackage } : null;
}

function packageSource(options: AssetSyncOptions, origin = getAssetOrigin(options.origin)): PackageSource | undefined {
  const cacheStorage = options.cacheStorage ?? globalThis.caches;
  const fetcher = options.fetcher ?? globalThis.fetch;
  if (origin && cacheStorage && typeof fetcher === 'function') return { origin, fetcher, cacheStorage };
}

async function openAndScanPackage(
  source: PackageSource, assetPackage: RemoteAssetPackage, access: ReturnType<typeof captureAssetCacheAccess>,
  signal?: AbortSignal,
) {
  const cache = await openCurrentAssetCache(source.cacheStorage, source.origin);
  throwIfAborted(signal);
  access.check();
  return { cache, ...await scanPackageCache(assetPackage, source.origin, cache, signal) };
}

export async function ensureAssetPackage(
  packageId: string,
  options: AssetSyncOptions = {},
): Promise<{ ok: boolean; downloaded: number; totalFiles: number; reason?: string }> {
  throwIfAborted(options.signal);
  const origin = getAssetOrigin(options.origin);
  const unavailable = (reason: string) => ({ ok: false, downloaded: 0, totalFiles: 0, reason });
  if (!origin) return unavailable('未配置远程资源源地址');
  const source = packageSource(options, origin);
  if (!source) return unavailable('当前环境不支持本地持久化缓存');
  const cacheAccess = captureAssetCacheAccess(source.cacheStorage, packageId, origin);
  const data = await fetchPackage(packageId, source, cacheAccess, options.signal);
  if (!data) return unavailable(`未找到资源包：${packageId}`);
  const { manifest, assetPackage } = data;
  const totalFiles = assetPackage.files.length;
  const totalBytes = assetPackage.bytes;
  const report = (loadedBytes: number, completedFiles: number) => {
    if (!options.signal?.aborted) options.onProgress?.({ packageId, loadedBytes, completedFiles, totalBytes, totalFiles });
  };
  if (isDevLocalAssetMode(options.origin)) {
    report(totalBytes, totalFiles);
    return { ok: true, downloaded: 0, totalFiles };
  }

  const { cache, ...scanned } = await openAndScanPackage(source, assetPackage, cacheAccess, options.signal);
  let loadedBytes = scanned.cachedBytes;
  let completedFiles = scanned.cachedFiles;
  const pending = scanned.pending.map(({ file }) => file);
  pending.sort((a, b) => Number(isEssentialSkinAssetPath(b.path)) - Number(isEssentialSkinAssetPath(a.path)));
  report(loadedBytes, completedFiles);
  throwIfAborted(options.signal);
  cacheAccess.check();

  const downloaded = await fetchAndCacheFiles(pending, {
    origin,
    cache,
    cacheAccess,
    fetcher: source.fetcher,
    signal: options.signal,
    concurrency: 8,
    onFileDone: (file) => {
      loadedBytes += file.bytes;
      report(Math.min(totalBytes, loadedBytes), ++completedFiles);
    },
  });
  throwIfAborted(options.signal);
  await cachePackageManifest(cache, cacheAccess, origin, manifest);
  return { ok: true, downloaded, totalFiles };
}

interface BackgroundWarmup {
  id: string;
  cacheStorage: CacheStorage;
  isCurrent: () => boolean;
  controller: AbortController;
  essentials: Promise<void>;
  done: Promise<void>;
}

let backgroundWarmup: BackgroundWarmup | undefined;
export function cancelBackgroundWarmup(): void {
  backgroundWarmup?.controller.abort();
}

export async function waitForBackgroundWarmup(): Promise<void> {
  await backgroundWarmup?.done;
}

export async function warmAssetPackageInBackground(
  packageId: string,
  options: { origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage } = {},
): Promise<void> {
  const source = packageSource(options);
  if (!source) return;
  const { origin, cacheStorage, fetcher } = source;
  if (isDevLocalAssetMode(options.origin)) {
    await loadAssetManifest({ origin, fetcher }).catch(() => null);
    return;
  }
  if (globalThis.navigator?.onLine === false) return;

  const cacheAccess = captureAssetCacheAccess(cacheStorage, packageId, origin);
  if (!cacheAccess.isCurrent()) return;
  const requestId = `${origin}:${packageId}`;
  const previous = backgroundWarmup;
  const previousCurrent = previous?.isCurrent() ? previous : undefined;
  if (previousCurrent?.id === requestId && previousCurrent.cacheStorage === cacheStorage &&
      !previousCurrent.controller.signal.aborted) return previousCurrent.essentials;
  previous?.controller.abort();
  const controller = new AbortController();
  let essentialsReady!: () => void;
  const essentials = new Promise<void>((resolve) => { essentialsReady = resolve; });

  const done = (async () => {
    try {
      await previousCurrent?.done;
      throwIfAborted(controller.signal);
      const data = await fetchPackage(packageId, source, cacheAccess, controller.signal);
      if (!data) return;
      const { manifest, assetPackage } = data;
      const { cache, pending } = await openAndScanPackage(source, assetPackage, cacheAccess, controller.signal);
      const first: RemoteAssetFile[] = [];
      const rest: RemoteAssetFile[] = [];
      for (const { index, file } of pending) {
        const essential = packageId.startsWith('theme:') ? isEssentialSkinAssetPath(file.path) : index < 2;
        (essential ? first : rest).push(file);
      }
      const syncOptions = { origin, cache, cacheAccess, fetcher, signal: controller.signal };
      await fetchAndCacheFiles(first, { ...syncOptions, concurrency: 4 });
      essentialsReady();
      await fetchAndCacheFiles(rest, { ...syncOptions, concurrency: 6 });
      throwIfAborted(controller.signal);
      await cachePackageManifest(cache, cacheAccess, origin, manifest);
    } catch (err) {
      if (!controller.signal.aborted && cacheAccess.isCurrent()) warnDev('remote-assets', '后台预热远程资源失败', err);
    } finally {
      essentialsReady();
      if (backgroundWarmup?.controller === controller) backgroundWarmup = undefined;
    }
  })();
  backgroundWarmup = { id: requestId, cacheStorage, isCurrent: cacheAccess.isCurrent, controller, essentials, done };
  await essentials;
}

export async function getCachedPackageStats(
  options: { origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage } = {},
): Promise<CachedAssetPackageStat[]> {
  const origin = getAssetOrigin(options.origin);
  const cacheStorage = options.cacheStorage ?? globalThis.caches;
  if (!cacheStorage) return [];

  const assetCache = await cacheStorage.open(ASSET_CACHE_NAME);
  const imageCache = await openOptionalCache(cacheStorage, REMOTE_IMAGE_CACHE_NAME);
  const cachedUrls = new Set([
    ...(await assetCache.keys()).map((req) => req.url),
    ...(imageCache ? (await imageCache.keys()).map((req) => req.url) : []),
  ]);

  if (origin) {
    try {
      const manifest = await loadAssetManifest({ origin, fetcher: options.fetcher, cacheStorage });
      if (manifest) {
        const stats: CachedAssetPackageStat[] = [];
        for (const [packageId, pkg] of Object.entries(manifest.packages)) {
          const { cachedFiles, cachedBytes } = await scanPackageCache(pkg, origin, assetCache, undefined, {
            urls: cachedUrls, cache: imageCache,
          });
          if (cachedFiles) stats.push({
            packageId, label: formatAssetPackageLabel(packageId), cachedFiles, cachedBytes,
            totalFiles: pkg.files.length, totalBytes: pkg.bytes,
          });
        }
        return stats;
      }
    } catch (err) {
      warnDev('remote-assets', '按清单统计缓存失败，回退至路径聚合', err);
    }
  }

  // 无清单时按路径前缀粗略聚合
  const groups = new Map<string, number>();
  for (const urlStr of cachedUrls) {
    try {
      const url = new URL(urlStr);
      if (origin && url.origin !== origin) continue;
      const { pathname } = url;
      if (pathname === REMOTE_MANIFEST_PATH) continue;
      const themeMatch = /^\/divination-themes\/([^/]+)\//.exec(pathname);
      const pkgId = themeMatch ? `theme:${themeMatch[1]}` : 'other';
      groups.set(pkgId, (groups.get(pkgId) ?? 0) + 1);
    } catch {}
  }
  return Array.from(groups.entries()).map(([packageId, count]) => ({
    packageId,
    label: formatAssetPackageLabel(packageId),
    cachedFiles: count,
    totalFiles: count,
    cachedBytes: 0,
    totalBytes: 0,
  }));
}

function notifyRemoteImageEviction(prefix: string): Promise<void> {
  const controller = globalThis.navigator?.serviceWorker?.controller;
  if (!controller) return Promise.resolve();
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = () => {
      clearTimeout(timer);
      port1.close();
      resolve();
    };
    // An older Service Worker may not understand the message yet.
    const timer = setTimeout(finish, 1000);
    port1.onmessage = finish;
    try { controller.postMessage({ type: 'MINGYU_EVICT_REMOTE_IMAGES', prefix }, [port2]); }
    catch { port2.close(); finish(); }
  });
}

function evictRemoteCaches<T>(
  storage: CacheStorage, scope: AssetCacheScope, prefix: string, remove: () => Promise<T>,
): Promise<T> {
  const worker = notifyRemoteImageEviction(prefix);
  return scope.evict(async () => {
    if (backgroundWarmup?.cacheStorage === storage && !backgroundWarmup.isCurrent()) cancelBackgroundWarmup();
    await worker;
    return withRemoteCacheLock('exclusive', async () => {
      await invalidateRemoteGeneration(storage, prefix);
      return remove();
    });
  });
}

export async function deleteCachedPackage(
  packageId: string,
  options: { origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage } = {},
): Promise<number> {
  const cacheStorage = options.cacheStorage ?? globalThis.caches;
  if (!cacheStorage) return 0;

  const prefix = packagePrefix(packageId);
  if (!prefix) return 0;
  const origin = getAssetOrigin(options.origin);
  return evictRemoteCaches(cacheStorage, assetCacheScope(cacheStorage, packageId, origin), prefix, async () => {
    const activeCaches = await Promise.all([
      openOptionalCache(cacheStorage, ASSET_CACHE_NAME),
      openOptionalCache(cacheStorage, REMOTE_IMAGE_CACHE_NAME),
    ]);
    let removed = 0;
    for (const bucket of activeCaches) {
      if (!bucket) continue;
      for (const request of await bucket.keys()) {
        const url = new URL(request.url);
        if ((!origin || url.origin === origin) && url.pathname.startsWith(prefix) && await bucket.delete(request)) {
          removed++;
        }
      }
    }
    return removed;
  });
}

export async function clearAllCachedPackages(
  options: { cacheStorage?: CacheStorage } = {},
): Promise<boolean> {
  const cacheStorage = options.cacheStorage ?? globalThis.caches;
  if (!cacheStorage) return false;
  return evictRemoteCaches(cacheStorage, assetCacheScope(cacheStorage), '', async () => {
    const deleted = await Promise.all([
      cacheStorage.delete(ASSET_CACHE_NAME),
      cacheStorage.delete(REMOTE_IMAGE_CACHE_NAME),
    ]);
    return deleted.some(Boolean);
  });
}
