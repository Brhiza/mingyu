import copy from './suyao/suyao-interpretation.json';
import suyaoDataTables from './suyao/suyao-tables.json';
import { matchRules } from './shared/declarative';
import { gregorianToJdn } from './shared/julian-day';
import { timestampToJulianDay } from './astronomy/ephemeris';
import { normalizeDegrees, normalizeLongitude } from './astronomy/circle-math';
import { nakshatraAt } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { civilDateAtReference, parseIsoTimestamp, validateCivilDate } from './shared/civil-time';
import { SolarDay } from 'tyme4ts';
import type { z } from 'zod';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { suyaoInput } from '../schemas/index';
import { lunarDateDiscrepancy, resolveBirthClock } from './birth-time';
import { TWENTY_EIGHT_STARS } from './ganzhi-foundation';
import {
  calculateDutyMansion28,
  calculateMansion28Pair,
  calculateNatalMansions28,
} from './suyao/mansions28';
import { formatSuyaoClassics, renderSuyaoData } from './suyao/prompt';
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
  sanjiuDistance,
  sanjiuRole,
  stepRelations,
} from './suyao/ryohan';

export {
  LUNAR_MONTH_MANSION_IDX,
  ROKUGAI_MAP,
  RYOHAN_LUNAR_MONTH_RULES,
  SANJIU_POLARITY_LABELS,
  calculateSuyaoMonthFlow,
  calculateSuyaoYearFlow,
  evaluateSanKuWithRyohan,
  formatSuyaoClassics,
  getSuyaoYearMansion,
  isRyohanDay,
  merge28To27Index,
  renderSuyaoData,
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
  category7: '和善' | '安重' | '急速' | '轻燥' | '刚柔' | '毒害' | '猛恶';
  imageMetaphor: string;
  nakshatraIndex: number;
  nakshatraSanskrit: string;
}

export const SUYAO_27_MANSIONS: readonly SuyaoMansionInfo[] = suyaoDataTables.SUYAO_27_MANSIONS as readonly SuyaoMansionInfo[];

export const CHINESE_28_MANSIONS: readonly string[] = TWENTY_EIGHT_STARS;

export const LUNAR_MONTH_DAY1_INDEX27: Record<number, number> = Object.fromEntries(
  LUNAR_MONTH_MANSION_IDX.map((index, monthIndex) => [monthIndex + 1, index]),
);

const ryohanLimitation = '凌犯期固定表采用现代光晴堂（Koseido）历法，以农历月和朔日七曜查表。《宿曜经》所述的行星留位观测属另一口径。';

const SEVEN_YAO_BY_WEEKDAY = suyaoDataTables.SEVEN_YAO_BY_WEEKDAY;

const specialDayRules = suyaoDataTables.specialDays.map(({ mansions, ...produce }) => ({
  when: ({ weekday, mansion }: { weekday: number; mansion: number }) => mansions[weekday] === mansion,
  produce,
}));

const RELATION_NOTES: Record<SuyaoRelationType, string> = suyaoDataTables.RELATION_NOTES as Record<SuyaoRelationType, string>;

export { gregorianToJdn } from './shared/julian-day';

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
  const dayBounds: readonly [number, number] | undefined = rawMonth < 0 && leapMonthPolicy === 'split_15'
    ? (lunarDay >= 16 ? [16, 30] : [1, 15])
    : undefined;
  const month = calculateSuyaoMonthFlow(lunarYear, rawMonth, natalIndex, effectiveMonth, dayBounds);
  const isRyohan = Boolean(month.ryohan && lunarDay >= month.ryohan.startLunarDay && lunarDay <= month.ryohan.endLunarDay);
  return {
    referenceDate: { year: target.year, month: target.month, day: target.day },
    year: { ...calculateSuyaoYearFlow(lunarYear, natalIndex, yearOxMergeRule), oxMergeRule: yearOxMergeRule },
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

  const timing = calculateSuyaoTiming(referenceDate, person1.lunarMansion.index27, leapMonthPolicy, input.options?.oxMergeRule);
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
  const parsedTime = savedCurrentTime ? parseIsoTimestamp(savedCurrentTime) : Number.NaN;
  const defaultDate = Number.isFinite(parsedTime) ? savedCurrentTime : undefined;
  const expected = await calculateSuyaoData(source, defaultDate);
  assertSavedSnapshotMatch(data, expected, '宿曜盘面与保存的出生资料不一致。', 1e-9);
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return { ...renderSuyaoData(expected, question, options ?? fallback), promptMeta: buildSuyaoPromptMeta(expected) };
}
