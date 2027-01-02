import { DomainError, inputError } from '../../core/domain-error-base';
import tables from './data/chart-data.json';
import { assertSixtyCycle, getSixtyCycleIndex, getYearSixtyCycle } from '../ganzhi-foundation';
import type { CivilDateTimeParts } from '../shared/civil-time';
import { hourBranchIndex } from '../shared/shichen';
import { SolarDay } from 'tyme4ts';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS, getUtcDateTimeParts } from '../shared/fixed-offset-time';
import { getSplitSolarPillars, getSolarTermBoundaries, historicalBeijingLabelToUtcTimestamp } from '../calendar';
import type { TaiyiResult, TaiyiScope } from './types';
import { positiveOneBased } from './bureau';

export const TAIYI_BASE_YEARS = 10153917;
const TAIYI_MONTH_BRANCHES = '寅卯辰巳午未申酉戌亥子丑';

export interface TaiyiInput {
  date?: Date;
  /** 真太阳时起局时的实际占时；节气与年月干支按此瞬时确定。 */
  termReferenceDate?: Date;
  ganZhi?: string;
  scope?: TaiyiScope;
  year?: number;
}

// 民用字段固定按东八区读取，以保持各运行环境的积日与积时一致。
export function readCivilParts(date: Date, explicitParts?: CivilDateTimeParts) {
  return explicitParts ?? getUtcDateTimeParts(new Date(date.getTime() + BEIJING_TIMEZONE_HOURS * HOUR_MS));
}

export function formatTaiyiDateTime({ year, month, day, hour, minute, second }: CivilDateTimeParts) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

function withTaiyiCalendarSupport<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('illegal solar year:') ||
        error.message.startsWith('illegal solar day:'))
    ) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '太乙日期无法在当前历法库支持的范围内换算为干支或节气。', {
        path: 'taiyi.date',
        cause: error,
      });
    }
    throw error;
  }
}

/** 按东八区民用字段推四柱，并以指定瞬时核对节气年、月。 */
export function getTaiyiGanZhiFromDate(date: Date, termReferenceDate = date, explicitParts?: CivilDateTimeParts) {
  const parts = readCivilParts(date, explicitParts);
  const termParts = !explicitParts && termReferenceDate.getTime() === date.getTime() ? parts : readCivilParts(termReferenceDate);
  return withTaiyiCalendarSupport(() => getSplitSolarPillars(termParts, parts));
}

function daysSince(date: Date, year: number, month: number, day: number, explicitParts?: CivilDateTimeParts): number {
  const parts = readCivilParts(date, explicitParts);
  // 与推干支所用历法一致：1582-10-04 后的下一日是 1582-10-15。
  return SolarDay.fromYmd(parts.year, parts.month, parts.day).subtract(
    SolarDay.fromYmd(year, month, day),
  );
}

export function getTaiyiSolsticeBoundaries(referenceDate: Date) {
  // 太乙民用日期沿用历表的历史日期标签。二至比较在连续 UTC 上进行。
  return getSolarTermBoundaries(historicalBeijingLabelToUtcTimestamp(referenceDate.getTime()), 'solstice');
}

export const SCOPE_LABELS = tables.SCOPE_LABELS as Record<TaiyiScope, {
  title: string; accumulated: TaiyiResult['accumulatedLabel'];
}>;

