import { warnDev } from '../lib/dev-log';
import { allowsBackgroundNetwork, type NetworkConnectionLike } from '../lib/pwa';
import type { Method } from '../method-meta';
import type { DivinationFormMethod, PersonalChartTabId } from '../web/workspace/chart-tabs';
import { preloadCalculateEngine } from '../workers/calc-runner';
import type { TopDomainId } from './workspace-catalog';

export type { NetworkConnectionLike };

export type PreloadDomainTarget =
  | TopDomainId
  | 'settings'
  | 'cases'
  | 'history'
  | 'me'
  | 'connect'
  | 'chat';

export interface DomainPreloadOptions {
  defaultChart?: PersonalChartTabId;
  defaultDivination?: DivinationFormMethod;
}

const startedPreloadKeys = new Set<string>();
let activeBackgroundPreloads = 0;
let lastBackgroundPreloadErrorAt = 0;
const BACKGROUND_PRELOAD_ERROR_WINDOW_MS = 250;

export function isBackgroundPreloadErrorWindow(): boolean {
  return activeBackgroundPreloads > 0 || (
    lastBackgroundPreloadErrorAt > 0 &&
    Date.now() - lastBackgroundPreloadErrorAt <= BACKGROUND_PRELOAD_ERROR_WINDOW_MS
  );
}

/** 仅预热常用且无需加载天文星历分片的计算器。 */
const IDLE_LIGHT_CALCULATOR_METHODS = new Set<string>([
  'bazi',
  'ziwei',
  'bazi-synastry',
  'ziwei-synastry',
  'liuyao',
  'tarot',
  'lenormand',
  'runes',
  'ziwei-cards',
  'yapai',
  'ssgw',
  'zhuge',
  'taiyi',
  'wuyun-liuqi',
]);

export function canIdlePreloadCalculator(method: Method): boolean {
  return IDLE_LIGHT_CALCULATOR_METHODS.has(method);
}

export function resetPreloadCacheForTest(): void {
  startedPreloadKeys.clear();
  activeBackgroundPreloads = 0;
  lastBackgroundPreloadErrorAt = 0;
}

function runPreloadOnce(key: string, loader: () => Promise<unknown>): Promise<void> {
  if (startedPreloadKeys.has(key)) {
    return Promise.resolve();
  }
  startedPreloadKeys.add(key);
  activeBackgroundPreloads += 1;
  return loader()
    .then(() => undefined)
    .catch((err) => {
      lastBackgroundPreloadErrorAt = Date.now();
      startedPreloadKeys.delete(key);
      warnDev('preload-scheduler', `预加载分片失败（${key}）`, err);
    })
    .finally(() => {
      activeBackgroundPreloads = Math.max(0, activeBackgroundPreloads - 1);
    });
}

function preloadInputRoutes(): Promise<void> {
  return runPreloadOnce('view/WorkspaceInputRoutes', () => import('./views/WorkspaceInputRoutes'));
}

/**
 * 省流量模式或 2G 弱网下跳过进站自动预热，避免抢占首屏与交互带宽；
 * 用户的悬停、按下抢跑及点击并行拉包仍不受限制。
 */
export function shouldAllowIdlePrefetch(conn?: NetworkConnectionLike | null): boolean {
  return allowsBackgroundNetwork(conn);
}

function preloadResultAssets(
  method?: Method,
  opts?: { skipCalculator?: boolean },
): Promise<void> {
  void runPreloadOnce('view/ResultWorkbench', () => import('./components/result/ResultWorkbench'));
  activeBackgroundPreloads += 1;
  return import('./components/result/preload-result')
    .then((module) => module.preloadResultWorkspace(method, opts))
    .catch((error) => {
      lastBackgroundPreloadErrorAt = Date.now();
      warnDev('preload-scheduler', '预热结果页样式与盘面资源失败', error);
    })
    .finally(() => {
      activeBackgroundPreloads = Math.max(0, activeBackgroundPreloads - 1);
    });
}

/**
 * 点击“开始排盘 / 开始占卜 / 合盘”时并行拉取结果页、算盘引擎与盘面资源，
 * 消除串行等待瀑布。
 */
