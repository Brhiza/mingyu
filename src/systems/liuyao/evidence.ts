import { matchRules } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import tables from './data/evidence-data.json';
import { indexLiuyaoLines } from './line-index';
import type { LiuyaoChart } from './chart';
import type { LiuyaoData, LiuyaoYaoDetail } from './types';
import { yarrowSamplingModels, type castYarrow } from './cast';
import { isKe, isSheng } from './relations';
import { evidenceText } from './evidence-text';
import {
  getChangeRelations, buildReferences, buildLineFacts, buildHiddenSpiritFacts,
  buildLineCoverageFact, buildHiddenSpiritCoverageFact,
} from './line-evidence';
import { buildLiuyaoSchoolAlgorithms } from './school-evidence';
import type {
  LiuyaoEvidenceTopic, LiuyaoGodRole, LiuyaoEvidenceOptions,
  LiuyaoYaoReference, LiuyaoUsefulGodCandidate, LiuyaoGodChainItem,
  LiuyaoTraditionalSymbolFact, LiuyaoLineFact, LiuyaoHiddenSpiritFact,
  LiuyaoGenerationFact, LiuyaoLineCoverageFact, LiuyaoHiddenSpiritCoverageFact,
  LiuyaoUsefulGodSelectionFact, LiuyaoCounterEvidenceFact, LiuyaoCounterSummaryFact,
  LiuyaoTimingFact, LiuyaoHexagramStructureFact, LiuyaoTimingSummaryFact,
  LiuyaoCalculationStep,
} from './evidence-types';
export type * from './evidence-types';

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

const traditionalRelativeImages: Readonly<Record<string, string>> = tables.TRADITIONAL_RELATIVE_IMAGES;
const traditionalTextReplacements = tables.textReplacements.map(([pattern, replacement]) =>
  [new RegExp(pattern, 'g'), replacement] as const,
);

export function conditionLiuyaoTraditionalText(text: string): string {
  return traditionalTextReplacements.reduce((draft, [pattern, replacement]) => draft.replace(pattern, replacement), text);
}

function formatYao({ source, position, sixRelative, branch, wuxing, changedYao }: LiuyaoYaoReference) {
  const changed = changedYao
    ? `→${changedYao.sixRelative}${changedYao.branch}${changedYao.wuxing}${changedYao.relations.length ? `（${changedYao.relations.join('、')}）` : changedYao.isVoid ? '（变爻空亡）' : ''}${changedYao.direction ? `（${changedYao.direction}）` : ''}`
    : '';
  return `${source}${position}爻${sixRelative}${branch}${wuxing}${changed}`;
}

function formatHexagramRelations(relations: LiuyaoData['hexagramRelations']) {
  return [
    relations?.original ? `主卦${relations.original}` : '',
    relations?.changed ? `变卦${relations.changed}` : '',
    relations?.transition,
  ].filter(Boolean).join('；');
}

function buildHexagramStructureFacts(data: LiuyaoData): LiuyaoHexagramStructureFact[] {
  const { hexagram, fanfu, special, chaotic, day, month, chaoticDefault } = tables.structure;
  const rows = [
    { ...hexagram, text: formatHexagramRelations(data.hexagramRelations) },
    ...[...(data.fanfuRelations?.fanyin ?? []), ...(data.fanfuRelations?.fuyin ?? [])].map((item, index) => ({
      ...fanfu, key: `fanfu:${index + 1}:${item.kind}:${item.scope}`, text: `${item.label}：${item.description}`,
    })),
    { ...special, key: `special:${data.specialPattern}`,
      text: data.specialPattern && [data.specialPattern, data.specialAdvice].filter(Boolean).join('：') },
    { ...chaotic, text: !data.specialPattern && (data.isChaotic || data.chaoticReason) &&
      (data.chaoticReason || chaoticDefault) },
    { ...day, text: data.sanheWithDay?.description },
    { ...month, text: data.sanheWithMonth?.description },
  ];
  return rows.flatMap(({ key, kind, sources, text }) => text && text.trim() ? [{
    key: `liuyao:structure:${key}`, kind: kind as LiuyaoHexagramStructureFact['kind'], status: '已计算',
    originalText: text, promptText: conditionLiuyaoTraditionalText(text), sources: [...sources],
    limitation: tables.factText.hexagramStructure.limitation as LiuyaoHexagramStructureFact['limitation'],
  }] : []);
}

const generatingElement = new Map(tables.ELEMENTS.flatMap((element) =>
  tables.ELEMENTS.filter((target) => isSheng(element, target)).map((target) => [target, element] as const),
));
const controllingElement = new Map(tables.ELEMENTS.flatMap((element) =>
  tables.ELEMENTS.filter((target) => isKe(element, target)).map((target) => [target, element] as const),
));

