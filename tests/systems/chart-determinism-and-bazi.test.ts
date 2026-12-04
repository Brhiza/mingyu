import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { calculate } from '../../src/calculate';
import { packRepromptToken, unpackRepromptToken } from '../../src/core/compact';
import { DomainError, domainErrorBodySchema } from '../../src/core/domain-error';
import type { QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';
import { reprompt } from '../../src/reprompt';
import { staticDataVersion } from '../../src/data/loaders/static-data';
import { Astronomy } from '../../src/systems/astronomy/engine';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';

import worker from '../../src/worker';

const currentTime = '2026-06-15T04:00:00Z';
const followup = { question: '继续分析原盘', currentTime };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };
const wallis = { year: 1990, month: 6, day: 15, timeZoneId: 'Pacific/Wallis', longitude: -176.2, timeStandard: 'true-solar' } as const;
const exact = { kind: 'exact', hour: 11, minute: 15, second: 0 } as const;
const { kind: _exact, ...clockTime } = exact;
const wallisUtc = Date.parse('1990-06-14T23:15:00Z');
const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function replay(result: { method: string }, extra?: { prompt: Record<string, unknown> }) {
  return reprompt({ ...followup, method: result.method, result, ...extra });
}

function postPrompt(payload: unknown, env: Parameters<typeof worker.fetch>[1] = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } }) {
  return worker.fetch(new Request('https://worker.example/api/prompt', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }), env);
}

async function assertWorkerTampered(response: Response) {
  assert.equal(response.status, 400);
  assert.equal(domainErrorBodySchema.parse(await response.json()).code, tampered.code);
}

test('BaZi 戊癸化火格 identifies 壬 as a blocker and uses 印星', async () => {
  const { data } = await calculate('bazi', { ...followup, gender: 'male', birth: {
    year: 1990, month: 6, day: 7, timezone: 8, clock: { ...exact, hour: 12, minute: 0 },
  } });
  assert.ok(data.chart?.transformation);
  assert.equal(data.chart.transformation.pattern, '戊癸化火格');
  assert.deepEqual(data.chart.transformation.controlsFound, [{ position: 'month', type: '天干', value: '壬' }]);
  assert.equal(data.chart.transformation.status, '合绊（合而不化）');
  assert.equal(data.chart.usefulGod.useful, '印星');
});

test('astronomy uses the exact TT after neighboring samples, including after a sidereal search', () => {
  const time = Astronomy.MakeTime(new Date(wallisUtc));
  const sample = () => ({
    tilt: Astronomy.e_tilt(time), rotation: Astronomy.Rotation_EQJ_EQD(time), sidereal: Astronomy.SiderealTime(time),
    correction: trueSolarTime(time.date, wallis.longitude),
  });
  const expected = sample();
  assert.equal(expected.tilt.tt, time.tt);
  const observer = new Astronomy.Observer(-13.3, wallis.longitude, 0);
  for (const distance of [-75, 75]) {
    const neighbor = Astronomy.MakeTime(new Date(wallisUtc + distance));
    Astronomy.SearchHourAngle(Astronomy.Body.Sun, observer, 0, neighbor);
    assert.deepEqual(sample(), expected);
    Astronomy.SiderealTime(neighbor);
    Astronomy.Rotation_EQJ_ECT(neighbor);
    assert.deepEqual(sample(), expected);
  }
});

test('Wallis Minglu is exactly repeatable and both replay formats work in fresh processes', async () => {
  const input = {
    question: '请综合全量体系看本命特征', currentTime, referenceTime: currentTime, gender: 'male',
    birth: { ...wallis, clock: exact }, location: { latitude: -13.3, longitude: wallis.longitude },
    include: { all: true }, prompt: { detailMode: 'full' },
  };
  const result = await calculate('minglu', input);
  assert.equal(result.data.sections.length, 10);
  const token = await packRepromptToken(result);
  assert.match(token, /^mingyu:v2:d2:/);
  const request = { ...followup, prompt: { detailMode: 'full', topic: 'career' } };
  const expectedPrompt = await reprompt({ ...request, method: 'minglu', result });
  assert.match(expectedPrompt.prompt.text, /七政四余/);
  assert.deepEqual(await reprompt({ ...request, repromptToken: token }), expectedPrompt);

  const child = `
    const assert = require('node:assert/strict');
    const { createHash } = require('node:crypto');
    const { readFileSync } = require('node:fs');
    const { calculate } = require('./src/calculate.ts');
    const { packRepromptToken } = require('./src/core/compact.ts');
    const { reprompt } = require('./src/reprompt.ts');
    const { trueSolarTime } = require('./src/systems/astronomy/true-solar.ts');
    const fixture = JSON.parse(readFileSync(0, 'utf8'));
    const { input, result, token, request, orders, utc } = fixture;
    const birth = { ...input.birth, hour: 11, minute: 15, second: 0, latitude: input.location.latitude };
    delete birth.clock;
    const warm = {
      bazi: () => calculate('bazi', { ...request, prompt: undefined, birth: input.birth, gender: input.gender }),
      qizheng: () => calculate('qizheng', { ...request, prompt: undefined, birth }),
    };
    (async () => {
      const hashes = [];
      for (const order of orders) {
        for (const [method, offset] of order) {
          await warm[method]();
          trueSolarTime(new Date(utc + offset), birth.longitude);
        }
        const fresh = await calculate('minglu', input);
        hashes.push(createHash('sha256').update(JSON.stringify(fresh.data)).digest('hex'));
        assert.equal(await packRepromptToken(fresh), token);
        trueSolarTime(new Date(utc + order[0][1]), birth.longitude);
        const full = await reprompt({ ...request, method: 'minglu', result });
        trueSolarTime(new Date(utc + order[1][1]), birth.longitude);
        const compact = await reprompt({ ...request, repromptToken: token });
        assert.deepEqual(full, compact);
        assert.equal(createHash('sha256').update(JSON.stringify(full)).digest('hex'), fixture.promptHash);
      }
      console.log(JSON.stringify(hashes));
    })().catch((error) => { console.error(error); process.exitCode = 1; });
  `;
  const forward = [['bazi', -75], ['qizheng', 75]];
  const reverse = [...forward].reverse();
  for (const orders of [[forward, reverse], [reverse, forward]]) {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, ['--import', 'tsx', '-e', child], {
      cwd: new URL('../..', import.meta.url), encoding: 'utf8', timeout: 30_000,
      input: JSON.stringify({ input, result, token, request, orders, utc: wallisUtc, promptHash: sha256(expectedPrompt) }),
    });
    assert.ifError(error);
    assert.equal(status, 0, stderr);
    assert.deepEqual(JSON.parse(stdout), [sha256(result.data), sha256(result.data)]);
  }
});

