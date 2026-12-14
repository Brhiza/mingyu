import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { instantCases, withoutSchools } from './delivery-matrix.mjs';
import { methodExamples } from './method-examples.mjs';

// 输入仅取 CLI 单文件、MCP 已构建目录和公开示例。发布工作流显式传入归档后解出的产物。
const [cliPath = 'dist-cli/mingyu.mjs', mcpPath = 'dist-mcp'] = process.argv.slice(2);
const cwd = await mkdtemp(join(tmpdir(), 'mingyu-delivery-'));
const env = { ...getDefaultEnvironment(), NODE_PATH: '', NODE_OPTIONS: '', ENABLED_METHODS: '' };
const currentTime = '2026-06-15T04:00:00Z';
const full = new Client({ name: 'mingyu-delivery', version: '1' });
const router = new Client({ name: 'mingyu-delivery-router', version: '1' });
const options = { timeout: 30_000 };
const connect = (client, mode) => client.connect(new StdioClientTransport({
  command: process.execPath, args: [join(cwd, 'mcp/server.mjs')], cwd, stderr: 'inherit',
  env: { ...env, MINGYU_MCP_MODE: mode },
}), options);

function cli(args, body) {
  const out = execFileSync(process.execPath, [join(cwd, 'mingyu.mjs'), ...args], {
    cwd, encoding: 'utf8', env, input: body && JSON.stringify(body), maxBuffer: 16 * 1024 * 1024, ...options,
  });
  return JSON.parse(out);
}
async function mcp(client, name, args) {
  const r = await client.callTool({ name, arguments: args }, undefined, options);
  if (r.isError) assert.fail(name + ' 调用失败 ' + JSON.stringify(r.content).slice(0, 500));
  return r.structuredContent;
}

function verifyPrompts(label, all, selected, first, ...others) {
  const text = first?.prompt?.text;
  assert.ok(text && others.every(out => text === out?.prompt?.text), label + ' 提示词不同');
  const instructions = text.split('【问题】')[0].split('\n').filter(line => line.includes('解读次序：'));
  assert.equal(instructions.length, selected.length ? 1 : 0, label);
  let offset = -1;
  for (const step of selected) {
    const idx = instructions[0].indexOf(step.focus);
    assert.ok(idx > offset, label + ' 取证步骤缺少或乱序 ' + step.id);
    offset = idx;
  }
  for (const step of all) {
    assert.equal(text.split(step.focus).length - 1, selected.includes(step) ? 1 : 0, label + ' 串派或重复 ' + step.id);
  }
}

function setup(method, type) {
  const input = structuredClone(methodExamples[method]);
  if (type) input.type = type;
  if (type === 'qizheng' || type === 'astrolabe') input.observer = { latitude: 31.23, longitude: 121.47, timezone: 8 };
  if (type === 'qizheng') input.qizhengOptions = { mingGongMethod: 'ascendant', nodeModel: 'mean' };
  if (type === 'astrolabe') input.astroOptions = { houseSystem: 'whole_sign', termsMode: 'ptolemaic', lotOfFortuneMode: 'ptolemy-constant' };
  if (method === 'minglu') Object.assign(input, {
    include: { qizheng: true, suyao: true, humanDesign: true, vedic: true },
    vedicOptions: { ayanamsa: 'raman', nodeModel: 'mean' }, humanDesignOptions: { nodeModel: 'mean' },
    suyaoOptions: { leapMonthPolicy: 'split_15', oxMergeRule: 'nv' }, qizhengOptions: { nodeModel: 'mean' },
  });
  for (const b of [input.person1, input.person2, input.birth, input.birth2]) if (b?.hour !== undefined) b.second ??= 0;
  if (input.range) input.range.pageSize = 2;
  return { ...input, question: '原题甲，依据盘面说明。', currentTime };
}

