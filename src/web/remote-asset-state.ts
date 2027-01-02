import { ASSET_ORIGIN } from '../brand-config';
import { readJsonRecord, readLocalValue, writeBrowserValue } from './browser-storage';
import {
  ASSET_CACHE_NAME,
  buildRemoteSkinCssText,
  isRemoteSkinId,
  MAX_MANIFEST_BYTES,
  normalizeAssetOrigin,
  openOptionalCache,
  parseAssetManifest,
  REMOTE_IMAGE_PATH,
  REMOTE_MANIFEST_CACHE_PREFIX,
  REMOTE_MANIFEST_PATH,
  REMOTE_SKIN_STYLE_ID,
  REMOTE_SKINS_LOADED_EVENT,
  validateRemoteAssetManifest,
  validRemoteAssetPath,
  type RemoteAssetFile,
  type RemoteAssetManifest,
  type RemoteSkinDefinition,
  type SkinThemeId,
} from './remote-asset-manifest';

const NORMALIZED_ASSET_ORIGIN = normalizeAssetOrigin(ASSET_ORIGIN);
let remoteSkinsVersion = 0;
let assetOriginRevision = 0;
let customAssetOriginOverride: string | null = null;
let remoteSkinStyleMounted = false;
let onOriginOverrideReset: (() => void) | undefined;

const DEV_LOCAL_ASSET_PREFIX = (() => {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    if (env?.DEV && env?.VITE_LOCAL_ASSET_PREFIX === '/_dev-assets') {
      return '/_dev-assets';
    }
  } catch {}
  return '';
})();

interface AssetSourceState {
  generation: number;
  promise?: Promise<RemoteAssetManifest | null>;
  manifest?: RemoteAssetManifest;
  networkVerified: boolean;
  files: Map<string, RemoteAssetFile>;
}

const assetSources = new Map<string, AssetSourceState>();

export function getRemoteSkinsVersion(): number {
  return remoteSkinsVersion;
}

export function getAssetOriginRevision(): number {
  return assetOriginRevision;
}

export function registerOriginResetHook(hook: () => void): void {
  onOriginOverrideReset = hook;
}

function notifyRemoteSkinsLoaded(): void {
  remoteSkinsVersion += 1;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(REMOTE_SKINS_LOADED_EVENT));
}

export function isDevLocalAssetMode(explicitOrigin?: string): boolean {
  return Boolean(DEV_LOCAL_ASSET_PREFIX && !explicitOrigin && customAssetOriginOverride === null);
}

function storeManifest(state: AssetSourceState, manifest: RemoteAssetManifest, networkVerified = false): void {
  state.manifest = manifest;
  state.networkVerified = networkVerified;
  state.files = new Map(Object.values(manifest.packages).flatMap((pkg) => pkg.files.map((file) => [file.path, file])));
}

function sourceState(origin: string, skipStorage = false): AssetSourceState {
  const existing = assetSources.get(origin);
  if (existing) return existing;
  const state: AssetSourceState = { generation: 0, networkVerified: false, files: new Map() };
  assetSources.set(origin, state);
  if (!skipStorage) {
    const raw = readLocalValue(REMOTE_MANIFEST_CACHE_PREFIX + origin);
    const manifest = raw && raw.length <= MAX_MANIFEST_BYTES && validateRemoteAssetManifest(readJsonRecord(raw));
    if (manifest) storeManifest(state, manifest, false);
  }
  return state;
}

