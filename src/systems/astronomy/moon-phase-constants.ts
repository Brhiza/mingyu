import { normalizeDegrees } from './circle-math';

export const SYNODIC_MONTH_DAYS = 29.530588861;

export const PRINCIPAL_MOON_PHASES = ['朔', '上弦', '望', '下弦'] as const;
export type PrincipalMoonPhaseName = (typeof PRINCIPAL_MOON_PHASES)[number];

export const EIGHT_MOON_PHASES = ['新月', '蛾眉月', '上弦月', '盈凸月', '满月', '亏凸月', '下弦月', '残月'] as const;
export type EightMoonPhaseName = (typeof EIGHT_MOON_PHASES)[number];

export function eightMoonPhaseName(phaseAngleDegrees: number): EightMoonPhaseName {
  if (!Number.isFinite(phaseAngleDegrees)) throw new RangeError('月相角必须是有限数值。');
  const normalized = normalizeDegrees(phaseAngleDegrees);
  return EIGHT_MOON_PHASES[Math.floor((normalized + 22.5) / 45) % 8];
}
