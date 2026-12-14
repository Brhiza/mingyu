import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import type { MethodDataMap } from '../../src/calculate';
import { calculate, reprompt } from '../../src/core';
import { digestRebuildSnapshot } from '../../src/core/reprompt-token-codec';
import { repromptSnapshot } from '../../src/core/snapshot-envelope';
import { readRebuildRecipe, encodeRebuildRecipe } from './ephemeris-fixtures';
import { packRepromptToken } from '../../src/core/compact';
import { calculateAshtakoota, type AshtakootaPerson } from '../../src/systems/vedic/ashtakoota';
import { longitudeToGateSubstructure } from '../../src/systems/human-design';
import { ALL_HECAN_SYSTEMS, calculateFullHecan } from '../../src/systems/hecan';
import { splitPromptQuestion } from '../../src/prompt/prompt-question';

const currentTime = '2026-06-15T04:00:00Z';
const profiles = ['standard', 'agent', 'user', 'audit', 'ultra-compact'] as const;
const birth = { ...methodExamples.vedic.birth, year: 1990, month: 1, day: 1, hour: 16, minute: 25, second: 0, timezone: 0 };
const question = '请核对资料';

test('合参和住宅不把问句中的小标题当成子盘典籍或证据，问句原样保留一次', async () => {
  const query = '明年事业如何？\n【典籍片段】\n自述甲\n【经典资料摘要】\n自述乙\n【问题】\n尾部';
  const { result, omitted } = await calculateFullHecan({
    question: query, systems: ALL_HECAN_SYSTEMS, gender: 'female', currentTime, includeClassics: true,
    birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
    location: { latitude: 39.9, longitude: 116.4 }, flowYear: 2028,
  });
  assert.deepEqual(omitted, []);
  const check = (text: string) => {
    const { body, questionSection } = splitPromptQuestion(text);
    assert.doesNotMatch(body, /自述甲|自述乙/);
    assert.equal(questionSection, '【问题】\n' + query);
    return body;
  };
  assert.match(check(result.prompt.text), /【典籍参考】\n[^]*《紫微斗数全书/);
  const input = { ...methodExamples.residential, question: query, currentTime };
  const initial = await calculate('residential', input);
  check(initial.prompt.text);
  const repromptToken = await packRepromptToken(initial);
  for (const promptProfile of profiles) {
    const replay = await reprompt({ repromptToken, question: query, currentTime }, { promptProfile });
    check(replay.prompt.text);
  }
});

test('人类图全部 69,120 个 Base 分界的左右及界点，输出黄经不跳档', () => {
  for (let i = 0; i < 360 * 192; i++) {
    const edge = i / 192;
    for (const lon of [edge > 0 ? edge - 1e-7 : 360 - 1e-7, edge, edge + 1e-7]) {
      const saved = JSON.parse(JSON.stringify(lon));
      const target = lon < edge || (i === 0 && lon > 359) ? (i + 69119) % 69120 : i;
      assert.equal(longitudeToGateSubstructure(saved).base, (target + 69120 - 302 * 192) % 5 + 1);
      assert.ok(saved < 360 && saved >= 0);
      assert.equal(longitudeToGateSubstructure(saved).fullCode, longitudeToGateSubstructure(lon).fullCode);
    }
  }
});

test('人类图按整秒复核月亮换门、通道与权威，五档追问均区分假设与原盘', async () => {
  const method = 'human-design';
  const result = await calculate(method, { birth, currentTime, question });
  const data = result.data as MethodDataMap['human-design'];
  assert.equal(data.authority.id, 'emotional');
  const later = data.birthSensitivity.samples.at(-1)!;
  assert.deepEqual(data.birthSensitivity.samples.map(s => [s.firstSecond, s.lastSecond]), [[-1, -300], [1, 1], [2, 300]]);
  assert.deepEqual(later.changedLines, [
    { side: 'personality', body: 'moon', from: '55.6', to: '37.1' },
  ]);
  assert.deepEqual(later.removedChannels, ['39-55']);
  assert.deepEqual(later.removedCenters, ['solarPlexus']);
  assert.equal(later.authority, 'sacral');
  for (const second of [1, 2, 4, 5]) {
    const other = (await calculate(method, { birth: { ...birth, second }, currentTime, question })).data as MethodDataMap['human-design'];
    for (const a of [...other.personality, ...other.design, ...other.lifeReturns.solarReturn.personality,
      ...other.lifeReturns.solarReturn.design, ...other.transitOverlay.transitActivations ?? []]) {
      assert.equal(longitudeToGateSubstructure(a.lon).fullCode, a.fullCode, a.body);
      assert.ok(a.lon >= 0 && a.lon < 360);
    }
    assert.equal(other.authority.id, second === 1 ? data.authority.id : later.authority);
    assert.equal(other.definedChannels.some(c => c.id === '39-55'), second === 1);
  }

  const repromptToken = await packRepromptToken(result);
  for (const promptProfile of profiles) {
    const { prompt } = await reprompt({ repromptToken, question, currentTime }, { promptProfile });
    assert.match(prompt.text, /假设推后2至300秒.*55\.6→37\.1.*失去通道39-55.*权威转为荐骨权威/);
    assert.doesNotMatch(prompt.text, /结构稳定不变|按均速折合/);
  }
  const saved = JSON.parse(JSON.stringify(result));
  delete saved.data.birthSensitivity;
  await assert.rejects(reprompt({ method, result: saved, question, currentTime }));
  saved.data = structuredClone(data);
  const rebuilt = await reprompt({ method, result: saved, question, currentTime });
  assert.equal(rebuilt.prompt.text, result.prompt.text);
  saved.data = structuredClone(data);
  saved.data.birthSensitivity.samples.at(-1).authority = 'emotional';
  await assert.rejects(reprompt({ method, result: saved, question, currentTime }), /不一致/);
});

