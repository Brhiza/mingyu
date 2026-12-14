import assert from 'node:assert/strict';
import test from 'node:test';
import { executeCalculate } from '../../src/core/service';
import { parsePromptBlocks } from '../../src/prompt/prompt-blocks';
import { distillPromptForUser, splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { compactTrimBlockBody } from '../../src/systems/minglu/chapter-body-trimmers';
import { calculate, reprompt } from '../../src/core';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import {
  getMultiTaskPredictor,
  registerMultiTaskPredictor,
  type MultiTaskPrediction,
} from '../../src/router-model/runtime-hook';
import { buildAlmanacTopicFocus } from '../../src/systems/almanac/topic-focus';
import {
  buildBaziSynastryRelationshipBlock,
  resolveSynastryRelationship,
  isMinorSynastryCase,
  WEALTH_TREASURY_BY_DAY_ELEMENT,
} from '../../src/systems/bazi-synastry-topic';
import { resolveBazhaiScenario } from '../../src/systems/bazhai/topic-focus';
import { buildHuangjiTopicFocus } from '../../src/systems/huangji/topic-focus';
import { buildLiuyaoTopicFocusBlock } from '../../src/systems/liuyao/topic-focus';
import { buildNumberEnergyTopicFocus } from '../../src/systems/number-energy/topic-focus';
import { isGenericOverviewOnly, parseQuestionContext, stripNegatedClauses } from '../../src/systems/question-context';
import { generateQimen } from '../../src/systems/qimen/chart';
import { buildQimenTopicFocusBlock, resolveQimenFocusTopic } from '../../src/systems/qimen/topic-focus';
import { resolveResidentialScenario } from '../../src/systems/residential/topic-focus';
import { resolveXuankongScenario } from '../../src/systems/xuankong/topic-focus';
import {
  buildZiweiSynastryRelationshipBlock,
  resolveEffectiveZiweiSynastryRelationship,
  isMinorZiweiSynastryCase,
} from '../../src/systems/ziwei-synastry-topic';
import { compactContractForBrief } from '../../src/prompt/prompt-contract-compactor';
import { finalizePrompt } from '../../src/prompt/prompt-finalize';
import { extractChartAge } from '../../src/prompt/prompt-guidance-scenarios';
import { buildBaziZiweiHeaderBlock, createBaziZiweiView } from '../../src/systems/bazi-ziwei-header';
import { formatSignDeg } from '../../src/systems/horary/radicality-dignity';
import { calculateFullHecan } from '../../src/systems/hecan/index';
import { computeExactAge, resolveIsMinor } from '../../src/systems/minor-guard';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest';
import { detectVedicMinor } from '../../src/systems/vedic/topic-focus';
import { HETU_WUXING_BY_DIGIT } from '../../src/systems/zhuge';
import { describe } from 'node:test';

const civilBirth = {
  year: 1995,
  month: 6,
  day: 15,
  hour: 10,
  minute: 30,
  second: 0,
  calendar: 'solar' as const,
  timezone: 8,
  timeZoneId: 'Asia/Shanghai',
};

const astroBirth = {
  ...civilBirth,
  longitude: 116.4,
  latitude: 39.9,
};

const mingluBirth = {
  ...astroBirth,
  timeStandard: 'true-solar' as const,
};

const minorAstroBirth = {
  year: 2016,
  month: 5,
  day: 10,
  hour: 9,
  minute: 30,
  second: 0,
  calendar: 'solar' as const,
  timezone: 8,
  timeZoneId: 'Asia/Shanghai',
  longitude: 116.4,
  latitude: 39.9,
};

const minorMingluBirth = {
  ...minorAstroBirth,
  timeStandard: 'true-solar' as const,
};

test('1. minglu compact qimen-lifetime 剥离嵌套括号并合并重复门迫，无不平衡括号', async () => {
  const trimmed = compactTrimBlockBody(
    'qimen-lifetime',
    '【盘面格局】',
    '全局格局标签：星反吟、门伏吟、门迫（坎一宫）、门迫（坤二宫）、门迫（震三宫）、门迫（兑七宫）、三奇得吉门（丁奇（星奇）合休门于巽四宫）、马星',
    1,
    {} as never,
    false,
  );
  assert.equal((trimmed.match(/（/g) ?? []).length, 0);
  assert.equal((trimmed.match(/）/g) ?? []).length, 0);
  assert.doesNotMatch(trimmed, /门迫、门迫/u);
  assert.match(trimmed, /门迫×4/u);
  assert.match(trimmed, /三奇得吉门/u);

  const births = [
    { year: 1990, month: 2, day: 4, hour: 10, minute: 30, second: 0, calendar: 'solar' as const, timeZoneId: 'Asia/Shanghai', timeStandard: 'true-solar' as const, longitude: 116.4, latitude: 39.9 },
    { year: 1988, month: 7, day: 15, hour: 14, minute: 0, second: 0, calendar: 'solar' as const, timeZoneId: 'Asia/Shanghai', timeStandard: 'true-solar' as const, longitude: 121.47, latitude: 31.23 },
    { year: 1992, month: 11, day: 20, hour: 23, minute: 30, second: 0, calendar: 'solar' as const, timeZoneId: 'Asia/Shanghai', timeStandard: 'true-solar' as const, longitude: 114.1, latitude: 22.5 },
  ];
  for (const birth of births) {
    const res = await executeCalculate({
      method: 'minglu',
      input: { birth, gender: 'male', prompt: { detailMode: 'compact' }, question: '今年整体怎么样' },
      normalize: true,
    });
    for (const line of res.prompt.text.split('\n')) {
      const open = (line.match(/（/g) ?? []).length;
      const close = (line.match(/）/g) ?? []).length;
      assert.equal(open, close, `括号失衡: ${line}`);
      assert.doesNotMatch(line, /(?:门迫、){2,}/u);
    }
  }
});

test('2. almanac 与 parsePromptBlocks 保留【综合择日分级与吉时推荐】正文，不拆成空标题', async () => {
  const alm = await executeCalculate({
    method: 'almanac',
    input: {
      startDate: '2026-12-10',
      endDate: '2026-12-16',
      topic: 'opening',
      question: '下周适合开业签约的日子',
    },
    normalize: true,
  });
  const blocks = parsePromptBlocks(alm.prompt.text);
  const recBlock = blocks.find((b) => b.header === '【综合择日分级与吉时推荐】');
  assert.ok(recBlock, '应保留【综合择日分级与吉时推荐】');
  assert.ok(recBlock.body.includes('〔开业启动·签约立券〕'), '〔开业启动·签约立券〕应留在分级推荐正文中');
  const userText = distillPromptForUser(alm.prompt.text);
  assert.match(userText, /【综合择日分级与吉时推荐】\n〔开业启动·签约立券〕/u);

  const dividerBlocks = parsePromptBlocks('【一、八字资料】\n\n【八字命盘】\n干支：甲子');
  assert.equal(dividerBlocks[0]?.header, '【一、八字资料】');
  assert.equal(dividerBlocks[0]?.body, '');
  assert.equal(dividerBlocks[1]?.header, '【八字命盘】');

  const inlineDividerBlocks = parsePromptBlocks('【一、八字资料】\n【八字命盘】日主甲木\n干支：甲子', {
    inlineRootHeaderPattern: /^【八字命盘】/,
  });
  assert.equal(inlineDividerBlocks[0]?.header, '【一、八字资料】');
  assert.equal(inlineDividerBlocks[0]?.body, '');
  assert.equal(inlineDividerBlocks[1]?.header, '【八字命盘】');
});

test('3. xuankong 多候选盘仅输出一次九运换天心提醒，单盘保持不变', async () => {
  const multi = await executeCalculate({
    method: 'xuankong',
    input: {
      construction: { year: 2004 },
      orientation: { kind: 'degree', degree: 181, reading: 'facing' },
      flow: { kind: 'year', year: 2026 },
      question: '今年客厅和财位怎么布局',
    },
    normalize: true,
  });
  const hitsMulti = multi.prompt.text.match(/九运换天心提醒：/gu) ?? [];
  assert.equal(hitsMulti.length, 1);

  const single = await executeCalculate({
    method: 'xuankong',
    input: {
      construction: { year: 2008 },
      orientation: { kind: 'degree', degree: 180, reading: 'facing' },
      flow: { kind: 'year', year: 2026 },
      question: '今年客厅和财位怎么布局',
    },
    normalize: true,
  });
  assert.equal((single.prompt.text.match(/九运换天心提醒：/gu) ?? []).length, 1);
});

test('4. 6 大核心命理/推运引擎支持复合双问（兼看专轴）、健康免责声明、否定屏蔽、未成年守卫与通用零输出', async () => {
  const compoundTargets: Array<{ method: string; input: Record<string, unknown>; rePrimary: RegExp; reSecondary: RegExp }> = [
    {
      method: 'ziwei',
      input: { birth: civilBirth, gender: 'male', question: '今年事业和财运一起看' },
      rePrimary: /【问事专轴聚焦·财运投资】/u,
      reSecondary: /兼看专轴·事业财运：/u,
    },
    {
      method: 'astrolabe',
      input: { birth: astroBirth, question: '今年事业和财运一起看' },
      rePrimary: /【星盘占事专轴·财富资源】/u,
      reSecondary: /兼看专轴·事业发展：/u,
    },
    {
      method: 'vedic',
      input: { birth: astroBirth, question: '今年事业和财运一起看' },
      rePrimary: /【印占占事专轴·财运积蓄】/u,
      reSecondary: /- 兼看专轴·事业仕途：/u,
    },
    {
      method: 'qizheng',
      input: { birth: astroBirth, question: '今年事业和财运一起看' },
      rePrimary: /【七政占事专轴·财富田宅】/u,
      reSecondary: /兼看专轴·事业职场：/u,
    },
    {
      method: 'fortune',
      input: { birth: civilBirth, gender: 'male', scope: 'daily', target: { year: 2026, month: 12, day: 10 }, question: '今天事业和财运一起看' },
      rePrimary: /【问事专轴聚焦·财富资源】/u,
      reSecondary: /- 兼看专轴·事业工作：/u,
    },
    {
      method: 'minglu',
      input: { birth: mingluBirth, gender: 'male', prompt: { detailMode: 'compact' }, question: '今年事业和财运一起看' },
      rePrimary: /- 专轴\(财运积蓄\)：/u,
      reSecondary: /｜兼看\(事业发展\)：/u,
    },
    {
      method: 'minglu',
      input: { birth: mingluBirth, gender: 'male', prompt: { detailMode: 'full' }, question: '今年事业和财运一起看' },
      rePrimary: /- 问事专轴·财运积蓄/u,
      reSecondary: /｜兼看\(事业发展\)：/u,
    },
  ];

  for (const item of compoundTargets) {
    const res = await executeCalculate({ method: item.method as any, input: item.input, normalize: true });
    assert.match(res.prompt.text, item.rePrimary, `${item.method} 应命中主专轴`);
    assert.match(res.prompt.text, item.reSecondary, `${item.method} 应命中兼看专轴`);
    if (item.method === 'minglu' && (item.input.prompt as { detailMode?: string })?.detailMode === 'compact') {
      assert.ok(res.prompt.text.length <= 7000, `minglu compact 应控长 <= 7000，实测 ${res.prompt.text.length}`);
    }
  }

  // 感情 + 健康复合：无论谁主谁次，均命中双主题且含健康非医疗诊断提示
  for (const [method, input] of [
    ['ziwei', { birth: civilBirth, gender: 'male', question: '最近感情和健康都不太稳，一起看看' }],
    ['astrolabe', { birth: astroBirth, question: '最近感情和健康都不太稳，一起看看' }],
    ['vedic', { birth: astroBirth, question: '最近感情和健康都不太稳，一起看看' }],
    ['qizheng', { birth: astroBirth, question: '最近感情和健康都不太稳，一起看看' }],
    ['fortune', { birth: civilBirth, gender: 'male', scope: 'yearly', target: { year: 2026 }, question: '今年感情和健康都不太稳，一起看看' }],
    ['minglu', { birth: mingluBirth, gender: 'male', prompt: { detailMode: 'compact' }, question: '最近感情和健康都不太稳，一起看看' }],
  ] as const) {
    const res = await executeCalculate({ method: method as any, input: input as Record<string, unknown>, normalize: true });
    assert.match(res.prompt.text, /兼看/u, `${method} 应命中兼看专轴`);
    assert.match(res.prompt.text, /健康|体质|调摄|养生/u, `${method} 应覆盖健康专轴`);
    assert.match(res.prompt.text, /非医疗诊断|不作医疗诊断|不作医学诊断/u, `${method} 健康兼看应含免责声明`);
  }

  // 否定屏蔽："不看感情，只看今年跳槽和财运" 仅输出事业+财运，不泄漏感情/婚恋专轴
  for (const [method, input] of [
    ['ziwei', { birth: civilBirth, gender: 'male', question: '不看感情，只看今年跳槽和财运' }],
    ['astrolabe', { birth: astroBirth, question: '不看感情，只看今年跳槽和财运' }],
    ['vedic', { birth: astroBirth, question: '不看感情，只看今年跳槽和财运' }],
    ['qizheng', { birth: astroBirth, question: '不看感情，只看今年跳槽和财运' }],
  ] as const) {
    const res = await executeCalculate({ method: method as any, input: input as Record<string, unknown>, normalize: true });
    assert.match(res.prompt.text, /兼看专轴·/u, `${method} 应命中兼看专轴`);
    assert.doesNotMatch(res.prompt.text, /(?:问事专轴聚焦|星盘占事专轴|印占占事专轴|七政占事专轴|兼看专轴)·[^：\n]*(?:感情|婚恋|伴侣)/u);
  }

  // 未成年守卫："看孩子今年学业和感情运"
  for (const [method, input] of [
    ['ziwei', { birth: { ...civilBirth, year: 2016 }, gender: 'male', referenceTime: '2026-12-10T10:00:00+08:00', question: '看孩子今年学业和感情运' }],
    ['astrolabe', { birth: minorAstroBirth, flow: { reference: { kind: 'year', year: 2026 } }, question: '看孩子今年学业和感情运' }],
    ['vedic', { birth: minorAstroBirth, referenceTime: '2026-12-10T10:00:00+08:00', question: '看孩子今年学业和感情运' }],
    ['minglu', { birth: minorMingluBirth, gender: 'male', prompt: { detailMode: 'compact' }, referenceTime: '2026-12-10T10:00:00+08:00', question: '看孩子今年学业和感情运' }],
  ] as const) {
    const res = await executeCalculate({ method: method as any, input: input as Record<string, unknown>, normalize: true });
    assert.doesNotMatch(res.prompt.text, /(?:专轴|兼看)[^。\n]*(?:夫妻|妻妾|婚恋|桃花|配偶)/u, `${method} 未成年专轴应屏蔽婚恋术语`);
  }

  // 通用泛问仍保持 0 专轴，显式单主题 override 不附加兼看专轴
  const genericZiwei = await executeCalculate({ method: 'ziwei', input: { birth: civilBirth, gender: 'male', question: '今年整体运势怎么样' }, normalize: true });
  assert.doesNotMatch(genericZiwei.prompt.text, /【问事专轴聚焦/u);
  const explicitZiwei = await executeCalculate({ method: 'ziwei', input: { birth: civilBirth, gender: 'male', prompt: { topic: 'career-wealth' }, question: '今年事业和财运一起看' }, normalize: true });
  assert.doesNotMatch(explicitZiwei.prompt.text, /兼看专轴/u);

  const genericAstro = await executeCalculate({ method: 'astrolabe', input: { birth: astroBirth, question: '今年整体运势怎么样' }, normalize: true });
  assert.doesNotMatch(genericAstro.prompt.text, /【星盘占事专轴/u);
  const explicitAstro = await executeCalculate({ method: 'astrolabe', input: { birth: astroBirth, prompt: { topic: 'career' }, question: '今年事业和财运一起看' }, normalize: true });
  assert.doesNotMatch(explicitAstro.prompt.text, /兼看专轴/u);
});

const NOW = '2026-08-18T06:30:00.000Z';

test('bazi-reverse 通用/默认问题零侵入且保持 data 与 reprompt 快照不变性', async () => {
  const pillars = { year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' };
  const base = await calculate('bazi-reverse', { pillars, startYear: 1960, endYear: 2030 });
  const emptyQ = await calculate('bazi-reverse', { pillars, startYear: 1960, endYear: 2030, question: '问题' });
  const plainQ = await calculate('bazi-reverse', { pillars, startYear: 1960, endYear: 2030, question: '只核对四柱范围' });

  for (const res of [base, emptyQ, plainQ]) {
    assert.doesNotMatch(res.prompt.text, /【候选校核与大事线索】/u);
  }

  const withEventQ = await calculate('bazi-reverse', {
    pillars,
    startYear: 1960,
    endYear: 2030,
    question: '1986年高考，2012年结婚，2018年创业，2016年升职，帮核对哪一年出生更合理？',
  });
  assert.deepEqual(withEventQ.data, base.data);
  assert.match(withEventQ.prompt.text, /【候选校核与大事线索】/u);
  assert.match(withEventQ.prompt.text, /候选1（1964-02-19/u);
  assert.match(withEventQ.prompt.text, /候选2（2024-02-04/u);
  assert.match(withEventQ.prompt.text, /2024年生[^\n]*尚未出生（差\d+年，时代不可行）/u);
  assert.match(withEventQ.prompt.text, /流年1986丙寅[^\n]*伏吟月柱\(丙寅\)/u);
  assert.match(withEventQ.prompt.text, /流年2012壬辰[^\n]*天克地冲日柱\(戊戌\)[^\n]*冲日支（夫妻宫）\(戌\)/u);
  assert.match(withEventQ.prompt.text, /流年2016丙申[^\n]*冲月支（提纲）\(寅\)/u);
  assert.match(withEventQ.prompt.text, /流年2018戊戌[^\n]*伏吟日柱\(戊戌\)/u);

  const followed = await reprompt({
    method: 'bazi-reverse',
    result: base,
    question: '2020年手术怎么看？',
  });
  assert.match(followed.prompt.text, /【候选校核与大事线索】/u);
  assert.match(followed.prompt.text, /流年2020庚子/u);

  const ziSplit = await calculate('bazi-reverse', {
    pillars: { year: '甲辰', month: '丙寅', day: '戊戌', hour: '壬子' },
    startYear: 1964,
    endYear: 1964,
    rules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
    question: '早晚子时差异怎么核对？2026年搬家',
  });
  assert.match(ziSplit.prompt.text, /【候选校核与大事线索】/u);
  assert.match(ziSplit.prompt.text, /早子00:00-01:00/u);
  assert.match(ziSplit.prompt.text, /晚子23:00-24:00/u);
});

test('bazi-synastry 非婚恋关系严禁同步动婚引动，各关系流年共振按规则精准生效', async () => {
  // 1988-10-19 (戊辰年 丙申日) × 1991-06-25 (辛未年 辛酉日): 2027 丁未年双方同逢财库/财官或冲克
  // marriage: 1987 丁卯年(天喜午) × 1993 癸酉年(红鸾午、桃花午) -> 2026 丙午年红鸾/天喜/桃花双造同值引动
  const male1987 = { name: '张先生', gender: 'male' as const, year: 1987, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 }, timezone: 8 };
  const female1993 = { name: '李女士', gender: 'female' as const, year: 1993, month: 8, day: 12, clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 }, timezone: 8 };
  const marriageRes = await calculate('bazi-synastry', {
    question: '2026年到2029年感情婚期走势如何？',
    currentTime: NOW,
    relationship: 'marriage',
    person1: male1987,
    person2: female1993,
  });
  assert.match(marriageRes.prompt.text, /2026丙午年\[北京[^)]+\)：[^\n]*流年午引动：张先生值天喜，李女士值红鸾\/桃花/u);

  // career: 绝对禁止出现 同步动婚引动 / 配偶 / 动婚，同时检出财官印食/冲开财库/比劫冲克提示
  const boss1 = { name: '王总', gender: 'male' as const, year: 1985, month: 1, day: 20, clock: { kind: 'exact' as const, hour: 8, minute: 0, second: 0 }, timezone: 8 };
  const partner2 = { name: '赵总', gender: 'female' as const, year: 1988, month: 11, day: 28, clock: { kind: 'exact' as const, hour: 14, minute: 0, second: 0 }, timezone: 8 };
  const careerRes = await calculate('bazi-synastry', {
    question: '我们2026到2029年一起合伙创业、权责和现金流怎么配合？',
    currentTime: NOW,
    relationship: 'career',
    person1: boss1,
    person2: partner2,
  });
  const careerFortune = careerRes.prompt.text.split('【双方当前大运与目标流年参考】')[1]?.split('\n\n【')[0] ?? '';
  assert.ok(careerFortune.length > 0);
  assert.doesNotMatch(careerFortune, /同步动婚引动|配偶|动婚|夫妻/u);
  assert.match(careerFortune, /财官印食|财库|星双造共振|食伤生财|官印相生|防分利\/权责摩擦/u);

  // general 但明显偏离婚恋（事业）同样不输出 同步动婚引动
  const generalCareerRes = await calculate('bazi-synastry', {
    question: '我们一起创业合伙分股权合适吗？',
    currentTime: NOW,
    relationship: 'general',
    person1: boss1,
    person2: partner2,
  });
  const generalCareerFortune = generalCareerRes.prompt.text.split('【双方当前大运与目标流年参考】')[1]?.split('\n\n【')[0] ?? '';
  assert.doesNotMatch(generalCareerFortune, /同步动婚引动|配偶|动婚/u);

  // children: 严格 0 婚恋词，且输出印星/食伤/文昌共振
  const parent = { name: '妈妈', gender: 'female' as const, year: 1988, month: 6, day: 10, clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 }, timezone: 8 };
  const child = { name: '孩子', gender: 'male' as const, year: 2018, month: 4, day: 5, clock: { kind: 'exact' as const, hour: 11, minute: 0, second: 0 }, timezone: 8 };
  const childrenRes = await calculate('bazi-synastry', {
    question: '亲子教育和学习沟通怎么引导？',
    currentTime: NOW,
    relationship: 'children',
    person1: parent,
    person2: child,
  });
  const childrenFortune = childrenRes.prompt.text.split('【双方当前大运与目标流年参考】')[1]?.split('\n\n【')[0] ?? '';
  assert.ok(childrenFortune.length > 0);
  assert.doesNotMatch(childrenRes.prompt.text, /同步动婚引动|动婚|婚恋|配偶|夫妻|妻星|夫星|姻缘/u);
  assert.doesNotMatch(childrenFortune, /同步动婚引动|动婚|婚恋|配偶|夫妻|妻星|夫星|桃花|红鸾|天喜|姻缘/u);
  // career 财库冲开 + 比劫冲克（防分利/权责摩擦）
  const fire1 = { name: '丙君', gender: 'male' as const, year: 1989, month: 1, day: 16, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
  const fire2 = { name: '丁君', gender: 'female' as const, year: 1989, month: 1, day: 17, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 }, timezone: 8 };
  const treasuryRes = await calculate('bazi-synastry', {
    question: '2026到2028年合伙开公司能否开财库与防分利？',
    currentTime: NOW,
    relationship: 'career',
    person1: fire1,
    person2: fire2,
  });
  const treasuryFortune = treasuryRes.prompt.text.split('【双方当前大运与目标流年参考】')[1]?.split('\n\n【')[0] ?? '';
  assert.match(treasuryFortune, /2027丁未年\[北京2027-02-04 09:46:18～2028-02-04 15:31:13\)：[^\n]*流年冲开双造财库\(未\)共振/u);
  assert.match(treasuryFortune, /2027丁未年\[北京2027-02-04 09:46:18～2028-02-04 15:31:13\)：[^\n]*双造同逢比劫冲克（防分利\/权责摩擦）/u);
  assert.doesNotMatch(treasuryFortune, /同步动婚引动|配偶|动婚/u);

  // mentor: 印星/食伤/文昌共振（利授受治学）
  const mentorRes = await calculate('bazi-synastry', {
    question: '2026到2028年跟导师治学研究配合节奏？',
    currentTime: NOW,
    relationship: 'mentor',
    person1: parent,
    person2: child,
  });
  const mentorFortune = mentorRes.prompt.text.split('【双方当前大运与目标流年参考】')[1]?.split('\n\n【')[0] ?? '';
  assert.match(mentorFortune, /双造共振（利授受治学）/u);
  assert.doesNotMatch(mentorFortune, /同步动婚引动|配偶|动婚/u);
});

