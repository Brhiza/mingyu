import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { Engine, jdTT, julianDay, solarReturn, type XyzSource } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { collectAstrolabeRange } from '../src/astrolabe-range-client';
import { calculate } from '../src/calculate';
import { packRepromptToken, toCompactResult, unpackRepromptToken } from '../src/compact';
import { domainErrorBodySchema } from '../src/domain-error';
import { collectQizhengRange } from '../src/qizheng-range-client';
import { getTransientFortuneTimingMode, setTransientFortuneTimingMode } from '../src/router-model/fortune-timing-provider';
import type { StaticDatasetName } from '../src/static-data';
import { localStaticDataset } from '../src/systems/static-data-local';
import { calculateAstrolabeIndependentData } from '../src/systems/astrolabe';
import { EmbeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { solveDesignJulianDay } from '../src/systems/human-design';
import type { AsteroidName } from '../src/runtime-context';
import { baziIndependent } from '../src/systems/bazi';
import { calculateUnknownBaziTime, computeApproximateFortune } from '../src/systems/bazi/unknown-time';
import { resolveBaziRules } from '../src/systems/defaults';
import { calculateDecadalTimeline } from '../src/systems/luck';
import { computeMinglu, renderMingluPrompt } from '../src/systems/minglu';
import { calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';
import { qizhengRange } from '../src/systems/qizheng-range';
import { createTimezoneOffsetReader, createUtcTimestamp, getUtcDateTimeParts, HOUR_MS, listCivilTimeCandidates, shiftUtcTimestampByTimezone } from '../src/systems/shared/civil-time';
import { vedic } from '../src/systems/vedic';
import { ziweiIndependent } from '../src/systems/ziwei';
import worker from '../src/worker';
import { DEFAULT_ASTROLABE_PERIOD_BODIES, remoteCalculationContext, REMOTE_COMPACT_BYTES } from '../src/worker-budget';

const currentTime = '2026-06-15T04:00:00Z';
const exactClock = { kind: 'exact', hour: 14, minute: 30, second: 0 } as const;
const birth = { year: 1990, month: 5, day: 15, timezone: 8, clock: exactClock };
const unknownBirth = { ...birth, month: 6, clock: { kind: 'unknown' } } as const;
const location = { latitude: 39.9, longitude: 116.4 };
const env = { ENABLED_METHODS: 'astrolabe,astrolabe-range,bazi,bazi-ziwei,minglu,qimen-lifetime,qizheng,qizheng-range,ziwei', ASSETS: { async fetch(request: Request) {
  const [, kind, , file] = new URL(request.url).pathname.split('/');
  if (kind === 'asteroid-data') {
    const source = await readFile(resolve('src/systems/astrology/data', file.replace(/\.json$/, '_cheb.js')), 'utf8');
    const json = /^\/\/[^\n]*\nexport default ([\s\S]*);\s*$/.exec(source)?.[1];
    assert.ok(json);
    return new Response(json, { headers: { 'content-type': 'application/json' } });
  }
  if (kind === 'qizheng-period-data') {
    const json = await readFile(resolve('src/systems/qizheng/period-data', file), 'utf8');
    return new Response(json, { headers: { 'content-type': 'application/json' } });
  }
  const name = file?.replace(/\.json$/, '') as StaticDatasetName;
  return Response.json(await localStaticDataset(name));
} } };

function post(path: string, body: unknown) {
  return new Request(`https://local${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

const request = (path: string, body: unknown) => worker.fetch(post(path, body), env);

const date = { year: 1990, month: 5, day: 15 };
const aucklandBirth = { ...date, timeZoneId: 'Pacific/Auckland', timeStandard: 'true-solar', longitude: 174.76 } as const;
const shanghaiSkyBirth = { ...date, hour: 14, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai', latitude: 31.2, longitude: 121.5 };
const shanghaiRangeStart = '1990-05-15T05:30:00Z'; // Shanghai used UTC+9 on this date.
const repeatedBirth = { year: 1969, month: 9, day: 30, timeZoneId: 'Pacific/Kwajalein', clock: { kind: 'unknown' } } as const;

async function success(response: Response) {
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

async function failure(response: Response, status: number, code: string, message?: RegExp) {
  assert.equal(response.status, status, await response.clone().text());
  const body = domainErrorBodySchema.parse(await response.json());
  assert.equal(body.code, code);
  if (message) assert.match(body.message, message);
}

function promptBlock(text: string, heading: string): string {
  const block = text.split('\n\n').find((part) => part.startsWith(heading));
  assert.ok(block, heading);
  return block;
}

test('Ziwei implicit prompt timing uses the same lunar, Lichun and birthday rules as an explicit reference', async () => {
  const heading = '【运限动态与流年四化（压平精要）】';
  const question = '今年事业如何';
  for (const [instant, rules, expectedYear, age, currentDecade] of [
    ['2023-06-15T04:00:00Z', undefined, 2023, 35, /田宅..\(35-44·当前\)/u],
    ['2023-06-15T04:00:00Z', { ageDivide: 'birthday' }, 2023, 34, /福德..\(25-34·当前\)/u],
    ['2023-01-25T04:00:00Z', { horoscopeDivide: 'normal' }, 2023, 35, /田宅..\(35-44·当前\)/u],
    ['2023-01-25T04:00:00Z', { horoscopeDivide: 'exact' }, 2022, 35, /田宅..\(35-44·当前\)/u],
  ] as const) {
    const input = { question, currentTime: instant, birth: { ...birth, month: 1 }, gender: 'female', rules };
    const implicit = await calculate('ziwei', input);
    const explicit = await calculate('ziwei', { ...input, referenceTime: instant });
    assert.equal(explicit.data.reference?.layers.age.nominalAge, age);
    const block = promptBlock(explicit.prompt.text, heading);
    assert.match(block, currentDecade);
    assert.ok(block.includes(`流年：${expectedYear}`));
    assert.equal(promptBlock(implicit.prompt.text, heading), block);
    const replay = await success(await request('/api/prompt', { method: 'ziwei', result: implicit, question }));
    assert.equal(promptBlock(replay.prompt.text, heading), block);
  }
});

test('Western profections retain their consultation clock and flow target across full and compact follow-ups after rollover', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(currentTime) });
  const question = '近期如何？';
  const heading = '【小限与年运窗口（压平精要）】';
  const { clock, ...date } = birth;
  const skyBirth = { ...date, hour: clock.hour, minute: clock.minute, second: clock.second, ...location };
  const flow = { reference: { kind: 'year', year: 2035 }, techniques: ['profection'] };
  const cases = [
    { method: 'astrolabe', input: { birth: skyBirth, question, flow }, year: 2026, house: 1, token: /^mingyu:v2:d1:/u },
    { method: 'astrolabe', input: { birth: skyBirth, question }, year: 2026, house: 1, token: /^mingyu:v2:d1:/u },
    { method: 'minglu', input: { birth, question, gender: 'female', location, include: { all: true },
      referenceTime: '2035-07-01T04:00:00Z', prompt: { detailMode: 'full' } }, year: 2035, house: 10, token: /^mingyu:v2:d2:/u },
  ];
  for (const { method, input, year, house, token } of cases) {
    t.mock.timers.setTime(Date.parse(currentTime));
    const args = { method, input };
    const result = await success(await request('/api/calculate', args));
    assert.equal(result.currentTime, new Date(currentTime).toISOString());
    const compact = await success(await request('/api/calculate', { ...args, responseMode: 'compact' }));
    assert.match(compact.repromptToken, token);
    const original = promptBlock(result.prompt.text, heading);
    assert.match(original, new RegExp(`${year}\\(\\d+岁·${house}宫[^)]+·当前\\)`, 'u'));
    if (input.flow) {
      assert.match(original, /2035\(45岁·10宫[^)]+\)/u);
      assert.match(original, /2035年目标年主：[^\n]+引动10宫/u);
    }
    t.mock.timers.setTime(Date.parse('2027-06-15T04:00:00Z'));
    for (const followup of [question, '明年如何？']) {
      for (const saved of [{ method, result }, { repromptToken: compact.repromptToken }]) {
        const replay = await success(await request('/api/prompt', { ...saved, question: followup }));
        assert.equal(promptBlock(replay.prompt.text, heading), original, method);
      }
    }
  }
});

test('malformed Ziwei palaces, star lists and candidates return structured 400 responses', async () => {
  const question = '看本命';
  const input = { birth, question, currentTime, gender: 'female' };
  const exact = await success(await request('/api/calculate', { method: 'ziwei', input }));
  const ranged = await success(await request('/api/calculate', { method: 'ziwei', input: { ...input, birth: unknownBirth } }));
  const malformed = [
    (data: typeof exact.data) => { data.natal.palaces[0] = null; },
    (data: typeof exact.data) => { data.natal.palaces[0].adjectiveStars = 'invalid'; },
    (data: typeof exact.data) => { data.natal.palaces[0].majorStars = [null]; },
    (data: typeof exact.data) => { data.natal.palaces[0].minorStars = {}; },
    (data: typeof ranged.data) => { data.unknown.candidates[0] = null; },
    (data: typeof ranged.data) => { data.unknown.candidates[0] = { chart: data.unknown.candidates[0].chart }; },
    (data: typeof ranged.data) => { data.unknown.candidates[0].chart.natal.palaces[0] = null; },
  ];
  for (const [index, edit] of malformed.entries()) {
    const result = structuredClone(index < 4 ? exact : ranged);
    edit(result.data);
    await failure(await request('/api/prompt', { method: 'ziwei', result, question }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
  }
});

async function loadMinifiedWorker(): Promise<typeof worker> {
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild') as {
    build(options: Record<string, unknown>): Promise<{ outputFiles: [{ contents: Uint8Array }] }>;
  };
  const { outputFiles: [bundle] } = await build({
    entryPoints: ['src/worker.ts'], bundle: true, minify: true, write: false,
    platform: 'node', format: 'esm', target: 'es2022',
    define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' },
    plugins: [{ name: 'zod-locales-stub', setup(build: {
      onResolve(options: { filter: RegExp }, load: () => { path: string }): void;
    }) {
      build.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, () => ({ path: resolve('scripts/stubs/zod-locales.ts') }));
    } }],
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`)).default;
}

