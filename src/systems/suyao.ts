import { nowWholeSecondIso } from '../core/whole-second-iso';
import copy from './suyao/suyao-interpretation.json';
import suyaoDataTables from './suyao/suyao-tables.json';
import { matchRules } from './shared/declarative';
import { siderealMoonAt } from './suyao/sidereal';
import { calculateSuyaoSiderealDayEvidence } from './suyao/timing-evidence';
import { cloneJsonValue } from './shared/clone';
import { remember } from './fortune/cache';
import { forecastClockNote } from './astrology/western-clock';
import { getEmbeddedEphemerisEpoch } from './astrology/ephemeris';
import { civilDateAtReference, validateCivilDate } from './shared/civil-time';
import type { z } from 'zod';
import { assertSavedSnapshotMatch, savedSnapshotClock } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { suyaoInput } from '../schemas/index';
import { lunarDateDiscrepancy, resolveBirthClock } from './birth-time';
import {
  calculateDutyMansion28,
  calculateMansion28Pair,
  calculateNatalMansions28,
} from './suyao/mansions28';
import { formatSuyaoClassics, renderSuyaoData } from './suyao/prompt';

const JIUYAO_STARS = [
  { star: '罗睺', luck: '重曜需慎', tip: '主口舌破耗与变动，宜守稳忌冒进' },
  { star: '土曜', luck: '重曜需慎', tip: '主阻滞劳碌与家宅压力，重耐性调养' },
  { star: '水曜', luck: '半吉', tip: '利文书求财与流动性，防小人口舌' },
  { star: '金曜', luck: '半吉', tip: '利才艺名声与人缘，防财帛外泄与感情波折' },
  { star: '日曜', luck: '吉', tip: '利事业贵人与决断推进，忌刚愎自用' },
  { star: '火曜', luck: '重曜需慎', tip: '主躁急争执与血光损财，宜戒急制怒' },
  { star: '计都', luck: '重曜需慎', tip: '主暗耗孤滞与隐忧，宜静修避暗箭' },
  { star: '月曜', luck: '吉', tip: '利人缘贵人与柔和推进，防情绪起伏' },
  { star: '木曜', luck: '上吉', tip: '吉星高照利升迁福德与贵人提携' },
] as const;

/** 计算宿曜九执（九曜）值年，按虚岁轮值（通用顺行序）。 */
export function calculateJiuyaoYear(birthYear: number, targetYear: number) {
  const nominalAge = targetYear - birthYear + 1;
  if (!Number.isFinite(nominalAge) || nominalAge < 1) return null;
  const entry = JIUYAO_STARS[(nominalAge - 1) % 9]!;
  return { nominalAge, ...entry };
}
import {
  LUNAR_MONTH_MANSION_IDX,
  ROKUGAI_MAP,
  RYOHAN_LUNAR_MONTH_RULES,
  SANJIU_POLARITY_LABELS,
  calculateSuyaoMonthFlow,
  calculateSuyaoYearFlow,
  evaluateSanKuWithRyohan,
  getSuyaoYearMansion,
  isRyohanDay,
  merge28To27Index,
  suyaoMonthRule,
} from './suyao/ryohan';
import {
  CHINESE_28_MANSIONS,
  LUNAR_MONTH_DAY1_INDEX27,
  SUYAO_27_MANSIONS,
  computeSanjiuRelation,
  dutyAt,
  getLunarDayMansion,
  type SanjiuPairRelation,
} from './suyao/relations';

export {
  CHINESE_28_MANSIONS,
  LUNAR_MONTH_DAY1_INDEX27,
  LUNAR_MONTH_MANSION_IDX,
  ROKUGAI_MAP,
  RYOHAN_LUNAR_MONTH_RULES,
  SANJIU_POLARITY_LABELS,
  SUYAO_27_MANSIONS,
  calculateSuyaoMonthFlow,
  calculateSuyaoYearFlow,
  computeSanjiuRelation,
  evaluateSanKuWithRyohan,
  formatSuyaoClassics,
  getSuyaoYearMansion,
  isRyohanDay,
  merge28To27Index,
  renderSuyaoData,
  type SanjiuPairRelation,
};

