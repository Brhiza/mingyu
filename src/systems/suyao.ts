import { timestampToJulianDay } from './astronomy/ephemeris';
import { normalizeDegrees, normalizeLongitude, shortestArcDegrees } from './astronomy/circle-math';
import { nakshatraAt } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { civilDateAtReference } from './shared/civil-time';
import { LunarMonth, SolarDay } from 'tyme4ts';
import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { canReplayChinaHistoricalDst, verifyWithCompatPlan } from '../reprompt/compat-runner';
import { formatSchoolGuidance } from '../prompt-selection';
import type { suyaoInput } from '../schema';
import { validateCivilDate } from './huangji/civil-time';
import { resolveBirthClock } from './birth-time';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics';
import { buildMethodSituationDigest } from './situation-digest';
import { TWENTY_EIGHT_STARS } from './ganzhi-foundation';
import {
  calculateDutyMansion28,
  calculateMansion28Pair,
  calculateNatalMansions28,
  type TraditionalMansion,
} from './suyao/mansions28';

const SUYAO_CLASSICS: readonly ClassicExcerpt[] = [
  {
    book: '文殊师利菩萨及诸仙所说吉凶时日善恶宿曜经（大正藏 T21 No.1299）',
    chapter: '卷下·略算本命宿法与三九秘法',
    title: '去牛二十七宿与望宿起例',
    textType: 'paraphrase',
    edition: '大正藏 T21 No.1299 典籍概要释义（非原文）',
    quote: '唐用二十八宿，西国除牛宿，以其天主事之故。先下生日数，又虚加十三讫，即从彼生月望宿，二十七宿一周法除之。',
    explanation: '《宿曜经》以二十七宿（不含牛宿）轮转，各月以十五望宿为基准推算初一与本命宿，并依一至九顺数三圈定命业胎荣衰安危成坏友亲关系。',
    condition: '宿曜本命宿农历查表法与三九秘法双人关系核对',
  },
  {
    book: '文殊师利菩萨及诸仙所说吉凶时日善恶宿曜经',
    chapter: '卷上·宿曜合日善恶品',
    title: '七曜直日与甘露金刚峰罗刹日',
    textType: 'paraphrase',
    edition: '大正藏 T21 No.1299 典籍概要释义（非原文）',
    quote: '凡七曜与二十七宿合，或成甘露吉祥之日，或成金刚峰决断之日，或值罗刹忌举之辰，当随曜宿审其宜忌。',
    explanation: '甘露、金刚峰与罗刹日取当日七曜和月望宿起例所推日宿；值日宿三九关系仍用归并后的二十八宿值日。',
    condition: '宿曜七曜直日与当日值日星宿核对',
  },
];

export function formatSuyaoClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(SUYAO_CLASSICS, '典籍片段', {
        showEmptyNote: true,
        emptyNote: '当前宿曜占星暂未收录额外原典链接；请仅依据《宿曜经》查表、恒星月宿与三九关系实算解读。',
      })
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

