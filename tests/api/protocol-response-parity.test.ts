import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, test, describe } from 'node:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { z } from 'zod';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken, unpackRepromptToken, type CompactableCalculationResult } from '../../src/core/compact';
import { DomainError, domainErrorBodySchema, formatDomainErrorBody, toDomainError } from '../../src/core/domain-error';
import { formatInputError } from '../../src/core/input-error';
import { createCalculateRequest, createRepromptRequest, methodIds } from '../../src/schemas/index';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import worker from '../../src/worker';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { streamAgentCompletion, type AiMessage } from '../../src/ai';
import { getLichunYearBoundaries, getSolarTermBoundary } from '../../src/systems/calendar';
import { getYearlyMonthWindows } from '../../src/systems/fortune/timeline';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest';
import { localStaticDataset } from '../../src/systems/static-data-local';
import { runAgentTurn } from '../../src/web/web-agent';
import { fetchBuiltinAiStatus } from '../../src/web/web-ai';
import { REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStandaloneCli } from '../../scripts/build-skill-package.mjs';

let cliDirectory: string | undefined;
after(() => {
  if (cliDirectory) rmSync(cliDirectory, { recursive: true, force: true });
});

function runCli(args: string[], input?: string) {
  if (!cliDirectory) {
    cliDirectory = mkdtempSync(join(tmpdir(), 'mingyu-protocol-cli-'));
    writeFileSync(join(cliDirectory, 'mingyu.mjs'), buildStandaloneCli(fileURLToPath(new URL('../..', import.meta.url))));
  }
  const result = spawnSync(process.execPath, [join(cliDirectory, 'mingyu.mjs'), ...args], {
    input, encoding: 'utf8', env: { ...process.env, ENABLED_METHODS: '' }, timeout: 30_000,
  });
  assert.ifError(result.error);
  return result;
}

