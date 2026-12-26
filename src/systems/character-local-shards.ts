import type { CharacterIndexLoader, CharacterShardKind, CharacterShardLoader, RawCharacterIndex } from '../data/loaders/character-data';

const MAX_LOCAL_SHARDS = 64;
const shardCache = new Map<string, Promise<Record<string, string | null>>>();
let indexPromise: Promise<{ index: RawCharacterIndex; searchOrder: number[] }> | undefined;

export const localCharacterShard: CharacterShardLoader = (kind: CharacterShardKind, shard: number) => {
  const key = `${kind}:${shard}`;
  let cached = shardCache.get(key);
  if (!cached) {
    const number = String(shard).padStart(2, '0');
    const pending = (
      kind === 'definitions'
        ? import(`../data/characters/definitions-${number}.json`)
        : import(`../data/characters/references-${number}.json`)
    ).then((mod) => mod.default as Record<string, string | null>);
    pending.catch(() => {
      if (shardCache.get(key) === pending) shardCache.delete(key);
    });
    if (shardCache.size >= MAX_LOCAL_SHARDS) shardCache.delete(shardCache.keys().next().value!);
    shardCache.set(key, pending);
    cached = pending;
  }
  return cached;
};

export const localCharacterIndex: CharacterIndexLoader = () => {
  if (!indexPromise) {
    const pending = Promise.all([
      import('../data/characters/index.json'),
      import('../data/characters/search-order.json'),
    ]).then(([indexMod, orderMod]) => ({
      index: indexMod.default as unknown as RawCharacterIndex,
      searchOrder: orderMod.default as number[],
    }));
    pending.catch(() => {
      if (indexPromise === pending) indexPromise = undefined;
    });
    indexPromise = pending;
  }
  return indexPromise;
};
