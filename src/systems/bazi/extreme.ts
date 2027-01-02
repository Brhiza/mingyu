import { pillarPositions as positions, pillarLabels as names } from './pillar-labels';
import tables from './data/extreme-tables.json';
import { getTenStar, KE_MAP, SHENG_MAP, TIAN_GAN_CHONG, TIAN_GAN_HE, type HeavenlyStem } from '../ganzhi-foundation';
import { branchesClash, seasonalState } from './natal-facts';
import type { BaziPillar, PillarName } from './pillars';
import { hasStrongFoundation, type buildDayMasterStrength } from './strength';
import { resolveCongErPattern } from './pattern';
import { buildZhuanwangPattern, type buildQuzhi } from './quzhi';
import type { buildCongEr } from './conger';

type Pillars = Record<PillarName, BaziPillar>;
const sameParty = (god: string) => ['比肩', '劫财', '正印', '偏印'].includes(god);
const isCompanion = (god: string) => ['比肩', '劫财'].includes(god);
const isSeal = (god: string) => ['正印', '偏印'].includes(god);
const isOutput = (god: string) => ['食神', '伤官'].includes(god);
const isOfficer = (god: string) => ['正官', '七杀'].includes(god);
const category = (god: string) => ['正财', '偏财'].includes(god) ? '财' : ['正官', '七杀'].includes(god) ? '官杀' : ['食神', '伤官'].includes(god) ? '食伤' : null;

function evaluateFloatingStemSuppression(
  pillars: Pillars,
  strength: ReturnType<typeof buildDayMasterStrength>,
  solePos: PillarName,
): string[] {
  const soleStem = pillars[solePos].gan;
  const soleEl = pillars[solePos].stemElement;
  const soleIdx = positions.indexOf(solePos);
  const reasons: string[] = [];

  for (const adjPos of positions) {
    if (Math.abs(positions.indexOf(adjPos) - soleIdx) !== 1) continue;
    const adjStem = pillars[adjPos].gan;
    if (TIAN_GAN_HE[soleStem as HeavenlyStem]?.partner === adjStem) {
      const clashA = TIAN_GAN_CHONG[soleStem as HeavenlyStem];
      const clashB = TIAN_GAN_CHONG[adjStem as HeavenlyStem];
      const brokenByClash = positions.some(
        (p) => p !== solePos && p !== adjPos && (pillars[p].gan === clashA || pillars[p].gan === clashB),
      );
      if (!brokenByClash) {
        reasons.push(`遭${names[adjPos]}${adjStem}紧贴五合绊住`);
      }
    }
    const adjEl = pillars[adjPos].stemElement;
    if (KE_MAP[adjEl as keyof typeof KE_MAP] === soleEl) {
      const adjBranchEl = pillars[adjPos].branchElement;
      const adjStrong = adjBranchEl === adjEl
        || SHENG_MAP[adjBranchEl as keyof typeof SHENG_MAP] === adjEl
        || ['旺', '相'].includes(seasonalState(pillars.month.branchElement, adjEl))
        || strength.constraint.some((c) => c.position === adjPos && c.source === 'visible-stem' && c.actionable);
      if (adjStrong) {
        reasons.push(`遭${names[adjPos]}${adjStem}紧贴强克`);
      }
    }
  }

  const soleBranchEl = pillars[solePos].branchElement;
  const soleBranchClashed = positions.some((p) => p !== solePos && branchesClash(pillars[p].zhi, pillars[solePos].zhi));
  if (KE_MAP[soleBranchEl as keyof typeof KE_MAP] === soleEl && !soleBranchClashed) {
    reasons.push(`坐支${pillars[solePos].zhi}本气截脚强克`);
  }
  return reasons;
}

