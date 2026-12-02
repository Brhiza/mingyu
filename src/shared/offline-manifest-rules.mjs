export const OFFLINE_CARD_BACKS = ['lenormand', 'runes', 'ziwei-cards', 'yapai']
  .map((deck) => `/cards/${deck}/back.webp`);

const versionedJson = '[a-f0-9]{64}/[a-z0-9-]+\\.json';
const coreDataPath = new RegExp(`^/(?:static-data|asteroid-data|qizheng-period-data)/${versionedJson}$`);
const characterPath = new RegExp(`^/character-data/${versionedJson}$`);
const buildAssetPath = /^\/assets\/[\w.-]+\.(?:m?js|css|json|wasm|woff2?|webp|png|svg|jpe?g|avif)$/;

/**
 * @param {unknown} item
 * @param {'core' | 'characters'} scope
 * @returns {boolean}
 */
export function isOfflineManifestItem(item, scope) {
  if (!item || typeof item !== 'object') return false;
  const candidate = /** @type {{ url?: unknown; bytes?: unknown }} */ (item);
  const { url, bytes } = candidate;
  if (typeof url !== 'string' || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) return false;
  return scope === 'characters'
    ? characterPath.test(url)
    : buildAssetPath.test(url) || coreDataPath.test(url) || OFFLINE_CARD_BACKS.includes(url);
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isOfflineShellAssetList(value) {
  return Array.isArray(value) &&
    value.every((url) => typeof url === 'string' && /^\/assets\/[\w.-]+\.(?:m?js|css)$/.test(url)) &&
    new Set(value).size === value.length &&
    value.some((url) => /^\/assets\/index-[\w-]+\.m?js$/.test(url)) &&
    value.some((url) => /^\/assets\/index-[\w-]+\.css$/.test(url));
}

/**
 * @param {unknown} core
 * @param {unknown} shellAssets
 * @returns {boolean}
 */
export function isCompleteOfflineCore(core, shellAssets) {
  if (!Array.isArray(core) || !core.length || !core.every((item) => isOfflineManifestItem(item, 'core'))) return false;
  const urls = new Set(core.map((item) => /** @type {{ url: string }} */ (item).url));
  return urls.size === core.length &&
    isOfflineShellAssetList(shellAssets) &&
    [.../** @type {string[]} */ (shellAssets), ...OFFLINE_CARD_BACKS].every((url) => urls.has(url));
}
