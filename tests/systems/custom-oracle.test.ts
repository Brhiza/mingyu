import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  CUSTOM_ORACLE_BACK_IMAGE_URL,
  CUSTOM_ORACLE_CARDS,
  CUSTOM_ORACLE_ELEMENTS,
  CUSTOM_ORACLE_SPREADS,
  CUSTOM_ORACLE_SPREAD_CATEGORIES,
  CUSTOM_ORACLE_SPREAD_LIST,
  analyzeCustomOracleElements,
  buildCustomOraclePrompt,
  drawCustomOracleCards,
  getCustomOracleElement,
  getCustomOracleImageUrl,
} from '../../src/systems/custom-oracle';

test('时月神谕具备完整 60 干支牌且抽牌、手动选牌与提示词输出正确', () => {
  assert.equal(CUSTOM_ORACLE_CARDS.length, 60);
  assert.equal(CUSTOM_ORACLE_CARDS[0]?.ganzhi, '甲子');
  assert.equal(CUSTOM_ORACLE_CARDS[59]?.ganzhi, '癸亥');

  const randomThree = drawCustomOracleCards('three');
  assert.equal(randomThree.length, 3);
  assert.equal(new Set(randomThree.map((c) => c.id)).size, 3);

  const manualThree = drawCustomOracleCards('three', [1, 15, 60]);
  assert.deepEqual(
    manualThree.map((c) => c.ganzhi),
    ['甲子', '戊寅', '癸亥'],
  );

  const prompt = buildCustomOraclePrompt('项目能否顺利上线？', '三牌脉络', manualThree);
  assert.ok(prompt.includes('项目能否顺利上线？'));
  assert.ok(prompt.includes('海藏新生'));
  assert.ok(prompt.includes('沧海归一'));
});

test('时月神谕的 60 张牌面和牌背随应用一起提供', async () => {
  const cycle = CUSTOM_ORACLE_CARDS.map(({ ganzhi }) => ganzhi);
  const stems = '甲乙丙丁戊己庚辛壬癸';
  const branches = '子丑寅卯辰巳午未申酉戌亥';
  assert.deepEqual(cycle, Array.from({ length: 60 }, (_, i) => stems[i % 10]! + branches[i % 12]!));

  const publicDir = new URL('../../public/', import.meta.url);
  const faces = CUSTOM_ORACLE_CARDS.map(({ id }) => getCustomOracleImageUrl(id));
  assert.equal(new Set(faces).size, 60);
  for (const path of [...faces, CUSTOM_ORACLE_BACK_IMAGE_URL]) {
    assert.ok(path.startsWith('/cards/oracle/'), path);
    const file = await readFile(new URL(path.slice(1), publicDir));
    assert.equal(file.toString('ascii', 8, 12), 'WEBP', path);
  }
});

test('时月神谕 12 个牌阵与 5 个分类完整对应且无重复或孤立项', () => {
  assert.equal(CUSTOM_ORACLE_SPREAD_CATEGORIES.length, 5);
  assert.equal(Object.keys(CUSTOM_ORACLE_SPREADS).length, 12);
  assert.equal(CUSTOM_ORACLE_SPREAD_LIST.length, 12);

  const catSpreadIds = CUSTOM_ORACLE_SPREAD_CATEGORIES.flatMap((cat) => cat.spreadIds);
  assert.equal(catSpreadIds.length, 12);
  assert.equal(new Set(catSpreadIds).size, 12);
  assert.deepEqual(new Set(catSpreadIds), new Set(Object.keys(CUSTOM_ORACLE_SPREADS)));

  for (const cat of CUSTOM_ORACLE_SPREAD_CATEGORIES) {
    for (const sid of cat.spreadIds) {
      const spec = CUSTOM_ORACLE_SPREADS[sid];
      assert.equal(spec.category, cat.id, `${sid} 分类应匹配`);
      assert.ok(spec.name.trim().length > 0);
      assert.ok(spec.focus.trim().length > 0);
      assert.ok(spec.positions.length > 0);
      assert.equal(new Set(spec.positions).size, spec.positions.length, `${sid} 牌位不应重名`);
      assert.ok(spec.framework.mainLine.trim().length > 0);
      assert.ok(spec.framework.connections.trim().length > 0);
      assert.ok(spec.framework.conclusion.trim().length > 0);
    }
  }
});

