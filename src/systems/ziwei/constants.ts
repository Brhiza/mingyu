import catalog from './data/constants-catalog.json';
import rules from './data/star-rules.json';
import { freezeJsonValue } from '../../core/json-value';
import starBrightness from './data/star-brightness.json';
import auxiliaryStarBrightness from './data/auxiliary-star-brightness.json';
import type {
  Brightness,
  BrightnessSchool,
  EarthlyBranch,
  FiveElementsClass,
  HeavenlyStem,
  Mutagen,
  MutagenTable,
  ScopeName,
  StarType,
  YinYang,
} from './types';

import { HEAVENLY_STEMS as stems, EARTHLY_BRANCHES as branches, getMonthStemIndex } from '../shared/ganzhi-constants';
import { civilShichenHours } from '../shared/shichen';

export const HEAVENLY_STEMS: readonly HeavenlyStem[] = stems;
export const EARTHLY_BRANCHES: readonly EarthlyBranch[] = branches;

export const PALACE_NAMES: readonly string[] = rules.PALACE_NAMES;

export const ZODIAC_BY_BRANCH: Record<EarthlyBranch, string> = rules.ZODIAC_BY_BRANCH;

export const CHINESE_TIME: readonly string[] = rules.CHINESE_TIME;

const clockLabel = (hour: number) => `${String(hour % 24).padStart(2, '0')}:00`;
export const TIME_RANGE: readonly string[] = CHINESE_TIME.map((_, index) => {
  const { startHour, endHour } = civilShichenHours(index);
  return `${clockLabel(startHour)}~${clockLabel(endHour)}`;
});

/** 五虎遁：年干起寅首月干 */
export const TIGER_RULE = Object.fromEntries(HEAVENLY_STEMS.map((stem, index) =>
  [stem, HEAVENLY_STEMS[getMonthStemIndex(index, 0)]])) as Record<HeavenlyStem, HeavenlyStem>;

export const FIVE_ELEMENTS_CLASS_VALUE: Record<FiveElementsClass, number> = rules.classValue;

export const FIVE_ELEMENTS_CLASS_BY_SUM: readonly FiveElementsClass[] = catalog.FIVE_ELEMENTS_CLASS_BY_SUM as readonly FiveElementsClass[];

export const MUTAGEN_LABELS: readonly Mutagen[] = catalog.MUTAGEN_LABELS as readonly Mutagen[];

/** 十天干四化表（通行/飞星主流）：禄、权、科、忌 */
type StemMutagenRow = readonly [string, string, string, string];
export const STEM_MUTAGENS = Object.fromEntries(HEAVENLY_STEMS.map((stem) => {
  const [lu, quan, ke, ji] = rules.STEM_MUTAGENS[stem];
  return [stem, [lu, quan, ke, ji] as const] as const;
})) as Record<HeavenlyStem, StemMutagenRow>;

/** 多流派十天干四化，异表仅覆盖与通行表不同的天干。 */
const otherMutagenTables = Object.entries(rules.mutagenOverrides).map(([school, overrides]) =>
  [school, { ...STEM_MUTAGENS, ...overrides }] as const);
export const STEM_MUTAGENS_BY_SCHOOL = Object.fromEntries([
  ['default', STEM_MUTAGENS], ...otherMutagenTables,
]) as Record<MutagenTable, Record<HeavenlyStem, StemMutagenRow>>;

export const BRANCH_META: Record<EarthlyBranch, { yinYang: YinYang; soul: string; body: string }> = rules.BRANCH_META as Record<EarthlyBranch, { yinYang: YinYang; soul: string; body: string }>;

/**
 * 引擎现行数字化庙旺表。覆盖十四主星、昌曲、火铃羊陀，寅宫起至丑宫止。
 * 与 iztro 现代排盘表大体同系，保留本引擎既有差值；古籍《星垣论》及中州星表供校勘。
 * 空串为本表未赋档。左右、魁钺、空劫等未设行，沿用引擎现行处理。
 */
export const STAR_BRIGHTNESS: Record<string, readonly Brightness[]> = starBrightness as Record<string, readonly Brightness[]>;

/** 补全六吉（左右魁钺）、六煞余星（空劫）及禄存天马的十二宫庙旺表（寅宫起索引 0），与主表 20 星合为 28 星完整亮度体系。 */
export const AUXILIARY_STAR_BRIGHTNESS: Record<string, readonly Brightness[]> = auxiliaryStarBrightness as Record<string, readonly Brightness[]>;

/** 流派差异庙旺校勘表，仅覆盖与现行主表不同的星宫（寅宫起索引 0）。 */
export const STAR_BRIGHTNESS_OVERRIDES: Record<
  Exclude<BrightnessSchool, 'default'>,
  Record<string, Partial<Record<number, Brightness>>>
