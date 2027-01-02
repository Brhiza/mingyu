import { BUILTIN_CHAT_MAX_RAW_MESSAGES, BUILTIN_CHAT_REQUEST_BYTES, BuiltinChatSizeError, fitBuiltinChatMessages, type AiMessage } from '../ai';
import { DomainError } from '../core/domain-error-base';
import { readStreamWithLimit } from '../lib/limited-stream';
import {
  builtinAiAvailability,
  builtinMaxTokens,
  builtinTemperature,
  hasValidJsonCompletion,
  isBuiltinAiConfigured,
  isRetryableUpstreamStatus,
  mergeLeadingSystemMessages,
  parseHttpOrigin,
  resolveBuiltinModels,
  resolveBuiltinStreamMode,
  type BuiltinAiEnvironment,
} from './builtin-ai-policy';
import { MAX_AI_STREAM_BYTES, proxyEventStream } from './builtin-ai-stream';

export { isBuiltinAiConfigured, parseHttpOrigin, type BuiltinAiEnvironment };

const TOTAL_AI_DEADLINE_MS = 90_000;
const PRIMARY_ATTEMPT_TIMEOUT_MS = 40_000;
const PRIMARY_NONSTREAM_TIMEOUT_MS = 28_000;

export async function handleBuiltinAi(
  request: Request,
  env: BuiltinAiEnvironment,
  tokenValidated: boolean,
  statusOnly: boolean,
  { json, error: respondError, readBody }: {
    json: (data: unknown, status: number, headers?: HeadersInit) => Response;
    error: (error: unknown) => Response;
    readBody: (request: Request) => Promise<unknown>;
  },
): Promise<Response> {
  if (statusOnly) {
    const { configured, error } = builtinAiAvailability(request, env, tokenValidated);
    const [, ...fallbackModels] = resolveBuiltinModels(env);
    return json({
      builtinEnabled: configured,
      configured,
      available: !error,
      ...(configured && tokenValidated ? { tokenRequired: true } : {}),
      ...(error ? { reason: error.message } : {}),
      ...(!error && configured && env.AI_MODEL?.trim() ? { model: env.AI_MODEL.trim() } : {}),
      ...(!error && configured && fallbackModels.length > 0 ? { fallbackModel: fallbackModels[0] } : {}),
    }, 200, { vary: 'Origin, Sec-Fetch-Site' });
  }
  const { error, upstreamUrl } = builtinAiAvailability(request, env, tokenValidated);
  if (error) return respondError(error);
  if (request.signal.aborted) {
    void request.body?.cancel().catch(() => undefined);
    return respondError(new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。'));
  }
  try {
    const body = (await readBody(request)) as { messages?: unknown; max_tokens?: unknown };
    const rawMessages = body?.messages;
    if (!Array.isArray(rawMessages)) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '对话消息不能为空。');
    }
    if (rawMessages.length > BUILTIN_CHAT_MAX_RAW_MESSAGES) {
      throw new BuiltinChatSizeError(`内置 AI 单次请求最多接收 ${BUILTIN_CHAT_MAX_RAW_MESSAGES} 条对话消息。`);
    }
    const messages: AiMessage[] = [];
    let seenNonSystem = false;
    for (let i = 0; i < rawMessages.length; i++) {
      const m = rawMessages[i];
      if (!m || typeof m !== 'object') continue;
      const { role, content } = m as { role?: unknown; content?: unknown };
      if (typeof role !== 'string' || !['system', 'user', 'assistant'].includes(role) || typeof content !== 'string' || !content.trim()) {
        continue;
      }
      if (role === 'system') {
        if (seenNonSystem) {
          return respondError(new DomainError('INPUT_VALIDATION_ERROR', 'system 消息只能放在对话开头。', { path: `messages.${i}.role` }));
        }
      } else {
        seenNonSystem = true;
      }
      messages.push({ role: role as AiMessage['role'], content });
    }
    if (messages.length === 0) {
      return respondError(new DomainError('INPUT_VALIDATION_ERROR', '对话消息不能为空。'));
    }
    const maxTokens = builtinMaxTokens(body.max_tokens, env.AI_MAX_TOKENS);
    const candidates = resolveBuiltinModels(env);
    const streamMode = resolveBuiltinStreamMode(env.AI_STREAM_MODE);
    // Validate AI_TEMPERATURE up front so invalid configuration returns 500 immediately.
    builtinTemperature(env.AI_TEMPERATURE, candidates[0]);
    const systemPrefix = env.AI_SYSTEM_PROMPT?.trim();
    const outboundMessages = fitBuiltinChatMessages(
      mergeLeadingSystemMessages(systemPrefix ? [{ role: 'system', content: systemPrefix }, ...messages] : messages),
      BUILTIN_CHAT_REQUEST_BYTES,
    );

    const deadlineAt = Date.now() + TOTAL_AI_DEADLINE_MS;
    const deadline = AbortSignal.timeout(TOTAL_AI_DEADLINE_MS);
    const overallSignal = AbortSignal.any([request.signal, deadline]);
    let lastError: DomainError | undefined;

    for (let index = 0; index < candidates.length; index++) {
      if (request.signal.aborted) {
        return respondError(new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。'));
      }
      const remainingMs = deadlineAt - Date.now();
      if (deadline.aborted || remainingMs <= 0) break;

      const candidateModel = candidates[index];
      const hasNext = index < candidates.length - 1;
      const useStream = streamMode === 'stream' || (streamMode === 'fallback-stream' && !hasNext);
      const attemptTimeoutMs = useStream ? PRIMARY_ATTEMPT_TIMEOUT_MS : PRIMARY_NONSTREAM_TIMEOUT_MS;
      const temperature = builtinTemperature(env.AI_TEMPERATURE, candidateModel);
      const attemptController = hasNext ? new AbortController() : undefined;
      const attemptTimer = attemptController
        ? setTimeout(
            () => attemptController.abort(new DOMException('attempt timed out', 'TimeoutError')),
            Math.min(remainingMs, attemptTimeoutMs),
          )
        : undefined;
      const attemptSignal = attemptController
        ? AbortSignal.any([overallSignal, attemptController.signal])
        : overallSignal;

      try {
        let upstream: Response;
        try {
          upstream = await fetch(upstreamUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${env.AI_API_KEY!.trim()}`,
            },
            body: JSON.stringify({
              model: candidateModel,
              messages: outboundMessages,
              stream: useStream,
              max_tokens: maxTokens,
              ...(temperature !== undefined ? { temperature } : {}),
            }),
            redirect: 'manual',
            signal: attemptSignal,
          });
          if (useStream && attemptTimer !== undefined) {
            // Clear the pre-header attempt timer once fetch settles so healthy SSE streams are not killed mid-stream.
            clearTimeout(attemptTimer);
          }
          const contentType = upstream.headers.get('content-type');
          const mime = contentType?.split(';')[0].trim().toLowerCase();
          if (useStream) {
            if (upstream.ok && upstream.body && mime === 'text/event-stream') {
              return new Response(proxyEventStream(upstream.body, overallSignal), {
                headers: { 'content-type': 'text/event-stream; charset=utf-8' },
              });
            }
            void upstream.body?.cancel().catch(() => undefined);
            lastError = upstream.ok
              ? new DomainError('UPSTREAM_ERROR', '内置 AI 上游未返回有效的 SSE 流。')
              : new DomainError('UPSTREAM_ERROR', `内置 AI 上游请求失败（HTTP ${upstream.status}）。`);
          } else {
            if (upstream.ok && upstream.body && mime?.includes('json')) {
              const bytes = await readStreamWithLimit(
                upstream.body,
                MAX_AI_STREAM_BYTES,
                () => new DomainError('UPSTREAM_ERROR', '内置 AI 上游响应超过 2 MiB 限制。'),
                attemptSignal,
              );
              let parsed: unknown;
              try {
                parsed = JSON.parse(new TextDecoder().decode(bytes));
              } catch {
                parsed = undefined;
              }
              if (hasValidJsonCompletion(parsed)) {
                return json(parsed, 200);
              }
            } else {
              void upstream.body?.cancel().catch(() => undefined);
            }
            lastError = upstream.ok
              ? new DomainError('UPSTREAM_ERROR', '内置 AI 上游未返回有效的完成响应。')
              : new DomainError('UPSTREAM_ERROR', `内置 AI 上游请求失败（HTTP ${upstream.status}）。`);
          }
        } finally {
          if (attemptTimer !== undefined) clearTimeout(attemptTimer);
        }
        if (!hasNext || request.signal.aborted || deadline.aborted || (!upstream.ok && !isRetryableUpstreamStatus(upstream.status))) {
          return respondError(lastError);
        }
      } catch (err) {
        if (request.signal.aborted) {
          return respondError(new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。'));
        }
        if (deadline.aborted) {
          return respondError(new DomainError('UPSTREAM_TIMEOUT', '内置 AI 上游请求超时。'));
        }
        if (err instanceof DomainError) {
          return respondError(err);
        }
        lastError = attemptController?.signal.aborted
          ? new DomainError('UPSTREAM_TIMEOUT', '内置 AI 上游请求超时。')
          : new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。');
        if (!hasNext) {
          return respondError(lastError);
        }
      }
    }

    return respondError(
      deadline.aborted
        ? new DomainError('UPSTREAM_TIMEOUT', '内置 AI 上游请求超时。')
        : lastError ?? new DomainError('UPSTREAM_TIMEOUT', '内置 AI 上游请求超时。'),
    );
  } catch (error) {
    if (request.signal.aborted) {
      return respondError(new DomainError('UPSTREAM_ERROR', '内置 AI 上游连接失败。'));
    }
    return respondError(error);
  }
}
