import { withDeadline } from './abort';
import { toast } from '../components/ui/toast';
import { warnDev } from './dev-log';
type OfflinePackModule = typeof import('./offline-pack');
const loadOfflinePack = () => import('./offline-pack');
export async function fetchOfflineManifest(...args: Parameters<OfflinePackModule['fetchOfflineManifest']>) {
  return (await loadOfflinePack()).fetchOfflineManifest(...args);
}
export async function hasControlledOfflineShell(...args: Parameters<OfflinePackModule['hasControlledOfflineShell']>) {
  return (await loadOfflinePack()).hasControlledOfflineShell(...args);
}
export async function inspectOfflinePackStatus(...args: Parameters<OfflinePackModule['inspectOfflinePackStatus']>) {
  return (await loadOfflinePack()).inspectOfflinePackStatus(...args);
}
export async function downloadOfflinePack(...args: Parameters<OfflinePackModule['downloadOfflinePack']>) {
  const [manifest, scope, onProgress, options] = args;
  return (await loadOfflinePack()).downloadOfflinePack(manifest, scope, onProgress, {
    onQuotaExceeded: () => toast.error('浏览器存储空间已满，离线下载已暂停。'),
    ...options,
  });
}
export type { OfflineDownloadProgress, OfflinePackStatus, PwaOfflineAssetItem, PwaOfflineManifest } from './offline-manifest-rules';
export type PwaInstallPlatform = 'standalone' | 'native-prompt' | 'ios-safari' | 'ios-other' | 'in-app' | 'unsupported';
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
export interface NetworkConnectionLike { saveData?: boolean; effectiveType?: string }
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}
const log = (error: unknown) => warnDev('pwa', 'PWA 操作失败', error);
const workers = () => globalThis.navigator?.serviceWorker;
const online = () => globalThis.navigator?.onLine !== false;
const appDisplayModes = '(display-mode: standalone), (display-mode: minimal-ui)';
const standalone = () => Boolean(globalThis.window?.matchMedia?.(appDisplayModes).matches ||
  (globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined)?.standalone);
const connection = () => (globalThis.navigator as (Navigator & { connection?: NetworkConnectionLike }) | undefined)?.connection;
export const PWA_UPDATE_CHECK_INTERVAL_MS = 180_000;
const ENTRY_SCRIPT_PATH = /^\/assets\/index-[\w-]+\.m?js$/;

let installPrompt: BeforeInstallPromptEvent | null = null;
let registration: ServiceWorkerRegistration | undefined;
let applyingWorker: ServiceWorker | undefined;
let initialized = false;
let controllerRefreshPending = false;
let lastUpdateCheck = Date.now();
const inspectedWaiting = new WeakSet<ServiceWorker>();
const silentlyActivating = new WeakSet<ServiceWorker>();

function documentEntry(doc: Pick<Document, 'querySelectorAll'> | undefined, attribute: 'src' | 'href'): string | null {
  const script = attribute === 'src';
  const entries = doc?.querySelectorAll?.(script ? 'script[type="module"][src]' : 'link[rel="stylesheet"][href]');
  if (!entries) return null;
  const origin = globalThis.location?.origin ?? 'https://mingyu.local';
  const pattern = script ? ENTRY_SCRIPT_PATH : /^\/assets\/index-[\w-]+\.css$/;
  for (const el of Array.from(entries)) {
    const raw = el.getAttribute?.(attribute);
    if (!raw) continue;
    try {
      const url = new URL(raw, origin);
      if (pattern.test(url.pathname)) return url.pathname;
    } catch { /* Ignore malformed links added by extensions. */ }
  }
  return null;
}

export function getCurrentDocumentEntryScript(
  doc: Pick<Document, 'querySelectorAll'> | undefined = globalThis.document,
): string | null {
  return documentEntry(doc, 'src');
}

