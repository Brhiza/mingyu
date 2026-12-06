import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { analyzeElementalDignities, MAJOR_ARCANA_ELEMENTS, NUMEROLOGY_CLUSTER_TABLE } from '../../src/systems/tarot';

const input = { question: '问题', currentTime: '2025-01-01T00:00:00Z', tarot: { spread: 'three', manualCards: [{ id: 1, reversed: false }, { id: 2, reversed: true }, { id: 3, reversed: false }] } };

test('复用塔罗盘面时核对牌号、名称、牌位、正逆位及牌面资料', async () => {
  const saved = await calculate('tarot', input);
  for (const mutate of [
    (result) => { result.data.spreadName = '伪造'; },
    (result) => { result.data.cards[0].id = result.data.cards[1].id; },
    (result) => { result.data.cards[0].name = '伪造'; },
    (result) => { result.data.cards[0].position = '未来'; },
    (result) => { result.data.cards[0].reversed = '正位'; },
    (result) => { result.data.cards[0].keywords = ['伪造']; },
    (result) => { result.data.cards[0].element = '伪造'; },
  ]) {
    const changed = structuredClone(saved);
    mutate(changed);
    await assert.rejects(() => reprompt({ method: 'tarot', result: changed, question: '新问题' }));
  }
  const changed = structuredClone(saved);
  changed.data.evidenceAnalysis.adjacent = [{ first: '伪造' }];
  const prompt = await reprompt({ method: 'tarot', result: changed, question: '新问题' });
  assert.match(prompt.prompt.text, /新问题/);
  assert.doesNotMatch(prompt.prompt.text, /伪造/);
});

test('修改返回牌面不会污染后续请求的牌面资料', async () => {
  const first = await calculate('tarot', input);
  first.data.cards[0].keywords[0] = '被修改';
  const second = await calculate('tarot', input);
  assert.notEqual(second.data.cards[0].keywords[0], '被修改');
  assert.doesNotMatch(second.prompt.text, /被修改/);
});

const draw = (ids: number[], spread: 'single' | 'three' | 'decision' = 'three') => calculate('tarot', {
  ...input,
  tarot: { spread, manualCards: ids.map((id) => ({ id, reversed: false })) },
});

test('二十二张大阿卡纳均按黄金黎明映射四元素并保留两种牌序', async () => {
  const elements = ['Air', 'Air', 'Water', 'Earth', 'Fire', 'Earth', 'Air', 'Water', 'Fire', 'Earth', 'Fire',
    'Air', 'Water', 'Water', 'Fire', 'Earth', 'Fire', 'Air', 'Water', 'Fire', 'Fire', 'Earth'];
  const zh = { Air: '风', Water: '水', Fire: '火', Earth: '土' };
  assert.deepEqual(MAJOR_ARCANA_ELEMENTS.map(({ element }) => element), elements);
  for (const [rwsNumber, card] of MAJOR_ARCANA_ELEMENTS.entries()) {
    assert.equal(card.id, rwsNumber + 1);
    assert.equal(card.rwsNumber, rwsNumber);
    assert.equal(card.gdNumber, rwsNumber);
    assert.equal(card.marseilleNumber, rwsNumber === 8 ? 11 : rwsNumber === 11 ? 8 : rwsNumber);
    const result = await draw([card.id], 'single');
    assert.equal(result.data.cards[0].name, card.nameZh);
    const [dignity] = result.data.evidenceAnalysis.elementalDignities;
    assert.equal(dignity.element, zh[card.element]);
    assert.equal(dignity.tier, 'neutral');
    assert.deepEqual(dignity.neighbors, []);
  }
});

