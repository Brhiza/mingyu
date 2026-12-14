import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import {
  type SuyaoData,
  calculateSuyaoMonthFlow,
  calculateSuyaoYearFlow,
  computeSanjiuRelation,
  evaluateSanKuWithRyohan,
  getSuyaoYearMansion,
  isRyohanDay,
  merge28To27Index,
  RYOHAN_LUNAR_MONTH_RULES,
} from '../../src/systems/suyao';
import {
  calculateDutyMansion28,
  calculateMansion28Pair,
  TRADITIONAL_MANSIONS_28,
} from '../../src/systems/suyao/mansions28';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { checkWorkerCalculation } from '../fixtures/worker';
import { buildHumanDesignTopicFocusBlock } from '../../src/systems/human-design/topic-focus';
import { buildMayaTopicFocusBlock } from '../../src/systems/maya/topic-focus';
import { buildSuyaoTopicFocusBlock } from '../../src/systems/suyao/topic-focus';

test('星期日甘露只命中轸宿，参宿不再命中', async () => {
  for (const [day, mansion, tags] of [[18, '参', []], [25, '轸', ['甘露吉祥日']]] as const) {
    const date = { year: 2024, month: 2, day };
    const { data } = await calculate('suyao', { person1: date, targetDate: date, question: '择日' });
    assert.equal(data.targetDay?.weekday.index, 0);
    assert.equal(data.targetDay?.lunarMansion.name, mansion);
    assert.deepEqual(data.targetDay?.specialDayTags, tags);
  }
});

test('宿曜占星：《宿曜经》二月初五毕宿校验与二十八宿去牛归并规则', async () => {
  // 1990-03-01 为农历庚午年二月初五 → 查表二月初一奎(13) + 4 = 17(毕宿)
  const result = await calculate('suyao', {
    person1: { year: 1990, month: 3, day: 1, hour: 12, minute: 0, timezone: 8 },
    question: '本命宿曜格局如何？',
    prompt: { schools: ['lunar', 'sidereal'], includeClassics: true },
  });
  assert.equal(result.data.mode, 'single');
  assert.equal(result.data.person1.lunarDate.effectiveMonth, 2);
  assert.equal(result.data.person1.lunarDate.day, 5);
  assert.equal(result.data.person1.lunarMansion.name, '毕');
  assert.equal(result.data.person1.siderealMansion.index27 >= 0, true);
  assert.match(result.prompt.text, /【宿曜占星（《宿曜经》二十七宿）】/);
  assert.match(result.prompt.text, /宿曜经/);

  // 二十八宿牛宿 (idx=8) 归并：nv 归女(8)、dou 归斗(7)
  assert.equal(merge28To27Index(8, 'nv'), 8);
  assert.equal(merge28To27Index(8, 'dou'), 7);
  assert.equal(merge28To27Index(9, 'nv'), 8);
});

test('宿曜闰月分半口径按下一常月计算后半月凌犯日', async () => {
  const result = await calculate('suyao', {
    person1: { year: 1990, month: 5, day: 15, timezone: 8 },
    targetDate: { year: 2023, month: 4, day: 5 },
    options: { leapMonthPolicy: 'split_15' },
    question: '本月哪些日期适合协作？',
  });
  assert.match(result.prompt.text, /闰月上半月历表凌犯期.*农历 1 至 14 日/);
  assert.match(result.prompt.text, /闰月下半月按下一常月起例，另有历表凌犯期（公历 2023-04-06 至 2023-04-19）/);
  const safeDays = result.prompt.text.split('\n').filter(line => line.includes('本月非凌犯期'));
  assert.deepEqual(safeDays.flatMap(line => line.match(/农历\d+月\d+日/g) ?? []), ['农历2月15日']);
});

