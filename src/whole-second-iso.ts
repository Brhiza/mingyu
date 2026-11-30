/** Parse ISO times without letting Date.parse truncate nonzero fractional seconds. */
export function parseWholeSecondIso(value: string): number {
  if (/\.\d*[1-9]\d*(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return NaN;
  const timestamp = Date.parse(value);
  return timestamp % 1000 === 0 ? timestamp : NaN;
}
