import assert from 'node:assert/strict';
import test from 'node:test';
import { julianDay } from 'caelus';
import { calculate, reprompt } from '../src/core';
import worker from '../src/worker';
import { inputSchemas } from '../src/schemas';
import { findExactLongitudePasses } from '../src/systems/human-design/cycles';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import { toV2BirthPayload } from '../src/v2-ui/case-birth';
import { validateHumanDesignConstants, type HdBodyKey } from '../src/systems/human-design/constants';
import {
  analyzeBodyGraphFromActivations,
  longitudeToGateSubstructure,
  signedAngleDiff,
  solveDesignJulianDay,
} from '../src/systems/human-design';

function makeDummyActivations(
  overrides: Partial<Record<HdBodyKey, { gate: number; line: number; tone?: number }>>,
) {
  const order: HdBodyKey[] = [
    'sun', 'earth', 'north_node', 'south_node', 'moon',
    'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
  ];
  return order.map((body) => {
    const o = overrides[body] ?? { gate: 41, line: 1, tone: 2 };
    return {
      body,
      gate: o.gate,
      line: o.line,
      color: 1,
      tone: o.tone ?? 2,
      base: 1,
    };
  });
}

test('人类图：64 闸门与 36 通道常量完整性及 Rave Mandala 302° / 0° 跨边界映射', () => {
  assert.doesNotThrow(() => validateHumanDesignConstants());

  const g41 = longitudeToGateSubstructure(302.0);
  assert.equal(g41.gate, 41);
  assert.equal(g41.line, 1);

  const g60 = longitudeToGateSubstructure(301.999);
  assert.equal(g60.gate, 60);
  assert.equal(g60.line, 6);

  const g25Before0 = longitudeToGateSubstructure(359.9);
  const g25After0 = longitudeToGateSubstructure(0.1);
  assert.equal(g25Before0.gate, 25);
  assert.equal(g25After0.gate, 25);
  assert.equal(signedAngleDiff(0.5, 359.5), 1.0);
  assert.equal(signedAngleDiff(359.5, 0.5), -1.0);

  // 极端近日点（1 月初）与远日点（7 月初）-88° 回溯天数差异校验
  const janRoot = solveDesignJulianDay(julianDay(2020, 1, 5, 12, 0, 0), 284.5);
  const julRoot = solveDesignJulianDay(julianDay(2020, 7, 5, 12, 0, 0), 103.8);
  assert.ok(Math.abs(janRoot.errorDeg) < 1e-7);
  assert.ok(Math.abs(julRoot.errorDeg) < 1e-7);
});

test('人类图：图论连通判定（Reflector / Split Generator !== MG / MG / Ego 权威）', () => {
  // 1. Reflector
  const pRef = makeDummyActivations({ sun: { gate: 1, line: 4 }, earth: { gate: 2, line: 4 }, moon: { gate: 13, line: 2 } });
  const dRef = makeDummyActivations({ sun: { gate: 41, line: 1 }, earth: { gate: 31, line: 1 }, moon: { gate: 5, line: 3 } });
  const resRef = analyzeBodyGraphFromActivations({ personalityActivations: pRef, designActivations: dRef });
  assert.equal(resRef.definedCenters.length, 0);
  assert.equal(resRef.definition.id, 'none');
  assert.equal(resRef.type.id, 'reflector');
  assert.equal(resRef.authority.id, 'lunar');
  assert.equal(resRef.profile.code, '4/1');
  assert.equal(resRef.incarnationCross.angle, 'juxtaposition');

  // 2. 二分人纯 Generator（Sacral 与 Throat 各有定义但不连通，严禁误判为 MG）
  const pSplit = makeDummyActivations({ sun: { gate: 6, line: 3 }, earth: { gate: 59, line: 3 }, moon: { gate: 17, line: 2 } });
  const dSplit = makeDummyActivations({ sun: { gate: 62, line: 5 }, earth: { gate: 61, line: 5 } });
  const resSplit = analyzeBodyGraphFromActivations({ personalityActivations: pSplit, designActivations: dSplit });
  assert.equal(resSplit.definition.id, 'split');
  assert.equal(resSplit.definition.componentCount, 2);
  assert.equal(resSplit.type.id, 'generator');
  assert.equal(resSplit.authority.id, 'emotional');
  assert.equal(resSplit.profile.code, '3/5');

  // 3. Sacral 经由 G 中心间接连 Throat => MG + Sacral 权威
  const pMg = makeDummyActivations({ sun: { gate: 2, line: 1 }, earth: { gate: 14, line: 1 }, moon: { gate: 1, line: 2 } });
  const dMg = makeDummyActivations({ sun: { gate: 8, line: 3 }, earth: { gate: 25, line: 3 } });
  const resMg = analyzeBodyGraphFromActivations({ personalityActivations: pMg, designActivations: dMg });
  assert.equal(resMg.definition.id, 'single');
  assert.equal(resMg.type.id, 'manifestingGenerator');
  assert.equal(resMg.authority.id, 'sacral');

  // 4. Ego Projected vs Ego Manifested
  const pProj = makeDummyActivations({ sun: { gate: 25, line: 6 }, earth: { gate: 51, line: 6 } });
  const dProj = makeDummyActivations({ sun: { gate: 41, line: 2 }, earth: { gate: 31, line: 2 } });
  const resProj = analyzeBodyGraphFromActivations({ personalityActivations: pProj, designActivations: dProj });
  assert.equal(resProj.type.id, 'projector');
  assert.equal(resProj.authority.id, 'egoProjected');

  const pMan = makeDummyActivations({ sun: { gate: 21, line: 5 }, earth: { gate: 45, line: 5 } });
  const resMan = analyzeBodyGraphFromActivations({ personalityActivations: pMan, designActivations: dProj });
  assert.equal(resMan.type.id, 'manifestor');
  assert.equal(resMan.authority.id, 'egoManifested');
});

