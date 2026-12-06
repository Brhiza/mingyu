import { pillarPositions as PILLAR_ORDER, pillarLabels as PILLAR_LABELS } from './pillar-labels';
import tables from './data/useful-god-tables.json';
import rules from './data/useful-conditions.json';
import { JIN_SHEN_USEFUL_RULE } from './special-patterns';
import baseRuleDefinitions from './data/useful-god-rules.json';
import { fillTemplate } from '../shared/declarative';
import { KE_BY_MAP, KE_MAP, SHENG_BY_MAP, SHENG_MAP, WUXING } from '../ganzhi-foundation';
import { buildTransformationUsefulSpec, resolveNeutralSeasonalAssist } from './useful-baseline';
import type { BaziPillar, PillarName } from './pillars';
import { collectTraditionalRoots, type buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildTransformation } from './transformation';
import type { buildPatternEvidence } from './pattern-evidence';
import type { buildClimateCandidates } from './climate';
import type { resolveClimate } from './climate-decision';
import { stemElementOf } from './natal-facts';
import {
  buildUsefulGodTradeoffAnalysis,
  strengthBias,
  type MediationPath,
  type UsefulGodTradeoffAnalysis,
} from './useful-god-tradeoff';

export type { MediationPath, UsefulGodTradeoffAnalysis } from './useful-god-tradeoff';
export { formatUsefulGod } from './useful-god-format';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;
type PatternOverview = ReturnType<typeof summarizePattern>;
type Transformation = ReturnType<typeof buildTransformation>;
type PatternEvidence = ReturnType<typeof buildPatternEvidence>;
type Climate = ReturnType<typeof buildClimateCandidates>;
type ClimateDecision = ReturnType<typeof resolveClimate>;

const GENERATES: Record<string, string> = SHENG_MAP;
const CONTROLS: Record<string, string> = KE_MAP;
const GENERATED_BY: ReadonlyMap<string, string> = new Map(Object.entries(SHENG_BY_MAP));
const CONTROLLED_BY: ReadonlyMap<string, string> = new Map(Object.entries(KE_BY_MAP));

const seasonalRule = (branch: string) => rules.neutralSeasons.find(({ branches }) => branches.includes(branch));
const unique = <T>(values: readonly T[]) => [...new Set(values)];

const RESOURCE_TEN_GODS = new Set(tables.RESOURCE_TEN_GODS);
const OUTPUT_TEN_GODS = new Set(tables.OUTPUT_TEN_GODS);

export interface RuleMetadata {
  id: string;
  label: string;
  description: string;
}

type WuxingBundle = keyof typeof tables.bundles;

interface BaseUsefulGodRule extends RuleMetadata {
  patterns?: string[];
  strengths?: string[];
  favorable: WuxingBundle;
  unfavorable: WuxingBundle;
  trace: string;
  primaryReason: string;
}

const baseRules = baseRuleDefinitions as BaseUsefulGodRule[];
const rulesByPattern = new Map(baseRules.flatMap((rule) => (rule.patterns ?? []).map((pattern) => [pattern, rule])));
const rulesByStrength = new Map(baseRules.flatMap((rule) => (rule.strengths ?? []).map((strength) => [strength, rule])));

const TRANSFORMATION_USEFUL_RULE: RuleMetadata = rules.TRANSFORMATION_USEFUL_RULE;

const THERAPEUTIC_PRIORITY_RULE: RuleMetadata = rules.THERAPEUTIC_PRIORITY_RULE;

const STRENGTH_HINT_RULES: Array<RuleMetadata & { strengths: string[]; hint: string }> = rules.STRENGTH_HINT_RULES;

const RULE_CATALOG: Record<string, RuleMetadata> = Object.fromEntries(
  [...baseRules, TRANSFORMATION_USEFUL_RULE, THERAPEUTIC_PRIORITY_RULE, ...STRENGTH_HINT_RULES].map((rule) => [
    rule.id,
    { id: rule.id, label: rule.label, description: rule.description },
  ]),
);

export interface UsefulGodPlacementItem {
  pillar: PillarName;
  branch?: string;
  stem: string;
  tenGod: string;
  status: '喜用五行透出' | '喜用五行藏支' | '忌神五行透出' | '忌神五行藏支' | '忌神干透出' | '忌神干藏支' | '喜忌冲突' | '中性';
  evidence: string;
}