export function preloadChartExecution(method: Method): void {
  preloadCalculateEngine(method);
  void preloadResultAssets(method, { skipCalculator: true });
}

/**
 * 悬停、按下或聚焦导航入口时按目标域预加载视图与关联资源。
 */
export function preloadDomainAssets(
  domain: PreloadDomainTarget,
  opts: DomainPreloadOptions = {},
): void {
  const chartMethod = opts.defaultChart ?? 'bazi';
  const divinationMethod = opts.defaultDivination ?? 'liuyao';

  switch (domain) {
    case 'fortune':
      void runPreloadOnce('view/FortunePage', () => import('./components/FortunePage'));
      return;
    case 'personal-chart': {
      const safeChart: Method = canIdlePreloadCalculator(chartMethod)
        ? chartMethod
        : 'bazi';
      void preloadInputRoutes();
      void runPreloadOnce('view/ChartInputView', () => import('./views/ChartInputView'));
      void runPreloadOnce('view/PersonFormWorkspace', () =>
        import('./components/person/PersonFormWorkspace'),
      );
      preloadCalculateEngine(safeChart);
      void preloadResultAssets(safeChart, { skipCalculator: true });
      return;
    }
    case 'divination': {
      const canPreloadDivCalc = canIdlePreloadCalculator(divinationMethod);
      void preloadInputRoutes();
      void runPreloadOnce('view/DivinationInputView', () => import('./views/DivinationInputView'));
      void runPreloadOnce('view/DivinationFormPanel', () =>
        import('./components/divination/DivinationFormPanel'),
      );
      preloadCalculateEngine(canPreloadDivCalc ? divinationMethod : undefined);
      void preloadResultAssets(divinationMethod, { skipCalculator: true });
      return;
    }
    case 'tools':
      void runPreloadOnce('view/ToolsHubPage', () => import('./components/ToolsHubPage'));
      void runPreloadOnce('view/UtilitiesView', () => import('./views/UtilitiesView'));
      return;
    case 'utilities':
      void preloadInputRoutes();
      void runPreloadOnce('view/UtilitiesView', () => import('./views/UtilitiesView'));
      return;
    case 'settings':
      void runPreloadOnce('modal/SettingsModal', () => import('./components/SettingsModal'));
      return;
    case 'cases':
      void runPreloadOnce('view/CasesDrawer', () => import('./components/CasesDrawer'));
      void runPreloadOnce('modal/CaseEditorModal', () => import('./components/CaseEditorModal'));
      return;
    case 'history':
      void runPreloadOnce('view/HistoryPanel', () => import('./components/HistoryPanel'));
      return;
    case 'me':
      void runPreloadOnce('view/MePage', () => import('./components/MePage'));
      return;
    case 'connect':
      void runPreloadOnce('view/ConnectPage', () => import('./components/ConnectPage'));
      return;
    case 'chat':
      void runPreloadOnce('view/ChatPage', () => import('./components/ChatPage'));
      return;
    case 'home':
    default:
      return;
  }
}

interface IdleHostLike {
  setTimeout: typeof globalThis.setTimeout;
  clearTimeout: typeof globalThis.clearTimeout;
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
}

/**
 * 首页空闲时只下载输入路由壳。构建验收限制增量文件数与字节，页面和引擎由导航意图预热。
 */
export function schedulePostMountIdlePrefetch(
  host: IdleHostLike | undefined = typeof window !== 'undefined' ? window : undefined,
): () => void {
  if (!host || !shouldAllowIdlePrefetch()) {
    return () => {};
  }

  let cancelled = false;
  let idleId: number | undefined;
  const prefetch = () => {
    if (!cancelled && shouldAllowIdlePrefetch() && globalThis.navigator?.onLine !== false) void preloadInputRoutes();
  };
  const timer = host.setTimeout(() => {
    if (cancelled) return;
    if (host.requestIdleCallback) idleId = host.requestIdleCallback(prefetch, { timeout: 2000 });
    else prefetch();
  }, 1200);

  return () => {
    cancelled = true;
    host.clearTimeout(timer);
    if (idleId !== undefined) host.cancelIdleCallback?.(idleId);
  };
}
