// Initialize the same Zod entry point used by the MCP SDK before its schemas.
import { z } from 'zod/v4';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { isJSONRPCNotification, isJSONRPCRequest, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
import { calculate, inputSchemas, type Method } from './core';
import { remoteResponseContext } from './calculate';
import { checkRemoteMcpRequestStructure, createServer, enabledInputSchema, enabledMethods, type McpServerMode } from './mcp';
import { getPromptCatalog } from './catalog';
import { createCalculateRequest, createRepromptRequest, methodIds } from './schemas/index';
import { checkRemoteJsonPrefix, checkRemoteJsonStructure, RemoteInputStructureError } from './lib/json-bounds';
import {
  prepareRemoteCalculationInput, checkRemoteRepromptBudget, remoteCalculationContext, REMOTE_COMPACT_BYTES,
} from './core/worker-budget';
import { readStreamWithLimit, toCompactResult, type CompactableCalculationResult } from './core/compact';
import { DomainError, formatDomainErrorBody, unsupportedMethod } from './core/domain-error';
import { prepareReprompt, repromptPrepared } from './reprompt';
import { BUILTIN_CHAT_REQUEST_BYTES, BuiltinChatSizeError } from './ai';
import { handleBuiltinAi, isBuiltinAiConfigured, parseHttpOrigin, type BuiltinAiEnvironment } from './workers/builtin-ai';
import { assetContext } from './data/loaders/worker-assets';
import { APP_VERSION } from './app-version';

interface Env extends BuiltinAiEnvironment {
  ASSETS: { fetch(request: Request): Promise<Response> };
  MINGYU_ASSET_CACHE_SCOPE?: string;
  ENABLED_METHODS?: string;
  ACCESS_TOKEN?: string;
  CORS_ORIGIN?: string;
  MINGYU_MCP_MODE?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const MAX_REQUEST_BODY_BYTES = BUILTIN_CHAT_REQUEST_BYTES;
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

function readonlyCacheHeaders(env: Env): HeadersInit | undefined {
  return env.ACCESS_TOKEN !== undefined ? undefined : { 'cache-control': PUBLIC_READONLY_CACHE_CONTROL };
}

function withCors(response: Response, origins: readonly string[], origin: string | null): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(API_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  headers.delete('access-control-allow-origin');
  if (!origins.length || origins.includes('*')) {
    headers.set('access-control-allow-origin', '*');
  } else {
    if (origin !== null && origins.includes(origin)) headers.set('access-control-allow-origin', origin);
    const vary = headers.get('vary')?.split(',').map((value) => value.trim().toLowerCase()) ?? [];
    if (!vary.includes('origin') && !vary.includes('*')) headers.append('vary', 'Origin');
  }
  headers.set('access-control-allow-methods', 'GET, POST, DELETE, OPTIONS');
  headers.set('access-control-allow-headers', 'Content-Type, Authorization, Accept, x-mingyu-ai-token, mcp-session-id, mcp-protocol-version');
  headers.set('access-control-expose-headers', 'mcp-session-id, mcp-protocol-version');
  headers.set('access-control-max-age', '86400');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function apiJson(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return Response.json(data, { status, headers: { ...API_HEADERS, ...extraHeaders } });
}

function rpcError(status: number, code: number, message: string, data?: unknown): Response {
  return apiJson({ jsonrpc: '2.0', error: { code, message, ...(data === undefined ? {} : { data }) }, id: null }, status);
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
async function authorize(request: Request, token: string | undefined, tokenHeader?: string): Promise<DomainError | undefined> {
  if (token === undefined) return;
  if (!token || /\s/.test(token)) {
    return new DomainError('INTERNAL_ERROR', '服务访问令牌配置无效。');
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
  return new DomainError('UNAUTHORIZED', '需要有效的访问令牌。');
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

function calculationError(error: unknown, headers?: HeadersInit): Response {
  const body = formatDomainErrorBody(error instanceof BuiltinChatSizeError
    ? new DomainError('PAYLOAD_TOO_LARGE', error.message) : error, { legacyInputPath: 'input' });
  return apiJson(body, body.status, headers);
}

export default {
  async fetch(request: Request, env: Env, ctx?: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const isApiOrMcp =
      url.pathname === '/api' ||
      url.pathname.startsWith('/api/') ||
      url.pathname === '/mcp' ||
      url.pathname.startsWith('/mcp/');
    if (!isApiOrMcp) return env.ASSETS.fetch(request);

    const origin = request.headers.get('origin');
    const origins = env.CORS_ORIGIN?.split(',').map((value) => value.trim()).filter(Boolean) ?? [];
    const corsOrigins = (url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) && origins.length === 0
      ? [url.origin]
      : origins;
    return withCors(await handleApiRequest(request, url, env, ctx, origins, origin), corsOrigins, origin);
  },
};

async function handleApiRequest(
  request: Request, url: URL, env: Env, ctx: WorkerExecutionContext | undefined,
  origins: readonly string[], origin: string | null,
): Promise<Response> {
  if (url.pathname === '/mcp' && origin !== null) {
    const forbidden = new DomainError('FORBIDDEN', '当前来源未被允许调用 MCP。');
    if (request.method === 'OPTIONS') {
      if (!parseHttpOrigin(origin)) return calculationError(forbidden);
    } else if (!parseHttpOrigin(origin) || !(origins.length
      ? origins.includes('*') || origins.includes(origin)
      : origin === url.origin)) {
      return rpcError(403, -32000, forbidden.message, formatDomainErrorBody(forbidden));
    }
  }

  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });

  const aiEndpoint = url.pathname === '/api/ai/status' || url.pathname === '/api/ai/chat';
  const accessToken = (aiEndpoint ? env.AI_ACCESS_TOKEN : undefined) ?? env.ACCESS_TOKEN;
  if (aiEndpoint && env.AI_REQUIRE_TOKEN === 'true' && accessToken === undefined) {
    return calculationError(new DomainError('INTERNAL_ERROR', 'AI_REQUIRE_TOKEN 已开启，请配置 AI_ACCESS_TOKEN 或 ACCESS_TOKEN。'));
  }
  const rejection = await authorize(request, accessToken, aiEndpoint ? 'x-mingyu-ai-token' : undefined);
  if (rejection) {
    const headers = rejection.code === 'UNAUTHORIZED' ? { 'www-authenticate': 'Bearer' } : undefined;
    if (headers && url.pathname === '/api/ai/status' && isBuiltinAiConfigured(env)) {
      return apiJson({ ...formatDomainErrorBody(rejection), tokenRequired: true }, 401, headers);
    }
    return calculationError(rejection, headers);
  }
  const tokenValidated = accessToken !== undefined;

  const allowedMethod = API_METHODS.get(url.pathname);
  if (allowedMethod && request.method !== allowedMethod) {
    return calculationError(new DomainError('METHOD_NOT_ALLOWED', '此接口不支持该 HTTP 请求方法。'),
      { allow: `${allowedMethod}, OPTIONS` });
  }

  let enabled: Method[];
  try { enabled = enabledMethods(env.ENABLED_METHODS); }
  catch (error) { return calculationError(new DomainError('INTERNAL_ERROR', error instanceof Error ? error.message : '服务配置错误')); }

  try {
    if (url.pathname === '/api/health') {
      return apiJson({ status: 'ok', version: APP_VERSION, methodsCount: enabled.length }, 200, readonlyCacheHeaders(env));
    }
    if (aiEndpoint) {
      return handleBuiltinAi(request, env, tokenValidated, url.pathname === '/api/ai/status', {
      json: apiJson, error: calculationError, readBody: readApiJsonBody,
      });
    }
    if (url.pathname === '/api/methods') {
      return apiJson({ methods: enabled }, 200, readonlyCacheHeaders(env));
    }
    if ((url.pathname === '/api/prompts' || url.pathname === '/api/schema')) {
      const selected = selectedMethods(url, enabled);
      if (url.pathname === '/api/prompts') {
        return apiJson({ methods: getPromptCatalog(selected) }, 200, readonlyCacheHeaders(env));
      }
      return apiJson({
        methods: Object.fromEntries(selected.map((method) => [method, methodSchema(method, enabled)])),
        reprompt: z.toJSONSchema(createRepromptRequest(selected)),
      }, 200, readonlyCacheHeaders(env));
    }
    if (url.pathname === '/api/calculate') {
      const body = await readApiJsonBody(request, { allowOriginlessLegacy: true, checkStructure: true });
      checkRemoteJsonStructure(body);
      const { method, input, responseMode, outputLanguage } = calculateRequest.parse(body);
      if (!enabled.includes(method)) throw unsupportedMethod();
      const effectiveInput = outputLanguage !== undefined && input.outputLanguage === undefined ? { ...input, outputLanguage } : input;
      const parsed = prepareRemoteCalculationInput(method, effectiveInput, enabledInputSchema(method, enabled).parse, responseMode);
      const context = remoteCalculationContext(method, remoteResponseContext({ ...assetContext(env, ctx), enabledMethods: enabled }));
      const result = await calculate(method, parsed, context) as CompactableCalculationResult;
      return apiJson(responseMode === 'compact' ? await toCompactResult(result, REMOTE_COMPACT_BYTES, context) : result, 200);
    }
    if (url.pathname === '/api/prompt') {
      const requestBody = await readApiJsonBody(request, { allowOriginlessLegacy: true, checkStructure: true });
      checkRemoteJsonStructure(requestBody, ['result']);
      const runtime = { ...assetContext(env, ctx), enabledMethods: enabled };
      const body = await prepareReprompt(requestBody, enabled, { context: runtime, remote: true });
      checkRemoteRepromptBudget(body.method, body.result.data, body.prompt ?? body.result.promptOptions);
      const context = remoteCalculationContext(body.method, runtime);
      return apiJson(await repromptPrepared(body, context), 200);
    }
  } catch (error) {
    return calculationError(error);
  }
  if (url.pathname === '/mcp') {
    if (request.method !== 'POST' && request.method !== 'DELETE') {
      const standalone = request.method === 'GET';
      const version = request.headers.get('mcp-protocol-version');
      if (standalone && version !== null && !SUPPORTED_PROTOCOL_VERSIONS.includes(version)) {
        return apiJson({ jsonrpc: '2.0', error: { code: -32000, message: 'Bad Request: Unsupported protocol version.' }, id: null }, 400);
      }
      return apiJson({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: standalone ? 'Standalone MCP event streams are unavailable on this endpoint.' : 'Method not allowed.',
        },
        id: null,
      }, 405, { allow: 'POST, DELETE, OPTIONS' });
    }
    let parsedBody: unknown;
    if (request.method === 'POST') {
      try {
        const mediaType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
        const legacyUnmarked = (mediaType === undefined || mediaType === 'text/plain') && !request.headers.has('sec-fetch-site');
        if (mediaType !== 'application/json' && !legacyUnmarked) {
          return rpcError(415, -32000, 'Unsupported Media Type: Content-Type must be application/json.');
        }
        parsedBody = await readJsonBody(request, true);
        if (Array.isArray(parsedBody)) {
          return rpcError(400, -32600, 'JSON-RPC batches are not supported by remote MCP.');
        }
        const rpc = parsedBody as { jsonrpc?: unknown; method?: unknown } | null;
        if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
          return rpcError(400, -32600, 'Invalid Request');
        }
        checkRemoteMcpRequestStructure(parsedBody);
        if (!isJSONRPCRequest(parsedBody) && !isJSONRPCNotification(parsedBody)) {
          return rpcError(400, -32600, 'Invalid Request');
        }
      } catch (error) {
        if (error instanceof InvalidJsonError) return rpcError(400, -32700, 'Parse error');
        if (error instanceof RemoteInputStructureError) {
          const data = formatDomainErrorBody(error);
          return rpcError(data.status, -32602, data.message, data);
        }
        if (error instanceof DomainError && error.code === 'PAYLOAD_TOO_LARGE') {
          return rpcError(413, -32000, error.message, formatDomainErrorBody(error));
        }
        return rpcError(500, -32603, 'Internal server error');
      }
    }
    const mode = resolveMcpMode(url, env);
    const server = createServer(enabled, remoteResponseContext(assetContext(env, ctx)), { mode, remote: true });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request, { parsedBody });
    } catch {
      return apiJson({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null }, 500);
    } finally {
      await server.close();
    }
  }
  return calculationError(new DomainError('NOT_FOUND', '未找到接口'));
}
