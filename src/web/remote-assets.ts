import { warnDev } from '../lib/dev-log';
import { retryableModule } from './browser-storage';
import {
  getAssetOrigin,
  getAssetOriginRevision,
  registerOriginResetHook,
} from './remote-asset-state';

export {
  ASSET_CACHE_NAME,
  buildRemoteSkinCssText,
  formatByteSize,
  isEssentialSkinAssetPath,
  makeAbortError,
  openOptionalCache,
  packagePrefix,
  readResponseBytes,
  REMOTE_IMAGE_CACHE_NAME,
  REMOTE_MANIFEST_PATH,
  REMOTE_SKINS_LOADED_EVENT,
  throwIfAborted,
  validateRemoteAssetManifest,
  type AssetDownloadProgress,
  type AssetSyncOptions,
  type CachedAssetPackageStat,
  type RemoteAssetFile,
  type RemoteAssetManifest,
  type RemoteAssetPackage,
  type RemoteSkinDefinition,
  type RemoteSkinTokens,
  type SkinThemeId,
} from './remote-asset-manifest';

export {
  buildRemoteAssetUrl,
  formatAssetPackageLabel,
  getActiveSkinThemeFromDocument,
  getAssetOrigin,
  getRemoteSkins,
  getRemoteSkinsVersion,
  hydrateCachedRemoteSkins,
  isDevLocalAssetMode,
  isSkinThemeId,
  loadAssetManifest,
  manifestFilesForOrigin,
  packageIdForSkinTheme,
  resolveRemoteAssetUrl,
  setCustomAssetOriginOverride,
} from './remote-asset-state';

export {
  getSkinBannerUrl,
  getSkinCardBackUrl,
  getSkinLenormandCardUrl,
  getSkinLogoUrl,
  getSkinOracleCardUrl,
  getSkinRuneCardBackUrl,
  getSkinRuneCardUrl,
  getSkinTarotCardUrl,
  getSkinZiweiCardBackUrl,
  getSkinZiweiCardUrl,
  getSkinZiweiCombinationUrl,
  getSkinZiweiSihuaUrl,
  type ZiweiSihuaSlug,
} from './remote-skin-urls';

type PackageModule = typeof import('./remote-asset-packages');
const assetPackages = retryableModule(async () => {
  const module = await import('./remote-asset-packages');
  if (!module?.ensureAssetPackage) throw new Error('资源包模块加载失败。');
  return module;
});

registerOriginResetHook(() => {
  assetPackages.loaded?.cancelBackgroundWarmup();
});

export const ensureAssetPackage: PackageModule['ensureAssetPackage'] = async (...args) =>
  (assetPackages.loaded ?? await assetPackages.load()).ensureAssetPackage(...args);
export const getCachedPackageStats: PackageModule['getCachedPackageStats'] = async (...args) =>
  (assetPackages.loaded ?? await assetPackages.load()).getCachedPackageStats(...args);
export const deleteCachedPackage: PackageModule['deleteCachedPackage'] = async (...args) =>
  (assetPackages.loaded ?? await assetPackages.load()).deleteCachedPackage(...args);
export const clearAllCachedPackages: PackageModule['clearAllCachedPackages'] = async (...args) =>
  (assetPackages.loaded ?? await assetPackages.load()).clearAllCachedPackages(...args);

export const warmAssetPackageInBackground: PackageModule['warmAssetPackageInBackground'] = async (id, options) => {
  if (!getAssetOrigin(options?.origin)) return;
  const revision = getAssetOriginRevision();
  try {
    const packages = assetPackages.loaded ?? await assetPackages.load();
    if (revision === getAssetOriginRevision()) await packages.warmAssetPackageInBackground(id, options);
  } catch (error) {
    warnDev('remote-assets', '后台预热远程资源失败', error);
  }
};

export async function waitForBackgroundWarmup(): Promise<void> {
  const packages = assetPackages.loaded ?? await assetPackages.pending?.catch(() => undefined);
  await packages?.waitForBackgroundWarmup();
}
