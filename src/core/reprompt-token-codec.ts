import { readStreamWithLimit as readLimitedStream } from '../lib/limited-stream';
import { DomainError } from './domain-error-base';
import { RemoteBudgetError } from './worker-budget';
import type { RebuildTimingMode } from './reprompt-rebuild';

const TOKEN_PREFIX = 'mingyu:v2:d1:';
const REBUILD_TOKEN_PREFIX = 'mingyu:v2:d2:';
export const MAX_DECOMPRESSED_BYTES = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
type NodeBufferLike = {
  from(input: Uint8Array): { toString(encoding: 'base64url'): string };
  from(input: string, encoding: 'base64url'): Uint8Array;
};
const nodeBuffer = (globalThis as { Buffer?: NodeBufferLike }).Buffer;
export const REBUILD_DIGEST_PLACEHOLDER = '0'.repeat(43);

export function isRebuildRepromptToken(token: string) {
  return token.startsWith(REBUILD_TOKEN_PREFIX);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  if (nodeBuffer) {
    return nodeBuffer.from(bytes).toString('base64url');
  }
  const len = bytes.length;
  const out = new Array<string>(Math.ceil(len / 3));
  let k = 0;
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out[k++] = BASE64URL_ALPHABET[(n >> 18) & 63]! + BASE64URL_ALPHABET[(n >> 12) & 63]!
      + BASE64URL_ALPHABET[(n >> 6) & 63]! + BASE64URL_ALPHABET[n & 63]!;
  }
  if (i < len) {
    const a = bytes[i]!;
    if (i + 1 < len) {
      const n = (a << 16) | (bytes[i + 1]! << 8);
      out[k++] = BASE64URL_ALPHABET[(n >> 18) & 63]! + BASE64URL_ALPHABET[(n >> 12) & 63]!
        + BASE64URL_ALPHABET[(n >> 6) & 63]!;
    } else {
      const n = a << 16;
      out[k++] = BASE64URL_ALPHABET[(n >> 18) & 63]! + BASE64URL_ALPHABET[(n >> 12) & 63]!;
    }
  }
  return out.join('');
}

function base64UrlToBytes(input: string, maxBytes: number): Uint8Array<ArrayBuffer> {
  if (Math.floor(input.length * 3 / 4) > maxBytes) {
    throw new RemoteBudgetError('追问令牌的压缩数据格式无效或超出大小限制。');
  }
  if (!BASE64URL_RE.test(input)) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌的压缩数据格式无效。', { path: 'repromptToken' });
  }
  const remainder = input.length % 4;
  if (remainder === 1) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌的压缩数据格式无效。', { path: 'repromptToken' });
  }
  if (remainder === 2 || remainder === 3) {
    const lastValue = BASE64URL_ALPHABET.indexOf(input[input.length - 1]!);
    const unusedMask = remainder === 2 ? 0x0f : 0x03;
    if (lastValue < 0 || (lastValue & unusedMask) !== 0) {
      throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌的压缩数据格式无效。', { path: 'repromptToken' });
    }
  }
  if (nodeBuffer) {
    const decoded = nodeBuffer.from(input, 'base64url');
    if (decoded.byteLength > maxBytes) throw new RemoteBudgetError('追问令牌压缩后超出大小限制。');
    const copy = new Uint8Array(decoded.byteLength);
    copy.set(decoded);
    return copy;
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  if (binary.length > maxBytes) throw new RemoteBudgetError('追问令牌压缩后超出大小限制。');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  limitError: () => Error = () => new RemoteBudgetError('追问令牌解压后超出大小限制。'),
): Promise<Uint8Array> {
  return readLimitedStream(stream, maxBytes, limitError);
}

async function deflateBytes(raw: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(raw).then(() => writer.close());
  void writePromise.catch(() => undefined);
  const [compressed] = await Promise.all([readStreamWithLimit(cs.readable, MAX_DECOMPRESSED_BYTES), writePromise]);
  return compressed;
}

async function inflateBytes(compressed: Uint8Array<ArrayBuffer>, maxBytes: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(compressed).then(() => writer.close());
  void writePromise.catch(() => undefined);
  const [decompressed] = await Promise.all([readStreamWithLimit(ds.readable, maxBytes), writePromise]);
  return decompressed;
}


