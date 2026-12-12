import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { SolarTerm } from 'tyme4ts';
import { calculate, reprompt } from '../../src/core';
import { analyzeJinkoujueRelations } from '../../src/systems/jinkoujue';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import worker from '../../src/worker';
import { getDivinationTime, getMonthLeaderByZhongqi } from '../../src/systems/calendar';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { generateTaiyi as generateV2Taiyi } from '../../src/systems/taiyi/chart';
import { solarIllumination } from '../../src/systems/astronomy/solar-illumination';
import { solarNoons } from '../../src/systems/astronomy/solar-noon';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { applyShichenPatchWithPersistence } from '../../src/app/hooks/useWorkspaceExecution';

describe("jinkoujue", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const base = { currentTime, question: '事业如何' };

  test('金口诀以人元为客、地分为主，仍按原四位触发妻动与官动', async () => {
    const { data, prompt } = await calculate('jinkoujue', { ...base, divinationTime: '2026-02-04T08:00:00+08:00',
      jinkoujue: { method: 'branch', branch: '戌' } });
    assert.equal(data.positions.guiShen.god, '太阴');
    assert.equal(analyzeJinkoujueRelations(data).hostGuestRelation, '上克下');
    assert.match(prompt.text, /主客体用制衡：人元（客，木）克地分（主，土），客克主/u);
    const moves = data.movements.map(({ name, from, to }) => [name, from, to]);
    assert.deepEqual(moves.slice(0, 2), [['妻动', '人元', '地分'], ['官动', '贵神', '人元']]);
  });

  test('金口诀寅月辰将发用并列月令死与月建将气相', async () => {
    const { data, prompt } = await calculate('jinkoujue', { ...base, divinationTime: '2026-02-04T09:00:00+08:00',
      jinkoujue: { method: 'branch', branch: '酉' } });
    assert.equal(data.yinYangUse.usePosition, '将神');
    assert.equal(data.positions.jiangShen.seasonState, '死');
    assert.deepEqual(data.evidenceAnalysis.useMonthState,
      { monthBranch: '寅', branch: '辰', seasonState: '死', monthJiangQi: '相', isMonthBreak: false });
    assert.match(prompt.text, /月建将气相（寅月辰将）/u);
  });

  test('金口诀寅月申将发用触发月破反证，独立核对两种空亡', async () => {
    const { data, prompt } = await calculate('jinkoujue', { ...base, divinationTime: '2026-02-04T09:00:00+08:00',
      jinkoujue: { method: 'branch', branch: '丑' } });
    const evidence = data.evidenceAnalysis;
    assert.equal(data.yinYangUse.usePosition, '将神');
    assert.equal(data.positions.jiangShen.isVoid, false);
    assert.equal(evidence.fourGreatVoid.usePositionIsVoid, false);
    assert.deepEqual(evidence.useMonthState,
      { monthBranch: '寅', branch: '申', seasonState: '囚', monthJiangQi: null, isMonthBreak: true });
    const monthBreak = evidence.counterEvidenceFacts.find(({ type }) => type === '月破');
    assert.equal(monthBreak?.ownerKey, 'jinkoujue:position:将神');
    assert.match(prompt.text, /用爻将神申与月建寅相冲，落月破/u);
  });

  test('随机地分保留课盘结果并可追问，不公开随机轨迹', async () => {
    for (let n = 0; n < 24; n++) {
      const saved = JSON.parse(JSON.stringify(await calculate('jinkoujue', { ...base, jinkoujue: { method: 'random' } })));
      assert.equal(saved.data.method, 'random');
      assert.ok(saved.data.calculation.inputBase >= 1 && saved.data.calculation.inputBase <= 12);
      assert.doesNotMatch(JSON.stringify(saved), /"(?:seed|samples|randomTrace|randomTraceFact|randomFacts)"|随机轨迹|随机种子|\breplay\b/i);
      const next = await reprompt({ method: 'jinkoujue', result: saved, question: '继续追问' });
      assert.match(next.prompt.text, /继续追问/);
      assert.ok(next.prompt.text.includes(saved.data.positions.diFen.branch));
      assert.doesNotMatch(JSON.stringify(next), /随机轨迹|随机种子|\breplay\b/i);
    }
    for (const invalid of [{ method: 'branch' }, { method: 'number', number: 0 }, { method: 'time', branch: '子' }, { method: 'random', seed: 'x' }, { method: 'number', number: 1, branch: '子' }]) {
      await assert.rejects(() => calculate('jinkoujue', { ...base, jinkoujue: invalid }));
    }
  });

  test('雨水中气交接和古本丙寅日午时申地算例', async () => {
    for (const [time, leader, jiang, pattern, use] of [
      ['2024-02-19T04:13:11Z', '子', '壬子', '三阳一阴', '贵神'],
      ['2024-02-19T04:13:12Z', '亥', '癸亥', '二阴二阳', '将神'],
    ]) {
      const result = await calculate('jinkoujue', { ...base, divinationTime: time, jinkoujue: { method: 'time' } });
      assert.equal(result.data.monthLeader, leader);
      assert.equal(result.data.positions.jiangShen.stem! + result.data.positions.jiangShen.branch, jiang);
      assert.equal(result.data.yinYangUse.pattern, pattern);
      assert.equal(result.data.yinYangUse.usePosition, use);
    }
    const result = await calculate('jinkoujue', { ...base, divinationTime: '2020-03-24T12:00:00+08:00', jinkoujue: { method: 'number', number: 9 } });
    assert.equal(result.data.ganzhi.day, '丙寅');
    assert.equal(result.data.monthLeader, '戌');
    assert.equal(result.data.diFenBranch, '申');
    assert.equal(result.data.positions.jiangShen.branch, '子');
    assert.equal(result.data.positions.guiShen.god, '玄武');
    assert.equal(result.data.positions.renYuan.stem, '丙');
    assert.equal(result.data.yinYangUse.usePosition, '贵神');
    assert.deepEqual(result.data.movements.map((item) => item.name), ['妻动', '官动']);
  });

  test('原课追问重新核对四位，断法、主题和反证进入提示词', async () => {
    const saved = JSON.parse(JSON.stringify(await calculate('jinkoujue', { ...base, jinkoujue: { method: 'number', number: 15 } })));
    saved.data.evidenceAnalysis = { injected: '伪造证据' };
    const next = await reprompt({ method: 'jinkoujue', result: saved, question: '工作变动', prompt: { topicId: 'career', subtopicId: 'job-change', schools: ['siwei', 'fayong', 'wudong'], includeClassics: true } });
    for (const label of ['工作变动', '四位生克法', '阴阳发用法', '五动三动法', '多口径', '经典依据']) assert.ok(next.prompt.text.includes(label));
    assert.doesNotMatch(next.prompt.text, /伪造证据/);
    for (const mutate of [
      (data: any) => { data.positions.diFen.branch = '伪造'; },
      (data: any) => { data.positions.guiShen.element = '伪造'; },
      (data: any) => { data.yinYangUse.usePosition = '伪造'; },
      (data: any) => { data.calculation.inputBase = 20; },
    ]) {
      const bad = structuredClone(saved); mutate(bad.data);
      await assert.rejects(() => reprompt({ method: 'jinkoujue', result: bad, question: '追问' }), /不一致/);
    }
    const baseline = JSON.parse(readFileSync(new URL('../fixtures/prompt-capabilities-baseline.json', import.meta.url), 'utf8'));
    const original = baseline.promptCapabilities.find((item: any) => item.methodId === 'jinkoujue');
    assert.deepEqual(catalog.jinkoujue.topicIds, original.topicIds);
    assert.deepEqual(catalog.jinkoujue.subtopics, original.subtopics);
    for (const [topicId, choices] of Object.entries(catalog.jinkoujue.subtopics)) for (const choice of choices as { id: string; label: string }[]) {
      const response = await reprompt({ method: 'jinkoujue', result: saved, question: '追问', prompt: { topicId, subtopicId: choice.id } });
      assert.ok(response.prompt.text.split('【解读选择】')[1].includes(choice.label));
    }
  });

  test('Worker HTTP 与 MCP 共用金口诀计算和追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'jinkoujue' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { ...base, jinkoujue: { method: 'branch', branch: '午' } };
    const response = await send('/api/calculate', { method: 'jinkoujue', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'jinkoujue', result: saved, question: '追问' })).status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jinkoujue', arguments: input } });
    assert.equal(mcp.status, 200);
    assert.equal((await mcp.json()).result.structuredContent.data.diFenBranch, '午');
  });

  describe('jinkoujue range', () => {
    const currentTime = '2025-01-01T00:00:00Z';
    const range = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };

    test('四种起课方式与真太阳时范围均保留分支并使用代表课盘', async () => {
      for (const settings of [
        { method: 'time' }, { method: 'branch', branch: '午' }, { method: 'number', number: 47 }, { method: 'random' },
      ]) {
        for (const solar of [false, true]) {
          const options = { ...settings, ...(solar ? { timeStandard: 'true-solar', longitude: 116.4 } : {}) };
          const saved = JSON.parse(JSON.stringify(await calculate('jinkoujue', { question: '问题', currentTime, range, jinkoujue: options })));
          assert.ok(saved.data.branches.length > 1);
          assert.match(saved.prompt.text, /该分支起点的代表时刻/);
          if (settings.method === 'random') {
            assert.equal(new Set(saved.data.branches.map((branch: any) => branch.data.diFenBranch)).size, 1);
            assert.equal(new Set(saved.data.branches.map((branch: any) => branch.data.calculation.inputBase)).size, 1);
            assert.match(saved.prompt.text, /所有分支复用同一次选出的地分/);
            assert.doesNotMatch(JSON.stringify(saved), /"(?:seed|samples|randomTrace|randomTraceFact|randomFacts)"|随机轨迹|随机种子|\breplay\b/i);
          } else for (const branch of saved.data.branches) {
            const single = await calculate('jinkoujue', { question: '问题', currentTime, divinationTime: new Date(branch.startTimestamp).toISOString(), jinkoujue: options });
            const { pointSnapshotTime: _pointSnapshotTime, ...singleData } = JSON.parse(JSON.stringify(single.data)) as Record<string, unknown>;
            assert.deepEqual(branch.data, singleData);
          }
          const follow = await reprompt({ method: 'jinkoujue', result: saved, question: '继续问' });
          assert.match(follow.prompt.text, /继续问/);
          if (settings.method === 'random') assert.ok(follow.prompt.text.includes(`地分${saved.data.branches[0].data.diFenBranch}`));
        }
      }
    });

    test('随机范围只采样一次，重复追问不再抽取地分', async () => {
      const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
      let calls = 0;
      try {
        Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(values: Uint32Array) { calls++; values.fill(0); return values; } } });
        const saved = JSON.parse(JSON.stringify(await calculate('jinkoujue', { question: '问题', currentTime, range, jinkoujue: { method: 'random' } })));
        assert.equal(calls, 1);
        assert.ok(saved.data.branches.length > 1);
        assert.deepEqual([...new Set(saved.data.branches.map((branch: any) => branch.data.diFenBranch))], ['子']);
        await reprompt({ method: 'jinkoujue', result: saved, question: '追问一' });
        await reprompt({ method: 'jinkoujue', result: saved, question: '追问二' });
        assert.equal(calls, 1);
      } finally {
        if (original) Object.defineProperty(globalThis, 'crypto', original);
        else Reflect.deleteProperty(globalThis, 'crypto');
      }
    });

    test('单课真太阳时追问保留时间与经度，拒绝修改校正参数', async () => {
      const input = { question: '问题', currentTime, divinationTime: range.start, jinkoujue: { method: 'number', number: 47, timeStandard: 'true-solar', longitude: 116.4 } };
      const saved = JSON.parse(JSON.stringify(await calculate('jinkoujue', input)));
      assert.match(saved.prompt.text, /年月及节气依实际起课时刻，日时依真太阳时/);
      assert.match((await reprompt({ method: 'jinkoujue', result: saved, question: '继续问' })).prompt.text, /继续问/);
      for (const mutate of [
        (data: any) => { data.timeContext.longitude += 1; },
        (data: any) => { data.timeContext.totalCorrectionMinutes += 1; },
        (data: any) => { data.termReferenceTimestamp += 1000; },
        (data: any) => { delete data.timeContext; },
      ]) {
        const bad = structuredClone(saved); mutate(bad.data);
        await assert.rejects(() => reprompt({ method: 'jinkoujue', result: bad, question: '追问' }));
      }
    });

    test('真太阳时范围逐秒核对日时和月将，且追问拒绝篡改', async () => {
      const settings = { method: 'random', timeStandard: 'true-solar', longitude: 116.4 };
      const saved = JSON.parse(JSON.stringify(await calculate('jinkoujue', { question: '问题', currentTime, range, jinkoujue: settings })));
      const start = Date.parse(range.start), end = Date.parse(range.end);
      for (let timestamp = start; timestamp < end; timestamp += 1000) {
        const branch = saved.data.branches.find((item: any) => item.startTimestamp <= timestamp && timestamp < item.endTimestamp);
        assert.ok(branch);
        const actual = getDivinationTime(new Date(timestamp)).ganzhi;
        const corrected = getDivinationTime(new Date(trueSolarTime(new Date(timestamp), settings.longitude).effectiveTimestamp)).ganzhi;
        assert.deepEqual(branch.data.ganzhi, { ...corrected, year: actual.year, month: actual.month });
        assert.equal(branch.data.monthLeader, getMonthLeaderByZhongqi(timestamp));
      }
      saved.data.branches[0].data.evidenceAnalysis = { fake: '伪造' };
      assert.doesNotMatch((await reprompt({ method: 'jinkoujue', result: saved, question: '追问' })).prompt.text, /伪造/);
      for (const mutate of [
        (data: any) => { data.branches[0].endTimestamp += 1000; },
        (data: any) => { data.branches[0].data.positions.diFen.branch = '伪造'; },
        (data: any) => { data.branches[0].data.calculation.inputBase = 13; },
        (data: any) => { data.branches[0].data.timeContext.longitude = 0; },
        (data: any) => { data.source.endExclusive = false; },
      ]) {
        const bad = structuredClone(saved); mutate(bad.data);
        await assert.rejects(() => reprompt({ method: 'jinkoujue', result: bad, question: '追问' }));
      }
      await assert.rejects(() => calculate('jinkoujue', { question: '问题', range, divinationTime: range.start }));
      await assert.rejects(() => calculate('jinkoujue', { question: '问题', range: { ...range, end: '2024-02-19T05:00:01Z' } }));
      await assert.rejects(() => calculate('jinkoujue', { question: '问题', jinkoujue: { timeStandard: 'true-solar' } }));
      await assert.rejects(() => calculate('jinkoujue', { question: '问题', jinkoujue: { longitude: 116 } }));
      const pillars = getDivinationTime(new Date(range.start)).ganzhi;
      await assert.rejects(() => calculate('jinkoujue', { question: '问题', range: { ...range, pillars: { ...pillars, hour: '甲子' } } }));
    });

    test('Worker HTTP 与 MCP 计算随机范围并可复用原结果', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'jinkoujue' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const input = { question: '问题', currentTime, range, jinkoujue: { method: 'random', timeStandard: 'true-solar', longitude: 116.4 } };
      const response = await send('/api/calculate', { method: 'jinkoujue', input });
      assert.equal(response.status, 200); const saved = await response.json();
      assert.equal((await send('/api/prompt', { method: 'jinkoujue', result: saved, question: '追问' })).status, 200);
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'jinkoujue', arguments: input } });
      const result = (await mcp.json()).result.structuredContent.data;
      assert.equal(result.kind, 'range');
      assert.equal(new Set(result.branches.map((branch: any) => branch.data.diFenBranch)).size, 1);
    });
  });
});

