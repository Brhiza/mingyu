import type { RangeBranch, RangeInput, RangePage } from '../range-page';
import { sameJsonValue } from '../json-value';
import { snapshotTampered } from '../snapshot-verify';
import { isNextSecondRangeBranch, isSupportedSecondSpan, matchesSecondRangeCoverage, rangePageEnd, rangeSecondAt, readSecondRange, secondRangeCoverage } from './window';

export async function replaySavedRange<I extends RangeInput, D extends RangePage<I, RangeBranch<unknown>>>(
  saved: unknown,
  input: I,
  spec: {
    defaultPageSize: number;
    mismatchMessage: string;
    calculatePage: (input: I) => Promise<D>;
    collectPages: (input: I) => Promise<D>;
    preflight?: (chart: D['branches'][number]['first'], timestamp: number) => Promise<void>;
    legacySnapshot?: (data: D) => D | undefined;
  },
): Promise<D> {
  const page = saved as (Partial<D> & { range?: { merged?: true } }) | null | undefined;
  const savedCoverage = page?.range;
  const merged = savedCoverage?.merged === true;
  const span = readSecondRange(input.range);
  const cursor = merged ? 0 : input.range.cursor ?? 0;
  const pageEnd = merged ? span.totalSeconds : rangePageEnd(span.totalSeconds, cursor, input.range.pageSize ?? spec.defaultPageSize);
  const mismatch = () => snapshotTampered(spec.mismatchMessage);
  if (!isSupportedSecondSpan(span.totalSeconds) || cursor >= pageEnd
    || !savedCoverage || !Array.isArray(page.branches) || !page.branches.length) throw mismatch();
  const coverage = secondRangeCoverage(span, cursor, pageEnd);
  if (!matchesSecondRangeCoverage(savedCoverage, coverage)) throw mismatch();

  let position = cursor;
  for (const branch of page.branches) {
    if (!isNextSecondRangeBranch(branch, position, pageEnd)) throw mismatch();
    if (spec.preflight) {
      await spec.preflight(branch.first, rangeSecondAt(span.startMs, position));
      await spec.preflight(branch.last, rangeSecondAt(span.startMs, branch.endIndex - 1));
    }
    position = branch.endIndex;
  }
  if (position !== pageEnd) throw mismatch();

  const expected = await (merged ? spec.collectPages(input) : spec.calculatePage(input));
  if (!sameJsonValue(saved, expected, 1e-9)) {
    const legacy = spec.legacySnapshot?.(expected);
    if (legacy === undefined || !sameJsonValue(saved, legacy, 1e-9)) throw mismatch();
  }
  return expected;
}
