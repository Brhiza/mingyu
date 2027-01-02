import { nowWholeSecondIso } from '../core/whole-second-iso';
import { analogOf, antipodeOf, guideOf, mayaResonance, wavespellIndex } from './maya/resonance';
import { mayaEvidence } from './maya-school-evidence';
import { isLeapDay, leapBirthHalf, mayaShichenText } from './maya/birth-time';
import { promptInlineValue } from '../prompt/prompt-question';
import { cloneJsonValue } from './shared/clone';
import { remember } from './fortune/cache';
import reference from './data/maya-reference.json';
import { civilDateAtReference } from './shared/civil-time';
import { daysInGregorianMonth } from './shared/fixed-offset-time';
import { gregorianToJdn, jdnToUtcMidnight } from './shared/julian-day';
import type { z } from 'zod';
import { assertSavedSnapshotMatch, savedSnapshotClock } from '../core/snapshot-verify';
import { inputError } from '../core/domain-error-base';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { mayaInput } from '../schemas/index';
import { digestMaya } from './situation-digest/maya';
import type { DigestRecord } from './situation-digest/types';
import { buildMayaTopicFocusBlock } from './maya/topic-focus';

import { bulletList, formatSections, kvLine, matchRules, fillTemplate, mod } from './shared/declarative';

export type SealColor = 'red' | 'white' | 'blue' | 'yellow';
type Named = { nameZh: string; nameEn: string };
type Themes = { actionZh: string; powerZh: string; essenceZh: string; keywords: string[] };
export interface SolarSealInfo extends Named, Themes {
  id: number;
  shortZh: string;
  mayaName: string;
  color: SealColor;
  colorZh: string;
  colorEn: string;
  direction: 'east' | 'north' | 'west' | 'south';
  directionZh: string;
}
export interface GalacticToneInfo extends Named, Themes { id: number }
export interface ThirteenMoonInfo extends Named { moon: number; totemZh: string; questionZh: string }
type KinInterval = { startKin: number; endKin: number };
export interface CastleInfo extends Named, KinInterval {
  id: number;
  color: SealColor | 'green';
  courtZh: string;
  themeZh: string;
}
export interface KinNode {
  kin: number;
  tone: GalacticToneInfo;
  seal: SolarSealInfo;
  fullName: string;
  fullNameAlt: string;
  fullNameEn: string;
}
export interface WavespellInfo extends Named, KinInterval { index: number; day: number; seal: SolarSealInfo }
export interface DreamspellOracle extends Record<'destiny' | 'guide' | 'analog' | 'antipode' | 'occult', KinNode> {}
export interface ThirteenMoonDate extends Record<'moon' | 'moonDay' | 'week', number | null> {
  dreamspellYearStart: string;
  yearBearerKin: number;
  yearBearerName: string;
  specialDay: 'none' | keyof typeof reference.specialDays;
  isDayOutOfTime: boolean;
  isLeapDay: boolean;
  moonInfo: ThirteenMoonInfo | null;
  weekColor: SealColor | null;
  labelZh: string;
}

type Input = z.infer<typeof mayaInput>;
type Source = Pick<Input, 'person1' | 'person2' | 'targetDate' | 'prompt'>;
type CivilDate = NonNullable<Input['targetDate']>;
export const MAYA_SCHOOL_LABELS = reference.MAYA_SCHOOL_LABELS;
export const GAP_KIN_LIST: readonly number[] = reference.GAP_KIN_LIST;
export const SOLAR_SEALS: readonly SolarSealInfo[] = reference.SOLAR_SEALS as SolarSealInfo[];
export const GALACTIC_TONES: readonly GalacticToneInfo[] = reference.GALACTIC_TONES;
export const THIRTEEN_MOONS: readonly ThirteenMoonInfo[] = reference.THIRTEEN_MOONS;
export const CASTLES: readonly CastleInfo[] = reference.CASTLES as CastleInfo[];
export const GAP_KIN_SET = new Set<number>(GAP_KIN_LIST);
export const PERSONAL_CASTLES = reference.PERSONAL_CASTLES as readonly { color: SealColor; label: string; theme: string }[];

const yearStart = ({ year, month, day }: CivilDate) => year - (month < 7 || (month === 7 && day < 26) ? 1 : 0);
const dateKey = ({ year, month, day }: CivilDate) => year * 10_000 + month * 100 + day;

function validateYmd({ year, month, day }: CivilDate) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw inputError(`公历日期须为整数：${year}-${month}-${day}`, 'birth');
  }
  const maxDay = daysInGregorianMonth(year, month);
  if (month < 1 || month > 12 || day < 1 || day > maxDay) throw inputError(`公历日期不存在：${year}-${month}-${day}`, 'birth');
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const noLeapDayNumber = (date: CivilDate) =>
  date.year * 365 + reference.CUMULATIVE_NO_LEAP_DAYS[date.month - 1] + (isLeapDay(date) ? 28 : date.day);

