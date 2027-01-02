import { waitFor } from './abort';
import { createSseEventDecoder } from './sse-framing';
import type { ToolCallAccumulator } from './ai-completion-tools';
import {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON,
  MAX_AGENT_TOOL_CALLS_PER_ROUND,
  isJsonObject,
  sanitizeToolCallExtraContent,
  type AgentToolCall,
  type CompletionPiece,
} from './ai-completion-tool-data';

export {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON,
  MAX_AGENT_TOOL_CALLS_PER_ROUND,
  isJsonObject,
  sanitizeToolCallExtraContent,
  type AgentToolCall,
};

export function isInterruptedAgentFinishReason(reason: string | null | undefined): boolean {
  return reason != null && reason !== 'stop' && reason !== 'tool_calls';
}

const MAX_COMPLETION_RESPONSE_BYTES = 4 * 1024 * 1024;
const CONNECT_TIMEOUT_MS = 30_000;
const STREAM_IDLE_TIMEOUT_MS = 60_000;
const FINISH_TAIL_MS = 250;

export class AiCompletionSizeError extends Error {}

export interface AgentToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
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
  let done = false;
  let failed = false;
  let responseBytes = 0;
  let accumulator: ToolCallAccumulator | undefined;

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

  const progress = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(timeout('模型流长时间没有进展，已保留收到的内容。')), STREAM_IDLE_TIMEOUT_MS);
  };
  const rejectToolBatch = (reason: string) => {
    // Discard the round before exposing a partial batch for execution.
    accumulator?.clear();
    finishReason = reason;
    done = true;
  };
  const consume = (raw: string, isStreaming: boolean) => {
    let parsed: { choices?: Array<{ delta?: CompletionPiece; message?: CompletionPiece; finish_reason?: unknown }>; error?: { message?: unknown } | string };
    try { parsed = JSON.parse(raw); }
    catch { throw new Error('模型返回了无法解析的完成响应数据。'); }
    if (!parsed || typeof parsed !== 'object' || parsed.error) {
      const errorMsg = typeof parsed?.error === 'string'
        ? parsed.error
        : typeof parsed?.error?.message === 'string'
          ? parsed.error.message
          : '';
      const detail = errorMsg ? `：${errorMsg.slice(0, 160)}` : '';
      throw new Error(`模型返回错误${detail}。`);
    }
    const choice = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
    const piece = isStreaming ? choice?.delta : choice?.message;
    const nativeThought = typeof piece?.reasoning_content === 'string' ? piece.reasoning_content : undefined;
    if (nativeThought !== undefined) nativeReasoning = (nativeReasoning ?? '') + nativeThought;
    const thought = nativeThought || (typeof piece?.reasoning === 'string' ? piece.reasoning : '');
    if (thought) emitReasoning(thought);
    const text = typeof piece?.content === 'string' ? piece.content : '';
    if (text) splitter.push(text);

    const toolStep = accumulator?.consume(piece?.tool_calls, isStreaming);
    if (toolStep?.rejectedReason) {
      rejectToolBatch(toolStep.rejectedReason);
      return;
    }
    callerSignal?.throwIfAborted();
    if (toolStep?.changed && accumulator && accumulator.size() <= MAX_AGENT_TOOL_CALLS_PER_ROUND) {
      callbacks.onToolCallDelta?.(accumulator.snapshot());
    }
    if ((text || thought || toolStep?.changed) && tailTimer === undefined) progress();
    if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
      if (finishReason === undefined || choice.finish_reason === 'content_filter'
        || (finishReason === 'tool_calls' && choice.finish_reason !== 'tool_calls')
        || (agent && finishReason === 'stop' && isInterruptedAgentFinishReason(choice.finish_reason))) {
        finishReason = choice.finish_reason;
      }
      if (isStreaming && tailTimer === undefined) {
        clearTimeout(idleTimer);
        tailTimer = setTimeout(() => controller.abort(tail), FINISH_TAIL_MS);
      }
    }
  };

  const sse = createSseEventDecoder((event) => {
    callerSignal?.throwIfAborted();
    if (event.type === 'done') done = true;
    else consume(event.data, true);
    return done;
  });

  try {
    signal.throwIfAborted();
    let accepted = false;
    const responsePromise = fetcher(url, { ...init, signal });
    void responsePromise.then((late) => {
      if (!accepted && signal.aborted) void late?.body?.cancel?.().catch?.(() => undefined);
    }, () => undefined);
    const response = await waitFor(responsePromise, signal);
    accepted = true;
    progress();
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(`模型请求失败（HTTP ${response.status}）。`);
    }
    if (!response.body) throw new Error('模型服务未返回内容。');
    reader = response.body.getReader();
    if (agent) {
      const { createToolCallAccumulator } = await waitFor(import('./ai-completion-tools'), signal);
      accumulator = createToolCallAccumulator(true);
    }
    const decoder = new TextDecoder();
    const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    streaming = contentType === 'text/event-stream' ? true : contentType?.includes('json') ? false : undefined;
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
      sse.push(buffer);
      buffer = '';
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
  } catch (error) {
    failed = true;
    callerSignal?.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(tailTimer);
    if (reader) {
      void reader.cancel().catch(() => undefined);
      try { reader.releaseLock(); } catch {}
    }
    if (!failed && !callerSignal?.aborted) splitter.end();
  }
  callerSignal?.throwIfAborted();
  if (accumulator && accumulator.size() > MAX_AGENT_TOOL_CALLS_PER_ROUND) rejectToolBatch(AGENT_TOOL_CALL_LIMIT_FINISH_REASON);
  const completedCalls = accumulator?.snapshot() ?? [];
  if (!done && !finishReason && (!agent || buffer.trim() || sse.hasPendingData() || (!content && !reasoning && !completedCalls.length))) {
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
