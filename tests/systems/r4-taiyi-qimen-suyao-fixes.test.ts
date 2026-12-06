import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { selectQimenClassics } from '../../src/systems/classics/qimen';
import { getClassicPatterns, type ClassicPattern } from '../../src/systems/qimen/classic-patterns';
import { analyzeGanzhiInteractions } from '../../src/systems/qimen/interactions';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { buildTopicCandidates, extractPersonalMarkers } from '../../src/systems/qimen/lifetime/markers';
import { locateQimenLifetimeStage } from '../../src/systems/qimen/lifetime/stages';
import { detectQimenPatternCombos } from '../../src/systems/qimen/pattern-combos';
import type { QimenJiuGongGe } from '../../src/systems/qimen/types';
import { estimateYingQi } from '../../src/systems/qimen/ying-qi';
import { getSuyaoYearMansion } from '../../src/systems/suyao';
import { analyzeTaiyiRelations } from '../../src/systems/taiyi';
import { generateTaiyi } from '../../src/systems/taiyi/chart';

test('宿曜省略牛宿归并时值日归女，2009 和 2010 流年同为斗宿', async () => {
  const targetDate = { year: 2010, month: 7, day: 23 };
  const input = { person1: { ...targetDate, timezone: 8 }, targetDate, question: '核对值日与流年' };
  const omitted = await calculate('suyao', input);
  const emptyOptions = await calculate('suyao', { ...input, options: {} });
  const prior = await calculate('suyao', { ...input, targetDate: { ...targetDate, year: 2009 } });
  assert.deepEqual(omitted.data.timing, emptyOptions.data.timing);
  assert.equal(prior.data.timing.year.mansion.name, '斗');
  assert.equal(omitted.data.timing.year.mansion.name, '斗');
  assert.equal(omitted.data.timing.year.oxMergeRule, 'dou');
  assert.deepEqual(omitted.data.timing.year.mansion, getSuyaoYearMansion(2010));
  assert.equal(omitted.data.person1.dutyMansion.oxMergeRule, 'nv');
  assert.equal(omitted.data.person1.dutyMansion.mergedName27, '女宿');
  assert.equal(omitted.data.targetDay?.dutyMansion.mergedName27, '女宿');
  assert.ok(omitted.data.limitations.some((line) => /凌犯期.*光晴堂.*宿曜经.*行星留位/u.test(line)));

  for (const [oxMergeRule, mansion] of [['nv', '女'], ['dou', '斗']] as const) {
    const { data } = await calculate('suyao', { ...input, options: { oxMergeRule } });
    assert.equal(data.timing.year.oxMergeRule, oxMergeRule);
    assert.equal(data.timing.year.mansion.name, mansion);
    assert.equal(data.person1.dutyMansion.mergedName27, `${mansion}宿`);
    assert.equal(data.targetDay?.dutyMansion.mergedName27, `${mansion}宿`);
  }
});

test('奇门大运保留历史民用时间，并以带秒偏移定位交运和流年、月建', async () => {
  const birth = { year: 1901, month: 1, day: 15, hour: 12, minute: 0, second: 0 };
  for (const [timeZoneId, start, utcBirth, utcTransition] of [
    ['Europe/Paris', '1901-01-15T12:00:00+00:09:21', '1901-01-15T11:50:39Z', '1907-09-13T14:16:39Z'],
    ['America/Paramaribo', '1901-01-15T12:00:00-03:40:40', '1901-01-15T15:40:40Z', '1907-08-25T14:04:40Z'],
  ]) {
    const data = await calculateLifetime({ birth: { ...birth, timeZoneId }, gender: 'male', stagePolicy: { model: 'decadalGanzhi' },
      periodRange: { startDate: '1901-01-14', endDate: '1901-12-31' } });
    const [preLuck, firstLuck] = data.stages;
    assert.ok('startDateTime' in preLuck && 'startDateTime' in firstLuck);
    assert.equal(preLuck.startDateTime, start);
    assert.equal(preLuck.endDateTimeExclusive, firstLuck.startDateTime);
    assert.equal(data.basis.birthTimestamp, Date.parse(utcBirth));
    const saved: typeof data = JSON.parse(JSON.stringify(data));
    assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcBirth) - 1), undefined);
    assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcBirth))?.stageIndex, 0);
    assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcTransition) - 1)?.stageIndex, 0);
    assert.equal(locateQimenLifetimeStage(saved, Date.parse(utcTransition))?.stageIndex, 1);
    assert.deepEqual(data.dynamicFacts?.filter((fact) => fact.kind === 'annual').map((fact) => fact.stageIndices), [[0], [0]]);
    assert.deepEqual(data.dynamicFacts?.find((fact) => fact.kind === 'month-clash')?.stageIndices, [0]);
  }
});

