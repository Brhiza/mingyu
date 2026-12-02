import { isCompleteOfflineCore, isOfflineManifestItem } from '../shared/offline-manifest-rules';
import { toast } from '../components/ui/toast';
import { createClientId } from './client-id';

export type PwaInstallPlatform =
  | 'standalone'
  | 'native-prompt'
  | 'ios-safari'
  | 'ios-other'
  | 'in-app'
  | 'unsupported';

export type OfflineSyncPhase = 'idle' | 'syncing' | 'ready' | 'paused';

export interface PwaSnapshot {
  isStandalone: boolean;
  isOnline: boolean;
  canNativeInstall: boolean;
  installPlatform: PwaInstallPlatform;
  updateAvailable: boolean;
  checkingUpdate: boolean;
  swReady: boolean;
  persistedStorage: boolean | null;
  offlinePhase: OfflineSyncPhase;
  offlinePercent: number;
}

export interface PwaOfflineAssetItem {
  url: string;
  bytes: number;
}

export interface PwaOfflineManifest {
  version: string;
  coreCount: number;
  coreBytes: number;
  characterCount: number;
  characterBytes: number;
  coreAssets: PwaOfflineAssetItem[];
  shellAssets?: string[];
  characterAssets: PwaOfflineAssetItem[];
}

export interface OfflinePackStatus {
  coreCached: number;
  coreTotal: number;
  coreCachedBytes: number;
  characterCached: number;
  characterTotal: number;
  characterCachedBytes: number;
}

type OfflinePackScope = 'core' | 'characters';
type OfflineSyncMessage = { type: 'cleared' } | { type: 'ready'; version: string };
type SharedOfflineReady = { version: string; source: 'storage' | 'broadcast' };

interface OfflineInspectionOptions {
  scope?: OfflinePackScope;
  signal?: AbortSignal;
  deepVerify?: boolean;
}

export interface OfflineDownloadProgress {
  completed: number;
  total: number;
  completedBytes: number;
  totalBytes: number;
}

export interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DATA_CACHE_NAME = 'mingyu-v2-data-v1';
const OFFLINE_MANIFEST_URL = '/pwa-offline-manifest.json';
const SHELL_INTEGRITY_URL = '/_mingyu/cache-shell-integrity';
const SHELL_HASH_HEADER = 'x-mingyu-shell-sha256';
const VALIDATED_JSON_VERSION_HEADER = 'x-mingyu-validated-json-version';
const OFFLINE_READY_VERSION_KEY = 'mingyu.pwa.offlineReadyVersion';
const CHARS_READY_VERSION_KEY = 'mingyu.pwa.charsReadyVersion';
const OFFLINE_CACHE_CLEAR_KEY = 'mingyu.pwa.offlineCacheClear';
const OFFLINE_SYNC_CHANNEL_NAME = 'mingyu-pwa-offline-sync';
const OFFLINE_PACK_LOCK_NAME = 'mingyu-pwa-offline-pack';
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const AUTO_OFFLINE_DELAY_MS = 4000;
const SCHEMA_VALIDATED_DATASETS = [
  'yilin',
  'zhuge-signs',
  'ssgw-data',
  'bazi-climate-rules',
  'bazi-climate-details',
  'zhouyi-texts',
  'zhouyi-wings',
] as const satisfies readonly import('../static-data').StaticDatasetName[];

function readNavigatorConnection(): NetworkConnectionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { connection?: NetworkConnectionLike };
  return nav.connection ?? null;
}

export function shouldAllowAutoOfflineWarm(
  conn?: NetworkConnectionLike | null,
  isOnline: boolean = readIsOnline(),
): boolean {
  if (!isOnline) return false;
  const effectiveConn = conn === undefined ? readNavigatorConnection() : conn;
  if (!effectiveConn) return true;
  if (effectiveConn.saveData) return false;
  if (effectiveConn.effectiveType === '2g' || effectiveConn.effectiveType === 'slow-2g') {
    return false;
  }
  return true;
}

function shouldAllowAutoCharacterWarm(
  conn?: NetworkConnectionLike | null,
  isOnline: boolean = readIsOnline(),
): boolean {
  if (!shouldAllowAutoOfflineWarm(conn, isOnline)) return false;
  const effectiveConn = conn === undefined ? readNavigatorConnection() : conn;
  if (effectiveConn?.effectiveType === '3g') return false;
  return true;
}

export function detectPwaInstallPlatform(env?: {
  userAgent?: string;
  maxTouchPoints?: number;
  isStandalone?: boolean;
  hasDeferredPrompt?: boolean;
}): PwaInstallPlatform {
  const isStandalone = env?.isStandalone ?? readIsStandalone();
  if (isStandalone) return 'standalone';

  const hasDeferredPrompt = env?.hasDeferredPrompt ?? Boolean(deferredInstallPrompt);
  if (hasDeferredPrompt) return 'native-prompt';

  const ua =
    env?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const touchPoints =
    env?.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0);

  if (
    /MicroMessenger|QQ\/|Weibo|DingTalk|Lark|Feishu|Douyin|BytedanceWebview/i.test(ua)
  ) {
    return 'in-app';
  }

  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && touchPoints > 1);
  if (isIos) {
    const isAltIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|UCBrowser|Quark|Baidu/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !isAltIosBrowser;
    return isSafari ? 'ios-safari' : 'ios-other';
  }

  return 'unsupported';
}

function readIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true) return true;
  } catch {}
  return false;
}

function readIsOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

