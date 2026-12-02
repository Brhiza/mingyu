export type PersonalChartTabId =
  | 'bazi'
  | 'ziwei'
  | 'bazi-ziwei'
  | 'qimen-lifetime'
  | 'astrolabe'
  | 'qizheng'
  | 'vedic'
  | 'suyao'
  | 'human-design'
  | 'maya'
  | 'minglu';

export type CompatibilityChartTabId =
  | 'bazi-synastry'
  | 'ziwei-synastry'
  | 'astrolabe-synastry'
  | 'vedic'
  | 'suyao'
  | 'maya'
  | 'human-design';

export type DivinationFormMethod =
  | 'liuyao'
  | 'meihua'
  | 'qimen'
  | 'liuren'
  | 'jinkoujue'
  | 'taiyi'
  | 'xiaoliuren'
  | 'huangji-jingshi'
  | 'wuyun-liuqi'
  | 'tarot'
  | 'lenormand'
  | 'ssgw'
  | 'sanshan-shengbei'
  | 'zhuge'
  | 'runes'
  | 'ziwei-cards'
  | 'yapai'
  | 'horary'
  | 'random-divination'
  | 'almanac'
  | 'bazhai'
  | 'xuankong'
  | 'residential';

export const DIVINATION_FORM_METHODS: readonly DivinationFormMethod[] = [
  'liuyao',
  'meihua',
  'qimen',
  'liuren',
  'jinkoujue',
  'taiyi',
  'xiaoliuren',
  'huangji-jingshi',
  'wuyun-liuqi',
  'tarot',
  'lenormand',
  'ssgw',
  'sanshan-shengbei',
  'zhuge',
  'runes',
  'ziwei-cards',
  'yapai',
  'horary',
  'random-divination',
  'almanac',
  'bazhai',
  'xuankong',
  'residential',
];

export function isDivinationFormMethod(method: string): method is DivinationFormMethod {
  return (DIVINATION_FORM_METHODS as readonly string[]).includes(method);
}

export type PersonalChartTabGroup = 'chinese' | 'astro' | 'modern' | 'aggregate';
export type CompatibilityChartTabGroup = 'chinese' | 'astro' | 'modern';

export const PERSONAL_CHART_TABS: ReadonlyArray<{
  id: PersonalChartTabId;
  label: string;
  shortLabel: string;
  group: PersonalChartTabGroup;
}> = [
  // 中式命理
  { id: 'bazi', label: '八字', shortLabel: '八字', group: 'chinese' },
  { id: 'ziwei', label: '紫微斗数', shortLabel: '紫微', group: 'chinese' },
  { id: 'qizheng', label: '七政四余', shortLabel: '七政', group: 'chinese' },
  { id: 'qimen-lifetime', label: '奇门终身局', shortLabel: '奇门', group: 'chinese' },
  // 星盘星宿
  { id: 'astrolabe', label: '西洋星盘', shortLabel: '星盘', group: 'astro' },
  { id: 'vedic', label: '印度占星', shortLabel: '印占', group: 'astro' },
  { id: 'suyao', label: '宿曜 / 28宿', shortLabel: '宿曜', group: 'astro' },
  // 能量历法
  { id: 'human-design', label: '人类图', shortLabel: '人类图', group: 'modern' },
  { id: 'maya', label: '玛雅历', shortLabel: '玛雅', group: 'modern' },
  // 综合全景
  { id: 'bazi-ziwei', label: '多术数合参', shortLabel: '合参', group: 'aggregate' },
  { id: 'minglu', label: '命录', shortLabel: '命录', group: 'aggregate' },
];

export const COMPATIBILITY_CHART_TABS: ReadonlyArray<{
  id: CompatibilityChartTabId;
  label: string;
  shortLabel: string;
  group: CompatibilityChartTabGroup;
}> = [
  // 中式合盘
  { id: 'bazi-synastry', label: '八字合盘', shortLabel: '八字', group: 'chinese' },
  { id: 'ziwei-synastry', label: '紫微合盘', shortLabel: '紫微', group: 'chinese' },
  // 星象合盘
  { id: 'astrolabe-synastry', label: '西洋星盘合盘', shortLabel: '星盘', group: 'astro' },
  { id: 'vedic', label: '印占合盘', shortLabel: '印占', group: 'astro' },
  { id: 'suyao', label: '宿曜 / 28宿', shortLabel: '宿曜', group: 'astro' },
  // 能量合图
  { id: 'human-design', label: '人类图合图', shortLabel: '人类图', group: 'modern' },
  { id: 'maya', label: '玛雅合盘', shortLabel: '玛雅', group: 'modern' },
];

export function isPersonalChartMethod(method: string): method is PersonalChartTabId {
  return PERSONAL_CHART_TABS.some((item) => item.id === method);
}

export function isCompatibilityChartMethod(method: string): method is CompatibilityChartTabId {
  return COMPATIBILITY_CHART_TABS.some((item) => item.id === method);
}

export function resolveChartEditTarget(method: string, mode?: 'personal' | 'compatibility' | 'divination') {
  if (mode === 'personal' && isPersonalChartMethod(method)) return { mode, method, featureId: method };
  if (mode === 'compatibility' && isCompatibilityChartMethod(method)) {
    return { mode, method, featureId: 'compatibility' };
  }
  return null;
}
