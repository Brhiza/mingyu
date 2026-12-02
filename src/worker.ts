// Initialize the same Zod entry point used by the MCP SDK before its schemas.
import { z } from 'zod/v4';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
import { calculate, inputSchemas, type Method } from './core';
import { remoteResponseContext } from './calculate';
import { checkRemoteMcpRequestStructure, createServer, enabledInputSchema, enabledMethods, type McpServerMode } from './mcp';
import { getPromptCatalog } from './catalog';
import { createCalculateRequest, createRepromptRequest, methodIds } from './schema';
import { freezeJsonValue } from './json-value';
import { AssetLoadError } from './json-asset';
import { checkRemoteJsonPrefix, checkRemoteJsonStructure, RemoteInputStructureError } from './lib/json-bounds';
import {
  checkRemoteBudget, checkRemoteRepromptBudget, remoteCalculationContext, createAssetSubrequestBudget, REMOTE_COMPACT_BYTES,
} from './worker-budget';
import type { RuntimeContext } from './runtime-context';
import {
  characterDataVersion,
  combineCharacterIndex,
  parseCharacterIndex,
  parseCharacterSearchOrder,
  parseCharacterShard,
  type CharacterIndexData,
} from './character-data';
import { asteroidDataVersion, parseAsteroidData } from './asteroid-data';
import { qizhengPeriodDataVersion, parseQizhengPeriodShard } from './qizheng-period-data';
import { parseStaticDataset, staticDataVersion } from './static-data';
import { readStreamWithLimit, toCompactResult, type CompactableCalculationResult } from './compact';
import { DomainError, formatDomainErrorBody, unsupportedMethod } from './domain-error';
import { prepareReprompt, repromptPrepared } from './reprompt';
import { BUILTIN_CHAT_MAX_RAW_MESSAGES, BUILTIN_CHAT_REQUEST_BYTES, BuiltinChatSizeError, fitBuiltinChatMessages, type AiMessage } from './ai';
import { APP_VERSION } from './app-version';
import { buildLegacyApiGonePayload, isLegacyApiPath } from './v1-sunset';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  MINGYU_ASSET_CACHE_SCOPE?: string;
  ENABLED_METHODS?: string;
  ACCESS_TOKEN?: string;
  CORS_ORIGIN?: string;
  MINGYU_MCP_MODE?: string;
  AI_BUILTIN_ENABLED?: string;
  AI_API_KEY?: string;
  AI_ACCESS_TOKEN?: string;
  AI_BASE_URL?: string;
  AI_API_TYPE?: string;
  AI_MODEL?: string;
  AI_MAX_TOKENS?: string;
  AI_SYSTEM_PROMPT?: string;
  AI_TRUSTED_ORIGINS?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const MAX_REQUEST_BODY_BYTES = BUILTIN_CHAT_REQUEST_BYTES;
const MAX_AI_STREAM_BYTES = 2 * 1024 * 1024;
const DEFAULT_AI_MAX_TOKENS = 4096;
const AI_MAX_TOKENS_HARD_LIMIT = 32_768;
const calculateRequest = createCalculateRequest(methodIds);
const API_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};
const API_METHODS = new Map([
  ['/api/health', 'GET'],
  ['/api/ai/status', 'GET'],
  ['/api/ai/chat', 'POST'],
  ['/api/methods', 'GET'],
  ['/api/prompts', 'GET'],
  ['/api/schema', 'GET'],
  ['/api/calculate', 'POST'],
  ['/api/prompt', 'POST'],
]);
const PUBLIC_READONLY_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600';

const CHARACTER_SHARD_CACHE_BYTES = 8 * 1024 * 1024;
interface AssetCache {
  data: Map<string, unknown>;
  shards: Map<string, { data: Record<string, string | null>; bytes: number }>;
  shardBytes: number;
}

const assetCaches = new WeakMap<Env['ASSETS'], AssetCache>();
const scopedAssetCaches = new Map<string, AssetCache>();
const mockPendingAssets = new WeakMap<AssetCache, Map<string, Promise<unknown>>>();

