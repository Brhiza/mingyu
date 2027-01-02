import { scanRange } from './scan-range';

export interface RangeWorkerRequest {
  id: number;
  kind: 'astrolabe-range' | 'qizheng-range';
  payload: unknown;
}

export type RangeWorkerResponse =
  | { id: number; type: 'ready' }
  | { id: number; type: 'progress'; completed: number; total: number }
  | { id: number; type: 'result'; result: unknown }
  | { id: number; type: 'error'; error: string };

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<RangeWorkerRequest>) => void) | null;
  postMessage: (msg: RangeWorkerResponse) => void;
};

ctx.onmessage = async (event: MessageEvent<RangeWorkerRequest>) => {
  const data = event.data;
  if (!data || typeof data !== 'object' || typeof data.id !== 'number') return;
  const { id, kind, payload } = data;
  if (kind !== 'astrolabe-range' && kind !== 'qizheng-range') {
    ctx.postMessage({ id, type: 'error', error: '不支持的范围扫描类型。' });
    return;
  }
  ctx.postMessage({ id, type: 'ready' });
  const options = {
    onProgress: (completed: number, total: number) => {
      ctx.postMessage({ id, type: 'progress', completed, total });
    },
  };
  try {
    const collected = await scanRange(kind, payload, options);
    ctx.postMessage({ id, type: 'result', result: collected });
  } catch (err) {
    ctx.postMessage({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : '出生范围计算失败。',
    });
  }
};
