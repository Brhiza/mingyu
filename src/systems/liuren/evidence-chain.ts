import chainData from './data/evidence-chain.json';
import descriptorData from './data/evidence-descriptors.json';
import { CALCULATION_STEP_LIMITATION, SUMMARY_FACT_LIMITATION, LIMITATION_FACT_LIMITATION } from './evidence-types';
import type { LiurenLessonEvidence, LiurenTransmissionEvidence, LiurenTransitionFact, LiurenTransmissionRuleFact, LiurenOrdinaryTransmissionAdjudicationFact, LiurenCounterEvidenceFact, LiurenCounterSummaryFact, LiurenTimingFact, LiurenFocusFact, LiurenFocusSummaryFact, LiurenTraditionalFact, LiurenCalculationFact, LiurenPlateFact, LiurenPlateCoverageFact, LiurenEvidenceCalculationStep, LiurenSummaryFact, LiurenLimitationFact } from './evidence-types';

type EvidenceChain = {
  calculationFact: LiurenCalculationFact;
  plateFact: LiurenPlateCoverageFact;
  platePositionFacts: LiurenPlateFact[];
  transmissionRuleFact: LiurenTransmissionRuleFact;
  ordinaryTransmissionAdjudicationFact: LiurenOrdinaryTransmissionAdjudicationFact;
  lessons: LiurenLessonEvidence[];
  transmissions: LiurenTransmissionEvidence[];
  transitionFacts: LiurenTransitionFact[];
  counterSummaryFact: LiurenCounterSummaryFact;
  counterEvidenceFacts: LiurenCounterEvidenceFact[];
  timingFacts: LiurenTimingFact[];
  focusSummaryFact: LiurenFocusSummaryFact;
  focusFacts: LiurenFocusFact[];
  traditionalFacts: LiurenTraditionalFact[];
};

const keys = (items: readonly { key: string }[]) => items.map(({ key }) => key);
const withRelations = (items: EvidenceChain['lessons'] | EvidenceChain['transmissions']) =>
  items.flatMap(({ key, relationFacts }) => [key, ...keys(relationFacts)]);

function groupFactKeys(params: EvidenceChain) {
  const { calculationFact, plateFact, platePositionFacts, lessons, transmissions, transitionFacts,
    transmissionRuleFact, ordinaryTransmissionAdjudicationFact, counterSummaryFact, counterEvidenceFacts,
    timingFacts, focusSummaryFact, focusFacts, traditionalFacts } = params;
  return {
    chartPlate: [calculationFact.key, plateFact.key, ...keys(platePositionFacts)],
    rule: [transmissionRuleFact.key, ordinaryTransmissionAdjudicationFact.key,
      ...keys(ordinaryTransmissionAdjudicationFact.candidateFacts)],
    lessons: withRelations(lessons),
    transmissions: [...withRelations(transmissions), ...keys(transitionFacts)],
    counters: [counterSummaryFact.key, ...keys(counterEvidenceFacts)],
    timing: keys(timingFacts),
    focus: [focusSummaryFact.key, ...keys(focusFacts)],
    tradition: keys(traditionalFacts),
  };
}

export function buildSummaryFact(params: EvidenceChain): LiurenSummaryFact {
  const group = groupFactKeys(params);
  const factKeys = [...new Set([
    ...group.chartPlate, ...group.rule, ...group.lessons, ...group.transmissions,
    ...group.counters, ...group.timing, ...group.focus, ...group.tradition,
  ])];
  const status =
    params.plateFact.status === '完整' &&
    params.lessons.length === 4 &&
    params.transmissions.length === 3 &&
    params.transitionFacts.length === 2 &&
    params.transmissionRuleFact.status === '已确定' &&
    params.ordinaryTransmissionAdjudicationFact.status !== '缺少轨迹'
      ? '证据链完整'
      : '证据链有缺口';
  return {
    key: 'liuren:evidence-summary',
    status,
    factKeys,
    platePositionFactCount: params.platePositionFacts.length,
    lessonFactCount: params.lessons.length,
    transmissionFactCount: params.transmissions.length,
    transitionFactCount: params.transitionFacts.length,
    counterEvidenceCount: params.counterEvidenceFacts.length,
    timingFactCount: params.timingFacts.length,
    focusFactCount: params.focusFacts.length,
    traditionalFactCount: params.traditionalFacts.length,
    promptText: `证据链状态：${status}；天地盘${params.platePositionFacts.length}/12位、四课${params.lessons.length}项、普通宗门裁决${params.ordinaryTransmissionAdjudicationFact.status}、三传${params.transmissions.length}项、推进${params.transitionFacts.length}项、反证${params.counterEvidenceFacts.length}项、应期${params.timingFacts.length}项、类神焦点${params.focusFacts.length}项、传统资料${params.traditionalFacts.length}项`,
    sources: [...descriptorData.sources.summaryFact],
    limitation: SUMMARY_FACT_LIMITATION,
  };
}

type Chain = EvidenceChain & { summaryFact: LiurenSummaryFact };
type StepValue = LiurenEvidenceCalculationStep['inputs'][string];
type StepField = string | number | StepField[] |
  { field: string; fallback: string } | { literal: string } | { computed: string };

