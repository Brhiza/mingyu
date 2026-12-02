import * as React from 'react';
import {
  getAssetOrigin, getSkinLogoUrl, hydrateCachedRemoteSkins, loadAssetManifest, packageIdForSkinTheme,
  warmAssetPackageInBackground,
} from '../../remote-assets';
import {
  applyWorkspaceTheme, BACKUP_SETTINGS_RESTORED_EVENT, initSavedDisplayThemeMode, readWorkspacePreferences, syncDocumentThemeColor,
  type WorkspacePreferences,
} from '../workspace-catalog';

export function subscribeSavedWorkspacePreferences(
  onChange: (preferences: WorkspacePreferences, previous: WorkspacePreferences, restored: boolean) => void,
) {
  let saved = readWorkspacePreferences();
  const sync = (restored: boolean) => {
    // Theme previews emit the same event as saves and imports. Only storage changes are committed.
    const next = readWorkspacePreferences();
    if (!restored && next.theme === saved.theme && next.defaultChartFeature === saved.defaultChartFeature &&
        next.defaultDivinationFeature === saved.defaultDivinationFeature) return;
    const previous = saved;
    saved = next;
    onChange(next, previous, restored);
  };
  const onThemeChanged = () => sync(false);
  const onBackupRestored = (event: Event) => {
    if ((event as CustomEvent<ReadonlySet<string>>).detail.has('mingyu_workspace_preferences_v5')) sync(true);
  };
  window.addEventListener('mingyu:theme-changed', onThemeChanged);
  window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
  return () => {
    window.removeEventListener('mingyu:theme-changed', onThemeChanged);
    window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
  };
}

export function subscribeDisplayThemeMode(onChange: () => void) {
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(onChange) : undefined;
  observer?.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  const onBackupRestored = (event: Event) => {
    if ((event as CustomEvent<ReadonlySet<string>>).detail.has('mingyu-theme-mode')) onChange();
  };
  window.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
  media?.addEventListener?.('change', onChange);
  onChange();
  return () => {
    observer?.disconnect();
    window.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, onBackupRestored);
    media?.removeEventListener?.('change', onChange);
  };
}

export function useWorkspacePreferences() {
  const [preferences, setPreferences] = React.useState<WorkspacePreferences>(() => {
    initSavedDisplayThemeMode();
    hydrateCachedRemoteSkins();
    const prefs = readWorkspacePreferences();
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
      if (getAssetOrigin() && navigator.onLine !== false) {
        void loadAssetManifest({ forceRefresh: true }).catch(() => {});
      }
    };
    refresh();
    window.addEventListener('online', refresh);
    return () => window.removeEventListener('online', refresh);
  }, []);
  React.useEffect(() => {
    setActiveThemeId(preferences.theme);
    const pkgId = packageIdForSkinTheme(preferences.theme);
    if (pkgId) {
      void warmAssetPackageInBackground(pkgId);
    }
  }, [preferences.theme, assetRevision]);
  React.useLayoutEffect(() => subscribeSavedWorkspacePreferences(setPreferences), []);
  React.useEffect(() => {
    const onThemeChanged = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePreferences['theme']>).detail;
      if (detail) {
        setActiveThemeId(detail);
      }
    };
    const onRemoteSkinsLoaded = () => {
      setAssetRevision((revision) => revision + 1);
      setFailedLogoUrl(null);
      syncDocumentThemeColor();
    };
    const onControllerChange = () => window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);
    window.addEventListener('mingyu:theme-changed', onThemeChanged);
    window.addEventListener('mingyu:remote-skins-loaded', onRemoteSkinsLoaded);
    return () => {
      window.removeEventListener('mingyu:theme-changed', onThemeChanged);
      window.removeEventListener('mingyu:remote-skins-loaded', onRemoteSkinsLoaded);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);
  const skinLogoUrl = getSkinLogoUrl(activeThemeId);
  const showSkinLogo = Boolean(skinLogoUrl && skinLogoUrl !== failedLogoUrl);
  const logoLoaded = Boolean(skinLogoUrl && loadedLogoUrl === skinLogoUrl);

  return {
    preferences, showSkinLogo, skinLogoUrl, logoLoaded, setLoadedLogoUrl, setFailedLogoUrl,
    setPreferences,
  };
}