test('未指定目标日时按当前日期取流月，闰四月十六切换到五月起例', async () => {
  for (const [day, lunarDay, effectiveMonth, mansion, text] of [
    [6, 15, 4, '毕', /闰4月（公历.*值毕宿/],
    [7, 16, 5, '参', /闰4月（宿曜按五月起例）.*值参宿/],
  ] as const) {
    const result = await calculate('suyao', {
      currentTime: `2020-06-0${day}T12:00:00+08:00`, question: '本月协作运势如何？',
      person1: { year: 1990, month: 5, day: 10, timezone: 8 },
      options: { leapMonthPolicy: 'split_15' },
    });
    const { timing } = result.data as SuyaoData;
    assert.equal(timing.day.lunarDay, lunarDay);
    assert.equal(timing.month.isLeapMonth, true);
    assert.equal(timing.month.lunarMonth, effectiveMonth);
    assert.equal(timing.month.mansion.name, mansion);
    assert.match(result.prompt.text, text);
  }
});

test('宿曜占星：三九秘法方向性（角0 vs 房3 近距离安坏主客）与闰月分界规则', async () => {
  // 角(0)看房(3)为安（房是安方），房(3)看角(0)为坏（角是坏方），近距离安坏
  const rel = computeSanjiuRelation(0, 3, '甲', '乙');
  assert.equal(rel.relationType, '安坏');
  assert.equal(rel.distance, '近距离');
  assert.equal(rel.aSeesB, '安');
  assert.equal(rel.bSeesA, '坏');
  assert.equal(rel.aRoleLabel, '坏方');
  assert.equal(rel.bRoleLabel, '安方');

  // 2023-04-06 为农历闰二月十六：base_month 仍归 2 月，split_15 十六日起归 3 月
  const basePolicy = await calculate('suyao', {
    person1: { year: 2023, month: 4, day: 6, timezone: 8 },
    options: { leapMonthPolicy: 'base_month' },
    question: '闰月测试',
  });
  const splitPolicy = await calculate('suyao', {
    person1: { year: 2023, month: 4, day: 6, timezone: 8 },
    options: { leapMonthPolicy: 'split_15' },
    question: '闰月测试',
  });
  assert.equal(basePolicy.data.person1.lunarDate.isLeapMonth, true);
  assert.equal(basePolicy.data.person1.lunarDate.effectiveMonth, 2);
  assert.equal(splitPolicy.data.person1.lunarDate.effectiveMonth, 3);
  assert.match(splitPolicy.prompt.text, /农历闰2月16日｜宿曜按三月起例/);
  assert.doesNotMatch(splitPolicy.prompt.text, /农历闰3月16日/);
  assert.notEqual(basePolicy.data.person1.lunarMansion.name, splitPolicy.data.person1.lunarMansion.name);
});

test('宿曜占星：双人合盘、目标日值日宿、reprompt 防篡改、HTTP 与 MCP 调用', async () => {
  const input = {
    person1: { name: '张三', year: 1990, month: 5, day: 15, timezone: 8 },
    person2: { name: '李四', year: 1992, month: 8, day: 12, timezone: 8 },
    targetDate: { year: 2026, month: 6, day: 15 },
    question: '双方三九关系与今日相合度如何？',
  };
  const result = await calculate('suyao', input);
  assert.equal(result.data.mode, 'synastry');
  assert.ok(result.data.synastry);
  assert.ok(result.data.targetDay);
  assert.match(result.prompt.text, /【三九秘法双口径星宿关系】/);
  assert.match(result.prompt.text, /【目标日值日宿与流日关系/);

  const saved = JSON.parse(JSON.stringify(result));
  const next = await reprompt({ method: 'suyao', result: saved, question: '长期合作建议' });
  assert.match(next.prompt.text, /长期合作建议/);

  saved.data.person1.lunarMansion.index27 = (saved.data.person1.lunarMansion.index27 + 1) % 27;
  await assert.rejects(() => reprompt({ method: 'suyao', result: saved, question: '追问' }), /不一致/);

  await checkWorkerCalculation('suyao', input);
});

test('宿曜占星：未知出生时间透传 omits 时分且正确标记 clockProvided 为 false', async () => {
  const unknownCase = createDefaultPersonalCase({
    name: '测试',
    year: '1995',
    month: '6',
    day: '18',
    timeIndex: 'unknown',
    birthHour: '',
    birthMinute: '',
  });
  const payload = buildPersonalChartPayload(unknownCase, 'suyao', '看本命宿') as {
    person1: Record<string, unknown>;
    question: string;
  };
  assert.equal(payload.person1.hour, undefined);
  assert.equal(payload.person1.minute, undefined);
  const res = await calculate('suyao', payload);
  assert.equal(res.data.person1.clockProvided, false);
});

