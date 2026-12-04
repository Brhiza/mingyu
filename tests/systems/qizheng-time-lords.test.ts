import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';

const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 };
const at = (time: string) => ({ question: '事业如何', birth, gender: 'female', flow: { kind: 'instant', at: time } });

test('七政行限按实际瞬时判断先后，出生当秒可用，出生前一秒不可用', async () => {
  await assert.rejects(() => calculate('qizheng', at('2024-02-19T03:24:47Z')), /不得早于出生时刻/);
  const same = await calculate('qizheng', at('2024-02-19T11:24:48+08:00'));
  assert.equal(same.data.timeLords?.nominalAge, 1);
  assert.ok(same.data.mingDu);
  assert.equal(same.data.mingDu.method, '太阳同度立命');
  assert.ok(same.data.mingDu.duZhu);
  assert.equal(same.data.timeLords?.dongweiStandard.mingGongYears, 15);
  assert.equal(same.data.timeLords?.dongweiStandard.limits.length, 12);
  assert.match(same.prompt.text, /太阳同度立命度/);
  assert.match(same.prompt.text, /洞微百岁定式参考/);
  assert.equal(same.data.flowing?.time.timestamp, same.data.basis.utcTimestamp);
  assert.match((await reprompt({ method: 'qizheng', result: same, question: '继续问' })).prompt.text, /继续问/);
  const after = await calculate('qizheng', at('2024-02-19T03:24:49Z'));
  assert.equal(after.data.timeLords?.nominalAge, 1);
  await assert.rejects(() => calculate('qizheng', { question: '问题', birth, gender: 'female', flow: { kind: 'year', year: 2024 } }), /不得早于出生时刻/);
  const beforeWithoutLimits = await calculate('qizheng', { question: '问题', birth, flow: { kind: 'instant', at: '2024-02-19T03:24:47Z' } });
  assert.equal(beforeWithoutLimits.data.timeLords, null);
});

test('出生范围不能把出生前流曜当作所有候选的行限', async () => {
  const input = { question: '问题', birth, gender: 'female', flow: { kind: 'instant', at: '2024-02-19T03:24:49Z' },
    range: { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:24:51Z', pageSize: 3 } };
  await assert.rejects(() => calculate('qizheng-range', input), /不得早于出生时刻/);
  await assert.rejects(() => calculate('qizheng-range', { ...input, range: { ...input.range, pageSize: 1 } }), /所有候选/);
  const valid = await calculate('qizheng-range', { ...input, flow: { kind: 'instant', at: '2024-02-19T03:24:50Z' } });
  assert.equal(valid.data.range.endIndex, 3);
});

test('HTTP 与 MCP 都拒绝早于出生的行限时点', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'qizheng' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body),
  }), env);
  const input = at('2024-02-19T03:24:47Z');
  const http = await send('/api/calculate', { method: 'qizheng', input });
  assert.equal(http.status, 400);
  assert.match((await http.json() as { error: string }).error, /不得早于出生时刻/);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'qizheng', arguments: input } });
  const body = await mcp.json() as any;
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /不得早于出生时刻/);
});

test('排盘引擎仅给性别时从出生起算十二宫，流曜仍为空', async () => {
  const { qizheng } = await import('../../src/systems/qizheng');
  for (const options of [undefined, { mingGongMethod: 'ascendant' as const }]) {
    const chart = await qizheng({ question: '看本命', birth, gender: 'male', options });
    const { timeLords: limits, mingDu, twelvePalaces, flowing } = chart.data;
    assert.equal(flowing, null);
    assert.equal(limits?.nominalAge, 1);
    assert.equal(limits?.majorLimitStatus, '按实测命度起洞微大限');
    assert.deepEqual(limits?.majorLimits.map((limit) => limit.signIndex), [twelvePalaces[0], ...twelvePalaces.slice(1).reverse()].map((palace) => palace.signIndex));
    assert.ok(Math.abs(limits!.mingYears! - 10 - mingDu.degreeInSign / 3) < 2e-7);
    assert.ok(Math.abs(limits!.currentMajorLimit!.limitLongitude - mingDu.longitude) < 1e-6);
    assert.equal(limits?.currentMajorLimit?.limitXiu, mingDu.xiu);
    assert.equal(limits?.currentMajorLimit?.limitDuZhu, mingDu.duZhu);
    assert.match(chart.prompt.text, /出生基准洞微大限.*限度主星/);
  }
});

