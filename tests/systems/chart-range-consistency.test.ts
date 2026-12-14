import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import type { MethodDataMap } from '../../src/calculate';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { getExactDayGanZhi, resolveDailyRange } from '../../src/systems/daily-range';
import { ziweiBirthSegments } from '../../src/systems/ziwei-birth-range';
import { resolveZiweiRules } from '../../src/systems/defaults';

function rangeBranches(data: MethodDataMap['liuyao']) {
  assert.ok('branches' in data);
  return data.branches;
}

test('1986 年上海夏令时跳时与回拨按实际偏移切分星盘和七政', async () => {
  const shanghai = { latitude: 31.2, longitude: 121.5, timeZoneId: 'Asia/Shanghai' };

  // 1986-05-04 02:00 UTC+8 跳至 03:00 UTC+9（缺失 02:00–02:59）
  const springStart = '1986-05-03T17:59:58Z'; // 01:59:58+08:00
  const springEnd = '1986-05-03T18:00:02Z';   // 03:00:02+09:00
  const astroSpring = await calculate('astrolabe-range', {
    question: '跳时',
    birth: { year: 1986, month: 5, day: 4, hour: 1, minute: 59, second: 58, ...shanghai },
    range: { start: springStart, end: springEnd },
  });
  assert.deepEqual(astroSpring.data.branches.map((b) => [b.startIndex, b.endIndex, b.first.input.birth.hour, b.first.input.birth.timezone]), [
    [0, 2, 1, 8],
    [2, 4, 3, 9],
  ]);

  const qzSpring = await calculate('qizheng-range', {
    question: '跳时',
    birth: { year: 1986, month: 5, day: 4, hour: 1, minute: 59, second: 58, ...shanghai },
    range: { start: springStart, end: springEnd },
  });
  assert.deepEqual(qzSpring.data.branches.map((b) => [b.startIndex, b.endIndex, b.first.basis.timezone, b.first.basis.civilTimezone ?? 8]), [
    [0, 2, 8, 8],
    [2, 4, 8, 9],
  ]);

  // 1986-09-14 01:00–02:00 回拨重叠（UTC+9 跳回 UTC+8）
  const fallStart = '1986-09-13T16:59:58Z'; // 01:59:58+09:00
  const fallEnd = '1986-09-13T17:00:02Z';   // 01:00:02+08:00
  const astroFall = await calculate('astrolabe-range', {
    question: '回拨',
    birth: { year: 1986, month: 9, day: 14, hour: 1, minute: 59, second: 58, timezone: 9, ...shanghai },
    range: { start: fallStart, end: fallEnd },
  });
  assert.deepEqual(astroFall.data.branches.map((b) => [b.startIndex, b.endIndex, b.first.input.birth.minute, b.first.input.birth.timezone]), [
    [0, 2, 59, 9],
    [2, 4, 0, 8],
  ]);

  const qzFall = await calculate('qizheng-range', {
    question: '回拨',
    birth: { year: 1986, month: 9, day: 14, hour: 1, minute: 59, second: 58, timezone: 9, ...shanghai },
    range: { start: fallStart, end: fallEnd },
  });
  assert.deepEqual(qzFall.data.branches.map((b) => [b.startIndex, b.endIndex, b.first.basis.civilTimezone ?? 8]), [
    [0, 2, 9],
    [2, 4, 8],
  ]);
  const qzFallFollow = await reprompt({ method: 'qizheng-range', result: JSON.parse(JSON.stringify(qzFall)), question: '追问回拨' });
  assert.match(qzFallFollow.prompt.text, /追问回拨/);
});

test('紫微丑时在上海跳时日仅一小时，回拨日跨两个偏移共三小时', async () => {
  const zwSpring = await ziweiBirthSegments({ year: 1986, month: 5, day: 4, clock: { kind: 'unknown' }, timeZoneId: 'Asia/Shanghai' });
  assert.equal(zwSpring.source.endTimestamp - zwSpring.source.startTimestamp, 23 * 3_600_000);
  const zwSpringChou = await ziweiBirthSegments({ year: 1986, month: 5, day: 4, clock: { kind: 'shichen', index: 1 }, applyChinaDst: true });
  assert.equal(zwSpringChou.segments.reduce((s, x) => s + x.endTimestamp - x.startTimestamp, 0), 3_600_000);

  const zwFall = await ziweiBirthSegments({ year: 1986, month: 9, day: 14, clock: { kind: 'shichen', index: 1 }, timeZoneId: 'Asia/Shanghai' });
  assert.equal(zwFall.segments.reduce((s, x) => s + x.endTimestamp - x.startTimestamp, 0), 3 * 3_600_000);
  assert.deepEqual([...new Set(zwFall.segments.map((s) => s.timezone))], [9, 8]);
  const zwFallApply = await ziweiBirthSegments({ year: 1986, month: 9, day: 14, clock: { kind: 'shichen', index: 1 }, applyChinaDst: true });
  assert.equal(zwFallApply.segments.reduce((s, x) => s + x.endTimestamp - x.startTimestamp, 0), 3 * 3_600_000);
  assert.deepEqual([...new Set(zwFallApply.segments.map((s) => s.timezone))], [9, 8]);
});

