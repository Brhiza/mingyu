import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const methods = ['astrolabe-range', 'qizheng-range'] as const;
type RangeMethod = typeof methods[number];
const endpoint = 'https://worker.test/api/calculate';
let bundleDir: string;

before(async () => {
  bundleDir = await mkdtemp(join(tmpdir(), 'mingyu-range-cli-'));
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild');
  await build({
    entryPoints: {
      'astrolabe-range': 'scripts/astrolabe-range.ts',
      'qizheng-range': 'scripts/qizheng-range.ts',
      'worker-fetch': 'tests/cli/worker-fetch.ts',
    },
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    outdir: bundleDir,
    outExtension: { '.js': '.mjs' },
  });
});

after(async () => {
  if (bundleDir) await rm(bundleDir, { recursive: true, force: true });
});

function runArgs(method: RangeMethod, args: string[]) {
  const preload = args.includes(endpoint) ? ['--import', join(bundleDir, 'worker-fetch.mjs')] : [];
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [...preload, join(bundleDir, method + '.mjs'), ...args], {
      env: { ...process.env, MINGYU_ACCESS_TOKEN: 'range-test-token', MINGYU_TEST_RANGE_METHOD: method },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const birth = { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 };
const range = { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:54+08:00', pageSize: 2 };

for (const method of methods) {
  test(`${method} 本地和带访问令牌的远端分页结果一致并可追问`, async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'mingyu-range-input-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const input = join(directory, 'input.json');
    const saved = join(directory, 'saved.json');
    const prompt = method === 'astrolabe-range' ? { topic: 'career', schools: ['traditional'] } : { topicId: 'career' };
    await writeFile(input, JSON.stringify({ question: '候选盘？', birth, range, prompt }));

    const local = await runArgs(method, [input]);
    const remote = await runArgs(method, [input, endpoint]);
    assert.equal(local.code, 0, local.stderr);
    assert.equal(remote.code, 0, remote.stderr);
    assert.equal(remote.stderr.match(/Worker pagination request/g)?.length, 3);
    assert.match(remote.stderr, /6\/6 秒/);
    const a = JSON.parse(local.stdout);
    const b = JSON.parse(remote.stdout);
    assert.equal(a.kind, `${method}-collection`);
    assert.equal(a.method, method);
    assert.ok(Number.isFinite(Date.parse(a.currentTime)));
    assert.equal(a.data.range.complete, true);
    assert.deepEqual(a.promptOptions, prompt);
    assert.deepEqual(a.data, b.data);

    await writeFile(saved, remote.stdout);
    const next = await runArgs(method, ['--reprompt', saved, '后续问题', endpoint]);
    assert.equal(next.code, 0, next.stderr);
    assert.equal(next.stderr.match(/Worker pagination request/g)?.length, 3);
    const continued = JSON.parse(next.stdout);
    assert.deepEqual(continued.data, b.data);
    assert.equal(continued.currentTime, b.currentTime);
    assert.deepEqual(continued.promptOptions, b.promptOptions);
    assert.match(continued.prompt.text, /后续问题/);

    const chart = b.data.branches[0].first;
    if (method === 'astrolabe-range') chart.points[0].longitude += 1;
    else chart.mingGong = -1;
    await writeFile(saved, JSON.stringify(b));
    const altered = await runArgs(method, ['--reprompt', saved, '后续问题']);
    assert.equal(altered.code, 1);
    assert.equal(altered.stdout, '');
    assert.match(altered.stderr, /不一致/);

    if (method === 'qizheng-range') {
      b.currentTime = 'next monday';
      await writeFile(saved, JSON.stringify(b));
      const invalidTime = await runArgs(method, ['--reprompt', saved, '后续问题']);
      assert.equal(invalidTime.code, 1);
      assert.match(invalidTime.stderr, /类型或起始资料/);
    } else {
      const invalidEndpoint = await runArgs(method, [input, 'file:///tmp/invalid']);
      assert.equal(invalidEndpoint.code, 1);
      assert.match(invalidEndpoint.stderr, /http 或 https/);
    }
  });
}

test('命令行汇总当前周期页的全部出生候选并保留下一周期游标', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mingyu-astro-period-cli-'));
  const file = join(directory, 'input.json');
  await writeFile(file, JSON.stringify({ question: '周期候选？', birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 }, range: { start: '1990-05-15T14:30:00+08:00', end: '1990-05-15T14:30:03+08:00' }, flow: { reference: { kind: 'year', year: 2025 }, techniques: ['transit'], period: { start: '2025-03-14T00:00:00Z', end: '2025-03-16T00:00:00Z', pageDays: 1, kinds: ['moon_phase', 'eclipse'] } } }));
  try {
    const result = await runArgs('astrolabe-range', [file]); assert.equal(result.code, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(data.data.range.complete, true);
    assert.equal(data.data.branches[0].first.flow.period.page.nextCursor, '2025-03-15T00:00:00.000Z');
    assert.match(data.prompt.text, /【解读与交付契约】/);
    assert.match(data.prompt.text, /周期事件出生范围/); assert.match(result.stderr, /3\/3 秒/);
    const saved = join(directory, 'saved.json'); await writeFile(saved, result.stdout);
    const continued = await runArgs('astrolabe-range', ['--reprompt', saved, '周期追问']); assert.equal(continued.code, 0, continued.stderr);
    const next = JSON.parse(continued.stdout); assert.equal(next.data.branches[0].first.flow.period.page.nextCursor, '2025-03-15T00:00:00.000Z');
    assert.match(next.prompt.text, /【解读与交付契约】/);
    assert.match(next.prompt.text, /周期追问/); assert.match(next.prompt.text, /周期事件出生范围/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
