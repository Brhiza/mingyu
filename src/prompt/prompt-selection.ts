import { selectedSchools } from '../systems/shared/school-selection';
import { DomainError } from '../core/domain-error-base';
import { PROMPT_CATALOG as catalog, catalogSubtopic, type PromptCatalogMethod } from './prompt-catalog';
import { parsePromptSections, type PromptSection } from './prompt-document';
import { methodLabels } from '../method-meta';
import { selectedCatalogTopic } from './classical-topic';

type Options = { topicId?: string; subtopicId?: string; scope?: string };
export const AUTO_TOPIC_LABEL = '依本次问题自动识别';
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
export function resolvePromptSelection(method: PromptCatalogMethod, options?: Options, defaultScope?: string) {
  if (!options || (options.topicId === undefined && options.subtopicId === undefined && options.scope === undefined)) return null;
  const capability = catalog[method];
  const label = methodLabels[method];
  const topic = options.topicId ?? 'general';
  if (!capability.topicIds.includes(topic)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `${label}不支持主题：${topic}`, { path: 'prompt.topicId' });
  }
  const subtopic = options.subtopicId === undefined ? undefined : catalogSubtopic(method, topic, options.subtopicId);
  if (options.subtopicId !== undefined && !subtopic) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '所选子主题不属于当前主题。', { path: 'prompt.subtopicId' });
  }
  const scope = options.scope ?? defaultScope ?? capability.defaultScope;
  if (!capability.scopeIds.includes(scope)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `${label}不支持范围：${scope}`, { path: 'prompt.scope' });
  }
  const topicLabel = options.topicId === undefined ? AUTO_TOPIC_LABEL : topics[topic];
  const scopeLabel = scopes[scope];
  const focusTopic = selectedCatalogTopic(options.topicId, options.subtopicId);
  return {
    focusTopic,
    section: [`解读主题：${topicLabel}`, subtopic ? `主题细项：${subtopic.label}` : '', `分析范围：${scopeLabel}`,
      options.topicId && topic !== 'general'
        ? '本次依所选主题聚焦。原问涉及其他事项时分开说明，不改写问题或替换所选断法。' : '',
    ].filter(Boolean).join('\n'),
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
