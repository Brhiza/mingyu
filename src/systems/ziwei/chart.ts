import { resolveZiweiRules } from '../defaults';
import {
  BRANCH_META,
  CHINESE_TIME,
  EARTHLY_BRANCHES,
  HEAVENLY_STEMS,
  TIGER_RULE,
  TIME_RANGE,
  ZODIAC_BY_BRANCH,
} from './constants';
import {
  earthlyBranchToPalaceIndex,
  fixIndex,
  formatSolarDate,
  getSolarSign,
  getStemBranchSet,
  parseSolarDate,
  resolveLeapMonthOffset,
  resolveZiweiEffectiveCalendar,
  solarToLunarInfo,
  type SimpleClockTime,
  type SimpleSolarDate,
} from './calendar';
import {
  getAdjectiveStars,
  getBoshi12,
  getChangsheng12,
  getFiveElementsClass,
  getHoroscopeStars,
  getMajorStarStartIndices,
  getMajorStars,
  getMinorStars,
  getMutagensByStem,
  getPalaceNames,
  getSoulAndBody,
  getYearly12,
} from './stars';
import type {
  EarthlyBranch,
  GenderLabel,
  MutagenTable,
  ZiweiAstrolabe,
  ZiweiEngineRules,
  ZiweiHoroscope,
  ZiweiPalaceRaw,
} from './types';

export interface BuildZiweiAstrolabeInput {
  solarDate: SimpleSolarDate | string;
  timeIndex: number;
  gender: 'male' | 'female' | 'neutral' | GenderLabel;
  rules?: Partial<ZiweiEngineRules>;
  mutagenTable?: MutagenTable;
  legacyPrimaryVoidOnly?: boolean;
  /** 可选精确时刻（用于 yearDivide / horoscopeDivide 为 exact 时按真实交节瞬时判定）。 */
  solarTermMoment?: SimpleSolarDate & SimpleClockTime;
  /** UTC 毫秒，交节按该瞬时的固定东八区钟表判定。 */
  solarTermTimestamp?: number;
}

export interface BuildZiweiHoroscopeOptions {
  /** 可选精确参考时刻（用于 horoscopeDivide 为 exact 时按真实交节瞬时判定）。 */
  solarTermMoment?: SimpleSolarDate & SimpleClockTime;
  /** UTC 毫秒，交节按该瞬时的固定东八区钟表判定。 */
  solarTermTimestamp?: number;
  /** 公历出生月日（用于 ageDivide === 'birthday' 按公历出生日换岁）。 */
  birthBirthdayMonthDay?: { month: number; day: number };
  birthCivilDate?: SimpleSolarDate;
  referenceCivilDate?: SimpleSolarDate;
  mutagenTable?: MutagenTable;
}

export function normalizeZiweiRules(rules?: Partial<ZiweiEngineRules>): ZiweiEngineRules {
  return resolveZiweiRules(rules);
}

function normalizeGender(gender: 'male' | 'female' | 'neutral' | GenderLabel): GenderLabel {
  if (gender === 'male' || gender === '男') return '男';
  if (gender === 'female' || gender === '女') return '女';
  return '中性';
}

function getAgeStartIndex(yearBranch: EarthlyBranch): number {
  switch (yearBranch) {
    case '寅':
    case '午':
    case '戌':
      return earthlyBranchToPalaceIndex('辰');
    case '申':
    case '子':
    case '辰':
      return earthlyBranchToPalaceIndex('戌');
    case '巳':
    case '酉':
    case '丑':
      return earthlyBranchToPalaceIndex('未');
    case '亥':
    case '卯':
    case '未':
      return earthlyBranchToPalaceIndex('丑');
  }
}

