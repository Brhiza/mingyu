import { JsonAssetError, parseJsonAsset } from './json-asset';
import versionData from './data/static-data-version.json';

export const staticDataVersion = versionData.version;

export type StaticDatasetName =
  | 'yilin'
  | 'zhuge-signs'
  | 'ssgw-data'
  | 'bazi-climate-rules'
  | 'bazi-climate-details'
  | 'zhouyi-texts'
  | 'zhouyi-wings';

export type StaticDatasetLoader = (name: StaticDatasetName) => Promise<unknown>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const nonemptyText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const textList = (value: unknown): value is string[] => Array.isArray(value) && value.every(nonemptyText);
const positiveInt = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const listOf = (value: unknown, check: (item: unknown, index: number) => boolean) => Array.isArray(value) && value.length > 0 && value.every(check);
const hasText = (value: Record<string, unknown>, fields: string[]) => fields.every((key) => nonemptyText(value[key]));

function hasUniqueField(rows: unknown, field: string) {
  const entries = rows as Record<string, unknown>[];
  return new Set(entries.map((row) => row[field])).size === entries.length;
}

function hasSequentialIds(rows: unknown, field: string, length?: number) {
  const entries = rows as Record<string, number>[];
  return (length === undefined || entries.length === length)
    && hasUniqueField(entries, field)
    && entries.every((row) => row[field] >= 1 && row[field] <= entries.length);
}

function validClimatePolicy(value: unknown) {
  if (!isPlainObject(value) || !['reference', 'conditional', 'within-balance'].includes(String(value.mode))) return false;
  if (value.mode === 'conditional' || value.source !== undefined) {
    if (!isPlainObject(value.source) || !hasText(value.source, ['title', 'section', 'excerpt', 'url'])) return false;
  }
  return (value.mode !== 'conditional' && value.effects === undefined) || listOf(value.effects, (effect) =>
    isPlainObject(effect) && hasText(effect, ['stem', 'wuxing', 'role']) &&
    (effect.targetStems === undefined || textList(effect.targetStems)) && (effect.rank === undefined || nonemptyText(effect.rank)));
}

function validClimateRule(value: unknown): value is Record<string, unknown> {
  if (!isPlainObject(value) || !hasText(value, ['id', 'label', 'usefulWuxing', 'hint'])
    || typeof value.priority !== 'number' || !Number.isFinite(value.priority)
    || !textList(value.months) || !value.months.length || !textList(value.dayMasters) || !value.dayMasters.length) return false;
  return Object.entries(value).every(([key, item]) => {
    if (['id', 'label', 'usefulWuxing', 'hint', 'description'].includes(key)) return nonemptyText(item);
    if (key === 'priority') return typeof item === 'number' && Number.isFinite(item);
    if (key === 'policy') return validClimatePolicy(item);
    if (/^(min|max)CompanionVisibleCount$/u.test(key)) return count(item);
    if (/^(min|max)(VisibleStem|HiddenStem|StemTotal|Wuxing|TenGodCategory(VisibleDistinct|TotalDistinct|Visible|Hidden|Total))Counts$/u.test(key)) {
      return isPlainObject(item) && Object.values(item).every(count);
    }
    if (key === 'distinctStemGroupCounts') return Array.isArray(item) && item.every((group) =>
      isPlainObject(group) && textList(group.stems) && group.stems.length > 0 &&
      ['visible', 'hidden', 'total'].includes(String(group.scope)) &&
      (group.minDistinctCount === undefined || count(group.minDistinctCount)) &&
      (group.maxDistinctCount === undefined || count(group.maxDistinctCount)));
    const pair = /^(?:required|optional|forbidden)(VisibleStemPillarPairs|VisibleStemBranchPairs|VisibleStemDistancePairs|BranchPillarPairs|HiddenStemBranchPairs)$/u.exec(key)?.[1];
    if (pair) return Array.isArray(item) && item.every((entry) => {
      if (!isPlainObject(entry)) return false;
      const pillars = (field: string) => entry[field] === undefined || textList(entry[field]);
      if (pair === 'VisibleStemDistancePairs') return textList(entry.stems) && entry.stems.length === 2 &&
        pillars('leftPillars') && pillars('rightPillars') &&
        (entry.minDistance === undefined || count(entry.minDistance)) && (entry.maxDistance === undefined || count(entry.maxDistance));
      return pillars('pillars') && (pair === 'BranchPillarPairs' || nonemptyText(entry.stem)) &&
        (pair === 'VisibleStemPillarPairs' || nonemptyText(entry.branch));
    });
    return (/^(strengths|yearStems|months|hourBranches|dayMasters|dayStems|currentJieqi|favorableOrder|recommendationStems|traceHints)$/u.test(key) ||
      /^(?:required|optional|forbidden)(VisibleStems|HiddenStems|FormationWuxings|FormationTenGodCategories)$/u.test(key)) && textList(item);
  });
}

