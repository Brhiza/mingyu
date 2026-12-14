import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';

const person1 = { birth: {
  year: 1999, month: 10, day: 1, timezone: 8,
  clock: { kind: 'exact', hour: 12, minute: 5, second: 0 },
}, gender: 'male' } as const;
const person2 = { birth: { ...person1.birth, year: 1997, day: 2, timezone: 0 }, gender: 'female' } as const;
const rules = { yearBoundary: 'lunar-new-year' } as const;

test('香港天文台 2026 年二月历所列交节和年初一，分查四柱、合盘和合参三处年龄流月', async () => {
  // HKO 二月历标立春 2/4 04:02，只以跨分钟两侧核月份，不由同一历库反算。
  for (const [time, year, annual, monthly, age] of [
    ['04T03:59:00', 2025, '乙巳', '己丑', 27],
    ['04T04:05:00', 2025, '乙巳', '庚寅', 27],
    ['16T23:59:59', 2025, '乙巳', '庚寅', 27],
    ['17T00:00:00', 2026, '丙午', '庚寅', 28],
  ] as const) {
    const currentTime = '2026-02-' + time + '+08:00';
    const common = { currentTime, referenceTime: currentTime, question: '近三年事业有何变化？' };
    const natal = await calculate('bazi', { ...person1, ...common, rules });
    const paired = await calculate('bazi-synastry', {
      person1: { ...person1.birth, gender: person1.gender },
      person2: { ...person2.birth, gender: person2.gender },
      ...common, rules,
    });
    const joint = await calculate('bazi-ziwei', { ...person1, ...common, baziRules: rules });
    for (const { located: flow } of [natal.data, paired.data.charts.person1, joint.data.charts.bazi]) {
      assert.deepEqual([flow!.flowYear, flow!.year.ganZhi, flow!.month.ganZhi, flow!.smallFortune!.nominalAge],
        [year, annual, monthly, age]);
    }
    assert.ok(natal.prompt.text.includes(`26周岁/虚岁${age}岁`));
    assert.ok(paired.prompt.text.includes(`流年：${annual}，流月：${monthly}`));
    if (time.startsWith('16T23')) {
      assert.match(joint.prompt.text, /八字虚岁27岁\/紫微虚岁28岁/);
      assert.match(joint.prompt.text, /两盘按各自的年界和日界取值/);
    }
  }
});

test('同一瞬时跨两地春节子时，四化对投保留对方迁移宫，显式时刻不冒充多年', async () => {
  const currentTime = '2026-02-16T23:00:00+08:00';
  const question = '看2026年到2029年关系变化';
  const base = { currentTime, question, person1, person2 };
  const at = await calculate('ziwei-synastry', { ...base, referenceTime: currentTime });
  const flows = at.data.horoscopeComparison!;
  assert.equal(flows.person1.yearly.heavenlyStem + flows.person1.yearly.earthlyBranch, '丙午');
  assert.equal(flows.person2.yearly.heavenlyStem + flows.person2.yearly.earthlyBranch, '乙巳');
  assert.equal(at.data.selected!.natal.person2.palaces.find(p => p.name === '迁移')!.earthlyBranch, '戌');
  assert.ok(flows.person1.decadal.mutagenPlacements.some(p => p.star === '太阴' && p.mutagen === '禄' && p.targetBranch === '戌'));
  const compact = await reprompt({ currentTime, question, repromptToken: await packRepromptToken(at) });
  for (const { prompt } of [at, compact]) {
    assert.match(prompt.text, /第一人大限化禄太阴飞入第二人本命迁移\(戌\)/);
    assert.doesNotMatch(prompt.text, /本命迁徙/);
    assert.match(prompt.text, /本节只取上述参考时刻，未附逐年同步盘，不据此推断其他年份/);
  }
  const many = await calculate('ziwei-synastry', { ...base, syncYears: { startYear: 2026, endYear: 2029 } });
  assert.match(many.prompt.text, /当下流年按各自年界：第一人2026丙午、第二人2025乙巳/);
  for (const [i, stem] of ['丙午', '丁未', '戊申', '己酉'].entries()) {
    const parts = many.data.annualSync!.years.filter(p => p.year === 2026 + i);
    let cursor = Date.UTC(2026 + i, 0, 1);
    for (const part of parts) {
      assert.ok(part.status !== 'no_overlap');
      assert.equal(part.window.startTimestamp, cursor);
      cursor = part.window.endTimestamp;
    }
    assert.equal(cursor, Date.UTC(2026 + i, 11, 31, 16));
    const june15 = Date.UTC(2026 + i, 5, 15, 4);
    const row = parts.find(p => p.status !== 'no_overlap' && p.window.startTimestamp <= june15 && june15 < p.window.endTimestamp);
    assert.ok(row && row.status !== 'no_overlap');
    assert.ok(row.person1.yearly.startsWith(stem) && row.person2.yearly.startsWith(stem));
    assert.equal(many.prompt.text.split('\n').filter(x => x.startsWith(`  - ${2026 + i}${stem}[北京`)).length, 2);
  }
});
