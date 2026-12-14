import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { dailyCalendarFacts } from '../../src/systems/fortune/timeline-match';

const base = { question: '核对排盘', currentTime: '2026-06-15T04:00:00Z' };
const birth = { year: 1990, month: 6, day: 22, timezone: 8, clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } } as const;
const second = { ...birth, year: 1996, timezone: -5, clock: { ...birth.clock, hour: 18 } };
const corrected = { ...birth, applyChinaDst: true };
const gender = 'male';

test('早晚子分日默认五鼠遁与反推出生区间一致', async () => {
  const rules = { ziHourMode: 'split-zi' } as const;
  const result = await calculate('bazi', { ...base, gender, birth, rules });
  const pillars = { year: '庚午', month: '壬午', day: '戊午', hour: '甲子' };
  assert.ok(result.data.chart);
  for (const key of ['year', 'month', 'day', 'hour'] as const) assert.equal(result.data.chart.pillars[key].ganZhi, pillars[key]);
  assert.match(result.prompt.text, /五鼠遁已按次日日干起时/);
  const reverse = await calculate('bazi-reverse', { ...base, pillars, rules, startYear: 1990, endYear: 1990 });
  assert.equal(reverse.data.candidateCount, 1);
  assert.equal(reverse.data.candidates[0].start, '1990-06-22T23:00:00+08:00');
  assert.equal(reverse.data.candidates[0].end, '1990-06-23T00:00:00+08:00');
  assert.match(reverse.prompt.text, /晚子按次日日干起时/);
});

test('中国夏令时回拨重复读数的前后两个候选均要提示', async () => {
  for (const hour of ['甲子', '乙丑']) {
    const result = await calculate('bazi-reverse', {
      ...base, pillars: { year: '庚午', month: '乙酉', day: '甲申', hour }, applyChinaDst: true, startYear: 1990, endYear: 1990,
    });
    const hit = result.data.candidates.find((item) => item.end.startsWith('1990-09-16'));
    assert.equal(hit?.chinaDst?.ambiguousFallback, true);
    assert.equal(hit?.chinaDst?.inDst, hour === '甲子');
    assert.match(result.prompt.text, /回拨/);
  }
});

test('夏令时跨晚子退亥时，八字合盘备选与启用校正的单盘相同', async () => {
  const single = await calculate('bazi', { ...base, gender, birth: corrected });
  assert.equal(single.data.chart?.pillars.hour.ganZhi, '癸亥');
  const pair = await calculate('bazi-synastry', { ...base, person1: { ...birth, gender }, person2: { ...second, gender: 'female' } });
  assert.match(pair.prompt.text, /22:10已退入亥时，时柱改「癸亥」/);
  assert.match(pair.prompt.text, /西经92\.0°以西/);
});

test('紫微合盘据校正时辰列出命宫，八紫合参区分已校正与待核', async () => {
  const single = await calculate('ziwei', { ...base, gender, birth: corrected });
  assert.match(single.prompt.text, /命宫未/);
  const pair = await calculate('ziwei-synastry', { ...base, person1: { birth, gender }, person2: { birth: second, gender: 'female' } });
  assert.match(pair.prompt.text, /退入亥时：命宫未\[武曲·贪狼\]/);
  assert.match(pair.prompt.text, /西经92\.0°以西/);
  const raw = await calculate('bazi-ziwei', { ...base, birth, gender });
  const applied = await calculate('bazi-ziwei', { ...base, birth: corrected, gender });
  assert.match(raw.prompt.text, /可能处于中国历史夏令时，未启用校正/);
  assert.match(applied.prompt.text, /已按中国历史夏令时折回标准时/);
});

