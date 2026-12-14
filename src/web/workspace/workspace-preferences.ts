import { ASSET_ORIGIN, DEFAULT_WORKSPACE_THEME_ID } from '../../brand-config';
import { warnDev } from '../../lib/dev-log';
import { requireBrowserStorage } from '../browser-storage';
import { isDivinationFormMethod, isPersonalChartMethod, type DivinationFormMethod, type PersonalChartTabId } from './chart-tabs';

export const BACKUP_SETTINGS_RESTORED_EVENT = 'mingyu:backup-settings-restored';
export const THEME_CHANGED_EVENT = 'mingyu:theme-changed';

export type ColorThemeId = 'blossom' | 'jade' | 'indigo' | 'amber' | 'violet';
export type WorkspaceThemeId = ColorThemeId | (string & {});
export type ShenshaSortMode = 'tone-length' | 'length-first';
export type ShenshaLabelMode = 'full' | 'short';
export type WuxingColorMode = 'color' | 'mono';
export type TenGodDisplayMode = 'auto' | 'abbr' | 'full';
export type BaziColumnsMode = 'full' | 'cycle' | 'natal';

export interface WorkspacePreferences {
  theme: WorkspaceThemeId;
  defaultChartFeature: PersonalChartTabId;
  defaultDivinationFeature: DivinationFormMethod;
  shenshaSortMode: ShenshaSortMode;
  shenshaLabelMode: ShenshaLabelMode;
  wuxingColorMode: WuxingColorMode;
  tenGodDisplayMode: TenGodDisplayMode;
  baziDefaultColumns: BaziColumnsMode;
}

export const COLOR_THEME_DEFINITIONS: ReadonlyArray<{
  id: ColorThemeId;
  label: string;
  swatches: readonly [string, string, string];
}> = [
  { id: 'blossom', label: '朱砂', swatches: ['#9e2d20', '#9a7740', '#f7f4ee'] },
  { id: 'jade', label: '松青', swatches: ['#185c4b', '#5d8a78', '#f1f6f3'] },
  { id: 'indigo', label: '青黛', swatches: ['#21496b', '#5c82a3', '#f1f5f9'] },
  { id: 'amber', label: '琥珀', swatches: ['#8c4f12', '#b5893e', '#f8f4ec'] },
  { id: 'violet', label: '紫檀', swatches: ['#583563', '#8e6d9c', '#f6f2f8'] },
];

export const WORKSPACE_THEME_DEFINITIONS = COLOR_THEME_DEFINITIONS;
export const WORKSPACE_PREFERENCES_STORAGE_KEY = 'mingyu_workspace_preferences_v5';
export const DISPLAY_THEME_MODE_STORAGE_KEY = 'mingyu-theme-mode';
export const DRAWER_PINNED_STORAGE_KEY = 'mingyu.v2.drawerPinned';

export const BUILT_IN_COLOR_THEME_IDS: ReadonlySet<string> = new Set<string>(COLOR_THEME_DEFINITIONS.map((item) => item.id));
export const VALID_REMOTE_SKIN_ID = /^[a-z0-9-]+$/;

export function isWorkspaceThemeId(value: unknown): value is WorkspaceThemeId {
  if (typeof value !== 'string' || !value) return false;
  if (BUILT_IN_COLOR_THEME_IDS.has(value)) return true;
  return Boolean(ASSET_ORIGIN) && VALID_REMOTE_SKIN_ID.test(value);
}

export function isShenshaSortMode(value: unknown): value is ShenshaSortMode {
  return value === 'tone-length' || value === 'length-first';
}

export function isShenshaLabelMode(value: unknown): value is ShenshaLabelMode {
  return value === 'full' || value === 'short';
}

export function isWuxingColorMode(value: unknown): value is WuxingColorMode {
  return value === 'color' || value === 'mono';
}

export function isTenGodDisplayMode(value: unknown): value is TenGodDisplayMode {
  return value === 'auto' || value === 'abbr' || value === 'full';
}

export function isBaziColumnsMode(value: unknown): value is BaziColumnsMode {
  return value === 'full' || value === 'cycle' || value === 'natal';
}

const resolvedDefaultTheme: WorkspaceThemeId = isWorkspaceThemeId(DEFAULT_WORKSPACE_THEME_ID)
  ? DEFAULT_WORKSPACE_THEME_ID
  : 'blossom';

export const DEFAULT_WORKSPACE_PREFERENCES: WorkspacePreferences = {
  theme: resolvedDefaultTheme,
  defaultChartFeature: 'bazi',
  defaultDivinationFeature: 'liuyao',
  shenshaSortMode: 'tone-length',
  shenshaLabelMode: 'full',
  wuxingColorMode: 'color',
  tenGodDisplayMode: 'auto',
  baziDefaultColumns: 'full',
};

let themeFaviconSync: ((activeTheme: string) => void) | null = null;
export function registerThemeFaviconSync(fn: (activeTheme: string) => void): void {
  themeFaviconSync = fn;
}

