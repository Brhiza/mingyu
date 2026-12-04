import { kvLines, matchRules } from '../shared/declarative';
import descriptorData from './data/evidence-descriptors.json';
import { analyzeLiurenBalance } from './balance';
import type { LiurenChart } from './chart';
import type { LiurenData } from './types';
import { getVoidBranches } from '../calendar';
import { formatLiurenOrdinaryStage, getLiurenOrdinaryCandidateStatusLabel } from './ordinary-adjudication';
import { RULE_FACT_LIMITATION, COUNTER_FACT_LIMITATION, COUNTER_SUMMARY_LIMITATION, FOCUS_SUMMARY_LIMITATION } from './evidence-types';
import type { LiurenLessonEvidence, LiurenTransmissionEvidence, LiurenTransmissionRuleFact, LiurenOrdinaryTransmissionCandidateFact, LiurenOrdinaryTransmissionStageFact, LiurenOrdinaryTransmissionAdjudicationFact, LiurenCounterEvidenceFact, LiurenCounterSummaryFact, LiurenFocusSummaryFact, LiurenEvidenceAnalysis } from './evidence-types';
import { getLiurenRidingRelation, buildTraditionalFacts } from './evidence-tradition';
import { buildLessonEvidence, getInitialSourceLessonPositions, buildTransmissionEvidence, buildTransitionFacts } from './evidence-lesson-transmission';
import { buildTimingFacts, buildFocusFacts } from './evidence-timing';
import { buildCalculationFact, buildPlatePositionFacts, buildPlateCoverageFact } from './evidence-setup';
import { buildSummaryFact, buildCalculationSteps, buildLimitationFacts } from './evidence-chain';

export { type LiurenRelationEvidenceFact, type LiurenLessonEvidence, type LiurenTransmissionEvidence, type LiurenTransitionFact, type LiurenTransmissionRuleFact, type LiurenOrdinaryTransmissionCandidateFact, type LiurenOrdinaryTransmissionStageFact, type LiurenOrdinaryTransmissionAdjudicationFact, type LiurenCounterEvidenceFact, type LiurenCounterSummaryFact, type LiurenTimingFact, type LiurenFocusFact, type LiurenFocusSummaryFact, type LiurenTraditionalFact, type LiurenCalculationFact, type LiurenPlateFact, type LiurenPlateCoverageFact, type LiurenEvidenceCalculationStep, type LiurenSummaryFact, type LiurenLimitationFact, type LiurenEvidenceAnalysis } from './evidence-types';
export { getLiurenRidingRelation } from './evidence-tradition';

