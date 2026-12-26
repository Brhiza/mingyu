import { warnDev } from '../lib/dev-log';
import {
  ASSET_CACHE_NAME,
  isEssentialSkinAssetPath,
  openOptionalCache,
  packagePrefix,
  REMOTE_IMAGE_CACHE_NAME,
  REMOTE_MANIFEST_PATH,
  throwIfAborted,
  type AssetSyncOptions,
  type CachedAssetPackageStat,
  type RemoteAssetFile,
  type RemoteAssetPackage,
} from './remote-asset-manifest';
import {
  formatAssetPackageLabel,
  getAssetOrigin,
  isDevLocalAssetMode,
  loadAssetManifest,
} from './remote-asset-state';
import {
  assetCacheScope,
  cachePackageManifest,
  captureAssetCacheAccess,
  evictRemoteCaches,
  fetchAndCacheFiles,
  openCurrentAssetCache,
  scanPackageCache,
  type AssetCacheAccess,
} from './remote-asset-cache-store';

type PackageSource = { origin: string; cacheStorage: CacheStorage; fetcher: typeof fetch };

async function fetchPackage(
  packageId: string, source: PackageSource, access: AssetCacheAccess, signal?: AbortSignal,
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
  return undefined;
}

async function openAndScanPackage(
  source: PackageSource, assetPackage: RemoteAssetPackage, access: AssetCacheAccess, signal?: AbortSignal,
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

function cancelInvalidatedWarmup(storage: CacheStorage): void {
  if (backgroundWarmup?.cacheStorage === storage && !backgroundWarmup.isCurrent()) {
    cancelBackgroundWarmup();
  }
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
  return evictRemoteCaches(
    cacheStorage,
    assetCacheScope(cacheStorage, packageId, origin),
    prefix,
    async () => {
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
    },
    () => cancelInvalidatedWarmup(cacheStorage),
  );
}

export async function clearAllCachedPackages(
  options: { cacheStorage?: CacheStorage } = {},
): Promise<boolean> {
  const cacheStorage = options.cacheStorage ?? globalThis.caches;
  if (!cacheStorage) return false;
  return evictRemoteCaches(
    cacheStorage,
    assetCacheScope(cacheStorage),
    '',
    async () => {
      const deleted = await Promise.all([
        cacheStorage.delete(ASSET_CACHE_NAME),
        cacheStorage.delete(REMOTE_IMAGE_CACHE_NAME),
      ]);
      return deleted.some(Boolean);
    },
    () => cancelInvalidatedWarmup(cacheStorage),
  );
}
