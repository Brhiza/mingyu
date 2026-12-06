import { calculate } from '../calculate';
import { prepareReprompt, repromptPrepared } from '../reprompt';
import { methodIds, type Method } from '../schemas/index';
import type { FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { toCompactResult } from './compact';
import { unsupportedMethod } from './domain-error';
import { enabledInputSchema } from './enabled-methods';
import type { RuntimeContext } from './runtime-context';
import type { CompactableCalculationResult } from './snapshot-envelope';
import { normalizeAgentToolInput } from './tool-input-normalizer';
type AgentNormalizerOptions = Parameters<typeof normalizeAgentToolInput>[2];
import {
  checkRemoteRepromptBudget,
  prepareRemoteCalculationInput,
  REMOTE_COMPACT_BYTES,
  remoteCalculationContext,
} from './worker-budget';

export { describeMethod, describeMethods, getMethodJsonSchema, getRepromptJsonSchema } from './method-discovery';

export interface ExecuteCalculateOptions {
  method: Method;
  input: Record<string, unknown>;
  responseMode?: 'full' | 'compact';
  outputLanguage?: string;
  enabled?: readonly Method[];
  context?: RuntimeContext;
  remote?: boolean;
  normalize?: boolean;
  normalizerOptions?: AgentNormalizerOptions;
  timingOptions?: FortuneTimingOptions;
}

async function runCalculate(options: ExecuteCalculateOptions, keepFullResult: boolean) {
  const {
    method,
    input,
    responseMode = 'full',
    outputLanguage,
    enabled = methodIds,
    context,
    remote = false,
    normalize = false,
    normalizerOptions,
    timingOptions,
  } = options;
  if (!enabled.includes(method)) throw unsupportedMethod();
  const isRecordInput = Boolean(input) && typeof input === 'object' && !Array.isArray(input);
  const withLanguage = outputLanguage !== undefined && isRecordInput && input.outputLanguage === undefined
    ? { ...input, outputLanguage }
    : input;
  const candidate = normalize
    ? normalizeAgentToolInput(method, withLanguage, normalizerOptions)
    : withLanguage;
  const { parse } = enabledInputSchema(method, enabled);
  const parsed = remote
    ? prepareRemoteCalculationInput(method, candidate, parse, responseMode)
    : parse(candidate);
  const ephemeralCompact = !keepFullResult && responseMode === 'compact';
  const baseContext: RuntimeContext = remote
    ? remoteCalculationContext(method, {
        ...context,
        enabledMethods: enabled,
        remoteDirectResponse: true,
        ...(ephemeralCompact ? { ephemeralCompactData: true } : {}),
      })
    : {
        ...context,
        enabledMethods: enabled,
        ...(ephemeralCompact ? { ephemeralCompactData: true } : {}),
      };
  const fullResult = await calculate(method, parsed, baseContext, timingOptions) as CompactableCalculationResult;
  const response = responseMode !== 'compact'
    ? fullResult
    : await toCompactResult(fullResult, remote ? REMOTE_COMPACT_BYTES : undefined, baseContext, { freshVerified: true });
  return { response, fullResult };
}

export async function executeCalculateDetailed(options: ExecuteCalculateOptions) {
  return runCalculate(options, true);
}

export async function executeCalculate(options: ExecuteCalculateOptions) {
  return (await runCalculate(options, false)).response;
}

export interface ExecuteRepromptOptions {
  request: unknown;
  enabled?: readonly Method[];
  context?: RuntimeContext;
  remote?: boolean;
  timingOptions?: FortuneTimingOptions;
}

export async function executeReprompt(options: ExecuteRepromptOptions) {
  const { request, enabled = methodIds, context, remote = false, timingOptions } = options;
  const runtimeContext: RuntimeContext = { ...context, enabledMethods: enabled };
  const prepared = await prepareReprompt(request, enabled, { context: runtimeContext, remote });
  if (remote) {
    checkRemoteRepromptBudget(prepared.method, prepared.result.data, prepared.prompt ?? prepared.result.promptOptions);
  }
  const execContext = remote ? remoteCalculationContext(prepared.method, runtimeContext) : runtimeContext;
  return repromptPrepared(prepared, execContext, timingOptions);
}
