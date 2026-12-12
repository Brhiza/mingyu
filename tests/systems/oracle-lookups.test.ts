import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { PROMPT_CATALOG as catalog } from '../../src/prompt/prompt-catalog';
import { calculate, reprompt } from '../../src/core';
import { randomContext } from '../../src/systems/random';
import {
  calculateSanshanShengbei,
  diagnoseTripod,
  resolvePatrolStrategy,
  rollPhysicalBei,
  type BeiKind,
  type SanshanShengbeiData,
  type Trit,
} from '../../src/systems/sanshan-shengbei';
import worker from '../../src/worker';
import { calculateSsgw } from '../../src/systems/ssgw';
import { rollShengbeiResult } from '../../src/app/components/divination/ManualCastStudio';
import { ensureZhouyiTextsLoaded, getAllHexagrams, ensureZhouyiLoaded, selectZhouyiWingClassics } from '../../src/systems/zhouyi-text';
import hexagrams from '../../src/systems/huangji-hexagrams.json';
import { getAllWings, searchZhouyiWings } from '../../src/systems/zhouyi';
import {
  ensureYilinLoaded,
  selectLiuyaoClassics,
  selectMeihuaClassics,
  YILIN_HEXAGRAM_ORDER,
  getYilinEntry,
  normalizeYilinHexagramName,
  queryYilinEntry,
} from '../../src/systems/classics/index';
import { METAPHYSICS_TERMS, TERM_CATEGORIES, listTermsByCategory, lookupMetaphysicsTerm, searchMetaphysicsTerms } from '../../src/systems/terms';
import { readFileSync } from 'node:fs';
import { calculateZhuge } from '../../src/systems/zhuge';
import strokes from '../../src/systems/zhuge-strokes.json';
import { CUSTOM_ORACLE_CARDS, analyzeCustomOracleElements, buildCustomOraclePrompt, drawCustomOracleCards } from '../../src/systems/custom-oracle';
import { calculateHuangjiDateTimeForecast } from '../../src/systems/huangji/datetime';
import { getHexagramById, getRelatedHexagrams } from '../../src/systems/huangji/hexagram';
import { calculateStandardHuangjiForecast, civilYearToSerial, serialYearToCivil } from '../../src/systems/huangji/standard';
import { analyzeGrandTableauGeometry, calculateLenormand } from '../../src/systems/lenormand';
import lenormandRef from '../../src/systems/lenormand-data.json';
import { buildKinNode, calculateMayaData, kinFromToneAndSeal } from '../../src/systems/maya';
import { analyzeMagneticChainRelations, numberEnergy, numberEnergyPair } from '../../src/systems/number-energy';
import { randomDivinationMethods } from '../../src/schemas/index';
import { analyzeRunesBalance, calculateRunesData, ELDER_FUTHARK_RUNES, NON_REVERSIBLE_RUNE_IDS } from '../../src/systems/runes';
import { calculateTarot } from '../../src/systems/tarot';
import { dignityElement } from '../../src/systems/tarot/dignities';
import tarotData from '../../src/systems/tarot-data.json';
import { calculateXiaoliuren } from '../../src/systems/xiaoliuren';
import { evaluateYapaiPair, evaluateYapaiTriplet, YAPAI_TILES } from '../../src/systems/yapai';
import zhugeSigns from '../../src/systems/zhuge-signs.json';
import { STEM_MUTAGENS } from '../../src/systems/ziwei/constants';
import { ZIWEI_CARDS, ziweiCards } from '../../src/systems/ziwei-cards';

