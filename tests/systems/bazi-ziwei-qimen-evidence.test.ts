import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers } from '../../src/systems/bazi/dynamic-triggers';
import { buildPillarFact, buildPillarFacts } from '../../src/systems/bazi/pillars';
import { generateQimen } from '../../src/systems/qimen/chart';
import { PALACE_NAMES, STAR_BRIGHTNESS, STAR_BRIGHTNESS_METADATA } from '../../src/systems/ziwei/constants';
import { buildZiweiFlyingTrace } from '../../src/systems/ziwei/flying-trace';
import { getMutagensByStem, getStarBrightness } from '../../src/systems/ziwei/stars';
import type { ZiweiExactData } from '../../src/systems/ziwei';
import worker from '../../src/worker';

const currentTime = '2026-06-15T04:00:00Z';
const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 };
const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('八字逐柱取天克地冲、伏吟、反吟和辰戌库冲的证据', () => {
  const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '壬戌' });
  const pillar = (ganZhi: string) => buildPillarFact(ganZhi, natal.day.gan);
  const result = buildBaziDynamicTriggers(natal, { dayun: pillar('甲辰'), year: pillar('庚午'), month: pillar('戊戌') });
  const repeat = result.pillarPairs.find((item) => item.position === 'day' && item.layer === 'dayun')!;
  assert.ok(repeat.fuyin);
  assert.equal(repeat.fanyin, false);
  const fullClash = result.pillarPairs.find((item) => item.position === 'year' && item.layer === 'year')!;
  assert.ok(fullClash.heavenlyControlEarthlyClash && fullClash.fanyin && fullClash.evidence.fullClash);
  assert.deepEqual([fullClash.evidence.controllingStem, fullClash.evidence.controlledStem], ['庚', '甲']);
  const monthClash = result.pillarPairs.find((item) => item.position === 'day' && item.layer === 'month')!;
  assert.ok(monthClash.heavenlyControlEarthlyClash && monthClash.fanyin);
  assert.equal(monthClash.evidence.stemClash, false);
  assert.equal(monthClash.evidence.controllingStem, '甲');

  const storehouse = result.storehouseClashes.find((item) => item.position === 'day' && item.layer === 'month')!;
  assert.deepEqual([storehouse.storehouse, storehouse.clashingBranch, storehouse.storehouseElement], ['辰', '戌', '水']);
  assert.deepEqual(storehouse.contents, [
    { stem: '戊', tenGod: '偏财', family: '财' }, { stem: '乙', tenGod: '劫财', family: '比劫' }, { stem: '癸', tenGod: '正印', family: '印' },
  ]);
  for (const candidate of ['甲午', '庚子', '丙子']) {
    const single = buildBaziDynamicTriggers(natal, { year: pillar(candidate) });
    assert.ok(single.pillarPairs.every((item) => item.position !== 'year'), candidate);
    assert.deepEqual(single.storehouseClashes, []);
  }
  assert.doesNotMatch(formatBaziDynamicTriggers(result, 1), /流月/);
  assert.match(formatBaziDynamicTriggers(result, 2), /辰六冲，冲水库藏戊偏财/);
});