test('宿曜：凌犯早见表边界、六害反转、斗宿双年及农历换年', async () => {
  assert.equal(RYOHAN_LUNAR_MONTH_RULES.length, 12);
  assert.equal(isRyohanDay(8, 27, 2), true);
  assert.equal(isRyohanDay(8, 28, 2), false);
  assert.equal(isRyohanDay(8, 27, 3), false);
  const harms = [[0, '命宿'], [3, '意宿'], [9, '事宿'], [12, '克宿'], [15, '聚宿'], [19, '同宿']] as const;
  for (const [step, name] of harms) {
    assert.equal(evaluateSanKuWithRyohan(step, false).rokugai, null);
    const relation = evaluateSanKuWithRyohan(step, true);
    assert.equal(relation.rokugai, name);
    assert.equal(relation.polarity, 'extreme_inauspicious');
  }
  assert.equal(evaluateSanKuWithRyohan(1, true).polarity, 'inauspicious');
  assert.equal(evaluateSanKuWithRyohan(2, true).polarity, 'auspicious');
  assert.deepEqual([1962, 2009, 2010, 2011, 2019, 2025, 2026, 2027, 2037, 2038].map((year) => getSuyaoYearMansion(year).name),
    ['胃', '斗', '斗', '女', '昴', '柳', '星', '张', '斗', '斗']);
  assert.equal(calculateSuyaoYearFlow(2021, 24).relation.relation, '安');
  assert.equal(calculateSuyaoMonthFlow(2026, 5, 0).mansion.name, '参');
  assert.deepEqual(calculateSuyaoMonthFlow(2026, 5, 0).ryohan, { startLunarDay: 9, endLunarDay: 29 });
  const leap = calculateSuyaoMonthFlow(2023, -2, 0);
  assert.equal(leap.ruleWeekday, calculateSuyaoMonthFlow(2023, 2, 0).firstDayWeekday);
  const person1 = { year: 1990, month: 3, day: 1 };
  const before = await calculate('suyao', { person1, targetDate: { year: 2026, month: 2, day: 16 }, question: '换年' });
  const after = await calculate('suyao', { person1, targetDate: { year: 2026, month: 2, day: 17 }, question: '换年' });
  assert.equal(before.data.timing.year.lunarYear, 2025);
  assert.equal(after.data.timing.year.lunarYear, 2026);
  const active = await calculate('suyao', { person1, targetDate: { year: 2026, month: 6, day: 23 }, question: '凌犯' });
  assert.equal(active.data.timing.day.isRyohan, true);
  assert.match(active.prompt.text, /【《宿曜经》二十七宿（含凌犯\/流年流月）】/);
  const defaultDay = await calculate('suyao', { person1, currentTime: '2026-06-23T00:00:00Z', question: '凌犯' });
  assert.deepEqual(defaultDay.data.input, { person1 });
  assert.deepEqual(defaultDay.data.timing, active.data.timing);
  const replay = await reprompt({ method: 'suyao', result: JSON.parse(JSON.stringify(defaultDay)), question: '再看凌犯', currentTime: '2026-06-25T00:00:00Z' });
  assert.match(replay.prompt.text, /2026年6月23日历表日宿/);
});

