import tables from './data/evidence-data.json';
import { indexLiuyaoLines } from './line-index';
import { adjudicateHiddenSpirits } from './hidden-spirit-verdict';
import type { LiuyaoChart } from './chart';
import type { LiuyaoData } from './types';
import { godElements } from './god-roles';
import { evidenceText } from './evidence-text';
import {
  buildReferences, buildHiddenSpiritFacts,
  buildLineCoverageFact, buildHiddenSpiritCoverageFact,
} from './line-evidence';
import { buildLiuyaoSchoolAlgorithms } from './school-evidence';
import { buildLiuyaoTimingAndSummary, buildLiuyaoCounterAndSummary } from './evidence-timing-counter';
import {
  conditionLiuyaoTraditionalText,
  formatYao,
  buildHexagramStructureFacts,
  buildGenerationFact,
  buildCalculationSteps,
} from './evidence-format';
import type {
  LiuyaoEvidenceTopic, LiuyaoGodRole, LiuyaoEvidenceOptions,
  LiuyaoUsefulGodCandidate, LiuyaoGodChainItem,
  LiuyaoTraditionalSymbolFact,
  LiuyaoUsefulGodSelectionFact,
} from './evidence-types';
export type * from './evidence-types';
export { conditionLiuyaoTraditionalText };

const traditionalRelativeImages: Readonly<Record<string, string>> = tables.TRADITIONAL_RELATIVE_IMAGES;

type CandidateSpec = { label: string; reason: string; position?: number; relative?: string };
const relativeCandidates: Partial<Record<LiuyaoEvidenceTopic, readonly CandidateSpec[]>> = tables.relativeCandidates;
const roleCandidates = tables.roleCandidates as Record<
  'general' | 'ganqing' | 'guaishen' | 'travel' | 'decision',
  Array<['isWorld' | 'isResponse', string, string]>
>;

function candidateSpecs(
  data: LiuyaoData, options: LiuyaoEvidenceOptions, lines: ReturnType<typeof indexLiuyaoLines>,
): CandidateSpec[] {
  if (options.usefulGodRelative) {
    return [{
      label: '指定用神', relative: options.usefulGodRelative,
      reason: '按明确指定的六亲取用，并以盘面检索结果裁定。',
    }];
  }
  const topic = options.topic ?? 'general';
  const fixed = Object.hasOwn(relativeCandidates, topic) ? relativeCandidates[topic] : undefined;
  const roles = topic === 'shiye' || topic === 'caifu'
    ? []
    : Object.hasOwn(roleCandidates, topic)
      ? roleCandidates[topic as keyof typeof roleCandidates]
      : roleCandidates.general;
  const roleSpecs: CandidateSpec[] = roles.flatMap(([role, label, reason]) => {
    const line = lines[role];
    return line ? [{ label, position: line.position, reason }] : [];
  });
  if (options.questionFocus === null) return roleSpecs;
  if (options.questionFocus?.skipDefaultCandidates) {
    const { relative, label, reason } = options.questionFocus;
    return [{ relative, label, reason }, ...roleSpecs];
  }
  const specs: CandidateSpec[] = topic === 'travel'
    ? [...roleSpecs, ...(fixed ?? [])]
    : [...(fixed ?? []), ...roleSpecs];
  if (!fixed && topic !== 'ganqing') {
    specs.push(...data.yaosDetail.filter((line) => line.isChanging && !line.isWorld && !line.isResponse)
      .map(({ position }) => ({
        label: `动爻触发第${position}爻`, position, reason: '动爻作为事件变化触发点，并回扣世应主线。',
      })));
  }
  if (options.questionFocus) {
    const focus = options.questionFocus;
    const match = specs.find(candidate => candidate.relative === focus.relative);
    return [{ ...focus, label: match?.label ?? focus.label },
      ...specs.filter(candidate => candidate !== match && candidate.label !== focus.label)];
  }
  return specs;
}

