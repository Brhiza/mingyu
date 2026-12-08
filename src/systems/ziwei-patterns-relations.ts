import catalog from './ziwei/data/independent-ziwei-patterns-catalog.json';
import { indexBy, kvLines } from './shared/declarative';
import type { ZiweiPattern, ZiweiPatternPalace, ZiweiPatternStar } from './ziwei-patterns';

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

export interface ZiweiPatternDamagedItem {
  patternId: string;
  patternName: string;
  status: '成中有破';
  breakers: string[];
}

export interface ZiweiPatternRescueItem {
  targetName: string;
  sourceKind: '凶格' | '落陷格';
  status: '有救可转' | '略有缓解（救应偏弱）' | '原局无明救';
  rescues: string[];
}

export interface ZiweiPatternRelations {
  synergies: string[];
  damagedAuspicious: ZiweiPatternDamagedItem[];
  inauspiciousRescues: ZiweiPatternRescueItem[];
  hasShaPoLang: boolean;
}

const PALACE_COUNT = 12;
const FIRE_GREED_IDS = new Set(catalog.FIRE_GREED_IDS);
const BREAKING_STARS = catalog.BREAKING_STARS;
const RESCUE_AUX_STARS = catalog.RESCUE_AUX_STARS;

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

function collectPalaceMutagens(palace: IndexedPalace, mutagens: readonly string[]): string[] {
  return getBirthMutagenStars(palace, mutagens).map(
    (star) => `${palace.name}${star.name}化${star.mutagen}`,
  );
}