const anchor = noLeapDayNumber({ year: 1987, month: 7, day: 26 });
const kinForDate = (date: CivilDate) => mod(33 + (noLeapDayNumber(date) - anchor), 260) + 1;

/** GMT 584283 纪元以线性日数 0 计算，对应 4 Ahau 8 Kumk’u。 */
export const MAYA_GMT_CORRELATION = 584283;
const HAAB_MONTHS = [
  'Pop', 'Wo’', 'Sip', 'Sotz’', 'Sek', 'Xul', 'Yaxk’in', 'Mol', 'Ch’en', 'Yax',
  'Sak’', 'Keh', 'Mak', 'K’ank’in', 'Muwan', 'Pax', 'K’ayab', 'Kumk’u', 'Wayeb',
] as const;
export const CALENDAR_ROUND_DAYS = 18_980; // lcm(260, 365)

/** 古典哈布历每月从 0 起数，最后的 Wayeb 只有五天。与现代 13 月亮历分开推进。 */
function classicalCalendarRound(days: number, tzolkin: KinNode) {
  const index = mod(days + 17 * 20 + 8, 365);
  const monthIndex = Math.floor(index / 20);
  const month = HAAB_MONTHS[monthIndex];
  const day = index % 20;
  const nextJdn = MAYA_GMT_CORRELATION + days + CALENDAR_ROUND_DAYS;
  return {
    haab: { monthIndex, month, day, dayOfYear: index + 1, isWayeb: monthIndex === 18 },
    calendarRound: {
      label: `${tzolkin.tone.id} ${tzolkin.seal.mayaName} ${day} ${month}`,
      cycleDays: CALENDAR_ROUND_DAYS,
      nextDate: new Date(jdnToUtcMidnight(nextJdn)).toISOString().split('T')[0],
    },
  };
}

/** 计算公历日期在古典长历法（GMT 584283）下的长纪历与古典卓尔金（不跳过闰日）。 */
export function calculateClassicalLongCount(date: CivilDate) {
  const formattedDate = validateYmd(date);
  const jdn = gregorianToJdn(date.year, date.month, date.day);
  const daysSinceCreation = jdn - MAYA_GMT_CORRELATION;
  const baktun = Math.floor(daysSinceCreation / 144_000);
  const remAfterBaktun = mod(daysSinceCreation, 144_000);
  const katun = Math.floor(remAfterBaktun / 7_200);
  const remAfterKatun = remAfterBaktun % 7_200;
  const tun = Math.floor(remAfterKatun / 360);
  const remAfterTun = remAfterKatun % 360;
  const winal = Math.floor(remAfterTun / 20);
  const kinUnit = remAfterTun % 20;
  const tzolkinTone = mod(3 + daysSinceCreation, 13) + 1;
  const tzolkinSeal = mod(19 + daysSinceCreation, 20) + 1;
  const tzolkin = buildKinNode(kinFromToneAndSeal(tzolkinTone, tzolkinSeal));
  return {
    date: formattedDate,
    jdn,
    gmtCorrelation: MAYA_GMT_CORRELATION,
    daysSinceCreation,
    longCount: [baktun, katun, tun, winal, kinUnit] as const,
    longCountText: `${baktun}.${katun}.${tun}.${winal}.${kinUnit}`,
    tzolkin,
    ...classicalCalendarRound(daysSinceCreation, tzolkin),
  };
}

export function kinFromToneAndSeal(toneId: number, sealId: number): number {
  return (40 * mod(toneId - 1, 13) + 221 * mod(sealId - 1, 20)) % 260 + 1;
}

export function buildKinNode(kin: number): KinNode {
  const normalized = mod(kin - 1, 260) + 1;
  const tone = structuredClone(GALACTIC_TONES[(normalized - 1) % 13]), seal = structuredClone(SOLAR_SEALS[(normalized - 1) % 20]);
  return {
    kin: normalized, tone, seal,
    fullName: `${tone.nameZh}${seal.nameZh}`, fullNameAlt: `${seal.colorZh}${tone.nameZh}${seal.shortZh}`,
    fullNameEn: `${seal.colorEn} ${tone.nameEn} ${seal.nameEn.split(' ').slice(1).join(' ')}`,
  };
}

function oracleFor(destiny: KinNode): DreamspellOracle {
  const { seal, tone } = destiny;
  const at = (id: number) => buildKinNode(kinFromToneAndSeal(tone.id, id));
  return { destiny, guide: at(guideOf(destiny)), analog: at(analogOf(seal.id)), antipode: at(antipodeOf(seal.id)), occult: buildKinNode(261 - destiny.kin) };
}

