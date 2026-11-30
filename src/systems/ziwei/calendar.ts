import { LunarDay, SolarDay } from 'tyme4ts';
import { getDivinationTime, getSolarYmdHmsPillars } from '../calendar';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, TIGER_RULE } from './constants';
import type {
  ChineseDatePillars,
  DayDivideMode,
  DivideMode,
  EarthlyBranch,
  HeavenlyStem,
  LeapMonthMode,
  LunarDateParts,
} from './types';

const LUNAR_DIGITS = [...'〇一二三四五六七八九'];
const LUNAR_MONTH_NAMES = ['', '正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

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
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

export function parseSolarDate(dateStr: string): SimpleSolarDate {
  const parts = dateStr.trim().split(/[-/.]/).map((item) => Number(item));
  if (parts.length < 3 || parts.some((n) => !Number.isInteger(n))) {
    throw new Error(`非法公历日期：${dateStr}`);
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
  if (rawTimeIndex < 12) {
    return {
      effectiveDate: date,
      effectiveTimeIndex: rawTimeIndex,
      rawTimeIndex,
      shiftedToNextDay: false,
    };
  }
  if (dayDivide === 'current') {
    return {
      effectiveDate: date,
      effectiveTimeIndex: 0,
      rawTimeIndex,
      shiftedToNextDay: false,
    };
  }
  return {
    effectiveDate: shiftSolarDateByDays(date, 1),
    effectiveTimeIndex: 0,
    rawTimeIndex,
    shiftedToNextDay: true,
  };
}

export function formatChineseLunarYear(year: number): string {
  return String(year).split('').map((d) => LUNAR_DIGITS[Number(d)] ?? d).join('');
}

/** 以历表同一农历月的首日与月长复用朔、闰月计算。 */
export function createLunarDateReader() {
  let month: { year: number; signedMonth: number; start: SolarDay; length: number; label: string } | undefined;
  return (solar: SolarDay) => {
    let offset = month ? solar.subtract(month.start) : -1;
    if (!month || offset < 0 || offset >= month.length) {
      const lunar = solar.getLunarDay();
      const lunarMonth = lunar.getLunarMonth();
      offset = lunar.getDay() - 1;
      month = { year: lunar.getYear(), signedMonth: lunar.getMonth(), start: solar.next(-offset),
        length: lunarMonth.getDayCount(), label: lunarMonth.toString() };
    }
    return { year: month.year, signedMonth: month.signedMonth, day: offset + 1, monthLength: month.length,
      label: month.label + LunarDay.NAMES[offset] };
  };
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
  if (!lunar.isLeap) return 0;
  if (leapMonthMode === 'same') return 0;
  if (leapMonthMode === 'next') return 1;
  return lunar.lunarDay > 15 ? 1 : 0;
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
    : splitGanZhi(getYearSixtyCycle(lunar!.year));

  let monthly: [HeavenlyStem, EarthlyBranch];
  if (options.monthDivide === 'exact') {
    monthly = splitGanZhi(termPillars.month);
  } else {
    const rawMonth = lunar!.signedMonth;
    const leapMode = options.leapMonthMode ?? 'split-15';
    const fixLeapOffset = rawMonth < 0
      ? (leapMode === 'next' ? 1 : leapMode === 'split-15' && lunar!.day > 15 ? 1 : 0)
      : 0;
    const monthOffset = Math.abs(rawMonth) - 1 + fixLeapOffset;
    const startStem = TIGER_RULE[yearly[0]];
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