test('ziwei-synastry 限流感知关系类型：children 零夫妻词、career 显官财、marriage 显流夫/红鸾天喜', async () => {
  const p1 = { name: '甲君', gender: 'female' as const, birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 } };
  const p2 = { name: '乙君', gender: 'male' as const, birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 }, timezone: 8 } };
  const child = { name: '宝宝', gender: 'male' as const, birth: { year: 2018, month: 8, day: 12, clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 }, timezone: 8 } };

  // children: 不允许出现 大夫/流夫/夫妻/婚恋/姻缘/配偶
  const childRes = await calculate('ziwei-synastry', {
    question: '亲子沟通教育怎么配合？',
    currentTime: NOW,
    relationship: 'children',
    syncYears: { startYear: 2026, endYear: 2027 },
    person1: p1,
    person2: child,
  });
  const childFlow = childRes.prompt.text.split('【当前大限参考')[1]?.split('\n\n【双方重点宫干四化】')[0] ?? '';
  const childSync = childRes.prompt.text.split('【多年大限与流年同步')[1]?.split('\n\n【')[0] ?? '';
  assert.ok(childFlow.length > 0);
  assert.ok(childSync.length > 0);
  assert.doesNotMatch(childFlow, /大夫|流夫|夫妻|婚恋|姻缘|配偶/u);
  assert.doesNotMatch(childSync, /大夫|流夫|夫妻|婚恋|姻缘|配偶/u);
  assert.match(childFlow, /大父本|流父本|大子本|流子本|大友本|流友本/u);

  // career: 出现 流官/流财 与 官财共振信号
  const careerRes = await calculate('ziwei-synastry', {
    question: '我们2026到2029年合伙创业事业配合如何？',
    currentTime: NOW,
    relationship: 'career',
    person1: p1,
    person2: p2,
  });
  const careerFlow = careerRes.prompt.text.split('【当前大限参考')[1]?.split('\n\n【')[0] ?? '';
  assert.match(careerFlow, /流官本/u);
  assert.match(careerFlow, /流财本/u);
  assert.match(careerFlow, /(?:大官同宫|大财同宫|流官同宫|流财同宫|流官大官同宫|流财大财同宫|流年四化直抵官财)/u);

  // marriage: 出现 大夫/流夫 同支或禄入流夫或红鸾天喜流年共振
  const marriageRes = await calculate('ziwei-synastry', {
    question: '我们2026到2029年感情和结婚节奏如何？',
    currentTime: NOW,
    relationship: 'marriage',
    person1: p1,
    person2: p2,
  });
  const marriageFlow = marriageRes.prompt.text.split('【当前大限参考')[1]?.split('\n\n【')[0] ?? '';
  assert.match(marriageFlow, /流夫本/u);
  assert.match(marriageFlow, /(?:大夫同支|流夫同支|流夫叠对方大夫同支|禄入流夫|红鸾天喜流年共振)/u);

  // general + 明确亲子问句自动感知为 children 限流视图
  const inferredChildRes = await calculate('ziwei-synastry', {
    question: '我和孩子平时怎么沟通教育？',
    currentTime: NOW,
    relationship: 'general',
    person1: p1,
    person2: child,
  });
  const inferredChildFlow = inferredChildRes.prompt.text.split('【当前大限参考')[1]?.split('\n\n【双方重点宫干四化】')[0] ?? '';
  assert.doesNotMatch(inferredChildFlow, /大夫|流夫|夫妻|婚恋|姻缘|配偶/u);
});

