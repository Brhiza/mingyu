import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import type { TarotSpreadId } from '../../src/systems/tarot-spreads-meta';

const currentTime = '2026-06-15T04:00:00Z';
const question = '工作继续留任还是跳槽？';

async function tarot(spread: TarotSpreadId, ids: number[], reversed: number[] = []) {
  const manualCards = ids.map((id) => ({ id, reversed: reversed.includes(id) }));
  const prompt = { schools: ['narrative'] };
  const result = await calculate('tarot', { currentTime, question, prompt, tarot: { spread, manualCards } });
  const replay = await reprompt({ method: 'tarot', result, question, currentTime, prompt });
  assert.ok(result.prompt.text === replay.prompt.text);
  return result;
}

test('三张比较题取实际阵名，火火土一助一中性不能虚构逆位', async () => {
  for (const [spread, name] of [['three', '时间流牌阵'], ['mindBodySpirit', '身心灵牌阵'], ['holyTriangle', '圣三角牌阵']] as const) {
    const result = await tarot(spread, [5, 9, 4]);
    assert.deepEqual(result.data.evidenceAnalysis!.elementalDignities[1]!.neighbors.map((n) => n.baseWeight), [2, 0]);
    assert.ok(result.prompt.text.includes('当前抽用 3 张' + name));
    assert.match(result.prompt.text, /力量：火，增力（2个邻位中1个助益）/);
    assert.doesNotMatch(result.prompt.text, /邻牌逆位|双侧元素相济/);
    if (spread !== 'holyTriangle') assert.doesNotMatch(result.prompt.text, /圣三角/);
  }
  const both = await tarot('three', [13, 6, 19], [13, 19]);
  assert.match(both.prompt.text, /双侧元素相济，其中2个助益邻牌逆位/);
});

test('关系、四元素、二选一的同组递进和叙事只沿实际边，独立建议不参与', async () => {
  const relation = await tarot('relationship', [23, 26, 24, 27, 25, 28]);
  assert.match(relation.prompt.text, /顺连推进：你的状态·权杖王牌\(正\) → 你的需求·权杖二/);
  assert.match(relation.prompt.text, /对方的状态\[权杖四\] → 对方的需求\[权杖五\]/);
  assert.doesNotMatch(relation.prompt.text, /首尾演变|你的状态\[权杖王牌\] → 对方的状态/);
  const star = await tarot('fourElements', [23, 26, 24, 27, 28]);
  assert.match(star.prompt.text, /顺连推进：核心主题·权杖王牌\(正\) → 水元素·情感·权杖二/);
  assert.doesNotMatch(star.prompt.text, /牌阵走向：首尾|顺连推进：风元素/);
  const decision = await tarot('decision', [23, 24, 25, 26, 27, 28], [23, 25, 27]);
  assert.match(decision.prompt.text, /逆位 3\/6/);
  assert.match(decision.prompt.text, /顺连破阻：现状·权杖王牌\(逆\) → 选择A·权杖二/);
  assert.doesNotMatch(decision.prompt.text, /逆位过半|顺连破阻：选择[AB]结果/);
});

test('卢恩两个仅正位入口均不推断阻力，混合元素未命中交互不误判单一', async () => {
  const manualRunes = ['uruz', 'ansuz', 'mannaz'].map((id) => ({ id, reversed: false }));
  for (const mode of [{ orientationMode: 'historical-upright' }, { allowReversed: false }]) {
    const result = await calculate('runes', {
      currentTime, question, prompt: { schools: ['aettir'] }, runes: { spread: 'three', manualRunes, ...mode },
    });
    assert.match(result.prompt.text, /元素并见土、风，未命中预设交互/);
    assert.match(result.prompt.text, /本次未启用逆位/);
    assert.doesNotMatch(result.prompt.text, /阻力偏轻|无逆位阻滞|气场偏单一/);
    if (mode.allowReversed === false) assert.doesNotMatch(result.prompt.text, /历史抛撒/);
    else assert.match(result.prompt.text, /历史抛撒/);
  }
});

test('卢恩 2/2/1 无过半，五符流向保留深层根源，三个对称符均附提醒', async () => {
  const manualRunes = ['fehu', 'gebo', 'isa', 'sowilo', 'tiwaz'].map((id) => ({ id, reversed: false }));
  const result = await calculate('runes', { currentTime, question, runes: { spread: 'five', manualRunes } });
  assert.match(result.prompt.text, /弗雷 2 \/ 海姆达尔 2 \/ 提尔 1/);
  assert.match(result.prompt.text, /无单一埃特过半/);
  assert.match(result.prompt.text, /五符流向：深层根源·ᛁIsa/);
  assert.match(result.prompt.text, /对称不可逆默克位警戒：Gebo.*Isa.*Sowilo/);
  assert.doesNotMatch(result.prompt.text, /齐备均衡|埃特重心偏/);
});

test('牙牌同名文牌的两枚实体编号及先后次序在复盘中保留', async () => {
  const result = await calculate('yapai', { currentTime, question, yapai: { spread: 'pair', manualTileIds: [2, 1] } });
  assert.deepEqual(result.data.tiles.map((tile) => tile.id), [2, 1]);
  for (const promptProfile of ['standard', 'user', 'agent', 'ultra-compact', 'audit'] as const) {
    const replay = await reprompt({ method: 'yapai', result, question, currentTime }, { promptProfile });
    assert.match(replay.prompt.text, /总24点（红12\/黑12）/);
    // 极简档按已公布的压缩规则省去每枚点面，但仍须保留编号和顺序。
    const detail = promptProfile === 'ultra-compact' ? '' : '（文·上6下6·红6黑6）';
    const order = replay.prompt.text.split('\n').filter(line => line.startsWith('- 天牌 #')).map(line => line.split('：')[0]);
    assert.deepEqual(order, [`- 天牌 #2${detail}`, `- 天牌 #1${detail}`]);
  }
});
