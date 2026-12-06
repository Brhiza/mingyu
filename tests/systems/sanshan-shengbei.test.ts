import assert from 'node:assert/strict';
import test from 'node:test';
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
