import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { analyzeGrandTableauGeometry, calculateLenormand, coordToIndex, getMirrorPositions, indexToCoord } from '../../src/systems/lenormand';
import reference from '../../src/systems/lenormand-data.json';

const now = '2025-01-01T00:00:00Z';
const base = { question: '如何理解当前情况？', currentTime: now };
const clean = (value: unknown) => JSON.parse(JSON.stringify(value));
const grandIds = Array.from({ length: 36 }, (_, index) => index + 1);

test('全部固定组合可识别；有先后含义的组合不能倒序套用', async () => {
  const directional = new Set(['骑士+心', '月亮+太阳', '星星+月亮', '锚+星星', '船+鹳']);
  for (const [key, facts] of Object.entries(reference.fixed)) {
    const [first, second] = key.split('+').map((name) => reference.cards.find((card) => card.name === name)!.id);
    const filler = reference.cards.find((card) => card.id !== first && card.id !== second)!.id;
    for (const reversed of [false, true]) {
      const ids = reversed ? [second, first, filler] : [first, second, filler];
      const result = await calculate('lenormand', { ...base, lenormand: { spread: 'three', manualCardIds: ids } });
      const firstPair = result.data.combinations[0];
      if (reversed && directional.has(key)) assert.equal(firstPair.source, '相邻牌义合读', key);
      else {
        assert.equal(firstPair.source, '固定组合', key);
        assert.equal(firstPair.meaning, facts.raw);
        assert.ok(result.prompt.text.includes(facts.conditioned), key);
      }
    }
  }
});

test('选择牌阵分支互不拼接，九宫和大桌保留实际空间关系', async () => {
  const decision = await calculate('lenormand', { ...base, lenormand: { spread: 'decision', manualCardIds: [1, 2, 3, 4, 5, 6] } });
  assert.ok(!decision.data.combinations.some((item) => item.position1 === '选择A走向' && item.position2 === '选择B'));
  const nine = await calculate('lenormand', { ...base, lenormand: { spread: 'nine', manualCardIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] } });
  assert.equal(nine.data.evidenceAnalysis.layout.length, 9);
  assert.ok(nine.prompt.text.includes('中心位置为树'));
  assert.ok(nine.prompt.text.includes('左上至右下对角线'));
  const grand = await calculate('lenormand', { ...base, lenormand: { spread: 'grandTableau', manualCardIds: grandIds } });
  assert.equal(grand.data.cards.length, 36);
  assert.deepEqual([grand.data.cards[8].row, grand.data.cards[8].column, grand.data.cards[9].row, grand.data.cards[9].column], [1, 9, 2, 1]);
  assert.ok(!grand.data.combinations.some((item) => item.card1 === grand.data.cards[8].name && item.card2 === grand.data.cards[9].name));
  assert.equal(grand.data.evidenceAnalysis.layout.filter((item) => item.kind === '人物牌近身').length, 2);
  assert.equal(grand.data.evidenceAnalysis.placements.length, 36);
  assert.equal(grand.data.evidenceAnalysis.layout.find((item) => item.kind === '归宫牌')?.cards.length, 36);
  assert.equal(grand.data.grandTableauLayout, '9x4');
  assert.deepEqual(grand.data.evidenceAnalysis.grandTableauGeometry.cornerIndices, [0, 8, 27, 35]);
  assert.deepEqual(grand.data.evidenceAnalysis.grandTableauGeometry.fateRowIndices, []);
  assert.match(grand.prompt.text, /归宫牌/);
  assert.match(grand.prompt.text, /四角定调（九列四排）/);
});

test('复用盘面时核对牌号、牌位及牌义，并重新计算组合', async () => {
  const result = await calculate('lenormand', { ...base, lenormand: { spread: 'three', manualCardIds: [24, 25, 4] } });
  assert.ok(result.prompt.text.includes('关系承诺、契约或婚约议题'));
  assert.doesNotMatch(result.prompt.text, /已经订婚|已经结婚/);
  const saved = clean(result);
  const regenerated = await reprompt({ method: 'lenormand', result: saved, question: '新问题' });
  assert.match(regenerated.prompt.text, /新问题/);
  assert.ok(regenerated.prompt.text.includes('关系承诺、契约或婚约议题'));
  saved.data.combinations = [{ card1: '伪造', meaning: '伪造组合' }];
  saved.data.evidenceAnalysis = { fixedCombinations: [{ meaning: '伪造证据' }] };
  const rebuilt = await reprompt({ method: 'lenormand', result: saved, question: '新问题' });
  assert.doesNotMatch(rebuilt.prompt.text, /伪造/);
  saved.data.cards[0].name = '伪造';
  await assert.rejects(() => reprompt({ method: 'lenormand', result: saved, question: '新问题' }));
  const duplicate = clean(result);
  duplicate.data.cards[1].id = duplicate.data.cards[0].id;
  await assert.rejects(() => reprompt({ method: 'lenormand', result: duplicate, question: '新问题' }));
});