export const SUYAO_27_MANSIONS: readonly SuyaoMansionInfo[] = [
  { index27: 0, name: '角', fullName: '角宿', quadrant: '东方苍龙', category7: '和善', imageMetaphor: '长幢', nakshatraIndex: 13, nakshatraSanskrit: 'Chitra' },
  { index27: 1, name: '亢', fullName: '亢宿', quadrant: '东方苍龙', category7: '轻燥', imageMetaphor: '火珠', nakshatraIndex: 14, nakshatraSanskrit: 'Swati' },
  { index27: 2, name: '氐', fullName: '氐宿', quadrant: '东方苍龙', category7: '刚柔', imageMetaphor: '牛角', nakshatraIndex: 15, nakshatraSanskrit: 'Vishakha' },
  { index27: 3, name: '房', fullName: '房宿', quadrant: '东方苍龙', category7: '和善', imageMetaphor: '帐幕', nakshatraIndex: 16, nakshatraSanskrit: 'Anuradha' },
  { index27: 4, name: '心', fullName: '心宿', quadrant: '东方苍龙', category7: '毒害', imageMetaphor: '阶梯', nakshatraIndex: 17, nakshatraSanskrit: 'Jyeshtha' },
  { index27: 5, name: '尾', fullName: '尾宿', quadrant: '东方苍龙', category7: '毒害', imageMetaphor: '狮顶毛', nakshatraIndex: 18, nakshatraSanskrit: 'Mula' },
  { index27: 6, name: '箕', fullName: '箕宿', quadrant: '东方苍龙', category7: '猛恶', imageMetaphor: '牛步', nakshatraIndex: 19, nakshatraSanskrit: 'Purva Ashadha' },
  { index27: 7, name: '斗', fullName: '斗宿', quadrant: '北方玄武', category7: '安重', imageMetaphor: '象步', nakshatraIndex: 20, nakshatraSanskrit: 'Uttara Ashadha' },
  { index27: 8, name: '女', fullName: '女宿', quadrant: '北方玄武', category7: '轻燥', imageMetaphor: '梨格', nakshatraIndex: 21, nakshatraSanskrit: 'Shravana' },
  { index27: 9, name: '虚', fullName: '虚宿', quadrant: '北方玄武', category7: '轻燥', imageMetaphor: '诃梨勒果', nakshatraIndex: 22, nakshatraSanskrit: 'Dhanishta' },
  { index27: 10, name: '危', fullName: '危宿', quadrant: '北方玄武', category7: '轻燥', imageMetaphor: '花穗', nakshatraIndex: 23, nakshatraSanskrit: 'Shatabhisha' },
  { index27: 11, name: '室', fullName: '室宿', quadrant: '北方玄武', category7: '猛恶', imageMetaphor: '车辕', nakshatraIndex: 24, nakshatraSanskrit: 'Purva Bhadrapada' },
  { index27: 12, name: '壁', fullName: '壁宿', quadrant: '北方玄武', category7: '安重', imageMetaphor: '立竿', nakshatraIndex: 25, nakshatraSanskrit: 'Uttara Bhadrapada' },
  { index27: 13, name: '奎', fullName: '奎宿', quadrant: '西方白虎', category7: '和善', imageMetaphor: '小艇', nakshatraIndex: 26, nakshatraSanskrit: 'Revati' },
  { index27: 14, name: '娄', fullName: '娄宿', quadrant: '西方白虎', category7: '急速', imageMetaphor: '马头', nakshatraIndex: 0, nakshatraSanskrit: 'Ashwini' },
  { index27: 15, name: '胃', fullName: '胃宿', quadrant: '西方白虎', category7: '急速', imageMetaphor: '三角', nakshatraIndex: 1, nakshatraSanskrit: 'Bharani' },
  { index27: 16, name: '昴', fullName: '昴宿', quadrant: '西方白虎', category7: '刚柔', imageMetaphor: '剃刀', nakshatraIndex: 2, nakshatraSanskrit: 'Krittika' },
  { index27: 17, name: '毕', fullName: '毕宿', quadrant: '西方白虎', category7: '安重', imageMetaphor: '半车', nakshatraIndex: 3, nakshatraSanskrit: 'Rohini' },
  { index27: 18, name: '觜', fullName: '觜宿', quadrant: '西方白虎', category7: '和善', imageMetaphor: '鹿头', nakshatraIndex: 4, nakshatraSanskrit: 'Mrigashira' },
  { index27: 19, name: '参', fullName: '参宿', quadrant: '西方白虎', category7: '毒害', imageMetaphor: '额上点', nakshatraIndex: 5, nakshatraSanskrit: 'Ardra' },
  { index27: 20, name: '井', fullName: '井宿', quadrant: '南方朱雀', category7: '轻燥', imageMetaphor: '屋宅', nakshatraIndex: 6, nakshatraSanskrit: 'Punarvasu' },
  { index27: 21, name: '鬼', fullName: '鬼宿', quadrant: '南方朱雀', category7: '急速', imageMetaphor: '佛顶', nakshatraIndex: 7, nakshatraSanskrit: 'Pushya' },
  { index27: 22, name: '柳', fullName: '柳宿', quadrant: '南方朱雀', category7: '毒害', imageMetaphor: '蛇首', nakshatraIndex: 8, nakshatraSanskrit: 'Ashlesha' },
  { index27: 23, name: '星', fullName: '星宿', quadrant: '南方朱雀', category7: '猛恶', imageMetaphor: '河岸', nakshatraIndex: 9, nakshatraSanskrit: 'Magha' },
  { index27: 24, name: '张', fullName: '张宿', quadrant: '南方朱雀', category7: '猛恶', imageMetaphor: '羊足', nakshatraIndex: 10, nakshatraSanskrit: 'Purva Phalguni' },
  { index27: 25, name: '翼', fullName: '翼宿', quadrant: '南方朱雀', category7: '安重', imageMetaphor: '四足', nakshatraIndex: 11, nakshatraSanskrit: 'Uttara Phalguni' },
  { index27: 26, name: '轸', fullName: '轸宿', quadrant: '南方朱雀', category7: '急速', imageMetaphor: '人手', nakshatraIndex: 12, nakshatraSanskrit: 'Hasta' },
] as const;

