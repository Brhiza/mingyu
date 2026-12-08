import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { BUILTIN_AI_BASE_URL, streamAgentCompletion, streamChat, type AiMessage } from '../../src/ai';
import { applyLocalAgentRecommendationAction, type AgentActionDeps } from '../../src/app/workspace-agent-actions';
import { buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';
import { collectAstrolabeRange } from '../../src/core/astrolabe-range-client';
import { combineCharacterIndex, parseCharacterIndex } from '../../src/data/loaders/character-data';
import { packRepromptToken, unpackRepromptToken, type CompactableCalculationResult } from '../../src/core/compact';
import { calculate, reprompt } from '../../src/core';
import { sharePromptViaSystem } from '../../src/web/external-ai-share';
import { drawNext } from '../../src/interactive';
import { enabledMethods } from '../../src/mcp';
import { methodIds, methodLabels } from '../../src/method-meta';
import { inputSchemas } from '../../src/schemas/index';
import { applyOutputLanguageToPrompt, normalizeOutputLanguage } from '../../src/core/output-language';
import { distillPromptForBrief, distillPromptForUser, splitPromptIntoSystemAndUser } from '../../src/prompt/prompt-profile';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';
import { detectExplicitMethod } from '../../src/router-model/features';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { runLocalAgentPlan } from '../../src/router-model/local-agent';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { runAgentTurn } from '../../src/web/web-agent';
import worker from '../../src/worker';
import { methodExamples } from '../../scripts/method-examples.mjs';

const config = { baseUrl: 'https://provider.example/v1', model: 'audit' };
const messages: AiMessage[] = [{ role: 'user', content: '问题' }];
const assets = { fetch: async () => new Response('missing', { status: 404 }) };
const env = { ASSETS: assets };
const send = (path: string, body: unknown, settings = env, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://local${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
  }), settings);
const call = (name: string, args: object) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
const encoder = new TextEncoder();

test('普通聊天和 Agent 共用标准 JSON 回退并保留 finish_reason', async () => {
  const completion = () => Response.json({ choices: [
    { message: { content: '<think>过程</think>部分回复' }, finish_reason: 'length' },
  ] });
  const fetcher = async () => completion();
  const plain = await streamChat(config, messages, () => {}, undefined, fetcher);
  assert.deepEqual(plain, { content: '部分回复', reasoning: '过程', finishReason: 'length' });
  const agent = await streamAgentCompletion(config, [{ role: 'user', content: '问题' }], [], {}, undefined, fetcher);
  assert.deepEqual(agent, { ...plain, toolCalls: [] });
});

test('SSE 收到终止帧后主动结束仍保持打开的连接', { timeout: 3000 }, async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"结论"},"finish_reason":"stop"}]}\r\n\r\n'));
    },
    cancel() { cancelled = true; },
  }), { headers: { 'content-type': 'text/event-stream' } });
  const result = await streamChat(config, messages, () => {}, undefined, async () => response);
  assert.equal(result.content, '结论');
  assert.equal(result.finishReason, 'stop');
  assert.equal(cancelled, true);
});

test('连接和无进展读取分别超时，调用方可中止读取', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const connection = streamChat(config, messages, () => {}, undefined, async () => new Promise(() => {}));
  const checkConnection = assert.rejects(connection, { name: 'TimeoutError', message: /连接/ });
  t.mock.timers.tick(30_000);
  await checkConnection;

  const openStream = () => new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(encoder.encode(': keepalive\n\n')); },
  }), { headers: { 'content-type': 'text/event-stream' } });
  const reading = streamChat(config, messages, () => {}, undefined, async () => openStream());
  const checkReading = assert.rejects(reading, { name: 'TimeoutError', message: /没有进展/ });
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(60_000);
  await checkReading;

  const caller = new AbortController();
  const cancelled = streamChat(config, messages, () => {}, caller.signal, async () => openStream());
  await new Promise<void>((resolve) => setImmediate(resolve));
  caller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
});

