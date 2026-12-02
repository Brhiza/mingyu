import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { packRepromptToken, toCompactResult, unpackRepromptToken } from '../src/compact';
import { domainErrorBodySchema } from '../src/domain-error';
import { inputSchemas, repromptInput } from '../src/schema';
import { staticDataVersion } from '../src/static-data';
import worker from '../src/worker';

const origin = 'https://worker.example';
const currentTime = '2026-06-15T04:00:00Z';
const version = '2.0.0';
const question = '继续分析原盘';
const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const aiEnv = { ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'mock', AI_TRUSTED_ORIGINS: origin };

function post(path: string, payload: unknown, settings: Parameters<typeof worker.fetch>[1] = env) {
  return worker.fetch(new Request(origin + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', origin },
    body: JSON.stringify(payload),
  }), settings);
}

async function callTool(name: string, args: object, mode: 'full' | 'router') {
  const response = await post(`/mcp?mode=${mode}`, {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  });
  assert.equal(response.status, 200);
  return (await response.json()).result;
}

function token(format: 'd1' | 'd2', payload: unknown) {
  return `mingyu:v2:${format}:${deflateRawSync(JSON.stringify(payload)).toString('base64url')}`;
}

function recipe(input: unknown) {
  return {
    version, method: 'bazi-ziwei', currentTime, input,
    rebuildVersion: 1, staticDataVersion, digest: 'a'.repeat(43),
  };
}

test('remote HTTP and MCP reject oversized decoded d1 and d2 payloads before their Zod schemas run', async (t) => {
  const savedParse = t.mock.method(repromptInput, 'safeParse');
  const sourceParse = t.mock.method(inputSchemas['bazi-ziwei'], 'parse');
  const sourceSafeParse = t.mock.method(inputSchemas['bazi-ziwei'], 'safeParse');
  const fields = Object.fromEntries(Array.from({ length: 5_000 }, (_, index) => [`field_${index}`, index]));
  const list = { items: Array(50_000).fill(0) };
  for (const oversized of [fields, list]) {
    for (const repromptToken of [
      token('d1', { version, method: 'tarot', currentTime, data: oversized }),
      token('d2', recipe(oversized)),
    ]) {
      const payload = { question, repromptToken };
      const http = await post('/api/prompt', payload);
      assert.equal(http.status, 400);
      const bodies = [await http.json()];
      for (const mode of ['full', 'router'] as const) {
        const result = await callTool('reprompt', payload, mode);
        assert.equal(result.isError, true);
        bodies.push(result.structuredContent);
      }
      for (const value of bodies) {
        const body = domainErrorBodySchema.parse(value);
        assert.equal(body.code, 'INPUT_VALIDATION_ERROR');
        assert.match(body.message, /超过远端校验限制/);
      }
    }
  }
  assert.equal(savedParse.mock.callCount(), 0);
  assert.equal(sourceParse.mock.callCount(), 0);
  assert.equal(sourceSafeParse.mock.callCount(), 0);
});

test('remote d2 input validation emits a localized token error without raw Zod diagnostics', async () => {
  const payload = { question, repromptToken: token('d2', recipe({ birth: false, private_marker: 'bad input' })) };
  const http = await post('/api/prompt', payload);
  assert.equal(http.status, 400);
  const body = domainErrorBodySchema.parse(await http.json());
  assert.equal(body.code, 'REPROMPT_TOKEN_INVALID');
  assert.equal(body.path, 'repromptToken');
  assert.equal(body.message, '追问令牌中的原盘资料无效，请重新排盘。');
  assert.equal(body.error, body.message);
  assert.doesNotMatch(JSON.stringify(body), /private_marker|ZodError|invalid_type/);
  const result = await callTool('reprompt', payload, 'router');
  assert.equal(result.isError, true);
  assert.deepEqual(result.structuredContent, body);
});

function compactableResult() {
  return {
    version, method: 'tarot', currentTime, prompt: { text: '原提示词' },
    data: { range: { nextCursor: 'original-cursor' } },
    promptOptions: { schools: ['original-school'] },
  };
}

test('compact pagination and prompt options are detached from the original result', async () => {
  const result = compactableResult();
  const original = structuredClone(result);
  const compact = await toCompactResult(result);
  assert.ok(compact.pagination?.range);
  assert.deepEqual(compact.pagination.range, original.data.range);
  assert.deepEqual(compact.promptOptions, original.promptOptions);
  compact.pagination.range.nextCursor = 'edited-cursor';
  (compact.promptOptions as typeof result.promptOptions).schools.push('edited-school');
  assert.deepEqual(result, original);
});

