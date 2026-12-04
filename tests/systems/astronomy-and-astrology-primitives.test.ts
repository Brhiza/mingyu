import assert from 'node:assert/strict';
import test from 'node:test';
import {
  antipodalMidpoint, locateInCyclicIntervals, normalizeDegrees, shortestArcDegrees, signedDegreesDifference,
} from '../../src/systems/astronomy/ephemeris';
import { bracketedRoot, cyclicResidual, findStations, splitAtStations } from '../../src/systems/astronomy/root-finder';
import { calculateAstrocartographySummary, calculateAstroZodiacalReleasing } from '../../src/systems/astrology/advanced';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { houseAt } from '../../src/systems/astrology/geometry';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import type { Natal } from '../../src/systems/astrolabe-flow';
import { calculateFullHecan } from '../../src/systems/hecan/calculate';
import { calculateHoraryData } from '../../src/systems/horary';
import type { PlanetaryActivation } from '../../src/systems/human-design';
import { CHANNELS } from '../../src/systems/human-design/constants';
import { calculateTransitOverlay, classifyChannelMembership } from '../../src/systems/human-design/cycles';
import { resolveLocalYear } from '../../src/systems/minglu';
import { locateMansion, mansionBoundaries } from '../../src/systems/qizheng/mansions';
import { calculateSuyaoData, computeSanjiuRelation, evaluateSanKuWithRyohan } from '../../src/systems/suyao';
import { calculateVedicData } from '../../src/systems/vedic';
import { calculateAshtottariBirth, isAshtottariApplicable, locateAshtottariMansion } from '../../src/systems/vedic/ashtottari';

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