test('人类图：端到端 1990-05-15 北京排盘、reprompt 防篡改、Worker HTTP 与 MCP', async () => {
  const birth = {
    year: 1990,
    month: 5,
    day: 15,
    hour: 14,
    minute: 30,
    latitude: 39.9042,
    longitude: 116.4074,
    timezone: 8,
    coordinateAccuracy: 'user-provided' as const,
  };
  const result = await calculate('human-design', {
    birth,
    currentTime: '2026-06-15T04:00:00Z',
    question: '我的类型、内在权威与人生角色是什么？',
    prompt: { schools: ['rave', 'phs'] },
  });

  const data = result.data;
  assert.equal(data.basis.natalUtcIso, '1990-05-15T06:30:00.000Z');
  assert.ok(Math.abs(data.basis.sunRootErrorDeg) < 1e-7);
  assert.ok(data.basis.rollbackDays > 89 && data.basis.rollbackDays < 92);
  assert.equal(data.personality.length, 13);
  assert.equal(data.design.length, 13);
  assert.equal(data.personality[0].gate, 23);
  assert.equal(data.personality[1].gate, 43);
  assert.equal(data.personality[1].line, data.personality[0].line);
  assert.match(result.prompt.text, /【人类图机械图谱】/);
  assert.match(result.prompt.text, /【解读流派】/);
  assert.equal(Object.hasOwn(data.input, 'referenceTime'), false);
  assert.deepEqual(Object.keys(data.input).sort(), ['birth', 'prompt']);
  assert.doesNotMatch(result.prompt.text, /Human Design|Wait to Respond|Satisfaction|Appetite|electromagnetic|（\s*）/);

  const saved = JSON.parse(JSON.stringify(result));
  const next = await reprompt({ method: 'human-design', result: saved, question: '适合怎样的工作环境？', currentTime: '2026-06-16T04:00:00Z' });
  assert.match(next.prompt.text, /适合怎样的工作环境？/);
  assert.match(next.prompt.text, /参考时刻：2026-06-15 04:00:00.000/);

  saved.data.personality[0].gate = 41;
  await assert.rejects(() => reprompt({ method: 'human-design', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'human-design' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'human-design', input: { birth, question: '测试' } });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'human-design', arguments: { birth, question: '测试' } } });
  assert.equal(mcp.status, 200);
});

test('人类图：修复 toV2BirthPayload 转换，支持最小生日兼容与双人合图（电磁/伴侣/主导/妥协）', async () => {
  const p1Case = createDefaultPersonalCase({
    name: '甲',
    year: '1990',
    month: '5',
    day: '15',
    timeIndex: 'unknown',
    birthPlace: '',
  });
  const p2Case = createDefaultPersonalCase({
    name: '乙',
    year: '1992',
    month: '8',
    day: '12',
    birthHour: '09',
    birthMinute: '00',
    birthPlace: '上海市 黄浦区',
    latitude: 31.2304,
    longitude: 121.4737,
  });

  const payloadBirth1 = toV2BirthPayload(p1Case, { method: 'human-design' });
  const payloadBirth2 = toV2BirthPayload(p2Case, { method: 'human-design' });
  assert.doesNotThrow(() =>
    inputSchemas['human-design'].parse({
      question: '两人合作与感情契合度？',
      birth: payloadBirth1,
      birth2: payloadBirth2,
    }),
  );

  const compositeRes = await calculate('human-design', {
    question: '两人合图机制如何？',
    birth: payloadBirth1,
    birth2: payloadBirth2,
  });
  assert.equal(compositeRes.data.mode, 'synastry');
  assert.ok(compositeRes.data.composite);
  assert.match(compositeRes.data.composite.centerRatio, /^\d-\d$/);
  assert.match(compositeRes.prompt.text, /【双人人类图合图（通道与中心叠加）】/);

  const saved = JSON.parse(JSON.stringify(compositeRes));
  const follow = await reprompt({ method: 'human-design', result: saved, question: '主要冲突在哪里？' });
  assert.match(follow.prompt.text, /主要冲突在哪里？/);

  saved.data.composite.person2.profile.code =
    saved.data.composite.person2.profile.code === '1/3' ? '2/4' : '1/3';
  await assert.rejects(() => reprompt({ method: 'human-design', result: saved, question: '追问' }), /不一致/);
});

