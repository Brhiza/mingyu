import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import worker from '../../src/worker';
import { formatNatalFlying } from '../../src/systems/ziwei-flying';
import { buildZiweiSynastryFlyingBalance } from '../../src/systems/ziwei-synastry';

const person1 = { name: '甲', gender: 'female', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } } as const;
const person2 = { name: '乙', gender: 'male', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } } as const;
const input = { question: '如何合作？', person1, person2, relationship: 'career', prompt: { schools: ['sanhe', 'sihua'] } } as const;

test('十二宫双向叠合、生年四化与本命飞化进入双盘提示词', async () => {
  const result = await calculate('ziwei-synastry', input), actual = result.data.selected.evidence;
  assert.equal(actual.overlays.length, 24); assert.equal(actual.crossMutagens.length, 8); assert.equal(actual.gaps.length, 0);
  assert.match(result.prompt.text, /【合作重点】/); assert.match(result.prompt.text, /三合/); assert.match(result.prompt.text, /四化/);
  assert.match(result.prompt.text, /【双方重点宫干四化】/);
  const fullResult = await calculate('ziwei-synastry', { ...input, prompt: { ...input.prompt, detailMode: 'full' } });
  assert.match(fullResult.prompt.text, /【双方各自本命宫干四化】/);
  assert.ok(fullResult.prompt.text.includes(formatNatalFlying(fullResult.data.selected.natal.person1.palaces)));
  assert.ok(fullResult.prompt.text.includes(formatNatalFlying(fullResult.data.selected.natal.person2.palaces)));
});

test('合作合盘将迁移宫飞禄纳入核心结果', async () => {
  const partner = (hour: number) => ({
    gender: 'male', birth: { year: 1990, month: 2, day: 1, clock: { kind: 'exact', hour, minute: 0, second: 0 }, timezone: 8 },
  });
  const result = await calculate('ziwei-synastry', {
    ...input, person1: partner(1), person2: partner(3), prompt: { schools: ['feixing'] },
  });
  const { crossFlying, flyingBalance } = result.data.selected.evidence;
  assert.ok(crossFlying.paths.some((path: { sourcePerson: string; sourcePalace: string; star: string; mutagen: string; targetPalace: string }) =>
    path.sourcePerson === 'person1' && path.sourcePalace === '迁移' && path.star === '破军' && path.mutagen === '禄' && path.targetPalace === '命宫'));
  assert.ok(flyingBalance.p1ToP2Lu.includes('迁移飞禄(破军)→命宫'));
  assert.match(result.prompt.text, /迁移飞禄\(破军\)→命宫/);
});

test('未知时辰自动比较全部组合，统计不是概率', async () => {
  const unknown = { ...person1, birth: { ...person1.birth, clock: { kind: 'unknown' } } };
  const result = await calculate('ziwei-synastry', { ...input, person1: unknown });
  assert.equal(result.data.selected, null); assert.equal(result.data.comparison.person1Candidates, 13); assert.equal(result.data.comparison.total, 13);
  assert.match(result.prompt.text, /不代表概率/); assert.match(result.prompt.text, /候选尚未确定|全部出生候选比较/);
  assert.doesNotMatch(result.prompt.text, /【双方各自本命宫干四化】/);
  const saved = JSON.parse(JSON.stringify(result));
  delete saved.data.charts.person1.unknown.source.timeStandard;
  const legacy = await reprompt({ method: 'ziwei-synastry', result: saved, question: '接着问' });
  assert.match(legacy.prompt.text, /全部出生候选比较/);
  const candidates = result.data.charts.person1.unknown.candidates;
  for (const entry of [...result.data.comparison.common, ...result.data.comparison.variable]) {
    assert.ok(entry.count >= 1 && entry.count <= 13); assert.ok(entry.example.person1Index >= 0);
  }
  const candidate = candidates[0], local = getCivilDateTimeAtFixedOffset(new Date(candidate.startTimestamp), candidate.timezone);
  const exact = { ...person1, birth: { ...person1.birth, year: local.year, month: local.month, day: local.day, timezone: candidate.timezone, clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second } } };
  const direct = await calculate('ziwei-synastry', { ...input, person1: exact });
  const selected = await calculate('ziwei-synastry', { ...input, person1: { ...unknown, candidateIndex: 0 }, compareCandidates: true });
  assert.deepEqual(selected.data.selected.evidence, direct.data.selected.evidence);
  assert.deepEqual(selected.data.comparison, result.data.comparison);
});

