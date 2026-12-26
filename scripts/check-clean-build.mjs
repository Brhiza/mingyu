import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { terminateChildProcess } from './browser-cdp.mjs';
import { copyCheckWorkspace } from './check-workspace.mjs';

const temporary = await mkdtemp(join(tmpdir(), 'mingyu-clean-build-'));
async function checkDev() {
  const socket = createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
  const tempRequire = createRequire(join(temporary, 'package.json'));
  const viteBin = join(dirname(tempRequire.resolve('vite/package.json')), 'bin/vite.js');
  const server = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: temporary, stdio: 'ignore', detached: process.platform !== 'win32' });
  let serverError;
  server.once('error', (error) => { serverError = error; });
  const origin = `http://127.0.0.1:${port}`;
  const get = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (serverError) throw serverError;
      if (server.exitCode !== null || server.signalCode !== null) {
        throw new Error(`干净目录开发服务器意外退出（code=${server.exitCode ?? server.signalCode}）。`);
      }
      try { if ((await fetch(origin, { signal: AbortSignal.timeout(2_000) })).ok) { ready = true; break; } } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, '干净目录开发服务器未启动。');
    const core = await get(`${origin}/src/core.ts`);
    assert.equal(core.status, 200);
    const script = await core.text();
    assert.doesNotMatch(script, /legacy-dispatch|independent-no-legacy|__MINGYU_INDEPENDENT_ONLY__|packages\/core/);
    const { version } = JSON.parse(await readFile(join(temporary, 'src/data/characters/version.json'), 'utf8'));
    const shard = await get(`${origin}/character-data/${version}/definitions-00.json`);
    assert.equal(shard.status, 200); assert.match(shard.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await shard.json(), JSON.parse(await readFile(join(temporary, 'src/data/characters/definitions-00.json'), 'utf8')));
    assert.equal((await get(`${origin}/character-data/${'0'.repeat(64)}/definitions-00.json`)).status, 404);
    const asteroidVersion = JSON.parse(await readFile(join(temporary, 'src/systems/astrology/data/version.json'), 'utf8')).version;
    const asteroidUrl = `${origin}/asteroid-data/${asteroidVersion}/ceres.json`;
    const asteroid = await get(asteroidUrl);
    assert.equal(asteroid.status, 200); assert.match(asteroid.headers.get('content-type'), /application\/json/);
    assert.ok(Array.isArray((await asteroid.json()).segments));
    assert.equal((await get(asteroidUrl, { method: 'HEAD' })).status, 200);
    assert.equal((await get(`${origin}/asteroid-data/${'0'.repeat(64)}/ceres.json`)).status, 404);
    assert.equal((await get(`${origin}/asteroid-data/${asteroidVersion}/unknown.json`)).status, 404);
    const staticVersion = JSON.parse(await readFile(join(temporary, 'src/data/static-data-version.json'), 'utf8')).version;
    const yilinUrl = `${origin}/static-data/${staticVersion}/yilin.json`;
    const yilinAsset = await get(yilinUrl);
    assert.equal(yilinAsset.status, 200); assert.match(yilinAsset.headers.get('content-type'), /application\/json/);
    assert.equal((await yilinAsset.json()).hexagrams.length, 64);
    assert.equal((await get(`${origin}/static-data/${'0'.repeat(64)}/yilin.json`)).status, 404);
    console.log('干净目录检查通过：开发网页、按需字库与静态典籍');
  } finally {
    await terminateChildProcess(server);
  }
}
try {
  await copyCheckWorkspace(temporary);
  // The copied package runs the same recursive discovery via scripts/run-tests.mjs.
  const steps = [
    ['install', '--offline', '--frozen-lockfile'],
    ['test'],
    ['typecheck'], ['build:cli'], ['build:web'], ['check:worker-profile'], ['check:mcp-profile'],
  ];
  const runPnpm = (args) => {
    const options = { cwd: temporary, encoding: 'utf8', stdio: 'pipe', timeout: 180_000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: '0' } };
    const candidates = [
      ['pnpm', args],
      ['corepack', ['pnpm', ...args]],
      [join(dirname(process.execPath), 'corepack'), ['pnpm', ...args]],
    ];
    let lastError;
    for (const [command, commandArgs] of candidates) {
      try {
        return execFileSync(command, commandArgs, options);
      } catch (error) {
        lastError = error;
        if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') throw error;
      }
    }
    throw lastError;
  };
  for (const args of steps) {
    try {
      runPnpm(args);
      console.log(`干净目录检查通过：pnpm ${args.join(' ')}`);
      if (args[0] === 'install') {
        const check = `import assert from 'node:assert/strict';import {calculate} from './src/core.ts';import {methodIds} from './src/schemas/index';import {methodExamples} from './scripts/method-examples.mjs';assert.deepEqual(methodIds,Object.keys(methodExamples));const r=await calculate('zhouyi',{query:{kind:'hexagram',id:1}});assert.equal(r.data.result.hexagram.id,1);`;
        execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', check], { cwd: temporary, encoding: 'utf8', stdio: 'pipe', timeout: 30_000 });
        console.log('干净目录检查通过：Node 源码默认独立运行');
        await checkDev();
      }
    } catch (error) {
      if (error && typeof error === 'object') {
        if ('stdout' in error && error.stdout) process.stderr.write(String(error.stdout));
        if ('stderr' in error && error.stderr) process.stderr.write(String(error.stderr));
      }
      throw error;
    }
  }
} finally {
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
