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
let offlineWarmTask: Promise<void> | undefined;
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

function runAutoOfflineWarm(): Promise<void> {
  return prepareOfflinePack(false);
}

export function prepareOfflinePack(manual = true): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return Promise.resolve();
  if (offlineWarmTask) return offlineWarmTask;
  if (!manual && autoWarmPausedThisSession) return Promise.resolve();
  if (manual ? !readIsOnline() : !shouldAllowAutoOfflineWarm()) {
    updateSnapshot({ offlinePhase: 'paused' });
    return Promise.resolve();
  }
  if (manual) autoWarmPausedThisSession = false;
  offlineWarmTask = warmOfflinePack().finally(() => { offlineWarmTask = undefined; });
  return offlineWarmTask;
}

export async function hasControlledOfflineShell(
  version: string,
  workers: Pick<ServiceWorkerContainer, 'controller'> | undefined,
  signal?: AbortSignal,
): Promise<boolean> {
  const worker = workers?.controller;
  if (!worker || signal?.aborted) return false;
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
    const timer = setTimeout(abort, 2000);
    signal?.addEventListener('abort', abort, { once: true });
    channel.port1.onmessage = ({ data }) => {
      finish(workers?.controller === worker && data?.version === version && data?.shell === true);
    };
    try {
      worker.postMessage({ type: 'CHECK_OFFLINE_SHELL' }, [channel.port2]);
    } catch {
      finish(false);
    }
  });
}

