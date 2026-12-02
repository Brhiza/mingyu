import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calculate } from '../src/core';
import {
  distillPromptForAgent,
  distillPromptForUser,
  splitPromptIntoSystemAndUser,
} from '../src/prompt-profile';
import { generateChartFollowUps } from '../src/router-model/local-agent';
import { resolveFocusPresetsForContext } from '../src/systems/focus-presets';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import { buildPersonalChartPayload } from '../src/v2-ui/chart-payloads';
import { PERSONAL_CHART_TABS } from '../src/v2-ui/chart-tabs';
import {
  ALL_HECAN_SYSTEMS,
  assembleMultiHecanResult,
  getAvailableHecanSystems,
  runMultiHecan,
  toggleHecanSystem,
  type HecanComputedEntry,
  type HecanSystemId,
} from '../src/v2-ui/multi-hecan';

const exactPerson = createDefaultPersonalCase({
  id: 'test-exact',
  name: '测试命造',
  gender: 'female',
  calendar: 'solar',
  year: '1990',
  month: '5',
  day: '15',
  timeIndex: 7,
  birthHour: '14',
  birthMinute: '30',
  birthSecond: '0',
  useTrueSolarTime: true,
  birthPlace: '北京市东城区',
  longitude: 116.4,
  latitude: 39.9,
  timezone: 8,
});

const unknownPerson = createDefaultPersonalCase({
  id: 'test-unknown',
  name: '未知时辰命造',
  gender: 'male',
  calendar: 'solar',
  year: '1992',
  month: '8',
  day: '20',
  timeIndex: 'unknown',
  birthHour: '',
  birthMinute: '',
  birthSecond: '',
  useTrueSolarTime: false,
});

const lunarPerson = createDefaultPersonalCase({
  id: 'test-lunar',
  name: '农历命造',
  gender: 'male',
  calendar: 'lunar',
  isLeapMonth: false,
  year: '1990',
  month: '1',
  day: '1',
  timeIndex: 6,
  birthHour: '12',
  birthMinute: '0',
  birthSecond: '0',
  useTrueSolarTime: true,
  birthPlace: '北京市',
  longitude: 116.4,
  latitude: 39.9,
  timezone: 8,
});

test('合参标签与命录依次位于个人排盘标签栏末尾且预设侧重点不串味', () => {
  assert.equal(PERSONAL_CHART_TABS.at(-2)?.id, 'bazi-ziwei');
  assert.equal(PERSONAL_CHART_TABS.at(-2)?.shortLabel, '合参');
  assert.equal(PERSONAL_CHART_TABS.at(-1)?.id, 'minglu');
  assert.equal(PERSONAL_CHART_TABS.at(-1)?.shortLabel, '命录');

  const presets = resolveFocusPresetsForContext('personal', 'bazi-ziwei');
  assert.ok(presets.length >= 4);
  const combined = presets.map((p) => `${p.label}:${p.prompt}`).join('\n');
  assert.doesNotMatch(combined, /调候|正偏财库/);
  assert.match(combined, /已选体系|多体系证据对照/);
});

test('多术数快捷预设不得暗示必有强共振共识或无条件跨盘对照，且保留分体系列举证据与不可比较降级指令', () => {
  const presets = resolveFocusPresetsForContext('personal', 'bazi-ziwei');
  const combined = presets.map((p) => `${p.label}:${p.prompt}`).join('\n');
  assert.doesNotMatch(combined, /强共振共识|强共振|必有共识|跨体系共振主线|请跨盘对照/);
  assert.equal(presets.some((p) => p.label === '共振与分歧'), false);

  const comparePreset = presets.find((p) => p.label === '多体系证据对照');
  assert.ok(comparePreset, '应提供中性的“多体系证据对照”快捷预设');
  assert.match(comparePreset.prompt, /分别列出.*本地盘面事实.*来源\/规则命中.*适用范围.*输入缺失/);
  assert.match(comparePreset.prompt, /严禁自创跨体系标签映射、投票或打分/);
  assert.match(comparePreset.prompt, /仅当上方已随盘面提供同确切出生时刻的结构化互证依据时/);
  assert.match(comparePreset.prompt, /依据不足\/无法比较/);
  assert.match(comparePreset.prompt, /不得.*硬找共识/);
  assert.match(comparePreset.prompt, /现实中.*核验/);
});