test('时月神谕全部 12 个牌阵抽牌与手动选牌均按牌位精确返回', () => {
  for (const spec of CUSTOM_ORACLE_SPREAD_LIST) {
    const drawn = drawCustomOracleCards(spec.id);
    assert.equal(drawn.length, spec.positions.length, `${spec.id} 随机抽牌数量应一致`);
    assert.equal(new Set(drawn.map((c) => c.id)).size, spec.positions.length, `${spec.id} 抽牌不应重复`);
    assert.deepEqual(drawn.map((c) => c.position), [...spec.positions]);

    const manualIds = spec.positions.map((_, idx) => idx + 1);
    const manual = drawCustomOracleCards(spec.id, manualIds);
    assert.deepEqual(manual.map((c) => c.id), manualIds);
    assert.deepEqual(manual.map((c) => c.position), [...spec.positions]);
  }
});

test('时月神谕纳音五行解析与统计正确识别偏重与同纳音呼应', () => {
  for (const card of CUSTOM_ORACLE_CARDS) {
    const el = getCustomOracleElement(card.nayin);
    assert.ok(CUSTOM_ORACLE_ELEMENTS.includes(el), `${card.ganzhi} ${card.nayin} 五行无效`);
  }

  // 第 1 张甲子(海中金)、第 2 张乙丑(海中金)、第 3 张丙寅(炉中火)、第 5 张戊辰(大林木)
  const sample = [
    CUSTOM_ORACLE_CARDS[0]!,
    CUSTOM_ORACLE_CARDS[1]!,
    CUSTOM_ORACLE_CARDS[2]!,
    CUSTOM_ORACLE_CARDS[4]!,
  ];
  const summary = analyzeCustomOracleElements(sample);
  assert.deepEqual(summary.counts, { 木: 1, 火: 1, 土: 0, 金: 2, 水: 0 });
  assert.deepEqual(summary.dominant, ['金']);
  assert.deepEqual(summary.missing, ['土', '水']);
  assert.deepEqual(summary.repeatedNayin, [{ nayin: '海中金', count: 2 }]);
  assert.ok(summary.summaryLine.includes('偏重：金'));
  assert.ok(summary.summaryLine.includes('同纳音呼应：海中金（2 张）'));
});

test('buildCustomOraclePrompt 支持牌阵对象与字符串名称并附带解读框架与纳音结构', () => {
  const choiceSpec = CUSTOM_ORACLE_SPREADS.choice;
  const choiceCards = drawCustomOracleCards('choice', [1, 2, 3, 5, 7, 9]);
  const choicePrompt = buildCustomOraclePrompt('换工作还是留任？', choiceSpec, choiceCards);
  assert.ok(choicePrompt.includes('1. 每张牌只有正向牌面，不使用逆位。'));
  assert.ok(choicePrompt.includes('2. 必须以提供的「核心牌义」和「行动指引」为准'));
  assert.ok(choicePrompt.includes('3. 不得虚构签诗、典故、固定吉凶等级或必然应期。'));
  assert.ok(choicePrompt.includes('4. 先用一段话直接回应用户问题'));
  assert.ok(choicePrompt.includes('【牌阵】两仪抉择（6 张 · 二选一路径对比与取舍权衡）'));
  assert.ok(choicePrompt.includes('【牌阵解读框架】'));
  assert.ok(choicePrompt.includes(choiceSpec.framework.mainLine));
  assert.ok(choicePrompt.includes('【牌面纳音结构】'));
  assert.ok(choicePrompt.includes('注：纳音五行分布仅作整体气场结构参考'));

  const lunarSpec = CUSTOM_ORACLE_SPREADS.lunarCycle;
  const lunarCards = drawCustomOracleCards('lunarCycle', [11, 21, 31, 41]);
  const lunarPrompt = buildCustomOraclePrompt('下半年项目节奏？', lunarSpec, lunarCards);
  assert.ok(lunarPrompt.includes('【牌阵】月相四时（4 张 · 起势、推进、显化到收束的四阶段节律）'));
  assert.ok(lunarPrompt.includes('起势·新芽'));
  assert.ok(lunarPrompt.includes('收束·沉淀'));

  // 兼容旧签名：按牌阵名称字符串匹配并返回框架，且单张不输出纳音结构
  const singleCard = drawCustomOracleCards('single', [1]);
  const singlePrompt = buildCustomOraclePrompt('今日重点', '单牌直断', singleCard);
  assert.ok(singlePrompt.includes('【牌阵】单牌直断（1 张 · 一事一问，提炼当下最核心的提醒）'));
  assert.ok(singlePrompt.includes('【牌阵解读框架】'));
  assert.ok(!singlePrompt.includes('【牌面纳音结构】'));
});
