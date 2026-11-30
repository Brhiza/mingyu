import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { methodExamples } from './method-examples.mjs';
import { qizhengPeriodSpecs } from './qizheng-period-version.mjs';
import { asteroidAssets } from './asteroid-version.mjs';
import { staticDataSpecs } from './static-data-version.mjs';

const { values } = parseArgs({ options: {
  o: { type: 'string', short: 'o' }, baseline: { type: 'string' }, measure: { type: 'string' }, 'heap-check': { type: 'boolean' },
} });
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const currentTime = '2026-06-15T04:00:00Z';
const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
const cpuScope = process.threadCpuUsage ? '主线程' : '进程';
const warmups = 12;
const repetitions = 40;
const percentile = (values, quantile) => values.sort((a, b) => a - b)[Math.ceil(values.length * quantile) - 1];

async function measure(entry) {
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
  const dir = await mkdtemp(join(tmpdir(), 'mingyu-worker-audit-'));
  try {
    const bundle = join(dir, 'worker.mjs');
    await build({ entryPoints: [entry], outfile: bundle, bundle: true, minify: true,
      platform: 'node', format: 'esm', define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' } });
    const { default: worker } = await import(pathToFileURL(bundle).href);
    // Fix the random source only in this benchmark process for byte-for-byte comparison.
    let randomState;
    Object.defineProperty(globalThis.crypto, 'getRandomValues', { value(array) {
      for (let i = 0; i < array.length; i++) {
        randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
        array[i] = randomState;
      }
      return array;
    } });
    const assets = new Map();
    const asteroidFiles = asteroidAssets(join(root, 'src/systems/astrology/data')).assets;
    const staticFiles = new Map(staticDataSpecs.map(({ fileName, relativePath }) => [fileName, relativePath]));
    const qizhengFiles = new Map(qizhengPeriodSpecs.map(({ fileName, relativePath }) => [fileName, relativePath]));
    async function assetBody(path) {
      const [, kind, , file] = path.split('/');
      if (kind === 'asteroid-data') return asteroidFiles[file];
      if (kind === 'qizheng-period-data' && qizhengFiles.has(file)) return readFile(join(root, qizhengFiles.get(file)));
      return readFile(join(root, kind === 'static-data' ? staticFiles.get(file) : `src/data/characters/${file}`));
    }
    const results = {};
    let peakHeap = 0;
    let peakRss = 0;
    const cases = {
      ...methodExamples,
      'chinese-naming (50)': { ...methodExamples['chinese-naming'], limit: 50 },
      'astrolabe-synastry (1 年)': { ...methodExamples['astrolabe-synastry'], syncYears: { startYear: 2026, endYear: 2026 } },
      'fortune (年运)': { ...methodExamples.fortune, scope: 'yearly', target: { year: 2026 } },
      'almanac (7 天月相)': { ...methodExamples.almanac, startDate: '2026-01-01', endDate: '2026-01-07', includeMoonPhase: true, page: { limit: 7 } },
      'qizheng (全年周期)': { ...methodExamples.qizheng, flow: { kind: 'year', year: 2026 }, periodEvents: true },
      'qimen-lifetime (365 天)': { ...methodExamples['qimen-lifetime'], periodRange: { startDate: '2026-01-01', endDate: '2026-12-31' } },
    };
    for (const [label, input] of Object.entries(cases)) {
      globalThis.gc?.();
      const method = label.split(' ')[0];
      const cpu = [], fetches = [];
      let heap = 0;
      let digest;
      let coldFetches, firstCpu;
      for (let i = -warmups; i < repetitions; i++) {
        let calls = 0;
        const ASSETS = { async fetch(request) {
          calls++;
          const path = new URL(request.url).pathname;
          if (!assets.has(path)) assets.set(path, await assetBody(path));
          return new Response(assets.get(path), { headers: { 'content-type': 'application/json' } });
        } };
        randomState = 123;
        const request = new Request('https://worker.test/api/calculate', { method: 'POST',
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, input: { ...input, currentTime } }) });
        const start = cpuUsage();
        const response = await worker.fetch(request, { ASSETS, MINGYU_ASSET_CACHE_SCOPE: 'v2-prod' }, { waitUntil() {} });
        const body = await response.text();
        const elapsed = cpuUsage(start);
        assert.equal(response.status, 200, `${label}: ${body}`);
        if (i === -warmups) {
          coldFetches = calls;
          firstCpu = (elapsed.user + elapsed.system) / 1000;
        }
        if (i < 0) continue;
        const sampleDigest = createHash('sha256').update(body).digest('hex');
        if (digest) assert.equal(sampleDigest, digest, label);
        digest = sampleDigest;
        cpu.push((elapsed.user + elapsed.system) / 1000);
        fetches.push(calls);
        const memory = process.memoryUsage();
        heap = Math.max(heap, memory.heapUsed);
        peakHeap = Math.max(peakHeap, heap);
        peakRss = Math.max(peakRss, memory.rss);
      }
      results[label] = { p50: percentile(cpu, .5), p95: percentile(cpu, .95), fetches: Math.max(...fetches), coldFetches, firstCpu, digest, heap };
    }
    globalThis.gc?.();
    const retainedHeap = process.memoryUsage().heapUsed;
    return { results, peakHeap, peakRss, retainedHeap };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (values.measure) {
  console.log(JSON.stringify(await measure(values.measure)));
} else {
  assert.ok(values.o && values.baseline, '用法：node scripts/audit-worker-perf.mjs --baseline /path/to/before/src/worker.ts -o /path/to/report.md');
  function run(entry, flags = []) {
    const result = spawnSync(process.execPath, [...flags, '--expose-gc', fileURLToPath(import.meta.url), '--measure', resolve(entry)], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const before = run(values.baseline);
  const entry = join(root, 'src/worker.ts');
  const after = run(entry);
  const mib = (bytes) => (bytes / 2 ** 20).toFixed(1);
  const lines = [
    '# 波次 2A Worker 性能验收',
    '',
    `Node ${process.version}，${process.platform}/${process.arch}。esbuild 生产宏和 minify，固定时间与随机种子，每次请求换 ASSETS 包装。每项预热 ${warmups} 次并记录 ${repetitions} 次。CPU 为发起请求至响应体读完的 Node ${cpuScope} CPU。每项之间执行一次 GC。内存列为测量期间采样峰值及全程结束后的保留堆，RSS 包括 Node、V8、打包工具和夹具。实际 Cloudflare isolate CPU 和内存需由线上遥测确认。`,
    '',
    `峰值堆用量 ${mib(before.peakHeap)} → ${mib(after.peakHeap)} MiB，峰值 RSS ${mib(before.peakRss)} → ${mib(after.peakRss)} MiB，保留堆 ${mib(before.retainedHeap)} → ${mib(after.retainedHeap)} MiB。`,
    '',
    '| 方法 | 优化前 P50 / P95 (ms) | 优化后 P50 / P95 (ms) | 首次资产调用 前 → 后 | 热态最大资产调用 前 → 后 | 采样峰值堆 (MiB) 前 → 后 | 完整响应一致 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  const timing = ({ p50, p95 }) => `${p50.toFixed(2)} / ${p95.toFixed(2)}`;
  for (const [label, next] of Object.entries(after.results)) {
    const prev = before.results[label];
    lines.push(`| ${label} | ${timing(prev)} | ${timing(next)} | ${prev.coldFetches} → ${next.coldFetches} | ${prev.fetches} → ${next.fetches} | ${mib(prev.heap)} → ${mib(next.heap)} | ${prev.digest === next.digest ? '是' : '否'} |`);
  }
  const defaults = Object.keys(methodExamples);
  const passing = defaults.filter((method) => after.results[method].p95 < 10);
  lines.push('', `默认样例热态 P95 低于 10 ms 的方法为 ${passing.length} / ${defaults.length} 项。`);
  const annual = after.results['qizheng (全年周期)'];
  lines.push('', `七政全年周期首次采样 CPU 为 ${annual.firstCpu.toFixed(2)} ms。准备窗口缓存命中后的 P95 为 ${annual.p95.toFixed(2)} ms。`);
  if (values['heap-check']) {
    const limited = run(entry, ['--max-old-space-size=96', '--max-semi-space-size=4']);
    const p95 = Math.max(...defaults.map((method) => limited.results[method].p95));
    lines.push('', `Node 限制 old space 为 96 MiB 和 semi space 为 4 MiB 时，全部样例完成。采样峰值堆 ${mib(limited.peakHeap)} MiB，保留堆 ${mib(limited.retainedHeap)} MiB，默认样例最高 P95 ${p95.toFixed(2)} ms。`);
  }
  await writeFile(values.o, lines.join('\n') + '\n');
  assert.equal(passing.length, defaults.length, '至少一个默认样例的热态 P95 达到或超过 10 ms。');
  for (const [label, result] of Object.entries(after.results)) {
    assert.equal(result.digest, before.results[label].digest, `${label} 的完整响应发生变化。`);
    assert.equal(result.fetches, 0, `${label} 热态重新读取了资产。`);
  }
}