const SERVER_SNAPSHOT: PwaSnapshot = {
  isStandalone: false,
  isOnline: true,
  canNativeInstall: false,
  installPlatform: 'unsupported',
  updateAvailable: false,
  checkingUpdate: false,
  swReady: false,
  persistedStorage: null,
  offlinePhase: 'idle',
  offlinePercent: 0,
};

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let lifecycleInitialized = false;
let lastUpdateCheckAt = 0;
let offlineWarmTask: Promise<void> | undefined;
let autoWarmPausedThisSession = false;
let autoWarmAbortController: AbortController | null = null;
let offlineClearGeneration = 0;
let observedOfflineReadyVersion: string | null | undefined;
let observedOfflineCacheClear: string | null | undefined;
let offlineSyncChannel: BroadcastChannel | undefined;
let offlineReadyCheck: Promise<void> | undefined;
let offlineReadyCheckAbortController: AbortController | null = null;
let pendingOfflineReady: SharedOfflineReady | undefined;

let currentSnapshot: PwaSnapshot = { ...SERVER_SNAPSHOT };
const listeners = new Set<() => void>();

function buildSnapshot(partial?: Partial<PwaSnapshot>): PwaSnapshot {
  const isStandalone = partial?.isStandalone ?? readIsStandalone();
  const canNativeInstall = partial?.canNativeInstall ?? Boolean(deferredInstallPrompt);
  return {
    isStandalone,
    isOnline: partial?.isOnline ?? readIsOnline(),
    canNativeInstall,
    installPlatform: detectPwaInstallPlatform({
      isStandalone,
      hasDeferredPrompt: canNativeInstall,
    }),
    updateAvailable: partial?.updateAvailable ?? currentSnapshot.updateAvailable,
    checkingUpdate: partial?.checkingUpdate ?? currentSnapshot.checkingUpdate,
    swReady: partial?.swReady ?? currentSnapshot.swReady,
    persistedStorage:
      partial?.persistedStorage !== undefined
        ? partial.persistedStorage
        : currentSnapshot.persistedStorage,
    offlinePhase: partial?.offlinePhase ?? currentSnapshot.offlinePhase,
    offlinePercent: partial?.offlinePercent ?? currentSnapshot.offlinePercent,
  };
}

currentSnapshot = buildSnapshot();

function updateSnapshot(partial: Partial<PwaSnapshot>): void {
  if (partial.offlinePhase !== undefined) cancelOfflineReadyCheck();
  const next = buildSnapshot(partial);
  if (
    next.isStandalone === currentSnapshot.isStandalone &&
    next.isOnline === currentSnapshot.isOnline &&
    next.canNativeInstall === currentSnapshot.canNativeInstall &&
    next.installPlatform === currentSnapshot.installPlatform &&
    next.updateAvailable === currentSnapshot.updateAvailable &&
    next.checkingUpdate === currentSnapshot.checkingUpdate &&
    next.swReady === currentSnapshot.swReady &&
    next.persistedStorage === currentSnapshot.persistedStorage &&
    next.offlinePhase === currentSnapshot.offlinePhase &&
    next.offlinePercent === currentSnapshot.offlinePercent
  ) {
    return;
  }
  currentSnapshot = next;
  listeners.forEach((listener) => listener());
}

export function subscribePwaStatus(listener: () => void): () => void {
  listeners.add(listener);
  verifyCachedOfflineReadiness();
  return () => {
    listeners.delete(listener);
  };
}

export function getPwaSnapshot(): PwaSnapshot {
  return currentSnapshot;
}

export function getServerPwaSnapshot(): PwaSnapshot {
  return SERVER_SNAPSHOT;
}

function safeWriteStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {}
}

function safeRemoveStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {}
}

function safeReadStorage(key: string): string | null | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

function persistOfflineReadyVersion(version: string | null): void {
  if (version === null) safeRemoveStorage(OFFLINE_READY_VERSION_KEY);
  else safeWriteStorage(OFFLINE_READY_VERSION_KEY, version);
  observedOfflineReadyVersion = safeReadStorage(OFFLINE_READY_VERSION_KEY);
}

function cancelOfflineReadyCheck(): void {
  offlineReadyCheckAbortController?.abort();
  offlineReadyCheckAbortController = null;
  offlineReadyCheck = undefined;
}

function resetOfflineReadiness(): void {
  offlineClearGeneration++;
  autoWarmPausedThisSession = true;
  pendingOfflineReady = undefined;
  autoWarmAbortController?.abort();
  observedOfflineReadyVersion = undefined;
  updateSnapshot({ offlinePhase: 'idle', offlinePercent: 0 });
}

async function withOfflinePackLock<T>(work: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return typeof locks?.request === 'function' ? locks.request(OFFLINE_PACK_LOCK_NAME, work) : work();
}

