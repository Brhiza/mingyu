import { ZodError } from 'zod';
import { staticDataVersion } from '../data/loaders/static-data';
import { asRecord } from '../lib/record-coerce';
import { inputSchemas, type Method } from '../schemas/index';
import { type FortuneTimingMode } from '../router-model/fortune-timing-provider';
import { buildRebuildDigestPayload, type CompactableCalculationResult } from './snapshot-envelope';
import { DomainError, unsupportedMethod } from './domain-error';
import { sameJsonValue } from './json-value';
import { fastSnapshotDigest } from './reprompt-token-codec';
import type { RuntimeContext } from './runtime-context';
import { isRebuildMethod } from './method-capabilities';
import { checkRemoteBudget, checkRemoteRepromptBudget, remoteCalculationContext } from './worker-budget';

export const REBUILD_VERSION = 2;

export type RebuildTimingMode = Exclude<FortuneTimingMode, 'auto'>;
export function isRebuildTimingMode(value: unknown): value is RebuildTimingMode {
  return value === 'natal' || value === 'years' || value === 'months' || value === 'days';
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
  const { calculate } = await import('../calculate');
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
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌的重建版本或资料无效，请重新排盘。', { path: 'repromptToken' });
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
  const payloadFields = buildRebuildDigestPayload(savedEnvelope, {});
  if (Object.keys(envelope).some((key) => key === 'data' || !Object.hasOwn(payloadFields, key))) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '重建盘面与原盘摘要不一致，请重新排盘。', { path: 'repromptToken' });
  }
  const issuanceMode: FortuneTimingMode = isRebuildTimingMode(timingMode) ? timingMode : 'auto';
  const rebuildResult = request || method === 'minglu'
    ? import('../prompt/reprompt/birth').then(({ rebuildBirthReprompt }) =>
      rebuildBirthReprompt(method, source, request?.question ?? originalQuestion, request?.prompt ?? promptOptions, context, issuanceMode))
    : rebuildSnapshot(method, original, currentTime, promptOptions, originalQuestion, context, issuanceMode)
      .then((data) => ({ data, render: undefined }));
  const rebuilt = await rebuildResult.catch((error: unknown) => {
    if (error instanceof ZodError) throw invalidSource();
    throw error;
  });
  const data: Record<string, unknown> = rebuilt.data;
  const payload = buildRebuildDigestPayload(savedEnvelope, data);
  const verifiedDigest = await fastSnapshotDigest(
    JSON.stringify(timingMode === undefined ? payload : { ...payload, timingMode }),
  );
  if (digest !== verifiedDigest) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '重建盘面与原盘摘要不一致，请重新排盘。', { path: 'repromptToken' });
  }
  if (!sameJsonValue(original, data.input)) throw invalidSource();
  if (rebuilt.render) request?.onVerified(rebuilt.render);
  return { ...savedEnvelope, data };
}
