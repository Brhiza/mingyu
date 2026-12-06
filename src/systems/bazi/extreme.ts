import { pillarPositions as positions, pillarLabels as names } from './pillar-labels';
import tables from './data/extreme-tables.json';
import { getTenStar } from '../ganzhi-foundation';
import { branchesClash } from './natal-facts';
import type { BaziPillar, PillarName } from './pillars';
import { hasStrongFoundation, type buildDayMasterStrength } from './strength';
import { resolveCongErPattern } from './pattern';
import type { buildQuzhi } from './quzhi';
import type { buildCongEr } from './conger';

type Pillars = Record<PillarName, BaziPillar>;
const sameParty = (god: string) => ['比肩', '劫财', '正印', '偏印'].includes(god);
const isCompanion = (god: string) => ['比肩', '劫财'].includes(god);
const isSeal = (god: string) => ['正印', '偏印'].includes(god);
const isOutput = (god: string) => ['食神', '伤官'].includes(god);
const isOfficer = (god: string) => ['正官', '七杀'].includes(god);
const category = (god: string) => ['正财', '偏财'].includes(god) ? '财' : ['正官', '七杀'].includes(god) ? '官杀' : ['食神', '伤官'].includes(god) ? '食伤' : null;

/** 旺势足时检查专旺，极弱时检查通用从格；身弱唯一微弱印根遭日支直冲时检查假从。 */
export function buildExtremePattern(pillars: Pillars, strength: ReturnType<typeof buildDayMasterStrength>, commanderStem: string, quzhi: ReturnType<typeof buildQuzhi>, conger: ReturnType<typeof buildCongEr>) {
  const god = (stem: string) => getTenStar(pillars.day.gan, stem);
  const commanderGod = god(commanderStem);
  const competingFollow = Boolean(resolveCongErPattern(conger));
  const strong = strength.status === '极强' || hasStrongFoundation(strength);
  const weak = strength.status === '极弱';
  const visibleHasSame = (['year', 'month', 'hour'] as PillarName[]).some((p) => sameParty(pillars[p].tenGod));
  const sameBranches = positions.filter((p) => pillars[p].hiddenStems.some((h) => sameParty(h.tenGod)));
  const soleBranchPos = sameBranches.length === 1 ? sameBranches[0] : null;
  const brokenSealFakeFollow =
    (strength.status === '身弱' || strength.status === '极弱') &&
    !visibleHasSame &&
    soleBranchPos !== null &&
    soleBranchPos !== 'day' &&
    pillars[soleBranchPos].hiddenStems.some((h) => isSeal(h.tenGod)) &&
    branchesClash(pillars[soleBranchPos].zhi, pillars.day.zhi) &&
    strength.support.every((item) => !item.actionable) &&
    strength.roots.every((item) => !item.actionable) &&
    !sameParty(commanderGod) &&
    !competingFollow;

  if (!strong && !weak && !brokenSealFakeFollow) return null;
  const direct = positions.flatMap((position) => [
    ...(position === 'day' ? [] : [{ position, source: '天干', stem: pillars[position].gan, tenGod: pillars[position].tenGod }]),
    { position, source: '本气', stem: pillars[position].hiddenStems[0].stem, tenGod: pillars[position].hiddenStems[0].tenGod },
  ]);
  const residual = positions.flatMap((position) => pillars[position].hiddenStems.slice(1).map((hidden) => ({ position, source: '中余气', ...hidden })));
  const sameDirect = direct.filter((item) => sameParty(item.tenGod)), oppositeDirect = direct.filter((item) => !sameParty(item.tenGod));
  const sameResidual = residual.filter((item) => sameParty(item.tenGod)), oppositeResidual = residual.filter((item) => !sameParty(item.tenGod));
  const established = strength.formations.filter((item) => item.established);
  const sameFormations = established.filter((item) => item.effect === '助身' || item.effect === '生身');
  const oppositeFormations = established.filter((item) => item.effect !== '助身' && item.effect !== '生身');
  // 专旺格重顺泄，食伤吐秀不破专旺；官杀犯旺直接破格，且必须有比劫地支本气或助身成势支局（仅印旺无木/火等不作专旺）
  const opposingDirect = strong
    ? oppositeDirect.filter((item) => !isOutput(item.tenGod))
    : sameDirect;
  const opposingResidual = strong
    ? oppositeResidual.filter((item) => !isOutput(item.tenGod))
    : sameResidual;
  const favorableFormations = strong ? sameFormations : oppositeFormations;
  const residualPositions = [...new Set(opposingResidual.map((item) => item.position))];
  const hasCompanionSupport =
    sameDirect.some((item) => item.source === '本气' && isCompanion(item.tenGod))
    || sameFormations.some((item) => item.effect === '助身');
  const hasOfficerBreak = strong && opposingDirect.some((item) => isOfficer(item.tenGod));
  const hasOpposingFormation = strong && oppositeFormations.some((item) => item.effect !== '泄身');
  const hasStrongFollowRoot =
    !strong
    && opposingDirect.some(
      (item) => item.source === '天干' || (item.position === 'day' && item.source === '本气'),
    );
  const baseForceSatisfied =
    (opposingDirect.length === 0 || (favorableFormations.length > 0 && opposingDirect.length <= 1))
    && (residualPositions.length <= 1 || favorableFormations.length > 0);
  const forceSatisfied = strong
    ? baseForceSatisfied && hasCompanionSupport && !hasOfficerBreak && !hasOpposingFormation
    : baseForceSatisfied && !hasStrongFollowRoot;
  const pure =
    opposingDirect.length === 0
    && opposingResidual.length === 0
    && (strong ? hasCompanionSupport && !hasOpposingFormation : true);
  const commanderSatisfied = strong ? sameParty(commanderGod) : !sameParty(commanderGod);
  const competingStructure = competingFollow || (strong && quzhi?.status === '条件成立');
  const categoryFacts = [...direct.flatMap((item) => { const value = category(item.tenGod); return value ? [{ source: `${item.position}${item.source}${item.stem}`, category: value }] : []; }),
    ...oppositeFormations.map((item) => ({ source: `${item.members}${item.name}`, category: item.effect === '耗身' ? '财' : item.effect === '克身' ? '官杀' : '食伤' }))];
  const categories = [...new Set(categoryFacts.map((item) => item.category))];
  const pureOutputOnly = !strong && categories.length === 1 && categories[0] === '食伤';
  const eligible = (strong || weak) && commanderSatisfied && !competingStructure && !pureOutputOnly && (pure || forceSatisfied);
  const cmdCategory = category(commanderGod);
  const fakeCandidate = cmdCategory === '官杀' ? '假从杀格' : cmdCategory === '财' ? '假从财格' : cmdCategory === '食伤' ? '假从儿格' : '假从势格';
  const SPECIALIZED_ZHUANWANG_NAMES: Record<string, string> = tables.SPECIALIZED_ZHUANWANG_NAMES;
  const specializedName =
    strong && !(brokenSealFakeFollow && !eligible)
      ? SPECIALIZED_ZHUANWANG_NAMES[pillars.day.stemElement]
      : undefined;
  const candidate = brokenSealFakeFollow && !eligible
    ? fakeCandidate
    : strong ? '专旺格' : categories.length === 1 && categories[0] === '财' ? '从财格' : categories.length === 1 && categories[0] === '官杀' ? '从杀格' : pureOutputOnly ? '从儿格' : '从势格';
  const status: '条件成立' | '存在反证' | '假从候选（印根受日支冲破）' = eligible
    ? '条件成立'
    : brokenSealFakeFollow
      ? '假从候选（印根受日支冲破）'
      : '存在反证';
  const fakeFollowHint = brokenSealFakeFollow && !eligible && soleBranchPos
    ? `原局天干无印比，唯一微弱印根（${names[soleBranchPos]}${pillars[soleBranchPos].zhi}）遭日支${pillars.day.zhi}直接六冲受破，其余三柱全为财官杀食伤成势，具${fakeCandidate}候选之象；岁运顺从旺势可论假从，见印比扶身则返正格`
    : undefined;
  return { candidate, ...(specializedName ? { specializedName } : {}), status, strengthStatus: strength.status, commanderStem, commanderGod, commanderSatisfied, competingStructure,
    direct, residual, sameFormations, oppositeFormations, opposingDirect, opposingResidual, residualPositions, forceSatisfied, pure, categoryFacts, categories,
    ...(fakeFollowHint ? { fakeFollowHint } : {}),
    limitation: '按旺势或极弱条件及明干、本气、中余气和成势模型裁定；专旺允许食伤泄秀。综合调候与用神见用神裁定层。' };
}

