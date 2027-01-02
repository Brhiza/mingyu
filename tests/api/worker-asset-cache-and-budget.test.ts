import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { asteroidAssets } from '../../scripts/asteroid-version.mjs';
import { staticDataSpecs } from '../../scripts/static-data-version.mjs';
import type worker from '../../src/worker';
import { packRepromptToken, unpackRepromptToken, type CompactableCalculationResult } from '../../src/core/compact';
import { searchCharacters } from '../../src/systems/characters';
import { loadStaticDataset } from '../../src/systems/static-data-loader';
import { checkRemoteBudget, createAssetSubrequestBudget, REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../..', import.meta.url));
const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const currentTime = '2026-06-15T04:00:00Z';
type Worker = typeof worker;
type Env = Parameters<Worker['fetch']>[1];
let handler: Worker;
let directory: string;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mingyu-worker-perf-test-'));
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
  const outfile = join(directory, 'worker.mjs');
  await build({ entryPoints: [join(root, 'src/worker.ts')], bundle: true, outfile, platform: 'node', format: 'esm',
    minify: true, define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' } });
  handler = (await import(pathToFileURL(outfile).href)).default;
});
after(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

function post(path: string, body: unknown, env: Env, extraHeaders?: Record<string, string>) {
  return handler.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { ...headers, ...extraHeaders },
    body: JSON.stringify(body) }), env, { waitUntil() {} });
}
const missing = async () => new Response('missing', { status: 404 });
const envMissing = { ASSETS: { fetch: missing } };
const compute = (method: keyof typeof methodExamples, input: object, env: Env = envMissing) =>
  post('/api/calculate', { method, input: { ...input, currentTime } }, env);
const rpc = (id: number, name: string, args: object) =>
  ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

const glyphs = Array.from({ length: 32 }, (_, index) => String.fromCodePoint(0x4e00 + index));
const records = glyphs.map((char) => [char, char, char, 1, null, '木', 'yī', 1, 1, null, null, null, true]);
const glyphMap = Object.fromEntries(glyphs.map((char, index) => [char, index]));
const order = glyphs.map((_, i) => i);

function dictionaryFetch(request: Request) {
  const file = new URL(request.url).pathname.split('/').at(-1)!;
  if (file === 'index.json') return Response.json({ glyphs: glyphMap, records });
  if (file === 'search-order.json') return Response.json(order);
  return Response.json({ [Number(file.slice(-7, -5))]: file });
}

test('同 scope 新 ASSETS 包装命中缓存，各资源域缺失不受其他域影响', async () => {
  const asteroids = asteroidAssets(join(root, 'src/systems/astrology/data')).assets;
  const byFile = new Map(staticDataSpecs.map((spec) => [spec.fileName, spec.relativePath]));
  let hits = 0;
  async function fetch(request: Request) {
    hits++;
    const [kind, , file] = new URL(request.url).pathname.slice(1).split('/');
    if (kind === 'character-data') return dictionaryFetch(request);
    const data = kind === 'static-data' ? await readFile(join(root, byFile.get(file)!)) : asteroids[file];
    return new Response(data, { headers: { 'content-type': 'application/json' } });
  }
  const fresh = (scope?: string, load = fetch) => ({ MINGYU_ASSET_CACHE_SCOPE: scope, ASSETS: { fetch: load } });
  const tests = [
    ['character-query', { ...methodExamples['character-query'], query: { kind: 'text', text: glyphs[0], includeReferences: false } }],
    ['bazi', methodExamples.bazi],
    ['astrolabe', { ...methodExamples.astrolabe, options: { includeAsteroids: true } }],
  ] as const;
  for (const [method, input] of tests) {
    const first = await compute(method, input, fresh('assets-A'));
    assert.equal(first.status, 200, await first.clone().text());
    const body = await first.text();
    const beforeHits = hits;
    const second = await compute(method, input, fresh('assets-A', missing));
    assert.equal(second.status, 200);
    assert.equal(await second.text(), body);
    assert.equal(hits, beforeHits);
    assert.equal((await compute(method, input, fresh('assets-B', missing))).status, 503);
    assert.equal((await compute(method, input, fresh(undefined, missing))).status, 503);
    assert.equal(await (await compute(method, input, fresh('assets-A', missing))).text(), body);

    const unscoped = fresh(undefined);
    assert.equal((await compute(method, input, unscoped)).status, 200);
    assert.equal((await compute(method, input, fresh(undefined, missing))).status, 503);
    assert.equal((await compute(method, input, unscoped)).status, 200);
  }
});

