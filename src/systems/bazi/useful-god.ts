import tables from './data/useful-god-tables.json';
import rules from './data/useful-conditions.json';
import { JIN_SHEN_USEFUL_RULE } from './special-patterns';
import { HEAVENLY_STEMS, SHENG_MAP } from '../ganzhi-foundation';
import { buildTransformationUsefulSpec } from './useful-baseline';
import { stemElementOf } from './natal-facts';
import { applyDryEarthFireVeto, applyHeavySealAndXiaoExclusion, applyOverabundantSealRootlessGuard, applyPatternBreakerRestrictions, applyResourceProtection, applySpecialStrongOutputConditions, prioritizeElement, recordLayer } from './useful-god-guards';
import { buildUsefulGodTradeoffAnalysis } from './useful-god-tradeoff';
import { applyNeutralBalanceRule, bundle, elemPresentInPillars, elementsFor, rulesByPattern, rulesByStrength, seasonalRule, STRENGTH_HINT_RULES, THERAPEUTIC_PRIORITY_RULE, TRANSFORMATION_USEFUL_RULE } from './useful-god-catalog';
import { finalizeUsefulGod, startDecision, type UsefulGodInput, type UsefulGodResult } from './useful-god-decision';

export type { RuleMetadata } from './useful-god-catalog';
export type { MediationPath, UsefulGodTradeoffAnalysis } from './useful-god-tradeoff';
export type { StorehouseEntry, StorehouseProfile, UsefulGodClarityProfile, UsefulGodPlacementItem, UsefulGodPlacementProfile } from './useful-god-analysis';
export { analyzeUsefulGodPlacement } from './useful-god-analysis';
export { formatUsefulGod } from './useful-god-format';

const GENERATES: Record<string, string> = SHENG_MAP;
const unique = <T>(values: readonly T[]) => [...new Set(values)];

export type { UsefulGodDecisionEvidence, UsefulGodInput, UsefulGodResult } from './useful-god-decision';

