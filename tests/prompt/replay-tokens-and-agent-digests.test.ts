import { workerPost } from '../fixtures/worker';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test, describe, type TestContext } from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import {
  BUILTIN_AI_BASE_URL,
  BUILTIN_CHAT_REQUEST_BYTES,
  BuiltinChatSizeError,
  streamChat,
  type AiMessage,
  type AgentApiMessage,
} from '../../src/ai';
import { packRepromptToken, unpackRepromptToken, type CompactableCalculationResult } from '../../src/core/compact';
import { calculate, reprompt } from '../../src/core';
import { runCli } from '../../src/cli-runner';
import { type StaticDatasetName } from '../../src/data/loaders/static-data';
import { localStaticDataset } from '../../src/systems/static-data-local';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest';
import { runAgentTurn } from '../../src/web/web-agent';
import {
  commitAgentSessions,
  createEmptyAgentSession,
  loadAgentSessions,
  AGENT_SESSIONS_STORAGE_KEY,
  type AgentChatSession,
} from '../../src/web/web-agent-storage';
import worker from '../../src/worker';
import { DEFAULT_ASTROLABE_PERIOD_BODIES, REMOTE_COMPACT_BYTES } from '../../src/core/worker-budget';
import { timestampToJulianDay, julianDayToTimestamp } from '../../src/systems/astronomy/ephemeris';
import { solarDayNightArc } from '../../src/systems/astrology/planetary-hour';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { resolveBirthClock } from '../../src/systems/birth-time';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { registerHooks } from 'node:module';
import { WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';

describe("replay tokens and agent digests", () => {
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
      await assert.rejects(packRepromptToken({
        ...result,
        data: { ...result.data, markdown: '替换后的正文'.padEnd(Math.max(64, String(result.data.markdown ?? '').length + 1), '。') },
      }, REMOTE_COMPACT_BYTES),
        /原盘与出生资料或原解读选项不一致，无法签发追问令牌/);
    }
  });

  test('合参 d2 核验重建结果并要求有效的重建版本', async () => {
    const result = await calculate('bazi-ziwei', { question, currentTime, gender: 'female',
      birth: { ...birth, clock: { kind: 'unknown' } } }) as CompactableCalculationResult;
    const token = await packRepromptToken(result, 4096);
    const { rebuildVersion, ...oldRecipe } = readRecipe(token);
    assert.equal(rebuildVersion, 2);
    const restored = await unpackRepromptToken(token);
    assert.deepEqual(JSON.parse(JSON.stringify(restored.data)), JSON.parse(JSON.stringify(result.data)));
    await assert.rejects(unpackRepromptToken(makeRecipeToken(oldRecipe)), /重建版本或资料无效/);
    await assert.rejects(packRepromptToken({ ...result, data: { ...result.data, alignment: {} } }, 4096), /原盘与出生资料或原解读选项不一致，无法签发追问令牌/);
    const exact = await calculate('bazi-ziwei', { question, currentTime, gender: 'female', referenceTime: currentTime,
      birth: { ...birth, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } }) as CompactableCalculationResult;
    const { timing, ...oldCorroboration } = exact.data.corroboration as Record<string, unknown>;
    assert.ok(timing);
    const archived = { ...exact, data: { ...exact.data, corroboration: oldCorroboration } };
    const follow = { method: exact.method, currentTime, question };
    assert.ok((await reprompt({ ...follow, result: exact })).prompt.text.includes(question));
    await assert.rejects(reprompt({ ...follow, result: archived }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
    await assert.rejects(packRepromptToken(archived, 4096), /原盘与出生资料或原解读选项不一致，无法签发追问令牌/);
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
      const expectedCode = result.data.result === wrongTime || result.data.result === range
        ? 'INPUT_VALIDATION_ERROR' : 'REPROMPT_SNAPSHOT_TAMPERED';
      for (const source of [{ method: result.method, result }, { repromptToken: await packRepromptToken(result) }]) {
        const response = await request('/api/prompt', { question, ...source });
        assert.equal(response.status, 400);
        assert.equal((await response.json()).code, expectedCode);
        assert.equal((await mcp('reprompt', { question, ...source })).code, expectedCode);
      }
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
      let stdout = '';
      let stderr = '';
      const status = await runCli(['methods'], {
        availableMethods: ['random-divination', 'tarot'],
        env: { ...process.env, ENABLED_METHODS: restriction },
        stdout: (chunk) => { stdout += chunk; },
        stderr: (chunk) => { stderr += chunk; },
      });
      assert.equal(status, 0, stderr);
      assert.deepEqual(JSON.parse(stdout).methods, expected);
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
});

describe("reprompt time", () => {
  const originalTime = '2020-01-01T00:00:00Z';
  const referenceTime = '2030-06-01T12:34:56+08:00';
  const question = '原问题';

  function isCurrent(value: string, before: number, after: number) {
    const timestamp = Date.parse(value);
    const floorBefore = Math.floor(before / 1000) * 1000;
    assert.ok(Number.isFinite(timestamp) && timestamp % 1000 === 0 && timestamp >= floorBefore && timestamp <= after, `${value} 应在本次调用期间`);
  }

  test('追问使用调用时间或指定参考时间，保留实际牌面、起卦时间和原结果', async () => {
    for (const [method, input] of [
      ['tarot', { tarot: { spread: 'three' } }],
      ['lenormand', { lenormand: { spread: 'three' } }],
      ['liuyao', { liuyao: { method: 'coins' } }],
      ['jinkoujue', { jinkoujue: { method: 'random' } }],
      ['random-divination', { methods: ['tarot'] }],
    ] as const) {
      const saved = JSON.parse(JSON.stringify(await calculate(method, { ...input, question, currentTime: originalTime })));
      const beforeResult = JSON.stringify(saved);
      const before = Date.now();
      const reply = await reprompt({ method, result: saved, question: '继续追问' });
      const after = Date.now();
      isCurrent(reply.currentTime, before, after);
      assert.match(reply.prompt.text, /继续追问/, method);
      if (method === 'liuyao' || method === 'jinkoujue') {
        const beijingClock = new Date(saved.data.timestamp + 480 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
        assert.ok(reply.prompt.text.includes(beijingClock), `${method}: 原起卦/抽牌时间`);
      }
      if (method === 'tarot') assert.equal(saved.data.timestamp, Date.parse(originalTime));
      if (method === 'tarot' || method === 'lenormand') for (const card of saved.data.cards) assert.ok(reply.prompt.text.includes(card.name), method);
      if (method === 'random-divination') for (const card of saved.data.result.data.cards) assert.ok(reply.prompt.text.includes(card.name), method);
      const specified = await reprompt({ method, result: saved, question, currentTime: referenceTime });
      assert.equal(specified.currentTime, referenceTime);
      const original = await reprompt({ method, result: saved, question, currentTime: originalTime });
      assert.equal(original.prompt.text, saved.prompt.text, method);
      assert.equal(JSON.stringify(saved), beforeResult, `${method}: 不修改保存结果`);
    }
  });

  test('HTTP 和 MCP 追问共享参考时间语义，原牌面始终不变', async () => {
    const send = workerPost('tarot');
    const computed = await send('/api/calculate', { method: 'tarot', input: { question, currentTime: originalTime, tarot: { spread: 'three' } } });
    const result: any = await computed.json();
    const args = { method: 'tarot', result, question: '继续问' };
    const before = Date.now();
    const http = await send('/api/prompt', args); assert.equal(http.status, 200);
    const output: any = await http.json(); isCurrent(output.currentTime, before, Date.now());
    const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: { ...args, currentTime: referenceTime } } });
    const mcpOutput: any = await mcp.json();
    assert.equal(mcpOutput.result.structuredContent.currentTime, referenceTime);
    for (const card of result.data.cards) {
      assert.ok(output.prompt.text.includes(card.name));
      assert.ok(mcpOutput.result.structuredContent.prompt.text.includes(card.name));
    }
  });

  describe('reprompt options', () => {
    const now = '2025-01-01T00:00:00Z';
    const question = '原问题';
    const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };

    test('保存的随机和非随机结果会沿用本次提示词选项', async () => {
      const cases = [
        ['tarot', { question, currentTime: now, tarot: { spread: 'three' }, prompt: { topicId: 'relationship', schools: ['rws'] } }],
        ['lenormand', { question, currentTime: now, lenormand: { spread: 'three' }, prompt: { topicId: 'career' } }],
        ['liuyao', { question, currentTime: now, liuyao: { method: 'coins' }, prompt: { topicId: 'career' } }],
        ['qizheng', { question, currentTime: now, birth, prompt: { topicId: 'career', subtopicId: 'job-change' } }],
        ['bazi', { question, currentTime: now, birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 }, prompt: { topic: 'career', schools: ['ziping'] } }],
        ['huangji-jingshi', { question, currentTime: now, huangji: { mode: 'year', year: 2025 }, prompt: { topicId: 'timing' } }],
      ] as const;
      for (const [method, input] of cases) {
        const saved = JSON.parse(JSON.stringify(await calculate(method, input)));
        assert.deepEqual(saved.promptOptions, input.prompt, method);
        const resumed = await reprompt({ method, result: saved, question, currentTime: now });
        assert.equal(resumed.prompt.text, saved.prompt.text, method);
        assert.doesNotMatch(JSON.stringify(saved), /"(?:seed|samples|randomTrace|replay)"/, method);
      }
    });

    test('显式选项覆盖原设置，空对象恢复默认，非法选项不会静默忽略', async () => {
      const saved = await calculate('tarot', { question, currentTime: now, tarot: { spread: 'three' }, prompt: { topicId: 'relationship', schools: ['rws'] } });
      const changed = await reprompt({ method: 'tarot', result: saved, question: '工作？', prompt: { topicId: 'career' } });
      assert.match(changed.prompt.text, /解读主题：事业/);
      assert.doesNotMatch(changed.prompt.text, /解读主题：感情/);
      for (const card of saved.data.cards) assert.ok(changed.prompt.text.includes(card.name));
      const reset = await reprompt({ method: 'tarot', result: saved, question: '新问题', prompt: {} });
      assert.doesNotMatch(reset.prompt.text, /【解读选择】|【解读口径】/);
      await assert.rejects(() => reprompt({ method: 'tarot', result: saved, question, prompt: null }));
      const bad = structuredClone(saved); (bad.promptOptions as any).schools = ['unknown'];
      await assert.rejects(() => reprompt({ method: 'tarot', result: bad, question }));
      const noOptions = await calculate('tarot', { question, currentTime: now, tarot: { spread: 'single' } });
      assert.equal('promptOptions' in noOptions, false);
    });

    test('HTTP 和 MCP 追问沿用保存选项及原牌面', async () => {
      const send = workerPost('tarot');
      const computed = await send('/api/calculate', { method: 'tarot', input: { question, currentTime: now, tarot: { spread: 'three' }, prompt: { topicId: 'relationship' } } });
      assert.equal(computed.status, 200);
      const saved: any = await computed.json();
      const args = { method: 'tarot', result: saved, question: '继续', currentTime: now };
      const http = await send('/api/prompt', args); assert.equal(http.status, 200);
      const a: any = await http.json();
      const mcp = await send('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reprompt', arguments: args } }); assert.equal(mcp.status, 200);
      const b: any = await mcp.json();
      assert.equal(a.prompt.text, b.result.structuredContent.prompt.text);
      assert.match(a.prompt.text, /解读主题：感情/);
      for (const card of saved.data.cards) assert.ok(a.prompt.text.includes(card.name));
    });
  });

  describe('engine reprompt reference time', () => {
    const question = '请复核盘面';
    const currentTime = '2026-06-15T04:00:00Z';
    const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };
    const clock = { kind: 'exact', hour: 14, minute: 30, second: 0 } as const;
    const birth = { year: 1990, month: 5, day: 15, timezone: 8, clock };
    const astroBirth = { year: birth.year, month: birth.month, day: birth.day, timezone: 8,
      hour: clock.hour, minute: clock.minute, second: clock.second, latitude: 31.2, longitude: 121.5 };
    const range = { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z' };

    test('相对流年追问按本轮时间同步正文与顶部锚点，省略时沿用存盘时间', async () => {
      for (const [method, input, pattern] of [
        ['bazi', { birth, gender: 'male' }, '流月[\\s\\S]*?北京{year}-03-01 00:00:00'],
        ['ziwei', { birth, gender: 'male' }, '公历{year}/(?:\\d+–)?3(?:–\\d+)?月'],
        ['astrolabe', { birth: astroBirth }, '推运目标：{year}年3月 小限'],
        ['astrolabe-range', { birth: astroBirth, range }, '推运目标：{year}年3月 小限'],
        ['qizheng', { birth: astroBirth }, '流年[^\\n]+{year}'],
        ['qizheng-range', { birth: astroBirth, range }, '流年[^\\n]+{year}'],
      ] as const) {
        const result = await calculate(method, { ...input, question, currentTime });
        const repromptToken = await packRepromptToken(result);
        for (const year of [2027, 2031, 2041]) {
          const effectiveTime = year === 2027 ? {} : { currentTime: `${year - 1}-06-15T04:00:00Z` };
          const args = { method, question: '请看明年 3 月的事业', ...effectiveTime };
          const { prompt } = await reprompt({ ...args, result });
          assert.doesNotMatch(prompt.text, /【顶部任务锚点】/, method);
          assert.match(prompt.text, new RegExp(pattern.replace('{year}', String(year))), method);
          assert.equal((await reprompt({ ...args, repromptToken })).prompt.text, prompt.text);
        }
      }
    });

    test("奇门终身局置闰以真太阳日核定交节，不随民用时区切换", async () => {
      const base = { year: 2096, month: 6, day: 13, minute: 0, second: 0, timeStandard: 'true-solar', longitude: -180 } as const;
      const a = await calculate('qimen-lifetime', { question, birth: { ...base, hour: 12, timezone: 8 }, juMethod: 'zhirun' });
      const b = await calculate('qimen-lifetime', { question, birth: { ...base, hour: 15, timezone: 11 }, juMethod: 'zhirun' });
      const facts = ({ data: { baseChart } }: typeof a) => [baseChart.ganzhi, baseChart.timeInfo, baseChart.juShu, baseChart.zhiFu, baseChart.zhiShi];
      assert.equal(a.data.basis.birthTimestamp, b.data.basis.birthTimestamp);
      assert.equal(a.data.basis.birthTimestamp, Date.parse('2096-06-13T04:00:00Z'));
      assert.deepEqual(facts(a), facts(b));
      assert.deepEqual(facts(a).slice(2), [9, '天柱', '惊门']);
      assert.equal(a.data.baseChart.timeInfo.juTerm, '夏至');
      await reprompt({ method: 'qimen-lifetime', result: b, question });
    });

    test('高纬短夜的相邻日出日落与星期六第 3 行星时', async () => {
      const currentTime = '2024-07-06T06:00:00Z';
      const jd = timestampToJulianDay(Date.parse(currentTime));
      const arc = solarDayNightArc(embeddedEphemeris, jd, 66.5, 0)!;
      assert.ok(arc.isDay);
      for (const [at, expected] of [[arc.start, '2024-07-06T00:15:47.780Z'], [arc.end, '2024-07-06T23:39:46.020Z']] as const) {
        assert.ok(Math.abs(julianDayToTimestamp(at) - Date.parse(expected)) < 1000);
      }
      const night = solarDayNightArc(embeddedEphemeris, timestampToJulianDay(Date.parse('2024-07-06T00:05:00Z')), 66.5, 0)!;
      assert.equal(night.isDay, false);
      assert.ok((night.end - night.start) * 1440 < 30);
      const result = await calculate('horary', { question, currentTime, horary: { latitude: 66.5, longitude: 0, timezone: 0 } });
      assert.deepEqual([result.data.planetaryHour?.dayRuler, result.data.planetaryHour?.hour, result.data.planetaryHour?.ruler], ['saturn', 3, 'mars']);
      await reprompt({ method: 'horary', result, question });
    });

    test('紫微手动流日与单瞬时的斗君、流月和化忌一致', async () => {
      for (const [leapMonthMode, indices] of [['same', [8, 9]], ['next', [9, 10]], ['split-15', [8, 10]]] as const) {
        const input = { birth, gender: 'male', question, rules: { mutagenSchool: 'quanshu', leapMonthMode } };
        const dailyRange = { startDate: '2023-04-05', endDate: '2023-04-06' };
        const result = await calculate('ziwei', { ...input, dailyRange, currentTime });
        assert.deepEqual(result.data.dailySegments.map(day => day[0].index), indices);
        for (const [i, at] of ['2023-04-05T04:00:00Z', '2023-04-06T04:00:00Z'].entries()) {
          const single = await calculate('ziwei', { ...input, referenceTime: at });
          const daily = single.data.reference.layers.daily;
          const rows = result.data.dailySegments[i];
          const sample = rows.find(s => s.startTimestamp <= Date.parse(at) && s.endTimestamp > Date.parse(at))!;
          assert.deepEqual([sample.index, sample.jiStar], [daily.index, daily.mutagen[3]]);
          let cursor = Date.parse(at) - 12*3600000;
          for (const row of rows) {
            assert.equal(row.startTimestamp, cursor);
            for (const t of [cursor, row.endTimestamp-1000]) {
              const ref = (await calculate('ziwei', { ...input, referenceTime:new Date(t).toISOString() })).data.reference!.layers.daily;
              assert.deepEqual([row.index,row.jiStar],[ref.index,ref.mutagen[3]]);
            }
            cursor = row.endTimestamp;
          }
          assert.equal(cursor, Date.parse(at)+12*3600000);
          assert.ok(result.prompt.text.includes(`${sample.ganZhi}(${sample.natalPalaceName}·忌${sample.jiStar})`));
        }
        assert.match((await reprompt({ method: 'ziwei', result, question })).prompt.text, /按出生地民用日期，依原盘换日、换月和出生下界分段/);
        const stripped = structuredClone(result);
        delete stripped.data.dailySegments;
        await assert.rejects(reprompt({ method: 'ziwei', result: stripped, question }), tampered);
      }
    });

    test('命录保留玛雅闰日当地时分秒，并接受回拨日的未知时辰', async () => {
      const date = { year: 2000, month: 2, day: 29, timeZoneId: 'Asia/Shanghai' };
      const referenceTime = '2025-12-31T16:30:00Z';
      for (const [hour, minute, second, kin] of [[11, 59, 59, 211], [12, 0, 0, 212], [undefined, undefined, undefined, 211]] as const) {
        const exact = hour === undefined ? { kind: 'unknown' } : { kind: 'exact', hour, minute, second };
        const result = await calculate('minglu', { birth: { ...date, clock: exact }, gender: 'male', include: { maya: true }, question, currentTime: referenceTime, ...(hour === undefined ? {} : { referenceTime }) });
        const standalone = await calculate('maya', { person1: { ...date, hour, minute }, question, currentTime: referenceTime });
        assert.equal(result.data.maya.kin, kin);
        if (hour !== undefined) assert.equal(result.data.maya.input.person1.second, second);
        assert.deepEqual(result.data.maya.personalYear, standalone.data.personalYear);
        assert.deepEqual(result.data.maya.natalKinCandidates, standalone.data.natalKinCandidates);
        await reprompt({ method: 'minglu', result, question });
      }
      const ambiguous = await calculate('minglu', { question, currentTime, gender: 'female', include: { all: true },
        birth: { year: 1969, month: 9, day: 30, timeZoneId: 'Pacific/Kwajalein', clock: { kind: 'unknown' } } });
      assert.ok(ambiguous.data.bazi.unknown.segments.length > 1);
      assert.ok(ambiguous.data.ziwei.unknown.candidates.length > 1);
      assert.equal(ambiguous.data.astrolabe, null);
      assert.ok(ambiguous.data.maya);
      assert.ok(ambiguous.data.omitted.some(({ system, reason }: { system: string; reason: string }) => system === '宿曜占星' && reason.includes('当地正午')));
      await reprompt({ method: 'minglu', result: ambiguous, question });
    });

    test('两张马克思盘继承上游对跖警告，隐藏时空盘时仍显示', async () => {
      const person1 = { ...astroBirth, timezone: 0, latitude: 0, longitude: 0 };
      const input = { person1, person2: { ...person1, longitude: 180 }, options: { includeDavison: false, includeMarks: true }, question };
      const result = await calculate('astrolabe-synastry', input);
      assert.equal(result.data.davison, undefined);
      for (const chart of Object.values(result.data.marks)) {
        assert.equal(chart.coordinates.isAntipodalDegenerate, true);
        assert.match(chart.coordinates.warning, /对跖.*四轴与宫位/);
      }
      assert.equal(result.prompt.text.match(/出生地近似对跖/g)?.length, 2);
      const archived = structuredClone(result);
      for (const chart of Object.values(archived.data.marks)) {
        chart.coordinates.isAntipodalDegenerate = false;
        chart.coordinates.warning = null;
      }
      assert.equal((await reprompt({ method: 'astrolabe-synastry', result, question })).prompt.text.match(/出生地近似对跖/g)?.length, 2);
      await assert.rejects(reprompt({ method: 'astrolabe-synastry', result: archived, question }), tampered);
      const near = await calculate('astrolabe-synastry', { ...input, person2: { ...person1, longitude: 179.999999 } });
      assert.ok(Object.values(near.data.marks).every((chart) => !chart.coordinates.isAntipodalDegenerate));
    });

    test('六爻月令死爻获有效明动生扶，证据注明生扶爻位', async () => {
      const result = await calculate('liuyao', { question, currentTime: '2024-06-07T04:00:00Z',
        liuyao: { method: 'manual', yaos: [6, 6, 7, 6, 6, 6] }, prompt: { schools: ['zengshanbuyi'] } });
      const line = result.data.yaosDetail[2];
      assert.deepEqual([line.seasonState, line.isHiddenMove, line.isDayBreak], ['死', true, false]);
      assert.deepEqual(result.data.evidenceAnalysis.lineFacts[2].hiddenMoveBasis, [{ kind: '明动生扶', positions: [1] }]);
      const follow = await reprompt({ method: 'liuyao', result: JSON.parse(JSON.stringify(result)), question });
      assert.match(follow.prompt.text, /第3爻兄弟申月令死，逢日冲暗动（依据：第1爻明动生扶）/);
      assert.doesNotMatch(follow.prompt.text, /第3爻兄弟申旺相逢日冲/);
      for (const [date, position, basis] of [
        ['2024-06-04', 2, { kind: '月令旺相', seasonState: '旺' }],
        ['2024-07-04', 5, { kind: '旬空冲起' }],
      ] as const) {
        const { data } = await calculate('liuyao', { question, currentTime: `${date}T04:00:00Z`,
          liuyao: { method: 'manual', yaos: [8, 8, 8, 8, 8, 8] } });
        assert.deepEqual(data.evidenceAnalysis.lineFacts[position - 1].hiddenMoveBasis, [basis]);
      }
    });

    test('IANA 历史带秒偏移保留准确瞬时，奇门晚子时按当地秒界换日', async () => {
      const local = { year: 1900, month: 1, day: 15, hour: 23, minute: 0, second: 0 };
      for (const [timeZoneId, utc, offsetSeconds] of [
        ['Asia/Shanghai', '1900-01-15T14:54:17Z', 29143],
        ['Asia/Kolkata', '1900-01-15T17:38:50Z', 19270],
        ['Europe/Paris', '1900-01-15T22:50:39Z', 561],
      ] as const) {
        const resolved = resolveBirthClock({ ...local, timeZoneId });
        assert.equal(resolved.utcTimestamp, Date.parse(utc));
        assert.equal(Math.round(resolved.timezone * 3600), offsetSeconds);
        const result = await calculate('qimen-lifetime', { question, birth: { ...local, timeZoneId }, juMethod: 'zhirun' });
        assert.equal(result.data.basis.birthTimestamp, Date.parse(utc));
        assert.equal(result.data.baseChart.ganzhi.day, '己丑');
        assert.equal(result.data.baseChart.timestamp, Date.parse(utc));
        await reprompt({ method: 'qimen-lifetime', result, question });
      }
      const early = await calculateLifetime({ birth: { ...local, hour: 22, minute: 59, second: 59, timeZoneId: 'Asia/Shanghai' }, juMethod: 'zhirun' });
      assert.equal(early.basis.birthTimestamp, Date.parse('1900-01-15T14:54:16Z'));
      assert.equal(early.baseChart.ganzhi.day, '戊子');
      assert.throws(() => resolveBirthClock({ ...local, timezone: 29143 / 3600 }), /整分钟/);
    });

    test('八字、紫微隐式周锚点绑定原计算时间，拒绝置换另一周或剥去锚点后置换', async () => {
      for (const method of ['bazi', 'ziwei'] as const) {
        const input = { birth, gender: 'male', dailyRange: { preset: 'week' }, question };
        const original = await calculate(method, { ...input, currentTime });
        const other = await calculate(method, { ...input, currentTime: '2026-07-06T04:00:00Z' });
        assert.equal(original.data.dailyRange.anchorDate, '2026-06-15');
        const follow = (result: typeof original) => reprompt({ method, result, question, currentTime: '2040-07-06T04:00:00Z' });
        assert.match((await follow(original)).prompt.text, /2026-06-15 至 2026-06-21/);
        const swapped = structuredClone(original);
        swapped.data.dailyRange = other.data.dailyRange;
        await assert.rejects(() => follow(swapped), tampered);
        delete swapped.data.dailyRange.anchorDate;
        delete swapped.data.dailySamples;
        await assert.rejects(() => follow(swapped), tampered);
        const incomplete = structuredClone(original);
        delete incomplete.data.dailyRange.anchorDate;
        delete incomplete.data.dailySamples;
        await assert.rejects(() => follow(incomplete), tampered);
      }
    });
  });

  describe('divination snapshot time and ai', () => {
    const currentTime = '2026-06-15T04:00:00Z';
    const question = '请看今天的工作';

    const config = { baseUrl: 'https://reasoner.example/v1', model: 'deepseek-reasoner' };
    const call = {
      id: 'chart', type: 'function' as const,
      function: { name: 'calculate', arguments: JSON.stringify({ method: 'xiaoliuren', input: { question, currentTime } }) },
    };
    const complete = (message: object, finish_reason = 'stop') => Response.json({ choices: [{ message, finish_reason }] });
    const run = (priorApiHistory: AgentApiMessage[] = []) => runAgentTurn({
      userText: question, priorApiHistory, attachedCase: null, config, callbacks: { onAssistantUpdate() {} },
    });

    function assertToolHistory(history: AgentApiMessage[]) {
      assert.deepEqual(history.map(({ role }) => role), ['user', 'assistant', 'tool', 'assistant']);
      assert.deepEqual(history[1], { role: 'assistant', content: null, reasoning_content: '先排盘', tool_calls: [call] });
      assert.equal(history[2].role, 'tool');
      assert.equal(history[2].tool_call_id, call.id);
      assert.equal(JSON.parse(history[2].content).method, 'xiaoliuren');
      assert.deepEqual(history[3], { role: 'assistant', content: '', reasoning_content: '继续复核' });
    }

    test('SSE 只返回推理后 stop，保留成功工具组与推理并标记正文失败', async (t) => {
      const outbound: AgentApiMessage[][] = [];
      t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        outbound.push(JSON.parse(String(init.body)).messages);
        if (outbound.length === 1) return complete({ content: null, reasoning_content: '先排盘', tool_calls: [call] }, 'tool_calls');
        if (outbound.length === 2) return new Response(
          'data: {"choices":[{"delta":{"content":null,"reasoning_content":"继续"},"finish_reason":null}]}\n\n' +
          'data: {"choices":[{"delta":{"reasoning_content":"复核"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } },
        );
        return complete({ content: '复核已完成' });
      });
      const result = await run();
      assert.equal(result.finalContent, '');
      assert.equal(result.finalReasoning, '先排盘继续复核');
      assert.equal(result.finishReason, 'stop');
      assert.equal(result.errorMessage, '模型未返回最终回复正文。');
      assert.equal(result.toolTraces[0]?.status, 'success');
      assertToolHistory(result.nextApiHistory);
      const prefix = '\x1emingyu:agent-turn:v1:';
      const persisted = result.nextApiHistory[0].content;
      assert.ok(typeof persisted === 'string' && persisted.startsWith(prefix));
      assert.deepEqual(JSON.parse(persisted.slice(prefix.length)), { text: question, attachedCaseIds: [] });
      assert.equal((await run(result.nextApiHistory)).finalContent, '复核已完成');
      assert.deepEqual(outbound[2].slice(1, -1), [
        { role: 'user', content: question }, ...result.nextApiHistory.slice(1),
      ]);
    });

    test('达到工具轮数上限时，纯推理终轮也保留全部成功工具组', async (t) => {
      let index = 0;
      t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        const { tools } = JSON.parse(String(init.body));
        return tools ? complete({ content: null, tool_calls: [{
          id: `clock-${++index}`, type: 'function', function: { name: 'get_current_time', arguments: '{}' },
        }] }, 'tool_calls') : complete({ content: null, reasoning_content: '终轮复核' });
      });
      const result = await run();
      assert.ok(index > 0);
      assert.equal(result.nextApiHistory.filter(({ role }) => role === 'tool').length, index);
      assert.ok(result.toolTraces.every(({ status }) => status === 'success'));
      assert.equal(result.errorMessage, '模型未返回最终回复正文。');
      assert.equal(result.finalReasoning, '终轮复核');
      assert.deepEqual(result.nextApiHistory.at(-1), { role: 'assistant', content: '', reasoning_content: '终轮复核' });
    });

    test('普通聊天仍拒绝没有正文的 stop', async () => {
      await assert.rejects(streamChat(config, [{ role: 'user', content: question }], () => {}, undefined,
        async () => complete({ content: null, reasoning_content: '只有推理' })), /模型未返回文本内容/);
    });

    function installWindow(t: TestContext, initial: AgentChatSession[]) {
      const values = new Map([
        [AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(initial)],
        [WEB_AI_STORAGE_KEYS.baseUrl, config.baseUrl],
        [WEB_AI_STORAGE_KEYS.model, config.model],
      ]);
      let quotaFailures = 0;
      let locked = false;
      const notices: string[] = [];
      const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem(key: string, value: string) {
          if (key === AGENT_SESSIONS_STORAGE_KEY) {
            assert.ok(locked, '会话写入应持有写锁');
            if (quotaFailures > 0) {
              quotaFailures--;
              throw new DOMException('storage is full', 'QuotaExceededError');
            }
          }
          values.set(key, value);
        },
      };
      const window = Object.assign(new EventTarget(), { localStorage: storage });
      window.addEventListener('mingyu:toast', (event) => {
        notices.push((event as CustomEvent<{ message: string }>).detail.message);
      });
      for (const [name, value] of Object.entries({
        window,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
        navigator: { locks: { async request<T>(key: string, write: () => T) {
          assert.equal(key, AGENT_SESSIONS_STORAGE_KEY);
          assert.equal(locked, false);
          locked = true;
          try { return write(); } finally { locked = false; }
        } } },
      })) {
        const original = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, value });
        t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name));
      }
      return {
        notices,
        failNextWrites(count: number) { quotaFailures = count; },
        stored: loadAgentSessions,
        externalWrite(sessions: AgentChatSession[], emit = true) {
          values.set(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
          if (emit) window.dispatchEvent(Object.assign(new Event('storage'), { key: AGENT_SESSIONS_STORAGE_KEY }));
        },
      };
    }

    // Use the hook's real persistence and model code in Node without a React renderer.
    function mockHookRenderer(t: TestContext) {
      let index = 0;
      const slots: unknown[] = [];
      const effects: Array<() => void> = [];
      const cleanups: Array<() => void> = [];
      const slot = <T>(get: () => T): T => {
        const key = index++;
        if (!(key in slots)) slots[key] = get();
        return slots[key] as T;
      };
      const memo = <T>(get: () => T, deps: unknown[]): T => {
        const entry = slot(() => ({ value: get(), deps }));
        if (deps.some((dep, i) => !Object.is(dep, entry.deps[i]))) Object.assign(entry, { value: get(), deps });
        return entry.value;
      };
      const hooks = {
        useState<T>(initial: T | (() => T)) {
          const key = index;
          return [slot(() => typeof initial === 'function' ? (initial as () => T)() : initial),
            (value: T) => { slots[key] = value; }];
        },
        useRef: <T>(current: T) => slot(() => ({ current })),
        useMemo: memo,
        useCallback: <T>(fn: T, deps: unknown[]) => memo(() => fn, deps),
        useEffect(effect: () => void | (() => void), deps: unknown[]) {
          memo(() => effects.push(() => {
            const cleanup = effect();
            if (cleanup) cleanups.push(cleanup);
          }), deps);
        },
      };
      const bridge = Object.assign(globalThis, { r4AgentTestHooks: hooks });
      const loader = registerHooks({
        resolve(specifier, context, next) {
          if (specifier === 'react' && context.parentURL?.includes('/useAgentChat.ts')) {
            const source = Object.keys(hooks).map((key) => `export const ${key} = globalThis.r4AgentTestHooks.${key};`).join('\n');
            return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
          }
          return next(specifier, context);
        },
      });
      t.after(() => {
        loader.deregister();
        Reflect.deleteProperty(bridge, 'r4AgentTestHooks');
      });
      return {
        render<T>(draw: () => T) {
          index = 0;
          const result = draw();
          for (const effect of effects.splice(0)) effect();
          return result;
        },
        reset() {
          for (const cleanup of cleanups.splice(0)) cleanup();
          slots.length = 0;
        },
      };
    }

    test('Agent Hook 持久化保留整轮消息，尊重其他标签页删除', async (t) => {
      const renderer = mockHookRenderer(t);
      const { useAgentChat } = await import('../../src/app/hooks/useAgentChat');
      const view = (id?: string) => renderer.render(() => useAgentChat({
        initialChatSessionId: id, activeRoute: 'home', activeDomainHint: 'home', personalCases: [],
      }));
      const prepare = (child: TestContext, initial: AgentChatSession[]) => {
        const browser = installWindow(child, initial);
        child.after(renderer.reset);
        view(initial[0]?.id);
        return browser;
      };

      await t.test('首写配额失败，终写补齐用户、错误回复、推理与工具 API 历史', async (t) => {
        const session = createEmptyAgentSession();
        const other = createEmptyAgentSession();
        const browser = prepare(t, [session]);
        browser.failNextWrites(1);
        let count = 0;
        t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
          const { messages } = JSON.parse(String(init.body)) as { messages: AgentApiMessage[] };
          if (++count === 1) {
            assert.equal(browser.stored()[0].messages.length, 0);
            browser.externalWrite([session, other]);
            assert.equal(view().agentSessionsRef.current[0].messages.length, 2);
            return complete({ content: null, reasoning_content: '先排盘', tool_calls: [call] }, 'tool_calls');
          }
          if (count === 2) return complete({ content: null, reasoning_content: '继续复核' });
          assertToolHistory(messages.slice(1, -1));
          return complete({ content: '正常追问' });
        });
        await view().handleAgentSendMessage(question);
        assert.equal(count, 2);
        const stored = browser.stored();
        assert.deepEqual(stored.map(({ id }) => id), [session.id, other.id]);
        assert.deepEqual(stored[0].messages.map(({ role, content }) => [role, content]), [['user', question], ['assistant', '']]);
        assert.equal(stored[0].messages[1].status, 'error');
        assert.equal(stored[0].messages[1].errorMessage, '模型未返回最终回复正文。');
        assert.equal(stored[0].messages[1].reasoning, '先排盘继续复核');
        assert.equal(stored[0].messages[1].toolTraces?.[0].status, 'success');
        assertToolHistory(stored[0].apiHistory);
        assert.deepEqual(browser.notices, []);
        await view().handleAgentSendMessage('追问');
        assert.equal(count, 3);
        assert.equal(browser.stored()[0].messages.at(-1)?.content, '正常追问');
      });

      await t.test('两次写入都超配额时在内存保留完整新会话，并可在后续对话补写', async (t) => {
        const browser = prepare(t, []);
        browser.failNextWrites(2);
        let count = 0;
        t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
          const { messages } = JSON.parse(String(init.body));
          if (++count === 1) return complete({ content: '第一轮完整正文', reasoning_content: '第一轮推理' });
          assert.deepEqual(messages.slice(1).map(({ content }: AgentApiMessage) => content),
            [question, '第一轮完整正文', '继续问']);
          return complete({ content: '第二轮完整正文' });
        });
        await view().handleAgentSendMessage(question);
        assert.deepEqual(browser.stored(), []);
        browser.externalWrite([]);
        const pending = view().activeAgentSession!;
        assert.deepEqual(pending.messages.map(({ content }) => content), [question, '第一轮完整正文']);
        assert.equal(pending.messages[1].status, 'done');
        assert.equal(pending.apiHistory.length, 2);
        assert.match(browser.notices[0], /暂未保存到浏览器.*仍保留本轮内容/);
        await view().handleAgentSendMessage('继续问');
        assert.equal(count, 2);
        const [stored] = browser.stored();
        assert.deepEqual(stored.messages.map(({ content }) => content), [question, '第一轮完整正文', '继续问', '第二轮完整正文']);
        assert.equal(stored.apiHistoryTurnIds?.length, 2);
      });

      for (const deletion of ['首写失败后删除会话', '首写成功后删除回复占位', '首写成功后删除用户消息']) {
        await t.test(deletion + '，终写不恢复被删除内容', async (t) => {
          const session = createEmptyAgentSession();
          const other = createEmptyAgentSession();
          const browser = prepare(t, [session, other]);
          if (deletion.includes('首写失败')) browser.failNextWrites(1);
          const removeSession = deletion.includes('删除会话');
          const removeUser = deletion.includes('删除用户');
          t.mock.method(globalThis, 'fetch', async () => {
            const [current] = browser.stored();
            browser.externalWrite(removeSession ? [other] : [
              { ...current, messages: current.messages.filter(({ role }) => role !== (removeUser ? 'user' : 'assistant')) }, other,
            ], removeSession);
            return complete({ content: '迟到的回答' });
          });
          await view().handleAgentSendMessage(question);
          const stored = browser.stored();
          const current = stored.find(({ id }) => id === session.id);
          assert.deepEqual(stored.map(({ id }) => id), removeSession ? [other.id] : [session.id, other.id]);
          if (!removeSession) {
            assert.deepEqual(current?.messages.map(({ role }) => role), [removeUser ? 'assistant' : 'user']);
            assert.deepEqual(current?.apiHistory, []);
          }
          assert.ok(view().agentSessions.every(({ messages }) => messages.every(({ content }) => content !== '迟到的回答')));
          assert.deepEqual(browser.notices, []);
        });
      }
    });
  });
});
