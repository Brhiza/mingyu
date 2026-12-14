import { toast } from '../components/ui/toast';
import { withSettingsWriteLock } from '../lib/settings-lock';
import {
  registerThemeFaviconSync,
  writeDisplayThemeMode,
  type DisplayThemePreference,
  writeWorkspacePreferences,
  type WorkspacePreferences,
} from '../web/workspace/workspace-preferences';
import { syncDocumentFavicon } from './theme-favicon';

registerThemeFaviconSync(syncDocumentFavicon);

export {
  BACKUP_SETTINGS_RESTORED_EVENT,
  COLOR_THEME_DEFINITIONS,
  DEFAULT_WORKSPACE_PREFERENCES,
  DISPLAY_THEME_MODE_STORAGE_KEY,
  DRAWER_PINNED_STORAGE_KEY,
  THEME_CHANGED_EVENT,
  WORKSPACE_PREFERENCES_STORAGE_KEY,
  WORKSPACE_THEME_DEFINITIONS,
  applyStoredDisplayThemeMode,
  applyWorkspaceTheme,
  getDisplayThemeMode,
  getDisplayThemePreference,
  type DisplayThemePreference,
  applyWuxingColorMode,
  initSavedDisplayThemeMode,
  isBaziColumnsMode,
  isShenshaLabelMode,
  isShenshaSortMode,
  isTenGodDisplayMode,
  isWorkspaceThemeId,
  isWuxingColorMode,
  readDrawerPinned,
  readWorkspacePreferences,
  saveDrawerPinned,
  syncDocumentThemeColor,
  type BaziColumnsMode,
  type ColorThemeId,
  type ShenshaLabelMode,
  type ShenshaSortMode,
  type TenGodDisplayMode,
  type WorkspacePreferences,
  type WorkspaceThemeId,
  type WuxingColorMode,
} from '../web/workspace/workspace-preferences';

export function saveWorkspacePreferences(next: WorkspacePreferences): WorkspacePreferences {
  if (!writeWorkspacePreferences(next)) {
    toast.error('工作台偏好未能写入浏览器，仅在当前页面生效。');
  }
  return next;
}

export async function setDisplayThemeMode(mode: DisplayThemePreference): Promise<void> {
  try {
    const saved = await withSettingsWriteLock(() => writeDisplayThemeMode(mode));
    if (!saved) toast.error('主题模式未能保存，仅在当前页面生效。');
  } catch {
    toast.error('切换主题模式失败，请重试。');
  }
}
