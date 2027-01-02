import { waitFor } from './abort';

const EMPTY_BYTES = new Uint8Array(0);

export async function readStreamWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  limitError: () => Error,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  if (!signal?.aborted) signal?.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    if (signal?.aborted) {
      cancel();
      signal.throwIfAborted();
    }
    for (;;) {
      const { done, value } = signal ? await waitFor(reader.read(), signal) : await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        cancel();
        throw limitError();
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    try { reader.releaseLock(); } catch {}
  }
  if (chunks.length === 0) return EMPTY_BYTES;
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
