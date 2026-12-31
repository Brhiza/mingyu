import { renderNote } from '../school-algorithms/shared';
import tables from './data/evidence-data.json';
import type { LiuyaoData } from './types';
import type { castYarrow } from './cast';
import type {
  LiuyaoYaoReference,
  LiuyaoUsefulGodCandidate,
  LiuyaoGodChainItem,
  LiuyaoLineFact,
  LiuyaoHiddenSpiritFact,
  LiuyaoGenerationFact,
  LiuyaoLineCoverageFact,
  LiuyaoHiddenSpiritCoverageFact,
  LiuyaoUsefulGodSelectionFact,
  LiuyaoCounterEvidenceFact,
  LiuyaoTimingFact,
  LiuyaoHexagramStructureFact,
  LiuyaoCalculationStep,
} from './evidence-types';

const traditionalTextReplacements = tables.textReplacements.map(([pattern, replacement]) =>
  [new RegExp(pattern, 'g'), replacement] as const,
);

export function conditionLiuyaoTraditionalText(text: string): string {
  return traditionalTextReplacements.reduce((draft, [pattern, replacement]) => draft.replace(pattern, replacement), text);
}

function formatYarrowProcess(yarrow: ReturnType<typeof castYarrow>): string {
  const { header, line, change } = tables.generation.yarrow;
  return [
    renderNote(header, { model: yarrow.samplingModel }),
    ...yarrow.lines.map(({ changes, value }, index) => renderNote(line, {
      position: index + 1, value,
      changes: changes.map((step, turn) => renderNote(change, { ...step, turn: turn + 1 })).join('；'),
    })),
  ].join('；');
}

export function formatYao({ source, position, sixRelative, branch, wuxing, changedYao }: LiuyaoYaoReference) {
  const changed = changedYao
    ? `→${changedYao.sixRelative}${changedYao.branch}${changedYao.wuxing}${changedYao.relations.length ? `（${changedYao.relations.join('、')}）` : changedYao.isVoid ? '（变爻空亡）' : ''}${changedYao.direction ? `（${changedYao.direction}）` : ''}`
    : '';
  return `${source}${position}爻${sixRelative}${branch}${wuxing}${changed}`;
}

export function formatHexagramRelations(relations: LiuyaoData['hexagramRelations']) {
  return [
    relations?.original ? `主卦${relations.original}` : '',
    relations?.changed ? `变卦${relations.changed}` : '',
    relations?.transition,
  ].filter(Boolean).join('；');
}

export function buildHexagramStructureFacts(data: LiuyaoData): LiuyaoHexagramStructureFact[] {
  const { hexagram, fanfu, special, chaotic, day, month, hexagramSanhe, chaoticDefault } = tables.structure;
  const inHexagramSanhe = data.sanheInHexagramAll;
  const rows = [
    { ...hexagram, text: formatHexagramRelations(data.hexagramRelations) },
    ...[...(data.fanfuRelations?.fanyin ?? []), ...(data.fanfuRelations?.fuyin ?? [])].map((item, index) => ({
      ...fanfu, key: `fanfu:${index + 1}:${item.kind}:${item.scope}`, text: `${item.label}：${item.description}`,
    })),
    {
      ...special,
      key: `special:${data.specialPattern}`,
      text: data.specialPattern && [data.specialPattern, data.specialAdvice].filter(Boolean).join('：'),
    },
    {
      ...chaotic,
      text: !data.specialPattern && (data.isChaotic || data.chaoticReason) &&
        (data.chaoticReason || chaoticDefault),
    },
    { ...day, text: data.sanheWithDay?.description },
    { ...month, text: data.sanheWithMonth?.description },
    ...inHexagramSanhe.map((item, index) => ({
      ...hexagramSanhe,
      key: inHexagramSanhe.length > 1 ? `sanhe-hexagram:${index + 1}:${item.group}` : hexagramSanhe.key,
      text: item.description,
    })),
  ];
  return rows.flatMap(({ key, kind, sources, text }) => text && text.trim() ? [{
    key: `liuyao:structure:${key}`, kind: kind as LiuyaoHexagramStructureFact['kind'], status: '已计算',
    originalText: text, promptText: conditionLiuyaoTraditionalText(text), sources: [...sources],
    limitation: tables.factText.hexagramStructure.limitation as LiuyaoHexagramStructureFact['limitation'],
  }] : []);
}

