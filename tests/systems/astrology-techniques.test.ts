import assert from 'node:assert/strict';
import { westernDeltaT } from '../../src/systems/astrology/western-clock';
import { scanReference } from './astrolabe-period-reference';
import { createHash } from 'node:crypto';
import { test, describe } from 'node:test';
import { fixedStarAt } from '../../src/systems/astrology/ephemeris';
import { precessEcliptic, jdTT, DEG, Engine, angles, solarReturn, julianDay, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS } from 'caelus';
import { embeddedData } from 'caelus/data-embedded';
import { SolarDay } from 'tyme4ts';
import { getPromptCatalog } from '../../src/catalog';
import { calculate, reprompt } from '../../src/core';
import { sameJsonValue } from '../../src/core/json-value';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import {
  calculateAstrocartographySummary,
  calculateAstroProfection,
  computeLoosingOfBondTimeline,
  buildDerivedChartSummary,
  calculateDavisonChart,
  calculateMarksCharts,
  calculateZodiacalReleasingSchedule,
  findPrenatalSyzygy,
} from '../../src/systems/astrology/advanced';
import { houseAt, westernChartAt } from '../../src/systems/astrology/geometry';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { calculateCivilMoonPhaseEvidence, createAlmanacMoonPhaseReader } from '../../src/systems/astronomy/moon-phase-evidence';
import { resolveFlowTime } from '../../src/systems/qizheng/flow-time';
import { drawCustomOracleCards } from '../../src/systems/custom-oracle';
import { createLunarDateReader } from '../../src/systems/ziwei/calendar';
import { packRepromptToken } from '../../src/core/compact';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { distillPromptForBrief, distillPromptForUser } from '../../src/prompt/prompt-profile';
import { normalizeDegrees, shortestArcDegrees, signedDegreesDifference } from '../../src/systems/astronomy/circle-math';
import { estimateDeltaTSeconds } from '../../src/systems/astronomy/delta-t';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import {
  buildDispositorChain,
  calculateClassicalReceptions,
  formatDispositorChain,
  CLASSICAL_PLANETS,
  calculateAlmutenFiguris,
  classicalRulersAt,
  evaluateClassicalSolarAndSectState,
  scoreClassicalDignity,
} from '../../src/systems/astrology/dignities';
import {
  CLASSICAL_FIXED_STARS,
  calculateArabicParts,
  evaluateFixedStarConjunctions,
} from '../../src/systems/astrology/lots-and-stars';
import { buildAstrolabePatternRelations } from '../../src/systems/astrolabe/adjudication';
import { calculateHoraryData } from '../../src/systems/horary';
import { CAZIMI_DEG, isViaCombusta } from '../../src/systems/horary/radicality-dignity';
import {
  evaluateSignificatorPerfection,
  queryPairAspect,
  detectLightTransfers,
  evaluateRadicality,
  scanHoraryMoonEvents,
} from '../../src/systems/horary/ephemeris-events';
import { renderHoraryPrompt } from '../../src/systems/horary/prompt';
import {
  calculateHumanDesignData,
  solveDesignJulianDay,
  humanDesign,
  buildHumanDesignPromptMeta,
  type BodyGraphAnalysisInput,
} from '../../src/systems/human-design';
import { CROSSES_BY_SUN_GATE, RAVE_MANDALA_ORDER, PROFILES_META, RAVE_MANDALA_START_DEG, CHANNELS } from '../../src/systems/human-design/constants';
import { findExactLongitudePasses } from '../../src/systems/human-design/cycles';
import { astrolabeIndependent, buildAstrolabePromptMeta, calculateStandaloneNatal } from '../../src/systems/astrolabe';
import { astrolabeRange, buildAstrolabeRangePromptMeta } from '../../src/systems/astrolabe-range';
import { astrolabeSynastryIndependent, buildAstrolabeSynastryPromptMeta } from '../../src/systems/astrolabe-synastry';
import { qizheng, buildQizhengPromptMeta, calculateQizhengData } from '../../src/systems/qizheng';
import { qizhengRange, buildQizhengRangePromptMeta } from '../../src/systems/qizheng-range';
import { detectQizhengPatterns, type QizhengStarPlacement } from '../../src/systems/qizheng/patterns';
import { scanPeriodEvents } from '../../src/systems/qizheng/period-events';
import { evaluateAstrolabeSchoolAlgorithms } from '../../src/systems/school-algorithms/astrology';
import { suyao, computeSanjiuRelation, calculateSuyaoData, calculateSuyaoMonthFlow, buildSuyaoPromptMeta } from '../../src/systems/suyao';
import { vedic, calculateVedicData, buildVedicPromptMeta } from '../../src/systems/vedic';
import { DomainError } from '../../src/core/domain-error-base';
import { calculateFirdaria, calculateFirdariaTimeline } from '../../src/systems/astrology/firdaria';
import { calculateTertiaryProgressions, TROPICAL_LUNAR_MONTH_DAYS, type AstrolabeFlow, type Natal } from '../../src/systems/astrolabe-flow';
import { buildAstrolabeCompactProfection, buildExtendedSolarReturnAnchors, buildLightweightOuterTransitSection } from '../../src/systems/astrolabe/compact-fortune';
import { analyzeBodyGraphFromActivations, longitudeToGateSubstructure, deriveBodyGraphDefinition } from '../../src/systems/human-design/bodygraph';
import { listDongweiHandovers, resolveDongweiMajorLimit, timeLords } from '../../src/systems/qizheng/time-lords';
import {
  evaluateQizhengDingDuAndFlanking,
  QIZHENG_TEN_STEM_TRANSFORMS,
  qizhengEnNan,
  QIZHENG_PALACE_RULERS,
  qizhengDignityStates,
} from '../../src/systems/qizheng/tradition';
import { evaluateSanKuWithRyohan, sanjiuDistance, sanjiuRole } from '../../src/systems/suyao/ryohan';
import { formatHigherVargaSummary, vargaSignIndex } from '../../src/systems/vedic/vargas';
import {
  ASHTAKAVARGA_PLANETS,
  applyEkadhipatyaShodhana,
  applyTrikonaShodhana,
  calculateAshtakavarga,
  calculateAshtakavargaPinda,
  trikonaShodhana,
  type AshtakavargaPlanet,
} from '../../src/systems/vedic/ashtakavarga';
import {
  DAY_PER_DASHA_YEAR,
  SAVANA_DASHA_YEAR_DAYS,
  TROPICAL_DASHA_YEAR_DAYS,
  computeVimshottariDrilldown,
  dashaTimeline,
  daysPerDashaYear,
  detectGrahaYuddha,
} from '../../src/systems/vedic/analysis';
import { buildVedicDashaAdjudication, buildVedicGocharaSection, describeVedicGrahaRuleRole, evaluateD9DignityState } from '../../src/systems/vedic/adjudication';
import { aspectVirupas, calculateBhavaBala, calculateShadbala, computeChestaKendra, type ShadbalaInput } from '../../src/systems/vedic/shadbala';
import { Astronomy } from '../../src/systems/astronomy/engine';
import { tieredAngleAspectOrb, tieredNatalAspectOrb } from '../../src/systems/astrology/natal-aspects';
import { locateMansion, mansionBoundaries } from '../../src/systems/qizheng/mansions';
import { positionsAt } from '../../src/systems/qizheng/positions';
import { ziqiLongitude } from '../../src/systems/qizheng/ziqi';
import { normalizeVedicReferenceTime } from '../../src/systems/vedic/ephemeris-range';
import { isMoolatrikona } from '../../src/systems/vedic/constants';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import { astrolabeIndependentInput } from '../../src/schemas/index';
import { findOuterPlanetWindows, OUTER_END_MS, OUTER_START_MS, OUTER_STEP_MS } from '../../src/systems/astronomy/outer-planet-index';
import { calculateCircuitryBalance } from '../../src/systems/human-design/circuitry';
import { OUTER_EPHEMERIS_TABLE as compatibilityTable } from '../../src/systems/astronomy/outer-planet-table';
import worker from '../../src/worker';