test('local d2 decoding sanitizes invalid saved input and prompt fields', async () => {
  const birth = { ...wallis, clock: exact };
  for (const [method, input, extras] of [
    ['bazi-ziwei', { birth, gender: 'male', prompt: { candidateIndex: 'private_marker' } }, {}],
    ['bazi-ziwei', { birth: { ...birth, month: 'private_marker' }, gender: 'male' }, {}],
    ['minglu', { birth, gender: 'male', prompt: { detailMode: 'private_marker' } },
      { snapshotQuestion: '原问题', promptOptions: { detailMode: 'full' } }],
  ] as const) {
    const recipe = { version: '2.0.0', method, currentTime, rebuildVersion: 2, staticDataVersion, digest: 'a'.repeat(43), input, ...extras };
    const repromptToken = `mingyu:v2:d2:${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
    const safeError = (error: unknown) => {
      assert.ok(error instanceof DomainError);
      assert.equal(error.code, 'REPROMPT_TOKEN_INVALID');
      assert.equal(error.message, '追问令牌中的原盘资料无效，请重新排盘。');
      assert.equal(error.path, 'repromptToken');
      assert.equal(error.cause, undefined);
      assert.doesNotMatch(JSON.stringify(error), /private_marker|ZodError|invalid_type|Invalid input/);
      return true;
    };
    await assert.rejects(unpackRepromptToken(repromptToken), safeError);
    await assert.rejects(reprompt({ ...followup, repromptToken }), safeError);
  }
});

test('astrocartography rejects null and non-object body lines with HTTP 400', async () => {
  const result = await calculate('astrolabe', { ...followup,
    birth: { year: 1990, month: 6, day: 15, ...clockTime, timezone: 8, latitude: 31.2, longitude: 121.5 },
    options: { includeAsteroids: false },
    flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['astrocartography'] },
  });
  const archive = result.data;
  assert.equal((await postPrompt({ ...followup, method: result.method, result: { ...result, data: archive } })).status, 200);
  for (const invalid of [null, 4, []]) {
    const data = structuredClone(archive);
    const acg = data.flow?.astrocartography;
    assert.ok(acg?.status === 'calculated' && acg.bodyLines.length);
    Reflect.set(acg.bodyLines, 0, invalid);
    await assertWorkerTampered(await postPrompt({ ...followup, method: result.method, result: { ...result, data } }));
  }
});

test('Qizheng range verifies both natal endpoints before fetching any annual ephemeris shard', async () => {
  const shardJson = await readFile(new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
  const shard: QizhengPeriodShard = JSON.parse(shardJson);
  const result = await calculate('qizheng-range', { ...followup,
    birth: { ...wallis, ...clockTime, latitude: -13.3 },
    range: { start: new Date(wallisUtc).toISOString(), end: new Date(wallisUtc + 2000).toISOString(), pageSize: 2 },
    flow: { kind: 'year', year: 2026 }, periodEvents: true, options: { nodeModel: 'mean' },
  }, { qizhengPeriodData: async () => shard });
  const requests: string[] = [];
  const submit = (saved: typeof result, scope: string) => postPrompt({ ...followup, method: saved.method, result: saved }, {
    MINGYU_ASSET_CACHE_SCOPE: `r7-qizheng-range-${scope}`,
    ASSETS: { fetch: async (request) => {
      const path = new URL(request.url).pathname;
      requests.push(path);
      return path.endsWith('/shard-2025-2049.json')
        ? new Response(shardJson, { headers: { 'content-type': 'application/json' } })
        : new Response(null, { status: 404 });
    } },
  });
  assert.ok(result.data.branches.at(-1)?.last.flowing?.period);
  for (const endpoint of ['first', 'last'] as const) {
    const bad = structuredClone(result);
    bad.data.branches.at(-1)![endpoint].stars[0].longitude += 1;
    await assertWorkerTampered(await submit(bad, endpoint));
    assert.deepEqual(requests, []);
  }
  const valid = await submit(result, 'valid');
  assert.equal(valid.status, 200, await valid.text());
  assert.equal(requests.length, 1);
  assert.match(requests[0], /\/qizheng-period-data\/[^/]+\/shard-2025-2049\.json$/);
});