export const CHINESE_28_MANSIONS: readonly string[] = TWENTY_EIGHT_STARS;

export const LUNAR_MONTH_MANSION_IDX = [11, 13, 15, 17, 19, 21, 24, 0, 2, 4, 7, 9] as const;
export const LUNAR_MONTH_DAY1_INDEX27: Record<number, number> = Object.fromEntries(
  LUNAR_MONTH_MANSION_IDX.map((index, monthIndex) => [monthIndex + 1, index]),
);

const RYOHAN_INTERVALS = [
  [[6, 1, 16], [0, 17, 30]], [[1, 1, 14], [2, 15, 30]],
  [[3, 1, 12], [4, 13, 30]], [[5, 1, 10], [6, 11, 30]],
  [[0, 1, 8], [1, 9, 30]], [[2, 1, 6], [3, 7, 30]],
  [[5, 1, 3], [6, 4, 30]], [[2, 1, 27]],
  [[4, 1, 25], [5, 26, 30]], [[6, 1, 23], [0, 24, 30]],
  [[2, 1, 20], [3, 21, 30]], [[4, 1, 18], [5, 19, 30]],
] as const;

export const RYOHAN_LUNAR_MONTH_RULES = RYOHAN_INTERVALS.map((intervals, index) => ({
  lunarMonth: index + 1,
  firstDayMansionIdx: LUNAR_MONTH_MANSION_IDX[index],
  rules: intervals.map(([firstDayWeekday, startLunarDay, endLunarDay]) => ({
    firstDayWeekday, startLunarDay, endLunarDay,
  })),
}));

export const ROKUGAI_MAP = {
  0: '命宿', 3: '意宿', 9: '事宿', 12: '克宿', 15: '聚宿', 19: '同宿',
} as const satisfies Record<number, string>;

const ROKUGAI_IMAGES: Record<(typeof ROKUGAI_MAP)[keyof typeof ROKUGAI_MAP], string> = {
  命宿: '慎重大决定，留意财物与身体',
  意宿: '慎因情绪波动而仓促判断',
  事宿: '留意工作差错与名誉纠纷',
  克宿: '留意耗损及信用压力',
  聚宿: '留意亲友与伙伴失和',
  同宿: '留意同伴争执与财务耗损',
};

function ryohanInterval(lunarMonth: number, firstDayWeekday: number) {
  return RYOHAN_LUNAR_MONTH_RULES[lunarMonth - 1]?.rules.find((rule) => rule.firstDayWeekday === firstDayWeekday);
}

export function isRyohanDay(lunarMonth: number, lunarDay: number, firstDayWeekday: number): boolean {
  const rule = ryohanInterval(lunarMonth, firstDayWeekday);
  return Boolean(rule && lunarDay >= rule.startLunarDay && lunarDay <= rule.endLunarDay);
}

const SEVEN_YAO_BY_WEEKDAY = [
  { zhWeekday: '星期日', yaoName: '日曜', planetZh: '太阳' },
  { zhWeekday: '星期一', yaoName: '月曜', planetZh: '月亮' },
  { zhWeekday: '星期二', yaoName: '火曜', planetZh: '火星' },
  { zhWeekday: '星期三', yaoName: '水曜', planetZh: '水星' },
  { zhWeekday: '星期四', yaoName: '木曜', planetZh: '木星' },
  { zhWeekday: '星期五', yaoName: '金曜', planetZh: '金星' },
  { zhWeekday: '星期六', yaoName: '土曜', planetZh: '土星' },
] as const;

