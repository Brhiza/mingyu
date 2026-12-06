/**
 * @file 干支与五行公共地基
 * @description 统一提供六十甲子、纳音、空亡、十二长生、天干合冲、地支刑冲合害破、藏干及带权五行统计。
 */

import tables from './data/ganzhi.json';
import { HEAVENLY_STEMS, EARTHLY_BRANCHES, SIXTY_CYCLE, SIXTY_CYCLE_INDEX, type HeavenlyStem, type EarthlyBranch } from './shared/ganzhi-constants';

export { HEAVENLY_STEMS, EARTHLY_BRANCHES, SIXTY_CYCLE, type HeavenlyStem, type EarthlyBranch } from './shared/ganzhi-constants';

export const WUXING = ['木', '火', '土', '金', '水'] as const;
export const VALID_WUXING = new Set<string>(WUXING);

export function isStem(value: string): value is HeavenlyStem {
  return Object.hasOwn(STEM_WUXING, value);
}

export function isBranch(value: string): value is EarthlyBranch {
  return Object.hasOwn(BRANCH_WUXING, value);
}
export type Wuxing = (typeof WUXING)[number];

export const ZODIACS = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'] as const;
export type Zodiac = (typeof ZODIACS)[number];

export const TEN_STAR_NAMES = [
  '比肩', '劫财', '食神', '伤官', '偏财', '正财', '七杀', '正官', '偏印', '正印',
] as const;
export type TenStarName = (typeof TEN_STAR_NAMES)[number];

export const TWENTY_EIGHT_STARS = [
  '角', '亢', '氐', '房', '心', '尾', '箕',
  '斗', '牛', '女', '虚', '危', '室', '壁',
  '奎', '娄', '胃', '昴', '毕', '觜', '参',
  '井', '鬼', '柳', '星', '张', '翼', '轸',
] as const;
export type TwentyEightStarName = (typeof TWENTY_EIGHT_STARS)[number];

export const SEVEN_STARS = ['日', '月', '火', '水', '木', '金', '土'] as const;
export type SevenStarName = (typeof SEVEN_STARS)[number];

export const SIX_XUN_HEADS = ['甲子', '甲戌', '甲申', '甲午', '甲辰', '甲寅'] as const;

export const STEM_WUXING: Record<HeavenlyStem, Wuxing> = tables.STEM_WUXING as typeof STEM_WUXING;

export const BRANCH_WUXING: Record<EarthlyBranch, Wuxing> = tables.BRANCH_WUXING as typeof BRANCH_WUXING;

export const STEM_YINYANG: Record<HeavenlyStem, '阳' | '阴'> = tables.STEM_YINYANG as typeof STEM_YINYANG;

export const BRANCH_YINYANG: Record<EarthlyBranch, '阳' | '阴'> = tables.BRANCH_YINYANG as typeof BRANCH_YINYANG;

export const NAYIN_MAP: Record<string, string> = tables.NAYIN_MAP;

export const XUN_KONG_MAP = tables.XUN_KONG_MAP as unknown as Record<string, readonly [EarthlyBranch, EarthlyBranch]>;

export const CHANGSHENG_ORDER = [
  '长生', '沐浴', '冠带', '临官', '帝旺', '衰', '病', '死', '墓', '绝', '胎', '养',
] as const;
export type ChangShengState = (typeof CHANGSHENG_ORDER)[number];

/** 阳顺阴逆长生起支表（默认火土同宫：戊随丙起寅，己随丁起酉） */
const STEM_CHANGSHENG_START_FIRE: Record<HeavenlyStem, { start: EarthlyBranch; dir: 1 | -1 }> = tables.STEM_CHANGSHENG_START_FIRE as typeof STEM_CHANGSHENG_START_FIRE;

/** 水土同宫长生起支表（戊随壬起申，己随癸起卯） */
const STEM_CHANGSHENG_START_WATER: Record<HeavenlyStem, { start: EarthlyBranch; dir: 1 | -1 }> = { ...STEM_CHANGSHENG_START_FIRE, ...tables.STEM_CHANGSHENG_START_WATER } as typeof STEM_CHANGSHENG_START_FIRE;