test('人类图：求根排除对冲伪根并检查截断窗口的最后一段', () => {
  const day = 86_400_000;
  const start = Date.UTC(1900, 0, 1);
  const falseRoot = findExactLongitudePasses('sun', 0, start, start + day, (_body, ms) => 179 + 3 * (ms - start) / day);
  assert.equal(falseRoot.status, 'not_found');

  const partial = findExactLongitudePasses('sun', 0, start - day, start + day * 0.6, (_body, ms) => {
    assert.ok(ms >= start);
    return 359.45 + (ms - start) / day;
  });
  assert.equal(partial.status, 'partial_range');
  assert.equal(partial.primaryPass?.exactTimeMs, start + day * 0.55);
  assert.equal(partial.primaryPass?.direction, 'direct');

  const outside = findExactLongitudePasses('chiron', 0, Date.UTC(2101, 0), Date.UTC(2102, 0), () => {
    assert.fail('越界星历不得调用');
  });
  assert.equal(outside.status, 'out_of_range');
});

test('人类图：过境通道分组、四种回归与顶栏年份透传', async () => {
  const person = createDefaultPersonalCase({ year: '1990', month: '5', day: '15', timeIndex: 'unknown' });
  const payload = buildPersonalChartPayload(person, 'human-design', '看过境', { flowYear: 2028 });
  assert.equal(payload.referenceTime, '2028-06-15T04:00:00.000Z');
  assert.equal(buildCompatibilityChartPayload(person, person, 'human-design', '看过境', { flowYear: 2028 }).referenceTime, payload.referenceTime);
  const result = await calculate('human-design', payload);
  const { transitOverlay: overlay, lifeReturns, personality, activatedGates } = result.data;
  assert.equal(overlay.status, 'ok');
  if (overlay.status !== 'ok') assert.fail('预期可计算过境');
  assert.equal(overlay.transitActivations.length, 13);
  assert.ok(overlay.electromagneticChannels.length > 0);
  for (const channel of overlay.electromagneticChannels) {
    assert.equal(channel.natalGatesPresent.length, 1);
    assert.ok(channel.gates.every((gate: number) => channel.natalGatesPresent.includes(gate) || channel.transitGatesPresent.includes(gate)));
  }
  for (const channel of overlay.pureTransitChannels) {
    assert.equal(channel.natalGatesPresent.length, 0);
    assert.equal(channel.transitGatesPresent.length, 2);
  }
  assert.deepEqual(overlay.transitingDefinedCenters, overlay.mergedDefinedCenters.filter((center: string) => !overlay.natalDefinedCenters.includes(center)));
  assert.ok(activatedGates.every(({ gate }: { gate: number }) => overlay.mergedGates.includes(gate)));
  const solar = lifeReturns.solarReturn;
  assert.equal(solar.year, 2028);
  assert.equal(solar.coreGates.sunGate, personality[0].gate);
  assert.equal(solar.personality.length, 13);
  assert.equal(solar.design.length, 13);
  assert.equal(solar.incarnationCrossAngle, result.data.incarnationCross.angle);
  for (const hit of [solar.personalityReturn, ...lifeReturns.saturnReturns, lifeReturns.uranusOpposition, lifeReturns.chironReturn]) {
    assert.equal(hit.status, 'ok');
    assert.ok(hit.passes.length > 0);
    for (const pass of hit.passes) assert.ok(Math.abs(signedAngleDiff(pass.longitude, hit.targetLongitude)) < 1e-5);
  }
  assert.match(result.prompt.text, /【每日过境叠加】/);
  assert.match(result.prompt.text, /【四大生命回归】/);
  const saved = JSON.parse(JSON.stringify(result));
  const next = await reprompt({ method: 'human-design', result: saved, question: '看太阳回归', currentTime: '2029-01-01T00:00:00Z' });
  assert.match(next.prompt.text, /2028 年太阳回归/);
  saved.data.transitOverlay.transitActivations[0].gate = 0;
  await assert.rejects(() => reprompt({ method: 'human-design', result: saved, question: '追问' }), /不一致/);
});

test('人类图：晚年回归与参考时刻的星历边界返回状态', async () => {
  const result = await calculate('human-design', {
    birth: { year: 2042, month: 4, day: 15, hour: 12, minute: 0, timezone: 0, latitude: 0, longitude: 0 },
    referenceTime: '2101-02-01T00:00:00Z',
    question: '查询星历范围',
  });
  assert.equal(result.data.transitOverlay.status, 'out_of_range');
  assert.equal(result.data.lifeReturns.solarReturn.personalityReturn.status, 'out_of_range');
  assert.equal(result.data.lifeReturns.saturnReturns[1].status, 'partial_range');
});