function readStepFields(fields: Record<string, StepField | undefined>, chain: Chain, computed: Record<string, StepValue>) {
  const read = (field: StepField): StepValue => {
    if (Array.isArray(field)) return field.map((item) => String(read(item)));
    if (typeof field === 'number') return field;
    if (typeof field === 'object') {
      if ('computed' in field) return computed[field.computed];
      if ('literal' in field) return field.literal;
      return read(field.field) ?? field.fallback;
    }
    let value: unknown = chain;
    for (const key of field.split('.')) value = (value as Record<string, unknown> | undefined)?.[key];
    return value as StepValue;
  };
  return Object.fromEntries(Object.entries(fields).flatMap(([key, field]) => field === undefined ? [] : [[key, read(field)]]));
}

export function buildCalculationSteps(params: Chain): LiurenEvidenceCalculationStep[] {
  const computed: Record<string, () => Record<string, StepValue> & Pick<LiurenEvidenceCalculationStep, 'status' | 'promptText' | 'sources'>> = {
    "chart-input": () => ({ status: '已计算',
      promptText: params.calculationFact.promptText,
      sources: params.calculationFact.sources,
    }),
    "plate": () => ({ status: params.plateFact.status === '完整' ? '已计算' : '资料不足',
      promptText: params.plateFact.promptText,
      sources: [...new Set([...params.plateFact.sources, ...params.platePositionFacts.flatMap((item) => item.sources),])],
    }),
    "lessons": () => ({ status: params.lessons.length === 4 ? '已计算' : '资料不足',
      promptText: `四课共${params.lessons.length}项，逐课记录上下神、乘将、关系、旬空与初传来源状态`,
      sources: Array.from(new Set(params.lessons.flatMap((item) => item.sources))),
      initialSourceLessons: params.lessons.filter((item) => item.isInitialSource).map((item) => item.name),
    }),
    "transmission-rule": () => ({ status: params.transmissionRuleFact.status === '已确定' && params.ordinaryTransmissionAdjudicationFact.status !== '缺少轨迹' ? '已计算' : '资料不足',
      promptText: `${params.transmissionRuleFact.promptText}；${params.ordinaryTransmissionAdjudicationFact.promptText}`,
      sources: [...new Set([...params.transmissionRuleFact.sources, ...params.ordinaryTransmissionAdjudicationFact.sources,])],
      ordinaryCandidateKeys: params.ordinaryTransmissionAdjudicationFact.candidateFacts.map((item) => item.key),
    }),
    "transmissions": () => ({ status: params.transmissions.length === 3 && params.transitionFacts.length === 2 ? '已计算' : '资料不足',
      promptText: `三传为${params.transmissions.map((item) => `${item.stage}${item.branch}乘${item.god}`).join('、')}；相邻推进${params.transitionFacts.map((item) => item.promptText).join('；')}`,
      sources: [...new Set([...params.transmissions.flatMap((item) => item.sources), ...params.transitionFacts.flatMap((item) => item.sources),])],
      stages: params.transmissions.map((item) => `${item.stage}${item.branch}`),
    }),
    "counter-focus-timing": () => ({ status: params.timingFacts.length ? '已计算' : '资料不足',
      promptText: `${params.counterSummaryFact.promptText}；${params.focusSummaryFact.promptText}；已记录${params.timingFacts.length}项应期触发与期限事实`,
      sources: [...new Set([...params.counterSummaryFact.sources, ...params.focusSummaryFact.sources, ...params.timingFacts.flatMap((item) => item.sources),])],
    }),
    "summary": () => ({ status: params.summaryFact.status === '证据链完整' ? '已计算' : '资料不足',
      promptText: params.summaryFact.promptText,
      sources: params.summaryFact.sources,
    }),
  };
  const steps = chainData.steps;
  return steps.map((step, index) => {
    const details = computed[step.key]();
    const dependency = (step: { key: string }) => `liuren:calculation:${step.key}`;
    return {
      key: dependency(step), stage: step.stage as LiurenEvidenceCalculationStep['stage'], status: details.status,
      inputs: readStepFields(step.inputs, params, details),
      result: readStepFields(step.result, params, details),
      dependsOnStepKeys: index === steps.length - 1 ? steps.slice(0, index).map(dependency) : steps.slice(Math.max(0, index - 1), index).map(dependency),
      promptText: details.promptText, sources: details.sources, limitation: CALCULATION_STEP_LIMITATION,
    };
  });
}

export function buildLimitationFacts(params: Chain): LiurenLimitationFact[] {
  const group = groupFactKeys(params);
  const ownerKeys: Record<string, string[]> = {
    'chart-plate': group.chartPlate,
    'lessons-rule': [...group.lessons, ...group.rule],
    transmissions: group.transmissions,
    'counter-focus-timing': [...group.counters, ...group.focus, ...group.timing],
    tradition: group.tradition,
    'high-risk': [params.summaryFact.key],
  };
  return chainData.limitations.map(({ key, type, promptText, sources }) => ({
    key: `liuren:limitation:${key}`, type: type as LiurenLimitationFact['type'],
    ownerFactKeys: ownerKeys[key], promptText, sources: [...sources],
    status: '适用', limitation: LIMITATION_FACT_LIMITATION,
  }));
}
