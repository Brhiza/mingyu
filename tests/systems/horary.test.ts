import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { calculateHoraryData, CLASSICAL_PLANETS } from '../../src/systems/horary';
import { DEFAULT_HORARY_ORBS, queryPairAspect } from '../../src/systems/horary/ephemeris-events';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { buildHoraryTopicFocusBlock } from '../../src/systems/horary/topic-focus';
import { buildXiaoliurenTopicFocusBlock } from '../../src/systems/xiaoliuren/topic-focus';

const equator = { latitude: 0, longitude: 0, quesitedHouse: 7, houseSystem: 'regiomontanus' as const };

test('水星宗派随晨昏侧切换，日夜盘与精确合日各自判定', (t) => {
  for (const [date, dayMatch] of [['2024-01-01', true], ['2024-03-25', false]] as const) {
    const day = calculateHoraryData({ divinationTime: `${date}T12:00:00Z`, horary: equator });
    const night = calculateHoraryData({ divinationTime: `${date}T00:00:00Z`, horary: equator });
    assert.equal(day.sect, 'day');
    assert.equal(night.sect, 'night');
    assert.equal(day.planets.mercury.inSect, dayMatch);
    assert.equal(night.planets.mercury.inSect, !dayMatch);
  }
  const position = embeddedEphemeris.position.bind(embeddedEphemeris);
  t.mock.method(embeddedEphemeris, 'position', (body: string, jd: number) => position(body === 'mercury' ? 'sun' : body, jd));
  for (const hour of ['00', '12']) {
    const chart = calculateHoraryData({ divinationTime: `2024-04-12T${hour}:00:00Z`, horary: equator });
    assert.equal(chart.planets.mercury.inSect, false);
  }
});

test('水星停止逆行后一分内，卜卦已判水星为顺行', () => {
  const mercuryAt = (divinationTime: string) => calculateHoraryData({ divinationTime, horary: equator }).planets.mercury;
  assert.equal(mercuryAt('2024-01-02T03:07:00Z').retrograde, true);
  const direct = mercuryAt('2024-01-02T03:08:08Z');
  assert.equal(direct.retrograde, false);
  assert.ok(Math.abs(direct.speed - 0.00005869) < 0.000005);
});

test('黄道与地平重合时卜卦盘不生成四轴与宫头', () => {
  const chart = calculateHoraryData({ divinationTime: '2024-01-01T00:00:00Z', horary: {
    ...equator, houseSystem: 'whole_sign', latitude: 66.56159081410838, longitude: 169.84873659211394,
  } });
  assert.equal(chart.asc, null);
  assert.deepEqual(chart.cusps, []);
  assert.equal(chart.axisStatus, 'degenerate');
  assert.match(chart.axisDegeneracyReason!, /黄道与地平重合/);
});

