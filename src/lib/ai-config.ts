import { isJsonObject } from './ai-completion-tool-data';

export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string; submittedAt?: string };
export type AiConfig = { baseUrl: string; apiKey?: string; builtinToken?: string; model: string };

export const BUILTIN_AI_BASE_URL = 'builtin://site';
export const BUILTIN_CHAT_REQUEST_BYTES = 1024 * 1024;
export const BUILTIN_CHAT_MAX_RAW_MESSAGES = 128;

export interface AgentProviderOrigin {
  baseUrl: string;
  model: string;
}

export function parseBaseUrl(baseUrl: string): URL {
  let url: URL;
  try { url = new URL(baseUrl.trim()); } catch { throw new Error('模型接口地址无效。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('模型接口地址须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  }
  return url;
}

export function normalizeAgentProviderOrigin(value: unknown): AgentProviderOrigin | undefined {
  if (!isJsonObject(value)) return undefined;
  const { baseUrl, model } = value;
  if (typeof baseUrl !== 'string' || baseUrl.length > 4096 || typeof model !== 'string' || model.length > 512 || !model.trim()) return undefined;
  try {
    const url = parseBaseUrl(baseUrl);
    const canonicalBaseUrl = url.origin + url.pathname.replace(/\/+$/, '');
    if (canonicalBaseUrl.length <= 4096) return { baseUrl: canonicalBaseUrl, model: model.trim() };
  } catch { /* Invalid or credential-bearing URLs cannot establish provenance. */ }
  return undefined;
}

export function builtinAiTokenHeaders(value?: string): Record<string, string> {
  const token = value?.trim();
  if (token && !/^[!-~]+$/.test(token)) throw new Error('站点访问令牌须使用不含空白的 ASCII 字符。');
  return token ? { 'x-mingyu-ai-token': token } : {};
}
