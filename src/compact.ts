import { checkRemoteBudget, checkRemoteRepromptBudget, remoteCalculationContext, RemoteBudgetError } from './worker-budget';
import { staticDataVersion } from './static-data';
import type { RuntimeContext } from './runtime-context';
import { DomainError, unsupportedMethod } from './domain-error';
import { sameJsonValue } from './json-value';
import { checkRemoteJsonStructure } from './lib/json-bounds';
import { inputSchemas, type Method } from './schema';
import { ZodError } from 'zod';
import { buildRebuildDigestPayload, calculate, repromptSnapshot, takeFreshRemoteSnapshot } from './calculate';
import { getDefaultFortuneTimingModeProvider, getTransientFortuneTimingMode, type FortuneTimingMode } from './router-model/fortune-timing-provider';
import type { LegacyFortuneScope } from './router-model/fortune-scope';

const TOKEN_PREFIX = 'mingyu:v2:d1:';
const REBUILD_TOKEN_PREFIX = 'mingyu:v2:d2:';
// 版本 2 直接使用原盘 JSON 顺序，旧令牌仍按排序后的 JSON 校验。
const REBUILD_VERSION = 2;
// A small rebuild recipe avoids compressing the much larger aggregate chart.
const REBUILD_THRESHOLD_BYTES = 32 * 1024;
const MAX_DECOMPRESSED_BYTES = 4 * 1024 * 1024;
const encoder = new TextEncoder();

export function isRebuildRepromptToken(token: string) {
  return token.startsWith(REBUILD_TOKEN_PREFIX);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string, maxBytes: number): Uint8Array<ArrayBuffer> {
  if (Math.floor(input.length * 3 / 4) > maxBytes) {
    throw new RemoteBudgetError('追问令牌的压缩数据格式无效或超出大小限制。');
  }
  if (!/^[A-Za-z0-9_-]+$/.test(input)) throw new Error('追问令牌的压缩数据格式无效。');
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  if (binary.length > maxBytes) throw new RemoteBudgetError('追问令牌压缩后超出大小限制。');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  limitError: () => Error = () => new RemoteBudgetError('追问令牌解压后超出大小限制。'),
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw limitError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function deflateBytes(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(raw).then(() => writer.close());
  const [compressed] = await Promise.all([readStreamWithLimit(cs.readable, MAX_DECOMPRESSED_BYTES), writePromise]);
  return compressed;
}

async function inflateBytes(compressed: Uint8Array<ArrayBuffer>, maxBytes: number): Promise<Uint8Array> {
  let offset = 0;
  const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      if (offset === compressed.length) {
        controller.close();
      } else {
        const end = Math.min(offset + 16 * 1024, compressed.length);
        controller.enqueue(compressed.subarray(offset, end));
        offset = end;
      }
    },
  });
  return readStreamWithLimit(input.pipeThrough(new DecompressionStream('deflate-raw')), maxBytes);
}

export interface CompactableCalculationResult {
  [key: string]: unknown;
  version: string;
  method: string;
  currentTime: string;
  data: Record<string, unknown>;
  summary?: unknown;
  prompt: { text: string };
  timeBasis?: unknown;
  pointTimeInput?: unknown;
  promptOptions?: unknown;
  outputLanguage?: string;
  snapshotQuestion?: string;
}

type PendingToken = {
  signature: string;
  promise: Promise<string>;
  context?: RuntimeContext;
  timingMode?: RebuildTimingMode;
};
type RebuildTimingMode = Exclude<FortuneTimingMode, 'auto'>;
function isRebuildTimingMode(value: unknown): value is RebuildTimingMode {
  return value === 'natal' || value === 'years' || value === 'months' || value === 'days';
}

const MAX_PENDING_TOKENS_PER_LIMIT = 4;
const pendingTokens = new WeakMap<CompactableCalculationResult, Map<number, Set<PendingToken>>>();
/** 将完整排盘结果无状态压缩为紧凑追问令牌（供精简模式跨轮传递，免去大体积 JSON 回传）。 */
export function packRepromptToken(result: CompactableCalculationResult, maxBytes = MAX_DECOMPRESSED_BYTES, context?: RuntimeContext): Promise<string> {
  return packSnapshot(result, maxBytes, context);
}

