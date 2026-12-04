import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { bundleLicenseEntries } from './bundle-licenses.mjs';
import { methodExamples } from './method-examples.mjs';

const [cliPath, skillDir, mcpDir] = process.argv.slice(2).map((path) => resolve(path));
assert.ok(cliPath && skillDir && mcpDir, '用法：node scripts/smoke-release.mjs <mingyu.mjs> <解压后的 mingyu Skill 目录> <MCP 解压目录>');
const cwd = resolve(mcpDir, '..');
const licenses = bundleLicenseEntries(resolve(import.meta.dirname, '..'));
// An independent baseline prevents accidental omissions in the build-time inventory.
const requiredCopyrights = {
  LICENSE: 'Brhiza',
  'licenses/astrology-data-LICENSE': 'caelus contributors',
  'licenses/CAELUS-LICENSE': 'caelus contributors',
  'licenses/zod-LICENSE': 'Colin McDonnell',
  'licenses/tyme4ts-LICENSE': '6tail',
  'licenses/astronomy-engine-LICENSE': 'Don Cross',
  'licenses/modelcontextprotocol-sdk-LICENSE': 'Anthropic, PBC',
  'licenses/ajv-LICENSE': 'Evgeny Poberezkin',
  'licenses/ajv-formats-LICENSE': 'Evgeny Poberezkin',
  'licenses/fast-deep-equal-LICENSE': 'Evgeny Poberezkin',
  'licenses/fast-uri-LICENSE': 'The Fastify team',
  'licenses/json-schema-traverse-LICENSE': 'Evgeny Poberezkin',
  'licenses/zod-to-json-schema-LICENSE': 'Stefan Terdell',
};
for (const [name, holder] of Object.entries(requiredCopyrights)) {
  const notice = licenses.find((entry) => entry.name === name)?.data.toString('utf8');
  assert.ok(notice?.includes(holder) && /copyright/i.test(notice) && /warranty|warranties/i.test(notice), `缺少完整的许可声明 ${name}`);
}

const env = { ...getDefaultEnvironment(), NODE_PATH: '', NODE_OPTIONS: '', ENABLED_METHODS: '' };

const skillCliPath = join(skillDir, 'scripts/mingyu.mjs');
const sha256 = async (filePath) => createHash('sha256').update(await readFile(filePath)).digest('hex');
assert.equal(
  await sha256(skillCliPath),
  await sha256(cliPath),
  'Skill 包内 mingyu.mjs 与独立发布包 SHA-256 不一致',
);

for (const cli of [cliPath, skillCliPath]) {
  const banner = (await readFile(cli, 'utf8')).split('*/', 1)[0];
  assert.ok(banner.startsWith('/*!\n'), `${cli} 缺少文件头许可声明`);
  for (const { name, data } of licenses) {
    assert.ok(banner.includes(`${name}\n\n${data.toString('utf8').trimEnd()}`), `${cli} 缺少许可声明 ${name}`);
  }
  const options = { cwd, env, encoding: 'utf8', timeout: 15_000 };
  const { methods } = JSON.parse(execFileSync(process.execPath, [cli, 'methods'], options));
  assert.deepEqual(methods, Object.keys(methodExamples));
  const result = JSON.parse(execFileSync(process.execPath, [
    cli, 'calculate', 'bazi', '--input', JSON.stringify(methodExamples.bazi), '--compact',
  ], options));
  assert.equal(result.method, 'bazi');
  assert.ok(result.prompt.text);
  assert.ok(result.repromptToken);
  const question = '流年需注意什么？';
  const followup = JSON.parse(execFileSync(process.execPath, [
    cli, 'reprompt', '--token', result.repromptToken, '--question', question,
  ], options));
  assert.equal(followup.method, 'bazi');
  assert.ok(followup.prompt.text.includes(question));
}

for (const directory of [skillDir, mcpDir]) {
  for (const { name, data } of licenses) {
    assert.deepEqual(await readFile(join(directory, name)), data, `${directory} 中的 ${name} 内容有误`);
  }
}

const transport = new StdioClientTransport({
  command: process.execPath, args: [join(mcpDir, 'server.mjs')], cwd, env, stderr: 'inherit',
});
const client = new Client({ name: 'mingyu-release-smoke', version: '1' });
const options = { timeout: 15_000 };
try {
  await client.connect(transport, options);
  const { tools } = await client.listTools(undefined, options);
  assert.deepEqual(tools.map(({ name }) => name), [...Object.keys(methodExamples), 'reprompt', 'prompt_catalog']);
  const result = await client.callTool({ name: 'bazi', arguments: methodExamples.bazi }, undefined, options);
  assert.equal(result.isError, undefined, JSON.stringify(result.content));
  assert.equal(result.structuredContent?.method, 'bazi');
} finally {
  await client.close();
}
console.log('独立 CLI、解压后的 Skill CLI 和 MCP 已通过启动、排盘和许可检查。');
