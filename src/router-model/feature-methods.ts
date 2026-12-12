import { METHOD_FAMILY, methodIds, methodLabels, type Method, type MethodFamily as RegistryFamily } from '../method-meta';

export const CLASSIFIER_METHODS = [
  'instant', 'random-divination', 'calendar', 'zhouyi', 'number-energy', 'character-query',
  'chinese-name', 'chinese-naming', 'bazi-reverse', 'tarot', 'lenormand', 'xiaoliuren', 'ssgw',
  'sanshan-shengbei', 'zhuge', 'runes', 'ziwei-cards', 'yapai', 'horary', 'wuyun-liuqi',
  'huangji-jingshi', 'jinkoujue', 'liuren', 'meihua', 'liuyao', 'taiyi', 'qimen',
  'qimen-lifetime', 'bazi', 'bazi-synastry', 'bazhai', 'xuankong', 'residential', 'almanac',
  'qizheng', 'qizheng-range', 'ziwei', 'ziwei-synastry', 'bazi-ziwei', 'astrolabe',
  'astrolabe-synastry', 'astrolabe-range', 'vedic', 'suyao', 'human-design', 'maya', 'minglu',
  'fortune',
] as const satisfies readonly Method[];
export type MethodId = Method;
export type BirthTimeStatus = 'exact' | 'range' | 'unknown' | 'not_provided';
export type TraditionPref = 'any' | 'eastern' | 'western_cards' | 'folk_signs';
export type DepthPref = 'quick' | 'standard' | 'deep';
export type WildInputKind =
  | 'pure_two_birthdates' | 'pure_birthdate' | 'pure_four_pillars' | 'pure_phone_or_plate'
  | 'pure_single_chars' | 'pure_numbers_2' | 'pure_numbers_3' | null;

export interface RouterInput {
  query: string;
  birthTimeStatus?: BirthTimeStatus;
  traditionPref?: TraditionPref;
  depthPref?: DepthPref;
  hasManualCast?: boolean;
  hasHouseFacing?: boolean;
  preferredChart?: MethodId | null;
  preferredDivination?: MethodId | null;
  disabledMethods?: readonly MethodId[];
}

export const METHOD_LABELS = methodLabels;

export const ROUTER_CATEGORY_LABELS = {
  natal: '命盘与合盘',
  'eastern-divination': '东方占卜',
  'cards-lots': '牌阵与灵签',
  'western-divination': '西方占卜',
  'fengshui-almanac': '风水与历法',
  'name-tools': '姓名与文字',
  'cycle-fortune': '运势与宏观周期',
} as const;
export type RouterMethodCategoryId = keyof typeof ROUTER_CATEGORY_LABELS;
export type MethodFamily =
  | 'bazi' | 'ziwei' | 'astrolabe' | 'qizheng' | 'vedic' | 'suyao' | 'horary' | 'human-design' | 'maya'
  | 'qimen' | 'liuyao' | 'liuren' | 'meihua' | 'cards' | 'runes' | 'fengshui' | 'almanac' | 'naming'
  | 'macro';

interface RouterMethodTraits {
  category: RouterMethodCategoryId | null;
  family: MethodFamily;
  linkedTo?: Method;
  natalPreferenceOrder?: number;
  preferredDivination?: true;
  defaultDisabled?: true;
}

