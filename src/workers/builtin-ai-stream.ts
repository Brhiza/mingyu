import { createSseTerminalScanner } from '../lib/sse-framing';

export const MAX_AI_STREAM_BYTES = 2 * 1024 * 1024;

/**
 * 代理内置 AI 上游 SSE 响应流：在分块边界安全识别 `[DONE]` 终止帧并强制限制 2 MiB 体积上限。
 */
export function proxyEventStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onClose?: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const scanTerminal = createSseTerminalScanner();

  let bytes = 0;
  let closed = false;
  let abort: () => void;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', abort);
    onClose?.();
  };
  const cancelReader = () => reader.cancel().catch(() => undefined).finally(() => {
    try { reader.releaseLock(); } catch {}
  });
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
      if (closed) return;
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
        const end = scanTerminal(chunk.value.subarray(0, remaining))?.end;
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
        controller.error(new Error('内置 AI 上游流中断。'));
        void cancelReader();
      }
    },
    cancel() {
      if (closed) return;
      cleanup();
      return cancelReader();
    },
  });
}
