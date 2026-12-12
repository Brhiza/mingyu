import catalog from './ziwei/data/independent-ziwei-patterns-catalog.json';
import patternDefinitions from './ziwei/data/pattern-rules.json';
import {
  createPatternContext,
  findStarPalace,
  getBirthMutagenStars,
  getFlankingMatch,
  getMatchedStarNames,
  getPalaceByName,
  getPalaceByOffset,
  getSoulAndBodyPalaces,
  getStar,
  getSurroundedPalaces,
  getTrinePalaces,
  hasAllStars,
  hasStar,
  isPalace,
  uniquePalaces,
  type IndexedPalace,
  type PatternContext,
} from './ziwei-patterns-relations';

export {
  analyzeZiweiPatternRelations,
  formatZiweiPatternRelations,
  type ZiweiPatternDamagedItem,
  type ZiweiPatternRelations,
  type ZiweiPatternRescueItem,
} from './ziwei-patterns-relations';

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

interface PatternMatch {
  palaces: ZiweiPatternPalace[];
  stars: string[];
  conditions: string[];
}

type PatternDetector = (context: PatternContext) => PatternMatch | null;

type PatternMetadata = Pick<ZiweiPattern, 'id' | 'name' | 'kind' | 'description' | 'source' | 'quote'>;

const TEMPLE_OR_PROSPEROUS = new Set(catalog.TEMPLE_OR_PROSPEROUS);
const FOUR_MALEFICS = catalog.FOUR_MALEFICS;
const VOID_STARS = catalog.VOID_STARS;
const KONG_JIE_STARS = catalog.KONG_JIE_STARS;

const isTempleOrProsperous = (star?: ZiweiPatternStar) =>
  !!star?.brightness && TEMPLE_OR_PROSPEROUS.has(star.brightness);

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
  const samePalace = matched.length > 1 && matched.every((palace) => palace.index === matched[0].index);
  return {
    palaces: [soul, ...matched],
    stars: [...(rule.soulStars ?? []), ...rule.stars],
    conditions: rule.conditions.map((condition) => {
      const resolved = condition.replace('{branch}', soul.earthlyBranch);
      return samePalace ? resolved.replace('分别从命宫三方会照', `同守${matched[0].name}从命宫三方会照`) : resolved;
    }),
  };
}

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
  const leftHasFirst = hasStar(left, first) && hasStar(right, second);
  const leftStar = leftHasFirst ? first : second;
  const rightStar = leftHasFirst ? second : first;
  const conditions = rule.palaces
    ? [`${left.name}宫见${leftStar}、${right.name}宫见${rightStar}`]
    : [rule.condition];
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
    const body = context.palaces.find((palace) => palace.isBodyPalace);
    const candidates = uniquePalaces([
      ...['命宫', '财帛', '官禄', '夫妻', '福德', '迁移', '田宅'].map((name) =>
        name === '命宫' ? context.soulPalace : getPalaceByName(context, name)).filter(isPalace),
      ...(body ? [body] : []),
    ]);
    for (const palace of candidates) {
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
      const group = [target, ...trines];
      const greed = findStarPalace(group, '贪狼');
      const fire = findStarPalace(group, '火星');
      if (!greed || !fire) continue;
      if (greed.index === context.soulPalace.index && fire.index === context.soulPalace.index) continue;
      if (group.some((palace) => ['擎羊', '陀罗', '铃星'].some((star) => hasStar(palace, star)))) continue;
      if ([target, greed, fire].some((palace) => KONG_JIE_STARS.some((star) => hasStar(palace, star)))) continue;
      const label = target.index === context.soulPalace.index ? '命宫' : `身宫（${target.name}）`;
      const condition = greed.index === target.index || fire.index === target.index
        ? greed.index === fire.index
          ? `贪狼、火星同守${label}`
          : `贪狼、火星于${label}及三方会照`
        : `贪狼、火星从${label}同一组三方会照`;
      return { palaces: [target, greed, fire], stars: ['贪狼', '火星'],
        conditions: [condition, `${label}三个会照宫位不见擎羊、陀罗、铃星，且主会宫位未见地空、地劫`] };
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
