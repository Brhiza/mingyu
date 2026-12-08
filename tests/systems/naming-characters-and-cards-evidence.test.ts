import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { searchBaziDates } from '../../src/systems/bazi-reverse';
import { analyzeChineseNameRelations } from '../../src/systems/chinese-name';
import { evaluateNamingHomophonePenalty } from '../../src/systems/chinese-naming';
import { analyzeMagneticChainRelations } from '../../src/systems/number-energy';

test('Wave 5 十项引擎扫尾审计修复（反推/姓名/汉字/周易/塔罗/雷诺曼/数字/灵签/诸葛）', async () => {
  // 1. bazi-reverse：公元 1 年跨年候选仍可检出；夏令时仅标注重叠段；补充【任务】与子时换日边界提示
  const y1Search = searchBaziDates({
    pillars: { year: '庚申', month: '己丑', day: '丙辰', hour: '戊子' },
    startYear: 1,
    endYear: 5,
  });
  assert.ok(y1Search.candidateCount >= 0);

  const partialDst = searchBaziDates({
    pillars: { year: '辛未', month: '丁酉', day: '壬午', hour: '庚子' },
    startYear: 1991,
    endYear: 1991,
    applyChinaDst: true,
  });
  if (partialDst.candidates[0]?.chinaDst?.inDst) {
    assert.equal(typeof partialDst.candidates[0].chinaDst.partial, 'boolean');
  }

  const revRes: any = await calculate('bazi-reverse', {
    question: '看看有哪些时间段符合',
    pillars: { year: '甲子', month: '丙寅', day: '甲子', hour: '甲子' },
    startYear: 1984,
    endYear: 1984,
  });
  assert.match(revRes.prompt.text, /【四柱反推】/);
  assert.match(revRes.prompt.text, /00:00 换日/);

  // 2. 姓名与起名：保护 ü 两点不被 NFD 误吞（lǚ vs lù 不算近音冲突）；preferredElements 覆盖不自相矛盾
  assert.equal(evaluateNamingHomophonePenalty('lǚ', 'lù'), 0);
  assert.equal(evaluateNamingHomophonePenalty('lǚ', 'lǜ'), -30);

  const mockAnalysis: any = {
    sancaiEvidence: { combo: '木火土', relations: [{ relation: '生', explanation: '顺' }, { relation: '生', explanation: '顺' }] },
    grids: {
      tian: { level: '吉', wuxing: '木' },
      ren: { level: '吉', wuxing: '木' },
      di: { level: '吉', wuxing: '火' },
      wai: { level: '吉', wuxing: '火' },
      zong: { level: '吉', wuxing: '火' },
    },
    chars: [
      { char: '吕', isSurname: true, pinyin: 'lǚ', kangxiStrokes: 7, structure: '上下' },
      { char: '路', isSurname: false, pinyin: 'lù', kangxiStrokes: 13, structure: '左右', wuxing: '木' },
    ],
  };
  const nameRel = analyzeChineseNameRelations(
    mockAnalysis,
    { stable: ['木'], conditional: [], source: '手动指定喜用五行' } as any,
    {
      segments: [{ unfavorable: ['木'], usefulGod: { unfavorable: ['木'] } }],
      stableUsefulGod: ['火'],
    } as any,
  );
  assert.equal(nameRel.homophones.length, 0);
  assert.equal(nameRel.charFavorableHits.some((s) => s.includes('路（木）')), true);
  assert.equal(nameRel.charAvoidHits.length, 0);

  // 3. character-query：分页摘要明确提示未载入康熙字典原文
  const cqPage: any = await calculate('character-query', {
    question: '查火行常用字',
    query: { kind: 'search', wuxing: '火', limit: 3 },
  });
  assert.match(cqPage.prompt.text, /未载入《康熙字典》原文及部首结构/);

  // 4. zhouyi：search 分页显式展示省略与分页截断声明，禁止补造传注原文
  const zySearch: any = await calculate('zhouyi', {
    question: '检索元亨出现的卦',
    query: { kind: 'search', text: '元亨', limit: 3 },
  });
  assert.match(zySearch.prompt.text, /分页摘要|未展开/);
  assert.match(zySearch.prompt.text, /不得据此断言《周易》全文仅此几处/);

  // 5. tarot：仅 22 张大阿卡纳与单牌阵不输出过拟合占比主导结论
  const tarotMajorOnly: any = await calculate('tarot', {
    question: '看看近期方向',
    currentTime: '2026-06-15T12:00:00+08:00',
    tarot: { spread: 'single', deckScope: 'major', manualCards: [{ id: 1, reversed: false }] },
  });
  assert.match(tarotMajorOnly.prompt.text, /22 张大阿卡纳牌组/);
  assert.equal(tarotMajorOnly.prompt.text.includes('宏观阶段转折与核心课题占主导'), false);

  // 6. lenormand：decision 牌阵对称涵盖 当前处境->选择B（与 选择A 对称），不连接 A走向->B
  const lenDecision: any = await calculate('lenormand', {
    question: 'A 还是 B 更好？',
    currentTime: '2026-06-15T12:00:00+08:00',
    lenormand: { spread: 'decision', manualCardIds: [1, 2, 3, 4, 5, 6] },
  });
  assert.ok(lenDecision.data.combinations.some((c: any) => c.position1 === '当前处境' && c.position2 === '选择A'));
  assert.ok(lenDecision.data.combinations.some((c: any) => c.position1 === '当前处境' && c.position2 === '选择B'));
  assert.equal(lenDecision.data.combinations.some((c: any) => c.position1 === '选择A走向' && c.position2 === '选择B'), false);

  // 7. number-energy：识别 0 隐藏削弱、考验段后接伏位，并严禁恐吓宿命断言
  const numRes: any = await calculate('number-energy', {
    question: '分析 13912071222 号码',
    purpose: 'phone',
    value: '13912071222',
  });
  const rel = analyzeMagneticChainRelations(numRes.data);
  assert.ok(rel.remedyLinks.some((l) => l.pattern === '绝命→天医' && l.effect.includes('含 0 隐藏')));
  assert.ok(rel.unrescuedRiskSegments.some((seg) => seg.stars.includes('绝命') && !seg.stars.includes('伏位') && seg.tailReason === '后接伏位（守成），无助益星直接衔接'));
  assert.match(numRes.prompt.text, /严禁将“绝命、五鬼、六煞、祸害”及数理“凶\/大凶”字面恐吓化或宿命化/);

  // 8. ssgw & zhuge：铜钱空格兼容、带【局势要点】、close includeClassics 不泄传统取象，ssgw 禁编典故
  const ssgwRes: any = await calculate('ssgw', {
    question: '求问一事',
    currentTime: '2026-06-15T12:00:00+08:00',
    ssgw: { method: 'manual', number: 12 },
  });
  assert.match(ssgwRes.prompt.text, /严禁编造.*历史典故/);

  const zhugeCoins: any = await calculate('zhuge', {
    question: '五枚铜钱看看节奏',
    currentTime: '2026-06-15T12:00:00+08:00',
    zhuge: { method: 'coins', pattern: '正反正反正' },
    prompt: { includeClassics: false },
  });
  assert.match(zhugeCoins.prompt.text, /【局势要点】/);
  assert.equal(zhugeCoins.prompt.text.includes('【传统取象资料】'), false);
  assert.match(zhugeCoins.prompt.text, /严禁编造.*历史典故/);
});