test('奇门家庭和子息取甲午遁辛、甲戌遁己，天盘主干和寄干均可定位', async () => {
  const data = await calculateLifetime({ birth: { year: 1954, month: 6, day: 7, hour: 20, minute: 0, second: 0, timezone: 8 }, topics: ['family', 'children'] });
  assert.equal(data.baseChart.ganzhi.year, '甲午');
  assert.equal(data.baseChart.ganzhi.hour, '甲戌');

  const withCompanions = structuredClone(data.baseChart);
  for (const [stem, gong] of [['辛', 9], ['己', 7]] as const) {
    const palace = withCompanions.jiuGongGe.find((p) => p.gong === gong)!;
    assert.equal(palace.tianPan.stem, stem);
    palace.tianPan.stem = '乙';
    palace.tianPan.companionStem = stem;
  }
  for (const chart of [data.baseChart, withCompanions]) {
    const heavenMarkers = extractPersonalMarkers(chart).filter(({ layer }) => layer === 'tianPan');
    assert.equal(heavenMarkers.find(({ markerType }) => markerType === 'yearStem')?.value, '甲(遁辛)');
    assert.equal(heavenMarkers.find(({ markerType }) => markerType === 'hourStem')?.value, '甲(遁己)');
    const [family, children] = buildTopicCandidates(chart, undefined, ['family', 'children']);
    assert.deepEqual(family.secondaryPalaces, [9]);
    assert.ok(children.primaryPalaces.includes(7));
  }
});

function palace(gong: number, name: string, element: string, heaven: string, earth = '', door = ''): QimenJiuGongGe {
  return { gong, name, element, direction: '', tianPan: { star: '', stem: heaven }, diPan: { stem: earth }, renPan: { door }, shenPan: { god: '' } };
}

function returningCombo(jiuGongGe: QimenJiuGongGe[], classicPatterns = getClassicPatterns({ jiuGongGe, zhiFu: '', zhiShi: '' })) {
  return detectQimenPatternCombos({ jiuGongGe, classicPatterns }).find(({ key }) => key === 'combo:dunPlusReturning');
}

test('十干克应为人遁独立保留，九遁的九个本名均可与返首叠加', () => {
  const pair = palace(1, '坎一宫', '水', '丁', '乙');
  const returning = palace(9, '离九宫', '火', '戊', '丙');
  const jiuGongGe = [pair, returning];
  const patterns = getClassicPatterns({ jiuGongGe, zhiFu: '', zhiShi: '' });
  assert.ok(patterns.some(({ name, tone }) => name === '为人遁' && tone === 'good'));
  const returnPattern = patterns.find(({ name }) => name === '青龙返首');
  assert.ok(returnPattern);
  assert.equal(returningCombo(jiuGongGe, patterns), undefined);

  const escapePalace = palace(8, '艮八宫', '土', '丙', '丁', '生门');
  for (const name of ['天遁', '地遁', '人遁', '神遁', '鬼遁', '风遁', '云遁', '龙遁', '虎遁']) {
    const escape: ClassicPattern = { key: `test:${name}`, name, tone: 'good', summary: '', palace: 8 };
    const combo = returningCombo([...jiuGongGe, escapePalace], [...patterns, escape]);
    assert.equal(combo?.tone, 'super-good', name);
    assert.deepEqual(combo?.sources, [returnPattern.name, name]);
  }
});

test('返首叠加只受参与宫的制约，受制时保留原格并列出原因', () => {
  const escape = palace(8, '艮八宫', '土', '丙', '丁', '生门');
  const returning = palace(9, '离九宫', '火', '戊', '丙');
  const unrelated = palace(4, '巽四宫', '木', '癸', '', '开门');
  assert.equal(returningCombo([escape, returning, unrelated])?.tone, 'super-good');

  for (const [participant, restraint, name] of [
    [palace(1, '坎一宫', '水', '丙', '丁', '生门'), /门迫.*奇仪受制/u, '天遁'],
    [palace(3, '震三宫', '木', '戊', '丙'), /戊击刑/u, '青龙返首'],
    [palace(6, '乾六宫', '金', '丙', '戊', '生门'), /月奇入墓/u, '天遁'],
    [palace(6, '乾六宫', '金', '乙', '辛', '开门'), /青龙逃走/u, '云遁'],
  ] as const) {
    const jiuGongGe = name === '青龙返首' ? [escape, participant] : [participant, returning];
    const patterns = getClassicPatterns({ jiuGongGe, zhiFu: '', zhiShi: '' });
    const original = structuredClone(patterns);
    const combo = returningCombo(jiuGongGe, patterns);
    assert.equal(combo?.tone, 'mixed');
    assert.ok(combo?.sources.includes(name));
    assert.match(combo?.summary ?? '', restraint);
    assert.deepEqual(patterns, original);
    assert.equal(patterns.find((pattern) => pattern.name === name)?.tone, 'good');
  }
});