test('toggleHecanSystem 保持规范排序且至少保留 1 项术数', () => {
  const added = toggleHecanSystem(['bazi', 'ziwei'], 'astrolabe');
  assert.deepEqual(added, ['bazi', 'ziwei', 'astrolabe']);

  const reordered = toggleHecanSystem(['ziwei', 'qizheng'], 'bazi');
  assert.deepEqual(reordered, ['bazi', 'ziwei', 'qizheng']);

  const removed = toggleHecanSystem(['bazi', 'ziwei'], 'bazi');
  assert.deepEqual(removed, ['ziwei']);

  const minGuard = toggleHecanSystem(['ziwei'], 'ziwei');
  assert.deepEqual(minGuard, ['ziwei']);
});

test('默认八字+紫微合参生成五层合成结构与互证', async () => {
  const { result } = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei'],
    question: '请看事业发展方向',
    options: { applyGlobalRules: false },
  });

  assert.equal(result.data.kind, 'multi-hecan');
  assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei']);
  assert.ok(result.data.corroboration);
  assert.match(result.prompt.text, /【命主基准与合参范围】/);
  assert.match(result.prompt.text, /【跨体系主题矩阵】/);
  assert.match(result.prompt.text, /【跨体系共振与分歧预筛】/);
  assert.match(result.prompt.text, /【一、八字精要】/);
  assert.match(result.prompt.text, /【二、紫微斗数精要】/);
  assert.match(result.prompt.text, /【解读与交付契约】/);
  assert.equal(result.prompt.text.match(/【问题】/g)?.length ?? 0, 1);
  assert.equal(result.prompt.text.match(/【任务】/g)?.length ?? 0, 0);
});

test('非八字组合不泄露八字/十神/八字紫微术语，且主题维度自动置顶', async () => {
  const subsetA = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['ziwei', 'astrolabe'],
    question: '感情相处建议',
    options: { applyGlobalRules: false },
  });
  assert.deepEqual(subsetA.result.data.computedSystems, ['ziwei', 'astrolabe']);
  assert.match(subsetA.result.prompt.text, /【一、紫微斗数精要】/);
  assert.match(subsetA.result.prompt.text, /【二、西洋星盘精要】/);
  assert.doesNotMatch(subsetA.result.prompt.text, /八字|十神|八字紫微|星平合参/);
  // 感情主题应置顶于【跨体系主题矩阵】首行
  assert.match(subsetA.result.prompt.text, /【跨体系主题矩阵】\n- 感情人际：/);

  const subsetB = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['qizheng', 'qimen-lifetime'],
    question: '事业与阶段运势',
    options: { applyGlobalRules: false },
  });
  assert.deepEqual(subsetB.result.data.computedSystems, ['qizheng', 'qimen-lifetime']);
  assert.match(subsetB.result.prompt.text, /【一、七政四余精要】/);
  assert.match(subsetB.result.prompt.text, /【二、奇门终身局精要】/);
  assert.doesNotMatch(subsetB.result.prompt.text, /八字|十神|八字紫微/);
});