test('两种大桌的三十六个坐标双向转换，宿命行只占中间四格', () => {
  for (const layout of ['9x4', '8x4+4'] as const) {
    for (let index = 0; index < 36; index++) {
      const { idx, row, col, isFateRow } = indexToCoord(index, layout);
      assert.equal(idx, index);
      assert.equal(coordToIndex(row, col, layout), index);
      assert.equal(isFateRow, layout === '8x4+4' && index >= 32);
    }
  }
  assert.deepEqual(indexToCoord(8), { idx: 8, row: 0, col: 8, isFateRow: false });
  assert.deepEqual(indexToCoord(32, '8x4+4'), { idx: 32, row: 4, col: 2, isFateRow: true });
  assert.equal(coordToIndex(4, 1, '8x4+4'), null);
  assert.equal(coordToIndex(4, 6, '8x4+4'), null);
  assert.equal(coordToIndex(4, 2), null);
  assert.equal(coordToIndex(0, 1.5), null);
  for (const index of [-1, 36, 1.5, NaN]) assert.throws(() => indexToCoord(index), RangeError);
});

test('镜像排除自身，中心列保留上下及对角方向，宿命行只作行内配对', () => {
  assert.deepEqual(getMirrorPositions(0), { horizontalIdx: 8, verticalIdx: 27, diagonalIdx: 35 });
  for (let row = 0; row < 4; row++) {
    const index = row * 9 + 4;
    const opposite = (3 - row) * 9 + 4;
    assert.deepEqual(getMirrorPositions(index), { horizontalIdx: null, verticalIdx: opposite, diagonalIdx: opposite });
  }
  assert.deepEqual(getMirrorPositions(7, '8x4+4'), { horizontalIdx: 0, verticalIdx: 31, diagonalIdx: 24 });
  for (const [index, partner] of [[32, 35], [33, 34], [34, 33], [35, 32]]) {
    assert.deepEqual(getMirrorPositions(index, '8x4+4'), {
      horizontalIdx: null, verticalIdx: null, diagonalIdx: null, fateRowMirrorIdx: partner,
    });
  }
});

test('八列大桌四角和宿命行独立，跳马双向通行，十字与斜线连接实际坐标', () => {
  const ids = [...grandIds];
  [ids[24], ids[27]] = [ids[27], ids[24]];
  [ids[32], ids[34]] = [ids[34], ids[32]];
  const geometry = analyzeGrandTableauGeometry(ids.map((id) => ({ id })), '8x4+4');
  assert.deepEqual(geometry.cornerIndices, [0, 7, 24, 31]);
  assert.deepEqual(geometry.fateRowIndices, [32, 33, 34, 35]);
  assert.deepEqual(geometry.indicators.map(({ id }) => id).sort((a, b) => a - b), [24, 25, 28, 29, 34, 35, 36]);
  const person = geometry.indicators.find(({ id }) => id === 28)!;
  const anchor = geometry.indicators.find(({ id }) => id === 35)!;
  const ring = geometry.indicators.find(({ id }) => id === 25)!;
  assert.equal(person.idx, 24);
  assert.deepEqual(person.knightIndices, [9, 18, 32]);
  assert.equal(anchor.idx, 32);
  assert.ok(anchor.knightIndices.includes(24));
  assert.deepEqual(anchor.cross, { past: [], future: [33, 34, 35], above: [26, 18, 10, 2], below: [] });
  assert.deepEqual(ring.cross, { past: [24, 25, 26], future: [28, 29, 30, 31], above: [19, 11, 3], below: [33] });
  assert.deepEqual(ring.diagonals, { upperLeft: [18, 9, 0], upperRight: [20, 13, 6], lowerLeft: [32], lowerRight: [34] });
});

