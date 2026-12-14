import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { skyCivilIntervals } from '../../src/systems/astronomy/civil-windows';
import { westernStations } from '../../src/systems/astrolabe/station-index';
import { absoluteNodeCuts } from '../../src/systems/astrolabe/station-search';
import { scanReference } from './astrolabe-period-reference';
import { indexedEclipses, realtimeEclipses } from '../../src/systems/astrolabe/eclipse-index';
import { stationStart, stationEnd, stationModel, eclipseModel } from '../../src/systems/astrolabe/station-format';
import pkg from '../../package.json';
import { nodeTurns } from '../../src/systems/qizheng/node-turns';
import { resolveFlowTime, resolveFlowWindow } from '../../src/systems/qizheng/flow-time';

const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };

test('真交点同格先顺后逆、极慢转折及恰在分页端点的归属，按独立半小时黄经位移复核', async () => {
  const natal = await calculateAstrolabeIndependentData({ birth });
  const scan = (start: string, end: string) => scanAstrolabePeriod({
    start, end, bodies: ['true_node'], kinds: ['station'],
  }, birth, natal, createAstrolabePeriodCache()).events;
  const longitude = (ms: number) => embeddedEphemeris.longitude('true_node', 2440587.5 + ms / 86400000);
  const delta = (t: number, dt: number) => ((longitude(t + dt) - longitude(t) + 540) % 360) - 180;
  const cases = [
    ['1900-09-02T00:00:00Z', '1900-09-02T06:00:00Z', [
      ['1900-09-02T01:04:33.000Z', 'direct'],
    ]],
    ['1900-09-02T06:00:00Z', '1900-09-02T12:00:00Z', [
      ['1900-09-02T08:15:08.000Z', 'retrograde'],
    ]],
    ['2010-04-06T06:00:00Z', '2010-04-06T12:00:00Z', [
      ['2010-04-06T08:02:36.000Z', 'direct'], ['2010-04-06T11:28:31.000Z', 'retrograde'],
    ]],
    ['2084-07-11T00:00:00Z', '2084-07-11T06:00:00Z', [
      ['2084-07-11T01:06:43.000Z', 'retrograde'],
    ]],
    ['2084-07-11T06:00:00Z', '2084-07-11T12:00:00Z', [
      ['2084-07-11T11:58:38.000Z', 'direct'],
    ]],
    ['2090-03-19T06:00:00Z', '2090-03-19T12:00:00Z', []],
    ['2015-12-18T12:00:00Z', '2015-12-18T18:00:00Z', [
      ['2015-12-18T14:06:10.000Z', 'direct'], ['2015-12-18T16:13:25.000Z', 'retrograde'],
    ]],
    ['2033-12-28T23:00:00Z', '2033-12-29T02:00:00Z', [
      ['2033-12-28T23:12:43.000Z', 'direct'], ['2033-12-29T01:23:38.000Z', 'retrograde'],
    ]],
    ['2082-02-26T00:00:00Z', '2082-02-27T00:00:00Z', []],
    ['1966-05-11T00:00:00Z', '1966-05-15T00:00:00Z', [
      ['1966-05-12T11:29:03.000Z', 'retrograde'],
    ]],
    ['2059-08-16T07:00:00Z', '2059-08-16T13:00:00Z', [
      ['2059-08-16T07:30:02.000Z', 'direct'], ['2059-08-16T12:03:55.000Z', 'retrograde'],
    ]],
  ] as const;
  for (const [start, end, expected] of cases) {
    const events = scan(start, end);
    assert.deepEqual(events, scanReference({ start, end, bodies: ['true_node'], kinds: ['station'] }, birth, natal));
    assert.deepEqual(events.map(e => [e.utcDateTime, e.direction]), expected);
    if (start.startsWith('2082-02-26')) {
      const split = '2082-02-26T18:00:00Z';
      assert.deepEqual([...scan(start, split), ...scan(split, end)], events);
    }
    for (const event of events) {
      const t = event.utcTimestamp;
      const incoming = delta(t - 1800000, 1800000), outgoing = delta(t, 1800000);
      assert.ok(incoming * outgoing < 0);
      assert.equal(event.direction, outgoing < 0 ? 'retrograde' : 'direct');
      const split = event.utcDateTime;
      assert.deepEqual([...scan(start, split), ...scan(split, end)], events);
      assert.equal(scan(split, end)[0].utcDateTime, split);
    }
  }
});

test('七政月界回拨至前月，短首段不能吞并间隙；跳过的整日没有有效时段', () => {
  const { timezone: _, ...base } = birth;
  const clock = { ...base, timeZoneId: 'America/St_Johns' };
  const month = (month: number) => {
    const flow = { kind: 'month' as const, year: 2009, month };
    const result = resolveFlowWindow(flow, clock, resolveFlowTime(flow, clock));
    assert.ok('intervals' in result && result.intervals);
    return result.intervals.map(i => [new Date(i.startUtcMs).toISOString(), new Date(i.endUtcMs).toISOString()]);
  };
  assert.deepEqual(month(11), [
    ['2009-11-01T02:30:00.000Z', '2009-11-01T02:31:00.000Z'],
    ['2009-11-01T03:30:00.000Z', '2009-12-01T03:30:00.000Z'],
  ]);
  assert.deepEqual(month(10).at(-1), ['2009-11-01T02:31:00.000Z', '2009-11-01T03:30:00.000Z']);
  assert.deepEqual(skyCivilIntervals({ year: 2011, month: 12, day: 30 }, { year: 2011, month: 12, day: 31 }, { timeZoneId: 'Pacific/Apia' }), []);
});

