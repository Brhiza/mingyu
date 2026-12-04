export interface PwaOfflineAssetItem { url: string; bytes: number }
export interface PwaOfflineManifest {
  version: string;
  coreCount: number;
  coreBytes: number;
  characterCount: number;
  characterBytes: number;
  coreAssets: PwaOfflineAssetItem[];
  shellAssets?: string[];
  characterAssets: PwaOfflineAssetItem[];
}

export interface OfflinePackStatus {
  coreCached: number;
  coreTotal: number;
  coreCachedBytes: number;
  characterCached: number;
  characterTotal: number;
  characterCachedBytes: number;
}

export type OfflinePackScope = 'core' | 'characters';
export interface OfflineInspectionOptions { scope?: OfflinePackScope; signal?: AbortSignal; deepVerify?: boolean }
export interface OfflineDownloadProgress { completed: number; total: number; completedBytes: number; totalBytes: number }

export const OFFLINE_CARD_BACKS: readonly string[] = ['lenormand', 'runes', 'ziwei-cards', 'yapai']
  .map((deck) => `/cards/${deck}/back.webp`);

const versionedJson = '[a-f0-9]{64}/[a-z0-9-]+\\.json';
const coreDataPath = new RegExp(`^/(?:static-data|asteroid-data|qizheng-period-data)/${versionedJson}$`);
const characterPath = new RegExp(`^/character-data/${versionedJson}$`);
const buildAssetPath = /^\/assets\/[\w.-]+\.(?:m?js|css|json|wasm|woff2?|webp|png|svg|jpe?g|avif)$/;

export function isOfflineManifestItem(
  item: unknown,
  scope: 'core' | 'characters',
): item is PwaOfflineAssetItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as { url?: unknown; bytes?: unknown };
  const { url, bytes } = candidate;
  if (typeof url !== 'string' || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) return false;
  return scope === 'characters'
    ? characterPath.test(url)
    : buildAssetPath.test(url) || coreDataPath.test(url) || OFFLINE_CARD_BACKS.includes(url);
}

export function isOfflineShellAssetList(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every((url) => typeof url === 'string' && /^\/assets\/[\w.-]+\.(?:m?js|css)$/.test(url)) &&
    new Set(value).size === value.length &&
    value.some((url) => /^\/assets\/index-[\w-]+\.m?js$/.test(url)) &&
    value.some((url) => /^\/assets\/index-[\w-]+\.css$/.test(url));
}

export function isCompleteOfflineCore(
  core: unknown,
  shellAssets: unknown,
): core is PwaOfflineAssetItem[] {
  if (!Array.isArray(core) || !core.length || !core.every((item) => isOfflineManifestItem(item, 'core'))) return false;
  const urls = new Set(core.map(({ url }) => url));
  return urls.size === core.length &&
    isOfflineShellAssetList(shellAssets) &&
    [...shellAssets, ...OFFLINE_CARD_BACKS].every((url) => urls.has(url));
}

export function totalBytes(items: readonly PwaOfflineAssetItem[]): number {
  return items.reduce((sum, { bytes }) => sum + bytes, 0);
}

export function parseOfflineManifest(value: unknown): PwaOfflineManifest | null {
  const data = value as Partial<PwaOfflineManifest> | null;
  if (typeof data?.version !== 'string' || !/^[a-f0-9]{8}$/.test(data.version) ||
      !isCompleteOfflineCore(data.coreAssets, data.shellAssets) ||
      !Array.isArray(data.characterAssets) || !data.characterAssets.every((item) => isOfflineManifestItem(item, 'characters')) ||
      new Set(data.characterAssets.map(({ url }) => url)).size !== data.characterAssets.length) return null;
  const { version, coreAssets, shellAssets, characterAssets } = data;
  return { version, coreAssets, shellAssets, characterAssets, coreCount: coreAssets.length, coreBytes: totalBytes(coreAssets),
    characterCount: characterAssets.length, characterBytes: totalBytes(characterAssets) };
}

export function hasOfflineAssetType(url: string, response: Response | undefined): response is Response {
  const type = response?.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  if (response?.status !== 200 || !response.body || !type) return false;
  if (/\.m?js$/.test(url)) return /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(type);
  if (url.endsWith('.css')) return type === 'text/css';
  if (url.endsWith('.wasm')) return type === 'application/wasm';
  if (/\.woff2?$/.test(url)) return /^(?:font\/woff2?|application\/(?:font-woff|octet-stream))$/.test(type);
  if (!url.endsWith('.json')) return type.startsWith('image/');
  return type === 'application/json';
}
