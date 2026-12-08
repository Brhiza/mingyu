import { readStreamWithLimit } from './lib/limited-stream';
import { waitFor } from './lib/abort';
import { DomainError } from './core/domain-error-base';
import { decodeCompletion, isJsonObject, type AgentApiMessage, type AgentToolDefinition, type StreamAgentCallbacks, type StreamAgentTurnResult } from './lib/ai-completion';
export {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON, MAX_AGENT_TOOL_CALLS_PER_ROUND,
  AiCompletionSizeError, createThinkTagSplitter, isInterruptedAgentFinishReason, sanitizeToolCallExtraContent,
  type AgentApiMessage, type AgentToolCall, type AgentToolDefinition, type StreamAgentCallbacks, type StreamAgentTurnResult,
} from './lib/ai-completion';
export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string; submittedAt?: string };
export type AiConfig = { baseUrl: string; apiKey?: string; builtinToken?: string; model: string };
export const BUILTIN_AI_BASE_URL = 'builtin://site';
export const BUILTIN_CHAT_REQUEST_BYTES = 1024 * 1024;
export const BUILTIN_CHAT_MAX_RAW_MESSAGES = 128;
const BUILTIN_CONNECT_TIMEOUT_MS = 85_000;
const MAX_BUILTIN_MESSAGES = 32;
export class BuiltinChatSizeError extends DomainError {
  constructor(message: string) {
    super('PAYLOAD_TOO_LARGE', message);
    this.name = 'BuiltinChatSizeError';
  }
}

export function fitBuiltinChatMessages(messages: readonly AiMessage[], maxBytes: number): AiMessage[] {
  const encoder = new TextEncoder();
  if (messages.length <= MAX_BUILTIN_MESSAGES && encoder.encode(JSON.stringify(messages)).byteLength <= maxBytes) return [...messages];
  const size = (message: AiMessage) => encoder.encode(JSON.stringify(message)).byteLength + 1;
  let split = 0;
  while (messages[split]?.role === 'system') split++;
  const fixed = messages.slice(0, split);
  let used = 1 + fixed.reduce((total, message) => total + size(message), 0);
  if (fixed.length > MAX_BUILTIN_MESSAGES || used > maxBytes) {
    throw new BuiltinChatSizeError('内置 AI 的固定系统上下文超出消息数量或字节限制。');
  }
  const turnStarts = messages.flatMap((message, index) => message.role === 'user' ? [index] : []);
  if (!turnStarts.length && split < messages.length) turnStarts.push(split);
  let first = messages.length;
  for (let index = turnStarts.length - 1; index >= 0; index--) {
    const start = turnStarts[index];
    const turnSize = messages.slice(start, first).reduce((total, message) => total + size(message), 0);
    if (fixed.length + messages.length - start > MAX_BUILTIN_MESSAGES || used + turnSize > maxBytes) {
      if (first === messages.length) throw new BuiltinChatSizeError('固定系统上下文与最近一轮对话合计超出内置 AI 限制。');
      break;
    }
    used += turnSize;
    first = start;
  }
  return [...fixed, ...messages.slice(first)];
}