test('全选 8 大术数精炼高密、去重基准信息并保留全部八节与同源互证', async () => {
  const { result } = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ALL_HECAN_SYSTEMS,
    question: '综合看性格与事业',
    options: { flowYear: 2028, applyGlobalRules: false },
  });

  assert.equal(result.data.computedSystems.length, 8);
  assert.deepEqual(result.data.omitted, []);
  assert.equal(result.data.alignment?.kind, 'exact');
  assert.ok(result.data.corroboration);
  assert.ok((result.data.pairedCorroborations?.length ?? 0) >= 4);
  const bal = result.data.corroboration!.crossSystemBalance;
  const totalBal = bal.resonances.length + bal.tensions.length;
  if (totalBal > 0) {
    assert.ok(result.data.crossResonance);
    assert.equal(result.data.crossResonance!.resonances.length, bal.resonances.length);
    assert.equal(result.data.crossResonance!.divergences.length, bal.tensions.length);
    for (const item of [...bal.resonances, ...bal.tensions]) {
      const marker = `成立条件：${item.condition}`;
      const occurrences = result.prompt.text.split(marker).length - 1;
      assert.equal(occurrences, 1, `跨盘互证项「${item.topic}」不应重复输出`);
    }
  } else {
    assert.equal(result.data.crossResonance, undefined);
  }
  assert.doesNotMatch(result.prompt.text, /\[条件同向·|\[跨体系张力·|\[强共振·/);

  const headings = [
    '【一、八字精要】',
    '【二、紫微斗数精要】',
    '【三、西洋星盘精要】',
    '【四、七政四余精要】',
    '【五、奇门终身局精要】',
    '【六、印度占星精要】',
    '【七、宿曜占星精要】',
    '【八、人类图精要】',
  ];
  for (const heading of headings) {
    assert.ok(result.prompt.text.includes(heading), `原始提示词缺少 ${heading}`);
  }

  const userDistilled = distillPromptForUser(result.prompt.text);
  const agentDistilled = distillPromptForAgent(result.prompt.text);
  assert.ok(userDistilled.length < 15000, `全选 8 体系精简提示词应保持可控体积，当前 ${userDistilled.length}`);
  assert.equal(userDistilled.match(/【命主基准与合参范围】/g)?.length ?? 0, 1);

  for (const heading of headings) {
    assert.ok(userDistilled.includes(heading), `user 提纯丢失 ${heading}`);
    assert.ok(agentDistilled.includes(heading), `agent 提纯丢失 ${heading}`);
  }

  const split = splitPromptIntoSystemAndUser(userDistilled);
  assert.ok(split.system?.includes('【解读与交付契约】'));
  assert.ok(split.user.includes('【跨体系主题矩阵】'));
  assert.ok(split.user.includes('【五、奇门终身局精要】'));
  assert.ok(split.user.includes('【八、人类图精要】'));
});

test('宿曜、人类图与印占切年重新计算，切回复用该年结果', async () => {
  const cache = new Map<string, HecanComputedEntry>();
  const compute = (flowYear: number) => runMultiHecan({
    person: exactPerson, selectedSystems: ['suyao', 'human-design', 'vedic'], question: '看流年',
    options: { flowYear, cache, applyGlobalRules: false },
  });
  const first = await compute(2028);
  const next = await compute(2029);
  const restored = await compute(2028);
  assert.deepEqual(next.omitted, []);
  assert.deepEqual(next.computedMap.suyao?.payload.targetDate, { year: 2029, month: 6, day: 15 });
  assert.match(String(next.computedMap['human-design']?.payload.referenceTime), /^2029-/);
  assert.match(String(next.computedMap.vedic?.payload.referenceTime), /^2029-/);
  for (const system of ['suyao', 'human-design', 'vedic'] as const) {
    assert.notEqual(next.computedMap[system], first.computedMap[system]);
    assert.equal(restored.computedMap[system], first.computedMap[system]);
  }
});

test('未知时辰时如实省略需要精确时辰的术数并记录 omitted（含宿曜可用）', async () => {
  const available = getAvailableHecanSystems(unknownPerson);
  assert.deepEqual(available, ['bazi', 'ziwei', 'suyao']);

  const { result } = await runMultiHecan({
    person: unknownPerson,
    selectedSystems: ALL_HECAN_SYSTEMS,
    question: '综合分析',
    options: { applyGlobalRules: false },
  });

  assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei', 'suyao']);
  assert.deepEqual(
    result.data.omitted.map((item) => item.id),
    ['astrolabe', 'qizheng', 'qimen-lifetime', 'vedic', 'human-design'],
  );
  assert.match(result.prompt.text, /未纳入：.*西洋星盘（未知时辰）/);
});

test('农历生日可准确换算并完成星盘与七政合参', async () => {
  const bazhaiPayload = buildPersonalChartPayload(lunarPerson, 'bazhai', '测试', {
    bazhaiSitMountain: '子',
  }) as { person: { year: number; month: number; day: number } };
  assert.equal(bazhaiPayload.person.year, 1990);
  assert.equal(bazhaiPayload.person.month, 1);
  assert.equal(bazhaiPayload.person.day, 27);

  const { result } = await runMultiHecan({
    person: lunarPerson,
    selectedSystems: ['bazi', 'astrolabe', 'qizheng'],
    question: '农历出生合参测试',
    options: { applyGlobalRules: false },
  });
  assert.deepEqual(result.data.computedSystems, ['bazi', 'astrolabe', 'qizheng']);
  assert.deepEqual(result.data.omitted, []);
});

test('per-system 缓存命中复用：增选新术数时不重复计算已缓存体系', async () => {
  const cache = new Map<string, HecanComputedEntry>();
  const first = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei'],
    question: '第一问',
    options: { cache, rulesSig: 'default', applyGlobalRules: false },
  });
  const cachedBazi = cache.get([...cache.keys()].find((k) => k.includes('::bazi::'))!);
  const cachedZiwei = cache.get([...cache.keys()].find((k) => k.includes('::ziwei::'))!);
  assert.ok(cachedBazi && cachedZiwei);
  assert.equal(first.computedMap.bazi, cachedBazi);

  const second = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
    question: '第二问',
    options: { cache, rulesSig: 'default', applyGlobalRules: false },
  });
  assert.equal(second.computedMap.bazi, cachedBazi);
  assert.equal(second.computedMap.ziwei, cachedZiwei);
  assert.ok(second.computedMap.astrolabe);
});

