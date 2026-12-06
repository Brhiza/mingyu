import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { dashamshaSignIndex } from '../../src/systems/vedic';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { locateNakshatraPada } from '../../src/systems/vedic/nakshatra';
import { ASHTAKAVARGA_PLANETS, BAV_EXPECTED_TOTALS, BAV_RULES, calculateAshtakavarga, gradeSavBindus } from '../../src/systems/vedic/ashtakavarga';
import { calculateAshtakoota, calcBhakoot, calcNadi, getVashyaTypeIndex, NAKSHATRA_GANA, NAKSHATRA_NADI, YONI_SCORE_MATRIX } from '../../src/systems/vedic/ashtakoota';
import { evaluateGochara, evaluateKalaSarpa, evaluateVedicDoshas, KALA_SARPA_NAMES } from '../../src/systems/vedic/dosha';
import { VIMSHOTTARI_YEARS } from '../../src/systems/vedic/constants';
import { VIMSHOTTARI_ORDER } from '../../src/systems/vedic/constants';

const birth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 14,
  minute: 30,
  latitude: 39.9042,
  longitude: 116.4074,
  timezone: 8,
  coordinateAccuracy: 'user-provided' as const,
};

test('108 足的精确边界同时约束月宿和九分盘', () => {
  for (let i = 0; i < 108; i++) {
    const start = i * 10 / 3;
    const { index, pada, d9SignIndex, remaining } = locateNakshatraPada(start);
    assert.equal(index, Math.floor(i / 4));
    assert.equal(pada, i % 4 + 1);
    assert.equal(d9SignIndex, i % 12);
    if (i % 4 === 0) assert.equal(remaining, 1);
    if (i > 0) {
      const previous = locateNakshatraPada(start - Number.EPSILON * start);
      assert.equal(previous.index, Math.floor((i - 1) / 4));
      assert.equal(previous.pada, (i - 1) % 4 + 1);
      assert.equal(previous.d9SignIndex, (i - 1) % 12);
    }
  }
  assert.deepEqual(locateNakshatraPada(360), locateNakshatraPada(0));
  assert.deepEqual(locateNakshatraPada(-340), locateNakshatraPada(20));
});

test('月亮恰到 Bharani 初度时九分盘进入狮子，Vimshottari 从足额金星大运起排', async (t) => {
  const position = embeddedEphemeris.position.bind(embeddedEphemeris);
  t.mock.method(embeddedEphemeris, 'position', (...args: Parameters<typeof position>) => {
    const body = position(...args);
    return args[0] === 'moon' ? { ...body, lon: 40 / 3 } : body;
  });
  const { data } = await calculate('vedic', {
    birth: { ...birth, day: 16, hour: 16, minute: 43 }, referenceTime: '1991-01-01T00:00:00Z', question: '宿界测试',
  });
  assert.equal(data.grahas.moon.nakshatra.sanskrit, 'Bharani');
  assert.equal(data.grahas.moon.nakshatra.pada, 1);
  assert.equal(data.grahas.moon.d9SignIndex, 4);
  assert.equal(data.dashas.birthMoonNakshatra.lord, 'venus');
  assert.equal(data.dashas.birthMoonNakshatra.balanceYears, 20);
  assert.equal(data.dashas.vimshottariTimeline[0].lord, 'venus');
  assert.equal(data.dashas.vimshottariTimeline[0].years, 20);
});