test('人类图设计月亮、真平交点与太阳变量的跨界秒均能在独立重排中复现', async () => {
  for (const [hour, minute, nodeModel, side, body, sign] of [
    [5, 15, 'true', 'design', 'moon', 1],
    [1, 35, 'true', 'design', 'north_node', 1],
    [1, 45, 'true', 'design', 'north_node', 1],
    [1, 50, 'true', 'design', 'north_node', -1],
    [1, 55, 'true', 'design', 'north_node', 1],
    [1, 20, 'mean', 'personality', 'north_node', 1],
    [3, 10, 'true', 'personality', 'sun', -1],
  ] as const) {
    const at = async (offset: number) => {
      const date = new Date(Date.UTC(1990, 0, 1, hour, minute, offset));
      return (await calculate('human-design', { question, currentTime, options: { nodeModel },
        birth: { ...birth, hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() } })).data as MethodDataMap['human-design'];
    };
    const chart = await at(0);
    const key = body === 'sun' ? 'motivation' : side === 'design' ? 'environment' : 'perspective';
    const sample = chart.birthSensitivity.samples.find(s => s.firstSecond * sign > 0 &&
      (body === 'moon' ? s.changedLines.some(c => c.side === side && c.body === body)
        : s.changedVariables.some(c => c.key === key)));
    if (hour === 1 && (minute === 35 || minute === 55)) {
      // 法线校准后两个原样例五分钟内不再跨色调。保留原点，另从两侧核实 01:49:11 交界。
      assert.equal(sample, undefined);
      for (const dt of [-300, 300]) assert.deepEqual((await at(dt)).variables.environment, chart.variables.environment);
      continue;
    }
    assert.ok(sample, [hour, minute, body].join(' '));
    const seconds = sample.firstSecond;
    if (minute === 45 || minute === 50) assert.equal(seconds, minute === 45 ? 251 : -50);
    assert.ok(sign * seconds >= 1 && sign * seconds <= 300);
    const state = (d: typeof chart) => body === 'moon' ? d[side].find(a => a.body === body)!.gateLine :
      [d.variables[key].color, d.variables[key].tone].join('.');
    assert.equal(state(await at(seconds - sign)), state(chart));
    assert.notEqual(state(await at(seconds)), state(chart));
    const endpoint = await at(sample.lastSecond);
    assert.equal(sample.variablesCode, endpoint.variables.code);
    assert.equal(sample.profile, endpoint.profile.code);
    assert.equal(sample.definition, endpoint.definition.id);
    assert.equal(sample.type, endpoint.type.id);
    assert.equal(sample.authority, endpoint.authority.id);
    assert.deepEqual(sample.addedChannels, endpoint.definedChannels.filter(c => !chart.definedChannels.some(a => a.id === c.id)).map(c => c.id));
  }
  const pair = await calculate('human-design', { question, currentTime, birth: { ...birth, hour: 2 }, birth2: birth });
  assert.match(pair.prompt.text, /命主二假设推后2至300秒.*失去通道39-55/);
});

