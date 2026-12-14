import assert from 'node:assert/strict';
import { loadMinifiedWorker, scanReference, kinds } from './astrolabe-period-reference';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { astrolabeIndependentInput, astrolabeRangeInput } from '../../src/schemas/index';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import type { Natal } from '../../src/systems/astrolabe-flow';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { DAY_MS as day } from '../../src/systems/astronomy/ephemeris';
import { normalizeDegrees as norm } from '../../src/systems/astronomy/circle-math';
import {
  DEFAULT_ASTROLABE_PERIOD_BODIES as bodies,
  countAstrolabePeriodSamples,
  createRemoteAstrolabePeriodBudget,
  RemoteBudgetError,
  checkRemoteBudget,
} from '../../src/core/worker-budget';
import { calculate, reprompt } from '../../src/core';

type Period = Parameters<typeof scanAstrolabePeriod>[0];
type Body = NonNullable<Period['bodies']>[number];
type Event = ReturnType<typeof scanAstrolabePeriod>['events'][number];

const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
const natal = await calculateAstrolabeIndependentData({ birth });
const example: Period = {
  start: '2026-02-01T00:00:00Z', end: '2026-02-08T00:00:00Z', bodies: bodies.slice(0, 8),
};
const flowAt = (period: Period) => ({
  reference: { kind: 'instant' as const, at: period.start }, techniques: ['transit' as const], period,
});
const fullBudgetChart: Period = { ...example, pageDays: 5, bodies: bodies.slice(0, 10) };
const compatibilityChart: Period = { ...fullBudgetChart, bodies: bodies.filter((body) => body !== 'moon') };
const range = { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z', pageSize: 1 };

test('省略星体与显式使用回传清单同盘，真交点同一格两次停驻均按原秒归页', () => {
  const period: Period = { start: '2010-04-06T00:00:00Z', end: '2010-04-07T00:00:00Z', kinds: ['station'] };
  const implicit = scanAstrolabePeriod(period, birth, natal);
  assert.ok(implicit.bodies.includes('true_node'));
  assert.deepEqual(implicit.events.map(e => [e.moving, e.direction, e.utcDateTime]), [
    ['true_node', 'direct', '2010-04-06T08:02:36.000Z'],
    ['true_node', 'retrograde', '2010-04-06T11:28:31.000Z'],
  ]);
  assert.deepEqual(implicit.events, scanReference(period, birth, natal));
  assert.deepEqual(scanAstrolabePeriod({ ...period, bodies: implicit.bodies }, birth, natal), implicit);
  const withoutNode = implicit.bodies.filter(body => body !== 'true_node');
  assert.deepEqual(scanAstrolabePeriod({ ...period, bodies: withoutNode }, birth, natal).events, []);
  const boundary = implicit.events[1].utcDateTime;
  assert.deepEqual(scanAstrolabePeriod({ ...period, end: boundary }, birth, natal).events, implicit.events.slice(0, 1));
  assert.deepEqual(scanAstrolabePeriod({ ...period, start: boundary }, birth, natal).events, implicit.events.slice(1));
});

test('optimized period events match the unculled scanner across dates and seven-day pages', () => {
  const periods: Period[] = [
    example,
    ...['2055-09-03T04:17:19.000Z', '2025-02-28T16:00:00.000Z'].map(start => ({
      ...compatibilityChart, start, end: new Date(Date.parse(start) + 5 * day).toISOString(),
    })),
    { start: '2025-03-12T00:00:00Z', end: '2025-03-19T00:00:00Z' },
    { start: '2026-02-14T00:00:00Z', end: '2026-02-21T00:00:00Z', bodies: [...example.bodies!] },
    { start: '2025-11-01T00:00:00Z', end: '2025-11-08T00:00:00Z', bodies: ['moon', 'sun', 'mercury', 'saturn'] },
  ];
  const boundary = scanReference(example, birth, natal).find(({ kind }) => kind === 'transit_aspect')!;
  const boundaryScope = {
    ...example,
    start: new Date(boundary.utcTimestamp - 7 * day).toISOString(),
    end: new Date(boundary.utcTimestamp + 7 * day).toISOString(),
    pageDays: 7,
  };
  periods.push(boundaryScope, { ...boundaryScope, cursor: boundary.utcDateTime });
  for (const start of [Date.UTC(1900, 0, 1), Date.UTC(2100, 11, 25), Date.UTC(2025, 2, 27, 13, 20),
    ...Array.from({ length: 24 }, (_, i) => Date.UTC(1902 + 8 * i, (5 * i) % 12, 1 + i % 27, 3 * i % 24, i, 13))]) {
    periods.push({ start: new Date(start).toISOString(), end: new Date(start + 7 * day).toISOString(), bodies: [...bodies] });
  }

  const allEvents: Event[] = [];
  for (const period of periods) {
    const clock = period.start.startsWith('2025-11') ? { ...birth, timezone: undefined, timeZoneId: 'America/New_York' } : birth;
    const actual = scanAstrolabePeriod(period, clock, natal, createAstrolabePeriodCache());
    const expected = scanReference(period, clock, natal);
    assert.deepEqual(actual.events, expected, period.cursor ?? period.start);
    assert.equal(JSON.stringify(actual.events), JSON.stringify(expected), period.cursor ?? period.start);
    allEvents.push(...actual.events);
  }
  const isBoundary = (event: Event) => event.kind === boundary.kind && event.moving === boundary.moving &&
    event.target === boundary.target && event.aspect === boundary.aspect && event.utcTimestamp === boundary.utcTimestamp;
  assert.equal(scanAstrolabePeriod(boundaryScope, birth, natal).events.filter(isBoundary).length, 0);
  assert.equal(scanAstrolabePeriod({ ...boundaryScope, cursor: boundary.utcDateTime }, birth, natal).events.filter(isBoundary).length, 1);
  assert.deepEqual(new Set(allEvents.map(({ kind }) => kind)), new Set(kinds));
  assert.ok(allEvents.some(({ eclipse }) => eclipse === 'lunar_total'));
  assert.ok(allEvents.some(({ eclipse }) => eclipse === 'solar_annular'));
  assert.ok(allEvents.some(({ kind, direction }) => kind === 'station' && direction === 'retrograde'));
  assert.ok(allEvents.some(({ kind, touches }) => kind === 'moon_phase' && touches?.length));
});

test('angular culling preserves exact endpoints, wraparound, and station brackets', () => {
  const wrappedEpoch = Date.parse('2026-02-01T00:00:00Z');
  const wrapSamples = {
    longitude: (body: Body, time: number) => norm((time - wrappedEpoch) / day + (body === 'moon' ? 0 : 180)),
    speed: () => 1,
  };
  const wrapNatal: Natal = {
    ...natal,
    points: [{ id: 'sun', name: '太阳', longitude: 0 }, { id: 'moon', name: '月亮', longitude: 180 }],
    derived: [], angles: [],
    houses: Array.from({ length: 12 }, (_, i) => ({ house: i + 1, longitude: i * 30 })),
  };
  const wrapPeriod: Period = {
    ...example, bodies: ['moon', 'sun'], kinds: ['transit_aspect', 'sky_aspect', 'house_ingress', 'sign_ingress'],
  };
  const wrapped = scanAstrolabePeriod(wrapPeriod, birth, wrapNatal, wrapSamples).events;
  assert.deepEqual(wrapped, scanReference(wrapPeriod, birth, wrapNatal, wrapSamples));
  assert.ok(wrapped.some(({ kind, sign, utcTimestamp }) => kind === 'sign_ingress' && sign === '白羊' && utcTimestamp === wrappedEpoch));
  assert.ok(!wrapped.some(({ moving, aspect, target }) => moving === 'moon' && aspect === 'conjunction' && target === 'moon'));

  const cusp = 177.5121;
  const stationNatal: Natal = {
    ...wrapNatal, points: [{ id: 'sun', name: '太阳', longitude: cusp }],
    houses: wrapNatal.houses.map(({ house, longitude }) => ({ house, longitude: norm(cusp + longitude) })),
  };
  const stationPeriod: Period = {
    start: '2028-01-12T00:00:00Z', end: '2028-01-13T00:00:00Z',
    bodies: ['jupiter'], kinds: ['transit_aspect', 'house_ingress', 'station'],
  };
  const aroundStation = scanAstrolabePeriod(stationPeriod, birth, stationNatal, createAstrolabePeriodCache()).events;
  assert.deepEqual(aroundStation, scanReference(stationPeriod, birth, stationNatal));
  assert.deepEqual(aroundStation.filter(({ kind }) => kind === 'house_ingress').map(({ house }) => house), [1, 12]);
});

test('remote period budget accounts for lunar aspects, other bodies, and the effective page', () => {
  const chartInput = (period: Period) => ({ birth, question: '问题', flow: flowAt(period) });
  const check = (period: Period) => checkRemoteBudget('astrolabe', astrolabeIndependentInput.parse(chartInput(period)));
  assert.throws(() => check(fullBudgetChart), RemoteBudgetError);
  assert.doesNotThrow(() => check(compatibilityChart));
  assert.doesNotThrow(() => check({ ...fullBudgetChart, pageDays: 2 }));
  const atLunarCap: Period = { ...example, pageDays: 3 };
  assert.doesNotThrow(() => check(atLunarCap));
  assert.throws(() => check({ ...atLunarCap, bodies: bodies.slice(0, 9) }), RemoteBudgetError);
  assert.throws(() => check({ ...example, bodies: ['moon'], pageDays: 6 }), RemoteBudgetError);
  assert.throws(() => check(example), RemoteBudgetError);

  const nonAspects: Period = {
    start: example.start, end: new Date(Date.parse(example.start) + 56 * day).toISOString(),
    kinds: ['sign_ingress', 'house_ingress', 'station'],
  };
  assert.throws(() => check(nonAspects), RemoteBudgetError);
  assert.doesNotThrow(() => check({ ...nonAspects, pageDays: 4 }));
  assert.doesNotThrow(() => check({ ...nonAspects, end: '2026-02-05T00:00:00Z' }));
  assert.doesNotThrow(() => check({ ...nonAspects, kinds: ['moon_phase', 'eclipse'] }));
  assert.doesNotThrow(() => check({ ...nonAspects, cursor: '2026-03-22T00:00:00Z', end: '2026-03-24T00:00:00Z' }));
  assert.throws(() => checkRemoteBudget('astrolabe', { ...chartInput(fullBudgetChart), flow: { ...flowAt(fullBudgetChart), techniques: ['transit', 'astrocartography'] } }), RemoteBudgetError);
  const withReturn = (kinds: Period['kinds']) => checkRemoteBudget('astrolabe', {
    birth, flow: { ...flowAt({ ...example, pageDays: 1, bodies: ['sun', 'moon', 'mercury'], kinds }), techniques: ['transit', 'solar-return'] },
  });
  assert.doesNotThrow(() => withReturn(['transit_aspect']));
  assert.throws(() => withReturn(['eclipse']), RemoteBudgetError);
  assert.equal(astrolabeIndependentInput.safeParse(chartInput({ ...nonAspects, pageDays: 56 })).success, false);
  assert.equal(astrolabeRangeInput.safeParse({ ...chartInput(example), range }).success, false);
});

test('period cold sample guards charge distinct body and JD up to each exact cap', () => {
  for (const [civil, asteroids, aspects, cap] of [
    [true, true, 'lunar', 2600], [false, true, 'planetary', 4200], [true, false, undefined, 4200],
    [false, false, 'lunar', 6200], [false, false, 'planetary', 7000], [false, false, undefined, 7600],
  ] as const) {
    const budget = createRemoteAstrolabePeriodBudget(civil, asteroids, aspects);
    const sample = countAstrolabePeriodSamples(budget);
    budget.charge(cap - 171);
    sample('mars', 2451545);
    sample('mars', 2451545);
    sample('mars', 2451546);
    assert.equal(budget.used, cap - 11);
    assert.throws(() => sample('sun', 2451546), RemoteBudgetError);
    assert.equal(budget.used, cap + 1);
    const exact = createRemoteAstrolabePeriodBudget(civil, asteroids, aspects);
    exact.charge(cap);
    assert.equal(exact.used, cap);
    assert.throws(() => exact.charge(1), RemoteBudgetError);
  }
});

test('minified Worker bounds fresh ephemeris windows and warm requests', async (t) => {
  const { default: worker } = await loadMinifiedWorker();
  const bench = globalThis as typeof globalThis & { freshPeriodBenchmark?: boolean; lastPeriodWeight?: number };
  t.after(() => { delete bench.freshPeriodBenchmark; delete bench.lastPeriodWeight; });
  const { env } = await import('./ephemeris-fixtures');
  function request(method: 'astrolabe' | 'astrolabe-range', period: Period, options: { monthReference?: boolean; timeZoneId?: string; birthYear?: number } = {}) {
    const flow = { ...flowAt(period), ...(options.monthReference ? { reference: { kind: 'month', year: 2025, month: 3 } } : {}) };
    const clock = { ...birth, year: options.birthYear ?? birth.year,
      ...(options.timeZoneId ? { timezone: undefined, timeZoneId: options.timeZoneId } : {}) };
    return new Request('https://local/api/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      method, input: { birth: clock, question: '问题', flow, ...(method === 'astrolabe-range' ? { range } : {}), prompt: { eventDetail: 'full' } },
    }) });
  }
  const measure = async (req: Request, keepBody = false) => {
    const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
    const start = performance.now(), cpuStart = cpuUsage();
    const response = await worker.fetch(req, env);
    const elapsed = cpuUsage(cpuStart);
    const result = { status: response.status, cpu: (elapsed.user + elapsed.system) / 1_000, wall: performance.now() - start };
    const body = await response.arrayBuffer();
    return { ...result, body: keepBody ? body : undefined };
  };
  const shift = (period: Period, start: number): Period => ({ ...period, start: new Date(start).toISOString(),
    end: new Date(start + (period.pageDays ?? 7) * day).toISOString() });
  const scenarios = [
    { name: 'two-day all-body aspect chart', method: 'astrolabe', period: { ...example, bodies: [...bodies], pageDays: 2 } },
    { name: 'five-day chart without Moon aspects', method: 'astrolabe', period: compatibilityChart },
    { name: 'four-day all-body ingress and station chart', method: 'astrolabe', period: { ...example, bodies: [...bodies], pageDays: 4,
      kinds: ['sign_ingress', 'house_ingress', 'station'] } },
    { name: 'one-day all-body aspect range', method: 'astrolabe-range', period: { ...example, bodies: [...bodies], pageDays: 1 } },
    { name: 'one-day all-body aspect chart with IANA time zone', method: 'astrolabe', period: { ...example, bodies: [...bodies], pageDays: 1 },
      timeZoneId: 'America/New_York' },
    { name: 'three-day eight-body aspect chart at 24 body-days', method: 'astrolabe', period: { ...example, pageDays: 3 } },
  ] satisfies Array<{ name: string; method: 'astrolabe' | 'astrolabe-range'; period: Period; timeZoneId?: string }>;
  const eclipse = { start: '2025-03-14T00:00:00Z', end: '2025-03-15T00:00:00Z', pageDays: 1, kinds: ['moon_phase', 'eclipse'] } satisfies Period;
  const warmup = { ...eclipse, start: '2026-03-03T00:00:00Z', end: '2026-03-04T00:00:00Z' };
  // Warm the ephemeris routines as well as the request handler. Repeating a
  // single date mostly exercises cache hits and leaves fresh root paths cold.
  bench.freshPeriodBenchmark = true;
  for (let i = 0; i < 24; i++) {
    for (const { method, period, timeZoneId } of scenarios) {
      const window = shift(period, Date.UTC(1990 + i % 10, i % 12, 10, 12, i));
      await measure(request(method, window, { monthReference: true, timeZoneId }));
    }
    await measure(request('astrolabe-range', warmup));
  }
  const summarize = (samples: Array<{ cpu: number; wall: number }>) => {
    const cpu = samples.map((sample) => sample.cpu).sort((a, b) => a - b);
    const wall = samples.map((sample) => sample.wall).sort((a, b) => a - b);
    const median = Math.floor(samples.length / 2), p90 = Math.floor((samples.length - 1) * .9);
    return { median: cpu[median], p90: cpu[p90], max: cpu.at(-1)!, wall: wall[median] };
  };
  const describe = (stats: ReturnType<typeof summarize>) =>
    `median ${stats.median.toFixed(3)} ms, p90 ${stats.p90.toFixed(3)} ms, max ${stats.max.toFixed(3)} ms CPU, median ${stats.wall.toFixed(3)} ms wall`;
  for (const [index, { name, method, period, timeZoneId }] of scenarios.entries()) {
    bench.freshPeriodBenchmark = true;
    const windows = Array.from({ length: 21 }, (_, i) => shift(period, Date.UTC(1902 + i * 9, (i + index * 3) % 12, 2 + index, 4, i, 19)));
    const fresh = [], accepted: Period[] = [];
    let maxWeight = 0;
    const clock = timeZoneId ? { ...birth, timezone: undefined, timeZoneId } : birth;
    const source = timeZoneId ? await calculateAstrolabeIndependentData({ birth: clock }) : natal;
    for (const window of windows) {
      delete bench.lastPeriodWeight;
      const sample = await measure(request(method, window, { timeZoneId }), true);
      assert.equal(sample.status, 200, `${name}: ${window.start}`);
      const response = JSON.parse(new TextDecoder().decode(sample.body!));
      const chart = method === 'astrolabe-range' ? response.data.branches[0].first : response.data;
      assert.deepEqual(chart.flow.period.events, scanReference(window, clock, source), window.start);
      assert.ok(Number(bench.lastPeriodWeight) > 0);
      maxWeight = Math.max(maxWeight, Number(bench.lastPeriodWeight));
      fresh.push(sample); accepted.push(window);
      if (window.start.startsWith('1911-02-02') || window.start.startsWith('2055-09-03')) {
        assert.equal(sample.status, 200);
        t.diagnostic(`${window.start}: HTTP ${sample.status}, ${sample.cpu.toFixed(3)} ms fresh CPU`);
      }
    }
    assert.equal(accepted.length, 21, name);
    t.diagnostic(`${name} cold max weight ${maxWeight}`);
    if (period === compatibilityChart) assert.ok(maxWeight <= 7000);
    bench.freshPeriodBenchmark = false;
    const warmWindow = accepted[0];
    await measure(request(method, warmWindow, { timeZoneId }));
    const warm = [];
    for (let i = 0; i < 21; i++) {
      const sample = await measure(request(method, warmWindow, { timeZoneId }));
      assert.equal(sample.status, 200);
      warm.push(sample);
    }
    const coldStats = summarize(fresh), warmStats = summarize(warm);
    t.diagnostic(`${name} (${accepted.length}/${windows.length} admitted): fresh ${describe(coldStats)}; warm ${describe(warmStats)}`);
    const freshP90BudgetMs = process.env.CI ? 25 : 10;
    const warmP90BudgetMs = process.env.CI ? 20 : 8;
    assert.ok(coldStats.p90 < freshP90BudgetMs, `${name}: ${coldStats.p90.toFixed(3)} ms fresh p90 CPU`);
    assert.ok(warmStats.p90 < warmP90BudgetMs, `${name}: ${warmStats.p90.toFixed(3)} ms warm p90 CPU`);
  }
  bench.freshPeriodBenchmark = true;
  assert.equal((await measure(request('astrolabe', fullBudgetChart))).status, 422);
  const compatible = shift(compatibilityChart, Date.parse('2025-02-28T16:00:00Z'));
  for (const [name, req] of [
    ['existing five-day compatibility window', request('astrolabe', compatible, { monthReference: true })],
    ['documented one-day lunar eclipse range', request('astrolabe-range', eclipse)],
  ] as const) {
    const sample = await measure(req);
    assert.equal(sample.status, 200, name);
    t.diagnostic(`${name}: ${sample.cpu.toFixed(3)} ms fresh CPU, ${sample.wall.toFixed(3)} ms wall`);
  }
  const dense = shift({ ...example, pageDays: 2, bodies: [...bodies] }, Date.parse('2025-03-13T12:00:00Z'));
  assert.doesNotThrow(() => checkRemoteBudget('astrolabe', { birth, flow: flowAt(dense) }));
  const denseResult = await measure(request('astrolabe', dense), true);
  assert.equal(denseResult.status, 200);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(denseResult.body!)).data.flow.period.events, scanReference(dense, birth, natal));
  const veryDense = shift(dense, Date.parse('2025-04-04T12:00:00Z'));
  assert.doesNotThrow(() => checkRemoteBudget('astrolabe', { birth, flow: flowAt(veryDense) }));
  const recoveredTwoDays = await measure(request('astrolabe', veryDense), true);
  assert.equal(recoveredTwoDays.status, 200);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(recoveredTwoDays.body!)).data.flow.period.events, scanReference(veryDense, birth, natal));
  t.diagnostic(`${veryDense.start} recovered cold weight ${bench.lastPeriodWeight}`);
  const denseWithoutMoon = shift(compatibilityChart, Date.parse('1944-03-30T22:10:00Z'));
  const oldDense = await measure(request('astrolabe', denseWithoutMoon, { birthYear: 1924 }), true);
  assert.equal(oldDense.status, 200);
  const birth1924 = { ...birth, year: 1924 };
  const natal1924 = await calculateAstrolabeIndependentData({ birth: birth1924 });
  assert.deepEqual(JSON.parse(new TextDecoder().decode(oldDense.body!)).data.flow.period.events,
    scanReference(denseWithoutMoon, birth1924, natal1924));
  const denseFiveDays = shift(compatibilityChart, Date.parse('1944-06-18T22:10:00Z'));
  assert.doesNotThrow(() => checkRemoteBudget('astrolabe', { birth: birth1924, flow: flowAt(denseFiveDays) }));
  const recovered = await measure(request('astrolabe', denseFiveDays, { birthYear: 1924 }), true);
  assert.equal(recovered.status, 200);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(recovered.body!)).data.flow.period.events,
    scanReference(denseFiveDays, birth1924, natal1924));
  const crowdedFiveDays = shift(compatibilityChart, Date.parse('1946-03-10T22:10:00Z'));
  assert.doesNotThrow(() => checkRemoteBudget('astrolabe', { birth: birth1924, flow: flowAt(crowdedFiveDays) }));
  const doubleCrossing = await measure(request('astrolabe', crowdedFiveDays, { birthYear: 1924 }), true);
  assert.equal(doubleCrossing.status, 200);
  const rows = scanReference(crowdedFiveDays, birth1924, natal1924);
  assert.equal(rows.filter(row => row.kind === 'sky_aspect' && row.moving === 'jupiter' && row.target === 'true_node').length, 0);
  assert.equal(rows.length, 6);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(doubleCrossing.body!)).data.flow.period.events, rows);
  t.diagnostic(`${crowdedFiveDays.start} recovered cold weight ${bench.lastPeriodWeight}`);
  // 保留原窗。校准后木星与真交点不再越过目标角，另列两组确有往返的五日窗。
  for (const [first, planet, times] of [
    ['1905-09-09T22:10:00Z', 'uranus', ['1905-09-10T03:25:30.000Z','1905-09-13T13:24:36.000Z']],
    ['1948-01-20T22:10:00Z', 'saturn', ['1948-01-21T03:07:35.000Z','1948-01-25T09:48:48.000Z']],
  ] as const) {
    const period = shift(compatibilityChart, Date.parse(first));
    const expected = scanReference(period, birth1924, natal1924);
    const actual = await measure(request('astrolabe', period, { birthYear:1924 }), true);
    assert.equal(actual.status, 200);
    assert.deepEqual(expected.filter(e => e.kind === 'sky_aspect' && e.moving === planet && e.target === 'true_node').map(e => e.utcDateTime), times);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(actual.body!)).data.flow.period.events, expected);
  }
  // 全历元日移扫描中出现的密集边界，特别是多个目标同时逼近半秒舍入边界。
  for (const [dayStart, source, b, n] of [
    ['1939-01-05T12:00:00Z', veryDense, birth, natal],
    ['1941-05-10T12:00:00Z', veryDense, birth, natal],
    ['1974-03-05T22:10:00Z', crowdedFiveDays, birth1924, natal1924],
    ['2011-10-24T22:10:00Z', crowdedFiveDays, birth1924, natal1924],
  ] as const) {
    const window = shift(source, Date.parse(dayStart));
    const observed = await measure(request('astrolabe', window, { birthYear: b.year }), true);
    assert.equal(observed.status, 200, dayStart);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(observed.body!)).data.flow.period.events,
      scanReference(window, b, n), dayStart);
    t.diagnostic(`${dayStart} cold weight ${bench.lastPeriodWeight}`);
  }
  const options = { includeAsteroids: true, houseSystem: 'placidus', termsMode: 'ptolemaic', lotOfFortuneMode: 'ptolemy-constant' } as const;
  const slow: Body[] = ['mars', 'saturn', 'uranus'];
  const outer: Body[] = [...slow, 'jupiter', 'neptune', 'mercury'];
  for (const [timeZoneId, year, cases] of [
    ['Asia/Shanghai', 1924, [
      ['2025-04-04', 7, slow],
      ['2025-04-04', 2, ['moon', ...slow, 'jupiter', 'neptune']],
      ['2025-04-04', 4, outer],
      ['2025-04-04', 3, [...outer, 'true_node']],
    ]],
    // 早期日移审计在纽约窄档位触限的全部页面；固定输入，不存预期事件。
    ['America/New_York', 1990, [
      '1901-04-03', '1901-04-11', '1907-07-31', '1911-07-11', '1912-07-14', '1916-07-21', '1917-09-30',
      '1920-04-18', '1923-04-07', '1923-05-07', '1926-02-12', '1926-10-27', '1936-04-21', '1937-07-12',
      '1938-09-04', '1939-01-05', '1939-05-18', '1939-09-27', '1941-05-10', '1943-07-17', '1944-03-17', '1946-03-13',
      '1949-03-14', '1952-08-12', '1952-10-03', '1953-10-15', '1954-01-04', '1955-01-08', '1955-08-24',
      '1958-03-27', '1959-10-24', '1962-09-06', '1963-11-07', '1964-12-06', '1966-09-14', '1970-01-03',
      '1972-09-22', '1975-10-04', '1979-11-11', '1981-03-28', '1983-06-24', '1984-11-08', '1988-06-21',
      '1989-07-25', '1991-11-12', '1993-05-21', '1993-10-30', '1994-06-08', '1998-03-04', '1999-11-04',
      '2002-01-28', '2005-12-30', '2010-12-20', '2012-01-22', '2015-02-25', '2025-04-20', '2032-07-15',
      '2038-01-05', '2043-06-29', '2048-05-27', '2051-10-26', '2058-01-17', '2059-08-22', '2060-12-14',
      '2063-09-21', '2065-03-14', '2066-08-20', '2068-10-17', '2070-05-03', '2071-04-29', '2075-03-02',
      '2075-12-30', '2076-03-31', '2080-03-23', '2087-09-22', '2089-05-09', '2093-07-30', '2094-09-30',
      '2095-09-20', '2095-12-26', '2097-02-03', '2097-04-11', '2097-07-08', '2098-05-30', '2098-07-27',
      '2100-10-25',
    ].map(date => [date, 1, bodies] as const)],
  ] as const) {
    const b = { ...birth, year, timezone: undefined, timeZoneId };
    const source = await calculateAstrolabeIndependentData({ birth: b, options });
    let maxWeight = 0;
    for (const [date, pageDays, selected] of cases) {
      const p = shift({ ...example, bodies: [...selected], pageDays }, Date.parse(date + 'T12:00:00Z'));
      const input = { birth: b, options, question: '问题', flow: flowAt(p), prompt: { eventDetail: 'full' } };
      delete bench.lastPeriodWeight;
      const sample = await measure(new Request('https://local/api/calculate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'astrolabe', input }),
      }), true);
      const label = `${timeZoneId} asteroids ${date} ${pageDays}d`;
      assert.equal(sample.status, 200, label);
      assert.ok(Number(bench.lastPeriodWeight) > 0 && Number(bench.lastPeriodWeight) <= 2600);
      const actual = JSON.parse(new TextDecoder().decode(sample.body!)).data.flow.period.events;
      assert.deepEqual(actual, scanReference(p, b, source), label);
      if (date === '1944-03-17') {
        assert.equal(actual.length, 17);
        const simultaneous = (actual as Event[]).filter(e => e.utcDateTime === '1944-03-17T20:31:29.000Z');
        assert.ok(simultaneous.some(e => e.kind === 'house_ingress' && e.moving === 'moon' && e.house === 10));
        assert.ok(simultaneous.some(e => e.kind === 'transit_aspect' && e.moving === 'moon' && e.target === 'mc'));
        assert.ok((actual as Event[]).some(e => e.kind === 'sky_aspect' && e.moving === 'uranus' &&
          e.target === 'true_node' && e.utcDateTime === '1944-03-18T01:49:16.000Z'));
      }
      maxWeight = Math.max(maxWeight, Number(bench.lastPeriodWeight));
    }
    t.diagnostic(`${timeZoneId} asteroids ${cases.length} cold windows max weight ${maxWeight}`);
  }
});

const vedicBaseBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 12,
  minute: 0,
  second: 0,
  timezone: 8,
  latitude: 39.9042,
  longitude: 116.4074,
} as const;

test('印占支持本地 1900/2100 年跨相邻 UTC 年边界的出生时刻计算与追问，仍拒绝超界本地年份', async () => {
  const referenceTime = '2026-06-15T12:00:00Z';
  const boundaryCases = [
    {
      label: '1900-01-01 00:30 +08:00 -> 1899-12-31T16:30:00.000Z',
      birth: { ...vedicBaseBirth, year: 1900, month: 1, day: 1, hour: 0, minute: 30, timezone: 8 },
      expectedUtc: '1899-12-31T16:30:00.000Z',
    },
    {
      label: '2100-12-31 23:30 -05:00 -> 2101-01-01T04:30:00.000Z',
      birth: { ...vedicBaseBirth, year: 2100, month: 12, day: 31, hour: 23, minute: 30, timezone: -5 },
      expectedUtc: '2101-01-01T04:30:00.000Z',
    },
  ] as const;

  for (const item of boundaryCases) {
    const input = { birth: item.birth, referenceTime, question: '整体运势' };
    const result = await calculate('vedic', input);
    assert.equal(result.data.basis.utcDateTime, item.expectedUtc, item.label);
    assert.ok(Number.isFinite(result.data.lagna.lon), item.label);
    assert.ok(Number.isFinite(result.data.shadbala.ranking[0]?.totalVirupas), item.label);

    const saved = JSON.parse(JSON.stringify(result));
    const followedUp = await reprompt({ method: 'vedic', result: saved, question: '追问大运与行星力量' });
    assert.match(followedUp.prompt.text, /追问大运与行星力量/);

    saved.data.lagna.lon = (saved.data.lagna.lon + 10) % 360;
    await assert.rejects(
      () => reprompt({ method: 'vedic', result: saved, question: '篡改后追问' }),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REPROMPT_SNAPSHOT_TAMPERED',
    );
  }

  for (const invalidYear of [1899, 2101]) {
    await assert.rejects(
      () => calculate('vedic', { birth: { ...vedicBaseBirth, year: invalidYear }, referenceTime, question: '边界拒绝' }),
      /1900 至 2100/,
    );
  }
});
