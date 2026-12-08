import tables from './liuyao/data/liuyao-data.json';
import { formatSections } from './shared/declarative';
import { buildLiuyaoGuaShenAndShenshaSummary, buildLiuyaoPatternRelations } from './liuyao/pattern-relations';
import { adjudicateHiddenSpirits } from './liuyao/hidden-spirit-verdict';
import { reconstruct } from './liuyao/reconstruct';
export { buildLiuyaoPatternRelations } from './liuyao/pattern-relations';
export { adjudicateHiddenSpirits } from './liuyao/hidden-spirit-verdict';
export { reconstruct } from './liuyao/reconstruct';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { PromptMeta } from '../prompt/prompt-meta';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import { evaluateLiuyaoSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import type { z } from 'zod';
import { castLiuyao } from './liuyao/cast';
import { generateLiuyaoChart } from './liuyao/chart';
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

type Input = z.infer<typeof liuyaoInput>;
type Options = Input['prompt'];
type QuestionContext = ReturnType<typeof parseQuestionContext>;
const evidenceTopics: ReadonlySet<string> = new Set(['ganqing', 'shiye', 'caifu', 'guaishen']);

function resolveTopic({ inferredTopic }: QuestionContext, options: Options) {
  type Topic = NonNullable<NonNullable<Options>['liuyaoTemplate']>;
  return options?.liuyaoTemplate ?? (evidenceTopics.has(inferredTopic ?? '') ? inferredTopic as Topic : 'general');
}

export function evidenceForQuestion(chart: Parameters<typeof analyzeLiuyaoEvidence>[0], question: string, options: Options) {
  const parsed = parseQuestionContext(question);
  return buildLiuyaoEvidence(chart, {
    topic: resolveTopic(parsed, options),
    ...(question.includes('【求测背景】') && parsed.liuyaoRelative ? { usefulGodRelative: parsed.liuyaoRelative } : {}),
    ...(options?.schools?.length ? { schools: options.schools } : {}),
  });
}

type Evidence = ReturnType<typeof analyzeLiuyaoEvidence> & { hiddenSpiritVerdicts?: ReturnType<typeof adjudicateHiddenSpirits> };

export function buildLiuyaoEvidence(data: Parameters<typeof analyzeLiuyaoEvidence>[0], options: Parameters<typeof analyzeLiuyaoEvidence>[1]) {
  return { ...analyzeLiuyaoEvidence(data, options), hiddenSpiritVerdicts: adjudicateHiddenSpirits(data) };
}

export async function buildPrompt(data: LiuyaoData, evidence: Evidence, question: string, options: Options, _now: string, timeLabel = '起卦', context?: RuntimeContext, includeQuestion = true) {
  const selection = resolvePromptSelection('liuyao', options);
  const parsed = parseQuestionContext(question);
  const template = resolveTopic(parsed, options);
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
          category: parsed.liuyaoCategory ?? (template === 'general' ? undefined : template),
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
  const clockStr = new Date(data.timestamp + offsetMins * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const timeDesc = data.timeContext
    ? `真太阳时(经度 ${data.timeContext.longitude}°)`
    : offsetMins === 480
      ? '北京时间'
      : `UTC${offsetMins >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(offsetMins) / 60)).padStart(2, '0')}:${String(Math.abs(offsetMins) % 60).padStart(2, '0')}`;
  const gen = evidence.generationFact;
  const generationText = gen.method === 'manual'
    ? `${gen.methodLabel}（六爻：${data.yaoArray.join('、')}）`
    : gen.method === 'coins' && gen.coinThrows.length
      ? `${gen.promptText}（${gen.coinThrows.map((c, i) => `${i + 1}:${c.coins.join('+')}=${c.total}`).join('，')}）`
      : gen.promptText;
  const schoolAlgoEval = formatSchoolAlgorithmSection(evaluateLiuyaoSchoolAlgorithms({ ...data, evidenceAnalysis: evidence }, options?.schools));
  const schoolAlgoLines = [
    ...(schoolAlgoEval ? [schoolAlgoEval.replace(/^【流派算法口径核验】\n/, '')] : []),
    ...(evidence.schoolAlgorithms?.length
      ? evidence.schoolAlgorithms.map((item) => `${item.label}：卦身口径＝${item.guaShenRule}；日冲口径＝${item.dayClashRule}；本盘核验：${item.findings.join('；')}。`)
      : []),
  ];
  const schoolAlgorithmSection = schoolAlgoLines.length ? `【流派算法口径核验】\n${schoolAlgoLines.join('\n')}` : '';
  const sections = [
    formatSections([{ title: '局势要点', lines: digestLines }]),
    `【时间】\n${timeLabel}：${clockStr}（${timeDesc}）`,
    `【起卦方式】\n${generationText}`,
    `【卦盘】\n主卦：${data.originalName}；变卦：${data.changedName}；互卦：${data.interName}；卦宫：${data.palace.name}（${data.palace.wuxing}），${data.palaceStage}。\n干支：${[data.ganzhi.year, data.ganzhi.month, data.ganzhi.day, data.ganzhi.hour].join(' ')}；旬空：${data.voidBranches.join('、')}${gen.method === 'manual' ? '' : `；六爻值（初至上）：${data.yaoArray.join('、')}`}。\n${buildLiuyaoGuaShenAndShenshaSummary(data)}`,
    `【逐爻与伏神】\n${evidence.lineFacts.map((item) => item.promptText).join('\n')}${evidence.hiddenSpiritFacts.length ? `\n伏神：${evidence.hiddenSpiritFacts.map((item) => item.promptText).join('；')}` : ''}`,
    (evidence.hiddenSpiritVerdicts ?? adjudicateHiddenSpirits(data))
      .map((item, index) => `${index === 0 ? '【伏神出用裁决】\n' : ''}第${item.position}爻${item.sixRelative}${item.branch} ${item.verdict}${item.conditions.length ? `，成立条件 ${item.conditions.join('、')}` : ''}${item.counters.length ? `，反证 ${item.counters.join('、')}` : ''}${item.pending.length ? `，尚待 ${item.pending.join('、')}` : ''}`).join('\n'),
    `【用神与作用链】\n${parsed.liuyaoRelativeReason ? `${parsed.liuyaoRelativeReason}\n` : ''}${evidence.selectionFact.promptText}\n${evidence.candidates.map((item) => item.promptText).join('\n')}${evidence.godChain.length ? `\n${evidence.godChain.map((item) => item.promptText).join('；')}` : ''}`,
    `【卦象组合与生克制衡关系】\n${buildLiuyaoPatternRelations(data, evidence)}`,
    formatSections(([
      ['卦内结构', evidence.structureFacts],
      ['反证条件', evidence.counterEvidenceFacts],
      ['应期条件', evidence.timingFacts],
    ] as const).map(([title, facts]) => ({ title, lines: [facts.map((fact) => fact.promptText).join('；')] }))),
    selection ? `【解读选择】\n${selection.section}` : '',
    schools,
    schoolAlgorithmSection,
    classics,
    zhouyi ? `【周易经文】\n${zhouyi}` : '',
    classicExcerpts,
    template !== 'general' && reference.templates[template] ? `【问事范围】\n${reference.templates[template]}` : '',
    selection?.task ? `【任务】\n${selection.task}` : '',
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
