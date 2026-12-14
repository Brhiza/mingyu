import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken, unpackRepromptToken, toCompactResult } from '../../src/core/compact';
import { type Method } from '../../src/schemas/index';
import { readFile } from 'node:fs/promises';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { DomainError, domainErrorBodySchema } from '../../src/core/domain-error';
import { type QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';
import { staticDataVersion } from '../../src/data/loaders/static-data';
import worker from '../../src/worker';
import { executeReprompt } from '../../src/core/service';
import { distillPromptForUser } from '../../src/prompt/prompt-profile';
import { prepareReprompt, repromptPrepared } from '../../src/reprompt';
import { REMOTE_COMPACT_BYTES, RemoteBudgetError } from '../../src/core/worker-budget';

describe("snapshot fact integrity", () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const question = '请基于原盘继续追问';
  const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

  // Saved inputs can be replayed only when the calculation facts match.
  const coreFacts = {
    instant: ['bazi.pillars.day.ganZhi', 'bazi.natalFacts.relations.0.values.0'],
    horary: ['asc.lon', 'planets.moon.lon', 'input.divinationTime', 'moonFlow.lastAspect.orbDeg'],
    'wuyun-liuqi': ['chart.qiSteps.0.guestQi.name', 'chart.movementSteps.0.guestMovement.tone'],
    taiyi: ['chart.accumulatedValue', 'chart.bureau', 'chart.sixteenGods.0.branch', 'chart.lordCount'],
    'bazi-synastry': ['charts.person1.pillars.day.ganZhi', 'compatibility.synastryBalance.harmonyCount'],
    'bazi-ziwei': ['charts.bazi.chart.pillars.day.ganZhi', 'charts.ziwei.natal.palaces.0.decadal.range.0'],
    bazhai: ['measurement.correctedDegree', 'measurement.primary.mountain', 'comparisons.0.directions.0.ming'],
    residential: ['measurement.primary.mountain', 'houses.0.houseGua', 'xuankong.charts.0.palaces.0.mountain', 'bazhai.comparisons.0.directions.0.house'],
    almanac: ['days.0.gods.0.name', 'days.0.dayOfficer', 'days.0.recommends.0', 'days.0.hours.4.effectiveDayGanZhi'],
    qizheng: ['stars.0.longitude', 'stars.1.dignity'],
    'qizheng-range': ['branches.0.startIndex', 'branches.0.first.stars.0.longitude', 'branches.0.fingerprint'],
    minglu: ['bazi.chart.pillars.day.ganZhi', 'ziwei.natal.soulBranch', 'astrolabe.points.0.longitude', 'markdown', 'sections.0.markdown'],
    fortune: ['overview.overallScore', 'overview.actionGuide.suitable.0', 'overview.actionGuide.caution.0'],
    'chinese-name': ['analysis.chars.0.kangxiStrokes'],
  } satisfies Partial<Record<Method, string[]>>;

  function changeFact(data: Record<string, unknown>, path: string) {
    const keys = path.split('.');
    const key = keys.pop()!;
    let parent = data;
    for (const field of keys) {
      assert.ok(parent[field] && typeof parent[field] === 'object', path);
      parent = parent[field] as Record<string, unknown>;
    }
    assert.ok(Object.hasOwn(parent, key), path);
    const value = parent[key];
    parent[key] = typeof value === 'number' ? value + 1
      : path === 'input.divinationTime' ? '2026-06-15T05:00:00Z' : '篡改字段';
  }

  for (const [method, facts] of Object.entries(coreFacts) as [keyof typeof coreFacts, string[]][]) {
    test(`${method} verifies current saved facts in full and compact reprompts`, async () => {
      const input = { ...methodExamples[method], currentTime };
      const result = JSON.parse(JSON.stringify(await calculate(method, input)));
      const repromptToken = await packRepromptToken(result);
      const expected = await reprompt({ method, result, question, currentTime });
      assert.ok(expected.prompt.text.includes(question));
      assert.deepEqual(await reprompt({ method, repromptToken, question, currentTime }), expected);
      for (const path of facts) {
        const altered = structuredClone(result);
        changeFact(altered.data, path);
        await assert.rejects(reprompt({ method, result: altered, question, currentTime }), tampered, path);
        await assert.rejects(async () => {
          const alteredToken = await packRepromptToken(altered);
          return reprompt({ method, repromptToken: alteredToken, question, currentTime });
        }, tampered, path);
      }
    });
  }

  test('Minglu verifies the section contents even when the combined report agrees with a forged section', async () => {
    const result = await calculate('minglu', { ...methodExamples.minglu, currentTime });
    const section = result.data.sections.find(({ id }) => id === 'astrolabe');
    assert.ok(section);
    const original = section.markdown;
    section.markdown = original + '\n伪造西洋星盘内容';
    result.data.markdown = result.data.markdown.replace(original, section.markdown);
    assert.ok(result.data.markdown.includes(section.markdown));
    await assert.rejects(reprompt({ method: 'minglu', result, question, currentTime }), tampered);
  });

  test('Qizheng range verifies the complete saved fingerprint', async () => {
    const result = await calculate('qizheng-range', { ...methodExamples['qizheng-range'], currentTime });
    const branch = result.data.branches[0];
    assert.ok(branch?.fingerprint);
    const original = JSON.parse(branch.fingerprint);
    assert.ok(original.stars?.length);
    const changed = structuredClone(original);
    changed.stars[0].retrograde = !changed.stars[0].retrograde;
    for (const fingerprint of [JSON.stringify(changed), '{']) {
      branch.fingerprint = fingerprint;
      await assert.rejects(reprompt({ method: 'qizheng-range', result, question, currentTime }), tampered);
    }
  });

  test('Fortune validates action guide lists and lucky numbers during reprompt', async () => {
    const current = await calculate('fortune', {
      scope: 'daily',
      target: { year: 2024, month: 2, day: 29 },
      question: '2024年闰日运势',
    });
    const resumed = await reprompt({ method: 'fortune', result: current, question: '再确认今日避坑事项' });
    assert.match(resumed.prompt.text, /再确认今日避坑事项/);
    for (const item of [...current.data.overview.actionGuide.suitable, ...current.data.overview.actionGuide.caution]) {
      assert.ok(resumed.prompt.text.includes(item), `追问应输出当前指引项：${item}`);
    }
    for (const badCaution of [[], Array.from({ length: 7 }, (_, i) => `事项${i + 1}`), ['   ']]) {
      const invalidList = structuredClone(current);
      invalidList.data.overview.actionGuide.caution = badCaution;
      await assert.rejects(
        () => reprompt({ method: 'fortune', result: invalidList, question: '非法避坑列表应拒绝' }),
        /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
      );
    }
    const tamperedLucky = structuredClone(current);
    tamperedLucky.data.overview.actionGuide.luckyElements.numbers = [99];
    await assert.rejects(
      () => reprompt({ method: 'fortune', result: tamperedLucky, question: '篡改开运数字应拒绝' }),
      /不一致|REPROMPT_SNAPSHOT_TAMPERED/,
    );
  });

  describe('snapshot validation before calculation', () => {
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
  });
});

