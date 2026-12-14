import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { TestContext } from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { domainErrorBodySchema } from '../../src/core/domain-error';
import type { StaticDatasetName } from '../../src/data/loaders/static-data';
import { localStaticDataset } from '../../src/systems/static-data-local';
import worker from '../../src/worker';
import { cpuPercentiles, formatPercentiles } from './cpu-percentiles';

export const currentTime = '2026-06-15T04:00:00Z';

export const exactClock = { kind: 'exact', hour: 14, minute: 30, second: 0 } as const;

export const birth = { year: 1990, month: 5, day: 15, timezone: 8, clock: exactClock };

export const unknownBirth = { ...birth, month: 6, clock: { kind: 'unknown' } } as const;

export const location = { latitude: 39.9, longitude: 116.4 };

export const env = { ENABLED_METHODS: 'astrolabe,astrolabe-range,bazi,bazi-ziwei,minglu,qimen-lifetime,qizheng,qizheng-range,ziwei', ASSETS: { async fetch(request: Request) {
  const [, kind, , file] = new URL(request.url).pathname.split('/');
  if (kind === 'asteroid-data') {
    const source = await readFile(resolve('src/systems/astrology/data', file.replace(/\.json$/, '_cheb.js')), 'utf8');
    const json = /^\/\/[^\n]*\nexport default ([\s\S]*);\s*$/.exec(source)?.[1];
    assert.ok(json);
    return new Response(json, { headers: { 'content-type': 'application/json' } });
  }
  if (kind === 'qizheng-period-data') {
    const json = await readFile(resolve('src/systems/qizheng/period-data', file), 'utf8');
    return new Response(json, { headers: { 'content-type': 'application/json' } });
  }
  const name = file?.replace(/\.json$/, '') as StaticDatasetName;
  return Response.json(await localStaticDataset(name));
} } };

export function post(path: string, body: unknown) {
  return new Request(`https://local${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

export const request = (path: string, body: unknown) => worker.fetch(post(path, body), env);

export const date = { year: 1990, month: 5, day: 15 };

export const aucklandBirth = { ...date, timeZoneId: 'Pacific/Auckland', timeStandard: 'true-solar', longitude: 174.76 } as const;

export const shanghaiSkyBirth = { ...date, hour: 14, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai', latitude: 31.2, longitude: 121.5 };

export const shanghaiRangeStart = '1990-05-15T05:30:00Z';

export const repeatedBirth = { year: 1969, month: 9, day: 30, timeZoneId: 'Pacific/Kwajalein', clock: { kind: 'unknown' } } as const;

export async function success(response: Response) {
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

export async function failure(response: Response, status: number, code: string, message?: RegExp) {
  assert.equal(response.status, status, await response.clone().text());
  const body = domainErrorBodySchema.parse(await response.json());
  assert.equal(body.code, code);
  if (message) assert.match(body.message, message);
}

export function promptBlock(text: string, heading: string): string {
  const block = text.split('\n\n').find((part) => part.startsWith(heading));
  assert.ok(block, heading);
  return block;
}

// Identical data URLs already share one ESM instance. Build it once per test process.
let minifiedWorker: Promise<typeof worker> | undefined;

export function loadMinifiedWorker() {
  return minifiedWorker ??= buildMinifiedWorker();
}

async function buildMinifiedWorker(): Promise<typeof worker> {
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild') as {
    build(options: Record<string, unknown>): Promise<{ outputFiles: [{ contents: Uint8Array }] }>;
  };
  const { outputFiles: [bundle] } = await build({
    entryPoints: ['src/worker.ts'], bundle: true, minify: true, write: false,
    platform: 'node', format: 'esm', target: 'es2022',
    define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' },
    plugins: [{ name: 'zod-locales-stub', setup(build: {
      onResolve(options: { filter: RegExp }, load: () => { path: string }): void;
    }) {
      build.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, () => ({ path: resolve('scripts/stubs/zod-locales.ts') }));
    } }],
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`)).default;
}

export const WORKER_CPU_BUDGET_MS = process.env.CI ? 35 : 10;

// Fixed windows avoid stopping on a lucky sample. Expand individual windows on failure.
export async function measureCpuWindows(
  t: TestContext, label: string, sampleWindow: (warmup: number) => Promise<{
    cpu: ReturnType<typeof cpuPercentiles>; wall?: ReturnType<typeof cpuPercentiles>;
  }>, initialWarmup: number, percentile: 'p50' | 'p95', limit: number,
) {
  const windows = [];
  for (let index = 0; index < 3; index++) {
    if (index) await new Promise(resolve => setTimeout(resolve, 150));
    windows.push(await sampleWindow(index ? 0 : initialWarmup));
  }
  const median = (key: 'p50' | 'p95') => cpuPercentiles(windows.map(({ cpu }) => cpu[key])).p50;
  const result = { p50: median('p50'), p95: median('p95') };
  if (result[percentile] >= limit || !process.threadCpuUsage) {
    windows.forEach(({ cpu, wall }, index) => {
      t.diagnostic(`${label} window ${index + 1}: ${formatPercentiles(cpu)}` +
        (wall ? `, wall ${formatPercentiles(wall)}` : ''));
    });
  }
  t.diagnostic(`${label} median ${formatPercentiles(result)}, ${percentile} limit ${limit} ms`);
  return result;
}

export async function measureWarmCpu(t: TestContext, label: string, send: () => Promise<Response>, status: number,
  initialWarmup = 5, limitMs = WORKER_CPU_BUDGET_MS, sampleCount = 7, budgetPercentile: 'p50' | 'p95' = 'p50',
) {
  const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
  const cpuScope = process.threadCpuUsage ? 'main-thread CPU' : 'process CPU';
  async function sampleWindow(warmup: number) {
    const cpuSamples: number[] = [];
    const wallSamples: number[] = [];
    for (let i = 0; i < warmup + sampleCount; i++) {
      const wallStart = performance.now();
      const cpuStart = cpuUsage();
      const response = await send();
      const cpuDelta = cpuUsage(cpuStart);
      const wallMs = performance.now() - wallStart;
      const cpuMs = (cpuDelta.user + cpuDelta.system) / 1_000;
      if (response.status !== status) assert.equal(response.status, status, await response.clone().text());
      await response.arrayBuffer();
      if (i >= warmup) {
        cpuSamples.push(cpuMs);
        wallSamples.push(wallMs);
      }
    }
    return { cpu: cpuPercentiles(cpuSamples), wall: cpuPercentiles(wallSamples) };
  }

  const cpu = await measureCpuWindows(t, `${label} (${sampleCount} HTTP ${status} per window, warm ${cpuScope})`,
    sampleWindow, initialWarmup, budgetPercentile, limitMs);
  if (!process.threadCpuUsage) t.diagnostic('Thread CPU timing unavailable. Use the wall median for comparison.');
  assert.ok(cpu.p50 < limitMs, `${label} median warm ${cpuScope} was ${cpu.p50.toFixed(3)} ms`);
  if (budgetPercentile === 'p95') assert.ok(cpu.p95 < limitMs, `${label} P95 warm ${cpuScope} was ${cpu.p95.toFixed(3)} ms`);
}

export function readRebuildRecipe(token: string) {
  assert.match(token, /^mingyu:v2:d2:/u);
  return JSON.parse(inflateRawSync(Buffer.from(token.slice('mingyu:v2:d2:'.length), 'base64url')).toString());
}

export function encodeRebuildRecipe(recipe: object) {
  return `mingyu:v2:d2:${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
}
