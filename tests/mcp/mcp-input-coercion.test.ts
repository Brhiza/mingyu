import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { coerceMcpInput } from '../../src/core/mcp-input-coerce';
import { createServer } from '../../src/mcp';
import { inputSchemas, methodIds } from '../../src/schemas/index';
import worker from '../../src/worker';

type WorkerEnv = Parameters<typeof worker.fetch>[1];
const env: WorkerEnv = { ASSETS: { fetch: async () => new Response('asset') } };
const origin = 'https://worker.example';
const now = '2026-06-15T12:00:00Z';
const question = '请结合盘面分析近期进展';

function rpc(name: string, args: unknown) {
  return { jsonrpc: '2.0', method: 'tools/call', id: 1, params: { name, arguments: args } };
}

async function post(path: string, body: unknown, settings = env) {
  return worker.fetch(new Request(origin + path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json; charset=utf-8', accept: 'application/json, text/event-stream' },
  }), settings);
}

async function callWorkerMcp(mode: 'full' | 'router', name: string, args: unknown) {
  const path = mode === 'router' ? '/mcp?mode=router' : '/mcp';
  const response = await post(path, rpc(name, args));
  const payload = await response.json() as {
    result?: { isError?: boolean; content?: { text?: string }[]; structuredContent?: Record<string, unknown> };
    error?: { code?: number; message?: string; data?: Record<string, unknown> };
  };
  return { status: response.status, payload };
}

