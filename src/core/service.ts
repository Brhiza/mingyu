import { calculateValidated } from '../calculate';
import { renderRepromptRequest } from '../reprompt';
import { methodIds, type Method } from '../schemas/index';
import type { FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { compactCalculationResult } from './compact';
import { inputError, unsupportedMethod } from './domain-error';
import { normalizeOutputLanguage } from './output-language';
import { enabledInputSchema } from './enabled-methods';
import { EPHEMERAL_COMPACT_DATA, type RuntimeContext } from './runtime-context';
import { coerceMcpInput } from './mcp-input-coerce';
import { normalizeAgentToolInput } from './tool-input-normalizer';
type AgentNormalizerOptions = Parameters<typeof normalizeAgentToolInput>[2];
import {
  checkRemoteJsonStructure,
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
  coerceInput?: boolean;
  normalizerOptions?: AgentNormalizerOptions;
  timingOptions?: FortuneTimingOptions;
}

function applyTopLevelOutputLanguage(value: unknown, outputLanguage: string | undefined): unknown {
  if (outputLanguage === undefined || !value || typeof value !== 'object' || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (record.outputLanguage !== undefined) {
    if (normalizeOutputLanguage(record.outputLanguage) !== normalizeOutputLanguage(outputLanguage)) {
      throw inputError('顶层 outputLanguage 与 input.outputLanguage 不一致。', 'outputLanguage');
    }
    return value;
  }
  return { ...record, outputLanguage };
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
    coerceInput = false,
    normalizerOptions,
    timingOptions,
  } = options;
  if (!enabled.includes(method)) throw unsupportedMethod();
  const schema = enabledInputSchema(method, enabled);
  const { parse } = schema;
  let candidate: unknown = input;
  let parsedEmbeddedJson = false;
  if (coerceInput) {
    const firstPass = coerceMcpInput(candidate, schema, { remote });
    candidate = firstPass.value;
    parsedEmbeddedJson ||= firstPass.parsedJson;
  }
  candidate = applyTopLevelOutputLanguage(candidate, outputLanguage);
  if (normalize) {
    candidate = normalizeAgentToolInput(method, candidate, normalizerOptions);
    if (coerceInput) {
      const secondPass = coerceMcpInput(candidate, schema, { remote });
      candidate = secondPass.value;
      parsedEmbeddedJson ||= secondPass.parsedJson;
    }
    candidate = applyTopLevelOutputLanguage(candidate, outputLanguage);
  }
  if (remote && parsedEmbeddedJson) {
    checkRemoteJsonStructure(candidate);
  }
  const parsed = remote
    ? prepareRemoteCalculationInput<ReturnType<typeof parse>>(method, candidate, parse, responseMode)
    : parse(candidate);
  const ephemeralCompact = !keepFullResult && responseMode === 'compact';
  const baseContext: RuntimeContext = remote
    ? remoteCalculationContext(method, {
        ...context,
        enabledMethods: enabled,
        remoteDirectResponse: true,
        ephemeralCompactData: ephemeralCompact ? EPHEMERAL_COMPACT_DATA : undefined,
      })
    : {
        ...context,
        enabledMethods: enabled,
        ephemeralCompactData: ephemeralCompact ? EPHEMERAL_COMPACT_DATA : undefined,
      };
  const fullResult = await calculateValidated(method, parsed, baseContext, timingOptions);
  const response = responseMode !== 'compact'
    ? fullResult
    : await compactCalculationResult(fullResult, remote ? REMOTE_COMPACT_BYTES : undefined, baseContext);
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
  return renderRepromptRequest(request, enabled, { context: runtimeContext, remote }, timingOptions);
}
