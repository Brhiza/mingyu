import { parseIsoTimestamp } from '../systems/shared/fixed-offset-time';

/** Parse ISO times without letting Date.parse truncate nonzero fractional seconds. */
export function parseWholeSecondIso(value: string): number {
  const trimmed = value.trim();
  if (/\.\d*[1-9]\d*(?:$|Z|[+-])/i.test(trimmed)) return NaN;
  const timestamp = parseIsoTimestamp(trimmed);
  return timestamp % 1000 === 0 ? timestamp : NaN;
}
