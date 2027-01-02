import { formatCappedList } from '../shared/list-format';
import { nowWholeSecondIso } from '../../core/whole-second-iso';
import { asRec, asStr, field, labelAt, names, records } from './read-chart';
import { formatSections, fillTemplate } from '../shared/declarative';
import copy from './data/assembly-copy.json';
import type { BaziZiweiAlignmentOutcome } from '../bazi-ziwei-alignment';
import {
  formatCorroborationSection,
  type BaziZiweiCorroborationResult,
} from '../bazi-ziwei-corroboration';
import { getSolarYmdDaySixtyCycle } from '../calendar';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { formatCivilDateTime, formatFixedTimezoneOffset } from '../shared/fixed-offset-time';
import { parseQuestionContext } from '../question-context';
import { formatPromptQuestion, joinPromptQuestion, promptInlineValue, quoteBodyQuestionHeadings, quotePromptSubheadings } from '../../prompt/prompt-question';
import {
  evaluateHecanCorroborations,
  formatPairedCorroborationSection,
} from './corroboration';
import {
  buildCrossTopicMatrix,
  buildEvidenceCard,
  buildMultiHecanTopicFocus,
  extractHecanAnchor,
  inferHecanBirthFromMap,
  readHecanBirth,
  resolveHecanReferenceDate,
  resolveHecanIsMinor,
  sanitizeHecanMinorText,
  splitTopHeadingBlocks,
  SYSTEM_TERM_MAP,
} from './evidence';
import {
  HECAN_SYSTEM_MAP,
  normalizeHecanSystems,
  type HecanComputedEntry,
  type HecanOmittedEntry,
  type HecanPersonMeta,
  type HecanPromptPrefs,
  type HecanSystemId,
  type MultiHecanResult,
} from './meta';

const timedSystems = new Set(copy.timedSystems);

function formatBirthSummary(person: HecanPersonMeta): string {
  if (person.birthSummaryLine) return person.birthSummaryLine;
  const b = person.birth;
  if (!b) return '未提供详细出生说明';
  const cal = b.calendar === 'lunar' ? '农历' : '公历';
  const leap = cal === '农历' && b.isLeapMonth ? '闰' : '';
  const datePart = `${cal}${b.year}年${leap}${b.month}月${b.day}日`;
  let timePart = b.timeLabel || '未知时辰';
  if (typeof b.hour === 'number' && typeof b.minute === 'number') {
    timePart = `${String(b.hour).padStart(2, '0')}:${String(b.minute).padStart(2, '0')}${b.useTrueSolarTime ? '（真太阳时校正）' : ''}`;
  }
  const placePart = b.birthPlace?.trim() ? ` · ${b.birthPlace.trim()}` : '';
  return `${datePart} ${timePart}${placePart}`;
}

function formatBaziZiweiAlignmentSection(
  alignment: BaziZiweiAlignmentOutcome,
  baziData: Record<string, unknown> | undefined,
  ziweiData: Record<string, unknown> | undefined,
): string {
  if (alignment.kind === 'exact') return '';

  if (alignment.kind === 'incompatible') {
    return [
      '【时间对齐提醒】',
      `${alignment.reason} ${copy.incompatibleAlignment}`,
    ].join('\n');
  }

  const bzSegments = records(field(baziData?.unknown, 'segments'));
  const zwCandidates = records(field(ziweiData?.unknown, 'candidates'));
  const validSpan = (start: number, end: number) => Number.isFinite(start) && Number.isFinite(end) && end > start;
  const totalSeconds = Math.round(
    alignment.candidates.reduce((sum, item) => sum + (validSpan(item.startTimestamp, item.endTimestamp) ? item.endTimestamp - item.startTimestamp : 0), 0) / 1000,
  );
  const rows = alignment.candidates.map((item, idx) => {
    const seg = bzSegments[item.baziIndex];
    const pillars = asRec(seg?.pillars);
    const pillarStr = ['year', 'month', 'day', 'hour']
      .map((k) => labelAt(pillars?.[k], 'ganZhi'))
      .filter(Boolean)
      .join(' ');
    const pattern = labelAt(seg?.patternOverview, 'pattern');

    const zwChart = asRec(zwCandidates[item.ziweiIndex]?.chart);
    const zwNatal = asRec(zwChart?.natal);
    const zwMing = records(zwNatal?.palaces).find((palace) => palace?.name === '命宫');
    const zwMingStars = names(zwMing?.majorStars).join('、') || '空宫借对宫';
    const zwSummary = zwNatal
      ? `命宫${asStr(zwNatal.soulBranch)}(${zwMingStars})·${asStr(zwNatal.fiveElementsClass)}`
      : `紫微候选#${item.ziweiIndex}`;

    const hasSpan = validSpan(item.startTimestamp, item.endTimestamp);
    const localStart = hasSpan ? formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(item.startTimestamp), item.timezone)).replace('T', ' ') : '时间待核';
    const localEnd = hasSpan ? formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(item.endTimestamp), item.timezone)).replace('T', ' ') : '时间待核';
    const tzLabel = `UTC${formatFixedTimezoneOffset(item.timezone)}`;
    return `- 交集段 ${idx}：[${localStart}, ${localEnd}) ${tzLabel}｜八字段#${item.baziIndex}[${pillarStr || '-'}${pattern ? `·${pattern}` : ''}] ｜ 紫微候选#${item.ziweiIndex}[${zwSummary}]`;
  });

  return [
    '【出生时间交集】',
    `按真实时间半开区间 [起, 止) 对齐八字（${bzSegments.length} 段）与紫微（${zwCandidates.length} 候选），共得 ${alignment.candidates.length} 个有效交集段（覆盖 ${totalSeconds} 秒），只组合实际时间重叠而不作笛卡尔交叉。`,
    copy.candidateAlignment,
    ...rows,
  ].join('\n');
}

