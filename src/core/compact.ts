import { asRecord } from '../lib/record-coerce';
import { decodeToken, encodeToken, fastSnapshotDigest, MAX_DECOMPRESSED_BYTES } from './reprompt-token-codec';
export { isRebuildRepromptToken, readStreamWithLimit } from './reprompt-token-codec';
import { RemoteBudgetError, checkRemoteJsonStructure, checkRemoteMingluCompactBudget } from './worker-budget';
import { staticDataVersion } from '../data/loaders/static-data';
import type { RuntimeContext } from './runtime-context';
import { DomainError } from './domain-error-base';
import { DERIVED_EVIDENCE_CHART_KEY, isRebuildMethod } from './method-capabilities';
import type { Method } from '../method-meta';
import { sameJsonValue } from './json-value';
import {
  buildRebuildDigestPayload, consumeFreshRemoteSnapshot, repromptSnapshot, takeFreshRemoteSnapshotSignature,
  type CompactableCalculationResult,
} from './snapshot-envelope';
import { getDefaultFortuneTimingModeProvider } from '../router-model/fortune-timing-provider';

export type { CompactableCalculationResult };

import {
  REBUILD_VERSION, isRebuildTimingMode, rebuildSnapshot, verifyRebuildToken,
  type RebuildTimingMode, type TokenRequest,
} from './reprompt-rebuild';

const REBUILD_THRESHOLD_BYTES = 32 * 1024;
const encoder = new TextEncoder();

type PendingToken = {
  signature: string;
  promise: Promise<string>;
  context?: RuntimeContext;
  timingMode?: RebuildTimingMode;
};
const MAX_PENDING_TOKENS_PER_LIMIT = 4;
const pendingTokens = new WeakMap<CompactableCalculationResult, Map<number, Set<PendingToken>>>();
/** 将完整排盘结果无状态压缩为紧凑追问令牌（供精简模式跨轮传递，免去大体积 JSON 回传）。 */
export function packRepromptToken(result: CompactableCalculationResult, maxBytes = MAX_DECOMPRESSED_BYTES, context?: RuntimeContext): Promise<string> {
  return packSnapshot(result, maxBytes, context);
}

function packSnapshot(
  result: CompactableCalculationResult,
  maxBytes: number,
  context?: RuntimeContext,
  freshVerified = false,
  allowFresh = false,
): Promise<string> {
  try {
    const snapshot = repromptSnapshot(result);
    const savedTimingMode = asRecord(result.data)?.timingMode;
    const activeMode = result.method === 'minglu'
      ? (isRebuildTimingMode(savedTimingMode) ? savedTimingMode : getDefaultFortuneTimingModeProvider()?.() ?? 'auto')
      : 'auto';
    const timingMode = activeMode === 'auto' ? undefined : activeMode;
    const recordedFreshSignature = freshVerified && allowFresh
      ? takeFreshRemoteSnapshotSignature(result, context, timingMode)
      : undefined;
    const signature = recordedFreshSignature ?? JSON.stringify(snapshot);
    const consumedFresh = recordedFreshSignature !== undefined
      || (allowFresh && consumeFreshRemoteSnapshot(result, signature, context, timingMode));
    if ((freshVerified || consumedFresh) && (result.method === 'bazi-ziwei' || result.method === 'minglu')) {
      if (result.method === 'minglu' && context?.remoteDirectResponse === true) {
        checkRemoteMingluCompactBudget(result.data.input, result.promptOptions);
      }
      return encodeRepromptToken(snapshot, signature, maxBytes, context, timingMode, true);
    }
    const pending = pendingTokens.get(result) ?? new Map<number, Set<PendingToken>>();
    const entries = pending.get(maxBytes) ?? new Set<PendingToken>();
    // A rebuild can depend on the caller's enabled methods and data loaders.
    for (const cached of entries) {
      if (cached.signature === signature && cached.context === context && cached.timingMode === timingMode) return cached.promise;
    }

    const entry: PendingToken = {
      signature,
      context,
      timingMode,
      promise: encodeRepromptToken(snapshot, signature, maxBytes, context, timingMode).finally(() => {
        if (!entries.delete(entry) || entries.size !== 0) return;
        pending.delete(maxBytes);
        if (pending.size === 0) pendingTokens.delete(result);
      }),
    };
    if (entries.size >= MAX_PENDING_TOKENS_PER_LIMIT) {
      const oldest = entries.values().next();
      if (!oldest.done) entries.delete(oldest.value);
    }
    entries.add(entry);
    pending.set(maxBytes, entries);
    pendingTokens.set(result, pending);
    return entry.promise;
  } catch (error) {
    return Promise.reject(error);
  }
}

