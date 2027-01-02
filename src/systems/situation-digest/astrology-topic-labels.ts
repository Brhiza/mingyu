import labels from './astrology-topic-labels.json';

export const ASTROLOGY_TOPIC_LABELS: Readonly<Record<string, string>> = labels;

export const ASPECT_NAME_ZH: Readonly<Record<string, string>> = {
  conjunction: '合相 (0°)',
  sextile: '六合 (60°)',
  square: '四分 (90°)',
  trine: '三分 (120°)',
  opposition: '对冲 (180°)',
};
