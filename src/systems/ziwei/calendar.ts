import catalog from './data/calendar-catalog.json';
import { SolarDay } from 'tyme4ts';
import { createLunarDateReader } from '../lunar-calendar';
import { getDivinationTime, getSolarYmdHmsPillars } from '../calendar';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, TIGER_RULE } from './constants';
import { inputError } from '../../core/domain-error-base';
import type {
  ChineseDatePillars,
  DayDivideMode,
  DivideMode,
  EarthlyBranch,
  HeavenlyStem,
  LeapMonthMode,
  LunarDateParts,
} from './types';

export { createLunarDateReader } from '../lunar-calendar';

const LUNAR_DIGITS = [...'〇一二三四五六七八九'];
const LUNAR_MONTH_NAMES = catalog.LUNAR_MONTH_NAMES;
const LUNAR_DAY_NAMES = catalog.LUNAR_DAY_NAMES;

export interface SimpleSolarDate {
  year: number;
  month: number;
  day: number;
}

export interface SimpleClockTime {
  hour: number;
  minute: number;
  second: number;
}

export function fixIndex(index: number, max = 12): number {
  const modded = ((index % max) + max) % max;
  return modded === 0 ? 0 : modded;
}

export function formatSolarDate(date: SimpleSolarDate): string {
  return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

export function parseSolarDate(dateStr: string): SimpleSolarDate {
  const parts = dateStr.trim().split(/[-/.]/).map((item) => Number(item));
  if (parts.length < 3 || parts.some((n) => !Number.isInteger(n))) {
    throw inputError(`非法公历日期：${dateStr}`);
  }
  return { year: parts[0], month: parts[1], day: parts[2] };
}

export function shiftSolarDateByDays(date: SimpleSolarDate, days: number): SimpleSolarDate {
  const shifted = SolarDay.fromYmd(date.year, date.month, date.day).next(days);
  return {
    year: shifted.getYear(),
    month: shifted.getMonth(),
    day: shifted.getDay(),
  };
}

/**
 * 唯一晚子时换日历法入口：
 * - `dayDivide === 'forward'` 且时辰索引为 12（23:00–24:00）：真实推进到次日早子时（index 0），
 *   使公历日、农历初一/晦日/除夕、闰月十五分界及四柱一次性保持同一口径。
 * - `dayDivide === 'current'` 且时辰索引为 12：保留当日、按子时（index 0）起算。
 */
export function resolveZiweiEffectiveCalendar(
  date: SimpleSolarDate,
  timeIndex: number,
  dayDivide: DayDivideMode = 'forward',
): {
  effectiveDate: SimpleSolarDate;
  effectiveTimeIndex: number;
  rawTimeIndex: number;
  shiftedToNextDay: boolean;
} {
  const rawTimeIndex = Math.max(0, Math.min(12, Math.trunc(timeIndex)));
  const lateZi = !(rawTimeIndex < 12);
  const shiftedToNextDay = lateZi && dayDivide !== 'current';
  return {
    effectiveDate: shiftedToNextDay ? shiftSolarDateByDays(date, 1) : date,
    effectiveTimeIndex: lateZi ? 0 : rawTimeIndex,
    rawTimeIndex,
    shiftedToNextDay,
  };
}

export function formatChineseLunarYear(year: number): string {
  return String(year).split('').map((d) => LUNAR_DIGITS[Number(d)] ?? d).join('');
}

const readLunarDate = createLunarDateReader();

export function solarToLunarInfo(date: SimpleSolarDate): LunarDateParts {
  const { year: lunarYear, signedMonth, day: lunarDay, monthLength: maxDaysInMonth } =
    readLunarDate(SolarDay.fromYmd(date.year, date.month, date.day));
  const lunarMonth = Math.abs(signedMonth);
  const isLeap = signedMonth < 0;

  return {
    lunarYear,
    lunarMonth,
    lunarDay,
    isLeap,
    maxDaysInMonth,
    toString(chinese = false) {
      if (!chinese) {
        return `${lunarYear}-${lunarMonth}-${lunarDay}`;
      }
      return `${formatChineseLunarYear(lunarYear)}年${isLeap ? '闰' : ''}${LUNAR_MONTH_NAMES[lunarMonth]}月${LUNAR_DAY_NAMES[lunarDay]}`;
    },
  };
}

export function getSolarSign(date: SimpleSolarDate): string {
  return `${SolarDay.fromYmd(date.year, date.month, date.day).getConstellation().getName()}座`;
}

function splitGanZhi(name: string): [HeavenlyStem, EarthlyBranch] {
  return [name[0] as HeavenlyStem, name[1] as EarthlyBranch];
}

export function resolveLeapMonthOffset(
  lunar: Pick<LunarDateParts, 'isLeap' | 'lunarDay'>,
  timeIndex: number,
  leapMonthMode: LeapMonthMode,
): number {
  return Number(lunar.isLeap && (leapMonthMode === 'next' || leapMonthMode !== 'same' && lunar.lunarDay > 15));
}

export function getStemBranchSet(
  date: SimpleSolarDate,
  timeIndex: number,
  options: {
    yearDivide: DivideMode;
    monthDivide: DivideMode;
    leapMonthMode?: LeapMonthMode;
    solarTermMoment?: SimpleSolarDate & SimpleClockTime;
    solarTermTimestamp?: number;
  },
): ChineseDatePillars {
  const clampedTimeIndex = Math.max(0, Math.min(12, Math.trunc(timeIndex)));
  const repHour = Math.max(clampedTimeIndex * 2 - 1, 0);
  const moment = options.solarTermMoment;
  const lunar = options.yearDivide === 'exact' && options.monthDivide === 'exact'
    ? undefined : readLunarDate(SolarDay.fromYmd(date.year, date.month, date.day));
  const lunarYearPillar = lunar && splitGanZhi(getYearSixtyCycle(lunar.year));
  const repPillars = getSolarYmdHmsPillars(date.year, date.month, date.day, repHour, 30, 0);
  const termPillars = options.yearDivide === 'exact' || options.monthDivide === 'exact'
    ? options.solarTermTimestamp !== undefined
      ? getDivinationTime(new Date(options.solarTermTimestamp)).ganzhi
      : moment
        ? getSolarYmdHmsPillars(moment.year, moment.month, moment.day, moment.hour, moment.minute, moment.second)
        : repPillars
    : repPillars;

  const yearly = options.yearDivide === 'exact'
    ? splitGanZhi(termPillars.year)
    : lunarYearPillar!;

  let monthly: [HeavenlyStem, EarthlyBranch];
  if (options.monthDivide === 'exact') {
    monthly = splitGanZhi(termPillars.month);
  } else {
    const rawMonth = lunar!.signedMonth;
    const offset = resolveLeapMonthOffset({ isLeap: rawMonth < 0, lunarDay: lunar!.day }, timeIndex, options.leapMonthMode ?? 'split-15');
    const monthOffset = Math.abs(rawMonth) - 1 + offset;
    const startStem = TIGER_RULE[lunarYearPillar![0]];
    const stem = HEAVENLY_STEMS[fixIndex(HEAVENLY_STEMS.indexOf(startStem) + monthOffset, 10)];
    const branch = EARTHLY_BRANCHES[fixIndex(2 + monthOffset)];
    monthly = [stem, branch];
  }

  const daily = splitGanZhi(repPillars.day);
  const hourly = splitGanZhi(repPillars.hour);

  return { yearly, monthly, daily, hourly };
}

/** 宫位索引以寅宫为 0（丑宫为 11）。 */
export function earthlyBranchToPalaceIndex(branch: EarthlyBranch): number {
  return fixIndex(EARTHLY_BRANCHES.indexOf(branch) - EARTHLY_BRANCHES.indexOf('寅'));
}

/** 调整后的农历生月在十二宫的索引（正月在寅，即 0）。 */
export function fixLunarMonthIndex(
  date: SimpleSolarDate,
  timeIndex: number,
  leapMonthMode: LeapMonthMode | boolean,
): number {
  const mode: LeapMonthMode = typeof leapMonthMode === 'boolean' ? (leapMonthMode ? 'split-15' : 'same') : leapMonthMode;
  const lunar = solarToLunarInfo(date);
  const offset = resolveLeapMonthOffset(lunar, timeIndex, mode);
  return fixIndex(lunar.lunarMonth - 1 + offset);
}

/**
 * 子年斗君（以子宫 index=10 起正月逆数至生月，再顺数至生时）：
 * 给定流年太岁宫位 `yearlyIndex` 后，流年正月（当年斗君）落宫 = `yearlyIndex - (birthMonth - 1) + birthHourBranchIdx`。
 */
export function resolveZiYearDoujunIndex(birthAdjustedMonth: number, birthHourBranchIdx: number): number {
  return fixIndex(10 - (birthAdjustedMonth - 1) + birthHourBranchIdx);
}

export function resolveFlowYearDoujunIndex(
  yearlyIndex: number,
  birthAdjustedMonth: number,
  birthHourBranchIdx: number,
): number {
  return fixIndex(yearlyIndex - birthAdjustedMonth + birthHourBranchIdx + 1);
}
