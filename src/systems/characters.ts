import type { CharacterIndexData, CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import { freezeJsonValue } from '../core/json-value';
import { inputError } from '../core/domain-error-base';
import { characterEntries, loadCharacterIndexData } from './character-shards';

export interface CharacterDetail {
  char: string; simplified: string; traditional: string; kangxiStrokes: number;
  radical?: string; wuxing: string | null; pinyin?: string; definition?: string | null; common: boolean;
  simplifiedStrokes: number | null; traditionalStrokes: number | null; structure: string | null;
  kangxiVolume: string | null; kangxiSection: string | null; strokeNote?: string; readingNote?: string;
}

export interface CharacterDictionary {
  glyphs: Readonly<Record<string, number>>;
  rows: CharacterIndexData['index']['records'];
  detailAt: (id: number) => CharacterDetail;
  searchOrder: readonly number[];
  recordId: (char: string) => number | undefined;
  metadata: (char: string) => CharacterDetail | null;
  searchReadings: (id: number) => readonly string[];
}

interface DictionarySearchIndex {
  allIds: Int32Array;
  commonIds: Int32Array;
  byWuxingAll: Map<string, Int32Array>;
  byWuxingCommon: Map<string, Int32Array>;
  strokes: Uint16Array;
  radicals: Array<string | null>;
  wuxings: Array<string | null>;
  commons: Uint8Array;
}

const searchIndices = new WeakMap<CharacterDictionary, DictionarySearchIndex>();

function buildSearchIndex(rows: CharacterDictionary['rows'], order: readonly number[]): DictionarySearchIndex {
  const rowCount = rows.length;
  const strokes = new Uint16Array(rowCount);
  const radicals = new Array<string | null>(rowCount);
  const wuxings = new Array<string | null>(rowCount);
  const commons = new Uint8Array(rowCount);
  const allIds = Int32Array.from(order);
  const commonList: number[] = [];
  const wuxingAllLists = new Map<string, number[]>();
  const wuxingCommonLists = new Map<string, number[]>();
  for (let i = 0; i < order.length; i++) {
    const id = order[i]!;
    const row = rows[id]!;
    const stroke = row[3];
    const radical = row[4];
    const element = row[5];
    const common = row[12] ? 1 : 0;
    strokes[id] = stroke;
    radicals[id] = radical;
    wuxings[id] = element;
    commons[id] = common;
    if (common) commonList.push(id);
    if (element) {
      let allBucket = wuxingAllLists.get(element);
      if (!allBucket) wuxingAllLists.set(element, allBucket = []);
      allBucket.push(id);
      if (common) {
        let commonBucket = wuxingCommonLists.get(element);
        if (!commonBucket) wuxingCommonLists.set(element, commonBucket = []);
        commonBucket.push(id);
      }
    }
  }
  const byWuxingAll = new Map<string, Int32Array>();
  for (const [k, v] of wuxingAllLists) byWuxingAll.set(k, Int32Array.from(v));
  const byWuxingCommon = new Map<string, Int32Array>();
  for (const [k, v] of wuxingCommonLists) byWuxingCommon.set(k, Int32Array.from(v));
  return {
    allIds,
    commonIds: Int32Array.from(commonList),
    byWuxingAll,
    byWuxingCommon,
    strokes,
    radicals,
    wuxings,
    commons,
  };
}

function buildDictionary({ index, searchOrder }: CharacterIndexData): CharacterDictionary {
  const glyphs = Object.freeze({ ...index.glyphs });
  const rows = freezeJsonValue(index.records.map((row) => Object.isFrozen(row) ? row : [...row] as typeof row));
  // 原排序之后补入已启用的预留字目，保留原有结果的相对顺序。
  const order = [...searchOrder];
  const orderedIds = new Set(searchOrder);
  for (const id of Object.values(glyphs)) {
    if (orderedIds.has(id)) continue;
    orderedIds.add(id);
    order.push(id);
  }
  Object.freeze(order);
  const details: CharacterDetail[] = [];
  const detailAt = (id: number) => details[id] ??= (() => {
    const row = rows[id];
    const [char, simplified, traditional, kangxiStrokes, radical, wuxing, pinyin, simplifiedStrokes, traditionalStrokes, structure, kangxiVolume, kangxiSection, common, readingNote, strokeNote] = row;
    return Object.freeze({
      char, simplified, traditional, kangxiStrokes,
      ...(radical === null ? {} : { radical }),
      wuxing,
      ...(pinyin === null ? {} : { pinyin }),
      simplifiedStrokes, traditionalStrokes, structure, kangxiVolume, kangxiSection, common,
      ...(readingNote == null ? {} : { readingNote }),
      ...(strokeNote == null ? {} : { strokeNote }),
    } as CharacterDetail);
  })();
  const recordId = (char: string) => (Object.hasOwn(glyphs, char) ? glyphs[char] : undefined);
  const metadata = (char: string) => {
    const id = recordId(char);
    return id === undefined ? null : { ...detailAt(id) };
  };
  const readings: Array<readonly string[] | undefined> = [];
  const searchReadings = (id: number) => readings[id] ??= Object.freeze(normalizePinyin(rows[id][6] ?? '').split(/[^a-zv]+/));
  const dictionary = Object.freeze({ glyphs, rows, detailAt, searchOrder: order, recordId, metadata, searchReadings });
  searchIndices.set(dictionary, buildSearchIndex(rows, order));
  return dictionary;
}

let defaultDictionaryPromise: Promise<CharacterDictionary> | undefined;
const customDictionaryCache = new WeakMap<CharacterIndexData, CharacterDictionary>();

/** 按需加载并缓存康熙字库字典索引与排序表。 */
export async function loadCharacterDictionary(loadIndex?: CharacterIndexLoader): Promise<CharacterDictionary> {
  if (loadIndex) {
    const indexData = await loadCharacterIndexData(loadIndex);
    let dictionary = customDictionaryCache.get(indexData);
    if (!dictionary) {
      dictionary = buildDictionary(indexData);
      customDictionaryCache.set(indexData, dictionary);
    }
    return dictionary;
  }
  if (!defaultDictionaryPromise) {
    defaultDictionaryPromise = loadCharacterIndexData().then(buildDictionary);
  }
  const active = defaultDictionaryPromise;
  try { return await active; }
  catch (error) { if (defaultDictionaryPromise === active) defaultDictionaryPromise = undefined; throw error; }
}

async function completeDetails(dict: CharacterDictionary, ids: number[], loadShard?: CharacterShardLoader) {
  const definitions = await characterEntries('definitions', ids, loadShard);
  const out: Record<number, CharacterDetail & { definition: string | null }> = {};
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    out[id] = { ...dict.detailAt(id), definition: definitions[id] ?? null };
  }
  return out;
}

