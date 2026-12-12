/**
 * 48 项内置术数的元数据。键序与 inputSchemas 一致，可在首屏独立于 Schema 和计算引擎加载。
 * order 定义各入口的展示顺序，缺少对应入口字段表示该术数不出现在该入口。
 */
export type MethodCategoryId =
  'mingli' | 'ziwei-astro' | 'qimen-liuren' | 'divination' | 'fengshui' | 'name-classics';
export type MethodFamily =
  'bazi' | 'ziwei' | 'multi-natal' | 'western-astro' | 'western-astro-range' | 'qizheng'
  | 'qizheng-range' | 'vedic' | 'suyao' | 'human-design' | 'maya' | 'horary'
  | 'runes' | 'chinese-cards' | 'liuyao' | 'meihua' | 'qimen' | 'liuren'
  | 'jinkoujue' | 'xiaoliuren' | 'taiyi' | 'sanshan-shengbei' | 'qimen-lifetime' | 'card-sign'
  | 'fengshui' | 'naming' | 'calendar' | 'zhouyi' | 'character-query' | 'bazi-reverse'
  | 'wuyun-liuqi' | 'huangji-jingshi' | 'instant' | 'random-divination' | 'almanac' | 'number-energy';

export type PersonalChartTabGroup = 'chinese' | 'astro' | 'modern' | 'aggregate';
export type CompatibilityChartTabGroup = Exclude<PersonalChartTabGroup, 'aggregate'>;
export type DivinationGroup = 'yijing' | 'shike' | 'oracle' | 'cards';
export type HomeInstantCastGroup = '常用占卜' | '宏观周期';
export type ShortcutGroup = '命盘' | '占卜' | '工具';

interface OrderedEntry {
  order: number;
  label?: string;
}

export interface MethodMetadata {
  label: string;
  shortLabel: string;
  enLabel: string;
  family: MethodFamily;
  category: MethodCategoryId;
  categoryOrder: number;
  /** 古籍选项；tier 同时提供用户可见的典籍档。 */
  classics?: 'option' | 'tier';
  personal?: OrderedEntry & { group: PersonalChartTabGroup };
  compatibility?: OrderedEntry & { group: CompatibilityChartTabGroup };
  divination?: {
    order: number;
    option?: OrderedEntry;
    center?: OrderedEntry & { group: DivinationGroup };
    standaloneOrder?: number;
  };
  homeInstant?: OrderedEntry & { group: HomeInstantCastGroup; default?: true };
  homeChart?: OrderedEntry & { hint: string };
  homeCardOrder?: number;
  shortcut?: OrderedEntry & { group: ShortcutGroup };
  utility?: OrderedEntry & { group: 'main' | 'name-char' };
}

function method<
  const Label extends string, const Short extends string, const English extends string,
  const Family extends MethodFamily, const Category extends MethodCategoryId, const Order extends number,
  const Extras extends Partial<MethodMetadata> = {},
>(label: Label, shortLabel: Short, enLabel: English, family: Family,
  category: Category, categoryOrder: Order, extras?: Extras) {
  return { label, shortLabel, enLabel, family, category, categoryOrder, ...extras } as Readonly<{
    label: Label; shortLabel: Short; enLabel: English; family: Family; category: Category; categoryOrder: Order;
  }> & Extras;
}

const classicsTier = { classics: 'tier' } as const;
const classicsOption = { classics: 'option' } as const;

