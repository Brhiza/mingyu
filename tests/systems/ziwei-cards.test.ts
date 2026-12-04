import assert from 'node:assert/strict';
import test from 'node:test';
import type { z } from 'zod';
import { ziweiCardsInput } from '../../src/schemas/divination';
import {
  promptForSavedZiweiCards,
  ziweiCards,
  ZIWEI_CARD_SPREADS,
  ZIWEI_CARDS,
  type ZiweiCardsData,
} from '../../src/systems/ziwei-cards';

type Input = z.input<typeof ziweiCardsInput>;
type Settings = NonNullable<Input['ziweiCards']>;
const NOW = '2023-12-31T16:00:00Z';
const LATER = '2024-01-10T18:00:00Z';
const question = '接下来怎样推进？';

function draw(settings: Settings = {}, opts: Omit<Input, 'question' | 'ziweiCards'> = {}, now = NOW) {
  return ziweiCards(ziweiCardsInput.parse({ question, ziweiCards: settings, ...opts }), now, () => 0);
}

test('28 张星牌的编号、ID、星名及星群完整', () => {
  assert.deepEqual(ZIWEI_CARDS.map(({ number }) => number), Array.from({ length: 28 }, (_, i) => i + 1));
  assert.equal(new Set(ZIWEI_CARDS.map(({ id }) => id)).size, 28);
  assert.deepEqual(ZIWEI_CARDS.map(({ nameZh }) => nameZh), [
    '紫微', '天机', '太阳', '武曲', '天同', '廉贞', '天府', '太阴', '贪狼', '巨门', '天相', '天梁', '七杀', '破军',
    '左辅', '右弼', '文昌', '文曲', '天魁', '天钺', '禄存', '天马', '擎羊', '陀罗', '火星', '铃星', '地空', '地劫',
  ]);
  assert.deepEqual(ZIWEI_CARDS.map(({ group }) => group), [
    ...Array(14).fill('major'), ...Array(8).fill('auspicious'), ...Array(6).fill('malefic'),
  ]);
  for (const card of ZIWEI_CARDS) {
    assert.match(card.element, /^[木火土金水]$/);
    assert.ok(card.sectZh && card.groupZh && card.keywords.length && card.uprightMeaning && card.cautionMeaning);
  }
});

test('五种牌阵的牌数、牌位与三才模式', async () => {
  const slots = {
    single: ['核心'],
    three: ['起因', '现状', '趋势'],
    five: ['阵眼', '根基', '助力', '阻力', '趋势'],
    relationship: ['我方', '对方', '联系', '张力', '建议'],
    decision: ['决策核心', '甲案机会', '甲案代价', '乙案机会', '乙案代价'],
  } as const;
  for (const spread of Object.keys(slots) as Array<keyof typeof slots>) {
    const { data } = await draw({ spread });
    assert.equal(data.spreadNameZh, ZIWEI_CARD_SPREADS[spread].nameZh);
    assert.equal(data.drawn.length, ZIWEI_CARD_SPREADS[spread].count);
    assert.deepEqual(data.drawn.map(({ positionName }) => positionName), slots[spread]);
    assert.deepEqual(data.drawn.map(({ positionIndex }) => positionIndex), slots[spread].map((_, i) => i + 1));
    assert.ok(data.drawn.every(({ positionRole }) => positionRole.length > 0));
    assert.equal(data.threeMode, spread === 'three' ? 'time' : undefined);
    assert.equal(Object.hasOwn(data, 'threeMode'), spread === 'three');
  }
  const { data } = await draw({ threeMode: 'situation' });
  assert.equal(data.spread, 'three');
  assert.equal(data.threeMode, 'situation');
  assert.deepEqual(data.drawn.map(({ positionName }) => positionName), ['处境', '阻力', '建议']);
});

