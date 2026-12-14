import { runRangeScanInBackground } from '../../../workers/range-runner';
import { methodLabels, type Method } from '../../../method-meta';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { preloadVisualBoardAssets } from '../boards/shared/board-registry';
import { resolveCalculationRequest } from '../../../web/workspace/calculation-request';
import { loadGlobalRules } from '../../../web/web-settings';
import { ResultCache, resultInputKey } from '../../../web/workspace/result-cache';
import {
  type CompatComputedEntry, type MultiCompatData, runMultiCompat,
} from '../../../web/workspace/multi-compat';
import type { HecanComputedEntry } from '../../../web/workspace/multi-hecan-meta';
import {
  buildCompatibilityChartPayload, buildPersonalChartPayload, isCompatibilityChartMethod,
  isPersonalChartMethod, resolveSyncYearsRange, type CompatibilityChartTabId,
} from '../../../web/workspace/chart-payloads';
import { type ResultState, type ResultPageContext } from './result-state';
import { buildPersonalAdvancedPayloadOptions } from './result-advanced-options';

export function waitForCalculation<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
  return Promise.race([work, cancelled]).finally(() => signal.removeEventListener('abort', abort));
}

export { buildPersonalChartPayload as buildPersonalResultPayload };

const TIMING_SWITCH_METHODS = new Set<Method>(['bazi', 'ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime', 'minglu']);

export function supportsResultTimingMode(method: Method): boolean {
  return TIMING_SWITCH_METHODS.has(method);
}

export function buildResultPageInputKey(
  method: Method,
  payload: Record<string, unknown>,
  guidance: ReturnType<typeof loadGlobalRules>['prompt'],
  state: Pick<ResultState, 'selectedTimingMode'>,
): string {
  return resultInputKey(method, payload,
    supportsResultTimingMode(method) ? { ...guidance, timingMode: state.selectedTimingMode } : guidance);
}

export type CompatRetry = { systemId: CompatibilityChartTabId; previous: MultiCompatData };
export type CalculatedResult = {
  payload: Record<string, unknown>;
  result: NonNullable<ResultPageContext['initialResult']>;
  hecan?: {
    computedMap: ResultState['latestHecanComputedMap'];
    omitted: ResultState['latestHecanOmitted'];
  };
};

export async function calculateResult(
  state: ResultState,
  ctx: ResultPageContext,
  question: string,
  signal: AbortSignal,
  retry?: CompatRetry,
): Promise<CalculatedResult> {
  const method = ctx.activeMethod;
  const rules = loadGlobalRules();
  const { includeClassics, selectedFlowYear: flowYear, referenceTime } = state;
  const syncYears = resolveSyncYearsRange(state.selectedSyncYearsPreset, flowYear ?? state.flowCurrentYear);
  const timingMode = supportsResultTimingMode(method) && state.selectedTimingMode !== rules.prompt.timingMode
    ? state.selectedTimingMode : undefined;
  const { person, partner } = ctx;
  const relationship = state.compatRelationship;

  if (state.isCompatOverviewMode() && person && partner) {
    const selectedSystems = [...state.selectedCompatSystems];
    const cache = state.compatSystemCache.clone();
    const { result } = await waitForCalculation(runMultiCompat({
      person1: person, person2: partner, selectedSystems, relationship, question,
      options: {
        flowYear, syncYears, includeClassics, outputLanguage: state.selectedOutputLanguage,
        cache, referenceTime, retry, signal, fallbackReferenceTime: state.defaultReferenceTime,
      },
    }), signal);
    state.compatSystemCache = cache;
    return {
      payload: {
        question, selectedSystems, relationship, prompt: { includeClassics },
        ...(state.selectedOutputLanguage !== 'zh-CN' ? { outputLanguage: state.selectedOutputLanguage } : {}),
      },
      result,
    };
  }

  if (state.isPersonalHecanMode(method) && person) {
    const selectedSystems = [...state.selectedHecanSystems];
    const { runMultiHecan } = await waitForCalculation(import('../../../web/workspace/multi-hecan'), signal);
    const cache = state.hecanSystemCache.clone();
    const { result, computedMap, omitted } = await waitForCalculation(runMultiHecan({
      person, selectedSystems, question,
      options: {
        flowYear, referenceTime, includeClassics, outputLanguage: state.selectedOutputLanguage,
        cache, signal, fallbackReferenceTime: state.defaultReferenceTime,
        applyGlobalRules: true,
      },
    }), signal);
    state.hecanSystemCache = cache;
    const payload: Record<string, unknown> = {
      question, selectedSystems, ...(flowYear ? { flowYear } : {}), prompt: { includeClassics },
      ...(referenceTime ? { referenceTime } : {}),
      ...(state.selectedOutputLanguage !== 'zh-CN' ? { outputLanguage: state.selectedOutputLanguage } : {}),
    };
    if (includeClassics) {
      payload.hecanSourcePrompts = Object.fromEntries(Object.entries(computedMap).map(
        ([id, entry]) => [id, entry.result.prompt?.text],
      ));
    }
    return { payload, result, hecan: { computedMap, omitted } };
  }

  preloadVisualBoardAssets(method);
  let rawPayload: Record<string, unknown>;
  if (ctx.mode === 'personal' && person && isPersonalChartMethod(method)) {
    const advanced = buildPersonalAdvancedPayloadOptions(method, state.advancedOptions);
    rawPayload = buildPersonalChartPayload(person, method, question, {
      flowYear,
      estimateMingluAtMidpoint: method === 'minglu' && person.birthTimeKind === 'candidate-midpoint',
      referenceTime: referenceTime || undefined,
      fallbackReferenceTime: state.defaultReferenceTime || undefined,
      ...advanced,
    });
  } else if (ctx.mode === 'compatibility' && person && partner && isCompatibilityChartMethod(method)) {
    rawPayload = buildCompatibilityChartPayload(person, partner, method, question, {
      relationship,
      referenceTime: referenceTime || undefined,
      fallbackReferenceTime: state.defaultReferenceTime || undefined,
      flowYear,
      syncYears,
    });
  } else {
    rawPayload = { ...ctx.initialPayload, ...(question ? { question } : {}) };
  }

  const payload = resolveCalculationRequest(method, rawPayload, {
    includeClassics, outputLanguage: state.selectedOutputLanguage,
  }, rules);

  if (method === 'astrolabe-range' || method === 'qizheng-range') {
    return {
      payload,
      result: await runRangeScanInBackground(method, payload, { signal }) as CalculatedResult['result'],
    };
  }
  const key = buildResultPageInputKey(method, payload, rules.prompt, state);
  const cached = ctx.mode === 'compatibility'
    ? state.compatSystemCache.get(key) ?? state.resultCache.get(key)
    : ctx.mode === 'personal' ? state.resultCache.get(key) : undefined;
  if (cached) return cached;
  const { preloadMethodCalculator } = await waitForCalculation(import('../../../calculate'), signal);
  await waitForCalculation(preloadMethodCalculator(method), signal);
  signal.throwIfAborted();
  const result = await waitForCalculation<CalculatedResult['result']>(
    runCalculateInBackground<CalculatedResult['result']>(method, payload, {
      promptGuidance: rules.prompt, timingMode, signal,
    }), signal);
  state.resultCache.set(key, { payload, result });
  return { payload, result };
}