function collectSurroundedItems(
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

/**
 * 基于本命十二宫与实际命中格局，客观计算格局叠合、成中有破与凶格救应链。
 */
export function analyzeZiweiPatternRelations(
  palaces: readonly ZiweiPatternPalace[],
  patterns: readonly ZiweiPattern[],
): ZiweiPatternRelations {
  const context = createPatternContext(palaces);
  const { soulPalace } = context;
  const palaceByNormName = indexBy(context.palaces, (palace) => normalizePalaceName(palace.name));
  const surrounded = getSurroundedPalaces(context, soulPalace);
  const auspicious = patterns.filter((item) => item.kind === 'auspicious');
  const inauspicious = patterns.filter((item) => item.kind === 'inauspicious');

  // 1. 吉格叠加协同
  const synergies: string[] = [];
  if (auspicious.length >= 2) synergies.push(`多吉格并见：${auspicious.map(({ name }) => name).join(' + ')}`);
  const [lu, quan, ke] = ['禄', '权', '科'].map((mutagen) =>
    surrounded.flatMap((palace) => collectPalaceMutagens(palace, [mutagen])));
  const luCun = collectSurroundedItems(surrounded, ['禄存']);
  const supportPairs = catalog.supportPairs;
  const boosterTags = luCun.length && lu.length ? [`双禄会照（${[...luCun, ...lu].join('、')}）`] : [];
  for (const { names, label } of supportPairs) {
    if (names.every((star) => findStarPalace(surrounded, star))) {
      boosterTags.push(`${label}（${collectSurroundedItems(surrounded, names).join('、')}）`);
    }
  }
  const goodMutagens = [...lu, ...quan, ...ke];
  const goodKinds = [lu, quan, ke].filter((items) => items.length).length;
  if (goodKinds >= 2) {
    const label = goodKinds === 3 ? '三奇加会' : '双吉化会照';
    boosterTags.push(`${label}（${goodMutagens.join('、')}）`);
  }

  const shaPoLang = ['七杀', '破军', '贪狼'].every((star) => findStarPalace(surrounded, star));
  const fireGreed = patterns.filter(({ id }) => FIRE_GREED_IDS.has(id)).map(({ name }) => name);
  const boost = [...luCun, ...lu, ...quan, ...collectSurroundedItems(surrounded, supportPairs[0].names)].join('、');
  if (fireGreed.length && boost) synergies.push(`${fireGreed.join('、')}叠见${boost}，爆发力与承接力协同增强`);
  if (shaPoLang && boost) synergies.push(`命宫三方四正成杀破狼架构并叠见${boost}，动局得禄权辅弼增力`);
  if (auspicious.length && boosterTags.length) synergies.push(`命宫三方四正协同增力：${boosterTags.join('；')}`);

  const flankChecks = catalog.flankChecks;
  const soulFlankBreakers = flankChecks.flatMap(([first, second, label]) => {
    const flanks = getFlankingMatch(context, soulPalace, first, second);
    return flanks ? [`邻宫${label}（${flanks.map(({ name }) => name).join('、')}）`] : [];
  });
  const yangTuoFlanks = getFlankingMatch(context, soulPalace, '擎羊', '陀罗');
  if (yangTuoFlanks) {
    const flankNames = yangTuoFlanks.map(({ name }) => name).join('、');
    if (getBirthMutagenStars(soulPalace, ['忌']).length > 0) {
      soulFlankBreakers.push(`邻宫羊陀夹忌（${flankNames}）`);
    } else if (getMatchedStarNames(soulPalace, BREAKING_STARS).length > 0) {
      soulFlankBreakers.push(`邻宫羊陀夹煞（${flankNames}）`);
    }
  }
  const damagedAuspicious = auspicious.flatMap((pattern): ZiweiPatternDamagedItem[] => {
    const patternPalaces = uniquePalaces(pattern.palaces
      .map((name) => palaceByNormName.get(normalizePalaceName(name))).filter(isPalace));
    const breakers = patternPalaces.flatMap((palace) => {
      const malefics = getMatchedStarNames(palace, BREAKING_STARS)
        .filter((name) => !(name === '火星' && FIRE_GREED_IDS.has(pattern.id)));
      const jiStars = getBirthMutagenStars(palace, ['忌']).map(({ name }) => `${name}化忌`);
      const items = [...malefics, ...jiStars];
      return items.length ? [`${palace.name}同宫见${items.join('、')}`] : [];
    });
    if (patternPalaces.some(({ index }) => index === soulPalace.index)) breakers.push(...soulFlankBreakers);
    return breakers.length ? [{ patternId: pattern.id, patternName: pattern.name,
      status: '成中有破', breakers: [...new Set(breakers)] }] : [];
  });

  const rescueCandidates = [...goodMutagens, ...collectSurroundedItems(surrounded, RESCUE_AUX_STARS)];
  const status: ZiweiPatternRescueItem['status'] = !rescueCandidates.length ? '原局无明救'
    : rescueCandidates.length >= 2 ? '有救可转' : '略有缓解（救应偏弱）';
  const rescue = (targetName: string, sourceKind: ZiweiPatternRescueItem['sourceKind']): ZiweiPatternRescueItem =>
    ({ targetName, sourceKind, status, rescues: rescueCandidates });
  const inauspiciousRescues = inauspicious.map(({ name }) => rescue(name, '凶格'));

  const hasReversePattern = inauspicious.some(({ id }) => id === 'ri-yue-cang-hui');
  const reversePair = [['戌', '太阳'], ['辰', '太阴']].every(([branch, star]) =>
    surrounded.some((palace) => palace.earthlyBranch === branch && hasStar(palace, star)));
  if (!hasReversePattern && reversePair) inauspiciousRescues.push(rescue('日月反背（太阳在戌、太阴在辰）', '落陷格'));
  const fallen = soulPalace.majorStars.filter(({ brightness }) => brightness === '陷').map(({ name }) => name);
  if (fallen.length) inauspiciousRescues.push(rescue(`命宫主星落陷（${fallen.join('、')}）`, '落陷格'));

  return {
    synergies,
    damagedAuspicious,
    inauspiciousRescues,
    hasShaPoLang: shaPoLang,
  };
}

/**
 * 将紫微格局叠合与成败制衡关系格式化为客观结构化提示词区块。
 */
export function formatZiweiPatternRelations(
  palaces: readonly ZiweiPatternPalace[],
  patterns: readonly ZiweiPattern[],
  options?: { compact?: boolean },
): string {
  const { synergies, damagedAuspicious, inauspiciousRescues } = analyzeZiweiPatternRelations(palaces, patterns);
  const damages = damagedAuspicious.map(({ patternName, status, breakers }) => `${patternName}［${status}：${breakers.join('，')}］`);
  const rescues = inauspiciousRescues.map(({ targetName, sourceKind, status, rescues }) => {
    const evidence = rescues.length ? `见${rescues.join('、')}` : catalog.prompt.noRescueEvidence;
    return `${targetName}（${sourceKind}）→ ${status}［三方四正${evidence}］`;
  });
  return kvLines([
    ['吉格叠加协同', synergies.length ? `${synergies.join('；')}。` : options?.compact ? undefined : catalog.prompt.noSynergy],
    ['吉格受破警示', damages.length ? `${damages.join('；')}。`
      : !options?.compact && patterns.some(({ kind }) => kind === 'auspicious') ? catalog.prompt.noDamage : undefined],
    ['凶格/落陷格救应链', rescues.length ? `${rescues.join('；')}。` : options?.compact ? undefined : catalog.prompt.noRescueNeeded],
  ]).join('\n');
}
