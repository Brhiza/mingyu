import assert from 'node:assert/strict';

import test from 'node:test';
import { calculate } from '../../src/calculate';
import { packRepromptToken } from '../../src/core/compact';

import { reprompt } from '../../src/reprompt';

import type { StaticDatasetName } from '../../src/data/loaders/static-data';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { createAstrolabePeriodCache, scanAstrolabePeriod} from '../../src/systems/astrolabe-period';
import { BAZI_COMPACT_TIMING_HEADING } from '../../src/systems/bazi';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { localStaticDataset } from '../../src/systems/static-data-local';
import worker from '../../src/worker';

const currentTime = '2026-06-15T04:00:00Z';
const nextYear = '2027-06-15T04:00:00Z';
const question = '原盘总览';
const birth = { year: 1990, month: 6, day: 15, timezone: 8, clock: { kind: 'exact', hour: 11, minute: 15, second: 0 } };
const location = { latitude: 39.9, longitude: 116.4 };
const mingluInput = { currentTime, question, birth, gender: 'male', location, include: { all: true }, prompt: { detailMode: 'full' } };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };
const baziHeading = `${BAZI_COMPACT_TIMING_HEADING}\n`;
const timingBlock = (text: string) => text.split('\n\n').find((block) => block.startsWith(baziHeading));
const ziweiTimingBlock = (text: string) => text.split('\n\n').find((block) =>
  block.startsWith('【运限动态与流年四化（压平精要）】\n'));
type Period = Parameters<typeof scanAstrolabePeriod>[0];
const astroBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, ...location };

test('Minglu full and d2 HTTP follow-ups retain the saved BaZi and Ziwei windows after rollover', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(currentTime) });
  const result = await calculate('minglu', { ...mingluInput, currentTime: undefined });
  assert.equal(result.currentTime, new Date(currentTime).toISOString());
  assert.equal(result.data.sections.length, 10);
  assert.equal(result.data.input.referenceTime, undefined);
  const baziSection = result.data.sections.find(({ id }) => id === 'bazi')!;
  const ziweiSection = result.data.sections.find(({ id }) => id === 'ziwei')!;
  const baziTiming = timingBlock(baziSection.markdown)!;
  const ziweiTiming = ziweiTimingBlock(ziweiSection.markdown)!;
  assert.match(baziTiming, /\(2026-2028\)/u);
  assert.deepEqual(ziweiTiming.match(/(?:流年：|｜)(\d{4})/gu), ['流年：2026', '｜2027', '｜2028']);
  const token = await packRepromptToken(result, 64 * 1024);
  assert.match(token, /^mingyu:v2:d2:/u);
  t.mock.timers.setTime(Date.parse(nextYear));
  assert.equal(new Date().toISOString(), new Date(nextYear).toISOString());
  assert.deepEqual((await calculate('minglu', { ...mingluInput, currentTime: result.currentTime })).data, result.data);
  for (const followup of [question, '再问事业']) {
    for (const body of [{ method: 'minglu', result }, { repromptToken: token }]) {
      const response = await worker.fetch(promptRequest({ ...body, question: followup }), mingluEnv);
      assert.equal(response.status, 200, await response.clone().text());
      const { prompt } = await response.json() as { prompt: { text: string } };
      assert.equal(timingBlock(prompt.text), baziTiming, followup);
      assert.equal(ziweiTimingBlock(prompt.text), ziweiTiming, followup);
    }
  }

  const standalone = await calculate('bazi', { currentTime, question, birth, gender: 'male' });
  const { prompt } = await reprompt({ method: 'bazi', result: standalone, question });
  assert.match(timingBlock(standalone.prompt.text)!, /\(2026-2028\)/u);
  assert.equal(timingBlock(prompt.text), timingBlock(standalone.prompt.text));
  const explicit = await calculate('bazi', { currentTime, referenceTime: nextYear, question, birth, gender: 'male' });
  assert.match(timingBlock(explicit.prompt.text)!, /\(2027-2029\)/u);
});

test('Minglu verifies the complete saved BaZi timing paragraph and allows a new timing question', async () => {
  const result = await calculate('minglu', { ...mingluInput, question: '2029年事业如何？' });
  const original = timingBlock(result.data.sections[0].markdown)!;
  assert.match(original, /指定年份（2029）/u);
  const followup = { method: 'minglu', question: '2032年事业如何？', currentTime };
  const good = await reprompt({ ...followup, result });
  assert.match(timingBlock(good.prompt.text)!, /指定年份（2032）/u);
  const token = await packRepromptToken(result, 64 * 1024);
  assert.match(token, /^mingyu:v2:d2:/u);
  assert.equal(timingBlock((await reprompt({ question: followup.question, currentTime, repromptToken: token })).prompt.text),
    timingBlock(good.prompt.text));

  for (const rewritten of [`${baziHeading}任意改写的应期结论。`, original.replace('喜忌：', '重新裁定：'),
    timingBlock(good.prompt.text)!]) {
    const forged = structuredClone(result);
    forged.data.sections[0].markdown = forged.data.sections[0].markdown.replace(original, rewritten);
    forged.data.markdown = forged.data.markdown.replace(original, rewritten);
    await assert.rejects(reprompt({ ...followup, result: forged }), tampered);
  }
});