export function validateStaticDataset(data: unknown, name: StaticDatasetName): void {
  let valid: boolean;
  switch (name) {
    case 'yilin':
      valid = isPlainObject(data) && textList(data.hexagrams) && data.hexagrams.length === 64 && new Set(data.hexagrams).size === 64 &&
        textList(data.entries) && data.entries.length === data.hexagrams.length ** 2;
      break;
    case 'bazi-climate-rules':
      valid = listOf(data, validClimateRule) &&
        hasUniqueField(data, 'id');
      break;
    case 'bazi-climate-details':
      valid = isPlainObject(data) && listOf(Object.entries(data), (entry) => {
        const [id, row] = entry as [string, unknown];
        return nonemptyText(id) && isPlainObject(row) && nonemptyText(row.description)
          && (row.traceHints === undefined || textList(row.traceHints));
      });
      break;
    case 'zhuge-signs':
      valid = Array.isArray(data) && data.length === 384 && listOf(data, (row, index) =>
        isPlainObject(row) && row.number === index + 1 && hasText(row, ['poem', 'summary']) &&
        isPlainObject(row.interpretation) && hasText(row.interpretation, ['quote', 'imageMeaning', 'interpretation', 'condition']) &&
        (row.interpretation.classicalImage === undefined || nonemptyText(row.interpretation.classicalImage)));
      break;
    case 'ssgw-data':
      valid = listOf(data, (row) => isPlainObject(row) && positiveInt(row.id) &&
        hasText(row, ['title', 'qianwen', 'story']) && isPlainObject(row.details) && hasText(row.details, ['吉凶', '解签总论']) &&
        Object.values(row.details).every(nonemptyText)) && hasSequentialIds(data, 'id', 92);
      break;
    case 'zhouyi-texts':
      valid = listOf(data, (row) => isPlainObject(row) && positiveInt(row.id) && positiveInt(row.sourceRevision) &&
        hasText(row, ['name', 'shortName', 'upper', 'lower', 'palace', 'guaCi', 'tuanCi', 'daXiang']) &&
        (row.wenYan === undefined || nonemptyText(row.wenYan)) && (row.yongCi === undefined || nonemptyText(row.yongCi)) && Array.isArray(row.yaos) &&
        row.yaos.length === 6 && row.yaos.every((line, index) => isPlainObject(line) && line.position === index + 1 &&
          hasText(line, ['positionName', 'yaoCi', 'xiaoXiang']) && (line.explanation === undefined || nonemptyText(line.explanation)))) &&
        hasSequentialIds(data, 'id', 64) && hasUniqueField(data, 'name') && hasUniqueField(data, 'shortName');
      break;
    case 'zhouyi-wings':
      valid = listOf(data, (row) => isPlainObject(row) && hasText(row, ['id', 'wing', 'chapter', 'title', 'text']) &&
        (row.trigrams === undefined || textList(row.trigrams))) && hasUniqueField(data, 'id');
      break;
  }
  if (!valid) throw new JsonAssetError(`静态典籍资源格式无效（${name}）。`);
}

function readStaticDatasetJson(response: Response): Promise<unknown> {
  return parseJsonAsset(response, '静态典籍资源缺失或无效，请重新构建静态资源。', '静态典籍资源格式无效。');
}

export async function parseStaticDataset(response: Response, name: StaticDatasetName): Promise<unknown> {
  const data = await readStaticDatasetJson(response);
  validateStaticDataset(data, name);
  return data;
}

const browserStaticCache = new Map<StaticDatasetName, Promise<unknown>>();

export const browserStaticDataset: StaticDatasetLoader = async (name) => {
  let pending = browserStaticCache.get(name);
  if (!pending) {
    pending = (async () => {
      const url = `/static-data/${staticDataVersion}/${name}.json`;
      const data = await readStaticDatasetJson(await fetch(url));
      try {
        validateStaticDataset(data, name);
        return data;
      } catch {
        return parseStaticDataset(await fetch(url, { cache: 'reload' }), name);
      }
    })();
    browserStaticCache.set(name, pending);
  }
  try {
    return await pending;
  } catch (error) {
    if (browserStaticCache.get(name) === pending) {
      browserStaticCache.delete(name);
    }
    throw error;
  }
};
