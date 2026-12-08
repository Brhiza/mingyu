import tables from './data/evidence-data.json';
import { estimateYingQi } from './timing';
import { getDirectionTiming } from './methods';
import { isKe, isSheng } from '../calendar';
import { evidenceText } from './evidence-text';
import { buildMeihuaCalculation } from './calculation-evidence';
import {
  buildStages, buildTraditionalFacts, buildHexagramStructureFacts, buildYaoStructureFacts,
  buildYaoCoverageFact, buildStageCoverageFact, buildTransitionFacts,
} from './structure-evidence';

export { conditionMeihuaTraditionalText } from './structure-evidence';
export type {
  MeihuaEvidenceStageKey, MeihuaStageEvidence, MeihuaHexagramFact,
  MeihuaYaoFact, MeihuaYaoCoverageFact, MeihuaStageCoverageFact,
  MeihuaTransitionFact, MeihuaCounterEvidenceFact, MeihuaCounterSummaryFact,
  MeihuaTimingFact, MeihuaTimingSummaryFact, MeihuaTraditionalFact,
  MeihuaCalculationStep, MeihuaCalculationFact, MeihuaEvidenceCalculationStep,
  MeihuaSummaryFact,
} from './evidence-types';
import type {
  MeihuaStageEvidence, MeihuaHexagramFact, MeihuaYaoFact,
  MeihuaYaoCoverageFact, MeihuaStageCoverageFact, MeihuaTransitionFact,
  MeihuaCounterEvidenceFact, MeihuaCounterSummaryFact, MeihuaTimingFact,
  MeihuaTimingSummaryFact, MeihuaTraditionalFact, MeihuaCalculationFact,
  MeihuaEvidenceCalculationStep, MeihuaSummaryFact, MeihuaData,
} from './evidence-types';

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function classifyCounterType(detail: string): MeihuaCounterEvidenceFact['type'] {
  if (detail.startsWith('体卦月令')) return '体卦月令限制';
  if (detail.startsWith('用卦月令')) return '用卦月令限制';
  if (/现实|仍须|核验/.test(detail)) return '现实复核限制';
  return '体用关系限制';
}

function buildCounterEvidenceFacts(stages: MeihuaStageEvidence[]): MeihuaCounterEvidenceFact[] {
  return stages.flatMap((stage) => {
    const items = unique(stage.constraints);
    if (!items.length) return [];
    const detail = items.join('、');
    return [
      {
        key: `meihua:counter:${stage.stage}`,
        ownerStageKey: stage.key,
        stage: stage.stage,
        type: classifyCounterType(items[0]),
        status: '已触发' as const,
        detail,
        promptText: `${stage.label}${stage.hexagram}：${detail}`,
        ...evidenceText('counterEvidence'),
      },
    ];
  });
}

function buildTimingFacts(
  data: MeihuaData,
  stages: MeihuaStageEvidence[],
  monthBranch: string,
  calculationFact: MeihuaCalculationFact,
  yaoCoverageFact: MeihuaYaoCoverageFact,
): MeihuaTimingFact[] {
  const facts: MeihuaTimingFact[] = [];
  const seen = new Set<string>();
  const add = (fact: Omit<MeihuaTimingFact, 'order'>) => {
    if (seen.has(fact.promptText)) return;
    seen.add(fact.promptText);
    facts.push({ ...fact, order: facts.length + 1 });
  };
  const verifiedOriginalTiming =
    calculationFact.status === '完整' && Array.isArray(data.analysis.yingQi)
      ? data.analysis.yingQi
      : [];
  verifiedOriginalTiming.forEach((promptText, index) =>
    add({
      key: `meihua:timing:input:${index + 1}`,
      type: '原应期条件',
      sourceStatus: '原结果提供',
      ownerFactKeys: [calculationFact.key, ...stages.map((item) => item.key)],
      rawText: promptText,
      promptText,
      ...evidenceText('timing'),
    }),
  );
  const weakStages = stages.filter((item) => ['休', '囚', '死'].includes(item.ti.seasonState));
  if (weakStages.length) {
    add({
      key: 'meihua:timing:body-state',
      type: '体卦状态',
      sourceStatus: '由盘面补齐',
      ownerFactKeys: weakStages.map((item) => item.key),
      promptText: `${weakStages.map((item) => `${item.label}（${item.hexagram}）体侧月令${item.ti.seasonState}`).join('、')}，须先观察阻力缓解或外部条件改变`,
      sources: [`月建${monthBranch}与各阶段体卦月令旺衰状态`],
      limitation: tables.factText.timing.limitation as MeihuaTimingFact['limitation'],
    });
  }
  if (!facts.length) {
    add({
      key: 'meihua:timing:deadline-boundary',
      type: '期限边界',
      sourceStatus: '统一边界',
      ownerFactKeys: [calculationFact.key, yaoCoverageFact.key],
      promptText:
        '动爻、卦数与旺衰不能据此换算绝对日期；未给目标期限时，不把阶段数量或盘内条件换算唯一日期',
      ...evidenceText('timing', "deadlineBoundary"),
    });
  }
  return facts;
}

