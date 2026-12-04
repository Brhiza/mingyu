import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDayangThreeChanges } from '../../src/app/components/divination/ManualCastStudio';
import {
  createShuffledLenormandDeck,
  createShuffledRunesDeck,
  createShuffledTarotDeck,
  drawNext,
} from '../../src/interactive';
import { NON_REVERSIBLE_RUNE_IDS } from '../../src/systems/runes';
import { CUSTOM_ORACLE_CARDS } from '../../src/systems/custom-oracle';

describe('大衍揲蓍真实三变数学推演', () => {
  it('遍历 49 策所有合法分割点 [6, 43] 均准确经历 3 变且余数严格合法', () => {
    for (let split = 6; split <= 43; split++) {
      const res = computeDayangThreeChanges(split);
      assert.equal(res.changes.length, 3, `split=${split} 应为 3 变`);
      assert.ok([6, 7, 8, 9].includes(res.value), `split=${split} 结果应为 6/7/8/9，实际 ${res.value}`);

      const [c1, c2, c3] = res.changes;
      assert.equal(c1!.before, 49);
      assert.equal(c1!.left, split);
      assert.equal(c1!.right, 49 - split);
      assert.ok(c1!.removed === 5 || c1!.removed === 9, `第一变归奇应为 5 或 9，实际 ${c1!.removed}`);
      assert.ok(c1!.after === 44 || c1!.after === 40, `第一变余策应为 44 或 40，实际 ${c1!.after}`);

      assert.equal(c2!.before, c1!.after);
      assert.ok(c2!.removed === 4 || c2!.removed === 8, `第二变归奇应为 4 或 8，实际 ${c2!.removed}`);
      assert.equal(c2!.after, c2!.before - c2!.removed);

      assert.equal(c3!.before, c2!.after);
      assert.ok(c3!.removed === 4 || c3!.removed === 8, `第三变归奇应为 4 或 8，实际 ${c3!.removed}`);
      assert.equal(c3!.after, c3!.before - c3!.removed);
      assert.ok([24, 28, 32, 36].includes(c3!.after), `三变终余策应为 24/28/32/36，实际 ${c3!.after}`);
      assert.equal(c3!.after / 4, res.value);
    }
  });
});

describe('牌占真实牌库张数与洗牌点选一一对应', () => {
  it('塔罗全牌 78 张、大阿卡纳 22 张、雷诺曼 36 张、时月神谕 60 张', async () => {
    const tarotFull = await createShuffledTarotDeck({ majorOnly: false });
    const tarotMajor = await createShuffledTarotDeck({ majorOnly: true });
    const lenormandDeck = await createShuffledLenormandDeck();

    assert.equal(tarotFull.length, 78);
    assert.equal(tarotMajor.length, 22);
    assert.equal(lenormandDeck.length, 36);
    assert.equal(CUSTOM_ORACLE_CARDS.length, 60);
  });

  it('drawNext 使用 preShuffledDeck 与 pickIndex 时可按指定槽位精准抽牌且不重复', async () => {
    const tarotDeck = await createShuffledTarotDeck({ majorOnly: false, reversalMode: 'balanced' });
    const targetA = tarotDeck[40]!;
    const targetB = tarotDeck[77]!;

    const draw1 = await drawNext('tarot', 'three', [], undefined, {
      preShuffledDeck: tarotDeck,
      pickIndex: 40,
    });
    assert.equal(draw1.card.id, targetA.id);
    assert.equal(draw1.card.name, targetA.name);
    assert.equal(draw1.card.reversed, targetA.reversed);

    const draw2 = await drawNext('tarot', 'three', [draw1.card], undefined, {
      preShuffledDeck: tarotDeck,
      pickIndex: 77,
    });
    assert.equal(draw2.card.id, targetB.id);
    assert.notEqual(draw2.card.id, draw1.card.id);

    // 若重复传入已抽过的下标，自动回退到未抽过的有效牌
    const draw3 = await drawNext('tarot', 'three', [draw1.card, draw2.card], undefined, {
      preShuffledDeck: tarotDeck,
      pickIndex: 40,
    });
    assert.notEqual(draw3.card.id, draw1.card.id);
    assert.notEqual(draw3.card.id, draw2.card.id);

    const lenormandDeck = await createShuffledLenormandDeck();
    const lenTarget = lenormandDeck[35]!;
    const lenDraw = await drawNext('lenormand', 'three', [], undefined, {
      preShuffledDeck: lenormandDeck,
      pickIndex: 35,
    });
    assert.equal(lenDraw.card.id, lenTarget.id);
    assert.equal(lenDraw.card.name, lenTarget.name);
    assert.equal(lenDraw.card.reversed, undefined);
  });

  it('createShuffledRunesDeck 含 24 枚符文、对称符绝不逆位，drawNext 支持按槽位精准抽符', async () => {
    const deck = await createShuffledRunesDeck({ allowReversed: true }, () => 0.1);
    assert.equal(deck.length, 24);
    assert.equal(new Set(deck.map((r) => r.runeId)).size, 24);
    for (const item of deck) {
      if (NON_REVERSIBLE_RUNE_IDS.has(item.runeId)) {
        assert.equal(item.reversed, false, `${item.runeId} 为对称不可逆符文`);
      } else {
        assert.equal(item.reversed, true);
      }
    }

    const picked0 = deck[5]!;
    const picked1 = deck[23]!;
    const d1 = await drawNext('runes', 'three', [], undefined, {
      threeMode: 'situation',
      allowReversed: true,
      preShuffledDeck: deck,
      pickIndex: 5,
    });
    assert.equal(d1.card.id, picked0.id);
    assert.equal(d1.card.runeId, picked0.runeId);
    assert.equal(d1.card.position, '现状');

    const d2 = await drawNext('runes', 'three', [d1.card], undefined, {
      threeMode: 'situation',
      allowReversed: true,
      preShuffledDeck: deck,
      pickIndex: 23,
    });
    assert.equal(d2.card.id, picked1.id);
    assert.equal(d2.card.position, '阻碍/课题');
    assert.notEqual(d2.card.id, d1.card.id);
  });
});