export function shouldSilentlyActivateWaitingWorker(
  entryScript: string | null,
  status: { shell?: unknown; shellAssets?: unknown } | null | undefined,
  entryStyle: string | null,
): boolean {
  return Boolean(
    entryScript && entryStyle &&
    status?.shell === true &&
    Array.isArray(status.shellAssets) &&
    status.shellAssets.includes(entryScript) && status.shellAssets.includes(entryStyle),
  );
}
export function allowsBackgroundNetwork(conn?: NetworkConnectionLike | null): boolean {
  const effective = conn === undefined ? connection() : conn;
  return !effective?.saveData && !['2g', 'slow-2g'].includes(effective?.effectiveType ?? '');
}
export function shouldAllowAutoOfflineWarm(conn?: NetworkConnectionLike | null, isOnline = online()): boolean {
  return isOnline && allowsBackgroundNetwork(conn);
}
export function detectPwaInstallPlatform(env?: {
  userAgent?: string; maxTouchPoints?: number; isStandalone?: boolean; hasDeferredPrompt?: boolean;
}): PwaInstallPlatform {
  if (env?.isStandalone ?? standalone()) return 'standalone';
  if (env?.hasDeferredPrompt ?? Boolean(installPrompt)) return 'native-prompt';
  const ua = env?.userAgent ?? globalThis.navigator?.userAgent ?? '';
  const touches = env?.maxTouchPoints ?? globalThis.navigator?.maxTouchPoints ?? 0;
  if (/MicroMessenger|QQ\/|Weibo|DingTalk|Lark|Feishu|Douyin|BytedanceWebview/i.test(ua)) return 'in-app';
  const ios = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touches > 1);
  if (!ios) return 'unsupported';
  return /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|UCBrowser|Quark|Baidu/i.test(ua) ? 'ios-safari' : 'ios-other';
}
const serverSnapshot: PwaSnapshot = {
  isStandalone: false, isOnline: true, canNativeInstall: false, installPlatform: 'unsupported',
  updateAvailable: false, checkingUpdate: false, swReady: false, persistedStorage: null,
  offlinePhase: 'idle', offlinePercent: 0,
};
let snapshot = serverSnapshot;
const listeners = new Set<() => void>();
function updateSnapshot(patch: Partial<PwaSnapshot> = {}) {
  const next = { ...snapshot, ...patch };
  if (next.isStandalone) installPrompt = null;
  next.canNativeInstall = Boolean(installPrompt);
  next.installPlatform = detectPwaInstallPlatform({ isStandalone: next.isStandalone, hasDeferredPrompt: next.canNativeInstall });
  if (Object.entries(next).every(([key, value]) => snapshot[key as keyof PwaSnapshot] === value)) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}
export function subscribePwaStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function getPwaSnapshot(): PwaSnapshot { return snapshot; }
export function getServerPwaSnapshot(): PwaSnapshot { return serverSnapshot; }
async function queryWaitingShellStatus(waiting: ServiceWorker): Promise<{ shell?: unknown; shellAssets?: unknown } | null> {
  if (typeof MessageChannel === 'undefined') return null;
  const { port1, port2 } = new MessageChannel();
  return withDeadline((signal) => new Promise<{ shell?: unknown; shellAssets?: unknown } | null>((resolve) => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
    port1.onmessage = ({ data }) => resolve(data as { shell?: unknown; shellAssets?: unknown } | null);
    waiting.postMessage({ type: 'CHECK_OFFLINE_SHELL' }, [port2]);
  }), undefined, 1500).catch(() => null).finally(() => { port1.close(); port2.close(); });
}

async function inspectWaitingWorker(reg: ServiceWorkerRegistration, waiting: ServiceWorker): Promise<void> {
  if (silentlyActivating.has(waiting)) return;
  const entryScript = workers()?.controller && typeof MessageChannel !== 'undefined' ? getCurrentDocumentEntryScript() : null;
  const entryStyle = entryScript && documentEntry(globalThis.document, 'href');
  if (!entryScript || !entryStyle) {
    updateSnapshot({ updateAvailable: reg.waiting === waiting, swReady: Boolean(workers()?.controller) });
    return;
  }
  const status = await queryWaitingShellStatus(waiting);
  if (reg.waiting !== waiting || silentlyActivating.has(waiting)) return;
  if (shouldSilentlyActivateWaitingWorker(entryScript, status, entryStyle)) {
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      silentlyActivating.add(waiting);
      updateSnapshot({ updateAvailable: controllerRefreshPending, swReady: Boolean(workers()?.controller) });
      return;
    } catch (error) { log(error); }
  }
  updateSnapshot({ updateAvailable: true, swReady: Boolean(workers()?.controller) });
}

