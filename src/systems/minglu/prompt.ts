import { createPromptDocument, documentPrompt, promptSectionsFromCopy } from '../../prompt/prompt-document';
import rules from '../data/minglu-copy.json';
import { bulletList, kvLines } from '../shared/declarative';
import { formatCorroborationSection, formatCrossSystemBalanceSection } from '../bazi-ziwei-corroboration';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { BAZI_COMPACT_TIMING_HEADING } from '../bazi';
import { baziCompactTimingUsesDefaultWindow } from '../bazi/render';
import { formatCivilDate } from '../shared/fixed-offset-time';
import { formatBaziGenderLabel } from '../bazi/natal-facts';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { formatPairedCorroborationSection } from '../hecan/corroboration';
import { buildMethodSituationDigest } from '../situation-digest';
import { chapters, copyMingluComputed, mingluBaziTiming, topicLabels, withMingluQuestion, type MingluComputed, type MingluInput, type MingluPromptOptions, type MingluSource, } from './chart-cache';
import { buildAnchorInfoText, buildMingluClassics, buildSections, buildSouthernHemisphereNote, computeBirthClockSplitNotice, mingluChapterSections, mingluPromptChapter, } from './chapter-trimmer';
import { buildCrossSynthesis, collectMatchedGlossary, extractMingluDepth, resolveMingluSubjectAge, } from './synthesis';
import { buildCompactTimingText } from './timing-digest';
import { buildMingluQuestionTopicLens } from './topic-synthesis';

const focusLabels = Object.entries(rules.focusLabels) as [keyof typeof rules.focusLabels, string][];

const recentMingluRenders = new WeakMap<MingluComputed, {
  optionsKey: string;
  prepared: ReturnType<typeof prepareMingluRender>;
}>();
const recentMingluFollowups = new WeakMap<MingluComputed, { key: string; prompt: { text: string } }>();

