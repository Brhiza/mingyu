import versionData from '../characters/version.json';
import { fetchJsonAssetWithReload, JsonAssetError, parseJsonAsset, parseJsonObjectAsset } from './json-asset';
import { isCharacterIndex, isCharacterSearchOrder, isCharacterShard } from './data-shard-validation';

export const characterDataVersion = versionData.version;
export type CharacterShardKind = 'definitions' | 'references';
export type CharacterShardLoader = (kind: CharacterShardKind, shard: number) => Promise<Record<string, string | null>>;

export interface RawCharacterIndex {
  glyphs: Record<string, number>;
  records: Array<[char: string, simplified: string, traditional: string, strokes: number,
    radical: string | null, element: string | null, pinyin: string | null, simplifiedStrokes: number | null,
    traditionalStrokes: number | null, structure: string | null, volume: string | null, section: string | null,
    common: boolean, readingNote?: string | null, strokeNote?: string | null]>;
}

export interface CharacterIndexData {
  index: RawCharacterIndex;
  searchOrder: number[];
}

export type CharacterIndexLoader = () => Promise<CharacterIndexData>;

export async function parseCharacterShard(response: Response): Promise<Record<string, string | null>> {
  const values = await parseJsonObjectAsset(
    response,
    '字库资源缺失或无效，请重新构建静态资源。',
    '字库资源格式无效。',
  );
  if (!isCharacterShard(values)) throw new JsonAssetError('字库资源格式无效。');
  return values;
}

export async function parseCharacterIndex(response: Response): Promise<RawCharacterIndex> {
  const data = await parseJsonObjectAsset(
    response,
    '字库资源缺失或无效，请重新构建静态资源。',
    '字库索引资源格式无效。',
  );
  if (!isCharacterIndex(data)) throw new JsonAssetError('字库索引资源格式无效。');
  return data as unknown as RawCharacterIndex;
}

export async function parseCharacterSearchOrder(response: Response): Promise<number[]> {
  const value = await parseJsonAsset(response, '字库资源缺失或无效，请重新构建静态资源。', '字库排序索引格式无效。');
  if (!isCharacterSearchOrder(value)) {
    throw new JsonAssetError('字库排序索引格式无效。');
  }
  return value;
}

export function combineCharacterIndex(index: RawCharacterIndex, searchOrder: number[]): CharacterIndexData {
  if (searchOrder.some((id) => id >= index.records.length)) throw new JsonAssetError('字库排序索引超出记录范围。');
  return { index, searchOrder };
}

export const BROWSER_CHARACTER_SHARD_LIMIT = 16;
const browserShards = new Map<string, Record<string, string | null>>();
const pendingBrowserShards = new Map<string, Promise<Record<string, string | null>>>();

export const browserCharacterShard: CharacterShardLoader = async (kind, shard) => {
  const name = `${kind}-${String(shard).padStart(2, '0')}.json`;
  const cached = browserShards.get(name);
  if (cached) {
    browserShards.delete(name);
    browserShards.set(name, cached);
    return cached;
  }

  const existing = pendingBrowserShards.get(name);
  if (existing) return existing;
  const pending = (async () => {
    const data = await fetchJsonAssetWithReload(`/character-data/${characterDataVersion}/${name}`, parseCharacterShard);
    browserShards.set(name, data);
    if (browserShards.size > BROWSER_CHARACTER_SHARD_LIMIT) {
      browserShards.delete(browserShards.keys().next().value!);
    }
    return data;
  })().finally(() => pendingBrowserShards.delete(name));
  pendingBrowserShards.set(name, pending);
  return pending;
};

let browserIndexPromise: Promise<CharacterIndexData> | undefined;
export const browserCharacterIndex: CharacterIndexLoader = async () => {
  if (!browserIndexPromise) {
    const prefix = `/character-data/${characterDataVersion}`;
    const indexPending = fetchJsonAssetWithReload(`${prefix}/index.json`, parseCharacterIndex);
    const orderPending = fetchJsonAssetWithReload(`${prefix}/search-order.json`, async (response) => {
      const order = await parseCharacterSearchOrder(response);
      const index = await indexPending.catch(() => null);
      if (index) combineCharacterIndex(index, order);
      return order;
    });
    browserIndexPromise = Promise.all([indexPending, orderPending])
      .then(([index, order]) => ({ index, searchOrder: order }));
  }
  const active = browserIndexPromise;
  try { return await active; }
  catch (error) { if (browserIndexPromise === active) browserIndexPromise = undefined; throw error; }
};
