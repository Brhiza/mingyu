import natalAspectsData from './natal-aspects-tables.json';
import { evaluateAspectContact } from './aspects';

/** 主相位的名称、角度、匹配顺序相同，本命、返照和合盘的容许度分列。 */
export type MajorAspectType = 'conjunction' | 'sextile' | 'square' | 'trine' | 'opposition';
export const majorAspectRules = natalAspectsData.majorAspectRules as ReadonlyArray<
  (typeof natalAspectsData.majorAspectRules)[number] & { type: MajorAspectType }
>;
export const MAJOR_ASPECT_TYPES = new Set<string>(majorAspectRules.map(({ type }) => type));
export const synastryAspectRules = majorAspectRules.map(({ type, label, angle, synastryOrb }) => ({
  id: type, label, angle, orb: synastryOrb,
}));

/** Native natal aspect rules; the 30% strength cutoff is applied separately. */
export const natalAspectRules = [...majorAspectRules, ...natalAspectsData.minorAspectRules]
  .map(({ type, label, angle, orb }) => [type, label, angle, orb] as const);

const LUMINARY_IDS = new Set(['sun', 'moon']);
const PERSONAL_OR_SOCIAL_IDS = new Set(['mercury', 'venus', 'mars', 'jupiter', 'saturn']);

/**
 * 分层容许度（发光体 / 内外行星 / 虚点与小行星）。
 * - 含太阳或月亮：主相位放大（合/拱/冲 +2°，刑 +1.5°，六合 +1°），次相位 +0.5°；
 * - 双方均属个人/社会星体：采用基础容许度；
 * - 双方均属外行星/交点/莉莉丝/小行星：收紧至 0.75 倍；一快一慢混合：0.9 倍。
 */
export function tieredNatalAspectOrb(firstId: string, secondId: string, type: string, baseOrb: number): number {
  const hasLuminary = LUMINARY_IDS.has(firstId) || LUMINARY_IDS.has(secondId);
  if (hasLuminary) {
    if (type === 'conjunction' || type === 'trine' || type === 'opposition') return baseOrb + 2;
    if (type === 'square') return baseOrb + 1.5;
    if (type === 'sextile') return baseOrb + 1;
    return baseOrb + 0.5;
  }
  const firstInner = PERSONAL_OR_SOCIAL_IDS.has(firstId);
  const secondInner = PERSONAL_OR_SOCIAL_IDS.has(secondId);
  if (firstInner && secondInner) return baseOrb;
  if (!firstInner && !secondInner) return Number((baseOrb * 0.75).toFixed(2));
  return MAJOR_ASPECT_TYPES.has(type) ? Number((baseOrb * 0.9).toFixed(2)) : baseOrb;
}

/** 四轴（上升/天顶/下降/天底）相位分层容许度。 */
export function tieredAngleAspectOrb(bodyId: string, targetAngle: number): number {
  const isLuminary = LUMINARY_IDS.has(bodyId);
  if (targetAngle === 60) return isLuminary ? 5 : 4;
  if (targetAngle === 0 || targetAngle === 90 || targetAngle === 120 || targetAngle === 180) {
    return isLuminary ? 7 : 6;
  }
  return 2;
}

type NatalPosition = { id: string; longitude: number; speed: number };

/** 本命与分层容许度共用配对顺序、相对速度以及强度 ≥ 30 的收录边界。 */
export function evaluateNatalAspects(points: readonly NatalPosition[], orbFor?: typeof tieredNatalAspectOrb) {
  const results: Array<{
    first: string; second: string; type: string; name: string; angle: number;
    separation: number; deviation: number; allowedOrb: number; strength: number; applying: boolean | null;
  }> = [];
  for (let i = 0; i < points.length; i++) {
    const first = points[i]!;
    const firstSpeed = first.speed;
    for (let j = i + 1; j < points.length; j++) {
      const second = points[j]!;
      const secondSpeed = second.speed;
      const relativeSpeed = secondSpeed - firstSpeed;
      for (const [type, name, angle, baseOrb] of natalAspectRules) {
        const allowedOrb = orbFor ? orbFor(first.id, second.id, type, baseOrb) : baseOrb;
        const contact = evaluateAspectContact(first.longitude, second.longitude, angle, allowedOrb, relativeSpeed);
        if (contact.strength < 30) continue;
        results.push({
          first: first.id, second: second.id, type, name, angle,
          separation: contact.separation, deviation: contact.deviation, allowedOrb,
          strength: contact.strength, applying: contact.applying,
        });
      }
    }
  }
  return results;
}

export function evaluateTieredNatalAspects(points: readonly NatalPosition[]) {
  return evaluateNatalAspects(points, tieredNatalAspectOrb);
}

/** 按四轴分层容许度评估星体对上升/天顶（含对冲下降/天底）的主要相位。 */
export function evaluateNatalAngleAspects(
  points: ReadonlyArray<{ id: string; name: string; longitude: number }>,
  angles: ReadonlyArray<{ id: string; name: string; longitude: number }>,
) {
  const targetAngles = angles.filter((a) => a.id === 'asc' || a.id === 'mc');
  const results: Array<{
    point: string; pointName: string; angleId: string; angleName: string; type: string; name: string; angle: number;
    separation: number; deviation: number; allowedOrb: number; strength: number;
  }> = [];
  for (const pt of points) {
    for (const ang of targetAngles) {
      for (const { type, label: name, angle } of majorAspectRules) {
        const allowedOrb = tieredAngleAspectOrb(pt.id, angle);
        const contact = evaluateAspectContact(pt.longitude, ang.longitude, angle, allowedOrb);
        if (contact.deviation > allowedOrb) continue;
        results.push({
          point: pt.id, pointName: pt.name, angleId: ang.id, angleName: ang.name, type, name, angle,
          separation: contact.separation, deviation: contact.deviation, allowedOrb, strength: contact.strength,
        });
      }
    }
  }
  return results.sort((a, b) => a.deviation - b.deviation);
}
