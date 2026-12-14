import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { numberEnergyPair } from '../../src/systems/number-energy';
import { YAPAI_TILES } from '../../src/systems/yapai-meta';
import { buildDivinationPayload, validateDivinationFormInput, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const base = { question: '问题', currentTime: '2026-06-15T04:00:00Z' };

test('数字能量按八星固定对表逐一核 64 个有序卦对，守成、混合夹数不并为助益', async () => {
  const rows = {
    天医: '13 68 49 27', 生气: '14 67 39 28', 延年: '19 78 34 26', 伏位: '11 22 33 44 66 77 88 99',
    绝命: '12 69 48 37', 五鬼: '18 79 36 24', 六煞: '16 47 38 29', 祸害: '17 89 46 23',
  };
  const seen = new Set<string>();
  for (const [star, pairs] of Object.entries(rows)) {
    for (const pair of pairs.split(' ')) {
      for (const ordered of [pair, pair[1] + pair[0]]) {
        assert.equal(numberEnergyPair(ordered[0], ordered[1]).name, star);
        seen.add(ordered);
      }
    }
  }
  assert.equal(seen.size, 64);
  const question = '车牌出行是否平顺？';
  const r = await calculate('number-energy', { ...base, value: 'AAAA', purpose: 'plate', question });
  assert.match(r.prompt.text, /助益命中 未见对应星象，守成命中 伏位\(11、11、11\)/u);
  for (const [value, order] of [['1053', '隐藏→增强'], ['1503', '增强→隐藏'], ['15503', '增强→增强→隐藏']]) {
    const result = await calculate('number-energy', { ...base, value, purpose: 'general', question });
    assert.deepEqual(result.data.energyPairs.map(p => p.pair), ['13']);
    const next = await reprompt({ ...base, repromptToken: await packRepromptToken(result), prompt: { schools: ['bagua-pairs'] } });
    for (const { prompt } of [result, next]) assert.ok(prompt.text.includes('按序' + order));
  }
});

test('大桌两种布局独立枚举所有相邻边，学校按真实闭环去重，复盘不把选列当全量', async () => {
  const ids = Array.from({ length: 36 }, (_, i) => i + 1);
  for (const layout of ['9x4', '8x4+4'] as const) {
    const seats = ids.map((_, i) => layout === '9x4' ? [i % 9, Math.floor(i / 9)] : [i < 32 ? i % 8 : i - 30, Math.floor(i / 8)]);
    const total = seats.reduce((acc, [x, y], i) =>
      acc + seats.slice(i + 1).filter(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) === 1).length, 0);
    assert.equal(total, layout === '9x4' ? 107 : 109);
    const result = await calculate('lenormand', { ...base, lenormand: { spread: 'grandTableau', grandTableauLayout: layout, manualCardIds: ids } });
    assert.equal(result.data.evidenceAnalysis?.adjacentCount, total);
    assert.ok(result.data.combinations.length < total);
    const prior = structuredClone(result);
    Reflect.deleteProperty(prior.data.evidenceAnalysis!, 'adjacentCount');
    await assert.rejects(reprompt({ ...base, method: 'lenormand', result: prior }));
    for (const source of [{ result, method: 'lenormand' as const }, { repromptToken: await packRepromptToken(result) }]) {
      const next = await reprompt({ ...base, ...source, prompt: { schools: ['significator', 'combination'] } });
      assert.ok(next.prompt.text.includes('相邻共 ' + total + ' 组，仅列固定组合与人物近身'));
      assert.match(next.prompt.text, /闭环宫位链：.*共7环，列前3环/u);
      assert.doesNotMatch(next.prompt.text, /（男士宫）（男士宫）/u);
    }
  }
});

