import assert from 'node:assert/strict';
import test from 'node:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { generateOpenApiDocument } from '../scripts/generate-openapi';
import { getPromptCatalog } from '../src/catalog';
import { calculate, reprompt } from '../src/core';
import { astrolabeIndependentInput } from '../src/schema';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../src/systems/astrolabe-period';
import type { AstrolabeFlow, Natal } from '../src/systems/astrolabe-flow';
import { findPrenatalSyzygy } from '../src/systems/astrology/advanced';
import {
  CLASSICAL_PLANETS, calculateAlmutenFiguris, calculateClassicalReceptions, classicalRulersAt, scoreClassicalDignity,
} from '../src/systems/astrology/dignities';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { normalizeDegrees, shortestArcDegrees } from '../src/systems/astronomy/circle-math';
import { findOuterPlanetWindows, OUTER_END_MS, OUTER_START_MS, OUTER_STEP_MS } from '../src/systems/astronomy/outer-planet-index';
import { analyzeBodyGraphFromActivations, longitudeToGateSubstructure, type BodyGraphAnalysisInput } from '../src/systems/human-design';
import { calculateCircuitryBalance } from '../src/systems/human-design/circuitry';
import { CHANNELS, RAVE_MANDALA_START_DEG } from '../src/systems/human-design/constants';
import { OUTER_EPHEMERIS_TABLE as compatibilityTable } from '../src/systems/human-design/outer-ephemeris-table';
import worker from '../src/worker';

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
    const { classicalDignities, ...oldData } = chart.data;
    const follow = await reprompt({ method: 'astrolabe', result: { ...chart, data: oldData }, question });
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
  assert.equal(catalog.techniques.length, 8);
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

test('回路权重以已定义通道计数，旧盘与现盘追问回到相同提示词', async () => {
  const channels = CHANNELS.filter(({ id }) => ['20-34', '24-61', '25-51', '37-40', '6-59', '17-62', '13-33'].includes(id));
  const mix = calculateCircuitryBalance(channels);
  assert.equal(mix.totalDefinedChannels, 7);
  assert.deepEqual(Object.values(mix.groups), [{ count: 3, ratio: 3 / 7 }, { count: 2, ratio: 2 / 7 }, { count: 2, ratio: 2 / 7 }]);
  assert.deepEqual(Object.values(mix.subcircuits), Array.from({ length: 7 }, () => ({ count: 1, ratio: 1 / 7 })));
  const empty = calculateCircuitryBalance([]);
  assert.equal(empty.totalDefinedChannels, 0);
  assert.ok(Object.values(empty.subcircuits).every(({ count, ratio }) => count === 0 && ratio === 0));

  const result = await calculate('human-design', { birth, question, currentTime });
  const { circuitryBalance, variables, ...oldData } = result.data;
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
  assert.match(result.prompt.text, /Color [1-6]，Tone [1-6]/);
  const legacy = { ...result, data: { ...oldData, variables } };
  for (const saved of [legacy, result]) {
    const follow = await reprompt({ method: 'human-design', result: JSON.parse(JSON.stringify(saved)), question });
    assert.equal(follow.prompt.text, result.prompt.text);
  }
  await assert.rejects(() => reprompt({
    method: 'human-design', result: { ...result, data: { ...result.data, circuitryBalance: empty } }, question,
  }), /不一致/);
});