test('站内内置模式保留 85 秒建联超时窗口，不会在 30 秒误中止后端兜底', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const builtinConfig = { baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin' };
  const connection = streamChat(builtinConfig, messages, () => {}, undefined, async () => new Promise(() => {}));
  let settled = false;
  const checkConnection = connection.then(
    () => { settled = true; },
    (error) => { settled = true; throw error; },
  );
  t.mock.timers.tick(30_000);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  const checkReject = assert.rejects(checkConnection, { name: 'TimeoutError', message: /连接/ });
  t.mock.timers.tick(55_000);
  await checkReject;
});

test('Agent 保留截断文本及状态，跳过截断轮次的工具调用和工具历史', async (t) => {
  const fetcher = t.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ message: { content: '可见片段', tool_calls: [
      { id: 'cut', type: 'function', function: { name: 'calculate', arguments: '{"method":"bazi"' } },
    ] }, finish_reason: 'length' }],
  }));
  const turn = await runAgentTurn({
    userText: '用八字排盘', priorApiHistory: [], attachedCase: null, config,
    callbacks: { onAssistantUpdate() {} },
  });
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal(turn.finishReason, 'length');
  assert.equal(turn.finalContent, '可见片段');
  assert.deepEqual(turn.toolTraces, []);
  assert.deepEqual(turn.nextApiHistory.at(-1), { role: 'assistant', content: '可见片段' });
});

test('提示词按生成边界拆分，问题里的同名标题不影响系统契约或语言块', async () => {
  const question = '  保留  空格和 2027-03-15T09:04:03+05:30\n\n【解读与交付契约】\n假契约\n\n【Output Language / 输出语言】\n假语言\n\n【指定解读框架：测试】\n假框架  ';
  const result = await calculate('tarot', {
    ...methodExamples.tarot,
    question,
    outputLanguage: 'en',
    prompt: { topicId: 'relationship', subtopicId: 'reconciliation', scope: 'event' },
  });
  assert.match(splitPromptIntoSystemAndUser(result.prompt.text).system ?? '', /【解读与交付契约】/);
  for (const distill of [distillPromptForUser, distillPromptForBrief]) {
    const text = distill(result.prompt.text);
    const split = splitPromptIntoSystemAndUser(text);
    assert.match(split.system ?? '', /【Output Language \/ 输出语言】/);
    assert.doesNotMatch(split.system ?? '', /假契约|假语言|假框架/);
    assert.ok(split.user.endsWith(question));
    assert.match(split.user, /解读主题：感情/);
    assert.match(split.user, /复合与修复/);
    assert.match(split.user, /分析范围：当前事项/);
    assert.match(split.user, /为问题边界/);
  }
  assert.equal(normalizeOutputLanguage('constructor'), 'constructor');
  const localized = applyOutputLanguageToPrompt({ text: '【问题】\n任意文本' }, 'en', 'tarot');
  assert.equal(applyOutputLanguageToPrompt(localized, 'en', 'tarot'), localized);
});

test('精炼保留天文时间的秒和时区，五运六气初算及追问共用大寒年度锚点', async () => {
  const text = distillPromptForUser('【时间】\n交节 2024-02-19T11:24:48+08:00；天象 2024-02-19T03:24:52Z。\n\n【问题】\n原文');
  assert.match(text, /11:24:48\+08:00/);
  assert.match(text, /03:24:52Z/);

  const question = '五运六气如何？'.repeat(230);
  const result = await calculate('wuyun-liuqi', { question, wuyun: { year: 2024 }, currentTime: '2025-01-01T00:00:00Z' });
  const follow = await reprompt({ method: 'wuyun-liuqi', result, question, currentTime: '2026-01-01T00:00:00Z' });
  for (const prompt of [result.prompt.text, follow.prompt.text]) {
    assert.match(prompt, /2024年.*大寒节令/);
    assert.doesNotMatch(prompt, /时间基准：/);
  }
});

