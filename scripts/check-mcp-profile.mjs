import assert from 'node:assert/strict';
import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { calendarExamples, methodExamples } from './method-examples.mjs';
import { spawnSync } from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(await readFile(join(root, 'dist-mcp/.vite/manifest.json'), 'utf8'));
const sources = Object.keys(manifest);
assert.ok(!sources.some((path) => path.includes('src/legacy-') || path.includes('tests/legacy/') || path.includes('packages/core/')), '独立 MCP 不得引用旧核心');
const forbiddenManifestAjv = sources.filter((path) => /(?:^|\/)node_modules\/(?:ajv|ajv-formats|fast-uri|json-schema-traverse|fast-deep-equal)\//.test(path));
assert.deepEqual(forbiddenManifestAjv, [], '独立 MCP 清单不得包含 ajv 及其传递依赖');
const serverBundle = await readFile(join(root, 'dist-mcp/server.mjs'), 'utf8');
assert.ok(serverBundle.includes('MCP elicitation schema validation is not enabled in Mingyu'), '独立 MCP 应命中 ajv 裁剪桩');
const forbiddenAjvMarkers = [
  'ajv implementation error',
  'ajv-validator/ajv',
  'requireAjv',
  'ajv-formats',
  'fast-uri',
  'json-schema-traverse',
  'fast-deep-equal',
];
const chunkFiles = (await readdir(join(root, 'dist-mcp/chunks'))).filter((name) => name.endsWith('.mjs'));
for (const [label, content] of [
  ['server.mjs', serverBundle],
  ...(await Promise.all(chunkFiles.map(async (name) => [
    `chunks/${name}`,
    await readFile(join(root, 'dist-mcp/chunks', name), 'utf8'),
  ]))),
]) {
  for (const marker of forbiddenAjvMarkers) {
    assert.ok(!content.includes(marker), `独立 MCP 产物 ${label} 不得包含 ${marker}`);
  }
  assert.ok(!/(?:from|require\()\s*['"](?:ajv|ajv-formats|fast-uri|json-schema-traverse|fast-deep-equal)['"]/.test(content), `独立 MCP 产物 ${label} 不得引用 ajv 相关包`);
}
const shippedLicenses = await readdir(join(root, 'dist-mcp/licenses'));
for (const removed of ['ajv-LICENSE', 'ajv-formats-LICENSE', 'fast-deep-equal-LICENSE', 'fast-uri-LICENSE', 'json-schema-traverse-LICENSE']) {
  assert.ok(!shippedLicenses.includes(removed), `独立 MCP 不应再附带已裁剪依赖许可 ${removed}`);
}
const dictionaryModules = sources.filter((path) => path.startsWith('src/data/characters/'));
const expectedDictionaryModules = [
  'src/data/characters/index.json',
  'src/data/characters/search-order.json',
  ...['definitions', 'references'].flatMap((kind) => Array.from({ length: 32 }, (_, shard) => `src/data/characters/${kind}-${String(shard).padStart(2, '0')}.json`)),
];
assert.deepEqual(dictionaryModules.sort(), expectedDictionaryModules.sort(), '独立 MCP 应只按需打包 2 个字库索引与 64 个字库分片');

const { version: packageVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const scratch = await mkdtemp(join(tmpdir(), 'mingyu-mcp-standalone-'));
let client;
try {
  await cp(join(root, 'dist-mcp'), join(scratch, 'bundle'), { recursive: true });
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(scratch, 'bundle/server.mjs')], cwd: scratch,
    env: { ...getDefaultEnvironment(), NODE_PATH: '', NODE_OPTIONS: '' }, stderr: 'pipe' });
  client = new Client({ name: 'mingyu-standalone-check', version: '1' });
  await client.connect(transport);
  assert.equal(client.getServerVersion()?.version, packageVersion, 'MCP server version 应与 package.json 一致');
  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name);
  assert.deepEqual(names, [...Object.keys(methodExamples), 'reprompt', 'prompt_catalog']);
  const catalog = await client.callTool({ name: 'prompt_catalog', arguments: { method: 'tarot' } });
  assert.ok(catalog.structuredContent?.methods?.tarot?.topicIds.includes('career'));
  for (const [method, example] of Object.entries(methodExamples)) {
    const result = await client.callTool({ name: method, arguments: { ...example, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(result.isError, undefined, `${method}: ${JSON.stringify(result.content)}`);
    assert.equal(result.structuredContent?.method, method);
    assert.ok(result.structuredContent?.prompt?.text, `${method} 缺少提示词`);
    if (method === 'bazi-synastry') assert.match(result.structuredContent.prompt.text, /【双方本命神煞】[\s\S]*元辰、铁扫帚因未提供性别未计算/);
    if (method === 'bazi-ziwei') assert.match(result.structuredContent.prompt.text, /【八字本命神煞】/);
    const follow = await client.callTool({ name: 'reprompt', arguments: { method, result: result.structuredContent, question: '继续问' } });
    assert.equal(follow.isError, undefined, `${method} 追问: ${JSON.stringify(follow.content)}`);
    assert.ok(follow.structuredContent?.prompt?.text.includes('继续问'), `${method} 追问缺少问题`);
  }
  const characterIndex = JSON.parse(await readFile(join(root, 'src/data/characters/index.json'), 'utf8'));
  const samples = await Promise.all(Array.from({ length: 32 }, async (_, index) => {
    const shard = String(index).padStart(2, '0');
    const [definitions, references] = await Promise.all(['definitions', 'references'].map(async (kind) =>
      JSON.parse(await readFile(join(root, `src/data/characters/${kind}-${shard}.json`), 'utf8')),
    ));
    const id = Object.keys(references).find((id) => references[id]?.trim() && definitions[id]?.trim());
    assert.ok(id !== undefined, `字库分片 ${shard} 缺少同时有释义和原文的样本`);
    return { shard, char: characterIndex.records[id][0], definition: definitions[id], kangxiText: references[id] };
  }));
  // Reverse the requests so a response sorted by character cannot pass the order check.
  samples.reverse();
  for (let start = 0; start < samples.length; start += 16) {
    const batch = samples.slice(start, start + 16);
    const requested = batch.map(({ char }) => char);
    const result = await client.callTool({ name: 'character-query', arguments: {
      question: '核对字库', query: { kind: 'text', text: requested.join(''), includeReferences: true },
    } });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    const { characters } = result.structuredContent.data.result;
    assert.equal(characters.length, requested.length, '字库查询结果必须完整');
    assert.deepEqual(characters.map(({ char }) => char), requested, '字库查询结果必须保持请求顺序');
    for (const [offset, { shard, definition, kangxiText }] of batch.entries()) {
      assert.equal(characters[offset].detail.definition, definition, `字义分片 ${shard}`);
      assert.equal(characters[offset].detail.kangxiText, kangxiText, `原文分片 ${shard}`);
    }
  }
  for (const calendar of calendarExamples) {
    const result = await client.callTool({ name: 'calendar', arguments: { calendar, question: '问题' } });
    assert.equal(result.isError, undefined, `${calendar.kind}: ${JSON.stringify(result.content)}`);
    assert.equal(result.structuredContent?.data?.result?.kind, calendar.kind);
    const follow = await client.callTool({ name: 'reprompt', arguments: { method: 'calendar', result: result.structuredContent, question: '继续问' } });
    assert.equal(follow.isError, undefined, `${calendar.kind} 追问: ${JSON.stringify(follow.content)}`);
  }
  const zhouyiSearch = await client.callTool({ name: 'zhouyi', arguments: { query: { kind: 'search', text: '天行健' }, question: '问题' } });
  assert.equal(zhouyiSearch.isError, undefined, JSON.stringify(zhouyiSearch.content));
  assert.ok(zhouyiSearch.structuredContent.data.result.items.some((item) => item.id === 1));
  for (const method of ['liuyao', 'meihua']) {
    const result = await client.callTool({ name: method, arguments: { ...methodExamples[method], prompt: { includeClassics: true } } });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.match(result.structuredContent.prompt.text, /经文来源.*CC BY-SA 4\.0/);
    const follow = await client.callTool({ name: 'reprompt', arguments: { method, result: result.structuredContent, question: '继续问', prompt: { includeClassics: true } } });
    assert.equal(follow.isError, undefined, JSON.stringify(follow.content));
    assert.match(follow.structuredContent.prompt.text, /经文来源/);
  }
  const dualGender = await client.callTool({ name: 'bazi-synastry', arguments: { ...methodExamples['bazi-synastry'], person1: { ...methodExamples['bazi-synastry'].person1, gender: 'female' } } });
  assert.equal(dualGender.isError, undefined, JSON.stringify(dualGender.content));
  assert.equal(dualGender.structuredContent.data.charts.person1.shensha.included.length, 71);
  assert.equal(dualGender.structuredContent.data.charts.person2.shensha.included.length, 69);
  const baziShensha = await client.callTool({ name: 'bazi', arguments: methodExamples['bazi'] });
  const baziTimeline = await client.callTool({ name: 'bazi', arguments: { ...methodExamples.bazi, timelineYear: 2024 } });
  assert.equal(baziTimeline.isError, undefined, JSON.stringify(baziTimeline.content));
  assert.equal(baziTimeline.structuredContent.data.timeline.segments.length, 12);
  const timelineFollow = await client.callTool({ name: 'reprompt', arguments: { method: 'bazi', result: baziTimeline.structuredContent, question: '继续问' } });
  assert.equal(timelineFollow.isError, undefined, JSON.stringify(timelineFollow.content));
  assert.match(timelineFollow.structuredContent.prompt.text, /2024立春年流月时间线/);
  assert.equal(baziShensha.isError, undefined, JSON.stringify(baziShensha.content));
  assert.equal(baziShensha.structuredContent.data.chart.shensha.included.length, 71);
  assert.match(baziShensha.structuredContent.prompt.text, /【本命神煞】/);
  assert.equal(baziShensha.structuredContent.data.located.shensha.included.length, 50);
  assert.match(baziShensha.structuredContent.prompt.text, /【岁运神煞】[\s\S]*流年丙午/);
  const returnLocation = { latitude: 40.7128, longitude: -74.006 };
  const relocated = await client.callTool({ name: 'astrolabe', arguments: { ...methodExamples['astrolabe'], flow: { reference: { kind: 'year', year: 2025 }, techniques: ['solar-return'], solarReturnLocation: returnLocation } } });
  assert.equal(relocated.isError, undefined, JSON.stringify(relocated.content));
  assert.deepEqual(relocated.structuredContent.data.flow.solarReturn.location, { ...returnLocation, meaning: '指定地点' });
  const relocatedFollow = await client.callTool({ name: 'reprompt', arguments: { method: 'astrolabe', result: relocated.structuredContent, question: '继续问' } });
  assert.equal(relocatedFollow.isError, undefined, JSON.stringify(relocatedFollow.content));
  assert.match(relocatedFollow.structuredContent.prompt.text, /指定地点/);
  const asteroids = await client.callTool({ name: 'astrolabe', arguments: { ...methodExamples['astrolabe'], options: { includeAsteroids: true } } });
  assert.equal(asteroids.isError, undefined, JSON.stringify(asteroids.content));
  assert.equal(asteroids.structuredContent?.data?.points.length, 17);
  const range = { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' };
  for (const [method, options] of [
    ['liuyao', { liuyao: { method: 'coins' } }],
    ['liuren', { liuren: { timeStandard: 'true-solar', longitude: 116.4 } }],
    ['jinkoujue', { jinkoujue: { method: 'random', timeStandard: 'true-solar', longitude: 116.4 } }],
    ['taiyi', { taiyi: { scope: 'hour', timeStandard: 'true-solar', longitude: 116.4 } }],
    ['qimen', { qimen: { scope: 'hour', timeStandard: 'true-solar', longitude: 116.4 } }],
    ['huangji-jingshi', { huangji: { mode: 'datetime', timeStandard: 'true-solar', longitude: 116.4 } }],
  ]) {
    const result = await client.callTool({ name: method, arguments: { question: '问题', currentTime: '2025-01-01T00:00:00Z', range, ...options } });
    assert.equal(result.isError, undefined, `${method} 时间范围：${JSON.stringify(result.content)}`);
    assert.equal(result.structuredContent?.data?.kind, 'range');
    if (method === 'liuyao') assert.equal(new Set(result.structuredContent.data.branches.map((branch) => JSON.stringify(branch.data.yaoArray))).size, 1);
    const follow = await client.callTool({ name: 'reprompt', arguments: { method, result: result.structuredContent, question: '继续问' } });
    assert.equal(follow.isError, undefined, `${method} 范围追问：${JSON.stringify(follow.content)}`);
  }
  const civil = await client.callTool({ name: 'qimen', arguments: { question: '问题', range: { start: '2024-11-03T05:59:58Z', end: '2024-11-03T06:00:02Z' }, qimen: { timeStandard: 'civil', timeZoneId: 'America/New_York' } } });
  assert.equal(civil.isError, undefined, JSON.stringify(civil.content));
  assert.deepEqual(civil.structuredContent?.data?.branches.map((branch) => branch.data.timezoneOffsetMinutes), [-240, -300]);
  const civilFollow = await client.callTool({ name: 'reprompt', arguments: { method: 'qimen', result: civil.structuredContent, question: '继续问' } });
  assert.equal(civilFollow.isError, undefined, JSON.stringify(civilFollow.content));
  const namingRange = { start: '2024-11-03T05:59:58Z', end: '2024-11-03T06:00:02Z', timeZoneId: 'America/New_York' };
  for (const [method, input] of [['chinese-name', { fullName: '张知远' }], ['chinese-naming', { surname: '张', limit: 3 }]]) {
    const result = await client.callTool({ name: method, arguments: { ...input, birthRange: namingRange, question: '问题' } });
    assert.equal(result.isError, undefined, JSON.stringify(result.content));
    assert.deepEqual(result.structuredContent?.data?.birthContext?.segments.map((item) => item.timezone), [-4, -5]);
    const follow = await client.callTool({ name: 'reprompt', arguments: { method, result: result.structuredContent, question: '继续问' } });
    assert.equal(follow.isError, undefined, JSON.stringify(follow.content));
  }
  const reverse = await client.callTool({ name: 'bazi-reverse', arguments: { ...methodExamples['bazi-reverse'], startYear: 1900, endYear: 2100 } });
  assert.equal(reverse.isError, undefined, JSON.stringify(reverse.content));
  assert.equal(reverse.structuredContent?.data?.candidateCount, 3);
  const fromReverse = await client.callTool({ name: 'chinese-name', arguments: { fullName: '张知远', question: '问题', birthRange: reverse.structuredContent.data.candidates[2].birthRange } });
  assert.equal(fromReverse.isError, undefined, JSON.stringify(fromReverse.content));
  assert.match(fromReverse.structuredContent.prompt.text, /四柱来源/);
  await client.close(); client = undefined;
  const restrictedTransport = new StdioClientTransport({ command: process.execPath, args: [join(scratch, 'bundle/server.mjs')], cwd: scratch,
    env: { ...getDefaultEnvironment(), NODE_PATH: '', NODE_OPTIONS: '', ENABLED_METHODS: 'tarot,liuyao,tarot' }, stderr: 'pipe' });
  client = new Client({ name: 'mingyu-restricted-check', version: '1' });
  await client.connect(restrictedTransport);
  const restricted = await client.listTools();
  assert.deepEqual(restricted.tools.map((tool) => tool.name), ['tarot', 'liuyao', 'reprompt', 'prompt_catalog']);
  assert.deepEqual(restricted.tools.find((tool) => tool.name === 'reprompt')?.inputSchema.properties?.method.enum, ['tarot', 'liuyao']);
  await client.close(); client = undefined;
  const invalid = spawnSync(process.execPath, [join(scratch, 'bundle/server.mjs')], { cwd: scratch, env: { ...getDefaultEnvironment(), NODE_PATH: '', NODE_OPTIONS: '', ENABLED_METHODS: 'bazi-independent' }, encoding: 'utf8', timeout: 5000 });
  assert.notEqual(invalid.status, 0);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /ENABLED_METHODS 包含未知方法/);
  console.log(`独立 MCP 已脱离仓库和 node_modules 运行：${Object.keys(methodExamples).length} 项计算、追问、目录、真太阳时范围、按需数据和方法筛选通过。`);
} finally {
  await client?.close();
  await rm(scratch, { recursive: true, force: true });
}
