import { readStreamWithLimit as readLimitedStream } from '../lib/limited-stream';
import { DomainError } from './domain-error-base';
import { RemoteBudgetError } from './worker-budget';
import type { RebuildTimingMode } from './reprompt-rebuild';

const TOKEN_PREFIX = 'mingyu:v2:d1:';
const REBUILD_TOKEN_PREFIX = 'mingyu:v2:d2:';
export const MAX_DECOMPRESSED_BYTES = 4 * 1024 * 1024;
const encoder = new TextEncoder();
export const REBUILD_DIGEST_PLACEHOLDER = '0'.repeat(43);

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
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌的压缩数据格式无效。', { path: 'repromptToken' });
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


export async function encodeToken(bytes: Uint8Array<ArrayBuffer>, rebuild: boolean): Promise<string> {
  return `${rebuild ? REBUILD_TOKEN_PREFIX : TOKEN_PREFIX}${bytesToBase64Url(await deflateBytes(bytes))}`;
}

export function encodeRebuildToken(recipe: Uint8Array<ArrayBuffer>, digest: string): Promise<string> {
  // The 43 ASCII digest bytes occupy the last JSON field, immediately before the closing quote and brace.
  encoder.encodeInto(digest, recipe.subarray(recipe.length - REBUILD_DIGEST_PLACEHOLDER.length - 2));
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
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); }
  catch (error) { throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌载荷须为有效的 UTF-8 JSON。', { path: 'repromptToken', cause: error }); }
  return { rebuild, parsed };
}

export async function digestRebuildSnapshot(json: string, timingMode?: RebuildTimingMode, bytes?: Uint8Array<ArrayBuffer>): Promise<string> {
  // d2 appends timingMode after data. Reuse the base snapshot serialization used to select d1 or d2.
  const input = timingMode === undefined ? bytes ?? encoder.encode(json)
    : encoder.encode(`${json.slice(0, -1)},"timingMode":${JSON.stringify(timingMode)}}`);
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}