test('embedded ephemeris matches stock Caelus across bodies, epochs and zodiac modes', () => {
  const stock = new Engine(embeddedData);
  const embedded = new EmbeddedEphemeris(embeddedData);
  for (const year of [1900, 1950, 1990, 2000, 2026, 2050, 2100]) {
    for (const month of [1, 5, 9]) {
      const jd = julianDay(year, month, 15, 14, 30);
      for (const body of stock.bodies()) {
        assert.deepEqual(embedded.ecliptic(body, jdTT(jd)), stock.ecliptic(body, jdTT(jd)), `${body} at ${jd}`);
        for (const zodiac of ['tropical', 'sidereal:lahiri'] as const) {
          const options = { zodiac };
          assert.equal(embedded.longitude(body, jd, options), stock.longitude(body, jd, options), `${body} ${zodiac} at ${jd}`);
          assert.deepEqual(embedded.position(body, jd, options), stock.position(body, jd, options), `${body} ${zodiac} at ${jd}`);
        }
      }
      const sun = stock.longitude('sun', jd);
      assert.deepEqual(solveDesignJulianDay(jd, sun), solveDesignJulianDay(jd, sun, stock));
    }
  }
});

test('registering a Mercury source replaces warm tropical and Lahiri ephemeris samples and positions', () => {
  const jd = julianDay(1990, 5, 15, 14, 30);
  const data = { ...embeddedData, chebPacks: { mercury: { jd0: jd - 2, seg_days: 4, segments: [[[2], [1], [0.5]]] } } };
  const stock = new Engine(data);
  const embedded = new EmbeddedEphemeris(data);
  const checkPositions = () => {
    for (const zodiac of ['tropical', 'sidereal:lahiri'] as const) {
      const options = { zodiac };
      assert.equal(embedded.longitude('mercury', jd, options), stock.longitude('mercury', jd, options));
      assert.deepEqual(embedded.position('mercury', jd, options), stock.position('mercury', jd, options));
    }
  };
  checkPositions();
  const replacements: XyzSource[] = [{ xyz: () => [2, 1, -0.5] }, { xyz: () => [-2, 0.5, 1] }];
  for (const source of replacements) {
    const previous = embedded.position('mercury', jd);
    assert.equal(embedded.registerSource('mercury', source), embedded);
    stock.registerSource('mercury', source);
    checkPositions();
    const replaced = embedded.position('mercury', jd);
    assert.notEqual(replaced.lon, previous.lon);
    assert.notEqual(replaced.speed, previous.speed);
  }
});

test('Vedic reuses isolated natal facts while selecting Dashas at the new exact instant', async () => {
  const input = { question: '请说明重点', birth: shanghaiSkyBirth };
  const initial = await vedic(input, currentTime);
  const { dashas, shadbala, ashtakavarga } = structuredClone(initial.data);
  const boundary = dashas.active!.vimshottari.antarPeriod!.endIso;
  initial.data.shadbala.ranking.length = 0;
  initial.data.ashtakavarga.savByHouse[0] = -1;
  initial.data.dashas.vimshottariTimeline[0].years = 0;
  const later = await vedic({ ...input, referenceTime: boundary });
  assert.deepEqual(later.data.shadbala, shadbala);
  assert.deepEqual(later.data.ashtakavarga, ashtakavarga);
  assert.equal(later.data.dashas.vimshottariTimeline[0].years, dashas.vimshottariTimeline[0].years);
  assert.equal(later.data.dashas.active?.vimshottari.antarPeriod?.startIso, boundary);
  assert.equal(later.data.gochara.referenceTime, boundary);
  assert.ok(later.prompt.text.includes(boundary));
});

test('solar-return roots on fresh reference clocks match the Caelus daily grid exactly', async () => {
  const stock = new Engine(embeddedData);
  for (const at of ['1990-05-15T05:30:01Z', '2026-05-14T04:00:00Z', '2026-05-14T04:00:01Z',
    '2026-06-15T04:00:00Z', '2026-06-15T04:00:01Z']) {
    const data = await calculateAstrolabeIndependentData({ birth: shanghaiSkyBirth,
      flow: { reference: { kind: 'instant', at }, techniques: ['solar-return'] } });
    const reference = Date.parse(at) / 86_400_000 + 2_440_587.5;
    const natal = data.basis.julianDay;
    const hits = solarReturn(stock, natal, Math.max(natal - 1 / 86_400, reference - 370), reference + 370);
    const expected = [hits.filter((jd) => jd <= reference).at(-1), hits.find((jd) => jd > reference)]
      .filter((jd) => jd !== undefined);
    const returns = data.flow?.solarReturn;
    assert.equal(returns?.status, 'calculated');
    assert.deepEqual(returns.charts.map(({ julianDay }) => julianDay), expected, at);
  }
});

test('an in-place asteroid coefficient edit reaches Astrolabe, Minglu and d2 replay', async () => {
  const packs = new Map<AsteroidName, unknown>();
  for (const name of ['ceres', 'pallas', 'juno', 'vesta'] as const) {
    const response = await env.ASSETS.fetch(new Request(`https://local/asteroid-data/test/${name}.json`));
    packs.set(name, await response.json());
  }
  const ceres = packs.get('ceres') as { segments: number[][][] };
  // A shallow-frozen pack still has caller-owned mutable coefficient rows.
  Object.freeze(ceres);
  const context = { asteroidData: async (name: AsteroidName) => packs.get(name) };
  const astrolabe = { question: '请说明重点', currentTime, birth: shanghaiSkyBirth, options: { includeAsteroids: true } };
  const minglu = { question: astrolabe.question, currentTime, birth: {
    ...date, timeZoneId: 'Asia/Shanghai', clock: exactClock,
  }, gender: 'female', location: { latitude: 31.2, longitude: 121.5 }, include: { all: true },
  astroOptions: astrolabe.options };
  const longitude = (data: unknown) => {
    const points = (data as { points: Array<{ id: string; longitude: number }> }).points;
    const point = points.find(({ id }) => id === 'ceres');
    assert.ok(point);
    return point.longitude;
  };
  const astrology = () => calculate('astrolabe', astrolabe, context);
  const aggregate = () => calculate('minglu', minglu, context);
  const previous = longitude((await astrology()).data);
  const oldMinglu = await aggregate();
  assert.equal(longitude((oldMinglu.data as { astrolabe: unknown }).astrolabe), previous);
  const oldToken = await packRepromptToken(oldMinglu, REMOTE_COMPACT_BYTES, context);
  assert.match(oldToken, /^mingyu:v2:d2:/u);
  const coefficients = ceres.segments[97][0];
  assert.equal(Object.isFrozen(coefficients), false);
  coefficients[0] += 2;
  const updated = longitude((await astrology()).data);
  assert.notEqual(updated, previous);
  const newMinglu = await aggregate();
  assert.equal(longitude((newMinglu.data as { astrolabe: unknown }).astrolabe), updated);
  const newToken = await packRepromptToken(newMinglu, REMOTE_COMPACT_BYTES, context);
  assert.match(newToken, /^mingyu:v2:d2:/u);
  const replay = await unpackRepromptToken(newToken, REMOTE_COMPACT_BYTES, context);
  assert.deepEqual(JSON.parse(JSON.stringify(replay.data)), JSON.parse(JSON.stringify(newMinglu.data)));
  await assert.rejects(unpackRepromptToken(oldToken, REMOTE_COMPACT_BYTES, context), /重建盘面与原盘摘要不一致/u);
});

