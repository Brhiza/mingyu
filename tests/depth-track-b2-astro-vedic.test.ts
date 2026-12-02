import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import worker from '../src/worker';
import { calculateAstroProfection } from '../src/systems/astrology/advanced';
import { scoreClassicalDignity } from '../src/systems/astrology/dignities';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { solarPlanetaryHour } from '../src/systems/astrology/planetary-hour';
import { jdToUtcIso, shortestArcDegrees, timestampToJulianDay, zodiacSignIndex } from '../src/systems/astronomy/ephemeris';
import { calculateAstrolabeIndependentData, renderAstrolabeIndependentData } from '../src/systems/astrolabe';
import { calculateAstrolabeFlowHighlights } from '../src/systems/astrolabe-flow';
import { calculateFullHecan } from '../src/systems/hecan';
import { calculateHoraryData } from '../src/systems/horary';
import { calculateHumanDesignContract } from '../src/systems/human-design';
import { CHANNELS } from '../src/systems/human-design/constants';
import { getSuyaoYearMansion } from '../src/systems/suyao';
import { calculateVedicData } from '../src/systems/vedic';
import { evaluateGochara, legacyGocharaProjection, relativeHouse } from '../src/systems/vedic/dosha';

const question = '2026年阶段运势如何？';
const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 0, latitude: 39.9, longitude: 0 };
const referenceTime = '2026-07-15T04:00:00Z';
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };
const jd = (iso: string) => timestampToJulianDay(Date.parse(iso));

test('B2 Vedic uses actual planetary hours and verifies archived Shadbala v2', async () => {
  const earlyBirth = { ...birth, year: 2024, month: 6, day: 21, hour: 3, latitude: 65 };
  const source = { birth: earlyBirth, referenceTime };
  const chart = await calculate('vedic', { ...source, question });
  const hour = solarPlanetaryHour(embeddedEphemeris, chart.data.basis.julianDay, earlyBirth.latitude, earlyBirth.longitude, earlyBirth);
  assert.ok(hour);
  assert.equal(chart.data.shadbala.shadbalaVersion, 'bphs-seven-grahas-v3');
  assert.equal(chart.data.shadbala.lords.vara, hour.dayRuler);
  assert.equal(chart.data.shadbala.lords.hora, hour.ruler);
  assert.equal(chart.data.shadbala.tribhaga.lord, 'mercury'); // BPHS 27.12, first daylight third.
  assert.equal(chart.data.shadbala.ranking.find(({ key }) => key === 'jupiter')?.details.kala.tribhaga, 60);

  const { charakarakas, karakamshaLagna, ...v2 } = await calculateVedicData(source, undefined, false, false, true);
  const archived = { ...chart, data: { ...v2, gochara: legacyGocharaProjection(v2.gochara) } };
  assert.equal(v2.shadbala.shadbalaVersion, 'bphs-seven-grahas-v2');
  assert.notDeepEqual(v2.shadbala.lords, chart.data.shadbala.lords);
  assert.match((await reprompt({ method: 'vedic', result: archived, question })).prompt.text, /七曜主星/);
  archived.data.shadbala.ranking[0].details.sthana.drekkana += 1;
  await assert.rejects(() => reprompt({ method: 'vedic', result: archived, question }), tampered);
});

