import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { solarIllumination } from '../src/systems/astronomy/solar-illumination';
import { solarNoons } from '../src/systems/astronomy/solar-noon';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import { applyShichenPatchWithPersistence } from '../src/app/hooks/useWorkspaceExecution';

test('R22-1: 历史太乙月计范围按历史北京历法日期标签切分节气边界并支持复问', async () => {
  const input = {
    currentTime: '1500-01-26T04:11:43.000Z',
    range: { start: '1500-01-26T04:11:43.000Z', end: '1500-01-26T04:13:43.000Z' },
    taiyi: { scope: 'month' as const },
    question: '比较 1500 年历史立春交节前后的月计分支',
  };
  const calculated = await calculate('taiyi', input);
  const data = calculated.data as {
    kind: string;
    status: string;
    branches: Array<{ startTimestamp: number; endTimestamp: number; chart: { dateTime: string } }>;
  };

  assert.equal(data.kind, 'range');
  assert.equal(data.status, 'conditional');
  assert.equal(data.branches.length, 2);
  assert.equal(data.branches[0]!.startTimestamp, Date.parse('1500-01-26T04:11:43.000Z'));
  assert.equal(data.branches[0]!.endTimestamp, Date.parse('1500-01-26T04:12:43.000Z'));
  assert.equal(data.branches[1]!.startTimestamp, Date.parse('1500-01-26T04:12:43.000Z'));
  assert.equal(data.branches[1]!.endTimestamp, Date.parse('1500-01-26T04:13:43.000Z'));

  const reprompted = await reprompt({
    method: 'taiyi',
    result: calculated,
    question: '请再次说明这两个太乙月计分支的切换点',
  });
  assert.ok(reprompted.prompt.text.includes('分支 1'));
  assert.ok(reprompted.prompt.text.includes('分支 2'));
});

test('R22-2: 零点回拨日光照结果排除间隙内次日事件，且间隙后昼夜状态准确', async () => {
  const calc = await calculate('calendar', {
    calendar: {
      kind: 'solar-illumination',
      time: { year: 2009, month: 10, day: 31, hour: 12, minute: 0, second: 0, timeZoneId: 'America/St_Johns', timezone: -2.5 },
      latitude: 0,
      longitude: -130.9,
    },
    question: '检查零点回拨日的日出日落与正午归属',
  });
  const res = (calc.data as {
    result: {
      kind: string;
      daylight: boolean;
      window: { intervals: Array<{ startUtcMs: number; endUtcMs: number }> };
      sunriseSunset: { crossings: Array<{ direction: string; utcTimestamp: number; localDateTime: string }> };
      civilTwilight: { crossings: Array<{ localDateTime: string }> };
      nauticalTwilight: { crossings: Array<{ localDateTime: string }> };
      astronomicalTwilight: { crossings: Array<{ localDateTime: string }> };
      apparentSolarNoons: Array<{ localDateTime: string }>;
    };
  }).result;

  assert.equal(res.kind, 'solar-illumination');
  assert.equal(res.window.intervals.length, 2);
  for (const group of [res.sunriseSunset, res.civilTwilight, res.nauticalTwilight, res.astronomicalTwilight]) {
    for (const crossing of group.crossings) {
      assert.ok(crossing.localDateTime.startsWith('2009-10-31'), `unexpected crossing ${crossing.localDateTime}`);
    }
  }
  assert.equal(res.sunriseSunset.crossings.filter((item) => item.localDateTime.startsWith('2009-11-01')).length, 0);
  assert.equal(res.sunriseSunset.crossings.length, 2);
  for (const noon of res.apparentSolarNoons) {
    assert.ok(noon.localDateTime.startsWith('2009-10-31'), `unexpected noon ${noon.localDateTime}`);
  }

  // 回拨间隙（2009-11-01 00:00:30 -2:30 = 02:30:30Z）不能按 2009-10-31 查询
  assert.throws(() => solarIllumination({
    timestamp: Date.parse('2009-11-01T02:30:30.000Z'),
    year: 2009,
    month: 10,
    day: 31,
    latitude: 0,
    longitude: -130.9,
    timezone: -2.5,
    timeZoneId: 'America/St_Johns',
  }), /当地民用日/);

  // 间隙结束后（2009-10-31 23:30:00 -3:30 = 03:00:00Z）日落已发生于间隙内，昼夜状态仍应为 false
  const lateNight = solarIllumination({
    timestamp: Date.parse('2009-10-31T23:30:00-03:30'),
    year: 2009,
    month: 10,
    day: 31,
    latitude: 0,
    longitude: -130.9,
    timezone: -3.5,
    timeZoneId: 'America/St_Johns',
  });
  assert.equal(lateNight.daylight, false);

  // solarNoons 传入离散区间时应过滤落在间隙内的正午
  const withFullOuterWindow = solarNoons(
    res.window.intervals[0]!.startUtcMs,
    res.window.intervals[1]!.endUtcMs,
    0,
    138.4,
    -2.5,
    'America/St_Johns',
  );
  assert.ok(withFullOuterWindow.some((noon) => noon.localDateTime.startsWith('2009-11-01')));
  const filteredByIntervals = solarNoons(
    res.window.intervals[0]!.startUtcMs,
    res.window.intervals[1]!.endUtcMs,
    0,
    138.4,
    -2.5,
    'America/St_Johns',
    res.window.intervals,
  );
  assert.equal(filteredByIntervals.length, 1);
  assert.equal(filteredByIntervals.some((noon) => noon.localDateTime.startsWith('2009-11-01')), false);
});

