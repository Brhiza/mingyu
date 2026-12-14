import { setGlobal } from '../fixtures/browser';
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { riseSet } from 'caelus';
import { calculate } from '../../src/core';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { solarDayNightArc, solarPlanetaryHour } from '../../src/systems/astrology/planetary-hour';
import { findOuterPlanetWindows, OUTER_EPHEMERIS_TABLE, OUTER_START_MS, OUTER_END_MS } from '../../src/systems/astronomy/outer-planet-index';
import { buildEvidenceCard, extractVedicDepth } from '../../src/systems/hecan/evidence';
import { longitudeToGateSubstructure } from '../../src/systems/human-design';
import { RAVE_MANDALA_ORDER } from '../../src/systems/human-design/constants';
import { findExactLongitudePasses, type ReturnBody } from '../../src/systems/human-design/cycles';
import { GRAHA_DIGNITY_RULES, RASHIS, YOGAKARAKA_BY_LAGNA, isMoolatrikona, type GrahaKey } from '../../src/systems/vedic/constants';
import { evaluateClassicalYogas, type YogaPlacement } from '../../src/systems/vedic/yogas';
import { registerHooks } from 'node:module';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { Children, isValidElement, type ReactNode } from 'react';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { formatDomainErrorBody } from '../../src/core/domain-error';
import { createServer } from '../../src/mcp';
import { inputSchemas, methodIds } from '../../src/schemas/index';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { ACTIVE_CASE_ID_STORAGE_KEY, createDefaultPersonalCase, PERSONAL_CASES_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { runAgentTurn } from '../../src/web/web-agent';
import { GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../../src/web/web-settings';
import worker from '../../src/worker';
import { checkRemoteJsonPrefix, checkRemoteRequestStructure } from '../../src/core/worker-budget';

describe("request validation and transport", () => {
  const birth = { year: 1990, month: 7, day: 5, hour: 9, minute: 30, latitude: 39.9042, longitude: 116.4074, timezone: 8 };
  const question = '核对排盘';
  const referenceTime = '2026-06-15T12:00:00Z';
  const dayMs = 86_400_000;
  const jd = (ms: number) => ms / dayMs + 2_440_587.5;
  const atUtc = (iso: string, latitude = 0) => {
    const date = new Date(iso);
    return {
      year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
      hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds(),
      latitude, longitude: 0, timezone: 0,
    };
  };

  test('印占查找表深冻结，全吉主星数组按盘复制', async () => {
    assert.ok(Object.isFrozen(YOGAKARAKA_BY_LAGNA));
    assert.ok(Object.values(YOGAKARAKA_BY_LAGNA).every(Object.isFrozen));
    assert.ok(Object.isFrozen(RASHIS[0]));
    assert.ok(Object.isFrozen(GRAHA_DIGNITY_RULES.saturn.ownSigns));
    assert.ok(Object.isFrozen(GRAHA_DIGNITY_RULES.saturn.moolatrikona));
    const request = { birth, question, referenceTime };
    const first = await calculate('vedic', request);
    const planets = first.data.yogakarakas.planets;
    assert.deepEqual(planets, ['mars']);
    planets.splice(0, 1, 'rahu');
    const second = await calculate('vedic', request);
    assert.deepEqual(second.data.yogakarakas.planets, ['mars']);
    assert.deepEqual(YOGAKARAKA_BY_LAGNA[first.data.lagna.signIndex], ['mars']);
  });

  test('三分力用实际昼夜弧，极昼有版本化回退，朔望近交点有独立证据', async () => {
    const read = (iso: string, latitude = 0) =>
      calculate('vedic', { birth: atUtc(iso, latitude), question, referenceTime });
    const time = '2024-06-21T09:00:00Z';
    const local = await read(time, 65);
    const natalJd = jd(Date.parse(time));
    const arc = solarDayNightArc(embeddedEphemeris, natalJd, 65, 0)!;
    assert.equal(arc.isDay, true);
    assert.ok(arc.end - arc.start > 0.75);
    // BPHS 27.12: the middle third of daylight belongs to the Sun.
    assert.equal(local.data.shadbala.tribhaga.lord, 'sun');
    assert.equal(local.data.shadbala.tribhaga.basis, 'apparent-sunrise-sunset-arc');
    const polar = await read(time, 80);
    assert.equal(polar.data.shadbala.tribhaga.basis, 'fixed-apparent-solar-06-18-fallback');
    assert.match(polar.data.shadbala.coverage.join(' '), /未判定.*近似/);
    assert.ok(polar.data.shadbala.shadbalaVersion);
    assert.match(polar.prompt.text, /七曜六力/);
    assert.match(extractVedicDepth(polar.data).shadbala, /未判定.*固定昼夜近似/);
    const eclipse = (await read('2024-04-08T18:18:00Z')).data.shadbala;
    assert.equal(eclipse.phase.eclipse?.kind, 'solar');
    assert.equal(eclipse.phase.eclipseBasis, 'global-ephemeris-contacts');
    const nearby = (await read('2024-04-08T20:55:00Z')).data.shadbala;
    assert.equal(nearby.phase.eclipse, null);
    assert.equal(nearby.phase.nodeProximity?.kind, 'solar');
    const score = (key: 'sun' | 'moon') => eclipse.ranking.find((entry) => entry.key === key)!;
    assert.equal(score('sun').components.chesta, score('sun').details.kala.ayana);
    assert.equal(score('moon').components.chesta, score('moon').details.kala.paksha);
    assert.equal(isMoolatrikona('sun', 4, 0), true);
    assert.equal(isMoolatrikona('sun', 4, 20 - 1e-8), true);
    assert.equal(isMoolatrikona('sun', 4, 20), false);
    assert.equal(isMoolatrikona('mercury', 5, 16), true);
    assert.equal(isMoolatrikona('mercury', 5, 20), false);
  });

  test('月亮孤立格破格、双落陷和受灼解救星均不会计作成格', () => {
    const defaults = { sun: 4, moon: 2, mars: 0, mercury: 11, jupiter: 1, venus: 4, saturn: 10, rahu: 3, ketu: 9 };
    const chart = (changes: Partial<Record<GrahaKey, Partial<YogaPlacement>>> = {}) =>
      Object.fromEntries(Object.entries(defaults).map(([key, signIndex]) => [key, {
        lon: signIndex * 30 + 12, signIndex, d9SignIndex: 1, isCombust: false, ...changes[key as GrahaKey],
      }])) as Record<GrahaKey, YogaPlacement>;
    const phase = { waxing: false, mercuryBenefic: true };
    const rescue = (input: ReturnType<typeof chart>) =>
      evaluateClassicalYogas(0, input, { ...phase, waxing: (input.moon.lon - input.sun.lon + 360) % 360 < 180 })
        .find(({ id }) => id === 'neechabhanga_raja')!;
    const cancelled = evaluateClassicalYogas(2, chart({
      jupiter: { signIndex: 7 }, rahu: { signIndex: 8 }, ketu: { signIndex: 2 },
    }), phase).find(({ id }) => id === 'kemadruma')!;
    assert.equal(cancelled.present, false);
    assert.equal(cancelled.cancelled, true);
    assert.equal(cancelled.status, 'suppressed');
    const oldCancelled = { ...cancelled, present: true, cancelled: undefined };
    const card = buildEvidenceCard('vedic', {
      systemId: 'vedic', payload: {}, result: { data: { yogas: { verifiedList: [oldCancelled] } } },
    });
    assert.doesNotMatch(card, /月亮孤立格/);
    const repeated = rescue(chart({ mercury: { d9SignIndex: 11 } }));
    assert.equal(repeated.present, false);
    assert.equal(repeated.counterevidence[0].code, 'vargottama_debilitation');
    const burned = rescue(chart({ sun: { lon: 13, signIndex: 0 }, jupiter: { lon: 12, signIndex: 0, isCombust: true } }));
    assert.equal(burned.present, false);
    assert.equal(burned.status, 'weakened');
    assert.ok(burned.counterevidence.some(({ text }) => text.includes('深度日灼')));
    assert.equal(rescue(chart({ jupiter: { lon: 12, signIndex: 0 } })).present, true);
  });

  test('晨昏窄窗分别采用太阳中心和视太阳上缘，高纬保持昼夜盘与缺弧状态', async () => {
    const equinox = jd(Date.parse('2026-03-20T00:00:00Z'));
    const toIso = (time: number) => new Date(Math.round((time - 2_440_587.5) * dayMs)).toISOString();
    const dawn = riseSet(embeddedEphemeris, 'sun', equinox, 0, 0, 'rise')! + 1 / 1440;
    const dusk = riseSet(embeddedEphemeris, 'sun', equinox, 0, 0, 'set')! - 1 / 1440;
    for (const time of [dawn, dusk]) {
      const { data, summary } = await calculate('astrolabe', { birth: atUtc(toIso(time)), question });
      assert.deepEqual(JSON.parse(JSON.stringify(summary)).dayNightBasis, {
        natal: 'geometric-sun-center', planetaryHour: 'apparent-sun-upper-limb',
      });
      assert.equal(data.basis.dayChart, false);
      assert.equal(data.basis.dayNightBasis, 'geometric-sun-center');
      assert.equal(solarPlanetaryHour(embeddedEphemeris, time, 0, 0)?.kind, 'day');
      assert.equal(data.classicalDignities.almutenFiguris.planetaryRulers?.dayNightBasis, 'apparent-sun-upper-limb');
      assert.equal(data.classicalDignities.scoring.weights.peregrine, -5);
    }
    for (const [iso, day] of [['2026-06-21T12:00:00Z', true], ['2026-12-21T12:00:00Z', false]] as const) {
      const { data } = await calculate('astrolabe', { birth: atUtc(iso, 80), question });
      assert.equal(data.basis.dayChart, day);
      assert.equal(data.classicalDignities.almutenFiguris.planetaryRulers, null);
    }
  });

  test('精确有理数网格覆盖全部 Tone 边界及其最近左右值', () => {
    const expected = (index: number) => {
      const tone = (index + 64 * 216) % (64 * 216);
      return `${RAVE_MANDALA_ORDER[Math.floor(tone / 216)]}.${Math.floor(tone / 36) % 6 + 1}.${Math.floor(tone / 6) % 6 + 1}.${tone % 6 + 1}`;
    };
    const bits = new DataView(new ArrayBuffer(8));
    const neighbor = (value: number, direction: bigint) => {
      if (value === 0) return Number(direction) * Number.MIN_VALUE;
      bits.setFloat64(0, value);
      bits.setBigUint64(0, bits.getBigUint64(0) + direction);
      return bits.getFloat64(0);
    };
    for (let i = 0; i < 64 * 216; i++) {
      const angle = ((302 * 192 + i * 5) % (360 * 192)) / 192;
      for (const [longitude, toneIndex] of [[angle, i], [neighbor(angle, -1n), i - 1], [neighbor(angle, 1n), i]]) {
        const { gate, line, color, tone } = longitudeToGateSubstructure(longitude);
        assert.equal(`${gate}.${line}.${color}.${tone}`, expected(toneIndex), `边界 ${i}，黄经 ${longitude}`);
      }
      assert.equal(longitudeToGateSubstructure(angle).base, 1);
    }
  });

  const realLongitude = (body: ReturnBody, time: number) => embeddedEphemeris.longitude(body, jd(time));

  test('土星停驻的数秒双穿越在索引和逐段扫描中均保留', () => {
    const station = Date.parse('2024-06-29T19:06:38.834Z');
    const target = realLongitude('saturn', station) - 1.2e-11;
    const from = station - 20_000, to = station + 20_000;
    assert.ok(realLongitude('saturn', from) < target && realLongitude('saturn', to) < target);
    assert.ok(realLongitude('saturn', station) > target);
    for (const indexed of [false, true]) {
      const { passes } = findExactLongitudePasses('saturn', target, from, to, realLongitude, 1, indexed);
      assert.deepEqual(passes.map(({ direction }) => direction), ['direct', 'retrograde']);
      assert.ok(passes[0].exactTimeMs < station && passes[1].exactTimeMs > station);
      assert.ok(passes.every(({ longitude }) => Math.abs(longitude - target) < 1e-12));
    }
  });

  test('没有包络依据的索引格交给逐段扫描，首尾索引格有审计覆盖', () => {
    for (const time of [OUTER_START_MS, OUTER_END_MS]) {
      const windows = findOuterPlanetWindows('saturn', time, time, realLongitude('saturn', time));
      assert.equal(windows.length, 1);
      assert.equal(windows[0].scanRequired, undefined);
    }
    // Simulate a generated cell whose envelope byte is explicitly unverified.
    const packed = OUTER_EPHEMERIS_TABLE.chiron as { envelopes?: string };
    const savedEnvelope = packed.envelopes;
    packed.envelopes = 'AA==';
    try {
      const from = Date.UTC(2024, 0, 1), to = from + 3 * dayMs;
      const target = realLongitude('chiron', from + dayMs);
      const windows = findOuterPlanetWindows('chiron', from, to, target);
      assert.ok(windows.length > 0 && windows.every(({ scanRequired }) => scanRequired === true));
      assert.deepEqual(findExactLongitudePasses('chiron', target, from, to, realLongitude, 1, true),
        findExactLongitudePasses('chiron', target, from, to, realLongitude));
    } finally {
      if (savedEnvelope === undefined) delete packed.envelopes;
      else packed.envelopes = savedEnvelope;
    }
  });
});

describe("request bounds and security parity", () => {
  const origin = 'https://worker.example';
  const question = '请说明重点';
  const currentTime = '2026-06-15T04:00:00Z';
  const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };

  function post(path: string, body: unknown, settings: Parameters<typeof worker.fetch>[1] = env, headers = {}) {
    return worker.fetch(new Request(origin + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    }), settings);
  }

  function rpc(name: string, args: object) {
    return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } };
  }

  function unknownFields(count: number) {
    return Object.fromEntries(Array.from({ length: count }, (_, i) => [`unknown_${i}`, i]));
  }

  test('Zod errors cap both HTTP issue arrays and report each unknown field once per issue', async () => {
    const input = { question, ...unknownFields(5_000) };
    const result = inputSchemas.tarot.safeParse(input);
    assert.equal(result.success, false);
    if (result.success) assert.fail('expected unknown field validation');
    const direct = formatDomainErrorBody(result.error, { legacy: 'http' });
    const longKey = 'x'.repeat(8_192);
    const response = await post('/api/calculate', { method: 'tarot', input: { [longKey]: true, ...unknownFields(100), question } });
    assert.equal(response.status, 400);
    const http = await response.json() as typeof direct;
    for (const body of [direct, http]) {
      assert.equal(body.code, 'INPUT_VALIDATION_ERROR');
      assert.equal(body.issues?.length, 25);
      assert.equal(body.error, body.message);
      assert.ok(body.message.length <= 1_024);
      assert.ok(Buffer.byteLength(JSON.stringify(body)) < 10_000);
    }
    assert.equal(direct.issues?.[0].path, 'unknown_0');
    assert.match(direct.issues![0].message, /unknown_0/);
    assert.doesNotMatch(direct.issues![0].message, /unknown_1/);
    assert.ok(http.issues![0].path.length <= 256);
    assert.match(http.issues![0].path, /^x+…$/);
    assert.ok(http.issues!.every((issue: { code?: string; path: string }) => issue.code === 'unrecognized_keys' && issue.path.length <= 256));
    assert.deepEqual(http.issues!.slice(1).map((issue: { path: string }) => issue.path), Array.from({ length: 24 }, (_, i) => `unknown_${i}`));
  });

  test('Worker and both remote MCP modes reject oversized JSON before method validation', async (t) => {
    const parse = t.mock.method(inputSchemas.tarot, 'parse');
    const manualCards = Array.from({ length: 50_000 }, () => 0);
    let nested: unknown = true;
    for (let depth = 0; depth < 20; depth++) nested = { nested };
    for (const input of [
      { question, ...unknownFields(5_000) },
      { question, tarot: { manualCards } },
      { question, nested },
      { question, nested: Array.from({ length: 12 }, () => Array(200).fill(0)) },
    ]) {
      for (const [path, request] of [
        ['/api/calculate', { method: 'tarot', input }],
        ['/mcp', rpc('tarot', input)],
        ['/mcp?mode=router', rpc('calculate', { method: 'tarot', input })],
      ] as const) {
        const response = await post(path, request);
        assert.equal(response.status, 400, path);
        const body = await response.json();
        const error = path.startsWith('/mcp') ? body.error.data : body;
        assert.equal(error.code, 'INPUT_VALIDATION_ERROR', path);
        assert.match(error.message, /超过远端校验限制/);
      }
    }
    assert.equal(parse.mock.callCount(), 0);
    const oversizedResult = await post('/api/prompt', { method: 'tarot', question, result: { data: { manualCards } } });
    assert.equal(oversizedResult.status, 400);
    assert.match((await oversizedResult.json()).message, /超过远端校验限制/);

    const server = createServer(['tarot'], undefined, { remote: true });
    const client = new Client({ name: 'remote-structure-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    t.after(async () => { await client.close(); await server.close(); });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const response = await client.callTool({ name: 'tarot', arguments: { tarot: { manualCards } } });
    assert.equal(response.isError, true);
    assert.equal(response.structuredContent?.code, 'INPUT_VALIDATION_ERROR');
    assert.equal(parse.mock.callCount(), 0);
  });

  test('request limits admit all 48 method examples and maximum documented input arrays', () => {
    for (const method of methodIds) {
      const input = methodExamples[method];
      checkRemoteRequestStructure({ method, input });
      checkRemoteRequestStructure(rpc('calculate', { method, input }));
    }
    const almanac = {
      question, topic: 'marriage', startDate: '2026-01-01', endDate: '2026-06-29',
      prompt: { dates: Array.from({ length: 180 }, (_, i) => new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)) },
      participants: Array.from({ length: 30 }, (_, i) => ({
        name: `参与人 ${i + 1} ${'"\\{:"}'.repeat(12)}`, gender: 'male',
        birth: {
          year: 1990, month: 5, day: 15, timezone: 8, calendar: 'solar', leapMonth: false,
          clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timeStandard: 'true-solar', longitude: 116.4,
        },
      })),
    };
    const tarot = { question, tarot: { manualCards: Array.from({ length: 78 }, (_, i) => ({ id: i + 1, reversed: false })) } };
    for (const [method, input] of [['almanac', almanac], ['tarot', tarot]] as const) {
      assert.equal(inputSchemas[method].safeParse(input).success, true);
      checkRemoteJsonPrefix(JSON.stringify({ method, input }));
      checkRemoteRequestStructure({ method, input });
      checkRemoteRequestStructure(rpc('calculate', { method, input }));
    }
  });

  test('full Minglu and Qimen snapshots still support HTTP and remote MCP follow-ups', async () => {
    const minglu = {
      question, currentTime, gender: 'male', referenceTime: currentTime,
      birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
      location: { latitude: 39.9, longitude: 116.4 }, include: { all: true }, prompt: { detailMode: 'full' },
    };
    for (const [method, input] of [['minglu', minglu], ['qimen', { question, currentTime }]] as const) {
      const calculated = await post('/api/calculate', { method, input });
      const result = await calculated.json();
      assert.equal(calculated.status, 200, result.message);
      if (method === 'minglu') {
        assert.equal(result.data.sections.length, 10);
        assert.ok(Buffer.byteLength(JSON.stringify(result)) > 512 * 1_024);
      }
      const followup = { method, result, question: '复用完整盘面', currentTime };
      const response = await post('/api/prompt', followup);
      const body = await response.json();
      assert.equal(response.status, 200, body.message);
      assert.match(body.prompt.text, /复用完整盘面/);
      const remote = await post('/mcp?mode=router', rpc('reprompt', followup));
      const remoteBody = (await remote.json()).result;
      assert.equal(remote.status, 200);
      assert.equal(remoteBody.isError, undefined, remoteBody.structuredContent?.message);
      assert.equal(remoteBody.structuredContent.prompt.text, body.prompt.text);
    }
  });

  test('built-in AI normalizes origins and cancels a stalled upstream after a split DONE event', async (t) => {
    const encoder = new TextEncoder();
    const prefix = ': data: [DONE]\r\n\r\ndata: [DONE]\ndata: more\n\ndata: {"content":"你"}\n\n';
    const chunks = [prefix + 'da', 'ta: [DO', 'NE]\r', '\n\r\ndata: ignored\n\n'];
    let cancelled = 0;
    const request = t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
      start(controller) { for (const chunk of chunks) controller.enqueue(encoder.encode(chunk)); },
      cancel() { cancelled++; },
    }), { headers: { 'content-type': 'text/event-stream' } }));
    const ai = {
      ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'mock',
      AI_TRUSTED_ORIGINS: ' HTTPS://WORKER.EXAMPLE:443/ , HtTpS://*.TRUSTED.EXAMPLE/ ',
    };
    const messages = { messages: [{ role: 'user', content: question }] };
    for (const source of [origin, 'https://deep.sub.trusted.example']) {
      const response = await post('/api/ai/chat', messages, ai, { origin: source });
      assert.equal(response.status, 200);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('downstream stayed open after DONE')), 500);
      });
      const output = await Promise.race([response.text(), deadline]).finally(() => clearTimeout(timer));
      assert.equal(output, prefix + 'data: [DONE]\r\n\r\n');
    }
    for (const source of ['null', 'https://trusted.example', 'https://sub.trusted.example.evil.test', 'http://sub.trusted.example']) {
      assert.equal((await post('/api/ai/chat', messages, ai, { origin: source })).status, 403);
    }
    assert.equal((await post('/api/ai/chat', messages, { ...ai, AI_TRUSTED_ORIGINS: '*' }, { origin: 'null' })).status, 403);
    assert.equal(request.mock.callCount(), 2);
    assert.equal(cancelled, 2);
  });

  const agentConfig = { baseUrl: 'https://model.example/v1', model: 'test' };
  function completion(delta: object, finishReason: string) {
    return new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\ndata: [DONE]\n\n`,
      { headers: { 'content-type': 'text/event-stream' } });
  }

  function calls(...tools: [string, object][]) {
    return completion({ tool_calls: tools.map(([name, args], index) => ({
      id: `call${index}`, index, type: 'function', function: { name, arguments: JSON.stringify(args) },
    })) }, 'tool_calls');
  }

  test('Agent reads only explicitly attached profiles and rejects unauthorized primary and partner IDs', async (t) => {
    const primary = createDefaultPersonalCase({ id: 'primary', name: '附加本人', birthHour: '12', birthMinute: '30' });
    const partner = createDefaultPersonalCase({ id: 'partner', name: '附加伴侣', gender: 'female', birthHour: '12', birthMinute: '30' });
    const secret = createDefaultPersonalCase({ id: 'other', name: '私密档案姓名', year: '1973', latitude: 37.918273, longitude: 102.736451 });
    const storage = new Map([
      [PERSONAL_CASES_STORAGE_KEY, JSON.stringify([primary, partner, secret])],
      [ACTIVE_CASE_ID_STORAGE_KEY, secret.id],
    ]);
    setGlobal(t, 'localStorage', { getItem: (key: string) => storage.get(key) ?? null });
    const run = (attachedCase: typeof primary | null, attachedPartnerCase?: typeof partner) => runAgentTurn({
      config: agentConfig, userText: question, priorApiHistory: [], attachedCase, attachedPartnerCase,
      callbacks: { onAssistantUpdate() {} },
    });

    let round = 0;
    let scenario = 0;
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      const request = JSON.parse(String(init.body));
      assert.doesNotMatch(String(init.body), /私密档案姓名|1973|37\.918273|102\.736451/);
      if (++round % 2 === 1) {
        if (scenario === 2) return calls(['list_personal_cases', { method: 'bazi' }],
          ['calculate', { method: 'bazi-synastry', input: { caseId: primary.id, partnerCaseId: partner.id, currentTime } }]);
        return calls(['list_personal_cases', { method: 'astrolabe' }],
          ['calculate', { method: 'bazi', input: { caseId: secret.id } }],
          ['calculate', { method: 'bazi-synastry', input: { caseId: primary.id, partnerCaseId: secret.id } }]);
      }
      const outputs = request.messages.filter((message: { role: string }) => message.role === 'tool')
        .map((message: { content: string }) => JSON.parse(message.content));
      if (scenario === 0) {
        assert.match(outputs[0].error, /请先附加/);
      } else {
        assert.deepEqual(outputs[0].cases.map(({ id }: { id: string }) => id), scenario === 1 ? ['primary'] : ['primary', 'partner']);
        assert.equal(outputs[0].activeCaseId, primary.id);
      }
      if (scenario < 2) {
        assert.match(outputs[1].error, /本轮已附加/);
        assert.match(outputs[2].error, /本轮已附加/);
      } else {
        assert.equal(outputs[1].method, 'bazi-synastry');
      }
      return completion({ content: '完成' }, 'stop');
    });
    for (const [index, attached] of [null, primary, primary].entries()) {
      scenario = index;
      const result = await run(attached, index === 2 ? partner : undefined);
      assert.equal(result.finalContent, '完成');
      assert.deepEqual(result.toolTraces.map(({ status }) => status),
        [['error', 'error', 'error'], ['success', 'error', 'error'], ['success', 'success']][index]);
    }
  });

  const pillars = { year: '甲辰', month: '丙寅', day: '戊戌', hour: '庚申' };
  const ziRules = { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' };

  test('Agent sends global Zi-hour rules to Bazi reverse and honors explicit overrides', async (t) => {
    setGlobal(t, 'localStorage', { getItem: () => JSON.stringify({ bazi: { ...ziRules, earthRule: 'independent' } }) });
    let step = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      if (step++ > 0) return completion({ content: '完成' }, 'stop');
      const input = { pillars, startYear: 2024, endYear: 2024, currentTime };
      return calls(['calculate', { method: 'bazi-reverse', input }],
        ['calculate', { method: 'bazi-reverse', input: { ...input, rules: { nightZiStemMode: 'next-day' } } }]);
    });
    const result = await runAgentTurn({
      config: agentConfig, userText: question, priorApiHistory: [], attachedCase: null, callbacks: { onAssistantUpdate() {} },
    });
    const expected = [ziRules, { ...ziRules, nightZiStemMode: 'next-day' }];
    assert.equal(result.toolTraces.length, 2);
    for (const [index, trace] of result.toolTraces.entries()) {
      assert.equal(trace.status, 'success', trace.errorMessage);
      assert.deepEqual(trace.payload?.rules, expected[index]);
    }
  });

  test('BaziReversePanel sends configured rules and offers the next-day late Zi pillar', async (t) => {
    let bazi = ziRules;
    setGlobal(t, 'localStorage', { getItem: (key: string) => key === GLOBAL_RULES_STORAGE_KEY ? JSON.stringify({ bazi }) : null });
    const slots: unknown[] = [];
    let slot = 0;
    const submitted: { method: string; payload: unknown }[] = [];
    setGlobal(t, 'r4PanelTest', {
      useGlobalRules: loadGlobalRules,
      useEffect(effect: () => void, deps: unknown[]) {
        const i = slot++;
        const previous = slots[i] as unknown[] | undefined;
        slots[i] = deps;
        if (!previous || deps.some((value, j) => value !== previous[j])) effect();
      },
      useState(initial: unknown) {
        const index = slot++;
        if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
        return [slots[index], (value: unknown) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
      },
      useRef(current: unknown) {
        const index = slot++;
        return slots[index] ??= { current };
      },
      async runCalculateInBackground(method: string, payload: unknown) {
        submitted.push({ method, payload });
        return { data: { candidateCount: 0, candidates: [] } };
      },
    });
    const loader = registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL?.endsWith('/BaziReversePanel.tsx')) {
          const bindings = specifier === 'react' ? 'useState, useRef, useEffect'
            : specifier.endsWith('/PageSchoolSettingsButton') ? 'useGlobalRules'
            : specifier.endsWith('/calc-runner') ? 'runCalculateInBackground' : '';
          if (bindings) return { url: 'data:text/javascript,' + encodeURIComponent(
            `export const { ${bindings} } = globalThis.r4PanelTest;`), shortCircuit: true };
        }
        return next(specifier, context);
      },
      load(url, context, next) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
      },
    });
    t.after(() => loader.deregister());
    const { BaziReversePanel } = await import('../../src/app/components/person/BaziReversePanel');
    const source = { pillars, intervalStart: '2024-02-10 15:00:00', intervalEnd: '2024-02-10 17:00:00' };
    function render() {
      slot = 0;
      return BaziReversePanel({ source, onSelect() {} });
    }
    type Button = { children?: ReactNode; 'data-testid'?: string; onClick?: () => void };
    function buttons(tree: ReactNode): Button[] {
      return Children.toArray(tree).flatMap((node) => {
        if (!isValidElement<Button>(node)) return [];
        return typeof node.props.onClick === 'function' ? [node.props] : buttons(node.props.children);
      });
    }
    buttons(render()).find(({ children }) => children === '查找时段')!.onClick!();
    assert.deepEqual(submitted[0], {
      method: 'bazi-reverse', payload: { pillars, startYear: 1912, endYear: 2099, rules: ziRules },
    });
    await Promise.resolve();
    buttons(render()).find((button) => button['data-testid'] === 'bazi-reverse-hour-stem')!.onClick!();
    // 戊日的早子为壬子，次日己干所起的晚子为甲子。
    buttons(render()).find((button) => button['data-testid'] === 'bazi-reverse-stem-甲')!.onClick!();
    assert.equal(buttons(render()).some((button) => button['data-testid'] === 'bazi-reverse-branch-子'), false);
    bazi = { ...ziRules, nightZiStemMode: 'next-day' };
    assert.equal(buttons(render()).some((button) => button['data-testid'] === 'bazi-reverse-branch-子'), true);
    buttons(render()).find((button) => button['data-testid'] === 'bazi-reverse-branch-子')!.onClick!();
    buttons(render()).find(({ children }) => children === '查找时段')!.onClick!();
    assert.deepEqual(submitted[1], {
      method: 'bazi-reverse', payload: { pillars: { ...pillars, hour: '甲子' }, startYear: 1912, endYear: 2099, rules: bazi },
    });
  });

  test('OpenAPI and Zod agree on Zhouyi, calendar and Tarot conditional inputs', () => {
    const openapi = generateOpenApiDocument(origin);
    const validate = new AjvJsonSchemaValidator().getValidator({
      $ref: '#/components/schemas/CalculateRequest', components: openapi.components,
    });
    const clock = { year: 2026, month: 6, day: 15, hour: 12, minute: 30 };
    const examples = [
      ['zhouyi', { query: { kind: 'hexagram', id: 1 } }, true],
      ['zhouyi', { query: { kind: 'hexagram', name: '乾' } }, true],
      ['zhouyi', { query: { kind: 'hexagram', name: '乾', id: 1 } }, false],
      ['zhouyi', { query: { kind: 'hexagram' } }, false],
      ['calendar', { calendar: { kind: 'solar-term', year: 2200 } }, false],
      ['calendar', { calendar: { kind: 'solar-term', year: 2200, index: 0 } }, true],
      ['calendar', { calendar: { kind: 'time-scales', time: clock } }, false],
      ['calendar', { calendar: { kind: 'time-scales', time: { ...clock, timezone: 0 } } }, true],
      ['calendar', { calendar: { kind: 'solar-illumination', time: clock, latitude: 0, longitude: 0 } }, false],
      ['calendar', { calendar: { kind: 'solar-illumination', time: { ...clock, timeZoneId: 'Asia/Shanghai' }, latitude: 0, longitude: 0 } }, true],
      ['tarot', { tarot: { selectionMode: 'manual' } }, false],
      ['tarot', { tarot: { selectionMode: 'manual', manualCards: [{ id: 1, reversed: false }] } }, true],
    ] as const;
    for (const [method, args, valid] of examples) {
      const input = { question, ...args };
      assert.equal(inputSchemas[method].safeParse(input).success, valid, JSON.stringify(input));
      assert.equal(validate({ method, input }).valid, valid, JSON.stringify(input));
    }
  });

  test('offsetless currentTime is rejected consistently by HTTP, MCP Router and the agent normalizer path', async () => {
    const input = { question, currentTime: '2026-06-15 12:00' };
    const normalized = normalizeAgentToolInput('tarot', input);
    assert.equal(normalized.currentTime, input.currentTime);
    assert.equal(inputSchemas.tarot.safeParse(normalized).success, false);
    const response = await post('/api/calculate', { method: 'tarot', input });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).path, 'currentTime');
    const mcp = await post('/mcp?mode=router', rpc('calculate', { method: 'tarot', input }));
    assert.equal(mcp.status, 200);
    assert.equal((await mcp.json()).result.structuredContent.path, 'currentTime');
    const explicit = '2026-06-15T12:00:00.123+08:00';
    assert.equal(normalizeAgentToolInput('tarot', { question, currentTime: explicit }).currentTime, explicit);
  });
});
