import { indexBy } from './shared/declarative';
import type { ZiweiPatternPalace, ZiweiPatternStar } from './ziwei-patterns';

export interface IndexedPalace extends ZiweiPatternPalace {
  stars: ZiweiPatternStar[];
  starsByName: Map<string, ZiweiPatternStar>;
}

export interface PatternContext {
  palaces: readonly IndexedPalace[];
  palaceByIndex: Map<number, IndexedPalace>;
  palaceByName: Map<string, IndexedPalace>;
  surroundedByIndex: Map<number, IndexedPalace[]>;
  soulPalace: IndexedPalace;
  birthYearHeavenlyStem?: string;
}

const PALACE_COUNT = 12;

export const normalizePalaceName = (name: string) => (name.endsWith('宫') ? name.slice(0, -1) : name);
export const getStar = (palace: IndexedPalace, name: string) => palace.starsByName.get(name);
export const hasStar = (palace: IndexedPalace, name: string) => palace.starsByName.has(name);
export const hasAllStars = (palace: IndexedPalace, names: readonly string[]) =>
  names.every((name) => hasStar(palace, name));
export const getMatchedStarNames = (palace: IndexedPalace, names: readonly string[]) =>
  names.filter((name) => hasStar(palace, name));
export const getBirthMutagenStars = (palace: IndexedPalace, mutagens: readonly string[]) =>
  palace.stars.filter((star) => !!star.mutagen && mutagens.includes(star.mutagen));
export const isPalace = (palace?: IndexedPalace): palace is IndexedPalace => palace !== undefined;

export const uniquePalaces = <Palace extends ZiweiPatternPalace>(palaces: readonly Palace[]) => [
  ...indexBy(palaces, (palace) => palace.index).values(),
];

export const getSoulAndBodyPalaces = (context: PatternContext) =>
  uniquePalaces([
    context.soulPalace,
    ...context.palaces.filter((palace) => palace.isBodyPalace),
  ]);

export const getPalaceByOffset = (
  context: PatternContext,
  palace: IndexedPalace,
  offset: number,
) => context.palaceByIndex.get((palace.index + offset + PALACE_COUNT) % PALACE_COUNT);

export const getNeighborPalaces = (context: PatternContext, palace: IndexedPalace) =>
  [getPalaceByOffset(context, palace, -1), getPalaceByOffset(context, palace, 1)].filter(
    (item): item is IndexedPalace => !!item,
  );

export function getSurroundedPalaces(context: PatternContext, palace: IndexedPalace): IndexedPalace[] {
  let candidates = context.surroundedByIndex.get(palace.index);
  if (!candidates) {
    candidates = [0, 4, 8, 6]
      .map((offset) => getPalaceByOffset(context, palace, offset))
      .filter((item): item is IndexedPalace => !!item);
    context.surroundedByIndex.set(palace.index, candidates);
  }
  return candidates;
}

export const getTrinePalaces = (context: PatternContext, palace: IndexedPalace) =>
  [4, 8]
    .map((offset) => getPalaceByOffset(context, palace, offset))
    .filter((item): item is IndexedPalace => !!item);

export const findStarPalace = (palaces: readonly IndexedPalace[], starName: string) =>
  palaces.find((palace) => hasStar(palace, starName));

export const getFlankingMatch = (
  context: PatternContext,
  palace: IndexedPalace,
  firstStar: string,
  secondStar: string,
): IndexedPalace[] | null => {
  const neighbors = getNeighborPalaces(context, palace);
  if (neighbors.length !== 2) return null;
  const matched =
    (hasStar(neighbors[0], firstStar) && hasStar(neighbors[1], secondStar)) ||
    (hasStar(neighbors[0], secondStar) && hasStar(neighbors[1], firstStar));
  return matched ? neighbors : null;
};

export const getPalaceByName = (context: PatternContext, name: string) => {
  const normalized = normalizePalaceName(name);
  return context.palaceByName.get(normalized);
};

