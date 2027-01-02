import { pillarPositions as PILLAR_ORDER } from './pillar-labels';
import tables from './data/useful-god-tables.json';
import rules from './data/useful-conditions.json';
import { KE_BY_MAP, KE_MAP, SHENG_BY_MAP, SHENG_MAP } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import { collectTraditionalRoots, type buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildPatternEvidence } from './pattern-evidence';
import { branchesClash, stemElementOf } from './natal-facts';
import type { UsefulGodDecisionEvidence } from './useful-god';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;
type PatternOverview = ReturnType<typeof summarizePattern>;
type PatternEvidence = ReturnType<typeof buildPatternEvidence>;

export interface DecisionState {
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  trace: string[];
  primaryReason: string;
  matchedRuleIds: string[];
  decisionEvidence: UsefulGodDecisionEvidence;
}

const GENERATES: Record<string, string> = SHENG_MAP;
const CONTROLS: Record<string, string> = KE_MAP;
const GENERATED_BY: ReadonlyMap<string, string> = new Map(Object.entries(SHENG_BY_MAP));
const CONTROLLED_BY: ReadonlyMap<string, string> = new Map(Object.entries(KE_BY_MAP));

const RESOURCE_TEN_GODS = new Set(tables.RESOURCE_TEN_GODS);
const OUTPUT_TEN_GODS = new Set(tables.OUTPUT_TEN_GODS);
const unique = <T>(values: readonly T[]) => [...new Set(values)];

export function recordLayer(state: DecisionState, layer: string) {
  if (!state.decisionEvidence.appliedLayers.includes(layer)) state.decisionEvidence.appliedLayers.push(layer);
}

export function prioritizeElement(elements: string[], element: string) {
  return [element, ...elements.filter((value) => value !== element)];
}

export function restrictStems(state: DecisionState, stems: string[]) {
  const evidence = state.decisionEvidence;
  evidence.conditionalFavorableStems = (evidence.conditionalFavorableStems ?? []).filter((stem) => !stems.includes(stem));
  evidence.conditionalUnfavorableStems = unique([...(evidence.conditionalUnfavorableStems ?? []), ...stems]);
}

export function applySpecialStrongOutputConditions(
  state: DecisionState,
  patternOverview: PatternOverview,
  patternEvidence: PatternEvidence,
  dmWuxing: string,
): void {
  if (patternOverview.source === '普通月令取格候选' || patternOverview.pattern === '曲直格' || !rules.strongFollowPatterns.includes(patternOverview.pattern)) return;
  const outputWuxing = GENERATES[dmWuxing];
  const paths = patternEvidence.paths.filter((path) => path.status === '满足' && path.pairs.length > 0
    && path.pairs.every(({ source, target }) => RESOURCE_TEN_GODS.has(source.tenGod) && OUTPUT_TEN_GODS.has(target.tenGod)));
  restrictStems(state, paths.flatMap(({ pairs }) => pairs.map(({ target }) => target.stem)));
  const evidence = state.decisionEvidence;
  evidence.conditionalFavorableWuxing = unique([...(evidence.conditionalFavorableWuxing ?? []), outputWuxing]);
  recordLayer(state, '专旺食伤条件');
  state.trace.push(`食伤条件:${outputWuxing}仅在原局印轻且食伤泄秀作用成立时纳入喜用`);
  const conflict = paths.map(({ label, pairs }) => {
    const source = unique(pairs.map((pair) => pair.source.stem)).join('、');
    const target = unique(pairs.map((pair) => pair.target.stem)).join('、');
    return `${label}[${source} -> ${target}]`;
  }).join('；');
  if (conflict) {
    state.trace.push(`印食作用限制:${conflict}，只限制已证作用对象干，不扩大为${outputWuxing}忌`);
    evidence.conflicts.push(`印食具体作用:${conflict}`);
  }
}

