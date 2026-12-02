import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { canReplayChinaHistoricalDst, compatFlagVariants, matchesChinaHistoricalDstOffset, verifyWithCompatPlan } from '../src/reprompt/compat-runner';
import { astrolabeIndependent, calculateAstrolabeIndependentData } from '../src/systems/astrolabe';
import { calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';
import { calculateDavisonChart } from '../src/systems/astrology/advanced';
import { calculateBaziIndependentData } from '../src/systems/bazi';
import { calculateHistoricalHoraryData, calculateHoraryData } from '../src/systems/horary';
import { julianDayToUtcIso } from '../src/systems/human-design';
import { jdToUtcIso } from '../src/systems/astronomy/ephemeris';
import { depthGlossary } from '../src/systems/minglu';
import { calculateVedicData } from '../src/systems/vedic';

const currentTime = '2026-06-15T04:00:00Z';
const question = '请分析本命及今年岁运';
const followup = '请复核资料并看明年事业';
const location = { latitude: 39.9, longitude: 116.4 };
const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, ...location };
const baziBirth = {
  year: birth.year, month: birth.month, day: birth.day, timezone: birth.timezone,
  clock: { kind: 'exact' as const, hour: birth.hour, minute: birth.minute, second: birth.second },
};
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

test('兼容计划当前命中时不枚举候选，失败时按声明顺序短路', async () => {
  const current = { version: 'current' };
  const visited: string[] = [];
  function* plan() {
    visited.push('plan');
    yield 'old-a';
    yield 'old-b';
    assert.fail('命中后不能继续枚举候选');
  }
  const replay = async (version: string) => {
    visited.push(version);
    return version === 'old-b' ? { version } : undefined;
  };
  assert.equal(verifyWithCompatPlan(current, true, plan, replay), current);
  assert.deepEqual(visited, []);
  assert.deepEqual(await verifyWithCompatPlan(current, false, plan, replay), { version: 'old-b' });
  assert.deepEqual(visited, ['plan', 'old-a', 'old-b']);
  assert.equal(await verifyWithCompatPlan(current, false, () => [], replay), undefined);
});

test('布尔候选顺序及中国历史夏令时提示统一', () => {
  assert.deepEqual([...compatFlagVariants([['outer', true], ['disabled', false], ['inner', true]])], [
    {}, { inner: true }, { outer: true }, { outer: true, inner: true },
  ]);
  assert.equal(canReplayChinaHistoricalDst(undefined, 'PRC'), true);
  assert.equal(canReplayChinaHistoricalDst('Asia/Tokyo', 'Asia/Urumqi'), false);
  assert.equal(matchesChinaHistoricalDstOffset('Asia/Harbin', 8, 9), true);
  assert.equal(matchesChinaHistoricalDstOffset('Asia/Shanghai', 9, 8), false);
});

test('星盘和范围的具名选项保留历史位置参数及默认值', async () => {
  const dstBirth = { ...birth, timezone: undefined, timeZoneId: 'PRC', useTrueSolarTime: true };
  const flow = { reference: { kind: 'instant' as const, at: currentTime }, techniques: ['profection' as const] };
  const input = { birth: dstBirth, flow, question, currentTime };
  const compat = { legacyTiming: true, legacyAsiaShanghaiDst: true };
  const natal = await calculateAstrolabeIndependentData(input, undefined, undefined, compat);
  assert.equal(natal.basis.timezone, 9);
  assert.deepEqual(natal, await calculateAstrolabeIndependentData(input, undefined, undefined, false, false, false, true, false, true));
  const standalone = await astrolabeIndependent(input, undefined, compat);
  const publicDefault = await astrolabeIndependent(input);
  assert.notDeepEqual(standalone.data.flow, publicDefault.data.flow);
  assert.deepEqual(await astrolabeIndependent(input, undefined, { legacyAsiaShanghaiDst: true }),
    await astrolabeIndependent(input, undefined, undefined, true));

  const rangeInput = { ...input, range: { start: '1990-05-15T05:30:00Z', end: '1990-05-15T05:30:01Z' } };
  const range = await calculateAstrolabeRangeData(rangeInput, undefined, compat);
  assert.deepEqual(range, await calculateAstrolabeRangeData(rangeInput, undefined, false, false, false, true, true));
  const result = await calculate('astrolabe-range', rangeInput);
  assert.match((await reprompt({ method: result.method, result: { ...result, data: range }, question: followup })).prompt.text, /明年事业/);
});

test('关系盘、八字、印占和卜卦的历史位置参数与具名选项等价', async () => {
  const first = { julianDay: 2448026.5, ...location };
  const second = { julianDay: 2449070.5, latitude: 31.2, longitude: 121.5 };
  assert.deepEqual(calculateDavisonChart(first, second, 'whole_sign', undefined, undefined, true, true),
    calculateDavisonChart(first, second, 'whole_sign', undefined, undefined, { legacyHouses: true, unsnappedWholeSign: true }));
  const bazi = { birth: baziBirth, gender: 'male' as const };
  assert.deepEqual(await calculateBaziIndependentData(bazi, undefined, true, currentTime),
    await calculateBaziIndependentData(bazi, undefined, { legacyEarthRule: true }, currentTime));
  const vedic = { birth, referenceTime: currentTime };
  assert.deepEqual(await calculateVedicData(vedic, undefined, true, false, undefined),
    await calculateVedicData(vedic, undefined, { legacyDepth: true }));
  assert.deepEqual(await calculateVedicData(vedic, undefined, false, false, true),
    await calculateVedicData(vedic, undefined, { legacyClassical: true }));
  const horary = { divinationTime: currentTime, horary: { ...location, quesitedHouse: 7, houseSystem: 'whole_sign' as const } };
  assert.deepEqual(calculateHoraryData(horary, true), calculateHoraryData(horary, { legacyClassical: true }));
});