async function adoptSharedOfflineReadiness(ready: SharedOfflineReady): Promise<void> {
  if (typeof caches === 'undefined' || typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return;
  pendingOfflineReady = ready;
  while (offlineWarmTask) {
    await offlineWarmTask;
    if (pendingOfflineReady !== ready) return;
  }
  pendingOfflineReady = undefined;
  await startOfflineTask((signal) => restoreOfflineReadiness(signal, ready).catch(() => {}));
}

function initOfflineSyncChannel(): void {
  if (!('caches' in window) || typeof BroadcastChannel !== 'function') return;
  try {
    const channel = new BroadcastChannel(OFFLINE_SYNC_CHANNEL_NAME);
    // Node exposes BroadcastChannel too. A test tab must not keep the runner alive.
    (channel as BroadcastChannel & { unref?: () => void }).unref?.();
    channel.onmessage = ({ data }: MessageEvent<OfflineSyncMessage>) => {
      if (data?.type === 'cleared') resetOfflineReadiness();
      else if (data?.type === 'ready' && typeof data.version === 'string' && /^[a-f0-9]{8}$/.test(data.version)) {
        void adoptSharedOfflineReadiness({ version: data.version, source: 'broadcast' });
      }
    };
    offlineSyncChannel = channel;
  } catch {}
}

function broadcastOfflineSync(message: OfflineSyncMessage): void {
  try {
    offlineSyncChannel?.postMessage(message);
  } catch {}
}

function syncSharedOfflineReadiness(): void {
  const cacheClear = safeReadStorage(OFFLINE_CACHE_CLEAR_KEY);
  const version = safeReadStorage(OFFLINE_READY_VERSION_KEY);
  const cacheWasCleared = observedOfflineCacheClear !== undefined && cacheClear !== undefined &&
    cacheClear !== observedOfflineCacheClear;
  const lostReadyMarker = version === null && typeof observedOfflineReadyVersion === 'string';
  observedOfflineCacheClear = cacheClear;
  if (cacheWasCleared || (lostReadyMarker && currentSnapshot.offlinePhase === 'ready')) {
    resetOfflineReadiness();
  }
  if (version === undefined || version === observedOfflineReadyVersion) return;
  observedOfflineReadyVersion = version;
  if (version) void adoptSharedOfflineReadiness({ version, source: 'storage' });
}

function verifyCachedOfflineReadiness(): void {
  if (currentSnapshot.offlinePhase !== 'ready' || typeof caches === 'undefined') return;
  cancelOfflineReadyCheck();
  const controller = new AbortController();
  offlineReadyCheckAbortController = controller;
  const { signal } = controller;
  const workers = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  const controllingWorker = workers?.controller;
  const check = readCachedOfflineManifest(caches).then(async (manifest) => {
    return manifest !== null && !signal.aborted &&
      await hasCachedOfflineCore(manifest, signal) &&
      await hasControlledOfflineShell(manifest.version, workers, signal) &&
      !signal.aborted && await hasCachedOfflineCore(manifest, signal) &&
      workers?.controller === controllingWorker;
  }).then((ready) => {
    if (!ready && offlineReadyCheck === check && !signal.aborted && currentSnapshot.offlinePhase === 'ready') {
      persistOfflineReadyVersion(null);
      resetOfflineReadiness();
    }
  }, () => {}).finally(() => {
    if (offlineReadyCheck === check) cancelOfflineReadyCheck();
  });
  offlineReadyCheck = check;
}

function refreshOfflineReadiness(): void {
  syncSharedOfflineReadiness();
  verifyCachedOfflineReadiness();
}

async function runAutoOfflineWarm(): Promise<void> {
  // A reconnect can discover a clear that did not reach this tab through storage or broadcast.
  while (offlineReadyCheck) await offlineReadyCheck;
  return prepareOfflinePack(false);
}

export async function prepareOfflinePack(manual = true): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  while (offlineWarmTask) {
    if (!autoWarmAbortController?.signal.aborted) return offlineWarmTask;
    await offlineWarmTask;
  }
  if (!manual && autoWarmPausedThisSession) return;
  const online = readIsOnline();
  if (online && !manual && !shouldAllowAutoOfflineWarm()) {
    if (currentSnapshot.offlinePhase !== 'ready') updateSnapshot({ offlinePhase: 'paused' });
    return;
  }
  if (manual) autoWarmPausedThisSession = false;
  return startOfflineTask(online ? warmOfflinePack : restoreOfflineReadiness);
}

function startOfflineTask(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const controller = new AbortController();
  autoWarmAbortController = controller;
  const { signal } = controller;
  const nextTask = work(signal).catch(() => {
    if (!signal.aborted) updateSnapshot({ offlinePhase: 'paused' });
  }).finally(() => {
    if (offlineWarmTask === nextTask) offlineWarmTask = undefined;
    if (autoWarmAbortController === controller) autoWarmAbortController = null;
  });
  offlineWarmTask = nextTask;
  return nextTask;
}

export async function hasControlledOfflineShell(
  version: string,
  workers: Pick<ServiceWorkerContainer, 'controller'> | undefined,
  signal?: AbortSignal,
  options?: { repair?: boolean },
): Promise<boolean> {
  const worker = workers?.controller;
  if (!worker || signal?.aborted || typeof MessageChannel === 'undefined') return false;
  const channel = new MessageChannel();
  return new Promise<boolean>((resolve) => {
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      channel.port2.close();
      signal?.removeEventListener('abort', abort);
      resolve(ready);
    };
    const abort = () => finish(false);
    const timer = setTimeout(abort, options?.repair ? 15000 : 2000);
    signal?.addEventListener('abort', abort, { once: true });
    channel.port1.onmessage = ({ data }) => {
      finish(workers?.controller === worker && data?.version === version && data?.shell === true);
    };
    try {
      worker.postMessage(
        options?.repair ? { type: 'CHECK_OFFLINE_SHELL', repair: true } : { type: 'CHECK_OFFLINE_SHELL' },
        [channel.port2],
      );
    } catch {
      finish(false);
    }
  });
}

async function readCachedOfflineManifest(cacheStorage: CacheStorage): Promise<PwaOfflineManifest | null> {
  if (!(await cacheStorage.keys()).includes(DATA_CACHE_NAME)) return null;
  const cache = await cacheStorage.open(DATA_CACHE_NAME);
  const response = await cache.match(OFFLINE_MANIFEST_URL);
  return parseOfflineManifest(response).catch(() => null);
}

