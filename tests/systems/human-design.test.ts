import assert from 'node:assert/strict';
import test from 'node:test';
import { Engine, julianDay } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { inputSchemas } from '../../src/schemas/index';
import { findExactLongitudePasses } from '../../src/systems/human-design/cycles';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { toV2BirthPayload } from '../../src/web/workspace/case-birth';
import { CHANNELS, validateHumanDesignConstants, type CenterId, type ChannelMeta, type HdBodyKey } from '../../src/systems/human-design/constants';
import {
  analyzeBodyGraphFromActivations,
  calculateHumanDesignData,
  julianDayToUtcIso,
  longitudeToGateSubstructure,
  signedAngleDiff,
  solveDesignJulianDay,
} from '../../src/systems/human-design';
import { jdToUtcIso } from '../../src/systems/astronomy/ephemeris';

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
  assert.match(next.prompt.text, /参考时刻：2026-06-15 12:00:00/);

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

test('人类图：修改本命、合图和过境的通道数组后，重算与原快照追问仍一致', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9042, longitude: 116.4074, timezone: 8 };
  const input = {
    birth,
    birth2: { ...birth, year: 1992, month: 8, day: 12 },
    currentTime: '2026-06-15T04:00:00Z',
    question: '两人合图机制如何？',
  };
  const result = await calculate('human-design', input);
  const saved = structuredClone(result);
  const { composite, definedChannels, lifeReturns, transitOverlay } = result.data;
  assert.ok(composite);
  assert.equal(transitOverlay.status, 'ok');
  const channelLists: ReadonlyArray<ReadonlyArray<Pick<ChannelMeta, 'id' | 'gates' | 'centers'>>> = [
    definedChannels,
    composite.person2.definedChannels,
    ...Object.values(composite.channels),
    transitOverlay.electromagneticChannels,
    transitOverlay.companionshipChannels,
    transitOverlay.dominanceChannels,
    transitOverlay.compromiseChannels,
    transitOverlay.pureTransitChannels,
    transitOverlay.natalNewChannels,
    lifeReturns.solarReturn.newlyBridgedChannels,
  ];
  assert.ok(definedChannels.length > 0 && Object.values(composite.channels).some((channels) => channels.length > 0));
  assert.ok(transitOverlay.natalNewChannels.length > 0);
  for (const channels of channelLists) {
    for (const channel of channels) {
      const meta = CHANNELS.find(({ id }) => id === channel.id)!;
      assert.notEqual(channel.gates, meta.gates);
      assert.notEqual(channel.centers, meta.centers);
      (channel.gates as [number, number])[0] = 0;
      (channel.centers as [CenterId, CenterId])[0] = channel.centers[0] === 'head' ? 'root' : 'head';
    }
  }
  assert.ok(Object.isFrozen(CHANNELS));
  assert.ok(CHANNELS.every((channel) => Object.isFrozen(channel) && Object.isFrozen(channel.gates) && Object.isFrozen(channel.centers)));
  assert.deepEqual((await calculate('human-design', input)).data, saved.data);
  const follow = await reprompt({ method: 'human-design', result: saved, question: '比较双方的能量中心' });
  assert.match(follow.prompt.text, /比较双方的能量中心/);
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

const exactEngine = new Engine(embeddedData);
const dayMs = 86_400_000;
const realLongitude = (body: Parameters<typeof findExactLongitudePasses>[0], timestamp: number) =>
  exactEngine.longitude(body, timestamp / dayMs + 2_440_587.5);

test('人类图：元旦与年末按跨年周年窗口各得一次太阳回归', async () => {
  for (const [year, month, day, hour, referenceYear, expectedDate] of [
    [1990, 1, 1, 2, 2001, '2000-12-31'],
    [1989, 12, 31, 14, 1991, '1990-12-31'],
  ] as const) {
    const data = await calculateHumanDesignData({
      birth: { year, month, day, hour, minute: 0, timezone: 0, latitude: 0, longitude: 0 },
      referenceTime: `${referenceYear}-06-15T04:00:00Z`,
    });
    const result = data.lifeReturns.solarReturn.personalityReturn;
    assert.equal(result.status, 'ok');
    assert.equal(result.passes.length, 1);
    assert.ok(result.primaryPass?.exactTimeUtc.startsWith(expectedDate));
    assert.notEqual(result.windowStartUtc.slice(0, 4), result.windowEndUtc.slice(0, 4));
  }
});

test('人类图：天王星对冲保留 38 岁前的首个顺行过点及同组折返', async () => {
  const data = await calculateHumanDesignData({
    birth: { year: 1947, month: 3, day: 11, hour: 0, minute: 0, timezone: 0, latitude: 0, longitude: 0 },
    referenceTime: '1985-06-01T00:00:00Z',
  });
  const { passes, primaryPass } = data.lifeReturns.uranusOpposition;
  assert.deepEqual(passes.map(({ exactTimeUtc, direction }) => [exactTimeUtc.slice(0, 10), direction]), [
    ['1985-03-04', 'direct'], ['1985-04-10', 'retrograde'], ['1985-12-04', 'direct'],
  ]);
  assert.deepEqual(primaryPass, passes[0]);
  const age = (passes[0].exactTimeMs - Date.parse(data.basis.natalUtcIso)) / (365.24219 * dayMs);
  assert.equal(Number(age.toFixed(3)), 37.984);
});

