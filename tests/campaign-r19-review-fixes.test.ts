import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { calculateHistoricalHoraryData } from '../src/systems/horary';
import { calculateHumanDesignContract } from '../src/systems/human-design';

test('R19-1: 卜卦盘对同一瞬间的 Z、+00:00、+08:00、-05:00 等价时间戳给出完全一致的行星时主与合根性', async () => {
  const question = '等价时间戳合根性校验';
  const instants = [
    '2026-06-15T04:00:00Z',
    '2026-06-15T04:00:00+00:00',
    '2026-06-15T12:00:00+08:00',
    '2026-06-14T23:00:00-05:00',
  ];
  const results = await Promise.all(
    instants.map((divinationTime) => calculate('horary', { divinationTime, question })),
  );
  const first = results[0]!.data as {
    planetaryHour: { dayRuler: string; ruler: string } | null;
    radicality: { reasonZh: string; isRadical: boolean };
  };
  assert.equal(first.planetaryHour?.dayRuler, 'moon');
  assert.equal(first.planetaryHour?.ruler, 'venus');
  for (const res of results.slice(1)) {
    const data = res.data as typeof first;
    assert.deepEqual(data.planetaryHour, first.planetaryHour);
    assert.equal(data.radicality.isRadical, first.radicality.isRadical);
    assert.equal(data.radicality.reasonZh, first.radicality.reasonZh);
  }
});

test('R19-2: 历史全整宫制卜卦快照按原始精度复核征象星对分相（177.742°），篡改至 177.741° 仍被拒绝', async () => {
  const input = {
    divinationTime: '2022-09-15T08:13:22Z',
    question: '历史整宫制复核',
    horary: { latitude: 35, longitude: 57, quesitedHouse: 7, houseSystem: 'whole_sign' as const },
  };
  const current = await calculate('horary', input);
  const historical = calculateHistoricalHoraryData({
    divinationTime: input.divinationTime,
    horary: input.horary,
  });
  const opp = Object.values(historical.significatorAspects).find((a) => a && a.aspect === 'opposition');
  assert.ok(opp, '应命中对分征象星相位');
  assert.equal(opp.separation, 177.742);

  const follow = await reprompt({
    method: 'horary',
    result: { ...current, data: historical },
    question: '追问征象星相位',
  });
  assert.match(follow.prompt.text, /追问征象星相位/);

  const tampered = structuredClone(historical);
  const tamperedKey = (['querentToQuesited', 'moonToQuesited', 'moonToQuerent'] as const).find(
    (k) => tampered.significatorAspects[k]?.aspect === 'opposition',
  )!;
  tampered.significatorAspects[tamperedKey]!.separation = 177.741;
  await assert.rejects(
    () => reprompt({ method: 'horary', result: { ...current, data: tampered }, question: '篡改分离角' }),
    (err: unknown) => err instanceof Error && (('code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED') || /不一致/.test(err.message)),
  );
});

test('R19-3: 历史卜卦追问渲染已验证的历史月亮事件与容许度，不混用新版扫描误差且不凭空输出成相 UTC', async () => {
  const input = {
    divinationTime: '2022-01-15T00:13:22Z',
    question: '高纬极地历史卜卦复核',
    horary: { latitude: -85, longitude: -175, quesitedHouse: 7, houseSystem: 'regiomontanus' as const },
  };
  const current = await calculate('horary', input);
  const currentLastOrb = (current.data as { moonFlow: { lastAspect: { orbDeg: number } | null } }).moonFlow.lastAspect?.orbDeg;
  const historical = calculateHistoricalHoraryData({
    divinationTime: input.divinationTime,
    horary: input.horary,
  });
  assert.ok(historical.moonFlow.lastAspect);
  assert.equal(historical.moonFlow.lastAspect.orbDeg, 8.74);
  assert.notEqual(currentLastOrb, historical.moonFlow.lastAspect.orbDeg);

  const follow = await reprompt({
    method: 'horary',
    result: { ...current, data: historical },
    question: '追问月亮出离相位',
  });
  assert.match(follow.prompt.text, /容许度 8\.74°/);
  assert.equal(follow.prompt.text.includes('起盘距正相'), false);
  assert.equal(follow.prompt.text.includes('成相 UTC'), false);
});

test('R19-4: 人类图出生前参考时点的旧版未裁剪太阳回归快照通过追问校验，且提示词延续已验证的回归结果', async () => {
  const birth = {
    name: '千禧案例',
    year: 2000,
    month: 5,
    day: 15,
    hour: 12,
    minute: 0,
    second: 0,
    latitude: 39.9042,
    longitude: 116.4074,
    timezone: 8,
  };
  const referenceTime = '2000-01-15T00:00:00Z';
  const question = '查看早期流年参考';
  const current = await calculate('human-design', { birth, referenceTime, question });
  assert.equal((current.data as { lifeReturns: { solarReturn: { status: string } } }).lifeReturns.solarReturn.status, 'before_birth');

  const unclipped = await calculateHumanDesignContract(
    { birth, referenceTime },
    referenceTime,
    'unclipped',
  );
  assert.equal(unclipped.lifeReturns.solarReturn.status, undefined);
  assert.equal(unclipped.lifeReturns.solarReturn.personalityReturn.status, 'ok');
  assert.equal(unclipped.lifeReturns.solarReturn.year, 2000);

  const follow = await reprompt({
    method: 'human-design',
    result: { ...current, data: unclipped },
    question: '继续分析当年太阳回归',
  });
  assert.match(follow.prompt.text, /2000 年太阳回归/);
  assert.equal(follow.prompt.text.includes('尚无个人太阳回归'), false);

  const tampered = structuredClone(unclipped);
  tampered.lifeReturns.solarReturn.year = 2001;
  await assert.rejects(
    () => reprompt({ method: 'human-design', result: { ...current, data: tampered }, question: '篡改回归年份' }),
    (err: unknown) => err instanceof Error && (('code' in err && err.code === 'REPROMPT_SNAPSHOT_TAMPERED') || /不一致/.test(err.message)),
  );
});