const GANLU_MANSION_BY_WEEKDAY: Record<number, number> = { 0: 19, 1: 17, 2: 5, 3: 22, 4: 21, 5: 3, 6: 23 };
const JINGANGFENG_MANSION_BY_WEEKDAY: Record<number, number> = { 0: 5, 1: 4, 2: 12, 3: 16, 4: 20, 5: 24, 6: 1 };
const LUOCHA_MANSION_BY_WEEKDAY: Record<number, number> = { 0: 15, 1: 21, 2: 25, 3: 19, 4: 2, 5: 13, 6: 22 };

const SANJIU_STEP_ROLES: readonly SanjiuRole[] = ['命', '荣', '衰', '安', '危', '成', '坏', '友', '亲'] as const;

const RELATION_NOTES: Record<SuyaoRelationType, string> = {
  命之星: '同宿同频，观念与行为模式高度相似，易生共鸣也易因太像而较劲。',
  业胎: '宿世深缘之象，一方为业（前因牵引）、一方为胎（承接滋养），常见于深刻长期羁绊。',
  荣亲: '相互扶持、体贴亲和之象，荣方助长格局、亲方提供情感归属，利合作、伴侣与长久相处。',
  友衰: '趣味相投、沟通轻松之象，友方带来愉悦助力、衰方多承担倾听与协调，重精神共鸣而须注意现实落地。',
  安坏: '张力与牵制并存之象，坏方更具主导与推动力、安方容易被吸纳或安顿，需要清晰边界与相互尊重。',
  危成: '机遇与波折共生之象，成方象征成就与资源兑现、危方象征风险试炼，常见于事业共创或高张力成长关系。',
};

const SUYAO_SCHOOL_LABELS: Record<'lunar' | 'sidereal' | 'synastry', { label: string; task: string; basis: string }> = {
  lunar: {
    label: '唐密农历查表派（《宿曜经》卷下）',
    task: '以农历月日（正月室宿起）为核心定本命宿，兼参当日七曜与二十八宿值日。',
    basis: '《宿曜经》卷下略算本命宿法与日本高野山真言宗宿曜历传统',
  },
  sidereal: {
    label: '天文恒星真宿派（Lahiri 月亮实测）',
    task: '以出生时刻月亮在恒星黄道（Lahiri）的实测宿位定宿，并说明与农历查表法的异同。',
    basis: '印度二十七宿 Nakshatra 恒星黄道实测与四足 Pada',
  },
  synastry: {
    label: '三九秘法关系派',
    task: '严密区分双方主客角色（如安方/坏方、荣方/亲方）与近中远距离，给出现实磨合建议。',
    basis: '《宿曜经》卷上三九品二十七宿关系环',
  },
};




export function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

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

  let relationType: SuyaoRelationType;
  let aSeesB: SanjiuRole;
  let bSeesA: SanjiuRole;

  if (d === 0) {
    relationType = '命之星';
    aSeesB = '命';
    bSeesA = '命';
  } else if (d === 9) {
    relationType = '业胎';
    aSeesB = '业';
    bSeesA = '胎';
  } else if (d === 18) {
    relationType = '业胎';
    aSeesB = '胎';
    bSeesA = '业';
  } else {
    const r = d % 9;
    aSeesB = SANJIU_STEP_ROLES[r];
    bSeesA = SANJIU_STEP_ROLES[(27 - d) % 9];
    if (r === 1 || r === 8) relationType = '荣亲';
    else if (r === 2 || r === 7) relationType = '友衰';
    else if (r === 3 || r === 6) relationType = '安坏';
    else relationType = '危成';
  }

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

const AUSPICIOUS_ROLES = new Set<SanjiuRole>(['胎', '荣', '安', '成', '友', '亲']);
const INAUSPICIOUS_ROLES = new Set<SanjiuRole>(['衰', '危', '坏']);
export const SANJIU_POLARITY_LABELS = {
  auspicious: '传统吉象', neutral: '平', inauspicious: '传统凶象', extreme_inauspicious: '六害大凶',
} as const;