test('随机抽取遵守牌组范围、无重复并支持可复现随机源', async () => {
  const source = () => 0.99;
  for (const deckScope of ['full', 'major'] as const) {
    const input = { question, ziweiCards: { spread: 'five' as const, deckScope } };
    const { data } = await ziweiCards(input, NOW, source);
    assert.deepEqual(data, (await ziweiCards(input, NOW, source)).data);
    assert.equal(data.deckScope, deckScope);
    assert.equal(data.snapshot.selectionMode, 'random');
    assert.equal(new Set(data.drawn.map(({ card }) => card.id)).size, 5);
    assert.equal(data.drawn[0].card.number, deckScope === 'full' ? 28 : 14);
    if (deckScope === 'major') assert.deepEqual(data.groupCounts, { major: 5, auspicious: 0, malefic: 0 });
    assert.deepEqual(await promptForSavedZiweiCards(data, question, undefined, NOW), (await ziweiCards(input, NOW, source)).prompt);
  }
});

test('手工牌按顺序保存并统计五行与星群', async () => {
  const ids = ['tianji', 'lingxing', 'lucun', 'wenchang', 'taiyin'];
  const { data } = await draw({ spread: 'five', manualCardIds: ids, selectionMode: 'interactive' });
  assert.equal(data.deckScope, 'full');
  assert.deepEqual(data.drawn.map(({ card }) => card.id), ids);
  assert.deepEqual(data.elementCounts, { 木: 1, 火: 1, 土: 1, 金: 1, 水: 1 });
  assert.deepEqual(data.groupCounts, { major: 2, auspicious: 2, malefic: 1 });
  assert.equal(data.snapshot.selectionMode, 'interactive');
});

test('拒绝数量不匹配、重复、未知及超出牌组范围的牌', async () => {
  await assert.rejects(draw({ manualCardIds: ['ziwei', ' ziwei ', 'tianji'] }), /不可重复/);
  await assert.rejects(draw({ manualCardIds: ['ziwei', 'tianji', 'unknown'] }), /无效的紫微牌 ID/);
  await assert.rejects(draw({ manualCardIds: ['ziwei'] }), /需要按牌位提供 3 张/);
  await assert.rejects(draw({ deckScope: 'major', manualCardIds: ['ziwei', 'tianji', 'zuofu'] }), /主星牌组不可录入.*左辅/);
  await assert.rejects(draw({ deckScope: 'major', manualCardIds: ['ziwei', 'tianji', 'huoxing'] }), /主星牌组不可录入.*火星/);
});

test('输入 schema 拒绝不适用的模式、无偏移的时刻及非法天干', () => {
  const badSettings: Settings[] = [
    { spread: 'single', threeMode: 'situation' },
    { enableSihua: false, siHuaStem: '甲' },
    { selectionMode: 'interactive' },
    { siHuaStem: '子' as Settings['siHuaStem'] },
    { manualCardIds: [] },
  ];
  for (const ziweiCards of badSettings) assert.equal(ziweiCardsInput.safeParse({ question, ziweiCards }).success, false);
  assert.equal(ziweiCardsInput.safeParse({ question, divinationTime: '2024-01-01T00:00:00' }).success, false);
  assert.equal(ziweiCardsInput.safeParse({ question, divinationTime: '2024-01-01T00:00:00+08:00' }).success, true);
  assert.equal(ziweiCardsInput.safeParse({ question: '   ' }).success, false);
  assert.equal(ziweiCardsInput.safeParse({ question, prompt: { schools: ['xingqing', 'xingqing'] } }).success, false);
});

