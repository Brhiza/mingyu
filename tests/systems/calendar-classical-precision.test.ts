import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';
import { resolveBoardClassicsData } from '../../src/app/components/boards/shared/board-classics';
import { pressuredStemElement } from '../../src/systems/qimen/combo-board';

const date = (year: number, month: number, day: number) => ({ year, month, day });
test('连续农历问期以末端滚年，保留正在进行的腊正跨年及中间闰月', () => {
  const span = (text: string, at = date(2025, 2, 4)) => inferFortuneScope(text, at.year, at).calendarPeriods?.ranges;
  assert.deepEqual(span('腊月至正月'), [{ start: date(2024, 12, 31), end: date(2025, 2, 27) }]);
  assert.deepEqual(span('腊月至2025年正月'), span('腊月至正月'));
  assert.deepEqual(span('夏历二月至四月', date(2025, 4, 10)), [{ start: date(2025, 2, 28), end: date(2025, 5, 26) }]);
  assert.deepEqual(span('2025年农历六月至七月'), [{ start: date(2025, 6, 25), end: date(2025, 9, 21) }]);
  assert.deepEqual(span('2025年农历闰五月至七月'), []);
});

test('公历混列日期和整月按同一锚年解析，日期本身不得扩为整月', () => {
  const at = date(2026, 11, 18);
  for (const text of ['2030年1月1日和2月', '2030年2月和1月1日', '2030-01-01、2月']) {
    const scope = inferFortuneScope(text, at.year, at);
    const first = date(2030, 1, 1);
    assert.deepEqual(scope.dates, [first], text);
    assert.deepEqual(scope.calendarPeriods?.ranges, [
      { start: first, end: first }, { start: date(2030, 2, 1), end: date(2030, 2, 28) },
    ], text);
  }
  assert.deepEqual(inferFortuneScope('2030年1月1日。另问2月', at.year, at).explicitYears, [2027, 2030]);
});

test('句首历史问期不因距今十二年以上而被当作出生，明确生辰与并列问期各归其位', () => {
  const scope = (question: string) => inferFortuneScope(question, 2026, date(2026, 6, 15));
  const first = date(2010, 1, 5);
  for (const text of ['公历2010年1月5日的运势', '2010年阳历1月5日的运势', '2010-01-05流日', '回顾一下，公历2010年1月5日的运势']) {
    assert.deepEqual(scope(text).anchorDate, first, text);
    assert.deepEqual(scope(text).years, [2010, 2011], text);
    assert.deepEqual(extractBirthProfiles(text).profiles, [], text);
  }
  assert.deepEqual(scope('农历2010年正月初一运势').anchorDate, date(2010, 2, 14));
  for (const text of ['我在2010年1月1日会怎么样？', '2010-01-01当天发生了什么', '2010年1月1日会有哪些变化？']) {
    assert.deepEqual(inferFortuneScope(text, 2026, date(2026, 2, 10), 1999).anchorDate, date(2010, 1, 1), text);
    assert.deepEqual(extractBirthProfiles(text).profiles, [], text);
  }
  assert.deepEqual(scope('我在2010年1月1日出生，会怎么样？').explicitYears, []);
  assert.deepEqual(extractBirthProfiles('出生日期：2010年1月1日，会怎么样？').profiles.map(p => p.year), [2010]);
  const paired = '公历1990年5月1日出生，公历2010年1月5日和公历2011年1月5日的运势';
  assert.deepEqual(scope(paired).dates, [first, date(2011, 1, 5)]);
  assert.deepEqual(extractBirthProfiles(paired).profiles.map(({ year }) => year), [1990]);
  assert.deepEqual(scope('出生于公历2010年1月5日的运势'), scope('的运势'));
  assert.deepEqual(extractBirthProfiles('出生于公历2010年1月5日的运势').profiles.map(({ year }) => year), [2010]);
});

test('单月背景取查询年，兼问当下和并列远年不丢，出生月不入窗', () => {
  const scope = (question: string) => inferFortuneScope(question, 2026, date(2026, 2, 10), 1999);
  const march = scope('公历2010年3月运势如何');
  assert.deepEqual(march.years, [2010, 2011]);
  assert.deepEqual(march.explicitYears, [2010]);
  assert.deepEqual(scope('公历2010年1月运势如何').years, [2009, 2010, 2011]);
  assert.deepEqual(scope('公历2010年3月和当前对比').years, [2010, 2026, 2027]);
  assert.deepEqual(scope('2010年3月和2012年5月运势如何').explicitYears, [2010, 2012]);
  assert.deepEqual(scope('2010年3月和明年运势如何').explicitYears, [2010, 2027]);
  assert.deepEqual(scope('我出生于公历2010年3月，想看今年运势'), scope('想看今年运势'));
  const september = scope('公历1999年9月整月运势如何');
  assert.deepEqual(september.dates, Array.from({ length: 30 }, (_, i) => date(1999, 9, i + 1)));
  assert.deepEqual(scope('公历1999年9月出生，整月运势如何').dates[0], date(2026, 2, 1));
});

