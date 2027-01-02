import type { AiMessage } from '../ai';
import { DomainError } from '../core/domain-error-base';
import { isJsonObject } from '../lib/ai-completion-tool-data';
import { parseBaseUrl } from '../lib/ai-config';

export interface BuiltinAiEnvironment {
  AI_BUILTIN_ENABLED?: string;
  AI_API_KEY?: string;
  AI_ACCESS_TOKEN?: string;
  AI_REQUIRE_TOKEN?: string;
  AI_ALLOW_INSECURE_HTTP?: string;
  AI_BASE_URL?: string;
  AI_API_TYPE?: string;
  AI_MODEL?: string;
  AI_FALLBACK_MODEL?: string;
  AI_STREAM_MODE?: string;
  AI_MAX_TOKENS?: string;
  AI_TEMPERATURE?: string;
  AI_SYSTEM_PROMPT?: string;
  AI_TRUSTED_ORIGINS?: string;
}

const DEFAULT_AI_MAX_TOKENS = 4096;
const AI_MAX_TOKENS_HARD_LIMIT = 32_768;
const DEFAULT_SMALL_MODEL_TEMPERATURE = 0.35;

export type BuiltinStreamMode = 'stream' | 'fallback-stream' | 'non-stream';

export function resolveBuiltinModels(env: BuiltinAiEnvironment): string[] {
  const primary = env.AI_MODEL?.trim() || 'deepseek-flash';
  const fallbacks = (env.AI_FALLBACK_MODEL ?? '')
    .split(',')
    .map((model) => model.trim())
    .filter(Boolean);
  const seen = new Set<string>([primary]);
  const candidates = [primary];
  for (const fallback of fallbacks) {
    if (seen.has(fallback)) continue;
    seen.add(fallback);
    candidates.push(fallback);
  }
  return candidates;
}

export function resolveBuiltinStreamMode(configured: string | undefined): BuiltinStreamMode {
  const trimmed = configured?.trim().toLowerCase();
  if (!trimmed) return 'stream';
  if (trimmed === 'stream' || trimmed === 'fallback-stream' || trimmed === 'non-stream') return trimmed;
  throw new DomainError('INTERNAL_ERROR', 'AI_STREAM_MODE 配置无效，仅支持 stream、fallback-stream 或 non-stream。');
}

export function hasValidJsonCompletion(payload: unknown): payload is Record<string, unknown> {
  if (!isJsonObject(payload) || payload.error) return false;
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) return false;
  const first = choices[0];
  if (!isJsonObject(first) || !isJsonObject(first.message)) return false;
  return typeof first.message.content === 'string' && first.message.content.trim().length > 0;
}

