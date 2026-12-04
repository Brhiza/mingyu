import { sameJsonValue } from './json-value';
import { validateBranchMetrics, type RangeMetric } from './range-metrics';

export type Branch = { startIndex: number; endIndex: number; fingerprint: string; metrics: Record<string, RangeMetric>; last: unknown };
export type RangeInput = { range: { start: string; end: string; cursor?: number; pageSize?: number } };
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

export function assertRangePage<I extends RangeInput, C, B extends RangeBranch<C>>(
  page: RangePage<I, B>,
  input: I,
  cursor: number,
  spec: RangeSpec<I, C> & { defaultPageSize: number },
) {
  if (!page || !page.input || !page.range || !Array.isArray(page.branches)) throw new Error('出生范围分页格式无效。');
  const start = Date.parse(input.range.start), end = Date.parse(input.range.end), total = (end - start) / 1000;
  const pageSize = input.range.pageSize ?? spec.defaultPageSize, expectedEnd = Math.min(total, cursor + pageSize);
  const pageRecord = page.input as Record<string, unknown>, inputRecord = input as Record<string, unknown>;
  if (spec.inputKeys.some((key) => !sameJsonValue(pageRecord[key], inputRecord[key]))
    || Date.parse(page.input.range?.start ?? '') !== start || Date.parse(page.input.range?.end ?? '') !== end
    || (page.input.range?.cursor ?? 0) !== cursor || (page.input.range?.pageSize ?? spec.defaultPageSize) !== pageSize) {
    throw new Error('出生范围分页输入不一致。');
  }
  const { range } = page;
  if (!Number.isInteger(total) || total < 1 || total > 7200
    || range.startUtc !== new Date(start).toISOString() || range.endUtc !== new Date(end).toISOString()
    || range.totalSeconds !== total || range.startIndex !== cursor || range.endIndex !== expectedEnd
    || range.nextCursor !== (expectedEnd < total ? expectedEnd : null)
    || range.complete !== (cursor === 0 && expectedEnd === total) || range.endExclusive !== true) {
    throw new Error('出生范围分页游标或覆盖范围不一致。');
  }
  let position = cursor;
  for (const branch of page.branches) {
    if (!branch || branch.startIndex !== position || !Number.isInteger(branch.endIndex) || branch.endIndex <= position || branch.endIndex > expectedEnd || !branch.metrics || !Object.keys(branch.metrics).length) {
      throw new Error('出生范围分页分支不连续。');
    }
    if (spec.timestampOf(branch.first) !== start + branch.startIndex * 1000
      || spec.timestampOf(branch.last) !== start + (branch.endIndex - 1) * 1000
      || spec.fingerprint(branch.first) !== branch.fingerprint
      || spec.fingerprint(branch.last) !== branch.fingerprint
      || !validateBranchMetrics(branch.metrics, spec.samples(branch.first), spec.samples(branch.last), branch.endIndex - branch.startIndex)) {
      throw new Error('出生范围分页盘面或指标不一致。');
    }
    position = branch.endIndex;
  }
  if (position !== expectedEnd) throw new Error('出生范围分页存在缺失。');
}