test('奇门典籍按三遁本名与通用、具体得使标签入选', () => {
  for (const name of ['为人遁', '丁加乙「为人遁」', '人遁别例', '神遁']) {
    assert.ok(selectQimenClassics({ hitPatterns: [name], stemPairs: ['丁乙'] }).every(({ chapter }) => chapter !== '三遁格'));
  }
  for (const name of ['天遁', '地遁', '人遁']) {
    assert.ok(selectQimenClassics({ hitPatterns: [name] }).some(({ chapter }) => chapter === '三遁格'));
  }
  for (const name of ['三奇得使', '宝鉴三奇得使', '日奇得使', '月奇得使', '星奇得使', '星奇得使临吉门']) {
    assert.ok(selectQimenClassics({ hitPatterns: [name] }).some(({ title }) => title === '三奇得使'), name);
  }
});

test('巽四宫癸单独击刑时亥冲刑、戌冲宫，壬癸同见时两支均冲刑', () => {
  const xun = palace(4, '巽四宫', '木', '癸');
  const options = { isYangDun: true, zhiFuLandingPalace: 4, zhiShiLandingPalace: 3, isFuyin: false,
    isFanyin: false, hasHorse: false, hasVoid: false, classicPatterns: [], voidBranches: [] };
  const chart = { jiuGongGe: [xun] };
  const single = estimateYingQi(options, { chart }).candidateTriggers;
  assert.deepEqual(single.find(({ kind }) => kind === '冲刑')?.branches, ['亥']);
  assert.deepEqual(single.find(({ kind }) => kind === '冲宫')?.branches, ['戌']);
  xun.tianPan.companionStem = '壬';
  const both = estimateYingQi(options, { chart }).candidateTriggers;
  assert.deepEqual(new Set(both.find(({ kind }) => kind === '冲刑')?.branches), new Set(['戌', '亥']));
  assert.ok(both.every(({ kind }) => kind !== '冲宫'));
});

test('奇门四柱缺三合中神为拱合，含中神两支为半合，三支齐备为三合', () => {
  for (const [birth, cardinal, tomb] of ['申子辰', '寅午戌', '巳酉丑', '亥卯未']) {
    const combinations = (branches: string[]) => analyzeGanzhiInteractions({
      year: `甲${branches[0]}`, month: `甲${branches[1]}`, day: branches[2] ? `甲${branches[2]}` : '', hour: '',
    }).filter(({ type }) => ['三合', '半合', '拱合'].includes(type));
    const [arch] = combinations([tomb, birth]);
    assert.equal(arch?.type, '拱合');
    assert.deepEqual(arch.values, [birth, tomb]);
    assert.match(arch.description, /拱合.*中神/u);
    assert.deepEqual(combinations([birth, cardinal]).map(({ type }) => type), ['半合']);
    assert.deepEqual(combinations([cardinal, tomb]).map(({ type }) => type), ['半合']);
    assert.deepEqual(combinations([birth, cardinal, tomb]).map(({ type }) => type), ['三合']);
  }
});

test('太乙主客摘要沿用结构化格局，显示客将外宫迫与囚', () => {
  for (const [year, role, classification] of [[1903, '客大将', '外宫迫'], [1904, '客参将', '囚']] as const) {
    const chart = generateTaiyi({ year });
    const fact = chart.adjudication.formations.find((formation) => formation.left === role);
    assert.equal(fact?.classification, classification);
    const analysis = analyzeTaiyiRelations(chart);
    assert.ok(analysis.patterns.some((pattern) => pattern.startsWith(role) && pattern.endsWith(classification)));
    assert.match(analysis.text, new RegExp(`格象叠加：.*${role}.*${classification}`, 'u'));
  }
});

test('太乙五将仅因中宫杜塞未发时，条件证据列出受阻将神', () => {
  const chart = generateTaiyi({ year: 1903 });
  const conditions = chart.conditions.fiveGenerals;
  assert.ok(conditions.shiJiNoCoverOrHit && conditions.wenChangNoImprisonOrPressure && conditions.hostGuestNoSamePalaceRelation);
  assert.equal(conditions.launched, false);
  const fact = chart.evidenceAnalysis?.conditionFacts.find(({ kind }) => kind === '五将');
  assert.equal(fact?.promptText, '五将不发：主大将落中五宫杜塞、主参将落中五宫杜塞');
});