function packSnapshot(result: CompactableCalculationResult, maxBytes: number, context?: RuntimeContext, mayUseFreshResult = false): Promise<string> {
  try {
    const snapshot = repromptSnapshot(result);
    const signature = JSON.stringify(snapshot);
    const activeMode = result.method === 'minglu'
      ? getTransientFortuneTimingMode() ?? getDefaultFortuneTimingModeProvider()?.() ?? 'auto'
      : 'auto';
    const timingMode = activeMode === 'auto' ? undefined : activeMode;
    if (mayUseFreshResult && takeFreshRemoteSnapshot(result, context, signature)) {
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

async function fastSnapshotDigest(json: string, bytes = encoder.encode(json)): Promise<string> {
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

function legacySnapshotDigest(value: unknown): Promise<string> {
  const json = JSON.stringify(value, (_, item: unknown) => {
    const record = asRecord(item);
    return record ? Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]])) : item;
  });
  return fastSnapshotDigest(json);
}

function isRebuildMethod(method: unknown): method is 'bazi-ziwei' | 'minglu' {
  return method === 'bazi-ziwei' || method === 'minglu';
}

async function rebuildSnapshot(method: 'bazi-ziwei' | 'minglu', input: Record<string, unknown>,
  currentTime: string, promptOptions: unknown, question: string | undefined, context?: RuntimeContext) {
  if (context?.enabledMethods && !context.enabledMethods.includes(method)) throw unsupportedMethod();
  return (await calculate(method, {
    ...input,
    ...(method === 'minglu' && promptOptions !== undefined ? { prompt: promptOptions } : {}),
    question: question ?? '恢复原盘',
    currentTime,
  }, context) as CompactableCalculationResult).data;
}

const derivedEvidenceMethods = new Set(['meihua', 'liuyao', 'liuren', 'qimen', 'taiyi', 'jinkoujue']);

function withoutDerivedEvidence(method: string, data: Record<string, unknown>): Record<string, unknown> {
  if (!derivedEvidenceMethods.has(method)) return data;
  const omitEvidence = ({ evidenceAnalysis: _evidence, ...chart }: Record<string, unknown>) => chart;
  const chartKey = method === 'taiyi' ? 'chart' : 'data';
  if (data.kind === 'range' && Array.isArray(data.branches)) {
    return { ...data, branches: data.branches.map((branch: unknown) => {
      const record = asRecord(branch);
      const chart = asRecord(record?.[chartKey]);
      return chart ? { ...record, [chartKey]: omitEvidence(chart) } : branch;
    }) };
  }
  const chart = method === 'taiyi' ? asRecord(data.chart) : undefined;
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
        method, savedInput, savedEnvelope.currentTime, savedEnvelope.promptOptions, savedEnvelope.snapshotQuestion, context,
      );
      if (fresh || sameJsonValue(savedData, rebuilt)) {
        const digest = fresh && timingMode === undefined
          ? await fastSnapshotDigest(json, bytes)
          : await fastSnapshotDigest(JSON.stringify({ ...buildRebuildDigestPayload(savedEnvelope, rebuilt), ...timing }));
        const payload = encoder.encode(JSON.stringify({ ...recipe, digest }));
        return `${REBUILD_TOKEN_PREFIX}${bytesToBase64Url(await deflateBytes(payload))}`;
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
  return `${TOKEN_PREFIX}${bytesToBase64Url(await deflateBytes(raw))}`;
}

