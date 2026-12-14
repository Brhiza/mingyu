import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { webExamples } from '../../src/web/web-examples';
import { addedBranchLines, absentBranchHeaders, branchReplacements, formatRangeWindow } from '../../src/systems/shared/range/branch-prompt';
import { detectCompositePatterns, scoreAstrolabeSynastry } from '../../src/systems/astrolabe-synastry';

const question = '请列出依据';
const currentTime = '2026-06-15T04:00:00Z';
const common = { question, currentTime };
const timeZoneId = 'America/New_York';

test('宿曜真宿按参考日的民用正午取月，不能沿用出生时的冬季偏移', async () => {
  const birth = { year: 1990, month: 1, day: 10, hour: 12, minute: 0, timeZoneId };
  const input = { ...common, targetDate: { year: 2026, month: 7, day: 15 }, prompt: { schools: ['sidereal'] } };
  const zone = await calculate('suyao', { ...input, person1: birth });
  const winter = await calculate('suyao', { ...input, person1: { ...birth, timezone: -5 } });
  assert.equal(zone.data.person1.utcDateTime, winter.data.person1.utcDateTime);
  assert.ok(zone.prompt.text === winter.prompt.text);
  assert.match(winter.prompt.text, /命主所在时区民用正午/);
  await assert.rejects(calculate('suyao', { ...input, person1: { ...birth, timezone: -4 } }));
});

test('卜卦纽约午夜仍在前一民用日日出起算的夜间行星时，成相时间同步换区', async () => {
  const result = await calculate('horary', { ...common, divinationTime: currentTime, horary: { latitude: 40.7, longitude: -74, timeZoneId } });
  const hour = result.data.planetaryHour!;
  assert.equal(hour.dayRuler, 'sun');
  assert.equal(hour.hour, 17);
  assert.equal(hour.ruler, 'mercury');
  assert.match(result.prompt.text, /起卦 2026-06-15 00:00:00（America\/New_York）/);
  assert.match(result.prompt.text, /夜段 · 日出起第 17 行星时，时主水星、日主太阳.*2026-06-14 23:27:.* 至 2026-06-15 00:11:/);
  assert.match(result.prompt.text, /成相 2026-06-14 22:54:\d\d（America\/New_York）/);
  assert.doesNotMatch(result.prompt.text, /月亮有传相/);
});

test('分支压缩不继承消失、替换或重排的行及缺失区块', () => {
  const base = ['甲', '乙', '乙'];
  for (const branch of [['甲', '乙'], ['甲', '乙', '丙'], ['乙', '乙', '甲']]) assert.equal(addedBranchLines(base, branch), null);
  assert.equal(branchReplacements(['甲', '乙'], ['甲']), null);
  assert.match(branchReplacements(['保留原句；调整旧句；保留末句'], ['保留原句；更新；保留末句'])!, /第1行第2句：更新/);
  assert.deepEqual(addedBranchLines(base, ['甲', '丙', '乙', '乙']), ['丙']);
  assert.match(absentBranchHeaders(['【甲】', '【乙】'], [{ header: '【甲】' }]), /未列乙，.*不可沿用/);
  const { span } = formatRangeWindow('2026-11-01T05:59:59Z', '2026-11-01T06:00:01Z', { timeZoneId });
  assert.match(span, /01:59:59.*UTC-04:00 至 .*01:00:01.*UTC-05:00/);
});

for (const method of ['astrolabe-range', 'qizheng-range'] as const) {
  test(method + ' 上海夏令时区间不按 UTC+08:00 展示', async () => {
    const result = await calculate(method, {
      ...common, birth: { year: 1989, month: 7, day: 12, hour: 19, minute: 25, second: 0, latitude: 31.2, longitude: 121.5, timeZoneId: 'Asia/Shanghai', timezone: 9 },
      range: { start: '1989-07-12T19:25:00+09:00', end: '1989-07-12T19:25:02+09:00' },
    });
    assert.equal(Date.parse(result.data.range.startUtc), Date.parse('1989-07-12T10:25:00Z'));
    assert.match(result.prompt.text, /19:25:00.*UTC\+09:00 至 .*19:25:02.*UTC\+09:00（不含终点），共 2 秒/);
  });
}