describe("reprompt tamper and compact", () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const otherTime = '2026-06-17T04:00:00Z';
  const question = '今年工作如何？';
  const followup = { question: '2030 年的事业如何？', currentTime };
  const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data.timestamp' };
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0 };

  function tokenPayload(token: string) {
    return JSON.parse(inflateRawSync(Buffer.from(token.split(':').at(-1)!, 'base64url')).toString());
  }

  function encodeToken(format: 'd1' | 'd2', payload: unknown) {
    return `mingyu:v2:${format}:${deflateRawSync(JSON.stringify(payload)).toString('base64url')}`;
  }

  test('qimen rejects a replacement true-solar point chart and accepts its explicit original time', async () => {
    const qimen = { timeStandard: 'true-solar', longitude: 105 };
    const result = await calculate('qimen', { question, currentTime, qimen, divinationTime: otherTime });
    const replacement = await calculate('qimen', { question, currentTime, qimen });
    assert.notEqual(result.data.timestamp, Date.parse(otherTime));
    assert.match((await reprompt({ ...followup, method: 'qimen', result })).prompt.text, /2030/);
    assert.notEqual(result.data.timestamp, replacement.data.timestamp);
    await assert.rejects(reprompt({ ...followup, method: 'qimen', result: { ...result, data: replacement.data } }),
      { code: tampered.code });
  });

  for (const method of ['qimen', 'liuyao', 'meihua', 'liuren', 'jinkoujue', 'xiaoliuren'] as const) {
    test(`${method} requires the point time metadata in full and compact snapshots`, async () => {
      const result = await calculate(method, { question, currentTime });
      const replacement = await calculate(method, { question, currentTime: otherTime });
      const { timeBasis: _basis, pointTimeInput: _input, ...envelope } = result;
      const { pointSnapshotTime: _original, ...original } = result.data;
      const { pointSnapshotTime: _replacement, ...swapped } = replacement.data;
      const stripped = { ...envelope, data: original };
      const missingBasis = { code: tampered.code, path: 'result.pointTimeInput' };
      assert.match((await reprompt({ ...followup, method, result })).prompt.text, /2030/);
      await assert.rejects(reprompt({ ...followup, method, result: stripped }), missingBasis);
      await assert.rejects(reprompt({ ...followup, repromptToken: await packRepromptToken(stripped) }), missingBasis);
      await assert.rejects(reprompt({ ...followup, method, result: { ...result, data: { ...swapped, pointSnapshotTime: result.data.pointSnapshotTime } } }), tampered);
      await assert.rejects(reprompt({ ...followup, repromptToken: await packRepromptToken({ ...result, data: { ...swapped, pointSnapshotTime: result.data.pointSnapshotTime } }) }), tampered);
    });
  }

  test('真太阳时点盘与显式占时元数据防伪造与版本校验', async () => {
    for (const method of ['jinkoujue', 'liuren'] as const) {
      const result = JSON.parse(JSON.stringify(await calculate(method, {
        question, currentTime, divinationTime: otherTime, [method]: { timeStandard: 'true-solar', longitude: 105 },
      })));
      const { timeBasis: _basis, pointTimeInput: _input, ...stripped } = result;
      const { data } = stripped;
      await assert.rejects(reprompt({ ...followup, method, result: stripped }),
        { code: tampered.code, path: 'result.pointTimeInput' });
      await assert.rejects(reprompt({ ...followup, method, result: { ...result, data: { ...data, timeContext: { ...data.timeContext, referenceTimestamp: data.timeContext.referenceTimestamp + 10_000 } } } }), tampered);
      await assert.rejects(reprompt({ ...followup, method, result: { ...result, data: { ...data, pointSnapshotTime: { ...data.pointSnapshotTime, version: 999 } } } }),
        { code: tampered.code, path: 'result.data.pointSnapshotTime.version' });
    }
    const current = await calculate('xiaoliuren', { question, currentTime });
    const moved = { ...current.data, timestamp: Date.parse(otherTime) };
    await assert.rejects(reprompt({ ...followup, method: 'xiaoliuren', result: { ...current, data: moved, timeBasis: { ...current.timeBasis, source: 'explicit', divinationTime: otherTime } } }), { code: tampered.code });
    await assert.rejects(reprompt({ ...followup, method: 'xiaoliuren', result: { ...current, timeBasis: { ...current.timeBasis, source: 'explicit' } } }), { code: tampered.code });
    const explicit = await calculate('xiaoliuren', { question, currentTime, divinationTime: otherTime });
    const { data: { pointSnapshotTime: _savedTime, ...legacyData }, ...envelope } = explicit;
    await assert.rejects(reprompt({ ...followup, method: 'xiaoliuren', result: { ...envelope, data: legacyData } }), { code: tampered.code, path: 'result.data.pointSnapshotTime' });
  });

  test('remote d2 checks early and reuses a verified snapshot only for its prepared request', async () => {
    const method = 'bazi-ziwei';
    const result = await calculate(method, { question, currentTime, gender: 'female', prompt: { candidateIndex: 0 },
      birth: { year: birth.year, month: birth.month, day: birth.day, timezone: 8, clock: { kind: 'unknown' } } });
    const compact = await toCompactResult(result, REMOTE_COMPACT_BYTES);
    assert.match(compact.repromptToken, /^mingyu:v2:d2:/);
    const recipe = tokenPayload(compact.repromptToken);
    const remote = { remote: true };
    await assert.rejects(prepareReprompt({ ...followup, repromptToken: encodeToken('d2', {
      ...recipe, input: { ...recipe.input, extra: 'x'.repeat(REMOTE_COMPACT_BYTES) },
    }) }, undefined, remote), RemoteBudgetError);
    // An invalid source would fail differently if reconstruction ran before the method check.
    await assert.rejects(prepareReprompt({ ...followup, method: 'minglu', repromptToken: encodeToken('d2', {
      ...recipe, input: {},
    }) }, undefined, remote), { code: 'REPROMPT_METHOD_MISMATCH' });
    for (const prompt of [{}, { candidateIndex: 1, topic: 'career' }, undefined]) {
      const options = { ...followup, prompt };
      const prepared = await prepareReprompt({ ...options, repromptToken: compact.repromptToken }, [method], remote);
      assert.deepEqual(await repromptPrepared(prepared), await reprompt({ ...options, method, result }));
      prepared.result.data.alignment = { kind: 'forged' };
      await assert.rejects(repromptPrepared(prepared), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    }
  });

  test('Minglu d2 renders a new question and detail mode with one aggregate calculation', async () => {
    const method = 'minglu';
    const result = await calculate(method, { question, currentTime, gender: 'female', referenceTime: currentTime,
      birth: { year: birth.year, month: birth.month, day: birth.day, timezone: 8,
        clock: { kind: 'exact', hour: birth.hour, minute: birth.minute, second: birth.second } },
      location: { latitude: 31.2, longitude: 121.5 }, astroOptions: { includeAsteroids: true }, include: { all: true },
    });
    const repromptToken = await packRepromptToken(result, 4096);
    assert.match(repromptToken, /^mingyu:v2:d2:/);
    const calls: string[] = [];
    const context = {
      async asteroidData(name: 'ceres' | 'pallas' | 'juno' | 'vesta') {
        calls.push(name);
        const packs = {
          ceres: () => import('../../src/systems/astrology/data/ceres_cheb.js'),
          pallas: () => import('../../src/systems/astrology/data/pallas_cheb.js'),
          juno: () => import('../../src/systems/astrology/data/juno_cheb.js'),
          vesta: () => import('../../src/systems/astrology/data/vesta_cheb.js'),
        };
        return (await packs[name]()).default;
      },
    };
    const follow = { ...followup, prompt: { detailMode: 'full', topic: 'career' } };
    const prepared = await prepareReprompt({ ...follow, repromptToken }, [method], { remote: true, context });
    const compact = await repromptPrepared(prepared, context);
    assert.deepEqual(calls, ['ceres', 'pallas', 'juno', 'vesta']);
    assert.deepEqual(compact, await reprompt({ ...follow, method, result }, context));

    const exposed = await unpackRepromptToken(repromptToken, undefined, context);
    const exposedLocation = (exposed.data.input as typeof result.data.input).location!;
    exposedLocation.latitude = 0;
    const preparedLocation = (prepared.result.data.input as typeof result.data.input).location!;
    preparedLocation.longitude = 0;
    await assert.rejects(repromptPrepared(prepared, context), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    assert.deepEqual(await executeReprompt({ request: { ...follow, repromptToken }, remote: true, context }), compact);
  });

  test('d1 drops derived evidence in point and range tokens and regenerates identical prompts', async () => {
    const range = { start: currentTime, end: '2026-06-15T04:00:02Z' };
    const results = await Promise.all([
      ...(['meihua', 'liuyao', 'liuren', 'qimen', 'jinkoujue'] as const).map((method) => calculate(method, { question, currentTime })),
      calculate('taiyi', { question, currentTime, taiyi: { scope: 'hour', date: currentTime } }),
      calculate('qimen', { question, currentTime, range }),
      calculate('taiyi', { question, currentTime, range, taiyi: { scope: 'hour' } }),
    ]);
    for (const result of results) {
      const compact = await toCompactResult(result);
      assert.match(compact.repromptToken, /^mingyu:v2:d1:/);
      const payload = tokenPayload(compact.repromptToken);
      assert.doesNotMatch(JSON.stringify(payload.data), /"evidenceAnalysis":/);
      assert.match(JSON.stringify(result.data), /"evidenceAnalysis":/);
      assert.ok(compact.repromptToken.length < encodeToken('d1', { ...payload, data: result.data }).length, result.method);
      assert.deepEqual(await reprompt({ ...followup, repromptToken: compact.repromptToken }),
        await reprompt({ ...followup, method: result.method, result }));
    }
  });

  test('qimen-lifetime uses the original currentTime for follow-ups without a reference', async () => {
    const method = 'qimen-lifetime';
    const result = await calculate(method, { question, currentTime, birth: { ...birth, timezone: 8 }, gender: 'male' });
    const request = { method, result, question };
    const implicit = await reprompt(request);
    assert.deepEqual(implicit.prompt, (await reprompt({ ...request, currentTime })).prompt);
    assert.match(implicit.prompt.text, /流年：2026/);
    assert.notDeepEqual(implicit.prompt, (await reprompt({ ...request, currentTime: '2030-07-01T04:00:00Z' })).prompt);
  });

  test('standard and English user prompts preserve IANA IDs and non-Beijing ranges stay in UTC', async () => {
    for (const promptProfile of ['standard', 'user'] as const) {
      const result = await calculate('bazi', { question, currentTime, outputLanguage: 'en',
        birth: { year: birth.year, month: birth.month, day: birth.day, timeZoneId: 'Asia/Shanghai',
          clock: { kind: 'exact', hour: birth.hour, minute: birth.minute, second: birth.second } } }, { promptProfile });
      assert.match(result.prompt.text, /Asia\/Shanghai/);
      assert.match(distillPromptForUser(result.prompt.text), /Asia\/Shanghai/);
    }
    const start = '2024-11-03T01:59:59-04:00';
    const end = '2024-11-03T01:00:01-05:00';
    const result = await calculate('qizheng-range', { question, currentTime,
      birth: { year: 2024, month: 11, day: 3, hour: 1, minute: 59, second: 59, latitude: 40.7, longitude: -74,
        timeZoneId: 'America/New_York', timezone: -4 }, range: { start, end } }, { promptProfile: 'user' });
    assert.match(result.prompt.text, /出生时区：America\/New_York/);
    assert.match(result.prompt.text, /2024年11月3日 05:59:59/);
    assert.doesNotMatch(result.prompt.text, /UTC\+08:00/);
  });

  test('六爻读端拒绝旧单值关系，拒绝伪造关系并保留当前数组格式', async () => {
    const method = 'liuyao';
    const liuyao = { method: 'manual', yaos: [8, 8, 8, 9, 6, 6] };
    for (const range of [undefined, { start: currentTime, end: '2026-06-15T04:20:00Z' }]) {
      const result = await calculate(method, { question, currentTime, liuyao, range });
      const legacy = JSON.parse(JSON.stringify(result));
      const charts = legacy.data.kind === 'range' ? legacy.data.branches.map(({ data }: { data: unknown }) => data) : [legacy.data];
      for (const { yaosDetail } of charts) {
        for (const line of yaosDetail) {
          assert.equal(Object.hasOwn(line, 'changeRelation'), false);
          line.changeRelation = line.changeRelations[0] ?? null;
          delete line.changeRelations;
        }
      }
      const expected = await reprompt({ ...followup, method, result });
      assert.deepEqual(await reprompt({ ...followup, repromptToken: await packRepromptToken(result) }), expected);
      await assert.rejects(reprompt({ ...followup, method, result: legacy }), { code: tampered.code });
      await assert.rejects(reprompt({ ...followup, repromptToken: await packRepromptToken(legacy) }), { code: tampered.code });
      const line = charts[0].yaosDetail.find((item: { isChanging: boolean }) => item.isChanging);
      line.changeRelation = 'forged';
      await assert.rejects(reprompt({ ...followup, method, result: legacy }), { code: tampered.code });
    }
  });

  test('起名读端核对两代旧快照及当前快照上的全部已保存资料', async () => {
    const method = 'chinese-naming';
    const result = await calculate(method, { question, currentTime, surname: '李', givenNameLength: 1, limit: 3 });
    const expected = await reprompt({ ...followup, method, result });
    const { relations, ...v1 } = result.data;
    const { crossHomophoneConflictCount, crossHomophoneCandidates, tabooConflictCount, tabooAlerts, ...v2 } = relations;
    for (const data of [v1, { ...v1, relations: v2 }]) {
      await assert.rejects(reprompt({ ...followup, method, result: { ...result, data } }), {code:tampered.code, message:/不一致.*重新排盘/});
      assert.deepEqual(await reprompt({ ...followup, method, result: JSON.parse(JSON.stringify(result)) }), expected);
    }
    assert.ok([crossHomophoneConflictCount, crossHomophoneCandidates, tabooConflictCount, tabooAlerts].every((field) => field !== undefined));
    const partial = { ...result, data: { ...v1, relations: { ...v2, crossHomophoneConflictCount } } };
    await assert.rejects(reprompt({ ...followup, method, result: partial }), { code: tampered.code });
  });
});