export function applyResourceProtection(
  state: DecisionState,
  pillars: Pillars,
  strengthStatus: string,
  isSpecial: boolean,
  dmWuxing: string,
): void {
  if (isSpecial || !rules.weakStatuses.includes(strengthStatus)) return;
  const resource = GENERATED_BY.get(dmWuxing) ?? '';
  const wealth = CONTROLS[dmWuxing];
  if (!resource || !state.favorableWuxing.includes(resource) || !state.favorableWuxing.includes(dmWuxing)) {
    return;
  }
  const monthPrincipal = pillars.month.hiddenStems[0]?.stem;
  if (!monthPrincipal || stemElementOf(monthPrincipal) !== wealth) return;

  const usableRoots = (element: string) =>
    collectTraditionalRoots(pillars, element).filter((root) => root.actionable && root.kind !== '弱藏');
  const resourceRoots = usableRoots(resource).filter((root) => ['本气', '生禄'].includes(root.kind));
  const companionRoots = usableRoots(dmWuxing);
  const resourceStems = PILLAR_ORDER.filter((pos) => pillars[pos].stemElement === resource).map((pos) => ({
    pillar: pos,
    stem: pillars[pos].gan,
  }));
  if (!resourceStems.length || resourceRoots.length) return;
  if (
    !resourceStems.every(({ pillar }) => {
      const seatMain = pillars[pillar].hiddenStems[0]?.stem;
      return seatMain && stemElementOf(seatMain) === wealth;
    })
  ) {
    return;
  }
  const rootedCompanions = PILLAR_ORDER.filter(
    (pos) => pos !== 'day' && pillars[pos].stemElement === dmWuxing && companionRoots.length > 0,
  ).map((pos) => pillars[pos].gan);
  if (!rootedCompanions.length) return;

  const favorableOrder = prioritizeElement(state.favorableWuxing, dmWuxing);
  const companionRootKinds = unique(companionRoots.map(({ kind }) => ['正库', '余气'].includes(kind) ? `${kind}轻根` : kind)).join('、');
  const reason = `月令本气为财，${resourceStems.map((s) => s.stem).join('、')}印坐财受制且缺少可用结构根；${rootedCompanions.join('、')}比劫透而有根（${companionRootKinds}），先以${dmWuxing}扶身制财护印，再取${resource}生身，印比配合`;
  state.favorableWuxing = favorableOrder;
  state.primaryReason = '扶抑护印';
  state.trace.push(`取用调整:${reason}`);
  state.decisionEvidence.balanceAdjustment = { reason, favorableOrder };
  state.decisionEvidence.appliedLayers.push('扶抑护印');
}

export function applyPatternBreakerRestrictions(
  state: DecisionState,
  isSpecial: boolean,
  patternEvidence: PatternEvidence,
): void {
  if (isSpecial || patternEvidence.decision?.status !== '破格') return;
  const restrictions = patternEvidence.decision.breakers.filter(
    (breaker) => breaker.repairStatus === '不满足' && breaker.stems.length > 0,
  );
  if (!restrictions.length) return;

  restrictStems(state, restrictions.flatMap((b) => b.stems.map((s) => s.stem)));
  const restrictionText = restrictions
    .map((b) => `${b.label}:${b.stems.map((s) => `${s.stem}${s.tenGod}`).join('、')}`).join('；');
  state.trace.push(`格局破格限制:${restrictionText}，救应明确不成立`);
  state.decisionEvidence.patternBreakerRestrictions = restrictions.map(({ label, repairStatus, stems }) =>
    ({ label, repairStatus, stems }));
  recordLayer(state, '格局成败');
}

/**
 * 印重身强（土重埋金/母慈灭子）与身强重枭夺食时，官杀生印/生枭反成助病元凶，
 * 须从喜用中剔除官杀，优先保留财星制印/制枭与食伤泄秀。
 */
export function applyHeavySealAndXiaoExclusion(
  state: DecisionState,
  pillars: Pillars,
  strengthStatus: string,
  isSpecial: boolean,
  dmWuxing: string,
): void {
  if (isSpecial || !rules.strongStatuses.includes(strengthStatus)) return;
  const officer = CONTROLLED_BY.get(dmWuxing) ?? '';
  const wealth = CONTROLS[dmWuxing];
  const visStems = (['year', 'month', 'hour'] as PillarName[]).map((p) => pillars[p].tenGod);
  const visSealCount = visStems.filter((g) => g === '正印' || g === '偏印').length;
  const visXiaoCount = visStems.filter((g) => g === '偏印').length;
  const visFoodCount = visStems.filter((g) => g === '食神').length;
  const visWealthCount = visStems.filter((g) => g === '正财' || g === '偏财').length;
  const monthPrincipalGod = pillars.month.hiddenStems[0]?.tenGod ?? '';
  const monthIsSeal = monthPrincipalGod === '正印' || monthPrincipalGod === '偏印';

  const isHeavySeal = visSealCount >= 2 && monthIsSeal;
  const isWinterWoodWithWaterSeal = dmWuxing === '木' && '亥子丑'.includes(pillars.month.zhi) && monthIsSeal;
  const isHeavyXiaoDuoShi = (visXiaoCount >= 2 || (visXiaoCount >= 1 && monthPrincipalGod === '偏印')) && visFoodCount >= 1 && visWealthCount === 0;

  if (!isHeavySeal && !isHeavyXiaoDuoShi && !isWinterWoodWithWaterSeal) return;

  let nextFav = state.favorableWuxing.filter((w) => w !== officer);
  if (isHeavyXiaoDuoShi && nextFav.includes(wealth)) {
    nextFav = [wealth, ...nextFav.filter((w) => w !== wealth)];
  }
  const nextUnfav = state.unfavorableWuxing.includes(officer)
    ? state.unfavorableWuxing
    : [...state.unfavorableWuxing, officer];

  if (nextFav.length === 0) return;

  const reasonTag = isHeavyXiaoDuoShi
    ? `重枭夺食忌官杀生枭:优先取${wealth}制枭、移除${officer}`
    : isWinterWoodWithWaterSeal
      ? `冬木水印为忌兼避寒金生水:移除${officer}`
      : `印重成病忌官杀生印:移除${officer}`;

  state.favorableWuxing = nextFav;
  state.unfavorableWuxing = nextUnfav;
  if (state.decisionEvidence.conditionalFavorableWuxing?.length) {
    state.decisionEvidence.conditionalFavorableWuxing = state.decisionEvidence.conditionalFavorableWuxing.filter((w) => w !== officer);
  }
  if (state.decisionEvidence.conditionalFavorableStems?.length) {
    state.decisionEvidence.conditionalFavorableStems = state.decisionEvidence.conditionalFavorableStems.filter((s) => stemElementOf(s) !== officer);
  }
  state.trace.push(reasonTag);
  recordLayer(state, '病药');
}

