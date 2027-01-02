import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { terminateChildProcess } from './browser-cdp.mjs';
import { copyCheckWorkspace } from './check-workspace.mjs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const viteBin = join(dirname(fileURLToPath(import.meta.resolve('vite/package.json'))), 'bin/vite.js');

function runStep(label, command, args, extraEnv = {}) {
  console.log(`\n==> [${label}]`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: workspace,
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${label} failed (${signal ?? code})`));
    });
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServerReady(url, proc, getError) {
  for (let i = 0; i < 100; i++) {
    const spawnError = getError();
    if (spawnError) throw spawnError;
    if (proc.exitCode !== null || proc.signalCode !== null) {
      throw new Error(`预览服务意外提前退出（code=${proc.exitCode ?? proc.signalCode}）`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`等待预览服务就绪超时：${url}`);
}

const workspace = await mkdtemp(join(tmpdir(), 'mingyu-check-all-'));
try {
  await copyCheckWorkspace(workspace, { useLocalDependencies: true });
  await checkAll();
} finally {
  await rm(workspace, { recursive: true, force: true });
}

async function checkAll() {
  const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'));
  await runStep('typecheck', process.execPath, [tsc, '--noEmit']);
  await runStep('check:character-data', process.execPath, ['scripts/check-character-data.mjs']);
  await runStep('test', process.execPath, ['scripts/run-tests.mjs', '--full-delivery']);
  await runStep('build:cli', process.execPath, [
    viteBin,
    'build',
    '--config',
    'vite.cli.config.ts',
  ]);
  await runStep(
    'build:web',
    process.execPath,
    [viteBin, 'build'],
  );
  await runStep('build:mcp', process.execPath, [
    viteBin,
    'build',
    '--config',
    'vite.mcp.config.ts',
  ]);
  await runStep('check:mcp-profile', process.execPath, ['scripts/check-mcp-profile.mjs']);
  await runStep('check:worker-profile', process.execPath, ['--import', 'tsx', 'scripts/check-worker-profile.mjs']);
  await runStep('verify-cli-presets', process.execPath, ['scripts/verify-cli-presets.mjs']);

  await runStep('check:delivery-profile', process.execPath, ['scripts/check-delivery-profile.mjs']);

  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}/`;
  console.log(`\n==> [preview] ${origin}`);
  const preview = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { cwd: workspace, stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32' },
  );
  let previewStderr = '';
  preview.stderr?.setEncoding('utf8').on('data', (chunk) => {
    previewStderr = (previewStderr + chunk).slice(-4096);
  });
  let previewError;
  preview.once('error', (error) => { previewError = error; });

  try {
    await waitForServerReady(origin, preview, () => previewError).catch((error) => {
      const detail = previewStderr.trim();
      throw detail ? new Error(`${error.message}\n预览服务 stderr：\n${detail}`) : error;
    });
    await runStep('check:browser-ai', process.execPath, ['scripts/check-browser-ai.mjs'], {
      MINGYU_BROWSER_TEST_URL: origin,
    });
    await runStep('check:browser-form', process.execPath, ['scripts/check-browser-form.mjs'], {
      MINGYU_BROWSER_TEST_URL: origin,
    });
  } finally {
    await terminateChildProcess(preview);
  }

  console.log('\n全套质检（类型检查 + 单元测试 + 三端构建 + MCP/Worker + 端到端浏览器）全部通过。');
}
