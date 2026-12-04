import { ZodError } from 'zod';
import { buildRebuildDigestPayload, calculate } from '../calculate';
import { staticDataVersion } from '../data/loaders/static-data';
import { asRecord } from '../lib/record-coerce';
import { inputSchemas, type Method } from '../schemas/index';
import { getDefaultFortuneTimingModeProvider, type FortuneTimingMode } from '../router-model/fortune-timing-provider';
import type { CompactableCalculationResult } from './compact';
import { DomainError, unsupportedMethod } from './domain-error';
import { sameJsonValue } from './json-value';
import { fastSnapshotDigest } from './reprompt-token-codec';
import type { RuntimeContext } from './runtime-context';
import { createRemoteRebuildBudget, checkRemoteBudget, checkRemoteRepromptBudget, remoteCalculationContext } from './worker-budget';

export const REBUILD_VERSION = 2;

export type RebuildTimingMode = Exclude<FortuneTimingMode, 'auto'>;
export function isRebuildTimingMode(value: unknown): value is RebuildTimingMode {
  return value === 'natal' || value === 'years' || value === 'months' || value === 'days';
}

export function isRebuildMethod(method: unknown): method is 'bazi-ziwei' | 'minglu' {
  return method === 'bazi-ziwei' || method === 'minglu';
}

function rebuildSource(method: 'bazi-ziwei' | 'minglu', input: Record<string, unknown>,
  currentTime: string, promptOptions: unknown, question: unknown) {
  return {
    ...input,
    ...(method === 'minglu' && promptOptions !== undefined ? { prompt: promptOptions } : {}),
    question: question ?? '恢复原盘',
    currentTime,
  };
}

export async function rebuildSnapshot(method: 'bazi-ziwei' | 'minglu', input: Record<string, unknown>,
  currentTime: string, promptOptions: unknown, question: string | undefined, context?: RuntimeContext,
  timingMode?: FortuneTimingMode) {
  if (context?.enabledMethods && !context.enabledMethods.includes(method)) throw unsupportedMethod();
  const source = rebuildSource(method, input, currentTime, promptOptions, question);
  return (await calculate(method, source, context, timingMode !== undefined ? { timingMode } : undefined) as CompactableCalculationResult).data;
}

export type TokenRequest = {
  method?: Method;
  remote?: boolean;
  question: string;
  prompt?: Record<string, unknown>;
  onVerified: (render: () => Promise<{ text: string }>) => void;
};

export async function verifyRebuildToken(record: Record<string, unknown>, context?: RuntimeContext, request?: TokenRequest) {
  const { input, rebuildVersion, staticDataVersion: dataset, digest, timingMode, ...envelope } = record;
  const { method, version, currentTime, snapshotQuestion, promptOptions } = envelope;
  const original = asRecord(input);
  const validVersion = rebuildVersion === REBUILD_VERSION;
  if (!isRebuildMethod(method) || !validVersion || typeof version !== 'string' || typeof currentTime !== 'string' || dataset !== staticDataVersion
      || (method === 'minglu' && typeof snapshotQuestion !== 'string')
      || (timingMode !== undefined && (method !== 'minglu' || !isRebuildTimingMode(timingMode)))
      || typeof digest !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(digest) || !original) {
    throw new Error('追问令牌的重建版本或资料无效，请重新排盘。');
  }
  if (context?.enabledMethods && !context.enabledMethods.includes(method)) throw unsupportedMethod();
  const promptSchema = inputSchemas[method].shape.prompt;
  if (!promptSchema.safeParse(promptOptions).success) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌中的提示词选项无效，请重新排盘。', { path: 'repromptToken' });
  }
  if (request?.prompt !== undefined && !promptSchema.safeParse(request.prompt).success) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '提示词选项无效。', { path: 'prompt' });
  }
  const invalidSource = () => new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌中的原盘资料无效，请重新排盘。', { path: 'repromptToken' });
  if (Object.hasOwn(original, 'question') || Object.hasOwn(original, 'currentTime') || Object.hasOwn(original, 'outputLanguage')
    || (method === 'minglu' && Object.hasOwn(original, 'prompt'))) {
    throw invalidSource();
  }
  const originalQuestion = typeof snapshotQuestion === 'string' ? snapshotQuestion : '恢复原盘';
  const source = rebuildSource(method, original, currentTime, promptOptions, snapshotQuestion ?? originalQuestion);
  const checkedSource = inputSchemas[method].safeParse(source);
  if (!checkedSource.success) throw invalidSource();
  if (request?.remote) {
    checkRemoteBudget(method, checkedSource.data);
    checkRemoteRepromptBudget(method, { input: checkedSource.data }, request.prompt ?? promptOptions);
    context = remoteCalculationContext(method, context ?? {});
  }
  const savedEnvelope = { ...envelope, version, method, currentTime };
  const chargeRebuild = request?.remote ? createRemoteRebuildBudget(method, checkedSource.data) : undefined;
  const rebuildWithMode = async (mode: FortuneTimingMode) => {
    if (chargeRebuild && !chargeRebuild()) {
      throw new Error('重建盘面与原盘摘要不一致，已达到远端重建次数限制，请重新排盘。');
    }
    const rebuildResult = request || method === 'minglu'
      ? import('../prompt/reprompt/birth').then(({ rebuildBirthReprompt }) =>
        rebuildBirthReprompt(method, source, request?.question ?? originalQuestion, request?.prompt ?? promptOptions, context, mode))
      : rebuildSnapshot(method, original, currentTime, promptOptions, originalQuestion, context, mode)
        .then((data) => ({ data, render: undefined }));
    const rebuilt = await rebuildResult.catch((error: unknown) => {
      if (error instanceof ZodError) throw invalidSource();
      throw error;
    });
    let data: Record<string, unknown> = rebuilt.data;
    if (request && method === 'bazi-ziwei') {
      // Follow-up reconstruction appends corroboration after the other chart fields.
      const { input, charts, alignment, corroboration, ...rest } = data;
      data = { input, charts, alignment, corroboration, ...rest };
    }
    const payload = buildRebuildDigestPayload(savedEnvelope, data);
    const verifiedDigest = await fastSnapshotDigest(
      JSON.stringify(timingMode === undefined ? payload : { ...payload, timingMode }),
    );
    return { data, render: rebuilt.render, verifiedDigest };
  };
  const payloadFields = buildRebuildDigestPayload(savedEnvelope, {});
  if (Object.keys(envelope).some((key) => key === 'data' || !Object.hasOwn(payloadFields, key))) {
    throw new Error('重建盘面与原盘摘要不一致，请重新排盘。');
  }
  let issuanceMode: FortuneTimingMode = isRebuildTimingMode(timingMode) ? timingMode : 'auto';
  let rebuilt = await rebuildWithMode(issuanceMode);
  if (digest !== rebuilt.verifiedDigest && method === 'minglu' && timingMode === undefined) {
    // Mode-less browser archives may have been built with a configured default.
    const defaultMode = getDefaultFortuneTimingModeProvider()?.();
    if (isRebuildTimingMode(defaultMode) && defaultMode !== issuanceMode) {
      issuanceMode = defaultMode;
      rebuilt = await rebuildWithMode(issuanceMode);
    }
  }
  if (digest !== rebuilt.verifiedDigest) {
    throw new Error('重建盘面与原盘摘要不一致，请重新排盘。');
  }
  if (!sameJsonValue(original, rebuilt.data.input)) throw invalidSource();
  if (rebuilt.render) request?.onVerified(rebuilt.render);
  return { ...savedEnvelope, data: rebuilt.data };
}
