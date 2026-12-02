import {
  OFFLINE_CARD_BACKS,
  isCompleteOfflineCore as isCompleteOfflineCoreRuntime,
  isOfflineManifestItem as isOfflineManifestItemRuntime,
  isOfflineShellAssetList as isOfflineShellAssetListRuntime,
} from './offline-manifest-rules.mjs';

export { OFFLINE_CARD_BACKS };

export function isOfflineManifestItem(
  item: unknown,
  scope: 'core' | 'characters',
): item is { url: string; bytes: number } {
  return isOfflineManifestItemRuntime(item, scope);
}

export function isOfflineShellAssetList(value: unknown): value is string[] {
  return isOfflineShellAssetListRuntime(value);
}

export function isCompleteOfflineCore(
  core: unknown,
  shellAssets: unknown,
): core is Array<{ url: string; bytes: number }> {
  return isCompleteOfflineCoreRuntime(core, shellAssets);
}