export interface UsefulGodPlacementProfile {
  items: UsefulGodPlacementItem[];
  favorableCount: number;
  unfavorableCount: number;
  summary: string;
}

export interface UsefulGodDecisionEvidence {
  base: { favorable: string[]; unfavorable: string[]; ruleId?: string };
  climateCandidates: Array<{
    ruleId: string;
    mode: string;
    status: string;
    requestedOrder: string[];
    missingInputs: string[];
    adopted: boolean;
  }>;
  climateReferenceOrder?: string[];
  climateAppliedRuleIds?: string[];
  conditionalFavorableStems?: string[];
  conditionalUnfavorableStems?: string[];
  conditionalFavorableWuxing?: string[];
  patternBreakerRestrictions?: Array<{
    label: string;
    repairStatus: string;
    stems: Array<{ position: PillarName; stem: string; tenGod: string }>;
  }>;
  balanceAdjustment?: { reason: string; favorableOrder: string[] };
  transformation?: { element: string; basis: string; conditions: string[] };
  appliedLayers: string[];
  conflicts: string[];
}

export interface UsefulGodResult {
  favorable: string[];
  unfavorable: string[];
  primaryFavorable: string[];
  secondaryFavorable: string[];
  primaryUnfavorable: string[];
  secondaryUnfavorable: string[];
  useful: string;
  avoid: string;
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  primaryFavorableWuxing: string;
  secondaryFavorableWuxing: string[];
  primaryUnfavorableWuxing: string;
  secondaryUnfavorableWuxing: string[];
  primaryUseful: string;
  primaryAvoid: string;
  incrementStatus: '已判定' | '部分判定';
  conditionalFavorableStems?: string[];
  conditionalUnfavorableStems?: string[];
  conditionalFavorableWuxing?: string[];
  decisionEvidence: UsefulGodDecisionEvidence;
  strategyTrace: string[];
  primaryReason: string;
  matchedRules: RuleMetadata[];
  placement: UsefulGodPlacementProfile;
  tradeoffAnalysis?: UsefulGodTradeoffAnalysis;
}

interface DecisionState {
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  trace: string[];
  primaryReason: string;
  matchedRuleIds: string[];
  decisionEvidence: UsefulGodDecisionEvidence;
}

function elementsFor(companion: string) {
  return { companion, output: GENERATES[companion], wealth: CONTROLS[companion],
    officer: CONTROLLED_BY.get(companion) ?? '', resource: GENERATED_BY.get(companion) ?? '' };
}
type ElementRole = keyof ReturnType<typeof elementsFor>;
const roles = Object.keys(tables.families) as ElementRole[];
const bundle = (elements: ReturnType<typeof elementsFor>, order: readonly string[]) =>
  order.map((role) => elements[role as ElementRole]).filter(Boolean);

function resolveRuleMetadataList(ruleIds: string[], climateCandidates: Climate['candidates']): RuleMetadata[] {
  const climateMap = new Map(
    climateCandidates.map((c) => [c.id, { id: c.id, label: c.label, description: c.hint }]),
  );
  return ruleIds
    .map((id) => RULE_CATALOG[id] ?? climateMap.get(id))
    .filter((item): item is RuleMetadata => Boolean(item))
    .map((item) => ({ ...item }));
}

function recordLayer(state: DecisionState, layer: string) {
  if (!state.decisionEvidence.appliedLayers.includes(layer)) state.decisionEvidence.appliedLayers.push(layer);
}

function prioritizeElement(elements: string[], element: string) {
  return [element, ...elements.filter((value) => value !== element)];
}

function restrictStems(state: DecisionState, stems: string[]) {
  const evidence = state.decisionEvidence;
  evidence.conditionalFavorableStems = (evidence.conditionalFavorableStems ?? []).filter((stem) => !stems.includes(stem));
  evidence.conditionalUnfavorableStems = unique([...(evidence.conditionalUnfavorableStems ?? []), ...stems]);
}

