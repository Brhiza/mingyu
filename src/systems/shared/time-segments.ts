/** Probe a half-open interval of whole seconds, then bisect each detected change to its first second.
 * The caller's keys must expose changes at the one-minute probe cadence.
 */
export function* scanDiscreteTimeSegments<State extends { key: string | number }>(
  start: number,
  end: number,
  at: (timestamp: number) => State,
) {
  if (start >= end) return;
  const last = end - 1000;
  let segmentStart = start;
  let state = at(start);
  for (let probe = Math.min(start + 60_000, last); ; probe = Math.min(probe + 60_000, last)) {
    const next = at(probe);
    while (next.key !== state.key) {
      let low = segmentStart / 1000, high = probe / 1000;
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        if (at(mid * 1000).key === state.key) low = mid;
        else high = mid;
      }
      const boundary = high * 1000;
      yield { startTimestamp: segmentStart, endTimestamp: boundary, state };
      segmentStart = boundary;
      state = boundary === probe ? next : at(boundary);
    }
    if (probe === last) break;
  }
  yield { startTimestamp: segmentStart, endTimestamp: end, state };
}
