import { lunarNodeLabel } from '../shared/sky-rule-labels';
import { promptInlineValue } from '../../prompt/prompt-question';
import { readingEvidence } from '../school-algorithms/format';
import type { RuntimeContext } from '../../core/runtime-context';
import { createPromptDocument, documentPrompt, promptSectionsFromCopy } from '../../prompt/prompt-document';
import rules from '../data/minglu-copy.json';
import { bulletList, kvLines } from '../shared/declarative';
import { formatCorroborationSection, formatCrossSystemBalanceSection } from '../bazi-ziwei-corroboration';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { BAZI_COMPACT_TIMING_HEADING } from '../bazi';
import { baziCompactTimingUsesDefaultWindow } from '../bazi/render';
import { formatCivilDate, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../shared/fixed-offset-time';
import { lunarToCivilDate } from '../birth-time';
import { mingluRangeNotice } from '../shared/birth-range-midpoint';
import { formatBaziGenderLabel } from '../bazi/natal-facts';
import { mingGuaBoundaryLabel } from '../bazhai/foundation';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { formatPairedCorroborationSection } from '../hecan/corroboration';
import { digestMinglu } from '../situation-digest/birth-search';
import type { DigestRecord } from '../situation-digest/types';
import { chapters, copyMingluComputed, mingluBaziTiming, topicLabels, readPrivateMingluComputed, renderMingluChapters, type MingluComputed, type MingluInput, type MingluPromptOptions, type MingluSource, } from './chart-cache';
import { buildAnchorInfoText, buildMingluClassics, buildSections, buildSouthernHemisphereNote, computeBirthClockSplitNotice, mingluChapterSections, mingluPromptChapter, } from './chapter-trimmer';
import { buildCrossSynthesis, collectMatchedGlossary, extractMingluDepth, resolveMingluSubjectAge, } from './synthesis';
import { buildCompactTimingText } from './timing-digest';
import { buildMingluQuestionTopicLens } from './topic-synthesis';

const focusLabels = Object.entries(rules.focusLabels) as [keyof typeof rules.focusLabels, string][];

const recentMingluRenders = new WeakMap<MingluComputed, {
  optionsKey: string;
  prepared: ReturnType<typeof prepareMingluRender>;
}>();

// 保存的计算证据和章节保持完整，按本次追问选择输出层级。
const timingHeaders = new Set([
  '【岁运神煞】', '【岁运引动证据】', '【运限】', '【十二大限】', '【阶段运限】', '【大运与流年】',
  '【Vimshottari 120年大运时间线】', '【辅运参考】', '【土星与木星过境】', '【个人流年与五十二年四城堡】', '【每日过境合盘】',
  '【古典法达星限】', '【推运参考】', '【推运限制】', '【太阳返照】', '【未来太阳返照补充】', '【多年度外行星过境扫描】',
]);
function isTimingSection({ id, header }: import('../../prompt/prompt-document').PromptSection) {
  return id === 'bazi-timing-summary' || id === 'bazi-timing-snapshot' || id === 'bazi-cycles'
    || id === 'ziwei-timing-summary' || id === 'suyao-timing' || timingHeaders.has(header)
    || /^【(?:三代四化叠宫引动|当前大限|流年十二流月|流年含闰月|流年流月|阶段运限与流年|行运快照|年月小限|小限与年运窗口)/u.test(header);
}

export function prepareMingluRender(
  source: MingluSource,
  computed: MingluComputed,
  question: string,
  options?: MingluInput['prompt'],
) {
  const detailMode = options?.detailMode ?? 'compact';
  const topic = options?.topic ?? 'overview';
  const { age, date, isMinor } = resolveMingluSubjectAge(computed, question);
  const birthClockSplitNotice = computeBirthClockSplitNotice(source, computed);
  const sections = buildSections(
    computed,
    detailMode,
    question,
    Boolean(birthClockSplitNotice),
    isMinor,
  );
  const savedTiming = detailMode === 'full' && computed.baziResult.data.fortune
    ? mingluChapterSections(sections[0]).find(({ id }) => id === 'bazi-timing-summary')?.body ?? ''
    : undefined;
  const defaultBaziWindow = savedTiming !== undefined && baziCompactTimingUsesDefaultWindow(
    computed.baziResult.data, question, computed.subsystemSources.currentTime, computed.timingMode,
  );
  const baziTimingQuestion = savedTiming !== undefined && !defaultBaziWindow
    && savedTiming !== mingluBaziTiming(computed, '').slice(BAZI_COMPACT_TIMING_HEADING.length + 1) ? question : undefined;
  const omittedText = computed.omitted.map((item) => `- **${item.system}**：${item.reason}`).join('\n');
  const depth = extractMingluDepth(computed);
  const crossSynthesis = buildCrossSynthesis(computed, topic, depth, question, isMinor);
  const matchedGlossary = collectMatchedGlossary(computed, depth);
  const rangeNotice = mingluRangeNotice(source);
  const markdown = [
    '# 命录综合资料',
    ...(rangeNotice ? [rangeNotice] : []),
    ...sections.map((section) => `## ${section.title}\n\n${section.markdown}`),
    ...(omittedText ? [`## 未计算项目与原因\n\n${omittedText}`] : []),
  ].join('\n\n');
  const southernHemisphereNote = buildSouthernHemisphereNote(source, computed);
  const data = {
    input: source,
    ...(computed.timingMode !== 'auto' ? { timingMode: computed.timingMode } : {}),
    bazi: {
      ...computed.baziResult.data,
      ...(computed.patternRelations ? { specialPatterns: computed.patternRelations.specialPatterns } : {}),
    },
    ziwei: computed.ziweiResult?.data ?? null,
    astrolabe: computed.astrolabeResult?.data ?? null,
    bazhai: computed.bazhaiResult?.data ?? null,
    ...(computed.qizhengResult ? { qizheng: computed.qizhengResult.data } : {}),
    ...(computed.qimenLifetimeResult ? { qimenLifetime: computed.qimenLifetimeResult.data } : {}),
    vedic: computed.vedicResult?.data ?? null,
    suyao: computed.suyaoResult?.data ?? null,
    humanDesign: computed.humanDesignResult?.data ?? null,
    maya: computed.mayaResult?.data ?? null,
    omitted: computed.omitted,
    crossSynthesis,
    ...(southernHemisphereNote ? { southernHemisphereNote } : {}),
    matchedGlossary,
    sections,
    markdown,
    ...(baziTimingQuestion !== undefined ? { baziTimingQuestion } : {}),
  };

  const renderPrompt = () => {
    const natalOnly = computed.timingMode === 'natal';
    const { baziZiweiAlignment, baziZiweiCorroboration, directionConflicts } = crossSynthesis;
    const alignmentReason = baziZiweiAlignment?.kind === 'incompatible'
      ? `${baziZiweiAlignment.reason}（不可强行并盘互证）`
      : rules.unconfirmedAlignment;
    const otherSystems = sections.filter(({ id }) => id !== 'bazi' && id !== 'ziwei').map(({ id }) => chapters[id].summary).join('、');
    const compactUnpaired = otherSystems
      ? (detailMode === 'full'
        ? rules.unpairedBoundary.replace('{systems}', otherSystems)
        : '- 独立体系：与八字/紫微无共同量纲（无法比较/依据不足），不跨盘合分。')
      : '';
    const compactHousingBoundary = computed.bazhaiResult && !source.house
      ? (detailMode === 'full'
        ? `${rules.housingBoundary} 八宅方位边界：仅用于住宅/办公室内局部朝向与功能区排布，不得外推套用于海外国家、洲际出海或跨城地理选址。`
        : '- 八宅资料边界：未填坐山仅列命卦，限室内朝向禁跨城出海。')
      : computed.bazhaiResult
        ? (detailMode === 'full'
          ? '- 八宅方位边界：仅用于住宅/办公室内局部朝向与功能区排布，不得外推套用于海外国家、洲际出海或跨城地理选址。'
          : '- 八宅资料边界：限室内朝向禁跨城出海。')
        : '';
    const parsedQuestion = topic === 'overview' ? parseQuestionContext(question) : undefined;
    const questionTopicLens = parsedQuestion
      ? buildMingluQuestionTopicLens(computed, question, isMinor, detailMode, parsedQuestion.inferredTopic, parsedQuestion.allTopics)
      : '';
    const formatDirectionConflict = (conflict: string) => detailMode !== 'full' && questionTopicLens
      ? conflict.replace(/属宅内命卦空间理气，/u, '属宅理气，').replace(/属命局平衡参数，二者分属不同范式、无共同量纲，/u, '属命局，无共同量纲，')
      : conflict;
    const boundaryNotes = [
      !baziZiweiCorroboration && computed.ziweiResult && `- 八字×紫微互证边界：${alignmentReason}`,
      compactUnpaired,
      computed.bazhaiResult && source.bazhaiYearBoundary && `- 八宅命卦年界：${mingGuaBoundaryLabel(source.bazhaiYearBoundary)}，与八字年柱独立。`,
      compactHousingBoundary,
      ...directionConflicts.slice(0, 3).map((conflict) => `- 跨体系方位权衡提示：${formatDirectionConflict(conflict)}。`),
    ].filter(Boolean);

    const compactTimingText = buildCompactTimingText(computed, question, detailMode, topic, isMinor);
    const axes = crossSynthesis.dimensions.filter(dim => !natalOnly || dim.id !== 'timing');
    const evidenceLabels = [['baziFocus', '八字'] as const, ...focusLabels];
    const synthesisText = [
      `【跨体系同题合参对照（${crossSynthesis.topicLabel}）】`,
      ...axes.map((dim) => {
        const skipWindowDup = detailMode !== 'full' && Boolean(compactTimingText) && dim.id === 'timing';
        const items = [
          !skipWindowDup && dim.baziFocus ? (detailMode !== 'full' ? `八字(${dim.baziFocus})` : `八字：${dim.baziFocus}`) : '',
          ...kvLines(focusLabels
            .filter(([key]) => !(skipWindowDup && (key === 'ziweiFocus' || key === 'astrolabeFocus')))
            .map(([key, label]) => [label, dim[key]])),
        ].filter(Boolean);
        return detailMode !== 'full'
          ? `- ${dim.label}：${items.join('；')}`
          : [`- **${dim.label}**：`, ...bulletList(items, '  - ')].join('\n');
      }),
      ...(compactTimingText ? [compactTimingText] : []),
      ...(crossSynthesis.baziZiweiCorroboration
        ? [
            '【八字×紫微专用结构化互证（同确切出生时刻）】',
            formatCorroborationSection(crossSynthesis.baziZiweiCorroboration, { hasCompactTiming: Boolean(compactTimingText), isMinor, compact: detailMode !== 'full' }),
            formatCrossSystemBalanceSection(crossSynthesis.baziZiweiCorroboration, { compact: detailMode !== 'full' }),
          ]
        : []),
      ...(crossSynthesis.pairedCorroborations.length
        ? ['【同源互证】', ...crossSynthesis.pairedCorroborations.map((pair) => formatPairedCorroborationSection(pair, { compact: detailMode !== 'full' }))]
        : []),
      ...boundaryNotes,
    ].join('\n');

    const glossaryText = detailMode === 'full' && matchedGlossary.length
      ? `【盘面命中核心术语释义（共 ${matchedGlossary.length} 条）】\n${matchedGlossary.map((g) => `- **${g.term}**（${g.category}）：${g.shortDesc}`).join('\n')}`
      : '';
    const classics = options?.includeClassics ? buildMingluClassics(computed) : '';
    const digestLines = digestMinglu({
      bazi: computed.baziResult.data,
      ziwei: computed.ziweiResult?.data ?? null,
      astrolabe: computed.astrolabeResult?.data ?? null,
      baziZiweiCorroboration: crossSynthesis.baziZiweiCorroboration,
    } as unknown as DigestRecord);

    // 总览下八字与紫微星盘的骨架已在逐体系同题对照列出，十体系精简档保留互证判据。
    const compactDigest = detailMode !== 'full' && topic === 'overview' && sections.length >= 8
      && crossSynthesis.baziZiweiCorroboration && digestLines.length > 2
      ? digestLines.filter((line) => !/^(八字骨架|紫微与星盘)：/u.test(line))
        .map((line) => line.replace('（仅限八字×紫微同确切出生时刻，其余体系独立呈现）', ''))
      : digestLines;

    const birthChart = computed.baziResult.data.chart;
    const birthClockText = birthChart
      ? formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(birthChart.basis.utcTimestamp),
          birthChart.basis.civilTimezone ?? birthChart.basis.timezone)).replace('T', ' ').replace(/:00$/, '')
      : source.birth
        ? formatCivilDate(source.birth.calendar === 'lunar'
          ? lunarToCivilDate(source.birth.year, source.birth.month, source.birth.day, source.birth.leapMonth)
          : source.birth)
        : '';
    const ageNeeded = computed.timingMode !== 'natal' && (detailMode === 'full' || Boolean(compactTimingText));
    const baziAge = ageNeeded ? computed.baziResult.data.located?.smallFortune.nominalAge : undefined;
    const ziweiAge = ageNeeded ? computed.ziweiResult?.prompt.nominalAge : undefined;
    const anchorInfoText = buildAnchorInfoText(date, isMinor, age, baziAge, ziweiAge);
    const locationMeta = source.location
      ? `；${promptInlineValue(source.location.locationName)}(${Math.abs(source.location.longitude)}${source.location.longitude < 0 ? 'W' : 'E'},${Math.abs(source.location.latitude)}${source.location.latitude < 0 ? 'S' : 'N'})`
      : '';
    const inferredFocusMap: Partial<Record<QuestionTopic, string>> = isMinor
      ? {
          shiye: '学业志向',
          caifu: '日常用度',
          ganqing: '同伴人际',
          guaishen: '健康调养',
          academic: '学业考运',
          house: '家宅环境',
          travel: '出行迁移',
          litigation: '是非规矩',
          family: '家庭六亲',
          social: '同伴协作',
          decision: '成长抉择',
        }
      : {
          shiye: '事业发展',
          caifu: '财运积蓄',
          ganqing: '感情婚恋',
          guaishen: '健康调养',
          academic: '学业考运',
          house: '家宅环境',
          travel: '出行迁移',
          litigation: '官非是非',
          family: '家庭六亲',
          social: '人际协作',
          decision: '抉择取舍',
        };
    const inferredTopics = parsedQuestion
      ? (parsedQuestion.allTopics ?? []).map((t) => inferredFocusMap[t]).filter(Boolean)
      : [];
    const focusLines = topic !== 'overview'
      ? [`围绕「${topicLabels[topic]}」核对已计算体系，未计算项目不补造。`]
      : questionTopicLens
        ? (detailMode === 'full' && inferredTopics.length
            ? [`围绕问事焦点「${inferredTopics.join('＋')}」对照各体系，未计算项目不补造。`, questionTopicLens]
            : [questionTopicLens])
        : inferredTopics.length
          ? [`围绕问事焦点「${inferredTopics.join('＋')}」对照各体系，未计算项目不补造。`]
          : [];

    // 交点模型作为命录提示附注，历史章节和其摘要仍按原结构核验。
    const qizhengNode = lunarNodeLabel(computed.qizhengResult?.data.input.options?.nodeModel);
    const sources = promptSectionsFromCopy([
      { id: 'minglu-overview', title: '命录综合资料（V2 聚合）', lines: [
        rangeNotice,
        `${source.gender === 'male' || source.gender === 'female' ? `性别：${formatBaziGenderLabel(source.gender)}；` : ''}${birthClockText ? `出生：${birthClockText}` : ''}${locationMeta}${anchorInfoText}；主题：${topicLabels[topic]}${detailMode === 'full' ? '；详略：完整' : ''}。`,
        qizhengNode && `七政罗计取${qizhengNode}。`,
      ] },
      { id: 'situation', title: '局势要点', lines: compactDigest },
      { title: '南半球节令对照说明', lines: [southernHemisphereNote] },
      { title: '出生时间校正', lines: [
        computed.chinaDstBasis && `统一按中国历史夏令时回拨一小时，排盘钟表 ${computed.chinaDstBasis.localDateTime}。`,
        birthClockSplitNotice,
      ].filter(Boolean) as string[] },
      { lines: [synthesisText] },
      { lines: [readingEvidence('minglu', options, {
        duzhen: () => {
          const anchors = evidenceLabels.flatMap(([key, label]) => {
            const axis = axes.find(dim => dim[key]);
            return axis ? [`${label}（${axis[key]}）`] : [];
          });
          return `依次核对${anchors.join('、') || '已列章节'}，分开说明各自的时基与证据。`;
        },
        hecan: () => {
          const pairs = axes.map(dim => ({
            label: dim.label,
            facts: evidenceLabels.flatMap(([key, label]) => dim[key] ? [`${label}（${dim[key]}）`] : []),
          }));
          const pair = pairs.find(({ facts }) => facts.length > 1);
          const contrast = pair ? `${pair.label}并列${pair.facts.slice(0, 2).join('、')}` : '同题资料不足，不作互证';
          return `题域「${crossSynthesis.topicLabel}」，${contrast}。`
            + (baziZiweiAlignment?.kind === 'exact' && baziZiweiCorroboration ? '八字与紫微可就已列同刻证据互参。' : alignmentReason)
            + (directionConflicts.length ? `另有${directionConflicts.length}项方位分歧，须按场景区分。` : '');
        },
      })] },
    ]);
    const tail = promptSectionsFromCopy([
      { id: 'minglu-omissions', title: '未计算项目与原因', lines: [omittedText] },
      { lines: [glossaryText] },
      { lines: [classics] },
      { id: 'minglu-focus', title: '重点', lines: focusLines },
    ]);
    const chaptersForPrompt = sections.flatMap(mingluPromptChapter);
    const visible = natalOnly ? chaptersForPrompt.filter((s) => !isTimingSection(s)) : chaptersForPrompt;
    return documentPrompt(createPromptDocument([...sources, ...visible, ...tail], question || undefined));
  };
  return { data, renderPrompt };
}