test('宿曜：中国传统二十八宿保留牛宿，值日与太阳月亮距星宿分列', async () => {
  assert.equal(TRADITIONAL_MANSIONS_28.length, 28);
  assert.equal(new Set(TRADITIONAL_MANSIONS_28.map(({ name }) => name)).size, 28);
  assert.deepEqual([0, 8, 27].map((i) => TRADITIONAL_MANSIONS_28[i].fullName), ['角木蛟', '牛金牛', '轸水蚓']);
  assert.ok(TRADITIONAL_MANSIONS_28.every(({ animal, dateSelectionImage }) => animal && dateSelectionImage));
  const pair = calculateMansion28Pair(TRADITIONAL_MANSIONS_28[0], TRADITIONAL_MANSIONS_28[16]);
  assert.equal(pair.quadrantRelation, '四象相冲');
  assert.equal(pair.animalRelation, '同气');
  assert.equal(pair.yaoRelation, '甲克乙');
  assert.equal(calculateMansion28Pair(TRADITIONAL_MANSIONS_28[0], TRADITIONAL_MANSIONS_28[18]).yaoRelation, '乙生甲');
  const person = createDefaultPersonalCase({ year: '2000', month: '1', day: '1', timeIndex: 'unknown' });
  const options = { flowYear: 2026 };
  for (const method of ['maya', 'suyao'] as const) {
    const expected = { year: 2026, month: 6, day: 15 };
    assert.deepEqual(buildPersonalChartPayload(person, method, '流年', options).targetDate, expected);
    assert.deepEqual(buildCompatibilityChartPayload(person, person, method, '流年', options).targetDate, expected);
  }
  const result = await calculate('suyao', buildCompatibilityChartPayload(person, person, 'suyao', '流年', options));
  const { mansions28, targetDay } = result.data;
  assert.equal(result.data.person1.clockProvided, false);
  assert.equal(mansions28.person1.duty.index28, result.data.person1.dutyMansion.index28);
  assert.equal(mansions28.targetDuty.index28, targetDay.dutyMansion.index28);
  assert.equal(mansions28.targetDuty.name, calculateDutyMansion28({ year: 2026, month: 6, day: 15 }).name);
  for (const position of [mansions28.person1.astronomical.sun, mansions28.person1.astronomical.moon]) {
    assert.ok(position.longitude >= 0 && position.longitude < 360);
    assert.ok(position.degreeInMansion >= 0 && position.degreeInMansion < 40);
  }
  assert.match(result.prompt.text, /【中国传统二十八星宿（演禽全宿）】/);
  assert.match(result.prompt.text, /双人演禽/);
});

test('宿曜：1582 年前与改历空档日期统一按外推格里历计算星期与值宿', async () => {
  const { calculateSuyaoData } = await import('../../src/systems/suyao');
  const preReform = await calculateSuyaoData({ person1: { year: 1582, month: 10, day: 4, timezone: 8 } });
  assert.equal(preReform.person1.dutyMansion.index28, preReform.mansions28.person1.duty.index28);
  assert.equal(preReform.person1.dutyMansion.name28, preReform.mansions28.person1.duty.mansionName);

  const reformGap = await calculateSuyaoData({ person1: { year: 1582, month: 10, day: 10, timezone: 8 } });
  assert.equal(reformGap.person1.dutyMansion.index28, reformGap.mansions28.person1.duty.index28);
  assert.equal(reformGap.person1.dutyMansion.name28, reformGap.mansions28.person1.duty.mansionName);
});

const NOW = '2026-06-15T04:00:00Z';

const TOPIC_CASES = [
  { topic: '事业', question: '最近想跳槽换工作，晋升发展顺利吗？' },
  { topic: '健康', question: '最近总是失眠乏力、身体不太舒服，健康调养需要注意什么？' },
  { topic: '抉择', question: '眼下有两个方案摆在面前，该留还是该转，怎么抉择？' },
] as const;

const SUYAO_P1 = { name: '林晨', year: 1990, month: 3, day: 1, hour: 12, minute: 0, timezone: 8 };
const SUYAO_P2 = { name: '周宁', year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8 };
const HD_B1 = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9042, longitude: 116.4074, timezone: 8 };
const HD_B2 = { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2304, longitude: 121.4737, timezone: 8 };
const MAYA_P1 = { name: '甲', year: 1990, month: 5, day: 15 };
const MAYA_P2 = { name: '乙', year: 1992, month: 8, day: 12 };

