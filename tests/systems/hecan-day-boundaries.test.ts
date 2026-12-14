import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const birth = { year: 2024, month: 2, day: 6, timezone: 8, clock: { kind: 'unknown' } } as const;
const combined = {
  birth, gender: 'male', question: '看看四化与日界', currentTime: '2026-06-01T10:00:00+08:00',
  baziRules: { yearBoundary: 'lichun' }, ziweiRules: { yearDivide: 'normal' },
} as const;
const profiles = ['standard', 'audit', 'user', 'ultra-compact', 'agent'] as const;

test('立春已过而春节未到，紫微生年四化不能取八字年干。晚子跨年须分组，格局改变不等同换日', async () => {
  const result = await calculate('bazi-ziwei', combined);
  assert.match(result.prompt.text, /共用紫微生年四化（癸干）：禄破军、权巨门、科太阴、忌贪狼/);
  assert.doesNotMatch(result.prompt.text, /换日柱异动簇（日柱庚子/);
  assert.match(result.prompt.text, /换日柱异动簇（日柱辛丑/);
  // 2024-02-10 为正月初一，默认晚子起次日，只有 23:00 后入甲辰。
  const eve = await calculate('bazi-ziwei', { ...combined, birth: { ...birth, day: 9 } });
  for (const promptProfile of profiles) {
    const follow = await reprompt({ method: 'bazi-ziwei', result: eve, question: '核对四化', prompt: { ziweiSchools: ['sihua'] } }, { promptProfile });
    assert.match(follow.prompt.text, /候选 0\/1\/2\/3\/4\/5\/6\/7\/8\/9\/10\/11：紫微生年四化（癸干）/);
    assert.match(follow.prompt.text, /候选 12：紫微生年四化（甲干）：禄廉贞、权破军、科武曲、忌太阳/);
    assert.doesNotMatch(follow.prompt.text, /共用紫微生年四化/);
  }
});

test('立春拆分申时，合参候选 9 对应八字 9 和紫微 8。双盘只展示交集，不倒填 15:00', async t => {
  loadBrowserStyles(t);
  const { BaziZiweiBoard } = await import('../../src/app/components/boards/natal-east/SynastryBoards');
  const result = await calculate('bazi-ziwei', { ...combined, birth: { ...birth, day: 4 }, prompt: { candidateIndex: 9 } });
  const span = '[2024-02-04 16:27:07, 2024-02-04 17:00:00) UTC+08:00';
  const board = await renderBoard(BaziZiweiBoard, { method: 'bazi-ziwei', data: result.data });
  assert.ok(board.includes(span));
  assert.match(board, /合参交集时段切换/);
  assert.match(board, /八字候选 9 · 以交集时段为准/);
  assert.match(board, /紫微候选 8 · 以交集时段为准/);
  assert.doesNotMatch(board, /八字候选时段切换|紫微候选时段切换/);
  for (const promptProfile of profiles) {
    const follow = await reprompt({ method: 'bazi-ziwei', result, question: '复核交节边界', prompt: { candidateIndex: 9, ziweiSchools: ['sanhe'] } }, { promptProfile });
    assert.ok(follow.prompt.text.includes(span));
    assert.match(follow.prompt.text, /八字候选 9、紫微候选 8/);
    assert.doesNotMatch(follow.prompt.text, /出生：2024-02-04 15:00/);
  }
});

const man = { year: 1991, month: 4, day: 8, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8, gender: 'male' } as const;
const woman = { year: 1993, month: 10, day: 3, clock: { kind: 'exact', hour: 15, minute: 0, second: 0 }, timezone: 8, gender: 'female' } as const;
const syn = { question: '2026年到2029年感情婚期走势如何？', currentTime: '2026-09-01T12:00:00+08:00', relationship: 'marriage' } as const;

test('戊申流年，丁巳日既合亦刑，壬戌日另有取证。自动合盘与显式同期同序且换位等价', async () => {
  for (const [day, label] of [[3, '单边婚动引动'], [8, '同步动婚引动']] as const) {
    const person = { ...woman, day };
    for (const [person1, person2] of [[man, person], [person, man]] as const) {
      const input = { ...syn, person1, person2 };
      const annual = await calculate('bazi-synastry', { ...input, syncYears: { startYear: 2028, endYear: 2028 } });
      const row = annual.data.compatibility!.annualSync!.years[0]!;
      assert.ok('startTimestamp' in row && row.startTimestamp <= Date.parse('2028-06-15T12:00:00+08:00') && row.endTimestamp > Date.parse('2028-06-15T12:00:00+08:00'));
      assert.equal('resonanceWindow' in row && row.resonanceWindow, label);
      const automatic = await calculate('bazi-synastry', input);
      assert.ok(automatic.prompt.text.includes(`2028戊申年${row.span}：${label}`));
      assert.ok(automatic.prompt.text.includes('2029己酉'));
      if (day === 3) assert.match(automatic.prompt.text, /六合\/相破\/相刑/);
    }
  }
});

