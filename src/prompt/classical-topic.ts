const topics = {
  general: 'general', relationship: 'ganqing', career: 'shiye', wealth: 'caifu',
  health: 'guaishen', academic: 'academic', family: 'family', timing: 'general',
} as const;
export type CastTopic = (typeof topics)[keyof typeof topics] | 'house' | 'decision';

/** 仅换算目录主题，不含取用或流派规则。未选择才由各术数从本次问题识别。 */
export function selectedCatalogTopic(topicId?: string, subtopicId?: string): CastTopic | undefined {
  if (topicId === 'family' && subtopicId === 'home') return 'house';
  if (topicId === 'timing' && subtopicId === 'decision') return 'decision';
  return topicId && Object.hasOwn(topics, topicId) ? topics[topicId as keyof typeof topics] : undefined;
}