test('紫微抉择两难取共同核心分别复核成格，旧全辅煞主克说明只容许完整还原的快照', async t => {
  loadBrowserStyles(t);
  const { ZiweiCardsBoard } = await import('../../src/app/components/boards/cards/ZiweiCardsBoard');
  const result = await calculate('ziwei-cards', {
    ...base, ziweiCards: { spread: 'decision', enableSihua: false, manualCardIds: ['ziwei', 'qisha', 'pojun', 'tanlang', 'tianji'] },
  });
  const branches = /甲案：杀破狼（半格）；乙案：未命中已收录组合/u;
  assert.match(await renderBoard(ZiweiCardsBoard, { method: 'ziwei-cards', result, data: result.data }), branches);
  const next = await reprompt({ ...base, repromptToken: await packRepromptToken(result), prompt: { schools: ['sihua-geju'] } });
  assert.match(next.prompt.text, /杀破狼（全格）.*跨案对照，不作任一单案成格/u);
  assert.match(next.prompt.text, branches);
  assert.match(next.prompt.text, /四化引动与格局派·本盘核验：.*两案分核，跨案不并格/u);
  const old = await calculate('ziwei-cards', {
    ...base, ziweiCards: { spread: 'three', enableSihua: false, manualCardIds: ['zuofu', 'youbi', 'wenchang'] },
  });
  assert.ok(old.data.elementFlow.mainControls.every(x => /^[金木水火土]克[金木水火土]$/u.test(x)));
  const re = () => reprompt({ ...base, method: 'ziwei-cards', result: old });
  assert.doesNotMatch((await re()).prompt.text, /主克：全辅煞/u);
  old.data.elementFlow.mainControls.unshift('全辅煞无主星：须借外缘或内耗主导，忌独断硬推。');
  await assert.rejects(re, /快照/u);
  old.data.elementFlow.mainControls.push('水克火');
  await assert.rejects(re, /快照/u);
});

test('手工录入不同牌组均需完整，互换牌面保留方向和目标牌位，符文缺失不补 Fehu', async t => {
  loadBrowserStyles(t);
  const { replaceManualCard } = await import('../../src/app/components/divination/ManualCardSelector');
  const cards = [{ id: 1, name: '甲', position: '过去', reversed: true }, { id: 2, name: '乙', position: '现在', reversed: false }];
  const swapped = replaceManualCard(cards, 0, cards[1]);
  assert.deepEqual(swapped, [{ ...cards[1], position: '过去' }, { ...cards[0], position: '现在' }]);
  for (const [method, init] of [
    ['tarot', { tarotSpreadId: 'three', tarotDrawnCards: [], tarotDrawMode: 'manual' }],
    ['lenormand', { lenormandSpreadId: 'five', lenormandDrawnCards: [], lenormandDrawMode: 'manual' }],
    ['ziwei-cards', { ziweiCardsSpread: 'three', ziweiCardsDrawnCards: [], ziweiCardsDrawMode: 'manual' }],
    ['yapai', { yapaiSpread: 'pair', yapaiDrawnCards: [], yapaiDrawMode: 'manual' }],
    ['runes', { runesSpread: 'three', runesThreeMode: 'time', runesDrawnCards: [], runesDrawMode: 'manual' }],
  ] as const) {
    const s = { method, ...init, question: '问题', timeMode: 'current', liveNowDate: new Date(base.currentTime) } as unknown as DivinationFormStateSnapshot;
    assert.match(validateDivinationFormInput(s) ?? '', /手工录入全部/u);
    if (method === 'runes') {
      const state = { ...s, runesDrawnCards: [...cards, { ...cards[0], id: 3 }] } as DivinationFormStateSnapshot;
      assert.match(validateDivinationFormInput(state) ?? '', /符文编号缺失/u);
      await assert.rejects(() => calculate('runes', buildDivinationPayload(state)));
    }
  }
});

