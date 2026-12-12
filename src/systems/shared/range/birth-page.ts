import { inputError } from '../../../core/domain-error-base';
import type { RangeMetric } from '../../../core/range-metrics';
import { extendRangeBranch, type RangeBranch, type RangeInput, type RangeSpec } from '../../../core/range-page';
import { isSupportedSecondSpan, rangePageEnd, rangeSecondAt, readSecondRange, secondRangeCoverage } from '../../../core/range/window';
import { resolveBirthClock, type BirthClock } from '../../birth-time';
import { resolveInstantFromUtc, type ResolvedInstant } from '../resolved-instant';

type BirthZone = Pick<BirthClock, 'timezone' | 'timeZoneId'>;

export function resolveBirthRangePage(
  bounds: RangeInput['range'],
  clock: BirthClock,
  policy: { defaultPageSize: number; maxYear: number; spanError: string; cursorError: string; yearError: string },
) {
  const span = readSecondRange(bounds);
  if (!isSupportedSecondSpan(span.totalSeconds)) throw inputError(policy.spanError);
  const resolved = resolveBirthClock(clock);
  if (resolved.utcTimestamp !== span.startMs) throw inputError('出生钟表时间必须与范围起点表示同一瞬时。', 'range.start');
  const cursor = bounds.cursor ?? 0;
  if (cursor >= span.totalSeconds) throw inputError(policy.cursorError, 'range.cursor');
  const pageEnd = rangePageEnd(span.totalSeconds, cursor, bounds.pageSize ?? policy.defaultPageSize);
  const zone = clock.timeZoneId ? { timeZoneId: clock.timeZoneId } : { timezone: resolved.timezone };
  const project = (timestamp: number, path: 'range' | 'range.end') => {
    const instant = resolveInstantFromUtc(timestamp, zone);
    if (instant.civilParts.year < 1900 || instant.civilParts.year > policy.maxYear) throw inputError(policy.yearError, path);
    return instant;
  };
  const lastInstant = project(span.endMs - 1000, 'range.end');
  return { startMs: span.startMs, coverage: secondRangeCoverage(span, cursor, pageEnd), lastInstant, project };
}

/** Samples UTC seconds in order, so spring-forward wall times never become candidates. */
export async function scanBirthRangePage<I extends { birth: BirthZone }, C>(
  window: ReturnType<typeof resolveBirthRangePage>,
  input: I,
  limitation: string,
  spec: Pick<RangeSpec<I, C>, 'timestampOf' | 'fingerprint' | 'samples'> & {
    calculate: (birth: I['birth'] & BirthClock, instant: ResolvedInstant) => Promise<C>;
  },
) {
  const branches: RangeBranch<C>[] = [];
  const { coverage } = window;
  for (let index = coverage.startIndex; index < coverage.endIndex; index++) {
    const timestamp = rangeSecondAt(window.startMs, index);
    const instant = window.project(timestamp, 'range');
    const candidate = { ...input.birth, ...instant.civilParts, timezone: instant.offsetHours };
    const chart = await spec.calculate(candidate, instant);
    if (spec.timestampOf(chart) !== timestamp) throw new Error('出生候选与真实瞬时不一致。');
    const fingerprint = spec.fingerprint(chart);
    const metrics: Record<string, RangeMetric> = Object.fromEntries(spec.samples(chart).map(([key, value, period]) =>
      [key, { first: value, last: value, min: value, max: value, ...(period ? { circularPeriod: period } : {}) }]));
    const last = branches.at(-1);
    if (last?.fingerprint === fingerprint) {
      extendRangeBranch(last, index + 1, chart, metrics);
    } else {
      branches.push({ startIndex: index, endIndex: index + 1, fingerprint, first: chart, last: chart, metrics });
    }
  }
  return { input, range: coverage, branches, limitation };
}