type CandidateSpec = { label: string; reason: string; position?: number; relative?: string };
const relativeCandidates: Partial<Record<LiuyaoEvidenceTopic, readonly CandidateSpec[]>> = tables.relativeCandidates;
const roleCandidates = tables.roleCandidates as Record<'general' | 'ganqing' | 'guaishen', Array<['isWorld' | 'isResponse', string, string]>>;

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
  const roles = topic === 'shiye' || topic === 'caifu' ? [] :
    topic === 'ganqing' || topic === 'guaishen' ? roleCandidates[topic] : roleCandidates.general;
  const specs: CandidateSpec[] = [...fixed ?? []];
  for (const [role, label, reason] of roles) {
    const line = lines[role];
    if (line) specs.push({ label, position: line.position, reason });
  }
  if (!fixed && topic !== 'ganqing') {
    specs.push(...data.yaosDetail.filter((line) => line.isChanging && !line.isWorld && !line.isResponse)
      .slice(0, 2).map(({ position }) => ({
        label: `动爻触发第${position}爻`, position, reason: '动爻作为事件变化触发点，并回扣世应主线。',
      })));
  }
  return specs;
}

function buildGenerationFact(data: LiuyaoData): LiuyaoGenerationFact {
  const { method, yarrow, coinSource, coinThrows: recorded } = data.generation!;
  const coinThrows = (recorded ?? []).map(({ coins, total }) => ({ coins: [...coins] as typeof coins, total }));
  const specs = tables.generation;
  let methodLabel: string, detail: string, source: string;
  let recordedLineCount = data.yaoArray.length;
  if (method === 'yarrow') {
    const spec = specs.yarrow;
    methodLabel = yarrow?.splitSource === 'mixed' ? spec.mixed
      : yarrow?.samplingModel === yarrowSamplingModels['user-record'] ? spec.recorded : spec.simulated;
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
  } else {
    const spec = specs[method === 'manual' ? 'manual' : 'time'];
    ({ label: methodLabel, source } = spec);
    detail = renderNote(spec.detail, { yaos: data.yaoArray.join('、') });
  }
  return {
    key: `generation:liuyao:${method}`, status: '可核验', method, methodLabel,
    yaoValues: [...data.yaoArray], coinThrows, ...(method === 'yarrow' ? { yarrow } : {}),
    expectedLineCount: 6, recordedLineCount, promptText: `起卦方式为${methodLabel}；${detail}`,
    sources: [source, specs.source], limitation: tables.factText.generation.limitation as LiuyaoGenerationFact['limitation'],
  };
}

