import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { resolveCivilDateThreshold } from '../src/systems/shared/civil-time';

test('R34-1: 六爻闰月范围旧快照（isLeapMonth 为 false 但月名为闰月）可正常追问，篡改快照仍拒收', async () => {
  const input = {
    range: { start: '2023-03-25T04:00:00Z', end: '2023-03-25T05:00:00Z' },
    liuyao: { method: 'time' as const, timezoneOffsetMinutes: 480 },
    question: '闰二月区间起卦测近期走势',
  };
  const current = await calculate('liuyao', input);
  const currentBranches = (current.data as {
    branches: Array<{ background: { lunar: { monthName: string; isLeapMonth: boolean; dayName: string } } }>;
  }).branches;
  assert.equal(currentBranches[0]?.background.lunar.monthName, '闰二月');
  assert.equal(currentBranches[0]?.background.lunar.isLeapMonth, true);

  const legacySnapshot = structuredClone(current) as {
    data: { branches: Array<{ background: { lunar: { monthName: string; isLeapMonth: boolean; dayName: string } } }> };
  };
  for (const branch of legacySnapshot.data.branches) {
    branch.background.lunar.isLeapMonth = false;
  }

  const resumed = await reprompt({
    method: 'liuyao',
    result: legacySnapshot,
    question: '请解释这段闰月六爻范围',
  });
  assert.ok(resumed.prompt.text.includes('闰二月'));

  const tamperedDay = structuredClone(legacySnapshot);
  tamperedDay.data.branches[0]!.background.lunar.dayName = '初五';
  await assert.rejects(
    () => reprompt({ method: 'liuyao', result: tamperedDay, question: '篡改农历日名' }),
    /不一致/,
  );

  const nonLeap = await calculate('liuyao', {
    range: { start: '2023-03-01T04:00:00Z', end: '2023-03-01T05:00:00Z' },
    liuyao: { method: 'time' as const, timezoneOffsetMinutes: 480 },
    question: '非闰月对比',
  });
  const tamperedLeapFlag = structuredClone(nonLeap) as typeof legacySnapshot;
  tamperedLeapFlag.data.branches[0]!.background.lunar.isLeapMonth = true;
  await assert.rejects(
    () => reprompt({ method: 'liuyao', result: tamperedLeapFlag, question: '伪造非闰月标记' }),
    /不一致/,
  );
});

test('R34-2: 紫微按生辰换岁在跨午夜回拨日拆分早段与回拨间隙，参考虚岁与当前流年区间一致', async () => {
  const threshold = resolveCivilDateThreshold({ year: 2009, month: 11, day: 1, timeZoneId: 'America/St_Johns' });
  assert.deepEqual(
    threshold.earlyIntervals.map(({ startUtcMs, endUtcMs }) => [new Date(startUtcMs).toISOString(), new Date(endUtcMs).toISOString()]),
    [['2009-11-01T02:30:00.000Z', '2009-11-01T02:31:00.000Z']],
  );
  assert.deepEqual(
    threshold.rollbackGaps.map(({ startUtcMs, endUtcMs }) => [new Date(startUtcMs).toISOString(), new Date(endUtcMs).toISOString()]),
    [['2009-11-01T02:31:00.000Z', '2009-11-01T03:30:00.000Z']],
  );
  assert.equal(new Date(threshold.mainStartUtcMs).toISOString(), '2009-11-01T03:30:00.000Z');

  const birth = {
    year: 1986,
    month: 11,
    day: 1,
    clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 },
    timeZoneId: 'America/St_Johns',
  };

  for (const [referenceTime, expectedAge, expectedStart, expectedEnd] of [
    ['2009-11-01T02:30:30Z', 24, Date.parse('2009-11-01T02:30:00.000Z'), Date.parse('2009-11-01T02:31:00.000Z')],
    ['2009-11-01T03:00:00Z', 23, Date.parse('2009-11-01T02:31:00.000Z'), Date.parse('2009-11-01T03:30:00.000Z')],
    ['2009-11-01T03:30:30Z', 24, Date.parse('2009-11-01T03:30:00.000Z'), undefined],
  ] as const) {
    const res = await calculate('ziwei', {
      question: '检查回拨日生日换岁流年',
      gender: 'male',
      birth,
      referenceTime,
      includeTimeline: true,
      rules: { ageDivide: 'birthday' },
    });
    const ref = (res.data as {
      reference: {
        layers: { age: { nominalAge: number } };
        yearlyTimeline: Array<{
          age: number;
          startTimestamp: number;
          endTimestamp: number;
          isReferenceAge: boolean;
          isReferenceInterval: boolean;
        }>;
      };
    }).reference;

    assert.equal(ref.layers.age.nominalAge, expectedAge);
    const active = ref.yearlyTimeline.filter((item) => item.isReferenceInterval);
    assert.equal(active.length, 1);
    assert.equal(active[0]!.age, expectedAge);
    assert.equal(active[0]!.isReferenceAge, true);
    assert.equal(active[0]!.startTimestamp, expectedStart);
    if (expectedEnd !== undefined) assert.equal(active[0]!.endTimestamp, expectedEnd);

    if (referenceTime === '2009-11-01T02:30:30Z') {
      const resumed = await reprompt({
        method: 'ziwei',
        result: res,
        question: '确认首段生日区间的追问校验',
      });
      assert.ok(resumed.prompt.text.length > 0);
    }
  }
});
