import assert from 'node:assert/strict';
import { test, describe, type TestContext } from 'node:test';
import {
  antipodalMidpoint,
  locateInCyclicIntervals,
  normalizeDegrees,
  shortestArcDegrees,
  signedDegreesDifference,
  timestampToJulianDay,
} from '../../src/systems/astronomy/ephemeris';
import { bracketedRoot, cyclicResidual, findStations, splitAtStations } from '../../src/systems/astronomy/root-finder';
import { calculateAstrocartographySummary, calculateAstroZodiacalReleasing } from '../../src/systems/astrology/advanced';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { houseAt, westernChartAt } from '../../src/systems/astrology/geometry';
import { calculateAstrolabeIndependentData, buildClassicalDignities, movingPositionsAt } from '../../src/systems/astrolabe';
import { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { type Natal, calculateAstrolabeFlowHighlights, calculateTertiaryProgressions } from '../../src/systems/astrolabe-flow';
import { calculateFullHecan } from '../../src/systems/hecan/calculate';
import { calculateHoraryData } from '../../src/systems/horary';
import { type PlanetaryActivation, solveDesignJulianDay } from '../../src/systems/human-design';
import { CHANNELS } from '../../src/systems/human-design/constants';
import { calculateTransitOverlay, classifyChannelMembership } from '../../src/systems/human-design/cycles';
import { resolveLocalYear } from '../../src/systems/minglu';
import { locateMansion, mansionBoundaries } from '../../src/systems/qizheng/mansions';
import { calculateSuyaoData, computeSanjiuRelation, evaluateSanKuWithRyohan, suyao, SUYAO_27_MANSIONS } from '../../src/systems/suyao';
import { calculateVedicData } from '../../src/systems/vedic';
import { calculateAshtottariBirth, isAshtottariApplicable, locateAshtottariMansion } from '../../src/systems/vedic/ashtottari';
import { calculate } from '../../src/core';
import { inputSchemas } from '../../src/schemas/index';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { deleteDivinationRecord, loadDivinationRecords, saveDivinationRecord } from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { reprompt } from '../../src/reprompt';
import { baziIndependent } from '../../src/systems/bazi';
import { isChinaHistoricalDstZone, resolveBirthCivilDay, resolveBirthClock } from '../../src/systems/birth-time';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { ziweiIndependent } from '../../src/systems/ziwei';
import { SolarDay, SolarTime } from 'tyme4ts';
import { buildBaziDynamicTriggers, formatBaziDynamicTriggers } from '../../src/systems/bazi/dynamic-triggers';
import { getFlowDayHours, getFlowDayHoursForDay, getFlowMonthDays } from '../../src/systems/bazi/flow-calendar';
import { buildFortuneEvidence } from '../../src/systems/bazi/fortune-evidence';
import { buildPillarFact, buildPillarFacts } from '../../src/systems/bazi/pillars';
import { loadCharacterDictionary, type CharacterDetail } from '../../src/systems/characters';
import { evaluateNamingHomophonePenalty, rankFreeDoubleNames } from '../../src/systems/chinese-naming';
import { getFortuneCalendar, getMonthlyWuyunStep, getYearlyWuyun } from '../../src/systems/fortune/calendar';
import { getLiurenGuaTiFacts } from '../../src/systems/liuren/transmission';
import { buildShenShaFacts } from '../../src/systems/liuren/shensha';
import { createSurnameStrokeScorer, getSurnameReading } from '../../src/systems/naming-foundation';
import { getQimenLunarPhase, getQimenSolarTerm } from '../../src/systems/qimen/calendar-cache';
import { buildSeasonality } from '../../src/systems/qimen/seasonality';
import { generateTaiyi } from '../../src/systems/taiyi/chart';
import { evaluateTaiyiAdjudication, formatTaiyiAdjudication } from '../../src/systems/taiyi/adjudication';
import { xuankong } from '../../src/systems/xuankong';
import { calculateXuanKongPlate } from '../../src/systems/xuankong/foundation';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace } from '../../src/systems/ziwei/flying-trace';
import { julianDay, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, YOGINIS } from 'caelus';
import { calculateCivilMoonPhaseEvidence, createAlmanacMoonPhaseReader } from '../../src/systems/astronomy/moon-phase-evidence';
import { calculateSolarTermEvidence } from '../../src/systems/astronomy/solar-term-evidence';
import { solarIllumination } from '../../src/systems/astronomy/solar-illumination';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { calculateFirdaria, calculateFirdariaTimeline } from '../../src/systems/astrology/firdaria';
import { calculateDavisonChart, calculateMarksCharts } from '../../src/systems/astrology/derived-charts';
import { ASHTAKAVARGA_PLANETS } from '../../src/systems/vedic/ashtakavarga';
import {
  activePeriodIndex,
  activeSubdivision,
  dashaTimeline,
  evaluateLagnaFunctionalRoles,
  extendDashaTimeline,
  yoginiYears,
} from '../../src/systems/vedic/analysis';
import {
  SHODASHAVARGA_DIVISIONS,
  SUPPORTED_VARGA_DIVISIONS,
  buildShodashvargaCharts,
  vargaSignIndex,
  type SupportedVarga,
} from '../../src/systems/vedic/vargas';
import {
  SHADBALA_MINIMUM_VIRUPAS,
  SHADBALA_VERSION,
  aspectVirupas,
  calculateBhavaBala,
  calculateShadbala,
  computeChestaKendra,
  type ShadbalaInput,
} from '../../src/systems/vedic/shadbala';
import { buildQizhengCompactFortune, isNodeOppositionPair } from '../../src/systems/qizheng/prompt-flow';

