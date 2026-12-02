import { ASSET_ORIGIN } from './brand-config';
import { warnDev } from './lib/dev-log';

export const ASSET_CACHE_NAME = 'mingyu-remote-assets-v1';
export const REMOTE_IMAGE_CACHE_NAME = 'mingyu-remote-images-v1';
const REMOTE_MANIFEST_CACHE_PREFIX = 'mingyu.remote.manifest.v1:';
const REMOTE_IMAGE_PATH = '/_mingyu/remote-image';
const REMOTE_SKIN_STYLE_ID = 'mingyu-remote-skin-tokens';

const BUILT_IN_COLOR_THEME_IDS = new Set(['blossom', 'jade', 'indigo', 'amber', 'violet']);
const VALID_REMOTE_SKIN_ID = /^[a-z0-9-]+$/;

export type SkinThemeId = string;

export interface RemoteSkinTokens {
  light?: Record<string, string>;
  dark?: Record<string, string>;
}

export interface RemoteSkinDefinition {
  id: string;
  label: string;
  swatches: readonly [string, string, string];
  tokens?: RemoteSkinTokens;
}

export interface RemoteAssetFile {
  path: string;
  bytes: number;
  hash: string;
}

export interface RemoteAssetPackage {
  fingerprint: string;
  bytes: number;
  files: RemoteAssetFile[];
}

export interface RemoteAssetManifest {
  version: 1;
  skins?: RemoteSkinDefinition[];
  packageLabels?: Record<string, string>;
  packages: Record<string, RemoteAssetPackage>;
}

export interface AssetDownloadProgress {
  packageId: string;
  loadedBytes: number;
  totalBytes: number;
  completedFiles: number;
  totalFiles: number;
}

