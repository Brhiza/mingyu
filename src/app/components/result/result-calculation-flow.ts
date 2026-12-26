import { supportsClassicalReferences, type Method } from '../../../method-meta';
import { asRecord } from '../../../lib/record-coerce';
import type { HecanPromptPrefs } from '../../../systems/hecan/index';
import type { HecanSystemId } from '../../../web/workspace/multi-hecan-meta';
import { resultInputKey } from '../../../web/workspace/result-cache';
import { runRepromptInBackground } from '../../../workers/calc-runner';
import { loadGlobalRules } from '../../../web/web-settings';
import { hydrateResultState, type ResultPublicationContext, type ResultState } from './result-state';
import { buildResultPageInputKey, supportsResultTimingMode, waitForCalculation,
  type CalculatedResult } from './calculate-result';
import { buildResultPageRepromptRequest } from './result-prompt';

type Snapshot = CalculatedResult['result'];

export async function repromptResult(
  state: ResultState, chart: Snapshot, payload: Record<string, unknown>, method: Method, question: string,
  signal: AbortSignal, hecan?: CalculatedResult['hecan'],
): Promise<CalculatedResult> {
  const nextPayload = state.applyExplicitClassicsOption(method, { ...payload, question });
  if (state.isPersonalHecanMode(method) && state.currentCtx?.person) {
    const person = state.currentCtx.person;
    const { assembleMultiHecanResult } = await waitForCalculation(import('../../../web/workspace/multi-hecan'), signal);
    const computedMap = hecan?.computedMap ?? state.latestHecanComputedMap;
    const omitted = hecan?.omitted ?? state.latestHecanOmitted;
    return {
      payload: nextPayload,
      result: assembleMultiHecanResult({
        person, selectedSystems: state.selectedHecanSystems, computedMap, omitted, question,
        options: {
          flowYear: state.selectedFlowYear,
          referenceTime: state.referenceTime || (typeof payload.referenceTime === 'string' ? payload.referenceTime : undefined),
          includeClassics: state.includeClassics,
          outputLanguage: state.selectedOutputLanguage,
          ...(asRecord(payload.promptPrefs) ? { promptPrefs: asRecord(payload.promptPrefs) as HecanPromptPrefs } : {}),
        },
      }),
    };
  }
  if (!chart.data || (chart.method !== undefined && chart.method !== method)) throw new Error('当前盘面缺失或与所选术数不一致。');
  const currentTime = chart.currentTime;
  if (!currentTime) throw new Error('原盘缺少保存时刻，请使用完整记录或按原资料重新排盘。');
  const promptOptions: Record<string, unknown> = {
    ...asRecord(chart.readingOptions ?? chart.promptOptions ?? payload.prompt),
    ...(supportsClassicalReferences(method) ? { includeClassics: state.includeClassics } : {}),
  };
  if (state.currentCtx?.mode === 'divination' && state.schoolOverride) {
    Object.assign(promptOptions, state.schoolOverride);
    if (method !== 'random-divination') nextPayload.prompt = { ...asRecord(nextPayload.prompt), ...state.schoolOverride };
  }
  const request = buildResultPageRepromptRequest(
    method, question, currentTime,
    { latestPayload: { ...payload, outputLanguage: state.selectedOutputLanguage }, latestResult: chart },
    promptOptions,
  );
  const reprompted = await waitForCalculation(runRepromptInBackground<{ prompt?: { text: string }; outputLanguage?: string }>(request, {
    signal,
    timingMode: supportsResultTimingMode(method) ? state.selectedTimingMode : undefined,
  }), signal);
  const { prompt, outputLanguage: effectiveLanguage } = reprompted;
  if (!prompt?.text.trim()) throw new Error('提示词为空。');
  return {
    payload: nextPayload,
    result: {
      ...chart,
      currentTime,
      prompt,
      ...(effectiveLanguage ? { outputLanguage: effectiveLanguage } : { outputLanguage: undefined }),
      readingOptions: promptOptions,
    },
  };
}


export function restoreCalculatedResult(state: ResultState, ctx: ResultPublicationContext): CalculatedResult | undefined {
  const { restoredOverview, isOverviewSnapshot, hecan } = hydrateResultState(state, ctx);
  // 已保存盘面即使缺少请求副本也不能落入重新排盘，尤其不能重新抽签抽牌。
  const initialPayload: Record<string, unknown> | undefined = ctx.initialPayload ?? (ctx.mode === 'divination' ? {} : undefined);
  const { initialResult } = ctx;
  if (!initialPayload || !initialResult) return undefined;
  const guidance = loadGlobalRules().prompt;
  const result = { payload: initialPayload, result: initialResult };
  if (restoredOverview) {
    for (const entry of Object.values(restoredOverview.computedResults ?? {})) {
      if (entry?.payload && entry.result) state.compatSystemCache.set(resultInputKey(entry.systemId, entry.payload, guidance), entry);
    }
    return { ...result, result: { ...initialResult, data: restoredOverview } };
  }
  if (hecan && ctx.person && initialResult.prompt?.text && (!state.includeClassics || initialPayload.hecanSourcePrompts)) {
    const sources = initialPayload.hecanSourcePrompts as Partial<Record<HecanSystemId, unknown>> | undefined;
    const computedMap = Object.fromEntries(hecan.computedSystems.map((id) => {
      const source = sources?.[id];
      return [id, { systemId: id, payload: {}, result: { data: hecan.charts[id], ...(typeof source === 'string' && { prompt: { text: source } }) } }];
    }));
    return { ...result, hecan: { computedMap, omitted: hecan.omitted } };
  }
  if (!state.isPersonalHecanMode() && !isOverviewSnapshot) {
    state.resultCache.set(buildResultPageInputKey(ctx.activeMethod, initialPayload, guidance, state), result);
    return result;
  }
  return undefined;
}
