import type { FortuneScope } from './types';

/** 年运只取流年，月运再取流月，日运才加入流日。采样时刻仍保留在结构化结果中。 */
export function fortuneFlowLayers(scope: FortuneScope) {
  return (['year', 'month', 'day'] as const).slice(0, scope === 'yearly' ? 1 : scope === 'monthly' ? 2 : 3);
}