async function callLocalMcp(mode: 'full' | 'router', name: string, args: Record<string, unknown>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer(methodIds, undefined, { mode });
  const client = new Client({ name: 'mcp-coercion-test', version: '1' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    return await client.callTool({ name, arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

describe('MCP Schema-driven input coercion', () => {
  test('六爻爻值与时区偏移字符串在 full 与 router 模式下均能正常排盘并与纯数字结果一致', async () => {
    const numericInput = {
      question,
      currentTime: now,
      liuyao: {
        method: 'manual',
        yaos: [6, 7, 8, 9, 7, 8],
        timezoneOffsetMinutes: 480,
      },
    };
    const stringifiedInput = {
      question,
      currentTime: now,
      liuyao: {
        method: 'manual',
        yaos: ['6', '7', '8', '9', '7', '8'],
        timezoneOffsetMinutes: '480',
      },
    };

    const baselineLocal = await callLocalMcp('full', 'liuyao', numericInput);
    assert.equal(Boolean(baselineLocal.isError), false);
    const baselineData = (baselineLocal.structuredContent as { data: unknown }).data;

    const fullLocal = await callLocalMcp('full', 'liuyao', stringifiedInput);
    assert.equal(Boolean(fullLocal.isError), false, JSON.stringify(fullLocal.content));
    assert.deepEqual((fullLocal.structuredContent as { data: unknown }).data, baselineData);

    const fullRemote = await callWorkerMcp('full', 'liuyao', stringifiedInput);
    assert.equal(fullRemote.status, 200);
    assert.equal(Boolean(fullRemote.payload.result?.isError), false, JSON.stringify(fullRemote.payload));
    const baselineRemoteData = JSON.parse(JSON.stringify(baselineData)) as unknown;
    assert.deepEqual(fullRemote.payload.result?.structuredContent?.data, baselineRemoteData);

    const routerRemote = await callWorkerMcp('router', 'calculate', {
      method: 'liuyao',
      input: stringifiedInput,
      responseMode: 'full',
    });
    assert.equal(routerRemote.status, 200);
    assert.equal(Boolean(routerRemote.payload.result?.isError), false, JSON.stringify(routerRemote.payload));
    assert.deepEqual(routerRemote.payload.result?.structuredContent?.data, baselineRemoteData);
  });

  test('支持嵌套数组/对象与 router input 被二次序列化为 JSON 字符串', async () => {
    const baseline = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8], timezoneOffsetMinutes: 480 },
    });
    const baselineData = baseline.payload.result?.structuredContent?.data;

    const nestedArrayString = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: { method: 'manual', yaos: '[6,7,8,9,7,8]', timezoneOffsetMinutes: '480' },
    });
    assert.equal(Boolean(nestedArrayString.payload.result?.isError), false, JSON.stringify(nestedArrayString.payload));
    assert.deepEqual(nestedArrayString.payload.result?.structuredContent?.data, baselineData);

    const nestedObjectString = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: JSON.stringify({ method: 'manual', yaos: ['6', '7', '8', '9', '7', '8'], timezoneOffsetMinutes: '480' }),
    });
    assert.equal(Boolean(nestedObjectString.payload.result?.isError), false, JSON.stringify(nestedObjectString.payload));
    assert.deepEqual(nestedObjectString.payload.result?.structuredContent?.data, baselineData);

    const routerStringInput = await callWorkerMcp('router', 'calculate', {
      method: 'liuyao',
      responseMode: 'full',
      input: JSON.stringify({
        question,
        currentTime: now,
        liuyao: { method: 'manual', yaos: ['6', '7', '8', '9', '7', '8'], timezoneOffsetMinutes: '480' },
      }),
    });
    assert.equal(Boolean(routerStringInput.payload.result?.isError), false, JSON.stringify(routerStringInput.payload));
    assert.deepEqual(routerStringInput.payload.result?.structuredContent?.data, baselineData);
  });

  test('覆盖数字字面量联合、元组、负小数、布尔值、可辨识联合与宽松日期兼容', async () => {
    // Numeric literal union (liuyao.coinThrows)
    const coinThrows = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: {
        method: 'coins',
        coinThrows: Array.from({ length: 6 }, () => ({ coins: ['2', '3', '2'], total: '7' })),
      },
    });
    assert.equal(Boolean(coinThrows.payload.result?.isError), false, JSON.stringify(coinThrows.payload));

    // Numeric literal union (chinese-name.surnameLength) + birth strings
    const chineseName = await callWorkerMcp('full', 'chinese-name', {
      question,
      currentTime: now,
      fullName: '司马相如',
      surnameLength: '2',
      birth: {
        year: '1990',
        month: '5',
        day: '15',
        clock: { kind: 'exact', hour: '10', minute: '30', second: '0' },
        timezone: '8',
      },
    });
    assert.equal(Boolean(chineseName.payload.result?.isError), false, JSON.stringify(chineseName.payload));

    // Tuple (xiaoliuren.numbers)
    const xiaoliuren = await callWorkerMcp('full', 'xiaoliuren', {
      question,
      currentTime: now,
      xiaoliuren: { numbers: ['3', '5', '8'] },
    });
    assert.equal(Boolean(xiaoliuren.payload.result?.isError), false, JSON.stringify(xiaoliuren.payload));

    // Negative float & positive float (qimen)
    const qimenCivil = await callWorkerMcp('full', 'qimen', {
      question,
      currentTime: now,
      qimen: { timeStandard: 'civil', timezone: '-5.5' },
    });
    assert.equal(Boolean(qimenCivil.payload.result?.isError), false, JSON.stringify(qimenCivil.payload));

    const qimenTrueSolar = await callWorkerMcp('full', 'qimen', {
      question,
      currentTime: now,
      qimen: { timeStandard: 'true-solar', longitude: '116.4074' },
    });
    assert.equal(Boolean(qimenTrueSolar.payload.result?.isError), false, JSON.stringify(qimenTrueSolar.payload));

    // Booleans inside array of objects (tarot)
    const tarot = await callWorkerMcp('full', 'tarot', {
      question,
      currentTime: now,
      tarot: { spread: 'three', manualCards: [{ id: '1', reversed: 'true' }, { id: '2', reversed: 'false' }, { id: '3', reversed: 'true' }] },
    });
    assert.equal(Boolean(tarot.payload.result?.isError), false, JSON.stringify(tarot.payload));

    // Discriminated union (bazi clock shichen + applyChinaDst boolean)
    const bazi = await callWorkerMcp('full', 'bazi', {
      question,
      currentTime: now,
      birth: {
        year: '1990',
        month: '5',
        day: '15',
        clock: { kind: 'shichen', index: '5' },
        timezone: '8',
        applyChinaDst: 'true',
      },
    });
    assert.equal(Boolean(bazi.payload.result?.isError), false, JSON.stringify(bazi.payload));

    // Router loose date string must still work untouched by JSON unwrapping
    const routerLooseBirth = await callWorkerMcp('router', 'calculate', {
      method: 'bazi',
      input: { question, birth: '1990-05-15 10:30' },
    });
    assert.equal(Boolean(routerLooseBirth.payload.result?.isError), false, JSON.stringify(routerLooseBirth.payload));
  });

  test('reprompt 支持字符串化的 result 与 prompt 布尔字段', async () => {
    const initial = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: { method: 'manual', yaos: ['6', '7', '8', '9', '7', '8'] },
    });
    const saved = initial.payload.result?.structuredContent;
    assert.ok(saved);

    const follow = await callWorkerMcp('full', 'reprompt', {
      method: 'liuyao',
      result: JSON.stringify(saved),
      question: '继续追问下一步重点',
      prompt: { includeClassics: 'true' },
    });
    assert.equal(Boolean(follow.payload.result?.isError), false, JSON.stringify(follow.payload));
    const promptText = (follow.payload.result?.structuredContent?.prompt as { text?: string } | undefined)?.text ?? '';
    assert.match(promptText, /继续追问下一步重点/);
    assert.match(promptText, /经文来源/);
  });

  test('保留严格校验、字符串语义字段、原型安全、远端结构上限与 HTTP 严格契约', async () => {
    // Dirty numeric strings must fail
    for (const badYao of ['', '  ', 'abc', '12px', 'NaN', 'Infinity', '7.5']) {
      const res = await callWorkerMcp('full', 'liuyao', {
        question,
        currentTime: now,
        liuyao: { method: 'manual', yaos: [badYao, '7', '8', '9', '7', '8'] },
      });
      assert.equal(res.payload.result?.isError, true, `expected error for ${JSON.stringify(badYao)}`);
      assert.equal(res.payload.result?.structuredContent?.code, 'INPUT_VALIDATION_ERROR');
    }

    // String-typed numeric-looking field must remain string (leading zero preserved)
    const numberEnergy = await callWorkerMcp('full', 'number-energy', {
      question,
      currentTime: now,
      value: '013800138000',
    });
    assert.equal(Boolean(numberEnergy.payload.result?.isError), false, JSON.stringify(numberEnergy.payload));
    assert.equal((numberEnergy.payload.result?.structuredContent?.data as { input?: { value?: string } })?.input?.value, '013800138000');

    // Embedded JSON with __proto__ must not pollute Object.prototype (own property preserved safely and rejected by Zod 4.6+ .strict()),
    // while genuine unknown fields are also rejected by .strict().
    const protoCoerced = coerceMcpInput({
      question,
      liuyao: '{"method":"manual","yaos":["6","7","8","9","7","8"],"__proto__":{"polluted":"yes"}}',
    }, inputSchemas.liuyao);
    assert.equal(({} as { polluted?: unknown }).polluted, undefined);
    assert.equal(Object.hasOwn((protoCoerced.value as { liuyao: Record<string, unknown> }).liuyao, '__proto__'), true);

    const protoAttempt = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: '{"method":"manual","yaos":["6","7","8","9","7","8"],"__proto__":{"polluted":"yes"}}',
    });
    assert.equal(({} as { polluted?: unknown }).polluted, undefined);
    assert.equal(protoAttempt.payload.result?.isError, true);
    assert.equal(protoAttempt.payload.result?.structuredContent?.code, 'INPUT_VALIDATION_ERROR');

    const unknownFieldAttempt = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: '{"method":"manual","yaos":["6","7","8","9","7","8"],"unknownKey":1}',
    });
    assert.equal(unknownFieldAttempt.payload.result?.isError, true);
    assert.equal(unknownFieldAttempt.payload.result?.structuredContent?.code, 'INPUT_VALIDATION_ERROR');

    // Remote Worker /mcp enforces structure depth/width limits on embedded JSON strings
    let deepJson = '{"method":"manual","yaos":[6,7,8,9,7,8]}';
    for (let i = 0; i < 20; i++) deepJson = `{"nested":${deepJson}}`;
    const overDeep = await callWorkerMcp('router', 'calculate', {
      method: 'liuyao',
      input: deepJson,
    });
    assert.equal(overDeep.payload.result?.isError, true);
    assert.equal(overDeep.payload.result?.structuredContent?.code, 'INPUT_VALIDATION_ERROR');

    let widePrefix = '{';
    for (let i = 0; i < 1100; i++) widePrefix += `"k${i}":1,`;
    widePrefix += '"last":1}';
    const overWide = await callWorkerMcp('router', 'calculate', {
      method: 'liuyao',
      input: widePrefix,
    });
    assert.equal(overWide.payload.result?.isError, true);

    const overArray = await callWorkerMcp('full', 'liuyao', {
      question,
      currentTime: now,
      liuyao: {
        method: 'manual',
        yaos: JSON.stringify(Array(4200).fill(6)),
      },
    });
    assert.equal(overArray.payload.result?.isError, true);
    assert.equal(overArray.payload.result?.structuredContent?.code, 'INPUT_VALIDATION_ERROR');

    // HTTP /api/calculate stays strict and rejects stringified numbers
    const httpStrict = await post('/api/calculate', {
      method: 'liuyao',
      input: {
        question,
        currentTime: now,
        liuyao: { method: 'manual', yaos: ['6', '7', '8', '9', '7', '8'], timezoneOffsetMinutes: '480' },
      },
    });
    assert.equal(httpStrict.status, 400);
    const httpBody = await httpStrict.json() as { code?: string };
    assert.equal(httpBody.code, 'INPUT_VALIDATION_ERROR');
  });
});
