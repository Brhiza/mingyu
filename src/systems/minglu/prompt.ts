import tables from '../data/minglu-tables.json';
import rules from '../data/minglu-copy.json';
import { bulletList, formatSections, kvLines } from '../shared/declarative';
import { formatCorroborationSection, formatCrossSystemBalanceSection } from '../bazi-ziwei-corroboration';
import { parsePromptBlocks, renderPromptBlocks } from '../../prompt/prompt-blocks';
import { splitPromptQuestion } from '../../prompt/prompt-question';
import { getOppositeSeasonBranch } from '../ganzhi-foundation';
import { renderAstrolabeIndependentData } from '../astrolabe';
import { BAZI_COMPACT_TIMING_HEADING, selectBaziNatalClassics } from '../bazi';
import { formatPatternRelations } from '../bazi/pattern-relations';
import { renderQizhengData } from '../qizheng';
import { selectZiweiClassicsForPalaces } from '../ziwei';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { formatPairedCorroborationSection } from '../hecan/corroboration';
import { buildMethodSituationDigest } from '../situation-digest';
import { dedupeExcerpts, formatClassicExcerpts, selectBazhaiClassics } from '../classics/index';
import {
  chapterIds,
  chapters,
  copyMingluComputed,
  mingluBaziTiming,
  retimeMingluBazi,
  topicLabels,
  withMingluQuestion,
  type ChapterId,
  type MingluComputed,
  type MingluInput,
  type MingluPromptOptions,
  type MingluSource,
} from './chart-cache';
import { buildCrossSynthesis, collectMatchedGlossary, extractMingluDepth } from './synthesis';

type ChapterRenderer = (
  computed: MingluComputed, question: string, baziTimingQuestion: string, full: boolean,
) => string | undefined;

const chapterAdapters: Partial<Record<ChapterId, ChapterRenderer>> = {
  bazi: (c, _q, timingQuestion, full) => full && timingQuestion !== c.baziQuestion
    ? retimeMingluBazi(c, timingQuestion) : c.baziResult.prompt.text,
  astrolabe: ({ astrolabeResult: result, baziQuestion, subsystemSources, timingMode }, question, _timing, full) => {
    if (!result) return;
    const { currentTime: referenceTime } = subsystemSources;
    return full && question !== baziQuestion && referenceTime && !result.data.flow
      ? renderAstrolabeIndependentData(result.data, question, undefined, { referenceTime, timingMode }).text
      : result.prompt.text;
  },
  qizheng: ({ qizhengResult: result, baziQuestion, subsystemSources, timingMode }, question, _timing, full) => {
    if (!result) return;
    const { currentTime } = subsystemSources;
    return full && question !== baziQuestion && currentTime && !result.data.flowing
      ? renderQizhengData(result.data, question, undefined, currentTime, timingMode).text
      : result.prompt.text;
  },
};

const compactOmissions: Partial<Record<ChapterId, readonly string[]>> = tables.compactOmissions;
const focusLabels = Object.entries(rules.focusLabels) as [keyof typeof rules.focusLabels, string][];

function buildSections(computed: MingluComputed, detailMode: 'compact' | 'full',
  baziTimingQuestion = computed.baziQuestion, question = computed.baziQuestion) {
  const full = detailMode === 'full';
  return chapterIds.flatMap((id) => {
    const chapter = chapters[id];
    const adapt = chapterAdapters[id];
    const result = computed[chapter.result];
    const text = adapt ? adapt(computed, question, baziTimingQuestion, full) : result?.prompt.text;
    if (text === undefined) return [];
    const blocks = parsePromptBlocks(splitPromptQuestion(text).body).filter((block) =>
      !/^【(?:局势要点|任务|限制与任务|限制|问题)】$/u.test(block.header)
      && !(id === 'bazhai' && /未提供住宅坐山|缺少住宅方向/u.test(block.body))
      && (full || !compactOmissions[id]?.includes(block.header.slice(1, -1))));
    let markdown = renderPromptBlocks((full ? blocks : blocks.slice(0, 4)).map((block, index) => {
      const header = chapter.heading && block.header === `【${chapter.heading}】` ? `【${chapter.overview}】` : block.header;
      let body = block.body;
      if (!full && id !== 'bazi' && index === 0) {
        body = body
          .replace(/(?:^|\n)(?:性别：[^；\n]*；|称谓：[^；\n]*；)?(?:出生|当地公历)[：:\s][^\n。；]*[；。]\s*/gu, '\n')
          .replace(/^(?:性别|出生)[：:\s][^\n]+(?:\n|$)/gmu, '')
          .trim() || body;
      }
      if (!full && id === 'ziwei') {
        body = body
          .replace(/；四圈［[^］]*］/gu, '')
          .replace(/；大限(?:9[5-9]|1\d\d)–\d+岁/gu, '');
      }
      return { ...block, header, body };
    }));
    if (id === 'bazi' && !full && computed.patternRelations && !markdown.includes('【格局组合与互制关系】')) {
      markdown += `\n\n【格局组合与互制关系】\n${formatPatternRelations(computed.patternRelations, { compact: true })}`;
    }
    return [{ id, title: chapter.title, markdown }];
  });
}

