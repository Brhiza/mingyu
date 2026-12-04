import catalog from './ziwei/data/independent-ziwei-patterns-catalog.json';
import { indexBy, kvLines } from './shared/declarative';
import patternDefinitions from './ziwei/data/pattern-rules.json';

/**
 * 紫微斗数本命十二宫格局检测（独立 V2 实现，无 v1 依赖）。
 * 仅执行具备固定古籍版本、卷次、原文与可复算条件的已校勘规则。
 */

export type ZiweiPatternKind = 'auspicious' | 'inauspicious' | 'neutral';

export interface ZiweiPatternStar {
  name: string;
  brightness?: string;
  mutagen?: string;
}

export interface ZiweiPatternPalace {
  index: number;
  name: string;
  isBodyPalace: boolean;
  earthlyBranch: string;
  majorStars: readonly ZiweiPatternStar[];
  minorStars: readonly ZiweiPatternStar[];
  adjectiveStars: readonly ZiweiPatternStar[];
}

export interface ZiweiPattern {
  id: string;
  name: string;
  kind: ZiweiPatternKind;
  description: string;
  palaces: string[];
  stars: string[];
  conditions: string[];
  source: string;
  quote: string;
}

interface IndexedPalace extends ZiweiPatternPalace {
  stars: ZiweiPatternStar[];
  starsByName: Map<string, ZiweiPatternStar>;
}

interface PatternContext {
  palaces: readonly IndexedPalace[];
  palaceByIndex: Map<number, IndexedPalace>;
  palaceByName: Map<string, IndexedPalace>;
  surroundedByIndex: Map<number, IndexedPalace[]>;
  soulPalace: IndexedPalace;
  birthYearHeavenlyStem?: string;
}

interface PatternMatch {
  palaces: ZiweiPatternPalace[];
  stars: string[];
  conditions: string[];
}

type PatternDetector = (context: PatternContext) => PatternMatch | null;

type PatternMetadata = Pick<ZiweiPattern, 'id' | 'name' | 'kind' | 'description' | 'source' | 'quote'>;

const PALACE_COUNT = 12;
const TEMPLE_OR_PROSPEROUS = new Set(catalog.TEMPLE_OR_PROSPEROUS);
const FOUR_MALEFICS = catalog.FOUR_MALEFICS;
const VOID_STARS = catalog.VOID_STARS;
const KONG_JIE_STARS = catalog.KONG_JIE_STARS;

const normalizePalaceName = (name: string) => (name.endsWith('宫') ? name.slice(0, -1) : name);

const getStar = (palace: IndexedPalace, name: string) => palace.starsByName.get(name);
const hasStar = (palace: IndexedPalace, name: string) => palace.starsByName.has(name);
const hasAllStars = (palace: IndexedPalace, names: readonly string[]) =>
  names.every((name) => hasStar(palace, name));
const getMatchedStarNames = (palace: IndexedPalace, names: readonly string[]) =>
  names.filter((name) => hasStar(palace, name));
const getBirthMutagenStars = (palace: IndexedPalace, mutagens: readonly string[]) =>
  palace.stars.filter((star) => !!star.mutagen && mutagens.includes(star.mutagen));

const isTempleOrProsperous = (star?: ZiweiPatternStar) =>
  !!star?.brightness && TEMPLE_OR_PROSPEROUS.has(star.brightness);

const uniquePalaces = <Palace extends ZiweiPatternPalace>(palaces: readonly Palace[]) => [
  ...indexBy(palaces, (palace) => palace.index).values(),
];

const getSoulAndBodyPalaces = (context: PatternContext) =>
  uniquePalaces([
    context.soulPalace,
    ...context.palaces.filter((palace) => palace.isBodyPalace),
  ]);

const getPalaceByOffset = (
  context: PatternContext,
  palace: IndexedPalace,
  offset: number,
) => context.palaceByIndex.get((palace.index + offset + PALACE_COUNT) % PALACE_COUNT);

const getNeighborPalaces = (context: PatternContext, palace: IndexedPalace) =>
  [getPalaceByOffset(context, palace, -1), getPalaceByOffset(context, palace, 1)].filter(
    (item): item is IndexedPalace => !!item,
  );

