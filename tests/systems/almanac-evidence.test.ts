import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarDay, SolarTime } from 'tyme4ts';
import { calculate, reprompt } from '../../src/core';
import { getAlmanacSolarDayGods } from '../../src/systems/almanac/gods';
import { getDayTaboos } from '../../src/systems/almanac/rules';
import { buildAlmanacRecommendations, screenAlmanac } from '../../src/systems/almanac/screening';
import { almanacTradition } from '../../src/systems/almanac/tradition';

test('初筛保留明确和条件限制，不将缺少证据视为适宜', async () => {
  const empty = { support: [], caution: [], restriction: null };
  assert.equal(screenAlmanac(empty, '子', [], { scope: 'day' }).status, '需要核对');
  assert.equal(screenAlmanac(empty, '子', [], { scope: 'hour' }).status, '未见已列限制');
  assert.ok(screenAlmanac({ ...empty, support: ['入宅'] }, '子', [], { scope: 'day', noUsableHours: true }).reasons.some((reason) => reason.source === '时段限制'));
  assert.equal(screenAlmanac({ ...empty, caution: ['嫁娶'] }, '子', [], { scope: 'hour' }).status, '有明确限制');
  const result = await calculate('almanac', { question: '问题', topic: 'move', startDate: '2024-02-03', endDate: '2024-02-04', participants: [{ name: '甲', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } }] });
  const conditional = screenAlmanac(empty, '子', result.data.participants, { scope: 'hour' });
  assert.equal(conditional.status, '需要核对');
  assert.equal(conditional.reasons.find((reason) => reason.source === '参与人关系')?.strength, '条件提示');
  assert.equal(result.data.days[0].screening.reasons.some((reason: any) => reason.source === '四离四绝'), true);
  assert.equal(result.data.days[1].screening.reasons.some((reason: any) => reason.source === '交节'), true);
  assert.match(result.prompt.text, /【黄历择日基础资料】/);
  assert.match(result.prompt.text, /慎用日期/);
  const saved = JSON.parse(JSON.stringify(result)); saved.data.days[0].gods[0].luck = '伪造';
  await assert.rejects(() => reprompt({ method: 'almanac', result: saved, question: '继续' }), /不一致/);
});

test('周末和时段偏好相互独立并明确标记', async () => {
  const base = { question: '问题', topic: 'move', startDate: '2024-02-03', endDate: '2024-02-05' };
  const result = await calculate('almanac', { ...base, weekendPreference: 'avoid', timePreferences: ['work-hours', 'morning'] });
  assert.equal(result.data.preferences.weekendPreference, 'avoid');
  assert.deepEqual(result.data.days.map((day: any) => day.preference.matchesWeekend), [false, false, true]);
  const hours = result.data.days[0].hours;
  assert.deepEqual(hours.filter((hour: any) => hour.preference.withinWorkHours).map((hour: any) => hour.name), ['巳时', '午时', '未时', '申时']);
  assert.deepEqual(hours.filter((hour: any) => hour.preference.preferredTime).map((hour: any) => hour.name), ['辰时', '巳时', '午时']);
  const weekendWork = await calculate('almanac', { ...base, weekendPreference: 'prefer', timePreferences: ['work-hours'] });
  assert.deepEqual(weekendWork.data.days.map((day: any) => day.preference.matchesWeekend), [true, true, false]);
  assert.equal(weekendWork.data.days[0].hours[5].preference.withinWorkHours, true);
});

test('寅月不将采用己干，土王用事保留夏季母仓并增巳午', () => {
  const afterLichun = SolarTime.fromYmdHms(2022, 2, 4, 18, 0, 0);
  assert.ok(!getAlmanacSolarDayGods(afterLichun.getSolarDay(), afterLichun).some(({ name }) => name === '不将'));
  assert.ok(getAlmanacSolarDayGods(SolarDay.fromYmd(2022, 2, 5)).some(({ name }) => name === '不将'));
  const motherCount = (day: number) => getAlmanacSolarDayGods(SolarDay.fromYmd(2026, 7, day))
    .filter(({ name }) => name === '母仓').length;
  assert.equal(motherCount(18), 0);
  assert.equal(motherCount(28), 1);
  assert.equal(motherCount(30), 1);
});

test('三格具体宜项保留且没有混入诸事不宜', async () => {
  for (const [branch, day, item] of [['辰', '丙子', '祈福'], ['卯', '庚辰', '塞穴'], ['卯', '壬辰', '解除']]) {
    const { recommends, avoids } = getDayTaboos(branch, day);
    assert.ok(recommends.includes(item));
    assert.ok(![...recommends, ...avoids].includes('诸事不宜'));
  }
  assert.deepEqual(getDayTaboos('辰', '丁亥').recommends, ['诸事不宜']);
  const { data } = await calculate('almanac', {
    question: '查询祈福', topic: 'custom', customKeyword: '祈福', startDate: '2026-05-02', endDate: '2026-05-02',
  });
  const [day] = data.days;
  assert.deepEqual(day.match, { support: ['祈福'], caution: [], restriction: null });
  assert.ok(day.taboos.some(({ name }) => name === '岁破'));
});

test('月破和大耗合扣一次，壬日彭祖忌作汲水', async () => {
  const { data } = await calculate('almanac', {
    question: '查询出行', topic: 'travel', startDate: '2026-04-06', endDate: '2026-04-06',
  });
  const [day] = data.days;
  const [ranked] = data.recommendations.cautionDays;
  assert.ok(ranked.majorTabooGods.includes('月破') && ranked.majorTabooGods.includes('大耗'));
  const withoutClash = buildAlmanacRecommendations([{
    ...day, taboos: day.taboos.filter(({ name }) => name !== '月破' && name !== '大耗'),
  }]);
  const [baseline] = [...withoutClash.preferredDays, ...withoutClash.secondaryDays, ...withoutClash.cautionDays];
  assert.equal(ranked.rankScore - baseline.rankScore, -20);
  assert.match(almanacTradition('午', '壬午').pengzu.stem, /^壬不汲水/);
});
