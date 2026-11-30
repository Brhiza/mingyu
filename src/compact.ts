const TOKEN_PREFIX = 'mingyu:v2:d1:';
const MAX_DECOMPRESSED_BYTES = 4 * 1024 * 1024;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string, maxBytes: number): Uint8Array<ArrayBuffer> {
  if (Math.floor(input.length * 3 / 4) > maxBytes || !/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error('追问令牌的压缩数据格式无效或超出大小限制。');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  if (binary.length > maxBytes) throw new Error('追问令牌压缩后超出大小限制。');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function readStreamWithLimit(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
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
        throw new Error('追问令牌解压后超出大小限制。');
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
  promptOptions?: unknown;
  outputLanguage?: string;
}

/** 将完整排盘结果无状态压缩为紧凑追问令牌（供精简模式跨轮传递，免去大体积 JSON 回传）。 */
const repromptTokens = new WeakMap<CompactableCalculationResult, Map<number, Promise<string>>>();

export function packRepromptToken(result: CompactableCalculationResult, maxBytes = MAX_DECOMPRESSED_BYTES): Promise<string> {
  let active = repromptTokens.get(result);
  if (!active) repromptTokens.set(result, active = new Map());
  const pending = active.get(maxBytes);
  if (pending) return pending;
  const encodings = active;
  const encoding = encodeRepromptToken(result, maxBytes).finally(() => {
    encodings.delete(maxBytes);
    if (!encodings.size) repromptTokens.delete(result);
  });
  encodings.set(maxBytes, encoding);
  return encoding;
}

async function encodeRepromptToken(result: CompactableCalculationResult, maxBytes: number): Promise<string> {
  const payload = {
    version: result.version,
    method: result.method,
    currentTime: result.currentTime,
    data: result.data,
    ...(result.promptOptions !== undefined ? { promptOptions: result.promptOptions } : {}),
    ...(result.outputLanguage !== undefined ? { outputLanguage: result.outputLanguage } : {}),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  if (bytes.byteLength > maxBytes) throw new Error('盘面超过追问令牌的原始字节上限，请使用完整结果。');
  const compressed = await deflateBytes(bytes);
  return `${TOKEN_PREFIX}${bytesToBase64Url(compressed)}`;
}

/** 解压并校验精简追问令牌，恢复完整结果对象供 reprompt 使用。 */
export async function unpackRepromptToken(token: string, maxBytes = MAX_DECOMPRESSED_BYTES): Promise<{
  version: string;
  method: string;
  currentTime: string;
  data: Record<string, unknown>;
  promptOptions?: unknown;
  outputLanguage?: string;
}> {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX)) {
    throw new Error('无效的追问令牌格式。');
  }
  const body = token.slice(TOKEN_PREFIX.length);
  if (!body) throw new Error('追问令牌内容为空。');
  let raw: Uint8Array;
  try {
    // Deflate can expand incompressible input slightly.
    const maxCompressed = Math.min(MAX_DECOMPRESSED_BYTES, maxBytes + Math.ceil(maxBytes / 1024) + 64);
    raw = await inflateBytes(base64UrlToBytes(body, maxCompressed), maxBytes);
  } catch (error) {
    throw new Error(`追问令牌损坏或无法解压：${error instanceof Error ? error.message : '未知错误'}`);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(raw)); }
  catch { throw new Error('追问令牌载荷须为有效 JSON。'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('追问令牌载荷无效。');
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.method !== 'string' || typeof record.currentTime !== 'string' || !record.data || typeof record.data !== 'object') {
    throw new Error('追问令牌缺少必要盘面字段。');
  }
  return record as {
    version: string;
    method: string;
    currentTime: string;
    data: Record<string, unknown>;
    promptOptions?: unknown;
    outputLanguage?: string;
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function compactPagination(result: CompactableCalculationResult) {
  const data = result.data;
  const range = asRecord(data.range);
  const page = asRecord(data.page);
  const branches = Array.isArray(data.branches) ? data.branches : [];
  const first = asRecord(asRecord(branches[0])?.first);
  const flow = asRecord(data.flow) ?? asRecord(first?.flow);
  const period = asRecord(asRecord(flow?.period)?.page);
  const pagination = {
    ...(range && 'nextCursor' in range ? { range } : {}),
    ...(page && ('nextOffset' in page || 'nextCursor' in page) ? { page } : {}),
    ...(period && 'nextCursor' in period ? { period } : {}),
  };
  return Object.keys(pagination).length ? { pagination } : {};
}

/** 将完整计算结果转为省流量、低 Token 的精简响应（保留 summary、prompt 与 repromptToken）。 */
export async function toCompactResult(result: CompactableCalculationResult, maxBytes?: number) {
  const repromptToken = await packRepromptToken(result, maxBytes);
  return {
    version: result.version,
    method: result.method,
    currentTime: result.currentTime,
    ...(result.summary !== undefined ? { summary: result.summary } : {}),
    prompt: result.prompt,
    ...compactPagination(result),
    ...(result.promptOptions !== undefined ? { promptOptions: result.promptOptions } : {}),
    ...(result.outputLanguage !== undefined ? { outputLanguage: result.outputLanguage } : {}),
    repromptToken,
  };
}

/** 统一解析标准 result 或紧凑 repromptToken 追问请求体，并剥离扩展字段 responseMode。 */
export async function resolveRepromptPayload(raw: unknown, maxBytes?: number): Promise<{
  payload: Record<string, unknown>;
  responseMode: 'full' | 'compact';
}> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('追问请求体必须是 JSON 对象。');
  }
  const obj = raw as Record<string, unknown>;
  const responseMode = obj.responseMode === 'compact' ? 'compact' : 'full';
  const { repromptToken, responseMode: _mode, ...rest } = obj;
  if (typeof repromptToken !== 'string') {
    return { payload: rest, responseMode };
  }
  const unpacked = await unpackRepromptToken(repromptToken, maxBytes);
  if (rest.method !== undefined && rest.method !== unpacked.method) {
    throw new Error('传入的 method 与追问令牌中的术数不一致。');
  }
  return {
    payload: {
      ...rest,
      method: unpacked.method,
      result: unpacked,
    },
    responseMode,
  };
}