describe("sanshan shengbei", () => {
  const currentTime = '2025-05-01T04:00:00Z';

  test('两处活眼只落一处时保留净升，待复掷完成才判云开见霁', async () => {
    const input = {
      currentTime, question: '局势如何？',
      sanshanShengbei: {
        method: 'manual' as const,
        casts: ['laugh', 'laugh', 'yin', 'yin'],
        recasts: [{ slot: 0, throws: ['sacred'] }],
      },
    };
    const partial = await calculate('sanshan-shengbei', input);
    const { evolution, timingClues } = partial.data as SanshanShengbeiData;
    assert.equal(evolution.hasPendingRecast, true);
    assert.equal(evolution.trend, '活眼未落');
    assert.equal(evolution.trendDelta, 1);
    assert.match(timingClues.pace, /未定待明/);
    assert.doesNotMatch(partial.prompt.text, /云开见霁/);
    const complete = await calculate('sanshan-shengbei', {
      ...input, sanshanShengbei: { ...input.sanshanShengbei, recasts: [
        ...input.sanshanShengbei.recasts, { slot: 1, throws: ['sacred'] },
      ] },
    });
    assert.equal((complete.data as SanshanShengbeiData).evolution.trend, '云开见霁');
  });

  test('全部 81 巡境局与 27 鼎势完备映射，且绝不含亵渎神明措辞', async () => {
    const kinds: BeiKind[] = ['yin', 'laugh', 'sacred'];
    const trits: Trit[] = [-1, 0, 1];
    const seenJu = new Set<number>();
    const seenTripod = new Set<number>();

    for (const t0 of trits) {
      for (const t1 of trits) {
        for (const t2 of trits) {
          const diag = diagnoseTripod(t0, t1, t2);
          seenTripod.add(diag.tripodNumber);
          assert.ok(diag.name.trim().length > 0);
          assert.ok(diag.summary.trim().length > 0);
          assert.ok(diag.keyAdvice.trim().length > 0);
        }
      }
    }
    assert.equal(seenTripod.size, 27);

    for (const c0 of kinds) {
      for (const c1 of kinds) {
        for (const c2 of kinds) {
          for (const c3 of kinds) {
            const result = await calculate('sanshan-shengbei', {
              currentTime,
              question: '此事走势如何？',
              sanshanShengbei: {
                method: 'manual',
                casts: [c0, c1, c2, c3],
              },
            });
            const data = result.data as SanshanShengbeiData;
            assert.ok(data.base.juNumber >= 1 && data.base.juNumber <= 81);
            seenJu.add(data.base.juNumber);
            const allText = `${JSON.stringify(data)}\n${result.prompt.text}`;
            assert.doesNotMatch(allText, /(?:神明|国王|大王|二王|三王)(?:受克|被克|被制|死绝|入墓)/);
            assert.doesNotMatch(result.prompt.text, /资料口径与敬神规范|当代原创三进制演局算法|严禁出现|借贷|合同|审批|时间表/);
          }
        }
      }
    }
    assert.equal(seenJu.size, 81);
  });

  test('物理双杯概率（50% 圣 / 25% 笑 / 25% 阴）与随机笑杯复掷边界', async () => {
    // 0.1 -> 0 (yang), 0.7 -> 1 (yin)
    const samples = [
      [0.1, 0.7, 'sacred'],
      [0.7, 0.1, 'sacred'],
      [0.1, 0.1, 'laugh'],
      [0.7, 0.7, 'yin'],
    ] as const;

    for (const [a, b, expected] of samples) {
      const seq = [a, b];
      let idx = 0;
      const rng = randomContext(() => seq[idx++ % seq.length]!);
      assert.equal(rollPhysicalBei(rng).kind, expected);
    }

    // 四筶：圣(0.1,0.7) / 笑(0.1,0.1) / 笑(0.1,0.1) / 阴(0.7,0.7)
    // 第1笑槽位复掷：第1次笑(0.1,0.1) -> 第2次圣(0.1,0.7) 落地停止
    // 第2笑槽位复掷：连掷3次笑(0.1,0.1) x3 -> suspended
    const seq = [
      0.1, 0.7,
      0.1, 0.1,
      0.1, 0.1,
      0.7, 0.7,
      // recast slot 1:
      0.1, 0.1,
      0.1, 0.7,
      // recast slot 2:
      0.1, 0.1,
      0.1, 0.1,
      0.1, 0.1,
    ];
    let idx = 0;
    const res = await calculateSanshanShengbei(
      { question: '测试随机复掷', sanshanShengbei: { method: 'random' } },
      currentTime,
      () => seq[idx++]!,
    );
    assert.equal(idx, seq.length);
    assert.deepEqual(res.data.draw.casts, ['sacred', 'laugh', 'laugh', 'yin']);
    assert.equal(res.data.evolution.mode, '双眼转圜');
    assert.equal(res.data.evolution.recastTraces.length, 2);
    assert.equal(res.data.evolution.recastTraces[0]!.status, 'resolved');
    assert.equal(res.data.evolution.recastTraces[0]!.finalKind, 'sacred');
    assert.deepEqual(res.data.evolution.recastTraces[0]!.throws, ['laugh', 'sacred']);
    assert.equal(res.data.evolution.recastTraces[1]!.status, 'suspended');
    assert.equal(res.data.evolution.recastTraces[1]!.throws.length, 3);
    assert.doesNotMatch(JSON.stringify(res), /"(?:randomTrace|replay|seed)"/);
  });

  test('演化形态、五种营盘策略、特殊格局与真太阳时均精确命中', async () => {
    // 五种营盘
    assert.equal(resolvePatrolStrategy([1, 1, 1, 1]).id, 'wenying');
    assert.equal(resolvePatrolStrategy([-1, 1, 1, 1]).id, 'xunjing');
    assert.equal(resolvePatrolStrategy([-1, -1, 1, -1]).id, 'wuying');
    assert.equal(resolvePatrolStrategy([1, 1, -1, -1]).id, 'anmiao');
    assert.equal(resolvePatrolStrategy([1, 1, 1, 0]).id, 'guanhou');

    // 古枫生莲 + 先抑后扬 + 单眼破局：base = (1, -1, 0, -1) -> balance = -1, recast slot 2 -> sacred, recast or base...
    // 测试 ['sacred', 'yin', 'laugh', 'laugh'] -> baseBalance = 0, slot 2 -> sacred, slot 3 -> sacred => target (1, -1, 1, 1), delta = +2
    const lotus = await calculate('sanshan-shengbei', {
      currentTime,
      question: '僵局能否打破？',
      sanshanShengbei: {
        method: 'manual',
        casts: ['sacred', 'yin', 'laugh', 'laugh'],
        recasts: [
          { slot: 2, throws: ['sacred'] },
          { slot: 3, throws: ['sacred'] },
        ],
      },
    });
    const lotusData = lotus.data as SanshanShengbeiData;
    assert.equal(lotusData.evolution.mode, '双眼转圜');
    assert.equal(lotusData.evolution.trend, '云开见霁');
    assert.equal(lotusData.climate.id, 'lian');
    assert.ok(lotusData.formations.some((f) => f.id === 'gufeng-shenglian'));

    // 单眼破局：['sacred', 'sacred', 'laugh', 'sacred'] -> slot 2 -> sacred
    const singleEye = await calculate('sanshan-shengbei', {
      currentTime,
      question: '临门如何破局？',
      sanshanShengbei: {
        method: 'manual',
        casts: ['sacred', 'sacred', 'laugh', 'sacred'],
        recasts: [{ slot: 2, throws: ['sacred'] }],
      },
    });
    assert.equal((singleEye.data as SanshanShengbeiData).evolution.mode, '单眼破局');

    // 四圣满盈 + 界石铁局
    const fullSacred = await calculate('sanshan-shengbei', {
      currentTime,
      question: '全盘大顺吗？',
      sanshanShengbei: { method: 'manual', casts: ['sacred', 'sacred', 'sacred', 'sacred'] },
    });
    const fullSacredData = fullSacred.data as SanshanShengbeiData;
    assert.equal(fullSacredData.base.juNumber, 81);
    assert.equal(fullSacredData.evolution.mode, '界石铁局');
    assert.equal(fullSacredData.patrol.final.id, 'wenying');
    assert.ok(fullSacredData.formations.some((f) => f.id === 'sisheng-manying'));

    // 四阴封山
    const fullYin = await calculate('sanshan-shengbei', {
      currentTime,
      question: '此刻能动吗？',
      sanshanShengbei: { method: 'manual', casts: ['yin', 'yin', 'yin', 'yin'] },
    });
    const fullYinData = fullYin.data as SanshanShengbeiData;
    assert.equal(fullYinData.base.juNumber, 1);
    assert.equal(fullYinData.patrol.final.id, 'anmiao');
    assert.ok(fullYinData.formations.some((f) => f.id === 'siyin-fengshan'));

    // 云雾笑山 + 手工未复掷保留 pending + 先顺后敛
    const cloudy = await calculate('sanshan-shengbei', {
      currentTime,
      question: '要不要签？',
      sanshanShengbei: {
        method: 'manual',
        casts: ['laugh', 'laugh', 'laugh', 'sacred'],
      },
    });
    const cloudyData = cloudy.data as SanshanShengbeiData;
    assert.equal(cloudyData.evolution.mode, '云雾笑山');
    assert.equal(cloudyData.evolution.hasPendingRecast, true);
    assert.equal(cloudyData.evolution.trend, '活眼未落');

    const reverseDown = await calculate('sanshan-shengbei', {
      currentTime,
      question: '后续如何？',
      sanshanShengbei: {
        method: 'manual',
        casts: ['sacred', 'laugh', 'laugh', 'sacred'],
        recasts: [
          { slot: 1, throws: ['yin'] },
          { slot: 2, throws: ['yin'] },
        ],
      },
    });
    // base balance = +2, target balance = 0 (not <0), test 1,-1,laugh,laugh -> (-1, -1) => base 0, or sacred,sacred,laugh,laugh -> (+2 -> -2? wait: +1+1-1-1 = 0). Wait: (sacred, laugh, laugh, laugh) -> base +1, target = +1-1-1-1 = -2!
    void reverseDown;
    const realReverseDown = await calculate('sanshan-shengbei', {
      currentTime,
      question: '后续会转弱吗？',
      sanshanShengbei: {
        method: 'manual',
        casts: ['sacred', 'laugh', 'laugh', 'laugh'],
        recasts: [
          { slot: 1, throws: ['yin'] },
          { slot: 2, throws: ['yin'] },
          { slot: 3, throws: ['yin'] },
        ],
      },
    });
    const rrd = realReverseDown.data as SanshanShengbeiData;
    assert.equal(rrd.base.balance, 1);
    assert.equal(rrd.target.balance, -2);
    assert.ok(rrd.formations.some((f) => f.id === 'benzhi-nizhuan-down'));

    // 真太阳时
    const solarRes = await calculate('sanshan-shengbei', {
      currentTime,
      question: '此刻求测',
      sanshanShengbei: {
        method: 'manual',
        casts: ['sacred', 'sacred', 'laugh', 'yin'],
        recasts: [{ slot: 2, throws: ['sacred'] }],
        timeStandard: 'true-solar',
        longitude: 102.7,
      },
    });
    const solarData = solarRes.data as SanshanShengbeiData;
    assert.equal(solarData.timeStandard, 'true-solar');
    assert.equal(solarData.longitude, 102.7);
  });

  test('严格拒绝非法起局输入', async () => {
    const badCases = [
      { method: 'random', casts: ['sacred', 'sacred', 'sacred', 'sacred'] },
      { method: 'manual' },
      { method: 'interactive', casts: ['sacred', 'sacred', 'sacred', 'sacred'], recasts: [{ slot: 0, throws: ['sacred'] }] },
      { method: 'manual', casts: ['laugh', 'sacred', 'sacred', 'sacred'], recasts: [{ slot: 0, throws: ['sacred'] }, { slot: 0, throws: ['yin'] }] },
      { method: 'manual', casts: ['laugh', 'sacred', 'sacred', 'sacred'], recasts: [{ slot: 0, throws: ['sacred', 'laugh'] }] },
      { method: 'manual', casts: ['laugh', 'sacred', 'sacred', 'sacred'], recasts: [{ slot: 0, throws: ['laugh', 'laugh', 'laugh', 'sacred'] }] },
      { method: 'random', timeStandard: 'beijing', longitude: 116.4 },
      { method: 'random', timeStandard: 'true-solar' },
    ];
    for (const cfg of badCases) {
      await assert.rejects(() => calculate('sanshan-shengbei', { question: '问题', currentTime, sanshanShengbei: cfg }));
    }
  });

  test('追问不重掷、防篡改校验与全主题目录覆盖', async () => {
    const saved = JSON.parse(
      JSON.stringify(
        await calculate('sanshan-shengbei', {
          currentTime,
          question: '工作方向如何？',
          sanshanShengbei: { method: 'random' },
        }),
      ),
    );

    const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        value: { getRandomValues() { throw new Error('追问不应调用随机数'); } },
      });
      const same = await reprompt({
        method: 'sanshan-shengbei',
        result: saved,
        currentTime,
        question: '工作方向如何？',
      });
      assert.equal(same.prompt.text, saved.prompt.text);

      for (const topic of catalog['sanshan-shengbei'].topicIds) {
        const subtopics = (catalog['sanshan-shengbei'].subtopics as Record<string, { id: string; label: string }[]>)[topic] ?? [];
        for (const sub of subtopics) {
          const next = await reprompt({
            method: 'sanshan-shengbei',
            result: saved,
            question: '继续看细节',
            prompt: { topicId: topic, subtopicId: sub.id },
          });
          assert.match(next.prompt.text, /继续看细节/);
        }
      }
    } finally {
      if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto);
      else Reflect.deleteProperty(globalThis, 'crypto');
    }

    for (const mutate of [
      (d: SanshanShengbeiData) => { d.base.juNumber = d.base.juNumber === 1 ? 2 : 1; },
      (d: SanshanShengbeiData) => { d.target.juNumber = d.target.juNumber === 1 ? 2 : 1; },
      (d: SanshanShengbeiData) => { d.patrol.final.id = d.patrol.final.id === 'wenying' ? 'anmiao' : 'wenying'; },
      (d: SanshanShengbeiData) => { d.ganzhi.day = '甲子'; },
    ]) {
      const altered = JSON.parse(JSON.stringify(saved));
      mutate(altered.data);
      if (altered.data.ganzhi.day === saved.data.ganzhi.day && saved.data.ganzhi.day === '甲子') {
        altered.data.ganzhi.day = '乙丑';
      }
      await assert.rejects(() => reprompt({ method: 'sanshan-shengbei', result: altered, question: '追问' }));
    }
  });

  test('Worker HTTP API 与 MCP 工具端到端调用正常', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'sanshan-shengbei' };
    const send = async (path: string, body: unknown) =>
      worker.fetch(
        new Request(`https://example.com${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify(body),
        }),
        env,
      );

    const input = {
      currentTime,
      question: '这笔合作如何推进？',
      sanshanShengbei: {
        method: 'manual',
        casts: ['sacred', 'laugh', 'sacred', 'sacred'],
        recasts: [{ slot: 1, throws: ['sacred'] }],
      },
    };

    const calcRes = await send('/api/calculate', { method: 'sanshan-shengbei', input });
    assert.equal(calcRes.status, 200);
    const calcBody = await calcRes.json() as { method: string; prompt: { text: string } };
    assert.equal(calcBody.method, 'sanshan-shengbei');
    assert.match(calcBody.prompt.text, /三山圣筶/);

    const repromptRes = await send('/api/prompt', { method: 'sanshan-shengbei', result: calcBody, question: '何时动身？' });
    assert.equal(repromptRes.status, 200);

    const mcpRes = await send('/mcp', {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'sanshan-shengbei', arguments: input },
    });
    assert.equal(mcpRes.status, 200);
    const mcpBody = await mcpRes.json() as { result: { structuredContent: { method: string } } };
    assert.equal(mcpBody.result.structuredContent.method, 'sanshan-shengbei');
  });

  describe('ssgw', () => {
    const currentTime = '2025-01-01T00:00:00Z';
    const input = { currentTime, question: '工作如何', ssgw: { method: 'manual', number: 1 } };

    test('92 支签均有可引用的签文与分类解说', async () => {
      const ids = new Set<number>();
      for (let number = 1; number <= 92; number++) {
        const result = await calculate('ssgw', { ...input, ssgw: { method: 'manual', number } });
        ids.add(result.data.number);
        assert.equal(result.data.number, number);
        assert.ok(result.prompt.text.includes(result.data.poem), String(number));
        const coreMeaning = result.data.details['此签核心']?.trim();
        for (const [key, value] of Object.entries(result.data.details)) {
          if (!value.trim()) continue;
          if (key === '核心寓意' && coreMeaning && value.trim() === coreMeaning) continue;
          assert.ok(result.prompt.text.includes(`${key}：${value}`), `${number}/${key}`);
        }
      }
      assert.equal(ids.size, 92);
      const crossReference = await calculate('ssgw', { ...input, ssgw: { method: 'manual', number: 36 } });
      assert.match(crossReference.data.story, /第5签/);
      assert.doesNotMatch(crossReference.prompt.text, /第5签/);
    });

    test('随机、指定签号与求签时间保持实际结果，不暴露随机轨迹', async () => {
      const first = await calculateSsgw({ question: '问题', ssgw: { method: 'random' } }, currentTime, () => 0);
      const last = await calculateSsgw({ question: '问题', ssgw: { method: 'random' } }, currentTime, () => 0.999);
      assert.equal(first.data.number, 1); assert.equal(last.data.number, 92);
      for (const instant of [currentTime, '2024-02-04T08:20:00Z', '2024-02-04T08:30:00Z', '2025-02-28T15:00:00Z', '2025-02-28T16:00:00Z']) {
        const result = await calculate('ssgw', { ...input, currentTime: instant });
        assert.equal(result.data.timestamp, Date.parse(instant));
        assert.ok(result.data.timeBasis);
        assert.equal(Object.keys(result.data.ganzhi).length, 4);
      }
      const random = await calculate('ssgw', { question: '问题', currentTime });
      assert.ok(random.data.number >= 1 && random.data.number <= 92);
      assert.doesNotMatch(JSON.stringify(random), /"(?:seed|samples|randomTrace)"|随机轨迹|随机种子|\bseed\b|\breplay\b|重放/i);
      for (const settings of [{ method: 'manual' }, { method: 'manual', number: 93 }, { method: 'random', number: 1 }, { number: 1 }, { method: 'random', seed: 'x' }]) {
        await assert.rejects(() => calculate('ssgw', { question: '问题', ssgw: settings }));
      }
    });

    test('追问复用同一签号并重新核验签面，不能注入伪造资料', async () => {
      const saved = JSON.parse(JSON.stringify(await calculate('ssgw', input)));
      saved.data.evidenceAnalysis.principal.poem = '伪造证据';
      const next = await reprompt({ method: 'ssgw', result: saved, question: '财务怎么做', prompt: { topicId: 'wealth', subtopicId: 'income' } });
      assert.ok(next.prompt.text.includes(saved.data.poem));
      assert.match(next.prompt.text, /财务怎么做/);
      assert.match(next.prompt.text, /收入与积累/);
      assert.doesNotMatch(next.prompt.text, /伪造证据/);
      for (const mutate of [
        (d: any) => { d.poem = '伪造签诗'; },
        (d: any) => { d.details.事业 = '伪造解说'; },
        (d: any) => { d.ganzhi.day = '甲子'; },
        (d: any) => { d.draw.selectedNumber = 2; },
      ]) {
        const altered = structuredClone(saved);
        mutate(altered.data);
        await assert.rejects(() => reprompt({ method: 'ssgw', result: altered, question: '追问' }));
      }
      for (const topic of catalog.ssgw.topicIds) {
        const subtopics = (catalog.ssgw.subtopics as Record<string, { id: string; label: string }[]>)[topic] ?? [];
        for (const subtopic of subtopics) {
          const result = await reprompt({ method: 'ssgw', result: saved, question: '追问', prompt: { topicId: topic, subtopicId: subtopic.id } });
          assert.ok(result.prompt.text.split('【解读选择】')[1].includes(subtopic.label));
        }
      }
    });

    test('Worker HTTP 与 MCP 调用共享灵签实现', async () => {
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'ssgw' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
      const response = await send('/api/calculate', { method: 'ssgw', input });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.data.number, 1);
      assert.equal((await send('/api/prompt', { method: 'ssgw', result, question: '追问' })).status, 200);
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ssgw', arguments: input } });
      assert.equal(mcp.status, 200);
      assert.equal((await mcp.json()).result.structuredContent.data.number, 1);
    });

    test('掷圣杯按双杯独立正反概率分布（50% 圣杯、25% 笑杯、25% 阴杯）', () => {
      const fromSeq = (seq: number[]) => {
        let i = 0;
        return rollShengbeiResult(() => seq[i++]!);
      };

      const sacredA = fromSeq([0.1, 0.9]);
      assert.equal(sacredA.kind, 'sacred');
      assert.equal(sacredA.ok, true);
      assert.deepEqual(sacredA.pair, ['yang', 'yin']);

      const sacredB = fromSeq([0.9, 0.1]);
      assert.equal(sacredB.kind, 'sacred');
      assert.equal(sacredB.ok, true);
      assert.deepEqual(sacredB.pair, ['yin', 'yang']);

      const laugh = fromSeq([0.1, 0.1]);
      assert.equal(laugh.kind, 'laugh');
      assert.equal(laugh.ok, false);
      assert.deepEqual(laugh.pair, ['yang', 'yang']);

      const yin = fromSeq([0.9, 0.9]);
      assert.equal(yin.kind, 'yin');
      assert.equal(yin.ok, false);
      assert.deepEqual(yin.pair, ['yin', 'yin']);
    });
  });
});

describe("zhouyi", () => {
  const currentTime = '2025-01-01T00:00:00Z';

  test('原文检索按卦分页，保留命中字段及可追溯版本', async () => {
    const result: any = await calculate('zhouyi', { query: { kind: 'search', text: '天行健' }, currentTime });
    assert.ok(result.data.result.items.some((item: any) => item.id === 1 && item.matches.some((match: any) => match.field === '大象')));
    const seen: number[] = [];
    let offset: number | null = 0, total = 0;
    do {
      const page: any = await calculate('zhouyi', { query: { kind: 'search', text: '象曰', offset, limit: 7 }, currentTime });
      total = page.data.result.total;
      for (const item of page.data.result.items) { seen.push(item.id); assert.equal(item.sourceUrl, undefined); assert.ok(item.matches.every((m: any) => m.excerpt.includes('象曰'))); }
      offset = page.data.result.nextOffset;
    } while (offset !== null);
    assert.equal(total, 64); assert.equal(seen.length, 64); assert.equal(new Set(seen).size, 64);
    const empty: any = await calculate('zhouyi', { query: { kind: 'search', text: '不存在的字串' }, currentTime });
    assert.equal(empty.data.result.total, 0); assert.equal(empty.data.result.nextOffset, null);
  });

  test('六爻 64 卦与 384 种动爻只引用实际卦象和动爻原文', async () => {
    await ensureZhouyiTextsLoaded();
    const allHexagrams = getAllHexagrams();
    for (const item of hexagrams) for (let line = 1; line <= 6; line++) {
      const code = item.binarySymbol.slice(3) + item.binarySymbol.slice(0, 3);
      const yaos = [...code].map((bit, index) => index + 1 === line ? bit === '1' ? 9 : 6 : bit === '1' ? 7 : 8);
      const result: any = await calculate('liuyao', { question: '问题', currentTime, liuyao: { method: 'manual', yaos }, prompt: { includeClassics: true } });
      assert.equal(result.data.originalName, item.name);
      const expected = allHexagrams.find((hexagram) => hexagram.id === item.id)!, currentLine = expected.yaos[line - 1];
      assert.ok(result.prompt.text.includes(currentLine.yaoCi), `${item.name}/${line}`);
      assert.ok(result.prompt.text.includes(currentLine.xiaoXiang), `${item.name}/${line}`);
      assert.ok(result.prompt.text.includes(expected.tuanCi), item.name);
      assert.match(result.prompt.text, /经文来源.*CC BY-SA 4\.0/);
      assert.doesNotMatch(result.prompt.text, /https?:\/\//);
    }
    const plain: any = await calculate('liuyao', { question: '问题', currentTime, liuyao: { method: 'manual', yaos: [7, 7, 7, 7, 7, 7] } });
    assert.doesNotMatch(plain.prompt.text, /【周易经文】/);
    const follow = await reprompt({ method: 'liuyao', result: plain, question: '继续问', prompt: { includeClassics: true } });
    assert.match(follow.prompt.text, /大哉乾元/); assert.match(follow.prompt.text, /继续问/);
    for (const [yao, phrase] of [[9, '用九：见群龙无首'], [6, '用六：利永贞']] as const) {
      const six: any = await calculate('liuyao', { question: '问题', currentTime, liuyao: { method: 'manual', yaos: Array(6).fill(yao) }, prompt: { includeClassics: true } });
      assert.ok(six.prompt.text.includes(phrase));
    }
  });

  test('梅花与六爻时间范围的经典资料跟随保存的卦与动爻', async () => {
    await ensureZhouyiTextsLoaded();
    const allHexagrams = getAllHexagrams();
    const meihua: any = await calculate('meihua', { question: '问题', currentTime, meihua: { method: 'number', number: 123 }, prompt: { includeClassics: true } });
    const text = allHexagrams.find((item) => item.name === meihua.data.originalName)!;
    assert.ok(meihua.prompt.text.includes(text.yaos[meihua.data.movingYao.position - 1].xiaoXiang));
    assert.match((await reprompt({ method: 'meihua', result: meihua, question: '继续', prompt: { includeClassics: true } })).prompt.text, /经文来源/);
    const ranged: any = await calculate('liuyao', { question: '问题', currentTime, range: { start: '2024-02-04T07:00:00Z', end: '2024-02-04T09:00:00Z' }, liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] }, prompt: { includeClassics: true } });
    assert.ok(ranged.data.branches.length > 1); assert.match(ranged.prompt.text, /潜龙勿用/);
    assert.match((await reprompt({ method: 'liuyao', result: ranged, question: '继续', prompt: { includeClassics: true } })).prompt.text, /潜龙勿用/);
  });

  test('原文可保存追问，拒绝篡改；HTTP 和 MCP 公开同一资料', async () => {
    const result: any = await calculate('zhouyi', { query: { kind: 'hexagram', id: 1 }, question: '问题', currentTime });
    const next = await reprompt({ method: 'zhouyi', result, question: '继续问' }); assert.match(next.prompt.text, /继续问/);
    const bad = structuredClone(result); bad.data.result.hexagram.guaCi = '伪造';
    await assert.rejects(() => reprompt({ method: 'zhouyi', result: bad, question: '继续问' }), /不一致/);
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'zhouyi,liuyao' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);
    const input = { query: { kind: 'hexagram', id: 2, line: 1 }, question: '问题', currentTime };
    const response = await send('/api/calculate', { method: 'zhouyi', input }); assert.equal(response.status, 200); const saved = await response.json();
    assert.equal((await send('/api/prompt', { method: 'zhouyi', result: saved, question: '追问' })).status, 200);
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'zhouyi', arguments: input } });
    assert.deepEqual((await mcp.json()).result.structuredContent.data, saved.data);
  });

  describe('zhouyi wings', () => {
    const currentTime = '2025-01-01T00:00:00Z';

    test('十翼原文收录完整：文言、系辞上下、说卦、序卦、杂卦均可检索', async () => {
      await ensureZhouyiLoaded();
      const allWings = getAllWings();
      assert.equal(allWings.filter((w) => w.wing === '文言传').length, 2);
      assert.equal(allWings.filter((w) => w.wing === '系辞上传').length, 12);
      assert.equal(allWings.filter((w) => w.wing === '系辞下传').length, 12);
      assert.equal(allWings.filter((w) => w.wing === '说卦传').length, 11);
      assert.equal(allWings.filter((w) => w.wing === '序卦传').length, 2);
      assert.equal(allWings.filter((w) => w.wing === '杂卦传').length, 1);

      const wenyan = searchZhouyiWings({ wing: '文言', chapter: '乾文言' });
      assert.equal(wenyan.total, 1);
      assert.match(wenyan.items[0].text, /元者，善之长也/);

      const xiciShang = searchZhouyiWings({ wing: '系辞上', text: '一阴一阳之谓道' });
      assert.equal(xiciShang.total, 1);
      assert.equal(xiciShang.items[0].chapter, '第五章');
      assert.ok(xiciShang.items[0].excerpt?.includes('一阴一阳之谓道'));

      const xiciXia = searchZhouyiWings({ wing: '系辞下', text: '天地之大德曰生' });
      assert.equal(xiciXia.total, 1);
      assert.equal(xiciXia.items[0].chapter, '第一章');

      const shuogua = searchZhouyiWings({ wing: '说卦', trigram: '震', text: '帝出乎震' });
      assert.equal(shuogua.total, 1);
      assert.equal(shuogua.items[0].chapter, '第五章');

      const xugua = searchZhouyiWings({ wing: '序卦', chapter: '上经' });
      assert.equal(xugua.total, 1);
      assert.match(xugua.items[0].text, /有天地，然后万物生焉/);

      const zagua = searchZhouyiWings({ wing: '杂卦', text: '乾刚坤柔' });
      assert.equal(zagua.total, 1);
      assert.match(zagua.items[0].text, /君子道长，小人道忧也/);

      const apiResult: any = await calculate('zhouyi', {
        query: { kind: 'wings', wing: '说卦传', trigram: '乾', text: '乾为天' },
        question: '乾卦有哪些万物类象？',
        currentTime,
      });
      assert.equal(apiResult.data.result.kind, 'wings');
      assert.equal(apiResult.data.result.total, 1);
      assert.match(apiResult.prompt.text, /乾为天，为圜，为君/);

      const follow = await reprompt({
        method: 'zhouyi',
        result: apiResult,
        question: '再看坤卦类象',
      });
      assert.match(follow.prompt.text, /再看坤卦类象/);
    });

    test('梅花与六爻在开启 includeClassics 时附带《说卦传》及《文言》《系辞》片段', async () => {
      await Promise.all([ensureZhouyiLoaded(), ensureYilinLoaded()]);
      const meihuaDirect = selectMeihuaClassics({
        trigrams: ['乾', '兑'],
        relation: '体克用',
        originalHexagram: '天泽履',
        changedHexagram: '乾为天',
      });
      assert.ok(meihuaDirect.some((item) => item.book === '周易·说卦传' && item.title === '乾卦类象' && item.quote.includes('乾为天')));
      assert.ok(meihuaDirect.some((item) => item.book === '周易·说卦传' && item.title === '兑卦类象' && item.quote.includes('兑为泽')));
      assert.ok(meihuaDirect.some((item) => item.book === '周易·文言传' && item.chapter === '乾文言'));
      assert.ok(meihuaDirect.some((item) => item.book === '周易·系辞上传'));

      const liuyaoDirect = selectLiuyaoClassics({
        movingCount: 1,
        originalHexagram: '乾为天',
        changedHexagram: '天风姤',
      });
      assert.ok(liuyaoDirect.some((item) => item.book === '周易·说卦传' && item.title === '乾卦类象'));
      assert.ok(liuyaoDirect.some((item) => item.book === '周易·文言传' && item.chapter === '乾文言'));
      assert.ok(liuyaoDirect.some((item) => item.book === '周易·系辞下传' && item.quote.includes('吉凶悔吝者，生乎动者也')));

      const meihuaPlain: any = await calculate('meihua', {
        question: '出行如何',
        currentTime,
        meihua: { method: 'number', number: 123 },
      });
      assert.ok(!meihuaPlain.prompt.text.includes('周易·说卦传'));

      const meihuaWithClassics: any = await calculate('meihua', {
        question: '出行如何',
        currentTime,
        meihua: { method: 'number', number: 123 },
        prompt: { includeClassics: true },
      });
      assert.ok(meihuaWithClassics.prompt.text.includes('周易·说卦传'));

      const liuyaoPlain: any = await calculate('liuyao', {
        question: '求财如何',
        currentTime,
        liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
      });
      assert.ok(!liuyaoPlain.prompt.text.includes('周易·说卦传'));

      const liuyaoWithClassics: any = await calculate('liuyao', {
        question: '求财如何',
        currentTime,
        liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
        prompt: { includeClassics: true },
      });
      assert.ok(liuyaoWithClassics.prompt.text.includes('周易·说卦传'));
      assert.ok(liuyaoWithClassics.prompt.text.includes('周易·文言传'));
      assert.ok(liuyaoWithClassics.prompt.text.includes('周易·系辞下传'));
    });
  });

  test('《焦氏易林》覆盖 4,096 卦变林辞并支持简繁异体与全名查询', async () => {
    await ensureYilinLoaded();
    assert.equal(YILIN_HEXAGRAM_ORDER.length, 64);

    let nonEmptyCount = 0;
    for (const base of YILIN_HEXAGRAM_ORDER) {
      for (const target of YILIN_HEXAGRAM_ORDER) {
        const entry = getYilinEntry(base, target);
        assert.ok(entry && entry.text.length > 0, `${base}→${target} 应有林辞`);
        nonEmptyCount += 1;
      }
    }
    assert.equal(nonEmptyCount, 4096);

    const qianKun = queryYilinEntry('乾', '坤');
    assert.equal(qianKun.key, '乾之坤');
    assert.equal(qianKun.text, '招殃來螫害我邦國病傷手足不得安息');

    const qianQian = queryYilinEntry('乾', '乾');
    assert.equal(qianQian.key, '乾之乾');
    assert.match(qianQian.text, /^道陟多阪/);

    assert.equal(normalizeYilinHexagramName('乾为天'), '乾');
    assert.equal(normalizeYilinHexagramName('归妹'), '歸妹');
    assert.equal(normalizeYilinHexagramName('讼卦'), '訟');
    assert.equal(queryYilinEntry('乾为天', '坤为地').key, '乾之坤');

    assert.throws(() => queryYilinEntry('无效卦', '坤'), /不是有效的六十四卦名/);
    assert.throws(() => queryYilinEntry('乾', ''), /不是有效的六十四卦名/);
  });

  test('梅花与六爻仅在开启 includeClassics 时附带《焦氏易林》片段，默认输出不变', async () => {
    await Promise.all([ensureYilinLoaded(), ensureZhouyiLoaded()]);
    const meihuaDirect = selectMeihuaClassics({
      trigrams: ['乾'],
      relation: '体用比和',
      originalHexagram: '乾为天',
      changedHexagram: '坤为地',
    });
    assert.ok(meihuaDirect.some((item) => item.book === '焦氏易林' && item.title === '乾之坤'));

    const liuyaoDirect = selectLiuyaoClassics({
      movingCount: 1,
      originalHexagram: '乾为天',
      changedHexagram: '天风姤',
    });
    assert.ok(liuyaoDirect.some((item) => item.book === '焦氏易林' && item.title === '乾之姤'));

    const currentTime = '2025-01-01T00:00:00Z';
    const meihuaDefault = await calculate('meihua', {
      question: '合作如何',
      currentTime,
      meihua: { method: 'number', number: 135 },
    });
    assert.ok(!meihuaDefault.prompt.text.includes('焦氏易林'));

    const meihuaWithClassics = await calculate('meihua', {
      question: '合作如何',
      currentTime,
      meihua: { method: 'number', number: 135 },
      prompt: { includeClassics: true },
    });
    assert.ok(meihuaWithClassics.prompt.text.includes('《焦氏易林》'));

    const liuyaoDefault = await calculate('liuyao', {
      question: '求财如何',
      currentTime,
      liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
    });
    assert.ok(!liuyaoDefault.prompt.text.includes('焦氏易林'));

    const liuyaoWithClassics = await calculate('liuyao', {
      question: '求财如何',
      currentTime,
      liuyao: { method: 'manual', yaos: [9, 7, 7, 7, 7, 7] },
      prompt: { includeClassics: true },
    });
    assert.ok(liuyaoWithClassics.prompt.text.includes('《焦氏易林》'));
  });

  test('术数术语百科词典覆盖全站 16 个分类、零空分类且消除跨类短字误匹配', () => {
    assert.ok(METAPHYSICS_TERMS.length >= 500);
    assert.equal(TERM_CATEGORIES.length, 16);

    // 每个分类均不得为空，5 大抽牌体系单牌全覆盖
    for (const cat of TERM_CATEGORIES) {
      assert.ok(listTermsByCategory(cat).length > 0, `分类不应为空：${cat}`);
    }
    assert.ok(listTermsByCategory('塔罗').length >= 78);
    assert.ok(listTermsByCategory('雷诺曼').length >= 36);
    assert.ok(listTermsByCategory('卢恩').length >= 24);
    assert.ok(listTermsByCategory('紫微').length >= 28);
    assert.ok(listTermsByCategory('牙牌').length >= 29);

    // 修复回归：塔罗小牌不得误命中紫微「化权」或仅花色总纲
    assert.equal(lookupMetaphysicsTerm('权杖十')?.term, '权杖十');
    assert.equal(lookupMetaphysicsTerm('权杖十', { category: '塔罗' })?.term, '权杖十');
    assert.equal(lookupMetaphysicsTerm('圣杯五')?.term, '圣杯五');
    assert.equal(lookupMetaphysicsTerm('圣杯五', { category: '塔罗' })?.term, '圣杯五');

    // 分类优先防串味：同名术语按术数体系分流
    assert.equal(lookupMetaphysicsTerm('腾蛇', { category: '奇门' })?.category, '奇门');
    assert.equal(lookupMetaphysicsTerm('腾蛇', { category: '六壬' })?.category, '六壬');
    assert.equal(lookupMetaphysicsTerm('螣蛇', { category: '六爻' })?.category, '六爻');
    assert.equal(lookupMetaphysicsTerm('太阳', { category: '塔罗' })?.category, '塔罗');
    assert.equal(lookupMetaphysicsTerm('太阳', { category: '占星' })?.term, '太阳（行星）');

    // 基础与新增各系统核心术语精确查找
    assert.equal(lookupMetaphysicsTerm('甲')?.term, '甲木');
    assert.equal(lookupMetaphysicsTerm('子')?.term, '子水');
    assert.equal(lookupMetaphysicsTerm('cross')?.term, '十字架');
    assert.equal(lookupMetaphysicsTerm('【紫微星】')?.term, '紫微星');
    assert.equal(lookupMetaphysicsTerm('生年紫微星')?.term, '紫微星');
    assert.equal(lookupMetaphysicsTerm('开门', { category: '奇门' })?.category, '奇门');
    assert.equal(lookupMetaphysicsTerm('贼克课', { category: '六壬' })?.category, '六壬');
    assert.equal(lookupMetaphysicsTerm('上升点', { category: '占星' })?.category, '占星');
    assert.equal(lookupMetaphysicsTerm('罗睺', { category: '七政宿曜' })?.category, '七政宿曜');
    assert.equal(lookupMetaphysicsTerm('生气', { category: '风水' })?.category, '风水');
    assert.equal(lookupMetaphysicsTerm('生产者', { category: '人类图与玛雅' })?.category, '人类图与玛雅');
    assert.equal(lookupMetaphysicsTerm('费胡', { category: '卢恩' })?.category, '卢恩');
    assert.equal(lookupMetaphysicsTerm('不同', { category: '牙牌' })?.category, '牙牌');

    const baziTerms = listTermsByCategory('八字');
    assert.ok(baziTerms.length > 0);
    assert.ok(baziTerms.every((item) => item.category === '八字'));

    const searched = searchMetaphysicsTerms('滴天髓', { category: '八字', limit: 5 });
    assert.ok(searched.length > 0 && searched.length <= 5);
    assert.ok(searched.every((item) => item.category === '八字'));
  });
});

describe("zhuge", () => {
  const currentTime = '2025-01-01T00:00:00Z';
  const base = { question: '工作如何？', currentTime };

  test('诸葛神数卜一一按二画取第 211 签', async () => {
    const { data } = await calculate('zhuge', { ...base, zhuge: { text: '卜一一' } });
    assert.equal(data.mode, 'text');
    assert.deepEqual(data.strokes, [2, 1, 1]);
    assert.equal(data.number, 211);
  });

  test('诸葛神数三字取数、追问校验及主题细项', async () => {
    assert.ok(Object.keys(strokes).length > 0);
    const saved = JSON.parse(JSON.stringify(await calculate('zhuge', { ...base, zhuge: { text: '定乾坤' } })));
    assert.equal(saved.data.mode, 'text');
    const next = await reprompt({ method: 'zhuge', result: saved, question: '财务如何', prompt: { topicId: 'wealth', subtopicId: 'income' } });
    assert.match(next.prompt.text, /财务如何/);
    assert.match(next.prompt.text.split('【解读选择】')[1], /收入与积累/);
    for (const mutate of [
      (data: any) => { data.strokes[0] = 99; },
      (data: any) => { data.number = 1; },
      (data: any) => { data.sign.poem = '伪造签诗'; },
      (data: any) => { data.interpretation.condition = '伪造释义'; },
    ]) {
      const altered = structuredClone(saved); mutate(altered.data);
      await assert.rejects(() => reprompt({ method: 'zhuge', result: altered, question: '追问' }), /不一致/);
    }
    const baseline = JSON.parse(readFileSync(new URL('../fixtures/prompt-capabilities-baseline.json', import.meta.url), 'utf8'));
    const original = baseline.promptCapabilities.find((item: any) => item.methodId === 'zhuge');
    assert.deepEqual(catalog.zhuge.topicIds, original.topicIds);
    assert.deepEqual(catalog.zhuge.subtopics, original.subtopics);
    for (const [topicId, choices] of Object.entries(catalog.zhuge.subtopics)) {
      for (const choice of choices as { id: string; label: string }[]) {
        const result = await reprompt({ method: 'zhuge', result: saved, question: '追问', prompt: { topicId, subtopicId: choice.id } });
        assert.ok(result.prompt.text.split('【解读选择】')[1].includes(choice.label));
      }
    }
  });

  test('诸葛神数支持数字取签及追问篡改校验', async () => {
    const saved = JSON.parse(JSON.stringify(await calculate('zhuge', { ...base, zhuge: { method: 'numbers', numbers: [3, 6, 8] } })));
    assert.equal(saved.data.mode, 'numbers');
    assert.equal(saved.data.number, 368);
    assert.match(saved.prompt.text, /报数：3、6、8/);
    const next = await reprompt({ method: 'zhuge', result: saved, question: '感情走向', prompt: { topicId: 'relationship' } });
    assert.match(next.prompt.text, /感情走向/);
    const altered = structuredClone(saved); altered.data.number = 1;
    await assert.rejects(() => reprompt({ method: 'zhuge', result: altered, question: '追问' }), /不一致/);
  });

  test('诸葛神数五枚铜钱覆盖全部三十二课、支持随机/手工与追问校验', async () => {
    const numbers = new Set<number>();
    for (let number = 0; number < 32; number++) {
      const pattern = number.toString(2).padStart(5, '0');
      const result = await calculate('zhuge', { ...base, zhuge: { method: 'coins', pattern } });
      assert.equal(result.data.mode, 'coins');
      numbers.add(result.data.number);
      assert.equal(result.data.draws.length, 5);
      assert.equal(result.data.draws.map((item) => item.symbol === '●' ? '1' : '0').join(''), pattern);
      assert.ok(result.prompt.text.includes(result.data.poem));
      assert.ok(result.prompt.text.includes(result.data.interpretation.interpretation));
      if (result.data.interpretation.classicalImage) assert.ok(result.prompt.text.includes(result.data.interpretation.classicalImage.quote));
    }
    assert.equal(numbers.size, 32);

    let index = 0;
    const samples = [0.9, 0.1, 0.9, 0.1, 0.9];
    const rand = await calculateZhuge({ ...base, zhuge: { method: 'coins' } }, currentTime, () => samples[index++]);
    assert.equal(rand.data.mode, 'coins');
    assert.equal(rand.data.symbol, '●○●○●');
    assert.equal(rand.data.draw.method, 'random');
    assert.equal(index, 5);
    assert.doesNotMatch(JSON.stringify(rand), /"(?:seed|samples|randomTrace)"|随机轨迹|随机种子|\breplay\b/i);

    for (const pattern of ['阳阴阳阴阳', '正反正反正', '公字公字公', '10101', '●○●○●']) {
      const manual = await calculate('zhuge', { ...base, zhuge: { method: 'coins', pattern } });
      assert.equal(manual.data.symbol, '●○●○●');
      assert.equal(manual.data.draw.method, 'manual');
    }
    await assert.rejects(() => calculate('zhuge', { ...base, zhuge: { method: 'coins', pattern: '0102' } }));
    await assert.rejects(() => calculate('zhuge', { ...base, zhuge: { method: 'text', pattern: '10101' } }));

    const savedCoins = JSON.parse(JSON.stringify(await calculate('zhuge', { ...base, zhuge: { method: 'coins', pattern: '10101' } })));
    const followed = await reprompt({ method: 'zhuge', result: savedCoins, question: '财务如何？', prompt: { topicId: 'wealth', subtopicId: 'income' } });
    assert.match(followed.prompt.text, /财务如何/);
    assert.match(followed.prompt.text.split('【解读选择】')[1], /收入与积累/);
    for (const mutate of [
      (data: any) => { data.poem = '伪造卦诗'; },
      (data: any) => { data.interpretation.condition = '伪造释义'; },
      (data: any) => { data.draws[0].polarity = '阴'; },
    ]) {
      const altered = structuredClone(savedCoins); mutate(altered.data);
      await assert.rejects(() => reprompt({ method: 'zhuge', result: altered, question: '追问' }), /不一致/);
    }
  });

  test('Worker HTTP 与 MCP 使用统一诸葛神数（汉字/数字/铜钱）', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'zhuge' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }), env);

    const inputText = { ...base, zhuge: { text: '定乾坤' } };
    const resText = await send('/api/calculate', { method: 'zhuge', input: inputText });
    assert.equal(resText.status, 200);
    const savedText = await resText.json();
    assert.equal((await send('/api/prompt', { method: 'zhuge', result: savedText, question: '追问' })).status, 200);
    const mcpText = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'zhuge', arguments: inputText } });
    assert.equal(mcpText.status, 200);
    assert.equal((await mcpText.json()).result.structuredContent.data.number, savedText.data.number);

    const inputCoins = { ...base, zhuge: { method: 'coins', pattern: '10101' } };
    const resCoins = await send('/api/calculate', { method: 'zhuge', input: inputCoins });
    assert.equal(resCoins.status, 200);
    const savedCoins = await resCoins.json();
    assert.equal((await send('/api/prompt', { method: 'zhuge', result: savedCoins, question: '追问' })).status, 200);
    const mcpCoins = await send('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'zhuge', arguments: inputCoins } });
    assert.equal(mcpCoins.status, 200);
    assert.equal((await mcpCoins.json()).result.structuredContent.data.symbol, '●○●○●');

    assert.equal((await send('/api/calculate', { method: 'kongming', input: {} })).status, 400);
    assert.equal((await send('/api/calculate', { method: 'zodiac', input: { question: '测试', zodiac: '马', year: 2025 } })).status, 400);
  });
});

describe("oracles misc truth", () => {
  const NOW = '2026-06-15T04:00:00Z';

  test('V4 穷举 1：小六壬六宫取模边界（大数/闰月/子时/真太阳时）与三宫全要素信息量', async () => {
    const palaces = ['大安', '留连', '速喜', '赤口', '小吉', '空亡'];
    for (let n = 1; n <= 18; n++) {
      const common = await calculate('xiaoliuren', { question: '边界', currentTime: NOW, xiaoliuren: { rule: 'common', numbers: [n, 1, 1] } });
      const duoneng = await calculate('xiaoliuren', { question: '边界', currentTime: NOW, xiaoliuren: { rule: 'duoneng', numbers: [1, n, 1] } });
      assert.equal(common.data.sequence.month.name, palaces[(n - 1) % 6]);
      assert.equal(duoneng.data.sequence.day.name, palaces[n % 6]);
    }
    const big = await calculate('xiaoliuren', {
      question: '大数边界',
      currentTime: NOW,
      xiaoliuren: { rule: 'common', numbers: [6000000001, 6000000002, 6000000003] },
    });
    assert.equal(big.data.sequence.month.name, '大安');
    assert.equal(big.data.sequence.day.name, '留连');
    assert.equal(big.data.primary.name, '赤口');

    assert.throws(() => calculateXiaoliuren({ question: '非法零数', xiaoliuren: { numbers: [0, 1, 1] } } as never, NOW), /正整数/);

    // 闰月三种口径：2023年闰二月（2023-04-05 农历闰二月十五 vs 2023-04-06 闰二月十六）
    const leap15Same = await calculate('xiaoliuren', { question: '闰月15', divinationTime: '2023-04-05T04:00:00+08:00', xiaoliuren: { leapMonthMode: 'same' } });
    const leap15Next = await calculate('xiaoliuren', { question: '闰月15', divinationTime: '2023-04-05T04:00:00+08:00', xiaoliuren: { leapMonthMode: 'next' } });
    const leap15Split = await calculate('xiaoliuren', { question: '闰月15', divinationTime: '2023-04-05T04:00:00+08:00', xiaoliuren: { leapMonthMode: 'split-15' } });
    const leap16Split = await calculate('xiaoliuren', { question: '闰月16', divinationTime: '2023-04-06T04:00:00+08:00', xiaoliuren: { leapMonthMode: 'split-15' } });
    assert.equal(leap15Same.data.isLeapMonth, true);
    assert.equal(leap15Same.data.sequence.month.name, '留连');
    assert.equal(leap15Next.data.sequence.month.name, '速喜');
    assert.equal(leap15Split.data.sequence.month.name, '留连');
    assert.equal(leap16Split.data.sequence.month.name, '速喜');

    // 晚子时 23:00 换日 vs 00:00 换日
    const late00 = await calculate('xiaoliuren', { question: '晚子时', divinationTime: '2026-06-15T23:30:00+08:00', xiaoliuren: { ziHourMode: '00:00' } });
    const late23 = await calculate('xiaoliuren', { question: '晚子时', divinationTime: '2026-06-15T23:30:00+08:00', xiaoliuren: { ziHourMode: '23:00' } });
    assert.equal(late00.data.hourLabel, '晚子时');
    assert.notEqual(late00.data.lunarDay, late23.data.lunarDay);

    // 月/日/时三宫六神、方位、阴阳、五行全要素完整展示
    assert.match(late00.prompt.text, /月宫（初\/起因）：[^）]+(?:青龙|玄武|朱雀|白虎|六合|勾陈)·[^）]+·[阴阳][木火土金水]）；日宫（中\/过程）：[^）]+(?:青龙|玄武|朱雀|白虎|六合|勾陈)·[^）]+·[阴阳][木火土金水]）；时宫（末\/主占）：/);
  });

  test('V4 穷举 2：数字能量全 100 组双数字（00–99）、0/5 跨位桥接、26 字母与高阶化解链', () => {
    const starCounts = new Map<string, number>();
    let zeroFivePairs = 0;
    for (let n = 0; n < 100; n++) {
      const code = String(n).padStart(2, '0');
      const res = numberEnergy({ value: code, purpose: 'general', question: '双数测试' });
      if (code.includes('0') || code.includes('5')) {
        zeroFivePairs++;
        assert.equal(res.data.energyPairs.length, 0, `${code} 含0/5不应直成双位星`);
        assert.ok(res.data.modifiers.length >= 1, `${code} 应记录0/5修饰`);
      } else {
        assert.equal(res.data.energyPairs.length, 1, `${code} 应恰成1组八星`);
        const starName = res.data.energyPairs[0]!.name;
        starCounts.set(starName, (starCounts.get(starName) ?? 0) + 1);
        assert.equal(starName, numberEnergyPair(code[0]!, code[1]!).name);
      }
    }
    assert.equal(zeroFivePairs, 36);
    assert.equal(starCounts.size, 8);
    for (const count of starCounts.values()) assert.equal(count, 8);

    // 连续 00 / 55 / 05 与首尾 0 / 5 边界
    const bridgeCases = [
      { value: '1003', expect: /连续 0 伏位隐伏延续/ },
      { value: '1553', expect: /连续 5 叠加强化/ },
      { value: '1053', expect: /0 与 5 交错桥接/ },
      { value: '0135', expect: /尾数以 5 收口[\s\S]*序列第1位（头部）：0[\s\S]*序列第4位（尾部）：5/ },
    ];
    for (const { value, expect } of bridgeCases) {
      const res = numberEnergy({ value, purpose: 'phone', question: '夹数桥接' });
      assert.match(res.prompt.text, expect, value);
    }

    // 26 个英文字母 A=1..Z=26 映射全验证
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const alphaRes = numberEnergy({ value: letters, purpose: 'plate', question: '全字母' });
    assert.equal(alphaRes.data.letterConversions.length, 26);
    assert.deepEqual(
      alphaRes.data.letterConversions.map((item) => [item.letter, item.value]),
      [...letters].map((ch, idx) => [ch, idx + 1]),
    );

    // 高阶三阶化解链、伏位跨位蓄势桥接与 5 凸显注明
    const chain3Jue = analyzeMagneticChainRelations(numberEnergy({ value: '1278', question: '绝命天医延年' }).data);
    assert.ok(chain3Jue.remedyLinks.some((l) => l.pattern === '绝命→天医→延年'));
    const chain3Huo = analyzeMagneticChainRelations(numberEnergy({ value: '1762', question: '祸害生气延年' }).data);
    assert.ok(chain3Huo.remedyLinks.some((l) => l.pattern === '祸害→生气→延年'));
    const chain3Liu = analyzeMagneticChainRelations(numberEnergy({ value: '1678', question: '六煞生气延年' }).data);
    assert.ok(chain3Liu.remedyLinks.some((l) => l.pattern === '六煞→生气→延年'));
    const chainFuweiBridge = analyzeMagneticChainRelations(numberEnergy({ value: '1227', question: '绝命伏位天医' }).data);
    assert.ok(chainFuweiBridge.remedyLinks.some((l) => l.pattern === '绝命→伏位→天医'));
    const chainFiveAmp = analyzeMagneticChainRelations(numberEnergy({ value: '1257', question: '绝命5天医' }).data);
    assert.ok(chainFiveAmp.remedyLinks.some((l) => l.pattern === '绝命→天医' && l.effect.includes('含 5 凸显')));
  });

  test('V4 穷举 3：诸葛神数 384 签全库、mod 384 边界、拆字与数理五行/卦象信息量', async () => {
    assert.equal(zhugeSigns.length, 384);
    for (let i = 0; i < 384; i++) {
      const entry = zhugeSigns[i]!;
      assert.equal(entry.number, i + 1);
      assert.ok(entry.poem.trim().length > 0 && entry.summary.trim().length > 0);
      assert.ok(entry.interpretation.imageMeaning.trim().length > 0);
      assert.ok(entry.interpretation.interpretation.trim().length > 0);
      assert.ok(entry.interpretation.condition.trim().length > 0);
    }
    for (const [numbers, expected] of [
      [[0, 0, 0], 384],
      [[3, 8, 4], 384],
      [[7, 6, 8], 384],
      [[3, 8, 5], 1],
      [[9, 9, 9], 999 % 384],
    ] as const) {
      const res = await calculateZhuge({ question: '模边界', zhuge: { method: 'numbers', numbers: [...numbers] as [number, number, number] } }, NOW);
      assert.equal(res.data.number, expected);
      assert.match(res.prompt.text, /数理参看（河图数五行与先天八卦取象参考，非原书签序）/);
      assert.doesNotMatch(res.prompt.text, /（[^（）]*。）/);
    }
    const simRes = await calculateZhuge({ question: '繁简笔画', zhuge: { text: '张陈定' } }, NOW);
    const tradRes = await calculateZhuge({ question: '繁简笔画', zhuge: { text: '張陳定' } }, NOW);
    assert.equal(simRes.data.number, tradRes.data.number);
    assert.match(simRes.prompt.text, /拆字取数：张\(康熙11画→1\) · 陈\(康熙16画→6\) · 定\(康熙8画→8\)/);
  });

  test('V4 穷举 4：卢恩 Elder Futhark 24 符全表、9 枚不可逆对称符、三埃特与元素张力', async () => {
    assert.equal(ELDER_FUTHARK_RUNES.length, 24);
    assert.deepEqual(ELDER_FUTHARK_RUNES.map((r) => r.number), Array.from({ length: 24 }, (_, i) => i + 1));
    const expectedNonRev = new Set(['gebo', 'hagalaz', 'nauthiz', 'isa', 'jera', 'eihwaz', 'sowilo', 'ingwaz', 'dagaz']);
    assert.deepEqual(NON_REVERSIBLE_RUNE_IDS, expectedNonRev);
    assert.deepEqual(new Set(ELDER_FUTHARK_RUNES.filter((r) => !r.reversible).map((r) => r.id)), expectedNonRev);

    for (const rune of ELDER_FUTHARK_RUNES) {
      if (!rune.reversible) {
        assert.throws(() => calculateRunesData({ spread: 'single', manualRunes: [{ id: rune.id, reversed: true }] }, NOW), /无逆位/);
      }
      const single = calculateRunesData({ spread: 'single', manualRunes: [{ id: rune.id, reversed: false }] }, NOW);
      assert.equal(single.drawn[0]!.reversed, false);
    }

    // 三埃特缺失与「光/火」遇冰水元素交互
    const lightIce = calculateRunesData({
      spread: 'three',
      manualRunes: [
        { id: 'sowilo', reversed: false },
        { id: 'isa', reversed: false },
        { id: 'uruz', reversed: false },
      ],
    }, NOW);
    const balanceText = analyzeRunesBalance(lightIce.drawn);
    assert.match(balanceText, /缺提尔/);
    assert.match(balanceText, /光火遇冰\/水/);
    assert.match(balanceText, /火土相承/);
    assert.match(balanceText, /含对称不可逆 2 枚/);
  });

  test('V4 穷举 5：塔罗 78 牌/宫廷群聚/花色缺失 与 雷诺曼 36 牌/大桌中心/宫位链', () => {
    assert.equal(tarotData.cards.length, 78);
    for (const c of tarotData.cards) {
      assert.ok(dignityElement({ id: c.number, name: c.name, position: '测试', reversed: false, element: c.element }));
    }

    // 塔罗不同阶宫廷牌群聚 + 花色结构留白（缺水缺风）
    const tarotCourtMissing = calculateTarot({
      question: '团队协作',
      tarot: {
        spread: 'decision',
        manualCards: [
          { id: 33, reversed: false }, // 权杖侍从(火)
          { id: 34, reversed: false }, // 权杖骑士(火)
          { id: 35, reversed: false }, // 权杖王后(火)
          { id: 78, reversed: false }, // 钱币国王(土)
          { id: 23, reversed: false }, // 权杖王牌(火)
          { id: 24, reversed: false }, // 权杖二(火)
        ],
      },
    }, NOW);
    assert.match(tarotCourtMissing.prompt.text, /宫廷牌群聚（4 张/);
    assert.match(tarotCourtMissing.prompt.text, /缺水偏缺情感共鸣与直觉流动/);
    assert.match(tarotCourtMissing.prompt.text, /缺风偏缺理性界定与沟通辨析/);

    // 塔罗 3 牌阵也带大阿卡纳占比
    const tarot3 = calculateTarot({
      question: '走势',
      tarot: { spread: 'three', manualCards: [{ id: 1, reversed: false }, { id: 23, reversed: false }, { id: 24, reversed: false }] },
    }, NOW);
    assert.match(tarot3.prompt.text, /大牌 1\/3\(33%\)/);

    // 雷诺曼 36 牌完整 + 8x4+4 / 9x4 中心定调与宫位链
    assert.equal(lenormandRef.cards.length, 36);
    const rotatedIds = [...Array.from({ length: 35 }, (_, i) => i + 2), 1]; // 36 步单循环置换
    const gt8 = calculateLenormand({ question: '大桌8列', lenormand: { spread: 'grandTableau', grandTableauLayout: '8x4+4', manualCardIds: rotatedIds } }, NOW);
    const geom8 = analyzeGrandTableauGeometry(gt8.data.cards, '8x4+4');
    assert.deepEqual(geom8.centerIndices, [11, 12, 19, 20]);
    assert.equal(geom8.houseChains[0]!.cycleLength, 36);
    assert.match(gt8.prompt.text, /中心四牌（八列四排主阵核心）：/);
    assert.match(gt8.prompt.text, /宫位链（男士）：/);
    assert.doesNotMatch(gt8.prompt.text, /[A-Za-z]{2,}/);

    const gt9 = calculateLenormand({ question: '大桌9列', lenormand: { spread: 'grandTableau', grandTableauLayout: '9x4', manualCardIds: Array.from({ length: 36 }, (_, i) => i + 1) } }, NOW);
    const geom9 = analyzeGrandTableauGeometry(gt9.data.cards, '9x4');
    assert.deepEqual(geom9.centerIndices, [13, 22]);
    assert.ok(geom9.houseChains.every((c) => c.isHome && c.cycleLength === 1));
    assert.match(gt9.prompt.text, /中心轴心（九列四排核心）：狐狸→老鼠/);
    assert.match(gt9.prompt.text, /第28宫\(男士宫\)自落男士，归宫自闭环/);
  });

  test('V4 穷举 6：牙牌32牌、紫微牌28牌/10干四化、三山92签/81筶、周易64卦错综、玛雅260Kin、皇极跨0年、通用', async () => {
    // 1. 牙牌 32 牌、496 双牌、4960 三牌
    assert.equal(YAPAI_TILES.length, 32);
    let pairCount = 0;
    for (let i = 0; i < 32; i++) for (let j = i + 1; j < 32; j++) {
      assert.ok(evaluateYapaiPair([YAPAI_TILES[i]!, YAPAI_TILES[j]!]).nameZh);
      pairCount++;
    }
    assert.equal(pairCount, 496);
    let tripletCount = 0;
    for (let i = 0; i < 32; i++) for (let j = i + 1; j < 32; j++) for (let k = j + 1; k < 32; k++) {
      assert.ok(evaluateYapaiTriplet([YAPAI_TILES[i]!, YAPAI_TILES[j]!, YAPAI_TILES[k]!]).nameZh);
      tripletCount++;
    }
    assert.equal(tripletCount, 4960);

    // 2. 紫微牌 28 牌 & 10 天干四化全部命中 28 牌库
    assert.equal(ZIWEI_CARDS.length, 28);
    const starNames = new Set(ZIWEI_CARDS.map((c) => c.nameZh));
    for (const [stem, mutagens] of Object.entries(STEM_MUTAGENS)) {
      assert.equal(mutagens.length, 4, stem);
      for (const s of mutagens) assert.ok(starNames.has(s), `${stem} 四化星 ${s} 须在 28 牌中`);
    }
    const zwRes = await ziweiCards({ question: '全局', ziweiCards: { spread: 'single', siHuaStem: '甲', manualCardIds: ['lianzhen'] } }, NOW);
    assert.equal(zwRes.data.drawn[0]!.siHua, '化禄');

    // 3. 三山灵签 92 签展示签号标题与占时干支 + 三山圣筶 81 局与真太阳时
    const ssgw1 = await calculateSsgw({ question: '问事业', ssgw: { method: 'manual', number: 1 } }, NOW);
    assert.match(ssgw1.prompt.text, /第1签（第一签.*）｜占时干支：/);
    const ssSolar = await calculateSanshanShengbei({
      question: '真太阳时',
      divinationTime: '2026-06-15T12:00:00+08:00',
      sanshanShengbei: { method: 'manual', casts: ['sacred', 'yin', 'sacred', 'laugh'], timeStandard: 'true-solar', longitude: 87.6 },
    }, NOW);
    assert.match((ssSolar.data as SanshanShengbeiData).solarTerm.currentJie, /芒种/);
    assert.match(ssSolar.prompt.text, /真太阳钟表/);

    // 4. 周易 64 卦错/综对偶自反律与《说卦传》
    await ensureZhouyiLoaded();
    const allHex = getAllHexagrams();
    assert.equal(allHex.length, 64);
    for (const item of allHex) {
      const h = getHexagramById(item.id)!;
      const rel = getRelatedHexagrams(h);
      assert.equal(getRelatedHexagrams(rel.opposite).opposite.id, h.id, `${h.name} 错卦双对合`);
      assert.equal(getRelatedHexagrams(rel.reversed).reversed.id, h.id, `${h.name} 综卦双对合`);
      assert.ok(rel.mutual.id >= 1 && rel.mutual.id <= 64);
    }
    assert.ok(selectZhouyiWingClassics({ trigrams: ['乾', '坤'] }).some((e) => e.book === '周易·说卦传'));

    // 5. 玛雅 260 Kin 双射与五方神谕守恒
    const seenKins = new Set<number>();
    for (let t = 1; t <= 13; t++) for (let s = 1; s <= 20; s++) seenKins.add(kinFromToneAndSeal(t, s));
    assert.equal(seenKins.size, 260);
    for (let k = 1; k <= 260; k++) {
      const node = buildKinNode(k);
      assert.equal(kinFromToneAndSeal(node.tone.id, node.seal.id), k);
    }
    const leapMaya = calculateMayaData({ person1: { year: 2024, month: 2, day: 29, hour: 15 } }, NOW);
    assert.equal(leapMaya.oracle.destiny.kin + leapMaya.oracle.occult.kin, 261);
    assert.equal(leapMaya.thirteenMoon.specialDay, 'hunab_ku_0');

    // 6. 皇极经世公元前无 0 年跨度与冬至跨年
    assert.equal(civilYearToSerial(-1), 0);
    assert.equal(civilYearToSerial(1), 1);
    assert.equal(serialYearToCivil(0), -1);
    const bc1 = calculateStandardHuangjiForecast(-1);
    const ad1 = calculateStandardHuangjiForecast(1);
    assert.equal(bc1.hexagrams.annual.ganzhi, '庚申');
    assert.equal(ad1.hexagrams.annual.ganzhi, '辛酉');
    assert.equal(calculateHuangjiDateTimeForecast(new Date('2026-12-21T00:00:00Z')).calendar.forecastYear, 2026);
    assert.equal(calculateHuangjiDateTimeForecast(new Date('2026-12-22T12:00:00Z')).calendar.forecastYear, 2027);

    // 7. 时月神谕 60 甲子全库、缺门提示与随机占卜全方法表
    assert.equal(CUSTOM_ORACLE_CARDS.length, 60);
    const coSummary = analyzeCustomOracleElements([CUSTOM_ORACLE_CARDS[0]!, CUSTOM_ORACLE_CARDS[1]!, CUSTOM_ORACLE_CARDS[2]!]);
    assert.match(coSummary.summaryLine, /缺：木、土、水/);
    const coPrompt = buildCustomOraclePrompt('试测', '三牌脉络', drawCustomOracleCards('three', [1, 2, 3]));
    assert.match(coPrompt, /缺：木、土、水/);
    assert.equal(randomDivinationMethods.length, 11);
  });
});
