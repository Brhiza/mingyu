import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import {
  calculateSuyaoMonthFlow, calculateSuyaoYearFlow, computeSanjiuRelation,
  evaluateSanKuWithRyohan, getSuyaoYearMansion, isRyohanDay, merge28To27Index, RYOHAN_LUNAR_MONTH_RULES,
} from '../../src/systems/suyao';
import { calculateDutyMansion28, calculateMansion28Pair, TRADITIONAL_MANSIONS_28 } from '../../src/systems/suyao/mansions28';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import worker from '../../src/worker';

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

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'suyao' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'suyao', input });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'suyao', arguments: input } });
  assert.equal(mcp.status, 200);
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
  assert.equal(calculateSuyaoYearFlow(2021, 24).relation.relation, '坏');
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