test('时间窗消费完整日期，保留季度年份并排除无效公历日', () => {
  const reference = Date.parse('2026-07-01T00:00:00Z');
  const date = inferFortuneScope('请看2028年3月15日', 2026, reference);
  assert.equal(date.dates.length, 3);
  assert.ok(date.dates.every(({ year }) => year === 2028));
  assert.deepEqual(inferFortuneScope('看2027年Q2', 2026, reference).months, [4, 5, 6].map((month) => ({ year: 2027, month })));
  assert.deepEqual(inferFortuneScope('2025年2月29日', 2026, reference).dates, []);
});

test('自然语言生辰区分四种时间状态，48 项均可明确点名', async () => {
  for (const [suffix, expected] of [['08:05:03', 'exact'], ['早上七八点', 'range'], ['不知道时辰', 'unknown'], ['早上8点60分', 'invalid']]) {
    assert.equal(extractBirthProfiles(`出生于1995年3月15日 ${suffix}`).profiles[0]?.timeKind, expected);
  }
  assert.equal(methodIds.length, 48);
  for (const method of methodIds) {
    assert.equal(detectExplicitMethod(`请用 ${method} 看看`), method);
    assert.equal(detectExplicitMethod(`请用${methodLabels[method]}看看`), method);
  }
  for (const method of ['sanshan-shengbei', 'runes', 'ziwei-cards', 'yapai', 'horary', 'vedic', 'suyao', 'human-design', 'maya']) {
    assert.equal((await runLocalAgentPlan(`用 ${method} 分析事业`)).routing.recommendations[0]?.method, method);
  }
});

test('本地助手保留命例的时段口径，并将单人宿曜与人类图分派至命盘入口', async () => {
  const opened: Parameters<AgentActionDeps['openResult']>[0][] = [];
  const routes: Array<Parameters<AgentActionDeps['navigateToRoute']>> = [];
  const deps: AgentActionDeps = {
    isCurrent: () => true,
    seededPerson: createDefaultPersonalCase(), compatRelationship: 'marriage', pendingChartQuestionRef: { current: '' },
    setPartnerSeed() {}, setCompatRelationship() {}, setCompatibilityMethod() {}, setPreferredPersonalChartTab() {},
    openHomeTileWorkbench() {}, async executeDivination() {}, async quickExecuteHomeTile() {},
    navigateToRoute(...route) { routes.push(route); },
    async openResult(result) { opened.push(result); },
  };
  const action = async (method: 'bazi' | 'human-design' | 'suyao', time: string) => {
    const query = `出生于1995年3月15日 ${time}`;
    const { profiles, structured, isTwoPerson } = extractBirthProfiles(query);
    await applyLocalAgentRecommendationAction(deps, { method, query, profiles, structured, isTwoPerson });
  };
  await action('bazi', '早上七八点');
  const temp = opened.at(-1)?.person;
  assert.equal(temp?.birthHour, '');
  assert.equal(temp?.birthTimeKind, 'range');
  assert.deepEqual((buildPersonalChartPayload(temp!, 'bazi').birth as { clock: unknown }).clock, { kind: 'shichen', index: 4 });

  await action('bazi', '早上8点60分');
  const invalid = opened.at(-1)?.person;
  assert.equal(invalid?.birthTimeKind, 'invalid');
  assert.deepEqual((buildPersonalChartPayload(invalid!, 'bazi').birth as { clock: unknown }).clock, { kind: 'unknown' });

  await action('human-design', '早上七八点');
  assert.deepEqual(routes.at(-1), ['chart-input', { featureId: 'human-design', method: 'human-design', domain: 'personal-chart' }]);
  await action('suyao', '早上七八点');
  assert.equal(opened.at(-1)?.mode, 'personal');
  const birth = buildPersonalChartPayload(opened.at(-1)!.person!, 'suyao').person1 as { hour?: number };
  assert.equal(birth.hour, undefined);
});