function extractBlock(text: string, headerPrefix: string): string {
  const start = text.indexOf(headerPrefix);
  assert.notEqual(start, -1, `缺少专轴标题：${headerPrefix}`);
  const rest = text.slice(start);
  const end = rest.indexOf('\n\n');
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

function assertCompactAndSafe(label: string, block: string, expectedTitle: string) {
  const lines = block.split('\n');
  assert.equal(lines.length, 3, `${label} 应为紧凑 3 行`);
  assert.ok(lines[0]!.startsWith(expectedTitle), `${label} 首行应为 ${expectedTitle}`);
  assert.doesNotMatch(block, /总分|成功率|打分|评分|确诊|处方|用药/u, `${label} 不得输出伪量化评分或医疗诊断词`);
}

test('通用与空问题在宿曜/人类图/玛雅历专轴中零输出', async () => {
  const genericQ = '最近整体情况怎么样？';
  const [sy, hd, my] = await Promise.all([
    calculate('suyao', { person1: SUYAO_P1, currentTime: NOW, question: genericQ }),
    calculate('human-design', { birth: HD_B1, currentTime: NOW, question: genericQ }),
    calculate('maya', { person1: MAYA_P1, currentTime: NOW, question: genericQ }),
  ]);

  assert.equal(buildSuyaoTopicFocusBlock(sy.data, ''), '');
  assert.equal(buildSuyaoTopicFocusBlock(sy.data, genericQ), '');
  assert.equal(buildHumanDesignTopicFocusBlock(hd.data, '   '), '');
  assert.equal(buildHumanDesignTopicFocusBlock(hd.data, genericQ), '');
  assert.equal(buildMayaTopicFocusBlock(my.data, ''), '');
  assert.equal(buildMayaTopicFocusBlock(my.data, genericQ), '');

  assert.doesNotMatch(sy.prompt.text, /【宿曜占事专轴/u);
  assert.doesNotMatch(hd.prompt.text, /【人类图占事专轴/u);
  assert.doesNotMatch(my.prompt.text, /【玛雅占事专轴/u);
});

test('宿曜 代表性占事专轴联动宿性四象、三九流时、凌犯与特殊日，且不混西洋星座宫位', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('suyao', {
      person1: SUYAO_P1,
      targetDate: { year: 2024, month: 2, day: 25 },
      question,
    });
    const block = extractBlock(res.prompt.text, '【宿曜占事专轴·');
    assertCompactAndSafe(`宿曜·${topic}`, block, `【宿曜占事专轴·${topic}】`);
    assert.match(block, /28宿值日/u);
    assert.match(block, /甘露吉祥日/u);
    assert.doesNotMatch(block, /太阳星座|上升点|宫位|第\d足/u);
    if (topic === '健康') assert.match(block, /非医疗诊断/u);
  }

  const ryohanRes = await calculate('suyao', {
    person1: SUYAO_P1,
    targetDate: { year: 2026, month: 6, day: 23 },
    question: '今天工作签约推进顺利吗？',
  });
  const ryohanBlock = extractBlock(ryohanRes.prompt.text, '【宿曜占事专轴·事业】');
  assert.match(ryohanBlock, /凌犯期/u);
});

test('人类图 代表性占事专轴联动类型策略、主权威顺位、中心状态与流日电磁通道', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('human-design', {
      birth: HD_B1,
      currentTime: NOW,
      question,
    });
    const block = extractBlock(res.prompt.text, '【人类图占事专轴·');
    assertCompactAndSafe(`人类图·${topic}`, block, `【人类图占事专轴·${topic}】`);
    assert.match(block, /(?:显示|生产|投射|反映)/u);
    assert.match(block, /(?:已定义|未定义|空白受制约)/u);
    assert.doesNotMatch(block, /五行|神煞|紫微|干支|十神|Human Design|electromagnetic/u);
    if (topic === '健康') assert.match(block, /非医疗诊断/u);
    if (topic === '抉择') assert.match(block, /唯一(?:主权威|内在权威)/u);
  }
});

test('玛雅历 代表性占事专轴联动图腾调性、波符城堡、五方神谕与流年流日共振', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('maya', {
      person1: MAYA_P1,
      currentTime: NOW,
      question,
    });
    const block = extractBlock(res.prompt.text, '【玛雅占事专轴·');
    assertCompactAndSafe(`玛雅·${topic}`, block, `【玛雅占事专轴·${topic}】`);
    assert.match(block, /波符第\d+\/13天/u);
    assert.match(block, /城堡/u);
    assert.match(block, /流年Kin/u);
    assert.match(block, /当日Kin/u);
    assert.doesNotMatch(block, /五行|神煞|紫微|太阳星座|宫位|生日换年|流年五方神谕/u);
    if (topic === '健康') assert.match(block, /非医疗诊断/u);
  }
});