async function verifyMethod(method, type, guides) {
  const input = setup(method, type);
  const all = guides.flatMap(g => g.options);
  const applicable = guides.map(g => g.options.filter(o => !type || instantCases[type].includes(o.id)));
  const selected = applicable.map(group => group.toReversed());
  const next = applicable.map(group => group.slice(0, 1));
  const prompt = choice => ({ ...input.prompt,
    ...Object.fromEntries(guides.map((g, i) => [g.field, choice[i].map(o => o.id)])) });
  if (guides.length) input.prompt = prompt(selected);
  const initial = cli(['calculate', method, '--compact'], input);
  const direct = await mcp(full, method, input), routed = await mcp(router, 'calculate', { method, input });
  const label = method + (type ? '/' + type : '');
  assert.ok(initial.repromptToken && routed.repromptToken, label + ' 缺少可用令牌');
  // 三次独立摇卦允许不同卦象，只在同一份原盘上核对追问。
  const random = method === 'random-divination';
  if (random) assert.equal(direct.data.selectedMethod, 'liuyao');
  else verifyPrompts(label, all, selected.flat(), initial, direct, routed);

  const query = { question: '新题乙，改选后复核。', currentTime, ...(guides.length && { prompt: prompt(next) }) };
  const req = { ...query, repromptToken: initial.repromptToken };
  const follow = cli(['reprompt', '--stdin'], req);
  const compareFull = await mcp(full, 'reprompt', random ? req : { ...query, method, result: direct });
  const compareRouter = await mcp(router, 'reprompt', random ? req : { ...query, repromptToken: routed.repromptToken });
  verifyPrompts(label, all, next.flat(), follow, compareFull, compareRouter);
  assert.ok(follow.prompt.text.includes(query.question) && !follow.prompt.text.includes('原题甲'), label);
  for (const text of [initial.prompt.text, follow.prompt.text]) {
    if (type === 'qizheng') assert.match(text, /地平真上升点.*平均月交点/u);
    if (type === 'astrolabe') {
      assert.match(text, /整宫宫位制.*福点取恒定昼式/u);
      assert.match(text, /托勒密界/u);
    }
    if (method === 'minglu') {
      assert.match(text, /拉曼体系/u);
      assert.match(text, /牛宿值日归女、值年归女/u);
      assert.match(text, /七政罗计取平均月交点/u);
    }
  }
}

async function verifyRandom(methods) {
  const method = 'random-divination';
  const candidates = cli(['schema', method]).methods[method].properties.methods.items.enum;
  const schema = await mcp(router, 'get_method_schema', { method });
  assert.deepEqual(candidates, schema.inputSchema.properties.methods.items.enum);
  let count = 0;
  for (const choice of candidates) {
    const input = { currentTime, question: '核验选中术数。', methods: [choice] };
    const source = await mcp(full, method, input);
    assert.equal(source.data.selectedMethod, choice);
    const steps = methods[choice].schoolGuides[0].options.toReversed();
    count += steps.length;
    const compact = await mcp(router, 'calculate', { method, input });
    for (const record of [{ method, result: source }, { repromptToken: compact.repromptToken }]) {
      const req = { ...record, question: '追问选派。', currentTime, prompt: { schools: steps.map(o => o.id) } };
      verifyPrompts(choice, steps, steps, cli(['reprompt', '--stdin'], req),
        await mcp(full, 'reprompt', req), await mcp(router, 'reprompt', req));
    }
  }
  assert.deepEqual([new Set(candidates).size, count], [11, 33]);
}

try {
  await cp(cliPath, join(cwd, 'mingyu.mjs'));
  await cp(mcpPath, join(cwd, 'mcp'), { recursive: true });
  await connect(full, 'full');
  await connect(router, 'router');
  const { methods } = cli(['prompts']);
  const catalog = await mcp(full, 'prompt_catalog', {});
  const ids = Object.keys(methodExamples);
  for (const entries of [methods, catalog.methods]) assert.deepEqual(Object.keys(entries).sort(), [...ids].sort());
  let count = 0, options = 0, groups = 0;
  for (const method of ids) {
    const guides = methods[method].schoolGuides ?? [];
    assert.equal(guides.length === 0, withoutSchools.has(method), method);
    assert.deepEqual(guides, catalog.methods[method].schoolGuides ?? [], method);
    const schema = await mcp(router, 'get_method_schema', { method });
    assert.deepEqual(guides, schema.promptCatalog?.schoolGuides ?? [], method);
    const types = method === 'instant' ? Object.keys(instantCases) : [undefined];
    if (method === 'instant') assert.deepEqual(new Set(guides[0].options.map(o => o.id)), new Set(Object.values(instantCases).flat()));
    for (const type of types) {
      await verifyMethod(method, type, guides);
      count++;
    }
    groups += guides.length;
    options += guides.reduce((n, g) => n + g.options.length, 0);
  }
  assert.deepEqual([ids.length, count, groups, options], [48, 52, 45, 143]);
  await verifyRandom(methods);
  console.log('独立 CLI 与 MCP 完整、路由两模式通过 48 项、52 个入口、45 组选项共 143 项及随机 11 种占法的 33 项选派。');
} finally {
  await Promise.allSettled([full.close(), router.close()]);
  await rm(cwd, { recursive: true, force: true });
}