test('八字双盘未定也有候选看板，有精确出生的一方保留四柱，不把无资料显示成无跨盘关系', async t => {
  loadBrowserStyles(t);
  const { BaziSynastryBoard } = await import('../../src/app/components/boards/natal-east/SynastryBoards');
  const person1 = { ...man, clock: birth.clock };
  const result = await calculate('bazi-synastry', { ...syn, person1, person2: { ...woman, clock: birth.clock } });
  const board = await renderBoard(BaziSynastryBoard, { method: 'bazi-synastry', data: result.data });
  assert.match(board, /候选组合 169 · 未选定双盘/);
  assert.match(board, /13 个出生候选，尚未选定/);
  assert.doesNotMatch(board, /无跨盘三合三会成局/);
  const mixed = await calculate('bazi-synastry', { ...syn, person1, person2: woman });
  assert.match(mixed.prompt.text, /第二人：精确出生，不需要候选索引。四柱 癸酉 辛酉 丁巳 戊申/);
});

test('同一民用生日的农历和阳历双盘在保存的时间基准下同切项目少龄口径', async () => {
  for (const date of [{ month: 2, day: 7 }, { calendar: 'lunar', month: 1, day: 1 }]) {
    const person1 = { ...man, year: 2008, ...date };
    const source = { ...syn, question: '相处如何？', person1, person2: woman };
    const early = await calculate('bazi-synastry', { ...source, currentTime: '2024-02-06T23:59:59+08:00' });
    const replay = await reprompt({ method: 'bazi-synastry', result: early, question: '相处如何？' });
    for (const response of [early, replay]) assert.match(response.prompt.text, /关系专轴计算·亲子教育/);
    const birthday = await calculate('bazi-synastry', { ...source, currentTime: '2024-02-07T00:00:00+08:00' });
    assert.match(birthday.prompt.text, /关系专轴计算·婚恋合婚/);
  }
});

test('正月换年、晚子当日干取壬子，反推时窗转姓名、起名、合参与八字单盘一致', async () => {
  const rules = { yearBoundary: 'lunar-new-year', ziHourMode: 'split-zi', nightZiStemMode: 'current-day' } as const;
  const pillars = { year: '癸卯', month: '丙寅', day: '戊戌', hour: '壬子' };
  const result = await calculate('bazi-reverse', { pillars, rules, startYear: 2024, endYear: 2024 });
  const range = result.data.candidates[0]!.birthRange!;
  assert.equal(range.start, '2024-02-04T23:00:00+08:00');
  assert.equal(range.end, '2024-02-05T00:00:00+08:00');
  const question = '核对喜用';
  const exact = { ...birth, day: 4, clock: { ...man.clock, hour: 23, minute: 30 } };
  const one = await calculate('bazi', { birth: exact, rules, question });
  const two = await calculate('bazi-ziwei', { ...combined, birth: exact, baziRules: rules, currentTime: '2024-02-06T12:00:00+08:00' });
  assert.match(two.prompt.text, /参考童限（尚未起运）/);
  assert.deepEqual(two.data.charts.bazi.chart!.pillars, one.data.chart!.pillars);
  for (const chart of [
    await calculate('chinese-name', { birthRange: range, fullName: '曾长乐', question }),
    await calculate('chinese-naming', { birthRange: range, surname: '曾', limit: 2, question }),
  ]) {
    assert.deepEqual(chart.data.birthContext!.segments[0]!.pillars, Object.values(pillars));
    assert.deepEqual(chart.data.birthContext!.stableUsefulGod, one.data.chart!.usefulGod.favorableWuxing);
    assert.match(chart.prompt.text, /换年=正月初一，子时=早晚子分日，晚子时干=当日干/);
  }
});

test('参考时刻按合参交集末秒校验，追问切段不得提前取限，篡改互证结论不得重用', async () => {
  const input = { ...combined, birth: { ...birth, day: 4 }, prompt: { candidateIndex: 8 } };
  await assert.rejects(calculate('bazi-ziwei', { ...input, referenceTime: '2024-02-04T16:27:05+08:00' }), /不得早于所选/);
  const source = { ...input, referenceTime: '2024-02-04T16:27:06+08:00' };
  const result = await calculate('bazi-ziwei', source);
  assert.match(result.prompt.text, /这些是紫微单盘引动事实，不能单独证明双盘应期/);
  assert.doesNotMatch(result.prompt.text, /双盘同一时间窗口并参八字岁运/);
  const ask = (candidateIndex: number) => reprompt({ method: 'bazi-ziwei', result, question: '对照此时段', prompt: { candidateIndex } });
  assert.match((await ask(7)).prompt.text, /合参出生候选 7/);
  await assert.rejects(ask(9), /不得早于所选/);
  await assert.rejects(calculate('bazi-ziwei', { ...source, prompt: undefined }), /不得早于任一/);
  const older = structuredClone(result);
  const reply = () => reprompt({ method: 'bazi-ziwei', result: older, question: '查此时段' });
  assert.match((await reply()).prompt.text, /这些是紫微单盘引动事实，不能单独证明双盘应期/);
  older.data.corroboration.guiRen.judgment = '运限引动已经双盘互证';
  await assert.rejects(reply(), /不一致/);
});
