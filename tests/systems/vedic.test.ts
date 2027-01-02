import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { checkWorkerCalculation } from '../fixtures/worker';
import {
  dashamshaSignIndex,
  GOCHARA_VEDHA_TABLES,
  KP_249_TABLE,
  buildJaiminiProfile,
  calculateArudhaPada,
  evaluateLagnaFunctionalRoles,
  locateKpSubLord,
  rashiDrishtiSigns,
} from '../../src/systems/vedic';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { locateNakshatraPada } from '../../src/systems/vedic/nakshatra';
import {
  ASHTAKAVARGA_PLANETS,
  BAV_EXPECTED_TOTALS,
  BAV_RULES,
  calculateAshtakavarga,
  gradeSavBindus,
  type AshtakavargaPlanet,
} from '../../src/systems/vedic/ashtakavarga';
import {
  calculateAshtakoota,
  calcBhakoot,
  calcNadi,
  getVashyaTypeIndex,
  NAKSHATRA_GANA,
  NAKSHATRA_NADI,
  YONI_SCORE_MATRIX,
} from '../../src/systems/vedic/ashtakoota';
import { evaluateGochara, evaluateKalaSarpa, evaluateVedicDoshas, KALA_SARPA_NAMES, VEDHA_MUTUAL_EXEMPTIONS } from '../../src/systems/vedic/dosha';
import { VIMSHOTTARI_YEARS, VIMSHOTTARI_ORDER, type GrahaKey, GRAHA_DIGNITY_RULES, GRAHA_NAMES } from '../../src/systems/vedic/constants';
import { distillPromptForBrief, distillPromptForUser } from '../../src/prompt/prompt-profile';
import { computeAuxDashasAtJd, DAY_PER_DASHA_YEAR, dashaTimeline, formatYoginiTimeline, yoginiYears } from '../../src/systems/vedic/dashas';
import { calculateShadbala, type ShadbalaInput } from '../../src/systems/vedic/shadbala';
import { buildVedicTopicFocusBlock } from '../../src/systems/vedic/topic-focus';
import { YOGINIS, varga, DEG, gast } from 'caelus';
import { SHODASHAVARGA_DIVISIONS } from '../../src/systems/vedic/vargas';
import { webExamples } from '../../src/web/web-examples';
import { buildCrossTopicMatrix, buildEvidenceCard, extractVedicDepth } from '../../src/systems/hecan/evidence';
import { type HecanComputedEntry } from '../../src/systems/hecan/meta';
import { evaluateClassicalYogas, type YogaPlacement } from '../../src/systems/vedic/yogas';
import { solarDayNightArc } from '../../src/systems/astrology/planetary-hour';
import { computeVedicPanchanga, isPushkaraNavamsha } from '../../src/systems/vedic/panchanga';
import { computeVimshottariDrilldown, normalizeGrahaName } from '../../src/systems/vedic/analysis';
import { positionsAt } from '../../src/systems/qizheng/positions';
import { ziqiLongitude } from '../../src/systems/qizheng/ziqi';
import { qizhengPeriodEventOccurrences, renderQizhengRange } from '../../src/systems/qizheng-range';

