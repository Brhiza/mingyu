import copy from './suyao/suyao-interpretation.json';
import suyaoDataTables from './suyao/suyao-tables.json';
import { formatSections, matchRules } from './shared/declarative';
import suyaoData from './classics/data/suyao.json';
import { gregorianToJdn } from './shared/julian-day';
import { timestampToJulianDay } from './astronomy/ephemeris';
import { normalizeDegrees, normalizeLongitude, shortestArcDegrees } from './astronomy/circle-math';
import { nakshatraAt } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { civilDateAtReference, validateCivilDate } from './shared/civil-time';
import { LunarMonth, SolarDay } from 'tyme4ts';
import type { z } from 'zod';
import { sameJsonValue } from '../core/json-value';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { suyaoInput } from '../schemas/index';
import { lunarDateDiscrepancy, resolveBirthClock } from './birth-time';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics/index';
import { buildMethodSituationDigest } from './situation-digest';
import { TWENTY_EIGHT_STARS } from './ganzhi-foundation';
import {
  calculateDutyMansion28,
  calculateMansion28Pair,
  calculateNatalMansions28,
  type TraditionalMansion,
} from './suyao/mansions28';

const SUYAO_CLASSICS = suyaoData as readonly ClassicExcerpt[];

export function formatSuyaoClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(SUYAO_CLASSICS, '典籍片段', copy.classics)
    : '';
}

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
  category7: '和善' | '安重' | '急速' | '轻燥' | '刚柔' | '毒害' | '猛恶';
  imageMetaphor: string;
  nakshatraIndex: number;
  nakshatraSanskrit: string;
}

export const SUYAO_27_MANSIONS: readonly SuyaoMansionInfo[] = suyaoDataTables.SUYAO_27_MANSIONS as readonly SuyaoMansionInfo[];

export const CHINESE_28_MANSIONS: readonly string[] = TWENTY_EIGHT_STARS;

export const LUNAR_MONTH_MANSION_IDX = [11, 13, 15, 17, 19, 21, 24, 0, 2, 4, 7, 9] as const;
export const LUNAR_MONTH_DAY1_INDEX27: Record<number, number> = Object.fromEntries(
  LUNAR_MONTH_MANSION_IDX.map((index, monthIndex) => [monthIndex + 1, index]),
);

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

function ryohanInterval(lunarMonth: number, firstDayWeekday: number) {
  return RYOHAN_LUNAR_MONTH_RULES[lunarMonth - 1]?.rules.find((rule) => rule.firstDayWeekday === firstDayWeekday);
}

export function isRyohanDay(lunarMonth: number, lunarDay: number, firstDayWeekday: number): boolean {
  const rule = ryohanInterval(lunarMonth, firstDayWeekday);
  return Boolean(rule && lunarDay >= rule.startLunarDay && lunarDay <= rule.endLunarDay);
}

const SEVEN_YAO_BY_WEEKDAY = suyaoDataTables.SEVEN_YAO_BY_WEEKDAY;

const specialDayRules = suyaoDataTables.specialDays.map(({ mansions, ...produce }) => ({
  when: ({ weekday, mansion }: { weekday: number; mansion: number }) => mansions[weekday] === mansion,
  produce,
}));

const stepRoles = suyaoDataTables.sanjiuRoles as readonly SanjiuRole[];
const stepRelations = suyaoDataTables.sanjiuRelations as readonly SuyaoRelationType[];
const sanjiuRole = (step: number) => step === 9 ? '业' : step === 18 ? '胎' : stepRoles[step % 9];

const RELATION_NOTES: Record<SuyaoRelationType, string> = suyaoDataTables.RELATION_NOTES as Record<SuyaoRelationType, string>;

const SUYAO_SCHOOL_LABELS: Record<'lunar' | 'sidereal' | 'synastry', { label: string; task: string; basis: string }> = suyaoDataTables.SUYAO_SCHOOL_LABELS as Record<'lunar' | 'sidereal' | 'synastry', { label: string; task: string; basis: string }>;

