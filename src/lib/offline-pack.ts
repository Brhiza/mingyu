import {
  hasOfflineAssetType, parseOfflineManifest, totalBytes, type OfflineDownloadProgress, type OfflineInspectionOptions,
  type OfflinePackScope, type OfflinePackStatus, type PwaOfflineAssetItem, type PwaOfflineManifest,
} from './offline-manifest-rules';
import { isStructuredDataShardPath, isValidDataShard, matchesQizhengShardDigest } from '../data/loaders/data-shard-validation';
import { warnDev } from './dev-log';
import { withDeadline, waitFor } from './abort';
import { isQuotaExceededError } from './storage-quota';

const manifestUrl = '/pwa-offline-manifest.json';
const shellCacheName = (version: string) => `mingyu-v2-static-${version}`;
const packCacheName = (version: string) => `mingyu-v2-runtime-${version}`;
const log = (error: unknown) => warnDev('pwa', 'PWA 操作失败', error);

function cancelResponseBody(response: Response | undefined): void {
  try {
    const body = response?.body;
    if (body && !body.locked && typeof body.cancel === 'function') {
      void Promise.resolve(body.cancel()).catch(() => undefined);
    }
  } catch {
    // Ignore test mock responses or already-consumed streams.
  }
}

export async function fetchOfflineManifest(fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<PwaOfflineManifest | null> {
  return withDeadline(async (signal) => {
    const response = await fetcher(manifestUrl, { cache: 'no-store', signal });
    if (!response.ok) {
      cancelResponseBody(response);
      return null;
    }
    return parseOfflineManifest(await response.json());
  }, signal).catch((error) => { log(error); return null; });
}
async function validAsset(url: string, response: Response | undefined, deep = false): Promise<boolean> {
  if (!hasOfflineAssetType(url, response)) return false;
  if (!deep) return true;
  try {
    // A zero-byte 200 response still has a ReadableStream and can have the expected MIME.
    if (!url.endsWith('.json')) return (await response.clone().arrayBuffer()).byteLength > 0;
    if (url.startsWith('/qizheng-period-data/') && !await matchesQizhengShardDigest(response, url.split('/').at(-1)!)) return false;
    const data: unknown = await response.clone().json();
    return !isStructuredDataShardPath(url) || isValidDataShard(url, data);
  } catch (error) { log(error); return false; }
}
async function openPackCaches(storage: CacheStorage, version: string) {
  const names = await storage.keys();
  const open = (key: string) => names.includes(key) ? storage.open(key) : undefined;
  return { shell: await open(shellCacheName(version)), pack: await open(packCacheName(version)) };
}
export async function inspectOfflinePackStatus(
  manifest: PwaOfflineManifest, cacheStorage: CacheStorage | undefined = globalThis.caches, options: OfflineInspectionOptions = {},
): Promise<OfflinePackStatus> {
  const { scope, signal, deepVerify } = options;
  if (signal?.aborted) throw signal.reason;
  const buckets = cacheStorage && await openPackCaches(cacheStorage, manifest.version);
  const count = async (items: PwaOfflineAssetItem[]) => {
    const hits: PwaOfflineAssetItem[] = [];
    for (const item of items) {
      if (signal?.aborted) throw signal.reason;
      const hit = await buckets?.shell?.match(item.url) ?? await buckets?.pack?.match(item.url);
      try {
        if (await validAsset(item.url, hit, deepVerify)) hits.push(item);
      } finally {
        cancelResponseBody(hit);
      }
    }
    return { count: hits.length, bytes: totalBytes(hits) };
  };
  const core = await count(scope === 'characters' ? [] : manifest.coreAssets);
  const chars = await count(scope === 'core' ? [] : manifest.characterAssets);
  return { coreCached: core.count, coreTotal: manifest.coreAssets.length, coreCachedBytes: core.bytes,
    characterCached: chars.count, characterTotal: manifest.characterAssets.length, characterCachedBytes: chars.bytes };
}
export async function downloadOfflinePack(
  manifest: PwaOfflineManifest, scope: OfflinePackScope, onProgress?: (progress: OfflineDownloadProgress) => void,
  options?: { signal?: AbortSignal; fetcher?: typeof fetch; cacheStorage?: CacheStorage; concurrency?: number; onQuotaExceeded?: () => void },
): Promise<{ downloaded: number; skipped: number; failed: number }> {
  const storage = options?.cacheStorage ?? globalThis.caches;
  const items = scope === 'core' ? manifest.coreAssets : manifest.characterAssets;
  const result = { downloaded: 0, skipped: 0, failed: 0 };
  if (!storage) return { ...result, failed: items.length };
  if (!items.length) return result;
  const { shell, pack: cached } = await openPackCaches(storage, manifest.version);
  if (options?.signal?.aborted) return result;
  const pack = cached ?? await storage.open(packCacheName(manifest.version));
  const batch = new AbortController(), { signal } = batch;
  const abort = () => batch.abort(options?.signal?.reason);
  if (options?.signal?.aborted) abort();
  else options?.signal?.addEventListener('abort', abort, { once: true, signal });
  const progress = { completed: 0, total: items.length, completedBytes: 0, totalBytes: totalBytes(items) };
  let cursor = 0;
  const consume = async () => {
    while (!signal.aborted && cursor < items.length) {
      const { url, bytes } = items[cursor++];
      try {
        const hit = await shell?.match(url) ?? await pack.match(url);
        let hitValid = false;
        try {
          hitValid = await validAsset(url, hit, true);
        } finally {
          cancelResponseBody(hit);
        }
        if (hitValid) { result.skipped++; continue; }
        if (signal.aborted) throw signal.reason;
        const downloaded = await withDeadline(async (signal) => {
          let accepted = false;
          const responsePromise = (options?.fetcher ?? fetch)(url, { cache: 'no-store', signal });
          void responsePromise.then((late) => {
            if (!accepted && signal.aborted) cancelResponseBody(late);
          }, () => undefined);
          const response = await waitFor(responsePromise, signal);
          accepted = true;
          let stored = false;
          try {
            if (!await waitFor(validAsset(url, response, true), signal)) return false;
            if (signal.aborted) throw signal.reason;
            await pack.put(url, response);
            stored = true;
            return true;
          } finally {
            if (!stored) cancelResponseBody(response);
          }
        }, signal);
        result[downloaded ? 'downloaded' : 'failed']++;
      } catch (error) {
        if (signal.aborted) return;
        result.failed++;
        log(error);
        if (isQuotaExceededError(error)) {
          batch.abort();
          options?.onQuotaExceeded?.();
        }
      } finally {
        if (!signal.aborted) {
          progress.completed++;
          progress.completedBytes += bytes;
          onProgress?.({ ...progress });
        }
      }
    }
  };
  try {
    onProgress?.({ ...progress });
    const concurrency = Math.max(1, Math.floor(options?.concurrency ?? 6) || 1);
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, consume));
    return result;
  } finally { batch.abort(); }
}
export async function hasControlledOfflineShell(
  version: string, workerContainer: Pick<ServiceWorkerContainer, 'controller'> | undefined, signal?: AbortSignal, options?: { repair?: boolean },
): Promise<boolean> {
  const worker = workerContainer?.controller;
  if (!worker || signal?.aborted || typeof MessageChannel === 'undefined') return false;
  const { port1, port2 } = new MessageChannel();
  return withDeadline((signal) => new Promise<boolean>((resolve) => {
    signal.addEventListener('abort', () => resolve(false), { once: true });
    port1.onmessage = ({ data }) => resolve(workerContainer?.controller === worker && data?.version === version && data?.shell === true);
    worker.postMessage({ type: 'CHECK_OFFLINE_SHELL' }, [port2]);
  }), signal, options?.repair ? 15_000 : 2000)
    .catch((error) => { log(error); return false; }).finally(() => { port1.close(); port2.close(); });
}

