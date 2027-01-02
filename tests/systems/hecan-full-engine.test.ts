import { makePalaces as makeZiweiPalaces, star as zStar } from '../fixtures/ziwei';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_HECAN_SYSTEMS, assembleFullHecanResult, calculateFullHecan } from '../../src/systems/hecan/index';
import { suyao } from '../../src/systems/suyao';
import { evaluateHecanCorroborations } from '../../src/systems/hecan/corroboration';
import {
  buildCrossTopicMatrix,
  buildEvidenceCard,
  extractHecanAnchor,
  buildMultiHecanTopicFocus,
} from '../../src/systems/hecan/evidence';
import type { HecanComputedEntry, HecanSystemId } from '../../src/systems/hecan/meta';
import { calculate, reprompt } from '../../src/core';
import { calculateMayaData } from '../../src/systems/maya';
import { buildMayaTopicFocusBlock } from '../../src/systems/maya/topic-focus';
import { buildSuyaoTopicFocusBlock } from '../../src/systems/suyao/topic-focus';
import { buildHumanDesignTopicFocusBlock } from '../../src/systems/human-design/topic-focus';
import { buildQizhengTopicFocusBlock, resolveQizhengTopicFocus } from '../../src/systems/qizheng/topic-focus';
import { qizhengTenStemTransforms, type QizhengStarPlacement } from '../../src/systems/qizheng/tradition';
import { computeMinglu } from '../../src/systems/minglu/chart-cache';
import { extractMingluDepth } from '../../src/systems/minglu/synthesis';
import {
  buildMingluExplicitTopicDimension,
  buildMingluQuestionTopicLens,
} from '../../src/systems/minglu/topic-synthesis';
import {
  analyzeZiweiPatternRelations,
  detectZiweiPatterns,
  formatZiweiPatternRelations,
} from '../../src/systems/ziwei-patterns';
import { arrangeJiuGongGe, checkSpecialHourConditions } from '../../src/systems/qimen/layout';
import {
  analyzeQimenPatternRelations,
  formatQimenPatternRelations,
  getQimenPatternTags,
} from '../../src/systems/qimen/patterns';
import type { QimenData } from '../../src/systems/qimen/types';

const exactInput = {
  question: '请综合研判事业发展、财运与感情人际，并在可比较维度核对。',
  gender: 'female' as const,
  name: '林测试',
  birth: {
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
    timeStandard: 'true-solar' as const,
    longitude: 116.4,
  },
  location: {
    latitude: 39.9,
    longitude: 116.4,
    locationName: '北京市',
  },
  flowYear: 2028,
};

test('合参在历史参考日按公历实龄切换未成年守卫，发盘时间晚于参考日也一致', async () => {
  const input = {
    ...exactInput,
    birth: { ...exactInput.birth, year: 1990, month: 9, day: 10 },
    question: '感情婚姻怎么样？',
    currentTime: '2026-12-05T00:00:00Z',
    flowYear: 2006,
    systems: ['astrolabe', 'ziwei'] as const,
  };
  const before = await calculateFullHecan({ ...input, referenceTime: '2006-09-09T23:59:59+08:00' });
  const birthday = await calculateFullHecan({ ...input, referenceTime: '2006-09-10T00:00:00+08:00' });
  const minorFocus = /同伴人际焦点（未成年人/u;
  assert.deepEqual(before.omitted, []);
  assert.deepEqual(birthday.omitted, []);
  assert.match(before.result.prompt.text, minorFocus);
  assert.doesNotMatch(birthday.result.prompt.text, minorFocus);
  assert.match(birthday.result.prompt.text, /感情焦点/u);

  // 旧调用者只传出生摘要时，从盘面资料提取生日，并优先使用流运日期。
  const legacyMap = {
    astrolabe: {
      systemId: 'astrolabe',
      payload: { currentTime: input.currentTime },
      result: { currentTime: input.currentTime, data: before.computedMap.astrolabe!.result.data },
    },
    ziwei: {
      ...before.computedMap.ziwei!,
      payload: { birth: input.birth, currentTime: input.currentTime, flow: { at: '2006-09-09T23:59:59+08:00' } },
    },
  } satisfies Partial<Record<HecanSystemId, HecanComputedEntry>>;
  const legacy = assembleFullHecanResult({
    person: { gender: input.gender, birthSummaryLine: '出生资料见原盘' },
    selectedSystems: input.systems,
    computedMap: legacyMap,
    omitted: [],
    question: input.question,
  });
  assert.match(legacy.prompt.text, minorFocus);
  const matrix = buildCrossTopicMatrix(input.systems, legacyMap, 'ganqing');
  assert.match(matrix, /人际互动位/u);
  assert.doesNotMatch(matrix, /夫妻/u);
});

test('合参宿曜保留跨午夜的中国夏令时出生日期及真实瞬时', async () => {
  const birth = { year: 1990, month: 7, day: 12, clock: { kind: 'exact', hour: 0, minute: 30, second: 0 } } as const;
  const referenceTime = '2026-07-11T23:45:00+08:00';
  const { year, month, day, clock: { hour, minute, second } } = birth;
  const standalone = await suyao({
    question: '宿曜本命', person1: { year, month, day, hour, minute, second, timeZoneId: 'Asia/Shanghai' },
  }, referenceTime);
  for (const zone of [{ timeZoneId: 'Asia/Shanghai' }, { timezone: 8, applyChinaDst: true }]) {
    const { computedMap, omitted } = await calculateFullHecan({
      question: '宿曜本命', birth: { ...birth, ...zone }, systems: ['suyao'], referenceTime,
    });
    assert.deepEqual(omitted, []);
    const { person1, timing } = computedMap.suyao!.result.data as {
      person1: { solarDate: string; utcDateTime: string; lunarDate: { day: number }; dualCaliberMatch: boolean };
      timing: { referenceDate: unknown };
    };
    assert.deepEqual(person1, standalone.data.person1);
    assert.equal(person1.solarDate, '1990-07-12');
    assert.equal(person1.utcDateTime, '1990-07-11T15:30:00.000Z');
    assert.equal(person1.lunarDate.day, 20);
    assert.equal(person1.dualCaliberMatch, false);
    assert.deepEqual(timing.referenceDate, { year: 2026, month: 7, day: 11 });
  }
});

