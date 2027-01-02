import * as React from 'react';
import { warnDev } from '../../lib/dev-log';
import { requireBrowserStorage } from '../../web/browser-storage';
import {
  getAssetOrigin, getSkinLogoUrl, hydrateCachedRemoteSkins, loadAssetManifest, packageIdForSkinTheme,
  warmAssetPackageInBackground,
} from '../../web/remote-assets';
import {
  applyStoredDisplayThemeMode, applyWorkspaceTheme, applyWuxingColorMode, BACKUP_SETTINGS_RESTORED_EVENT,
  DEFAULT_WORKSPACE_PREFERENCES, DISPLAY_THEME_MODE_STORAGE_KEY, initSavedDisplayThemeMode, readWorkspacePreferences,
  syncDocumentThemeColor, THEME_CHANGED_EVENT, WORKSPACE_PREFERENCES_STORAGE_KEY,
  type BaziColumnsMode, type ShenshaLabelMode, type ShenshaSortMode, type TenGodDisplayMode,
  type WorkspacePreferences, type WuxingColorMode,
} from '../workspace-catalog';
import { subscribeSkinAssets } from './useSkinArtwork';

export function subscribeSavedWorkspacePreferences(
  onChange: (preferences: WorkspacePreferences, previous: WorkspacePreferences, restored: boolean) => void,
) {
  let saved = readWorkspacePreferences();
  const sync = (restored: boolean) => {
    // Theme previews emit the same event as saves and imports. Only storage changes are committed.
    const next = readWorkspacePreferences();
    const unchanged = (Object.keys(next) as Array<keyof WorkspacePreferences>).every((key) => next[key] === saved[key]);
    if (!restored && unchanged) return;
    const previous = saved;
    saved = next;
    onChange(next, previous, restored);
  };
  const onThemeChanged = () => sync(false);
  const onStorage = (event: StorageEvent) => {
    if (event.key === WORKSPACE_PREFERENCES_STORAGE_KEY || event.key === null) sync(false);
  };
  const onBackupRestored = (event: Event) => {
    if ((event as CustomEvent<ReadonlySet<string>>).detail.has(WORKSPACE_PREFERENCES_STORAGE_KEY)) sync(true);
  };
  window.addEventListener(THEME_CHANGED_EVENT, onThemeChanged);
  window.addEventListener('storage', onStorage);
  window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
  return () => {
    window.removeEventListener(THEME_CHANGED_EVENT, onThemeChanged);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
  };
}

export function subscribeDisplayThemeMode(onChange: () => void) {
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(onChange) : undefined;
  observer?.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const onStorage = (event: StorageEvent) => {
    if (event.key !== DISPLAY_THEME_MODE_STORAGE_KEY && event.key !== null) return;
    let saved = event.newValue;
    try {
      if (event.storageArea) {
        if (event.storageArea !== requireBrowserStorage()) return;
        saved = event.storageArea.getItem(DISPLAY_THEME_MODE_STORAGE_KEY);
      }
    } catch (error) {
      warnDev('useWorkspacePreferences', '同步其他标签页的深浅色模式失败，已使用存储事件中的值', error);
    }
    applyStoredDisplayThemeMode(saved);
    if (!observer) onChange();
  };
  const onBackupRestored = (event: Event) => {
    if ((event as CustomEvent<ReadonlySet<string>>).detail.has(DISPLAY_THEME_MODE_STORAGE_KEY)) onChange();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
  media?.addEventListener?.('change', onChange);
  onChange();
  return () => {
    observer?.disconnect();
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
    media?.removeEventListener?.('change', onChange);
  };
}

export function useWorkspacePreferences() {
  const [preferences, setPreferences] = React.useState<WorkspacePreferences>(() => {
    initSavedDisplayThemeMode();
    hydrateCachedRemoteSkins();
    const prefs = readWorkspacePreferences();
    applyWuxingColorMode(prefs.wuxingColorMode);
    applyWorkspaceTheme(prefs.theme);
    return prefs;
  });
  const [activeThemeId, setActiveThemeId] = React.useState<WorkspacePreferences['theme']>(
    preferences.theme,
  );
  const [failedLogoUrl, setFailedLogoUrl] = React.useState<string | null>(null);
  const [loadedLogoUrl, setLoadedLogoUrl] = React.useState<string | null>(null);
  const [assetRevision, setAssetRevision] = React.useState(0);
  React.useEffect(() => {
    const refresh = () => {
      if (getAssetOrigin()) {
        void loadAssetManifest({ forceRefresh: true }).catch((error) => {
          warnDev('useWorkspacePreferences', '刷新远程皮肤清单失败', error);
        });
      }
    };
    refresh();
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, []);
  React.useEffect(() => {
    setActiveThemeId(preferences.theme);
  }, [preferences.theme]);
  React.useEffect(() => {
    const pkgId = packageIdForSkinTheme(preferences.theme);
    if (pkgId) {
      void warmAssetPackageInBackground(pkgId);
    }
  }, [preferences.theme, assetRevision]);
  React.useLayoutEffect(() => subscribeDisplayThemeMode(syncDocumentThemeColor), []);
  React.useLayoutEffect(() => subscribeSavedWorkspacePreferences((next, previous) => {
    setPreferences(next);
    if (next.wuxingColorMode !== previous.wuxingColorMode) {
      applyWuxingColorMode(next.wuxingColorMode);
    }
    if (next.theme !== previous.theme && (document.documentElement.getAttribute('data-accent-theme') || 'blossom') !== next.theme) {
      applyWorkspaceTheme(next.theme);
    }
  }), []);
  React.useEffect(() => {
    const onThemeChanged = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePreferences['theme']>).detail;
      if (detail) {
        setActiveThemeId(detail);
      }
    };
    const onSkinAssetsChanged = () => {
      setAssetRevision((revision) => revision + 1);
      setFailedLogoUrl(null);
      syncDocumentThemeColor();
    };
    window.addEventListener(THEME_CHANGED_EVENT, onThemeChanged);
    const unsubscribeSkins = subscribeSkinAssets(window, onSkinAssetsChanged, { includeTheme: false });
    return () => {
      window.removeEventListener(THEME_CHANGED_EVENT, onThemeChanged);
      unsubscribeSkins();
    };
  }, []);
  const skinLogoUrl = getSkinLogoUrl(activeThemeId);
  const showSkinLogo = Boolean(skinLogoUrl && skinLogoUrl !== failedLogoUrl);
  const logoLoaded = Boolean(skinLogoUrl && loadedLogoUrl === skinLogoUrl);

  return React.useMemo(() => ({
    preferences, showSkinLogo, skinLogoUrl, logoLoaded, setLoadedLogoUrl, setFailedLogoUrl,
    setPreferences,
  }), [preferences, showSkinLogo, skinLogoUrl, logoLoaded]);
}