test('交限瞬间进入下一宫，百岁循环归命宫，十二宫固定年分不变', async () => {
  const { resolveDongweiMajorLimit, timeLords } = await import('../../src/systems/qizheng/time-lords');
  const { qizheng } = await import('../../src/systems/qizheng');
  const chart = await qizheng({ question: '看本命', birth, gender: 'female' });
  const { basis, twelvePalaces, mansionBoundaries } = chart.data;
  const limits = timeLords({ gender: 'female', birthYear: birth.year, flowYear: birth.year,
    birthTimestamp: basis.utcTimestamp, flowTimestamp: basis.utcTimestamp, palaces: twelvePalaces,
    mingDu: { degreeInSign: 15 }, mansionBoundaries });
  assert.deepEqual(limits.majorLimits.map(({ years }) => years), [15, 10, 11, 15, 8, 7, 11, 4.5, 4.5, 4.5, 5, 5]);
  assert.equal(limits.totalCycleYears, 100.5);
  const resolve = (age: number, isNominalAge = true) => resolveDongweiMajorLimit(limits.majorLimits, 15, mansionBoundaries, age, isNominalAge);
  assert.equal(resolve(15.999).palace, '命宫');
  assert.equal(resolve(16).palace, '相貌');
  assert.equal(resolve(16).degreeInPalace, 30);
  assert.equal(resolve(15, false).palace, '相貌');
  assert.equal(resolve(21).degreeInPalace, 15);
  assert.equal(resolve(101.499).palace, '财帛');
  const next = resolve(101.5);
  assert.equal(next.cycleNumber, 2);
  assert.equal(next.isPostCycle, true);
  assert.equal(next.palace, '命宫');
  assert.equal(next.limitLongitude, resolve(1).limitLongitude);
  assert.equal(resolve(-1).limitLongitude, resolve(1).limitLongitude);
});

test('年份条的立春对照与生日小限分别定位', async () => {
  const { qizhengAnnualMinorLimit } = await import('../../src/systems/qizheng/time-lords');
  const input = { question: '问题', birth: { ...birth, month: 1 }, gender: 'female', flow: { kind: 'year', year: 2025 } };
  const chart = await calculate('qizheng', input);
  const { timeLords, twelvePalaces, shensha } = chart.data;
  const sample = (year: number) => qizhengAnnualMinorLimit(twelvePalaces, 2024, shensha.basis.yearGanZhi, year);
  assert.equal(sample(2024).ganZhi, '癸卯');
  assert.equal(sample(2024).palace, '命宫');
  const { ganZhi, ...minor } = sample(2025);
  assert.equal(ganZhi, '乙巳');
  assert.deepEqual(minor, timeLords.lichunMinorLimit);
  assert.equal(timeLords.currentMinorLimit.completedAge, 1);
  assert.equal(timeLords.currentMinorLimit.palace, twelvePalaces[1].palace);
  assert.notEqual(timeLords.currentMinorLimit.palace, minor.palace);
});

test('洞微小限在民用生日钟点换宫，生日和立春前后独立', async () => {
  const request = (timestamp: string) => calculate('qizheng', at(timestamp));
  const beforeLichun = await request('2025-01-31T03:24:48Z');
  const before = await request('2025-02-19T03:24:47Z');
  const atBirthday = await request('2025-02-19T03:24:48Z');
  const a = beforeLichun.data.timeLords, b = before.data.timeLords, c = atBirthday.data.timeLords;
  assert.notEqual(a.annualBranch, b.annualBranch);
  assert.equal(b.annualBranch, c.annualBranch);
  assert.deepEqual([a.currentMinorLimit.completedAge, b.currentMinorLimit.completedAge, c.currentMinorLimit.completedAge], [0, 0, 1]);
  assert.equal(b.currentMinorLimit.palace, '命宫');
  assert.equal(c.currentMinorLimit.palace, '财帛');
  assert.match(atBirthday.prompt.text, /生日及钟点换岁/);
});

test('闰日出生在平年二月末按民用钟点换宫', async () => {
  const person = { ...birth, month: 2, day: 29 };
  const calculateAt = (time: string) => calculate('qizheng', { ...at(time), birth: person });
  for (const [time, age] of [['2025-02-28T03:24:47Z', 0], ['2025-02-28T03:24:48Z', 1]] as const) {
    assert.equal((await calculateAt(time)).data.timeLords.currentMinorLimit.completedAge, age);
  }
});

test('生日钟点遇 IANA 回拨时，小限从第一次生日钟点起持续生效', async () => {
  const person = { ...birth, year: 2023, month: 11, day: 3, hour: 1, minute: 30, second: 0,
    timezone: -4, timeZoneId: 'America/New_York', latitude: 40.7, longitude: -74 };
  const samples = ['2024-11-03T05:29:59Z', '2024-11-03T05:30:00Z', '2024-11-03T06:15:00Z'];
  const ages = await Promise.all(samples.map(async (time) =>
    (await calculate('qizheng', { ...at(time), birth: person })).data.timeLords.currentMinorLimit.completedAge));
  assert.deepEqual(ages, [0, 1, 1]);
});