test('手动甲干同时覆盖四化，未命中为空', async () => {
  const { data, summary, prompt } = await draw({
    spread: 'five',
    siHuaStem: '甲',
    manualCardIds: ['lianzhen', 'pojun', 'wuqu', 'taiyang', 'ziwei'],
  }, { prompt: { schools: ['xingqing', 'sihua-geju'] } });
  assert.equal(data.enableSihua, true);
  assert.equal(data.siHuaStem, '甲');
  assert.equal(data.siHuaStemSource, 'manual');
  assert.deepEqual(data.drawn.map(({ siHua }) => siHua), ['化禄', '化权', '化科', '化忌', null]);
  assert.match(summary.lines[0], /廉贞 · 化禄/);
  assert.match(prompt.text, /星情主辅制化派/);
  assert.match(prompt.text, /四化引动与格局派/);

  const auxiliaryStars = await draw({ siHuaStem: '丙', manualCardIds: ['tiantong', 'wenchang', 'wenqu'] });
  assert.deepEqual(auxiliaryStars.data.drawn.map(({ siHua }) => siHua), ['化禄', '化科', null]);
});

test('默认按北京时间公历日取干，23 时仍属当日，午夜换日', async () => {
  const settings: Settings = { manualCardIds: ['pojun', 'lianzhen', 'taiyang'] };
  const before = await draw(settings, { divinationTime: '2023-12-31T10:59:59-05:00' }, LATER);
  const after = await draw(settings);
  const equivalent = await draw(settings, { divinationTime: '2024-01-01T00:00:00+08:00' }, LATER);
  assert.equal(before.data.siHuaStem, '癸');
  assert.equal(before.data.siHuaStemSource, 'divination-day');
  assert.equal(before.data.timestamp, Date.parse('2023-12-31T15:59:59Z'));
  assert.deepEqual(before.data.drawn.map(({ siHua }) => siHua), ['化禄', null, null]);
  assert.equal(after.data.siHuaStem, '甲');
  assert.equal(after.data.siHuaStemSource, 'divination-day');
  assert.equal(after.data.timestamp, Date.parse(NOW));
  assert.deepEqual(after.data.drawn.map(({ siHua }) => siHua), ['化权', '化禄', '化忌']);
  assert.equal(equivalent.data.timestamp, after.data.timestamp);
  assert.equal(equivalent.data.siHuaStem, after.data.siHuaStem);
  assert.deepEqual(equivalent.data.drawn, after.data.drawn);
});

test('关闭四化移除依赖化禄与化忌的组合，保留禄存和空劫自身的组合', async () => {
  const ids = ['lianzhen', 'taiyang', 'dijie'];
  const { data: enabled } = await draw({ manualCardIds: ids });
  const { data: disabled } = await draw({ manualCardIds: ids, enableSihua: false });
  assert.ok(enabled.combinations.some(({ name }) => name === '化禄逢空劫'));
  assert.ok(enabled.combinations.some(({ name }) => name === '化忌叠煞'));
  assert.equal(disabled.siHuaStem, null);
  assert.equal(disabled.siHuaStemSource, null);
  assert.ok(disabled.drawn.every(({ siHua }) => siHua === null));
  assert.deepEqual(disabled.combinations.map(({ name }) => name), ['空劫耗散']);

  const { data } = await draw({ manualCardIds: ['lucun', 'dikong', 'ziwei'], enableSihua: false });
  assert.deepEqual(data.combinations.map(({ name }) => name), ['空劫耗散', '禄存逢空劫']);
});