test('印度占星：恒星黄道 D1/D9/D10、Rahu/Ketu 180° 对冲、九大运 120 年与格局计算', async () => {
  const result = await calculate('vedic', {
    birth,
    referenceTime: '2026-06-15T12:00:00Z',
    question: '事业格局与当前大运如何？',
    prompt: { schools: ['parashari', 'timing'], includeClassics: true },
  });

  const data = result.data;
  assert.equal(data.basis.ayanamsa, 'lahiri');
  assert.equal(data.basis.houseSystem, 'whole_sign');
  assert.equal(data.houses.length, 12);
  assert.equal(data.ashtakavarga.grandTotal, 337);
  assert.equal(data.gochara.referenceTime, '2026-06-15T12:00:00.000Z');

  // Rahu 与 Ketu 恒差 180°
  const rahuLon = data.grahas.rahu.lon;
  const ketuLon = data.grahas.ketu.lon;
  const diff = Math.abs(Math.abs(ketuLon - rahuLon) - 180);
  assert.ok(diff < 0.01, `Rahu=${rahuLon}, Ketu=${ketuLon}`);

  // 所有 9 颗 Graha 都具备 D1/D9/D10 与 Nakshatra
  for (const key of ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const) {
    const g = data.grahas[key];
    assert.ok(g.houseD1 >= 1 && g.houseD1 <= 12);
    assert.ok(g.d9House >= 1 && g.d9House <= 12);
    assert.ok(g.d10House >= 1 && g.d10House <= 12);
    assert.ok(g.nakshatra.index >= 0 && g.nakshatra.index < 27);
    assert.ok(g.nakshatra.pada >= 1 && g.nakshatra.pada <= 4);
  }

  // 120 年 Vimshottari 大运时间线：9 段且覆盖 120 年周期
  assert.equal(data.dashas.vimshottariTimeline.length, 9);
  const totalYears = data.dashas.vimshottariTimeline.reduce((sum, item) => sum + item.years, 0);
  assert.ok(totalYears >= 100 && totalYears <= 120.5, `totalYears=${totalYears}`);
  assert.ok(data.dashas.active);
  assert.ok(data.dashas.active.vimshottari.maha);
  assert.ok(data.dashas.active.vimshottari.antar);
  assert.equal(data.gochara.dasha.lord, data.dashas.active.vimshottari.mahaKey);
  const activeIndex = data.dashas.vimshottariTimeline.findIndex((period) => period.isActive);
  const activePeriod = data.dashas.vimshottariTimeline[activeIndex];
  const first = VIMSHOTTARI_ORDER.indexOf(activePeriod.lord);
  const start = activeIndex === 0 ? data.dashas.firstMahaStartJd : activePeriod.startJd;
  const elapsed = (data.dashas.active.targetJdUt - start) / 365.25;
  const mahaYears = VIMSHOTTARI_YEARS[activePeriod.lord];
  let elapsedSubYears = 0;
  const antarLord = [...VIMSHOTTARI_ORDER.slice(first), ...VIMSHOTTARI_ORDER.slice(0, first)].find((lord) => {
    elapsedSubYears += mahaYears * VIMSHOTTARI_YEARS[lord] / 120;
    return elapsed < elapsedSubYears;
  });
  assert.equal(antarLord, data.dashas.active.vimshottari.antarKey);

  // Yogas 与 Graha Drishti 网络
  assert.ok(Array.isArray(data.yogas.verifiedList) && data.yogas.verifiedList.length > 0);
  assert.ok(Array.isArray(data.drishtiNetwork) && data.drishtiNetwork.length > 0);
  assert.match(result.prompt.text, /【印度占星（Jyotish）命盘】/);
  assert.match(result.prompt.text, /【Vimshottari 120年大运时间线】/);
  assert.match(result.prompt.text, /波罗奢罗/);
});