export function buildZiweiAstrolabe(input: BuildZiweiAstrolabeInput): ZiweiAstrolabe {
  const date = typeof input.solarDate === 'string' ? parseSolarDate(input.solarDate) : input.solarDate;
  const rules = normalizeZiweiRules(input.rules);
  const gender = normalizeGender(input.gender);
  const { effectiveDate, effectiveTimeIndex, rawTimeIndex } = resolveZiweiEffectiveCalendar(
    date,
    input.timeIndex,
    rules.dayDivide,
  );
  const solarDateStr = formatSolarDate(effectiveDate);

  const natalPillars = getStemBranchSet(effectiveDate, effectiveTimeIndex, {
    yearDivide: rules.yearDivide,
    monthDivide: rules.horoscopeDivide,
    leapMonthMode: rules.leapMonthMode,
    solarTermMoment: input.solarTermMoment,
    solarTermTimestamp: input.solarTermTimestamp,
  });

  const lunarDateParts = solarToLunarInfo(effectiveDate);
  const yearStem = natalPillars.yearly[0];
  const yearBranch = natalPillars.yearly[1];
  const hourBranch = natalPillars.hourly[1];

  const baseSoulAndBody = getSoulAndBody({
    solarDate: effectiveDate,
    timeIndex: effectiveTimeIndex,
    leapMonthMode: rules.leapMonthMode,
    yearStem,
    hourBranch,
  });

  const activeSoulIndex = rules.plateType === 'earth'
    ? baseSoulAndBody.bodyIndex
    : rules.plateType === 'human'
      ? fixIndex(baseSoulAndBody.soulIndex + 2)
      : baseSoulAndBody.soulIndex;
  const tigerStartStemIdx = HEAVENLY_STEMS.indexOf(TIGER_RULE[yearStem]);
  const activeSoulStem = HEAVENLY_STEMS[fixIndex(tigerStartStemIdx + activeSoulIndex, 10)];
  const activeSoulBranch = EARTHLY_BRANCHES[fixIndex(activeSoulIndex + 2)];

  const fiveElementsClass = getFiveElementsClass(activeSoulStem, activeSoulBranch);
  const palaceNames = getPalaceNames(activeSoulIndex);
  const { ziweiIndex, tianfuIndex } = getMajorStarStartIndices({
    solarDate: effectiveDate,
    timeIndex: effectiveTimeIndex,
    dayDivide: rules.dayDivide,
    fiveElementsClass,
  });

  const majorStars = getMajorStars({
    ziweiIndex,
    tianfuIndex,
    yearStem,
    mutagenSchool: input.mutagenTable ?? rules.mutagenSchool,
  });
  const minorStars = getMinorStars({
    solarDate: effectiveDate,
    timeIndex: effectiveTimeIndex,
    leapMonthMode: rules.leapMonthMode,
    yearStem,
    yearBranch,
    mutagenSchool: input.mutagenTable ?? rules.mutagenSchool,
    tianmaMode: rules.tianmaMode,
  });
  const yearly12 = getYearly12(yearBranch, rules.algorithm);
  const adjectiveStars = getAdjectiveStars({
    solarDate: effectiveDate,
    timeIndex: effectiveTimeIndex,
    dayDivide: rules.dayDivide,
    leapMonthMode: rules.leapMonthMode,
    gender,
    algorithm: rules.algorithm,
    soulIndex: activeSoulIndex,
    bodyIndex: baseSoulAndBody.bodyIndex,
    natalYearBranch: yearBranch,
    horoscopeYearStem: yearStem,
    horoscopeYearBranch: yearBranch,
    suiqian12: yearly12.suiqian12,
    legacyPrimaryVoidOnly: input.legacyPrimaryVoidOnly,
  });

  const isNeutral = gender === '中性';
  const changsheng12 = isNeutral ? Array(12).fill('') : getChangsheng12({ fiveElementsClass, gender, yearBranch });
  const boshi12 = isNeutral ? Array(12).fill('') : getBoshi12({ yearStem, yearBranch, gender });

  const decadals: Array<ZiweiPalaceRaw['decadal']> = Array.from({ length: 12 }, (_, idx) => ({
    range: [0, 0],
    heavenlyStem: HEAVENLY_STEMS[fixIndex(tigerStartStemIdx + idx, 10)],
    earthlyBranch: EARTHLY_BRANCHES[fixIndex(2 + idx)],
  }));
  const ages: number[][] = Array.from({ length: 12 }, () => []);

  if (!isNeutral) {
    const classNumber = { 水二局: 2, 木三局: 3, 金四局: 4, 土五局: 5, 火六局: 6 }[fiveElementsClass];
    const genderYinYang = gender === '男' ? '阳' : '阴';
    const sameYinYang = genderYinYang === BRANCH_META[yearBranch].yinYang;

    for (let i = 0; i < 12; i++) {
      const idx = sameYinYang ? fixIndex(activeSoulIndex + i) : fixIndex(activeSoulIndex - i);
      const start = classNumber + 10 * i;
      const stemIdx = fixIndex(tigerStartStemIdx + idx, 10);
      const branchIdx = fixIndex(2 + idx);
      decadals[idx] = {
        range: [start, start + 9],
        heavenlyStem: HEAVENLY_STEMS[stemIdx],
        earthlyBranch: EARTHLY_BRANCHES[branchIdx],
      };
    }

    const ageStartIdx = getAgeStartIndex(yearBranch);
    for (let i = 0; i < 12; i++) {
      const ageList = Array.from({ length: 10 }, (_, j) => 12 * j + i + 1);
      const idx = gender === '男' ? fixIndex(ageStartIdx + i) : fixIndex(ageStartIdx - i);
      ages[idx] = ageList;
    }
  }

  const omittedGenderStars: Array<{ palace: string; stars: string[] }> = [];
  if (isNeutral && rules.algorithm === 'zhongzhou') {
    omittedGenderStars.push(
      { palace: palaceNames[fixIndex(5 + activeSoulIndex)], stars: ['天伤'] },
      { palace: palaceNames[fixIndex(7 + activeSoulIndex)], stars: ['天使'] },
    );
  }

  const palaces: ZiweiPalaceRaw[] = Array.from({ length: 12 }, (_, i) => {
    const heavenlyStem = HEAVENLY_STEMS[fixIndex(tigerStartStemIdx + i, 10)];
    const earthlyBranch = EARTHLY_BRANCHES[fixIndex(2 + i)];
    return {
      index: i,
      name: palaceNames[i],
      isBodyPalace: baseSoulAndBody.bodyIndex === i,
      isOriginalPalace: earthlyBranch !== '子' && earthlyBranch !== '丑' && heavenlyStem === yearStem,
      heavenlyStem,
      earthlyBranch,
      majorStars: majorStars[i],
      minorStars: minorStars[i],
      adjectiveStars: adjectiveStars[i],
      changsheng12: changsheng12[i],
      boshi12: boshi12[i],
      jiangqian12: yearly12.jiangqian12[i],
      suiqian12: yearly12.suiqian12[i],
      decadal: decadals[i],
      ages: ages[i],
    };
  });

  const soul = rules.algorithm === 'zhongzhou'
    ? BRANCH_META[yearBranch].soul
    : BRANCH_META[activeSoulBranch].soul;

  return {
    gender,
    solarDate: solarDateStr,
    lunarDate: lunarDateParts.toString(true),
    chineseDate: `${natalPillars.yearly.join('')} ${natalPillars.monthly.join('')} ${natalPillars.daily.join('')} ${natalPillars.hourly.join('')}`,
    rawDates: {
      ...(rules.ageDivide === 'birthday' ? { birthSolarDate: { ...date } } : {}),
      lunarDate: lunarDateParts,
      chineseDate: natalPillars,
    },
    time: CHINESE_TIME[rawTimeIndex],
    timeRange: TIME_RANGE[rawTimeIndex],
    sign: getSolarSign(effectiveDate),
    zodiac: ZODIAC_BY_BRANCH[yearBranch],
    earthlyBranchOfSoulPalace: activeSoulBranch,
    earthlyBranchOfBodyPalace: EARTHLY_BRANCHES[fixIndex(baseSoulAndBody.bodyIndex + 2)],
    soul,
    body: BRANCH_META[yearBranch].body,
    fiveElementsClass,
    palaces,
    rules,
    ...(omittedGenderStars.length ? { omittedGenderStars } : {}),
  };
}

