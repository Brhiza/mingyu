import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { YAPAI_TILES } from '../../src/systems/yapai-meta';
import { evaluateYapaiTriplet } from '../../src/systems/yapai';
import { ZIWEI_CARDS } from '../../src/systems/ziwei-cards-meta';
import { ELDER_FUTHARK_RUNES } from '../../src/systems/runes-meta';

const base = { currentTime: '2026-02-03T16:05:00Z', question: '复核' };

test('三牙 4960 种实体组合独立数点，换序不改定型，六面全异优先', () => {
  const tiles = YAPAI_TILES;
  let checked = 0;
  for (let i = 0; i < tiles.length; i++) for (let j = 0; j < i; j++) for (let k = 0; k < j; k++) {
    const [a,b,c] = [tiles[i], tiles[j], tiles[k]];
    const pips = [a,b,c].flatMap(t => [t.topPip,t.bottomPip]);
    const counts = Array.from({ length: 7 }, (_, p) => pips.filter(d => d === p).length);
    const verdict = evaluateYapaiTriplet([a,b,c]);
    assert.deepEqual(verdict.counts, counts);
    assert.equal(verdict.type === 'different', new Set(pips).size === 6);
    assert.deepEqual(evaluateYapaiTriplet([b,c,a]), verdict);
    checked++;
  }
  assert.equal(checked, 4960);
});

test('数字能量全部字母按序号展开，80 种余数核主数，普通和车牌分开复算', async () => {
  for (let i = 0; i < 80; i++) {
    const serial = '9988776655443322110000' + String(i).padStart(4, '0');
    const letter = i % 26 + 1;
    const value = String.fromCharCode(64 + letter) + serial;
    const sum = [...serial].reduce((s,c) => s + Number(c), letter);
    for (const purpose of ['plate','general']) {
      const { data, prompt } = await calculate('number-energy', { ...base, purpose, value });
      assert.equal(data.primaryIndex, (purpose === 'plate' ? sum % 80 : i) || 80);
      assert.equal(data.energySequence, String(letter) + serial);
      assert.equal(data.sumIndex, sum % 80 || 80);
      assert.ok(prompt.text.includes('主数' + data.primaryIndex + '：'));
    }
  }
});

test('78 张牌正逆两面，马赛愚者无号、八与十一互换，四花色十点牌与宫廷分列', async () => {
  for (let id = 1; id <= 78; id++) for (const reversed of [false,true]) {
    const { data, prompt } = await calculate('tarot', {
      ...base, tarot: { spread: 'single', manualCards: [{ id, reversed }] }, prompt: { schools: ['rws', 'marseille'] },
    });
    const rank = (id - 23) % 14 + 1;
    const rws = id <= 22 ? '大牌' + (id - 1) : rank > 10 ? '宫廷' : rank + '点';
    const mars = id === 1 ? '无号' : id === 9 ? '大牌11' : id === 12 ? '大牌8' : rws;
    const card = data.cards[0];
    const face = reversed ? '逆' : '正';
    assert.equal(card.id, id);
    assert.equal(card.reversed, reversed);
    assert.ok(prompt.text.includes('韦特实抽牌号与方向：' + card.name + '·' + rws + face));
    assert.ok(prompt.text.includes('按牌名映射马赛序：' + card.name + '·' + mars + face));
  }
});

test('雷诺曼逆序大桌 36 宫独立复原，宫名不随卡片调换，最后四张在八列中央', async () => {
  const ids = Array.from({length: 36}, (_, i) => 36 - i);
  for (const layout of ['9x4','8x4+4']) {
    const { data } = await calculate('lenormand', {
      ...base, lenormand: { spread: 'grandTableau', grandTableauLayout: layout, manualCardIds: ids },
    });
    const width = Number(layout[0]);
    for (const [i,c] of data.cards.entries()) {
      assert.equal(c.id, 36-i);
      assert.equal(c.house, data.cards[35-i].name);
      assert.equal(c.row, Math.floor(i / width) + 1);
      assert.equal(c.column, i % width + 1 + (width === 8 && i >= 32 ? 2 : 0));
    }
    assert.ok(data.layoutEvidence?.some(line => line.includes('男士落第9宫（花束宫）')));
    assert.ok(data.layoutEvidence?.some(line => line.includes('女士落第8宫（棺材宫）')));
    assert.ok(data.layoutEvidence?.some(line => line.includes('归回第28宫（共2步闭环）')));
  }
});

test('24 符分三埃特，9 枚对称符禁倒置，历史口径全符禁逆位', async () => {
  const fixed = new Set([7,9,10,11,12,13,16,22,24]);
  for (const [i, rune] of ELDER_FUTHARK_RUNES.entries()) {
    assert.equal(rune.aett, ['freyr','heimdall','tyr'][Math.floor(i / 8)]);
    const run = (orientationMode?: string) => calculate('runes', {
      ...base, runes: { spread:'single', orientationMode, manualRunes:[{ id:rune.id, reversed:true }] },
    });
    await assert.rejects(() => run('historical-upright'), /本次设置禁止逆位|对称.*无逆位/);
    if (fixed.has(i + 1)) await assert.rejects(() => run(), /不可逆|无逆位/);
    else {
      const { data, prompt } = await run();
      assert.equal(data.drawn[0].orientationLabel, '逆位');
      assert.equal(data.drawn[0].activeMeaning, rune.reversedMeaning);
      assert.ok(prompt.text.includes(rune.reversedMeaning));
    }
  }
});

test('十干逐张核对紫微牌四化，未入四化的星不借占时日干', async () => {
  const rows = ['廉贞破军武曲太阳','天机天梁紫微太阴','天同天机文昌廉贞','太阴天同天机巨门','贪狼太阴右弼天机',
    '武曲贪狼天梁文曲','太阳武曲太阴天同','巨门太阳文曲文昌','天梁紫微左辅武曲','破军巨门太阴贪狼'];
  for (const [i, row] of rows.entries()) for (const card of ZIWEI_CARDS) {
    const { data, prompt } = await calculate('ziwei-cards', {
      ...base, ziweiCards: { spread:'single', siHuaStem:'甲乙丙丁戊己庚辛壬癸'[i], manualCardIds:[card.id] },
      prompt:{ schools:['sihua-geju'] },
    });
    const pos = row.match(/../gu)!.indexOf(card.nameZh);
    const effect = pos < 0 ? null : '化' + '禄权科忌'[pos];
    assert.equal(data.drawn[0].siHua, effect, row + card.nameZh);
    if (effect) assert.ok(prompt.text.includes(card.nameZh + effect));
  }
});

test('玛雅从已知 Kin 17 连续走满一轮，音调、图腾、反足与神秘推动交叉核对', async () => {
  for (let i = 0; i <= 260; i++) {
    const date = new Date(Date.UTC(1990, 4, 15+i));
    const person1 = { year: date.getUTCFullYear(), month:date.getUTCMonth()+1, day:date.getUTCDate() };
    const { data, prompt } = await calculate('maya', { ...base, person1 });
    const kin = (16+i) % 260 + 1;
    assert.equal(data.kin, kin);
    assert.equal(data.tone.id, (kin-1) % 13 + 1);
    assert.equal(data.seal.id, (kin-1) % 20 + 1);
    assert.equal(data.oracle.occult.kin, 261-kin);
    assert.equal(data.oracle.antipode.kin, (kin+129) % 260 + 1);
    assert.ok(prompt.text.includes('Kin ' + kin + ' '));
  }
});