const recentMingluRenders = new WeakMap<MingluComputed, {
  optionsKey: string; prepared: ReturnType<typeof prepareMingluRender>;
}>();
const recentMingluFollowups = new WeakMap<MingluComputed, { key: string; text: string }>();

export function prepareMingluRender(
  source: MingluSource,
  computed: MingluComputed,
  question: string,
  options?: MingluInput['prompt'],
  sections = buildSections(computed, options?.detailMode ?? 'compact', question, question),
) {
  const detailMode = options?.detailMode ?? 'compact';
  const topic = options?.topic ?? 'overview';
  const savedTiming = detailMode === 'full' && computed.baziResult.data.fortune
    ? sections[0].markdown.split('\n\n').find((block) => block.startsWith(`${BAZI_COMPACT_TIMING_HEADING}\n`)) ?? ''
    : undefined;
  const baziTimingQuestion = savedTiming !== undefined && savedTiming !== mingluBaziTiming(computed, '') ? question : undefined;
  const omittedText = computed.omitted.map((item) => `- **${item.system}**：${item.reason}`).join('\n');
  const depth = extractMingluDepth(computed);
  const crossSynthesis = buildCrossSynthesis(computed, topic, depth);
  const matchedGlossary = collectMatchedGlossary(computed, depth);
  const markdown = [
    '# 命录综合资料',
    ...sections.map((section) => `## ${section.title}\n\n${section.markdown}`),
    ...(omittedText ? [`## 未计算项目与原因\n\n${omittedText}`] : []),
  ].join('\n\n');
  const southernHemisphereNote = source.location && source.location.latitude < 0
    ? (() => {
        const baziChart = computed.baziResult.data.chart;
        const monthBranch = baziChart?.pillars.month.zhi;
        const mirrorBranch = monthBranch ? getOppositeSeasonBranch(monthBranch) : null;
        return `出生地位于南半球（纬度 ${source.location.latitude}°）：八字主盘仍按全球统一节气（太阳黄经）起${monthBranch ? `${monthBranch}月` : '月令'}；若按南半球寒暖季节反推调候派参看，对应季节月令约为${mirrorBranch ? `${mirrorBranch}月` : '对冲六合节令'}，仅作流派对照附注。`;
      })()
    : undefined;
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
      ? `${baziZiweiAlignment.reason}（不可强行并盘互证）` : rules.unconfirmedAlignment;
    const otherSystems = sections.filter(({ id }) => id !== 'bazi' && id !== 'ziwei').map(({ id }) => chapters[id].summary).join('、');
    const boundaryNotes = [
      !baziZiweiCorroboration && computed.ziweiResult && `- 八字×紫微互证边界：${alignmentReason}`,
      otherSystems && rules.unpairedBoundary.replace('{systems}', otherSystems),
      computed.bazhaiResult && !source.house && rules.housingBoundary,
      ...directionConflicts.slice(0, 3).map((conflict) => `- 跨体系方位权衡提示：${conflict}。`),
    ].filter(Boolean);
    const synthesisText = [
      `【跨体系同题合参对照（${crossSynthesis.topicLabel}）】`,
      ...crossSynthesis.dimensions.map((dim) => [
        `- **${dim.label}**：`,
        `  - 八字：${dim.baziFocus}`,
        ...bulletList(kvLines(focusLabels.map(([key, label]) => [label, dim[key]])), '  - '),
      ].join('\n')),
      ...(crossSynthesis.baziZiweiCorroboration
        ? [
            '【八字×紫微专用结构化互证（同确切出生时刻）】',
            formatCorroborationSection(crossSynthesis.baziZiweiCorroboration),
            formatCrossSystemBalanceSection(crossSynthesis.baziZiweiCorroboration, { compact: detailMode !== 'full' }),
          ]
        : []),
      ...(crossSynthesis.pairedCorroborations.length
        ? ['【同源互证】', ...crossSynthesis.pairedCorroborations.map(formatPairedCorroborationSection)]
        : []),
      ...boundaryNotes,
    ].join('\n');
    const glossaryText = detailMode === 'full' && matchedGlossary.length
      ? `【盘面命中核心术语释义（共 ${matchedGlossary.length} 条）】\n${matchedGlossary.map((g) => `- **${g.term}**（${g.category}）：${g.shortDesc}`).join('\n')}`
      : '';
    const classics = options?.includeClassics
      ? (() => {
          const baziData = computed.baziResult.data;
          const baziExcerpts = baziData.chart ? selectBaziNatalClassics(baziData.chart)
            : baziData.unknown?.segments.flatMap((segment) => selectBaziNatalClassics(segment, { isUnknownTime: true })) ?? [];
          const ziweiData = computed.ziweiResult?.data;
          const ziweiExcerpts = !ziweiData
            ? []
            : 'unknown' in ziweiData
              ? ziweiData.unknown.candidates.flatMap((c) =>
                  selectZiweiClassicsForPalaces(c.chart.natal.palaces, { isUnknownTime: true }),
                )
              : selectZiweiClassicsForPalaces(ziweiData.natal.palaces, { isUnknownTime: false });
          const bazhaiData = computed.bazhaiResult?.data;
          const bazhaiExcerpts = bazhaiData
            ? selectBazhaiClassics(
                bazhaiData.housePalaces.length
                  ? bazhaiData.housePalaces.flatMap((p) =>
                      p.starPalaces
                        .filter((x) => x.label === '生气' || x.label === '延年' || x.label === '绝命')
                        .map((x) => x.label),
                    )
                  : bazhaiData.mingPalaces.flatMap((p) =>
                      p.palaces.filter((x) => x.label === '生气' || x.label === '天医' || x.label === '绝命').map((x) => x.label),
                    ),
              )
            : [];
          return formatClassicExcerpts(
            dedupeExcerpts([...baziExcerpts, ...ziweiExcerpts, ...bazhaiExcerpts]),
            '典籍片段',
            { showEmptyNote: true },
          );
        })()
      : '';
    const digestLines = buildMethodSituationDigest('minglu', {
      bazi: computed.baziResult.data,
      ziwei: computed.ziweiResult?.data ?? null,
      astrolabe: computed.astrolabeResult?.data ?? null,
      baziZiweiCorroboration: crossSynthesis.baziZiweiCorroboration,
    }, question);
    const promptText = formatSections([
      { title: '命录综合资料（V2 聚合）', lines: [
        `${source.gender === 'male' ? '性别：乾造（男）；' : source.gender === 'female' ? '性别：坤造（女）；' : ''}主题：${topicLabels[topic]}；详略：${detailMode === 'full' ? '完整' : '精简'}。`,
      ] },
      { title: '局势要点', lines: digestLines },
      { title: '南半球节令对照说明', lines: [southernHemisphereNote] },
      { title: '出生时间校正', lines: [computed.chinaDstBasis &&
        `统一按中国历史夏令时回拨一小时，排盘钟表 ${computed.chinaDstBasis.localDateTime}。`] },
      { lines: [synthesisText] },
      ...sections.map(({ title, markdown }) => ({ lines: [`【${title}】\n${markdown}`] })),
      { title: '未计算项目与原因', lines: [omittedText] },
      { lines: [glossaryText] },
      { lines: [classics] },
      { title: '重点', lines: topic !== 'overview' ? [`围绕「${topicLabels[topic]}」核对已计算体系，未计算项目不补造。`] : [] },
      { title: '问题', lines: [question] },
    ]);
    return { text: promptText };
  };
  return { data, renderPrompt };
}

