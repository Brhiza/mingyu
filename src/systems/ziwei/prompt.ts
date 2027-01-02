import { inputError } from '../../core/domain-error-base';
import { formatClassicExcerpts } from '../classics/types';
import { formatZiweiDailyRangeBlock } from '../daily-range';
import { resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { evaluateZiweiSchoolAlgorithms } from '../school-algorithms/ziwei';
import { parseIsoTimestamp } from '../shared/civil-time';
import { formatGenderLabel, formatSections } from '../shared/declarative';
import { digestZiwei } from '../situation-digest/ziwei';
import type { DigestRecord } from '../situation-digest/types';
import type { ZiweiCalculationOptions, ZiweiExactData, ZiweiIndependentData } from '../ziwei';
import {
  buildDynamicScopeFlying,
  buildThreeTierMutagenOverlay,
  buildZiweiStructureHighlights,
  formatDynamicScopeFlying,
  formatFeixingHighlights,
  formatNatalFlying,
  formatScopeFlying,
  formatScopeFlyingHighlights,
  formatThreeTierMutagenOverlay,
  formatZiweiFocusPalaceSummary,
} from '../ziwei-flying';
import { formatZiweiPatternRelations, formatZiweiPatterns } from '../ziwei-patterns';
import copy from './data/prompt-copy.json';
import {
  buildCompactZiweiFortuneBlock,
  buildZiweiDedupedFlowLines,
  buildZiweiTimelineText,
  formatZiweiWindow,
  ZIWEI_SCOPE_LABELS,
  ZIWEI_SCOPES,
  type ZiweiPromptFlowRuntime,
} from './flow-timeline';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace, type ZiweiFlyingTrace } from './flying-trace';
import { getMutagensByStem, resolveOppositePalace } from './index';
import {
  buildZiweiBoundaryAndDstNotices,
  collectZiweiMajorStars,
  DEFAULT_ZIWEI_RULE_SUMMARY,
  formatZiweiRulesSummary,
  formatZiweiStarLabel,
  mutagenLabels,
  resolveZiweiAgeInfo,
  resolveZiweiFocusContext,
  schoolTasks,
  selectZiweiClassicsForPalaces,
  topicFocus,
  topicLabels,
  validateCandidateReferenceTime,
  type ZiweiPromptOptions,
} from './rules-and-boundary';
import { buildZiweiTopicFocusBlock, GENERIC_ZIWEI_TOPICS } from './topic-focus';
import { renderUnknownZiweiPrompt } from './unknown-prompt';

export {
  collectZiweiMajorStars,
  formatZiweiStarLabel,
  selectZiweiClassicsForPalaces,
  validateCandidateReferenceTime,
  type ZiweiPromptFlowRuntime,
};

const KEY_ZAYAO_STARS = new Set([
  '天马', '红鸾', '天喜', '天刑', '孤辰', '寡宿', '咸池', '华盖', '截空', '截路', '旬空', '空亡', '阴煞', '劫煞', '大耗',
]);
const CORE_SCOPE_FLYING_PALACES = new Set(['命宫', '财帛', '官禄', '迁移']);
const MINOR_HIDDEN_ADJ_STARS = new Set(['红鸾', '天喜', '咸池']);

export function traceForZiweiChart(data: ZiweiExactData, options?: ZiweiPromptOptions) {
  const rules = data.basis.rules;
  const wantsTrace = options?.schools?.length ? options.schools.includes('feixing') : rules.mutagenSchool === 'default';
  return wantsTrace ? buildZiweiFlyingTrace(data.natal.palaces, rules.mutagenSchool) : undefined;
}