test('八字岁运并临分辨喜忌，三合三会归并单层与双层合补并拒缺支未成局', () => {
  const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '壬戌' });
  const pillar = (ganZhi: string) => buildPillarFact(ganZhi, natal.day.gan);
  const pair = buildBaziDynamicTriggers(natal, { dayun: pillar('庚午'), year: pillar('庚午') },
    { favorableWuxing: ['火'], unfavorableWuxing: ['金'] }, () => true).concurrence!;
  assert.equal(pair.ganZhi, '庚午');
  assert.deepEqual(pair.stem, { element: '金', tenGod: '七杀', condition: '忌' });
  assert.equal(pair.branch.condition, '喜用');
  assert.equal(pair.yangBlade, true);
  assert.match(pair.classic.source, /三命通会·论太岁/);
  assert.match(pair.classic.favorable, /财、官、印/);
  assert.match(pair.classic.unfavorable, /羊刃、七杀/);
  assert.equal(buildBaziDynamicTriggers(natal, { dayun: pillar('庚子'), year: pillar('庚午') }).concurrence, null);
  assert.equal(buildBaziDynamicTriggers(natal, { dayun: pillar('庚午'), month: pillar('庚午') }).concurrence, null);

  const { formations } = buildBaziDynamicTriggers(natal, { dayun: pillar('戊申'), year: pillar('丁卯') });
  assert.deepEqual(formations.map(({ name, element, missingBranch, layer }) => [name, element, missingBranch, layer]), [
    ['三合局', '水', '申', 'dayun'], ['三会局', '木', '卯', 'year'],
  ]);
  assert.deepEqual(formations[0].natalMembers.map((member) => member.position), ['year', 'day']);
  const combined = buildBaziDynamicTriggers({ ...natal, year: pillar('乙丑') }, { dayun: pillar('戊申'), year: pillar('甲子') });
  const shenZiChen = combined.formations.find((item) => item.branches.join('') === '申子辰');
  assert.ok(shenZiChen);
  assert.deepEqual(shenZiChen.missingBranches, ['申', '子']);
  assert.deepEqual(shenZiChen.layers, ['dayun', 'year']);

  const complete = { ...natal, hour: pillar('戊申') };
  const incomplete = { ...natal, year: pillar('乙丑') };
  for (const [original, dynamic] of [
    [complete, { dayun: pillar('戊申'), year: pillar('甲子') }],
    [incomplete, { dayun: pillar('戊申'), year: pillar('乙丑') }],
  ] as const) {
    const result = buildBaziDynamicTriggers(original, dynamic);
    assert.ok(result.formations.every((item) => item.branches.join('') !== '申子辰'));
  }
});

test('八字参考时刻和立春年时间线开放结构化引动，旧结果可追问', async () => {
  const input = { birth, gender: 'male', currentTime, question: '今年的岁运如何？' };
  const natal = await calculate('bazi', input);
  assert.ok(!('dynamicTriggers' in natal));
  const result = await calculate('bazi', { ...input, referenceTime: currentTime, timelineYear: 2026 });
  assert.ok('dynamicTriggers' in result && result.dynamicTriggers);
  assert.equal(result.dynamicTriggers.timeline?.length, result.data.timeline.segments.length);
  const currentSegment = result.dynamicTriggers.timeline!.find((item) =>
    item.startTimestamp <= Date.parse(currentTime) && Date.parse(currentTime) < item.endTimestamp);
  assert.deepEqual(result.dynamicTriggers.reference, currentSegment?.triggers);
  assert.match(result.prompt.text, /【岁运引动证据】/);
  const { dynamicTriggers: _extension, ...oldResult } = result;
  const saved = JSON.parse(JSON.stringify(oldResult));
  const follow = await reprompt({ method: 'bazi', result: saved, currentTime, question: '复核引动' });
  assert.match(follow.prompt.text, /【岁运引动证据】/);
  const originalOnly = await reprompt({ method: 'bazi', result: saved, currentTime, question: '只看本命', prompt: { scope: 'natal' } });
  assert.doesNotMatch(originalOnly.prompt.text, /【岁运引动证据】/);
  saved.data.located.year.ganZhi = '伪造';
  await assert.rejects(() => reprompt({ method: 'bazi', result: saved, currentTime, question: '复核' }), /不一致/);
});

