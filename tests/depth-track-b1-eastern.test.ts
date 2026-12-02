import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { evaluateBaziZiweiTiming } from '../src/systems/bazi-ziwei-corroboration';
import { getElementLifeStage, classifySanheRelation, isHalfSanhe } from '../src/systems/ganzhi-foundation';
import { scoreDayMonthBranchRelation } from '../src/systems/fortune/calibration';
import { evaluateHecanCorroborations } from '../src/systems/hecan/corroboration';
import { describeQimenLifetimeTiming, legacyQimenLifetimeStages, locateQimenLifetimeStage } from '../src/systems/qimen-lifetime';
import { evaluateQimenStagePalaceFacts } from '../src/systems/qimen/lifetime/palace-facts';
import { QIMEN_PALACE_ELEMENTS, QIMEN_PUNISHMENTS, stemTombs } from '../src/systems/qimen/palace';
import { estimateYingQi } from '../src/systems/qimen/ying-qi';
import { evaluateMeihuaSchoolAlgorithms, evaluateQimenSchoolAlgorithms, evaluateQizhengSchoolAlgorithms, evaluateTaiyiSchoolAlgorithms, evaluateZiweiSchoolAlgorithms } from '../src/systems/school-algorithms';
import { SANHE_SHENSHA, tianyiBranches, wenchangBranch } from '../src/systems/shared/shensha-tables';

const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
const lifetimeBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
const referenceTime = '2030-06-15T04:00:00Z';
const divinationTime = '2026-11-19T14:30:00+08:00';

test('三合、半合与拱合分型，运势权重有别，神煞保留辛文昌与庚天乙异文', () => {
  assert.deepEqual(classifySanheRelation(['申', '子', '辰']), { kind: '全三合', element: '水', bureau: '水局' });
  assert.equal(classifySanheRelation(['子', '申', '申'])?.kind, '生旺半合');
  assert.equal(classifySanheRelation(['辰', '子'])?.kind, '旺墓半合');
  for (const [outer, end] of [['申', '辰'], ['亥', '未'], ['寅', '戌'], ['巳', '丑']]) {
    const pair = [outer, end];
    assert.equal(classifySanheRelation(pair)?.kind, '拱合');
    assert.equal(isHalfSanhe(pair), null);
    assert.equal(isHalfSanhe(pair, { allowGongHe: true }), classifySanheRelation(pair)?.bureau);
  }
  assert.ok(scoreDayMonthBranchRelation('申', '子').delta > scoreDayMonthBranchRelation('申', '辰').delta);
  assert.equal(tianyiBranches('庚'), '丑未');
  assert.equal(tianyiBranches('庚', 'classical-geng-yinwu'), '寅午');
  assert.equal(wenchangBranch('辛'), '子');
  assert.equal(wenchangBranch('辛', 'qizheng-xin-xu'), '戌');
  assert.equal(SANHE_SHENSHA.申?.yima, '寅');
  assert.equal(getElementLifeStage('土', '申', 'follow-water'), '长生');
});

test('紫微实盘可追溯本命飞化与大限流年各自宫名', async () => {
  const first = await calculate('ziwei', { birth, gender: 'male', referenceTime, question: '飞星运限' });
  const second = await calculate('ziwei', { birth: { ...birth, day: 16 }, gender: 'male', referenceTime, question: '飞星运限' });
  assert.ok('natal' in first.data && 'natal' in second.data);
  const [a] = evaluateZiweiSchoolAlgorithms(first.data, ['feixing']);
  const [b] = evaluateZiweiSchoolAlgorithms(second.data, ['feixing']);
  const facts = a.findings.join('\n');
  const self = first.data.natal.palaces.flatMap((p) => p.flyingTransformations).find((f) => f.relation === 'self');
  const lu = first.data.reference?.layers.decadal.mutagenPlacements.find((f) => f.mutagen === '禄');
  assert.ok(self && facts.includes('离心自化' + self.mutagen + '(' + self.star + ')'));
  assert.match(facts, /入对宫.+向心冲照/);
  assert.match(facts, /核心三方禄忌飞向：.+化[禄忌]入/);
  assert.ok(lu && facts.includes('大限禄入' + lu.natalPalace + '（限' + lu.scopePalace + '）'));
  assert.notEqual(a.structuredVerdict?.score, b.structuredVerdict?.score);
});

test('六爻用神两现优先动爻，世应仍取实际世爻，复问拒绝改爻', async () => {
  const result = await calculate('liuyao', {
    question: '事业如何', divinationTime,
    liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 6, 6] },
    prompt: { schools: ['zengshanbuyi', 'huozhulin'] },
  });
  const refs = result.data.evidenceAnalysis.selectedCandidate?.references ?? [];
  assert.deepEqual(refs.map((ref) => ref.position), [2, 6]);
  assert.match(result.prompt.text, /主用官鬼（第6爻/);
  assert.match(result.prompt.text, /世爻第5爻.+应爻第2爻.+应生世/);
  const saved = JSON.parse(JSON.stringify(result));
  delete saved.data.evidenceAnalysis;
  const next = await reprompt({ method: 'liuyao', result: saved, question: '事业如何', prompt: { schools: ['zengshanbuyi'] } });
  assert.match(next.prompt.text, /主用官鬼（第6爻/);
  saved.data.yaosDetail[4].isWorld = false;
  await assert.rejects(() => reprompt({ method: 'liuyao', result: saved, question: '事业如何' }), /不一致/);
});

