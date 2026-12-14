/**
 * @file 干支与五行公共地基
 * @description 统一提供六十甲子、纳音、空亡、十二长生、天干合冲、地支刑冲合害破、藏干及带权五行统计。
 */

import { hourBranchIndex } from './shared/shichen';
import { getMonthStemIndex, getHourStemIndex } from './shared/ganzhi-constants';
import {
  BRANCH_WUXING,
  BRANCH_YINYANG,
  EARTHLY_BRANCHES,
  HEAVENLY_STEMS,
  NAYIN_MAP,
  SEVEN_STARS,
  SIXTY_CYCLE,
  SIX_XUN_HEADS,
  STEM_WUXING,
  STEM_YINYANG,
  TEN_STAR_NAMES,
  TWENTY_EIGHT_STARS,
  XUN_KONG_MAP,
  assertBranch,
  assertSixtyCycle,
  assertStem,
  type EarthlyBranch,
  type HeavenlyStem,
  type SevenStarName,
  type TenStarName,
  type Wuxing,
} from './ganzhi-tables';

export {
  ANHE_MAP,
  BRANCH_HIDDEN_STEMS,
  BRANCH_SANXING,
  BRANCH_WUXING,
  BRANCH_YINYANG,
  CHANGSHENG_ORDER,
  EARTHLY_BRANCHES,
  HEAVENLY_STEMS,
  JIE_TERM_MONTH_INDEX,
  KE_BY_MAP,
  KE_MAP,
  LIUCHONG_MAP,
  LIUHAI_MAP,
  LIUHE_MAP,
  LIUHE_WUXING,
  LIUPO_MAP,
  NAYIN_MAP,
  SANHE_GROUPS,
  SANHE_WUXING,
  SANHUI_GROUPS,
  SANXING_MAP,
  SEVEN_STARS,
  SHENG_BY_MAP,
  SHENG_MAP,
  SIXTY_CYCLE,
  SIX_XUN_HEADS,
  STEM_WUXING,
  STEM_YINYANG,
  TEN_STAR_NAMES,
  TIAN_GAN_CHONG,
  TIAN_GAN_HE,
  TWENTY_EIGHT_STARS,
  VALID_WUXING,
  WUXING,
  WUXING_CHANGSHENG_START,
  XUN_KONG_MAP,
  ZODIACS,
  assertBranch,
  assertSixtyCycle,
  assertStem,
  getBranchIndex,
  isBranch,
  isStem,
  type ChangShengState,
  type EarthlyBranch,
  type HeavenlyStem,
  type SanxingType,
  type SevenStarName,
  type TenStarName,
  type TwentyEightStarName,
  type Wuxing,
  type Zodiac,
} from './ganzhi-tables';

export {
  classifySanheRelation,
  getElementLifeStage,
  getHiddenMainStem,
  getHiddenMediumStem,
  getHiddenResidualStem,
  getHiddenStems,
  getLifeStage,
  getSanxingPairType,
  getSanxingType,
  getStemHeElement,
  isHalfSanhe,
  isAnhe,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isLiupo,
  isSanhui,
  isSanhe,
  isSanxing,
  isStemChong,
  isStemHe,
  type EarthRule,
  type SanheRelation,
} from './ganzhi-relations';

export {
  getElementRelation,
  getElementSeasonState,
  getSeasonState,
  getSixRelative,
  getWuxingStrengthProfile,
  isKe,
  isSheng,
  tallyWuxing,
  tryGetElementRelation,
  type SixRelative,
  type WuxingRelation,
  type WuxingStrengthProfile,
} from './ganzhi-wuxing';

/** 获取南半球气候对宫参考月支（六冲寒暖对调，仅作地域气候对照参考）。 */
export function getOppositeSeasonBranch(branch: string): EarthlyBranch {
  return EARTHLY_BRANCHES[(EARTHLY_BRANCHES.indexOf(assertBranch(branch)) + 6) % 12];
}

export function getStemIndex(stem: string): number {
  return (HEAVENLY_STEMS as readonly string[]).indexOf(stem);
}

export function getSixtyCycleIndex(ganzhi: string): number {
  return assertSixtyCycle(ganzhi);
}

export function getSixtyCycleName(index: number): string {
  if (!Number.isInteger(index)) throw new Error('干支索引须为整数。');
  return SIXTY_CYCLE[((index % 60) + 60) % 60];
}

export function stepSixtyCycle(ganzhi: string, steps: number): string {
  if (!Number.isInteger(steps)) throw new Error('干支步进须为整数。');
  return getSixtyCycleName(assertSixtyCycle(ganzhi) + steps);
}

export function getYearSixtyCycle(year: number): string {
  if (!Number.isInteger(year)) throw new Error('年份须为整数。');
  return getSixtyCycleName(year - 4);
}

export { getHourStemIndex, getMonthStemIndex };

