import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, inputSchemas, reprompt } from '../../src/core';
import { lunar2057Warning } from '../../src/systems/birth-time';
import { STAR_BRIGHTNESS, STAR_BRIGHTNESS_METADATA } from '../../src/systems/ziwei/constants';
import { renderZiweiPrompt } from '../../src/systems/ziwei/prompt';
import { getStarBrightness } from '../../src/systems/ziwei/stars';
import worker from '../../src/worker';

const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
const input = { question: '事业如何？', birth, gender: 'female', referenceTime: '2025-01-01T00:00:00Z', prompt: { scope: 'yearly', topic: 'career-wealth', schools: ['sanhe', 'sihua'] } } as const;


test('六种运限、各主题和流派进入提示词', async () => {
  const layers = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
  for (const scope of layers) {
    const result = await calculate('ziwei', { ...input, prompt: { ...input.prompt, scope } });
    assert.equal(result.data.reference.layers[scope].palaceNames.length, 12);
    assert.match(result.prompt.text, /事业财运/); assert.match(result.prompt.text, /三合/); assert.match(result.prompt.text, /四化/);
  }
  const health = await calculate('ziwei', { ...input, prompt: { scope: 'origin', topic: 'health', schools: ['feixing'] } });
  assert.match(health.prompt.text, /疾厄宫/); assert.match(health.prompt.text, /医学诊断/); assert.doesNotMatch(health.prompt.text, /【运限】/);
  assert.match(health.prompt.text, /【本命宫干四化】/);
  for (const palace of health.data.natal.palaces) for (const item of palace.flyingTransformations) assert.ok(health.prompt.text.includes(`化${item.mutagen}${item.star}→${item.targetName}${item.targetBranch}宫`));
  const topics = inputSchemas['ziwei'].shape.prompt.unwrap().shape.topic.unwrap().options;
  for (const topic of topics) {
    const result = await calculate('ziwei', { ...input, prompt: { scope: 'origin', topic } });
    if (topic !== 'life') assert.match(result.prompt.text, /【主题】/);
    else assert.doesNotMatch(result.prompt.text, /【主题】/);
    assert.doesNotMatch(result.prompt.text, /undefined/);
  }
});

test('农历闰月、真太阳时、夏令时和非法出生资料明确处理', async () => {
  const lunar = await calculate('ziwei', { question: '问题', gender: 'female', birth: { ...birth, calendar: 'lunar', month: 4, day: 21 } });
  const solar = await calculate('ziwei', { question: '问题', gender: 'female', birth });
  assert.deepEqual(lunar.data.natal, solar.data.natal);
  const leap = await calculate('ziwei', { question: '问题', gender: 'female', birth: { ...birth, year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true } });
  assert.equal(leap.data.natal.solarDate, '2023-03-22'); assert.match(leap.data.natal.lunarDate, /闰二月/);
  const corrected = await calculate('ziwei', { question: '问题', gender: 'female', birth: { ...birth, timeStandard: 'true-solar', longitude: 87.6 } });
  assert.ok(corrected.data.basis.trueSolarCorrection); assert.notEqual(corrected.data.basis.correctedLocalDateTime, corrected.data.basis.localDateTime);
  const dstBirth = { year: 1990, month: 1, day: 15, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timeZoneId: 'America/New_York' };
  const dst = await calculate('ziwei', { question: '问题', gender: 'female', birth: dstBirth, referenceTime: '2025-07-15T16:00:00Z' });
  assert.equal(dst.data.basis.timezone, -5); assert.equal(dst.data.reference.timezone, -4); assert.equal(dst.data.reference.localDateTime, '2025-07-15T12:00:00');
  for (const invalid of [
    { ...input, birth: { ...birth, day: 32 } }, { ...input, prompt: { candidateIndex: 0 } },
    { ...input, birth: { ...birth, longitude: 100 } }, { ...input, birth: { ...birth, timeStandard: 'true-solar' } },
    { ...input, referenceTime: undefined, prompt: { scope: 'yearly' } }, { ...input, referenceTime: '1989-01-01T00:00:00Z' },
    { ...input, referenceTime: '2501-01-01T00:00:00Z' },
    { ...input, rules: { ageDivide: 'invalid' } },
  ]) await assert.rejects(() => calculate('ziwei', invalid));
});

