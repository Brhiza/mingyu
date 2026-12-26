import { indexBy } from '../shared/declarative';
import descriptorData from './data/evidence-descriptors.json';
import { indexQimenPalaces, type QimenPalaceIndex } from './palace-index';
import type { QimenData, QimenJiuGongGe } from './types';
import { RELATION_FACT_LIMITATION, COUNTER_FACT_LIMITATION, COUNTER_SUMMARY_LIMITATION, TIMING_SUMMARY_LIMITATION, DIRECTION_SUMMARY_LIMITATION, PALACE_COVERAGE_FACT_LIMITATION } from './evidence-types';
import type { QimenCandidateSource, QimenPalaceEvidence, QimenPalaceCoverageFact, QimenPalaceRelationEvidence, QimenPatternEvidenceFact, QimenCounterEvidenceFact, QimenCounterSummaryFact, QimenTimingSummaryFact, QimenDirectionSummaryFact, QimenEvidenceAnalysis } from './evidence-types';
import { buildPatternFacts } from './evidence-patterns';
import { describeRelation, getActiveSource, collectCandidateSources, appendToGroup, indexPalaceEvidence, buildPalaceEvidence, buildPalaceFact } from './evidence-palaces';
import { isQimenScope } from './scope';
import { buildTimingFacts, buildDirectionFacts, buildCandidateDirectionFacts } from './evidence-conditions';
import { buildSetupFacts } from './evidence-setup';

export { buildQimenStarDoorStateSummary, getQimenActiveSpecialConditionText } from './evidence-state';
export { type QimenCandidateSource, type QimenPalaceEvidence, type QimenPalaceFact, type QimenPalaceInsightFact, type QimenStemRelationFact, type QimenPalaceCoverageFact, type QimenPalaceRelationEvidence, type QimenPatternEvidenceFact, type QimenCalculationEvidenceFact, type QimenRuleSourceFact, type QimenCounterEvidenceFact, type QimenCounterSummaryFact, type QimenTimingFact, type QimenTimingSummaryFact, type QimenDirectionFact, type QimenDirectionSummaryFact, type QimenEvidenceAnalysis } from './evidence-types';
export { formatQimenClassicPatternSummary, formatQimenPatternBasis } from './evidence-patterns';

export function analyzeQimenEvidence(data: QimenData, index = indexQimenPalaces(data.jiuGongGe)): QimenEvidenceAnalysis {
  return structuredClone(collectEvidence(data, index));
}

function cloneQimenBoard(data: QimenData) {
  const jiuGongGe = data.jiuGongGe.map((palace) => {
    const withHidden = palace as QimenJiuGongGe & { anGan?: Record<string, unknown> };
    return {
      ...palace,
      tianPan: { ...palace.tianPan },
      diPan: { ...palace.diPan },
      renPan: { ...palace.renPan },
      shenPan: { ...palace.shenPan },
      ...(withHidden.anGan ? { anGan: { ...withHidden.anGan } } : {}),
    };
  });
  const classicPatterns = data.classicPatterns?.map((item) => ({
    ...item,
    palaces: [...item.palaces],
  }));
  const patternCombos = data.patternCombos?.map((item) => ({
    ...item,
    sources: [...item.sources],
  }));
  return { jiuGongGe, classicPatterns, patternCombos };
}

/** Generated boards use fresh records. Copy the parts retained by evidence before building the facts. */
export function buildCalculatedQimenEvidence(data: QimenData): QimenEvidenceAnalysis {
  const board = cloneQimenBoard(data);
  return collectEvidence({ ...data, ...board }, indexQimenPalaces(board.jiuGongGe));
}