test('双方时辰跨真太阳时边界时逐组合统计，候选输入不可省略', async () => {
  const p1 = { ...person1, birth: { ...person1.birth, clock: { kind: 'shichen', index: 7 }, timeStandard: 'true-solar', longitude: 87.6 }, candidateIndex: 0 };
  const p2 = { ...person2, birth: { ...person2.birth, clock: { kind: 'shichen', index: 5 }, timeStandard: 'true-solar', longitude: 87.6 }, candidateIndex: 0 };
  const source = { ...input, person1: p1, person2: p2, compareCandidates: true, comparisonPage: { limit: 200 } };
  const result = await calculate('ziwei-synastry', source), comparison = result.data.comparison;
  assert.ok(comparison.person1Candidates >= 2 && comparison.person2Candidates >= 2); assert.equal(comparison.total, comparison.person1Candidates * comparison.person2Candidates);
  const counts = new Map<string, number>();
  for (const c1 of result.data.charts.person1.unknown.candidates) for (const c2 of result.data.charts.person2.unknown.candidates) {
    const asExact = (person: any, candidate: any) => {
      const local = getCivilDateTimeAtFixedOffset(new Date(candidate.startTimestamp), candidate.timezone);
      const { candidateIndex: _index, ...rest } = person;
      return { ...rest, birth: { ...person.birth, year: local.year, month: local.month, day: local.day, timezone: candidate.timezone, clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second } } };
    };
    const one = await calculate('ziwei-synastry', { ...input, person1: asExact(p1, c1), person2: asExact(p2, c2) });
    const evidence = one.data.selected.evidence;
    for (const key of new Set([...evidence.overlays, ...evidence.crossMutagens, ...evidence.gaps].map((fact: any) => JSON.stringify(fact)))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const item of [...comparison.common, ...comparison.variable]) assert.equal(item.count, counts.get(JSON.stringify(item.fact)));
  assert.equal(comparison.common.length + comparison.variable.length, counts.size);
  await assert.rejects(() => calculate('ziwei-synastry', { ...input, person1: { ...p1, candidateIndex: undefined }, compareCandidates: false }));
  await assert.rejects(() => calculate('ziwei-synastry', { ...input, person1: { ...p1, candidateIndex: 200 } }), /索引超出/);
  await assert.rejects(() => calculate('ziwei-synastry', { ...input, person1: { ...person1, candidateIndex: 0 } }));
});

test('变化事实逐页完整读取，页内顺序与计数不丢失或重复', async () => {
  const p1 = { ...person1, birth: { ...person1.birth, clock: { kind: 'shichen', index: 7 }, timeStandard: 'true-solar', longitude: 87.6 } };
  const p2 = { ...person2, birth: { ...person2.birth, clock: { kind: 'shichen', index: 5 }, timeStandard: 'true-solar', longitude: 87.6 } };
  const source = { ...input, person1: p1, person2: p2 };
  const reference = await calculate('ziwei-synastry', { ...source, comparisonPage: { limit: 200 } });
  const items = []; let offset: number | null = 0;
  while (offset !== null) {
    const page = await calculate('ziwei-synastry', { ...source, comparisonPage: { offset, limit: 17 } });
    assert.equal(page.data.comparison.page.offset, offset); assert.equal(page.data.comparison.variableTotal, reference.data.comparison.variableTotal);
    assert.deepEqual(page.data.comparison.common, reference.data.comparison.common);
    items.push(...page.data.comparison.variable); offset = page.data.comparison.page.nextOffset;
  }
  assert.deepEqual(items, reference.data.comparison.variable);
  assert.equal(new Set(items.map((item) => JSON.stringify(item.fact))).size, items.length);
  await assert.rejects(() => calculate('ziwei-synastry', { ...source, comparisonPage: { offset: 100000 } }), /偏移超出/);
  await assert.rejects(() => calculate('ziwei-synastry', { ...input, compareCandidates: false, comparisonPage: {} }));
});