async function hasCachedOfflineCore(manifest: PwaOfflineManifest, signal?: AbortSignal): Promise<boolean> {
  const { coreCached, coreTotal } = await inspectOfflinePackStatus(manifest, caches, { scope: 'core', signal });
  return coreCached === coreTotal;
}

async function restoreOfflineReadiness(signal: AbortSignal, shared?: SharedOfflineReady): Promise<void> {
  const manifest = await readCachedOfflineManifest(caches);
  let ready = false;
  if (manifest && !signal.aborted && (!shared || manifest.version === shared.version)) {
    const workers = navigator.serviceWorker;
    const controllingWorker = workers?.controller;
    ready = await hasCachedOfflineCore(manifest, signal) &&
      await hasControlledOfflineShell(manifest.version, workers, signal) &&
      !signal.aborted && await hasCachedOfflineCore(manifest, signal) &&
      workers?.controller === controllingWorker;
  }
  if (!signal.aborted) {
    if (!shared) persistOfflineReadyVersion(ready && manifest ? manifest.version : null);
    else if (!ready || (shared.source === 'storage' && safeReadStorage(OFFLINE_READY_VERSION_KEY) !== shared.version)) return;
    updateSnapshot({ offlinePhase: ready ? 'ready' : 'paused', offlinePercent: ready ? 100 : 0 });
  }
}

async function warmOfflinePack(signal: AbortSignal): Promise<void> {
  const generation = offlineClearGeneration;
  const clearMarker = safeReadStorage(OFFLINE_CACHE_CLEAR_KEY);
  const wasCleared = () => generation !== offlineClearGeneration ||
    safeReadStorage(OFFLINE_CACHE_CLEAR_KEY) !== clearMarker;
  updateSnapshot({ offlinePhase: 'syncing', offlinePercent: 0 });
  const manifest = await fetchOfflineManifest((url, init) => fetch(url, { ...init, signal }));
  if (signal.aborted) return;
  if (!manifest) {
    updateSnapshot({ offlinePhase: 'paused' });
    return;
  }

  const core = await downloadOfflinePack(manifest, 'core', ({ completed, total }) => {
    const offlinePercent = total > 0 ? Math.round(completed / total * 100) : 100;
    updateSnapshot({ offlinePhase: 'syncing', offlinePercent });
  }, { signal, concurrency: 2 });
  if (signal.aborted) return;
  if (core.downloaded + core.skipped !== manifest.coreAssets.length || !readIsOnline()) {
    persistOfflineReadyVersion(null);
    updateSnapshot({ offlinePhase: 'paused' });
    return;
  }
  const workers = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  const controllingWorker = workers?.controller;
  const hasShell = await hasControlledOfflineShell(manifest.version, workers, signal, { repair: true });
  if (signal.aborted) return;
  if (!hasShell || workers?.controller !== controllingWorker) {
    persistOfflineReadyVersion(null);
    updateSnapshot({ offlinePhase: 'paused' });
    return;
  }
  const packReady = await withOfflinePackLock(async () => {
    if (signal.aborted) return false;
    const coreReady = !wasCleared() && await hasCachedOfflineCore(manifest, signal);
    if (signal.aborted) return false;
    if (!coreReady || wasCleared()) {
      resetOfflineReadiness();
      return false;
    }
    const cache = await caches.open(DATA_CACHE_NAME);
    if (signal.aborted) return false;

    let verified = false;
    try {
      await cache.put(OFFLINE_MANIFEST_URL, new Response(JSON.stringify(manifest), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }));
      // A cache handle can still serve a captured response after its bucket has been deleted.
      verified = (await readCachedOfflineManifest(caches))?.version === manifest.version &&
        await hasCachedOfflineCore(manifest, signal) &&
        (await caches.keys()).includes(DATA_CACHE_NAME) &&
        !signal.aborted && !wasCleared() && workers?.controller === controllingWorker;
    } finally {
      if (!verified) await cache.delete(OFFLINE_MANIFEST_URL).catch(() => {});
    }
    if (signal.aborted) return false;
    if (!verified) {
      if (workers?.controller !== controllingWorker) {
        persistOfflineReadyVersion(null);
        updateSnapshot({ offlinePhase: 'paused' });
      } else {
        resetOfflineReadiness();
      }
      return false;
    }
    persistOfflineReadyVersion(manifest.version);
    updateSnapshot({ offlinePhase: 'ready', offlinePercent: 100 });
    broadcastOfflineSync({ type: 'ready', version: manifest.version });
    return true;
  });
  if (!packReady) return;

  if (
    readIsStandalone() &&
    shouldAllowAutoCharacterWarm() &&
    manifest.characterAssets.length > 0 &&
    !signal.aborted
  ) {
    const charRes = await downloadOfflinePack(manifest, 'characters', undefined, {
      signal,
      concurrency: 2,
    });
    if (!signal.aborted && charRes.downloaded + charRes.skipped === manifest.characterAssets.length) {
      safeWriteStorage(CHARS_READY_VERSION_KEY, manifest.version);
    }
  }
}

function scheduleAutoOfflineWarm(): void {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  const startTimer = () => {
    window.setTimeout(() => {
      if (autoWarmPausedThisSession) return;
      const idle = (
        window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof idle === 'function') {
        idle(() => void runAutoOfflineWarm(), { timeout: 3000 });
      } else {
        void runAutoOfflineWarm();
      }
    }, AUTO_OFFLINE_DELAY_MS);
  };

  if (document.readyState === 'complete') {
    startTimer();
  } else {
    window.addEventListener('load', startTimer, { once: true });
  }
}