async function warmOfflinePack(): Promise<void> {
  updateSnapshot({ offlinePhase: 'syncing', offlinePercent: 0 });
  const controller = new AbortController();
  autoWarmAbortController = controller;

  try {
    const manifest = await fetchOfflineManifest((url, init) => fetch(url, { ...init, signal: controller.signal }));
    if (controller.signal.aborted) return;
    if (!manifest) {
      updateSnapshot({ offlinePhase: 'paused' });
      return;
    }

    const { coreCached, coreTotal, characterCached, characterTotal } = await inspectOfflinePackStatus(manifest);
    const alreadyReady = coreCached === coreTotal;
    if (controller.signal.aborted) return;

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

      if (controller.signal.aborted) return;
      if (res.failed > 0 || !readIsOnline()) {
        updateSnapshot({ offlinePhase: 'paused' });
        return;
      }
      const status = await inspectOfflinePackStatus(manifest);
      if (controller.signal.aborted) return;
      if (status.coreCached !== status.coreTotal) {
        updateSnapshot({ offlinePhase: 'paused' });
        return;
      }
    }
    const workers = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
    const controllingWorker = workers?.controller;
    const hasShell = await hasControlledOfflineShell(manifest.version, workers, controller.signal);
    if (controller.signal.aborted) return;
    if (!hasShell || workers?.controller !== controllingWorker) {
      safeRemoveStorage(OFFLINE_READY_VERSION_KEY);
      updateSnapshot({ offlinePhase: 'paused' });
      return;
    }
    safeWriteStorage(OFFLINE_READY_VERSION_KEY, manifest.version);

    updateSnapshot({ offlinePhase: 'ready', offlinePercent: 100 });

    if (
      readIsStandalone() &&
      shouldAllowAutoCharacterWarm() &&
      characterCached < characterTotal &&
      !controller.signal.aborted
    ) {
      const charRes = await downloadOfflinePack(manifest, 'characters', undefined, {
        signal: controller.signal,
        concurrency: 2,
      });
      const status = await inspectOfflinePackStatus(manifest);
      if (!controller.signal.aborted && charRes.failed === 0 && status.characterCached === status.characterTotal) {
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
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      safeRemoveStorage(OFFLINE_READY_VERSION_KEY);
      updateSnapshot({ offlinePhase: 'idle', offlinePercent: 0 });
      autoWarmAbortController?.abort();
      void Promise.resolve(offlineWarmTask).then(() => runAutoOfflineWarm());
    });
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
      typeof data.version !== 'string' || !/^[a-f0-9]{8}$/.test(data.version) ||
      !Array.isArray(data.coreAssets) ||
      !Array.isArray(data.characterAssets) ||
      !data.coreAssets.every((item) => isOfflineManifestItem(item, 'core')) ||
      !data.characterAssets.every((item) => isOfflineManifestItem(item, 'characters'))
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

function offlineCacheNames(version: string, path: string): string[] {
  return path.startsWith('/assets/')
    ? [`mingyu-v2-static-${version}`, `mingyu-v2-runtime-${version}`]
    : [DATA_CACHE_NAME];
}

function isOfflineManifestItem(item: unknown, scope: 'core' | 'characters'): item is PwaOfflineAssetItem {
  if (!item || typeof item !== 'object') return false;
  const { url, bytes } = item as Partial<PwaOfflineAssetItem>;
  if (typeof url !== 'string' || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) return false;
  const validPath = scope === 'characters'
    ? /^\/character-data\/[a-f0-9]{64}\/[a-z0-9-]+\.json$/
    : /^\/(?:assets\/[\w.-]+|cards\/lenormand\/back\.webp|(?:static-data|asteroid-data)\/[a-f0-9]{64}\/[a-z0-9-]+\.json)$/;
  return validPath.test(url) && offlineAssetType(url) !== undefined;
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

  const names = new Set(await cacheStorage.keys());
  const opened = new Map<string, Promise<Cache>>();
  const hasAsset = async (item: PwaOfflineAssetItem) => {
    for (const name of offlineCacheNames(manifest.version, item.url)) {
      if (!names.has(name)) continue;
      if (!opened.has(name)) opened.set(name, cacheStorage.open(name));
      const cache = await opened.get(name);
      if (validOfflineAsset(item.url, await cache?.match(item.url))) return true;
    }
    return false;
  };

  let coreCached = 0;
  let coreCachedBytes = 0;
  for (const item of manifest.coreAssets) {
    if (await hasAsset(item)) {
      coreCached++;
      coreCachedBytes += item.bytes;
    }
  }

  let characterCached = 0;
  let characterCachedBytes = 0;
  for (const item of manifest.characterAssets) {
    if (await hasAsset(item)) {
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
  const cacheStorage = options?.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  const fetcher = options?.fetcher ?? fetch;
  const items = scope === 'core' ? manifest.coreAssets : manifest.characterAssets;
  if (!cacheStorage) return { downloaded: 0, skipped: 0, failed: items.length };

  const names = await cacheStorage.keys();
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
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 6, total));

  const worker = async () => {
    while (!options?.signal?.aborted && cursor < total) {
      const item = items[cursor++]!;
      try {
        const readable = offlineCacheNames(manifest.version, item.url);
        const targetName = readable.at(-1)!;
        let hit = false;
        for (const name of readable) {
          if (names.includes(name) && validOfflineAsset(item.url, await (await open(name)).match(item.url))) {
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
            const cached = await (await open(name)).match(item.url);
            if (!validOfflineAsset(item.url, cached)) continue;
            options?.signal?.throwIfAborted();
            const target = await open(targetName);
            options?.signal?.throwIfAborted();
            await target.put(item.url, cached);
            hit = true;
            break;
          }
          if (hit) {
            skipped++;
            continue;
          }
        }

        const response = await fetcher(item.url, { signal: options?.signal });
        options?.signal?.throwIfAborted();
        if (!validOfflineAsset(item.url, response)) {
          failed++;
          continue;
        }
        const target = await open(targetName);
        options?.signal?.throwIfAborted();
        await target.put(item.url, response);
        downloaded++;
      } catch {
        if (!options?.signal?.aborted) failed++;
      } finally {
        if (!options?.signal?.aborted) {
          completed++;
          completedBytes += item.bytes;
          onProgress?.({ completed, total, completedBytes, totalBytes });
        }
      }
    }
  };

  onProgress?.({ completed, total, completedBytes, totalBytes });
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { downloaded, skipped, failed };
}

export async function clearOfflinePackCache(
  cacheStorage: CacheStorage | undefined = typeof caches !== 'undefined' ? caches : undefined,
): Promise<void> {
  autoWarmAbortController?.abort();
  autoWarmPausedThisSession = true;
  await offlineWarmTask;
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
