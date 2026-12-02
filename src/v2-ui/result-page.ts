import { methodLabels, type Method } from '../method-meta';
import { preloadResultPageStyles } from './result-page/layout';
import { createResultController } from './result-page/controller';
import type { ResultPageController, ResultPageOptions } from './result-page/state';

export {
  COMPATIBILITY_CHART_TABS,
  PERSONAL_CHART_TABS,
  buildCompatibilityChartPayload,
  buildPersonalChartPayload,
  inferCompatibilityFlowFromQuestion,
  isCompatibilityChartMethod,
  isPersonalChartMethod,
  resolveSyncYearsRange,
  type CompatibilityChartTabId,
  type PersonalChartTabId,
  type SyncYearsPreset,
} from './chart-payloads';
export { preloadResultPageStyles, preloadResultWorkspace } from './result-page/layout';
export type { ResultViewState, ResultPageContext, ResultPageOptions, ResultPageController } from './result-page/state';

function getFallbackQuestion(
  method: Method,
  isPersonalHecanMode: (method: Method) => boolean,
  isCompatOverviewMode: () => boolean,
): string {
  const fallbackQuestion = isPersonalHecanMode(method)
    ? '请按本次已选择并实际计算的体系分别列出盘面事实、本体系规则依据、适用范围和输入缺失；不得为不同术数自创标签映射、投票或强求共识；仅当提示词实际包含同一确切出生时刻八字×紫微的既有结构化互证条目时才可复述该配对互证与反证，否则明确“无法比较/依据不足”；给出的阶段建议应可现实核验。'
    : isCompatOverviewMode() ? '请综合分析双方关系。' : (methodLabels[method] ?? '综合排盘分析');
  return fallbackQuestion;
}

export function createResultPageController(options: ResultPageOptions): ResultPageController {
  preloadResultPageStyles();
  return createResultController(options, getFallbackQuestion);
}