export function evaluateSanKuWithRyohan(stepDistance: number, isRyohan: boolean) {
  const { stepDistance: d, minDistance, sanjiuCircle, distance: distanceTier } = sanjiuDistance(stepDistance);
  const relation = d === 9 ? '业' : d === 18 ? '胎' : SANJIU_STEP_ROLES[d % 9];
  const rokugai = isRyohan ? ROKUGAI_MAP[d as keyof typeof ROKUGAI_MAP] ?? null : null;
  const normalPolarity: keyof typeof SANJIU_POLARITY_LABELS = AUSPICIOUS_ROLES.has(relation) ? 'auspicious' : INAUSPICIOUS_ROLES.has(relation) ? 'inauspicious' : 'neutral';
  const polarity: keyof typeof SANJIU_POLARITY_LABELS = rokugai ? 'extreme_inauspicious' : !isRyohan ? normalPolarity :
    normalPolarity === 'auspicious' ? 'inauspicious' : normalPolarity === 'inauspicious' ? 'auspicious' : 'neutral';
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

function calculateSuyaoTiming(target: NonNullable<Input['targetDate']>, natalIndex: number, leapMonthPolicy: SuyaoLeapMonthPolicy, oxMergeRule: SuyaoOxMergeRule, legacyTiming = false) {
  validateCivilDate(target);
  const { lunarYear, rawMonth, effectiveMonth, lunarDayNum: lunarDay, lunarMansion } = getLunarDayMansion(target, leapMonthPolicy);
  const month = calculateSuyaoMonthFlow(lunarYear, rawMonth, natalIndex, legacyTiming ? undefined : effectiveMonth);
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

function calculateSingle(
  person: PersonInput,
  fallbackName: string,
  leapMonthPolicy: SuyaoLeapMonthPolicy,
  oxMergeRule: SuyaoOxMergeRule,
  legacyRolledBackDate?: boolean,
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
  const calendarDate = legacyRolledBackDate ? clock.localTime : person;
  const { year, month, day } = calendarDate;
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

  const jdn = gregorianToJdn(year, month, day);
  const weekdayIdx = (((jdn + 1) % 7) + 7) % 7;
  const weekdayMeta = SEVEN_YAO_BY_WEEKDAY[weekdayIdx];
  const dutyIndex28 = (((jdn + 11) % 28) + 28) % 28;
  const dutyName28 = CHINESE_28_MANSIONS[dutyIndex28];
  const mergedIndex27 = merge28To27Index(dutyIndex28, oxMergeRule);
  const mergedMansion = SUYAO_27_MANSIONS[mergedIndex27];

  const specialDayTags: string[] = [];
  if (GANLU_MANSION_BY_WEEKDAY[weekdayIdx] === lunarIdx27) {
    specialDayTags.push('甘露吉祥日（宜修福、合作、立业）');
  }
  if (JINGANGFENG_MANSION_BY_WEEKDAY[weekdayIdx] === lunarIdx27) {
    specialDayTags.push('金刚峰日（宜果断决事、破障推进）');
  }
  if (LUOCHA_MANSION_BY_WEEKDAY[weekdayIdx] === lunarIdx27) {
    specialDayTags.push('罗刹日（宜守成慎行、忌急躁起事）');
  }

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
    weekday: {
      index: weekdayIdx,
      ...weekdayMeta,
    },
    dutyMansion: {
      index28: dutyIndex28,
      name28: `${dutyName28}宿`,
      isOxMansion: dutyIndex28 === 8,
      oxMergeRule,
      mergedIndex27,
      mergedName27: mergedMansion.fullName,
    },
    specialDayTags,
  };
  return { data, mansions28: calculateNatalMansions28(calendarDate, clock.utcTimestamp) };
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
  const jdn = gregorianToJdn(targetDate.year, targetDate.month, targetDate.day);
  const weekdayIdx = (((jdn + 1) % 7) + 7) % 7;
  const weekdayMeta = SEVEN_YAO_BY_WEEKDAY[weekdayIdx];
  const dutyIndex28 = (((jdn + 11) % 28) + 28) % 28;
  const dutyName28 = CHINESE_28_MANSIONS[dutyIndex28];
  const mergedIndex27 = merge28To27Index(dutyIndex28, oxMergeRule);
  const mergedMansion = SUYAO_27_MANSIONS[mergedIndex27];

  const specialDayTags: string[] = [];
  if (GANLU_MANSION_BY_WEEKDAY[weekdayIdx] === lunarIdx27) specialDayTags.push('甘露吉祥日');
  if (JINGANGFENG_MANSION_BY_WEEKDAY[weekdayIdx] === lunarIdx27) specialDayTags.push('金刚峰日');
  if (LUOCHA_MANSION_BY_WEEKDAY[weekdayIdx] === lunarIdx27) specialDayTags.push('罗刹日');

  return {
    date: `${targetDate.year}-${String(targetDate.month).padStart(2, '0')}-${String(targetDate.day).padStart(2, '0')}`,
    weekday: { index: weekdayIdx, ...weekdayMeta },
    lunarMansion: { ...lunarMansion },
    dutyMansion: {
      index28: dutyIndex28,
      name28: `${dutyName28}宿`,
      isOxMansion: dutyIndex28 === 8,
      mergedIndex27,
      mergedName27: mergedMansion.fullName,
    },
    specialDayTags,
    relationToLunarNatal: computeSanjiuRelation(natalLunarIdx27, mergedIndex27, '本命(农历)', '当日值日'),
    relationToSiderealNatal: computeSanjiuRelation(natalSiderealIdx27, mergedIndex27, '本命(恒星)', '当日值日'),
  };
}

export async function calculateSuyaoData(source: Source, defaultDate: Date | string = new Date(), legacyTiming = false) {
  const referenceDate = source.targetDate ?? (legacyTiming
    ? civilDateAtReference(new Date(defaultDate), { timezone: 0 })
    : civilDateAtReference(defaultDate, source.person1, 8));
  return buildSuyaoData(source, referenceDate, { legacyTiming });
}

function buildSuyaoData(source: Source, referenceDate: NonNullable<Input['targetDate']>, compat: { legacyTiming: boolean; legacyRolledBackDate?: boolean }) {
  const { legacyTiming, legacyRolledBackDate } = compat;
  const input = {
    person1: source.person1,
    ...(source.person2 ? { person2: source.person2 } : {}),
    ...(source.targetDate ? { targetDate: source.targetDate } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const leapMonthPolicy: SuyaoLeapMonthPolicy = input.options?.leapMonthPolicy ?? 'base_month';
  const oxMergeRule: SuyaoOxMergeRule = input.options?.oxMergeRule ?? 'nv';

  const first = calculateSingle(input.person1, input.person2 ? '甲方' : '命主', leapMonthPolicy, oxMergeRule, legacyRolledBackDate);
  const second = input.person2
    ? calculateSingle(input.person2, '乙方', leapMonthPolicy, oxMergeRule, legacyRolledBackDate)
    : null;
  const person1 = first.data;
  const person2 = second?.data ?? null;

  const synastry = person2
    ? (() => {
        const lunarRelation = computeSanjiuRelation(
          person1.lunarMansion.index27,
          person2.lunarMansion.index27,
          person1.name,
          person2.name,
        );
        const siderealRelation = computeSanjiuRelation(
          person1.siderealMansion.index27,
          person2.siderealMansion.index27,
          person1.name,
          person2.name,
        );
        const relationTypeMatch =
          lunarRelation.relationType === siderealRelation.relationType &&
          lunarRelation.distance === siderealRelation.distance &&
          lunarRelation.aSeesB === siderealRelation.aSeesB;
        return { lunarRelation, siderealRelation, relationTypeMatch };
      })()
    : null;

  const targetDay = input.targetDate
    ? calculateTargetDayInfo(
        input.targetDate,
        person1.lunarMansion.index27,
        person1.siderealMansion.index27,
        oxMergeRule,
        leapMonthPolicy,
      )
    : null;

  const timing = calculateSuyaoTiming(referenceDate, person1.lunarMansion.index27, leapMonthPolicy, legacyTiming ? 'dou' : oxMergeRule, legacyTiming);
  const natal28 = first.mansions28;
  const partner28 = second?.mansions28 ?? null;
  const mansions28 = {
    person1: natal28,
    person2: partner28,
    targetDuty: calculateDutyMansion28(referenceDate),
    pair: partner28 ? calculateMansion28Pair(natal28.duty, partner28.duty) : null,
  };

  const limitations = [
    '农历查表法采用《宿曜经》卷下月望宿略算展开表（正月一日室宿起），未含卷上《大唐月建图》二十八宿含牛版本。',
    ...(person1.clockProvided ? [] : ['未提供具体出生时分，天文恒星月亮真宿按当地正午 12:00 推算；若当日月亮恰好跨宿边界，真实时辰可能落入前后相邻星宿。']),
    ...(person2 && !person2.clockProvided ? ['乙方未提供具体出生时分，天文月亮真宿按当地正午 12:00 推算。'] : []),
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

const LUNAR_MONTH_NAMES = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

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
          ? '- **双口径比对**：农历查表法与天文真宿法的三九关系、主客方向与距离完全一致。'
          : '- **双口径比对**：两派结论存在差异。请以农历查表法为主线解读东亚宿曜体验，并以天文真宿法作为深层心理补充。',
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

  const schoolSection = formatSchoolGuidance(options?.schools, SUYAO_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '传统依据',
  });
  const digestLines = buildMethodSituationDigest('suyao', data, question);

  const text = [
    `【宿曜占星（《宿曜经》二十七宿）】\n模式：${data.mode === 'synastry' ? '双人星宿关系合参' : '单人本命宿曜'}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【本命宿曜基础盘】\n${formatSingle(data.person1)}${data.person2 ? `\n${formatSingle(data.person2)}` : ''}`,
    synastryBlock,
    targetDayBlock,
    timingBlock,
    traditionalBlock,
    schoolSection,
    formatSuyaoClassics(options?.includeClassics),
    `【任务】\n${
      data.mode === 'synastry'
        ? '务必清晰分辨主客角色（如安方与坏方、荣方与亲方），结合近/中/远距离说明双方互动体感与现实磨合建议；不制造宿命恐惧。'
        : '结合本命宿的七类属性、四象与双口径对照说明性格底色与相处倾向；若有目标日则结合值日宿给出当日行动节奏建议。'
    }`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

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
      lines,
    },
    prompt: renderSuyaoData(data, input.question, input.prompt),
  };
}

function matchesSuyaoSnapshot(data: unknown, expected: Data): boolean {
  const saved = data as Partial<Data> | null;
  const legacy = !saved?.timing && !saved?.mansions28;
  const comparable = legacy ? { ...expected, timing: undefined, mansions28: undefined } : expected;
  const migration = saved?.timing && !Object.hasOwn(saved.timing.day?.relation ?? {}, 'minDistance')
    ? Object.fromEntries((['year', 'month', 'day'] as const).map((key) => {
        const { minDistance, sanjiuCircle, ...relation } = expected.timing[key].relation;
        return [key, { ...expected.timing[key], relation: { ...relation, distanceTier: ['近距离', '中距离', '远距离'][sanjiuCircle - 1] } }];
      })) : null;
  const previous = migration && { ...expected, timing: { ...expected.timing, ...migration } };
  return sameJsonValue(data, comparable, 1e-9) || Boolean(previous && sameJsonValue(data, previous, 1e-9));
}

export function matchesSavedSuyaoData(data: unknown, expected: Data): boolean {
  if (matchesSuyaoSnapshot(data, expected)) return true;
  const source = expected.input;
  if (!canReplayChinaHistoricalDst(source.person1.timeZoneId, source.person2?.timeZoneId)) return false;
  // Keep the reference date and timing rules of this verification candidate, including older timing rules.
  const { referenceDate } = expected.timing;
  const timing = calculateSuyaoTiming(referenceDate, expected.person1.lunarMansion.index27,
    source.options?.leapMonthPolicy ?? 'base_month', source.options?.oxMergeRule ?? 'nv');
  const legacyTiming = !sameJsonValue(expected.timing, timing, 1e-9);
  return matchesSuyaoSnapshot(data, buildSuyaoData(source, referenceDate, { legacyTiming, legacyRolledBackDate: true }));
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
  const verified = await verifyWithCompatPlan(expected, matchesSavedSuyaoData(data, expected), () => [true], async (legacyTiming) => {
    const replay = await calculateSuyaoData(source, defaultDate, legacyTiming);
    return matchesSavedSuyaoData(data, replay) ? expected : undefined;
  });
  if (!verified) {
    throw new Error('宿曜盘面与保存的出生资料不一致。');
  }
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderSuyaoData(verified, question, options ?? fallback);
}