export const METHOD_META = {
  instant: method('即时起盘', '即时盘', 'Instant Chart (Horary / Moment)', 'instant', 'mingli', 7),
  'random-divination': method('随机起卦', '随机起卦', 'Random Divination', 'random-divination', 'divination', 5),
  calendar: method('历法与天文', '历法', 'Chinese Almanac & Astronomical Calendar', 'calendar', 'fengshui', 5),
  zhouyi: method('周易经文', '周易', 'I Ching (Zhouyi Classics Lookup)', 'zhouyi', 'name-classics', 3, {
    shortcut: { order: 38, group: '工具' },
    utility: { order: 4, group: 'name-char' },
  }),
  'number-energy': method('数字能量', '数能', 'Number Energy (Eight Stars Numerology)', 'number-energy', 'divination', 13, {
    shortcut: { order: 39, group: '工具' },
    utility: { order: 4, group: 'main' },
    homeCardOrder: 4,
  }),
  'character-query': method('汉字查询', '查字', 'Chinese Character & Kangxi Dictionary', 'character-query', 'name-classics', 4, {
    shortcut: { order: 37, group: '工具' },
    utility: { order: 3, group: 'name-char', label: '汉字字典' },
  }),
  'chinese-name': method('姓名分析', '姓名', 'Chinese Name Analysis', 'naming', 'name-classics', 1, {
    shortcut: { order: 35, group: '工具' },
    utility: { order: 1, group: 'name-char', label: '姓名五格' },
  }),
  'chinese-naming': method('中文起名', '起名', 'Chinese Baby Naming', 'naming', 'name-classics', 2, {
    shortcut: { order: 36, group: '工具' },
    utility: { order: 2, group: 'name-char', label: '起名方案' },
  }),
  'bazi-reverse': method('四柱反推', '四柱反推', 'BaZi Four Pillars Reverse Lookup', 'bazi-reverse', 'mingli', 4),
  tarot: method('塔罗', '塔罗', 'Tarot', 'card-sign', 'divination', 3, {
    ...classicsOption,
    divination: { order: 10, option: { order: 12, label: '塔罗占卜' }, center: { order: 10, group: 'cards', label: '塔罗占卜' } },
    homeInstant: { order: 7, group: '常用占卜', default: true },
    shortcut: { order: 20, group: '占卜', label: '塔罗自选牌阵' },
  }),
  lenormand: method('雷诺曼', '雷诺曼', 'Lenormand', 'card-sign', 'divination', 4, {
    ...classicsOption,
    divination: { order: 11, option: { order: 13, label: '雷诺曼牌' }, center: { order: 11, group: 'cards' } },
    homeInstant: { order: 8, group: '常用占卜', default: true },
    shortcut: { order: 21, group: '占卜', label: '雷诺曼牌' },
  }),
  xiaoliuren: method('小六壬', '小六壬', 'Xiao Liu Ren (Little Six Ren)', 'xiaoliuren', 'qimen-liuren', 5, {
    ...classicsTier,
    divination: { order: 7, option: { order: 7 }, center: { order: 6, group: 'shike' } },
    homeInstant: { order: 5, group: '常用占卜', default: true },
    shortcut: { order: 18, group: '占卜' },
  }),
  ssgw: method('三山国王灵签', '三山灵签', 'Three Mountain Kings Oracle Lots (92 Lots)', 'card-sign', 'divination', 6, {
    ...classicsOption,
    divination: { order: 12, option: { order: 9 }, center: { order: 8, group: 'oracle', label: '三山灵签' } },
    homeInstant: { order: 9, group: '常用占卜', label: '三山灵签', default: true },
    shortcut: { order: 22, group: '占卜' },
  }),
  'sanshan-shengbei': method('三山圣筶', '三山圣筶', 'Three Mountain Kings Shengbei (81 Ternary Divination)', 'sanshan-shengbei', 'divination', 7, {
    ...classicsOption,
    divination: { order: 13, option: { order: 10 }, center: { order: 9, group: 'oracle' } },
    homeInstant: { order: 10, group: '常用占卜', default: true },
    shortcut: { order: 23, group: '占卜' },
  }),
  zhuge: method('诸葛神数', '诸葛', 'Zhuge Shenshu (384 Oracle Verses)', 'card-sign', 'divination', 8, {
    ...classicsOption,
    divination: { order: 14, option: { order: 11 }, standaloneOrder: 4 },
    homeInstant: { order: 11, group: '常用占卜', default: true },
    shortcut: { order: 27, group: '占卜' },
  }),
  runes: method('卢恩符文', '卢恩', 'Elder Futhark Runes', 'runes', 'divination', 9, {
    divination: { order: 15, option: { order: 14 }, center: { order: 12, group: 'cards' } },
    homeInstant: { order: 12, group: '常用占卜' },
    shortcut: { order: 28, group: '占卜' },
  }),
  'ziwei-cards': method('紫微牌', '紫微牌', 'Zi Wei Star Cards (28-Card Oracle)', 'chinese-cards', 'divination', 10, {
    divination: { order: 16, option: { order: 15 }, center: { order: 13, group: 'cards' } },
    homeInstant: { order: 13, group: '常用占卜' },
    shortcut: { order: 29, group: '占卜' },
  }),
  yapai: method('牙牌神数', '牙牌', 'Ya Pai Shen Shu (32 Traditional Domino Tiles)', 'chinese-cards', 'divination', 11, {
    divination: { order: 17, option: { order: 16 }, center: { order: 14, group: 'cards', label: '牙牌' } },
    homeInstant: { order: 14, group: '常用占卜' },
    shortcut: { order: 30, group: '占卜' },
  }),
  horary: method('卜卦占星', '卜卦星盘', 'Classical Horary Astrology', 'horary', 'divination', 12, {
    ...classicsTier,
    divination: { order: 18, option: { order: 8 }, center: { order: 7, group: 'shike' } },
    homeInstant: { order: 15, group: '常用占卜' },
    shortcut: { order: 31, group: '占卜' },
  }),
  'wuyun-liuqi': method('五运六气', '运气', 'Wu Yun Liu Qi (Five Movements & Six Qi)', 'wuyun-liuqi', 'name-classics', 5, {
    ...classicsTier,
    divination: { order: 9, option: { order: 18 }, standaloneOrder: 3 },
    homeInstant: { order: 18, group: '宏观周期' },
    shortcut: { order: 26, group: '占卜' },
    homeCardOrder: 6,
  }),
  'huangji-jingshi': method('皇极经世', '皇极', 'Huangji Jingshi (Book of Supreme World Ordering)', 'huangji-jingshi', 'name-classics', 6, {
    ...classicsTier,
    divination: { order: 8, option: { order: 17 }, standaloneOrder: 2 },
    homeInstant: { order: 17, group: '宏观周期' },
    shortcut: { order: 25, group: '占卜' },
    homeCardOrder: 5,
  }),
  jinkoujue: method('金口诀', '金口诀', 'Da Liu Ren Jin Kou Jue', 'jinkoujue', 'qimen-liuren', 4, {
    ...classicsTier,
    divination: { order: 5, option: { order: 6 }, center: { order: 5, group: 'shike' } },
    homeInstant: { order: 6, group: '常用占卜', default: true },
    shortcut: { order: 19, group: '占卜' },
  }),
  liuren: method('大六壬', '大六壬', 'Da Liu Ren', 'liuren', 'qimen-liuren', 3, {
    ...classicsTier,
    divination: { order: 4, option: { order: 4 }, center: { order: 4, group: 'shike' } },
    homeInstant: { order: 1, group: '常用占卜', default: true },
    shortcut: { order: 14, group: '占卜' },
  }),
  meihua: method('梅花易数', '梅花', 'Mei Hua Yi Shu (Plum Blossom Numerology)', 'meihua', 'divination', 2, {
    ...classicsTier,
    divination: { order: 2, option: { order: 2 }, center: { order: 2, group: 'yijing' } },
    homeInstant: { order: 4, group: '常用占卜', default: true },
    shortcut: { order: 17, group: '占卜' },
  }),
  liuyao: method('六爻', '六爻', 'Liu Yao (I Ching Six Lines Divination)', 'liuyao', 'divination', 1, {
    ...classicsTier,
    divination: { order: 1, option: { order: 1 }, center: { order: 1, group: 'yijing' } },
    homeInstant: { order: 3, group: '常用占卜', default: true },
    shortcut: { order: 16, group: '占卜', label: '六爻手动起卦' },
  }),
  taiyi: method('太乙神数', '太乙', 'Tai Yi Shen Shu', 'taiyi', 'qimen-liuren', 6, {
    ...classicsTier,
    divination: { order: 6, option: { order: 5 }, standaloneOrder: 1 },
    homeInstant: { order: 16, group: '常用占卜', default: true },
    shortcut: { order: 24, group: '占卜' },
  }),
  qimen: method('奇门遁甲', '奇门', 'Qi Men Dun Jia', 'qimen', 'qimen-liuren', 1, {
    ...classicsTier,
    divination: { order: 3, option: { order: 3 }, center: { order: 3, group: 'shike' } },
    homeInstant: { order: 2, group: '常用占卜', default: true },
    shortcut: { order: 15, group: '占卜' },
  }),
  'qimen-lifetime': method('奇门终身局', '奇门', 'Qi Men Dun Jia Natal / Lifetime Chart', 'qimen-lifetime', 'qimen-liuren', 2, {
    ...classicsTier,
    personal: { order: 4, group: 'chinese' },
    homeChart: { order: 9, hint: '奇门终身局排盘', label: '奇门终身' },
    shortcut: { order: 10, group: '命盘', label: '奇门终身' },
  }),
  bazi: method('八字排盘', '八字', 'BaZi (Four Pillars of Destiny)', 'bazi', 'mingli', 1, {
    ...classicsTier,
    personal: { order: 1, group: 'chinese', label: '八字' },
    homeChart: { order: 1, hint: '四柱八字命盘' },
    shortcut: { order: 2, group: '命盘' },
  }),
  'bazi-synastry': method('八字双人合盘', '八字', 'BaZi Synastry (Compatibility)', 'bazi', 'mingli', 2, {
    ...classicsTier,
    compatibility: { order: 1, group: 'chinese', label: '八字合盘' },
  }),
  bazhai: method('八宅', '八宅', 'Ba Zhai (Eight Mansions Feng Shui)', 'fengshui', 'fengshui', 1, classicsTier),
  xuankong: method('玄空飞星', '飞星', 'Xuan Kong Flying Stars Feng Shui', 'fengshui', 'fengshui', 2, classicsTier),
  residential: method('阳宅风水', '阳宅', 'Residential Feng Shui (Ba Zhai + Flying Stars)', 'fengshui', 'fengshui', 3, {
    ...classicsTier,
    shortcut: { order: 33, group: '工具' },
    utility: { order: 2, group: 'main' },
    homeCardOrder: 2,
  }),
  almanac: method('黄历择日', '择日', 'Chinese Almanac Date Selection (Ze Ri)', 'almanac', 'fengshui', 4, {
    ...classicsTier,
    divination: { order: 20, option: { order: 19, label: '万年历' } },
    shortcut: { order: 32, group: '工具' },
    utility: { order: 1, group: 'main', label: '万年历' },
    homeCardOrder: 1,
  }),
  qizheng: method('七政四余', '七政', 'Qi Zheng Si Yu (Seven Governors & Four Remainders)', 'qizheng', 'ziwei-astro', 3, {
    ...classicsTier,
    personal: { order: 3, group: 'chinese' },
    homeChart: { order: 4, hint: '古法星度命盘' },
    shortcut: { order: 5, group: '命盘' },
  }),
  'qizheng-range': method('七政四余出生范围', '七政范围', 'Qi Zheng Si Yu Birth-Range Scan', 'qizheng-range', 'ziwei-astro', 4, classicsTier),
  ziwei: method('紫微斗数', '紫微', 'Zi Wei Dou Shu (Purple Star Astrology)', 'ziwei', 'ziwei-astro', 1, {
    ...classicsTier,
    personal: { order: 2, group: 'chinese' },
    homeChart: { order: 2, hint: '十二宫紫微盘' },
    shortcut: { order: 3, group: '命盘' },
  }),
  'ziwei-synastry': method('紫微合盘', '紫微', 'Zi Wei Dou Shu Synastry', 'ziwei', 'ziwei-astro', 2, {
    ...classicsTier,
    compatibility: { order: 2, group: 'chinese' },
  }),
  'bazi-ziwei': method('八字紫微合参', '合参', 'BaZi & Zi Wei Dou Shu Cross-Reading', 'multi-natal', 'mingli', 3, {
    ...classicsTier,
    personal: { order: 10, group: 'aggregate', label: '多术数合参' },
    homeChart: { order: 10, hint: '多体系综合排盘', label: '多术数合参' },
    shortcut: { order: 11, group: '命盘', label: '多术数合参' },
  }),
  astrolabe: method('西洋星盘', '星盘', 'Western Astrology (Natal & Transits)', 'western-astro', 'ziwei-astro', 5, {
    ...classicsTier,
    personal: { order: 5, group: 'astro' },
    homeChart: { order: 3, hint: '本命星盘与宫位' },
    shortcut: { order: 4, group: '命盘' },
  }),
  'astrolabe-synastry': method('西洋星盘合盘', '星盘', 'Western Astrology Synastry', 'western-astro', 'ziwei-astro', 7, {
    ...classicsTier,
    compatibility: { order: 3, group: 'astro' },
  }),
  'astrolabe-range': method('西洋星盘出生范围', '星盘范围', 'Western Astrology Birth-Range Scan', 'western-astro-range', 'ziwei-astro', 6, classicsTier),
  vedic: method('印度占星', '印占', 'Vedic Astrology (Jyotish)', 'vedic', 'ziwei-astro', 8, {
    ...classicsTier,
    personal: { order: 6, group: 'astro' },
    compatibility: { order: 4, group: 'astro', label: '印占合盘' },
    homeChart: { order: 5, hint: '恒星黄道与大运' },
    shortcut: { order: 6, group: '命盘' },
  }),
  suyao: method('宿曜占星', '宿曜', 'Suyao Astrology (27 Lunar Mansions)', 'suyao', 'ziwei-astro', 9, {
    ...classicsTier,
    personal: { order: 7, group: 'astro', label: '宿曜 / 28宿' },
    compatibility: { order: 5, group: 'astro', label: '宿曜 / 28宿' },
    homeChart: { order: 6, hint: '二十七宿与三九' },
    shortcut: { order: 7, group: '命盘' },
  }),
  'human-design': method('人类图', '人类图', 'Human Design (BodyGraph & Variables)', 'human-design', 'ziwei-astro', 10, {
    personal: { order: 8, group: 'modern' },
    compatibility: { order: 6, group: 'modern', label: '人类图合图' },
    homeChart: { order: 7, hint: '九大中心与通道' },
    shortcut: { order: 8, group: '命盘' },
  }),
  maya: method('玛雅历', '玛雅', 'Dreamspell Maya Calendar (Tzolkin Kin)', 'maya', 'mingli', 8, {
    personal: { order: 9, group: 'modern' },
    compatibility: { order: 7, group: 'modern', label: '玛雅合盘' },
    homeChart: { order: 8, hint: '卓尔金星系印记' },
    shortcut: { order: 9, group: '命盘' },
  }),
  minglu: method('命录', '命录', 'Comprehensive Natal Dossier (Minglu)', 'multi-natal', 'mingli', 5, {
    ...classicsTier,
    personal: { order: 11, group: 'aggregate' },
  }),
  fortune: method('流运运势', '运势', 'Daily / Monthly / Yearly Fortune', 'multi-natal', 'mingli', 6, {
    ...classicsTier,
    homeChart: { order: 15, hint: '日运 · 月运 · 年运（支持案例定制）' },
    shortcut: { order: 1, group: '命盘', label: '日/月/年运势' },
  }),
} as const satisfies Record<string, MethodMetadata>;