test('all-system compact Minglu stays under 10 ms with rotating births and fresh reference times', async (t) => {
  const minified = await loadMinifiedWorker();
  const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
  const cpuScope = process.threadCpuUsage ? 'main-thread CPU' : 'process CPU';
  const start = Date.parse(currentTime);
  let requestIndex = 0;
  async function sampleWindow(detailMode: 'compact' | 'full', warmup = 0) {
    const cpuSamples: number[] = [];
    for (let i = 0; i < warmup + 72; i++) {
      const instant = new Date(start + requestIndex++ * 1_000).toISOString();
      const input = {
        question: '请说明重点', currentTime: instant, referenceTime: instant,
        birth: { year: 1990, month: 5, day: 1 + i % 28, timeZoneId: 'Asia/Shanghai', clock: exactClock },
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
    cpuSamples.sort((a, b) => a - b);
    return (cpuSamples[35] + cpuSamples[36]) / 2;
  }
  for (const detailMode of ['compact', 'full'] as const) {
    let median = await sampleWindow(detailMode, 16);
    // Keep the next 72 reference times unique when retrying a noisy window.
    for (let attempt = 1; median >= 10 && attempt <= 2; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const retry = await sampleWindow(detailMode);
      t.diagnostic(`Minglu rotating births, ${detailMode} detail, ${median.toFixed(4)} ms best so far, ${retry.toFixed(4)} ms retry ${attempt}`);
      median = Math.min(median, retry);
    }
    const label = `Minglu rotating births, ${detailMode} detail, 72 HTTP 200 responses, ${median.toFixed(4)} ms median ${cpuScope}`;
    t.diagnostic(label);
    assert.ok(median < 10, label);
  }
});

async function measureWarmCpu(t: TestContext, label: string, send: () => Promise<Response>, status: number, initialWarmup = 5, limitMs = 10) {
  const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
  const cpuScope = process.threadCpuUsage ? 'main-thread CPU' : 'process CPU';
  async function sampleWindow(warmup: number) {
    const cpuSamples: number[] = [];
    const wallSamples: number[] = [];
    for (let i = 0; i < warmup + 7; i++) {
      const wallStart = performance.now();
      const cpuStart = cpuUsage();
      const response = await send();
      const cpuDelta = cpuUsage(cpuStart);
      const wallMs = performance.now() - wallStart;
      const cpuMs = (cpuDelta.user + cpuDelta.system) / 1_000;
      if (response.status !== status) assert.equal(response.status, status, await response.clone().text());
      await response.arrayBuffer();
      if (i >= warmup) {
        cpuSamples.push(cpuMs);
        wallSamples.push(wallMs);
      }
    }
    cpuSamples.sort((a, b) => a - b);
    wallSamples.sort((a, b) => a - b);
    return { cpuSamples, medianCpuMs: cpuSamples[3], medianWallMs: wallSamples[3] };
  }

  let sample = await sampleWindow(initialWarmup);
  for (let attempt = 1; attempt <= 3 && sample.medianCpuMs >= limitMs; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const retry = await sampleWindow(0);
    t.diagnostic(`${label} ${cpuScope} medians: ${sample.medianCpuMs.toFixed(3)} ms best so far, ${retry.medianCpuMs.toFixed(3)} ms retry ${attempt}`);
    if (retry.medianCpuMs < sample.medianCpuMs) sample = retry;
  }
  const { cpuSamples, medianCpuMs, medianWallMs } = sample;
  t.diagnostic(`${label}: HTTP ${status}, ${medianCpuMs.toFixed(3)} ms median warm ${cpuScope} ` +
    `(${cpuSamples[0].toFixed(3)}–${cpuSamples[6].toFixed(3)} ms), ${medianWallMs.toFixed(3)} ms median warm wall`);
  if (!process.threadCpuUsage) t.diagnostic('Thread CPU timing unavailable. Use the wall median for comparison.');
  assert.ok(medianCpuMs < limitMs, `${label} median warm ${cpuScope} was ${medianCpuMs.toFixed(3)} ms`);
}

test('warm CPU sampling spaces retries and keeps the lowest median', async (t) => {
  for (const { label, medians, failure } of [
    { label: 'passes on the initial window', medians: [9] },
    { label: 'retries at 10 ms and stops at the first passing window', medians: [10, 10, 9] },
    { label: 'reports the lowest median after three failed retries', medians: [13, 11, 12, 14], failure: /was 11\.000 ms$/ },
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
      }, 200);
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

test('minified Worker rejects oversized or expensive workloads and serves bounded pages under 10 ms warm CPU', async (t) => {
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
  const lastPage = await success(await send('qizheng-range', { ...qizheng, range: { ...qizheng.range, cursor: 27 } }));
  assert.equal(lastPage.data.range.endIndex - lastPage.data.range.startIndex, 3);
});

test('d2 issuance verifies caller-supplied data even when the same result object previously packed successfully', async () => {
  const result = await calculate('bazi-ziwei', { question: '原盘总览', birth: unknownBirth, gender: 'female', currentTime });
  const token = await packRepromptToken(result, 4096);
  assert.match(token, /^mingyu:v2:d2:/u);
  await success(await request('/api/prompt', { question: '继续', repromptToken: token }));
  assert.equal(result.data.alignment.kind, 'candidates');
  result.data.alignment.candidates.pop();
  await assert.rejects(toCompactResult(result, 4096), /无法重建相同的精简盘面/u);
});

function readRebuildRecipe(token: string) {
  assert.match(token, /^mingyu:v2:d2:/u);
  return JSON.parse(inflateRawSync(Buffer.from(token.slice('mingyu:v2:d2:'.length), 'base64url')).toString());
}

function encodeRebuildRecipe(recipe: object) {
  return `mingyu:v2:d2:${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
}

function legacyRebuildDigest(envelope: object, data: unknown) {
  const json = JSON.stringify({ ...envelope, data }, (_, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
  return createHash('sha256').update(json).digest('base64url');
}

test('Minglu d2 v2 round-trips between HTTP and MCP, validates caller data and verifies a v1 recipe', async () => {
  const method = 'minglu';
  const input = { birth: unknownBirth, question: '今年事业如何', currentTime, gender: 'female', include: { all: true },
    location, outputLanguage: 'en' };
  const args = { method, input, responseMode: 'compact' };
  const result = await success(await request('/api/calculate', { method, input, responseMode: 'full' }));
  const { repromptToken } = await success(await request('/api/calculate', args));
  const { digest, input: savedInput, rebuildVersion, staticDataVersion, ...envelope } = readRebuildRecipe(repromptToken);
  assert.equal(rebuildVersion, 2);
  assert.equal(envelope.data, undefined);
  assert.equal(Object.hasOwn(envelope, 'timingMode'), false);
  const mcpRequest = post('/mcp?mode=router', { jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'calculate', arguments: args } });
  mcpRequest.headers.set('accept', 'application/json, text/event-stream');
  const rpc = await success(await worker.fetch(mcpRequest, env));
  assert.equal(rpc.result.structuredContent.repromptToken, repromptToken);

  const reverseKeys = (record: object) => Object.fromEntries(Object.entries(record).reverse());
  const reordered = { ...result, data: { ...reverseKeys(result.data), input: reverseKeys(result.data.input) } };
  const reorderedToken = await packRepromptToken(reordered, REMOTE_COMPACT_BYTES);
  assert.equal(readRebuildRecipe(reorderedToken).digest, digest);
  await assert.rejects(packRepromptToken({ ...result, data: { ...result.data, markdown: '已篡改' } }, REMOTE_COMPACT_BYTES),
    /无法重建相同的精简盘面/u);

  const legacyToken = encodeRebuildRecipe({ ...envelope, input: savedInput, rebuildVersion: 1, staticDataVersion,
    digest: legacyRebuildDigest(envelope, result.data) });
  const followup = { method, question: '明年三月呢？', currentTime };
  const expected = await success(await request('/api/prompt', { ...followup, result }));
  for (const token of [repromptToken, reorderedToken, legacyToken]) {
    const restored = await unpackRepromptToken(token, REMOTE_COMPACT_BYTES);
    assert.deepEqual(JSON.parse(JSON.stringify(restored.data)), result.data);
    assert.deepEqual(await success(await request('/api/prompt', { ...followup, repromptToken: token })), expected);
    const recipe = readRebuildRecipe(token);
    const tamperedToken = encodeRebuildRecipe({ ...recipe, input: { ...recipe.input, birth: { ...recipe.input.birth, day: 16 } } });
    await failure(await request('/api/prompt', { ...followup, repromptToken: tamperedToken }), 400,
      'REPROMPT_TOKEN_INVALID', /重建盘面与原盘摘要不一致/u);
  }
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
    const previous = getTransientFortuneTimingMode();
    setTransientFortuneTimingMode(mode);
    let token: string;
    try {
      const result = await calculate(method, input);
      token = await packRepromptToken(result, 4096);
      assert.equal(readRebuildRecipe(token).timingMode, mode);
    } finally {
      setTransientFortuneTimingMode(previous);
    }
    assert.equal((await success(await send(token))).prompt.text, expected.prompt.text);
    await measureWarmCpu(t, `Minglu minified d2 ${mode} to auto`, () => send(token), 200, 8, 8);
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

test('versionless BaZi–Ziwei d2 recipes still verify using the original digest', async () => {
  const method = 'bazi-ziwei';
  const input = { birth: unknownBirth, question: '原盘总览', currentTime, gender: 'female', prompt: { candidateIndex: 0 } };
  const result = await calculate(method, input);
  const { digest: _digest, input: savedInput, rebuildVersion, staticDataVersion, ...envelope } =
    readRebuildRecipe(await packRepromptToken(result, 4096));
  assert.equal(rebuildVersion, 2);
  const repromptToken = encodeRebuildRecipe({ ...envelope, input: savedInput, staticDataVersion,
    digest: legacyRebuildDigest(envelope, result.data) });
  const restored = await unpackRepromptToken(repromptToken);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.data)), JSON.parse(JSON.stringify(result.data)));
  const followup = { method, question: '继续', currentTime, prompt: { candidateIndex: 1 } };
  assert.deepEqual(await success(await request('/api/prompt', { ...followup, repromptToken })),
    await success(await request('/api/prompt', { ...followup, result })));
});

test('repeated 47-hour civil day stays available locally and fails the Worker budget before issuing a snapshot', async () => {
  const method = 'bazi-ziwei';
  const input = { birth: repeatedBirth, question: '今年事业如何', currentTime, gender: 'female' };
  const local = await calculate(method, input);
  assert.ok(Buffer.byteLength(JSON.stringify(local)) > 1024 * 1024);
  for (const responseMode of ['full', 'compact']) {
    await failure(await request('/api/calculate', { method, input, responseMode }), 422, 'REMOTE_BUDGET_EXCEEDED', /回拨.*全天候选/u);
  }
  const token = await packRepromptToken(local, 4096);
  await failure(await request('/api/prompt', { repromptToken: token, question: '继续' }), 422, 'REMOTE_BUDGET_EXCEEDED', /回拨/u);
});

test('the first compact conversion uses a fresh remote snapshot while raw packing, copies and edits verify it', async () => {
  const method = 'bazi-ziwei';
  const input = { question: '原盘总览', birth: unknownBirth, gender: 'female', currentTime };
  let reads = 0;
  const context = remoteCalculationContext(method, { enabledMethods: [method], async staticDataset(name) {
    reads++;
    return localStaticDataset(name);
  } });
  const result = await calculate(method, input, context);
  const calculationReads = reads;
  assert.ok(calculationReads > 0);
  const fresh = await toCompactResult(result, REMOTE_COMPACT_BYTES, context);
  assert.match(fresh.repromptToken, /^mingyu:v2:d2:/u);
  assert.equal(reads, calculationReads);
  assert.equal(await packRepromptToken(result, REMOTE_COMPACT_BYTES, context), fresh.repromptToken);
  assert.equal(reads, 2 * calculationReads);
  const copy = JSON.parse(JSON.stringify(result));
  assert.equal((await toCompactResult(copy, REMOTE_COMPACT_BYTES, context)).repromptToken, fresh.repromptToken);
  assert.equal(reads, 3 * calculationReads);
  const edited = await calculate(method, input, context);
  assert.equal(edited.data.alignment.kind, 'candidates');
  edited.data.alignment.candidates.pop();
  await assert.rejects(toCompactResult(edited, REMOTE_COMPACT_BYTES, context), /无法重建相同的精简盘面/u);
  assert.equal(reads, 5 * calculationReads);

  const fromHttp = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
  assert.equal(fromHttp.repromptToken, fresh.repromptToken);
  await success(await request('/api/prompt', { repromptToken: fromHttp.repromptToken, question: '继续' }));
});

test('a two-second return and releasing page with over 512 metrics round-trips through full JSON and d1', async () => {
  const method = 'astrolabe-range';
  const input = { birth: shanghaiSkyBirth, currentTime, question: '运势',
    range: { start: shanghaiRangeStart, end: '1990-05-15T05:30:02Z', pageSize: 2 },
    flow: { reference: { kind: 'year', year: 2025 }, techniques: ['solar-return', 'zodiacal-releasing'] } };
  const result = await success(await request('/api/calculate', { method, input }));
  const metrics = result.data.branches[0].metrics;
  const metricCount = Object.keys(metrics).length;
  assert.ok(metricCount > 512 && metricCount <= 1024);
  assert.equal(result.data.range.endIndex, 2);
  const { repromptToken } = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
  assert.match(repromptToken, /^mingyu:v2:d1:/u);
  const followup = { method, question: '继续', currentTime };
  const full = await success(await request('/api/prompt', { ...followup, result }));
  assert.deepEqual(await success(await request('/api/prompt', { ...followup, repromptToken })), full);

  const firstKey = Object.keys(metrics)[0]!;
  const invalidMaps = [
    { ...metrics, [firstKey]: { first: { value: 1 }, last: 1, min: 1, max: 1 } },
    Object.fromEntries(Array.from({ length: 1025 }, (_, index) => [`metric.${index}`, metrics[firstKey]])),
  ];
  for (const invalid of invalidMaps) {
    result.data.branches[0].metrics = invalid;
    await failure(await request('/api/prompt', { ...followup, result }), 400, 'INPUT_VALIDATION_ERROR', /超过远端校验限制/u);
    await failure(await request('/api/prompt', { ...followup, repromptToken: await packRepromptToken(result) }), 400,
      'INPUT_VALIDATION_ERROR', /超过远端校验限制/u);
  }
});

test('January day and month questions use the civil year before the annual pillar changes', async () => {
  const january = '2026-01-15T04:00:00Z';
  const dayQuestion = '明天运势如何';
  const monthQuestion = '明年 6 月运势如何';
  const common = { birth: { ...birth, month: 1 }, gender: 'female', currentTime: january };
  const ziweiHeading = '【运限动态与流年四化（压平精要）】';
  const baziHeading = '【岁运动态与格局引动（压平精要）】';
  for (const referenceTime of [undefined, january]) {
    const input = { ...common, referenceTime };
    const ziwei = await calculate('ziwei', { ...input, question: dayQuestion });
    assert.match(promptBlock(ziwei.prompt.text, ziweiHeading), /流年：2025乙巳[^\n]*\n[\s\S]+参考流日：1\/16庚寅/u);
    for (const method of ['bazi', 'minglu'] as const) {
      const details = { ...input, ...(method === 'minglu' ? { prompt: { detailMode: 'full' } } : {}) };
      const day = await calculate(method, { ...details, question: dayQuestion });
      const dayBlock = promptBlock(day.prompt.text, baziHeading);
      assert.match(dayBlock, /流年：2025乙巳/u);
      assert.match(dayBlock, /流日：1\/16庚寅/u);
      const month = await calculate(method, { ...details, question: monthQuestion });
      const monthBlock = promptBlock(month.prompt.text, baziHeading);
      assert.match(monthBlock, /2027\/6月/u);
      assert.doesNotMatch(monthBlock, /2026\/6月/u);
    }
  }
  const method = 'minglu';
  const args = { method, input: { ...common, referenceTime: january, question: dayQuestion, location,
    include: { all: true }, prompt: { detailMode: 'full' } } };
  const result = await success(await request('/api/calculate', args));
  const compact = await success(await request('/api/calculate', { ...args, responseMode: 'compact' }));
  assert.match(compact.repromptToken, /^mingyu:v2:d2:/u);
  for (const saved of [{ method, result }, { repromptToken: compact.repromptToken }]) {
    const followed = await success(await request('/api/prompt', { ...saved, question: monthQuestion, currentTime: january }));
    assert.match(promptBlock(followed.prompt.text, baziHeading), /2027\/6月/u);
  }
});

test('profections use the consultation date for its annual row and the native civil date for tomorrow', async () => {
  const method = 'astrolabe';
  const heading = '【小限与年运窗口（压平精要）】';
  const skyBirth = { ...date, hour: 14, minute: 30, second: 0, timezone: 8, ...location };
  const flow = { reference: { kind: 'instant', at: '2035-01-15T00:00:00Z' }, techniques: ['profection'] };
  const args = { method, input: { birth: skyBirth, flow, question: '明年 6 月', currentTime } };
  const result = await success(await request('/api/calculate', args));
  assert.match(promptBlock(result.prompt.text, heading), /2026\(36岁·1宫[^)]+·当前\)/u);
  assert.equal(result.data.flow.profection.ageYears, 44);
  const compact = await success(await request('/api/calculate', { ...args, responseMode: 'compact' }));
  for (const saved of [{ method, result }, { repromptToken: compact.repromptToken }]) {
    const month = await success(await request('/api/prompt', { ...saved, question: '明年 6 月', currentTime }));
    assert.match(promptBlock(month.prompt.text, heading), /2026\(36岁·1宫[^)]+·当前\)/u);
    const year = await success(await request('/api/prompt', { ...saved, question: '2035年事业', currentTime }));
    assert.match(promptBlock(year.prompt.text, heading), /2035\(44岁·9宫/u);
  }

  const laBirth = { ...skyBirth, month: 1, day: 2, timezone: undefined, latitude: 34.05, longitude: -118.25,
    timeZoneId: 'America/Los_Angeles' };
  const laInput = { birth: laBirth, currentTime: '2026-01-01T02:00:00Z' };
  for (const question of ['明天事业', '2026年1月1日事业']) {
    const chart = await success(await request('/api/calculate', { method, input: { ...laInput, question } }));
    assert.match(promptBlock(chart.prompt.text, heading), /2026\(35岁·12宫/u);
  }
});

test('Ziwei renders the actual 2101 annual pillar once', async () => {
  const method = 'ziwei';
  const referenceTime = '2101-06-15T04:00:00Z';
  const input = { birth, gender: 'female', question: '今年运势', currentTime: referenceTime, referenceTime };
  const result = await success(await request('/api/calculate', { method, input }));
  const heading = '【运限动态与流年四化（压平精要）】';
  const block = promptBlock(result.prompt.text, heading);
  assert.match(block, /流年：2101辛酉\([^\n]+2102壬戌\([^\n]+2103癸亥/u);
  assert.equal(block.match(/2101辛酉/gu)?.length, 1);
});

test('same-year profection keeps the consultation age and also renders the flow target', async () => {
  const method = 'astrolabe';
  const heading = '【小限与年运窗口（压平精要）】';
  const flow = { reference: { kind: 'instant', at: '2026-01-15T00:00:00Z' }, techniques: ['profection'] };
  const question = '明年 6 月';
  const input = { birth: { ...date, hour: 14, minute: 30, second: 0, timezone: 8, ...location }, flow, question, currentTime };
  const result = await success(await request('/api/calculate', { method, input }));
  const compact = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
  const followed = await success(await request('/api/prompt', { repromptToken: compact.repromptToken, question, currentTime }));
  for (const text of [result.prompt.text, followed.prompt.text]) {
    const block = promptBlock(text, heading);
    assert.match(block, /2026\(36岁·1宫[^)]+·当前\)/u);
    assert.match(block, /2027\(37岁·2宫/u);
    assert.match(block, /推运目标：2026-01-15 08:00:00（当地）35岁·12宫/u);
    assert.match(block, /2027年目标年主/u);
  }
  assert.equal(result.data.flow.profection.ageYears, 35);
  assert.equal(result.data.flow.profection.annual.house, 12);
});

test('BaZi and Ziwei include the civil target year beside the pre-boundary annual years', async () => {
  const consultation = '2026-01-15T04:00:00Z';
  const common = { birth: { ...birth, month: 1 }, gender: 'female', currentTime: consultation, referenceTime: consultation };
  for (const [method, heading] of [
    ['bazi', '【岁运动态与格局引动（压平精要）】'],
    ['ziwei', '【运限动态与流年四化（压平精要）】'],
  ] as const) {
    for (const question of ['明年 6 月', '2027年6月']) {
      const result = await calculate(method, { ...common, question });
      const block = promptBlock(result.prompt.text, heading);
      const annual = block.split('\n').find((line) => line.startsWith('流年：'));
      assert.ok(annual);
      assert.deepEqual(annual.match(/\d{4}[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/gu),
        ['2025乙巳', '2026丙午', '2027丁未']);
      assert.match(block, /2027(?:\/|年)6月/u);
    }
  }
});

test('Minglu Qizheng uses the Shanghai civil day and the same palace clock as the standalone engine', async () => {
  const place = { latitude: 31.2, longitude: 121.5 };
  const civil = { year: 1990, month: 6, day: 15, timeZoneId: 'Asia/Shanghai' };
  const clock = { kind: 'exact', hour: 0, minute: 15, second: 0 } as const;
  for (const timeStandard of ['civil', 'true-solar'] as const) {
    const question = '本命';
    const result = await calculate('minglu', { question, currentTime, location: place,
      birth: { ...civil, clock, timeStandard, ...(timeStandard === 'true-solar' ? { longitude: place.longitude } : {}) },
      include: { qizheng: true, astrolabe: false, ziwei: false, bazhai: false },
    });
    const independent = await calculate('qizheng', { question, currentTime,
      birth: { ...civil, hour: clock.hour, minute: clock.minute, second: clock.second, ...place, timeStandard },
    });
    const chart = result.data.qizheng;
    assert.ok(chart);
    assert.equal(chart.basis.utcDateTime, '1990-06-14T15:15:00.000Z');
    assert.equal(chart.basis.timezone, 8);
    assert.equal(chart.basis.civilTimezone, 9);
    assert.equal(chart.basis.timeZoneId, civil.timeZoneId);
    assert.deepEqual(chart.basis.palaceClock, independent.data.basis.palaceClock);
    assert.deepEqual(chart.illumination, independent.data.illumination);
    assert.equal(chart.illumination.window.startUtcMs, Date.parse('1990-06-14T15:00:00Z'));
    assert.equal(chart.illumination.window.endUtcMs, Date.parse('1990-06-15T15:00:00Z'));
    if (timeStandard === 'civil') {
      const source = result.data.input;
      const old = await computeMinglu(source, question, undefined, currentTime, { legacyQizhengBirth: true });
      assert.equal(old.qizhengResult?.data.illumination.window.startUtcMs, Date.parse('1990-06-13T16:00:00Z'));
      const archived = { ...result, data: renderMingluPrompt(source, old, question).data };
      const followed = await success(await request('/api/prompt', { method: 'minglu', result: archived, question, currentTime }));
      assert.equal(followed.prompt.text, result.prompt.text);
    }
  }
});

test('unknown-time BaZi preserves full JSON across fortune directions, a jie and a leap-day clamp', async () => {
  const cases = [
    [{ year: 1990, month: 6, day: 15, timezone: 8 }, 'male', 'round-day', '8865603fe8b7a2543847fd1625ea01496cf8e4e3d9078f129b9b0dd9742974b5'],
    [{ year: 1990, month: 6, day: 15, timezone: 8 }, 'female', 'round-day', '446cb245120be45ca52a51e4ed302637e6c4fa42a98fa59368d76aa23d0d4fec'],
    [{ year: 1990, month: 6, day: 6, timezone: 8 }, 'female', 'exact-3days', '34fc79db7574f2ac164627917dad4a97ea679d3f34f5627e0b78545df352ef2a'],
    [{ year: 1992, month: 2, day: 29, timezone: 8 }, 'female', 'round-day', 'f62ffaa588897ebf68d88407c18dfca56f1a96cff60aad50c8bf8cb2ecc09553'],
  ] as const;
  for (const [input, gender, fortuneRule, hash] of cases) {
    const data = await calculateUnknownBaziTime(input, gender, undefined, resolveBaziRules({ fortuneRule }));
    assert.equal(createHash('sha256').update(JSON.stringify(data)).digest('hex'), hash);
  }
});

test('unknown-time BaZi segments own their repeated pillar facts', async () => {
  const { segments } = await calculateUnknownBaziTime({ year: 1990, month: 6, day: 15, timezone: 8 });
  const [first, second] = segments;
  for (const key of ['year', 'month', 'day'] as const) {
    const a = first.pillars[key];
    const b = second.pillars[key];
    assert.deepEqual(a, b);
    assert.notStrictEqual(a, b);
    assert.notStrictEqual(a.voidBranches, b.voidBranches);
    assert.notStrictEqual(a.hiddenStems, b.hiddenStems);
    for (const [index, stem] of a.hiddenStems.entries()) assert.notStrictEqual(stem, b.hiddenStems[index]);
  }
});

test('unknown-time fortune samples contiguous segments together and keeps gaps out of the extrema', async () => {
  const input = { year: 1990, month: 6, day: 15, timezone: 8 };
  const data = await calculateUnknownBaziTime(input, 'male');
  const { pillars } = data.segments[0]!;
  const gender = 'male';
  const seed = data.segments[0]!.startTimestamp;
  for (const fortuneRule of ['exact-3days', 'round-day'] as const) {
    const options = { yearStem: pillars.year.gan, monthPillar: pillars.month.ganZhi, fortuneRule };
    const { term } = calculateDecadalTimeline(seed, gender, options);
    // These windows have the same supplied pillars, but straddle a real jie.
    const windows = [[-4, -2], [-2, 2], [3, 6]].map(([start, end]) => ({
      startTimestamp: term.timestamp + start * 1000, endTimestamp: term.timestamp + end * 1000, pillars,
    }));
    const actual = computeApproximateFortune(windows, gender, { fortuneRule });
    assert.ok(actual);
    const exhaustive = windows.flatMap(({ startTimestamp, endTimestamp }) =>
      Array.from({ length: (endTimestamp - startTimestamp) / 1000 }, (_, index) =>
        calculateDecadalTimeline(startTimestamp + index * 1000, gender, options)));
    for (const [index, cycle] of actual.cycles.entries()) {
      const starts = exhaustive.map((timeline) => timeline.cycles[index]!.startTimestamp);
      const ends = exhaustive.map((timeline) => timeline.cycles[index]!.endTimestamp);
      assert.deepEqual(
        [cycle.startTimestamp, cycle.latestStartTimestamp, cycle.earliestEndTimestamp, cycle.endTimestamp],
        [Math.min(...starts), Math.max(...starts), Math.min(...ends), Math.max(...ends)],
      );
    }
  }
});

test('minified Worker measures conv2-r2 unknown Minglu and enforces both natal-range caps', async (t) => {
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
  await measureWarmCpu(t, 'Minglu R3 unknown May all compact', () => send('minglu', r3), 200);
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

test('Minglu rejects object-valued synthesis topics as tampered snapshots', async () => {
  const method = 'minglu';
  const result = await success(await request('/api/calculate', { method, input: {
    birth, gender: 'female', location, question: '总览', currentTime,
  } }));
  result.data.crossSynthesis.topic = { toString: 1, valueOf: 1 };
  await failure(await request('/api/prompt', { method, result, question: '继续' }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
  const repromptToken = await packRepromptToken(result);
  assert.match(repromptToken, /^mingyu:v2:d1:/u);
  await failure(await request('/api/prompt', { repromptToken, question: '继续' }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
});

test('minified Worker measures every conv1-r2 warm CPU workload', async (t) => {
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

test('conv3-r2 minified Worker CPU regressions', async (t) => {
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
    ['2055-09-03T04:17:19Z', '2055-09-08T04:17:19Z', DEFAULT_ASTROLABE_PERIOD_BODIES.filter((body) => body !== 'moon'), 5, 422],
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

test('IANA buckets and civil candidates match direct Intl and the original 73 probes', () => {
  const cases = {
    'Asia/Shanghai': ['1900-01-01', '1901-01-01', '1919-04-13', '1949-05-01', '1986-05-04', '1986-09-14',
      '1987-04-12', '1987-09-13', '1988-04-17', '1988-09-11', '1989-04-16', '1989-09-17',
      '1990-04-15', '1990-09-16', '1991-04-14', '1991-09-15', '2100-12-31'],
    'Pacific/Auckland': ['0001-01-01', '1900-01-01', '1946-01-01', '2024-04-07', '2024-09-29', '2100-12-31'],
    'America/Los_Angeles': ['0001-01-01', '1900-01-01', '1945-09-30', '2024-03-10', '2024-11-03', '2100-12-31'],
    'Australia/Lord_Howe': ['2024-04-07', '2024-10-06'],
    'Asia/Kathmandu': ['1920-01-01', '1986-01-01'],
    'Pacific/Apia': ['2011-12-29', '2011-12-30', '2011-12-31'],
    'Pacific/Kiritimati': ['1900-01-01', '1994-12-30', '1994-12-31', '1995-01-01'],
    'Pacific/Kwajalein': ['1900-01-01', '1969-09-30', '1969-10-01', '1993-08-21'],
    'Africa/Monrovia': ['1919-03-01', '1972-01-07'],
    'Europe/Amsterdam': ['0001-01-01', '1582-10-10', '1900-01-01', '1937-07-01'],
  };
  for (const [timeZoneId, dates] of Object.entries(cases)) {
    const format = new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneId, calendar: 'gregory', numberingSystem: 'latn',
      hourCycle: 'h23', era: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const wallAt = (at: number) => {
      const p = Object.fromEntries(format.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
      return createUtcTimestamp(p.era === 'BC' ? 1 - Number(p.year) : Number(p.year), Number(p.month) - 1, Number(p.day),
        Number(p.hour), Number(p.minute), Number(p.second));
    };
    const directOffset = (at: number) => (wallAt(at) - Math.floor(at / 1000) * 1000) / HOUR_MS;
    const read = createTimezoneOffsetReader(` ${timeZoneId} `);
    const midnights = dates.map((date) => Date.parse(`${date}T00:00:00Z`));
    const anchorDates = new Set(midnights);
    const nearbyDates = new Set(midnights.flatMap((midnight) => [-2, -1, 0, 1, 2]
      .map((days) => midnight + days * 24 * HOUR_MS).filter((at) => at >= createUtcTimestamp(1, 0, 1))));
    for (const midnight of nearbyDates) {
      const clocks = anchorDates.has(midnight)
        ? [[0, 0, 0], [0, 15, 0], [1, 45, 0], [2, 0, 0], [2, 30, 0], [3, 0, 0], [12, 34, 56], [23, 59, 59]]
        : [[1, 45, 0], [12, 34, 56]];
      for (const [hour, minute, second] of clocks) {
        const wall = midnight + ((hour * 60 + minute) * 60 + second) * 1000;
        const offsets = new Set(Array.from({ length: 73 }, (_, index) => directOffset(wall + (index - 36) * HOUR_MS)));
        const expected = [...offsets].map((offset) => ({ offset, utcTimestamp: shiftUtcTimestampByTimezone(wall, -offset) }))
          .filter(({ utcTimestamp }) => wallAt(utcTimestamp) === wall).sort((a, b) => a.utcTimestamp - b.utcTimestamp);
        const date = new Date(wall);
        assert.deepEqual(listCivilTimeCandidates({ ...getUtcDateTimeParts(date), timeZoneId }), expected, `${timeZoneId} ${date.toISOString()}`);
      }
    }
    for (const date of dates) {
      const midnight = Date.parse(`${date}T00:00:00Z`);
      for (let at = midnight - 18 * HOUR_MS; at <= midnight + 36 * HOUR_MS; at += 15 * 60_000) {
        const offset = directOffset(at);
        assert.equal(read(at), offset, `${timeZoneId} ${new Date(at).toISOString()}`);
        for (const probe of [at - 1, at + 999, at - 0.5]) assert.equal(read(probe), directOffset(probe));
        if (offset !== directOffset(at + 15 * 60_000)) {
          for (let second = at; second < at + 15 * 60_000; second += 1000) assert.equal(read(second), directOffset(second));
        }
      }
    }
  }
});

test('same-year date and month profection targets leave the consultation year lord intact', async () => {
  const method = 'astrolabe';
  const heading = '【小限与年运窗口（压平精要）】';
  const input = { birth: { ...shanghaiSkyBirth, timeZoneId: undefined, timezone: 8, month: 6 }, currentTime: '2026-01-15T04:00:00Z' };
  for (const [question, day] of [['2026年9月1日事业', '1日'], ['2026年9月事业', '']]) {
    for (const flow of [undefined, { reference: { kind: 'instant', at: '2026-09-01T04:00:00Z' }, techniques: ['profection'] }]) {
      const compact = await success(await request('/api/calculate', { method, input: { ...input, question, flow }, responseMode: 'compact' }));
      assert.match(compact.repromptToken, /^mingyu:v2:d1:/u);
      const replay = await success(await request('/api/prompt', { repromptToken: compact.repromptToken, question }));
      const block = promptBlock(compact.prompt.text, heading);
      assert.match(block, /2026\(35岁·12宫[^)]+·当前\)/u);
      assert.match(block, /当前年主：水星/u);
      assert.match(block, new RegExp(`推运目标：2026年9月${day} 36岁·1宫[^\n]+年主金星`, 'u'));
      assert.equal(promptBlock(replay.prompt.text, heading), block);
    }
  }
});

test('Minglu explicit China DST and Shanghai use the same Qizheng civil day and birthday', async () => {
  const method = 'minglu';
  const question = '今年事业';
  const referenceTime = '2026-06-14T15:30:00Z';
  const input = { question, currentTime: referenceTime, referenceTime, gender: 'female',
    location: { latitude: 31.2, longitude: 121.5 }, include: { qizheng: true },
    birth: { year: 1990, month: 6, day: 15, clock: { kind: 'exact', hour: 0, minute: 15, second: 0 } } };
  const iana = await success(await request('/api/calculate', { method, input: { ...input, birth: { ...input.birth, timeZoneId: 'Asia/Shanghai' } } }));
  const explicit = await success(await request('/api/calculate', { method, input: { ...input, birth: { ...input.birth, timezone: 8, applyChinaDst: true } } }));
  const chart = explicit.data.qizheng;
  assert.deepEqual(chart.basis, iana.data.qizheng.basis);
  assert.deepEqual(chart.illumination, iana.data.qizheng.illumination);
  assert.equal(chart.illumination.window.startUtcMs, Date.parse('1990-06-14T15:00:00Z'));
  assert.deepEqual(chart.timeLords.currentMinorLimit, iana.data.qizheng.timeLords.currentMinorLimit);
  assert.equal(chart.timeLords.currentMinorLimit.completedAge, 35);
  assert.equal(chart.timeLords.currentMinorLimit.palace, '相貌');
  const source = explicit.data.input;
  const old = await computeMinglu(source, question, undefined, referenceTime, { legacyQizhengBirth: true });
  assert.equal(old.qizhengResult?.data.timeLords?.currentMinorLimit.completedAge, 36);
  const archived = { ...explicit, data: renderMingluPrompt(source, old, question).data };
  const replay = await success(await request('/api/prompt', { method, result: archived, question }));
  assert.equal(replay.prompt.text, explicit.prompt.text);
});

test('Qizheng no-flow prompts use the Los Angeles consultation date on both sides of New Year', async () => {
  const method = 'qizheng';
  const heading = '【行限与流年小限（压平精要）】';
  const question = '明年6月事业';
  const birth = { ...shanghaiSkyBirth, month: 6, latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles' };
  for (const [currentTime, firstYear] of [['2026-01-01T02:00:00Z', 2026], ['2026-01-01T08:00:00Z', 2027]] as const) {
    const input = { birth, question, currentTime };
    const compact = await success(await request('/api/calculate', { method, input, responseMode: 'compact' }));
    assert.match(compact.repromptToken, /^mingyu:v2:d1:/u);
    const replay = await success(await request('/api/prompt', { repromptToken: compact.repromptToken, question }));
    const block = promptBlock(compact.prompt.text, heading);
    assert.match(block, new RegExp(`^洞微大限：${firstYear - 1990}虚岁`, 'mu'));
    assert.match(block, new RegExp(`^流年小限：${firstYear - 1}[^（(]+\\(${firstYear - 1992}周岁[^\n]+${firstYear}[^（(]+\\(${firstYear - 1991}周岁`, 'mu'));
    assert.equal(promptBlock(replay.prompt.text, heading), block);
  }
});

test('Minglu forwards explicit China DST rules outside summer and across spring-forward', async () => {
  const question = '今年事业';
  const referenceTime = '1990-06-14T16:00:00Z';
  for (const [year, month, day] of [[1990, 4, 15], [1980, 6, 15]]) {
    const common = { question, currentTime: referenceTime, referenceTime, gender: 'female', location, include: { qizheng: true } };
    const date = { year, month, day, clock: { kind: 'exact', hour: 0, minute: 15, second: 0 } };
    const shanghai = await calculate('minglu', { ...common, birth: { ...date, timeZoneId: 'Asia/Shanghai' } });
    const explicit = await calculate('minglu', { ...common, birth: { ...date, timezone: 8, applyChinaDst: true } });
    const chart = explicit.data.qizheng;
    assert.equal(chart.basis.timeZoneId, 'Asia/Shanghai');
    assert.deepEqual(chart.illumination, shanghai.data.qizheng.illumination);
    assert.deepEqual(chart.timeLords.currentMinorLimit, shanghai.data.qizheng.timeLords.currentMinorLimit);
    if (year === 1990) {
      assert.equal(chart.illumination.window.endUtcMs - chart.illumination.window.startUtcMs, 23 * HOUR_MS);
    } else {
      assert.equal(chart.timeLords.currentMinorLimit.completedAge, 10);
      const fixed = await calculate('minglu', { ...common, birth: { ...date, timezone: 8 } });
      assert.notEqual(chart.timeLords.currentMinorLimit.palace, fixed.data.qizheng.timeLords.currentMinorLimit.palace);
    }
    const saved = await computeMinglu(explicit.data.input, question, undefined, referenceTime, { legacyQizhengBirth: true });
    const result = { ...explicit, data: renderMingluPrompt(explicit.data.input, saved, question).data };
    assert.equal((await success(await request('/api/prompt', { method: 'minglu', result, question, currentTime: referenceTime }))).prompt.text,
      explicit.prompt.text);
  }
  const historical = await calculate('minglu', { question, currentTime, location, include: { qizheng: true },
    birth: { ...birth, year: 1900, applyChinaDst: true } });
  assert.equal(historical.data.qizheng.basis.timeZoneId, 'Asia/Shanghai');
  assert.equal(historical.data.qizheng.basis.utcTimestamp, historical.data.bazi.chart.basis.utcTimestamp);
});

test('both natal and range calculations pin omitted currentTime through d1 replay', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(currentTime) });
  const skyBirth = { ...date, ...location, timezone: 8, hour: 14, minute: 30, second: 0 };
  const question = '明年1月25日的运势';
  for (const method of ['qizheng', 'qizheng-range', 'astrolabe', 'astrolabe-range'] as const) {
    const input = { birth: skyBirth, question, ...(method.endsWith('-range') ? {
      range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z' },
    } : {}) };
    t.mock.timers.setTime(Date.parse(currentTime));
    const pending = calculate(method, input);
    t.mock.timers.setTime(Date.parse('2027-06-15T04:00:00Z'));
    const result = await pending;
    const expected = await calculate(method, { ...input, currentTime: result.currentTime });
    assert.equal(result.currentTime, new Date(currentTime).toISOString(), method);
    assert.equal(result.prompt.text, expected.prompt.text, method);
    const repromptToken = await packRepromptToken(result);
    assert.match(repromptToken, /^mingyu:v2:d1:/u);
    const replay = await success(await request('/api/prompt', { repromptToken, question }));
    assert.equal(replay.prompt.text, result.prompt.text, method);
  }
});

test('Qizheng resolves a relative date against the flow instant in the birth zone', async () => {
  const question = '1月25日的事业';
  const input = { question, gender: 'female', currentTime,
    birth: { ...shanghaiSkyBirth, latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles' },
    flow: { kind: 'instant', at: '2026-02-01T02:00:00Z' } };
  const heading = '【行限与流年小限（压平精要）】';
  const actual = await calculate('qizheng', input);
  assert.equal(actual.data.flowing.time.localDateTime, '2026-01-31T18:00:00');
  const expected = await calculate('qizheng', { ...input, question: '2026年1月25日的事业' });
  assert.equal(promptBlock(actual.prompt.text, heading), promptBlock(expected.prompt.text, heading));
});

test('astrolabe keeps both same-year date targets across a birthday and deduplicates a matching flow', async () => {
  const method = 'astrolabe';
  const question = '比较2026年6月1日与2026年9月1日';
  const input = { question, currentTime: '2026-01-15T04:00:00Z',
    birth: { ...shanghaiSkyBirth, timeZoneId: undefined, timezone: 8, month: 6 },
    flow: { reference: { kind: 'instant', at: '2026-09-01T04:00:00Z' }, techniques: ['profection'] } };
  const result = await calculate(method, input);
  const block = promptBlock(result.prompt.text, '【小限与年运窗口（压平精要）】');
  assert.match(block, /2026\(35岁·12宫[^)]+·当前\)/u);
  assert.match(block, /推运目标：2026年6月1日 35岁·12宫[^\n]+年主水星/u);
  assert.match(block, /推运目标：2026年9月1日 36岁·1宫[^\n]+年主金星/u);
  assert.equal(block.match(/推运目标：/gu)?.length, 2);
  const repromptToken = await packRepromptToken(result);
  assert.equal((await success(await request('/api/prompt', { repromptToken, question }))).prompt.text, result.prompt.text);
});

test('Los Angeles profections use each timestamp across the birthday and emit a matching flow only once', async () => {
  const method = 'astrolabe';
  const input = { currentTime: '2026-01-15T04:00:00Z',
    birth: { ...shanghaiSkyBirth, month: 6, latitude: 34.05, longitude: -118.25, timeZoneId: 'America/Los_Angeles' } };
  const heading = '【小限与年运窗口（压平精要）】';
  const compared = await calculate(method, { ...input, question: '比较2026-06-16T02:00:00Z与2026-06-15T12:00:00-07:00' });
  const block = promptBlock(compared.prompt.text, heading);
  assert.match(block, /推运目标：2026年6月16日 36岁/u);
  assert.match(block, /推运目标：2026年6月15日 35岁/u);
  const beforeBirthdayYear = { ...input, currentTime: '2025-01-15T04:00:00Z' };
  const twoInstants = '比较2026-06-15T12:00:00-07:00与2026-06-15T19:00:00-07:00';
  const sameDate = await calculate(method, { ...beforeBirthdayYear, question: twoInstants });
  const lines = promptBlock(sameDate.prompt.text, heading).split('\n').filter((line) => line.startsWith('推运目标：'));
  assert.equal(lines.length, 2);
  assert.match(lines[0], /2026年6月15日 35岁·12宫/u);
  assert.match(lines[1], /2026年6月15日 36岁·1宫/u);
  const repromptToken = await packRepromptToken(sameDate);
  assert.equal((await success(await request('/api/prompt', { repromptToken, question: twoInstants }))).prompt.text, sameDate.prompt.text);
  const at = '2026-09-01T02:00:00Z';
  for (const question of [`${at}的运势`, '2026-08-31T19:00:00-07:00的运势', '2026年8月31日的运势']) {
    const result = await calculate(method, { ...input, question,
      flow: { reference: { kind: 'instant', at }, techniques: ['profection'] } });
    assert.equal(promptBlock(result.prompt.text, heading).match(/推运目标：/gu)?.length, 1, question);
  }
});

test('remote true-solar all-day candidates are guarded while a selected shichen can run', async (t) => {
  const minified = await loadMinifiedWorker();
  for (const method of ['bazi', 'ziwei', 'bazi-ziwei'] as const) {
    const input = { question: '今年事业', currentTime, gender: 'male',
      birth: { ...unknownBirth, timeStandard: 'true-solar', longitude: location.longitude } };
    const send = (responseMode: 'full' | 'compact', source: unknown = input) =>
      minified.fetch(post('/api/calculate', { method, input: source, responseMode }), env);
    for (const mode of ['full', 'compact'] as const) {
      await failure(await send(mode), 422, 'REMOTE_BUDGET_EXCEEDED', /真太阳时.*全天候选/u);
    }
    await measureWarmCpu(t, `${method} fixed-offset true-solar unknown rejection`, () => send('compact'), 422);
    await success(await send('compact', { ...input, birth: { ...input.birth, clock: { kind: 'shichen', index: 7 } } }));
    const result = await calculate(method, input);
    await failure(await request('/api/prompt', { method, result, question: input.question }),
      422, 'REMOTE_BUDGET_EXCEEDED', /真太阳时.*全天候选/u);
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
    // The first zone warms all ten engines in this fresh bundle.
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
  assert.equal(compact.currentTime, new Date(currentTime).toISOString());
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
  }, 200, 8);

  t.mock.timers.tick(1);
  const tickedTime = new Date().toISOString();
  const ticked = await success(await send('/api/calculate', compactArgs));
  const coldArgs = { ...compactArgs, input: { ...input, currentTime: tickedTime } };
  const cold = await success(await request('/api/calculate', coldArgs));
  assert.equal(JSON.stringify(ticked), JSON.stringify(cold));
  assert.equal(readRebuildRecipe(ticked.repromptToken).currentTime, tickedTime);
});

test('Minglu reuses isolated exact charts across questions and always consults custom climate loaders', async () => {
  const source = { birth, gender: 'male' as const, location, referenceTime: currentTime, include: { all: true } };
  const firstQuestion = '只看本命性格';
  const question = '明年3月事业如何';
  const first = await computeMinglu(source, firstQuestion, undefined, currentTime);
  const expected = structuredClone(first.baziResult.data);
  assert.ok(first.baziResult.data.chart);
  first.baziResult.data.chart.pillars.day.ganZhi = '甲子';
  first.baziResult.prompt.text = 'edited';
  const follow = await computeMinglu(source, question, undefined, currentTime);
  assert.deepEqual(follow.baziResult.data, expected);
  assert.equal(follow.baziResult.prompt.text, (await baziIndependent({ ...source, question }, undefined, currentTime)).prompt.text);
  assert.equal(follow.ziweiResult?.prompt.text, (await ziweiIndependent({ ...source, question }, currentTime)).prompt.text);
  assert.deepEqual((await computeMinglu(source, firstQuestion, undefined, currentTime)).baziResult.data, expected);

  let loads = 0;
  const custom = (suffix: string) => ({
    async staticDataset(name: StaticDatasetName) {
      const data = await localStaticDataset(name);
      if (name !== 'bazi-climate-rules') return data;
      loads++;
      return (structuredClone(data) as { label: string }[]).map((rule) => ({ ...rule, label: `${rule.label}${suffix}` }));
    },
  });
  for (const suffix of ['自定义甲', '自定义乙']) {
    const override = await computeMinglu(source, question, custom(suffix), currentTime);
    const labels = override.baziResult.data.chart?.climate.candidates.map(({ label }) => label);
    assert.ok(labels?.length && labels.every((label) => label.endsWith(suffix)));
  }
  assert.equal(loads, 2);

  const result = await calculate('minglu', { ...source, question, currentTime, prompt: { detailMode: 'full' } });
  result.data.sections[0].markdown += '\n篡改内容';
  await failure(await request('/api/prompt', { method: 'minglu', result, question, currentTime }), 400, 'REPROMPT_SNAPSHOT_TAMPERED');
  await assert.rejects(packRepromptToken(result, 4096), /无法重建相同的精简盘面/u);
});

test('Minglu keeps BaZi and Ziwei byte-identical to standalone charts across advancing reference times', async () => {
  const source = { birth: { ...birth, timezone: 5.5 }, gender: 'female' as const, include: { ziwei: true } };
  const question = '今天和明天事业如何';
  for (const referenceTime of [
    '2026-06-15T18:29:58.000Z', '2026-06-15T18:29:59.000Z',
    '2026-06-15T18:30:00.000Z', '2026-06-15T18:30:01.000Z',
  ]) {
    const input = { ...source, referenceTime };
    const current = await computeMinglu(input, question, undefined, referenceTime);
    assert.equal(JSON.stringify(current.baziResult), JSON.stringify(await baziIndependent({ ...input, question }, undefined, referenceTime)));
    assert.equal(JSON.stringify(current.ziweiResult), JSON.stringify(await ziweiIndependent({ ...input, question }, referenceTime)));
  }
});

test('Minglu and BaZi leave a shared custom climate dataset mutable and use its updated labels', async () => {
  const rules = structuredClone(await localStaticDataset('bazi-climate-rules')) as { id: string; label: string }[];
  const context = { staticDataset: async () => rules };
  const source = { birth, gender: 'male' as const, referenceTime: currentTime };
  const question = '查看本命调候';
  const runMinglu = () => computeMinglu(source, question, context, currentTime);
  const runBazi = () => baziIndependent({ ...source, question }, context, currentTime);
  const initial = (await runMinglu()).baziResult.data.chart?.climate.candidates[0];
  assert.ok(initial);
  const rule = rules.find(({ id }) => id === initial.id)!;
  assert.equal(Object.isFrozen(rules), false);
  rule.label = '命录后修改';
  const getLabel = (data: Awaited<ReturnType<typeof runBazi>>['data']) =>
    data.chart?.climate.candidates.find(({ id }) => id === rule.id)?.label;
  assert.equal(getLabel((await runBazi()).data), '命录后修改');
  rule.label = '八字后修改';
  assert.equal(getLabel((await runMinglu()).baziResult.data), '八字后修改');
});

test('exported computeMinglu isolates nested data on cache hits even with the obsolete JS option', async () => {
  const method = 'minglu';
  const question = '校验命录缓存隔离';
  const input = { birth, gender: 'male', location, referenceTime: currentTime, include: { all: true } };
  const initial = await calculate(method, { ...input, question, currentTime });
  const chart = initial.data.bazi.chart;
  assert.ok(chart);
  const expected = chart.pillars.day.ganZhi;
  const call = (): ReturnType<typeof computeMinglu> =>
    Reflect.apply(computeMinglu, undefined, [initial.data.input, question, undefined, currentTime, { readOnlyCache: true }]);
  const edited = await call();
  const editedChart = edited.baziResult.data.chart;
  assert.ok(editedChart);
  editedChart.pillars.day.ganZhi = '伪造干支';
  assert.equal((await call()).baziResult.data.chart?.pillars.day.ganZhi, expected);
  const next = await calculate(method, { ...input, question, currentTime });
  assert.equal(next.data.bazi.chart?.pillars.day.ganZhi, expected);
  assert.deepEqual(next.data, initial.data);
});

test('warm astrolabe geometry and solar returns preserve independent snapshots and references', async () => {
  const method = 'astrolabe';
  const input = { question: '太阳返照', currentTime, birth: shanghaiSkyBirth,
    flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['solar-return', 'transit'] } };
  const first = await calculate(method, input);
  const expected = structuredClone(first.data);
  first.data.points[0].dignities.push('edited');
  first.data.flow.solarReturn.charts[0].points[0].longitude = -1;
  assert.deepEqual((await calculate(method, input)).data, expected);
  const later = '2027-06-15T04:00:00Z';
  const other = await calculate(method, { ...input, flow: { ...input.flow, reference: { kind: 'instant', at: later } } });
  assert.equal(other.data.flow.reference.utcDateTime, new Date(later).toISOString());
  assert.notEqual(other.data.flow.solarReturn.previousUtcDateTime, expected.flow.solarReturn.previousUtcDateTime);
});

test('cold and warm solar-return warnings cannot mutate later return or natal Pluto spans', async () => {
  const method = 'astrolabe';
  const birth = { ...shanghaiSkyBirth, latitude: 35.24, longitude: 117.12 };
  const run = (at: string) => calculate(method, { question: '太阳返照', currentTime, birth,
    flow: { reference: { kind: 'instant', at }, techniques: ['solar-return'] } });
  const warnings = (result: Awaited<ReturnType<typeof run>>) => result.data.flow.solarReturn.charts.flatMap((chart: any) => chart.warnings);
  const at = '2099-06-15T04:00:00Z';
  const cold = await run(at);
  const bounds = structuredClone(warnings(cold));
  const mutate = (result: typeof cold) => {
    const warning = warnings(result).find((item) => item.kind === 'outside_validated_range' && item.body === 'pluto');
    assert.ok(warning);
    warning.validated.to = 3000;
    warning.body = 'edited';
  };
  mutate(cold);
  const warm = await run(at);
  assert.deepEqual(warnings(warm), bounds);
  mutate(warm);
  assert.deepEqual(warnings(await run(at)), bounds);
  const later = await run('2100-06-15T04:00:00Z');
  assert.ok(warnings(later).some((item) => item.body === 'pluto' && item.validated.to === 2099));
  const natal = await calculate(method, { currentTime, question: '本命', birth: { ...birth, year: 2100 } });
  assert.ok(natal.data.warnings.some((item: any) => item.body === 'pluto' && item.validated.to === 2099));
});

test('explicit Minglu exclusions take precedence over include.all for unknown-time full prompts', async (t) => {
  const minified = await loadMinifiedWorker();
  const include = { all: true, ziwei: false, astrolabe: false, bazhai: false, qizheng: false,
    qimenLifetime: false, vedic: false, suyao: false, humanDesign: false, maya: false };
  const input = { question: '今年事业', currentTime, birth: unknownBirth, gender: 'male', location, include,
    prompt: { detailMode: 'full' } };
  const send = (responseMode: 'full' | 'compact') =>
    minified.fetch(post('/api/calculate', { method: 'minglu', input, responseMode }), env);
  const result = await success(await send('full'));
  assert.deepEqual(result.data.sections.map(({ id }: { id: string }) => id), ['bazi']);
  await measureWarmCpu(t, 'Minglu unknown all with explicit exclusions', () => send('compact'), 200);
  await success(await request('/api/prompt', { method: 'minglu', result, question: input.question }));
});

test('remote merged range reprompts apply the calculation caps to total coverage', async () => {
  const question = '比较出生范围';
  const skyBirth = { ...date, ...location, timezone: 8, hour: 14, minute: 30, second: 0 };
  const range = { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:04Z', pageSize: 2 };
  const astro = { question, currentTime, birth: skyBirth, range, options: { includeAsteroids: true },
    flow: { reference: { kind: 'year', year: 2026 },
      techniques: ['transit', 'solar-return', 'secondary', 'solar-arc', 'profection', 'zodiacal-releasing', 'astrocartography', 'firdaria'] } };
  const seven = { question, currentTime, birth: skyBirth, range, flow: { kind: 'year', year: 2026 }, periodEvents: true };
  const western = await collectAstrolabeRange(astro, (input) => calculateAstrolabeRangeData(input));
  const qizheng = await collectQizhengRange(seven, async (input) => (await qizhengRange(input)).data);
  for (const result of [western, qizheng]) {
    assert.equal(result.data.range.merged, true);
    assert.equal(result.data.range.endIndex, 4);
    await failure(await request('/api/prompt', { method: result.method, result, question }), 422, 'REMOTE_BUDGET_EXCEEDED', /合并/u);
    const repromptToken = await packRepromptToken(result);
    await failure(await request('/api/prompt', { repromptToken, question }), 422, 'REMOTE_BUDGET_EXCEEDED', /合并/u);
  }
  const short = await collectQizhengRange({ ...seven, range: { ...range, pageSize: 1, end: '1990-05-15T06:30:02Z' } },
    async (input) => (await qizhengRange(input)).data);
  await success(await request('/api/prompt', { method: short.method, result: short, question }));
});

test('daily Qizheng period calculation caps Los Angeles true-solar pages at one second', async (t) => {
  const method = 'qizheng-range';
  const minified = await loadMinifiedWorker();
  const range = { start: '1990-05-15T21:30:00Z', end: '1990-05-15T21:30:06Z' };
  const input = { question: '比较出生范围', currentTime, gender: 'male',
    birth: { ...date, hour: 14, minute: 30, second: 0, latitude: 34.05, longitude: -118.25,
      timeZoneId: 'America/Los_Angeles', timeStandard: 'true-solar' },
    flow: { kind: 'day', year: 2026, month: 6, day: 15 }, periodEvents: true };
  for (const responseMode of ['full', 'compact'] as const) {
    const send = (pageSize: number) => minified.fetch(post('/api/calculate', {
      method, input: { ...input, range: { ...range, pageSize } }, responseMode,
    }), env);
    await failure(await send(4), 422, 'REMOTE_BUDGET_EXCEEDED', /每页最多 1 秒/u);
    await measureWarmCpu(t, `Qizheng daily LA true-solar four-second ${responseMode}`, () => send(4), 422, 5, 1);
    const result = await success(await send(1));
    const page = responseMode === 'full' ? result.data.range : result.pagination.range;
    assert.equal(page.nextCursor, 1);
    assert.match(result.prompt.text, /周期事件出生范围/u);
    await measureWarmCpu(t, `Qizheng daily LA true-solar one-second ${responseMode}`, () => send(1), 200);
  }
});

test('merged daily Qizheng period replay rejects four seconds while a one-second page still works', async (t) => {
  const method = 'qizheng-range';
  const minified = await loadMinifiedWorker();
  const question = '比较出生范围';
  const input = { question, currentTime, gender: 'male' as const,
    birth: { ...date, ...location, timezone: 8, hour: 14, minute: 30, second: 0 },
    range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:04Z', pageSize: 1 },
    flow: { kind: 'day' as const, year: 2026, month: 6, day: 15 }, periodEvents: true };
  const merged = await collectQizhengRange(input, async (page) => (await qizhengRange(page)).data);
  assert.equal(merged.data.range.endIndex, 4);
  const token = await packRepromptToken(merged, REMOTE_COMPACT_BYTES);
  assert.match(token, /^mingyu:v2:d1:/u);
  const send = (payload: unknown) => minified.fetch(post('/api/prompt', payload), env);
  const replay = () => send({ repromptToken: token, question, currentTime });
  await failure(await replay(), 422, 'REMOTE_BUDGET_EXCEEDED', /合并总长最多 1 秒/u);
  await failure(await send({ method, result: merged, question, currentTime }), 422, 'REMOTE_BUDGET_EXCEEDED', /合并总长最多 1 秒/u);
  await measureWarmCpu(t, 'Qizheng daily merged four-second d1 replay', replay, 422, 8, 3);
  const page = await calculate(method, input);
  assert.equal(page.data.range.endIndex, 1);
  const repromptToken = await packRepromptToken(page, REMOTE_COMPACT_BYTES);
  const single = () => send({ repromptToken, question, currentTime });
  assert.equal((await success(await single())).prompt.text, page.prompt.text);
  await measureWarmCpu(t, 'Qizheng daily single-second d1 replay', single, 200);
});