test('关系类型、原双盘追问与完整证据验证', async () => {
  for (const relationship of ['general', 'marriage', 'career', 'workplace', 'friendship', 'children', 'parents', 'siblings', 'mentor', 'inlaws']) {
    const result = await calculate('ziwei-synastry', { ...input, relationship });
    if (relationship !== 'general') assert.match(result.prompt.text, /重点】/);
    else assert.doesNotMatch(result.prompt.text, /重点】/);
  }
  const first = await calculate('ziwei-synastry', input), saved = JSON.parse(JSON.stringify(first));
  const continued = await reprompt({ method: 'ziwei-synastry', result: saved, question: '接着问' });
  assert.match(continued.prompt.text, /接着问/); assert.match(continued.prompt.text, /三合/);
  saved.data.selected.evidence.crossMutagens[0].targetPalace = '伪造';
  await assert.rejects(() => reprompt({ method: 'ziwei-synastry', result: saved, question: '问题' }), /不一致/);
});

test('HTTP 与 MCP 使用相同双盘，可保存追问', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'ziwei-synastry' };
  const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
  const response = await send('/api/calculate', { method: 'ziwei-synastry', input }); assert.equal(response.status, 200);
  const saved = await response.json();
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ziwei-synastry', arguments: input } });
  assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
  assert.equal((await send('/api/prompt', { method: 'ziwei-synastry', result: saved, question: '追问' })).status, 200);
});

test('大范围候选返回有限分页和轻量候选摘要', async () => {
  const person = { gender: 'female', birth: { year: 1969, month: 9, day: 30, clock: { kind: 'unknown' }, timeZoneId: 'Pacific/Kwajalein' } };
  const result = await calculate('ziwei-synastry', { question: '问题', person1: person, person2: person });
  assert.equal(result.data.comparison.total, 625); assert.ok(result.data.comparison.variableTotal > 1000);
  assert.equal(result.data.comparison.variable.length, 100); assert.equal(result.data.comparison.page.nextOffset, 100);
  assert.equal(result.data.charts.person1.unknown.candidates.length, 25);
  assert.ok(!('chart' in result.data.charts.person1.unknown.candidates[0]));
  assert.ok(new TextEncoder().encode(JSON.stringify(result)).length < 100_000);
});

test('多年同步保留无交集年份，并从下半年出生当年继续取样', async () => {
  const source = { ...input, syncYears: { startYear: 1991, endYear: 1993 } };
  const result = await calculate('ziwei-synastry', source);
  const [before, birthYear, next] = result.data.annualSync.years;
  assert.deepEqual([before.status, birthYear.status, next.status], ['no_overlap', 'ok', 'ok']);
  assert.equal(before.sampleTimestamp, null);
  assert.match(result.prompt.text, /1991年：该公历年内双方有效运限没有共同时间区间/);
  assert.equal(birthYear.window.startTimestamp, Date.UTC(1992, 7, 12, 1));
  assert.ok(birthYear.sampleTimestamp >= birthYear.window.startTimestamp && birthYear.sampleTimestamp < birthYear.window.endTimestamp);
  assert.equal(next.sampleTimestamp, Date.UTC(1993, 5, 15, 4));
  const direct = await calculate('ziwei-synastry', { ...input, referenceTime: new Date(birthYear.sampleTimestamp).toISOString() });
  assert.deepEqual(birthYear.person2.yearlyMutagen, direct.data.horoscopeComparison.person2.yearly.mutagen);
});

