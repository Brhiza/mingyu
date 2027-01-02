import assert from 'node:assert/strict';
import test from 'node:test';
import { numberEnergy } from '../../src/systems/number-energy';
import { lookupStarTier, STAR_TIER_MAP } from '../../src/systems/number-energy/weights';
import { measureBoundaryMargins } from '../../src/systems/compass';
import { analyzeYangZhaiSanYao } from '../../src/systems/bazhai/sanyao';
import { bazhai } from '../../src/systems/bazhai';
import { xuankong } from '../../src/systems/xuankong';
import { summarizeHourlyFlowHints } from '../../src/systems/xuankong/flow-alerts';
import { hasResidentialFlowSha } from '../../src/systems/residential/flow-view';
import { almanac } from '../../src/systems/almanac';
import { chineseName } from '../../src/systems/chinese-name';
import { searchCharacters } from '../../src/systems/characters';
import { calculateLenormand } from '../../src/systems/lenormand';
import { analyzeRunesBalance, analyzeRunesTopology, calculateRunesData } from '../../src/systems/runes';
import { analyzeNumerologyClusters, analyzeTarotProgressionHints, summarizeTarotCompactStructure } from '../../src/systems/tarot';
import { calculateTarot } from '../../src/systems/tarot';
import { ziweiCards } from '../../src/systems/ziwei-cards';
import { zhouyi } from '../../src/systems/zhouyi';
import { yapai } from '../../src/systems/yapai';
import { calculateZhuge } from '../../src/systems/zhuge';
import { calculateSanshanShengbei } from '../../src/systems/sanshan-shengbei';
import { buildSsgwTopicFocus } from '../../src/systems/oracle-topic-focus';

test('Round 7 Wave 2: number-energy 64对四级档、伏位承接与头尾0/5邻接星', () => {
  assert.equal(Object.keys(STAR_TIER_MAP).length, 64);
  assert.equal(lookupStarTier('13')?.tier, 1);
  assert.equal(lookupStarTier('27')?.tier, 4);

  const res = numberEnergy({ value: '01331225', purpose: 'general', question: '看磁场强弱' });
  const pairs = res.data.energyPairs;
  assert.equal(pairs[0]!.pair, '13');
  assert.equal(pairs[0]!.tier, 1);
  assert.equal(pairs[1]!.name, '伏位');
  assert.equal(pairs[1]!.inheritedFrom?.name, '天医');
  assert.equal(pairs[4]!.name, '伏位');
  assert.equal(pairs[4]!.inheritedFrom?.name, '绝命');
  assert.equal(res.data.modifiers[0]!.placement, '头部');
  assert.equal(res.data.modifiers[0]!.adjacentPair?.pair, '13');
  assert.equal(res.data.modifiers.at(-1)!.placement, '尾部');
  assert.equal(res.data.modifiers.at(-1)!.adjacentPair?.pair, '22');
  assert.match(res.prompt.text, /一级\(强\)/);
  assert.match(res.prompt.text, /伏位承前13天医/);
  assert.match(res.prompt.text, /伏位承前12绝命/);

  // 既有评分公式保持不变
  assert.equal(numberEnergy({ value: '1312', purpose: 'general', question: '看分' }).data.magneticChain.positionWeightedScore, 54);
  assert.equal(numberEnergy({ value: '13120', purpose: 'general', question: '看分' }).data.magneticChain.positionWeightedScore, 52);
});

test('Round 7 Wave 2: compass 双侧越界边距、sanyao 允许灶口交集与 bazhai 提示', () => {
  const m = measureBoundaryMargins(20);
  assert.equal(m.currentMountain, '癸');
  assert.equal(m.ccwMountain, '子');
  assert.equal(m.cwMountain, '丑');
  assert.ok(m.ccwDeg > 0 && m.cwDeg > 0 && Math.abs(m.ccwDeg + m.cwDeg - 15) < 0.01);
  assert.equal(m.cwGuaFlip?.gua, '艮');
  assert.equal(m.cwGroupFlip?.group, '西四');

  const sy = analyzeYangZhaiSanYao({ door: '震', master: '离', stove: '巽', mingGua: '坎' });
  assert.ok(sy.allowedStoveFacings.commonLucky.length > 0);
  assert.match(sy.allowedStoveFacings.summary, /允许向吉方位/);

  const bz = bazhai({
    question: '真北读数怎么看？门震宫，主离宫，灶巽宫怎么调？',
    person: { kind: 'gua', mingGua: '坎' },
    house: { kind: 'measurement', reading: 'sit', degree: 20, northReference: 'true', uncertaintyDegrees: 1 },
  });
  assert.match(bz.prompt.text, /双侧越界边距/);
  assert.match(bz.prompt.text, /允许向吉方位/);
});