test('七政在连续零速带两边判向，端点停驻只入右窗，触零不转向不报', () => {
  const minute = 60000;
  const turn = (grid: number[], power = 2) => nodeTurns(grid.map(t => t * minute),
    (t, names) => new Map(names.map(name => [name, 60 + 1e-12 * (t / minute) ** power])));
  assert.deepEqual(turn([-5, 0, 5]), [{ at: 0, direction: '顺行' }]);
  assert.deepEqual(turn([-5, 0]), []);
  assert.deepEqual(turn([0, 5]), [{ at: 0, direction: '顺行' }]);
  assert.deepEqual(turn([-5, 0, 5], 3), []);
});

test('印占辅运按交界取齐年初不足四小时的中运及之后两段，原盘复问一致', async () => {
  const question = '请详看2026年运势与换运';
  const result = await calculate('vedic', { birth: { ...birth, second: 8 }, question, referenceTime: '2026-01-01T00:00:00Z' });
  const boundaries = ['2025-10-11T23:20:20.278Z', '2026-01-01T03:20:20.278Z',
    '2026-06-12T11:20:20.278Z', '2027-02-10T23:20:20.278Z'];
  const years = 8 * (21 - result.data.grahas.moon.lon * 3/40) + 28 + 8 * (8 + 1)/36;
  assert.equal(Date.parse(boundaries[1]), Date.UTC(1990,4,15,6,30,8) + Math.round(years * 365.25 * 86400000));
  const spans = ['月亮', '太阳', '木星'].map((name, i) => {
    const length = Date.parse(boundaries[i + 1]) - Date.parse(boundaries[i]);
    assert.equal(length, (i + 1) * 8 * 365.25 / 36 * 86400000);
    return `罗睺／${name}[${boundaries[i]}, ${boundaries[i + 1]})`;
  });
  const same = await reprompt({ method: 'vedic', result, question });
  for (const text of [result.prompt.text, same.prompt.text]) assert.ok(text.includes('Yogini ' + spans.join(' → ')));
});

test('全球日月食完整分类、实时时刻及秒界归页，历表不外推', async () => {
  assert.ok(stationModel.startsWith('caelus-' + pkg.dependencies.caelus + '/'));
  assert.ok(eclipseModel.startsWith('caelus-' + pkg.dependencies.caelus + '/'));
  const maxima = indexedEclipses(stationStart, stationEnd - 1)!;
  assert.equal(maxima.length, 913);
  assert.equal(indexedEclipses(stationStart - 1, stationStart), undefined);
  const natal = await calculateAstrolabeIndependentData({ birth });
  const byType = Object.groupBy(maxima, e => e.eclipse);
  const kinds = ['solar_total', 'solar_annular', 'solar_hybrid', 'solar_partial', 'lunar_penumbral', 'lunar_partial', 'lunar_total'];
  assert.deepEqual(Object.keys(byType).sort(), kinds.sort());
  for (const kind of kinds) {
    const group = byType[kind]!;
    const { at } = group[Math.floor(group.length / 2)];
    const second = Math.round(at / 1000) * 1000;
    const realtime = realtimeEclipses(second - 86400000, second + 86400000);
    assert.deepEqual(realtime.map(e => [Math.round(e.at / 1000) * 1000, e.eclipse]), [[second, kind]]);
    const scan = (from: number, to: number) => scanAstrolabePeriod({
      start: new Date(from).toISOString(), end: new Date(to).toISOString(), kinds: ['eclipse'],
    }, birth, natal).events;
    assert.deepEqual(scan(second - 60000, second), []);
    assert.deepEqual(scan(second, second + 60000).map(e => [e.utcTimestamp, e.eclipse]), [[second, kind]]);
  }
});

test('真交点六小时格内极浅双根用三次黄经曲线独立构造，十二分钟折返不得合并', () => {
  const left = Date.parse('2059-08-16T07:48:06Z'), right = Date.parse('2059-08-16T08:00:25Z');
  // 解析速度的两个根分别是 left 和 right。曲线只用于压力测试，不代表这一天的天文数据。
  const day = 86400000, center = (left + right) / 2, half = (right - left) / (2 * day);
  const dt = (t: number) => (t - center) / day;
  const position = (t: number) => 100 + 0.01 * (dt(t) * half * half - dt(t) ** 3 / 3);
  const speed = (t: number) => 0.01 * (half * half - dt(t) ** 2);
  const cuts = absoluteNodeCuts(position, speed, day / 4);
  const split = Date.parse('2059-08-16T08:00:00Z');
  const roots = [...cuts(left - 60000, split), ...cuts(split, right + 60000)];
  assert.deepEqual(roots.map(t => Math.round(t / 1000) * 1000), [left, right]);
  assert.ok(position(right) - position(left) > 0 && position(right) - position(left) < 2e-9);
});