test('紫微合成宫干图追踪离心、对宫向心、忌冲回源及同化返回回路', () => {
  const changed: Record<string, number> = { '0禄': 4, '4禄': 0, '0忌': 6, '6忌': 0, '10权': 4 };
  const palaces = PALACE_NAMES.map((name, index) => ({
    name, index, earthlyBranch: STAR_BRIGHTNESS_METADATA.branchOrder[index], heavenlyStem: '辛',
    flyingTransformations: (['禄', '权', '科', '忌'] as const).map((mutagen) => ({
      mutagen, star: '文昌', targetIndex: changed[`${index}${mutagen}`] ?? index,
    })),
  }));
  const trace = buildZiweiFlyingTrace(palaces, 'default');
  assert.deepEqual(trace.sources.map(({ palace }) => palace.name), ['命宫', '财帛', '官禄', '夫妻']);
  const [ming, wealth, career] = trace.sources;
  const mingJi = ming.flights[3];
  assert.equal(mingJi.direction, 'centripetal');
  assert.equal(mingJi.target.name, '迁移');
  assert.equal(mingJi.jiClash?.target.name, '命宫');
  assert.equal(mingJi.jiClash?.returnsToSource, true);
  assert.equal(career.flights[3].direction, 'centrifugal');
  assert.equal(career.flights[3].jiClash?.target.name, '夫妻');
  assert.equal(career.flights[3].jiClash?.returnsToSource, false);
  assert.equal(career.incomingCentripetal[0].source.name, '夫妻');
  assert.ok(ming.cycles.some(({ mutagen, path }) => mutagen === '禄' &&
    path.map(({ target }) => target.index).join(',') === '4,0'));
  assert.equal(wealth.cycles.length, 0);
  assert.ok(ming.flights.slice(0, 3).every((flight) => !flight.jiClash));
});

test('紫微实盘化星和底本校勘，默认与显式飞星启用及旧盘追问', async () => {
  const input = { question: '飞化落点如何？', birth, gender: 'male', currentTime };
  const result = await calculate('ziwei', input);
  assert.ok('flyingTrace' in result && result.flyingTrace && 'brightnessMetadata' in result);
  const data = result.data as ZiweiExactData;
  for (const { flights } of result.flyingTrace.sources) {
    for (const [index, flight] of flights.entries()) {
      const source = data.natal.palaces[flight.source.index];
      const target = data.natal.palaces[flight.target.index];
      assert.equal(getMutagensByStem(source.heavenlyStem, 'default')[index], flight.star);
      assert.ok([...target.majorStars, ...target.minorStars].some((star) => star.name === flight.star));
    }
  }
  assert.deepEqual(result.brightnessMetadata, STAR_BRIGHTNESS_METADATA);
  assert.equal(STAR_BRIGHTNESS_METADATA.branchOrder.join(''), '寅卯辰巳午未申酉戌亥子丑');
  assert.equal(Object.keys(STAR_BRIGHTNESS).length, 20);
  assert.ok(Object.values(STAR_BRIGHTNESS).every((row) => row.length === 12));
  assert.equal(getStarBrightness('文曲', 4), '陷');
  assert.deepEqual(STAR_BRIGHTNESS_METADATA.comparisons[0], {
    star: '文曲', branch: '午', engine: '陷', quanshu: '庙', zhongzhou: '陷', iztro: '陷',
  });
  assert.match(result.prompt.text, /【本命飞星四化闭环】/);
  const zhongzhou = await calculate('ziwei', { ...input, rules: { mutagenSchool: 'zhongzhou' }, prompt: { schools: ['zhongzhou'] } });
  assert.ok(!('flyingTrace' in zhongzhou));
  assert.doesNotMatch(zhongzhou.prompt.text, /【本命飞星四化闭环】/);
  const feixing = await calculate('ziwei', { ...input, rules: { mutagenSchool: 'zhongzhou' }, prompt: { schools: ['feixing'] } });
  assert.ok('flyingTrace' in feixing && feixing.flyingTrace);
  assert.equal(feixing.flyingTrace.mutagenSchool, 'zhongzhou');
  const { brightnessMetadata: _metadata, flyingTrace: _trace, ...legacy } = result;
  const saved = JSON.parse(JSON.stringify(legacy));
  assert.match((await reprompt({ method: 'ziwei', result: saved, question: '飞星追问', currentTime })).prompt.text, /【本命飞星四化闭环】/);
  saved.data.natal.palaces[0].heavenlyStem = '伪造';
  await assert.rejects(() => reprompt({ method: 'ziwei', result: saved, question: '复核', currentTime }), /不一致/);
});

