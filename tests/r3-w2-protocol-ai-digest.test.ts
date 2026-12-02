import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import { BUILTIN_AI_BASE_URL, BUILTIN_CHAT_REQUEST_BYTES, BuiltinChatSizeError, streamChat, type AiMessage } from '../src/ai';
import { packRepromptToken, unpackRepromptToken, type CompactableCalculationResult } from '../src/compact';
import { calculate, reprompt } from '../src/core';
import type { StaticDatasetName } from '../src/static-data';
import { localStaticDataset } from '../src/systems/static-data-local';
import { buildMethodSituationDigest } from '../src/systems/situation-digest';
import { runAgentTurn } from '../src/web-agent';
import { commitAgentSessions, createEmptyAgentSession, loadAgentSessions } from '../src/web-agent-storage';
import worker from '../src/worker';
import { DEFAULT_ASTROLABE_PERIOD_BODIES, REMOTE_COMPACT_BYTES } from '../src/worker-budget';

const currentTime = '2026-06-15T04:00:00Z';
const question = '明年三月的事业与求职';
const birth = { year: 1990, month: 5, day: 15, timezone: 8 };
const env = { ASSETS: { async fetch(request: Request) {
  const name = new URL(request.url).pathname.split('/').at(-1)?.replace(/\.json$/, '') as StaticDatasetName;
  return Response.json(await localStaticDataset(name));
} } };

function request(path: string, body?: unknown, config: typeof env & { ENABLED_METHODS?: string } = env) {
  return worker.fetch(new Request(`https://mingyu.example${path}`, body === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body),
  }), config);
}

async function mcp(name: string, args: object, config = env) {
  const response = await request('/mcp?mode=router', {
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args },
  }, config);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.result?.structuredContent, JSON.stringify(body));
  return body.result.structuredContent;
}

function readRecipe(token: string) {
  return JSON.parse(inflateRawSync(Buffer.from(token.split(':').at(-1)!, 'base64url')).toString());
}