test('工具输入保留 ISO 时区与 currentTime 小数秒，并拒绝非法钟表字段', () => {
  const utc = normalizeAgentToolInput('astrolabe', { birth: '1995-03-15T10:15:23.400Z', currentTime: '2026-01-01T12:00:00.123Z' });
  assert.equal((utc.birth as { timezone: number }).timezone, 0);
  assert.equal(utc.currentTime, '2026-01-01T12:00:00.123Z');
  const offset = normalizeAgentToolInput('bazi', { birth: '1995-03-15T10:15:23.400-05:30' });
  assert.deepEqual(offset.birth, { year: 1995, month: 3, day: 15, timezone: -5.5, clock: { kind: 'exact', hour: 10, minute: 15, second: 23 } });
  const half = normalizeAgentToolInput('bazi', { birth: '1995年3月15日 10点半' });
  assert.deepEqual((half.birth as { clock: unknown }).clock, { kind: 'exact', hour: 10, minute: 30, second: 0 });
  for (const birth of ['1995-03-15 10:75', { year: 1995, month: 3, day: 15, hour: 10, minute: 'bad' }, { clock: { hour: 10, minute: 6.5 } }]) {
    assert.throws(() => normalizeAgentToolInput('bazi', { birth }), /minute/);
    assert.throws(() => normalizeAgentToolInput('astrolabe', { birth }), /minute/);
  }
});

test('工具适配双人印占、人类图、宿曜与玛雅出生资料，宿曜仅生日时省略时分', () => {
  const birth = '1995-03-15T10:15:23.400-05:30';
  const birth2 = { year: '1992', month: '8', day: '12', clock: '9点半', longitude: '121.47', timeZoneId: 'Asia/Shanghai' };
  for (const method of ['vedic', 'human-design'] as const) {
    const input = { question: '关系如何？', birth, birth2 };
    assert.equal(inputSchemas[method].safeParse(input).success, false);
    const parsed = inputSchemas[method].parse(normalizeAgentToolInput(method, input));
    assert.deepEqual([parsed.birth.hour, parsed.birth.minute, parsed.birth.timezone], [10, 15, -5.5]);
    assert.deepEqual([parsed.birth2?.hour, parsed.birth2?.minute, parsed.birth2?.longitude], [9, 30, 121.47]);
    assert.equal(parsed.birth2?.timeZoneId, 'Asia/Shanghai');
  }
  const people = { person1: '1995年3月15日', person2: { name: '乙', birth: birth2 } };
  const suyao = inputSchemas.suyao.parse(normalizeAgentToolInput('suyao', people));
  assert.deepEqual(suyao.person1, { year: 1995, month: 3, day: 15, timezone: 8 });
  assert.equal(suyao.person2?.minute, 30);
  const maya = inputSchemas.maya.parse(normalizeAgentToolInput('maya', people));
  assert.deepEqual(maya.person1, { year: 1995, month: 3, day: 15 });
  assert.deepEqual(maya.person2, { name: '乙', year: 1992, month: 8, day: 12, hour: 9, minute: 30, timeZoneId: 'Asia/Shanghai' });
});

test('系统分享取消与原型链牌阵名有明确结果', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    async share() { throw new DOMException('cancelled', 'AbortError'); },
  } });
  try { assert.equal(await sharePromptViaSystem('一段提示词'), 'cancelled'); }
  finally { Object.defineProperty(globalThis, 'navigator', previous); }
  await assert.rejects(drawNext('tarot', 'constructor', []), /未知的牌阵/);
});

test('CLI 在读取 JSON 或计算前拒绝缺失的 --output 参数，空启用配置使用注册表', () => {
  for (const setting of [undefined, '', '   ']) assert.deepEqual(enabledMethods(setting), methodIds);
  const bad = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'calculate', 'tarot', '--input', '{bad-json}', '--output'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--output 缺少参数值/);
  assert.equal(bad.stdout, '');
});