test('generateChartFollowUps 为多术数合参生成动态追问建议且不强制多体系一致结论', async () => {
  const { result } = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
    question: '综合分析',
    options: { applyGlobalRules: false },
  });
  const followUps = generateChartFollowUps('bazi-ziwei', result);
  assert.ok(followUps.length >= 2 && followUps.length <= 4);
  const resonanceItem = followUps.find((item) => item.id === 'hecan-resonance');
  assert.ok(resonanceItem);
  assert.doesNotMatch(resonanceItem.question, /先提炼跨体系一致指向/);
  assert.match(resonanceItem.question, /成立条件|不强凑一致结论/);
});

test('2024-02-04 UTC+8 女 未知时辰复现：multi-hecan 复用 bazi-ziwei 14 段真实时间交集且不强凑共识', async () => {
  const feb4Unknown = createDefaultPersonalCase({
    id: 'test-2024-02-04-unknown',
    name: '立春未知时辰测试',
    gender: 'female',
    calendar: 'solar',
    year: '2024',
    month: '2',
    day: '4',
    timeIndex: 'unknown',
    useTrueSolarTime: false,
    birthPlace: '',
    timezone: 8,
  });

  const dedicated: any = await calculate('bazi-ziwei', {
    question: '事业发展方向',
    birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
    gender: 'female',
  });
  assert.equal(dedicated.data.alignment.kind, 'candidates');
  assert.equal(dedicated.data.alignment.candidates.length, 14);

  const { result } = await runMultiHecan({
    person: feb4Unknown,
    selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
    question: '事业发展方向',
    options: { applyGlobalRules: false },
  });

  assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei']);
  assert.deepEqual(
    result.data.omitted.map((item) => item.id),
    ['astrolabe'],
  );
  assert.equal(result.data.alignment?.kind, 'candidates');
  assert.equal(result.data.alignment.candidates.length, 14);
  assert.deepEqual(result.data.alignment.candidates, dedicated.data.alignment.candidates);
  assert.equal(result.data.corroboration, undefined, '未锁定单一候选时不应运行单盘八字×紫微互证');
  assert.equal(result.data.crossResonance, undefined);

  assert.match(result.prompt.text, /【出生时间交集】/);
  assert.match(result.prompt.text, /共得 14 个有效交集段/);
  assert.match(result.prompt.text, /严禁把多个候选合并为单一结论/);
  assert.doesNotMatch(result.prompt.text, /先直给多体系一致指向|\[强共振·/);

  const followUps = generateChartFollowUps('bazi-ziwei', result);
  const resFollow = followUps.find((item) => item.id === 'hecan-resonance');
  assert.ok(resFollow);
  assert.match(resFollow.question, /不要把多个候选合并为单一结论/);
  assert.doesNotMatch(resFollow.question, /先提炼跨体系一致指向/);
});

test('精确时刻八字+紫微与 bazi-ziwei 对齐一致、保留互证成立条件且切换非八字体系无残留', async () => {
  const dedicated: any = await calculate('bazi-ziwei', {
    question: '事业发展',
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      timezone: 8,
      timeStandard: 'true-solar',
      longitude: 116.4,
    },
    gender: 'female',
  });
  const cache = new Map<string, HecanComputedEntry>();
  const exactRun = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei'],
    question: '事业发展',
    options: { cache, rulesSig: 'default', applyGlobalRules: false },
  });

  assert.equal(exactRun.result.data.alignment?.kind, 'exact');
  assert.equal(exactRun.result.data.alignment.timestamp, dedicated.data.alignment.timestamp);
  assert.doesNotMatch(exactRun.result.prompt.text, /先直给多体系一致指向|\[强共振·/);

  const bal = exactRun.result.data.corroboration?.crossSystemBalance;
  const allBalItems = [...(bal?.resonances ?? []), ...(bal?.tensions ?? [])];
  if (allBalItems.length > 0) {
    assert.ok(exactRun.result.data.crossResonance);
    assert.equal(exactRun.result.data.crossResonance!.resonances.length, bal!.resonances.length);
    assert.equal(exactRun.result.data.crossResonance!.divergences.length, bal!.tensions.length);
    for (const item of allBalItems) {
      const marker = `成立条件：${item.condition}`;
      assert.equal(
        exactRun.result.prompt.text.split(marker).length - 1,
        1,
        `跨盘互证项「${item.topic}」必须透传成立条件且不重复输出`,
      );
    }
  } else {
    assert.equal(exactRun.result.data.crossResonance, undefined);
  }

  // 切换到非八字组合：仅使用当前已选有效盘面，清除八字×紫微对齐与互证，不泄露八字术语
  const switched = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['ziwei', 'astrolabe'],
    question: '感情相处',
    options: { cache, rulesSig: 'default', applyGlobalRules: false },
  });
  assert.deepEqual(switched.result.data.computedSystems, ['ziwei', 'astrolabe']);
  assert.equal(switched.result.data.alignment, undefined);
  assert.equal(switched.result.data.corroboration, undefined);
  assert.equal(switched.result.data.crossResonance, undefined);
  assert.doesNotMatch(switched.result.prompt.text, /八字|十神|八字紫微/);
});

