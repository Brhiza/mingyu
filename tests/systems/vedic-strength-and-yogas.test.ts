import assert from 'node:assert/strict';
import test from 'node:test';
import { varga } from 'caelus';
import { calculate } from '../../src/core';
import { buildCrossTopicMatrix, buildEvidenceCard, extractVedicDepth } from '../../src/systems/hecan/evidence';
import type { HecanComputedEntry } from '../../src/systems/hecan/meta';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet } from '../../src/systems/vedic/ashtakavarga';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, type GrahaKey } from '../../src/systems/vedic/constants';
import { calculateShadbala, type ShadbalaInput } from '../../src/systems/vedic/shadbala';
import { evaluateClassicalYogas, type YogaPlacement } from '../../src/systems/vedic/yogas';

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
  assert.equal(marsAtSpeed(0.524).components.chesta, 30);
  assert.equal(marsAtSpeed(-0.524).components.chesta, 60);
  const sunWith = (longitudes: Partial<Record<AshtakavargaPlanet, number>>) =>
    score(calculateShadbala(strengthInput(longitudes)), 'sun').components.drik;
  assert.equal(sunWith({ jupiter: 190 }) - sunWith({ jupiter: 10 }), 60);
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
const item = (id: string, chart: ReturnType<typeof yogaChart>, asc = 0) =>
  evaluateClassicalYogas(asc, chart).find((yoga) => yoga.id === id)!;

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

test('逆转王侯格列齐三型，凶宫主守原宫不触发', () => {
  const hit = item('viparita_raja', yogaChart({ mercury: 7, mars: 11, jupiter: 5 }));
  assert.equal(hit.type, '转化');
  assert.deepEqual(hit.triggers.map(({ rule, lordships, houses }) => [rule, lordships, houses]), [
    ['harsha', [6], [8]], ['sarala', [8], [12]], ['vimala', [12], [6]],
  ]);
  assert.equal(item('viparita_raja', yogaChart({ mercury: 5, mars: 7, jupiter: 11 })).present, false);
});

test('月亮四正的火木土金水五曜均可解除孤月格', () => {
  const signs = { sun: 4, moon: 1, mars: 6, mercury: 6, jupiter: 6, venus: 6, saturn: 6, rahu: 7, ketu: 1 };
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
  assert.match(result.prompt.text, /Shadbala/);
  assert.match(result.prompt.text, /Vargottama：上升狮子座、月亮天蝎座（同座仍落陷）/);
});
