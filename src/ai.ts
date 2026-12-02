export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string; submittedAt?: string };
export type AiConfig = { baseUrl: string; apiKey?: string; model: string };
export const BUILTIN_AI_BASE_URL = 'builtin://site';
export const BUILTIN_CHAT_REQUEST_BYTES = 1024 * 1024;
export const BUILTIN_CHAT_MAX_RAW_MESSAGES = 128;
export const MAX_AGENT_TOOL_CALLS_PER_ROUND = 8;
export const AGENT_TOOL_CALL_LIMIT_FINISH_REASON = 'tool_call_limit';

export function isInterruptedAgentFinishReason(reason: string | null | undefined): boolean {
  return reason != null && reason !== 'stop' && reason !== 'tool_calls';
}

const MAX_BUILTIN_MESSAGES = 32;
const MAX_AGENT_TOOL_ARGUMENT_LENGTH = 256 * 1024;
const MAX_AGENT_TOOL_IDENTIFIER_LENGTH = 256;
const MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES = 256 * 1024;
const MAX_AGENT_TOOL_EXTRA_CONTENT_DEPTH = 24;
const MAX_COMPLETION_RESPONSE_BYTES = 4 * 1024 * 1024;

export class BuiltinChatSizeError extends Error {}
export class AiCompletionSizeError extends Error {}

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

export interface AgentToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface AgentToolCall {
  id: string;
  type: 'function';
  extra_content?: Record<string, unknown>;
  function: {
    name: string;
    arguments: string;
  };
}

export type AgentApiMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; reasoning_content?: string; tool_calls?: AgentToolCall[] }
  | { role: 'tool'; tool_call_id: string; name?: string; content: string };

export interface StreamAgentCallbacks {
  onText?: (text: string) => void;
  onReasoning?: (text: string) => void;
  onToolCallDelta?: (toolCalls: AgentToolCall[]) => void;
}

export interface StreamAgentTurnResult {
  content: string;
  reasoning?: string;
  reasoning_content?: string;
  toolCalls: AgentToolCall[];
  finishReason: string;
}

/**
 * 状态机：从流式文本中无损分离内嵌的 `<think>...</think>` 思考段，
 * 避免半截标签闪烁并统一转发给 onReasoning。
 */
export function createThinkTagSplitter(
  onContent: (text: string) => void,
  onReasoning: (text: string) => void,
) {
  const OPEN = '<think>';
  const CLOSE = '</think>';
  let inThink = false;
  let pending = '';

  const flushSafe = (isFinal: boolean) => {
    while (pending.length > 0) {
      const target = inThink ? CLOSE : OPEN;
      const idx = pending.indexOf(target);
      if (idx !== -1) {
        const before = pending.slice(0, idx);
        if (before) (inThink ? onReasoning : onContent)(before);
        pending = pending.slice(idx + target.length);
        inThink = !inThink;
        continue;
      }
      if (!isFinal) {
        // 保留可能是标签前缀的末尾字符，待下一个分片确认
        let keep = 0;
        const maxCheck = Math.min(pending.length, target.length - 1);
        for (let len = maxCheck; len >= 1; len--) {
          if (target.startsWith(pending.slice(pending.length - len))) {
            keep = len;
            break;
          }
        }
        const safe = pending.slice(0, pending.length - keep);
        if (safe) (inThink ? onReasoning : onContent)(safe);
        pending = pending.slice(pending.length - keep);
        break;
      }
      (inThink ? onReasoning : onContent)(pending);
      pending = '';
    }
  };

  return {
    push(chunk: string) {
      if (!chunk) return;
      pending += chunk;
      flushSafe(false);
    },
    end() {
      flushSafe(true);
    },
  };
}