function getAssetCache(env: Env): AssetCache {
  const makeCache = (): AssetCache => ({ data: new Map(), shards: new Map(), shardBytes: 0 });
  const scope = env.MINGYU_ASSET_CACHE_SCOPE;
  if (!scope) {
    let cache = assetCaches.get(env.ASSETS);
    if (!cache) assetCaches.set(env.ASSETS, cache = makeCache());
    return cache;
  }
  const key = JSON.stringify([scope, characterDataVersion, staticDataVersion, asteroidDataVersion, qizhengPeriodDataVersion]);
  const cache = scopedAssetCaches.get(key) ?? makeCache();
  scopedAssetCaches.delete(key);
  scopedAssetCaches.set(key, cache);
  if (scopedAssetCaches.size > 2) scopedAssetCaches.delete(scopedAssetCaches.keys().next().value!);
  return cache;
}

async function fetchAsset(assets: Env['ASSETS'], path: string): Promise<Response> {
  try {
    return await assets.fetch(new Request(`https://mingyu-assets.invalid/${path}`));
  } catch (cause) {
    throw new AssetLoadError('暂时无法读取计算资源。', { cause });
  }
}

function assetContext(env: Env, ctx?: WorkerExecutionContext): RuntimeContext {
  // Unbundled HTTP tests can use the same local data as the unbundled CLI.
  if (!(typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) && !env.MINGYU_ASSET_CACHE_SCOPE) return {};
  const active = getAssetCache(env);
  const characterPath = `character-data/${characterDataVersion}`;
  const reserve = createAssetSubrequestBudget();
  // A production fetch promise is bound to its invocation's I/O context.
  const pending = ctx ? new Map<string, Promise<unknown>>() : mockPendingAssets.get(active) ?? new Map<string, Promise<unknown>>();
  if (!ctx) mockPendingAssets.set(active, pending);
  const read = async (path: string) => {
    reserve();
    return fetchAsset(env.ASSETS, path);
  };
  function loadOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
    let result = pending.get(key) as Promise<T> | undefined;
    if (!result) {
      result = load().finally(() => pending.delete(key));
      pending.set(key, result);
    }
    return result;
  }
  async function readData<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (active.data.has(key)) return active.data.get(key) as T;
    return loadOnce(key, async () => {
      const parsed = await load();
      if (!active.data.has(key)) active.data.set(key, parsed);
      return active.data.get(key) as T;
    });
  }
  return {
    asteroidData(name) {
      const path = `asteroid-data/${asteroidDataVersion}/${name}.json`;
      return readData(path, () => read(path).then(parseAsteroidData).then(freezeJsonValue));
    },
    qizhengPeriodData(shard) {
      const path = `qizheng-period-data/${qizhengPeriodDataVersion}/${shard}.json`;
      return readData(path, () => read(path).then(parseQizhengPeriodShard).then(freezeJsonValue));
    },
    staticDataset(name) {
      const path = `static-data/${staticDataVersion}/${name}.json`;
      return readData(path, async () => freezeJsonValue(await parseStaticDataset(await read(path), name)));
    },
    characterIndex() {
      return readData(characterPath, async (): Promise<CharacterIndexData> => {
        const [index, order] = await Promise.all([
          read(`${characterPath}/index.json`).then(parseCharacterIndex),
          read(`${characterPath}/search-order.json`).then(parseCharacterSearchOrder),
        ]);
        const data = combineCharacterIndex(index, order);
        for (const row of index.records) Object.freeze(row);
        Object.freeze(index.records);
        Object.freeze(index.glyphs);
        Object.freeze(index);
        Object.freeze(order);
        return Object.freeze(data);
      });
    },
    async characterShard(kind, shard) {
      const path = `${characterPath}/${kind}-${String(shard).padStart(2, '0')}.json`;
      const cached = active.shards.get(path);
      if (cached) {
        active.shards.delete(path);
        active.shards.set(path, cached);
        return cached.data;
      }
      return loadOnce(path, async () => {
        const response = await read(path);
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
          return parseCharacterShard(response);
        }
        const body = await response.arrayBuffer().catch((cause) => {
          throw new AssetLoadError('无法读取字库分片。', { cause });
        });
        const data = Object.freeze(await parseCharacterShard(new Response(body, { headers: response.headers })));
        const bytes = body.byteLength;
        if (bytes <= CHARACTER_SHARD_CACHE_BYTES && !active.shards.has(path)) {
          while (active.shardBytes + bytes > CHARACTER_SHARD_CACHE_BYTES) {
            const [oldPath, old] = active.shards.entries().next().value!;
            active.shards.delete(oldPath);
            active.shardBytes -= old.bytes;
          }
          active.shards.set(path, { data, bytes });
          active.shardBytes += bytes;
        }
        return data;
      });
    },
  };
}