function thirteenMoonDate(date: CivilDate): ThirteenMoonDate {
  const year = yearStart(date), start = { year, month: 7, day: 26 };
  const bearer = buildKinNode(kinForDate(start));
  const leap = isLeapDay(date), dayOut = date.month === 7 && date.day === 25;
  const specialDay = leap ? 'hunab_ku_0' : dayOut ? 'day_out_of_time' : 'none';
  const elapsed = noLeapDayNumber(date) - noLeapDayNumber(start);
  const moon = Math.floor(elapsed / 28) + 1, moonDay = elapsed % 28 + 1, week = Math.floor((moonDay - 1) / 7) + 1;
  const moonInfo = THIRTEEN_MOONS[moon - 1];
  return {
    dreamspellYearStart: `${year}-07-26`, yearBearerKin: bearer.kin, yearBearerName: bearer.fullName,
    specialDay, isDayOutOfTime: dayOut, isLeapDay: leap,
    ...(specialDay === 'none' ? {
      moon, moonInfo, moonDay, week, weekColor: reference.weekColors[week - 1] as SealColor,
      labelZh: `${moonInfo.nameZh} 第 ${moonDay} 天（第 ${week} 周）`,
    } : { moon: null, moonInfo: null, moonDay: null, week: null, weekColor: null, labelZh: reference.specialDays[specialDay] }),
  };
}

export function personalYearKinAtAge(natalKin: number, age: number): KinNode {
  return buildKinNode(natalKin + age * 105);
}

function kinDate(birth: CivilDate, fromNoon: boolean): CivilDate {
  if (!isLeapDay(birth)) return birth;
  return fromNoon ? { year: birth.year, month: 3, day: 1 } : { year: birth.year, month: 2, day: 28 };
}

export function calculatePersonalMayaYear(birth: CivilDate, natalKin: number, target: CivilDate) {
  if (dateKey(target) < dateKey(birth)) return { status: 'before_birth' as const };
  const isHunabKuBirth = isLeapDay(birth);
  const fromNoon = isHunabKuBirth && natalKin === kinForDate(kinDate(birth, true));
  const { month, day } = kinDate(birth, fromNoon);
  const anniversary = { year: target.year, month, day };
  if (target.year > birth.year && dateKey(target) < dateKey(anniversary)) anniversary.year--;
  const age = anniversary.year - birth.year, cycleIndex = mod(age, 52), castleIndex = Math.floor(cycleIndex / 13);
  // 闰日午前/正午起决定往后的换年日期；第一个周期必须从实际生日开始。
  const anchorDate = age === 0 ? { year: birth.year, month: birth.month, day: birth.day } : anniversary;
  const castle = PERSONAL_CASTLES[castleIndex], node = personalYearKinAtAge(natalKin, age);
  const wavespellStartKin = wavespellIndex(node.kin) * 13 + 1;
  return {
    status: 'active' as const, anchorYear: anchorDate.year, anchorDate, isHunabKuBirth, node,
    ...(isHunabKuBirth ? { leapAnniversary: { month, day } } : {}),
    personalYearKin: node.kin, wavespellStartKin, wavespellSeal: buildKinNode(wavespellStartKin).seal, oracle: oracleFor(node),
    cycle: {
      age, cycleIndex, castleNumber: castleIndex + 1, castleColor: castle.color, castleName: castle.label, castleTheme: castle.theme,
      yearInWavespell13: cycleIndex % 13 + 1, personalYearTone: node.tone.id, isGalacticReturnYear: age > 0 && cycleIndex === 0,
    },
  };
}

export function calculateDailyMayaTransit(natalKin: number, targetDate: CivilDate) {
  const date = validateYmd(targetDate);
  const { year, month, day } = targetDate;
  const dayNode = buildKinNode(kinForDate(targetDate)), compositeNode = buildKinNode(natalKin + dayNode.kin);
  const { isLeapDay: isHunabKuDay, yearBearerKin, yearBearerName } = thirteenMoonDate(targetDate);
  return {
    targetDate: { year, month, day }, date, natalKin, dayNode, dayKin: dayNode.kin, compositeNode, compositeKin: compositeNode.kin,
    isHunabKuDay, yearBearerStartYear: yearStart(targetDate), yearBearerKin, yearBearerName,
  };
}

function natalKin(person: Source['person1']) {
  const before = kinForDate(kinDate(person, false));
  if (!isLeapDay(person)) return { kin: before };
  const after = kinForDate(kinDate(person, true));
  const half = leapBirthHalf(person);
  if (half) return { kin: half === 'before-noon' ? before : after, half };
  return { kin: before, natalKinCandidates: [
    { timeOfDay: 'before-noon' as const, kin: before }, { timeOfDay: 'from-noon' as const, kin: after },
  ] };
}

type KinCandidate = { kin: number; timeOfDay?: 'before-noon' | 'from-noon' };
function compositeWith(first: KinNode, partner: Source['person1'], firstCandidates?: KinCandidate[]) {
  const partnerDate = validateYmd(partner);
  const { kin: partnerKin, natalKinCandidates: partnerNatalKinCandidates } = natalKin(partner);
  const candidates = firstCandidates || partnerNatalKinCandidates
    ? (firstCandidates ?? [{ kin: first.kin }]).flatMap(a =>
        (partnerNatalKinCandidates ?? [{ kin: partnerKin }]).map((b: KinCandidate) => {
          const pair = combineMayaKin(buildKinNode(a.kin), buildKinNode(b.kin));
          return { person1: a, person2: b, kin: pair.compositeKin, fullName: pair.compositeNode.fullName,
            relationshipHints: pair.relationshipHints };
        }))
    : undefined;
  const second = buildKinNode(partnerKin);
  return {
    partnerDate, partnerName: partner.name?.trim() || '乙方', partnerKin, partnerFullName: second.fullName,
    ...(partnerNatalKinCandidates ? { partnerNatalKinCandidates } : {}),
    ...(candidates ? { candidates } : {}),
    ...combineMayaKin(first, second),
  };
}

