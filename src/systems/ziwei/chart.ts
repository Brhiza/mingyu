import catalog from './data/chart-catalog.json';
import { resolveZiweiRules } from '../defaults';
import { BRANCH_META, CHINESE_TIME, EARTHLY_BRANCHES, FIVE_ELEMENTS_CLASS_VALUE, HEAVENLY_STEMS, TIGER_RULE, TIME_RANGE, ZODIAC_BY_BRANCH, } from './constants';
import { earthlyBranchToPalaceIndex, fixIndex, formatSolarDate, getSolarSign, getStemBranchSet, parseSolarDate, resolveZiweiEffectiveCalendar, solarToLunarInfo, type SimpleClockTime, type SimpleSolarDate } from './calendar';
import { getAdjectiveStars, getBoshi12, getChangsheng12, getFiveElementsClass, getMajorStarStartIndices, getMajorStars, getMinorStars, getPalaceNames, getSoulAndBody, getYearly12 } from './stars';
import type { EarthlyBranch, GenderLabel, MutagenTable, ZiweiAstrolabe, ZiweiEngineRules, ZiweiPalaceRaw } from './types';

export interface BuildZiweiAstrolabeInput {
  solarDate: SimpleSolarDate | string;
  timeIndex: number;
  gender: 'male' | 'female' | 'neutral' | GenderLabel;
  rules?: Partial<ZiweiEngineRules>;
  mutagenTable?: MutagenTable;
  /** 可选精确时刻（用于 yearDivide / horoscopeDivide 为 exact 时按真实交节瞬时判定）。 */
  solarTermMoment?: SimpleSolarDate & SimpleClockTime;
  /** UTC 毫秒，交节按该瞬时的固定东八区钟表判定。 */
  solarTermTimestamp?: number;
}

export function normalizeZiweiRules(rules?: Partial<ZiweiEngineRules>): ZiweiEngineRules {
  return resolveZiweiRules(rules);
}

function normalizeGender(gender: 'male' | 'female' | 'neutral' | GenderLabel): GenderLabel {
  if (gender === 'male' || gender === '男') return '男';
  if (gender === 'female' || gender === '女') return '女';
  return '中性';
}

// The four trines have the same branch-index residue modulo four.
const ageStartBranches = catalog.ageStartBranches as EarthlyBranch[];
function getAgeStartIndex(yearBranch: EarthlyBranch): number {
  return earthlyBranchToPalaceIndex(ageStartBranches[EARTHLY_BRANCHES.indexOf(yearBranch) % 4]);
}

export function buildZiweiAstrolabe(input: BuildZiweiAstrolabeInput): ZiweiAstrolabe {
  const date = typeof input.solarDate === 'string' ? parseSolarDate(input.solarDate) : input.solarDate;
  const rules = normalizeZiweiRules({ ...input.rules, mutagenSchool: input.mutagenTable ?? input.rules?.mutagenSchool });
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
    mutagenSchool: rules.mutagenSchool,
    brightnessSchool: rules.brightnessSchool,
  });
  const minorStars = getMinorStars({
    solarDate: effectiveDate,
    timeIndex: effectiveTimeIndex,
    leapMonthMode: rules.leapMonthMode,
    yearStem,
    yearBranch,
    mutagenSchool: rules.mutagenSchool,
    brightnessSchool: rules.brightnessSchool,
    kuiYueMode: rules.kuiYueMode,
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
    shangShiMode: rules.shangShiMode,
    soulIndex: activeSoulIndex,
    bodyIndex: baseSoulAndBody.bodyIndex,
    natalYearBranch: yearBranch,
    horoscopeYearStem: yearStem,
    horoscopeYearBranch: yearBranch,
    suiqian12: yearly12.suiqian12,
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
    const classNumber = FIVE_ELEMENTS_CLASS_VALUE[fiveElementsClass];
    const genderYinYang = gender === '男' ? '阳' : '阴';
    const decadalDirection = genderYinYang === BRANCH_META[yearBranch].yinYang ? 1 : -1;
    const ageDirection = gender === '男' ? 1 : -1;
    const ageStart = getAgeStartIndex(yearBranch);
    for (let i = 0; i < 12; i++) {
      const index = fixIndex(activeSoulIndex + decadalDirection * i);
      const start = classNumber + 10 * i;
      decadals[index].range = [start, start + 9];
      ages[fixIndex(ageStart + ageDirection * i)] = Array.from({ length: 10 }, (_, j) => 12 * j + i + 1);
    }
  }

  const omittedGenderStars: Array<{ palace: string; stars: string[] }> = [];
  const useZhongzhouShangShi = rules.shangShiMode === 'zhongzhou'
    || (rules.shangShiMode === 'auto' && rules.algorithm === 'zhongzhou');
  if (isNeutral && useZhongzhouShangShi) {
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

export { buildZiweiHoroscope, buildZiweiYearlyIntervals, type BuildZiweiHoroscopeOptions } from './horoscope';