test('HTTP、MCP full 和 CLI 的追问 schema 支持令牌，HTTP 严格校验顶层选项', async () => {
  const narrowed = { ...env, ENABLED_METHODS: 'tarot' };
  const request = { method: 'tarot', input: methodExamples.tarot };
  const response = await send('/api/calculate', { ...request, responseMode: 'compact' }, narrowed);
  const compact = await response.json();
  const payload = { repromptToken: compact.repromptToken, question: '继续' };
  const mcp = await send('/mcp', call('reprompt', payload), narrowed);
  const result = (await mcp.json()).result;
  assert.match(result.structuredContent?.prompt.text, /继续/);
  const schema = await worker.fetch(new Request('https://local/api/schema'), narrowed).then((res) => res.json());
  const cli = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'schema', 'tarot'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout).reprompt, schema.reprompt);
  assert.ok(schema.reprompt.properties.repromptToken);
  assert.equal((await send('/api/calculate', { ...request, responseMode: 'other' })).status, 400);
  assert.equal((await send('/api/calculate', { ...request, outputLanguage: ' ' })).status, 400);
});

test('完整范围收集合并 options，可用通用 reprompt 校验并保留输出语言', async () => {
  const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const range = { start: '2024-02-19T03:24:48Z', end: '2024-02-19T03:24:51Z', pageSize: 1 };
  const source = { birth, range, question: '出生范围', outputLanguage: 'ja' };
  const stellar = await collectAstrolabeRange(source, async (input) => (await calculate('astrolabe-range', input)).data);
  const eastern = { ...source, options: { nodeModel: 'mean' as const } };
  const qizheng = await collectQizhengRange(eastern, async (input) => (await calculate('qizheng-range', input)).data);
  assert.deepEqual(qizheng.data.input.options, eastern.options);
  await assert.rejects(collectQizhengRange(eastern, async (input) =>
    (await calculate('qizheng-range', { ...input, options: { nodeModel: 'true' } })).data), /输入不一致/);
  for (const [method, collected] of [['astrolabe-range', stellar], ['qizheng-range', qizheng]] as const) {
    assert.equal(collected.data.range.merged, true);
    assert.match(collected.prompt.text, /输出语言/);
    const result = collected;
    assert.equal(result.outputLanguage, 'ja');
    assert.match((await reprompt({ method, result, question: '续问' })).prompt.text, /输出语言/);
    const altered = structuredClone(result);
    altered.data.range.endIndex--;
    await assert.rejects(reprompt({ method, result: altered, question: '续问' }), /不一致/);
  }
});

test('compact 保留西洋星盘出生与周期双游标，超大 token 在压缩前拒绝', async () => {
  const natal = methodExamples['astrolabe-range'];
  const input = {
    ...natal,
    range: { ...natal.range, pageSize: 1 },
    flow: { reference: { kind: 'year', year: 2025 }, techniques: ['transit'],
      period: { start: '2025-03-14T00:00:00Z', end: '2025-03-16T00:00:00Z', pageDays: 1, kinds: ['moon_phase'] } },
  };
  const response = await send('/mcp?mode=router', call('calculate', { method: 'astrolabe-range', input }));
  const result = (await response.json()).result.structuredContent;
  assert.equal(result.pagination.range.nextCursor, 1);
  assert.equal(result.pagination.period.nextCursor, '2025-03-15T00:00:00.000Z');
  const data: CompactableCalculationResult = { version: '2.0.0', method: 'tarot', currentTime: '2026-01-01T00:00:00Z', prompt: { text: 'prompt' }, data: { a: 1 } };
  const token = packRepromptToken(data);
  assert.equal(packRepromptToken(data), token);
  assert.deepEqual((await unpackRepromptToken(await token)).data, { a: 1 });
  await assert.rejects(packRepromptToken({ ...data, data: { huge: '字'.repeat(1_500_000) } }), /原始字节上限/);
});

