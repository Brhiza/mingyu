// Initialize the same Zod entry point used by the MCP SDK before its schemas.
import { z as _zodV4 } from 'zod/v4';
import { createCalculateRequest, methodIds, type Method } from './schemas/index';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { isJSONRPCNotification, isJSONRPCRequest, SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
void _zodV4;
import { checkRemoteMcpRequestStructure, createServer, type McpServerMode } from './mcp';
import { enabledMethods } from './core/enabled-methods';
import { getPromptCatalog } from './catalog';
import {
  checkRemoteJsonPrefix, checkRemoteJsonStructure,
} from './core/worker-budget';
import { readStreamWithLimit } from './lib/limited-stream';
import { DomainError, formatDomainErrorBody, formatDomainRpcError, unsupportedMethod } from './core/domain-error';
import { executeCalculate, executeReprompt, getMethodJsonSchema, getRepromptJsonSchema } from './core/service';
import { BUILTIN_CHAT_REQUEST_BYTES } from './ai';
import { handleBuiltinAi, isBuiltinAiConfigured, parseHttpOrigin, type BuiltinAiEnvironment } from './workers/builtin-ai';
import { matchesOriginPattern, parseEnvFlag, resolveConfiguredOrigins } from './workers/builtin-ai-policy';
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
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();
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

function withCors(
  response: Response,
  origins: readonly string[],
  origin: string | null,
  restricted = origins.length > 0,
): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(API_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  headers.delete('access-control-allow-origin');
  if (!restricted || origins.includes('*')) {
    headers.set('access-control-allow-origin', '*');
  } else {
    if (matchesOriginPattern(origins, origin)) headers.set('access-control-allow-origin', origin!);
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

function rpcError(error: unknown, headers?: HeadersInit, message?: string): Response {
  const payload = formatDomainRpcError(error, message);
  return apiJson({ jsonrpc: '2.0', error: payload, id: null }, payload.data.status, headers);
}

function invalidRpcRequest(message: string): Response {
  return apiJson({ jsonrpc: '2.0', id: null, error: { code: -32600, message } }, 400);
}

function unsupportedJsonMediaType() {
  return new DomainError('INPUT_VALIDATION_ERROR', '请求必须使用 Content-Type: application/json。', { status: 415 });
}

async function readLimitedText(request: Request, maxBytes = MAX_REQUEST_BODY_BYTES): Promise<string> {
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      void request.body?.cancel().catch(() => undefined);
      throw new DomainError('PAYLOAD_TOO_LARGE', '请求体过大。');
    }
  }
  if (!request.body) return '';
  const bytes = await readStreamWithLimit(
    request.body,
    maxBytes,
    () => new DomainError('PAYLOAD_TOO_LARGE', '请求体过大。'),
    request.signal,
  );
  try {
    return utf8Decoder.decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) {
      throw new DomainError('INVALID_JSON', '请求体须为有效的 UTF-8 编码。', { cause: error });
    }
    throw error;
  }
}

function checkJsonNestingDepth(text: string, maxDepth = 32): void {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (code === 92) escaped = true;
      else if (code === 34) inString = false;
      continue;
    }
    if (code === 34) inString = true;
    else if (code === 123 || code === 91) {
      if (++depth > maxDepth) {
        throw new DomainError('INPUT_VALIDATION_ERROR', '请求资料嵌套层级超过限制。');
      }
    } else if ((code === 125 || code === 93) && depth > 0) {
      depth--;
    }
  }
}

async function readJsonBody(
  request: Request,
  checkStructure: boolean | 'depth' = false,
): Promise<unknown> {
  const text = await readLimitedText(request);
  if (checkStructure === true) checkRemoteJsonPrefix(text);
  else if (checkStructure === 'depth') checkJsonNestingDepth(text);
  return JSON.parse(text);
}

function isAllowedJsonMediaType(request: Request, { allowSameOrigin = false } = {}) {
  const mediaType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (mediaType === 'application/json') return true;
  if ((mediaType !== undefined && mediaType !== 'text/plain') || request.headers.has('sec-fetch-site')) return false;
  if (!allowSameOrigin) return true;
  return request.headers.get('origin') === new URL(request.url).origin;
}

async function readApiJsonBody(
  request: Request,
  snapshotPath?: readonly string[],
  checkStructure: boolean | 'depth' = snapshotPath !== undefined,
): Promise<unknown> {
  if (!isAllowedJsonMediaType(request, { allowSameOrigin: true })) {
    void request.body?.cancel().catch(() => undefined);
    throw unsupportedJsonMediaType();
  }
  const body = await readJsonBody(request, checkStructure);
  if (snapshotPath !== undefined) checkRemoteJsonStructure(body, snapshotPath);
  return body;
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
  const expected = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8Encoder.encode(token)));
  for (const candidate of candidates) {
    if (!candidate) continue;
    const actual = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8Encoder.encode(candidate)));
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
  const body = formatDomainErrorBody(error);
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
    const configuredCors = resolveConfiguredOrigins(env.CORS_ORIGIN);
    const isMcp = url.pathname === '/mcp' || url.pathname.startsWith('/mcp/');
    const isAi = url.pathname === '/api/ai' || url.pathname.startsWith('/api/ai/');
    const trustedAiOrigins = isAi && !configuredCors.configured
      ? resolveConfiguredOrigins(env.AI_TRUSTED_ORIGINS).origins
      : [];
    const corsOrigins = configuredCors.configured
      ? configuredCors.origins
      : isMcp
        ? [url.origin]
        : isAi
          ? (trustedAiOrigins.length > 0 ? trustedAiOrigins : [url.origin])
          : configuredCors.origins;
    const corsRestricted = configuredCors.configured || isMcp || isAi;
    return withCors(await handleApiRequest(request, url, env, ctx, configuredCors, origin), corsOrigins, origin, corsRestricted);
  },
};