export interface CachedAssetPackageStat {
  packageId: string;
  label: string;
  cachedFiles: number;
  totalFiles: number;
  cachedBytes: number;
  totalBytes: number;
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

function isDevLocalAssetMode(explicitOrigin?: string): boolean {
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
const TOKEN_NAMES = new Set([
  '--accent', '--accent-strong', '--accent-deep', '--accent-hover', '--accent-soft', '--accent-soft-strong',
  '--accent-surface', '--accent-surface-solid', '--accent-contrast', '--highlight-soft',
  '--secondary', '--secondary-strong', '--secondary-soft', '--secondary-soft-strong',
  '--surface-base', '--surface-base-rgb', '--surface-panel', '--surface-page', '--surface-page-end',
  '--surface-soft', '--surface-soft-solid', '--surface-muted', '--surface-muted-solid',
  '--surface-elevated', '--surface-elevated-strong', '--surface-overlay', '--ws-canvas',
  '--border', '--border-soft', '--border-strong', '--border-contrast', '--backdrop-scrim',
  '--text-primary', '--text-secondary', '--text-strong', '--text-soft', '--text-muted', '--text-body', '--text-heading',
  '--state-idle-surface', '--state-hover-surface', '--state-selected-surface', '--state-selected-surface-strong',
  '--state-selected-text', '--danger-text', '--success-text',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isColor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 160) return false;
  const color = value.trim();
  return /^(?:#[a-f0-9]{3,8}|transparent|currentcolor)$/i.test(color) ||
    /^(?:rgb|rgba|hsl|hsla)\([0-9.,% +\/-]+\)$/i.test(color);
}

function sanitizeTokens(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([key, token]) =>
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

function packagePrefix(id: string): string | null {
  const match = /^theme:([a-z0-9-]+)$/.exec(id);
  return match ? `/divination-themes/${match[1]}/` : null;
}

function validPath(path: string): boolean {
  const theme = /^\/divination-themes\/[a-z0-9-]+\/(.+)$/.exec(path);
  return Boolean(theme && THEME_FILE.test(theme[1]));
}

export function validateRemoteAssetManifest(value: unknown): RemoteAssetManifest | null {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.packages)) return null;
  const packages: RemoteAssetManifest['packages'] = Object.create(null);
  const seenPaths = new Set<string>();
  for (const [id, pkg] of Object.entries(value.packages)) {
    const prefix = packagePrefix(id);
    if (!prefix || !isRecord(pkg) || typeof pkg.fingerprint !== 'string' || !ASSET_HASH.test(pkg.fingerprint) ||
      !Array.isArray(pkg.files)) continue;
    const files: RemoteAssetFile[] = [];
    for (const file of pkg.files) {
      if (!isRecord(file) || typeof file.path !== 'string' || !file.path.startsWith(prefix) ||
        !validPath(file.path) || seenPaths.has(file.path) || typeof file.hash !== 'string' || !ASSET_HASH.test(file.hash) ||
        typeof file.bytes !== 'number' || !Number.isSafeInteger(file.bytes) || file.bytes <= 0) continue;
      seenPaths.add(file.path);
      files.push({ path: file.path, hash: file.hash, bytes: file.bytes });
    }
    if (files.length) packages[id] = { fingerprint: pkg.fingerprint, files, bytes: files.reduce((sum, file) => sum + file.bytes, 0) };
  }
  const packageLabels: Record<string, string> = Object.create(null);
  if (isRecord(value.packageLabels)) {
    for (const [id, label] of Object.entries(value.packageLabels)) {
      if (packagePrefix(id) && typeof label === 'string' && label.trim()) packageLabels[id] = label.trim();
    }
  }
  const skins: RemoteSkinDefinition[] = [];
  const seenSkins = new Set<string>();
  if (Array.isArray(value.skins)) {
    for (const skin of value.skins) {
      if (!isRecord(skin) || typeof skin.id !== 'string' || !VALID_REMOTE_SKIN_ID.test(skin.id) ||
        BUILT_IN_COLOR_THEME_IDS.has(skin.id) || seenSkins.has(skin.id) ||
        typeof skin.label !== 'string' || !skin.label.trim() || !Array.isArray(skin.swatches) ||
        skin.swatches.length !== 3 || !skin.swatches.every(isColor)) continue;
      seenSkins.add(skin.id);
      skins.push({
        id: skin.id,
        label: skin.label.trim(),
        swatches: [skin.swatches[0].trim(), skin.swatches[1].trim(), skin.swatches[2].trim()],
        ...(isRecord(skin.tokens) ? { tokens: { light: sanitizeTokens(skin.tokens.light), dark: sanitizeTokens(skin.tokens.dark) } } : {}),
      });
    }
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
    try {
      const raw = localStorage.getItem(REMOTE_MANIFEST_CACHE_PREFIX + origin);
      const manifest = raw && validateRemoteAssetManifest(JSON.parse(raw));
      if (manifest) storeManifest(state, manifest);
    } catch {}
  }
  return state;
}

export function buildRemoteSkinCssText(skins: readonly RemoteSkinDefinition[]): string {
  const chunks: string[] = [];
  for (const skin of skins) {
    if (!VALID_REMOTE_SKIN_ID.test(skin.id) || BUILT_IN_COLOR_THEME_IDS.has(skin.id)) continue;
    const lightCss = formatCssVarsBlock(skin.tokens?.light);
    const darkCss = formatCssVarsBlock(skin.tokens?.dark);
    if (lightCss) {
      chunks.push(`:root[data-accent-theme="${skin.id}"]{${lightCss}}`);
    }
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
  if (styleEl.textContent !== cssText) {
    styleEl.textContent = cssText;
  }
}

export function hydrateCachedRemoteSkins(originOverride?: string): readonly RemoteSkinDefinition[] {
  const origin = getAssetOrigin(originOverride);
  const skins = origin ? sourceState(origin, isDevLocalAssetMode(originOverride)).manifest?.skins ?? [] : [];
  if (origin === getAssetOrigin()) applyRemoteSkinStyles(skins);
  return skins;
}

export function getRemoteSkins(): readonly RemoteSkinDefinition[] {
  const origin = getAssetOrigin();
  return origin ? sourceState(origin, isDevLocalAssetMode()).manifest?.skins ?? [] : [];
}

export function setCustomAssetOriginOverride(origin: string | null): void {
  customAssetOriginOverride = origin === null ? null : normalizeAssetOrigin(origin);
  assetSources.clear();
  for (const task of backgroundWarmups.values()) task.controller.abort();
  hydrateCachedRemoteSkins();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
}

export function getAssetOrigin(explicitOrigin?: string): string {
  return normalizeAssetOrigin(explicitOrigin ?? customAssetOriginOverride ?? ASSET_ORIGIN);
}

export function isSkinThemeId(themeId: string): boolean {
  return Boolean(getAssetOrigin()) && VALID_REMOTE_SKIN_ID.test(themeId) && !BUILT_IN_COLOR_THEME_IDS.has(themeId);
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
  return (
    path.endsWith('/logo.webp') ||
    path.endsWith('/banner.webp') ||
    path.endsWith('/theme.json') ||
    path.endsWith('/cards/tarot/back.webp')
  );
}

export function getSkinLogoUrl(themeId: string, originOverride?: string): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  return resolveRemoteAssetUrl(`/divination-themes/${themeId}/logo.webp`, originOverride);
}

export function getSkinBannerUrl(themeId: string, originOverride?: string): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  return resolveRemoteAssetUrl(`/divination-themes/${themeId}/banner.webp`, originOverride);
}

export function getSkinCardBackUrl(themeId: string, originOverride?: string): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  return resolveRemoteAssetUrl(`/divination-themes/${themeId}/cards/tarot/back.webp`, originOverride);
}

