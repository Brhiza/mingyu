import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { evaluateXinpaiFacts } from '../../src/systems/bazi/school-xinpai';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { evaluateZiweiSchoolAlgorithms } from '../../src/systems/school-algorithms/ziwei';

const birth = (year: number, month: number, day: number, hour: number) => ({
  year, month, day, clock: { kind: 'exact' as const, hour, minute: 20, second: 0 }, timezone: 8,
});
const common = { gender: 'male' as const, currentTime: '2026-12-13T12:00:00Z', question: '核验流派所用事实' };

test('新派在极强、极弱时依自身喜用判紧贴，不与全局用神强行同步', async () => {
  for (const [date, status, fav] of [
    [birth(1983, 10, 2, 16), '极强', '金、水'],
    [birth(1998, 3, 16, 14), '极弱', '木、火、土'],
  ] as const) {
    const result = await calculate('bazi', { ...common, birth: date, prompt: { schools: ['xinpai'] } });
    assert.ok(result.prompt.text.includes(`喜${fav}`));
    assert.equal(result.prompt.text.split(`紧贴为用神（${status}顺势）`).length - 1, 3);
    assert.doesNotMatch(result.prompt.text, /紧贴为忌神/);
  }
});

test('本命旬空按日查或年日查时，新派不得私自增加年空', async () => {
  const input = { ...common, birth: birth(1999, 9, 5, 9), prompt: { schools: ['xinpai'] } };
  const day = await calculate('bazi', input);
  const both = await calculate('bazi', { ...input, rules: { kongWangMode: 'day-and-year' } });
  assert.doesNotMatch(day.prompt.text, /日支申落年空|申\(年空\)/);
  assert.match(both.prompt.text, /月支申\(年空\)、日支申\(年空\)/);
  assert.match(both.prompt.text, /日支申落年空/);
});

test('顺势所需、支藏、明透、未引救应及调候参考顺序分别据盘取证', async () => {
  const geju = async (date: ReturnType<typeof birth>) => (await calculate('bazi', {
    ...common, birth: date, prompt: { schools: ['geju'] },
  })).prompt.text;
  const special = await geju(birth(2009, 7, 22, 1)); // 己丑 辛未 戊辰 癸丑。未藏丁，年干己透。
  assert.match(special, /顺势火、顺势土（明透顺势土）/);
  assert.doesNotMatch(special, /明透顺势火/);
  const pending = await geju(birth(1993, 4, 28, 7));
  assert.match(pending, /救应暗藏或遥隔待引/);
  assert.match(pending, /格局成败等级「破格有救意」/);
  const climate = await calculate('bazi', {
    ...common, birth: birth(1981, 2, 19, 18), prompt: { schools: ['tiaohou'] },
  });
  assert.match(climate.prompt.text, /候选参考顺序：火、木，调候首选「火」仅支藏/);
  assert.doesNotMatch(climate.prompt.text, /原局缺调候主药火|原局缺调候首选「火」/);
});

test('命宫借迁移时两宫保留星名，三合亮度按实际星数核算', async () => {
  const result = await calculate('ziwei', { ...common, birth: birth(1999, 9, 5, 9), prompt: { schools: ['sanhe'] } });
  const [sanhe] = evaluateZiweiSchoolAlgorithms(result.data, ['sanhe']);
  // 命宫空借迁移天机旺、巨门庙，官禄太阳得太阴不，财帛天梁陷。
  assert.match(sanhe.findings[0], /借迁移.*天机旺、巨门庙.*迁移\(天机旺、巨门庙/);
  assert.match(sanhe.structuredVerdict!.keyConclusion, /庙旺3\/落陷1/);
});

test('固定 1300 例遍历七档强弱及月空重算，验证紧贴十神对应实际干支五行', async () => {
  const statuses = new Set<string>();
  const modes = new Set<string>();
  for (let i = 0; i < 1300; i++) {
    const date = birth(1975 + i % 50, 1 + Math.floor(i / 5) % 12,
      1 + (17 * i + Math.floor(i / 11)) % 28, (7 * i + Math.floor(i / 10)) % 24);
    const chart = await calculateBaziPillars(date);
    const { findings, structuredVerdict } = evaluateXinpaiFacts({ ...chart, usefulGod: determineUsefulGod(chart) });
    const { month, day, hour } = chart.pillars;
    const signals = structuredVerdict.signals;
    const monthVoid = day.voidBranches.includes(month.zhi);
    assert.equal(signals.monthVoidFallbackToYear, monthVoid);
    if (chart.strength.transformationFeedback?.mode !== '成化') statuses.add(chart.strength.status);
    modes.add(`${monthVoid}:${signals.xinpaiStrength}`);
    if (signals.xinpaiStrength === 'balanced') continue;
    const judgments = findings[1].split('；').filter(text => text.includes('→紧贴为'));
    const tags = [...findings[1].matchAll(/→紧贴为(用神|忌神)/g)].map(m => m[1]);
    const expected = [month.stemElement, day.branchElement, hour.stemElement]
      .map(element => signals.favorableElements!.includes(element) ? '用神' : '忌神');
    assert.deepEqual(tags, expected, `${i} ${judgments.join('；')}`);
  }
  assert.equal(statuses.size, 7);
  assert.equal(modes.size, 6);
});
