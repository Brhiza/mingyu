import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { embeddedInputSchema, snapshotDataSchemas, whenMethod } from '../src/reprompt/contract';

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function savedResultSchema(request: z.core.JSONSchema.JSONSchema) {
  const result = request.properties?.result;
  assert.ok(result && typeof result === 'object');
  return result;
}

test('schema import and parsing do not materialize per-method JSON Schema conditions', async (t) => {
  // The snapshot contract itself defines range metadata before the index loads.
  const metadata = t.mock.method(z.globalRegistry, 'get');
  const { createRepromptRequest, inputSchemas, repromptInput } = await import('../src/schemas/index');
  assert.equal(metadata.mock.callCount(), 0);

  const payload = {
    method: 'tarot', question: '继续', prompt: {},
    result: { method: 'tarot', currentTime: '2026-01-01T00:00:00Z', data: { cards: [], spreadType: 'test', draw: {} } },
  };
  const request = createRepromptRequest(['tarot']);
  assert.equal(request.safeParse(payload).success, true);
  assert.equal(repromptInput.safeParse(payload).success, true);
  assert.equal(metadata.mock.callCount(), 0);

  const readsFor = (schema: z.ZodType) => metadata.mock.calls.filter(({ arguments: [arg] }) => arg === schema).length;
  const tarotPrompt = inputSchemas.tarot.shape.prompt;
  const tarotSnapshot = snapshotDataSchemas.tarot;
  const compact = z.toJSONSchema(createRepromptRequest(['tarot'], { compactSchema: true }));
  assert.equal(compact.allOf, undefined);
  assert.equal(savedResultSchema(compact).allOf, undefined);
  assert.equal(readsFor(tarotPrompt) + readsFor(tarotSnapshot), 0);

  const first = z.toJSONSchema(request);
  const promptReads = readsFor(tarotPrompt);
  const snapshotReads = readsFor(tarotSnapshot);
  assert.ok(promptReads > 0 && snapshotReads > 0);
  assert.equal(readsFor(inputSchemas.qizheng.shape.prompt) + readsFor(snapshotDataSchemas.qizheng), 0);
  assert.equal(JSON.stringify(z.toJSONSchema(createRepromptRequest(['tarot']))), JSON.stringify(first));
  assert.equal(readsFor(tarotPrompt), promptReads);
  assert.equal(readsFor(tarotSnapshot), snapshotReads);
});

test('all 48 method schemas, reprompt conditions and OpenAPI retain their eager JSON bytes', async () => {
  const { createRepromptRequest, inputSchemas, methodIds, methodPromptSchema, repromptInput } = await import('../src/schemas/index');
  const { generateOpenApiDocument } = await import('../scripts/generate-openapi');
  assert.equal(methodIds.length, 48);
  const openApi = generateOpenApiDocument('https://example.test');
  const full = z.toJSONSchema(createRepromptRequest(methodIds));
  const components: Record<string, unknown> = openApi.components.schemas;
  assert.equal(JSON.stringify(components.RepromptRequest), JSON.stringify(full));
  const singleMethodSchemas = methodIds.map((method, index) => {
    const shape = inputSchemas[method].shape;
    assert.equal(methodPromptSchema(method), 'prompt' in shape ? shape.prompt : undefined, method);
    const eager = z.toJSONSchema(inputSchemas[method], { io: 'input' });
    const { $schema: _dialect, ...component } = eager;
    assert.equal(JSON.stringify(openApi['x-mingyu-method-schemas'][method]), JSON.stringify(eager), method);
    assert.equal(JSON.stringify(components[`CalculateInput-${method}`]), JSON.stringify(component), method);

    const request = z.toJSONSchema(createRepromptRequest([method]));
    const condition = whenMethod(method, { properties: { data: embeddedInputSchema(snapshotDataSchemas[method]) } });
    assert.equal(JSON.stringify(savedResultSchema(request).allOf), JSON.stringify([condition]), method);
    assert.equal(JSON.stringify(request.allOf), JSON.stringify([full.allOf?.[index]]), method);
    return request;
  });

  // Digests were captured from the eager reprompt implementation before the change.
  assert.equal(digest(z.toJSONSchema(repromptInput)), 'a76ef39ddec64c5752e8e6cb312c219df2504ba35ae425e499beabb09817263f');
  assert.equal(digest(full), '1426682ce49a0a57a462574eabf9e8b4758d36970a86dc6959662d5692a692ad');
  assert.equal(digest(z.toJSONSchema(createRepromptRequest(methodIds), { io: 'input' })), digest(full));
  assert.equal(digest(singleMethodSchemas), '6cd8792c38163b8dd0db7233cdb7b7582cbbcc6a7c0476401f957ff938308ff4');
  assert.equal(digest(z.toJSONSchema(createRepromptRequest(methodIds, { compactSchema: true }))),
    '2f20079651a6c56be50a580779fa2a3323bf0d1a524015507b1f35b052f05f1a');
});

test('Qizheng prompt relations use the shared five-element mappings', async () => {
  const { SHENG_MAP, KE_MAP } = await import('../src/systems/ganzhi-foundation');
  const { calculateQizhengData, renderQizhengData } = await import('../src/systems/qizheng');
  const { qizhengInput } = await import('../src/schemas/index');
  assert.deepEqual(SHENG_MAP, { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' });
  assert.deepEqual(KE_MAP, { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' });

  const data = await calculateQizhengData(qizhengInput.parse({
    question: '问题', currentTime: '2026-01-01T00:00:00Z',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
  }));
  for (const [mingZhu, duZhu, relation] of [
    ['木星', '紫炁', '命主与度主五行比和'],
    ['火星', '木星', '度主生命主'],
    ['木星', '火星', '命主生度主'],
    ['土星', '木星', '度主克命主'],
    ['木星', '土星', '命主克度主'],
  ]) {
    const { text } = renderQizhengData({ ...data, mingZhu, mingDu: { ...data.mingDu, duZhu } }, '问题', undefined);
    assert.ok(text.split('\n').some((line) => line.startsWith('命主与度主协同：') && line.includes(relation)), relation);
  }
});