test('即时紫微分列民用时与晚子排盘日，追问保留安星流派', async () => {
  const result = await calculate('instant', { ...base, type: 'ziwei', ziweiRules: {algorithm: 'zhongzhou'}, at: '2024-02-09T15:00:00Z' });
  const again = await reprompt({ method: 'instant', result, question: '核对安星方法' });
  for (const text of [result.prompt.text, again.prompt.text]) {
    assert.match(text, /2024-02-09 23:00:00/);
    assert.match(text, /排盘日：2024-02-10（二〇二四年正月初一）晚子时/);
    assert.match(text, /中州安星/);
  }
});

test('单项节气索引 0 指向上一公历年冬至', async () => {
  const result = await calculate('calendar', { ...base, calendar: { kind: 'solar-term', year: 2024, index: 0 } });
  assert.match(result.prompt.text, /0\. 冬至.*2023-12-22/);
  assert.match(result.prompt.text, /上一公历年/);
});

test('字典缺字不跨字生成总格，筛选条件不得互相矛盾', async () => {
  const result = await calculate('character-query', { ...base, query: { kind: 'text', text: '福𠀀安', includeReferences: false } });
  assert.ok('totalKangxiStrokes' in result.data.result);
  assert.equal(result.data.result.totalKangxiStrokes, null);
  assert.match(result.prompt.text, /未收录𠀀，不合计/);
  for (const filter of [{ pinyin: '123' }, { strokes: 8, strokesMin: 9 }]) {
    await assert.rejects(() => calculate('character-query', { ...base, query: { kind: 'search', ...filter } }));
  }
});

test('单名辈分字与姓名分析共用五格，命名时区反映夏令时实拨', async () => {
  const name = await calculate('chinese-name', { ...base, fullName: '王安', birth: corrected });
  assert.match(name.prompt.text, /23:10:00（UTC\+09:00）；已扣中国历史夏令时，标准时 1990-06-22 22:10:00/);
  const result = await calculate('chinese-naming', { ...base, surname: '王', givenNameLength: 1, generationCharacter: '安' });
  assert.deepEqual(result.data.selectedCharacters, ['安']);
  assert.equal(result.data.candidates.length, 1);
  assert.equal(result.data.candidates[0].analysis.rawGrids.tian, 5);
  assert.deepEqual(result.data.candidates[0].analysis.rawGrids, name.data.analysis.rawGrids);
});

test('黄历末日的晚子时沿用次日限制，查询长度不改变吉时', async () => {
  const criteria = { ...base, topic: 'custom', customKeyword: '祈福', startDate: '2026-01-04' };
  const one = await calculate('almanac', { ...criteria, endDate: '2026-01-04' });
  const two = await calculate('almanac', { ...criteria, endDate: '2026-01-05' });
  const hours = one.data.recommendations.ranked[0].bestHours;
  const page = await calculate('almanac', { ...criteria, endDate: '2026-01-05', page: { offset: 0, limit: 1 } });
  assert.deepEqual(hours, two.data.recommendations.ranked.find((d) => d.date === criteria.startDate)?.bestHours);
  assert.deepEqual(page.data.recommendations.ranked.map((d) => [d.date, d.bestHours]), [[criteria.startDate, hours]]);
  assert.ok(!hours.some((h) => h.name === '晚子时'));
});

test('日运在北京时间正午截取节气与年月柱，时间线另列本日交节时刻', async () => {
  for (const [day, term, year, month] of [[4, '大寒', '癸卯', '乙丑'], [5, '立春', '甲辰', '丙寅']] as const) {
    const result = await calculate('fortune', { ...base, scope: 'daily', target: { year: 2024, month: 2, day } });
    const facts = dailyCalendarFacts(2024, 2, day);
    assert.equal(result.data.calendar.solarTerm, term);
    assert.ok(result.prompt.text.includes('节气：' + term));
    assert.equal(result.data.calendar.ganzhi.year, year);
    assert.equal(result.data.calendar.ganzhi.month, month);
    assert.equal(facts.monthGanZhi, month);
    if (day === 4) assert.equal(facts.solarTermInfo?.time, '16:27:07');
  }
});

