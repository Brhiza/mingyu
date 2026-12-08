import { waitFor } from './abort';

export const MAX_AGENT_TOOL_CALLS_PER_ROUND = 8;
export const AGENT_TOOL_CALL_LIMIT_FINISH_REASON = 'tool_call_limit';

export function isInterruptedAgentFinishReason(reason: string | null | undefined): boolean {
  return reason != null && reason !== 'stop' && reason !== 'tool_calls';
}

const MAX_AGENT_TOOL_ARGUMENT_LENGTH = 256 * 1024;
const MAX_AGENT_TOOL_IDENTIFIER_LENGTH = 256;
const MAX_AGENT_TOOL_EXTRA_CONTENT_BYTES = 256 * 1024;
const MAX_AGENT_TOOL_EXTRA_CONTENT_DEPTH = 24;
const MAX_COMPLETION_RESPONSE_BYTES = 4 * 1024 * 1024;

export class AiCompletionSizeError extends Error {}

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
  let inThink = false;
  let pending = '';

  function flush(final = false) {
    while (pending) {
      const tag = inThink ? '</think>' : '<think>';
      const emit = inThink ? onReasoning : onContent;
      const tagIndex = pending.indexOf(tag);
      if (tagIndex < 0) {
        // A tag can span adjacent chunks. Retain only its longest possible prefix.
        let keep = final ? 0 : Math.min(pending.length, tag.length - 1);
        while (keep && !tag.startsWith(pending.slice(-keep))) keep--;
        const end = pending.length - keep;
        if (end) emit(pending.slice(0, end));
        pending = pending.slice(end);
        return;
      }
      if (tagIndex) emit(pending.slice(0, tagIndex));
      pending = pending.slice(tagIndex + tag.length);
      inThink = !inThink;
    }
  }

  return {
    push(chunk: string) {
      if (!chunk) return;
      pending += chunk;
      flush();
    },
    end: () => flush(true),
  };
}

export function isJsonObject(value: unknown): value is Record<string, unknown> {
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

const CONNECT_TIMEOUT_MS = 30_000;
const STREAM_IDLE_TIMEOUT_MS = 60_000;
const FINISH_TAIL_MS = 250;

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

export async function decodeCompletion(
  url: string,
  init: RequestInit,
  callbacks: StreamAgentCallbacks,
  callerSignal: AbortSignal | undefined,
  fetcher: typeof fetch,
  agent: boolean,
  connectTimeoutMs = CONNECT_TIMEOUT_MS,
): Promise<StreamAgentTurnResult> {
  const controller = new AbortController();
  const signal = callerSignal ? AbortSignal.any([controller.signal, callerSignal]) : controller.signal;
  const timeout = (message: string) => new DOMException(message, 'TimeoutError');
  let idleTimer = setTimeout(() => controller.abort(timeout('连接模型服务超时。')), connectTimeoutMs);
  let tailTimer: ReturnType<typeof setTimeout> | undefined;
  const tail = timeout('已收到模型终止帧。');
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let content = '', reasoning = '', finishReason: string | undefined;
  let nativeReasoning: string | undefined;
  let streaming: boolean | undefined;
  let buffer = '';
  const dataLines: string[] = [];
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
    const nativeThought = typeof piece?.reasoning_content === 'string' ? piece.reasoning_content : undefined;
    if (nativeThought !== undefined) nativeReasoning = (nativeReasoning ?? '') + nativeThought;
    const thought = nativeThought || (typeof piece?.reasoning === 'string' ? piece.reasoning : '');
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

    const line = (value: string) => {
      if (value.startsWith('data:')) {
        dataLines.push(value.slice(5).replace(/^ /, ''));
      } else if (!value && dataLines.length) {
        const data = dataLines.splice(0).join('\n');
        if (data.trim() === '[DONE]') done = true;
        else consume(data, true);
      }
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
