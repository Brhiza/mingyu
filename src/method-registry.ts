import type { Method } from './schema';

export type MethodCategoryId =
  | 'mingli'
  | 'ziwei-astro'
  | 'qimen-liuren'
  | 'divination'
  | 'fengshui'
  | 'name-classics';

export interface MethodCategoryGroup {
  id: MethodCategoryId;
  label: string;
  labelEn: string;
  methods: readonly Method[];
}

/**
 * MCP Router、Web Agent 与全局设置使用的展示分类。
 */
export const METHOD_CATEGORY_GROUPS: readonly MethodCategoryGroup[] = [
  {
    id: 'mingli',
    label: '命理合参',
    labelEn: 'BaZi & Natal Destiny',
    methods: ['bazi', 'bazi-synastry', 'bazi-ziwei', 'bazi-reverse', 'minglu', 'fortune', 'instant', 'maya'],
  },
  {
    id: 'ziwei-astro',
    label: '紫微星象',
    labelEn: 'Zi Wei Dou Shu & Astrology',
    methods: ['ziwei', 'ziwei-synastry', 'qizheng', 'qizheng-range', 'astrolabe', 'astrolabe-range', 'astrolabe-synastry', 'vedic', 'suyao', 'human-design'],
  },
  {
    id: 'qimen-liuren',
    label: '奇门六壬',
    labelEn: 'Qi Men, Liu Ren & Three Styles',
    methods: ['qimen', 'qimen-lifetime', 'liuren', 'jinkoujue', 'xiaoliuren', 'taiyi'],
  },
  {
    id: 'divination',
    label: '占卜灵签',
    labelEn: 'I Ching, Tarot & Divination',
    methods: ['liuyao', 'meihua', 'tarot', 'lenormand', 'random-divination', 'ssgw', 'sanshan-shengbei', 'zhuge', 'runes', 'ziwei-cards', 'yapai', 'horary', 'number-energy'],
  },
  {
    id: 'fengshui',
    label: '风水择日',
    labelEn: 'Feng Shui & Date Selection',
    methods: ['bazhai', 'xuankong', 'residential', 'almanac', 'calendar'],
  },
  {
    id: 'name-classics',
    label: '姓名典籍',
    labelEn: 'Chinese Naming & Classics',
    methods: ['chinese-name', 'chinese-naming', 'zhouyi', 'character-query', 'wuyun-liuqi', 'huangji-jingshi'],
  },
];

export const METHOD_CATEGORY_IDS: readonly MethodCategoryId[] = METHOD_CATEGORY_GROUPS.map((g) => g.id);

export type MethodFamily =
  | 'bazi'
  | 'ziwei'
  | 'multi-natal'
  | 'western-astro'
  | 'western-astro-range'
  | 'qizheng'
  | 'qizheng-range'
  | 'vedic'
  | 'suyao'
  | 'human-design'
  | 'maya'
  | 'horary'
  | 'runes'
  | 'chinese-cards'
  | 'liuyao'
  | 'meihua'
  | 'qimen'
  | 'liuren'
  | 'jinkoujue'
  | 'xiaoliuren'
  | 'taiyi'
  | 'sanshan-shengbei'
  | 'qimen-lifetime'
  | 'card-sign'
  | 'fengshui'
  | 'naming'
  | 'calendar'
  | 'zhouyi'
  | 'character-query'
  | 'bazi-reverse'
  | 'wuyun-liuqi'
  | 'huangji-jingshi'
  | 'instant'
  | 'random-divination'
  | 'almanac'
  | 'number-energy';

/** 提示词规则与术数能力分组共用的体系归属。 */
export const METHOD_FAMILY = {
  bazi: 'bazi',
  'bazi-synastry': 'bazi',
  ziwei: 'ziwei',
  'ziwei-synastry': 'ziwei',
  'bazi-ziwei': 'multi-natal',
  minglu: 'multi-natal',
  fortune: 'multi-natal',
  astrolabe: 'western-astro',
  'astrolabe-synastry': 'western-astro',
  'astrolabe-range': 'western-astro-range',
  qizheng: 'qizheng',
  'qizheng-range': 'qizheng-range',
  vedic: 'vedic',
  suyao: 'suyao',
  'human-design': 'human-design',
  maya: 'maya',
  horary: 'horary',
  runes: 'runes',
  'ziwei-cards': 'chinese-cards',
  yapai: 'chinese-cards',
  liuyao: 'liuyao',
  meihua: 'meihua',
  qimen: 'qimen',
  liuren: 'liuren',
  jinkoujue: 'jinkoujue',
  xiaoliuren: 'xiaoliuren',
  taiyi: 'taiyi',
  'sanshan-shengbei': 'sanshan-shengbei',
  'qimen-lifetime': 'qimen-lifetime',
  tarot: 'card-sign',
  lenormand: 'card-sign',
  ssgw: 'card-sign',
  zhuge: 'card-sign',
  bazhai: 'fengshui',
  xuankong: 'fengshui',
  residential: 'fengshui',
  'chinese-name': 'naming',
  'chinese-naming': 'naming',
  calendar: 'calendar',
  zhouyi: 'zhouyi',
  'character-query': 'character-query',
  'bazi-reverse': 'bazi-reverse',
  'wuyun-liuqi': 'wuyun-liuqi',
  'huangji-jingshi': 'huangji-jingshi',
  instant: 'instant',
  'random-divination': 'random-divination',
  almanac: 'almanac',
  'number-energy': 'number-energy',
} satisfies Record<Method, MethodFamily>;

const familyEntries = Object.entries(METHOD_FAMILY) as [Method, MethodFamily][];

function methodsIn(...families: MethodFamily[]): ReadonlySet<Method> {
  return new Set(families.flatMap((family) =>
    familyEntries.filter(([, assigned]) => assigned === family).map(([method]) => method),
  ));
}

/** 明确不支持古籍经典片段附带（includeClassics）的方法集合 */
export const NON_CLASSICS_METHODS = methodsIn(
  'random-divination', 'sanshan-shengbei', 'naming', 'number-energy', 'instant',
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
