import { LunarMonth } from 'tyme4ts';
import { inputError } from '../../core/domain-error-base';
import { completedCivilYears } from '../shared/fixed-offset-time';
import { EARTHLY_BRANCHES } from './constants';
import { earthlyBranchToPalaceIndex, fixIndex, formatSolarDate, getStemBranchSet, parseSolarDate, resolveFlowYearDoujunIndex, resolveLeapMonthOffset, resolveZiweiEffectiveCalendar, solarToLunarInfo, type SimpleClockTime, type SimpleSolarDate } from './calendar';
import { getHoroscopeStars, getMutagensByStem, getPalaceNames, getYearly12 } from './stars';
import type { ZiweiAstrolabe, ZiweiHoroscope } from './types';

import { flowSpans } from './flow-spans';

export interface BuildZiweiHoroscopeOptions {
  /** 可选精确参考时刻（用于 horoscopeDivide 为 exact 时按真实交节瞬时判定）。 */
  solarTermMoment?: SimpleSolarDate & SimpleClockTime;
  /** UTC 毫秒，交节按该瞬时的固定东八区钟表判定。 */
  solarTermTimestamp?: number;
  /** 公历出生月日（用于 ageDivide === 'birthday' 按公历出生日换岁）。 */
  birthBirthdayMonthDay?: { month: number; day: number };
  birthCivilDate?: SimpleSolarDate;
  referenceCivilDate?: SimpleSolarDate;
}

/** 分别计算换岁与流年分界，再求半开区间交集（支持跨午夜回拨产生的多段生辰区间）。 */
export async function buildZiweiYearlyIntervals(
  ageRange: [number, number],
  birthAgeYear: number,
  birthTimestamp: number,
  ageYearSpans: (year: number) => Promise<ReadonlyArray<{ startTimestamp: number; endTimestamp: number }>>,
  flowYearStart: (year: number) => Promise<number | readonly number[]>,
) {
  const intervals: Array<{ age: number; solarYear: number; startTimestamp: number; endTimestamp: number }> = [];
  for (let age = ageRange[0]; age <= ageRange[1]; age++) {
    const ageYear = birthAgeYear + age - 1;
    const spans = await ageYearSpans(ageYear);
    for (const span of spans) {
      const start = Math.max(birthTimestamp, span.startTimestamp);
      const end = span.endTimestamp;
      if (start >= end) continue;
      for (let solarYear = ageYear - 1; solarYear <= ageYear + 1; solarYear++) {
        const spans = flowSpans(await flowYearStart(solarYear), await flowYearStart(solarYear + 1));
        for (const flow of spans) {
          const startTimestamp = Math.max(start, flow.startTimestamp);
          const endTimestamp = Math.min(end, flow.endTimestamp);
          if (startTimestamp < endTimestamp) intervals.push({ age, solarYear, startTimestamp, endTimestamp });
        }
      }
    }
  }
  return intervals.sort((a, b) => a.startTimestamp - b.startTimestamp || a.age - b.age || a.solarYear - b.solarYear);
}

