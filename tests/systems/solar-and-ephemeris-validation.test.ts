import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';

test("印度占星参考时刻须位于 UTC 1900 至 2100 年", async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8, latitude: 39.9042, longitude: 116.4074 };
  await assert.rejects(
    () => calculate('vedic', { birth, referenceTime: '2101-01-01T00:00:00Z', question: '超界测试' }),
    /1900 至 2100/,
  );
});