test('合参奇门终身局以所选流年标记当前大限', async () => {
  const { computedMap, omitted } = await calculateFullHecan({
    question: '今年运势如何？',
    birth: { year: 1990, month: 7, day: 12, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    gender: 'male', systems: ['qimen-lifetime'], flowYear: 2045, currentTime: '2026-12-05T00:00:00Z',
  });
  assert.deepEqual(omitted, []);
  const prompt = computedMap['qimen-lifetime']!.result.prompt!.text;
  const lines = prompt.split('\n');
  assert.match(lines.find((line) => line.startsWith('流年：')) ?? '', /^流年：2045年立春后（乙丑）/);
  assert.match(lines.find((line) => line.startsWith('阶段：')) ?? '', /第5步·戊子\(48-58·当前\)/);
});

test('calculateFullHecan 纯后端并行跑通全量 8 大本命体系并激活全部 5 大同源互证插件', async () => {
  const { result, computedMap, omitted } = await calculateFullHecan({
    ...exactInput,
    systems: ALL_HECAN_SYSTEMS,
    includeClassics: true,
  });

  assert.deepEqual(omitted, []);
  assert.deepEqual(result.data.computedSystems, [
    'bazi',
    'ziwei',
    'astrolabe',
    'qizheng',
    'qimen-lifetime',
    'vedic',
    'suyao',
    'human-design',
  ]);
  assert.equal(Object.keys(result.data.charts).length, 8);
  assert.equal(Object.keys(result.data.anchors).length, 8);
  const suyao = computedMap.suyao!.result.data as { timing: { referenceDate: unknown } };
  const hd = computedMap['human-design']!.result.data as { lifeReturns: { solarReturn: { year: number } } };
  assert.deepEqual(suyao.timing.referenceDate, { year: 2028, month: 6, day: 15 });
  assert.equal(hd.lifeReturns.solarReturn.year, 2028);

  // 7 大同源插件全部到位（含 Wave 2 新增的 bazi-qizheng / ziwei-qizheng）
  assert.ok(result.data.corroboration);
  const pairIds = new Set(result.data.pairedCorroborations?.map((p) => p.id) ?? []);
  assert.deepEqual(
    [...pairIds].sort(),
    ['astro-trinity', 'bazi-qimen', 'bazi-qizheng', 'human-design-astrolabe', 'vedic-suyao', 'ziwei-qizheng'],
  );
  const skyDomains = result.data.pairedCorroborations!.find((pair) => pair.id === 'astro-trinity')!
    .items.filter(({ topic }) => topic.startsWith('星历同域实星聚焦'));
  assert.ok(!skyDomains.some(({ topic }) => topic.includes('资源财富域')));
  assert.doesNotMatch(skyDomains.flatMap(({ signals }) => signals).join('、'), /计都|罗睺|紫炁|月孛/);

  // 宿曜与印占：同一恒星月亮二十七宿 1:1 吻合
  const vedicSuyao = result.data.pairedCorroborations!.find((p) => p.id === 'vedic-suyao')!;
  assert.equal(vedicSuyao.items[0].kind, 'corroboration');
  assert.match(vedicSuyao.items[0].condition, /重合/);

  // 人类图与西洋星盘：回归太阳黄经实测误差 < 0.1°
  const hdAstro = result.data.pairedCorroborations!.find((p) => p.id === 'human-design-astrolabe')!;
  assert.equal(hdAstro.items[0].kind, 'corroboration');
  assert.match(hdAstro.items[0].condition, /误差 0\./);

  // 全量 8 张中文编号精要卡 + 主题矩阵 + 典籍参考
  for (const heading of [
    '【一、八字精要】',
    '【二、紫微斗数精要】',
    '【三、西洋星盘精要】',
    '【四、七政四余精要】',
    '【五、奇门终身局精要】',
    '【六、印度占星精要】',
    '【七、宿曜占星精要】',
    '【八、人类图精要】',
  ]) {
    assert.ok(result.prompt.text.includes(heading), `缺少 ${heading}`);
  }
  assert.match(result.prompt.text, /【跨体系主题矩阵】/);
  assert.match(result.prompt.text, /【跨体系共振与分歧预筛】/);
  assert.match(result.prompt.text, /【典籍参考】/);
  assert.match(result.prompt.text, /【解读与交付契约】/);
});

test('星历同域互证保留七政和印占的实体七曜，并排除四余及月交点', () => {
  const utcDateTime = '1990-05-15T06:30:00Z';
  const entry = (systemId: HecanSystemId, data: unknown): HecanComputedEntry => ({
    systemId, payload: {}, result: { data },
  });
  const { pairedCorroborations } = evaluateHecanCorroborations({
    computedSystems: ['astrolabe', 'qizheng', 'vedic'],
    computedMap: {
      astrolabe: entry('astrolabe', {
        basis: { utcDateTime }, angles: [{ id: 'asc' }],
        points: [{ id: 'mercury', name: '水星', house: 2 }],
      }),
      qizheng: entry('qizheng', {
        basis: { utcTimestamp: Date.parse(utcDateTime) },
        twelvePalaces: [{ palace: '命宫', signBranch: '子' }],
        stars: [
          { key: '日', name: '太阳', palace: '官禄', dignity: '旺' },
          { key: null, name: '紫炁', palace: '官禄' },
        ],
      }),
      vedic: entry('vedic', {
        basis: { utcDateTime }, lagna: {},
        grahas: {
          sun: { key: 'sun', zhName: '太阳', houseD1: 10, dignityZh: '旺' },
          rahu: { key: 'rahu', zhName: '罗睺', houseD1: 10 },
          ketu: { key: 'ketu', zhName: '计都', houseD1: 2 },
        },
      }),
    },
  });
  const domains = pairedCorroborations.find(({ id }) => id === 'astro-trinity')?.items
    .filter(({ topic }) => topic.startsWith('星历同域实星聚焦'));
  assert.equal(domains?.length, 1);
  assert.match(domains[0].topic, /事业名望域/);
  assert.deepEqual(domains[0].signals, ['七政[太阳(旺)]', '印占[太阳(旺)]']);
});

test('无同源量纲组合（八字+西洋星盘 / 紫微+人类图）严格禁止自创映射或投票', async () => {
  const bzAstro = await calculateFullHecan({
    ...exactInput,
    systems: ['bazi', 'astrolabe'],
    includeClassics: false,
  });
  assert.deepEqual(bzAstro.result.data.computedSystems, ['bazi', 'astrolabe']);
  assert.equal(bzAstro.result.data.corroboration, undefined);
  assert.equal(bzAstro.result.data.pairedCorroborations, undefined);
  assert.deepEqual(bzAstro.result.data.unpairedSystems, ['bazi', 'astrolabe']);
  assert.match(bzAstro.result.prompt.text, /【跨体系对照说明】/);
  assert.match(bzAstro.result.prompt.text, /无法比较\/依据不足/);
  assert.equal(bzAstro.result.prompt.text.includes('【典籍参考】'), false);

  const zwHd = await calculateFullHecan({
    ...exactInput,
    systems: ['ziwei', 'human-design'],
    includeClassics: false,
  });
  assert.deepEqual(zwHd.result.data.computedSystems, ['ziwei', 'human-design']);
  assert.equal(zwHd.result.data.pairedCorroborations, undefined);
  assert.match(zwHd.result.prompt.text, /【一、紫微斗数精要】/);
  assert.match(zwHd.result.prompt.text, /【二、人类图精要】/);
  assert.match(zwHd.result.prompt.text, /【跨体系对照说明】/);
});

test('未知时辰全选 8 体系时：自动计算八字/紫微/宿曜，省略需精确时辰的 5 项且不输出单盘互证', async () => {
  const { result, omitted } = await calculateFullHecan({
    question: '综合分析性格与大方向',
    gender: 'female',
    birth: {
      year: 2024,
      month: 2,
      day: 4,
      clock: { kind: 'unknown' },
      timezone: 8,
    },
    systems: ALL_HECAN_SYSTEMS,
    includeClassics: false,
  });

  assert.deepEqual(result.data.computedSystems, ['bazi', 'ziwei', 'suyao']);
  assert.deepEqual(
    omitted.map((o) => o.id),
    ['astrolabe', 'qizheng', 'qimen-lifetime', 'vedic', 'human-design'],
  );
  assert.equal(result.data.alignment?.kind, 'candidates');
  assert.equal(result.data.corroboration, undefined);
  assert.equal(result.data.pairedCorroborations, undefined);
  assert.match(result.prompt.text, /【出生时间交集】/);
  assert.match(result.prompt.text, /【三、宿曜占星精要】/);
  assert.match(result.prompt.text, /【跨体系对照说明】/);
});

test('P1 #15: 合参宿曜未知时辰严禁泄露正午近似的恒星真宿与双口径偏差说明', async () => {
  const { result, computedMap } = await calculateFullHecan({
    question: '综合分析性格与大方向',
    gender: 'female',
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'unknown' },
      timezone: 8,
    },
    systems: ['bazi', 'suyao'],
    includeClassics: false,
  });
  const syData = computedMap.suyao!.result.data as { person1: { clockProvided: boolean; siderealMansion: { fullName: string; nakshatraSanskrit: string }; mismatchReason?: string } };
  assert.equal(syData.person1.clockProvided, false);
  const anchor = extractHecanAnchor('suyao', syData);
  assert.doesNotMatch(anchor, /恒星/);
  const matrix = buildCrossTopicMatrix(['bazi', 'suyao'], computedMap, 'general');
  assert.doesNotMatch(matrix, /恒星/);
  const card = buildEvidenceCard('suyao', computedMap.suyao!);
  assert.match(card, /未提供准确出生时间/);
  assert.equal(card.includes(syData.person1.siderealMansion.nakshatraSanskrit), false);
  if (syData.person1.mismatchReason) {
    assert.equal(card.includes(syData.person1.mismatchReason), false);
  }
  assert.doesNotMatch(result.data.anchors.suyao, /恒星/);
});

