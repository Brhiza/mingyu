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

for (const files of batches) {
  if (files.length === 0) continue;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--test', ...runnerOptions, ...files],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  process.exitCode ||= result.status ?? 1;
}