describe('question context negation and neural guard', () => {
  const NOW = '2026-06-15T08:00:00.000Z';

  function makeMockPrediction(overrides: {
    topicTop?: MultiTaskPrediction['topic']['top'];
    topicConf?: number;
    relTop?: string;
    relConf?: number;
    modeTop?: MultiTaskPrediction['interactionMode']['top'];
  }): MultiTaskPrediction {
    const emptyProbs = {} as MultiTaskPrediction['topic']['probs'];
    return {
      methodLogits: new Float64Array(48),
      methodProbs: new Float64Array(48),
      topic: { top: overrides.topicTop ?? 'general', confidence: overrides.topicConf ?? 0.9, probs: emptyProbs },
      framework: { top: 'general', confidence: 0.9, probs: {} },
      relationship: { top: overrides.relTop ?? 'general', confidence: overrides.relConf ?? 0.9, probs: {} },
      timeIntent: { top: 'none', confidence: 0.9, probs: { none: 0.9, instant_event: 0, short_term: 0, medium_term: 0, lifetime: 0 } },
      qualityFlags: { hasStage: 0, hasTime: 0 },
      interactionMode: { top: overrides.modeTop ?? 'single_event', confidence: 0.9, probs: { single_natal: 0, two_person: 0, single_event: 0.9 } },
      emotionalTone: { top: 'neutral', confidence: 0.9, probs: { neutral: 0.9, anxious: 0, urgent_crisis: 0, exploratory: 0 } },
    };
  }

  test('全局神经预测器激活后：全部泛问严格保持 general / undefined，否定句与具体事项不被误杀或抹零', async () => {
    await runLocalAgentPlan('使用紫微牌');
    assert.ok(getMultiTaskPredictor(), 'runLocalAgentPlan 应已激活全局神经预测器');

    assert.equal(stripNegatedClauses('问我自己的健康（不是问父母）').includes('父母'), false);
    assert.equal(stripNegatedClauses('不是问结婚，是问朋友相处').includes('结婚'), false);
    assert.match(stripNegatedClauses('看看今年运势算不算顺'), /算不算/);
    assert.match(stripNegatedClauses('看看今年运势看不看得出'), /看不看/);

    const genericQuestions = [
      '',
      '   ',
      '请问结果如何',
      '帮我看看这个盘',
      '帮我看看这几支签',
      '帮我看看这支签',
      '帮我看看这个签',
      '帮我看看这卦',
      '帮我看看这个号码',
      '这个盘怎么看',
      '这卦怎么解',
      '总体怎么样',
      '整体如何',
      '综合好不好',
      '全年分析一下',
      '最近全面分析',
      '近期整体看看',
      '这几天怎么看',
      '最近运势怎么样',
      '最近感觉不太顺，帮我看看',
      '布局与太岁如何看？',
      '看看我们合盘',
      '合盘怎么看',
      '请解读一下',
      '能不能帮我看看这局怎么样',
      '不问感情，只看整体',
      '不看婚恋，看看我们合盘',
    ];

    for (const q of genericQuestions) {
      assert.equal(isGenericOverviewOnly(q), true, `应判为泛问: ${q}`);
      const ctx = parseQuestionContext(q);
      assert.equal(ctx.inferredTopic, 'general', `泛问不应被神经预测器污染主题: ${q}`);
      assert.equal(ctx.synastryRelationship, undefined, `泛问不应被神经预测器污染合盘关系: ${q}`);
    }

    const concreteQuestions: Array<{ q: string; expectedTopic: string }> = [
      { q: '请问手术结果如何', expectedTopic: 'guaishen' },
      { q: '今年事业运势怎么样', expectedTopic: 'shiye' },
      { q: '最近工作不太顺，帮我看看', expectedTopic: 'shiye' },
      { q: '不问感情，看事业', expectedTopic: 'shiye' },
      { q: '不看婚姻，只看财运投资', expectedTopic: 'caifu' },
      { q: '问我自己的健康（不是问父母）', expectedTopic: 'guaishen' },
    ];

    for (const { q, expectedTopic } of concreteQuestions) {
      assert.equal(isGenericOverviewOnly(q), false, `不应误杀具体问句: ${q}`);
      assert.equal(parseQuestionContext(q).inferredTopic, expectedTopic, `具体问句应准确命中主题: ${q}`);
    }

    assert.equal(parseQuestionContext('不是问结婚，是问朋友相处').synastryRelationship, 'friendship');
    assert.equal(parseQuestionContext('不看感情合婚，合盘只看事业合伙').synastryRelationship, 'career');
  });

  test('神经预测器护栏细节：喂入剥离否定后的正文、泛问跳过、非泛问 !primary 阈值 0.78、否定句含明确 primary 禁抹回 general', () => {
    const prev = getMultiTaskPredictor();
    const capturedInputs: string[] = [];
    try {
      registerMultiTaskPredictor((query) => {
        capturedInputs.push(query);
        if (query.includes('高置信苗头')) {
          return makeMockPrediction({ topicTop: 'shiye', topicConf: 0.80 });
        }
        if (query.includes('低置信苗头')) {
          return makeMockPrediction({ topicTop: 'shiye', topicConf: 0.75 });
        }
        if (query.includes('事业')) {
          return makeMockPrediction({ topicTop: 'general', topicConf: 0.99 });
        }
        return makeMockPrediction({ topicTop: 'ganqing', topicConf: 0.99, relTop: 'marriage', relConf: 0.99, modeTop: 'two_person' });
      });

      const negRes = parseQuestionContext('不问感情，只看事业');
      assert.equal(negRes.inferredTopic, 'shiye');
      assert.equal(capturedInputs.at(-1)?.includes('感情'), false, '喂给神经预测器的文本必须先剥离否定子句');

      const genericRes = parseQuestionContext('看看我们合盘');
      assert.equal(genericRes.inferredTopic, 'general');
      assert.equal(genericRes.synastryRelationship, undefined);

      assert.equal(parseQuestionContext('这段低置信苗头如何').inferredTopic, 'general', '!primary 置信度 0.75 < 0.78 不得覆写');
      assert.equal(parseQuestionContext('这段高置信苗头如何').inferredTopic, 'shiye', '!primary 置信度 0.80 >= 0.78 允许覆写');
    } finally {
      registerMultiTaskPredictor(prev);
    }
  });

  test('代表性引擎否定句剥离、泛问零输出、健康边界与未成年人护栏全覆盖', async () => {
    // 1. 奇门：能不能帮我看看这局怎么样 不误判 decision
    const qmChart = generateQimen(new Date(NOW));
    assert.equal(resolveQimenFocusTopic('能不能帮我看看这局怎么样'), null);
    assert.equal(buildQimenTopicFocusBlock(qmChart, '能不能帮我看看这局怎么样'), '');
    assert.equal(resolveQimenFocusTopic('不问感情，看事业晋升'), 'shiye');

    // 2. 六壬：泛问零输出 + 否定句不误触发被否定主题
    const lrGeneric = await calculate('liuren', { question: '请问结果如何', divinationTime: NOW, currentTime: NOW });
    assert.doesNotMatch(lrGeneric.prompt.text, /【六壬占事专轴】/);
    const lrNeg = await calculate('liuren', { question: '不是问感情，问这次考试录取', divinationTime: NOW, currentTime: NOW });
    assert.match(lrNeg.prompt.text, /【六壬占事专轴】[\s\S]*专轴（考试学业）/);

    // 3. 六爻：问我自己的健康（不是问父母）不触发代占长辈父母
    const lyRes = await calculate('liuyao', {
      question: '问我自己的健康（不是问父母）',
      divinationTime: NOW,
      currentTime: NOW,
      liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 6] },
    });
    const lyBlock = buildLiuyaoTopicFocusBlock(lyRes.data, lyRes.data.evidenceAnalysis, 'guaishen', '问我自己的健康（不是问父母）');
    assert.match(lyBlock, /自占世/);
    assert.doesNotMatch(lyBlock, /代占长辈/);
    assert.doesNotMatch(lyRes.prompt.text, /代占长辈/);

    // 4. 紫微：健康养护末尾固定附非医疗边界
    const zwHealth = await calculate('ziwei', {
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'female',
      referenceTime: NOW,
      question: '最近身体调养需要注意哪些方面？',
    });
    assert.match(zwHealth.prompt.text, /【问事专轴聚焦·健康养护】[\s\S]*（仅作传统体质倾向参考·非医疗诊断）/);

    // 5. 五运六气：shengfu 分支附非医疗边界 + 泛问零输出
    const wyGeneric = await calculate('wuyun-liuqi', { wuyun: { year: 2025 }, currentTime: NOW, question: '最近感觉不太顺，帮我看看' });
    assert.doesNotMatch(wyGeneric.prompt.text, /【运气占事专轴/);
    const wyShengfu = await calculate('wuyun-liuqi', { wuyun: { year: 2025 }, currentTime: NOW, question: '乙巳年五郁胜复和复气观测期在什么时候？' });
    assert.match(wyShengfu.prompt.text, /【运气占事专轴·五郁胜复关键观测期】[\s\S]*非医疗边界/);

    // 6. 八字合盘 & 紫微合盘：否定结婚保留朋友相处 + 未成年人严禁输出婚恋配偶词
    assert.equal(resolveSynastryRelationship('general', '不是问结婚，是问朋友相处'), 'friendship');
    assert.equal(resolveEffectiveZiweiSynastryRelationship('general', '不是问结婚，是问朋友相处'), 'friendship');

    const bzMinorSyn = await calculate('bazi-synastry', {
      question: '看看以后合婚婚姻情况',
      referenceTime: NOW,
      person1: { name: '家长', gender: 'female', year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      person2: { name: '童童', gender: 'male', year: 2016, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
      relationship: 'general',
    });
    const bzMinorBlock = buildBaziSynastryRelationshipBlock(bzMinorSyn.data, '看看以后合婚婚姻情况');
    assert.match(bzMinorBlock, /【关系专轴计算·亲子教育】/);
    assert.doesNotMatch(bzMinorBlock, /婚恋|配偶|夫妻|婚姻|合婚|桃花/);

    const zwMinorSyn = await calculate('ziwei-synastry', {
      question: '看看以后合婚婚姻情况',
      referenceTime: NOW,
      person1: { name: '家长', gender: 'female', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } },
      person2: { name: '童童', gender: 'male', birth: { year: 2016, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } },
      relationship: 'general',
    });
    const zwMinorBlock = buildZiweiSynastryRelationshipBlock(zwMinorSyn.data, '看看以后合婚婚姻情况');
    assert.match(zwMinorBlock, /【关系专轴合参·亲子】/);
    assert.doesNotMatch(zwMinorBlock, /婚恋|配偶|夫妻|婚姻|合婚|桃花/);

    // 7. 数能/姓名/皇极/黄历/八宅/玄空/阳宅合参：泛问零输出 & 否定剥离
    const numGen = await calculate('number-energy', { value: '139210859', purpose: 'phone', question: '帮我看看这个号码', currentTime: NOW });
    assert.doesNotMatch(numGen.prompt.text, /【数能占事专轴/);
    assert.equal(buildNumberEnergyTopicFocus(numGen.data, { remedyLinks: [], unrescuedRiskSegments: [] } as never, '帮我看看这个号码'), '');
    const numNeg = await calculate('number-energy', { value: '139210859', purpose: 'phone', question: '不是问感情，看求财守财', currentTime: NOW });
    assert.match(numNeg.prompt.text, /【数能占事专轴·求财】/);

    const nameNeg = await calculate('chinese-name', { fullName: '李清海', question: '不是问婚恋，看职场事业晋升', currentTime: NOW });
    assert.match(nameNeg.prompt.text, /【姓名占事专轴·事业职场】/);

    const hjRes = await calculate('huangji-jingshi', { huangji: { mode: 'year', year: 2026 }, currentTime: NOW, question: '请问结果如何' });
    assert.equal(buildHuangjiTopicFocus(hjRes.data, '请问结果如何'), '');

    const alRes = await calculate('almanac', { topic: 'marriage', startDate: '2026-11-10', endDate: '2026-11-15', question: '不看结婚，只看这几天整体怎么样' });
    assert.equal(buildAlmanacTopicFocus(alRes.data, '不看结婚，只看这几天整体怎么样'), '');

    assert.equal(resolveBazhaiScenario('布局与太岁如何看？'), null);
    assert.equal(resolveXuankongScenario('布局与太岁如何看？'), null);
    assert.equal(resolveResidentialScenario('布局与太岁如何看？'), null);
    assert.equal(resolveBazhaiScenario('不看桃花，看书房文昌位'), 'academic');
    assert.equal(resolveXuankongScenario('不看桃花，看书房文昌位'), 'academic');
    assert.equal(resolveResidentialScenario('不看桃花，看书房文昌位'), 'academic');
  });
});