test('scope 内后续分片缺项使用当前 invocation 的绑定', async () => {
  const input = (text: string) => ({ question: '查字', query: { kind: 'text', text, includeReferences: false } });
  const request = (text: string, fetch: Env['ASSETS']['fetch']) =>
    compute('character-query', input(text), { MINGYU_ASSET_CACHE_SCOPE: 'current-invocation', ASSETS: { fetch } });
  let bound = true;
  assert.equal((await request(glyphs[0], async (r) => {
    assert.ok(bound);
    return dictionaryFetch(r);
  })).status, 200);
  bound = false;
  const paths: string[] = [];
  assert.equal((await request(glyphs[1], async (r) => {
    paths.push(new URL(r.url).pathname.split('/').at(-1)!);
    return dictionaryFetch(r);
  })).status, 200);
  assert.deepEqual(paths, ['definitions-01.json']);
});

test('诸葛神数按起卦方式读取静态表，追问复用缓存，缺失分片可重试', async () => {
  const paths = new Map(staticDataSpecs.map(({ fileName, relativePath }) => [fileName, relativePath]));
  for (const [zhuge, expectedFiles] of [
    [{ method: 'numbers', numbers: [1, 2, 3] }, ['zhuge-signs.json']],
    [{ method: 'text', text: '天地人' }, ['zhuge-signs.json', 'zhuge-strokes.json']],
    [{ method: 'coins', pattern: '●○●○●' }, ['zhuge-coins.json']],
  ] as const) {
    const requests: string[] = [];
    let available = false;
    const env = { ASSETS: { async fetch(request: Request) {
      const file = new URL(request.url).pathname.split('/').at(-1)!;
      requests.push(file);
      if (!available || !paths.has(file)) return missing();
      return new Response(await readFile(join(root, paths.get(file)!)), { headers: { 'content-type': 'application/json' } });
    } } };
    const input = { ...methodExamples.zhuge, zhuge };
    assert.equal((await compute('zhuge', input, env)).status, 503);
    assert.deepEqual(requests.splice(0).sort(), expectedFiles);
    available = true;
    const response = await compute('zhuge', input, env);
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(requests.splice(0).sort(), expectedFiles);
    const result = await response.json();
    assert.equal(result.data.mode, zhuge.method);
    available = false;
    const followUp = await post('/api/prompt', { method: 'zhuge', result, question: '继续追问' }, env);
    assert.equal(followUp.status, 200, await followUp.clone().text());
    assert.deepEqual(requests, []);
  }
});

test('普通 Node 入口优先采用显式字库和静态数据加载器', async () => {
  const { parseCharacterIndex } = await import('../../src/data/loaders/character-data');
  const index = await parseCharacterIndex(Response.json({ glyphs: glyphMap, records }));
  const result = await searchCharacters({ offset: 3, limit: 2 }, async (_kind, shard) => ({ [shard]: '注入释义' }),
    async () => ({ index, searchOrder: order }));
  assert.deepEqual(result.items.map(({ char, definition }) => [char, definition]), [[glyphs[3], '注入释义'], [glyphs[4], '注入释义']]);
  assert.deepEqual([result.total, result.nextOffset], [32, 5]);
  const first = [{ label: 'A' }];
  assert.equal(await loadStaticDataset('bazi-climate-rules', async () => first), first);
  await assert.rejects(loadStaticDataset('bazi-climate-rules', async () => { throw new Error('B 缺资源'); }), /B 缺资源/);
});