function watchInstallingWorker(worker: ServiceWorker): void {
  const onChange = () => {
    if (worker.state === 'installed' || worker.state === 'redundant') {
      worker.removeEventListener('statechange', onChange);
    }
    if (worker.state === 'installed' && navigator.serviceWorker?.controller) {
      updateSnapshot({ updateAvailable: true });
    }
  };
  worker.addEventListener('statechange', onChange);
  onChange();
}

function bindRegistration(reg: ServiceWorkerRegistration): void {
  if (swRegistration === reg) return;
  swRegistration = reg;
  updateSnapshot({
    swReady: true,
    updateAvailable: Boolean(reg.waiting),
  });
  if (reg.installing) {
    watchInstallingWorker(reg.installing);
  }
  reg.addEventListener('updatefound', () => {
    if (reg.installing) {
      watchInstallingWorker(reg.installing);
    }
  });
}

function readClientBuildTag(): string | undefined {
  // The document's entry stays the same when a newer worker takes control.
  const src = document.querySelector?.('script[type="module"][src^="/assets/"]')?.getAttribute('src');
  return src && /^\/assets\/[\w.-]+\.m?js$/i.test(src) ? src : undefined;
}

export function initPwaLifecycle(options: { isProd: boolean }): void {
  if (lifecycleInitialized || typeof window === 'undefined') return;
  lifecycleInitialized = true;
  currentSnapshot = buildSnapshot();
  observedOfflineCacheClear = safeReadStorage(OFFLINE_CACHE_CLEAR_KEY);
  initOfflineSyncChannel();
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== OFFLINE_READY_VERSION_KEY && event.key !== OFFLINE_CACHE_CLEAR_KEY) return;
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    syncSharedOfflineReadiness();
  });
  if (typeof document !== 'undefined') {
    document.addEventListener?.('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      refreshOfflineReadiness();
      if (!swRegistration) return;
      const now = Date.now();
      if (now - lastUpdateCheckAt < UPDATE_CHECK_INTERVAL_MS) return;
      lastUpdateCheckAt = now;
      void swRegistration.update().catch(() => {});
    });
  }
  window.addEventListener('focus', refreshOfflineReadiness);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    updateSnapshot({ canNativeInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateSnapshot({ isStandalone: true, canNativeInstall: false });
    toast.success('已安装为独立应用');
    void requestPersistentStorage();
    if (options.isProd && !autoWarmPausedThisSession) {
      void runAutoOfflineWarm();
    }
  });

  window.addEventListener('online', () => {
    const wasOffline = !currentSnapshot.isOnline;
    updateSnapshot({ isOnline: true });
    refreshOfflineReadiness();
    if (wasOffline) {
      toast.success('网络已恢复');
    }
    if (options.isProd) {
      if (!autoWarmPausedThisSession) {
        void runAutoOfflineWarm();
      }
      if (swRegistration) {
        void swRegistration.update().catch(() => {});
      }
    }
  });

  window.addEventListener('offline', () => {
    autoWarmAbortController?.abort();
    updateSnapshot({
      isOnline: false,
      ...(currentSnapshot.offlinePhase === 'syncing' ? { offlinePhase: 'paused' as const } : {}),
    });
    refreshOfflineReadiness();
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayChange = () => {
      updateSnapshot({ isStandalone: readIsStandalone() });
    };
    mq.addEventListener('change', onDisplayChange);
  }

  void requestPersistentStorage();

  const serviceWorker = options.isProd && typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
  if (serviceWorker && typeof document !== 'undefined') {
    const buildTag = readClientBuildTag();
    const reportClientBuild = (recipient: ServiceWorker | MessagePort | null | undefined) => {
      if (!buildTag || !recipient) return;
      try {
        recipient.postMessage({ type: 'MINGYU_CLIENT_BUILD', buildTag });
      } catch {}
    };
    serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'MINGYU_REPORT_BUILD') {
        reportClientBuild(event.ports?.[0] ?? (event.source as ServiceWorker | null));
      }
    });
    serviceWorker.startMessages?.();
    serviceWorker.addEventListener('controllerchange', () => {
      reportClientBuild(serviceWorker.controller);
      updateSnapshot({ offlinePhase: 'idle', offlinePercent: 0 });
      autoWarmAbortController?.abort();
      void Promise.resolve(offlineWarmTask).then(() => runAutoOfflineWarm());
    });
    const registerSw = () => {
      reportClientBuild(serviceWorker.controller);
      lastUpdateCheckAt = Date.now();
      void serviceWorker
        .register('/sw.js')
        .then((reg) => {
          bindRegistration(reg);
          reportClientBuild(reg.active ?? serviceWorker.controller);
          reportClientBuild(reg.waiting);
        })
        .catch(() => {});
    };

    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
    }

    if (readIsOnline()) scheduleAutoOfflineWarm();
    else void runAutoOfflineWarm();
  }
}

export async function promptNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredInstallPrompt) return 'unavailable';
  const promptEvent = deferredInstallPrompt;
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    deferredInstallPrompt = null;
    updateSnapshot({
      canNativeInstall: false,
      isStandalone: outcome === 'accepted' ? true : readIsStandalone(),
    });
    return outcome;
  } catch {
    return 'unavailable';
  }
}

let applyingWorker: ServiceWorker | null = null;

