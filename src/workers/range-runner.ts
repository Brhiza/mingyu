import type { RangeWorkerRequest, RangeWorkerResponse } from './range.worker';

export interface RunRangeScanOptions {
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}

type RangeScanErrorCode = 'WORKER_UNAVAILABLE' | 'WORKER_LOAD_FAILED' | 'CALCULATION_FAILED' | 'MESSAGE_ERROR';

const rangeErrorMessages: Record<RangeScanErrorCode, string> = {
  WORKER_UNAVAILABLE: '当前浏览器不支持后台计算线程，请更换现代浏览器重试。',
  WORKER_LOAD_FAILED: '范围扫描线程加载失败，请重试。',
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
      const cleanup = () => {
        finished = true;
        options.signal?.removeEventListener('abort', onAbort);
        worker.terminate();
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
        if (msg.type === 'progress') {
          options.onProgress?.(msg.completed, msg.total);
          return;
        }
        cleanup();
        if (msg.type === 'error') {
          reject(new RangeScanError('CALCULATION_FAILED', msg.error));
          return;
        }
        resolve(msg.result);
      };
      worker.onerror = (event) => {
        if (finished) return;
        cleanup();
        reject(new RangeScanError('WORKER_LOAD_FAILED', event.error ?? event));
      };
      worker.onmessageerror = (event) => {
        if (finished) return;
        cleanup();
        reject(new RangeScanError('MESSAGE_ERROR', event));
      };
      const req: RangeWorkerRequest = { id, kind, payload };
      try {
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
    let result: unknown;
    if (kind === 'astrolabe-range') {
      const [{ collectAstrolabeRange }, { astrolabeRange }] = await Promise.all([
        import('../astrolabe-range-client'),
        import('../systems/astrolabe-range'),
      ]);
      options.signal?.throwIfAborted();
      result = await collectAstrolabeRange(
        payload,
        async (page) => (await astrolabeRange(page)).data,
        progressOptions,
      );
    } else {
      const [{ collectQizhengRange }, { qizhengRange }] = await Promise.all([
        import('../qizheng-range-client'),
        import('../systems/qizheng-range'),
      ]);
      options.signal?.throwIfAborted();
      result = await collectQizhengRange(
        payload,
        async (page) => (await qizhengRange(page)).data,
        progressOptions,
      );
    }
    options.signal?.throwIfAborted();
    return result;
  }
}