test('隐式流日周月预设按出生地民用日期锚定，并保留显式锚点', async () => {
  const referenceTime = '2025-02-01T02:00:00Z';
  for (const zone of [{ timezone: -5 }, { timezone: undefined, timeZoneId: 'America/New_York' }]) {
    const source = { ...input, birth: { ...birth, ...zone }, referenceTime };
    const [week, month, explicit, current] = await Promise.all([
      calculate('ziwei', { ...source, dailyRange: { preset: 'week' } }),
      calculate('ziwei', { ...source, dailyRange: { preset: 'month' } }),
      calculate('ziwei', { ...source, dailyRange: { preset: 'week', anchorDate: '2025-02-01' } }),
      calculate('ziwei', { ...source, referenceTime: undefined, prompt: undefined, currentTime: referenceTime, dailyRange: { preset: 'week' } }),
    ]);
    assert.equal(week.data.dailyRange.anchorDate, '2025-01-31');
    assert.equal(week.data.dailyRange.startDate, '2025-01-31');
    assert.equal(week.data.dailyRange.endDate, '2025-02-06');
    assert.equal(week.data.dailySamples[0].timestamp, Date.parse('2025-01-31T17:00:00Z'));
    assert.equal(month.data.dailyRange.anchorDate, '2025-01-31');
    assert.equal(month.data.dailyRange.startDate, '2025-01-01');
    assert.equal(month.data.dailyRange.endDate, '2025-01-31');
    assert.equal(explicit.data.dailyRange.startDate, '2025-02-01');
    assert.deepEqual(current.data.dailyRange, week.data.dailyRange);
  }
  const summer = await calculate('ziwei', {
    ...input, birth: { ...birth, month: 1, timezone: undefined, timeZoneId: 'America/New_York' },
    referenceTime: '2025-07-01T04:30:00Z', dailyRange: { preset: 'week' },
  });
  assert.equal(summer.data.basis.timezone, -5);
  assert.equal(summer.data.dailyRange.startDate, '2025-07-01');
});

test('历表差异提示按晚子实际安星日判定', async () => {
  const source = { ...input, referenceTime: '2057-09-27T23:00:00+08:00', includeTimeline: true };
  const [forward, current, midnight, natal] = await Promise.all([
    calculate('ziwei', { ...source, rules: { dayDivide: 'forward' } }),
    calculate('ziwei', { ...source, rules: { dayDivide: 'current' } }),
    calculate('ziwei', { ...source, referenceTime: '2057-09-28T00:00:00+08:00' }),
    calculate('ziwei', { ...source, birth: { ...birth, year: 2057, month: 9, day: 27, clock: { ...birth.clock, hour: 23, minute: 0 } } }),
  ]);
  assert.equal(forward.data.reference.localDateTime, '2057-09-27T23:00:00');
  assert.equal(forward.data.reference.lunarDateWarning, lunar2057Warning);
  assert.ok(forward.data.limitations.includes(lunar2057Warning));
  assert.equal(current.data.reference.lunarDateWarning, undefined);
  assert.deepEqual(forward.data.reference.layers, midnight.data.reference.layers);
  assert.deepEqual(forward.data.reference.monthlyTimeline, midnight.data.reference.monthlyTimeline);
  assert.equal(natal.data.basis.effectiveDate, '2057-09-28');
  assert.ok(natal.data.limitations.includes(lunar2057Warning));
});

test('本命与运限保留晚子原始索引，以子时有效索引排盘', async () => {
  for (const dayDivide of ['forward', 'current'] as const) {
    const result = await calculate('ziwei', {
      question: '晚子时', gender: 'male',
      birth: { year: 2024, month: 2, day: 9, clock: { kind: 'exact', hour: 23, minute: 0, second: 0 }, timezone: 8 },
      referenceTime: '2024-02-09T23:30:00+08:00', rules: { dayDivide },
    });
    const { basis, natal, reference } = result.data;
    assert.equal(basis.timeIndex, 12);
    assert.equal(basis.effectiveTimeIndex, 0);
    assert.equal(natal.time, '晚子时');
    assert.equal(natal.timeRange, '23:00~00:00');
    assert.equal(natal.solarDate, dayDivide === 'forward' ? '2024-02-10' : '2024-02-09');
    assert.equal(reference.timeIndex, 12);
    assert.equal(reference.calculationIndex, 0);
    assert.equal(reference.lunarDate, natal.lunarDate);
  }
});

test('不同算法请求交错后结果稳定，保存追问核对盘面及输入', async () => {
  const first = await calculate('ziwei', input);
  await calculate('ziwei', { ...input, rules: { algorithm: 'zhongzhou', yearDivide: 'exact', horoscopeDivide: 'exact', dayDivide: 'current', fixLeap: false } });
  const repeated = await calculate('ziwei', input); assert.deepEqual(first.data, repeated.data);
  const saved = JSON.parse(JSON.stringify(first));
  const next = await reprompt({ method: 'ziwei', result: saved, question: '追问' });
  assert.match(next.prompt.text, /事业财运/); assert.match(next.prompt.text, /【运限】/);
  const changed = structuredClone(saved); changed.data.natal.palaces[0].majorStars[0].name = '伪造';
  await assert.rejects(() => reprompt({ method: 'ziwei', result: changed, question: '追问' }), /不一致/);
  const alteredFlight = structuredClone(saved); alteredFlight.data.natal.palaces[0].flyingTransformations[0].targetIndex = 99;
  await assert.rejects(() => reprompt({ method: 'ziwei', result: alteredFlight, question: '追问' }), /不一致/);
});

