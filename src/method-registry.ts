import { METHOD_FAMILY, METHOD_META, methodIds, type Method, type MethodCategoryId, type MethodFamily, type MethodMetadata } from './method-meta';

export { METHOD_FAMILY, METHOD_META, type MethodCategoryId, type MethodFamily, type MethodMetadata } from './method-meta';

export type MethodWith<K extends keyof MethodMetadata, Value = unknown> = {
  [M in Method]: (typeof METHOD_META)[M] extends Record<K, Value> ? M : never;
}[Method];

export function methodsWith<K extends keyof MethodMetadata>(key: K): MethodWith<K>[] {
  return methodIds.filter((id): id is MethodWith<K> => key in METHOD_META[id]);
}

export interface MethodCategoryGroup {
  id: MethodCategoryId;
  label: string;
  labelEn: string;
  methods: readonly Method[];
}

/** MCP Router、Web Agent 与全局设置使用的展示分类。 */
const methodCategories = [
  {
    id: 'mingli',
    label: '命理合参',
    labelEn: 'BaZi & Natal Destiny',
  },
  {
    id: 'ziwei-astro',
    label: '紫微星象',
    labelEn: 'Zi Wei Dou Shu & Astrology',
  },
  {
    id: 'qimen-liuren',
    label: '奇门六壬',
    labelEn: 'Qi Men, Liu Ren & Three Styles',
  },
  {
    id: 'divination',
    label: '占卜灵签',
    labelEn: 'I Ching, Tarot & Divination',
  },
  {
    id: 'fengshui',
    label: '风水择日',
    labelEn: 'Feng Shui & Date Selection',
  },
  {
    id: 'name-classics',
    label: '姓名典籍',
    labelEn: 'Chinese Naming & Classics',
  },
] as const satisfies readonly Omit<MethodCategoryGroup, 'methods'>[];

export const METHOD_CATEGORY_GROUPS: readonly MethodCategoryGroup[] = methodCategories.map((category) => ({
  ...category,
  methods: methodIds.filter((id) => METHOD_META[id].category === category.id)
    .sort((left, right) => METHOD_META[left].categoryOrder - METHOD_META[right].categoryOrder),
}));

export const METHOD_CATEGORY_IDS: readonly MethodCategoryId[] = METHOD_CATEGORY_GROUPS.map((g) => g.id);

const familyEntries = Object.entries(METHOD_FAMILY) as [Method, MethodFamily][];

function methodsIn(...families: MethodFamily[]): ReadonlySet<Method> {
  return new Set(families.flatMap((family) =>
    familyEntries.filter(([, assigned]) => assigned === family).map(([method]) => method),
  ));
}

/** 明确不支持古籍经典片段附带（includeClassics）的方法集合 */
export const NON_CLASSICS_METHODS = methodsIn(
  'random-divination', 'naming', 'number-energy', 'instant',
  'calendar', 'character-query', 'bazi-reverse', 'zhouyi', 'human-design', 'maya', 'runes', 'chinese-cards',
);

/** 已有专属交付格式、不自动叠套通用算命框架的方法集合 */
export const AUTO_SKIP_FRAMEWORK_METHODS = methodsIn(
  'zhouyi', 'calendar', 'character-query', 'bazi-reverse', 'western-astro-range', 'qizheng-range',
);

export const BAZI_METHODS = methodsIn('bazi');
export const ZIWEI_METHODS = methodsIn('ziwei');
export const MULTI_NATAL_METHODS = methodsIn('multi-natal');
export const WESTERN_ASTRO_METHODS = methodsIn('western-astro', 'western-astro-range');
export const QIZHENG_METHODS = methodsIn('qizheng', 'qizheng-range');
export const VEDIC_METHODS = methodsIn('vedic');
export const SUYAO_METHODS = methodsIn('suyao');
export const HUMAN_DESIGN_METHODS = methodsIn('human-design');
export const MAYA_METHODS = methodsIn('maya');
export const HORARY_METHODS = methodsIn('horary');
export const RUNES_METHODS = methodsIn('runes');
export const CHINESE_CARDS_METHODS = methodsIn('chinese-cards');
export const ASTROLOGY_METHODS = methodsIn('western-astro', 'western-astro-range', 'qizheng', 'qizheng-range', 'vedic', 'suyao', 'horary');
export const TRADITIONAL_DIVINATION_METHODS = methodsIn('liuyao', 'meihua', 'qimen', 'liuren', 'jinkoujue', 'xiaoliuren', 'taiyi', 'sanshan-shengbei');
export const CARD_SIGN_METHODS = methodsIn('card-sign');
export const FENGSHUI_METHODS = methodsIn('fengshui');
export const NAMING_METHODS = methodsIn('naming');
export const REFERENCE_LOOKUP_METHODS = methodsIn('calendar', 'zhouyi', 'character-query');
export const RANGE_COMPARE_METHODS = methodsIn('western-astro-range', 'qizheng-range', 'bazi-reverse');
export const MACRO_LUCK_METHODS = methodsIn('wuyun-liuqi', 'huangji-jingshi');

export const SYNASTRY_METHODS: ReadonlySet<Method> = new Set(
  familyEntries.map(([method]) => method).filter((method) => method.endsWith('-synastry')),
);
