import test from 'node:test';
import assert from 'node:assert/strict';
import yilinData from '../../src/data/yilin.json' with { type: 'json' };
import tarotData from '../../src/systems/tarot-data.json' with { type: 'json' };
import { explainYilinTone, getYilinEntry } from '../../src/systems/classics/yilin';
import { selectMeihuaClassics } from '../../src/systems/classics/meihua';
import { meihua } from '../../src/systems/meihua';
import { liuyao } from '../../src/systems/liuyao';
import { generateLiuyaoChart } from '../../src/systems/liuyao/chart';
import { collectLiuyaoInHexagramSanhe } from '../../src/systems/liuyao/sanhe';
import { evaluateLiuyaoSchoolAlgorithms } from '../../src/systems/school-algorithms/liuyao';
import { evaluateTarotSchoolAlgorithms } from '../../src/systems/school-algorithms/cards';
import { MAJOR_ARCANA_ELEMENTS } from '../../src/systems/tarot';

test('P1 #1: explainYilinTone 识别繁体字（樂興貴豐歸 / 憂災難訟敗傷驚）与全库 4096 卦辞一致', () => {
  const qianLv = getYilinEntry('乾为天', '天泽履', yilinData.entries)!;
  const qianQian = getYilinEntry('乾为天', '地山谦', yilinData.entries)!;
  assert.match(explainYilinTone(qianLv.text), /偏吉顺畅达/);
  assert.match(explainYilinTone(qianQian.text), /偏警示阻滞/);

  // 繁体原句与对应简体转写应输出完全一致的基调
  const toSimple = (s: string) => s
    .replace(/樂/g, '乐').replace(/興/g, '兴').replace(/貴/g, '贵').replace(/豐/g, '丰').replace(/歸/g, '归')
    .replace(/憂/g, '忧').replace(/災/g, '灾').replace(/難/g, '难').replace(/訟/g, '讼').replace(/敗/g, '败')
    .replace(/傷/g, '伤').replace(/驚/g, '惊');
  for (const verse of yilinData.entries) {
    assert.equal(explainYilinTone(verse), explainYilinTone(toSimple(verse)));
  }
});

test('P1 #2: 梅花易数主卦或主变俱为体用比和时正确命中体用比和典籍片段', async () => {
  // 主卦乾为天(体金用金=比和) -> 变卦泽天夬(体金变用兑金=体用比和)
  const bothBihe = await meihua({
    question: '测事',
    divinationTime: '2024-06-15T16:00:00+08:00',
    meihua: { method: 'number', number: 9 },
    prompt: { includeClassics: true },
  }, '2024-06-15T16:00:00+08:00');
  assert.equal(bothBihe.data.analysis.tiYongRelation, '体用比和');
  assert.equal(bothBihe.data.analysis.changedTiYongRelation, '体用比和');
  assert.match(bothBihe.prompt.text, /体用比和（主卦）/);

  // 主卦比和 -> 变卦用克体（乾为天 -> 天火同人）
  const mainBihe = await meihua({
    question: '测事',
    divinationTime: '2024-06-15T16:00:00+08:00',
    meihua: { method: 'number', number: 17 },
    prompt: { includeClassics: true },
  }, '2024-06-15T16:00:00+08:00');
  assert.match(mainBihe.prompt.text, /体用比和（主卦）/);
  assert.match(mainBihe.prompt.text, /用克体（变卦）/);

  // 直接调用 selectMeihuaClassics 传入简写 "比和" 亦归一化为 "体用比和"
  const direct = selectMeihuaClassics({ relation: '比和', changedRelation: '体用比和' });
  assert.equal(direct.filter((item) => item.title.includes('体用比和')).length, 1);
  assert.equal(direct[0]?.title, '体用比和（主卦）');
});

test('P1 #3: liuyao-range 按问题上下文解析主题与用神，证据与提示词口径一致', async () => {
  const question = '我今年事业升职发展如何？';
  const pointRes = await liuyao({
    question,
    divinationTime: '2024-06-15T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
  }, '2024-06-15T12:00:00+08:00');
  const rangeRes = await liuyao({
    question,
    range: { start: '2024-06-15T12:00:00+08:00', end: '2024-06-15T12:30:00+08:00' },
    liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
  }, '2024-06-15T12:00:00+08:00');

  const branchEv = rangeRes.data.branches[0]!.data.evidenceAnalysis;
  assert.equal(branchEv.topic, pointRes.data.evidenceAnalysis.topic);
  assert.equal(branchEv.topic, 'shiye');
  assert.equal(branchEv.selectionFact.status, '已选定候选');
  assert.equal(branchEv.selectedCandidate?.relative, '官鬼');
  assert.ok(branchEv.godChain.length > 0);
  assert.doesNotMatch(rangeRes.prompt.text, /事项用神待按具体问题取用/);
  assert.match(rangeRes.prompt.text, /本次用神取事业用神/);
});

