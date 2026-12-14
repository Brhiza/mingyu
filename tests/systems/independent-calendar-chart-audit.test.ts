import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';

const base = { question: '核对日期、时辰和盘面', currentTime: '2026-06-15T04:00:00Z' };
const birth = { year: 2024, month: 2, day: 10, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } } as const;
const second = { ...birth, day: 11, clock: { ...birth.clock, hour: 2 } };
const gender = 'male';

// 甲辰年、正月初一甲辰日由香港天文台年历 2024 二月页给定。
// 月干、时干按天文台天干地支表 4、5 逐项查取，不调用被测代码的排盘函数。
const p1 = ['甲辰', '丙寅', '甲辰', '庚午'];
const p2 = ['甲辰', '丙寅', '乙巳', '丁丑'];
function checkPillars(chart: { pillars: Record<string, { ganZhi: string }> }, expected = p1) {
  assert.deepEqual(['year', 'month', 'day', 'hour'].map(key => chart.pillars[key].ganZhi), expected);
}

test('天文台 2024 年历正月初一、雨水分钟与黄历、日运、节气提示', async () => {
  const calendar = await calculate('calendar', { ...base, calendar: { kind: 'solar-term', year: 2024, index: 4 } });
  assert.equal(calendar.data.result.kind, 'solar-term');
  const [rain] = calendar.data.result.terms;
  assert.equal(rain.name, '雨水');
  assert.equal(rain.targetLongitudeDegrees, 330);
  assert.equal(rain.utcDateTime.slice(0, 16), '2024-02-19T04:13');
  assert.match(calendar.prompt.text, /雨水.*2024-02-19 12:13/);
  const almanac = await calculate('almanac', { ...base, topic: 'move', startDate: '2024-02-10', endDate: '2024-02-11' });
  assert.deepEqual(almanac.data.days.map(d => d.ganzhi.day), ['甲辰', '乙巳']);
  assert.match(almanac.prompt.text, /2024-02-10.*正月初一.*甲辰日/);
  assert.match(almanac.prompt.text, /2024-02-11.*正月初二.*乙巳日/);
  const fortune = await calculate('fortune', { ...base, scope: 'daily', target: { year: 2024, month: 2, day: 10 } });
  assert.deepEqual(fortune.data.calendar.ganzhi, { year: '甲辰', month: '丙寅', day: '甲辰' });
  assert.match(fortune.prompt.text, /正月初一.*星期六.*节气：立春/);
  assert.match(fortune.prompt.text, /月柱 丙寅.*日柱 甲辰/);
});

test('由已知甲辰日和乙巳日求日时柱，核单盘、双盘和反推半开时间窗', async () => {
  const a = await calculate('bazi', { ...base, birth, gender });
  checkPillars(a.data.chart!);
  assert.match(a.prompt.text, /时柱庚午/);
  const pair = await calculate('bazi-synastry', { ...base, person1: birth, person2: second, relationship: 'career' });
  checkPillars(pair.data.charts.person1!);
  checkPillars(pair.data.charts.person2!, p2);
  assert.match(pair.prompt.text, /日柱乙巳.*时柱丁丑/);
  const reverse = await calculate('bazi-reverse', {
    ...base, pillars: { year: '甲辰', month: '丙寅', day: '甲辰', hour: '庚午' }, startYear: 2024, endYear: 2024,
  });
  assert.deepEqual(reverse.data.candidates.map(c => [c.start, c.end]), [['2024-02-10T11:00:00+08:00', '2024-02-10T13:00:00+08:00']]);
  assert.match(reverse.prompt.text, /2024-02-10.*11:00.*13:00/);
});

