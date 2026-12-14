import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { annualAgeParts } from '../../src/systems/shared/flow-window';

const currentTime = '2026-02-10T12:15:00+08:00';
const birth = { year: 1999, month: 10, day: 1, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 5, second: 0 } } as const;
const person1 = { birth, gender: 'male', rules: { horoscopeDivide: 'exact' } } as const;
const person2 = { birth: { ...birth, year: 1997, day: 2 }, gender: 'female', rules: { horoscopeDivide: 'normal', dayDivide: 'current' } } as const;
const question = '2030年1月1日和2月，合作的岁运怎么理解？';
const referenceTime = '2026-02-03T12:00:00+08:00';
const combinedDays = (text: string) => text.match(/^\d{4}-\d{2}-\d{2} 八字：.+/gmu) ?? [];

test('八紫合参依明示参考日而非提问时刻，单日、并列日与连续日不额外取邻日，换派凭原盘', async () => {
  const source = { birth, gender: 'male', currentTime, referenceTime };
  const original = await calculate('bazi-ziwei', { ...source, question: '只看本命' });
  assert.deepEqual(combinedDays(original.prompt.text), []);
  const repromptToken = await packRepromptToken(original);
  const prompt = { baziSchools: ['ziping', 'geju'], ziweiSchools: ['feixing', 'sanhe'] };
  for (const [question, days] of [
    ['今天的运势', [3]], ['今天和2月5日', [3, 5]], ['今天到2月5日', [3, 4, 5]], ['明天到周末', [4, 5, 6, 7, 8]],
  ] as const) {
    const ask = { question, prompt, currentTime: '2026-03-12T12:00:00+08:00' };
    const direct = await calculate('bazi-ziwei', { ...source, ...ask });
    const rows = combinedDays(direct.prompt.text);
    assert.deepEqual(rows.map(line => Number(line.slice(8, 10))), days);
    if (days[0] === 3) {
      assert.match(rows[0], /\[00:00:00～23:00:00\)戊申.*\[23:00:00～02-04 00:00:00\)己酉；紫微：同段依次戊申\(田宅·忌天机\)、己酉\(官禄·忌文曲\)/u);
    }
    for (const answer of [
      await reprompt({ method: 'bazi-ziwei', result: JSON.parse(JSON.stringify(original)), ...ask }),
      await reprompt({ repromptToken, ...ask }, { promptProfile: 'ultra-compact' }),
    ]) assert.deepEqual(combinedDays(answer.prompt.text), rows);
  }
});

test('八紫合参分别裁剪北京日和出生地民用日，跨出生、不同日界和未定时辰不串盘', async () => {
  const source = { birth: { ...birth, timezone: -7 }, gender: 'male', currentTime, referenceTime };
  const early = await calculate('bazi-ziwei', { ...source, question: '公历1999年9月30日和10月1日运势' });
  const [a, b] = combinedDays(early.prompt.text);
  assert.equal(a, '1999-09-30 八字：无有效段；紫微：无有效段');
  assert.match(b, /^1999-10-01 八字：无有效段；紫微：1999-10-01 12:05–23:00（UTC-7，终点不含）丙戌/u);
  const local = await calculate('bazi-ziwei', { ...source, question: '今天和2月5日运势', baziRules: { ziHourMode: 'split-zi' } });
  const rows = combinedDays(local.prompt.text);
  assert.deepEqual(rows.map(row => row.slice(0, 10)), ['2026-02-02', '2026-02-05']);
  assert.match(rows[0], /八字：丁未.*紫微：2026-02-02 00:00–23:00（UTC-7，终点不含）丁未.*23:00–2026-02-03 00:00（UTC-7，终点不含）戊申/u);
  const uncertain = await calculate('bazi-ziwei', { ...source, birth: { ...birth, clock: { kind: 'unknown' } }, question: '今天的运势' });
  assert.deepEqual(combinedDays(uncertain.prompt.text), []);
});