function buildSummaryFact(params: {
  calculationFact: MeihuaCalculationFact;
  hexagramStructureFacts: MeihuaHexagramFact[];
  yaoCoverageFact: MeihuaYaoCoverageFact;
  yaoStructureFacts: MeihuaYaoFact[];
  stageCoverageFact: MeihuaStageCoverageFact;
  stages: MeihuaStageEvidence[];
  transitionFacts: MeihuaTransitionFact[];
  traditionalFacts: MeihuaTraditionalFact[];
  counterEvidenceFacts: MeihuaCounterEvidenceFact[];
  counterSummaryFact: MeihuaCounterSummaryFact;
  timingFacts: MeihuaTimingFact[];
  timingSummaryFact: MeihuaTimingSummaryFact;
}): MeihuaSummaryFact {
  const factKeys = Array.from(
    new Set([
      params.calculationFact.key,
      ...params.hexagramStructureFacts.map((item) => item.key),
      params.yaoCoverageFact.key,
      ...params.yaoStructureFacts.map((item) => item.key),
      params.stageCoverageFact.key,
      ...params.stages.map((item) => item.key),
      ...params.transitionFacts.map((item) => item.key),
      ...params.traditionalFacts.map((item) => item.key),
      params.counterSummaryFact.key,
      ...params.counterEvidenceFacts.map((item) => item.key),
      params.timingSummaryFact.key,
      ...params.timingFacts.map((item) => item.key),
    ]),
  );
  const status =
    params.calculationFact.status !== '完整' || params.yaoCoverageFact.status !== '完整'
      ? '部分资料缺失'
      : params.stageCoverageFact.status !== '完整' ||
          params.transitionFacts.some((item) => item.status === '跨阶段缺口')
        ? '阶段链不完整'
        : '证据链完整';
  const diagnosticStatus =
    params.calculationFact.status === '计算不一致' ? '计算不一致' : undefined;
  return {
    key: 'meihua:evidence-summary',
    status,
    factKeys,
    hexagramFactCount: params.hexagramStructureFacts.length,
    yaoFactCount: params.yaoStructureFacts.length,
    stageFactCount: params.stages.length,
    transitionFactCount: params.transitionFacts.length,
    traditionalFactCount: params.traditionalFacts.length,
    counterEvidenceCount: params.counterEvidenceFacts.length,
    timingFactCount: params.timingFacts.length,
    promptText: `证据状态${status}${diagnosticStatus ? '；起卦计算记录不一致' : ''}：主互变卦象${params.hexagramStructureFacts.length}项、逐爻${params.yaoStructureFacts.length}项、体用阶段${params.stages.length}项、阶段推进${params.transitionFacts.length}项、传统卦爻辞${params.traditionalFacts.length}项、反证${params.counterEvidenceFacts.length}项、应期${params.timingFacts.length}项`,
    ...evidenceText('summary'),
  };
}

