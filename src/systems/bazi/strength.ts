import { pillarPositions as positions } from './pillar-labels';
import tables from './data/strength-tables.json';
import { getLifeStage, isLiuhe, KE_MAP, LIUHE_WUXING, SHENG_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import { branchFormationGroups, branchesClash, halfGroups, seasonalState, stemElementOf } from './natal-facts';

const generates: Record<string, string> = SHENG_MAP;
const controls: Record<string, string> = KE_MAP;
type Pillars = Record<PillarName, BaziPillar>;
type Effect = '助身' | '生身' | '泄身' | '耗身' | '克身';
type Tendency = '扶身' | '制身' | '相持';
type Source = 'visible-stem' | 'branch-main-qi' | 'hidden-qi';

function effectOf(element: string, day: string): Effect {
  if (element === day) return '助身';
  if (generates[element] === day) return '生身';
  if (generates[day] === element) return '泄身';
  if (controls[day] === element) return '耗身';
  if (controls[element] === day) return '克身';
  throw new Error(`无效五行关系：${element}/${day}`);
}
const supporting = (effect: Effect) => effect === '助身' || effect === '生身';
const compare = (a: number, b: number): Tendency => a > b ? '扶身' : a < b ? '制身' : '相持';

/** 旺势基础供专旺路线复用，反向力量由各自模型裁定。 */
export function hasStrongFoundation(strength: { strongRoot: boolean; tendencies: { month: Tendency; structure: Tendency } }): boolean {
  const { month, structure } = strength.tendencies;
  return month === '扶身' && strength.strongRoot && structure === '扶身';
}

function clashesFor(pillars: Pillars, position: PillarName) {
  return positions.filter((other) => other !== position && branchesClash(pillars[position].zhi, pillars[other].zhi))
    .map((other) => ({ position: other, branch: pillars[other].zhi }));
}

const seasonRank: Record<string, number> = tables.seasonRank;

/** 共享根与受冲裁定；稳定性与当前模型可参与性分别记录。 */
export function collectAdjudicatedRoots(pillars: Pillars, element: string) {
  return collectRootFacts(pillars, element);
}

type ClashMap = Record<PillarName, Array<{ position: PillarName; branch: string }>>;

function buildClashMap(pillars: Pillars): ClashMap {
  return {
    year: clashesFor(pillars, 'year'),
    month: clashesFor(pillars, 'month'),
    day: clashesFor(pillars, 'day'),
    hour: clashesFor(pillars, 'hour'),
  };
}

function collectRootFacts(pillars: Pillars, targetElement?: string, clashMap: ClashMap = buildClashMap(pillars)) {
  const month = pillars.month.branchElement;
  return positions.flatMap((position) => {
    const pillar = pillars[position], clashSources = clashMap[position];
    return pillar.hiddenStems.flatMap(({ stem }, hiddenIndex) => {
      const element = stemElementOf(stem);
      if (targetElement !== undefined && element !== targetElement) return [];
      const stable = clashSources.length === 0;
      const principal = hiddenIndex === 0 && pillar.branchElement === element;
      const storageStem = '辰戌'.includes(pillar.zhi) ? '戊' : '丑未'.includes(pillar.zhi) ? '己' : undefined;
      const storageClash = !stable && element === '土' && principal && stem === storageStem && clashSources.every((source) => pillars[source.position].branchElement === '土');
      const weakClash = !stable && principal && ['旺', '相'].includes(seasonalState(month, element)) && clashSources.every((source) => {
        const opponent = pillars[source.position].branchElement;
        return opponent !== element && ['囚', '死'].includes(seasonalState(month, opponent));
      });
      const positionIndex = positions.indexOf(position);
      const remoteClash = !stable && principal && clashSources.every((source) => Math.abs(positions.indexOf(source.position) - positionIndex) === 3);
      const selfRank = seasonRank[seasonalState(month, element)] ?? 2;
      const maxOppRank = clashSources.length
        ? Math.max(...clashSources.map((source) => seasonRank[seasonalState(month, pillars[source.position].branchElement)] ?? 2))
        : 2;
      const remoteValid = remoteClash && selfRank >= maxOppRank;
      const clashFactor = stable ? 1
        : storageClash ? 0.9
        : weakClash ? 0.85
        : remoteValid ? 0.8
        : selfRank > maxOppRank ? 0.35
        : selfRank === maxOppRank ? 0.2
        : 0.1;
      let clashStatus: string;
      if (stable) clashStatus = '未受冲';
      else if (storageClash) clashStatus = '库土本气同类冲动';
      else if (weakClash) clashStatus = '得令本气受失令异类冲';
      else if (remoteValid) clashStatus = '年时遥冲减力有限（根气犹存）';
      else {
        clashStatus = selfRank > maxOppRank
          ? '受冲减力（旺冲衰，余气犹存）'
          : selfRank < maxOppRank
            ? '受冲减力（衰逢旺冲，根气大损）'
            : '受冲减力（势均互损）';
      }
      return [{ position, branch: pillar.zhi, stem, hiddenIndex, hiddenRole: (['本气', '中气', '余气'] as const)[hiddenIndex],
        source: (principal ? 'branch-main-qi' : 'hidden-qi') as Source, stable, actionable: stable || storageClash || weakClash || remoteValid, clashFactor, clashStatus, clashSources }];
    });
  });
}

const storage: Record<string, string> = tables.storage;
const residual: Record<string, string> = tables.residual;
const strongStages = new Set(['长生', '临官', '帝旺']);
const SOLID_ROOT_KINDS = new Set(['本气', '正库', '生禄']);
const HIDDEN_KIND_WEIGHT: Record<string, number> = { 本气: 1, 生禄: 0.65, 正库: 0.5, 余气: 0.3, 弱藏: 0.15 };
/** 保留藏干层次和传统根类；二者不是同一个概念。 */
export function collectTraditionalRoots(pillars: Pillars, element: string) {
  return collectAdjudicatedRoots(pillars, element).map((root) => classifyTraditionalRoot(root, pillars.day.earthRule));
}

function classifyTraditionalRoot(root: ReturnType<typeof collectRootFacts>[number], earthRule: BaziPillar['earthRule']) {
  const stage = getLifeStage(root.stem, root.branch, { earthRule });
  const kind = root.hiddenIndex === 0 ? '本气' : storage[root.branch] === root.stem ? '正库' : residual[root.branch] === root.stem ? '余气' : strongStages.has(stage) ? '生禄' : '弱藏';
  return { ...root, stage, kind, strongStage: strongStages.has(stage) };
}

const ADJACENT_BRANCH_PAIRS: ReadonlyArray<readonly [PillarName, PillarName]> = [
  ['year', 'month'],
  ['month', 'day'],
  ['day', 'hour'],
];

const BRANCH_MAIN_QI_WEIGHT: Record<PillarName, number> = {
  year: 1,
  month: 2,
  day: 1,
  hour: 1,
};

function collectAdjacentLiuhe(
  pillars: Pillars,
  day: string,
  month: string,
  coveredElements: Set<string>,
  clashMap: ClashMap,
) {
  const boundPositions = new Set<PillarName>();
  const liuheElements = new Set<string>();
  let supportingBoost = 0;
  let constrainingBoost = 0;
  for (const [posA, posB] of ADJACENT_BRANCH_PAIRS) {
    const branchA = pillars[posA].zhi as EarthlyBranch;
    const branchB = pillars[posB].zhi as EarthlyBranch;
    if (!isLiuhe(branchA, branchB)) continue;
    if (clashMap[posA].length > 0 || clashMap[posB].length > 0) continue;
    const el = LIUHE_WUXING[branchA];
    const hasLeadingStem = positions.some((pos) => pillars[pos].stemElement === el);
    const involvesMonth = posA === 'month' || posB === 'month';
    // 月令本气得旺时，单靠邻支六合不能逆月令化为他气；须月令本气即合化五行或非月令两支相合方论成化
    const monthAllowsTransform = !involvesMonth || month === el;
    const transformed = hasLeadingStem && monthAllowsTransform && ['旺', '相'].includes(seasonalState(month, el));
    if (transformed) {
      if (!coveredElements.has(el) && !liuheElements.has(el)) {
        liuheElements.add(el);
        if (supporting(effectOf(el, day))) supportingBoost += 1;
        else constrainingBoost += 1;
      }
      continue;
    }
    const elA = pillars[posA].branchElement;
    const elB = pillars[posB].branchElement;
    if (controls[elA] === elB || controls[elB] === elA) {
      if (posA !== 'month') boundPositions.add(posA);
      if (posB !== 'month') boundPositions.add(posB);
    }
  }
  return { boundPositions, supportingBoost, constrainingBoost };
}

export interface TransformationStrengthFeedback {
  mode: '成化' | '假化';
  transformedElement: string;
  partner: string;
  partnerPosition: PillarName;
  originalStatus?: string;
  note: string;
}

/** 将日干五合化气/假化裁定反哺至旺衰模型，消除真化仍按原身弱扶抑的分裂。 */
export function applyTransformationToStrength<T extends ReturnType<typeof buildDayMasterStrength>>(
  strength: T,
  transformation: {
    status: string;
    element: string;
    dayStem: string;
    partner: string;
    partnerPosition: PillarName;
    adjacent: boolean;
  } | null,
): T & { transformationFeedback?: TransformationStrengthFeedback } {
  if (!transformation) return strength;
  const posLabel = transformation.partnerPosition === 'month' ? '月干' : transformation.partnerPosition === 'hour' ? '时干' : '年干';
  if (transformation.status === '成化') {
    return {
      ...strength,
      status: `从化（化${transformation.element}）`,
      transformationFeedback: {
        mode: '成化',
        transformedElement: transformation.element,
        partner: transformation.partner,
        partnerPosition: transformation.partnerPosition,
        originalStatus: strength.status,
        note: `日干${transformation.dayStem}与${posLabel}${transformation.partner}真化为${transformation.element}，舍原日主扶抑而从化神顺势`,
      },
    };
  }
  if (transformation.status === '假化（合而不化偏化气）') {
    return {
      ...strength,
      transformationFeedback: {
        mode: '假化',
        transformedElement: transformation.element,
        partner: transformation.partner,
        partnerPosition: transformation.partnerPosition,
        note: `日干${transformation.dayStem}与${posLabel}${transformation.partner}呈假化偏化气（化神${transformation.element}），待岁运引化真从或返原正格`,
      },
    };
  }
  return strength;
}

/** 明确列出月令、冲根、成势及扶抑条件；这是一个条件模型，不裁定特殊格或用神。 */
export function buildDayMasterStrength(pillars: Pillars, commanderStem: string): {
  status: string;
  dayMaster: string;
  element: string;
  month: { branch: string; season: string; commanderStem: string; commanderEffect: Effect };
  tendencies: { month: Tendency; root: Tendency; structure: Tendency };
  hasRoot: boolean;
  strongRoot: boolean;
  roots: ReturnType<typeof collectTraditionalRoots>;
  support: Array<{ position: PillarName; value: string; element: string; effect: Effect; source: Source; stable: boolean; actionable: boolean; solidRoot?: boolean }>;
  constraint: Array<{ position: PillarName; value: string; element: string; effect: Effect; source: Source; stable: boolean; actionable: boolean; solidRoot?: boolean }>;
  formations: Array<{ name: '三合局' | '三会局'; element: string; members: string; monthState: string; externalClashes: Array<{ position: PillarName; branch: string }>; established: boolean; effect: Effect }>;
  transformationFeedback?: TransformationStrengthFeedback;
  limitation: string;
} {
  const day = pillars.day.stemElement, month = pillars.month.branchElement;
  const clashMap = buildClashMap(pillars);
  const rootsByElement: Record<string, ReturnType<typeof collectTraditionalRoots>> = { 木: [], 火: [], 土: [], 金: [], 水: [] };
  const allRootFacts = collectRootFacts(pillars, undefined, clashMap).map((root) => classifyTraditionalRoot(root, pillars.day.earthRule));
  for (const root of allRootFacts) {
    rootsByElement[stemElementOf(root.stem)]?.push(root);
  }
  const hiddenRootMeta = new Map<string, { kind: string; clashFactor: number }>();
  for (const root of allRootFacts) {
    hiddenRootMeta.set(`${root.position}:${root.stem}`, { kind: root.kind, clashFactor: root.clashFactor });
  }
  const roots = rootsByElement[day];
  const support: Array<{ position: PillarName; value: string; element: string; effect: Effect; source: Source; stable: boolean; actionable: boolean; solidRoot?: boolean }> = [];
  const constraint: typeof support = [];
  for (const position of positions) {
    const pillar = pillars[position], branchStable = clashMap[position].length === 0;
    const add = (value: string, element: string, source: Source, stable: boolean, actionable: boolean, solidRoot?: boolean) => {
      const effect = effectOf(element, day);
      (supporting(effect) ? support : constraint).push({
        position,
        value,
        element,
        effect,
        source,
        stable,
        actionable,
        ...(solidRoot !== undefined ? { solidRoot } : {}),
      });
    };
    if (position !== 'day') {
      const relatedRoots = rootsByElement[pillar.stemElement];
      const actionableResidualCount = relatedRoots.filter((root) => root.actionable && root.kind === '余气').length;
      const hasSolidRoot = relatedRoots.some((root) => root.actionable && SOLID_ROOT_KINDS.has(root.kind))
        || actionableResidualCount >= 2;
      add(pillar.gan, pillar.stemElement, 'visible-stem', relatedRoots.some((root) => root.stable), relatedRoots.some((root) => root.actionable), hasSolidRoot);
    }
    const branchEffect = effectOf(pillar.branchElement, day);
    if (branchEffect !== '助身') {
      const branchRoots = rootsByElement[pillar.branchElement];
      add(pillar.zhi, pillar.branchElement, 'branch-main-qi', branchStable, branchRoots.some((root) => root.position === position && root.hiddenIndex === 0 && root.actionable));
    }
    pillar.hiddenStems.forEach(({ stem }, index) => {
      const element = stemElementOf(stem), effect = effectOf(element, day);
      if (effect === '助身' || (index === 0 && element === pillar.branchElement && branchEffect !== '助身')) return;
      add(`${pillar.zhi}(${stem})`, element, 'hidden-qi', branchStable, branchStable);
    });
  }
  const formations = branchFormationGroups.flatMap((group) => {
    if (![...group.members].every((branch) => positions.some((position) => pillars[position].zhi === branch))) return [];
    const monthState = seasonalState(month, group.element);
    const externalClashes = positions.filter((position) => !group.members.includes(pillars[position].zhi) && [...group.members].some((branch) => branchesClash(branch, pillars[position].zhi)))
      .map((position) => ({ position, branch: pillars[position].zhi }));
    return [{ ...group, monthState, externalClashes, established: ['旺', '相'].includes(monthState) && externalClashes.length === 0, effect: effectOf(group.element, day) }];
  });
  const established = formations.filter((item) => item.established);
  const establishedElements = new Set<string>(established.map((item) => item.element));
  const halfElementsSeen = new Set<string>();
  const halfFormations = halfGroups.flatMap((group) => {
    if (establishedElements.has(group.element) || halfElementsSeen.has(group.element)) return [];
    const members = [...group.members];
    const memberPositions = positions.filter((pos) => members.includes(pillars[pos].zhi));
    if (new Set(memberPositions.map((pos) => pillars[pos].zhi)).size < 2) return [];
    const monthState = seasonalState(month, group.element);
    if (!['旺', '相'].includes(monthState)) return [];
    const hasLeadingStem = positions.some((pos) => pillars[pos].stemElement === group.element);
    if (!hasLeadingStem) return [];
    const hasExternalClash = memberPositions.some((pos) =>
      positions.some((other) => !members.includes(pillars[other].zhi) && branchesClash(pillars[pos].zhi, pillars[other].zhi)));
    if (hasExternalClash) return [];
    halfElementsSeen.add(group.element);
    return [{ ...group, monthState, effect: effectOf(group.element, day) }];
  });

  const hasEffectiveWater = positions.some((pos) => '壬癸'.includes(pillars[pos].gan) || '亥子'.includes(pillars[pos].zhi))
    || establishedElements.has('水')
    || positions.some((pos) => '辰丑'.includes(pillars[pos].zhi) && clashMap[pos].length === 0);
  const fireStrengthCount = positions.reduce((sum, pos) =>
    sum + ('丙丁'.includes(pillars[pos].gan) ? 1 : 0) + ('巳午'.includes(pillars[pos].zhi) ? 1 : 0), 0);
  const hasFireFormation = establishedElements.has('火')
    || (positions.some((pos) => pillars[pos].zhi === '午') && positions.some((pos) => '戌未'.includes(pillars[pos].zhi)));
  const dryEarthBrittleMetal = day === '金' && '未戌'.includes(pillars.month.zhi)
    && !hasEffectiveWater && (fireStrengthCount >= 2 || hasFireFormation);
  const wetEarthWater = day === '水'
    && ((pillars.month.zhi === '丑'
      && (roots.length > 0 || rootsByElement['金'].length > 0 || positions.some((pos) => pos !== 'day' && '壬癸庚辛'.includes(pillars[pos].gan))))
      || (pillars.month.zhi === '辰' && clashMap.month.length === 0 && (hasEffectiveWater || rootsByElement['金'].length > 0)));
  const wetEarthDimFire = day === '火'
    && '丑辰'.includes(pillars.month.zhi)
    && hasEffectiveWater
    && fireStrengthCount <= 1
    && !hasFireFormation
    && !establishedElements.has('木')
    && !positions.some((pos) => '寅卯'.includes(pillars[pos].zhi) && clashMap[pos].length === 0);

  const season = seasonalState(month, day), commanderEffect = effectOf(stemElementOf(commanderStem), day);
  let seasonTendency: Tendency = ['旺', '相'].includes(season) ? '扶身' : ['囚', '死'].includes(season) ? '制身' : '相持';
  if (dryEarthBrittleMetal || wetEarthDimFire) seasonTendency = '制身';
  else if (wetEarthWater && season === '死') seasonTendency = '相持';
  const commanderTendency: Tendency = supporting(commanderEffect) ? '扶身' : '制身';
  let monthTendency: Tendency = seasonTendency === '相持' ? commanderTendency : seasonTendency === commanderTendency ? seasonTendency : '相持';
  if (dryEarthBrittleMetal || wetEarthDimFire) monthTendency = commanderEffect === '助身' ? '相持' : '制身';

  const supportingFormations = established.filter((item) => supporting(item.effect)).length;
  const constrainingFormations = established.length - supportingFormations;
  const hasRoot = roots.length > 0, strongRoot = roots.some((root) => root.source === 'branch-main-qi' && root.actionable);
  const rootTendency: Tendency = strongRoot ? '扶身' : hasRoot ? '相持' : '制身';
  const activeRoots = roots.filter((root) => root.actionable), activeSupport = support.filter((item) => item.actionable), activeConstraint = constraint.filter((item) => item.actionable);
  const mainQiRootCount = activeRoots.filter((r) => r.source === 'branch-main-qi').length;
  const partialDirectionalSupport = formations.filter((item) =>
    !item.established
    && item.name === '三会局'
    && supporting(item.effect)
    && strongRoot
    && item.externalClashes.length <= 1
    && roots.some((r) => r.source === 'branch-main-qi' && r.position === 'day' && item.members.includes(r.branch))).length;
  const supportingHalfFormations = halfFormations.filter((item) => supporting(item.effect)).length;
  const constrainingHalfFormations = halfFormations.length - supportingHalfFormations;
  const hasStrongStageRoot = roots.some((root) => root.actionable && (root.source === 'branch-main-qi' || root.strongStage));
  const visibleCompanionCount = positions.filter((pos) => pos !== 'day' && pillars[pos].stemElement === day).length;
  const sealDominatedRootless = !hasStrongStageRoot && supportingFormations === 0 && visibleCompanionCount === 0 && effectOf(month, day) === '生身';
  const liuheImpact = collectAdjacentLiuhe(pillars, day, month, new Set([...establishedElements, ...halfElementsSeen]), clashMap);
  const directWeight = (item: { position: PillarName; source: Source; solidRoot?: boolean; effect?: Effect }) => {
    if (dryEarthBrittleMetal && item.source === 'branch-main-qi' && '未戌'.includes(pillars[item.position].zhi)) return 0;
    const scale = sealDominatedRootless && item.effect === '生身' ? 0.75 : 1;
    if (item.source === 'branch-main-qi') {
      const bindFactor = liuheImpact.boundPositions.has(item.position) ? 0.65 : 1;
      return BRANCH_MAIN_QI_WEIGHT[item.position] * bindFactor * scale;
    }
    if (item.source === 'visible-stem' && item.solidRoot !== false) {
      return 1 * scale;
    }
    return 0;
  };
  const sumDirect = (items: ReadonlyArray<{ position: PillarName; source: Source; solidRoot?: boolean; effect?: Effect }>) =>
    items.reduce((sum, item) => sum + directWeight(item), 0);
  const residualWeight = (item: { position: PillarName; value?: string; stem?: string; source: Source; effect?: Effect; kind?: string; clashFactor?: number; actionable?: boolean }) => {
    const scale = sealDominatedRootless && item.effect === '生身' ? 0.75 : 1;
    if (item.source === 'hidden-qi') {
      const stem = item.stem ?? (item.value?.includes('(') ? item.value.slice(item.value.indexOf('(') + 1, item.value.indexOf(')')) : item.value ?? '');
      const meta = hiddenRootMeta.get(`${item.position}:${stem}`);
      const kind = item.kind ?? meta?.kind ?? '弱藏';
      const clashFactor = item.clashFactor ?? meta?.clashFactor ?? (item.actionable ? 1 : 0.15);
      return (HIDDEN_KIND_WEIGHT[kind] ?? 0.15) * BRANCH_MAIN_QI_WEIGHT[item.position] * 0.5 * clashFactor * scale;
    }
    if (item.source === 'branch-main-qi' && item.actionable === false) {
      const clashFactor = item.clashFactor ?? 0.15;
      return BRANCH_MAIN_QI_WEIGHT[item.position] * clashFactor * 0.5 * scale;
    }
    return 0;
  };
  const sumResidual = (items: ReadonlyArray<{ position: PillarName; value?: string; stem?: string; source: Source; effect?: Effect; kind?: string; clashFactor?: number; actionable?: boolean }>) =>
    items.reduce((sum, item) => sum + residualWeight(item), 0);
  const directSupport = sumDirect(activeRoots) + sumDirect(activeSupport);
  const directConstraint = sumDirect(activeConstraint);
  const residualSupport = sumResidual(roots) + sumResidual(support);
  const residualConstraint = sumResidual(constraint);
  const totalSupportScore = supportingFormations * 2 + supportingHalfFormations + partialDirectionalSupport + liuheImpact.supportingBoost + directSupport;
  const totalConstraintScore = constrainingFormations * 2 + constrainingHalfFormations + liuheImpact.constrainingBoost + directConstraint;
  const proximityWeight = (item: { position: PillarName; source: Source; solidRoot?: boolean }) => {
    if (item.source === 'branch-main-qi') return item.position === 'day' ? 1 : 0;
    if (item.source === 'visible-stem' && item.solidRoot !== false) return item.position === 'month' || item.position === 'hour' ? 1 : 0;
    return 0;
  };
  const sumProximity = (items: ReadonlyArray<{ position: PillarName; source: Source; solidRoot?: boolean }>) =>
    items.reduce((sum, item) => sum + proximityWeight(item), 0);
  const proximitySupport = sumProximity(activeRoots) + sumProximity(activeSupport);
  const proximityConstraint = sumProximity(activeConstraint);
  const proximityTendency: Tendency = Math.abs(proximitySupport - proximityConstraint) >= 2
    ? compare(proximitySupport, proximityConstraint)
    : '相持';
  const primary = compare(totalSupportScore, totalConstraintScore);
  const secondaryTendency: Tendency = Math.abs(residualSupport - residualConstraint) >= 0.5
    ? compare(residualSupport, residualConstraint)
    : '相持';
  const structureTendency = primary !== '相持'
    ? primary
    : secondaryTendency !== '相持'
      ? secondaryTendency
      : proximityTendency;
  const tendencies = { month: monthTendency, root: rootTendency, structure: structureTendency };
  const up = Object.values(tendencies).filter((item) => item === '扶身').length;
  const down = Object.values(tendencies).filter((item) => item === '制身').length;
  const weightedDiff = totalSupportScore - totalConstraintScore;
  let status = '中和';
  if (hasStrongFoundation({ tendencies, strongRoot }) && directConstraint === 0 && !constraint.some((item) => item.source === 'visible-stem') && !constrainingFormations) status = '极强';
  else if (!hasRoot && monthTendency !== '扶身' && directSupport === 0 && !support.some((item) => item.source === 'visible-stem') && !supportingFormations) status = '极弱';
  else if (!hasRoot && monthTendency !== '扶身' && !supportingFormations) status = '身弱';
  else if (up >= 2 && down === 0 && (strongRoot || activeSupport.length >= 2 || supportingFormations > 0)) status = '身强';
  else if (up > down) status = activeSupport.length === 0 && directConstraint > directSupport ? '偏弱' : '偏强';
  else if (down >= 2 && up === 0) status = '身弱';
  else if (down > up) status = '偏弱';
  else if (up === down && sealDominatedRootless && effectOf(pillars.day.branchElement, day) === '克身' && directConstraint > directSupport) status = '偏弱';
  else if (up === down && weightedDiff >= 2 && (supportingFormations > 0 || mainQiRootCount >= 2 || supportingHalfFormations > 0)) {
    status = '偏强';
  } else if (up === down && (partialDirectionalSupport > 0 || (Math.abs(weightedDiff) >= 3 && (constrainingFormations !== supportingFormations || Math.abs(supportingHalfFormations - constrainingHalfFormations) > 0)))) {
    if (partialDirectionalSupport > 0 && weightedDiff <= 0) {
      status = '中和';
    } else {
      status = weightedDiff > 0 ? '偏强' : '偏弱';
    }
  }
  return { status, dayMaster: pillars.day.gan, element: day, month: { branch: pillars.month.zhi, season, commanderStem, commanderEffect },
    tendencies, hasRoot, strongRoot, roots, support, constraint, formations,
    limitation: '此为所列条件下的旺衰模型；受冲按旺衰对比判为减力或激旺，成势支局仍须结合合化、格局与用神层综合裁定。' };
}