/** 从寅位顺数月柱或宫干支。传入的年干依各盘原有年界选取。 */
export function getYinOffsetGanZhi(yearStemIndex: number, monthIndex: number): string {
  return `${HEAVENLY_STEMS[getMonthStemIndex(yearStemIndex, monthIndex)]}${EARTHLY_BRANCHES[(2 + monthIndex) % 12]}`;
}

/** 按五虎遁计算指定公历干支年的第 monthIndex（0=寅月..11=丑月）月柱干支。 */
export function getYearMonthGanZhi(year: number, monthIndex: number): string {
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    throw new Error('月序须在 0 至 11 之间。');
  }
  const yearStemIdx = getSixtyCycleIndex(getYearSixtyCycle(year)) % 10;
  return getYinOffsetGanZhi(yearStemIdx, monthIndex);
}

/** 依据历表节气的年份与 0..23 索引换算所属立春节气年（小寒及之前归上一年）。 */
export function getSolarTermYearFromJie(jieYear: number, jieIndex: number): number {
  return jieIndex <= 1 ? jieYear - 1 : jieYear;
}

/** 按五鼠遁从日干支与小时（0-23）计算时辰干支（23 点起归子时）。 */
export function getHourSixtyCycle(dayGanZhi: string, hour: number): string {
  const dayStemIdx = getSixtyCycleIndex(dayGanZhi) % 10;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new Error(`小时须在 0 至 23 之间：${hour}`);
  }
  const hourBranchIdx = hourBranchIndex(hour);
  return `${HEAVENLY_STEMS[getHourStemIndex(dayStemIdx, hourBranchIdx)]}${EARTHLY_BRANCHES[hourBranchIdx]}`;
}

/** 返回指定干支年从寅月到丑月的十二流月干支。 */
export function getYearMonthList(year: number): string[] {
  return Array.from({ length: 12 }, (_, idx) => getYearMonthGanZhi(year, idx));
}

export function getTenStar(dayStem: string, targetStem: string): TenStarName {
  const dayIndex = HEAVENLY_STEMS.indexOf(assertStem(dayStem));
  const targetIndex = HEAVENLY_STEMS.indexOf(assertStem(targetStem));
  let offset = targetIndex - dayIndex;
  if (dayIndex % 2 !== 0 && targetIndex % 2 === 0) offset += 2;
  return TEN_STAR_NAMES[((offset % 10) + 10) % 10];
}

export function getTwentyEightStarSevenStar(starName: string): SevenStarName {
  const index = (TWENTY_EIGHT_STARS as readonly string[]).indexOf(starName);
  if (index < 0) throw new Error(`二十八宿无效：${starName}`);
  return SEVEN_STARS[(index % 7 + 4) % 7];
}

/** 按三元甲子（1864 上元甲子起一白逐年逆飞）计算流年入中紫白九星（1-9）。 */
export function getYearNineStar(year: number): number {
  if (!Number.isInteger(year)) throw new Error('年份须为整数。');
  return (((-(year - 1864)) % 9) + 9) % 9 + 1;
}

/** 按流年地支三合与节气月支计算流月入中紫白九星（1-9）。 */
export function getMonthNineStar(yearBranch: string, monthBranch: string): number {
  const yb = EARTHLY_BRANCHES.indexOf(assertBranch(yearBranch));
  const mb = EARTHLY_BRANCHES.indexOf(assertBranch(monthBranch));
  const adjustedMonth = mb < 2 ? mb + 12 : mb;
  return (((27 - (yb % 3) * 3 - adjustedMonth) % 9) + 9) % 9 + 1;
}

export function getStemWuxing(stem: string): Wuxing {
  return STEM_WUXING[assertStem(stem)];
}

export function getBranchWuxing(branch: string): Wuxing {
  return BRANCH_WUXING[assertBranch(branch)];
}

export function getStemYinYang(stem: string): '阳' | '阴' {
  if (!Object.hasOwn(STEM_YINYANG, stem)) throw new Error('天干无效。');
  return STEM_YINYANG[stem as HeavenlyStem];
}

export function getBranchYinYang(branch: string): '阳' | '阴' {
  return BRANCH_YINYANG[assertBranch(branch)];
}

export function getNayin(ganzhi: string): string {
  assertSixtyCycle(ganzhi);
  return NAYIN_MAP[ganzhi];
}

export function getNayinWuxing(ganzhi: string): Wuxing {
  const nayin = getNayin(ganzhi);
  return nayin[nayin.length - 1] as Wuxing;
}

export function getXunHead(ganzhi: string): string {
  const index = assertSixtyCycle(ganzhi);
  return SIX_XUN_HEADS[Math.floor(index / 10)];
}

export function getVoidBranches(ganzhi: string): [EarthlyBranch, EarthlyBranch] {
  const head = getXunHead(ganzhi);
  const pair = XUN_KONG_MAP[head];
  return [pair[0], pair[1]];
}