function getSurroundedPalaces(context: PatternContext, palace: IndexedPalace): IndexedPalace[] {
  let candidates = context.surroundedByIndex.get(palace.index);
  if (!candidates) {
    candidates = [0, 4, 8, 6].map((offset) => getPalaceByOffset(context, palace, offset))
      .filter((item): item is IndexedPalace => !!item);
    context.surroundedByIndex.set(palace.index, candidates);
  }
  return candidates;
}

const getTrinePalaces = (context: PatternContext, palace: IndexedPalace) =>
  [4, 8]
    .map((offset) => getPalaceByOffset(context, palace, offset))
    .filter((item): item is IndexedPalace => !!item);

const findStarPalace = (palaces: readonly IndexedPalace[], starName: string) =>
  palaces.find((palace) => hasStar(palace, starName));

const getFlankingMatch = (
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

const getPalaceByName = (context: PatternContext, name: string) => {
  const normalized = normalizePalaceName(name);
  return context.palaceByName.get(normalized);
};

const hasSingleMajorStar = (palace: IndexedPalace, name: string) =>
  palace.majorStars.length === 1 && palace.majorStars[0]?.name === name;

interface SurroundingRule {
  stars: string[];
  conditions: string[];
  branches?: string[];
  offsets?: number[];
  bright?: boolean;
  soulStars?: string[];
  starBranches?: Record<string, string>;
}

interface LocalRule {
  match?: 'same-palace' | 'single-major' | 'bright' | 'fallen' | 'flanking';
  stars: string[];
  conditions: string[];
  palaces?: string[];
  branches?: string[];
  birthStems?: string[];
  noMalefics?: boolean;
  includeSoul?: boolean;
  soulAndBody?: boolean;
  allMatches?: boolean;
  anyStars?: string[];
  branchBonus?: { branches: string[]; condition: string };
  starBonus?: { stars: string[]; condition: string };
}

interface PairRule {
  stars: [string, string];
  condition: string;
  opposite?: boolean;
  body?: boolean;
  palaces?: [string, string];
}

function matchSurrounding(rule: SurroundingRule, context: PatternContext): PatternMatch | null {
  const { soulPalace: soul } = context;
  if (rule.branches && !rule.branches.includes(soul.earthlyBranch)) return null;
  if (rule.soulStars && !hasAllStars(soul, rule.soulStars)) return null;
  const palaces = rule.offsets?.map((offset) => getPalaceByOffset(context, soul, offset)).filter(isPalace)
    ?? getSurroundedPalaces(context, soul);
  const matched = rule.stars.map((star) => palaces.find((palace) => hasStar(palace, star)
    && (!rule.starBranches?.[star] || rule.starBranches[star] === palace.earthlyBranch)));
  if (!matched.every(isPalace)) return null;
  if (rule.bright && !matched.every((palace, i) => isTempleOrProsperous(getStar(palace, rule.stars[i])))) return null;
  return {
    palaces: [soul, ...matched],
    stars: [...(rule.soulStars ?? []), ...rule.stars],
    conditions: rule.conditions.map((condition) => condition.replace('{branch}', soul.earthlyBranch)),
  };
}

const isPalace = (palace?: IndexedPalace): palace is IndexedPalace => palace !== undefined;

function matchLocal(rule: LocalRule, context: PatternContext): PatternMatch | null {
  const { soulPalace: soul, birthYearHeavenlyStem } = context;
  if (rule.birthStems && (!birthYearHeavenlyStem || !rule.birthStems.includes(birthYearHeavenlyStem))) return null;
  const candidates = rule.soulAndBody ? getSoulAndBodyPalaces(context)
    : (rule.palaces ?? ['命']).map((name) => getPalaceByName(context, name)).filter(isPalace);
  const result: PatternMatch = { palaces: [], stars: [], conditions: [] };
  for (const palace of candidates) {
    if (rule.branches && !rule.branches.includes(palace.earthlyBranch)) continue;
    if (rule.noMalefics && FOUR_MALEFICS.some((name) => hasStar(palace, name))) continue;
    const { stars } = rule;
    const flanking = rule.match === 'flanking';
    const flanks = flanking ? getFlankingMatch(context, palace, stars.at(-2)!, stars.at(-1)!) : undefined;
    if (flanking && (!flanks || !hasAllStars(palace, stars.slice(0, -2)))) continue;
    if (rule.match === 'single-major' && !hasSingleMajorStar(palace, stars[0])) continue;
    if (rule.match === 'bright' && !stars.every((name) => isTempleOrProsperous(getStar(palace, name)))) continue;
    if (rule.match === 'fallen' && !stars.every((name) => getStar(palace, name)?.brightness === '陷')) continue;
    if ((!rule.match || rule.match === 'same-palace') && !hasAllStars(palace, stars)) continue;

    const matchedAny = rule.anyStars ? getMatchedStarNames(palace, rule.anyStars) : [];
    if (rule.anyStars && !matchedAny.length) continue;
    const bonus = rule.starBonus ? getMatchedStarNames(palace, rule.starBonus.stars) : [];
    const values: Record<string, string> = {
      palace: palace.name, target: palace.index === soul.index ? '命宫' : '身宫',
      branch: palace.earthlyBranch, birthStem: birthYearHeavenlyStem ?? '', anyStars: matchedAny.join('、'),
    };
    const conditions = [...rule.conditions];
    if (rule.branchBonus?.branches.includes(palace.earthlyBranch)) conditions.push(rule.branchBonus.condition);
    if (bonus.length) conditions.push(rule.starBonus!.condition);
    result.palaces.push(...(rule.includeSoul && !flanking ? [soul, palace] : [palace, ...(flanks ?? [])]));
    result.stars.push(...stars, ...matchedAny, ...bonus);
    result.conditions.push(...conditions.map((condition) => condition.replace(/\{(\w+)\}/gu, (_, field: string) => values[field])));
    if (!rule.allMatches) break;
  }
  return result.palaces.length ? result : null;
}

function matchPair(rule: PairRule, context: PatternContext): PatternMatch | null {
  const { soulPalace: soul } = context;
  const [left, right] = rule.palaces
    ? rule.palaces.map((name) => getPalaceByName(context, name))
    : [soul, rule.opposite ? getPalaceByOffset(context, soul, 6) : context.palaces.find((palace) => palace.isBodyPalace)];
  if (!left || !right || (rule.body && left.index === right.index)) return null;
  const [first, second] = rule.stars;
  if (!(hasStar(left, first) && hasStar(right, second)) && !(hasStar(left, second) && hasStar(right, first))) return null;
  const conditions = [rule.condition];
  if (rule.palaces) {
    const rank = ['寅', '申'].includes(soul.earthlyBranch) ? '寅申上格' : '别宫次格';
    conditions.unshift(`命宫在${soul.earthlyBranch}宫（${rank}）`);
  }
  return { palaces: rule.palaces ? [soul, left, right] : [left, right], stars: rule.stars, conditions };
}

const customDetectors: Record<string, PatternDetector> = {
  'fu-bi-gong-zhu': (context) => {
    const { soulPalace: soul } = context;
    if (!hasStar(soul, '紫微')) return null;
    const stars = ['紫微', '左辅', '右弼'];
    const flanks = getFlankingMatch(context, soul, '左辅', '右弼');
    if (flanks) return { palaces: [soul, ...flanks], stars, conditions: ['紫微守命', '左辅与右弼前后夹命'] };
    return matchSurrounding({
      stars: ['左辅', '右弼'], soulStars: ['紫微'], offsets: [4, 8, 6],
      conditions: ['紫微守命', '左辅与右弼从命宫三方四正拱照'],
    }, context);
  },
  'liang-chong-hua-gai': ({ soulPalace: soul }) => {
    const huaLu = getBirthMutagenStars(soul, ['禄'])[0];
    const voidStars = getMatchedStarNames(soul, KONG_JIE_STARS);
    if (!hasStar(soul, '禄存') || !huaLu || !voidStars.length) return null;
    return { palaces: [soul], stars: ['禄存', `${huaLu.name}化禄`, ...voidStars],
      conditions: ['禄存与生年化禄同坐命宫', `命宫见${voidStars.join('、')}`] };
  },
  'quan-lu-sheng-feng': ({ soulPalace: soul }) => {
    const power = getBirthMutagenStars(soul, ['权']).find(isTempleOrProsperous);
    const fortune = getBirthMutagenStars(soul, ['禄']).find(isTempleOrProsperous);
    return power && fortune ? { palaces: [soul], stars: [`${power.name}化权`, `${fortune.name}化禄`],
      conditions: ['生年化权、生年化禄同守命宫', '两颗化曜亮度均为庙或旺'] } : null;
  },
  'jun-zi-zai-ye': (context) => {
    const fallen = (star: ZiweiPatternStar) => FOUR_MALEFICS.some((name) => name === star.name) && star.brightness === '陷';
    const palace = getSoulAndBodyPalaces(context).find((item) => item.stars.some(fallen));
    if (!palace) return null;
    const stars = palace.stars.filter(fallen).map((star) => star.name);
    return { palaces: [palace], stars, conditions: [`${stars.join('、')}以“陷”亮度守${palace.name}`] };
  },
  'yang-tuo-jia-ji': (context) => {
    for (const name of ['命宫', '财帛', '官禄', '夫妻', '福德', '迁移', '田宅']) {
      const palace = name === '命宫' ? context.soulPalace : getPalaceByName(context, name);
      if (!palace) continue;
      const huaJi = getBirthMutagenStars(palace, ['忌']);
      const flanks = huaJi.length && getFlankingMatch(context, palace, '擎羊', '陀罗');
      if (flanks) return {
        palaces: [palace, ...flanks], stars: [...huaJi.map((star) => `${star.name}化忌`), '擎羊', '陀罗'],
        conditions: [
          `${huaJi.map((star) => `${star.name}生年化忌`).join('、')}坐${palace.name}（${palace.earthlyBranch}）`,
          `擎羊、陀罗分居${palace.name}相邻两宫`,
        ],
      };
    }
    return null;
  },
  'fan-shui-tao-hua': ({ soulPalace: soul }) => {
    const malefics = getMatchedStarNames(soul, ['擎羊', '陀罗']);
    if (!['亥', '子'].includes(soul.earthlyBranch) || !hasStar(soul, '贪狼') || !malefics.length) return null;
    return { palaces: [soul], stars: ['贪狼', ...malefics],
      conditions: [`贪狼在${soul.earthlyBranch}宫守命`, `命宫同见${malefics.join('、')}`] };
  },
  'huo-gui': (context) => {
    for (const target of getSoulAndBodyPalaces(context)) {
      const trines = getTrinePalaces(context, target);
      const greed = findStarPalace(trines, '贪狼');
      const fire = findStarPalace(trines, '火星');
      if (!greed || !fire || [target, ...trines].some((palace) => ['擎羊', '陀罗', '铃星'].some((star) => hasStar(palace, star)))) continue;
      const label = target.index === context.soulPalace.index ? '命宫' : `身宫（${target.name}）`;
      return { palaces: [target, greed, fire], stars: ['贪狼', '火星'],
        conditions: [`贪狼、火星从${label}同一组三方会照`, `${label}三个会照宫位不见擎羊、陀罗、铃星`] };
    }
    return null;
  },
};

type VoidRule = { star: string; soulOnly?: boolean; requireKongJie?: boolean; text: string };

function matchVoid(context: PatternContext, { star, soulOnly, requireKongJie, text }: VoidRule): PatternMatch | null {
  const { soulPalace: soul } = context;
  const candidates = soulOnly ? [soul] : getSurroundedPalaces(context, soul);
  for (const palace of candidates) {
    if (!hasStar(palace, star)) continue;
    const voids = getMatchedStarNames(palace, VOID_STARS);
    const kongJie = requireKongJie ? getMatchedStarNames(palace, KONG_JIE_STARS) : [];
    if (!voids.length || (requireKongJie && !kongJie.length)) continue;
    const values: Record<string, string> = { star, voids: voids.join('、'), kongJie: kongJie.join('、') };
    const condition = text.replace(/\{(\w+)\}/gu, (_, field: string) => values[field]);
    return { palaces: [palace], stars: [star, ...voids, ...kongJie], conditions: [condition] };
  }
  return null;
}

type CatalogRule = PatternMetadata & { across?: SurroundingRule; local?: LocalRule; pair?: PairRule; void?: VoidRule };

const verifiedRules = (patternDefinitions as CatalogRule[]).map(({ id, name, kind, description, source, quote, ...rule }) => {
  const detect: PatternDetector = rule.across ? (context) => matchSurrounding(rule.across!, context)
    : rule.local ? (context) => matchLocal(rule.local!, context)
    : rule.pair ? (context) => matchPair(rule.pair!, context)
    : rule.void ? (context) => matchVoid(context, rule.void!)
    : customDetectors[id];
  return { metadata: { id, name, kind, description, source, quote }, detect };
});

export const ZIWEI_VERIFIED_PATTERN_RULE_COUNT = verifiedRules.length;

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

function createPatternContext(palaces: readonly ZiweiPatternPalace[], birthYearHeavenlyStem?: string): PatternContext {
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
    palaces: indexedPalaces, palaceByIndex, palaceByName, surroundedByIndex: new Map(),
    soulPalace: palaceByName.get('命')!, birthYearHeavenlyStem,
  };
}

