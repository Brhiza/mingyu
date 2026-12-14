import copy from './suyao-interpretation.json';
import suyaoDataTables from './suyao-tables.json';
import { LunarMonth, LunarYear } from 'tyme4ts';
import { normalizeDegrees, shortestArcDegrees } from '../astronomy/circle-math';
import type { SanjiuRole, SuyaoDistance, SuyaoMansionInfo, SuyaoOxMergeRule, SuyaoRelationType, SuyaoLeapMonthPolicy } from '../suyao';

export const SUYAO_27_MANSIONS: readonly SuyaoMansionInfo[] = suyaoDataTables.SUYAO_27_MANSIONS as readonly SuyaoMansionInfo[];
export const LUNAR_MONTH_MANSION_IDX = [11, 13, 15, 17, 19, 21, 24, 0, 2, 4, 7, 9] as const;

const RYOHAN_INTERVALS = suyaoDataTables.RYOHAN_INTERVALS;
export const RYOHAN_LUNAR_MONTH_RULES = RYOHAN_INTERVALS.map((intervals, index) => ({
  lunarMonth: index + 1,
  firstDayMansionIdx: LUNAR_MONTH_MANSION_IDX[index],
  rules: intervals.map(([firstDayWeekday, startLunarDay, endLunarDay]) => ({
    firstDayWeekday, startLunarDay, endLunarDay,
  })),
}));

export const ROKUGAI_MAP = suyaoDataTables.ROKUGAI_MAP as { readonly 0: '命宿'; readonly 3: '意宿'; readonly 9: '事宿'; readonly 12: '克宿'; readonly 15: '聚宿'; readonly 19: '同宿' };
const ROKUGAI_IMAGES: Record<(typeof ROKUGAI_MAP)[keyof typeof ROKUGAI_MAP], string> = suyaoDataTables.ROKUGAI_IMAGES as Record<(typeof ROKUGAI_MAP)[keyof typeof ROKUGAI_MAP], string>;

export const SANJIU_POLARITY_LABELS = suyaoDataTables.SANJIU_POLARITY_LABELS;
type Polarity = keyof typeof SANJIU_POLARITY_LABELS;
type NormalPolarity = Exclude<Polarity, 'extreme_inauspicious'>;
const normalPolarityByRole = copy.normalPolarityByRole as Record<SanjiuRole, NormalPolarity>;
const reversedPolarity = copy.reversedPolarity as Record<NormalPolarity, NormalPolarity>;

const stepRoles = suyaoDataTables.sanjiuRoles as readonly SanjiuRole[];
export const stepRelations = suyaoDataTables.sanjiuRelations as readonly SuyaoRelationType[];
export const sanjiuRole = (step: number) => {
  const d = normalizeDegrees(step, 27);
  return d === 9 ? '业' : d === 18 ? '胎' : stepRoles[d % 9];
};

export function sanjiuDistance(step: number) {
  const stepDistance = normalizeDegrees(step, 27);
  const minDistance = shortestArcDegrees(stepDistance, 0, 27);
  const sanjiuCircle = (Math.floor(stepDistance / 9) + 1) as 1 | 2 | 3;
  const distance: SuyaoDistance = minDistance === 0 || minDistance === 9 ? null
    : minDistance <= 4 ? '近距离' : minDistance <= 8 ? '中距离' : '远距离';
  return { stepDistance, minDistance, sanjiuCircle, distance };
}

export function merge28To27Index(index28: number, oxMergeRule: SuyaoOxMergeRule): number {
  const idx = ((index28 % 28) + 28) % 28;
  if (idx < 8) return idx;
  if (idx === 8) return oxMergeRule === 'dou' ? 7 : 8;
  return idx - 1;
}

export function ryohanInterval(lunarMonth: number, firstDayWeekday: number) {
  return RYOHAN_LUNAR_MONTH_RULES[lunarMonth - 1]?.rules.find((rule) => rule.firstDayWeekday === firstDayWeekday);
}

export function isRyohanDay(lunarMonth: number, lunarDay: number, firstDayWeekday: number): boolean {
  const rule = ryohanInterval(lunarMonth, firstDayWeekday);
  return Boolean(rule && lunarDay >= rule.startLunarDay && lunarDay <= rule.endLunarDay);
}