test('西洋合盘限一条相位时，评分、互容与组合盘格局仍可由完整结果复核', async () => {
  const run = (maxAspects: number) => calculate('astrolabe-synastry', {
    ...methodExamples['astrolabe-synastry'], ...common, options: { maxAspects },
  });
  const tiny = await run(1);
  const full = (await run(200)).data;
  const { data, prompt } = tiny;
  assert.equal(data.aspects.length, 1);
  assert.equal(data.composite!.aspects.length, 1);
  assert.equal(data.counts.matchedAspects, full.aspects.length);
  assert.ok(full.aspects.length > 1);
  assert.deepEqual(data.scores, scoreAstrolabeSynastry(full.aspects, full.receptions));
  assert.deepEqual(data.receptions, full.receptions);
  assert.ok(data.composite!.patterns.length > 0);
  assert.deepEqual(data.composite!.patterns, detectCompositePatterns(full.composite!.aspects));
  for (const pattern of data.composite!.patterns) assert.ok(prompt.text.includes(pattern));
  for (const term of ['返回 1 条', '全部命中 ' + full.aspects.length + ' 条', '综合 ' + full.scores.overall + '/100']) {
    assert.ok(prompt.text.includes(term), term);
  }
  const saved = JSON.parse(JSON.stringify(tiny));
  saved.data.scores.overall++;
  const rebuild = () => reprompt({ ...common, method: 'astrolabe-synastry', result: saved });
  await assert.rejects(rebuild());
  delete saved.data.scores;
  delete saved.data.composite.patterns;
  saved.data.limitations[2] = '守护互溶只判定不同古典七政交换入庙；单向接纳须伴随已命中相位，按入庙或曜升判断，基于全部命中相位而非截断列表。';
  await assert.rejects(rebuild());
  saved.data = structuredClone(data);
  assert.equal((await rebuild()).prompt.text, prompt.text);
});

test('玛雅双方均为闰日未知时间时保留四种组合，分别与 11 时和 12 时精确盘互证', async () => {
  const birth = (year: number, hour?: number) => ({ year, month: 2, day: 29, hour });
  const run = (a?: number, b?: number) => calculate('maya', { ...common, person1: birth(2000, a), person2: birth(1996, b) });
  const unknown = await run();
  const candidates = unknown.data.composite!.candidates!;
  assert.deepEqual(candidates.map(pair => pair.kin), [2, 3, 3, 4]);
  assert.equal((await run(12)).data.composite!.candidates!.length, 2);
  for (const [i, pair] of candidates.entries()) {
    const exact = (await run(i < 2 ? 11 : 12, i % 2 ? 12 : 11)).data;
    assert.deepEqual([pair.person1.kin, pair.person2.kin, pair.kin, pair.relationshipHints],
      [exact.kin, exact.composite!.partnerKin, exact.composite!.compositeKin, exact.composite!.relationshipHints]);
    assert.ok(unknown.prompt.text.includes('本命 Kin ' + exact.kin + ' 与流日合成 Kin ' + exact.dailyTransit.compositeKin));
    assert.ok(unknown.prompt.text.includes('→ 合盘 Kin ' + pair.kin + ' ' + pair.fullName));
  }
  assert.match(unknown.prompt.text, /闰日时辰未定/);
  const saved = JSON.parse(JSON.stringify(unknown));
  const rebuild = () => reprompt({ ...common, method: 'maya', result: saved });
  saved.data.composite.candidates[0].kin++;
  await assert.rejects(rebuild());
  delete saved.data.composite.candidates;
  await assert.rejects(rebuild());
  saved.data = structuredClone(unknown.data);
  assert.equal((await rebuild()).prompt.text, unknown.prompt.text);
});