const ADULT_EXACT = { year: 1990, month: 5, day: 10, clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 }, timezone: 8 };
const MINOR_EXACT = { year: 2015, month: 8, day: 15, clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 }, timezone: 8 };
const PARTNER_EXACT = { year: 1992, month: 3, day: 18, clock: { kind: 'exact' as const, hour: 14, minute: 15, second: 0 }, timezone: 8 };
const ADULT_ASTRO = { year: 1990, month: 5, day: 10, hour: 10, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
const MINOR_ASTRO = { year: 2015, month: 8, day: 15, hour: 10, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
const REF_TIME = '2026-06-15T12:00:00+08:00';

test('Wave 1: 诸葛河图五行 4金/8木、卜卦度数进位及符号溢位、符文逆位与火土相承、雅牌总开局', async () => {
  assert.equal(HETU_WUXING_BY_DIGIT[4], '金');
  assert.equal(HETU_WUXING_BY_DIGIT[8], '木');

  assert.equal(formatSignDeg('白羊座', 29.999), "白羊座 29.999°");
  assert.equal(formatSignDeg('白羊座', 15.999), "白羊座 15.999°");

  const runesRes = await calculate('runes', {
    question: '接下来三个月项目推进如何？',
    runes: { spread: 'three', threeMode: 'situation' },
  }) as { data: unknown; prompt: { text: string } };
  assert.doesNotMatch(runesRes.prompt.text, /火生土/);
  const runesDigest = buildMethodSituationDigest('runes', runesRes.data, '接下来三个月项目推进如何？');
  assert.ok(runesDigest.length >= 1);

  const yapaiDigest = buildMethodSituationDigest('yapai', {
    spreadNameZh: '传统十二张',
    groups: [{ nameZh: '首组', result: { nameZh: '同开', grade: '上上', openings: 2 } }],
    totalPips: 24,
    redPips: 10,
    blackPips: 14,
    classical: { totalOpenings: 5, rounds: [{ openings: 2, grade: '上' }, { openings: 3, grade: '中' }] },
  }, '合作谈判顺利吗？');
  assert.ok(yapaiDigest.some((l) => l.includes('三轮共5开（上/中）')));
});

test('Wave 1 & 3: 西洋占星返照时区、高纬极区退行宫首与退化轴保护、未成年人婚姻点屏蔽与行运东向向量', async () => {
  const natalAdult = await calculate('astrolabe', {
    question: '今年整体趋势与太阳返照怎么看？',
    birth: ADULT_ASTRO,
    flow: { reference: { kind: 'year', year: 2026 }, techniques: ['solar-return', 'profection', 'secondary'] },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(natalAdult.prompt.text, /NaN|undefined|\[object Object\]/);

  const polar = await calculate('astrolabe', {
    question: '高纬出生整体性格与节奏？',
    birth: { ...ADULT_ASTRO, latitude: 69.65, longitude: 18.95, timezone: 1 },
    flow: { reference: { kind: 'year', year: 2026 }, techniques: ['solar-return', 'profection'] },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(polar.prompt.text, /NaN|undefined|\[object Object\]/);

  const minorAst = await calculate('astrolabe', {
    question: '孩子学业与成长特点如何？',
    birth: MINOR_ASTRO,
    flow: { reference: { kind: 'instant', at: REF_TIME }, techniques: ['profection', 'transit'] },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(minorAst.prompt.text, /婚姻点/);
});

test('Wave 1: 印度占星出生期 Mahadasha 细分及未成年守卫；adult vs minor 精准分流', async () => {
  const vedicAdultRes = await calculate('vedic', {
    question: '大运走势如何？',
    birth: ADULT_ASTRO,
    referenceTime: REF_TIME,
  }) as { data: Parameters<typeof detectVedicMinor>[0] };
  const vedicAdult = vedicAdultRes.data;
  const firstPeriod = vedicAdult.dashas.vimshottariTimeline[0];
  assert.ok(firstPeriod, 'Vedic dashas timeline should have period 0');
  assert.ok(firstPeriod.startJd >= vedicAdult.dashas.firstMahaStartJd - 1e-6);

  assert.equal(detectVedicMinor(vedicAdult, '我34岁刚生完宝宝看婚姻怎么走？'), false);
  assert.equal(detectVedicMinor(vedicAdult, '满月前后适合签约吗？'), false);
  assert.equal(detectVedicMinor(vedicAdult, '5岁起运后事业财运如何？'), false);

  const vedicMinorRes = await calculate('vedic', {
    question: '孩子未来怎么看？',
    birth: MINOR_ASTRO,
    referenceTime: REF_TIME,
  }) as { prompt: { text: string } };
  assert.doesNotMatch(vedicMinorRes.prompt.text, /婚恋|配偶|伴侣|夫妻|桃花/);

  assert.equal(computeExactAge({ year: 2010, month: 8, day: 15 }, { year: 2026, month: 6, day: 15 }), 15);
  assert.equal(computeExactAge({ year: 2010, month: 5, day: 10 }, { year: 2026, month: 6, day: 15 }), 16);
  assert.equal(resolveIsMinor({ birth: ADULT_EXACT, ref: { year: 2026, month: 6, day: 15 }, question: '满月前后能签约吗？' }), false);
});

test('Wave 1 & 3: 未成年人（<16岁）在八字/紫微/合盘/合参/运势/命录完整档与精简档均无婚恋/桃花泄露', async () => {
  const baziMinorRes = await calculate('bazi', {
    birth: MINOR_EXACT,
    gender: 'female',
    question: '这孩子性格、学业和未来发展怎么看？',
    referenceTime: REF_TIME,
    prompt: { detailMode: 'compact' },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(baziMinorRes.prompt.text, /红鸾|天喜|咸池|红艳煞/, 'bazi should omit romantic shensha for minors');

  const ziweiMinorRes = await calculate('ziwei', {
    birth: MINOR_EXACT,
    gender: 'female',
    question: '这孩子性格、学业和未来发展怎么看？',
    referenceTime: REF_TIME,
    prompt: { scope: 'yearly' },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(ziweiMinorRes.prompt.text, /红鸾|天喜|咸池|红艳煞/, 'ziwei should omit romantic stars for minors');

  const mingluCompact = await calculate('minglu', {
    birth: MINOR_EXACT,
    gender: 'female',
    question: '这孩子整体性格与学业怎么看？',
    referenceTime: REF_TIME,
    location: { latitude: 39.9, longitude: 116.4 },
    prompt: { detailMode: 'compact' },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(mingluCompact.prompt.text, /婚恋|伴侣|配偶|桃花|妻妾|夫妻宫/);

  const mingluFull = await calculate('minglu', {
    birth: MINOR_EXACT,
    gender: 'female',
    question: '这孩子整体性格与学业怎么看？',
    referenceTime: REF_TIME,
    location: { latitude: 39.9, longitude: 116.4 },
    prompt: { detailMode: 'full' },
  }) as { prompt: { text: string } };
  assert.doesNotMatch(mingluFull.prompt.text, /婚恋|伴侣|配偶|桃花|妻妾|夫妻宫/);

  const hecanMinor = await calculateFullHecan({
    birth: MINOR_EXACT,
    gender: 'female',
    referenceTime: REF_TIME,
    location: { latitude: 39.9, longitude: 116.4, locationName: '北京市' },
    question: '孩子近期学业与身心状态如何？',
  });
  assert.doesNotMatch(hecanMinor.result.prompt.text, /NaN|undefined|\[object Object\]|婚恋|伴侣|配偶|桃花|婚姻点/);
  assert.match(hecanMinor.result.prompt.text, /Panchanga|日值|曜|月相|瑜伽|半日/);

  const fortuneMinor = await calculate('fortune', {
    scope: 'yearly',
    birth: MINOR_EXACT,
    gender: 'female',
    target: { year: 2026, month: 6, day: 15 },
    location: { latitude: 39.9, longitude: 116.4 },
    question: '今年学业与日常节奏怎么安排？',
  }) as { data: { overview: { scoreFactors: Array<{ detail: string }> } }; prompt: { text: string } };
  assert.doesNotMatch(fortuneMinor.prompt.text, /红鸾|天喜|咸池|红艳|伴侣互动|婚恋|配偶/);
  assert.ok(!fortuneMinor.data.overview.scoreFactors.some((f) => /伴侣互动/.test(f.detail)));

  const bzSyn = await calculate('bazi-synastry', {
    person1: { name: '甲', gender: 'female', ...ADULT_EXACT },
    person2: { name: '乙', gender: 'female', ...MINOR_EXACT },
    relationship: 'children',
    referenceTime: REF_TIME,
    question: '亲子相处与教育怎么配合？',
  }) as { data: Parameters<typeof isMinorSynastryCase>[0]; prompt: { text: string } };
  assert.equal(isMinorSynastryCase(bzSyn.data, '亲子相处与教育怎么配合？'), true);
  assert.doesNotMatch(bzSyn.prompt.text, /婚恋|合婚|配偶|桃花/);

  const zwSynRes = await calculate('ziwei-synastry', {
    person1: { name: '甲', gender: 'female', birth: ADULT_EXACT },
    person2: { name: '乙', gender: 'female', birth: MINOR_EXACT },
    relationship: 'children',
    referenceTime: REF_TIME,
    question: '亲子相处与教育怎么配合？',
  }) as { data: Parameters<typeof isMinorZiweiSynastryCase>[0]; prompt: { text: string } };
  assert.equal(isMinorZiweiSynastryCase(zwSynRes.data, '亲子相处与教育怎么配合？'), true);
  assert.doesNotMatch(zwSynRes.prompt.text, /婚恋|合婚|配偶|夫妻/);

  const bzZwMinorRes = await calculate('bazi-ziwei', {
    birth: MINOR_EXACT,
    gender: 'female',
    referenceTime: REF_TIME,
    question: '这孩子今年学业与运势节奏如何？',
  }) as { prompt: { text: string } };
  assert.doesNotMatch(bzZwMinorRes.prompt.text, /红鸾|天喜|红艳煞|桃花|咸池/);

  const qzMinorRes = await calculate('qizheng', {
    birth: MINOR_ASTRO, currentTime: REF_TIME,
    question: '孩子性格和成长趋势如何？',
  });
  assert.doesNotMatch(qzMinorRes.prompt.text, /咸池|妻妾|桃花|红鸾|天喜/);
  assert.doesNotMatch(bzSyn.prompt.text, /红鸾|天喜|红艳煞|桃花/);
});

test('事业和健康混合提问保留医疗边界，包括长背景', async () => {
  const dualMedicalQ = '今年事业变动和失眠体质调养怎么看？';
  for (const [method, input] of [
    ['almanac', { question: dualMedicalQ, topic: 'move', startDate: '2026-06-15', endDate: '2026-06-17' }],
    ['liuren', { question: dualMedicalQ, prompt: { topicId: 'career' } }],
    ['qimen', { question: dualMedicalQ, qimen: { method: 'zhuanpan', scope: 'hour' } }],
    ['suyao', { question: dualMedicalQ, person1: { name: '甲', year: 1990, month: 5, day: 10, hour: 10, minute: 30, timezone: 8 } }],
    ['chinese-naming', { question: dualMedicalQ, surname: '林', gender: 'male', givenNameLength: 2, limit: 5 }],
  ] as const) {
    const res = await calculate(method, { ...input, currentTime: REF_TIME });
    assert.match(res.prompt.text, /非医疗诊断.*就医/, method);
  }

  const almanacLongQ = `${dualMedicalQ}【求测背景】${'背景补充'.repeat(90)}`;
  const almanacRes = await calculate('almanac', {
    question: almanacLongQ, currentTime: REF_TIME,
    topic: 'move',
    startDate: '2026-06-15',
    endDate: '2026-06-17',
  }) as { prompt: { text: string } };
  assert.match(almanacRes.prompt.text, /非医疗诊断.*就医/);
});

test('紫微牌按北京时间晚子时的辛日取四化，牌面和提示词一致', async () => {
  const currentTime = '2026-06-16T23:30:00+08:00';
  const result = await calculate('ziwei-cards', {
    question: '事业怎么走？', currentTime,
    ziweiCards: { spread: 'three', threeMode: 'situation', manualCardIds: ['jumen', 'taiyang', 'wenchang'] },
  });
  const data = result.data as { timestamp: number; siHuaStem: string; siHuaStemSource: string; drawn: { siHua: string | null }[] };
  assert.equal(data.timestamp, Date.parse(currentTime));
  assert.equal(data.siHuaStemSource, 'divination-day');
  assert.equal(data.siHuaStem, '辛');
  assert.deepEqual(data.drawn.map(card => card.siHua), ['化禄', '化权', '化忌']);
  assert.match(result.prompt.text, /辛干四化：巨门化禄·太阳化权·文曲化科·文昌化忌/);
});

test('六爻坤之明夷的亥卯未木局等待填实，提示词不误报同局动墓', async () => {
  const result = await calculate('liuyao', {
    question: '近期求财合作能否成局？', currentTime: '2024-06-15T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [6, 8, 6, 8, 8, 8] },
  });
  assert.match(result.prompt.text, /亥卯未齐，变爻化空待填或待卯填实后成三合木局/);
  assert.doesNotMatch(result.prompt.text, /同局动墓|未土自墓/);
});

test('财库、境外夏令时、合盘追问参考时间及上下文处理', async () => {
  assert.deepEqual(WEALTH_TREASURY_BY_DAY_ELEMENT['木'], ['戌']);

  const bzZwSgRes = await calculate('bazi-ziwei', {
    birth: { year: 1988, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 30, second: 0 }, timezone: 8, timeZoneId: 'Asia/Singapore' },
    gender: 'male',
    question: '事业运势如何？',
    referenceTime: REF_TIME,
  }) as { data: Parameters<typeof createBaziZiweiView>[0] };
  const bzZwSg = bzZwSgRes.data;
  const view = createBaziZiweiView(bzZwSg);
  const { baziHeaderLine } = buildBaziZiweiHeaderBlock({
    data: bzZwSg,
    value: view(),
    detail: 'standard',
    anchorStr: REF_TIME,
  });
  assert.doesNotMatch(baziHeaderLine, /1986–1991年中国大陆历史夏令时/);

  const bzSyn = await calculate('bazi-synastry', {
    person1: { name: '甲', gender: 'female', ...ADULT_EXACT },
    person2: { name: '乙', gender: 'male', ...PARTNER_EXACT },
    relationship: 'marriage',
    referenceTime: '2028-06-15T12:00:00+08:00',
    question: '双方相处怎么磨合？',
  });
  const repromptCustomTime = await reprompt({
    method: 'bazi-synastry',
    result: bzSyn as never,
    question: '继续看事业合作怎样？',
  });
  assert.match(repromptCustomTime.prompt.text, /2028/);

  const qizhengRangeSpouse = await calculate('qizheng-range', {
    question: '感情伴侣与夫妻关系如何？',
    birth: { year: 1990, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
    range: { start: '1990-02-19T11:24:48+08:00', end: '1990-02-19T11:24:52+08:00' },
  }) as { prompt: { text: string } };
  assert.match(qizhengRangeSpouse.prompt.text, /妻妾/);

  const bgOnly = parseQuestionContext('近期总体如何？\n【求测背景】\n以前和老公合伙开店');
  assert.notEqual(bgOnly.synastryRelationship, 'marriage');

  const sampleContract = [
    '1. 前置定盘核验：开篇先提示夏令时偏移与核验锚点，声明以当前盘成立为前提；如前提成立，按前提直接依上方盘面给明确结论。',
    '2. 医疗与地域边界：五运六气源自中原/北半球温带节气气候，仅作参考。',
    '3. 成长与潜质焦点：立足先天禀赋、性格底色与学业习惯作长期方向参考。',
    '4. 输出格式：① 核心结论 → ② 关键依据 → ③ 阻力反转 → ④ 建议。',
  ].join('\n');
  const brief = compactContractForBrief(sampleContract);
  assert.match(brief, /前置定盘核验：/);
  assert.match(brief, /医疗与地域边界：/);
  assert.match(brief, /成长与潜质焦点：/);

  const multiSysDoc = [
    '【解读与交付契约】\n1. 直接依上方盘面给明确结论。',
    '【问事锚点】\n所问：整体分析',
    '【一、八字资料】\n【四柱】\n甲子 乙丑 丙寅 丁卯',
    '【二、紫微斗数资料】\n【命盘概况】\n命宫在寅',
    '【问题】\n整体分析',
  ].join('\n\n');
  const split = splitPromptIntoSystemAndUser(multiSysDoc);
  assert.ok(split.user.includes('<task_anchor>') && split.user.includes('<raw_plate>'));
  const idxOne = split.user.indexOf('【一、八字资料】');
  const idxTwo = split.user.indexOf('【二、紫微斗数资料】');
  assert.ok(idxOne > 0 && idxTwo > idxOne, 'Multi-system order should be preserved inside <raw_plate>');

  assert.equal(extractChartAge('出生 2010-08-15\n当前参考：2026-06-15'), 15);
  assert.equal(extractChartAge('出生 2010-05-10\n当前参考：2026-06-15'), 16);

  const finalizedZhTw = finalizePrompt('bazi', { text: '【时间】\n公历时间\n\n【解读与交付契约】\n1. 测试\n\n【问题】\n你好' }, {
    question: '你好',
    outputLanguage: 'zh-TW',
    profile: 'user',
  });
  assert.ok(finalizedZhTw?.text && finalizedZhTw.text.length > 0);
});