/** 检测本命十二宫命中的已校勘紫微格局。 */
export function detectZiweiPatterns(palaces: readonly ZiweiPatternPalace[], birthYearHeavenlyStem?: string): ZiweiPattern[] {
  const context = createPatternContext(palaces, birthYearHeavenlyStem);
  const patterns: ZiweiPattern[] = [];
  for (const { metadata, detect } of verifiedRules) {
    const match = detect(context);
    if (!match) continue;
    const { id, name, kind, description, source, quote } = metadata;
    patterns.push({
      id, name, kind, description, palaces: uniquePalaces(match.palaces).map((palace) => palace.name),
      stars: [...new Set(match.stars)], conditions: match.conditions, source, quote,
    });
  }
  return patterns;
}

const kindLabels: Record<ZiweiPatternKind, string> = catalog.kindLabels;

/**
 * 将本命格局列表格式化为简洁的提示词文本。
 */
export function formatZiweiPatterns(patterns: readonly ZiweiPattern[]): string {
  if (patterns.length === 0) {
    return catalog.prompt.noPattern;
  }
  return patterns
    .map(
      (pattern) =>
        `${pattern.name}（${kindLabels[pattern.kind]}）：${pattern.conditions.join('；')}［${pattern.palaces.join('、')}］`,
    )
    .join('\n');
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
}

