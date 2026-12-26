import { serviceUnavailableError } from '../core/domain-error-base';
import {
  browserCharacterIndex,
  browserCharacterShard,
  type CharacterIndexData,
  type CharacterIndexLoader,
  type CharacterShardKind,
  type CharacterShardLoader,
} from '../data/loaders/character-data';

let localShardsPromise: Promise<typeof import('./character-local-shards')> | undefined;
function loadLocalShardsModule() {
  if (!localShardsPromise) {
    const pending = import('./character-local-shards');
    pending.catch(() => {
      if (localShardsPromise === pending) localShardsPromise = undefined;
    });
    localShardsPromise = pending;
  }
  return localShardsPromise;
}

/** Worker 和网页读取静态资源，本地 Node 与 MCP 按需加载构建中的同一份分片。 */
export async function characterEntries(kind: CharacterShardKind, ids: number[], loadShard?: CharacterShardLoader) {
  let loader: CharacterShardLoader;
  if (loadShard) loader = loadShard;
  else if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
    throw serviceUnavailableError('字库资源加载器未配置。');
  } else if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
    loader = browserCharacterShard;
  } else {
    loader = (await loadLocalShardsModule()).localCharacterShard;
  }
  const shardCount = ids.length;
  if (shardCount === 0) return {};
  const uniqueShards: number[] = [];
  let seenMask = 0;
  for (let i = 0; i < shardCount; i++) {
    const shard = ids[i]! & 31;
    const bit = 1 << shard;
    if ((seenMask & bit) === 0) {
      seenMask |= bit;
      uniqueShards.push(shard);
    }
  }
  const loaded = await Promise.all(uniqueShards.map((shard) => loader(kind, shard)));
  const byShard = new Array<Record<string, string | null> | undefined>(32);
  for (let i = 0; i < uniqueShards.length; i++) byShard[uniqueShards[i]!] = loaded[i];
  const out: Record<number, string | null> = {};
  for (let i = 0; i < shardCount; i++) {
    const id = ids[i]!;
    out[id] = byShard[id & 31]?.[id] ?? null;
  }
  return out;
}

/** 按运行环境按需加载康熙字库总索引与排序表，避免将其直接打入网页或 Worker 代码包。 */
export async function loadCharacterIndexData(loadIndex?: CharacterIndexLoader): Promise<CharacterIndexData> {
  let loader: CharacterIndexLoader;
  if (loadIndex) loader = loadIndex;
  else if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
    throw serviceUnavailableError('字库索引加载器未配置。');
  } else if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
    loader = browserCharacterIndex;
  } else {
    loader = (await loadLocalShardsModule()).localCharacterIndex;
  }
  return loader();
}