function extractReasoningText(obj: Record<string, unknown> | undefined): string {
  if (!obj) return '';
  if (typeof obj.reasoning_content === 'string' && obj.reasoning_content) return obj.reasoning_content;
  if (typeof obj.reasoning === 'string' && obj.reasoning) return obj.reasoning;
  return '';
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

function isJsonObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function sanitizeToolCallExtraContent(value: unknown): Record<string, unknown> | undefined {
  if (!isJsonObject(value)) return;
  const invalid = Symbol();
  let budget = MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES;
  function copyJsonValue(entry: unknown, depth: number): unknown {
    if (--budget < 0 || depth > MAX_AGENT_TOOL_EXTRA_CONTENT_DEPTH) return invalid;
    if (typeof entry === 'string') return (budget -= entry.length) >= 0 ? entry : invalid;
    if (typeof entry === 'number') return Number.isFinite(entry) ? entry : invalid;
    if (entry === null || typeof entry === 'boolean') return entry;
    if (Array.isArray(entry)) {
      const items: unknown[] = [];
      for (const item of entry) {
        const copy = copyJsonValue(item, depth + 1);
        if (copy === invalid) return invalid;
        items.push(copy);
      }
      return items;
    }
    if (!isJsonObject(entry)) return invalid;
    const entries: [string, unknown][] = [];
    for (const [key, item] of Object.entries(entry)) {
      if ((budget -= key.length) < 0) return invalid;
      const copy = copyJsonValue(item, depth + 1);
      if (copy === invalid) return invalid;
      entries.push([key, copy]);
    }
    return Object.fromEntries(entries);
  }
  // Drop the entire field when invalid. Truncation could corrupt an opaque signature.
  const copy = copyJsonValue(value, 0);
  if (isJsonObject(copy) && new TextEncoder().encode(JSON.stringify(copy)).byteLength <= MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES) return copy;
}

function mergeToolCallExtraContent(previous: Record<string, unknown>, delta: Record<string, unknown>): Record<string, unknown> {
  return {
    ...previous,
    ...Object.fromEntries(Object.entries(delta).map(([key, value]) => {
      const existing = Object.hasOwn(previous, key) ? previous[key] : undefined;
      return [key, isJsonObject(existing) && isJsonObject(value) ? mergeToolCallExtraContent(existing, value) : value];
    })),
  };
}

function headers(apiKey?: string, json = true): HeadersInit {
  const token = apiKey?.trim();
  if (token && /\s/.test(token)) throw new Error('模型密钥不能包含空白字符。');
  return { ...(json ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

export async function listModels(config: Pick<AiConfig, 'baseUrl' | 'apiKey'>, fetcher: typeof fetch = fetch, signal?: AbortSignal) {
  const response = await fetcher(endpoint(config.baseUrl, 'models'), { headers: headers(config.apiKey, false), credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal });
  if (!response.ok) throw new Error(`获取模型失败（HTTP ${response.status}）。`);
  const result = await response.json() as { data?: unknown };
  if (!Array.isArray(result?.data)) throw new Error('模型列表格式不受支持，请手动填写模型名称。');
  return [...new Set(result.data.flatMap((item: unknown) => item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' && item.id ? [item.id] : []))].sort();
}

const CONNECT_TIMEOUT_MS = 30_000;
const STREAM_IDLE_TIMEOUT_MS = 60_000;
const FINISH_TAIL_MS = 250;

function waitFor<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

type CompletionPiece = Record<string, unknown> & {
  content?: unknown;
  tool_calls?: Array<{
    index?: unknown; id?: unknown; type?: unknown; extra_content?: unknown;
    function?: { name?: unknown; arguments?: unknown };
  }>;
};

type ToolCallFragment = {
  sequence: number;
  id: string;
  name: string;
  args: string;
  extra: Record<string, unknown> | undefined;
  invalid: boolean;
};

type ToolCallSlot = {
  call: AgentToolCall;
  fragments: ToolCallFragment[];
  invalid: boolean;
};

function createToolCallSlot(): ToolCallSlot {
  return { call: { id: '', type: 'function', function: { name: '', arguments: '' } }, fragments: [], invalid: false };
}

function appendToolCallFragment(slot: ToolCallSlot, fragment: ToolCallFragment) {
  const { call } = slot;
  const { id, name, args, extra, invalid } = fragment;
  slot.invalid ||= invalid || (id !== '' && call.id !== '' && call.id !== id);
  if (id) call.id = id;
  call.function.name += name;
  call.function.arguments += args;
  if (extra) {
    const merged = call.extra_content ? sanitizeToolCallExtraContent(mergeToolCallExtraContent(call.extra_content, extra)) : extra;
    if (merged) call.extra_content = merged;
  }
  slot.fragments.push(fragment);
}

async function decodeCompletion(
  url: string,
  init: RequestInit,
  callbacks: StreamAgentCallbacks,
  callerSignal: AbortSignal | undefined,
  fetcher: typeof fetch,
  agent: boolean,
): Promise<StreamAgentTurnResult> {
  const controller = new AbortController();
  const signal = callerSignal ? AbortSignal.any([controller.signal, callerSignal]) : controller.signal;
  const timeout = (message: string) => new DOMException(message, 'TimeoutError');
  let idleTimer = setTimeout(() => controller.abort(timeout('连接模型服务超时。')), CONNECT_TIMEOUT_MS);
  let tailTimer: ReturnType<typeof setTimeout> | undefined;
  const tail = timeout('已收到模型终止帧。');
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let content = '', reasoning = '', finishReason: string | undefined;
  let nativeReasoning: string | undefined;
  let streaming: boolean | undefined;
  let buffer = '';
  let dataLines: string[] = [];
  let done = false;
  let responseBytes = 0;
  let argumentLength = 0;
  let fragmentSequence = 0;
  let preserveArrivalOrder = false;
  const calls = new Map<number | string, ToolCallSlot>();
  const emitReasoning = (text: string) => {
    callerSignal?.throwIfAborted();
    reasoning += text;
    callbacks.onReasoning?.(text);
  };
  const splitter = createThinkTagSplitter((text) => {
    callerSignal?.throwIfAborted();
    content += text;
    callbacks.onText?.(text);
  }, emitReasoning);
  const toolCalls = () => [...calls.entries()].sort(([a, first], [b, second]) => {
    // A late index identifies a slot without changing its position in a mixed batch.
    if (!preserveArrivalOrder && typeof a === 'number' && typeof b === 'number') return a - b;
    return first.fragments[0].sequence - second.fragments[0].sequence;
  }).map(([, { call, invalid }]) => ({
    ...call,
    id: invalid ? '' : call.id,
    function: { ...call.function },
    ...(call.extra_content && { extra_content: structuredClone(call.extra_content) }),
  }));
  const progress = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(timeout('模型流长时间没有进展，已保留收到的内容。')), STREAM_IDLE_TIMEOUT_MS);
  };
  const rejectToolBatch = (reason: string) => {
    // Discard the round before exposing a partial batch for execution.
    calls.clear();
    finishReason = reason;
    done = true;
  };
  const consume = (raw: string, streaming: boolean) => {
    let parsed: { choices?: Array<{ delta?: CompletionPiece; message?: CompletionPiece; finish_reason?: unknown }>; error?: { message?: unknown } };
    try { parsed = JSON.parse(raw); }
    catch { throw new Error('模型返回了无法解析的完成响应数据。'); }
    if (!parsed || typeof parsed !== 'object' || parsed.error) {
      const detail = typeof parsed?.error?.message === 'string' ? `：${parsed.error.message.slice(0, 160)}` : '';
      throw new Error(`模型返回错误${detail}。`);
    }
    const choice = parsed.choices?.[0];
    const piece = streaming ? choice?.delta : choice?.message;
    const changes = agent && Array.isArray(piece?.tool_calls) ? piece.tool_calls : [];
    if (changes.length > MAX_AGENT_TOOL_CALLS_PER_ROUND) {
      rejectToolBatch(AGENT_TOOL_CALL_LIMIT_FINISH_REASON);
      return;
    }
    if (typeof piece?.reasoning_content === 'string') nativeReasoning = (nativeReasoning ?? '') + piece.reasoning_content;
    const thought = extractReasoningText(piece);
    if (thought) emitReasoning(thought);
    const text = typeof piece?.content === 'string' ? piece.content : '';
    if (text) splitter.push(text);
    const isOmitted = (value: unknown) => value === undefined || (streaming && value === null);
    for (const [position, part] of changes.entries()) {
      if (!part || typeof part !== 'object' || Array.isArray(part)) {
        rejectToolBatch('tool_calls');
        return;
      }
      let slot: number | string;
      const id = typeof part.id === 'string' ? part.id : '';
      if (part.index !== undefined) {
        slot = typeof part.index === 'number' ? part.index : NaN;
      } else if (!streaming) {
        slot = position;
      } else if (id) {
        slot = [...calls].find(([, entry]) => entry.call.id === id)?.[0] ?? id;
      } else {
        const indexlessSlots = [...calls.keys()].filter((key) => typeof key === 'string');
        if (indexlessSlots.length !== 1) {
          rejectToolBatch('tool_calls');
          return;
        }
        slot = indexlessSlots[0];
      }
      const existing = calls.get(slot);
      // An index with an assigned ID already identifies a call. Conflicting IDs fail validation below.
      const indexless = streaming && typeof slot === 'number' && Number.isSafeInteger(slot) && slot >= 0 && id && !existing?.call.id
        ? calls.get(id)
        : undefined;
      const rawName = part.function?.name;
      const name = typeof rawName === 'string' ? rawName : '';
      const args = typeof part.function?.arguments === 'string' ? part.function.arguments : '';
      const nameLength = (existing?.call.function.name.length ?? 0) + (indexless?.call.function.name.length ?? 0) + name.length;
      if (argumentLength + args.length > MAX_AGENT_TOOL_ARGUMENT_LENGTH
        || nameLength > MAX_AGENT_TOOL_IDENTIFIER_LENGTH
        || id.length > MAX_AGENT_TOOL_IDENTIFIER_LENGTH) {
        rejectToolBatch(AGENT_TOOL_CALL_LIMIT_FINISH_REASON);
        return;
      }
      let entry = existing ?? indexless ?? createToolCallSlot();
      if (indexless) {
        calls.delete(id);
        if (existing) {
          // Both slots can have received intervening fragments before the ID tied them together.
          entry = createToolCallSlot();
          const fragments = [...existing.fragments, ...indexless.fragments].sort((a, b) => a.sequence - b.sequence);
          for (const fragment of fragments) appendToolCallFragment(entry, fragment);
        }
      }
      const idOmitted = isOmitted(part.id) || (typeof slot === 'string' && part.id === '');
      appendToolCallFragment(entry, {
        sequence: fragmentSequence++,
        id,
        name,
        args,
        extra: sanitizeToolCallExtraContent(part.extra_content),
        invalid: (typeof slot === 'number' && (!Number.isSafeInteger(slot) || slot < 0))
          || (!isOmitted(part.type) && part.type !== 'function')
          || (!idOmitted && !id)
          || (!isOmitted(rawName) && typeof rawName !== 'string')
          || (part.function?.arguments !== undefined && typeof part.function.arguments !== 'string'),
      });
      argumentLength += args.length;
      calls.set(slot, entry);
      if (typeof slot === 'string') preserveArrivalOrder = true;
      if (calls.size > MAX_AGENT_TOOL_CALLS_PER_ROUND) {
        // An anonymous index can still merge with a call that arrived by ID alone.
        let indexedCount = 0;
        let identifiedCount = 0;
        for (const [key, { call }] of calls) {
          if (typeof key === 'number') indexedCount++;
          if (call.id) identifiedCount++;
        }
        if (indexedCount > MAX_AGENT_TOOL_CALLS_PER_ROUND || identifiedCount > MAX_AGENT_TOOL_CALLS_PER_ROUND) {
          rejectToolBatch(AGENT_TOOL_CALL_LIMIT_FINISH_REASON);
          return;
        }
      }
    }
    callerSignal?.throwIfAborted();
    if (changes.length && calls.size <= MAX_AGENT_TOOL_CALLS_PER_ROUND) callbacks.onToolCallDelta?.(toolCalls());
    if (text || thought || changes.length) progress();
    if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
      if (finishReason === undefined || choice.finish_reason === 'content_filter'
        || (finishReason === 'tool_calls' && choice.finish_reason !== 'tool_calls')
        || (agent && finishReason === 'stop' && isInterruptedAgentFinishReason(choice.finish_reason))) {
        finishReason = choice.finish_reason;
      }
      if (streaming && tailTimer === undefined) {
        clearTimeout(idleTimer);
        tailTimer = setTimeout(() => controller.abort(tail), FINISH_TAIL_MS);
      }
    }
  };

  try {
    signal.throwIfAborted();
    const response = await waitFor(fetcher(url, { ...init, signal }), signal);
    progress();
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(`模型请求失败（HTTP ${response.status}）。`);
    }
    if (!response.body) throw new Error('模型服务未返回内容。');
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    streaming = contentType === 'text/event-stream' ? true : contentType?.includes('json') ? false : undefined;
    let skipLeadingLf = false;

    const event = () => {
      if (!dataLines.length) return;
      const data = dataLines.join('\n');
      dataLines = [];
      if (data.trim() === '[DONE]') done = true;
      else consume(data, true);
    };
    const line = (value: string) => {
      if (!value) event();
      else if (value.startsWith('data:')) dataLines.push(value.slice(5).replace(/^ /, ''));
    };
    const drain = (final: boolean) => {
      if (streaming === undefined) {
        const prefix = buffer.trimStart();
        if (!final && !/^(?:[{\[]|:)|[\r\n]/.test(prefix)) return;
        streaming = !/^[{\[]/.test(prefix);
      }
      if (!streaming) {
        if (final) { consume(buffer, false); done = true; }
        return;
      }
      if (skipLeadingLf && buffer) {
        if (buffer.startsWith('\n')) buffer = buffer.slice(1);
        skipLeadingLf = false;
      }
      while (!done) {
        const match = /\r\n|\r|\n/.exec(buffer);
        if (!match) break;
        line(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
        skipLeadingLf = match[0] === '\r' && !buffer;
      }
    };

    while (!done) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await waitFor(reader.read(), signal);
      } catch (error) {
        callerSignal?.throwIfAborted();
        if (error !== tail && finishReason !== 'stop' && finishReason !== 'tool_calls') throw error;
        break;
      }
      callerSignal?.throwIfAborted();
      if (chunk.done) {
        buffer += decoder.decode();
        drain(true);
        break;
      }
      responseBytes += chunk.value.byteLength;
      if (responseBytes > MAX_COMPLETION_RESPONSE_BYTES) {
        throw new AiCompletionSizeError('模型完成响应超过 4 MiB 大小限制。');
      }
      buffer += decoder.decode(chunk.value, { stream: true });
      if (streaming === false) progress();
      drain(false);
    }
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(tailTimer);
    if (reader) {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (!callerSignal?.aborted) splitter.end();
  }
  callerSignal?.throwIfAborted();
  if (calls.size > MAX_AGENT_TOOL_CALLS_PER_ROUND) rejectToolBatch(AGENT_TOOL_CALL_LIMIT_FINISH_REASON);
  const completedCalls = toolCalls();
  if (!done && !finishReason && (!agent || buffer.trim() || dataLines.length || (!content && !reasoning && !completedCalls.length))) {
    throw new Error('模型流提前中断，已保留收到的内容。');
  }
  // The finish reason records the model outcome independently of the stream terminator.
  if (streaming && (done || agent)) finishReason ??= 'missing_finish_reason';
  // Gemini SSE can end with "stop" after sending a complete tool batch.
  if (agent && finishReason === 'stop' && completedCalls.length && streaming) finishReason = 'tool_calls';
  const agentTerminal = agent && finishReason !== undefined;
  if (!content && !completedCalls.length && finishReason !== 'length' && finishReason !== 'content_filter' && !agentTerminal) {
    throw new Error(agent ? '模型未返回文本或工具调用。' : '模型未返回文本内容。');
  }
  return {
    content,
    ...(reasoning ? { reasoning } : {}),
    ...(nativeReasoning !== undefined ? { reasoning_content: nativeReasoning } : {}),
    toolCalls: completedCalls,
    finishReason: finishReason ?? (completedCalls.length ? 'missing_finish_reason' : 'stop'),
  };
}

function serializeCompletionRequest(body: object): string {
  return JSON.stringify({ ...body, stream: true });
}

function completionRequest(body: object, apiKey?: string, builtin = false): RequestInit {
  return {
    method: 'POST',
    headers: headers(builtin ? undefined : apiKey),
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
  const init = completionRequest(body, config.apiKey, builtin);
  const { toolCalls: _, reasoning_content: _nativeReasoning, ...result } = await decodeCompletion(requestUrl, init, { onText, onReasoning }, signal, fetcher, false);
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
