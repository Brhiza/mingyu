import { checkWorkerCalculation } from '../fixtures/worker';
import assert from 'node:assert/strict';
import { test, describe, type TestContext } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { huangjiInput, lenormandInput, randomDivinationMethods, tarotInput } from '../../src/schemas/index';
import { randomDivination } from '../../src/systems/random-divination';
import worker from '../../src/worker';
import { analyzeGrandTableauGeometry, calculateLenormand, coordToIndex, getMirrorPositions, indexToCoord } from '../../src/systems/lenormand';
import reference from '../../src/systems/lenormand-data.json';
import { createHash } from 'node:crypto';
import { drawNext } from '../../src/interactive';
import { yapaiInput, ziweiCardsInput } from '../../src/schemas/divination';
import {
  evaluateYapaiPair,
  evaluateYapaiTriplet,
  promptForSavedYapai,
  yapai,
  YAPAI_SPREADS,
  YAPAI_TILES,
  type YapaiData,
  type YapaiTile,
} from '../../src/systems/yapai';
import { analyzeElementalDignities, MAJOR_ARCANA_ELEMENTS, NUMEROLOGY_CLUSTER_TABLE } from '../../src/systems/tarot';
import { buildLenormandTopicFocus } from '../../src/systems/lenormand/topic-focus';
import { buildRunesTopicFocus } from '../../src/systems/runes/topic-focus';
import { buildTarotTopicFocus } from '../../src/systems/tarot/topic-focus';
import { calculateRunesData, ELDER_FUTHARK_RUNES, NON_REVERSIBLE_RUNE_IDS } from '../../src/systems/runes';
import { readFile } from 'node:fs/promises';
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
import { type z } from 'zod';
import { promptForSavedZiweiCards, ziweiCards, ZIWEI_CARD_SPREADS, ZIWEI_CARDS, type ZiweiCardsData } from '../../src/systems/ziwei-cards';
import { buildZiweiCardsTopicFocus } from '../../src/systems/ziwei-cards/topic-focus';
import { buildYapaiTopicFocus } from '../../src/systems/yapai/topic-focus';
import { buildSanshanTopicFocus, buildSsgwTopicFocus, buildZhugeTopicFocus } from '../../src/systems/oracle-topic-focus';