test('B2 Vedic double transit requires both aspects, scores Saturn Vedha and exposes the nodal axis and seven Karakas', async () => {
  const data = await calculateVedicData({ birth, referenceTime });
  const { charakarakas, karakamshaLagna, grahas, ashtakavarga } = data;
  assert.deepEqual(charakarakas.map(({ role }) => role), ['AK', 'AmK', 'BK', 'MK', 'PK', 'GK', 'DK']);
  assert.equal(new Set(charakarakas.map(({ key }) => key)).size, 7);
  assert.ok(charakarakas.every(({ signDeg }, i) => i === 0 || signDeg <= charakarakas[i - 1].signDeg));
  assert.equal(karakamshaLagna.signIndex, grahas[charakarakas[0].key].d9SignIndex);
  assert.equal(data.gochara.dasha.antarLord, data.dashas.active!.vimshottari.antarKey);

  const natal = { ...grahas, moon: { ...grahas.moon, signIndex: 6 }, sun: { ...grahas.sun, signIndex: 11 }, venus: { ...grahas.venus, signIndex: 3 } };
  const transit = evaluateGochara(natal, 11, ashtakavarga, { referenceTime, dashaLord: 'sun', antarKey: 'venus' });
  assert.equal(transit.saturn.houseFromMoon, 6);
  assert.equal(transit.saturn.vedhaHouse, 9);
  assert.equal(transit.saturn.vedhaActive, true);
  assert.equal(transit.saturn.vedhaPlanets.includes('sun'), false); // Sun is in the blocking sign, but exempt.
  assert.equal(zodiacSignIndex(embeddedEphemeris.longitude('sun', jd(referenceTime), { zodiac: 'sidereal:lahiri' })), 2);
  assert.equal(transit.dasha.doubleTransit, true);
  assert.deepEqual(transit.dasha.doubleTransitTargets.maha,
    { lord: 'sun', signIndex: 11, aspectFromSaturn: 1, aspectFromJupiter: 9, active: true });
  assert.equal(transit.dasha.doubleTransitTargets.antar?.active, false);
  assert.deepEqual(transit.dasha.doubleTransitTargets.houses.map(({ active }) => active), [true, false, false]);
  assert.equal(evaluateGochara(natal, 0, ashtakavarga, { referenceTime }).dasha.doubleTransit, false);
  assert.equal(relativeHouse(transit.nodes.ketu.signIndex, transit.nodes.rahu.signIndex), 7);
  assert.equal(transit.nodes.rahu.houseFromMoon, relativeHouse(transit.nodes.rahu.signIndex, 6));
  assert.equal(transit.nodes.ketu.houseFromLagna, relativeHouse(transit.nodes.ketu.signIndex, 11));
  assert.equal(evaluateGochara({ ...natal, moon: { ...natal.moon, signIndex: 3 } }, 11, ashtakavarga, { referenceTime }).saturn.vedhaKind, 'reverse');
});

test('B2 Western compact profection follows the exact birthday and Whole Sign model', async () => {
  const polarCircleBirth = { ...birth, latitude: 63 };
  for (const [at, age] of [['2026-05-15T11:59:59Z', 35], ['2026-05-15T12:00:00Z', 36]] as const) {
    const data = await calculateAstrolabeIndependentData({
      birth: polarCircleBirth, flow: { reference: { kind: 'instant', at }, techniques: ['profection'] },
    });
    const report = data.flow?.profection;
    assert.equal(report?.status, 'calculated');
    if (report?.status !== 'calculated') assert.fail('profection unavailable');
    const asc = data.angles.find(({ id }) => id === 'asc')!;
    assert.equal(report.annual.signIndex, (asc.signIndex + age % 12) % 12);
    assert.equal(report.ageYears, age);
    assert.equal(report.annual.house, age % 12 + 1);
    assert.deepEqual(report.annual, calculateAstroProfection(data.basis.julianDay, jd(at), polarCircleBirth.latitude, polarCircleBirth.longitude).annual);
    const compact = renderAstrolabeIndependentData({ ...data, flow: data.flow && { ...data.flow, profection: null } }, question);
    assert.ok(compact.text.includes(`2026(${age}岁·${report.annual.house}宫${report.annual.signZh}·年主${report.annual.lordZh}·当前)`));
  }
  assert.equal(jdToUtcIso(jd('2026-05-15T11:59:59.123Z')), '2026-05-15T11:59:59.123Z');
  assert.equal(zodiacSignIndex(-30), 11);
  assert.equal(zodiacSignIndex(360), 0);
});

