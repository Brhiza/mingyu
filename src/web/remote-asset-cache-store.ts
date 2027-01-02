import { createClientId } from '../lib/client-id';
import {
  ASSET_CACHE_NAME,
  makeAbortError,
  packagePrefix,
  readResponseBytes,
  REMOTE_MANIFEST_PATH,
  throwIfAborted,
  type RemoteAssetFile,
  type RemoteAssetManifest,
  type RemoteAssetPackage,
} from './remote-asset-manifest';
import { buildRemoteAssetUrl, manifestFilesForOrigin } from './remote-asset-state';

export const VERIFIED_HASH_HEADER = 'x-mingyu-verified-asset-sha256';

export function isAssetResponse(file: RemoteAssetFile, response: Response | undefined): boolean {
  const contentType = response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  return response?.status === 200 && response.body !== null &&
    contentType === (file.path.endsWith('.webp') ? 'image/webp' : 'application/json');
}

export function isCachedAsset(file: RemoteAssetFile, response: Response | undefined): boolean {
  return isAssetResponse(file, response) && response?.headers.get(VERIFIED_HASH_HEADER) === file.hash;
}

async function cleanupOutdatedCacheEntries(cache: Cache, origin: string): Promise<void> {
  const files = manifestFilesForOrigin(origin);
  if (!files) return;
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (url.origin !== origin || url.pathname === REMOTE_MANIFEST_PATH) continue;
    if (url.searchParams.get('asset') !== files.get(url.pathname)?.hash) await cache.delete(request);
  }
}

export async function openCurrentAssetCache(storage: CacheStorage, origin: string): Promise<Cache> {
  const cache = await storage.open(ASSET_CACHE_NAME);
  await cleanupOutdatedCacheEntries(cache, origin);
  return cache;
}

export class AssetCacheScope {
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

export function assetCacheScope(storage: CacheStorage, packageId = '', origin = ''): AssetCacheScope {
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

// Same-tab mutex queue + best-effort short-lived IDB coordination without
// spinning readwrite transactions while Cache Storage I/O is pending.
let localCacheQueue: Promise<unknown> = Promise.resolve();
const REMOTE_CACHE_OPEN_TIMEOUT_MS = 3000;

async function withLocalCacheQueue<T>(work: () => Promise<T>): Promise<T> {
  const prev = localCacheQueue.catch(() => undefined);
  const current = prev.then(work);
  localCacheQueue = current;
  return await current;
}

async function openRemoteCacheDb(database: IDBFactory): Promise<IDBDatabase | null> {
  return await new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) {
        db?.close();
        return;
      }
      settled = true;
      globalThis.clearTimeout(timer);
      resolve(db);
    };
    const timer = globalThis.setTimeout(() => finish(null), REMOTE_CACHE_OPEN_TIMEOUT_MS);
    try {
      const open = database.open(REMOTE_CACHE_COORDINATION, 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('lock')) {
          open.result.createObjectStore('lock');
        }
      };
      open.onblocked = () => finish(null);
      open.onerror = () => finish(null);
      open.onsuccess = () => {
        const db = open.result;
        db.onversionchange = () => db.close();
        finish(db);
      };
    } catch {
      finish(null);
    }
  });
}

async function withRemoteCacheTransaction<T>(database: IDBFactory, work: () => Promise<T>): Promise<T> {
  return await withLocalCacheQueue(async () => {
    const db = await openRemoteCacheDb(database);
    if (!db) return await work();
    try {
      const token = createClientId('lock');
      const tx = db.transaction('lock', 'readwrite');
      const store = tx.objectStore('lock');
      store.put({ token, at: Date.now() }, 'lease');
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
      return await work();
    } finally {
      db.close();
    }
  });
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

export function captureAssetCacheAccess(storage: CacheStorage, packageId: string, origin: string) {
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

export type AssetCacheAccess = ReturnType<typeof captureAssetCacheAccess>;

export function cachePackageManifest(
  cache: Cache, cacheAccess: AssetCacheAccess, origin: string, manifest: RemoteAssetManifest,
) {
  return cacheAccess.put(cache, `${origin}${REMOTE_MANIFEST_PATH}`, new Response(JSON.stringify(manifest), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  }));
}

export async function scanPackageCache(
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

export function evictRemoteCaches<T>(
  storage: CacheStorage,
  scope: AssetCacheScope,
  prefix: string,
  remove: () => Promise<T>,
  onEvict?: () => void,
): Promise<T> {
  const worker = notifyRemoteImageEviction(prefix);
  return scope.evict(async () => {
    onEvict?.();
    await worker;
    return withRemoteCacheLock('exclusive', async () => {
      await invalidateRemoteGeneration(storage, prefix);
      return remove();
    });
  });
}

export async function fetchAndCacheFiles(
  files: readonly RemoteAssetFile[],
  options: {
    origin: string;
    cache: Cache;
    cacheAccess: AssetCacheAccess;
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