> = {
  quanshu: {
    紫微: { 0: '庙', 6: '庙', 10: '庙' },
    天机: { 2: '庙', 8: '庙' },
    天同: { 0: '旺', 4: '不', 5: '陷' },
    太阴: { 6: '旺' },
    巨门: { 5: '陷', 11: '陷' },
    文曲: { 4: '庙' },
    左辅: { 9: '平' },
    右弼: { 9: '平' },
  },
  zhongzhou: {
    文昌: { 1: '平', 7: '利' },
    文曲: { 1: '利', 4: '陷' },
    天府: { 1: '平' },
    天相: { 11: '得' },
  },
};

/** 校勘只描述可核对的档位，安星与四化流派选项沿用这张庙旺表。 */
export const STAR_BRIGHTNESS_METADATA = freezeJsonValue({
  id: 'mingyu-ziwei-brightness-v1',
  base: '命语现行数字化庙旺表（与 iztro 现代排盘表大体同系，含命语差值）',
  branchOrder: [...EARTHLY_BRANCHES.slice(2), ...EARTHLY_BRANCHES.slice(0, 2)],
  grades: ['庙', '旺', '得', '利', '平', '不', '陷'] as const,
  ungraded: '',
  coverage: { majorStars: 14, gradedMinorStars: ['文昌', '文曲', '火星', '铃星', '擎羊', '陀罗'] },
  references: {
    quanshu: '《紫微斗数全书》卷一〈星垣论〉',
    zhongzhou: '王亭之《紫微斗数讲义·安星法》生时星曜庙陷表',
    iztro: 'iztro src/data/stars.ts',
  },
  comparisons: [
    { star: '文曲', branch: '午', engine: STAR_BRIGHTNESS.文曲[4], quanshu: '庙', zhongzhou: '陷', iztro: '陷' },
    { star: '文昌', branch: '卯', engine: STAR_BRIGHTNESS.文昌[1], zhongzhou: '平', iztro: '利' },
    { star: '太阴', branch: '酉', engine: STAR_BRIGHTNESS.太阴[7], quanshu: '旺', zhongzhou: '旺', iztro: '旺' },
    { star: '太阳', branch: '戌', engine: STAR_BRIGHTNESS.太阳[8], quanshu: '陷', zhongzhou: '陷', iztro: '陷' },
    { star: '太阳', branch: '午', engine: STAR_BRIGHTNESS.太阳[4], quanshu: '庙', zhongzhou: '庙', iztro: '庙' },
    { star: '太阳', branch: '酉', engine: STAR_BRIGHTNESS.太阳[7], quanshu: '平', zhongzhou: '平', iztro: '平' },
  ],
} as const);

export const CHANGSHENG_12_STARS: readonly string[] = rules.CHANGSHENG_12_STARS;

export const BOSHI_12_STARS: readonly string[] = rules.BOSHI_12_STARS;

export const SUIQIAN_12_STARS_DEFAULT: readonly string[] = rules.SUIQIAN_12_STARS_DEFAULT;

export const SUIQIAN_12_STARS_ZHONGZHOU: readonly string[] = rules.SUIQIAN_12_STARS_ZHONGZHOU;

export const JIANGQIAN_12_STARS: readonly string[] = rules.JIANGQIAN_12_STARS;

export const ZIWEI_GOOD_AUX_STARS = new Set(['文昌', '文曲', '左辅', '右弼', '天魁', '天钺', '禄存', '天马']);
export const ZIWEI_FOUR_MALEFICS = ['火星', '铃星', '擎羊', '陀罗'] as const;
export const ZIWEI_KONG_JIE_STARS = ['地空', '地劫'] as const;
export const ZIWEI_SHA_AUX_STARS: ReadonlySet<string> = new Set([...ZIWEI_FOUR_MALEFICS, ...ZIWEI_KONG_JIE_STARS]);
export const ZIWEI_VOID_STARS = new Set(['地空', '地劫', '空亡', '截空', '旬空']);

export type HoroscopeStarKey =
  | 'tiankui' | 'tianyue' | 'wenchang' | 'wenqu' | 'lucun'
  | 'qingyang' | 'tuoluo' | 'tianma' | 'hongluan' | 'tianxi';

export const HOROSCOPE_STAR_META: Record<
  Exclude<ScopeName, 'origin'>,
  Record<HoroscopeStarKey, { name: string; type: StarType }>
> = Object.fromEntries(Object.entries(rules.horoscope.prefixes).map(([scope, prefix]) =>
  [scope, Object.fromEntries(rules.horoscope.stars.map(({ key, suffix, type }) =>
    [key, { name: prefix + suffix, type }]))],
)) as Record<Exclude<ScopeName, 'origin'>, Record<HoroscopeStarKey, { name: string; type: StarType }>>;