function makeRecipeToken(recipe: object) {
  return `mingyu:v2:d2:${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
}

test('命录未知时辰与全开 full 结果的 d2 原样恢复，并在 HTTP 与 MCP 互通', async () => {
  const config = { ...env, ENABLED_METHODS: 'minglu' };
  const method = 'minglu';
  for (const clock of [{ kind: 'unknown' }, { kind: 'exact', hour: 14, minute: 30, second: 0 }]) {
    const input = { question, currentTime, gender: 'female', birth: { ...birth, clock }, include: { all: true },
      location: { latitude: 31.2, longitude: 121.5 }, outputLanguage: 'en',
      ...(clock.kind === 'exact' ? { referenceTime: currentTime, prompt: { detailMode: 'full' } } : {}),
    };
    const args = { method, input };
    const full = await request('/api/calculate', args, config);
    assert.equal(full.status, 200, await full.clone().text());
    const result = await full.json();
    assert.ok(Buffer.byteLength(JSON.stringify(result.data)) > REMOTE_COMPACT_BYTES);
    const follow = { question: '请问 2030 年的感情', currentTime: '2028-08-01T00:00:00Z' };
    const expected = await request('/api/prompt', { ...follow, method, result }, config);
    assert.equal(expected.status, 200, await expected.clone().text());
    const expectedBody = await expected.json();
    const compact = await request('/api/calculate', { ...args, responseMode: 'compact' }, config);
    assert.equal(compact.status, 200, await compact.clone().text());
    const { repromptToken: http } = await compact.json();
    const { repromptToken: router } = await mcp('calculate', args, config);
    for (const token of [http, router]) {
      assert.match(token, /^mingyu:v2:d2:/);
      const recipe = readRecipe(token);
      assert.equal(recipe.rebuildVersion, 2);
      assert.equal(recipe.data, undefined);
      const recovered = await unpackRepromptToken(token, REMOTE_COMPACT_BYTES);
      assert.deepEqual(JSON.parse(JSON.stringify(recovered.data)), result.data);
      assert.deepEqual(recovered.promptOptions, result.promptOptions);
      assert.equal(recovered.outputLanguage, 'en');
    }
    assert.deepEqual(await mcp('reprompt', { ...follow, repromptToken: http }, config), expectedBody);
    assert.deepEqual(await (await request('/api/prompt', { ...follow, repromptToken: router }, config)).json(), expectedBody);
    const recipe = readRecipe(http);
    const invalid = await request('/api/prompt', { ...follow, repromptToken: makeRecipeToken({ ...recipe, rebuildVersion: 99 }) }, config);
    assert.equal((await invalid.json()).code, 'REPROMPT_TOKEN_INVALID');
    await assert.rejects(packRepromptToken({ ...result, data: { ...result.data, markdown: '替换后的正文' } }, REMOTE_COMPACT_BYTES),
      /无法重建相同的精简盘面/);
  }
});

test('合参 d2 签发前校验重建结果，并保留无重建版本字段的既有 d2', async () => {
  const result = await calculate('bazi-ziwei', { question, currentTime, gender: 'female',
    birth: { ...birth, clock: { kind: 'unknown' } } }) as CompactableCalculationResult;
  const token = await packRepromptToken(result, 4096);
  const { rebuildVersion, ...oldRecipe } = readRecipe(token);
  assert.equal(rebuildVersion, 2);
  const { input: _input, staticDataVersion: _staticDataVersion, digest, ...envelope } = oldRecipe;
  const snapshot = { ...envelope, data: result.data };
  const legacyJson = JSON.stringify(snapshot, (_, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
  const legacyDigest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(legacyJson))).toString('base64url');
  const restored = await unpackRepromptToken(makeRecipeToken({ ...oldRecipe, digest: legacyDigest }));
  assert.deepEqual(JSON.parse(JSON.stringify(restored.data)), JSON.parse(JSON.stringify(result.data)));
  await assert.rejects(unpackRepromptToken(makeRecipeToken({ ...oldRecipe, digest })), /重建盘面与原盘摘要不一致/);
  await assert.rejects(packRepromptToken({ ...result, data: { ...result.data, alignment: {} } }, 4096), /无法重建相同的精简盘面/);
  const exact = await calculate('bazi-ziwei', { question, currentTime, gender: 'female', referenceTime: currentTime,
    birth: { ...birth, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } }) as CompactableCalculationResult;
  const { timing, ...oldCorroboration } = exact.data.corroboration as Record<string, unknown>;
  assert.ok(timing);
  const archived = { ...exact, data: { ...exact.data, corroboration: oldCorroboration } };
  const follow = { method: exact.method, currentTime, question };
  assert.deepEqual((await reprompt({ ...follow, result: archived })).prompt, (await reprompt({ ...follow, result: exact })).prompt);
  await assert.rejects(packRepromptToken(archived, 4096), /无法重建相同的精简盘面/);
});

test('随机占法拒绝候选错配、范围子盘、实际时刻错配和跨北京时间年计', async () => {
  const now = '2025-12-31T16:30:00Z';
  const get = (method: string) => calculate('random-divination', { question, currentTime: now, methods: [method] });
  const liuren = await get('liuren');
  const qimen = await get('qimen');
  const taiyi = await get('taiyi');
  assert.equal(taiyi.data.result.data.input.year, 2026);
  const wrongTime = await calculate('liuren', { question, currentTime: now, divinationTime: '2025-12-31T16:30:10Z' });
  const range = await calculate('qimen', { question, currentTime: now, range: { start: now, end: '2025-12-31T16:30:02Z' } });
  const wrongYear = await calculate('taiyi', { question, currentTime: now, taiyi: { scope: 'year', year: 2025 } });
  const sources = [
    { ...liuren, data: { ...liuren.data, candidates: ['tarot'] } },
    { ...liuren, data: { ...liuren.data, result: wrongTime } },
    { ...qimen, data: { ...qimen.data, result: range } },
    { ...taiyi, data: { ...taiyi.data, result: wrongYear } },
  ];
  for (const result of sources) {
    for (const source of [{ method: result.method, result }, { repromptToken: await packRepromptToken(result) }]) {
      const response = await request('/api/prompt', { question, ...source });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, 'REPROMPT_SNAPSHOT_TAMPERED');
      assert.equal((await mcp('reprompt', { question, ...source })).code, 'REPROMPT_SNAPSHOT_TAMPERED');
    }
  }
});

test('核心金口诀保存起盘信封，点盘拒绝冒充显式占时及删信封后移动时刻', async () => {
  for (const method of ['xiaoliuren', 'jinkoujue', 'liuren', 'meihua', 'liuyao'] as const) {
    const original = await calculate(method, { question, currentTime });
    assert.equal(original.timeBasis.source, 'current-time');
    const time = '2026-06-15T04:00:10Z';
    const { timeBasis, pointTimeInput: _originalInput, ...withoutEnvelope } = original;
    const moved = { ...original.data, timestamp: Date.parse(time) };
    for (const result of [
      { ...original, data: moved, timeBasis: { ...timeBasis, source: 'explicit', divinationTime: time } },
      { ...original, data: moved, timeBasis: { ...timeBasis, source: 'explicit', divinationTime: time, originalInput: { currentTime, divinationTime: time } } },
      { ...original, timeBasis: { ...timeBasis, source: 'explicit' } },
      { ...original, timeBasis: undefined, data: moved },
      { ...withoutEnvelope, data: moved },
    ]) {
      await assert.rejects(reprompt({ method, question, result }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
      await assert.rejects(reprompt({ question, repromptToken: await packRepromptToken(result) }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    }
    const explicit = await calculate(method, { question, currentTime, divinationTime: time });
    assert.equal(explicit.timeBasis.source, 'explicit');
    const { timeBasis: { originalInput: _original, ...legacyBasis }, pointTimeInput: _timeInput,
      data: { pointSnapshotTime: _savedTime, ...legacyData }, ...envelope } = explicit;
    const legacy = { ...envelope, data: legacyData };
    const expected = (await reprompt({ method, currentTime, question, result: explicit })).prompt;
    assert.deepEqual((await reprompt({ method, currentTime, question, result: { ...legacy, timeBasis: legacyBasis } })).prompt, expected);
    const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data.timestamp' };
    await assert.rejects(reprompt({ method, currentTime, question, result: legacy }), tampered, method);
    await assert.rejects(reprompt({ currentTime, question, repromptToken: await packRepromptToken(legacy) }), tampered, method);
  }
});

const config = { baseUrl: 'https://reasoner.example/v1', model: 'deepseek-reasoner' };
const run = (priorApiHistory: Parameters<typeof runAgentTurn>[0]['priorApiHistory'] = []) => runAgentTurn({
  userText: '请看今天', priorApiHistory, attachedCase: null, config, callbacks: { onAssistantUpdate() {} },
});
const toolCall = (id: string) => ({ id, type: 'function', function: { name: 'get_current_time', arguments: '{}' } });
const completion = (message: object, finish_reason: string) => Response.json({ choices: [{ message, finish_reason }] });

test('DeepSeek 原生 reasoning_content 跨 SSE、工具续轮与会话保存恢复', async (t) => {
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body));
    if (count++ === 0) {
      const frame = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`;
      return new Response(frame({ reasoning_content: '原生' }) + frame({ content: '<think>仅展示</think>' }) +
        frame({ reasoning_content: '计划', tool_calls: [toolCall('clock')] }, 'tool_calls') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
    }
    assert.equal(messages[2].reasoning_content, '原生计划');
    assert.equal(messages[2].tool_calls[0].id, 'clock');
    assert.equal(messages[3].tool_call_id, 'clock');
    if (count === 2) return completion({ content: '已确认', reasoning_content: '复核' }, 'stop');
    assert.equal(messages[4].reasoning_content, '复核');
    return completion({ content: '再次确认' }, 'stop');
  });
  const turn = await run();
  assert.equal(turn.finalContent, '已确认');
  assert.match(turn.finalReasoning!, /仅展示/);
  let saved: string | null = null;
  const storage = { getItem: () => saved, setItem: (_key: string, value: string) => { saved = value; } } as Storage;
  assert.ok(commitAgentSessions(() => [{ ...createEmptyAgentSession(), apiHistory: turn.nextApiHistory }], storage));
  assert.equal((await run(loadAgentSessions(storage)[0].apiHistory)).finalContent, '再次确认');
  assert.equal(count, 3);
});

