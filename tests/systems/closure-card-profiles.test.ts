import assert from 'node:assert/strict';
import test from 'node:test';
import {calculate,reprompt} from '../../src/core';
import {packRepromptToken} from '../../src/core/compact';
import {TAROT_SPREAD_LIST as tarot} from '../../src/systems/tarot-spreads-meta';
import {LENORMAND_SPREAD_LIST as lenormand} from '../../src/systems/lenormand-spreads-meta';
import {RUNE_SPREADS as runes, ELDER_FUTHARK_RUNES as symbols} from '../../src/systems/runes-meta';
import {ZIWEI_CARD_SPREADS as ziweiCards, ZIWEI_CARDS as stars} from '../../src/systems/ziwei-cards-meta';
import {YAPAI_SPREADS as yapai, YAPAI_TILES} from '../../src/systems/yapai-meta';
import {schoolGroups} from '../../src/prompt/schools/index';

const now = { currentTime: '2026-06-15T04:00:00Z', question: '旧题校核' };

async function checkCopies(method: keyof typeof names, input: unknown) {
  const result = await calculate(method, { ...now, [names[method]]: input });
  const schools = schoolGroups(method)[0].options.map(o => o.id).reverse();
  const requested = { currentTime: now.currentTime, question: '新题核查合作', prompt: { schools } };
  const full = await reprompt({ method, result: JSON.parse(JSON.stringify(result)), ...requested });
  const compact = await reprompt({ repromptToken: await packRepromptToken(result), ...requested });
  assert.equal(full.prompt.text, compact.prompt.text);
  assert.ok(full.prompt.text.includes(requested.question));
  assert.ok(!full.prompt.text.includes(now.question));
  for (const school of schoolGroups(method)[0].options) assert.ok(full.prompt.text.includes(school.focus));
  return { data: result.data, texts: [result.prompt.text, full.prompt.text] };
}
const names = { tarot: 'tarot', lenormand: 'lenormand', runes: 'runes', 'ziwei-cards': 'ziweiCards', yapai: 'yapai' };

test('塔罗各牌阵轮换完整 78 张，位置和正逆逐张落实到原提示及两种追问', async () => {
  let next = 0;
  for (const { id: spread, cardCount, positions } of tarot) {
    const manualCards = Array.from({ length: cardCount }, (_, i) => ({ id: next++ % 78 + 1, reversed: i % 2 === 0 }));
    const { data, texts } = await checkCopies('tarot', { spread, manualCards });
    assert.deepEqual(data.cards.map(({ id, reversed }) => ({ id, reversed })), manualCards);
    data.cards.forEach((c, i) => {
      assert.equal(c.position, positions[i]);
      const label = `${positions[i]}：${c.name}（${manualCards[i].reversed ? '逆' : '正'}位）`;
      for (const text of texts) assert.ok(text.includes(label), label);
    });
  }
  assert.ok(next >= 78);
});

test('雷诺曼全牌阵轮换 36 张，大桌按落宫与两套行列核手工牌序', async () => {
  let next = 0;
  for (const { id: spread, cardCount, positions } of lenormand) {
    for (const layout of spread === 'grandTableau' ? ['9x4', '8x4+4'] : [undefined]) {
      const manualCardIds = Array.from({ length: cardCount }, () => 1 + (next++ * 5) % 36);
      const { data, texts } = await checkCopies('lenormand', { spread, manualCardIds, grandTableauLayout: layout });
      assert.deepEqual(data.cards.map(c => c.id), manualCardIds);
      data.cards.forEach((c, i) => {
        assert.equal(c.position, positions[i]);
        for (const text of texts) assert.ok(text.includes(`${positions[i]}：${c.name}（#${manualCardIds[i]}）`));
        if (layout) {
          const n = layout === '9x4' ? 9 : 8;
          assert.equal(c.row, Math.floor(i / n) + 1);
          assert.equal(c.column, i % n + 1 + (n === 8 && i >= 32 ? 2 : 0));
          assert.equal(c.house, data.cards.find(p => p.id === i + 1).name);
          for (const text of texts) assert.ok(text.includes(`落第${i + 1}宫（${c.house}宫）；第${c.row}排第${c.column}列`));
        }
      });
    }
  }
});