export { gregorianToJdn } from './shared/julian-day';

export function merge28To27Index(index28: number, oxMergeRule: SuyaoOxMergeRule): number {
  const idx = ((index28 % 28) + 28) % 28;
  if (idx < 8) return idx;
  if (idx === 8) return oxMergeRule === 'dou' ? 7 : 8;
  return idx - 1;
}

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

function sanjiuDistance(step: number) {
  const stepDistance = normalizeDegrees(step, 27);
  const minDistance = shortestArcDegrees(stepDistance, 0, 27);
  const sanjiuCircle = (Math.floor(stepDistance / 9) + 1) as 1 | 2 | 3;
  const distance: SuyaoDistance = minDistance === 0 || minDistance === 9 ? null
    : minDistance <= 4 ? '近距离' : minDistance <= 8 ? '中距离' : '远距离';
  return { stepDistance, minDistance, sanjiuCircle, distance };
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

type Input = z.infer<typeof suyaoInput>;
type PersonInput = Input['person1'];
type Source = Pick<Input, 'person1' | 'person2' | 'targetDate' | 'options' | 'prompt'>;
const dateString = ({ year, month, day }: Pick<PersonInput, 'year' | 'month' | 'day'>) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const lunarTableWarningPrefix = '农历查表口径（当前历表）';
function lunarTableWarning(label: string, date: Pick<PersonInput, 'year' | 'month' | 'day'>) {
  const warning = lunarDateDiscrepancy(date);
  return warning ? `${lunarTableWarningPrefix}｜${label} ${dateString(date)}：${warning}` : undefined;
}

export const SANJIU_POLARITY_LABELS = suyaoDataTables.SANJIU_POLARITY_LABELS;
type Polarity = keyof typeof SANJIU_POLARITY_LABELS;
type NormalPolarity = Exclude<Polarity, 'extreme_inauspicious'>;
const normalPolarityByRole = copy.normalPolarityByRole as Record<SanjiuRole, NormalPolarity>;
const reversedPolarity = copy.reversedPolarity as Record<NormalPolarity, NormalPolarity>;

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
  return SUYAO_27_MANSIONS[merge28To27Index(index + 7, oxMergeRule)];
}

export function calculateSuyaoYearFlow(lunarYear: number, natalIndex: number, oxMergeRule: SuyaoOxMergeRule = 'dou') {
  const mansion = getSuyaoYearMansion(lunarYear, oxMergeRule);
  // 光晴堂旋转宿曜盘，以流年宿为命，顺数至本命宿。
  return { lunarYear, mansion, relation: evaluateSanKuWithRyohan(natalIndex - mansion.index27, false) };
}

export function calculateSuyaoMonthFlow(lunarYear: number, signedLunarMonth: number, natalIndex: number, effectiveMonth = Math.abs(signedLunarMonth)) {
  const month = LunarMonth.fromYm(lunarYear, signedLunarMonth);
  const rawLunarMonth = Math.abs(signedLunarMonth);
  const lunarMonth = effectiveMonth;
  const isLeapMonth = signedLunarMonth < 0;
  const mansion = SUYAO_27_MANSIONS[LUNAR_MONTH_MANSION_IDX[lunarMonth - 1]];
  // 拆分后的后半月采用下一常月的朔日规则，凌犯结束仍以实际闰月天数为限。
  const ruleMonth = isLeapMonth ? month.next(lunarMonth === rawLunarMonth ? -1 : 1) : month;
  const ruleWeekday = ruleMonth.getFirstDay().getWeek().getIndex();
  const firstDayWeekday = month.getFirstDay().getWeek().getIndex();
  const rule = ryohanInterval(lunarMonth, ruleWeekday);
  const ryohan = rule ? {
    startLunarDay: rule.startLunarDay,
    endLunarDay: Math.min(rule.endLunarDay, month.getDayCount()),
  } : null;
  return {
    lunarYear, lunarMonth, ...(lunarMonth !== rawLunarMonth ? { rawLunarMonth } : {}),
    isLeapMonth, mansion, firstDayWeekday, ruleWeekday, ryohan,
    relation: evaluateSanKuWithRyohan(mansion.index27 - natalIndex, false),
  };
}