/** 五行长生起支（不分阴阳均顺行，火土同宫） */
export const WUXING_CHANGSHENG_START: Record<Wuxing, EarthlyBranch> = tables.WUXING_CHANGSHENG_START as typeof WUXING_CHANGSHENG_START;

export const TIAN_GAN_HE: Record<HeavenlyStem, { partner: HeavenlyStem; wuxing: Wuxing }> = tables.TIAN_GAN_HE as typeof TIAN_GAN_HE;

export const TIAN_GAN_CHONG: Partial<Record<HeavenlyStem, HeavenlyStem>> = tables.TIAN_GAN_CHONG as typeof TIAN_GAN_CHONG;

export const LIUHE_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUHE_MAP as typeof LIUHE_MAP;

export const LIUHE_WUXING: Record<EarthlyBranch, Wuxing> = tables.LIUHE_WUXING as typeof LIUHE_WUXING;

export const SANHE_GROUPS: Record<string, readonly EarthlyBranch[]> = tables.SANHE_GROUPS as typeof SANHE_GROUPS;

export const SANHE_WUXING: Record<string, Wuxing> = tables.SANHE_WUXING as typeof SANHE_WUXING;

export const SANHUI_GROUPS: Record<string, readonly EarthlyBranch[]> = tables.SANHUI_GROUPS as typeof SANHUI_GROUPS;

export const LIUCHONG_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUCHONG_MAP as typeof LIUCHONG_MAP;

export const LIUHAI_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUHAI_MAP as typeof LIUHAI_MAP;

export const LIUPO_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUPO_MAP as typeof LIUPO_MAP;

/** 三刑递刑映射（子卯互刑，寅巳申三刑，丑戌未三刑，辰午酉亥自刑） */
export const SANXING_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.SANXING_MAP as typeof SANXING_MAP;

export const BRANCH_SANXING: Record<EarthlyBranch, readonly EarthlyBranch[]> = tables.BRANCH_SANXING as typeof BRANCH_SANXING;

export type SanxingType = '无礼之刑' | '无恩之刑' | '恃势之刑' | '自刑';

/** 地支藏干（首项为本气，次为中气，末为余气） */
export const BRANCH_HIDDEN_STEMS: Record<EarthlyBranch, readonly HeavenlyStem[]> = tables.BRANCH_HIDDEN_STEMS as typeof BRANCH_HIDDEN_STEMS;

export const SHENG_MAP: Record<Wuxing, Wuxing> = tables.SHENG_MAP as typeof SHENG_MAP;

export const KE_MAP: Record<Wuxing, Wuxing> = tables.KE_MAP as typeof KE_MAP;

/** 生我者（印星五行反查表） */
export const SHENG_BY_MAP: Record<Wuxing, Wuxing> = tables.SHENG_BY_MAP as typeof SHENG_BY_MAP;

/** 克我者（官杀五行反查表） */
export const KE_BY_MAP: Record<Wuxing, Wuxing> = tables.KE_BY_MAP as typeof KE_BY_MAP;

export function assertStem(stem: string | undefined, label = '天干'): HeavenlyStem {
  if (!stem || !Object.hasOwn(STEM_WUXING, stem)) throw new Error(`${label}无效：${stem ?? ''}`);
  return stem as HeavenlyStem;
}

export function assertBranch(branch: string | undefined, label = '地支'): EarthlyBranch {
  if (!branch || !Object.hasOwn(BRANCH_WUXING, branch)) throw new Error(`${label}无效：${branch ?? ''}`);
  return branch as EarthlyBranch;
}

export function assertSixtyCycle(ganzhi: string, label = '干支'): number {
  const index = SIXTY_CYCLE_INDEX.get(ganzhi) ?? -1;
  if (index < 0) throw new Error(`${label}无效：${ganzhi}`);
  return index;
}

export function getBranchIndex(branch: string): number {
  return (EARTHLY_BRANCHES as readonly string[]).indexOf(branch);
}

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