const CATEGORY_BY_REGISTRY_FAMILY: Partial<Record<RegistryFamily, RouterMethodCategoryId | null>> = {
  instant: null, 'random-divination': null,
  calendar: 'fengshui-almanac', fengshui: 'fengshui-almanac', almanac: 'fengshui-almanac',
  zhouyi: 'name-tools', 'number-energy': 'name-tools', 'character-query': 'name-tools', naming: 'name-tools', 'bazi-reverse': 'name-tools',
  'card-sign': 'cards-lots', 'sanshan-shengbei': 'cards-lots', 'chinese-cards': 'cards-lots',
  runes: 'western-divination', horary: 'western-divination',
  xiaoliuren: 'eastern-divination', jinkoujue: 'eastern-divination', liuren: 'eastern-divination',
  meihua: 'eastern-divination', liuyao: 'eastern-divination', taiyi: 'eastern-divination', qimen: 'eastern-divination',
  'wuyun-liuqi': 'cycle-fortune', 'huangji-jingshi': 'cycle-fortune',
};
const FRAMEWORK_FAMILY: Partial<Record<RegistryFamily, MethodFamily>> = {
  instant: 'meihua', 'random-divination': 'meihua', 'sanshan-shengbei': 'meihua',
  calendar: 'almanac', zhouyi: 'liuyao', 'number-energy': 'naming', 'character-query': 'naming',
  'bazi-reverse': 'bazi', 'multi-natal': 'bazi',
  'card-sign': 'cards', 'chinese-cards': 'cards', xiaoliuren: 'liuren', jinkoujue: 'liuren',
  'wuyun-liuqi': 'macro', 'huangji-jingshi': 'macro', taiyi: 'macro',
  'qimen-lifetime': 'qimen', 'qizheng-range': 'qizheng', 'western-astro': 'astrolabe', 'western-astro-range': 'astrolabe',
};
export const NATAL_METHODS: MethodId[] = [
  'bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng', 'minglu', 'qimen-lifetime',
  'vedic', 'suyao', 'human-design', 'maya',
];
const PREFERRED_DIVINATIONS = new Set<MethodId>([
  'tarot', 'lenormand', 'xiaoliuren', 'ssgw', 'sanshan-shengbei', 'zhuge', 'wuyun-liuqi', 'huangji-jingshi',
  'jinkoujue', 'liuren', 'meihua', 'liuyao', 'taiyi', 'qimen', 'runes', 'ziwei-cards', 'yapai', 'horary',
]);
const DEFAULT_DISABLED = new Set<MethodId>(['zhuge', 'wuyun-liuqi', 'huangji-jingshi', 'taiyi', 'fortune']);
const PARENT_METHOD: Partial<Record<MethodId, MethodId>> = { 'qizheng-range': 'qizheng', 'astrolabe-range': 'astrolabe' };
export const ROUTER_METHOD_TRAITS: Readonly<Record<MethodId, RouterMethodTraits>> = Object.fromEntries(methodIds.map((id) => {
  const registered = METHOD_FAMILY[id];
  const category = id === 'fortune' ? 'cycle-fortune' : CATEGORY_BY_REGISTRY_FAMILY[registered];
  const family = id === 'fortune' ? 'macro' : id === 'ssgw' || id === 'zhuge' ? 'meihua' : FRAMEWORK_FAMILY[registered] ?? registered;
  const natalIndex = NATAL_METHODS.indexOf(id);
  return [id, {
    category: category === undefined ? 'natal' : category, family,
    ...(PARENT_METHOD[id] && { linkedTo: PARENT_METHOD[id] }),
    ...(natalIndex >= 0 && { natalPreferenceOrder: natalIndex + 1 }),
    ...(PREFERRED_DIVINATIONS.has(id) && { preferredDivination: true }),
    ...(DEFAULT_DISABLED.has(id) && { defaultDisabled: true }),
  }];
})) as Record<MethodId, RouterMethodTraits>;
export const DIVINATION_METHODS: ReadonlySet<MethodId> = new Set(methodIds.filter((id) => {
  const { category, family } = ROUTER_METHOD_TRAITS[id];
  return category === null || category === 'cards-lots' || category === 'western-divination' ||
    (category === 'eastern-divination' && family !== 'macro');
}));

export const CALIBRATION_NATAL_METHODS = new Set<MethodId>([
  'bazi', 'ziwei', 'bazi-ziwei', 'astrolabe-range', 'qizheng-range', 'bazi-synastry', 'ziwei-synastry',
  'bazi-reverse', 'qimen-lifetime',
]);
export const WESTERN_CARDS_METHODS = new Set<MethodId>([
  'tarot', 'lenormand', 'astrolabe', 'astrolabe-synastry', 'astrolabe-range',
]);
export const FOLK_SIGNS_METHODS = new Set<MethodId>(['ssgw', 'zhuge']);
export const QUICK_METHODS = new Set<MethodId>([
  'xiaoliuren', 'meihua', 'jinkoujue', 'lenormand', 'fortune', 'ssgw', 'random-divination',
  'character-query', 'number-energy', 'calendar',
]);
export const DEEP_METHODS = new Set<MethodId>([
  'bazi-ziwei', 'minglu', 'qimen', 'liuren', 'residential', 'qimen-lifetime', 'taiyi', 'huangji-jingshi',
  'qizheng', 'astrolabe',
]);