describe("astronomy and astrology primitives", () => {
  const day = 86_400_000;
  const birth = { year: 1990, month: 5, day: 15, hour: 0, minute: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const start = '2025-03-01T00:00:00Z', end = '2025-03-02T00:00:00Z';
  const epoch = Date.parse(start);
  const natal: Natal = {
    basis: { julianDay: 2_448_026.1666666665, utcDateTime: '1990-05-14T16:00:00Z', houseSystem: 'whole_sign' },
    points: [], angles: [], derived: [],
    houses: Array.from({ length: 12 }, (_, i) => ({ house: i + 1, longitude: 30 * i })),
  };

  test('圆周原语统一负多圈、对跖、跨零点和正反向半开宫宿边界', () => {
    assert.equal(normalizeDegrees(-721), 359);
    assert.equal(normalizeDegrees(-720), 0);
    assert.equal(signedDegreesDifference(-721, 0), -1);
    assert.equal(signedDegreesDifference(-540, 0), 180);
    assert.equal(signedDegreesDifference(0, 180), 180);
    assert.equal(shortestArcDegrees(719, -719), 2);
    assert.equal(antipodalMidpoint(350, 10), 0);
    assert.equal(antipodalMidpoint(190, 10), 100);
    assert.equal(antipodalMidpoint(10, 190), 100);
    assert.equal(locateInCyclicIntervals(-370, [350, 20, 80]), 0);
    assert.equal(locateInCyclicIntervals(19.999, [350, 20, 80]), 0);
    assert.equal(locateInCyclicIntervals(20, [350, 20, 80]), 1);
    assert.equal(locateInCyclicIntervals(20, [20, 350, 80], -1), 0);
    assert.equal(locateInCyclicIntervals(20.001, [20, 350, 80], -1), 2);
    const reverseCusps = natal.houses.map(({ longitude }) => normalizeDegrees(15 - longitude));
    assert.equal(houseAt(345, reverseCusps), 2);
    assert.equal(houseAt(345.001, reverseCusps), 1);
    const boundaries = mansionBoundaries(new Date(start));
    const cusp = boundaries[0];
    assert.deepEqual(locateMansion(cusp.longitude - 720, boundaries), { xiu: cusp.mansion, xiuDegree: 0 });
    assert.equal(locateMansion(cusp.longitude - 0.001, boundaries).xiu, boundaries.at(-1)!.mansion);
  });

  test('求根保留跨零连续残差、拒绝无括区并把极值切为两段', () => {
    const longitude = (time: number) => normalizeDegrees(359 + time);
    const residual = cyclicResidual(longitude, 359, 0);
    assert.equal(residual(0), -1);
    assert.equal(residual(2), 1);
    assert.equal(bracketedRoot(residual, 0, 2, 0.001), 1);
    assert.equal(bracketedRoot((t) => t * t + 1, -1, 1, 0.001), null);
    const samples = [0, 8];
    const stations = findStations(samples, (t) => 6 - 2 * t, 0.001);
    const frames = splitAtStations(samples, stations);
    assert.deepEqual(frames, [0, 3, 8]);
    const shallow = (t: number) => 0.01 - (t - 3) ** 2;
    assert.ok(Math.abs(bracketedRoot(shallow, frames[0], frames[1], 1e-6)! - 2.9) < 1e-6);
    assert.ok(Math.abs(bracketedRoot(shallow, frames[1], frames[2], 1e-6)! - 3.1) < 1e-6);
  });

  test('40 秒内越过 30° 再折返，分别保留两次换座和换宫', () => {
    const station = epoch + 3 * 3_600_000;
    const sample = (height: number) => ({
      longitude: (_body: string, ms: number) => normalizeDegrees(30 + (height - ((ms - station) / 1000) ** 2) * 1e-10),
      speed: (_body: string, ms: number) => -2e-10 * (ms - station) / 1000,
    });
    const config = { start, end, bodies: ['mercury'] as ['mercury'], kinds: ['sign_ingress', 'house_ingress', 'station'] as ['sign_ingress', 'house_ingress', 'station'] };
    const result = scanAstrolabePeriod(config, birth, natal, sample(400));
    assert.deepEqual(result.events.filter((e) => e.kind === 'sign_ingress').map((e) => [e.utcTimestamp - station, e.sign, e.direction]),
      [[-20_000, '金牛', 'direct'], [20_000, '白羊', 'retrograde']]);
    assert.deepEqual(result.events.filter((e) => e.kind === 'house_ingress').map((e) => e.house), [2, 1]);
    assert.deepEqual(scanAstrolabePeriod(config, birth, natal, sample(0)).events.map((e) => e.kind), ['station']);
  });

  test('日月合、上下弦与冲相由一个根投影到两类事件，保持筛选', () => {
    const period = { start, end: '2025-03-31T00:00:00Z', pageDays: 7, bodies: ['sun', 'moon'] as ['sun', 'moon'] };
    const events = [];
    let cursor: string | undefined;
    do {
      const result = scanAstrolabePeriod({ ...period, cursor, kinds: ['sky_aspect', 'moon_phase'] }, birth, natal);
      events.push(...result.events);
      cursor = result.page.nextCursor ?? undefined;
    } while (cursor);
    const phases = events.filter((e) => e.kind === 'moon_phase');
    assert.deepEqual(phases.map((e) => e.phase), ['上弦', '望', '下弦', '朔']);
    for (const phase of phases) {
      const matched = events.find((e) => e.kind === 'sky_aspect' && e.utcTimestamp === phase.utcTimestamp);
      assert.equal(matched?.aspect, phase.phase === '朔' ? 'conjunction' : phase.phase === '望' ? 'opposition' : 'square');
    }
    const sky = scanAstrolabePeriod({ ...period, kinds: ['sky_aspect'], cursor: '2025-03-08T00:00:00Z' }, birth, natal);
    assert.ok(sky.events.some((e) => e.aspect === 'opposition'));
    assert.ok(sky.events.every((e) => e.kind === 'sky_aspect'));
  });

  const horary = (divinationTime: string, latitude = 80, aspectOrbs?: { sextile?: number; conjunction?: number }) =>
    calculateHoraryData({ divinationTime, horary: { latitude, longitude: 0, quesitedHouse: 7, houseSystem: 'regiomontanus', aspectOrbs } });

  test('月亮和非月传光共同受成相顺序与起卦容许度约束', () => {
    const time = '2026-03-22T07:37:50Z';
    const narrow = horary(time);
    assert.equal(narrow.moonFlow.lastAspect?.orbDeg, 6.503);
    assert.equal(narrow.significatorAspects.moonToQuesited, null);
    assert.ok(!narrow.lightTransfers.some((l) => l.carrier === 'moon' && l.status === 'ongoing'));
    const wide = horary(time, 80, { sextile: 7 });
    const moon = wide.lightTransfers.find((l) => l.carrier === 'moon' && l.status === 'ongoing')!;
    assert.equal(moon.exactSequence?.separationJulianDay, wide.moonFlow.lastAspect?.julianDay);
    assert.equal(moon.exactSequence?.perfectionJulianDay, wide.moonFlow.nextAspectBeforeSignExit?.julianDay);
    const otherTime = '2026-03-05T18:00:00Z';
    const other = horary(otherTime).lightTransfers.find((l) => l.kind === 'translation' && l.carrier === 'sun')!;
    assert.equal(other.status, 'ongoing');
    assert.ok(other.exactSequence!.separationJulianDay < 2_440_587.5 + Date.parse(otherTime) / day);
    const root = other.exactSequence!.perfectionJulianDay;
    assert.ok(shortestArcDegrees(embeddedEphemeris.longitude('sun', root), embeddedEphemeris.longitude('mercury', root)) < 1e-5);
    assert.ok(!horary(otherTime, 80, { conjunction: 0.01 }).lightTransfers.some((l) => l.kind === 'translation' && l.carrier === 'sun'));
    assert.ok(horary('2026-07-18T13:00:00Z').lightTransfers.some(({ status }) => status === 'completed'));
  });

  test('两极卜卦与返照均保留时刻及行星黄经，四轴一致标记退化', async () => {
    const charts = [];
    for (const latitude of [-90, 90]) {
      const h = horary('2025-01-01T00:00:00Z', latitude);
      assert.equal(h.axisStatus, 'degenerate');
      assert.equal(h.asc, null);
      assert.equal(h.mc, null);
      assert.deepEqual(h.cusps, []);
      assert.equal(h.querentLord, null);
      assert.ok(Object.values(h.planets).every((p) => Number.isFinite(p.lon) && p.house === null));
      const planetReturn = (await calculateAstrolabeIndependentData({
        birth, flow: { reference: { kind: 'year', year: 2025 }, techniques: ['solar-return'], solarReturnLocation: { latitude, longitude: 0 } },
      })).flow!.solarReturn;
      assert.equal(planetReturn?.status, 'calculated');
      if (planetReturn?.status !== 'calculated') assert.fail('缺少返照盘');
      for (const chart of planetReturn.charts) {
        assert.equal(chart.axisStatus, 'degenerate');
        assert.equal(chart.axisDegeneracyReason, h.axisDegeneracyReason);
        assert.deepEqual(chart.angles, []);
        assert.deepEqual(chart.houses, []);
        assert.ok(chart.points.every((p) => Number.isFinite(p.longitude) && p.house === undefined));
        assert.ok(shortestArcDegrees(chart.points[0].longitude, embeddedEphemeris.longitude('sun', natal.basis.julianDay)) < 1e-4);
      }
      charts.push(planetReturn.charts);
    }
    assert.deepEqual(charts[0], charts[1]);
  });

  test('Ashtottari 四三分组含 Abhijit，余运按宿内停留时间及组内位置分配', () => {
    const expectations = [
      [0, 'Ashwini', 'rahu'], [4 * 360 / 27, 'Mrigashira', 'venus'],
      [5 * 360 / 27, 'Ardra', 'sun'], [9 * 360 / 27, 'Magha', 'moon'],
      [12 * 360 / 27, 'Hasta', 'mars'], [16 * 360 / 27, 'Anuradha', 'mercury'],
      [19 * 360 / 27, 'Purva Ashadha', 'saturn'], [276 + 2 / 3, 'Abhijit', 'saturn'],
      [280 + (360 / 27) / 15, 'Shravana', 'saturn'], [22 * 360 / 27, 'Dhanishta', 'jupiter'],
      [25 * 360 / 27, 'Uttara Bhadrapada', 'rahu'],
    ] as const;
    for (const [lon, name, lord] of expectations) assert.deepEqual(
      [locateAshtottariMansion(lon).name, locateAshtottariMansion(lon).lord], [name, lord]);
    assert.equal(locateAshtottariMansion(276.6666).name, 'Uttara Ashadha');
    assert.equal(locateAshtottariMansion(280.8).name, 'Abhijit');
    assert.equal(locateAshtottariMansion(-0.1).name, 'Revati');
    assert.ok(isAshtottariApplicable(0, 3, 3));
    assert.ok(isAshtottariApplicable(0, 3, 7));
    assert.ok(!isAshtottariApplicable(0, 3, 0));
    assert.ok(!isAshtottariApplicable(0, 3, 4));
    const result = calculateAshtottariBirth(0, 86 + 2 / 3, (t) => 86 + 2 / 3 + 40 * t / 3 + t * t);
    assert.equal(result.startLord, 'sun');
    const crossing = (delta: number) => (-40 / 3 + Math.sqrt((40 / 3) ** 2 + 4 * delta)) / 2;
    const entry = crossing(-20 / 3), exit = crossing(20 / 3);
    const expected = 6 * (1 - (1 - entry / (exit - entry)) / 4);
    assert.ok(Math.abs(result.balanceYears - expected) < 1e-8);
  });

  test('Vimshottari 和 Yogini 延伸到 125 岁参考时刻并与快照一致', async () => {
    const data = await calculateVedicData({ birth: { ...birth, year: 1900 }, referenceTime: '2025-06-15T00:00:00Z' });
    const { active, vimshottariTimeline, yoginiTimeline } = data.dashas;
    assert.ok(active?.vimshottari.pratyantarKey);
    assert.ok(active.yogini.antar);
    assert.ok(vimshottariTimeline.length > 9 && yoginiTimeline.length > 24);
    assert.equal(vimshottariTimeline.find((p) => p.isActive)?.lord, active.vimshottari.mahaKey);
    assert.equal(yoginiTimeline.find((p) => p.isActive)?.yogini, active.yogini.maha);
    for (const timeline of [vimshottariTimeline, yoginiTimeline]) {
      const activePeriods = timeline.filter((p) => p.startJd <= active.targetJdUt && active.targetJdUt < p.endJd);
      assert.equal(activePeriods.length, 1);
      assert.equal(activePeriods[0].isActive, true);
    }
    const early = await calculateVedicData({ birth, referenceTime: '1989-01-01T00:00:00Z' });
    assert.equal(early.dashas.active, null);
    assert.ok(early.dashas.yoginiTimeline.every((p) => !p.isActive));
  });

  test('合参保留显式瞬时，只有年度输入时按西占和七政各自锚点', async () => {
    const source = {
      question: '核对推运', birth: { year: birth.year, month: birth.month, day: birth.day, timezone: 8, clock: { kind: 'exact' as const, hour: 0, minute: 0 } },
      location: { latitude: birth.latitude, longitude: birth.longitude }, systems: ['astrolabe', 'qizheng'] as const,
    };
    const referenceTime = '2026-01-01T02:00:00+08:00';
    const instant = '2025-12-31T18:00:00.000Z';
    for (const flowYear of [undefined, 2028]) {
      const { computedMap, omitted } = await calculateFullHecan({ ...source, flowYear, referenceTime });
      assert.deepEqual(omitted, []);
      const western = computedMap.astrolabe?.result.data as { flow: { reference: { utcDateTime: string } } };
      const qizheng = computedMap.qizheng?.result.data as { flowing: { time: { utcDateTime: string; flowYear: number } } };
      assert.equal(western.flow.reference.utcDateTime, instant);
      assert.equal(qizheng.flowing.time.utcDateTime, instant);
      assert.equal(qizheng.flowing.time.flowYear, 2026);
    }
    const { computedMap } = await calculateFullHecan({ ...source, flowYear: 2028 });
    const western = computedMap.astrolabe?.result.data as { flow: { reference: { utcDateTime: string } } };
    const qizheng = computedMap.qizheng?.result.data as { flowing: { time: { localDateTime: string } } };
    assert.equal(western.flow.reference.utcDateTime, '2028-07-01T04:00:00.000Z');
    assert.match(qizheng.flowing.time.localDateTime, /^2028-02-04/);
  });

  test('命录兼容年份由目标时区决定，同一瞬时的 ISO 写法等价', () => {
    for (const iso of ['2025-12-31T18:00:00Z', '2026-01-01T02:00:00+08:00', '2025-12-31T13:00:00-05:00']) {
      assert.equal(resolveLocalYear(iso, 'Asia/Shanghai'), 2026);
      assert.equal(resolveLocalYear(iso, undefined, 8), 2026);
      assert.equal(resolveLocalYear(iso, 'America/New_York'), 2025);
    }
  });

  test('黄道释放跨第 90 年仍保留完整父段及四级半开时间范围', () => {
    const jd = natal.basis.julianDay, horizon = jd + 90 * 360;
    const at = (target: number) => calculateAstroZodiacalReleasing(jd, target, birth.latitude, birth.longitude);
    const previous = at(horizon - 0.001).spirit.activeLevels[0];
    assert.ok(previous.endJd > horizon);
    for (const lot of [at(horizon).spirit, at(horizon).fortune]) {
      assert.equal(lot.activeLevels.length, 4);
      for (const [i, level] of lot.activeLevels.entries()) {
        assert.ok(level.startJd <= horizon && horizon < level.endJd && level.startDate && level.endDate);
        if (i) assert.ok(level.startJd >= lot.activeLevels[i - 1].startJd && level.endJd <= lot.activeLevels[i - 1].endJd);
      }
    }
    assert.equal(at(horizon).spirit.activeLevels[0].startJd, previous.startJd);
    assert.equal(at(previous.endJd).spirit.activeLevels[0].startJd, previous.endJd);
  });

  test('ACG 纬度带跨日界线时经度范围沿采样顺序连续', () => {
    const [mercury] = calculateAstrocartographySummary(natal.basis.julianDay, { bodies: ['mercury'] }).bodyLines;
    const asc = mercury.ascBandLonRange!;
    assert.equal(asc.crossesAntimeridian, true);
    assert.ok(asc.minLon < -180 && asc.maxLon > -180);
    assert.ok(asc.maxLon - asc.minLon < 15);
    assert.ok(asc.minLon < asc.sampleMidLon && asc.sampleMidLon < asc.maxLon);
    assert.equal(mercury.dscBandLonRange?.crossesAntimeridian, false);
  });

  test('法达结构化返回可选夜盘流派且兼容既有技法筛选', async () => {
    const defaultFlow = { reference: { kind: 'year' as const, year: 2031 } };
    const biruni = (await calculateAstrolabeIndependentData({ birth, flow: defaultFlow })).flow!;
    const bonatti = (await calculateAstrolabeIndependentData({ birth, flow: { ...defaultFlow, firdariaSchool: 'bonatti' } })).flow!;
    assert.equal(biruni.firdaria?.school, 'al-biruni');
    assert.equal(biruni.firdaria.majorRuler, '太阳');
    assert.equal(bonatti.firdaria?.school, 'bonatti');
    assert.equal(bonatti.firdaria.majorRuler, '北交点');
    assert.equal(bonatti.firdaria.subRuler, null);
    const transitOnly = (await calculateAstrolabeIndependentData({ birth, flow: { ...defaultFlow, techniques: ['transit'] } })).flow!;
    assert.deepEqual(transitOnly.selected, ['transit']);
    assert.equal(transitOnly.solarReturn, null);
    assert.equal(transitOnly.firdaria, undefined);
    const only = (await calculateAstrolabeIndependentData({ birth, flow: { ...defaultFlow, techniques: ['firdaria'] } })).flow!;
    assert.equal(only.transit, null);
    assert.deepEqual(only.selected, ['firdaria']);
    assert.deepEqual(only.firdaria, biruni.firdaria);
  });

  test('过境与合图使用同一通道成员分类，同时保留本命新增通道', () => {
    const channel = CHANNELS.find(({ id }) => id === '20-34')!;
    const classify = (first: number[], second: number[]) => classifyChannelMembership(channel, new Set(first), new Set(second))?.kind;
    assert.equal(classify([20], [34]), 'electromagnetic');
    assert.equal(classify([20], [20, 34]), 'compromise');
    assert.equal(classify([], [20, 34]), 'dominance');
    assert.equal(classify([20, 34], [20, 34]), 'companionship');
    assert.equal(classify([20], [20]), undefined);
    const overlay = calculateTransitOverlay(epoch, [20], () => [{ gate: 20 }, { gate: 34 }] as PlanetaryActivation[],
      () => ({ definedCenters: [], typeId: 'reflector', authorityId: 'lunar' }));
    if (overlay.status !== 'ok') assert.fail('缺少过境数据');
    assert.deepEqual(overlay.compromiseChannels.map(({ id }) => id), ['20-34']);
    assert.deepEqual(overlay.natalNewChannels.map(({ id, kind }) => [id, kind]), [['20-34', classify([20], [20, 34])]]);
    assert.deepEqual(overlay.electromagneticChannels, []);
  });

  test('宿曜的有向步距、九圈及短距在合盘和流日使用同一几何', async () => {
    for (const step of [-28, -1, 0, 4, 5, 9, 13, 18, 26]) {
      const pair = computeSanjiuRelation(0, step);
      const flow = evaluateSanKuWithRyohan(step, false);
      assert.equal(flow.stepDistance, pair.stepDistance);
      assert.equal(flow.minDistance, pair.minDistance);
      assert.equal(flow.sanjiuCircle, pair.sanjiuCircle);
      assert.equal(flow.distanceTier, pair.distance);
      assert.equal(flow.relation, pair.aSeesB);
    }
    const pair = computeSanjiuRelation(0, 26);
    assert.deepEqual([pair.stepDistance, pair.minDistance, pair.sanjiuCircle, pair.distance], [26, 1, 3, '近距离']);
    const lunarBirth = { year: 2025, month: 3, day: 14 }, targetDate = { year: 2025, month: 3, day: 13 };
    const data = await calculateSuyaoData({ person1: lunarBirth, person2: targetDate, targetDate });
    const timing = data.timing!;
    assert.equal(timing.day.relation.stepDistance, 26);
    assert.equal(timing.day.relation.distanceTier, data.synastry?.lunarRelation.distance);
  });
});

describe("astrology coordinate provenance", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function memoryStorage(): Storage {
    const entries = new Map<string, string>();
    return {
      get length() { return entries.size; },
      clear: () => entries.clear(),
      getItem: (key) => entries.get(key) ?? null,
      key: (index) => [...entries.keys()][index] ?? null,
      removeItem: (key) => { entries.delete(key); },
      setItem: (key, value) => { entries.set(key, value); },
    };
  }

  test('无 IndexedDB 时同题重存不遗留阻塞删除的 replaces 标记，留存记录可正常删除', async (t) => {
    const storage = memoryStorage();
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'indexedDB', undefined);

    const first = await saveDivinationRecord({
      id: 'first-save',
      type: 'divination',
      method: 'tarot',
      question: '工作机会如何',
      inputJson: '{"spread":"three"}',
      result: { data: { cards: [1, 2, 3] } },
    });
    const second = await saveDivinationRecord({
      id: 'second-save',
      type: 'divination',
      method: 'tarot',
      question: '工作机会如何',
      inputJson: '{"spread":"three"}',
      result: { data: { cards: [1, 2, 3] } },
    });
    assert.equal(first?.id, 'first-save');
    assert.equal(second?.id, 'second-save');

    const rawRows = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as Array<{ id: string; replaces?: string[] }>;
    assert.equal(rawRows.length, 1);
    assert.equal(rawRows[0]?.id, 'second-save');
    assert.equal(rawRows[0]?.replaces, undefined);

    const remaining = await deleteDivinationRecord('second-save');
    assert.deepEqual(remaining, []);
    assert.deepEqual(loadDivinationRecords(), []);
  });

  test('印占、人类图与西洋星盘补齐默认坐标时撤销 user-provided 标注并保留非精确提醒，七政不注入该字段', async () => {
    for (const method of ['vedic', 'human-design', 'astrolabe'] as const) {
      const normalized = normalizeAgentToolInput(method, {
        question: '事业走势',
        birth: {
          year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0,
          latitude: 40.7, timezone: -4, coordinateAccuracy: 'user-provided',
        },
      }) as { birth: Record<string, unknown> };
      assert.equal(normalized.birth.longitude, 116.4074);
      assert.equal(normalized.birth.coordinateAccuracy, 'unspecified');
      const parsed = inputSchemas[method].parse(normalized);
      assert.equal(parsed.birth.coordinateAccuracy, 'unspecified');
      const calculated = await calculate(method, parsed);
      const dataText = JSON.stringify(calculated.data);
      assert.match(dataText, /近似|未经确认|unspecified/);
    }

    const qizhengNormalized = normalizeAgentToolInput('qizheng', {
      question: '事业走势',
      birth: { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 40.7, timezone: -4 },
    }) as { birth: Record<string, unknown> };
    assert.equal('coordinateAccuracy' in qizhengNormalized.birth, false);
    assert.equal(inputSchemas.qizheng.safeParse(qizhengNormalized).success, true);
  });

  const question = '请复核盘面';
  const currentTime = '2026-06-15T04:00:00Z';
  const location = { latitude: 31.2, longitude: 121.5 };
  const dstDate = { year: 1990, month: 5, day: 15 };
  const dstClock = { hour: 0, minute: 30, second: 0 };
  const dstWall = { ...dstDate, ...dstClock, timeZoneId: 'Asia/Shanghai' };
  const dstAstroBirth = { ...dstWall, ...location };

  const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

  function follow(result: { method: string }, followup = question) {
    return reprompt({ method: result.method, result, question: followup });
  }

  function annualProfection(text: string, year: number) {
    const entry = text.match(new RegExp(`${year}\\((\\d+)岁·(\\d+)宫`));
    assert.ok(entry, `小限年运缺少 ${year} 年`);
    return { age: Number(entry[1]), house: Number(entry[2]) };
  }

  test('R4 #1 星盘单盘、范围与明确瞬时按目标日期取小限，生日月显示两段', async () => {
    const birth = { ...dstAstroBirth, hour: 12, minute: 0 };
    const range = { start: '1990-05-15T03:00:00Z', end: '1990-05-15T03:00:01Z' };
    const initial = { question, currentTime, birth };
    const single = await calculate('astrolabe', initial);
    const sampled = await calculate('astrolabe-range', { ...initial, range });
    const direct = await calculate('astrolabe', {
      ...initial, flow: { reference: { kind: 'instant', at: '2027-03-15T04:00:00Z' }, techniques: ['profection'] },
    });
    const actual = direct.data.flow?.profection;
    assert.ok(actual?.status === 'calculated');
    const march = { age: actual.ageYears, house: actual.annual.house };
    assert.deepEqual(march, { age: 36, house: 1 });
    for (const result of [single, sampled, direct]) {
      const month = await follow(result, '明年 3 月事业');
      assert.deepEqual(annualProfection(month.prompt.text, 2027), march);
      assert.doesNotMatch(month.prompt.text, /生日切换/);
      const afterMonth = await follow(result, '明年 6 月事业');
      assert.deepEqual(annualProfection(afterMonth.prompt.text, 2027), { age: 37, house: 2 });
      const before = await follow(result, '2027年5月14日事业');
      const after = await follow(result, '2027年5月15日事业');
      assert.deepEqual(annualProfection(before.prompt.text, 2027), march);
      assert.deepEqual(annualProfection(after.prompt.text, 2027), { age: 37, house: 2 });
      assert.doesNotMatch(after.prompt.text, /生日切换/);
      const birthdayMonth = await follow(result, '明年 5 月事业');
      assert.match(birthdayMonth.prompt.text, /2027\(36岁·1宫[^\n]+ → 37岁·2宫/);
      assert.match(birthdayMonth.prompt.text, /生日切换（出生地当地时间）：2027-05-15T12:00:00 起为37岁·2宫/);
      assert.doesNotMatch(birthdayMonth.prompt.text, /2026-05-15T12:00:00/);
    }
    const leap = await calculate('astrolabe', { ...initial, birth: { ...birth, year: 2000, month: 2, day: 29 }, question: '明年2月事业' });
    assert.match(leap.prompt.text, /生日切换（出生地当地时间）：2027-02-28T12:00:00 起为27岁/);

    const beforeInstant = await follow(single, '2027-05-15T03:59:59Z 事业');
    const atInstant = await follow(single, '2027-05-15T04:00:00Z 事业');
    assert.deepEqual(annualProfection(beforeInstant.prompt.text, 2027), { age: 36, house: 1 });
    assert.deepEqual(annualProfection(atInstant.prompt.text, 2027), { age: 37, house: 2 });
    assert.deepEqual(annualProfection((await follow(sampled, '2027-05-15T03:59:59Z 事业')).prompt.text, 2027), { age: 36, house: 1 });
    assert.deepEqual(annualProfection((await follow(sampled, '2027-05-15T04:00:00Z 事业')).prompt.text, 2027), { age: 37, house: 2 });

    const nyBirth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timeZoneId: 'America/New_York', latitude: 40.7128, longitude: -74.006 };
    const nyCurrent = '2026-12-31T21:30:00Z';
    const nyNatal = await calculate('astrolabe', { question, currentTime: nyCurrent, birth: nyBirth });
    const nyFlow = await calculate('astrolabe', { question, currentTime: nyCurrent, birth: nyBirth, flow: { reference: { kind: 'instant', at: nyCurrent }, techniques: ['profection'] } });
    const nyNatalNext = await follow(nyNatal, '明年 3 月事业');
    const nyFlowNext = await follow(nyFlow, '明年 3 月事业');
    assert.deepEqual(annualProfection(nyNatalNext.prompt.text, 2027), { age: 36, house: 1 });
    assert.deepEqual(annualProfection(nyFlowNext.prompt.text, 2027), { age: 36, house: 1 });
  });

  test('R4 #2 上海等价 IANA 时区共用历史夏令时，排除新疆和其他 UTC+9 时区', async () => {
    const wall = { ...dstWall, hour: 23 };
    const exact = { kind: 'exact' as const, hour: wall.hour, minute: wall.minute, second: wall.second };
    const referenceTime = '1990-05-15T14:30:00Z';
    const run = async (timeZoneId: string) => {
      const birth = { ...dstDate, clock: exact, timeZoneId };
      const input = { birth, gender: 'male' as const, question, currentTime, referenceTime };
      const ziwei = (await calculate('ziwei', input)).data;
      assert.ok(!('unknown' in ziwei));
      const qimen = (await calculate('qimen-lifetime', { question, currentTime, birth: { ...wall, timeZoneId } })).data;
      return {
        pillars: (await calculate('bazi', input)).data.chart?.pillars,
        ziweiBasis: ziwei.basis,
        ziweiNatal: ziwei.natal,
        ziweiFlow: ziwei.reference,
        qimenBasis: [qimen.basis.birthTimestamp, qimen.basis.localDateTime, qimen.basis.timezone],
        qimen: qimen.baseChart.ganzhi,
        astroBasis: (await calculate('astrolabe', { question, currentTime, birth: { ...wall, ...location, timeZoneId } })).data.basis,
      };
    };
    const expected = await run(wall.timeZoneId);
    for (const timeZoneId of ['PRC', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin']) {
      assert.equal(isChinaHistoricalDstZone(timeZoneId), true);
      const resolved = resolveBirthClock({ ...wall, timeZoneId });
      assert.equal(resolved.timezone, 8);
      assert.equal(resolved.localDateTime, '1990-05-15T22:30:00');
      const window = resolveBirthCivilDay(dstDate, { timeZoneId });
      assert.equal(window.offsetAt(resolved.utcTimestamp), 8);
      assert.equal(window.civilOffsetAt(resolved.utcTimestamp), 9);
      assert.deepEqual(await run(timeZoneId), expected);
    }
    assert.equal(isChinaHistoricalDstZone('  asia/harbin '), true);
    for (const [timeZoneId, offset] of [['Asia/Urumqi', 6], ['Asia/Kashgar', 6], ['Asia/Tokyo', 9]] as const) {
      assert.equal(isChinaHistoricalDstZone(timeZoneId), false);
      assert.equal(resolveBirthClock({ ...wall, timeZoneId }).timezone, offset);
    }
    const birth = { ...dstDate, clock: exact, timeZoneId: 'Asia/Harbin' };
    const input = { birth, gender: 'male' as const, question, currentTime, referenceTime };
    const bazi = await calculate('bazi', input);
    bazi.data = (await baziIndependent(input, undefined, currentTime, { legacyAsiaShanghaiDst: true })).data;
    await follow(bazi);
    const ziwei = await calculate('ziwei', input);
    ziwei.data = (await ziweiIndependent(input, currentTime, { legacyAsiaShanghaiDst: true })).data;
    await follow(ziwei);
  });

  test('R4 #3 命录宿曜按出生地午夜取日，并能核验保存过旧回拨日期的盘面', async () => {
    const birth = { ...dstDate, clock: { kind: 'exact' as const, ...dstClock }, timeZoneId: dstWall.timeZoneId };
    const result = await calculate('minglu', { question, currentTime, birth, gender: 'male',
      include: { suyao: true, ziwei: false, astrolabe: false } });
    const independent = await suyao({ question, person1: dstWall }, currentTime);
    assert.deepEqual(result.data.suyao, independent.data);
    assert.equal(independent.data.person1.lunarMansion.fullName, '危宿');
    assert.equal(independent.data.person1.siderealMansion.fullName, '箕宿');
    assert.equal(independent.data.person1.utcDateTime, '1990-05-14T15:30:00.000Z');
    await follow(result);

  });

  test('R4 #4 历史 IANA 秒偏移贯通七政流曜、范围候选、奇门动态及命录', async () => {
    const timeZoneId = 'Asia/Shanghai';
    const civil = { year: 1900, month: 1, day: 15, hour: 23, minute: 0, second: 0 };
    const civilTimezone = 29143 / 3600;
    const birth = { ...civil, ...location, timeZoneId };
    const flow = { kind: 'day' as const, year: 1900, month: 1, day: 15, clock: { hour: 23, minute: 0 } };
    const args = { question, currentTime, birth, flow, periodEvents: true };
    const chart = await calculate('qizheng', args);
    assert.equal(chart.data.basis.utcDateTime, '1900-01-15T14:54:17.000Z');
    assert.equal(chart.data.basis.localDateTime, '1900-01-15T23:00:00');
    assert.equal(chart.data.basis.timezone, civilTimezone);
    assert.equal(chart.data.shensha.basis.dayGanZhi, '己丑');
    assert.equal(chart.data.flowing?.time.timezone, civilTimezone);
    assert.equal(chart.data.flowing?.time.utcDateTime, chart.data.basis.utcDateTime);
    assert.equal(chart.data.flowing?.time.localDateTime, chart.data.basis.localDateTime);
    await follow(chart);

    const early = { ...birth, hour: 22, minute: 59, second: 59 };
    const range = { start: '1900-01-15T14:54:16Z', end: '1900-01-15T14:54:18Z', pageSize: 2 };
    const sample = await calculate('qizheng-range', { ...args, birth: early, range });
    assert.equal(sample.data.branches[0]?.first.shensha.basis.dayGanZhi, '戊子');
    const last = sample.data.branches.at(-1)?.last;
    assert.deepEqual(last?.basis, chart.data.basis);
    assert.deepEqual(last?.shensha, chart.data.shensha);
    assert.deepEqual(last?.flowing, chart.data.flowing);
    await follow(sample);
    const wrongRange = structuredClone(sample);
    wrongRange.data.branches[0]!.first.shensha.basis.dayGanZhi = '己丑';
    await assert.rejects(() => follow(wrongRange), tampered);

    const lichun = getSolarTermBoundary(1900, 3).utcTimestamp;
    for (const [timestamp, year] of [[lichun - 1000, '己亥'], [lichun, '庚子']] as const) {
      const at = getCivilDateTimeAtFixedOffset(new Date(timestamp), civilTimezone);
      const { data } = await calculate('qizheng', { question, currentTime, birth: { ...birth, ...at } });
      assert.equal(data.basis.utcTimestamp, timestamp);
      assert.equal(data.shensha.basis.yearGanZhi, year);
    }
    const qimen = await calculate('qimen-lifetime', {
      question, currentTime, birth: { ...civil, timeZoneId }, periodRange: { startDate: '1900-01-15', endDate: '1900-01-15' },
    });
    assert.equal(qimen.data.dynamicFacts?.find(({ kind }) => kind === 'annual')?.interval?.startTimestamp, Date.parse('1900-01-14T15:54:17Z'));
    await follow(qimen);
    const bazi = await calculate('bazi', { question, currentTime, birthRange: { start: range.start, end: range.end, timeZoneId,
      timeStandard: 'true-solar', longitude: location.longitude } });
    assert.equal(bazi.data.unknown?.segments[0]?.timezone, civilTimezone);
    const ziwei = await calculate('ziwei', { question, currentTime, gender: 'male', birth: {
      year: civil.year, month: civil.month, day: civil.day, timeZoneId, clock: { kind: 'shichen', index: 12 },
      timeStandard: 'true-solar', longitude: location.longitude,
    } });
    assert.ok('unknown' in ziwei.data);
    assert.equal(ziwei.data.unknown.candidates[0]?.timezone, civilTimezone);

    const minglu = await calculate('minglu', { question, currentTime, referenceTime: '1900-02-05T14:54:17Z',
      birth: { year: 1900, month: 1, day: 15, clock: { kind: 'exact', hour: 23, minute: 0, second: 0 }, timeZoneId },
      location, gender: 'male', include: { all: true },
    });
    assert.deepEqual(minglu.data.omitted, []);
    assert.equal(minglu.data.qizheng?.basis.utcTimestamp, chart.data.basis.utcTimestamp);
    assert.equal(minglu.data.qizheng?.shensha.basis.dayGanZhi, '己丑');
    await follow(minglu);
    await assert.rejects(() => calculate('qizheng', { ...args, birth: { ...birth, timeZoneId: undefined, timezone: civilTimezone } }), /整分钟/);
  });

  describe('astrology and personal chart evidence', () => {
    const currentTime = '2026-03-01T04:00:00Z';
    const question = '复核此盘';
    const birth = { year: 1990, month: 5, day: 15, timezone: 8,
      clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } };
    const birth2 = { ...birth, year: 1992, day: 29 };
    const clone = (value: unknown): any => JSON.parse(JSON.stringify(value));
    const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

    test('八字本命、未知时辰与双盘追问核验关系成员和种类', async () => {
      const cases = [
        { method: 'bazi', input: { birth, gender: 'male', referenceTime: currentTime }, facts: (data: any) => [data.chart.natalFacts] },
        { method: 'bazi', input: { birth: { ...birth, clock: { kind: 'unknown' } }, gender: 'male' },
          facts: (data: any) => data.unknown.segments.map((segment: any) => segment.natalFacts) },
        { method: 'bazi-synastry', input: { person1: { ...birth, gender: 'male' }, person2: { ...birth2, gender: 'female' } },
          facts: (data: any) => [data.charts.person1.natalFacts, data.charts.person2.natalFacts] },
      ] as const;
      for (const { method, input, facts } of cases) {
        const saved = clone(await calculate(method, { ...input, currentTime, question }));
        const getRelations = (result: any) => facts(result.data).flatMap((item: any) => item.relations);
        const changed = getRelations(saved).findIndex((item: any) => item.kind);
        assert.ok(changed >= 0);

        const follow = (result: any) => reprompt({ method, result, currentTime, question });
        assert.match((await follow(saved)).prompt.text, /复核此盘/);
        const wrongKind = clone(saved);
        getRelations(wrongKind)[changed].kind = '伪造';
        await assert.rejects(() => follow(wrongKind), tampered);
        const wrongMember = clone(saved);
        getRelations(wrongMember)[changed].values[0] = '伪造';
        await assert.rejects(() => follow(wrongMember), tampered);
      }
    });

    test('太乙单盘和范围盘核验主算与裁断资料', async () => {
      for (const range of [undefined, { start: currentTime, end: '2026-03-01T06:00:00Z' }]) {
        const saved = clone(await calculate('taiyi', { question, currentTime, range,
          taiyi: { scope: 'hour', ...(!range && { date: currentTime }) } }));
        const charts = range ? saved.data.branches.map((branch: any) => branch.chart) : [saved.data.chart];
        const follow = () => reprompt({ method: 'taiyi', result: saved, currentTime, question });
        assert.match((await follow()).prompt.text, /上目无迫/);
        charts[0].lordCount++;
        await assert.rejects(follow, tampered);
      }
    });

    test('太乙分别标记前后辰、内外宫，且始击不作主目迫', () => {
      const chart = generateTaiyi({ scope: 'hour', date: new Date(currentTime) });
      const { conditions } = chart;
      assert.ok(conditions);
      const relation = { relation: '击', left: '始击', leftPalace: 1, right: '太乙', rightPalace: 8, kind: '始击掩/击' } as const;
      // 《太乙金镜式经》卷三《推击法》：艮前为寅、卯，艮后为丑、子。
      for (const [shiJiPosition, classification] of [['丑', '后辰击'], ['寅', '前辰击'], ['子', '内宫击'], ['卯', '外宫击']]) {
        const result = evaluateTaiyiAdjudication({ ...chart, taiyiPosition: '艮', shiJiPosition, conditions: {
          ...conditions, fiveGenerals: { ...conditions.fiveGenerals, relations: [relation] },
        } });
        assert.equal(result.formations[0].classification, classification);
        assert.ok(formatTaiyiAdjudication(result).includes(classification));
        assert.match(result.ruleBasis[0], /始击为上目.*文昌为下目/);
      }
    });

    test('六壬《大全》三交随四仲日、支辰阴阳和乘将独立判定，地网两法各有规则键', () => {
      const transmissionBranches = ['卯', '午', '子'];
      const transmissionGods = ['太阴', '勾陈', '太阴'];
      const fourLessons = [{ upper: '辰', lower: '戊' }, { upper: '申', lower: '辰' },
        { upper: '寅', lower: '子' }, { upper: '午', lower: '寅' }];
      const facts = (overrides = {}) => getLiurenGuaTiFacts({
        transmissionBranches, transmissionGods, fourLessons, dayBranch: '子', ...overrides,
      }).filter(({ id }) => id.startsWith('san-jiao')).map(({ id }) => id);
      assert.deepEqual(facts(), ['san-jiao', 'san-jiao-daquan']);
      assert.deepEqual(facts({ dayBranch: '辰' }), ['san-jiao']);
      assert.deepEqual(facts({ transmissionGods: ['青龙', '勾陈', '青龙'] }), ['san-jiao']);
      assert.deepEqual(facts({ transmissionBranches: ['卯', '巳', '酉'] }), []);
      assert.deepEqual(buildShenShaFacts('寅', '子', '甲').filter(({ name }) => name === '地网').map(({ ruleId, target }) => [ruleId, target]), [
        ['di-wang-tian-luo-opposite', '酉'], ['di-wang-day-branch-ahead', '丑'],
      ]);
    });

    test('惊蛰当日两侧均按 monthOverlap 裁剪，寅月无晚子时', () => {
      const prior = getFlowMonthDays(2026, 0).at(-1)!;
      const next = getFlowMonthDays(2026, 1)[0];
      assert.equal(prior.key, next.key);
      assert.equal(getFlowDayHours(prior).length, 13);
      const before = getFlowDayHoursForDay(prior), after = getFlowDayHoursForDay(next);
      assert.ok(before.every(({ index }) => index !== 12));
      assert.equal(after.at(-1)!.index, 12);
      const cut = prior.monthOverlap.endTimestamp;
      assert.equal(before.at(-1)!.segments!.at(-1)!.endTimestamp, cut);
      assert.equal(after[0].segments![0].startTimestamp, cut);
      assert.ok(before.flatMap(({ segments }) => segments!).every(({ endTimestamp }) => endTimestamp <= cut));
    });

    test('八字同支运年归并、双层补局，墓库冲按原局柱位归并', () => {
      const natal = buildPillarFacts({ year: '甲子', month: '丙寅', day: '甲辰', hour: '壬戌' });
      const pillar = (ganZhi: string) => buildPillarFact(ganZhi, natal.day.gan);
      const same = buildBaziDynamicTriggers(natal, { dayun: pillar('戊申'), year: pillar('戊申') });
      assert.deepEqual(same.formations.filter(({ element }) => element === '水').map(({ layers }) => layers), [['dayun', 'year']]);
      assert.ok(same.concurrence?.stableKey);
      const original = { ...natal, year: pillar('乙丑') };
      const active = { dayun: pillar('戊申'), year: pillar('甲子') };
      const dual = buildBaziDynamicTriggers(original, active);
      const formation = dual.formations.find(({ branches }) => branches.join('') === '申子辰')!;
      assert.deepEqual(formation.layers, ['dayun', 'year']);
      assert.doesNotMatch(formatBaziDynamicTriggers(dual, 0), /申子辰/);
      assert.match(formatBaziDynamicTriggers(dual, 1), /申子辰/);
      const evidence = buildFortuneEvidence(original, [
        { id: 'dayun', ganZhi: active.dayun.ganZhi, pillar: active.dayun }, { id: 'year', ganZhi: active.year.ganZhi, pillar: active.year },
      ]);
      assert.deepEqual(evidence.formations.find(({ branches }) => branches.join('') === '申子辰')?.triggers, [
        { layer: 'dayun', branch: '申' }, { layer: 'year', branch: '子' },
      ]);
      const clashing = buildBaziDynamicTriggers(natal, { dayun: pillar('丙戌'), year: pillar('戊戌') }).storehouseClashes;
      assert.equal(clashing.length, 1);
      assert.deepEqual(clashing[0].layers, ['dayun', 'year']);
      assert.ok(clashing[0].stableKey);
    });

    test('玄空两侧分别核邻山与卦界，1800 立春前可回推节气年', () => {
      for (const [year, sitMountain, center, left, right] of [[1928, '甲', 75, '寅', '卯'], [2008, '丑', 30, '癸', '艮']] as const) {
        const bare = calculateXuanKongPlate(year, sitMountain, '替卦');
        assert.equal(bare.formation, '旺山旺向');
        assert.match(bare.formationEvidence.limitation!, /待核/);
        for (const [offset, neighbor, cross] of [[-5.5, left, true], [5.5, right, false]] as const) {
          const chart = xuankong({ question, construction: { year }, mode: '替卦', confirmJianXiang: true, orientation: {
            kind: 'degree', degree: center + offset + 180, reading: 'facing', northReference: 'true', uncertaintyDegrees: 0.2,
          } }).data.charts[0];
          assert.deepEqual(chart.plates, bare.plates);
          assert.equal(chart.formation, '替卦到山到向未成旺局');
          assert.equal(chart.formationEvidence.substituteSide?.sittingNeighbor, neighbor);
          assert.equal(chart.formationEvidence.substituteSide?.adjacentTrigramDiffers, cross);
          assert.equal(chart.formationEvidence.substituteSide?.crossesTrigram, false);
          assert.equal(chart.formationEvidence.substituteSide?.mixesPolarity, !cross);
        }
      }
      const historic = xuankong({ question, construction: { year: 1800, month: 1, day: 1 }, orientation: { kind: 'mountain', sitMountain: '甲' } });
      assert.deepEqual(historic.data.periodYears, [1799]);
      assert.throws(() => xuankong({ question, construction: { year: 1799 }, orientation: { kind: 'mountain', sitMountain: '甲' } }));
    });

    test('固定辈分足额 50，复姓末字读音统一，字库缓存不可改写', async () => {
      for (const generationPosition of ['first', 'second'] as const) {
        const result = await calculate('chinese-naming', { surname: '诸葛', generationCharacter: '安', generationPosition, limit: 50, question, currentTime });
        assert.equal(result.data.candidates.length, 50);
        for (const candidate of result.data.candidates) {
          assert.notEqual(candidate.givenName, '安安');
          assert.equal([...candidate.givenName][generationPosition === 'first' ? 0 : 1], '安');
          assert.equal(candidate.analysis.chars[1].surnameReading, 'gě');
        }
      }
      assert.equal(getSurnameReading(['诸', '葛'], 1), 'gě');
      const dictionary = await loadCharacterDictionary();
      assert.ok(Object.isFrozen(dictionary.rows) && Object.isFrozen(dictionary.rows[0]));
      assert.ok(Object.isFrozen(dictionary.searchOrder) && Object.isFrozen(dictionary.detailAt(0)));
    });

    test('自由双字分桶与全枚举一致，字形笔画异体共享首字名额', () => {
      const readings = ['ān', 'àn', 'níng', 'gě', 'gé', 'yú'];
      for (const seed of [3, 12, 27]) {
        const entries = Array.from({ length: 100 }, (_, i) => {
          const char = String.fromCodePoint(0x4e00 + i), simplified = String.fromCodePoint(0x4e00 + i % 91);
          const first = readings[(i * i + seed) % readings.length];
          const meta = { simplified, kangxiStrokes: 2 + (i * seed + i * i) % 27,
            structure: ['上下', '左右', '独体', ''][i % 4] } as CharacterDetail;
          return { char, meta, key: char, score: (i * seed + i % 7) % 58, reading: { first, base: first.normalize('NFD').replace(/\p{M}/gu, '') } };
        }).sort((a, b) => b.score - a.score);
        const scorer = createSurnameStrokeScorer([16, 15]);
        const surname = { first: 'gě', base: 'ge' };
        const pairs = entries.flatMap((a, firstIndex) => entries.flatMap((b, secondIndex) => {
          if (a.meta.simplified === b.meta.simplified) return [];
          const bonus = a.meta.structure && b.meta.structure && a.meta.structure !== b.meta.structure ? 6 : 0;
          return [{ given: a.char + b.char, firstIndex, secondIndex, score: a.score + b.score + bonus
            + scorer(a.meta.kangxiStrokes, b.meta.kangxiStrokes) * 2 + evaluateNamingHomophonePenalty(surname.first, a.reading.first)
            + evaluateNamingHomophonePenalty(a.reading.first, b.reading.first) }];
        })).sort((a, b) => b.score - a.score);
        for (const limit of [1, 17, 50]) {
          const counts = new Map<string, number>();
          const expected = pairs.filter(({ firstIndex }) => {
            const glyph = entries[firstIndex].meta.simplified;
            const count = counts.get(glyph) ?? 0;
            counts.set(glyph, count + 1);
            return count < 2;
          }).slice(0, limit);
          assert.deepEqual(rankFreeDoubleNames(entries, scorer, surname, limit), expected);
        }
      }
    });

    test('奇门与年运热态深层事实保持隔离', () => {
      const day = SolarDay.fromYmd(2026, 3, 1);
      const time = SolarTime.fromYmdHms(2026, 3, 1, 12, 0, 0);
      const phase = getQimenLunarPhase(day), term = getQimenSolarTerm(time);
      const termName = term.getName();
      assert.equal(Reflect.set(phase, 'name', '伪造'), false);
      assert.equal(Reflect.set(term, 'index', 0), false);
      assert.equal(Reflect.set((term as any).names, term.getIndex(), '伪造'), false);
      assert.equal(getQimenSolarTerm(time).getName(), termName);
      const gz = { year: '丙午', month: '庚寅', day: '甲子', hour: '庚午' };
      const season = () => buildSeasonality(gz, new Date(currentTime));
      const first = season();
      const moonBefore = structuredClone(first.moonPhaseEvidence);
      Reflect.set(first.moonPhaseEvidence, 'eightPhaseName', '伪造');
      assert.deepEqual(season().moonPhaseEvidence, moonBefore);
      const year = getYearlyWuyun(2026);
      const anchor = year.qiSteps[0].boundaryTime!.startTimestamp + 1_000;
      const before = getMonthlyWuyunStep(2026, anchor);
      assert.equal(Reflect.set(year.qiSteps[0].hostGuestRelation, 'kind', '伪造'), false);
      assert.equal(getMonthlyWuyunStep(2026, anchor), before);
      const calendar = getFortuneCalendar(2026, 3, 1);
      calendar.ganzhi.day = '伪造';
      assert.notEqual(getFortuneCalendar(2026, 3, 1).ganzhi.day, '伪造');
    });

    test('紫微十二宫发现旋转等价闭环、自化与非核心入口，提示词保持命财官夫优先', () => {
      const names = ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'];
      const palaces = names.map((name, index) => ({ name, index, earthlyBranch: '子', heavenlyStem: '甲', flyingTransformations: [
        { mutagen: '禄' as const, star: '文昌', targetIndex: index === 1 ? 3 : index === 3 ? 5 : index === 5 ? 1 : index },
      ] }));
      const trace = buildZiweiFlyingTrace(palaces, 'default');
      assert.deepEqual(trace.sources.map(({ palace }) => palace.name), ['命宫', '财帛', '官禄', '夫妻']);
      assert.equal(trace.cycles.filter(({ stableKey }) => stableKey === '禄:1,3,5').length, 1);
      assert.ok(trace.cycles.some(({ stableKey, path }) => stableKey === '禄:11' && path.length === 1));
      const prompt = formatZiweiFlyingTrace(trace);
      assert.match(prompt, /^命宫/);
      assert.match(prompt, /兄弟化禄回路：兄弟→子女→疾厄→兄弟/);
    });
  });
});

