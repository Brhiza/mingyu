import tables from './liuyao/data/liuyao-data.json';
import { formatSections } from './shared/declarative';
import { buildLiuyaoGuaShenAndShenshaSummary, buildLiuyaoPatternRelations, summarizeYaoVerdicts } from './liuyao/pattern-relations';
import { adjudicateHiddenSpirits } from './liuyao/hidden-spirit-verdict';
import { reconstruct } from './liuyao/reconstruct';
export { buildLiuyaoPatternRelations, summarizeYaoVerdicts } from './liuyao/pattern-relations';
export { adjudicateHiddenSpirits } from './liuyao/hidden-spirit-verdict';
export { reconstruct } from './liuyao/reconstruct';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { PromptMeta } from '../prompt/prompt-meta';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import { evaluateLiuyaoSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import type { z } from 'zod';
import { castLiuyao } from './liuyao/cast';
import { generateLiuyaoChart } from './liuyao/chart';
import type { LiuyaoEvidenceTopic } from './liuyao/evidence-types';
import { analyzeLiuyaoEvidence } from './liuyao/evidence';
import type { LiuyaoData } from './liuyao/types';
import type { liuyaoInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import {
  ensureYilinLoaded,
  formatClassicExcerpts,
  formatReferenceClassics,
  selectLiuyaoClassics,
  type ReferenceClassicEntry,
} from './classics/index';
import reference from './liuyao-reference.json';
import { parseQuestionContext } from './question-context';
import { buildMethodSituationDigest } from './situation-digest';
import { stripLiuyaoFanfuTextbookGloss } from './situation-digest/liuyao';
import { buildLiuyaoTopicFocusBlock } from './liuyao/topic-focus';

type Input = z.infer<typeof liuyaoInput>;
type Options = Input['prompt'];
type QuestionContext = ReturnType<typeof parseQuestionContext>;
const evidenceTopics: ReadonlySet<string> = new Set([
  'ganqing', 'shiye', 'caifu', 'guaishen', 'litigation', 'academic', 'house', 'lost',
  'travel', 'family', 'social', 'decision',
]);

const TEMPLATE_TO_TOPIC_ID: Partial<Record<string, 'relationship' | 'career' | 'wealth'>> = {
  ganqing: 'relationship',
  shiye: 'career',
  caifu: 'wealth',
};

const TOPIC_ID_TO_LIUYAO_TEMPLATE: Partial<Record<string, LiuyaoEvidenceTopic>> = {
  relationship: 'ganqing',
  career: 'shiye',
  wealth: 'caifu',
  academic: 'academic',
  family: 'family',
  timing: 'general',
  general: 'general',
};

function resolveTopic({ inferredTopic }: QuestionContext, options: Options, question = '') {
  if (options?.liuyaoTemplate) return options.liuyaoTemplate;
  if (options?.topicId && TOPIC_ID_TO_LIUYAO_TEMPLATE[options.topicId]) {
    return TOPIC_ID_TO_LIUYAO_TEMPLATE[options.topicId]!;
  }
  if (inferredTopic === 'ganqing' && !/(?:感情|婚|恋|伴侣|对象|夫妻|桃花|姻缘|正缘|前任|暗恋|相亲|暧昧|分手|复合|复婚|离婚|配偶|另一半|表白|求婚|领证|情感)/u.test(question)) {
    return 'general';
  }
  return evidenceTopics.has(inferredTopic ?? '') ? inferredTopic as LiuyaoEvidenceTopic : 'general';
}

export function evidenceForQuestion(chart: Parameters<typeof analyzeLiuyaoEvidence>[0], question: string, options: Options) {
  const parsed = parseQuestionContext(question);
  return buildLiuyaoEvidence(chart, {
    topic: resolveTopic(parsed, options, question),
    ...(question.includes('【求测背景】') && parsed.liuyaoRelative ? { usefulGodRelative: parsed.liuyaoRelative } : {}),
    ...(options?.schools?.length ? { schools: options.schools } : {}),
  });
}

type Evidence = ReturnType<typeof analyzeLiuyaoEvidence> & { hiddenSpiritVerdicts?: ReturnType<typeof adjudicateHiddenSpirits> };

export function buildLiuyaoEvidence(data: Parameters<typeof analyzeLiuyaoEvidence>[0], options: Parameters<typeof analyzeLiuyaoEvidence>[1]) {
  return { ...analyzeLiuyaoEvidence(data, options), hiddenSpiritVerdicts: adjudicateHiddenSpirits(data) };
}

export async function buildPrompt(data: LiuyaoData, evidence: Evidence, question: string, options: Options, _now: string, timeLabel = '起卦', context?: RuntimeContext, includeQuestion = true) {
  const selection = resolvePromptSelection('liuyao', options)
    ?? (options?.liuyaoTemplate && options.liuyaoTemplate !== 'general'
      ? (TEMPLATE_TO_TOPIC_ID[options.liuyaoTemplate]
          ? resolvePromptSelection('liuyao', { topicId: TEMPLATE_TO_TOPIC_ID[options.liuyaoTemplate] })
          : options.liuyaoTemplate === 'guaishen'
            ? { section: '解读主题：身心\n分析范围：当前事项', task: '' }
            : null)
      : null);
  const parsed = parseQuestionContext(question);
  const template = resolveTopic(parsed, options, question);
  const schools = formatSchoolGuidance(options?.schools, reference.schools, {
    multiNote: tables.promptText.multiSchool,
  });
  const changingCount = data.changingYaos.filter((line) => line.isChanging).length;
  const hasVoidYao = data.yaosDetail.some((y) => y.isVoid);
  const hasMonthBreakYao = data.yaosDetail.some((y) => y.isMonthBreak);
  const hasClashOrPunishment = evidence.lineFacts.some((l) =>
    l.constraints.some((c) => /日冲|月冲|三刑|自刑|相刑/u.test(c)),
  );
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'liuyao-select-use-deity') {
            const matched = Boolean(
              data.palace?.name && data.yaosDetail.length === 6 && evidence.candidates.length > 0,
            );
            return {
              matched,
              matchedCondition: `纳甲装卦完整（${data.palace.name}宫${data.originalName}），已列出 ${evidence.candidates.length} 项用神候选与世应定位`,
            };
          }
          if (entry.id === 'liuyao-strength-and-change') {
            const triggers = [
              changingCount > 0 ? `${changingCount} 爻发动` : '',
              hasVoidYao ? '旬空' : '',
              hasMonthBreakYao ? '月破' : '',
              hasClashOrPunishment ? '冲刑' : '',
            ].filter(Boolean);
            return {
              matched: triggers.length > 0,
              matchedCondition: `本卦实测存在${triggers.join('、')}条件`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  let zhouyi = '';
  let zhouyiEdition: Awaited<ReturnType<(typeof import('./zhouyi-text'))['ensureZhouyiLoaded']>> | undefined;
  let yilinEntries: Awaited<ReturnType<typeof ensureYilinLoaded>> | undefined;
  if (options?.includeClassics) {
    const zhouyiMod = await import('./zhouyi-text');
    [zhouyiEdition, yilinEntries] = await Promise.all([
      zhouyiMod.ensureZhouyiLoaded(context?.staticDataset),
      ensureYilinLoaded(context?.staticDataset),
    ]);
    zhouyi = zhouyiMod.hexagramClassics(
      data.originalName,
      data.changedName!,
      data.changingYaos.filter((line) => line.isChanging).map((line) => line.position),
      zhouyiEdition.hexagrams,
    );
  }
  const actualChangeTypes: string[] = data.yaosDetail
    .filter((y) => y.isChanging)
    .flatMap((y) => [y.changeDirection, ...(y.changeRelations ?? [])])
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  const structSummary = evidence.structureFacts.map((s) => s.promptText).join(' ');
  const focusCandidate = evidence.selectedCandidate ?? evidence.candidates[0];
  const focusConstraints = focusCandidate?.constraints ?? [];
  let voidStatusHint: string | undefined;
  let monthBreakConstraint: string | undefined;
  for (const constraints of [focusConstraints, ...evidence.lineFacts.map((line) => line.constraints)]) {
    for (const constraint of constraints) {
      if (constraint.includes('本爻空亡')) voidStatusHint ??= constraint;
      if (constraint.includes('月破')) monthBreakConstraint ??= constraint;
    }
    if (voidStatusHint && monthBreakConstraint) break;
  }
  const tabooCounter = evidence.counterEvidenceFacts.find((c) => c.key === 'liuyao:counter:taboo-active');
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectLiuyaoClassics({
          movingCount: changingCount,
          hasFuShen: evidence.hiddenSpiritFacts.length > 0,
          category: options?.liuyaoTemplate
            ? (template === 'general' ? undefined : template)
            : (parsed.liuyaoCategory ?? (template === 'general' ? undefined : template)),
          changeTypes: actualChangeTypes,
          isSixClash: structSummary.includes('六冲'),
          isSixHarmony: structSummary.includes('六合'),
          fanFuYin: structSummary,
          originalHexagram: data.originalName,
          changedHexagram: data.changedName ?? data.originalName,
          hasVoid: Boolean(voidStatusHint) || hasVoidYao,
          voidStatus: voidStatusHint,
          hasMonthBreak: Boolean(monthBreakConstraint) || hasMonthBreakYao,
          monthBreakRescued: Boolean(monthBreakConstraint?.includes('有救')),
          hasTabooClash: Boolean(tabooCounter),
          tabooMitigation: tabooCounter?.detail,
          schools: options.schools?.map((s) => reference.schools[s]?.label ?? s),
          zhouyiEdition,
          yilinEntries,
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const digestLines = buildMethodSituationDigest('liuyao', { ...data, evidenceAnalysis: evidence }, question);
  const offsetMins = data.timezoneOffsetMinutes ?? 480;
  const effectiveTs = data.timeContext
    ? Math.floor((data.timestamp + data.timeContext.totalCorrectionMinutes * 60_000) / 1000) * 1000
    : data.timestamp;
  const clockStr = new Date(effectiveTs + offsetMins * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const timeDesc = data.timeContext
    ? `真太阳时(经度 ${data.timeContext.longitude}°)`
    : offsetMins === 480
      ? '北京时间'
      : `UTC${offsetMins >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(offsetMins) / 60)).padStart(2, '0')}:${String(Math.abs(offsetMins) % 60).padStart(2, '0')}`;
  const schoolAlgoEval = formatSchoolAlgorithmSection(evaluateLiuyaoSchoolAlgorithms({ ...data, evidenceAnalysis: evidence }, options?.schools));
  const schoolAlgoLines = [
    ...(schoolAlgoEval ? [schoolAlgoEval.replace(/^【流派算法口径核验】\n/, '')] : []),
    ...(evidence.schoolAlgorithms?.length
      ? evidence.schoolAlgorithms.map((item) => `${item.label}：卦身口径＝${item.guaShenRule}；日冲口径＝${item.dayClashRule}；本盘核验：${item.findings.join('；')}。`)
      : []),
  ];
  const schoolAlgorithmSection = schoolAlgoLines.length ? `【流派算法口径核验】\n${schoolAlgoLines.join('\n')}` : '';
  const hiddenVerdicts = (evidence.hiddenSpiritVerdicts ?? adjudicateHiddenSpirits(data))
    .map((item) => `第${item.position}爻${item.sixRelative}${item.branch} ${item.verdict}${item.conditions.length ? `，条件 ${item.conditions.join('、')}` : ''}${item.counters.length ? `，反证 ${item.counters.join('、')}` : ''}${item.pending.length ? `，尚待：${item.pending.map((s) => s.replace(/^待/u, '')).join('、')}` : ''}`);
  const hiddenLines = evidence.hiddenSpiritFacts.map((item) =>
    item.promptText.replace(/；出伏仍需结合日月、动爻及旺衰综合核验$/, ''),
  );
  const yaoVerdicts = summarizeYaoVerdicts(data, evidence, question);
  const onlyHitShensha = (options as { detailMode?: string } | undefined)?.detailMode !== 'full' && !options?.includeClassics;
  const preserveEvidence = Boolean(options?.includeClassics);
  const structureNote = preserveEvidence
    ? evidence.structureFacts.map((fact) => stripLiuyaoFanfuTextbookGloss(fact.promptText)).join('；')
    : '';
  const selectedKey = evidence.selectionFact.selectedCandidateKey;
  const selectedCand = selectedKey ? evidence.candidates.find((c) => c.key === selectedKey) : undefined;
  const templateTitle = options?.liuyaoTemplate ? reference.templates[options.liuyaoTemplate]?.split('；')[0] : '';
  const auxCandText = evidence.candidates
    .filter((c) => c.key !== selectedKey && !/^(?:通用主轴|世爻主轴|应爻辅轴|动爻触发第\d+爻)$/u.test(c.label))
    .map((c) => c.references.length
      ? `${c.label}：${c.references.map((r) => `${r.source === '伏神' ? '伏' : ''}${r.position}爻${r.sixRelative}${r.branch}${r.wuxing}`).join('、')}`
      : c.promptText.replace(/（[^）]+）/g, ''))
    .join('；');
  const useGodBlock = preserveEvidence
    ? [
        yaoVerdicts,
        evidence.selectionFact.promptText,
        ...evidence.candidates.map((item) => item.promptText),
        ...evidence.godChain.map((item) => `${item.role}${item.wuxing}：${item.references.length ? `见${item.references.map((ref) => `${ref.source}${ref.position}爻${ref.sixRelative}${ref.branch}${ref.wuxing}`).join('、')}` : '盘中未现'}`),
      ].filter(Boolean).join('\n')
    : [
        yaoVerdicts,
        selectedCand
          ? [`本次用神取${selectedCand.label}${templateTitle ? `（${templateTitle}）` : ''}`, auxCandText].filter(Boolean).join('｜')
          : [templateTitle ? `主题：${templateTitle}` : '', auxCandText].filter(Boolean).join('｜'),
      ].filter(Boolean).join('\n');
  const patternRelationsText = buildLiuyaoPatternRelations(data, evidence, question);
  const compactPatternRelations = preserveEvidence
    ? patternRelationsText
    : patternRelationsText.replace(/，克力受限/gu, '减力');
  const hasTabooInRelations = patternRelationsText.includes('忌神') && patternRelationsText.includes('克制');
  const formatCounterPrompt = (text: string) => text
    .replace(/^([^：]+?)(?:忌神动克反证|限制)：/u, '$1：')
    .replace(/；但见救应：/gu, '；救应：')
    .replace(/第(\d+)爻([子丑寅卯辰巳午未申酉戌亥])(墓|绝|长生|帝旺)/gu, (_, pos, branch, stage) =>
      stage === '绝' || stage === '墓' ? `${stage}于第${pos}爻${branch}` : `第${pos}爻${branch}临${stage}`)
    .replace(/月令/gu, '月')
    .replace(/日辰逢/gu, '日');
  const digestCounterSet = new Set(
    (preserveEvidence ? [] : evidence.counterEvidenceFacts.slice(0, 2)).map((f) => f.key),
  );
  const counterText = preserveEvidence
    ? evidence.counterEvidenceFacts.map((fact) => fact.promptText).join('；')
    : evidence.counterEvidenceFacts
        .filter((fact) => !digestCounterSet.has(fact.key) && !(hasTabooInRelations && fact.promptText.includes('忌神动克反证：')))
        .map((fact) => formatCounterPrompt(fact.promptText))
        .filter(Boolean)
        .join('；');
  const compactLineFact = (text: string) => (
    preserveEvidence
      ? text
      : text
          .replace(/；六神([^；\n]+)/gu, '；$1')
          .replace(/；月令([旺相休囚死])/gu, '；月$1')
          .replace(/；静爻/gu, '；静')
          .replace(/；日辰生旺墓绝：/gu, '；日辰')
          .replace(/；动爻生旺墓绝/gu, '；动爻')
          .replace(/与日辰/gu, '日辰')
          .replace(/日辰冲动、日辰成刑/gu, '日辰冲刑')
          .replace(/；日辰(冲刑|相害|成刑|冲动|合)/gu, '；日$1')
          .replace(/；(世|应)爻/gu, '；$1')
          .replace(/；本爻空亡/gu, '；旬空')
          .replace(/；长生日/gu, '；日')
          .replace(/；日生\(五行\)/gu, '；日生')
          .replace(/动变相(害|冲|刑)/gu, '动变$1')
          .replace(/变爻受(月|日)(生|克)/gu, '变$1$2')
          .replace(/；(合|值)月建/gu, '；月$1')
          .replace(/；(青龙|朱雀|勾陈|螣蛇|玄武|白虎)；(世|应)(?=[；\n]|$)/gu, '；$1$2')
          .replace(/；明动(?=[；\n]|$)/gu, '；动')
          .replace(/；(合|值)日辰/gu, '；$1日')
          .replace(/；日辰(长生|沐浴|冠带|临官|帝旺|衰|病|死|墓|绝|胎|养)/gu, '；日$1')
          .replace(/；月([旺相休囚死])；月(值|合)/gu, '；月$1$2')
          .replace(/^(第\d+爻(?:妻财|官鬼|父母|子孙|兄弟)[子丑寅卯辰巳午未申酉戌亥])[木火土金水]/gmu, '$1')
  );
  const guaShenHeader = buildLiuyaoGuaShenAndShenshaSummary(data, { onlyHitShensha });
  const compactGuaShenHeader = preserveEvidence
    ? guaShenHeader
    : guaShenHeader.replace(/^世应枢机：世居第(\d+)爻([^，]+)，应居第(\d+)爻([^；]+)；/mu, '世应：世$1$2·应$3$4；');
  const shortRel = (text: string) => text
    .replace(/妻财/gu, '妻')
    .replace(/官鬼/gu, '官')
    .replace(/父母/gu, '父')
    .replace(/子孙/gu, '子')
    .replace(/兄弟/gu, '兄');
  const showRawHiddenLines = hiddenLines.length > 0 && (preserveEvidence || !hiddenVerdicts.length);
  const yaoHeader = showRawHiddenLines || hiddenVerdicts.length > 0 ? '【逐爻与伏神】' : '【逐爻】';
  const sections = [
    formatSections([{ title: '局势要点', lines: digestLines }]),
    `【时间】\n${timeLabel}：${clockStr}（${timeDesc}）`,
    `【卦盘】\n主卦：${data.originalName}；变卦：${data.changedName}；互卦：${data.interName}；${preserveEvidence ? `卦宫：${data.palace.name}（${data.palace.wuxing}），${data.palaceStage}` : `${data.palace.name}(${data.palace.wuxing})${data.palaceStage}`}${structureNote ? `；结构：${structureNote}` : ''}${preserveEvidence ? '。' : ''}\n干支：${[data.ganzhi.year, data.ganzhi.month, data.ganzhi.day, data.ganzhi.hour].join(' ')}；${preserveEvidence ? '旬空' : '空'}：${data.voidBranches.join('、')}${preserveEvidence ? '。' : ''}\n${compactGuaShenHeader}`,
    `${yaoHeader}\n${evidence.lineFacts.map((item) => compactLineFact(item.promptText)).join('\n')}${showRawHiddenLines ? `\n伏神：${hiddenLines.join('；')}` : ''}${hiddenVerdicts.length ? `\n伏神出用裁决：\n${hiddenVerdicts.map((v) => `- ${v}`).join('\n')}` : ''}`,
    `【用神与作用链】\n${useGodBlock}`,
    `【卦象组合与生克制衡关系】\n${compactPatternRelations}`,
    buildLiuyaoTopicFocusBlock(data, evidence, template, question),
    formatSections([
      { title: '反证条件', lines: counterText ? [counterText] : [] },
      { title: '应期条件', lines: [evidence.timingFacts.map((fact) => preserveEvidence ? fact.promptText : shortRel(fact.promptText.replace(/^动爻触发：/u, '动：').replace(/第(\d+)爻([^、\n]+?)动化/gu, '$1$2化').replace(/发动化|发化/gu, '化'))).join('；')] },
    ]),
    selection ? `【解读选择】\n${selection.section}` : '',
    schools,
    schoolAlgorithmSection,
    classics,
    zhouyi ? `【周易经文】\n${zhouyi}` : '',
    classicExcerpts,
    includeQuestion ? formatPromptQuestion(question) : '',
  ];
  return { text: sections.filter(Boolean).join('\n\n') };
}

export function liuyaoTimeOptions(settings?: Input['liuyao']) {
  return settings?.timeStandard === 'true-solar' && settings.longitude !== undefined
    ? { timeStandard: 'true-solar' as const, longitude: settings.longitude }
    : undefined;
}

export function calculateLiuyaoChart(date: Date, cast: ReturnType<typeof castLiuyao>, settings?: Input['liuyao']) {
  return generateLiuyaoChart(date, cast, settings?.timezoneOffsetMinutes, settings?.ziHourMode, liuyaoTimeOptions(settings));
}

export function buildLiuyaoPromptMeta(isRange: boolean): PromptMeta {
  return {
    uncertainTime: isRange,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function liuyao(input: Input, now: string, context?: RuntimeContext) {
  if (input.range) return (await import('./liuyao-range')).calculateLiuyaoRange(input, now, context);
  const date = new Date(input.divinationTime ?? now);
  const cast = castLiuyao(date.getTime(), input.liuyao);
  const data = calculateLiuyaoChart(date, cast, input.liuyao);
  const evidenceAnalysis = evidenceForQuestion(data, input.question, input.prompt);
  const summary = {
    title: '六爻起卦结果',
    tags: [`主卦：${data.originalName}`, `变卦：${data.changedName}`, `互卦：${data.interName}`],
    lines: [evidenceAnalysis.selectionFact.promptText, ...evidenceAnalysis.structureFacts.map((item) => item.promptText)],
  };
  return { timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis, data: { ...data, evidenceAnalysis }, summary, prompt: await buildPrompt(data, evidenceAnalysis, input.question, input.prompt, now, '起卦', context), promptMeta: buildLiuyaoPromptMeta(false) };
}

export function promptForLiuyao(value: unknown, question: string, options: Options, now: string, context?: RuntimeContext) {
  const { pointSnapshotTime: _pointSnapshotTime, ...saved } = (value && typeof value === 'object' ? value : {}) as
    LiuyaoData & { evidenceAnalysis?: unknown; pointSnapshotTime?: unknown };
  const { chart } = reconstruct(saved);
  return buildPrompt(chart, evidenceForQuestion(chart, question, options), question, options, now, '起卦', context);
}
