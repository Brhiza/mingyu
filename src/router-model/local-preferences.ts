import { withSettingsWriteLock } from '../web/web-settings';
import { methodIds, methodLabels } from '../method-meta';
import { NATAL_METHODS, ROUTER_CATEGORY_LABELS, ROUTER_METHOD_TRAITS,
  type MethodId, type RouterMethodCategoryId, type TraditionPref } from './features';

export const ROUTER_METHOD_COUNTS_KEY = 'mingyu.v2.router.userMethodPrefs';
export const ROUTER_SETTINGS_STORAGE_KEY = 'mingyu.v2.router.settings';

export type RouterPreferenceWeight = 'off' | 'mild' | 'strong';

export interface RouterMethodItem {
  id: MethodId;
  label: string;
  linkedIds?: readonly MethodId[];
  defaultDisabled?: boolean;
}

export interface RouterMethodCategory {
  id: RouterMethodCategoryId;
  label: string;
  items: readonly RouterMethodItem[];
}

export const EXCLUDED_ROUTER_METHODS: readonly MethodId[] = methodIds.filter((id) => ROUTER_METHOD_TRAITS[id].category === null);
const methodItems = methodIds.filter((id) => !ROUTER_METHOD_TRAITS[id].linkedTo).map((id) => {
  const linkedIds = methodIds.filter((candidate) => ROUTER_METHOD_TRAITS[candidate].linkedTo === id);
  return {
    id, label: methodLabels[id], ...(linkedIds.length && { linkedIds }),
    ...(ROUTER_METHOD_TRAITS[id].defaultDisabled && { defaultDisabled: true }),
  };
});

export const ROUTER_METHOD_CATALOG: readonly RouterMethodCategory[] =
  (Object.keys(ROUTER_CATEGORY_LABELS) as RouterMethodCategoryId[]).map((id) => ({
    id, label: ROUTER_CATEGORY_LABELS[id],
    items: methodItems.filter((item) => ROUTER_METHOD_TRAITS[item.id].category === id),
  }));
export const DEFAULT_BROWSER_DISABLED_ROUTER_METHODS: readonly MethodId[] = ROUTER_METHOD_CATALOG
  .flatMap(({ items }) => items.filter((item) => item.defaultDisabled).flatMap(({ id, linkedIds }) => [id, ...(linkedIds ?? [])]));

export interface LocalRouterSettings extends LocalRouterDefaults {
  disabledMethods: MethodId[];
  traditionPref: TraditionPref;
  preferenceWeight: RouterPreferenceWeight;
  learnFromHistory: boolean;
}

export const DEFAULT_LOCAL_ROUTER_SETTINGS: LocalRouterSettings = {
  preferredChart: null, preferredDivination: null, disabledMethods: [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS],
  traditionPref: 'any', preferenceWeight: 'mild', learnFromHistory: true,
};

const PREFERRED_CHARTS = new Set(NATAL_METHODS);
const PREFERRED_DIVINATIONS = new Set(methodIds.filter((id) => ROUTER_METHOD_TRAITS[id].preferredDivination));
const TRADITIONS = new Set<TraditionPref>(['eastern', 'western_cards', 'folk_signs', 'any']);
const PREFERENCE_WEIGHTS = new Set<RouterPreferenceWeight>(['off', 'mild', 'strong']);

export interface LocalRouterDefaults {
  preferredChart: MethodId | null;
  preferredDivination: MethodId | null;
}
function routerDefaults({ preferredChart, preferredDivination }: Partial<LocalRouterSettings>): LocalRouterDefaults {
  return {
    preferredChart: PREFERRED_CHARTS.has(preferredChart as MethodId) ? preferredChart! : null,
    preferredDivination: PREFERRED_DIVINATIONS.has(preferredDivination as MethodId) ? preferredDivination! : null,
  };
}
export function loadLocalRouterDefaults(): LocalRouterDefaults {
  const { preferredChart, preferredDivination } = loadLocalRouterSettings();
  return { preferredChart, preferredDivination };
}
export function loadLocalRouterDisabledMethods(): MethodId[] {
  return loadLocalRouterSettings().disabledMethods;
}

export function loadLocalRouterSettings(): LocalRouterSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { preferredChart: null, preferredDivination: null, disabledMethods: [],
        traditionPref: 'any', preferenceWeight: 'mild', learnFromHistory: true };
    }
    const raw = window.localStorage.getItem(ROUTER_SETTINGS_STORAGE_KEY);
    const parsed = (raw && JSON.parse(raw) as Partial<LocalRouterSettings> | null) || {};
    const { disabledMethods, traditionPref, preferenceWeight, learnFromHistory } = parsed;
    return {
      ...routerDefaults(parsed),
      disabledMethods: Array.isArray(disabledMethods) ? disabledMethods.filter((method) => typeof method === 'string') :
        [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS],
      traditionPref: traditionPref && TRADITIONS.has(traditionPref) ? traditionPref : 'any',
      preferenceWeight: preferenceWeight && PREFERENCE_WEIGHTS.has(preferenceWeight) ? preferenceWeight : 'mild',
      learnFromHistory: typeof learnFromHistory === 'boolean' ? learnFromHistory : true,
    };
  } catch {
    return { ...DEFAULT_LOCAL_ROUTER_SETTINGS, disabledMethods: [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS] };
  }
}