export function applyPwaUpdate(): void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  const serviceWorker = navigator.serviceWorker;
  const waiting = swRegistration?.waiting;
  if (!waiting || applyingWorker === waiting) return;

  const cleanup = () => {
    serviceWorker.removeEventListener('controllerchange', onControllerChange);
    waiting.removeEventListener('statechange', onStateChange);
    if (applyingWorker === waiting) applyingWorker = null;
  };
  const onControllerChange = () => {
    if (serviceWorker.controller !== waiting) return;
    cleanup();
    window.location.reload();
  };
  const onStateChange = () => {
    if (waiting.state === 'redundant') cleanup();
  };

  applyingWorker = waiting;
  serviceWorker.addEventListener('controllerchange', onControllerChange);
  waiting.addEventListener('statechange', onStateChange);
  try {
    waiting.postMessage({ type: 'SKIP_WAITING' });
  } catch {
    cleanup();
  }
}

export async function checkForPwaUpdate(): Promise<
  'update-available' | 'up-to-date' | 'unsupported' | 'error'
> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  updateSnapshot({ checkingUpdate: true });
  try {
    const reg =
      swRegistration ??
      (await navigator.serviceWorker.getRegistration()) ??
      null;
    if (!reg) {
      updateSnapshot({ checkingUpdate: false });
      return 'unsupported';
    }
    bindRegistration(reg);
    lastUpdateCheckAt = Date.now();
    await reg.update();

    if (reg.waiting) {
      updateSnapshot({ checkingUpdate: false, updateAvailable: true });
      return 'update-available';
    }

    if (reg.installing) {
      const installing = reg.installing;
      const detected = await new Promise<boolean>((resolve) => {
        const finish = (available: boolean) => {
          window.clearTimeout(timer);
          installing.removeEventListener('statechange', onChange);
          resolve(available);
        };
        const onChange = () => {
          if (installing.state === 'installed') finish(Boolean(navigator.serviceWorker.controller));
          else if (installing.state === 'redundant') finish(false);
        };
        const timer = window.setTimeout(() => finish(false), 4000);
        installing.addEventListener('statechange', onChange);
        onChange();
      });
      updateSnapshot({ checkingUpdate: false, updateAvailable: detected });
      return detected ? 'update-available' : 'up-to-date';
    }

    updateSnapshot({ checkingUpdate: false });
    return 'up-to-date';
  } catch {
    updateSnapshot({ checkingUpdate: false });
    return 'error';
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const granted = await navigator.storage.persist();
    updateSnapshot({ persistedStorage: granted });
    return granted;
  } catch {
    return false;
  }
}

export async function getStorageUsageEstimate(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
} | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const [est, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false),
    ]);
    updateSnapshot({ persistedStorage: persisted });
    return {
      usageBytes: est.usage ?? 0,
      quotaBytes: est.quota ?? 0,
      persisted,
    };
  } catch {
    return null;
  }
}

export async function fetchOfflineManifest(
  fetcher: typeof fetch = fetch,
): Promise<PwaOfflineManifest | null> {
  try {
    return await parseOfflineManifest(await fetcher(OFFLINE_MANIFEST_URL, { cache: 'no-store' }));
  } catch {
    return null;
  }
}

async function parseOfflineManifest(response: Response | undefined): Promise<PwaOfflineManifest | null> {
  if (!response?.ok) return null;
  const data = (await response.json()) as Partial<PwaOfflineManifest>;
  if (
    !data ||
    typeof data.version !== 'string' || !/^[a-f0-9]{8}$/.test(data.version) ||
    !isCompleteOfflineCore(data.coreAssets, data.shellAssets) ||
    !Array.isArray(data.characterAssets) ||
    !data.characterAssets.every((item) => isOfflineManifestItem(item, 'characters')) ||
    new Set(data.characterAssets.map(({ url }) => url)).size !== data.characterAssets.length
  ) {
    return null;
  }
  return {
    version: data.version,
    coreCount: data.coreCount ?? data.coreAssets.length,
    coreBytes:
      data.coreBytes ??
      data.coreAssets.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0),
    characterCount: data.characterCount ?? data.characterAssets.length,
    characterBytes:
      data.characterBytes ??
      data.characterAssets.reduce((sum, item) => sum + (Number(item.bytes) || 0), 0),
    coreAssets: data.coreAssets,
    shellAssets: data.shellAssets,
    characterAssets: data.characterAssets,
  };
}

function offlineAssetType(path: string): RegExp | undefined {
  if (/\.m?js$/.test(path)) return /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/;
  if (path.endsWith('.css')) return /^text\/css$/;
  if (path.endsWith('.json')) return /^application\/json$/;
  if (path.endsWith('.wasm')) return /^application\/wasm$/;
  if (/\.woff2?$/.test(path)) return /^(?:font\/woff2?|application\/(?:font-woff|octet-stream))$/;
  if (/\.(?:webp|png|svg|jpe?g|avif)$/.test(path)) return /^image\/(?:webp|png|svg\+xml|jpeg|avif)$/;
  return undefined;
}

function validOfflineAsset(path: string, response: Response | undefined): response is Response {
  const type = response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  return response?.status === 200 && response.body !== null && offlineAssetType(path)?.test(type) === true;
}

function checkOfflineAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason;
}

function isOfflineShellCode(path: string): boolean {
  return /\.(?:css|m?js)$/.test(path);
}

async function readOfflineShellIntegrity(
  cacheStorage: CacheStorage,
  names: readonly string[],
  version: string,
): Promise<Record<string, string>> {
  const name = `mingyu-v2-static-${version}`;
  if (!names.includes(name)) return {};
  try {
    const cache = await cacheStorage.open(name);
    const response = await cache.match(SHELL_INTEGRITY_URL);
    return (await response?.json()) ?? {};
  } catch {
    return {};
  }
}