test('弱信号裁剪：单星、单门与太阳/上升元素粗规则不再升级为强共振，无强证据时仅保留独立盘面事实', () => {
  const weakComputedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {
    ziwei: {
      systemId: 'ziwei',
      payload: {},
      result: {
        data: {
          basis: { utcDateTime: '1990-05-15T02:30:00.000Z' },
          natal: {
            soulBranch: '午',
            bodyBranch: '申',
            fiveElementsClass: '水二局',
            patterns: [],
            palaces: [
              { name: '命宫', index: 6, majorStars: [{ name: '太阳' }], minorStars: [] },
              { name: '财帛', index: 2, majorStars: [{ name: '太阴' }], minorStars: [] },
              { name: '官禄', index: 10, majorStars: [{ name: '天梁' }], minorStars: [] },
              { name: '夫妻', index: 4, majorStars: [{ name: '天同' }], minorStars: [] },
            ],
          },
        },
        prompt: { text: '' },
      },
    },
    astrolabe: {
      systemId: 'astrolabe',
      payload: {},
      result: {
        data: {
          points: [
            { id: 'sun', name: '太阳', sign: '白羊座', house: 5 },
            { id: 'moon', name: '月亮', sign: '双子座', house: 7 },
            { id: 'venus', name: '金星', sign: '狮子座', house: 9 },
          ],
          angles: [{ id: 'asc', name: '上升', sign: '射手座' }],
          aspects: [],
          patterns: [],
        },
        prompt: { text: '' },
      },
    },
    'qimen-lifetime': {
      systemId: 'qimen-lifetime',
      payload: {},
      result: {
        data: {
          baseChart: {
            isYangDun: true,
            juShu: 1,
            zhiFu: '天蓬',
            zhiShi: '开门',
            jiuGongGe: [],
          },
          topicCandidates: [],
        },
        prompt: { text: '' },
      },
    },
  };

  const res = assembleMultiHecanResult({
    person: exactPerson,
    selectedSystems: ['ziwei', 'astrolabe', 'qimen-lifetime'],
    computedMap: weakComputedMap,
    omitted: [],
    question: '看看整体特质',
  });

  assert.equal(res.data.crossResonance, undefined);
  assert.doesNotMatch(res.prompt.text, /强共振|太阳\/上升落/);
  assert.match(res.prompt.text, /【跨体系对照说明】/);
  assert.match(res.prompt.text, /【一、紫微斗数精要】/);
  assert.match(res.prompt.text, /【二、西洋星盘精要】/);
  assert.match(res.prompt.text, /【三、奇门终身局精要】/);
});

test('不兼容时间基准与不可比精度：输出时间对齐提醒、跳过跨盘互证且不强凑一致结论', () => {
  const mismatchMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {
    bazi: {
      systemId: 'bazi',
      payload: {},
      result: {
        data: {
          chart: {
            basis: { utcTimestamp: Date.parse('1990-05-15T02:30:00.000Z') },
            pillars: {
              year: { ganZhi: '庚午', tenGod: '比肩' },
              month: { ganZhi: '辛巳', tenGod: '劫财' },
              day: { gan: '庚', zhi: '辰', ganZhi: '庚辰', stemElement: '金', tenGod: '日主', hiddenStems: [] },
              hour: { ganZhi: '辛巳', tenGod: '劫财' },
            },
            strength: { status: '偏强' },
            patternOverview: { pattern: '七杀格', status: '成格' },
            usefulGod: { favorableWuxing: ['水', '木'] },
          },
        },
        prompt: { text: '' },
      },
    },
    ziwei: {
      systemId: 'ziwei',
      payload: {},
      result: {
        data: {
          basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
          natal: {
            soulBranch: '子',
            bodyBranch: '午',
            fiveElementsClass: '水二局',
            palaces: [{ name: '命宫', index: 0, majorStars: [{ name: '紫微', brightness: '庙', mutagen: '权' }], minorStars: [] }],
          },
        },
        prompt: { text: '' },
      },
    },
  };

  const res = assembleMultiHecanResult({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei'],
    computedMap: mismatchMap,
    omitted: [],
    question: '综合分析',
  });

  assert.equal(res.data.alignment?.kind, 'incompatible');
  assert.equal(res.data.alignment.code, 'exact-timestamp-mismatch');
  assert.equal(res.data.corroboration, undefined);
  assert.equal(res.data.crossResonance, undefined);
  assert.match(res.prompt.text, /【时间对齐提醒】/);
  assert.match(res.prompt.text, /八字与紫微出生瞬时不一致/);
  assert.doesNotMatch(res.prompt.text, /【跨体系共振与分歧预筛】|先直给多体系一致指向/);

  const followUps = generateChartFollowUps('bazi-ziwei', res);
  const resFollow = followUps.find((item) => item.id === 'hecan-resonance');
  assert.ok(resFollow);
  assert.match(resFollow.question, /时间基准或精度差异/);
});

