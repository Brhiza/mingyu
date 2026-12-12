import { pillarPositions as PILLAR_ORDER } from './pillar-labels';
import tables from './data/useful-god-tables.json';
import rules from './data/useful-conditions.json';
import baseRuleDefinitions from './data/useful-god-rules.json';
import { fillTemplate } from '../shared/declarative';
import { KE_BY_MAP, KE_MAP, SHENG_BY_MAP, SHENG_MAP } from '../ganzhi-foundation';
import { resolveNeutralSeasonalAssist } from './useful-baseline';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildClimateCandidates } from './climate';
import type { resolveClimate } from './climate-decision';
import { stemElementOf } from './natal-facts';
import { strengthBias } from './useful-god-tradeoff';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;
type PatternOverview = ReturnType<typeof summarizePattern>;
type Climate = ReturnType<typeof buildClimateCandidates>;
type ClimateDecision = ReturnType<typeof resolveClimate>;

export interface RuleMetadata {
  id: string;
  label: string;
  description: string;
}

type WuxingBundle = keyof typeof tables.bundles;

export interface BaseUsefulGodRule extends RuleMetadata {
  patterns?: string[];
  strengths?: string[];
  favorable: WuxingBundle;
  unfavorable: WuxingBundle;
  trace: string;
  primaryReason: string;
}

const GENERATES: Record<string, string> = SHENG_MAP;
const CONTROLS: Record<string, string> = KE_MAP;
const GENERATED_BY: ReadonlyMap<string, string> = new Map(Object.entries(SHENG_BY_MAP));
const CONTROLLED_BY: ReadonlyMap<string, string> = new Map(Object.entries(KE_BY_MAP));
const unique = <T>(values: readonly T[]) => [...new Set(values)];

export const baseRules = baseRuleDefinitions as BaseUsefulGodRule[];
export const rulesByPattern = new Map(baseRules.flatMap((rule) => (rule.patterns ?? []).map((pattern) => [pattern, rule])));
export const rulesByStrength = new Map(baseRules.flatMap((rule) => (rule.strengths ?? []).map((strength) => [strength, rule])));
export const TRANSFORMATION_USEFUL_RULE: RuleMetadata = rules.TRANSFORMATION_USEFUL_RULE;
export const THERAPEUTIC_PRIORITY_RULE: RuleMetadata = rules.THERAPEUTIC_PRIORITY_RULE;
export const STRENGTH_HINT_RULES: Array<RuleMetadata & { strengths: string[]; hint: string }> = rules.STRENGTH_HINT_RULES;

export const RULE_CATALOG: Record<string, RuleMetadata> = Object.fromEntries(
  [...baseRules, TRANSFORMATION_USEFUL_RULE, THERAPEUTIC_PRIORITY_RULE, ...STRENGTH_HINT_RULES].map((rule) => [
    rule.id,
    { id: rule.id, label: rule.label, description: rule.description },
  ]),
);

export const seasonalRule = (branch: string) => rules.neutralSeasons.find(({ branches }) => branches.includes(branch));

export type ElementRoles = ReturnType<typeof elementsFor>;
export type ElementRole = keyof ElementRoles;
export const roles = Object.keys(tables.families) as ElementRole[];

export function elementsFor(companion: string) {
  return {
    companion,
    output: GENERATES[companion],
    wealth: CONTROLS[companion],
    officer: CONTROLLED_BY.get(companion) ?? '',
    resource: GENERATED_BY.get(companion) ?? '',
  };
}

export function bundle(elements: ElementRoles, order: readonly string[]) {
  return order.map((role) => elements[role as ElementRole]).filter(Boolean);
}

export function resolveRuleMetadataList(ruleIds: string[], climateCandidates: Climate['candidates']): RuleMetadata[] {
  const climateMap = new Map(
    climateCandidates.map((c) => [c.id, { id: c.id, label: c.label, description: c.hint }]),
  );
  return ruleIds
    .map((id) => RULE_CATALOG[id] ?? climateMap.get(id))
    .filter((item): item is RuleMetadata => Boolean(item))
    .map((item) => ({ ...item }));
}

