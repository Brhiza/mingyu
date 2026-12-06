import { pillarPositions as PILLAR_ORDER, pillarLabels as PILLAR_LABELS } from './pillar-labels';
import tables from './data/useful-god-tables.json';
import rules from './data/useful-conditions.json';
import mediationDefinitions from './data/mediation-rules.json';
import { matchRules, fillTemplate } from '../shared/declarative';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildPatternEvidence } from './pattern-evidence';
import type { buildClimateCandidates } from './climate';
import type { resolveClimate } from './climate-decision';

type Pillars = Record<PillarName, BaziPillar>;
type Strength = ReturnType<typeof buildDayMasterStrength>;
type PatternOverview = ReturnType<typeof summarizePattern>;
type PatternEvidence = ReturnType<typeof buildPatternEvidence>;
type Climate = ReturnType<typeof buildClimateCandidates>;
type ClimateDecision = ReturnType<typeof resolveClimate>;

export interface MediationPath {
  conflictType: '财印相战' | '官杀混杂' | '伤官见官' | '枭神夺食' | '比劫夺财';
  severity: '显性明透' | '干支暗战';
  involved: string[];
  primaryRemedy: string;
  alternativeRemedy: string;
}

export interface UsefulGodTradeoffAnalysis {
  scenarioTags: string[];
  climateVsBalance: {
    status: '一致' | '冲突' | '调候未触发' | '特殊格从势优先';
    summary: string;
    priorityAdvice: string;
  };
  neutralGuidance?: {
    tendencyNote: string;
    dynamicTrigger: string;
  };
  followEdgeAssessment?: {
    kind: '真从纯格' | '假从/从格边缘' | '扶抑近从边界';
    summary: string;
    fortuneSwitchRule: string;
  };
  mediationPaths: MediationPath[];
  synthesis: string;
}

export type TradeoffElementRoles = {
  companion: string;
  output: string;
  wealth: string;
  officer: string;
  resource: string;
};

const seasonalRule = (branch: string) => rules.neutralSeasons.find(({ branches }) => branches.includes(branch));
const unique = <T>(values: readonly T[]) => [...new Set(values)];

const RESOURCE_TEN_GODS = new Set(tables.RESOURCE_TEN_GODS);
const WEALTH_TEN_GODS = new Set(tables.WEALTH_TEN_GODS);
const COMPANION_TEN_GODS = new Set(tables.COMPANION_TEN_GODS);
const samePartyGods = new Set(tables.samePartyGods);
const compatibleStrongExtremeGods = new Set(tables.compatibleStrongExtremeGods);

type MediationGroup = 'wealth' | 'resource' | 'companion' | 'officer' | 'killer' | 'hurting' | 'indirectResource' | 'food';
interface MediationContext {
  groups: Record<MediationGroup, { visibleCount: number; entries: { label: string }[] }>;
  isWeak: boolean;
  elements: TradeoffElementRoles & { dmWuxing: string };
}
interface MediationRuleSpec {
  conflictType: MediationPath['conflictType'];
  left: MediationGroup;
  right: MediationGroup;
  remedies: [string, string];
  weakRemedies?: [string, string];
}

const mediationRules = (mediationDefinitions as MediationRuleSpec[]).map((rule) => ({
  when({ groups }: MediationContext) {
    const left = groups[rule.left], right = groups[rule.right];
    if (!right.entries.length) return false;
    if (rule.left === 'companion') {
      return left.entries.length >= 2 || (left.visibleCount > 0 && right.visibleCount > 0);
    }
    return left.entries.length > 0 && (left.visibleCount > 0 || right.visibleCount > 0);
  },
  produce(context: MediationContext): MediationPath {
    const left = context.groups[rule.left], right = context.groups[rule.right];
    const remedies = context.isWeak && rule.weakRemedies ? rule.weakRemedies : rule.remedies;
    return {
      conflictType: rule.conflictType,
      severity: left.visibleCount > 0 && right.visibleCount > 0 ? '显性明透' : '干支暗战',
      involved: [...left.entries.slice(0, 2), ...right.entries.slice(0, 2)].map((entry) => entry.label),
      primaryRemedy: fillTemplate(remedies[0], context.elements),
      alternativeRemedy: fillTemplate(remedies[1], context.elements),
    };
  },
}));