test('人类图：慢行星索引与直接全扫描逐根一致，覆盖首尾年份和逆行', () => {
  for (const body of ['saturn', 'uranus', 'chiron'] as const) {
    for (const [year, endYear] of [[1900, 1905], [1986, 1991], [1999, 2004], [2096, 2101]]) {
      const target = realLongitude(body, Date.UTC(year + 2, 5, 15, 12));
      const start = Date.UTC(year, 0) - dayMs;
      const end = Date.UTC(endYear, 0);
      const full = findExactLongitudePasses(body, target, start, end, realLongitude);
      let samples = 0;
      const indexed = findExactLongitudePasses(body, target, start, end, (id, time) => {
        samples++;
        assert.ok(time >= Date.UTC(1900, 0) && time < Date.UTC(2101, 0));
        return realLongitude(id, time);
      }, 1, true);
      assert.deepEqual(indexed, full, `${body}/${year}`);
      assert.ok(samples < 80, `${body}/${year} 调用星历 ${samples} 次`);
    }
  }
});

test('人类图：慢行星折返在六小时内有双根，停驻相切为单根', () => {
  for (const [body, iso, fromMaximum] of [
    ['saturn', '2024-06-29T19:06:38.834Z', true],
    ['uranus', '2024-01-27T07:34:46.251Z', false],
    ['chiron', '2024-07-26T13:59:03.205Z', true],
  ] as const) {
    const station = Date.parse(iso);
    const longitude = realLongitude(body, station);
    const crossing = longitude + (fromMaximum ? -1 : 1) * 1e-6;
    const start = station - dayMs, end = station + dayMs;
    const indexed = findExactLongitudePasses(body, crossing, start, end, realLongitude, 1, true);
    const full = findExactLongitudePasses(body, crossing, start, end, realLongitude, 1 / 48);
    assert.deepEqual(indexed.passes.map(({ direction }) => direction), fromMaximum ? ['direct', 'retrograde'] : ['retrograde', 'direct']);
    assert.ok(indexed.passes[1].exactTimeMs - indexed.passes[0].exactTimeMs < 6 * 3_600_000);
    for (const [index, pass] of indexed.passes.entries()) assert.ok(Math.abs(pass.exactTimeMs - full.passes[index].exactTimeMs) < 1000);
    const tangent = findExactLongitudePasses(body, longitude, start, end, realLongitude, 1, true);
    assert.equal(tangent.passes.length, 1);
    assert.equal(tangent.primaryPass?.direction, 'stationary');
    assert.ok(Math.abs(tangent.primaryPass!.exactTimeMs - station) < 5000);
  }
});

test('人类图：边界出生按真实 UTC 精确取本命目标，求根独立裁切', async () => {
  for (const [year, month, day, hour, timezone, utcYear] of [
    [1900, 1, 1, 3, 8, 1899], [2100, 12, 31, 23, -12, 2101],
  ] as const) {
    const data = await calculateHumanDesignData({
      birth: { year, month, day, hour, minute: 0, timezone, latitude: 0, longitude: 0 },
      referenceTime: `${year}-06-15T04:00:00Z`,
    });
    const natal = Date.parse(data.basis.natalUtcIso);
    assert.equal(new Date(natal).getUTCFullYear(), utcYear);
    assert.equal(data.lifeReturns.solarReturn.personalityReturn.targetLongitude, realLongitude('sun', natal));
    assert.equal(data.lifeReturns.saturnReturns[0].targetLongitude, realLongitude('saturn', natal));
    assert.equal(data.lifeReturns.chironReturn.targetLongitude, realLongitude('chiron', natal));
    assert.equal(data.lifeReturns.chironReturn.status, year === 1900 ? 'ok' : 'out_of_range');
  }
});

test('人类图：热路径变更参考日的平均 CPU 低于 5 ms', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, timezone: 8, latitude: 39.9, longitude: 116.4 };
  for (let i = 0; i < 16; i++) {
    await calculate('human-design', { birth, question: '查看周期', referenceTime: '2028-06-01T04:00:00Z' });
  }
  const count = 24;
  const before = process.cpuUsage();
  for (let i = 1; i <= count; i++) {
    const referenceTime = new Date(Date.UTC(2028, 6, i, 4)).toISOString();
    const { data } = await calculate('human-design', { birth, question: '查看周期', referenceTime });
    assert.equal(data.lifeReturns.solarReturn.personalityReturn.status, 'ok');
  }
  const cpu = process.cpuUsage(before);
  const meanMs = (cpu.user + cpu.system) / (count * 1000);
  const meanCpuBudgetMs = process.env.CI ? 15 : 5;
  assert.ok(meanMs < meanCpuBudgetMs, `平均 CPU ${meanMs.toFixed(2)} ms`);
});

test('人类图保留午夜毫秒截顶及历史历法输出', () => {
  const beforeMidnight = 2461218.5 - 2 ** -31;
  assert.match(julianDayToUtcIso(beforeMidnight), /T23:59:59\.999Z$/);
  assert.match(jdToUtcIso(beforeMidnight), /T00:00:00\.000Z$/);
  assert.notEqual(julianDayToUtcIso(2299160), jdToUtcIso(2299160));
});