/** 按五虎遁计算指定公历干支年的第 monthIndex（0=寅月..11=丑月）月柱干支。 */
export function getYearMonthGanZhi(year: number, monthIndex: number): string {
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    throw new Error('月序须在 0 至 11 之间。');
  }
  const yearStemIdx = getSixtyCycleIndex(getYearSixtyCycle(year)) % 10;
  const janStemIdx = ((yearStemIdx % 5) * 2 + 2) % 10;
  return `${HEAVENLY_STEMS[(janStemIdx + monthIndex) % 10]}${EARTHLY_BRANCHES[(2 + monthIndex) % 12]}`;
}

/** 二十四节气中十二节气（月令建寅起）对应的月序（0=寅月..11=丑月）。 */
export const JIE_TERM_MONTH_INDEX: Readonly<Record<string, number>> = tables.JIE_TERM_MONTH_INDEX;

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
  const hourBranchIdx = hour === 23 ? 0 : Math.floor((hour + 1) / 2);
  const startStemIdx = (dayStemIdx % 5) * 2;
  return `${HEAVENLY_STEMS[(startStemIdx + hourBranchIdx) % 10]}${EARTHLY_BRANCHES[hourBranchIdx]}`;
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

/** 五行长生均顺行；六爻以水土同宫。 */
export function getElementLifeStage(element: string, branch: string, earthRule: 'follow-fire' | 'follow-water' = 'follow-fire'): ChangShengState {
  if (!Object.hasOwn(WUXING_CHANGSHENG_START, element)) throw new Error('五行无效：' + element);
  const start = element === '土' && earthRule === 'follow-water' ? '申' : WUXING_CHANGSHENG_START[element as Wuxing];
  const offset = (getBranchIndex(assertBranch(branch)) - getBranchIndex(start) + 12) % 12;
  return CHANGSHENG_ORDER[offset];
}

export type EarthRule = 'follow-fire' | 'follow-water' | 'independent';

/** 计算天干在地支上的十二长生状态；支持火土同宫（默认）、水土同宫及五行顺行口径。 */
export function getLifeStage(
  stem: string,
  branch: string,
  options: { earthRule?: EarthRule } = {},
): ChangShengState {
  const s = assertStem(stem);
  const b = assertBranch(branch);
  const targetIdx = EARTHLY_BRANCHES.indexOf(b);
  const rule = options.earthRule ?? 'follow-fire';

  if (rule === 'independent') {
    return getElementLifeStage(STEM_WUXING[s], b);
  }

  const table = rule === 'follow-water' ? STEM_CHANGSHENG_START_WATER : STEM_CHANGSHENG_START_FIRE;
  const { start, dir } = table[s];
  const startIdx = EARTHLY_BRANCHES.indexOf(start);
  const offset = dir === 1 ? (targetIdx - startIdx + 12) % 12 : (startIdx - targetIdx + 12) % 12;
  return CHANGSHENG_ORDER[offset];
}

export function isStemHe(a: string, b: string): boolean {
  return TIAN_GAN_HE[assertStem(a)].partner === assertStem(b);
}

export function getStemHeElement(a: string, b: string): Wuxing | null {
  const sa = assertStem(a);
  const sb = assertStem(b);
  return TIAN_GAN_HE[sa].partner === sb ? TIAN_GAN_HE[sa].wuxing : null;
}

export function isStemChong(a: string, b: string): boolean {
  return TIAN_GAN_CHONG[assertStem(a)] === assertStem(b);
}

export function isLiuhe(a: string, b: string): boolean {
  return LIUHE_MAP[assertBranch(a)] === assertBranch(b);
}

export function isLiuchong(a: string, b: string): boolean {
  return LIUCHONG_MAP[assertBranch(a)] === assertBranch(b);
}

export function isLiuhai(a: string, b: string): boolean {
  return LIUHAI_MAP[assertBranch(a)] === assertBranch(b);
}

export function isLiupo(a: string, b: string): boolean {
  return LIUPO_MAP[assertBranch(a)] === assertBranch(b);
}

export function getSanxingType(branch: string): SanxingType {
  return tables.SANXING_TYPES[assertBranch(branch)] as SanxingType;
}

export function getSanxingPairType(a: string, b: string): SanxingType | undefined {
  return isSanxing(a, b) ? getSanxingType(a) : undefined;
}