function observeRegistration(reg: ServiceWorkerRegistration) {
  if (registration === reg) return;
  registration = reg;
  const refresh = () => {
    const waiting = reg.waiting;
    const swReady = Boolean(workers()?.controller);
    if (!waiting) {
      updateSnapshot({ updateAvailable: controllerRefreshPending, swReady });
      return;
    }
    if (silentlyActivating.has(waiting)) {
      updateSnapshot({ updateAvailable: controllerRefreshPending, swReady });
      return;
    }
    if (!inspectedWaiting.has(waiting)) {
      inspectedWaiting.add(waiting);
      void inspectWaitingWorker(reg, waiting);
    } else {
      updateSnapshot({ swReady });
    }
  };
  const watchInstalling = () => reg.installing?.addEventListener('statechange', refresh);
  watchInstalling();
  reg.addEventListener('updatefound', watchInstalling);
  refresh();
}
export function initPwaLifecycle({ isProd }: { isProd: boolean }): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  controllerRefreshPending = false;
  updateSnapshot({ isOnline: online(), isStandalone: standalone() });
  window.matchMedia?.(appDisplayModes).addEventListener?.('change', () => updateSnapshot({ isStandalone: standalone() }));
  window.addEventListener('beforeinstallprompt', (event) => {
    if (snapshot.isStandalone) return;
    const candidate = event as BeforeInstallPromptEvent;
    if (typeof candidate.prompt !== 'function' || typeof candidate.userChoice?.then !== 'function') return;
    event.preventDefault();
    installPrompt = candidate;
    updateSnapshot();
  });
  window.addEventListener('appinstalled', () => {
    clearWarmupTimer();
    updateSnapshot({ isStandalone: true });
    toast.success('已安装为独立应用');
    void requestPersistentStorage();
    if (isProd) void prepareOfflinePack(false);
  });
  window.addEventListener('offline', () => {
    abortWarmup();
    updateSnapshot({ isOnline: false, offlinePhase: snapshot.offlinePhase === 'syncing' ? 'paused' : snapshot.offlinePhase });
  });
  window.addEventListener('online', () => {
    clearWarmupTimer();
    updateSnapshot({ isOnline: true });
    if (registration) void checkForPwaUpdate();
    if (isProd) void prepareOfflinePack(false);
  });
  const sw = isProd ? workers() : undefined;
  if (!sw) return;
  const scheduleWarmup = () => {
    clearWarmupTimer();
    if (!(standalone() || snapshot.isStandalone) || !online()) return;
    warmupTimer = window.setTimeout(() => {
      warmupTimer = undefined;
      if (!(standalone() || snapshot.isStandalone) || !online()) return;
      void prepareOfflinePack(false);
    }, 4000);
  };
  let previousController: ServiceWorker | null = sw.controller ?? null;
  const pruneObsoleteCaches = (leaving = false) => {
    const controller = sw.controller;
    if (!controller) return;
    try {
      controller.postMessage(leaving ? { type: 'PRUNE_OBSOLETE_CACHES', leaving: true } : { type: 'PRUNE_OBSOLETE_CACHES' });
    } catch (error) { log(error); }
  };
  sw.addEventListener('controllerchange', () => {
    if (applyingWorker && sw.controller === applyingWorker) {
      applyingWorker = undefined;
      controllerRefreshPending = false;
      return window.location.reload();
    }
    const nextController = sw.controller ?? null;
    const changedFromAnotherTab = Boolean(
      previousController && nextController && nextController !== previousController && !silentlyActivating.has(nextController),
    );
    if (nextController) previousController = nextController;
    if (changedFromAnotherTab) controllerRefreshPending = true;
    abortWarmup();
    updateSnapshot({
      swReady: Boolean(nextController),
      updateAvailable: Boolean(controllerRefreshPending || (registration?.waiting && !silentlyActivating.has(registration.waiting))),
      offlinePhase: 'idle',
      offlinePercent: 0,
    });
    pruneObsoleteCaches();
    scheduleWarmup();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    pruneObsoleteCaches();
    if (online() && registration && Date.now() - lastUpdateCheck >= PWA_UPDATE_CHECK_INTERVAL_MS) {
      void checkForPwaUpdate();
    }
  });
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) pruneObsoleteCaches(true);
  });
  const register = () => sw.register('/sw.js')
    .then((reg) => { observeRegistration(reg); pruneObsoleteCaches(); scheduleWarmup(); }).catch(log);
  if (document.readyState !== 'complete') window.addEventListener('load', register, { once: true });
  else register();
}
export async function promptNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const prompt = installPrompt;
  if (!prompt || snapshot.isStandalone) return 'unavailable';
  installPrompt = null;
  updateSnapshot();
  try {
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') updateSnapshot({ isStandalone: true });
    return outcome;
  } catch (error) { log(error); return 'unavailable'; }
}
export function applyPwaUpdate(): void {
  const waiting = registration?.waiting;
  if (waiting && waiting !== applyingWorker && waiting !== workers()?.controller) {
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      applyingWorker = waiting;
    } catch (error) { log(error); }
    return;
  }
  if (controllerRefreshPending) {
    controllerRefreshPending = false;
    globalThis.window?.location?.reload?.();
  }
}
export async function checkForPwaUpdate(): Promise<'update-available' | 'up-to-date' | 'unsupported' | 'error'> {
  const sw = workers();
  if (!sw) return 'unsupported';
  updateSnapshot({ checkingUpdate: true });
  try {
    const reg = registration ?? await sw.getRegistration();
    if (!reg) return 'unsupported';
    observeRegistration(reg);
    lastUpdateCheck = Date.now();
    await reg.update();
    const installing = reg.installing;
    if (installing) await withDeadline((signal) => new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true });
      installing.addEventListener('statechange', () => resolve(), { once: true, signal });
    }), undefined, 4000);
    const waiting = reg.waiting;
    if (waiting && !silentlyActivating.has(waiting)) {
      inspectedWaiting.add(waiting);
      await inspectWaitingWorker(reg, waiting);
    } else {
      updateSnapshot({ updateAvailable: Boolean(controllerRefreshPending || (waiting && !silentlyActivating.has(waiting))) });
    }
    return snapshot.updateAvailable ? 'update-available' : 'up-to-date';
  } catch (error) { log(error); return 'error'; }
  finally { updateSnapshot({ checkingUpdate: false }); }
}
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const persisted = await globalThis.navigator?.storage?.persist?.() ?? false;
    updateSnapshot({ persistedStorage: persisted });
    return persisted;
  } catch (error) { log(error); return false; }
}
export async function getStorageUsageEstimate(): Promise<{ usageBytes: number; quotaBytes: number; persisted: boolean } | null> {
  const storage = globalThis.navigator?.storage;
  if (!storage?.estimate) return null;
  try {
    const [{ usage = 0, quota = 0 }, persisted = false] = await Promise.all([storage.estimate(), storage.persisted?.()]);
    updateSnapshot({ persistedStorage: persisted });
    return { usageBytes: usage, quotaBytes: quota, persisted };
  } catch (error) { log(error); return null; }
}
let offlinePackManager: ReturnType<OfflinePackModule['createOfflinePackManager']> | undefined;
let warmupTimer: number | undefined;
let warmupGeneration = 0;

