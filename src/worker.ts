// Initialize the same Zod entry point used by the MCP SDK before its schemas.
import { z, ZodError } from 'zod/v4';
import { DEFAULT_NEGOTIATED_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { calculate, inputSchemas, reprompt, repromptInput, type Method } from './core';
import { createServer, enabledMethods, type McpServerMode } from './mcp';
import { getPromptCatalog } from './catalog';
import { createCalculateRequest, createRepromptRequest, methodIds } from './schema';
import { freezeJsonValue } from './json-value';
import { AssetLoadError } from './json-asset';
import { checkRemoteBudget, checkRemoteRepromptBudget, RemoteBudgetError, remoteCalculationContext, createAssetSubrequestBudget, REMOTE_COMPACT_BYTES } from './worker-budget';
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
import { resolveRepromptPayload, toCompactResult, type CompactableCalculationResult } from './compact';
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
  AI_BASE_URL?: string;
  AI_API_TYPE?: string;
  AI_MODEL?: string;
  AI_SYSTEM_PROMPT?: string;
  AI_TRUSTED_ORIGINS?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const MAX_REQUEST_BODY_BYTES = 1024 * 1024;
const calculateRequest = createCalculateRequest(methodIds);
const repromptRequest = createRepromptRequest(methodIds);
const API_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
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
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization, Accept, mcp-session-id, mcp-protocol-version',
    'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version',
    'access-control-max-age': '86400',
  };
}

function withCors(response: Response, env: Env): Response {
  const headers = new Headers(response.headers);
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

class PayloadTooLargeError extends Error {}
class InvalidJsonError extends Error {}

async function readLimitedText(request: Request, maxBytes = MAX_REQUEST_BODY_BYTES): Promise<string> {
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError('请求体过大。');
    }
  }
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError('请求体过大。');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function readJsonBody(request: Request): Promise<unknown> {
  const text = await readLimitedText(request);
  try { return JSON.parse(text); }
  catch { throw new InvalidJsonError('请求体须为有效 JSON。'); }
}

// 方法 schema 不随请求或部署配置变化；只缓存实际请求过的项。
function generateMethodSchema(method: Method) { return z.toJSONSchema(inputSchemas[method]); }
const methodSchemaCache = new Map<Method, ReturnType<typeof generateMethodSchema>>();
function methodSchema(method: Method) {
  const cached = methodSchemaCache.get(method);
  if (cached) return cached;
  const value = generateMethodSchema(method);
  methodSchemaCache.set(method, value);
  return value;
}

// Optional shared bearer credential for deployments that do not want public API access.
// Static assets remain public, and browsers calculate locally without this credential.
async function authorize(request: Request, token: string | undefined, env: Env): Promise<Response | undefined> {
  if (token === undefined) return;
  if (!token || /\s/.test(token)) {
    return apiJson({ error: '服务访问令牌配置无效。' }, 500, env);
  }
  const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '');
  if (match) {
    const encode = new TextEncoder();
    const [actual, expected] = await Promise.all([
      crypto.subtle.digest('SHA-256', encode.encode(match[1])),
      crypto.subtle.digest('SHA-256', encode.encode(token)),
    ]);
    const a = new Uint8Array(actual), b = new Uint8Array(expected);
    let difference = 0;
    for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
    if (difference === 0) return;
  }
  return apiJson({ error: '需要有效的访问令牌。' }, 401, env, { 'www-authenticate': 'Bearer' });
}

function selectedMethods(url: URL, enabled: readonly Method[]): Method[] | undefined {
  const requested = url.searchParams.getAll('method');
  if (!requested.length) return [...enabled];
  if (requested.length !== 1 || !enabled.includes(requested[0] as Method)) return undefined;
  return [requested[0] as Method];
}

function resolveMcpMode(url: URL, env: Env): McpServerMode {
  const param = url.searchParams.get('mode');
  if (param === 'router' || param === 'full') return param;
  return env.MINGYU_MCP_MODE === 'router' ? 'router' : 'full';
}

function isOriginAllowedForBuiltinAi(request: Request, env: Env): boolean {
  const configured = env.AI_TRUSTED_ORIGINS?.trim();
  if (!configured) return true;
  const origin = request.headers.get('origin')?.trim();
  if (!origin) return env.ACCESS_TOKEN !== undefined;
  const patterns = configured.split(',').map((s) => s.trim()).filter(Boolean);
  for (const pattern of patterns) {
    if (pattern === '*' || pattern === origin) return true;
    if (pattern.startsWith('https://*.')) {
      const suffix = pattern.slice('https://*'.length);
      try {
        const source: URL = new URL(origin);
        if (source.protocol === 'https:' && source.origin === origin && !source.port && source.hostname.endsWith(suffix)) return true;
      } catch {
        return false;
      }
    }
  }
  return false;
}

