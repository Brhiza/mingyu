import { warnDev } from '../lib/dev-log';
import type { Method } from '../method-meta';
import type { DivinationFormMethod, PersonalChartTabId } from '../web/workspace/chart-tabs';
import { preloadCalculateEngine } from '../workers/calc-runner';
import type { TopDomainId } from './workspace-catalog';

export interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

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

export interface IdlePrefetchOptions {
  defaultChart: PersonalChartTabId;
  defaultDivination: DivinationFormMethod;
}

const startedPreloadKeys = new Set<string>();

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
}

function runPreloadOnce(key: string, loader: () => Promise<unknown>): Promise<void> {
  if (startedPreloadKeys.has(key)) {
    return Promise.resolve();
  }
  startedPreloadKeys.add(key);
  return loader()
    .then(() => undefined)
    .catch((err) => {
      startedPreloadKeys.delete(key);
      warnDev('preload-scheduler', `预加载分片失败（${key}）`, err);
    });
}

function readNavigatorConnection(): NetworkConnectionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { connection?: NetworkConnectionLike };
  return nav.connection ?? null;
}

/**
 * 省流量模式或 2G 弱网下跳过进站自动预热，避免抢占首屏与交互带宽；
 * 用户的悬停、按下抢跑及点击并行拉包仍不受限制。
 */
export function shouldAllowIdlePrefetch(conn?: NetworkConnectionLike | null): boolean {
  const effectiveConn = conn === undefined ? readNavigatorConnection() : conn;
  if (!effectiveConn) return true;
  if (effectiveConn.saveData) return false;
  if (effectiveConn.effectiveType === '2g' || effectiveConn.effectiveType === 'slow-2g') {
    return false;
  }
  return true;
}

function preloadResultAssets(
  method?: Method,
  opts?: { skipCalculator?: boolean },
): Promise<void> {
  void runPreloadOnce('view/ResultWorkbench', () => import('./components/result/ResultWorkbench'));
  return import('./components/result/preload-result')
    .then((module) => module.preloadResultWorkspace(method, opts))
    .catch((error) => {
      warnDev('preload-scheduler', '预热结果页样式与盘面资源失败', error);
    });
}

/**
 * 点击“开始排盘 / 开始占卜 / 合盘”时并行拉取结果页、算盘引擎与盘面资源，
 * 消除串行等待瀑布。
 */
export function preloadChartExecution(method: Method): void {
  preloadCalculateEngine(method);
  void preloadResultAssets(method);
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
      void runPreloadOnce('view/ChartInputView', () => import('./views/ChartInputView'));
      void runPreloadOnce('view/PersonFormWorkspace', () =>
        import('./components/person/PersonFormWorkspace'),
      );
      void preloadResultAssets(safeChart);
      preloadCalculateEngine(safeChart);
      return;
    }
    case 'divination': {
      const canPreloadDivCalc = canIdlePreloadCalculator(divinationMethod);
      void runPreloadOnce('view/DivinationInputView', () => import('./views/DivinationInputView'));
      void runPreloadOnce('view/DivinationFormPanel', () =>
        import('./components/divination/DivinationFormPanel'),
      );
      void preloadResultAssets(divinationMethod, { skipCalculator: !canPreloadDivCalc });
      if (canPreloadDivCalc) {
        preloadCalculateEngine(divinationMethod);
      } else {
        preloadCalculateEngine();
      }
      return;
    }
    case 'tools':
      void runPreloadOnce('view/ToolsHubPage', () => import('./components/ToolsHubPage'));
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
 * 首页挂载后分两级在浏览器空闲期静默预加载常用页面与轻算盘，
 * 绝不预加载大体积天文星历、字库分片、风水工作台或范围扫描。
 */
export function schedulePostMountIdlePrefetch(
  opts: IdlePrefetchOptions,
  host: IdleHostLike | undefined = typeof window !== 'undefined' ? window : undefined,
): () => void {
  if (!host || !shouldAllowIdlePrefetch()) {
    return () => {};
  }

  let cancelled = false;
  const timers: Array<ReturnType<typeof globalThis.setTimeout>> = [];
  const idleIds: number[] = [];

  const runInIdle = (delayMs: number, idleTimeoutMs: number, task: () => void) => {
    const t = host.setTimeout(() => {
      if (cancelled) return;
      if (typeof host.requestIdleCallback === 'function') {
        const id = host.requestIdleCallback(() => {
          if (!cancelled) task();
        }, { timeout: idleTimeoutMs });
        idleIds.push(id);
      } else {
        task();
      }
    }, delayMs);
    timers.push(t);
  };

  // Tier 1：首屏绘制稳定后优先加载高频主路径壳子
  runInIdle(400, 1500, () => {
    void runPreloadOnce('view/ChartInputView', () => import('./views/ChartInputView'));
    void runPreloadOnce('view/PersonFormWorkspace', () =>
      import('./components/person/PersonFormWorkspace'),
    );
    void runPreloadOnce('view/DivinationInputView', () => import('./views/DivinationInputView'));
    void runPreloadOnce('view/FortunePage', () => import('./components/FortunePage'));
    preloadCalculateEngine();
  });

  // Tier 2：再下一轮空闲期预热轻量默认术数 + 次高频工具/配置页
  runInIdle(900, 2500, () => {
    const safeChart: Method = canIdlePreloadCalculator(opts.defaultChart)
      ? opts.defaultChart
      : 'bazi';
    const safeDiv: Method = opts.defaultDivination;
    const divIsLight = canIdlePreloadCalculator(safeDiv);

    preloadCalculateEngine(safeChart);
    if (divIsLight) {
      preloadCalculateEngine(safeDiv);
    }
    void runPreloadOnce('modal/SettingsModal', () => import('./components/SettingsModal'));
    void runPreloadOnce('view/CasesDrawer', () => import('./components/CasesDrawer'));
    void runPreloadOnce('view/ToolsHubPage', () => import('./components/ToolsHubPage'));
    void runPreloadOnce('view/MePage', () => import('./components/MePage'));
    void runPreloadOnce('view/HistoryPanel', () => import('./components/HistoryPanel'));
  });

  return () => {
    cancelled = true;
    for (const t of timers) host.clearTimeout(t);
    if (typeof host.cancelIdleCallback === 'function') {
      for (const id of idleIds) host.cancelIdleCallback(id);
    }
  };
}