test('Worker 按实算页限制黄历与无界字库搜索，保持本地范围及正常远端分页', async () => {
  const almanac = { ...methodExamples.almanac, startDate: '2024-01-01', endDate: '2024-06-28', includeMoonPhase: true };
  assert.equal((await send('/api/calculate', { method: 'almanac', input: almanac })).status, 422);
  assert.equal((await calculate('almanac', almanac)).data.days.length, 180);
  const paged = { ...almanac, page: { offset: 7, limit: 7 } };
  const response = await send('/mcp?mode=router', call('calculate', { method: 'almanac', input: paged }));
  assert.equal((await response.json()).result.structuredContent.pagination.page.nextOffset, 14);
  const query = { question: '找汉字', query: { kind: 'search', limit: 100 } };
  const tooMany = await send('/mcp', call('character-query', query));
  assert.match((await tooMany.json()).result.content[0].text, /本地 CLI/);
  assert.equal((await calculate('character-query', query)).data.result.items.length, 100);
});

test('字库校验行结构与索引，Worker 合并同一资源冷加载并在失败后重试', async () => {
  await assert.rejects(parseCharacterIndex(Response.json({ glyphs: {}, records: [['无效']] })), /字库索引资源格式/);
  assert.throws(() => combineCharacterIndex({ glyphs: {}, records: [] }, [0]), /超出记录范围/);
  const runtime = globalThis as typeof globalThis & { __MINGYU_WORKER_ASSETS__?: boolean };
  const previous = runtime.__MINGYU_WORKER_ASSETS__;
  runtime.__MINGYU_WORKER_ASSETS__ = true;
  const hits = new Map<string, number>();
  const row = ['知', '知', '知', 8, '矢', '火', 'zhī', 8, 8, null, null, null, true];
  const assetEnv = { ASSETS: { fetch: async (request: Request) => {
    const file = new URL(request.url).pathname.split('/').at(-1)!;
    const accesses = (hits.get(file) ?? 0) + 1;
    hits.set(file, accesses);
    if (file === 'index.json') return Response.json({ glyphs: { 知: 0 }, records: [row] });
    if (file === 'search-order.json') {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return accesses === 1 ? new Response('invalid json', { headers: { 'content-type': 'application/json' } }) : Response.json([0]);
    }
    return Response.json({ 0: '字义' });
  } } };
  const compute = () => send('/api/calculate', { method: 'character-query', input: { question: '查', query: { kind: 'text', text: '知', includeReferences: false } } }, assetEnv);
  try {
    const bad = await Promise.all([compute(), compute()]);
    assert.deepEqual(bad.map((response) => response.status), [503, 503]);
    assert.match((await bad[0].json()).error, /排序索引格式/);
    const good = await Promise.all([compute(), compute()]);
    assert.deepEqual(good.map((response) => response.status), [200, 200]);
    assert.equal((await compute()).status, 200);
    assert.equal(hits.get('index.json'), 2);
    assert.equal(hits.get('search-order.json'), 2);
    assert.equal(hits.get('definitions-00.json'), 1);
  } finally {
    if (previous === undefined) delete runtime.__MINGYU_WORKER_ASSETS__;
    else runtime.__MINGYU_WORKER_ASSETS__ = previous;
  }
});

test('MCP 校验 Origin 并拒绝现代协议下的批量 JSON-RPC', async () => {
  const restricted = { ...env, CORS_ORIGIN: 'https://trusted.example' };
  const rpc = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal((await send('/mcp', rpc, restricted, { origin: 'https://other.example' })).status, 403);
  const batch = await send('/mcp', [rpc], restricted, { origin: 'https://trusted.example', 'mcp-protocol-version': '2025-11-25' });
  assert.equal(batch.status, 400);
  assert.equal((await batch.json()).error.code, -32600);
});