test('古典卜卦占星：Regiomontanus 宫位、古典七星尊贵表与多时刻审盘警示扫描', () => {
  const base = calculateHoraryData({
    divinationTime: '2026-06-15T04:00:00Z',
    horary: {
      latitude: 39.9042,
      longitude: 116.4074,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus',
    },
  });

  assert.equal(base.cusps.length, 12);
  assert.deepEqual(Object.keys(base.planets), [...CLASSICAL_PLANETS]);
  assert.equal(base.houseSystem, 'regiomontanus');
  assert.ok(base.planetaryHour);

  // 扫 2026-10 月连续时辰样本，确认能稳定命中上升过早/过晚、月亮空亡、燃烧之路等审盘机制
  const seenCodes = new Set<string>();
  let sawMutual = false;
  let sawLightTransfer = false;
  const startMs = Date.parse('2026-10-12T00:00:00Z');
  for (let h = 0; h < 120; h++) {
    const iso = new Date(startMs + h * 43 * 60_000).toISOString();
    const chart = calculateHoraryData({
      divinationTime: iso,
      horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' },
    });
    for (const s of chart.strictures) seenCodes.add(s.code);
    if (chart.mutualReceptions.length > 0) sawMutual = true;
    if (chart.lightTransfers.length > 0) sawLightTransfer = true;
  }

  assert.ok(seenCodes.has('asc_early'), `应扫到 asc_early，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(seenCodes.has('asc_late'), `应扫到 asc_late，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(seenCodes.has('moon_voc'), `应扫到 moon_voc，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(seenCodes.has('via_combusta_moon'), `应扫到 via_combusta_moon，实际命中：${[...seenCodes].join(', ')}`);
  assert.ok(sawMutual || sawLightTransfer, '样本中应检出互容或光线传递机制');
});

test('古典卜卦占星：典籍开关、流派切换、reprompt 防篡改与 Worker HTTP/MCP', async () => {
  const input = {
    question: '这笔商务合作能否顺利签约？',
    divinationTime: '2026-06-15T04:00:00Z',
    horary: {
      latitude: 39.9042,
      longitude: 116.4074,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus' as const,
    },
    prompt: { schools: ['lilly' as const], includeClassics: false },
  };
  const res = await calculate('horary', input);
  assert.match(res.prompt.text, /【古典卜卦占星（William Lilly 断法框架）】/);
  assert.doesNotMatch(res.prompt.text, /【典籍片段】/);

  const saved = JSON.parse(JSON.stringify(res));
  const withClassics = await reprompt({
    method: 'horary',
    result: saved,
    question: '再补充现代实务阻碍排查',
    prompt: { schools: ['modern-horary'], includeClassics: true },
  });
  assert.match(withClassics.prompt.text, /现代实务卜卦派/);
  assert.match(withClassics.prompt.text, /【典籍片段】/);
  assert.match(withClassics.prompt.text, /基督教占星学/);

  saved.data.planets.moon.house = 12;
  await assert.rejects(() => reprompt({ method: 'horary', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'horary' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'horary', input });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'horary', arguments: input },
  });
  assert.equal(mcp.status, 200);
});


test('卜卦占星双星等速非精确合相保留相位并标为 unknown', () => {
  const dummy = { lon: 0, speed: 0 };
  const raw = {
    sun: dummy, moon: dummy, mercury: dummy, venus: { lon: 10, speed: 0.5 }, mars: { lon: 132, speed: 0.5 }, jupiter: dummy, saturn: dummy,
  };
  const asp = queryPairAspect('venus', 'mars', raw, DEFAULT_HORARY_ORBS);
  assert.ok(asp);
  assert.equal(asp.aspect, 'trine');
  assert.equal(asp.phase, 'unknown');
  assert.equal(asp.orb, 2);
});

test('卜卦盘对同一瞬间的 Z、+00:00、+08:00、-05:00 等价时间戳给出完全一致的行星时主与合根性', async () => {
  const question = '等价时间戳合根性校验';
  const instants = [
    '2026-06-15T04:00:00Z',
    '2026-06-15T04:00:00+00:00',
    '2026-06-15T12:00:00+08:00',
    '2026-06-14T23:00:00-05:00',
  ];
  const results = await Promise.all(
    instants.map((divinationTime) => calculate('horary', { divinationTime, question })),
  );
  const first = results[0]!.data as {
    planetaryHour: { dayRuler: string; ruler: string } | null;
    radicality: { reasonZh: string; isRadical: boolean };
  };
  assert.equal(first.planetaryHour?.dayRuler, 'moon');
  assert.equal(first.planetaryHour?.ruler, 'venus');
  for (const res of results.slice(1)) {
    const data = res.data as typeof first;
    assert.deepEqual(data.planetaryHour, first.planetaryHour);
    assert.equal(data.radicality.isRadical, first.radicality.isRadical);
    assert.equal(data.radicality.reasonZh, first.radicality.reasonZh);
  }
});

const NOW = '2026-06-15T04:00:00Z';

const TOPIC_CASES = [
  { topic: '健康', house: 6, question: '最近总是失眠乏力、身体不太舒服，健康调养需要注意什么？' },
  { topic: '失物', house: 2, question: '昨晚家门钥匙和证件弄丢了，还能找回来吗？' },
  { topic: '官非', house: 7, question: '合同违约走法律诉讼维权，这场官司胜算和应对如何？' },
] as const;

function extractBlock(text: string, headerPrefix: string): string {
  const start = text.indexOf(headerPrefix);
  assert.notEqual(start, -1, `缺少专轴标题：${headerPrefix}`);
  const rest = text.slice(start);
  const end = rest.indexOf('\n\n');
  return (end === -1 ? rest : rest.slice(0, end)).trim();
}

function assertCompactAndSafe(label: string, block: string, expectedTitle: string) {
  const lines = block.split('\n');
  assert.equal(lines.length, 3, `${label} 应为紧凑 3 行`);
  assert.equal(lines[0], expectedTitle, `${label} 首行应严格为 ${expectedTitle}`);
  assert.doesNotMatch(block, /总分|成功率|确诊|处方|用药/u, `${label} 不得输出伪量化分或医学诊断词`);
}

test('通用与空问题在小六壬和卜卦专轴中零输出', async () => {
  const genericCases = ['', '   ', '问题', '最近整体情况如何'];
  const [xlr, hor] = await Promise.all([
    calculate('xiaoliuren', { question: '最近整体情况如何', currentTime: NOW, xiaoliuren: { rule: 'common' } }),
    calculate('horary', {
      question: '最近整体情况如何',
      divinationTime: NOW,
      horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' },
    }),
  ]);

  for (const q of genericCases) {
    assert.equal(buildXiaoliurenTopicFocusBlock(xlr.data as never, q), '');
    assert.equal(buildHoraryTopicFocusBlock(hor.data as never, q), '');
  }
  assert.doesNotMatch(xlr.prompt.text, /【小六壬占事专轴/u);
  assert.doesNotMatch(hor.prompt.text, /【卜卦占事专轴/u);

  const emptyHor = await calculate('horary', {
    question: '问题',
    divinationTime: NOW,
    horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' },
  });
  assert.doesNotMatch(emptyHor.prompt.text, /【卜卦占事专轴/u);
});

test('小六壬官非、失物与健康专轴根据三宫、六神及体用取证', async () => {
  for (const { topic, question } of TOPIC_CASES) {
    const res = await calculate('xiaoliuren', {
      question,
      currentTime: NOW,
      xiaoliuren: { rule: 'common' },
    });
    const block = extractBlock(res.prompt.text, '【小六壬占事专轴·');
    assertCompactAndSafe(`小六壬·${topic}`, block, `【小六壬占事专轴·${topic}】`);
    assert.match(block, /(?:青龙|玄武|朱雀|白虎|六合|勾陈)/u);
    assert.match(block, /(?:体用比和|用生体|体生用|体克用|用克体)/u);
    assert.match(block, /成数\d+/u);
    assert.match(block, /旬空/u);
    if (topic === '失物') {
      assert.match(block, /寻回/u);
      assert.match(block, /(?:正东|西南|东北|正南|正西|正北|中央)/u);
    }
    if (topic === '健康') {
      assert.match(block, /非医疗诊断/u);
      assert.match(block, /(?:肝胆|心血|脾胃|肺系|肾泌)/u);
    }
    if (topic === '官非') {
      assert.match(block, /官非专象/u);
    }
  }
});

test('古典卜卦按事项解释宫位、尊贵、月亮空亡与成相阻碍', async () => {
  for (const { topic, house, question } of TOPIC_CASES) {
    const matchedRes = await calculate('horary', {
      question,
      divinationTime: NOW,
      horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: house, houseSystem: 'regiomontanus' },
    });
    const block = extractBlock(matchedRes.prompt.text, '【卜卦占事专轴·');
    assertCompactAndSafe(`卜卦·${topic}`, block, `【卜卦占事专轴·${topic}】`);
    assert.match(block, /契合古典/u);
    assert.match(block, /1宫主[^\n]*先天-?\d+分/u);
    assert.match(block, /事体主[^\n]*第\d+宫/u);
    assert.match(block, /(?:月亮空亡|月亮未空)/u);
    assert.doesNotMatch(block, /五行|干支|神煞|用神|世应|旬空|官鬼|妻财|八字/u, `卜卦·${topic} 不得混入中式术数术语`);

    if (topic === '健康') {
      assert.match(block, /非医学诊断/u);
      assert.match(block, /(?:胆汁质|抑郁质|多血质|黏液质)/u);
    }
    if (topic === '失物') {
      assert.match(block, /寻获线索/u);
      assert.match(block, /(?:正东|南偏东|西偏南|正北|东偏北|南偏西|正西|北偏东|东偏南|正南|西偏北|北偏西)/u);
    }
  }

  // 验证传入不同 quesitedHouse 时：标明当前盘事体宫与辅助对照宫，且严禁改动原盘 data
  const mismatchHouse = await calculate('horary', {
    question: '这次升职竞聘能成功吗？',
    divinationTime: NOW,
    horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' },
  });
  assert.equal(mismatchHouse.data.quesitedHouse, 7);
  const mismatchBlock = extractBlock(mismatchHouse.prompt.text, '【卜卦占事专轴·事业】');
  assert.match(mismatchBlock, /当前盘事体宫为第7宫\(不改原盘\)，事业古典常参第10宫/u);

  // 扫描真实盘面命中月亮空亡 / 阻塞或日核焦伤，验证专轴准确反映
  let testedVocOrBlocked = false;
  const startMs = Date.parse('2026-10-12T00:00:00Z');
  for (let h = 0; h < 60 && !testedVocOrBlocked; h++) {
    const iso = new Date(startMs + h * 43 * 60_000).toISOString();
    const chart = calculateHoraryData({
      divinationTime: iso,
      horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 2, houseSystem: 'regiomontanus' },
    });
    const perf = chart.significatorAspects.querentToQuesited?.perfection;
    if (chart.voidOfCourse.isVoid && perf && perf.status !== 'perfects') {
      const b = buildHoraryTopicFocusBlock(chart as never, '丢在办公室的钱包还能找回吗？');
      assert.match(b, /月亮空亡/u);
      assert.match(b, /受阻挠|被挫败|逆行撤回|出座未成/u);
      testedVocOrBlocked = true;
    }
  }
  if (!testedVocOrBlocked) {
    const vocChart = calculateHoraryData({
      divinationTime: '2026-10-13T12:00:00Z',
      horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 2, houseSystem: 'regiomontanus' },
    });
    const b = buildHoraryTopicFocusBlock(vocChart as never, '丢在办公室的钱包还能找回吗？');
    assertCompactAndSafe('卜卦·失物复核', b, '【卜卦占事专轴·失物】');
  }
});

test('小六壬与古典卜卦 reprompt 快照重生成一致，且追问换题不破坏原盘快照', async () => {
  const xlrQ = '昨晚背包和身份证丢失了，去哪个方向能找回？';
  const xlr = await calculate('xiaoliuren', { question: xlrQ, currentTime: NOW, xiaoliuren: { rule: 'duoneng' } });
  const xlrFollow = await reprompt({
    method: 'xiaoliuren',
    result: JSON.parse(JSON.stringify(xlr)),
    question: xlrQ,
    currentTime: NOW,
  });
  assert.equal(xlrFollow.prompt.text, xlr.prompt.text);

  const xlrGenericFollow = await reprompt({
    method: 'xiaoliuren',
    result: JSON.parse(JSON.stringify(xlr)),
    question: '问题',
    currentTime: NOW,
  });
  assert.doesNotMatch(xlrGenericFollow.prompt.text, /【小六壬占事专轴/u);

  const horQ = '合同违约走法律诉讼维权，这场官司胜算和应对如何？';
  const hor = await calculate('horary', {
    question: horQ,
    divinationTime: NOW,
    horary: { latitude: 39.9042, longitude: 116.4074, quesitedHouse: 7, houseSystem: 'regiomontanus' },
  });
  const savedHor = JSON.parse(JSON.stringify(hor));
  const horFollow = await reprompt({
    method: 'horary',
    result: savedHor,
    question: horQ,
    currentTime: NOW,
  });
  assert.equal(horFollow.prompt.text, hor.prompt.text);
  assert.equal(savedHor.data.quesitedHouse, 7);

  const horTopicShift = await reprompt({
    method: 'horary',
    result: savedHor,
    question: '顺便问下这笔工程尾款能顺利回款吗？',
    currentTime: NOW,
  });
  assert.equal(savedHor.data.quesitedHouse, 7);
  assert.match(horTopicShift.prompt.text, /【卜卦占事专轴·求财】/u);
});

test('复用小六壬盘面时按起课时间和口径核对历法及宫位', async () => {
  const saved = await calculate('xiaoliuren', { question: '问题', currentTime: '2025-01-01T00:00:00Z', xiaoliuren: { rule: 'duoneng' } });
  for (const mutate of [
    (result) => { result.data.rule = 'common'; },
    (result) => { result.data.timestamp += 24 * 60 * 60 * 1000; },
    (result) => { result.data.primary.name = '伪造'; },
    (result) => { result.data.sequence.day.verse = '伪造'; },
    (result) => { result.data.ganzhi.day = '伪造'; },
    (result) => { result.data.calculation.dayCount += 1; },
  ]) {
    const changed = structuredClone(saved);
    mutate(changed);
    await assert.rejects(() => reprompt({ method: 'xiaoliuren', result: changed, question: '新问题' }));
  }
  const changed = structuredClone(saved);
  changed.data.evidenceAnalysis.source = '伪造';
  changed.data.ganzhi = Object.fromEntries(Object.entries(changed.data.ganzhi).reverse());
  const prompt = await reprompt({ method: 'xiaoliuren', result: changed, question: '新问题' });
  assert.match(prompt.prompt.text, /新问题/);
  assert.doesNotMatch(prompt.prompt.text, /伪造/);
});

test('小六壬支持真太阳时经度校正与防篡改校验', async () => {
  const iso = '2025-05-01T15:30:00Z';
  const beijing = await calculate('xiaoliuren', { question: '寻人', currentTime: iso, xiaoliuren: { rule: 'common', timeStandard: 'beijing' } });
  const kashgar = await calculate('xiaoliuren', { question: '寻人', currentTime: iso, xiaoliuren: { rule: 'common', timeStandard: 'true-solar', longitude: 76 } });
  assert.equal(kashgar.data.timeContext?.standard, 'true-solar');
  assert.notEqual(kashgar.data.hourLabel, beijing.data.hourLabel);
  const next = await reprompt({ method: 'xiaoliuren', result: kashgar, question: '再问方位' });
  assert.match(next.prompt.text, /真太阳时/);
  const tampered = structuredClone(kashgar);
  tampered.data.timeContext!.longitude = 120;
  await assert.rejects(() => reprompt({ method: 'xiaoliuren', result: tampered, question: '篡改经度' }));
  await assert.rejects(() => calculate('xiaoliuren', { question: '缺经度', currentTime: iso, xiaoliuren: { timeStandard: 'true-solar' } }));
});