export async function characterDetails(chars: readonly string[], loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader) {
  const dict = await loadCharacterDictionary(loadIndex);
  const known = [...new Set(chars.map(dict.recordId).filter((id): id is number => id !== undefined))];
  const details = await completeDetails(dict, known, loadShard);
  return Object.fromEntries(chars.map((char) => {
    const id = dict.recordId(char);
    return [char, id === undefined ? null : details[id]];
  }));
}

export async function lookupCharacters(
  text: string,
  includeReferences: boolean,
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
) {
  const chars = [...text.trim()];
  if (!chars.length || chars.length > 20 || chars.some((char) => !/\p{Script=Han}/u.test(char))) throw inputError('请输入 1 至 20 个汉字。', 'query.text');
  const dict = await loadCharacterDictionary(loadIndex);
  const ids = chars.map(dict.recordId);
  const known = ids.filter((id): id is number => id !== undefined);
  const [details, references] = await Promise.all([
    completeDetails(dict, known, loadShard),
    includeReferences ? characterEntries('references', known, loadShard) : {},
  ]);
  const referenceById: Record<string, string | null> = references;
  const characters = chars.map((char, index) => {
    const id = ids[index], detail = id === undefined ? null : details[id];
    return { char, detail: detail && includeReferences && id !== undefined ? { ...detail, kangxiText: referenceById[id] ?? null } : detail };
  });
  return {
    text: chars.join(''),
    characters,
    totalKangxiStrokes: characters.every((item) => item.detail) ? characters.reduce((sum, item) => sum + item.detail!.kangxiStrokes, 0) : null,
    unknownCharacters: characters.filter((item) => !item.detail).map((item) => item.char),
  };
}