export function normalizeOriginPattern(pattern: string): string | undefined {
  if (pattern === '*' || pattern === 'null') return pattern;
  const match = /^(https?:\/\/)(\*\.)?([^/\\?#@\s*]+)\/*$/i.exec(pattern);
  if (!match) return undefined;
  const [, scheme, wildcard, host] = match;
  try {
    const url = new URL(scheme + host);
    if (!wildcard) return url.origin;
    if (url.protocol === 'https:' && !url.port) return `https://*.${url.hostname}`;
  } catch {
    return undefined;
  }
  return undefined;
}

export function resolveConfiguredOrigins(raw: string | undefined): {
  configured: boolean;
  origins: string[];
  invalid?: string;
} {
  const entries = raw?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [];
  const origins: string[] = [];
  let invalid: string | undefined;
  for (const entry of entries) {
    const normalized = normalizeOriginPattern(entry);
    if (normalized === undefined) invalid ??= entry;
    else origins.push(normalized);
  }
  return { configured: entries.length > 0, origins, invalid };
}

export function parseHttpOrigin(origin: string): URL | undefined {
  try {
    const source = new URL(origin);
    if (source.origin === origin && ['http:', 'https:'].includes(source.protocol)) return source;
  } catch {}
  return undefined;
}

export function matchesOriginPattern(patterns: readonly string[], origin: string | null): boolean {
  if (origin === null) return false;
  if (patterns.includes(origin)) return true;
  const source = parseHttpOrigin(origin);
  if (!source || source.protocol !== 'https:' || source.port) return false;
  return patterns.some((pattern) =>
    pattern.startsWith('https://*.') && source.hostname.endsWith(pattern.slice('https://*'.length)));
}

function isOriginAllowedForBuiltinAi(request: Request, patterns: readonly string[], tokenValidated: boolean): boolean {
  if (patterns.length === 0) return tokenValidated;
  // Browsers omit Origin on same-origin GET. Fetch Metadata identifies that
  // status request without granting originless cross-site POSTs access.
  const origin = request.headers.get('origin')?.trim() ||
    (request.method === 'GET' && request.headers.get('sec-fetch-site') === 'same-origin' ? new URL(request.url).origin : undefined);
  if (!origin) return tokenValidated;
  if (origin === 'null') return patterns.includes('null');
  if (!parseHttpOrigin(origin)) return false;
  return patterns.includes('*') || matchesOriginPattern(patterns, origin);
}

export function parseEnvFlag(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

export function isBuiltinAiConfigured(env: BuiltinAiEnvironment) {
  return parseEnvFlag(env.AI_BUILTIN_ENABLED) && Boolean(env.AI_API_KEY?.trim());
}

export function isRetryableUpstreamStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

const BLOCKED_METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  '100.100.100.200',
  '0.0.0.0',
  '[::]',
  '[fd00:ec2::254]',
  '[::ffff:0:0]',
  '[::ffff:6464:64c8]',
]);

function isBlockedMetadataHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  if (BLOCKED_METADATA_HOSTS.has(host)) return true;
  if (host.startsWith('169.254.')) return true;
  // Node/WHATWG URL normalizes IPv4-mapped IPv6 addresses to hex groups (e.g. [::ffff:a9fe:a9fe]).
  if (host.startsWith('[::ffff:a9fe:')) return true;
  if (/^\[fe[89ab][0-9a-f]:/.test(host) || host.startsWith('[fe80:')) return true;
  return false;
}

export function resolveBuiltinChatUrl(baseUrl: string, allowInsecureHttp: boolean): string {
  const candidate = baseUrl.trim() || 'https://api.deepseek.com/v1';
  let url: URL;
  try { url = parseBaseUrl(candidate); }
  catch {
    let syntaxValid = false;
    try { new URL(candidate); syntaxValid = true; } catch {}
    throw new DomainError(
      'INTERNAL_ERROR',
      syntaxValid
        ? '内置 AI 模型接口地址须为不含账号、查询参数或片段的 HTTP(S) 地址。'
        : '内置 AI 模型接口地址无效。',
    );
  }
  if (isBlockedMetadataHost(url.hostname)) {
    throw new DomainError('INTERNAL_ERROR', '内置 AI 上游禁止指向元数据或链路本地地址。');
  }
  if (url.protocol === 'http:' && !allowInsecureHttp && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new DomainError('INTERNAL_ERROR', '内置 AI 上游必须使用 HTTPS。');
  }
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`;
  return url.toString();
}

export function builtinAiAvailability(request: Request, env: BuiltinAiEnvironment, tokenValidated: boolean) {
  const configured = isBuiltinAiConfigured(env);
  const apiType = env.AI_API_TYPE?.trim().toLowerCase() || 'chat';
  const { origins, invalid: invalidOrigin } = resolveConfiguredOrigins(env.AI_TRUSTED_ORIGINS);
  const error = !configured
    ? new DomainError('FORBIDDEN', '站内内置 AI 未开启，请在设置中配置自己的模型接口或使用复制提示词。')
    : invalidOrigin !== undefined
      ? new DomainError('INTERNAL_ERROR', `AI_TRUSTED_ORIGINS 配置格式无效（${invalidOrigin}），请使用完整的 http(s):// 来源。`)
      : !isOriginAllowedForBuiltinAi(request, origins, tokenValidated)
        ? new DomainError('FORBIDDEN', origins.length
          ? '当前来源未被允许调用站内内置 AI。'
          : '站内内置 AI 需要配置受信任来源或有效的访问令牌。')
        : !['chat', 'chat/completions', 'openai'].includes(apiType)
          ? new DomainError('NOT_IMPLEMENTED', '内置 AI 目前仅支持 Chat Completions 流式接口。')
          : undefined;
  if (error) return { configured, error };
  try {
    return { configured, upstreamUrl: resolveBuiltinChatUrl(env.AI_BASE_URL ?? '', parseEnvFlag(env.AI_ALLOW_INSECURE_HTTP)) };
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    return { configured, error: err };
  }
}

export function builtinMaxTokens(requested: unknown, configured: string | undefined): number {
  const cap = Number(configured);
  const limit = Number.isSafeInteger(cap) && cap > 0 ? Math.min(cap, AI_MAX_TOKENS_HARD_LIMIT) : DEFAULT_AI_MAX_TOKENS;
  if (requested === undefined) return limit;
  if (typeof requested !== 'number' || !Number.isSafeInteger(requested) || requested < 1) {
    throw new DomainError('INPUT_VALIDATION_ERROR', 'max_tokens 须为正整数。', { path: 'max_tokens' });
  }
  return Math.min(requested, limit);
}

export function builtinTemperature(configured: string | undefined, model: string): number | undefined {
  const trimmed = configured?.trim();
  if (!trimmed) return /(?:flash-lite|gemma)/i.test(model) ? DEFAULT_SMALL_MODEL_TEMPERATURE : undefined;
  if (/^(?:off|default)$/i.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2) {
    throw new DomainError('INTERNAL_ERROR', 'AI_TEMPERATURE 配置无效，请填写 0 到 2 之间的数值。');
  }
  return parsed;
}

export function mergeLeadingSystemMessages(messages: readonly AiMessage[]): AiMessage[] {
  let split = 0;
  while (messages[split]?.role === 'system') split++;
  if (split <= 1) return [...messages];
  return [
    { role: 'system', content: messages.slice(0, split).map((message) => message.content).join('\n\n') },
    ...messages.slice(split),
  ];
}