type TokenRequest = {
  method?: Method;
  remote?: boolean;
  question: string;
  prompt?: Record<string, unknown>;
  onVerified: (render: () => Promise<{ text: string }>) => void;
};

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
  const rebuild = typeof token === 'string' && isRebuildRepromptToken(token);
  if (!rebuild && (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX))) {
    throw new Error('无效的追问令牌格式。');
  }
  const body = token.slice((rebuild ? REBUILD_TOKEN_PREFIX : TOKEN_PREFIX).length);
  if (!body) throw new Error('追问令牌内容为空。');
  let raw: Uint8Array;
  try {
    // Deflate can expand incompressible input slightly.
    const maxCompressed = Math.min(MAX_DECOMPRESSED_BYTES, maxBytes + Math.ceil(maxBytes / 1024) + 64);
    raw = await inflateBytes(base64UrlToBytes(body, maxCompressed), maxBytes);
  } catch (error) {
    if (error instanceof RemoteBudgetError) throw error;
    throw new Error(`追问令牌损坏或无法解压：${error instanceof Error ? error.message : '未知错误'}`);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(raw)); }
  catch { throw new Error('追问令牌载荷须为有效 JSON。'); }
  if (request?.remote) checkRemoteJsonStructure(parsed, rebuild ? undefined : 'root');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('追问令牌载荷无效。');
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.method !== 'string' || typeof record.currentTime !== 'string') {
    throw new Error('追问令牌缺少必要盘面字段。');
  }
  if (request?.method !== undefined && request.method !== record.method) {
    throw new DomainError('REPROMPT_METHOD_MISMATCH', '传入的 method 与追问令牌中的术数不一致。', { path: 'method' });
  }
  if (!rebuild) {
    if (!asRecord(record.data)) throw new Error('追问令牌缺少必要盘面字段。');
    return record as { version: string; method: string; currentTime: string; data: Record<string, unknown> };
  }
  const { input, rebuildVersion, staticDataVersion: dataset, digest, timingMode, ...envelope } = record;
  const { method, version, currentTime, snapshotQuestion, promptOptions } = envelope;
  const original = asRecord(input);
  const validVersion = rebuildVersion === REBUILD_VERSION || rebuildVersion === 1
    || (rebuildVersion === undefined && method === 'bazi-ziwei');
  if (!isRebuildMethod(method) || !validVersion || typeof version !== 'string' || typeof currentTime !== 'string' || dataset !== staticDataVersion
      || (method === 'minglu' && typeof snapshotQuestion !== 'string')
      || (timingMode !== undefined && (method !== 'minglu' || rebuildVersion !== REBUILD_VERSION || !isRebuildTimingMode(timingMode)))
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
  const source = {
    ...original,
    ...(method === 'minglu' && promptOptions !== undefined ? { prompt: promptOptions } : {}),
    question: snapshotQuestion ?? originalQuestion,
    currentTime,
  };
  const checkedSource = inputSchemas[method].safeParse(source);
  if (!checkedSource.success) throw invalidSource();
  if (request?.remote) {
    checkRemoteBudget(method, checkedSource.data);
    checkRemoteRepromptBudget(method, { input: checkedSource.data }, request.prompt ?? promptOptions);
    context = remoteCalculationContext(method, context ?? {});
  }
  const savedEnvelope = { ...envelope, version, method, currentTime };
  const rebuildWithMode = async (mode: FortuneTimingMode, legacyFortuneScope?: LegacyFortuneScope) => {
    const rebuildResult = request || method === 'minglu'
      ? import('./reprompt/birth').then(({ rebuildBirthReprompt }) =>
        rebuildBirthReprompt(method, source, request?.question ?? originalQuestion, request?.prompt ?? promptOptions, context, mode, legacyFortuneScope))
      : rebuildSnapshot(method, original, currentTime, promptOptions, originalQuestion, context)
        .then((data) => ({ data, render: undefined }));
    const rebuilt = await rebuildResult.catch((error: unknown) => {
      if (error instanceof ZodError) throw invalidSource();
      throw error;
    });
    let data: Record<string, unknown> = rebuilt.data;
    if (rebuildVersion === REBUILD_VERSION && request && method === 'bazi-ziwei') {
      // Follow-up reconstruction appends corroboration after the other chart fields.
      const { input, charts, alignment, corroboration, ...rest } = data;
      data = { input, charts, alignment, corroboration, ...rest };
    }
    const payload = buildRebuildDigestPayload(savedEnvelope, data);
    const verifiedDigest = rebuildVersion === REBUILD_VERSION
      ? await fastSnapshotDigest(JSON.stringify(timingMode === undefined ? payload : { ...payload, timingMode }))
      : await legacySnapshotDigest({ ...envelope, data });
    return { data, render: rebuilt.render, verifiedDigest };
  };
  const payloadFields = buildRebuildDigestPayload(savedEnvelope, {});
  if (rebuildVersion === REBUILD_VERSION && Object.keys(envelope).some((key) => key === 'data' || !Object.hasOwn(payloadFields, key))) {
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
  if (digest !== rebuilt.verifiedDigest && method === 'minglu') {
    for (const scope of ['pre-v23-calendar', 'pre-v22-calendar'] as const) {
      const candidate = await rebuildWithMode(issuanceMode, scope);
      if (digest === candidate.verifiedDigest) {
        rebuilt = candidate;
        break;
      }
      if (timingMode === undefined && issuanceMode !== 'auto') {
        const autoCandidate = await rebuildWithMode('auto', scope);
        if (digest === autoCandidate.verifiedDigest) {
          rebuilt = autoCandidate;
          break;
        }
      }
    }
  }
  if (digest !== rebuilt.verifiedDigest) {
    throw new Error('重建盘面与原盘摘要不一致，请重新排盘。');
  }
  if (rebuildVersion === REBUILD_VERSION && !sameJsonValue(original, rebuilt.data.input)) throw invalidSource();
  if (rebuilt.render) request?.onVerified(rebuilt.render);
  return { ...savedEnvelope, data: rebuilt.data };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function compactPagination(result: CompactableCalculationResult) {
  const data = result.data;
  const range = asRecord(data.range);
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
export async function toCompactResult(result: CompactableCalculationResult, maxBytes?: number, context?: RuntimeContext) {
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
  const repromptToken = await packSnapshot(result, maxBytes ?? MAX_DECOMPRESSED_BYTES, context, true);
  return { ...compact, repromptToken };
}
