// node --import tsx scripts/offline-generators/audit-western-daily.mjs [1|2|5]
// 仅测扫描器的真实冷缓存消耗。不同出生资料、子集和逐项 HTTP 复核见 audit-western-period.mjs。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe.ts';
import { DEFAULT_ASTROLABE_PERIOD_BODIES as bodies } from '../../src/core/worker-budget.ts';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
const { outputFiles: [source] } = await build({
  entryPoints: ['src/systems/astrolabe-period.ts'], bundle: true, minify: true, write: false,
  platform: 'node', format: 'esm', target: 'es2022',
  define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' },
  plugins: [{ name: 'observe-period-cost', setup(builder) {
    builder.onLoad({ filter: /astrolabe-period\.ts$/ }, async ({ path }) => {
      const code = await readFile(path, 'utf8');
      assert.ok(code.includes('  events.sort('));
      return { contents: code.replace('  events.sort(', '  globalThis.lastPeriodWeight = budget.used; events.sort('), loader: 'ts' };
    });
  } }],
});
const { createAstrolabePeriodCache, scanAstrolabePeriod } = await import('data:text/javascript;base64,' + Buffer.from(source.contents).toString('base64'));
const day = 86400000, until = Date.UTC(2101, 0, 1);
for (const days of process.argv[2] ? [Number(process.argv[2])] : [1, 2, 5]) {
  assert.ok([1, 2, 5].includes(days));
  const birth = { year: days === 5 ? 1924 : 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4,
    ...(days === 1 ? { timeZoneId: 'America/New_York' } : { timezone: 8 }) };
  const natal = await calculateAstrolabeIndependentData({ birth, options: { includeAsteroids: days === 1 } });
  const selected = days === 5 ? bodies.filter(x => x !== 'moon') : bodies;
  const since = Date.UTC(1900, 0, 1, days === 5 ? 22 : 12, days === 5 ? 10 : 0);
  let peak = 0, at, pages = 0, failures = 0;
  for (let t = since; t + days * day <= until; t += day) {
    const start = new Date(t).toISOString(), end = new Date(t + days * day).toISOString();
    delete globalThis.lastPeriodWeight;
    pages++;
    try {
      scanAstrolabePeriod({ start, end, bodies: selected, pageDays: days }, birth, natal, createAstrolabePeriodCache());
      assert.ok(globalThis.lastPeriodWeight > 0);
      if (globalThis.lastPeriodWeight > peak) { peak = globalThis.lastPeriodWeight; at = start; }
    } catch (error) {
      if (failures++ < 10) console.error(start, error.message);
    }
  }
  console.log({ days, pages, peak, at, failures });
  assert.equal(failures, 0);
}