// SHA-256 snapshots captured with the original engine and a fixed follow-up time.
const qimenFixtures = [
  {
    "method": "qimen",
    "input": {
      "currentTime": "2026-06-15T04:00:00Z",
      "question": "工作如何？",
      "qimen": {
        "scope": "hour",
        "method": "zhuanpan",
        "juMethod": "chaibu"
      },
      "divinationTime": "2026-06-15T04:00:00Z"
    },
    "digest": "0138a29ae5533011594509d9441ad82d952dd48945c3dab470b7a840659ed5fe",
    "prompt": "f424170e57aba510710bebc0616c91ca848a96509c237495d625581409327b27"
  },
  {
    "method": "qimen",
    "input": {
      "currentTime": "2026-06-15T04:00:00Z",
      "question": "工作如何？",
      "qimen": {
        "scope": "hour",
        "method": "zhuanpan",
        "juMethod": "zhirun",
        "centerPalace": "yang-gen8-yin-kun2"
      },
      "divinationTime": "2016-06-10T04:00:00Z"
    },
    "digest": "de472d49c2ea8cd55e3101698fda0dea6210afafb20a4876b2353a8010a8f7a9",
    "prompt": "69a3b959fd580fa2c799d7e70cc3e1a415e2915ac129f4d2d4e1accf097267b2"
  },
  {
    "method": "qimen",
    "input": {
      "currentTime": "2026-06-15T04:00:00Z",
      "question": "工作如何？",
      "qimen": {
        "scope": "hour",
        "method": "feipan",
        "juMethod": "zhirun",
        "feipanMode": "all-fly",
        "timeStandard": "true-solar",
        "longitude": 116.4
      },
      "divinationTime": "2024-02-04T08:30:00Z"
    },
    "digest": "5298666780e18e2f9a53046f46f9f71aaf0dedef15fe654df75e73f4453b9be5",
    "prompt": "044d8ef3ed4df95bad783535b14ca71676fb80572cd01b551b692a406e89d0d0"
  },
  {
    "method": "qimen",
    "input": {
      "currentTime": "2026-06-15T04:00:00Z",
      "question": "工作如何？",
      "qimen": {
        "scope": "day",
        "method": "feipan",
        "juMethod": "chaibu",
        "timeStandard": "civil",
        "timezone": -4
      },
      "divinationTime": "2026-06-15T04:00:00Z"
    },
    "digest": "a8cdc5732abe692e7f4187f58a873d51b997d9e081bdf9fcd4837410c2ce9bbf",
    "prompt": "b27c9f83a8fecf766b2834f0920f2ad2701b22c3a1877270fd36bb2dcaa74404"
  },
  {
    "method": "qimen",
    "input": {
      "currentTime": "2026-06-15T04:00:00Z",
      "question": "工作如何？",
      "qimen": {
        "scope": "month",
        "method": "zhuanpan"
      },
      "divinationTime": "2016-06-10T04:00:00Z"
    },
    "digest": "4ec6b410c2a0eb1b27d0452002670ec56a03febd1b00490d3ae0c9e56a5c5398",
    "prompt": "8b4d69cc53fd93a627d3ed3f255d9d6a21b0b278955129095f6d50f0872703b8"
  },
  {
    "method": "qimen",
    "input": {
      "currentTime": "2026-06-15T04:00:00Z",
      "question": "工作如何？",
      "qimen": {
        "scope": "year",
        "method": "feipan"
      },
      "divinationTime": "2024-02-04T08:30:00Z"
    },
    "digest": "6682fa2ca8473dfff14024557f1b13401a084852f716c261325c44bb5c86177f",
    "prompt": "ca31f44ac96bf74ffaf8a572c524a6b401c80a7a0240110d1485c1ebe74a36d0"
  },
  {
    "method": "qimen-lifetime",
    "input": {
      "question": "问题",
      "birth": {
        "year": 1990,
        "month": 5,
        "day": 15,
        "hour": 14,
        "minute": 30,
        "second": 0,
        "timezone": 8
      },
      "gender": "male",
      "stagePolicy": {
        "model": "decadalGanzhi"
      },
      "currentTime": "2026-06-15T04:00:00Z"
    },
    "digest": "3606debd58f8be3864ad1d9f54a3a6046249061fd87153d995edb95d03a06809",
    "prompt": "a8a2e0bc2f9eb04835d0cb600eeac79e7315755a96ac8a5d89b85d47fc045e26"
  }
] as const;

