import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { resolveFortuneSubjectAge } from '../../src/systems/fortune/calendar';
import { flyingStarCandidates } from '../../src/app/components/boards/traditional/flying-star-candidates';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

test('纽约回拨的两次 01:30 分别等效 UTC 05:30、06:30，真太阳时与时辰按实际瞬时还原', async () => {
  const clock = { year: 2024, month: 11, day: 3, minute: 30 };
  const get = (birth: object) => calculate('calendar', { calendar: { kind: 'true-solar', birth, longitude: -74 } });
  for (const [timezone, hour, shichen] of [[-4, 5, 0], [-5, 6, 1]]) {
    const local = await get({ ...clock, timeZoneId: 'America/New_York', hour: 1, timezone });
    const universal = await get({ ...clock, timezone: 0, hour });
    const a = local.data.result, b = universal.data.result;
    assert.equal(a.utcDateTime, b.utcDateTime);
    assert.equal(a.trueSolarDateTime, b.trueSolarDateTime);
    assert.equal(a.shichenIndex, shichen);
    assert.ok(local.prompt.text.includes(a.trueSolarDateTime.replace('T', ' ')));
  }
  await assert.rejects(get({ ...clock, timeZoneId: 'America/New_York', hour: 1 }), /回拨歧义/);
});

test('黄历日表、限制、立春前后年柱月柱在看板和提示词都有依据', async t => {
  loadBrowserStyles(t);
  const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
  const result = await calculate('almanac', { question: '搬家', topic: 'move', startDate: '2024-02-04', endDate: '2024-02-04', screeningMode: 'strict' });
  const day = result.data.days[0];
  assert.deepEqual(day.jieBoundary, { name: '立春', time: '16:27:07', before: { year: '癸卯', month: '乙丑' }, after: { year: '甲辰', month: '丙寅' } });
  assert.equal(day.ganzhi.month, '乙丑');
  const board = await renderBoard(TraditionBoard, { method: 'almanac', data: result.data });
  for (const phrase of ['立春于北京时间16:27:07交节', '癸卯年乙丑月', '甲辰年丙寅月']) {
    assert.ok(board.includes(phrase));
    assert.ok(result.prompt.text.includes(phrase));
  }
  assert.match(board, /初筛依据与限制/);
  for (const reason of day.screening.reasons) assert.ok(board.includes(reason.text));
});

test('八宅按北京时间正月初一换年时，在洛杉矶为 2 月 9 日 08:00，时辰跨界保留两种命卦', async () => {
  const person = { kind: 'birth', year: 2024, month: 2, day: 9, gender: 'female',
    timeZoneId: 'America/Los_Angeles', yearBoundary: 'lunar-new-year' } as const;
  for (const [clock, expected] of [[{ hour: 7, minute: 59, second: 59 }, [2023]], [{ hour: 8, minute: 0, second: 0 }, [2024]], [{ kind: 'shichen', index: 4 }, [2023, 2024]]] as const) {
    const result = await calculate('bazhai', { question: '命卦', person: { ...person, clock } });
    assert.deepEqual(result.data.birth?.years, expected);
    assert.match(result.prompt.text, /America\/Los_Angeles/);
    assert.match(result.prompt.text, /北京时间2024-02-10 00:00:00/);
    if ('kind' in clock) assert.match(result.prompt.text, /07:00–09:00（终点不含）/);
  }
});

