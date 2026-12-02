import { isChinaHistoricalDstZone } from '../systems/birth-time';

/** A current match returns directly. The replay plan is only enumerated after a mismatch. */
export function verifyWithCompatPlan<T>(current: T, matchesCurrent: boolean): T | undefined;
export function verifyWithCompatPlan<T, Candidate>(
  current: T,
  matchesCurrent: boolean,
  plan: () => Iterable<Candidate>,
  replay: (candidate: Candidate) => T | undefined | Promise<T | undefined>,
): T | Promise<T | undefined>;
export function verifyWithCompatPlan<T, Candidate>(
  current: T,
  matchesCurrent: boolean,
  plan?: () => Iterable<Candidate>,
  replay?: (candidate: Candidate) => T | undefined | Promise<T | undefined>,
): T | undefined | Promise<T | undefined> {
  if (matchesCurrent) return current;
  return plan && replay ? replayCandidates(plan(), replay) : undefined;
}

async function replayCandidates<T, Candidate>(
  candidates: Iterable<Candidate>,
  replay: (candidate: Candidate) => T | undefined | Promise<T | undefined>,
): Promise<T | undefined> {
  for (const candidate of candidates) {
    const verified = await replay(candidate);
    if (verified !== undefined) return verified;
  }
  return undefined;
}

/** Visit combinations in declaration order, leaving disabled flags unset. */
export function* compatFlagVariants<Flag extends string>(
  flags: readonly (readonly [Flag, boolean])[],
  index = 0,
  selected: Partial<Record<Flag, boolean>> = {},
): Generator<Partial<Record<Flag, boolean>>> {
  if (index === flags.length) {
    yield selected;
    return;
  }
  const [flag, enabled] = flags[index];
  yield* compatFlagVariants(flags, index + 1, selected);
  if (enabled) yield* compatFlagVariants(flags, index + 1, { ...selected, [flag]: true });
}

export function canReplayChinaHistoricalDst(...timeZoneIds: Array<string | undefined>): boolean {
  return timeZoneIds.some(isChinaHistoricalDstZone);
}

export function matchesChinaHistoricalDstOffset(timeZoneId: string | undefined, current: unknown, saved: unknown): boolean {
  return current === 8 && saved === 9 && isChinaHistoricalDstZone(timeZoneId);
}