test('六爻跨晚子和午夜时，每段首尾都与对应换日规则的单盘一致', async () => {
  for (const ziHourMode of ['23:00', '00:00'] as const) {
    const start = '2024-02-09T14:59:58Z'; // 22:59:58+08:00
    const end = '2024-02-09T16:00:02Z';   // 00:00:02+08:00
    const res = await calculate('liuyao', {
      question: '跨晚子与午夜',
      range: { start, end },
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode },
    });
    const branches = rangeBranches(res.data);
    assert.equal(branches[0].startTimestamp, Date.parse(start));
    assert.equal(branches.at(-1)!.endTimestamp, Date.parse(end));
    for (let i = 1; i < branches.length; i++) assert.equal(branches[i - 1].endTimestamp, branches[i].startTimestamp);
    for (const branch of branches) {
      for (const ts of [branch.startTimestamp, branch.endTimestamp - 1000]) {
        const single = await calculate('liuyao', {
          question: '单盘核对',
          divinationTime: new Date(ts).toISOString(),
          liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode },
        });
        assert.deepEqual(branch.data.ganzhi, single.data.ganzhi);
      }
    }
  }
});

test('六爻和紫微范围在立春交节当秒切分', async () => {
  const lichun = getSolarTermBoundary(2024, 3).utcTimestamp;
  const lyTerm = await calculate('liuyao', {
    question: '立春交节',
    range: { start: new Date(lichun - 2000).toISOString(), end: new Date(lichun + 2000).toISOString() },
    liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] },
  });
  assert.deepEqual(rangeBranches(lyTerm.data).map((b) => [b.startTimestamp, b.endTimestamp, b.data.ganzhi.year, b.data.ganzhi.month]), [
    [lichun - 2000, lichun, '癸卯', '乙丑'],
    [lichun, lichun + 2000, '甲辰', '丙寅'],
  ]);

  const zwLichun = await ziweiBirthSegments(
    { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 },
    resolveZiweiRules({ yearDivide: 'exact', horoscopeDivide: 'exact' }),
  );
  assert.ok(zwLichun.segments.some((s) => s.endTimestamp === lichun));
  assert.ok(zwLichun.segments.some((s) => s.startTimestamp === lichun));
});

test('日历范围处理跨年周和闰日，拒绝非法月份与超长区间', () => {
  const leapFeb = resolveDailyRange({ preset: 'month', year: 2024, month: 2 });
  assert.equal(leapFeb.daysCount, 29);
  assert.equal(leapFeb.endDate, '2024-02-29');
  const decCross = resolveDailyRange({ preset: 'week', anchorDate: '2024-12-29' });
  assert.equal(decCross.startDate, '2024-12-29');
  assert.equal(decCross.endDate, '2025-01-04');
  assert.equal(getExactDayGanZhi(2024, 2, 29), '癸亥');
  assert.equal(getExactDayGanZhi(2024, 3, 1), '甲子');
  assert.throws(() => resolveDailyRange({ preset: 'month', year: 2024, month: 13 }), /无效/);
  assert.throws(() => resolveDailyRange({ startDate: '2024-01-01', endDate: '2024-02-01' }), /最多支持 31 天/);
});

test('水星逆行停驻事件按天分页与整段扫描一致', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const { data: natal } = await calculate('astrolabe', { question: '水星逆行', birth });
  const scope: Parameters<typeof scanAstrolabePeriod>[0] = {
    start: '2024-03-31T00:00:00Z', end: '2024-04-04T00:00:00Z', bodies: ['mercury'], kinds: ['station', 'sign_ingress'],
  };
  const whole = scanAstrolabePeriod({ ...scope, pageDays: 4 }, birth, natal);
  const pagedEvents = [];
  let cursor: string | undefined = scope.start;
  while (cursor) {
    const page = scanAstrolabePeriod({ ...scope, pageDays: 1, cursor }, birth, natal);
    pagedEvents.push(...page.events);
    assert.ok(page.events.every((e) => e.utcTimestamp >= Date.parse(page.page.start) && e.utcTimestamp < Date.parse(page.page.end)));
    cursor = page.page.nextCursor ?? undefined;
  }
  assert.ok(whole.events.some((e) => e.kind === 'station' && e.direction === 'retrograde'));
  assert.deepEqual(pagedEvents, whole.events);
});

test('星盘推运跨页收集与整段计算一致', async () => {
  const astroFlowInput = {
    question: '分页拼接',
    birth: { year: 2024, month: 3, day: 20, hour: 11, minute: 6, second: 20, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '2024-03-20T11:06:20+08:00', end: '2024-03-20T11:06:22+08:00', pageSize: 1 },
    flow: { reference: { kind: 'year' as const, year: 2025 }, techniques: ['transit' as const] },
  };
  const collectedFlow = await collectAstrolabeRange(astroFlowInput, async (p) => (await calculate('astrolabe-range', p)).data);
  const directFlow = await calculate('astrolabe-range', { ...astroFlowInput, range: { ...astroFlowInput.range, pageSize: 2 } });
  assert.deepEqual(collectedFlow.data.branches, directFlow.data.branches);
});