test('大桌复用保留两种布局的逐牌校验，并从可信牌面重建中文几何证据', async () => {
  const ids = [...grandIds];
  [ids[24], ids[27]] = [ids[27], ids[24]];
  const result = calculateLenormand({
    ...base,
    lenormand: { spread: 'grandTableau', manualCardIds: ids, grandTableauLayout: '8x4+4' },
    prompt: { includeClassics: true, schools: ['combination', 'eventline', 'significator'] },
  }, now);
  assert.deepEqual([result.data.cards[32].row, result.data.cards[32].column], [5, 3]);
  assert.deepEqual(result.data.evidenceAnalysis.layout.find(({ kind }) => kind === '四角定调')?.cards, ['骑士', '棺材', '男士', '月亮']);
  assert.deepEqual(result.data.evidenceAnalysis.layout.find(({ kind }) => kind === '宿命行')?.cards, ['钥匙', '鱼', '锚', '十字架']);
  assert.match(result.prompt.text, /男士（第25宫（戒指宫））跳马位：镰刀→塔→钥匙/);
  assert.match(result.prompt.text, /四向斜线/);
  assert.doesNotMatch(result.prompt.text, /[A-Za-z]{2,}/);

  const saved = clean({ ...result, method: 'lenormand', currentTime: now, version: '2.0.0' });
  saved.data.evidenceAnalysis = { grandTableauGeometry: { indicators: ['伪造'] } };
  saved.data.layoutEvidence = ['伪造'];
  const rebuilt = await reprompt({ method: 'lenormand', result: saved, question: '换个问法' });
  assert.match(rebuilt.prompt.text, /换个问法/);
  assert.match(rebuilt.prompt.text, /宿命行：从左至右合读钥匙→鱼→锚→十字架/);
  assert.doesNotMatch(rebuilt.prompt.text, /伪造/);
  for (const mutate of [
    (data) => { data.cards[32].row = 4; },
    (data) => { data.cards[32].column = 1; },
    (data) => { data.cards[32].house = '伪造'; },
    (data) => { data.grandTableauLayout = '9x4'; },
  ]) {
    const invalid = clean(saved);
    mutate(invalid.data);
    await assert.rejects(() => reprompt({ method: 'lenormand', result: invalid, question: '换个问法' }), /与标准牌面不一致/);
  }
  const legacy = clean(await calculate('lenormand', { ...base, lenormand: { spread: 'grandTableau', manualCardIds: grandIds } }));
  delete legacy.data.grandTableauLayout;
  delete legacy.data.evidenceAnalysis;
  const legacyPrompt = await reprompt({ method: 'lenormand', result: legacy, question: '旧盘重读' });
  assert.match(legacyPrompt.prompt.text, /四角定调（九列四排）/);
  assert.doesNotMatch(legacyPrompt.prompt.text, /宿命行/);

  const publicEightCol = clean(await calculate('lenormand', {
    ...base,
    lenormand: { spread: 'grandTableau', grandTableauLayout: '8x4+4', manualCardIds: ids },
  }));
  assert.equal(publicEightCol.data.grandTableauLayout, '8x4+4');
  assert.match(publicEightCol.prompt.text, /宿命行：从左至右合读钥匙→鱼→锚→十字架/);
  const publicFollow = await reprompt({ method: 'lenormand', result: publicEightCol, question: '公开入口追问' });
  assert.match(publicFollow.prompt.text, /四角定调（八列四排主阵）/);
  await assert.rejects(() => calculate('lenormand', {
    ...base,
    lenormand: { spread: 'three', grandTableauLayout: '8x4+4' },
  }));
});

test('九列大桌两条对角线均从左向右查有向组合，追问核对牌序', async () => {
  for (const [left, right] of [[9, 1], [0, 10]]) {
    for (const reverse of [false, true]) {
      const ids = grandIds.filter((id) => id !== 1 && id !== 24);
      ids.splice(Math.min(left, right), 0, (left < right) !== reverse ? 1 : 24);
      ids.splice(Math.max(left, right), 0, (left < right) !== reverse ? 24 : 1);
      const result = await calculate('lenormand', { ...base, lenormand: { spread: 'grandTableau', manualCardIds: ids } });
      const match = result.data.combinations.find(({ card1, card2 }) => card1 === '骑士' && card2 === '心');
      assert.equal(match?.relation, reverse ? undefined : '对角相邻');
      const saved = clean(result);
      [saved.data.draw.order[left], saved.data.draw.order[right]] = [saved.data.draw.order[right], saved.data.draw.order[left]];
      await assert.rejects(() => reprompt({ method: 'lenormand', result: saved, question: '追问' }), /draw.order/);
    }
  }
});
