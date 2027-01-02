import { asRecord } from '../lib/record-coerce';
import { cloneJsonValue } from '../systems/shared/clone';
import {
  decodeToken, digestRebuildSnapshot, encodeRebuildToken, encodeToken, MAX_DECOMPRESSED_BYTES, REBUILD_DIGEST_PLACEHOLDER, setCachedRebuildDigest,
} from './reprompt-token-codec';
export { isRebuildRepromptToken, readStreamWithLimit } from './reprompt-token-codec';
import { RemoteBudgetError, checkRemoteJsonStructure, checkRemoteMingluCompactBudget } from './worker-budget';
import { staticDataVersion } from '../data/loaders/static-data';
import type { RuntimeContext } from './runtime-context';
import { DomainError } from './domain-error-base';
import { DERIVED_EVIDENCE_CHART_KEY, isRebuildMethod } from './method-capabilities';
import type { Method } from '../method-meta';
import { isoTime, requiredQuestion } from '../schemas/shared';
import { sameJsonValue } from './json-value';
import { assertSavedSnapshotMatch, REBUILD_DATA_TOLERANCE, snapshotTampered } from './snapshot-verify';
import {
  buildRebuildDigestPayload, consumeFreshRemoteSnapshot, repromptSnapshot,
  type CompactableCalculationResult,
} from './snapshot-envelope';

export type { CompactableCalculationResult };