function formatBaziZiweiSupplementaryBalanceLines(
  corroboration: BaziZiweiCorroborationResult | undefined,
): string {
  if (!corroboration) return '';
  const bal = corroboration.crossSystemBalance;
  const lines = [
    ...bal.complements.map(
      (item) =>
        `- [八字×紫微互补·${item.topic}] ${item.baziSignal}｜${item.ziweiSignal}｜互补边界：${item.condition}`,
    ),
    ...bal.incomparable.map(
      (reason) => `- [八字×紫微因输入不足无法比较] ${reason}`,
    ),
  ];
  return lines.join('\n');
}

function buildMultiHecanContract(params: {
  computedSystems: readonly HecanSystemId[];
  question: string;
  parsedQuestion?: ReturnType<typeof parseQuestionContext>;
  alignmentStatus: 'exact' | 'candidates' | 'incompatible' | 'none';
  hasUnknownTime: boolean;
  hasExactBaziZiweiBalance: boolean;
  hasAnyCorroboration: boolean;
  hasUnpairedSystems: boolean;
  includeClassics: boolean;
  isMinor: boolean;
  promptPrefs?: HecanPromptPrefs;
}): string {
  const { computedSystems, question, parsedQuestion, alignmentStatus, hasUnknownTime,
    hasExactBaziZiweiBalance, hasAnyCorroboration, hasUnpairedSystems, includeClassics, isMinor, promptPrefs } = params;
  const custom = promptPrefs?.customFramework?.trim();
  const customSection = custom ? `【用户自定义规则框架】\n${quotePromptSubheadings(custom)}` : '';
  if (promptPrefs?.enableContract === false) return customSection;

  const termRules = computedSystems.map((id) => SYSTEM_TERM_MAP[id]).join('、');
  const parsed = parsedQuestion ?? (question ? parseQuestionContext(question) : undefined);
  const topic = parsed?.inferredTopic ?? 'general';
  const secondaryTopic = parsed?.allTopics?.find((t) => t !== 'general' && t !== topic);
  const topicFocus = buildMultiHecanTopicFocus(
    topic,
    computedSystems,
    hasAnyCorroboration,
    hasUnpairedSystems,
    isMinor,
    secondaryTopic,
  );

  const isMulti = computedSystems.length >= 2;
  const concise = promptPrefs?.replyStyle === 'concise';
  const unresolved = hasUnknownTime || alignmentStatus === 'candidates';
  const scope = hasExactBaziZiweiBalance ? copy.scope.exact : copy.scope.paired;
  const unpaired = hasUnpairedSystems ? copy.scope.unpaired : '';
  const pairedFormat = concise ? copy.pairedConcise : copy.pairedStandard;
  const outputFormat = unresolved ? copy.candidates
    : alignmentStatus === 'incompatible' ? copy.incompatible
    : !isMulti ? copy.single
    : hasAnyCorroboration ? pairedFormat.replace('{scope}', scope).replace('{unpaired}', unpaired)
    : concise ? copy.unpairedConcise : copy.unpairedStandard;

  const evidenceGateRule = unresolved ? copy.evidenceGate.candidates
    : alignmentStatus === 'incompatible' ? copy.evidenceGate.incompatible
    : hasAnyCorroboration ? copy.evidenceGate.paired.replace('{exact}', hasExactBaziZiweiBalance ? copy.evidenceGate.exact : '')
    : copy.evidenceGate.unpaired;

  const rules = [
    ...copy.contractRules,
    evidenceGateRule,
    `术语独立不串味：本次仅涉及 ${termRules}；各体系按自身术语独立阐释，不混用或自创等价换算，用大白话直译结论。`,
    !includeClassics && copy.noClassics,
    topicFocus,
    outputFormat,
  ].filter(Boolean);

  return formatSections([
    { title: '解读与交付契约', lines: rules.map((line, i) => `${i + 1}. ${line}`) },
    { lines: [customSection] },
  ]);
}

