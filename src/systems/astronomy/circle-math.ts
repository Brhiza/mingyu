/** Normalize a finite coordinate to [0, period). */
export function normalizeDegrees(degrees: number, period = 360): number {
  const rest = degrees % period;
  return rest < 0 ? (rest + period) % period : rest + 0;
}

/** Signed shortest difference, with the positive half-turn as the tie break. */
export function signedDegreesDifference(value: number, target: number, period = 360): number {
  const delta = value - target;
  const difference = (Number.isFinite(delta) ? delta : (value % period) - (target % period)) % period;
  if (difference <= -period / 2) return difference + period;
  return difference > period / 2 ? difference - period : difference + 0;
}

export function shortestArcDegrees(a: number, b: number, period = 360): number {
  return Math.abs(signedDegreesDifference(a, b, period));
}

export function areAntipodal(a: number, b: number, tolerance = 1e-9): boolean {
  return Math.abs(shortestArcDegrees(a, b) - 180) < tolerance;
}

/** Midpoint of the shorter arc. For antipodes, take the arc starting at the smaller normalized endpoint. */
export function antipodalMidpoint(a: number, b: number, antipodalTolerance = 0): number {
  const first = normalizeDegrees(a), second = normalizeDegrees(b);
  const delta = signedDegreesDifference(second, first);
  return Math.abs(Math.abs(delta) - 180) <= antipodalTolerance ? Math.min(first, second) + 90 : normalizeDegrees(first + delta / 2);
}

/** Locate a start-inclusive, end-exclusive interval in a single ordered turn. */
export function locateInCyclicIntervals(
  value: number, starts: readonly number[], direction: 1 | -1 = 1, tolerance = 0,
): number {
  if (!Number.isFinite(value)) return -1;
  if (tolerance > 0) {
    const boundary = starts.findIndex((start) => shortestArcDegrees(value, start) <= tolerance);
    if (boundary >= 0) return boundary;
  }
  if (starts.length === 1) return 0;
  return starts.findIndex((start, i) => normalizeDegrees(direction * (value - start)) <
    normalizeDegrees(direction * (starts[(i + 1) % starts.length] - start)));
}

export function zodiacSignIndex(longitude: number): number {
  return Math.floor(normalizeDegrees(longitude) / 30);
}

// Preserve longitude rounding in saved charts, including tied aspect order.
export function normalizeLongitude(longitude: number): number {
  return ((longitude % 360) + 360) % 360;
}
