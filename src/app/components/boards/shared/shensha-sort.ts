import type {
  BaziColumnsMode,
  ShenshaLabelMode,
  ShenshaSortMode,
  TenGodDisplayMode,
  WuxingColorMode,
} from '../../../../web/workspace/workspace-preferences';

export type ShenshaTone = 'is-lucky' | 'is-neutral' | 'is-unlucky';

export const SHENSHA_SORT_OPTIONS: ReadonlyArray<{ value: ShenshaSortMode; label: string }> = [
  { value: 'tone-length', label: '吉凶分组（先吉后凶·字数递减）' },
  { value: 'length-first', label: '字数阶梯（字数从多到少）' },
];

export const SHENSHA_LABEL_OPTIONS: ReadonlyArray<{ value: ShenshaLabelMode; label: string }> = [
  { value: 'full', label: '完整全称（默认）' },
  { value: 'short', label: '二字简称（齐整对齐）' },
];

export const WUXING_COLOR_OPTIONS: ReadonlyArray<{ value: WuxingColorMode; label: string }> = [
  { value: 'color', label: '五行着色（默认）' },
  { value: 'mono', label: '素雅单色' },
];

export const TEN_GOD_DISPLAY_OPTIONS: ReadonlyArray<{ value: TenGodDisplayMode; label: string }> = [
  { value: 'auto', label: '自动（表内全称·运条简称）' },
  { value: 'abbr', label: '全程简称（比/劫/食/伤等）' },
  { value: 'full', label: '全程全称' },
];

export const BAZI_COLUMNS_OPTIONS: ReadonlyArray<{ value: BaziColumnsMode; label: string }> = [
  { value: 'full', label: '含岁运（默认）' },
  { value: 'cycle', label: '四柱与大运' },
  { value: 'natal', label: '仅四柱' },
];

const SHORT_SHENSHA_LABELS: Readonly<Record<string, string>> = {
  天乙贵人: '天乙',
  天德贵人: '天德',
  月德贵人: '月德',
  德秀贵人: '德秀',
  太极贵人: '太极',
  文昌贵人: '文昌',
  国印贵人: '国印',
  福星贵人: '福星',
  天官贵人: '天官',
  天厨贵人: '天厨',
  三奇贵人: '三奇',
  天德合: '德合',
  月德合: '月合',
  天赦日: '天赦',
  十灵日: '十灵',
  六秀日: '六秀',
  四废日: '四废',
  天罗地网: '罗网',
  阴差阳错: '差错',
  十恶大败: '大败',
  红艳煞: '红艳',
  童子煞: '童子',
  勾绞煞: '勾绞',
  隔角煞: '隔角',
  孤鸾煞: '孤鸾',
  铁扫帚: '扫帚',
};

/** 将神煞名称按展示口径格式化（简称模式维持二字齐整，未命中时保留原名）。 */
export function formatShenshaLabel(name: string, mode: ShenshaLabelMode = 'full'): string {
  if (mode !== 'short') return name;
  return SHORT_SHENSHA_LABELS[name] ?? name;
}

const LUCKY_LIST = `天乙贵人 天德贵人 月德贵人 德秀贵人 太极贵人 文昌贵人 国印贵人 福星贵人 天官贵人 天厨贵人 三奇贵人
天德合 月德合 天赦日 十灵日 六秀日
禄神 暗禄 日德 日贵 拱禄 进神 将星 金舆 学堂 词馆 天医 红鸾 天喜 龙德 紫微 福德`.split(/\s+/);

const UNLUCKY_LIST = `天罗地网 十恶大败 阴差阳错
童子煞 勾绞煞 孤鸾煞 隔角煞 铁扫帚 四废日
羊刃 飞刃 流霞 空亡 劫煞 亡神 灾煞 岁煞 六厄 元辰 血刃 孤辰 寡宿 九丑 天转 地转 八专 岁破 白虎 官符 丧门 吊客 病符 披麻`.split(/\s+/);

const LUCKY_SHENSHA = new Set(LUCKY_LIST);
const UNLUCKY_SHENSHA = new Set(UNLUCKY_LIST);

const SHENSHA_WEIGHT = new Map<string, number>([
  ...LUCKY_LIST,
  '驿马', '桃花', '华盖', '金神',
  ...UNLUCKY_LIST,
].map((name, index) => [name, index]));

const TONE_RANK: Record<ShenshaTone, number> = {
  'is-lucky': 0,
  'is-neutral': 1,
  'is-unlucky': 2,
};

/** 判定神煞吉凶倾向（全项目唯一定义）。 */
export function getShenshaTone(name: string): ShenshaTone {
  if (LUCKY_SHENSHA.has(name)) return 'is-lucky';
  if (UNLUCKY_SHENSHA.has(name)) return 'is-unlucky';
  return 'is-neutral';
}

function charCount(text: string): number {
  return [...text].length;
}

function defaultShenshaName(label: string): string {
  return label.split(/[：:（(·\s]/u)[0]?.trim() ?? '';
}

function compareEntries(
  a: { len: number; tone: ShenshaTone; weight: number; index: number },
  b: { len: number; tone: ShenshaTone; weight: number; index: number },
  mode: ShenshaSortMode,
): number {
  if (mode === 'length-first') {
    if (a.len !== b.len) return b.len - a.len;
    const toneDiff = TONE_RANK[a.tone] - TONE_RANK[b.tone];
    if (toneDiff !== 0) return toneDiff;
  } else {
    const toneDiff = TONE_RANK[a.tone] - TONE_RANK[b.tone];
    if (toneDiff !== 0) return toneDiff;
    if (a.len !== b.len) return b.len - a.len;
  }
  if (a.weight !== b.weight) return a.weight - b.weight;
  return a.index - b.index;
}

/** 按指定视觉偏好对神煞对象列表排序（不修改原数组）。 */
export function sortShenshaItems<T>(
  items: readonly T[],
  options: {
    getLabel: (item: T) => string;
    getName?: (item: T) => string;
    getTone?: (item: T) => ShenshaTone;
    mode?: ShenshaSortMode;
  },
): T[] {
  if (items.length <= 1) return [...items];
  const mode = options.mode ?? 'tone-length';
  return items
    .map((item, index) => {
      const label = options.getLabel(item);
      const name = options.getName?.(item) ?? defaultShenshaName(label);
      const tone = options.getTone?.(item) ?? getShenshaTone(name);
      const weight = SHENSHA_WEIGHT.get(name) ?? Number.MAX_SAFE_INTEGER;
      return { item, len: charCount(label), tone, weight, index };
    })
    .sort((a, b) => compareEntries(a, b, mode))
    .map(({ item }) => item);
}

/** 按指定视觉偏好对神煞名称列表去重并排序。 */
export function sortShenshaNames(
  names: readonly string[],
  mode: ShenshaSortMode = 'tone-length',
): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    unique.push(name);
  }
  return sortShenshaItems(unique, { getLabel: (name) => name, getName: (name) => name, mode });
}