import {
  REBUILD_VERSION, isRebuildTimingMode, rebuildSnapshot, rebuildEvidenceFields, verifyRebuildToken,
  type DecodedRepromptToken, type RebuildRender, type RebuildTimingMode, type TokenRequest,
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
  allowFresh = false,
): Promise<string> {
  try {
    const snapshot = repromptSnapshot(result);
    const savedTimingMode = asRecord(result.data)?.timingMode;
    const timingMode = rebuildTimingMode(result.method, savedTimingMode);
    const signature = JSON.stringify(snapshot);
    if (allowFresh && consumeFreshRemoteSnapshot(result, signature, context, timingMode) && isRebuildMethod(result.method)) {
      checkFreshCompactBudget(result, context);
      return encodeRepromptToken(snapshot, maxBytes, context, timingMode, true, signature);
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
      promise: encodeRepromptToken(snapshot, maxBytes, context, timingMode, false, signature).finally(() => {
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

function rebuildTimingMode(method: string, saved: unknown): RebuildTimingMode | undefined {
  // 省略表示原盘按 auto 签发，不得套用打包时的浏览器偏好。
  return method === 'minglu' && isRebuildTimingMode(saved) ? saved : undefined;
}

function checkFreshCompactBudget(result: CompactableCalculationResult, context?: RuntimeContext) {
  if (result.method === 'minglu' && context?.remoteDirectResponse === true) {
    checkRemoteMingluCompactBudget(result.data.input, result.promptOptions);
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
  snapshot: ReturnType<typeof repromptSnapshot>, maxBytes: number, context: RuntimeContext | undefined,
  timingMode: RebuildTimingMode | undefined, fresh: boolean, signature?: string,
): Promise<string> {
  const { method, data, snapshotQuestion } = snapshot;
  if (typeof snapshot.version !== 'string' || !snapshot.version || typeof method !== 'string' || !isoTime.safeParse(snapshot.currentTime).success || !asRecord(data)) {
    throw snapshotTampered('原盘版本、计算时刻或盘面数据缺失或无效，请使用完整原盘。', 'result');
  }
  const input = asRecord(data.input);
  if (isRebuildMethod(method) && !input) {
    throw snapshotTampered('重建原盘需要保留原始出生资料。', 'result.data.input');
  }
  if (method === 'minglu' && !requiredQuestion.safeParse(snapshotQuestion).success) {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '命录缺少有效的原题，无法生成追问令牌，请按原始资料重新排盘。', { path: 'result.snapshotQuestion' });
  }
  const tokenData = withoutDerivedEvidence(method, data);
  const json = (tokenData === data ? signature : undefined) ??
    JSON.stringify(tokenData === data ? snapshot : { ...snapshot, data: tokenData });
  const rebuildLimit = Math.min(REBUILD_THRESHOLD_BYTES, maxBytes);
  // UTF-8 cannot be shorter than the UTF-16 string length.
  let bytes = json.length <= rebuildLimit ? encoder.encode(json) : undefined;
  if ((bytes === undefined || bytes.byteLength > rebuildLimit) && isRebuildMethod(method) && input) {
    // Caller-owned results can change while the rebuild is in flight.
    const { data: savedData, ...savedEnvelope } = fresh ? snapshot : structuredClone(snapshot);
    const savedInput = asRecord(savedData.input)!;
    const timing = timingMode === undefined ? {} : { timingMode };
    const revision = rebuildEvidenceFields(method, savedData);
    const recipe = { ...savedEnvelope, ...timing, ...revision, input: savedInput, rebuildVersion: REBUILD_VERSION, staticDataVersion };
    // SHA-256 is always 43 base64url characters. Check the final size before rebuilding.
    const recipeBytes = encoder.encode(JSON.stringify({ ...recipe, digest: REBUILD_DIGEST_PLACEHOLDER }));
    if (recipeBytes.byteLength <= maxBytes) {
      const rebuilt = fresh ? savedData : await rebuildSnapshot(
        method, savedInput, savedEnvelope.currentTime, savedEnvelope.promptOptions, savedEnvelope.snapshotQuestion, context, timingMode,
      );
      if (fresh || sameJsonValue(savedData, rebuilt)) {
        const digestJson = fresh ? json : JSON.stringify(buildRebuildDigestPayload(savedEnvelope, rebuilt));
        const digest = await digestRebuildSnapshot(digestJson, timingMode, fresh ? bytes : undefined);
        if (fresh) {
          setCachedRebuildDigest(savedData, JSON.stringify([savedEnvelope, timingMode ?? null]), digest);
        }
        return encodeRebuildToken(recipeBytes, digest);
      }
      // 完整盘允许的浮点尾差只能保留原始 d1 数据。已确认事实不一致时禁止改签 d1。
      assertSavedSnapshotMatch(savedData, rebuilt, '原盘与出生资料或原解读选项不一致，无法签发追问令牌，请核对原始资料后重新排盘。', REBUILD_DATA_TOLERANCE);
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

/** Internal decoder. The rebuilt data may share state with its verified renderer. */
export async function readRepromptToken(token: string, maxBytes = MAX_DECOMPRESSED_BYTES, context?: RuntimeContext,
  request?: TokenRequest): Promise<DecodedRepromptToken> {
  const { rebuild, parsed } = await decodeToken(token, maxBytes);
  if (request?.remote) checkRemoteJsonStructure(parsed, rebuild ? undefined : 'root');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌载荷无效。', { path: 'repromptToken' });
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.version !== 'string' || !record.version || typeof record.method !== 'string' || !isoTime.safeParse(record.currentTime).success) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌缺少必要盘面字段。', { path: 'repromptToken' });
  }
  if (request?.method !== undefined && request.method !== record.method) {
    throw new DomainError('REPROMPT_METHOD_MISMATCH', '传入的 method 与追问令牌中的术数不一致。', { path: 'method' });
  }
  if (!rebuild) {
    const data = asRecord(record.data);
    if (!data || (isRebuildMethod(record.method) && !asRecord(data.input)) || (record.method === 'minglu'
      ? !requiredQuestion.safeParse(record.snapshotQuestion).success : record.snapshotQuestion !== undefined)) {
      throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌缺少必要盘面字段。', { path: 'repromptToken' });
    }
    // d1 只包含原盘信封与数据，不接受外部塞入的提示词、解读选项或 UI 状态。
    const result = record as DecodedRepromptToken['result'];
    const envelope = buildRebuildDigestPayload(result, result.data);
    if (Object.keys(record).some(key => !Object.hasOwn(envelope, key))) {
      throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌含额外的非盘面字段，请使用原令牌。', { path: 'repromptToken' });
    }
    return { result };
  }
  return verifyRebuildToken(record, context, request);
}

/** 解压并校验精简追问令牌，恢复调用方可修改的完整结果对象。 */
export async function unpackRepromptToken(token: string, maxBytes?: number, context?: RuntimeContext,
  request?: TokenRequest & { onVerified: (render: RebuildRender) => void }) {
  const { result, render } = await readRepromptToken(token, maxBytes, context, request);
  if (!render) return result;
  request?.onVerified(render);
  return { ...result, data: cloneJsonValue(result.data) };
}

function compactPagination(result: CompactableCalculationResult, clone: boolean) {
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
  return Object.keys(pagination).length ? { pagination: clone ? structuredClone(pagination) : pagination } : {};
}

function compactFields(result: CompactableCalculationResult, clone: boolean) {
  return {
    version: result.version,
    method: result.method,
    currentTime: result.currentTime,
    ...(result.summary !== undefined ? { summary: clone ? structuredClone(result.summary) : result.summary } : {}),
    prompt: clone ? structuredClone(result.prompt) : result.prompt,
    ...compactPagination(result, clone),
    ...(result.promptOptions !== undefined ? { promptOptions: clone ? structuredClone(result.promptOptions) : result.promptOptions } : {}),
    ...(result.outputLanguage !== undefined ? { outputLanguage: result.outputLanguage } : {}),
  };
}

/** 将调用方持有的完整计算结果转为精简响应。 */
export async function toCompactResult(result: CompactableCalculationResult, maxBytes?: number, context?: RuntimeContext) {
  const compact = compactFields(result, true);
  const repromptToken = await packSnapshot(result, maxBytes ?? MAX_DECOMPRESSED_BYTES, context, true);
  return { ...compact, repromptToken };
}

/** Internal handoff before any caller receives the full result. */
export async function compactCalculationResult(result: CompactableCalculationResult, maxBytes = MAX_DECOMPRESSED_BYTES, context?: RuntimeContext) {
  const compact = compactFields(result, false);
  checkFreshCompactBudget(result, context);
  const snapshot = repromptSnapshot(result);
  const timingMode = rebuildTimingMode(snapshot.method, asRecord(snapshot.data)?.timingMode);
  const repromptToken = await encodeRepromptToken(snapshot, maxBytes, context, timingMode, true);
  return { ...compact, repromptToken };
}