export function prepareMingluRender(
  source: MingluSource,
  computed: MingluComputed,
  question: string,
  options?: MingluInput['prompt'],
  providedSections?: ReturnType<typeof buildSections>,
) {
  const detailMode = options?.detailMode ?? 'compact';
  const topic = options?.topic ?? 'overview';
  const { age, isMinor } = resolveMingluSubjectAge(computed, question);
  const birthClockSplitNotice = computeBirthClockSplitNotice(source, computed);
  const sections = providedSections ?? buildSections(
    computed,
    detailMode,
    question,
    question,
    Boolean(birthClockSplitNotice),
    isMinor,
  );
  const savedTiming = detailMode === 'full' && computed.baziResult.data.fortune
    ? mingluChapterSections(sections[0]).find(({ id }) => id === 'bazi-timing-summary')?.body ?? ''
    : undefined;
  const defaultBaziWindow = !providedSections && savedTiming !== undefined && baziCompactTimingUsesDefaultWindow(
    computed.baziResult.data, question, computed.subsystemSources.currentTime, computed.timingMode,
  );
  const baziTimingQuestion = savedTiming !== undefined && !defaultBaziWindow
    && savedTiming !== mingluBaziTiming(computed, '').slice(BAZI_COMPACT_TIMING_HEADING.length + 1) ? question : undefined;
  const omittedText = computed.omitted.map((item) => `- **${item.system}**：${item.reason}`).join('\n');
  const depth = extractMingluDepth(computed);
  const crossSynthesis = buildCrossSynthesis(computed, topic, depth, question);
  const matchedGlossary = collectMatchedGlossary(computed, depth);
  const markdown = [
    '# 命录综合资料',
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
      compactHousingBoundary,
      ...directionConflicts.slice(0, 3).map((conflict) => `- 跨体系方位权衡提示：${formatDirectionConflict(conflict)}。`),
    ].filter(Boolean);

    const compactTimingText = buildCompactTimingText(computed, question, detailMode, topic, isMinor);
    const synthesisText = [
      `【跨体系同题合参对照（${crossSynthesis.topicLabel}）】`,
      ...crossSynthesis.dimensions.map((dim) => {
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
            formatCorroborationSection(crossSynthesis.baziZiweiCorroboration, { hasCompactTiming: Boolean(compactTimingText) }),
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
    const digestLines = buildMethodSituationDigest('minglu', {
      bazi: computed.baziResult.data,
      ziwei: computed.ziweiResult?.data ?? null,
      astrolabe: computed.astrolabeResult?.data ?? null,
      baziZiweiCorroboration: crossSynthesis.baziZiweiCorroboration,
    }, question);

    const birthChart = computed.baziResult.data.chart;
    const birthClockText = birthChart
      ? birthChart.basis.localDateTime.replace('T', ' ').slice(0, 16)
      : source.birth
        ? formatCivilDate(source.birth)
        : '';
    const anchorInfoText = buildAnchorInfoText(source, computed, age, isMinor);
    const locationMeta = source.location
      ? `；${source.location.locationName ?? ''}(${source.location.longitude.toFixed(1)}E,${source.location.latitude.toFixed(1)}N)`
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

    const sources = promptSectionsFromCopy([
      { id: 'minglu-overview', title: '命录综合资料（V2 聚合）', lines: [
        `${source.gender === 'male' || source.gender === 'female' ? `性别：${formatBaziGenderLabel(source.gender)}；` : ''}${birthClockText ? `出生：${birthClockText}` : ''}${locationMeta}${anchorInfoText}；主题：${topicLabels[topic]}${detailMode === 'full' ? '；详略：完整' : ''}。`,
      ] },
      { id: 'situation', title: '局势要点', lines: digestLines },
      { title: '南半球节令对照说明', lines: [southernHemisphereNote] },
      { title: '出生时间校正', lines: [
        computed.chinaDstBasis && `统一按中国历史夏令时回拨一小时，排盘钟表 ${computed.chinaDstBasis.localDateTime}。`,
        birthClockSplitNotice,
      ].filter(Boolean) as string[] },
      { lines: [synthesisText] },
    ]);
    const tail = promptSectionsFromCopy([
      { id: 'minglu-omissions', title: '未计算项目与原因', lines: [omittedText] },
      { lines: [glossaryText] },
      { lines: [classics] },
      { id: 'minglu-focus', title: '重点', lines: focusLines },
    ]);
    return documentPrompt(createPromptDocument([...sources, ...sections.flatMap(mingluPromptChapter), ...tail], question || undefined));
  };
  return { data, renderPrompt };
}

export function renderMingluPrompt(...args: Parameters<typeof prepareMingluRender>) {
  const { data, renderPrompt } = prepareMingluRender(...args);
  return { data, prompt: renderPrompt() };
}

export async function renderMingluFollowup(source: MingluSource, computed: MingluComputed,
  question: string, options: MingluInput['prompt'], currentTime: string, timingMode?: FortuneTimingMode) {
  const followup = await withMingluQuestion(computed, question, currentTime, timingMode, options?.detailMode === 'full');
  return prepareMingluRender(source, followup, question, options).renderPrompt();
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

export async function renderPrivateMingluFollowup(source: MingluSource, computed: MingluComputed, question: string,
  options: MingluPromptOptions, currentTime: string, timingMode: FortuneTimingMode) {
  const key = JSON.stringify([question, options, currentTime, timingMode]);
  const cached = recentMingluFollowups.get(computed);
  if (cached?.key === key) return cached.prompt;
  const stableOptions = options && copyMingluComputed(options);
  const prompt = await renderMingluFollowup(copyMingluComputed(source), computed, question, stableOptions, currentTime, timingMode);
  recentMingluFollowups.set(computed, { key, prompt });
  return prompt;
}

export type MingluRendered = ReturnType<typeof renderMingluPrompt>;