export function elemPresentInPillars(pillars: Pillars, el: string): boolean {
  return PILLAR_ORDER.some((pos) => {
    const p = pillars[pos];
    return p.stemElement === el || p.branchElement === el || p.hiddenStems.some((h) => stemElementOf(h.stem) === el);
  });
}

export function applyNeutralBalanceRule(
  pillars: Pillars,
  strength: Strength,
  patternOverview: PatternOverview,
  climate: Climate,
  climateDecision: ClimateDecision,
  elements: ElementRoles,
) {
  const monthBranch = pillars.month.zhi;
  const season = seasonalRule(monthBranch);
  const bias = strengthBias(strength);
  const climateRef = climateDecision.referenceOrder[0];
  if (!climateRef && !season) {
    const rule = tables.neutralBalance[bias > 0 ? 'positive' : bias < 0 ? 'negative' : 'even'];
    return {
      favorable: rule.favorable.map((role) => elements[role as ElementRole]),
      unfavorable: rule.unfavorable.map((role) => elements[role as ElementRole]),
      primaryReason: '中和流通',
      neutralTrace: fillTemplate(rule.trace, elements),
    };
  }
  const { aux } = resolveNeutralSeasonalAssist(monthBranch, elements, bias);
  const balancingAvoid = bias < 0 ? elements.officer : elements.companion;
  const element = climateRef || season!.favorable;
  const fallbackRoleFav = bias < 0 && element === aux ? [elements.companion] : [];
  const baseFavorable = unique([element, aux, ...fallbackRoleFav]);
  const avoid = season ? [season.unfavorable, ...(!climateRef ? [balancingAvoid] : [])] : [balancingAvoid];
  const sealGeneratesCompanion = element === elements.resource && !baseFavorable.includes(elements.companion);
  const filteredAvoid = avoid.filter((el) => !baseFavorable.includes(el) && !(sealGeneratesCompanion && el === elements.companion));
  const isWealthPattern = patternOverview.pattern.includes('正财') || patternOverview.pattern.includes('偏财');
  const climateWantedSet = new Set([
    ...climateDecision.referenceOrder,
    ...climate.candidates.flatMap((c) => [...c.favorableOrder, c.usefulElement].filter(Boolean)),
  ]);
  const preferWealthOverDesiredOutput = isWealthPattern && bias < 0
    && (climateWantedSet.has(elements.output) || !elemPresentInPillars(pillars, elements.output));
  const fallbackAvoidOrder = isWealthPattern
    ? preferWealthOverDesiredOutput
      ? [balancingAvoid, season?.unfavorable, elements.officer, elements.wealth, elements.companion, elements.resource, elements.output]
      : [balancingAvoid, season?.unfavorable, elements.officer, elements.output, elements.companion, elements.resource, elements.wealth]
    : [balancingAvoid, season?.unfavorable, elements.officer, elements.wealth, elements.output, elements.companion];
  const baseUnfavorable = filteredAvoid.length
    ? filteredAvoid
    : fallbackAvoidOrder
        .filter((el): el is string => Boolean(el))
        .filter((el) => !baseFavorable.includes(el) && !(sealGeneratesCompanion && el === elements.companion))
        .slice(0, 1);
  return {
    favorable: baseFavorable,
    unfavorable: baseUnfavorable,
    primaryReason: '中和调候',
    neutralTrace: fillTemplate(tables.neutralClimateTrace[climateRef ? 'reference' : 'season'], {
      bias: bias > 0 ? '偏生扶' : bias < 0 ? '偏克泄' : '均衡',
      element,
      aux,
      season: season?.name ?? '',
      action: season?.action ?? '',
    }),
  };
}
