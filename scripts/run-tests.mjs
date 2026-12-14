import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const testDirectory = join(root, 'tests');
const testFiles = readdirSync(testDirectory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.test.ts'))
  .map((entry) => join(entry.parentPath, entry.name))
  .sort();

if (!testFiles.length) throw new Error('No tests/**/*.test.ts files found.');

const args = process.argv.slice(2);
const requested = args[0] === '--full-delivery';
if (requested) args.shift();
if (requested && args.length) throw Error('test:full 不接受筛选参数，请用 test 做定向验证。');
const full = requested || process.env.MINGYU_FULL_DELIVERY === '1';
const strict = full && !args.length;
const report = strict ? [
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  '--test-reporter=./scripts/delivery-report.mjs', '--test-reporter-destination=stderr',
] : [];
console.log(strict ? '严格验收：48 项全量交付，跳过或漏验将失败。' : full
  ? '定向验证：启用全量交付数据，筛选结果不代表完整验收。'
  : '日常验证：跨端交付抽样，完整校验请运行 npm run test:full。');
// Each process loads its own TS modules and ephemeris data. Cap simultaneous
// cold starts on large machines while preserving explicit Node test options.
const concurrency = Math.max(1, Math.min(12, availableParallelism() - 1));
const runnerOptions = args.length ? args : [`--test-concurrency=${concurrency}`];
const isPerformanceTest = (file) => file.endsWith('-performance.test.ts');
const performanceTests = testFiles.filter(isPerformanceTest);
// Keep CPU measurements off the parallel test pool. Explicit runner options
// are forwarded to a single invocation so filters, reporters and shards still apply.
const batches = args.length || performanceTests.length === 0
  ? [testFiles]
  : [...performanceTests.map((file) => [file]), testFiles.filter((file) => !isPerformanceTest(file))];

if (strict && !testFiles.some(file => !isPerformanceTest(file))) throw Error('缺少非性能测试批次。');
for (const files of batches) {
  if (files.length === 0) continue;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--test', ...runnerOptions, ...report, ...files],
    { cwd: root, stdio: 'inherit', env: { ...process.env,
      ...(full && { MINGYU_FULL_DELIVERY: '1' }),
      MINGYU_DELIVERY_BATCH: files.every(isPerformanceTest) ? 'performance' : 'main',
    } },
  );
  if (result.error) throw result.error;
  process.exitCode ||= result.status ?? 1;
}