function resolveBuiltinChatUrl(baseUrl: string): string {
  const clean = (baseUrl || 'https://api.deepseek.com/v1').trim().replace(/\/+$/, '');
  const path = 'chat/completions';
  return clean.endsWith(`/${path}`) ? clean : `${clean}/${path}`;
}

function calculationError(error: unknown, env: Env): Response {
  if (error instanceof PayloadTooLargeError) return apiJson({ error: error.message }, 413, env);
  if (error instanceof RemoteBudgetError) return apiJson({ error: error.message }, 422, env);
  if (error instanceof AssetLoadError) return apiJson({ error: error.message }, 503, env);
  if (error instanceof ZodError) return apiJson({ error: error.issues }, 400, env);
  if (error instanceof Error && (error.constructor === Error || error instanceof InvalidJsonError)) {
    return apiJson({ error: error.message }, 400, env);
  }
  return apiJson({ error: '计算服务暂时不可用。' }, 500, env);
}

function proxyEventStream(body: ReadableStream<Uint8Array>, signal: AbortSignal): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let closed = false;
  let abort: () => void;
  const cleanup = () => {
    closed = true;
    signal.removeEventListener('abort', abort);
  };
  const cancelReader = () => {
    void reader.cancel().catch(() => undefined).finally(() => reader.releaseLock());
  };
  return new ReadableStream({
    start(controller) {
      abort = () => {
        cleanup();
        controller.error(new Error('内置 AI 流已超时或取消。'));
        cancelReader();
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    },
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (closed) return;
        if (!chunk.done) controller.enqueue(chunk.value);
        else {
          cleanup();
          reader.releaseLock();
          controller.close();
        }
      } catch {
        if (closed) return;
        cleanup();
        reader.releaseLock();
        controller.error(new Error('内置 AI 上游流中断。'));
      }
    },
    cancel() {
      cleanup();
      cancelReader();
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
    if (url.pathname === '/mcp' && allowedOrigin && allowedOrigin !== '*' && mcpOrigin !== null && mcpOrigin !== allowedOrigin) {
      return apiJson({ error: '当前来源未被允许调用 MCP。' }, 403, env);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...API_HEADERS, ...corsHeaders(env) } });
    }

    if (isLegacyEndpoint) {
      return apiJson(buildLegacyApiGonePayload(url.pathname), 410, env);
    }

    const rejection = await authorize(request, env.ACCESS_TOKEN, env);
    if (rejection) return rejection;

    let enabled: Method[];
    try { enabled = enabledMethods(env.ENABLED_METHODS); }
    catch (error) { return apiJson({ error: error instanceof Error ? error.message : '服务配置错误' }, 500, env); }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return apiJson({ status: 'ok', version: '2.0.0', methodsCount: enabled.length }, 200, env, readonlyCacheHeaders(env));
    }
    if (url.pathname === '/api/ai/status' && request.method === 'GET') {
      const builtinEnabled =
        env.AI_BUILTIN_ENABLED?.trim().toLowerCase() === 'true' && Boolean(env.AI_API_KEY?.trim());
      return apiJson(
        {
          builtinEnabled,
          ...(builtinEnabled && env.AI_MODEL?.trim() ? { model: env.AI_MODEL.trim() } : {}),
        },
        200,
        env,
      );
    }
    if (url.pathname === '/api/ai/chat' && request.method === 'POST') {
      const builtinEnabled =
        env.AI_BUILTIN_ENABLED?.trim().toLowerCase() === 'true' && Boolean(env.AI_API_KEY?.trim());
      if (!builtinEnabled) {
        return apiJson(
          { error: '站内内置 AI 未开启，请在设置中配置自己的模型接口或使用复制提示词。' },
          403,
          env,
        );
      }
      if (!isOriginAllowedForBuiltinAi(request, env)) {
        return apiJson({ error: '当前来源未被允许调用站内内置 AI。' }, 403, env);
      }
      try {
        const body = (await readJsonBody(request)) as { messages?: unknown };
        const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
        const messages = rawMessages
          .filter(
            (m): m is { role: 'system' | 'user' | 'assistant'; content: string } =>
              Boolean(m) &&
              typeof m === 'object' &&
              ['system', 'user', 'assistant'].includes(String((m as { role?: unknown }).role)) &&
              typeof (m as { content?: unknown }).content === 'string' &&
              Boolean((m as { content: string }).content.trim()),
          )
          .slice(-32);
        if (messages.length === 0) {
          return apiJson({ error: '对话消息不能为空。' }, 400, env);
        }
        const apiType = env.AI_API_TYPE?.trim().toLowerCase() || 'chat';
        if (apiType !== 'chat' && apiType !== 'chat/completions' && apiType !== 'openai') {
          return apiJson({ error: '内置 AI 目前仅支持 Chat Completions 流式接口。' }, 501, env);
        }
        const upstreamUrl = resolveBuiltinChatUrl(env.AI_BASE_URL ?? '');
        const model = env.AI_MODEL?.trim() || 'deepseek-chat';
        const systemPrefix = env.AI_SYSTEM_PROMPT?.trim();
        const outboundMessages = systemPrefix
          ? [{ role: 'system', content: systemPrefix }, ...messages]
          : messages;

        const deadline = AbortSignal.timeout(90_000);
        const signal = AbortSignal.any([request.signal, deadline]);
        try {
          const upstream = await fetch(upstreamUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${env.AI_API_KEY!.trim()}`,
            },
            body: JSON.stringify({ model, messages: outboundMessages, stream: true }),
            redirect: 'manual',
            signal,
          });
          const contentType = upstream.headers.get('content-type');
          if (!upstream.ok || !upstream.body || contentType?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
            void upstream.body?.cancel().catch(() => undefined);
            return apiJson({ error: '内置 AI 上游未返回有效的 SSE 流。' }, 502, env);
          }
          return withCors(new Response(proxyEventStream(upstream.body, signal), {
            headers: { 'content-type': contentType!, ...API_HEADERS },
          }), env);
        } catch {
          return apiJson({ error: deadline.aborted ? '内置 AI 上游请求超时。' : '内置 AI 上游连接失败。' }, deadline.aborted ? 504 : 502, env);
        }
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/api/methods' && request.method === 'GET') {
      return apiJson({ methods: enabled }, 200, env, readonlyCacheHeaders(env));
    }
    if ((url.pathname === '/api/prompts' || url.pathname === '/api/schema') && request.method === 'GET') {
      const selected = selectedMethods(url, enabled);
      if (!selected) return apiJson({ error: '术数不存在、未启用或参数重复' }, 400, env);
      if (url.pathname === '/api/prompts') {
        return apiJson({ methods: getPromptCatalog(selected) }, 200, env, readonlyCacheHeaders(env));
      }
      return apiJson(
        { methods: Object.fromEntries(selected.map((method) => [method, methodSchema(method)])), reprompt: z.toJSONSchema(createRepromptRequest(selected)) },
        200,
        env,
        readonlyCacheHeaders(env),
      );
    }
    if (url.pathname === '/api/calculate' && request.method === 'POST') {
      try {
        const { method, input, responseMode, outputLanguage } = calculateRequest.parse(await readJsonBody(request));
        if (!enabled.includes(method)) return apiJson({ error: '术数不存在或未启用' }, 400, env);
        const effectiveInput = outputLanguage !== undefined && input.outputLanguage === undefined ? { ...input, outputLanguage } : input;
        checkRemoteBudget(method, effectiveInput);
        const context = remoteCalculationContext(method, { ...assetContext(env, ctx), enabledMethods: enabled });
        const result = await calculate(method, effectiveInput, context) as CompactableCalculationResult;
        return apiJson(responseMode === 'compact' ? await toCompactResult(result, REMOTE_COMPACT_BYTES) : result, 200, env);
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/api/prompt' && request.method === 'POST') {
      try {
        const { payload } = await resolveRepromptPayload(repromptRequest.parse(await readJsonBody(request)), REMOTE_COMPACT_BYTES);
        const body = repromptInput.parse(payload);
        if (!enabled.includes(body.method)) return apiJson({ error: '术数不存在或未启用' }, 400, env);
        checkRemoteRepromptBudget(body.method, body.result.data, body.prompt);
        const context = remoteCalculationContext(body.method, { ...assetContext(env, ctx), enabledMethods: enabled });
        return apiJson(await reprompt(body, context), 200, env);
      } catch (error) {
        return calculationError(error, env);
      }
    }
    if (url.pathname === '/mcp') {
      let parsedBody: unknown;
      if (request.method === 'POST') {
        try {
          parsedBody = await readJsonBody(request);
        } catch (error) {
          if (error instanceof InvalidJsonError) return apiJson({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }, 400, env);
          return calculationError(error, env);
        }
        const version = request.headers.get('mcp-protocol-version') ?? DEFAULT_NEGOTIATED_PROTOCOL_VERSION;
        if (Array.isArray(parsedBody) && (version >= '2025-06-18' || parsedBody.length > 4)) {
          return apiJson({ jsonrpc: '2.0', error: { code: -32600, message: version >= '2025-06-18' ? 'JSON-RPC batches are not supported by this MCP protocol version.' : 'JSON-RPC batches are limited to four requests.' }, id: null }, 400, env);
        }
      }
      const mode = resolveMcpMode(url, env);
      const server = createServer(enabled, assetContext(env, ctx), { mode, remote: true });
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
    return apiJson({ error: '未找到接口' }, 404, env);
  },
};