const originalFieldDigests = {
  "timezoneOffsetMinutes": "cff7eff84dabbd54983a0aeb4272f4e837e4748894508ba4e93a36572441a20b",
  "method": "19a8e68c58acb6c9542fe66fa6aaf79f72f25cd4301c1cc274bda4d4900904ca",
  "scope": "48a6f41a2ae3f4b9be62ef6ca88f0f44f49e1b424069f62e6ff44c6014823746",
  "juMethod": "51e2ddee4a669eaf455e31bd1e7dfb38b144be68c7e605ed207dbd06caf538e9",
  "timeInfo": "df9e86eb8b6e6f59c8955bf73c64310018bb9e3cc042f2573e8253a3a3fbf822",
  "ganzhi": "4b461e80698d402c212f01445bb79fd36ed28366514ef18b4478b6296ddbcd6f",
  "isYangDun": "ccf56c22c149f231ac18f467bce7e82e6a568008e3ed687324afbf0c91af9942",
  "juShu": "82ddd4aba3d8a795355e7b0d2b2f245ad32a37e742fdd6dc06c9ef712e2e4ad1",
  "zhiFu": "2f25466d9d9a20203effa70244234076e7214bda7b96cecefa69869f00b0b676",
  "zhiShi": "f8712988de8433766ccfaab37accc7e7957c4f03e47cbc78c43af79ce499cf0a",
  "patternTags": "05cd9a60b73d53bfc6ae3d3a42f65ca6f1196ff06d81a557dcb4a53e765e2756",
  "patternDetails": "df75966dc38d4727b2b03a056cf3e483fbd3d7287c4051c57f04e5b2029979df",
  "palaceInsights": "955f438f8b7a38d4c745d4b1add4dd228178f9f30d511c11df7f182e496f7d65",
  "voidBranches": "c76121f1ddbb7fcc8343877a19dbe755f9e7894578691613f244aef37ca82440",
  "voidPalaces": "8f498664f22e59a20a0ab83d8b6816d6b8687e8d692014d26133d7a5cb8bba6c",
  "horseStar": "767fc2fdfd1c5939b03d08abf94c602f617a70db218f9c02a1bb7681fc7ea927",
  "specialConditions": "cf57965ab8f90e64086118dfff24318eb9cc22d8bbe55831361034e9bf81c695",
  "seasonality": "72d6f4f4e387ec759f26c237e0ac43c47920c7927f19ec79a7d2337253316ee7",
  "jiuGongGe": "64e45b354c14275ff0fcf510ec47b5e2f5247cfb6ed34e12f9accbf8b889a30e",
  "classicPatterns": "f1559561f1382e6bec1f438f6fc5429ce6b43d5535de742d9ec1bd03b2da7670",
  "stemRelations": "903bf85efbc2bfc3a364a40b08333a36e3cce4f4b9ae1ebeef265e958e2e3fc1",
  "patternCombos": "da2ac68d58b9a91c7410a3e8ec0d6fbfc5a4684f79bc08563ad330c06d5dda04",
  "directions": "8377b09b38234ff63495ae7de119054b096e7300ccbdd1767a65fa3ebc22812a",
  "yingQi": "589e3e74584606f5a199e9c0d2ea1b9c2eab124078c7a204c1fea04d7d74c332",
  "timestamp": "4b8510ad12a649998d537bd7e65cfa8e77f111505b6c3500b8cea4fa30d5afce",
  "centerPalace": "1e2b5653a44827ed5630c455752731a8c0645d303c9e2f549392c024121f4a95",
  "feipanMode": "ace862a351152fb51406d9c878eb647cbd7336b7b5c9fa9c16c532ab3362e9a9"
};

