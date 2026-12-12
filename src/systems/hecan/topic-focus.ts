import copy from './data/evidence-copy.json';
import { civilYmdFromIso, resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import type { QuestionTopic } from '../question-context';
import type { HecanSystemId } from './meta';

/** 合参场景下的未成年人敏感词脱敏。 */
export function sanitizeHecanMinorText(text: string): string {
  return sanitizeMinorRomanceWording(text);
}

/** 结合实龄（优先精确年月日）与问句线索判定合参对象是否未成年。 */
export function resolveHecanIsMinor(params: {
  birth?: { year: number; month?: number; day?: number };
  birthYear?: number;
  referenceDate?: { year: number; month: number; day: number };
  referenceYear?: number;
  question?: string;
}): boolean {
  const { birth, birthYear, referenceDate, referenceYear, question = '' } = params;
  const effectiveBirth = birth ?? (typeof birthYear === 'number' ? { year: birthYear } : undefined);
  const effectiveRef = referenceDate
    ?? (typeof referenceYear === 'number' ? { year: referenceYear, month: 6, day: 15 } : civilYmdFromIso(undefined, true));
  return resolveIsMinor({ birth: effectiveBirth, ref: effectiveRef, question });
}

export const SYSTEM_TERM_MAP: Record<HecanSystemId, string> = copy.systemTerms;

interface TopicFocus {
  template: string;
  hints?: Partial<Record<HecanSystemId, string>>;
  fallback?: string;
}
const topicFocus: Partial<Record<QuestionTopic, TopicFocus>> = copy.topicFocus;

/** 构造多体系合参契约中的问事焦点指引（支持主次双主题兼看与未成年脱敏）。 */
export function buildMultiHecanTopicFocus(
  topic: QuestionTopic,
  computedSystems: readonly HecanSystemId[],
  _hasAnyCorroboration?: boolean,
  _hasUnpairedSystems?: boolean,
  isMinor = false,
  secondaryTopic?: QuestionTopic,
): string {
  const renderSingleFocus = (t: QuestionTopic): string => {
    const focus = topicFocus[t];
    if (!focus) return '';
    const hints = Object.entries(focus.hints ?? {}).filter(([id]) => computedSystems.includes(id as HecanSystemId))
      .map(([, hint]) => hint);
    if (isMinor && t === 'ganqing') {
      const safeHints = hints.map((h) => sanitizeHecanMinorText(h).replace(/人际互动/g, '同伴交往')).join('、');
      return `同伴人际焦点（未成年人仅作同伴交往与性格磨合参考）：围绕${safeHints || '各已选体系人际主轴'}分别说明各自提示的相处特点与沟通引导。`;
    }
    const raw = focus.template.replace('{hints}', hints.join('、') || focus.fallback || '').replace(/[；;]$/, '。');
    return isMinor ? sanitizeHecanMinorText(raw) : raw;
  };
  const primaryText = renderSingleFocus(topic);
  if (!primaryText) return '';
  if (!secondaryTopic || secondaryTopic === 'general' || secondaryTopic === topic) return primaryText;
  const secText = renderSingleFocus(secondaryTopic);
  return secText && secText !== primaryText ? `${primaryText} 兼看：${secText}` : primaryText;
}