async function validateOfflineAssetResponse(
  path: string,
  response: Response | undefined,
  version: string,
  { signal, deepVerify }: Pick<OfflineInspectionOptions, 'signal' | 'deepVerify'>,
  expectedHash?: string,
  fromNetwork = false,
): Promise<Response | undefined> {
  checkOfflineAbort(signal);
  if (!validOfflineAsset(path, response)) return;
  if (isOfflineShellCode(path)) {
    try {
      const body = await response.clone().arrayBuffer();
      checkOfflineAbort(signal);
      const encoding = response.headers.get('content-encoding')?.toLowerCase();
      const length = response.headers.get('content-length');
      if (!body.byteLength || ((!encoding || encoding === 'identity') && length !== null &&
          (!/^\d+$/.test(length) || Number(length) !== body.byteLength))) return;
      const expected = expectedHash ?? response.headers.get(SHELL_HASH_HEADER);
      if (expected === null && (!fromNetwork || !globalThis.crypto?.subtle)) return response;
      const digest = await crypto.subtle.digest('SHA-256', body);
      checkOfflineAbort(signal);
      const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (expected !== null) return actual === expected ? response : undefined;
      const headers = new Headers(response.headers);
      headers.set(SHELL_HASH_HEADER, actual);
      return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
    } catch {
      checkOfflineAbort(signal);
      return;
    }
  }
  if (!path.endsWith('.json')) return response;
  const datasetName = /^\/static-data\/[a-f0-9]{64}\/([a-z0-9-]+)\.json$/.exec(path)?.[1];
  const dataset = SCHEMA_VALIDATED_DATASETS.find((name) => name === datasetName);
  // Earlier packs used a syntax-only marker for these datasets.
  const validationVersion = dataset ? `schema:${version}` : version;
  const marked = response.headers.get(VALIDATED_JSON_VERSION_HEADER) === validationVersion;
  if (marked && !deepVerify) return response;

  try {
    const data: unknown = await response.clone().json();
    checkOfflineAbort(signal);
    if (dataset) {
      const { validateStaticDataset } = await import('../static-data');
      checkOfflineAbort(signal);
      validateStaticDataset(data, dataset);
    }
  } catch {
    checkOfflineAbort(signal);
    if (fromNetwork && dataset) toast.error(`离线准备失败：静态典籍资源格式无效（${dataset}）。`);
    return;
  }
  if (marked) return response;

  // Keep the validation record on the cache entry so replacement or eviction clears it.
  const headers = new Headers(response.headers);
  headers.set(VALIDATED_JSON_VERSION_HEADER, validationVersion);
  return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
}

async function hasValidOfflineCachedAsset(
  cache: Cache,
  path: string,
  version: string,
  options: Pick<OfflineInspectionOptions, 'signal' | 'deepVerify'>,
  expectedHash?: string,
): Promise<boolean> {
  checkOfflineAbort(options.signal);
  const cached = await cache.match(path);
  const validated = await validateOfflineAssetResponse(path, cached, version, options, expectedHash);
  checkOfflineAbort(options.signal);
  if (!validated) {
    if (cached) await cache.delete(path).catch(() => {});
    return false;
  }
  if (validated !== cached) await cache.put(path, validated).catch(() => {});
  return true;
}

function offlineCacheNames(version: string, path: string): string[] {
  return path.startsWith('/assets/')
    ? [`mingyu-v2-static-${version}`, `mingyu-v2-runtime-${version}`]
    : [DATA_CACHE_NAME];
}

export async function inspectOfflinePackStatus(
  manifest: PwaOfflineManifest,
  cacheStorage: CacheStorage | undefined = typeof caches !== 'undefined' ? caches : undefined,
  options: OfflineInspectionOptions = {},
): Promise<OfflinePackStatus> {
  const { signal, scope } = options;
  checkOfflineAbort(signal);
  const status: OfflinePackStatus = {
    coreCached: 0,
    coreTotal: manifest.coreAssets.length,
    coreCachedBytes: 0,
    characterCached: 0,
    characterTotal: manifest.characterAssets.length,
    characterCachedBytes: 0,
  };
  if (!cacheStorage) return status;

  const keys = await cacheStorage.keys();
  const names = new Set(keys);
  const integrity = scope === 'characters' ? {} : await readOfflineShellIntegrity(cacheStorage, keys, manifest.version);
  const opened = new Map<string, Promise<Cache>>();
  checkOfflineAbort(signal);
  const hasAsset = async (item: PwaOfflineAssetItem) => {
    for (const name of offlineCacheNames(manifest.version, item.url)) {
      checkOfflineAbort(signal);
      if (!names.has(name)) continue;
      let bucket = opened.get(name);
      if (!bucket) {
        bucket = cacheStorage.open(name);
        opened.set(name, bucket);
      }
      if (await hasValidOfflineCachedAsset(await bucket, item.url, manifest.version, options, integrity[item.url])) return true;
    }
    return false;
  };

  // A scoped inspection reports only that scope's cached entries, with both manifest totals.
  if (scope !== 'characters') {
    for (const item of manifest.coreAssets) {
      if (await hasAsset(item)) {
        status.coreCached++;
        status.coreCachedBytes += item.bytes;
      }
    }
  }
  if (scope !== 'core') {
    for (const item of manifest.characterAssets) {
      if (await hasAsset(item)) {
        status.characterCached++;
        status.characterCachedBytes += item.bytes;
      }
    }
  }
  checkOfflineAbort(signal);
  return status;
}

