import { sameJsonValue } from './json-value';
import { mergeRangeMetrics, validateBranchMetrics, type RangeMetric } from './range-metrics';
import { isNextSecondRangeBranch, isSupportedSecondSpan, matchesSecondRangeCoverage, rangePageEnd, rangeSecondAt, readSecondRange, secondRangeCoverage, type RangeBounds } from './range/window';

export type Branch = { startIndex: number; endIndex: number; fingerprint: string; metrics: Record<string, RangeMetric>; last: unknown };
export type RangeInput = { range: RangeBounds };
export type RangeBranch<C> = Branch & { first: C; last: C };
export type RangePage<I extends RangeInput, B extends RangeBranch<unknown>> = {
  input: Partial<I>;
  range: { startUtc: string; endUtc: string; totalSeconds: number; startIndex: number; endIndex: number; nextCursor: number | null; complete: boolean; endExclusive: boolean };
  branches: B[];
};

type Sample = [key: string, value: number, period?: number];
export type RangeSpec<I, C> = {
  inputKeys: ReadonlyArray<keyof I & string>;
  timestampOf: (chart: C) => number;
  fingerprint: (chart: C) => string;
  samples: (chart: C) => Sample[];
};

export function extendRangeBranch<B extends Branch>(branch: B, endIndex: number, last: B['last'], metrics: B['metrics']) {
  branch.metrics = mergeRangeMetrics(branch.metrics, metrics);
  branch.endIndex = endIndex;
  branch.last = last;
}

export function assertRangePage<I extends RangeInput, C, B extends RangeBranch<C>>(
  page: RangePage<I, B>,
  input: I,
  cursor: number,
  spec: RangeSpec<I, C> & { defaultPageSize: number },
) {
  if (!page || !page.input || !page.range || !Array.isArray(page.branches)) throw new Error('出生范围分页格式无效。');
  const span = readSecondRange(input.range);
  const pageSize = input.range.pageSize ?? spec.defaultPageSize;
  const expectedEnd = rangePageEnd(span.totalSeconds, cursor, pageSize);
  const echoedRange = page.input.range;
  const echoed = echoedRange && typeof echoedRange.start === 'string' && typeof echoedRange.end === 'string'
    ? readSecondRange(echoedRange)
    : undefined;
  const pageRecord = page.input as Record<string, unknown>, inputRecord = input as Record<string, unknown>;
  if (spec.inputKeys.some((key) => !sameJsonValue(pageRecord[key], inputRecord[key]))
    || echoed?.startMs !== span.startMs || echoed.endMs !== span.endMs
    || (page.input.range?.cursor ?? 0) !== cursor || (page.input.range?.pageSize ?? spec.defaultPageSize) !== pageSize) {
    throw new Error('出生范围分页输入不一致。');
  }
  const { range } = page;
  if (!isSupportedSecondSpan(span.totalSeconds) || cursor >= expectedEnd
    || !matchesSecondRangeCoverage(range, secondRangeCoverage(span, cursor, expectedEnd))) {
    throw new Error('出生范围分页游标或覆盖范围不一致。');
  }
  let position = cursor;
  for (const branch of page.branches) {
    if (!isNextSecondRangeBranch(branch, position, expectedEnd) || !branch.metrics || !Object.keys(branch.metrics).length) {
      throw new Error('出生范围分页分支不连续。');
    }
    if (spec.timestampOf(branch.first) !== rangeSecondAt(span.startMs, branch.startIndex)
      || spec.timestampOf(branch.last) !== rangeSecondAt(span.startMs, branch.endIndex - 1)
      || spec.fingerprint(branch.first) !== branch.fingerprint
      || spec.fingerprint(branch.last) !== branch.fingerprint
      || !validateBranchMetrics(branch.metrics, spec.samples(branch.first), spec.samples(branch.last), branch.endIndex - branch.startIndex)) {
      throw new Error('出生范围分页盘面或指标不一致。');
    }
    position = branch.endIndex;
  }
  if (position !== expectedEnd) throw new Error('出生范围分页存在缺失。');
}

export const defaultAstrolabeRangePageSize = (input: { flow?: unknown }) => (input.flow ? 1 : 10);
export const defaultQizhengRangePageSize = (input: { periodEvents?: unknown }) => (input.periodEvents ? 1 : 30);