export type SuyaoOxMergeRule = 'nv' | 'dou';
export type SuyaoLeapMonthPolicy = 'base_month' | 'split_15';
export type SuyaoRelationType = '命之星' | '业胎' | '荣亲' | '友衰' | '安坏' | '危成';
export type SuyaoDistance = '近距离' | '中距离' | '远距离' | null;
export type SanjiuRole = '命' | '业' | '胎' | '荣' | '衰' | '安' | '危' | '成' | '坏' | '友' | '亲';

export interface SuyaoMansionInfo {
  index27: number;
  name: string;
  fullName: string;
  quadrant: '东方苍龙' | '北方玄武' | '西方白虎' | '南方朱雀';
  category7: '和善' | '安重' | '急速' | '轻躁' | '刚柔' | '毒害' | '猛恶';
  imageMetaphor: string;
  nakshatraIndex: number;
  nakshatraSanskrit: string;
}

const ryohanLimitation = '凌犯期固定表采用现代光晴堂（Koseido）历法，以农历月和朔日七曜查表。《宿曜经》所述的行星留位观测属另一口径。';

const specialDayRules = suyaoDataTables.specialDays.map(({ mansions, ...produce }) => ({
  when: ({ weekday, mansion }: { weekday: number; mansion: number }) => mansions[weekday] === mansion,
  produce,
}));

export { gregorianToJdn } from './shared/julian-day';

type Input = z.infer<typeof suyaoInput>;
type PersonInput = Input['person1'];
type Source = Pick<Input, 'person1' | 'person2' | 'targetDate' | 'options' | 'prompt'>;
const dateString = ({ year, month, day }: Pick<PersonInput, 'year' | 'month' | 'day'>) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const lunarTableWarningPrefix = '农历查表口径（当前历表）';
function lunarTableWarning(label: string, date: Pick<PersonInput, 'year' | 'month' | 'day'>) {
  const warning = lunarDateDiscrepancy(date);
  return warning ? `${lunarTableWarningPrefix}｜${label} ${dateString(date)}：${warning}` : undefined;
}

function calculateSuyaoTiming(target: NonNullable<Input['targetDate']>, natalIndex: number, leapMonthPolicy: SuyaoLeapMonthPolicy, yearOxMergeRule: SuyaoOxMergeRule = 'dou') {
  validateCivilDate(target);
  const { lunarYear, rawMonth, effectiveMonth, lunarDayNum: lunarDay, lunarMansion } = getLunarDayMansion(target, leapMonthPolicy);
  const { bounds, key } = suyaoMonthRule(rawMonth, lunarDay, leapMonthPolicy);
  const month = calculateSuyaoMonthFlow(lunarYear, rawMonth, natalIndex, effectiveMonth, bounds);
  const isRyohan = Boolean(month.ryohan && lunarDay >= month.ryohan.startLunarDay && lunarDay <= month.ryohan.endLunarDay);
  return {
    referenceDate: { year: target.year, month: target.month, day: target.day },
    leapMonthPolicy, monthKey: key,
    year: { ...calculateSuyaoYearFlow(lunarYear, natalIndex, yearOxMergeRule), oxMergeRule: yearOxMergeRule },
    month,
    day: {
      lunarDay, mansion: { ...lunarMansion }, isRyohan,
      relation: evaluateSanKuWithRyohan(lunarMansion.index27 - natalIndex, isRyohan),
    },
  };
}

