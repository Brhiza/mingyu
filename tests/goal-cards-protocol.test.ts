import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { buildStandaloneCli } from '../scripts/build-skill-package.mjs';
import { generateOpenApiDocument } from '../scripts/generate-openapi';
import { methodExamples } from '../scripts/method-examples.mjs';
import { calculate, reprompt, type Method } from '../src/core';
import { methodIds } from '../src/schema';
import worker from '../src/worker';

const currentTime = '2026-06-15T04:00:00.000Z';
const question = '请分析已记录的资料';
const later = '2026-06-16T04:00:00.000Z';
const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
const service = 'https://mingyu.example';
const openapi = generateOpenApiDocument(service);
const validator = new AjvJsonSchemaValidator();

function jsonValidator(schema: Parameters<typeof validator.getValidator>[0]) {
  // OpenAPI 3.1's dialect declaration is unnecessary for the keywords used by these request schemas.
  const { $schema, ...keywords } = schema;
  return validator.getValidator(keywords);
}

function post(path: string, body: unknown, config: Parameters<typeof worker.fetch>[1] = env) {
  return worker.fetch(new Request(service + path, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body),
  }), config);
}

async function mcp(mode: 'router' | 'full', name: string, args: unknown) {
  const response = await post(`/mcp?mode=${mode}`, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.ok(body.result, JSON.stringify(body));
  return body.result;
}

let cliDirectory: string | undefined;
after(() => {
  if (cliDirectory) rmSync(cliDirectory, { recursive: true, force: true });
});

function cli(args: string[], input?: unknown) {
  const sourceCli = process.env.MINGYU_TEST_SOURCE_CLI === '1';
  if (!sourceCli && !cliDirectory) {
    cliDirectory = mkdtempSync(join(tmpdir(), 'mingyu-goal-cards-cli-'));
    writeFileSync(join(cliDirectory, 'mingyu.mjs'), buildStandaloneCli(fileURLToPath(new URL('..', import.meta.url))));
  }
  const entry = sourceCli
    ? ['--import', 'tsx', fileURLToPath(new URL('../src/cli.ts', import.meta.url))]
    : [join(cliDirectory!, 'mingyu.mjs')];
  const result = spawnSync(process.execPath, [...entry, ...args], {
    input: input === undefined ? '' : JSON.stringify(input), encoding: 'utf8',
    env: { ...process.env, ENABLED_METHODS: '' }, timeout: 45_000,
  });
  assert.ifError(result.error);
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  return { status: result.status, output: JSON.parse(result.status === 0 ? result.stdout : result.stderr) };
}

const deck = Array.from({ length: 32 }, (_, i) => i + 1);
const zeroRound = [31, 10, 7, 12, 18, 19, 9, 30, 21, 5, 23, 15, 4, 11, 20, 22, 26, 28, 25, 1, 6, 32, 2, 14, 29, 27, 3, 8, 24, 16, 13, 17];
const overlapRound = [15, 27, 16, ...deck.filter((id) => ![15, 27, 16].includes(id))];

function classicalInput(firstRound: number[]) {
  return { question, currentTime, yapai: { spread: 'classical-full', manualTileIds: [...firstRound, ...deck, ...deck] } };
}

test('牙牌重叠候选独立计开，96 张盘面可逐轮往返', async () => {
  const result = await calculate('yapai', classicalInput(overlapRound));
  const first = result.data.groups[0].result;
  assert.equal(first.kind, 'round');
  if (first.kind !== 'round') assert.fail('缺少首轮');
  assert.deepEqual(first.sets[0], { positions: [1, 2, 3], tileIds: [15, 27, 16], nameZh: '正快', openings: 1 });
  const saved = JSON.parse(JSON.stringify(result));
  assert.deepEqual(saved.data.tiles.map(({ id }: { id: number }) => id), [...overlapRound, ...deck, ...deck]);
  for (const { result: round } of saved.data.groups) {
    const positions = round.sets.flatMap((set: { positions: number[] }) => set.positions).concat(round.unmatchedPositions);
    assert.deepEqual(positions.sort((a: number, b: number) => a - b), deck);
  }
  const followup = await reprompt({ method: 'yapai', result: saved, question, currentTime: later });
  assert.match(followup.prompt.text, /ID 15、27、16.*正快，1 开/);
  assert.match(followup.prompt.text, /2026-06-15T04:00:00.000Z/);
});

test('牙牌零开保留首轮状态与原始顺序，旧版整排快照仍可追问', async () => {
  const result = await calculate('yapai', classicalInput(zeroRound));
  const classical = result.data.classical;
  assert.equal(classical?.ruleVersion, 'yapai-classical-full-v2');
  assert.match(classical?.tieBreak ?? '', /先筛选.*同分先双牌/);
  assert.deepEqual(classical?.rounds, [
    { round: 1, openings: 0, grade: '下下', zeroOpening: true },
    { round: 2, openings: 46, grade: '上上', zeroOpening: false },
    { round: 3, openings: 46, grade: '上上', zeroOpening: false },
  ]);
  assert.equal(classical?.totalOpenings, 92);
  assert.match(result.summary.lines[0], /第1轮 0 开（零开，另行处理.*第2轮 46 开.*第3轮 46 开/);
  assert.equal(result.summary.lines[1], '三轮合计 92 开（辅助统计）');

  const rule = '每轮从左向右，同一起位取开数较高的相邻双牌或三牌副，同分先取双牌；已计开的牌不重复使用。逐轮分级，三轮合计另按同一阈值展示。';
  const { integrity: _integrity, ...snapshot } = result.data;
  const legacy = {
    ...snapshot,
    groups: snapshot.groups.map((group) => ({ ...group, result: { ...group.result, meaningZh: rule } })),
    classical: { rule, totalOpenings: 92, grade: '上上' },
  };
  const { createHash } = await import('node:crypto');
  const saved = { ...result, data: { ...legacy, integrity: createHash('sha256').update(JSON.stringify(legacy)).digest('hex') } };
  const followup = await reprompt({ method: 'yapai', result: JSON.parse(JSON.stringify(saved)), question });
  assert.match(followup.prompt.text, /第1轮 0 开（零开，另行处理/);
  assert.doesNotMatch(followup.prompt.text, /合计 92 开（上上）/);
});

test('同一计算输入经 Worker、MCP Router/Full、CLI 与 OpenAPI 判定一致', async (t) => {
  const astro = { ...methodExamples.astrolabe, currentTime };
  const bazi = { ...methodExamples.bazi, currentTime };
  const cases: { name: string; method: Method; input: Record<string, unknown>; valid: boolean }[] = [
    { name: '手工塔罗', method: 'tarot', input: { ...methodExamples.tarot, currentTime }, valid: true },
    { name: '八字保留未知时刻', method: 'bazi', input: { ...bazi, referenceTime: undefined, birth: { ...bazi.birth, clock: { kind: 'unknown' } } }, valid: true },
    { name: '显式农历八字', method: 'bazi', input: { ...bazi, birth: { ...bazi.birth, calendar: 'lunar' } }, valid: true },
    { name: '农历字符串', method: 'astrolabe', input: { ...astro, birth: '农历 1990-01-01 14:00' }, valid: false },
    { name: '阴历字符串', method: 'bazi', input: { ...bazi, birth: '阴历 1990-01-01 14:00' }, valid: false },
    { name: '星盘未知时刻', method: 'astrolabe', input: { ...astro, birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' } } }, valid: false },
    { name: '显式非字符串问题', method: 'tarot', input: { ...methodExamples.tarot, question: 123 }, valid: false },
    { name: '显式空白必填问题', method: 'almanac', input: { ...methodExamples.almanac, question: '  ' }, valid: false },
  ];
  for (const { name, method, input, valid } of cases) await t.test(name, async () => {
    assert.equal(jsonValidator(openapi['x-mingyu-method-schemas'][method])(input).valid, valid);
    const http = await post('/api/calculate', { method, input });
    assert.equal(http.status, valid ? 200 : 400);
    assert.equal(http.headers.get('cache-control'), 'no-store');
    const [router, full] = await Promise.all([
      mcp('router', 'calculate', { method, input, responseMode: 'full' }),
      mcp('full', method, input),
    ]);
    const local = cli(['calculate', method], input);
    assert.equal(local.status, valid ? 0 : 1);
    assert.equal(router.isError === true, !valid);
    assert.equal(full.isError === true, !valid);
    if (valid) {
      const httpResult = await http.json();
      assert.deepEqual(router.structuredContent.data, httpResult.data);
      assert.deepEqual(full.structuredContent.data, httpResult.data);
      assert.deepEqual(local.output.data, httpResult.data);
    } else if (name.includes('历字符串')) {
      assert.match(router.content[0].text, /公历.*calendar/);
      assert.match(local.output.error, /公历.*calendar/);
    }
  });
});

test('紧凑令牌与完整盘追问跨端一致，空令牌和双来源均被拒绝', async () => {
  const input = { ...methodExamples.tarot, currentTime };
  const result = await (await post('/api/calculate', { method: 'tarot', input })).json();
  const compact = await (await post('/api/calculate', { method: 'tarot', input, responseMode: 'compact' })).json();
  const common = { question, currentTime: later };
  const token = { repromptToken: compact.repromptToken, ...common };
  const full = { method: 'tarot', result, ...common };
  const validate = jsonValidator(openapi.components.schemas.RepromptRequest);
  for (const [payload, valid] of [[token, true], [full, true], [{ ...token, result }, false], [{ ...token, repromptToken: '' }, false], [common, false]] as const) {
    assert.equal(validate(payload).valid, valid);
    const http = await post('/api/prompt', payload);
    assert.equal(http.status, valid ? 200 : 400);
    assert.equal(http.headers.get('cache-control'), 'no-store');
    const router = await mcp('router', 'reprompt', payload);
    const direct = await mcp('full', 'reprompt', payload);
    const local = cli(['reprompt'], payload);
    assert.equal(local.status, valid ? 0 : 1);
    assert.equal(router.isError === true, !valid);
    assert.equal(direct.isError === true, !valid);
    if (valid) {
      const expected = await http.json();
      assert.deepEqual(router.structuredContent, expected);
      assert.deepEqual(direct.structuredContent, expected);
      assert.deepEqual(local.output, expected);
    }
  }
  const mismatch = { ...token, method: 'lenormand' };
  assert.equal(validate(mismatch).valid, true); // The opaque token's contents are checked at runtime.
  assert.equal((await post('/api/prompt', mismatch)).status, 400);
  assert.equal((await mcp('router', 'reprompt', mismatch)).isError, true);
  assert.equal((await mcp('full', 'reprompt', mismatch)).isError, true);
  assert.match(cli(['reprompt', '--method', 'lenormand'], token).output.error, /令牌.*术数不一致/);
  assert.match(cli(['reprompt', '--result', JSON.stringify(result), '--token', token.repromptToken, '--question', question]).output.error, /来源冲突/);
  assert.match(cli(['reprompt', '--question', '覆盖问题'], token).output.error, /question.*一致/);
  const local = cli(['reprompt', 'tarot', '--question', question], { repromptToken: token.repromptToken, currentTime: later });
  assert.equal(local.status, 0);
  assert.match(local.output.prompt.text, new RegExp(question));
});

test('玄空与住宅保留最近甲子流时换遁，完整盘和紧凑令牌均可追问', async () => {
  for (const method of ['xuankong', 'residential'] as const) {
    const input = {
      ...methodExamples[method], question, currentTime, hourDunMode: 'nearest-jiazi',
      flow: { kind: 'date', year: 2026, month: 6, day: 15, hour: 12 },
    };
    const result = await calculate(method, input);
    assert.equal(result.data.input.hourDunMode, 'nearest-jiazi');
    const full = await post('/api/prompt', { method, result, question });
    assert.equal(full.status, 200, await full.clone().text());
    const compact = await (await post('/api/calculate', { method, input, responseMode: 'compact' })).json();
    const followup = await mcp('router', 'reprompt', { repromptToken: compact.repromptToken, question });
    assert.match(followup.structuredContent.prompt.text, /甲子/);
  }
});

test('塔罗只读规范正逆位，雷诺曼核对抽牌时间，卢恩返回结构与资料一致性错误', async () => {
  const tarot = await calculate('tarot', { ...methodExamples.tarot, currentTime });
  const extraOrientation = JSON.parse(JSON.stringify(tarot));
  extraOrientation.data.cards[0].orientation = 'reversed';
  const body = { method: 'tarot', question, currentTime: later };
  assert.deepEqual(await reprompt({ ...body, result: extraOrientation }), await reprompt({ ...body, result: tarot }));
  extraOrientation.data.cards[0].reversed = true;
  assert.equal((await post('/api/prompt', { ...body, result: extraOrientation })).status, 400);

  const lenormand = await calculate('lenormand', { ...methodExamples.lenormand, currentTime });
  const followup = { method: 'lenormand', result: lenormand, question, currentTime: later };
  assert.equal((await post('/api/prompt', followup)).status, 200);
  for (const timestamp of [null, 1.5, 9e15, Date.parse(later), undefined]) {
    const result = { ...lenormand, data: { ...lenormand.data, timestamp } };
    const response = await post('/api/prompt', { ...followup, result });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /雷诺曼抽牌时间戳/);
  }
  const runes = await calculate('runes', { ...methodExamples.runes, currentTime });
  const result = { ...runes, data: { ...runes.data, timestamp: Date.parse(later) } };
  const rejected = await post('/api/prompt', { method: 'runes', result, question });
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /结构与资料一致性校验失败/);
});

test('紫微抉择阵按语义连边，比和用无向符号', async () => {
  const result = await calculate('ziwei-cards', {
    question, currentTime,
    ziweiCards: { spread: 'decision', manualCardIds: ['ziwei', 'tianfu', 'taiyang', 'tianji', 'wuqu'] },
  });
  const edge = (first: string, second: string) => [first, second].sort().join(' / ');
  const { links } = result.data.elementFlow;
  assert.deepEqual(new Set(links.map(({ from, to }) => edge(from, to))), new Set([
    edge('决策核心', '甲案机会'), edge('决策核心', '乙案机会'), edge('甲案机会', '甲案代价'),
    edge('乙案机会', '乙案代价'), edge('甲案机会', '乙案机会'), edge('甲案代价', '乙案代价'),
  ]));
  assert.equal(links.length, 6);
  assert.match(result.prompt.text, /决策核心（土）↔ 甲案机会（土）：比和/);
  assert.match((await reprompt({ method: 'ziwei-cards', result, question })).prompt.text, /决策核心（土）↔ 甲案机会（土）/);
});

test('黄历分开核算整页与展开日期，预算错误和缺资源响应符合 OpenAPI', async () => {
  const input = { question, currentTime, topic: 'move', startDate: '2024-01-01', endDate: '2024-01-15', page: { offset: 2, limit: 9 } };
  const prompt = { detailMode: 'full', dates: ['2024-01-05'] };
  const http = await post('/api/calculate', { method: 'almanac', input: { ...input, prompt } });
  assert.equal(http.status, 200, await http.clone().text());
  const result = await http.json();
  assert.equal(result.data.days.length, 9);
  assert.match(result.prompt.text, /2024-01-05 星期/);
  assert.doesNotMatch(result.prompt.text, /2024-01-06 星期/);
  for (const override of [undefined, prompt, {}]) {
    const payload = { method: 'almanac', result, question, prompt: override };
    assert.equal((await post('/api/prompt', payload)).status, 200);
    assert.equal((await mcp('full', 'reprompt', payload)).isError, undefined);
  }
  assert.equal((await post('/api/prompt', { method: 'almanac', result, question, prompt: { ...prompt, dates: ['2024-01-02'] } })).status, 400);
  assert.equal((await post('/api/calculate', { method: 'almanac', input: { ...input, prompt, includeMoonPhase: true } })).status, 422);

  const validate = jsonValidator(openapi.components.schemas.ServiceError);
  for (const [path, payload] of [
    ['/api/calculate', { method: 'almanac', input: { ...input, prompt: { detailMode: 'full' } } }],
    ['/api/prompt', { method: 'almanac', result, question, prompt: { detailMode: 'full' } }],
  ] as const) {
    const response = await post(path, payload);
    assert.equal(response.status, 422);
    for (const status of ['422', '503'] as const) {
      assert.equal(openapi.paths[path].post.responses[status].content['application/json'].schema.$ref, '#/components/schemas/ServiceError');
    }
    assert.ok(validate(await response.json()).valid);
  }
  const unavailable = { ...env, MINGYU_ASSET_CACHE_SCOPE: 'goal-cards-missing-data' };
  const zhuge = await calculate('zhuge', { ...methodExamples.zhuge, currentTime });
  for (const response of [
    await post('/api/calculate', { method: 'zhuge', input: methodExamples.zhuge }, unavailable),
    await post('/api/prompt', { method: 'zhuge', result: zhuge, question }, unavailable),
  ]) {
    assert.equal(response.status, 503);
    assert.ok(validate(await response.json()).valid);
  }
});

test('Worker MCP 筛选计数、缓存头与打包 Skill 路由同步', async () => {
  const filtered = (await mcp('router', 'list_methods', { category: 'divination' })).structuredContent;
  assert.equal(filtered.count, filtered.categories[0].methods.length);
  assert.ok(filtered.count > 0 && filtered.count < filtered.totalEnabled);
  assert.equal(filtered.totalEnabled, methodIds.length);
  const all = (await mcp('router', 'list_methods', {})).structuredContent;
  assert.equal(all.count, all.totalEnabled);
  const standaloneGet = await worker.fetch(new Request(service + '/mcp', { method: 'GET' }), env);
  assert.equal(standaloneGet.status, 405);
  assert.equal(standaloneGet.headers.get('allow'), 'POST, DELETE, OPTIONS');
  assert.equal(standaloneGet.headers.get('cache-control'), 'no-store');
  const malformed = await worker.fetch(new Request(service + '/mcp', { method: 'POST', body: '{' }), env);
  assert.equal(malformed.status, 400);
  assert.equal(malformed.headers.get('cache-control'), 'no-store');
  assert.match(readFileSync('skills/mingyu/SKILL.md', 'utf8'), new RegExp(`使用命语 V2 进行 ${methodIds.length} 项`));
  assert.match(readFileSync('skills/mingyu/references/routing.md', 'utf8'), /牙牌神数.*classical-full.*每轮 32 张/);
});

test('独立 AI 凭证覆盖 chat 与 status，保留来源校验和公开站点 SSE', async (t) => {
  const origin = service;
  const config = { ...env, AI_BUILTIN_ENABLED: 'true', AI_API_KEY: 'upstream-key', AI_TRUSTED_ORIGINS: origin };
  const privateAi = { ...config, ACCESS_TOKEN: 'main-token', AI_ACCESS_TOKEN: 'ai-token' };
  const messages = { messages: [{ role: 'user', content: '你好' }] };
  const sse = 'data: [DONE]\n\n';
  const upstream = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer upstream-key');
    return new Response(sse, { headers: { 'content-type': 'text/event-stream' } });
  });
  const send = (kind: 'chat' | 'status', deployment: typeof config, headers: Record<string, string>) => {
    const init = kind === 'chat' ? { method: 'POST', body: JSON.stringify(messages) } : {};
    return worker.fetch(new Request(service + '/api/ai/' + kind, { ...init, headers }), deployment);
  };
  for (const kind of ['chat', 'status'] as const) {
    for (const headers of [{ origin }, { origin, authorization: 'Bearer main-token' }, { origin, 'x-mingyu-ai-token': 'bad' }] as Record<string, string>[]) {
      const rejected = await send(kind, privateAi, headers);
      assert.equal(rejected.status, 401);
      assert.equal(rejected.headers.get('cache-control'), 'no-store');
    }
  }
  assert.equal(upstream.mock.callCount(), 0);
  const status = await send('status', privateAi, { authorization: 'Bearer ai-token' });
  assert.equal(status.status, 200);
  assert.equal((await status.json()).builtinEnabled, true);
  assert.equal((await send('chat', privateAi, { origin: 'https://other.example', authorization: 'Bearer ai-token' })).status, 403);
  for (const response of [
    await send('chat', privateAi, { origin, 'x-mingyu-ai-token': 'ai-token' }),
    await send('chat', config, { origin }),
  ]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), sse);
  }
  assert.equal(upstream.mock.callCount(), 2);
  assert.equal((await worker.fetch(new Request(service + '/api/methods', { headers: { authorization: 'Bearer ai-token' } }), privateAi)).status, 401);
  const preflight = await worker.fetch(new Request(service + '/api/ai/chat', { method: 'OPTIONS' }), privateAi);
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /x-mingyu-ai-token/);
});