test('复杂星盘复合条件（2/10宫聚星+紧相位+T字刑+庙旺）与非八字紫微多体系组合不自动视为跨体系等价', () => {
  const compoundMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {
    bazi: {
      systemId: 'bazi',
      payload: {},
      result: {
        data: {
          chart: {
            basis: { utcTimestamp: Date.parse('1990-05-15T06:30:00.000Z') },
            pillars: {
              year: { ganZhi: '庚午', tenGod: '比肩' },
              month: { ganZhi: '辛巳', tenGod: '劫财' },
              day: { gan: '庚', zhi: '辰', ganZhi: '庚辰', stemElement: '金', tenGod: '日主', hiddenStems: [] },
              hour: { ganZhi: '癸未', tenGod: '伤官' },
            },
            strength: { status: '偏强' },
            patternOverview: { pattern: '正财格', status: '成格' },
            usefulGod: { favorableWuxing: ['水', '木'] },
          },
        },
        prompt: { text: '' },
      },
    },
    ziwei: {
      systemId: 'ziwei',
      payload: {},
      result: {
        data: {
          basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
          natal: {
            soulBranch: '午',
            bodyBranch: '申',
            fiveElementsClass: '土五局',
            patterns: [{ name: '君臣庆会格', category: 'auspicious', description: '官禄三方吉化' }],
            palaces: [
              { name: '命宫', index: 6, majorStars: [{ name: '紫微', brightness: '庙', mutagen: '权' }], minorStars: [] },
              { name: '财帛', index: 2, majorStars: [{ name: '武曲', brightness: '庙', mutagen: '禄' }], minorStars: [] },
              { name: '官禄', index: 10, majorStars: [{ name: '廉贞', brightness: '旺' }], minorStars: [] },
              { name: '夫妻', index: 4, majorStars: [{ name: '天府', brightness: '庙' }], minorStars: [] },
            ],
          },
        },
        prompt: { text: '' },
      },
    },
    astrolabe: {
      systemId: 'astrolabe',
      payload: {},
      result: {
        data: {
          basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
          points: [
            { id: 'sun', name: '太阳', sign: '金牛座', house: 10, dignity: '旺' },
            { id: 'mercury', name: '水星', sign: '金牛座', house: 10, dignity: '庙' },
            { id: 'jupiter', name: '木星', sign: '巨蟹座', house: 10, dignity: '旺' },
            { id: 'venus', name: '金星', sign: '白羊座', house: 2, dignity: '庙' },
            { id: 'mars', name: '火星', sign: '摩羯座', house: 2, dignity: '旺' },
            { id: 'saturn', name: '土星', sign: '摩羯座', house: 2, dignity: '庙' },
            { id: 'moon', name: '月亮', sign: '水瓶座', house: 7 },
          ],
          angles: [
            { id: 'asc', name: '上升', sign: '狮子座' },
            { id: 'mc', name: '天顶', sign: '金牛座' },
            { id: 'desc', name: '下降', sign: '水瓶座' },
          ],
          aspects: [
            { pointA: '太阳', pointB: '火星', type: 'square', aspect: '刑', deviation: 0.6 },
            { pointA: '太阳', pointB: '土星', type: 'trine', aspect: '拱', deviation: 0.8 },
            { pointA: '金星', pointB: '木星', type: 'sextile', aspect: '六合', deviation: 0.9 },
          ],
          patterns: [{ name: 'T字刑', summary: '太阳-火星-月亮形成紧相位 T 字刑' }],
        },
        prompt: { text: '' },
      },
    },
    qizheng: {
      systemId: 'qizheng',
      payload: {},
      result: {
        data: {
          basis: { utcTimestamp: Date.parse('1990-05-15T06:30:00.000Z') },
          mingZhu: '日',
          mingDu: { duZhu: '木' },
          twelvePalaces: [{ palace: '命宫', signBranch: '午' }],
          starPlacements: [
            { name: '木', palace: '官禄', dignity: '庙' },
            { name: '金', palace: '财帛', dignity: '旺' },
          ],
        },
        prompt: { text: '' },
      },
    },
    'qimen-lifetime': {
      systemId: 'qimen-lifetime',
      payload: {},
      result: {
        data: {
          baseChart: {
            isYangDun: true,
            juShu: 4,
            zhiFu: '天任',
            zhiShi: '生门',
            jiuGongGe: [{ palace: 8, palaceName: '艮八宫', door: '生门', star: '天任', deity: '值符' }],
          },
          topicCandidates: [
            { topic: 'career', primaryPalaces: [8] },
            { topic: 'wealth', primaryPalaces: [8] },
          ],
        },
        prompt: { text: '' },
      },
    },
  };

  // 4 体系组合（含紫微+复杂星盘+七政+奇门，不含八字）：星盘×七政触发同源星历聚焦对照，而紫微/奇门保留无共同量纲边界且不构造跨范式投票
  const fourSys = assembleMultiHecanResult({
    person: exactPerson,
    selectedSystems: ['ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime'],
    computedMap: compoundMap,
    omitted: [],
    question: '综合看事业财运与关系张力',
  });
  assert.deepEqual(fourSys.data.computedSystems, ['ziwei', 'astrolabe', 'qizheng', 'qimen-lifetime']);
  assert.equal(fourSys.data.alignment, undefined);
  assert.equal(fourSys.data.corroboration, undefined);
  assert.equal(fourSys.data.crossResonance, undefined);
  assert.ok(fourSys.data.pairedCorroborations?.some((p) => p.id === 'astro-trinity'));
  assert.match(fourSys.prompt.text, /【跨体系主题矩阵】/);
  assert.match(fourSys.prompt.text, /【跨体系共振与分歧预筛】/);
  assert.match(fourSys.prompt.text, /其余已选体系边界（紫微斗数、奇门终身局）.*无法比较\/依据不足/);
  assert.match(fourSys.prompt.text, /【一、紫微斗数精要】/);
  assert.match(fourSys.prompt.text, /【二、西洋星盘精要】/);
  assert.match(fourSys.prompt.text, /【三、七政四余精要】/);
  assert.match(fourSys.prompt.text, /【四、奇门终身局精要】/);
  assert.doesNotMatch(fourSys.prompt.text, /\[条件同向·|\[跨体系张力·|\[强共振·/);

  // 3 体系组合（八字+复杂星盘+七政，不含紫微）：星盘×七政走同源星历对照，八字单独保持独立边界
  const threeSys = assembleMultiHecanResult({
    person: exactPerson,
    selectedSystems: ['bazi', 'astrolabe', 'qizheng'],
    computedMap: compoundMap,
    omitted: [],
    question: '事业财运方向',
  });
  assert.deepEqual(threeSys.data.computedSystems, ['bazi', 'astrolabe', 'qizheng']);
  assert.equal(threeSys.data.alignment, undefined);
  assert.equal(threeSys.data.corroboration, undefined);
  assert.equal(threeSys.data.crossResonance, undefined);
  assert.ok(threeSys.data.pairedCorroborations?.some((p) => p.id === 'astro-trinity'));
  assert.match(threeSys.prompt.text, /【跨体系主题矩阵】/);
  assert.match(threeSys.prompt.text, /【跨体系共振与分歧预筛】/);
  assert.match(threeSys.prompt.text, /其余已选体系边界（八字）.*无法比较\/依据不足/);
  assert.match(threeSys.prompt.text, /【一、八字精要】/);
  assert.match(threeSys.prompt.text, /【二、西洋星盘精要】/);
  assert.match(threeSys.prompt.text, /【三、七政四余精要】/);
  assert.doesNotMatch(threeSys.prompt.text, /\[条件同向·|\[跨体系张力·|\[强共振·/);
});

test('multi-hecan 主题焦点与契约统一收紧：无 crossSystemBalance 时禁止跨盘印证/自创映射，且 includeClassics=false 绝不从缓存重注古籍', async () => {
  const nonPaired = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'astrolabe'],
    question: '请重点分析事业发展和财运方向',
    options: { includeClassics: false, applyGlobalRules: false },
  });

  const nonPairedText = nonPaired.result.prompt.text;
  assert.equal(nonPaired.result.data.corroboration, undefined);
  assert.equal(nonPaired.result.data.crossResonance, undefined);
  assert.doesNotMatch(nonPairedText, /跨盘印证|跨盘对照|跨盘研判|再做跨盘对照|提炼跨体系共振主线/);
  assert.match(nonPairedText, /无法比较\/依据不足/);
  assert.match(nonPairedText, /不得以同对象、同时间或同口径为由/);
  assert.match(nonPairedText, /禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数/);
  assert.equal(nonPairedText.includes('【典籍参考】'), false);
  assert.equal(nonPairedText.includes('【典籍片段】'), false);
  assert.equal(nonPairedText.includes('【经典依据】'), false);

  // 即使上游缓存条目自带【典籍片段】/【经典依据】，includeClassics=false 重新组装也不得泄露任何古籍段落
  const pollutedComputedMap: typeof nonPaired.computedMap = {
    bazi: {
      ...nonPaired.computedMap.bazi!,
      result: {
        ...nonPaired.computedMap.bazi!.result,
        prompt: {
          text: `${nonPaired.computedMap.bazi!.result.prompt?.text ?? ''}\n\n【典籍片段】\n- 《滴天髓》伪注入测试句\n\n【经典依据】\n- 资料提要测试句`,
        },
      },
    },
    astrolabe: nonPaired.computedMap.astrolabe!,
  };
  const reassembledOff = assembleMultiHecanResult({
    person: exactPerson,
    selectedSystems: ['bazi', 'astrolabe'],
    computedMap: pollutedComputedMap,
    omitted: [],
    question: '事业发展方向',
    options: { includeClassics: false },
  });
  assert.equal(reassembledOff.prompt.text.includes('【典籍参考】'), false);
  assert.equal(reassembledOff.prompt.text.includes('【典籍片段】'), false);
  assert.equal(reassembledOff.prompt.text.includes('【经典依据】'), false);
  assert.equal(reassembledOff.prompt.text.includes('伪注入测试句'), false);
  assert.equal(reassembledOff.prompt.text.includes('资料提要测试句'), false);

  // 精确八字+紫微+西洋星盘：保留精确八字×紫微 crossSystemBalance，同时严禁对其余体系自创映射
  const mixedWithPair = await runMultiHecan({
    person: exactPerson,
    selectedSystems: ['bazi', 'ziwei', 'astrolabe'],
    question: '事业发展方向',
    options: { includeClassics: false, applyGlobalRules: false },
  });
  assert.ok(mixedWithPair.result.data.corroboration);
  assert.match(mixedWithPair.result.prompt.text, /【跨体系共振与分歧预筛】/);
  assert.match(mixedWithPair.result.prompt.text, /同确切出生时刻八字×紫微专用结构化互证/);
  assert.doesNotMatch(mixedWithPair.result.prompt.text, /crossSystemBalance/);
  assert.match(mixedWithPair.result.prompt.text, /其余已选体系边界（西洋星盘）.*无法比较\/依据不足/);
  assert.doesNotMatch(mixedWithPair.result.prompt.text, /跨盘印证|再做跨盘对照/);
});

test('result-page 合参空问题回退不含“跨体系共振主线”，且保留逐体系证据、缺失边界与无结构化对象不得比较要求', () => {
  const resultPageSrc = readFileSync(new URL('../src/v2-ui/result-page.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(resultPageSrc, /跨体系共振主线/);

  const match = resultPageSrc.match(
    /const fallbackQuestion = isPersonalHecanMode\(method\)\s*\?\s*'([^']+)'/,
  );
  assert.ok(match?.[1], '应在 result-page.ts 中找到个人合参 fallbackQuestion 定义');
  const fallback = match[1];
  assert.doesNotMatch(fallback, /跨体系共振主线|强共振/);
  assert.match(fallback, /按本次已选择并实际计算的体系分别列出盘面事实、本体系规则依据、适用范围和输入缺失/);
  assert.match(fallback, /不得为不同术数自创标签映射、投票或强求共识/);
  assert.match(fallback, /同一确切出生时刻八字×紫微的既有结构化互证条目/);
  assert.doesNotMatch(fallback, /crossSystemBalance/);
  assert.match(fallback, /否则明确“无法比较\/依据不足”/);
  assert.match(fallback, /阶段建议应可现实核验/);
});