test('奇门 192 个时日月年局逐字段保持原值，含经典及复合格局的原序', () => {
  const fields = new Map<string, ReturnType<typeof createHash>>();
  const scopes = ['hour', 'day', 'month', 'year'] as const;
  const juMethods = ['chaibu', 'zhirun', 'maoshan'] as const;
  const variants = [
    ['zhuanpan', 'kun2', undefined],
    ['zhuanpan', 'yang-gen8-yin-kun2', undefined],
    ['feipan', undefined, 'star-only'],
    ['feipan', undefined, 'all-fly'],
  ] as const;
  for (let month = 0; month < 12; month++) {
    const date = new Date(Date.UTC(2025, month, 6, month * 2, 30));
    for (const [method, centerPalace, feipanMode] of variants) for (const scope of scopes) {
      const data = generateQimen(date, method, scope, juMethods[month % juMethods.length], undefined, 480, undefined, {
        seasonality: false, evidence: false, centerPalace, feipanMode,
      });
      for (const [key, value] of Object.entries(data)) {
        if (!fields.has(key)) fields.set(key, createHash('sha256'));
        fields.get(key)!.update(JSON.stringify([value]));
      }
    }
  }
  const actual = Object.fromEntries(Array.from(fields, ([key, hash]) => [key, hash.digest('hex')]));
  assert.deepEqual(actual, originalFieldDigests);
});

test('奇门候选应期、终身局与存档追问的完整输出黄金样例', async () => {
  for (const fixture of qimenFixtures) {
    const result = await calculate(fixture.method, fixture.input);
    const label = `${fixture.method} ${'qimen' in fixture.input ? JSON.stringify(fixture.input.qimen) : ''}`;
    const { pointSnapshotTime: _pointSnapshotTime, ...pointData } = result.data as Record<string, unknown>;
    assert.equal(sha256(fixture.method === 'qimen' ? pointData : result.data), fixture.digest, label);
    const follow = await reprompt({
      method: fixture.method, result: JSON.parse(JSON.stringify(result)), question: '下一步怎么做？',
      currentTime, prompt: { schools: ['geju'], includeClassics: true },
    });
    assert.equal(sha256(follow.prompt.text), fixture.prompt, label);
  }
});

test('奇门复用月相证据时不跨瞬时串值，也不共享可变盘面', () => {
  const date = new Date(currentTime);
  const original = generateQimen(date).seasonality!.moonPhaseEvidence;
  const snapshot = structuredClone(original);
  original.calculationSteps.length = 0;
  const second = generateQimen(date).seasonality!.moonPhaseEvidence;
  assert.deepEqual(second, snapshot);
  const adjacent = generateQimen(new Date(date.getTime() + 1000)).seasonality!.moonPhaseEvidence;
  assert.notDeepEqual(adjacent, snapshot);
});

test('奇门 Worker HTTP 微基准，按同一请求比较优化前后热态 P95', async (t) => {
  const cpu = process.threadCpuUsage ?? process.cpuUsage;
  const originalP95 = { qimen: 4.246, 'qimen-lifetime': 4.493 };
  const inputs = {
    qimen: { question: '问题', qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' } },
    'qimen-lifetime': qimenFixtures[6].input,
  };
  for (const method of ['qimen', 'qimen-lifetime'] as const) {
    const body = JSON.stringify({ method, input: { ...inputs[method], currentTime } });
    const env = { ASSETS: { fetch: async () => new Response('asset') } };
    const elapsedMilliseconds = [];
    for (let index = -120; index < 160; index++) {
      const request = new Request('https://worker.test/api/calculate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
      });
      const start = cpu();
      const response = await worker.fetch(request, env);
      const responseBody = await response.text();
      const elapsed = cpu(start);
      assert.equal(response.status, 200, responseBody);
      if (index >= 0) elapsedMilliseconds.push((elapsed.user + elapsed.system) / 1000);
    }
    elapsedMilliseconds.sort((a, b) => a - b);
    const p95 = elapsedMilliseconds[Math.ceil(elapsedMilliseconds.length * 0.95) - 1];
    assert.ok(Number.isFinite(p95) && p95 > 0);
    // The full targeted suite also runs this test with other files active.
    t.diagnostic(`${method} 热态 P95 ${originalP95[method].toFixed(3)} → ${p95.toFixed(3)} ms（120 次预热，160 次采样）`);
  }
});