function detectMediationPaths(
  pillars: Pillars,
  dmWuxing: string,
  elements: TradeoffElementRoles,
  strengthStatus: string,
  isSpecial: boolean,
): MediationPath[] {
  if (isSpecial) return [];
  const isWeak = rules.weakStatuses.includes(strengthStatus);
  const visibleEntries = PILLAR_ORDER.filter((p) => p !== 'day').map((p) => ({
    pillar: p,
    label: `${PILLAR_LABELS[p].slice(0, 1)}干${pillars[p].gan}(${pillars[p].tenGod})`,
    tenGod: pillars[p].tenGod,
  }));
  const branchEntries = PILLAR_ORDER.map((p) => {
    const main = pillars[p].hiddenStems[0];
    return {
      pillar: p,
      label: `${PILLAR_LABELS[p].slice(0, 1)}支${pillars[p].zhi}(${main?.tenGod ?? ''})`,
      tenGod: main?.tenGod ?? '',
    };
  });
  const allEntries = [...visibleEntries, ...branchEntries];

  const group = (gods: ReadonlySet<string>) => ({
    visibleCount: visibleEntries.filter((entry) => gods.has(entry.tenGod)).length,
    entries: allEntries.filter((entry) => gods.has(entry.tenGod)),
  });
  const groups = {
    wealth: group(WEALTH_TEN_GODS), resource: group(RESOURCE_TEN_GODS), companion: group(COMPANION_TEN_GODS),
    officer: group(new Set(['正官'])), killer: group(new Set(['七杀'])), hurting: group(new Set(['伤官'])),
    indirectResource: group(new Set(['偏印'])), food: group(new Set(['食神'])),
  };
  return matchRules({ groups, isWeak, elements: { ...elements, dmWuxing } }, mediationRules);
}

export function strengthBias(strength: Strength) {
  return strength.support.filter(({ actionable }) => actionable).length
    + strength.roots.filter(({ actionable }) => actionable).length
    - strength.constraint.filter(({ actionable }) => actionable).length;
}

export interface UsefulGodTradeoffInput {
  pillars: Pillars;
  strength: Strength;
  patternOverview: PatternOverview;
  patternEvidence: PatternEvidence;
  climate: Climate;
  climateDecision: ClimateDecision;
}

