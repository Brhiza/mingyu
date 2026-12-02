import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { calculate } from '../src/calculate';
import { packRepromptToken, unpackRepromptToken } from '../src/compact';
import { DomainError, domainErrorBodySchema } from '../src/domain-error';
import type { QizhengPeriodShard } from '../src/qizheng-period-data';
import { reprompt } from '../src/reprompt';
import { staticDataVersion } from '../src/static-data';
import { calculateBaziIndependentData, projectLegacyBaziFortune } from '../src/systems/bazi';
import { evaluateBaziZiweiCorroboration } from '../src/systems/bazi-ziwei-corroboration';
import { generateQimen } from '../src/systems/qimen/chart';
import { withLegacyQimenIntercalation } from '../src/systems/qimen/jushu';
import { buildTopicCandidates, extractPersonalMarkers } from '../src/systems/qimen/lifetime/markers';
import { buildLifetimeStages } from '../src/systems/qimen/lifetime/stages';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { legacyQimenLifetimeStages } from '../src/systems/qimen-lifetime';
import { calculateZiweiIndependentData, legacyZiweiSnapshotOptions } from '../src/systems/ziwei';
import worker from '../src/worker';

const question = '继续分析原盘';
const currentTime = '2026-06-15T04:00:00Z';
const followup = { question, currentTime };
const dayMs = 86_400_000;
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

test('Wallis 1990 Qimen replays the archived next-segment Mangzhong intercalation', async () => {
  const result = await calculate('qimen-lifetime', { ...followup, birth: { ...wallis, ...exact }, juMethod: 'zhirun' });
  const civil = await calculateLifetime(result.data.input, { legacyUnwrappedClock: true, legacyTermClock: true });
  const { basis, input } = civil;
  const timestamp = Date.parse('1990-06-13T23:29:56Z');
  assert.equal(civil.baseChart.timestamp, timestamp);
  assert.equal(result.data.baseChart.timestamp, timestamp + dayMs);
  assert.equal(civil.baseChart.juShu, 9);
  const baseChart = withLegacyQimenIntercalation(() => generateQimen(new Date(timestamp), undefined, 'hour', 'zhirun',
    new Date('1990-06-14T23:15:00Z'), 720, wallis.timeZoneId));
  baseChart.timeContext = civil.baseChart.timeContext;
  assert.equal(baseChart.juShu, 6);
  assert.equal(baseChart.timeInfo.juTerm, '芒种');
  assert.equal(baseChart.timeInfo.isZhiRun, 'true');
  const stages = buildLifetimeStages(baseChart, {
    birthCivilDate: { year: 1990, month: 6, day: 14, hour: 11, minute: 29, second: 56 }, clockStandard: 'true-solar',
    timezone: 12, timeZoneId: wallis.timeZoneId, policy: { model: 'pillarFourLimits' },
  });
  const archived = { input, basis, baseChart, stages, personalMarkers: extractPersonalMarkers(baseChart), topicCandidates: buildTopicCandidates(baseChart) };
  const saved = { ...result, data: { ...archived, stages: legacyQimenLifetimeStages(archived) } };
  const replay = (snapshot: typeof saved) => reprompt({ ...followup, method: saved.method, result: snapshot });
  assert.match((await replay(saved)).prompt.text, /芒种累计超神达到置闰门槛/);
  const response = await postPrompt({ ...followup, repromptToken: await packRepromptToken(saved) });
  assert.equal(response.status, 200);
  assert.match((await response.json()).prompt.text, /芒种累计超神达到置闰门槛/);

  for (const edit of [
    (copy: typeof saved) => { copy.data.baseChart.juShu = 7; },
    (copy: typeof saved) => { copy.data.baseChart.timeInfo.fuTouDate = '1990-06-14'; },
    (copy: typeof saved) => { copy.data.stages[0].calendarStart = '1990-06-13'; },
  ]) {
    const copy = structuredClone(saved);
    edit(copy);
    await assert.rejects(replay(copy), tampered);
  }
  const currentClock = structuredClone(saved);
  currentClock.data.basis = result.data.basis;
  currentClock.data.baseChart.timestamp = result.data.baseChart.timestamp;
  currentClock.data.baseChart.timeContext = result.data.baseChart.timeContext;
  await assert.rejects(replay(currentClock), tampered);
});