test('单人两种命卦 × 两个宅运 × 两种坐山均逐组显示，取所有候选交集，不分配多人卧室', async t => {
  loadBrowserStyles(t);
  const { FlyingStarsBoard } = await import('../../src/app/components/boards/traditional/FlyingStarsBoard');
  const person = { kind: 'birth', year: 1989, gender: 'male' } as const;
  const query = { question: '书房学业方位怎么选？', orientation: { kind: 'degree', degree: 22.5, uncertaintyDegrees: 1, reading: 'sit' },
    construction: { year: 2024 }, flow: { kind: 'year', year: 2026 } } as const;
  const result = await calculate('residential', { ...query, person });
  const choices = flyingStarCandidates(result.data, true);
  assert.equal(new Set(choices.map(c => c.label)).size, 8);
  const comparison = await renderBoard(FlyingStarsBoard, { method: 'residential', data: result.data });
  for (const choice of choices) {
    assert.ok(comparison.includes(choice.label));
    assert.equal(choice.chart?.sitMountain, choice.comparison?.sitMountain);
    assert.equal(choice.person?.gua, choice.comparison?.mingGua);
    assert.equal(choice.person?.year, choice.mingPalace?.year);
    assert.equal(choice.house?.sitMountain, choice.chart?.sitMountain);
  }
  assert.equal(result.prompt.text.match(/双层共吉安全位：/g)?.length, 8);
  for (const promptProfile of ['standard','audit','user','agent','ultra-compact'] as const) {
    const { prompt } = await reprompt({ method: 'residential', result, question: query.question, prompt: { schools: ['hecan'] } }, { promptProfile });
    assert.doesNotMatch(prompt.text, /多人命卦|成员分房|次卧宜/);
    assert.match(prompt.text, /同一居住人.*8组候选共同安全吉位［无］/);
    assert.equal(prompt.text.match(/^命卦.+ × .+山.+宅（八宅/gmu)?.length, 8);
    // 精简档可省略完整占事专轴，但不能压掉各表的候选标题。
    assert.equal(prompt.text.match(/八方交叉定性：/g)?.length, 8);
    if (prompt.text.includes('阳宅合参占事专轴')) assert.equal(prompt.text.match(/双层共吉安全位：/g)?.length, 8);
    for (const match of prompt.text.matchAll(/共吉安全［([^］]+)］/g)) assert.doesNotMatch(match[1], /太岁|岁破|三煞/);
  }
  const xuan = await calculate('residential', query);
  assert.equal(xuan.prompt.text.match(/运旺生方 /g)?.length, 4);
  const ming = await calculate('residential', { question: query.question, person });
  assert.match(ming.prompt.text, /1988年震命四吉参考/);
  assert.match(ming.prompt.text, /1989年坤命四吉参考/);
  const house = await calculate('residential', { question: query.question, orientation: query.orientation });
  assert.equal(flyingStarCandidates(house.data, true).length, 2);
  assert.match(await renderBoard(FlyingStarsBoard, { method: 'residential', data: house.data }), /住宅合参候选/);
});

test('运势以北京正午投影出生地核周岁，纽约夏令时、固定偏移、默认北京时间及跨生日范围分开处理', async () => {
  const target = { year: 2024, month: 6, day: 1 };
  const birth = { year: 2008, month: 6, day: 1, clock: { kind: 'exact', hour: 8, minute: 30, second: 0 } } as const;
  const ageAt = (zone: object) => resolveFortuneSubjectAge({ birth: { ...birth, ...zone } }, target);
  assert.equal(ageAt({}).subjectAge, 16);
  assert.equal(ageAt({ timezone: -5 }).subjectAge, 15);
  assert.equal(ageAt({ timeZoneId: 'America/New_York' }).subjectAge, 16);
  const query = { scope: 'daily', target, question: '感情运势', gender: 'male' } as const;
  const la = await calculate('fortune', { ...query, birth: { ...birth, timeZoneId: 'America/Los_Angeles' } });
  assert.match(la.prompt.text, /实龄 15 岁.*北京2024-06-01正午对应出生地2024-05-31/);
  assert.ok(la.data.overview.dimensions.some(d => d.label === '同伴人际'));
  const birthRange = { start: '2008-05-31T23:30:00+08:00', end: '2008-06-01T00:30:00+08:00', timezone: 8 };
  const previous = { year: 2024, month: 5, day: 31 };
  const both = await calculate('fortune', { ...query, target: previous, birthRange });
  assert.match(both.prompt.text, /实龄候选 15、16 岁/);
  assert.ok(both.data.overview.dimensions.some(d => d.label === '同伴人际'));
  const next = await reprompt({ method: 'fortune', result: both, question: '继续看看' });
  assert.match(next.prompt.text, /实龄候选 15、16 岁/);
  assert.deepEqual(resolveFortuneSubjectAge({ birthRange: { ...birthRange, end: '2008-06-01T00:00:00+08:00' } }, previous).ages, [16]);
});

test('无推荐位仍逐盘验实测门主灶，且不以太岁方补灶向', async () => {
  const result = await calculate('residential', {
    question: '阳宅三要 大门在西 主卧在东 厨房在西北 灶口朝南',
    person: { kind: 'birth', gender: 'male', year: 1989 },
    orientation: { kind: 'degree', degree: 22.5, uncertaintyDegrees: 1, reading: 'sit' },
    construction: { year: 2024 }, flow: { kind: 'date', year: 2026, month: 2, day: 1, hour: 9 },
    prompt: { schools: ['hecan'] },
  });
  assert.equal(result.data.links.length, 8);
  assert.equal(result.prompt.text.match(/实测阳宅三要核验：/g)?.length, 8);
  assert.match(result.prompt.text, /东南[^\n]*太岁/);
  assert.match(result.prompt.text, /灶口暂无命吉且避煞的推荐朝向/);
  assert.doesNotMatch(result.prompt.text, /灶口宜向 东南方|主卧\/静室优选 [东西南北]+方（命祸害|undefined/);
});