describe("vedic", () => {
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
    assert.match(next.prompt.text, /北京时间 2030-01-01 08:00:00/);
    assert.deepEqual(Object.keys(lahiri.data.input).sort(), ['birth', 'options']);

    saved.data.grahas.sun.lon += 1;
    await assert.rejects(() => reprompt({ method: 'vedic', result: saved, question: '追问' }), /不一致/);

    const workerResult = await checkWorkerCalculation('vedic', { birth, question: '测试' });
    assert.equal(workerResult.data.basis.ayanamsa, 'lahiri');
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
    assert.match(result.prompt.text, /北京时间 2027-08-01 20:00:00/);
    assert.doesNotMatch(result.prompt.text, /\[object Object\]|\(\)|（）|referenceTime|whole_sign|mutual_manglik_cancellation/);
    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'vedic', result: saved, question: '谁需要留意同脉？' });
    assert.match(next.prompt.text, /谁需要留意同脉？/);
    assert.match(next.prompt.text, /【双人八部合婚】/);
    assert.match(next.prompt.text, /北京时间 2027-08-01 20:00:00/);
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
    assert.match(symmetric.prompt.text, /十分盘.*第十宫主/);
    const directed = await calculate('vedic', { ...pair, options: { perspective: 'p2_as_groom' }, referenceTime: '1900-01-01T00:00:00Z' });
    assert.equal(directed.data.synastry?.totalScore, directed.data.synastry?.perspectiveScores.p2_as_groom);
    assert.match(directed.prompt.text, /八部合婚（乙方取传统男方视角）：17\/36/);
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

  const BIRTH = {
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

  const REF_TIME = '2026-06-15T12:00:00Z';

  const CROSS_SYSTEM_LEAK_RE = /(?:十神|用神|忌神|日主|四柱|化忌|化禄|世应|八门|九星|阿拉伯点|福点)/u;
  const HEALTH_DIAGNOSIS_RE = /(?:确诊|肿瘤|癌症|抑郁症|处方|开药|临床诊断|病理)/u;

  test('印占事业、婚恋及体质专轴引用实算分盘、六力和运主', async () => {
    const cases = [
      {
        topicLabel: '事业仕途',
        question: '今年事业升职和工作发展怎么样？',
        mustMatch: [/10宫\(/, /6宫\(/, /2宫\(/, /D10第\d+宫/, /六力\d+\/\d+(?:达标|未达标)/, /大运主/, /木星月\d+宫/],
      },
      {
        topicLabel: '感情婚恋',
        question: '近期感情婚恋与正缘走势如何？',
        mustMatch: [/7宫\(/, /5宫\(/, /2宫\(/, /D9第7宫\(/, /火星煞：/],
      },
      {
        topicLabel: '体质参考',
        question: '最近健康体能与睡眠调理需要注意什么？',
        mustMatch: [/1宫\(/, /6宫\(/, /8宫\(/, /传统体质倾向参考·非医疗诊断/],
      },
    ] as const;

    for (const item of cases) {
      const res = await calculate('vedic', {
        birth: BIRTH,
        referenceTime: REF_TIME,
        question: item.question,
      });
      const block = buildVedicTopicFocusBlock(res.data, item.question);
      assert.ok(block.startsWith(`【印占占事专轴·${item.topicLabel}】\n`), `${item.topicLabel} 标题应匹配`);
      const lines = block.split('\n');
      assert.ok(lines.length >= 3 && lines.length <= 5, `${item.topicLabel} 行数应为紧凑 2-4 行正文`);
      assert.ok(res.prompt.text.includes(block), `${item.topicLabel} 应完整写入 prompt`);

      for (const pat of item.mustMatch) {
        assert.match(block, pat, `${item.topicLabel} 应匹配 ${pat}`);
      }
      assert.doesNotMatch(block, CROSS_SYSTEM_LEAK_RE, `${item.topicLabel} 不得混入跨体系术语`);
      assert.doesNotMatch(block, /(?:\d+分|\d+%|吉凶打分)/u, `${item.topicLabel} 不得出现伪量化打分`);
      assert.doesNotMatch(block, /\(\)|（）|\[object Object\]/, `${item.topicLabel} 不得出现空括号或对象字符串`);
      if (item.topicLabel === '体质参考') {
        assert.doesNotMatch(block, HEALTH_DIAGNOSIS_RE, '健康类严禁医疗诊断词');
      }
    }

    // 真算字段核对（以事业为例）
    const careerRes = await calculate('vedic', {
      birth: BIRTH,
      referenceTime: REF_TIME,
      question: '今年事业升职和工作发展怎么样？',
    });
    const careerBlock = buildVedicTopicFocusBlock(careerRes.data, '今年事业升职和工作发展怎么样？');
    const h10Lord = careerRes.data.houses[9]!.lordZh;
    const d10Sign = careerRes.data.dashamsha.tenthLord.d10SignZh;
    const activeMaha = careerRes.data.dashas.active!.vimshottari.maha;
    const jupMoonH = careerRes.data.gochara.jupiter.houseFromMoon;
    const satBav = careerRes.data.gochara.saturn.bavBindus ?? 0;
    assert.ok(careerBlock.includes(`10宫(${careerRes.data.houses[9]!.signZh})主${h10Lord}`));
    assert.ok(careerBlock.includes(`D10第十宫主${careerRes.data.dashamsha.tenthLord.nameZh}落D10第${careerRes.data.dashamsha.tenthLord.d10House}宫${d10Sign}`));
    assert.ok(careerBlock.includes(`大运主${activeMaha}`));
    assert.ok(careerBlock.includes(`木星月${jupMoonH}宫`));
    assert.ok(careerBlock.includes(`土星月${careerRes.data.gochara.saturn.houseFromMoon}宫(BAV${satBav}`));
  });

  test('Vedic 通用与空问题零输出（无 synastry 时）', async () => {
    const genericQuestions = ['', '   ', '问题', '整体情况怎么样', '最近整体运势如何？', '测试'];
    for (const q of genericQuestions) {
      const res = await calculate('vedic', {
        birth: BIRTH,
        referenceTime: REF_TIME,
        question: q.trim() ? q : '问题',
      });
      assert.equal(buildVedicTopicFocusBlock(res.data, q), '', `通用问句 "${q}" 必须返回空串`);
      assert.doesNotMatch(res.prompt.text, /【印占占事专轴/);
    }
  });

  test('Vedic 双盘合婚专轴与 reprompt 快照重算一致性', async () => {
    const synRes = await calculate('vedic', {
      birth: { ...BIRTH, gender: 'female' },
      birth2: { ...BIRTH, year: 1989, month: 8, day: 20, hour: 9, minute: 15, gender: 'male' },
      referenceTime: REF_TIME,
      question: '双方婚恋磨合与八部合婚情况如何？',
    });
    const synBlock = buildVedicTopicFocusBlock(synRes.data, '双方婚恋磨合与八部合婚情况如何？');
    assert.match(synBlock, /^【印占占事专轴·双盘合参】/u);
    assert.match(synBlock, /D9第7宫\(/u);
    assert.match(synBlock, /双盘合婚要点：Ashtakoota \d+(?:\.\d+)?\/36分/u);
    assert.match(synBlock, /火星煞/u);
    assert.doesNotMatch(synBlock, CROSS_SYSTEM_LEAK_RE);
    assert.doesNotMatch(synRes.prompt.text, /\(\)|（）|\[object Object\]/);

    // 即使双盘问题为空，仍输出双盘合参专轴，且标题唯一不重名
    assert.match(buildVedicTopicFocusBlock(synRes.data, ''), /^【印占占事专轴·双盘合参】/u);
    const headers = [...synRes.prompt.text.matchAll(/^【([^】]+)】/gm)].map((m) => m[1]);
    assert.equal(headers.length, new Set(headers).size, '所有板块标题必须唯一');

    // reprompt 快照重算 100% 一致
    const singleRes = await calculate('vedic', {
      birth: BIRTH,
      referenceTime: REF_TIME,
      question: '今年财运投资与积蓄能增长吗？',
    });
    const savedSingle = JSON.parse(JSON.stringify(singleRes));
    const replaySame = await reprompt({
      method: 'vedic',
      result: savedSingle,
      question: '今年财运投资与积蓄能增长吗？',
      currentTime: REF_TIME,
    });
    assert.equal(replaySame.prompt.text, singleRes.prompt.text, '同题 reprompt 输出应完全一致');

    const replaySwitched = await reprompt({
      method: 'vedic',
      result: JSON.parse(JSON.stringify(singleRes)),
      question: '这起合同纠纷官司诉讼维权能胜诉吗？',
      currentTime: REF_TIME,
    });
    assert.match(replaySwitched.prompt.text, /【印占占事专轴·词讼博弈】/);
    assert.doesNotMatch(replaySwitched.prompt.text, /【印占占事专轴·财运积蓄】/);

    // 精简档比例校验
    const fullGuided = (await calculate('vedic', {
      birth: BIRTH,
      referenceTime: REF_TIME,
      question: '今年事业升职和工作发展怎么样？',
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } })) as { prompt: { text: string } };
    const std = distillPromptForUser(fullGuided.prompt.text, { includeClassics: false });
    const brief = distillPromptForBrief(fullGuided.prompt.text);
    assert.ok(brief.length < std.length * 0.72, `vedic 精简(${brief.length}) 应低于标准(${std.length})的72%`);
  });

  test('Vedic 否定剥离、未成年护栏与 Sankranti/Yogini/Vedha 底层修复回归', async () => {
    // 1. 否定剥离：不看感情合婚，合盘只看事业合伙 -> 不强行触发双盘合婚要点
    const synBiz = await calculate('vedic', {
      birth: { ...BIRTH, gender: 'female' },
      birth2: { ...BIRTH, year: 1989, month: 8, day: 20, hour: 9, minute: 15, gender: 'male' },
      referenceTime: REF_TIME,
      question: '不看感情合婚，合盘只看事业合伙',
    });
    const bizBlock = buildVedicTopicFocusBlock(synBiz.data, '不看感情合婚，合盘只看事业合伙');
    assert.match(bizBlock, /^【印占占事专轴·事业仕途】/u);
    assert.doesNotMatch(bizBlock, /双盘合婚要点|双盘合参/u);

    // 2. 未成年人护栏（出生年推算 < 16 岁 + 问题含儿童/未成年线索）
    const minorRes = await calculate('vedic', {
      birth: { ...BIRTH, year: 2015 },
      referenceTime: REF_TIME,
      question: '感情婚恋和正缘如何？',
    });
    const minorLoveBlock = buildVedicTopicFocusBlock(minorRes.data, '感情婚恋和正缘如何？');
    assert.match(minorLoveBlock, /^【印占占事专轴·同伴人际】/u);
    assert.doesNotMatch(minorLoveBlock, /婚恋|配偶|伴侣|合婚|婚姻|(?<![第月])7宫\(|D9第7宫|火星煞|双盘合婚要点/u);

    const minorSynRes = await calculate('vedic', {
      birth: { ...BIRTH, year: 2015 },
      birth2: { ...BIRTH, year: 2016 },
      referenceTime: REF_TIME,
      question: '双方合婚磨合怎么样？',
    });
    const minorSynBlock = buildVedicTopicFocusBlock(minorSynRes.data, '双方合婚磨合怎么样？');
    assert.match(minorSynBlock, /^【印占占事专轴·同伴人际】/u);
    assert.doesNotMatch(minorSynBlock, /双盘合婚要点|婚恋|配偶|伴侣|合婚|婚姻|(?<![第月])7宫\(|D9第7宫|火星煞/u);

    const adultPromptMinorCue = buildVedicTopicFocusBlock(minorRes.data, '10岁儿童最近健康体质需要注意什么？');
    assert.match(adultPromptMinorCue, /非医疗诊断/u);
    assert.doesNotMatch(adultPromptMinorCue, /婚恋|配偶|伴侣|合婚|婚姻|(?<![第月])7宫\(|D9第7宫/u);

    const cueOnlyMinor = buildVedicTopicFocusBlock(synBiz.data, '未成年女孩未来感情与伴侣怎么看？');
    assert.match(cueOnlyMinor, /^【印占占事专轴·同伴人际】/u);
    assert.doesNotMatch(cueOnlyMinor, /双盘合婚要点|婚恋|配偶|伴侣|合婚|婚姻|(?<![第月])7宫\(|D9第7宫|火星煞/u);

    // 3. Gochara Vedha 对称豁免表（仅土日/月水 + 罗计互免；移除错误的日月互免）
    assert.deepEqual(VEDHA_MUTUAL_EXEMPTIONS, {
      sun: ['saturn'],
      moon: ['mercury'],
      mars: [],
      mercury: ['moon'],
      jupiter: [],
      venus: [],
      saturn: ['sun'],
      rahu: ['ketu'],
      ketu: ['rahu'],
    });

    // 4. Shadbala 保留日出后公历月主/年主契约，同时透传 Sankranti 入宫参考字段并保持 Kala 自洽
    const baseSbInput: ShadbalaInput = {
      planets: {
        sun: { lon: 10, speed: 1, dec: 0 },
        moon: { lon: 190, speed: 13.2, dec: 0 },
        mars: { lon: 298, speed: 0.524, dec: 0 },
        mercury: { lon: 18, speed: 1.1, dec: 0 },
        jupiter: { lon: 95, speed: 0.0831, dec: 0 },
        venus: { lon: 357, speed: 1.2, dec: 0 },
        saturn: { lon: 200, speed: 0.0335, dec: 0 },
      },
      navamshaSigns: { sun: 3, moon: 9, mars: 9, mercury: 0, jupiter: 3, venus: 11, saturn: 6 },
      ascendant: 100,
      midheaven: 10,
      julianDay: 2461206.0,
      longitude: 0,
      apparentSolarHour: 12,
      nodes: { rahu: 10, ketu: 190 },
      moonLatitude: 5,
      sankrantiLords: { masa: 'venus', varsha: 'saturn', masaIngressJd: 2461200, varshaIngressJd: 2461100 },
    };
    const sbSk = calculateShadbala(baseSbInput);
    assert.deepEqual(sbSk.sankrantiLords, baseSbInput.sankrantiLords);
    assert.equal(sbSk.ranking.find((r) => r.key === sbSk.lords.masa)!.details.kala.masa, 30);
    assert.equal(sbSk.ranking.find((r) => r.key === sbSk.lords.varsha)!.details.kala.varsha, 15);

    // 5. Yogini 首步未截断还原：与完整大运起点计算的 Antar 一致
    const natalJdUt = 2448027.0;
    const yPeriods = dashaTimeline(YOGINIS, yoginiYears, 'Dhanya', natalJdUt, 1.5, DAY_PER_DASHA_YEAR);
    const formattedY = formatYoginiTimeline(yPeriods, natalJdUt);
    const targetJdUt = natalJdUt + 0.8 * DAY_PER_DASHA_YEAR;
    const aux = computeAuxDashasAtJd({
      natalJdUt,
      targetJdUt,
      afterBirth: true,
      firstYogini: 'Dhanya',
      yoginiTimeline: formattedY,
      ashtApplicable: false,
      ashtStartLord: 'sun',
      ashtBalanceYears: null,
    });
    assert.equal(aux?.yogini.maha, 'Dhanya');
    // Dhanya (3y) elapsed at targetJdUt = (3 - 1.5) + 0.8 = 2.3y; subweights sum to 36 -> 2.3/3*36 = 27.6y (Dhanya3+Bhramari4+Bhadrika5+Ulka6+Siddha7+Sankata8=33 -> Sankata!)
    assert.equal(aux?.yogini.antar, 'Sankata');
  });
});

describe("vedic school algorithms", () => {
  const baseBirth = {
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

  test('V5-1. Jaimini 核心算子：7/8-Karaka、Karakamsha、AL/UL BPHS 例外修正与 Rashi Drishti', () => {
    // 1a. 穷举 12 宫主落点下的 AL 与 UL（含 1/7 宫落点取第 10 宫例外修正）
    const expectedAL = [10, 3, 5, 4, 9, 11, 10, 3, 5, 4, 9, 11];
    const expectedUL = [9, 2, 4, 3, 8, 10, 9, 2, 4, 3, 8, 10]; // 从 12 宫起算顺推 1/7 步例外
    for (let lagnaSign = 0; lagnaSign < 12; lagnaSign++) {
      for (let h = 1; h <= 12; h++) {
        // AL: 上升主（白羊=火星 / 通用以当前盘上升主定位）落第 h 宫
        const lagnaLordSign = (lagnaSign + h - 1) % 12;
        const gAL = Object.fromEntries(
          (['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const).map((k) => [
            k,
            { signIndex: lagnaLordSign, houseD1: h },
          ]),
        ) as Record<GrahaKey, { signIndex: number; houseD1: number }>;
        const al = calculateArudhaPada(1, lagnaSign, gAL);
        assert.equal(al.houseD1, expectedAL[h - 1], `AL lagna=${lagnaSign} lordHouse=${h}`);
        assert.equal(al.exceptionApplied, [1, 4, 7, 10].includes(h));

        // UL: 12 宫主落第 h 宫（注意 h=12 为距 12 宫第 1 步，h=6 为距 12 宫第 7 步）
        const twelfthLordSign = (lagnaSign + h - 1) % 12;
        const gUL = Object.fromEntries(
          (['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const).map((k) => [
            k,
            { signIndex: twelfthLordSign, houseD1: h },
          ]),
        ) as Record<GrahaKey, { signIndex: number; houseD1: number }>;
        const ul = calculateArudhaPada(12, lagnaSign, gUL);
        // expectedUL 按“距 12 宫第 1..12 步”索引；距 12 宫步距 stepFrom12 = (h - 12 + 12) % 12
        const stepIdxFrom12 = (h + 12 - 12) % 12;
        assert.equal(ul.houseD1, expectedUL[stepIdxFrom12], `UL lagna=${lagnaSign} h12LordHouse=${h}`);
        assert.equal(ul.exceptionApplied, [12, 3, 6, 9].includes(h));
      }
    }

    // 1b. Rashi Drishti 校验：本位/固定/变动
    assert.deepEqual(rashiDrishtiSigns(0), [4, 7, 10]); // 白羊(本位)不照邻固定金牛(1)
    assert.deepEqual(rashiDrishtiSigns(1), [3, 6, 9]);  // 金牛(固定)不照邻本位白羊(0)
    assert.deepEqual(rashiDrishtiSigns(2), [5, 8, 11]); // 双子(变动)互视其余三变动座

    // 1c. 7-Karaka vs 8-Karaka（罗睺 30 - deg 反超成为 8-Karaka AK）
    const rawGrahas = {
      sun: { lon: 25 },
      moon: { lon: 50 },
      mars: { lon: 78 },
      mercury: { lon: 105 },
      jupiter: { lon: 132 },
      venus: { lon: 159 },
      saturn: { lon: 184 },
      rahu: { lon: 211 }, // signDeg = 1°, 30 - 1 = 29° -> 8-Karaka AK!
      ketu: { lon: 31 },
    } as Record<GrahaKey, { lon: number }>;
    const makePlacement = (key: GrahaKey, lon: number) => {
      const signIndex = Math.floor(lon / 30);
      const d9SignIndex = locateNakshatraPada(lon).d9SignIndex;
      return {
        key,
        zhName: key,
        sanskritName: key,
        lon,
        signIndex,
        signZh: `${signIndex}`,
        signSanskrit: `${signIndex}`,
        signDeg: lon % 30,
        houseD1: signIndex + 1,
        retrograde: key === 'rahu' || key === 'ketu',
        speed: 1,
        nakshatra: { index: 0, sanskrit: 'Ashwini', zhCN: '马头宿', suyaoZh: '娄宿', pada: 1, lord: 'ketu' as GrahaKey, lordZh: '计都' },
        dignityState: 'neutral' as const,
        dignityZh: '平常落座',
        isCombust: false,
        isVargottama: signIndex === d9SignIndex,
        isPushkaraNavamsha: false,
        d9SignIndex,
        d9SignZh: `${d9SignIndex}`,
        d9House: d9SignIndex + 1,
        d10SignIndex: signIndex,
        d10SignZh: `${signIndex}`,
        d10House: signIndex + 1,
        kp: locateKpSubLord(lon),
      };
    };
    const grahas = Object.fromEntries(
      (Object.keys(rawGrahas) as GrahaKey[]).map((k) => [k, makePlacement(k, rawGrahas[k].lon)]),
    ) as Parameters<typeof buildJaiminiProfile>[1];
    const jaimini = buildJaiminiProfile(0, grahas, rawGrahas);
    assert.deepEqual(jaimini.charakarakas7.map((c) => [c.role, c.key]), [
      ['AK', 'sun'], ['AmK', 'moon'], ['BK', 'mars'], ['MK', 'mercury'], ['PK', 'jupiter'], ['GK', 'venus'], ['DK', 'saturn'],
    ]);
    assert.deepEqual(jaimini.charakarakas8.map((c) => [c.role, c.key]), [
      ['AK', 'rahu'], ['AmK', 'sun'], ['BK', 'moon'], ['MK', 'mars'], ['PiK', 'mercury'], ['PK', 'jupiter'], ['GK', 'venus'], ['DK', 'saturn'],
    ]);
    assert.equal(jaimini.eightKarakaDiffersFromSeven, true);
    assert.equal(jaimini.karakamsha.signIndex, grahas.sun.d9SignIndex);
    assert.equal(jaimini.karakamsha.houseFromD1Lagna, grahas.sun.d9SignIndex + 1);
  });

  test('V5-2. KP 1/249 宿分主表完备性与精确边界（含跨星座 249 分割与极区宫头回退）', async () => {
    assert.equal(KP_249_TABLE.length, 249);
    assert.equal(KP_249_TABLE[0]!.number, 1);
    assert.equal(KP_249_TABLE[0]!.startNinths, 0);
    assert.equal(KP_249_TABLE[248]!.number, 249);
    assert.equal(KP_249_TABLE[248]!.endNinths, 3240);
    for (let i = 1; i < KP_249_TABLE.length; i++) {
      assert.equal(KP_249_TABLE[i]!.number, i + 1);
      assert.equal(KP_249_TABLE[i]!.startNinths, KP_249_TABLE[i - 1]!.endNinths);
    }

    // 0° 白羊：1号 Aries / Ketu / Ketu / Ketu
    const k0 = locateKpSubLord(0);
    assert.equal(k0.kpNumber, 1);
    assert.equal(k0.signLord, 'mars');
    assert.equal(k0.starLord, 'ketu');
    assert.equal(k0.subLord, 'ketu');

    // 30° 处 Krittika 宿内 Rahu sub 被白羊/金牛界一分为二（#22 vs #23）
    const before30 = locateKpSubLord(29.9999);
    const at30 = locateKpSubLord(30);
    assert.equal(before30.kpNumber, 22);
    assert.equal(before30.signIndex, 0);
    assert.equal(before30.signLord, 'mars');
    assert.equal(before30.starLord, 'sun');
    assert.equal(before30.subLord, 'rahu');
    assert.equal(at30.kpNumber, 23);
    assert.equal(at30.signIndex, 1);
    assert.equal(at30.signLord, 'venus');
    assert.equal(at30.starLord, 'sun');
    assert.equal(at30.subLord, 'rahu');

    // 60° 恰好落在 Mrigashira 内土星→水星子主交界（不分裂）
    const before60 = locateKpSubLord(59.9999);
    const at60 = locateKpSubLord(60);
    assert.equal(before60.subLord, 'saturn');
    assert.equal(at60.subLord, 'mercury');
    assert.equal(at60.kpNumber - before60.kpNumber, 1);

    // 极区高纬（lat=75）自动安全回退到等宫宫头
    const polar = await calculate('vedic', {
      birth: { ...baseBirth, latitude: 75, longitude: 20 },
      referenceTime: '2026-06-15T12:00:00Z',
      question: '高纬度 KP 宫头与 Sub-Lord 测试',
      prompt: { schools: ['kp'] },
    });
    assert.equal(polar.data.kp.cuspSystem, 'equal_polar_fallback');
    assert.equal(polar.data.kp.cusps.length, 12);
  });

  test('V5-3. 全九曜 Gochara Vedha 表与土日/月水经典豁免、罗计互免及日月不互免', (t) => {
    const natalSigns = { sun: 0, moon: 0, mars: 0, mercury: 0, jupiter: 0, venus: 0, saturn: 0, rahu: 0, ketu: 0 };
    const natal = Object.fromEntries(
      Object.entries(natalSigns).map(([k, s]) => [k, { signIndex: s, lon: s * 30 + 5 }]),
    ) as Record<GrahaKey, { signIndex: number; lon: number }>;
    const ak = calculateAshtakavarga({ ...natalSigns, lagna: 0 });

    let mockLons: Record<GrahaKey, number> = {
      sun: 0, moon: 0, mars: 0, mercury: 0, jupiter: 0, venus: 0, saturn: 0, rahu: 0, ketu: 180,
    };
    const origLon = embeddedEphemeris.longitude.bind(embeddedEphemeris);
    t.mock.method(embeddedEphemeris, 'longitude', (body: string, jd: number, opts?: unknown) => {
      if (body === 'true_node' || body === 'mean_node') return mockLons.rahu;
      if (body in mockLons) return mockLons[body as GrahaKey];
      return origLon(body as never, jd, opts as never);
    });

    // 3a. 土日互不 Vedha，但日月不再互免：太阳过境第3宫(吉, Vedha=第9宫)
    // 仅土星落第9宫时不阻滞；月亮落第9宫须触发太阳 Vedha
    mockLons = {
      sun: 2 * 30 + 5,      // 3宫
      moon: 8 * 30 + 5,     // 9宫（日月不互免）
      saturn: 8 * 30 + 15,  // 9宫（土日互不 Vedha）
      mars: 0, mercury: 0, jupiter: 0, venus: 0, rahu: 0, ketu: 180,
    };
    let g = evaluateGochara(natal, 0, ak, { referenceTime: '2026-06-15T12:00:00Z' });
    assert.equal(g.planets.sun.isBeneficFromMoon, true);
    assert.equal(g.planets.sun.vedhaHouse, 9);
    assert.equal(g.planets.sun.vedhaActive, true);
    assert.deepEqual(g.planets.sun.vedhaPlanets, ['moon']);
    assert.equal(g.planets.sun.effectiveOutlook, 'mixed');

    // 火星落第9宫 -> 同时阻滞太阳（土星仍豁免）
    mockLons.mars = 8 * 30 + 20;
    g = evaluateGochara(natal, 0, ak, { referenceTime: '2026-06-15T12:00:00Z' });
    assert.equal(g.planets.sun.vedhaActive, true);
    assert.deepEqual(g.planets.sun.vedhaPlanets, ['moon', 'mars']);
    assert.equal(g.planets.sun.effectiveOutlook, 'mixed');

    // 3b. 月亮过境第1宫(吉, Vedha=第5宫)：水星豁免，太阳须触发阻滞
    mockLons = {
      sun: 4 * 30 + 5,      // 5宫（日月不互免）
      moon: 5,              // 1宫
      mercury: 4 * 30 + 10, // 5宫（月水互不 Vedha）
      mars: 0, jupiter: 0, venus: 0, saturn: 0, rahu: 0, ketu: 180,
    };
    g = evaluateGochara(natal, 0, ak, { referenceTime: '2026-06-15T12:00:00Z' });
    assert.equal(g.planets.moon.vedhaHouse, 5);
    assert.equal(g.planets.moon.vedhaActive, true);
    assert.deepEqual(g.planets.moon.vedhaPlanets, ['sun']);
    mockLons.jupiter = 4 * 30 + 20;
    g = evaluateGochara(natal, 0, ak, { referenceTime: '2026-06-15T12:00:00Z' });
    assert.equal(g.planets.moon.vedhaActive, true);
    assert.deepEqual(g.planets.moon.vedhaPlanets, ['sun', 'jupiter']);

    // 3c. 水星过境第2宫(吉, Vedha=第5宫)：月亮落第5宫不阻滞水星
    mockLons = {
      mercury: 1 * 30 + 5, // 2宫
      moon: 4 * 30 + 5,    // 5宫
      sun: 0, mars: 0, jupiter: 0, venus: 0, saturn: 0, rahu: 0, ketu: 180,
    };
    g = evaluateGochara(natal, 0, ak, { referenceTime: '2026-06-15T12:00:00Z' });
    assert.equal(g.planets.mercury.vedhaHouse, 5);
    assert.equal(g.planets.mercury.vedhaActive, false);

    // 3d. 罗睺过境第11宫(吉, Vedha=第5宫)，计都恒在第5宫但不应阻滞罗睺
    mockLons = {
      rahu: 10 * 30 + 5, // 11宫（计都对应在 5 宫）
      sun: 0, moon: 0, mars: 0, mercury: 0, jupiter: 0, venus: 0, saturn: 0, ketu: 4 * 30 + 5,
    };
    g = evaluateGochara(natal, 0, ak, { referenceTime: '2026-06-15T12:00:00Z' });
    assert.equal(g.planets.rahu.houseFromMoon, 11);
    assert.equal(g.planets.rahu.vedhaHouse, 5);
    assert.equal(g.planets.rahu.vedhaActive, false);

    // 3e. 九曜吉过境表完整性校验
    assert.deepEqual(Object.keys(GOCHARA_VEDHA_TABLES).sort(), ['jupiter', 'ketu', 'mars', 'mercury', 'moon', 'rahu', 'saturn', 'sun', 'venus']);
    assert.deepEqual(GOCHARA_VEDHA_TABLES.venus, { 1: 8, 2: 7, 3: 1, 4: 10, 5: 9, 8: 5, 9: 11, 11: 6, 12: 3 });
    assert.deepEqual(GOCHARA_VEDHA_TABLES.mercury, { 2: 5, 4: 3, 6: 9, 8: 1, 10: 8, 11: 12 });
  });

  test('V5-4. 端到端接线：16分盘（含D20/D27/D40/D45按需呈现）、功能吉凶、KP/Jaimini/Vedha 提示词与 brief < 0.72 门禁', async () => {
    const res = await calculate('vedic', {
      birth: baseBirth,
      referenceTime: '2026-06-15T12:00:00Z',
      question: '我的灵性修行、体能健康与母系父系福泽如何？',
      prompt: { schools: ['kp', 'jaimini'] },
    });

    // 全 16 分盘与 V4 LagnaFunctionalRoles
    assert.equal(Object.keys(res.data.vargas).length, SHODASHAVARGA_DIVISIONS.length);
    for (const div of SHODASHAVARGA_DIVISIONS) {
      assert.ok(res.data.vargas[`d${div}`]);
    }
    assert.deepEqual(res.data.lagnaFunctionalRoles, evaluateLagnaFunctionalRoles(res.data.lagna.signIndex));
    assert.ok(res.data.jaimini.arudhaLagna.signZh);
    assert.ok(res.data.jaimini.upapadaLagna.signZh);
    assert.equal(res.data.kp.cusps.length, 12);
    assert.equal(res.data.kp.cuspSystem, 'placidus');
    assert.equal(res.data.grahas.sun.kp.subLord, res.data.kp.grahas.sun.subLord);
    assert.ok(res.data.gochara.planets.sun && res.data.gochara.planets.ketu);

    // 提示词包含：月相历元、D20/D27/D40/D45、功能吉凶、KP Sub-Lord、AL/UL/Karakamsha、全九曜 Vedha
    assert.match(res.prompt.text, /月相历元：/u);
    assert.match(res.prompt.text, /D20二十分盘/u);
    assert.match(res.prompt.text, /D27二十七分盘/u);
    assert.match(res.prompt.text, /D40四十分盘/u);
    assert.match(res.prompt.text, /D45四十五分盘/u);
    assert.match(res.prompt.text, /功能吉星：.*死穴主\(Maraka\)：/u);
    assert.match(res.prompt.text, /KP 1\/249 宿分主/u);
    assert.match(res.prompt.text, /分主[^\n]+KP\d+/u);
    assert.match(res.prompt.text, /AL .*UL /u);
    assert.match(res.prompt.text, /全九曜月宫过境Vedha：/u);

    // brief < 0.72 门禁（对默认/双人/带流派经典均达标）
    for (const input of [
      webExamples.vedic,
      { ...webExamples.vedic, currentTime: '2025-01-01T00:00:00Z', prompt: { schools: ['parashari', 'timing', 'kp', 'jaimini'], includeClassics: true } },
      { birth: baseBirth, referenceTime: '2026-06-15T12:00:00Z', question: '灵性修行与体能健康如何？' },
    ]) {
      const out = await calculate('vedic', input, { promptGuidance: { enableContract: true, replyStyle: 'standard' } });
      const std = distillPromptForUser(out.prompt.text, { includeClassics: false });
      const brief = distillPromptForBrief(out.prompt.text);
      const ratio = brief.length / std.length;
      assert.ok(ratio < 0.72, `vedic brief/std ratio=${ratio.toFixed(4)} >= 0.72`);
    }

    // reprompt 防篡改快照校验依然严格有效
    const saved = JSON.parse(JSON.stringify(res));
    const followUp = await reprompt({ method: 'vedic', result: saved, question: 'AL 与 UL 如何看事业与婚姻？' });
    assert.match(followUp.prompt.text, /KP 1\/249 宿分主/u);
    saved.data.kp.lagna.kpNumber += 1;
    await assert.rejects(() => reprompt({ method: 'vedic', result: saved, question: '追问' }), /不一致/);
  });
});

describe("vedic strength and yogas", () => {
  const birth = {
    year: 1990, month: 7, day: 5, hour: 9, minute: 30, latitude: 39.9042, longitude: 116.4074, timezone: 8,
  };
  const referenceTime = '2026-06-15T12:00:00Z';
  const jd = (iso: string) => Date.parse(iso) / 86_400_000 + 2_440_587.5;

  function strengthInput(longitudes: Partial<Record<AshtakavargaPlanet, number>> = {}): ShadbalaInput {
    const lons = { sun: 10, moon: 190, mars: 298, mercury: 18, jupiter: 95, venus: 357, saturn: 200, ...longitudes };
    const planets = Object.fromEntries(ASHTAKAVARGA_PLANETS.map((key) => [key, { lon: lons[key], speed: 1, dec: 0 }])) as ShadbalaInput['planets'];
    const navamshaSigns = Object.fromEntries(ASHTAKAVARGA_PLANETS.map((key) => [key, varga(lons[key], 9).sign_index])) as ShadbalaInput['navamshaSigns'];
    return { planets, navamshaSigns, ascendant: 100, midheaven: 10, julianDay: jd(referenceTime),
      longitude: 0, apparentSolarHour: 12, nodes: { rahu: 10, ketu: 190 }, moonLatitude: 5 };
  }

  const score = (result: ReturnType<typeof calculateShadbala>, key: AshtakavargaPlanet) =>
    result.ranking.find((entry) => entry.key === key)!;

  test('六力总和、Rupa 换算、传统门槛、自然力顺次与角分极值', () => {
    const peak = calculateShadbala(strengthInput({ moon: 33, mercury: 165 }));
    const fall = calculateShadbala(strengthInput({ sun: 190, moon: 213, mars: 118, mercury: 345,
      jupiter: 275, venus: 177, saturn: 20 }));
    const quarter = calculateShadbala(strengthInput({ sun: 100 }));
    const minima = [390, 360, 300, 420, 390, 330, 300];
    const natural = [60, 51.43, 17.14, 25.71, 34.29, 42.86, 8.57];
    assert.equal(peak.ranking.length, 7);
    assert.equal(peak.strongest, peak.ranking[0].key);
    assert.equal(peak.weakest, peak.ranking[6].key);
    for (const [i, key] of ASHTAKAVARGA_PLANETS.entries()) {
      const item = score(peak, key);
      assert.equal(item.minimumVirupas, minima[i]);
      assert.equal(item.meetsMinimum, item.totalVirupas >= minima[i]);
      assert.equal(item.totalRupas, item.totalVirupas / 60);
      assert.equal(item.totalVirupas, Object.values(item.components).reduce((sum, n) => sum + n, 0));
      assert.equal(item.components.sthana, Object.values(item.details.sthana).reduce((sum, n) => sum + n, 0));
      assert.equal(item.components.kala, Object.values(item.details.kala).reduce((sum, n) => sum + n, 0));
      assert.deepEqual(Object.keys(item.details.saptavargajaByVarga), ['d1', 'd2', 'd3', 'd7', 'd9', 'd12', 'd30']);
      assert.equal(item.details.sthana.saptavargaja, Object.values(item.details.saptavargajaByVarga).reduce((sum, n) => sum + n, 0));
      assert.equal(Number(item.components.naisargika.toFixed(2)), natural[i]);
      assert.equal(item.details.sthana.uchcha, 60);
      assert.equal(score(fall, key).details.sthana.uchcha, 0);
      assert.ok(item.components.dig >= 0 && item.components.dig <= 60);
    }
    peak.ranking.forEach((item, index, arr) => {
      assert.equal(item.rank, index + 1);
      if (index) assert.ok(arr[index - 1].totalVirupas >= item.totalVirupas);
    });
    const leoSun = strengthInput({ sun: 125 });
    assert.equal(score(calculateShadbala(leoSun), 'sun').details.saptavargajaByVarga.d1, 45);
    assert.equal(score(calculateShadbala({ ...leoSun, navamshaSigns: { ...leoSun.navamshaSigns, sun: 4 } }), 'sun').details.saptavargajaByVarga.d9, 30);
    assert.equal(score(peak, 'sun').components.dig, 60);
    assert.equal(score(fall, 'sun').components.dig, 0);
    assert.equal(score(quarter, 'sun').components.dig, 30);
    const angular = calculateShadbala(strengthInput({ sun: 100, moon: 190, mars: 280, mercury: 100,
      jupiter: 100, venus: 190, saturn: 280 }));
    assert.equal(score(angular, 'mercury').components.dig, 60);
    assert.equal(score(angular, 'jupiter').components.dig, 60);
    assert.equal(score(angular, 'venus').components.dig, 60);
    assert.equal(score(angular, 'moon').components.dig, 60);
    assert.equal(score(angular, 'saturn').components.dig, 60);
    assert.equal(score(quarter, 'sun').details.sthana.kendradi, 60);
    assert.equal(score(calculateShadbala(strengthInput({ sun: 130 })), 'sun').details.sthana.kendradi, 30);
    assert.equal(score(calculateShadbala(strengthInput({ sun: 160 })), 'sun').details.sthana.kendradi, 15);
    // BPHS 27.4: the Moon receives Drekkana Bala in the third decanate.
    assert.equal(score(peak, 'moon').details.sthana.drekkana, 0);
    assert.equal(score(calculateShadbala(strengthInput({ moon: 52 })), 'moon').details.sthana.drekkana, 15);
  });

  test('时主、朔望、昼夜、留逆与吉凶凝视可独立复算', () => {
    const input = strengthInput();
    const full = calculateShadbala(input);
    const dark = calculateShadbala({ ...strengthInput({ moon: 10 }), apparentSolarHour: 0 });
    assert.deepEqual(full.lords, { vara: 'moon', hora: 'mercury', masa: 'moon', varsha: 'jupiter' });
    const beforeDawn = calculateShadbala({ ...input, julianDay: jd('2026-06-15T02:00:00Z') });
    assert.equal(beforeDawn.lords.vara, 'sun');
    assert.equal(score(full, 'sun').details.kala.natonnata, 60);
    assert.equal(score(dark, 'sun').details.kala.natonnata, 0);
    assert.equal(score(dark, 'mars').details.kala.natonnata, 60);
    assert.equal(score(dark, 'mercury').details.kala.natonnata, 60);
    assert.equal(score(full, 'moon').components.chesta, 60);
    assert.equal(score(dark, 'moon').components.chesta, 0);
    assert.equal(score(full, 'sun').components.chesta, score(full, 'sun').details.kala.ayana);
    assert.equal(score(full, 'jupiter').details.kala.paksha, 60);
    assert.equal(score(full, 'saturn').details.kala.paksha, 0);
    assert.equal(score(dark, 'saturn').details.kala.paksha, 60);
    assert.equal(calculateShadbala(strengthInput({ moon: 220 })).phase.waxing, false);
    assert.equal(calculateShadbala(strengthInput({ mercury: 50 })).phase.mercuryBenefic, true);
    assert.equal(full.phase.mercuryBenefic, false);
    const marsAtSpeed = (speed: number) => score(calculateShadbala({
      ...input, planets: { ...input.planets, mars: { ...input.planets.mars, speed } },
    }), 'mars');
    assert.equal(marsAtSpeed(0).details.motion, 'stationary');
    assert.equal(marsAtSpeed(0).components.chesta, 15);
    // BPHS Ch.27 v.21–25 Ashtagati fixed table: vakra 60, anuvakra 30, vikala 15, manda 30, mandatara 15, sama 7.5, chara 45, atichara 30
    assert.equal(marsAtSpeed(0.524).components.chesta, 7.5);
    assert.equal(marsAtSpeed(0.524 * 0.2).components.chesta, 15);
    assert.equal(marsAtSpeed(0.524 * 0.6).components.chesta, 30);
    assert.equal(marsAtSpeed(0.524 * 1.3).components.chesta, 45);
    assert.equal(marsAtSpeed(0.524 * 1.8).components.chesta, 30);
    assert.equal(marsAtSpeed(-0.524 * 0.2).components.chesta, 30);
    assert.equal(marsAtSpeed(-0.524).components.chesta, 60);
    const sunWith = (longitudes: Partial<Record<AshtakavargaPlanet, number>>) =>
      score(calculateShadbala(strengthInput(longitudes)), 'sun').components.drik;
    assert.equal(sunWith({ jupiter: 190 }) - sunWith({ jupiter: 10 }), 15);
    assert.equal(sunWith({ saturn: 190 }) - sunWith({ saturn: 10 }), -15);
    const syzygy = strengthInput({ moon: 10 });
    const eclipsed = calculateShadbala({ ...syzygy, moonLatitude: 0 });
    assert.deepEqual(eclipsed.phase.eclipse, { kind: 'solar', node: 'rahu' });
    assert.equal(score(eclipsed, 'sun').components.drik, score(dark, 'sun').components.drik - 15);
    assert.deepEqual(calculateShadbala({ ...input, moonLatitude: 0 }).phase.eclipse, { kind: 'lunar', node: 'ketu' });
  });

  const defaultSigns = { sun: 4, moon: 2, mars: 0, mercury: 5, jupiter: 8, venus: 6, saturn: 10, rahu: 3, ketu: 9 };
  function yogaChart(signs: Partial<Record<GrahaKey, number>>, overrides: Partial<Record<GrahaKey, Partial<YogaPlacement>>> = {}) {
    return Object.fromEntries(Object.entries({ ...defaultSigns, ...signs }).map(([key, signIndex]) => {
      const override = overrides[key as GrahaKey];
      const lon = override?.lon ?? signIndex * 30 + 12;
      return [key, { lon, signIndex, d9SignIndex: varga(lon, 9).sign_index, isCombust: false, ...override }];
    })) as Record<GrahaKey, YogaPlacement>;
  }
  // 手工格局没有食相接触，按明月自然吉星（距日 72°–288°）及水星同宫受克判定。
  const yogaPhase = (chart: ReturnType<typeof yogaChart>) => {
    const elongation = (chart.moon.lon - chart.sun.lon + 360) % 360;
    const waxing = elongation < 180;
    const moonBenefic = elongation >= 72 && elongation <= 288;
    const malefics = [chart.sun, chart.mars, chart.saturn, ...(!moonBenefic ? [chart.moon] : [])];
    return { waxing, moonBenefic, mercuryBenefic: malefics.every(p => p.signIndex !== chart.mercury.signIndex) };
  };
  const item = (id: string, chart: ReturnType<typeof yogaChart>, asc = 0) =>
    evaluateClassicalYogas(asc, chart, yogaPhase(chart)).find((yoga) => yoga.id === id)!;

  test('象狮格的唯一吉星若为月亮，按明月区间 72°–288° 严格区分（1° 新月凶、181° 满月吉）', () => {
    const placements = { moon: 2, jupiter: 8, venus: 7, mercury: 5 };
    // moon=72°: sun=71° -> elongation 1° (dark new Moon -> malefic)
    assert.equal(item('gajakesari', yogaChart({ ...placements }, { sun: { lon: 71, signIndex: 2 } })).present, false);
    // sun=42° -> elongation 30° (waxing crescent -> still dark/malefic)
    assert.equal(item('gajakesari', yogaChart({ ...placements, sun: 1 })).present, false);
    // sun=102° -> elongation 330° (dark waning -> malefic)
    assert.equal(item('gajakesari', yogaChart({ ...placements, sun: 3 })).present, false);
    // sun=251° -> elongation 181° (waning just past Full Moon -> bright/benefic)
    assert.equal(item('gajakesari', yogaChart({ ...placements }, { sun: { lon: 251, signIndex: 8 } })).present, true);
    // exact 72° / 288° boundaries
    assert.equal(item('gajakesari', yogaChart({ ...placements }, { sun: { lon: 0, signIndex: 0 } })).present, true);
    assert.equal(item('gajakesari', yogaChart({ ...placements }, { sun: { lon: 144, signIndex: 4 } })).present, true);
    assert.equal(item('gajakesari', yogaChart({ ...placements }, { sun: { lon: 0.1, signIndex: 0 } })).present, false);
    assert.equal(item('gajakesari', yogaChart({ ...placements }, { sun: { lon: 143.9, signIndex: 4 } })).present, false);
  });

  test('五大伟人格分别核对尊贵与四正，支持仅从月亮成立', () => {
    for (const key of ['mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const) {
      const sign = GRAHA_DIGNITY_RULES[key].exaltation.sign;
      const id = `mahapurusha_${key}`;
      const lunar = item(id, yogaChart({ [key]: sign, moon: (sign + 3) % 12 }), (sign + 1) % 12);
      assert.equal(lunar.present, true, key);
      assert.deepEqual(lunar.triggers[0].planets, [key]);
      assert.deepEqual(lunar.triggers[0].houses, [12]);
      assert.equal(lunar.triggers[0].fromMoon, 10);
      assert.equal(item(id, yogaChart({ [key]: sign, moon: (sign + 1) % 12 }), (sign + 1) % 12).present, false);
      const fall = GRAHA_DIGNITY_RULES[key].debilitation.sign;
      assert.equal(item(id, yogaChart({ [key]: fall, moon: fall }), fall).present, false);
    }
    assert.equal(item('mahapurusha_mars', yogaChart({ mars: 0 })).triggers[0].rule, 'own_sign_kendra');
  });

  test('王侯格命中会合、互容、双向全照、全吉主星，并保留落陷与日灼反证', () => {
    const check = (chart: ReturnType<typeof yogaChart>, rule: string) => {
      const yoga = item('raja_yoga', chart);
      assert.ok(yoga.triggers.some((trigger) => trigger.rule === rule && trigger.lordships?.join() === '10,9'));
      return yoga;
    };
    check(yogaChart({ jupiter: 8, saturn: 8 }), 'conjunction');
    const exchange = check(yogaChart({ jupiter: 9, saturn: 8, sun: 8 }, { saturn: { isCombust: true } }), 'exchange');
    assert.equal(exchange.status, 'weakened');
    assert.ok(exchange.counterevidence.some((note) => note.planet === 'jupiter' && note.code === 'debilitation'));
    assert.ok(exchange.counterevidence.some((note) => note.planet === 'saturn' && note.code === 'deep_combustion'));
    check(yogaChart({ jupiter: 3, saturn: 9 }), 'mutual_full_aspect');
    assert.ok(item('raja_yoga', yogaChart({}), 1).triggers.some(({ rule, planets, lordships }) =>
      rule === 'yogakaraka' && planets.join() === 'saturn' && lordships?.join() === '10,9'));
    const none = item('raja_yoga', yogaChart({ sun: 5, moon: 3, mars: 8, mercury: 9, jupiter: 11, venus: 4, saturn: 6 }));
    assert.equal(none.present, false);
  });

  test('财富格连结财宫与一、五、九宫，单独财宫主无联结时缺格', () => {
    const exchange = item('dhana_yoga', yogaChart({ venus: 0, mars: 1 }));
    assert.ok(exchange.triggers.some(({ rule, lordships }) => rule === 'exchange' && lordships?.join() === '2,1'));
    const joined = item('dhana_yoga', yogaChart({ sun: 4, venus: 4 }));
    assert.ok(joined.triggers.some(({ rule, lordships }) => rule === 'conjunction' && lordships?.join() === '2,5'));
    const none = item('dhana_yoga', yogaChart({ sun: 0, moon: 3, mars: 2, mercury: 8, jupiter: 2, venus: 1, saturn: 4 }));
    assert.equal(none.present, false);
  });

  test('象狮格支持双起算点并区分未成格与受压制，水日同座保留深灼反证', () => {
    // BPHS 36.3 requires benefic support and excludes Jupiter in an enemy's sign.
    assert.equal(item('gajakesari', yogaChart({ jupiter: 8, moon: 2, venus: 2 })).present, true);
    const enemySign = item('gajakesari', yogaChart({ jupiter: 5, moon: 2, venus: 11 }));
    assert.equal(enemySign.present, false);
    assert.equal(enemySign.counterevidence[0].code, 'enemy_sign');
    assert.equal(item('gajakesari', yogaChart({ jupiter: 3, moon: 2, venus: 9 })).present, true);
    assert.equal(item('gajakesari', yogaChart({ jupiter: 5, moon: 1 })).status, 'absent');
    const suppressed = item('gajakesari', yogaChart({ jupiter: 3, sun: 3, venus: 9 }, { jupiter: { isCombust: true } }));
    assert.equal(suppressed.present, false);
    assert.equal(suppressed.status, 'suppressed');
    assert.equal(suppressed.counterevidence[0].code, 'deep_combustion');
    const conjunction = item('budha_aditya', yogaChart({ sun: 1, mercury: 1 }, { mercury: { lon: 43, isCombust: true } }));
    assert.equal(conjunction.present, true);
    assert.equal(conjunction.counterevidence[0].code, 'deep_combustion');
    assert.equal(item('budha_aditya', yogaChart({ sun: 1, mercury: 2 })).present, false);
  });

  test('逆转王侯格列齐三型，涵盖跨凶宫与本宫归位', () => {
    const hit = item('viparita_raja', yogaChart({ mercury: 7, mars: 11, jupiter: 5 }));
    assert.equal(hit.type, '转化');
    assert.deepEqual(hit.triggers.map(({ rule, lordships, houses }) => [rule, lordships, houses]), [
      ['harsha', [6], [8]], ['sarala', [8], [12]], ['vimala', [12], [6]],
    ]);
    const own = item('viparita_raja', yogaChart({ mercury: 5, mars: 7, jupiter: 11 }));
    assert.equal(own.present, true);
    assert.match(own.evidence, /本宫归位/);
    assert.equal(item('viparita_raja', yogaChart({ mercury: 0, mars: 1, jupiter: 2 })).present, false);
  });

  test('月亮四正的火木土金水五曜均可解除孤月格', () => {
    const signs = { sun: 4, moon: 1, mars: 5, mercury: 5, jupiter: 5, venus: 5, saturn: 5, rahu: 7, ketu: 1 };
    const isolated = item('kemadruma', yogaChart(signs));
    assert.ok('cancelled' in isolated);
    assert.equal(isolated.present, true);
    assert.equal(isolated.cancelled, false);
    for (const planet of ['mars', 'mercury', 'jupiter', 'venus', 'saturn'] as const) {
      const result = item('kemadruma', yogaChart({ ...signs, [planet]: 4 }));
      assert.ok('cancelled' in result);
      assert.equal(result.cancelled, true, planet);
      assert.equal(result.status, 'suppressed', planet);
      assert.equal(result.counterevidence[0].code, 'kemadruma_cancellation');
    }
  });

  test('落陷解救区分座主、该座曜升星、D9 曜升及同座仍落陷', () => {
    const falling = { mercury: 11, jupiter: 1, venus: 4 };
    const none = item('neechabhanga_raja', yogaChart(falling));
    assert.equal(none.present, false);
    assert.match(none.evidence, /水星.*落陷且未命中解救条件/);
    const ruler = item('neechabhanga_raja', yogaChart({ ...falling, jupiter: 0 }));
    assert.deepEqual(ruler.triggers.map(({ rule, planets }) => [rule, planets]), [['rescuer_in_kendra', ['mercury', 'jupiter']]]);
    const exaltationLord = item('neechabhanga_raja', yogaChart({ ...falling, venus: 2 }));
    assert.equal(exaltationLord.triggers[0].fromMoon, 1);
    assert.deepEqual(exaltationLord.triggers[0].planets, ['mercury', 'venus']);
    const d9 = item('neechabhanga_raja', yogaChart(falling, { mercury: { lon: 338 } }));
    assert.equal(d9.triggers[0].rule, 'navamsha_exaltation');
    const repeatedFall = item('neechabhanga_raja', yogaChart(falling, { mercury: { lon: 358 } }));
    assert.equal(repeatedFall.triggers[0].rule, 'vargottama');
    assert.equal(repeatedFall.status, 'weakened');
    assert.equal(repeatedFall.counterevidence[0].code, 'vargottama_debilitation');
    assert.equal(item('neechabhanga_raja', yogaChart({})).present, false);
  });

  test('落陷太阳可由在上升和月亮四正的曜升座主火星解救', () => {
    const chart = yogaChart({ sun: 6, moon: 0, mars: 9, mercury: 6, jupiter: 5, venus: 1, saturn: 1, rahu: 2, ketu: 8 }, {
      sun: { lon: 184 }, moon: { lon: 4 }, mars: { lon: 274 }, mercury: { lon: 200 }, jupiter: { lon: 154 },
      venus: { lon: 34 }, saturn: { lon: 34 }, rahu: { lon: 64 }, ketu: { lon: 244 },
    });
    const rescue = item('neechabhanga_raja', chart);
    assert.equal(rescue.present, true);
    assert.equal(rescue.triggers.length, 1);
    const [trigger] = rescue.triggers;
    assert.deepEqual(trigger.planets, ['sun', 'mars']);
    assert.deepEqual(trigger.houses, [7, 10]);
    assert.equal(trigger.fromMoon, 10);
    assert.match(trigger.evidence, /曜升座主火星/);
  });

  test("印占公开排盘、提示词与合参同步核对六力、格局和同座", async () => {
    const payload = { birth, referenceTime, question: '事业与传统格局' };
    const result = await calculate('vedic', payload);
    const { data } = result;
    const placements = [data.lagna, ...Object.values(data.grahas)];
    assert.equal(data.vargottama.lagna, true);
    assert.ok(data.vargottama.matches.some(({ key, dignityState }) => key === 'moon' && dignityState === 'debilitated'));
    assert.deepEqual(data.vargottama.matches.map(({ key }) => key),
      placements.filter(({ signIndex, d9SignIndex }) => signIndex === d9SignIndex).map(({ key }) => key));
    for (const placement of placements) {
      assert.equal(placement.isVargottama, placement.signIndex === placement.d9SignIndex);
    }
    const entry: HecanComputedEntry = { result, systemId: 'vedic', payload };
    const depth = extractVedicDepth(data);
    const card = buildEvidenceCard('vedic', entry);
    const matrix = buildCrossTopicMatrix(['vedic', 'bazi'], {
      vedic: entry, bazi: { systemId: 'bazi', result: { data: { chart: { pillars: {}, usefulGod: {} } } }, payload: {} },
    }, 'shiye');
    const { strongest, weakest } = data.shadbala;
    assert.ok(depth.shadbala.includes(`最强 ${GRAHA_NAMES[strongest].zh}`));
    assert.ok(depth.shadbala.includes(`最弱 ${GRAHA_NAMES[weakest].zh}`));
    for (const evidence of [depth.shadbala, depth.vargottama]) {
      assert.ok(card.includes(evidence));
      assert.ok(matrix.includes(evidence));
    }
    for (const yoga of ['Raja Yoga', 'Malavya Yoga', 'Neechabhanga Raja Yoga']) assert.ok(card.includes(yoga));
    assert.match(card, /反证.*同座仅作条件性缓解/);
    assert.match(matrix, /重点格局.*Neechabhanga/);
    assert.match(result.prompt.text, /七曜六力/);
    assert.match(result.prompt.text, /Vargottama：上升狮子座、月亮天蝎座（同座仍落陷）/);
  });

  function makeShadbalaInput(overrides: Partial<ShadbalaInput> = {}): ShadbalaInput {
    return {
      planets: {
        sun: { lon: 10, speed: 1, dec: 4 },
        moon: { lon: 10, speed: 13.2, dec: 4 },
        mars: { lon: 40, speed: 0.524, dec: 12 },
        mercury: { lon: 20, speed: 1.1, dec: 8 },
        jupiter: { lon: 70, speed: 0.0831, dec: 18 },
        venus: { lon: 350, speed: 1.2, dec: -4 },
        saturn: { lon: 300, speed: 0.0335, dec: -15 },
      },
      navamshaSigns: { sun: 3, moon: 3, mars: 1, mercury: 4, jupiter: 9, venus: 8, saturn: 10 },
      ascendant: 0,
      midheaven: 270,
      julianDay: 2460409.2625,
      longitude: 0,
      apparentSolarHour: 18,
      nodes: { rahu: 10, ketu: 190 },
      moonLatitude: 0,
      solarArc: null,
      eclipseAtBirth: null,
      ...overrides,
    };
  }

  const drikOf = (result: ReturnType<typeof calculateShadbala>, planet: AshtakavargaPlanet) =>
    result.ranking.find((entry) => entry.key === planet)!.components.drik;

  test('Shadbala 食相扣分只作用在受食曜（日食仅扣太阳，月食仅扣月亮）', () => {
    const solarBaseInput = makeShadbalaInput({ eclipseAtBirth: null });
    const solarBase = calculateShadbala(solarBaseInput);
    const solarEclipse = calculateShadbala({ ...solarBaseInput, eclipseAtBirth: 'solar' });
    assert.equal(drikOf(solarEclipse, 'sun'), drikOf(solarBase, 'sun') - 15);
    assert.ok(Math.abs(drikOf(solarEclipse, 'moon') - drikOf(solarBase, 'moon')) <= 1e-12);

    const lunarBaseInput = makeShadbalaInput({
      planets: {
        ...makeShadbalaInput().planets,
        moon: { lon: 190, speed: 13.2, dec: -4 },
      },
      navamshaSigns: { sun: 3, moon: 9, mars: 1, mercury: 4, jupiter: 9, venus: 8, saturn: 10 },
      apparentSolarHour: 0,
      eclipseAtBirth: null,
    });
    const lunarBase = calculateShadbala(lunarBaseInput);
    const lunarEclipse = calculateShadbala({ ...lunarBaseInput, eclipseAtBirth: 'lunar' });
    assert.equal(drikOf(lunarEclipse, 'moon'), drikOf(lunarBase, 'moon') - 15);
    assert.ok(Math.abs(drikOf(lunarEclipse, 'sun') - drikOf(lunarBase, 'sun')) <= 1e-12);
  });

  test('2024-04-08 日全食真实印占盘中月亮相位力不再被误扣 15 Virupas', async () => {
    const iso = '2024-04-08T18:18:00Z';
    const res = await calculate('vedic', {
      birth: { year: 2024, month: 4, day: 8, hour: 18, minute: 18, second: 0, latitude: 0, longitude: 0, timezone: 0 },
      question: '日全食印占六力核对',
      referenceTime: '2026-06-15T12:00:00Z',
    });
    assert.equal(res.data.shadbala.phase.eclipse?.kind, 'solar');

    const jdUt = Date.parse(iso) / 86_400_000 + 2_440_587.5;
    const chart = embeddedEphemeris.chartAt(jdUt, 0, 0, {
      houseSystem: 'whole_sign',
      zodiac: 'sidereal:lahiri',
      aspects: {},
    });
    const navamshaSigns = Object.fromEntries(
      ASHTAKAVARGA_PLANETS.map((k) => [k, res.data.grahas[k].d9SignIndex]),
    ) as Record<AshtakavargaPlanet, number>;
    const apparentSolarHour = ((((gast(embeddedEphemeris.data, jdUt) / DEG - chart.bodies.sun.ra + 180) % 360) + 360) % 360) / 15;
    const withoutEclipse = calculateShadbala({
      planets: chart.bodies,
      navamshaSigns,
      ascendant: chart.angles.asc,
      midheaven: chart.angles.mc,
      julianDay: jdUt,
      longitude: 0,
      apparentSolarHour,
      nodes: { rahu: res.data.grahas.rahu.lon, ketu: res.data.grahas.ketu.lon },
      moonLatitude: chart.bodies.moon.lat,
      solarArc: solarDayNightArc(embeddedEphemeris, jdUt, 0, 0),
      eclipseAtBirth: null,
    });

    assert.ok(Math.abs(drikOf(res.data.shadbala, 'moon') - drikOf(withoutEclipse, 'moon')) <= 1e-12);
    assert.ok(Math.abs(drikOf(res.data.shadbala, 'sun') - (drikOf(withoutEclipse, 'sun') - 15)) <= 1e-12);
  });

  test('印占 Panchanga 五要素与 Pushkara Navamsha 二十四吉格精确校验', () => {
    // 1. Panchanga: Nitya Yoga = floor((Sun + Moon) / 13°20') + 1; Karana 60 半月相（4固定+7循环）
    const p0 = computeVedicPanchanga(0, 1, 'sun'); // elong=1°, sum=1°
    assert.equal(p0.vara.lord, 'sun');
    assert.equal(p0.tithi.number, 1);
    assert.equal(p0.tithi.paksha, 'shukla');
    assert.equal(p0.tithi.sanskrit, 'Pratipada');
    assert.equal(p0.nityaYoga.number, 1);
    assert.equal(p0.nityaYoga.sanskrit, 'Vishkambha');
    assert.equal(p0.karana.number, 1);
    assert.equal(p0.karana.sanskrit, 'Kimstughna');
    assert.equal(p0.karana.kind, 'fixed');

    // Shukla Pratipada 2nd half (elong=7°): Bava (movable #0)
    assert.equal(computeVedicPanchanga(10, 17, 'moon').karana.sanskrit, 'Bava');
    // Shukla Purnima 1st half (elong=170°, tithi=15): Vishti (movable #6)
    const pFull = computeVedicPanchanga(0, 170, 'jupiter');
    assert.equal(pFull.tithi.number, 15);
    assert.equal(pFull.tithi.sanskrit, 'Purnima');
    assert.equal(pFull.karana.sanskrit, 'Vishti');
    // Amavasya 30th tithi (elong=345° -> Shakuni, 350° -> Chatushpada, 358° -> Naga)
    assert.equal(computeVedicPanchanga(0, 345, 'saturn').karana.sanskrit, 'Shakuni');
    assert.equal(computeVedicPanchanga(0, 350, 'saturn').karana.sanskrit, 'Chatushpada');
    const pNew = computeVedicPanchanga(0, 358, 'saturn');
    assert.equal(pNew.tithi.number, 30);
    assert.equal(pNew.tithi.sanskrit, 'Amavasya');
    assert.equal(pNew.karana.sanskrit, 'Naga');
    assert.equal(pNew.karana.kind, 'fixed');

    // Nitya Yoga 27th boundary: sum = 359° -> #27 Vaidhriti; sum = 40/3° -> #2 Priti
    assert.equal(computeVedicPanchanga(180, 179, 'mars').nityaYoga.number, 27);
    assert.equal(computeVedicPanchanga(180, 179, 'mars').nityaYoga.sanskrit, 'Vaidhriti');
    assert.equal(computeVedicPanchanga(0, 40 / 3, 'venus').nityaYoga.number, 2);
    assert.equal(computeVedicPanchanga(0, 40 / 3, 'venus').nityaYoga.sanskrit, 'Priti');

    // 2. Pushkara Navamsha: exactly 2 slots per sign across all 12 signs = 24 total
    let pushkaraCount = 0;
    for (let s = 0; s < 12; s++) {
      for (let slot = 0; slot < 9; slot++) {
        const lon = s * 30 + slot * (10 / 3) + 1;
        if (isPushkaraNavamsha(lon)) pushkaraCount++;
      }
    }
    assert.equal(pushkaraCount, 24);
    assert.equal(isPushkaraNavamsha(21), true);   // Aries 20°-23°20' (Libra)
    assert.equal(isPushkaraNavamsha(28), true);   // Aries 26°40'-30° (Sagittarius)
    assert.equal(isPushkaraNavamsha(38), true);   // Taurus 6°40'-10° (Pisces)
    assert.equal(isPushkaraNavamsha(45), true);   // Taurus 13°20'-16°40' (Taurus)
    assert.equal(isPushkaraNavamsha(78), true);   // Gemini 16°40'-20° (Pisces)
    assert.equal(isPushkaraNavamsha(91), true);   // Cancer 0°-3°20' (Cancer)
    assert.equal(isPushkaraNavamsha(2), false);   // Aries 0°-3°20'
  });

  test('印占 Tribhaga 合法经纬度自动取真实日出日落弧，及 Neecha Bhanga 补全直照/互容/合旺', () => {
    // 1. Tribhaga: passing latitude + longitude without solarArc resolves real arc
    const jd = Date.parse('2026-06-15T06:00:00Z') / 86_400_000 + 2_440_587.5;
    const input: ShadbalaInput = {
      planets: {
        sun: { lon: 60, speed: 0.96, dec: 23.3 },
        moon: { lon: 140, speed: 13.1, dec: 15 },
        mars: { lon: 30, speed: 0.65, dec: 12 },
        mercury: { lon: 75, speed: 1.5, dec: 22 },
        jupiter: { lon: 85, speed: 0.2, dec: 22 },
        venus: { lon: 100, speed: 1.2, dec: 20 },
        saturn: { lon: 345, speed: 0.05, dec: -6 },
      },
      navamshaSigns: { sun: 6, moon: 1, mars: 0, mercury: 8, jupiter: 11, venus: 9, saturn: 5 },
      ascendant: 120,
      midheaven: 30,
      julianDay: jd,
      latitude: 39.9,
      longitude: 116.4,
      apparentSolarHour: 14,
      nodes: { rahu: 310, ketu: 130 },
      moonLatitude: 1,
      eclipseAtBirth: null,
    };
    const withCoords = calculateShadbala(input);
    assert.equal(withCoords.tribhaga.basis, 'apparent-sunrise-sunset-arc');
    const polarFallback = calculateShadbala({ ...input, latitude: 82 });
    assert.equal(polarFallback.tribhaga.basis, 'fixed-apparent-solar-06-18-fallback');

    // 2. Neecha Bhanga Condition 4 (debility lord aspect in non-Kendra) & Condition 6 (exchange & exalted conjunction)
    const makeChart = (signs: Partial<Record<AshtakavargaPlanet | 'rahu' | 'ketu', number>>) => {
      const base = { sun: 4, moon: 2, mars: 0, mercury: 5, jupiter: 8, venus: 6, saturn: 10, rahu: 3, ketu: 9, ...signs };
      return Object.fromEntries(Object.entries(base).map(([k, s]) => {
        const lon = s * 30 + 10;
        return [k, { lon, signIndex: s, d9SignIndex: varga(lon, 9).sign_index, isCombust: false }];
      })) as Record<AshtakavargaPlanet | 'rahu' | 'ketu', YogaPlacement>;
    };

    // Asc = Taurus (1): Libra(6)=6th house (non-Kendra), Leo(4)=4th -> use Asc = Gemini (2): Libra(6)=5th, Leo(4)=3rd, Moon in Capricorn(9) -> Libra=10th? No, Moon in Sagittarius(8): Libra=11th, Leo=9th
    // Sun fallen in Libra(6) (5th from Gemini Asc, 11th from Sagittarius Moon), Venus in Leo(4) (3rd from Asc, 9th from Moon) -> Parivartana (Sun in Venus sign, Venus in Sun sign), neither in Kendra!
    const exchangeChart = makeChart({ sun: 6, venus: 4, moon: 8, mars: 10, saturn: 10, jupiter: 4, mercury: 4 });
    const nbExchange = item('neechabhanga_raja', exchangeChart, 2);
    assert.equal(nbExchange.present, true);
    assert.ok(nbExchange.triggers.some((t) => t.rule === 'debility_exchange'));

    // Debility lord aspect: Mercury fallen in Pisces(11) (house 6 from Libra Asc, house 12 from Aries Moon),
    // Jupiter (lord of Pisces) in Cancer(3) (house 10? no: Asc = Leo(4): Pisces=8th, Moon in Aquarius(10): Pisces=2nd;
    // Jupiter in Cancer(3) = 12th from Leo Asc, 6th from Aquarius Moon -> Jupiter 9th aspect hits Pisces(11)!)
    const aspectChart = makeChart({ mercury: 11, jupiter: 3, sun: 3, moon: 10, mars: 5, venus: 5, saturn: 5 });
    const nbAspect = item('neechabhanga_raja', aspectChart, 4);
    assert.equal(nbAspect.present, true);
    assert.ok(nbAspect.triggers.some((t) => t.rule === 'debility_lord_aspect'));

    // Exalted conjunction in non-Kendra: Sun fallen in Libra(6) + Saturn exalted in Libra(6), Asc=Gemini(2)(5th), Moon=Sagittarius(8)(11th)
    const exaltConjChart = makeChart({ sun: 6, saturn: 6, moon: 8, venus: 7, mars: 10, jupiter: 4, mercury: 4 });
    const nbExaltConj = item('neechabhanga_raja', exaltConjChart, 2);
    assert.equal(nbExaltConj.present, true);
    assert.ok(nbExaltConj.triggers.some((t) => t.rule === 'exalted_conjunction'));
  });

  test('印占端到端数据、提示词（Panchanga/Bhava/ShodhyaPinda/Sookshma）与 brief 压缩比 < 0.72', async () => {
    const res = await calculate('vedic', {
      ...webExamples.vedic,
      currentTime: '2025-01-01T00:00:00Z',
      prompt: { schools: ['parashari', 'timing'], includeClassics: true },
    }, { promptGuidance: { enableContract: true, replyStyle: 'standard' } });

    assert.ok(res.data.panchanga);
    assert.ok(res.data.pushkaraNavamsha);
    assert.ok(res.data.dashas.active?.vimshottari.sookshma);
    assert.match(res.prompt.text, /五要历（Panchanga）：/);
    assert.match(res.prompt.text, /十二宫力量（Bhava Bala）：/);
    assert.match(res.prompt.text, /Pushkara Navamsha（吉祥九分）：/);
    assert.match(res.prompt.text, /约简净积 Shodhya Pinda/);
    assert.match(res.prompt.text, /微运/);

    const std = distillPromptForUser(res.prompt.text, { includeClassics: false });
    const brief = distillPromptForBrief(res.prompt.text);
    const ratio = brief.length / std.length;
    assert.ok(ratio < 0.72, `vedic brief/std ratio=${ratio.toFixed(4)} should be < 0.72`);

    // Ensure re-exports from analysis.ts work
    assert.equal(typeof DAY_PER_DASHA_YEAR, 'number');
    assert.equal(typeof computeVimshottariDrilldown, 'function');
    assert.equal(typeof dashamshaSignIndex, 'function');
    assert.equal(normalizeGrahaName('rahu'), 'rahu');
  });

  test('七政四余：顶度夹辅、洞微交限边界、五星伏留逆疾迟与范围拆分导出兼容', async () => {
    // 1. 端到端数据与提示词接入 evaluateQizhengDingDuAndFlanking + listDongweiHandovers + 五星行度
    const res = await calculate('qizheng', {
      question: '事业格局与行限节奏如何？',
      birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      gender: 'male',
      flow: { kind: 'year', year: 2026 },
    });
    assert.ok(res.data.dingDuFlanking);
    assert.equal(res.data.timeLords?.dongweiHandovers.length, 12);
    assert.match(res.prompt.text, /顶度伤克核验：/);
    assert.match(res.prompt.text, /命宫夹辅朝拱：/);
    assert.match(res.prompt.text, /下一交限：/);
    assert.match(res.prompt.text, /洞微十二宫：[^\n]*虚岁/);

    // 2. 五星伏留逆疾迟（包含留/疾/迟实测时刻）
    const stationaryMars = positionsAt(Date.parse('2024-12-06T23:00:00Z')); // Mars stationary before retrograde on 2024-12-06/07
    const marsAtStation = stationaryMars.find((s) => s.name === '荧惑(火)')!;
    assert.equal(marsAtStation.motionState, '留');
    assert.ok(typeof marsAtStation.speedDegPerDay === 'number');

    // 3. 四余历元与 qizheng-range 导出兼容（P0-2: 平均交点已按 TT + 黄经章动 -14.04″ 对齐真黄道之日与西占）
    const j2000 = Date.UTC(2000, 0, 1, 12, 0, 0);
    const meanNode = positionsAt(j2000, { nodeModel: 'mean' }).find((s) => s.name === '罗睺(火余)')!;
    const westernMeanNode = embeddedEphemeris.longitude('mean_node', 2_451_545);
    assert.ok(Math.abs(meanNode.longitude - 125.0406) < 0.001);
    assert.ok(Math.abs(meanNode.longitude - westernMeanNode) < 1 / 3600);
    assert.ok(Math.abs(ziqiLongitude(j2000) - 189.4797) < 0.001);
    assert.equal(typeof renderQizhengRange, 'function');
    assert.equal(typeof qizhengPeriodEventOccurrences, 'function');
  });

  test('宿曜：日曜密日标记与甘露/金刚峰/罗刹完整精度及双口径对照', async () => {
    // 2024-02-18 为星期日（日曜·密日），农历初九参宿，不误触发甘露/金刚/罗刹
    const mitsu = await calculate('suyao', {
      person1: { year: 2024, month: 2, day: 18, hour: 12, minute: 0, timezone: 8 },
      targetDate: { year: 2024, month: 2, day: 18 },
      question: '今日择日如何？',
      prompt: { schools: ['lunar', 'sidereal'] },
    });
    assert.equal(mitsu.data.person1.weekday.index, 0);
    assert.deepEqual(mitsu.data.targetDay?.specialDayTags, []);
    assert.match(mitsu.prompt.text, /日曜·密日/);

    // 2024-02-25 为星期日 + 轸宿 -> 甘露吉祥日
    const kanro = await calculate('suyao', {
      person1: { year: 2024, month: 2, day: 25, timezone: 8 },
      targetDate: { year: 2024, month: 2, day: 25 },
      question: '今日吉凶？',
    });
    assert.deepEqual(kanro.data.targetDay?.specialDayTags, ['甘露吉祥日']);
  });
});