function readonlyCacheHeaders(env: Env): HeadersInit | undefined {
  return env.ACCESS_TOKEN !== undefined ? undefined : { 'cache-control': PUBLIC_READONLY_CACHE_CONTROL };
}

function corsHeaders(env: Env): Record<string, string> {
  const origin = env.CORS_ORIGIN?.trim() || '*';
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization, Accept, x-mingyu-ai-token, mcp-session-id, mcp-protocol-version',
    'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version',
    'access-control-max-age': '86400',
  };
}

function withCors(response: Response, env: Env): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(API_HEADERS)) headers.set(key, value);
  for (const [key, value] of Object.entries(corsHeaders(env))) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function apiJson(data: unknown, status = 200, env?: Env, extraHeaders?: HeadersInit): Response {
  return Response.json(data, {
    status,
    headers: { ...API_HEADERS, ...(env ? corsHeaders(env) : {}), ...extraHeaders },
  });
}

class InvalidJsonError extends DomainError {
  constructor(message: string) {
    super('INVALID_JSON', message, { path: '' });
  }
}

async function readLimitedText(request: Request, maxBytes = MAX_REQUEST_BODY_BYTES): Promise<string> {
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new DomainError('PAYLOAD_TOO_LARGE', '请求体过大。');
    }
  }
  if (!request.body) return '';
  const bytes = await readStreamWithLimit(request.body, maxBytes, () => new DomainError('PAYLOAD_TOO_LARGE', '请求体过大。'));
  return new TextDecoder().decode(bytes);
}

async function readJsonBody(request: Request, checkStructure = false): Promise<unknown> {
  const text = await readLimitedText(request);
  if (checkStructure) checkRemoteJsonPrefix(text);
  try { return JSON.parse(text); }
  catch { throw new InvalidJsonError('请求体须为有效 JSON。'); }
}

function readApiJsonBody(request: Request, { allowOriginlessLegacy = false, checkStructure = false } = {}): Promise<unknown> {
  const mediaType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    const origin = request.headers.get('origin');
    // Older direct clients send JSON strings with the Fetch default text/plain type.
    const legacyJson = (mediaType === undefined || mediaType === 'text/plain')
      && !request.headers.has('sec-fetch-site')
      && (origin === new URL(request.url).origin || (allowOriginlessLegacy && origin === null));
    if (!legacyJson) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '请求必须使用 Content-Type: application/json。', { status: 415 });
    }
  }
  return readJsonBody(request, checkStructure);
}

// 方法 schema 不随请求或部署配置变化；只缓存实际请求过的项。
function generateMethodSchema(method: Method) { return z.toJSONSchema(inputSchemas[method]); }
const methodSchemaCache = new Map<Method, ReturnType<typeof generateMethodSchema>>();
function methodSchema(method: Method, enabled: readonly Method[]) {
  if (method === 'random-divination') return z.toJSONSchema(enabledInputSchema(method, enabled));
  const cached = methodSchemaCache.get(method);
  if (cached) return cached;
  const value = generateMethodSchema(method);
  methodSchemaCache.set(method, value);
  return value;
}