test('B2 Solar Return highlights select the active chart and saved three-return charts still verify', async () => {
  const flow = { reference: { kind: 'instant' as const, at: '2026-05-17T12:00:00Z' }, techniques: ['solar-return', 'profection'] as Array<'solar-return' | 'profection'> };
  const input = { birth, flow, question };
  const result = await calculate('astrolabe', input);
  const returns = result.data.flow.solarReturn;
  const archived = await calculateAstrolabeIndependentData(input, undefined, undefined, false, false, false, true);
  const oldReturns = archived.flow?.solarReturn;
  assert.equal(oldReturns?.status, 'calculated');
  if (oldReturns?.status !== 'calculated') assert.fail('returns unavailable');
  assert.equal(oldReturns.charts.length, 3);
  assert.equal(returns.charts.length, 2);
  assert.deepEqual(returns.charts.map(({ utcDateTime }) => utcDateTime), [returns.previousUtcDateTime, returns.nextUtcDateTime]);

  const data = result.data;
  const natalPoints = [...data.points.filter(({ id }) => !id.includes('lilith') && id !== 'chiron'),
    ...data.derived.filter(({ id }) => id === 'south_node'), ...data.angles.filter(({ id }) => id === 'asc' || id === 'mc')];
  const active = returns.charts[0].natalAspects.slice(0, 4).map((x) => `返照${x.movingName}${x.label}本命${x.natalName}`);
  assert.deepEqual(calculateAstrolabeFlowHighlights(flow, birth, data.basis.julianDay, natalPoints).solarReturnHighlights, active);
  assert.notDeepEqual(calculateAstrolabeFlowHighlights(flow, birth, data.basis.julianDay, natalPoints, true).solarReturnHighlights, active);
  const snapshot = { ...result, data: { ...archived, classicalDignities: data.classicalDignities } };
  assert.match((await reprompt({ method: 'astrolabe', result: snapshot, question })).prompt.text, /太阳返照/);
  oldReturns.charts[0].julianDay += 1;
  await assert.rejects(() => reprompt({ method: 'astrolabe', result: snapshot, question }), tampered);
});

const horaryAt = (divinationTime: string, quesitedHouse: number) => ({
  divinationTime, horary: { latitude: 39.9, longitude: 116.4, houseSystem: 'regiomontanus' as const, quesitedHouse },
});

test('B2 Horary verifies exact perfection, prohibition, frustration, reversal and ingress', () => {
  for (const [at, house, status, blocker] of [
    ['2026-01-02T01:00:00Z', 2, 'perfects', null],
    ['2026-01-05T04:00:00Z', 5, 'prohibited', 'venus'],
    ['2026-01-10T09:00:00Z', 10, 'frustrated', 'jupiter'],
    ['2026-02-07T13:00:00Z', 2, 'sign_exit_before_perfection', 'moon'],
    ['2029-01-04T19:00:00Z', 8, 'refranation', 'mercury'],
  ] as const) {
    const data = calculateHoraryData(horaryAt(at, house));
    const leg = Object.values(data.significatorAspects).find((x) => x?.perfection?.status === status);
    assert.ok(leg?.perfection, at);
    const event = leg.perfection;
    assert.ok(event.julianDay > data.jdUt);
    assert.equal('blocker' in event ? event.blocker : null, blocker);
    const longitude = (body: string) => embeddedEphemeris.longitude(body, event.julianDay);
    if (event.status === 'perfects') assert.ok(Math.abs(shortestArcDegrees(longitude(leg.from), longitude(leg.to)) - leg.aspectDeg) < 1e-4);
    if (event.status === 'sign_exit_before_perfection') assert.ok(shortestArcDegrees(longitude(event.blocker), Math.round(longitude(event.blocker) / 30) * 30) < 1e-4);
    if (event.status === 'refranation') {
      assert.ok(event.stationJulianDay);
      assert.ok(shortestArcDegrees(embeddedEphemeris.longitude(event.blocker, event.stationJulianDay - 0.001),
        embeddedEphemeris.longitude(event.blocker, event.stationJulianDay + 0.001)) < 1e-6);
    }
    for (const [planet, placement] of Object.entries(data.planets)) {
      const score = scoreClassicalDignity(planet as keyof typeof data.planets, placement.lon, data.sect === 'day');
      assert.equal(placement.dignityBreakdown.total, score.score);
      if (score.peregrine) assert.equal(score.details.find(({ kind }) => kind === 'peregrine')?.points, -5);
    }
  }
});