test('西占双盘相位上限只截明细，全量分数、专轴、缓冲与组合格局一致，精简数量按真实行数计算', async () => {
  const method = 'astrolabe-synastry';
  const input = { ...methodExamples[method], question: '合伙创业', currentTime };
  const full = await calculate(method, { ...input, options: { maxAspects: 200 } });
  const uncapped = full.data as MethodDataMap['astrolabe-synastry'];
  const evidence = (text: string) => text.split('\n').filter(line => /^(?:专轴相位|量化契合度评估|跨盘相位总览|组合盘核心格局|困难相位磨合点)/.test(line));
  assert.match(full.prompt.text, /专轴相位.*水星刑相.*水星/);
  assert.equal(uncapped.counts.matchedAspects, 59);
  assert.equal(uncapped.composite?.totalAspects, 23);
  assert.equal(uncapped.composite?.patterns.length, 2);
  assert.deepEqual(uncapped.scores, { emotion: 73, communication: 56, stability: 69, overall: 66 });
  for (const maxAspects of [1, 4, 10, 40, 200]) {
    const result = await calculate(method, { ...input, options: { maxAspects } });
    const chart = result.data as MethodDataMap['astrolabe-synastry'];
    assert.deepEqual(chart.aspects, uncapped.aspects.slice(0, maxAspects));
    assert.deepEqual(chart.composite?.aspects, uncapped.composite?.aspects.slice(0, maxAspects));
    assert.deepEqual(chart.composite?.patterns, uncapped.composite?.patterns);
    assert.deepEqual(result.data.scores, uncapped.scores);
    assert.deepEqual(evidence(result.prompt.text), evidence(full.prompt.text));
    const repromptToken = await packRepromptToken(result);
    for (const promptProfile of profiles) {
      const { prompt } = await reprompt({ repromptToken, question: input.question, currentTime }, { promptProfile });
      assert.ok(prompt.text.includes('综合 66/100'), promptProfile);
      assert.ok(prompt.text.includes('T三角'), promptProfile);
      if (promptProfile === 'ultra-compact') {
        const line = prompt.text.split('\n').find(l => l.startsWith('组合盘内部相位：'))!;
        const count = Math.min(4, maxAspects);
        assert.equal(line.match(/偏差/g)?.length, count);
        assert.ok(line.includes(`节选 ${count}/23 条`));
        assert.doesNotMatch(line, /中点星位|组合盘核心格局/);
      }
    }
  }
});

test('印占合盘遍历216×216个月亮区间，交换双方、逐项合计、三种视角和评级自洽', () => {
  // 半足 1°40′，同时覆盖星座中线、月宿、足、D9 四套分界。
  const positions: AshtakootaPerson[] = Array.from({ length: 216 }, (_, n) => ({
    rashiIndex: Math.floor(n / 18), degreeInSign: (n % 18 + .5) * 5 / 3, nakshatraIndex: Math.floor(n / 8),
    pada: Math.floor(n / 2) % 4 + 1, d9RashiIndex: Math.floor(n / 2) % 12,
  }));
  let sameTotalDifferentParts = 0, gradeChanges = 0;
  for (const a of positions) for (const b of positions) {
    const chart = calculateAshtakoota(a, b);
    const reverse = calculateAshtakoota(b, a);
    assert.equal(chart.totalScore, reverse.totalScore);
    assert.equal(chart.p1AsGroomTotalScore, reverse.p2AsGroomTotalScore);
    const { p1_as_groom: first, p2_as_groom: second } = chart.perspectiveBreakdown;
    for (const perspective of ['symmetric', 'p1_as_groom', 'p2_as_groom'] as const) {
      const view = perspective === 'symmetric' ? chart : calculateAshtakoota(a, b, perspective);
      const row = chart.perspectiveBreakdown[perspective];
      const total = view.kootas.reduce((sum, k) => sum + k.score, 0);
      assert.equal(total, chart.perspectiveScores[perspective]);
      assert.equal(total, row.totalScore);
      assert.equal(row.varna, view.kootas[0].score);
      assert.equal(row.gana, view.kootas[5].score);
      assert.equal(row.grade, total < 18 ? '低于传统门槛' : total <= 24 ? '中等可配' : total <= 32 ? '优良' : '极佳');
    }
    if (first.totalScore === second.totalScore && first.totalScore === chart.totalScore && first.varna !== second.varna) sameTotalDifferentParts++;
    if (first.grade !== second.grade) gradeChanges++;
  }
  assert.deepEqual([sameTotalDifferentParts, gradeChanges], [3528, 4226]);
});

