import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import worker from '../../src/worker';
import { computeMinglu } from '../../src/systems/minglu/chart-cache';
import { renderQimenLifetime } from '../../src/systems/qimen-lifetime';
import { extractMingluDepth } from '../../src/systems/minglu/synthesis';
import { buildMingluExplicitTopicDimension, buildMingluQuestionTopicLens } from '../../src/systems/minglu/topic-synthesis';
import { buildFortuneTopicLens } from '../../src/systems/fortune/topic-focus';
import { createHash } from 'node:crypto';
import { packRepromptToken } from '../../src/core/compact';
import { type StaticDatasetName } from '../../src/data/loaders/static-data';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { BAZI_COMPACT_TIMING_HEADING } from '../../src/systems/bazi';
import { renderMingluPrompt } from '../../src/systems/minglu';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { localStaticDataset } from '../../src/systems/static-data-local';
import { cpuPercentiles, formatPercentiles } from './cpu-percentiles';
import { readFile } from 'node:fs/promises';
import { domainErrorBodySchema } from '../../src/core/domain-error';
import { type QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';

describe("minglu", () => {
  const exactBirth = {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };

  test('minglu 聚合八字、紫微、西洋星盘与八宅并生成分节 Markdown 与提示词', async () => {
    const result = await calculate('minglu', {
      question: '请综合整理我的命录资料。',
      birth: exactBirth,
      gender: 'female',
      referenceTime: '2026-06-15T04:00:00Z',
      location: { latitude: 39.9, longitude: 116.4, locationName: '北京' },
      house: { kind: 'mountain', sitMountain: '子' },
      prompt: { topic: 'career', detailMode: 'full' },
    });
    assert.equal(result.method, 'minglu');
    assert.ok(result.data.bazi);
    assert.ok(result.data.ziwei);
    assert.ok(result.data.astrolabe);
    assert.ok(result.data.bazhai);
    assert.deepEqual(result.data.omitted, []);
    assert.equal(result.data.sections.length, 4);
    assert.ok(result.data.crossSynthesis);
    assert.equal(result.data.crossSynthesis.dimensions.length, 4);
    assert.match(result.data.crossSynthesis.dimensions.find(({ id }) => id === 'timing').astrolabeFocus, /年小限/);
    assert.ok(result.data.crossSynthesis.baziZiweiCorroboration);
    assert.ok(result.data.matchedGlossary.length > 0);
    assert.match(result.data.markdown, /^# 命录综合资料/m);
    assert.match(result.prompt.text, /【跨体系同题合参对照/);
    assert.match(result.prompt.text, /【盘面命中核心术语释义/);
    assert.match(result.prompt.text, /事业与职业路径/);
    assert.match(result.prompt.text, /【局势要点】/);

    const followed = await reprompt({
      method: 'minglu',
      result: JSON.parse(JSON.stringify(result)),
      question: '改看财富配置',
      prompt: { topic: 'wealth', detailMode: 'compact' },
    });
    assert.match(followed.prompt.text, /财富与资源配置/);

    const tampered = JSON.parse(JSON.stringify(result));
    tampered.data.omitted.push({ system: '伪造', reason: '测试' });
    await assert.rejects(() => reprompt({ method: 'minglu', result: tampered, question: '追问' }), /不一致/);
  });

  test('minglu 在未知时辰或缺少经纬度时不虚构星盘并明确记录未计算原因', async () => {
    const result = await calculate('minglu', {
      question: '时辰未知如何查看？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'male',
    });
    assert.ok(result.data.bazi);
    assert.ok(result.data.ziwei);
    assert.equal(result.data.astrolabe, null);
    assert.ok(result.data.omitted.some((item: { system: string }) => item.system === '西洋星盘'));
    assert.match(result.prompt.text, /未计算项目与原因/);
  });

  test('minglu 通过 Worker HTTP 与 MCP 返回一致结果并支持追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } };
    const payload = {
      question: '总览',
      birth: exactBirth,
      gender: 'female',
      location: { latitude: 39.9, longitude: 116.4 },
    };
    const httpRes = await worker.fetch(new Request('https://local/api/calculate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'minglu', input: payload }),
    }), env);
    assert.equal(httpRes.status, 200);
    const httpJson = await httpRes.json() as { method: string; data: { markdown: string } };
    assert.equal(httpJson.method, 'minglu');
    assert.match(httpJson.data.markdown, /八字资料/);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createServer(['minglu']);
    const client = new Client({ name: 'minglu-test', version: '1' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const toolRes = await client.callTool({ name: 'minglu', arguments: payload });
      assert.equal(toolRes.isError, undefined);
      const followRes = await client.callTool({ name: 'reprompt', arguments: { method: 'minglu', result: toolRes.structuredContent, question: '继续' } });
      assert.equal(followRes.isError, undefined);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test('minglu 在南半球出生时补充节令寒暖对照说明，北半球默认不变', async () => {
    const south = await calculate('minglu', {
      question: '南半球季节怎么看？',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 10 },
      gender: 'male',
      location: { latitude: -33.8688, longitude: 151.2093, locationName: '悉尼' },
    });
    assert.match(south.data.southernHemisphereNote, /巳月.*对应季节月令约为亥月/);
    assert.match(south.prompt.text, /【南半球节令对照说明】/);
  });

  const birth = {
    year: 1990, month: 5, day: 15, timezone: 8,
    clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
  } as const;
  const location = { latitude: 39.9, longitude: 116.4, locationName: '北京' };
  const referenceTime = '2026-06-15T04:00:00Z';
  const fullInput = {
    question: '请综合全量体系看本命特征',
    gender: 'male',
    birth,
    location,
    referenceTime,
    include: { all: true },
  } as const;
  const allSections = ['bazi', 'ziwei', 'astrolabe', 'bazhai', 'qizheng', 'qimen-lifetime', 'vedic', 'suyao', 'human-design', 'maya'];
  const allPairs = ['astro-trinity', 'bazi-qimen', 'human-design-astrolabe', 'vedic-suyao'];

  test('minglu 全算十体系，透传规则并按真实出生瞬时生成同源互证', async () => {
    const result = await calculate('minglu', {
      ...fullInput,
      baziRules: { yearBoundary: 'lunar-new-year', includeExtraPalaces: false },
      ziweiRules: { algorithm: 'zhongzhou' },
      astroOptions: { houseSystem: 'whole_sign' },
      qizhengOptions: { mingGongMethod: 'ascendant', nodeModel: 'mean' },
      qimenJuMethod: 'zhirun',
      prompt: { detailMode: 'full' },
    });
    const { data, prompt } = result;
    assert.deepEqual(data.omitted, []);
    assert.deepEqual(data.sections.map((section) => section.id), allSections);
    assert.equal(data.bazi.input.rules?.yearBoundary, 'lunar-new-year');
    assert.equal(data.bazi.chart?.extraPalaces, undefined);
    assert.equal(data.ziwei && 'basis' in data.ziwei && data.ziwei.basis.rules.algorithm, 'zhongzhou');
    assert.equal(data.astrolabe?.basis.houseSystem, 'whole_sign');
    assert.equal(data.qizheng?.input.options?.nodeModel, 'mean');
    assert.match(data.qizheng?.mingDu.method ?? '', /ASC/);
    assert.deepEqual(data.qizheng?.input.flow, { kind: 'instant', at: referenceTime });
    assert.ok(data.qizheng?.timeLords);
    assert.equal(data.qimenLifetime?.input.juMethod, 'zhirun');
    assert.deepEqual(data.crossSynthesis.pairedCorroborations.map((pair) => pair.id).sort(), allPairs);
    assert.equal(data.crossSynthesis.pairedCorroborations.find((pair) => pair.id === 'astro-trinity')?.systems.length, 3);
    assert.equal(data.crossSynthesis.pairedCorroborations.find((pair) => pair.id === 'vedic-suyao')?.items[0].kind, 'corroboration');
    assert.ok(data.crossSynthesis.baziZiweiCorroboration);
    assert.equal(data.crossSynthesis.dimensions.length, 4);
    const temperament = data.crossSynthesis.dimensions[0];
    assert.ok(temperament.vedicFocus && temperament.suyaoFocus && temperament.humanDesignFocus && temperament.mayaFocus);
    const timingDim = data.crossSynthesis.dimensions[3];
    assert.equal(timingDim?.id, 'timing');
    assert.ok(timingDim?.qizhengFocus && timingDim?.vedicFocus && timingDim?.suyaoFocus && timingDim?.humanDesignFocus && timingDim?.mayaFocus);
    const terms = data.matchedGlossary.map(({ term }) => term);
    for (const term of ['外格', '命度', '洞微大限', '年命落宫', '恒星黄道', '纳沙特拉', 'D9九分盘', '农历宿与天文真宿', '内在权威', '卓尔金Kin', '波符']) {
      assert.ok(terms.includes(term), term);
    }
    assert.ok(!terms.includes('三垣'));
    for (const section of data.sections) assert.ok(data.markdown.includes(section.title));
    assert.match(prompt.text, /【同源互证】/);
    assert.match(prompt.text, /回归太阳黄经同源核验/);
    assert.match(prompt.text, /七政四余：命宫.+?宫（命主.+?，度主.+?）/);
    assert.match(prompt.text, /奇门终身局：[阴阳]遁\d+局（值符[^、]+、值使[^）]+）/);
  });

  test('minglu 农历精确出生统一到同一公历与历史夏令时校正后的瞬时', async () => {
    const result = await calculate('minglu', {
      ...fullInput,
      birth: { ...birth, month: 4, day: 21, calendar: 'lunar', applyChinaDst: true },
    });
    const { data } = result;
    const utc = '1990-05-15T05:30:00.000Z';
    assert.deepEqual(data.sections.map((section) => section.id), allSections);
    assert.equal(data.bazi.chart?.basis.utcTimestamp, Date.parse(utc));
    assert.equal(data.astrolabe?.basis.utcDateTime, utc);
    assert.equal(data.qizheng?.basis.utcTimestamp, Date.parse(utc));
    assert.equal(data.qimenLifetime?.basis.birthTimestamp, Date.parse(utc));
    assert.equal(data.vedic?.basis.utcDateTime, utc);
    assert.equal(data.suyao?.person1.utcDateTime, utc);
    assert.equal(data.humanDesign?.basis.natalUtcIso, utc);
    assert.equal(data.maya?.inputDate, '1990-05-15');
    assert.equal(data.bazhai?.input.person?.month, 5);
    assert.deepEqual(data.crossSynthesis.pairedCorroborations.map((pair) => pair.id).sort(), allPairs);
    assert.match(result.prompt.text, /出生时间校正/);
  });

  test('命录西占年小限在历史夏令时原民用生日切换', async () => {
    const date = { year: 1990, month: 7, day: 12, clock: { kind: 'exact', hour: 0, minute: 30, second: 0 } } as const;
    for (const [referenceTime, ageYears, house] of [
      ['2026-07-11T23:45:00+08:00', 35, 12],
      ['2026-07-12T00:30:00+08:00', 36, 1],
    ] as const) {
      const beforeOrAt = await Promise.all([
        { timezone: 8, applyChinaDst: true }, { timeZoneId: 'Asia/Shanghai' },
      ].map((zone) => calculate('minglu', {
        question: '年小限如何？', birth: { ...date, ...zone }, gender: 'male', location, referenceTime, include: { astrolabe: true },
      })));
      for (const { data } of beforeOrAt) {
        assert.equal(data.astrolabe?.basis.utcDateTime, '1990-07-11T15:30:00.000Z');
        const profection = data.astrolabe?.flow?.profection;
        assert.equal(profection?.status, 'calculated');
        assert.equal(profection.ageYears, ageYears);
        assert.equal(profection.annual.house, house);
      }
    }
  });

  test('minglu 未知时辰保留区间大运，宿曜和玛雅历用出生日期计算', async () => {
    const input = {
      ...fullInput,
      referenceTime: undefined,
      location: undefined,
      birth: { ...birth, month: 4, day: 21, calendar: 'lunar', clock: { kind: 'unknown' } },
    } as const;
    const { data } = await calculate('minglu', input);
    assert.equal(data.bazi.chart, null);
    assert.ok(data.bazi.unknown?.approximateFortune);
    assert.deepEqual(data.sections.map((section) => section.id), ['bazi', 'ziwei', 'bazhai', 'suyao', 'maya']);
    assert.deepEqual(data.omitted.map(({ system }) => system), ['西洋星盘', '七政四余', '奇门终身局', '印度占星', '人类图']);
    assert.equal(data.suyao?.person1.solarDate, '1990-05-15');
    assert.equal(data.suyao?.person1.clockProvided, false);
    assert.equal(data.maya?.inputDate, '1990-05-15');
    assert.ok(data.matchedGlossary.some(({ term }) => term === '三柱降级'));
    assert.deepEqual(data.crossSynthesis.pairedCorroborations, []);

    const shichen = await calculate('minglu', { ...input, birth: { ...birth, clock: { kind: 'shichen', index: 7 } } });
    assert.equal(shichen.data.suyao?.person1.clockProvided, false);
    assert.equal(shichen.data.maya?.kin, data.maya?.kin);
    const range = await calculate('minglu', {
      ...input, birth: undefined,
      birthRange: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T15:00:00+08:00' },
    });
    assert.equal(range.data.suyao, null);
    assert.equal(range.data.maya, null);
    assert.match(range.data.omitted.find(({ system }) => system === '玛雅历')?.reason ?? '', /birthRange/);
  });

  test('minglu 支持自选体系与无经纬度的人类图', async () => {
    const { data } = await calculate('minglu', {
      ...fullInput, location: undefined,
      birth: { ...birth, timeStandard: 'true-solar', longitude: 116.4 },
      include: { ziwei: false, bazhai: false, qimenLifetime: true, humanDesign: true },
    });
    assert.deepEqual(data.sections.map((section) => section.id), ['bazi', 'qimen-lifetime', 'human-design']);
    assert.deepEqual(data.omitted.map(({ system }) => system), ['紫微斗数', '西洋星盘', '八宅命卦']);
    assert.equal(data.humanDesign?.input.birth.coordinateAccuracy, 'unspecified');
    assert.equal(data.humanDesign?.input.birth.latitude, 0);
    assert.equal(data.humanDesign?.input.birth.longitude, 116.4);
    assert.equal(data.humanDesign?.input.birth.useTrueSolarTime, true);
    assert.deepEqual(data.crossSynthesis.pairedCorroborations.map((pair) => pair.id), ['bazi-qimen']);

    const civil = await calculate('minglu', { ...fullInput, location: undefined, include: { all: true, maya: false } });
    assert.equal(civil.data.humanDesign?.input.birth.longitude, 0);
    assert.ok(civil.data.omitted.some(({ system }) => system === '印度占星'));
    assert.equal(civil.data.maya, null);
  });

  test('minglu 追问重建全部结果并拒绝新体系或 omitted 篡改', async () => {
    const result = await calculate('minglu', fullInput);
    const follow = (saved: typeof result) => reprompt({
      method: 'minglu', result: saved, question: '重点对比本命月宿与职业',
      prompt: { detailMode: 'full', topic: 'career' },
    });
    const rebuilt = await follow(JSON.parse(JSON.stringify(result)));
    assert.match(rebuilt.prompt.text, /事业与职业路径/);
    assert.match(rebuilt.prompt.text, /【同源互证】/);
    assert.match(rebuilt.prompt.text, /十、玛雅历资料/);
    for (const key of ['vedic', 'suyao', 'humanDesign', 'maya', 'omitted'] as const) {
      const saved = JSON.parse(JSON.stringify(result));
      if (key === 'omitted') saved.data.omitted.push({ system: '伪造', reason: '测试' });
      else saved.data[key].input.tampered = true;
      await assert.rejects(() => follow(saved), /不一致/, key);
      if (key !== 'omitted') {
        delete saved.data[key];
        await assert.rejects(() => follow(saved), /不一致/, key);
      }
    }
  });

  test('minglu 在 referenceTime 超出印占星历上限时优雅跳过印占而不崩溃', async () => {
    const { data } = await calculate('minglu', {
      ...fullInput,
      referenceTime: '2105-01-01T00:00:00Z',
      include: { all: true },
    });
    assert.equal(data.vedic, null);
    assert.ok(data.omitted.some(({ system, reason }) => system === '印度占星' && reason.includes('1900–2100')));
    assert.ok(data.bazi);
  });

  test('P2 #25 & Fix D: 命录健康主题不出现命宫宫，奇门终身局秒级轮转保持字节一致且跨立春正确刷新', async () => {
    const healthRes = await calculate('minglu', {
      ...fullInput,
      include: { ziwei: true },
      prompt: { topic: 'health' },
    });
    const healthDim = healthRes.data.crossSynthesis.dimensions.find((d) => d.id === 'health');
    assert.ok(healthDim?.ziweiFocus);
    assert.equal(healthDim.ziweiFocus.includes('命宫宫'), false, `不应出现命宫宫：${healthDim.ziweiFocus}`);

    // Fix D: 同日 +1s 轮转命中缓存模板并直接替换提示词时间，与完整重渲字节一致
    const source = {
      birth,
      gender: 'male' as const,
      include: { ziwei: false, astrolabe: false, bazhai: false, qimenLifetime: true },
    };
    const t1 = '2026-06-15T04:00:00.000Z';
    const t2 = '2026-06-15T04:00:01.000Z';
    const q = '2026年事业如何？';
    const first = await computeMinglu(source, q, undefined, t1);
    const second = await computeMinglu(source, q, undefined, t2);
    const freshSecond = renderQimenLifetime(second.qimenLifetimeResult!.data, q, undefined, t2, second.timingMode);
    assert.equal(second.qimenLifetimeResult!.prompt.text, freshSecond.text);
    assert.equal(first.qimenLifetimeResult!.prompt.text, second.qimenLifetimeResult!.prompt.text);
    assert.doesNotMatch(second.qimenLifetimeResult!.prompt.text, /提示词时间/);

    // 跨立春边界（2026-02-04 04:02:08+08:00 = 2026-02-03T20:02:08Z）必须失效并重新计算流年
    const beforeLichun = '2026-02-03T20:00:00.000Z';
    const afterLichun = '2026-02-03T20:05:00.000Z';
    const qNow = '原盘总览';
    const pre = await computeMinglu(source, qNow, undefined, beforeLichun);
    const post = await computeMinglu(source, qNow, undefined, afterLichun);
    assert.equal(post.qimenLifetimeResult!.prompt.text,
      renderQimenLifetime(post.qimenLifetimeResult!.data, qNow, undefined, afterLichun, post.timingMode).text);
    assert.notEqual(pre.qimenLifetimeResult!.prompt.text.replace(beforeLichun, afterLichun),
      post.qimenLifetimeResult!.prompt.text);
  });

  describe('minglu fortune topic adaptation', () => {
    const birth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
      timezone: 8,
    };
    const location = { latitude: 39.9, longitude: 116.4, locationName: '北京' };
    const referenceTime = '2026-06-15T04:00:00Z';

    test('minglu 全部 6 个显式主题扩展至 10 体系字段聚合且满足未成年人护栏与 10ms 铁律', async () => {
      const source = {
        birth,
        gender: 'male' as const,
        location,
        referenceTime,
        house: { kind: 'mountain' as const, sitMountain: '子' as const },
        include: { all: true as const },
      };
      const computed = await computeMinglu(source, '综合命录', undefined, referenceTime, 'auto');
      const depth = extractMingluDepth(computed);

      const topics = ['career', 'wealth', 'relationships', 'family', 'health', 'timing'] as const;
      const start = performance.now();
      for (const topic of topics) {
        const dim = buildMingluExplicitTopicDimension(computed, topic, depth, false);
        assert.ok(dim, `${topic} 应生成显式主题维度`);
        assert.equal(dim.id, topic);
        assert.ok(dim.baziFocus, `${topic} 缺少八字焦点`);
        assert.ok(dim.ziweiFocus, `${topic} 缺少紫微焦点`);
        assert.ok(dim.astrolabeFocus, `${topic} 缺少星盘焦点`);
        assert.ok(dim.qizhengFocus || topic === 'timing', `${topic} 缺少七政焦点`);
        assert.ok(dim.qimenFocus, `${topic} 缺少奇门焦点`);
        assert.ok(dim.vedicFocus, `${topic} 缺少印占焦点`);
        assert.ok(dim.suyaoFocus, `${topic} 缺少宿曜焦点`);
        assert.ok(dim.humanDesignFocus, `${topic} 缺少人类图焦点`);
        assert.ok(dim.mayaFocus, `${topic} 缺少玛雅焦点`);
        if (topic !== 'timing') assert.ok(dim.bazhaiFocus, `${topic} 缺少八宅焦点`);
      }
      const elapsedMs = performance.now() - start;
      assert.ok(elapsedMs < 10, `6 主题纯内存聚合应 < 10ms，实际 ${elapsedMs.toFixed(2)}ms`);

      const careerDim = buildMingluExplicitTopicDimension(computed, 'career', depth, false)!;
      assert.match(careerDim.vedicFocus!, /D10/);
      const wealthDim = buildMingluExplicitTopicDimension(computed, 'wealth', depth, false)!;
      assert.match(wealthDim.vedicFocus!, /D4/);
      const familyDim = buildMingluExplicitTopicDimension(computed, 'family', depth, false)!;
      assert.match(familyDim.vedicFocus!, /D4/);
      assert.match(familyDim.vedicFocus!, /D7/);
      const healthDim = buildMingluExplicitTopicDimension(computed, 'health', depth, false)!;
      assert.match(healthDim.vedicFocus!, /D24/);
      const relDim = buildMingluExplicitTopicDimension(computed, 'relationships', depth, false)!;
      assert.match(relDim.vedicFocus!, /D9/);

      const minorRel = buildMingluExplicitTopicDimension(computed, 'relationships', depth, true)!;
      assert.doesNotMatch(JSON.stringify(minorRel), /夫妻宫|妻妾|婚恋|配偶|夫星|妻星/u);
    });

    test('命录针对学业、法务和健康输出紧凑专轴，泛问省略专轴并可追问', async () => {
      const baseInput = {
        question: '请综合整理我的命盘结构。',
        birth,
        gender: 'female' as const,
        location,
        referenceTime,
        include: { all: true as const },
      };
      const savedOverview = await calculate('minglu', baseInput);
      assert.doesNotMatch(savedOverview.prompt.text, /专轴\(|问事专轴/u);

      const computed = await computeMinglu(
        { birth, gender: 'female', location, referenceTime, include: { all: true } },
        baseInput.question,
        undefined,
        referenceTime,
        'auto',
      );
      assert.equal(buildMingluQuestionTopicLens(computed, '请综合分析命盘特点', false, 'compact'), '');

      const questions: Array<[string, RegExp]> = [
        ['今年考研升学考证能顺利上岸吗？', /学业考运/],
        ['近期遇合同纠纷官司维权怎么应对？', /法务契约/],
        ['最近睡眠与身体健康状态如何？', /身心健康/],
      ];

      const t0 = performance.now();
      for (const [q, labelRe] of questions) {
        const compactLens = buildMingluQuestionTopicLens(computed, q, false, 'compact');
        const fullLens = buildMingluQuestionTopicLens(computed, q, false, 'full');
        assert.match(compactLens, labelRe, q);
        assert.match(fullLens, labelRe, q);
        assert.ok(compactLens.split('\n').length <= 1, `compact 应保持单行精炼: ${compactLens}`);
        assert.ok(fullLens.split('\n').length <= 2, `full 应控制在 1-2 行: ${fullLens}`);
      }
      const elapsedMs = performance.now() - t0;
      assert.ok(elapsedMs < 10, `11 问事专轴构建应 < 10ms，实际 ${elapsedMs.toFixed(2)}ms`);

      const minorLens = buildMingluQuestionTopicLens(computed, '和同桌朋友关系怎样？', true, 'full');
      assert.doesNotMatch(minorLens, /夫妻宫|妻妾|婚恋|配偶/u);

      // 追问切换非总览专题与问事专轴：不得篡改 data.crossSynthesis
      const savedBefore = JSON.stringify(savedOverview.data.crossSynthesis);
      const followupAcademic = await reprompt({
        method: 'minglu',
        result: JSON.parse(JSON.stringify(savedOverview)),
        question: '今年考研考证和学业运势如何？',
        prompt: { topic: 'overview', detailMode: 'compact' },
      });
      assert.match(followupAcademic.prompt.text, /专轴\(学业考运\)/);
      assert.equal(JSON.stringify(savedOverview.data.crossSynthesis), savedBefore);

      const followupWealth = await reprompt({
        method: 'minglu',
        result: JSON.parse(JSON.stringify(savedOverview)),
        question: '再看看财富配置',
        prompt: { topic: 'wealth', detailMode: 'compact' },
      });
      assert.match(followupWealth.prompt.text, /财富与资源配置/);
    });

    test('fortune 纯通用运势 0 增字，专题模式支持因子优先排序、窗口提炼、未成年护栏与 savedFields 兼容', async () => {
      const generalDaily = await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: 19 },
        birth,
        gender: 'female',
        location,
        question: '今日整体运势如何？',
      });
      assert.doesNotMatch(generalDaily.prompt.text, /【问事专轴聚焦/u);
      assert.equal(buildFortuneTopicLens(generalDaily.data, '今日整体运势如何？', undefined, false), null);

      // 日运问感情（显式 + 问句自动识别）
      const loveDaily = await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: 19 },
        birth,
        gender: 'female',
        location,
        question: '今天适合约会沟通感情或表白吗？',
        prompt: { topic: 'relationship' },
      });
      assert.match(loveDaily.prompt.text, /【问事专轴聚焦·感情人际】/u);
      assert.match(loveDaily.prompt.text, /- 专题优选窗口：/u);

      // 月运问财运（由 question 自动解析）
      const wealthMonthly = await calculate('fortune', {
        scope: 'monthly',
        target: { year: 2026, month: 11 },
        birth,
        gender: 'female',
        location,
        question: '这个月理财投资财运与签约回款怎么样？',
      });
      assert.match(wealthMonthly.prompt.text, /【问事专轴聚焦·财富资源】/u);
      assert.match(wealthMonthly.prompt.text, /日\(/u);

      // 年运问事业
      const careerYearly = await calculate('fortune', {
        scope: 'yearly',
        target: { year: 2026 },
        birth,
        gender: 'female',
        location,
        question: '今年升职和跳槽事业发展怎么样？',
        prompt: { topic: 'career' },
      });
      assert.match(careerYearly.prompt.text, /【问事专轴聚焦·事业工作】/u);
      assert.match(careerYearly.prompt.text, /月\(/u);

      // 验证 compact 截断 7 条时，低绝对值但专题命中的因子不会被截断丢弃
      const synthetic = structuredClone(generalDaily.data);
      synthetic.overview.scoreFactors = [
        ...Array.from({ length: 8 }, (_, idx) => ({
          label: `通用高分干扰因子${idx + 1}`,
          category: 'almanac' as const,
          impact: idx % 2 === 0 ? -(6 - idx * 0.2) : (5 - idx * 0.2),
          sentiment: (idx % 2 === 0 ? 'caution' : 'positive') as 'caution' | 'positive',
          detail: '通用背景描述。',
        })),
        {
          label: '紫微流日化禄入「财帛宫」',
          category: 'ziwei' as const,
          impact: 0.8,
          sentiment: 'positive' as const,
          detail: '财帛宫得禄主进财机会。',
        },
      ];
      const t0 = performance.now();
      const lens = buildFortuneTopicLens(synthetic, '最近财运和回款如何？', { topic: 'wealth' }, false)!;
      const prioritized = lens.prioritizeFactors(synthetic.overview.scoreFactors, synthetic.overview.overallScore);
      const elapsedMs = performance.now() - t0;
      assert.ok(elapsedMs < 10, `buildFortuneTopicLens 应 < 10ms，实际 ${elapsedMs.toFixed(2)}ms`);
      assert.ok(
        prioritized.some((f) => f.label.includes('财帛宫')),
        'compact 截断前 7 条时应优先保留专题直接命中的低分值因子',
      );

      // 未成年人护栏
      const minorRel = await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 12, day: 5 },
        birth: { year: 2015, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
        gender: 'female',
        question: '今天和同学朋友相处关系如何？',
        prompt: { topic: 'relationship' },
      });
      assert.match(minorRel.prompt.text, /【问事专轴聚焦·同伴人际】/u);
      assert.doesNotMatch(minorRel.prompt.text, /夫妻宫|婚恋|配偶|桃花/u);

      // promptForSavedFortune 100% 兼容追问切换专题
      const savedFollowup = await reprompt({
        method: 'fortune',
        result: JSON.parse(JSON.stringify(generalDaily)),
        question: '如果改问今天适合出行签约做决定吗？',
        prompt: { topic: 'decision' },
      });
      assert.match(savedFollowup.prompt.text, /【问事专轴聚焦·(?:决策出行|出行决策)】/u);
    });
  });
});