describe("protocol response parity", () => {
  const currentTime = '2026-06-15T04:00:00Z';
  const question = '继续分析原盘';
  const query = { question, currentTime };
  const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
  const origin = 'https://mingyu.example';

  function post(path: string, payload: unknown, config: Parameters<typeof worker.fetch>[1] = env) {
    return worker.fetch(new Request(origin + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(payload),
    }), config);
  }

  async function mcp(name: string, args: unknown, mode: 'full' | 'router') {
    const response = await post(`/mcp?mode=${mode}`, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
    });
    assert.equal(response.status, 200);
    const rpc = await response.json();
    assert.equal(rpc.result.isError, true);
    assert.equal(typeof rpc.result.content[0].text, 'string');
    return domainErrorBodySchema.parse(rpc.result.structuredContent);
  }

  function cli(args: string[], payload: unknown) {
    const result = runCli(args, JSON.stringify(payload));
    assert.equal(result.status, 1, result.stdout || result.stderr);
    return domainErrorBodySchema.parse(JSON.parse(result.stderr));
  }

  function sharedFields({ error: _legacyError, ...fields }: z.infer<typeof domainErrorBodySchema>) {
    return fields;
  }

  async function savedTarot() {
    return calculate('tarot', { ...methodExamples.tarot, currentTime });
  }

  test('领域错误保留中文提示、统一错误字段及精确机器路径', () => {
    const parsed = z.object({ birth: z.object({ year: z.number() }) }).safeParse({ birth: { year: 'x' } });
    assert.equal(parsed.success, false);
    if (parsed.success) assert.fail('预期出生年校验失败');
    const domain = toDomainError(parsed.error);
    assert.equal(domain.code, 'INPUT_VALIDATION_ERROR');
    assert.equal(domain.status, 400);
    assert.equal(domain.path, 'birth.year');
    assert.equal(domain.message, '出生资料 / 年：请填写有效的数字。');
    assert.equal(formatInputError(domain), domain.message);
    assert.equal(formatDomainErrorBody(domain).error, domain.message);
    assert.deepEqual(domain.issues, [{ path: 'birth.year', code: 'invalid_type', message: '请填写有效的数字。' }]);
    assert.equal(toDomainError(domain), domain);
    assert.equal(toDomainError(new TypeError('internal context')).code, 'INTERNAL_ERROR');
    const unexpected = toDomainError(new Error('unexpected internal failure'));
    assert.equal(unexpected.code, 'INTERNAL_ERROR');
    assert.equal(unexpected.status, 500);
    assert.doesNotMatch(unexpected.message, /unexpected internal failure/);
    const unexpectedBody = formatDomainErrorBody(new Error('unexpected internal failure'));
    assert.equal(unexpectedBody.status, 500);
    assert.equal(unexpectedBody.code, 'INTERNAL_ERROR');
    assert.equal(toDomainError(new SyntaxError()).code, 'INVALID_JSON');

    const explicitInput = toDomainError(new DomainError('INPUT_VALIDATION_ERROR', '参数无效', { path: 'input' }));
    assert.equal(explicitInput.status, 400);
    assert.equal(explicitInput.code, 'INPUT_VALIDATION_ERROR');
    const unavailable = toDomainError(new DomainError('SERVICE_UNAVAILABLE', '资源未加载'));
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.code, 'SERVICE_UNAVAILABLE');

    assert.throws(() => normalizeAgentToolInput('ziwei-synastry', {
      person1: { birth: { clock: { kind: 'exact', hour: 25 } } },
    }), (error: unknown) => error instanceof DomainError && error.path === 'person1.birth.clock.hour');
  });

  test('Worker、MCP 工具及 CLI 共享计算错误载荷', async () => {
    const input = { ...methodExamples.tarot, question: 42 };
    const request = { method: 'tarot', input };
    const response = await post('/api/calculate', request);
    assert.equal(response.status, 400);
    const http = domainErrorBodySchema.parse(await response.json());
    assert.equal(http.error, http.message);
    assert.equal(http.path, 'question');
    assert.deepEqual(sharedFields(await mcp('calculate', request, 'router')), sharedFields(http));
    assert.deepEqual(sharedFields(await mcp('tarot', input, 'full')), sharedFields(http));
    assert.deepEqual(sharedFields(cli(['calculate', 'tarot'], input)), sharedFields(http));

    const restricted = await post('/api/calculate', request, { ...env, ACCESS_TOKEN: 'private-token' });
    assert.equal(restricted.status, 401);
    assert.equal(restricted.headers.get('www-authenticate'), 'Bearer');
    assert.equal(domainErrorBodySchema.parse(await restricted.json()).code, 'UNAUTHORIZED');
  });

  test('完整原盘和紧凑令牌的结构及防篡改错误在三端一致', async () => {
    const result = await savedTarot();
    const request = { method: 'tarot', result, ...query };
    const token = await packRepromptToken(result);
    const badTime = { ...result, data: { ...result.data, timestamp: Date.parse('2026-06-16T04:00:00Z') } };
    const cases = [
      [{ ...request, method: 'lenormand' }, 'REPROMPT_METHOD_MISMATCH', 'result.method'],
      [{ ...query, method: 'lenormand', repromptToken: token }, 'REPROMPT_METHOD_MISMATCH', 'method'],
      [{ ...query, repromptToken: 'mingyu:v2:d1:invalid_base64' }, 'REPROMPT_TOKEN_INVALID', 'repromptToken'],
      [{ ...query, repromptToken: '' }, 'REPROMPT_TOKEN_INVALID', 'repromptToken'],
      [{ ...request, result: { ...result, data: { ...result.data, cards: undefined } } }, 'INPUT_VALIDATION_ERROR', 'result.data.cards'],
      [{ ...request, prompt: { schools: ['unknown'] } }, 'INPUT_VALIDATION_ERROR', 'prompt.schools.0'],
      [{ ...request, result: badTime }, 'REPROMPT_SNAPSHOT_TAMPERED', 'result.data.timestamp'],
    ] as const;

    for (const [payload, code, path] of cases) {
      const response = await post('/api/prompt', payload);
      assert.equal(response.status, 400, code);
      const http = domainErrorBodySchema.parse(await response.json());
      assert.equal(http.path, path);
      assert.equal(http.code, code);
      assert.equal(http.issues?.[0]?.path, path);
      assert.deepEqual(sharedFields(await mcp('reprompt', payload, 'full')), sharedFields(http));
      assert.deepEqual(sharedFields(await mcp('reprompt', payload, 'router')), sharedFields(http));
      if (code === 'REPROMPT_SNAPSHOT_TAMPERED' || (code === 'REPROMPT_TOKEN_INVALID' && 'repromptToken' in payload && payload.repromptToken)) {
        assert.deepEqual(sharedFields(cli(['reprompt'], payload)), sharedFields(http));
      }
    }
  });

  test('48 项方法的计算与追问只返回一份提示词，完整结果与紧凑令牌一致', async () => {
    assert.deepEqual(Object.keys(methodExamples), methodIds);
    for (const method of methodIds) {
      const result = await calculate(method, { ...methodExamples[method], currentTime });
      const saved = JSON.parse(JSON.stringify(result));
      assert.deepEqual(Object.keys(saved.prompt), ['text'], method);
      assert.ok(saved.prompt.text.length > 0, method);
      const full = await reprompt({ ...query, method, result: saved });
      const compact = await reprompt({ ...query, repromptToken: await packRepromptToken(saved) });
      assert.equal(full.method, method);
      assert.deepEqual(Object.keys(full.prompt), ['text'], method);
      assert.ok(full.prompt.text.includes(question), method);
      assert.deepEqual(compact, full, method);
    }
  });

  test('CLI stdin method null reaches shared validation even with --method', async () => {
    const method = 'xiaoliuren';
    const input = { question: '测试日程', currentTime };
    const full = await post('/api/calculate', { method, input });
    const compact = await post('/api/calculate', { method, input, responseMode: 'compact' });
    assert.equal(full.status, 200);
    assert.equal(compact.status, 200);
    const result = await full.json();
    const { repromptToken } = await compact.json();
    assert.equal(typeof repromptToken, 'string');
    const cli = (payload: object, ...args: string[]) =>
      runCli(['reprompt', '--stdin', ...args], JSON.stringify(payload));
    const options = { question: '继续追问', currentTime };
    for (const source of [{ result }, { repromptToken }]) {
      const payload = { ...source, ...options, method: null };
      const response = await post('/api/prompt', payload);
      assert.equal(response.status, 400);
      const { code, path } = await response.json();
      assert.deepEqual({ code, path }, { code: 'UNSUPPORTED_METHOD', path: 'method' });
      const mcp = await post('/mcp?mode=router', {
        jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: payload },
      });
      const mcpResult = (await mcp.json()).result;
      assert.equal(mcpResult.isError, true);
      assert.equal(mcpResult.structuredContent.code, code);
      assert.equal(mcpResult.structuredContent.path, path);
      const command = cli(payload, '--method', method);
      assert.equal(command.status, 1, command.stdout);
      assert.equal(command.stdout, '');
      const error = JSON.parse(command.stderr);
      assert.deepEqual({ code: error.code, path: error.path }, { code, path });
    }
    const omitted = cli({ repromptToken, ...options });
    assert.equal(omitted.status, 0, omitted.stderr);
    assert.equal(JSON.parse(omitted.stdout).method, method);
    const conflicting = cli({ result, ...options, method }, '--method', 'tarot');
    assert.equal(conflicting.status, 1);
    assert.equal(JSON.parse(conflicting.stderr).code, 'REPROMPT_METHOD_MISMATCH');
  });

  test('CLI rejects conflicting repeated scalar values and accepts identical repeats', () => {
    const cli = (...args: string[]) => runCli(args);
    const conflicts = [
      { args: ['calculate', '--method', 'tarot', '--method=xiaoliuren'], error: /--method 重复提供且值不一致/ },
      { args: ['reprompt', '--question', 'A', '--question', 'B'], error: /--question 重复提供且值不一致/ },
      { args: ['calculate', 'tarot', '--compact', '--compact=false'], error: /--compact 重复提供且值不一致/ },
      { args: ['calculate', 'tarot', '--lang', 'en', '--output-language=ja'], error: /--lang 与 --output-language 的值不一致/ },
    ];
    for (const { args, error } of conflicts) {
      const result = cli(...args);
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.stdout, '');
      assert.match(JSON.parse(result.stderr).message, error);
    }
    const identical = cli('--method=tarot', 'schema', '--method', 'tarot', '--pretty', '--pretty=true');
    assert.equal(identical.status, 0, identical.stderr);
    assert.deepEqual(Object.keys(JSON.parse(identical.stdout).methods), ['tarot']);
  });

  test('CLI 可接受等价语言别名，并拒绝计算和追问中的冲突', () => {
    const cli = (...args: string[]) => runCli(args);
    const input = (fields: object) => JSON.stringify({ question, currentTime, ...fields });
    assert.throws(() => normalizeAgentToolInput('tarot', { lang: 'zh-CN', language: 'en' }), /语言参数冲突/);
    const bad = cli('calculate', 'tarot', '--lang', 'en', '--input', input({
      ...methodExamples.tarot, outputLanguage: 'en', lang: 'English', language: 'ja',
    }));
    assert.equal(bad.status, 1, bad.stdout);
    assert.match(bad.stderr, /语言参数冲突/);
    const equivalent = cli('calculate', 'tarot', '--lang', 'eng', '--input', input({
      ...methodExamples.tarot, outputLanguage: 'en', lang: 'English', language: 'eng',
    }));
    assert.equal(equivalent.status, 0, equivalent.stderr);
    const result = JSON.parse(equivalent.stdout);
    assert.equal(result.outputLanguage, 'en');
    const followup = cli('reprompt', 'tarot', '--lang', 'ja', '--input', input({ result, outputLanguage: 'Japanese' }));
    assert.equal(followup.status, 0, followup.stderr);
    assert.equal(JSON.parse(followup.stdout).outputLanguage, 'ja');
    const conflict = cli('reprompt', 'tarot', '--lang', 'en', '--input', input({ result, outputLanguage: 'English', lang: 'ja' }));
    assert.equal(conflict.status, 1, conflict.stdout);
    assert.match(conflict.stderr, /语言参数冲突/);
  });

  test('CLI 在读取 JSON 前检查 --output 的参数', () => {
    const bad = runCli(['calculate', 'tarot', '--input', '{bad-json}', '--output']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /--output 缺少参数值/);
    assert.equal(bad.stdout, '');
  });

  test('HTTP、MCP full 和 CLI 的追问 schema 支持令牌，HTTP 严格校验顶层选项', async () => {
    const narrowed = { ...env, ENABLED_METHODS: 'tarot' };
    const request = { method: 'tarot', input: methodExamples.tarot };
    const response = await post('/api/calculate', { ...request, responseMode: 'compact' }, narrowed);
    const compact = await response.json();
    const payload = { repromptToken: compact.repromptToken, question: '继续' };
    const mcp = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: payload } }, narrowed);
    const result = (await mcp.json()).result;
    assert.match(result.structuredContent?.prompt.text, /继续/);
    const schema = await worker.fetch(new Request(origin + '/api/schema'), narrowed).then((res) => res.json());
    const cli = runCli(['schema', 'tarot']);
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(JSON.parse(cli.stdout).reprompt, schema.reprompt);
    assert.ok(schema.reprompt.properties.repromptToken);
    assert.equal((await post('/api/calculate', { ...request, responseMode: 'other' })).status, 400);
    assert.equal((await post('/api/calculate', { ...request, outputLanguage: ' ' })).status, 400);
  });

  test('OpenAPI、发现接口和文档生成器复用同一份协议', async () => {
    const api = generateOpenApiDocument(origin);
    const { CalculateRequest, RepromptRequest, ServiceError } = api.components.schemas;
    assert.deepEqual(CalculateRequest.properties, z.toJSONSchema(createCalculateRequest(methodIds), { io: 'input' }).properties);
    assert.deepEqual(RepromptRequest, z.toJSONSchema(createRepromptRequest(methodIds)));
    assert.deepEqual(ServiceError, z.toJSONSchema(domainErrorBodySchema));
    assert.deepEqual(api.components.schemas.MethodId.enum, methodIds);
    for (const path of ['/api/prompt', '/api/calculate'] as const) {
      for (const status of ['400', '401', '413', '422', '500', '503'] as const) {
        assert.equal(api.paths[path].post.responses[status].content['application/json'].schema.$ref, '#/components/schemas/ServiceError');
      }
    }
    const { $schema: _dialect, ...schema } = RepromptRequest;
    const validate = new AjvJsonSchemaValidator().getValidator(schema);
    const result = await savedTarot();
    const request = { ...query, method: 'tarot', result };
    for (const [payload, valid] of [
      [request, true],
      [{ ...query, repromptToken: await packRepromptToken(result) }, true],
      [{ ...request, result: { ...result, data: {} } }, false],
      [{ ...request, method: 'lenormand' }, false],
      [{ ...request, prompt: { schools: ['unknown'] } }, false],
      [{ ...request, repromptToken: 'another-source' }, false],
    ] as const) {
      assert.equal(validate(payload).valid, valid);
      assert.equal(createRepromptRequest(methodIds).safeParse(payload).success, valid);
    }
    const discovery = await worker.fetch(new Request(origin + '/api/schema'), env);
    assert.deepEqual((await discovery.json()).reprompt, RepromptRequest);
  });

  test('HTTP、MCP JSON-RPC 和 CLI 的 JSON 解析失败共享领域错误载荷', async () => {
    const malformed = '{';
    const request = (path: string, params?: RequestInit) => worker.fetch(new Request(origin + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: malformed,
      ...params,
    }), env);
    const http = await request('/api/calculate');
    const rpc = await request('/mcp');
    const cliResult = runCli(['calculate', 'tarot'], malformed);
    assert.equal(cliResult.status, 1);
    assert.equal(http.status, 400);
    assert.equal(rpc.status, http.status);
    const body = domainErrorBodySchema.parse(await http.json());
    const envelope = await rpc.json();
    assert.equal(envelope.error.code, -32700);
    assert.equal(body.code, 'INVALID_JSON');
    assert.equal(body.path, '');
    assert.deepEqual(envelope.error.data, body);
    assert.deepEqual(JSON.parse(cliResult.stderr), body);

    const headers = { 'content-type': 'text/html' };
    const badHttpType = await request('/api/calculate', { headers });
    const badRpcType = await request('/mcp', { headers });
    assert.equal(badHttpType.status, 415);
    assert.equal(badRpcType.status, 415);
    assert.deepEqual((await badRpcType.json()).error.data, await badHttpType.json());
  });
});