test('三大体系双人合盘按婚恋/职场合作/亲子转译，亲子场景严禁婚恋措辞', async () => {
  const parentChildQ = '我和孩子亲子育儿沟通总是卡壳，日常怎么引导？\n【关系定位：亲子】';
  const workQ = '我们两人职场合作推进新项目，分工与边界怎么定？\n【关系定位：职场协作】';
  const loveQ = '我们婚恋感情最近有摩擦，未来怎么磨合？\n【关系定位：婚恋】';

  const [syChild, syWork, syLove, hdChild, hdWork, myChild, myWork] = await Promise.all([
    calculate('suyao', { person1: SUYAO_P1, person2: SUYAO_P2, currentTime: NOW, question: parentChildQ }),
    calculate('suyao', { person1: SUYAO_P1, person2: SUYAO_P2, currentTime: NOW, question: workQ }),
    calculate('suyao', { person1: SUYAO_P1, person2: SUYAO_P2, currentTime: NOW, question: loveQ }),
    calculate('human-design', { birth: HD_B1, birth2: HD_B2, currentTime: NOW, question: parentChildQ }),
    calculate('human-design', { birth: HD_B1, birth2: HD_B2, currentTime: NOW, question: workQ }),
    calculate('maya', { person1: MAYA_P1, person2: MAYA_P2, currentTime: NOW, question: parentChildQ }),
    calculate('maya', { person1: MAYA_P1, person2: MAYA_P2, currentTime: NOW, question: workQ }),
  ]);

  const forbiddenRomance = /伴侣|婚恋|恋爱|夫妻|复合|暧昧|桃花|另一半/u;

  const syChildBlock = extractBlock(syChild.prompt.text, '【宿曜占事专轴·家庭】');
  assert.doesNotMatch(syChildBlock, forbiddenRomance);
  assert.match(syChildBlock, /亲子|代际|长幼/u);
  assert.notEqual(
    extractBlock(syWork.prompt.text, '【宿曜占事专轴·事业】'),
    extractBlock(syLove.prompt.text, '【宿曜占事专轴·感情】'),
  );

  const hdChildBlock = extractBlock(hdChild.prompt.text, '【人类图占事专轴·家庭】');
  assert.doesNotMatch(hdChildBlock, forbiddenRomance);
  assert.match(hdChildBlock, /亲子合图/u);
  assert.match(extractBlock(hdWork.prompt.text, '【人类图占事专轴·事业】'), /职场合作分工/u);

  const myChildBlock = extractBlock(myChild.prompt.text, '【玛雅占事专轴·家庭】');
  assert.doesNotMatch(myChildBlock, forbiddenRomance);
  assert.match(myChildBlock, /亲子共时/u);
  assert.match(extractBlock(myWork.prompt.text, '【玛雅占事专轴·事业】'), /职场共创分工/u);
});

test('宿曜、人类图、玛雅历 reprompt 快照重算 100% 一致', async () => {
  const syQ = '最近跳槽换工作和晋升机会怎么样？';
  const sy = await calculate('suyao', { person1: SUYAO_P1, currentTime: NOW, question: syQ });
  const syFollow = await reprompt({ method: 'suyao', result: JSON.parse(JSON.stringify(sy)), question: syQ, currentTime: NOW });
  assert.equal(syFollow.prompt.text, sy.prompt.text);

  const hdQ = '眼下两个工作方案二选一，该怎么抉择？';
  const hd = await calculate('human-design', { birth: HD_B1, currentTime: NOW, question: hdQ });
  const hdFollow = await reprompt({ method: 'human-design', result: JSON.parse(JSON.stringify(hd)), question: hdQ, currentTime: NOW });
  assert.equal(hdFollow.prompt.text, hd.prompt.text);

  const myQ = '下个月研究生考试和备考节奏怎么稳住？';
  const my = await calculate('maya', { person1: MAYA_P1, currentTime: NOW, question: myQ });
  const myFollow = await reprompt({ method: 'maya', result: JSON.parse(JSON.stringify(my)), question: myQ, currentTime: NOW });
  assert.equal(myFollow.prompt.text, my.prompt.text);
});