function combineAbortSignals(signals: Array<AbortSignal | undefined>): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const inputs = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  if (inputs.length === 1) return { signal: inputs[0]!, cleanup: () => {} };
  if (typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any(inputs), cleanup: () => {} };
  }

  const controller = new AbortController();
  const alreadyAborted = inputs.find((signal) => signal.aborted);
  if (alreadyAborted) {
    controller.abort(alreadyAborted.reason);
    return { signal: controller.signal, cleanup: () => {} };
  }

  const listeners = inputs.map((signal) => {
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    return () => signal.removeEventListener('abort', abort);
  });
  return { signal: controller.signal, cleanup: () => listeners.forEach((remove) => remove()) };
}

export async function downloadOfflinePack(
  manifest: PwaOfflineManifest,
  scope: OfflinePackScope,
  onProgress?: (progress: OfflineDownloadProgress) => void,
  options?: {
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    cacheStorage?: CacheStorage;
    concurrency?: number;
  },
): Promise<{ downloaded: number; skipped: number; failed: number }> {
  const cacheStorage = options?.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  const fetcher = options?.fetcher ?? fetch;
  const items = scope === 'core' ? manifest.coreAssets : manifest.characterAssets;
  if (!cacheStorage) return { downloaded: 0, skipped: 0, failed: items.length };

  const names = await cacheStorage.keys();
  const integrity = scope === 'core' ? await readOfflineShellIntegrity(cacheStorage, names, manifest.version) : {};
  const oldBuckets = names.filter((name) => /^mingyu-v2-(?:static|runtime)-/.test(name) &&
    !name.endsWith(`-${manifest.version}`));
  const opened = new Map<string, Promise<Cache>>();
  const open = (name: string) => {
    let bucket = opened.get(name);
    if (!bucket) {
      bucket = cacheStorage.open(name);
      opened.set(name, bucket);
    }
    return bucket;
  };

  const total = items.length;
  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);
  let completed = 0;
  let completedBytes = 0;
  let skipped = 0;
  let downloaded = 0;
  let failed = 0;
  let cursor = 0;
  const quotaStop = new AbortController();
  const { signal, cleanup } = combineAbortSignals([options?.signal, quotaStop.signal]);
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 6, total));

  const worker = async () => {
    while (!signal.aborted && cursor < total) {
      const item = items[cursor++]!;
      try {
        const readable = offlineCacheNames(manifest.version, item.url);
        const targetName = readable.at(-1)!;
        const expectedHash = integrity[item.url];
        let hit = false;
        for (const name of readable) {
          if (!names.includes(name)) continue;
          const cache = await open(name);
          if (await hasValidOfflineCachedAsset(cache, item.url, manifest.version, { signal }, expectedHash)) {
            hit = true;
            break;
          }
        }
        if (hit) {
          skipped++;
          continue;
        }

        if (item.url.startsWith('/assets/')) {
          for (const name of oldBuckets) {
            const cache = await open(name);
            const cached = await validateOfflineAssetResponse(item.url, await cache.match(item.url), manifest.version, {
              signal, deepVerify: true,
            }, expectedHash);
            if (!cached) continue;
            if (signal.aborted) return;
            const target = await open(targetName);
            if (signal.aborted) return;
            await target.put(item.url, cached);
            hit = true;
            break;
          }
          if (hit) {
            skipped++;
            continue;
          }
        }

        if (signal.aborted) return;
        const response = await validateOfflineAssetResponse(item.url, await fetcher(item.url, {
          signal,
          ...(isOfflineShellCode(item.url) ? { cache: 'reload' } : {}),
        }), manifest.version, { signal, deepVerify: true }, expectedHash, true);
        if (!response) {
          failed++;
          continue;
        }
        const target = await open(targetName);
        if (signal.aborted) return;
        await target.put(item.url, response);
        downloaded++;
      } catch (err) {
        if (signal.aborted) return;
        failed++;
        if (err instanceof DOMException && err.name === 'QuotaExceededError') {
          quotaStop.abort();
          toast.error('浏览器存储空间已满，离线下载已暂停。');
          return;
        }
      } finally {
        if (!signal.aborted) {
          completed++;
          completedBytes += item.bytes;
          onProgress?.({ completed, total, completedBytes, totalBytes });
        }
      }
    }
  };

  try {
    onProgress?.({ completed, total, completedBytes, totalBytes });
    await Promise.all(Array.from({ length: concurrency }, worker));
    return { downloaded, skipped, failed };
  } finally {
    cleanup();
  }
}

export async function clearOfflinePackCache(
  cacheStorage: CacheStorage | undefined = typeof caches !== 'undefined' ? caches : undefined,
): Promise<void> {
  offlineClearGeneration++;
  cancelOfflineReadyCheck();
  autoWarmAbortController?.abort();
  autoWarmPausedThisSession = true;
  await offlineWarmTask;
  await withOfflinePackLock(async () => {
    try {
      if (cacheStorage) {
        const keys = await cacheStorage.keys();
        await Promise.all(
          keys
            .filter((key) => key === DATA_CACHE_NAME || key.startsWith('mingyu-v2-runtime-'))
            .map((key) => cacheStorage.delete(key)),
        );
      }
    } finally {
      persistOfflineReadyVersion(null);
      safeRemoveStorage(CHARS_READY_VERSION_KEY);
      // Notify peers even if no tab had finished preparing the core pack yet.
      safeWriteStorage(OFFLINE_CACHE_CLEAR_KEY, createClientId());
      observedOfflineCacheClear = safeReadStorage(OFFLINE_CACHE_CLEAR_KEY);
      resetOfflineReadiness();
      broadcastOfflineSync({ type: 'cleared' });
    }
  });
}