test('in-flight compact tokens reuse the same Promise across A → B → A with isolated snapshots', async () => {
  const result = compactableResult();
  const a = packRepromptToken(result);
  result.data.range.nextCursor = 'edited-cursor';
  result.promptOptions.schools.push('edited-school');
  const b = packRepromptToken(result);
  result.data.range.nextCursor = 'original-cursor';
  result.promptOptions.schools.pop();
  const restored = packRepromptToken(result);
  assert.strictEqual(restored, a);
  assert.notStrictEqual(b, a);
  const [first, second] = await Promise.all([a, b].map(async (pending) => unpackRepromptToken(await pending)));
  assert.deepEqual(first.data, { range: { nextCursor: 'original-cursor' } });
  assert.deepEqual(first.promptOptions, { schools: ['original-school'] });
  assert.deepEqual(second.data, { range: { nextCursor: 'edited-cursor' } });
  assert.deepEqual(second.promptOptions, { schools: ['original-school', 'edited-school'] });
});

test('a split UTF-8 BOM before the initial SSE DONE event closes downstream and cancels upstream', async (t) => {
  const encoder = new TextEncoder();
  const done = 'data: [DONE]\n\n';
  const bytes = encoder.encode('\uFEFF' + done + 'data: ignored\n\n');
  let cancellations = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 1));
      controller.enqueue(bytes.subarray(1, 2));
      controller.enqueue(bytes.subarray(2, 8));
      controller.enqueue(bytes.subarray(8));
    },
    cancel() { cancellations++; },
  }), { headers: { 'content-type': 'text/event-stream' } }));
  const response = await post('/api/ai/chat', { messages: [{ role: 'user', content: question }] }, aiEnv);
  assert.equal(response.status, 200);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('SSE remained open after DONE')), 1_000);
  });
  assert.equal(await Promise.race([response.text(), deadline]).finally(() => clearTimeout(timer)), done);
  assert.equal(cancellations, 1);
});

test('built-in chat checks the raw messages array length before filtering entries', async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () =>
    new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }));
  const message = { role: 'user', content: question };
  const invalid = await post('/api/ai/chat', { messages: { 0: message, length: 1 } }, aiEnv);
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'INPUT_VALIDATION_ERROR');

  const oversized = await post('/api/ai/chat', { messages: [message, ...Array(50_000).fill(null)] }, aiEnv);
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).code, 'PAYLOAD_TOO_LARGE');
  assert.equal(upstream.mock.callCount(), 0);

  const allowed = await post('/api/ai/chat', { messages: [message, ...Array(127).fill(null)] }, aiEnv);
  assert.equal(allowed.status, 200);
  assert.equal(await allowed.text(), 'data: [DONE]\n\n');
  assert.equal(upstream.mock.callCount(), 1);
});

test('MCP unknown tool messages bound the echoed name and remove control characters', async () => {
  const name = 'unknown\n\u202e' + 'x'.repeat(5_000) + 'hidden_tail';
  for (const mode of ['full', 'router'] as const) {
    const result = await callTool(name, {}, mode);
    assert.equal(result.isError, true);
    const body = domainErrorBodySchema.parse(result.structuredContent);
    assert.equal(body.code, 'UNSUPPORTED_METHOD');
    const label = /^Tool (.+) not found$/.exec(body.message)?.[1];
    assert.ok(label);
    assert.ok(label.length <= 64);
    assert.match(label, /^unknown.*…$/);
    assert.doesNotMatch(label, /[\p{Cc}\p{Cf}]|hidden_tail/u);
    assert.equal(result.content[0].text, body.message);
    assert.equal(body.error, body.message);
  }
});

test('HTTP legacy unrecognized_keys issues preserve one bounded key per issue', async () => {
  const longKey = 'x'.repeat(8_192);
  const keys = Array.from({ length: 100 }, (_, index) => `extra_${index}`);
  const input = { question, [longKey]: true, ...Object.fromEntries(keys.map((key) => [key, true])) };
  const response = await post('/api/calculate', { method: 'tarot', input });
  assert.equal(response.status, 400);
  const body = domainErrorBodySchema.parse(await response.json());
  assert.equal(body.code, 'INPUT_VALIDATION_ERROR');
  assert.ok(Array.isArray(body.error));
  assert.equal(body.issues?.length, 25);
  assert.equal(body.error.length, 25);
  const issueKeys = body.error.map((issue) => {
    assert.equal(issue.code, 'unrecognized_keys');
    assert.ok(Array.isArray(issue.keys));
    assert.equal(issue.keys.length, 1);
    assert.equal(typeof issue.keys[0], 'string');
    assert.ok(issue.keys[0].length <= 160);
    return issue.keys[0];
  });
  assert.match(issueKeys[0], /^x+…$/);
  assert.deepEqual(issueKeys.slice(1), keys.slice(0, 24));
  assert.ok(Buffer.byteLength(JSON.stringify(body)) < 10_000);
});
