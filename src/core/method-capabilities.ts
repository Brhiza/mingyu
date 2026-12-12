import { METHOD_FAMILY, type Method, type MethodWithoutPromptOptions } from '../method-meta';

export { NON_CLASSICS_METHODS, supportsClassicalReferences } from '../method-meta';

const noPromptMessages = {
  zhouyi: '周易经文查询不支持提示词选项。',
  calendar: '历法资料不支持提示词选项。',
  'bazi-reverse': '四柱反推不支持提示词选项。',
  'character-query': '汉字查询不支持提示词选项。',
  instant: '即时盘不支持提示词选项。',
} satisfies Record<MethodWithoutPromptOptions, string>;

export function noPromptMessage(method: Method): string {
  const messages: Partial<Record<Method, string>> = noPromptMessages;
  return messages[method] ?? '此方法不支持提示词选项。';
}

/** 精简模式下超过字节阈值后采用“参数重建 + 摘要核验”（d2）的术数。 */
const REBUILD_METHODS = ['bazi-ziwei', 'minglu'] as const satisfies readonly Method[];
export type RebuildMethod = (typeof REBUILD_METHODS)[number];

export function isRebuildMethod(method: unknown): method is RebuildMethod {
  return method === 'bazi-ziwei' || method === 'minglu';
}

/** 使用统一 `pointSnapshotTime` 占时信封校验的点盘术数。 */
export const POINT_SNAPSHOT_METHODS = new Set<Method>([
  'jinkoujue', 'liuren', 'liuyao', 'meihua', 'qimen', 'xiaoliuren',
]);

/** 压缩追问令牌（d1/d2）时按对应分支键剥离的衍生证据节点映射。 */
export const DERIVED_EVIDENCE_CHART_KEY: Partial<Record<Method, 'data' | 'chart'>> = {
  meihua: 'data',
  liuyao: 'data',
  liuren: 'data',
  qimen: 'data',
  jinkoujue: 'data',
  taiyi: 'chart',
};

export type TerminologyGroup =
  | 'baziTerms'
  | 'ziweiTerms'
  | 'westernTerms'
  | 'vedicTerms'
  | 'suyaoTerms'
  | 'humanDesignTerms'
  | 'mayaTerms'
  | 'runeTerms'
  | 'traditionalTerms'
  | 'fengshuiTerms'
  | 'cardTerms'
  | 'westernOrVedicTerms'
  | 'modernSystemsTerms';

const TRADITIONAL_FAMILIES = new Set([
  'meihua', 'liuyao', 'liuren', 'qimen', 'taiyi', 'jinkoujue', 'xiaoliuren', 'huangji-jingshi', 'wuyun-liuqi',
]);
const CARD_FAMILIES = new Set(['card-sign', 'chinese-cards', 'sanshan-shengbei']);

export function getMethodTerminologyGroups(method: Method): Set<TerminologyGroup> {
  const family = METHOD_FAMILY[method];
  const groups = new Set<TerminologyGroup>();
  if (family === 'bazi' || family === 'multi-natal' || family === 'bazi-reverse' || method === 'instant' || method === 'fortune') groups.add('baziTerms');
  if (family === 'ziwei' || family === 'multi-natal' || family === 'qizheng' || family === 'qizheng-range' || method === 'instant' || method === 'fortune') groups.add('ziweiTerms');
  if (family === 'western-astro' || family === 'western-astro-range' || family === 'multi-natal' || family === 'horary' || method === 'instant' || method === 'fortune') groups.add('westernTerms');
  if (family === 'vedic') groups.add('vedicTerms');
  if (family === 'suyao') groups.add('suyaoTerms');
  if (family === 'human-design') groups.add('humanDesignTerms');
  if (family === 'maya') groups.add('mayaTerms');
  if (family === 'runes') groups.add('runeTerms');
  if (TRADITIONAL_FAMILIES.has(family) || method === 'qimen-lifetime' || method === 'random-divination' || method === 'zhouyi') groups.add('traditionalTerms');
  if (CARD_FAMILIES.has(family) || method === 'number-energy' || method === 'random-divination') groups.add('cardTerms');
  if (family === 'fengshui' || method === 'almanac' || method === 'calendar') groups.add('fengshuiTerms');
  if (groups.has('westernTerms') || groups.has('vedicTerms')) groups.add('westernOrVedicTerms');
  if (groups.has('humanDesignTerms') || groups.has('mayaTerms') || groups.has('runeTerms')) groups.add('modernSystemsTerms');
  return groups;
}