// Optional shared bearer credential for deployments that do not want public API access.
// Static assets remain public, and browsers calculate locally without this credential.
async function authorize(request: Request, token: string | undefined, env: Env, tokenHeader?: string): Promise<Response | undefined> {
  if (token === undefined) return;
  if (!token || /\s/.test(token)) {
    return calculationError(new DomainError('INTERNAL_ERROR', '服务访问令牌配置无效。'), env);
  }
  const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const candidates = [bearer, tokenHeader ? request.headers.get(tokenHeader) : undefined];
  const encode = new TextEncoder();
  const expected = new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(token)));
  for (const candidate of candidates) {
    if (!candidate) continue;
    const actual = new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(candidate)));
    let difference = 0;
    for (let index = 0; index < actual.length; index++) difference |= actual[index] ^ expected[index];
    if (difference === 0) return;
  }
  return calculationError(new DomainError('UNAUTHORIZED', '需要有效的访问令牌。'), env, { 'www-authenticate': 'Bearer' });
}

function selectedMethods(url: URL, enabled: readonly Method[]): Method[] {
  const requested = url.searchParams.getAll('method');
  if (!requested.length) return [...enabled];
  if (requested.length !== 1) {
    throw new DomainError('INPUT_VALIDATION_ERROR', 'method 参数只能提供一次。', { path: 'method' });
  }
  const method = requested[0] as Method;
  if (!enabled.includes(method)) throw unsupportedMethod();
  return [method];
}

function resolveMcpMode(url: URL, env: Env): McpServerMode {
  const param = url.searchParams.get('mode');
  if (param === 'router' || param === 'full') return param;
  return env.MINGYU_MCP_MODE === 'router' ? 'router' : 'full';
}