/** 旺势足时检查专旺，极弱时检查通用从格；身弱独根遭直冲或虚浮唯一印比遭紧贴合克而地支无可用实根时检查假从。 */
export function buildExtremePattern(pillars: Pillars, strength: ReturnType<typeof buildDayMasterStrength>, commanderStem: string, quzhi: ReturnType<typeof buildQuzhi>, conger: ReturnType<typeof buildCongEr>) {
  const god = (stem: string) => getTenStar(pillars.day.gan, stem);
  const commanderGod = god(commanderStem);
  const competingFollow = Boolean(resolveCongErPattern(conger));
  const strong = strength.status === '极强' || hasStrongFoundation(strength);
  const weak = strength.status === '极弱';
  const visibleSamePositions = (['year', 'month', 'hour'] as PillarName[]).filter((p) => sameParty(pillars[p].tenGod));
  const visibleHasSame = visibleSamePositions.length > 0;
  const sameBranches = positions.filter((p) => pillars[p].hiddenStems.some((h) => sameParty(h.tenGod)));
  const soleBranchPos = sameBranches.length === 1 ? sameBranches[0] : null;
  const clashingPos = soleBranchPos !== null
    ? positions.find((p) => p !== soleBranchPos
      && (p === 'day' || Math.abs(positions.indexOf(p) - positions.indexOf(soleBranchPos)) === 1)
      && branchesClash(pillars[soleBranchPos].zhi, pillars[p].zhi))
    : undefined;
  const baseFakeGuard =
    (strength.status === '身弱' || strength.status === '极弱') &&
    strength.support.every((item) => !item.actionable) &&
    strength.roots.every((item) => !item.actionable) &&
    !sameParty(commanderGod) &&
    !sameParty(pillars.month.hiddenStems[0].tenGod) &&
    !strength.formations.some((f) => f.established && (f.effect === '助身' || f.effect === '生身')) &&
    !competingFollow;
  const brokenSealFakeFollow =
    baseFakeGuard &&
    !visibleHasSame &&
    soleBranchPos !== null &&
    clashingPos !== undefined;
  const soleFloatingPos = visibleSamePositions.length === 1 ? visibleSamePositions[0]! : null;
  const floatingSuppressions =
    baseFakeGuard &&
    soleFloatingPos !== null &&
    (sameBranches.length === 0 || (soleBranchPos !== null && clashingPos !== undefined))
      ? evaluateFloatingStemSuppression(pillars, strength, soleFloatingPos)
      : [];
  const rawFloatingStemFakeFollow = floatingSuppressions.length > 0;

  const zhuanwang = buildZhuanwangPattern(pillars);
  const specialZhuanwang = zhuanwang && zhuanwang.pattern !== '曲直格' ? zhuanwang : null;
  if (!strong && !weak && !brokenSealFakeFollow && !rawFloatingStemFakeFollow && !specialZhuanwang) return null;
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
  const routeStrong = Boolean(specialZhuanwang) || strong;
  // 专旺格重顺泄，食伤吐秀不破专旺；官杀犯旺直接破格，且必须有比劫地支本气或助身成势支局（仅印旺无木/火等不作专旺）
  const opposingDirect = routeStrong
    ? oppositeDirect.filter((item) => !isOutput(item.tenGod))
    : sameDirect;
  const opposingResidual = routeStrong
    ? oppositeResidual.filter((item) => !isOutput(item.tenGod))
    : sameResidual;
  const favorableFormations = routeStrong ? sameFormations : oppositeFormations;
  const residualPositions = [...new Set(opposingResidual.map((item) => item.position))];
  const hasCompanionSupport =
    sameDirect.some((item) => item.source === '本气' && isCompanion(item.tenGod))
    || sameFormations.some((item) => item.effect === '助身');
  const hasOfficerBreak = routeStrong && opposingDirect.some((item) => isOfficer(item.tenGod));
  const hasOpposingFormation = routeStrong && oppositeFormations.some((item) => item.effect !== '泄身');
  const actionableSupportPositions = new Set(
    [...strength.roots, ...strength.support]
      .filter((item) => item.source === 'branch-main-qi' && item.actionable)
      .map((item) => item.position),
  );
  const hasStrongFollowRoot =
    !routeStrong
    && opposingDirect.some(
      (item) =>
        item.source === '天干'
        || (item.source === '本气' && (item.position === 'day' || actionableSupportPositions.has(item.position))),
    );
  const baseForceSatisfied =
    (opposingDirect.length === 0 || (favorableFormations.length > 0 && opposingDirect.length <= 1))
    && (residualPositions.length <= 1 || favorableFormations.length > 0);
  const forceSatisfied = specialZhuanwang
    ? specialZhuanwang.status === '条件成立'
    : routeStrong
      ? baseForceSatisfied && hasCompanionSupport && !hasOfficerBreak && !hasOpposingFormation
      : baseForceSatisfied && !hasStrongFollowRoot;
  const pure = specialZhuanwang
    ? specialZhuanwang.status === '条件成立' && specialZhuanwang.visibleWealth.length === 0
    : opposingDirect.length === 0
      && opposingResidual.length === 0
      && (routeStrong ? hasCompanionSupport && !hasOpposingFormation : true);
  const commanderSatisfied = specialZhuanwang ? true : routeStrong ? sameParty(commanderGod) : !sameParty(commanderGod);
  const competingStructure = competingFollow || (routeStrong && quzhi?.status === '条件成立');
  const categoryFacts = [...direct.flatMap((item) => { const value = category(item.tenGod); return value ? [{ source: `${item.position}${item.source}${item.stem}`, category: value }] : []; }),
    ...oppositeFormations.map((item) => ({ source: `${item.members}${item.name}`, category: item.effect === '耗身' ? '财' : item.effect === '克身' ? '官杀' : '食伤' }))];
  const categories = [...new Set(categoryFacts.map((item) => item.category))];
  const pureOutputOnly = !routeStrong && categories.length === 1 && categories[0] === '食伤';
  const floatingStemFakeFollow = rawFloatingStemFakeFollow && !pureOutputOnly && categories.some((c) => c === '财' || c === '官杀');
  const isFakeFollow = brokenSealFakeFollow || floatingStemFakeFollow;
  if (!strong && !weak && !isFakeFollow && !specialZhuanwang) return null;
  const eligible = specialZhuanwang
    ? specialZhuanwang.status === '条件成立' && !competingStructure
    : (strong || weak) && commanderSatisfied && !competingStructure && !pureOutputOnly && (pure || forceSatisfied);
  const cmdCategory = category(commanderGod);
  const fakeCandidate = cmdCategory === '官杀' ? '假从杀格' : cmdCategory === '财' ? '假从财格' : cmdCategory === '食伤' ? '假从儿格' : '假从势格';
  const SPECIALIZED_ZHUANWANG_NAMES: Record<string, string> = tables.SPECIALIZED_ZHUANWANG_NAMES;
  const specializedName = specialZhuanwang
    ? specialZhuanwang.pattern
    : strong && !(isFakeFollow && !eligible)
      ? SPECIALIZED_ZHUANWANG_NAMES[pillars.day.stemElement]
      : undefined;
  const candidate = isFakeFollow && !eligible
    ? fakeCandidate
    : routeStrong ? (specializedName ?? '专旺格') : categories.length === 1 && categories[0] === '财' ? '从财格' : categories.length === 1 && categories[0] === '官杀' ? '从杀格' : pureOutputOnly ? '从儿格' : '从势格';
  const status: '条件成立' | '存在反证' | '假从候选（印根受日支冲破）' | '假从候选（独根受邻支冲破）' | '假从候选（虚浮独干受合克制）' = eligible
    ? '条件成立'
    : brokenSealFakeFollow
      ? (clashingPos === 'day' ? '假从候选（印根受日支冲破）' : '假从候选（独根受邻支冲破）')
      : floatingStemFakeFollow
        ? '假从候选（虚浮独干受合克制）'
        : '存在反证';
  const soleHasSeal = soleBranchPos !== null && pillars[soleBranchPos].hiddenStems.some((h) => isSeal(h.tenGod));
  const fakeRootLabel = soleHasSeal ? '印根' : '微弱比劫根';
  const fakeFollowHint = brokenSealFakeFollow && !eligible && soleBranchPos && clashingPos
    ? `原局天干无印比，唯一微弱${fakeRootLabel}（${names[soleBranchPos]}${pillars[soleBranchPos].zhi}）遭${names[clashingPos]}${pillars[clashingPos].zhi}直接六冲受破，其余三柱全为财官杀食伤成势，具${fakeCandidate}候选之象；岁运顺从旺势可论假从，见印比扶身则返正格`
    : floatingStemFakeFollow && !eligible && soleFloatingPos
      ? `${soleBranchPos && clashingPos ? `原局地支独根${names[soleBranchPos]}${pillars[soleBranchPos].zhi}遭${names[clashingPos]}${pillars[clashingPos].zhi}直冲，` : '原局地支无可用印比实根，'}仅见${names[soleFloatingPos]}${pillars[soleFloatingPos].gan}${pillars[soleFloatingPos].tenGod}虚浮透干且${floatingSuppressions.join('、')}，其余干支成势，具${fakeCandidate}候选之象；岁运顺从旺势可论假从，见印比通根扶身则返正格`
      : undefined;
  return { candidate, ...(specializedName ? { specializedName } : {}), status, strengthStatus: strength.status, commanderStem, commanderGod, commanderSatisfied, competingStructure,
    ...(specialZhuanwang ? { zhuanwangRoute: specialZhuanwang.route, zhuanwangMethod: specialZhuanwang.method, zhuanwangBlockers: specialZhuanwang.blockers } : {}),
    direct, residual, sameFormations, oppositeFormations, opposingDirect, opposingResidual, residualPositions, forceSatisfied, pure, categoryFacts, categories,
    ...(fakeFollowHint ? { fakeFollowHint } : {}),
    limitation: '按旺势或极弱条件及明干、本气、中余气和成势模型裁定；专旺允许食伤泄秀。综合调候与用神见用神裁定层。' };
}