export function buildZiweiHoroscope(
  astrolabe: ZiweiAstrolabe,
  targetSolarDate: SimpleSolarDate | string,
  targetTimeIndex: number,
  options?: BuildZiweiHoroscopeOptions,
): ZiweiHoroscope {
  const date = typeof targetSolarDate === 'string' ? parseSolarDate(targetSolarDate) : targetSolarDate;
  const { effectiveDate, effectiveTimeIndex } = resolveZiweiEffectiveCalendar(
    date,
    targetTimeIndex,
    astrolabe.rules.dayDivide,
  );
  const solarDateStr = formatSolarDate(effectiveDate);
  const birthLunar = astrolabe.rawDates.lunarDate;
  const targetLunar = solarToLunarInfo(effectiveDate);

  if (astrolabe.gender === '中性') {
    throw inputError('中性无性别盘不计算大限、小限及个人运限。', 'gender');
  }
  const pillars = getStemBranchSet(effectiveDate, effectiveTimeIndex, {
    yearDivide: astrolabe.rules.horoscopeDivide,
    monthDivide: astrolabe.rules.horoscopeDivide,
    leapMonthMode: astrolabe.rules.leapMonthMode,
    solarTermMoment: options?.solarTermMoment,
    solarTermTimestamp: options?.solarTermTimestamp,
  });

  // ageDivide 与 horoscopeDivide 正交解耦：normal 虚岁按农历新年换岁，birthday 按公历生日换岁；horoscopeDivide 仅决定流年/流月干支分界。
  let nominalAge = targetLunar.lunarYear - birthLunar.lunarYear + 1;
  if (astrolabe.rules.ageDivide === 'birthday') {
    const birthDate = options?.birthCivilDate ?? astrolabe.rawDates.birthSolarDate ?? parseSolarDate(astrolabe.solarDate);
    const birthday = options?.birthBirthdayMonthDay ?? birthDate;
    const referenceDate = options?.referenceCivilDate ?? date;
    nominalAge = completedCivilYears({ year: birthDate.year, month: birthday.month, day: birthday.day }, referenceDate) + 1;
  }
  if (nominalAge < 1) {
    throw inputError('独立紫微预览仅支持 1 岁及以上的有效运限。', 'referenceTime');
  }

  // 小限每 12 岁同宫
  const ageInFirstCycle = ((nominalAge - 1) % 12) + 1;
  const agePalace = astrolabe.palaces.find((palace) => palace.ages.includes(ageInFirstCycle));

  // 大限起限前按童限；起限后每 10 年一宫、120 年循环续行
  const decadalStartAge = Math.min(...astrolabe.palaces.map((palace) => palace.decadal.range[0]));
  const ageInDecadalCycle = nominalAge < decadalStartAge
    ? nominalAge
    : decadalStartAge + ((nominalAge - decadalStartAge) % 120);
  const regularDecadalPalace = astrolabe.palaces.find(
    (palace) => ageInDecadalCycle >= palace.decadal.range[0] && ageInDecadalCycle <= palace.decadal.range[1],
  );
  const childhoodPalaceName = ['命宫', '财帛', '疾厄', '夫妻', '福德', '官禄'][nominalAge - 1];
  const childhoodPalace = childhoodPalaceName
    ? astrolabe.palaces.find((palace) => palace.name === childhoodPalaceName)
    : undefined;
  const decadalPalace = regularDecadalPalace ?? childhoodPalace;
  if (!agePalace || !decadalPalace) {
    throw new Error('独立紫微预览无法定位运限宫位。');
  }
  const isChildhood = !regularDecadalPalace && !!childhoodPalace;

  const yearlyIndex = earthlyBranchToPalaceIndex(pillars.yearly[1]);
  const birthLeapAddition = resolveLeapMonthOffset(
    birthLunar,
    0,
    astrolabe.rules.leapMonthMode,
  );
  const targetLeapAddition = resolveLeapMonthOffset(
    targetLunar,
    effectiveTimeIndex,
    astrolabe.rules.leapMonthMode,
  );
  const birthHourBranchIdx = EARTHLY_BRANCHES.indexOf(astrolabe.rawDates.chineseDate.hourly[1]);
  const targetMonthNumber = astrolabe.rules.horoscopeDivide === 'exact'
    ? earthlyBranchToPalaceIndex(pillars.monthly[1]) + 1
    : targetLunar.lunarMonth + targetLeapAddition;
  const doujunIndex = resolveFlowYearDoujunIndex(
    yearlyIndex,
    birthLunar.lunarMonth + birthLeapAddition,
    birthHourBranchIdx,
  );
  const monthlyIndex = fixIndex(doujunIndex + targetMonthNumber - 1);
  // 中州派闰月上半月的流日接续前一常月，流时随流日起算。
  const continuesRegularMonth = astrolabe.rules.horoscopeDivide !== 'exact'
    && astrolabe.rules.algorithm === 'zhongzhou'
    && astrolabe.rules.leapMonthMode === 'split-15' && targetLunar.isLeap && !targetLeapAddition;
  const regularMonthDays = continuesRegularMonth
    ? LunarMonth.fromYm(targetLunar.lunarYear, targetLunar.lunarMonth).getDayCount()
    : 0;
  const dailyIndex = fixIndex(monthlyIndex + regularMonthDays + targetLunar.lunarDay - 1);
  const hourlyIndex = fixIndex(dailyIndex + EARTHLY_BRANCHES.indexOf(pillars.hourly[1]));

  const buildLayer = (
    index: number,
    name: string,
    stem: ZiweiAstrolabe['palaces'][number]['heavenlyStem'],
    branch: ZiweiAstrolabe['palaces'][number]['earthlyBranch'],
    scope?: 'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly',
  ) => ({
    index,
    name,
    heavenlyStem: stem,
    earthlyBranch: branch,
    palaceNames: getPalaceNames(index),
    mutagen: getMutagensByStem(stem, astrolabe.rules.mutagenSchool),
    ...(scope ? { stars: getHoroscopeStars(stem, branch, scope, astrolabe.rules.kuiYueMode) } : {}),
  });

  return {
    solarDate: solarDateStr,
    lunarDate: targetLunar.toString(true),
    lunarYear: targetLunar.lunarYear,
    decadal: {
      ...buildLayer(decadalPalace.index, isChildhood ? '童限' : '大限', decadalPalace.heavenlyStem, decadalPalace.earthlyBranch, 'decadal'),
      kind: isChildhood ? 'childhood' : 'decadal',
      range: isChildhood
        ? [1, decadalStartAge - 1]
        : [decadalPalace.decadal.range[0] + nominalAge - ageInDecadalCycle, decadalPalace.decadal.range[1] + nominalAge - ageInDecadalCycle],
    },
    age: {
      ...buildLayer(agePalace.index, '小限', agePalace.heavenlyStem, agePalace.earthlyBranch),
      nominalAge,
    },
    yearly: {
      ...buildLayer(yearlyIndex, '流年', pillars.yearly[0], pillars.yearly[1], 'yearly'),
      yearlyDecStar: getYearly12(pillars.yearly[1], astrolabe.rules.algorithm),
    },
    monthly: {
      ...buildLayer(monthlyIndex, '流月', pillars.monthly[0], astrolabe.palaces[monthlyIndex].earthlyBranch, 'monthly'),
      calendarGanZhi: `${pillars.monthly[0]}${pillars.monthly[1]}`,
      monthLabel: astrolabe.rules.horoscopeDivide === 'exact'
        ? `节气${pillars.monthly[1]}月`
        : `农历${targetLunar.isLeap ? '闰' : ''}${targetLunar.lunarMonth}月${targetLunar.isLeap && astrolabe.rules.leapMonthMode === 'split-15'
          ? (targetLeapAddition ? '（十六至月末）' : '（初一至十五）')
          : ''}`,
    },
    daily: {
      ...buildLayer(dailyIndex, '流日', pillars.daily[0], astrolabe.palaces[dailyIndex].earthlyBranch, 'daily'),
      calendarGanZhi: `${pillars.daily[0]}${pillars.daily[1]}`,
    },
    hourly: {
      ...buildLayer(hourlyIndex, '流时', pillars.hourly[0], astrolabe.palaces[hourlyIndex].earthlyBranch, 'hourly'),
      calendarGanZhi: `${pillars.hourly[0]}${pillars.hourly[1]}`,
    },
  };
}