export function getSkinTarotCardUrl(
  themeId: string,
  index: number,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  if (!Number.isInteger(index) || index < 0 || index > 77) return null;
  return resolveRemoteAssetUrl(
    `/divination-themes/${themeId}/cards/tarot/${String(index).padStart(3, '0')}.webp`,
    originOverride,
  );
}

export function getSkinLenormandCardUrl(
  themeId: string,
  id: number,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  if (!Number.isInteger(id) || id < 1 || id > 36) return null;
  return resolveRemoteAssetUrl(
    `/divination-themes/${themeId}/cards/lenormand/${String(id).padStart(2, '0')}.webp`,
    originOverride,
  );
}

export function getSkinOracleCardUrl(
  themeId: string,
  id: number,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  if (!Number.isInteger(id) || id < 1 || id > 60) return null;
  return resolveRemoteAssetUrl(
    `/divination-themes/${themeId}/cards/oracle/${String(id).padStart(2, '0')}.webp`,
    originOverride,
  );
}

export function getSkinRuneCardBackUrl(themeId: string, originOverride?: string): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  return (
    resolveRemoteAssetUrl(`/divination-themes/${themeId}/cards/runes/back.webp`, originOverride) ??
    getSkinCardBackUrl(themeId, originOverride)
  );
}

export function getSkinRuneCardUrl(
  themeId: string,
  number: number,
  runeId?: string,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  if (!Number.isInteger(number) || number < 1 || number > 24) return null;
  const candidates = [
    `/divination-themes/${themeId}/cards/runes/${String(number).padStart(2, '0')}.webp`,
    `/divination-themes/${themeId}/cards/runes/${String(number).padStart(3, '0')}.webp`,
  ];
  const cleanSlug = typeof runeId === 'string' ? runeId.trim().toLowerCase() : '';
  if (cleanSlug && /^[a-z0-9-]+$/.test(cleanSlug)) {
    candidates.push(`/divination-themes/${themeId}/cards/runes/${cleanSlug}.webp`);
  }
  for (const path of candidates) {
    const resolved = resolveRemoteAssetUrl(path, originOverride);
    if (resolved) return resolved;
  }
  return null;
}

export function getSkinZiweiCardBackUrl(themeId: string, originOverride?: string): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  return resolveRemoteAssetUrl(`/divination-themes/${themeId}/cards/ziwei-cards/back.webp`, originOverride);
}

export function getSkinZiweiCardUrl(
  themeId: string,
  number: number,
  cardId?: string,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) return null;
  if (!Number.isInteger(number) || number < 1 || number > 28) return null;
  const candidates = [
    `/divination-themes/${themeId}/cards/ziwei-cards/${String(number).padStart(2, '0')}.webp`,
    `/divination-themes/${themeId}/cards/ziwei-cards/${String(number).padStart(3, '0')}.webp`,
  ];
  const cleanSlug = typeof cardId === 'string' ? cardId.trim().toLowerCase() : '';
  if (cleanSlug && /^[a-z0-9-]+$/.test(cleanSlug)) {
    candidates.push(`/divination-themes/${themeId}/cards/ziwei-cards/${cleanSlug}.webp`);
  }
  for (const path of candidates) {
    const resolved = resolveRemoteAssetUrl(path, originOverride);
    if (resolved) return resolved;
  }
  return null;
}

export type ZiweiSihuaSlug = 'lu' | 'quan' | 'ke' | 'ji';

