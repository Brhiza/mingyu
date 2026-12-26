import remoteSkinData from './remote-skin-data.json';
import { readStreamWithLimit } from '../lib/limited-stream';
import { asRecord } from '../lib/record-coerce';
import { BUILT_IN_COLOR_THEME_IDS, VALID_REMOTE_SKIN_ID } from './workspace/workspace-preferences';

export const REMOTE_SKINS_LOADED_EVENT = 'mingyu:remote-skins-loaded';
export const ASSET_CACHE_NAME = 'mingyu-remote-assets-v1';
export const REMOTE_IMAGE_CACHE_NAME = 'mingyu-remote-images-v1';
export const REMOTE_MANIFEST_CACHE_PREFIX = 'mingyu.remote.manifest.v1:';
export const REMOTE_MANIFEST_PATH = '/theme-assets-manifest.json';
export const REMOTE_IMAGE_PATH = '/_mingyu/remote-image';
export const REMOTE_SKIN_STYLE_ID = 'mingyu-remote-skin-tokens';
export const MAX_MANIFEST_BYTES = 1024 * 1024;

const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 128 * 1024 * 1024;
const MAX_PACKAGE_COUNT = 64;
const MAX_PACKAGE_FILES = 1024;
const MAX_MANIFEST_FILES = 8192;

const ASSET_HASH = /^(?:[a-f0-9]{20}|[a-f0-9]{64})$/;
const THEME_FILE = /^(?:theme\.json|(?:logo|banner)\.webp|(?:cards\/(?:[a-z0-9-]+\/)*|fortune-status\/|xiaoliuren\/)[a-z0-9-]+\.webp)$/;
const TOKEN_NAMES = new Set(remoteSkinData.tokenNames);

export const SKIN_CARD_NUMBERS = remoteSkinData.cardNumbers;

export const isRemoteSkinId = (id: string) => VALID_REMOTE_SKIN_ID.test(id) && !BUILT_IN_COLOR_THEME_IDS.has(id);

export type SkinThemeId = string;
export type RemoteSkinTokens = Partial<Record<'light' | 'dark', Record<string, string>>>;
export type RemoteSkinDefinition = {
  id: string;
  label: string;
  swatches: readonly [string, string, string];
  tokens?: RemoteSkinTokens;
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

function isColor(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 160) return false;
  const color = value.trim();
  return /^(?:#(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})|transparent|currentcolor)$/i.test(color) ||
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

export function normalizeAssetOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:' && !url.username && !url.password &&
      url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch {}
  return '';
}

export function packagePrefix(id: string): string | null {
  const match = /^theme:([a-z0-9-]+)$/.exec(id);
  return match ? `/divination-themes/${match[1]}/` : null;
}

export function validRemoteAssetPath(path: string): boolean {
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
    for (const item of pkg.files) {
      const file = asRecord(item);
      if (!file || typeof file.path !== 'string' || !file.path.startsWith(prefix) ||
        !validRemoteAssetPath(file.path) || seenPaths.has(file.path) || typeof file.hash !== 'string' || !ASSET_HASH.test(file.hash) ||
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

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isEssentialSkinAssetPath(path: string): boolean {
  return ['/logo.webp', '/banner.webp', '/theme.json', '/cards/tarot/back.webp'].some((suffix) => path.endsWith(suffix));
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

export async function parseAssetManifest(response: Response): Promise<RemoteAssetManifest> {
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error(`资源清单拉取失败（${response.status}）`);
  }
  const bytes = await readResponseBytes(response, MAX_MANIFEST_BYTES, '资源清单超出字节上限。');
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('资源清单格式无效');
  }
  const manifest = validateRemoteAssetManifest(parsed);
  if (!manifest) throw new Error('资源清单格式无效');
  return manifest;
}
