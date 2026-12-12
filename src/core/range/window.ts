import { parseWholeSecondIso } from '../whole-second-iso';

export type RangeBounds = { start: string; end: string; cursor?: number; pageSize?: number };

export function readSecondRange({ start, end }: RangeBounds) {
  const startMs = parseWholeSecondIso(start);
  const endMs = parseWholeSecondIso(end);
  return { startMs, endMs, totalSeconds: (endMs - startMs) / 1000 };
}

export function isSupportedSecondSpan(totalSeconds: number) {
  return Number.isInteger(totalSeconds) && totalSeconds >= 1 && totalSeconds <= 7200;
}

export function rangePageEnd(totalSeconds: number, cursor: number, pageSize: number) {
  return Math.min(totalSeconds, cursor + pageSize);
}

export function secondRangeCoverage(
  { startMs, endMs, totalSeconds }: ReturnType<typeof readSecondRange>,
  startIndex: number,
  endIndex: number,
) {
  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    totalSeconds,
    startIndex,
    endIndex,
    nextCursor: endIndex < totalSeconds ? endIndex : null,
    complete: startIndex === 0 && endIndex === totalSeconds,
    endExclusive: true as const,
  };
}

export function rangeSecondAt(startMs: number, index: number) {
  return startMs + index * 1000;
}

export function matchesSecondRangeCoverage(actual: object, expected: ReturnType<typeof secondRangeCoverage>) {
  return actual !== null && typeof actual === 'object'
    && Object.entries(expected).every(([key, value]) => Reflect.get(actual, key) === value);
}

export function isNextSecondRangeBranch(
  branch: { startIndex: number; endIndex: number } | undefined,
  position: number,
  pageEnd: number,
) {
  return branch && branch.startIndex === position && Number.isSafeInteger(branch.endIndex)
    && branch.endIndex > position && branch.endIndex <= pageEnd;
}