function buildCalculationSteps(params: {
  calculationFact: MeihuaCalculationFact;
  hexagramStructureFacts: MeihuaHexagramFact[];
  yaoCoverageFact: MeihuaYaoCoverageFact;
  yaoStructureFacts: MeihuaYaoFact[];
  stageCoverageFact: MeihuaStageCoverageFact;
  stages: MeihuaStageEvidence[];
  transitionFacts: MeihuaTransitionFact[];
  counterEvidenceFacts: MeihuaCounterEvidenceFact[];
  timingFacts: MeihuaTimingFact[];
  summaryFact: MeihuaSummaryFact;
}): MeihuaEvidenceCalculationStep[] {
  const { calculationFact, hexagramStructureFacts, yaoCoverageFact, yaoStructureFacts, stageCoverageFact,
    stages, transitionFacts, counterEvidenceFacts, timingFacts, summaryFact } = params;
  const step = (id: keyof typeof tables.steps, ready: boolean, inputs: MeihuaEvidenceCalculationStep['inputs'],
    result: MeihuaEvidenceCalculationStep['result'], promptText: string, sources?: string[],
  ): MeihuaEvidenceCalculationStep => {
    const spec = tables.steps[id];
    return {
      key: 'meihua:calculation:' + id, stage: spec.stage as MeihuaEvidenceCalculationStep['stage'],
      status: ready ? '已计算' : '资料不足', inputs, result, promptText,
      sources: sources ?? ('sources' in spec ? [...spec.sources] : []),
      dependsOnStepKeys: spec.dependsOn.map((dependency) => 'meihua:calculation:' + dependency),
      limitation: tables.factText.evidenceCalculationStep.limitation as MeihuaEvidenceCalculationStep['limitation'],
    };
  };
  return [
    step('generation', calculationFact.status === '完整',
      { method: calculationFact.methodLabel, inputKeys: Object.keys(calculationFact.inputs) },
      { calculationStatus: calculationFact.status, ...calculationFact.resolvedResult },
      calculationFact.promptText,
      calculationFact.sources),
    step('hexagrams', hexagramStructureFacts.length === 3,
      { ...calculationFact.resolvedResult },
      { hexagramFactCount: hexagramStructureFacts.length, stages: hexagramStructureFacts.map((item) => item.label) },
      `按上下卦、互卦构造与动爻翻转记录${hexagramStructureFacts.length}项主互变卦象事实`,
      Array.from(new Set(hexagramStructureFacts.flatMap((item) => item.sources)))),
    step('yaos', yaoCoverageFact.status === '完整',
      { expectedPositions: yaoCoverageFact.expectedPositions.map(String), movingYao: calculationFact.resolvedResult.movingYao },
      {
      coverageStatus: yaoCoverageFact.status,
      yaoFactCount: yaoStructureFacts.length,
      changingPositions: yaoCoverageFact.changingPositions.map(String),
    },
      `${yaoCoverageFact.promptText}；已记录${yaoStructureFacts.length}项阴阳、体用归属与动爻事实`),
    step('stages', stageCoverageFact.status === '完整',
      { hexagramFactCount: hexagramStructureFacts.length, stageKeys: stages.map((item) => item.stage) },
      {
      coverageStatus: stageCoverageFact.status,
      stageFactCount: stages.length,
      incompleteStages: stageCoverageFact.incompleteStages,
    },
      `${stageCoverageFact.promptText}；逐阶段计算体用五行关系与月令旺衰`),
    step('transitions', transitionFacts.length === 2 &&
      transitionFacts.every((item) => item.status === '连续'),
      { stageFactCount: stages.length },
      { transitionFactCount: transitionFacts.length, transitionStatuses: transitionFacts.map((item) => item.status) },
      transitionFacts.length
      ? transitionFacts.map((item) => item.promptText).join('；')
      : '当前只有主卦阶段，未形成可核验推进链'),
    step('counter-timing', true,
      { stageFactCount: stages.length },
      { counterEvidenceCount: counterEvidenceFacts.length, timingFactCount: timingFacts.length },
      `逐项核验阶段限制${counterEvidenceFacts.length}项，并记录相对触发与期限边界${timingFacts.length}项`),
    step('summary', summaryFact.status === '证据链完整',
      { factCount: summaryFact.factKeys.length },
      {
      summaryStatus: summaryFact.status,
      hexagramFactCount: summaryFact.hexagramFactCount,
      stageFactCount: summaryFact.stageFactCount,
      transitionFactCount: summaryFact.transitionFactCount,
      counterEvidenceCount: summaryFact.counterEvidenceCount,
      timingFactCount: summaryFact.timingFactCount,
    },
      summaryFact.promptText,
      summaryFact.sources),
  ];
}