test('校准星历的真交点近距反转跨页不漏，原 2059 年子窗按新月球实测', async () => {
  assert.equal(westernStations('true_node', stationStart, stationEnd), undefined);
  const all = westernStations('true_node', stationStart, stationEnd - 1)!;
  assert.equal(all.length, 10785);
  const natal = await calculateAstrolabeIndependentData({ birth });
  const minute = 60_000;
  const scanPages = (start: number, hours: number) => Array.from({ length: hours }, (_, i) => {
    const at = start + i * 60 * minute;
    return scanAstrolabePeriod({
      start: new Date(at).toISOString(), end: new Date(at + 60 * minute).toISOString(), bodies: ['true_node'], kinds: ['station'],
    }, birth, natal).events;
  }).flat();
  assert.deepEqual(scanPages(Date.UTC(2059,7,16,7), 2).map(e => [e.utcDateTime,e.direction]), [
    ['2059-08-16T07:30:02.000Z','direct'],
  ]);
  const events = scanPages(Date.UTC(1968,11,26,13), 3);
  assert.deepEqual(events.map(e => [e.utcDateTime, e.direction]), [
    ['1968-12-26T13:12:43.000Z', 'direct'], ['1968-12-26T15:25:21.000Z', 'retrograde'],
  ]);
  assert.deepEqual(scanPages(Date.UTC(2084,6,11,2), 2), []);
  const july = scanPages(Date.UTC(2084,6,11,1), 11);
  assert.deepEqual(july.map(e => [e.utcDateTime, e.direction]), [
    ['2084-07-11T01:06:43.000Z', 'retrograde'], ['2084-07-11T11:58:38.000Z', 'direct'],
  ]);
  const narrow = scanPages(Date.UTC(2015,11,18,14), 3);
  assert.deepEqual(narrow.map(e => [e.utcDateTime, e.direction]), [
    ['2015-12-18T14:06:10.000Z', 'direct'], ['2015-12-18T16:13:25.000Z', 'retrograde'],
  ]);
  const shortest = Math.min(...all.slice(1).map((s, i) => s.at - all[i].at));
  assert.ok(Math.abs(shortest - (narrow[1].utcTimestamp - narrow[0].utcTimestamp)) < 1000);
  // 前后半分钟均值抵消极小的差分抖动，独立验证两边走向。
  const mean = (t: number) => Array.from({ length: 61 }, (_, i) =>
    embeddedEphemeris.longitude('true_node', 2440587.5 + (t + (i - 30) * 1000) / 86400000),
  ).reduce((a, b) => a + b) / 61;
  const [low, high] = events.map(e => e.utcTimestamp);
  assert.ok(mean(low - 5 * minute) > mean(low) && mean(low) < mean(high) && mean(high) > mean(high + 5 * minute));
  const [narrowLow, narrowHigh] = narrow.map(e => e.utcTimestamp);
  assert.ok(mean(narrowLow - 5 * minute) > mean(narrowLow) && mean(narrowLow) < mean(narrowHigh) && mean(narrowHigh) > mean(narrowHigh + 5 * minute));
  const [peak, trough] = july.map(e => e.utcTimestamp);
  assert.ok(mean(peak - 5 * minute) < mean(peak) && mean(peak) > mean(trough) && mean(trough) < mean(trough + 5 * minute));
});

test('外部采样器零速同向穿界仍换座，日速先负后正再负保留同格两根', async () => {
  const natal = await calculateAstrolabeIndependentData({ birth });
  const day = 86_400_000, center = Date.UTC(2000, 0, 1, 3);
  const dt = (t: number) => (t - center) / day;
  const period = { start:'2000-01-01T00:00:00Z', end:'2000-01-01T06:00:00Z', bodies:['true_node'] as ['true_node'] };
  const straight = scanAstrolabePeriod({ ...period, kinds:['station','sign_ingress'] }, birth, natal, {
    longitude: (_, t) => 30 + dt(t) ** 3,
    speed: (_, t) => 3 * dt(t) ** 2,
  });
  assert.deepEqual(straight.events.map(e => [e.kind,e.sign,e.direction,e.utcTimestamp]),
    [['sign_ingress','金牛','direct',center]]);
  // 两个解析根相距十二分钟，六小时两端均为负速。
  const h = 6 * 60_000 / day;
  const reversal = scanAstrolabePeriod({ ...period, kinds:['station'] }, birth, natal, {
    longitude: (_, t) => 100 + 0.01 * (h * h * dt(t) - dt(t) ** 3 / 3),
    speed: (_, t) => 0.01 * (h * h - dt(t) ** 2),
  });
  assert.deepEqual(reversal.events.map(e => [e.utcTimestamp, e.direction]),
    [[center - 360_000,'direct'], [center + 360_000,'retrograde']]);
});
