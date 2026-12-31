import { documentPrompt, sourcePromptDocument } from './prompt/prompt-document';
import { resolveFortuneTimingMode, type FortuneTimingOptions } from './router-model/fortune-timing-provider';
import { finalizeMethodPrompt } from './prompt/prompt-finalize';
import { createRepromptRequest, methodIds, repromptInput, type Method } from './schemas/index';
import { AssetLoadError } from './data/loaders/json-asset';
import { checkRemoteRepromptBudget, REMOTE_COMPACT_BYTES, RemoteBudgetError, RemoteInputStructureError, remoteCalculationContext, } from './core/worker-budget';
import { isRebuildRepromptToken, readRepromptToken } from './core/compact';
import { nowWholeSecondIso } from './core/whole-second-iso';
import type { DecodedRepromptToken, RebuildRender } from './core/reprompt-rebuild';
import { DomainError, fromZodError, unsupportedMethod } from './core/domain-error';
import { cloneJsonValue } from './systems/shared/clone';
import { interpretSnapshotError, type RepromptHandler, type RepromptOutput } from './prompt/reprompt/shared';
import type { RuntimeContext } from './core/runtime-context';
import { referenceHandlers } from './prompt/reprompt/reference';
import { birthHandlers } from './prompt/reprompt/birth';
import { divinationHandlers } from './prompt/reprompt/divination';

const handlers = { ...referenceHandlers, ...birthHandlers, ...divinationHandlers } satisfies Record<Method, RepromptHandler>;

const requestSchema = createRepromptRequest(methodIds);
type RepromptInput = import('zod').output<typeof repromptInput>;
const verifiedMutableRequests = new WeakMap<RepromptInput, { snapshot: string; render: RebuildRender }>();

interface PrepareRepromptOptions {
  context?: RuntimeContext;
  remote?: boolean;
  maxBytes?: number;
}

async function resolveReprompt(
  value: unknown,
  enabled: readonly string[],
  { context, remote, maxBytes }: PrepareRepromptOptions,
): Promise<{ request: RepromptInput; render?: RebuildRender }> {
  const checked = requestSchema.safeParse(value);
  if (!checked.success) throw fromZodError(checked.error);
  const { repromptToken, ...request } = checked.data;
  let resolved: RepromptInput;
  let render: RebuildRender | undefined;
  if (repromptToken !== undefined) {
    if (request.method && !enabled.includes(request.method)) throw unsupportedMethod();
    let result: DecodedRepromptToken['result'];
    try {
      ({ result, render } = await readRepromptToken(repromptToken, remote ? REMOTE_COMPACT_BYTES : maxBytes, { ...context, enabledMethods: enabled }, {
        method: request.method, remote, question: request.question, prompt: request.prompt,
        currentTime: request.currentTime,
      }));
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
  } else {
    // The request schema required both fields and already checked the saved result.
    const { method, result, ...options } = request;
    if (!method || !result) throw new DomainError('INPUT_VALIDATION_ERROR', '请同时提供 method 与完整 result。', { path: 'result' });
    resolved = { ...options, method, result };
  }
  if (!enabled.includes(resolved.method)) throw unsupportedMethod();

  return { request: resolved, render };
}

export async function prepareReprompt(value: unknown, enabled: readonly string[] = methodIds, options: PrepareRepromptOptions = {}) {
  const { request, render } = await resolveReprompt(value, enabled, options);
  if (render) {
    request.result.data = cloneJsonValue(request.result.data);
    verifiedMutableRequests.set(request, { render, snapshot: JSON.stringify(request) });
  }
  return request;
}

export async function reprompt(value: unknown, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const timingMode = resolveFortuneTimingMode(options?.timingMode);
  return renderRepromptRequest(value, context?.enabledMethods, { context }, { timingMode });
}

/** Resolve and consume the verified renderer without giving callers the intermediate result. */
export async function renderRepromptRequest(
  value: unknown, enabled: readonly string[] = methodIds, options: PrepareRepromptOptions = {}, timingOptions?: FortuneTimingOptions,
) {
  const { request, render } = await resolveReprompt(value, enabled, options);
  const { context, remote } = options;
  context?.signal?.throwIfAborted();
  if (remote) checkRemoteRepromptBudget(request.method, request.result.data, request.prompt ?? request.result.promptOptions);
  const execContext = remote ? remoteCalculationContext(request.method, context ?? {}) : context;
  return renderPrepared(request, execContext, timingOptions, render);
}

export async function repromptPrepared(request: RepromptInput, context?: RuntimeContext, options?: FortuneTimingOptions) {
  return renderPrepared(request, context, options);
}

async function renderPrepared(
  request: RepromptInput, context: RuntimeContext | undefined, options?: FortuneTimingOptions, verifiedRender?: RebuildRender,
) {
  const timingMode = resolveFortuneTimingMode(options?.timingMode);
  const data = request.result.data;
  const currentTime = request.currentTime ?? nowWholeSecondIso();
  const promptOptions = request.prompt ?? request.result.promptOptions;
  let rawPrompt: RepromptOutput;
  try {
    const rebuilt = verifiedMutableRequests.get(request);
    const render = verifiedRender ?? (rebuilt?.snapshot === JSON.stringify(request) ? rebuilt?.render : undefined);
    rawPrompt = render
      ? await render({ timingMode })
      : await handlers[request.method]({ request, data, currentTime, promptOptions, context, timingMode });
  } catch (error) {
    throw interpretSnapshotError(error, request);
  }
  context?.signal?.throwIfAborted();
  const { promptMeta } = rawPrompt;
  const doc = sourcePromptDocument(rawPrompt);
  const promptBody = doc ? documentPrompt(doc) : (() => {
    const { promptMeta: _meta, ...rest } = rawPrompt;
    return rest;
  })();
  const { prompt, outputLanguage: effectiveOutputLanguage } = finalizeMethodPrompt(request.method, promptBody, {
    question: request.question,
    inputSource: data.input,
    selectedMethod: data.selectedMethod,
    promptOptions,
    outputLanguage: request.outputLanguage !== undefined ? request.outputLanguage : request.result.outputLanguage,
    ...(promptMeta !== undefined ? { promptMeta } : {}),
    context,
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