describe("card spread evidence", () => {
  const currentTime = '2025-01-01T00:00:00Z';

  test('十种候选均可随机选中，保存完整结果后追问不重新选择或起盘', async () => {
    for (const [index, method] of randomDivinationMethods.entries()) {
      const result = await calculate('random-divination', { question: '问题', currentTime, methods: [method] });
      assert.equal(result.data.selectedMethod, method);
      assert.equal(result.data.result.method, method);
      assert.ok(result.prompt.text);
      assert.equal('prompt' in result.data.result, false);
      assert.doesNotMatch(JSON.stringify(result), /"(?:randomTrace|replay|seed)"/);
      const original = JSON.parse(JSON.stringify(result));
      const follow = await reprompt({ method: 'random-divination', result: original, currentTime, question: '继续解读' });
      const direct = await reprompt({ method, result: original.data.result, currentTime, question: '继续解读' });
      assert.deepEqual(follow.prompt, direct.prompt, method);
      assert.match(follow.prompt.text, /继续解读/);
      const selected = await randomDivination({ question: '问题', methods: [...randomDivinationMethods] }, currentTime, undefined, calculate, () => (index + 0.5) / randomDivinationMethods.length);
      assert.equal(selected.data.selectedMethod, method);
    }
    await assert.rejects(() => calculate('random-divination', { question: '问题', methods: ['tarot', 'tarot'] }));
    await assert.rejects(() => calculate('random-divination', { question: '问题', methods: ['unknown'] }));
    await assert.rejects(() => calculate('random-divination', { question: '问题', seed: 'old' }));
  });

  test('随机结果的追问使用选中术数的提示词选项，可保存沿用并重置', async () => {
    for (const [method, prompt] of [
      ['tarot', { topicId: 'career', subtopicId: 'workplace', schools: ['rws'] }],
      ['liuyao', { topicId: 'wealth' }],
    ] as const) {
      const result = await calculate('random-divination', { question: '问题', currentTime, methods: [method] });
      const selected = await reprompt({ method: 'random-divination', result, currentTime, question: '继续', prompt });
      const direct = await reprompt({ method, result: result.data.result, currentTime, question: '继续', prompt });
      assert.deepEqual(selected.prompt, direct.prompt);
      const saved = { ...result, promptOptions: prompt };
      assert.deepEqual((await reprompt({ method: 'random-divination', result: saved, currentTime, question: '继续' })).prompt, selected.prompt);
      assert.notEqual((await reprompt({ method: 'random-divination', result: saved, currentTime, question: '继续', prompt: {} })).prompt.text, selected.prompt.text);
      await assert.rejects(() => reprompt({ method: 'random-divination', result, question: '继续', prompt: { unsupported: true } }));
    }
  });

  test('随机源不可用时，已保存的随机结果与范围结果仍能继续追问', async () => {
    const base = { question: '原问题', currentTime };
    const range = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };
    const cases = [
      ['tarot', { ...base, tarot: { spread: 'three' } }],
      ['lenormand', { ...base, lenormand: { spread: 'nine' } }],
      ['ssgw', { ...base, ssgw: { method: 'random' } }],
      ['zhuge', { ...base, zhuge: { method: 'coins' } }],
      ['meihua', { ...base, meihua: { method: 'random' } }],
      ['jinkoujue', { ...base, jinkoujue: { method: 'random' } }],
      ['jinkoujue', { ...base, range, jinkoujue: { method: 'random', timeStandard: 'true-solar', longitude: 116.4 } }],
      ['liuyao', { ...base, liuyao: { method: 'coins' } }],
      ['liuyao', { ...base, liuyao: { method: 'yarrow' } }],
      ['liuyao', { ...base, range, liuyao: { method: 'coins' } }],
      ['liuyao', { ...base, range, liuyao: { method: 'yarrow' } }],
      ...randomDivinationMethods.map((method) => ['random-divination', { ...base, methods: [method] }] as const),
    ] as const;
    const saved = [];
    for (const [method, input] of cases) saved.push({ method, result: JSON.parse(JSON.stringify(await calculate(method, input))) });
    const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues() { throw new Error('不应重新取随机数'); } } });
      await assert.rejects(() => calculate('tarot', base), /不应重新取随机数/);
      for (const { method, result } of saved) {
        const before = JSON.stringify(result);
        const same = await reprompt({ method, result, currentTime, question: base.question });
        assert.equal(same.prompt.text, result.prompt.text, `${method}: 原问题`);
        const next = await reprompt({ method, result, question: '继续追问' });
        assert.match(next.prompt.text, /继续追问/, method);
        assert.equal(JSON.stringify(result), before, `${method}: 不修改保存结果`);
      }
    } finally {
      if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto); else Reflect.deleteProperty(globalThis, 'crypto');
    }
  });

  test('随机入口遵守已启用术数，复用已有结果同样不能绕过限制', async () => {
    const assets = { fetch: async () => new Response('asset') };
    const env = { ASSETS: assets, ENABLED_METHODS: 'random-divination,tarot' };
    const send = (path: string, body: unknown, settings = env) => worker.fetch(new Request(`https://local${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body),
    }), settings);
    const response = await send('/api/calculate', { method: 'random-divination', input: { question: '问题', currentTime } });
    assert.equal(response.status, 200);
    const saved = await response.json() as any;
    assert.deepEqual(saved.data.candidates, ['tarot']);
    assert.equal(saved.data.selectedMethod, 'tarot');
    assert.equal((await send('/api/calculate', { method: 'random-divination', input: { question: '问题', methods: ['liuyao'] } })).status, 400);
    assert.equal((await send('/api/calculate', { method: 'liuyao', input: { question: '问题' } })).status, 400);
    assert.equal((await send('/api/calculate', { method: 'random-divination', input: { question: '问题' } }, { ...env, ENABLED_METHODS: 'random-divination' })).status, 400);
    assert.equal((await send('/api/prompt', { method: 'random-divination', result: saved, question: '追问' })).status, 200);
    const restricted = { ...env, ENABLED_METHODS: 'random-divination,liuyao' };
    assert.equal((await send('/api/prompt', { method: 'random-divination', result: saved, question: '追问' }, restricted)).status, 400);
    const bad = structuredClone(saved); bad.data.selectedMethod = 'liuyao';
    assert.equal((await send('/api/prompt', { method: 'random-divination', result: bad, question: '追问' })).status, 400);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'random-divination', arguments: { question: '问题', currentTime } } });
    const result = await mcp.json() as any;
    assert.equal(result.result.structuredContent.data.selectedMethod, 'tarot');
    const forbidden = await send('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'reprompt', arguments: { method: 'random-divination', result: saved, question: '追问' } } }, restricted);
    assert.equal((await forbidden.json() as any).result.isError, true);
  });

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
    await assert.rejects(reprompt({ method: 'lenormand', result: saved, question: '新问题' }), /原牌阵不一致/);
    saved.data = clean(result.data);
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
    await assert.rejects(reprompt({ method: 'lenormand', result: saved, question: '换个问法' }), /原牌阵不一致/);
    saved.data = clean(result.data);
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
      await assert.rejects(() => reprompt({ method: 'lenormand', result: invalid, question: '换个问法' }), /原牌阵不一致/);
    }
    const legacy = clean(await calculate('lenormand', { ...base, lenormand: { spread: 'grandTableau', manualCardIds: grandIds } }));
    const legacyPrompt = await reprompt({ method: 'lenormand', result: legacy, question: '旧盘重读' });
    assert.match(legacyPrompt.prompt.text, /四角定调（九列四排）/);
    assert.doesNotMatch(legacyPrompt.prompt.text, /宿命行/);
    delete legacy.data.grandTableauLayout;
    delete legacy.data.evidenceAnalysis;
    await assert.rejects(reprompt({ method: 'lenormand', result: legacy, question: '缺失几何' }));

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
        await assert.rejects(() => reprompt({ method: 'lenormand', result: saved, question: '追问' }), /原牌阵不一致/);
      }
    }
  });

  describe('yapai', () => {
    const now = '2026-11-30T08:00:00.000Z';
    const question = '这件事的进程如何？';

    function tile(id: number): YapaiTile {
      const found = YAPAI_TILES.find((entry) => entry.id === id);
      assert.ok(found, `牙牌 ID ${id} 应存在`);
      return found;
    }

    test('32 张标准牙牌的 ID、文武、名号及点数完整匹配', () => {
      const expectedWen = [
        ['天牌', 6, 6, 6], ['地牌', 1, 1, 2], ['人牌', 4, 4, 8], ['鹅/和牌', 1, 3, 1],
        ['梅花', 5, 5, 0], ['长三', 3, 3, 0], ['板凳', 2, 2, 0], ['斧头', 5, 6, 0],
        ['红头十', 4, 6, 4], ['高脚七', 1, 6, 1], ['零霖六', 1, 5, 1],
      ];
      const expectedWu = [
        ['杂九A', 3, 6, 0], ['杂九B', 4, 5, 4], ['杂八A', 2, 6, 0], ['杂八B', 3, 5, 0],
        ['杂七A', 2, 5, 0], ['杂七B', 3, 4, 4], ['杂五A', 1, 4, 5], ['杂五B', 2, 3, 0],
        ['大头六', 2, 4, 4], ['幺二/丁三', 1, 2, 1],
      ];
      assert.deepEqual(YAPAI_TILES.map(({ id }) => id), Array.from({ length: 32 }, (_, i) => i + 1));
      assert.equal(new Set(YAPAI_TILES.map(({ code }) => code)).size, 32);
      const wen = YAPAI_TILES.filter(({ category }) => category === 'wen');
      const wu = YAPAI_TILES.filter(({ category }) => category === 'wu');
      const face = ({ nameZh, topPip, bottomPip, redPips }: YapaiTile) => [nameZh, topPip, bottomPip, redPips];
      assert.deepEqual(wen.map(face), expectedWen.flatMap((entry) => [entry, entry]));
      assert.deepEqual(wu.map(face), expectedWu);
      for (const entry of YAPAI_TILES) {
        assert.equal(entry.totalPips, entry.topPip + entry.bottomPip);
        assert.equal(entry.blackPips + entry.redPips, entry.totalPips);
        assert.ok(entry.meaningZh);
      }
    });

    const tripletCases = [
      { ids: [7, 15, 31], name: '不同', grade: '上上' },
      { ids: [1, 2, 15], name: '五子', grade: '上上' },
      { ids: [1, 2, 21], name: '合巧', grade: '上中' },
      { ids: [13, 14, 3], name: '合巧', grade: '上中' },
      { ids: [1, 11, 23], name: '分相', grade: '上中' },
      { ids: [1, 5, 9], name: '马军', grade: '上中' },
      { ids: [3, 11, 13], name: '幺二三', grade: '上中' },
      { ids: [3, 9, 10], name: '对子', grade: '中平' },
      { ids: [9, 31, 32], name: '对子', grade: '中平' },
      { ids: [1, 11, 13], name: '二三靠', grade: '中平' },
      { ids: [23, 25, 30], name: '二三靠', grade: '中平' },
      { ids: [7, 13, 24], name: '散局', grade: '待机慎行' },
      { ids: [7, 9, 30], name: '散局', grade: '待机慎行' },
      { ids: [13, 30, 23], name: '散局', grade: '待机慎行' },
      { ids: [1, 3, 5], name: '散局', grade: '待机慎行' },
      { ids: [7, 23, 24], name: '对子', grade: '中平' },
      { ids: [1, 3, 7], name: '正快', grade: '下下' },
    ] as const;

    for (const { ids: [a, b, c], name, grade } of tripletCases) {
      test(`三张牌 ${a}/${b}/${c} 判为${name} · ${grade}`, () => {
        const result = evaluateYapaiTriplet([tile(a), tile(b), tile(c)]);
        assert.equal(result.nameZh, name);
        assert.equal(result.grade, grade);
        assert.equal(result.counts.slice(1).reduce((sum, count) => sum + count), 6);
        assert.deepEqual(evaluateYapaiTriplet([tile(c), tile(a), tile(b)]), result);
      });
    }

    test('成副按优先级判定，不同先于大小混合马军，保留至尊对子', () => {
      const mixedRuns = evaluateYapaiTriplet([tile(7), tile(15), tile(31)]);
      assert.equal(mixedRuns.nameZh, '不同');
      assert.deepEqual(mixedRuns.counts.slice(1), [1, 1, 1, 1, 1, 1]);
      assert.equal(evaluateYapaiTriplet([tile(31), tile(32), tile(11)]).nameZh, '对子');
    });

    test('古法整排只为二、三、六各两面的二三靠计三开', async () => {
      const ordered = YAPAI_TILES.map(({ id }) => id);
      const valid = [1, 11, 13], invalid = [13, 30, 23];
      const round = (first: number[]) => [...first, ...ordered.filter((id) => !first.includes(id))];
      const { data } = await yapai(yapaiInput.parse({
        question, yapai: { spread: 'classical-full', manualTileIds: [...round(valid), ...round(invalid), ...ordered] },
      }), now);
      assert.deepEqual(evaluateYapaiTriplet([tile(1), tile(11), tile(13)]).counts.slice(1), [0, 2, 2, 0, 0, 2]);
      const [accepted, rejected] = data.groups.map(({ result }) => result);
      assert.equal(accepted.kind, 'round');
      assert.equal(rejected.kind, 'round');
      assert.deepEqual(accepted.sets[0], { positions: [1, 2, 3], tileIds: valid, nameZh: '二三靠', openings: 3 });
      assert.ok(rejected.unmatchedPositions.includes(1));
    });

    test('旧版误判为二三靠的伪造/旧快照被拒绝追问', async () => {
      const { data } = await yapai(yapaiInput.parse({
        question, yapai: { spread: 'single-set', manualTileIds: [13, 30, 23] },
      }), now);
      const { integrity: _currentIntegrity, ...legacy } = data;
      legacy.groups[0].result = {
        ...evaluateYapaiTriplet([tile(1), tile(11), tile(13)]),
        counts: evaluateYapaiTriplet([tile(13), tile(30), tile(23)]).counts,
      };
      const saved = { ...legacy, integrity: createHash('sha256').update(JSON.stringify(legacy)).digest('hex') };
      await assert.rejects(() => promptForSavedYapai(saved, question, undefined, now, now), /防篡改校验失败/);
    });

    test('双牌检测文对、至尊对、杠、合十、去十余点与奇偶', () => {
      const pair = (a: number, b: number) => evaluateYapaiPair([tile(a), tile(b)]);
      assert.equal(pair(1, 2).pair, 'wen-pair');
      for (const [a, name] of [[23, '杂九对'], [25, '杂八对'], [27, '杂七对'], [29, '杂五对']] as const) {
        assert.equal(pair(a, a + 1).pair, 'wu-pair');
        assert.equal(pair(a + 1, a).nameZh, name);
      }
      assert.equal(pair(19, 27).pair, null);
      const supreme = pair(31, 32);
      assert.equal(supreme.pair, 'supreme-pair');
      assert.equal(supreme.totalPips, 9);
      assert.equal(supreme.parity, 'odd');
      assert.deepEqual(pair(32, 31), supreme);
      const skyGang = pair(1, 25);
      assert.equal(skyGang.gang, '天杠');
      assert.equal(skyGang.isHeShi, true);
      assert.equal(skyGang.tenCount, 2);
      assert.equal(skyGang.remainderPips, 0);
      const earthGang = pair(5, 3);
      assert.equal(earthGang.gang, '地杠');
      assert.equal(earthGang.tenCount, 1);
      assert.equal(earthGang.parity, 'even');
      assert.equal(pair(7, 11).nameZh, '合十');
      assert.equal(pair(15, 23).nameZh, '合十');
      assert.equal(pair(1, 23).remainderPips, 1);
    });

    test('默认三副不放回抽取，按上、中、下副顺序定位九牌', async () => {
      const { data, summary, prompt } = await yapai(yapaiInput.parse({ question }), now, () => 0);
      assert.equal(data.spread, 'classic-three');
      assert.equal(data.drawMode, 'random');
      assert.equal(data.selectionMode, 'random');
      assert.equal(data.spreadNameZh, '九张三副简式');
      assert.equal(data.timestamp, Date.parse(now));
      assert.deepEqual(data.tiles.map(({ id }) => id), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
      assert.deepEqual(data.groups.map(({ nameZh, roleZh, indices }) => [nameZh, roleZh, indices]), [
        ['上副', '初运', [0, 1, 2]], ['中副', '中程', [3, 4, 5]], ['下副', '归宿', [6, 7, 8]],
      ]);
      assert.equal(summary.lines.length, 3);
      assert.match(prompt.text, /下副 · 归宿/);
    });

    test('单副手选和双牌录入遵守顺序，提示词支持所选流派', async () => {
      const single = await yapai(yapaiInput.parse({
        question, yapai: { spread: 'single-set', manualTileIds: [21, 2, 1], selectionMode: 'interactive' },
        prompt: { schools: ['fushu', 'xiangyi'] },
      }), now);
      assert.equal(single.data.drawMode, 'interactive');
      assert.equal(single.data.spreadNameZh, '单副直断');
      assert.deepEqual(single.data.tiles.map(({ id }) => id), [21, 2, 1]);
      assert.deepEqual(single.data.groups.map(({ result }) => result.nameZh), ['合巧']);
      assert.match(single.prompt.text, /副数吉凶派/);
      assert.match(single.prompt.text, /象意点阵文武派/);

      const pair = await yapai(yapaiInput.parse({ question, yapai: { spread: 'pair', manualTileIds: [32, 31] } }), now);
      assert.equal(pair.data.drawMode, 'manual');
      assert.equal(pair.data.spreadNameZh, '双牌合参');
      assert.deepEqual(pair.data.groups.map(({ result }) => result.nameZh), ['至尊对']);
      assert.match(pair.prompt.text, /奇数/);
    });

    test('输入契约与引擎拒绝非法 ID、重复、牌数不符及缺少手选牌面', async () => {
      const request = (manualTileIds: number[]) => ({ question, yapai: { spread: 'pair' as const, manualTileIds } });
      for (const id of [0, 33, 1.5]) {
        assert.equal(yapaiInput.safeParse(request([1, id])).success, false);
        await assert.rejects(yapai(request([1, id]), now), /ID 必须是 1 至 32 的整数/);
      }
      assert.equal(yapaiInput.safeParse(request([1, 1])).success, false);
      await assert.rejects(yapai(request([1, 1]), now), /重复/);
      await assert.rejects(yapai(yapaiInput.parse(request([1, 2, 3])), now), /需要 2 张/);
      assert.equal(yapaiInput.safeParse({ question, yapai: { selectionMode: 'interactive' } }).success, false);
      await assert.rejects(yapai(request([1, 2]), 'now'), /抽牌时间无效/);
    });

    test('追问接受 JSON 往返后的三种牌阵并保留原抽牌时间', async () => {
      const later = '2026-12-01T08:00:00.000Z';
      for (const spread of ['classic-three', 'single-set', 'pair'] as const) {
        const { data } = await yapai(yapaiInput.parse({ question, yapai: { spread } }), now, () => 0);
        const prompt = await promptForSavedYapai(JSON.parse(JSON.stringify(data)), '下一步应看什么？', { schools: ['fushu'] }, later, now);
        assert.ok(prompt.text.includes(YAPAI_SPREADS[spread].nameZh));
        assert.match(prompt.text, /下一步应看什么/);
      }
    });

    test('追问拒绝牌 ID、点面、副型、等级、牌阵或时间戳的篡改', async (t) => {
      const { data } = await yapai(yapaiInput.parse({ question, yapai: { spread: 'single-set', manualTileIds: [1, 9, 10] } }), now);
      const changes: Array<[string, (saved: YapaiData) => void]> = [
        ['合法但不同的 ID（同纹替换）', (saved) => { saved.tiles[0] = tile(2); }],
        ['越界 ID', (saved) => { saved.tiles[0] = { ...tile(1), id: 33 }; }],
        ['重复 ID', (saved) => { saved.tiles[0] = tile(9); }],
        ['上下半面点数', (saved) => { saved.tiles[0] = { ...tile(1), topPip: 5 }; }],
        ['整局总点数', (saved) => { saved.totalPips++; }],
        ['组内半面点数分布', (saved) => {
          const result = saved.groups[0]!.result;
          if (result.kind === 'triplet') result.counts[6]++;
        }],
        ['成副名称', (saved) => { Object.assign(saved.groups[0]!.result, { nameZh: '五子' }); }],
        ['成副等级', (saved) => { Object.assign(saved.groups[0]!.result, { grade: '上上' }); }],
        ['牌位顺序', (saved) => { saved.groups[0]!.indices.reverse(); }],
        ['牌阵类型', (saved) => { saved.spread = 'pair'; }],
        ['牌阵名称', (saved) => { saved.spreadNameZh = '另一牌阵'; }],
        ['有效但不同的时间戳', (saved) => { saved.timestamp += 1000; }],
        ['无效时间戳', (saved) => { saved.timestamp = NaN; }],
        ['快照摘要', (saved) => { saved.integrity = '0'.repeat(64); }],
      ];
      for (const [label, change] of changes) {
        await t.test(label, async () => {
          const tampered = structuredClone(data);
          change(tampered);
          await assert.rejects(promptForSavedYapai(tampered, question, undefined, now, now), /防篡改校验失败/);
        });
      }
    });

    test('古法三轮每轮用齐 32 张，分别计开并校验三轮累计及每副证据', async () => {
      const { data, prompt } = await yapai(yapaiInput.parse({ question, yapai: { spread: 'classical-full', selectionMode: 'random' } }), now, () => 0);
      const ordered = YAPAI_TILES.map(({ id }) => id);
      const manualTileIds = [...ordered, ...ordered, ...ordered];
      assert.deepEqual(data.tiles.map(({ id }) => id), manualTileIds);
      assert.equal(data.classical?.totalOpenings, 138);
      assert.deepEqual(data.classical?.rounds?.map(({ grade }) => grade), ['上上', '上上', '上上']);
      assert.equal(data.groups.length, 3);
      for (const { result } of data.groups) {
        assert.equal(result.kind, 'round');
        if (result.kind !== 'round') continue;
        assert.equal(result.openings, 46);
        assert.deepEqual(result.sets.slice(-2), [
          { positions: [29, 30], tileIds: [29, 30], nameZh: '杂五对', openings: 3 },
          { positions: [31, 32], tileIds: [31, 32], nameZh: '至尊对', openings: 3 },
        ]);
        const used = result.sets.flatMap(({ positions }) => positions);
        assert.deepEqual([...used, ...result.unmatchedPositions].sort((a, b) => a - b), ordered);
        assert.equal(result.sets.reduce((sum, { openings }) => sum + openings, 0), result.openings);
      }
      assert.match(prompt.text, /合计 138 开（辅助统计）/);
      assert.match(prompt.text, /第3轮｜46 开/);
      const saved = JSON.parse(JSON.stringify(data));
      assert.match((await promptForSavedYapai(saved, question, undefined, now, now)).text, /杂五对/);
      saved.groups[2].result.sets[0].openings++;
      await assert.rejects(promptForSavedYapai(saved, question, undefined, now, now), /防篡改校验失败/);

      const input = { question, yapai: { spread: 'classical-full' as const, selectionMode: 'manual' as const, manualTileIds } };
      assert.equal((await yapai(yapaiInput.parse(input), now)).data.selectionMode, 'manual');
      assert.equal(yapaiInput.safeParse({ ...input, yapai: { ...input.yapai, manualTileIds: ordered } }).success, false);
      manualTileIds[32] = manualTileIds[33];
      assert.equal(yapaiInput.safeParse(input).success, false);
    });

    test('古法三轮逐张选牌跨轮重新使用全副，随机一键记录保留随机来源', async () => {
      const chosen = YAPAI_TILES.map(({ id, nameZh }) => ({ id, name: nameZh, position: '' }));
      const firstOfNext = await drawNext('yapai', 'classical-full', chosen, () => 0);
      assert.equal(firstOfNext.card.id, 1);
      assert.equal(firstOfNext.card.position, '第2轮1');
      const selected = await yapai(yapaiInput.parse({ question, yapai: { spread: 'pair', selectionMode: 'random', manualTileIds: [23, 24] } }), now);
      assert.equal(selected.data.selectionMode, 'random');
      assert.match(selected.prompt.text, /杂九对/);
      assert.match((await promptForSavedYapai(selected.data, question, undefined, now, now)).text, /杂九对/);
    });
  });
});

describe("tarot validation", () => {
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
    await assert.rejects(reprompt({ method: 'tarot', result: changed, question: '新问题' }), /原牌序不一致/);
    const prompt = await reprompt({ method: 'tarot', result: saved, question: '新问题' });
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

  test('同数与宫廷同阶覆盖四十二条规则，缺失群聚资料拒绝，完整盘重建中文群聚提示', async () => {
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
    await assert.rejects(reprompt(request), /evidenceAnalysis/);
    saved.data = structuredClone(result.data);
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
    assert.match(prompt.prompt.text, /【占卜资料】/);
    assert.match(prompt.prompt.text, /追问/);
    for (const timestamp of [result.data.timestamp + 1, 'invalid', null]) {
      const saved = JSON.parse(JSON.stringify(result));
      saved.data.timestamp = timestamp;
      await assert.rejects(() => reprompt({ method: 'tarot', result: saved, question: '追问' }), /时间戳|盘面资料 \/ timestamp/);
    }
  });


  test('塔罗手工选牌模式在 upright-only 口径下拦截逆位牌并保留 reversalMode', async () => {
    await assert.rejects(() => calculate('tarot', {
      ...input,
      tarot: { spread: 'single', selectionMode: 'manual', reversalMode: 'upright-only', manualCards: [{ id: 1, reversed: true }] },
    }), /仅正位/);
    const ok = await calculate('tarot', {
      ...input,
      tarot: { spread: 'single', selectionMode: 'manual', reversalMode: 'upright-only', manualCards: [{ id: 1, reversed: false }] },
    });
    assert.equal(ok.data.draw.reversalMode, 'upright-only');
  });

  const NOW = '2026-06-15T04:00:00Z';

  const TOPIC_CASES = [
    { topic: '求财', question: '这笔项目尾款和投资回报能顺利进账吗？' },
    { topic: '健康', question: '最近总是失眠乏力、身体不太舒服，健康调养需要注意什么？' },
    { topic: '抉择', question: '眼下有两个方案摆在面前，该留还是该转，怎么抉择？' },
  ] as const;

  function extractBlock(text: string, headerPrefix: string): string {
    const start = text.indexOf(headerPrefix);
    assert.notEqual(start, -1, `缺少专轴标题：${headerPrefix}`);
    const rest = text.slice(start);
    const end = rest.indexOf('\n\n');
    return (end === -1 ? rest : rest.slice(0, end)).trim();
  }

  function assertSafeWestBlock(label: string, block: string, expectedTitle: string, isHealth: boolean) {
    assert.ok(block.startsWith(expectedTitle), `${label} 首行应为 ${expectedTitle}`);
    assert.doesNotMatch(block, /五行|生克|十神|干支|命宫|神煞/u, `${label} 严禁混入中国五行/干支/十神术语`);
    assert.doesNotMatch(block, /总分|成功率|打分|评分|very_strong|strengthened|weakened|ill_dignified/u, `${label} 不得含伪量化总分或内部英文标签`);
    assert.doesNotMatch(block, /确诊|处方|用药|开药/u, `${label} 不得输出医疗诊断或处方词`);
    if (isHealth) assert.match(block, /牌意\/象征倾向参考·非医疗诊断/u, `${label} 健康主题须标明非医疗诊断`);
  }

  test('通用与空问题在塔罗、雷诺曼、卢恩专轴中严格返回空串且不写入提示词', async () => {
    const genericQ = '最近整体情况怎么样？';
    const [tRes, lRes, rRes] = await Promise.all([
      calculate('tarot', { question: genericQ, currentTime: NOW, tarot: { spread: 'three', manualCards: [{ id: 1, reversed: false }, { id: 23, reversed: false }, { id: 37, reversed: false }] } }),
      calculate('lenormand', { question: genericQ, currentTime: NOW, lenormand: { spread: 'three', manualCardIds: [1, 2, 3] } }),
      calculate('runes', { question: genericQ, currentTime: NOW, runes: { spread: 'three', manualRunes: [{ id: 'fehu', reversed: false }, { id: 'ansuz', reversed: false }, { id: 'jera', reversed: false }] } }),
    ]);

    assert.equal(buildTarotTopicFocus(tRes.data.cards, tRes.data.evidenceAnalysis, tRes.data.spreadType, ''), '');
    assert.equal(buildTarotTopicFocus(tRes.data.cards, tRes.data.evidenceAnalysis, tRes.data.spreadType, genericQ), '');
    assert.equal(buildLenormandTopicFocus(lRes.data.spreadType, lRes.data.cards, lRes.data.combinations, '  '), '');
    assert.equal(buildLenormandTopicFocus(lRes.data.spreadType, lRes.data.cards, lRes.data.combinations, genericQ), '');
    assert.equal(buildRunesTopicFocus(rRes.data, ''), '');
    assert.equal(buildRunesTopicFocus(rRes.data, genericQ), '');

    assert.doesNotMatch(tRes.prompt.text, /【塔罗占事专轴/u);
    assert.doesNotMatch(lRes.prompt.text, /【雷诺曼占事专轴/u);
    assert.doesNotMatch(rRes.prompt.text, /【卢恩占事专轴/u);
  });

  test('塔罗 专轴覆盖求财、健康和抉择、大牌占星元素补位、双线抉择、群聚宫廷与单牌/standard保留', async () => {
    const clusterDecisionCards = [
      { id: 23, reversed: false }, // 权杖王牌(火)
      { id: 37, reversed: true },  // 圣杯王牌(水)
      { id: 33, reversed: false }, // 权杖侍从(火)
      { id: 47, reversed: false }, // 圣杯侍从(水)
      { id: 12, reversed: false }, // 正义(风·大阿卡纳)
      { id: 10, reversed: true },  // 隐士(土·大阿卡纳)
    ];

    for (const { topic, question } of TOPIC_CASES) {
      const res = await calculate('tarot', {
        question,
        currentTime: NOW,
        tarot: { spread: 'decision', manualCards: clusterDecisionCards },
      });
      const text = res.prompt.text;
      const block = extractBlock(text, '【塔罗占事专轴·');
      assertSafeWestBlock(`塔罗·${topic}`, block, `【塔罗占事专轴·${topic}】`, topic === '健康');
      assert.ok(text.indexOf('【元素尊贵与牌阶群聚】') < text.indexOf('【塔罗占事专轴·'), '须插入在【元素尊贵与牌阶群聚】之后');
      assert.match(block, /双线对照：现状[^\n]*A线\[[^\n]*\] vs B线\[[^\n]*\]；独立建议/u);
      assert.match(block, /宫廷人物牵涉 2 张/u);
      assert.match(block, /同数2张王牌/u);
      if (topic === '求财' || topic === '健康') {
        assert.match(block, /已由大阿卡纳占星土元素补位（隐士）/u);
      }
      if (topic === '抉择') {
        assert.match(block, /已由大阿卡纳占星风元素补位（正义）/u);
      }
    }

    const singleRes = await calculate('tarot', {
      question: '当前这份工作晋升机会怎么样？',
      currentTime: NOW,
      tarot: { spread: 'single', manualCards: [{ id: 5, reversed: false }] },
    });
    const singleBlock = extractBlock(singleRes.prompt.text, '【塔罗占事专轴·事业】');
    assert.match(singleBlock, /单牌无邻位元素尊贵夹克/u);
    assert.match(singleBlock, /主题关键大阿卡纳命中 当前指引·皇帝/u);
  });

  test('雷诺曼 代表性占事专轴检索征象牌落位、左右紧邻、固定组合与镜像，并处理未出征象牌与多牌阵', async () => {
    const nineCards = [1, 24, 25, 34, 35, 14, 19, 5, 33]; // 含多主题征象牌与固定组合
    for (const { topic, question } of TOPIC_CASES) {
      const res = await calculate('lenormand', {
        question,
        currentTime: NOW,
        lenormand: { spread: 'nine', manualCardIds: nineCards },
        prompt: { topicId: ({ 求财: 'wealth', 健康: 'health', 抉择: undefined } as const)[topic], schools: ['combination'] },
      });
      const text = res.prompt.text;
      const block = extractBlock(text, '【雷诺曼占事专轴·');
      assertSafeWestBlock(`雷诺曼·${topic}`, block, `【雷诺曼占事专轴·${topic}】`, topic === '健康');
      assert.ok(text.indexOf('【布局关系】') < text.indexOf('【雷诺曼占事专轴·'), '须插入在【布局关系】之后');
      if (topic !== '抉择') assert.ok(text.indexOf('【雷诺曼占事专轴·') < text.indexOf('【解读选择】'), '须插入在【解读选择】之前');
      else assert.doesNotMatch(text, /【解读选择】/u);
      assert.match(block, /九宫轴心：中心锚/u);
    }

    // 3张牌命中固定组合 心#24+戒指#25 与 首尾镜像
    const threeHit = await calculate('lenormand', {
      question: '这段感情未来会稳定吗？',
      currentTime: NOW,
      lenormand: { spread: 'three', manualCardIds: [24, 25, 4] },
    });
    const threeBlock = extractBlock(threeHit.prompt.text, '【雷诺曼占事专轴·感情】');
    assert.match(threeBlock, /右邻戒指/u);
    assert.match(threeBlock, /触发固定组合：心\+戒指/u);
    assert.match(threeBlock, /首尾镜像：心↔房子/u);

    // 未抽中征象牌时的降级聚焦（健康：树#5/棺材#8 未出现）
    const missFive = await calculate('lenormand', {
      question: '最近身体一直疲惫，健康情况如何？',
      currentTime: NOW,
      lenormand: { spread: 'five', manualCardIds: [1, 2, 16, 18, 31] },
    });
    const missBlock = extractBlock(missFive.prompt.text, '【雷诺曼占事专轴·健康】');
    assert.match(missBlock, /本阵未抽中对应核心征象牌（#5树\/#8棺材）/u);
    assert.match(missBlock, /中心枢纽：隐藏因素·#16星星/u);
    assert.match(missBlock, /外层镜像：骑士↔太阳/u);

    // 单牌与大桌（GT）验证
    const singleRes = await calculate('lenormand', {
      question: '这次短途出差顺利吗？',
      currentTime: NOW,
      lenormand: { spread: 'single', manualCardIds: [3] },
    });
    assert.match(extractBlock(singleRes.prompt.text, '【雷诺曼占事专轴·出行】'), /#3船\([^)]*无左右紧邻/u);

    const gtIds = Array.from({ length: 36 }, (_, i) => i + 1);
    const gtRes = await calculate('lenormand', {
      question: '今年事业晋升前景如何？',
      currentTime: NOW,
      lenormand: { spread: 'grandTableau', manualCardIds: gtIds },
    });
    assert.match(extractBlock(gtRes.prompt.text, '【雷诺曼占事专轴·事业】'), /#35锚[^；]*落锚宫/u);
  });

  test('卢恩 代表性占事专轴联动埃特重心、对称默克位、元素张力与牌位递进', async () => {
    const fiveRunes = [
      { id: 'fehu', reversed: false },     // 弗雷 火
      { id: 'isa', reversed: false },      // 海姆达尔 冰 对称不可逆
      { id: 'tiwaz', reversed: true },     // 提尔 风 逆位
      { id: 'othala', reversed: false },   // 提尔 土
      { id: 'sowilo', reversed: false },   // 海姆达尔 光/火 对称不可逆
    ];

    for (const { topic, question } of TOPIC_CASES) {
      const res = await calculate('runes', {
        question,
        currentTime: NOW,
        runes: { spread: 'five', manualRunes: fiveRunes },
      });
      const text = res.prompt.text;
      const block = extractBlock(text, '【卢恩占事专轴·');
      assertSafeWestBlock(`卢恩·${topic}`, block, `【卢恩占事专轴·${topic}】`, topic === '健康');
      assert.ok(text.indexOf('【符阵结构与抽符明细】') < text.indexOf('【卢恩占事专轴·'), '须插入在【符阵结构与抽符明细】之后');
      assert.match(block, /对称不可逆默克位警戒：Isa/u);
      assert.match(block, /逆位警示：深层根源·Tiwaz/u);
      assert.match(block, /火与冰水相激/u);
      assert.match(block, /五符流向/u);
    }

    const singleRune = await calculate('runes', {
      question: '昨晚家门钥匙和证件弄丢了，还能找回来吗？',
      currentTime: NOW,
      runes: { spread: 'single', manualRunes: [{ id: 'perthro', reversed: false }] },
    });
    assert.match(extractBlock(singleRune.prompt.text, '【卢恩占事专轴·失物】'), /核心符文命中：核心启示·ᛈPerthro/u);
  });

  test('三大西洋牌阵引擎 reprompt 快照完全一致且不污染保存数据', async () => {
    const tarotQ = '合作项目与资金回报如何？';
    const lenQ = '买房装修家宅安稳吗？';
    const runeQ = '官司维权胜诉把持方向如何？';

    const [t1, l1, r1] = await Promise.all([
      calculate('tarot', { question: tarotQ, currentTime: NOW, tarot: { spread: 'three', manualCards: [{ id: 11, reversed: false }, { id: 65, reversed: false }, { id: 20, reversed: false }] } }),
      calculate('lenormand', { question: lenQ, currentTime: NOW, lenormand: { spread: 'three', manualCardIds: [4, 17, 31] } }),
      calculate('runes', { question: runeQ, currentTime: NOW, runes: { spread: 'three', manualRunes: [{ id: 'tiwaz', reversed: false }, { id: 'ansuz', reversed: false }, { id: 'algiz', reversed: false }] } }),
    ]);

    const [t2, l2, r2] = await Promise.all([
      reprompt({ method: 'tarot', result: structuredClone(t1), question: tarotQ, currentTime: NOW }),
      reprompt({ method: 'lenormand', result: structuredClone(l1), question: lenQ, currentTime: NOW }),
      reprompt({ method: 'runes', result: structuredClone(r1), question: runeQ, currentTime: NOW }),
    ]);

    assert.equal(t2.prompt.text, t1.prompt.text);
    assert.equal(l2.prompt.text, l1.prompt.text);
    assert.equal(r2.prompt.text, r1.prompt.text);

    // 同快照追问不同占事主题时仅渲染期切换专轴
    const tSwitch = await reprompt({ method: 'tarot', result: structuredClone(t1), question: '这段感情未来走向如何？', currentTime: NOW });
    assert.match(tSwitch.prompt.text, /【塔罗占事专轴·感情】/u);
  });
});

describe("runes", () => {
  test('卢恩符文：24 符完整且 9 枚对称符文任何随机条件下均严禁逆位', () => {
    assert.equal(ELDER_FUTHARK_RUNES.length, 24);
    assert.equal(NON_REVERSIBLE_RUNE_IDS.size, 9);

    // 强制样本全部倾向逆位 (< 0.5)，验证 9 枚不可逆符文仍全部为 reversed: false
    const forceLowRng = () => 0.1;
    const fullSet = calculateRunesData(
      {
        spread: 'nine',
        allowReversed: true,
        manualRunes: ELDER_FUTHARK_RUNES.slice(0, 9).map((r) => ({ id: r.id, reversed: r.reversible })),
      },
      '2026-06-15T04:00:00Z',
    );
    assert.equal(fullSet.drawn.length, 9);

    // 测试随机抽取多次，确认对称符文永不逆位
    for (let offset = 0; offset < 24; offset++) {
      let step = 0;
      const draw = calculateRunesData(
        { spread: 'nine', allowReversed: true },
        '2026-06-15T04:00:00Z',
        () => {
          step += 1;
          return step <= 24 ? forceLowRng() : ((step + offset) % 24) / 24;
        },
      );
      for (const d of draw.drawn) {
        if (NON_REVERSIBLE_RUNE_IDS.has(d.rune.id)) {
          assert.equal(d.reversed, false, `${d.rune.id} 为对称符文，禁止逆位`);
          assert.equal(d.orientationLabel, '正向（对称无逆位）');
        } else {
          assert.equal(d.reversed, true);
        }
      }
    }
  });

  test('卢恩符文：手工校验、reprompt 防篡改（严禁伪造不可逆符逆位）与 Worker HTTP/MCP', async () => {
    // 对称符文禁止手工设为 reversed: true
    await assert.rejects(
      () =>
        calculate('runes', {
          question: '项目进展如何？',
          runes: { spread: 'single', manualRunes: [{ id: 'isa', reversed: true }] },
        }),
      /无逆位/,
    );

    // 重复录入同一符文拒绝
    await assert.rejects(
      () =>
        calculate('runes', {
          question: '项目进展如何？',
          runes: {
            spread: 'three',
            manualRunes: [
              { id: 'fehu', reversed: false },
              { id: 'fehu', reversed: true },
              { id: 'ansuz', reversed: false },
            ],
          },
        }),
      /重复/,
    );

    const input = {
      question: '当前推进卡点与破局动作是什么？',
      runes: {
        spread: 'three' as const,
        threeMode: 'situation' as const,
        manualRunes: [
          { id: 'fehu', reversed: false },
          { id: 'isa', reversed: false },
          { id: 'thurisaz', reversed: true },
        ],
      },
      prompt: { schools: ['elder-futhark' as const] },
    };
    const res = await calculate('runes', input);
    assert.equal(res.data.drawn.length, 3);
    assert.match(res.prompt.text, /【符阵结构与抽符明细】/);

    const saved = JSON.parse(JSON.stringify(res));
    const next = await reprompt({
      method: 'runes',
      result: saved,
      question: '从三埃特角度补充分析',
      prompt: { schools: ['aettir'] },
    });
    assert.match(next.prompt.text, /三埃特与元素流变派/);
    assert.notEqual(next.prompt.text, res.prompt.text);

    // 篡改对称符 isa 为 reversed: true，必须在 reprompt 阶段拦截
    const forged = JSON.parse(JSON.stringify(res));
    forged.data.drawn[1].reversed = true;
    await assert.rejects(
      () => reprompt({ method: 'runes', result: forged, question: '追问' }),
      /禁止伪造/,
    );

    // 篡改非法 ID 拦截
    const badId = JSON.parse(JSON.stringify(res));
    badId.data.drawn[0].rune.id = 'nonexistent';
    await assert.rejects(
      () => reprompt({ method: 'runes', result: badId, question: '追问' }),
      /非法卢恩符文/,
    );

    await checkWorkerCalculation('runes', input);

    // selectionMode: 'interactive' 正确透传抽符方式，且禁止不传 manualRunes 时单独携带 selectionMode
    const interactiveRes = await calculate('runes', {
      question: '逐张抽符测试',
      runes: {
        spread: 'single',
        selectionMode: 'interactive',
        manualRunes: [{ id: 'fehu', reversed: false }],
      },
    });
    assert.equal(interactiveRes.data.drawMethod, '界面逐张亲手抽符');

    await assert.rejects(
      () =>
        calculate('runes', {
          question: '非法只传 selectionMode',
          runes: { spread: 'single', selectionMode: 'interactive' },
        }),
      /必须提供符文/,
    );
  });

  test('保存的卢恩快照校验设置、资料完整性与正逆位约束', async () => {
    const result = await calculate('runes', { question: '如何推进', currentTime: '2026-04-01T00:00:00Z', runes: {
      spread: 'three', threeMode: 'situation', allowReversed: false,
      manualRunes: [{ id: 'fehu' }, { id: 'uruz' }, { id: 'thurisaz' }],
    } });
    for (const change of [
      (data) => { data.drawn[0].reversed = true; },
      (data) => { data.spread = 'unknown'; },
      (data) => { data.allowReversed = 'false'; },
      (data) => { data.drawn.pop(); },
      (data) => { data.drawn[1] = data.drawn[0]; },
      (data) => { data.drawn[0].rune.keywords.push('伪造'); },
      (data) => { data.drawn[0].positionIndex = 4; },
      (data) => { data.threeMode = 'unknown'; },
      (data) => { data.limitations = null; },
      (data) => { data.drawMethod = '伪造'; },
      (data) => { data.timestamp += 1; },
    ]) {
      const forged = JSON.parse(JSON.stringify(result));
      change(forged.data);
      await assert.rejects(() => reprompt({ method: 'runes', result: forged, question: '追问' }), /结构与资料一致性校验失败|盘面资料 \/ (?:allowReversed|spreadType|spreadName|drawMethod|runes|timestamp|threeMode)/);
    }
  });


  test('历史无逆位口径禁止同时启用 allowReversed: true', async () => {
    await assert.rejects(() => calculate('runes', {
      question: '互斥参数校验',
      runes: { spread: 'single', orientationMode: 'historical-upright', allowReversed: true },
    }), /历史无逆位口径不可同时启用 allowReversed/);
  });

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
});

describe("ziwei cards", () => {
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
    assert.equal(ziweiCardsInput.safeParse({ question, ziweiCards: { manualCardIds: ['ziwei', ' ziwei ', 'tianji'] } }).success, false);
    await assert.rejects(ziweiCards({ question, ziweiCards: { manualCardIds: ['ziwei', ' ziwei ', 'tianji'] } }, NOW, () => 0), /不可重复/);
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
    assert.equal(ziweiCardsInput.safeParse({ question, ziweiCards: { spread: 'three', manualCardIds: ['ziwei', 'ziwei', 'tianji'] } }).success, false);
    assert.equal(ziweiCardsInput.safeParse({ question, ziweiCards: { spread: 'single', selectionMode: 'manual', manualCardIds: [] } }).success, false);
    assert.equal(yapaiInput.safeParse({ question, yapai: { spread: 'classic-three', manualTileIds: [1, 1, 2] } }).success, false);
    assert.equal(tarotInput.safeParse({ question, tarot: { spread: 'three', manualCards: [{ id: 1, reversed: false }, { id: 1, reversed: true }, { id: 2, reversed: false }] } }).success, false);
    assert.equal(tarotInput.safeParse({ question, tarot: { spread: 'single', selectionMode: 'manual', manualCards: [] } }).success, false);
    assert.equal(lenormandInput.safeParse({ question, lenormand: { spread: 'three', manualCardIds: [1, 1, 2] } }).success, false);
    assert.equal(lenormandInput.safeParse({ question, lenormand: { spread: 'single', selectionMode: 'manual', manualCardIds: [] } }).success, false);
    assert.equal(huangjiInput.safeParse({ question, huangji: { mode: 'six-day', dateTime: '2026-06-15T12:00:00', calendarModel: 'six-day-seven-part', timeZoneId: '   ' } }).success, false);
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
      assert.match(followup.text, /最大的阻力是什么？/);
      assert.match(followup.text, /星情主辅制化派/);
      assert.match(followup.text, siHuaStem ? /四化天干：甲（手定）/ : /四化天干：癸（占日干）/);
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
    assert.deepEqual(result.data.elementFlow.counts, { 相生: 5, 相克: 1, 比和: 1 });
    assert.deepEqual(result.data.elementFlow.links[0], { from: '根基', to: '阵眼', relation: '相生', elements: ['木', '火'] });
    assert.deepEqual(result.data.elementFlow.mainControls, ['火克金']);
    assert.match(result.prompt.text, /主克：火克金/);
    const saved = structuredClone(result.data);
    saved.elementFlow.counts.相克++;
    await assert.rejects(promptForSavedZiweiCards(saved, question, undefined, LATER), /防篡改校验失败/);
  });
});

describe("seasonal and card boundaries", () => {
  function stubCrypto(t: TestContext, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, 'crypto', before);
      else Reflect.deleteProperty(globalThis, 'crypto');
    });
  }

  test("三山圣筶在改历前统一采用外推格里历", async () => {
    const input = {
      question: '古历筶象如何？',
      divinationTime: '1582-10-04T04:00:00.000Z',
      sanshanShengbei: {
        method: 'manual' as const,
        casts: ['sacred', 'yin', 'sacred', 'yin'] as ['sacred', 'yin', 'sacred', 'yin'],
      },
    };
    const current = await calculate('sanshan-shengbei', input);
    const currentData = current.data as {
      ganzhi: { year: string; month: string; day: string; hour: string };
      solarTerm: { nextJieName: string; nextJieBeijing: string; nextJieTimestamp: number };
      timeBasis?: unknown;
    };
    assert.equal(currentData.ganzhi.day, '癸亥');
    assert.equal(currentData.solarTerm.nextJieName, '寒露');
    assert.equal(currentData.solarTerm.nextJieBeijing, '1582-10-09T01:18:40');
    assert.equal(currentData.solarTerm.nextJieTimestamp, Date.parse('1582-10-09T01:18:40+08:00'));
  });

  test('非安全上下文缺少 crypto.subtle 时牙牌纯 JS SHA-256 兜底与原生摘要逐字节一致且支持跨环境追问', async (t) => {
    const currentTime = '2026-12-01T01:00:00.000Z';
    const manualInput = {
      question: '今天推进是否顺利？',
      currentTime,
      yapai: { spread: 'single-set' as const, manualTileIds: [1, 2, 3], selectionMode: 'manual' as const },
    };
    const nativeManual = await calculate('yapai', manualInput);
    const nativeData = nativeManual.data as { integrity: string; tiles: Array<{ id: number }> };
    assert.match(nativeData.integrity, /^[0-9a-f]{64}$/);

    const originalCrypto = globalThis.crypto;
    stubCrypto(t, { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) });

    const fallbackManual = await calculate('yapai', manualInput);
    const fallbackData = fallbackManual.data as typeof nativeData;
    assert.equal(fallbackData.integrity, nativeData.integrity);

    const fallbackRandom = await calculate('yapai', {
      question: '随机抽牌能否执行？',
      currentTime,
      yapai: { spread: 'single-set' as const },
    });
    assert.match((fallbackRandom.data as typeof nativeData).integrity, /^[0-9a-f]{64}$/);

    assert.ok((await reprompt({ method: 'yapai', result: fallbackManual, question: '追问手动牌阵' })).prompt.text.includes('【问题】'));
    assert.ok((await reprompt({ method: 'yapai', result: fallbackRandom, question: '追问随机牌阵' })).prompt.text.includes('【问题】'));

    const tampered = JSON.parse(JSON.stringify(fallbackManual)) as { data: typeof nativeData };
    tampered.data.tiles[0]!.id = 4;
    await assert.rejects(() => reprompt({
      method: 'yapai',
      result: tampered,
      question: '追问',
    }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });

  const NOW = '2026-11-08T06:20:00Z';

  const TOPIC_CASES = [
    ['shiye', '今年换工作跳槽升职有机会吗？', '事业'],
    ['caifu', '这笔投资理财能否盈利回款？', '求财'],
    ['guaishen', '最近总是失眠乏力健康运势如何？', '健康'],
  ] as const;

  const GENERIC_QUESTIONS = ['', '   ', '此事走势如何？', '接下来怎样推进？'];

  test('五项引擎：空问句或纯通用问句严禁输出占事专轴', async () => {
    const zw = await calculate('ziwei-cards', {
      question: '此事走势如何？',
      currentTime: NOW,
      ziweiCards: { spread: 'three', manualCardIds: ['ziwei', 'tianji', 'taiyang'] },
    });
    const yp = await calculate('yapai', {
      question: '此事走势如何？',
      currentTime: NOW,
      yapai: { spread: 'classic-three', manualTileIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    });
    const ssgw = await calculate('ssgw', {
      question: '此事走势如何？',
      currentTime: NOW,
      ssgw: { method: 'manual', number: 1 },
    });
    const sb = await calculate('sanshan-shengbei', {
      question: '此事走势如何？',
      currentTime: NOW,
      sanshanShengbei: { method: 'manual', casts: ['sacred', 'laugh', 'yin', 'sacred'], recasts: [{ slot: 1, throws: ['sacred'] }] },
    });
    const zgSign = await calculate('zhuge', {
      question: '此事走势如何？',
      currentTime: NOW,
      zhuge: { method: 'text', text: '定乾坤' },
    });
    const zgCoins = await calculate('zhuge', {
      question: '此事走势如何？',
      currentTime: NOW,
      zhuge: { method: 'coins', pattern: '10101' },
    });

    for (const res of [zw, yp, ssgw, sb, zgSign, zgCoins]) {
      assert.doesNotMatch(res.prompt.text, /占事专轴/);
    }
    for (const q of GENERIC_QUESTIONS) {
      assert.equal(buildZiweiCardsTopicFocus(zw.data, q), '');
      assert.equal(buildYapaiTopicFocus(yp.data, q), '');
      assert.equal(buildSsgwTopicFocus(ssgw.data, q), '');
      assert.equal(buildSanshanTopicFocus(sb.data, q), '');
      assert.equal(buildZhugeTopicFocus(zgSign.data, q), '');
      assert.equal(buildZhugeTopicFocus(zgCoins.data, q), '');
    }
  });

  test('牌签主题切换保留求财专轴和非医疗提示', async () => {
    const zwBase = await calculate('ziwei-cards', {
      question: TOPIC_CASES[0][1],
      currentTime: NOW,
      ziweiCards: { spread: 'five', manualCardIds: ['ziwei', 'wuqu', 'wenchang', 'tianyue', 'tianma'] },
    });
    const ypBase = await calculate('yapai', {
      question: TOPIC_CASES[0][1],
      currentTime: NOW,
      yapai: { spread: 'classic-three', manualTileIds: [1, 2, 15, 7, 11, 23, 31, 32, 25] },
    });
    const ssgwBase = await calculate('ssgw', {
      question: TOPIC_CASES[0][1],
      currentTime: NOW,
      ssgw: { method: 'manual', number: 1 },
    });
    const sbBase = await calculate('sanshan-shengbei', {
      question: TOPIC_CASES[0][1],
      currentTime: NOW,
      sanshanShengbei: { method: 'manual', casts: ['sacred', 'laugh', 'yin', 'sacred'], recasts: [{ slot: 1, throws: ['sacred'] }] },
    });
    const zgTextBase = await calculate('zhuge', {
      question: TOPIC_CASES[0][1],
      currentTime: NOW,
      zhuge: { method: 'text', text: '定乾坤' },
    });
    const zgCoinsBase = await calculate('zhuge', {
      question: TOPIC_CASES[0][1],
      currentTime: NOW,
      zhuge: { method: 'coins', pattern: '10101' },
    });

    for (const [topic, q, title] of TOPIC_CASES) {
      const zwBlock = buildZiweiCardsTopicFocus(zwBase.data, q);
      const ypBlock = buildYapaiTopicFocus(ypBase.data, q);
      const ssgwBlock = buildSsgwTopicFocus(ssgwBase.data, q);
      const sbBlock = buildSanshanTopicFocus(sbBase.data, q);
      const zgTextBlock = buildZhugeTopicFocus(zgTextBase.data, q);
      const zgCoinsBlock = buildZhugeTopicFocus(zgCoinsBase.data, q);

      assert.match(zwBlock, new RegExp(`【紫微牌占事专轴·${title}】`));
      assert.match(ypBlock, new RegExp(`【牙牌占事专轴·${title}】`));
      assert.match(ssgwBlock, new RegExp(`【三山灵签占事专轴·${title}】`));
      assert.match(sbBlock, new RegExp(`【三山圣筶占事专轴·${title}】`));
      assert.match(zgTextBlock, new RegExp(`【诸葛占事专轴·${title}】`));
      assert.match(zgCoinsBlock, new RegExp(`【诸葛占事专轴·${title}】`));
      assert.doesNotMatch(sbBlock, /借贷|合同|审批|时间表|(?:神明|国王|大王|二王|三王)(?:受克|被克|被制|死绝|入墓)/);

      if (topic === 'guaishen') {
        for (const block of [zwBlock, ypBlock, ssgwBlock, sbBlock, zgTextBlock, zgCoinsBlock]) {
          assert.match(block, /非医疗诊断/);
        }
      }
    }

    for (const [method, saved] of [
      ['ziwei-cards', zwBase],
      ['yapai', ypBase],
      ['ssgw', ssgwBase],
      ['sanshan-shengbei', sbBase],
      ['zhuge', zgTextBase],
      ['zhuge', zgCoinsBase],
    ] as const) {
      const follow = await reprompt({
        method,
        result: JSON.parse(JSON.stringify(saved)),
        question: TOPIC_CASES[1][1],
        currentTime: NOW,
      });
      assert.match(follow.prompt.text, /占事专轴·求财/);
    }
  });

  test('紫微牌专轴：吉星落阻力位警示、抉择双线对照、四化与五行流向及插入位置', async () => {
    const fiveRes = await calculate('ziwei-cards', {
      question: '今年事业晋升和贵人支持如何？',
      currentTime: NOW,
      ziweiCards: { spread: 'five', siHuaStem: '甲', manualCardIds: ['ziwei', 'tianxiang', 'taiyang', 'tianyue', 'qingyang'] },
    });
    assert.match(fiveRes.prompt.text, /【紫微牌占事专轴·事业】/);
    assert.match(fiveRes.prompt.text, /阻力·天钺\(落阻力位，防原象转为隐性代价或过度依赖\)/);
    assert.match(fiveRes.prompt.text, /甲干四化命中：阻力·太阳\[化忌\]|甲干四化未直接落入本阵牌面|甲干四化命中：助力·太阳\[化忌\]/);
    const idxComb = fiveRes.prompt.text.indexOf('【经典组合与制衡】');
    const idxTopic = fiveRes.prompt.text.indexOf('【紫微牌占事专轴·事业】');
    assert.ok(idxComb >= 0 && idxTopic > idxComb);

    const decisionRes = await calculate('ziwei-cards', {
      question: '现在纠结犹豫，到底该选哪个方案做决定？',
      currentTime: NOW,
      ziweiCards: { spread: 'decision', manualCardIds: ['ziwei', 'tianji', 'tuoluo', 'pojun', 'lucun'] },
    });
    assert.match(decisionRes.prompt.text, /【紫微牌占事专轴·抉择】/);
    assert.match(decisionRes.prompt.text, /双线对照：甲案：机会天机/);
    assert.match(decisionRes.prompt.text, /乙案：机会破军/);
  });

  test('牙牌专轴：古法三轮开数含零开、文武比例、红黑点、副内对子/合十/杠与插入位置', async () => {
    const ordered = YAPAI_TILES.map(({ id }) => id);
    const fullRes = await calculate('yapai', {
      question: '这笔投资理财能否盈利回款？',
      currentTime: NOW,
      yapai: { spread: 'classical-full', manualTileIds: [...ordered, ...ordered, ...ordered] },
    });
    assert.match(fullRes.prompt.text, /【牙牌占事专轴·求财】/);
    assert.match(fullRes.prompt.text, /第1轮/);
    const idxGroups = fullRes.prompt.text.indexOf('【三轮牌面】');
    const idxTopic = fullRes.prompt.text.indexOf('【牙牌占事专轴·求财】');
    assert.ok(idxGroups >= 0 && idxTopic > idxGroups);

    const pairRes = await calculate('yapai', {
      question: '我和对象的感情姻缘能修成正果吗？',
      currentTime: NOW,
      yapai: { spread: 'pair', manualTileIds: [1, 25] }, // 天牌(12) + 杂八A(8) = 天杠 + 合十
    });
    assert.match(pairRes.prompt.text, /【牙牌占事专轴·感情】/);
    assert.match(pairRes.prompt.text, /天杠.*合十|合十/);

    const threeRes = await calculate('yapai', {
      question: '今年换工作跳槽升职有机会吗？',
      currentTime: NOW,
      yapai: { spread: 'classic-three', manualTileIds: [1, 2, 15, 7, 11, 23, 31, 32, 25] },
    });
    assert.match(threeRes.prompt.text, /文武比/);
    assert.match(threeRes.prompt.text, /朱\d+黑\d+/);
    assert.match(threeRes.prompt.text, /见(?:天牌文对|至尊对)/);
  });

  test('三山灵签、三山圣筶、诸葛神数（汉字/数字/铜钱）：实盘字段精准联动与插入位置', async () => {
    const ssgwWealth = await calculate('ssgw', {
      question: '这笔投资理财能否盈利回款？',
      currentTime: NOW,
      ssgw: { method: 'manual', number: 1 },
    });
    assert.match(ssgwWealth.prompt.text, /分类实盘命中：[^\n]*「求财」/);
    assert.ok(ssgwWealth.prompt.text.indexOf('【三山灵签占事专轴·求财】') > ssgwWealth.prompt.text.indexOf('【分类解说辅助资料】'));

    const ssgwLost = await calculate('ssgw', {
      question: '家里钥匙和钱包丢了能找回来吗？',
      currentTime: NOW,
      ssgw: { method: 'manual', number: 1 },
    });
    assert.match(ssgwLost.prompt.text, /第1签未单列「失物」分类键，依签诗与核心寓意落位/);

    const sbRes = await calculate('sanshan-shengbei', {
      question: '今年换工作跳槽升职有机会吗？',
      currentTime: NOW,
      sanshanShengbei: { method: 'manual', casts: ['sacred', 'laugh', 'yin', 'sacred'], recasts: [{ slot: 1, throws: ['sacred'] }] },
    });
    assert.match(sbRes.prompt.text, /【三山圣筶占事专轴·事业】/);
    assert.match(sbRes.prompt.text, /圣位落点：主参 独山位/);
    assert.match(sbRes.prompt.text, /阴阳消长：本局第\d+局\(衡平1\)→之局第\d+局\(衡平2\)/);
    assert.ok(sbRes.prompt.text.indexOf('【三山圣筶占事专轴·事业】') > sbRes.prompt.text.indexOf('【营盘与观察窗】'));

    const zgNum = await calculate('zhuge', {
      question: '今年考研上岸考试成绩如何？',
      currentTime: NOW,
      zhuge: { method: 'numbers', numbers: [3, 6, 8] },
    });
    assert.match(zgNum.prompt.text, /【诸葛占事专轴·学业】/);
    assert.match(zgNum.prompt.text, /第368签｜尾数五行\(/);
    assert.match(zgNum.prompt.text, /第2爻动/);
    assert.ok(zgNum.prompt.text.indexOf('【诸葛占事专轴·学业】') > zgNum.prompt.text.indexOf('【辅助解说】'));

    const zgCoin = await calculate('zhuge', {
      question: '下周出差坐飞机去外地旅游顺利吗？',
      currentTime: NOW,
      zhuge: { method: 'coins', pattern: '11111' },
    });
    assert.match(zgCoin.prompt.text, /【诸葛占事专轴·出行】/);
    assert.match(zgCoin.prompt.text, /五钱卦象：第1卦「星震卦」（上上/);
    assert.ok(zgCoin.prompt.text.indexOf('【诸葛占事专轴·出行】') > zgCoin.prompt.text.indexOf('【辅助释义】'));
  });
});