function combineMayaKin(first: KinNode, second: KinNode) {
  const composite = buildKinNode(first.kin + second.kin);
  const compositeOracle = oracleFor(composite);
  const cWaveIdx = wavespellIndex(composite.kin) + 1;
  const cWaveSeal = SOLAR_SEALS[((cWaveIdx - 1) * 13) % 20]!;
  const compositeWavespell = `${cWaveSeal.nameZh}波符`;
  const copy = reference.relationHints;
  const relationshipHints = matchRules({ first, second }, [
    { when: ({ first, second }) => first.kin === second.kin, produce: copy.same },
    { when: ({ first, second }) => first.tone.id === second.tone.id, produce: fillTemplate(copy.tone, { tone: first.tone.nameZh }) },
    { when: ({ first, second }) => first.tone.id + second.tone.id === 14, produce: `调性和 14（${first.tone.nameZh}×${second.tone.nameZh}磁性对偶互补）` },
    { when: ({ first, second }) => wavespellIndex(first.kin) === wavespellIndex(second.kin), produce: '同属一条波符主旋律共鸣' },
    { when: ({ first, second }) => first.seal.id === analogOf(second.seal.id), produce: copy.analog },
    { when: ({ first, second }) => first.seal.id === antipodeOf(second.seal.id), produce: copy.antipode },
    { when: ({ first, second }) => first.kin + second.kin === 261, produce: copy.occult },
    { when: ({ first, second }) => second.seal.id === guideOf(first) || first.seal.id === guideOf(second), produce: copy.guide },
    { when: () => GAP_KIN_SET.has(composite.kin), produce: fillTemplate(copy.gap, { kin: composite.kin }) },
  ]);
  if (!relationshipHints.length) relationshipHints.push(`合盘共鸣主题为「${composite.fullName}」（Kin ${composite.kin}）`);
  return {
    compositeKin: composite.kin, compositeNode: composite, compositeOracle, compositeWavespell, relationshipHints,
  };
}

export function formatMayaPairCandidate(pair: NonNullable<NonNullable<MayaData['composite']>['candidates']>[number]) {
  const who = (candidate: KinCandidate) =>
    `${candidate.timeOfDay === 'before-noon' ? '午前' : candidate.timeOfDay === 'from-noon' ? '正午起' : ''} Kin ${candidate.kin}`;
  return `甲${who(pair.person1)} × 乙${who(pair.person2)} → 合盘 Kin ${pair.kin} ${pair.fullName}，${pair.relationshipHints.join('；')}`;
}

const candidateNote = (copy: string, candidates: readonly { kin: number }[], index?: number) => fillTemplate(copy, {
  clock: index === undefined ? '出生时刻未知' : mayaShichenText(index) + '跨正午',
  before: candidates[0].kin, after: candidates[1].kin,
});
const joinKin = ({ kin, fullName }: KinNode) => `${kin} ${fullName}`;

const MAYA_CELL_ACTIONS = ['输入', '储存', '转化', '输出', '矩阵'] as const;

function calculateMayaNatalFacts(person1: Source['person1'], person2?: Source['person2']) {
  const inputDate = validateYmd(person1);
  const { kin, half, natalKinCandidates } = natalKin(person1);
  const clock = person1.shichenIndex === undefined ? '当地出生钟点' : mayaShichenText(person1.shichenIndex);
  const { seal, tone, ...destiny } = buildKinNode(kin);
  const index = wavespellIndex(kin) + 1, startKin = (index - 1) * 13 + 1;
  const waveSeal = structuredClone(SOLAR_SEALS[(startKin - 1) % 20]);
  const wavespell: WavespellInfo = {
    index, startKin, endKin: startKin + 12, seal: waveSeal, day: tone.id,
    nameZh: `${waveSeal.nameZh}波符`, nameEn: `${waveSeal.nameEn} Wavespell`,
  };
  const oracle = oracleFor({ ...destiny, seal, tone }), guidance = oracle.guide.seal;
  const composite = person2 ? compositeWith(oracle.destiny, person2, natalKinCandidates) : undefined;
  const leap = isLeapDay(person1), isGap = GAP_KIN_SET.has(kin);
  const cellAction = MAYA_CELL_ACTIONS[Math.floor((seal.id - 1) / 4)] ?? '输入与转化';
  return {
    head: {
      mode: composite ? 'synastry' as const : 'single' as const, person1Name: person1.name?.trim() || '命主',
      inputDate, ...destiny, seal, tone, ...(natalKinCandidates ? { natalKinCandidates } : {}),
      isGap, isMysticColumn: kin >= 121 && kin <= 140, isLeapDay: leap,
      hunabKuNote: !leap ? null : natalKinCandidates
        ? candidateNote(reference.unknownBirth, natalKinCandidates, person1.shichenIndex)
        : `0.0 Hunab Ku 闰日，按${clock}取${half === 'before-noon' ? '二月二十八日' : '三月一日'}的本命印记 Kin ${kin}。`,
      wavespell, oracle, thirteenMoon: thirteenMoonDate(person1), castle: CASTLES[Math.floor((kin - 1) / 52)],
      earthFamilyZh: reference.earthFamilies[(seal.id - 1) % 5], composite,
    },
    classicalLongCount: calculateClassicalLongCount(person1),
    affirmationZh: fillTemplate(reference.affirmation, {
      sealAction: seal.actionZh, toneAction: tone.actionZh, toneEssence: tone.essenceZh, sealEssence: seal.essenceZh,
      tone: tone.nameZh, tonePower: tone.powerZh, sealPower: seal.powerZh, cellAction,
      guide: guidance.id === seal.id ? '我被我双倍的自身力量所指引。' : `我被「${guidance.powerZh}」（${guidance.nameZh}）的力量所指引。`,
      gap: isGap ? ' 我是星系激活门（GAP），请进入我。' : '',
    }),
  };
}