test('新版四个引擎追问不加载兼容模块，历史快照按需加载且拒绝篡改', async (t) => {
  const imports: string[] = [];
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (/^\.\/(astrolabe|minglu|vedic|horary)-compat$/.test(specifier)) imports.push(specifier);
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());

  const astro = await calculate('astrolabe', { birth, currentTime, question, flow: {
    reference: { kind: 'instant', at: currentTime }, techniques: ['profection', 'zodiacal-releasing', 'astrocartography'],
  } });
  const minglu = await calculate('minglu', {
    birth: baziBirth, location, currentTime, referenceTime: currentTime, gender: 'male', include: { all: true }, question,
  });
  const vedic = await calculate('vedic', { birth, referenceTime: currentTime, currentTime, question });
  const horary = await calculate('horary', { divinationTime: currentTime, horary: { ...location, quesitedHouse: 7 }, question });
  for (const result of [astro, minglu, vedic, horary]) {
    const next = await reprompt({ method: result.method, result, question: followup,
      ...(result.method === 'minglu' ? { prompt: { detailMode: 'full', topic: 'career' } } : {}) });
    assert.match(next.prompt.text, /明年事业/);
  }
  assert.deepEqual(imports, []);

  const oldAstro = await calculateAstrolabeIndependentData(astro.data.input, undefined, undefined, { legacyFlow: true });
  assert.equal(oldAstro.flow?.zodiacalReleasing?.status, 'calculated');
  assert.match((await reprompt({ method: 'astrolabe', result: { ...astro, data: oldAstro }, question: followup })).prompt.text, /黄道释放/);
  const badAstro = structuredClone(oldAstro);
  badAstro.houses[0]!.longitude += 0.01;
  await assert.rejects(() => reprompt({ method: 'astrolabe', result: { ...astro, data: badAstro }, question: followup }), tampered);

  const advanced = new Set<string>(Object.values(depthGlossary).map(({ term }) => term));
  const oldMinglu = structuredClone(minglu);
  oldMinglu.data.matchedGlossary = minglu.data.matchedGlossary.filter(({ term }) => !advanced.has(term));
  assert.ok(oldMinglu.data.matchedGlossary.length < minglu.data.matchedGlossary.length);
  assert.match((await reprompt({ method: 'minglu', result: oldMinglu, question: followup })).prompt.text, /命录综合资料/);
  oldMinglu.data.crossSynthesis.dimensions[0]!.title = '伪造维度';
  await assert.rejects(() => reprompt({ method: 'minglu', result: oldMinglu, question: followup }), tampered);

  const oldVedic = await calculateVedicData(vedic.data.input, currentTime, { legacyClassical: true });
  assert.notEqual(oldVedic.shadbala.shadbalaVersion, vedic.data.shadbala.shadbalaVersion);
  assert.match((await reprompt({ method: 'vedic', result: { ...vedic, data: oldVedic }, question: followup })).prompt.text, /明年事业/);
  oldVedic.grahas.moon.signDeg += 0.01;
  await assert.rejects(() => reprompt({ method: 'vedic', result: { ...vedic, data: oldVedic }, question: followup }), tampered);

  const oldHorary = calculateHoraryData(horary.data.input, true);
  assert.match((await reprompt({ method: 'horary', result: { ...horary, data: oldHorary }, question: followup })).prompt.text, /明年事业/);
  oldHorary.planets.moon.lon += 0.01;
  await assert.rejects(() => reprompt({ method: 'horary', result: { ...horary, data: oldHorary }, question: followup }), tampered);
  assert.deepEqual(new Set(imports), new Set(['./astrolabe-compat', './minglu-compat', './vedic-compat', './horary-compat']));
});

test('卜卦保留同步历史入口和原始月亮出离相位渲染', async () => {
  const input = {
    divinationTime: '2022-01-15T00:13:22Z',
    horary: { latitude: -85, longitude: -175, quesitedHouse: 7, houseSystem: 'regiomontanus' as const },
  };
  const current = await calculate('horary', { ...input, question });
  const archived = calculateHistoricalHoraryData(input);
  assert.equal(archived.moonFlow.lastAspect?.orbDeg, 8.74);
  const result = { ...current, data: archived };
  assert.match((await reprompt({ method: 'horary', result, question: followup })).prompt.text, /容许度 8\.74°/);
  archived.moonFlow.lastAspect!.orbDeg = 8.73;
  await assert.rejects(() => reprompt({ method: 'horary', result, question: followup }), tampered);
});

test('人类图保留午夜毫秒截顶及历史历法输出', () => {
  const beforeMidnight = 2461218.5 - 2 ** -31;
  assert.match(julianDayToUtcIso(beforeMidnight), /T23:59:59\.999Z$/);
  assert.match(jdToUtcIso(beforeMidnight), /T00:00:00\.000Z$/);
  assert.notEqual(julianDayToUtcIso(2299160), jdToUtcIso(2299160));
});
