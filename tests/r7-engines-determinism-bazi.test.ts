import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { calculate } from '../src/calculate';
import { packRepromptToken, unpackRepromptToken } from '../src/compact';
import { DomainError, domainErrorBodySchema } from '../src/domain-error';
import type { QizhengPeriodShard } from '../src/qizheng-period-data';
import { reprompt } from '../src/reprompt';
import { staticDataVersion } from '../src/static-data';
import { Astronomy } from '../src/systems/astronomy/engine';
import { trueSolarTime } from '../src/systems/astronomy/true-solar';
import { calculateBaziIndependentData } from '../src/systems/bazi';
import { evaluateBaziZiweiCorroboration } from '../src/systems/bazi-ziwei-corroboration';
import { birthSolarDateLineDays } from '../src/systems/birth-time';
import { getCivilDateTimeAtFixedOffset } from '../src/systems/huangji/civil-time';
import { legacyQimenLifetimeStages } from '../src/systems/qimen-lifetime';
import { generateQimen } from '../src/systems/qimen/chart';
import { withLegacyQimenIntercalation } from '../src/systems/qimen/jushu';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { buildTopicCandidates, extractPersonalMarkers } from '../src/systems/qimen/lifetime/markers';
import { buildLifetimeStages } from '../src/systems/qimen/lifetime/stages';
import { calculateZiweiIndependentData, legacyZiweiSnapshotOptions } from '../src/systems/ziwei';
import worker from '../src/worker';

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
    const { packRepromptToken } = require('./src/compact.ts');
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
      cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 30_000,
      input: JSON.stringify({ input, result, token, request, orders, utc: wallisUtc, promptHash: sha256(expectedPrompt) }),
    });
    assert.ifError(error);
    assert.equal(status, 0, stderr);
    assert.deepEqual(JSON.parse(stdout), [sha256(result.data), sha256(result.data)]);
  }
});

test('Auckland 1990 replays the historical civil-clock 芒种 6局 without a Date Line shift', async () => {
  const birth = { ...wallis, ...clockTime, timeZoneId: 'Pacific/Auckland', longitude: 174.7 };
  const result = await calculate('qimen-lifetime', { ...followup, birth, juMethod: 'zhirun' });
  const { input, basis, baseChart: current } = result.data;
  assert.equal(birthSolarDateLineDays(birth.longitude, basis.timezone), 0);
  assert.equal(basis.birthTimestamp, wallisUtc);
  const civil = await calculateLifetime(input, { legacyTermClock: true });
  const baseChart = withLegacyQimenIntercalation(() => generateQimen(new Date(civil.baseChart.timestamp), input.method,
    'hour', 'zhirun', new Date(basis.birthTimestamp), 720, birth.timeZoneId));
  baseChart.timeContext = current.timeContext;
  assert.equal(baseChart.timestamp, current.timestamp);
  assert.equal(baseChart.juShu, 6);
  assert.equal(baseChart.timeInfo.juTerm, '芒种');
  assert.equal(baseChart.timeInfo.isZhiRun, 'true');
  assert.notEqual(civil.baseChart.juShu, baseChart.juShu);
  const stages = buildLifetimeStages(baseChart, {
    birthCivilDate: getCivilDateTimeAtFixedOffset(new Date(baseChart.timestamp), basis.timezone),
    clockStandard: 'true-solar', timezone: basis.timezone, timeZoneId: birth.timeZoneId, policy: basis.stagePolicy,
  });
  const archive = { ...civil, baseChart, stages, personalMarkers: extractPersonalMarkers(baseChart), topicCandidates: buildTopicCandidates(baseChart) };
  const saved = { ...result, data: { ...archive, stages: legacyQimenLifetimeStages(archive) } };
  assert.match((await replay(saved)).prompt.text, /芒种累计超神达到置闰门槛/);
  assert.equal((await postPrompt({ ...followup, repromptToken: await packRepromptToken(saved) })).status, 200);
  const forged = structuredClone(saved);
  forged.data.baseChart.juShu = 7;
  await assert.rejects(replay(forged), tampered);
  const badStage = structuredClone(saved);
  badStage.data.stages[0].calendarStart = '1990-06-14';
  await assert.rejects(replay(badStage), tampered);
});