interface OfflinePackEnvironment {
  workers: () => ServiceWorkerContainer | undefined;
  online: () => boolean;
  standalone: () => boolean;
  connection: () => { effectiveType?: string } | undefined;
  shouldAllowAutoOfflineWarm: () => boolean;
  updateSnapshot: (patch: { offlinePhase: 'idle' | 'syncing' | 'ready' | 'paused'; offlinePercent: number }) => void;
  onQuotaExceeded?: () => void;
}

function pruneObsoleteSwCaches(workerContainer: ServiceWorkerContainer | undefined) {
  const worker = workerContainer?.controller;
  if (!worker || typeof worker.postMessage !== 'function') return;
  if (typeof MessageChannel === 'function') {
    const { port1, port2 } = new MessageChannel();
    try { worker.postMessage({ type: 'PRUNE_OBSOLETE_CACHES' }, [port2]); } catch {}
    finally { port1.close(); port2.close(); }
    return;
  }
  try { worker.postMessage({ type: 'PRUNE_OBSOLETE_CACHES' }); } catch {}
}

export function createOfflinePackManager({
  workers, online, standalone, connection, shouldAllowAutoOfflineWarm, updateSnapshot, onQuotaExceeded,
}: OfflinePackEnvironment) {
  let warmup: { controller: AbortController; done: Promise<void> } | undefined;
  let clearing: Promise<void> | undefined;
  let autoPaused = false;

  async function prepareOfflinePack(manual = true): Promise<void> {
    if (!globalThis.caches || !workers()?.controller || (!manual && autoPaused)) return;
    if (warmup?.controller.signal.aborted) await warmup.done;
    if (clearing) await clearing.catch(log);
    if (warmup || (!manual && autoPaused)) return warmup?.done;
    if (manual) autoPaused = false;
    const controller = new AbortController();
    const { signal } = controller;
    const done = (async () => {
      const manifest = await fetchOfflineManifest(fetch, signal);
      if (!manifest || !await hasControlledOfflineShell(manifest.version, workers(), signal))
        throw new Error('当前版本的离线清单或应用壳不可用。');
      pruneObsoleteSwCaches(workers());
      const { coreCached, coreTotal } = await inspectOfflinePackStatus(manifest, caches, { scope: 'core', signal, deepVerify: true });
      let ready = coreCached === coreTotal;
      if (!ready && (manual ? online() : shouldAllowAutoOfflineWarm())) {
        const result = await downloadOfflinePack(manifest, 'core', ({ completed, total }) =>
          updateSnapshot({ offlinePhase: 'syncing', offlinePercent: Math.round(completed / total * 100) }), { signal, concurrency: 2, onQuotaExceeded });
        ready = result.downloaded + result.skipped === coreTotal;
      }
      if (signal.aborted) return;
      updateSnapshot({ offlinePhase: ready ? 'ready' : 'paused', offlinePercent: ready ? 100 : 0 });
      if (ready && standalone() && shouldAllowAutoOfflineWarm() && connection()?.effectiveType !== '3g')
        await downloadOfflinePack(manifest, 'characters', undefined, { signal, concurrency: 2, onQuotaExceeded });
    })().catch((error) => {
      if (signal.aborted) return;
      log(error);
      updateSnapshot({ offlinePhase: 'paused', offlinePercent: 0 });
    }).finally(() => { warmup = undefined; });
    warmup = { controller, done };
    return done;
  }
  async function clearOfflinePackCache(cacheStorage: CacheStorage | undefined = globalThis.caches): Promise<void> {
    if (clearing) return clearing;
    autoPaused = true;
    warmup?.controller.abort();
    clearing = (async () => {
      await warmup?.done;
      const keys = await cacheStorage?.keys() ?? [];
      await Promise.all(keys.filter((key) => /^mingyu-v2-(?:runtime-|media-|data-v1$)/.test(key)).map((key) => cacheStorage?.delete(key)));
      pruneObsoleteSwCaches(workers());
      updateSnapshot({ offlinePhase: 'idle', offlinePercent: 0 });
    })().finally(() => { clearing = undefined; });
    return clearing;
  }
  return { abortWarmup: () => warmup?.controller.abort(), prepareOfflinePack, clearOfflinePackCache };
}