export type Method = keyof typeof METHOD_META;
export const methodIds = Object.keys(METHOD_META) as [Method, ...Method[]];

function projectMethodField<K extends 'label' | 'enLabel' | 'family'>(key: K) {
  return Object.fromEntries(methodIds.map((id) => [id, METHOD_META[id][key]])) as {
    [M in Method]: (typeof METHOD_META)[M][K];
  };
}

export const methodLabels = projectMethodField('label');
export const methodEnglishLabels = projectMethodField('enLabel');
export const METHOD_FAMILY = projectMethodField('family');

export type MethodWith<K extends keyof MethodMetadata, Value = unknown> = {
  [M in Method]: (typeof METHOD_META)[M] extends Record<K, Value> ? M : never;
}[Method];

export function methodsWith<K extends keyof MethodMetadata>(key: K): MethodWith<K>[] {
  return methodIds.filter((id): id is MethodWith<K> => key in METHOD_META[id]);
}

export type MethodWithClassics = MethodWith<'classics'>;

export function supportsClassicalReferences(method: Method): method is MethodWithClassics {
  return 'classics' in METHOD_META[method];
}

export const NON_CLASSICS_METHODS: ReadonlySet<Method> = new Set(
  methodIds.filter((method) => !supportsClassicalReferences(method)),
);

export const METHODS_WITHOUT_PROMPT_OPTIONS = [
  'zhouyi', 'calendar', 'bazi-reverse', 'character-query', 'instant',
] as const satisfies readonly Method[];

export type MethodWithoutPromptOptions = (typeof METHODS_WITHOUT_PROMPT_OPTIONS)[number];

export const RANDOM_DIVINATION_METHODS = [
  'liuyao', 'meihua', 'xiaoliuren', 'jinkoujue', 'qimen', 'liuren',
  'taiyi', 'tarot', 'ssgw', 'sanshan-shengbei', 'lenormand',
] as const satisfies readonly Method[];