function buildOrdinaryTransmissionAdjudicationFact(
  data: LiurenData,
  lessons: LiurenLessonEvidence[],
): LiurenOrdinaryTransmissionAdjudicationFact {
  const adjudication = data.ordinaryTransmissionAdjudication;
  if (!adjudication) {
    return {
      key: 'liuren:ordinary-transmission-adjudication',
      status: '缺少轨迹',
      selectedRule: null,
      selectedInitial: null,
      selectedCandidateKey: null,
      candidateFacts: [],
      stageFacts: [],
      promptText:
        '当前结果只保存最终取传规则，缺少普通宗门候选、优先级与排除理由，不得声称取传竞争可重建。',
      sources: [...descriptorData.sources.ordinaryTransmissionAdjudicationFact],
      limitation:
        '普通宗门裁决只证明四课直接克、比用、涉害与遥克如何竞争形成初传；缺少轨迹时不得从最终规则名反推候选全集，也不单独证明现实吉凶或应期。',
    };
  }

  const candidateFacts: LiurenOrdinaryTransmissionCandidateFact[] = adjudication.candidates.map(
    (candidate) => {
      const sourceLessonKeys = candidate.sourceLessons
        .map((source) => lessons[source.position - 1]?.key)
        .filter((key): key is string => Boolean(key));
      const harmText = candidate.harmAssessment
        ? `；涉害行程${candidate.harmAssessment.walkedBranches.join('、') || '无中间支'}，深度${candidate.harmAssessment.depth}`
        : '';
      return {
        ...candidate,
        sourceLessonKeys,
        promptText: `${candidate.kind}候选${candidate.upper}，来源${candidate.sourceLessons.map((source) => source.name).join('、') || '未记录'}，状态${getLiurenOrdinaryCandidateStatusLabel(candidate)}；${candidate.reasons.join('；')}${harmText}`,
      };
    },
  );
  const stageFacts: LiurenOrdinaryTransmissionStageFact[] = adjudication.stages.map((stage) => ({
    ...stage,
    promptText: formatLiurenOrdinaryStage(stage),
  }));
  const status = adjudication.status === 'selected' ? '已裁决' : '转特殊课';
  return {
    key: adjudication.key,
    status,
    selectedRule: adjudication.selectedRule,
    selectedInitial: adjudication.selectedInitial,
    selectedCandidateKey: adjudication.selectedCandidateKey,
    candidateFacts,
    stageFacts,
    promptText:
      status === '已裁决'
        ? `普通宗门按${stageFacts.map(formatLiurenOrdinaryStage).join('、')}完成取舍，最终${adjudication.selectedRule}取${adjudication.selectedInitial}发用。`
        : adjudication.summary,
    sources: adjudication.sources,
    limitation: adjudication.limitation,
  };
}

