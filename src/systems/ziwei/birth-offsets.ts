import type { LeapMonthMode, LunarDateParts, ShangShiMode, ZiweiAlgorithm } from './types';

/** 只有随阴阳男女换位的取法需要性别，固定仆疾在即时盘也能安置。 */
export function usesGenderedShangShi(algorithm: ZiweiAlgorithm, mode: ShangShiMode = 'auto') {
  return mode === 'zhongzhou' || (mode === 'auto' && algorithm === 'zhongzhou');
}

/** 晚子进日已在求农历日之前处理，这里不重复进位。 */
export function resolveLeapMonthOffset(
  lunar: Pick<LunarDateParts, 'isLeap' | 'lunarDay'>,
  _timeIndex: number,
  leapMonthMode: LeapMonthMode,
) {
  return Number(lunar.isLeap && (leapMonthMode === 'next' || leapMonthMode !== 'same' && lunar.lunarDay > 15));
}

export function adjustedLunarMonthIndex(
  lunar: Pick<LunarDateParts, 'isLeap' | 'lunarDay' | 'lunarMonth'>,
  timeIndex: number,
  mode: LeapMonthMode,
) {
  return (lunar.lunarMonth - 1 + resolveLeapMonthOffset(lunar, timeIndex, mode)) % 12;
}

/** 寅位为零，生月起子时，逆数安命，顺数安身。 */
export function ziweiSoulBodyOffsets(monthIndex: number, hourBranchIndex: number) {
  return { soulIndex: (monthIndex - hourBranchIndex + 12) % 12, bodyIndex: (monthIndex + hourBranchIndex) % 12 };
}