describe("astro vedic truth", () => {
  test('1. 天文真值与真实月龄：1900–2100 真实新月月龄、24节气秒级精度、均时差极值、极昼极夜与交点莉莉丝凯龙', () => {
    // 1a. 真实月龄 trueMoonAgeDays（非枚举兼容快照）
    let maxAgeDiff = 0;
    for (const year of [1900, 1950, 2000, 2024, 2100]) {
      for (let d = 0; d < 360; d += 12) {
        const ts = Date.UTC(year, 0, 1 + d, 12, 0, 0);
        const ev = calculateCivilMoonPhaseEvidence(ts);
        assert.equal(Object.prototype.propertyIsEnumerable.call(ev, 'trueMoonAgeDays'), false);
        assert.equal(Object.keys(ev).includes('trueMoonAgeDays'), false);
        const age = ev.trueMoonAgeDays!;
        assert.ok(Number.isFinite(age) && age >= 0 && age < 29.9, `${ev.utcDateTime} trueMoonAgeDays=${age}`);
        maxAgeDiff = Math.max(maxAgeDiff, Math.abs(age - ev.approximateMoonAgeDays));
        if (ev.previousPrincipalPhase.targetAngleDegrees === 0) {
          const atNew = calculateCivilMoonPhaseEvidence(ev.previousPrincipalPhase.utcTimestamp);
          assert.equal(atNew.trueMoonAgeDays, 0);
          assert.equal(atNew.currentPrincipalPhase?.name, '朔');
          const beforeNew = calculateCivilMoonPhaseEvidence(ev.previousPrincipalPhase.utcTimestamp - 1000);
          assert.ok(beforeNew.trueMoonAgeDays! > 28.5 && beforeNew.trueMoonAgeDays! < 29.9);
        }
      }
    }
    assert.ok(maxAgeDiff > 0.3 && maxAgeDiff < 1.2, `true vs approximate maxDiff=${maxAgeDiff}`);
    const reader = createAlmanacMoonPhaseReader();
    const sampleTs = Date.UTC(2026, 5, 15, 4, 0, 0);
    const almanacMoon = reader(sampleTs);
    assert.equal(almanacMoon.previous.utcDateTime, calculateCivilMoonPhaseEvidence(sampleTs).previousPrincipalPhase.utcDateTime);

    // 1b. 1900–2100 跨世纪 24 节气秒级精度与单调递进（7 个世纪代表年份 × 24 节气 = 168 项）
    for (const year of [1900, 1949, 1986, 2000, 2025, 2050, 2100]) {
      let prevTs = -Infinity;
      for (let idx = 0; idx < 24; idx++) {
        const term = calculateSolarTermEvidence(year, idx);
        const expectedTarget = (270 + idx * 15) % 360;
        assert.equal(term.targetLongitudeDegrees, expectedTarget);
        const sunLon = embeddedEphemeris.longitude('sun', timestampToJulianDay(term.utcTimestamp));
        assert.ok(shortestArcDegrees(sunLon, expectedTarget) < 0.002, `${year} term ${idx} ephemeris diff=${shortestArcDegrees(sunLon, expectedTarget)}°`);
        assert.ok(term.residualDegrees < 0.02, `${year} term ${idx} residual=${term.residualDegrees}`);
        assert.ok(Math.abs(term.seedDifferenceSeconds) < 900, `${year} term ${idx} low-order diff=${term.seedDifferenceSeconds}s`);
        assert.ok(term.utcTimestamp > prevTs, `${year} term ${idx} monotonic`);
        prevTs = term.utcTimestamp;
      }
    }

    // 1c. 均时差极值与过零校验（1900 / 2000 / 2100）
    for (const year of [1900, 2000, 2100]) {
      let minEot = Infinity;
      let maxEot = -Infinity;
      let zeroCrossings = 0;
      let prevSign = 0;
      for (let day = 0; day < 365; day++) {
        const eot = trueSolarTime(new Date(Date.UTC(year, 0, 1 + day, 12, 0, 0)), 120).equationOfTimeMinutes;
        minEot = Math.min(minEot, eot);
        maxEot = Math.max(maxEot, eot);
        const sign = Math.sign(eot);
        if (prevSign !== 0 && sign !== 0 && sign !== prevSign) zeroCrossings++;
        if (sign !== 0) prevSign = sign;
      }
      assert.ok(minEot < -13.9 && minEot > -14.8, `${year} minEot=${minEot}`);
      assert.ok(maxEot > 16.0 && maxEot < 16.8, `${year} maxEot=${maxEot}`);
      assert.equal(zeroCrossings, 4, `${year} EoT annual zero crossings`);
    }

    // 1d. 太阳出没、极昼极夜与 DST 回拨日边界
    const polarSummer = solarIllumination({
      timestamp: Date.UTC(2024, 5, 21, 12, 0, 0),
      year: 2024, month: 6, day: 21, latitude: 78.22, longitude: 15.65, timezone: 2,
    });
    assert.equal(polarSummer.sunriseSunset.status, '全天高于阈值');
    assert.equal(polarSummer.daylight, true);
    assert.equal(polarSummer.sunriseSunset.crossings.length, 0);

    const polarWinter = solarIllumination({
      timestamp: Date.UTC(2024, 11, 21, 12, 0, 0),
      year: 2024, month: 12, day: 21, latitude: 78.22, longitude: 15.65, timezone: 1,
    });
    assert.equal(polarWinter.sunriseSunset.status, '全天低于阈值');
    assert.equal(polarWinter.daylight, false);

    const dstFallBack = solarIllumination({
      timestamp: Date.UTC(2024, 10, 3, 15, 0, 0),
      year: 2024, month: 11, day: 3, latitude: 40.7128, longitude: -74.006, timezone: -5, timeZoneId: 'America/New_York',
    });
    assert.equal(dstFallBack.sunriseSunset.status, '正常交点');
    assert.equal(dstFallBack.sunriseSunset.crossings.length, 2);
    assert.equal(dstFallBack.sunriseSunset.crossings[0]!.timezone, -5);

    // 1e. 1900–2100 交点 / 莉莉丝 / 凯龙精度与物理约束
    for (const year of [1900, 1935, 1970, 2000, 2035, 2070, 2100]) {
      const jd = julianDay(year, 6, 15, 12, 0, 0);
      const sun = embeddedEphemeris.position('sun', jd);
      const meanNode = embeddedEphemeris.position('mean_node', jd);
      const trueNode = embeddedEphemeris.position('true_node', jd);
      const meanLilith = embeddedEphemeris.position('mean_lilith', jd);
      const trueLilith = embeddedEphemeris.position('true_lilith', jd);
      const chiron = embeddedEphemeris.position('chiron', jd);
      assert.ok(sun.speed > 0.9 && sun.speed < 1.05 && !sun.retrograde);
      assert.ok(Math.abs(meanNode.speed + 0.05295) < 0.002 && meanNode.retrograde);
      assert.ok(shortestArcDegrees(trueNode.lon, meanNode.lon) < 2.2);
      assert.ok(shortestArcDegrees(trueLilith.lon, meanLilith.lon) < 36);
      assert.ok(Number.isFinite(chiron.lon) && chiron.lon >= 0 && chiron.lon < 360 && Math.abs(chiron.speed) < 0.25);
    }
  });

  test('2. 印占 BPHS 全分盘（D1–D60 全16分盘穷举）与 Shadbala / 12上升 / Yogini-Vimshottari 校勘', () => {
    assert.deepEqual([...SUPPORTED_VARGA_DIVISIONS], [1, 2, 3, 4, 7, 9, 10, 12, 16, 20, 24, 27, 30, 40, 45, 60]);
    assert.equal(SHODASHAVARGA_DIVISIONS.length, 16);

    // 2a. 逐盘穷举核验全部 16 分盘（12星座 × 各分盘全部分段）
    const expectedVarga = (sign: number, withinDeg: number, n: SupportedVarga): number => {
      if (n === 30) {
        if (sign % 2 === 0) {
          if (withinDeg < 5) return 0;
          if (withinDeg < 10) return 10;
          if (withinDeg < 18) return 8;
          if (withinDeg < 25) return 2;
          return 6;
        }
        if (withinDeg < 5) return 1;
        if (withinDeg < 12) return 5;
        if (withinDeg < 20) return 11;
        if (withinDeg < 25) return 9;
        return 7;
      }
      const div = Math.min(n - 1, Math.floor((withinDeg * n) / 30));
      switch (n) {
        case 1: return sign;
        case 2: return (sign % 2 === 0 ? (div === 0 ? 4 : 3) : (div === 0 ? 3 : 4));
        case 3: return (sign + 4 * div) % 12;
        case 4: return (sign + 3 * div) % 12;
        case 7: return (sign % 2 === 0 ? sign + div : sign + 6 + div) % 12;
        case 9: return ([0, 9, 6, 3][sign % 4]! + div) % 12;
        case 10: return (sign % 2 === 0 ? sign + div : sign + 8 + div) % 12;
        case 12: return (sign + div) % 12;
        case 16: return ([0, 4, 8][sign % 3]! + div) % 12;
        case 20: return ([0, 8, 4][sign % 3]! + div) % 12;
        case 24: return ((sign % 2 === 0 ? 4 : 3) + div) % 12;
        case 27: return ([0, 3, 6, 9][sign % 4]! + div) % 12;
        case 40: return ((sign % 2 === 0 ? 0 : 6) + div) % 12;
        case 45: return ([0, 4, 8][sign % 3]! + div) % 12;
        case 60: return (sign + div) % 12;
      }
    };

    for (const n of SUPPORTED_VARGA_DIVISIONS) {
      const sampleCount = n === 30 ? 30 : n;
      for (let sign = 0; sign < 12; sign++) {
        for (let slot = 0; slot < sampleCount; slot++) {
          const within = n === 30 ? slot + 0.5 : (slot + 0.5) * (30 / n);
          const lon = sign * 30 + within;
          assert.equal(vargaSignIndex(lon, n), expectedVarga(sign, within, n), `D${n} sign=${sign} within=${within}`);
        }
      }
    }
    // D30 Trimshamsha 奇偶宫不等分段精确临界边界校验
    for (const [deg, oddSign, evenSign] of [
      [0, 0, 1], [4.9999, 0, 1], [5, 10, 5], [9.9999, 10, 5],
      [10, 8, 5], [11.9999, 8, 5], [12, 8, 11], [17.9999, 8, 11],
      [18, 2, 11], [19.9999, 2, 11], [20, 2, 9], [24.9999, 2, 9],
      [25, 6, 7], [29.9999, 6, 7],
    ] as const) {
      assert.equal(vargaSignIndex(deg, 30), oddSign, `odd D30 deg=${deg}`);
      assert.equal(vargaSignIndex(30 + deg, 30), evenSign, `even D30 deg=${deg}`);
    }
    const all16 = buildShodashvargaCharts(15, {
      sun: 15, moon: 45, mars: 75, mercury: 105, jupiter: 135, venus: 165, saturn: 195, rahu: 225, ketu: 45,
    });
    assert.equal(Object.keys(all16).length, 16);
    assert.equal(all16.d20.division, 20);
    assert.equal(all16.d27.division, 27);
    assert.equal(all16.d40.division, 40);
    assert.equal(all16.d45.division, 45);

    // 2b. Shadbala 导出兼容 + 六力子项精确求和 + Bhava Bala 射手/摩羯半座边界
    assert.equal(SHADBALA_VERSION, 'bphs-seven-grahas-v3');
    assert.equal(SHADBALA_MINIMUM_VIRUPAS.mercury, 420);
    assert.equal(aspectVirupas(180, []), 60);
    assert.equal(computeChestaKendra('sun', 100, 100).virupas, 0);
    const sbInput: ShadbalaInput = {
      planets: {
        sun: { lon: 10, speed: 0.98, dec: 4 },
        moon: { lon: 190, speed: 13.1, dec: -4 },
        mars: { lon: 298, speed: 0.65, dec: -20 },
        mercury: { lon: 18, speed: 1.4, dec: 7 },
        jupiter: { lon: 95, speed: -0.1, dec: 23 },
        venus: { lon: 357, speed: 1.2, dec: -1 },
        saturn: { lon: 200, speed: 0.04, dec: -8 },
      },
      navamshaSigns: Object.fromEntries(ASHTAKAVARGA_PLANETS.map((k) => [k, vargaSignIndex(
        { sun: 10, moon: 190, mars: 298, mercury: 18, jupiter: 95, venus: 357, saturn: 200 }[k], 9,
      )])) as ShadbalaInput['navamshaSigns'],
      ascendant: 250, // 射手 10° (<15° 属 Nara)
      midheaven: 160,
      julianDay: julianDay(2024, 4, 1, 12, 0, 0),
      latitude: 39.9,
      longitude: 116.4,
      apparentSolarHour: 12,
      nodes: { rahu: 10, ketu: 190 },
      moonLatitude: 1,
      eclipseAtBirth: null,
    };
    const sb = calculateShadbala(sbInput);
    assert.equal(sb.bhavaBala.houses[0]!.digCategory, 'nara');       // 射手 10°
    assert.equal(sb.bhavaBala.houses[1]!.digCategory, 'chatushpada'); // 摩羯 10° (<15°)
    const sbLater = calculateShadbala({ ...sbInput, ascendant: 260 });  // 射手 20° (>=15°)
    assert.equal(sbLater.bhavaBala.houses[0]!.digCategory, 'chatushpada');
    assert.equal(sbLater.bhavaBala.houses[1]!.digCategory, 'jalachara');   // 摩羯 20° (>=15°)
    const directBhava = calculateBhavaBala({
      ascendant: 250,
      planets: sbInput.planets,
      grahaTotalVirupas: Object.fromEntries(sb.ranking.map((r) => [r.key, r.totalVirupas])) as Record<(typeof ASHTAKAVARGA_PLANETS)[number], number>,
      benefic: { sun: false, moon: sb.phase.waxing, mars: false, mercury: sb.phase.mercuryBenefic, jupiter: true, venus: true, saturn: false },
    });
    assert.deepEqual(directBhava, sb.bhavaBala);

    // 2c. 12 上升功能吉凶 / Maraka / Yogakaraka / Badhakesh / Kendradhipati 穷举校验
    const expectedYogakaraka: Record<number, string[]> = {
      0: [], 1: ['saturn'], 2: [], 3: ['mars'], 4: ['mars'], 5: [],
      6: ['saturn'], 7: [], 8: [], 9: ['venus'], 10: ['venus'], 11: [],
    };
    for (let asc = 0; asc < 12; asc++) {
      const roles = evaluateLagnaFunctionalRoles(asc);
      assert.deepEqual(roles.yogakarakas, expectedYogakaraka[asc], `asc=${asc} YK`);
      assert.equal(roles.badhakaHouse, asc % 3 === 0 ? 11 : asc % 3 === 1 ? 9 : 7);
      assert.ok(roles.marakaLords.length >= 1 && roles.marakaLords.length <= 2);
      assert.ok(roles.trineLords.every((p) => roles.functionalBenefics.includes(p)));
      assert.ok(roles.functionalMalefics.every((p) => !roles.trineLords.includes(p)));
    }
    assert.deepEqual(evaluateLagnaFunctionalRoles(2).kendradhipatiLords, ['jupiter']);
    assert.deepEqual(evaluateLagnaFunctionalRoles(5).kendradhipatiLords, ['jupiter']);
    assert.deepEqual(evaluateLagnaFunctionalRoles(8).kendradhipatiLords, ['mercury']);
    assert.deepEqual(evaluateLagnaFunctionalRoles(11).kendradhipatiLords, ['mercury']);

    // 2d. Vimshottari & Yogini 边界与 120/36 年跨周期延展
    const natalJd = julianDay(1990, 5, 15, 6, 0, 0);
    const vimPeriods = dashaTimeline(VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, 'sun', natalJd, 6);
    assert.equal(activePeriodIndex(vimPeriods, natalJd), 0);
    const extendedVim = extendDashaTimeline(vimPeriods, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, natalJd + 125 * 365.25);
    assert.ok(extendedVim.length > 9 && activePeriodIndex(extendedVim, natalJd + 125 * 365.25) >= 9);
    const yoginiPeriods = dashaTimeline(YOGINIS, yoginiYears, 'Mangala', natalJd, 1);
    const extendedYogini = extendDashaTimeline(yoginiPeriods, YOGINIS, yoginiYears, natalJd + 40 * 365.25);
    const yIdx = activePeriodIndex(extendedYogini, natalJd + 40 * 365.25);
    assert.ok(yIdx >= 8);
    assert.ok(activeSubdivision(extendedYogini[yIdx]!, YOGINIS, yoginiYears, natalJd + 40 * 365.25));
  });

  test('3. 西占推运（次限/太阳弧/法达/七大宫制极圈/合盘组合时空）与七政宿曜卜卦人类图边界', async () => {
    // 3a. 法达（Firdaria）昼夜交点位置（Al-Biruni vs Bonatti）与 7 段副限
    const birthIso = '1990-05-15T06:00:00.000Z';
    const dayTl = calculateFirdariaTimeline(birthIso, true, 'al-biruni', 75);
    const nightBiruni = calculateFirdariaTimeline(birthIso, false, 'al-biruni', 75);
    const nightBonatti = calculateFirdariaTimeline(birthIso, false, 'bonatti', 75);
    assert.equal(dayTl.reduce((s, p) => s + p.years, 0), 75);
    assert.equal(nightBiruni.map((p) => p.ruler).slice(-2).join(','), '北交点,南交点');
    assert.deepEqual(nightBonatti.slice(4, 6).map((p) => [p.ruler, p.startAge, p.endAge]), [
      ['北交点', 39, 42],
      ['南交点', 42, 44],
    ]);
    for (const p of nightBonatti) {
      assert.equal(p.subPeriods.length, p.hasSubPeriods ? 7 : 0);
      if (p.hasSubPeriods) assert.equal(p.subPeriods[0]!.ruler, p.ruler);
    }
    const firdWrap = calculateFirdaria(birthIso, '2066-05-15T06:00:00.000Z', true, 'al-biruni');
    assert.ok(firdWrap && firdWrap.majorStartAge === 75 && firdWrap.majorRuler === '太阳');

    // 3b. 七大宫制极圈内外与退化边界
    const jd = julianDay(2024, 6, 21, 12, 0, 0);
    for (const hs of ['placidus', 'koch', 'regiomontanus', 'campanus', 'porphyry', 'equal', 'whole_sign'] as const) {
      const inside = westernChartAt(embeddedEphemeris, jd, 66.4, 15, { houseSystem: hs, aspects: {} });
      assert.equal(inside.houseSystem, hs);
      const polar = westernChartAt(embeddedEphemeris, jd, 67, 15, { houseSystem: hs, aspects: {} });
      if (hs === 'placidus' || hs === 'koch') {
        assert.equal(polar.houseSystem, 'whole_sign');
        assert.ok(polar.fallbackReason);
      } else {
        assert.equal(polar.houseSystem, hs);
      }
    }

    // 3c. 次限推进、太阳弧、三限与合盘/Davison/Marks 精度及拆瘦重导出兼容
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
    const abFlow = await calculate('astrolabe', {
      question: '推运精度核验',
      birth,
      flow: { reference: { kind: 'day', year: 2020, month: 5, day: 15 }, techniques: ['secondary', 'solar-arc', 'firdaria', 'solar-return'] },
    });
    assert.equal(abFlow.data.flow!.secondary!.status, 'calculated');
    if (abFlow.data.flow!.secondary!.status === 'calculated') {
      assert.ok(Math.abs(abFlow.data.flow!.secondary!.ageYears - 30) < 0.01);
      const natalSun = abFlow.data.points.find((p) => p.id === 'sun')!.longitude;
      const progSun = abFlow.data.flow!.secondary!.points.find((p) => p.id === 'sun')!.longitude;
      if (abFlow.data.flow!.solarArc!.status === 'calculated') {
        const arc = abFlow.data.flow!.solarArc!.arcDegrees;
        assert.ok(shortestArcDegrees(natalSun + arc, progSun) < 1e-6);
      }
    }
    assert.equal(typeof movingPositionsAt, 'function');
    assert.equal(typeof buildClassicalDignities, 'function');
    assert.equal(typeof calculateAstrolabeFlowHighlights, 'function');
    const tertiary = calculateTertiaryProgressions(abFlow.data.basis.julianDay, timestampToJulianDay(Date.UTC(2020, 4, 15, 6, 0, 0)), 39.9, 116.4, abFlow.data.points);
    assert.equal(tertiary.status, 'calculated');

    // Davison & Marks 球面中点与对跖退化保护
    const dav = calculateDavisonChart(
      { julianDay: jd, latitude: 0, longitude: 0 },
      { julianDay: jd + 2, latitude: 0, longitude: 180 },
    );
    assert.equal(dav.coordinates.isAntipodalDegenerate, true);
    const marks = calculateMarksCharts(
      { label: '甲', julianDay: jd, latitude: 31.23, longitude: 121.47 },
      { label: '乙', julianDay: jd + 100, latitude: 40.71, longitude: -74.01 },
    );
    assert.ok(marks.person1ToPerson2.points.length === 10 && marks.person2ToPerson1.points.length === 10);

    // 3d. 七政拆瘦重导出 + 宿曜 27×27=729 三九闭环 + 卜卦/人类图
    assert.equal(isNodeOppositionPair('流曜罗睺(火余)', '本命计都(土余)'), true);
    assert.equal(typeof buildQizhengCompactFortune, 'function');
    assert.equal(SUYAO_27_MANSIONS.length, 27);
    for (let a = 0; a < 27; a++) {
      for (let b = 0; b < 27; b++) {
        const rel = computeSanjiuRelation(a, b);
        const rev = computeSanjiuRelation(b, a);
        assert.equal(rel.relationType, rev.relationType);
        assert.equal(rel.minDistance, rev.minDistance);
        assert.equal(rel.aSeesB, rev.bSeesA);
      }
    }
    const horary = calculateHoraryData({
      divinationTime: '2026-06-15T06:00:00Z',
      horary: { latitude: 39.9, longitude: 116.4, timezone: 8, quesitedHouse: 7, houseSystem: 'regiomontanus' },
    });
    assert.equal(horary.cusps.length, 12);
    const hdRoot = solveDesignJulianDay(jd, embeddedEphemeris.longitude('sun', jd), embeddedEphemeris);
    assert.ok(Math.abs(hdRoot.errorDeg) < 1e-6);
  });
});