test('HTTP 与 MCP 使用独立紫微并复用结果', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'ziwei' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const response = await send('/api/calculate', { method: 'ziwei', input }); assert.equal(response.status, 200);
  const saved = await response.json();
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ziwei', arguments: input } });
  assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
  assert.equal((await send('/api/prompt', { method: 'ziwei', result: saved, question: '追问' })).status, 200);
});

test('紫微运限支持逐宫飞化结构与全年十二流月时间线', async () => {
  const result = await calculate('ziwei', { ...input, includeTimeline: true });
  assert.equal(result.data.reference.layers.yearly.palaceFlying.length, 12);
  for (const item of result.data.reference.layers.yearly.palaceFlying) {
    assert.equal(item.transformations.length, 4);
  }
  assert.ok(result.data.reference.monthlyTimeline);
  assert.equal(result.data.reference.monthlyTimeline.length, 12);
  assert.match(result.prompt.text, /【流年十二流月时间线】/);
  assert.ok(result.data.reference.yearlyTimeline);
  assert.equal(result.data.reference.yearlyTimeline.length, 10);
  assert.match(result.prompt.text, /【当前大限十年流年时间线】/);
});

test('回归：太阴酉旺与太阳戌陷庙旺表修正、辅星亮度与来因宫呈现、高龄当前大限及童限标识', async () => {
  // P0 #3：太阴酉宫（index 7）为旺，太阳戌宫（index 8）为陷，且校勘元数据与引擎一致
  assert.equal(STAR_BRIGHTNESS.太阴[7], '旺');
  assert.equal(getStarBrightness('太阴', 7), '旺');
  assert.equal(STAR_BRIGHTNESS.太阳[8], '陷');
  assert.equal(getStarBrightness('太阳', 8), '陷');
  const taiyinCmp = STAR_BRIGHTNESS_METADATA.comparisons.find((c) => c.star === '太阴' && c.branch === '酉');
  const taiyangXuCmp = STAR_BRIGHTNESS_METADATA.comparisons.find((c) => c.star === '太阳' && c.branch === '戌');
  assert.equal(taiyinCmp?.engine, '旺');
  assert.equal(taiyangXuCmp?.engine, '陷');

  // P2 #22：【本命十二宫】展示辅星庙旺亮度与来因宫标记
  const natalResult = await calculate('ziwei', {
    question: '看看本命结构',
    birth,
    gender: 'female',
    prompt: { scope: 'origin' },
  });
  assert.match(natalResult.prompt.text, /来因宫/);
  assert.match(natalResult.prompt.text, /辅星[^\n]*(文昌|文曲|火星|铃星|擎羊|陀罗)(庙|旺|得|利|平|不得|陷)/);

  // P2 #22：高龄（虚岁 >= 82）压平大限仍包含当前大限标记（·当前）
  const elderResult = await calculate('ziwei', {
    question: '今年运势如何？',
    birth: { year: 1938, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'female',
    referenceTime: '2025-06-01T00:00:00Z',
  });
  assert.match(elderResult.prompt.text, /大限：[^\n]*·当前/);

  // P2 #23：童限阶段三代四化叠宫与飞化提示均标注“童限”而非“大限”
  const childResult = await calculate('ziwei', {
    question: '看看童限与流年',
    birth: { year: 2024, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'female',
    referenceTime: '2025-06-01T00:00:00Z',
    prompt: { scope: 'full', schools: ['feixing'] },
  });
  assert.equal(childResult.data.reference.decadalPeriod.kind, 'childhood');
  assert.match(childResult.prompt.text, /【童限宫名对应的本命宫干飞化】/);
  if (childResult.prompt.text.includes('三代四化叠宫引动')) {
    assert.match(childResult.prompt.text, /【三代四化叠宫引动（本命×童限×流年）】/);
  }

  // P2 #22：中性无性别盘（decadal.range 为 [0, 0]）不崩溃、不输出大限0–0岁且不调用运限解析
  const neutralData = structuredClone(natalResult.data);
  (neutralData.input as { gender: string }).gender = 'neutral';
  for (const p of neutralData.natal.palaces) {
    p.decadal.range = [0, 0];
  }
  const neutralPrompt = await renderZiweiPrompt(neutralData, '看看本命结构', {
    resolveCompactReference: async () => {
      throw new Error('中性盘不应触发运限解析');
    },
    formatRequestedFlowMonths: async () => '',
  }, { scope: 'origin' });
  assert.doesNotMatch(neutralPrompt.text, /大限0–0岁/);
  assert.doesNotMatch(neutralPrompt.text, /【运限动态与流年四化（压平精要）】/);
});