test('B2 Horary Collection requires reception and verified perfection of both applying legs', async () => {
  const at = '2027-02-07T18:00:00Z';
  const input = { ...horaryAt(at, 7), question };
  const result = await calculate('horary', input);
  const collection = result.data.lightTransfers.find(({ kind }) => kind === 'collection');
  assert.ok(collection?.collectionEvidence);
  const { planetAJulianDay, planetBJulianDay, receptions } = collection.collectionEvidence;
  for (const [applicant, julianDay, angle] of [[collection.planetA, planetAJulianDay, 180], [collection.planetB, planetBJulianDay, 120]] as const) {
    assert.ok(julianDay > result.data.jdUt);
    const delta = shortestArcDegrees(embeddedEphemeris.longitude(applicant, julianDay), embeddedEphemeris.longitude(collection.carrier, julianDay));
    assert.ok(Math.abs(delta - angle) < 1e-4);
    assert.ok(receptions.some((reception) => reception.from === applicant && reception.to === collection.carrier && reception.totalWeight > 0));
  }
  // The older phase-only model accepted both cases. One lacks reception;
  // the other has reception for both applicants but an intervening contact.
  for (const [time, house, collector, receivesBoth] of [
    ['2026-01-03T02:00:00Z', 3, 'sun', false],
    ['2026-01-11T10:00:00Z', 11, 'saturn', true],
  ] as const) {
    const source = horaryAt(time, house);
    const previous = calculateHoraryData(source, true);
    const candidate = previous.lightTransfers.find(({ kind, carrier }) => kind === 'collection' && carrier === collector);
    assert.ok(candidate);
    assert.equal([candidate.planetA, candidate.planetB].every((applicant) =>
      scoreClassicalDignity(collector, previous.planets[applicant].lon, previous.sect === 'day').details.some(({ points }) => points > 0)), receivesBoth);
    assert.ok(calculateHoraryData(source).lightTransfers.every(({ kind, carrier, planetA, planetB }) =>
      kind !== 'collection' || carrier !== collector || planetA !== candidate.planetA || planetB !== candidate.planetB));
  }
  collection.collectionEvidence.planetAJulianDay += 1;
  await assert.rejects(() => reprompt({ method: 'horary', result, question }), tampered);
});

test('B2 Human Design anchors the active return and exposes the next pre-birthday design entry', async () => {
  const activeReference = '2026-04-01T00:00:00Z';
  const result = await calculate('human-design', { birth, referenceTime: activeReference, question });
  const solar = result.data.lifeReturns.solarReturn;
  assert.equal(solar.year, 2025);
  assert.ok(solar.personalityReturn.primaryPass.exactTimeMs <= Date.parse(activeReference));
  const upcoming = solar.upcomingDesignReturn;
  assert.equal(upcoming.year, 2026);
  assert.ok(upcoming.designReturn.primaryPass.exactTimeMs <= Date.parse(activeReference));
  assert.ok(upcoming.personalityPass.exactTimeMs > Date.parse(activeReference));
  const union = new Set([...result.data.activatedGates, ...solar.personality, ...solar.design].map(({ gate }) => gate));
  const centers = new Set(CHANNELS.filter(({ gates }) => gates.every((gate) => union.has(gate))).flatMap(({ centers }) => centers));
  assert.deepEqual(new Set(solar.composite.definedCenters), centers);
  assert.equal(solar.composite.typeChanged, solar.composite.type !== result.data.type.id);
  assert.equal(solar.composite.authorityChanged, solar.composite.authority !== result.data.authority.id);
  assert.equal(solar.composite.definitionChanged, solar.composite.definition !== result.data.definition.id);
  assert.deepEqual(solar.lunarNodesTheme.map(({ gate }) => gate), [solar.coreGates.southNodeGate, solar.coreGates.northNodeGate]);
  const after = await calculate('human-design', { birth, referenceTime: '2026-05-17T00:00:00Z', question });
  assert.equal(after.data.lifeReturns.solarReturn.year, 2026);
  assert.equal(after.data.lifeReturns.solarReturn.upcomingDesignReturn, null);

  const old = await calculateHumanDesignContract({ birth, referenceTime: activeReference }, activeReference, 'birthday-window');
  assert.equal(old.lifeReturns.solarReturn.year, 2026);
  assert.match((await reprompt({ method: 'human-design', result: { ...result, data: old }, question })).prompt.text, /2026 年太阳回归/);
  old.lifeReturns.solarReturn.year = 2025;
  await assert.rejects(() => reprompt({ method: 'human-design', result: { ...result, data: old }, question }), tampered);
});

