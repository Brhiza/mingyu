import tables from './data/useful-god-tables.json';
import { WUXING } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildTransformation } from './transformation';
import type { buildPatternEvidence } from './pattern-evidence';
import type { buildClimateCandidates } from './climate';
import type { resolveClimate } from './climate-decision';
import { type DecisionState } from './useful-god-guards';
import { type UsefulGodTradeoffAnalysis } from './useful-god-tradeoff';
import { analyzeUsefulGodPlacement, evaluateNatalStorehouses, evaluateUsefulGodClarity, pickPrimaryAvoidWuxing, type StorehouseProfile, type UsefulGodClarityProfile, type UsefulGodPlacementProfile, } from './useful-god-analysis';
import { elementsFor, resolveRuleMetadataList, roles, type RuleMetadata } from './useful-god-catalog';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;
type PatternOverview = ReturnType<typeof summarizePattern>;
type Transformation = ReturnType<typeof buildTransformation>;
type PatternEvidence = ReturnType<typeof buildPatternEvidence>;
type Climate = ReturnType<typeof buildClimateCandidates>;
type ClimateDecision = ReturnType<typeof resolveClimate>;

const unique = <T>(values: readonly T[]) => [...new Set(values)];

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
  clarityProfile?: UsefulGodClarityProfile;
  storehouseProfile?: StorehouseProfile;
  tradeoffAnalysis?: UsefulGodTradeoffAnalysis;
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

export function startDecision(
  ruleId: string,
  primaryReason: string,
  favorable: readonly string[],
  unfavorable: readonly string[],
  trace: string[],
): DecisionState {
  return {
    favorableWuxing: [...favorable],
    unfavorableWuxing: [...unfavorable],
    trace,
    primaryReason,
    matchedRuleIds: [ruleId],
    decisionEvidence: {
      base: { favorable: [...favorable], unfavorable: [...unfavorable], ruleId },
      climateCandidates: [],
      appliedLayers: [primaryReason],
      conflicts: [],
    },
  };
}

export function finalizeUsefulGod(
  state: DecisionState,
  pillars: Pillars,
  dmWuxing: string,
  climateCandidates: Climate['candidates'],
  tradeoffAnalysis: UsefulGodTradeoffAnalysis | undefined,
  strength: Strength,
  monthCommanderStem: string,
  patternEvidence: PatternEvidence,
  isSpecial: boolean,
): UsefulGodResult {
  const elements = elementsFor(dmWuxing);
  const godsByElement = Object.fromEntries(roles.map((role) => [elements[role], tables.families[role].gods]));
  const labelFor = (element: string) => {
    const role = roles.find((candidate) => elements[candidate] === element);
    return role ? tables.families[role].label : '待定';
  };
  const godsFor = (els: string[]) => els.flatMap((element) => godsByElement[element] || []);
  const restricted = new Set((state.decisionEvidence.patternBreakerRestrictions ?? [])
    .flatMap(({ stems }) => stems.map(({ tenGod }) => tenGod)));
  const favor = (els: string[]) => godsFor(els).filter((god) => !restricted.has(god));
  const { favorableWuxing, decisionEvidence } = state;
  const favSet = new Set(favorableWuxing);
  const unfavorableWuxing = state.unfavorableWuxing.filter((w) => !favSet.has(w));
  const primaryUnfavorableWuxing = pickPrimaryAvoidWuxing(pillars, strength, monthCommanderStem, unfavorableWuxing);
  const [primaryFavorableWuxing = '', ...secondaryFavorableWuxing] = favorableWuxing;
  const secondaryUnfavorableWuxing = unfavorableWuxing.filter((w) => w !== primaryUnfavorableWuxing);
  const incrementStatus = new Set([...favorableWuxing, ...unfavorableWuxing]).size === WUXING.length ? '已判定' : '部分判定';
  const primaryFavorable = primaryFavorableWuxing ? favor([primaryFavorableWuxing]) : [];
  const primaryUnfavorable = primaryUnfavorableWuxing ? godsFor([primaryUnfavorableWuxing]) : [];
  const conditionalKeys = ['conditionalFavorableStems', 'conditionalUnfavorableStems', 'conditionalFavorableWuxing'] as const;
  const conditionals = Object.fromEntries(conditionalKeys.flatMap((key) =>
    decisionEvidence[key] === undefined ? [] : [[key, decisionEvidence[key]]]));

  const useful = primaryFavorableWuxing
    ? primaryFavorable.length === 1 ? primaryFavorable[0] : labelFor(primaryFavorableWuxing)
    : '流通护格';
  const avoid = primaryUnfavorableWuxing ? labelFor(primaryUnfavorableWuxing) : '过偏破衡';

  const clarityProfile = evaluateUsefulGodClarity({
    pillars,
    strength,
    favorableWuxing,
    unfavorableWuxing,
    primaryFavorableWuxing,
    primaryUnfavorableWuxing,
    patternEvidence,
    monthCommanderStem,
    isSpecial,
  });
  const storehouseProfile = evaluateNatalStorehouses(pillars, strength, favorableWuxing, unfavorableWuxing);

  return {
    favorable: favor(favorableWuxing),
    unfavorable: unique([...godsFor(unfavorableWuxing), ...restricted]),
    primaryFavorable,
    secondaryFavorable: favor(secondaryFavorableWuxing),
    primaryUnfavorable,
    secondaryUnfavorable: unique([
      ...godsFor(secondaryUnfavorableWuxing), ...[...restricted].filter((god) => !primaryUnfavorable.includes(god)),
    ]),
    useful,
    avoid,
    favorableWuxing,
    unfavorableWuxing,
    primaryFavorableWuxing,
    secondaryFavorableWuxing,
    primaryUnfavorableWuxing,
    secondaryUnfavorableWuxing,
    primaryUseful: useful,
    primaryAvoid: avoid,
    incrementStatus,
    ...conditionals,
    decisionEvidence,
    strategyTrace: state.trace,
    primaryReason: state.primaryReason,
    matchedRules: resolveRuleMetadataList(state.matchedRuleIds, climateCandidates),
    placement: analyzeUsefulGodPlacement(pillars, favorableWuxing, unfavorableWuxing, decisionEvidence.conditionalUnfavorableStems),
    clarityProfile,
    ...(storehouseProfile ? { storehouseProfile } : {}),
    ...(tradeoffAnalysis ? { tradeoffAnalysis } : {}),
  };
}
