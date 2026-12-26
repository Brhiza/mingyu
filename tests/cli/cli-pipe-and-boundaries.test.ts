import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runCli } from '../../src/cli-runner';
import { installBrokenPipeHandler, MAX_CLI_STDIN_BYTES } from '../../src/lib/cli-options';

test('CLI 管道提前断开 (EPIPE) 时优雅退出且不输出未捕获异常栈', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'prompts', '--pretty'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  child.stdout.once('data', () => {
    child.stdout.destroy();
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  assert.equal(code, 0, stderr);
  assert.equal(stderr, '');
});

test('installBrokenPipeHandler 仅吞掉 EPIPE，绝不吞掉其他 I/O 错误', () => {
  const stream = new EventEmitter();
  let brokenCount = 0;
  installBrokenPipeHandler(stream as unknown as NodeJS.WritableStream, () => { brokenCount += 1; });

  const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
  assert.doesNotThrow(() => stream.emit('error', epipe));
  assert.equal(brokenCount, 1);

  const other = Object.assign(new Error('disk full'), { code: 'ENOSPC' });
  assert.throws(() => stream.emit('error', other), (err) => err === other);
  assert.equal(brokenCount, 1);
});

test('CLI 拦截超长标准输入并对缺失输入文件/输出目录返回中文错误', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mingyu-cli-boundary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const errors: string[] = [];
  const capture = { stdout: () => {}, stderr: (chunk: string) => { errors.push(chunk); } };

  const tooLargeStatus = await runCli(['calculate', 'tarot', '--stdin'], {
    ...capture,
    stdinText: 'x'.repeat(MAX_CLI_STDIN_BYTES + 1),
  });
  assert.equal(tooLargeStatus, 1);
  const tooLargeBody = JSON.parse(errors.join(''));
  assert.equal(tooLargeBody.code, 'PAYLOAD_TOO_LARGE');
  assert.match(tooLargeBody.message, /16 MiB/);

  errors.length = 0;
  const missingInputStatus = await runCli(['calculate', 'tarot', '--input-file', join(dir, 'missing.json')], capture);
  assert.equal(missingInputStatus, 1);
  const missingInputBody = JSON.parse(errors.join(''));
  assert.equal(missingInputBody.code, 'INPUT_VALIDATION_ERROR');
  assert.match(missingInputBody.message, /输入文件不存在/);

  errors.length = 0;
  const missingOutDirStatus = await runCli(['methods', '--output', join(dir, 'no-such-dir', 'out.json')], capture);
  assert.equal(missingOutDirStatus, 1);
  const missingOutDirBody = JSON.parse(errors.join(''));
  assert.equal(missingOutDirBody.code, 'INPUT_VALIDATION_ERROR');
  assert.match(missingOutDirBody.message, /输出目录不存在/);
});

test('mcp-stdio 遇到 stdout EPIPE 时优雅退出且不吐异常栈', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/mcp-stdio.ts'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  const initMsg = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
  });
  const listToolsMsg = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  child.stdout.once('data', () => {
    child.stdout.destroy();
    child.stdin.write(`${listToolsMsg}\n`);
  });
  child.stdin.write(`${initMsg}\n`);
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('mcp-stdio 未在 stdout EPIPE 后及时退出'));
    }, 5000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (exitCode) => { clearTimeout(timer); resolve(exitCode); });
  });
  assert.equal(code, 0, stderr);
  assert.equal(stderr, '');
});