function parseBaseUrl(baseUrl: string): URL {
  let url: URL;
  try { url = new URL(baseUrl.trim()); } catch { throw new Error('模型接口地址无效。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('模型接口地址须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  return url;
}

function endpoint(baseUrl: string, path: string) {
  const url = parseBaseUrl(baseUrl);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${path}`;
  return url.toString();
}

export interface AgentProviderOrigin {
  baseUrl: string;
  model: string;
}

export function normalizeAgentProviderOrigin(value: unknown): AgentProviderOrigin | undefined {
  if (!isJsonObject(value)) return;
  const { baseUrl, model } = value;
  if (typeof baseUrl !== 'string' || baseUrl.length > 4096 || typeof model !== 'string' || model.length > 512 || !model.trim()) return;
  try {
    const url = parseBaseUrl(baseUrl);
    const canonicalBaseUrl = url.origin + url.pathname.replace(/\/+$/, '');
    if (canonicalBaseUrl.length <= 4096) return { baseUrl: canonicalBaseUrl, model: model.trim() };
  } catch { /* Invalid or credential-bearing URLs cannot establish provenance. */ }
}

function headers(apiKey?: string, json = true): HeadersInit {
  const token = apiKey?.trim();
  if (token && /\s/.test(token)) throw new Error('模型密钥不能包含空白字符。');
  return { ...(json ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

export function builtinAiTokenHeaders(value?: string): Record<string, string> {
  const token = value?.trim();
  if (token && !/^[!-~]+$/.test(token)) throw new Error('站点访问令牌须使用不含空白的 ASCII 字符。');
  return token ? { 'x-mingyu-ai-token': token } : {};
}

const MODEL_LIST_MAX_BYTES = 2 * 1024 * 1024;
const MODEL_LIST_TIMEOUT_MS = 12_000;

export async function listModels(config: Pick<AiConfig, 'baseUrl' | 'apiKey'>, fetcher: typeof fetch = fetch, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(MODEL_LIST_TIMEOUT_MS);
  const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    requestSignal.throwIfAborted();
    const response = await waitFor(fetcher(endpoint(config.baseUrl, 'models'), {
      headers: headers(config.apiKey, false), credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: requestSignal,
    }), requestSignal);
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(`获取模型失败（HTTP ${response.status}）。`);
    }
    const bytes = response.body
      ? await readStreamWithLimit(response.body, MODEL_LIST_MAX_BYTES, () => new Error('模型列表响应超过 2 MiB，请手动填写模型名称。'), requestSignal)
      : new Uint8Array();
    const result = JSON.parse(new TextDecoder().decode(bytes)) as { data?: unknown };
    if (!Array.isArray(result?.data)) throw new Error('模型列表格式不受支持，请手动填写模型名称。');
    return [...new Set(result.data.flatMap((item: unknown) => item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && item.id ? [item.id] : []))].sort();
  } catch (error) {
    if (deadline.aborted && !signal?.aborted) throw new DOMException('获取模型超时（超过 12 秒）。', 'TimeoutError');
    throw error;
  }
}

function serializeCompletionRequest(body: object): string {
  return JSON.stringify({ ...body, stream: true });
}

function completionRequest(body: object, apiKey?: string, builtin = false, builtinToken?: string): RequestInit {
  return {
    method: 'POST',
    headers: builtin ? { 'content-type': 'application/json', ...builtinAiTokenHeaders(builtinToken) } : headers(apiKey),
    credentials: builtin ? 'same-origin' : 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    body: serializeCompletionRequest(body),
  };
}

/** Browser-to-provider stream; the caller owns credentials and conversation state. */
export async function streamChat(
  config: AiConfig,
  messages: readonly AiMessage[],
  onText: (text: string) => void,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
  onReasoning?: (text: string) => void,
) {
  if (!messages.length || messages.some((message) => !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || !message.content.trim())) throw new Error('对话消息不能为空。');
  const builtin = config.baseUrl.trim() === BUILTIN_AI_BASE_URL;
  if (!builtin && !config.model.trim()) throw new Error('请填写模型名称。');
  const requestUrl = builtin ? '/api/ai/chat' : endpoint(config.baseUrl, 'chat/completions');
  const outbound = messages.map(({ role, content, submittedAt }) => ({
    role,
    content: role === 'user' && submittedAt ? `${content}\n\n【本次发送时间（UTC）】\n${submittedAt}` : content,
  }));
  const body = { messages: outbound, ...(builtin ? {} : { model: config.model.trim() }) };
  if (builtin) {
    const envelopeBytes = new TextEncoder().encode(serializeCompletionRequest({ ...body, messages: [] })).byteLength - 2;
    body.messages = fitBuiltinChatMessages(outbound, BUILTIN_CHAT_REQUEST_BYTES - envelopeBytes);
  }
  const init = completionRequest(body, config.apiKey, builtin, config.builtinToken);
  const { toolCalls: _, reasoning_content: _nativeReasoning, ...result } = await decodeCompletion(
    requestUrl,
    init,
    { onText, onReasoning },
    signal,
    fetcher,
    false,
    builtin ? BUILTIN_CONNECT_TIMEOUT_MS : undefined,
  );
  return result;
}

/** Browser-to-provider OpenAI-compatible agent turn with streaming text and tool_calls. */
export async function streamAgentCompletion(
  config: AiConfig,
  messages: readonly AgentApiMessage[],
  tools: readonly AgentToolDefinition[],
  callbacks: StreamAgentCallbacks = {},
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<StreamAgentTurnResult> {
  if (!messages.length) throw new Error('对话消息不能为空。');
  if (config.baseUrl.trim() === BUILTIN_AI_BASE_URL) {
    throw new Error('站内内置 AI 仅支持盘面与运势解读，多轮工具对话请配置支持工具调用的自定义模型接口。');
  }
  if (!config.model.trim()) throw new Error('请填写模型名称。');
  const init = completionRequest({
    model: config.model.trim(),
    messages,
    ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
  }, config.apiKey);
  return decodeCompletion(endpoint(config.baseUrl, 'chat/completions'), init, callbacks, signal, fetcher, true);
}
