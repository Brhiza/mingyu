import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { staticDataSpecs } from '../static-data-version.mjs';

export async function buildWorker(root, output, wrangler) {
  const build = execFileSync(process.execPath, [wrangler, 'deploy', '--dry-run', '--outdir', output, '--metafile', join(output, 'meta.json')], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_LOG_PATH: join(output, 'logs') },
  });
  console.log(build.trim());
  const metadata = JSON.parse(await readFile(join(output, 'meta.json'), 'utf8'));
  const totalWorkerBytes = Object.entries(metadata.outputs ?? {}).reduce(
    (sum, [file, item]) => (file.endsWith('.map') ? sum : sum + (item?.bytes ?? 0)),
    0,
  );
  const workerBundle = await readFile(join(output, 'worker.js'));
  const workerGzipBytes = gzipSync(workerBundle).length;
  console.log(
    `Worker 构建体积：${(totalWorkerBytes / 1024).toFixed(1)} KiB raw（worker.js ${(workerBundle.length / 1024).toFixed(1)} KiB raw / ${(workerGzipBytes / 1024).toFixed(1)} KiB gzip）`,
  );
  // Cloudflare Workers 免费/付费版已统一为 64 MiB 未压缩上限；此红线用于防止误打包大字库/典籍。
  assert.ok(
    totalWorkerBytes > 0 && totalWorkerBytes < 9000 * 1024,
    `Worker 上传总体积超出红线（${(totalWorkerBytes / 1024).toFixed(1)} KiB >= 9000 KiB）`,
  );
  assert.ok(
    workerGzipBytes > 0 && workerGzipBytes < 3000 * 1024,
    `Worker gzip 体积超出红线（${(workerGzipBytes / 1024).toFixed(1)} KiB >= 3000 KiB）`,
  );
  const headersContent = await readFile(join(root, 'dist/_headers'), 'utf8');
  assert.ok(headersContent.includes('/assets/*') && headersContent.includes('immutable'), 'dist/_headers 缺少 /assets/* immutable 缓存头');
  assert.ok(headersContent.includes('/static-data/*') && headersContent.includes('immutable'), 'dist/_headers 缺少 /static-data/* immutable 缓存头');
  assert.ok(headersContent.includes('/qizheng-period-data/*') && headersContent.includes('immutable'), 'dist/_headers 缺少 /qizheng-period-data/* immutable 缓存头');
  return metadata;
}

export function checkWorkerInputs(metadata) {
  const workerOutput = Object.entries(metadata.outputs).find(([name]) => name.endsWith('/worker.js') || name === 'worker.js')?.[1];
  assert.ok(workerOutput, '缺少 Worker 构建产物');
  const legacy = Object.keys(workerOutput.inputs).filter((path) => path.includes('packages/core/') || path.includes('src/legacy-') || path.includes('tests/legacy/'));
  assert.deepEqual(legacy, [], '独立术数 Worker 不得引用旧核心');
  assert.ok(!Object.keys(workerOutput.inputs).some((path) => /src\/data\/characters\/(?:index|search-order|(?:definitions|references)-\d\d)\.json$/.test(path)), '字库索引、字义和字典原文不应打入 Worker');
  assert.ok(!Object.keys(workerOutput.inputs).some((path) => /src\/systems\/astrology\/data\/(ceres|pallas|juno|vesta)_cheb\.js$/.test(path)), '四颗小行星星历不应打入 Worker');
  const inputKeys = Object.keys(workerOutput.inputs);
  assert.ok(inputKeys.some((path) => path.endsWith('scripts/stubs/zod-locales.ts')), 'Worker 应命中 scripts/stubs/zod-locales.ts 语种裁剪桩');
  const extraZodLocales = inputKeys.filter((path) => /zod\/v4\/locales\/(?!en\.js$|zh-CN\.js$|zh-TW\.js$)/.test(path));
  assert.deepEqual(extraZodLocales, [], 'Worker 不得打包非中英 Zod 语种文件');
  assert.ok(inputKeys.some((path) => path.endsWith('scripts/stubs/mcp-ajv-validator.ts')), 'Worker 应命中 scripts/stubs/mcp-ajv-validator.ts 校验裁剪桩');
  const forbiddenAjv = inputKeys.filter((path) => /(?:^|\/)node_modules\/(?:ajv|ajv-formats|fast-uri|json-schema-traverse|fast-deep-equal)\//.test(path));
  assert.deepEqual(forbiddenAjv, [], 'Worker 不得打包 ajv 及其传递依赖');
  for (const spec of staticDataSpecs) {
    assert.ok(!inputKeys.some((path) => path.endsWith(spec.relativePath)), `静态典籍资源不应打入 Worker：${spec.relativePath}`);
  }
  return workerOutput.inputs;
}