export function evaluateSanKuWithRyohan(stepDistance: number, isRyohan: boolean) {
  const { stepDistance: d, minDistance, sanjiuCircle, distance: distanceTier } = sanjiuDistance(stepDistance);
  const relation = sanjiuRole(d);
  const rokugai = isRyohan ? ROKUGAI_MAP[d as keyof typeof ROKUGAI_MAP] ?? null : null;
  const normalPolarity = normalPolarityByRole[relation] ?? 'neutral';
  const polarity: Polarity = rokugai ? 'extreme_inauspicious' : isRyohan ? reversedPolarity[normalPolarity] : normalPolarity;
  return {
    stepDistance: d, minDistance, sanjiuCircle, distanceTier, relation, rokugai, normalPolarity, polarity, isReversed: isRyohan,
    note: rokugai ? ROKUGAI_IMAGES[rokugai] : null,
  };
}

export function getSuyaoYearMansion(lunarYear: number, oxMergeRule: SuyaoOxMergeRule = 'dou'): SuyaoMansionInfo {
  const index = ((lunarYear - 2009) % 28 + 28) % 28;
  return { ...SUYAO_27_MANSIONS[merge28To27Index(index + 7, oxMergeRule)] };
}

export function calculateSuyaoYearFlow(lunarYear: number, natalIndex: number, oxMergeRule: SuyaoOxMergeRule = 'dou') {
  const mansion = getSuyaoYearMansion(lunarYear, oxMergeRule);
  // 旋转宿曜盘，以本命宿为起点，计算流年宿相对本命宿的位置。
  return { lunarYear, mansion, relation: evaluateSanKuWithRyohan(mansion.index27 - natalIndex, false) };
}

/** 以带符号的历月保持日期身份。闰月拆分只移动查表月，不改公历范围。 */
export function suyaoMonthRule(signedMonth: number, day: number, policy: SuyaoLeapMonthPolicy) {
  const split = signedMonth < 0 && policy === 'split_15';
  const late = split && day >= 16;
  const raw = Math.abs(signedMonth);
  const effectiveMonth = late ? raw % 12 + 1 : raw;
  const bounds: readonly [number, number] | undefined = split ? (late ? [16, 30] : [1, 15]) : undefined;
  const key = late ? signedMonth - 12 : signedMonth;
  const label = (signedMonth < 0 ? '闰' : '') + raw + '月' + (late ? '下半月（按' + effectiveMonth + '月）' : split ? '上半月' : '');
  return { effectiveMonth, bounds, key, label };
}

export function suyaoCycleMonths(year: number, policy: SuyaoLeapMonthPolicy) {
  return LunarYear.fromYear(year).getMonths().flatMap(month => {
    const signedMonth = month.isLeap() ? -month.getMonth() : month.getMonth();
    const days = signedMonth < 0 && policy === 'split_15' ? [1, 16] : [1];
    return days.map(day => ({ signedMonth, ...suyaoMonthRule(signedMonth, day, policy) }));
  });
}

export function calculateSuyaoMonthFlow(
  lunarYear: number,
  signedLunarMonth: number,
  natalIndex: number,
  effectiveMonth = Math.abs(signedLunarMonth),
  dayBounds?: readonly [number, number],
) {
  const month = LunarMonth.fromYm(lunarYear, signedLunarMonth);
  const rawLunarMonth = Math.abs(signedLunarMonth);
  const lunarMonth = effectiveMonth;
  const isLeapMonth = signedLunarMonth < 0;
  const mansion = { ...SUYAO_27_MANSIONS[LUNAR_MONTH_MANSION_IDX[lunarMonth - 1]] };
  // 拆分后的后半月采用下一常月的朔日规则，凌犯区间并受实际半月起止日约束。
  const ruleMonth = isLeapMonth ? month.next(lunarMonth === rawLunarMonth ? -1 : 1) : month;
  const ruleWeekday = ruleMonth.getFirstDay().getWeek().getIndex();
  const firstDayWeekday = month.getFirstDay().getWeek().getIndex();
  const rule = ryohanInterval(lunarMonth, ruleWeekday);
  const minDay = dayBounds?.[0] ?? 1;
  const maxDay = Math.min(dayBounds?.[1] ?? month.getDayCount(), month.getDayCount());
  const startDay = rule ? Math.max(rule.startLunarDay, minDay) : 0;
  const endDay = rule ? Math.min(rule.endLunarDay, maxDay) : -1;
  const ryohan = rule && startDay <= endDay ? {
    startLunarDay: startDay,
    endLunarDay: endDay,
  } : null;
  return {
    lunarYear, lunarMonth, ...(lunarMonth !== rawLunarMonth ? { rawLunarMonth } : {}),
    isLeapMonth, mansion, firstDayWeekday, ruleWeekday, ryohan,
    relation: evaluateSanKuWithRyohan(mansion.index27 - natalIndex, false),
  };
}
