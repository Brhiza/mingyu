import { assertCalculationParity, workerPost } from '../fixtures/worker';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { formatNatalFlying } from '../../src/systems/ziwei-flying';
import { buildZiweiSynastryFlyingBalance } from '../../src/systems/ziwei-synastry';
import { scoreZiweiSynastry, type ZiweiSynastryJiModulation } from '../../src/systems/ziwei-synastry-balance';
import catalog from '../../src/systems/ziwei/data/independent-ziwei-synastry-catalog.json';
import { renderZiweiSynastryPrompt } from '../../src/systems/ziwei-synastry-prompt';
import { buildZiweiSynastryRelationshipBlock } from '../../src/systems/ziwei-synastry-topic';

describe("ziwei synastry", () => {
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

  test('量化契合度展示原始合计、缓冲与限幅，分项可以复算', async () => {
    const result = await calculate('ziwei-synastry', input);
    const balance = result.data.selected.evidence.flyingBalance;
    const printed = scoreZiweiSynastry(balance);
    assert.ok(result.prompt.text.includes(printed.summary));
    const match = /基数(\d+)分、互禄\+(\d+)分、核心宫叠合([+-]?\d+)分、缓冲\+(\d+)分、冲忌压力-(\d+)分，合计(-?\d+)分，限幅20–98.*非现实概率/u.exec(printed.summary);
    assert.ok(match);
    const [base, lu, overlay, relief, penalty, raw] = match.slice(1).map(Number);
    assert.equal(base + lu + overlay + relief - penalty, raw);
    assert.equal(printed.score, Math.min(98, Math.max(20, raw)));
    const sample: ZiweiSynastryJiModulation = {
      direction: 'person1->person2', sourceType: '生年化忌', sourcePalace: '命', star: '太阴',
      targetPalace: '夫妻', targetBranch: '子', targetBody: false, status: '有缓冲', reliefFactors: [],
    };
    const max = scoreZiweiSynastry({ ...balance, luPattern: '双向互禄', p1ToP2Lu: Array(3).fill('禄'),
      p2ToP1Lu: Array(3).fill('禄'), coreOverlays: Array(5).fill('叠合'), jiModulations: Array(4).fill(sample) });
    assert.equal(max.score, 98);
    assert.match(max.summary, /缓冲\+8分、冲忌压力-4分，合计99分/u);
    const min = scoreZiweiSynastry({ ...balance, luPattern: '未见核心宫位互禄', p1ToP2Lu: [], p2ToP1Lu: [],
      coreOverlays: [], jiModulations: Array(6).fill({ ...sample, status: '无明解' }) });
    assert.equal(min.score, 20);
    assert.match(min.summary, /缓冲\+0分、冲忌压力-36分，合计19分/u);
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
    const replay = await reprompt({ method: 'ziwei-synastry', result: saved, question: '接着问' });
    assert.match(replay.prompt.text, /全部出生候选比较/);
    delete saved.data.charts.person1.unknown.source.timeStandard;
    await assert.rejects(reprompt({ method: 'ziwei-synastry', result: saved, question: '接着问' }),
      { code: 'REPROMPT_SNAPSHOT_TAMPERED', message: /时制不一致.*重新排盘/ });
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
    const send = workerPost('ziwei-synastry');
    const saved = await assertCalculationParity(send, 'ziwei-synastry', input);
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

  test('多年同步保留无交集年份，并从下半年出生当秒开始覆盖每段四化', async () => {
    const source = { ...input, syncYears: { startYear: 1991, endYear: 1993 } };
    const result = await calculate('ziwei-synastry', source);
    const [before, birthYear, next] = result.data.annualSync.years;
    assert.deepEqual([before.status, birthYear.status, next.status], ['no_overlap', 'ok', 'ok']);
    assert.equal(before.window, undefined);
    assert.match(result.prompt.text, /1991年：该公历年内双方有效运限没有共同时间区间/);
    assert.equal(birthYear.window.startTimestamp, Date.UTC(1992, 7, 12, 1));
    assert.equal(birthYear.window.endTimestamp, Date.UTC(1992, 11, 31, 16));
    assert.equal(next.window.startTimestamp, birthYear.window.endTimestamp);
    assert.equal(next.window.endTimestamp, Date.UTC(1993, 0, 22, 15)); // 正月初一前一日 23 时换日
    let cursor = birthYear.window.startTimestamp;
    for (const row of result.data.annualSync.years.slice(1)) {
      assert.equal(row.window.startTimestamp, cursor);
      for (const t of [cursor, row.window.endTimestamp - 1000]) {
        const direct = await calculate('ziwei-synastry', { ...input, referenceTime: new Date(t).toISOString() });
        for (const side of ['person1', 'person2'] as const) {
          const flow = direct.data.horoscopeComparison[side].yearly;
          assert.deepEqual(row[side].yearlyMutagen, flow.mutagen);
          assert.ok(row[side].yearly.startsWith(flow.heavenlyStem + flow.earthlyBranch));
        }
      }
      cursor = row.window.endTimestamp;
    }
    assert.equal(cursor, Date.UTC(1993, 11, 31, 16));
    const zwReprompt = await reprompt({ method: 'ziwei-synastry', result: JSON.parse(JSON.stringify(result)), question: '看1993年' });
    assert.match(zwReprompt.prompt.text, /【多年(?:大|运)限与流年同步（1991–1993）】/);
    assert.match(zwReprompt.prompt.text, /1993年\[北京1993-01-22 23:00:00～1994-01-01 00:00:00\)：/);
  });

  test('已选出生时段只采用该时段的最晚候选瞬时作为运限下界', async () => {
    const late = { ...person2, birth: { ...person2.birth, month: 12, day: 31, timezone: 0, clock: { kind: 'unknown' } }, candidateIndex: 0 };
    const source = { ...input, person2: late, syncYears: { startYear: 1992, endYear: 1993 } };
    const result = await calculate('ziwei-synastry', source);
    const [chosen, ...rest] = result.data.charts.person2.unknown.candidates;
    const birthYear = result.data.annualSync.years[0];
    assert.equal(birthYear.window.startTimestamp, chosen.endTimestamp - 1000);
    assert.ok(birthYear.window.startTimestamp < rest.at(-1).endTimestamp - 1000);
    assert.equal(birthYear.window.endTimestamp, Date.UTC(1992, 11, 31, 16));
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

  describe('ziwei synastry relationship adaptation', () => {
    const person1 = {
      name: '甲君',
      gender: 'female',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    } as const;

    const person2 = {
      name: '乙君',
      gender: 'male',
      birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
    } as const;

    const childPerson = {
      name: '宝宝',
      gender: 'male',
      birth: { year: 2020, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
    } as const;

    test('纯 general 返回空串（0 字符），未知时辰未定双盘不输出专轴块', async () => {
      const generalRes = await calculate('ziwei-synastry', {
        question: '看看双人合盘整体情况',
        person1,
        person2,
        relationship: 'general',
      });
      assert.equal(buildZiweiSynastryRelationshipBlock(generalRes.data, '看看双人合盘整体情况'), '');
      assert.doesNotMatch(generalRes.prompt.text, /【关系专轴合参/);

      const unknownRes = await calculate('ziwei-synastry', {
        question: '婚姻合盘怎么看？',
        person1: { ...person1, birth: { ...person1.birth, clock: { kind: 'unknown' } } },
        person2,
        relationship: 'marriage',
      });
      assert.equal(unknownRes.data.selected, null);
      assert.equal(buildZiweiSynastryRelationshipBlock(unknownRes.data, '婚姻合盘怎么看？'), '');
      assert.doesNotMatch(unknownRes.prompt.text, /【关系专轴合参/);
    });

    test('general 搭配明确关系问句时自动触发对应【关系专轴合参】与动态焦点宫', async () => {
      const inferredChildren = await calculate('ziwei-synastry', {
        question: '我和孩子平时怎么沟通教育？',
        person1,
        person2: childPerson,
        relationship: 'general',
      });
      assert.match(inferredChildren.prompt.text, /【关系专轴合参·亲子】/);
      const focusSection = inferredChildren.prompt.text.split('【双方重点宫干四化】')[1]?.split('\n\n【')[0] ?? '';
      assert.match(focusSection, /子女[甲乙丙丁戊己庚辛壬癸]/);
    });

    test('10 类关系动态并入 synastryFocusNames（保留 8 基础宫 + 并入子女/父母/兄弟/仆役并兼容交友归一）', async () => {
      const expectedAdded: Record<string, RegExp> = {
        children: /子女[甲乙丙丁戊己庚辛壬癸]/,
        parents: /父母[甲乙丙丁戊己庚辛壬癸]/,
        siblings: /兄弟[甲乙丙丁戊己庚辛壬癸]/,
        friendship: /仆役[甲乙丙丁戊己庚辛壬癸]/,
        career: /仆役[甲乙丙丁戊己庚辛壬癸]/,
        workplace: /(?=.*仆役[甲乙丙丁戊己庚辛壬癸])(?=.*父母[甲乙丙丁戊己庚辛壬癸])/s,
        mentor: /(?=.*仆役[甲乙丙丁戊己庚辛壬癸])(?=.*父母[甲乙丙丁戊己庚辛壬癸])/s,
        inlaws: /父母[甲乙丙丁戊己庚辛壬癸]/,
      };

      const roles = catalog.roles as Record<string, { label: string }>;
      for (const [relationship, role] of Object.entries(roles)) {
        const res = await calculate('ziwei-synastry', {
          question: '请按关系重点对照分析',
          person1,
          person2,
          relationship: relationship as keyof typeof catalog.roles,
        });
        const text = res.prompt.text;
        const focusSection = text.split('【双方重点宫干四化】')[1]?.split('\n\n【')[0] ?? '';
        for (const base of ['命宫', '夫妻', '官禄', '财帛', '福德', '迁移', '田宅']) {
          assert.match(focusSection, new RegExp(base), `${relationship} 须保留基础宫 ${base}`);
        }
        if (expectedAdded[relationship]) {
          assert.match(focusSection, expectedAdded[relationship], `${relationship} 须动态并入对应关系宫`);
        }
        if (relationship === 'general') {
          assert.doesNotMatch(text, /【关系专轴合参/);
        } else {
          assert.match(text, new RegExp(`【关系专轴合参·${role.label}】`));
        }
      }

      // 兼容盘面宫位名为「交友」而非「仆役」的归一化场景
      const baseFriendship = await calculate('ziwei-synastry', {
        question: '朋友相处如何？',
        person1,
        person2,
        relationship: 'friendship',
      });
      const renamed = structuredClone(baseFriendship.data);
      for (const side of ['person1', 'person2'] as const) {
        for (const pal of renamed.selected!.natal[side].palaces) {
          if (pal.name === '仆役') pal.name = '交友';
        }
      }
      const renamedPrompt = (await renderZiweiSynastryPrompt(renamed, '朋友相处如何？')).text;
      const renamedFocus = renamedPrompt.split('【双方重点宫干四化】')[1]?.split('\n\n【')[0] ?? '';
      assert.match(renamedFocus, /交友[甲乙丙丁戊己庚辛壬癸]/);
      assert.match(renamedPrompt, /【关系专轴合参·友情】[\s\S]*交友对照/);
    });

    test('关系专轴对比双方核心宫配置（含空宫借星/亮度/四化/煞忌/星群节奏）、双向叠合与飞禄飞权科飞忌', async () => {
      const res = await calculate('ziwei-synastry', {
        question: '亲子相处与教育怎么配合？',
        person1,
        person2: childPerson,
        relationship: 'children',
      });
      const block = buildZiweiSynastryRelationshipBlock(res.data, '亲子相处与教育怎么配合？');
      assert.match(block, /^【关系专轴合参·亲子】/);
      // 空宫借对宫主星、亮度、生年四化与煞忌
      assert.match(block, /空宫借对宫/);
      assert.match(block, /·化禄/);
      assert.match(block, /辅煞\[/);
      // 星群节奏标签
      assert.match(block, /杀破狼|机月同梁|紫府廉相|日月巨门/);
      assert.match(block, /空宫借星/);
      // 双向同支叠合（命中命/子女/田宅）
      assert.match(block, /核心宫位双向同支叠合：/);
      assert.match(block, /甲君子女\([^\n]+ ↔ 宝宝仆役\(交友\)/);
      assert.match(block, /甲君父母\([^)]+\) ↔ 宝宝子女/);
      // 双向飞禄、飞权科、飞忌与叠忌承压（含忌冲对宫）
      assert.match(block, /双向飞禄：/);
      assert.match(block, /双向飞权科：/);
      assert.match(block, /双向飞忌与叠忌承压：/);
      assert.match(block, /忌冲/);
      assert.match(block, /叠忌承压焦点：/);

      // 开启 feixing 时复用 selected.evidence.crossFlying 结果一致
      const feixingRes = await calculate('ziwei-synastry', {
        question: '亲子相处与教育怎么配合？',
        person1,
        person2: childPerson,
        relationship: 'children',
        prompt: { schools: ['feixing'] },
      });
      const feixingBlock = buildZiweiSynastryRelationshipBlock(feixingRes.data, '亲子相处与教育怎么配合？');
      assert.equal(feixingBlock, block);
    });

    test('children 场景严格过滤婚恋/姻缘/配偶/夫妻措辞，且不跨体系打分', async () => {
      const res = await calculate('ziwei-synastry', {
        question: '妈妈和孩子怎么相处磨合？',
        person1,
        person2: childPerson,
        relationship: 'children',
      });
      const block = buildZiweiSynastryRelationshipBlock(res.data, '妈妈和孩子怎么相处磨合？');
      assert.ok(block.length > 0);
      assert.doesNotMatch(block, /婚恋|姻缘|配偶|夫妻/);
      assert.doesNotMatch(block, /\d+\s*分|总分|匹配度|八字|星座/);
    });
  });

  describe('ziwei timeline synastry', () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } as const;
    const person1 = { name: '甲', gender: 'female', birth } as const;
    const person2 = { name: '乙', gender: 'male', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } } as const;

    test('ziwei includeTimeline 默认关闭，开启后返回十二大限并支持 reprompt 与篡改拒绝', async () => {
      const withoutTimeline = await calculate('ziwei', { question: '大限如何？', birth, gender: 'female' });
      assert.equal(withoutTimeline.data.decadalTimeline, undefined);
      assert.doesNotMatch(withoutTimeline.prompt.text, /【十二大限】/);

      const withTimeline = await calculate('ziwei', { question: '大限如何？', birth, gender: 'female', includeTimeline: true });
      const timeline = withTimeline.data.decadalTimeline;
      assert.equal(timeline.length, 12);
      for (let i = 0; i < timeline.length; i++) {
        const step = timeline[i];
        const palace = withTimeline.data.natal.palaces[step.index];
        assert.equal(step.palaceName, palace.name);
        assert.equal(step.heavenlyStem, palace.heavenlyStem);
        assert.equal(step.earthlyBranch, palace.earthlyBranch);
        assert.deepEqual([step.startAge, step.endAge], palace.decadal.range);
        assert.equal(step.mutagens.length, 4);
        if (i > 0) assert.ok(step.startAge > timeline[i - 1].startAge);
      }
      assert.match(withTimeline.prompt.text, /【十二大限】/);
      assert.match(withTimeline.prompt.text, new RegExp(`${timeline[0].startAge}–${timeline[0].endAge}岁：${timeline[0].palaceName}`));

      const followUp = await reprompt({ method: 'ziwei', result: withTimeline, question: '再看一遍大限' });
      assert.match(followUp.prompt.text, /【十二大限】/);
      assert.match(followUp.prompt.text, /再看一遍大限/);

      const tampered = structuredClone(withTimeline);
      tampered.data.decadalTimeline[0].startAge += 1;
      await assert.rejects(() => reprompt({ method: 'ziwei', result: tampered, question: '篡改大限' }), /不一致/);
    });

    test('ziwei-synastry 提供 referenceTime 时计算运限合参、渲染提示词并支持 reprompt 与篡改拒绝', async () => {
      const referenceTime = '2025-06-15T08:00:00Z';
      const result = await calculate('ziwei-synastry', {
        question: '今年运限如何？',
        person1,
        person2,
        relationship: 'marriage',
        referenceTime,
      });
      const hc = result.data.horoscopeComparison;
      assert.ok(hc);
      assert.equal(hc.referenceTime, referenceTime);
      for (const key of ['person1', 'person2'] as const) {
        assert.equal(hc[key].decadal.palaceNames.length, 12);
        assert.equal(hc[key].decadal.mutagen.length, 4);
        assert.equal(hc[key].decadal.mutagenPlacements.length, 4);
        assert.equal(hc[key].yearly.palaceNames.length, 12);
        assert.equal(hc[key].yearly.mutagen.length, 4);
        assert.equal(hc[key].yearly.mutagenPlacements.length, 4);
        assert.ok(hc[key].decadal.natalPalace.length > 0);
        assert.ok(hc[key].yearly.natalPalace.length > 0);
      }
      assert.match(result.prompt.text, /【运限合参】/);
      assert.match(result.prompt.text, /大限：/);
      assert.match(result.prompt.text, /流年：/);

      const followUp = await reprompt({ method: 'ziwei-synastry', result, question: '流年呢？' });
      assert.match(followUp.prompt.text, /【运限合参】/);
      assert.match(followUp.prompt.text, /流年呢？/);

      const tampered = structuredClone(result);
      tampered.data.horoscopeComparison.person1.yearly.mutagen[0] = '篡改星';
      await assert.rejects(() => reprompt({ method: 'ziwei-synastry', result: tampered, question: '篡改运限' }), /不一致/);
    });

    test('ziwei-synastry 不确定出生候选选定后可计算运限合参，未选定时提示待选', async () => {
      const unknownPerson = { ...person1, birth: { ...birth, clock: { kind: 'unknown' } } } as const;
      const referenceTime = '2025-06-15T08:00:00Z';

      const unselected = await calculate('ziwei-synastry', {
        question: '合参',
        person1: unknownPerson,
        person2,
        referenceTime,
      });
      assert.equal(unselected.data.horoscopeComparison, undefined);
      assert.match(unselected.prompt.text, /【运限合参】\n尚未选定双方出生候选/);

      const selected = await calculate('ziwei-synastry', {
        question: '合参',
        person1: { ...unknownPerson, candidateIndex: 0 },
        person2,
        compareCandidates: false,
        referenceTime,
      });
      assert.ok(selected.data.horoscopeComparison);
      assert.match(selected.prompt.text, /【运限合参】\n参考时刻/);

      const followUp = await reprompt({ method: 'ziwei-synastry', result: selected, question: '复核' });
      assert.match(followUp.prompt.text, /【运限合参】\n参考时刻/);
    });
  });
});

describe("ziwei birth range", () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } as const;
  const source = { question: '哪些事实稳定？', birth, gender: 'female' } as const;

  async function checkEachSegment(input: any, points: 'all' | 'edges' = 'all') {
    const range = await calculate('ziwei', input), candidates = range.data.unknown.candidates;
    for (const candidate of candidates) {
      const times = points === 'all' ? [candidate.startTimestamp, Math.floor((candidate.startTimestamp + candidate.endTimestamp - 1000) / 2000) * 1000, candidate.endTimestamp - 1000] : [candidate.endTimestamp - 1000];
      for (const timestamp of [...new Set(times)]) {
        const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), candidate.timezone);
        const { clock: _clock, calendar: _calendar, leapMonth: _leap, ...other } = input.birth;
        const exactBirth = { ...other, year: local.year, month: local.month, day: local.day, calendar: 'solar', timezone: candidate.timezone, clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second } };
        const exact = await calculate('ziwei', { ...input, birth: exactBirth, prompt: undefined });
        assert.deepEqual(candidate.chart.natal, exact.data.natal, `本命不稳定 ${new Date(timestamp).toISOString()}`);
        assert.deepEqual(candidate.chart.reference, exact.data.reference, `运限不稳定 ${new Date(timestamp).toISOString()}`);
      }
    }
    return range;
  }

  test('未知时辰覆盖当地整日，候选首中末与精确出生盘一致', async () => {
    const result = await checkEachSegment(source);
    const { candidates, source: coverage } = result.data.unknown;
    assert.equal(candidates.length, 13); assert.equal(coverage.excludedSeconds, 0);
    assert.equal(coverage.timeStandard, 'civil');
    assert.equal(Object.hasOwn(coverage, 'longitude'), false);
    assert.equal(candidates[0].startTimestamp, coverage.startTimestamp); assert.equal(candidates.at(-1).endTimestamp, coverage.endTimestamp);
    assert.equal(candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 86_400_000);
    for (let i = 1; i < candidates.length; i++) assert.equal(candidates[i - 1].endTimestamp, candidates[i].startTimestamp);
    assert.match(result.prompt.text, /不能视为确定出生瞬时/); assert.match(result.prompt.text, /候选 12/);
    assert.ok(result.data.unknown.possible.soulBranch.length > 1);
  });

  test('指定民用时辰结合真太阳时按变化秒拆分，并保留全部候选', async () => {
    const input = { ...source, birth: { ...birth, clock: { kind: 'shichen', index: 7 }, timeStandard: 'true-solar', longitude: 87.6 }, referenceTime: '2025-01-01T00:00:00Z', prompt: { scope: 'yearly' } };
    const result = await checkEachSegment(input);
    assert.ok(result.data.unknown.candidates.length >= 2);
    assert.equal(result.data.unknown.source.excludedSeconds, 22 * 3600);
    assert.equal(result.data.unknown.source.timeStandard, 'true-solar');
    assert.equal(result.data.unknown.source.longitude, 87.6);
    assert.equal(result.data.unknown.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 7200_000);
    assert.match(result.prompt.text, /运限：流年/);
    const selected = await calculate('ziwei', { ...input, prompt: { scope: 'yearly', candidateIndex: 1, topic: 'career-wealth' } });
    assert.match(selected.prompt.text, /出生候选 1/); assert.match(selected.prompt.text, /计算样本/); assert.match(selected.prompt.text, /事业财运/);
    await assert.rejects(() => calculate('ziwei', { ...input, prompt: { candidateIndex: 100 } }), /索引超出/);
    const saved = JSON.parse(JSON.stringify(selected));
    const replay = await reprompt({ method: 'ziwei', result: saved, question: '接着问' });
    assert.match(replay.prompt.text, /出生候选 1/);
    for (const key of ['timeStandard', 'longitude']) {
      const incomplete = structuredClone(saved);
      delete incomplete.data.unknown.source[key];
      await assert.rejects(reprompt({ method: 'ziwei', result: incomplete, question: '接着问' }),
        { code: 'REPROMPT_SNAPSHOT_TAMPERED', message: /不一致.*重新排盘/ });
    }
    saved.data.unknown.source.longitude = 90;
    await assert.rejects(() => reprompt({ method: 'ziwei', result: saved, question: '接着问' }), /不一致/);
  });

  test('显式候选只要求参考时刻达到所选时段末秒，追问仍校验候选范围', async () => {
    const input = {
      ...source, birth: { ...birth, year: 2024, month: 2, day: 10 }, gender: 'male',
      referenceTime: '2024-02-10T01:00:00+08:00', prompt: { candidateIndex: 0, scope: 'yearly' },
    } as const;
    const result = await calculate('ziwei', input);
    const { candidates } = result.data.unknown;
    assert.equal(candidates.length, 13);
    assert.equal(candidates[0].endTimestamp, Date.parse(input.referenceTime));
    assert.equal(candidates[0].chart.reference.utcTimestamp, Date.parse(input.referenceTime));
    assert.equal(candidates[1].chart.reference, null);
    assert.match(result.prompt.text, /出生候选 0/);
    const saved = JSON.parse(JSON.stringify(result));
    const followUp = await reprompt({ method: 'ziwei', result: saved, question: '接着问' });
    assert.match(followUp.prompt.text, /出生候选 0/);
    await assert.rejects(() => reprompt({ method: 'ziwei', result: saved, question: '换候选', prompt: { candidateIndex: 1 } }), /不得早于所选/);
    const lastSecond = await calculate('ziwei', { ...input, referenceTime: '2024-02-10T00:59:59+08:00' });
    assert.ok(lastSecond.data.unknown.candidates[0].chart.reference);
    await assert.rejects(() => calculate('ziwei', { ...input, referenceTime: '2024-02-10T00:59:58+08:00' }), /不得早于所选/);
    await assert.rejects(() => calculate('ziwei', { ...input, prompt: { scope: 'yearly' } }), /不得早于任一/);
  });

  test('夏令时跳时、回拨和指定偏移覆盖实际秒数', async () => {
    const newYork = { ...birth, year: 2024, month: 3, day: 10, timezone: undefined, timeZoneId: 'America/New_York' };
    const spring = await checkEachSegment({ ...source, birth: newYork }, 'edges');
    assert.equal(spring.data.unknown.source.endTimestamp - spring.data.unknown.source.startTimestamp, 23 * 3600_000);
    assert.equal(spring.data.unknown.source.excludedSeconds, 0);
    const fallBirth = { ...newYork, month: 11, day: 3, clock: { kind: 'shichen', index: 1 } };
    const fall = await checkEachSegment({ ...source, birth: fallBirth }, 'edges');
    assert.equal(fall.data.unknown.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 3 * 3600_000);
    assert.deepEqual([...new Set(fall.data.unknown.candidates.map((item: any) => item.timezone))], [-4, -5]);
    const filtered = await calculate('ziwei', { ...source, birth: { ...fallBirth, timezone: -4 } });
    assert.equal(filtered.data.unknown.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 3600_000);
    assert.ok(filtered.data.unknown.candidates.every((item: any) => item.timezone === -4));
  });

  test('农历闰月、晚子换日、参考时刻和保存追问均保留候选约束', async () => {
    const input = { ...source, birth: { ...birth, year: 2023, month: 2, day: 1, calendar: 'lunar', leapMonth: true, clock: { kind: 'shichen', index: 12 } }, rules: { dayDivide: 'forward' }, referenceTime: '2025-01-01T00:00:00Z' };
    const result = await checkEachSegment(input);
    assert.equal(result.data.unknown.source.solarDate, '2023-03-22');
    assert.equal(result.data.unknown.candidates[0].chart.basis.effectiveDate, '2023-03-23');
    const saved = JSON.parse(JSON.stringify(result));
    assert.match((await reprompt({ method: 'ziwei', result: saved, question: '看第一项', prompt: { candidateIndex: 0 } })).prompt.text, /出生候选 0/);
    saved.data.unknown.candidates[0].chart.natal.palaces[0].name = '伪造';
    await assert.rejects(() => reprompt({ method: 'ziwei', result: saved, question: '追问' }), /不一致/);
    await assert.rejects(() => calculate('ziwei', { ...input, referenceTime: '2023-03-22T15:00:00Z' }), /不得早于任一/);
  });

  test('HTTP 和 MCP 返回完整候选，原资料追问使用同一批盘面', async () => {
    const send = workerPost('ziwei');
    const input = { ...source, birth: { ...birth, clock: { kind: 'shichen', index: 7 }, timeStandard: 'true-solar', longitude: 87.6 } };
    const saved = await assertCalculationParity(send, 'ziwei', input);
    assert.equal((await send('/api/prompt', { method: 'ziwei', result: saved, question: '追问', prompt: { candidateIndex: 0 } })).status, 200);
  });

  test('真太阳时跨午夜及晚子交界，current 和 forward 口径都不遗漏候选', async () => {
    for (const dayDivide of ['current', 'forward'] as const) {
      const input = { ...source, birth: { ...birth, timeStandard: 'true-solar', longitude: 50 }, rules: { dayDivide } };
      const result = await checkEachSegment(input, 'edges');
      const days = [...new Set(result.data.unknown.candidates.map((item: any) => item.chart.basis.correctedLocalDateTime.slice(0, 10)))];
      assert.deepEqual(days, ['1990-05-14', '1990-05-15']);
      assert.equal(result.data.unknown.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 24 * 3600_000);
      const dayDivideLabel = dayDivide === 'current' ? '归当日' : '归次日';
      assert.match(result.prompt.text, /真太阳时/); assert.match(result.prompt.text, new RegExp(`晚子日界=${dayDivideLabel}`));
    }
  });

  test('47 小时重历民用日同时保留两个实际时区偏移', async () => {
    const input = { ...source, birth: { ...birth, year: 1969, month: 9, day: 30, timezone: undefined, timeZoneId: 'Pacific/Kwajalein' } };
    const result = await checkEachSegment(input, 'edges');
    assert.equal(result.data.unknown.source.endTimestamp - result.data.unknown.source.startTimestamp, 47 * 3600_000);
    assert.equal(result.data.unknown.candidates.reduce((sum: number, item: any) => sum + item.endTimestamp - item.startTimestamp, 0), 47 * 3600_000);
    assert.deepEqual([...new Set(result.data.unknown.candidates.map((item: any) => item.timezone))], [11, -12]);
    assert.match(result.prompt.text, /Pacific\/Kwajalein/);
  });
});
