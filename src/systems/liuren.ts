import { buildLiurenPatternRelations, buildLiurenGanZhiAndKeyAnchors } from './liuren/prompt-relations';
import ruleData from './liuren/prompt-topics.json';
export { buildLiurenPatternRelations } from './liuren/prompt-relations';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { PromptMeta } from '../prompt/prompt-meta';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import { formatLiurenBalance } from './liuren/balance';
import type { z } from 'zod';
import type { liurenInput } from '../schemas/index';
import type { LiurenData } from './liuren/types';
import { analyzeLiurenEvidence, type LiurenEvidenceAnalysis } from './liuren/evidence';
import { generateLiurenChart, type LiurenChart } from './liuren/chart';
import { buildLiurenTemplateText } from './liuren-template';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateLiurenSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  selectLiurenClassics,
  type ReferenceClassicEntry,
} from './classics/index';
import reference from './liuren-reference.json';
import { buildLiurenLifeYearSection, buildMethodSituationDigest } from './situation-digest';
import { parseQuestionContext } from './question-context';
import { noblemanDayNightRange, readNoblemanDayNightBasis, type SunlightAt } from './nobleman-day-night';
import { formatDivinationTimeSection, resolveTrueSolarDivinationClock } from './shared/divination-clock';
import { assertRangePillars, describeRangeTimeStandard, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange, renderDivinationRangePrompt, withoutCachedEvidence } from './divination-range';

type Input = z.infer<typeof liurenInput>;
type LiurenResult = LiurenData & Pick<LiurenChart, 'shenShaFacts'> & { evidenceAnalysis: LiurenEvidenceAnalysis };


async function generateLiuren(date: Date, settings: Settings = {}, sunlight?: SunlightAt): Promise<LiurenResult> {
  const solar = await resolveTrueSolarDivinationClock(date, settings);
  const chart = generateLiurenChart(solar ? solar.effectiveDate : date, solar ? date : undefined, { ...settings, sunlight });
  if (solar) chart.timeContext = solar.timeContext;
  return { ...chart, evidenceAnalysis: analyzeLiurenEvidence(chart) };
}

const LIUREN_TOPIC_CLASS_GODS: Record<
  string,
  { label: string; generals: readonly string[]; tip: string }
> = ruleData.LIUREN_TOPIC_CLASS_GODS;

function buildLiurenQuestionClassGodLine(question: string, data: LiurenResult): string {
  const ctx = parseQuestionContext(question);
  const spec = LIUREN_TOPIC_CLASS_GODS[ctx.inferredTopic];
  if (!spec) return '';
  const hits: string[] = [];
  for (const general of spec.generals) {
    const inTrans = data.threeTransmissions.find((t) => t.god === general);
    if (inTrans) {
      hits.push(`${general}乘${inTrans.branch}入${inTrans.stage}${inTrans.isVoid ? '（旬空）' : ''}`);
      continue;
    }
    const inPlate = data.heavenlyPlate.find((p) => p.god === general);
    if (inPlate) {
      hits.push(`${general}乘${inPlate.branch}临地盘${inPlate.under}${data.xunKong?.includes(inPlate.branch) ? '（旬空）' : ''}`);
    }
  }
  if (!hits.length) return '';
  return `- 问事类神自动定位（${spec.label}）：${hits.join('；')}（${spec.tip}）。`;
}

