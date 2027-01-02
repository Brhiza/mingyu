export function waitFor<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function withDeadline<T>(work: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal, timeout = 30_000): Promise<T> {
  const controller = new AbortController();
  if (parent?.aborted) {
    controller.abort(parent.reason);
    return await work(controller.signal);
  }
  const abort = () => controller.abort(parent?.reason);
  const timer = setTimeout(() => controller.abort(new DOMException('PWA 请求超时', 'TimeoutError')), timeout);
  parent?.addEventListener('abort', abort, { once: true, signal: controller.signal });
  try { return await work(controller.signal); }
  finally { clearTimeout(timer); controller.abort(); }
}