const combinationCases: Array<[string, string[], string[], ZiweiCardsData['combinations'][number]['kind']]> = [
  ['杀破狼（全格）', ['pojun', 'qisha', 'tanlang'], ['pojun', 'qisha', 'tanlang'], 'balance'],
  ['杀破狼（半格）', ['pojun', 'ziwei', 'tanlang'], ['pojun', 'tanlang'], 'balance'],
  ['机月同梁', ['tianji', 'taiyin', 'tiantong'], ['tianji', 'taiyin', 'tiantong'], 'balance'],
  ['机月同梁（同梁）', ['tianliang', 'tiantong', 'ziwei'], ['tianliang', 'tiantong'], 'balance'],
  ['紫府同会', ['tianfu', 'ziwei', 'tianji'], ['tianfu', 'ziwei'], 'auspicious'],
  ['日月并明', ['taiyang', 'taiyin', 'ziwei'], ['taiyang', 'taiyin'], 'balance'],
  ['府相朝垣', ['tianfu', 'tianxiang', 'ziwei'], ['tianfu', 'tianxiang'], 'auspicious'],
  ['禄马交驰', ['lucun', 'tianma', 'ziwei'], ['lucun', 'tianma'], 'auspicious'],
  ['左右同辅', ['zuofu', 'youbi', 'ziwei'], ['zuofu', 'youbi'], 'auspicious'],
  ['昌曲文曜', ['wenchang', 'wenqu', 'ziwei'], ['wenchang', 'wenqu'], 'auspicious'],
  ['魁钺贵助', ['tiankui', 'tianyue', 'ziwei'], ['tiankui', 'tianyue'], 'auspicious'],
  ['火贪', ['tanlang', 'huoxing', 'ziwei'], ['tanlang', 'huoxing'], 'balance'],
  ['铃贪', ['tanlang', 'lingxing', 'ziwei'], ['tanlang', 'lingxing'], 'balance'],
  ['羊陀夹压', ['qingyang', 'tuoluo', 'ziwei'], ['qingyang', 'tuoluo'], 'caution'],
  ['双煞交并', ['qingyang', 'huoxing', 'ziwei'], ['qingyang', 'huoxing'], 'caution'],
  ['空劫耗散', ['dijie', 'dikong', 'ziwei'], ['dijie', 'dikong'], 'caution'],
  ['化禄逢空劫', ['dijie', 'ziwei', 'lianzhen'], ['dijie', 'lianzhen'], 'balance'],
  ['化忌叠煞', ['huoxing', 'taiyang', 'tuoluo'], ['huoxing', 'taiyang', 'tuoluo'], 'caution'],
];

for (const [name, manualCardIds, members, kind] of combinationCases) {
  test(`组合识别 · ${name}`, async () => {
    const { data } = await draw({ manualCardIds, siHuaStem: '甲' });
    const combo = data.combinations.find((item) => item.name === name);
    assert.ok(combo?.id && combo.note);
    assert.equal(combo.kind, kind);
    assert.deepEqual(combo.cards, members);
  });
}

test('机月组合不因任意两张星牌而触发，非化忌牌遇煞不触发化忌组合', async () => {
  const { data } = await draw({ manualCardIds: ['tianji', 'taiyin', 'huoxing'], siHuaStem: '甲' });
  assert.deepEqual(data.combinations, []);
  const overlap = await draw({ manualCardIds: ['tanlang', 'lingxing', 'huoxing'] });
  assert.deepEqual(overlap.data.combinations.map(({ name }) => name), ['火贪', '铃贪', '双煞交并']);
});

test('追问拒绝牌 ID、牌位、四化、组合、统计与占时的篡改', async () => {
  const { data } = await draw({
    spread: 'five', siHuaStem: '甲', manualCardIds: ['ziwei', 'tianfu', 'lianzhen', 'taiyang', 'dijie'],
  });
  const changes: Array<[string, (saved: ZiweiCardsData) => void]> = [
    ['无效 ID', (saved) => { saved.drawn[0].card.id = 'unknown'; }],
    ['替换为合法卡', (saved) => { saved.drawn[0].card = structuredClone(ZIWEI_CARDS[1]); }],
    ['调换快照牌序', (saved) => { saved.snapshot.cardIds.reverse(); }],
    ['牌义', (saved) => { saved.drawn[0].card.uprightMeaning = '伪造释义'; }],
    ['牌位序号', (saved) => { saved.drawn[0].positionIndex = 2; }],
    ['牌位名称', (saved) => { saved.drawn[0].positionName = '伪造牌位'; }],
    ['牌位职责', (saved) => { saved.drawn[0].positionRole = '伪造职责'; }],
    ['天干', (saved) => { saved.siHuaStem = '辛'; }],
    ['天干来源', (saved) => { saved.siHuaStemSource = 'divination-day'; }],
    ['单牌四化', (saved) => { saved.drawn[2].siHua = '化忌'; }],
    ['组合文本', (saved) => { saved.combinations[0].note = '伪造组合描述'; }],
    ['组合成员', (saved) => { saved.combinations[0].cards.reverse(); }],
    ['删除组合', (saved) => { saved.combinations.pop(); }],
    ['五行', (saved) => { saved.elementCounts.火++; }],
    ['星群', (saved) => { saved.groupCounts.major--; }],
    ['同日另一时刻', (saved) => { saved.timestamp += 1000; }],
    ['跨日时刻', (saved) => { saved.timestamp = Date.parse(LATER); }],
    ['快照占时', (saved) => { saved.snapshot.divinationTime = LATER; }],
    ['选牌方式', (saved) => { saved.snapshot.selectionMode = 'interactive'; }],
  ];
  for (const [label, change] of changes) {
    const saved = structuredClone(data);
    change(saved);
    await assert.rejects(promptForSavedZiweiCards(saved, question, undefined, LATER), /防篡改校验失败/, label);
  }
  for (const invalid of [
    null, [], {},
    { ...data, snapshot: { ...data.snapshot, cardIds: [] } },
    { ...data, snapshot: { ...data.snapshot, selectionMode: ['manual'] } },
  ]) {
    await assert.rejects(promptForSavedZiweiCards(invalid, question, undefined, LATER), /防篡改校验失败/);
  }
});