describe("cross transport validation", () => {
  const now = '2026-06-15T04:00:00Z';
  const explicitTime = '2026-06-15T04:02:00Z';
  const question = '排盘检验';
  const range = { start: now, end: '2026-06-15T04:00:02Z' };
  const flatBirth = { year: 1990, month: 5, day: 15, latitude: 0, longitude: 0, timezone: 0 };
  const assets = { async fetch(request: Request) {
    const name = new URL(request.url).pathname.split('/').at(-1);
    if (name !== 'bazi-climate-rules.json') return new Response(null, { status: 404 });
    return Response.json(await localStaticDataset('bazi-climate-rules'));
  } };
  const env = { ASSETS: assets };

  function get(path: string, config = env, headers?: HeadersInit) {
    return worker.fetch(new Request(`https://mingyu.example${path}`, { headers }), config);
  }

  function post(path: string, body: unknown, config = env, headers?: HeadersInit) {
    return worker.fetch(new Request(`https://mingyu.example${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
      body: JSON.stringify(body),
    }), config);
  }

  async function mcp(name: string, args: object, config = env, mode = 'router') {
    const response = await post(`/mcp?mode=${mode}`, {
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
    }, config);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.result, JSON.stringify(body));
    return body.result.structuredContent;
  }

  test('五种点盘保存起盘依据，完整和 Compact 追问均拒绝改写时间戳', async () => {
    for (const method of ['xiaoliuren', 'jinkoujue', 'liuren', 'meihua', 'liuyao'] as const) {
      for (const divinationTime of [undefined, explicitTime]) {
        const response = await post('/api/calculate', {
          method, input: { question, currentTime: now, divinationTime, ...(method === 'liuyao' ? { liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] } } : {}) },
        });
        assert.equal(response.status, 200, method);
        const saved = await response.json() as CompactableCalculationResult;
        assert.ok(saved.timeBasis, method);
        const request = { method, question: '追问', currentTime: '2030-01-01T00:00:00Z' };
        assert.equal((await post('/api/prompt', { ...request, result: saved })).status, 200, method);
        const tampered = { ...saved, data: { ...saved.data, timestamp: Number(saved.data.timestamp) + 60_000 } };
        for (const source of [{ result: tampered }, { repromptToken: await packRepromptToken(tampered) }]) {
          const blocked = await post('/api/prompt', { ...request, ...source });
          assert.equal(blocked.status, 400, method);
          assert.equal((await blocked.json()).code, 'REPROMPT_SNAPSHOT_TAMPERED', method);
        }
        const { timeBasis: _, ...legacy } = saved;
        for (const source of [{ result: legacy }, { repromptToken: await packRepromptToken(legacy) }]) {
          const blocked = await post('/api/prompt', { ...request, ...source });
          assert.equal(blocked.status, 400, method);
          assert.equal((await blocked.json()).code, 'REPROMPT_SNAPSHOT_TAMPERED', method);
        }
      }
    }
  });

  test('大六壬和金口诀真太阳时分别核验实际时刻与校正后时钟', async () => {
    for (const method of ['liuren', 'jinkoujue'] as const) {
      const response = await post('/api/calculate', {
        method, input: { question, currentTime: now, divinationTime: explicitTime, [method]: { timeStandard: 'true-solar', longitude: 75 } },
      });
      const saved = await response.json();
      assert.notEqual(saved.data.timestamp, Date.parse(explicitTime));
      await reprompt({ method, question, result: saved });
      const wrongClock = structuredClone(saved);
      wrongClock.data.timestamp += 1000;
      await assert.rejects(() => reprompt({ method, question, result: wrongClock }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
      const wrongActual = structuredClone(saved);
      wrongActual.data.timeContext.referenceTimestamp += 1000;
      wrongActual.data.termReferenceTimestamp += 1000;
      await assert.rejects(() => reprompt({ method, question, result: wrongActual }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    }
  });

  test('六壬旬遁与六爻动变字段受追问快照校验保护', async () => {
    const liuren = JSON.parse(JSON.stringify(await calculate('liuren', {
      question, currentTime: '2024-01-08T16:00:00Z',
    })));
    const oldLiuren = structuredClone(liuren);
    const { data } = oldLiuren;
    for (const entry of data.heavenlyPlate) {
      delete entry.xunStem;
      delete entry.isVoid;
    }
    for (const entry of data.threeTransmissions) delete entry.xunStem;
    data.shenShaFacts = data.shenShaFacts.filter((item: { name: string }) => item.name !== '旬丁');
    data.shenShaSummary = data.shenShaSummary.filter((line: string) => !line.startsWith('旬丁在'));
    data.patternTags = data.patternTags.filter((tag: string) => tag !== '旬丁入课' && tag !== '旬丁入传');
    await assert.rejects(() => reprompt({ method: 'liuren', question, result: oldLiuren }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    delete oldLiuren.timeBasis;
    const refreshed = await reprompt({ method: 'liuren', question, repromptToken: await packRepromptToken(liuren) });
    assert.match(refreshed.prompt.text, /旬丁/);
    const changedLiuren = structuredClone(liuren);
    changedLiuren.data.threeTransmissions[2].branch = '子';
    await assert.rejects(() => reprompt({ method: 'liuren', question, result: changedLiuren }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

    const liuyao = JSON.parse(JSON.stringify(await calculate('liuyao', {
      question, currentTime: '2024-01-02T04:00:00Z', liuyao: { method: 'manual', yaos: [7, 7, 7, 8, 9, 7] },
    })));
    const oldLiuyao = structuredClone(liuyao);
    const line = oldLiuyao.data.yaosDetail[3];
    assert.equal(line.isDayBreak, true);
    line.isHiddenMove = true;
    line.isDayBreak = false;
    await assert.rejects(() => reprompt({ method: 'liuyao', question, result: oldLiuyao }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    delete oldLiuyao.timeBasis;
    const request = { method: 'liuyao', question, currentTime: now };
    await assert.rejects(() => reprompt({ ...request, result: oldLiuyao }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    assert.match((await reprompt({ ...request, result: liuyao })).prompt.text, /追问/);
    oldLiuyao.data.yaosDetail[3].isMonthBreak = true;
    await assert.rejects(() => reprompt({ ...request, result: oldLiuyao }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });

  test('未知时辰八字紫微 Compact 在 HTTP 和远端 MCP 间互通并重建完整盘', async () => {
    const input = { question, currentTime: now, gender: 'female', referenceTime: now,
      birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'unknown' } } };
    const remote = { ...env, ENABLED_METHODS: 'bazi-ziwei' };
    const args = { method: 'bazi-ziwei', input };
    const full = await (await post('/api/calculate', args, remote)).json();
    assert.ok(Buffer.byteLength(JSON.stringify(full.data)) > REMOTE_COMPACT_BYTES);
    const httpResponse = await post('/api/calculate', { ...args, responseMode: 'compact' }, remote);
    assert.equal(httpResponse.status, 200);
    const http = await httpResponse.json();
    const router = await mcp('calculate', args, remote);
    for (const { repromptToken } of [http, router]) {
      assert.match(repromptToken, /^mingyu:v2:d2:/);
      assert.ok(repromptToken.length < 2048);
      const restored = await unpackRepromptToken(repromptToken, REMOTE_COMPACT_BYTES);
      assert.deepEqual(JSON.parse(JSON.stringify(restored.data)), full.data);
      assert.match((await mcp('reprompt', { question: '继续追问', repromptToken }, remote)).prompt.text, /继续追问/);
      assert.equal((await post('/api/prompt', { question: '继续追问', repromptToken }, remote)).status, 200);
    }
    const payload = JSON.parse(inflateRawSync(Buffer.from(http.repromptToken.split(':').at(-1), 'base64url')).toString());
    assert.equal(payload.data, undefined);
    payload.input.birth.day++;
    const altered = 'mingyu:v2:d2:' + deflateRawSync(JSON.stringify(payload)).toString('base64url');
    const blocked = await post('/api/prompt', { repromptToken: altered, question }, remote);
    assert.equal(blocked.status, 400);
    assert.equal((await blocked.json()).code, 'REPROMPT_TOKEN_INVALID');
  });

  test('真实 Compact 超限返回 422，非法日期先走输入校验', async () => {
    const result = await calculate('xiaoliuren', { question, currentTime: now }) as CompactableCalculationResult;
    const large = { ...result, data: { ...result.data, oversized: 'x'.repeat(REMOTE_COMPACT_BYTES) } };
    await assert.rejects(() => packRepromptToken(large, REMOTE_COMPACT_BYTES), /原始字节上限/);
    const repromptToken = await packRepromptToken(large);
    const oversized = await post('/api/prompt', { question, repromptToken });
    assert.equal(oversized.status, 422);
    assert.equal((await oversized.json()).code, 'REMOTE_BUDGET_EXCEEDED');
    const bad = { question, startDate: '2026-02-30', endDate: '2026-04-01', topic: 'move' };
    const invalid = await post('/api/calculate', { method: 'almanac', input: bad });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, 'INPUT_VALIDATION_ERROR');
    for (const [name, input, mode] of [['calculate', { method: 'almanac', input: bad }, 'router'], ['almanac', bad, 'full']] as const) {
      assert.equal((await mcp(name, input, env, mode)).code, 'INPUT_VALIDATION_ERROR');
    }
    const valid = await post('/api/calculate', { method: 'almanac', input: { ...bad, startDate: '2026-02-28' } });
    assert.equal(valid.status, 422);
  });

  test('星盘精确出生时间要求时分，CLI 拒绝未知选项及额外位置参数', async () => {
    for (const method of ['astrolabe', 'qizheng', 'vedic', 'human-design'] as const) {
      assert.throws(() => normalizeAgentToolInput(method, { question, birth: flatBirth }), { path: 'birth.hour' });
    }
    for (const method of ['astrolabe', 'qizheng'] as const) {
      assert.throws(() => normalizeAgentToolInput(method, { question, birth: { ...flatBirth, hour: 0 } }), { path: 'birth.minute' });
    }
    for (const method of ['vedic', 'human-design'] as const) {
      const normalized = normalizeAgentToolInput(method, { question, birth: { ...flatBirth, hour: 0 } });
      assert.deepEqual([normalized.birth.hour, normalized.birth.minute, normalized.birth.second], [0, 0, 0]);
    }
    const input = { question, birth: { ...flatBirth, hour: 0, minute: 0 } };
    const astroArgs = { method: 'astrolabe', input };
    assert.equal((await mcp('calculate', { ...astroArgs, input: { question, birth: flatBirth } })).path, 'birth.hour');
    assert.equal((await mcp('calculate', astroArgs)).method, 'astrolabe');
    assert.deepEqual(normalizeAgentToolInput('bazi', { question, birth: { ...flatBirth, clock: { kind: 'unknown' } } }).birth.clock, { kind: 'unknown' });
    const cli = (...args: string[]) => runCli(args);
    for (const args of [['--bogus'], ['calculate', 'astrolabe', JSON.stringify(input), 'extra']]) {
      assert.equal(cli(...args).status, 1, args.join(' '));
    }
    assert.equal(cli('--help').status, 0);
    const invalid = cli('calculate', '--method', 'astrolabe', JSON.stringify({ question, birth: flatBirth }));
    assert.equal(invalid.status, 1);
    assert.equal(JSON.parse(invalid.stderr).path, 'birth.hour');
    const valid = cli('calculate', '--method', 'astrolabe', JSON.stringify(input));
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(JSON.parse(valid.stdout).method, 'astrolabe');
  });

  test('范围追问先校验分支字段并保留错误路径', async () => {
    for (const method of ['qimen', 'jinkoujue', 'liuyao', 'liuren'] as const) {
      const response = await post('/api/calculate', { method, input: { question, range, currentTime: now } });
      assert.equal(response.status, 200, method);
      const result = await response.json();
      assert.equal((await post('/api/prompt', { method, result, question })).status, 200, method);
      for (const [branch, path] of [[{}, 'data'], [{ ...result.data.branches[0], endTimestamp: result.data.branches[0].startTimestamp }, 'endTimestamp']] as const) {
        const malformed = structuredClone(result);
        malformed.data.branches[0] = branch;
        const bad = await post('/api/prompt', { method, result: malformed, question });
        assert.equal(bad.status, 400, method);
        assert.equal((await bad.json()).path, `result.data.branches.0.${path}`);
      }
    }
  });

  test('随机占法可用性和候选 schema 来自启用集合，目录错误结构一致', async () => {
    const onlyRandom = { ...env, ENABLED_METHODS: 'random-divination' };
    assert.deepEqual((await (await get('/api/methods', onlyRandom)).json()).methods, []);
    for (const path of ['/api/schema', '/api/prompts']) {
      for (const [params, code] of [['?method=bazi&method=bazi', 'INPUT_VALIDATION_ERROR'], ['?method=random-divination', 'UNSUPPORTED_METHOD']]) {
        const response = await get(path + params, onlyRandom);
        assert.equal(response.status, 400);
        const error = await response.json();
        assert.equal(error.code, code);
        assert.ok(error.message);
        assert.equal(error.status, 400);
      }
    }
    const config = { ...env, ENABLED_METHODS: 'random-divination,meihua' };
    const discovery = await (await get('/api/schema?method=random-divination', config)).json();
    const router = await mcp('get_method_schema', { method: 'random-divination' }, config);
    const toolsRequest = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, config);
    const tools = (await toolsRequest.json()).result.tools;
    for (const schema of [discovery.methods['random-divination'], router.inputSchema, tools.find((x: { name: string }) => x.name === 'random-divination').inputSchema]) {
      assert.deepEqual(schema.properties.methods.items.enum ?? [schema.properties.methods.items.const], ['meihua']);
    }
    const bad = await mcp('calculate', { method: 'random-divination', input: { question, methods: ['tarot'] } }, config);
    assert.equal(bad.code, 'INPUT_VALIDATION_ERROR');
    const good = await mcp('calculate', { method: 'random-divination', input: { question, currentTime: now }, responseMode: 'full' }, config);
    assert.deepEqual(good.data.candidates, ['meihua']);
  });

  const aiEnv = { ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'test', AI_TRUSTED_ORIGINS: 'https://mingyu.example' };
  const origin = { origin: 'https://mingyu.example' };
  const aiConfig = { baseUrl: 'https://model.example/v1', model: 'test' };

  function event(delta: object, finish_reason: string | null = null) {
    return 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] });
  }

  function eventStream(frame: string, reset = false, split = false) {
    const bytes = new TextEncoder().encode(frame);
    let offset = 0;
    return new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset < bytes.length) {
          const end = split ? offset + 1 : bytes.length;
          controller.enqueue(bytes.slice(offset, end));
          offset = end;
        } else if (reset) controller.error(new Error('socket reset'));
        else controller.close();
      },
    }), { headers: { 'content-type': 'text/event-stream' } });
  }

  test('内置 AI 裁剪完整对话轮并将固定系统上下文超限报告为 413', async (t) => {
    const messages: AiMessage[] = [{ role: 'system', content: '原盘证据' }, { role: 'system', content: '任务约束' }];
    for (let turn = 0; turn < 17; turn++) {
      messages.push({ role: 'user', content: `问题${turn}` }, { role: 'assistant', content: `答复${turn}` });
    }
    messages.push({ role: 'user', content: '最后一问' });
    const upstream = t.mock.method(globalThis, 'fetch', async (_request: RequestInfo, options?: RequestInit) => {
      const body = JSON.parse(String(options?.body));
      assert.deepEqual(body.messages[0], { role: 'system', content: '站点约束\n\n原盘证据\n\n任务约束' });
      assert.equal(body.messages.length, 32);
      for (const [index, message] of body.messages.slice(1).entries()) {
        assert.equal(message.role, index % 2 ? 'assistant' : 'user');
      }
      assert.equal(body.messages.at(-1).content, '最后一问');
      return eventStream(event({ content: '已收到' }, 'stop') + '\n\n');
    });
    const response = await post('/api/ai/chat', { messages }, { ...aiEnv, AI_SYSTEM_PROMPT: '站点约束' }, origin);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /已收到/);
    const tooLong = await post('/api/ai/chat', { messages }, { ...aiEnv, AI_SYSTEM_PROMPT: '字'.repeat(400_000) }, origin);
    assert.equal(tooLong.status, 413);
    assert.match((await tooLong.json()).message, /固定系统上下文/);
    assert.equal(upstream.mock.callCount(), 1);
  });

  test('内置 AI 状态和聊天按当前来源与协议共用可用性判定', async () => {
    const status = await (await get('/api/ai/status', aiEnv, { 'sec-fetch-site': 'same-origin' })).json();
    assert.equal(status.available, true);
    for (const [config, requestHeaders, chatStatus] of [
      [{ ...aiEnv, AI_API_TYPE: 'responses' }, origin, 501],
      [aiEnv, { origin: 'https://elsewhere.example' }, 403],
    ] as const) {
      const state = await (await get('/api/ai/status', config, requestHeaders)).json();
      assert.equal(state.configured, true);
      assert.equal(state.available, false);
      assert.equal((await post('/api/ai/chat', { messages: [{ role: 'user', content: '测试' }] }, config, requestHeaders)).status, chatStatus);
    }
    const frontend = await fetchBuiltinAiStatus(async () => Response.json({ builtinEnabled: true, available: false }));
    assert.equal(frontend.builtinEnabled, false);
  });

  test('SSE 仅提交完整帧，完整 stop 和 tool_calls 后容忍读流重置，取消仍优先', async () => {
    const messages = [{ role: 'user', content: '测试' }] as const;
    const tool_calls = [{ index: 0, id: 'call', type: 'function', function: { name: 'list_methods', arguments: '{}' } }];
    let observed = 0;
    await assert.rejects(() => streamAgentCompletion(aiConfig, messages, [], { onToolCallDelta: () => observed++ }, undefined,
      async () => eventStream(event({ tool_calls }, 'tool_calls') + '\n')), /提前中断/);
    assert.equal(observed, 0);
    const content = await streamAgentCompletion(aiConfig, messages, [], {}, undefined,
      async () => eventStream(event({ content: '完整正文' }, 'stop') + '\r\n\r\n', true, true));
    assert.equal(content.content, '完整正文');
    assert.equal(content.finishReason, 'stop');
    const tool = await streamAgentCompletion(aiConfig, messages, [], {}, undefined,
      async () => eventStream(event({ tool_calls }, 'tool_calls') + '\r\r', true));
    assert.equal(tool.finishReason, 'tool_calls');
    assert.equal(tool.toolCalls[0].function.name, 'list_methods');
    await assert.rejects(() => streamAgentCompletion(aiConfig, messages, [], {}, undefined,
      async () => eventStream(event({ content: '半途' }) + '\n\n', true)), /socket reset/);
    const abort = new AbortController();
    await assert.rejects(() => streamAgentCompletion(aiConfig, messages, [], { onText: () => abort.abort() }, abort.signal,
      async () => eventStream(event({ content: '完成' }, 'stop') + '\n\n', true)), { name: 'AbortError' });
  });

  test('Web Agent 在执行前和异步返回前取消时停止提交工具状态', async (t) => {
    for (const asyncAbort of [false, true]) {
      const controller = new AbortController();
      const updates: string[] = [];
      const fetcher = t.mock.method(globalThis, 'fetch', async () => {
        const tool_calls = [{ index: 0, id: 'call', function: { name: 'get_method_schema', arguments: '{"method":"meihua"}' } }];
        return eventStream(event({ tool_calls }, 'tool_calls') + '\n\n');
      });
      await assert.rejects(() => runAgentTurn({
        config: aiConfig, signal: controller.signal, attachedCase: null, userText: '查看格式', priorApiHistory: [],
        callbacks: { onAssistantUpdate(update) {
          updates.push(update.statusText ?? '');
          if (update.statusText?.startsWith('正在执行')) {
            if (asyncAbort) queueMicrotask(() => controller.abort());
            else controller.abort();
          }
        } },
      }), { name: 'AbortError' });
      assert.ok(updates.some((label) => label.startsWith('正在执行')));
      assert.ok(!updates.some((label) => label.startsWith('已完成')));
      assert.equal(fetcher.mock.callCount(), 1);
      fetcher.mock.restore();
    }
  });

  test('Web Agent 第八轮后的流式收尾保留段落、推理和截断状态', async (t) => {
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async (_request: RequestInfo, options?: RequestInit) => {
      const body = JSON.parse(String(options?.body));
      const round = ++calls;
      if (round === 9) {
        assert.equal(body.tools, undefined);
        return eventStream(event({ reasoning_content: '第九轮思考' }) + '\n\n' + event({ content: '最终答复' }, 'length') + '\n\n');
      }
      const tool_calls = [{ index: 0, id: `call_${round}`, function: { name: 'list_methods', arguments: '{}' } }];
      return eventStream(event({ content: `前置说明${round}`, tool_calls }, 'tool_calls') + '\n\n');
    });
    const snapshots: string[] = [];
    const turn = await runAgentTurn({
      config: aiConfig, attachedCase: null, userText: '继续', priorApiHistory: [],
      callbacks: { onAssistantUpdate: (update) => snapshots.push(update.reasoning ?? '') },
    });
    assert.equal(calls, 9);
    assert.equal(turn.toolTraces.length, 8);
    assert.match(turn.finalContent, /前置说明8\n\n最终答复$/);
    assert.equal(turn.finalReasoning, '第九轮思考');
    assert.ok(snapshots.includes('第九轮思考'));
    assert.equal(turn.finishReason, 'length');
  });

  test('星盘分页摘要仅在完成且单分支时声明全区间稳定', async () => {
    const input = { question, currentTime: now,
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:56+08:00', pageSize: 1 } };
    const page = await calculate('qizheng-range', input);
    assert.match(buildMethodSituationDigest('qizheng-range', page.data).join('\n'), /本页覆盖 1 秒.*全区间共 8 秒/);
    assert.doesNotMatch(buildMethodSituationDigest('qizheng-range', page.data).join('\n'), /全区间盘面骨架稳定/);
    const complete = await calculate('qizheng-range', { ...input, range: { ...input.range, pageSize: 8 } });
    assert.ok(complete.data.branches.length > 1);
    assert.doesNotMatch(buildMethodSituationDigest('qizheng-range', complete.data).join('\n'), /全区间盘面骨架稳定/);
    assert.match(buildMethodSituationDigest('astrolabe-range', { ...page.data, range: { ...page.data.range, complete: true } }).join('\n'), /全区间盘面骨架稳定/);
  });

  test('奇门和六爻范围摘要展示各分支区间及盘面事实', async () => {
    const qimen = await calculate('qimen', { question, currentTime: now,
      range: { start: '2026-06-15T11:30:00+08:00', end: '2026-06-15T13:29:00+08:00' } });
    const summary = buildMethodSituationDigest('qimen', qimen.data).join('\n');
    assert.match(summary, /分支 1.*值符 \S+、值使 \S+/);
    assert.match(summary, /分支 2.*终点不含/);
    const liuyao = await calculate('liuyao', { question, currentTime: now, range, liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] } });
    const cast = buildMethodSituationDigest('liuyao', liuyao.data).join('\n');
    assert.match(cast, /共 2 爻发动/);
    assert.doesNotMatch(cast, /六爻皆静/);
  });

  test('八宅、太乙、五运六气、合盘与起名摘要采用公开盘面事实', async () => {
    const bazhai = await calculate('bazhai', { question, person: { kind: 'gua', mingGua: '坎' },
      house: { kind: 'measurement', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 } });
    const houses = buildMethodSituationDigest('bazhai', bazhai.data).join('\n');
    assert.match(houses, /若复测坐向落在癸山.*癸山坎宅.*同组/);
    assert.match(houses, /若复测坐向落在丑山.*丑山艮宅.*异组/);
    const taiyi = await calculate('taiyi', { question, taiyi: { scope: 'year', year: 2029 } });
    const taiyiDigest = buildMethodSituationDigest('taiyi', taiyi.data).join('\n');
    assert.match(taiyiDigest, /主算12.*客算26.*待审/);
    assert.doesNotMatch(taiyiDigest, /偏利客方/);
    for (const [year, strength] of [[2025, '不及'], [2026, '太过']] as const) {
      const wuyun = await calculate('wuyun-liuqi', { question, wuyun: { year } });
      assert.ok(buildMethodSituationDigest('wuyun-liuqi', wuyun.data).join('\n').includes(strength));
    }
    const synastry = await calculate('astrolabe-synastry', { question, options: { maxAspects: 1 },
      person1: { ...flatBirth, latitude: 39.9, longitude: 116.4, timezone: 8, hour: 14, minute: 30 },
      person2: { ...flatBirth, year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 } });
    const aspects = buildMethodSituationDigest('astrolabe-synastry', synastry.data).join('\n');
    assert.match(aspects, /共命中 59 条.*返回 1 条/);
    assert.match(aspects, /紧密跨盘相位/);
    assert.doesNotMatch(aspects, /紧密个人相位/);
    const naming = await calculate('chinese-naming', { question, surname: '张', givenNameLength: 2, limit: 6 });
    const { relations, ...legacy } = naming.data;
    assert.equal(relations.smoothSancaiCount, 6);
    const line = buildMethodSituationDigest('chinese-naming', naming.data)[0];
    assert.match(line, /三才顺生 6 组/);
    assert.equal(buildMethodSituationDigest('chinese-naming', legacy)[0], line);
    assert.ok(naming.prompt.text.includes(line));
    await reprompt({ method: 'chinese-naming', result: { ...naming, data: legacy }, question });
    await assert.rejects(() => reprompt({ method: 'chinese-naming', result: { ...naming, data: { ...legacy, relations: { ...relations, smoothSancaiCount: 1 } } }, question }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
  });

  test('立春交节序列与两条时间线使用同一组半开边界', async () => {
    for (const year of [1900, 2024, 2199]) {
      const terms = getLichunYearBoundaries(year);
      const windows = getYearlyMonthWindows(year);
      assert.equal(terms.length, 13);
      assert.equal(windows.length, 12);
      assert.equal(terms[12].timestamp, getSolarTermBoundary(year + 1, 3).utcTimestamp);
      for (const [index, window] of windows.entries()) {
        assert.deepEqual([window.jieName, window.startTs, window.endTs], [terms[index].name, terms[index].timestamp, terms[index + 1].timestamp]);
        assert.equal(window.midTs, Math.floor((window.startTs + window.endTs) / 2000) * 1000);
      }
    }
    const bazi = await calculate('bazi', { question, currentTime: now, gender: 'male', timelineYear: 2024,
      birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } });
    const timeline = bazi.data.timeline!;
    const terms = getLichunYearBoundaries(2024);
    assert.equal(timeline.yearStartTimestamp, terms[0].timestamp);
    assert.equal(timeline.yearEndTimestamp, terms[12].timestamp);
    for (const segment of timeline.segments) {
      assert.ok(terms.some((term) => term.timestamp === segment.jie.timestamp));
      assert.ok(segment.endExclusive);
    }
  });
});
