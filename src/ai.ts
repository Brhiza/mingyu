export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string; submittedAt?: string };
export type AiConfig = { baseUrl: string; apiKey?: string; model: string };
export const BUILTIN_AI_BASE_URL = 'builtin://site';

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
  function: {
    name: string;
    arguments: string;
  };
}

export type AgentApiMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: AgentToolCall[] }
  | { role: 'tool'; tool_call_id: string; name?: string; content: string };

export interface StreamAgentCallbacks {
  onText?: (text: string) => void;
  onReasoning?: (text: string) => void;
  onToolCallDelta?: (toolCalls: AgentToolCall[]) => void;
}

export interface StreamAgentTurnResult {
  content: string;
  reasoning?: string;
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

function endpoint(baseUrl: string, path: string) {
  let url: URL;
  try { url = new URL(baseUrl.trim()); } catch { throw new Error('模型接口地址无效。'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('模型接口地址须为不含账号、查询参数或片段的 HTTP(S) 地址。');
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/${path}`;
  return url.toString();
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
  tool_calls?: Array<{ index?: unknown; id?: unknown; type?: unknown; function?: { name?: unknown; arguments?: unknown } }>;
};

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
  let done = false;
  const calls = new Map<number, AgentToolCall>();
  const invalidCallIndexes = new Set<number>();
  const emitReasoning = (text: string) => {
    reasoning += text;
    callbacks.onReasoning?.(text);
  };
  const splitter = createThinkTagSplitter((text) => {
    content += text;
    callbacks.onText?.(text);
  }, emitReasoning);
  const toolCalls = () => [...calls.entries()].sort(([a], [b]) => a - b).map(([index, call]) => ({
    ...call,
    id: invalidCallIndexes.has(index) ? '' : call.id,
    function: { ...call.function },
  }));
  const progress = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(timeout('模型流长时间没有进展，已保留收到的内容。')), STREAM_IDLE_TIMEOUT_MS);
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
    const thought = extractReasoningText(piece);
    if (thought) emitReasoning(thought);
    const text = typeof piece?.content === 'string' ? piece.content : '';
    if (text) splitter.push(text);
    const changes = agent && Array.isArray(piece?.tool_calls) ? piece.tool_calls : [];
    for (const [position, part] of changes.entries()) {
      if (!part || typeof part !== 'object') continue;
      const index = typeof part.index === 'number' ? part.index : streaming ? 0 : position;
      const call = calls.get(index) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
      if (!Number.isSafeInteger(index) || index < 0 || (part.type !== undefined && part.type !== 'function')
        || (part.id !== undefined && (typeof part.id !== 'string' || !part.id || (call.id && call.id !== part.id)))
        || (part.function?.name !== undefined && typeof part.function.name !== 'string')
        || (part.function?.arguments !== undefined && typeof part.function.arguments !== 'string')) invalidCallIndexes.add(index);
      if (typeof part.id === 'string' && part.id) call.id = part.id;
      if (typeof part.function?.name === 'string') call.function.name += part.function.name;
      if (typeof part.function?.arguments === 'string') call.function.arguments += part.function.arguments;
      calls.set(index, call);
    }
    if (changes.length) callbacks.onToolCallDelta?.(toolCalls());
    if (text || thought || changes.length) progress();
    if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
      if (finishReason === undefined || choice.finish_reason === 'content_filter'
        || (finishReason === 'tool_calls' && choice.finish_reason !== 'tool_calls')) {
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
    let streaming = contentType === 'text/event-stream' ? true : contentType?.includes('json') ? false : undefined;
    let buffer = '';
    let dataLines: string[] = [];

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
      while (!done) {
        const match = /\r\n|\r|\n/.exec(buffer);
        if (!match || (!final && match[0] === '\r' && match.index === buffer.length - 1)) break;
        line(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
      }
      if (final && !done) {
        if (buffer) line(buffer);
        event();
      }
    };

    try {
      while (!done) {
        const chunk = await waitFor(reader.read(), signal);
        if (chunk.done) {
          buffer += decoder.decode();
          drain(true);
          break;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
        if (streaming === false) progress();
        drain(false);
      }
    } catch (error) {
      if (error !== tail || callerSignal?.aborted) throw error;
    }
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(tailTimer);
    if (reader) {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    splitter.end();
  }
  if (!done && !finishReason) throw new Error('模型流提前中断，已保留收到的内容。');
  const completedCalls = toolCalls();
  if (!content && !completedCalls.length && finishReason !== 'length' && finishReason !== 'content_filter' && !(agent && finishReason === 'tool_calls')) {
    throw new Error(agent ? '模型未返回文本或工具调用。' : '模型未返回文本内容。');
  }
  return { content, ...(reasoning ? { reasoning } : {}), toolCalls: completedCalls, finishReason: finishReason ?? (completedCalls.length ? 'missing_finish_reason' : 'stop') };
}

function completionRequest(body: object, apiKey?: string, builtin = false): RequestInit {
  return {
    method: 'POST',
    headers: headers(builtin ? undefined : apiKey),
    credentials: builtin ? 'same-origin' : 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    body: JSON.stringify({ ...body, stream: true }),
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
  const init = completionRequest({
    ...(builtin ? {} : { model: config.model.trim() }),
    messages: messages.map(({ role, content, submittedAt }) => ({
      role,
      content: role === 'user' && submittedAt ? `${content}\n\n【本次发送时间（UTC）】\n${submittedAt}` : content,
    })),
  }, config.apiKey, builtin);
  const { toolCalls: _, ...result } = await decodeCompletion(requestUrl, init, { onText, onReasoning }, signal, fetcher, false);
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
  if (!config.model.trim()) throw new Error('请填写模型名称。');
  if (!messages.length) throw new Error('对话消息不能为空。');
  const init = completionRequest({
    model: config.model.trim(),
    messages,
    ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
  }, config.apiKey);
  return decodeCompletion(endpoint(config.baseUrl, 'chat/completions'), init, callbacks, signal, fetcher, true);
}
