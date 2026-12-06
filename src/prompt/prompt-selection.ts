import { DomainError } from '../core/domain-error-base';
import { PROMPT_CATALOG as catalog } from './prompt-catalog';
import { methodLabels } from '../method-meta';

type Method = 'tarot' | 'lenormand' | 'xiaoliuren' | 'liuyao' | 'liuren' | 'jinkoujue' | 'taiyi' | 'wuyun-liuqi' | 'huangji-jingshi' | 'ssgw' | 'sanshan-shengbei' | 'zhuge' | 'meihua' | 'qimen';
type Options = { topicId?: string; subtopicId?: string; scope?: string };
const topics: Record<string, string> = { general: '通用', relationship: '感情', career: '事业', wealth: '财运', health: '身心', family: '家庭', academic: '学业', timing: '时机' };
const scopes: Record<string, string> = { event: '当前事项', hourly: '流时/时计', daily: '流日/日计', monthly: '流月/月计', yearly: '流年/年计', cycle: '周期', custom: '自定义范围' };
const methodFacts: Record<Method, string> = {
  tarot: '牌位、正逆位、牌序和元素关系',
  lenormand: '牌位、相邻组合和实际布局',
  xiaoliuren: '顺数过程、时宫和对应歌诀',
  liuyao: '世应、六亲、用神候选、月日旺衰与动变',
  liuren: '天地盘、四课取传、三传、天将及类神位置',
  jinkoujue: '地分、将神、贵神、人元、阴阳发用及五动三动',
  taiyi: '四计积数、局数、主客定算、门将和宫位神将',
  'wuyun-liuqi': '年度岁运、五步主客运、司天在泉及六步主客气',
  'huangji-jingshi': '元会运世位置、周期进度与实际提供的值年卦资料',
  ssgw: '签诗原文、典故及所问事项相关的解签资料',
  'sanshan-shengbei': '四筶本局与活眼复掷之局、三山鼎势、营盘策略及界石候气',
  zhuge: '三字/数字取数或五枚铜钱卦象、签诗卦辞和辅助解说',
  meihua: '主互变卦、动爻、体用生克和月令旺衰',
  qimen: '主体与事项用神、九宫门星神、天地盘干及宫间关系',
};

export type SchoolGuidanceEntry = string | { label: string; task: string; basis: string };

/** Format deduplicated school guidance lines with an optional multi-school synthesis note. */
export function formatSchoolGuidance<K extends string>(
  schoolIds: readonly K[] | undefined,
  schoolMap: Record<K, SchoolGuidanceEntry>,
  options?: {
    heading?: string;
    basisLabel?: string;
    multiNote?: string;
  },
): string {
  const entries = [...new Set(schoolIds ?? [])].map((id) => schoolMap[id]);
  if (!entries.length) return '';
  const heading = options?.heading ?? '解读口径';
  const basisLabel = options?.basisLabel ?? '传统依据';
  const multiNote = options?.multiNote ?? '多口径分别分析，再比较共同依据与分歧。';
  const lines = entries.map((entry) =>
    typeof entry === 'string' ? entry : `${entry.label}：${entry.task}\n${basisLabel}：${entry.basis}`,
  );
  if (entries.length > 1) lines.push(multiNote);
  return `【${heading}】\n${lines.join('\n')}`;
}

/** Resolve only actual choices; labels and task instructions come from one contract. */
export function resolvePromptSelection(method: Method, options?: Options, defaultScope?: string) {
  if (!options || (options.topicId === undefined && options.subtopicId === undefined && options.scope === undefined)) return null;
  const capability = catalog[method];
  const label = methodLabels[method];
  const facts = methodFacts[method];
  const topic = options.topicId ?? 'general';
  if (!capability.topicIds.includes(topic)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `${label}不支持主题：${topic}`, { path: 'prompt.topicId' });
  }
  const subtopics = capability.subtopics as Record<string, { id: string; label: string }[]>;
  const subtopic = options.subtopicId === undefined ? undefined : subtopics[topic]?.find((item) => item.id === options.subtopicId);
  if (options.subtopicId !== undefined && !subtopic) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '所选子主题不属于当前主题。', { path: 'prompt.subtopicId' });
  }
  const scope = options.scope ?? defaultScope ?? capability.defaultScope;
  if (!capability.scopeIds.includes(scope)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `${label}不支持范围：${scope}`, { path: 'prompt.scope' });
  }
  const topicLabel = topics[topic], scopeLabel = scopes[scope];
  const focus = topic === 'general'
    ? `先组织${facts}，说明整体主线与相互制约。`
    : `围绕${topicLabel}${subtopic ? `（${subtopic.label}）` : ''}，结合${facts}说明主题主线、成立条件和现实核验点。`;
  const task = `${focus} 以${scopeLabel}为问题边界，区分盘面事实、传统取义和条件性判断；未提供对应时间资料时明确说明缺口。`;
  return {
    section: [`方法：${label}`, `解读主题：${topicLabel}`, subtopic ? `主题细项：${subtopic.label}` : '', `分析范围：${scopeLabel}`].filter(Boolean).join('\n'),
    task,
  };
}
