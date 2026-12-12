import { cloneJsonValue } from './shared/clone';
import { remember } from './fortune/cache';
import reference from './data/maya-reference.json';
import { civilDateAtReference, createUtcTimestamp, parseIsoTimestamp } from './shared/civil-time';
import type { z } from 'zod';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { inputError } from '../core/domain-error-base';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import type { mayaInput } from '../schemas/index';
import { buildMethodSituationDigest } from './situation-digest';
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

const isLeapDay = ({ month, day }: CivilDate) => month === 2 && day === 29;
const yearStart = ({ year, month, day }: CivilDate) => year - (month < 7 || (month === 7 && day < 26) ? 1 : 0);
const wavespellIndex = (kin: number) => Math.floor((kin - 1) / 13);
const dateKey = ({ year, month, day }: CivilDate) => year * 10_000 + month * 100 + day;

function validateYmd({ year, month, day }: CivilDate) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw inputError(`公历日期须为整数：${year}-${month}-${day}`, 'birth');
  }
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDay = month === 2 && leap ? 29 : reference.DAYS_IN_MONTH[month - 1];
  if (month < 1 || month > 12 || day < 1 || day > maxDay) throw inputError(`公历日期不存在：${year}-${month}-${day}`, 'birth');
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const noLeapDayNumber = (date: CivilDate) =>
  date.year * 365 + reference.CUMULATIVE_NO_LEAP_DAYS[date.month - 1] + (isLeapDay(date) ? 28 : date.day);

const anchor = noLeapDayNumber({ year: 1987, month: 7, day: 26 });
const kinForDate = (date: CivilDate) => mod(33 + (noLeapDayNumber(date) - anchor), 260) + 1;

/** 古典玛雅长历法标准 GMT 584283 相关常数（13.0.0.0.0 = 4 Ahau = JDN 584283）。 */
export const MAYA_GMT_CORRELATION = 584283;
const UNIX_EPOCH_JDN = 2_440_588;

/** 计算公历日期在古典长历法（GMT 584283）下的长纪历与古典卓尔金（不跳过闰日）。 */
export function calculateClassicalLongCount(date: CivilDate) {
  const formattedDate = validateYmd(date);
  const jdn = Math.floor(createUtcTimestamp(date.year, date.month - 1, date.day) / 86_400_000) + UNIX_EPOCH_JDN;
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

const analogOf = (seal: number) => mod(18 - seal, 20) + 1;
const antipodeOf = (seal: number) => (seal - 1 + 10) % 20 + 1;
const guideOf = ({ seal, tone }: KinNode) => (seal.id - 1 + [8, 0, 12, 4, 16][tone.id % 5]) % 20 + 1;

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
  const anchorDate = { year: target.year, month, day };
  // A leap-day afternoon birth still starts at age zero on its actual birth date.
  if (target.year > birth.year && dateKey(target) < dateKey(anchorDate)) anchorDate.year--;
  const age = anchorDate.year - birth.year, cycleIndex = mod(age, 52), castleIndex = Math.floor(cycleIndex / 13);
  const castle = PERSONAL_CASTLES[castleIndex], node = personalYearKinAtAge(natalKin, age);
  const wavespellStartKin = wavespellIndex(node.kin) * 13 + 1;
  return {
    status: 'active' as const, anchorYear: anchorDate.year, anchorDate, isHunabKuBirth, node,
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
  if (person.hour !== undefined) return { kin: person.hour < 12 ? before : after };
  return { kin: before, natalKinCandidates: [
    { timeOfDay: 'before-noon' as const, kin: before }, { timeOfDay: 'from-noon' as const, kin: after },
  ] };
}

function compositeWith(first: KinNode, partner: Source['person1']) {
  const partnerDate = validateYmd(partner);
  const { kin: partnerKin, natalKinCandidates: partnerNatalKinCandidates } = natalKin(partner);
  const second = buildKinNode(partnerKin), composite = buildKinNode(first.kin + partnerKin);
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
    partnerDate, partnerName: partner.name?.trim() || '乙方', partnerKin, partnerFullName: second.fullName,
    ...(partnerNatalKinCandidates ? { partnerNatalKinCandidates } : {}),
    compositeKin: composite.kin, compositeNode: composite, compositeOracle, compositeWavespell, relationshipHints,
  };
}