/**
 * 戌未燥土无有效润局水源遇火局脆金（A04等），强制移出火入忌神并优先取水润泽淘洗。
 * 仅存在申酉等余气微水不足以解火炎燥土之烈。
 */
export function applyDryEarthFireVeto(
  state: DecisionState,
  pillars: Pillars,
  strength: Strength,
  isSpecial: boolean,
  dmWuxing: string,
): void {
  if (isSpecial || dmWuxing !== '金') return;
  const hasVisibleWater = PILLAR_ORDER.some((pos) => '壬癸'.includes(pillars[pos].gan));
  const hasWaterBranch = PILLAR_ORDER.some((pos) => '亥子'.includes(pillars[pos].zhi));
  const hasWaterFormation = strength.formations.some((f) => f.established && f.element === '水');
  const hasUnclashedWetEarth = PILLAR_ORDER.some((pos) =>
    '辰丑'.includes(pillars[pos].zhi)
    && !PILLAR_ORDER.some((other) => other !== pos && branchesClash(pillars[pos].zhi, pillars[other].zhi)));
  if (hasVisibleWater || hasWaterBranch || hasWaterFormation || hasUnclashedWetEarth) return;

  const dryEarthCount = PILLAR_ORDER.filter((pos) => '戌未'.includes(pillars[pos].zhi)).length;
  const fireCount = PILLAR_ORDER.reduce((sum, pos) => {
    const p = pillars[pos];
    return sum + ('丙丁'.includes(p.gan) ? 1 : 0) + ('巳午'.includes(p.zhi) ? 1 : 0);
  }, 0);
  const hiddenFireCount = PILLAR_ORDER.reduce((sum, pos) =>
    sum + pillars[pos].hiddenStems.filter((h) => '丙丁'.includes(h.stem)).length, 0);
  const hasEstablishedFireFormation = strength.formations.some((f) => f.established && f.element === '火');
  const hasFireFormation = hasEstablishedFireFormation
    || (PILLAR_ORDER.some((pos) => pillars[pos].zhi === '午') && PILLAR_ORDER.some((pos) => '戌未'.includes(pillars[pos].zhi)));
  if ((dryEarthCount < 2 && !(dryEarthCount >= 1 && hasEstablishedFireFormation)) || (fireCount < 2 && hiddenFireCount < 3 && !hasFireFormation)) return;

  const nextFav = prioritizeElement(state.favorableWuxing.filter((w) => w !== '火'), '水');
  const nextUnfav = unique([...state.unfavorableWuxing.filter((w) => w !== '水'), '火']);
  state.favorableWuxing = nextFav;
  state.unfavorableWuxing = nextUnfav;
  if (state.decisionEvidence.conditionalFavorableWuxing?.length) {
    state.decisionEvidence.conditionalFavorableWuxing = state.decisionEvidence.conditionalFavorableWuxing.filter((w) => w !== '火');
  }
  if (state.decisionEvidence.conditionalFavorableStems?.length) {
    state.decisionEvidence.conditionalFavorableStems = state.decisionEvidence.conditionalFavorableStems.filter((s) => stemElementOf(s) !== '火');
  }
  state.trace.push('燥土无水遇火脆金:先取水润泽淘洗，移火入忌神');
  recordLayer(state, '调候制燥');
}

/**
 * 印星过旺而日主无同气根（母慈灭子/水多木漂），优先取比劫通根承印，不可再过度增印。
 */
export function applyOverabundantSealRootlessGuard(
  state: DecisionState,
  pillars: Pillars,
  strength: Strength,
  isSpecial: boolean,
  dmWuxing: string,
): void {
  if (isSpecial || !rules.weakStatuses.includes(strength.status)) return;
  if (strength.roots.some((r) => r.actionable)) return;
  const resource = GENERATED_BY.get(dmWuxing) ?? '';
  if (!resource || !state.favorableWuxing.includes(dmWuxing)) return;
  const visResourceCount = (['year', 'month', 'hour'] as PillarName[]).filter((p) => pillars[p].stemElement === resource).length;
  const hiddenResourceCount = PILLAR_ORDER.reduce((sum, pos) => {
    const p = pillars[pos];
    return sum + (p.branchElement === resource ? 1 : 0) + p.hiddenStems.filter((h) => stemElementOf(h.stem) === resource).length;
  }, 0);
  if (visResourceCount < 2 || hiddenResourceCount < 3) return;
  state.favorableWuxing = prioritizeElement(state.favorableWuxing, dmWuxing);
  state.trace.push('印星已偏旺而日主无根（母慈灭子/水多木漂），先借比劫通根承印，不可再过度增印');
  recordLayer(state, '病药护根');
}