export function validateInput(input: TaiyiInput & { civilParts?: CivilDateTimeParts; termReferenceParts?: CivilDateTimeParts }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw inputError('太乙参数必须是对象。', 'taiyi');
  const scope = input.scope ?? 'year';
  if (!Object.hasOwn(SCOPE_LABELS, scope)) throw inputError(`太乙计式无效：${String(scope)}`, 'taiyi.scope');
  for (const [value, label] of [[input.date, '日期'], [input.termReferenceDate, '实际占时']] as const) {
    if (value !== undefined && (!(value instanceof Date) || Number.isNaN(value.getTime()))) {
      throw inputError(`太乙${label}无效。`, 'taiyi.date');
    }
  }
  if (input.termReferenceDate !== undefined && input.date === undefined) throw inputError('太乙实际占时必须与起局日期同时提供。', 'taiyi.date');
  if (scope === 'year' && input.year === undefined) throw inputError('太乙年计必须提供公历年份。', 'taiyi.year');
  if (scope === 'year' && input.date !== undefined) throw inputError('太乙年计只接受 year；月计、日计和时计使用 date。', 'taiyi.date');
  if (scope !== 'year' && input.date === undefined) throw inputError(`太乙${SCOPE_LABELS[scope].title}需要提供有效日期和时间。`, 'taiyi.date');
  const dateYear = input.date ? readCivilParts(input.date, input.civilParts).year : undefined;
  if (input.year !== undefined && dateYear !== undefined && input.year !== dateYear) {
    throw inputError('太乙 year 与 date 的公历年份不一致。', 'taiyi.year');
  }
  const year = input.year ?? dateYear;
  if (typeof year !== 'number' || !Number.isSafeInteger(year) || year < 1 || year > 9999) {
    throw inputError('太乙年份必须是 1-9999 之间的整数。', 'taiyi.year');
  }
  const date = input.date;
  const termReferenceDate = input.termReferenceDate ?? date;
  // 年计只输入年份，直接按公历年号纪干支。月计仍以实际占时所交的立春为年界。
  const pillars = date ? getTaiyiGanZhiFromDate(date, termReferenceDate, input.civilParts) : undefined;
  const yearGanZhi = pillars?.year ?? getYearSixtyCycle(year);
  const calculatedGanZhi = pillars?.[scope] ?? yearGanZhi;
  if (input.ganZhi !== undefined) {
    assertSixtyCycle(input.ganZhi, '太乙干支');
    if (input.ganZhi !== calculatedGanZhi) {
      throw inputError(`太乙${SCOPE_LABELS[scope].title}干支与日期不一致：应为 ${calculatedGanZhi}。`, 'taiyi.ganZhi');
    }
  }
  return { scope, year, date, civilParts: input.civilParts, termReferenceDate, ganZhi: calculatedGanZhi, yearGanZhi };
}

function alignToGanZhi(value: number, ganZhi: string): number {
  const ganZhiIndex = getSixtyCycleIndex(ganZhi);
  const expectedRemainder = ganZhiIndex + 1;
  const currentRemainder = positiveOneBased(value, 60);
  return value + ((expectedRemainder - currentRemainder + 60) % 60);
}

export function calculateAccumulatedValue(
  scope: TaiyiScope,
  date: Date | undefined,
  year: number,
  ganZhi: string,
  yearGanZhi: string,
  explicitParts?: CivilDateTimeParts,
): number {
  if (scope === 'year') return TAIYI_BASE_YEARS + year;
  if (!date) throw inputError('太乙月、日、时计须提供起局日期。', 'taiyi.date');
  if (scope === 'month') {
    const monthOrder = TAIYI_MONTH_BRANCHES.indexOf(ganZhi[1]) + 1;
    if (monthOrder === 0) throw new Error(`太乙月建地支无效：${ganZhi}`);
    const solarYear = [year, year - 1].find(candidate => getYearSixtyCycle(candidate) === yearGanZhi);
    if (solarYear === undefined) throw inputError('太乙月计实际年柱与立春年界不一致。', 'taiyi.date');
    return (TAIYI_BASE_YEARS + solarYear - 1) * 12 + 2 + monthOrder;
  }

  if (scope === 'day') {
    // 本计日干支在子初 23 时换日，积日也须在同一时刻进一日。
    const dayOffset = readCivilParts(date, explicitParts).hour === 23 ? 1 : 0;
    const rawValue = 708011105 - 185 + daysSince(date, 1900, 6, 19, explicitParts) + dayOffset;
    return alignToGanZhi(rawValue, ganZhi);
  }

  const dayOffset = readCivilParts(date, explicitParts).hour === 23 ? 1 : 0;
  const accumulatedDays = 708011105 + daysSince(date, 1900, 12, 21, explicitParts) + dayOffset;
  const timeIndex = hourBranchIndex(readCivilParts(date, explicitParts).hour);
  return (accumulatedDays - 1) * 12 + timeIndex + 1;
}