const mayaNatalFacts = new Map<string, ReturnType<typeof calculateMayaNatalFacts>>();

export function calculateMayaData(source: Source, defaultDate: Date | string = nowWholeSecondIso()) {
  const { person1, person2, targetDate, prompt } = source;
  const input = { person1, ...(person2 ? { person2 } : {}), ...(targetDate ? { targetDate } : {}), ...(prompt ? { prompt } : {}) };
  const { head, classicalLongCount, affirmationZh } = cloneJsonValue(remember(
    mayaNatalFacts, JSON.stringify([person1, person2]), 32, () => cloneJsonValue(calculateMayaNatalFacts(person1, person2)),
  ));
  const { kin, natalKinCandidates } = head;
  const target = targetDate ?? civilDateAtReference(defaultDate, person1);
  return {
    input,
    ...head,
    personalYear: calculatePersonalMayaYear(person1, kin, target),
    ...(natalKinCandidates ? { personalYearCandidates: natalKinCandidates.map(({ timeOfDay, kin }) => ({
      timeOfDay, personalYear: calculatePersonalMayaYear(person1, kin, target),
    })) } : {}),
    dailyTransit: calculateDailyMayaTransit(kin, target),
    classicalLongCount,
    targetClassicalLongCount: calculateClassicalLongCount(target),
    affirmationZh,
    limitations: [...reference.limitations],
  };
}

export type MayaData = ReturnType<typeof calculateMayaData>;
const oracleLabels = Object.entries(reference.oracleLabels) as [keyof DreamspellOracle, string][];
const annualLabels = Object.entries(reference.oracleAnnualLabels) as [keyof DreamspellOracle, string][];

function mayaSyncNote(natal: Pick<KinNode, 'kin' | 'seal' | 'tone'>, other: KinNode, label: string): string {
  const matches = mayaResonance(natal, other);
  return `${label}与本命：${matches.length ? matches.join('、') : '常规跨能量共时'}`;
}

/** 只合成参考日所属流年，不把浏览中的其他年龄配给该日。 */
export function mayaReferenceResonance(
  annual: Extract<MayaData['personalYear'], { status: 'active' }>,
  daily: MayaData['dailyTransit'],
) {
  return buildKinNode(annual.node.kin + daily.dayKin);
}

/** 展示当前参考日的合成印记。候选流年按各自的替代生日换年。 */
export function mayaCycleComparison(data: Pick<MayaData, 'natalKinCandidates' | 'personalYearCandidates' | 'personalYear' | 'dailyTransit'>) {
  const day = data.dailyTransit;
  if (!day?.dayNode) return [];
  const annualDaily = (annual?: MayaData['personalYear']) => annual?.status === 'active' && annual.node
    ? `流年与流日共振 Kin ${joinKin(mayaReferenceResonance(annual, day))}` : '';
  if (!data.natalKinCandidates) return [annualDaily(data.personalYear)].filter(Boolean);
  return data.natalKinCandidates.map(({ kin, timeOfDay }) => {
    const annual = data.personalYearCandidates?.find(item => item.timeOfDay === timeOfDay)?.personalYear;
    const label = timeOfDay === 'before-noon' ? '午前' : '正午起';
    return [
      `${label}本命 Kin ${kin} 与流日合成 Kin ${joinKin(buildKinNode(kin + day.dayKin))}`,
      annual?.status === 'active' && annual.node ? `流年 Kin ${joinKin(annual.node)}` : '',
      annualDaily(annual), mayaSyncNote(buildKinNode(kin), day.dayNode, '流日印记'),
    ].filter(Boolean).join('，');
  });
}