export function renderMingluPrompt(...args: Parameters<typeof prepareMingluRender>) {
  const { data, renderPrompt } = prepareMingluRender(...args);
  return { data, prompt: renderPrompt() };
}

export async function renderMingluFollowup(source: MingluSource, computed: MingluComputed,
  question: string, options: MingluInput['prompt'], currentTime: string, timingMode?: FortuneTimingMode) {
  const followup = await withMingluQuestion(computed, question, currentTime, timingMode);
  return prepareMingluRender(source, followup, question, options).renderPrompt();
}

export function preparePrivateMinglu(source: MingluSource, computed: MingluComputed, options?: MingluPromptOptions) {
  const optionsKey = JSON.stringify(options ?? null);
  const cached = recentMingluRenders.get(computed);
  if (cached?.optionsKey === optionsKey) return cached.prepared;
  const stableOptions = options && copyMingluComputed(options);
  const result = prepareMingluRender(copyMingluComputed(source), computed, computed.baziQuestion, stableOptions);
  let text: string | undefined;
  const prepared = { data: result.data, renderPrompt: () => ({ text: text ??= result.renderPrompt().text }) };
  recentMingluRenders.set(computed, { optionsKey, prepared });
  return prepared;
}

export async function renderPrivateMingluFollowup(source: MingluSource, computed: MingluComputed, question: string,
  options: MingluPromptOptions, currentTime: string, timingMode: FortuneTimingMode) {
  const key = JSON.stringify([question, options, currentTime, timingMode]);
  const cached = recentMingluFollowups.get(computed);
  if (cached?.key === key) return { text: cached.text };
  const stableOptions = options && copyMingluComputed(options);
  const { text } = await renderMingluFollowup(copyMingluComputed(source), computed, question, stableOptions, currentTime, timingMode);
  recentMingluFollowups.set(computed, { key, text });
  return { text };
}

export type MingluRendered = ReturnType<typeof renderMingluPrompt>;
