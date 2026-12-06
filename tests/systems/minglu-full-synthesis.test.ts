import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { computeMinglu } from '../../src/systems/minglu/chart-cache';
import { renderQimenLifetime } from '../../src/systems/qimen-lifetime';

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
  assert.notEqual(first.qimenLifetimeResult!.prompt.text, second.qimenLifetimeResult!.prompt.text);
  assert.ok(second.qimenLifetimeResult!.prompt.text.includes(`提示词时间：${t2}。`));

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
