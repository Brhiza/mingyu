import { runRangeScanInBackground } from '../../../workers/range-runner';
import { timeReverseRangePayload } from '../../../web/workspace/history-codec';
import { methodLabels, type Method } from '../../../method-meta';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import { preloadVisualBoardAssets } from '../boards/shared/board-registry';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../../../web/web-settings';
import type { FortuneTimingMode } from '../../../router-model/fortune-timing-provider';
import type { PersonalCase } from '../../../web/workspace/history-codec';
import { ResultCache, resultInputKey } from '../../../web/workspace/result-cache';
import {
  normalizeCompatibilityPayload, type CompatComputedEntry, type MultiCompatData, runMultiCompat,
} from '../../../web/workspace/multi-compat';
import type { HecanComputedEntry } from '../../../web/workspace/multi-hecan-meta';
import {
  buildCompatibilityChartPayload, buildPersonalChartPayload, isCompatibilityChartMethod,
  isPersonalChartMethod, resolveSyncYearsRange, type CompatibilityChartTabId,
} from '../../../web/workspace/chart-payloads';
import { supportsClassicalReferences, type ResultState, type ResultPageContext } from './result-state';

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

const TIMING_SWITCH_METHODS = new Set<Method>(['bazi', 'ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime']);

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

export async function calculateMingluForCandidate(
  payload: Record<string, unknown>,
  range: NonNullable<PersonalCase['timeReverseBirthRange']>,
  rules: ReturnType<typeof loadGlobalRules>,
  timingMode?: FortuneTimingMode,
) {
  const [
    { minglu }, { mingluInput }, { baziBirthRange }, { finalizePrompt }, { resolvePromptReferenceTime },
    { normalizeOutputLanguage },
  ] = await Promise.all([
    import('../../../systems/minglu'), import('../../../schemas/birth'), import('../../../schemas/shared'),
    import('../../../prompt/prompt-finalize'), import('../../../prompt/prompt-reference-time'), import('../../../core/output-language'),
  ]);
  // The public input accepts either source. Internally Minglu dispatches birthRange
  // to BaZi and uses birth for the other sections.
  const input = mingluInput.parse(payload);
  const birthRange = baziBirthRange.parse(timeReverseRangePayload(range));
  const { outputLanguage, ...source } = input;
  const currentTime = input.currentTime ?? new Date().toISOString();
  const result = await minglu({ ...source, birthRange, currentTime }, undefined, timingMode !== undefined ? { timingMode } : undefined);
  const requestedLanguage = normalizeOutputLanguage(outputLanguage);
  return {
    ...result,
    currentTime,
    promptOptions: input.prompt,
    outputLanguage: requestedLanguage,
    prompt: finalizePrompt('minglu', result.prompt, {
      question: input.question,
      guidance: rules.prompt,
      referenceTime: resolvePromptReferenceTime('minglu', input, currentTime),
      promptOptions: input.prompt,
      outputLanguage: requestedLanguage,
    }),
  };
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
    const cache = new ResultCache<CompatComputedEntry>();
    for (const [key, entry] of state.compatSystemCache) cache.set(key, entry);
    const { result } = await waitForCalculation(runMultiCompat({
      person1: person, person2: partner, selectedSystems, relationship, question,
      options: { flowYear, syncYears, includeClassics, cache, referenceTime, retry },
    }), signal);
    state.compatSystemCache = cache;
    return { payload: { question, selectedSystems, relationship, prompt: { includeClassics } }, result };
  }

  if (state.isPersonalHecanMode(method) && person) {
    const selectedSystems = [...state.selectedHecanSystems];
    const { runMultiHecan } = await waitForCalculation(import('../../../web/workspace/multi-hecan'), signal);
    const cache = new ResultCache<HecanComputedEntry>();
    for (const [key, entry] of state.hecanSystemCache) cache.set(key, entry);
    const { result, computedMap, omitted } = await waitForCalculation(runMultiHecan({
      person, selectedSystems, question,
      options: {
        flowYear, referenceTime, includeClassics, cache, rulesSig: JSON.stringify(rules), applyGlobalRules: true,
      },
    }), signal);
    state.hecanSystemCache = cache;
    const payload: Record<string, unknown> = {
      question, selectedSystems, ...(flowYear ? { flowYear } : {}), prompt: { includeClassics },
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
    rawPayload = buildPersonalChartPayload(person, method, question, { flowYear, referenceTime });
  } else if (ctx.mode === 'compatibility' && person && partner && isCompatibilityChartMethod(method)) {
    rawPayload = buildCompatibilityChartPayload(person, partner, method, question, {
      relationship, referenceTime, flowYear, syncYears,
    });
  } else {
    rawPayload = { ...ctx.initialPayload, ...(question ? { question } : {}) };
  }

  if (method === 'astrolabe-range' || method === 'qizheng-range') {
    return {
      payload: rawPayload,
      result: await runRangeScanInBackground(method, rawPayload, { signal }) as CalculatedResult['result'],
    };
  }

  const payload = ctx.mode === 'compatibility' && isCompatibilityChartMethod(method)
    ? normalizeCompatibilityPayload(method, rawPayload, includeClassics, rules)
    : state.applyExplicitClassicsOption(method, applyGlobalRulesToPayload(
        method, rawPayload, supportsClassicalReferences(method), rules,
      ) as Record<string, unknown>);
  const candidateRange = method === 'minglu' && ctx.mode === 'personal' ? person?.timeReverseBirthRange : undefined;
  const key = buildResultPageInputKey(method, candidateRange ? { ...payload, candidateRange } : payload, rules.prompt, state);
  const cached = ctx.mode === 'compatibility'
    ? state.compatSystemCache.get(key) ?? state.resultCache.get(key)
    : ctx.mode === 'personal' ? state.resultCache.get(key) : undefined;
  if (cached) return cached;
  if (!candidateRange) {
    const { preloadMethodCalculator } = await waitForCalculation(import('../../../calculate'), signal);
    await waitForCalculation(preloadMethodCalculator(method), signal);
  }
  signal.throwIfAborted();
  const result = await waitForCalculation<CalculatedResult['result']>(candidateRange
    ? calculateMingluForCandidate(payload, candidateRange, rules, timingMode)
    : runCalculateInBackground<CalculatedResult['result']>(method, payload, {
        promptGuidance: rules.prompt, timingMode, signal,
      }), signal);
  state.resultCache.set(key, { payload, result });
  return { payload, result };
}
