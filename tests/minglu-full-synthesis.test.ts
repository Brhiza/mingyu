import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';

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

test('minglu 兼容 v2 旧版已保存盘面追问（农历省略、年度七政与未知时辰说明）', async () => {
  const { toLegacyQizhengChart } = await import('../src/systems/qizheng');
  const { ORIGINAL_MINGLU_GLOSSARY_ENTRIES } = await import('../src/systems/minglu-glossary');
  const origTerms = new Set(ORIGINAL_MINGLU_GLOSSARY_ENTRIES.map((e) => e.term));
  const rebuildMarkdown = (saved: any) => {
    saved.data.markdown = ['# 命录综合资料', ...saved.data.sections.map(({ title, markdown }: any) =>
      `## ${title}\n\n${markdown}`)].join('\n\n');
  };
  const stripToLegacy = (saved: any) => {
    for (const k of ['vedic', 'suyao', 'humanDesign', 'maya']) delete saved.data[k];
    delete saved.data.bazi.specialPatterns;
    saved.data.sections = saved.data.sections.filter((s: { id: string }) => !['vedic', 'suyao', 'human-design', 'maya'].includes(s.id));
    saved.data.matchedGlossary = saved.data.matchedGlossary.filter((g: { term: string }) => origTerms.has(g.term));
    const synthesis = saved.data.crossSynthesis;
    delete synthesis.pairedCorroborations;
    if (synthesis.baziZiweiCorroboration) delete synthesis.baziZiweiCorroboration.timing;
    synthesis.dimensions = synthesis.dimensions.slice(0, 3).map(
      ({ vedicFocus, suyaoFocus, humanDesignFocus, mayaFocus, ...dimension }: any) => ({
        ...dimension,
        ...(dimension.id === 'career-wealth' && dimension.qizhengFocus
          ? { qizhengFocus: '参考七政官禄宫/财帛宫星曜躔度与恩难' } : {}),
        ...(dimension.id === 'relationships' && dimension.qizhengFocus
          ? { qizhengFocus: '参考七政夫妻宫主星与难星照临' } : {}),
      }),
    );
    synthesis.note = '跨体系对照将八字干支、紫微宫星、西洋黄道宫位与八宅方位的同题观察点并列整理；不同体系推演逻辑独立，不作机械加权打分。';
    rebuildMarkdown(saved);
    return saved;
  };

  const fullSaved = stripToLegacy(JSON.parse(JSON.stringify(await calculate('minglu', fullInput))));
  const annualQizheng = await calculate('qizheng', {
    question: fullInput.question,
    birth: { year: birth.year, month: birth.month, day: birth.day, hour: birth.clock.hour, minute: birth.clock.minute, second: birth.clock.second, timezone: birth.timezone, latitude: location.latitude, longitude: location.longitude },
    flow: { kind: 'year', year: 2026 },
  });
  fullSaved.data.qizheng = toLegacyQizhengChart(annualQizheng.data);
  const qizhengSection = fullSaved.data.sections.find(({ id }: any) => id === 'qizheng');
  qizhengSection.markdown = annualQizheng.prompt.text.split('\n\n')
    .filter((block) => !/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(block))
    .slice(0, 4).join('\n\n').replace(/^【七政四余本命】/u, '【七政四余概况】');
  rebuildMarkdown(fullSaved);
  const legacyFullFollowed = await reprompt({ method: 'minglu', result: fullSaved, question: '旧版全盘追问' });
  assert.match(legacyFullFollowed.prompt.text, /七政四余/);

  const unknownSaved = stripToLegacy(JSON.parse(JSON.stringify(await calculate('minglu', {
    question: '未知时辰旧盘',
    gender: 'male',
    birth: { ...birth, clock: { kind: 'unknown' } },
    include: { all: true },
  }))));
  unknownSaved.data.omitted = [
    { system: '西洋星盘', reason: '未提供精确时分秒出生资料，不以候选首秒或中点冒充确定本命盘。' },
    { system: '七政四余', reason: '未提供精确时分秒出生资料，无法直接排定七政四余本命盘。' },
    { system: '奇门终身局', reason: '未提供精确时分秒出生资料，无法直接排定奇门终身局。' },
  ];
  const legacyUnknownFollowed = await reprompt({ method: 'minglu', result: unknownSaved, question: '未知时辰旧盘追问' });
  assert.match(legacyUnknownFollowed.prompt.text, /未计算项目与原因/);

  const lunarOmittedTerms = new Set(['上升星座', '天顶', '八宅游年', '命度', '恩用仇难', '四余', '洞微大限']);
  const lunarSaved = stripToLegacy(JSON.parse(JSON.stringify(await calculate('minglu', {
    ...fullInput,
    birth: { ...birth, month: 4, day: 21, calendar: 'lunar', applyChinaDst: true },
    include: { all: true, astrolabe: false, bazhai: false, qizheng: false },
  }))));
  lunarSaved.data.input.include = fullInput.include;
  lunarSaved.data.matchedGlossary = lunarSaved.data.matchedGlossary.filter((g: { term: string }) => !lunarOmittedTerms.has(g.term));
  lunarSaved.data.astrolabe = null;
  lunarSaved.data.bazhai = null;
  lunarSaved.data.qizheng = null;
  lunarSaved.data.omitted = [
    { system: '西洋星盘', reason: '当前仅对公历精确出生直接组装西洋星盘。' },
    { system: '八宅命卦', reason: '命卦立春换年按公历出生资料核对；当前未直接换算农历。' },
    { system: '七政四余', reason: '当前仅对公历精确出生直接组装七政四余。' },
  ];
  const legacyLunarFollowed = await reprompt({ method: 'minglu', result: lunarSaved, question: '农历旧盘追问' });
  assert.match(legacyLunarFollowed.prompt.text, /未计算项目与原因/);
});