export function getSkinZiweiSihuaUrl(
  themeId: string,
  slug: ZiweiSihuaSlug,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) {
    return null;
  }
  return resolveRemoteAssetUrl(
    `/divination-themes/${themeId}/cards/ziwei-cards/sihua/${slug}.webp`,
    originOverride,
  );
}

export function getSkinZiweiCombinationUrl(
  themeId: string,
  comboId: string,
  originOverride?: string,
): string | null {
  if (!VALID_REMOTE_SKIN_ID.test(themeId) || BUILT_IN_COLOR_THEME_IDS.has(themeId) || !getAssetOrigin(originOverride)) {
    return null;
  }
  const cleanId = typeof comboId === 'string' ? comboId.trim().toLowerCase() : '';
  if (!cleanId || !/^[a-z0-9-]+$/.test(cleanId)) return null;
  return resolveRemoteAssetUrl(
    `/divination-themes/${themeId}/cards/ziwei-cards/combinations/${cleanId}.webp`,
    originOverride,
  );
}

export function getActiveSkinThemeFromDocument(): SkinThemeId | null {
  if (typeof document === 'undefined') return null;
  const attr = document.documentElement?.getAttribute('data-accent-theme') ?? '';
  return isSkinThemeId(attr) ? attr : null;
}

export async function loadAssetManifest(
  options?: { forceRefresh?: boolean; origin?: string; fetcher?: typeof fetch },
): Promise<RemoteAssetManifest | null> {
  const origin = getAssetOrigin(options?.origin);
  if (!origin) return null;
  const useDevLocal = isDevLocalAssetMode(options?.origin);
  const state = sourceState(origin, useDevLocal);
  if (!options?.forceRefresh && state.promise) return state.promise;
  if (!options?.forceRefresh && state.manifest) return state.manifest;

  const fetcher = options?.fetcher ?? globalThis.fetch;
  if (typeof fetcher !== 'function') return state.manifest ?? null;
  const generation = ++state.generation;
  const isCurrent = () => assetSources.get(origin) === state && generation === state.generation;
  const manifestUrl = useDevLocal
    ? `${DEV_LOCAL_ASSET_PREFIX}/theme-assets-manifest.json`
    : `${origin}/theme-assets-manifest.json`;

  const request = Promise.resolve().then(async () => {
    const res = await fetcher(manifestUrl, {
      cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    if (res.status !== 200) throw new Error(`资源清单拉取失败（${res.status}）`);
    const manifest = validateRemoteAssetManifest(await res.json());
    if (!manifest) throw new Error('资源清单格式无效');
    if (!isCurrent()) return assetSources.get(origin)?.manifest ?? null;
    storeManifest(state, manifest);
    if (!useDevLocal) {
      try {
        localStorage.setItem(REMOTE_MANIFEST_CACHE_PREFIX + origin, JSON.stringify(manifest));
      } catch {}
    }
    if (origin === getAssetOrigin()) {
      applyRemoteSkinStyles(manifest.skins ?? []);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
    }
    return manifest;
  }).catch((err) => {
    if (!isCurrent()) return assetSources.get(origin)?.manifest ?? null;
    if (state.manifest) return state.manifest;
    throw err;
  }).finally(() => {
    if (isCurrent()) state.promise = undefined;
  });
  state.promise = request;
  return request;
}

async function cleanupOutdatedCacheEntries(cache: Cache, origin: string): Promise<void> {
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (url.origin !== origin) continue;
    const files = assetSources.get(origin)?.files;
    if (!files) return;
    const current = files.get(url.pathname);
    if (!current || url.searchParams.get('asset') !== current.hash) await cache.delete(request);
  }
}

const VERIFIED_HASH_HEADER = 'x-mingyu-verified-asset-sha256';

function isAssetResponse(file: RemoteAssetFile, response: Response | undefined): boolean {
  const contentType = response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  return response?.status === 200 && response.body !== null &&
    contentType === (file.path.endsWith('.webp') ? 'image/webp' : 'application/json');
}

function isCachedAsset(file: RemoteAssetFile, response: Response | undefined): boolean {
  return isAssetResponse(file, response) && response?.headers.get(VERIFIED_HASH_HEADER) === file.hash;
}

function makeAbortError(): Error {
  const err = new Error('下载已取消');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw makeAbortError();
  }
}