function buildPrompt(data: LiurenResult, question: string, options: Input['prompt'], now: string, includeQuestion = true) {
  const evidence = data.evidenceAnalysis!;
  const selection = resolvePromptSelection('liuren', options);
  const schoolText = formatSchoolGuidance(options?.schools, reference.schools);
  const schoolAlgorithmsText = formatSchoolAlgorithmSection(evaluateLiurenSchoolAlgorithms(data, options?.schools));
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'liuren-generals-and-relations') {
            const matched = Boolean(
              data.heavenlyPlate.length === 12
                && data.fourLessons.length === 4
                && data.threeTransmissions.length === 3,
            );
            return {
              matched,
              matchedCondition: `大六壬天地盘 12 位、四课与三传排布完整（日柱 ${data.ganzhi.day}，月将 ${data.monthLeader}）`,
            };
          }
          if (entry.id === 'liuren-nine-methods-transmissions') {
            const matched = Boolean(
              data.fourLessons.length === 4
                && data.threeTransmissions.length === 3
                && Boolean(data.transmissionRule),
            );
            return {
              matched,
              matchedCondition: `本次取传规则实测为“${data.transmissionRule ?? ''}”，三传 ${data.threeTransmissions.map((t) => `${t.branch}(${t.god})`).join('→')}`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectLiurenClassics({
          transmissionRule: data.transmissionRule,
          generals: [
            ...data.threeTransmissions.map((item) => item.god),
            ...data.fourLessons.map((item) => item.god),
          ],
          lessonPatterns: [
            ...(data.guaTi ?? []),
            ...(data.patternTags ?? []),
            ...(data.transmissionPattern ? [data.transmissionPattern] : []),
          ],
          guaTiFacts: data.guaTiFacts,
          schools: options.schools?.map((s) => reference.schools[s]?.label ?? s),
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const traditional = evidence.traditionalFacts.filter((item) => item.kind !== '神煞');
  const shensha = evidence.traditionalFacts.filter((item) => item.kind === '神煞');
  const formatFact = (item: typeof traditional[number]) => `${item.promptText}${item.originalText && !item.promptText.includes(item.originalText) ? `；参考资料：${item.originalText}` : ''}`;
  const formatTraditionalSection = () => {
    if (!traditional.length) return '';
    const patternTagHits: string[] = [];
    const restLines: string[] = [];
    for (const item of traditional) {
      if (!options?.includeClassics && item.kind === '天将乘神') continue;
      const m = /^盘面命中“([^”]+)”结构标签。$/u.exec(item.promptText);
      if (m) {
        patternTagHits.push(m[1]);
      } else if (item.kind === '天将属性' && item.name && !item.promptText.startsWith(item.name)) {
        restLines.push(`${item.name}：${item.promptText}`);
      } else {
        restLines.push(options?.includeClassics ? formatFact(item) : item.promptText);
      }
    }
    return [
      patternTagHits.length ? `结构标签：${patternTagHits.join('、')}。` : '',
      ...restLines,
    ]
      .filter(Boolean)
      .join('\n');
  };
  const showAdjudicationTrace =
    Boolean(options?.includeClassics) ||
    !/^(?:元首|重审)/u.test(data.transmissionRule ?? '');
  const plateCompact = [
    evidence.plateFacts.slice(0, 6).join('；'),
    evidence.plateFacts.slice(6, 12).join('；'),
  ]
    .filter(Boolean)
    .join('\n');
  const timingCompact = evidence.timingFacts
    .filter((item) => item.type !== '期限边界')
    .map((item) => item.promptText);
  const lifeYearSection = buildLiurenLifeYearSection(
    question,
    data.timestamp,
    data.heavenlyPlate.map(({ under, branch, god }) => ({ groundBranch: under, heavenBranch: branch, god })),
    data.xunKong ?? [],
  );
  const digestLines = buildMethodSituationDigest('liuren', data, question);
  const user = [
    '【传统依据】\n按月将加时排天地盘，以四课定取传规则、三传和类神；课体、天将、神煞与应期只结合实际课盘使用。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    lifeYearSection,
    formatDivinationTimeSection({ timestamp: data.timestamp, timeContext: data.timeContext, now }),
    `【起课】\n${evidence.calculationFacts.join('；')}`,
    `【天地盘】\n${plateCompact}`,
    `【四课取传】\n${evidence.lessons.map((item) => item.promptText).join('；')}\n${buildLiurenGanZhiAndKeyAnchors(data)}\n${evidence.transmissionRuleFact.promptText}${showAdjudicationTrace ? `\n${evidence.ordinaryTransmissionAdjudicationFact.promptText}` : ''}`,
    `【三传与推进】\n${evidence.transmissions.map((item) => item.promptText).join('\n')}`,
    `【三传制衡判据】\n${formatLiurenBalance(evidence.transmissionBalance)}${options?.includeClassics ? `\n典据：${evidence.transmissionBalance.sources.join('、')}。` : ''}`,
    `【课传组合与干支制衡关系】\n${[buildLiurenPatternRelations(data), buildLiurenQuestionClassGodLine(question, data)].filter(Boolean).join('\n')}`,
    evidence.counterEvidenceFacts.length ? `【反证】\n${evidence.counterEvidenceFacts.map((item) => item.promptText).join('；')}` : '',
    timingCompact.length ? `【应期条件】\n${timingCompact.join('；')}` : '',
    evidence.focusFacts.length ? `【类神焦点】\n${evidence.focusFacts.map((item) => item.promptText).join('\n')}` : '',
    shensha.length ? `【神煞】\n${options?.includeClassics ? shensha.map(formatFact).join('\n') : shensha.map((item) => item.originalText || item.promptText).join('、')}` : '',
    traditional.length ? `【课体及传统规则】\n${formatTraditionalSection()}` : '',
    `【断课模板】\n${buildLiurenTemplateText(options?.liurenTemplate ?? 'general', data)}`,
    selection ? `【解读选择】\n${selection.section}` : '',
    schoolText,
    schoolAlgorithmsText,
    classics,
    classicExcerpts,
    `【任务】\n围绕问题核对天地盘、四课发用和三传推进，依据选定模板定位事项类神；列出支持、反证、成立条件与边界限制。${selection ? `\n${selection.task}` : ''}\n应期、课体及神煞只作条件性传统取象，不换算唯一日期或事件保证。`,
    includeQuestion ? formatPromptQuestion(question) : '',
  ].filter(Boolean).join('\n\n');
  return { text: user };
}

type RangeInput = NonNullable<Input['range']>;
type Settings = NonNullable<Input['liuren']>;
type LiurenRange = {
  kind: 'range'; input: { range: RangeInput; liuren: Settings };
  source: { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: 'UTC+08:00' };
  status: 'stable' | 'conditional';
  branches: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; data: LiurenResult }>;
};

function chartFacts(data: LiurenResult) {
  const { timestamp: _timestamp, termReferenceTimestamp: _reference, timeContext: _context, evidenceAnalysis: _evidence, ...facts } = data;
  return JSON.stringify(facts);
}

/** 范围只对离散课盘分段；每段保留起点对应的完整课盘。 */
export async function generateLiurenRange(range: RangeInput, liuren: Settings = {}): Promise<LiurenRange> {
  const { start, end } = parseDivinationRange(range, '大六壬');
  const { sunlight, extraCuts } = noblemanDayNightRange(start, end, liuren);
  const segments = await partitionDivinationRange({ start, end }, liuren, { label: '大六壬', extraCuts, calculate: (timestamp) => generateLiuren(new Date(timestamp), liuren, sunlight), fingerprint: chartFacts,
    check: (data) => assertRangePillars(range.pillars, data.ganzhi, '大六壬') });
  const branches = segments.map(({ startTimestamp, endTimestamp, endExclusive, first }) => ({ startTimestamp, endTimestamp, endExclusive, data: first }));
  return { kind: 'range', input: { range, liuren }, source: { startTimestamp: start, endTimestamp: end, endExclusive: true, timezone: 'UTC+08:00' }, status: branches.length === 1 ? 'stable' : 'conditional', branches };
}

function rangePrompt(range: LiurenRange, question: string, options: Input['prompt'], now: string) {
  return renderDivinationRangePrompt({
    startTimestamp: range.source.startTimestamp,
    endTimestamp: range.source.endTimestamp,
    headerNote: `按${describeRangeTimeStandard(range.input.liuren)}计算日时，按实际起课时刻计算节气与月将。`,
    branches: range.branches,
    renderBranch: (branch, _index, format) => `${format(branch.startTimestamp)} 至 ${format(branch.endTimestamp)}（起点含、终点不含）；以下课盘时间为该分支起点的代表时刻。\n${buildPrompt(branch.data, question, options, now, false).text}`,
    taskLine: '分别比较各分支的共同点和差异，结论须标明适用时间段；不能把某一分支起点当作确定起课时刻。',
    question,
  });
}

export async function promptForLiurenRange(data: unknown, input: Input, now: string) {
  if (!data || typeof data !== 'object' || !input.range) throw snapshotTampered('大六壬范围结果缺少有效区间。');
  const saved = data as LiurenRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches)) throw snapshotTampered('大六壬范围结果缺少原始输入或分支。');
  const expected = await generateLiurenRange(input.range, input.liuren);
  const matches = matchesDivinationRangeSnapshot(saved, expected, (branch, expectedBranch) => {
    const { data: branchData, ...interval } = branch;
    const { data: expectedData, ...expectedInterval } = expectedBranch;
    return sameJsonValue(interval, expectedInterval)
      && Boolean(branchData) && typeof branchData === 'object' && !Array.isArray(branchData)
      && sameJsonValue(
        withoutCachedEvidence(branchData as unknown as Record<string, unknown>),
        withoutCachedEvidence(expectedData as unknown as Record<string, unknown>),
      );
  });
  if (!matches) throw snapshotTampered('大六壬范围结果与原始输入不一致。');
  return rangePrompt(expected, input.question, input.prompt, now);
}

