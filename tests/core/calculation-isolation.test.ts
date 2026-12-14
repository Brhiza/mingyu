import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, type Method } from '../../src/core';
import type { MethodCalculationMap } from '../../src/calculate';
import { getYearlyMonthWindows } from '../../src/systems/fortune/timeline';

const currentTime = '2026-06-15T04:00:00Z';
const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 31.23, longitude: 121.47 };

// 只比较可能来自共享表或缓存的对象，避免序列化整盘。
function checkIsolation<M extends Method>(method: M, input: object, select: (data: MethodCalculationMap[M]['data']) => readonly object[]) {
  test(method + ' 重算不共享可变盘面数据', async () => {
    const run = async () => select((await calculate(method, { question: '核对原盘', currentTime, ...input })).data);
    const first = await run();
    const second = await run();
    assert.deepEqual(second, first);
    for (const [i, value] of first.entries()) {
      assert.ok(value && typeof value === 'object');
      assert.notStrictEqual(second[i], value);
    }
  });
}

checkIsolation('astrolabe-synastry', {
  person1: birth,
  person2: { year: 1992, month: 8, day: 20, hour: 10, minute: 0, timezone: 8, latitude: 39.9, longitude: 116.4 },
}, (data) => [data.settings.points]);

checkIsolation('vedic', { birth, referenceTime: '2026-06-22T04:00:00Z' }, (data) => {
  const planets = data.gochara?.planets.mercury.exemptPlanets;
  assert.ok(planets?.length);
  return [planets];
});

checkIsolation('suyao', {
  person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2026, month: 6, day: 15 },
}, (data) => [data.timing.day.mansion, data.timing.month.mansion]);

checkIsolation('maya', {
  person1: { year: 1990, month: 3, day: 10 }, targetDate: { year: 2026, month: 1, day: 1 },
}, (data) => [data.seal, data.wavespell.seal]);

checkIsolation('sanshan-shengbei', {
  sanshanShengbei: { method: 'manual', casts: ['sacred', 'sacred', 'sacred', 'sacred'] },
}, (data) => [data.slots[0].pair]);

checkIsolation('wuyun-liuqi', { wuyun: { year: 2026 } }, (data) => [data.depressionRevenge.depression.rule]);
checkIsolation('fortune', { scope: 'daily' }, (data) => {
  assert.ok(data.qimenSummary?.avoidDirections);
  return [data.qimenSummary.avoidDirections];
});

test('节气窗口副本保留全年十二个月和各自的中点', () => {
  const windows = getYearlyMonthWindows(2026);
  const midpoints = windows.map((w) => w.midTs);
  assert.equal(midpoints.length, 12);
  windows[0].midTs = 0;
  windows.pop();
  assert.deepEqual(getYearlyMonthWindows(2026).map((w) => w.midTs), midpoints);
});
