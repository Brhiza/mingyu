import { pillarPositions as PILLAR_ORDER, pillarLabels as PILLAR_LABELS } from './pillar-labels';
import tables from './data/useful-god-tables.json';
import rules from './data/useful-conditions.json';
import mediationDefinitions from './data/mediation-rules.json';
import { matchRules, fillTemplate } from '../shared/declarative';
import { isStemHe } from '../ganzhi-foundation';
import type { BaziPillar, PillarName } from './pillars';
import type { buildDayMasterStrength } from './strength';
import type { summarizePattern } from './pattern';
import type { buildPatternEvidence } from './pattern-evidence';
import type { buildClimateCandidates } from './climate';
import type { resolveClimate } from './climate-decision';
import type { buildTransformation } from './transformation';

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
  isStrong: boolean;
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  elements: TradeoffElementRoles & { dmWuxing: string };
}
interface MediationRuleSpec {
  conflictType: MediationPath['conflictType'];
  left: MediationGroup;
  right: MediationGroup;
  remedies: [string, string];
  weakRemedies?: [string, string];
  strongSealAvoidRemedies?: [string, string];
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
    const sealIsAvoid = !context.favorableWuxing.includes(context.elements.resource)
      && context.unfavorableWuxing.includes(context.elements.resource);
    const officerIsNotFav = !context.favorableWuxing.includes(context.elements.officer)
      || context.unfavorableWuxing.includes(context.elements.officer);
    const remedies = context.isStrong && sealIsAvoid && officerIsNotFav && rule.strongSealAvoidRemedies
      ? (rule.conflictType === '财印相战' && context.favorableWuxing[0] === context.elements.output
          ? [rule.strongSealAvoidRemedies[1]!, rule.strongSealAvoidRemedies[0]!]
          : rule.strongSealAvoidRemedies)
      : context.isWeak && rule.weakRemedies
        ? rule.weakRemedies
        : rule.remedies;
    const explicitSeverity = left.visibleCount > 0 && right.visibleCount > 0;
    const leftShown = left.entries.slice(0, 2);
    const rightShown = right.entries.slice(0, 2);
    return {
      conflictType: rule.conflictType,
      severity: explicitSeverity ? '显性明透' : '干支暗战',
      involved: [...leftShown, ...rightShown].map((entry) => entry.label),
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
  favorableWuxing: string[],
  unfavorableWuxing: string[],
): MediationPath[] {
  if (isSpecial) return [];
  const isWeak = rules.weakStatuses.includes(strengthStatus);
  const isStrong = rules.strongStatuses.includes(strengthStatus);
  const visibleEntries = PILLAR_ORDER.filter((p) => p !== 'day').map((p) => ({
    pillar: p,
    stem: pillars[p].gan,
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
    visibleEntries: visibleEntries.filter((entry) => gods.has(entry.tenGod)),
    entries: allEntries.filter((entry) => gods.has(entry.tenGod)),
  });
  const groups = {
    wealth: group(WEALTH_TEN_GODS), resource: group(RESOURCE_TEN_GODS), companion: group(COMPANION_TEN_GODS),
    officer: group(new Set(['正官'])), killer: group(new Set(['七杀'])), hurting: group(new Set(['伤官'])),
    indirectResource: group(new Set(['偏印'])), food: group(new Set(['食神'])),
  };
  const paths = matchRules({ groups, isWeak, isStrong, favorableWuxing, unfavorableWuxing, elements: { ...elements, dmWuxing } }, mediationRules);
  const visWealthStems = visibleEntries.filter((e) => WEALTH_TEN_GODS.has(e.tenGod));
  const visResourceStems = visibleEntries.filter((e) => RESOURCE_TEN_GODS.has(e.tenGod));
  const combinedPairs = visWealthStems.flatMap((w) =>
    visResourceStems.filter((r) => isStemHe(w.stem, r.stem)).map((r) => `${w.stem}${r.stem}合`));
  if (combinedPairs.length) {
    const PAIR_RESULT: Record<string, string> = { 甲己: '土', 己甲: '土', 乙庚: '金', 庚乙: '金', 丙辛: '水', 辛丙: '水', 丁壬: '木', 壬丁: '木', 戊癸: '火', 癸戊: '火' };
    const outputTransformsHe = visWealthStems.some((w) =>
      visResourceStems.some((r) => isStemHe(w.stem, r.stem) && PAIR_RESULT[`${w.stem}${r.stem}`] === elements.output));
    const resourceMainAvoid = unfavorableWuxing[0] === elements.resource || unfavorableWuxing.includes(elements.resource);
    const outputHePhrase = outputTransformsHe
      ? (resourceMainAvoid ? '顺引合化为用（合绊牵制忌印，非冲开释忌）' : '顺引合化（或待岁运冲开合绊后再以财制印）')
      : '化合解绊（待岁运冲开合绊后再以财制印）';
    const strongWealthFavSealAvoid = isStrong && unfavorableWuxing.includes(elements.resource) && favorableWuxing.includes(elements.wealth);
    return paths.map((p) => (p.conflictType === '财印相战'
      ? strongWealthFavSealAvoid
        ? {
            ...p,
            primaryRemedy: `原局财印明透${combinedPairs.join('、')}（贪合减克/合绊牵制），优先以食伤（${elements.output}）泄秀生财、${outputHePhrase}，严忌官杀（${elements.officer}）泄财生印助病`,
            alternativeRemedy: unfavorableWuxing.includes(elements.officer)
              ? `严禁以忌神官杀（${elements.officer}）通关，亦忌比劫（${dmWuxing}）夺财护印，合绊未解前唯借食伤泄秀生财疏通`
              : `忌比劫（${dmWuxing}）夺财护印，合绊未解前宜先借食伤疏通、不宜单靠官杀通关`,
          }
        : {
            ...p,
            primaryRemedy: `原局财印明透${combinedPairs.join('、')}（贪合减克/合绊牵制），须先辨合化与岁运冲开再论制衡，忌盲目以财制印`,
            ...(favorableWuxing[0] === elements.output
              ? { alternativeRemedy: `优先以食伤（${elements.output}）泄秀生财、${outputHePhrase}，严忌官杀（${elements.officer}）泄财生印助病` }
              : {}),
          }
      : p));
  }
  return paths;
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
  transformation?: ReturnType<typeof buildTransformation>;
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
  const { pillars, strength, patternOverview, patternEvidence, transformation, climate, climateDecision } = input;
  const scenarioTags: string[] = [];
  const baseFav = base.favorable;
  const baseUnfav = base.unfavorable;

  const climateRequestedElements = unique([
    ...climateDecision.referenceOrder,
    ...climate.candidates.filter((candidate) => candidate.status === '满足')
      .flatMap(({ favorableOrder, usefulElement }) => [...favorableOrder, usefulElement]).filter(Boolean),
  ]);
  const primaryClimate = climateRequestedElements[0];
  const conflict = climateRequestedElements.some((element) => baseUnfav.includes(element));
  const tradeoffId = isSpecial ? (climateRequestedElements.length ? 'specialWithClimate' : 'special')
    : !climateRequestedElements.length ? 'noClimate'
    : conflict ? (seasonalRule(pillars.month.zhi) ? 'urgentConflict' : 'mildConflict')
    : baseFav.includes(primaryClimate) ? 'aligned' : strength.status === '中和' ? 'balanced' : 'default';
  const tradeoff = rules.climateTradeoffs[tradeoffId];
  const favorable = baseFav.join('、');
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
    const hasRoot = strength.roots.some((root) => root.actionable);
    const fortuneSwitchRule = edge === 'near' && !hasRoot
      ? '若岁运合去或克伤原局唯一印比，易滑向假从势；若岁运得根生扶，则仍按普通扶抑取用，须随岁运动态辨真假'
      : copy.fortuneSwitchRule;
    followEdgeAssessment = {
      kind: copy.kind as NonNullable<typeof followEdgeAssessment>['kind'],
      summary: fillTemplate(copy.summary, { pattern: patternOverview.pattern, mixed, strength: strength.status }),
      fortuneSwitchRule,
    };
    if (edge !== 'pure') scenarioTags.push('真假从格边缘');
  }

  const isFakeTransform = patternOverview.source !== '五合化气条件模型' && transformation?.status === '假化（合而不化偏化气）';
  const fakeTransformNote = isFakeTransform && transformation
    ? `兼呈${transformation.pattern}假化偏化气（${transformation.pending.join('；')}），岁运引化得气可从真化，否则仍还原正格扶抑`
    : '';
  if (isFakeTransform && transformation) {
    if (!followEdgeAssessment) {
      followEdgeAssessment = {
        kind: '假从/从格边缘',
        summary: `虽未真化，但${transformation.pattern}呈假化偏化气（${transformation.pending.join('；')}）`,
        fortuneSwitchRule: `岁运逢${transformation.element}旺地引化且无冲克阻化时可从真化气论；若逢克化神或助原日干强根之运，则还原按原日主正格扶抑取用`,
      };
    }
    scenarioTags.push('真假从格边缘', '假化偏化气');
  }

  const mediationPaths = detectMediationPaths(pillars, dmWuxing, elements, strength.status, isSpecial, baseFav, baseUnfav);
  const patternBroken = !isSpecial && patternEvidence.decision?.status === '破格';
  const synthesisParts = [
    climateVsBalance.status === '冲突' ? `调候与扶抑有张力：${climateVsBalance.priorityAdvice}`
      : climateVsBalance.status === '一致' ? climateVsBalance.summary : '',
    neutralGuidance?.tendencyNote,
    followEdgeAssessment && followEdgeAssessment.kind !== '真从纯格'
      ? `${followEdgeAssessment.kind}：${followEdgeAssessment.summary}` : '',
    fakeTransformNote,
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
