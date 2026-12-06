import { normalizeLongitude, shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';

export type AspectPhase = 'exact' | 'applying' | 'separating' | 'unknown';

export interface AspectContact {
  direct: number;
  separation: number;
  deviation: number;
  allowedOrb: number;
  orbRatio: number;
  strength: number;
  applying: boolean | null;
  phase: AspectPhase;
}

/** Shortest angular separation between two normalized ecliptic longitudes in [0, 360). */
export function angularSeparation(firstLongitude: number, secondLongitude: number): number {
  return shortestArcDegrees(firstLongitude, secondLongitude);
}

/** Evaluate ecliptic aspect geometry, strength, and applying/separating phase for two bodies. */
export function evaluateAspectContact(
  firstLongitude: number,
  secondLongitude: number,
  targetAngle: number,
  allowedOrb: number,
  relativeSpeed?: number,
): AspectContact {
  const direct = normalizeLongitude(secondLongitude - firstLongitude);
  const separation = Math.min(direct, 360 - direct);
  const deviation = Math.abs(separation - targetAngle);
  const orbRatio = deviation / allowedOrb;
  const strength = 100 * (1 - orbRatio);
  const separationSpeed = relativeSpeed === undefined ? 0 : (direct > 180 ? -1 : 1) * relativeSpeed;
  const applying = !relativeSpeed || separation === targetAngle ? null : (separation - targetAngle) * separationSpeed < 0;
  const phase: AspectPhase = deviation < 0.005 ? 'exact' : applying === null ? 'unknown' : applying ? 'applying' : 'separating';
  return { direct, separation, deviation, allowedOrb, orbRatio, strength, applying, phase };
}

/** Match an ecliptic pair against ordered aspect rules and return the first contact within orb. */
export function findMatchingAspectRule<
  Rule extends { id: string; label: string; angle: number },
>(first: number, second: number, rules: readonly Rule[], orbFor: (rule: Rule) => number) {
  const actualAngle = angularSeparation(first, second);
  for (const rule of rules) {
    const allowedOrb = orbFor(rule);
    const deviation = Math.abs(actualAngle - rule.angle);
    if (deviation <= allowedOrb) {
      return { type: rule.id, label: rule.label, angle: rule.angle, actualAngle, deviation, allowedOrb };
    }
  }
  return undefined;
}

export function toZodiacSignPosition(longitude: number, signs: readonly string[]) {
  const lon = normalizeLongitude(longitude);
  const signIndex = zodiacSignIndex(lon);
  return { longitude: lon, sign: signs[signIndex], signIndex, degreeInSign: lon - signIndex * 30 };
}