describe("astrology house and ephemeris edges", () => {
  const question = '请帮我分析';
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const polar = { ...birth, year: 2026, month: 6, day: 16, hour: 0, minute: 0, latitude: 70, longitude: 0, timezone: 0 };
  const day = 86_400_000, epoch = 2_440_587.5;
  const jd = (utc: string) => Date.parse(utc) / day + epoch;
  const stamp = (julianDay: number) => Math.round((julianDay - epoch) * day);
  const engine = new Engine(embeddedData);
  const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

  test('逆序宫头按逆黄道分宫，混序托波森安全回退', async () => {
    for (const [houseSystem, longitude, expected] of [['regiomontanus', 0, 9], ['campanus', 0.2, 10]] as const) {
      const { data } = await calculate('astrolabe', { question, birth: { ...polar, longitude }, options: { houseSystem } });
      const cusps = data.houses.map((house) => house.longitude);
      const sun = data.points.find((point) => point.id === 'sun')!;
      assert.ok(Math.abs(sun.longitude - 84.8903) < 0.0001);
      assert.equal(sun.house, expected);
      assert.equal(houseAt(cusps[8], cusps), 9);
      assert.equal(houseAt(cusps[8] - 1e-5, cusps), 9);
      assert.equal(houseAt(cusps[8] + 1e-5, cusps), 8);
    }
    const { data } = await calculate('astrolabe', { question, birth: polar, options: { houseSystem: 'polich_page' } });
    assert.equal(data.basis.requestedHouseSystem, 'polich_page');
    assert.equal(data.basis.houseSystem, 'whole_sign');
    assert.ok(data.limitations.some((line) => line.includes('混序宫头')));
  });

  test('Placidus 半弧解跨过 Caelus 的 66° 截断，返照地重新应用原始宫制', async () => {
    for (const latitude of [66.4, -66.4, 66.6, -66.6]) {
      const { data } = await calculate('astrolabe', { question, birth: { ...polar, latitude }, options: { houseSystem: 'placidus' } });
      assert.equal(data.basis.houseSystem, Math.abs(latitude) === 66.4 ? 'placidus' : 'whole_sign');
      if (data.basis.houseSystem === 'whole_sign') continue;
      const [, , armc, eps] = angles(embeddedData, data.basis.julianDay, latitude, 0);
      for (const [house, offset, fraction] of [[11, 30, 1 / 3], [12, 60, 2 / 3], [2, 120, 2 / 3], [3, 150, 1 / 3]]) {
        const lon = data.houses[house - 1].longitude * DEG;
        const ra = Math.atan2(Math.sin(lon) * Math.cos(eps), Math.cos(lon));
        const expected = armc + offset * DEG + fraction * Math.asin(Math.tan(latitude * DEG) * Math.tan(eps) * Math.sin(ra));
        assert.ok(Math.abs(Math.sin((ra - expected) / 2)) < 1e-10);
      }
    }
    const { data } = await calculate('astrolabe', { question, birth: polar, flow: {
      reference: { kind: 'year', year: 2027 }, techniques: ['solar-return'],
      solarReturnLocation: { latitude: 39.9, longitude: 116.4 },
    } });
    assert.equal(data.basis.houseSystem, 'whole_sign');
    const returns = data.flow!.solarReturn!;
    assert.equal(returns.status, 'calculated');
    if (returns.status === 'calculated') {
      assert.ok(returns.charts.length > 0);
      assert.ok(returns.charts.every((chart) => chart.houseSystem === 'placidus' && chart.houseSystemRequested === 'placidus'));
    }
  });

  test('七政真上升取地平东侧，明确本命范围跳过流年，整分钟偏移容忍浮点误差', async () => {
    for (const [latitude, hour, expected] of [[70, 23, 56.467527], [-70, 11, 236.742109]]) {
      const { data } = await calculate('qizheng', { question, birth: { ...polar, day: 15, hour, latitude },
        options: { mingGongMethod: 'ascendant' } });
      assert.equal(Number(data.mingDu.longitude.toFixed(6)), expected);
    }
    const q = '2136年和2137年事业如何？';
    const flow = { kind: 'year', year: 2136 } as const;
    const natal = await calculate('qizheng', { question: q, birth, flow, gender: 'male', prompt: { scope: 'natal' } });
    assert.doesNotMatch(natal.prompt.text, /压平精要|【流曜取样】|【行限】/);
    const ungendered = await calculate('qizheng', { question: q, birth, flow });
    assert.ok(ungendered.data.timeLords);
    assert.match(ungendered.prompt.text, /流年小限：[^\n]*2136[^\n]*2137/);
    const preBirthUngendered = await calculate('qizheng', { question: q, birth, flow: { kind: 'year', year: 1989 } });
    assert.equal(preBirthUngendered.data.timeLords, null);
    assert.doesNotMatch(preBirthUngendered.prompt.text, /流年小限：/);
    const timed = await calculate('qizheng', { question: q, birth, flow, gender: 'male' });
    assert.match(timed.prompt.text, /流年小限：[^\n]*2136[^\n]*2137/);
    assert.ok(inferFortuneScope(q, 2136, Date.UTC(2136, 6), 1990, undefined, { minYear: 1900, maxYear: 2200 }).years.includes(2137));
    const timezone = 8 + 1 / 60;
    assert.ok(!Number.isInteger(timezone * 60));
    assert.equal(resolveFlowTime(flow, { ...birth, timezone }).timezone, 481 / 60);
  });

  test('七政真交点捕获两组短停逆，真、平交点范围复用公共窗口且与独立出生秒一致', async () => {
    const flow = { kind: 'year', year: 2026 } as const;
    const range = { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:04+08:00', pageSize: 4 };
    for (const nodeModel of ['true', 'mean'] as const) {
      const input = { question, birth, flow, periodEvents: true, options: { nodeModel } };
      const { data: scan } = await calculate('qizheng-range', { ...input, range });
      assert.equal(scan.range.endIndex, 4);
      const first = scan.branches[0].first, last = scan.branches.at(-1)!.last;
      const a = await calculate('qizheng', input), b = await calculate('qizheng', { ...input, birth: { ...birth, second: 3 } });
      assert.deepEqual(first.flowing!.period, a.data.flowing!.period);
      assert.deepEqual(last.flowing!.period, b.data.flowing!.period);
      assert.ok(sameJsonValue(first, a.data, 1e-9), `${nodeModel} 首秒单盘`);
      assert.ok(sameJsonValue(last, b.data, 1e-9), `${nodeModel} 末秒单盘`);
      const stations = a.data.flowing!.period!.events.filter((event) => event.kind === '停逆' && event.movingStar === '罗睺(火余)');
      if (nodeModel === 'mean') {
        assert.deepEqual(stations, []);
        // P0-2: 平均月交点与平均月孛改用 TT + 黄经章动（对齐真黄道与西占）
        assert.equal(hash(a.data.flowing!.period), '1ec889fc23ea87e0a83793f194d68fe9c09cb46054ce38671c09f9b7b679bc56');
      } else {
        const recovered = new Set<number>();
        for (const [time, direction] of [
          ['2026-05-23T10:41:23Z', '顺行'], ['2026-05-23T15:51:21Z', '逆行'],
          ['2026-11-17T10:28:08Z', '顺行'], ['2026-11-17T13:16:13Z', '逆行'],
        ]) {
          const found = stations.filter((event) => Math.abs(event.utcTimestamp - Date.parse(time)) <= 3000);
          assert.equal(found.length, 1, time);
          assert.equal(found[0].stationDirection, direction);
          recovered.add(found[0].utcTimestamp);
        }
        const priorEvents = a.data.flowing!.period!.events.filter((event) =>
          !(event.kind === '停逆' && event.movingStar === '罗睺(火余)' && recovered.has(event.utcTimestamp)));
        assert.equal(hash(priorEvents), '4a68cd74484e116e5402bbf6456ebd91776da8e41c0fc8b37c434a65034b9ae7');
      }
    }
  });

  test('月亮换座前的余段保留月土拱与月金刑，nextAspect 保持时间排序', async () => {
    const horary = { latitude: 39.9042, longitude: 116.4074 };
    const { data } = await calculate('horary', { question, divinationTime: '2026-02-09T18:00:00Z', horary });
    assert.equal(data.voidOfCourse.isVoid, false);
    const tail = data.voidOfCourse.finalIntervalAspects!;
    assert.deepEqual(tail.map(({ other, aspect }) => [other, aspect]), [['saturn', 'trine'], ['venus', 'square']]);
    assert.equal(data.voidOfCourse.nextAspect, tail[0].julianDay);
    assert.equal(Math.round(stamp(tail[1].julianDay) / 1000) * 1000, Date.parse('2026-02-10T07:00:59Z'));
    for (const event of tail) {
      const phase = (offset: number) => {
        const at = event.julianDay + offset / day;
        return shortestArcDegrees(embeddedEphemeris.longitude('moon', at), embeddedEphemeris.longitude(event.other, at))
          - (event.other === 'venus' ? 90 : 120);
      };
      assert.ok(phase(-1)*phase(1)<0);
    }
    const later = await calculate('horary', { question, divinationTime: '2026-02-10T06:40:00Z', horary });
    assert.equal(later.data.voidOfCourse.nextAspect, tail[1].julianDay);
  });

  test('Vimshottari、分盘与宿界均使用展示舍入前的月亮经度', async () => {
    const utc = '2024-05-22T02:16:44Z';
    const raw = embeddedEphemeris.longitude('moon', jd(utc), { zodiac: 'sidereal:lahiri' });
    assert.ok(raw < 200 && raw > 199.99995);
    const { data } = await calculate('vedic', { question, birth: { ...polar, latitude: 39.9, year: 2024, month: 5, day: 22, hour: 2, minute: 16, second: 44 }, referenceTime: utc });
    assert.equal(Number(raw.toFixed(4)), 200);
    assert.equal(data.grahas.moon.lon, raw);
    assert.equal(data.grahas.moon.nakshatra.lord, 'rahu');
    assert.equal(data.grahas.moon.d9SignIndex, 11);
    assert.equal(data.dashas.vimshottariTimeline[0].lord, 'rahu');
    assert.ok(Date.parse(data.dashas.vimshottariTimeline[0].endIso) > Date.parse(utc));
    assert.equal(data.dashas.active?.vimshottari.mahaKey, 'rahu');
  });

  test('人类图用真实瞬时，Design 时区独立应用历史夏令时', async () => {
    const ny = { ...birth, month: 1, day: 15, latitude: 40.7, longitude: -74, timezone: undefined, timeZoneId: 'America/New_York' };
    const a = await calculate('human-design', { question, birth: ny }), b = await calculate('human-design', { question, birth: { ...ny, useTrueSolarTime: true } });
    assert.deepEqual(a.data.personality, b.data.personality);
    assert.deepEqual(a.data.design, b.data.design);
    assert.equal(b.data.basis.natalUtcIso, '1990-01-15T19:30:00.000Z');
    assert.equal(b.data.basis.designLocalIso, '1989-10-20T15:47:41.023-04:00');
    assert.equal(b.data.basis.designUtcIso, '1989-10-20T19:47:41.023Z');
    const solar = (iso: string) => embeddedEphemeris.longitude('sun', jd(iso));
    assert.ok(Math.abs(normalizeDegrees(solar(b.data.basis.natalUtcIso) - solar(b.data.basis.designUtcIso)) - 88) < 3e-8);
    assert.equal(Date.parse(b.data.basis.designLocalIso), Date.parse(b.data.basis.designUtcIso));
    assert.ok(b.data.basis.trueSolarTimeCorrection);
  });

  test('黄道释放跳父段对宫、星图地理按精确纬度、小限摘要标明回归年', () => {
    const [bond] = computeLoosingOfBondTimeline(3, epoch, 40);
    assert.deepEqual([bond.l1SignZh, bond.jumpFromSignZh, bond.jumpToSignZh], ['巨蟹', '双子', '摩羯']);
    const acg = calculateAstrocartographySummary(jd('1990-05-15T06:30Z'));
    const sf = acg.cityHits.find((city) => city.city === '旧金山')!;
    assert.deepEqual(sf.hits.map(({ body, angle }) => [body, angle]), [['uranus', 'ASC'], ['jupiter', 'DSC']]);
    const prof = calculateAstroProfection(jd('1990-05-15T06:30Z'), jd('2025-06-15T06:30Z'), 39.9, 116.4);
    assert.equal(prof.annual.house, 12);
    assert.match(prof.summaryText, /按生日周年计龄/);
  });

  test('时月神谕部分选牌保持未完成，拒绝重复、越界和过量 ID', () => {
    const partial = drawCustomOracleCards('three', [5, 2]);
    assert.deepEqual(partial.map((card) => card.id), [5, 2]);
    for (const ids of [[], [1, 1, 2], [0, 2, 3], [1, 2.3, 3], [1, 2, 61], [1, 2, 3, 4]]) {
      assert.deepEqual(drawCustomOracleCards('three', ids), []);
    }
    assert.deepEqual(drawCustomOracleCards('three', [5, 2, 3]).map((card) => card.id), [5, 2, 3]);
    assert.equal(new Set(drawCustomOracleCards('three').map((card) => card.id)).size, 3);
  });

  test('仅提供年度同步运限的合盘保留动态说明', async () => {
    const { data } = await calculate('astrolabe-synastry', { question, person1: birth, person2: { ...birth, year: 1991 },
      syncYears: { startYear: 2026, endYear: 2026 } });
    const note = getPromptCatalog(['astrolabe-synastry'])['astrolabe-synastry'].note;
    assert.match(note, /referenceTime.*syncYears/);
    assert.ok(data.annualSync);
    assert.ok(data.limitations.some((line) => line.includes('未计算双人行运快照')));
    assert.ok(data.limitations.every((line) => !line.includes('仅比较静态')));
  });

  test('西洋星历公共缓存与独立扫描一致，七日周期和返照保留旧精度', async () => {
    const techniques = ['transit'] as const, reference = { kind: 'year', year: 2026 } as const;
    const period = { start: '2026-06-15T00:00:00Z', end: '2026-06-22T00:00:00Z' };
    const ab = await calculate('astrolabe', { question, birth, flow: { reference, techniques, period } });
    const { classicalDignities, ...legacyData } = ab.data;
    const page = ab.data.flow!.period!;
    const turns = page.events.filter(e => e.kind === 'station' && e.moving === 'true_node');
    assert.deepEqual(turns.map(e => [e.utcDateTime, e.localDateTime, e.direction]), [
      ['2026-06-19T17:54:21.000Z', '2026-06-20T01:54:21', 'direct'],
      ['2026-06-21T21:48:38.000Z', '2026-06-22T05:48:38', 'retrograde'],
    ]);
    assert.deepEqual(page.events, scanReference(period, birth, ab.data));
    for (const turn of turns) {
      const t = jd(turn.utcDateTime);
      const center = embeddedEphemeris.longitude('true_node', t);
      const delta = (days: number) => (embeddedEphemeris.longitude('true_node', t + days) - center + 540) % 360 - 180;
      const direction = turn.direction === 'direct' ? 1 : -1;
      assert.ok(direction * delta(-1 / 48) > 0 && direction * delta(1 / 48) > 0, '北交点前后半小时黄经复核转向');
    }
    // 校准后原七日窗新见第二次转向。分别锁住不含交点停驻的投影与全量盘。
    const prior = { ...ab.data, flow: { ...ab.data.flow!, period: { ...page, events: page.events.filter(e => !turns.includes(e)) } } };
    assert.equal(hash({ ...legacyData, flow: prior.flow }), '11e837e5c62223a81c29fac737e26f253a8f976e0644059157558cf9745f0176');
    assert.equal(hash(prior), 'a2173064a716f7148d2b38f6ad3c7c1ab94b0cf7d4ca9284de64181aa8a7963f');
    assert.equal(hash(legacyData), '8923c8bcad1ce5531ada24deea723756eb5d877cbc8d2e2fb14ec7be78d88143');
    assert.equal(hash(ab.data), '138a35e14960890b73f0b9097bc1529e69363b928bdd0efd1673478ea72df4ef');
    const shifted = await calculate('astrolabe', { question, birth: { ...birth, second: 1 } });
    const cache = createAstrolabePeriodCache();
    assert.deepEqual(scanAstrolabePeriod(period, birth, ab.data, cache), ab.data.flow!.period);
    assert.deepEqual(scanAstrolabePeriod(period, birth, shifted.data, cache), scanAstrolabePeriod(period, birth, shifted.data));
    const leapBirth = { ...birth, year: 2000, month: 2, day: 29 };
    const rr = await calculate('astrolabe', { question, birth: leapBirth, flow: { reference, techniques: ['solar-return'] } });
    const returns = rr.data.flow!.solarReturn!;
    assert.equal(returns.status, 'calculated');
    if (returns.status === 'calculated') {
      const natal = rr.data.basis.julianDay, ref = jd(rr.data.flow!.reference.utcDateTime);
      const engine = new Engine({ ...embeddedData, deltaTSeconds: westernDeltaT });
      const legacy = solarReturn(engine, natal, Math.max(natal - 1 / 86400, ref - 370), ref + 370);
      const reference = [legacy.filter((hit) => hit <= ref).at(-1), legacy.find((hit) => hit > ref)].filter((hit) => hit !== undefined);
      assert.equal(returns.charts.length, reference.length);
      for (const [i, chart] of returns.charts.entries()) {
        assert.ok(Math.abs(chart.julianDay - reference[i]) * 86400 < 1);
        assert.ok(Math.abs(engine.longitude('sun', chart.julianDay) - engine.longitude('sun', natal)) < 1e-9);
      }
    }
  });

  test('黄历 180 天回归快照，朔弦望舍入边缘和闰月切换复核', async () => {
    const { data } = await calculate('almanac', { question, topic: 'move', startDate: '2026-01-01', endDate: '2026-06-29', includeMoonPhase: true });
    // 分开校验新增的放假、调休记录，原有 180 天历法快照继续逐字段核对。
    const calendarDays = data.days.map(({ mainlandHoliday: _holiday, ...day }) => day);
    assert.equal(calendarDays.length, 180);
    calendarDays.forEach(({ date, ganzhi, moonPhase }, i) => {
      assert.equal(date, new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
      // 2026-01-01 为乙亥日，每60天一轮。
      assert.equal(ganzhi.day, '甲乙丙丁戊己庚辛壬癸'[(1 + i) % 10] + '子丑寅卯辰巳午未申酉戌亥'[(11 + i) % 12]);
      assert.ok(moonPhase!.illuminationFraction >= 0 && moonPhase!.illuminationFraction <= 1);
    });
    // 已按 P1-3 补齐 36 个土王用事日（去除土王用事后仍精确匹配旧哈希 351e07df...）。
    assert.equal(hash({ ...data, days: calendarDays }), '928c354049c29f03a00de9ad7b986a80ae002c39ddfacdb6555fc94ebca16807');
    assert.deepEqual(data.days[0].mainlandHoliday, {
      region: '中国大陆', name: '元旦', status: '放假', source: 'tyme4ts LegalHoliday',
    });
    assert.equal(data.days[3].mainlandHoliday?.status, '调休上班');
    assert.equal(data.days[4].mainlandHoliday, undefined);
    assert.equal(hash(data), '9e6a975d65287b2a76c8e654e90e8bcfd6ec6b1a0db914d7697213ba4d5e3bf8');
    const reader = createAlmanacMoonPhaseReader();
    const timestamp = Date.parse(data.days[0].moonPhase!.next.utcDateTime);
    for (const offset of [-day, -500, -1, 0, 1, 500, day]) {
      const cached = reader(timestamp + offset), reference = calculateCivilMoonPhaseEvidence(timestamp + offset);
      assert.equal(cached.previous.utcDateTime, reference.previousPrincipalPhase.utcDateTime);
      assert.equal(cached.current?.utcDateTime, reference.currentPrincipalPhase?.utcDateTime);
      assert.equal(cached.next.utcDateTime, reference.nextPrincipalPhase.utcDateTime);
      assert.equal(cached.illuminationFraction, reference.illuminationFraction);
    }
    const lunarAt = createLunarDateReader();
    const start = SolarDay.fromYmd(2025, 7, 1);
    for (let i = 0; i < 65; i++) {
      const solar = start.next(i), uncached = solar.getLunarDay(), cached = lunarAt(solar);
      assert.equal(cached.label, uncached.toString());
      assert.equal(cached.signedMonth, uncached.getMonth());
      assert.equal(cached.monthLength, uncached.getLunarMonth().getDayCount());
    }
  });

  test('起名字库预计算保留逐项排名、笔画和提示证据数据', async () => {
    const { data } = await calculate('chinese-naming', { question, surname: '张', limit: 50 });
    assert.ok(data.relations && data.relations.smoothSancaiCount > 0);
    const { relations: _relations, ...dataWithoutRelations } = data;
    const baselineFields = { ...dataWithoutRelations, candidates: data.candidates.map(({ alternateSpellings: _spellings, ...candidate }) => candidate) };
    assert.equal(data.candidates.length, 50);
    assert.deepEqual(data.candidates.slice(0, 2).map(item => item.fullName), ['张清景', '张景清']);
    for (const candidate of data.candidates) {
      assert.equal(candidate.analysis.chars.map(item => item.char).join(''), candidate.fullName);
      assert.ok(candidate.analysis.chars.every(item => Number.isInteger(item.kangxiStrokes) && item.kangxiStrokes > 0));
    }
    assert.equal(hash(baselineFields), '5e1cd54792259ff7c5b33d5f638488bd9f1a03f1149db42c51914c5b9fdda994');
  });

  test('整宫制衍生盘（Davison/Marks）消除 239.99999999999997° 宫头漂移并验证当前盘面', async () => {
    const baseChart = embeddedEphemeris.chartAt(2451545.0, 39.9, 116.4, {
      houseSystem: 'whole_sign',
      zodiac: 'tropical',
    });
    const driftingEngine: Engine = {
      ...embeddedEphemeris,
      chartAt: () => ({
        ...baseChart,
        houseSystemRequested: 'whole_sign',
        houseSystem: 'whole_sign',
        angles: { ...baseChart.angles, asc: 245 },
        cusps: [240, 270, 300, 330, 0, 30, 60, 90, 120, 150, 180, 210].map((deg) =>
          deg === 240 ? 239.99999999999997 : deg,
        ),
      }),
    };

    const summary = buildDerivedChartSummary(
      '整宫边界盘',
      2451545.0,
      { latitude: 39.9, longitude: 116.4, isAntipodalDegenerate: false, warning: null },
      'whole_sign',
      'tropical',
      driftingEngine,
    );
    assert.equal(summary.houses.length, 12);
    assert.equal(summary.houses[0]?.longitude, 240);
    assert.equal(summary.houses[0]?.sign, '射手');
    assert.equal(summary.houses[0]?.degreeInSign, 0);
    for (const house of summary.houses) {
      assert.equal(house.degreeInSign, 0);
      assert.equal(house.longitude % 30, 0);
    }

    const input = {
      question: '整宫制关系走向',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      person2: { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 },
      options: { houseSystem: 'whole_sign' as const, includeComposite: false, includeDavison: true, includeMarks: true },
    };
    const current = await calculate('astrolabe-synastry', input);
    const currentData = current.data as {
      davison?: { houseSystemRequested?: string; houses: Array<{ degreeInSign: number; longitude: number }> };
      marks?: {
        person1ToPerson2: { houseSystemRequested?: string; houses: Array<{ degreeInSign: number; longitude: number }> };
        person2ToPerson1: { houseSystemRequested?: string; houses: Array<{ degreeInSign: number; longitude: number }> };
      };
    };
    for (const derived of [
      currentData.davison!,
      currentData.marks!.person1ToPerson2,
      currentData.marks!.person2ToPerson1,
    ]) {
      assert.equal(derived.houseSystemRequested, 'whole_sign');
      assert.equal(derived.houses.length, 12);
      for (const house of derived.houses) {
        assert.equal(house.degreeInSign, 0);
        assert.equal(house.longitude % 30, 0);
      }
    }

    const missingHouseSystem = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
    delete missingHouseSystem.davison?.houseSystemRequested;
    delete missingHouseSystem.marks?.person1ToPerson2.houseSystemRequested;
    delete missingHouseSystem.marks?.person2ToPerson1.houseSystemRequested;
    await assert.rejects(() => reprompt({
      method: 'astrolabe-synastry', result: { ...current, data: missingHouseSystem }, question: '追问整宫宫头',
    }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

    const token = await packRepromptToken(current);
    const followed = await reprompt({ method: 'astrolabe-synastry', repromptToken: token, question: '追问整宫宫头' });
    assert.match(followed.prompt.text, /追问整宫宫头/);

    const tampered = JSON.parse(JSON.stringify(currentData)) as typeof currentData;
    tampered.davison!.houses[0]!.longitude = 123;
    const tamperedToken = await packRepromptToken({ ...current, data: tampered });
    await assert.rejects(() => reprompt({
      method: 'astrolabe-synastry',
      repromptToken: tamperedToken,
      question: '追问',
    }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });
});

describe("astrology school algorithms", () => {
  test('1. 天文星历核心：交点/莉莉丝/凯龙/四小行星/真太阳时/ΔT 精度、零NaN及跨0°连续性', async () => {
    const bodies = ['true_node', 'mean_node', 'true_lilith', 'mean_lilith', 'chiron'] as const;
    for (const year of [1900, 1950, 1990, 2026, 2050, 2100]) {
      const jd = julianDay(year, 3, 20, 12, 0, 0);
      for (const body of bodies) {
        const pos = embeddedEphemeris.position(body, jd);
        assert.ok(Number.isFinite(pos.lon) && pos.lon >= 0 && pos.lon < 360, `${body} ${year} lon`);
        assert.ok(Number.isFinite(pos.lat) && Number.isFinite(pos.speed), `${body} ${year} lat/speed`);
        assert.ok(typeof pos.sign === 'string' && pos.sign.length > 0, `${body} ${year} sign`);
      }
    }
    // 真交点与平交点近似同区，真/平莉莉丝平均吻合但保留摆动差异
    const jd2026 = julianDay(2026, 6, 15, 12, 0, 0);
    const tNode = embeddedEphemeris.longitude('true_node', jd2026);
    const mNode = embeddedEphemeris.longitude('mean_node', jd2026);
    assert.ok(shortestArcDegrees(tNode, mNode) < 2.5);
    const tLilith = embeddedEphemeris.longitude('true_lilith', jd2026);
    const mLilith = embeddedEphemeris.longitude('mean_lilith', jd2026);
    assert.ok(shortestArcDegrees(tLilith, mLilith) < 35);

    // 春分太阳跨 0° 白羊连续无跳变
    const eqBefore = embeddedEphemeris.longitude('sun', julianDay(2026, 3, 20, 14, 45, 0));
    const eqAfter = embeddedEphemeris.longitude('sun', julianDay(2026, 3, 20, 14, 47, 0));
    assert.ok(eqBefore > 359.9 && eqAfter < 0.1);
    assert.ok(Math.abs(signedDegreesDifference(eqAfter, eqBefore)) < 0.01);

    // 四小行星（谷神/智神/婚神/灶神）完整计算且无 NaN
    const ast = await calculate('astrolabe', {
      question: '核查四小行星星历',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      options: { includeAsteroids: true },
    });
    for (const id of ['ceres', 'pallas', 'juno', 'vesta', 'chiron', 'true_node', 'true_lilith']) {
      const pt = ast.data.points.find((p) => p.id === id);
      assert.ok(pt && Number.isFinite(pt.longitude) && pt.house >= 1 && pt.house <= 12, id);
    }

    // 真太阳时（含 1970 年前负时间戳与均时差）及 ΔT 边界（1899-2201）
    const tst1950 = trueSolarTime(new Date('1950-05-15T00:10:00Z'), 116.4);
    assert.ok(Number.isFinite(tst1950.equationOfTimeMinutes) && Math.abs(tst1950.equationOfTimeMinutes) < 20);
    assert.ok(Math.abs(tst1950.longitudeCorrectionMinutes - (116.4 - 120) * 4) < 1e-9);
    assert.ok(Number.isFinite(estimateDeltaTSeconds(1899)) && Number.isFinite(estimateDeltaTSeconds(2201)));
    assert.ok(estimateDeltaTSeconds(2201) > estimateDeltaTSeconds(2026));
  });

  test('2. 希腊黄道释放 schedule 接入 astrolabe-flow / 希腊派提示词且不破坏 brief 压缩率', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const flowRes = await calculate('astrolabe', {
      question: '我的事业转折与黄道释放周期如何？',
      birth,
      flow: { reference: { kind: 'day', year: 2026, month: 6, day: 15 }, techniques: ['zodiacal-releasing'] },
    });
    const zr = flowRes.data.flow.zodiacalReleasing;
    assert.equal(zr.status, 'calculated');
    assert.ok(zr.schedule);
    assert.equal(zr.schedule.unitDays.l1, 360);
    assert.equal(zr.schedule.unitDays.l2, 30);
    assert.ok(zr.schedule.spirit.l1Periods.length >= 4);
    assert.ok(zr.schedule.spirit.activeL1 && zr.schedule.spirit.activeL2);
    assert.ok(zr.schedule.fortune.activeL1 && zr.schedule.fortune.activeL2);
    assert.match(flowRes.prompt.text, /精神点释放窗口：L1 /);
    assert.match(flowRes.prompt.text, /福点释放窗口：L1 /);
    assert.match(flowRes.prompt.text, /精神点解绑转折（LB）：/);
    assert.match(flowRes.prompt.text, /福点解绑转折（LB）：/);

    // 与独立纯算函数结果逐字一致
    const fortunePt = flowRes.data.derived.find((d) => d.id === 'fortune')!;
    const spiritPt = flowRes.data.derived.find((d) => d.id === 'spirit')!;
    const refJd = timestampToJulianDay(Date.parse(flowRes.data.flow.reference.utcDateTime));
    const expectedSched = calculateZodiacalReleasingSchedule({
      fortuneSignIndex: fortunePt.signIndex,
      spiritSignIndex: spiritPt.signIndex,
      natalJd: flowRes.data.basis.julianDay,
      targetJd: refJd,
      maxYears: Math.max(90, (refJd - flowRes.data.basis.julianDay) / 360),
    });
    assert.deepEqual(zr.schedule.spirit.activeL2, expectedSched.spirit.activeL2);
    assert.deepEqual(zr.schedule.fortune.activeL2, expectedSched.fortune.activeL2);

    // 希腊派（无 flow）自动附带黄道释放 L1/L2，且标准盘 brief 压缩比维持 < 0.72
    const hellenistic = await calculate('astrolabe', {
      question: '人生主线周期怎么走？',
      birth,
      currentTime: '2026-06-15T04:00:00Z',
      prompt: { schools: ['hellenistic'] },
    });
    assert.match(hellenistic.prompt.text, /【黄道释放（Zodiacal Releasing L1\/L2）】/);

    const stdDefault = await calculate('astrolabe', { birth, question: '事业如何？', currentTime: '2025-01-01T00:00:00Z' });
    const stdText = distillPromptForUser(stdDefault.prompt.text, { includeClassics: false });
    const briefText = distillPromptForBrief(stdDefault.prompt.text);
    assert.ok(briefText.length < stdText.length * 0.72, `brief(${briefText.length}) >= 72% std(${stdText.length})`);
  });

  test('3. 定位星链全路径、五层古典互容接纳、阿拉伯点昼夜翻转与六大恒星 50.29"/年岁差合相', async () => {
    // 3A. 定位星树：七星归聚 vs 多星循环
    const converged = [
      { id: 'sun', signIndex: 4 }, { id: 'moon', signIndex: 4 }, { id: 'mercury', signIndex: 4 },
      { id: 'venus', signIndex: 4 }, { id: 'mars', signIndex: 4 }, { id: 'jupiter', signIndex: 4 },
      { id: 'saturn', signIndex: 4 }, { id: 'pluto', signIndex: 7 },
    ];
    const convChain = buildDispositorChain(converged)!;
    assert.deepEqual(convChain.finalDispositors, ['sun']);
    assert.equal(convChain.outerDispositors.pluto, 'mars');
    const names = { sun: '太阳', moon: '月亮', mercury: '水星', venus: '金星', mars: '火星', jupiter: '木星', saturn: '土星', pluto: '冥王星' };
    assert.match(formatDispositorChain(converged, names, { detailed: true }), /终局定位星：太阳（七星归聚）.*三王星古典定位：冥王星→火星/);

    // 3B. 五层古典互容/接纳（三分主昼夜翻转 + 界 + 面）
    // 白羊5°(昼三分=太阳, 埃及界=木星, 面=火星) vs 狮子5°(入庙=太阳, 昼三分=太阳, 夜三分=木星)
    // 金牛15°(昼三分=金星, 夜三分=月亮) vs 巨蟹15°(夜三分=火星, 昼三分=金星)
    const tripDay = calculateClassicalReceptions(
      [{ id: 'venus', longitude: 105 }, { id: 'mars', longitude: 45 }],
      [{ first: 'venus', second: 'mars', type: 'sextile' }],
      { dayChart: true, includeMinor: true },
    );
    // 昼盘巨蟹15°三分主=金星(mars受venus三分接纳)，夜盘巨蟹15°三分主=火星(mars自身三分)
    assert.ok(tripDay[0]?.directions.some((d) => d.host === 'venus' && d.guest === 'mars' && d.by.includes('triplicity')));
    const tripNight = calculateClassicalReceptions(
      [{ id: 'venus', longitude: 105 }, { id: 'mars', longitude: 45 }],
      [{ first: 'venus', second: 'mars', type: 'sextile' }],
      { dayChart: false, includeMinor: true },
    );
    assert.ok(!tripNight[0]?.directions.some((d) => d.host === 'venus' && d.guest === 'mars' && d.by.includes('triplicity')));

    // 3C. 阿拉伯点昼夜翻转校验（福点/精神点/婚姻点/事业点）
    const partsDay = calculateArabicParts({ asc: 10, mc: 280, sun: 50, moon: 120, venus: 70, saturn: 200, dayChart: true });
    const partsNight = calculateArabicParts({ asc: 10, mc: 280, sun: 50, moon: 120, venus: 70, saturn: 200, dayChart: false });
    assert.equal(normalizeDegrees(partsDay.fortune.longitude + partsDay.spirit.longitude), 20); // 2 * ASC
    assert.equal(normalizeDegrees(partsDay.marriage.longitude + partsNight.marriage.longitude), 20); // 2 * ASC
    assert.equal(normalizeDegrees(partsDay.career.longitude + partsNight.career.longitude), 200); // 2 * MC (560 % 360)
    assert.equal(partsDay.fortune.longitude, 80); // 10 + 120 - 50
    assert.equal(partsNight.fortune.longitude, 300); // 10 + 50 - 120

    // 3D. 六颗恒星用星表黄经纬做球面岁差，视黄经另含章动和周年光行差
    assert.equal(CLASSICAL_FIXED_STARS.length, 6);
    const jd1990 = julianDay(1990, 5, 15, 6, 30, 0);
    const jd2026 = julianDay(2026, 6, 15, 12, 0, 0);
    function apparentStar(index: number, jd: number) {
      const star = CLASSICAL_FIXED_STARS[index]!;
      const pos = fixedStarAt(star.j2000Longitude, star.j2000Latitude, jd);
      const [mean] = precessEcliptic(star.j2000Longitude * DEG, star.j2000Latitude * DEG, 2451545, jdTT(jd));
      assert.ok(Math.abs(pos.precessionCorrectionDeg + star.j2000Longitude - mean / DEG) < 1e-9);
      assert.notEqual(pos.longitude, mean / DEG);
      return pos.longitude;
    }
    const regulus1990 = apparentStar(0, jd1990);
    const regulus2026 = apparentStar(0, jd2026);
    assert.ok(regulus1990 < 150 && regulus2026 > 150, '轩辕十四于 2011 年前后跨入处女座 0°');

    const hits = evaluateFixedStarConjunctions(jd2026, [
      { id: 'sun', name: '太阳', longitude: regulus2026 + 0.25 },
      { id: 'moon', name: '月亮', longitude: apparentStar(5, jd2026) - 0.4 },
    ]);
    assert.equal(hits.length, 2);
    assert.equal(hits[0]!.starNameZh, '轩辕十四');
    assert.equal(hits[1]!.starNameZh, '大陵五');

    // 端到端传统流派盘包含阿拉伯点、完整定位链与拆瘦后导出可用
    const trad = await calculate('astrolabe', {
      question: '传统派本命尊贵与阿拉伯点分析',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      prompt: { schools: ['traditional'] },
    });
    assert.ok(trad.data.classicalDignities.arabicParts.marriage);
    assert.ok(trad.data.classicalDignities.arabicParts.career);
    assert.match(trad.prompt.text, /阿拉伯点（昼式）：福点[^\n]*精神点[^\n]*婚姻点[^\n]*事业点/);
    assert.equal(typeof calculateAstrocartographySummary, 'function');
    assert.equal(typeof calculateDavisonChart, 'function');
    assert.equal(typeof calculateMarksCharts, 'function');
    assert.equal(typeof buildAstrolabePatternRelations, 'function');
  });

  test('4. 合盘组合盘：水星/金星近距对齐组合太阳，彻底杜绝 180° 反向中点错误', async () => {
    // 真实 1989-03-19（Sun~358.6°, Venus~354.4°）× 1991-11-02（Sun~219.5°, Venus~173.0°）
    // 金星原始短弧中点为 83.69°（距组合太阳 289.07° 达 154.6°），对齐后应落 263.69°（距组合太阳仅 25.4°）
    const p1 = { name: '周', year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 };
    const p2 = { name: '许', year: 1991, month: 11, day: 2, hour: 19, minute: 10, latitude: 31.23, longitude: 121.47, timezone: 8 };
    const syn = await calculate('astrolabe-synastry', { question: '组合盘检验', person1: p1, person2: p2 });
    const swapped = await calculate('astrolabe-synastry', { question: '组合盘检验', person1: p2, person2: p1 });
    const getLon = (res: typeof syn, id: string) => res.data.composite.points.find((p: { id: string }) => p.id === id)!.longitude;
    const sunLon = getLon(syn, 'sun');
    const mercLon = getLon(syn, 'mercury');
    const venusLon = getLon(syn, 'venus');
    assert.ok(shortestArcDegrees(mercLon, sunLon) <= 30, `组合水星距太阳 ${shortestArcDegrees(mercLon, sunLon)}°`);
    assert.ok(shortestArcDegrees(venusLon, sunLon) <= 50, `组合金星距太阳 ${shortestArcDegrees(venusLon, sunLon)}°`);
    assert.ok(Math.abs(venusLon - 263.685) < 0.1, `组合金星应在 263.69° 附近，实际 ${venusLon}`);
    assert.ok(shortestArcDegrees(venusLon, getLon(swapped, 'venus')) < 1e-9, '交换双人顺序组合中点必须完全对称');
  });

  test('5. 卜卦占星：17′ 日核精确边界、燃烧之路边界、映点映位、阻挠/失约/出座中文呈现', () => {
    assert.equal(CAZIMI_DEG, 17 / 60);
    assert.equal(isViaCombusta(194.999), false);
    assert.equal(isViaCombusta(195), true);
    assert.equal(isViaCombusta(225), true);
    assert.equal(isViaCombusta(225.001), false);

    // 合成 exact 17' 日核边界
    const baseChart = calculateHoraryData({
      divinationTime: '2026-06-15T04:00:00Z',
      horary: { latitude: 39.9, longitude: 116.4, quesitedHouse: 7, houseSystem: 'regiomontanus' },
    });
    const synthetic = structuredClone(baseChart);
    synthetic.planets.venus.solarCondition = 'cazimi';
    const prompt = renderHoraryPrompt(synthetic, '测试日核与阻断呈现');
    assert.match(prompt.text, /日核\/日心\(≤17′\)/);

    // 合成 Prohibition（第三方火星中途截胡）确保提示词不泄露英文 status
    const raw = {
      sun: { lon: 100, speed: 1 },
      moon: { lon: 10, speed: 13 },
      mercury: { lon: 20, speed: 1.2 },
      venus: { lon: 30, speed: 1.0 },
      mars: { lon: 21, speed: 0.6 },
      jupiter: { lon: 25, speed: 0.08 },
      saturn: { lon: 210, speed: 0.03 },
    };
    const linEngine = {
      longitude: (body: string, t: number) => raw[body as keyof typeof raw].lon + raw[body as keyof typeof raw].speed * (t - 2460000),
    };
    const asp = queryPairAspect('mercury', 'jupiter', raw, { conjunction: 8, sextile: 6, square: 7, trine: 8, opposition: 8 })!;
    const perf = evaluateSignificatorPerfection(linEngine, raw, 2460000, asp)!;
    assert.equal(perf.status, 'prohibited');
    synthetic.significatorAspects.querentToQuesited = { ...asp, perfection: perf };
    const blockedPrompt = renderHoraryPrompt(synthetic, '测试阻挠提示词');
    assert.doesNotMatch(blockedPrompt.text, /\b(prohibited|frustrated|refranation|sign_exit_before_perfection)\b/);
    assert.match(blockedPrompt.text, /遇阻断（被/);
  });

  test('6. 人类图：88°太阳弧精算、192 轮回交叉双地球对称、闰日与首/末年回归边界', async () => {
    // 88° 精确求根跨近/远日点及 0° 白羊
    for (const [m, d, lon] of [[1, 5, 284.5], [4, 20, 30.2], [7, 5, 103.8], [10, 15, 202.1]] as const) {
      const jd = julianDay(2024, m, d, 12, 0, 0);
      const root = solveDesignJulianDay(jd, lon);
      assert.ok(Math.abs(root.errorDeg) < 1e-8, `${m}-${d} error=${root.errorDeg}`);
      assert.ok(Math.abs(signedDegreesDifference(root.actualSunLon, lon - 88)) < 1e-8);
    }

    // 192 轮回交叉与 Rave Mandala 32 闸门对冲对称
    assert.equal(Object.keys(CROSSES_BY_SUN_GATE).length, 64);
    for (let i = 0; i < 64; i++) {
      const sunGate = RAVE_MANDALA_ORDER[i]!;
      const earthGate = RAVE_MANDALA_ORDER[(i + 32) % 64]!;
      assert.notEqual(sunGate, earthGate);
      const cross = CROSSES_BY_SUN_GATE[sunGate];
      assert.ok(cross.rightAngle.zh && cross.juxtaposition.zh && cross.leftAngle.zh);
    }

    // 闰日出生（1992-02-29）与 2099 年末边界太阳回归求根不抛错
    const leapHd = await calculateHumanDesignData({
      birth: { year: 1992, month: 2, day: 29, hour: 12, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 },
      referenceTime: '2026-03-01T12:00:00Z',
    });
    assert.equal(leapHd.lifeReturns.solarReturn.personalityReturn.status, 'ok');
    assert.ok(leapHd.lifeReturns.saturnReturns[0]!.passes.length >= 1);

    const edgeReturn = findExactLongitudePasses(
      'sun',
      280,
      Date.UTC(2100, 11, 25),
      Date.UTC(2101, 0, 5),
      (b, ms) => embeddedEphemeris.longitude(b, timestampToJulianDay(ms)),
    );
    assert.equal(edgeReturn.status, 'partial_range');
  });

  test('P1-1 七政五星朝拱/四曜朝拱按逆十二宫偏移命中命/官/福/相而非田/兄/财', () => {
    const mk = (name: string, signBranch: string): QizhengStarPlacement => {
      const signIndex = '戌酉申未午巳辰卯寅丑子亥'.indexOf(signBranch);
      return { name, signBranch, palace: '', xiu: '毕', longitude: signIndex * 30 + 10, retrograde: false };
    };
    const base = {
      mingZhu: '火',
      mingDu: { duZhu: '火', xiu: '尾', signBranch: '戌' },
      palaces: [],
      daylight: false,
      transforms: [],
      shensha: [],
      voidBranches: [],
    };

    // 命宫=戌：官禄=丑(3)、福德=子(2)、相貌=亥(1) 应命中五星朝拱
    const goodStars = [mk('木星', '戌'), mk('火星', '丑'), mk('土星', '子'), mk('金星', '亥'), mk('水星', '丑')];
    const goodRes = detectQizhengPatterns({ ...base, stars: goodStars });
    assert.equal(goodRes.find((p) => p.id === 'five_planets_gathering')?.matched, true);

    // 命宫=戌：田宅=未(9)、兄弟=申(10)、财帛=酉(11) 不应误判为朝命/朝官
    const badStars = [mk('木星', '未'), mk('火星', '申'), mk('土星', '酉'), mk('金星', '未'), mk('水星', '申')];
    const badRes = detectQizhengPatterns({ ...base, stars: badStars });
    assert.equal(badRes.find((p) => p.id === 'five_planets_gathering')?.matched, false);
    assert.equal(badRes.find((p) => p.id === 'four_planets_gathering')?.matched, false);
  });

  test('P1-2 印占 Shadbala 月主/年主优先取 Sankranti 入宫主星，缺省回退日出公历口径', async () => {
    // 2024-01-01 05:50 悉尼(UTC+11)已日出(~05:47)：日主按日出为月亮，月主/年主优先取 Sankranti 入宫主星
    const sydney = await vedic({
      question: '验证 Shadbala 日出日主与 Sankranti 月主年主',
      birth: { year: 2024, month: 1, day: 1, hour: 5, minute: 50, timezone: 11, latitude: -33.8688, longitude: 151.2093 },
    });
    assert.equal(sydney.data.shadbala.lords.vara, 'moon');
    assert.equal(sydney.data.shadbala.lords.masa, sydney.data.shadbala.sankrantiLords!.masa);
    assert.equal(sydney.data.shadbala.lords.varsha, sydney.data.shadbala.sankrantiLords!.varsha);

    // 2024-01-01 07:30 伦敦(UTC+0)尚未日出(~08:06)：日主仍属周日太阳，月主/年主按 Sankranti
    const londonPre = await vedic({
      question: '验证伦敦日出前',
      birth: { year: 2024, month: 1, day: 1, hour: 7, minute: 30, timezone: 0, latitude: 51.5074, longitude: -0.1278 },
    });
    assert.equal(londonPre.data.shadbala.lords.vara, 'sun');
    assert.equal(londonPre.data.shadbala.lords.masa, londonPre.data.shadbala.sankrantiLords!.masa);
    assert.equal(londonPre.data.shadbala.lords.varsha, londonPre.data.shadbala.sankrantiLords!.varsha);

    // 2024-06-01 05:20 北京(UTC+8)已日出(~04:48)：日主按日出为土星，缺省 Sankranti 时回退公历首日主星
    const beijing = await vedic({
      question: '验证北京六月初一日出后',
      birth: { year: 2024, month: 6, day: 1, hour: 5, minute: 20, timezone: 8, latitude: 39.9042, longitude: 116.4074 },
    });
    assert.equal(beijing.data.shadbala.lords.vara, 'saturn');
    assert.equal(beijing.data.shadbala.lords.masa, beijing.data.shadbala.sankrantiLords!.masa);
    const fallback = calculateShadbala({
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
      julianDay: timestampToJulianDay(Date.parse('2024-01-01T12:00:00Z')),
      longitude: 0,
      apparentSolarHour: 12,
      nodes: { rahu: 10, ketu: 190 },
      moonLatitude: 5,
    });
    assert.equal(fallback.lords.masa, 'moon');
    assert.equal(fallback.lords.varsha, 'moon');
  });

  test('P1-3 西洋合盘不对称容许度下保留对轴 4°–6° 拱相，且不产生同轴冗余重复', async () => {
    const syn = await astrolabeSynastryIndependent({
      person1: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
      person2: { year: 1992, month: 8, day: 20, hour: 14, minute: 15, timezone: 8, latitude: 31.2, longitude: 121.5 },
      options: { maxAspects: 200 },
      question: '合盘测试',
    });
    // p1.asc 与 p2.ic 夹角 ~125.18°（拱相偏差 5.18° <= 6°），而对轴 p2.mc 六合偏差 5.18° > 4°；应保留 p1.asc ↔ p2.ic 拱相
    const ascIc = syn.data.aspects.find((a) => a.person1Point === 'asc' && a.person2Point === 'ic');
    assert.ok(ascIc && ascIc.type === 'trine', '应保留 4°–6° 内的上升—天底拱相');
    // 同一轴对（如 asc vs mc/ic）不应同时出现两条等价相位
    const ascMc = syn.data.aspects.find((a) => a.person1Point === 'asc' && a.person2Point === 'mc');
    assert.equal(ascMc, undefined);
    assert.equal(syn.data.counts.evaluatedPairs, syn.data.counts.selectedPoints1 * syn.data.counts.selectedPoints2);
  });

  test('P1-4 西洋星盘希腊古典流派算法正确从 derived 读取福点，并暴露中文宫位制标签', async () => {
    const natal = await calculateStandaloneNatal({
      birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9042, longitude: 116.4074 },
    });
    const fortune = natal.derived.find((p) => p.id === 'fortune')!;
    const res = evaluateAstrolabeSchoolAlgorithms(natal, ['hellenistic', 'traditional']);
    const hellenistic = res.find((r) => r.school === 'hellenistic')!;
    assert.ok(
      hellenistic.findings.some((line) => line.includes(`福点落位：${fortune.sign}第${fortune.house}宫`)),
      hellenistic.findings.join('\n'),
    );
  });

  test('P1-5 & P2-11 人类图未满周岁婴儿太阳回归不回退至出生前年，且回归妥协通道不误标电磁', async () => {
    const infant = await humanDesign({
      question: '婴儿人类图',
      birth: { year: 2025, month: 5, day: 15, hour: 12, minute: 0, timezone: 8 },
      referenceTime: '2025-08-01T00:00:00Z',
    });
    assert.equal(infant.data.lifeReturns.solarReturn.status, 'before_first_return');
    assert.equal(infant.data.lifeReturns.solarReturn.year, 2026);
    assert.doesNotMatch(infant.prompt.text, /2024 年太阳回归/);
    assert.match(infant.prompt.text, /尚未满周岁（首次太阳回归在 2026 年）/);

    // 临近一周岁前 95 天内仍应给出首次回归前设计太阳入点
    const nearFirst = await humanDesign({
      question: '即将满周岁',
      birth: { year: 2025, month: 5, day: 15, hour: 12, minute: 0, timezone: 8 },
      referenceTime: '2026-03-01T00:00:00Z',
    });
    assert.equal(nearFirst.data.lifeReturns.solarReturn.status, 'before_first_return');
    assert.equal(nearFirst.data.lifeReturns.solarReturn.year, 2026);
    assert.equal(nearFirst.data.lifeReturns.solarReturn.upcomingDesignReturn?.year, 2026);

    // P2-11: 回归新增通道中一方 1 闸门 + 回归占满 2 闸门应标 compromise 而非 electromagnetic
    const adult = await humanDesign({
      question: '太阳回归通道',
      birth: { year: 1970, month: 3, day: 15, hour: 10, minute: 0, timezone: 8 },
      referenceTime: '2026-04-01T00:00:00Z',
    });
    const ch1034 = adult.data.lifeReturns.solarReturn.newlyBridgedChannels.find((c) => c.id === '10-34');
    assert.ok(ch1034, '应包含 10-34 通道');
    assert.equal(ch1034.kind, 'compromise');
  });

  test('P1-6 & P2-12 宿曜 split_15 闰月提示词不捏造闰7月，且凌犯区间裁剪至有效半月', async () => {
    const person1 = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, timezone: 8 };
    // 2025-08-15 = 农历乙巳年闰六月廿二
    const lateHalf = await suyao({
      question: '闰月后半月流日',
      person1,
      targetDate: { year: 2025, month: 8, day: 15 },
      options: { leapMonthPolicy: 'split_15' },
    });
    assert.doesNotMatch(lateHalf.prompt.text, /闰7月/);
    assert.match(lateHalf.prompt.text, /闰6月（宿曜按七月起例）/);
    assert.deepEqual(lateHalf.data.timing.month.ryohan, { startLunarDay: 16, endLunarDay: 29 });
    assert.equal(lateHalf.data.timing.day.isRyohan, true);

    // 2025-07-28 = 农历乙巳年闰六月初四
    const earlyHalf = await suyao({
      question: '闰月前半月流日',
      person1,
      targetDate: { year: 2025, month: 7, day: 28 },
      options: { leapMonthPolicy: 'split_15' },
    });
    assert.deepEqual(earlyHalf.data.timing.month.ryohan, { startLunarDay: 7, endLunarDay: 15 });
    assert.equal(earlyHalf.data.timing.day.isRyohan, false);
  });

  test('P2-7 西洋周期扫描在编程直调 pageDays >= 13 时不因月相角回绕漏掉交食', async () => {
    const natal = await calculateStandaloneNatal({
      birth: { year: 1990, month: 5, day: 15, hour: 10, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
    });
    for (const pageDays of [13, 30]) {
      let cursor: string | null = '2024-01-01T00:00:00.000Z';
      const found: Array<{ eclipse?: string; utcDateTime: string }> = [];
      while (cursor) {
        const page = scanAstrolabePeriod(
          { start: '2024-01-01T00:00:00.000Z', end: '2025-01-01T00:00:00.000Z', cursor, pageDays, kinds: ['eclipse'], bodies: ['sun', 'moon'] },
          natal.input.birth,
          natal,
        );
        found.push(...page.events);
        cursor = page.page.nextCursor;
      }
      assert.equal(found.length, 4, `pageDays=${pageDays} 应完整检出 2024 年 4 次交食`);
      assert.ok(found.some((e) => e.eclipse === 'solar_total' && e.utcDateTime.startsWith('2024-04-08')));
    }
  });

  test('P2-8 & P2-9 七政压缩洞微大限虚岁落在所列区间内，且月度周期事件涵盖月孛', async () => {
    const qz = await qizheng({
      question: '2011年运势',
      birth: { year: 2000, month: 11, day: 23, hour: 12, minute: 0, timezone: 8, latitude: 39.9, longitude: 116.4 },
      gender: 'male',
      flow: { kind: 'year', year: 2011 },
    });
    const limits = qz.data.timeLords!;
    const ageVal = Number((limits.elapsedAgeYears + 1).toFixed(2));
    assert.ok(ageVal >= limits.currentMajorLimit.startNominalAge && ageVal < limits.currentMajorLimit.endNominalAge);
    assert.ok(qz.prompt.text.includes(`洞微大限：虚岁${ageVal.toFixed(2)}岁行${limits.currentMajorLimit.signBranch}宫${limits.currentMajorLimit.palace}`));

    // 月度扫描包含月孛(水余)
    const monthly = scanPeriodEvents({
      mode: 'monthly',
      startUtcMs: Date.UTC(2024, 0, 1),
      endUtcMs: Date.UTC(2024, 1, 1),
      timezone: 8,
      nodeModel: 'true',
      natalStars: qz.data.stars.map(({ name, longitude }) => ({ name, longitude })),
      palaces: qz.data.twelvePalaces.map(({ palace, signIndex, signBranch }) => ({ palace, signIndex, signBranch })),
    });
    assert.ok(monthly.events.some((e) => e.movingStar === '月孛(水余)'), '月度扫描应产出月孛(水余)相位/换宫事件');
  });

  test('P2-10 印占水星处女座 15°–30° 伟人格判为入本垣(own_sign_kendra)而非曜升', async () => {
    const res = await vedic({
      question: '水星伟人格验证',
      birth: { year: 2024, month: 10, day: 5, hour: 6, minute: 0, timezone: 8, latitude: 39.9042, longitude: 116.4074 },
    });
    const mercury = res.data.grahas.mercury;
    assert.equal(mercury.dignityState, 'own');
    const bhadra = res.data.yogas.verifiedList.find((y) => y.id === 'mahapurusha_mercury')!;
    assert.equal(bhadra.present, true);
    assert.equal(bhadra.triggers[0].rule, 'own_sign_kendra');
    assert.doesNotMatch(bhadra.triggers[0].evidence, /曜升/);
  });

  test('P2-13 星图地理南半球纬度带输出 °S 而非硬编码 °N', () => {
    const jd = timestampToJulianDay(Date.UTC(1990, 4, 15, 2, 30, 0));
    const acg = calculateAstrocartographySummary(jd, { latBand: [-40, -20], maxOrbDeg: 0.0001 });
    assert.match(acg.summaryText, /40°–20°S/);
    assert.doesNotMatch(acg.summaryText, /°N/);
  });

  test('#98 #2/#3/#12 西洋星盘与七政四余 PromptMeta 准确反映分页与 timingMode', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };

    // astrolabe: 单页完整 period -> isPaginated=false；多页 period -> isPaginated=true；timingMode=natal 无 flow -> hasTiming=false
    const abOnePage = await astrolabeIndependent({
      question: '本命与短周期',
      birth,
      flow: { reference: { kind: 'day', year: 2026, month: 6, day: 1 }, period: { start: '2026-06-01T00:00:00Z', end: '2026-06-01T12:00:00Z', pageDays: 7 } },
    });
    assert.equal(abOnePage.promptMeta.isPaginated, false);

    const abMultiPage = await astrolabeIndependent({
      question: '多页周期',
      birth,
      flow: { reference: { kind: 'day', year: 2026, month: 6, day: 1 }, period: { start: '2026-06-01T00:00:00Z', end: '2026-06-20T00:00:00Z', pageDays: 7 } },
    });
    assert.equal(abMultiPage.promptMeta.isPaginated, true);

    const abNatalAuto = await astrolabeIndependent({ question: '本命', birth });
    assert.equal(abNatalAuto.promptMeta.hasTiming, true);
    assert.equal(buildAstrolabePromptMeta(abNatalAuto.data, 'natal').hasTiming, false);
    const abNatalOnly = await astrolabeIndependent({ question: '本命', birth }, undefined, { timingMode: 'natal' });
    assert.equal(abNatalOnly.promptMeta.hasTiming, false);

    // astrolabe-range & qizheng-range: 完整区间 isPaginated=false；不完整分页 isPaginated=true；timingMode 控制 hasTiming
    const abrComplete = await astrolabeRange({
      question: '测试', birth,
      range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
    });
    assert.equal(abrComplete.promptMeta.isPaginated, false);
    assert.equal(abrComplete.promptMeta.hasTiming, true);
    assert.equal(buildAstrolabeRangePromptMeta(abrComplete.data, 'natal').hasTiming, false);

    const qzNatalAuto = await qizheng({ question: '本命', birth });
    assert.equal(qzNatalAuto.promptMeta.hasTiming, true);
    assert.equal(buildQizhengPromptMeta(qzNatalAuto.data, 'natal').hasTiming, false);
    const qzNatalOnly = await qizheng({ question: '本命', birth }, undefined, { timingMode: 'natal' });
    assert.equal(qzNatalOnly.promptMeta.hasTiming, false);

    const qzrComplete = await qizhengRange({
      question: '测试', birth,
      range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
    });
    assert.equal(qzrComplete.promptMeta.isPaginated, false);
    assert.equal(qzrComplete.promptMeta.hasTiming, true);
    assert.equal(buildQizhengRangePromptMeta(qzrComplete.data, 'natal').hasTiming, false);

    const qzrPartial = await qizhengRange({
      question: '测试', birth,
      range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 1 },
    });
    assert.equal(qzrPartial.promptMeta.isPaginated, true);
  });

  test('scanAstrolabePeriod 显式拒绝非法起止时刻、游标与 pageDays', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const natal = (await astrolabeIndependent({ question: '本命', birth })).data.natal;
    assert.throws(
      () => scanAstrolabePeriod({ start: '2026-06-01T00:00:00Z', end: '2026-06-02T00:00:00Z', pageDays: 0 }, birth, natal),
      /正整数/,
    );
    assert.throws(
      () => scanAstrolabePeriod({ start: 'invalid-date', end: '2026-06-02T00:00:00Z', pageDays: 1 }, birth, natal),
      /周期终点须晚于起点/,
    );
    assert.throws(
      () => scanAstrolabePeriod({ start: '2026-06-01T00:00:00Z', end: '2026-06-02T00:00:00Z', cursor: 'bad', pageDays: 1 }, birth, natal),
      /周期游标/,
    );
  });
});

