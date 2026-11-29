/**
 * @file bazi-ziwei-alignment.ts
 * Shared exact-instant and unknown-time half-open interval alignment between
 * already-computed BaZi and ZiWei charts.
 */

export interface BaziZiweiRangeSource {
  startTimestamp: number;
  endTimestamp: number;
  excludedSeconds: number;
  [key: string]: unknown;
}

export interface BaziZiweiIntervalSegment {
  startTimestamp: number;
  endTimestamp: number;
  timezone: number;
}

export interface BaziAlignmentLike {
  chart?: {
    basis?: {
      utcTimestamp?: number;
    };
  } | null;
  unknown?: {
    source: BaziZiweiRangeSource;
    segments: readonly BaziZiweiIntervalSegment[];
  } | null;
}

export interface ZiweiExactAlignmentLike {
  basis: {
    utcDateTime: string;
  };
}

export interface ZiweiUnknownAlignmentLike {
  unknown: {
    source: BaziZiweiRangeSource;
    candidates: readonly BaziZiweiIntervalSegment[];
  };
}

export type ZiweiAlignmentLike = ZiweiExactAlignmentLike | ZiweiUnknownAlignmentLike;

export interface BaziZiweiCandidateAlignment {
  startTimestamp: number;
  endTimestamp: number;
  endExclusive: true;
  timezone: number;
  baziIndex: number;
  ziweiIndex: number;
}

export type BaziZiweiAlignment<TSource = BaziZiweiRangeSource> =
  | { kind: 'exact'; timestamp: number }
  | { kind: 'candidates'; source: TSource; candidates: BaziZiweiCandidateAlignment[] };

export type BaziZiweiAlignmentMismatchCode =
  | 'exact-timestamp-mismatch'
  | 'unknown-range-mismatch'
  | 'candidate-timezone-mismatch'
  | 'candidate-coverage-incomplete'
  | 'precision-mismatch';

export type BaziZiweiAlignmentOutcome<TSource = BaziZiweiRangeSource> =
  | BaziZiweiAlignment<TSource>
  | {
      kind: 'incompatible';
      code: BaziZiweiAlignmentMismatchCode;
      reason: string;
    };

function isZiweiUnknown(ziwei: ZiweiAlignmentLike): ziwei is ZiweiUnknownAlignmentLike {
  return 'unknown' in ziwei && Boolean(ziwei.unknown);
}

function areMonotonicDisjointSegments(segments: readonly BaziZiweiIntervalSegment[]): boolean {
  let prevEnd = -Infinity;
  for (const seg of segments) {
    if (
      !Number.isFinite(seg.startTimestamp) ||
      !Number.isFinite(seg.endTimestamp) ||
      seg.startTimestamp >= seg.endTimestamp ||
      seg.startTimestamp < prevEnd
    ) {
      return false;
    }
    prevEnd = seg.endTimestamp;
  }
  return true;
}

/**
 * Align already-computed BaZi and ZiWei charts without recomputing either system.
 * Preserves real UTC instant equality for exact births and half-open [start, end)
 * interval intersections with timezone and valid-seconds coverage validation for unknown/range births.
 */