test('梅花月令使用实盘旺衰，候选应期附先天数、主变窗口及互卦转折', async () => {
  const { data, prompt } = await calculate('meihua', {
    question: '求财时机', divinationTime, meihua: { method: 'number', number: 46 },
  });
  const score = (season?: '旺' | '死') => evaluateMeihuaSchoolAlgorithms({
    ...data, analysis: { ...data.analysis, tiSeasonState: season },
  }, ['tiyong'])[0].structuredVerdict!.score!;
  assert.equal(score('旺') - score(), 8);
  assert.equal(score() - score('死'), 8);
  const triggers = data.evidenceAnalysis.candidateTriggers;
  assert.ok(triggers.some((trigger) => trigger.kind === '先天数基数' && trigger.base === data.calculation.upperTrigramIndex + data.calculation.lowerTrigramIndex + data.movingYao.position));
  assert.ok(triggers.some((trigger) => trigger.kind === '用卦当令' && trigger.stage === '变卦' && trigger.branches.length));
  assert.ok(triggers.some((trigger) => trigger.kind === '互卦转折'));
  assert.match(prompt.text, /【候选应期触发】/);
  assert.ok(Array.isArray(data.analysis.yingQi));
});

test('奇门按吉凶格净值评分，事项宫应期候选含冲合、制约与马星', async () => {
  const result = await calculate('qimen', { question: '求财如何', divinationTime });
  assert.ok('jiuGongGe' in result.data);
  const chart = result.data;
  const pattern = { name: '飞鸟跌穴', summary: '测例', palaces: [2], type: 'good' as const };
  const compare = (classicPatterns: typeof chart.classicPatterns, patternTags: string[] = []) =>
    evaluateQimenSchoolAlgorithms({ ...chart, classicPatterns, patternTags }, ['geju'])[0].structuredVerdict!;
  assert.ok(compare([pattern]).score! > compare([{ ...pattern, name: '荧入太白', type: 'bad' }]).score!);
  assert.equal(compare([]).score, compare([], ['青龙逃走']).score);
  assert.equal(stemTombs.辛.palace, 8);
  assert.equal(stemTombs.乙.palace, 2);
  assert.equal(QIMEN_PUNISHMENTS.辛, 9);
  assert.equal(chart.jiuGongGe[1].element, QIMEN_PALACE_ELEMENTS[2]);
  const timing = estimateYingQi({
    isYangDun: chart.isYangDun, zhiFuLandingPalace: 8, zhiShiLandingPalace: 2,
    isFuyin: false, isFanyin: false, hasHorse: true, hasVoid: true, classicPatterns: [], voidBranches: [],
  }, {
    chart: { ...chart, voidPalaces: [{ branch: '未', palace: 2, name: '坤二宫' }] },
    yongShenPalace: 2,
  });
  for (const kind of ['用神冲合', '填实', '冲空', '冲墓', '值使宫数', '马星冲动']) {
    assert.ok(timing.candidateTriggers.some((candidate) => candidate.kind === kind), kind);
  }
  assert.match(timing.boundary, /不据此确定应验时间/);
  assert.ok(chart.evidenceAnalysis?.candidateTriggers?.some((candidate) => candidate.kind === '用神冲合'));
  assert.match(result.prompt.text, /【候选应期触发】/);
});

test('奇门十年运限按出生宫格填充，旧阶段核验通过，篡改仍被拒绝', async () => {
  for (const model of ['decadalGanzhi', 'pillarFourLimits'] as const) {
    const result = await calculate('qimen-lifetime', {
      birth: lifetimeBirth, gender: 'male', stagePolicy: { model }, question: '事业运限',
    });
    const stage = locateQimenLifetimeStage(result.data, Date.parse(referenceTime));
    assert.ok(stage?.supportFacts.length && stage.constraintFacts.length);
    const facts = evaluateQimenStagePalaceFacts(result.data.baseChart, stage.dominantPalaces.map((p) => p.palace),
      'ganzhi' in stage ? stage.ganzhi as string : undefined);
    assert.deepEqual(stage.supportFacts, facts.supportFacts);
    assert.deepEqual(stage.constraintFacts, facts.constraintFacts);
    assert.match(describeQimenLifetimeTiming(result.data, Date.parse(referenceTime))!, /庚戌流年太岁落乾六宫/);
    const saved = structuredClone(result);
    saved.data.stages = legacyQimenLifetimeStages(saved.data);
    const next = await reprompt({ method: 'qimen-lifetime', result: saved, question: '再核对运限' });
    assert.match(next.prompt.text, /支持：.+制约：/);
    saved.data.stages[1].supportFacts.push('伪造');
    await assert.rejects(() => reprompt({ method: 'qimen-lifetime', result: saved, question: '再核对运限' }), /不一致/);
  }
});