async function handleApiRequest(
  request: Request, url: URL, env: Env, ctx: WorkerExecutionContext | undefined,
  configuredCors: { configured: boolean; origins: readonly string[] }, origin: string | null,
): Promise<Response> {
  if (url.pathname === '/mcp' && origin !== null) {
    const forbidden = new DomainError('FORBIDDEN', '当前来源未被允许调用 MCP。');
    if (request.method === 'OPTIONS') {
      if (!parseHttpOrigin(origin)) return calculationError(forbidden);
    } else if (!parseHttpOrigin(origin) || !(configuredCors.configured
      ? configuredCors.origins.includes('*') || matchesOriginPattern(configuredCors.origins, origin)
      : origin === url.origin)) {
      return rpcError(forbidden);
    }
  }

  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });

  const aiEndpoint = url.pathname === '/api/ai/status' || url.pathname === '/api/ai/chat';
  const accessToken = (aiEndpoint ? env.AI_ACCESS_TOKEN : undefined) ?? env.ACCESS_TOKEN;
  if (aiEndpoint && parseEnvFlag(env.AI_REQUIRE_TOKEN) && accessToken === undefined) {
    return calculationError(new DomainError('INTERNAL_ERROR', 'AI_REQUIRE_TOKEN 已开启，请配置 AI_ACCESS_TOKEN 或 ACCESS_TOKEN。'));
  }
  const rejection = await authorize(request, accessToken, aiEndpoint ? 'x-mingyu-ai-token' : undefined);
  if (rejection) {
    const headers = rejection.code === 'UNAUTHORIZED' ? { 'www-authenticate': 'Bearer' } : undefined;
    if (headers && url.pathname === '/api/ai/status' && isBuiltinAiConfigured(env)) {
      return apiJson({ ...formatDomainErrorBody(rejection), tokenRequired: true }, 401, headers);
    }
    return url.pathname === '/mcp' ? rpcError(rejection, headers) : calculationError(rejection, headers);
  }
  const tokenValidated = accessToken !== undefined;

  const allowedMethod = API_METHODS.get(url.pathname);
  if (allowedMethod && request.method !== allowedMethod) {
    return calculationError(new DomainError('METHOD_NOT_ALLOWED', '此接口不支持该 HTTP 请求方法。'),
      { allow: `${allowedMethod}, OPTIONS` });
  }

  let enabled: Method[];
  try { enabled = enabledMethods(env.ENABLED_METHODS); }
  catch (error) {
    const failure = new DomainError('INTERNAL_ERROR', error instanceof Error ? error.message : '服务配置错误');
    return url.pathname === '/mcp' ? rpcError(failure) : calculationError(failure);
  }

  try {
    if (url.pathname === '/api/health') {
      return apiJson({ status: 'ok', version: APP_VERSION, methodsCount: enabled.length }, 200, readonlyCacheHeaders(env));
    }
    if (aiEndpoint) {
      return handleBuiltinAi(request, env, tokenValidated, url.pathname === '/api/ai/status', {
        json: apiJson,
        error: calculationError,
        readBody: (req) => readApiJsonBody(req, undefined, 'depth'),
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
        methods: Object.fromEntries(selected.map((method) => [method, getMethodJsonSchema(method, enabled)])),
        reprompt: getRepromptJsonSchema(selected),
      }, 200, readonlyCacheHeaders(env));
    }
    if (url.pathname === '/api/calculate') {
      const body = await readApiJsonBody(request, []);
      return apiJson(await executeCalculate({
        ...calculateRequest.parse(body),
        enabled,
        context: assetContext(env, ctx),
        remote: true,
      }), 200);
    }
    if (url.pathname === '/api/prompt') {
      const requestBody = await readApiJsonBody(request, ['result']);
      return apiJson(await executeReprompt({
        request: requestBody,
        enabled,
        context: assetContext(env, ctx),
        remote: true,
      }), 200);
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
      const message = standalone ? 'Standalone MCP event streams are unavailable on this endpoint.' : 'Method not allowed.';
      return rpcError(new DomainError('METHOD_NOT_ALLOWED', message), { allow: 'POST, DELETE, OPTIONS' });
    }
    if (request.method === 'DELETE') {
      return new Response(null, { status: 200 });
    }
    let parsedBody: unknown;
    if (request.method === 'POST') {
      try {
        if (!isAllowedJsonMediaType(request)) {
          void request.body?.cancel().catch(() => undefined);
          return rpcError(unsupportedJsonMediaType(), undefined, 'Unsupported Media Type: Content-Type must be application/json.');
        }
        parsedBody = await readJsonBody(request, true);
        if (Array.isArray(parsedBody)) {
          return invalidRpcRequest('JSON-RPC batches are not supported by remote MCP.');
        }
        const rpc = parsedBody as { jsonrpc?: unknown; method?: unknown } | null;
        if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
          return invalidRpcRequest('Invalid Request');
        }
        checkRemoteMcpRequestStructure(parsedBody);
        if (!isJSONRPCRequest(parsedBody) && !isJSONRPCNotification(parsedBody)) {
          return invalidRpcRequest('Invalid Request');
        }
      } catch (error) {
        return rpcError(error);
      }
    }
    const mode = resolveMcpMode(url, env);
    const server = createServer(enabled, assetContext(env, ctx), { mode, remote: true });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request, { parsedBody });
    } catch (error) {
      return rpcError(error);
    } finally {
      await server.close().catch(() => undefined);
    }
  }
  return calculationError(new DomainError('NOT_FOUND', '未找到接口'));
}