export function analyzeLiuyaoEvidence(data: LiuyaoChart, options: LiuyaoEvidenceOptions = {}) {
  const topic = options.topic ?? 'general';
  const monthBranch = data.ganzhi.month.charAt(1);
  const dayBranch = data.ganzhi.day.charAt(1);
  const lines = indexLiuyaoLines(data.yaosDetail);
  const hiddenSpiritVerdicts = adjudicateHiddenSpirits(data);
  const { visible, hidden, activeYaos, lineFacts } = buildReferences(data, monthBranch, dayBranch, lines.byPosition, hiddenSpiritVerdicts);
  const references = [...visible, ...hidden];
  const hiddenSpiritFacts = buildHiddenSpiritFacts(data, hidden);
  const lineCoverageFact = buildLineCoverageFact(lineFacts);
  const hiddenSpiritCoverageFact = buildHiddenSpiritCoverageFact(data, hiddenSpiritFacts);
  const candidateSourceStatus: LiuyaoUsefulGodCandidate['sourceStatus'] = options.usefulGodRelative
    ? '用户指定'
    : topic === 'general'
      ? '盘面补齐'
      : '主题默认';
  const candidates = candidateSpecs(data, options, lines).map((spec, index): LiuyaoUsefulGodCandidate => {
    const matched = references.filter((reference) =>
      spec.position
        ? reference.position === spec.position && reference.source === '本卦'
        : reference.sixRelative === spec.relative,
    );
    const constraints = matched.length
      ? Array.from(new Set(matched.flatMap((item) => item.constraints)))
      : [`${spec.relative ?? '指定爻位'}未在本卦或伏神中找到，不能硬取为主证`];
    const support = Array.from(new Set(matched.flatMap((item) => item.support)));
    const cleanReason = spec.reason.replace(/。$/u, '');
    return {
      key: `liuyao:candidate:${index + 1}:${spec.label}`,
      status: matched.length ? '已匹配' : '未匹配',
      sourceStatus: candidateSourceStatus,
      ...spec,
      references: matched,
      referenceKeys: matched.map((item) => item.key),
      support,
      constraints,
      promptText: matched.length
        ? [
            `${spec.label}（${cleanReason}）：匹配${matched.map(formatYao).join('、')}`,
            support.length ? `支持：${support.join('、')}` : '',
          ]
            .filter(Boolean)
            .join('；')
        : `${spec.label}（${cleanReason}）：${constraints.join('、')}`,
      ...evidenceText('usefulGodCandidate'),
    };
  });
  // 世应只是人物与外部条件的爻位；怪异题的官鬼也只是类象候选。
  // 只有明确指定六亲，或事项主题已给出可取的六亲时，才建立用神五行链。
  const hasUsefulGodBasis =
    Boolean(options.usefulGodRelative || options.questionFocus) || (options.questionFocus !== null && topic !== 'general' && topic !== 'guaishen');
  const selectedCandidate =
    hasUsefulGodBasis && candidates[0]?.references.length ? candidates[0] : null;
  const selectionFact: LiuyaoUsefulGodSelectionFact = {
    key: 'liuyao:useful-god-selection',
    status: selectedCandidate ? '已选定候选' : hasUsefulGodBasis ? '缺少可用候选' : '待按问题取用',
    topic,
    requestedRelative: options.usefulGodRelative ?? null,
    selectedCandidateKey: selectedCandidate?.key ?? null,
    candidateKeys: candidates.map((item) => item.key),
    promptText: selectedCandidate
      ? `本次用神取${selectedCandidate.label}（盘面匹配${selectedCandidate.references.map(formatYao).join('、')}）`
      : !hasUsefulGodBasis
        ? '事项用神待按具体问题取用（以下先列世应与动爻盘面线索）'
        : `本次${candidates[0]?.label ?? '主用神'}未匹配；${
            candidates.slice(1).some((candidate) => candidate.references.length)
              ? `已有辅证：${candidates
                  .slice(1)
                  .filter((candidate) => candidate.references.length)
                  .map(
                    (candidate) =>
                      `${candidate.label}见${candidate.references.map(formatYao).join('、')}`,
                  )
                  .join('；')}；主用神未显，改以世应及现有辅证爻并参裁定`
              : '本卦与伏神均未见本次候选对应爻，改以世应、动变与月日旺衰综合裁定'
          }；世应与动变作为现有盘面线索保留`,
    ...evidenceText('usefulGodSelection'),
  };
  const usefulElement = selectedCandidate?.references[0]?.wuxing ?? '';
  const { source: sourceElement, taboo: tabooElement, enemy: enemyElement } = godElements(usefulElement);
  const chainSpecs: Array<[LiuyaoGodRole, string, string]> = usefulElement
    ? [
        ['用神', usefulElement, '本次用神五行'],
        ['原神', sourceElement, `${sourceElement}生${usefulElement}`],
        ['忌神', tabooElement, `${tabooElement}克${usefulElement}`],
        ['仇神', enemyElement, `${enemyElement}生${tabooElement}并克${sourceElement}`],
      ]
    : [];
  const godChain = chainSpecs.map(([role, wuxing, relation]): LiuyaoGodChainItem => {
    const matched = references.filter((item) => item.wuxing === wuxing);
    return {
      key: `liuyao:god-chain:${role}`,
      role,
      status: matched.length ? '盘中有对应' : '盘中未见',
      wuxing,
      relation,
      references: matched,
      referenceKeys: matched.map((item) => item.key),
      promptText: `${role}${wuxing}：${relation}；${matched.length ? `盘中对应${matched.map(formatYao).join('、')}` : '盘中未见对应爻'}`,
      ...evidenceText('godChainItem'),
    };
  });
  const traditionalSymbols = Array.from(new Set(references.map((item) => item.sixRelative))).map(
    (relative): LiuyaoTraditionalSymbolFact => {
      const originalText = traditionalRelativeImages[relative] ?? '传统类象未单列';
      return {
        key: `liuyao:traditional-symbol:${relative}`,
        status: '已映射',
        relative,
        positions: references
          .filter((item) => item.sixRelative === relative)
          .map((item) => item.position),
        originalText,
        promptText: `${originalText}，须先结合问题主题。`,
        source: '传统六亲类象表与当前六亲排布',
        ...evidenceText('traditionalSymbol'),
      };
    },
  );
  const structureFacts = buildHexagramStructureFacts(data);
  const generationFact = buildGenerationFact(data);
  const { timingFacts, timingSummaryFact } = buildLiuyaoTimingAndSummary({
    data,
    lineFacts,
    hiddenSpiritFacts,
    structureFacts,
  });
  const { counterEvidenceFacts, counterSummaryFact } = buildLiuyaoCounterAndSummary({
    data,
    candidates,
    selectedCandidate,
    activeYaos,
  });
  const calculationSteps = buildCalculationSteps({
    lineCoverageFact, lineFacts, hiddenSpiritCoverageFact, hiddenSpiritFacts,
    candidates, selectionFact, godChain, counterEvidenceFacts, timingFacts,
  });
  const generation = {
    key: 'liuyao:calculation:generation', stage: '起卦来源核验', status: '已记录',
    result: { method: data.generation!.method, yaos: [...data.yaoArray] },
    promptText: `起卦方式：${data.generation!.method}；六爻值：${data.yaoArray.join('、')}。`,
    limitation: '起卦方式及爻值只记录盘面来源，不单独证明现实结果。',
  };
  const summary = {
    key: 'liuyao:calculation:summary', stage: '证据汇总', status: '已整理',
    result: { lineFactCount: lineFacts.length, candidateCount: candidates.length, counterEvidenceCount: counterEvidenceFacts.length, timingFactCount: timingFacts.length },
    promptText: `逐爻 ${lineFacts.length} 项；用神候选 ${candidates.length} 项；反证 ${counterEvidenceFacts.length} 项；应期条件 ${timingFacts.length} 项。`,
    limitation: '事实数量不能转换为吉凶总分、成功率或固定日期。',
  };
  const steps = [generation, ...calculationSteps, summary];
  const schoolAlgorithms = buildLiuyaoSchoolAlgorithms(
    data,
    lineFacts,
    lines,
    hiddenSpiritFacts,
    selectedCandidate,
    monthBranch,
    dayBranch,
    options.schools,
  );
  return {
    key: 'liuyao:evidence' as const, status: '已计算' as const, topic, monthBranch, dayBranch,
    candidates, selectedCandidate, godChain, traditionalSymbols, structureFacts, lineCoverageFact,
    lineFacts, hiddenSpiritCoverageFact, hiddenSpiritFacts, hiddenSpiritVerdicts, selectionFact, generationFact,
    timingFacts, timingSummaryFact, counterEvidenceFacts, counterSummaryFact,
    ...(schoolAlgorithms.length ? { schoolAlgorithms } : {}),
    calculationSteps: steps,
    limitations: [generation.limitation, ...tables.limitations],
    methodology: [...tables.methodology],
  };
}
