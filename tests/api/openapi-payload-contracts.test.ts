import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate } from '../../src/core';
import { methodIds } from '../../src/schemas/index';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';

describe("openapi payload contracts", () => {
  const origin = 'https://mingyu.example';
  const openApi = generateOpenApiDocument(origin);
  const validator = new AjvJsonSchemaValidator();
  function validateSchema(schema: { $ref: string }) {
    const contract = { ...schema, components: openApi.components };
    return validator.getValidator(contract);
  }
  async function post(path: string, body: unknown) {
    const { default: worker } = await import('../../src/worker');
    return worker.fetch(new Request(origin + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }), { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } });
  }

  test('OpenAPI 计算入口按方法验证实际请求体', async () => {
    const schema = openApi.paths['/api/calculate'].post.requestBody.content['application/json'].schema;
    const validate = validateSchema(schema);
    for (const method of methodIds) {
      const result = validate({ method, input: methodExamples[method] });
      assert.equal(result.valid, true, `${method}: ${result.errorMessage}`);
    }
    for (const request of [
      { method: 'bazi', input: {} },
      { method: 'bazi', input: methodExamples.tarot },
      { method: 'tarot', input: methodExamples.bazi },
      { method: 'bazi', input: { ...methodExamples.bazi, birth: { ...methodExamples.bazi.birth, timezone: '0' } } },
    ]) {
      assert.equal(validate(request).valid, false, JSON.stringify(request));
      assert.equal((await post('/api/calculate', request)).status, 400);
    }
  });

  test('OpenAPI 验证 Worker 返回的 Full、Compact 与 Reprompt 实际 200 响应', async () => {
    const calc = '/api/calculate';
    const prompt = '/api/prompt';
    const responseSchema = (path: typeof calc | typeof prompt) =>
      openApi.paths[path].post.responses['200'].content['application/json'].schema;
    const validateCalc = validateSchema(responseSchema(calc));
    const validatePrompt = validateSchema(responseSchema(prompt));
    const req = { method: 'tarot', input: methodExamples.tarot, outputLanguage: 'en' };
    const [fullResponse, compactResponse] = await Promise.all([
      post(calc, req), post(calc, { ...req, responseMode: 'compact' }),
    ]);
    assert.equal(fullResponse.status, 200);
    assert.equal(compactResponse.status, 200);
    const [full, compact] = await Promise.all([fullResponse.json(), compactResponse.json()]);
    assert.ok(full.data);
    assert.ok(compact.repromptToken);
    for (const body of [full, compact]) {
      const result = validateCalc(body);
      assert.equal(result.valid, true, result.errorMessage);
      assert.equal(validateCalc({ ...body, prompt: {} }).valid, false);
    }
    assert.equal(validateCalc({ ...full, repromptToken: compact.repromptToken }).valid, false);
    assert.equal(validateCalc({ ...compact, repromptToken: '' }).valid, false);
    for (const source of [{ method: req.method, result: full }, { repromptToken: compact.repromptToken }]) {
      const response = await post(prompt, { ...source, question: '请继续解读' });
      assert.equal(response.status, 200);
      const body = await response.json();
      const result = validatePrompt(body);
      assert.equal(result.valid, true, result.errorMessage);
      assert.equal(validatePrompt({ ...body, source: 'invalid' }).valid, false);
      assert.equal(validateCalc(body).valid, false);
    }
  });
});

describe("csp and validation locale", () => {
  test('static app routes enforce CSP with the PWA, asset, and AI sources', () => {
    const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
    assert.doesNotMatch(headers, /Content-Security-Policy-Report-Only:/i);
    assert.match(headers, /^\/theme-init\.js\r?\n[ \t]+Cache-Control: no-cache\s*$/m);
    assert.match(headers, /^\/qizheng-period-data\/\*\r?\n[ \t]+Cache-Control: public, max-age=31536000, immutable\s*$/m);

    const appHeaders = headers.match(/^\/\*\r?\n((?:[ \t]+[^\r\n]+\r?\n?)+)/m)?.[1];
    const policy = appHeaders?.match(/^[ \t]+Content-Security-Policy:[ \t]+([^\r\n]+)$/mi)?.[1];
    assert.ok(policy, 'the /* rule must enforce the app policy');
    const sources = Object.fromEntries(policy.split(';').map((directive) => {
      const [name, ...values] = directive.trim().split(/\s+/);
      return [name, values];
    }));
    assert.deepEqual(sources, {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*'],
      'worker-src': ["'self'", 'blob:'],
      'frame-ancestors': ["'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
    });
  });

  test('generated API docs load a same-origin script and embed Markdown as data', () => {
    const origin = 'https://brand.example';
    const html = generateApiDocsHtml(origin);
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scripts.length, 2);
    const [, jsonAttributes, markdown] = scripts[0];
    assert.match(jsonAttributes, /\btype="application\/json"/);
    assert.equal(JSON.parse(markdown), generateApiDocsMarkdown(origin));
    assert.deepEqual(scripts[1].slice(1), [' defer src="/api-docs/app.js"', '']);
    assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i);
    assert.match(html, /data-configured-origin="https:\/\/brand\.example"/);
    const script = readFileSync(new URL('../../public/api-docs/app.js', import.meta.url), 'utf8');
    new Script(script, { filename: '/api-docs/app.js' });
  });
});
