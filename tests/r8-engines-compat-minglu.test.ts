import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calculate } from '../src/calculate';
import { packRepromptToken } from '../src/compact';
import { domainErrorBodySchema } from '../src/domain-error';
import type { QizhengPeriodShard } from '../src/qizheng-period-data';
import { reprompt } from '../src/reprompt';
import { getCivilDateTimeAtFixedOffset } from '../src/systems/huangji/civil-time';
import { generateQimen } from '../src/systems/qimen/chart';
import { withLegacyQimenIntercalation } from '../src/systems/qimen/jushu';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { buildTopicCandidates, extractPersonalMarkers } from '../src/systems/qimen/lifetime/markers';
import { buildLifetimeStages } from '../src/systems/qimen/lifetime/stages';
import worker from '../src/worker';

const currentTime = '2026-06-15T04:00:00Z';
const followup = { question: '新问题', currentTime };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };
const auckland = { year: 1990, month: 6, day: 15, hour: 11, minute: 15, second: 0, timeZoneId: 'Pacific/Auckland' };

function replay(result: { method: string }) {
  return reprompt({ ...followup, method: result.method, result });
}

for (const timeStandard of ['civil', 'true-solar'] as const) {
  test(`Auckland ${timeStandard} Qimen replays the archived Mangzhong 6 ju and checks every palace`, async () => {
    const birth = { ...auckland, timeStandard, ...(timeStandard === 'true-solar' ? { longitude: 174.7 } : {}) };
    const result = await calculate('qimen-lifetime', { ...followup, birth, juMethod: 'zhirun' });
    const { input, basis } = result.data;
    const current = (await calculateLifetime(input, { legacyTermClock: true })).baseChart;
    const { timestamp, timeContext } = current;
    assert.equal(basis.birthTimestamp, Date.parse('1990-06-14T23:15:00Z'));
    const reference = timeStandard === 'true-solar' ? new Date(basis.birthTimestamp) : undefined;
    const baseChart = withLegacyQimenIntercalation(() => generateQimen(new Date(timestamp), input.method,
      'hour', 'zhirun', reference, 720, birth.timeZoneId));
    if (timeContext) baseChart.timeContext = timeContext;
    assert.equal(baseChart.timeInfo.juTerm, '芒种');
    assert.equal(baseChart.timeInfo.isZhiRun, 'true');
    assert.equal(baseChart.juShu, 6);
    assert.notEqual(current.juShu, baseChart.juShu);
    assert.equal(baseChart.termReferenceTimestamp, reference?.getTime());
    const stages = buildLifetimeStages(baseChart, {
      birthCivilDate: getCivilDateTimeAtFixedOffset(new Date(timestamp), basis.timezone),
      clockStandard: timeStandard, timezone: basis.timezone, timeZoneId: birth.timeZoneId, policy: basis.stagePolicy,
    });
    const archive = { ...result, data: { ...result.data, baseChart, stages,
      personalMarkers: extractPersonalMarkers(baseChart), topicCandidates: buildTopicCandidates(baseChart) } };
    const full = await replay(archive);
    assert.match(full.prompt.text, /芒种累计超神达到置闰门槛/u);
    assert.deepEqual(await reprompt({ ...followup, repromptToken: await packRepromptToken(archive) }), full);

    const forged = structuredClone(archive);
    forged.data.baseChart.jiuGongGe[0].tianPan.star = '伪造星曜';
    await assert.rejects(replay(forged), tampered);
    const wrongJu = structuredClone(archive);
    wrongJu.data.baseChart.juShu = 7;
    await assert.rejects(replay(wrongJu), tampered);
  });
}

const weakTension = {
  topic: '强弱动静张力（八字身弱 vs 紫微杀破狼动局）',
  baziSignal: '日主偏弱，原局承压带宽有限（喜土、火）',
  ziweiSignal: '命宫三方成杀破狼变动架构',
  condition: '紫微变动冲劲强，推进变革须以八字岁运见喜用（土、火）生扶承接为前提',
};