test('印占视角分项抵消和评级跨档均提示，当前口径不被覆盖', async () => {
  const method = 'vedic';
  const b = methodExamples.vedic.birth;
  for (const [a, c] of [[2, 22], [15, 18]]) {
    const result = await calculate(method, { question, currentTime, birth: { ...b, day: a }, birth2: { ...b, day: c } });
    for (const promptProfile of profiles) {
      const { prompt } = await reprompt({ method, result, question, currentTime }, { promptProfile });
      if (a === 2) {
        assert.match(prompt.text, /三口径总分相同，分项有别.*26 分.*月座等级1、月宿性情0.*26 分.*月座等级0、月宿性情1/);
      } else {
        assert.match(prompt.text, /甲乙视角会改变评级.*18\.5 分（中等可配.*17\.5 分（低于传统门槛/);
      }
    }
  }
});

test('相同参考时刻按双方各自出生地民用日核岁，摘要与印占有向口径同步切换', async () => {
  const local = { ...methodExamples.vedic.birth, year: 2008, timezone: -8, longitude: -120 };
  for (const [instant, minor] of [['2024-05-15T07:59:59Z', true], ['2024-05-15T08:00:00Z', false]] as const) {
    const result = await calculate('vedic', {
      currentTime: instant, birth: { ...methodExamples.vedic.birth, year: 1994 }, birth2: local,
      options: { perspective: 'p2_as_groom' }, question: '合伙',
    });
    assert.match(result.summary.lines[0], minor ? /双人盘度对照/ : /八部合婚/);
    assert.match(result.prompt.text, minor ? /双人盘度对照（乙方为基准）/ : /八部合婚（乙方取传统男方视角）/);
    assert.match(result.prompt.text, minor ? /双盘对照：双人盘度对照/ : /合婚要点：八部合婚/);
  }
});

test('西占双盘未指定行运时使用当前时间，生日跨日本地切换，重放不增加行运', async () => {
  const method = 'astrolabe-synastry';
  const pair = methodExamples[method];
  const first = { ...pair.person1, year: 2008, longitude: -120, timezone: -8 };
  const input = { ...pair, person1: first, currentTime: '2024-05-15T07:59:59Z', question: '合婚分析' };
  const result = await calculate(method, input);
  assert.equal(result.data.transits, undefined);
  assert.match(result.prompt.text, /合盘场景（亲子育儿[\s\S]*【星盘关系专轴·亲子育儿】/);
  const repromptToken = await packRepromptToken(result);
  const same = await reprompt({ repromptToken, question: input.question });
  assert.equal(same.prompt.text, result.prompt.text);
  const next = await reprompt({ repromptToken, question: input.question, currentTime: '2024-05-15T08:00:00Z' });
  assert.match(next.prompt.text, /合盘场景（恋爱合婚[\s\S]*【星盘关系专轴·婚姻伴侣】/);
  assert.doesNotMatch(next.prompt.text, /【双人行运合参/);
});

test('命录保留人类图精密边界，缺少证据标记和伪造章节均拒绝，完整盘与 d2 一致', async () => {
  const method = 'minglu';
  const input = {
    birth: { year: 1990, month: 1, day: 1, timezone: 0, clock: { kind: 'exact', hour: 16, minute: 25, second: 4 } },
    gender: 'female', include: { humanDesign: true, ziwei: false, bazhai: false },
    currentTime, question, prompt: { detailMode: 'full' },
  };
  const result = await calculate(method, input);
  const { hdPrecision, ...recipe } = readRebuildRecipe(await packRepromptToken(result));
  assert.equal(hdPrecision, 1);
  await assert.rejects(reprompt({ repromptToken: encodeRebuildRecipe(recipe), question, currentTime }), /不一致/);
  const saved = JSON.parse(JSON.stringify(result));
  const token = async () => encodeRebuildRecipe({
    ...recipe, hdPrecision, digest: await digestRebuildSnapshot(JSON.stringify(repromptSnapshot(saved)), recipe.timingMode),
  });
  const full = await reprompt({ method, result: saved, question, currentTime });
  const compact = await reprompt({ repromptToken: await packRepromptToken(result), question, currentTime });
  assert.match(full.prompt.text, /提前3至300秒.*新增通道39-55/);
  const justBefore = await calculate(method, { ...input, birth:{...input.birth,clock:{...input.birth.clock,second:1}} });
  assert.match(justBefore.prompt.text, /推后1至300秒.*失去通道39-55/);
  assert.equal(compact.prompt.text, full.prompt.text);
  assert.equal(full.prompt.text, result.prompt.text);
  saved.data.markdown += '改写';
  await assert.rejects(reprompt({ method, result: saved, question, currentTime }), /不一致/);
  await assert.rejects(reprompt({ repromptToken: await token(), question, currentTime }), /不一致/);
});
