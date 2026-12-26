import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { methodExamples } from './method-examples.mjs';

const cli = resolve(process.argv[2] ?? 'dist-cli/mingyu-bazi.mjs');
const cwd = mkdtempSync(join(tmpdir(), 'mingyu-bazi-smoke-'));
const options = {
  cwd, encoding: 'utf8', timeout: 15_000,
  env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', ENABLED_METHODS: '' },
};
const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], options));
try {
  const expected = ['bazi', 'bazi-synastry', 'bazi-reverse'];
  assert.deepEqual(run('methods').methods, expected);
  const resultPath = join(cwd, 'result.json');
  const question = '继续分析';
  for (const method of expected) {
    const result = run('calculate', method, '--input', JSON.stringify(methodExamples[method]), '--output', resultPath);
    assert.equal(result.method, method);
    assert.ok(result.data && result.prompt.text);
    const followup = run('reprompt', '--result-file', resultPath, '--question', question);
    assert.equal(followup.method, method);
    assert.ok(followup.prompt.text.includes(question));
  }
  const rejected = spawnSync(process.execPath, [cli, 'calculate', 'ziwei', '--input', JSON.stringify(methodExamples.ziwei)], options);
  assert.ifError(rejected.error);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /术数不存在或未启用：ziwei/);
  console.log('八字精简 CLI 已通过方法列表、排盘、追问和裁剪方法拒绝检查。');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