test('Round 7 Wave 2: xuankong 流时只读参考、月日旺衰、入囚公历年与精确山煞重合', () => {
  const xk = xuankong({
    question: '看2026年2月10日12时流时与坐午太岁冲煞',
    construction: { year: 2024 },
    orientation: { kind: 'mountain', sitMountain: '午' },
    flow: { kind: 'date', year: 2026, month: 2, day: 10, hour: 12 },
  });
  assert.match(xk.prompt.text, /坐午山正犯太岁/);
  assert.match(xk.prompt.text, /月\d+\([^)]+\)/);
  assert.match(xk.prompt.text, /日\d+\([^)]+\)/);
  assert.match(xk.prompt.text, /时\d+\([^)]+\)/);
  const hourly = summarizeHourlyFlowHints(xk.data.charts[0]!, 9, false);
  if (hourly) assert.match(hourly, /不入方位仲裁/);

  // 入囚公历 20 年区间（九运双星到向含七星打劫/入囚）
  const dj = xuankong({
    question: '看打劫入囚',
    construction: { year: 2024 },
    orientation: { kind: 'mountain', sitMountain: '子' },
    flow: { kind: 'year', year: 2026 },
  });
  if (dj.prompt.text.includes('入囚双派口径')) {
    assert.match(dj.prompt.text, /［\d{4}–\d{4}］/);
  }
});

test('Round 7 Wave 2: residential/flow-view 复用 FLOW_EXTRA_BAD_COMBOS 与年月互叠', () => {
  const base = { direction: '正东', gua: '震', ming: '伏位', house: '伏位', yunStar: 9, shanStar: 9, xiangStar: 9 };
  assert.equal(hasResidentialFlowSha({ ...base, yearStar: 2 }), true); // 29 火生病符土
  assert.equal(hasResidentialFlowSha({ ...base, shanStar: 8, xiangStar: 8, yearStar: 3 }), true); // 38 木克土
  assert.equal(hasResidentialFlowSha({ ...base, yearStar: 4, monthStar: 7 }), true); // 月7叠年4
  assert.equal(hasResidentialFlowSha({ ...base, yearStar: 1, monthStar: 6 }), false);
});

test('Round 7 Wave 2: almanac 分月统计、Top冲煞生肖速查与多人零主忌神交集日', async () => {
  const alm = await almanac({
    topic: 'opening',
    startDate: '2026-06-01',
    endDate: '2026-07-10',
    question: '找个适合开业的周末吉日',
  });
  assert.match(alm.prompt.text, /分月可用统计：2026-06/);
  assert.match(alm.prompt.text, /2026-07/);
  assert.match(alm.prompt.text, /Top候选冲煞速查/);

  const multi = await almanac({
    topic: 'contract',
    startDate: '2026-06-01',
    endDate: '2026-06-20',
    includeBaziMatch: true,
    participants: [
      { name: '甲', gender: 'male', birth: { calendar: 'solar', year: 1990, month: 5, day: 10, timezone: 8, timeStandard: 'civil', clock: { kind: 'exact', hour: 10, minute: 0, second: 0 } } },
      { name: '乙', gender: 'female', birth: { calendar: 'solar', year: 1992, month: 8, day: 15, timezone: 8, timeStandard: 'civil', clock: { kind: 'exact', hour: 14, minute: 0, second: 0 } } },
    ],
    question: '签约看哪天合适',
  });
  assert.match(multi.prompt.text, /多参与人无冲且零主忌神交集日/);
});