test('印度占星：切换岁差口径改变黄经、防篡改 reprompt、Worker HTTP 与 MCP 调用', async () => {
  const lahiri = await calculate('vedic', { birth, question: '岁差对照', options: { ayanamsa: 'lahiri' }, currentTime: '2026-06-15T12:00:00Z' });
  const raman = await calculate('vedic', { birth, question: '岁差对照', options: { ayanamsa: 'raman' } });
  assert.notEqual(lahiri.data.grahas.sun.lon, raman.data.grahas.sun.lon);
  assert.equal(raman.data.basis.ayanamsa, 'raman');

  const saved = JSON.parse(JSON.stringify(lahiri));
  const next = await reprompt({ method: 'vedic', result: saved, question: '感情大运如何？', currentTime: '2030-01-01T00:00:00Z' });
  assert.match(next.prompt.text, /感情大运如何？/);
  assert.equal(lahiri.data.gochara.referenceTime, '2026-06-15T12:00:00.000Z');
  assert.match(next.prompt.text, /2030-01-01T00:00:00\.000Z/);
  assert.deepEqual(Object.keys(lahiri.data.input).sort(), ['birth', 'options']);

  saved.data.grahas.sun.lon += 1;
  await assert.rejects(() => reprompt({ method: 'vedic', result: saved, question: '追问' }), /不一致/);

  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'vedic' };
  const send = (path: string, body: unknown) =>
    worker.fetch(
      new Request(`https://local${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify(body),
      }),
      env,
    );
  const http = await send('/api/calculate', { method: 'vedic', input: { birth, question: '测试' } });
  assert.equal(http.status, 200);
  const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'vedic', arguments: { birth, question: '测试' } } });
  assert.equal(mcp.status, 200);
  const payload: any = await mcp.json();
  assert.equal(payload.result.structuredContent.data.basis.ayanamsa, 'lahiri');
});

const chartSigns = { sun: 0, moon: 2, mars: 5, mercury: 1, jupiter: 3, venus: 10, saturn: 9, rahu: 11, ketu: 5 };
function natalGrahas(signs: typeof chartSigns) {
  const placements = Object.entries(signs).map(([key, signIndex]) => [key, { signIndex, lon: signIndex * 30 + 5 }]);
  return Object.fromEntries(placements) as Record<keyof typeof chartSigns, { signIndex: number; lon: number }>;
}

test('八分盘查表：七星分数守恒，任意整宫起点的总吉点恒为 337', () => {
  for (const key of ASHTAKAVARGA_PLANETS) {
    assert.equal(Object.values(BAV_RULES[key]).reduce((sum, houses) => sum + new Set(houses).size, 0), BAV_EXPECTED_TOTALS[key]);
  }
  for (let seed = 0; seed < 100; seed++) {
    const signs = Object.fromEntries([...ASHTAKAVARGA_PLANETS, 'lagna'].map((key, index) => [key, (seed * seed + seed * index + index ** 3) % 12]));
    const result = calculateAshtakavarga(signs as Parameters<typeof calculateAshtakavarga>[0]);
    assert.equal(result.grandTotal, 337);
    for (const key of ASHTAKAVARGA_PLANETS) {
      assert.equal(result.bavBySign[key].reduce((total, score) => total + score), BAV_EXPECTED_TOTALS[key]);
      assert.equal(result.bavByHouse[key][0], result.bavBySign[key][signs.lagna]);
    }
    assert.equal(result.savByHouse.reduce((total, score) => total + score), 337);
    assert.equal(result.savByHouse[0], result.savBySign[signs.lagna]);
  }
  assert.deepEqual([24, 25, 27, 28, 29, 30].map(gradeSavBindus), ['weak', 'average', 'average', 'strong', 'strong', 'very_strong']);
});

test('土星过境：月亮起算十二、一、二宫依次对应七年半三阶段，四、八宫为小土星期', () => {
  const referenceTime = '2026-06-15T12:00:00Z';
  const ashtakavarga = calculateAshtakavarga({ ...chartSigns, lagna: 1 });
  const transit = evaluateGochara(natalGrahas(chartSigns), 1, ashtakavarga, { referenceTime });
  const transitSign = transit.saturn.signIndex;
  assert.equal(transitSign, 11);
  for (const [house, phase, dhaiya] of [
    [12, 'rising', null], [1, 'peak', null], [2, 'setting', null],
    [4, null, 'kantaka_shani'], [8, null, 'ashtama_shani'],
  ] as const) {
    const moon = (transitSign - house + 13) % 12;
    const result = evaluateGochara(natalGrahas({ ...chartSigns, moon }), 1, ashtakavarga, { referenceTime });
    assert.equal(result.saturn.houseFromMoon, house);
    assert.equal(result.saturn.sadeSatiPhase, phase);
    assert.equal(result.saturn.dhaiyaType, dhaiya);
  }
  const jupiterSign = transit.jupiter.signIndex;
  const moon = (jupiterSign + 11) % 12;
  const supported = structuredClone(ashtakavarga);
  supported.bavBySign.jupiter[jupiterSign] = 4;
  supported.savBySign[jupiterSign] = 28;
  const result = evaluateGochara(natalGrahas({ ...chartSigns, moon, mercury: (jupiterSign + 4) % 12 }), 1, supported, { referenceTime, dashaLord: 'mercury' });
  assert.equal(result.dasha.natalActivation, true);
  assert.equal(result.dasha.aspectFromJupiter, 5);
  assert.equal(result.dasha.dashaTransitSynergy, 'strong_auspicious');
  assert.equal(result.jupiter.weight, 'supportive');
  assert.equal(result.jupiter.vedhaHouse, 12);
  const vedha = evaluateGochara(natalGrahas({ ...chartSigns, moon: 9, mercury: (jupiterSign + 4) % 12 }), 1, supported, { referenceTime, dashaLord: 'mercury' });
  assert.equal(vedha.jupiter.outlook, 'benefic');
  assert.equal(vedha.jupiter.effectiveOutlook, 'mixed');
  assert.equal(vedha.dasha.dashaTransitSynergy, 'activated');
  const weak = evaluateGochara(natalGrahas({ ...chartSigns, moon: 9, mercury: (jupiterSign + 4) % 12 }), 1,
    { ...supported, bavBySign: { ...supported.bavBySign, jupiter: supported.bavBySign.jupiter.map(() => 3) } },
    { referenceTime, dashaLord: 'mercury' });
  assert.equal(weak.dasha.dashaTransitSynergy, 'obstructed');
  assert.equal(vedha.jupiter.houseFromMoon, 7);
  assert.equal(vedha.jupiter.vedhaHouse, 3);
  assert.equal(vedha.jupiter.vedhaActive, true);
  assert.ok(vedha.jupiter.vedhaPlanets.includes('saturn'));
});

test('火星煞分级和豁免，以及跨零度的双向蛇局', () => {
  const raw = evaluateVedicDoshas(natalGrahas(chartSigns), 1).manglik;
  assert.deepEqual(raw.hits, [{ from: 'moon', house: 4, weight: 1.5 }, { from: 'venus', house: 8, weight: 2 }]);
  assert.equal(raw.effectiveSeverity, 'high');
  const exalted = evaluateVedicDoshas(natalGrahas({ ...chartSigns, mars: 9 }), 2).manglik;
  assert.equal(exalted.effectiveSeverity, 'cancelled');
  assert.ok(exalted.exemptions.some(({ id }) => id === 'mars_own_or_exalted'));
  const special = evaluateVedicDoshas(natalGrahas({ ...chartSigns, moon: 4 }), 1).manglik;
  assert.ok(special.exemptions.some(({ id }) => id === 'mars_friendly_or_special_signs'));
  const allAries = Object.fromEntries(Object.keys(chartSigns).map((key) => [key, 0])) as typeof chartSigns;
  const exempt = evaluateVedicDoshas(natalGrahas(allAries), 0).manglik;
  assert.deepEqual(exempt.exemptions.map(({ id }) => id), [
    'mars_own_or_exalted', 'jupiter_aspect_or_conjunct', 'venus_aspect_or_conjunct',
    'mars_is_yogakaraka_or_lagna_lord', 'strong_benefics_in_kendra_or_moon', 'saturn_aspect_on_mars',
  ]);

  const longitudes = { rahu: 350, sun: 355, moon: 357, mars: 359, mercury: 0, jupiter: 2, venus: 5, saturn: 10 };
  for (let lagna = 0; lagna < 12; lagna++) {
    const result = evaluateKalaSarpa(longitudes, lagna);
    assert.equal(result.status, 'full_strict');
    assert.equal(result.direction, 'anuloma_rahu_to_ketu');
    assert.equal(result.typeName, KALA_SARPA_NAMES[result.rahuHouse - 1]);
  }
  assert.equal(evaluateKalaSarpa({ ...longitudes, sun: 170 }, 0).status, 'full_with_conjunction');
  assert.deepEqual(evaluateKalaSarpa({ ...longitudes, sun: 340 }, 0).outsidePlanets, ['sun']);
  assert.equal(evaluateKalaSarpa({ ...longitudes, sun: 340, moon: 342 }, 0).status, 'none');
  const reverse = Object.fromEntries(Object.entries(longitudes).map(([key, lon]) => [key, (700 - lon + 360) % 360]));
  assert.equal(evaluateKalaSarpa(reverse as typeof longitudes, 0).direction, 'viloma_ketu_to_rahu');
});

test('八部合婚：八项满分合计 36，自配 27，低分豁免和火星煞互抵独立列明', () => {
  const self = { rashiIndex: 0, degreeInSign: 1, nakshatraIndex: 0, pada: 1 };
  const selfScore = calculateAshtakoota(self, self);
  assert.equal(selfScore.yoni.score, 3);
  assert.deepEqual(selfScore.kootas.map(({ score }) => score), [1, 2, 3, 3, 5, 6, 7, 0]);
  assert.equal(selfScore.maxScore, 36);
  assert.equal(selfScore.totalScore, 27);
  assert.equal(selfScore.nadi.cancelled, false);
  assert.ok(selfScore.warnings.some((warning) => warning.includes('同脉')));
  assert.deepEqual([8, 9].map((sign) => [14.999, 15].map((degree) => getVashyaTypeIndex(sign, degree))), [[1, 0], [0, 2]]);
  for (const [index, row] of YONI_SCORE_MATRIX.entries()) {
    assert.equal(row.length, 14);
    assert.equal(row[index], 4);
    assert.equal(row.filter((score) => score === 0).length, 1);
    assert.ok(row.every((score, column) => score === YONI_SCORE_MATRIX[column][index]));
  }
  for (const table of [NAKSHATRA_GANA, NAKSHATRA_NADI]) {
    for (const kind of new Set(table)) assert.equal(table.filter((value) => value === kind).length, 9);
  }
  assert.ok(NAKSHATRA_NADI.every((kind, index) => kind === ['Adi', 'Madhya', 'Antya', 'Antya', 'Madhya', 'Adi'][index % 6]));
  const sameSign1 = { rashiIndex: 5, degreeInSign: 2, nakshatraIndex: 11, pada: 2 };
  const sameSign2 = { rashiIndex: 5, degreeInSign: 12, nakshatraIndex: 12, pada: 1 };
  assert.deepEqual(calcNadi(sameSign1, sameSign2).cancellationReasons, ['同星座异宿']);
  assert.deepEqual(calcNadi(sameSign1, { ...sameSign1, rashiIndex: 4, degreeInSign: 28, pada: 1 }).cancellationReasons, ['同宿异星座']);
  assert.deepEqual(calcNadi(sameSign1, { ...sameSign1, degreeInSign: 4, pada: 3 }).cancellationReasons, ['同宿同星座异足']);
  assert.equal(calcNadi(sameSign1, sameSign2).score, 0);
  assert.equal(calcBhakoot(9, 10).cancelled, true);
  assert.equal(calcBhakoot(9, 10).score, 0);
  assert.equal(calcBhakoot(0, 1, 9, 10).cancelled, true);
  const other = { rashiIndex: 10, degreeInSign: 19, nakshatraIndex: 23, pada: 4 };
  const directed = calculateAshtakoota(self, other, 'p1_as_groom');
  assert.equal(directed.yoni.score, 4);
  assert.equal(calculateAshtakoota(other, self, 'p1_as_groom').totalScore, directed.p2AsGroomTotalScore);
  assert.equal(calculateAshtakoota(self, other).perspectiveLabel, '无性别对称口径');
  assert.equal(calculateAshtakoota(self, other, 'p2_as_groom').totalScore, directed.p2AsGroomTotalScore);
  assert.equal(calculateAshtakoota(self, other, 'symmetric').totalScore, calculateAshtakoota(other, self, 'symmetric').totalScore);

  const manglik = evaluateVedicDoshas(natalGrahas(chartSigns), 1).manglik;
  assert.equal(evaluateVedicDoshas(natalGrahas(chartSigns), 1, true, manglik).manglikMatch?.mutual_manglik_cancellation, true);
  const pairing = calculateAshtakoota({ ...self, manglik }, { ...other, manglik });
  assert.equal(pairing.mutual_manglik_cancellation, true);
  assert.ok(pairing.cancellationReasons.some((reason) => reason.includes('互抵')));
  assert.equal(calculateAshtakoota({ ...self, manglik }, other).mutual_manglik_cancellation, false);
  assert.ok(calculateAshtakoota({ ...self, manglik }, other).warnings.some((warning) => warning.includes('火星煞')));
});

test('月座或九分盘宫主互友可解除性情煞，月宿距离未满分仍保留原始性情分', () => {
  const moonAt = (longitude: number) => {
    const { index, pada, d9SignIndex } = locateNakshatraPada(longitude);
    return { rashiIndex: Math.floor(longitude / 30), degreeInSign: longitude % 30, nakshatraIndex: index, pada, d9RashiIndex: d9SignIndex };
  };
  const moonLords = calculateAshtakoota(moonAt(348), { ...moonAt(28), d9RashiIndex: undefined });
  const d9Lords = calculateAshtakoota(moonAt(1), moonAt(38));
  for (const [result, placement] of [[moonLords, '月亮星座'], [d9Lords, '月亮九分盘星座']] as const) {
    assert.equal(result.tara.score, 1.5);
    assert.equal(result.kootas.find(({ id }) => id === 'gana')?.score, 0);
    assert.deepEqual(result.cancellationReasons.filter((reason) => reason.startsWith('性情煞')), [`性情煞豁免：${placement}宫主互为自然友星`]);
    assert.ok(!result.warnings.includes('月宿性情煞未获豁免。'));
  }
  const unpaired = calculateAshtakoota(moonAt(1), { ...moonAt(38), d9RashiIndex: undefined });
  assert.ok(unpaired.warnings.includes('月宿性情煞未获豁免。'));
  const oneWay = calculateAshtakoota(moonAt(1), { ...moonAt(107), d9RashiIndex: undefined });
  assert.equal(oneWay.tara.score, 3);
  assert.equal(oneWay.kootas.find(({ id }) => id === 'grahaMaitri')?.score, 4);
  assert.ok(oneWay.warnings.includes('月宿性情煞未获豁免。'));
});

test('双盘本命与参考时刻分开解读，序列化后可追问并拒绝篡改', async () => {
  const referenceTime = '2027-08-01T12:00:00Z';
  const result = await calculate('vedic', { birth, birth2: birth, referenceTime, currentTime: '2025-01-01T00:00:00Z', question: '双方如何磨合？' });
  assert.deepEqual(result.data.partner?.grahas.moon, result.data.grahas.moon);
  assert.equal(result.data.synastry?.totalScore, 27);
  assert.deepEqual(Object.keys(result.data.input).sort(), ['birth', 'birth2', 'referenceTime']);
  const headers = [...result.prompt.text.matchAll(/^【([^】]+)】/gm)].map((match) => match[1]);
  assert.equal(headers.length, new Set(headers).size);
  assert.ok(headers.indexOf('局势要点') >= 0 && headers.indexOf('局势要点') <= 2);
  assert.match(result.prompt.text, /【双人八部合婚】[\s\S]*27\/36/);
  assert.match(result.prompt.text, /2027-08-01T12:00:00\.000Z/);
  assert.doesNotMatch(result.prompt.text, /\[object Object\]|\(\)|（）|referenceTime|whole_sign|mutual_manglik_cancellation/);
  const saved = JSON.parse(JSON.stringify(result));
  const next = await reprompt({ method: 'vedic', result: saved, question: '谁需要留意同脉？' });
  assert.match(next.prompt.text, /谁需要留意同脉？/);
  assert.match(next.prompt.text, /【双人八部合婚】/);
  assert.match(next.prompt.text, /2027-08-01T12:00:00\.000Z/);
  saved.data.synastry.totalScore += 1;
  await assert.rejects(() => reprompt({ method: 'vedic', result: saved, question: '追问' }), /不一致/);
});

test('分层火星煞：单盘土星所在宫位无豁免，月亮起特例只缓和上升重煞', () => {
  const saturnInLagna = evaluateVedicDoshas(natalGrahas({ ...chartSigns, saturn: 1 }), 1).manglik;
  assert.ok(!saturnInLagna.exemptions.some(({ id }) => id === 'strong_benefics_in_kendra_or_moon'));
  assert.notEqual(saturnInLagna.effectiveSeverity, 'cancelled');
  const moonExemption = evaluateVedicDoshas(natalGrahas({ ...chartSigns, moon: 4 }), 11).manglik;
  assert.equal(moonExemption.rawSeverity, 'high');
  assert.deepEqual(moonExemption.hits.find(({ from }) => from === 'lagna')?.house, 7);
  assert.equal(moonExemption.effectiveSeverity, 'mitigated');
});

test('蛇轴浮点尾差不改变成局方向，1°合轴行星仍保留其实际弧段', () => {
  const positions = { rahu: 180.1, sun: 0.10000000000002274, moon: 200, mars: 220, mercury: 245, jupiter: 250, venus: 280, saturn: 300 };
  const onAxis = evaluateKalaSarpa(positions, 0);
  assert.equal(onAxis.status, 'full_with_conjunction');
  assert.deepEqual(onAxis.outsidePlanets, []);
  const nearAxis = evaluateKalaSarpa({ ...positions, sun: 0.2 }, 0);
  assert.deepEqual(nearAxis.axisConjunctPlanets, ['sun']);
  assert.deepEqual(nearAxis.outsidePlanets, ['sun']);
});

test('D10 奇偶星座分宫、十宫主证据、有向口径与星历边界', async () => {
  assert.deepEqual([0, 2.999, 3, 27, 30, 33, 57, 60, 330, 359].map(dashamshaSignIndex), [0, 0, 1, 9, 9, 10, 6, 2, 7, 4]);
  const pair = { birth: { ...birth, gender: 'female' }, birth2: { ...birth, gender: 'male', day: 25 }, question: '事业与合婚' };
  const symmetric = await calculate('vedic', { ...pair, referenceTime: '2100-12-31T23:59:59Z' });
  assert.equal(symmetric.data.synastry?.perspective, 'symmetric');
  assert.equal(symmetric.data.synastry?.genderBasedPerspective, 'p2_as_groom');
  assert.equal(symmetric.data.dashamsha.tenthLord.d10SignZh, symmetric.data.grahas[symmetric.data.houses[9].lord].d10SignZh);
  assert.match(symmetric.prompt.text, /十分盘（Dashamsha）.*第十宫主/);
  const directed = await calculate('vedic', { ...pair, options: { perspective: 'p2_as_groom' }, referenceTime: '1900-01-01T00:00:00Z' });
  assert.equal(directed.data.synastry?.totalScore, directed.data.synastry?.perspectiveScores.p2_as_groom);
  assert.match(directed.prompt.text, /无性别对称口径.*p1_as_groom.*p2_as_groom/);
  for (const referenceTime of ['1899-12-31T23:59:59Z', '2101-01-01T00:00:00Z', '9999-01-01T00:00:00Z', '1900-01-01T00:00:00+08:00']) {
    await assert.rejects(() => calculate('vedic', { ...pair, referenceTime }), /1900 至 2100/);
  }
  await assert.rejects(() => calculate('vedic', { ...pair, currentTime: '9999-01-01T00:00:00Z' }), /1900 至 2100/);
  await assert.rejects(() => calculate('vedic', { ...pair, birth2: { ...birth, year: 1899 } }), /1900 至 2100/);
  await assert.rejects(() => calculate('vedic', { ...pair, birth2: { ...birth, year: 2101 } }), /1900 至 2100/);
  const earlyBoundary = await calculate('vedic', {
    ...pair,
    birth2: { ...birth, year: 1900, month: 1, day: 1, hour: 0, minute: 30, timezone: 8 },
  });
  assert.equal(earlyBoundary.data.partner?.basis.utcDateTime, '1899-12-31T16:30:00.000Z');
  const lateBoundary = await calculate('vedic', {
    ...pair,
    birth2: { ...birth, year: 2100, month: 12, day: 31, hour: 23, minute: 30, timezone: -5 },
  });
  assert.equal(lateBoundary.data.partner?.basis.utcDateTime, '2101-01-01T04:30:00.000Z');
});