const person = { kind: 'gua', mingGua: '坎' } as const;
const house = { kind: 'measurement', reading: 'sit', degree: 355, northReference: 'magnetic', magneticDeclinationDegrees: 5 } as const;
const orientation = { ...house, kind: 'degree', degree: 175, reading: 'facing' } as const;

test('八宅坐山与玄空、合参向首测量换算一致，未给流年时保持原建运', async () => {
  const bazhai = await calculate('bazhai', { ...base, person, house });
  const opts = { ...base, person, orientation, construction: { year: 2008 } };
  const natal = await calculate('residential', opts);
  const flow = await calculate('residential', { ...opts, flow: { kind: 'date', year: 2045, month: 6, day: 20 } });
  for (const result of [bazhai, natal, flow]) assert.match(result.prompt.text, /磁偏角5°；修正后坐山0°/);
  assert.doesNotMatch(natal.prompt.text, /按9运|九运当下/);
  assert.match(flow.prompt.text, /按1运/);
  assert.doesNotMatch(flow.prompt.text, /九运当下/);
});

test('玄空 1900 年立春前仍能排 1899 年岁方，晚子换日包含流日二黑', async () => {
  const result = await calculate('xuankong', { ...base, orientation, construction: { year: 1898 }, flow: { kind: 'date', year: 1900, month: 1, day: 1, hour: 23 } });
  assert.match(result.prompt.text, /磁偏角5°；修正后坐山0°/);
  assert.match(result.prompt.text, /流年岁方（己亥年）/);
  assert.match(result.prompt.text, /23时按子初换入次日/);
  assert.match(result.prompt.text, /日二黑/);
});

test('立春交节在民用晚子，未知时辰真太阳时退亥须同时退回日柱', async () => {
  const date = { year: 2017, month: 2, day: 3, timezone: 8 };
  const unknown = await calculate('bazi', { ...base, gender, birth: { ...date, clock: { kind: 'unknown' } } });
  const exact = await calculate('bazi', { ...base, gender, birth: {
    ...date, clock: { kind: 'exact', hour: 23, minute: 34, second: 5 }, timeStandard: 'true-solar', longitude: 114,
  } });
  assert.ok(exact.data.chart);
  assert.equal(exact.data.chart.pillars.day.ganZhi, '辛酉');
  assert.equal(exact.data.chart.pillars.hour.ganZhi, '己亥');
  assert.match(unknown.prompt.text, /交节后尚见「丁酉 壬寅 辛酉 亥时」/);
  assert.doesNotMatch(unknown.prompt.text, /交节后尚见「丁酉 壬寅 壬戌 亥时」/);
});

test('运势日历、月内逐日与节气月采样传递历表警示，区分已知差异和近午夜风险', async () => {
  for (const [year, month, day] of [[2057, 9, 28], [2089, 9, 4], [2097, 8, 7]]) {
    const target = { year, month, day };
    const daily = await calculate('fortune', { ...base, scope: 'daily', target });
    const warning = daily.data.calendar.lunarDateWarning;
    assert.ok(warning);
    assert.match(warning, year === 2057 ? /相差一天/ : /目前同日/);
    const monthly = await calculate('fortune', { ...base, scope: 'monthly', target: { year, month } });
    assert.ok(monthly.data.timeline.days);
    assert.equal(monthly.data.timeline.days[day - 2].lunarDateWarning, undefined);
    assert.equal(monthly.data.timeline.days[day - 1].lunarDateWarning, warning);
    const yearly = await calculate('fortune', { ...base, scope: 'yearly', target: { year } });
    assert.ok(yearly.data.timeline.months?.some(item => item.lunarDateWarning === warning));
    for (const result of [daily, monthly, yearly]) {
      assert.equal(result.prompt.text.split(warning).length, 2);
      assert.ok(result.data.markdown.includes(warning));
    }
  }
});