function assertValidPalaces(palaces: readonly ZiweiPatternPalace[]) {
  if (!Array.isArray(palaces) || palaces.length !== PALACE_COUNT) {
    throw new Error('紫微格局检测需要完整 12 宫数据。');
  }
  const seen = new Set<number>();
  let soulCount = 0;
  for (const palace of palaces) {
    if (!Number.isInteger(palace?.index) || palace.index < 0 || palace.index >= PALACE_COUNT || seen.has(palace.index)) {
      throw new Error('紫微格局检测宫位索引无效或重复。');
    }
    seen.add(palace.index);
    if (normalizePalaceName(palace.name) === '命') soulCount += 1;
  }
  if (soulCount !== 1) {
    throw new Error('紫微格局检测必须且只能包含一个命宫。');
  }
}

export function createPatternContext(palaces: readonly ZiweiPatternPalace[], birthYearHeavenlyStem?: string): PatternContext {
  assertValidPalaces(palaces);
  const palaceByIndex = new Map<number, IndexedPalace>();
  const palaceByName = new Map<string, IndexedPalace>();
  const indexedPalaces = palaces.map((palace) => {
    const stars = [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
    const starsByName = new Map<string, ZiweiPatternStar>();
    for (const star of stars) {
      if (!starsByName.has(star.name)) starsByName.set(star.name, star);
    }
    const indexed = { ...palace, stars, starsByName };
    palaceByIndex.set(palace.index, indexed);
    const name = normalizePalaceName(palace.name);
    if (!palaceByName.has(name)) palaceByName.set(name, indexed);
    return indexed;
  });
  return {
    palaces: indexedPalaces,
    palaceByIndex,
    palaceByName,
    surroundedByIndex: new Map(),
    soulPalace: palaceByName.get('命')!,
    birthYearHeavenlyStem,
  };
}

export function collectPalaceMutagens(palace: IndexedPalace, mutagens: readonly string[]): string[] {
  return getBirthMutagenStars(palace, mutagens).map(
    (star) => `${palace.name}${star.name}化${star.mutagen}`,
  );
}

export function collectSurroundedItems(
  palaces: readonly IndexedPalace[],
  starNames: readonly string[],
): string[] {
  const out: string[] = [];
  for (const palace of palaces) {
    for (const name of starNames) {
      if (hasStar(palace, name)) out.push(`${palace.name}${name}`);
    }
  }
  return out;
}

export function hasXingJiClamp(context: PatternContext, palace: IndexedPalace): boolean {
  if (!hasStar(palace, '天相')) return false;
  const neighbors = getNeighborPalaces(context, palace);
  if (neighbors.length !== 2) return false;
  const [n0, n1] = neighbors;
  const hasXingSide = (p: IndexedPalace) =>
    hasStar(p, '天梁') || hasStar(p, '天刑') || hasStar(p, '擎羊') || getBirthMutagenStars(p, ['忌']).length > 0;
  const hasJi = (p: IndexedPalace) => getBirthMutagenStars(p, ['忌']).length > 0;
  return (hasXingSide(n0) && hasJi(n1))
    || (hasXingSide(n1) && hasJi(n0))
    || ((hasStar(n0, '天刑') || hasStar(n0, '擎羊')) && hasStar(n1, '天梁') && (hasJi(n0) || hasJi(n1) || hasJi(palace)))
    || ((hasStar(n1, '天刑') || hasStar(n1, '擎羊')) && hasStar(n0, '天梁') && (hasJi(n0) || hasJi(n1) || hasJi(palace)));
}

export function palaceImpairReasons(pal: IndexedPalace): string[] {
  const allInPal = [...pal.majorStars, ...pal.minorStars, ...pal.adjectiveStars].map((s) => s.name);
  const hits = ['地空', '地劫', '截空', '旬空', '空亡'].filter((k) => allInPal.includes(k));
  const jiStars = getBirthMutagenStars(pal, ['忌']);
  for (const { name } of jiStars) hits.push(`${name}化忌`);
  return [...new Set(hits)];
}