test('Round 7 Wave 2: chinese-name 五行链/五格分布/多音字音韵 & searchCharacters facetStats', async () => {
  const nm = await chineseName({ fullName: '张长明', question: '看音律和五行流转' });
  assert.match(nm.prompt.text, /五格五行分布：/);
  assert.match(nm.prompt.text, /全名五行与笔画流转：/);
  assert.match(nm.prompt.text, /多音字备选音韵与谐音：.*平仄/);

  const found = await searchCharacters({ wuxing: '木', strokesMin: 4, strokesMax: 12, commonOnly: true, limit: 5 });
  const sumWx = Object.values(found.facetStats.byWuxing).reduce((a, b) => a + b, 0);
  const sumStroke = Object.values(found.facetStats.byStrokeRange).reduce((a, b) => a + b, 0);
  assert.equal(sumWx, found.total);
  assert.equal(sumStroke, found.total);
  assert.equal(found.facetStats.byWuxing['木'], found.total);
});

test('Round 7 Wave 2: lenormand 大桌格距矩阵与轴线净倾向', () => {
  const ids = Array.from({ length: 36 }, (_, i) => i + 1);
  const res = calculateLenormand(
    { question: '看感情走向', lenormand: { spread: 'grandTableau', grandTableauLayout: '8x4+4', manualCardIds: ids } },
    '2026-06-15T04:00:00Z',
  );
  assert.ok(res.prompt.text.includes('至其他指示牌格距：'));
  assert.match(res.prompt.text, /四角定调.*（顺\d+\/中\d+\/阻\d+·/);
  assert.match(res.prompt.text, /宿命行.*（顺\d+\/中\d+\/阻\d+·/);
});

test('Round 7 Wave 2: runes 邻位拓扑交互与分埃特正逆计数', () => {
  const data = calculateRunesData({
    spread: 'five',
    allowReversed: true,
    manualRunes: [
      { id: 'fehu', reversed: false },
      { id: 'isa', reversed: false },
      { id: 'algiz', reversed: true },
      { id: 'berkano', reversed: false },
      { id: 'dagaz', reversed: false },
    ],
  }, '2026-06-15T04:00:00Z');
  const topo = analyzeRunesTopology(data.drawn, 'five');
  assert.ok(topo.adjacentInteractions.some((x) => x.relation === '火冰/水相激'));
  assert.equal(topo.aettPolarityCounts.heimdall.reversed, 1);
  const bal = analyzeRunesBalance(data.drawn, true, 'five');
  assert.doesNotMatch(bal, /邻位影响须另看位置/);
  assert.match(bal, /紧邻交互：/);
  assert.match(bal, /分埃特方向：/);
});

test('Round 7 Wave 2: tarot 趋势提示不被吞掉、<=5张正逆/宫廷、decision双案统计', () => {
  const sampleCards = [
    { id: 25, name: '权杖三', position: '1', reversed: false },
    { id: 26, name: '权杖四', position: '2', reversed: false },
    { id: 27, name: '权杖五', position: '3', reversed: false },
    { id: 33, name: '权杖侍者', position: '4', reversed: false },
    { id: 47, name: '圣杯侍者', position: '5', reversed: false },
  ];
  const clusters = analyzeNumerologyClusters(sampleCards);
  assert.ok(clusters.some((c) => c.kind === '同阶'));
  assert.ok(!clusters.some((c) => c.kind === '牌势'));

  const progression = analyzeTarotProgressionHints(sampleCards);
  assert.equal(progression.isAscending, true);
  assert.equal(progression.courtCount, 2);
  assert.ok(progression.hints.some((h) => h.includes('数字连续递增')));
  assert.ok(progression.hints.some((h) => h.includes('宫廷牌占比偏高')));

  const five = calculateTarot(
    { question: '看走向', tarot: { spread: 'love', manualCards: sampleCards.map(({ id, reversed }) => ({ id, reversed })) } },
    '2026-06-15T04:00:00Z',
  );
  assert.match(five.prompt.text, /同阶·2张侍从/);
  assert.match(five.prompt.text, /牌势·结构趋势：.*数字连续递增（推进蓄势）.*宫廷牌占比偏高（2\/5/);

  const compact = summarizeTarotCompactStructure([
    { id: 36, name: '权杖国王', position: '过去', reversed: true, keywords: [], element: '火', archetype: '国王' },
    { id: 1, name: '愚者', position: '现在', reversed: false, keywords: [], element: '大阿卡纳', archetype: '大牌' },
    { id: 23, name: '权杖王牌', position: '未来', reversed: false, keywords: [], element: '火', archetype: '数字' },
  ]);
  assert.match(compact, /正2\/逆1/);
  assert.match(compact, /宫廷1/);

  const dec = calculateTarot(
    { question: '选A还是选B', tarot: { spread: 'decision', manualCards: [1, 2, 3, 4, 5, 6].map((id, i) => ({ id, reversed: i % 2 === 1 })) } },
    '2026-06-15T04:00:00Z',
  );
  assert.match(dec.prompt.text, /双线终局元素关系：/);
});