async function fetchAndCacheFiles(
  files: readonly RemoteAssetFile[],
  options: {
    origin: string;
    cache: Cache;
    fetcher: typeof fetch;
    signal?: AbortSignal;
    concurrency?: number;
    onFileDone?: (file: RemoteAssetFile) => void;
  },
): Promise<number> {
  if (files.length === 0) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('当前处于离线状态，无法下载皮肤资源');
  }
  const controller = new AbortController();
  const abortBatch = () => controller.abort();
  throwIfAborted(options.signal);
  options.signal?.addEventListener('abort', abortBatch, { once: true });
  let cursor = 0;
  let downloaded = 0;
  const workerCount = Math.min(options.concurrency ?? 8, files.length);
  const worker = async () => {
    while (cursor < files.length) {
      throwIfAborted(controller.signal);
      const file = files[cursor++];
      if (!file) return;
      const url = buildRemoteAssetUrl(file.path, file.hash, options.origin);
      const response = await options.fetcher(url, {
        cache: 'force-cache',
        mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      throwIfAborted(controller.signal);
      if (!isAssetResponse(file, response)) {
        throw new Error(`资源下载失败（${response.status}）：${file.path}`);
      }
      const content = await response.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', content);
      const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (content.byteLength !== file.bytes || !hash.startsWith(file.hash)) {
        throw new Error(`资源校验失败：${file.path}`);
      }
      throwIfAborted(controller.signal);
      await options.cache.put(url, new Response(content, {
        headers: {
          'content-type': response.headers.get('content-type')!,
          [VERIFIED_HASH_HEADER]: file.hash,
        },
      }));
      throwIfAborted(controller.signal);
      downloaded += 1;
      options.onFileDone?.(file);
    }
  };
  let firstError: { cause: unknown } | undefined;
  try {
    await Promise.all(Array.from({ length: workerCount }, () => worker().catch((error) => {
      firstError ??= { cause: error };
      controller.abort();
    })));
    if (firstError) throw firstError.cause;
    throwIfAborted(controller.signal);
  } finally {
    options.signal?.removeEventListener('abort', abortBatch);
  }
  return downloaded;
}

export async function ensureAssetPackage(
  packageId: string,
  options: AssetSyncOptions = {},
): Promise<{ ok: boolean; downloaded: number; totalFiles: number; reason?: string }> {
  throwIfAborted(options.signal);
  const origin = getAssetOrigin(options.origin);
  if (!origin) {
    return { ok: false, downloaded: 0, totalFiles: 0, reason: '未配置远程资源源地址' };
  }
  const cacheStorage = options.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  const fetcher = options.fetcher ?? globalThis.fetch;
  if (!cacheStorage || typeof fetcher !== 'function') {
    return { ok: false, downloaded: 0, totalFiles: 0, reason: '当前环境不支持本地持久化缓存' };
  }

  const manifest = await loadAssetManifest({ origin, fetcher });
  throwIfAborted(options.signal);
  const assetPackage = manifest?.packages[packageId];
  if (!assetPackage) {
    return { ok: false, downloaded: 0, totalFiles: 0, reason: `未找到资源包：${packageId}` };
  }
  if (isDevLocalAssetMode(options.origin)) {
    options.onProgress?.({
      packageId,
      loadedBytes: assetPackage.bytes,
      totalBytes: assetPackage.bytes,
      completedFiles: assetPackage.files.length,
      totalFiles: assetPackage.files.length,
    });
    return { ok: true, downloaded: 0, totalFiles: assetPackage.files.length };
  }

  const cache = await cacheStorage.open(ASSET_CACHE_NAME);
  await cleanupOutdatedCacheEntries(cache, origin);
  throwIfAborted(options.signal);

  let loadedBytes = 0;
  let completedFiles = 0;
  const pending: RemoteAssetFile[] = [];

  for (const file of assetPackage.files) {
    throwIfAborted(options.signal);
    const url = buildRemoteAssetUrl(file.path, file.hash, origin);
    const hit = await cache.match(url);
    if (isCachedAsset(file, hit)) {
      loadedBytes += file.bytes;
      completedFiles += 1;
    } else {
      pending.push(file);
    }
  }

  pending.sort((a, b) => Number(isEssentialSkinAssetPath(b.path)) - Number(isEssentialSkinAssetPath(a.path)));

  const totalFiles = assetPackage.files.length;
  const report = () => {
    if (options.signal?.aborted) return;
    options.onProgress?.({
      packageId,
      loadedBytes: Math.min(assetPackage.bytes, loadedBytes),
      totalBytes: assetPackage.bytes,
      completedFiles,
      totalFiles,
    });
  };
  report();
  throwIfAborted(options.signal);

  if (pending.length === 0) {
    return { ok: true, downloaded: 0, totalFiles };
  }

  const downloaded = await fetchAndCacheFiles(pending, {
    origin,
    cache,
    fetcher,
    signal: options.signal,
    concurrency: 8,
    onFileDone: (file) => {
      loadedBytes += file.bytes;
      completedFiles += 1;
      report();
    },
  });
  return { ok: true, downloaded, totalFiles };
}

interface BackgroundWarmup {
  id: string;
  controller: AbortController;
  essentials: Promise<void>;
  done: Promise<void>;
}

const backgroundWarmups = new Map<string, BackgroundWarmup>();

export async function waitForBackgroundWarmup(): Promise<void> {
  await Promise.all([...backgroundWarmups.values()].map((task) => task.done));
}

export async function warmAssetPackageInBackground(
  packageId: string,
  options: { origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage } = {},
): Promise<void> {
  const origin = getAssetOrigin(options.origin);
  const cacheStorage = options.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  const fetcher = options.fetcher ?? globalThis.fetch;
  if (!origin || !cacheStorage || typeof fetcher !== 'function') return;
  if (isDevLocalAssetMode(options.origin)) {
    await loadAssetManifest({ origin, fetcher }).catch(() => null);
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const requestId = `${origin}:${packageId}`;
  const category = 'skin';
  const previous = backgroundWarmups.get(category);
  if (previous?.id === requestId && !previous.controller.signal.aborted) return previous.essentials;
  previous?.controller.abort();
  const controller = new AbortController();
  let essentialsReady!: () => void;
  const essentials = new Promise<void>((resolve) => { essentialsReady = resolve; });

  const done = (async () => {
    try {
      await previous?.done;
      throwIfAborted(controller.signal);
      const manifest = await loadAssetManifest({ origin, fetcher });
      throwIfAborted(controller.signal);
      const assetPackage = manifest?.packages[packageId];
      if (!assetPackage) return;

      const cache = await cacheStorage.open(ASSET_CACHE_NAME);
      await cleanupOutdatedCacheEntries(cache, origin);
      const first: RemoteAssetFile[] = [];
      const rest: RemoteAssetFile[] = [];
      for (const [index, file] of assetPackage.files.entries()) {
        throwIfAborted(controller.signal);
        const hit = await cache.match(buildRemoteAssetUrl(file.path, file.hash, origin));
        if (isCachedAsset(file, hit)) continue;
        const essential = packageId.startsWith('theme:') ? isEssentialSkinAssetPath(file.path) : index < 2;
        (essential ? first : rest).push(file);
      }
      const syncOptions = { origin, cache, fetcher, signal: controller.signal };
      await fetchAndCacheFiles(first, { ...syncOptions, concurrency: 4 });
      essentialsReady();
      await fetchAndCacheFiles(rest, { ...syncOptions, concurrency: 6 });
    } catch (err) {
      if (!controller.signal.aborted) warnDev('remote-assets', '后台预热远程资源失败', err);
    } finally {
      essentialsReady();
      if (backgroundWarmups.get(category)?.controller === controller) backgroundWarmups.delete(category);
    }
  })();
  backgroundWarmups.set(category, { id: requestId, controller, essentials, done });
  await essentials;
}

async function openOptionalCache(cacheStorage: CacheStorage, name: string): Promise<Cache | null> {
  if (typeof cacheStorage.has === 'function' && !(await cacheStorage.has(name))) return null;
  return cacheStorage.open(name);
}

export async function getCachedPackageStats(
  options: { origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage } = {},
): Promise<CachedAssetPackageStat[]> {
  const origin = getAssetOrigin(options.origin);
  const cacheStorage = options.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  if (!cacheStorage) return [];

  const assetCache = await cacheStorage.open(ASSET_CACHE_NAME);
  const imageCache = await openOptionalCache(cacheStorage, REMOTE_IMAGE_CACHE_NAME);
  const cachedUrls = new Set([
    ...(await assetCache.keys()).map((req) => req.url),
    ...(imageCache ? (await imageCache.keys()).map((req) => req.url) : []),
  ]);

  if (origin) {
    try {
      const manifest = await loadAssetManifest({ origin, fetcher: options.fetcher });
      if (manifest) {
        const stats: CachedAssetPackageStat[] = [];
        for (const [packageId, pkg] of Object.entries(manifest.packages)) {
          let cachedFiles = 0;
          let cachedBytes = 0;
          for (const file of pkg.files) {
            const url = buildRemoteAssetUrl(file.path, file.hash, origin);
            if (!cachedUrls.has(url)) continue;
            const hit = isCachedAsset(file, await assetCache.match(url))
              || (imageCache !== null && isCachedAsset(file, await imageCache.match(url)));
            if (hit) {
              cachedFiles += 1;
              cachedBytes += file.bytes;
            }
          }
          if (cachedFiles > 0) {
            stats.push({
              packageId,
              label: formatAssetPackageLabel(packageId),
              cachedFiles,
              totalFiles: pkg.files.length,
              cachedBytes,
              totalBytes: pkg.bytes,
            });
          }
        }
        return stats;
      }
    } catch (err) {
      warnDev('remote-assets', '按清单统计缓存失败，回退至路径聚合', err);
    }
  }

  // 无清单时按路径前缀粗略聚合
  const groups = new Map<string, number>();
  for (const urlStr of cachedUrls) {
    try {
      const url = new URL(urlStr);
      if (origin && url.origin !== origin) continue;
      const { pathname } = url;
      const themeMatch = /^\/divination-themes\/([^/]+)\//.exec(pathname);
      const pkgId = themeMatch ? `theme:${themeMatch[1]}` : 'other';
      groups.set(pkgId, (groups.get(pkgId) ?? 0) + 1);
    } catch {}
  }
  return Array.from(groups.entries()).map(([packageId, count]) => ({
    packageId,
    label: formatAssetPackageLabel(packageId),
    cachedFiles: count,
    totalFiles: count,
    cachedBytes: 0,
    totalBytes: 0,
  }));
}

export async function deleteCachedPackage(
  packageId: string,
  options: { origin?: string; fetcher?: typeof fetch; cacheStorage?: CacheStorage } = {},
): Promise<number> {
  const cacheStorage = options.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  if (!cacheStorage) return 0;

  const assetCache = await cacheStorage.open(ASSET_CACHE_NAME);
  const imageCache = await openOptionalCache(cacheStorage, REMOTE_IMAGE_CACHE_NAME);
  const activeCaches = [assetCache, ...(imageCache ? [imageCache] : [])];
  const origin = getAssetOrigin(options.origin);
  let removed = 0;

  if (origin) {
    try {
      const manifest = await loadAssetManifest({ origin, fetcher: options.fetcher });
      const pkg = manifest?.packages[packageId];
      if (pkg) {
        for (const file of pkg.files) {
          const url = buildRemoteAssetUrl(file.path, file.hash, origin);
          for (const bucket of activeCaches) {
            if (await bucket.delete(url)) removed += 1;
          }
        }
        return removed;
      }
    } catch (err) {
      warnDev('remote-assets', '按清单删除缓存包失败，回退至前缀清理', err);
    }
  }

  const prefix = packageId.startsWith('theme:')
    ? `/divination-themes/${packageId.slice('theme:'.length)}/`
    : '';
  if (!prefix) return 0;

  for (const bucket of activeCaches) {
    const keys = await bucket.keys();
    for (const req of keys) {
      try {
        const url = new URL(req.url);
        if (origin && url.origin !== origin) continue;
        if (url.pathname.startsWith(prefix) && (await bucket.delete(req))) {
          removed += 1;
        }
      } catch {}
    }
  }
  return removed;
}

export async function clearAllCachedPackages(
  options: { cacheStorage?: CacheStorage } = {},
): Promise<boolean> {
  const cacheStorage = options.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
  if (!cacheStorage) return false;
  for (const task of backgroundWarmups.values()) task.controller.abort();
  await waitForBackgroundWarmup();
  const [assetsDeleted, imagesDeleted] = await Promise.all([
    cacheStorage.delete(ASSET_CACHE_NAME),
    cacheStorage.delete(REMOTE_IMAGE_CACHE_NAME),
  ]);
  return Boolean(assetsDeleted || imagesDeleted);
}
