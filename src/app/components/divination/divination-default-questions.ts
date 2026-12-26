import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';

export const HOUSE_QUESTION = '这套住宅的坐向格局与居住人是否相合，布局上需要注意什么？';
export const DEFAULT_DIVINATION_FALLBACK_QUESTION = '这件事接下来的走向如何，我当下该如何应对？';
export const DEFAULT_QUESTIONS: Partial<Record<DivinationFormMethod, string>> = {
  almanac: '请筛选近期适合办理此事的黄道吉日与吉时。',
  'wuyun-liuqi': '这一年的五运六气气候节律与日常调养重点是什么？',
  'huangji-jingshi': '这一阶段的元会运世值年卦象与大势主线如何理解？',
  'sanshan-shengbei': '这件事目前的走势与关键在哪里？',
  runes: '这件事当下的核心线索与行动建议是什么？',
  'ziwei-cards': '这件事当前的处境与接下来的趋势如何？',
  yapai: '这件事的发展局势如何，有哪些需要留意的变化？',
  horary: '这件事能否顺利推进，关键变量在哪里？',
};
export const ALL_DEFAULT_DIVINATION_QUESTIONS = [
  DEFAULT_DIVINATION_FALLBACK_QUESTION,
  HOUSE_QUESTION,
  ...Object.values(DEFAULT_QUESTIONS).filter((item): item is string => typeof item === 'string'),
] as const;
export function getDefaultQuestionForMethod(method: DivinationFormMethod): string {
  return DEFAULT_QUESTIONS[method] ?? DEFAULT_DIVINATION_FALLBACK_QUESTION;
}