test('P1 #16: 合参精要卡正确读取奇门马星/空亡 .name 及七政 shenGong 身宫地支', async () => {
  const { computedMap } = await calculateFullHecan({
    ...exactInput,
    systems: ['qizheng', 'qimen-lifetime'],
    includeClassics: false,
  });
  const qzCard = buildEvidenceCard('qizheng', computedMap.qizheng!);
  assert.match(qzCard, /身宫[子丑寅卯辰巳午未申酉戌亥]/, `七政精要卡应解析身宫地支：${qzCard}`);

  const qmData = computedMap['qimen-lifetime']!.result.data as { baseChart: { horseStar?: { name: string }; voidPalaces?: Array<{ name: string }> } };
  const qmCard = buildEvidenceCard('qimen-lifetime', computedMap['qimen-lifetime']!);
  if (qmData.baseChart.horseStar?.name) {
    assert.ok(qmCard.includes(`马星${qmData.baseChart.horseStar.name}`), `奇门精要卡应含马星全称：${qmCard}`);
  }
  for (const vp of qmData.baseChart.voidPalaces ?? []) {
    assert.ok(qmCard.includes(vp.name), `奇门精要卡应含空亡宫名 ${vp.name}：${qmCard}`);
  }
});

const NOW = '2026-06-15T04:00:00Z';
const ADULT_BIRTH = {
  year: 1990, month: 5, day: 15,
  clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
  timezone: 8,
};
const MINOR_BIRTH = {
  year: 2015, month: 6, day: 10,
  clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 },
  timezone: 8,
};
const LOC = { latitude: 39.9, longitude: 116.4, locationName: '北京市' };