export function buildLiurenPromptMeta(isRange: boolean): PromptMeta {
  return {
    uncertainTime: isRange,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function liuren(input: Input, now: string) {
  if (input.range) {
    const data = await generateLiurenRange(input.range, input.liuren);
    return { data, summary: { title: '大六壬范围起课', tags: [data.status === 'stable' ? '课盘稳定' : '条件分支', `${data.branches.length} 段`], lines: data.branches.map((branch, index) => `分支 ${index + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）；月将${branch.data.monthLeader}，发用${branch.data.transmissionRule}`) },
      prompt: rangePrompt(data, input.question, input.prompt, now), promptMeta: buildLiurenPromptMeta(true) };
  }
  const data = await generateLiuren(new Date(input.divinationTime ?? now), input.liuren);
  const evidence = data.evidenceAnalysis!;
  return {
    timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis,
    data,
    summary: { title: '大六壬排盘', tags: [`月将：${data.monthLeader}`, `发用：${data.transmissionRule}`, `三传：${data.threeTransmissions.map((item) => item.branch).join('→')}`], lines: evidence.calculationFacts },
    prompt: buildPrompt(data, input.question, input.prompt, now),
    promptMeta: buildLiurenPromptMeta(false),
  };
}

export async function promptForLiuren(value: unknown, question: string, options: Input['prompt'], now: string) {
  const data = (value && typeof value === 'object' ? value : undefined) as (LiurenResult & { pointSnapshotTime?: unknown }) | undefined;
  const context = data?.timeContext;
  if (!data || !Number.isSafeInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime()) || data.timezoneOffsetMinutes !== 480 ||
    (context ? context.standard !== 'true-solar' || !Number.isSafeInteger(context.referenceTimestamp) || !Number.isFinite(new Date(context.referenceTimestamp).getTime()) || !Number.isFinite(context.longitude) || context.longitude < -180 || context.longitude > 180 || data.termReferenceTimestamp !== context.referenceTimestamp : data.termReferenceTimestamp !== undefined)) {
    throw snapshotTampered('大六壬结果缺少有效的起课时间或经度。');
  }
  if (data.guiRenTable !== undefined && data.guiRenTable !== 'jia-wu-geng-chou-wei' && data.guiRenTable !== 'jia-yang-wu-geng-niu') {
    throw snapshotTampered('大六壬结果的贵人起例口诀无效。');
  }
  if (data.shehaiMode !== undefined && data.shehaiMode !== 'meng-zhong-ji') throw snapshotTampered('大六壬结果的涉害口径无效。');
  const rebuiltOptions = {
    guiRenTable: data.guiRenTable, shehaiMode: data.shehaiMode,
    ...readNoblemanDayNightBasis(data),
    ...(context ? { timeStandard: 'true-solar' as const, longitude: context.longitude } : {}),
  };
  const refTimestamp = context?.referenceTimestamp ?? data.timestamp;
  const rebuilt = await generateLiuren(new Date(refTimestamp), rebuiltOptions);
  const { pointSnapshotTime: _pointSnapshotTime, ...chart } = data;
  if (!sameJsonValue(
    withoutCachedEvidence(chart as unknown as Record<string, unknown>),
    withoutCachedEvidence(rebuilt as unknown as Record<string, unknown>),
  )) throw snapshotTampered('大六壬课盘与起课时间不一致。');
  return buildPrompt(rebuilt, question, options, now);
}