function calculateSingle(
  person: PersonInput,
  fallbackName: string,
  leapMonthPolicy: SuyaoLeapMonthPolicy,
  oxMergeRule: SuyaoOxMergeRule,
) {
  const hour = person.hour ?? 12;
  const minute = person.minute ?? 0;
  const second = person.second ?? 0;
  const name = person.name?.trim() || fallbackName;

  const clock = resolveBirthClock({
    year: person.year,
    month: person.month,
    day: person.day,
    hour,
    minute,
    second,
    timezone: person.timezone ?? (person.timeZoneId ? undefined : 8),
    timeZoneId: person.timeZoneId,
  });

  // 查表、值日与七曜按出生地的民用日期，恒星月亮按真实出生瞬时。
  const calendarDate = person;
  const { lunarYear, rawMonth, effectiveMonth, lunarDayNum, isLeapMonth, lunarIdx27, lunarMansion } = getLunarDayMansion(calendarDate, leapMonthPolicy);

  const moonNak = siderealMoonAt(clock.utcTimestamp);
  const siderealIdx27 = moonNak.index27;
  const siderealMeta = SUYAO_27_MANSIONS[siderealIdx27];
  const moonSiderealLon = moonNak.longitude;

  const dualCaliberMatch = lunarIdx27 === siderealIdx27;
  const ringDiff = ((siderealIdx27 - lunarIdx27 + 13 + 27) % 27) - 13;
  const ringDiffDesc = ringDiff > 0 ? `进${ringDiff}宿` : `退${Math.abs(ringDiff)}宿`;
  const mismatchReason = dualCaliberMatch
    ? null
    : `农历查表宿为【${lunarMansion.fullName}】，天文恒星月亮真宿为【${siderealMeta.fullName}】（相差${Math.abs(ringDiff)}宿，真宿较查表${ringDiffDesc}）。原因：《宿曜经》农历查表法按恒星月与朔望月均值历表以农历月日定宿（遇置闰、大小月及初一跳宿产生累计偏移），加之古宿度与现代 Lahiri 恒星黄道岁差基准及月球椭圆轨道速度差，${Math.abs(ringDiff) > 4 ? '按二十七宿环的最短距离计差' : '实际可差 1–4 宿'}（本例相差 ${Math.abs(ringDiff)} 宿）。`;

  const { weekday, dutyMansion } = dutyAt(calendarDate, oxMergeRule);
  const specialDayTags = matchRules({ weekday: weekday.index, mansion: lunarIdx27 }, specialDayRules)
    .map(({ label, natalAdvice }) => label + natalAdvice);

  const data = {
    name,
    solarDate: dateString(calendarDate),
    clockProvided: person.hour !== undefined,
    utcDateTime: clock.utcDateTime,
    lunarDate: {
      year: lunarYear,
      rawMonth,
      effectiveMonth,
      day: lunarDayNum,
      isLeapMonth,
      leapMonthPolicy,
    },
    lunarMansion: { ...lunarMansion },
    siderealMansion: {
      ...siderealMeta,
      moonSiderealLon,
      pada: moonNak.pada,
    },
    dualCaliberMatch,
    mismatchReason,
    weekday, dutyMansion: { ...dutyMansion, oxMergeRule },
    specialDayTags,
  };
  return { data, calendarDate, mansions28: calculateNatalMansions28(calendarDate, clock.utcTimestamp) };
}

const suyaoNatalFacts = new Map<string, ReturnType<typeof calculateSingle>>();

function readSuyaoNatal(...args: Parameters<typeof calculateSingle>) {
  const key = JSON.stringify([getEmbeddedEphemerisEpoch(), ...args]);
  return cloneJsonValue(remember(suyaoNatalFacts, key, 32, () => cloneJsonValue(calculateSingle(...args))));
}