export async function encodeToken(bytes: Uint8Array<ArrayBuffer>, rebuild: boolean): Promise<string> {
  return `${rebuild ? REBUILD_TOKEN_PREFIX : TOKEN_PREFIX}${bytesToBase64Url(await deflateBytes(bytes))}`;
}

export function encodeRebuildToken(recipe: Uint8Array<ArrayBuffer>, digest: string): Promise<string> {
  // The 43 ASCII digest bytes occupy the last JSON field, immediately before the closing quote and brace.
  const target = recipe.subarray(recipe.length - REBUILD_DIGEST_PLACEHOLDER.length - 2);
  if (
    digest.length !== REBUILD_DIGEST_PLACEHOLDER.length
    || target.length !== REBUILD_DIGEST_PLACEHOLDER.length + 2
    || target[target.length - 2] !== 34
    || target[target.length - 1] !== 125
  ) {
    throw new DomainError('INTERNAL_ERROR', '追问令牌摘要占位格式无效。', { path: 'repromptToken' });
  }
  const { written } = encoder.encodeInto(digest, target);
  if (written !== REBUILD_DIGEST_PLACEHOLDER.length) {
    throw new DomainError('INTERNAL_ERROR', '追问令牌摘要写入长度无效。', { path: 'repromptToken' });
  }
  return encodeToken(recipe, true);
}

export async function decodeToken(token: string, maxBytes: number): Promise<{ rebuild: boolean; parsed: unknown }> {
  const rebuild = typeof token === 'string' && isRebuildRepromptToken(token);
  if (!rebuild && (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX))) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '无效的追问令牌格式。', { path: 'repromptToken' });
  }
  const body = token.slice((rebuild ? REBUILD_TOKEN_PREFIX : TOKEN_PREFIX).length);
  if (!body) throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌内容为空。', { path: 'repromptToken' });
  let raw: Uint8Array;
  try {
    // Deflate can expand incompressible input slightly.
    const maxCompressed = Math.min(MAX_DECOMPRESSED_BYTES, maxBytes + Math.ceil(maxBytes / 1024) + 64);
    raw = await inflateBytes(base64UrlToBytes(body, maxCompressed), maxBytes);
  } catch (error) {
    if (error instanceof RemoteBudgetError || error instanceof DomainError) throw error;
    throw new DomainError(
      'REPROMPT_TOKEN_INVALID',
      `追问令牌损坏或无法解压：${error instanceof Error ? error.message : '未知错误'}`,
      { path: 'repromptToken', cause: error },
    );
  }
  let parsed: unknown;
  try { parsed = JSON.parse(utf8Decoder.decode(raw)); }
  catch (error) { throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌载荷须为有效的 UTF-8 JSON。', { path: 'repromptToken', cause: error }); }
  return { rebuild, parsed };
}

const cachedRebuildDigests = new WeakMap<object, Map<string, string>>();

export function getCachedRebuildDigest(data: object, envelopeKey: string): string | undefined {
  return cachedRebuildDigests.get(data)?.get(envelopeKey);
}

export function setCachedRebuildDigest(data: object, envelopeKey: string, digest: string): void {
  let map = cachedRebuildDigests.get(data);
  if (!map) {
    map = new Map();
    cachedRebuildDigests.set(data, map);
  }
  if (map.size >= 4 && !map.has(envelopeKey)) {
    map.delete(map.keys().next().value!);
  }
  map.set(envelopeKey, digest);
}

export async function digestRebuildSnapshot(json: string, timingMode?: RebuildTimingMode, bytes?: Uint8Array<ArrayBuffer>): Promise<string> {
  // d2 appends timingMode after data. Reuse the base snapshot serialization used to select d1 or d2.
  if (timingMode !== undefined && (json.length < 2 || !json.endsWith('}'))) {
    throw new DomainError('INTERNAL_ERROR', '追问令牌快照结构无效，无法生成摘要。', { path: 'repromptToken' });
  }
  const input = timingMode === undefined ? bytes ?? encoder.encode(json)
    : encoder.encode(`${json.slice(0, -1)},"timingMode":${JSON.stringify(timingMode)}}`);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}
