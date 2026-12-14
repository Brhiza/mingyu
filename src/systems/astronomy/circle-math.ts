/** 同一地理经线仅对天球几何取统一代表。日期线两侧按经度推历日或星期时仍用原符号。 */
export const canonicalMeridian = (longitude: number) => longitude === 180 ? -180 : longitude;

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

/** 十二宫按宫号排列。极区可能逆序，混序或退化时不能按宫头推断。 */
export function houseCuspDirection(cusps: readonly number[]): 1 | -1 | 0 {
  if (cusps.length !== 12 || !cusps.every(Number.isFinite)) return 0;
  let forwardSpan = 0;
  for (let i = 0; i < cusps.length; i++) {
    const arc = normalizeDegrees(cusps[(i + 1) % cusps.length] - cusps[i]);
    if (Math.min(arc, 360 - arc) < 1e-9) return 0;
    forwardSpan += arc;
  }
  if (Math.abs(forwardSpan - 360) < 1e-8) return 1;
  return Math.abs(cusps.length * 360 - forwardSpan - 360) < 1e-8 ? -1 : 0;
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

export function wholeSignHouse(signIndex: number, ascSignIndex: number): number {
  return normalizeDegrees(signIndex - ascSignIndex, 12) + 1;
}

export function zodiacSignIndex(longitude: number): number {
  return Math.floor(normalizeDegrees(longitude) / 30);
}

/** 只在显示层缩短偏差，非零小角度不能写成零。 */
export function formatOrb(value: number, digits = 3): string {
  const absolute = Math.abs(value);
  const rounded = Number(absolute.toFixed(digits));
  return absolute && !rounded ? `<${Number('1e-' + digits)}` : String(rounded);
}

// Preserve longitude rounding in saved charts, including tied aspect order.
export function normalizeLongitude(longitude: number): number {
  return ((longitude % 360) + 360) % 360;
}

/** 两个已归一黄经的有向差，取 [-180, 180)。保留事件求根原有的加法顺序及负半周。 */
export function signedLongitudeOffset(longitude: number, target: number): number {
  return ((longitude - target + 540) % 360) - 180;
}

/** 座内度数的区间是 [0, 30)。临界时增加显示精度，保留原星座和宫主。 */
export function formatZodiacDegree(degree: number, digits: number): string {
  const rounded = degree.toFixed(digits);
  if (Number(rounded) < 30 || degree >= 30) return rounded;
  for (let n = digits + 1; n <= 8; n++) {
    const precise = degree.toFixed(n);
    if (Number(precise) < 30) return precise;
  }
  return String(degree);
}