function calculateSuyaoTiming(target: NonNullable<Input['targetDate']>, natalIndex: number, leapMonthPolicy: SuyaoLeapMonthPolicy, oxMergeRule: SuyaoOxMergeRule) {
  validateCivilDate(target);
  const { lunarYear, rawMonth, effectiveMonth, lunarDayNum: lunarDay, lunarMansion } = getLunarDayMansion(target, leapMonthPolicy);
  const month = calculateSuyaoMonthFlow(lunarYear, rawMonth, natalIndex, effectiveMonth);
  const isRyohan = Boolean(month.ryohan && lunarDay >= month.ryohan.startLunarDay && lunarDay <= month.ryohan.endLunarDay);
  return {
    referenceDate: { year: target.year, month: target.month, day: target.day },
    year: calculateSuyaoYearFlow(lunarYear, natalIndex, oxMergeRule),
    month,
    day: {
      lunarDay, mansion: lunarMansion, isRyohan,
      relation: evaluateSanKuWithRyohan(lunarMansion.index27 - natalIndex, isRyohan),
    },
  };
}

function getLunarDayMansion(date: { year: number; month: number; day: number }, leapMonthPolicy: SuyaoLeapMonthPolicy) {
  const lunarDayObj = SolarDay.fromYmd(date.year, date.month, date.day).getLunarDay();
  const rawMonth = lunarDayObj.getMonth();
  const lunarDayNum = lunarDayObj.getDay();
  const isLeapMonth = rawMonth < 0;
  let effectiveMonth = Math.abs(rawMonth);
  if (isLeapMonth && leapMonthPolicy === 'split_15' && lunarDayNum >= 16) {
    effectiveMonth = effectiveMonth === 12 ? 1 : effectiveMonth + 1;
  }

  const day1Idx27 = LUNAR_MONTH_DAY1_INDEX27[effectiveMonth];
  const lunarIdx27 = (day1Idx27 + lunarDayNum - 1) % 27;
  const lunarMansion = SUYAO_27_MANSIONS[lunarIdx27];

  return { lunarYear: lunarDayObj.getYear(), rawMonth, effectiveMonth, lunarDayNum, isLeapMonth, lunarIdx27, lunarMansion };
}

