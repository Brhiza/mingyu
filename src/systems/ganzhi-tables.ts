/**
 * @file 干支、五行与神煞常量查找表
 * @description 统一从 data/ganzhi.json 导出只读常量表及天干/地支/六十甲子校验原语。
 */

import tables from './data/ganzhi.json';
import {
  HEAVENLY_STEMS,
  EARTHLY_BRANCHES,
  SIXTY_CYCLE,
  SIXTY_CYCLE_INDEX,
  type HeavenlyStem,
  type EarthlyBranch,
} from './shared/ganzhi-constants';

export { HEAVENLY_STEMS, EARTHLY_BRANCHES, SIXTY_CYCLE, type HeavenlyStem, type EarthlyBranch } from './shared/ganzhi-constants';

export const WUXING = ['木', '火', '土', '金', '水'] as const;
export type Wuxing = (typeof WUXING)[number];
export const VALID_WUXING = new Set<string>(WUXING);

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
export const STEM_CHANGSHENG_START_FIRE: Record<HeavenlyStem, { start: EarthlyBranch; dir: 1 | -1 }> =
  tables.STEM_CHANGSHENG_START_FIRE as typeof STEM_CHANGSHENG_START_FIRE;

/** 水土同宫长生起支表（戊随壬起申，己随癸起卯） */
export const STEM_CHANGSHENG_START_WATER: Record<HeavenlyStem, { start: EarthlyBranch; dir: 1 | -1 }> =
  { ...STEM_CHANGSHENG_START_FIRE, ...tables.STEM_CHANGSHENG_START_WATER } as typeof STEM_CHANGSHENG_START_FIRE;

/** 五行长生起支（不分阴阳均顺行，火土同宫） */
export const WUXING_CHANGSHENG_START: Record<Wuxing, EarthlyBranch> =
  tables.WUXING_CHANGSHENG_START as typeof WUXING_CHANGSHENG_START;

export const TIAN_GAN_HE: Record<HeavenlyStem, { partner: HeavenlyStem; wuxing: Wuxing }> =
  tables.TIAN_GAN_HE as typeof TIAN_GAN_HE;
export const TIAN_GAN_CHONG: Partial<Record<HeavenlyStem, HeavenlyStem>> =
  tables.TIAN_GAN_CHONG as typeof TIAN_GAN_CHONG;

export const LIUHE_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUHE_MAP as typeof LIUHE_MAP;
export const LIUHE_WUXING: Record<EarthlyBranch, Wuxing> = tables.LIUHE_WUXING as typeof LIUHE_WUXING;
export const SANHE_GROUPS: Record<string, readonly EarthlyBranch[]> = tables.SANHE_GROUPS as typeof SANHE_GROUPS;
export const SANHE_WUXING: Record<string, Wuxing> = tables.SANHE_WUXING as typeof SANHE_WUXING;
export const SANHUI_GROUPS: Record<string, readonly EarthlyBranch[]> = tables.SANHUI_GROUPS as typeof SANHUI_GROUPS;
export const LIUCHONG_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUCHONG_MAP as typeof LIUCHONG_MAP;
export const ANHE_MAP: Partial<Record<EarthlyBranch, EarthlyBranch>> = tables.ANHE_MAP as typeof ANHE_MAP;
export const LIUHAI_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUHAI_MAP as typeof LIUHAI_MAP;
export const LIUPO_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.LIUPO_MAP as typeof LIUPO_MAP;

/** 三刑递刑映射（子卯互刑，寅巳申三刑，丑戌未三刑，辰午酉亥自刑） */
export const SANXING_MAP: Record<EarthlyBranch, EarthlyBranch> = tables.SANXING_MAP as typeof SANXING_MAP;
export const BRANCH_SANXING: Record<EarthlyBranch, readonly EarthlyBranch[]> = tables.BRANCH_SANXING as typeof BRANCH_SANXING;
export const SANXING_TYPES = tables.SANXING_TYPES;
export type SanxingType = '无礼之刑' | '无恩之刑' | '恃势之刑' | '自刑';

/** 地支藏干（首项为本气，次为中气，末为余气） */
export const BRANCH_HIDDEN_STEMS: Record<EarthlyBranch, readonly HeavenlyStem[]> =
  tables.BRANCH_HIDDEN_STEMS as typeof BRANCH_HIDDEN_STEMS;

export const SHENG_MAP: Record<Wuxing, Wuxing> = tables.SHENG_MAP as typeof SHENG_MAP;
export const KE_MAP: Record<Wuxing, Wuxing> = tables.KE_MAP as typeof KE_MAP;

function inverseElements(mapping: Record<Wuxing, Wuxing>): Record<Wuxing, Wuxing> {
  // 对外仍按木火土金水枚举，避免生克循环次序影响并列结果。
  return Object.fromEntries(WUXING.map(target =>
    [target, WUXING.find(source => mapping[source] === target)!],
  )) as Record<Wuxing, Wuxing>;
}

/** 生我者（印星五行反查表） */
export const SHENG_BY_MAP = inverseElements(SHENG_MAP);

/** 克我者（官杀五行反查表） */
export const KE_BY_MAP = inverseElements(KE_MAP);

/** 二十四节气中十二节气（月令建寅起）对应的月序（0=寅月..11=丑月）。 */
export const JIE_TERM_MONTH_INDEX: Readonly<Record<string, number>> = tables.JIE_TERM_MONTH_INDEX;

export function isStem(value: string): value is HeavenlyStem {
  return Object.hasOwn(STEM_WUXING, value);
}

export function isBranch(value: string): value is EarthlyBranch {
  return Object.hasOwn(BRANCH_WUXING, value);
}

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