function buildCalculationSteps(params: {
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
  const { lineCoverageFact, lineFacts, hiddenSpiritCoverageFact, hiddenSpiritFacts, candidates,
    selectionFact, godChain, counterEvidenceFacts, timingFacts } = params;
  const step = (id: keyof typeof tables.steps, ready: boolean, inputs: LiuyaoCalculationStep['inputs'],
    result: LiuyaoCalculationStep['result'], promptText: string, sources?: string[],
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

export function analyzeLiuyaoEvidence(data: LiuyaoChart, options: LiuyaoEvidenceOptions = {}) {
  const topic = options.topic ?? 'general';
  const monthBranch = data.ganzhi.month.charAt(1);
  const dayBranch = data.ganzhi.day.charAt(1);
  const lines = indexLiuyaoLines(data.yaosDetail);
  const { visible, hidden, activeYaos } = buildReferences(data, monthBranch, dayBranch, lines.byPosition);
  const references = [...visible, ...hidden];
  const lineFacts = buildLineFacts(data, monthBranch, dayBranch, visible);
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
    Boolean(options.usefulGodRelative) || topic === 'shiye' || topic === 'caifu';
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
  const sourceElement = generatingElement.get(usefulElement) ?? '';
  const tabooElement = controllingElement.get(usefulElement) ?? '';
  const enemyElement = generatingElement.get(tabooElement) ?? '';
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
  const timingFacts: LiuyaoTimingFact[] = [];
  const addTimingFact = (
    id: string, type: LiuyaoTimingFact['type'], owners: readonly { key: string }[],
    promptText: string, sources: string[],
  ) => timingFacts.push({
    key: `liuyao:timing:${id}`, type, sourceStatus: '由盘面生成',
    ownerFactKeys: owners.map((item) => item.key), promptText, sources, limitation: tables.factText.timing.limitation as LiuyaoTimingFact['limitation'],
  });
  const movingLines = lineFacts.filter((item) => item.activity === '明动');
  if (movingLines.length) {
    const movingText = movingLines.map(({ position, sixRelative, najia, changedYao }) =>
      `第${position}爻${sixRelative}${najia.branch}发动${changedYao ? `化${changedYao.sixRelative}${changedYao.branch}` : ''}`,
    );
    addTimingFact(`changing-line:${movingLines.map((item) => item.position).join('-')}`,
      '动爻触发', movingLines, `动爻触发：${movingText.join('、')}`, ['当前逐爻明动与变爻事实']);
  }
  const voidLineFacts = lineFacts.filter((item) => item.isVoid || item.changedYao?.isVoid);
  const voidHiddenFacts = hiddenSpiritFacts.filter((item) => item.isVoid);
  const voidOwners = [...voidLineFacts, ...voidHiddenFacts];
  if (voidOwners.length) {
    const voidLocations = [
      ...voidLineFacts.flatMap(({ isVoid, position, najia, changedYao }) => [
        ...(isVoid ? [`第${position}爻${najia.branch}`] : []),
        ...(changedYao?.isVoid ? [`第${position}爻变爻${changedYao.branch}`] : []),
      ]),
      ...voidHiddenFacts.map(({ position, najia }) => `第${position}爻伏神${najia.branch}`),
    ];
    addTimingFact('void', '空亡填实', voidOwners,
      `旬空${data.voidBranches.join('、')}命中${voidLocations.join('、')}（待出空或冲实）`,
      ['日柱旬空地支', '本卦、变爻与伏神空亡标记']);
  }
  if (hiddenSpiritFacts.length) {
    addTimingFact('hidden-spirit', '伏神透出', hiddenSpiritFacts, '伏神待透出、飞神受冲或得月日生扶触发',
      ['伏神与飞神配对事实', '伏神透出及得助触发口径']);
  }
  const fanfuFacts = structureFacts.filter((item) => item.kind === '反吟伏吟');
  if (fanfuFacts.length) {
    addTimingFact('fanfu', '反吟伏吟节奏', fanfuFacts, '反吟伏吟取反复、停滞节奏', ['当前反吟伏吟结构事实']);
  }
  if (!movingLines.length) {
    addTimingFact('static', '静卦边界', lineFacts, '静卦以世应用神与月日旺衰为主要依据', ['当前六爻动静状态']);
  }
  const timingSummaryFact: LiuyaoTimingSummaryFact = {
    key: 'liuyao:timing-summary',
    status: timingFacts.some((item) => !['静卦边界', '期限边界'].includes(item.type))
      ? '已提供触发条件'
      : '仅有边界',
    factKeys: timingFacts.map((item) => item.key),
    promptText: `应期状态：已记录${timingFacts.length}项触发与边界条件，未给期限时不换算唯一日期`,
    ...evidenceText('timingSummary'),
  };
  const counterEvidenceFacts: LiuyaoCounterEvidenceFact[] = candidates
    .filter((candidate) => candidate.constraints.length > 0)
    .map((candidate, candidateIndex) => {
      const detail = candidate.constraints.join('、');
      return {
        key: `liuyao:counter:${candidateIndex + 1}`,
        ownerCandidateKey: candidate.key,
        candidateLabel: candidate.label,
        status: '已触发' as const,
        detail,
        referenceKeys: candidate.referenceKeys,
        promptText: `${candidate.label}限制：${detail}`,
        ...evidenceText('counterEvidence'),
      };
    });

  // 结构化用神反证补充：1) 忌神明动/暗动克制用神（含贪生忘克通关与忌神自损救应核验）
  const focusCandidate = selectedCandidate ?? candidates[0] ?? null;
  const focusElem = focusCandidate?.references[0]?.wuxing ?? '';
  if (focusCandidate && focusElem) {
    const focusPositions = new Set(
      focusCandidate.references.filter((r) => r.source === '本卦').map((r) => r.position),
    );
    const activeTabooYaos = activeYaos.filter(
      (y) => !focusPositions.has(y.position) && isKe(y.wuxing, focusElem),
    );
    const activeSourceYaos = activeYaos.filter(
      (y) => !focusPositions.has(y.position) && isSheng(y.wuxing, focusElem),
    );
    if (activeTabooYaos.length) {
      const impaired = activeTabooYaos.map((yao) => {
        const relations = getChangeRelations(yao);
        return matchRules(yao, [
          { when: () => relations.includes('回头克'), produce: '化回头克' },
          { when: (line) => line.changeDirection === '化退神', produce: '化退神' },
          { when: (line) => relations.includes('化空') || Boolean(line.changedYao?.isVoid), produce: '化空' },
          { when: (line) => line.changedLifeStage === '绝', produce: '化绝' },
          { when: (line) => Boolean(line.isMonthBreak), produce: '月破' },
          { when: (line) => line.isVoid, produce: '旬空' },
        ]);
      });
      const describeMove = (line: LiuyaoYaoDetail) =>
        `第${line.position}爻${line.sixRelative}${line.najiaDizhi}${line.wuxing}${line.isChanging ? '明动' : '暗动'}`;
      const tabooDesc = activeTabooYaos.map((line, index) => {
        const tags = impaired[index];
        return describeMove(line) + (tags.length ? `（自身见${tags.join('、')}，克力受限）` : '');
      }).join('、');
      const mitigationParts: string[] = [];
      if (activeSourceYaos.length) {
        mitigationParts.push(`原神${activeSourceYaos.map(describeMove).join('、')}同动形成贪生忘克通关，克制可转为连续相生`);
      }
      const allSelfImpaired = impaired.every((tags) => tags.length > 0);
      if (allSelfImpaired) {
        mitigationParts.push('发动忌神皆带空破退克等自损，直接克伤之力打折');
      }
      const detail = mitigationParts.length
        ? `忌神${tabooDesc}克制${focusCandidate.label}；但见救应：${mitigationParts.join('；')}`
        : `忌神${tabooDesc}克制${focusCandidate.label}，且盘面未见原神同动通关或忌神自损救应`;
      counterEvidenceFacts.push({
        key: 'liuyao:counter:taboo-active',
        ownerCandidateKey: focusCandidate.key,
        candidateLabel: `${focusCandidate.label}忌神动克`,
        status: '已触发',
        detail,
        referenceKeys: activeTabooYaos.map((y) => `liuyao:reference:line:${y.position}`),
        promptText: `${focusCandidate.label}忌神动克反证：${detail}`,
        ...evidenceText('counterEvidence', "tabooActive"),
      });
    }
  }

  // 2) 整卦六冲、反吟、伏吟结构级反证约束
  const isSixClashWhole =
    data.hexagramRelations?.original === '六冲卦' ||
    data.hexagramRelations?.changed === '六冲卦' ||
    Boolean(data.hexagramRelations?.transition?.includes('变六冲'));
  if (isSixClashWhole) {
    const clashSummary = formatHexagramRelations(data.hexagramRelations);
    counterEvidenceFacts.push({
      key: 'liuyao:counter:structure:six-clash',
      ownerCandidateKey: focusCandidate?.key ?? 'liuyao:structure',
      candidateLabel: '整卦六冲约束',
      status: '已触发',
      detail: `${clashSummary}（传统口径下谋求久稳、合作婚姻等忌六冲主散；唯近病、脱困、解纷等例外）`,
      referenceKeys: focusCandidate?.referenceKeys ?? [],
      promptText: `整卦六冲反证：${clashSummary}（久谋图稳忌冲散，近病解纷等例外）`,
      ...evidenceText('counterEvidence', "sixClash"),
    });
  }
  const fanfuLabels = data.fanfuRelations?.labels ?? [];
  if (fanfuLabels.length) {
    counterEvidenceFacts.push({
      key: 'liuyao:counter:structure:fanfu',
      ownerCandidateKey: focusCandidate?.key ?? 'liuyao:structure',
      candidateLabel: '反吟伏吟约束',
      status: '已触发',
      detail: `${fanfuLabels.join('、')}（传统口径主事态反复或呻吟停滞，须并用神旺衰辨轻重）`,
      referenceKeys: focusCandidate?.referenceKeys ?? [],
      promptText: `反吟伏吟反证：${fanfuLabels.join('、')}（主反复或停滞，须并用神旺衰核验）`,
      ...evidenceText('counterEvidence', "fanfu"),
    });
  }
  const counterSummaryFact: LiuyaoCounterSummaryFact = {
    key: 'liuyao:counter-summary',
    status: counterEvidenceFacts.length ? '有明确反证' : '未见明确反证',
    factKeys: counterEvidenceFacts.map((item) => item.key),
    promptText: counterEvidenceFacts.length
      ? `当前${counterEvidenceFacts.length}项候选限制已逐项记录，须与支持证据同时核验`
      : '当前候选未见明确空破墓退限制，但仍须核实现实风险',
    ...evidenceText('counterSummary'),
  };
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
    lineFacts, hiddenSpiritCoverageFact, hiddenSpiritFacts, selectionFact, generationFact,
    timingFacts, timingSummaryFact, counterEvidenceFacts, counterSummaryFact,
    ...(schoolAlgorithms.length ? { schoolAlgorithms } : {}),
    calculationSteps: steps,
    limitations: [generation.limitation, ...tables.limitations],
    methodology: [...tables.methodology],
  };
}