function modes(spread: string) {
  return spread === 'three' ? ['time', 'situation'] as const : [undefined];
}
test('卢恩各阵位与方向，关闭逆位后不追加现代默克位及逆位占比', async () => {
  let next = 0;
  for (const [spread, def] of Object.entries(runes)) {
    for (const threeMode of modes(spread)) {
      for (const mode of [{ allowReversed: true }, { allowReversed: false }, { orientationMode: 'historical-upright' }]) {
        const entries = Array.from({ length: def.count }, () => symbols[next++ % symbols.length]);
        const manualRunes = entries.map(s => ({ id: s.id, reversed: !!mode.allowReversed && s.reversible }));
        const { data, texts } = await checkCopies('runes', { spread, threeMode, manualRunes, ...mode });
        const slots = def.slots(threeMode);
        assert.equal(data.drawn.length, entries.length);
        data.drawn.forEach((d, i) => {
          assert.equal(d.rune.id, entries[i].id);
          assert.equal(d.positionName, slots[i].name);
          assert.equal(d.reversed, manualRunes[i].reversed);
          assert.equal(d.activeMeaning, manualRunes[i].reversed ? entries[i].reversedMeaning : entries[i].uprightMeaning);
          for (const text of texts) {
            assert.ok(text.includes(`[${i + 1}] ${slots[i].name}（${slots[i].role}）`));
            assert.ok(text.includes(`${entries[i].symbol} ${entries[i].nameOldNorse}`));
            if (!mode.allowReversed) assert.doesNotMatch(text, /默克位|逆位 0\/|古诺尔斯原义|五行象/u);
          }
        });
      }
    }
  }
});

test('紫微牌 28 星按不同三牌视角和全阵位轮流手选', async () => {
  let next = 0;
  for (const [spread, def] of Object.entries(ziweiCards)) {
    for (const threeMode of modes(spread)) {
      for (const enableSihua of [false, true]) {
        const manualCardIds = Array.from({ length: def.count }, () => stars[next++ % stars.length].id);
        const { data, texts } = await checkCopies('ziwei-cards', { spread, threeMode, manualCardIds, enableSihua });
        const slots = def.slots(threeMode);
        assert.deepEqual(data.drawn.map(d => d.card.id), manualCardIds);
        data.drawn.forEach((d, i) => {
          assert.equal(d.positionName, slots[i].name);
          if (!enableSihua) assert.ok(!d.siHua);
          for (const text of texts) assert.ok(text.includes(`${slots[i].name}（${slots[i].role}）：${d.card.nameZh}`));
        });
      }
    }
  }
  assert.ok(next >= 28);
});

test('牙牌单副和三轮分别核实体顺序、总点和红黑点', async () => {
  for (const [spread, def] of Object.entries(yapai)) {
    const manualTileIds = Array.from({ length: def.count }, (_, i) => 1 + (i * 7 + Math.floor(i / 32)) % 32);
    const { data, texts } = await checkCopies('yapai', { spread, manualTileIds });
    assert.deepEqual(data.tiles.map(t => t.id), manualTileIds);
    const tiles = manualTileIds.map(id => YAPAI_TILES.find(t => t.id === id)!);
    const pips = tiles.flatMap(t => [t.topPip, t.bottomPip]);
    const red = pips.reduce((n, p) => n + (p === 1 || p === 4 ? p : 0), 0) + 6 * tiles.filter(t => t.totalPips === 12).length;
    const sum = pips.reduce((n, p) => n + p, 0);
    assert.deepEqual([data.redPips, data.blackPips, data.totalPips], [red, sum - red, sum]);
    const labels = tiles.map(t => `${t.nameZh} #${t.id}`);
    for (const text of texts) {
      if (spread === 'classical-full') {
        assert.deepEqual(text.split('\n').filter(line => line.startsWith('牌序：')),
          [0, 32, 64].map(i => '牌序：' + labels.slice(i, i + 32).join('、')));
      } else for (const label of labels) assert.ok(text.includes(`- ${label}（`));
    }
  }
});