export function renderMingluPrompt(...args: Parameters<typeof prepareMingluRender>) {
  const { data, renderPrompt } = prepareMingluRender(...args);
  return { data, prompt: renderPrompt() };
}

export async function renderMingluFollowup(source: MingluSource, computed: MingluComputed,
  question: string, options: MingluInput['prompt'], currentTime: string, timingMode = computed.timingMode) {
  const followup = await prepareMingluQuestion(source, computed, question, options, currentTime, timingMode);
  return { text: followup.renderPrompt().text };
}

export function preparePrivateMinglu(source: MingluSource, computed: MingluComputed, options?: MingluPromptOptions) {
  const optionsKey = JSON.stringify(options ?? null);
  const cached = recentMingluRenders.get(computed);
  if (cached?.optionsKey === optionsKey) return cached.prepared;
  const stableOptions = options && copyMingluComputed(options);
  const result = prepareMingluRender(copyMingluComputed(source), computed, computed.baziQuestion, stableOptions);
  let prompt: { text: string } | undefined;
  const prepared = { data: result.data, renderPrompt: () => prompt ??= result.renderPrompt() };
  recentMingluRenders.set(computed, { optionsKey, prepared });
  return prepared;
}

// 每份已核验的原盘只复用最近一次同钟、同模式的追问。选项仍由展示层独立匹配。
const lastQuestion = new WeakMap<MingluComputed, MingluComputed>();

export async function prepareMingluQuestion(source: MingluSource, original: MingluComputed, question: string,
  options: MingluPromptOptions, currentTime: string, timingMode: FortuneTimingMode, context?: RuntimeContext) {
  if (original.timingMode !== timingMode || original.subsystemSources.currentTime !== currentTime) {
    const updated = await readPrivateMingluComputed(source, question, context, currentTime, { timingMode });
    return preparePrivateMinglu(source, updated, options);
  }
  if (original.baziQuestion === question) return preparePrivateMinglu(source, original, options);
  let updated = lastQuestion.get(original);
  if (updated?.baziQuestion !== question) {
    updated = await renderMingluChapters(original, question, context);
    lastQuestion.set(original, updated);
  }
  return preparePrivateMinglu(source, updated, options);
}

export type MingluRendered = ReturnType<typeof renderMingluPrompt>;
