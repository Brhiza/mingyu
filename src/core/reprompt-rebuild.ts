import { ZodError } from 'zod';
import { staticDataVersion } from '../data/loaders/static-data';
import { digestMismatch, staticDataMismatch } from './reprompt-recovery';
import { asRecord } from '../lib/record-coerce';
import { inputSchemas, type Method } from '../schemas/index';
import type { FortuneTimingMode, FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { buildRebuildDigestPayload, type RepromptEnvelope } from './snapshot-envelope';
import { DomainError, unsupportedMethod } from './domain-error';
import { sameJsonValue } from './json-value';
import { digestRebuildSnapshot, getCachedRebuildDigest, setCachedRebuildDigest } from './reprompt-token-codec';
import type { RuntimeContext } from './runtime-context';
import { isRebuildMethod, type RebuildMethod } from './method-capabilities';
import { checkRemoteBudget, checkRemoteRepromptBudget, remoteCalculationContext } from './worker-budget';
import type { RepromptOutput } from '../prompt/reprompt/shared';

export const REBUILD_VERSION = 2;

/** 现行 d2 的证据标记仅描述重建内容，不参与选择算法。 */
export function rebuildEvidenceFields(method: RebuildMethod, data: Record<string, unknown>) {
  return {
    ...(method === 'minglu' && data.humanDesign ? { hdPrecision: 1 } : {}),
    ...(method === 'minglu' && (data.suyao || data.vedic || data.ziwei || data.qizheng) ? { schoolEvidence: 1 } : {}),
  };
}

export type RebuildTimingMode = Exclude<FortuneTimingMode, 'auto'>;
export function isRebuildTimingMode(value: unknown): value is RebuildTimingMode {
  return value === 'natal' || value === 'years' || value === 'months' || value === 'days';
}

function parseRebuildSource(method: RebuildMethod, input: Record<string, unknown>,
  currentTime: string, promptOptions: unknown, question: string | undefined) {
  const source = {
    ...input,
    ...(method === 'minglu' && promptOptions !== undefined ? { prompt: promptOptions } : {}),
    // 八紫合参的排盘仅依赖 input（含原候选）。命录必须用原题恢复各章。
    question: method === 'minglu' ? question : '恢复原盘',
    currentTime,
  };
  // 分开收窄以保留 method 和相应 schema 返回值的关联。
  return method === 'bazi-ziwei'
    ? { method, ...inputSchemas[method].safeParse(source) } as const
    : { method, ...inputSchemas[method].safeParse(source) } as const;
}

export async function rebuildSnapshot(method: RebuildMethod, input: Record<string, unknown>,
  currentTime: string, promptOptions: unknown, question: string | undefined, context?: RuntimeContext,
  timingMode?: FortuneTimingMode) {
  if (context?.enabledMethods && !context.enabledMethods.includes(method)) throw unsupportedMethod();
  const source = parseRebuildSource(method, input, currentTime, promptOptions, question);
  if (!source.success) throw source.error;
  const { rebuildBirthReprompt } = await import('../prompt/reprompt/birth');
  return (await rebuildBirthReprompt(source, source.data.question, promptOptions, context, timingMode)).data;
}

export type RebuildRender = (options?: FortuneTimingOptions) => Promise<RepromptOutput>;

export interface DecodedRepromptToken {
  result: RepromptEnvelope & { data: Record<string, unknown> };
  render?: RebuildRender;
}

export type TokenRequest = {
  method?: Method;
  remote?: boolean;
  question: string;
  prompt?: Record<string, unknown>;
  currentTime?: string;
};

export async function verifyRebuildToken(record: Record<string, unknown>, context?: RuntimeContext, request?: TokenRequest): Promise<DecodedRepromptToken> {
  const { input, rebuildVersion, staticDataVersion: dataset, digest, timingMode, hdPrecision, schoolEvidence, ...envelope } = record;
  const { method, version, currentTime, snapshotQuestion, promptOptions } = envelope;
  const original = asRecord(input);
  if (!isRebuildMethod(method) || rebuildVersion !== REBUILD_VERSION || typeof version !== 'string' || typeof currentTime !== 'string'
      || typeof dataset !== 'string' || !/^[a-f0-9]{64}$/.test(dataset)
      || (method === 'minglu' ? typeof snapshotQuestion !== 'string' : snapshotQuestion !== undefined)
      || (schoolEvidence !== undefined && (method !== 'minglu' || schoolEvidence !== 1))
      || (hdPrecision !== undefined && (method !== 'minglu' || hdPrecision !== 1))
      || (timingMode !== undefined && (method !== 'minglu' || !isRebuildTimingMode(timingMode)))
      || typeof digest !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(digest) || !original) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌的重建版本或资料无效，请重新排盘。', { path: 'repromptToken' });
  }
  if (dataset !== staticDataVersion) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', staticDataMismatch, { path: 'repromptToken' });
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
  const checkedSource = parseRebuildSource(method, original, currentTime, promptOptions,
    typeof snapshotQuestion === 'string' ? snapshotQuestion : undefined);
  if (!checkedSource.success) throw invalidSource();
  if (request?.remote) {
    checkRemoteBudget(method, checkedSource.data);
    checkRemoteRepromptBudget(method, { input: checkedSource.data }, request.prompt ?? promptOptions);
    context = remoteCalculationContext(method, context ?? {});
  }
  const savedEnvelope = { ...envelope, version, method, currentTime };
  const payload = buildRebuildDigestPayload(savedEnvelope, {});
  if (Object.keys(envelope).some((key) => key === 'data' || !Object.hasOwn(payload, key))) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', digestMismatch, { path: 'repromptToken' });
  }
  const issuanceMode: FortuneTimingMode = isRebuildTimingMode(timingMode) ? timingMode : 'auto';
  const { rebuildBirthReprompt } = await import('../prompt/reprompt/birth');
  const rebuilt = await rebuildBirthReprompt(checkedSource, request?.question ?? checkedSource.data.question,
    request?.prompt ?? promptOptions, context, issuanceMode, request?.currentTime).catch((error: unknown) => {
    if (error instanceof ZodError) throw invalidSource();
    throw error;
  });
  const data: Record<string, unknown> = rebuilt.data;
  const fields = rebuildEvidenceFields(method, data);
  if (hdPrecision !== fields.hdPrecision || schoolEvidence !== fields.schoolEvidence) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', digestMismatch, { path: 'repromptToken' });
  }
  payload.data = data;
  const envelopeKey = JSON.stringify([savedEnvelope, timingMode ?? null]);
  let verifiedDigest = getCachedRebuildDigest(data, envelopeKey);
  if (verifiedDigest === undefined) {
    verifiedDigest = await digestRebuildSnapshot(JSON.stringify(payload), timingMode);
    setCachedRebuildDigest(data, envelopeKey, verifiedDigest);
  }
  if (digest !== verifiedDigest) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', digestMismatch, { path: 'repromptToken' });
  }
  if (!sameJsonValue(original, data.input)) throw invalidSource();
  return { result: { ...savedEnvelope, data }, render: rebuilt.render };
}