test('R22-3: 旧版无 intervals 太阳光照历史快照按旧窗口重建校验并拒绝篡改', async () => {
  const input = {
    calendar: {
      kind: 'solar-illumination' as const,
      time: { year: 2009, month: 10, day: 31, hour: 12, minute: 0, second: 0, timeZoneId: 'America/St_Johns', timezone: -2.5 },
      latitude: 0,
      longitude: -130.9,
    },
    question: '复问旧版零点回拨日光照记录',
  };
  const current = await calculate('calendar', input);
  const currentData = current.data as Record<string, any>;
  const legacyTimestamp = Date.parse('2009-10-31T12:00:00-02:30');
  const legacyIllumination = solarIllumination({
    timestamp: legacyTimestamp,
    year: 2009,
    month: 10,
    day: 31,
    latitude: 0,
    longitude: -130.9,
    timezone: -2.5,
    timeZoneId: 'America/St_Johns',
  }, { legacyWindow: true });
  const legacyNoons = solarNoons(
    legacyIllumination.window.startUtcMs,
    legacyIllumination.window.endUtcMs,
    0,
    -130.9,
    -2.5,
    'America/St_Johns',
  );
  const legacyData = {
    input: currentData.input,
    result: {
      kind: 'solar-illumination',
      utcDateTime: currentData.result.utcDateTime,
      localDateTime: currentData.result.localDateTime,
      timezone: currentData.result.timezone,
      latitude: 0,
      longitude: -130.9,
      ...legacyIllumination,
      apparentSolarNoons: legacyNoons,
    },
    limitations: currentData.limitations,
  };

  assert.equal(Object.hasOwn(legacyData.result.window, 'intervals'), false);
  assert.equal(legacyData.result.window.endUtcMs, Date.parse('2009-11-01T02:30:00.000Z'));

  const reprompted = await reprompt({
    method: 'calendar',
    result: { ...current, data: legacyData },
    question: '确认白昼状态与窗口',
  });
  assert.ok(reprompted.prompt.text.includes('白昼'));

  const tamperedEnd = structuredClone(legacyData);
  tamperedEnd.result.window.endUtcMs += 60_000;
  await assert.rejects(
    reprompt({ method: 'calendar', result: { ...current, data: tamperedEnd }, question: '篡改窗口' }),
    /不一致/,
  );
});

test('R22-4: 反推时辰持久化遇到配额或存储失败时降级为内存临时档案并继续开盘', () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  const storageThrower = {
    get length() { return 0; },
    clear() {},
    key() { return null; },
    getItem() { return null; },
    removeItem() {},
    setItem() {
      const error = new Error('QuotaExceededError');
      error.name = 'QuotaExceededError';
      throw error;
    },
  };

  try {
    (globalThis as Record<string, unknown>).window = {
      localStorage: storageThrower,
      dispatchEvent() { return true; },
    };

    const basePerson = createDefaultPersonalCase({
      id: 'case-saved-1',
      name: '旧档案',
      year: '1992',
      month: '8',
      day: '16',
      isTemporary: false,
      timeIndex: -1,
    });
    const nextPatch = {
      ...basePerson,
      timeIndex: 4,
      birthHour: '',
      birthMinute: '',
      birthSecond: '',
      reverseSource: null,
    };

    const applied = applyShichenPatchWithPersistence(basePerson, nextPatch);
    assert.equal(applied.persisted, false);
    assert.equal(applied.caseId, undefined);
    assert.equal(applied.person.isTemporary, true);
    assert.equal(applied.person.id, 'temporary');
    assert.equal(applied.person.timeIndex, 4);
    assert.equal(applied.person.year, '1992');
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  }
});
