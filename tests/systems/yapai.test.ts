import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { drawNext } from '../../src/interactive';
import { yapaiInput } from '../../src/schemas/divination';
import {
  evaluateYapaiPair, evaluateYapaiTriplet, promptForSavedYapai, yapai, YAPAI_SPREADS, YAPAI_TILES,
  type YapaiData, type YapaiTile,
} from '../../src/systems/yapai';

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
  await assert.rejects(() => promptForSavedYapai(saved, question, undefined, now), /防篡改校验失败/);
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
  await assert.rejects(yapai(yapaiInput.parse(request([1, 1])), now), /重复/);
  await assert.rejects(yapai(yapaiInput.parse(request([1, 2, 3])), now), /需要 2 张/);
  assert.equal(yapaiInput.safeParse({ question, yapai: { selectionMode: 'interactive' } }).success, false);
  await assert.rejects(yapai(request([1, 2]), 'now'), /抽牌时间无效/);
});

test('追问接受 JSON 往返后的三种牌阵并保留原抽牌时间', async () => {
  const later = '2026-12-01T08:00:00.000Z';
  for (const spread of ['classic-three', 'single-set', 'pair'] as const) {
    const { data } = await yapai(yapaiInput.parse({ question, yapai: { spread } }), now, () => 0);
    const prompt = await promptForSavedYapai(JSON.parse(JSON.stringify(data)), '下一步应看什么？', { schools: ['fushu'] }, later);
    assert.ok(prompt.text.includes(YAPAI_SPREADS[spread].nameZh));
    assert.ok(prompt.text.includes(now));
    assert.ok(prompt.text.includes(later));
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
      await assert.rejects(promptForSavedYapai(tampered, question, undefined, now), /防篡改校验失败/);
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
  assert.match((await promptForSavedYapai(saved, question, undefined, now)).text, /杂五对/);
  saved.groups[2].result.sets[0].openings++;
  await assert.rejects(promptForSavedYapai(saved, question, undefined, now), /防篡改校验失败/);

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
  assert.match((await promptForSavedYapai(selected.data, question, undefined, now)).text, /杂九对/);
});