for (const { clock, candidateIndex } of [
  { clock: { kind: 'shichen', index: 6 }, candidateIndex: 0 },
  { clock: { kind: 'unknown' }, candidateIndex: 6 },
  { clock: { kind: 'exact', hour: 12, minute: 15, second: 0 }, candidateIndex: undefined },
] as const) {
  test(`UTC-12 BaZi–Ziwei ${clock.kind} replays archived corroboration only for verified charts`, async () => {
    const result = await calculate('bazi-ziwei', { ...followup,
      birth: { year: 1990, month: 6, day: 18, timezone: -12, timeStandard: 'civil', clock },
      gender: 'male', referenceTime: currentTime, ziweiRules: { mutagenSchool: 'quanshu' },
      ...(candidateIndex === undefined ? {} : { prompt: { candidateIndex } }),
    });
    const { alignment, charts: { bazi }, corroboration } = result.data;
    assert.ok(corroboration);
    assert.equal(clock.kind === 'exact', Boolean(corroboration.timing));
    assert.ok(!corroboration.crossSystemBalance.tensions.some(({ topic }) => topic === weakTension.topic));
    const chart = alignment.kind === 'exact' ? bazi.chart : bazi.unknown?.segments[alignment.candidates[candidateIndex!].baziIndex];
    assert.equal(chart?.patternOverview.pattern, '从儿格');
    assert.equal(chart?.strength.status, '偏弱');
    const archive = structuredClone(result);
    archive.data.corroboration!.crossSystemBalance.tensions.push(weakTension);
    assert.deepEqual(await replay(archive), await replay(result));
    if (clock.kind === 'exact') {
      const untimed = structuredClone(archive);
      delete untimed.data.corroboration!.timing;
      assert.deepEqual(await replay(untimed), await replay(result));
    }

    const forged = structuredClone(archive);
    forged.data.corroboration!.crossSystemBalance.tensions.at(-1)!.ziweiSignal = '伪造互证';
    await assert.rejects(replay(forged), tampered);
    const misaligned = structuredClone(archive);
    const savedAlignment = misaligned.data.alignment;
    if (savedAlignment.kind === 'exact') savedAlignment.timestamp += 1000;
    else savedAlignment.candidates[candidateIndex!].startTimestamp += 1000;
    await assert.rejects(replay(misaligned), tampered);

    const wrongChart = structuredClone(archive);
    const savedZiwei = wrongChart.data.charts.ziwei;
    const ziweiChart = 'unknown' in savedZiwei ? savedZiwei.unknown.candidates[0].chart : savedZiwei;
    ziweiChart.natal.palaces.reverse();
    await assert.rejects(replay(wrongChart), tampered);
  });
}