const candidateNote = (copy: string, candidates: readonly { kin: number }[]) => fillTemplate(copy, {
  before: candidates[0].kin, after: candidates[1].kin,
});
const joinKin = ({ kin, fullName }: KinNode) => `${kin} ${fullName}`;

const MAYA_CELL_ACTIONS = ['输入', '储存', '转化', '输出', '矩阵'] as const;

function calculateMayaNatalFacts(person1: Source['person1'], person2?: Source['person2']) {
  const inputDate = validateYmd(person1);
  const { kin, natalKinCandidates } = natalKin(person1);
  const { seal, tone, ...destiny } = buildKinNode(kin);
  const index = wavespellIndex(kin) + 1, startKin = (index - 1) * 13 + 1;
  const waveSeal = structuredClone(SOLAR_SEALS[(startKin - 1) % 20]);
  const wavespell: WavespellInfo = {
    index, startKin, endKin: startKin + 12, seal: waveSeal, day: tone.id,
    nameZh: `${waveSeal.nameZh}波符`, nameEn: `${waveSeal.nameEn} Wavespell`,
  };
  const oracle = oracleFor({ ...destiny, seal, tone }), guidance = oracle.guide.seal;
  const composite = person2 ? compositeWith(oracle.destiny, person2) : undefined;
  const leap = isLeapDay(person1), isGap = GAP_KIN_SET.has(kin);
  const cellAction = MAYA_CELL_ACTIONS[Math.floor((seal.id - 1) / 4)] ?? '输入与转化';
  return {
    head: {
      mode: composite ? 'synastry' as const : 'single' as const, person1Name: person1.name?.trim() || '命主',
      inputDate, ...destiny, seal, tone, ...(natalKinCandidates ? { natalKinCandidates } : {}),
      isGap, isMysticColumn: kin >= 121 && kin <= 140, isLeapDay: leap,
      hunabKuNote: !leap ? null : natalKinCandidates ? candidateNote(reference.unknownBirth, natalKinCandidates)
        : `0.0 Hunab Ku 闰日，按当地出生钟点取${person1.hour! < 12 ? '二月二十八日' : '三月一日'}的本命印记 Kin ${kin}。`,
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

export function calculateMayaData(source: Source, defaultDate: Date | string = new Date()) {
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
  const matches: string[] = [];
  if (wavespellIndex(other.kin) === wavespellIndex(natal.kin)) matches.push('同波符');
  if (other.tone.id === natal.tone.id) matches.push(`同${natal.tone.nameZh}调性`);
  if (other.seal.id === natal.seal.id) matches.push('同图腾');
  else if (other.seal.color === natal.seal.color) matches.push(`同${natal.seal.directionZh}色系`);
  if (other.seal.id === analogOf(natal.seal.id)) matches.push('支持位共振');
  if (other.seal.id === antipodeOf(natal.seal.id)) matches.push('挑战位张力');
  if (other.kin + natal.kin === 261) matches.push('隐藏推动共振');
  return `${label}与本命：${matches.length ? matches.join('、') : '常规跨能量共时'}`;
}

export function renderMayaPrompt(data: MayaData, question: string, options?: Input['prompt']) {
  const { seal, tone, wavespell, castle, thirteenMoon, oracle, composite, dailyTransit: transit, personalYear: annual } = data;
  const school = formatSchoolGuidance(options?.schools, MAYA_SCHOOL_LABELS, { heading: '解读流派', basisLabel: '历法依据' });
  const formatAnnual = (year: MayaData['personalYear'], natal: Pick<KinNode, 'kin' | 'seal' | 'tone'>) => year.status === 'active'
    ? `${fillTemplate(reference.annual, {
      ...year.anchorDate, castleName: year.cycle.castleName, castleTheme: year.cycle.castleTheme,
      yearInWavespell13: year.cycle.yearInWavespell13, kin: year.personalYearKin, fullName: year.node.fullName,
      leap: year.isHunabKuBirth ? `（二月二十九日出生按${year.anchorDate.month === 3 ? '三月一日' : '二月二十八日'}换年）` : '',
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
  const partnerNote = composite?.partnerNatalKinCandidates ? candidateNote(reference.unknownPartner, composite.partnerNatalKinCandidates) : '';
  const transitText = transit
    ? `${fillTemplate(reference.transit, {
      date: transit.date, leap: transit.isHunabKuDay ? '（闰日沿用二月二十八日印记）' : '',
      dayKin: transit.dayKin, dayName: transit.dayNode.fullName, compositeKin: transit.compositeKin, compositeName: transit.compositeNode.fullName,
      yearBearerStartYear: transit.yearBearerStartYear, yearBearerKin: transit.yearBearerKin, yearBearerName: transit.yearBearerName,
    })}\n${mayaSyncNote(data, transit.dayNode, '流日印记')}`
    : '';
  return { text: formatSections([
    { title: '玛雅 13 月亮卓尔金历', lines: [`${data.person1Name} · 公历 ${data.inputDate}${data.isLeapDay ? '（0.0 闰日）' : ''}`] },
    { title: '局势要点', lines: buildMethodSituationDigest('maya', data, question) },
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
    })] },
    { title: '古典长历(GMT584283)', lines: [
      `出生 ${data.classicalLongCount.longCountText}(Kin ${data.classicalLongCount.tzolkin.kin})；参考 ${data.targetClassicalLongCount.longCountText}(Kin ${data.targetClassicalLongCount.tzolkin.kin})`,
    ] },
    { title: '五方神谕（Oracle）', lines: bulletList([
      ...oracleLabels.map(([key, label]) => kvLine(label, `Kin ${joinKin(oracle[key])}`)),
      kvLine('共时祈祷词', data.affirmationZh),
      ...(data.isLeapDay || data.natalKinCandidates ? [kvLine('闰日说明', data.hunabKuNote)] : []),
    ]) },
    { title: '双人合盘 Kin', lines: composite ? bulletList([
      `${composite.partnerName}（${composite.partnerDate}）：Kin ${composite.partnerKin} ${composite.partnerFullName}${partnerNote}`,
      kvLine('合盘印记', `Kin ${joinKin(composite.compositeNode)}（${composite.compositeWavespell} 第${composite.compositeNode.tone.id}天）`),
      kvLine('合盘神谕', `支持 Kin ${joinKin(composite.compositeOracle.analog)}｜挑战 Kin ${joinKin(composite.compositeOracle.antipode)}｜指引 Kin ${joinKin(composite.compositeOracle.guide)}｜隐藏推动 Kin ${joinKin(composite.compositeOracle.occult)}`),
      kvLine('合盘关系特征', composite.relationshipHints.join('；')),
    ]) : [] },
    { title: '个人流年与五十二年四城堡', lines: annualLines },
    { title: '每日过境合盘', lines: [transitText] },
    { lines: [school] },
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
      lines: [natal, composite ? `合盘：Kin ${joinKin(composite.compositeNode)}` : thirteenMoon.labelZh],
    },
    prompt: renderMayaPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedMaya(data: unknown, source: Source, question: string,
  options?: Input['prompt'], savedCurrentTime?: string) {
  const date = savedCurrentTime && Number.isFinite(parseIsoTimestamp(savedCurrentTime)) ? savedCurrentTime : undefined;
  const verified = calculateMayaData(source, date);
  assertSavedSnapshotMatch(data, verified, '玛雅历盘面与保存的资料不一致。', 1e-9);
  return renderMayaPrompt(verified, question, options ?? source.prompt);
}