test('Qimen lifetime resolves tomorrow in Los Angeles across the local New Year on calculation and replay', async () => {
  const method = 'qimen-lifetime';
  const currentTime = '2026-01-01T02:00:00Z';
  const tomorrow = '明天运势';
  const explicit = '2026年1月1日运势';
  const input = { birth: { year: 1990, month: 6, day: 15, hour: 14, minute: 30, second: 0,
    timeZoneId: 'America/Los_Angeles' }, gender: 'male', currentTime };
  const annual = (text: string) => text.match(/【阶段运限与流年落宫（压平精要）】\n[^\n]+\n流年：([^\n]+)/u)?.[1];
  const expected = await calculate(method, { ...input, question: explicit });
  const expectedYears = annual(expected.prompt.text)!;
  assert.match(expectedYears, /^2026年立春前（乙巳）.+2026-01-01T08:00:00\.000Z 至 2026-01-02T08:00:00\.000Z.+｜2027丁未/u);
  const result = await calculate(method, { ...input, question: tomorrow });
  assert.equal(annual(result.prompt.text), expectedYears);
  const repromptToken = await packRepromptToken(result);
  assert.match(repromptToken, /^mingyu:v2:d1:/u);
  for (const archive of [{ method, result }, { repromptToken }]) {
    for (const question of [tomorrow, explicit]) {
      const replay = await reprompt({ ...archive, question, currentTime });
      assert.equal(annual(replay.prompt.text), expectedYears);
    }
  }
});

test('BaZi and Minglu anchor age questions to the Los Angeles civil birth year', async () => {
  const question = '39岁那年事业如何？';
  const localBirth = { ...birth, month: 12, day: 31, timezone: undefined, timeZoneId: 'America/Los_Angeles',
    clock: { ...birth.clock, hour: 14, minute: 30 } };
  const input = { birth: localBirth, gender: 'male', currentTime };
  const bazi = await calculate('bazi', { ...input, question });
  assert.match(bazi.data.chart!.basis.localDateTime, /^1990-12-31T14:30:00/u);
  assert.equal(getCivilDateTimeAtFixedOffset(new Date(bazi.data.chart!.basis.utcTimestamp)).year, 1991);
  assert.match(timingBlock(bazi.prompt.text)!, /指定年龄换算流年（2029）/u);
  const minglu = await calculate('minglu', { ...input, question, prompt: { detailMode: 'full' } });
  assert.equal(timingBlock(minglu.prompt.text), timingBlock(bazi.prompt.text));
});

test('true-node periods match unculled bisection across multiple reversals in a grid cell', async () => {
  const natal = await calculateAstrolabeIndependentData({ birth: astroBirth });
  for (const [date, stations] of [
    ['1904-03-19', []],
    ['2082-02-26', ['2082-02-26T02:27:06.000Z']],
  ] as const) {
    const start = `${date}T00:00:00Z`;
    const period: Period = { start, end: new Date(Date.parse(start) + 86_400_000).toISOString(), pageDays: 1,
      bodies: ['true_node', 'saturn'], kinds: ['station', 'sign_ingress', 'house_ingress', 'transit_aspect', 'sky_aspect'] };
    // A caller-provided sampler bypasses the culling and secant shortcuts.
    const unculled = scanAstrolabePeriod(period, astroBirth, natal, { ...createAstrolabePeriodCache() });
    assert.deepEqual(unculled.events.filter((event) => event.kind === 'station' && event.moving === 'true_node')
      .map((event) => event.utcDateTime), stations, date);
    assert.deepEqual(scanAstrolabePeriod(period, astroBirth, natal, createAstrolabePeriodCache()), unculled, date);
  }
});

function promptRequest(body: unknown) {
  return new Request('https://local/api/prompt', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

const mingluEnv = { ENABLED_METHODS: 'minglu', ASSETS: { async fetch(request: Request) {
  const name = new URL(request.url).pathname.split('/').at(-1)?.replace(/\.json$/, '') as StaticDatasetName;
  return Response.json(await localStaticDataset(name));
} } };