test('追问在参考时间变化后保留原占时、牌面和四化快照', async () => {
  for (const siHuaStem of [undefined, '甲'] as const) {
    const divinationTime = '2023-12-31T23:59:59+08:00';
    const { data, prompt } = await draw({
      siHuaStem, deckScope: 'major', manualCardIds: ['pojun', 'taiyang', 'lianzhen'],
    }, { divinationTime });
    const saved = JSON.parse(JSON.stringify(data));
    assert.deepEqual(await promptForSavedZiweiCards(saved, question, undefined, NOW), prompt);
    await assert.rejects(
      promptForSavedZiweiCards({ ...saved, deckScope: 'full' }, question, undefined, NOW),
      /防篡改校验失败/,
    );
    const followup = await promptForSavedZiweiCards(saved, '最大的阻力是什么？', { schools: ['xingqing'] }, LATER);
    assert.ok(followup.text.includes(`占时：${divinationTime}`));
    assert.ok(followup.text.includes(`【提示词参考时间】\n${LATER}`));
    assert.match(followup.text, /最大的阻力是什么？/);
    assert.match(followup.text, /星情主辅制化派/);
    assert.match(followup.text, siHuaStem ? /四化天干：甲（手动指定）/ : /四化天干：癸（北京时间占日干）/);
    assert.match(followup.text, siHuaStem ? /破军 · 化权/ : /破军 · 化禄/);
    assert.deepEqual(saved, data);
  }
});

test('组合数量来自注册表，紫微牌记录选牌来源与相邻五行的实际方向', async () => {
  assert.match(ziweiCardsInput.description ?? '', /16 类经典组合/);
  const result = await ziweiCards(ziweiCardsInput.parse({ question, divinationTime: NOW, ziweiCards: {
    spread: 'five', selectionMode: 'random', manualCardIds: ['taiyang', 'tianji', 'ziwei', 'tianfu', 'wuqu'],
  } }), NOW);
  assert.equal(result.data.snapshot.selectionMode, 'random');
  assert.deepEqual(result.data.elementFlow.counts, { 相生: 2, 相克: 1, 比和: 1 });
  assert.deepEqual(result.data.elementFlow.links[0], { from: '根基', to: '阵眼', relation: '相生', elements: ['木', '火'] });
  assert.deepEqual(result.data.elementFlow.mainControls, ['木克土']);
  assert.match(result.prompt.text, /主克：木克土/);
  const saved = structuredClone(result.data);
  saved.elementFlow.counts.相克++;
  await assert.rejects(promptForSavedZiweiCards(saved, question, undefined, LATER), /防篡改校验失败/);
});