test('元素尊贵覆盖五档，三联互克归中和，逆位策略只折算逆位邻牌', async () => {
  const ratings = async (ids: number[]) => (await draw(ids)).data.evidenceAnalysis.elementalDignities.map(({ tier }) => tier);
  assert.deepEqual(await ratings([5, 20, 21]), ['very_strong', 'very_strong', 'very_strong']);
  assert.deepEqual(await ratings([5, 1, 4]), ['strengthened', 'neutral', 'weakened']);
  assert.deepEqual(await ratings([3, 5, 8]), ['weakened', 'ill_dignified', 'weakened']);
  assert.equal((await ratings([5, 20, 3]))[1], 'neutral');
  assert.equal((await ratings([1, 5, 3]))[1], 'neutral');
  assert.equal((await ratings([5, 6, 3]))[1], 'neutral');

  const { data } = await draw([3, 5, 8]);
  const cards = data.cards.map((card, i) => ({ ...card, reversed: i < 2 }));
  const [, defaultCenter] = analyzeElementalDignities(cards);
  const [, attenuatedCenter] = analyzeElementalDignities(cards, 'attenuate');
  assert.deepEqual(defaultCenter.neighbors.map(({ weight }) => weight), [-2, -2]);
  assert.deepEqual(attenuatedCenter.neighbors.map(({ weight }) => weight), [-1, -2]);
  assert.equal(attenuatedCenter.reversedHostility, true);
});

test('同数与宫廷同阶覆盖四十二条规则，旧盘重建中文群聚提示', async () => {
  const ranks = [...Array.from({ length: 10 }, (_, i) => String(i + 1)), 'Page', 'Knight', 'Queen', 'King'];
  assert.equal(NUMEROLOGY_CLUSTER_TABLE.length, 42);
  for (const rank of ranks) {
    assert.deepEqual(NUMEROLOGY_CLUSTER_TABLE.filter(({ rankKey }) => rankKey === rank).map(({ count }) => count), [2, 3, 4]);
  }
  const result = await draw([23, 37, 33, 47, 61, 1], 'decision');
  const clusters = result.data.evidenceAnalysis.numerologyClusters;
  assert.deepEqual(clusters.map(({ kind, rankLabel, count, members }) =>
    [kind, rankLabel, count, members.map(({ id }) => id)]), [
    ['同数', '王牌', 2, [23, 37]], ['同阶', '侍从', 3, [33, 47, 61]],
  ]);
  const saved = structuredClone(result);
  delete saved.data.evidenceAnalysis;
  const request = {
    method: 'tarot', result: saved, question: '新问题',
    prompt: { schools: ['rws', 'yuansu', 'narrative', 'marseille'], includeClassics: true },
  };
  const rebuilt = await reprompt(request);
  assert.match(rebuilt.prompt.text, /同数·2张王牌/);
  assert.match(rebuilt.prompt.text, /同阶·3张侍从/);
  assert.match(rebuilt.prompt.text, /选择A/);
  assert.match(rebuilt.prompt.text, /RWS 图像法/);
  assert.doesNotMatch(rebuilt.prompt.text, /very_strong|strengthened|weakened|ill_dignified/);
  const compact = await reprompt(request, { promptProfile: 'user' });
  assert.match(compact.prompt.text, /元素尊贵与牌阶群聚/);
  assert.match(compact.prompt.text, /同数·2张王牌/);
});

test('塔罗追问对照抽牌时刻与保存时刻，提示离线校验范围', async () => {
  const result = await calculate('tarot', input);
  const prompt = await reprompt({ method: 'tarot', result, question: '追问', currentTime: '2026-01-01T00:00:00Z' });
  assert.match(prompt.prompt.text, /保存时间之间的结构一致性/);
  assert.match(prompt.prompt.text, /抽牌记录时刻：2025-01-01T00:00:00.000Z/);
  for (const timestamp of [result.data.timestamp + 1, 'invalid', null]) {
    const saved = JSON.parse(JSON.stringify(result));
    saved.data.timestamp = timestamp;
    await assert.rejects(() => reprompt({ method: 'tarot', result: saved, question: '追问' }), /时间戳/);
  }
});
