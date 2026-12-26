import { freezeJsonValue } from '../../core/json-value';
import { AssetLoadError } from './json-asset';
import type { RuntimeContext } from '../../core/runtime-context';
import {
  characterDataVersion,
  combineCharacterIndex,
  parseCharacterIndex,
  parseCharacterSearchOrder,
  parseCharacterShard,
  type CharacterIndexData,
} from './character-data';
import { asteroidDataVersion, parseAsteroidData } from './asteroid-data';
import { qizhengPeriodDataVersion, parseQizhengPeriodShard } from './qizheng-period-data';
import { staticDatasetPath } from '../static-data-manifest.mjs';
import { parseStaticDataset, staticDataVersion } from './static-data';
import { createAssetSubrequestBudget } from '../../core/worker-budget';

interface AssetBinding { fetch(request: Request): Promise<Response> }
interface AssetEnvironment { ASSETS: AssetBinding; MINGYU_ASSET_CACHE_SCOPE?: string }

const CHARACTER_SHARD_CACHE_BYTES = 8 * 1024 * 1024;
interface AssetCache {
  data: Map<string, unknown>;
  shards: Map<string, { data: Record<string, string | null>; bytes: number }>;
  shardBytes: number;
}

const assetCaches = new WeakMap<AssetBinding, AssetCache>();
const scopedAssetCaches = new Map<string, AssetCache>();
const mockPendingAssets = new WeakMap<AssetCache, Map<string, Promise<unknown>>>();

function getAssetCache(env: AssetEnvironment): AssetCache {
  const makeCache = (): AssetCache => ({ data: new Map(), shards: new Map(), shardBytes: 0 });
  const scope = env.MINGYU_ASSET_CACHE_SCOPE;
  if (!scope) {
    let cache = assetCaches.get(env.ASSETS);
    if (!cache) assetCaches.set(env.ASSETS, cache = makeCache());
    return cache;
  }
  const key = JSON.stringify([scope, characterDataVersion, staticDataVersion, asteroidDataVersion, qizhengPeriodDataVersion]);
  const cache = scopedAssetCaches.get(key) ?? makeCache();
  scopedAssetCaches.delete(key);
  scopedAssetCaches.set(key, cache);
  if (scopedAssetCaches.size > 2) scopedAssetCaches.delete(scopedAssetCaches.keys().next().value!);
  return cache;
}

async function fetchAsset(assets: AssetBinding, path: string): Promise<Response> {
  try {
    return await assets.fetch(new Request(`https://mingyu-assets.invalid/${path}`));
  } catch (cause) {
    throw new AssetLoadError('暂时无法读取计算资源。', { cause });
  }
}

export function assetContext(env: AssetEnvironment, invocation?: object): RuntimeContext {
  // Unbundled HTTP tests can use the same local data as the unbundled CLI.
  if (!(typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) && !env.MINGYU_ASSET_CACHE_SCOPE) return {};
  const active = getAssetCache(env);
  const characterPath = `character-data/${characterDataVersion}`;
  const reserve = createAssetSubrequestBudget();
  // A production fetch promise is bound to its invocation's I/O context.
  const pending = invocation ? new Map<string, Promise<unknown>>() : mockPendingAssets.get(active) ?? new Map<string, Promise<unknown>>();
  if (!invocation) mockPendingAssets.set(active, pending);
  const read = async (path: string) => {
    reserve();
    return fetchAsset(env.ASSETS, path);
  };
  function loadOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
    let result = pending.get(key) as Promise<T> | undefined;
    if (!result) {
      result = load().finally(() => pending.delete(key));
      pending.set(key, result);
    }
    return result;
  }
  async function readData<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (active.data.has(key)) return active.data.get(key) as T;
    return loadOnce(key, async () => {
      const parsed = await load();
      if (!active.data.has(key)) active.data.set(key, parsed);
      return active.data.get(key) as T;
    });
  }
  const loadJson = <T>(path: string, parse: (response: Response) => Promise<T>) =>
    readData(path, () => read(path).then(parse).then(freezeJsonValue));

  return {
    asteroidData: (name) => loadJson(`asteroid-data/${asteroidDataVersion}/${name}.json`, parseAsteroidData),
    qizhengPeriodData: (shard) => loadJson(`qizheng-period-data/${qizhengPeriodDataVersion}/${shard}.json`,
      (response) => parseQizhengPeriodShard(response, `${shard}.json`)),
    staticDataset: (name) => loadJson(staticDatasetPath(name, staticDataVersion),
      (response) => parseStaticDataset(response, name)),
    characterIndex() {
      return readData(characterPath, async (): Promise<CharacterIndexData> => {
        const [index, order] = await Promise.all([
          read(`${characterPath}/index.json`).then(parseCharacterIndex),
          read(`${characterPath}/search-order.json`).then(parseCharacterSearchOrder),
        ]);
        const data = combineCharacterIndex(index, order);
        for (const row of index.records) Object.freeze(row);
        Object.freeze(index.records);
        Object.freeze(index.glyphs);
        Object.freeze(index);
        Object.freeze(order);
        return Object.freeze(data);
      });
    },
    async characterShard(kind, shard) {
      const path = `${characterPath}/${kind}-${String(shard).padStart(2, '0')}.json`;
      const cached = active.shards.get(path);
      if (cached) {
        active.shards.delete(path);
        active.shards.set(path, cached);
        return cached.data;
      }
      return loadOnce(path, async () => {
        const response = await read(path);
        if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
          return parseCharacterShard(response);
        }
        const body = await response.arrayBuffer().catch((cause) => {
          throw new AssetLoadError('无法读取字库分片。', { cause });
        });
        const data = Object.freeze(await parseCharacterShard(new Response(body, { headers: response.headers })));
        const bytes = body.byteLength;
        if (bytes <= CHARACTER_SHARD_CACHE_BYTES && !active.shards.has(path)) {
          while (active.shardBytes + bytes > CHARACTER_SHARD_CACHE_BYTES) {
            const [oldPath, old] = active.shards.entries().next().value!;
            active.shards.delete(oldPath);
            active.shardBytes -= old.bytes;
          }
          active.shards.set(path, { data, bytes });
          active.shardBytes += bytes;
        }
        return data;
      });
    },
  };
}