test('奇门十干迫制以宫克干为据，壬水落外宫与飞盘中五须分判', () => {
  for (const gong of [2, 5, 8]) {
    assert.equal(pressuredStemElement({ gong, element: '土' }, '壬'), gong === 5 ? undefined : '水');
    assert.equal(pressuredStemElement({ gong, element: '土' }, '乙'), undefined);
  }
});

test('奇门摘要与逐宫正文去重后，三重全局制约仍须完整保留', async () => {
  const method = 'qimen';
  const input = { currentTime: '2025-01-11T06:00:00Z', question: '事业' };
  const result = await calculate(method, input);
  assert.equal(result.data.ganzhi.hour, '癸未');
  for (const promptProfile of ['standard', 'user', 'agent', 'audit', 'ultra-compact'] as const) {
    const { prompt } = await reprompt({ method, result, ...input }, { promptProfile });
    assert.match(prompt.text, /全局约束：门伏吟：[^\n]+；星反吟：[^\n]+；时干入墓：[^\n]+｜吉格折损：坎一宫、坤二宫、艮八宫/u);
    assert.equal(prompt.text.match(/全局约束：/gu)?.length, 1);
    // 超紧凑档按契约省去格局复述，九宫正文仍须逐宫列证。
    assert.match(prompt.text, /^坎一宫.*月奇受制/mu);
    assert.match(prompt.text, /^坤二宫.*死门.*青龙得光.*空亡申/mu);
    assert.match(prompt.text, /^艮八宫.*虎遁.*辛入墓/mu);
    if (promptProfile !== 'ultra-compact') assert.match(prompt.text, /吉格折损\/反凶检查：坎一宫［[^\n]+坤二宫［[^\n]+艮八宫［/u);
  }
});

test('终身局个人流运按出生秒裁剪，过长问期先取所选动态期的交集', async () => {
  const method = 'qimen-lifetime';
  const input = {
    birth: { year: 2000, month: 1, day: 1, hour: 12, minute: 4, second: 9, timezone: 8 },
    currentTime: '2026-08-09T01:00:00Z', question: '想看1990年工作',
  };
  const chart = await calculate(method, input);
  assert.match(chart.prompt.text, /出生前的年月只作历法参照[^]*所问区间内无可列流年/);
  const ask = async (question: string) => (await reprompt({ method, result: chart, currentTime: input.currentTime, question })).prompt.text;
  const crossed = await ask('看1999年12月到2000年1月事业');
  assert.match(crossed, /2000年立春前（己卯）.*2000-01-01T04:04:09\.000Z/);
  assert.match(crossed, /流月（十二节五虎遁，当地起含止不含）：\[2000-01-01 12:04:09/);
  const question = '看2020年1月1日到2060年1月1日事业';
  assert.match(await ask(question), /连续问期超过31个年份，请分段提问/);
  const clipped = await calculate(method, { ...input, question, periodRange: { startDate: '2026-01-01', endDate: '2026-02-01' } });
  assert.doesNotMatch(clipped.prompt.text, /超过31个年份/);
  assert.match(clipped.prompt.text, /流月（十二节五虎遁，当地起含止不含）：\[2026-01-01 00:00:00/);
});

test('六爻同一卦内真假空、月破有救无救须分别标出，盘面和换派选典一致', async () => {
  const method = 'liuyao';
  for (const [utc, yaos, chapter, condition] of [
    ['2025-06-15', [9, 8, 8, 8, 8, 8], '旬空章', /第1爻本爻空亡（真空.*第4爻本爻空亡（假空/],
    ['2025-07-08', [6, 7, 7, 8, 8, 8], '月破章', /第1爻有救应；第4爻未见救应/],
  ] as const) {
    const request = { currentTime: utc + 'T04:00:00Z', question: '求财', prompt: { includeClassics: true } };
    const result = await calculate(method, { ...request, liuyao: { method: 'manual', yaos: [...yaos] } });
    const board = await resolveBoardClassicsData(method, JSON.parse(JSON.stringify(result.data)));
    const matches = board!.excerpts.filter(item => item.chapter?.endsWith(chapter));
    assert.equal(matches.length, 1);
    assert.match(matches[0].condition!, condition);
    const replayed = await reprompt({ ...request, method, result, prompt: { includeClassics: true, schools: ['zengshanbuyi'] } });
    for (const prompt of [result.prompt, replayed.prompt]) {
      assert.ok(prompt.text.includes(matches[0].condition!));
      assert.ok(prompt.text.includes(matches[0].counterCondition!));
    }
  }
});
