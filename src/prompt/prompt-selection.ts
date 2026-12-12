import { selectedSchools } from '../systems/shared/school-selection';
import { DomainError } from '../core/domain-error-base';
import { PROMPT_CATALOG as catalog } from './prompt-catalog';
import { parsePromptSections, type PromptSection } from './prompt-document';
import { methodLabels } from '../method-meta';

type Method = 'tarot' | 'lenormand' | 'xiaoliuren' | 'liuyao' | 'liuren' | 'jinkoujue' | 'taiyi' | 'wuyun-liuqi' | 'huangji-jingshi' | 'ssgw' | 'sanshan-shengbei' | 'zhuge' | 'meihua' | 'qimen';
type Options = { topicId?: string; subtopicId?: string; scope?: string };
const topics: Record<string, string> = { general: '通用', relationship: '感情', career: '事业', wealth: '财运', health: '身心', family: '家庭', academic: '学业', timing: '时机' };
const scopes: Record<string, string> = { event: '当前事项', hourly: '流时/时计', daily: '流日/日计', monthly: '流月/月计', yearly: '流年/年计', cycle: '周期', custom: '自定义范围' };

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
  const entries = selectedSchools(schoolIds).map((id) => schoolMap[id]);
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
  return {
    section: [`解读主题：${topicLabel}`, subtopic ? `主题细项：${subtopic.label}` : '', `分析范围：${scopeLabel}`].filter(Boolean).join('\n'),
    // 【任务】已并入唯一权威的【解读与交付契约】，此处保留空串以平滑兼容各引擎调用点。
    task: '',
  };
}

export interface ParsedPromptSelection {
  topicLabel: string;
  subtopicLabel?: string;
  scopeLabel: string;
}

/** 从提示词中的【解读选择】段落提取主题、细项与范围，供契约层统一承接聚焦要求。 */
export function extractPromptSelection(promptText: string): ParsedPromptSelection | null {
  return readPromptSelection(parsePromptSections(promptText));
}

export function readPromptSelection(sections: readonly PromptSection[]): ParsedPromptSelection | null {
  const block = sections.find(({ id }) => id === 'selection');
  if (!block || !block.body) return null;
  let topicLabel = '';
  let subtopicLabel = '';
  let scopeLabel = '';
  for (const line of block.body.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('解读主题：')) topicLabel = trimmed.slice('解读主题：'.length).trim();
    else if (trimmed.startsWith('主题细项：')) subtopicLabel = trimmed.slice('主题细项：'.length).trim();
    else if (trimmed.startsWith('分析范围：')) scopeLabel = trimmed.slice('分析范围：'.length).trim();
  }
  if (!topicLabel || !scopeLabel) return null;
  return {
    topicLabel,
    ...(subtopicLabel ? { subtopicLabel } : {}),
    scopeLabel,
  };
}