const FIRE_GREED_IDS = new Set(catalog.FIRE_GREED_IDS);
const BREAKING_STARS = catalog.BREAKING_STARS;
const RESCUE_AUX_STARS = catalog.RESCUE_AUX_STARS;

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
  };
}

/**
 * 将紫微格局叠合与成败制衡关系格式化为客观结构化提示词区块。
 */
export function formatZiweiPatternRelations(
  palaces: readonly ZiweiPatternPalace[],
  patterns: readonly ZiweiPattern[],
): string {
  const { synergies, damagedAuspicious, inauspiciousRescues } = analyzeZiweiPatternRelations(palaces, patterns);
  const damages = damagedAuspicious.map(({ patternName, status, breakers }) => `${patternName}［${status}：${breakers.join('，')}］`);
  const rescues = inauspiciousRescues.map(({ targetName, sourceKind, status, rescues }) => {
    const evidence = rescues.length ? `见${rescues.join('、')}` : catalog.prompt.noRescueEvidence;
    return `${targetName}（${sourceKind}）→ ${status}［三方四正${evidence}］`;
  });
  return kvLines([
    ['吉格叠加协同', synergies.length ? `${synergies.join('；')}。` : catalog.prompt.noSynergy],
    ['吉格受破警示', damages.length ? `${damages.join('；')}。`
      : patterns.some(({ kind }) => kind === 'auspicious') ? catalog.prompt.noDamage : undefined],
    ['凶格/落陷格救应链', rescues.length ? `${rescues.join('；')}。` : catalog.prompt.noRescueNeeded],
  ]).join('\n');
}
