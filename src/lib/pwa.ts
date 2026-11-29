import { toast } from '../components/ui/toast';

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
const OFFLINE_READY_VERSION_KEY = 'mingyu.pwa.offlineReadyVersion';
const CHARS_READY_VERSION_KEY = 'mingyu.pwa.charsReadyVersion';
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const AUTO_OFFLINE_DELAY_MS = 4000;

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
let autoWarmRunning = false;
let autoWarmPausedThisSession = false;
let autoWarmAbortController: AbortController | null = null;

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

function safeReadStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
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

async function runAutoOfflineWarm(): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('caches' in window) ||
    autoWarmRunning ||
    autoWarmPausedThisSession
  ) {
    return;
  }
  if (!shouldAllowAutoOfflineWarm()) {
    updateSnapshot({ offlinePhase: 'paused' });
    return;
  }

  autoWarmRunning = true;
  const controller = new AbortController();
  autoWarmAbortController = controller;

  try {
    const manifest = await fetchOfflineManifest();
    if (!manifest || controller.signal.aborted) {
      return;
    }

    const runtimeCacheName = `mingyu-v2-runtime-${manifest.version}`;
    const alreadyReady =
      safeReadStorage(OFFLINE_READY_VERSION_KEY) === manifest.version &&
      (await caches.has(runtimeCacheName)) &&
      (await caches.has(DATA_CACHE_NAME));

    if (!alreadyReady) {
      updateSnapshot({ offlinePhase: 'syncing', offlinePercent: 0 });
      const res = await downloadOfflinePack(
        manifest,
        'core',
        (progress) => {
          const pct =
            progress.total > 0
              ? Math.round((progress.completed / progress.total) * 100)
              : 100;
          updateSnapshot({ offlinePhase: 'syncing', offlinePercent: pct });
        },
        { signal: controller.signal, concurrency: 2 },
      );

      if (controller.signal.aborted || res.failed > 0 || !readIsOnline()) {
        updateSnapshot({ offlinePhase: 'paused' });
        return;
      }
      safeWriteStorage(OFFLINE_READY_VERSION_KEY, manifest.version);
    }

    updateSnapshot({ offlinePhase: 'ready', offlinePercent: 100 });

    if (
      readIsStandalone() &&
      shouldAllowAutoCharacterWarm() &&
      safeReadStorage(CHARS_READY_VERSION_KEY) !== manifest.version &&
      !controller.signal.aborted
    ) {
      const charRes = await downloadOfflinePack(manifest, 'characters', undefined, {
        signal: controller.signal,
        concurrency: 2,
      });
      if (!controller.signal.aborted && charRes.failed === 0) {
        safeWriteStorage(CHARS_READY_VERSION_KEY, manifest.version);
      }
    }
  } catch {
    if (!controller.signal.aborted) {
      updateSnapshot({ offlinePhase: 'paused' });
    }
  } finally {
    if (autoWarmAbortController === controller) {
      autoWarmAbortController = null;
    }
    autoWarmRunning = false;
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
  worker.addEventListener('statechange', () => {
    if (
      worker.state === 'installed' &&
      typeof navigator !== 'undefined' &&
      navigator.serviceWorker?.controller
    ) {
      updateSnapshot({ updateAvailable: true });
    }
  });
}

function bindRegistration(reg: ServiceWorkerRegistration): void {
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

export function initPwaLifecycle(options: { isProd: boolean }): void {
  if (lifecycleInitialized || typeof window === 'undefined') return;
  lifecycleInitialized = true;
  currentSnapshot = buildSnapshot();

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
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayChange = () => {
      updateSnapshot({ isStandalone: readIsStandalone() });
    };
    mq.addEventListener('change', onDisplayChange);
  }

  void requestPersistentStorage();

  if (
    options.isProd &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator
  ) {
    const registerSw = () => {
      lastUpdateCheckAt = Date.now();
      void navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          bindRegistration(reg);
        })
        .catch(() => {});
    };

    if (document.readyState === 'complete') {
      registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !swRegistration) return;
      const now = Date.now();
      if (now - lastUpdateCheckAt < UPDATE_CHECK_INTERVAL_MS) return;
      lastUpdateCheckAt = now;
      void swRegistration.update().catch(() => {});
    });

    scheduleAutoOfflineWarm();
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

export function applyPwaUpdate(): void {
  if (typeof window === 'undefined') return;
  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };

  if (swRegistration?.waiting) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
    }
    window.setTimeout(reloadOnce, 1500);
    swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return;
  }

  reloadOnce();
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
        const timer = window.setTimeout(() => resolve(false), 4000);
        const onChange = () => {
          if (installing.state === 'installed') {
            window.clearTimeout(timer);
            resolve(Boolean(navigator.serviceWorker.controller));
          } else if (installing.state === 'redundant') {
            window.clearTimeout(timer);
            resolve(false);
          }
        };
        installing.addEventListener('statechange', onChange);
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
    const response = await fetcher('/pwa-offline-manifest.json', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = (await response.json()) as Partial<PwaOfflineManifest>;
    if (
      !data ||
      typeof data.version !== 'string' ||
      !Array.isArray(data.coreAssets) ||
      !Array.isArray(data.characterAssets)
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
      characterAssets: data.characterAssets,
    };
  } catch {
    return null;
  }
}

