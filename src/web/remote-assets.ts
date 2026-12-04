import remoteSkinData from './remote-skin-data.json';
import { readStreamWithLimit } from '../lib/limited-stream';
import { readLocalValue, readJsonRecord, retryableModule } from './browser-storage';
import { asRecord } from '../lib/record-coerce';
import { ASSET_ORIGIN } from '../brand-config';
import { warnDev } from '../lib/dev-log';

export const ASSET_CACHE_NAME = 'mingyu-remote-assets-v1';
export const REMOTE_IMAGE_CACHE_NAME = 'mingyu-remote-images-v1';
const REMOTE_MANIFEST_CACHE_PREFIX = 'mingyu.remote.manifest.v1:';
export const REMOTE_MANIFEST_PATH = '/theme-assets-manifest.json';
const REMOTE_IMAGE_PATH = '/_mingyu/remote-image';
const REMOTE_SKIN_STYLE_ID = 'mingyu-remote-skin-tokens';
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 128 * 1024 * 1024;
const MAX_PACKAGE_COUNT = 64;
const MAX_PACKAGE_FILES = 1024;
const MAX_MANIFEST_FILES = 8192;

const BUILT_IN_COLOR_THEME_IDS = new Set(['blossom', 'jade', 'indigo', 'amber', 'violet']);
const VALID_REMOTE_SKIN_ID = /^[a-z0-9-]+$/;
const isRemoteSkinId = (id: string) => VALID_REMOTE_SKIN_ID.test(id) && !BUILT_IN_COLOR_THEME_IDS.has(id);

export type SkinThemeId = string;

export type RemoteSkinTokens = Partial<Record<'light' | 'dark', Record<string, string>>>;
export type RemoteSkinDefinition = {
  id: string; label: string; swatches: readonly [string, string, string]; tokens?: RemoteSkinTokens;
};
export type RemoteAssetFile = { path: string; bytes: number; hash: string };
export type RemoteAssetPackage = { fingerprint: string; bytes: number; files: RemoteAssetFile[] };
export interface RemoteAssetManifest {
  version: 1;
  skins?: RemoteSkinDefinition[];
  packageLabels?: Record<string, string>;
  packages: Record<string, RemoteAssetPackage>;
}

interface AssetPackageProgress {
  packageId: string;
  totalBytes: number;
  totalFiles: number;
}
export interface AssetDownloadProgress extends AssetPackageProgress {
  loadedBytes: number;
  completedFiles: number;
}
export interface CachedAssetPackageStat extends AssetPackageProgress {
  label: string;
  cachedFiles: number;
  cachedBytes: number;
}

export interface AssetSyncOptions {
  origin?: string;
  fetcher?: typeof fetch;
  cacheStorage?: CacheStorage;
  signal?: AbortSignal;
  onProgress?: (progress: AssetDownloadProgress) => void;
}

let customAssetOriginOverride: string | null = null;
const DEV_LOCAL_ASSET_PREFIX = (() => {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    if (env?.DEV && env?.VITE_LOCAL_ASSET_PREFIX === '/_dev-assets') {
      return '/_dev-assets';
    }
  } catch {}
  return '';
})();

export function isDevLocalAssetMode(explicitOrigin?: string): boolean {
  return Boolean(DEV_LOCAL_ASSET_PREFIX && !explicitOrigin && customAssetOriginOverride === null);
}

interface AssetSourceState {
  generation: number;
  promise?: Promise<RemoteAssetManifest | null>;
  manifest?: RemoteAssetManifest;
  files: Map<string, RemoteAssetFile>;
}

const assetSources = new Map<string, AssetSourceState>();
const ASSET_HASH = /^(?:[a-f0-9]{20}|[a-f0-9]{64})$/;
const THEME_FILE = /^(?:theme\.json|(?:logo|banner)\.webp|(?:cards\/(?:[a-z0-9-]+\/)*|fortune-status\/|xiaoliuren\/)[a-z0-9-]+\.webp)$/;
const TOKEN_NAMES = new Set(remoteSkinData.tokenNames);