test('远端 MCP 拒绝旧版协议批次，且不读取资产', async () => {
  let reads = 0;
  const env = { ASSETS: { fetch: async (request: Request) => { reads++; return dictionaryFetch(request); } },
    ENABLED_METHODS: 'character-query' };
  const input = (text: string) => ({ question: '查字', currentTime, query: { kind: 'text', text, includeReferences: true } });
  const first = input(glyphs.slice(0, 16).join('')), second = input(glyphs.slice(16).join(''));
  const response = await post('/mcp', [rpc(1, 'character-query', first), rpc(2, 'character-query', second)], env,
    { 'mcp-protocol-version': '2025-03-26' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, -32600);
  assert.equal(reads, 0);
});

test('每个 HTTP 请求独立获得 42 次未缓存资产调用额度', () => {
  for (let request = 0; request < 2; request++) {
    const reserve = createAssetSubrequestBudget();
    for (let read = 0; read < 42; read++) reserve();
    assert.throws(reserve, /42 项未缓存/);
  }
});

test('compact 只合并执行中的编码，远端在解压与 JSON 解析之前限制载荷', async () => {
  const result: CompactableCalculationResult = { version: '2.0.0', method: 'tarot', currentTime, prompt: { text: '' }, data: { note: 'first' } };
  const pending = packRepromptToken(result);
  assert.equal(packRepromptToken(result), pending);
  const first = await pending;
  result.data.note = 'second';
  const second = await packRepromptToken(result);
  assert.notEqual(first, second);
  assert.deepEqual((await unpackRepromptToken(second)).data, { note: 'second' });
  result.data.note = '字'.repeat(REMOTE_COMPACT_BYTES / 2);
  const large = await packRepromptToken(result);
  assert.equal((await unpackRepromptToken(large)).data.note, result.data.note);
  await assert.rejects(packRepromptToken(result, REMOTE_COMPACT_BYTES), /原始字节上限/);
  const tooLarge = await post('/api/prompt', { repromptToken: large, question: '继续' }, envMissing);
  assert.equal(tooLarge.status, 422);
  assert.match(await tooLarge.text(), /解压后超出大小限制/);
  const reply = await post('/mcp', rpc(1, 'reprompt', { repromptToken: large, question: '继续' }), envMissing);
  assert.equal(reply.status, 200);
  assert.match(await reply.text(), /解压后超出大小限制/);
  const encoded = 'mingyu:v2:d1:' + 'A'.repeat(Math.ceil(REMOTE_COMPACT_BYTES * 4 / 3) + 2000);
  await assert.rejects(unpackRepromptToken(encoded, REMOTE_COMPACT_BYTES), /压缩数据格式无效或超出大小限制/);
});

test('远端计算与追问限制页负载，保留正常分页与一年奇门扫描', async () => {
  const almanac = { ...methodExamples.almanac, startDate: '2026-01-01', endDate: '2026-03-01' };
  const participant = { name: '甲', birth: methodExamples.bazi.birth };
  const people = (n: number) => Array.from({ length: n }, (_, i) => ({ ...participant, name: `甲${i}` }));
  const bad = [
    ['almanac', { ...almanac, page: { limit: 22 } }],
    ['almanac', { ...almanac, includeMoonPhase: true, page: { limit: 8 } }],
    ['almanac', { ...almanac, prompt: { detailMode: 'full' }, page: { limit: 8 } }],
    ['almanac', { ...almanac, page: { limit: 1 }, participants: people(30) }],
    ['almanac', { ...almanac, page: { limit: 7 }, participants: people(8), includeBaziMatch: true }],
    ['astrolabe-synastry', { ...methodExamples['astrolabe-synastry'], syncYears: { startYear: 2024, endYear: 2025 } }],
    ['qimen-lifetime', { ...methodExamples['qimen-lifetime'], periodRange: { startDate: '1996-01-01', endDate: '2026-12-31' } }],
    ['bazi-reverse', { ...methodExamples['bazi-reverse'], startYear: 1400, endYear: 2000 }],
    ['bazi-reverse', { ...methodExamples['bazi-reverse'], startYear: 1700, endYear: 2000, longitude: 116 }],
  ] as const;
  for (const [method, input] of bad) assert.equal((await compute(method, input)).status, 422, method);
  assert.doesNotThrow(() => checkRemoteBudget('almanac', { ...almanac, page: { limit: 21 } }));
  assert.doesNotThrow(() => checkRemoteBudget('almanac', { ...almanac, page: { limit: 7 }, includeMoonPhase: true }));
  const page = await compute('almanac', { ...almanac, page: { limit: 8 } });
  assert.equal(page.status, 200);
  const follow = await post('/api/prompt', { method: 'almanac', result: await page.json(), question: '继续', prompt: { detailMode: 'full' } }, envMissing);
  assert.equal(follow.status, 422);
  assert.equal((await compute('qimen-lifetime', { ...methodExamples['qimen-lifetime'],
    periodRange: { startDate: '2026-01-01', endDate: '2026-12-31' } })).status, 200);
});

test('双盘按实际候选组合限制远端计算，本地保留双侧未知与远端单侧未知', async () => {
  const { calculate } = await import('../../src/core');
  const specs = new Map(staticDataSpecs.map((spec) => [spec.fileName, spec.relativePath]));
  const env = { ASSETS: { async fetch(request: Request) {
    const path = specs.get(new URL(request.url).pathname.split('/').at(-1)!);
    return path ? new Response(await readFile(join(root, path)), { headers: { 'content-type': 'application/json' } }) : missing();
  } } };
  const clock = { kind: 'unknown' } as const;
  const bazi = methodExamples['bazi-synastry'], ziwei = methodExamples['ziwei-synastry'];
  const pairs = [
    ['bazi-synastry', bazi, { ...bazi.person1, clock }, { ...bazi.person2, clock }],
    ['ziwei-synastry', ziwei, { ...ziwei.person1, birth: { ...ziwei.person1.birth, clock } },
      { ...ziwei.person2, birth: { ...ziwei.person2.birth, clock } }],
  ] as const;
  for (const [method, base, person1, person2] of pairs) {
    const one = { ...base, person1, comparisonPage: { limit: 10 } };
    const both = { ...one, person2 };
    assert.equal((await compute(method, one, env)).status, 200);
    assert.equal((await compute(method, both, env)).status, 422);
    const local = await calculate(method, { ...both, currentTime });
    const follow = await post('/api/prompt', { method, result: local, question: '继续' }, env);
    assert.equal(follow.status, 422);
  }
});

test('外部星历保持 Caelus 原值，内置十曜、真交点和真远地点按 DE440s 核验，UTC 行星时保持毫秒级精度', async () => {
  const { Engine, jdTT, julianDay, planetaryHour } = await import('caelus');
  const { embeddedData } = await import('caelus/data-embedded');
  const { embeddedEphemeris, EmbeddedEphemeris } = await import('../../src/systems/astrology/ephemeris');
  const { solarPlanetaryHour } = await import('../../src/systems/astrology/planetary-hour');
  const reference = new Engine(embeddedData);
  // Planetary-hour algorithm reference at the same UT→TT mapping. Keep the
  // raw external-engine equality test independent of this calibrated clock.
  const hourReference = new Engine({ ...embeddedData, deltaTSeconds: embeddedEphemeris.data.deltaTSeconds });
  const external = new EmbeddedEphemeris(embeddedData);
  const points = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node', 'true_lilith'];
  // scripts/de440s-oracle.py directions(ts.tt_jd(...))，TT 取下方原 5 个 julianDay 的 jdTT。
  const arcsecLimits = [0.5,1.2,0.5,0.5,0.5,0.8,0.8,1.5,2.5,3.5,0.02,16];
  const referenceDegrees = new Map([
    [1900, [280.32332692, 274.80775694, 259.21089331, 306.58167468, 283.9961484, 241.16853169, 267.73619728, 250.14853513, 85.21418385, 75.24857904, 260.26556229, 136.38948249]],
    [1990, [54.07468361, 293.05634742, 38.05673212, 12.43819177, 348.08625877, 99.47875166, 295.2549558, 279.19203539, 284.35776595, 226.17664334, 310.26736859, 246.21772398]],
    [2024, [18.81269955, 10.41476136, 25.1688406, 3.70658879, 342.58661568, 48.91357849, 344.39079239, 51.14055686, 358.16866676, 301.9608406, 15.62675824, 183.30193807]],
    [2026, [89.82468474, 170.88123632, 113.49467529, 128.94637765, 54.51487808, 118.08406784, 13.69001714, 63.19703288, 4.34567903, 305.0663063, 331.91790129, 248.70153081]],
    [2099, [279.75527808, 145.75880689, 286.65485426, 319.06794348, 29.18837285, 201.11683936, 205.58277213, 17.7376845, 167.29629619, 32.40761928, 349.86836595, 1.0344233]],
  ]);
  for (const [year, month, day] of [[1900, 1, 1], [1990, 5, 15], [2024, 4, 8], [2026, 6, 21], [2099, 12, 31]]) {
    const jd = julianDay(year, month, day, 4, 0, 0);
    for (const body of points) {
      const raw = reference.ecliptic(body, jdTT(jd));
      assert.deepEqual(external.ecliptic(body, jdTT(jd)), raw, `${year} ${body}`);
      const position = embeddedEphemeris.ecliptic(body, jdTT(jd));
      if (body === 'sun') assert.deepEqual(position, raw, `${year} ${body}`);
      const index = points.indexOf(body);
      const error = 3600 * Math.abs(position[0]*180/Math.PI - referenceDegrees.get(year)![index]);
      assert.ok(error < arcsecLimits[index], `${year} ${body} ${error}″`);
    }
    for (const [latitude, longitude] of [[0, 0], [39.9, 116.4], [65, -21], [78.2, 15.6], [-66, -45]]) {
      const actual = solarPlanetaryHour(embeddedEphemeris, jd, latitude, longitude, { timezone: 0 });
      const expected = planetaryHour(hourReference, jd, latitude, longitude);
      const location = `${year} ${latitude}`;
      if (actual && expected) {
        const { start, end, ...hour } = actual;
        const { start: referenceStart, end: referenceEnd, ...referenceHour } = expected;
        assert.deepEqual(hour, referenceHour, location);
        assert.ok(Math.abs(start - referenceStart) < 1e-7 && Math.abs(end - referenceEnd) < 1e-7, location);
      } else assert.equal(actual, expected, location);
    }
  }
});

test('远端预算拦截命录部分关闭重盘与单边未知真太阳时全天扫描', async () => {
  const { checkRemoteMingluCompactBudget } = await import('../../src/core/worker-budget');
  assert.throws(() => checkRemoteMingluCompactBudget({
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timeZoneId: 'Asia/Shanghai' },
    gender: 'male',
    location: { longitude: 116.4, latitude: 39.9 },
    include: { astrolabe: true, qizheng: true, qimenLifetime: true, vedic: true, humanDesign: true, ziwei: false },
    prompt: { detailMode: 'full' },
  }, { detailMode: 'full' }), /命录/);

  assert.throws(() => checkRemoteBudget('ziwei-synastry', {
    person1: { birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timeStandard: 'true-solar', longitude: 116.4 } },
    person2: { birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } },
  }), /真太阳时/);

  assert.throws(() => checkRemoteBudget('bazi-synastry', {
    person1: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timeStandard: 'true-solar', longitude: 116.4 },
    person2: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
  }), /真太阳时/);

  assert.throws(() => checkRemoteBudget('fortune', {
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timeStandard: 'true-solar', longitude: 116.4 },
  }), /真太阳时/);

  assert.throws(() => checkRemoteBudget('almanac', {
    startDate: '2026-01-01',
    endDate: '2026-01-01',
    participants: [{ name: '甲', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timeStandard: 'true-solar', longitude: 116.4 } }],
  }), /真太阳时/);
});
