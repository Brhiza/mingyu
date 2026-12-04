import { resolveFortuneTimingMode, type FortuneTimingOptions } from './router-model/fortune-timing-provider';
import { resolvePromptReferenceTime } from './prompt/prompt-reference-time';
import { normalizeOutputLanguage } from './core/output-language';
import { finalizePrompt } from './prompt/prompt-finalize';
import { createRepromptRequest, methodIds, repromptInput, type Method } from './schemas/index';
import { AssetLoadError } from './data/loaders/json-asset';
import { REMOTE_COMPACT_BYTES, RemoteBudgetError } from './core/worker-budget';
import { isRebuildRepromptToken, unpackRepromptToken } from './core/compact';
import { DomainError, fromZodError, unsupportedMethod } from './core/domain-error';
import { interpretSnapshotError, type RepromptHandler } from './prompt/reprompt/shared';
import type { RuntimeContext } from './core/runtime-context';
import { referenceHandlers } from './prompt/reprompt/reference';
import { birthHandlers } from './prompt/reprompt/birth';
import { divinationHandlers } from './prompt/reprompt/divination';
import { randomDivinationMethods } from './core/random-methods';
import { RemoteInputStructureError } from './lib/json-bounds';

const handlers = { ...referenceHandlers, ...birthHandlers, ...divinationHandlers } satisfies Record<Method, RepromptHandler>;

const requestSchema = createRepromptRequest(methodIds);
const rebuiltPrompt = Symbol('rebuiltPrompt');
type RepromptInput = import('zod').output<typeof repromptInput> & {
  [rebuiltPrompt]?: {
    snapshot: string;
    render: (options?: FortuneTimingOptions) => Promise<{ text: string }>;
  };
};

interface PrepareRepromptOptions {
  context?: RuntimeContext;
  remote?: boolean;
  maxBytes?: number;
}

export async function prepareReprompt(
  value: unknown,
  enabled: readonly string[] = methodIds,
  { context, remote, maxBytes }: PrepareRepromptOptions = {},
): Promise<RepromptInput> {
  const checked = requestSchema.safeParse(value);
  if (!checked.success) throw fromZodError(checked.error);
  const { repromptToken, ...request } = checked.data;
  let resolved: RepromptInput;
  if (repromptToken !== undefined) {
    if (request.method && !enabled.includes(request.method)) throw unsupportedMethod();
    let result: Awaited<ReturnType<typeof unpackRepromptToken>>;
    let render: (() => Promise<{ text: string }>) | undefined;
    try {
      result = await unpackRepromptToken(repromptToken, remote ? REMOTE_COMPACT_BYTES : maxBytes, { ...context, enabledMethods: enabled }, {
        method: request.method, remote, question: request.question, prompt: request.prompt,
        onVerified: (verified) => { render = verified; },
      });
    } catch (cause) {
      if (cause instanceof DomainError || (remote && (
        cause instanceof RemoteInputStructureError || cause instanceof RemoteBudgetError || cause instanceof AssetLoadError
      ))) throw cause;
      throw new DomainError('REPROMPT_TOKEN_INVALID', cause instanceof Error ? cause.message : '无效的追问令牌格式。',
        { path: 'repromptToken', cause });
    }
    const decoded = repromptInput.safeParse({ ...request, method: result.method, result });
    if (!decoded.success) {
      if (isRebuildRepromptToken(repromptToken) && decoded.error.issues.some(({ path }) => path[0] === 'result')) {
        throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌中的原盘资料无效，请重新排盘。', { path: 'repromptToken' });
      }
      throw fromZodError(decoded.error);
    }
    resolved = decoded.data;
    if (render) {
      Object.defineProperty(resolved, rebuiltPrompt, { value: { render, snapshot: JSON.stringify(resolved) } });
    }
  } else {
    // The request schema required both fields and already checked the saved result.
    const { method, result, ...options } = request;
    if (!method || !result) throw new DomainError('INPUT_VALIDATION_ERROR', '请同时提供 method 与完整 result。', { path: 'result' });
    resolved = { ...options, method, result };
  }
  if (!enabled.includes(resolved.method)) throw unsupportedMethod();

  return resolved;
}

export async function reprompt(value: unknown, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const timingMode = resolveFortuneTimingMode(options?.timingMode);
  return repromptPrepared(await prepareReprompt(value, context?.enabledMethods, { context }), context, { timingMode });
}

export async function repromptPrepared(request: RepromptInput, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const timingMode = resolveFortuneTimingMode(options?.timingMode);
  const data = request.result.data;
  const currentTime = request.currentTime ?? new Date().toISOString();
  const promptOptions = request.prompt ?? request.result.promptOptions;
  let rawPrompt: Awaited<ReturnType<RepromptHandler>>;
  try {
    const rebuilt = request[rebuiltPrompt];
    rawPrompt = rebuilt?.snapshot === JSON.stringify(request)
      ? await rebuilt.render({ timingMode })
      : await handlers[request.method]({ request, data, currentTime, promptOptions, context, timingMode });
  } catch (error) {
    throw interpretSnapshotError(error, request);
  }
  const guidanceMethod = request.method === 'random-divination'
    ? randomDivinationMethods.find((method) => method === data.selectedMethod) ?? request.method
    : request.method;
  const anchorRef = resolvePromptReferenceTime(request.method, data.input, request.currentTime ?? request.result.currentTime);
  const effectiveOutputLanguage = normalizeOutputLanguage(
    request.outputLanguage !== undefined ? request.outputLanguage : request.result.outputLanguage,
  );
  const prompt = finalizePrompt(guidanceMethod, rawPrompt, {
    question: request.question, guidance: context?.promptGuidance, referenceTime: anchorRef,
    promptOptions, profile: context?.promptProfile, outputLanguage: effectiveOutputLanguage,
  });
  return {
    version: '2.0.0',
    method: request.method,
    currentTime,
    source: 'caller-supplied-result',
    prompt,
    ...(effectiveOutputLanguage ? { outputLanguage: effectiveOutputLanguage } : {}),
  };
}