export function assembleFullHecanResult(params: {
  person: HecanPersonMeta;
  selectedSystems: readonly HecanSystemId[];
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
  question: string;
  options?: {
    flowYear?: number | null;
    referenceTime?: string;
    currentTime?: string;
    includeClassics?: boolean;
    promptPrefs?: HecanPromptPrefs;
  };
}): MultiHecanResult {
  const { person, computedMap, omitted, options } = params;
  const selectedSystems = normalizeHecanSystems(params.selectedSystems);
  const computedSystems = selectedSystems.filter((id) => Boolean(computedMap[id]));
  const flowYear = options?.flowYear ?? null;
  const cleanQuestion =
    (params.question.trim() ? params.question : '') ||
    copy.defaultQuestion;

  const anchors: Partial<Record<HecanSystemId, string>> = {};
  for (const id of computedSystems) {
    anchors[id] = extractHecanAnchor(id, computedMap[id]!.result.data);
  }

  const baziRaw = asRec(computedMap.bazi?.result.data);
  const ziweiRaw = asRec(computedMap.ziwei?.result.data);
  const baziChart = asRec(baziRaw?.chart);

  const bundle = evaluateHecanCorroborations({ computedSystems, computedMap });
  const { alignment, baziZiwei: corroboration, baziZiweiError, crossResonance, pairedCorroborations, pairedSystems, unpairedSystems } = bundle;

  const hasUnknownTime =
    alignment?.kind === 'candidates' ||
    Boolean(computedMap.bazi && baziRaw && !baziChart && baziRaw.unknown) ||
    Boolean(computedMap.ziwei && ziweiRaw && 'unknown' in ziweiRaw);
  const hasIncompatibleAlignment = alignment?.kind === 'incompatible';

  const describe = (id: HecanSystemId) => HECAN_SYSTEM_MAP.get(id)?.label ?? id;
  const selectedLabels = selectedSystems.map(describe);
  const computedLabels = computedSystems.map(describe);
  const genderText = person.gender === 'male' || person.gender === 'female' ? copy.gender[person.gender] : '未指定';

  const baziDayGanZhi = baziChart ? asStr(field(baziChart, 'pillars', 'day', 'ganZhi')) : '';
  const ziweiEffectiveDate = ziweiRaw && !('unknown' in ziweiRaw) ? asStr(field(ziweiRaw, 'basis', 'effectiveDate')) : '';
  const ziweiDateMatch = /^(-?\d+)-(\d{2})-(\d{2})$/.exec(ziweiEffectiveDate);
  const ziweiDayGanZhi = ziweiDateMatch
    ? getSolarYmdDaySixtyCycle(Number(ziweiDateMatch[1]), Number(ziweiDateMatch[2]), Number(ziweiDateMatch[3]))
    : '';
  const dayPillarDivergence = baziDayGanZhi && ziweiDayGanZhi && baziDayGanZhi !== ziweiDayGanZhi
    ? `日柱口径分歧：八字日柱${baziDayGanZhi}与紫微排盘日柱${ziweiDayGanZhi}不同（晚子时换日口径差异）。`
    : '';

  // Layer 1: 命主基准与合参范围
  const layer1Lines = [
    `性别：${genderText}；出生：${promptInlineValue(formatBirthSummary(person))}`,
    [
      `已选体系（共 ${computedSystems.length} 套）：${computedLabels.join('、') || '无'}`,
      flowYear ? `参考流年：${flowYear} 年` : '',
    ]
      .filter(Boolean)
      .join('；'),
    computedSystems.some((id) => timedSystems.has(id)) && copy.timingNote,
    alignment?.kind === 'candidates'
      ? `时间对齐：八字与紫微按真实半开时间区间对齐，共 ${alignment.candidates.length} 个候选交集段（未锁定单一出生时刻）`
      : alignment?.kind === 'incompatible'
        ? `时间对齐：不兼容（${alignment.reason}）`
        : '',
    dayPillarDivergence,
    baziZiweiError ? `八字与紫微互证计算失败：${promptInlineValue(baziZiweiError)}` : '',
    omitted.length > 0
      ? `未纳入：${omitted.map((o) => `${promptInlineValue(o.label)}（${promptInlineValue(o.reason)}）`).join('、')}`
      : '',
  ].filter(Boolean);
  const rawLayer1 = `【命主基准与合参范围】\n${layer1Lines.join('\n')}`;

  const rawAlignmentSection = alignment
    ? formatBaziZiweiAlignmentSection(alignment, baziRaw, ziweiRaw)
    : '';

  // Layer 2: 跨体系主题矩阵
  const parsedQuestion = parseQuestionContext(cleanQuestion);
  const topic = parsedQuestion.inferredTopic;
  const isMinor = resolveHecanIsMinor({
    birth: readHecanBirth(person.birth) ?? inferHecanBirthFromMap(computedMap),
    birthYear: parsedQuestion.birthYear,
    referenceDate: resolveHecanReferenceDate(computedMap, options?.referenceTime, flowYear),
    question: cleanQuestion,
  });
  const layer1 = isMinor ? sanitizeHecanMinorText(rawLayer1) : rawLayer1;
  const alignmentSection = isMinor && rawAlignmentSection
    ? sanitizeHecanMinorText(rawAlignmentSection)
    : rawAlignmentSection;
  const layer2 =
    !hasIncompatibleAlignment ? buildCrossTopicMatrix(computedSystems, computedMap, topic, isMinor) : '';

  // Layer 3: 同源结构化互证与无共同量纲边界说明
  const hasExactBaziZiweiBalance =
    alignment?.kind === 'exact' &&
    Boolean(corroboration?.crossSystemBalance) &&
    corroboration!.crossSystemBalance.incomparable.length === 0;
  const hasAnyCorroboration =
    (alignment?.kind === 'exact' && Boolean(corroboration)) || pairedCorroborations.length > 0;

  const showUnpaired = !hasUnknownTime && hasAnyCorroboration && unpairedSystems.length > 0;
  const globalConsensusStats = (() => {
    let corrCount = corroboration?.crossSystemBalance.resonances.length ?? 0;
    let divCount = corroboration?.crossSystemBalance.tensions.length ?? 0;
    let compCount = corroboration?.crossSystemBalance.complements.length ?? 0;
    for (const pair of pairedCorroborations) {
      for (const item of pair.items) {
        if (item.kind === 'corroboration') corrCount += 1;
        else if (item.kind === 'divergence') divCount += 1;
        else compCount += 1;
      }
    }
    const unpairedNote = unpairedSystems.length ? `｜未配对：${unpairedSystems.map(describe).join('、')}` : '';
    return (corrCount + divCount + compCount) > 0 || unpairedSystems.length > 0
      ? `全局互证计数：印证${corrCount}项 / 分歧${divCount}项 / 互补${compCount}项${unpairedNote}`
      : '';
  })();
  const coreLayer3Parts = [
    ...(alignment?.kind === 'exact' && corroboration ? [
      copy.pairBoundary, formatCorroborationSection(corroboration), crossResonance?.formattedText,
      formatBaziZiweiSupplementaryBalanceLines(corroboration),
    ] : []),
    ...pairedCorroborations.map((pair) => formatPairedCorroborationSection(pair)),
    showUnpaired && fillTemplate(copy.unpairedBoundary, { systems: unpairedSystems.map(describe).join('、') }),
  ].filter(Boolean);
  const layer3Parts = coreLayer3Parts.length && globalConsensusStats
    ? [globalConsensusStats, ...coreLayer3Parts]
    : coreLayer3Parts;
  const rawLayer3 = layer3Parts.length ? formatSections([{ title: '跨体系共振与分歧预筛', lines: layer3Parts }])
    : hasUnknownTime ? copy.candidateOverview
    : hasIncompatibleAlignment ? copy.incompatibleOverview
    : computedSystems.length >= 2 ? copy.independentOverview : '';
  const layer3 = isMinor && rawLayer3 ? sanitizeHecanMinorText(rawLayer3) : rawLayer3;

  // Layer 4: 各体系精要证据卡（全 8 体系）
  const layer4Cards = computedSystems
    .map((id, idx) => {
      const num = copy.numerals[idx] ?? String(idx + 1);
      const label = HECAN_SYSTEM_MAP.get(id)?.label ?? id;
      const body = buildEvidenceCard(id, computedMap[id]!);
      if (!body) return '';
      const safeBody = isMinor ? sanitizeHecanMinorText(body) : body;
      return `【${num}、${label}精要】\n${safeBody}`;
    })
    .filter(Boolean);

  // 可选：典籍参考合并去重（仅显式开启 includeClassics === true 时注入）
  const includeClassics = options?.includeClassics === true;
  const classicHeadingRe = /^【(?:典籍片段|经典依据|经典资料摘要)】$/u;
  const classicLines = includeClassics ? [...new Set(computedSystems.flatMap((id) => {
    const raw = computedMap[id]?.result.prompt?.text ?? '';
    if (!raw) return [];
    return splitTopHeadingBlocks(raw)
      .filter((block) => block.header && classicHeadingRe.test(block.header))
      .flatMap((block) => block.lines)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('- 说明：'));
  }))] : [];
  const rawClassicsSection = !includeClassics ? '' : classicLines.length
    ? formatSections([{ title: '典籍参考', lines: [formatCappedList(classicLines, 10, { sep: '\n', unit: '条' })] }]) : copy.emptyClassics;
  const classicsSection = isMinor && rawClassicsSection
    ? sanitizeHecanMinorText(rawClassicsSection)
    : rawClassicsSection;

  // Layer 5: 问题 + 定制契约
  const questionSection = formatPromptQuestion(cleanQuestion);
  const contractSection = buildMultiHecanContract({
    computedSystems,
    question: cleanQuestion,
    parsedQuestion,
    alignmentStatus: alignment?.kind ?? 'none',
    hasUnknownTime,
    hasExactBaziZiweiBalance,
    hasAnyCorroboration,
    hasUnpairedSystems: unpairedSystems.length > 0,
    includeClassics,
    isMinor,
    promptPrefs: options?.promptPrefs,
  });
  const sections = [layer1, alignmentSection, layer2, layer3,
    ...layer4Cards, classicsSection, contractSection];
  const body = formatSections(sections.map((block) => ({ lines: [block] })));
  const text = joinPromptQuestion(quoteBodyQuestionHeadings(body), questionSection);

  const charts: Partial<Record<HecanSystemId, unknown>> = {};
  for (const id of computedSystems) {
    charts[id] = computedMap[id]!.result.data;
  }

  const titleName = computedLabels.length === 0
    ? ''
    : computedLabels.length <= 3
      ? `${computedLabels.join('·')}合参`
      : `全术数合参（${computedLabels.length}项）`;

  const rawSummaryLines = [
    `已纳入 ${computedSystems.length} 项术数：${computedLabels.join('、') || '无'}`,
    ...(pairedCorroborations.length > 0 || (alignment?.kind === 'exact' && corroboration)
      ? [
          `同源结构化互证：${[
            ...(alignment?.kind === 'exact' && corroboration ? ['八字×紫微'] : []),
            ...pairedCorroborations.map((p) => p.title.split('（')[0]),
          ].join('、')}`,
        ]
      : []),
    ...(alignment?.kind === 'candidates'
      ? [`真实时间交集：共 ${alignment.candidates.length} 个候选时段（未锁定单一出生时刻）`]
      : alignment?.kind === 'incompatible'
        ? [`时间对齐提醒：${alignment.reason}`]
        : []),
    ...(omitted.length > 0
      ? [`未计算：${omitted.map((o) => `${o.label}（${o.reason}）`).join('、')}`]
      : []),
  ];
  const summaryLines = isMinor ? rawSummaryLines.map(sanitizeHecanMinorText) : rawSummaryLines;

  return {
    currentTime: options?.currentTime ?? nowWholeSecondIso(),
    summary: {
      title: titleName || `全术数合参（${selectedLabels.join('·')}）`,
      tags: computedLabels.length > 0 ? computedLabels : selectedLabels,
      lines: summaryLines,
    },
    data: {
      kind: 'multi-hecan',
      selectedSystems,
      computedSystems,
      anchors,
      omitted,
      ...(alignment ? { alignment } : {}),
      ...(corroboration ? { corroboration } : {}),
      ...(baziZiweiError ? { baziZiweiError } : {}),
      ...(crossResonance ? { crossResonance } : {}),
      ...(pairedCorroborations.length ? { pairedCorroborations } : {}),
      ...(pairedSystems.length ? { pairedSystems } : {}),
      ...(unpairedSystems.length ? { unpairedSystems } : {}),
      flowYear,
      charts,
    },
    prompt: { text },
  };
}
