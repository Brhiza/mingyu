import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';

test('卜卦盘对同一瞬间的 Z、+00:00、+08:00、-05:00 等价时间戳给出完全一致的行星时主与合根性', async () => {
  const question = '等价时间戳合根性校验';
  const instants = [
    '2026-06-15T04:00:00Z',
    '2026-06-15T04:00:00+00:00',
    '2026-06-15T12:00:00+08:00',
    '2026-06-14T23:00:00-05:00',
  ];
  const results = await Promise.all(
    instants.map((divinationTime) => calculate('horary', { divinationTime, question })),
  );
  const first = results[0]!.data as {
    planetaryHour: { dayRuler: string; ruler: string } | null;
    radicality: { reasonZh: string; isRadical: boolean };
  };
  assert.equal(first.planetaryHour?.dayRuler, 'moon');
  assert.equal(first.planetaryHour?.ruler, 'venus');
  for (const res of results.slice(1)) {
    const data = res.data as typeof first;
    assert.deepEqual(data.planetaryHour, first.planetaryHour);
    assert.equal(data.radicality.isRadical, first.radicality.isRadical);
    assert.equal(data.radicality.reasonZh, first.radicality.reasonZh);
  }
});