export async function inspectOfflinePackStatus(
  manifest: PwaOfflineManifest,
  cacheStorage: CacheStorage | undefined = typeof caches !== 'undefined' ? caches : undefined,
): Promise<OfflinePackStatus> {
  if (!cacheStorage) {
    return {
      coreCached: 0,
      coreTotal: manifest.coreAssets.length,
      coreCachedBytes: 0,
      characterCached: 0,
      characterTotal: manifest.characterAssets.length,
      characterCachedBytes: 0,
    };
  }

  let coreCached = 0;
  let coreCachedBytes = 0;
  for (const item of manifest.coreAssets) {
    if (await cacheStorage.match(item.url)) {
      coreCached++;
      coreCachedBytes += item.bytes;
    }
  }

  let characterCached = 0;
  let characterCachedBytes = 0;
  for (const item of manifest.characterAssets) {
    if (await cacheStorage.match(item.url)) {
      characterCached++;
      characterCachedBytes += item.bytes;
    }
  }

  return {
    coreCached,
    coreTotal: manifest.coreAssets.length,
    coreCachedBytes,
    characterCached,
    characterTotal: manifest.characterAssets.length,
    characterCachedBytes,
  };
}

export async function downloadOfflinePack(
  manifest: PwaOfflineManifest,
  scope: 'core' | 'characters',
  onProgress?: (progress: OfflineDownloadProgress) => void,
  options?: {
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    cacheStorage?: CacheStorage;
    concurrency?: number;
  },
): Promise<{ downloaded: number; skipped: number; failed: number }> {
  const cacheStorage =
    options?.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  const fetcher = options?.fetcher ?? fetch;
  if (!cacheStorage) {
    return { downloaded: 0, skipped: 0, failed: 0 };
  }

  const items = scope === 'core' ? manifest.coreAssets : manifest.characterAssets;
  const total = items.length;
  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);

  let completed = 0;
  let completedBytes = 0;
  let skipped = 0;
  let downloaded = 0;
  let failed = 0;
  const pending: PwaOfflineAssetItem[] = [];

  for (const item of items) {
    if (options?.signal?.aborted) break;
    if (await cacheStorage.match(item.url)) {
      skipped++;
      completed++;
      completedBytes += item.bytes;
    } else {
      pending.push(item);
    }
  }

  onProgress?.({ completed, total, completedBytes, totalBytes });
  if (pending.length === 0 || options?.signal?.aborted) {
    return { downloaded, skipped, failed };
  }

  const runtimeCacheName = `mingyu-v2-runtime-${manifest.version}`;
  let runtimeCachePromise: Promise<Cache> | null = null;
  let dataCachePromise: Promise<Cache> | null = null;
  const getTargetCache = (url: string) => {
    if (url.startsWith('/assets/')) {
      runtimeCachePromise ??= cacheStorage.open(runtimeCacheName);
      return runtimeCachePromise;
    }
    dataCachePromise ??= cacheStorage.open(DATA_CACHE_NAME);
    return dataCachePromise;
  };

  let cursor = 0;
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 6, pending.length));

  const worker = async () => {
    for (;;) {
      if (options?.signal?.aborted) return;
      const idx = cursor++;
      if (idx >= pending.length) return;
      const item = pending[idx]!;
      try {
        const response = await fetcher(item.url, { signal: options?.signal });
        if (
          response.ok &&
          !response.headers.get('content-type')?.includes('text/html')
        ) {
          const cache = await getTargetCache(item.url);
          await cache.put(item.url, response);
          downloaded++;
        } else {
          failed++;
        }
      } catch (err) {
        if (options?.signal?.aborted) return;
        failed++;
        void err;
      } finally {
        if (!options?.signal?.aborted) {
          completed++;
          completedBytes += item.bytes;
          onProgress?.({ completed, total, completedBytes, totalBytes });
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { downloaded, skipped, failed };
}

export async function clearOfflinePackCache(
  cacheStorage: CacheStorage | undefined = typeof caches !== 'undefined' ? caches : undefined,
): Promise<void> {
  autoWarmAbortController?.abort();
  autoWarmPausedThisSession = true;
  safeRemoveStorage(OFFLINE_READY_VERSION_KEY);
  safeRemoveStorage(CHARS_READY_VERSION_KEY);
  if (cacheStorage) {
    const keys = await cacheStorage.keys();
    await Promise.all(
      keys
        .filter((key) => key === DATA_CACHE_NAME || key.startsWith('mingyu-v2-runtime-'))
        .map((key) => cacheStorage.delete(key)),
    );
  }
  updateSnapshot({ offlinePhase: 'idle', offlinePercent: 0 });
}