test('P1 #4: 《卜筮正宗》流派算法准确识别飞神生伏并计入正面信号与加分', () => {
  // 天风姤（乾宫）：二爻伏神妻财寅木伏于飞神子孙亥水之下（水生木 = 飞神生伏）
  const chart = generateLiuyaoChart(
    new Date('2024-06-15T12:00:00+08:00'),
    { yaos: [8, 7, 7, 7, 7, 7], generation: { method: 'manual' } },
  );
  assert.equal(chart.originalName, '天风姤');
  const hiddenCai = chart.hiddenSpirits.find((hs) => hs.sixRelative === '妻财');
  assert.ok(hiddenCai && hiddenCai.interactionEffect.includes('飞神生伏'));

  const [evalRes] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '妻财', yaosDetail: chart.yaosDetail, hiddenSpirits: chart.hiddenSpirits },
    ['bushizhengzong'],
  );
  assert.ok(evalRes?.structuredVerdict);
  assert.ok(
    evalRes.structuredVerdict.favorableSignals.some((s) => s.includes('伏神妻财') && s.includes('得飞神生扶')),
    `应包含飞神生伏正面信号，实际：${JSON.stringify(evalRes.structuredVerdict.favorableSignals)}`,
  );
  // 对比飞神克伏应明显更高（+8 vs -14）
  const blockedChart = {
    ...chart,
    hiddenSpirits: [{ ...hiddenCai, underYao: { ...hiddenCai.underYao, najiaDizhi: '申', wuxing: '金' }, interactionEffect: '飞神克伏，存在飞神压制条件' }],
  };
  const [blockedEval] = evaluateLiuyaoSchoolAlgorithms(
    { focusRelative: '妻财', yaosDetail: blockedChart.yaosDetail, hiddenSpirits: blockedChart.hiddenSpirits },
    ['bushizhengzong'],
  );
  assert.ok((evalRes.structuredVerdict.score ?? 0) > (blockedEval?.structuredVerdict?.score ?? 0) + 15);
});

test('P2 #6: 塔罗四元素能量派按黄金黎明四元素归类大阿卡纳并去除括号说明', () => {
  // 愚者(Air/风), 魔术师(Air/风), 权杖王牌(Fire/火), 钱币王牌(Earth/土)
  const cards = [tarotData.cards[0]!, tarotData.cards[1]!, tarotData.cards[22]!, tarotData.cards[64]!].map((c, i) => ({
    id: c.number, name: c.name, position: `P${i + 1}`, reversed: false, element: c.element,
  }));
  const [yuansu] = evaluateTarotSchoolAlgorithms({ spreadName: '测试阵', cards }, ['yuansu']);
  assert.equal(yuansu?.findings[0], '元素分布：风2张、火1张、土1张');
  assert.doesNotMatch(yuansu?.findings[0] ?? '', /大阿卡纳|（/);
});

test('P2 #7: 六爻三合局去除同局动墓伪标与冗余等待子句', () => {
  // 坤为地初三爻动 -> 地火明夷，午月辛亥日（寅卯空）：初爻未->卯、三爻卯->亥，合亥卯未木局
  const chart = generateLiuyaoChart(
    new Date('2024-06-15T12:00:00+08:00'),
    { yaos: [6, 8, 6, 8, 8, 8], generation: { method: 'manual' } },
  );
  assert.equal(chart.sanheInHexagramAll?.length, 1);
  assert.equal(
    chart.sanheInHexagramAll![0]!.description,
    '第1、3两爻动合变爻，亥卯未齐，待卯填实后成三合木局',
  );

  // 直接调用 collectLiuyaoInHexagramSanhe 时，严格超集分支也应被精简去重
  const direct = collectLiuyaoInHexagramSanhe([
    { position: 1, branch: '未', isChanging: true, changedEntry: { position: 1, branch: '卯', isVoid: true } },
    { position: 3, branch: '卯', isChanging: true, isVoid: true, isTomb: true, changedEntry: { position: 3, branch: '亥' } },
  ]);
  assert.equal(direct[0]?.description, '第1、3两爻动合变爻，亥卯未齐，待卯填实后成三合木局');
});

test('P2 #8: 塔罗大阿卡纳黄金黎明序号（力量=8、正义=11）与马赛/托特序号（正义=8、力量=11）区分准确', () => {
  const strength = MAJOR_ARCANA_ELEMENTS.find((c) => c.nameEn === 'Strength')!;
  const justice = MAJOR_ARCANA_ELEMENTS.find((c) => c.nameEn === 'Justice')!;
  assert.equal(strength.rwsNumber, 8);
  assert.equal(strength.gdNumber, 8);
  assert.equal(strength.marseilleNumber, 11);
  assert.equal(justice.rwsNumber, 11);
  assert.equal(justice.gdNumber, 11);
  assert.equal(justice.marseilleNumber, 8);
});