test('Round 7 Wave 2: ziwei-cards 双案分线统计与年月时四化交叠参考', async () => {
  const res = await ziweiCards({
    question: '甲乙方案怎么选',
    divinationTime: '2026-06-15T04:00:00+08:00',
    ziweiCards: { spread: 'decision', manualCardIds: ['ziwei', 'tianji', 'qingyang', 'wuqu', 'taiyin'] },
  }, '2026-06-15T04:00:00+08:00');
  assert.match(res.prompt.text, /【两案分线统计】/);
  assert.match(res.prompt.text, /甲案\(含核心3张\)/);
  assert.match(res.prompt.text, /乙案\(含核心3张\)/);
  assert.match(res.prompt.text, /年月时干四化交叠参考/);

  const skipDay = await ziweiCards({
    question: '1582年跳日边界测试',
    divinationTime: '1582-10-10T04:00:00Z',
    ziweiCards: { spread: 'three', manualCardIds: ['ziwei', 'tianji', 'wuqu'] },
  }, '1582-10-10T04:00:00Z');
  assert.match(skipDay.prompt.text, /四化天干：/);
  assert.doesNotMatch(skipDay.prompt.text, /年月时干四化交叠参考/);
});

test('Round 7 Wave 2: zhouyi 单爻校核与变卦结构/爻位变化', async () => {
  const single = await zhouyi({ query: { kind: 'hexagram', id: 1, line: 5 }, question: '看九五' });
  assert.match(single.prompt.text, /单爻位校核（第5爻九五）：当位·得中/);

  const moved = await zhouyi({ query: { kind: 'hexagram', id: 1, movingLines: [1, 2] }, question: '看初二爻动' });
  assert.match(moved.prompt.text, /之卦结构：/);
  assert.match(moved.prompt.text, /之卦爻位变化：当位\[3→\d爻\]/);
});

test('Round 7 Wave 2: yapai/zhuge/sanshan-shengbei/ssgw 补全项', async () => {
  const yp = await yapai({
    question: '综合怎么看',
    yapai: { spread: 'classic-three', manualTileIds: [1, 2, 25, 3, 4, 26, 5, 6, 7] },
  }, '2026-06-15T04:00:00Z');
  assert.match(yp.prompt.text, /全局点面频次\(1–6点\)/);
  assert.match(yp.prompt.text, /副内特征（配对\/杠\/合十）/);

  const zgText = await calculateZhuge({ question: '问前程', zhuge: { method: 'text', text: '天地人' } }, '2026-06-15T04:00:00Z');
  assert.match(zgText.prompt.text, /三字康熙总笔与尾数五行流转：/);
  assert.match(zgText.prompt.text, /对应《.+》之《.+》/);

  const zgCoins = await calculateZhuge({ question: '问吉凶', zhuge: { method: 'coins', pattern: '阳阴阳阴阳' } }, '2026-06-15T04:00:00Z');
  assert.match(zgCoins.prompt.text, /阴阳跳变4次/);

  const ss = await calculateSanshanShengbei({
    question: '问后续',
    sanshanShengbei: { method: 'manual', casts: ['laugh', 'sacred', 'yin', 'sacred'], recasts: [{ slot: 0, throws: ['sacred'] }] },
  }, '2026-06-15T04:00:00Z');
  assert.match(ss.prompt.text, /共掷5筶，终局易象1席/);

  const ssgwFocus = buildSsgwTopicFocus(
    { number: 1, title: '上上', poem: '签诗内容', details: { 事业: '顺遂', 财运: '渐丰', 吉凶: '上上' }, ganzhi: { year: '丙午', month: '甲午', day: '甲子', hour: '庚午' } },
    '问事业和财运如何？',
  );
  assert.match(ssgwFocus, /「事业」顺遂/);
  assert.match(ssgwFocus, /「财运」渐丰/);
});