test('B2 civil timing uses the natal zone and Minglu and Hecan carry Western timing', async () => {
  const native = { year: 1990, month: 5, day: 15, timeZoneId: 'Asia/Shanghai' };
  const now = '2026-01-01T01:00:00+08:00';
  const suyao = await calculate('suyao', { person1: native, currentTime: now, question });
  const maya = await calculate('maya', { person1: native, currentTime: now, question });
  assert.deepEqual(suyao.data.timing.referenceDate, { year: 2026, month: 1, day: 1 });
  assert.deepEqual(maya.data.dailyTransit.targetDate, suyao.data.timing.referenceDate);
  const west = await calculate('maya', { person1: { ...native, timeZoneId: 'America/Los_Angeles' }, currentTime: now, question });
  assert.deepEqual(west.data.dailyTransit.targetDate, { year: 2025, month: 12, day: 31 });
  assert.equal(getSuyaoYearMansion(2010, 'nv').name, '女');
  assert.equal(getSuyaoYearMansion(2010, 'dou').name, '斗');
  const oxYear = await calculate('suyao', { person1: native, targetDate: { year: 2010, month: 7, day: 1 }, options: { oxMergeRule: 'nv' }, question });
  assert.equal(oxYear.data.timing.year.mansion.name, '女');

  const civilBirth = { ...native, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 } };
  const location = { latitude: 39.9, longitude: 116.4 };
  const hecan = await calculateFullHecan({ question, birth: civilBirth, location, flowYear: 2026, referenceTime: now, systems: ['astrolabe', 'suyao'] });
  assert.ok(hecan.computedMap.astrolabe?.result.data.flow.firdaria.majorRuler);
  assert.deepEqual(hecan.computedMap.suyao?.result.data.timing.referenceDate, { year: 2026, month: 1, day: 1 });
  const minglu = await calculate('minglu', { question, birth: civilBirth, gender: 'female', location, referenceTime: now,
    include: { astrolabe: true, ziwei: false, bazhai: false, qizheng: false, maya: true } });
  assert.equal(minglu.data.astrolabe.flow.profection.status, 'calculated');
  assert.deepEqual(minglu.data.maya.dailyTransit.targetDate, { year: 2026, month: 1, day: 1 });
  assert.match(minglu.data.crossSynthesis.dimensions.find(({ id }) => id === 'timing').astrolabeFocus, /年小限.*太阳返照/);
  assert.match((await reprompt({ method: 'minglu', result: minglu, question })).prompt.text, /太阳返照/);
});

test('B2 warm Worker horary requests stay below 10 ms mean CPU', async (t) => {
  const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'horary' };
  const run = async (index: number) => {
    const at = new Date(Date.UTC(2027, 1, 7, 18, index)).toISOString();
    const response = await worker.fetch(new Request('https://local/api/calculate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'horary', input: { ...horaryAt(at, 7), question } }),
    }), env);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  };
  for (let i = 0; i < 12; i++) await run(i);
  const start = process.cpuUsage(), count = 24;
  for (let i = 0; i < count; i++) await run(i + 12);
  const elapsed = process.cpuUsage(start);
  const mean = (elapsed.user + elapsed.system) / (1000 * count);
  t.diagnostic(`mean Worker CPU ${mean.toFixed(2)} ms`);
  assert.ok(mean < 10);
});
