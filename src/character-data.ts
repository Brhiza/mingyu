import versionData from './data/characters/version.json';
import { JsonAssetError, parseJsonAsset, parseJsonObjectAsset } from './json-asset';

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
  if (Object.entries(values).some(([id, value]) => !/^\d+$/.test(id) || (value !== null && typeof value !== 'string'))) {
    throw new JsonAssetError('字库资源格式无效。');
  }
  return values as Record<string, string | null>;
}

function nullableString(value: unknown) {
  return value === null || typeof value === 'string';
}

function validRecord(row: unknown) {
  if (!Array.isArray(row) || row.length < 13 || row.length > 15) return false;
  const [char, simplified, traditional, strokes, radical, element, pinyin, simplifiedStrokes, traditionalStrokes,
    structure, volume, section, common, readingNote, strokeNote] = row;
  return [char, simplified, traditional].every((value) => typeof value === 'string' && value.length > 0)
    && Number.isInteger(strokes) && (simplifiedStrokes === null || Number.isInteger(simplifiedStrokes))
    && (traditionalStrokes === null || Number.isInteger(traditionalStrokes))
    && [radical, element, pinyin, structure, volume, section].every(nullableString)
    && typeof common === 'boolean'
    && (row.length < 14 || nullableString(readingNote))
    && (row.length < 15 || nullableString(strokeNote));
}

export async function parseCharacterIndex(response: Response): Promise<RawCharacterIndex> {
  const data = await parseJsonObjectAsset(
    response,
    '字库资源缺失或无效，请重新构建静态资源。',
    '字库索引资源格式无效。',
  );
  const { glyphs, records } = data;
  if (!glyphs || typeof glyphs !== 'object' || Array.isArray(glyphs) || !Array.isArray(records)
    || !records.every(validRecord)
    || Object.values(glyphs).some((id) => !Number.isInteger(id) || id < 0 || id >= records.length)) {
    throw new JsonAssetError('字库索引资源格式无效。');
  }
  return data as unknown as RawCharacterIndex;
}

export async function parseCharacterSearchOrder(response: Response): Promise<number[]> {
  const value = await parseJsonAsset(response, '字库资源缺失或无效，请重新构建静态资源。', '字库排序索引格式无效。');
  if (!Array.isArray(value) || !value.every((id) => Number.isInteger(id) && id >= 0)) {
    throw new JsonAssetError('字库排序索引格式无效。');
  }
  return value as number[];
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
    const data = await parseCharacterShard(await fetch(`/character-data/${characterDataVersion}/${name}`));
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
    const pending = Promise.all([
      fetch(`/character-data/${characterDataVersion}/index.json`).then(parseCharacterIndex),
      fetch(`/character-data/${characterDataVersion}/search-order.json`).then(parseCharacterSearchOrder),
    ]).then(([index, searchOrder]) => combineCharacterIndex(index, searchOrder));
    browserIndexPromise = pending;
  }
  const active = browserIndexPromise;
  try { return await active; }
  catch (error) { if (browserIndexPromise === active) browserIndexPromise = undefined; throw error; }
};