export function isSanxing(a: string, b: string): boolean {
  const ba = assertBranch(a);
  const bb = assertBranch(b);
  return BRANCH_SANXING[ba].includes(bb);
}

function matchBranchGroup(branches: readonly string[], groups: Record<string, readonly EarthlyBranch[]>): string | null {
  const unique = new Set(branches.map((branch) => assertBranch(branch)));
  for (const [name, members] of Object.entries(groups)) {
    if (members.every((m) => unique.has(m))) return name;
  }
  return null;
}

export function isSanhe(branches: readonly string[]): string | null {
  return matchBranchGroup(branches, SANHE_GROUPS);
}

export interface SanheRelation {
  kind: '全三合' | '生旺半合' | '旺墓半合' | '拱合';
  element: Wuxing;
  bureau: string;
}

/** 完整三合优先，其次取含中神的半合，最后才取两端拱合。 */
export function classifySanheRelation(branches: readonly string[]): SanheRelation | null {
  return findSanheRelation(branches, true);
}

const sanheGroups = Object.entries(SANHE_GROUPS);
function findSanheRelation(branches: readonly string[], acceptFull: boolean): SanheRelation | null {
  const unique = new Set(branches.map((branch) => assertBranch(branch)));
  let partial: SanheRelation | null = null;
  for (const [bureau, [birth, cardinal, tomb]] of sanheGroups) {
    const b = unique.has(birth), c = unique.has(cardinal), t = unique.has(tomb);
    const element = SANHE_WUXING[bureau];
    if (b && c && t) {
      if (acceptFull) return { kind: '全三合', element, bureau };
      continue;
    }
    if (c && (b || t) && (!partial || partial.kind === '拱合')) {
      partial = { kind: b ? '生旺半合' : '旺墓半合', element, bureau };
    } else if (b && t && !partial) {
      partial = { kind: '拱合', element, bureau };
    }
  }
  return partial;
}

export function isHalfSanhe(branches: readonly string[], options?: { allowGongHe?: boolean }): string | null {
  const relation = findSanheRelation(branches, false);
  if (!relation || (relation.kind === '拱合' && !options?.allowGongHe)) return null;
  return relation.bureau;
}

export function isSanhui(branches: readonly string[]): string | null {
  return matchBranchGroup(branches, SANHUI_GROUPS);
}

export function getHiddenStems(branch: string): HeavenlyStem[] {
  return [...BRANCH_HIDDEN_STEMS[assertBranch(branch)]];
}

export function getHiddenMainStem(branch: string): HeavenlyStem {
  return BRANCH_HIDDEN_STEMS[assertBranch(branch)][0];
}

export function getHiddenMediumStem(branch: string): HeavenlyStem | undefined {
  return BRANCH_HIDDEN_STEMS[assertBranch(branch)][1];
}

export function getHiddenResidualStem(branch: string): HeavenlyStem | undefined {
  return BRANCH_HIDDEN_STEMS[assertBranch(branch)][2];
}

export type WuxingRelation = '比和' | '生' | '被生' | '克' | '被克';
export type SixRelative = '兄弟' | '子孙' | '父母' | '妻财' | '官鬼';

const SIX_RELATIVE_BY_RELATION: Record<WuxingRelation, SixRelative> = {
  比和: '兄弟',
  生: '子孙',
  被生: '父母',
  克: '妻财',
  被克: '官鬼',
};

export function tryGetElementRelation(source: string, target: string): WuxingRelation | undefined {
  if (!Object.hasOwn(SHENG_MAP, source) || !Object.hasOwn(SHENG_MAP, target)) return undefined;
  if (source === target) return '比和';
  if (SHENG_MAP[source as Wuxing] === target) return '生';
  if (SHENG_MAP[target as Wuxing] === source) return '被生';
  return KE_MAP[source as Wuxing] === target ? '克' : '被克';
}

export function getElementRelation(source: string, target: string): WuxingRelation {
  const relation = tryGetElementRelation(source, target);
  if (!relation) throw new Error(`五行生克参数无效：${source || '空'} -> ${target || '空'}`);
  return relation;
}