export interface BoardDisplayPreferences {
  shenshaSortMode: ShenshaSortMode;
  shenshaLabelMode: ShenshaLabelMode;
  wuxingColorMode: WuxingColorMode;
  tenGodDisplayMode: TenGodDisplayMode;
  baziDefaultColumns: BaziColumnsMode;
}

function pickBoardDisplayPreferences(prefs: WorkspacePreferences): BoardDisplayPreferences {
  return {
    shenshaSortMode: prefs.shenshaSortMode,
    shenshaLabelMode: prefs.shenshaLabelMode,
    wuxingColorMode: prefs.wuxingColorMode,
    tenGodDisplayMode: prefs.tenGodDisplayMode,
    baziDefaultColumns: prefs.baziDefaultColumns,
  };
}

const DEFAULT_BOARD_DISPLAY_PREFERENCES = pickBoardDisplayPreferences(DEFAULT_WORKSPACE_PREFERENCES);
const boardPrefsListeners = new Set<() => void>();
let boardPrefsSnapshot: BoardDisplayPreferences | null = null;
let stopBoardPrefsSubscription: (() => void) | undefined;

function sameBoardDisplayPreferences(left: BoardDisplayPreferences, right: BoardDisplayPreferences): boolean {
  return left.shenshaSortMode === right.shenshaSortMode
    && left.shenshaLabelMode === right.shenshaLabelMode
    && left.wuxingColorMode === right.wuxingColorMode
    && left.tenGodDisplayMode === right.tenGodDisplayMode
    && left.baziDefaultColumns === right.baziDefaultColumns;
}

function getBoardDisplayPreferencesSnapshot(): BoardDisplayPreferences {
  if (typeof window === 'undefined') return DEFAULT_BOARD_DISPLAY_PREFERENCES;
  const next = pickBoardDisplayPreferences(readWorkspacePreferences());
  if (boardPrefsSnapshot && sameBoardDisplayPreferences(boardPrefsSnapshot, next)) {
    return boardPrefsSnapshot;
  }
  boardPrefsSnapshot = next;
  return next;
}

function getBoardDisplayPreferencesServerSnapshot(): BoardDisplayPreferences {
  return DEFAULT_BOARD_DISPLAY_PREFERENCES;
}

function subscribeBoardDisplayPreferences(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  if (boardPrefsListeners.size === 0) {
    boardPrefsSnapshot = getBoardDisplayPreferencesSnapshot();
    stopBoardPrefsSubscription = subscribeSavedWorkspacePreferences((next) => {
      const picked = pickBoardDisplayPreferences(next);
      if (!boardPrefsSnapshot || !sameBoardDisplayPreferences(boardPrefsSnapshot, picked)) {
        boardPrefsSnapshot = picked;
        boardPrefsListeners.forEach((notify) => notify());
      }
    });
  }
  boardPrefsListeners.add(listener);
  return () => {
    boardPrefsListeners.delete(listener);
    if (boardPrefsListeners.size === 0) {
      stopBoardPrefsSubscription?.();
      stopBoardPrefsSubscription = undefined;
      boardPrefsSnapshot = null;
    }
  };
}

export function useBoardDisplayPreferences(): BoardDisplayPreferences {
  return React.useSyncExternalStore(
    subscribeBoardDisplayPreferences,
    getBoardDisplayPreferencesSnapshot,
    getBoardDisplayPreferencesServerSnapshot,
  );
}

export function useShenshaSortMode(): ShenshaSortMode {
  return useBoardDisplayPreferences().shenshaSortMode;
}