export function readWorkspacePreferences(): WorkspacePreferences {
  try {
    const raw = requireBrowserStorage().getItem(WORKSPACE_PREFERENCES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKSPACE_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    const {
      theme, defaultChartFeature, defaultDivinationFeature,
      shenshaSortMode, shenshaLabelMode, wuxingColorMode, tenGodDisplayMode, baziDefaultColumns,
    } = parsed;
    return {
      theme: isWorkspaceThemeId(theme) ? theme : resolvedDefaultTheme,
      defaultChartFeature: typeof defaultChartFeature === 'string' && isPersonalChartMethod(defaultChartFeature) ? defaultChartFeature : 'bazi',
      defaultDivinationFeature: typeof defaultDivinationFeature === 'string' && isDivinationFormMethod(defaultDivinationFeature) ? defaultDivinationFeature : 'liuyao',
      shenshaSortMode: isShenshaSortMode(shenshaSortMode) ? shenshaSortMode : 'tone-length',
      shenshaLabelMode: isShenshaLabelMode(shenshaLabelMode) ? shenshaLabelMode : 'full',
      wuxingColorMode: isWuxingColorMode(wuxingColorMode) ? wuxingColorMode : 'color',
      tenGodDisplayMode: isTenGodDisplayMode(tenGodDisplayMode) ? tenGodDisplayMode : 'auto',
      baziDefaultColumns: isBaziColumnsMode(baziDefaultColumns) ? baziDefaultColumns : 'full',
    };
  } catch (error) {
    warnDev('workspace-catalog', '读取工作台偏好失败，已使用默认设置', error);
    return { ...DEFAULT_WORKSPACE_PREFERENCES };
  }
}

export function applyWuxingColorMode(mode: WuxingColorMode): void {
  if (typeof document === 'undefined') return;
  if (mode === 'mono') {
    document.documentElement.setAttribute('data-wuxing-color', 'mono');
  } else {
    document.documentElement.removeAttribute('data-wuxing-color');
  }
}

export function writeWorkspacePreferences(next: WorkspacePreferences): boolean {
  let saved = true;
  try {
    requireBrowserStorage().setItem(WORKSPACE_PREFERENCES_STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    warnDev('workspace-catalog', '保存工作台偏好失败', error);
    saved = false;
  }
  applyWuxingColorMode(next.wuxingColorMode);
  applyWorkspaceTheme(next.theme);
  return saved;
}

let themeColorSyncRafId: number | null = null;

export function syncDocumentThemeColor(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (themeColorSyncRafId !== null && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(themeColorSyncRafId);
  }
  themeColorSyncRafId = window.requestAnimationFrame(() => {
    themeColorSyncRafId = null;
    const root = document.documentElement;
    const surface = getComputedStyle(root).getPropertyValue('--surface-page').trim();
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta && surface) meta.content = surface;
    const appleMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    if (appleMeta) {
      appleMeta.content = getDisplayThemeMode() === 'dark' ? 'black-translucent' : 'default';
    }
    const activeTheme = root.getAttribute('data-accent-theme') || 'blossom';
    themeFaviconSync?.(activeTheme);
    root.style.removeProperty('background-color');
  });
}

export function applyWorkspaceTheme(theme: WorkspaceThemeId): void {
  if (theme === 'blossom') {
    document.documentElement.removeAttribute('data-accent-theme');
  } else {
    document.documentElement.setAttribute('data-accent-theme', theme);
  }
  syncDocumentThemeColor();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGED_EVENT, { detail: theme }));
  }
}

export type DisplayThemePreference = 'auto' | 'light' | 'dark';

export function getDisplayThemePreference(): DisplayThemePreference {
  const explicit = globalThis.document?.documentElement.getAttribute('data-theme');
  return explicit === 'dark' || explicit === 'light' ? explicit : 'auto';
}

export function getDisplayThemeMode(): 'light' | 'dark' {
  const preference = getDisplayThemePreference();
  if (preference !== 'auto') return preference;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyStoredDisplayThemeMode(mode: string | null): void {
  const root = document.documentElement;
  if (mode === 'dark' || mode === 'light') {
    if (root.getAttribute('data-theme') !== mode) root.setAttribute('data-theme', mode);
  } else if (root.getAttribute('data-theme') !== null) {
    root.removeAttribute('data-theme');
  }
  syncDocumentThemeColor();
}

export function writeDisplayThemeMode(mode: DisplayThemePreference): boolean {
  applyStoredDisplayThemeMode(mode);
  try {
    requireBrowserStorage().setItem(DISPLAY_THEME_MODE_STORAGE_KEY, mode);
    return true;
  } catch (error) {
    warnDev('workspace-catalog', '保存深浅色模式失败', error);
    return false;
  }
}

let colorSchemeListenerBound = false;

export function initSavedDisplayThemeMode(): void {
  try {
    applyStoredDisplayThemeMode(requireBrowserStorage().getItem(DISPLAY_THEME_MODE_STORAGE_KEY));
  } catch (error) {
    warnDev('workspace-catalog', '读取已保存的深浅色模式失败', error);
  }
  if (
    !colorSchemeListenerBound &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    colorSchemeListenerBound = true;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', () => {
      if (!document.documentElement.getAttribute('data-theme')) {
        syncDocumentThemeColor();
      }
    });
  }
}

export function readDrawerPinned(): boolean {
  try {
    const val = requireBrowserStorage().getItem(DRAWER_PINNED_STORAGE_KEY);
    return val === null ? true : val === '1';
  } catch (error) {
    warnDev('workspace-catalog', '读取侧栏固定状态失败，已使用默认设置', error);
    return true;
  }
}

export function saveDrawerPinned(next: boolean): boolean {
  try {
    requireBrowserStorage().setItem(DRAWER_PINNED_STORAGE_KEY, next ? '1' : '0');
    return true;
  } catch (error) {
    warnDev('workspace-catalog', '保存侧栏固定状态失败', error);
    return false;
  }
}
