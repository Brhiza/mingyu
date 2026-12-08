/**
 * 问事主题（13 类 QuestionTopic）与解读领域（10 类 DomainId）的单一真源映射。
 */

export const TOPIC_IDS = [
  'general',
  'ganqing',
  'shiye',
  'caifu',
  'house',
  'guaishen',
  'academic',
  'travel',
  'lost',
  'litigation',
  'family',
  'social',
  'decision',
] as const;

export type TopicId = (typeof TOPIC_IDS)[number];

export const DOMAIN_IDS = [
  'career',
  'wealth',
  'love',
  'family',
  'study',
  'health',
  'travel',
  'dispute',
  'lost_and_misc',
  'general',
] as const;

export type DomainId = (typeof DOMAIN_IDS)[number];

export const TOPIC_TO_DOMAIN: Readonly<Record<TopicId, DomainId>> = {
  general: 'general',
  ganqing: 'love',
  shiye: 'career',
  caifu: 'wealth',
  house: 'family',
  guaishen: 'health',
  academic: 'study',
  travel: 'travel',
  lost: 'lost_and_misc',
  litigation: 'dispute',
  family: 'family',
  social: 'general',
  decision: 'general',
};

export const DOMAIN_TO_TOPIC: Readonly<Record<DomainId, TopicId>> = {
  career: 'shiye',
  wealth: 'caifu',
  love: 'ganqing',
  family: 'family',
  study: 'academic',
  health: 'guaishen',
  travel: 'travel',
  dispute: 'litigation',
  lost_and_misc: 'lost',
  general: 'general',
};

export type LiuyaoTopicCategory =
  | 'wealth'
  | 'career'
  | 'marriage'
  | 'health'
  | 'travel'
  | 'lost'
  | 'litigation'
  | 'house';

export type QimenMatterIntent =
  | 'wealth'
  | 'career'
  | 'relationship'
  | 'health'
  | 'academic'
  | 'travel';

export const TOPIC_TO_LIUYAO_CATEGORY: Readonly<Partial<Record<TopicId, LiuyaoTopicCategory>>> = {
  lost: 'lost',
  litigation: 'litigation',
  travel: 'travel',
  house: 'house',
  guaishen: 'health',
  academic: 'career',
  ganqing: 'marriage',
  caifu: 'wealth',
  shiye: 'career',
};

export const TOPIC_TO_QIMEN_INTENT: Readonly<Partial<Record<TopicId, QimenMatterIntent>>> = {
  travel: 'travel',
  guaishen: 'health',
  academic: 'academic',
  social: 'relationship',
  ganqing: 'relationship',
  caifu: 'wealth',
  shiye: 'career',
};