/** Internal: data must come from generateLiurenChart, never from a caller. */
function buildRelationCounters(
  scope: LiurenCounterEvidenceFact['scope'],
  items: readonly (LiurenLessonEvidence | LiurenTransmissionEvidence)[],
): LiurenCounterEvidenceFact[] {
  const counters: LiurenCounterEvidenceFact[] = [];
  for (const item of items) {
    for (const fact of item.relationFacts) {
      if (fact.status !== '限制') continue;
      counters.push({
        key: `liuren:counter:${fact.key}`,
        ownerKey: item.key,
        scope,
        basis: fact.basis,
        detail: fact.value,
        status: '已触发',
        promptText: fact.promptText,
        sources: [...fact.sources],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
  }
  return counters;
}

const patternCounterRules = descriptorData.patternCounters.map(({ pattern, detail, promptText }) => ({
  when: (data: LiurenData) => data.transmissionPattern === pattern,
  produce: (): LiurenCounterEvidenceFact => ({
    key: `liuren:counter:pattern:${pattern}`, ownerKey: 'liuren:transmission-rule',
    scope: '三传', basis: '相邻传关系', detail, status: '已触发', promptText,
    sources: [...descriptorData.sources.analyzeLiurenEvidence2], limitation: COUNTER_FACT_LIMITATION,
  }),
}));

export function analyzeLiurenEvidence(data: LiurenChart): LiurenEvidenceAnalysis {
  const xunKong = data.xunKong ?? getVoidBranches(data.ganzhi.day);
  const initial = data.threeTransmissions[0];
  const platePositionFacts = buildPlatePositionFacts(data);
  const plateFact = buildPlateCoverageFact(platePositionFacts);
  const calculationFact = buildCalculationFact(data, xunKong, true);
  const { ganzhi, monthLeader, divinationBranch, dayNight, noblemanBranch, noblemanGroundBranch, dayStem, dayStemResidence } = calculationFact;
  const calculationFacts = kvLines([
    ['四柱干支', `年${ganzhi.year}、月${ganzhi.month}、日${ganzhi.day}、时${ganzhi.hour}`],
    ['月将加时', `月将${monthLeader}加占时${divinationBranch}`],
    ['贵人定位', `${dayNight}，日干贵人${noblemanBranch ?? '未列'}${noblemanGroundBranch ? `临地盘${noblemanGroundBranch}` : ''}`],
    ['日干寄宫', `${dayStem}寄${dayStemResidence ?? '未列'}`],
    ['日柱旬空', calculationFact.xunKong.join('、') || '未列'],
  ]);
  const plateFacts = platePositionFacts.map(
    (item) => `地盘${item.earthBranch}上见天盘${item.heavenBranch}乘${item.god}`,
  );
  const patternEvidence = Array.from(
    new Set([...(data.patternTags ?? []), ...(data.guaTi ?? [])].filter(Boolean)),
  );
  const shenShaEvidence = Array.from(
    new Set(
      (data.shenShaSummary?.length
        ? data.shenShaSummary
        : (data.shenShaFacts ?? []).map((item) => `${item.name}在${item.target}`)
      ).filter(Boolean),
    ),
  );
  const traditionalFacts = buildTraditionalFacts(data, patternEvidence);
  const initialSourceLessonPositions = getInitialSourceLessonPositions(data);
  const lessons = data.fourLessons.map((lesson, index) =>
    buildLessonEvidence(lesson, index, initialSourceLessonPositions.has(index + 1), xunKong),
  );
  const sourceLessons = lessons.filter((item) => item.isInitialSource);
  const initialSourceLessons = sourceLessons.map((item) => item.name);
  const ordinaryTransmissionAdjudicationFact = buildOrdinaryTransmissionAdjudicationFact(
    data,
    lessons,
  );
  const transmissions = data.threeTransmissions.map((item, index) =>
    buildTransmissionEvidence(item, index, xunKong),
  );
  const transitionFacts = buildTransitionFacts(transmissions);
  const transitions = transitionFacts.map((item) => item.promptText);
  const counterEvidence = Array.from(
    new Set([
      ...lessons.flatMap((item) => item.constraints),
      ...transmissions.flatMap((item) => item.constraints),
    ]),
  );
  const counterEvidenceFacts = [
    ...buildRelationCounters('四课', lessons),
    ...buildRelationCounters('三传', transmissions),
  ];
  const dayStemForCounter = data.ganzhi.day.charAt(0);
  for (const item of data.threeTransmissions) {
    if (item.stage !== '初传' && item.stage !== '末传') continue;
    const riding = getLiurenRidingRelation(dayStemForCounter, item.branch);
    if (riding.relation === '乘神克日') {
      counterEvidenceFacts.push({
        key: `liuren:counter:riding-ke-day:${item.stage}:${item.branch}`,
        ownerKey: `liuren:transmission:${item.stage}:${item.branch}`,
        scope: '三传',
        basis: '日支关系',
        detail: `${item.stage}${item.branch}（${riding.element}）克日干${dayStemForCounter}（${riding.dayElement}）`,
        status: '已触发',
        promptText: `${item.stage}${item.branch}乘${item.god}克日干${dayStemForCounter}（官鬼克身之象，须核对旺衰与是否空亡减力）`,
        sources: [...descriptorData.sources.analyzeLiurenEvidence],
        limitation: COUNTER_FACT_LIMITATION,
      });
    }
  }
  counterEvidenceFacts.push(...matchRules(data, patternCounterRules));
  const counterSummaryFact: LiurenCounterSummaryFact = {
    key: 'liuren:counter-summary',
    status: counterEvidenceFacts.length ? '有明确反证' : '未见明确反证',
    factKeys: counterEvidenceFacts.map((item) => item.key),
    promptText: counterEvidenceFacts.length
      ? `共核验到${counterEvidenceFacts.length}项盘内限制，须与主证并列使用`
      : '当前结构化核验未见明确空亡、休囚或冲克限制；不代表现实风险为零',
    sources: [...descriptorData.sources.counterSummaryFact],
    limitation: COUNTER_SUMMARY_LIMITATION,
  };
  const focusEvidence = data.focusEvidence ?? [];
  const focusFacts = buildFocusFacts(data);
  const focusSummaryFact: LiurenFocusSummaryFact = {
    key: 'liuren:focus-summary',
    status: focusFacts.length ? '已提供焦点' : '缺少焦点',
    factKeys: focusFacts.map((item) => item.key),
    promptText: focusFacts.length
      ? `当前结果保存${focusFacts.length}个盘面焦点对象，须按主证、辅证和各自限制使用`
      : '当前结果未保存盘面焦点对象，不得自行把日支、天将或神煞固定当作用神',
    sources: [...descriptorData.sources.focusSummaryFact],
    limitation: FOCUS_SUMMARY_LIMITATION,
  };
  const { timingFacts, normalizedInput: timingEvidence } = buildTimingFacts(data, transmissions);
  const timingConditions = timingFacts.map((item) => item.promptText);
  const classicalRules = traditionalFacts.filter((item) => item.kind === '经典取传规则');
  const transmissionRuleFact: LiurenTransmissionRuleFact = {
    key: 'liuren:transmission-rule',
    status: data.transmissionRule ? '已确定' : '缺少规则名',
    rule: data.transmissionRule || null,
    pattern: data.transmissionPattern ?? null,
    initialBranch: initial.branch,
    initialGod: initial.god,
    initialSourceLessonKeys: sourceLessons.map((item) => item.key),
    detail: data.transmissionDetail?.trim() || null,
    classicalRuleKeys: classicalRules.map((item) => item.key),
    promptText: data.transmissionRule
      ? `按${data.transmissionRule}取初传${initial.branch}乘${initial.god}${data.transmissionPattern ? `，三传模式${data.transmissionPattern}` : ''}${initialSourceLessons.length ? `，初传上神见于${initialSourceLessons.join('、')}` : '，特殊取传未直接对应单一课上神'}`
      : `当前结果未保存取传规则名，仅保留初传${initial.branch}乘${initial.god}；不得按三传结果反推九宗门名称`,
    sources: [
      '当前结果保存的四课、初传与三传结构',
      ...(data.transmissionRule ? ['已确定的九宗门取传结果'] : []),
      ...classicalRules.flatMap((item) => item.sources),
    ],
    limitation: RULE_FACT_LIMITATION,
  };
  const chain = {
    calculationFact,
    plateFact,
    platePositionFacts,
    transmissionRuleFact,
    ordinaryTransmissionAdjudicationFact,
    lessons,
    transmissions,
    transitionFacts,
    counterSummaryFact,
    counterEvidenceFacts,
    timingFacts,
    focusSummaryFact,
    focusFacts,
    traditionalFacts,
  };
  const summaryFact = buildSummaryFact(chain);
  const calculationSteps = buildCalculationSteps({ ...chain, summaryFact });
  summaryFact.factKeys = [...new Set([...calculationSteps.map((item) => item.key), ...summaryFact.factKeys])];
  const calculationChain = calculationSteps.map((item) => item.promptText);
  const limitationFacts = buildLimitationFacts({ ...chain, summaryFact });
  const limitations = limitationFacts.map((item) => item.promptText);

  return {
    key: 'liuren:evidence',
    status: '已计算',
    calculationFact,
    calculationFacts,
    calculationSteps,
    calculationChain,
    plateFact,
    platePositionFacts,
    plateFacts,
    patternEvidence,
    shenShaEvidence,
    rule: data.transmissionRule || '',
    initialBranch: initial.branch,
    initialSourceLessons,
    transmissionRuleFact,
    ordinaryTransmissionAdjudicationFact,
    lessons,
    transmissions,
    transitionFacts,
    transitions,
    transmissionBalance: analyzeLiurenBalance(data),
    counterEvidenceFacts,
    counterSummaryFact,
    counterEvidence,
    timingFacts,
    timingConditions,
    focusFacts,
    focusSummaryFact,
    focusEvidence,
    timingEvidence,
    traditionalFacts,
    limitations,
    limitationFacts,
    summaryFact,
    methodology: [...descriptorData.methodology],
  };
}