export interface CharacterFilter {
  strokes?: number; strokesMin?: number; strokesMax?: number; wuxing?: string; radical?: string; pinyin?: string; commonOnly?: boolean; offset?: number; limit?: number;
}
function normalizePinyin(value: string) {
  return value.trim().toLowerCase().replaceAll('ɑ', 'a').replaceAll('ɡ', 'g')
    .normalize('NFD').replace(/u\u0308|u:/g, 'v').replace(/[\u0300-\u036f]/g, '').replace(/[1-5]/g, '');
}
export async function searchCharacters(
  filter: CharacterFilter,
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
) {
  if (filter.strokesMin !== undefined && filter.strokesMax !== undefined && filter.strokesMin > filter.strokesMax) throw inputError('最小笔画不能大于最大笔画。', 'query.strokesMin');
  const dict = await loadCharacterDictionary(loadIndex);
  const pinyin = normalizePinyin(filter.pinyin ?? ''), offset = filter.offset ?? 0, limit = filter.limit ?? 50;
  const { strokes, strokesMin, strokesMax, wuxing, radical, commonOnly = true } = filter;
  if (filter.pinyin && !/^[a-z]+$/.test(pinyin)) throw inputError('拼音前缀须包含拼音字母，可使用声调或数字调号。', 'query.pinyin');
  if (strokes !== undefined && (strokes < (strokesMin ?? 1) || strokes > (strokesMax ?? 64))) throw inputError('指定笔画数不在筛选范围内。', 'query.strokes');
  const selected: number[] = [];
  let total = 0;
  const byWuxing: Record<string, number> = {};
  const byStructure: Record<string, number> = {};
  const byStrokeRange: Record<string, number> = { '1-6': 0, '7-10': 0, '11-15': 0, '16-20': 0, '21+': 0 };
  const recordFacet = (id: number) => {
    const row = dict.rows[id];
    const stroke = row[3];
    const el = row[5] ?? '待考';
    const structure = row[9] ?? '待考';
    byWuxing[el] = (byWuxing[el] ?? 0) + 1;
    byStructure[structure] = (byStructure[structure] ?? 0) + 1;
    const bucket = stroke <= 6 ? '1-6' : stroke <= 10 ? '7-10' : stroke <= 15 ? '11-15' : stroke <= 20 ? '16-20' : '21+';
    byStrokeRange[bucket]++;
  };
  const searchIndex = searchIndices.get(dict);
  if (searchIndex) {
    const candidates = wuxing
      ? (commonOnly ? searchIndex.byWuxingCommon.get(wuxing) : searchIndex.byWuxingAll.get(wuxing))
      : (commonOnly ? searchIndex.commonIds : searchIndex.allIds);
    if (candidates) {
      const { strokes: strokeArr, radicals: radicalArr } = searchIndex;
      const hasStrokes = strokes !== undefined;
      const hasMin = strokesMin !== undefined;
      const hasMax = strokesMax !== undefined;
      const minVal = strokesMin ?? 0;
      const maxVal = strokesMax ?? 0;
      for (let i = 0; i < candidates.length; i++) {
        const id = candidates[i]!;
        if (hasStrokes || hasMin || hasMax) {
          const count = strokeArr[id]!;
          if ((hasStrokes && count !== strokes) || (hasMin && count < minVal) || (hasMax && count > maxVal)) continue;
        }
        if (radical && radicalArr[id] !== radical) continue;
        if (pinyin) {
          const list = dict.searchReadings(id);
          let matched = false;
          for (let j = 0; j < list.length; j++) {
            if (list[j]!.startsWith(pinyin)) { matched = true; break; }
          }
          if (!matched) continue;
        }
        if (total >= offset && selected.length < limit) selected.push(id);
        recordFacet(id);
        total++;
      }
    }
  } else {
    for (const id of dict.searchOrder) {
      const row = dict.rows[id];
      const count = row[3], root = row[4], element = row[5], common = row[12];
      if ((commonOnly && !common) || (strokes !== undefined && count !== strokes) ||
          (strokesMin !== undefined && count < strokesMin) || (strokesMax !== undefined && count > strokesMax) ||
          (wuxing && element !== wuxing) || (radical && root !== radical)) continue;
      if (pinyin) {
        const list = dict.searchReadings(id);
        let matched = false;
        for (let j = 0; j < list.length; j++) {
          if (list[j]!.startsWith(pinyin)) { matched = true; break; }
        }
        if (!matched) continue;
      }
      if (total >= offset && selected.length < limit) selected.push(id);
      recordFacet(id);
      total++;
    }
  }
  const details = await completeDetails(dict, selected, loadShard);
  const items = selected.map((id) => details[id]);
  const facetStats = { byWuxing, byStrokeRange, byStructure };
  return { items, total, offset, nextOffset: offset + items.length < total ? offset + items.length : null, facetStats };
}