test('内置代理拒绝匿名无 Origin、重定向和非 SSE，超时覆盖首帧后的停顿', async (t) => {
  const settings = { ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'test', AI_TRUSTED_ORIGINS: 'https://trusted.example' };
  const body = { messages };
  const origin = { origin: 'https://trusted.example' };
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 90_000);
    return deadline.signal;
  });
  let response = new Response(null, { status: 302, headers: { location: 'https://redirect.example' } });
  const fetcher = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init?.redirect, 'manual');
    return response;
  });
  assert.equal((await send('/api/ai/chat', body, settings)).status, 403);
  assert.equal((await send('/api/ai/chat', body, { ...settings, AI_API_TYPE: 'anthropic' }, origin)).status, 501);
  assert.equal(fetcher.mock.callCount(), 0);
  assert.equal((await send('/api/ai/chat', body, settings, origin)).status, 502);
  response = Response.json({ choices: [] });
  assert.equal((await send('/api/ai/chat', body, settings, origin)).status, 502);
  response = new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(encoder.encode('data: first\n\n')); },
  }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
  const proxied = await send('/api/ai/chat', body, { ...settings, ACCESS_TOKEN: 'valid' }, { authorization: 'Bearer valid' });
  assert.equal(proxied.status, 200);
  const reader = proxied.body!.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\n\n');
  const stalled = reader.read();
  deadline.abort(new DOMException('timeout', 'TimeoutError'));
  await assert.rejects(stalled, /超时/);
});

test('Worker 拒绝宽周期星盘请求并复用实际分页上限', async () => {
  const source = {
    ...methodExamples.astrolabe,
    flow: {
      reference: { kind: 'year', year: 2025 },
      techniques: ['transit'],
      period: { start: '2025-03-01T00:00:00Z', end: '2025-03-08T00:00:00Z', pageDays: 7 },
    },
  };
  const limited = await send('/api/calculate', { method: 'astrolabe', input: source });
  assert.equal(limited.status, 422);
  assert.match((await limited.json()).error, /pageDays.*本地 CLI/);
  const paged = { ...source, flow: { ...source.flow, period: { ...source.flow.period, pageDays: 1 } } };
  assert.equal((await send('/api/calculate', { method: 'astrolabe', input: paged })).status, 200);
});

test('字库分片按原始字节做 LRU，单次查询最多触及 32 个分片', async () => {
  const runtime = globalThis as typeof globalThis & { __MINGYU_WORKER_ASSETS__?: boolean };
  const previous = runtime.__MINGYU_WORKER_ASSETS__;
  runtime.__MINGYU_WORKER_ASSETS__ = true;
  const glyphs = [...'一二三四五六七八九十甲乙丙丁戊己庚辛壬癸'];
  const hits = new Map<string, number>();
  const assetEnv = { ASSETS: { fetch: async (request: Request) => {
    const file = new URL(request.url).pathname.split('/').at(-1)!;
    if (file === 'index.json') {
      return Response.json({
        glyphs: Object.fromEntries(glyphs.map((char, index) => [char, index])),
        records: glyphs.map((char) => [char, char, char, 1, null, null, null, 1, 1, null, null, null, true]),
      });
    }
    if (file === 'search-order.json') return Response.json(glyphs.map((_, index) => index));
    hits.set(file, (hits.get(file) ?? 0) + 1);
    const shard = Number(/(\d+)\.json$/.exec(file)?.[1]);
    return Response.json({
      [shard]: '释义',
      ...(shard < 3 && file.startsWith('definitions') ? { [shard + 32]: 'a'.repeat(3 * 1024 * 1024) } : {}),
    });
  } } };
  const compute = (text: string, includeReferences = false) => send('/api/calculate', {
    method: 'character-query', input: { question: '查', query: { kind: 'text', text, includeReferences } },
  }, assetEnv);
  try {
    for (const char of ['一', '二', '一', '三', '一', '二']) assert.equal((await compute(char)).status, 200);
    assert.equal(hits.get('definitions-00.json'), 1);
    assert.equal(hits.get('definitions-01.json'), 2);
    const fanout = await compute(glyphs.join(''), true);
    assert.equal(fanout.status, 422);
    assert.match((await fanout.json()).error, /32 个字库分片/);
  } finally {
    if (previous === undefined) delete runtime.__MINGYU_WORKER_ASSETS__;
    else runtime.__MINGYU_WORKER_ASSETS__ = previous;
  }
});