function applySpecialStrongOutputConditions(
  state: DecisionState,
  patternOverview: PatternOverview,
  patternEvidence: PatternEvidence,
  dmWuxing: string,
): void {
  if (patternOverview.source === '普通月令取格候选' || patternOverview.pattern !== '专旺格') return;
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

function applyResourceProtection(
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

function applyPatternBreakerRestrictions(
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

/** 登记四柱透干与藏干的喜忌归属落位；不超出盘面事实推断力量强弱。 */
export function analyzeUsefulGodPlacement(
  pillars: Pillars,
  favorableWuxing: string[],
  unfavorableWuxing: string[],
  unfavorableStems: readonly string[] = [],
): UsefulGodPlacementProfile {
  const items: UsefulGodPlacementItem[] = [];
  const classify = (stem: string, element: string, location: '透出' | '藏支'): UsefulGodPlacementItem['status'] => {
    if (unfavorableStems.includes(stem)) return location === '透出' ? '忌神干透出' : '忌神干藏支';
    const isFav = element !== '' && favorableWuxing.includes(element);
    const isUnfav = element !== '' && unfavorableWuxing.includes(element);
    if (isFav && isUnfav) return '喜忌冲突';
    if (isFav) return location === '透出' ? '喜用五行透出' : '喜用五行藏支';
    if (isUnfav) return location === '透出' ? '忌神五行透出' : '忌神五行藏支';
    return '中性';
  };

  for (const pillarName of PILLAR_ORDER) {
    const pillar = pillars[pillarName];
    items.push({
      pillar: pillarName,
      stem: pillar.gan,
      tenGod: pillar.tenGod,
      status: classify(pillar.gan, pillar.stemElement, '透出'),
      evidence: `${pillar.gan}透于${pillarName}`,
    });
    for (const hidden of pillar.hiddenStems) {
      items.push({
        pillar: pillarName,
        branch: pillar.zhi,
        stem: hidden.stem,
        tenGod: hidden.tenGod,
        status: classify(hidden.stem, stemElementOf(hidden.stem), '藏支'),
        evidence: `${hidden.stem}藏于${pillar.zhi}`,
      });
    }
  }

  const favorableCount = items.filter((i) => i.status.startsWith('喜用')).length;
  const unfavorableCount = items.filter((i) => i.status.startsWith('忌神')).length;
  return { items, favorableCount, unfavorableCount, summary: '用神落点分析' };
}

function finalizeUsefulGod(
  state: DecisionState,
  pillars: Pillars,
  dmWuxing: string,
  climateCandidates: Climate['candidates'],
  tradeoffAnalysis?: UsefulGodTradeoffAnalysis,
): UsefulGodResult {
  const elements = elementsFor(dmWuxing);
  const godsByElement = Object.fromEntries(roles.map((role) => [elements[role], tables.families[role].gods]));
  const labelFor = (element: string) => {
    const role = roles.find((candidate) => elements[candidate] === element);
    return role ? tables.families[role].label : '待定';
  };
  const godsFor = (elements: string[]) => elements.flatMap((element) => godsByElement[element] || []);
  const restricted = new Set((state.decisionEvidence.patternBreakerRestrictions ?? [])
    .flatMap(({ stems }) => stems.map(({ tenGod }) => tenGod)));
  const favor = (elements: string[]) => godsFor(elements).filter((god) => !restricted.has(god));
  const { favorableWuxing, unfavorableWuxing, decisionEvidence } = state;
  const [primaryFavorableWuxing = '', ...secondaryFavorableWuxing] = favorableWuxing;
  const [primaryUnfavorableWuxing = '', ...secondaryUnfavorableWuxing] = unfavorableWuxing;
  const incrementStatus = new Set([...favorableWuxing, ...unfavorableWuxing]).size === WUXING.length ? '已判定' : '部分判定';
  const primaryFavorable = primaryFavorableWuxing ? favor([primaryFavorableWuxing]) : [];
  const primaryUnfavorable = primaryUnfavorableWuxing ? godsFor([primaryUnfavorableWuxing]) : [];
  const conditionalKeys = ['conditionalFavorableStems', 'conditionalUnfavorableStems', 'conditionalFavorableWuxing'] as const;
  const conditionals = Object.fromEntries(conditionalKeys.flatMap((key) =>
    decisionEvidence[key] === undefined ? [] : [[key, decisionEvidence[key]]]));

  const useful = primaryFavorableWuxing
    ? primaryFavorable.length === 1 ? primaryFavorable[0] : labelFor(primaryFavorableWuxing)
    : '流通护格';
  const avoid = primaryUnfavorableWuxing
    ? labelFor(primaryUnfavorableWuxing)
    : '过偏破衡';

  return {
    favorable: favor(favorableWuxing),
    unfavorable: unique([...godsFor(unfavorableWuxing), ...restricted]),
    primaryFavorable, secondaryFavorable: favor(secondaryFavorableWuxing),
    primaryUnfavorable, secondaryUnfavorable: unique([
      ...godsFor(secondaryUnfavorableWuxing), ...[...restricted].filter((god) => !primaryUnfavorable.includes(god)),
    ]),
    useful, avoid, favorableWuxing, unfavorableWuxing,
    primaryFavorableWuxing, secondaryFavorableWuxing, primaryUnfavorableWuxing, secondaryUnfavorableWuxing,
    primaryUseful: useful, primaryAvoid: avoid, incrementStatus,
    ...conditionals, decisionEvidence,
    strategyTrace: state.trace,
    primaryReason: state.primaryReason,
    matchedRules: resolveRuleMetadataList(state.matchedRuleIds, climateCandidates),
    placement: analyzeUsefulGodPlacement(pillars, favorableWuxing, unfavorableWuxing, decisionEvidence.conditionalUnfavorableStems),
    ...(tradeoffAnalysis ? { tradeoffAnalysis } : {}),
  };
}

/**
 * 印重身强（土重埋金/母慈灭子）与身强重枭夺食时，官杀生印/生枭反成助病元凶，
 * 须从喜用中剔除官杀，优先保留财星制印/制枭与食伤泄秀。
 */
function applyHeavySealAndXiaoExclusion(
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
  const isHeavyXiaoDuoShi = (visXiaoCount >= 2 || (visXiaoCount >= 1 && monthPrincipalGod === '偏印')) && visFoodCount >= 1 && visWealthCount === 0;

  if (!isHeavySeal && !isHeavyXiaoDuoShi) return;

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
    : `印重成病忌官杀生印:移除${officer}`;

  state.favorableWuxing = nextFav;
  state.unfavorableWuxing = nextUnfav;
  state.trace.push(reasonTag);
  recordLayer(state, '病药');
}

function startDecision(ruleId: string, primaryReason: string, favorable: readonly string[],
  unfavorable: readonly string[], trace: string[]): DecisionState {
  return {
    favorableWuxing: [...favorable], unfavorableWuxing: [...unfavorable], trace, primaryReason,
    matchedRuleIds: [ruleId],
    decisionEvidence: {
      base: { favorable: [...favorable], unfavorable: [...unfavorable], ruleId },
      climateCandidates: [], appliedLayers: [primaryReason], conflicts: [],
    },
  };
}

export interface UsefulGodInput {
  pillars: Pillars;
  strength: Strength;
  patternOverview: PatternOverview;
  patternEvidence: PatternEvidence;
  transformation: Transformation;
  climate: Climate;
  climateDecision: ClimateDecision;
  monthCommander: { stem: string };
}

/** 综合扶抑、特殊格、化神、调候、司权、病药、护印与破格限制，裁定最终用神与落位。 */
export function determineUsefulGod(input: UsefulGodInput): UsefulGodResult {
  const { pillars, strength, patternOverview, patternEvidence, transformation, climate, climateDecision, monthCommander } = input;
  const dmWuxing = pillars.day.stemElement;
  const monthBranch = pillars.month.zhi;
  const isSpecial = patternOverview.source !== '普通月令取格候选' && patternOverview.source !== '外格优先条件模型';

  if (patternOverview.source === '五合化气条件模型' && transformation?.status === '成化') {
    const spec = buildTransformationUsefulSpec(transformation, monthBranch);
    const transformState = startDecision(
      TRANSFORMATION_USEFUL_RULE.id,
      spec.rule,
      spec.favorable,
      spec.unfavorable,
      [spec.decisionBasis, ...spec.decisionConditions],
    );
    transformState.decisionEvidence.transformation = {
      element: spec.element,
      basis: spec.decisionBasis,
      conditions: spec.decisionConditions,
    };
    return finalizeUsefulGod(
      transformState,
      pillars,
      dmWuxing,
      climate.candidates,
      buildUsefulGodTradeoffAnalysis(input, transformState.decisionEvidence.base, dmWuxing, elementsFor(dmWuxing), true),
    );
  }

  if (patternOverview.source === '外格优先条件模型' && patternOverview.pattern === '金神格') {
    const { id: ruleId, reason, favorable, unfavorable, basis } = JIN_SHEN_USEFUL_RULE;
    const state = startDecision(ruleId, reason, favorable, unfavorable, [basis]);
    return finalizeUsefulGod(state, pillars, dmWuxing, climate.candidates);
  }

  const matchedRule = isSpecial
    ? rulesByPattern.get(patternOverview.pattern)
    : rulesByStrength.get(strength.status);
  if (!matchedRule) {
    throw new Error(isSpecial ? `特殊格局缺少取用规则：${patternOverview.pattern}` : `旺衰状态缺少取用规则：${strength.status}`);
  }

  const elements = elementsFor(dmWuxing);
  let baseFavorable = bundle(elements, tables.bundles[matchedRule.favorable]);
  let baseUnfavorable = bundle(elements, tables.bundles[matchedRule.unfavorable]);
  let initialPrimaryReason = matchedRule.primaryReason;
  let neutralTrace = '';

  if (!isSpecial && strength.status === '中和') {
    const season = seasonalRule(monthBranch);
    const bias = strengthBias(strength);
    const climateRef = climateDecision.referenceOrder[0];
    if (climateRef || season) {
      const { aux } = resolveNeutralSeasonalAssist(monthBranch, elements, bias);
      const balancingAvoid = bias < 0 ? elements.officer : elements.companion;
      const element = climateRef || season!.favorable;
      baseFavorable = unique([element, aux]);
      const avoid = season ? [season.unfavorable, ...(!climateRef ? [balancingAvoid] : [])] : [balancingAvoid];
      baseUnfavorable = avoid.filter((el) => !baseFavorable.includes(el));
      initialPrimaryReason = '中和调候';
      neutralTrace = fillTemplate(tables.neutralClimateTrace[climateRef ? 'reference' : 'season'], {
        bias: bias > 0 ? '偏生扶' : bias < 0 ? '偏克泄' : '均衡', element, aux,
        season: season?.name ?? '', action: season?.action ?? '',
      });
    } else {
      const rule = tables.neutralBalance[bias > 0 ? 'positive' : bias < 0 ? 'negative' : 'even'];
      baseFavorable = rule.favorable.map((role) => elements[role as ElementRole]);
      baseUnfavorable = rule.unfavorable.map((role) => elements[role as ElementRole]);
      initialPrimaryReason = '中和流通';
      neutralTrace = fillTemplate(rule.trace, elements);
    }
  }

  const ordinaryTrace = isSpecial
    ? []
    : [`普通格局:${patternOverview.pattern}，喜忌先按${strength.status}基线裁定，再综合调候、司权与格局救应`];

  const state = startDecision(matchedRule.id, initialPrimaryReason,
    baseFavorable, baseUnfavorable, [...ordinaryTrace, matchedRule.trace, ...(neutralTrace ? [neutralTrace] : [])]);
  applySpecialStrongOutputConditions(state, patternOverview, patternEvidence, dmWuxing);

  const conflictSet = new Set(climateDecision.conflicts);
  const appliedSet = new Set(climateDecision.applied);
  const climateEvidence = climate.candidates.map((c) => ({
    ruleId: c.id,
    mode: c.mode,
    status: conflictSet.has(c.id) ? '冲突' : c.status,
    requestedOrder: [...new Set([...c.favorableOrder, c.usefulElement].filter(Boolean))],
    missingInputs: c.missingInputs,
    adopted: appliedSet.has(c.id),
  }));

  const appliedCandidates = climate.candidates.filter((c) => appliedSet.has(c.id));
  const evidence = state.decisionEvidence;
  if (appliedCandidates.length) {
    const conditional = appliedCandidates.some((c) => c.mode === 'conditional');
    recordLayer(state, conditional ? '调候' : '调候参考');
    if (conditional) {
      const role = (appliedCandidates[0].effects as Array<{ role?: string }> | undefined)?.[0]?.role ?? '';
      if (/制化|裁|通关/u.test(role)) state.primaryReason = '制化';
      else if (/调候|暖|润|燥/u.test(role)) state.primaryReason = '调候';
    }
  }
  if (climateDecision.referenceOrder.length) {
    evidence.climateReferenceOrder = [...climateDecision.referenceOrder];
    state.trace.push(`调候参考:${climateDecision.referenceOrder.join(' -> ')}`);
  }
  if (climateDecision.conflicts.length) {
    const conflict = `同权限调候候选冲突:${climateDecision.conflicts.join('、')}`;
    state.trace.push(conflict);
    evidence.conflicts.push(conflict);
  }
  if (climateDecision.applied.length) {
    evidence.climateAppliedRuleIds = [...climateDecision.applied];
    state.favorableWuxing = [...climateDecision.favorable];
    state.unfavorableWuxing = [...climateDecision.unfavorable];
  }
  evidence.conditionalFavorableStems = climateDecision.conditionalFavorableStems.length
    ? unique([...(evidence.conditionalFavorableStems ?? []), ...climateDecision.conditionalFavorableStems])
      .filter((stem) => !evidence.conditionalUnfavorableStems?.includes(stem))
    : evidence.conditionalFavorableStems;
  evidence.conditionalUnfavorableStems = climateDecision.conditionalUnfavorableStems.length
    ? unique([...(evidence.conditionalUnfavorableStems ?? []), ...climateDecision.conditionalUnfavorableStems])
    : evidence.conditionalUnfavorableStems;
  evidence.conditionalFavorableWuxing = climateDecision.conditionalFavorableElements.length
    ? unique([...(evidence.conditionalFavorableWuxing ?? []), ...climateDecision.conditionalFavorableElements])
    : evidence.conditionalFavorableWuxing;
  evidence.climateCandidates = climateEvidence;
  const primarySatisfied = climate.candidates.find((c) => c.status === '满足');
  const climateRuleIds = appliedSet.size ? [...appliedSet] : primarySatisfied ? [primarySatisfied.id] : [];
  state.matchedRuleIds = unique([...state.matchedRuleIds, ...climateRuleIds]);

  const commander = isSpecial ? '' : stemElementOf(monthCommander.stem);
  const seasonalTaboo = seasonalRule(monthBranch)?.unfavorable;
  if (commander && state.favorableWuxing.includes(commander) && !(state.primaryReason === '中和调候' && commander === seasonalTaboo)) {
    state.favorableWuxing = prioritizeElement(state.favorableWuxing, commander);
    state.trace.push(`司令排序:${commander}`);
    if (state.primaryReason !== '调候' && state.primaryReason !== '中和调候') state.primaryReason = '司令';
    recordLayer(state, '司令');
  }

  const output = GENERATES[dmWuxing];
  if (!isSpecial && dmWuxing === '土' && rules.earthMonths.includes(monthBranch)
    && rules.strongStatuses.includes(strength.status) && state.favorableWuxing.includes(output)) {
    state.favorableWuxing = prioritizeElement(state.favorableWuxing, output);
    state.trace.push(`病药优先:${output}`);
    state.primaryReason = '病药';
    state.matchedRuleIds = unique([...state.matchedRuleIds, THERAPEUTIC_PRIORITY_RULE.id]);
    recordLayer(state, '病药');
  }

  applyResourceProtection(state, pillars, strength.status, isSpecial, dmWuxing);
  applyHeavySealAndXiaoExclusion(state, pillars, strength.status, isSpecial, dmWuxing);
  applyPatternBreakerRestrictions(state, isSpecial, patternEvidence);

  const hintClimate = !isSpecial ? climate.candidates.find((c) => c.status === '满足') : undefined;
  const hintStrength = !isSpecial && !hintClimate
    ? STRENGTH_HINT_RULES.find((r) => r.strengths.includes(strength.status))
    : undefined;
  const hintText = hintClimate?.hint ?? hintStrength?.hint ?? '';
  const hintRuleId = hintClimate?.id ?? hintStrength?.id ?? '';

  const restrictedStems = new Set(
    (state.decisionEvidence.patternBreakerRestrictions ?? []).flatMap((b) => b.stems.map((s) => s.stem)),
  );
  const hintRecStems = hintClimate
    ? [
        ...new Set([
          ...hintClimate.recommendationStems,
          ...((hintClimate.effects as Array<{ stem: string }> | undefined)?.map((e) => e.stem) ?? []),
        ]),
      ]
    : [];
  const hintBlocked = hintRecStems.some((stem) => restrictedStems.has(stem));

  if (hintBlocked && hintRuleId) {
    state.matchedRuleIds = state.matchedRuleIds.filter((id) => id !== hintRuleId);
  } else if (hintRuleId && !state.matchedRuleIds.includes(hintRuleId)) {
    state.matchedRuleIds.push(hintRuleId);
  }

  const tradeoffAnalysis = buildUsefulGodTradeoffAnalysis(
    input,
    state.decisionEvidence.base,
    dmWuxing,
    elementsFor(dmWuxing),
    isSpecial,
  );
  if (hintText && !hintBlocked) state.trace.push(`病药提示:${hintText}`);
  state.trace.push(`最终取用:${state.favorableWuxing.join(' -> ')}`);
  return finalizeUsefulGod(state, pillars, dmWuxing, climate.candidates, tradeoffAnalysis);
}