test('P0-1: hecan 矩阵正确识别人类图 solarPlexus 情绪中心定义状态', () => {
  const mkHd = (definedCenters: string[]): HecanComputedEntry => ({
    systemId: 'human-design',
    payload: {},
    result: {
      data: {
        type: { nameZh: '生产者' },
        profile: { code: '1/3' },
        authority: { nameZh: '情绪权威' },
        definition: { nameZh: '二分人' },
        definedChannels: [{ nameZh: '通道37-40' }],
        definedCenters,
        undefinedCenters: ['head'],
        transitOverlay: { status: 'out_of_range' },
        lifeReturns: { solarReturn: { year: 2026, status: 'before_first_return' } },
      },
    },
  });
  const mkSuyao = (): HecanComputedEntry => ({
    systemId: 'suyao',
    payload: {},
    result: {
      data: {
        person1: {
          lunarMansion: { fullName: '角宿', category7: '和善' },
          siderealMansion: { fullName: '角宿' },
          weekday: { yaoName: '日曜' },
          clockProvided: true,
        },
      },
    },
  });

  const definedMatrix = buildCrossTopicMatrix(['human-design', 'suyao'], {
    'human-design': mkHd(['solarPlexus', 'sacral']),
    suyao: mkSuyao(),
  }, 'ganqing');
  assert.match(definedMatrix, /人类图\[情绪有定义/);
  assert.doesNotMatch(definedMatrix, /人类图\[情绪开放/);

  const openMatrix = buildCrossTopicMatrix(['human-design', 'suyao'], {
    'human-design': mkHd(['sacral']),
    suyao: mkSuyao(),
  }, 'ganqing');
  assert.match(openMatrix, /人类图\[情绪开放/);
});

test('P0-2: 玛雅流年无共振标签时输出「跨能量互动」且不串入流日合成 Kin', () => {
  let foundYear: number | undefined;
  const p1 = { name: '甲', year: 1990, month: 5, day: 15 };
  for (let y = 2026; y <= 2040 && !foundYear; y++) {
    const candidate = calculateMayaData({ person1: p1, targetDate: { year: y, month: 6, day: 15 } }, NOW);
    if (candidate.personalYear.status === 'active') {
      const block = buildMayaTopicFocusBlock(candidate, '今年事业发展怎么样？');
      const yrClause = block.split('；当日Kin')[0]!;
      if (yrClause.includes('跨能量互动')) foundYear = y;
    }
  }
  assert.ok(foundYear, '应能命中流年无直接共振标签的年份样例');
  const data = calculateMayaData({ person1: p1, targetDate: { year: foundYear, month: 6, day: 15 } }, NOW);
  const block = buildMayaTopicFocusBlock(data, '今年事业发展怎么样？');
  const [yrPart, trPart] = block.split('；当日Kin');
  assert.match(yrPart!, /与本命跨能量互动/);
  assert.doesNotMatch(yrPart!, /跨能量共振\(合成/);
  assert.ok(!yrPart!.includes(data.dailyTransit.compositeNode.fullName), '流年句不得串入流日合成 Kin');
  assert.ok(trPart!.includes(`合成Kin ${data.dailyTransit.compositeKin}${data.dailyTransit.compositeNode.fullName}`));
});

test('合参矩阵屏蔽未成年婚恋，健康焦点包含非医疗提示', async () => {
  const minorRes = await calculateFullHecan({
    question: '最近同学和感情人际关系怎么样？',
    birth: MINOR_BIRTH,
    gender: 'female',
    location: LOC,
    flowYear: 2026,
    systems: ALL_HECAN_SYSTEMS,
    includeClassics: false,
  });
  const matrixSection = minorRes.result.prompt.text.split('【跨体系主题矩阵】')[1]!.split('\n\n【')[0]!;
  const contractSection = minorRes.result.prompt.text.split('【解读与交付契约】')[1]!.split('\n\n【')[0]!;
  assert.doesNotMatch(matrixSection, /婚恋|夫妻|妻妾|婚姻/u);
  assert.doesNotMatch(contractSection, /婚恋|夫妻|妻妾|婚姻/u);

  const minorFocus = buildMultiHecanTopicFocus('ganqing', ALL_HECAN_SYSTEMS, true, false, true);
  assert.doesNotMatch(minorFocus, /婚恋|夫妻|妻妾|婚姻/u);
  assert.match(minorFocus, /同伴/);

  const childWordFocus = buildMultiHecanTopicFocus('ganqing', ['bazi', 'ziwei'], false, false, true);
  assert.doesNotMatch(childWordFocus, /婚恋|夫妻|妻妾|婚姻/u);

  const adultFull = await calculateFullHecan({
    question: '最近睡眠不好需要调理，整体运势怎么看？',
    birth: ADULT_BIRTH,
    gender: 'male',
    location: LOC,
    flowYear: 2026,
    systems: ALL_HECAN_SYSTEMS,
    includeClassics: false,
  });
  const healthMatrix = buildCrossTopicMatrix(adultFull.result.data.computedSystems, adultFull.computedMap, 'guaishen', false);
  assert.match(healthMatrix, /身心调养（非医疗诊断）/);
  assert.match(buildMultiHecanTopicFocus('guaishen', ALL_HECAN_SYSTEMS), /非医疗诊断/);

  const extraTopics = [
    ['travel', /出行迁移/, /出行焦点/],
    ['family', /家庭六亲/, /家庭焦点/],
    ['decision', /抉择取舍/, /抉择焦点/],
  ] as const;
  for (const [topic, matrixRe, focusRe] of extraTopics) {
    const m = buildCrossTopicMatrix(adultFull.result.data.computedSystems, adultFull.computedMap, topic, false);
    const f = buildMultiHecanTopicFocus(topic, adultFull.result.data.computedSystems);
    assert.match(m, matrixRe, `${topic} 缺少实盘矩阵行`);
    assert.match(f, focusRe, `${topic} 缺少主题聚焦`);
  }
});

test('P1-4a: 七政 topic-focus 支持否定词过滤与 <16 岁未成年人婚恋护栏', async () => {
  assert.equal(resolveQizhengTopicFocus('不看感情和婚姻，今年事业晋升如何？'), 'shiye');
  assert.equal(resolveQizhengTopicFocus('别看事业，不要算财运，只看最近失眠健康怎么调理？'), 'guaishen');
  assert.equal(resolveQizhengTopicFocus('不看感情和工作，看看整体运势怎么样？'), null);
  assert.equal(resolveQizhengTopicFocus('要不要跳槽换工作？'), 'shiye');

  const adultRes = await calculate('qizheng', {
    birth: { year: 1991, month: 8, day: 14, hour: 19, minute: 25, latitude: 39.9, longitude: 116.4, timezone: 8 },
    gender: 'female',
    question: '不看感情，看看整体运势如何？',
    flow: { kind: 'year', year: 2026 },
    currentTime: NOW,
  });
  assert.doesNotMatch(adultRes.prompt.text, /【七政占事专轴/);

  const minorRes = await calculate('qizheng', {
    birth: { year: 2015, month: 6, day: 10, hour: 10, minute: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    gender: 'female',
    question: '感情伴侣和桃花怎么样？',
    flow: { kind: 'year', year: 2026 },
    currentTime: NOW,
  });
  assert.doesNotMatch(minorRes.prompt.text, /【七政占事专轴·感情伴侣】/u);
  const qzFocus = buildQizhengTopicFocusBlock(minorRes.data, '感情伴侣和桃花怎么样？', minorRes.data.timeLords);
  assert.match(qzFocus, /【七政占事专轴·同伴人际】/u);
  assert.doesNotMatch(qzFocus, /妻妾|婚恋|伴侣|配偶|感情伴侣/u);
});

test('P1-4b: 宿曜/人类图/玛雅 合盘泛问兜底与 <16 岁未成年护栏', async () => {
  const genericSynQ = '看看我们合盘整体怎么样？';
  const SUYAO_P1 = { name: '林晨', year: 1990, month: 3, day: 1, hour: 12, minute: 0, timezone: 8 };
  const SUYAO_P2 = { name: '周宁', year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8 };
  const HD_B1 = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const HD_B2 = { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.23, longitude: 121.47, timezone: 8 };

  const [sySingle, sySyn, hdSingle, hdSyn, mySingle, mySyn] = await Promise.all([
    calculate('suyao', { person1: SUYAO_P1, currentTime: NOW, question: genericSynQ }),
    calculate('suyao', { person1: SUYAO_P1, person2: SUYAO_P2, currentTime: NOW, question: genericSynQ }),
    calculate('human-design', { birth: HD_B1, currentTime: NOW, question: genericSynQ }),
    calculate('human-design', { birth: HD_B1, birth2: HD_B2, currentTime: NOW, question: genericSynQ }),
    calculate('maya', { person1: { name: '甲', year: 1990, month: 5, day: 15 }, currentTime: NOW, question: genericSynQ }),
    calculate('maya', { person1: { name: '甲', year: 1990, month: 5, day: 15 }, person2: { name: '乙', year: 1992, month: 8, day: 12 }, currentTime: NOW, question: genericSynQ }),
  ]);

  assert.equal(buildSuyaoTopicFocusBlock(sySingle.data, genericSynQ), '');
  assert.equal(buildHumanDesignTopicFocusBlock(hdSingle.data, genericSynQ), '');
  assert.equal(buildMayaTopicFocusBlock(mySingle.data, genericSynQ), '');

  assert.match(buildSuyaoTopicFocusBlock(sySyn.data, genericSynQ), /【宿曜占事专轴·双人合盘】/);
  assert.match(buildHumanDesignTopicFocusBlock(hdSyn.data, genericSynQ), /【人类图占事专轴·双人合图】/);
  assert.match(buildMayaTopicFocusBlock(mySyn.data, genericSynQ), /【玛雅占事专轴·双人合盘】/);

  const minorLoveQ = '感情伴侣和桃花怎么样？';
  const [syMinor, hdMinor, myMinor, hdMinorSyn] = await Promise.all([
    calculate('suyao', { person1: { name: '小明', year: 2015, month: 3, day: 1, hour: 12, minute: 0, timezone: 8 }, currentTime: NOW, question: minorLoveQ }),
    calculate('human-design', { birth: { year: 2015, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 }, currentTime: NOW, question: minorLoveQ }),
    calculate('maya', { person1: { name: '小明', year: 2015, month: 5, day: 15 }, currentTime: NOW, question: minorLoveQ }),
    calculate('human-design', {
      birth: { year: 2015, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      birth2: HD_B2,
      currentTime: NOW,
      question: genericSynQ,
    }),
  ]);
  const forbidden = /婚恋|伴侣|夫妻|恋爱|婚姻|配偶|桃花/u;
  assert.doesNotMatch(buildSuyaoTopicFocusBlock(syMinor.data, minorLoveQ), forbidden);
  assert.doesNotMatch(buildHumanDesignTopicFocusBlock(hdMinor.data, minorLoveQ), forbidden);
  assert.doesNotMatch(buildMayaTopicFocusBlock(myMinor.data, minorLoveQ), forbidden);
  assert.doesNotMatch(buildHumanDesignTopicFocusBlock(hdMinorSyn.data, genericSynQ), forbidden);
});

test('P1-5: 八字紫微自由文本健康问句触发安全边界与非医疗诊断，命录健康透镜补全非医疗诊断', async () => {
  const bzRes = await calculate('bazi-ziwei', {
    question: '最近总是失眠乏力、身体不太舒服，健康调养需要注意什么？',
    birth: ADULT_BIRTH,
    gender: 'female',
    referenceTime: NOW,
  });
  assert.match(bzRes.prompt.text, /【双盘同题互证·身心调养】/);
  assert.match(bzRes.prompt.text, /传统五行取象参考·非医疗诊断/);
  assert.match(bzRes.prompt.text, /【安全边界】\n传统取象不能替代医疗判断/);

  const computed = await computeMinglu({
    birth: ADULT_BIRTH,
    gender: 'male',
    location: LOC,
    referenceTime: NOW,
    include: { all: true },
  }, '综合命录', undefined, NOW, 'auto');
  const depth = extractMingluDepth(computed);
  const healthDim = buildMingluExplicitTopicDimension(computed, 'health', depth, false)!;
  assert.match(healthDim.label, /非医疗诊断/);
  const healthCompact = buildMingluQuestionTopicLens(computed, '最近睡眠与身体健康状态如何？', false, 'compact');
  const healthFull = buildMingluQuestionTopicLens(computed, '最近睡眠与身体健康状态如何？', false, 'full');
  assert.match(healthCompact, /非医疗诊断/);
  assert.match(healthFull, /非医疗诊断/);
});

test('P1-6: qizhengTenStemTransforms 暴露 rescuesMingViaDu 字段并准确判定救命逻辑', () => {
  // 命主金受度主火克（duRelToMing='难'）；水星泄金生水（relToMingZhu='用'）且水克火（relToDuZhu='难'）→ 制难护命
  const placement = (name: string, signBranch: string): QizhengStarPlacement => ({
    name, signBranch, palace: '命宫', xiu: '角', longitude: 10, retrograde: false,
  });
  const out = qizhengTenStemTransforms({
    yearStem: '甲',
    mingZhu: '金',
    mingDu: { duZhu: '火', xiu: '角', signBranch: '戌' },
    palaces: [{ palace: '命宫', signBranch: '戌' }],
    stars: [placement('水星', '戌'), placement('火星', '戌')],
  });
  const waterItem = out.transforms.find((t) => t.star === '水星')!;
  const fireItem = out.transforms.find((t) => t.star === '火星')!;
  assert.equal(waterItem.rescuesMingViaDu, true);
  assert.equal(fireItem.rescuesMingViaDu, false);
});

test('紫微修复：火贵格三合本宫见煞不成立，火铃夹命归为凶格', () => {
  // 火贵格：命宫（0）坐擎羊时，三合三宫已见凶杀，不应命中火贵格
  const blockedAtSoul = makeZiweiPalaces(0, {
    0: { minorStars: [zStar('擎羊')] },
    4: { majorStars: [zStar('贪狼')] },
    8: { minorStars: [zStar('火星')] },
  });
  assert.ok(!detectZiweiPatterns(blockedAtSoul).some((p) => p.id === 'huo-gui'));

  // 三合三宫皆无羊陀铃时命中火贵格
  const cleanHuoGui = makeZiweiPalaces(0, {
    4: { majorStars: [zStar('贪狼')] },
    8: { minorStars: [zStar('火星')] },
  });
  assert.ok(detectZiweiPatterns(cleanHuoGui).some((p) => p.id === 'huo-gui'));

  // 火铃夹命归为凶格
  const huoLing = makeZiweiPalaces(2, {
    1: { minorStars: [zStar('火星')] },
    3: { minorStars: [zStar('铃星')] },
  });
  const hit = detectZiweiPatterns(huoLing).find((p) => p.id === 'huo-ling-jia-ming');
  assert.ok(hit);
  assert.equal(hit.kind, 'inauspicious');
});

test('紫微格局互制：吉格叠加协同与火贪/杀破狼叠双禄辅弼', () => {
  // 命在午宫（index 4）：贪狼旺 + 火星庙（贪火相逢）+ 七杀/破军在三方（杀破狼）+ 双禄 + 辅弼
  const palaces = makeZiweiPalaces(4, {
    4: {
      majorStars: [zStar('贪狼', { brightness: '旺', mutagen: '禄' })],
      minorStars: [zStar('火星', { brightness: '庙' }), zStar('禄存'), zStar('左辅')],
    },
    8: {
      majorStars: [zStar('七杀', { brightness: '庙', mutagen: '权' })],
      minorStars: [zStar('右弼')],
    },
    0: {
      majorStars: [zStar('破军', { brightness: '得' })],
      minorStars: [zStar('文昌', { mutagen: '科' })],
    },
  });
  const patterns = detectZiweiPatterns(palaces);
  const relations = analyzeZiweiPatternRelations(palaces, patterns);
  assert.ok(relations.synergies.some((line) => line.includes('贪火相逢')));
  assert.ok(relations.synergies.some((line) => line.includes('杀破狼')));
  assert.ok(relations.synergies.some((line) => line.includes('双禄会照')));
  assert.ok(relations.synergies.some((line) => line.includes('辅弼齐会')));
  assert.ok(relations.synergies.some((line) => line.includes('三奇加会')));
  // 贪火相逢本身不把成格要件火星误报为破格因子
  assert.equal(relations.damagedAuspicious.length, 0);
});

test('紫微格局互制：吉格受破警示（同宫空劫/化忌 + 夹宫煞夹）', () => {
  // 命在寅（0）：紫府同宫，但命宫同见地空、廉贞化忌，且邻宫地空地劫夹命
  const palaces = makeZiweiPalaces(0, {
    0: {
      majorStars: [zStar('紫微', { brightness: '旺' }), zStar('天府', { brightness: '庙' })],
      minorStars: [zStar('地空')],
      adjectiveStars: [zStar('廉贞', { mutagen: '忌' })],
    },
    11: { minorStars: [zStar('地空')] },
    1: { minorStars: [zStar('地劫')] },
  });
  const patterns = detectZiweiPatterns(palaces);
  const relations = analyzeZiweiPatternRelations(palaces, patterns);
  const damaged = relations.damagedAuspicious.find((item) => item.patternId === 'ziwei-tianfu-tonggong');
  assert.ok(damaged);
  assert.equal(damaged.status, '成中有破');
  assert.ok(damaged.breakers.some((b) => b.includes('地空') && b.includes('廉贞化忌')));
  assert.ok(damaged.breakers.some((b) => b.includes('空劫夹命')));
});

test('紫微格局互制：凶格与日月反背/落陷格救应链（有救可转 vs 原局无明救）', () => {
  // 有救：日月反背（太阳戌8、太阴辰2，命在戌8）+ 命宫太阳陷，但三方四正见化禄、禄存、左辅
  const rescuedPalaces = makeZiweiPalaces(8, {
    8: {
      majorStars: [zStar('太阳', { brightness: '陷' })],
      minorStars: [zStar('禄存')],
    },
    2: {
      majorStars: [zStar('太阴', { brightness: '陷', mutagen: '禄' })],
    },
    0: {
      minorStars: [zStar('左辅')],
    },
  });
  const rescuedRel = analyzeZiweiPatternRelations(rescuedPalaces, detectZiweiPatterns(rescuedPalaces));
  const reverseItem = rescuedRel.inauspiciousRescues.find((item) => item.targetName.includes('日月反背'));
  assert.ok(reverseItem);
  assert.equal(reverseItem.status, '有救可转');
  assert.ok(reverseItem.rescues.some((r) => r.includes('太阴化禄')));
  assert.ok(reverseItem.rescues.some((r) => r.includes('禄存')));

  // 原局无明救：空劫夹命 + 破军陷（一生孤贫），三方四正无吉化/禄存/辅弼魁钺
  const unrescuedPalaces = makeZiweiPalaces(2, {
    1: { minorStars: [zStar('地空')] },
    2: { majorStars: [zStar('破军', { brightness: '陷' })] },
    3: { minorStars: [zStar('地劫')] },
  });
  const unrescuedPatterns = detectZiweiPatterns(unrescuedPalaces);
  const unrescuedText = formatZiweiPatternRelations(unrescuedPalaces, unrescuedPatterns);
  assert.match(unrescuedText, /空劫夹命（凶格）→ 原局无明救/);
  assert.match(unrescuedText, /一生孤贫（凶格）→ 原局无明救/);
});

test('紫微真实命盘提示词原生输出【格局叠合与成败制衡关系】且 reprompt 一致', async () => {
  const input = {
    question: '分析本命格局成败制衡',
    birth: {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      timezone: 8,
    },
    gender: 'female',
  } as const;
  const result = await calculate('ziwei', input);
  assert.match(result.prompt.text, /【本命格局】/);
  assert.match(result.prompt.text, /【格局叠合与成败制衡关系】/);
  assert.match(result.prompt.text, /吉格受破警示：.*火贵格［成中有破：/);
  assert.doesNotMatch(result.prompt.text, /凶格\/落陷格救应链：无显性凶格/);

  const saved = JSON.parse(JSON.stringify(result));
  const followed = await reprompt({ method: 'ziwei', result: saved, question: '分析本命格局成败制衡' });
  assert.equal(followed.prompt.text, result.prompt.text);
});

test('奇门修复：时干入墓（戊戌/己丑）与阳遁寄艮八宫星伏吟/星反吟判定准确', () => {
  // 戊戌入乾6墓、己丑入艮8墓；戊辰不再误判时干入墓
  const wuXu = checkSpecialHourConditions('戊戌', '甲子');
  assert.equal(wuXu.isShiGanRuMu, true);
  assert.match(wuXu.description, /戊戌，戊入6宫/);

  const jiChou = checkSpecialHourConditions('己丑', '甲子');
  assert.equal(jiChou.isShiGanRuMu, true);
  assert.match(jiChou.description, /己丑，己入8宫/);

  const wuChen = checkSpecialHourConditions('戊辰', '甲子');
  assert.equal(wuChen.isShiGanRuMu, false);

  // 阳遁寄艮八宫（yang-gen8-yin-kun2）：星伏吟（天禽随天任落艮8宫）
  // 阳遁1局甲子戊时：值符天蓬在1宫，天盘九星归原位，天禽随天任寄艮8宫
  const fuyinBoard = arrangeJiuGongGe(true, 1, '天蓬', '休门', { hour: '甲子' }, 'zhuanpan', 'yang-gen8-yin-kun2');
  const fuyinTags = getQimenPatternTags({
    zhiFu: '天蓬',
    zhiShi: '休门',
    zhiFuLandingPalace: 1,
    zhiShiLandingPalace: 1,
    jiuGongGe: fuyinBoard,
    activeGanForFind: '戊',
    activeGanLabel: '时干',
  });
  assert.ok(fuyinTags.includes('星伏吟'), `预期识别星伏吟，实际：${fuyinTags.join('、')}`);
  assert.ok(fuyinTags.includes('门伏吟'));

  // 阳遁寄艮八宫：星反吟（阳遁1局戊落离9，天蓬落离9，天任+天禽落坤2）
  // 阳遁1局地盘：1戊 2己 3庚 4辛 5壬 6癸 7丁 8丙 9乙；时干乙（乙丑）时天蓬落离9宫
  const fanyinBoard = arrangeJiuGongGe(true, 1, '天蓬', '休门', { hour: '乙丑' }, 'zhuanpan', 'yang-gen8-yin-kun2');
  const fanyinTags = getQimenPatternTags({
    zhiFu: '天蓬',
    zhiShi: '休门',
    zhiFuLandingPalace: 9,
    zhiShiLandingPalace: 2,
    jiuGongGe: fanyinBoard,
    activeGanForFind: '乙',
    activeGanLabel: '时干',
  });
  assert.ok(fanyinTags.includes('星反吟'), `预期识别星反吟，实际：${fanyinTags.join('、')}`);
});

test('奇门格局互制：吉格折损/反凶、吉格逢空、凶格救应通关与全局约束', () => {
  const mockData: QimenData = {
    timezoneOffsetMinutes: 480,
    method: 'zhuanpan',
    scope: 'hour',
    juMethod: 'chaibu',
    timeInfo: { solarTerm: '冬至', epoch: '上元' },
    ganzhi: { year: '甲辰', month: '丙子', day: '甲子', hour: '庚午' },
    isYangDun: true,
    juShu: 1,
    zhiFu: '天蓬',
    zhiShi: '休门',
    patternTags: ['星伏吟', '门伏吟', '门迫（震三宫开门）', '击刑（时干戊落震三宫）'],
    voidBranches: ['戌', '亥'],
    voidPalaces: [{ branch: '戌', palace: 6, name: '乾六宫' }],
    specialConditions: {
      isLiuJiaHour: false,
      isLiuGuiHour: false,
      isShiGanRuMu: false,
      isWuBuYuShi: true,
      description: '五不遇时（日干甲遇时干庚克日干），事多不顺，不宜举事；',
    },
    jiuGongGe: [
      { gong: 1, name: '坎一宫', direction: '正北', element: '水', tianPan: { star: '天蓬', stem: '乙' }, diPan: { stem: '辛' }, renPan: { door: '休门' }, shenPan: { god: '值符' } },
      { gong: 2, name: '坤二宫', direction: '西南', element: '土', tianPan: { star: '天芮', stem: '辛' }, diPan: { stem: '乙' }, renPan: { door: '死门' }, shenPan: { god: '白虎' } },
      { gong: 3, name: '震三宫', direction: '正东', element: '木', tianPan: { star: '天冲', stem: '戊' }, diPan: { stem: '丙' }, renPan: { door: '开门' }, shenPan: { god: '六合' } },
      { gong: 4, name: '巽四宫', direction: '东南', element: '木', tianPan: { star: '天辅', stem: '丁' }, diPan: { stem: '己' }, renPan: { door: '杜门' }, shenPan: { god: '太阴' } },
      { gong: 5, name: '中五宫', direction: '中央', element: '土', tianPan: { star: '', stem: '' }, diPan: { stem: '壬' }, renPan: { door: '' }, shenPan: { god: '' } },
      { gong: 6, name: '乾六宫', direction: '西北', element: '金', tianPan: { star: '天心', stem: '丙' }, diPan: { stem: '戊' }, renPan: { door: '生门' }, shenPan: { god: '九天' } },
      { gong: 7, name: '兑七宫', direction: '正西', element: '金', tianPan: { star: '天柱', stem: '庚' }, diPan: { stem: '癸' }, renPan: { door: '惊门' }, shenPan: { god: '玄武' } },
      { gong: 8, name: '艮八宫', direction: '东北', element: '土', tianPan: { star: '天任', stem: '己' }, diPan: { stem: '丁' }, renPan: { door: '景门' }, shenPan: { god: '九地' } },
      { gong: 9, name: '离九宫', direction: '正南', element: '火', tianPan: { star: '天英', stem: '癸' }, diPan: { stem: '庚' }, renPan: { door: '伤门' }, shenPan: { god: '螣蛇' } },
    ],
    classicPatterns: [
      { name: '青龙返首', type: 'good', summary: '戊加丙', palaces: [3] },
      { name: '戊击刑', type: 'bad', summary: '戊落震三宫击刑', palaces: [3] },
      { name: '门迫', type: 'bad', summary: '开门克震三宫', palaces: [3] },
      { name: '飞鸟跌穴', type: 'good', summary: '丙加戊', palaces: [6] },
      { name: '青龙逃走', type: 'bad', summary: '乙加辛', palaces: [1] },
      { name: '白虎猖狂', type: 'bad', summary: '辛加乙', palaces: [2] },
    ],
    timestamp: Date.parse('2025-01-01T00:00:00Z'),
  };

  const relations = analyzeQimenPatternRelations(mockData);
  // 震三宫：青龙返首 + 戊击刑 + 门迫 -> 吉格折损/反凶
  const zhen = relations.damagedGoodPalaces.find((item) => item.gong === 3);
  assert.ok(zhen);
  assert.equal(zhen.verdict, '吉格折损/反凶');
  assert.ok(zhen.goodPatterns.includes('青龙返首'));
  assert.ok(zhen.negativeFactors.some((f) => f.includes('戊击刑')));
  assert.ok(zhen.negativeFactors.some((f) => f.includes('门迫')));

  // 乾六宫：飞鸟跌穴仅遇空亡 -> 吉格逢空（待填实/冲空）
  const qian = relations.damagedGoodPalaces.find((item) => item.gong === 6);
  assert.ok(qian);
  assert.equal(qian.verdict, '吉格逢空（待填实/冲空）');
  assert.ok(qian.negativeFactors.some((f) => f.includes('空亡')));

  // 坎一宫：青龙逃走得休门、值符神护持 -> 有救应（乙奇为青龙逃走受损主体，不自救）
  const kan = relations.badRescuePalaces.find((item) => item.gong === 1);
  assert.ok(kan);
  assert.equal(kan.hasRescue, true);
  assert.ok(kan.rescueFactors.includes('吉门休门'));
  assert.ok(!kan.rescueFactors.includes('天盘乙奇'));
  assert.ok(kan.rescueFactors.includes('值符神护持'));

  // 坤二宫：白虎猖狂配死门、白虎，无吉门/三奇/宫生门/值符 -> 无明救
  const kun = relations.badRescuePalaces.find((item) => item.gong === 2);
  assert.ok(kun);
  assert.equal(kun.hasRescue, false);

  // 全局约束：五不遇时 + 星伏吟/门伏吟
  assert.ok(relations.globalConstraints.some((c) => c.includes('五不遇时')));
  assert.ok(relations.globalConstraints.some((c) => c.includes('星伏吟') && c.includes('门伏吟')));

  const text = formatQimenPatternRelations(mockData);
  assert.match(text, /吉格折损\/反凶检查：/);
  assert.match(text, /凶格救应\/通关检查：/);
  assert.match(text, /全局约束：/);
});

test('奇门真实起局提示词原生输出【格局叠加与吉凶制衡关系】且 reprompt 一致', async () => {
  const input = {
    question: '此次合作能否推进',
    currentTime: '2025-01-01T00:00:00Z',
    qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
  } as const;
  const result = await calculate('qimen', input);
  assert.match(result.prompt.text, /【格局叠加与吉凶制衡关系】/);
  assert.match(result.prompt.text, /吉格折损\/反凶检查：/);
  assert.match(result.prompt.text, /凶格救应\/通关检查：/);
  assert.match(result.prompt.text, /全局约束：/);

  const saved = JSON.parse(JSON.stringify(result));
  const followed = await reprompt({
    method: 'qimen',
    result: saved,
    question: '此次合作能否推进',
    currentTime: '2025-01-01T00:00:00Z',
  });
  assert.equal(followed.prompt.text, result.prompt.text);
});

test('合参边界：空计算结果兜底标题、未成年人脱敏覆盖典籍/对齐/摘要与小写 z ISO 日期', async () => {
  const { civilYmdFromIso } = await import('../../src/systems/minor-guard');
  assert.deepEqual(civilYmdFromIso('2006-09-09T23:59:59z', false), { year: 2006, month: 9, day: 10 });

  const empty = assembleFullHecanResult({
    person: { gender: 'female', birthSummaryLine: '2015-06-10' },
    selectedSystems: ['bazi', 'ziwei'],
    computedMap: {},
    omitted: [{ id: 'bazi', label: '八字', reason: '缺时辰' }],
    question: '看看整体特点',
  });
  assert.equal(empty.summary.title, '全术数合参（八字·紫微斗数）');
  assert.match(empty.prompt.text, /已选体系（共 0 套）：无/);

  const minor = assembleFullHecanResult({
    person: { gender: 'female', birth: { calendar: 'solar', year: 2015, month: 6, day: 10, hour: 10, minute: 0 } },
    selectedSystems: ['bazi', 'ziwei'],
    computedMap: {
      bazi: {
        systemId: 'bazi',
        payload: {},
        result: {
          currentTime: NOW,
          data: {
            unknown: {
              source: { startTimestamp: 1000, endTimestamp: 5000, excludedSeconds: 0 },
              segments: [{ startTimestamp: 1000, endTimestamp: 5000, timezone: 8, patternOverview: { pattern: '桃花格' } }],
            },
          },
          prompt: { text: '【典籍片段】\n- 论夫妻宫与桃花红鸾。' },
        },
      },
      ziwei: {
        systemId: 'ziwei',
        payload: {},
        result: {
          currentTime: NOW,
          data: {
            unknown: {
              source: { startTimestamp: 1000, endTimestamp: 5000, excludedSeconds: 0 },
              candidates: [{ startTimestamp: 1000, endTimestamp: 5000, timezone: 8, chart: { natal: { soulBranch: '子', fiveElementsClass: '水二局', palaces: [] } } }],
            },
          },
          prompt: { text: '【典籍片段】\n- 咸池婚姻论。' },
        },
      },
    },
    omitted: [{ id: 'astrolabe', label: '星盘', reason: '桃花暂略' }],
    question: '看看孩子整体性格',
    options: { includeClassics: true, referenceTime: NOW },
  });
  assert.doesNotMatch(minor.prompt.text, /桃花|红鸾|咸池|夫妻宫|婚姻/u);
  assert.doesNotMatch(minor.summary.lines.join('\n'), /桃花|红鸾|咸池|夫妻宫|婚姻/u);
});
