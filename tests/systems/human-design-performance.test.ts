import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateHumanDesignData } from '../../src/systems/human-design';

// run-tests.mjs 单独执行性能用例，避免并发测试的进程调度占用壁钟时间。
test('人类图热态连续切换十个参考日，平均耗时低于 5 ms', async (t) => {
  await calculateHumanDesignData({
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
    referenceTime: '2026-06-15T12:00:00Z',
  });
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) {
    await calculateHumanDesignData({
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      referenceTime: `2026-06-${String(10 + i).padStart(2, '0')}T12:00:00Z`,
    });
  }
  const avgMs = (performance.now() - t0) / 10;
  t.diagnostic(`HD warm avgMs=${avgMs.toFixed(2)}`);
  assert.ok(avgMs < 5, `HD warm avgMs=${avgMs.toFixed(2)}`);
});