export function buildGenerationFact(data: LiuyaoData): LiuyaoGenerationFact {
  const { method, yarrow, coinSource, coinThrows: recorded, timeCast } = data.generation!;
  const coinThrows = (recorded ?? []).map(({ coins, total }) => ({ coins: [...coins] as typeof coins, total }));
  const specs = tables.generation;
  let methodLabel: string, detail: string, source: string;
  let recordedLineCount = data.yaoArray.length;
  if (method === 'yarrow') {
    const spec = specs.yarrow;
    methodLabel = yarrow?.splitSource === 'mixed' ? spec.mixed
      : yarrow?.splitSource === 'user-record' ? spec.recorded : spec.simulated;
    detail = formatYarrowProcess(yarrow!);
    recordedLineCount = yarrow!.lines.length;
    source = spec.source;
  } else if (method === 'coins') {
    const spec = specs.coins;
    const fromUser = coinSource === 'user-record';
    methodLabel = spec.label;
    source = fromUser ? spec.recordedSource : spec.simulatedSource;
    recordedLineCount = coinThrows.length;
    const lines = coinThrows.map(({ coins, total }, index) => renderNote(spec.line, {
      position: index + 1, coins: coins.join('+'), total, name: spec.names[total],
    }));
    detail = `${fromUser ? spec.recordedDetail : spec.simulatedDetail}；${lines.join('；')}`;
  } else if (method === 'time') {
    if (!timeCast) throw new Error('六爻时间起卦缺少农历年月日时取数记录。');
    const spec = specs.time;
    ({ label: methodLabel, source } = spec);
    detail = renderNote(spec.detail, {
      ...timeCast,
      leapLabel: timeCast.isLeapMonth ? '闰' : '',
      yaos: data.yaoArray.join('、'),
    });
  } else {
    const spec = specs.manual;
    ({ label: methodLabel, source } = spec);
    detail = renderNote(spec.detail, { yaos: data.yaoArray.join('、') });
  }
  return {
    key: `generation:liuyao:${method}`, status: '可核验', method, methodLabel,
    yaoValues: [...data.yaoArray], coinThrows,
    ...(method === 'yarrow' ? { yarrow } : {}),
    ...(method === 'time' && timeCast ? { timeCast } : {}),
    expectedLineCount: 6, recordedLineCount, promptText: `起卦方式为${methodLabel}；${detail}`,
    sources: [source, specs.source], limitation: tables.factText.generation.limitation as LiuyaoGenerationFact['limitation'],
  };
}

export function buildCalculationSteps(params: {
  lineCoverageFact: LiuyaoLineCoverageFact;
  lineFacts: LiuyaoLineFact[];
  hiddenSpiritCoverageFact: LiuyaoHiddenSpiritCoverageFact;
  hiddenSpiritFacts: LiuyaoHiddenSpiritFact[];
  candidates: LiuyaoUsefulGodCandidate[];
  selectionFact: LiuyaoUsefulGodSelectionFact;
  godChain: LiuyaoGodChainItem[];
  counterEvidenceFacts: LiuyaoCounterEvidenceFact[];
  timingFacts: LiuyaoTimingFact[];
}): LiuyaoCalculationStep[] {
  const {
    lineCoverageFact, lineFacts, hiddenSpiritCoverageFact, hiddenSpiritFacts, candidates,
    selectionFact, godChain, counterEvidenceFacts, timingFacts,
  } = params;
  const step = (
    id: keyof typeof tables.steps,
    ready: boolean,
    inputs: LiuyaoCalculationStep['inputs'],
    result: LiuyaoCalculationStep['result'],
    promptText: string,
    sources?: string[],
  ): LiuyaoCalculationStep => {
    const spec = tables.steps[id];
    return {
      key: 'liuyao:calculation:' + id, stage: spec.stage as LiuyaoCalculationStep['stage'],
      status: ready ? '已计算' : '资料不足', inputs, result, promptText,
      sources: sources ?? ('sources' in spec ? [...spec.sources] : []),
      dependsOnStepKeys: spec.dependsOn.map((dependency) => 'liuyao:calculation:' + dependency),
      limitation: tables.factText.calculationStep.limitation as LiuyaoCalculationStep['limitation'],
    };
  };
  return [
    step('lines', lineCoverageFact.status === '完整',
      { expectedPositions: lineCoverageFact.expectedPositions.map(String), recordedLineCount: lineFacts.length },
      {
        coverageStatus: lineCoverageFact.status,
        actualPositions: lineCoverageFact.actualPositions.map(String),
        missingPositions: lineCoverageFact.missingPositions.map(String),
      },
      `${lineCoverageFact.promptText}；已形成${lineFacts.length}项逐爻纳甲、世应、月日与动变事实`,
      ['起卦六个爻值', ...lineCoverageFact.sources, '逐爻纳甲与动变计算']),
    step('hidden-spirits', hiddenSpiritCoverageFact.status !== '字段缺失',
      { lineFactCount: lineFacts.length },
      { coverageStatus: hiddenSpiritCoverageFact.status, hiddenSpiritFactCount: hiddenSpiritFacts.length },
      hiddenSpiritCoverageFact.promptText,
      hiddenSpiritCoverageFact.sources),
    step('candidates', selectionFact.status === '已选定候选',
      { candidateCount: candidates.length, candidateKeys: candidates.map((item) => item.key) },
      {
        selectionStatus: selectionFact.status,
        matchedCandidateCount: candidates.filter((item) => item.status === '已匹配').length,
        selectedCandidateKey: selectionFact.selectedCandidateKey ?? '无',
      },
      selectionFact.promptText,
      selectionFact.sources),
    step('god-chain', godChain.length > 0,
      { selectionStatus: selectionFact.status },
      { godChainFactCount: godChain.length, roles: godChain.map((item) => item.role) },
      godChain.length
        ? `按所选候选五行建立${godChain.map((item) => item.role).join('、')}作用链`
        : '当前没有可用候选，未强定原神、忌神与仇神'),
    step('counter-timing', true,
      { candidateCount: candidates.length, lineFactCount: lineFacts.length },
      { counterEvidenceCount: counterEvidenceFacts.length, timingFactCount: timingFacts.length },
      `逐项核验候选限制${counterEvidenceFacts.length}项，并记录应期触发与边界${timingFacts.length}项`),
  ];
}