export function formatExtremePattern(value: ReturnType<typeof buildExtremePattern>) {
  if (!value) return '未进入专旺、通用从格或假从的核验条件。';
  const facts = (items: typeof value.direct) => items.map((item) => `${names[item.position]}${item.source}${item.stem}${item.tenGod}`).join('、') || '无';
  const hintLine = value.fakeFollowHint ? `\n假从提示：${value.fakeFollowHint}。` : '';
  const displayName = value.specializedName ? `${value.candidate}（${value.specializedName}）` : value.candidate;
  return `${displayName}：${value.status}；旺衰${value.strengthStatus}，司权${value.commanderStem}${value.commanderGod}（${value.commanderSatisfied ? '符合' : '不符合'}）；其他特殊结构${value.competingStructure ? '存在，不能按本路线取格' : '未命中所列冲突'}。\n明干与本气：${facts(value.direct)}；中余气：${facts(value.residual)}。\n反向明干本气：${facts(value.opposingDirect)}；反向中余气：${facts(value.opposingResidual)}；成势支局：${[...value.sameFormations, ...value.oppositeFormations].map((item) => `${item.members}${item.name}${item.element}`).join('、') || '无'}；结构条件${value.forceSatisfied ? '满足' : '不满足'}。\n异党类别：${value.categories.join('、') || '无'}。${hintLine}${value.limitation}`;
}