function calculateTargetDayInfo(
  targetDate: NonNullable<Input['targetDate']>,
  person1: { name: string; lunarIdx27: number; siderealIdx27: number },
  person2: { name: string; lunarIdx27: number; siderealIdx27: number } | null,
  oxMergeRule: SuyaoOxMergeRule,
  leapMonthPolicy: SuyaoLeapMonthPolicy,
) {
  validateCivilDate(targetDate);
  const { lunarIdx27, lunarMansion } = getLunarDayMansion(targetDate, leapMonthPolicy);
  const { weekday, dutyMansion } = dutyAt(targetDate, oxMergeRule);
  const specialDayTags = matchRules({ weekday: weekday.index, mansion: lunarIdx27 }, specialDayRules)
    .map(({ label }) => label);
  const p1DutyLabel = '当日28宿演禽值日';
  const p1CalLabel = '当日27宿历表日宿';

  return {
    date: dateString(targetDate),
    weekday,
    lunarMansion: { ...lunarMansion },
    dutyMansion,
    specialDayTags,
    relationToLunarNatal: computeSanjiuRelation(person1.lunarIdx27, dutyMansion.mergedIndex27, `${person1.name}(农历宿)`, p1DutyLabel),
    relationToSiderealNatal: computeSanjiuRelation(person1.siderealIdx27, dutyMansion.mergedIndex27, `${person1.name}(恒星宿)`, p1DutyLabel),
    calendarRelationToLunarNatal: computeSanjiuRelation(person1.lunarIdx27, lunarIdx27, `${person1.name}(农历宿)`, p1CalLabel),
    ...(person2 ? {
      partner: {
        relationToLunarNatal: computeSanjiuRelation(person2.lunarIdx27, dutyMansion.mergedIndex27, `${person2.name}(农历宿)`, p1DutyLabel),
        relationToSiderealNatal: computeSanjiuRelation(person2.siderealIdx27, dutyMansion.mergedIndex27, `${person2.name}(恒星宿)`, p1DutyLabel),
        calendarRelationToLunarNatal: computeSanjiuRelation(person2.lunarIdx27, lunarIdx27, `${person2.name}(农历宿)`, p1CalLabel),
      },
    } : {}),
  };
}