function normalizeTrustedAiOrigin(pattern: string): string | undefined {
  if (pattern === '*' || pattern === 'null') return pattern;
  const match = /^(https?:\/\/)(\*\.)?([^/\\?#@\s*]+)\/*$/i.exec(pattern);
  if (!match) return;
  const [, scheme, wildcard, host] = match;
  try {
    const url = new URL(scheme + host);
    if (!wildcard) return url.origin;
    if (url.protocol === 'https:' && !url.port) return `https://*.${url.hostname}`;
  } catch {
    return;
  }
}

function parseHttpOrigin(origin: string): URL | undefined {
  try {
    const source = new URL(origin);
    if (source.origin === origin && ['http:', 'https:'].includes(source.protocol)) return source;
  } catch {}
}

function isOriginAllowedForBuiltinAi(request: Request, patterns: readonly (string | undefined)[], tokenValidated: boolean): boolean {
  if (patterns.length === 0) return tokenValidated;
  // Browsers omit Origin on same-origin GET. Fetch Metadata identifies that
  // status request without granting originless cross-site POSTs access.
  const origin = request.headers.get('origin')?.trim() ||
    (request.method === 'GET' && request.headers.get('sec-fetch-site') === 'same-origin' ? new URL(request.url).origin : undefined);
  if (!origin) return tokenValidated;
  if (origin === 'null') return patterns.includes('null');
  const source = parseHttpOrigin(origin);
  if (!source) return false;
  return patterns.includes(origin) || patterns.includes('*') || (source.protocol === 'https:' && !source.port && patterns.some((pattern) =>
    pattern?.startsWith('https://*.') && source.hostname.endsWith(pattern.slice('https://*'.length))));
}

function builtinAiAvailability(request: Request, env: Env, tokenValidated: boolean) {
  const configured = env.AI_BUILTIN_ENABLED?.trim().toLowerCase() === 'true' && Boolean(env.AI_API_KEY?.trim());
  const apiType = env.AI_API_TYPE?.trim().toLowerCase() || 'chat';
  const origins = env.AI_TRUSTED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean).map(normalizeTrustedAiOrigin) ?? [];
  const error = !configured
    ? new DomainError('FORBIDDEN', '站内内置 AI 未开启，请在设置中配置自己的模型接口或使用复制提示词。')
    : !isOriginAllowedForBuiltinAi(request, origins, tokenValidated)
      ? new DomainError('FORBIDDEN', origins.length
        ? '当前来源未被允许调用站内内置 AI。'
        : '站内内置 AI 需要配置受信任来源或有效的访问令牌。')
      : !['chat', 'chat/completions', 'openai'].includes(apiType)
        ? new DomainError('NOT_IMPLEMENTED', '内置 AI 目前仅支持 Chat Completions 流式接口。')
        : undefined;
  if (error) return { configured, error };
  try {
    return { configured, upstreamUrl: resolveBuiltinChatUrl(env.AI_BASE_URL ?? '') };
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    return { configured, error };
  }
}

function resolveBuiltinChatUrl(baseUrl: string): string {
  let url: URL;
  try { url = new URL(baseUrl.trim() || 'https://api.deepseek.com/v1'); }
  catch { throw new DomainError('INTERNAL_ERROR', '内置 AI 模型接口地址无效。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new DomainError('INTERNAL_ERROR', '内置 AI 模型接口地址须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  }
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`;
  return url.toString();
}

function builtinMaxTokens(requested: unknown, configured: string | undefined): number {
  const cap = Number(configured);
  const limit = Number.isSafeInteger(cap) && cap > 0 ? Math.min(cap, AI_MAX_TOKENS_HARD_LIMIT) : DEFAULT_AI_MAX_TOKENS;
  if (requested === undefined) return limit;
  if (typeof requested !== 'number' || !Number.isSafeInteger(requested) || requested < 1) {
    throw new DomainError('INPUT_VALIDATION_ERROR', 'max_tokens 须为正整数。', { path: 'max_tokens' });
  }
  return Math.min(requested, limit);
}

function calculationError(error: unknown, env: Env, headers?: HeadersInit): Response {
  const body = formatDomainErrorBody(error instanceof BuiltinChatSizeError
    ? new DomainError('PAYLOAD_TOO_LARGE', error.message) : error, { legacy: 'http', legacyInputPath: 'input' });
  return apiJson(body, body.status, env, headers);
}

function proxyEventStream(body: ReadableStream<Uint8Array>, signal: AbortSignal): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let lineLength = 0;
  let linePrefix = '';
  let afterCr = false;
  const dataPrefix = 'data:';
  const doneMarker = '[DONE]';
  const dataDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
  let doneOffset = 0;
  const utf8Bom = [0xef, 0xbb, 0xbf];
  let bomOffset = 0;

  // Match the trimmed event data across chunks without buffering full lines.
  function matchDone(bytes: Uint8Array, final: boolean) {
    if (doneOffset < 0) {
      if (final) dataDecoder.decode();
      return;
    }
    let payload = dataDecoder.decode(bytes, { stream: !final });
    if (doneOffset === 0) payload = payload.trimStart();
    const remaining = doneMarker.slice(doneOffset);
    const prefix = payload.slice(0, remaining.length);
    doneOffset = remaining.startsWith(prefix) && !payload.slice(prefix.length).trim() ? doneOffset + prefix.length : -1;
  }

  function terminalEventEnd(chunk: Uint8Array): number | undefined {
    let dataStart = 0;
    for (let index = 0; index < chunk.length; index++) {
      const byte = chunk[index];
      // Ignore the initial BOM in the event parser even when split across chunks.
      if (bomOffset < utf8Bom.length) {
        if (byte === utf8Bom[bomOffset]) {
          bomOffset++;
          continue;
        }
        linePrefix = String.fromCharCode(...utf8Bom.slice(0, bomOffset));
        lineLength = bomOffset;
        bomOffset = utf8Bom.length;
      }
      if (afterCr) {
        afterCr = false;
        if (byte === 10) continue;
      }
      if (byte === 10 || byte === 13) {
        if (lineLength === 0) {
          if (doneOffset === doneMarker.length) return index + (byte === 13 && chunk[index + 1] === 10 ? 2 : 1);
          doneOffset = 0;
        } else if (linePrefix === dataPrefix) {
          matchDone(chunk.subarray(dataStart, index), true);
          // SSE joins data lines with a newline, which can only be outside the marker.
          if (doneOffset > 0 && doneOffset < doneMarker.length) doneOffset = -1;
        }
        lineLength = 0;
        linePrefix = '';
        afterCr = byte === 13;
      } else {
        if (lineLength < dataPrefix.length) {
          linePrefix += String.fromCharCode(byte);
          dataStart = index + 1;
        }
        lineLength++;
      }
    }
    if (linePrefix === dataPrefix) matchDone(chunk.subarray(dataStart), false);
  }

  let bytes = 0;
  let closed = false;
  let abort: () => void;
  const cleanup = () => {
    closed = true;
    signal.removeEventListener('abort', abort);
  };
  const cancelReader = () => reader.cancel().catch(() => undefined).finally(() => reader.releaseLock());
  return new ReadableStream({
    start(controller) {
      abort = () => {
        if (closed) return;
        cleanup();
        controller.error(new Error('内置 AI 流已超时或取消。'));
        void cancelReader();
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    },
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (closed) return;
        if (chunk.done) {
          cleanup();
          reader.releaseLock();
          controller.close();
          return;
        }
        const remaining = MAX_AI_STREAM_BYTES - bytes;
        const end = terminalEventEnd(chunk.value.subarray(0, remaining));
        if (end === undefined && chunk.value.byteLength > remaining) {
          cleanup();
          controller.error(new Error('内置 AI 上游流超过 2 MiB 限制。'));
          void cancelReader();
          return;
        }
        bytes += end ?? chunk.value.byteLength;
        controller.enqueue(end === undefined ? chunk.value : chunk.value.subarray(0, end));
        if (end !== undefined) {
          cleanup();
          controller.close();
          void cancelReader();
        }
      } catch {
        if (closed) return;
        cleanup();
        reader.releaseLock();
        controller.error(new Error('内置 AI 上游流中断。'));
      }
    },
    cancel() {
      if (closed) return;
      cleanup();
      return cancelReader();
    },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx?: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const isLegacyEndpoint = isLegacyApiPath(url.pathname);
    const isApiOrMcp =
      isLegacyEndpoint ||
      url.pathname === '/api' ||
      url.pathname.startsWith('/api/') ||
      url.pathname === '/mcp' ||
      url.pathname.startsWith('/mcp/');
    if (!isApiOrMcp) return env.ASSETS.fetch(request);

    const mcpOrigin = request.headers.get('origin');
    const allowedOrigin = env.CORS_ORIGIN?.trim();
    if (url.pathname === '/mcp' && mcpOrigin !== null && (!parseHttpOrigin(mcpOrigin)
      || (allowedOrigin && allowedOrigin !== '*' && mcpOrigin !== allowedOrigin))) {
      return calculationError(new DomainError('FORBIDDEN', '当前来源未被允许调用 MCP。'), env);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...API_HEADERS, ...corsHeaders(env) } });
    }

    if (isLegacyEndpoint) {
      return apiJson(buildLegacyApiGonePayload(url.pathname), 410, env);
    }

    const aiEndpoint = url.pathname === '/api/ai/status' || url.pathname === '/api/ai/chat';
    const aiToken = aiEndpoint ? env.AI_ACCESS_TOKEN : undefined;
    const accessToken = aiToken ?? env.ACCESS_TOKEN;
    const rejection = await authorize(request, accessToken, env, aiToken !== undefined ? 'x-mingyu-ai-token' : undefined);
    if (rejection) return rejection;
    const tokenValidated = accessToken !== undefined;

    const allowedMethod = API_METHODS.get(url.pathname);
    if (allowedMethod && request.method !== allowedMethod) {
      return calculationError(new DomainError('METHOD_NOT_ALLOWED', '此接口不支持该 HTTP 请求方法。'), env,
        { allow: `${allowedMethod}, OPTIONS` });
    }

    let enabled: Method[];
    try { enabled = enabledMethods(env.ENABLED_METHODS); }
    catch (error) { return calculationError(new DomainError('INTERNAL_ERROR', error instanceof Error ? error.message : '服务配置错误'), env); }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return apiJson({ status: 'ok', version: APP_VERSION, methodsCount: enabled.length }, 200, env, readonlyCacheHeaders(env));
    }
    if (url.pathname === '/api/ai/status' && request.method === 'GET') {
      const { configured, error } = builtinAiAvailability(request, env, tokenValidated);
      return apiJson({
        builtinEnabled: configured,
        configured,
        available: !error,
        ...(error ? { reason: error.message } : {}),
        ...(configured && env.AI_MODEL?.trim() ? { model: env.AI_MODEL.trim() } : {}),
      }, 200, env, { vary: 'Origin, Sec-Fetch-Site' });
    }
    if (url.pathname === '/api/ai/chat' && request.method === 'POST') {
      const { error, upstreamUrl } = builtinAiAvailability(request, env, tokenValidated);
      if (error) return calculationError(error, env);
      try {
        const body = (await readApiJsonBody(request)) as { messages?: unknown; max_tokens?: unknown };
        const rawMessages = body?.messages;
        if (!Array.isArray(rawMessages)) {
          throw new DomainError('INPUT_VALIDATION_ERROR', '对话消息不能为空。');
        }
        if (rawMessages.length > BUILTIN_CHAT_MAX_RAW_MESSAGES) {
          throw new BuiltinChatSizeError(`内置 AI 单次请求最多接收 ${BUILTIN_CHAT_MAX_RAW_MESSAGES} 条对话消息。`);
        }
        const messages = rawMessages.filter(
            (m): m is AiMessage =>
              Boolean(m) &&
              typeof m === 'object' &&
              typeof (m as { role?: unknown }).role === 'string' &&
              ['system', 'user', 'assistant'].includes(String((m as { role?: unknown }).role)) &&
              typeof (m as { content?: unknown }).content === 'string' &&
              Boolean((m as { content: string }).content.trim()),
          ).map(({ role, content }) => ({ role, content }));
        if (messages.length === 0) {
          return calculationError(new DomainError('INPUT_VALIDATION_ERROR', '对话消息不能为空。'), env);
        }
        const maxTokens = builtinMaxTokens(body.max_tokens, env.AI_MAX_TOKENS);
        const model = env.AI_MODEL?.trim() || 'deepseek-flash';
        const systemPrefix = env.AI_SYSTEM_PROMPT?.trim();
        const outboundMessages = fitBuiltinChatMessages(
          systemPrefix ? [{ role: 'system', content: systemPrefix }, ...messages] : messages,
          MAX_REQUEST_BODY_BYTES,
        );

        const deadline = AbortSignal.timeout(90_000);
        const signal = AbortSignal.any([request.signal, deadline]);
        try {
          const upstream = await fetch(upstreamUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${env.AI_API_KEY!.trim()}`,
            },
            body: JSON.stringify({ model, messages: outboundMessages, stream: true, max_tokens: maxTokens }),
            redirect: 'manual',
            signal,
          });
          const contentType = upstream.headers.get('content-type');
          if (!upstream.ok || !upstream.body || contentType?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
            void upstream.body?.cancel().catch(() => undefined);
            return calculationError(new DomainError('UPSTREAM_ERROR', '内置 AI 上游未返回有效的 SSE 流。'), env);
          }
          return withCors(new Response(proxyEventStream(upstream.body, signal), {
            headers: { 'content-type': contentType!, ...API_HEADERS },
          }), env);
        } catch {
          return calculationError(deadline.aborted
            ? new DomainError('UPSTREAM_TIMEOUT', '内置 AI 上游请求超时。')
            : new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。'), env);
        }
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/api/methods' && request.method === 'GET') {
      return apiJson({ methods: enabled }, 200, env, readonlyCacheHeaders(env));
    }
    if ((url.pathname === '/api/prompts' || url.pathname === '/api/schema') && request.method === 'GET') {
      try {
        const selected = selectedMethods(url, enabled);
        if (url.pathname === '/api/prompts') {
          return apiJson({ methods: getPromptCatalog(selected) }, 200, env, readonlyCacheHeaders(env));
        }
        return apiJson({
          methods: Object.fromEntries(selected.map((method) => [method, methodSchema(method, enabled)])),
          reprompt: z.toJSONSchema(createRepromptRequest(selected)),
        }, 200, env, readonlyCacheHeaders(env));
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/api/calculate' && request.method === 'POST') {
      try {
        const body = await readApiJsonBody(request, { allowOriginlessLegacy: true, checkStructure: true });
        checkRemoteJsonStructure(body);
        const { method, input, responseMode, outputLanguage } = calculateRequest.parse(body);
        if (!enabled.includes(method)) throw unsupportedMethod();
        const effectiveInput = outputLanguage !== undefined && input.outputLanguage === undefined ? { ...input, outputLanguage } : input;
        const parsed = enabledInputSchema(method, enabled).parse(effectiveInput);
        checkRemoteBudget(method, parsed);
        const context = remoteCalculationContext(method, remoteResponseContext({ ...assetContext(env, ctx), enabledMethods: enabled }));
        const result = await calculate(method, parsed, context) as CompactableCalculationResult;
        return apiJson(responseMode === 'compact' ? await toCompactResult(result, REMOTE_COMPACT_BYTES, context) : result, 200, env);
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/api/prompt' && request.method === 'POST') {
      try {
        const requestBody = await readApiJsonBody(request, { allowOriginlessLegacy: true, checkStructure: true });
        checkRemoteJsonStructure(requestBody, ['result']);
        const runtime = { ...assetContext(env, ctx), enabledMethods: enabled };
        const body = await prepareReprompt(requestBody, enabled, { context: runtime, remote: true });
        checkRemoteRepromptBudget(body.method, body.result.data, body.prompt ?? body.result.promptOptions);
        const context = remoteCalculationContext(body.method, runtime);
        return apiJson(await repromptPrepared(body, context), 200, env);
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/mcp') {
      if (request.method !== 'POST' && request.method !== 'DELETE') {
        const standalone = request.method === 'GET';
        const version = request.headers.get('mcp-protocol-version');
        if (standalone && version !== null && !SUPPORTED_PROTOCOL_VERSIONS.includes(version)) {
          return apiJson({ jsonrpc: '2.0', error: { code: -32000, message: 'Bad Request: Unsupported protocol version.' }, id: null }, 400, env);
        }
        return apiJson({
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: standalone ? 'Standalone MCP event streams are unavailable on this endpoint.' : 'Method not allowed.',
          },
          id: null,
        }, 405, env, { allow: 'POST, DELETE, OPTIONS' });
      }
      let parsedBody: unknown;
      if (request.method === 'POST') {
        try {
          parsedBody = await readJsonBody(request, true);
          if (Array.isArray(parsedBody)) {
            return apiJson({ jsonrpc: '2.0', error: { code: -32600, message: 'JSON-RPC batches are not supported by remote MCP.' }, id: null }, 400, env);
          }
          checkRemoteMcpRequestStructure(parsedBody);
        } catch (error) {
          if (error instanceof InvalidJsonError) return apiJson({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }, 400, env);
          if (error instanceof RemoteInputStructureError) {
            const data = formatDomainErrorBody(error);
            return apiJson({ jsonrpc: '2.0', error: { code: -32602, message: data.message, data }, id: null }, data.status, env);
          }
          return calculationError(error, env);
        }
      }
      const mode = resolveMcpMode(url, env);
      const server = createServer(enabled, remoteResponseContext(assetContext(env, ctx)), { mode, remote: true });
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      try {
        await server.connect(transport);
        return withCors(await transport.handleRequest(request, { parsedBody }), env);
      } catch {
        return apiJson({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null }, 500, env);
      } finally {
        await server.close();
      }
    }
    return calculationError(new DomainError('NOT_FOUND', '未找到接口'), env);
  },
};
