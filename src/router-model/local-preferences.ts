/**
 * R4 · 纯本地端侧路由个人偏好与配置（零隐私上传，仅存浏览器 localStorage）。
 */
import { methodIds, methodLabels } from '../method-meta';
import {
  NATAL_METHODS,
  ROUTER_CATEGORY_LABELS,
  ROUTER_METHOD_TRAITS,
  type MethodId,
  type RouterMethodCategoryId,
  type TraditionPref,
} from './features';

const STORAGE_KEY = 'mingyu.v2.router.userMethodPrefs';
const ROUTER_SETTINGS_STORAGE_KEY = 'mingyu.v2.router.settings';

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

export const EXCLUDED_ROUTER_METHODS: readonly MethodId[] =
  methodIds.filter((id) => ROUTER_METHOD_TRAITS[id].category === null);

export const ROUTER_METHOD_CATALOG: readonly RouterMethodCategory[] =
  (Object.keys(ROUTER_CATEGORY_LABELS) as RouterMethodCategoryId[]).map((category) => ({
    id: category,
    label: ROUTER_CATEGORY_LABELS[category],
    items: methodIds
      .filter((id) => ROUTER_METHOD_TRAITS[id].category === category && !ROUTER_METHOD_TRAITS[id].linkedTo)
      .map((id) => {
        const linkedIds = methodIds.filter((candidate) => ROUTER_METHOD_TRAITS[candidate].linkedTo === id);
        return {
          id,
          label: methodLabels[id],
          ...(linkedIds.length ? { linkedIds } : {}),
          ...(ROUTER_METHOD_TRAITS[id].defaultDisabled ? { defaultDisabled: true } : {}),
        };
      }),
  }));

export const DEFAULT_BROWSER_DISABLED_ROUTER_METHODS: readonly MethodId[] =
  ROUTER_METHOD_CATALOG.flatMap((cat) =>
    cat.items
      .filter((item) => item.defaultDisabled)
      .flatMap((item) => [item.id, ...(item.linkedIds ?? [])]),
  );

export interface LocalRouterSettings {
  preferredChart: MethodId | null;
  preferredDivination: MethodId | null;
  disabledMethods: MethodId[];
  traditionPref: TraditionPref;
  preferenceWeight: RouterPreferenceWeight;
  learnFromHistory: boolean;
}

export const DEFAULT_LOCAL_ROUTER_SETTINGS: LocalRouterSettings = {
  preferredChart: null,
  preferredDivination: null,
  disabledMethods: [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS],
  traditionPref: 'any',
  preferenceWeight: 'mild',
  learnFromHistory: true,
};

const VALID_PREFERRED_DIVINATIONS = new Set(
  methodIds.filter((id) => ROUTER_METHOD_TRAITS[id].preferredDivination),
);

export interface LocalRouterDefaults {
  preferredChart: MethodId | null;
  preferredDivination: MethodId | null;
}

function normalizePreferredChart(raw: unknown): MethodId | null {
  return typeof raw === 'string' && NATAL_METHODS.includes(raw as MethodId)
    ? (raw as MethodId)
    : null;
}

function normalizePreferredDivination(raw: unknown): MethodId | null {
  return typeof raw === 'string' && VALID_PREFERRED_DIVINATIONS.has(raw as MethodId)
    ? (raw as MethodId)
    : null;
}

export function loadLocalRouterDefaults(): LocalRouterDefaults {
  const settings = loadLocalRouterSettings();
  return {
    preferredChart: settings.preferredChart,
    preferredDivination: settings.preferredDivination,
  };
}

export function loadLocalRouterDisabledMethods(): MethodId[] {
  return loadLocalRouterSettings().disabledMethods;
}

export function loadLocalRouterSettings(): LocalRouterSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return {
        preferredChart: null,
        preferredDivination: null,
        disabledMethods: [],
        traditionPref: 'any',
        preferenceWeight: 'mild',
        learnFromHistory: true,
      };
    }
    const raw = window.localStorage.getItem(ROUTER_SETTINGS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<LocalRouterSettings>) : null;

    const disabledMethods: MethodId[] =
      parsed && Array.isArray(parsed.disabledMethods)
        ? (parsed.disabledMethods.filter((m): m is MethodId => typeof m === 'string') as MethodId[])
        : [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS];

    const traditionPref: TraditionPref =
      parsed?.traditionPref === 'eastern' ||
      parsed?.traditionPref === 'western_cards' ||
      parsed?.traditionPref === 'folk_signs' ||
      parsed?.traditionPref === 'any'
        ? parsed.traditionPref
        : 'any';
    const preferenceWeight: RouterPreferenceWeight =
      parsed?.preferenceWeight === 'off' ||
      parsed?.preferenceWeight === 'mild' ||
      parsed?.preferenceWeight === 'strong'
        ? parsed.preferenceWeight
        : 'mild';
    const learnFromHistory =
      typeof parsed?.learnFromHistory === 'boolean' ? parsed.learnFromHistory : true;
    return {
      preferredChart: normalizePreferredChart(parsed?.preferredChart),
      preferredDivination: normalizePreferredDivination(parsed?.preferredDivination),
      disabledMethods,
      traditionPref,
      preferenceWeight,
      learnFromHistory,
    };
  } catch {
    return {
      ...DEFAULT_LOCAL_ROUTER_SETTINGS,
      disabledMethods: [...DEFAULT_BROWSER_DISABLED_ROUTER_METHODS],
    };
  }
}

export function saveLocalRouterSettings(next: LocalRouterSettings): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const clean: LocalRouterSettings = {
      preferredChart: normalizePreferredChart(next.preferredChart),
      preferredDivination: normalizePreferredDivination(next.preferredDivination),
      disabledMethods: [...new Set(next.disabledMethods)],
      traditionPref: next.traditionPref,
      preferenceWeight: next.preferenceWeight,
      learnFromHistory: next.learnFromHistory,
    };
    window.localStorage.setItem(ROUTER_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
  } catch {}
}

export function saveLocalRouterDisabledMethods(methods: readonly MethodId[]): void {
  const cur = loadLocalRouterSettings();
  saveLocalRouterSettings({ ...cur, disabledMethods: [...methods] });
}

export interface LocalRouterPreferences {
  counts: Partial<Record<MethodId, number>>;
  updatedAt: string;
}

export function loadLocalRouterPreferences(): LocalRouterPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { counts: {}, updatedAt: '' };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { counts: {}, updatedAt: '' };
    const parsed = JSON.parse(raw) as Partial<LocalRouterPreferences>;
    if (!parsed || typeof parsed !== 'object' || !parsed.counts || typeof parsed.counts !== 'object') {
      return { counts: {}, updatedAt: '' };
    }
    return {
      counts: parsed.counts,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return { counts: {}, updatedAt: '' };
  }
}

export function recordLocalRouterMethodChoice(method: MethodId): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!loadLocalRouterSettings().learnFromHistory) return;
    const prefs = loadLocalRouterPreferences();
    const prev = Number(prefs.counts[method] ?? 0);
    prefs.counts[method] = Math.min(50, (Number.isFinite(prev) ? prev : 0) + 1);
    prefs.updatedAt = new Date().toISOString();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

export function resetLocalRouterPreferences(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(ROUTER_SETTINGS_STORAGE_KEY);
  } catch {}
}

export function getLocalRouterMethodBonus(method: MethodId): number {
  const prefs = loadLocalRouterPreferences();
  const count = Number(prefs.counts[method] ?? 0);
  if (!Number.isFinite(count) || count < 2) return 0;
  return Math.min(0.18, Math.log1p(count - 1) * 0.06);
}