function withoutDerivedEvidence(method: string, data: Record<string, unknown>): Record<string, unknown> {
  const chartKey = DERIVED_EVIDENCE_CHART_KEY[method as Method];
  if (!chartKey) return data;
  const omitEvidence = ({ evidenceAnalysis: _evidence, ...chart }: Record<string, unknown>) => chart;
  if (data.kind === 'range' && Array.isArray(data.branches)) {
    return { ...data, branches: data.branches.map((branch: unknown) => {
      const record = asRecord(branch);
      const chart = asRecord(record?.[chartKey]);
      return chart ? { ...record, [chartKey]: omitEvidence(chart) } : branch;
    }) };
  }
  const chart = chartKey === 'chart' ? asRecord(data.chart) : undefined;
  return chart ? { ...data, chart: omitEvidence(chart) } : omitEvidence(data);
}

async function encodeRepromptToken(
  snapshot: ReturnType<typeof repromptSnapshot>, signature: string, maxBytes: number, context?: RuntimeContext,
  timingMode?: RebuildTimingMode, fresh = false,
): Promise<string> {
  const { method, data, snapshotQuestion } = snapshot;
  const tokenData = withoutDerivedEvidence(method, data);
  const json = tokenData === data ? signature : JSON.stringify({ ...snapshot, data: tokenData });
  const rebuildLimit = Math.min(REBUILD_THRESHOLD_BYTES, maxBytes);
  // UTF-8 cannot be shorter than the UTF-16 string length.
  let bytes = json.length <= rebuildLimit ? encoder.encode(json) : undefined;
  const input = asRecord(data.input);
  if ((bytes === undefined || bytes.byteLength > rebuildLimit) && isRebuildMethod(method) && input
    && (method !== 'minglu' || typeof snapshotQuestion === 'string')) {
    // Caller-owned results can change while the rebuild is in flight.
    const { data: savedData, ...savedEnvelope } = fresh ? snapshot : structuredClone(snapshot);
    const savedInput = asRecord(savedData.input)!;
    const timing = timingMode === undefined ? {} : { timingMode };
    const recipe = { ...savedEnvelope, ...timing, input: savedInput, rebuildVersion: REBUILD_VERSION, staticDataVersion };
    // SHA-256 is always 43 base64url characters. Check the final size before rebuilding.
    if (encoder.encode(JSON.stringify({ ...recipe, digest: '0'.repeat(43) })).byteLength <= maxBytes) {
      const rebuilt = fresh ? savedData : await rebuildSnapshot(
        method, savedInput, savedEnvelope.currentTime, savedEnvelope.promptOptions, savedEnvelope.snapshotQuestion, context, timingMode,
      );
      if (fresh || sameJsonValue(savedData, rebuilt)) {
        const digest = fresh && timingMode === undefined
          ? await fastSnapshotDigest(json, bytes)
          : await fastSnapshotDigest(JSON.stringify({ ...buildRebuildDigestPayload(savedEnvelope, rebuilt), ...timing }));
        const payload = encoder.encode(JSON.stringify({ ...recipe, digest }));
        return encodeToken(payload, true);
      }
    }
    if (json.length > maxBytes || (bytes ??= encoder.encode(json)).byteLength > maxBytes) {
      throw new RemoteBudgetError('当前计算口径无法重建相同的精简盘面，请使用完整结果（responseMode: "full"）。');
    }
  }
  const raw = bytes ?? (json.length <= maxBytes ? encoder.encode(json) : undefined);
  if (raw === undefined || raw.byteLength > maxBytes) {
    throw new RemoteBudgetError('盘面超过追问令牌的原始字节上限，请使用完整结果（responseMode: "full"）。');
  }
  return encodeToken(raw, false);
}

