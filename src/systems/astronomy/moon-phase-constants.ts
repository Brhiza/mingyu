import { normalizeDegrees } from './circle-math';

export const SYNODIC_MONTH_DAYS = 29.530588861;

/** 临近朔、望时保留交界两侧的差别，避免 359.9999° 被显示为 0°。 */
export function formatPhaseAngle(angle: number) {
  const rounded = Number(angle.toFixed(2));
  return rounded % 90 === 0 && rounded !== angle ? String(angle) : rounded.toFixed(2);
}

export const PHASE_TIME_NOTE = '月相时刻按模型取整到秒，远期历表之间可能相差数分钟。';

/** 四正用最接近的整秒发布。恰逢交界秒，盈亏和角度月龄按新阶段起算，实测黄经差仍独立保留。 */
export function moonPhaseState(angle: number, current?: { targetAngleDegrees: number } | null) {
  const effectiveAngle = current?.targetAngleDegrees ?? angle;
  return { waxing: effectiveAngle < 180, approximateMoonAgeDays: effectiveAngle / 360 * SYNODIC_MONTH_DAYS };
}

export const PRINCIPAL_MOON_PHASES = ['朔', '上弦', '望', '下弦'] as const;
export type PrincipalMoonPhaseName = (typeof PRINCIPAL_MOON_PHASES)[number];

export const EIGHT_MOON_PHASES = ['新月', '蛾眉月', '上弦月', '盈凸月', '满月', '亏凸月', '下弦月', '残月'] as const;
export type EightMoonPhaseName = (typeof EIGHT_MOON_PHASES)[number];

export function eightMoonPhaseName(phaseAngleDegrees: number): EightMoonPhaseName {
  if (!Number.isFinite(phaseAngleDegrees)) throw new RangeError('月相角必须是有限数值。');
  const normalized = normalizeDegrees(phaseAngleDegrees);
  return EIGHT_MOON_PHASES[Math.floor((normalized + 22.5) / 45) % 8];
}
