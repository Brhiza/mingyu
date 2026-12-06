import { BUILTIN_CHAT_MAX_RAW_MESSAGES, BUILTIN_CHAT_REQUEST_BYTES, BuiltinChatSizeError, fitBuiltinChatMessages, type AiMessage } from '../ai';
import { DomainError } from '../core/domain-error-base';

export interface BuiltinAiEnvironment {
  AI_BUILTIN_ENABLED?: string;
  AI_API_KEY?: string;
  AI_ACCESS_TOKEN?: string;
  AI_REQUIRE_TOKEN?: string;
  AI_ALLOW_INSECURE_HTTP?: string;
  AI_BASE_URL?: string;
  AI_API_TYPE?: string;
  AI_MODEL?: string;
  AI_MAX_TOKENS?: string;
  AI_SYSTEM_PROMPT?: string;
  AI_TRUSTED_ORIGINS?: string;
}

const MAX_AI_STREAM_BYTES = 2 * 1024 * 1024;
const DEFAULT_AI_MAX_TOKENS = 4096;
const AI_MAX_TOKENS_HARD_LIMIT = 32_768;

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

export function parseHttpOrigin(origin: string): URL | undefined {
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

export function isBuiltinAiConfigured(env: BuiltinAiEnvironment) {
  return env.AI_BUILTIN_ENABLED?.trim().toLowerCase() === 'true' && Boolean(env.AI_API_KEY?.trim());
}

function builtinAiAvailability(request: Request, env: BuiltinAiEnvironment, tokenValidated: boolean) {
  const configured = isBuiltinAiConfigured(env);
  const apiType = env.AI_API_TYPE?.trim().toLowerCase() || 'chat';
  const rawOrigins = env.AI_TRUSTED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [];
  const origins = rawOrigins.map(normalizeTrustedAiOrigin);
  const invalidOriginIndex = origins.findIndex((origin) => origin === undefined);
  const error = !configured
    ? new DomainError('FORBIDDEN', '站内内置 AI 未开启，请在设置中配置自己的模型接口或使用复制提示词。')
    : invalidOriginIndex >= 0
      ? new DomainError('INTERNAL_ERROR', `AI_TRUSTED_ORIGINS 配置格式无效（${rawOrigins[invalidOriginIndex]}），请使用完整的 http(s):// 来源。`)
      : !isOriginAllowedForBuiltinAi(request, origins, tokenValidated)
        ? new DomainError('FORBIDDEN', origins.length
          ? '当前来源未被允许调用站内内置 AI。'
          : '站内内置 AI 需要配置受信任来源或有效的访问令牌。')
        : !['chat', 'chat/completions', 'openai'].includes(apiType)
          ? new DomainError('NOT_IMPLEMENTED', '内置 AI 目前仅支持 Chat Completions 流式接口。')
          : undefined;
  if (error) return { configured, error };
  try {
    return { configured, upstreamUrl: resolveBuiltinChatUrl(env.AI_BASE_URL ?? '', env.AI_ALLOW_INSECURE_HTTP === 'true') };
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    return { configured, error };
  }
}

function resolveBuiltinChatUrl(baseUrl: string, allowInsecureHttp: boolean): string {
  let url: URL;
  try { url = new URL(baseUrl.trim() || 'https://api.deepseek.com/v1'); }
  catch { throw new DomainError('INTERNAL_ERROR', '内置 AI 模型接口地址无效。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new DomainError('INTERNAL_ERROR', '内置 AI 模型接口地址须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  }
  if (url.protocol === 'http:' && !allowInsecureHttp && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new DomainError('INTERNAL_ERROR', '内置 AI 上游必须使用 HTTPS。');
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

export async function handleBuiltinAi(
  request: Request, env: BuiltinAiEnvironment, tokenValidated: boolean, statusOnly: boolean,
  { json, error: respondError, readBody }: {
    json: (data: unknown, status: number, headers?: HeadersInit) => Response;
    error: (error: unknown) => Response;
    readBody: (request: Request) => Promise<unknown>;
  },
): Promise<Response> {
  if (statusOnly) {
    const { configured, error } = builtinAiAvailability(request, env, tokenValidated);
    return json({
      builtinEnabled: configured,
      configured,
      available: !error,
      ...(configured && tokenValidated ? { tokenRequired: true } : {}),
      ...(error ? { reason: error.message } : {}),
      ...(configured && env.AI_MODEL?.trim() ? { model: env.AI_MODEL.trim() } : {}),
    }, 200, { vary: 'Origin, Sec-Fetch-Site' });
  }
  const { error, upstreamUrl } = builtinAiAvailability(request, env, tokenValidated);
  if (error) return respondError(error);
  try {
    const body = (await readBody(request)) as { messages?: unknown; max_tokens?: unknown };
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
      return respondError(new DomainError('INPUT_VALIDATION_ERROR', '对话消息不能为空。'));
    }
    const maxTokens = builtinMaxTokens(body.max_tokens, env.AI_MAX_TOKENS);
    const model = env.AI_MODEL?.trim() || 'deepseek-flash';
    const systemPrefix = env.AI_SYSTEM_PROMPT?.trim();
    const outboundMessages = fitBuiltinChatMessages(
      systemPrefix ? [{ role: 'system', content: systemPrefix }, ...messages] : messages,
      BUILTIN_CHAT_REQUEST_BYTES,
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
        return respondError(new DomainError('UPSTREAM_ERROR', '内置 AI 上游未返回有效的 SSE 流。'));
      }
      return new Response(proxyEventStream(upstream.body, signal), { headers: { 'content-type': contentType! } });
    } catch {
      return respondError(deadline.aborted
        ? new DomainError('UPSTREAM_TIMEOUT', '内置 AI 上游请求超时。')
        : new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。'));
    }
  } catch (error) {
    return respondError(error);
  }
}
