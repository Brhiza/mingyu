import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { calculate } from '../../src/calculate';
import { unpackRepromptToken } from '../../src/core/compact';
import { DomainError, domainErrorBodySchema } from '../../src/core/domain-error';
import type { QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';

import { staticDataVersion } from '../../src/data/loaders/static-data';

import worker from '../../src/worker';

const question = '继续分析原盘';
const currentTime = '2026-06-15T04:00:00Z';
const followup = { question, currentTime };

const wallis = { year: 1990, month: 6, day: 15, timeZoneId: 'Pacific/Wallis', longitude: -176.2, timeStandard: 'true-solar' } as const;
const exact = { hour: 11, minute: 15, second: 0 };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };

function postPrompt(payload: unknown, env: Parameters<typeof worker.fetch>[1] = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } }) {
  return worker.fetch(new Request('https://worker.example/api/prompt', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }), env);
}

async function assertWorkerTampered(response: Response) {
  assert.equal(response.status, 400);
  const body = domainErrorBodySchema.parse(await response.json());
  assert.equal(body.code, tampered.code);
}

test('invalid d2 promptOptions produce a localized token error without Zod metadata', async () => {
  const recipe = {
    version: '2.0.0', method: 'bazi-ziwei', currentTime, rebuildVersion: 2, staticDataVersion, digest: 'a'.repeat(43),
    input: { birth: { ...wallis, clock: { kind: 'exact', ...exact } }, gender: 'male' },
    promptOptions: { candidateIndex: 'private_marker' },
  };
  const repromptToken = `mingyu:v2:d2:${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
  await assert.rejects(unpackRepromptToken(repromptToken), (error: unknown) => {
    assert.ok(error instanceof DomainError);
    assert.equal(error.cause, undefined);
    assert.equal(error.code, 'REPROMPT_TOKEN_INVALID');
    return true;
  });
  for (const prompt of [undefined, { topic: 'overview' }]) {
    const response = await postPrompt({ ...followup, repromptToken, prompt });
    assert.equal(response.status, 400);
    const body = domainErrorBodySchema.parse(await response.json());
    assert.equal(body.code, 'REPROMPT_TOKEN_INVALID');
    assert.equal(body.path, 'repromptToken');
    assert.equal(body.message, '追问令牌中的提示词选项无效，请重新排盘。');
    assert.equal(body.error, body.message);
    assert.doesNotMatch(JSON.stringify(body), /private_marker|ZodError|invalid_type|Invalid input/);
  }
});

test('malformed historical zodiacal releasing levels and periods return 400', async () => {
  const result = await calculate('astrolabe', { ...followup, birth: { year: 1990, month: 6, day: 15, ...exact,
    timezone: 8, latitude: 31.2, longitude: 121.5 }, options: { includeAsteroids: false },
    flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['zodiacal-releasing'] } });
  assert.equal((await postPrompt({ ...followup, method: result.method, result })).status, 200);
  const { classicalDignities: _dignities, ...archive } = result.data;
  for (const [field, value] of [['activeLevels', null], ['activeLevels', 7], ['periods', null]] as const) {
    const data = structuredClone(archive);
    const zr = data.flow?.zodiacalReleasing;
    assert.ok(zr?.status === 'calculated' && zr.spirit.activeLevels.length);
    Object.assign(zr.spirit, { [field]: [value] });
    await assertWorkerTampered(await postPrompt({ ...followup, method: result.method, result: { ...result, data } }));
  }
});

test('Qizheng rejects bad birth anchors and natal longitudes before fetching the 2026 shard', async () => {
  const shardJson = await readFile(new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
  const shard: QizhengPeriodShard = JSON.parse(shardJson);
  const result = await calculate('qizheng', { ...followup, birth: { ...wallis, ...exact, latitude: -13.3 },
    flow: { kind: 'year', year: 2026 }, periodEvents: true }, { qizhengPeriodData: async () => shard });
  assert.ok(result.data.flowing?.period);
  const requests: string[] = [];
  const submit = (snapshot: typeof result, id: string) => postPrompt({ ...followup, method: result.method, result: snapshot }, {
    MINGYU_ASSET_CACHE_SCOPE: `r6-qizheng-${id}`,
    ASSETS: { fetch: async (request) => {
      const path = new URL(request.url).pathname;
      requests.push(path);
      return path.endsWith('/shard-2025-2049.json')
        ? new Response(shardJson, { headers: { 'content-type': 'application/json' } })
        : new Response(null, { status: 404 });
    } },
  });
  const badBasis = structuredClone(result);
  badBasis.data.basis.utcTimestamp += 1000;
  await assertWorkerTampered(await submit(badBasis, 'basis'));
  assert.deepEqual(requests, []);

  const badLongitude = structuredClone(result);
  badLongitude.data.stars[0].longitude += 1;
  await assertWorkerTampered(await submit(badLongitude, 'longitude'));
  assert.deepEqual(requests, []);

  const verified = await submit(result, 'valid');
  assert.equal(verified.status, 200);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /\/qizheng-period-data\/[^/]+\/shard-2025-2049\.json$/);
});