function isColor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 160) return false;
  const color = value.trim();
  return /^(?:#[a-f0-9]{3,8}|transparent|currentcolor)$/i.test(color) ||
    /^(?:rgb|rgba|hsl|hsla)\([0-9.,% +\/-]+\)$/i.test(color);
}

function sanitizeTokens(value: unknown): Record<string, string> {
  return Object.fromEntries(Object.entries(asRecord(value) ?? {}).flatMap(([key, token]) =>
    TOKEN_NAMES.has(key) && (isColor(token) ||
      (key === '--surface-base-rgb' && typeof token === 'string' && /^\s*\d{1,3}(?:[, ]+\d{1,3}){2}\s*$/.test(token)))
      ? [[key, (token as string).trim()]] : [],
  ));
}

function formatCssVarsBlock(vars: Record<string, string> | undefined): string {
  return Object.entries(sanitizeTokens(vars)).map(([key, value]) => `${key}:${value}`).join(';');
}

function normalizeAssetOrigin(raw: string): string {
  try {
    const url = new URL(raw.trim());
    if (url.protocol === 'https:' && !url.username && !url.password &&
      url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch {}
  return '';
}

export function packagePrefix(id: string): string | null {
  const match = /^theme:([a-z0-9-]+)$/.exec(id);
  return match ? `/divination-themes/${match[1]}/` : null;
}

function validPath(path: string): boolean {
  const theme = /^\/divination-themes\/[a-z0-9-]+\/(.+)$/.exec(path);
  return Boolean(theme && THEME_FILE.test(theme[1]));
}

export function validateRemoteAssetManifest(input: unknown): RemoteAssetManifest | null {
  const value = asRecord(input);
  const rawPackages = asRecord(value?.packages);
  if (value?.version !== 1 || !rawPackages) return null;
  const packageEntries = Object.entries(rawPackages);
  const rawSkins = Array.isArray(value.skins) ? value.skins : [];
  const rawLabels = Object.entries(asRecord(value.packageLabels) ?? {});
  if (Math.max(packageEntries.length, rawSkins.length, rawLabels.length) > MAX_PACKAGE_COUNT) return null;
  const packages: RemoteAssetManifest['packages'] = Object.create(null);
  const seenPaths = new Set<string>();
  let manifestFiles = 0;
  for (const [id, entry] of packageEntries) {
    const prefix = packagePrefix(id);
    const pkg = asRecord(entry);
    if (!prefix || !pkg || typeof pkg.fingerprint !== 'string' || !ASSET_HASH.test(pkg.fingerprint) ||
      !Array.isArray(pkg.files)) continue;
    manifestFiles += pkg.files.length;
    if (pkg.files.length > MAX_PACKAGE_FILES || manifestFiles > MAX_MANIFEST_FILES) return null;
    const files: RemoteAssetFile[] = [];
    let bytes = 0;
    for (const entry of pkg.files) {
      const file = asRecord(entry);
      if (!file || typeof file.path !== 'string' || !file.path.startsWith(prefix) ||
        !validPath(file.path) || seenPaths.has(file.path) || typeof file.hash !== 'string' || !ASSET_HASH.test(file.hash) ||
        typeof file.bytes !== 'number' || !Number.isSafeInteger(file.bytes) || file.bytes <= 0) continue;
      bytes += file.bytes;
      if (file.bytes > MAX_ASSET_BYTES || bytes > MAX_PACKAGE_BYTES) return null;
      seenPaths.add(file.path);
      files.push({ path: file.path, hash: file.hash, bytes: file.bytes });
    }
    if (files.length) packages[id] = { fingerprint: pkg.fingerprint, files, bytes };
  }
  const packageLabels: Record<string, string> = Object.create(null);
  for (const [id, label] of rawLabels) {
    if (packagePrefix(id) && typeof label === 'string' && label.trim()) packageLabels[id] = label.trim();
  }
  const skins: RemoteSkinDefinition[] = [];
  const seenSkins = new Set<string>();
  for (const entry of rawSkins) {
    const skin = asRecord(entry);
    if (!skin || typeof skin.id !== 'string' || !isRemoteSkinId(skin.id) || seenSkins.has(skin.id) ||
        typeof skin.label !== 'string' || !skin.label.trim() || !Array.isArray(skin.swatches) ||
        skin.swatches.length !== 3 || !skin.swatches.every(isColor)) continue;
    seenSkins.add(skin.id);
    const [first, second, third] = skin.swatches;
    const tokens = asRecord(skin.tokens);
    skins.push({
      id: skin.id, label: skin.label.trim(), swatches: [first.trim(), second.trim(), third.trim()],
      ...(tokens ? { tokens: { light: sanitizeTokens(tokens.light), dark: sanitizeTokens(tokens.dark) } } : {}),
    });
  }
  return { version: 1, skins, packageLabels, packages };
}

function storeManifest(state: AssetSourceState, manifest: RemoteAssetManifest): void {
  state.manifest = manifest;
  state.files = new Map(Object.values(manifest.packages).flatMap((pkg) => pkg.files.map((file) => [file.path, file])));
}

function sourceState(origin: string, skipStorage = false): AssetSourceState {
  const existing = assetSources.get(origin);
  if (existing) return existing;
  const state: AssetSourceState = { generation: 0, files: new Map() };
  assetSources.set(origin, state);
  if (!skipStorage) {
    const raw = readLocalValue(REMOTE_MANIFEST_CACHE_PREFIX + origin);
    const manifest = raw && raw.length <= MAX_MANIFEST_BYTES && validateRemoteAssetManifest(readJsonRecord(raw));
    if (manifest) storeManifest(state, manifest);
  }
  return state;
}

export function buildRemoteSkinCssText(skins: readonly RemoteSkinDefinition[]): string {
  const chunks: string[] = [];
  for (const skin of skins) {
    if (!isRemoteSkinId(skin.id)) continue;
    const lightCss = formatCssVarsBlock(skin.tokens?.light);
    const darkCss = formatCssVarsBlock(skin.tokens?.dark);
    if (lightCss) chunks.push(`:root[data-accent-theme="${skin.id}"]{${lightCss}}`);
    if (darkCss) {
      chunks.push(`:root[data-theme="dark"][data-accent-theme="${skin.id}"]{${darkCss}}`);
      chunks.push(
        `@media (prefers-color-scheme:dark){:root:not([data-theme="light"])[data-accent-theme="${skin.id}"]{${darkCss}}}`,
      );
    }
  }
  return chunks.join('\n');
}

function applyRemoteSkinStyles(skins: readonly RemoteSkinDefinition[]): void {
  if (typeof document === 'undefined' || !document.head) return;
  const cssText = buildRemoteSkinCssText(skins);
  let styleEl = document.getElementById(REMOTE_SKIN_STYLE_ID) as HTMLStyleElement | null;
  if (!cssText) {
    styleEl?.remove();
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = REMOTE_SKIN_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  if (styleEl.textContent !== cssText) styleEl.textContent = cssText;
}

function readCachedSkins(originOverride?: string): readonly RemoteSkinDefinition[] {
  const origin = getAssetOrigin(originOverride);
  return origin ? sourceState(origin, isDevLocalAssetMode(originOverride)).manifest?.skins ?? [] : [];
}

export function hydrateCachedRemoteSkins(originOverride?: string): readonly RemoteSkinDefinition[] {
  const origin = getAssetOrigin(originOverride);
  const skins = readCachedSkins(originOverride);
  if (origin === getAssetOrigin()) applyRemoteSkinStyles(skins);
  return skins;
}

export function getRemoteSkins(): readonly RemoteSkinDefinition[] {
  return readCachedSkins();
}

export function setCustomAssetOriginOverride(origin: string | null): void {
  customAssetOriginOverride = origin === null ? null : normalizeAssetOrigin(origin);
  assetSources.clear();
  assetOriginRevision++;
  assetPackages.loaded?.cancelBackgroundWarmup();
  hydrateCachedRemoteSkins();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
}

export function getAssetOrigin(explicitOrigin?: string): string {
  return normalizeAssetOrigin(explicitOrigin ?? customAssetOriginOverride ?? ASSET_ORIGIN);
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

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildRemoteAssetUrl(path: string, hash?: string, originOverride?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getAssetOrigin(originOverride);
  const base = origin ? `${origin}${normalizedPath}` : normalizedPath;
  return hash ? `${base}?asset=${encodeURIComponent(hash)}` : base;
}

export function resolveRemoteAssetUrl(path: string, originOverride?: string): string | null {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!validPath(normalizedPath) || !normalizedPath.endsWith('.webp')) return null;
  const origin = getAssetOrigin(originOverride);
  const useDevLocal = isDevLocalAssetMode(originOverride);
  const file = origin ? sourceState(origin, useDevLocal).files.get(normalizedPath) : undefined;
  if (!file) return null;
  if (useDevLocal) {
    return `${DEV_LOCAL_ASSET_PREFIX}${normalizedPath}?asset=${encodeURIComponent(file.hash)}`;
  }
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return null;
  const source = buildRemoteAssetUrl(normalizedPath, file.hash, origin);
  return `${REMOTE_IMAGE_PATH}?src=${encodeURIComponent(source)}`;
}

export function isEssentialSkinAssetPath(path: string): boolean {
  return ['/logo.webp', '/banner.webp', '/theme.json', '/cards/tarot/back.webp'].some((suffix) => path.endsWith(suffix));
}

function skinAssetUrl(themeId: string, path: string, originOverride?: string): string | null {
  if (!isRemoteSkinId(themeId) || !getAssetOrigin(originOverride)) return null;
  return resolveRemoteAssetUrl(`/divination-themes/${themeId}/${path}.webp`, originOverride);
}

const skinImage = (path: string) => (themeId: string, originOverride?: string) => skinAssetUrl(themeId, path, originOverride);

export const getSkinLogoUrl = skinImage('logo');

export const getSkinBannerUrl = skinImage('banner');

export const getSkinCardBackUrl = skinImage('cards/tarot/back');

const SKIN_CARD_NUMBERS = remoteSkinData.cardNumbers;

function skinCardSlug(value?: string): string {
  const slug = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return VALID_REMOTE_SKIN_ID.test(slug) ? slug : '';
}

function numberedSkinCardUrl(
  deck: keyof typeof SKIN_CARD_NUMBERS, themeId: string, number: number, originOverride?: string, cardId?: string,
): string | null {
  const { min, max, digits } = SKIN_CARD_NUMBERS[deck];
  if (!Number.isInteger(number) || number < min || number > max) return null;
  for (const width of digits) {
    const url = skinAssetUrl(themeId, `cards/${deck}/${String(number).padStart(width, '0')}`, originOverride);
    if (url) return url;
  }
  const slug = skinCardSlug(cardId);
  return slug ? skinAssetUrl(themeId, `cards/${deck}/${slug}`, originOverride) : null;
}

const numberedSkinImage = (deck: keyof typeof SKIN_CARD_NUMBERS) =>
  (themeId: string, number: number, originOverride?: string) => numberedSkinCardUrl(deck, themeId, number, originOverride);

export const getSkinTarotCardUrl = numberedSkinImage('tarot');

export const getSkinLenormandCardUrl = numberedSkinImage('lenormand');

export const getSkinOracleCardUrl = numberedSkinImage('oracle');

export function getSkinRuneCardBackUrl(themeId: string, originOverride?: string): string | null {
  return skinAssetUrl(themeId, 'cards/runes/back', originOverride) ?? getSkinCardBackUrl(themeId, originOverride);
}

export function getSkinRuneCardUrl(
  themeId: string, number: number, runeId?: string, originOverride?: string,
): string | null {
  return numberedSkinCardUrl('runes', themeId, number, originOverride, runeId);
}

export function getSkinZiweiCardBackUrl(themeId: string, originOverride?: string): string | null {
  return skinAssetUrl(themeId, 'cards/ziwei-cards/back', originOverride) ?? getSkinCardBackUrl(themeId, originOverride);
}

export function getSkinZiweiCardUrl(
  themeId: string, number: number, cardId?: string, originOverride?: string,
): string | null {
  return numberedSkinCardUrl('ziwei-cards', themeId, number, originOverride, cardId);
}

export type ZiweiSihuaSlug = 'lu' | 'quan' | 'ke' | 'ji';

export function getSkinZiweiSihuaUrl(themeId: string, slug: ZiweiSihuaSlug, originOverride?: string): string | null {
  return skinAssetUrl(themeId, `cards/ziwei-cards/sihua/${slug}`, originOverride);
}

export function getSkinZiweiCombinationUrl(themeId: string, comboId: string, originOverride?: string): string | null {
  const slug = skinCardSlug(comboId);
  return slug ? skinAssetUrl(themeId, `cards/ziwei-cards/combinations/${slug}`, originOverride) : null;
}

export function getActiveSkinThemeFromDocument(): SkinThemeId | null {
  if (typeof document === 'undefined') return null;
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
  if (!options?.forceRefresh && state.manifest && !offline) return state.manifest;

  const fetcher = options?.fetcher ?? globalThis.fetch;
  const cacheStorage = options?.cacheStorage ?? globalThis.caches;
  const generation = ++state.generation;
  const isCurrent = () => assetSources.get(origin) === state && generation === state.generation;
  const manifestUrl = `${useDevLocal ? DEV_LOCAL_ASSET_PREFIX : origin}${REMOTE_MANIFEST_PATH}`;

  const applyManifest = (manifest: RemoteAssetManifest, fromNetwork: boolean) => {
    if (!isCurrent()) return assetSources.get(origin)?.manifest ?? null;
    storeManifest(state, manifest);
    if (fromNetwork && !useDevLocal) {
      try {
        localStorage.setItem(REMOTE_MANIFEST_CACHE_PREFIX + origin, JSON.stringify(manifest));
      } catch {}
    }
    if (origin === getAssetOrigin()) {
      applyRemoteSkinStyles(manifest.skins ?? []);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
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

async function parseAssetManifest(response: Response): Promise<RemoteAssetManifest> {
  if (response.status !== 200) throw new Error(`资源清单拉取失败（${response.status}）`);
  const bytes = await readResponseBytes(response, MAX_MANIFEST_BYTES, '资源清单超出字节上限。');
  const manifest = validateRemoteAssetManifest(JSON.parse(new TextDecoder().decode(bytes)));
  if (!manifest) throw new Error('资源清单格式无效');
  return manifest;
}

export function makeAbortError(): Error {
  const err = new Error('下载已取消');
  err.name = 'AbortError';
  return err;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw makeAbortError();
}

export async function readResponseBytes(
  response: Response, limit: number, limitMessage: string, signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = response.body;
  if (!body) throw new Error('资源响应为空。');
  const encoding = response.headers.get('content-encoding')?.toLowerCase();
  const length = response.headers.get('content-length');
  try {
    throwIfAborted(signal);
    if ((!encoding || encoding === 'identity') && length !== null && Number(length) > limit) {
      throw new Error(limitMessage);
    }
    return await readStreamWithLimit(body, limit, () => new Error(limitMessage), signal) as Uint8Array<ArrayBuffer>;
  } catch (error) {
    void body.cancel().catch(() => undefined);
    throwIfAborted(signal);
    throw error;
  }
}

export async function openOptionalCache(cacheStorage: CacheStorage, name: string): Promise<Cache | null> {
  if (typeof cacheStorage.has === 'function' && !(await cacheStorage.has(name))) return null;
  return cacheStorage.open(name);
}

export const manifestFilesForOrigin = (origin: string) => assetSources.get(origin)?.files;

type PackageModule = typeof import('./remote-asset-packages');
let assetOriginRevision = 0;
const assetPackages = retryableModule(async () => {
  const module = await import('./remote-asset-packages');
  if (!module?.ensureAssetPackage) throw new Error('资源包模块加载失败。');
  return module;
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
  const revision = assetOriginRevision;
  try {
    const packages = assetPackages.loaded ?? await assetPackages.load();
    if (revision === assetOriginRevision) await packages.warmAssetPackageInBackground(id, options);
  } catch (error) {
    warnDev('remote-assets', '后台预热远程资源失败', error);
  }
};
export async function waitForBackgroundWarmup(): Promise<void> {
  const packages = assetPackages.loaded ?? await assetPackages.pending?.catch(() => undefined);
  await packages?.waitForBackgroundWarmup();
}