/** 综合扶抑、特殊格、化神、调候、司权、病药、护印与破格限制，裁定最终用神与落位。 */
export function determineUsefulGod(input: UsefulGodInput): UsefulGodResult {
  const { pillars, strength, patternOverview, patternEvidence, transformation, climate, climateDecision, monthCommander } = input;
  const dmWuxing = pillars.day.stemElement;
  const monthBranch = pillars.month.zhi;
  const isSpecial = patternOverview.source !== '普通月令取格候选' && patternOverview.source !== '外格优先条件模型';

  if (patternOverview.source === '五合化气条件模型' && transformation?.status === '成化') {
    const spec = buildTransformationUsefulSpec(transformation, monthBranch);
    const transformState = startDecision(
      TRANSFORMATION_USEFUL_RULE.id, spec.rule, spec.favorable, spec.unfavorable, [spec.decisionBasis, ...spec.decisionConditions],
    );
    transformState.decisionEvidence.transformation = {
      element: spec.element, basis: spec.decisionBasis, conditions: spec.decisionConditions,
    };
    return finalizeUsefulGod(
      transformState, pillars, dmWuxing, climate.candidates,
      buildUsefulGodTradeoffAnalysis(input, transformState.decisionEvidence.base, dmWuxing, elementsFor(dmWuxing), true),
      strength, monthCommander.stem, patternEvidence, true,
    );
  }

  if (patternOverview.source === '外格优先条件模型' && patternOverview.pattern === '金神格') {
    const { id: ruleId, reason, favorable, unfavorable, basis } = JIN_SHEN_USEFUL_RULE;
    const state = startDecision(ruleId, reason, favorable, unfavorable, [basis]);
    return finalizeUsefulGod(state, pillars, dmWuxing, climate.candidates, undefined, strength, monthCommander.stem, patternEvidence, true);
  }

  const matchedRule = isSpecial ? rulesByPattern.get(patternOverview.pattern) : rulesByStrength.get(strength.status);
  if (!matchedRule) {
    throw new Error(isSpecial ? `特殊格局缺少取用规则：${patternOverview.pattern}` : `旺衰状态缺少取用规则：${strength.status}`);
  }

  const elements = elementsFor(dmWuxing);
  let baseFavorable = bundle(elements, tables.bundles[matchedRule.favorable]);
  let baseUnfavorable = bundle(elements, tables.bundles[matchedRule.unfavorable]);
  let initialPrimaryReason = matchedRule.primaryReason;
  let neutralTrace = '';

  if (!isSpecial && strength.status === '中和') {
    ({ favorable: baseFavorable, unfavorable: baseUnfavorable, primaryReason: initialPrimaryReason, neutralTrace } =
      applyNeutralBalanceRule(pillars, strength, patternOverview, climate, climateDecision, elements));
  }

  const ordinaryTrace = isSpecial
    ? []
    : [`普通格局:${patternOverview.pattern}，喜忌先按${strength.status}基线裁定，再综合调候、司权与格局救应`];
  const state = startDecision(matchedRule.id, initialPrimaryReason, baseFavorable, baseUnfavorable,
    [...ordinaryTrace, matchedRule.trace, ...(neutralTrace ? [neutralTrace] : [])]);
  if (patternOverview.pattern === '曲直格' && state.favorableWuxing.includes('火') && '亥子丑'.includes(monthBranch)) {
    state.favorableWuxing = prioritizeElement(state.favorableWuxing, '火');
    state.trace.push('冬月曲直优先以火调候泄秀');
  }
  applySpecialStrongOutputConditions(state, patternOverview, patternEvidence, dmWuxing);

  const conflictSet = new Set(climateDecision.conflicts);
  const appliedSet = new Set(climateDecision.applied);
  const evidence = state.decisionEvidence;
  const appliedCandidates = climate.candidates.filter((c) => appliedSet.has(c.id));
  if (appliedCandidates.length) {
    const conditional = appliedCandidates.some((c) => c.mode === 'conditional');
    recordLayer(state, conditional ? '调候' : '调候参考');
    if (conditional) {
      const roles = appliedCandidates
        .flatMap((c) => (c.effects as Array<{ role?: string }> | undefined) ?? [])
        .map((e) => e.role ?? '')
        .join(' ');
      if (/制化|裁|通关/u.test(roles)) state.primaryReason = '制化';
      else if (/调候|暖|润|燥/u.test(roles)) state.primaryReason = '调候';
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
    if (appliedCandidates.some((c) => c.mode === 'conditional')) {
      const condFav = climateDecision.conditionalFavorableElements;
      const condWhole = condFav.filter((el) =>
        HEAVENLY_STEMS
          .filter((stem) => stemElementOf(stem) === el)
          .every((stem) => climateDecision.conditionalFavorableStems.includes(stem)));
      state.favorableWuxing = [...condWhole, ...state.favorableWuxing.filter((el) => !condWhole.includes(el))];
      state.unfavorableWuxing = state.unfavorableWuxing.filter((el) => !condFav.includes(el));
    } else {
      const selectedOrder = appliedCandidates.length
        ? unique([...appliedCandidates[0]!.favorableOrder, appliedCandidates[0]!.usefulElement])
        : climateDecision.referenceOrder;
      const compatible = selectedOrder.filter((el) => state.favorableWuxing.includes(el));
      if (compatible.length) state.favorableWuxing = [...compatible, ...state.favorableWuxing.filter((el) => !compatible.includes(el))];
    }
  }
  if (!isSpecial && transformation?.status === '假化（合而不化偏化气）') {
    state.trace.push(`假化偏化气:${transformation.pattern}（${transformation.pending.join('；')}），正格扶抑与岁运引化并参`);
    evidence.transformation = {
      element: transformation.element, basis: transformation.verdictReason, conditions: transformation.pending,
    };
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
  evidence.climateCandidates = climate.candidates.map((c) => ({
    ruleId: c.id, mode: c.mode, status: conflictSet.has(c.id) ? '冲突' : c.status,
    requestedOrder: [...new Set([...c.favorableOrder, c.usefulElement].filter(Boolean))],
    missingInputs: c.missingInputs, adopted: appliedSet.has(c.id),
  }));
  const primarySatisfied = climate.candidates.find((c) => c.status === '满足');
  state.matchedRuleIds = unique([...state.matchedRuleIds, ...(appliedSet.size ? [...appliedSet] : primarySatisfied ? [primarySatisfied.id] : [])]);

  const commander = isSpecial ? '' : stemElementOf(monthCommander.stem);
  const seasonalTaboo = seasonalRule(monthBranch)?.unfavorable;
  const topFav = state.favorableWuxing[0];
  const keepClimateSealAheadOfCompanion = Boolean(
    commander === dmWuxing && topFav && topFav !== commander
    && topFav === climateDecision.referenceOrder[0] && !elemPresentInPillars(pillars, topFav),
  );
  if (commander && state.favorableWuxing.includes(commander) && state.primaryReason !== '调候' && state.primaryReason !== '制化' && !(state.primaryReason === '中和调候' && commander === seasonalTaboo) && !keepClimateSealAheadOfCompanion) {
    state.favorableWuxing = prioritizeElement(state.favorableWuxing, commander);
    state.trace.push(`司令排序:${commander}`);
    if (state.primaryReason !== '调候' && state.primaryReason !== '中和调候' && state.primaryReason !== '制化') state.primaryReason = '司令';
    recordLayer(state, '司令');
  }

  const output = GENERATES[dmWuxing];
  const firstUnfav = state.unfavorableWuxing[0];
  if (!isSpecial && dmWuxing === '土' && rules.earthMonths.includes(monthBranch)
    && rules.strongStatuses.includes(strength.status) && state.favorableWuxing.includes(output)) {
    state.favorableWuxing = prioritizeElement(state.favorableWuxing, output);
    if (Boolean(firstUnfav && elemPresentInPillars(pillars, firstUnfav))) {
      state.trace.push(`病药优先:${output}`);
      state.primaryReason = '病药';
      state.matchedRuleIds = unique([...state.matchedRuleIds, THERAPEUTIC_PRIORITY_RULE.id]);
      recordLayer(state, '病药');
    } else {
      state.trace.push(`顺泄土气:${output}`);
    }
  }

  applyResourceProtection(state, pillars, strength.status, isSpecial, dmWuxing);
  applyHeavySealAndXiaoExclusion(state, pillars, strength.status, isSpecial, dmWuxing);
  applyDryEarthFireVeto(state, pillars, strength, isSpecial, dmWuxing);
  applyOverabundantSealRootlessGuard(state, pillars, strength, isSpecial, dmWuxing);
  applyPatternBreakerRestrictions(state, isSpecial, patternEvidence);

  const hintClimate = !isSpecial ? climate.candidates.find((c) => c.status === '满足') : undefined;
  const hintStrength = !isSpecial && !hintClimate ? STRENGTH_HINT_RULES.find((r) => r.strengths.includes(strength.status)) : undefined;
  const hintText = hintClimate?.hint ?? hintStrength?.hint ?? '';
  const hintRuleId = hintClimate?.id ?? hintStrength?.id ?? '';
  const restrictedStems = new Set((state.decisionEvidence.patternBreakerRestrictions ?? []).flatMap((b) => b.stems.map((s) => s.stem)));
  const hintRecStems = hintClimate
    ? [...new Set([...hintClimate.recommendationStems, ...((hintClimate.effects as Array<{ stem: string }> | undefined)?.map((e) => e.stem) ?? [])])]
    : [];
  const hintBlocked = hintRecStems.some((stem) => restrictedStems.has(stem));

  if (hintBlocked && hintRuleId) state.matchedRuleIds = state.matchedRuleIds.filter((id) => id !== hintRuleId);
  else if (hintRuleId && !state.matchedRuleIds.includes(hintRuleId)) state.matchedRuleIds.push(hintRuleId);

  const tradeoffAnalysis = buildUsefulGodTradeoffAnalysis(
    input, { favorable: state.favorableWuxing, unfavorable: state.unfavorableWuxing }, dmWuxing, elements, isSpecial,
  );
  if (hintText && !hintBlocked) state.trace.push(`病药提示:${hintText}`);
  state.trace.push(`最终取用:${state.favorableWuxing.join(' -> ')}`);
  return finalizeUsefulGod(state, pillars, dmWuxing, climate.candidates, tradeoffAnalysis, strength, monthCommander.stem, patternEvidence, isSpecial);
}