export function formatExtremePattern(value: ReturnType<typeof buildExtremePattern>) {
  if (!value) return '未进入专旺、通用从格或假从的核验条件。';
  const facts = (items: typeof value.direct) => items.map((item) => `${names[item.position]}${item.source}${item.stem}${item.tenGod}`).join('、') || '无';
  const hintLine = value.fakeFollowHint ? `\n假从提示：${value.fakeFollowHint}。` : '';
  const routeLine = value.zhuanwangRoute
    ? `\n专旺路线：${value.zhuanwangRoute}（${value.zhuanwangMethod}）；破格反证：${value.zhuanwangBlockers?.join('、') || '未见'}。`
    : '';
  const displayName = value.specializedName && value.specializedName !== value.candidate ? `${value.candidate}（${value.specializedName}）` : value.candidate;
  return `${displayName}：${value.status}；旺衰${value.strengthStatus}，司权${value.commanderStem}${value.commanderGod}（${value.commanderSatisfied ? '符合' : '不符合'}）；其他特殊结构${value.competingStructure ? '存在，不能按本路线取格' : '未命中所列冲突'}。${routeLine}\n明干与本气：${facts(value.direct)}；中余气：${facts(value.residual)}。\n反向明干本气：${facts(value.opposingDirect)}；反向中余气：${facts(value.opposingResidual)}；成势支局：${[...value.sameFormations, ...value.oppositeFormations].map((item) => `${item.members}${item.name}${item.element}`).join('、') || '无'}；结构条件${value.forceSatisfied ? '满足' : '不满足'}。\n异党类别：${value.categories.join('、') || '无'}。${hintLine}${value.limitation}`;
}
