import { inputError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { DERIVED_EVIDENCE_CHART_KEY } from '../core/method-capabilities';
import type { Method } from '../method-meta';
import { asRecord } from '../lib/record-coerce';
import { formatPromptQuestion } from '../prompt/prompt-question';
import { divinationBoundaries, type TrueSolarClockBasis } from './divination-boundaries';
import { lunarDateDiscrepancy } from './birth-time';
import { getProlepticGregorianSolarDay, getSolarTermName } from './calendar';
import { parseWholeSecondIso } from '../core/whole-second-iso';
import { formatBeijingDateTime, getCivilDateTimeAtFixedOffset } from './shared/fixed-offset-time';

export function buildDivinationRangeBackground(
  timestamp: number,
  wall: ReturnType<typeof getCivilDateTimeAtFixedOffset>,
  lunarWall = wall,
) {
  const lunar = getProlepticGregorianSolarDay(lunarWall).getLunarDay();
  const month = lunar.getLunarMonth();
  const lunarDateWarning = lunarDateDiscrepancy(lunarWall);
  return {
    solar: { year: wall.year, month: wall.month, day: wall.day },
    ...(lunarDateWarning ? { lunarDateWarning } : {}),
    lunar: {
      year: month.getYear(), month: month.getMonth(), day: lunar.getDay(),
      monthName: month.getName(), dayName: lunar.getName(), isLeapMonth: month.isLeap(),
    },
    solarTerm: getSolarTermName(timestamp),
  };
}

/** 对多分支占卜提示词正文按双换行分块去重：保留分支 1 完整块，第 2+ 分支省略与分支 1 完全相同的块。 */
export function dedupeDivinationRangeBranches(branchBodies: readonly string[]): Array<{ body: string; omittedCount: number }> {
  const baseBlocks = new Set<string>();
  return branchBodies.map((body, index) => {
    const blocks = body.split('\n\n').filter(Boolean);
    if (index === 0) {
      for (const block of blocks) baseBlocks.add(block);
      return { body, omittedCount: 0 };
    }
    let omittedCount = 0;
    const kept = blocks.filter((block) => {
      if (baseBlocks.has(block)) {
        omittedCount += 1;
        return false;
      }
      return true;
    });
    return { body: kept.join('\n\n'), omittedCount };
  });
}

type Range = { start: string; end: string; pillars?: Record<'year' | 'month' | 'day' | 'hour', string> };
type ClockSettings = { timeStandard?: 'beijing' | 'civil' | 'true-solar'; longitude?: number; timezone?: number; timeZoneId?: string };
type Bounds = { start: number; end: number };
type Segment<T> = { startTimestamp: number; endTimestamp: number; endExclusive: true; first: T; last: T };

export function parseDivinationRange(range: Range, label: string): Bounds {
  const start = parseWholeSecondIso(range.start), end = parseWholeSecondIso(range.end);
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
    const merged = [...new Set([...cuts, ...options.extraCuts.filter((timestamp) => timestamp > bounds.start && timestamp < bounds.end)])].sort((a, b) => a - b);
    cuts.splice(0, cuts.length, ...merged);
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
  return `${formatBeijingDateTime(new Date(timestamp))}（北京时间）`;
}

export function formatOffsetRangeTimestamp(timestamp: number, offsetMinutes = 480): string {
  if (offsetMinutes === 480) return formatBeijingRangeTimestamp(timestamp);
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  const shifted = new Date(timestamp + offsetMinutes * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  return `${shifted}（UTC${sign}${hh}:${mm}）`;
}

export function describeRangeTimeStandard(settings: { timeStandard?: string; longitude?: number }): string {
  return settings.timeStandard === 'true-solar' ? `真太阳时（经度 ${settings.longitude}°）` : '北京时间';
}

export function withoutCachedEvidence<T extends Record<string, unknown>>(chart: T): Omit<T, 'evidenceAnalysis'> {
  const { evidenceAnalysis: _evidence, ...rest } = chart;
  return rest;
}

/** 仅忽略精简令牌不保存、可按本次问题重建的证据。区间边界、分支背景及全部盘面字段必须一致。 */
export function matchesDivinationRangeSnapshot(
  method: Method,
  saved: { branches: readonly unknown[] },
  expected: { branches: readonly unknown[] },
): boolean {
  const key = DERIVED_EVIDENCE_CHART_KEY[method];
  if (!key || !Array.isArray(saved.branches)) return false;
  const { branches, ...metadata } = saved;
  const { branches: expectedBranches, ...expectedMetadata } = expected;
  return sameJsonValue(metadata, expectedMetadata)
    && branches.length === expectedBranches.length
    && expectedBranches.every((branch, index) => {
      const actual = asRecord(branches[index]), canonical = asRecord(branch);
      if (!actual || !canonical) return false;
      const { [key]: chart, ...interval } = actual;
      const { [key]: expectedChart, ...expectedInterval } = canonical;
      const a = asRecord(chart), b = asRecord(expectedChart);
      return !!a && !!b && sameJsonValue(interval, expectedInterval)
        && sameJsonValue(withoutCachedEvidence(a), withoutCachedEvidence(b));
    });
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
  dedupe?: boolean;
}): { text: string } {
  const formatTimestamp = options.formatTimestamp ?? formatBeijingRangeTimestamp;
  const rawBodies = options.branches.map((branch, index) => options.renderBranch(branch, index, formatTimestamp));
  const deduped = options.dedupe === false
    ? rawBodies.map((body) => ({ body, omittedCount: 0 }))
    : dedupeDivinationRangeBranches(rawBodies);
  const sections = deduped.map(({ body, omittedCount }, index) => {
    const omitNote = omittedCount ? `（与分支 1 相同 ${omittedCount} 项已省，仅列差异）\n` : '';
    return `【分支 ${index + 1}】\n${omitNote}${body}`;
  });
  return {
    text: [
      `【时间范围】\n${formatTimestamp(options.startTimestamp)} 至 ${formatTimestamp(options.endTimestamp)}（起点含、终点不含）；${options.headerNote}`,
      ...sections,
      `【范围任务】\n${options.taskLine}`,
      formatPromptQuestion(options.question),
    ].join('\n\n'),
  };
}