test('七政与太乙各流派据实产生不同的结构化裁定', async () => {
  const qz = await calculate('qizheng', {
    question: '行限', birth: { ...lifetimeBirth, latitude: 39.9, longitude: 116.4 },
    gender: 'male', flow: { kind: 'instant', at: referenceTime }, prompt: { schools: ['guolao', 'qintang'] },
  });
  const [guolao, qintang] = evaluateQizhengSchoolAlgorithms(qz.data, ['guolao', 'qintang']);
  assert.match(guolao.findings.join(' '), /十干化曜.+当前行限/);
  assert.match(qintang.findings.join(' '), /度主.+命度同宫、三方与对照/);
  assert.notEqual(guolao.structuredVerdict?.primaryFocus, qintang.structuredVerdict?.primaryFocus);
  const ty = await calculate('taiyi', { question: '主客筹算', taiyi: { scope: 'year', year: 2025 } });
  assert.ok('chart' in ty.data);
  const taiyi = ty.data.chart;
  const [zhuke, gongwei, jisuan] = evaluateTaiyiSchoolAlgorithms(taiyi, ['zhuke', 'gongwei', 'jisuan']);
  assert.equal(zhuke.structuredVerdict?.stance, taiyi.adjudication.outcome);
  assert.ok(gongwei.findings[0].includes(taiyi.conditions.threeGates.directGate));
  assert.match(jisuan.findings.join(' '), /余数.+阴阳配算/);
});

test('同瞬八字与紫微对照禄忌实证，八字与奇门校准大运，命录读真实宫主', async () => {
  const combined = await calculate('bazi-ziwei', { birth, referenceTime, gender: 'male', question: '同瞬行运' });
  const timing = combined.data.corroboration?.timing;
  assert.equal(timing?.timestamp, Date.parse(referenceTime));
  assert.match(timing?.triggerText ?? '', /墓库|反吟|冲本命/);
  assert.ok(timing?.comparisons.some((item) => item.label === '双禄叠加'));
  assert.ok(timing?.comparisons.some((item) => item.label === '双忌叠冲'));
  const { bazi, ziwei } = combined.data.charts;
  assert.ok('natal' in ziwei && ziwei.reference);
  assert.equal(evaluateBaziZiweiTiming(bazi, { ...ziwei, reference: { ...ziwei.reference, utcTimestamp: 0 } }), undefined);
  const saved = JSON.parse(JSON.stringify(combined));
  delete saved.data.corroboration.timing;
  assert.match((await reprompt({ method: 'bazi-ziwei', result: saved, question: '再看行运' })).prompt.text, /同瞬岁运/);
  saved.data.corroboration.timing = { ...timing, timestamp: 0 };
  await assert.rejects(() => reprompt({ method: 'bazi-ziwei', result: saved, question: '再看行运' }), /不一致/);
  const qm = await calculate('qimen-lifetime', {
    birth: lifetimeBirth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' }, question: '行运',
  });
  const pairs = evaluateHecanCorroborations({
    computedSystems: ['bazi', 'qimen-lifetime'], computedMap: {
      bazi: { systemId: 'bazi', payload: {}, result: { ...combined, data: bazi } },
      'qimen-lifetime': { systemId: 'qimen-lifetime', payload: {}, result: qm },
    },
  }).pairedCorroborations;
  const pair = pairs.find((item) => item.id === 'bazi-qimen');
  assert.ok(pair?.items.find((item) => item.topic === '日干与年干天盘宫格制约')?.signals.length);
  assert.equal(pair?.items.find((item) => item.topic === '同瞬大运干支与落宫')?.kind, 'corroboration');
  const minglu = await calculate('minglu', {
    birth, referenceTime, gender: 'male', question: '事业财运与婚姻',
    location: { latitude: 39.9, longitude: 116.4 }, include: { qizheng: true, qimenLifetime: true },
  });
  const dims = minglu.data.crossSynthesis.dimensions;
  assert.match(dims.find((dim) => dim.id === 'career-wealth')?.qizhengFocus ?? '', /官禄.+宫）主.+守宫.+财帛.+宫）主/);
  assert.match(dims.find((dim) => dim.id === 'relationships')?.qizhengFocus ?? '', /妻妾.+宫）主/);
  assert.match(dims.find((dim) => dim.id === 'timing')?.qimenFocus ?? '', /中年阶段.+庚戌流年太岁落乾六宫/);
  const tampered = structuredClone(minglu);
  tampered.data.qimenLifetime!.stages[1].supportFacts.push('伪造');
  await assert.rejects(() => reprompt({ method: 'minglu', result: tampered, question: '复核' }), /不一致/);
});