export function buildUsefulGodTradeoffAnalysis(
  input: UsefulGodTradeoffInput,
  base: { favorable: string[]; unfavorable: string[] },
  dmWuxing: string,
  elements: TradeoffElementRoles,
  isSpecial: boolean,
): UsefulGodTradeoffAnalysis {
  const { pillars, strength, patternOverview, patternEvidence, climate, climateDecision } = input;
  const scenarioTags: string[] = [];
  const baseFav = base.favorable;
  const baseUnfav = base.unfavorable;

  const climateRequestedElements = unique([
    ...climateDecision.referenceOrder,
    ...climate.candidates.filter((candidate) => candidate.status === '满足' || candidate.mode === 'reference')
      .flatMap(({ favorableOrder, usefulElement }) => [...favorableOrder, usefulElement]).filter(Boolean),
  ]);
  const primaryClimate = climateRequestedElements[0];
  const conflict = climateRequestedElements.some((element) => baseUnfav.includes(element));
  const tradeoffId = isSpecial ? (climateRequestedElements.length ? 'specialWithClimate' : 'special')
    : !climateRequestedElements.length ? 'noClimate'
    : conflict ? (seasonalRule(pillars.month.zhi) ? 'urgentConflict' : 'mildConflict')
    : baseFav.includes(primaryClimate) ? 'aligned' : strength.status === '中和' ? 'balanced' : 'default';
  const tradeoff = rules.climateTradeoffs[tradeoffId];
  const favorable = baseFav.slice(0, 2).join('、');
  const values: Record<string, string> = {
    pattern: patternOverview.pattern, branch: pillars.month.zhi, season: strength.month.season,
    strength: strength.status, requested: climateRequestedElements.join('、'), primary: primaryClimate,
    favorable: favorable || '流通护格', urgentFavorable: favorable || '印比/泄耗', unfavorable: baseUnfav.join('、'),
  };
  const climateVsBalance = {
    status: tradeoff.status as UsefulGodTradeoffAnalysis['climateVsBalance']['status'],
    summary: fillTemplate(tradeoff.summary, values), priorityAdvice: fillTemplate(tradeoff.priorityAdvice, values),
  };
  if (climateVsBalance.status === '冲突') scenarioTags.push('调候与扶抑冲突');

  // 2. 中和命局动态取用指导
  let neutralGuidance: UsefulGodTradeoffAnalysis['neutralGuidance'];
  if (!isSpecial && strength.status === '中和') {
    scenarioTags.push('中和动态取用');
    const bias = strengthBias(strength);
    const microBias = bias > 0 ? '微偏生扶侧（印比略多）'
      : bias < 0 ? '微偏克泄耗侧（财官食伤略多）' : '生扶与克泄耗大致均衡';
    const { tendencyNote, dynamicTrigger } = tables.neutralGuidance;
    neutralGuidance = {
      tendencyNote: fillTemplate(tendencyNote, {
        bias: microBias, pattern: patternOverview.pattern,
        climate: climateRequestedElements.length ? `及调候${primaryClimate}` : '',
      }),
      dynamicTrigger: fillTemplate(dynamicTrigger, { ...elements }),
    };
  }

  // 3. 真假从格边缘评估
  let followEdgeAssessment: UsefulGodTradeoffAnalysis['followEdgeAssessment'];

  const isStrongExtreme = strength.status === '极强' || rules.strongFollowPatterns.includes(patternOverview.pattern);
  // 专旺格顺势喜食伤吐秀（化神通路），不可把食伤误判为“反向气机”

  const opposes = (god: string) => isStrongExtreme
    ? !compatibleStrongExtremeGods.has(god) : samePartyGods.has(god);
  const opposingVisibleOrMain = PILLAR_ORDER.flatMap((pos) => {
    const p = pillars[pos];
    const label = PILLAR_LABELS[pos].slice(0, 1);
    const main = p.hiddenStems[0];
    return [
      pos !== 'day' && opposes(p.tenGod) ? `${label}干${p.gan}${p.tenGod}` : '',
      main && opposes(main.tenGod) ? `${label}支${p.zhi}${main.tenGod}` : '',
    ].filter(Boolean);
  });
  const opposingResidual = PILLAR_ORDER.flatMap((pos) => pillars[pos].hiddenStems.slice(1)
    .filter(({ tenGod }) => opposes(tenGod))
    .map(({ stem, tenGod }) => `${PILLAR_LABELS[pos].slice(0, 1)}支藏${stem}${tenGod}`));

  const mayFollow = isSpecial && patternOverview.source !== '五合化气条件模型'
    && patternOverview.source !== '外格优先条件模型';
  const mixed = [...opposingVisibleOrMain, ...opposingResidual].slice(0, 3).join('、');
  const nearFollow = !isSpecial && (strength.status === '极强' || strength.status === '极弱'
    || (strength.status === '身弱' && !strength.strongRoot && !strength.roots.some((root) => root.actionable)
      && strength.support.filter((support) => support.actionable).length <= 1));
  const edge = mayFollow ? mixed ? 'mixed' : 'pure' : nearFollow ? 'near' : undefined;
  if (edge) {
    const copy = tables.followEdge[edge];
    followEdgeAssessment = { kind: copy.kind as NonNullable<typeof followEdgeAssessment>['kind'],
      summary: fillTemplate(copy.summary, { pattern: patternOverview.pattern, mixed, strength: strength.status }),
      fortuneSwitchRule: copy.fortuneSwitchRule };
    if (edge !== 'pure') scenarioTags.push('真假从格边缘');
  }

  const mediationPaths = detectMediationPaths(pillars, dmWuxing, elements, strength.status, isSpecial);
  const patternBroken = !isSpecial && patternEvidence.decision?.status === '破格';
  const synthesisParts = [
    climateVsBalance.status === '冲突' ? `调候与扶抑有张力：${climateVsBalance.priorityAdvice}`
      : climateVsBalance.status === '一致' ? climateVsBalance.summary : '',
    neutralGuidance?.tendencyNote,
    followEdgeAssessment && followEdgeAssessment.kind !== '真从纯格'
      ? `${followEdgeAssessment.kind}：${followEdgeAssessment.summary}` : '',
    mediationPaths.length ? `原局见${mediationPaths.map(({ conflictType, severity }) => `${conflictType}(${severity})`).join('、')}，病药宜${mediationPaths[0].primaryRemedy}` : '',
    patternBroken ? '普通格局现破格迹象，须先救应格神再议常规扶抑' : '',
  ].filter(Boolean);

  return {
    scenarioTags: unique([...scenarioTags, ...mediationPaths.map(({ conflictType }) => conflictType),
      ...(patternBroken ? ['格局破格待救'] : [])]),
    climateVsBalance,
    ...(neutralGuidance ? { neutralGuidance } : {}),
    ...(followEdgeAssessment ? { followEdgeAssessment } : {}),
    mediationPaths,
    synthesis: synthesisParts.join('；') || `${climateVsBalance.summary}；${climateVsBalance.priorityAdvice}`,
  };
}
