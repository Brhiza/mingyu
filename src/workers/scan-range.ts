type Options = { signal?: AbortSignal; onProgress?: (completed: number, total: number) => void; yieldControl?: () => Promise<void> };

export async function scanRange(kind: 'astrolabe-range' | 'qizheng-range', payload: unknown, options: Options) {
  if (kind === 'astrolabe-range') {
    const [{ collectAstrolabeRange }, { astrolabeRange }] = await Promise.all([
      import('../core/astrolabe-range-client'), import('../systems/astrolabe-range'),
    ]);
    options.signal?.throwIfAborted();
    return collectAstrolabeRange(payload, async (page) => (await astrolabeRange(page)).data, options);
  }
  if (kind === 'qizheng-range') {
    const [{ collectQizhengRange }, { qizhengRange }] = await Promise.all([
      import('../core/qizheng-range-client'), import('../systems/qizheng-range'),
    ]);
    options.signal?.throwIfAborted();
    return collectQizhengRange(payload, async (page) => (await qizhengRange(page)).data, options);
  }
  throw new Error('不支持的范围扫描类型。');
}