export function alignBaziZiweiCharts<TSource extends BaziZiweiRangeSource = BaziZiweiRangeSource>(
  bazi: {
    chart?: { basis?: { utcTimestamp?: number } } | null;
    unknown?: { source: TSource; segments: readonly BaziZiweiIntervalSegment[] } | null;
  },
  ziwei: ZiweiAlignmentLike,
): BaziZiweiAlignmentOutcome<TSource> {
  if (bazi.chart && !isZiweiUnknown(ziwei)) {
    const baziTimestamp = bazi.chart.basis?.utcTimestamp;
    const ziweiTimestamp = ziwei.basis && typeof ziwei.basis.utcDateTime === 'string'
      ? Date.parse(ziwei.basis.utcDateTime)
      : Number.NaN;
    if (
      typeof baziTimestamp !== 'number' ||
      !Number.isFinite(baziTimestamp) ||
      !Number.isFinite(ziweiTimestamp) ||
      baziTimestamp !== ziweiTimestamp
    ) {
      return {
        kind: 'incompatible',
        code: 'exact-timestamp-mismatch',
        reason: '八字与紫微出生瞬时不一致。',
      };
    }
    return { kind: 'exact', timestamp: baziTimestamp };
  }

  if (bazi.unknown && isZiweiUnknown(ziwei)) {
    const a = bazi.unknown.segments;
    const b = ziwei.unknown.candidates;
    const firstSource = bazi.unknown.source;
    const secondSource = ziwei.unknown.source;
    if (
      firstSource.startTimestamp !== secondSource.startTimestamp ||
      firstSource.endTimestamp !== secondSource.endTimestamp ||
      firstSource.excludedSeconds !== secondSource.excludedSeconds
    ) {
      return {
        kind: 'incompatible',
        code: 'unknown-range-mismatch',
        reason: '八字与紫微的出生范围不一致。',
      };
    }
    if (
      (firstSource.timeStandard !== undefined || secondSource.timeStandard !== undefined) &&
      firstSource.timeStandard !== secondSource.timeStandard
    ) {
      return {
        kind: 'incompatible',
        code: 'unknown-range-mismatch',
        reason: '八字与紫微采用的时间基准（真太阳时/钟表时）不一致。',
      };
    }
    if (!areMonotonicDisjointSegments(a) || !areMonotonicDisjointSegments(b)) {
      return {
        kind: 'incompatible',
        code: 'candidate-coverage-incomplete',
        reason: '八字或紫微未知出生时段候选存在无序、退化或重叠区间。',
      };
    }
    const candidates: BaziZiweiCandidateAlignment[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      const startTimestamp = Math.max(a[i].startTimestamp, b[j].startTimestamp);
      const endTimestamp = Math.min(a[i].endTimestamp, b[j].endTimestamp);
      if (startTimestamp < endTimestamp) {
        if (a[i].timezone !== b[j].timezone) {
          return {
            kind: 'incompatible',
            code: 'candidate-timezone-mismatch',
            reason: '八字与紫微候选时区不一致。',
          };
        }
        candidates.push({
          startTimestamp,
          endTimestamp,
          endExclusive: true,
          timezone: a[i].timezone,
          baziIndex: i,
          ziweiIndex: j,
        });
      }
      if (a[i].endTimestamp <= b[j].endTimestamp) i++;
      else j++;
    }
    const covered = candidates.reduce((sum, item) => sum + item.endTimestamp - item.startTimestamp, 0);
    const expected = firstSource.endTimestamp - firstSource.startTimestamp - firstSource.excludedSeconds * 1000;
    if (!candidates.length || covered !== expected) {
      return {
        kind: 'incompatible',
        code: 'candidate-coverage-incomplete',
        reason: '八字与紫微候选交集没有覆盖全部有效出生时间。',
      };
    }
    return { kind: 'candidates', source: firstSource, candidates };
  }

  return {
    kind: 'incompatible',
    code: 'precision-mismatch',
    reason: '八字与紫微出生精度不一致。',
  };
}

/**
 * Strict wrapper used by the dedicated `bazi-ziwei` system, preserving its exact error contracts.
 */
export function assertAlignedBaziZiweiCharts<TSource extends BaziZiweiRangeSource = BaziZiweiRangeSource>(
  bazi: {
    chart?: { basis?: { utcTimestamp?: number } } | null;
    unknown?: { source: TSource; segments: readonly BaziZiweiIntervalSegment[] } | null;
  },
  ziwei: ZiweiAlignmentLike,
): BaziZiweiAlignment<TSource> {
  const outcome = alignBaziZiweiCharts(bazi, ziwei);
  if (outcome.kind === 'incompatible') {
    throw new Error(outcome.reason);
  }
  return outcome;
}
