import { scanRange } from './scan-range';
import type { RangeWorkerRequest, RangeWorkerResponse } from './range.worker';

export interface RunRangeScanOptions {
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}

type RangeScanErrorCode = 'WORKER_UNAVAILABLE' | 'WORKER_LOAD_FAILED' | 'WORKER_START_TIMEOUT' | 'WORKER_IDLE_TIMEOUT' | 'CALCULATION_FAILED' | 'MESSAGE_ERROR';

const WORKER_START_TIMEOUT_MS = 30_000;
const WORKER_IDLE_TIMEOUT_MS = 60_000;

const rangeErrorMessages: Record<RangeScanErrorCode, string> = {
  WORKER_UNAVAILABLE: '当前浏览器不支持后台计算线程，请更换现代浏览器重试。',
  WORKER_LOAD_FAILED: '范围扫描线程加载失败，请重试。',
  WORKER_START_TIMEOUT: '范围扫描线程启动超时，请重试。',
  WORKER_IDLE_TIMEOUT: '范围扫描长时间没有进展，已超时，请重试。',
  CALCULATION_FAILED: '范围扫描计算失败。',
  MESSAGE_ERROR: '无法传输范围扫描消息。',
};

export class RangeScanError extends Error {
  constructor(readonly code: RangeScanErrorCode, cause?: unknown) {
    const detail = typeof cause === 'string' ? cause
      : cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string'
        ? cause.message : '';
    super(detail ? `${rangeErrorMessages[code]} ${detail}` : rangeErrorMessages[code], { cause });
    this.name = 'RangeScanError';
  }
}

let workerSeq = 0;

/**
 * 优先在浏览器后台线程（Web Worker）中执行星盘/七政逐秒范围扫描，避免卡住主界面；
 * 当运行环境不支持 Worker（如 Node 或测试环境）时自动回退主线程执行。
 */
export async function runRangeScanInBackground(
  kind: 'astrolabe-range' | 'qizheng-range',
  payload: unknown,
  options: RunRangeScanOptions = {},
): Promise<unknown> {
  options.signal?.throwIfAborted();
  const requiresWorker = typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__;
  if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
    return new Promise((resolve, reject) => {
      let worker: Worker;
      try {
        worker = new Worker(new URL('./range.worker.ts', import.meta.url), { type: 'module' });
      } catch (cause) {
        reject(new RangeScanError('WORKER_LOAD_FAILED', cause));
        return;
      }

      const id = ++workerSeq;
      let finished = false;
      let started = false;
      let completed = 0;
      let total: number | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        finished = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
      };
      const armTimeout = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          cleanup();
          reject(new RangeScanError(started ? 'WORKER_IDLE_TIMEOUT' : 'WORKER_START_TIMEOUT'));
        }, started ? WORKER_IDLE_TIMEOUT_MS : WORKER_START_TIMEOUT_MS);
      };
      const onAbort = () => {
        cleanup();
        reject(options.signal?.reason ?? new DOMException('计算已取消。', 'AbortError'));
      };
      if (options.signal?.aborted) {
        onAbort();
        return;
      }
      options.signal?.addEventListener('abort', onAbort, { once: true });

      worker.onmessage = (ev: MessageEvent<RangeWorkerResponse>) => {
        const msg = ev.data;
        if (finished || options.signal?.aborted || !msg || msg.id !== id) return;
        if (msg.type === 'ready' && !started) {
          started = true;
          armTimeout();
          return;
        }
        if (msg.type === 'progress') {
          if (!Number.isSafeInteger(msg.completed) || !Number.isSafeInteger(msg.total) ||
              msg.completed <= completed || msg.completed > msg.total || (total !== undefined && msg.total !== total)) return;
          started = true;
          completed = msg.completed;
          total = msg.total;
          armTimeout();
          try {
            options.onProgress?.(completed, total);
          } catch (err) {
            fail('CALCULATION_FAILED', err);
          }
          return;
        }
        if (msg.type !== 'error' && msg.type !== 'result') return;
        cleanup();
        if (msg.type === 'error') {
          reject(new RangeScanError('CALCULATION_FAILED', msg.error));
          return;
        }
        resolve(msg.result);
      };
      const fail = (code: RangeScanErrorCode, cause?: unknown) => {
        if (finished) return;
        cleanup();
        reject(new RangeScanError(code, cause));
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        fail('WORKER_LOAD_FAILED', event.error ?? event);
      };
      worker.onmessageerror = (event) => fail('MESSAGE_ERROR', event);
      const req: RangeWorkerRequest = { id, kind, payload };
      try {
        armTimeout();
        worker.postMessage(req);
      } catch (err) {
        cleanup();
        reject(new RangeScanError('MESSAGE_ERROR', err));
      }
    });
  }

  if (requiresWorker) throw new RangeScanError('WORKER_UNAVAILABLE');
  try {
    return await runOnMainThread();
  } catch (cause) {
    options.signal?.throwIfAborted();
    throw new RangeScanError('CALCULATION_FAILED', cause);
  }

  async function runOnMainThread(): Promise<unknown> {
    options.signal?.throwIfAborted();
    const progressOptions = {
      signal: options.signal,
      onProgress: options.onProgress,
      yieldControl: () => new Promise<void>((r) => setTimeout(r, 0)),
    };
    const result = await scanRange(kind, payload, progressOptions);
    options.signal?.throwIfAborted();
    return result;
  }
}