const weakTension = '强弱动静张力（八字身弱 vs 紫微杀破狼动局）';
for (const [year, month, day, clock, favorable] of [
  [1990, 6, 19, { kind: 'shichen', index: 6 }, '土、火'],
  [2024, 2, 29, { kind: 'unknown' }, '火、木'],
] as const) {
  test(`Wallis ${year}-${month}-${day} ${clock.kind} replays archived corroboration for candidate 0`, async () => {
    const result = await calculate('bazi-ziwei', {
      ...followup, birth: { ...wallis, year, month, day, clock }, gender: 'male', referenceTime: currentTime,
      ziweiRules: { mutagenSchool: 'quanshu' }, prompt: { candidateIndex: 0 },
    });
    const { input, charts, alignment } = result.data;
    assert.ok(charts.bazi.unknown && 'unknown' in charts.ziwei && alignment.kind === 'candidates');
    const { timeZoneId: _zone, ...birthFields } = input.birth;
    // UTC−12 on the previous date reconstructs the archived unwrapped local date at the same UTC instants.
    const birth = { ...birthFields, day: day - 1, timezone: -12 };
    const bazi = await calculateBaziIndependentData({ birth, gender: input.gender });
    const ziwei = await calculateZiweiIndependentData({ birth, gender: input.gender, referenceTime: currentTime, rules: input.ziweiRules },
      undefined, undefined, undefined, legacyZiweiSnapshotOptions);
    assert.ok(bazi.unknown && 'unknown' in ziwei);
    const currentBazi = charts.bazi.unknown, currentZiwei = charts.ziwei.unknown;
    const segments = bazi.unknown.segments.map((segment, index) => {
      const { startTimestamp, endTimestamp, timezone, localStart } = currentBazi.segments[index];
      assert.equal(segment.startTimestamp, startTimestamp);
      assert.equal(segment.endTimestamp, endTimestamp);
      return { ...segment, timezone, localStart };
    });
    const candidates = ziwei.unknown.candidates.map((candidate, index) => {
      const current = currentZiwei.candidates[index];
      const { chart } = candidate;
      const { decadalPeriod: _period, monthLabel: _label, ...reference } = chart.reference!;
      const correction = current.chart.basis.trueSolarCorrection!;
      const longitudeCorrectionMinutes = correction.longitudeCorrectionMinutes - 1440;
      assert.equal(candidate.startTimestamp, current.startTimestamp);
      assert.equal(candidate.endTimestamp, current.endTimestamp);
      return { ...current, correctedStart: candidate.correctedStart, chart: { ...chart, input: current.chart.input,
        basis: { ...chart.basis, timezone: 12, localDateTime: current.chart.basis.localDateTime,
          trueSolarCorrection: { ...correction, longitudeCorrectionMinutes,
            totalCorrectionMinutes: longitudeCorrectionMinutes + correction.equationOfTimeMinutes } },
        reference: { ...reference, timezone: 12, localDateTime: current.chart.reference!.localDateTime },
      } };
    });
    const selected = alignment.candidates[0];
    const selectedBazi = segments[selected.baziIndex];
    assert.equal(selectedBazi.strength.status, '偏弱');
    assert.equal(selectedBazi.patternOverview.pattern, '从儿格');
    const corroboration = evaluateBaziZiweiCorroboration(selectedBazi,
      candidates[selected.ziweiIndex].chart as typeof currentZiwei.candidates[number]['chart']);
    assert.ok(!corroboration.crossSystemBalance.tensions.some(({ topic }) => topic === weakTension));
    corroboration.crossSystemBalance.tensions.push({
      topic: weakTension, baziSignal: `日主偏弱，原局承压带宽有限（喜${favorable}）`, ziweiSignal: '命宫三方成杀破狼变动架构',
      condition: `紫微变动冲劲强，推进变革须以八字岁运见喜用（${favorable}）生扶承接为前提`,
    });
    const archivedBazi = { ...bazi, input: charts.bazi.input, unknown: { ...bazi.unknown, input: currentBazi.input, source: currentBazi.source, segments } };
    const archivedZiwei = { ...ziwei, input: charts.ziwei.input, unknown: { ...ziwei.unknown, source: currentZiwei.source, candidates } };
    const saved = { ...result, data: { ...result.data, charts: { bazi: archivedBazi, ziwei: archivedZiwei }, corroboration } };
    const { prompt } = await replay(saved, { prompt: { candidateIndex: 0 } });
    assert.ok(prompt.text.includes(`日柱${selectedBazi.pillars.day.ganZhi}`));
    const forged = structuredClone(saved);
    forged.data.corroboration.crossSystemBalance.tensions.at(-1)!.ziweiSignal = '伪造星曜';
    await assert.rejects(replay(forged), tampered);
    const wrongInterval = structuredClone(saved);
    wrongInterval.data.charts.ziwei.unknown.candidates[0].endTimestamp++;
    await assert.rejects(replay(wrongInterval), tampered);
  });
}