for (const detailMode of ['full', 'compact'] as const) {
  test(`Minglu ${detailMode} keeps subchart prose and agrees across full and d2 replay`, async () => {
    const original = '原来问题';
    const leaked = '独特旧问题第二段';
    const embeddedHeading = '【伪装章节】';
    const birth = { year: 1990, month: 6, day: 15, timeZoneId: auckland.timeZoneId,
      clock: { kind: 'exact', hour: 11, minute: 15, second: 0 } };
    const input = { currentTime, referenceTime: currentTime, birth, gender: 'male',
      location: { latitude: -36.85, longitude: 174.7 }, include: { all: true }, prompt: { detailMode } };
    const single = await calculate('minglu', { ...input, question: original });
    assert.equal(single.data.sections.length, 10);
    if (detailMode === 'full') {
      assert.match(single.data.sections[0].markdown, /【主题：[^】]+】\n[^\n]+\n\n只使用本次列出的盘面/u);
    }
    const multi = await calculate('minglu', { ...input, question: `${original}\n\n${leaked}\n\n${embeddedHeading}\n旧问题第三段` });
    assert.deepEqual(multi.data.sections, single.data.sections);
    assert.equal(multi.data.markdown, single.data.markdown);
    for (const result of [single, multi]) {
      const token = await packRepromptToken(result, 64 * 1024);
      assert.match(token, /^mingyu:v2:d2:/u);
      for (const question of [followup.question, '2028 年事业如何？\n\n新问题第二段']) {
        const request = { ...followup, question };
        const full = await reprompt({ ...request, method: 'minglu', result });
        assert.deepEqual(await reprompt({ ...request, repromptToken: token }), full);
        assert.ok(full.prompt.text.includes(`【问题】\n${question}`));
        for (const oldText of [original, leaked, embeddedHeading, '旧问题第三段']) {
          assert.ok(!result.data.markdown.includes(oldText));
          assert.ok(!full.prompt.text.includes(oldText));
        }
      }
    }
    if (detailMode === 'full') {
      const forged = structuredClone(multi);
      const section = forged.data.sections[0];
      const originalMarkdown = section.markdown;
      section.markdown = originalMarkdown.replace(/(【岁运动态与格局引动（压平精要）】\n[\s\S]+?)(\n\n【)/u,
        '$1\n\n未生成的命录段落$2');
      assert.notEqual(section.markdown, originalMarkdown);
      forged.data.markdown = forged.data.markdown.replace(originalMarkdown, section.markdown);
      await assert.rejects(replay(forged), tampered);
    }
  });
}

test('Qizheng annual range rejects forged palace clocks at either endpoint before any asset fetch', async () => {
  const shardJson = await readFile(new URL('../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
  const shard: QizhengPeriodShard = JSON.parse(shardJson);
  const start = Date.parse('1990-06-14T23:15:00Z');
  for (const timeStandard of ['civil', 'true-solar'] as const) {
    const result = await calculate('qizheng-range', { ...followup,
      birth: { ...auckland, timeZoneId: 'Pacific/Wallis', latitude: -13.3, longitude: -176.2, timeStandard },
      range: { start: new Date(start).toISOString(), end: new Date(start + 2000).toISOString(), pageSize: 2 },
      flow: { kind: 'year', year: 2026 }, periodEvents: true, options: { nodeModel: 'mean' },
    }, { qizhengPeriodData: async () => shard });
    const requests: string[] = [];
    const submit = (saved: typeof result, scope: string) => worker.fetch(new Request('https://worker.example/api/prompt', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...followup, method: saved.method, result: saved }),
    }), {
      MINGYU_ASSET_CACHE_SCOPE: `r8-qizheng-palace-clock-${timeStandard}-${scope}`,
      ASSETS: { fetch: async (request) => {
        const path = new URL(request.url).pathname;
        requests.push(path);
        return path.endsWith('/shard-2025-2049.json')
          ? new Response(shardJson, { headers: { 'content-type': 'application/json' } })
          : new Response(null, { status: 404 });
      } },
    });
    const branch = result.data.branches.at(-1);
    assert.ok(branch?.last.flowing?.period);
    assert.equal(branch.last.basis.palaceTimeStandard, timeStandard);
    assert.equal(Boolean(branch.last.basis.trueSolarCorrection), timeStandard === 'true-solar');
    for (const endpoint of ['first', 'last'] as const) {
      for (const field of ['day', 'second'] as const) {
        const forged = structuredClone(result);
        forged.data.branches.at(-1)![endpoint].basis.palaceClock[field]++;
        const response = await submit(forged, `${endpoint}-${field}`);
        assert.equal(response.status, tampered.status);
        assert.equal(domainErrorBodySchema.parse(await response.json()).code, tampered.code);
        assert.deepEqual(requests, []);
      }
    }
    const valid = await submit(result, 'valid');
    assert.equal(valid.status, 200, await valid.text());
    assert.equal(requests.length, 1);
    assert.match(requests[0], /\/qizheng-period-data\/[^/]+\/shard-2025-2049\.json$/u);
  }
});