export function saveLocalRouterSettings(next: LocalRouterSettings): boolean {
  try {
    const clean: LocalRouterSettings = {
      ...routerDefaults(next),
      disabledMethods: [...new Set(next.disabledMethods)],
      traditionPref: next.traditionPref, preferenceWeight: next.preferenceWeight, learnFromHistory: next.learnFromHistory,
    };
    window.localStorage.setItem(ROUTER_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return reportWriteFailure();
  }
}

export function saveLocalRouterDisabledMethods(methods: readonly MethodId[]): boolean {
  return saveLocalRouterSettings({ ...loadLocalRouterSettings(), disabledMethods: [...methods] });
}

export interface LocalRouterPreferences {
  counts: Partial<Record<MethodId, number>>;
  updatedAt: string;
}

export function loadLocalRouterPreferences(): LocalRouterPreferences {
  const empty: LocalRouterPreferences = { counts: {}, updatedAt: '' };
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage?.getItem(ROUTER_METHOD_COUNTS_KEY);
    const parsed = raw ? JSON.parse(raw) as Partial<LocalRouterPreferences> | null : null;
    return parsed?.counts && typeof parsed.counts === 'object'
      ? { counts: parsed.counts, updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '' }
      : empty;
  } catch {
    return empty;
  }
}

const pendingMethodCounts = new Map<MethodId, number>();

function reportWriteFailure(): false {
  if (typeof globalThis.window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('mingyu:toast', {
      detail: {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        message: '路由偏好未保存，请检查浏览器存储。',
        tone: 'error',
        durationMs: 3200,
      },
    }));
  }
  return false;
}
function writeRouterPreferences(write: (storage: Storage) => void): boolean | Promise<boolean> {
  try {
    const result = withSettingsWriteLock(() => {
      write(window.localStorage);
      return true;
    });
    return typeof result === 'boolean' ? result : result.catch(reportWriteFailure);
  } catch {
    return reportWriteFailure();
  }
}

export function recordLocalRouterMethodChoice(method: MethodId): boolean | Promise<boolean> {
  if (typeof window === 'undefined' || !loadLocalRouterSettings().learnFromHistory) return false;
  pendingMethodCounts.set(method, Math.min(50, (pendingMethodCounts.get(method) ?? 0) + 1));
  return writeRouterPreferences((storage) => {
    if (!pendingMethodCounts.size) return;
    const raw = storage.getItem(ROUTER_METHOD_COUNTS_KEY);
    const prefs = raw === null ? { counts: {} } : JSON.parse(raw) as LocalRouterPreferences;
    if (!prefs?.counts || typeof prefs.counts !== 'object' || Array.isArray(prefs.counts)) {
      throw new Error('路由学习计数格式有误。');
    }
    const counts = { ...prefs.counts } as LocalRouterPreferences['counts'];
    for (const [id, increment] of pendingMethodCounts) {
      const prior = Number(counts[id] ?? 0);
      counts[id] = Math.min(50, (Number.isFinite(prior) ? Math.max(0, prior) : 0) + increment);
    }
    storage.setItem(ROUTER_METHOD_COUNTS_KEY, JSON.stringify({ counts, updatedAt: new Date().toISOString() }));
    pendingMethodCounts.clear();
  });
}

export function resetLocalRouterPreferences(): boolean | Promise<boolean> {
  if (typeof window === 'undefined') return false;
  return writeRouterPreferences((storage) => {
    const previous = storage.getItem(ROUTER_METHOD_COUNTS_KEY);
    storage.removeItem(ROUTER_METHOD_COUNTS_KEY);
    try {
      storage.removeItem(ROUTER_SETTINGS_STORAGE_KEY);
    } catch (error) {
      if (previous !== null) storage.setItem(ROUTER_METHOD_COUNTS_KEY, previous);
      throw error;
    }
    pendingMethodCounts.clear();
  });
}

export function getLocalRouterMethodBonus(method: MethodId): number {
  return scoreLocalMethodHistory(method, loadLocalRouterPreferences().counts);
}

export function scoreLocalMethodHistory(method: MethodId, counts: LocalRouterPreferences['counts']): number {
  const count = Number(counts[method] ?? 0);
  if (!Number.isFinite(count) || count < 2) return 0;
  return Math.min(0.18, Math.log1p(count - 1) * 0.06);
}