export function analyzeMeihuaEvidence(data: MeihuaData) {
  const monthBranch = data.ganzhi.month.slice(-1);
  const { calculationFact, calculationFacts } = buildMeihuaCalculation(data);
  const hexagramStructureFacts = buildHexagramStructureFacts(data);
  const traditionalFacts = buildTraditionalFacts(data);
  const yaoStructureFacts = buildYaoStructureFacts(data);
  const yaoCoverageFact = buildYaoCoverageFact(yaoStructureFacts, data.movingYao.position);
  const stages = buildStages(data, monthBranch);
  const stageCoverageFact = buildStageCoverageFact(stages);
  const transitionFacts = buildTransitionFacts(stages);
  const timingFacts = buildTimingFacts(
    data,
    stages,
    monthBranch,
    calculationFact,
    yaoCoverageFact,
  );
  const timingSummaryFact: MeihuaTimingSummaryFact = {
    key: 'meihua:timing-summary',
    status: timingFacts.some((item) => item.type !== '期限边界')
      ? '已提供触发条件'
      : '仅有期限边界',
    factKeys: timingFacts.map((item) => item.key),
    promptText: `应期状态：已记录${timingFacts.length}项相对触发与期限边界条件`,
    ...evidenceText('timingSummary'),
  };
  const counterEvidenceFacts = buildCounterEvidenceFacts(stages);
  const { tiGua, analysis } = data;
  const { element: tiElemForCounter } = tiGua;
  const partySlots = (tables.partySlots as Array<[string, 'yongGua' | 'interTiGua' | 'interYongGua' | 'changedYongGua']>)
    .map(([role, field]) => ({ role, gua: data[field] })).filter(({ gua }) => Boolean(gua));

  const supportSlots = partySlots.filter(
    (s) => s.gua.element === tiElemForCounter || isSheng(s.gua.element, tiElemForCounter),
  );
  const drainSlots = partySlots.filter(
    (s) => isKe(s.gua.element, tiElemForCounter) || isSheng(tiElemForCounter, s.gua.element),
  );
  const { tiSeasonState, tiYongRaw, changedTiYongRelation } = analysis;
  const tiSeasonStrong = tiSeasonState === '旺' || tiSeasonState === '相';
  if (drainSlots.length > supportSlots.length || (drainSlots.length >= 2 && !tiSeasonStrong)) {
    const mitigation = tiSeasonStrong
      ? `但体卦${data.tiGua.name}${tiElemForCounter}月令${tiSeasonState}（旺相），具一定抗克承泄之力`
      : `且体卦${data.tiGua.name}${tiElemForCounter}月令${tiSeasonState}（休囚死），抗克泄能力偏弱`;
    counterEvidenceFacts.push({
      key: 'meihua:counter:party-balance',
      ownerStageKey: 'meihua:stage:origin',
      stage: 'origin',
      type: '体用关系限制',
      status: '已触发',
      detail: `体用党众失衡：克泄体卦${drainSlots.length}位（${drainSlots.map((s) => `${s.role}${s.gua.name}${s.gua.element}`).join('、')}）对比助体${supportSlots.length}位；${mitigation}`,
      promptText: `体用党众反证：克泄党${drainSlots.length}位（${drainSlots.map((s) => `${s.role}${s.gua.name}`).join('、')}）多于或压制助体党${supportSlots.length}位，${mitigation}`,
      ...evidenceText('counterEvidence', "partyBalance"),
    });
  }
  const originFavorable =
    ['用生体', '比和', '体用比和', '体克用'].includes(tiYongRaw);
  const resultAdverse =
    changedTiYongRelation.includes('用克体') ||
    changedTiYongRelation.includes('体生用');
  if (originFavorable && resultAdverse) {
    counterEvidenceFacts.push({
      key: 'meihua:counter:origin-to-result-reversal',
      ownerStageKey: 'meihua:stage:result',
      stage: 'result',
      type: '体用关系限制',
      status: '已触发',
      detail: `先顺后阻反转：主卦为${tiYongRaw}，而变卦转为${changedTiYongRelation}，终局落点对体卦不利`,
      promptText: `主变反转反证：主卦呈${tiYongRaw}，但变卦转为${changedTiYongRelation}，不得仅凭主卦吉象径断终局顺遂`,
      ...evidenceText('counterEvidence', "originToResultReversal"),
    });
  }
  const counterSummaryFact: MeihuaCounterSummaryFact = {
    key: 'meihua:counter-summary',
    status: counterEvidenceFacts.length ? '有明确反证' : '未见明确反证',
    factKeys: counterEvidenceFacts.map((item) => item.key),
    promptText: counterEvidenceFacts.length
      ? `当前${stages.length}个阶段共记录${counterEvidenceFacts.length}项明确限制，须逐项与现实条件复核`
      : '当前阶段未见明确体用或月令限制，但仍须核实现实风险与外部条件',
    ...evidenceText('counterSummary'),
  };
  const summaryFact = buildSummaryFact({ calculationFact, hexagramStructureFacts, yaoCoverageFact,
    yaoStructureFacts, stageCoverageFact, stages, transitionFacts, traditionalFacts,
    counterEvidenceFacts, counterSummaryFact, timingFacts, timingSummaryFact });
  const calculationSteps = buildCalculationSteps({ calculationFact, hexagramStructureFacts,
    yaoCoverageFact, yaoStructureFacts, stageCoverageFact, stages, transitionFacts,
    counterEvidenceFacts, timingFacts, summaryFact });
  const timing = estimateYingQi({
    directionTiming: getDirectionTiming(data.calculation),
    movingYaoIndex: data.movingYao.position, tiElement: data.tiGua.element, yongElement: data.yongGua.element,
    seasonState: data.analysis.tiSeasonState, ti: data.tiGua, yong: data.yongGua,
    changedTi: data.changedTiGua, changedYong: data.changedYongGua, interTi: data.interTiGua, interYong: data.interYongGua,
  });
  return { calculationFact, calculationFacts, calculationSteps,
    candidateTriggers: timing.candidateTriggers, timingBoundary: timing.boundary,
    calculationChain: calculationSteps.map((item) => item.promptText),
    hexagramStructureFacts, yaoCoverageFact, yaoStructureFacts, stageCoverageFact,
    stages, transitionFacts, timingFacts, timingSummaryFact, counterEvidenceFacts,
    counterSummaryFact, traditionalFacts, limitations: [...tables.limitations],
    methodology: [...tables.methodology] };
}