function addNoLeapDays(date: CivilDate, delta: number): CivilDate {
  let cursor = { year: date.year, month: date.month, day: isLeapDay(date) ? 28 : date.day };
  let rem = Math.max(0, Math.floor(delta));
  while (rem > 0) {
    const dim = cursor.month === 2 ? 28 : daysInGregorianMonth(cursor.year, cursor.month);
    const leftInMonth = dim - cursor.day;
    if (rem <= leftInMonth) {
      cursor = { ...cursor, day: cursor.day + rem };
      break;
    }
    rem -= leftInMonth + 1;
    cursor = cursor.month === 12
      ? { year: cursor.year + 1, month: 1, day: 1 }
      : { year: cursor.year, month: cursor.month + 1, day: 1 };
  }
  return cursor;
}

function fmtCivilYmd(d: CivilDate) {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

export function renderMayaPrompt(data: MayaData, question: string, options?: Input['prompt']) {
  const { seal, tone, wavespell, castle, thirteenMoon, oracle, composite, dailyTransit: transit, personalYear: annual } = data;
  const school = formatSchoolGuidance(options?.schools, MAYA_SCHOOL_LABELS, { heading: '解读流派', basisLabel: '历法依据' });
  const formatAnnual = (year: MayaData['personalYear'], natal: Pick<KinNode, 'kin' | 'seal' | 'tone'>) => year.status === 'active'
    ? `${fillTemplate(reference.annual, {
      ...year.anchorDate, castleName: year.cycle.castleName, castleTheme: year.cycle.castleTheme,
      yearInWavespell13: year.cycle.yearInWavespell13, kin: year.personalYearKin, fullName: year.node.fullName,
      leap: year.leapAnniversary ? `（二月二十九日出生，次年起按${year.leapAnniversary.month === 3 ? '三月一日' : '二月二十八日'}换年）` : '',
      returnYear: year.cycle.isGalacticReturnYear ? '，银河回归年' : '', wavespell: year.wavespellSeal.nameZh,
      oracle: annualLabels.map(([key, label]) => `${label} ${joinKin(year.oracle[key])}`).join('｜'),
    })}\n${mayaSyncNote(natal, year.node, '流年主印记')}`
    : '目标日期早于出生日期，个人流年尚未开始。';
  const annualLines = annual.status === 'active' && data.personalYearCandidates
    ? data.personalYearCandidates.map(({ timeOfDay, personalYear }) => {
        const kin = data.natalKinCandidates?.find((candidate) => candidate.timeOfDay === timeOfDay)?.kin ?? data.kin;
        return `${timeOfDay === 'before-noon' ? '午前' : '正午起'}候选\n${formatAnnual(personalYear, kin === data.kin ? data : buildKinNode(kin))}`;
      })
    : [formatAnnual(annual, data)];
  const partnerClock = data.input.person2?.shichenIndex;
  const partnerNote = composite?.partnerNatalKinCandidates
    ? candidateNote(reference.unknownPartner, composite.partnerNatalKinCandidates, partnerClock)
    : partnerClock === undefined ? '' : `（${mayaShichenText(partnerClock)}）`;
  const partnerResonanceExtra = composite
    ? (() => {
        const partnerNode = buildKinNode(composite.partnerKin);
        const extras: string[] = [];
        if (data.seal.id === partnerNode.seal.id) extras.push(`同图腾(${data.seal.nameZh})`);
        else if (data.seal.color === partnerNode.seal.color) extras.push(`同${data.seal.colorZh}色系`);
        const p1Fam = reference.earthFamilies[(data.seal.id - 1) % 5];
        const p2Fam = reference.earthFamilies[(partnerNode.seal.id - 1) % 5];
        if (p1Fam === p2Fam) extras.push(`同地球家族(${p1Fam.replace(/（[A-Za-z][^）]*）/g, '')})`);
        const c1 = Math.floor((data.kin - 1) / 52);
        const c2 = Math.floor((partnerNode.kin - 1) / 52);
        if (c1 === c2) extras.push(`同城堡(${CASTLES[c1]!.nameZh})`);
        return extras;
      })()
    : [];
  const partnerCycleLines = composite && data.input.person2
    ? (() => {
        const p2 = data.input.person2;
        const p1Candidates = annual.status === 'active' && data.personalYearCandidates?.length
          ? data.personalYearCandidates.map(({ timeOfDay, personalYear }) => ({
              label: timeOfDay === 'before-noon' ? '午前' : '正午起',
              personalYear,
            }))
          : [{ label: '', personalYear: annual }];
        const p2Candidates = composite.partnerNatalKinCandidates?.length
          ? composite.partnerNatalKinCandidates.map(({ timeOfDay, kin }) => ({
              label: timeOfDay === 'before-noon' ? '午前' : '正午起',
              kin,
            }))
          : [{ label: '', kin: composite.partnerKin }];
        const yParts = p2Candidates.map((c2) => {
          const p2Year = calculatePersonalMayaYear(p2, c2.kin, transit.targetDate);
          const prefix = c2.label ? `乙方${c2.label}流年` : '乙方流年';
          if (p2Year.status !== 'active') return `${prefix}：目标日期早于乙方出生日期，个人流年尚未开始。`;
          const resonances = p1Candidates.flatMap((c1) => {
            if (c1.personalYear.status !== 'active') return [];
            const pairLabel = c1.label && c2.label
              ? `甲${c1.label}×乙${c2.label}`
              : c1.label ? `甲${c1.label}` : c2.label ? `乙${c2.label}×甲` : '双方';
            return [`${pairLabel}流年共鸣：${mayaResonance(c1.personalYear.node, p2Year.node).join('、') || '常规跨能量共时'}`];
          });
          return `${prefix}：Kin ${joinKin(p2Year.node)}（${p2Year.cycle.castleName}第${p2Year.cycle.yearInWavespell13}/13年·${p2Year.wavespellSeal.nameZh}波符）`
            + (resonances.length ? `；${resonances.join('；')}` : '');
        });
        const dParts = p2Candidates.map((c2) => {
          const p2Day = calculateDailyMayaTransit(c2.kin, transit.targetDate);
          const prefix = c2.label ? `乙方${c2.label}流日合成` : '乙方流日合成';
          return `${prefix}：Kin ${joinKin(p2Day.compositeNode)}（${mayaSyncNote(buildKinNode(c2.kin), p2Day.dayNode, '流日(乙方)')}）`;
        });
        return [yParts.join('\n'), dParts.join('\n')];
      })()
    : [];
  const wavespellRemain = 13 - data.tone.id;
  const castleRemain = 52 - ((data.kin - 1) % 52) - 1;
  const cycleRemainLine = `波符/城堡余日（参考日基准）：当日 Kin ${transit.dayKin} 距本波符结束余 ${13 - transit.dayNode.tone.id} 天（换波符 ${fmtCivilYmd(addNoLeapDays(transit.targetDate, 13 - transit.dayNode.tone.id + 1))}）、距本城堡结束余 ${52 - ((transit.dayKin - 1) % 52) - 1} 天（换城堡 ${fmtCivilYmd(addNoLeapDays(transit.targetDate, 52 - ((transit.dayKin - 1) % 52)))}）${data.kin === transit.dayKin ? '' : `；本命出生波符余 ${wavespellRemain} 天/城堡余 ${castleRemain} 天`}（跳过 0.0 闰日）。`;
  const transitText = transit
    ? `${fillTemplate(reference.transit, {
      date: transit.date, leap: transit.isHunabKuDay ? '（闰日沿用二月二十八日印记）' : '',
      dayKin: transit.dayKin, dayName: transit.dayNode.fullName, compositeKin: transit.compositeKin, compositeName: transit.compositeNode.fullName,
      yearBearerStartYear: transit.yearBearerStartYear, yearBearerKin: transit.yearBearerKin, yearBearerName: transit.yearBearerName,
    })}`
    : '';
  return { text: formatSections([
    { title: '玛雅 13 月亮卓尔金历', lines: [`${promptInlineValue(data.person1Name)} · 公历 ${data.inputDate}${data.isLeapDay ? '（0.0 闰日）' : ''}`] },
    ...(composite?.candidates ? [{ title: '闰日合盘候选', lines: [
      '未确定正午前后者默认展示午前候选，以下各组均须保留。局势、专轴及合盘神谕仅对应展示组合。',
      ...composite.candidates.map(formatMayaPairCandidate),
    ] }] : []),
    ...(data.natalKinCandidates ? [{ title: '闰日本命候选', lines: [
      '未确定正午前后，主印记、局势与专轴暂按午前候选展开，不据此排除正午起候选。',
      ...data.natalKinCandidates.map(({ timeOfDay, kin }) => {
        const candidate = oracleFor(buildKinNode(kin));
        return (timeOfDay === 'before-noon' ? '午前' : '正午起') + `：主印记 Kin ${joinKin(candidate.destiny)}｜` +
          oracleLabels.map(([key, label]) => `${label} Kin ${joinKin(candidate[key])}`).join('｜');
      }),
    ] }] : []),
    { title: '局势要点', lines: digestMaya(data as unknown as DigestRecord) },
    { lines: [buildMayaTopicFocusBlock(data, question)] },
    { title: '主印记与 13 月亮定位', lines: [fillTemplate(reference.natal, {
      kin: data.kin, fullName: data.fullName, fullNameAlt: data.fullNameAlt, fullNameEn: data.fullNameEn,
      candidate: data.natalKinCandidates ? '午前候选 ' : '',
      sealId: seal.id, seal: seal.nameZh, mayaName: seal.mayaName, directionZh: seal.directionZh, sealWords: seal.keywords.join('、'),
      toneId: tone.id, tone: tone.nameZh, toneEn: tone.nameEn, toneWords: tone.keywords.join('、'),
      gap: data.isGap ? '★ 星系激活门（GAP/黑Kin）' : '常规 Kin', mystic: data.isMysticColumn ? ' ｜ 中央神秘脊柱' : '',
      wavespell: wavespell.nameZh, startKin: wavespell.startKin, endKin: wavespell.endKin, day: wavespell.day,
      castle: castle.nameZh, courtZh: castle.courtZh, themeZh: castle.themeZh, earthFamilyZh: data.earthFamilyZh.replace(/（[A-Za-z][^）]*）/g, ''),
      labelZh: thirteenMoon.labelZh, yearBearerKin: thirteenMoon.yearBearerKin, yearBearerName: thirteenMoon.yearBearerName,
    }), data.hunabKuNote ? '- 闰日说明：' + data.hunabKuNote : ''] },
    { title: '古典长历(GMT584283)', lines: [
      `出生 ${data.classicalLongCount.longCountText}(Kin ${data.classicalLongCount.tzolkin.kin})；参考 ${data.targetClassicalLongCount.longCountText}(Kin ${data.targetClassicalLongCount.tzolkin.kin})`,
    ] },
    { title: '古典历轮', lines: [
      `历轮（卓尔金与哈布历）· 出生 ${data.classicalLongCount.calendarRound.label}，参考日 ${data.targetClassicalLongCount.calendarRound.label}。出生历轮日每 18,980 日重现，下次为 ${data.classicalLongCount.calendarRound.nextDate}，公历闰日照常计入。`,
    ] },
    { title: '五方神谕（Oracle）', lines: bulletList([
      ...oracleLabels.map(([key, label]) => kvLine(label, `Kin ${joinKin(oracle[key])}`)),
      kvLine('共时祈祷词', data.affirmationZh),
    ]) },
    { title: '双人合盘 Kin', lines: composite ? bulletList([
      `${promptInlineValue(composite.partnerName)}（${composite.partnerDate}）：Kin ${composite.partnerKin} ${composite.partnerFullName}${partnerNote}`,
      kvLine('合盘印记', `Kin ${joinKin(composite.compositeNode)}（${composite.compositeWavespell} 第${composite.compositeNode.tone.id}天）`),
      kvLine('合盘神谕', `支持 Kin ${joinKin(composite.compositeOracle.analog)}｜挑战 Kin ${joinKin(composite.compositeOracle.antipode)}｜指引 Kin ${joinKin(composite.compositeOracle.guide)}｜隐藏推动 Kin ${joinKin(composite.compositeOracle.occult)}`),
      kvLine('合盘关系特征', [...composite.relationshipHints, ...partnerResonanceExtra].join('；')),
    ]) : [] },
    { title: '个人流年与五十二年四城堡', lines: [...annualLines, ...partnerCycleLines.slice(0, 1)] },
    { title: '每日过境合盘', lines: [
      data.natalKinCandidates
        ? `默认按午前候选展开，另列两种流日合成${composite?.partnerNatalKinCandidates ? '（乙方亦列午前与正午起候选）' : ''}。`
        : composite?.partnerNatalKinCandidates ? '乙方闰日未定正午前后，流日合成同时列出午前与正午起候选。' : '',
      transitText,
      data.natalKinCandidates ? '' : mayaSyncNote(data, transit.dayNode, '流日印记'),
      annual.status === 'active' && !data.natalKinCandidates ? mayaSyncNote(annual.node, transit.dayNode, '流年×流日') : '',
      ...partnerCycleLines.slice(1),
      cycleRemainLine,
      ...mayaCycleComparison(data),
    ] },
    { lines: [mayaEvidence(data, options?.schools, {
      natal: (kin) => kin === data.kin ? data.oracle : oracleFor(buildKinNode(kin)),
      longCount: calculateClassicalLongCount,
    }), school] },
    { lines: [`【问题】\n${question}`] },
  ]) };
}

export async function maya(input: Input, now?: string) {
  const data = calculateMayaData(input, now ?? input.currentTime);
  const { composite, natalKinCandidates: candidates, thirteenMoon, wavespell } = data;
  const natal = candidates ? `闰日本命候选 Kin ${candidates[0].kin}／Kin ${candidates[1].kin}`
    : `Kin ${data.kin} · ${data.fullName}（${wavespell.nameZh} 第${wavespell.day}天）`;
  return {
    data,
    summary: {
      title: composite ? '玛雅合盘 Kin' : '玛雅卓尔金 Kin',
      lines: [natal, composite?.candidates
        ? `合盘候选：${[...new Set(composite.candidates.map(c => 'Kin ' + c.kin))].join('／')}`
        : composite ? `合盘：Kin ${joinKin(composite.compositeNode)}` : thirteenMoon.labelZh],
    },
    prompt: renderMayaPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedMaya(data: unknown, source: Source, question: string,
  options?: Input['prompt'], savedCurrentTime?: string) {
  const verified = calculateMayaData(source, savedSnapshotClock(savedCurrentTime));
  assertSavedSnapshotMatch(data, verified, '玛雅历盘面与保存资料或当前历轮口径不一致，请重新排盘。', 1e-9);
  return renderMayaPrompt(verified, question, options ?? source.prompt);
}