/** 分别计算换岁与流年分界，再求半开区间交集（支持跨午夜回拨产生的多段生辰区间）。 */
export async function buildZiweiYearlyIntervals(
  ageRange: [number, number],
  birthAgeYear: number,
  birthTimestamp: number,
  ageYearSpans: (year: number) => Promise<ReadonlyArray<{ startTimestamp: number; endTimestamp: number }>>,
  flowYearStart: (year: number) => Promise<number>,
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
        const startTimestamp = Math.max(start, await flowYearStart(solarYear));
        const endTimestamp = Math.min(end, await flowYearStart(solarYear + 1));
        if (startTimestamp < endTimestamp) intervals.push({ age, solarYear, startTimestamp, endTimestamp });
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
    throw new Error('中性无性别盘不计算大限、小限及个人运限。');
  }
  const pillars = getStemBranchSet(effectiveDate, effectiveTimeIndex, {
    yearDivide: astrolabe.rules.horoscopeDivide,
    monthDivide: astrolabe.rules.horoscopeDivide,
    leapMonthMode: astrolabe.rules.leapMonthMode,
    solarTermMoment: options?.solarTermMoment,
    solarTermTimestamp: options?.solarTermTimestamp,
  });

  let nominalAge = targetLunar.lunarYear - birthLunar.lunarYear + 1;
  if (astrolabe.rules.ageDivide === 'birthday') {
    const birthDate = options?.birthCivilDate ?? astrolabe.rawDates.birthSolarDate ?? parseSolarDate(astrolabe.solarDate);
    const birthday = options?.birthBirthdayMonthDay ?? birthDate;
    const referenceDate = options?.referenceCivilDate ?? date;
    const beforeBirthday = referenceDate.month < birthday.month
      || (referenceDate.month === birthday.month && referenceDate.day < birthday.day);
    nominalAge = referenceDate.year - birthDate.year + 1 - Number(beforeBirthday);
  }
  if (nominalAge < 1) {
    throw new Error('独立紫微预览仅支持 1 岁及以上的有效运限。');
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
  const monthlyIndex = fixIndex(
    yearlyIndex - (birthLunar.lunarMonth + birthLeapAddition) + birthHourBranchIdx + targetMonthNumber,
  );
  const dailyIndex = fixIndex(monthlyIndex + targetLunar.lunarDay - 1);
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
    mutagen: getMutagensByStem(stem, options?.mutagenTable ?? astrolabe.rules.mutagenSchool),
    ...(scope ? { stars: getHoroscopeStars(stem, branch, scope) } : {}),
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
      ...buildLayer(monthlyIndex, '流月', pillars.monthly[0], pillars.monthly[1], 'monthly'),
      monthLabel: astrolabe.rules.horoscopeDivide === 'exact'
        ? `节气${pillars.monthly[1]}月`
        : `农历${targetLunar.isLeap ? '闰' : ''}${targetLunar.lunarMonth}月${targetLunar.isLeap && astrolabe.rules.leapMonthMode === 'split-15'
          ? (targetLeapAddition ? '（十六至月末）' : '（初一至十五）')
          : ''}`,
    },
    daily: buildLayer(dailyIndex, '流日', pillars.daily[0], pillars.daily[1], 'daily'),
    hourly: buildLayer(hourlyIndex, '流时', pillars.hourly[0], pillars.hourly[1], 'hourly'),
  };
}