async function renderExactZiwei(
  data: ZiweiExactData,
  question: string,
  runtime: ZiweiPromptFlowRuntime,
  options?: ZiweiPromptOptions,
  precomputedTrace?: ZiweiFlyingTrace,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
  confirmedAt?: number,
) {
  const natalOnly = calcOptions?.timingMode === 'natal';
  const scope = natalOnly ? 'origin' : options?.scope ?? (data.reference ? 'full' : 'origin');
  const refTs = data.reference?.utcTimestamp ?? parseIsoTimestamp(referenceTime ?? '');
  if (natalOnly && data.reference) data = { ...data, reference: null };
  if (scope !== 'origin' && !data.reference) throw inputError('选择运限层级必须提供参考时刻。', 'prompt.scope');
  const selected = scope === 'origin' ? [] : scope === 'full' ? ZIWEI_SCOPES : [scope];
  const palaces = data.natal.palaces;
  const isDetailedFlow = Boolean(data.input.includeTimeline || options?.schools?.includes('zhongzhou'));
  const isFeixing = Boolean(options?.schools?.includes('feixing'));
  const hasGender = data.input.gender === 'male' || data.input.gender === 'female';
  const flow = !hasGender || natalOnly || !Number.isFinite(refTs)
    ? undefined : await runtime.resolveCompactReference(data, refTs, confirmedAt);
  const { ageAnchorText, isMinor: ageMinor, ref } = resolveZiweiAgeInfo(data, data.input.referenceTime ?? referenceTime, flow?.nominalAge);
  const { topic, focusTopic, focusPalaceNames, inferredQuestionTopic, allQuestionTopics, isMinor } = resolveZiweiFocusContext(question, options, ageMinor);

  const palaceText = palaces.map((p) => {
    const opposite = resolveOppositePalace(palaces, p)!;
    const majorStr = p.majorStars.length
      ? p.majorStars.map((s) => formatZiweiStarLabel(s)).join('、')
      : isDetailedFlow
        ? `无（空宫，借对宫${opposite.name}${opposite.earthlyBranch}：${opposite.majorStars.map((s) => formatZiweiStarLabel(s)).join('、') || '无主星'}）`
        : `空（借${opposite.name}${opposite.earthlyBranch}）`;
    const rings = isDetailedFlow ? [p.changsheng12 ? `长生${p.changsheng12}` : '', p.boshi12 ? `博士${p.boshi12}` : '', p.suiqian12 ? `岁前${p.suiqian12}` : '', p.jiangqian12 ? `将前${p.jiangqian12}` : ''].filter(Boolean).join('、') : '';
    const palaceTags = [p.isBodyPalace ? '身宫' : '', p.isOriginalPalace ? '来因宫' : ''].filter(Boolean).join('，');
    const showDecadal = p.decadal.range[0] > 0 && (isDetailedFlow || p.decadal.range[0] < 90);
    const decadalStr = showDecadal ? `；大限${p.decadal.range.join('–')}岁` : '';
    const visibleAdj = (isDetailedFlow
      ? p.adjectiveStars
      : p.adjectiveStars.filter((s) => KEY_ZAYAO_STARS.has(s.name))
    ).filter((s) => !(isMinor && MINOR_HIDDEN_ADJ_STARS.has(s.name)));
    const adjStr = visibleAdj.length ? `；杂曜${visibleAdj.map((s) => s.name).join('、')}` : isDetailedFlow ? '；杂曜无' : '';
    return `${p.name}（${p.heavenlyStem}${p.earthlyBranch}${palaceTags ? `，${palaceTags}` : ''}）：主星${majorStr}；辅星${p.minorStars.map((s) => formatZiweiStarLabel(s)).join('、') || '无'}${adjStr}${rings ? `；四圈［${rings}］` : ''}${decadalStr}`;
  }).join('\n');

  const flyingText = formatNatalFlying(palaces);
  const focusSummaryText = formatZiweiFocusPalaceSummary(palaces, focusPalaceNames, { omitOutgoing: !isDetailedFlow && !isFeixing });
  const trace = precomputedTrace ?? traceForZiweiChart(data, options);
  const compactFeixing = (options?.schools?.length ?? 0) > 1;
  const feixingHighlights = isFeixing ? formatFeixingHighlights(palaces, { compact: compactFeixing }) : '';
  const decadalLabel = flow?.kind === 'childhood' ? '童限' : '大限';
  const hasDynamicScope = selected.some((k) => k === 'decadal' || k === 'yearly' || k === 'monthly' || k === 'daily');
  const threeTierOverlayText = data.reference?.layers
    ? formatThreeTierMutagenOverlay(
        buildThreeTierMutagenOverlay(
          palaces,
          hasDynamicScope ? data.reference.layers.decadal.mutagenPlacements : undefined,
          selected.includes('yearly') ? data.reference.layers.yearly.mutagenPlacements : undefined,
          decadalLabel,
          {
            isMinor,
            monthlyPlacements: isDetailedFlow && selected.includes('monthly') ? data.reference.layers.monthly.mutagenPlacements : undefined,
            dailyPlacements: isDetailedFlow && selected.includes('daily') ? data.reference.layers.daily.mutagenPlacements : undefined,
          },
        ),
      )
    : '';
  const flyingByScope = isFeixing
    ? (scope === 'full' ? selected.filter((k) => k === 'decadal' || k === 'yearly') : selected).map((key) => {
        const layer = data.reference!.layers[key];
        const scopeLabel = key === 'decadal' ? decadalLabel : ZIWEI_SCOPE_LABELS[key];
        const fullLayer = scope !== 'full' || (Boolean(data.input.includeTimeline) && (options?.schools?.length ?? 0) <= 1);
        const keyCollisions = formatScopeFlyingHighlights(palaces, scopeLabel, layer.palaceNames, fullLayer ? undefined : { compact: true });
        const scopeFlying = formatScopeFlying(palaces, layer.palaceNames, fullLayer ? undefined : { onlyScopePalaces: CORE_SCOPE_FLYING_PALACES, compact: true });
        const includeDynamicScope = fullLayer || (options?.schools?.length ?? 0) <= 1;
        const dynamicBlock = includeDynamicScope
          ? (() => {
              const dynamicScope = buildDynamicScopeFlying(
                palaces,
                layer.heavenlyStem as import('./types').HeavenlyStem,
                layer.palaceNames,
                scopeLabel,
                data.basis.rules.mutagenSchool,
              );
              const dynamicText = formatDynamicScopeFlying(dynamicScope, fullLayer ? undefined : { onlyScopePalaces: CORE_SCOPE_FLYING_PALACES, compact: true });
              return `\n【${scopeLabel}真起宫干飞化（${layer.heavenlyStem}干起寅）】\n${dynamicText}`;
            })()
          : '';
        return `【${scopeLabel}宫名对应的本命宫干飞化】\n${fullLayer ? `${scopeLabel}重点引动（三方命财官迁→本命重点宫禄忌）：` : `${scopeLabel}引动：`}${keyCollisions}\n${scopeFlying}${dynamicBlock}`;
      }).join('\n\n')
    : '';
  const timelineText = natalOnly ? '' : buildZiweiTimelineText(data, isMinor);
  const compactBlock = ref && flow
    ? await buildCompactZiweiFortuneBlock(data, question, scope === 'origin' || scope === 'full' || scope === 'decadal', runtime, refTs, ref, flow, calcOptions, isMinor)
    : '';
  const genderLabel = formatGenderLabel(data.input.gender);
  const digestLines = digestZiwei(data as unknown as DigestRecord)
    .filter((line) => !line.startsWith('格局制衡：') && !line.startsWith('当前运限：'));
  const structureHighlights = buildZiweiStructureHighlights(palaces, { isMinor });
  const calendarWarnings = data.limitations.filter((line) => /香港天文台|历表|相差一天/u.test(line));
  const patternRelationsText = formatZiweiPatternRelations(palaces, data.natal.patterns, { compact: !isDetailedFlow });
  const topicFocusBlock = buildZiweiTopicFocusBlock({
    data,
    question,
    focusTopic,
    hasExplicitTopic: !GENERIC_ZIWEI_TOPICS.has(topic),
    inferredQuestionTopic,
    allQuestionTopics,
    isMinor,
    flow,
  });
  const traceText = trace ? formatZiweiFlyingTrace(trace, { compact: !data.input.includeTimeline, cyclesOnly: !isFeixing && !data.input.includeTimeline }) : '';
  const rulesSummary = formatZiweiRulesSummary(data.basis.rules);
  const showRules = isDetailedFlow || rulesSummary !== DEFAULT_ZIWEI_RULE_SUMMARY || Boolean(data.input.rules && Object.keys(data.input.rules).length > 0);
  const topicNote = topic !== 'life' ? `；问事焦点：${topicLabels[topic]}（核对${topicFocus[topic]}）` : '';
  const dedupedFlowLines = buildZiweiDedupedFlowLines({
    data,
    scope,
    selected,
    hasDynamicScope,
    decadalLabel,
    compactBlock,
    isDetailedFlow: Boolean(data.input.includeTimeline),
    isMinor,
    options,
  });
  const { boundaryClockNotice, dstHeaderNotice } = await buildZiweiBoundaryAndDstNotices(data, flow && refTs, isMinor);
  const implOverlayText = !data.reference && compactBlock && flow
    ? formatThreeTierMutagenOverlay(buildThreeTierMutagenOverlay(
        palaces, flow.decadal.mutagenPlacements, flow.yearly.mutagenPlacements, decadalLabel, { isMinor },
      ))
    : '';
  const finalThreeTierOverlay = threeTierOverlayText || implOverlayText;
  const gengTableNote = '庚干' + getMutagensByStem('庚', data.basis.rules.mutagenSchool)
    .map(star => star === '武曲' ? '武' : star.slice(-1)).join('');
  const schoolMutagenBadge = `${mutagenLabels[data.basis.rules.mutagenSchool]}(${gengTableNote})`;

  let sharedOverlap = '';
  const multiSchool = (options?.schools?.length ?? 0) > 1;
  const schoolItems = evaluateZiweiSchoolAlgorithms(data, options?.schools, multiSchool
    ? summary => { sharedOverlap = `各派共用运限叠宫：${summary}`; } : undefined);
  const schoolSection = formatSchoolAlgorithmSection(schoolItems, sharedOverlap);
  const schoolInstructions = options?.schools?.filter(id => !multiSchool || (id === 'feixing' && !flyingByScope));

  const maskMinor = (section: string) => isMinor && section ? sanitizeMinorRomanceWording(section.replace(/大夫|流夫/g, '互动位')) : section;
  const sections = [
    `【命主资料】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生 ${data.basis.localDateTime.replace('T', ' ')}${data.basis.correctedLocalDateTime !== data.basis.localDateTime ? `（排盘 ${data.basis.correctedLocalDateTime.replace('T', ' ')}）` : ''}${ageAnchorText}${showRules ? `；口径：${rulesSummary}（${gengTableNote}）` : `；四化：${schoolMutagenBadge}`}${topicNote}。\n命宫${data.natal.soulBranch}，身宫${data.natal.bodyBranch}，命主${data.natal.soul}，身主${data.natal.body}，${data.natal.fiveElementsClass}；农历${data.natal.lunarDate}；${data.natal.chineseDate}。${dstHeaderNotice}${boundaryClockNotice}`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    calendarWarnings.length ? `【历法差异】\n${calendarWarnings.join('\n')}` : '',
    `【本命十二宫】\n${palaceText}`,
    `【本命宫干四化】\n${flyingText}`,
    `【空宫借星、夹宫与核心自化核验】\n${[focusSummaryText, structureHighlights].filter(Boolean).join('\n')}`,
    feixingHighlights ? `【${compactFeixing ? '飞星关键脉络' : '飞星关键脉络（离心自化/对宫/集禄集忌）'}】\n${feixingHighlights}` : '',
    `【本命格局】\n${formatZiweiPatterns(data.natal.patterns)}`,
    patternRelationsText ? `【格局叠合与成败制衡关系】\n${patternRelationsText}` : '',
    topicFocusBlock,
    !natalOnly && refTs < (confirmedAt ?? parseIsoTimestamp(data.basis.utcDateTime))
      ? '参考时刻早于出生或候选区间末秒，不能推当时的个人运限。' : '',
    compactBlock,
    !natalOnly && data.dailyRange && data.dailySegments ? formatZiweiDailyRangeBlock(data.dailyRange, data.dailySegments) : '',
    timelineText,
    dedupedFlowLines ? `【运限】\n参考当地 ${data.reference!.localDateTime.replace('T', ' ')}（UTC${data.reference!.timezone >= 0 ? '+' : ''}${data.reference!.timezone}）；${dedupedFlowLines}` : '',
    finalThreeTierOverlay ? `【三代四化叠宫引动（本命×${decadalLabel}×流年）】\n${finalThreeTierOverlay}` : '',
    flyingByScope ? `【运限宫名映射说明】\n${copy.guidance.flyingByScope}\n\n${flyingByScope}` : '',
    schoolSection,
    schoolInstructions?.length ? `【解读口径】\n${schoolInstructions.map(school => schoolTasks[school]).join('\n')}` : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          selectZiweiClassicsForPalaces(palaces, { topic, schools: options?.schools }),
          '典籍片段',
          { showEmptyNote: true },
        )
      : '',
    traceText ? `【本命飞星四化闭环】\n${traceText}` : '',
  ].map(maskMinor);
  sections.push(`【问题】\n${question}`);
  return { text: formatSections(sections.map((body) => ({ lines: [body] }))), nominalAge: flow?.nominalAge };
}

