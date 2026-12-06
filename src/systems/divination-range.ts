import { inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { formatPromptQuestion } from '../prompt/prompt-question';
import { divinationBoundaries, type TrueSolarClockBasis } from './divination-boundaries';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from './shared/fixed-offset-time';

type Range = { start: string; end: string; pillars?: Record<'year' | 'month' | 'day' | 'hour', string> };
type ClockSettings = { timeStandard?: 'beijing' | 'civil' | 'true-solar'; longitude?: number; timezone?: number; timeZoneId?: string };
type Bounds = { start: number; end: number };
type Segment<T> = { startTimestamp: number; endTimestamp: number; endExclusive: true; first: T; last: T };

export function parseDivinationRange(range: Range, label: string): Bounds {
  const start = parseIsoTimestamp(range.start), end = parseIsoTimestamp(range.end);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start % 1000 || end % 1000 || end <= start || end - start > 7_200_000) throw inputError(`${label}范围须为整秒、起点在前且不超过两小时的半开区间。`, 'range');
  return { start, end };
}

export class RangePillarsMismatchError extends Error {}

export function assertRangePillars(expected: Range['pillars'], actual: Record<'year' | 'month' | 'day' | 'hour', string>, label: string) {
  if (expected && (Object.keys(expected) as Array<keyof typeof expected>).some((key) => actual[key] !== expected[key])) throw new RangePillarsMismatchError(`${label}范围内的干支与所给四柱来源不一致。`);
}

/** 按已知边界切分，并核对每段末秒；调用方决定哪些事实用于合并。 */
export async function partitionDivinationRange<T>(bounds: Bounds, settings: ClockSettings, options: {
  label: string;
  termOffsetsDays?: number[];
  clockHours?: number[];
  termTimestampBasis?: 'utc' | 'historical-beijing-label';
  trueSolarClockBasis?: TrueSolarClockBasis;
  allowIanaOffsetSeconds?: boolean;
  extraCuts?: readonly number[];
  calculate: (timestamp: number) => T | Promise<T>;
  fingerprint: (value: T) => string;
  check?: (value: T) => void;
}): Promise<Segment<T>[]> {
  const cuts = await divinationBoundaries(
    bounds.start,
    bounds.end,
    settings,
    options.termOffsetsDays,
    options.clockHours,
    options.termTimestampBasis,
    options.trueSolarClockBasis,
    options.allowIanaOffsetSeconds,
  );
  if (options.extraCuts?.length) {
    cuts.push(...options.extraCuts.filter((timestamp) => timestamp > bounds.start && timestamp < bounds.end && !cuts.includes(timestamp)));
    cuts.sort((a, b) => a - b);
  }
  const branches: Segment<T>[] = [];
  let previousKey: string | undefined;
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    const first = await options.calculate(a), last = a === b - 1000 ? first : await options.calculate(b - 1000);
    options.check?.(first); options.check?.(last);
    const key = options.fingerprint(first);
    if (key !== options.fingerprint(last)) throw new Error(`${options.label}范围存在未覆盖的盘面边界，不能安全合并。`);
    const previous = branches.at(-1);
    if (previous && previousKey === key) { previous.endTimestamp = b; previous.last = last; }
    else { branches.push({ startTimestamp: a, endTimestamp: b, endExclusive: true, first, last }); previousKey = key; }
  }
  if (!branches.length) throw inputError(`${options.label}范围没有有效分支。`, 'range');
  return branches;
}

export function formatBeijingRangeTimestamp(timestamp: number): string {
  return `${formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(timestamp))).replace('T', ' ')}（北京时间）`;
}

export function describeRangeTimeStandard(settings: { timeStandard?: string; longitude?: number }): string {
  return settings.timeStandard === 'true-solar' ? `真太阳时（经度 ${settings.longitude}°）` : '北京时间';
}

export function withoutCachedEvidence<T extends Record<string, unknown>>(chart: T): Omit<T, 'evidenceAnalysis'> {
  const { evidenceAnalysis: _evidence, ...rest } = chart;
  return rest;
}

export function matchesDivinationRangeSnapshot<
  TBranch extends Record<string, unknown>,
  TRange extends { branches: readonly TBranch[] },
>(
  saved: TRange,
  expected: TRange,
  sameBranch: (savedBranch: TBranch, expectedBranch: TBranch) => boolean,
): boolean {
  const { branches, ...metadata } = saved;
  const { branches: expectedBranches, ...expectedMetadata } = expected;
  return sameJsonValue(metadata, expectedMetadata)
    && branches.length === expectedBranches.length
    && branches.every((branch, index) => Boolean(branch) && typeof branch === 'object' && !Array.isArray(branch) && sameBranch(branch, expectedBranches[index]));
}

export function renderDivinationRangePrompt<TBranch>(options: {
  startTimestamp: number;
  endTimestamp: number;
  headerNote: string;
  branches: readonly TBranch[];
  renderBranch: (branch: TBranch, index: number, formatTimestamp: (timestamp: number) => string) => string;
  taskLine: string;
  question: string;
  formatTimestamp?: (timestamp: number) => string;
}): { text: string } {
  const formatTimestamp = options.formatTimestamp ?? formatBeijingRangeTimestamp;
  const sections = options.branches.map((branch, index) => `【分支 ${index + 1}】\n${options.renderBranch(branch, index, formatTimestamp)}`);
  return {
    text: [
      `【时间范围】\n${formatTimestamp(options.startTimestamp)} 至 ${formatTimestamp(options.endTimestamp)}（起点含、终点不含）；${options.headerNote}`,
      ...sections,
      `【范围任务】\n${options.taskLine}`,
      formatPromptQuestion(options.question),
    ].join('\n\n'),
  };
}