function collectEvidence(data: QimenData, index: QimenPalaceIndex): QimenEvidenceAnalysis {
  const scope = data.scope === undefined ? 'hour' : data.scope;
  if (!isQimenScope(scope)) {
    throw new Error(`未知的奇门排盘级别: ${String(scope)}`);
  }
  if (!data.jiuGongGe.length) {
    throw new Error('奇门证据分析至少需要一个宫位数据。');
  }
  const sourceMap = collectCandidateSources(data);
  const { patternFacts, candidatePatterns } = buildPatternFacts(data);
  const indexedFacts = indexPalaceEvidence(data);
  const candidatePatternsByGong = new Map<number, QimenPatternEvidenceFact[]>();
  for (const item of candidatePatterns) {
    for (const gong of new Set(item.palaces)) {
      if (!Number.isNaN(gong)) appendToGroup(candidatePatternsByGong, gong, item);
    }
  }
  const evidenceByPalace = new Map<QimenJiuGongGe, QimenPalaceEvidence>();
  const palaceFacts = [...data.jiuGongGe].sort((left, right) => left.gong - right.gong).map((palace) => {
    const patterns = candidatePatternsByGong.get(palace.gong) ?? [];
    const evidence = buildPalaceEvidence(data, palace, sourceMap.get(palace.gong) ?? [], patterns, indexedFacts);
    evidenceByPalace.set(palace, evidence);
    return buildPalaceFact(data, palace, evidence, patterns, indexedFacts);
  });
  const expectedGongs = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const gongCounts = new Map<number, number>();
  for (const { gong } of data.jiuGongGe) gongCounts.set(gong, (gongCounts.get(gong) ?? 0) + 1);
  const actualGongs = [...gongCounts.keys()].sort((left, right) => left - right);
  const missingGongs = expectedGongs.filter((gong) => !gongCounts.has(gong));
  const duplicateGongs = actualGongs.filter((gong) => !Number.isNaN(gong) && (gongCounts.get(gong) ?? 0) > 1);
  const invalidGongs = actualGongs.filter(
    (gong) => !Number.isInteger(gong) || gong < 1 || gong > 9,
  );
  const palaceCoverageFact: QimenPalaceCoverageFact = {
    key: 'qimen:palace-coverage',
    status:
      duplicateGongs.length || invalidGongs.length
        ? '宫位异常'
        : missingGongs.length
          ? '缺少宫位'
          : '完整',
    expectedGongs,
    actualGongs,
    missingGongs,
    duplicateGongs,
    invalidGongs,
    palaceFactKeys: palaceFacts.map((item) => item.key),
    promptText:
      duplicateGongs.length || invalidGongs.length
        ? `九宫覆盖异常：重复宫位${duplicateGongs.join('、') || '无'}；越界宫位${invalidGongs.join('、') || '无'}`
        : missingGongs.length
          ? `九宫资料缺少${missingGongs.join('、')}宫，不得补造缺失宫位内容`
          : '九宫资料完整覆盖一至九宫，可逐宫核验',
    sources: [...descriptorData.sources.palaceCoverageFact],
    limitation: PALACE_COVERAGE_FACT_LIMITATION,
  };
  const { ruleSourceFacts, calculationEvidenceFacts } = buildSetupFacts(data, index, scope);
  const activeSource = getActiveSource(data);
  const sourcePriority: QimenCandidateSource[] = [
    '值符落宫',
    '值使落宫',
    activeSource,
    ...(scope === 'hour' ? (['日干落宫'] as const) : []),
    '盘面洞察',
    '经典格局',
  ];
  const priorityBySource = new Map(sourcePriority.map((source, priority) => [source, priority]));
  const rankedCandidates: Array<{ evidence: QimenPalaceEvidence; priority: number }> = [];
  for (const [gong, sources] of sourceMap) {
    const palace = index.byGong[gong];
    if (!palace) continue;
    const indexedEvidence = palace.gong === gong ? evidenceByPalace.get(palace) : undefined;
    const evidence = indexedEvidence
      ?? buildPalaceEvidence(data, palace, sources, candidatePatternsByGong.get(palace.gong) ?? [], indexedFacts);
    const priority = Math.min(...sources.map((source) => priorityBySource.get(source) ?? -1));
    rankedCandidates.push({ evidence, priority });
  }
  rankedCandidates.sort((left, right) => left.priority - right.priority || left.evidence.gong - right.evidence.gong);
  const candidates = rankedCandidates.map(({ evidence }) => evidence);
  const primary = candidates[0];
  const focalOtherCandidates = candidates
    .slice(1)
    .filter((c) => c.sources.some((s) => s !== '盘面洞察' && s !== '经典格局'));
  const primaryTags = primary ? primary.sources.filter((s) => s !== '盘面洞察' && s !== '经典格局') : [];
  const relations = primary
    ? focalOtherCandidates.map((candidate): QimenPalaceRelationEvidence => {
        const relation = describeRelation(primary.palace, candidate.palace);
        const focalTags = candidate.sources.filter((s) => s !== '盘面洞察' && s !== '经典格局');
        const fromTagged = `${primary.name}${primaryTags.length ? `[${primaryTags.join('、')}]` : ''}(${primary.palace.element})`;
        const toTagged = `${candidate.name}${focalTags.length ? `[${focalTags.join('、')}]` : ''}(${candidate.palace.element})`;
        const dualMeaning = relation.relation === '比和'
          ? `${fromTagged}与${toTagged}同属${primary.palace.element}，可作同类并行证据`
          : relation.relation === '前宫生后宫'
            ? `${fromTagged}生${toTagged}`
            : relation.relation === '后宫生前宫'
              ? `${toTagged}生${fromTagged}`
              : relation.relation === '前宫克后宫'
                ? `${fromTagged}克${toTagged}`
                : relation.relation === '后宫克前宫'
                  ? `${toTagged}克${fromTagged}`
                  : `${fromTagged}与${toTagged}未形成显性生克，按各自宫内星门神仪直断`;
        return {
          key: `qimen:relation:${primary.gong}:${candidate.gong}`,
          fromPalaceFactKey: primary.palaceFactKey,
          toPalaceFactKey: candidate.palaceFactKey,
          fromGong: primary.gong,
          toGong: candidate.gong,
          from: primary.name,
          to: candidate.name,
          ...relation,
          promptText: dualMeaning,
          sources: [...descriptorData.sources.relations],
          limitation: RELATION_FACT_LIMITATION,
        };
      })
    : [];
  const counterEvidenceFacts: QimenCounterEvidenceFact[] = candidates
    .filter((item) => item.constraints.length > 0)
    .map((item) => {
      const detail = item.constraints.join('、');
      return {
        key: `qimen:counter:${item.gong}`,
        ownerPalaceFactKey: item.palaceFactKey,
        gong: item.gong,
        palaceName: item.name,
        status: '已触发' as const,
        detail,
        promptText: `${item.name}限制：${detail}`,
        sources: [...descriptorData.sources.counterEvidenceFacts],
        limitation: COUNTER_FACT_LIMITATION,
      };
    });
  const counterSummaryFact: QimenCounterSummaryFact = {
    key: 'qimen:counter-summary',
    status: counterEvidenceFacts.length ? '有明确反证' : '未见明确反证',
    factKeys: counterEvidenceFacts.map((item) => item.key),
    promptText: counterEvidenceFacts.length
      ? `当前${counterEvidenceFacts.length}项候选宫限制已逐项记录，须与支持证据同时核验`
      : '当前候选宫未见空亡或明确风险限制，但仍须核实现实风险',
    sources: [...descriptorData.sources.counterSummaryFact],
    limitation: COUNTER_SUMMARY_LIMITATION,
  };
  const timingFacts = buildTimingFacts(data);
  const hasTriggerCondition = timingFacts.some(
    (item) => item.type !== '期限边界' && item.type !== '应期限制',
  );
  const timingSummaryFact: QimenTimingSummaryFact = {
    key: 'qimen:timing-summary',
    status: hasTriggerCondition ? '已提供触发条件' : '仅有期限边界',
    rhythm: data.yingQi?.rhythm ?? null,
    factKeys: timingFacts.map((item) => item.key),
    promptText: `应期状态：${data.yingQi?.rhythm ? `相对节奏${data.yingQi.rhythm}；` : ''}${hasTriggerCondition ? `已记录${timingFacts.length}项触发与限制条件` : '未提供具体触发条件，仅保留期限边界'}`,
    sources: [...descriptorData.sources.timingSummaryFact],
    limitation: TIMING_SUMMARY_LIMITATION,
  };
  const candidateByGong = indexBy(candidates, (item) => item.gong);
  const recommendedDirectionFacts = buildDirectionFacts('recommended', data.directions?.goodDirections, candidateByGong);
  const avoidDirectionFacts = buildDirectionFacts('avoid', data.directions?.avoidDirections, candidateByGong);
  const candidateDirectionFacts = buildCandidateDirectionFacts(candidates);
  const directionFacts = [...recommendedDirectionFacts, ...avoidDirectionFacts, ...candidateDirectionFacts];
  const directionSummaryFact: QimenDirectionSummaryFact = {
    key: 'qimen:direction-summary',
    status:
      recommendedDirectionFacts.length || avoidDirectionFacts.length
        ? '有明确建议'
        : candidateDirectionFacts.length
          ? '仅候选映射'
          : '未定位',
    recommendedFactKeys: recommendedDirectionFacts.map((item) => item.key),
    avoidFactKeys: avoidDirectionFacts.map((item) => item.key),
    candidateFactKeys: candidateDirectionFacts.map((item) => item.key),
    promptText:
      recommendedDirectionFacts.length || avoidDirectionFacts.length
        ? `方位状态：建议${recommendedDirectionFacts.length}项、避用${avoidDirectionFacts.length}项，并保留${candidateDirectionFacts.length}项候选宫方向`
        : candidateDirectionFacts.length
          ? `方位状态：未形成明确建议，仅保留${candidateDirectionFacts.length}项候选宫方向`
          : '方位状态：未定位候选方向，须完全依据现实路线与安全条件判断',
    sources: [...descriptorData.sources.directionSummaryFact],
    limitation: DIRECTION_SUMMARY_LIMITATION,
  };
  return {
    key: 'qimen:evidence',
    status: '已计算',
    calculationEvidenceFacts,
    ruleSourceFacts,
    palaceCoverageFact,
    palaceFacts,
    candidates,
    relations,
    patternFacts,
    counterEvidenceFacts,
    counterSummaryFact,
    timingFacts,
    timingSummaryFact,
    directionFacts,
    directionSummaryFact,
    limitations: [...descriptorData.limitations],
    methodology: [...descriptorData.methodology],
  };
}