describe("astrology technique accuracy", () => {
  const jd = (iso: string) => timestampToJulianDay(Date.parse(iso));

  test('印度占星：Ashtakavarga 三合约简、同主约简与 Rashi/Graha Pinda 精确算子', () => {
    // Trikona Shodhana: 含0不约简([0,4,8]:4,0,2)、全等归零、全>0减最小值([1,5,9]:2,1,3->1,0,2)
    assert.deepEqual(trikonaShodhana([4, 2, 3, 5, 0, 1, 6, 4, 2, 3, 5, 1]), [4, 1, 0, 4, 0, 0, 3, 3, 2, 2, 2, 0]);
    assert.deepEqual(trikonaShodhana([3, 0, 0, 0, 3, 0, 0, 0, 3, 0, 0, 0]), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    // Ekadhipatya Shodhana 四种占宫情形（Mars 双主白羊0/天蝎7）
    const baseTrikona = Object.fromEntries(ASHTAKAVARGA_PLANETS.map((p) => [p, Array(12).fill(0)])) as Record<AshtakavargaPlanet, number[]>;
    // 1) 双空不等 -> 同减至小值；2) 双空相等 -> 归零；3) 一占一空：空<=占归零，空>占降至占宫值
    const refEmpty = { lagna: 0, sun: 4, moon: 3, mars: 0, mercury: 5, jupiter: 8, venus: 1, saturn: 9 };
    // Mars(0,7): 0被火星占、7空且2<=5 -> 5, 0
    baseTrikona.mars[0] = 5; baseTrikona.mars[7] = 2; // 占5空2 -> 5, 0
    baseTrikona.venus[1] = 4; baseTrikona.venus[6] = 6; // 金牛1被金星占，天秤6空且6>4 -> 4, 4
    baseTrikona.jupiter[8] = 5; baseTrikona.jupiter[11] = 3; // 射手8被木星占，双鱼11空且3<=5 -> 5, 0
    baseTrikona.saturn[9] = 4; baseTrikona.saturn[10] = 4; // 摩羯9被土星占，水瓶10空且4<=4 -> 4, 0
    baseTrikona.mercury[2] = 3; baseTrikona.mercury[5] = 3; // 双子2空、处女5被水星占，3<=3 -> 0, 3
    const eka = applyEkadhipatyaShodhana(baseTrikona, refEmpty);
    assert.deepEqual([eka.mars[0], eka.mars[7]], [5, 0]);
    assert.deepEqual([eka.venus[1], eka.venus[6]], [4, 4]);
    assert.deepEqual([eka.jupiter[8], eka.jupiter[11]], [5, 0]);
    assert.deepEqual([eka.saturn[9], eka.saturn[10]], [4, 0]);
    assert.deepEqual([eka.mercury[2], eka.mercury[5]], [0, 3]);
    // 再单独核查双空不等（太阳木火移出0/7后，Mars 双空 -> 均减至小值 2, 2），并按 BPHS Ch.70 验证 7 曜全部 BAV 皆须约简全部 5 对双主宫
    const refBothEmpty = { ...refEmpty, mars: 4 };
    const ekaBothEmpty = applyEkadhipatyaShodhana(baseTrikona, refBothEmpty);
    assert.deepEqual([ekaBothEmpty.mars[0], ekaBothEmpty.mars[7]], [2, 2]);
    const fullPairsRow = [5, 4, 3, 0, 0, 3, 6, 2, 5, 4, 4, 3];
    const allPlanetsTrikona = Object.fromEntries(ASHTAKAVARGA_PLANETS.map((p) => [p, fullPairsRow.slice()])) as Record<AshtakavargaPlanet, number[]>;
    const ekaAll = applyEkadhipatyaShodhana(allPlanetsTrikona, refEmpty);
    for (const p of ASHTAKAVARGA_PLANETS) {
      assert.deepEqual(ekaAll[p], [5, 4, 0, 0, 0, 3, 4, 0, 5, 4, 0, 0], `${p} BAV 须完成全部 5 对双主宫同主约简`);
    }

    // 实盘 Pinda 与 calculateAshtakavarga 内联结果一致
    const av = calculateAshtakavarga(refEmpty);
    const manualTrikona = applyTrikonaShodhana(av.bavBySign);
    const manualEka = applyEkadhipatyaShodhana(manualTrikona, refEmpty);
    const manualPinda = calculateAshtakavargaPinda(manualEka, refEmpty);
    assert.deepEqual(av.trikonaShodhana, manualTrikona);
    assert.deepEqual(av.ekadhipatyaShodhana, manualEka);
    assert.deepEqual(av.shodhyaPinda, manualPinda);
    assert.ok(av.shodhyaPinda.totalShodhyaPinda > 0);
  });

  test('印度占星：Shadbala Chesta 8态/见距、Drik 分段、Yuddha 力差转移与 Bhava Bala 12宫', () => {
    // Drik Bala 分段断点精确值
    assert.equal(aspectVirupas(0, []), 0);
    assert.equal(aspectVirupas(30, []), 0);
    assert.equal(aspectVirupas(60, []), 15);
    assert.equal(aspectVirupas(90, []), 45);
    assert.equal(aspectVirupas(120, []), 30);
    assert.equal(aspectVirupas(150, []), 0);
    assert.equal(aspectVirupas(180, []), 60);
    assert.equal(aspectVirupas(240, []), 30);
    assert.equal(aspectVirupas(300, []), 0);
    assert.equal(aspectVirupas(60, [3, 10]), 60); // 土星第3眼
    assert.equal(aspectVirupas(270, [3, 10]), 60); // 土星第10眼
    assert.equal(aspectVirupas(90, [4, 8]), 60); // 火星第4眼
    assert.equal(aspectVirupas(210, [4, 8]), 60); // 火星第8眼
    assert.equal(aspectVirupas(120, [5, 9]), 60); // 木星第5眼
    assert.equal(aspectVirupas(240, [5, 9]), 60); // 木星第9眼
    // 特殊眼照严禁向前一宫外泄，angle >= 300 归零
    assert.equal(aspectVirupas(45, [3, 10]), 7.5);
    assert.equal(aspectVirupas(75, [3, 10]), 60);
    assert.equal(aspectVirupas(255, [3, 10]), 22.5);
    assert.equal(aspectVirupas(310, [3, 10]), 0);
    assert.equal(aspectVirupas(75, [4, 8]), 30);
    assert.equal(aspectVirupas(105, [5, 9]), 37.5);

    // Chesta Kendra 见距 & 8-Gati
    assert.equal(computeChestaKendra('mars', 190, 10).virupas, 60);
    assert.equal(computeChestaKendra('mars', 10, 10).virupas, 0);

    // Yuddha Bala 战争力差转移 + Bhava Bala 12 宫
    const baseInput: ShadbalaInput = {
      planets: {
        sun: { lon: 10, speed: 1, dec: 4, lat: 0 },
        moon: { lon: 190, speed: 13.2, dec: -4, lat: 0 },
        mars: { lon: 100.2, speed: 0.524, dec: 18, lat: 1.5 },
        mercury: { lon: 100.8, speed: 1.8, dec: 18, lat: 0.3 }, // 经度差 0.6° <= 1°, 火星黄纬更北为胜
        jupiter: { lon: 250, speed: -0.05, dec: -20, lat: 0 },
        venus: { lon: 340, speed: 1.2, dec: -8, lat: 0 },
        saturn: { lon: 290, speed: 0.0335, dec: -21, lat: 0 },
      },
      navamshaSigns: { sun: 3, moon: 9, mars: 0, mercury: 0, jupiter: 5, venus: 11, saturn: 9 },
      ascendant: 15,
      midheaven: 285,
      julianDay: jd('2026-06-15T12:00:00Z'),
      longitude: 0,
      apparentSolarHour: 12,
      nodes: { rahu: 50, ketu: 230 },
      moonLatitude: 0,
      eclipseAtBirth: null,
    };
    const sb = calculateShadbala(baseInput);
    assert.equal(sb.yuddhaWars.length, 1);
    assert.equal(sb.yuddhaWars[0]!.winner, 'mars');
    assert.equal(sb.yuddhaWars[0]!.loser, 'mercury');
    const marsItem = sb.ranking.find((r) => r.key === 'mars')!;
    const mercItem = sb.ranking.find((r) => r.key === 'mercury')!;
    assert.ok(marsItem.components.yuddha > 0);
    assert.ok(Math.abs(marsItem.components.yuddha + mercItem.components.yuddha) < 1e-9);
    assert.equal(marsItem.details.gati, 'sama');
    assert.equal(mercItem.details.gati, 'atichara');
    assert.equal(sb.ranking.find((r) => r.key === 'jupiter')!.details.gati, 'vakra');

    // Bhava Bala 12宫检查
    assert.equal(sb.bhavaBala.houses.length, 12);
    assert.ok(sb.bhavaBala.strongestHouse >= 1 && sb.bhavaBala.strongestHouse <= 12);
    assert.ok(sb.bhavaBala.weakestHouse >= 1 && sb.bhavaBala.weakestHouse <= 12);
    const manualBhava = calculateBhavaBala({
      ascendant: baseInput.ascendant,
      planets: baseInput.planets,
      grahaTotalVirupas: Object.fromEntries(sb.ranking.map((r) => [r.key, r.totalVirupas])) as Record<AshtakavargaPlanet, number>,
      benefic: { sun: false, moon: sb.phase.moonBenefic, mars: false, mercury: sb.phase.mercuryBenefic, jupiter: true, venus: true, saturn: false },
    });
    assert.deepEqual(sb.bhavaBala, manualBhava);
  });

  test('印度占星：Savana 360年 vs 365.25回归年、Sookshma 4/5级与 adjudication 拆分导出兼容', async () => {
    assert.equal(daysPerDashaYear('julian_365_25'), DAY_PER_DASHA_YEAR);
    assert.equal(daysPerDashaYear('savana_360'), SAVANA_DASHA_YEAR_DAYS);
    assert.equal(daysPerDashaYear('tropical_365_2422'), TROPICAL_DASHA_YEAR_DAYS);

    const t0 = jd('1990-05-15T06:30:00Z');
    const julian = dashaTimeline(VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, 'sun', t0, 6, DAY_PER_DASHA_YEAR);
    const savana = dashaTimeline(VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, 'sun', t0, 6, SAVANA_DASHA_YEAR_DAYS);
    assert.equal(julian[0]!.end - julian[0]!.start, 6 * 365.25);
    assert.equal(savana[0]!.end - savana[0]!.start, 6 * 360);

    const drill = computeVimshottariDrilldown(julian[0]!, t0 + 100, undefined, t0);
    assert.ok(drill.antar && drill.pratyantar && drill.sookshma && drill.prana);
    assert.ok(drill.sookshma.startJd >= drill.pratyantar.startJd && drill.sookshma.endJd <= drill.pratyantar.endJd);

    const data = await calculateVedicData({
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      referenceTime: '2026-06-15T12:00:00Z',
    });
    assert.ok(data.dashas.active?.vimshottari.sookshmaKey);
    assert.ok(data.dashas.active?.vimshottari.sookshmaPeriod);
    assert.ok(data.shadbala.bhavaBala.houses.length === 12);
    assert.equal(typeof buildVedicDashaAdjudication, 'function');
    assert.equal(typeof buildVedicGocharaSection, 'function');
    assert.equal(typeof evaluateD9DignityState, 'function');
    assert.equal(typeof describeVedicGrahaRuleRole, 'function');
  });

  test('西洋推运：法达夜盘交点插位与副限边界、太阳弧/小限、黄道释放纯算 L1/L2 与 compact 拆分兼容', () => {
    // Firdaria 夜盘 Al-Biruni vs Bonatti 南北交点位置及精确7段副限边界
    const birthIso = '1990-05-15T14:30:00Z';
    const tlAl = calculateFirdariaTimeline(birthIso, false, 'al-biruni');
    const tlBo = calculateFirdariaTimeline(birthIso, false, 'bonatti');
    assert.deepEqual(tlAl.map((p) => p.ruler), ['月亮', '土星', '木星', '火星', '太阳', '金星', '水星', '北交点', '南交点']);
    assert.deepEqual(tlBo.map((p) => p.ruler), ['月亮', '土星', '木星', '火星', '北交点', '南交点', '太阳', '金星', '水星']);
    assert.equal(tlBo[4]!.startAge, 39);
    assert.equal(tlBo[4]!.endAge, 42);
    assert.equal(tlAl[0]!.subPeriods.length, 7);
    // 在月亮主限第2/7段精确边界（9/7 年）不退回第1段
    const exactSub2Ms = Date.parse(tlAl[0]!.subPeriods[1]!.startUtcIso);
    const snapAtBoundary = calculateFirdaria(birthIso, new Date(exactSub2Ms + 1000).toISOString(), false, 'al-biruni');
    assert.equal(snapAtBoundary?.subIndex, 2);

    // Zodiacal Releasing 纯算函数（含福点精神点同宫移宫、L1/L2、Loosing of the Bond）
    const sameLot = calculateZodiacalReleasingSchedule({
      fortuneSignIndex: 3, // Cancer
      spiritSignIndex: 3,  // Same sign -> Spirit releases from Leo (4)
      natalJd: jd('1990-05-15T06:30:00Z'),
      targetJd: jd('2015-05-15T06:30:00Z'),
      maxYears: 60,
    });
    assert.equal(sameLot.fortune.releasingStartSignIndex, 3);
    assert.equal(sameLot.spirit.releasingStartSignIndex, 4);
    assert.ok(sameLot.fortune.l1Periods[0]!.l2Periods.some((l2) => l2.isLoosingOfBond && l2.signIndex === 9)); // Cancer -> Capricorn
    const lbEvents = computeLoosingOfBondTimeline(3, jd('1990-05-15T06:30:00Z'), 60);
    assert.equal(lbEvents[0]!.jumpToSignZh, '摩羯');
    assert.equal(typeof calculateAstroProfection, 'function');
    assert.equal(typeof buildAstrolabeCompactProfection, 'function');
    assert.equal(typeof buildLightweightOuterTransitSection, 'function');
    assert.equal(typeof buildExtendedSolarReturnAnchors, 'function');
  });

  test('卜卦事件引擎：跨0°白羊、传递光线、收集光线、Refranation/Prohibition/Frustration 与月亮空亡', () => {
    // 月亮跨白羊0°或双鱼末度事件扫描与 VoC
    const vocChart = calculateHoraryData({
      divinationTime: '2026-02-09T18:00:00Z',
      horary: { latitude: 39.9, longitude: 116.4, houseSystem: 'regiomontanus', quesitedHouse: 7 },
    });
    assert.equal(vocChart.voidOfCourse.isVoid, false);
    // 月亮恰至同座末度后不再有正相位（构造合成盘面核验 VoC 与 Translation/Collection/Refranation）
    const raw = Object.fromEntries(
      (['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'] as const).map((k) => [k, { lon: 100, speed: 0.5 }]),
    ) as Parameters<typeof scanHoraryMoonEvents>[2];
    raw.moon = { lon: 29.9, speed: 13.0 };
    raw.sun = { lon: 40, speed: 1.0 };
    raw.mercury = { lon: 45, speed: 1.2 };
    raw.venus = { lon: 50, speed: 1.0 };
    raw.mars = { lon: 55, speed: 0.5 };
    raw.jupiter = { lon: 65, speed: 0.08 };
    raw.saturn = { lon: 75, speed: 0.03 };
    const dummyEngine = {
      longitude: (body: string, t: number) => raw[body as keyof typeof raw].lon + raw[body as keyof typeof raw].speed * (t - 2460000),
    };
    const moonEvents = scanHoraryMoonEvents(dummyEngine as Parameters<typeof scanHoraryMoonEvents>[0], 2460000, raw);
    assert.equal(moonEvents.sign, 'Aries');
    assert.equal(moonEvents.nextAspectBeforeSignExit, null);

    // Refranation：速度变化较大但仍在半日内反向（验证不再被 speedBound*dt 漏判）
    const refRaw = {
      ...raw,
      mars: { lon: 10, speed: 0.05 },
      saturn: { lon: 10.08, speed: 0.01 },
    };
    const turnJd = 2460000;
    // 相对速度在 (0.05-0.01)/0.28 日归零，火星自身停驻在 0.05/0.28 日。
    const refEngine = {
      longitude: (body: string, t: number) => {
        const dt = t - turnJd;
        if (body === 'mars') return 10 + 0.05 * dt - 0.14 * dt * dt;
        if (body === 'saturn') return 10.08 + 0.01 * dt;
        return refRaw[body as keyof typeof refRaw].lon + refRaw[body as keyof typeof refRaw].speed * dt;
      },
    };
    const asp = queryPairAspect('mars', 'saturn', refRaw, { conjunction: 8, sextile: 6, square: 7, trine: 8, opposition: 8 });
    assert.equal(asp?.phase, 'applying');
    const perf = evaluateSignificatorPerfection(refEngine, refRaw, turnJd, asp!);
    assert.equal(perf?.status, 'refranation', JSON.stringify(perf));
    assert.ok(Math.abs(perf.julianDay - turnJd - 1 / 7) < 1e-7);
    assert.equal(typeof detectLightTransfers, 'function');
    assert.equal(typeof evaluateRadicality, 'function');
  });

  test('七政四余、人类图、宿曜与天文底座：洞微交限/顶度/192交叉/PHS/三九对称/ΔT连续与高纬宫制', () => {
    // 1. 七政：洞微交限列表 + 顶度伤克与夹辅
    const dummyPalaces = ['命宫', '财帛', '兄弟', '田宅', '男女', '奴仆', '妻妾', '迁移', '疾厄', '官禄', '福德', '相貌'].map((palace, i) => ({
      palace,
      signIndex: i,
      signBranch: '子丑寅卯辰巳午未申酉戌亥'[i]!,
    }));
    const mansionBounds = Array.from({ length: 28 }, (_, i) => ({
      mansion: '角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸'[i]!,
      longitude: i * (360 / 28),
      widthDegrees: 360 / 28,
    }));
    const tl = timeLords({
      birthYear: 1990, flowYear: 2026,
      birthTimestamp: Date.parse('1990-05-15T06:30:00Z'), flowTimestamp: Date.parse('2026-05-15T06:30:00Z'),
      palaces: dummyPalaces, mingDu: { degreeInSign: 15 },
      mansionBoundaries: mansionBounds,
    });
    const handovers = listDongweiHandovers(tl.majorLimits);
    assert.equal(handovers.length, 12);
    assert.equal(handovers[0]!.handoverElapsedAge, 0);
    assert.equal(handovers[1]!.handoverElapsedAge, 15);
    assert.equal(resolveDongweiMajorLimit(tl.majorLimits, 15, mansionBounds, 16, true).palace, '相貌');
    assert.equal(Object.keys(QIZHENG_TEN_STEM_TRANSFORMS).length, 10);

    const ding = evaluateQizhengDingDuAndFlanking({
      mingZhu: '土星',
      mingDu: { longitude: 15.0, duZhu: '木星', signBranch: '子' },
      stars: [
        { name: '金星', longitude: 15.4, signBranch: '子', palace: '命宫', xiu: '虚' }, // 金克木度主 -> 难 -> afflicting
        { name: '水星', longitude: 45, signBranch: '丑', palace: '财帛', xiu: '牛' },
        { name: '太阴', longitude: 345, signBranch: '亥', palace: '相貌', xiu: '室' },
      ],
    });
    assert.equal(ding.dingDuHits[0]!.star, '金星');
    assert.equal(ding.dingDuHits[0]!.tightness, 'exact');
    assert.equal(ding.dingDuHits[0]!.polarity, 'afflicting');
    assert.equal(ding.flanking.isFlanked, true);

    // 2. 人类图：192 轮回交叉非空 & PHS Tone 1-3 左 / 4-6 右全边界
    let crossCount = 0;
    for (let g = 1; g <= 64; g++) {
      const entry = CROSSES_BY_SUN_GATE[g];
      for (const ang of ['rightAngle', 'juxtaposition', 'leftAngle'] as const) {
        assert.ok(entry[ang]?.zh && entry[ang]?.en);
        crossCount++;
      }
    }
    assert.equal(crossCount, 192);
    assert.equal(Object.keys(PROFILES_META).length, 12);

    for (let tone = 1; tone <= 6; tone++) {
      const sub = longitudeToGateSubstructure(RAVE_MANDALA_START_DEG + ((tone - 1) * 5 + 2) / 192);
      assert.equal(sub.tone, tone);
    }
    const makeActs = (line: number, tone: number) =>
      ['sun', 'earth', 'north_node', 'south_node', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].map((body) => ({
        body: body as Parameters<typeof analyzeBodyGraphFromActivations>[0]['personalityActivations'][number]['body'],
        gate: 41, line, color: 1, tone, base: 1,
      }));
    assert.equal(analyzeBodyGraphFromActivations({ personalityActivations: makeActs(1, 3), designActivations: makeActs(3, 3) }).variables.code, 'PLL DLL');
    assert.equal(analyzeBodyGraphFromActivations({ personalityActivations: makeActs(1, 4), designActivations: makeActs(3, 4) }).variables.code, 'PRR DRR');

    // 3. 宿曜：负步距规范化 & 27x27 三九距离对称性
    assert.equal(sanjiuRole(-1), '亲');
    assert.equal(sanjiuRole(27), '命');
    for (let a = 0; a < 27; a++) {
      for (let b = 0; b < 27; b++) {
        const ab = computeSanjiuRelation(a, b);
        const ba = computeSanjiuRelation(b, a);
        assert.equal(ab.distance, ba.distance);
        assert.equal(ab.relationType, ba.relationType);
        assert.equal(ab.minDistance, sanjiuDistance(b - a).minDistance);
      }
    }
    assert.equal(evaluateSanKuWithRyohan(0, true).rokugai, '命宿');

    // 4. 天文底座：ΔT 分段连续性（跳跃 < 0.1s，含 1899 前历史分段与 2005–2025 Hermite 衔接）+ 极圈分宫安全无 NaN
    for (const b of [1600, 1700, 1800, 1860, 1900, 1920, 1941, 1961, 1986, 2005, 2025, 2050, 2150]) {
      const jump = Math.abs(estimateDeltaTSeconds(b) - estimateDeltaTSeconds(b - 1e-6));
      assert.ok(jump < 0.5, `DeltaT jump at ${b}: ${jump}`);
    }
    assert.ok(estimateDeltaTSeconds(1898) < 0 && Number.isFinite(estimateDeltaTSeconds(1898)));
    assert.ok(estimateDeltaTSeconds(2202) > 150 && Number.isFinite(estimateDeltaTSeconds(2202)));
    assert.throws(() => estimateDeltaTSeconds(Number.NaN), (e: unknown) => e instanceof DomainError);
    assert.throws(() => estimateDeltaTSeconds(Number.POSITIVE_INFINITY), (e: unknown) => e instanceof DomainError);

    const sampleJd = jd('2026-06-21T12:00:00Z');
    for (const hs of ['placidus', 'koch', 'regiomontanus', 'campanus', 'alcabitius'] as const) {
      for (const lat of [66.55, 66.56, 67, 75, -66.56, -70]) {
        const ch = westernChartAt(embeddedEphemeris, sampleJd, lat, 20, { houseSystem: hs, zodiac: 'tropical', aspects: {} });
        assert.equal(ch.cusps.length, 12);
        assert.ok(ch.cusps.every(Number.isFinite));
        assert.ok(Math.abs(signedDegreesDifference(ch.angles.asc, ch.angles.asc)) === 0);
        assert.ok(shortestArcDegrees(ch.angles.asc, ch.angles.mc) >= 0);
      }
    }
  });

  test('P0/P1 治本回归：七政恩难主客与太阴不自同宫、卜卦空亡隔离、西占返照分离/范围脱敏、印占分盘不碰撞、人类图分行、宿曜双人双口径', async () => {
    // 1. 七政格局：enStars/nanStars 严格以 mingZhu 为主体，太阳(火)为土命主恩星不误判难星犯度；太阴(水)为火命主难星不自同宫太阴
    const fireDuVsEarthMing = detectQizhengPatterns({
      stars: [
        { name: '太阳', longitude: 10, signBranch: '戌', palace: '命宫', xiu: '奎', retrograde: false },
        { name: '太阴', longitude: 200, signBranch: '辰', palace: '迁移', xiu: '角', retrograde: false },
      ],
      palaces: [],
      daylight: true,
      mingZhu: '土',
      mingDu: { duZhu: '金', xiu: '奎', signBranch: '戌' },
      transforms: [],
      shensha: [],
      voidBranches: [],
    });
    assert.equal(fireDuVsEarthMing.find((p) => p.id === 'nan_star_offend_du')?.matched, false);
    const enMatch = fireDuVsEarthMing.find((p) => p.id === 'en_star_guard_ming');
    assert.equal(enMatch?.matched, true);
    assert.ok(enMatch?.evidence.every((e) => e.includes('生扶命主')));

    const moonSelfCheck = detectQizhengPatterns({
      stars: [
        { name: '太阴', longitude: 160, signBranch: '巳', palace: '奴仆', xiu: '翼', retrograde: false },
        { name: '水星', longitude: 162, signBranch: '巳', palace: '奴仆', xiu: '翼', retrograde: false },
      ],
      palaces: [],
      daylight: false,
      mingZhu: '火',
      mingDu: { duZhu: '木', xiu: '尾', signBranch: '戌' },
      transforms: [],
      shensha: [],
      voidBranches: [],
    });
    assert.equal(moonSelfCheck.find((p) => p.id === 'en_star_guard_ming')?.matched, false);

    // 七政 2026 生日前补全当年 /生日后满X岁→，且无 L13 长行墙
    const qzYear = await calculate('qizheng', {
      question: '2026年运势与流曜格局如何？',
      birth: { year: 1999, month: 11, day: 2, hour: 12, minute: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
      flow: { kind: 'year', year: 2026 },
      currentTime: '2026-10-04T06:00:00Z',
    });
    assert.match(qzYear.prompt.text, /2026丙午\([^)]+\/生日后满27岁→/u);
    assert.ok(Math.max(...qzYear.prompt.text.split('\n').map((l) => l.length)) <= 260);

    // 2. 卜卦月亮空亡：禁止在【审盘警示与月亮动向】输出过去已出离相位为后续精确成相序，且无单向接纳单行墙
    const hrVoc = await calculate('horary', {
      question: '买房交易能否顺利？',
      divinationTime: '2026-10-04T12:00:00Z',
      horary: { latitude: 40.71, longitude: -74.01, quesitedHouse: 4, houseSystem: 'regiomontanus' },
    });
    assert.equal(hrVoc.data.voidOfCourse.isVoid, true);
    assert.doesNotMatch(hrVoc.prompt.text, /出座前月亮后续精确成相序/u);
    assert.doesNotMatch(hrVoc.prompt.text, /- 单向接纳：/u);

    // 3. 西洋星盘返照无度数宫位粘连，astrolabe-range 3 秒完整覆盖且未成年第 5/7 宫脱敏
    const astSr = await calculate('astrolabe', {
      question: '2026年和2027年太阳返照怎么看？',
      currentTime: '2026-10-04T06:00:00Z',
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['solar-return', 'transit'] },
      birth: { year: 1995, month: 2, day: 10, hour: 12, minute: 0, latitude: 65.0121, longitude: 25.4651, timezone: 2 },
    });
    assert.doesNotMatch(astSr.prompt.text, /\d+\.\d+°第\d+宫/u);
    assert.match(astSr.prompt.text, /\d+\.\d+°，第\d+宫/u);

    const astRange = await calculate('astrolabe-range', {
      question: '孩子出生秒误差影响有哪些？',
      currentTime: '2026-10-04T06:00:00Z',
      birth: { year: 2024, month: 5, day: 1, hour: 10, minute: 0, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
      range: { start: '2024-05-01T10:00:00+08:00', end: '2024-05-01T10:00:02+08:00', pageSize: 2 },
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['profection'] },
    });
    assert.equal(astRange.data.range.complete, true);
    assert.doesNotMatch(astRange.prompt.text, /下一页游标|本页覆盖|【本页分支/u);
    assert.doesNotMatch(astRange.prompt.text, /创造·恋爱|合作·伴侣/u);

    // 4. 印占高阶分盘唯一二字星座（消除 天/双 碰撞）
    const vedicSample = await calculate('vedic', {
      question: '我的事业与房产配置如何？',
      referenceTime: '2026-10-04T06:00:00Z',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      prompt: { includeClassics: true, topic: 'life' },
    });
    const vargaFormatted = formatHigherVargaSummary(vedicSample.data.vargas);
    assert.match(vargaFormatted, /白羊|金牛|双子|巨蟹|狮子|处女|天秤|天蝎|射手|摩羯|水瓶|双鱼/u);
    assert.doesNotMatch(vargaFormatted, /\d+宫(?:天|双)(?![秤蝎子鱼])/u);

    // 5. 人类图：消除嵌套 `- ...：- [...]：` 且统一称「自我与方向（G）中心」
    const hd = await calculate('human-design', {
      question: '我的中心能量与过境状态如何？',
      referenceTime: '2026-10-04T06:00:00Z',
      birth: { year: 1995, month: 2, day: 10, hour: 12, minute: 0, latitude: 65.0121, longitude: 25.4651, timezone: 2 },
    });
    assert.doesNotMatch(hd.prompt.text, /- 悬空与待接通配对：-\s*\[/u);
    assert.match(hd.prompt.text, /自我与方向（G）中心/u);

    // 6. 宿曜双人含 targetDate：甲乙双方均出现且明确区分 28宿演禽值日 vs 27宿历表日宿
    const syPair = await calculate('suyao', {
      question: '今日合作关系与值日宿如何？',
      person1: { name: '陈先生', year: 1990, month: 5, day: 15, timezone: 8 },
      person2: { name: '林女士', year: 1992, month: 8, day: 12, timezone: 8 },
      targetDate: { year: 2026, month: 10, day: 4 },
    });
    assert.match(syPair.prompt.text, /陈先生（农历宿）：/u);
    assert.match(syPair.prompt.text, /林女士（农历宿）：/u);
    assert.match(syPair.prompt.text, /口径A·28宿演禽值日/u);
    assert.match(syPair.prompt.text, /口径B·27宿历表日宿/u);
  });

  const baseBirth = {
    year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0,
    latitude: 39.9042, longitude: 116.4074, timezone: 8,
  } as const;

  test('天文底层：冥王星在 1885–2100 外自动切换 JPL/Astronomy Engine，消除 Meeus 多项式漂移', () => {
    for (const iso of ['1750-01-01T00:00:00Z', '1800-01-01T00:00:00Z', '1850-06-15T12:00:00Z', '2150-01-01T00:00:00Z', '2200-01-01T00:00:00Z']) {
      const ms = Date.parse(iso);
      const jd = timestampToJulianDay(ms);
      const plutoLon = embeddedEphemeris.longitude('pluto', jd);
      const aePluto = Astronomy.Ecliptic(Astronomy.GeoVector(Astronomy.Body.Pluto, Astronomy.MakeTime(new Date(ms)), true)).elon;
      const diffArcsec = Math.abs(signedDegreesDifference(plutoLon, aePluto)) * 3600;
      assert.ok(diffArcsec < 0.25, `${iso} Pluto 偏差过大: ${diffArcsec.toFixed(3)}″`);
    }
  });

  test('天文底层：月亮黄经与 Astronomy Engine 同历元 TT 对齐在 7″ 内且高纬宫位完整', () => {
    for (const iso of ['1850-06-15T12:00:00Z', '1990-05-15T06:30:00Z', '2026-06-15T12:00:00Z', '2150-01-01T00:00:00Z']) {
      const ms = Date.parse(iso);
      const time = Astronomy.MakeTime(new Date(ms));
      const aeMoon = Astronomy.EclipticGeoMoon(time).lon;
      // 用同一 TT 对照月球级数本身精度（剔除 ΔT 远期外推口径差异）
      const sameTtUt = 2451545.0 + time.tt;
      const [lonRad] = embeddedEphemeris.ecliptic('moon', sameTtUt);
      const moonDeg = (lonRad * 180) / Math.PI;
      const diffArcsec = Math.abs(signedDegreesDifference(moonDeg, aeMoon)) * 3600;
      assert.ok(diffArcsec < 7, `${iso} Moon 同 TT 偏差 ${diffArcsec.toFixed(2)}″`);
    }

    const jd = timestampToJulianDay(Date.parse('2026-06-16T00:00:00Z'));
    const placidus66 = westernChartAt(embeddedEphemeris, jd, 66.4, 20, { houseSystem: 'placidus', zodiac: 'tropical', aspects: {} });
    assert.equal(placidus66.houseSystem, 'placidus');
    const polarFallback = westernChartAt(embeddedEphemeris, jd, 67.0, 20, { houseSystem: 'placidus', zodiac: 'tropical', aspects: {} });
    assert.equal(polarFallback.houseSystem, 'whole_sign');
    const regio70 = westernChartAt(embeddedEphemeris, jd, 70, 0, { houseSystem: 'regiomontanus', zodiac: 'tropical', aspects: {} });
    assert.equal(regio70.houseSystem, 'regiomontanus');
  });

  test('西占推运与容许度：次限补齐十大星体与四轴、三限纯算可用、本命分层容许度与四轴相位成立', async () => {
    // 分层容许度
    assert.ok(tieredNatalAspectOrb('sun', 'mars', 'conjunction', 8) > tieredNatalAspectOrb('mercury', 'mars', 'conjunction', 8));
    assert.ok(tieredNatalAspectOrb('uranus', 'pluto', 'trine', 8) < tieredNatalAspectOrb('mercury', 'mars', 'trine', 8));
    assert.equal(tieredAngleAspectOrb('moon', 0), 7);
    assert.equal(tieredAngleAspectOrb('mars', 60), 4);

    const flowRef = { kind: 'day', year: 2025, month: 5, day: 15 } as const;
    const astro = await calculate('astrolabe', {
      birth: baseBirth,
      question: '次限与本命分层容许度核查',
      flow: { reference: flowRef, techniques: ['secondary'] },
    });
    const astroExt = astro.data as typeof astro.data & {
      tieredAspects: Array<{ first: string; second: string; type: string; allowedOrb: number }>;
      angleAspects: Array<{ point: string; angleId: string; allowedOrb: number }>;
    };
    assert.ok(astroExt.angleAspects.length > 0);
    const lumAsp = astroExt.tieredAspects.find(a => a.first === 'sun' && a.second === 'moon');
    assert.equal(lumAsp?.type, 'trine');
    assert.equal(lumAsp.allowedOrb, 10);

    const sec = astro.data.flow.secondary;
    assert.equal(sec.status, 'calculated');
    assert.equal(sec.points.length, 10);
    assert.ok(sec.points.some((p) => p.id === 'pluto'));
    assert.deepEqual(sec.angles.map((a) => a.id), ['asc', 'desc', 'mc', 'ic']);
    assert.match(astro.prompt.text, /推进四轴：上升/);

    // 三限纯算
    const natalJd = astro.data.basis.julianDay;
    const targetJd = timestampToJulianDay(Date.parse('2025-05-15T04:00:00Z'));
    const natalPts = astro.data.points.slice(0, 10).map((p) => ({ id: p.id, name: p.name, longitude: p.longitude }));
    const tert = calculateTertiaryProgressions(natalJd, targetJd, baseBirth.latitude, baseBirth.longitude, natalPts);
    assert.equal(tert.status, 'calculated');
    assert.equal(tert.lunarMonthLengthDays, TROPICAL_LUNAR_MONTH_DAYS);
    assert.equal(tert.points.length, 11);
    assert.equal(tert.angles.length, 4);
    assert.equal(calculateTertiaryProgressions(natalJd, natalJd - 1, baseBirth.latitude, baseBirth.longitude, natalPts).status, 'not-applicable');

    // 卜卦水象三分主（Lilly 取火星）与尊贵度
    const hor = calculateHoraryData({
      divinationTime: '2024-02-26T12:00:00Z',
      horary: { latitude: 51.5, longitude: 0, quesitedHouse: 7, houseSystem: 'regiomontanus' },
    });
    assert.equal(hor.planets.mercury.solarCondition, 'combust');
  });

  test('印占：高阶分盘 D4/D7/D12/D16/D24/D60、行星战争与 Sankranti 年月主校验', async () => {
    // 分盘几何真值核查（以 0°10' 白羊=0 和 30°10' 金牛=1 为基准）
    assert.equal(vargaSignIndex(10, 4), 3);    // 0°..30° 第二分(7.5°..15°) -> 第4宫巨蟹(3)
    assert.equal(vargaSignIndex(35, 7), 8);    // 偶座金牛(1) 第2分(div=1) -> (1+6+1)%12 = 射手(8)
    assert.equal(vargaSignIndex(35, 16), 6);   // 固定座金牛(1) 从狮子(4)起第3分(div=2, 5*16/30=2.67) -> 天秤(6)
    assert.equal(vargaSignIndex(35, 24), 7);   // 偶座金牛(1) 从巨蟹(3)起第5分(5°/1.25=4) -> 3+4 = 天蝎(7)
    assert.equal(vargaSignIndex(1.2, 60), 2);  // 0°白羊 第3个0.5°(div=2) -> 双子(2)

    // 2020-12-21T18:20Z 木土合相（距 ~0.10°）：构成 Graha Yuddha 行星战争
    const conjRes = await calculateVedicData({
      birth: { year: 2020, month: 12, day: 21, hour: 18, minute: 20, latitude: 28.61, longitude: 77.21, timezone: 0 },
      referenceTime: '2026-06-15T12:00:00Z',
    });
    const war = conjRes.grahaYuddha.find((w) => (w.winner === 'jupiter' && w.loser === 'saturn') || (w.winner === 'saturn' && w.loser === 'jupiter'));
    assert.ok(war, '2020-12-21 木土大合相必须检出行星战争');
    assert.ok(war.separationDeg <= 0.25);
    assert.ok(war.winnerLatDeg >= war.loserLatDeg);

    // Sankranti 入宫时刻校验：太阳在 masaIngressJd 位于当前星座初度，varshaIngressJd 位于 0° 白羊
    const sk = conjRes.shadbala.sankrantiLords!;
    assert.ok(sk);
    const sunAtMasa = embeddedEphemeris.longitude('sun', sk.masaIngressJd, { zodiac: 'sidereal:lahiri' });
    const sunAtVarsha = embeddedEphemeris.longitude('sun', sk.varshaIngressJd, { zodiac: 'sidereal:lahiri' });
    assert.ok(Math.abs(signedDegreesDifference(sunAtMasa, conjRes.grahas.sun.signIndex * 30)) < 1e-3);
    assert.ok(Math.abs(signedDegreesDifference(sunAtVarsha, 0)) < 1e-3);

    // D4/D7/D12/D16/D24/D60 完整挂载于 vedic.data.vargas
    for (const key of ['d4', 'd7', 'd12', 'd16', 'd24', 'd60'] as const) {
      assert.ok(conjRes.vargas[key].lagna.signIndex >= 0 && conjRes.vargas[key].lagna.signIndex < 12);
      assert.equal(conjRes.vargas[key].grahas.sun.house >= 1 && conjRes.vargas[key].grahas.sun.house <= 12, true);
    }
    const warSynthetic = detectGrahaYuddha({
      mars: { lon: 100.2, lat: 1.5 },
      mercury: { lon: 100.8, lat: 0.4 },
      jupiter: { lon: 200, lat: 0 },
      venus: { lon: 250, lat: 0 },
      saturn: { lon: 300, lat: 0 },
    });
    assert.equal(warSynthetic[0]?.winner, 'mars');
  });

  test('七政四余：光行差距星边界、四余公式、恩难仇用与范围一致', async () => {
    const date = new Date('2024-06-15T12:00:00Z');
    const boundaries = mansionBoundaries(date);
    assert.equal(boundaries.length, 28);
    assert.ok(Math.abs(boundaries.reduce((s, b) => s + b.widthDegrees, 0) - 360) < 1e-7);
    for (const b of boundaries) assert.equal(locateMansion(b.longitude, boundaries).xiu, b.mansion);

    const ts = date.getTime();
    const pos = positionsAt(ts, { nodeModel: 'true' });
    const rahu = pos.find((p) => p.name === '罗睺(火余)')!;
    const ketu = pos.find((p) => p.name === '计都(土余)')!;
    const ziqi = pos.find((p) => p.name === '紫炁(木余)')!;
    assert.ok(shortestArcDegrees(rahu.longitude, ketu.longitude + 180) < 1e-6);
    assert.ok(Math.abs(ziqi.longitude - ziqiLongitude(ts)) < 1e-9);
    assert.equal(QIZHENG_PALACE_RULERS['戌'], '火');

    const enNan = qizhengEnNan({ daylight: true, mingZhu: '火', stars: pos, aspects: [] });
    assert.ok(enNan.enStars.includes('木星') && enNan.nanStars.includes('水星'));

    const qz = await calculateQizhengData({ birth: baseBirth });
    assert.ok(qz.mansionBoundaries.length === 28);
  });

  test('人类图与宿曜：88°太阳弧精度、1/192°基边界、中心权威及宿曜跨子夜与凌犯校验', async () => {
    // 人类图 1/192° 边界与中心权威
    const b0 = longitudeToGateSubstructure(302.0);
    const bPrev = longitudeToGateSubstructure(302.0 - 1 / 384);
    assert.equal(b0.gate, 41);
    assert.equal(b0.base, 1);
    assert.equal(bPrev.gate, 60);
    assert.equal(bPrev.base, 5);

    const root = solveDesignJulianDay(timestampToJulianDay(Date.parse('2024-01-05T00:00:00Z')), 284.123456);
    assert.ok(Math.abs(root.errorDeg) < 1e-7);

    // Mental Projector (只定义 Head-Ajna 64-47 或 Ajna-Throat 17-62)
    const makeActs = (gates: number[], line: number) => [
      'sun', 'earth', 'north_node', 'south_node', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
    ].map((body, idx) => ({
      body: body as Parameters<typeof analyzeBodyGraphFromActivations>[0]['personalityActivations'][number]['body'],
      gate: gates[idx] ?? 41, line, color: 1, tone: 1, base: 1,
    }));
    const mental = analyzeBodyGraphFromActivations({
      personalityActivations: makeActs([17, 62, 41], 1),
      designActivations: makeActs([41, 41, 41], 3),
    });
    assert.equal(mental.type.id, 'projector');
    assert.equal(mental.authority.id, 'mental');

    // 宿曜跨子夜时区边界：UTC 2026-01-01T01:00+08:00 在上海为 2026-01-01，在纽约(-5)为 2025-12-31
    const syEast = await calculateSuyaoData(
      { person1: { year: 1990, month: 5, day: 15, timeZoneId: 'Asia/Shanghai' } },
      '2026-01-01T01:00:00+08:00',
    );
    const syWest = await calculateSuyaoData(
      { person1: { year: 1990, month: 5, day: 15, timeZoneId: 'America/New_York' } },
      '2026-01-01T01:00:00+08:00',
    );
    assert.deepEqual(syEast.timing.referenceDate, { year: 2026, month: 1, day: 1 });
    assert.deepEqual(syWest.timing.referenceDate, { year: 2025, month: 12, day: 31 });

    // 凌犯六害与闰月拆分
    assert.equal(evaluateSanKuWithRyohan(9, true).rokugai, '事宿');
    assert.equal(calculateSuyaoMonthFlow(2025, -6, 0, 7, [16, 30]).ryohan?.startLunarDay, 16);
  });
});

describe("western astro domain accuracy", () => {
  test('P0-1 印占尊贵：水星处女20°-30°为入庙非曜升，月亮金牛3°-30°与水星处女15°-20°为根本三方', async () => {
    // BPHS 3.51-54 boundary checks
    assert.equal(isMoolatrikona('moon', 1, 2.99), false);
    assert.equal(isMoolatrikona('moon', 1, 3.0), true);
    assert.equal(isMoolatrikona('moon', 1, 3.5), true);
    assert.equal(isMoolatrikona('mercury', 5, 14.99), false);
    assert.equal(isMoolatrikona('mercury', 5, 15.0), true);
    assert.equal(isMoolatrikona('mercury', 5, 15.5), true);
    assert.equal(isMoolatrikona('mercury', 5, 20.0), false);

    // Live ephemeris repro: 2024-10-08T12:00Z Mercury is ~27.1° sidereal Virgo -> 'own' (入庙本垣), NOT 'exalted'
    const res = await calculate('vedic', {
      question: '本命分析',
      birth: { year: 2024, month: 10, day: 8, hour: 12, minute: 0, timezone: 0, latitude: 28.61, longitude: 77.21 },
    });
    const mercury = res.data.grahas.mercury;
    assert.equal(mercury.signIndex, 5);
    assert.ok(mercury.signDeg >= 20 && mercury.signDeg < 30, `Mercury Virgo deg=${mercury.signDeg}`);
    assert.equal(mercury.dignityState, 'own');
    assert.equal(mercury.dignityZh, '入庙本垣');

    // Live ephemeris repro: 2024-09-28T12:00Z Mercury is ~10.1° sidereal Virgo -> 'exalted'
    const exaltedRes = await calculate('vedic', {
      question: '本命分析',
      birth: { year: 2024, month: 9, day: 28, hour: 12, minute: 0, timezone: 0, latitude: 28.61, longitude: 77.21 },
    });
    assert.equal(exaltedRes.data.grahas.mercury.signIndex, 5);
    assert.ok(exaltedRes.data.grahas.mercury.signDeg < 15);
    assert.equal(exaltedRes.data.grahas.mercury.dignityState, 'exalted');

    // Live ephemeris repro: 2024-10-01T18:00Z Mercury is ~15.8° sidereal Virgo -> 'moolatrikona'
    const moolaRes = await calculate('vedic', {
      question: '本命分析',
      birth: { year: 2024, month: 10, day: 1, hour: 18, minute: 0, timezone: 0, latitude: 28.61, longitude: 77.21 },
    });
    assert.equal(moolaRes.data.grahas.mercury.signIndex, 5);
    assert.ok(moolaRes.data.grahas.mercury.signDeg >= 15 && moolaRes.data.grahas.mercury.signDeg < 20);
    assert.equal(moolaRes.data.grahas.mercury.dignityState, 'moolatrikona');
  });

  test('P0-2 卜卦焦伤须同星座，日光下容许度对齐 Lilly 17°', async () => {
    const horary = { latitude: 51.5, longitude: 0 };
    // 2024-02-19T12:00Z: Mercury ~23.3° Aquarius, Sun ~0.3° Pisces (separation ~7.0°, different signs -> under_beams, NOT combust)
    const crossSign = await calculate('horary', { question: '能成吗', divinationTime: '2024-02-19T12:00:00Z', horary });
    assert.notEqual(crossSign.data.planets.mercury.signIndex, crossSign.data.planets.sun.signIndex);
    assert.equal(crossSign.data.planets.mercury.solarCondition, 'under_beams');

    // 2024-02-26T12:00Z: Mercury ~5.1° Pisces, Sun ~7.4° Pisces (same sign, separation ~2.3° -> combust)
    const sameSign = await calculate('horary', { question: '能成吗', divinationTime: '2024-02-26T12:00:00Z', horary });
    assert.equal(sameSign.data.planets.mercury.signIndex, sameSign.data.planets.sun.signIndex);
    assert.equal(sameSign.data.planets.mercury.solarCondition, 'combust');

    // 2024-03-18T12:00Z: separation ~16.59° -> under_beams under Lilly's 17° orb; 2024-03-19T12:00Z: ~17.14° -> null
    const beams16 = await calculate('horary', { question: '能成吗', divinationTime: '2024-03-18T12:00:00Z', horary });
    assert.equal(beams16.data.planets.mercury.solarCondition, 'under_beams');
    const clear17 = await calculate('horary', { question: '能成吗', divinationTime: '2024-03-19T12:00:00Z', horary });
    assert.equal(clear17.data.planets.mercury.solarCondition, null);
  });

  test('P0-3 & P1-2 高纬普拉西德保持恒星黄道一致，极圈以上诚实披露回退整宫制', async () => {
    const jd = timestampToJulianDay(Date.parse('2024-06-21T12:00:00Z'));
    const trop = westernChartAt(embeddedEphemeris, jd, 66.2, 20, { houseSystem: 'placidus', zodiac: 'tropical', aspects: {} });
    const sid = westernChartAt(embeddedEphemeris, jd, 66.2, 20, { houseSystem: 'placidus', zodiac: 'sidereal:lahiri', aspects: {} });
    assert.equal(trop.houseSystem, 'placidus');
    assert.equal(sid.houseSystem, 'placidus');
    const ayanamsa = (trop.angles.mc - sid.angles.mc + 360) % 360;
    assert.ok(ayanamsa > 24 && ayanamsa < 25, `expected Lahiri ayanamsa ~24.2°, got ${ayanamsa}`);
    for (let i = 0; i < 12; i++) {
      const diff = (trop.cusps[i] - sid.cusps[i] + 360) % 360;
      assert.ok(Math.abs(diff - ayanamsa) < 1e-6, `cusp ${i + 1} diff ${diff} vs ayanamsa ${ayanamsa}`);
    }

    // Above polar circle (67°N): Caelus falls back Placidus -> whole_sign, fallbackReason must be populated and surfaced
    const polar = westernChartAt(embeddedEphemeris, jd, 67.0, 20, { houseSystem: 'placidus', zodiac: 'tropical', aspects: {} });
    assert.equal(polar.houseSystem, 'whole_sign');
    assert.match(polar.fallbackReason ?? '', /普拉西德.*不可用.*整宫/);

    // Solar Return prompt must render houseFallbackReason
    const sr = await calculate('astrolabe', {
      question: '今年返照如何',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['solar-return'], solarReturnLocation: { latitude: 68.0, longitude: 20.0 } },
    });
    assert.equal(sr.data.flow.solarReturn.status, 'calculated');
    assert.ok(sr.data.flow.solarReturn.charts.every((c: { houseFallbackReason?: string }) => Boolean(c.houseFallbackReason)));
    assert.match(sr.prompt.text, /普拉西德.*不可用.*整宫/);

    // Davison / Marks prompt must render houseSystemFallbackReason
    const syn = await calculate('astrolabe-synastry', {
      question: '合盘如何',
      person1: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, latitude: 68.0, longitude: 20.0, timezone: 2 },
      person2: { year: 1991, month: 6, day: 20, hour: 12, minute: 0, latitude: 68.5, longitude: 21.0, timezone: 2 },
      options: { houseSystem: 'placidus', includeDavison: true, includeMarks: true },
    });
    assert.match(syn.data.davison.houseSystemFallbackReason ?? '', /普拉西德.*不可用.*整宫/);
    assert.match(syn.prompt.text, /【时空盘（Davison）】[\s\S]*普拉西德.*不可用.*整宫/);
  });

  test('P1-1 七政出生范围分支差异速览输出地支命身宫与太阴落宫', async () => {
    // Crosses an hour branch boundary (12:59:59 -> 13:00:00) so at least 2 branches appear
    const res = await calculate('qizheng-range', {
      question: '范围差异',
      birth: { year: 2024, month: 2, day: 19, hour: 12, minute: 59, second: 59, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '2024-02-19T12:59:59+08:00', end: '2024-02-19T13:00:02+08:00', pageSize: 3 },
    });
    assert.ok(res.data.branches.length >= 2);
    const block = res.prompt.text.split('【分支差异速览】')[1].split(/\n\n【/)[0];
    assert.match(block, /命宫[子丑寅卯辰巳午未申酉戌亥]、身宫[子丑寅卯辰巳午未申酉戌亥]/);
    assert.doesNotMatch(block, /命宫\d+、身宫\d+/);
    assert.match(block, /太阴在[子丑寅卯辰巳午未申酉戌亥]宫/);
  });

  test('P1-3 & P2-2 七政洞微大限按实足年龄连续推进、无性别行限可用、交点顺逆与失陷统一', async () => {
    // Dec 31 birth -> Jan 1 next day (1 day elapsed) must NOT jump 1 full year in DongWei major limit
    const dec31 = { year: 2024, month: 12, day: 31, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const atBirth = await calculate('qizheng', { question: '看行限', birth: dec31, flow: { kind: 'instant', at: '2024-12-31T04:00:00Z' } });
    const nextDay = await calculate('qizheng', { question: '看行限', birth: dec31, flow: { kind: 'instant', at: '2025-01-01T04:00:00Z' } });
    assert.ok(atBirth.data.timeLords && nextDay.data.timeLords);
    assert.equal(atBirth.data.timeLords.elapsedAgeYears, 0);
    assert.ok(nextDay.data.timeLords.elapsedAgeYears > 0 && nextDay.data.timeLords.elapsedAgeYears < 0.01);
    assert.ok(
      Math.abs(nextDay.data.timeLords.currentMajorLimit.effectiveAge - nextDay.data.timeLords.elapsedAgeYears) < 1e-4,
      'effectiveAge should advance continuously by ~1/365 year, not jump by 1 full year on Jan 1',
    );

    // Rahu/Ketu retrograde flag populated for both mean and true node
    const meanPos = positionsAt(Date.parse('2024-01-01T00:00:00Z'), { nodeModel: 'mean' });
    assert.equal(meanPos.find((p) => p.name === '罗睺(火余)')?.retrograde, true);
    assert.equal(meanPos.find((p) => p.name === '计都(土余)')?.retrograde, true);
    const truePos = positionsAt(Date.parse('2026-05-23T12:00:00Z'), { nodeModel: 'true' });
    assert.equal(typeof truePos.find((p) => p.name === '罗睺(火余)')?.retrograde, 'boolean');
    assert.equal(
      truePos.find((p) => p.name === '罗睺(火余)')?.retrograde,
      truePos.find((p) => p.name === '计都(土余)')?.retrograde,
    );

    // Western fall signs consistently populated across all 7 classical planets
    assert.deepEqual(qizhengDignityStates('金', '巳'), ['fall']);
    assert.deepEqual(qizhengDignityStates('火', '未'), ['fall']);
    assert.deepEqual(qizhengDignityStates('木', '丑'), ['fall']);
    assert.deepEqual(qizhengDignityStates('土', '戌'), ['fall']);
  });

  test('P2-1 西洋星盘诚实披露本命与行运容许度强度阈值，且热路径缓存保持写隔离', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const a1 = await calculate('astrolabe', {
      question: '看本命与行运',
      birth,
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit', 'solar-return'] },
    });
    assert.ok(a1.data.limitations.some((line: string) => /强度 >= 30/.test(line)));
    assert.ok(a1.data.flow.limitations.some((line: string) => /强度 >= 35/.test(line)));

    // Mutating returned astrolabe / solar-return arrays must NOT poison cached copy
    const origLon = a1.data.points[0].longitude;
    const origSrLon = a1.data.flow.solarReturn.charts[0].points[0].longitude;
    a1.data.points[0].longitude = -999;
    a1.data.flow.solarReturn.charts[0].points[0].longitude = -999;
    const a2 = await calculate('astrolabe', {
      question: '看本命与行运',
      birth,
      flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit', 'solar-return'] },
    });
    assert.equal(a2.data.points[0].longitude, origLon);
    assert.equal(a2.data.flow.solarReturn.charts[0].points[0].longitude, origSrLon);

    // Mutating returned qizheng natal stars must NOT poison cached natal copy
    const q1 = await calculate('qizheng', { question: '看流曜', birth, flow: { kind: 'year', year: 2026 } });
    const origStarLon = q1.data.stars[0].longitude;
    q1.data.stars[0].longitude = -999;
    const q2 = await calculate('qizheng', { question: '看流曜', birth, flow: { kind: 'year', year: 2027 } });
    assert.equal(q2.data.stars[0].longitude, origStarLon);

    // Mutating returned human-design chart must NOT poison cached single chart
    const hd1 = await calculate('human-design', { question: '人类图', birth, referenceTime: '2026-06-15T12:00:00Z' });
    const origGate = hd1.data.personality[0].gate;
    hd1.data.personality[0].gate = -1;
    const hd2 = await calculate('human-design', { question: '人类图', birth, referenceTime: '2026-06-15T12:00:01Z' });
    assert.equal(hd2.data.personality[0].gate, origGate);
  });

  test('Wave B：八大引擎类型化 promptMeta 准确且不泄漏至公开返回，用户输入校验抛出 DomainError(400)', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const ab = await astrolabeIndependent({ question: '测试', birth, flow: { reference: { kind: 'year', year: 2026 }, techniques: ['transit'] } });
    assert.deepEqual(ab.promptMeta, buildAstrolabePromptMeta(ab.data));
    assert.equal(ab.promptMeta.hasTiming, true);
    assert.equal(ab.promptMeta.isPaginated, false);

    const abr = await astrolabeRange({
      question: '测试', birth,
      range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
    });
    assert.deepEqual(abr.promptMeta, buildAstrolabeRangePromptMeta(abr.data));
    assert.equal(abr.promptMeta.uncertainTime, true);
    assert.equal(abr.promptMeta.isPaginated, false);
    const abrPartial = await astrolabeRange({
      question: '测试', birth,
      range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 1 },
    });
    assert.equal(abrPartial.promptMeta.isPaginated, true);

    const abs = await astrolabeSynastryIndependent({ question: '测试', person1: birth, person2: { ...birth, year: 1992 }, referenceTime: '2026-06-01T00:00:00Z' });
    assert.deepEqual(abs.promptMeta, buildAstrolabeSynastryPromptMeta(abs.data));
    assert.equal(abs.promptMeta.hasTiming, true);

    const qz = await qizheng({ question: '测试', birth, flow: { kind: 'year', year: 2026 } });
    assert.deepEqual(qz.promptMeta, buildQizhengPromptMeta(qz.data));
    assert.equal(qz.promptMeta.hasTiming, true);

    const qzr = await qizhengRange({
      question: '测试', birth, flow: { kind: 'year', year: 2026 },
      range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:02+08:00', pageSize: 2 },
    });
    assert.deepEqual(qzr.promptMeta, buildQizhengRangePromptMeta(qzr.data));
    assert.equal(qzr.promptMeta.uncertainTime, true);
    assert.equal(qzr.promptMeta.hasTiming, true);

    const vd = await vedic({ question: '测试', birth });
    assert.deepEqual(vd.promptMeta, buildVedicPromptMeta(vd.data));
    assert.equal(vd.promptMeta.hasTiming, true);

    const hd = await humanDesign({ question: '测试', birth });
    assert.deepEqual(hd.promptMeta, buildHumanDesignPromptMeta(hd.data));
    assert.equal(hd.promptMeta.uncertainTime, false);

    const sy = await suyao({ question: '测试', person1: birth, targetDate: { year: 2026, month: 6, day: 15 } });
    assert.deepEqual(sy.promptMeta, buildSuyaoPromptMeta(sy.data));
    assert.equal(sy.promptMeta.hasTiming, true);

    // Public calculate() strips ephemeral promptMeta
    const pub = await calculate('vedic', { question: '测试', birth }) as Record<string, unknown>;
    assert.equal('promptMeta' in pub, false);

    // DomainError migration checks（ΔT 已补齐历史分段并统一远期外推，非有限值仍抛 400 DomainError）
    assert.ok(Number.isFinite(estimateDeltaTSeconds(1800)) && Math.abs(estimateDeltaTSeconds(1800) - 13.72) < 0.1);
    assert.throws(() => estimateDeltaTSeconds(Number.NaN), (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400);
    assert.throws(() => trueSolarTime(new Date(), 200), (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400);
    assert.throws(() => normalizeVedicReferenceTime('1800-01-01T00:00:00Z'), (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400);
    await assert.rejects(
      () => vedic({ question: '测试', birth: { ...birth, latitude: 90 } }),
      (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400,
    );
    await assert.rejects(
      () => astrolabeIndependent({ question: '测试', birth: { ...birth, latitude: 90 } }),
      (err: unknown) => err instanceof DomainError && err.code === 'INPUT_VALIDATION_ERROR' && err.status === 400,
    );
  });

  const question = '请解释本命结构';
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const currentTime = '2026-06-15T00:00:00Z';
  const dayMs = 86_400_000;
  const toJd = (ms: number) => ms / dayMs + 2_440_587.5;

  test('共享索引跨 0° 反查区间，覆盖实际黄经和停驻极值', () => {
    assert.deepEqual(Object.keys(compatibilityTable), ['saturn', 'uranus', 'chiron']);
    const cellCount = Math.ceil((OUTER_END_MS - OUTER_START_MS) / OUTER_STEP_MS);
    for (const body of ['saturn', 'uranus', 'chiron'] as const) {
      const candidates = Array.from({ length: 12 }, (_, sign) =>
        findOuterPlanetWindows(body, OUTER_START_MS, OUTER_END_MS, sign * 30));
      assert.ok(candidates.reduce((sum, windows) => sum + windows.length, 0) < cellCount / 7);
      for (let time = OUTER_START_MS; time <= OUTER_END_MS; time += 137 * dayMs) {
        const longitude = embeddedEphemeris.longitude(body, toJd(time));
        assert.ok(findOuterPlanetWindows(body, time, time, longitude).length, `${body} at ${time}`);
      }
    }
    const start = Date.UTC(2025, 4, 10), end = Date.UTC(2025, 5, 5);
    const wrapped = findOuterPlanetWindows('saturn', start, end, 359, 1);
    assert.ok(wrapped.length);
    assert.ok(wrapped.every(({ startMs, endMs }) => startMs >= start && endMs <= end));
    assert.deepEqual(wrapped, findOuterPlanetWindows('saturn', start, end, -1, 1));
    assert.deepEqual(findOuterPlanetWindows('saturn', start, end, 178, 182), []);
    assert.deepEqual(findOuterPlanetWindows('saturn', OUTER_END_MS + 1, OUTER_END_MS + dayMs, 0), []);

    const station = Date.parse('2024-06-29T19:06:38.834Z');
    const aboveEndpoints = embeddedEphemeris.longitude('saturn', toJd(station)) - 1e-6;
    const windows = findOuterPlanetWindows('saturn', station - dayMs, station + dayMs, aboveEndpoints);
    assert.ok(windows.some(({ startMs, endMs, stationSeedMs }) =>
      startMs < station && station < endMs && stationSeedMs !== null && Math.abs(station - stationSeedMs) < 2 * 3_600_000));
  });

  test('370 日换座索引与逐页全量扫描逐事件一致并保留逆行折返', (t) => {
    const natal: Natal = {
      basis: { julianDay: 2_448_026.77, utcDateTime: '1990-05-15T06:30:00Z', houseSystem: 'whole_sign' },
      points: [], angles: [], derived: [], houses: [],
    };
    const period: NonNullable<AstrolabeFlow['period']> = {
      start: '2025-05-12T00:00:00Z', end: '2026-05-17T00:00:00Z', kinds: ['sign_ingress'], bodies: ['saturn', 'uranus'],
    };
    const indexedSamples = createAstrolabePeriodCache();
    const fullSamples = createAstrolabePeriodCache();
    let indexedSpeedCalls = 0, fullSpeedCalls = 0;
    const indexedSpeed = indexedSamples.speed, fullSpeed = fullSamples.speed;
    indexedSamples.speed = (body, time) => { indexedSpeedCalls++; return indexedSpeed(body, time); };
    const unindexedSamples = {
      ...fullSamples,
      speed: (body: Parameters<typeof fullSpeed>[0], time: number) => { fullSpeedCalls++; return fullSpeed(body, time); },
    };
    const events = [];
    let cursor: string | undefined;
    do {
      const query = { ...period, cursor };
      const indexed = scanAstrolabePeriod(query, birth, natal, indexedSamples);
      assert.deepEqual(indexed, scanAstrolabePeriod(query, birth, natal, unindexedSamples));
      events.push(...indexed.events);
      cursor = indexed.page.nextCursor ?? undefined;
    } while (cursor);
    t.diagnostic(`速度取样调用 ${indexedSpeedCalls} / ${fullSpeedCalls}`);
    assert.ok(indexedSpeedCalls < fullSpeedCalls / 2, `${indexedSpeedCalls} vs ${fullSpeedCalls}`);
    for (const [body, ingress, previous] of [['saturn', '白羊', '双鱼'], ['uranus', '双子', '金牛']]) {
      assert.deepEqual(events.filter(({ moving }) => moving === body).map(({ sign, direction }) => [sign, direction]),
        [[ingress, 'direct'], [previous, 'retrograde'], [ingress, 'direct']]);
    }
  });

  test('Lilly 权重、Dorothean 昼夜三分、埃及界与迦勒底十度', () => {
    assert.deepEqual(classicalRulersAt(0, true), {
      domicile: 'mars', exaltation: 'sun', triplicity: 'sun', term: 'jupiter', face: 'mars',
      detriment: 'venus', fall: 'saturn',
    });
    const termLimits = [
      [6, 12, 20, 25, 30], [8, 14, 22, 27, 30], [6, 12, 17, 24, 30], [7, 13, 19, 26, 30],
      [6, 11, 18, 24, 30], [7, 17, 21, 28, 30], [6, 14, 21, 28, 30], [7, 11, 19, 24, 30],
      [12, 17, 21, 26, 30], [7, 14, 22, 26, 30], [7, 13, 20, 25, 30], [12, 16, 19, 28, 30],
    ];
    const termOrders = [
      'jupiter venus mercury mars saturn', 'venus mercury jupiter saturn mars', 'mercury jupiter venus mars saturn',
      'mars venus mercury jupiter saturn', 'jupiter venus saturn mercury mars', 'mercury venus jupiter mars saturn',
      'saturn mercury jupiter venus mars', 'mars venus mercury jupiter saturn', 'jupiter venus mercury saturn mars',
      'mercury jupiter venus saturn mars', 'mercury venus jupiter mars saturn', 'venus jupiter mercury mars saturn',
    ];
    const faceOrder = 'mars sun venus mercury moon saturn jupiter'.split(' ');
    termLimits.forEach((ends, sign) => {
      const termOrder = termOrders[sign].split(' ');
      ends.forEach((end, index) => {
        const start = ends[index - 1] ?? 0;
        assert.equal(classicalRulersAt(sign * 30 + start, true).term, termOrder[index]);
        assert.equal(classicalRulersAt(sign * 30 + end - 1e-7, true).term, termOrder[index]);
      });
      for (let i = 0; i < 3; i++) assert.equal(classicalRulersAt(sign * 30 + i * 10, true).face, faceOrder[(sign * 3 + i) % 7]);
      assert.equal(classicalRulersAt(sign * 30, true).triplicity, ['sun', 'venus', 'saturn', 'venus'][sign % 4]);
      assert.equal(classicalRulersAt(sign * 30, false).triplicity, ['jupiter', 'moon', 'mercury', 'mars'][sign % 4]);
    });
    assert.equal(classicalRulersAt(360, true).term, 'jupiter');
    assert.equal(classicalRulersAt(-1e-7, true).term, 'saturn');
    assert.equal(scoreClassicalDignity('sun', 15, true).score, 8);
    assert.equal(scoreClassicalDignity('sun', 15, false).score, 5);
    assert.equal(scoreClassicalDignity('mercury', 152, true).score, 11);
    assert.deepEqual(scoreClassicalDignity('mercury', 331, true).details,
      [{ kind: 'detriment', points: -5 }, { kind: 'fall', points: -4 }, { kind: 'peregrine', points: -5 }]);
    assert.deepEqual(scoreClassicalDignity('sun', 75, true).details, [{ kind: 'peregrine', points: -5 }]);
  });

  test('入庙、曜升、混合互容和单向接纳保留接纳方与主要相位', () => {
    const get = (first: typeof CLASSICAL_PLANETS[number], firstLon: number, second: typeof first, secondLon: number, type = 'quincunx') =>
      calculateClassicalReceptions([{ id: first, longitude: firstLon }, { id: second, longitude: secondLon }],
        [{ first: second, second: first, type }])[0];
    const domicile = get('mars', 35, 'venus', 5, 'sextile');
    assert.deepEqual(domicile.mutualTypes, ['domicile']);
    assert.equal(domicile.hasAspect, true);
    assert.equal(domicile.aspect, 'sextile');
    assert.deepEqual(get('sun', 185, 'saturn', 5).mutualTypes, ['exaltation']);
    const mixed = get('mars', 325, 'saturn', 275);
    assert.deepEqual(mixed.mutualTypes, ['mixed']);
    assert.equal(mixed.hasAspect, false);
    const single = get('saturn', 75, 'moon', 285);
    assert.equal(single.mutual, false);
    assert.deepEqual(single.directions, [{ host: 'saturn', guest: 'moon', by: ['domicile'] }]);
  });

  test('命盘总主星五点投票、行星日时加权与出生前朔望', async () => {
    const places = { sun: 0, moon: 0, asc: 0, fortune: 0, syzygy: 0 };
    const weighted = calculateAlmutenFiguris(places, false, { dayRuler: 'jupiter', ruler: 'jupiter' });
    assert.deepEqual(weighted.winners, ['jupiter']);
    assert.deepEqual(weighted.scores[0], { planet: 'jupiter', essential: 25, day: 7, hour: 6, score: 38 });
    assert.deepEqual(calculateAlmutenFiguris(places, false, null).winners, ['mars']);
    const toyEngine = { longitude: (body: string, jd: number) => body === 'moon' ? normalizeDegrees(12 * jd) : 0 };
    assert.equal(findPrenatalSyzygy(30, toyEngine).kind, 'full');
    assert.equal(findPrenatalSyzygy(15, toyEngine).kind, 'new');

    for (const school of ['traditional', 'hellenistic'] as const) {
      const chart = await calculate('astrolabe', { birth, question, prompt: { schools: [school] } });
      const { syzygy, almutenFiguris, planets } = chart.data.classicalDignities;
      assert.equal(syzygy.kind, 'full');
      assert.equal(syzygy.utcDateTime.slice(0, 16), '1990-05-09T19:30');
      assert.ok(shortestArcDegrees(embeddedEphemeris.longitude('sun', syzygy.julianDay), syzygy.longitude) > 179.99999);
      assert.deepEqual(almutenFiguris.winners, ['mars']);
      assert.equal(almutenFiguris.placements.length, 5);
      assert.deepEqual(planets.map(({ planet }) => planet), [...CLASSICAL_PLANETS]);
      assert.match(chart.prompt.text, /埃及界\+2/);
      assert.match(chart.prompt.text, /命盘总主星（Almuten Figuris）：火星/);
      const { classicalDignities } = chart.data;
      const follow = await reprompt({ method: 'astrolabe', result: chart, question });
      assert.match(follow.prompt.text, /命盘总主星（Almuten Figuris）：火星/);
      await assert.rejects(() => reprompt({
        method: 'astrolabe', result: { ...chart, data: { ...chart.data, classicalDignities: { ...classicalDignities, planets: [] } } }, question,
      }), /不一致/);
    }
  });

  test('法达及 Bonatti 经 Zod、OpenAPI、目录和 Worker 公开调用', async () => {
    const reference = { kind: 'year', year: 2031 };
    const input = { question, birth: { ...birth, hour: 0 }, flow: { reference, techniques: ['firdaria'], firdariaSchool: 'bonatti' } };
    const { $schema, ...jsonSchema } = generateOpenApiDocument()['x-mingyu-method-schemas'].astrolabe;
    const validate = new AjvJsonSchemaValidator().getValidator(jsonSchema);
    for (const [flow, valid] of [
      [input.flow, true], [{ reference, firdariaSchool: 'bonatti' }, true],
      [{ reference, techniques: ['firdaria'], firdariaSchool: 'unknown' }, false],
      [{ reference, techniques: ['transit'], firdariaSchool: 'bonatti' }, false],
    ] as const) {
      assert.equal(astrolabeIndependentInput.safeParse({ ...input, flow }).success, valid);
      assert.equal(validate({ ...input, flow }).valid, valid);
    }
    const catalog = getPromptCatalog(['astrolabe']).astrolabe;
    assert.ok(catalog.techniques.includes('firdaria'));
    assert.deepEqual(catalog.firdariaSchools, ['al-biruni', 'bonatti']);
    const allTechniques = { ...input, flow: { ...input.flow, techniques: catalog.techniques } };
    assert.equal(catalog.techniques.length, 9);
    assert.ok(astrolabeIndependentInput.safeParse(allTechniques).success);
    assert.ok(validate(allTechniques).valid);
    const response = await worker.fetch(new Request('https://local/api/calculate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'astrolabe', input }),
    }), { ASSETS: { fetch: async () => new Response(null, { status: 404 }) }, ENABLED_METHODS: 'astrolabe' });
    assert.equal(response.status, 200);
    const result = await response.json() as Awaited<ReturnType<typeof calculate<'astrolabe'>>>;
    assert.deepEqual(result.data.flow?.selected, ['firdaria']);
    assert.equal(result.data.flow?.firdaria?.school, 'bonatti');
    assert.equal(result.data.flow?.firdaria?.majorRuler, '北交点');
    assert.equal(result.data.flow?.transit, null);
    assert.match(result.prompt.text, /古典法达星限/);
    const defaults = await calculate('astrolabe', { ...input, flow: { reference, firdariaSchool: 'bonatti' } });
    assert.deepEqual(defaults.data.flow?.firdaria, result.data.flow?.firdaria);
  });

  test('四箭头几何用 Color/Tone 边界，套用设计与人格南北两轴的 16 种组合', () => {
    const start = RAVE_MANDALA_START_DEG;
    const left = start + 0.078125 - 1e-7, right = start + 0.078125;
    assert.deepEqual([left, right, start + 0.15625, start + 0.9375, start + 5.625].map((lon) => {
      const { line, color, tone } = longitudeToGateSubstructure(lon);
      return [line, color, tone];
    }), [[1, 1, 3], [1, 1, 4], [1, 2, 1], [2, 1, 1], [1, 1, 1]]);
    const activations = (sun: number, node: number): BodyGraphAnalysisInput['personalityActivations'] =>
      ([['sun', sun], ['earth', sun + 180], ['north_node', node], ['south_node', node + 180]] as const)
        .map(([body, lon]) => ({ body, ...longitudeToGateSubstructure(lon) }));
    const codes = new Set<string>();
    for (const pSun of [left, right]) for (const pNode of [left, right]) {
      for (const dSun of [left, right]) for (const dNode of [left, right]) {
        const { variables } = analyzeBodyGraphFromActivations({
          personalityActivations: activations(pSun, pNode), designActivations: activations(dSun + 2 * 0.9375, dNode),
        });
        const [p1, p2, d1, d2] = [pSun, pNode, dSun, dNode].map((lon) => lon === left ? 'L' : 'R');
        assert.equal(variables.code, `P${p1}${p2} D${d1}${d2}`);
        assert.equal(variables.determination.direction, d1);
        assert.equal(variables.environment.direction, d2);
        assert.equal(variables.motivation.direction, p1);
        assert.equal(variables.perspective.direction, p2);
        codes.add(variables.code);
      }
    }
    assert.equal(codes.size, 16);
  });

  test('回路权重以已定义通道计数，序列化后追问保留提示词', async () => {
    const channels = CHANNELS.filter(({ id }) => ['20-34', '24-61', '25-51', '37-40', '6-59', '17-62', '13-33'].includes(id));
    const mix = calculateCircuitryBalance(channels);
    assert.equal(mix.totalDefinedChannels, 7);
    assert.deepEqual(Object.values(mix.groups), [{ count: 3, ratio: 3 / 7 }, { count: 2, ratio: 2 / 7 }, { count: 2, ratio: 2 / 7 }]);
    assert.deepEqual(Object.values(mix.subcircuits), Array.from({ length: 7 }, () => ({ count: 1, ratio: 1 / 7 })));
    const empty = calculateCircuitryBalance([]);
    assert.equal(empty.totalDefinedChannels, 0);
    assert.ok(Object.values(empty.subcircuits).every(({ count, ratio }) => count === 0 && ratio === 0));

    const result = await calculate('human-design', { birth, question, currentTime });
    const { circuitryBalance, variables } = result.data;
    assert.deepEqual(circuitryBalance, calculateCircuitryBalance(result.data.definedChannels));
    for (const [side, body, opposite, arrow] of [
      ['design', 'sun', 'earth', variables.determination],
      ['design', 'north_node', 'south_node', variables.environment],
      ['personality', 'sun', 'earth', variables.motivation],
      ['personality', 'north_node', 'south_node', variables.perspective],
    ] as const) {
      for (const id of [body, opposite]) {
        const point = result.data[side].find(({ body }) => body === id)!;
        assert.equal(arrow.color, point.color);
        assert.equal(arrow.tone, point.tone);
      }
    }
    assert.ok(result.prompt.text.includes(variables.code));
    assert.match(result.prompt.text, /回路平衡/);
    assert.match(result.prompt.text, /C[1-6]·T[1-6]/);
    const follow = await reprompt({ method: 'human-design', result: JSON.parse(JSON.stringify(result)), question });
    assert.equal(follow.prompt.text, result.prompt.text);
    await assert.rejects(() => reprompt({
      method: 'human-design', result: { ...result, data: { ...result.data, circuitryBalance: empty } }, question,
    }), /不一致/);
  });


  test('水星合日夜盘不误判得时且人类图非连通动力中心-喉轮判为投射型', () => {
    assert.equal(evaluateClassicalSolarAndSectState('mercury', 100, 100, false).inSect, false);
    assert.equal(evaluateClassicalSolarAndSectState('mercury', 100, 100, true).inSect, false);
    const disconnected = CHANNELS.filter(({ id }) => id === '37-40' || id === '17-62');
    const def = deriveBodyGraphDefinition(disconnected);
    assert.equal(def.typeId, 'projector');
  });


  test('西洋星盘极点纬度退化返回结构化 INPUT_VALIDATION_ERROR 而非裸 Error', async () => {
    await assert.rejects(
      () => calculate('astrolabe', { birth: { ...birth, latitude: 90 }, question, currentTime }),
      (err: unknown) => Boolean(err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'INPUT_VALIDATION_ERROR'),
    );
  });


  test('无效 IANA 时区名返回结构化 INPUT_VALIDATION_ERROR 而非裸 RangeError', async () => {
    const { timezone: _tz, ...birthWithoutTz } = birth;
    await assert.rejects(
      () => calculate('astrolabe', { birth: { ...birthWithoutTz, timeZoneId: 'Invalid/Zone' }, question, currentTime }),
      (err: unknown) => Boolean(err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'INPUT_VALIDATION_ERROR'),
    );
  });
});