describe("minglu determinism and budget", () => {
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

  test('Minglu shares an exact outer-transit scan between the Western chart and timing digest', async (t) => {
    const source = {
      birth: { ...birth, clock: { ...birth.clock, kind: 'exact' as const } },
      gender: 'male' as const, location, include: { astrolabe: true, bazhai: false, ziwei: false },
    };
    const question = '未来三年事业如何？';
    const clock = '2031-07-13T02:27:06.123Z';
    const jd = timestampToJulianDay(Date.parse(clock));
    const position = embeddedEphemeris.position.bind(embeddedEphemeris);
    let calls = 0;
    t.mock.method(embeddedEphemeris, 'position', (...args: Parameters<typeof position>) => {
      if (args[0] === 'jupiter' && args[1] === jd) calls++;
      return position(...args);
    });
    const computed = await computeMinglu(source, question, undefined, clock);
    assert.match(computed.astrolabeResult!.prompt.text, /【推运参考】\n当期外行星落座/u);
    assert.ok(calls > 0);
    const scanned = calls;
    const options = { detailMode: 'compact' } as const;
    const rendered = renderMingluPrompt(source, computed, question, options);
    assert.match(rendered.prompt.text, /  - 过境：/u);
    assert.equal(calls, scanned);
    const followup = '未来三年工作走向？';
    assert.match(renderMingluPrompt(source, computed, followup, options).prompt.text, /  - 过境：/u);
    assert.equal(calls, scanned);
  });

  test('Minglu full results and replays retain their serialized baselines across clocks and timing modes', async (t) => {
    const cases = [
      ['compact', 'auto', '2026-06-15T04:00:00.001Z', undefined, '今年事业如何',
        'af50db74800d45b5f3903ea1ac9f97a8cdfe51f99792a01616303ce1907447c4', 'e625643be23abaee8c747ae6c84963e658758c007a735d9cb58708cc81ca8b33'],
      ['compact', 'natal', '2026-06-15T04:00:00.017Z', undefined, '未来三年事业规划',
        '8417f7efe6968766cf2114e679f5568e09a7f9136780914b3efb25ab5717503f', '8bf3568b341c29e08d8e23072b18020ee2b02382d8bc3e704ff0efc78b8de382'],
      ['full', 'auto', '2026-06-15T04:00:01Z', '2026-06-15T04:00:00Z', '未来三年事业规划',
        'c6c5fd6cdce36f1e98cc2516db4e134c80f5a97f84370c6e5f28ec282ad16db0', '55a93fa079b075bcf1eb45e8cf411db8058802c09a3dc3d56176d055c4a129c3'],
      ['compact', 'days', '2026-06-15T04:00:02Z', '2027-03-18T04:05:08Z', '2028年和2030年事业如何',
        'b24518d7b6df2f06a9522645d15bee8c175d704b3c34d14dd251fc72bfa356fd', 'd9c3dd6a966cc2ab6b7425f7fd423fda2ee2c9a5928b63c927043a63ce112c32'],
    ] as const;
    const input = { birth: { ...birth, month: 5, timezone: undefined, timeZoneId: 'Asia/Shanghai', clock: { ...birth.clock, hour: 14, minute: 30 } },
      location: { latitude: 31.2, longitude: 121.5 }, gender: 'female', include: { all: true } };
    const rawHash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    // Round non-integer floats to 8 decimal places so 1-ULP libm trig differences between x86_64 and ARM64 do not break cross-platform baselines.
    const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value, (_key, item) => (
      typeof item === 'number' && Number.isFinite(item) && !Number.isInteger(item) ? Number(item.toFixed(8)) : item
    ))).digest('hex');
    const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
    const calculationSamples: number[] = [];
    const replaySamples: number[] = [];
    for (const [detailMode, timingMode, clock, referenceTime, question, initialHash, replayHash] of cases) {
      let firstRawResultHash: string | undefined;
      let firstRawReplayHash: string | undefined;
      for (let i = 0; i < 9; i++) {
        const startCalculation = cpuUsage();
        const result = await calculate('minglu', { ...input, question, currentTime: clock, referenceTime, prompt: { detailMode } }, undefined, { timingMode });
        const calculation = cpuUsage(startCalculation);
        const startReplay = cpuUsage();
        const replay = await reprompt({ method: 'minglu', result, question: '未来三年和2030年事业如何', currentTime: '2029-04-15T04:00:00Z' }, undefined, { timingMode });
        const replayCpu = cpuUsage(startReplay);
        const currentRawResultHash = rawHash(result);
        const currentRawReplayHash = rawHash(replay);
        firstRawResultHash ??= currentRawResultHash;
        firstRawReplayHash ??= currentRawReplayHash;
        assert.equal(currentRawResultHash, firstRawResultHash);
        assert.equal(currentRawReplayHash, firstRawReplayHash);
        assert.equal(hash(result), initialHash);
        assert.equal(hash(replay), replayHash);
        if (i) {
          calculationSamples.push((calculation.user + calculation.system) / 1_000);
          replaySamples.push((replayCpu.user + replayCpu.system) / 1_000);
        }
      }
    }
    const scope = process.threadCpuUsage ? 'main-thread CPU' : 'process CPU';
    t.diagnostic(`Minglu deterministic calculations, ${calculationSamples.length} warm samples, ${scope} ${formatPercentiles(cpuPercentiles(calculationSamples))}`);
    t.diagnostic(`Minglu verified replays, ${replaySamples.length} warm samples, ${scope} ${formatPercentiles(cpuPercentiles(replaySamples))}`);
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

  describe('minglu and qizheng reprompt verification', () => {
    const currentTime = '2026-06-15T04:00:00Z';
    const followup = { question: '新问题', currentTime };
    const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', status: 400 };
    const auckland = { year: 1990, month: 6, day: 15, hour: 11, minute: 15, second: 0, timeZoneId: 'Pacific/Auckland' };

    function replay(result: { method: string }) {
      return reprompt({ ...followup, method: result.method, result });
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
      test(`UTC-12 BaZi–Ziwei ${clock.kind} rejects forged corroboration, alignment, and chart data`, async () => {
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
        assert.ok((await replay(result)).prompt.text.includes(followup.question));
        await assert.rejects(replay(archive), tampered);
        if (clock.kind === 'exact') {
          const untimed = structuredClone(result);
          delete untimed.data.corroboration!.timing;
          await assert.rejects(replay(untimed), tampered);
        }

        const forged = structuredClone(archive);
        forged.data.corroboration!.crossSystemBalance.tensions.at(-1)!.ziweiSignal = '伪造互证';
        await assert.rejects(replay(forged), tampered);
        const misaligned = structuredClone(result);
        const savedAlignment = misaligned.data.alignment;
        if (savedAlignment.kind === 'exact') savedAlignment.timestamp += 1000;
        else savedAlignment.candidates[candidateIndex!].startTimestamp += 1000;
        await assert.rejects(replay(misaligned), tampered);

        const wrongChart = structuredClone(result);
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
          assert.match(single.data.sections[0].markdown, /【八字命盘概况】/u);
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

    test('命录全本换题后，五个主题章节与按新题首次生成一致', async () => {
      const source = {
        birth: { year: 1990, month: 6, day: 15, timezone: 8,
          clock: { kind: 'exact', hour: 11, minute: 15, second: 0 } },
        gender: 'male', location: { latitude: 31.2, longitude: 121.5 }, referenceTime: currentTime,
        house: { kind: 'mountain', sitMountain: '子' }, include: { all: true },
      } as const;
      const prompt = { detailMode: 'full' } as const;
      const oldQuestion = '今年升职跳槽的事业机会如何？';
      const question = '今年找对象、谈恋爱的感情运势怎么样？';
      const original = await calculate('minglu', { ...source, currentTime, prompt, question: oldQuestion });
      const fresh = await calculate('minglu', { ...source, currentTime, prompt, question });
      const reply = await reprompt({ method: 'minglu', result: structuredClone(original), question, currentTime });
      assert.equal(reply.prompt.text, fresh.prompt.text);
      const packed = await packRepromptToken(original, 64 * 1024);
      assert.deepEqual(await reprompt({ repromptToken: packed, question, currentTime }), reply);

      const computed = await computeMinglu(source, oldQuestion, undefined, currentTime);
      const rerendered = renderMingluPrompt(source, computed, question, prompt);
      for (const [id, label] of [
        ['vedic', '印占'], ['suyao', '宿曜'], ['maya', '玛雅'], ['bazhai', '八宅'], ['human-design', '人类图'],
      ] as const) {
        const originalChapter = original.data.sections.find((section) => section.id === id)!;
        const freshChapter = fresh.data.sections.find((section) => section.id === id)!;
        const axis = new RegExp('【' + label + '占事专轴·[^】]+】[^]*?(?=\\n\\n【|$)', 'u');
        const freshAxis = freshChapter.markdown.match(axis)?.[0];
        assert.ok(freshAxis, id + ' 缺少新题专轴');
        assert.ok(originalChapter.markdown.match(axis)?.[0], id + ' 缺少原题专轴');
        assert.notEqual(originalChapter.markdown.match(axis)?.[0], freshAxis, id + ' 专轴须切换');
        assert.ok(reply.prompt.text.includes(freshChapter.markdown), id + ' 保存盘追问须与首次生成整个章节一致');
        assert.deepEqual(rerendered.data.sections.find((section) => section.id === id), freshChapter);
      }
    });

    test('Qizheng annual range rejects forged palace clocks at either endpoint before any asset fetch', async () => {
      const shardJson = await readFile(new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8');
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
  });
});