export async function calculateSuyaoData(source: Source, defaultDate: Date | string = nowWholeSecondIso()) {
  const referenceDate = source.targetDate ?? civilDateAtReference(defaultDate, source.person1, 8);
  const input = {
    person1: source.person1,
    ...(source.person2 ? { person2: source.person2 } : {}),
    ...(source.targetDate ? { targetDate: source.targetDate } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const leapMonthPolicy: SuyaoLeapMonthPolicy = input.options?.leapMonthPolicy ?? 'base_month';
  const oxMergeRule: SuyaoOxMergeRule = input.options?.oxMergeRule ?? 'nv';

  const first = readSuyaoNatal(input.person1, input.person2 ? '甲方' : '命主', leapMonthPolicy, oxMergeRule);
  const second = input.person2
    ? readSuyaoNatal(input.person2, '乙方', leapMonthPolicy, oxMergeRule)
    : null;
  const person1 = first.data;
  const person2 = second?.data ?? null;

  let synastry = null;
  if (person2) {
    const relate = (key: 'lunarMansion' | 'siderealMansion') =>
      computeSanjiuRelation(person1[key].index27, person2[key].index27, person1.name, person2.name);
    const lunarRelation = relate('lunarMansion'), siderealRelation = relate('siderealMansion');
    const relationTypeMatch = lunarRelation.relationType === siderealRelation.relationType &&
      lunarRelation.distance === siderealRelation.distance && lunarRelation.aSeesB === siderealRelation.aSeesB;
    synastry = { lunarRelation, siderealRelation, relationTypeMatch };
  }

  const targetDay = input.targetDate
    ? calculateTargetDayInfo(
        input.targetDate,
        { name: person1.name, lunarIdx27: person1.lunarMansion.index27, siderealIdx27: person1.siderealMansion.index27 },
        person2 ? { name: person2.name, lunarIdx27: person2.lunarMansion.index27, siderealIdx27: person2.siderealMansion.index27 } : null,
        oxMergeRule,
        leapMonthPolicy,
      )
    : null;

  const timing = {
    // 省略 options.oxMergeRule 时保留既定双默认：值日归女（nv），值年归斗（dou）。
    ...calculateSuyaoTiming(referenceDate, person1.lunarMansion.index27, leapMonthPolicy, input.options?.oxMergeRule),
    sidereal: calculateSuyaoSiderealDayEvidence(referenceDate, input.person1, person1, person2),
  };
  const natal28 = first.mansions28;
  const partner28 = second?.mansions28 ?? null;
  const mansions28 = {
    person1: natal28,
    person2: partner28,
    targetDuty: calculateDutyMansion28(referenceDate),
    pair: partner28 ? calculateMansion28Pair(natal28.duty, partner28.duty) : null,
  };

  const limitations = [
    copy.lunarTableNote,
    ryohanLimitation,
    ...(person1.clockProvided ? [] : [copy.withoutBirthClock]),
    ...(person2 && !person2.clockProvided ? [copy.withoutPartnerClock] : []),
    ...[
      lunarTableWarning(second ? '甲方出生日期' : '出生日期', first.calendarDate),
      second && lunarTableWarning('乙方出生日期', second.calendarDate),
      lunarTableWarning(input.targetDate ? '目标日期' : '参考日期', referenceDate),
    ].filter((warning): warning is string => typeof warning === 'string'),
  ];

  return {
    input,
    mode: person2 ? ('synastry' as const) : ('single' as const),
    person1,
    person2,
    synastry,
    targetDay,
    timing,
    mansions28,
    siderealTimeNotice: '恒星真宿：' + forecastClockNote,
    limitations,
  };
}

export type SuyaoData = Awaited<ReturnType<typeof calculateSuyaoData>>;

export function buildSuyaoPromptMeta(data: SuyaoData): PromptMeta {
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: Boolean(data.targetDay || data.input.targetDate),
  };
}

export async function suyao(input: Input, now?: string, presentation: 'standalone' | 'embedded' = 'standalone') {
  const ref = now ?? input.currentTime;
  const data = await calculateSuyaoData(input, ref);
  const estimate = !data.person1.clockProvided || data.person2?.clockProvided === false ? '（正午示例）' : '';
  const lines = data.synastry
    ? [
        `农历：${data.person1.lunarMansion.fullName} × ${data.person2!.lunarMansion.fullName} → ${data.synastry.lunarRelation.distance ?? ''}${data.synastry.lunarRelation.relationType}`,
        `恒星${estimate}：${data.person1.siderealMansion.fullName} × ${data.person2!.siderealMansion.fullName} → ${data.synastry.siderealRelation.distance ?? ''}${data.synastry.siderealRelation.relationType}`,
      ]
    : [
        `农历本命宿：${data.person1.lunarMansion.fullName}（${data.person1.lunarMansion.category7}）`,
        `恒星真宿${estimate}：${data.person1.siderealMansion.fullName}（Pada ${data.person1.siderealMansion.pada}）· ${data.person1.weekday.yaoName}`,
      ];
  return {
    data,
    summary: {
      title: data.mode === 'synastry' ? '宿曜双人关系' : '宿曜本命盘',
      lines: [...lines, ...data.limitations.filter((line) => line.startsWith(lunarTableWarningPrefix))],
    },
    prompt: renderSuyaoData(data, input.question, input.prompt, presentation),
    promptMeta: buildSuyaoPromptMeta(data),
  };
}

export async function promptForSavedSuyao(
  data: unknown,
  source: Source,
  question: string,
  options?: Input['prompt'],
  savedCurrentTime?: string,
) {
  const expected = await calculateSuyaoData(source, savedSnapshotClock(savedCurrentTime));
  assertSavedSnapshotMatch(data, expected, '宿曜盘面与保存的出生资料不一致。', 1e-9);
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return { ...renderSuyaoData(expected, question, options ?? fallback), promptMeta: buildSuyaoPromptMeta(expected) };
}