test('数字能量重复夹数不额外配对，尾 0 和尾 5 仅影响末组权重', async () => {
  for (const [value, tailFactor] of [['12130', 0.5], ['1200135', 1.2]] as const) {
    const { data, prompt } = await calculate('number-energy', { ...common, value, purpose: 'phone' });
    assert.deepEqual(data.energyPairs.map(p => p.pair), ['12', '21', '13']);
    const score = Math.round(50 + 50 * (-1.2 * (1 + 2.5) + 2.5 * tailFactor) / (1 + 2.5 + 2.5 * tailFactor));
    assert.equal(data.magneticChain.positionWeightedScore, score);
    assert.ok(prompt.text.includes('位置加权净分 ' + score + '/100'));
    assert.ok(prompt.text.includes(data.formula));
    assert.match(prompt.text, /尾组权重再乘 0.5 或 1.2/);
  }
});

test('紫微牌跨区按北京公历日取四化，追问时不随参考日漂移', async () => {
  const method = 'ziwei-cards';
  const result = await calculate(method, {
    ...common, divinationTime: '2023-12-31T11:00:00-05:00',
    ziweiCards: { manualCardIds: ['pojun', 'lianzhen', 'taiyang'] },
  });
  assert.equal(result.data.siHuaStem, '甲');
  const again = await reprompt({ method, result, question, currentTime: '2027-01-21T12:00:00Z' });
  for (const text of [result.prompt.text, again.prompt.text]) {
    assert.match(text, /占日按北京时间 2024-01-01 取干，零时换日/);
    assert.match(text, /甲干四化：廉贞化禄·破军化权/);
  }
});

test('雷诺曼大桌主题征象取法与专轴共用，追问切换宫链，抉择两支不偏废', async () => {
  const method = 'lenormand';
  const result = await calculate(method, {
    currentTime, question: '学业考试如何？',
    lenormand: { spread: 'grandTableau', manualCardIds: Array.from({ length: 36 }, (_, i) => i + 1) },
  });
  const geometry = result.data.evidenceAnalysis.grandTableauGeometry!;
  for (const id of [26, 27, 33]) {
    assert.ok(geometry.indicators.some(card => card.id === id));
    assert.ok(result.prompt.text.includes('宫位链（' + result.data.cards[id - 1].name + '）'));
  }
  const again = await reprompt({ method, result, currentTime, question: '感情如何？' });
  assert.doesNotMatch(again.prompt.text, /宫位链（书）/);
  assert.match(again.prompt.text, /宫位链（百合）/);
  const decision = await calculate(method, {
    currentTime, question: '感情如何？',
    lenormand: { spread: 'decision', manualCardIds: [24, 1, 2, 3, 4, 25] },
  });
  const cards = decision.data.cards;
  for (const [index, tag] of [[1, '后接'], [2, '前接'], [3, '后接'], [4, '前接']] as const) {
    const card = cards[index]!;
    assert.ok(decision.prompt.text.includes(tag + card.position + '·' + card.name));
  }
});

test('印占合盘三个视角全部分项相同时明确三方同分', async () => {
  const birth = methodExamples.vedic.birth;
  const { data, prompt } = await calculate('vedic', { ...common, birth, birth2: birth });
  const { symmetric, p1_as_groom, p2_as_groom } = data.synastry!.perspectiveBreakdown;
  assert.deepEqual(symmetric, p1_as_groom);
  assert.deepEqual(symmetric, p2_as_groom);
  assert.ok(prompt.text.includes('同为 ' + symmetric.totalScore + ' 分，各分项一致'));
});

test('七政原四秒样例保留各分支月龄、变化及替换说明，符合原 3200 字预算', async () => {
  for (const question of ['范围差异', webExamples['qizheng-range'].question]) {
    const { data, prompt } = await calculate('qizheng-range', { ...webExamples['qizheng-range'], question, currentTime });
    assert.equal(data.branches.length, 2);
    assert.ok(prompt.text.length <= 3200, `qizheng-range length=${prompt.text.length}`);
    assert.deepEqual(prompt.text.match(/真实月龄[0-9.]+/g), data.branches.map(({ first }) =>
      '真实月龄' + first.moonPhase.trueMoonAgeDays.toFixed(1)));
    assert.match(prompt.text, /替换分支1对应行句/);
    assert.match(prompt.text, /天贵太阴.*落未兄弟/);
  }
});