test('32 张牙牌每副实牌与渲染红黑点数吻合，双六各半三红三黑', async t => {
  loadBrowserStyles(t);
  const { YapaiTileFace } = await import('../../src/app/components/boards/cards/YapaiBoard');
  for (const tile of YAPAI_TILES) {
    const html = await renderBoard(YapaiTileFace, { tile });
    const [a, b] = [tile.topPip, tile.bottomPip];
    const pips = [...html.matchAll(/<circle [^>]*fill="(#[a-f0-9]+)"/gu)].map(m => m[1]);
    const red = [a, b].map(n => n === 4 || n === 1 ? n : a + b === 12 ? 3 : 0);
    assert.equal(pips.length, a + b);
    for (const [i, half] of [pips.slice(0, a), pips.slice(a)].entries()) {
      assert.equal(half.filter(color => color === '#a72d25').length, red[i]);
    }
    assert.equal(tile.redPips, red[0] + red[1]);
    assert.ok(html.includes('红 ' + tile.redPips + ' 黑 ' + tile.blackPips));
  }
});

test('预抽、自选、结果沿用同一种牌位图，九宫不截成六张，整排牙牌按轮说明', async t => {
  loadBrowserStyles(t);
  const { CardSpreadBoard } = await import('../../src/app/components/divination/CardSpreadBoard');
  const { ManualCardSelector } = await import('../../src/app/components/divination/ManualCardSelector');
  const { cardDeckStrategies } = await import('../../src/app/components/divination/card-decks');
  const { LenormandBoard } = await import('../../src/app/components/boards/cards/LenormandBoard');
  const { RunesBoard } = await import('../../src/app/components/boards/cards/RunesBoard');
  for (const method of ['lenormand', 'runes'] as const) {
    const strategy = cardDeckStrategies[method];
    const deck = await strategy.load();
    for (const spread of deck.spreads().filter(s => s.cardCount === 5 || s.cardCount === 9)) {
      const drawn = spread.positions.map((position, index) => ({ ...deck.cards[index], position, reversed: false }));
      const renderFace = (card: { id: number }) => '牌面' + card.id;
      const drawnIds = drawn.map(c => c.id);
      const manual = await renderBoard(ManualCardSelector, { method, strategy, spread, drawn, renderFace, deck: deck.cards, onChange: () => {} });
      const initial = await renderBoard(CardSpreadBoard, { method, spread, drawn, renderFace, mode: 'revealed' as const, unit: '张', count: Math.min(strategy.previewLimit ?? 6, spread.cardCount) });
      const result = method === 'runes' ? await calculate('runes', {
        ...base, runes: { spread: spread.id, manualRunes: drawn.map(c => ({ id: c.runeId, reversed: false })) },
      }) : await calculate('lenormand', { ...base, lenormand: { spread: spread.id, manualCardIds: drawnIds } });
      const board = method === 'runes'
        ? await renderBoard(RunesBoard, { result, method, data: result.data })
        : await renderBoard(LenormandBoard, { data: result.data });
      const layout = spread.cardCount === 9 ? 'grid-cols-3' : method === 'runes' ? 'challenge_core_aid' : 'repeat(5,minmax(106px,1fr))';
      for (const html of [manual, initial, board]) assert.ok(html.includes(layout), method + spread.id + layout);
      for (const html of [manual, initial]) assert.equal(html.match(/牌面\d+/g)?.length, spread.cardCount);
      if (layout.startsWith('repeat')) assert.ok(board.includes('@[560px]:grid-cols-5'));
      if (layout.startsWith('challenge')) {
        for (const html of [manual, initial]) assert.deepEqual([...html.matchAll(/grid-area:(\w+)/gu)].map(m => m[1]), ['core', 'challenge', 'root', 'aid', 'trend']);
      }
    }
  }
  const { YapaiBoard } = await import('../../src/app/components/boards/cards/YapaiBoard');
  const ids = Array.from({ length: 96 }, (_, i) => i % 32 + 1);
  const result = await calculate('yapai', { ...base, yapai: { spread: 'classical-full', manualTileIds: ids } });
  const html = await renderBoard(YapaiBoard, { method: 'yapai', result, data: result.data });
  for (const text of [result.prompt.text, html]) assert.ok(text.includes('32 张 × 3 轮，逐轮独立'));
});