test('参考日尚未立春及春节，历史月份仍按原年取窗，出生前整月不给当前流运', async () => {
  for (const method of ['bazi', 'ziwei'] as const) {
    const input = { birth, gender: 'male', currentTime: '2026-01-01T15:00:00+08:00' };
    const history = await calculate(method, { ...input, question: '公历2010年3月运势如何？' });
    const annual = history.prompt.text.match(/^流年：[^\n]*(?:\n- [^\n]*)*/mu)?.[0];
    assert.ok(annual);
    assert.match(annual, /2010庚寅[\s\S]+2011辛卯/u);
    assert.doesNotMatch(annual, /202[56][乙丙]/u);
    assert.match(history.prompt.text, /所问公历月：2010\/3/u);
    const before = await calculate(method, { ...input, question: '公历1999年9月整月运势如何？' });
    assert.match(before.prompt.text, /所问日期早于出生日期/u);
    assert.doesNotMatch(before.prompt.text, /^(?:流年：|流月\(|流日：|参考流日（)/mu);
  }
});

test('指定出生前一天，不拿相邻生日代答；多日跨出生仍实际列出从生时起的流日', async () => {
  const question = '公历1999年9月30日运势如何？';
  for (const method of ['bazi', 'ziwei'] as const) {
    const base = { birth, gender: 'male', currentTime };
    const exact = await calculate(method, { ...base, question });
    const mixed = await calculate(method, { ...base, question: '公历1999年9月30日和10月1日运势如何？' });
    const segment = method === 'bazi' ? /流日：\[北京1999-10-01 12:05:00/u : /参考流日（[^\n]+1999\/10\/1：1999-10-01 12:05/u;
    assert.match(mixed.prompt.text, segment);
    assert.doesNotMatch(mixed.prompt.text, /所问日期早于出生日期/u);
    for (const result of [
      exact,
      await reprompt({ method, question, currentTime, result: JSON.parse(JSON.stringify(mixed)) }),
      await reprompt({ currentTime, question, repromptToken: await packRepromptToken(mixed) }),
    ]) {
      assert.match(result.prompt.text, /所问日期早于出生日期（(?:北京|出生地)1999-10-01），不列个人岁运/u);
      assert.doesNotMatch(result.prompt.text, /^(?:流年：|流月\(|流日：|参考流日（)/mu);
    }
  }
  const almanac = await calculate('almanac', { question, currentTime, topic: 'move', startDate: '1999-09-30', endDate: '1999-09-30' });
  assert.match(almanac.prompt.text, /1999-09-30/u);
});

test('同一出生瞬间，八字流日用北京日界，紫微流日用出生地民用日界', async () => {
  const local = { ...birth, timezone: -7, clock: { ...birth.clock, hour: 21, minute: 50 } };
  const args = { birth: local, gender: 'male', currentTime, question: '公历1999年10月1日运势如何？' };
  assert.match((await calculate('bazi', args)).prompt.text, /所问日期早于出生日期（北京1999-10-02）/u);
  assert.match((await calculate('ziwei', args)).prompt.text, /1999-10-01 21:50–23:00（UTC-7，终点不含）/u);
});
test('回顾历史日时，背景流年只补入目标日实际年柱，不引入当前年份', async () => {
  const question = '回顾一下，公历2010年2月8日运势';
  // 2 月 8 日在 2010 年 2 月 4 日立春之后、2 月 14 日正月初一之前。
  for (const [method, rules, includePrevious] of [
    ['bazi', { yearBoundary: 'lichun' }, false],
    ['bazi', { yearBoundary: 'lunar-new-year' }, true],
    ['ziwei', { horoscopeDivide: 'exact' }, false],
    ['ziwei', { horoscopeDivide: 'normal' }, true],
  ] as const) {
    const result = await calculate(method, { question, birth, gender: 'male', currentTime, rules });
    const annual = result.prompt.text.match(/^流年：[^\n]*(?:\n- [^\n]*)*/mu)?.[0];
    assert.ok(annual);
    assert.equal(annual.includes('2009己丑'), includePrevious);
    assert.match(annual, /2010庚寅[\s\S]+2011辛卯/u);
    assert.doesNotMatch(annual, /202[56][乙丙]/u);
  }
});
const windows = [
  '2030-01-01 00:00:00～01-02 00:00:00',
  '2030-02-01 00:00:00～02-03 00:00:00',
  '2030-02-03 00:00:00～02-04 03:08:28',
  '2030-02-04 03:08:28～03-01 00:00:00',
];
test('紫微合盘并列日和月，两人各用立春和正月初一，四化只随各自年界换', async () => {
  const base = { currentTime, question, person1, person2 };
  const result = await calculate('ziwei-synastry', base);
  const at = await calculate('ziwei-synastry', { ...base, referenceTime: '2030-02-03T12:00:00+08:00' });
  assert.equal(at.data.horoscopeComparison!.person1.yearly.heavenlyStem, '己');
  assert.equal(at.data.horoscopeComparison!.person2.yearly.heavenlyStem, '庚');
  for (const response of [
    result,
    await reprompt({ method: 'ziwei-synastry', question, currentTime, result: JSON.parse(JSON.stringify(result)) }),
    await reprompt({ question, currentTime, repromptToken: await packRepromptToken(result) }),
  ]) {
    const rows = response.prompt.text.split('\n').filter(l => /^  - 20\d\d..\[北京2030/.test(l));
    assert.equal(rows.length, 8);
    for (const [i, row] of rows.entries()) {
      const before = i % 4 < (i < 4 ? 3 : 2);
      assert.ok(row.startsWith('  - ' + (before ? '2029己酉' : '2030庚戌') + '[北京' + windows[i % 4] + ')'));
      assert.match(row, before ? /禄武曲@.*忌文曲@/ : /禄太阳@.*忌天同@/);
    }
  }
});

test('八字合盘不把单日扩成整月，正月初一和立春取法分别裁切二月', async () => {
  for (const [rules, start] of [[undefined, '02-04 03:08:28'], [{ yearBoundary: 'lunar-new-year' }, '02-03 00:00:00']] as const) {
    const result = await calculate('bazi-synastry', { question, currentTime, rules,
      person1: { ...birth, gender: 'male' }, person2: { ...person2.birth, gender: 'female' } });
    const rows = result.prompt.text.match(/20\d\d..\[北京2030-[^)]+\)/g);
    const expected = ['2029己酉[北京' + windows[0] + ')', '2029己酉[北京2030-02-01 00:00:00～' + start + ')',
      '2030庚戌[北京2030-' + start + '～03-01 00:00:00)'];
    assert.deepEqual(rows, [...expected, ...expected]);
  }
});

test('年龄与全年同时出现，交界秒只落在右段，单问年龄不延展', () => {
  const startTimestamp = Date.UTC(2026, 0, 1) - 8 * 3600000;
  const endTimestamp = Date.UTC(2027, 0, 1) - 8 * 3600000;
  const birthday = Date.UTC(2026, 9, 1, 4, 5);
  const ages = [{ startTimestamp: birthday, endTimestamp: Date.UTC(2027, 9, 1, 4, 5), ageLabel: '27周岁' }];
  const right = { startTimestamp: birthday, endTimestamp, ageLabel: '27周岁' };
  assert.deepEqual(annualAgeParts({ startTimestamp, endTimestamp }, ages, false), [right]);
  assert.deepEqual(annualAgeParts({ startTimestamp, endTimestamp }, ages, true), [
    { startTimestamp, endTimestamp: birthday, ageLabel: '' }, right,
  ]);
});