function clearWarmupTimer() {
  if (warmupTimer === undefined) return;
  if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') window.clearTimeout(warmupTimer);
  else clearTimeout(warmupTimer);
  warmupTimer = undefined;
}

async function getOfflinePackManager() {
  const { createOfflinePackManager } = await loadOfflinePack();
  return offlinePackManager ??= createOfflinePackManager({
    workers, online, standalone, connection, shouldAllowAutoOfflineWarm, updateSnapshot,
    onQuotaExceeded: () => toast.error('浏览器存储空间已满，离线下载已暂停。'),
  });
}

const abortWarmup = () => {
  warmupGeneration += 1;
  clearWarmupTimer();
  offlinePackManager?.abortWarmup();
};

export async function prepareOfflinePack(manual = true) {
  if (!manual && (!(standalone() || snapshot.isStandalone) || !online())) return;
  const gen = warmupGeneration;
  try {
    const manager = await getOfflinePackManager();
    if (!manual && (gen !== warmupGeneration || !(standalone() || snapshot.isStandalone) || !online())) return;
    await manager.prepareOfflinePack(manual);
  } catch (error) {
    log(error);
    updateSnapshot({ offlinePhase: 'paused', offlinePercent: 0 });
  }
}

export async function clearOfflinePackCache(...args: Parameters<NonNullable<typeof offlinePackManager>['clearOfflinePackCache']>) {
  warmupGeneration += 1;
  clearWarmupTimer();
  return (await getOfflinePackManager()).clearOfflinePackCache(...args);
}

export function subscribeServiceWorkerControllerChange(
  listener: () => void,
  target: { navigator?: { serviceWorker?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> } } = globalThis,
): () => void {
  const sw = target.navigator?.serviceWorker;
  if (!sw) return () => {};
  sw.addEventListener('controllerchange', listener);
  return () => sw.removeEventListener('controllerchange', listener);
}