for (const clock of [{ kind: 'shichen', index: 6 }, { kind: 'unknown' }] as const) {
  test(`Wallis archived Bazi-Ziwei ${clock.kind} keeps UTC intervals and verifies unwrapped candidate charts`, async () => {
    const result = await calculate('bazi-ziwei', { ...followup, birth: { ...wallis, clock }, gender: 'male',
      referenceTime: currentTime, ziweiRules: { mutagenSchool: 'quanshu' }, prompt: { candidateIndex: 0 } });
    const { input, charts, alignment } = result.data;
    assert.ok(charts.bazi.unknown && 'unknown' in charts.ziwei && alignment.kind === 'candidates');
    // UTC−12 on June 14 spans the same UTC seconds as UTC+12 on June 15, with no Date Line wrapping.
    const { timeZoneId: _zone, ...birthFields } = input.birth;
    const birth = { ...birthFields, day: 14, timezone: -12 };
    const bazi = await calculateBaziIndependentData({ birth, gender: input.gender });
    const ziwei = await calculateZiweiIndependentData({ birth, gender: input.gender, referenceTime: currentTime, rules: input.ziweiRules },
      undefined, undefined, undefined, legacyZiweiSnapshotOptions);
    assert.ok(bazi.unknown && 'unknown' in ziwei);
    const baziSegments = bazi.unknown.segments.map((segment, index) => {
      const { timezone, localStart, startTimestamp, endTimestamp } = charts.bazi.unknown!.segments[index];
      assert.equal(segment.startTimestamp, startTimestamp);
      assert.equal(segment.endTimestamp, endTimestamp);
      return { ...segment, timezone, localStart };
    });
    assert.notEqual(baziSegments[0].pillars.day.ganZhi, charts.bazi.unknown.segments[0].pillars.day.ganZhi);
    if (clock.kind === 'unknown') {
      // v2@a791a181 recorded the two 午 branches as blockers in this candidate.
      const transformation = baziSegments[9].transformation!;
      assert.equal(transformation.pattern, '乙庚化金格');
      transformation.controlsFound = [
        { position: 'year', type: '地支本气', value: '午' },
        { position: 'month', type: '地支本气', value: '午' },
      ];
      transformation.blockers = ['明干或地支本气克制化神', '配合天干重复或争合'];
      transformation.verdictReason = '存在明确阻化因素（明干或地支本气克制化神；配合天干重复或争合），合而不化按合绊论，仍从原日主正格取用';
    }
    const baziUnknown = { ...bazi.unknown, input: charts.bazi.unknown.input, source: charts.bazi.unknown.source, segments: baziSegments };
    const savedBazi = { ...bazi, input: charts.bazi.input, unknown: baziUnknown };
    const oldFortune = structuredClone(savedBazi);
    for (const cycle of oldFortune.unknown.approximateFortune!.cycles) {
      Reflect.deleteProperty(cycle, 'latestStartTimestamp');
      Reflect.deleteProperty(cycle, 'earliestEndTimestamp');
    }
    const archivedBazi = projectLegacyBaziFortune(oldFortune, savedBazi)!;

    const currentZiwei = charts.ziwei.unknown;
    const candidates = ziwei.unknown.candidates.map((candidate, index) => {
      const original = currentZiwei.candidates[index];
      const { chart } = candidate;
      const { decadalPeriod: _period, monthLabel: _label, ...reference } = chart.reference!;
      assert.equal(candidate.startTimestamp, original.startTimestamp);
      assert.equal(candidate.endTimestamp, original.endTimestamp);
      assert.notDeepEqual(candidate.correctedStart, original.correctedStart);
      const correction = original.chart.basis.trueSolarCorrection!;
      const longitudeCorrectionMinutes = correction.longitudeCorrectionMinutes - 1440;
      return { ...original, correctedStart: candidate.correctedStart, chart: { ...chart, input: original.chart.input,
        basis: { ...chart.basis, timezone: 12, localDateTime: original.chart.basis.localDateTime,
          trueSolarCorrection: { ...correction, longitudeCorrectionMinutes,
            totalCorrectionMinutes: longitudeCorrectionMinutes + correction.equationOfTimeMinutes } },
        reference: { ...reference, timezone: 12, localDateTime: original.chart.reference!.localDateTime },
      } };
    });
    const archivedZiwei = { ...ziwei, input: charts.ziwei.input, unknown: { ...ziwei.unknown, source: currentZiwei.source, candidates } };
    const selected = alignment.candidates[0];
    const corroboration = evaluateBaziZiweiCorroboration(baziSegments[selected.baziIndex], candidates[selected.ziweiIndex].chart as typeof currentZiwei.candidates[number]['chart']);
    const saved = { ...result, data: { ...result.data, charts: { bazi: archivedBazi, ziwei: archivedZiwei }, corroboration } };
    const replay = (snapshot: typeof saved) => reprompt({ ...followup, method: saved.method, result: snapshot });
    const verified = await replay(saved);
    assert.ok(verified.prompt.text.includes(`日柱${baziSegments[selected.baziIndex].pillars.day.ganZhi}`));
    for (const edit of [
      (copy: typeof saved) => { copy.data.charts.bazi.unknown!.segments[0].pillars.day.ganZhi = '甲子'; },
      (copy: typeof saved) => { copy.data.charts.ziwei.unknown.candidates[0].chart.reference.layers.daily.index++; },
      (copy: typeof saved) => { copy.data.charts.ziwei.unknown.candidates[0].endTimestamp++; },
      (copy: typeof saved) => { copy.data.charts.ziwei.unknown.candidates[0].correctedStart.minute++; },
    ]) {
      const copy = structuredClone(saved);
      edit(copy);
      await assert.rejects(replay(copy), tampered);
    }
  });
}

test('invalid d2 promptOptions produce a localized token error without Zod metadata', async () => {
  const recipe = {
    version: '2.0.0', method: 'bazi-ziwei', currentTime, rebuildVersion: 1, staticDataVersion, digest: 'a'.repeat(43),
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
  const shardJson = await readFile(new URL('../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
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
