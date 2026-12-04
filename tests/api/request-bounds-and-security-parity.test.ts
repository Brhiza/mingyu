import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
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
import {
  ACTIVE_CASE_ID_STORAGE_KEY, createDefaultPersonalCase, PERSONAL_CASES_STORAGE_KEY,
} from '../../src/web/workspace/history-codec';
import { runAgentTurn } from '../../src/web/web-agent';
import { GLOBAL_RULES_STORAGE_KEY } from '../../src/web/web-settings';
import worker from '../../src/worker';
import { checkRemoteJsonPrefix, checkRemoteRequestStructure } from '../../src/core/worker-budget';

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
  assert.match(http.issues![0].path, /…$/);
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

function setGlobal(t: TestContext, key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
}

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
        const bindings = specifier === 'react' ? 'useState, useRef'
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