function dutyAt(date: { year: number; month: number; day: number }, oxMergeRule: SuyaoOxMergeRule) {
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
  const { rawMonth, effectiveMonth, lunarDayNum, isLeapMonth, lunarIdx27, lunarMansion } = getLunarDayMansion(calendarDate, leapMonthPolicy);

  const engine = embeddedEphemeris;
  const jdUt = timestampToJulianDay(clock.utcTimestamp);
  const moonNak = nakshatraAt(engine, jdUt, 'moon', 'sidereal:lahiri');
  const nakIdx = ((moonNak.index % 27) + 27) % 27;
  const siderealIdx27 = (nakIdx + 14) % 27;
  const siderealMeta = SUYAO_27_MANSIONS[siderealIdx27];
  const moonSiderealLon = Number(normalizeLongitude(engine.longitude('moon', jdUt, { zodiac: 'sidereal:lahiri' })).toFixed(4));

  const dualCaliberMatch = lunarIdx27 === siderealIdx27;
  const mismatchReason = dualCaliberMatch
    ? null
    : `农历查表宿为【${lunarMansion.fullName}】，天文恒星月亮真宿为【${siderealMeta.fullName}】（差${
        (siderealIdx27 - lunarIdx27 + 27) % 27
      }宿）。原因：《宿曜经》农历查表法按近点月均值推算，而真实月球运动存在中心差与农历置闰偏移。`;

  const { weekday, dutyMansion } = dutyAt(calendarDate, oxMergeRule);
  const specialDayTags = matchRules({ weekday: weekday.index, mansion: lunarIdx27 }, specialDayRules)
    .map(({ label, natalAdvice }) => label + natalAdvice);

  const data = {
    name,
    solarDate: dateString(calendarDate),
    clockProvided: person.hour !== undefined,
    utcDateTime: clock.utcDateTime,
    lunarDate: {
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

function calculateTargetDayInfo(
  targetDate: NonNullable<Input['targetDate']>,
  natalLunarIdx27: number,
  natalSiderealIdx27: number,
  oxMergeRule: SuyaoOxMergeRule,
  leapMonthPolicy: SuyaoLeapMonthPolicy,
) {
  validateCivilDate(targetDate);
  const { lunarIdx27, lunarMansion } = getLunarDayMansion(targetDate, leapMonthPolicy);
  const { weekday, dutyMansion } = dutyAt(targetDate, oxMergeRule);
  const specialDayTags = matchRules({ weekday: weekday.index, mansion: lunarIdx27 }, specialDayRules)
    .map(({ label }) => label);

  return {
    date: dateString(targetDate),
    weekday,
    lunarMansion: { ...lunarMansion },
    dutyMansion,
    specialDayTags,
    relationToLunarNatal: computeSanjiuRelation(natalLunarIdx27, dutyMansion.mergedIndex27, '本命(农历)', '当日值日'),
    relationToSiderealNatal: computeSanjiuRelation(natalSiderealIdx27, dutyMansion.mergedIndex27, '本命(恒星)', '当日值日'),
  };
}

export async function calculateSuyaoData(source: Source, defaultDate: Date | string = new Date()) {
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

  const first = calculateSingle(input.person1, input.person2 ? '甲方' : '命主', leapMonthPolicy, oxMergeRule);
  const second = input.person2
    ? calculateSingle(input.person2, '乙方', leapMonthPolicy, oxMergeRule)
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
        person1.lunarMansion.index27,
        person1.siderealMansion.index27,
        oxMergeRule,
        leapMonthPolicy,
      )
    : null;

  const timing = calculateSuyaoTiming(referenceDate, person1.lunarMansion.index27, leapMonthPolicy, oxMergeRule);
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
    limitations,
  };
}

type Data = Awaited<ReturnType<typeof calculateSuyaoData>>;

const LUNAR_MONTH_NAMES = suyaoDataTables.LUNAR_MONTH_NAMES;

export function renderSuyaoData(data: Data, question: string, options?: Input['prompt']) {
  const formatSingle = (p: Data['person1']) =>
    [
      `- **${p.name}**：公历 ${p.solarDate}｜农历${p.lunarDate.isLeapMonth ? '闰' : ''}${Math.abs(p.lunarDate.rawMonth)}月${p.lunarDate.day}日${p.lunarDate.effectiveMonth !== Math.abs(p.lunarDate.rawMonth) ? `｜宿曜按${LUNAR_MONTH_NAMES[p.lunarDate.effectiveMonth - 1]}月起例` : ''}`,
      `  - 农历查表宿（《宿曜经》卷下正月室起）：**${p.lunarMansion.fullName}**（${p.lunarMansion.quadrant} · ${p.lunarMansion.category7} · 象${p.lunarMansion.imageMetaphor}）`,
      `  - 天文恒星月亮真宿（Lahiri）：**${p.siderealMansion.fullName}**（${p.siderealMansion.nakshatraSanskrit} Pada ${p.siderealMansion.pada}，黄经 ${p.siderealMansion.moonSiderealLon}°）`,
      `  - 本命七曜与出生值日：${p.weekday.yaoName}（${p.weekday.planetZh}）｜二十八宿值日「${p.dutyMansion.name28}」（归并27宿：${p.dutyMansion.mergedName27}）｜月望起例日宿「${p.lunarMansion.fullName}」${p.specialDayTags.length ? `｜${p.specialDayTags.join('、')}` : ''}`,
      p.mismatchReason ? `  - 双口径差异：${p.mismatchReason}` : '  - 双口径一致：农历查表宿与天文月亮真宿重合。',
    ].join('\n');

  const synastryBlock = data.synastry
    ? [
        `【三九秘法双口径星宿关系】`,
        `- **口径一（农历查表宿，东亚宿曜主流）**：${data.synastry.lunarRelation.directionSummary}（步距 d=${data.synastry.lunarRelation.stepDistance}，最短距 m=${data.synastry.lunarRelation.minDistance}，第${data.synastry.lunarRelation.sanjiuCircle}九圈）`,
        `  - 关系基调：${data.synastry.lunarRelation.classicalNote}`,
        `- **口径二（天文恒星月亮真宿）**：${data.synastry.siderealRelation.directionSummary}（步距 d=${data.synastry.siderealRelation.stepDistance}，最短距 m=${data.synastry.siderealRelation.minDistance}，第${data.synastry.siderealRelation.sanjiuCircle}九圈）`,
        data.synastry.relationTypeMatch
          ? copy.matchingRelations
          : copy.differentRelations,
      ].join('\n')
    : '';

  const targetDayBlock = data.targetDay
    ? [
        `【目标日值日宿与流日关系（${data.targetDay.date}）】`,
        `- 当日七曜与值日：${data.targetDay.weekday.yaoName}（${data.targetDay.weekday.planetZh}）｜值日「${data.targetDay.dutyMansion.name28}」（归并27宿：${data.targetDay.dutyMansion.mergedName27}）｜月望起例日宿「${data.targetDay.lunarMansion.fullName}」${data.targetDay.specialDayTags.length ? `｜${data.targetDay.specialDayTags.join('、')}` : ''}`,
        `- 对农历本命宿：${data.targetDay.relationToLunarNatal.directionSummary}`,
        `- 对恒星本命宿：${data.targetDay.relationToSiderealNatal.directionSummary}`,
      ].join('\n')
    : '';

  const describeRelation = (relation: Data['timing']['day']['relation']) =>
    `${relation.relation} · ${relation.distanceTier ?? '—'} · ${SANJIU_POLARITY_LABELS[relation.polarity]}`;
  const timingBlock = data.timing
    ? (() => {
        const { year, month, day, referenceDate } = data.timing;
        return [
          '【《宿曜经》二十七宿（含凌犯/流年流月）】',
          `- 农历 ${year.lunarYear} 年值${year.mansion.fullName}，流年三九为${describeRelation(year.relation)}。`,
          `- ${month.isLeapMonth ? '闰' : ''}${month.lunarMonth}月值${month.mansion.fullName}，流月三九为${describeRelation(month.relation)}。`,
          `- ${referenceDate.year}年${referenceDate.month}月${referenceDate.day}日历表日宿为${day.mansion.fullName}，${describeRelation(day.relation)}。`,
          month.ryohan
            ? `- 本月凌犯为农历 ${month.ryohan.startLunarDay} 至 ${month.ryohan.endLunarDay} 日。参考日${day.isRyohan ? '处于凌犯' : '在凌犯期之外'}。`
            : '- 本月朔日查表无凌犯期间。',
          day.relation.isReversed ? `- 凌犯判定：常规${SANJIU_POLARITY_LABELS[day.relation.normalPolarity]}，当日${SANJIU_POLARITY_LABELS[day.relation.polarity]}${day.relation.rokugai ? `，六害${day.relation.rokugai}，${day.relation.note}` : ''}。` : '',
        ].filter(Boolean).join('\n');
      })()
    : '';
  const { mansions28 } = data;
  const fmtMansion = (mansion: TraditionalMansion) =>
    `${mansion.fullName}｜${mansion.quadrant}｜${mansion.yaoName}（${mansion.planet}）｜禽${mansion.animal}属${mansion.animalElement}｜${mansion.luck} · ${mansion.dateSelectionImage}`;
  const fmtNatal = (person: Data['person1'], natal: Data['mansions28']['person1']) => {
    const { sun, moon } = natal.astronomical;
    return [
      `- ${person.name}出生值日：${fmtMansion(natal.duty)}`,
      `- ${person.name}天文宿位${person.clockProvided ? '' : '（当地正午估算）'}：太阳${sun.mansion.fullName}入宿 ${sun.degreeInMansion.toFixed(2)}°，月亮${moon.mansion.fullName}入宿 ${moon.degreeInMansion.toFixed(2)}°。`,
    ];
  };
  const traditionalBlock = mansions28 && data.timing
    ? [
        '【中国传统二十八星宿（演禽全宿）】',
        '按黄历列出生与目标日值日宿。天文宿位按地心黄经和当日距星区间定位。',
        ...fmtNatal(data.person1, mansions28.person1),
        ...(data.person2 && mansions28.person2 ? fmtNatal(data.person2, mansions28.person2) : []),
        `- ${data.timing.referenceDate.year}年${data.timing.referenceDate.month}月${data.timing.referenceDate.day}日值日：${fmtMansion(mansions28.targetDuty)}`,
        mansions28.pair ? `- 出生值日双人演禽：${mansions28.pair.summary}。禽五行依《四翼附编》，七曜取日火、月水参与生扶判定。` : '',
      ].filter(Boolean).join('\n')
    : '';

  const schoolSection = formatSchoolGuidance(options?.schools, SUYAO_SCHOOL_LABELS, copy.school);
  const digestLines = buildMethodSituationDigest('suyao', data, question);

  const text = formatSections([
    { lines: [`【宿曜占星（《宿曜经》二十七宿）】\n模式：${data.mode === 'synastry' ? '双人星宿关系合参' : '单人本命宿曜'}。`] },
    { title: '局势要点', lines: digestLines },
    { title: '本命宿曜基础盘', lines: [formatSingle(data.person1), data.person2 && formatSingle(data.person2)] },
    ...[synastryBlock, targetDayBlock, timingBlock, traditionalBlock, schoolSection, formatSuyaoClassics(options?.includeClassics)]
      .map((block) => ({ lines: [block] })),
    { title: '任务', lines: [data.mode === 'synastry' ? copy.synastryTask : copy.natalTask] },
    { title: '限制', lines: data.limitations },
    { lines: [`【问题】\n${question}`] },
  ]);

  return { text };
}

export async function suyao(input: Input, now?: string) {
  const ref = now ?? input.currentTime;
  const data = await calculateSuyaoData(input, ref);
  const lines = data.synastry
    ? [
        `农历：${data.person1.lunarMansion.fullName} × ${data.person2!.lunarMansion.fullName} → ${data.synastry.lunarRelation.distance ?? ''}${data.synastry.lunarRelation.relationType}`,
        `恒星：${data.person1.siderealMansion.fullName} × ${data.person2!.siderealMansion.fullName} → ${data.synastry.siderealRelation.distance ?? ''}${data.synastry.siderealRelation.relationType}`,
      ]
    : [
        `农历本命宿：${data.person1.lunarMansion.fullName}（${data.person1.lunarMansion.category7}）`,
        `恒星真宿：${data.person1.siderealMansion.fullName}（Pada ${data.person1.siderealMansion.pada}）· ${data.person1.weekday.yaoName}`,
      ];
  return {
    data,
    summary: {
      title: data.mode === 'synastry' ? '宿曜双人关系' : '宿曜本命盘',
      lines: [...lines, ...data.limitations.filter((line) => line.startsWith(lunarTableWarningPrefix))],
    },
    prompt: renderSuyaoData(data, input.question, input.prompt),
  };
}

export async function promptForSavedSuyao(
  data: unknown,
  source: Source,
  question: string,
  options?: Input['prompt'],
  savedCurrentTime?: string,
) {
  const parsedTime = savedCurrentTime ? Date.parse(savedCurrentTime) : Number.NaN;
  const defaultDate = Number.isFinite(parsedTime) ? savedCurrentTime : undefined;
  const expected = await calculateSuyaoData(source, defaultDate);
  if (!sameJsonValue(data, expected, 1e-9)) {
    throw new Error('宿曜盘面与保存的出生资料不一致。');
  }
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderSuyaoData(expected, question, options ?? fallback);
}