test('空正文 stop 与无工具终轮的纯调用均标为错误，不提交额外工具', async (t) => {
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    count++;
    const message = { content: null, tool_calls: [toolCall(`clock-${count}`)] };
    return completion(message, count === 1 || request.tools === undefined ? 'stop' : 'tool_calls');
  });
  const first = await run();
  assert.ok(first.errorMessage);
  assert.equal(first.toolTraces.length, 0);
  assert.equal(first.nextApiHistory.length, 1);
  const final = await run();
  assert.equal(count, 10);
  assert.equal(final.finalContent, '');
  assert.ok(final.errorMessage);
  assert.equal(final.toolTraces.length, 8);
  assert.equal(final.nextApiHistory.filter((message) => message.role === 'tool').length, 8);
});

test('内置 AI 按 UTF-8 完整 HTTP 信封裁剪，固定上下文超限时不发请求', async () => {
  const configuration = { baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' };
  const messages: AiMessage[] = [{ role: 'system', content: '保留系统约束' }];
  for (let turn = 0; turn < 14; turn++) {
    messages.push({ role: 'user', content: `${turn}：${'问'.repeat(13_500)}` }, { role: 'assistant', content: '答'.repeat(13_500) });
  }
  messages.push({ role: 'user', content: '最近一轮', submittedAt: currentTime });
  const fetcher = (async (_url: unknown, init: RequestInit) => {
    assert.ok(Buffer.byteLength(String(init.body)) <= BUILTIN_CHAT_REQUEST_BYTES);
    const body = JSON.parse(String(init.body));
    assert.equal(body.stream, true);
    assert.equal(body.messages[0].content, messages[0].content);
    assert.ok(body.messages.length < messages.length);
    for (const [index, message] of body.messages.slice(1).entries()) assert.equal(message.role, index % 2 ? 'assistant' : 'user');
    assert.match(body.messages.at(-1).content, /最近一轮[\s\S]+2026-06-15/);
    return completion({ content: '正常' }, 'stop');
  }) as typeof fetch;
  assert.equal((await streamChat(configuration, messages, () => {}, undefined, fetcher)).content, '正常');
  const fixed = { role: 'system' as const, content: 'x' };
  const onlyMessagesBytes = Buffer.byteLength(JSON.stringify([fixed]));
  fixed.content = 'x'.repeat(BUILTIN_CHAT_REQUEST_BYTES - onlyMessagesBytes + 1);
  await assert.rejects(streamChat(configuration, [fixed], () => {}, undefined, async () => {
    assert.fail('超过完整信封上限时不应调用 fetch');
  }), BuiltinChatSizeError);
});

test('星盘扫描省略与显式默认星体采用相同 Worker 和 MCP 预算', async () => {
  const method = 'astrolabe';
  const period = { start: '2025-03-14T00:00:00Z', end: '2025-03-19T12:00:00Z', pageDays: 6, kinds: ['sky_aspect'] };
  for (const bodies of [undefined, DEFAULT_ASTROLABE_PERIOD_BODIES]) {
    const args = { method, input: { question, birth: { ...birth, hour: 14, minute: 30, latitude: 31.2, longitude: 121.5 },
      flow: { reference: { kind: 'year', year: 2025 }, period: { ...period, bodies } } } };
    const response = await request('/api/calculate', args);
    assert.equal(response.status, 422);
    assert.equal((await response.json()).code, 'REMOTE_BUDGET_EXCEEDED');
    assert.equal((await mcp('calculate', args)).code, 'REMOTE_BUDGET_EXCEEDED');
  }
});

test('零可执行方法发现返回恒假 Schema，并在 CLI 变体运行时取交集', async () => {
  const disabled = { ...env, ENABLED_METHODS: 'random-divination' };
  const response = await request('/api/schema', undefined, disabled);
  assert.equal(response.status, 200);
  const { reprompt: schema } = await response.json();
  assert.deepEqual(schema.not, {});
  assert.deepEqual(schema.properties.result.not, {});
  assert.doesNotMatch(JSON.stringify(schema), /"(?:allOf|enum)":\[\]/);
  const invalid = spawnSync(process.execPath, ['scripts/build-cli-variant.mjs', '--methods', 'random-divination'], { encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /random-divination 需要同时包含候选术数/);
  for (const [restriction, expected] of [['tarot,liuren', ['tarot']], ['random-divination,liuren', []]] as const) {
    const cli = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      'globalThis.__MINGYU_CLI_METHODS__ = ["random-divination", "tarot"]; process.argv = [process.execPath, "src/cli.ts", "methods"]; await import("./src/cli.ts");'],
    { env: { ...process.env, ENABLED_METHODS: restriction }, encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(JSON.parse(cli.stdout).methods, expected);
  }
});

test('MCP tools/list 在相同模式与启用集合下复用已导出的 JSON Schema', async (t) => {
  const get = t.mock.method(z.globalRegistry, 'get');
  const list = async (mode: 'full' | 'router', methods: string) => {
    const response = await request(`/mcp?mode=${mode}`, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { ...env, ENABLED_METHODS: methods });
    assert.equal(response.status, 200);
    return (await response.json()).result.tools;
  };
  const first = await list('full', 'tarot,liuyao');
  const exports = get.mock.callCount();
  assert.ok(exports > 0);
  assert.deepEqual(await list('full', 'tarot,liuyao'), first);
  assert.equal(get.mock.callCount(), exports);
  assert.notDeepEqual(await list('router', 'tarot,liuyao'), first);
  assert.deepEqual((await list('full', 'tarot')).map(({ name }: { name: string }) => name), ['tarot', 'reprompt', 'prompt_catalog']);
});

test('摘要保留玄空并列山向、雷诺曼分支和宫位、皇极范围与金口诀将神', async () => {
  const xuankong = await calculate('xuankong', { question, construction: { year: 2024 },
    orientation: { kind: 'degree', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 } });
  const xuan = buildMethodSituationDigest('xuankong', xuankong.data);
  assert.equal(xuan.length, 4);
  for (const label of ['8运 癸山丁向', '8运 丑山未向', '9运 癸山丁向', '9运 丑山未向']) assert.ok(xuan.some((line) => line.includes(label)));
  const digest = async (spread: string, length: number) => {
    const result = await calculate('lenormand', { question, currentTime,
      lenormand: { spread, selectionMode: 'manual', manualCardIds: Array.from({ length }, (_, index) => index + 1) } });
    return buildMethodSituationDigest('lenormand', result.data).join('\n');
  };
  const decision = await digest('decision', 6);
  assert.match(decision, /分支 A：选择A·三叶草 → 选择A走向·船/);
  assert.match(decision, /分支 B：选择B·房子 → 选择B走向·树/);
  assert.doesNotMatch(decision, /中心焦点/);
  const grand = await digest('grandTableau', 36);
  assert.match(grand, /大桌牌阵.*36 张/);
  assert.match(grand, /男士落第28宫/);
  assert.doesNotMatch(grand, /中心焦点/);
  const annual = await calculate('huangji-jingshi', { question, currentTime, huangji: { mode: 'year', year: 2025 } });
  assert.match(buildMethodSituationDigest('huangji-jingshi', annual.data).join('\n'), /泽火革/);
  const range = await calculate('huangji-jingshi', { question, currentTime, huangji: { mode: 'datetime' },
    range: { start: '2026-06-15T03:59:59Z', end: '2026-06-15T04:00:01Z' } });
  const branchDigest = buildMethodSituationDigest('huangji-jingshi', range.data);
  assert.ok(branchDigest.some((line) => line.includes('值年卦')));
  const timedBranches = branchDigest.filter((line) => /^分支 \d+.*时经卦/.test(line));
  assert.equal(timedBranches.length, 2);
  const jin = await calculate('jinkoujue', { question, currentTime });
  assert.match(buildMethodSituationDigest('jinkoujue', jin.data).join('\n'), /将神甲申/);
});