test('已选出生时段只采用该时段的最晚候选瞬时作为运限下界', async () => {
  const late = { ...person2, birth: { ...person2.birth, month: 12, day: 31, timezone: 0, clock: { kind: 'unknown' } }, candidateIndex: 0 };
  const source = { ...input, person2: late, syncYears: { startYear: 1992, endYear: 1993 } };
  const result = await calculate('ziwei-synastry', source);
  const [chosen, ...rest] = result.data.charts.person2.unknown.candidates;
  const birthYear = result.data.annualSync.years[0];
  assert.equal(birthYear.window.startTimestamp, chosen.endTimestamp - 1000);
  assert.ok(birthYear.sampleTimestamp < rest.at(-1).endTimestamp - 1000);
  const timed = await calculate('ziwei-synastry', { ...source, referenceTime: new Date(chosen.endTimestamp - 1000).toISOString() });
  assert.ok(timed.data.horoscopeComparison.person2.decadal);
});

test('回归：紫微合盘飞忌制衡仅计核心宫缓解、对方飞禄同宫计禄忌交战、多路飞忌计跨盘叠忌', () => {
  const mkNatal = () => ({
    soulBranch: '寅',
    bodyBranch: '寅',
    fiveElementsClass: '水二局',
    soul: '贪狼',
    body: '火星',
    palaces: [...'寅卯辰巳午未申酉戌亥子丑'].map((earthlyBranch, index) => ({
      index,
      name: ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'][index],
      isBodyPalace: index === 0,
      heavenlyStem: '甲',
      earthlyBranch,
      majorStars: [],
      minorStars: [],
      adjectiveStars: [],
    })),
  });

  // 1. 非关系聚焦宫（疾厄）飞科/飞禄到对方夫妻宫，不得把核心飞忌误判为“有缓冲”
  const nonFocusRelief = buildZiweiSynastryFlyingBalance(mkNatal() as any, mkNatal() as any, 'marriage', {
    paths: [
      { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '太阳', mutagen: '忌' },
      { sourcePerson: 'person1', sourcePalace: '疾厄', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '天梁', mutagen: '科' },
    ],
  } as any, [] as any);
  assert.equal(nonFocusRelief.jiModulations.length, 1);
  assert.equal(nonFocusRelief.jiModulations[0].status, '无明解');
  assert.equal(nonFocusRelief.jiModulations[0].reliefFactors.length, 0);

  // 2. 聚焦宫（夫妻）飞科到对方夫妻宫 -> “有缓冲”
  const focusKeRelief = buildZiweiSynastryFlyingBalance(mkNatal() as any, mkNatal() as any, 'marriage', {
    paths: [
      { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '太阳', mutagen: '忌' },
      { sourcePerson: 'person1', sourcePalace: '福德', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '天梁', mutagen: '科' },
    ],
  } as any, [] as any);
  assert.equal(focusKeRelief.jiModulations[0].status, '有缓冲');

  // 3. 对方聚焦宫飞禄落入同一目标宫 -> 同时记缓解与“禄忌交战”，判“吉煞并见（须防叠忌/交战）”
  const partnerLuClash = buildZiweiSynastryFlyingBalance(mkNatal() as any, mkNatal() as any, 'marriage', {
    paths: [
      { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '太阳', mutagen: '忌' },
      { sourcePerson: 'person1', sourcePalace: '福德', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '天同', mutagen: '禄' },
    ],
  } as any, [] as any);
  assert.equal(partnerLuClash.jiModulations[0].status, '吉煞并见（须防叠忌/交战）');
  assert.ok(partnerLuClash.jiModulations[0].aggravationFactors?.some((f) => f.includes('禄忌交战')));

  // 4. 同一来源方 >=2 路聚焦/生年化忌同入对方同一宫位 -> 记“跨盘叠忌”，无缓解时判“叠忌承压”
  const crossStackedJi = buildZiweiSynastryFlyingBalance(mkNatal() as any, mkNatal() as any, 'marriage', {
    paths: [
      { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '太阳', mutagen: '忌' },
      { sourcePerson: 'person1', sourcePalace: '福德', targetPerson: 'person2', targetPalace: '夫妻', targetBranch: '辰', targetBody: false, star: '巨门', mutagen: '忌' },
    ],
  } as any, [] as any);
  assert.equal(crossStackedJi.jiModulations.length, 2);
  for (const item of crossStackedJi.jiModulations) {
    assert.equal(item.status, '叠忌承压');
    assert.ok(item.aggravationFactors?.some((f) => f.includes('跨盘叠忌')));
  }
});