/** 解压并校验精简追问令牌，恢复完整结果对象供 reprompt 使用。 */
export async function unpackRepromptToken(token: string, maxBytes = MAX_DECOMPRESSED_BYTES, context?: RuntimeContext, request?: TokenRequest): Promise<{
  version: string;
  method: string;
  currentTime: string;
  data: Record<string, unknown>;
  timeBasis?: unknown;
  pointTimeInput?: unknown;
  promptOptions?: unknown;
  outputLanguage?: string;
  snapshotQuestion?: string;
}> {
  const { rebuild, parsed } = await decodeToken(token, maxBytes);
  if (request?.remote) checkRemoteJsonStructure(parsed, rebuild ? undefined : 'root');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌载荷无效。', { path: 'repromptToken' });
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.method !== 'string' || typeof record.currentTime !== 'string') {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌缺少必要盘面字段。', { path: 'repromptToken' });
  }
  if (request?.method !== undefined && request.method !== record.method) {
    throw new DomainError('REPROMPT_METHOD_MISMATCH', '传入的 method 与追问令牌中的术数不一致。', { path: 'method' });
  }
  if (!rebuild) {
    if (!asRecord(record.data)) {
      throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌缺少必要盘面字段。', { path: 'repromptToken' });
    }
    return record as { version: string; method: string; currentTime: string; data: Record<string, unknown> };
  }
  return verifyRebuildToken(record, context, request);
}

function compactPagination(result: CompactableCalculationResult) {
  const data = result.data;
  const savedRange = asRecord(data.range);
  const pageSize = result.method === 'qizheng-range' ? asRecord(asRecord(data.input)?.range)?.pageSize : undefined;
  const range = savedRange && typeof pageSize === 'number' ? { ...savedRange, pageSize } : savedRange;
  const queryPage = result.method === 'zhouyi' || result.method === 'character-query' ? asRecord(data.result) : undefined;
  const page = queryPage && 'nextOffset' in queryPage
    ? { offset: queryPage.offset, ...(queryPage.limit !== undefined ? { limit: queryPage.limit } : {}), total: queryPage.total, nextOffset: queryPage.nextOffset }
    : asRecord(data.page);
  const comparison = result.method === 'ziwei-synastry'
    ? asRecord(data.comparison)
    : result.method === 'bazi-synastry'
      ? asRecord(data.candidateComparison)
      : undefined;
  const comparisonPage = asRecord(comparison?.page);
  const branches = Array.isArray(data.branches) ? data.branches : [];
  const first = asRecord(asRecord(branches[0])?.first);
  const flow = asRecord(data.flow) ?? asRecord(first?.flow);
  const period = asRecord(asRecord(flow?.period)?.page);
  const pagination = {
    ...(range && 'nextCursor' in range ? { range } : {}),
    ...(page && ('nextOffset' in page || 'nextCursor' in page) ? { page } : {}),
    ...(comparisonPage && 'nextOffset' in comparisonPage ? { comparison: { ...comparisonPage, total: comparison?.variableTotal } } : {}),
    ...(period && 'nextCursor' in period ? { period } : {}),
  };
  return Object.keys(pagination).length ? { pagination: structuredClone(pagination) } : {};
}

/** 将完整计算结果转为省流量、低 Token 的精简响应（保留 summary、prompt 与 repromptToken）。 */
export async function toCompactResult(
  result: CompactableCalculationResult,
  maxBytes?: number,
  context?: RuntimeContext,
  options?: { freshVerified?: boolean },
) {
  const compact = {
    version: result.version,
    method: result.method,
    currentTime: result.currentTime,
    ...(result.summary !== undefined ? { summary: structuredClone(result.summary) } : {}),
    prompt: structuredClone(result.prompt),
    ...compactPagination(result),
    ...(result.promptOptions !== undefined ? { promptOptions: structuredClone(result.promptOptions) } : {}),
    ...(result.outputLanguage !== undefined ? { outputLanguage: result.outputLanguage } : {}),
  };
  const repromptToken = await packSnapshot(result, maxBytes ?? MAX_DECOMPRESSED_BYTES, context, options?.freshVerified === true, true);
  return { ...compact, repromptToken };
}
