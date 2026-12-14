import suyaoDataTables from './suyao-tables.json';
import { getProlepticGregorianSolarDay } from '../calendar';
import { normalizeDegrees } from '../astronomy/circle-math';
import { gregorianToJdn } from '../shared/julian-day';
import { TWENTY_EIGHT_STARS } from '../ganzhi-foundation';
import {
  LUNAR_MONTH_MANSION_IDX,
  suyaoMonthRule,
  merge28To27Index,
  sanjiuDistance,
  sanjiuRole,
  stepRelations,
} from './ryohan';
import type {
  SanjiuRole,
  SuyaoDistance,
  SuyaoLeapMonthPolicy,
  SuyaoMansionInfo,
  SuyaoOxMergeRule,
  SuyaoRelationType,
} from '../suyao';

export const SUYAO_27_MANSIONS: readonly SuyaoMansionInfo[] = suyaoDataTables.SUYAO_27_MANSIONS as readonly SuyaoMansionInfo[];
// 恒星黄道白羊起点为娄宿，表内以角宿为 0。
const ashvini = SUYAO_27_MANSIONS.findIndex(mansion => mansion.name === '娄');
export function siderealMansionIndex(nakshatraIndex: number) {
  return normalizeDegrees(nakshatraIndex + ashvini, 27);
}

export const CHINESE_28_MANSIONS: readonly string[] = TWENTY_EIGHT_STARS;
export const LUNAR_MONTH_DAY1_INDEX27: Record<number, number> = Object.fromEntries(
  LUNAR_MONTH_MANSION_IDX.map((index, monthIndex) => [monthIndex + 1, index]),
);
const SEVEN_YAO_BY_WEEKDAY = suyaoDataTables.SEVEN_YAO_BY_WEEKDAY;
const RELATION_NOTES: Record<SuyaoRelationType, string> = suyaoDataTables.RELATION_NOTES as Record<SuyaoRelationType, string>;

export interface SanjiuPairRelation {
  stepDistance: number;
  minDistance: number;
  relationType: SuyaoRelationType;
  distance: SuyaoDistance;
  aSeesB: SanjiuRole;
  bSeesA: SanjiuRole;
  aRoleLabel: string;
  bRoleLabel: string;
  sanjiuCircle: 1 | 2 | 3;
  directionSummary: string;
  classicalNote: string;
}

export function computeSanjiuRelation(
  indexA: number,
  indexB: number,
  nameA = '甲方',
  nameB = '乙方',
): SanjiuPairRelation {
  const { stepDistance: d, minDistance, sanjiuCircle, distance } = sanjiuDistance(indexB - indexA);

  const relationType = d === 9 || d === 18 ? '业胎' : stepRelations[d % 9] ?? '危成';
  const aSeesB = sanjiuRole(d), bSeesA = sanjiuRole(normalizeDegrees(27 - d, 27));

  const distPrefix = distance ?? '';
  const directionSummary =
    relationType === '命之星'
      ? `${nameA}与${nameB}互为【命之星】（步距 d=0）`
      : `${distPrefix}${relationType}：${nameA}看${nameB}为「${aSeesB}」（${nameB}是${aSeesB}方），${nameB}看${nameA}为「${bSeesA}」（${nameA}是${bSeesA}方）`;

  return {
    stepDistance: d,
    minDistance,
    relationType,
    distance,
    aSeesB,
    bSeesA,
    aRoleLabel: `${bSeesA}方`,
    bRoleLabel: `${aSeesB}方`,
    sanjiuCircle,
    directionSummary,
    classicalNote: RELATION_NOTES[relationType],
  };
}

export function getLunarDayMansion(date: { year: number; month: number; day: number }, leapMonthPolicy: SuyaoLeapMonthPolicy) {
  const lunarDayObj = getProlepticGregorianSolarDay(date).getLunarDay();
  const rawMonth = lunarDayObj.getMonth();
  const lunarDayNum = lunarDayObj.getDay();
  const isLeapMonth = rawMonth < 0;
  const { effectiveMonth } = suyaoMonthRule(rawMonth, lunarDayNum, leapMonthPolicy);

  const day1Idx27 = LUNAR_MONTH_DAY1_INDEX27[effectiveMonth];
  const lunarIdx27 = (day1Idx27 + lunarDayNum - 1) % 27;
  const lunarMansion = SUYAO_27_MANSIONS[lunarIdx27];

  return { lunarYear: lunarDayObj.getYear(), rawMonth, effectiveMonth, lunarDayNum, isLeapMonth, lunarIdx27, lunarMansion };
}

export function dutyAt(date: { year: number; month: number; day: number }, oxMergeRule: SuyaoOxMergeRule) {
  const jdn = gregorianToJdn(date.year, date.month, date.day);
  const weekday = normalizeDegrees(jdn + 1, 7);
  const index28 = normalizeDegrees(jdn + 11, 28);
  const mergedIndex27 = merge28To27Index(index28, oxMergeRule);
  return {
    weekday: { index: weekday, ...SEVEN_YAO_BY_WEEKDAY[weekday] },
    dutyMansion: {
      index28, name28: `${CHINESE_28_MANSIONS[index28]}宿`, isOxMansion: index28 === 8,
      mergedIndex27, mergedName27: SUYAO_27_MANSIONS[mergedIndex27].fullName,
    },
  };
}