test('Apia reference instant activates legacy Ziwei flow with an unchanged natal clock', async () => {
  const birth = { ...wallis, year: 2000, month: 1, day: 1, timeZoneId: 'Pacific/Apia', longitude: -171.75, clock: exact };
  const result = await calculate('bazi-ziwei', { ...followup, birth, gender: 'male', referenceTime: currentTime });
  const { ziwei } = result.data.charts;
  assert.ok(!('unknown' in ziwei) && ziwei.reference);
  assert.equal(ziwei.basis.timezone, -11);
  assert.equal(ziwei.reference.timezone, 13);
  assert.equal(birthSolarDateLineDays(birth.longitude, ziwei.basis.timezone), 0);
  assert.equal(birthSolarDateLineDays(birth.longitude, ziwei.reference.timezone), 1);
  const { timeZoneId: _zone, ...fixedFields } = birth;
  const fixed = await calculateZiweiIndependentData({ birth: { ...fixedFields, timezone: -11 }, gender: 'male', referenceTime: currentTime },
    undefined, undefined, undefined, legacyZiweiSnapshotOptions);
  assert.ok(!('unknown' in fixed) && fixed.reference);
  assert.equal(fixed.basis.utcDateTime, ziwei.basis.utcDateTime);
  assert.equal(fixed.basis.correctedLocalDateTime, ziwei.basis.correctedLocalDateTime);
  assert.notEqual(fixed.reference.layers.daily.earthlyBranch, ziwei.reference.layers.daily.earthlyBranch);
  const { decadalPeriod: _period, monthLabel: _label, ...reference } = fixed.reference;
  const archivedZiwei = { ...fixed, input: ziwei.input, basis: ziwei.basis,
    reference: { ...reference, timezone: ziwei.reference.timezone, localDateTime: ziwei.reference.localDateTime } };
  assert.ok(result.data.charts.bazi.chart);
  const corroboration = evaluateBaziZiweiCorroboration(result.data.charts.bazi.chart, archivedZiwei as typeof ziwei);
  const saved = { ...result, data: { ...result.data, charts: { ...result.data.charts, ziwei: archivedZiwei }, corroboration } };
  assert.match((await replay(saved)).prompt.text, /【跨盘互证条件】/);
  const forged = structuredClone(saved);
  forged.data.charts.ziwei.reference.layers.daily.index++;
  await assert.rejects(replay(forged), tampered);
});

test('local d2 decoding sanitizes invalid saved input and prompt fields', async () => {
  const birth = { ...wallis, clock: exact };
  for (const [method, input, extras] of [
    ['bazi-ziwei', { birth, gender: 'male', prompt: { candidateIndex: 'private_marker' } }, {}],
    ['bazi-ziwei', { birth: { ...birth, month: 'private_marker' }, gender: 'male' }, {}],
    ['minglu', { birth, gender: 'male', prompt: { detailMode: 'private_marker' } },
      { snapshotQuestion: '原问题', promptOptions: { detailMode: 'full' } }],
  ] as const) {
    const recipe = { version: '2.0.0', method, currentTime, rebuildVersion: 1, staticDataVersion, digest: 'a'.repeat(43), input, ...extras };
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

test('historical astrocartography rejects null and non-object body lines with HTTP 400', async () => {
  const result = await calculate('astrolabe', { ...followup,
    birth: { year: 1990, month: 6, day: 15, ...clockTime, timezone: 8, latitude: 31.2, longitude: 121.5 },
    options: { includeAsteroids: false },
    flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['astrocartography'] },
  });
  const { classicalDignities: _dignities, ...archive } = result.data;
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
  const shardJson = await readFile(new URL('../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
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
