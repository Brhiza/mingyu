import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { calculate, reprompt } from '../src/core';
import { calculateAstrolabeIndependentData } from '../src/systems/astrolabe';
import { calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';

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

const astroBaseBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 14,
  minute: 30,
  second: 0,
  timezone: 8,
  latitude: 31.2304,
  longitude: 121.4737,
} as const;

test('R13-1: public/sw.js 不调用 Response.json，Safari 16 环境可正常安装并写入前缀清单', async () => {
  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bResponse\.json\s*\(/);

  class Safari16Response extends Response {}
  Object.defineProperty(Safari16Response, 'json', { value: undefined, configurable: true });
  assert.equal((Safari16Response as { json?: unknown }).json, undefined);

  const origin = 'https://mingyu.test';
  const stored = new Map<string, Map<string, Response>>();
  const caches = {
    async open(name: string) {
      if (!stored.has(name)) stored.set(name, new Map());
      const bucket = stored.get(name)!;
      return {
        put: async (req: string | { url: string }, res: Response) => {
          bucket.set(typeof req === 'string' ? req : req.url, res);
        },
      };
    },
    async keys() { return [...stored.keys()]; },
    async delete(name: string) { return stored.delete(name); },
  };
  const fetch = async (input: string) => {
    const pathname = new URL(input, origin).pathname;
    if (pathname.endsWith('.png')) {
      return new Safari16Response('png', { headers: { 'content-type': 'image/png' } });
    }
    if (pathname.endsWith('.css')) {
      return new Safari16Response('css', { headers: { 'content-type': 'text/css' } });
    }
    if (pathname.endsWith('.js')) {
      return new Safari16Response('js', { headers: { 'content-type': 'application/javascript' } });
    }
    if (pathname.endsWith('.webmanifest')) {
      return new Safari16Response('{}', { headers: { 'content-type': 'application/manifest+json' } });
    }
    return new Safari16Response('<div id="v2-workspace-root"></div><script type="module" src="/assets/index.js"></script>', {
      headers: { 'content-type': 'text/html' },
    });
  };

  const listeners = new Map<string, (event: unknown) => void>();
  const worker = source
    .replace("'__MINGYU_SW_VERSION__'", JSON.stringify('r13-safari16'))
    .replace("'__MINGYU_DATA_PREFIXES__'", JSON.stringify(['/static-data/r13/']));
  vm.runInNewContext(worker, {
    URL,
    Response: Safari16Response,
    caches,
    fetch,
    self: {
      location: { origin },
      clients: { claim: async () => {} },
      addEventListener: (event: string, callback: (event: unknown) => void) => listeners.set(event, callback),
    },
  });

  let installPromise!: Promise<void>;
  listeners.get('install')!({ waitUntil: (p: Promise<void>) => { installPromise = p; } });
  await installPromise;

  const cache = stored.get('mingyu-v2-static-r13-safari16');
  assert.ok(cache);
  const manifest = cache.get('/_mingyu/cache-data-prefixes');
  assert.ok(manifest);
  assert.match(manifest.headers.get('content-type') ?? '', /^application\/json/i);
  assert.deepEqual(await manifest.json(), ['/static-data/r13/']);
});

test('R13-2: 印占支持本地 1900/2100 年跨相邻 UTC 年边界的出生时刻计算与追问，仍拒绝超界本地年份', async () => {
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

test('R13-3: 极点太阳返照新版省略退化四轴与宫位，旧版 12 宫快照可通过追问校验并按纠偏口径输出', async () => {
  const input = {
    birth: astroBaseBirth,
    question: '极点太阳返照运势',
    flow: {
      reference: { kind: 'year' as const, year: 2025 },
      techniques: ['solar-return' as const],
      solarReturnLocation: { latitude: 90, longitude: 0 },
    },
  };

  const current = await calculate('astrolabe', input);
  const currentSr = current.data.flow?.solarReturn;
  assert.equal(currentSr?.status, 'calculated');
  assert.ok(currentSr.charts.length > 0);
  for (const chart of currentSr.charts) {
    assert.equal(chart.axisStatus, 'degenerate');
    assert.equal(chart.houseSystem, null);
    assert.deepEqual(chart.houses, []);
    assert.deepEqual(chart.angles, []);
  }

  for (const legacyWholeSign of [false, true]) {
    const legacyData = await calculateAstrolabeIndependentData(input, undefined, undefined, false, legacyWholeSign, true);
    const legacySr = legacyData.flow?.solarReturn;
    assert.equal(legacySr?.status, 'calculated');
    assert.equal(legacySr.charts[0]?.houses.length, 12);
    assert.equal(legacySr.charts[0]?.angles.length, 4);
    assert.equal(Object.hasOwn(legacySr.charts[0]!, 'axisStatus'), false);

    const saved = JSON.parse(JSON.stringify({ ...current, data: legacyData }));
    const followedUp = await reprompt({ method: 'astrolabe', result: saved, question: '极点返照旧快照追问' });
    assert.match(followedUp.prompt.text, /极点返照旧快照追问/);
    assert.match(followedUp.prompt.text, /退化/);

    const tampered = JSON.parse(JSON.stringify({ ...current, data: legacyData }));
    tampered.data.flow.solarReturn.charts[0].houses[0] = (tampered.data.flow.solarReturn.charts[0].houses[0] + 5) % 360;
    await assert.rejects(
      () => reprompt({ method: 'astrolabe', result: tampered, question: '篡改极点返照' }),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REPROMPT_SNAPSHOT_TAMPERED',
    );
  }

  const rangeInput = {
    birth: astroBaseBirth,
    range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:02Z', pageSize: 2 },
    question: '极点返照出生范围',
    flow: {
      reference: { kind: 'year' as const, year: 2025 },
      techniques: ['solar-return' as const],
      solarReturnLocation: { latitude: -90, longitude: 0 },
    },
  };
  const currentRange = await calculate('astrolabe-range', rangeInput);
  const rangeChart = currentRange.data.branches[0]?.first.flow?.solarReturn;
  assert.equal(rangeChart?.status, 'calculated');
  assert.equal(rangeChart.charts[0]?.axisStatus, 'degenerate');

  const legacyRangeData = await calculateAstrolabeRangeData(rangeInput, undefined, false, false, true);
  const legacyRangeSr = legacyRangeData.branches[0]?.first.flow?.solarReturn;
  assert.equal(legacyRangeSr?.status, 'calculated');
  assert.equal(legacyRangeSr.charts[0]?.houses.length, 12);

  const savedRange = JSON.parse(JSON.stringify({ ...currentRange, data: legacyRangeData }));
  const rangeReprompt = await reprompt({ method: 'astrolabe-range', result: savedRange, question: '极点范围旧快照追问' });
  assert.match(rangeReprompt.prompt.text, /极点范围旧快照追问/);
  assert.match(rangeReprompt.prompt.text, /退化/);

  savedRange.data.branches[0].first.flow.solarReturn.charts[0].houses[0] += 1;
  await assert.rejects(
    () => reprompt({ method: 'astrolabe-range', result: savedRange, question: '篡改极点范围' }),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REPROMPT_SNAPSHOT_TAMPERED',
  );
});