function applyRemoteSkinStyles(skins: readonly RemoteSkinDefinition[]): void {
  if (typeof document === 'undefined' || !document.head) return;
  const cssText = buildRemoteSkinCssText(skins);
  if (!cssText && !remoteSkinStyleMounted) return;
  let styleEl = document.getElementById(REMOTE_SKIN_STYLE_ID) as HTMLStyleElement | null;
  if (!cssText) {
    styleEl?.remove();
    remoteSkinStyleMounted = false;
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = REMOTE_SKIN_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  remoteSkinStyleMounted = true;
  if (styleEl.textContent !== cssText) {
    styleEl.textContent = cssText;
    remoteSkinsVersion += 1;
  }
}

export function hydrateCachedRemoteSkins(originOverride?: string): readonly RemoteSkinDefinition[] {
  const activeOrigin = getAssetOrigin();
  const origin = originOverride === undefined ? activeOrigin : normalizeAssetOrigin(originOverride);
  if (!origin) {
    if (origin === activeOrigin && remoteSkinStyleMounted) applyRemoteSkinStyles([]);
    return [];
  }
  const skins = sourceState(origin, isDevLocalAssetMode(originOverride)).manifest?.skins ?? [];
  if (origin === activeOrigin) applyRemoteSkinStyles(skins);
  return skins;
}

export function getRemoteSkins(): readonly RemoteSkinDefinition[] {
  const origin = getAssetOrigin();
  return origin ? sourceState(origin, isDevLocalAssetMode()).manifest?.skins ?? [] : [];
}

export function setCustomAssetOriginOverride(origin: string | null): void {
  customAssetOriginOverride = origin === null ? null : normalizeAssetOrigin(origin);
  assetSources.clear();
  assetOriginRevision++;
  onOriginOverrideReset?.();
  hydrateCachedRemoteSkins();
  notifyRemoteSkinsLoaded();
}

export function getAssetOrigin(explicitOrigin?: string): string {
  if (explicitOrigin !== undefined) return normalizeAssetOrigin(explicitOrigin);
  return customAssetOriginOverride ?? NORMALIZED_ASSET_ORIGIN;
}

export function isSkinThemeId(themeId: string): boolean {
  return Boolean(getAssetOrigin()) && isRemoteSkinId(themeId);
}

export function packageIdForSkinTheme(themeId: string): string | null {
  return isSkinThemeId(themeId) ? `theme:${themeId}` : null;
}

export function formatAssetPackageLabel(packageId: string): string {
  const origin = getAssetOrigin();
  const manifest = origin ? sourceState(origin).manifest : undefined;
  const label = manifest?.packageLabels?.[packageId];
  if (label) return label;
  if (packageId.startsWith('theme:')) {
    const sid = packageId.slice('theme:'.length);
    const matched = manifest?.skins?.find((skin) => skin.id === sid);
    if (matched) return `${matched.label} · 皮肤`;
  }
  return packageId;
}

export function buildRemoteAssetUrl(path: string, hash?: string, originOverride?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getAssetOrigin(originOverride);
  const base = origin ? `${origin}${normalizedPath}` : normalizedPath;
  return hash ? `${base}?asset=${encodeURIComponent(hash)}` : base;
}

export function resolveRemoteAssetUrl(path: string, originOverride?: string): string | null {
  const origin = getAssetOrigin(originOverride);
  if (!origin) return null;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!validRemoteAssetPath(normalizedPath) || !normalizedPath.endsWith('.webp')) return null;
  const useDevLocal = isDevLocalAssetMode(originOverride);
  const file = sourceState(origin, useDevLocal).files.get(normalizedPath);
  if (!file) return null;
  if (useDevLocal) {
    return `${DEV_LOCAL_ASSET_PREFIX}${normalizedPath}?asset=${encodeURIComponent(file.hash)}`;
  }
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return null;
  const source = buildRemoteAssetUrl(normalizedPath, file.hash, origin);
  return `${REMOTE_IMAGE_PATH}?src=${encodeURIComponent(source)}`;
}

export function getActiveSkinThemeFromDocument(): SkinThemeId | null {
  if (!getAssetOrigin() || typeof document === 'undefined') return null;
  const attr = document.documentElement?.getAttribute('data-accent-theme') ?? '';
  return isSkinThemeId(attr) ? attr : null;
}

export async function loadAssetManifest(
  options?: { forceRefresh?: boolean; origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage },
): Promise<RemoteAssetManifest | null> {
  const origin = getAssetOrigin(options?.origin);
  if (!origin) return null;
  const useDevLocal = isDevLocalAssetMode(options?.origin);
  const state = sourceState(origin, useDevLocal);
  if (!options?.forceRefresh && state.promise) return state.promise;
  const offline = globalThis.navigator?.onLine === false;
  if (!options?.forceRefresh && state.manifest && state.networkVerified && !offline) return state.manifest;

  const fetcher = options?.fetcher ?? globalThis.fetch;
  const cacheStorage = options?.cacheStorage ?? globalThis.caches;
  const generation = ++state.generation;
  const isCurrent = () => assetSources.get(origin) === state && generation === state.generation;
  const manifestUrl = `${useDevLocal ? DEV_LOCAL_ASSET_PREFIX : origin}${REMOTE_MANIFEST_PATH}`;

  const applyManifest = (manifest: RemoteAssetManifest, fromNetwork: boolean) => {
    if (!isCurrent()) return assetSources.get(origin)?.manifest ?? null;
    storeManifest(state, manifest, fromNetwork);
    if (fromNetwork && !useDevLocal) {
      writeBrowserValue(REMOTE_MANIFEST_CACHE_PREFIX + origin, JSON.stringify(manifest));
    }
    if (origin === getAssetOrigin()) {
      applyRemoteSkinStyles(manifest.skins ?? []);
      notifyRemoteSkinsLoaded();
    }
    return manifest;
  };
  const readCached = async () => {
    if (useDevLocal || !cacheStorage) return null;
    try {
      const cache = await openOptionalCache(cacheStorage, ASSET_CACHE_NAME);
      const response = await cache?.match(manifestUrl);
      return response ? await parseAssetManifest(response) : null;
    } catch {
      return null;
    }
  };

  const request = Promise.resolve().then(async () => {
    let failure: { error: unknown } | undefined;
    if (!offline && typeof fetcher === 'function') {
      try {
        const response = await fetcher(manifestUrl, {
          cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        });
        return applyManifest(await parseAssetManifest(response), true);
      } catch (error) {
        failure = { error };
      }
    }
    const cached = await readCached();
    if (!isCurrent()) return assetSources.get(origin)?.manifest ?? null;
    if (cached) return applyManifest(cached, false);
    if (!state.manifest && failure) throw failure.error;
    return state.manifest ?? null;
  }).finally(() => {
    if (isCurrent()) state.promise = undefined;
  });
  state.promise = request;
  return request;
}

export const manifestFilesForOrigin = (origin: string) => assetSources.get(origin)?.files;