test('正月从寅起子时，逆数安命顺数安身，遍历十二时支与即时四柱', async () => {
  const branches = [...'子丑寅卯辰巳午未申酉戌亥'];
  const stemByHour = [...'甲乙丙丁戊己庚辛壬癸甲乙'];
  for (const [index, branch] of branches.entries()) {
    const at = '2024-02-10T' + String(index * 2).padStart(2, '0') + ':00:00+08:00';
    const { data, prompt } = await calculate('instant', { ...base, at, type: 'bazi-ziwei' });
    checkPillars(data.bazi!, [...p1.slice(0, 3), stemByHour[index] + branch]);
    const soul = branches[(14 - index) % 12], body = branches[(2 + index) % 12];
    assert.deepEqual([data.ziwei!.soulBranch, data.ziwei!.bodyBranch], [soul, body], at);
    assert.ok(prompt.text.includes('命宫：' + soul + '；身宫：' + body), at);
  }
  const single = await calculate('ziwei', { ...base, birth, gender });
  assert.ok('natal' in single.data);
  assert.deepEqual([single.data.natal.soulBranch, single.data.natal.bodyBranch], ['申', '申']);
  assert.match(single.prompt.text, /命宫申，身宫申.*正月初一/);
  const together = await calculate('bazi-ziwei', { ...base, birth, gender });
  checkPillars(together.data.charts.bazi.chart!);
  assert.ok('natal' in together.data.charts.ziwei);
  assert.equal(together.data.charts.ziwei.natal.soulBranch, '申');
  assert.match(together.prompt.text, /命宫申/);
  const pair = await calculate('ziwei-synastry', {
    ...base, person1: { birth, gender }, person2: { birth: second, gender: 'female' }, relationship: 'career',
  });
  const charts = pair.data.charts;
  for (const [chart, expected] of [[charts.person1, ['申', '申']], [charts.person2, ['丑', '卯']]] as const) {
    assert.ok('natal' in chart);
    assert.deepEqual([chart.natal.soulBranch, chart.natal.bodyBranch], expected);
  }
  assert.match(pair.prompt.text, /甲辰 丙寅 甲辰 庚午.*甲辰 丙寅 乙巳 丁丑/);
});

test('查字、姓名、起名对照手算五格，含复姓单名', async () => {
  for (const [surname, strokes] of [['王', [4]], ['司馬', [5, 10]]] as const) {
    const fullName = surname + '安';
    const total = strokes.reduce<number>((a, b) => a + b, 0);
    const grids = { tian: total + (strokes.length === 1 ? 1 : 0), ren: strokes.at(-1)! + 6,
      di: 7, wai: strokes.length === 1 ? 2 : strokes[0] + 1, zong: total + 6 };
    const chars = await calculate('character-query', { ...base, query: { kind: 'text', text: fullName } });
    assert.ok('characters' in chars.data.result);
    assert.deepEqual(chars.data.result.characters.map(c => c.detail!.kangxiStrokes), [...strokes, 6]);
    assert.equal(chars.data.result.totalKangxiStrokes, grids.zong);
    const name = await calculate('chinese-name', { ...base, fullName, surnameLength: strokes.length });
    assert.deepEqual(name.data.analysis.rawGrids, grids);
    assert.ok(name.prompt.text.includes('总格：' + grids.zong));
    const naming = await calculate('chinese-naming', { ...base, surname, givenNameLength: 1, generationCharacter: '安' });
    assert.equal(naming.data.candidates.length, 1);
    assert.deepEqual(naming.data.candidates[0].analysis.rawGrids, grids);
    assert.ok(naming.prompt.text.includes('总格' + grids.zong));
  }
});

test('八宅、玄空与住宅在八方正中按相反读数和负磁偏角还原同一坐向，核九星顺飞', async () => {
  const person = { kind: 'gua', mingGua: '坎' };
  const centers = [...'子艮卯巽午坤酉乾'];
  for (const [i, sit] of centers.entries()) {
    const facing = centers[(i + 4) % 8];
    const gua = '坎艮震巽离坤兑乾'[i];
    const house = { kind: 'measurement', reading: 'sit', degree: i * 45, northReference: 'true' };
    const bazhai = await calculate('bazhai', { ...base, person, house });
    assert.deepEqual(bazhai.data.houses.map(h => [h.sitMountain, h.facingMountain, h.houseGua]), [[sit, facing, gua]]);
    assert.ok(bazhai.prompt.text.includes(sit + '山' + gua + '宅'));
    const orientation = { kind: 'degree', reading: 'facing', degree: (i * 45 + 185) % 360, northReference: 'magnetic', magneticDeclinationDegrees: -5 };
    const input = { ...base, orientation, construction: { year: i % 2 ? 2009 : 2025 } };
    const x = await calculate('xuankong', input);
    const r = await calculate('residential', { ...input, person });
    for (const chart of [x.data.charts[0], r.data.xuankong!.charts[0]]) {
      const yun = i % 2 ? 8 : 9;
      assert.deepEqual([chart.sitMountain, chart.facingMountain, chart.period.yun], [sit, facing, yun]);
      assert.equal(chart.palaces.length, 9);
      for (const palace of chart.palaces) assert.equal(palace.period, (yun + palace.earth + 3) % 9 + 1);
    }
    for (const result of [x, r]) assert.ok(result.prompt.text.includes(sit + '山' + facing + '向'));
    const again = await reprompt({ ...base, result: r, method: 'residential' });
    assert.ok(again.prompt.text === r.prompt.text);
  }
});
