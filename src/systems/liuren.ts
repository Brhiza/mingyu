import { prepareQuestionPeriods, renderQuestionPeriods } from './liuren/life-year';
import { isTianyiTable } from './shared/tianyi';
export { buildLiurenPatternRelations } from './liuren/prompt-relations';
export { buildLiurenChainVerdict } from './liuren/prompt';
import { buildLiurenPrompt, type LiurenResult } from './liuren/prompt';
import type { PromptMeta } from '../prompt/prompt-meta';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import type { z } from 'zod';
import type { liurenInput } from '../schemas/index';
import { analyzeLiurenEvidence } from './liuren/evidence';
import { generateLiurenChart } from './liuren/chart';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import { noblemanDayNightRange, readNoblemanDayNightBasis, type SunlightAt } from './nobleman-day-night';
import { resolveTrueSolarDivinationClock } from './shared/divination-clock';
import { assertRangePillars, describeRangeTimeStandard, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange, renderDivinationRangePrompt, withoutCachedEvidence } from './divination-range';

type Input = z.infer<typeof liurenInput>;


async function generateLiuren(date: Date, settings: Settings = {}, sunlight?: SunlightAt): Promise<LiurenResult> {
  const solar = await resolveTrueSolarDivinationClock(date, settings);
  const chart = generateLiurenChart(solar ? solar.effectiveDate : date, solar ? date : undefined, { ...settings, sunlight });
  if (solar) chart.timeContext = solar.timeContext;
  return { ...chart, evidenceAnalysis: analyzeLiurenEvidence(chart) };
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

async function rangePrompt(range: LiurenRange, question: string, options: Input['prompt'], now: string) {
  const periods = await prepareQuestionPeriods(range.branches, question,
    timestamp => generateLiuren(new Date(timestamp), range.input.liuren));
  return renderDivinationRangePrompt({
    startTimestamp: range.source.startTimestamp,
    endTimestamp: range.source.endTimestamp,
    headerNote: `按${describeRangeTimeStandard(range.input.liuren)}计算日时，按实际起课时刻计算节气与月将。`,
    branches: periods,
    dedupe: periods.every(items => items.length === 1),
    renderBranch: (items, _index, format) => renderQuestionPeriods(items, format, data => buildLiurenPrompt(data, question, options, now, false).text),
    taskLine: '分别比较各分支的共同点和差异，结论须标明适用时间段；不能把某一分支起点当作确定起课时刻。',
    question,
  });
}

function matchesLessonSnapshot(saved: unknown, rebuilt: LiurenResult) {
  const actual = withoutCachedEvidence(saved as Record<string, unknown>);
  const expected = withoutCachedEvidence(rebuilt as unknown as Record<string, unknown>);
  return sameJsonValue(actual, expected);
}

export async function promptForLiurenRange(data: unknown, input: Input, now: string) {
  if (!data || typeof data !== 'object' || !input.range) throw snapshotTampered('大六壬范围结果缺少有效区间。');
  const saved = data as LiurenRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches)) throw snapshotTampered('大六壬范围结果缺少原始输入或分支。');
  const expected = await generateLiurenRange(input.range, input.liuren);
  if (!matchesDivinationRangeSnapshot('liuren', saved, expected)) throw snapshotTampered('大六壬范围结果与原始输入不一致。');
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
      prompt: await rangePrompt(data, input.question, input.prompt, now), promptMeta: buildLiurenPromptMeta(true) };
  }
  const data = await generateLiuren(new Date(input.divinationTime ?? now), input.liuren);
  const evidence = data.evidenceAnalysis!;
  return {
    timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis,
    data,
    summary: { title: '大六壬排盘', tags: [`月将：${data.monthLeader}`, `发用：${data.transmissionRule}`, `三传：${data.threeTransmissions.map((item) => item.branch).join('→')}`], lines: evidence.calculationFacts },
    prompt: buildLiurenPrompt(data, input.question, input.prompt, now),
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
  if (data.guiRenTable !== undefined && !isTianyiTable(data.guiRenTable)) {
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
  if (!matchesLessonSnapshot(chart, rebuilt)) throw snapshotTampered('大六壬课盘与起课时间不一致。');
  return buildLiurenPrompt(rebuilt, question, options, now);
}