export async function renderZiweiPrompt(
  data: ZiweiIndependentData,
  question: string,
  runtime: ZiweiPromptFlowRuntime,
  options?: ZiweiPromptOptions,
  trace?: ZiweiFlyingTrace,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
) {
  if (!('unknown' in data)) {
    if (options?.candidateIndex !== undefined) throw inputError('精确出生不接受候选索引。', 'prompt.candidateIndex');
    return renderExactZiwei(data, question, runtime, options, trace, calcOptions, referenceTime);
  }
  const { unknown } = data, selected = options?.candidateIndex;
  const referenceTimestamp = data.input.referenceTime ? parseIsoTimestamp(data.input.referenceTime) : Infinity;
  if (selected !== undefined) {
    const candidate = unknown.candidates[selected];
    if (!candidate) throw inputError('紫微出生候选索引超出范围。', 'prompt.candidateIndex');
    validateCandidateReferenceTime(referenceTimestamp, candidate.endTimestamp, true);
    const details = await renderExactZiwei(candidate.chart, question, runtime, options, trace, calcOptions, referenceTime, candidate.endTimestamp - 1000);
    const text = `【出生候选 ${selected}】\n范围 ${formatZiweiWindow(candidate.startTimestamp, candidate.endTimestamp, candidate.timezone)}。以下出生时刻是该候选首秒的计算样本，不是已核实的出生瞬时。\n\n${details.text}`;
    return { ...details, text };
  }
  if (calcOptions?.timingMode === 'natal') options = { ...options, scope: 'origin' };
  const scope = options?.scope ?? (data.input.referenceTime ? 'full' : 'origin');
  if (scope !== 'origin' && !data.input.referenceTime) throw inputError('选择运限层级必须提供参考时刻。', 'prompt.scope');
  const levels = scope === 'origin' ? [] : scope === 'full' ? ZIWEI_SCOPES : [scope];
  if (levels.length) validateCandidateReferenceTime(referenceTimestamp, unknown.candidates.at(-1)!.endTimestamp, false);
  const rules = unknown.candidates[0].chart.basis.rules;
  const rulesSummary = formatZiweiRulesSummary(rules);
  const showRangeRules = rulesSummary !== DEFAULT_ZIWEI_RULE_SUMMARY || Boolean(data.input.rules && Object.keys(data.input.rules).length > 0);
  const isFull = Boolean(data.input.includeTimeline || options?.schools?.includes('zhongzhou'));
  const unknownResult = await renderUnknownZiweiPrompt({
    data,
    question,
    options,
    referenceTime,
    helpers: {
      resolveFlow: calcOptions?.timingMode === 'natal' && !levels.length ? undefined : runtime.resolveCompactReference,
      isFull,
      rulesSummary,
      showRangeRules,
      formatWindow: formatZiweiWindow,
      selectClassics: selectZiweiClassicsForPalaces,
      renderExact: (chart, confirmedAt) => renderExactZiwei(chart, question, runtime, options, trace, calcOptions, referenceTime, confirmedAt),
    },
  });
  const unknownIsMinor = (unknown.candidates.length > 0 && resolveZiweiAgeInfo(unknown.candidates[0]!.chart, data.input.referenceTime ?? referenceTime).isMinor)
    || resolveIsMinor({ question });
  if (!unknownIsMinor) return unknownResult;
  const qMarker = '\n\n【问题】\n';
  const qIdx = unknownResult.text.lastIndexOf(qMarker);
  const maskedText = qIdx >= 0
    ? sanitizeMinorRomanceWording(unknownResult.text.slice(0, qIdx).replace(/大夫|流夫/g, '互动位')) + unknownResult.text.slice(qIdx)
    : sanitizeMinorRomanceWording(unknownResult.text.replace(/大夫|流夫/g, '互动位'));
  return { ...unknownResult, text: maskedText };
}
