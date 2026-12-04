import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { methodExamples } from '../method-examples.mjs';

export async function checkApiCatalog(root, request) {
  const { version: packageVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const expected = Object.keys(methodExamples);
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.version, packageVersion, '/api/health version 应与 package.json 一致');
  const methods = await request('/api/methods');
  assert.deepEqual(methods.json.methods, expected);
  const schema = await request('/api/schema');
  assert.deepEqual(Object.keys(schema.json.methods), expected);
  assert.deepEqual(schema.json.reprompt.properties.method.enum, expected);
  const catalog = await request('/api/prompts');
  assert.deepEqual(Object.keys(catalog.json.methods), expected);
  const oneSchema = await request('/api/schema?method=tarot');
  const oneCatalog = await request('/api/prompts?method=tarot');
  assert.equal(oneSchema.status, 200); assert.deepEqual(Object.keys(oneSchema.json.methods), ['tarot']);
  assert.deepEqual(oneSchema.json.methods.tarot, schema.json.methods.tarot);
  assert.deepEqual(oneSchema.json.reprompt.properties.method.enum, ['tarot']);
  assert.equal(oneCatalog.status, 200); assert.deepEqual(oneCatalog.json.methods, { tarot: catalog.json.methods.tarot });
  assert.equal((await request('/api/schema?method=tarot&method=liuyao')).status, 400);
  assert.equal((await request('/api/prompts?method=unknown')).status, 400);
  return { expected, catalog };
}

export async function checkMethodExamples(request) {
  for (const [method, input] of Object.entries(methodExamples)) {
    const computed = await request('/api/calculate', { method, input: { ...input, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `${method} 计算失败`);
    const next = await request('/api/prompt', { method, result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `${method} 追问失败`);
    assert.match(next.json.prompt.text, /继续追问/);
  }
}

export async function checkMcpAndAccess(request, env, expected) {
  assert.equal((await request('/api/calculate', { method: 'bazi-independent', input: methodExamples.bazi })).status, 400);
  const tools = await request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  assert.deepEqual(tools.json.result.tools.map((item) => item.name), [...expected, 'reprompt', 'prompt_catalog']);
  const called = await request('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'zhuge', arguments: methodExamples.zhuge } });
  assert.equal(called.json.result.structuredContent.data.number, 50);
  const restricted = { ...env, ENABLED_METHODS: 'tarot' };
  assert.equal((await request('/api/schema?method=liuyao', undefined, restricted)).status, 400);
  assert.equal((await request('/api/prompts?method=liuyao', undefined, restricted)).status, 400);
  const restrictedSchema = await request('/api/schema', undefined, restricted);
  assert.deepEqual(restrictedSchema.json.reprompt.properties.method.enum, ['tarot']);
  const restrictedTools = await request('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }, restricted);
  assert.deepEqual(restrictedTools.json.result.tools.find((item) => item.name === 'reprompt').inputSchema.properties.method.enum, ['tarot']);
  assert.deepEqual(restrictedTools.json.result.tools.find((item) => item.name === 'prompt_catalog').inputSchema.properties.method.enum, ['tarot']);
  assert.equal((await request('/api/methods', undefined, { ...env, ENABLED_METHODS: 'bazi-independent' })).status, 500);
  assert.equal((await request('/api/methods', undefined, { ...env, ACCESS_TOKEN: 'test-token' })).status, 401);
}
