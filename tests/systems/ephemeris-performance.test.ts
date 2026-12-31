import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/calculate';
import { packRepromptToken } from '../../src/core/compact';
import worker from '../../src/worker';
import { DEFAULT_ASTROLABE_PERIOD_BODIES, REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';
import { cpuPercentiles } from './cpu-percentiles';
import {
  currentTime, exactClock, birth, unknownBirth, location, env, post, request, date,
  aucklandBirth, shanghaiSkyBirth, shanghaiRangeStart, success, failure, readRebuildRecipe, encodeRebuildRecipe,
  loadMinifiedWorker, measureCpuWindows, measureWarmCpu, WORKER_CPU_BUDGET_MS,
} from './ephemeris-fixtures';

test('all-system Minglu meets the warm CPU budget with rotating births and fresh reference times', async (t) => {
  const minified = await loadMinifiedWorker();
  const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
  const cpuScope = process.threadCpuUsage ? 'main-thread CPU' : 'process CPU';
  const start = Date.parse(currentTime);
  const rotatingBirths = 28;
  let requestIndex = 0;
  async function sampleWindow(detailMode: 'compact' | 'full', warmup = 0) {
    const cpuSamples: number[] = [];
    for (let i = 0; i < warmup + 72; i++) {
      const instant = new Date(start + requestIndex++ * 1_000).toISOString();
      const input = {
        question: '请说明重点', currentTime: instant, referenceTime: instant,
        birth: { year: 1990, month: 5, day: 1 + i % rotatingBirths, timeZoneId: 'Asia/Shanghai', clock: exactClock },
        gender: 'female', location: { latitude: 31.2, longitude: 121.5 }, include: { all: true }, prompt: { detailMode },
      };
      const request = post('/api/calculate', { method: 'minglu', input, responseMode: 'compact' });
      const cpuStart = cpuUsage();
      const response = await minified.fetch(request, env);
      const { user, system } = cpuUsage(cpuStart);
      if (i >= warmup) cpuSamples.push((user + system) / 1_000);
      if (response.status !== 200) assert.equal(response.status, 200, await response.clone().text());
      await response.arrayBuffer();
    }
    return cpuPercentiles(cpuSamples);
  }
  for (const detailMode of ['compact', 'full'] as const) {
    // Warm every birth before measuring while keeping a fresh clock on every request.
    const label = `Minglu rotating births, ${detailMode} detail, 72 HTTP 200 responses per window, ${cpuScope}`;
    const p95BudgetMs = process.env.CI ? WORKER_CPU_BUDGET_MS : 15;
    const sample = await measureCpuWindows(t, label, async warmup => ({
      cpu: await sampleWindow(detailMode, warmup),
    }), 2 * rotatingBirths, 'p95', p95BudgetMs);
    assert.ok(sample.p50 < WORKER_CPU_BUDGET_MS, label);
    assert.ok(sample.p95 < p95BudgetMs, label);
  }
});

test('warm CPU sampling always measures three spaced windows and gates their median', async (t) => {
  for (const { label, medians, failure } of [
    { label: 'one slow window', medians: [9, 14, 8] },
    { label: 'a single fast window cannot hide regression', medians: [10, 10, 9], failure: /was 10\.000 ms$/ },
    { label: 'reports the median', medians: [13, 11, 12], failure: /was 12\.000 ms$/ },
  ]) {
    await t.test(label, async (child) => {
      child.mock.timers.enable({ apis: ['setTimeout'] });
      let median = medians[0];
      let requests = 0;
      child.mock.method(process, process.threadCpuUsage ? 'threadCpuUsage' : 'cpuUsage', (previous?: NodeJS.CpuUsage) => ({
        user: previous ? median * 1_000 : 0,
        system: 0,
      }));
      const measured = measureWarmCpu(child, label, async () => {
        requests++;
        return new Response(null);
      }, 200, 5, 10);
      const outcome = measured.then(() => undefined, (error: unknown) => error);
      const flushSamples = () => new Promise<void>((resolve) => setImmediate(resolve));
      await flushSamples();
      assert.equal(requests, 12);
      for (const nextMedian of medians.slice(1)) {
        const before = requests;
        median = nextMedian;
        child.mock.timers.tick(149);
        await flushSamples();
        assert.equal(requests, before);
        child.mock.timers.tick(1);
        await flushSamples();
        assert.equal(requests, before + 7);
      }
      child.mock.timers.tick(150);
      await flushSamples();
      assert.equal(requests, 12 + 7 * (medians.length - 1));
      const error = await outcome;
      if (failure) {
        assert.ok(error instanceof assert.AssertionError);
        assert.match(error.message, failure);
      } else {
        assert.equal(error, undefined);
      }
    });
  }
});

test('minified Worker rejects oversized or expensive workloads and serves bounded pages within the warm CPU budget', async (t) => {
  const minified = await loadMinifiedWorker();
  const base = { question: '今年事业如何', currentTime, gender: 'female' };
  const auckland = { ...unknownBirth, timezone: undefined, timeZoneId: 'Pacific/Auckland', timeStandard: 'true-solar', longitude: 174.76 };
  const ziwei = { ...base, birth: unknownBirth };
  const timeline = { ...ziwei, referenceTime: currentTime, includeTimeline: true };
  const daily = { ...ziwei, birth: auckland, dailyRange: { startDate: '2026-07-01', endDate: '2026-07-31' } };
  const minglu = { ...base, birth: { ...unknownBirth, timezone: undefined, timeZoneId: 'Asia/Shanghai' }, include: { all: true }, location };
  const qizheng = { ...base, birth: { ...location, year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, timezone: 8 },
    range: { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:25:18Z', pageSize: 30 },
    flow: { kind: 'day', year: 2026, month: 6, day: 15 } };
  const send = (method: string, input: unknown, responseMode = 'full') =>
    minified.fetch(post('/api/calculate', { method, input, responseMode }), env);
  for (const [method, input, message] of [
    ['ziwei', timeline, /关闭 includeTimeline/u],
    ['ziwei', { ...timeline, birth: { ...auckland, clock: { kind: 'shichen', index: 7 } } }, /关闭 includeTimeline/u],
    ['ziwei', daily, /最多 3 天/u],
    ['ziwei', { ...ziwei, dailyRange: { preset: 'week' } }, /最多 3 天/u],
    ['ziwei', { ...ziwei, dailyRange: { preset: 'month' } }, /最多 3 天/u],
    ['minglu', minglu, /选定出生时辰/u],
    ['qizheng-range', qizheng, /最多 6 秒/u],
    ['qizheng-range', { ...qizheng, gender: undefined }, /最多 6 秒/u],
  ] as const) {
    for (const mode of ['full', 'compact']) {
      await failure(await send(method, input, mode), 422, 'REMOTE_BUDGET_EXCEEDED', message);
    }
  }
  // Local calculation still allows the full timeline that cannot be sent back through HTTP.
  const fullTimeline = await calculate('ziwei', timeline);
  assert.ok(Buffer.byteLength(JSON.stringify(fullTimeline)) > 1024 * 1024);

  await measureWarmCpu(t, 'Ziwei unknown timing rejection', () => send('ziwei', timeline), 422);
  await measureWarmCpu(t, 'Ziwei Auckland 31-day rejection', () => send('ziwei', daily), 422);
  await measureWarmCpu(t, 'Minglu Shanghai all-on rejection', () => send('minglu', minglu, 'compact'), 422);
  await measureWarmCpu(t, 'Qizheng 30-second flow rejection', () => send('qizheng-range', qizheng), 422);

  const shortDaily = { ...ziwei, dailyRange: { startDate: '2026-07-01', endDate: '2026-07-03' } };
  await measureWarmCpu(t, 'Ziwei fixed-offset unknown three-day range', () => send('ziwei', shortDaily), 200);
  await measureWarmCpu(t, 'Ziwei Auckland exact three-day range',
    () => send('ziwei', { ...shortDaily, birth: { ...auckland, clock: exactClock } }), 200);
  const qizhengPage = { ...qizheng, range: { ...qizheng.range, pageSize: 6 } };
  await measureWarmCpu(t, 'Qizheng six-second range with flow and gender', () => send('qizheng-range', qizhengPage), 200);
  const lastPage = await success(await send('qizheng-range', { ...qizheng, range: { ...qizheng.range, pageSize: undefined, cursor: 27 } }));
  assert.equal(lastPage.data.range.endIndex - lastPage.data.range.startIndex, 3);
});

test('minified Worker verifies Minglu d2 timing modes before rendering in auto under the warm CPU budget', async (t) => {
  const minified = await loadMinifiedWorker();
  const method = 'minglu';
  const question = '2029年事业如何？';
  const input = { question, currentTime, birth, location, referenceTime: currentTime, gender: 'male',
    include: { all: true }, prompt: { detailMode: 'full' } };
  const send = (repromptToken: string) => minified.fetch(post('/api/prompt', { repromptToken, question, currentTime }), env);
  const expected = await success(await minified.fetch(post('/api/calculate', { method, input }), env));
  for (const mode of ['months', 'natal', 'years', 'days'] as const) {
    const result = await calculate(method, input, undefined, { timingMode: mode });
    const token = await packRepromptToken(result, 4096);
    assert.equal(readRebuildRecipe(token).timingMode, mode);
    assert.equal((await success(await send(token))).prompt.text, expected.prompt.text);
    await measureWarmCpu(t, `Minglu minified d2 ${mode} to auto`, () => send(token), 200, 8, WORKER_CPU_BUDGET_MS);
    const recipe = readRebuildRecipe(token);
    for (const edited of [
      { ...recipe, timingMode: mode === 'months' ? 'years' : 'months' },
      { ...recipe, timingMode: undefined },
      { ...recipe, timingMode: 'auto' },
      { ...recipe, data: { markdown: '伪造盘面' } },
      { ...recipe, input: { ...recipe.input, birth: { ...recipe.input.birth, day: 16 } } },
    ]) {
      await failure(await send(encodeRebuildRecipe(edited)), 400, 'REPROMPT_TOKEN_INVALID');
    }
  }
});

test('minified Worker limits unknown-time Minglu and natal ranges', async (t) => {
  const minified = await loadMinifiedWorker();
  const send = (method: string, input: unknown, responseMode = 'compact') =>
    minified.fetch(post('/api/calculate', { method, input, responseMode }), env);
  const base = { question: '今年事业如何', currentTime, gender: 'female' };
  const minglu = { ...base, birth: unknownBirth };
  const r3 = { ...base, birth: { ...unknownBirth, month: 5 }, question: '明年三月的事业与求职',
    include: { all: true }, location: { latitude: 31.2, longitude: 121.5 }, outputLanguage: 'en' };
  const baziOnly = { ...minglu, include: { ziwei: false } };
  const atShichen = { ...r3, birth: { ...unknownBirth, clock: { kind: 'shichen', index: 4 } } };
  const variable = { ...baziOnly, birth: { ...unknownBirth, timezone: undefined, timeZoneId: 'Asia/Shanghai' } };
  await measureWarmCpu(t, 'Minglu unknown June default full', () => send('minglu', minglu, 'full'), 200);
  await measureWarmCpu(t, 'Minglu unknown June default compact', () => send('minglu', minglu), 200);
  await measureWarmCpu(t, 'Minglu unknown May all compact', () => send('minglu', r3), 200);
  const original = await success(await send('minglu', r3));
  assert.match(original.repromptToken, /^mingyu:v2:d2:/u);
  await measureWarmCpu(t, 'Minglu unknown June BaZi-only compact', () => send('minglu', baziOnly), 200);
  await measureWarmCpu(t, 'Minglu shichen all compact', () => send('minglu', atShichen), 200);
  await failure(await send('minglu', variable), 422, 'REMOTE_BUDGET_EXCEEDED', /IANA 时区/u);
  await measureWarmCpu(t, 'Minglu IANA unknown BaZi-only compact', () => send('minglu', variable), 422);
  const solar = { ...baziOnly, birth: { ...unknownBirth, timeStandard: 'true-solar', longitude: 121.5 } };
  await failure(await send('minglu', solar), 422, 'REMOTE_BUDGET_EXCEEDED', /真太阳时/u);
  await measureWarmCpu(t, 'Minglu true-solar unknown BaZi-only compact', () => send('minglu', solar), 422);

  const asteroidRange = { question: base.question, currentTime,
    birth: { ...shanghaiSkyBirth, useTrueSolarTime: true }, options: { includeAsteroids: true },
    range: { start: shanghaiRangeStart, end: '1990-05-15T05:30:10Z', pageSize: 10 },
  };
  await failure(await send('astrolabe-range', asteroidRange), 422, 'REMOTE_BUDGET_EXCEEDED', /最多 4 秒/u);
  await measureWarmCpu(t, 'Astrolabe Shanghai true-solar asteroids 10 seconds', () => send('astrolabe-range', asteroidRange), 422);
  await failure(await send('astrolabe-range', { ...asteroidRange, range: { ...asteroidRange.range, pageSize: 5 } }),
    422, 'REMOTE_BUDGET_EXCEEDED', /最多 4 秒/u);
  const asteroidPage = { ...asteroidRange, range: { ...asteroidRange.range, pageSize: 4 } };
  await measureWarmCpu(t, 'Astrolabe Shanghai true-solar asteroids 4 seconds', () => send('astrolabe-range', asteroidPage), 200);
  assert.equal((await success(await send('astrolabe-range', asteroidPage, 'full'))).data.range.endIndex, 4);

  const midnight = { question: base.question, currentTime,
    birth: { ...date, month: 6, hour: 23, minute: 59, second: 45, timezone: 8, ...location },
    range: { start: '1990-06-15T23:59:45+08:00', end: '1990-06-16T00:00:15+08:00', pageSize: 30 },
  };
  await failure(await send('qizheng-range', midnight), 422, 'REMOTE_BUDGET_EXCEEDED', /最多 12 秒/u);
  await measureWarmCpu(t, 'Qizheng fixed midnight 30 seconds', () => send('qizheng-range', midnight), 422);
  const midnightPage = { ...midnight, range: { ...midnight.range, pageSize: 12 } };
  await measureWarmCpu(t, 'Qizheng fixed 23:59:45 12 seconds', () => send('qizheng-range', midnightPage), 200);
  const crossingPage = { ...midnightPage, range: { ...midnightPage.range, cursor: 10 } };
  await measureWarmCpu(t, 'Qizheng fixed cross-midnight 12 seconds', () => send('qizheng-range', crossingPage), 200);
  const first = await success(await send('qizheng-range', midnightPage, 'full'));
  assert.equal(first.data.range.startIndex, 0);
  assert.equal(first.data.range.endIndex, 12);
  const crossing = await success(await send('qizheng-range', crossingPage, 'full'));
  assert.equal(crossing.data.range.startIndex, 10);
  assert.equal(crossing.data.range.endIndex, 22);
  for (const { range } of [midnightPage, crossingPage]) {
    await failure(await send('qizheng-range', { ...midnight, range: { ...range, pageSize: 13 } }),
      422, 'REMOTE_BUDGET_EXCEEDED', /最多 12 秒/u);
  }
});

test('minified Worker rejects over-budget workloads and caps fixed-offset natal pages', async (t) => {
  const minified = await loadMinifiedWorker();
  const base = { question: '今年事业如何', currentTime };
  const gender = 'female';
  const unknownClock = { kind: 'unknown' };
  const qizheng = { ...base, birth: { ...shanghaiSkyBirth, year: 2024, month: 2, day: 19,
    hour: 11, minute: 24, second: 48, timeStandard: 'true-solar' },
    range: { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:25:18Z', pageSize: 30 } };
  const cases = [
    ...['bazi', 'ziwei', 'bazi-ziwei'].map((method) => [method, 'Auckland unknown true-solar',
      { ...base, gender, birth: { ...aucklandBirth, clock: unknownClock } }, /IANA 时区与真太阳时/u] as const),
    ['ziwei', 'Auckland exact July', { ...base, gender, birth: { ...aucklandBirth, clock: exactClock },
      dailyRange: { preset: 'month', year: 2026, month: 7 } }, /最多 14 天/u],
    ['minglu', 'Beijing unknown all/full', { ...base, gender, birth: { ...birth, clock: unknownClock },
      location, include: { all: true }, prompt: { detailMode: 'full' } }, /精简提示词/u],
    ['qizheng-range', 'Shanghai natal 30 seconds', qizheng, /最多 10 秒/u],
    ['astrolabe-range', 'Shanghai natal 20 seconds', { ...base, birth: shanghaiSkyBirth,
      range: { start: shanghaiRangeStart, end: '1990-05-15T05:30:20Z', pageSize: 20 } }, /最多 10 秒/u],
    ['qimen-lifetime', 'Auckland feipan/zhirun dynamic', { ...base, gender,
      birth: { ...aucklandBirth, hour: 14, minute: 30, second: 0 }, method: 'feipan', juMethod: 'zhirun',
      stagePolicy: { model: 'decadalGanzhi', ageSystem: 'nominalAge' },
      periodRange: { startDate: '2023-10-02', endDate: '2024-10-01' } }, /最多扫描 180 天/u],
  ] as const;
  const send = (method: string, input: unknown, responseMode = 'full') =>
    minified.fetch(post('/api/calculate', { method, input, responseMode }), env);
  for (const [method, label, input, message] of cases) {
    for (const responseMode of ['full', 'compact']) {
      await failure(await send(method, input, responseMode), 422, 'REMOTE_BUDGET_EXCEEDED', message);
    }
    await measureWarmCpu(t, `${method} ${label}`, () => send(method, input), 422);
  }

  const method = 'astrolabe-range';
  const fixedOffsetNatal = {
    question: '出生范围有什么变化？',
    birth: { year: 2024, month: 3, day: 20, hour: 11, minute: 6, second: 20, ...location, timezone: 8 },
    range: { start: '2024-03-20T11:06:20+08:00', end: '2024-03-20T11:06:32+08:00', pageSize: 20 },
  };
  await measureWarmCpu(t, 'astrolabe-range fixed-offset natal 12 seconds', () => send(method, fixedOffsetNatal), 200);
  const result = await success(await send(method, fixedOffsetNatal));
  assert.equal(result.data.range.endIndex, 12);
  await failure(await send(method, { ...fixedOffsetNatal, range: { ...fixedOffsetNatal.range, end: '2024-03-20T11:06:33+08:00' } }),
    422, 'REMOTE_BUDGET_EXCEEDED', /最多 12 秒/u);
  await failure(await send(method, { ...fixedOffsetNatal, birth: { ...fixedOffsetNatal.birth, useTrueSolarTime: true } }),
    422, 'REMOTE_BUDGET_EXCEEDED', /最多 10 秒/u);
});

test('minified Worker CPU budgets for international clocks and period events', async (t) => {
  const minified = await loadMinifiedWorker();
  const send = (method: string, input: unknown, responseMode: 'full' | 'compact' = 'full') =>
    minified.fetch(post('/api/calculate', { method, input, responseMode }), env);
  const base = { currentTime, question: '今年事业如何', gender: 'female' };
  const auckland = { year: 1990, month: 6, day: 15, timeZoneId: 'Pacific/Auckland' };
  for (const method of ['bazi', 'ziwei', 'bazi-ziwei']) {
    for (const clock of [{ kind: 'unknown' }, { kind: 'shichen', index: 7 }]) {
      await t.test(`${method} Auckland ${clock.kind}`, async (t) => {
        const input = { ...base, birth: { ...auckland, clock } };
        const status = method === 'bazi-ziwei' && clock.kind === 'unknown' ? 422 : 200;
        for (const mode of ['full', 'compact'] as const) {
          if (status === 422) await failure(await send(method, input, mode), status, 'REMOTE_BUDGET_EXCEEDED', /合参的全天候选使用 IANA 时区/u);
          await measureWarmCpu(t, `${method} Auckland ${clock.kind} ${mode}`, () => send(method, input, mode), status);
        }
        if (clock.kind === 'shichen') {
          const trueSolar = { ...input, birth: { ...input.birth, timeStandard: 'true-solar', longitude: 174.76 } };
          await measureWarmCpu(t, `${method} Auckland true-solar shichen compact`, () => send(method, trueSolar, 'compact'), 200);
        }
      });
    }
  }

  for (const [method, timing] of [
    ['qizheng', { flow: { kind: 'month', year: 2026, month: 6 } }],
    ['qizheng-range', { flow: { kind: 'year', year: 2026 },
      range: { start: shanghaiRangeStart, end: '1990-05-15T05:30:04Z', pageSize: 2 } }],
  ] as const) {
    await t.test(`${method} Shanghai ${timing.flow.kind}`, async (t) => {
      let input = { ...base, birth: shanghaiSkyBirth, ...timing, periodEvents: true };
      if (method === 'qizheng') {
        for (const mode of ['full', 'compact'] as const) {
          await failure(await send(method, input, mode), 422, 'REMOTE_BUDGET_EXCEEDED', /月度周期事件/u);
        }
        await measureWarmCpu(t, 'qizheng Shanghai monthly scan rejection', () => send(method, input, 'compact'), 422);
        input = { ...input, periodEvents: false };
      }
      if ('range' in timing) {
        const pageTwo = { ...input, range: timing.range };
        for (const mode of ['full', 'compact'] as const) {
          await failure(await send(method, pageTwo, mode), 422, 'REMOTE_BUDGET_EXCEEDED', /每页设为 1 秒/u);
        }
        await measureWarmCpu(t, `${method} Shanghai year two-second compact`, () => send(method, pageTwo, 'compact'), 422);
        const archived = await calculate('qizheng-range', pageTwo);
        const repromptToken = await packRepromptToken(archived, REMOTE_COMPACT_BYTES);
        assert.match(repromptToken, /^mingyu:v2:d1:/u);
        const replay = () => minified.fetch(post('/api/prompt', { repromptToken, question: pageTwo.question }), env);
        await failure(await replay(), 422, 'REMOTE_BUDGET_EXCEEDED', /每页设为 1 秒/u);
        await measureWarmCpu(t, `${method} Shanghai year two-second d1 replay`, replay, 422);
        input = { ...input, range: { ...timing.range, pageSize: 1 } };
      }
      const compact = await success(await send(method, input, 'compact'));
      assert.match(compact.repromptToken, /^mingyu:v2:d1:/u);
      await measureWarmCpu(t, `${method} Shanghai ${timing.flow.kind} compact`, () => send(method, input, 'compact'), 200);
      const replay = () => minified.fetch(post('/api/prompt', { repromptToken: compact.repromptToken, question: input.question }), env);
      await measureWarmCpu(t, `${method} Shanghai ${timing.flow.kind} d1 replay`, replay, 200);
      assert.equal((await success(await replay())).prompt.text, compact.prompt.text);
    });
  }

  await t.test('qimen-lifetime Auckland feipan/zhirun 180 days', async (t) => {
    const input = { ...base, birth: { ...aucklandBirth, hour: 14, minute: 30, second: 0 },
      method: 'feipan', juMethod: 'zhirun', stagePolicy: { model: 'decadalGanzhi', ageSystem: 'nominalAge' },
      periodRange: { startDate: '2024-01-01', endDate: '2024-06-28' } };
    await measureWarmCpu(t, 'qimen-lifetime Auckland feipan/zhirun 180 days', () => send('qimen-lifetime', input), 200);
  });

  for (const [start, end, periodBodies, pageDays, status] of [
    ['1911-02-02T04:01:19Z', '1911-02-04T04:01:19Z', DEFAULT_ASTROLABE_PERIOD_BODIES, 2, 200],
    ['2055-09-03T04:17:19Z', '2055-09-08T04:17:19Z', DEFAULT_ASTROLABE_PERIOD_BODIES.filter((body) => body !== 'moon'), 5, 200],
    ['2025-03-13T12:00:00Z', '2025-03-15T12:00:00Z', DEFAULT_ASTROLABE_PERIOD_BODIES, 2, 200],
    ['2025-04-04T12:00:00Z', '2025-04-06T12:00:00Z', DEFAULT_ASTROLABE_PERIOD_BODIES, 2, 200],
    ['1946-03-10T22:10:00Z', '1946-03-15T22:10:00Z', DEFAULT_ASTROLABE_PERIOD_BODIES.filter((body) => body !== 'moon'), 5, 200],
    ['2026-02-01T00:00:00Z', '2026-02-08T00:00:00Z', DEFAULT_ASTROLABE_PERIOD_BODIES.slice(0, 10), 5, 422],
  ] as const) {
    await t.test(`astrolabe ${start.slice(0, 10)}`, async (t) => {
      const input = { currentTime, question: base.question, birth: { ...date, hour: 14, minute: 30, timezone: 8, ...location },
        flow: { reference: { kind: 'instant', at: start }, techniques: ['transit'], period: { start, end, bodies: periodBodies, pageDays } },
        prompt: { eventDetail: 'full' } };
      if (status === 422) await failure(await send('astrolabe', input), status, 'REMOTE_BUDGET_EXCEEDED', /减.*星体/u);
      await measureWarmCpu(t, `astrolabe ${start.slice(0, 10)}`, () => send('astrolabe', input), status);
    });
  }
});

test('exact all-system Minglu fits the warm Worker budget in full and compact modes', async (t) => {
  const minified = await loadMinifiedWorker();
  const base = { question: '请说明重点', currentTime, referenceTime: currentTime, location,
    gender: 'male', include: { all: true }, prompt: { detailMode: 'full' } };
  for (const clock of [birth, { ...birth, timezone: undefined, timeZoneId: 'Asia/Shanghai' }]) {
    const input = { ...base, birth: clock };
    const send = (responseMode: 'full' | 'compact') =>
      minified.fetch(post('/api/calculate', { method: 'minglu', input, responseMode }), env);
    const full = await success(await send('full'));
    assert.equal(full.data.sections.length, 10);
    const compact = await success(await send('compact'));
    assert.match(compact.repromptToken, /^mingyu:v2:d2:/u);
    assert.equal(compact.prompt.text, full.prompt.text);
    for (const mode of ['full', 'compact'] as const) {
      await measureWarmCpu(t, `Minglu exact all/full ${clock.timeZoneId ?? 'UTC+8'} ${mode}`, () => send(mode), 200, 8);
    }
  }
  const asteroidInput = { ...base, birth: { ...birth, timezone: undefined, timeZoneId: 'Asia/Shanghai' },
    astroOptions: { includeAsteroids: true } };
  const sendAsteroids = (input: unknown, responseMode: 'full' | 'compact') =>
    minified.fetch(post('/api/calculate', { method: 'minglu', input, responseMode }), env);
  await success(await sendAsteroids({ ...asteroidInput, prompt: { detailMode: 'compact' } }, 'compact'));
  await failure(await sendAsteroids(asteroidInput, 'compact'), 422, 'REMOTE_BUDGET_EXCEEDED', /小行星/u);
  const natal = { ...asteroidInput, referenceTime: undefined };
  assert.equal((await success(await sendAsteroids(natal, 'full'))).data.sections.length, 10);
  await failure(await sendAsteroids(natal, 'compact'), 422, 'REMOTE_BUDGET_EXCEEDED', /referenceTime/u);
  await failure(await sendAsteroids({ ...natal, astroOptions: undefined }, 'compact'),
    422, 'REMOTE_BUDGET_EXCEEDED', /referenceTime/u);
  await failure(await sendAsteroids({ ...natal, prompt: { detailMode: 'compact' } }, 'compact'),
    422, 'REMOTE_BUDGET_EXCEEDED', /小行星/u);
  await success(await sendAsteroids({ ...natal, astroOptions: undefined, prompt: { detailMode: 'compact' } }, 'compact'));
  await failure(await sendAsteroids({ ...asteroidInput, timelineYear: 2026, prompt: { detailMode: 'compact' } }, 'compact'),
    422, 'REMOTE_BUDGET_EXCEEDED', /小行星/u);
  await success(await sendAsteroids({ ...natal, include: { ...natal.include, astrolabe: false } }, 'compact'));
});

test('exact all-system Minglu follow-ups stay under 10 ms on both Workers', async (t) => {
  const minified = await loadMinifiedWorker();
  const method = 'minglu';
  const original = '请说明今年事业重点';
  const base = { question: original, currentTime, referenceTime: currentTime, location,
    gender: 'male', include: { all: true }, prompt: { detailMode: 'full' } };
  for (const clock of [birth, { ...birth, timezone: undefined, timeZoneId: 'Asia/Shanghai' }]) {
    const zone = clock.timeZoneId ?? 'UTC+8';
    for (const [label, runtime] of [['source', worker], ['minified', minified]] as const) {
      const input = { ...base, birth: clock };
      const send = (path: string, payload: unknown) => runtime.fetch(post(path, payload), env);
      const result = await success(await send('/api/calculate', { method, input }));
      const { repromptToken } = await success(await send('/api/calculate', { method, input, responseMode: 'compact' }));
      assert.match(repromptToken, /^mingyu:v2:d2:/u);
      for (const question of [original, '明年3月事业如何']) {
        const replay = (payload: unknown) => {
          const body = JSON.stringify(payload);
          return () => runtime.fetch(new Request('https://local/api/prompt', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body,
          }), env);
        };
        const full = replay({ method, result, question, currentTime });
        const compact = replay({ repromptToken, question, currentTime });
        const compactPrompt = await success(await compact());
        const scope = question === original ? 'same question' : 'new question';
        for (const [mode, send] of [['d2', compact], ['full', full]] as const) {
          const name = `Minglu ${label} ${zone} ${mode} ${scope}`;
          await t.test(name, (t) => measureWarmCpu(t, name, send, 200, 8));
        }
        assert.equal((await success(await full())).prompt.text, compactPrompt.prompt.text);
      }
    }
  }
});

test('Shanghai all-system compact Minglu fits the warm Worker budget with both clocks omitted', async (t) => {
  const minified = await loadMinifiedWorker();
  const method = 'minglu';
  const input = { question: '今年事业如何', location, gender: 'male', include: { all: true },
    birth: { ...date, clock: exactClock, timeZoneId: 'Asia/Shanghai' }, prompt: { detailMode: 'compact' } };
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(currentTime) });
  const send = (path: string, payload: unknown) => minified.fetch(post(path, payload), env);
  const compactArgs = { method, input, responseMode: 'compact' };
  const compact = await success(await send('/api/calculate', compactArgs));
  assert.equal(compact.currentTime, new Date(currentTime).toISOString().replace('.000Z', 'Z'));
  const recipe = readRebuildRecipe(compact.repromptToken);
  assert.equal(recipe.currentTime, compact.currentTime);
  assert.equal(Object.hasOwn(recipe.input, 'referenceTime'), false);
  const full = await success(await send('/api/calculate', { method, input: { ...input, currentTime: compact.currentTime } }));
  assert.equal(full.data.sections.length, 10);
  assert.equal(compact.prompt.text, full.prompt.text);
  t.mock.timers.setTime(Date.parse('2027-06-15T04:00:00Z'));
  const followup = { question: '明年三月事业如何' };
  const compactReplay = await success(await send('/api/prompt', { ...followup, repromptToken: compact.repromptToken }));
  const fullReplay = await success(await send('/api/prompt', { ...followup, method, result: full }));
  assert.equal(compactReplay.prompt.text, fullReplay.prompt.text);

  await measureWarmCpu(t, 'Minglu Shanghai all/compact with omitted clocks', () => {
    // Give every sample a new calculation clock, even on fast hosts.
    t.mock.timers.tick(1);
    return send('/api/calculate', compactArgs);
  }, 200, 8, WORKER_CPU_BUDGET_MS, 40, 'p95');

  t.mock.timers.tick(1);
  const tickedTime = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace('.000Z', 'Z');
  const ticked = await success(await send('/api/calculate', compactArgs));
  const coldArgs = { ...compactArgs, input: { ...input, currentTime: tickedTime } };
  const cold = await success(await request('/api/calculate', coldArgs));
  assert.equal(JSON.stringify(ticked), JSON.stringify(cold));
  assert.equal(readRebuildRecipe(ticked.repromptToken).currentTime, tickedTime);
});

test('embedded ephemeris ignores non-finite Julian days without poisoning caches', async () => {
  const { embeddedEphemeris, solarDiskNotices } = await import('../../src/systems/astrology/ephemeris');
  const { timestampToJulianDay } = await import('../../src/systems/astronomy/ephemeris');
  const validJd = timestampToJulianDay(Date.parse(currentTime));
  const before = embeddedEphemeris.position('sun', validJd);
  for (let i = 0; i < 300; i++) {
    assert.ok(Number.isNaN(embeddedEphemeris.longitude('sun', Number.NaN)));
    assert.ok(Number.isNaN(embeddedEphemeris.longitude('sun', Number.POSITIVE_INFINITY)));
    const badPos = embeddedEphemeris.position('sun', Number.NaN);
    assert.ok(Number.isNaN(badPos.lon));
    assert.equal(badPos.sign, undefined);
    assert.deepEqual(solarDiskNotices(Number.NaN, ['sun', 'mercury']), []);
  }
  assert.deepEqual(embeddedEphemeris.position('sun', validJd), before);
});
