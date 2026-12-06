import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { z } from 'zod';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { DomainError, domainErrorBodySchema, formatDomainErrorBody, toDomainError } from '../../src/core/domain-error';
import { formatInputError } from '../../src/core/input-error';
import { createCalculateRequest, createRepromptRequest, methodIds } from '../../src/schemas/index';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import worker from '../../src/worker';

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
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
    input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, ENABLED_METHODS: '' },
  });
  assert.ifError(result.error);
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
    assert.deepEqual(sharedFields(cli(['reprompt'], payload)), sharedFields(http));
  }
});

test('48 项方法的完整结果和紧凑令牌均可追问', async () => {
  assert.equal(methodIds.length, Object.keys(methodExamples).length);
  for (const method of methodIds) {
    const result = await calculate(method, { ...methodExamples[method], currentTime });
    const saved = JSON.parse(JSON.stringify(result));
    const full = await reprompt({ ...query, method, result: saved });
    const compact = await reprompt({ ...query, repromptToken: await packRepromptToken(saved) });
    assert.equal(full.method, method);
    assert.deepEqual(compact, full, method);
  }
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
  for (const doc of [generateApiDocsMarkdown(origin), generateApiDocsHtml(origin)]) {
    assert.match(doc, /REPROMPT_SNAPSHOT_TAMPERED/);
    assert.match(doc, /结构化错误字段/);
  }
});