export function getSixRelative(dayElement: string | undefined, targetElement: string | undefined): SixRelative | '' {
  if (!dayElement || !targetElement) return '';
  const relation = tryGetElementRelation(dayElement, targetElement);
  return relation ? SIX_RELATIVE_BY_RELATION[relation] : '';
}

export function isSheng(source: string, target: string): boolean {
  return Object.hasOwn(SHENG_MAP, source) && SHENG_MAP[source as Wuxing] === target;
}

export function isKe(source: string, target: string): boolean {
  return Object.hasOwn(KE_MAP, source) && KE_MAP[source as Wuxing] === target;
}

/** 按月令五行定旺相休囚死（旺=同令，相=令生我，休=我生令，囚=我克令，死=令克我）。 */
export function getElementSeasonState(monthElement: string, element: string): '旺' | '相' | '休' | '囚' | '死' {
  const relation = tryGetElementRelation(monthElement, element);
  if (!relation) throw new Error(`无法确定月令五行状态：${monthElement}/${element}`);
  if (relation === '比和') return '旺';
  if (relation === '生') return '相';
  if (relation === '被生') return '休';
  if (relation === '被克') return '囚';
  return '死';
}

/** 按月令地支本气定五行旺相休囚死（旺=同令，相=令生我，休=我生令，囚=我克令，死=令克我）。 */
export function getSeasonState(element: string, month: string): '旺' | '相' | '休' | '囚' | '死' {
  return getElementSeasonState(getBranchWuxing(month), element);
}

/**
 * 统计一组干支的五行分布（支持单字天干/地支或双字干支）。
 * @param options.weightHidden 为 true 时，地支按藏干权重计入（本气 1、中气 0.5、余气 0.3）；否则按地支本气五行计 1。
 */
export function tallyWuxing(
  items: readonly string[],
  options: { weightHidden?: boolean } = {},
): Record<Wuxing, number> {
  // 以十分之一为单位整数累加，避免浮点精度误差
  const tenths: Record<Wuxing, number> = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  const weights = [10, 5, 3];

  const addToken = (token: string) => {
    if (Object.hasOwn(STEM_WUXING, token)) {
      tenths[STEM_WUXING[token as HeavenlyStem]] += 10;
      return;
    }
    if (Object.hasOwn(BRANCH_WUXING, token)) {
      const branch = token as EarthlyBranch;
      if (options.weightHidden) {
        BRANCH_HIDDEN_STEMS[branch].forEach((stem, i) => {
          tenths[STEM_WUXING[stem]] += weights[i] ?? 3;
        });
      } else {
        tenths[BRANCH_WUXING[branch]] += 10;
      }
    }
  };

  for (const item of items) {
    if (item.length === 2 && Object.hasOwn(NAYIN_MAP, item)) {
      addToken(item[0]);
      addToken(item[1]);
    } else {
      addToken(item);
    }
  }

  return {
    木: tenths.木 / 10,
    火: tenths.火 / 10,
    土: tenths.土 / 10,
    金: tenths.金 / 10,
    水: tenths.水 / 10,
  };
}

export interface WuxingStrengthProfile {
  counts: Record<Wuxing, number>;
  dominant: Wuxing;
  dominantElements: Wuxing[];
  weakest: Wuxing;
  weakestElements: Wuxing[];
  lacking: Wuxing[];
}

export function getWuxingStrengthProfile(
  items: readonly string[],
  options: { weightHidden?: boolean } = { weightHidden: true },
): WuxingStrengthProfile {
  const counts = tallyWuxing(items, options);
  let max = -Infinity;
  let min = Infinity;
  for (const w of WUXING) {
    if (counts[w] > max) max = counts[w];
    if (counts[w] < min) min = counts[w];
  }
  const dominantElements = WUXING.filter((w) => counts[w] === max);
  const weakestElements = WUXING.filter((w) => counts[w] === min);
  const lacking = WUXING.filter((w) => counts[w] === 0);
  return {
    counts,
    dominant: dominantElements[0],
    dominantElements,
    weakest: weakestElements[0],
    weakestElements,
    lacking,
  };
}