describe("taiyi", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const question = '事业如何';

  test('四计积数使用对应名称，数段保留计算依据且不暴露旧兼容字段', async () => {
    for (const [scope, label] of [['year', '积年'], ['month', '积月'], ['day', '积日'], ['hour', '积时']] as const) {
      const taiyi = scope === 'year' ? { scope, year: 2025 } : { scope, date: currentTime };
      const result = await calculate('taiyi', { currentTime, question, taiyi });
      const chart = result.data.chart;
      assert.equal(chart.accumulatedLabel, label);
      for (const field of ['accumulatedYears', 'yuan', 'ji']) assert.equal(Object.hasOwn(chart, field), false, `${scope}/${field}`);
      const steps = chart.evidenceAnalysis.calculationSteps;
      for (const removed of ['conditions', 'evidence', 'promptText']) assert.equal(removed in chart.evidenceAnalysis, false, `${scope}/${removed}`);
      assert.ok(chart.conditions.threeGates);
      assert.ok(chart.conditions.fiveGenerals);
      assert.ok(chart.conditions.yinYangHarmony);
      if (scope === 'day') {
        assert.equal(chart.conditions.fiveGenerals.hostGuestElementRelation.complete, true);
        assert.ok(chart.conditions.fiveGenerals.hostGuestElementRelation.dayNayin);
        assert.notEqual(chart.conditions.fiveGenerals.hostGuestElementRelation.relation, '未判定');
        assert.equal(chart.conditions.fiveGenerals.hostGuestElementRelation.usedForFiveGeneralsLaunch, false);
      } else {
        assert.equal(chart.conditions.fiveGenerals.hostGuestElementRelation.complete, false);
      }
      assert.equal(chart.evidenceAnalysis.sixteenGodFacts.length, 16);
      assert.ok(chart.evidenceAnalysis.conditionFacts.length > 0);
      assert.equal(steps.find((step) => step.key === 'taiyi:calculation:yuan')?.result, Math.ceil(chart.entryYears / 72));
      assert.equal(steps.find((step) => step.key === 'taiyi:calculation:ji')?.result, Math.ceil(chart.entryYears / 60));
      assert.match(result.prompt.text, /阳遁第?\s*\d+\s*局/);
      const followup = await reprompt({ method: 'taiyi', result, question: '继续问' });
      assert.match(followup.prompt.text, /继续问/);
    }
  });

  test('返回盘面、证据与模型资料不会共享可变引用', () => {
    const result = generateV2Taiyi({ scope: 'year', year: 2025 });
    const expected = structuredClone(result.evidenceAnalysis);
    (result.conditions.threeGates as any).status = '伪造';
    result.model.sources[0].title = '伪造';
    assert.deepEqual(result.evidenceAnalysis, expected);
    assert.notEqual(generateV2Taiyi({ scope: 'year', year: 2025 }).model.sources[0].title, '伪造');
  });

  test('1921 年计文昌对太乙定为对，盘面与提示词一致', async () => {
    const result = await calculate('taiyi', { currentTime, question, taiyi: { year: 1921 } });
    const chart = result.data.chart;
    const fiveGenerals = chart.conditions.fiveGenerals;
    assert.equal(fiveGenerals.wenChangRelationToTaiyi, '对');
    assert.deepEqual(fiveGenerals.relations.find((item) => item.kind === '文昌对'), {
      relation: '对', left: '文昌', leftPalace: 1, right: '太乙', rightPalace: 9, kind: '文昌对',
    });
    assert.equal(fiveGenerals.noGuestOppositionOrWenChangOpposition, false);
    assert.ok(chart.judgments.includes('对：文昌（第1宫）与太乙（第9宫）对冲成对。'));
    assert.match(result.prompt.text, /对（文昌[^）]+对宫对太乙[^）]+）/);
    assert.doesNotMatch(result.prompt.text, /格：文昌/);
  });

  test('保存四计后可追问，拒绝不一致盘面及范围', async () => {
    for (const scope of ['year', 'month', 'day', 'hour'] as const) {
      const taiyi = scope === 'year' ? { scope, year: 2025 } : { scope, date: currentTime };
      const saved = JSON.parse(JSON.stringify(await calculate('taiyi', { currentTime, question, taiyi })));
      saved.data.chart.evidenceAnalysis = { injected: '伪造证据' };
      const next = await reprompt({ method: 'taiyi', result: saved, question: '如何发展', prompt: { topicId: 'career', subtopicId: 'job-change', schools: ['zhuke', 'gongwei'], includeClassics: true } });
      for (const text of ['如何发展', '工作变动', '主客定算法', '宫位神将法', '经典依据']) assert.ok(next.prompt.text.includes(text));
      assert.doesNotMatch(next.prompt.text, /伪造证据/);
      for (const mutate of [
        (chart: any) => { chart.bureau = 999; },
        (chart: any) => { chart.conditions.threeGates.status = '伪造'; },
        (chart: any) => { chart.sixteenGods[0].god = '伪造'; },
      ]) {
        const altered = structuredClone(saved); mutate(altered.data.chart);
        await assert.rejects(() => reprompt({ method: 'taiyi', result: altered, question: '追问' }), /不一致/);
      }
      if (scope !== 'year') {
        const missing = structuredClone(saved); delete missing.data.input.date;
        await assert.rejects(() => reprompt({ method: 'taiyi', result: missing, question: '追问' }), /缺少原始起局时刻/);
      }
      const wrongScope = scope === 'year' ? 'monthly' : 'yearly';
      await assert.rejects(() => reprompt({ method: 'taiyi', result: saved, question: '追问', prompt: { scope: wrongScope } }));
    }
    for (const invalid of [{ scope: 'year' }, { scope: 'year', year: 2025, date: currentTime }, { scope: 'day', year: 2025 }, { scope: 'year', year: 2025, ganZhi: '甲子' }]) {
      await assert.rejects(() => calculate('taiyi', { currentTime, question, taiyi: invalid }));
    }
    const baseline = JSON.parse(readFileSync(new URL('../fixtures/prompt-capabilities-baseline.json', import.meta.url), 'utf8'));
    const original = baseline.promptCapabilities.find((item: any) => item.methodId === 'taiyi');
    assert.deepEqual(catalog.taiyi.topicIds, original.topicIds);
    assert.deepEqual(catalog.taiyi.subtopics, original.subtopics);
    const saved = JSON.parse(JSON.stringify(await calculate('taiyi', { currentTime, question, taiyi: { scope: 'year', year: 2025 } })));
    for (const [topicId, choices] of Object.entries(catalog.taiyi.subtopics)) for (const choice of choices as { id: string; label: string }[]) {
      const response = await reprompt({ method: 'taiyi', result: saved, question: '追问', prompt: { topicId, subtopicId: choice.id } });
      assert.ok(response.prompt.text.split('【解读选择】')[1].includes(choice.label));
    }
  });

  test('Worker HTTP 与 MCP 使用相同太乙盘面并支持原盘追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'taiyi' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { currentTime, question, taiyi: { scope: 'year', year: 2025 } };
    const response = await send('/api/calculate', { method: 'taiyi', input });
    assert.equal(response.status, 200);
    const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'taiyi', result: saved, question: '追问' })).status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'taiyi', arguments: input } });
    assert.equal(mcp.status, 200);
    assert.equal((await mcp.json()).result.structuredContent.data.chart.bureau, saved.data.chart.bureau);
  });

  test('历史太乙月计范围按历史北京历法日期标签切分节气边界并支持复问', async () => {
    const input = {
      currentTime: '1500-01-26T04:11:43.000Z',
      range: { start: '1500-01-26T04:11:43.000Z', end: '1500-01-26T04:13:43.000Z' },
      taiyi: { scope: 'month' as const },
      question: '比较 1500 年历史立春交节前后的月计分支',
    };
    const calculated = await calculate('taiyi', input);
    const data = calculated.data as {
      kind: string;
      status: string;
      branches: Array<{ startTimestamp: number; endTimestamp: number; chart: { dateTime: string } }>;
    };

    assert.equal(data.kind, 'range');
    assert.equal(data.status, 'conditional');
    assert.equal(data.branches.length, 2);
    assert.equal(data.branches[0]!.startTimestamp, Date.parse('1500-01-26T04:11:43.000Z'));
    assert.equal(data.branches[0]!.endTimestamp, Date.parse('1500-01-26T04:12:43.000Z'));
    assert.equal(data.branches[1]!.startTimestamp, Date.parse('1500-01-26T04:12:43.000Z'));
    assert.equal(data.branches[1]!.endTimestamp, Date.parse('1500-01-26T04:13:43.000Z'));

    const reprompted = await reprompt({
      method: 'taiyi',
      result: calculated,
      question: '请再次说明这两个太乙月计分支的切换点',
    });
    assert.ok(reprompted.prompt.text.includes('分支 1'));
    assert.ok(reprompted.prompt.text.includes('分支 2'));
  });

  test('零点回拨日光照结果排除间隙内次日事件，且间隙后昼夜状态准确', async () => {
    const calc = await calculate('calendar', {
      calendar: {
        kind: 'solar-illumination',
        time: { year: 2009, month: 10, day: 31, hour: 12, minute: 0, second: 0, timeZoneId: 'America/St_Johns', timezone: -2.5 },
        latitude: 0,
        longitude: -130.9,
      },
      question: '检查零点回拨日的日出日落与正午归属',
    });
    const res = (calc.data as {
      result: {
        kind: string;
        daylight: boolean;
        window: { intervals: Array<{ startUtcMs: number; endUtcMs: number }> };
        sunriseSunset: { crossings: Array<{ direction: string; utcTimestamp: number; localDateTime: string }> };
        civilTwilight: { crossings: Array<{ localDateTime: string }> };
        nauticalTwilight: { crossings: Array<{ localDateTime: string }> };
        astronomicalTwilight: { crossings: Array<{ localDateTime: string }> };
        apparentSolarNoons: Array<{ localDateTime: string }>;
      };
    }).result;

    assert.equal(res.kind, 'solar-illumination');
    assert.equal(res.window.intervals.length, 2);
    for (const group of [res.sunriseSunset, res.civilTwilight, res.nauticalTwilight, res.astronomicalTwilight]) {
      for (const crossing of group.crossings) {
        assert.ok(crossing.localDateTime.startsWith('2009-10-31'), `unexpected crossing ${crossing.localDateTime}`);
      }
    }
    assert.equal(res.sunriseSunset.crossings.filter((item) => item.localDateTime.startsWith('2009-11-01')).length, 0);
    assert.equal(res.sunriseSunset.crossings.length, 2);
    for (const noon of res.apparentSolarNoons) {
      assert.ok(noon.localDateTime.startsWith('2009-10-31'), `unexpected noon ${noon.localDateTime}`);
    }

    // 回拨间隙（2009-11-01 00:00:30 -2:30 = 02:30:30Z）不能按 2009-10-31 查询
    assert.throws(() => solarIllumination({
      timestamp: Date.parse('2009-11-01T02:30:30.000Z'),
      year: 2009,
      month: 10,
      day: 31,
      latitude: 0,
      longitude: -130.9,
      timezone: -2.5,
      timeZoneId: 'America/St_Johns',
    }), /当地民用日/);

    // 间隙结束后（2009-10-31 23:30:00 -3:30 = 03:00:00Z）日落已发生于间隙内，昼夜状态仍应为 false
    const lateNight = solarIllumination({
      timestamp: Date.parse('2009-10-31T23:30:00-03:30'),
      year: 2009,
      month: 10,
      day: 31,
      latitude: 0,
      longitude: -130.9,
      timezone: -3.5,
      timeZoneId: 'America/St_Johns',
    });
    assert.equal(lateNight.daylight, false);

    // solarNoons 传入离散区间时应过滤落在间隙内的正午
    const withFullOuterWindow = solarNoons(
      res.window.intervals[0]!.startUtcMs,
      res.window.intervals[1]!.endUtcMs,
      0,
      138.4,
      -2.5,
      'America/St_Johns',
    );
    assert.ok(withFullOuterWindow.some((noon) => noon.localDateTime.startsWith('2009-11-01')));
    const filteredByIntervals = solarNoons(
      res.window.intervals[0]!.startUtcMs,
      res.window.intervals[1]!.endUtcMs,
      0,
      138.4,
      -2.5,
      'America/St_Johns',
      res.window.intervals,
    );
    assert.equal(filteredByIntervals.length, 1);
    assert.equal(filteredByIntervals.some((noon) => noon.localDateTime.startsWith('2009-11-01')), false);
  });

  test('反推时辰持久化遇到配额或存储失败时降级为内存临时档案并继续开盘', () => {
    const originalWindow = (globalThis as Record<string, unknown>).window;
    const storageThrower = {
      get length() { return 0; },
      clear() {},
      key() { return null; },
      getItem() { return null; },
      removeItem() {},
      setItem() {
        const error = new Error('QuotaExceededError');
        error.name = 'QuotaExceededError';
        throw error;
      },
    };

    try {
      (globalThis as Record<string, unknown>).window = {
        localStorage: storageThrower,
        dispatchEvent() { return true; },
      };

      const basePerson = createDefaultPersonalCase({
        id: 'case-saved-1',
        name: '旧档案',
        year: '1992',
        month: '8',
        day: '16',
        isTemporary: false,
        timeIndex: -1,
      });
      const nextPatch = {
        ...basePerson,
        timeIndex: 4,
        birthHour: '',
        birthMinute: '',
        birthSecond: '',
        reverseSource: null,
      };

      const applied = applyShichenPatchWithPersistence(basePerson, nextPatch);
      assert.equal(applied.persisted, false);
      assert.equal(applied.caseId, undefined);
      assert.equal(applied.person.isTemporary, true);
      assert.equal(applied.person.id, 'temporary');
      assert.equal(applied.person.timeIndex, 4);
      assert.equal(applied.person.year, '1992');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
    }
  });
});
