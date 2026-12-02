import { isCompleteOfflineCore, isOfflineManifestItem } from '../src/shared/offline-manifest-rules.mjs';
import assert from 'node:assert/strict';
import { calendarExamples, methodExamples } from './method-examples.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { characterVersion } from './character-version.mjs';
import { qizhengPeriodAssets } from './qizheng-period-version.mjs';
import { asteroidAssets } from './asteroid-version.mjs';
import { staticDataAssets, staticDataSpecs } from './static-data-version.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export function resolveDynamicManifestEntry(manifest, sourcePath) {
  const name = sourcePath.split('/').at(-1).replace(/\.[^.]+$/, '');
  const exact = Object.entries(manifest).filter(([key, entry]) =>
    entry.isDynamicEntry && (key === sourcePath || entry.src === sourcePath));
  const candidates = exact.length ? exact : Object.entries(manifest).filter(([, entry]) =>
    entry.isDynamicEntry && !entry.src && entry.name === name);
  assert.equal(candidates.length, 1, `构建清单中应有唯一动态入口：${sourcePath}（${candidates.map(([key]) => key).join(', ')}）`);
  return candidates[0][0];
}

export function collectStaticManifestDeps(manifest, entryKey, seen = new Set()) {
  if (seen.has(entryKey)) return seen;
  const entry = manifest[entryKey];
  assert.ok(entry?.file, `构建清单缺少静态依赖：${entryKey}`);
  seen.add(entryKey);
  for (const dependency of entry.imports ?? []) {
    collectStaticManifestDeps(manifest, dependency, seen);
  }
  return seen;
}

export function checkResultPageClosure(manifest) {
  const key = resolveDynamicManifestEntry(manifest, 'src/v2-ui/result-page.ts');
  const deps = [...collectStaticManifestDeps(manifest, key)];
  for (const forbidden of ['vendor-zod', 'location', 'local-agent', 'multi-hecan', 'situation-digest']) {
    assert.ok(
      !deps.some((dep) => dep.includes(forbidden) || manifest[dep].file.includes(forbidden)),
      `result-page.ts 不应静态依赖 ${forbidden}：${deps.join(', ')}`,
    );
  }
}

async function checkWorkerProfile(output, wrangler) {
  // Uses the same Wrangler build as deployment; run pnpm build first.
  const manifest = JSON.parse(await readFile(join(root, 'dist-independent/.vite/manifest.json'), 'utf8'));
  const webSources = Object.keys(manifest);
  assert.ok(!webSources.some((path) => path.includes('src/legacy-') || path.includes('tests/legacy/') || path.includes('packages/core/')), '精简网页不得引用旧核心');
  assert.ok(!webSources.some((path) => /src\/data\/characters\/(?:index|search-order|(?:definitions|references)-\d\d)\.json$/.test(path)), '网页和 Worker 应共用静态字库，不重复打包索引、字义和原文');
  assert.ok(!webSources.some((path) => /src\/systems\/astrology\/data\/(ceres|pallas|juno|vesta)_cheb\.js$/.test(path)), '网页和 Worker 应共用小行星星历，不重复打包脚本');
  for (const spec of staticDataSpecs) {
    assert.ok(!webSources.includes(spec.relativePath), `网页主包不应静态打入静态典籍：${spec.relativePath}`);
  }
  const builtAssetFiles = await readdir(join(root, 'dist-independent/assets'));
  const calcWorkerFile = builtAssetFiles.find((name) => /^calc\.worker-.*\.js$/.test(name));
  const rangeWorkerFile = builtAssetFiles.find((name) => /^range\.worker-.*\.js$/.test(name));
  assert.equal(calcWorkerFile, undefined, `常规算盘已回迁主线程按需加载，不应再生成 calc.worker：${calcWorkerFile}`);
  assert.ok(rangeWorkerFile, '独立网页缺少 range.worker 构建产物');
  const rangeWorkerStat = await stat(join(root, 'dist-independent/assets', rangeWorkerFile));
  assert.ok(rangeWorkerStat.size < 100 * 1024, `range.worker 入口体积过大（应已拆分为按需导入）：${rangeWorkerStat.size} B`);
  const entryStaticImports = Array.isArray(manifest['index.html']?.imports) ? manifest['index.html'].imports : [];
  assert.ok(
    !entryStaticImports.some((imp) => /(?:^|[_/])(?:calculate|reprompt)-/.test(imp)),
    `首屏入口不应静态打入 calculate/reprompt：${entryStaticImports.join(', ')}`,
  );
  const homeClosureFiles = new Set();
  for (const key of collectStaticManifestDeps(manifest, 'index.html')) {
    const entry = manifest[key];
    if (entry?.file) homeClosureFiles.add(entry.file);
    for (const cssFile of entry?.css ?? []) homeClosureFiles.add(cssFile);
  }
  for (const name of ['vendor-astronomy-engine', 'vendor-caelus']) {
    const file = builtAssetFiles.find((entry) => entry.startsWith(`${name}-`) && entry.endsWith('.js'));
    assert.ok(file, `缺少天文分片：${name}`);
    assert.ok(!homeClosureFiles.has(`assets/${file}`), `首页静态闭包不应加载 ${file}`);
    assert.ok((await stat(join(root, 'dist-independent/assets', file))).size < 500_000, `天文分片超过 500 kB：${file}`);
  }
  let homeClosureRawBytes = 0;
  let homeClosureGzipBytes = 0;
  for (const relPath of homeClosureFiles) {
    const buf = await readFile(join(root, 'dist-independent', relPath));
    homeClosureRawBytes += buf.length;
    homeClosureGzipBytes += gzipSync(buf).length;
  }
  console.log(
    `首页静态闭包：${homeClosureFiles.size} 个文件，${(homeClosureRawBytes / 1024).toFixed(1)} KiB raw / ${(homeClosureGzipBytes / 1024).toFixed(1)} KiB gzip`,
  );
  assert.ok(
    homeClosureRawBytes > 0 && homeClosureRawBytes < 1400 * 1024,
    `首页静态闭包原始体积超出红线（${(homeClosureRawBytes / 1024).toFixed(1)} KiB >= 1400 KiB）`,
  );
  assert.ok(
    homeClosureGzipBytes > 0 && homeClosureGzipBytes <= 275 * 1024,
    `首页静态闭包 gzip 体积超出红线（${(homeClosureGzipBytes / 1024).toFixed(1)} KiB > 275 KiB）`,
  );
  for (const chunkBase of ['huangji-tables', 'zhuge', 'ssgw', 'pillars']) {
    const matched = builtAssetFiles.filter((name) => name.startsWith(`${chunkBase}-`) && name.endsWith('.js'));
    assert.equal(matched.length, 1, `构建目录中 ${chunkBase} 应仅有 1 份按需分片，不应主包/Worker 重复打包（当前：${matched.join(', ')}）`);
  }
  const moduleNames = { calendar: 'calendar-tool', 'wuyun-liuqi': 'wuyun', 'huangji-jingshi': 'huangji-chart' };
  for (const method of Object.keys(methodExamples)) {
    const name = moduleNames[method] ?? method;
    assert.ok(
      builtAssetFiles.some((file) => file.startsWith(`${name}-`) && file.endsWith('.js')),
      `独立网页缺少 ${method} (${name}) 按需分片`,
    );
  }
  checkResultPageClosure(manifest);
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
  const headersContent = await readFile(join(root, 'dist-independent/_headers'), 'utf8');
  assert.ok(headersContent.includes('/assets/*') && headersContent.includes('immutable'), 'dist-independent/_headers 缺少 /assets/* immutable 缓存头');
  assert.ok(headersContent.includes('/static-data/*') && headersContent.includes('immutable'), 'dist-independent/_headers 缺少 /static-data/* immutable 缓存头');
  assert.ok(headersContent.includes('/qizheng-period-data/*') && headersContent.includes('immutable'), 'dist-independent/_headers 缺少 /qizheng-period-data/* immutable 缓存头');

  const fortuneKey = resolveDynamicManifestEntry(manifest, 'src/systems/fortune.ts');
  const fortuneDeps = [...collectStaticManifestDeps(manifest, fortuneKey)];
  for (const forbidden of ['vendor-zod', 'situation-digest', 'astrolabe', 'bazi', 'ziwei']) {
    assert.ok(
      !fortuneDeps.some((dep) => dep.includes(forbidden) || String(manifest[dep]?.file || '').includes(forbidden)),
      `fortune.ts 不应静态依赖 ${forbidden}：${fortuneDeps.join(', ')}`,
    );
  }
  const workerOutput = Object.entries(metadata.outputs).find(([name]) => name.endsWith('/worker.js') || name === 'worker.js')?.[1];
  assert.ok(workerOutput, '缺少 Worker 构建产物');
  const legacy = Object.keys(workerOutput.inputs).filter((path) => path.includes('packages/core/') || path.includes('src/legacy-') || path.includes('tests/legacy/'));
  assert.deepEqual(legacy, [], '独立术数 Worker 不得引用旧核心');
  assert.ok(!Object.keys(workerOutput.inputs).some((path) => /src\/data\/characters\/(?:index|search-order|(?:definitions|references)-\d\d)\.json$/.test(path)), '字库索引、字义和字典原文不应打入 Worker');
  assert.ok(!Object.keys(workerOutput.inputs).some((path) => /src\/systems\/astrology\/data\/(ceres|pallas|juno|vesta)_cheb\.js$/.test(path)), '四颗小行星星历不应打入 Worker');
  for (const spec of staticDataSpecs) {
    assert.ok(!Object.keys(workerOutput.inputs).some((path) => path.endsWith(spec.relativePath)), `静态典籍资源不应打入 Worker：${spec.relativePath}`);
  }
  const asteroidDirectory = join(root, 'src/systems/astrology/data');
  const asteroids = asteroidAssets(asteroidDirectory);
  const asteroidVersion = JSON.parse(await readFile(join(asteroidDirectory, 'version.json'), 'utf8')).version;
  assert.equal(asteroids.version, asteroidVersion, '小行星星历版本与内容不一致');
  for (const [name, contents] of Object.entries(asteroids.assets)) {
    assert.equal(await readFile(join(root, 'dist-independent/asteroid-data', asteroidVersion, name), 'utf8'), contents, `星历资源不一致：${name}`);
  }
  const qizhengPeriods = qizhengPeriodAssets(root);
  assert.ok(!Object.keys(workerOutput.inputs).some((path) => path.includes('/qizheng/period-data/shard-')), '七政周期分片不应打入 Worker');
  for (const [name, contents] of Object.entries(qizhengPeriods.files)) {
    assert.deepEqual(await readFile(join(root, 'dist-independent/qizheng-period-data', qizhengPeriods.version, name)), contents);
  }
  const offlineManifest = JSON.parse(await readFile(join(root, 'dist-independent/pwa-offline-manifest.json'), 'utf8'));
  assert.match(String(offlineManifest.version ?? ''), /^[a-f0-9]{8}$/, 'pwa-offline-manifest.json version 格式无效');
  assert.ok(isCompleteOfflineCore(offlineManifest.coreAssets, offlineManifest.shellAssets), 'pwa-offline-manifest.json 核心资源不完整或重复');
  assert.deepEqual(new Set(offlineManifest.shellAssets), new Set([...homeClosureFiles].map((file) => `/${file}`)),
    '离线清单中的核心壳必须覆盖首页静态闭包');
  assert.ok(Array.isArray(offlineManifest.characterAssets) && offlineManifest.characterAssets.length > 0, 'pwa-offline-manifest.json 缺少 characterAssets');
  for (const item of offlineManifest.characterAssets) {
    assert.ok(
      isOfflineManifestItem(item, 'characters'),
      `pwa-offline-manifest.json characterAssets 存在非法条目：${JSON.stringify(item)}`,
    );
  }
  const coreUrls = new Set(offlineManifest.coreAssets.map((item) => item.url));
  for (const name of Object.keys(qizhengPeriods.files)) {
    const expectedUrl = `/qizheng-period-data/${qizhengPeriods.version}/${name}`;
    assert.ok(coreUrls.has(expectedUrl), `pwa-offline-manifest.json 缺少七政周期分片：${expectedUrl}`);
  }
  const staticAssetsBundle = staticDataAssets(root);
  const staticDataVersion = JSON.parse(await readFile(join(root, 'src/data/static-data-version.json'), 'utf8')).version;
  assert.equal(staticAssetsBundle.version, staticDataVersion, '静态典籍资源版本与内容不一致');
  for (const [name, contents] of Object.entries(staticAssetsBundle.files)) {
    assert.deepEqual(await readFile(join(root, 'dist-independent/static-data', staticDataVersion, name)), contents, `静态典籍资源不一致：${name}`);
  }
  const { version: dictionaryVersion } = JSON.parse(await readFile(join(root, 'src/data/characters/version.json'), 'utf8'));
  assert.equal(characterVersion(join(root, 'src/data/characters')), dictionaryVersion, '字库版本与内容不一致');
  for (const name of ['index.json', 'search-order.json']) {
    assert.deepEqual(await readFile(join(root, 'dist-independent/character-data', dictionaryVersion, name)), await readFile(join(root, 'src/data/characters', name)), `静态字库索引不一致：${name}`);
  }
  for (const kind of ['definitions', 'references']) for (let shard = 0; shard < 32; shard++) {
    const name = `${kind}-${String(shard).padStart(2, '0')}.json`;
    assert.deepEqual(await readFile(join(root, 'dist-independent/character-data', dictionaryVersion, name)), await readFile(join(root, 'src/data/characters', name)), `静态字库分片不一致：${name}`);
  }

  const worker = (await import(pathToFileURL(join(output, 'worker.js')).href)).default;
  let missingAsteroid = false;
  const asteroidRequests = [];
  const qizhengPeriodRequests = [];
  const staticFileSet = new Set(Object.keys(staticAssetsBundle.files));
  const env = { ASSETS: { fetch: async (request) => {
    const path = new URL(request.url).pathname;
    if (path.startsWith(`/asteroid-data/${asteroidVersion}/`)) {
      asteroidRequests.push(path);
      if (missingAsteroid) return new Response('missing', { status: 404 });
      return new Response(await readFile(join(root, 'dist-independent', path)), { headers: { 'content-type': 'application/json' } });
    }
    if (path.startsWith(`/qizheng-period-data/${qizhengPeriods.version}/`)) {
      const file = path.split('/').at(-1);
      if (!Object.hasOwn(qizhengPeriods.files, file)) return new Response('missing', { status: 404 });
      qizhengPeriodRequests.push(path);
      return new Response(qizhengPeriods.files[file], { headers: { 'content-type': 'application/json' } });
    }
    if (path.startsWith(`/static-data/${staticDataVersion}/`)) {
      const fileName = path.slice(`/static-data/${staticDataVersion}/`.length);
      if (!staticFileSet.has(fileName)) return new Response('missing', { status: 404 });
      return new Response(await readFile(join(root, 'dist-independent', path)), { headers: { 'content-type': 'application/json' } });
    }
    if (new RegExp(`^/character-data/${dictionaryVersion}/(?:index|search-order|(?:definitions|references)-\\d\\d)\\.json$`).test(path)) {
      return new Response(await readFile(join(root, 'dist-independent', path)), { headers: { 'content-type': 'application/json' } });
    }
    return new Response('asset');
  } } };
  async function request(path, body, settings = env, target = worker) {
    const headers = { accept: 'application/json, text/event-stream' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await target.fetch(new Request(`http://local${path}`, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }), headers,
    }), settings);
    return { status: response.status, json: await response.json() };
  }
  const asteroidInput = { ...methodExamples.astrolabe, currentTime: '2025-01-01T00:00:00Z', options: { includeAsteroids: true } };
  const withoutAsteroids = await request('/api/calculate', { method: 'astrolabe', input: { ...asteroidInput, options: { includeAsteroids: false } } });
  assert.equal(withoutAsteroids.status, 200);
  assert.equal(asteroidRequests.length, 0, '普通本命盘不应加载小行星星历');
  missingAsteroid = true;
  const unavailable = await request('/api/calculate', { method: 'astrolabe', input: asteroidInput });
  assert.equal(unavailable.status, 503); assert.match(unavailable.json.error, /星历资源缺失/);
  missingAsteroid = false;
  asteroidRequests.length = 0;
  const asteroidResult = await request('/api/calculate', { method: 'astrolabe', input: asteroidInput });
  assert.equal(asteroidResult.status, 200, JSON.stringify(asteroidResult.json));
  assert.equal(asteroidResult.json.data.points.length, 17);
  assert.equal(asteroidRequests.length, 4);
  const localResult = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
    `import {calculate} from './src/core.ts'; console.log(JSON.stringify(await calculate('astrolabe', ${JSON.stringify(asteroidInput)})));`], { cwd: root, encoding: 'utf8' }));
  assert.deepEqual(asteroidResult.json, localResult, 'Worker 小行星盘与本地实现不一致');
  assert.equal((await request('/api/prompt', { method: 'astrolabe', result: asteroidResult.json, question: '继续追问' })).status, 200);
  assert.equal(asteroidRequests.length, 4, '同一 Worker 实例的后续追问应复用已加载星历');
  for (const method of ['astrolabe-synastry', 'astrolabe-range']) {
    const fresh = (await import(`${pathToFileURL(join(output, 'worker.js')).href}?${method}`)).default;
    const input = { ...methodExamples[method], currentTime: '2025-01-01T00:00:00Z', ...(method === 'astrolabe-range' ? { options: { includeAsteroids: true } } : {}) };
    missingAsteroid = true;
    const missing = await request('/api/calculate', { method, input }, env, fresh);
    assert.equal(missing.status, 503, method); assert.match(missing.json.error, /星历资源缺失/, method);
    missingAsteroid = false;
    asteroidRequests.length = 0;
    const computed = await request('/api/calculate', { method, input }, env, fresh);
    assert.equal(computed.status, 200, JSON.stringify(computed.json));
    assert.equal(asteroidRequests.length, 4, method);
    const local = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      `import {calculate} from './src/core.ts'; console.log(JSON.stringify(await calculate(${JSON.stringify(method)}, ${JSON.stringify(input)})));`], { cwd: root, encoding: 'utf8' }));
    assert.deepEqual(computed.json, local, `Worker ${method} 与本地实现不一致`);
    assert.equal((await request('/api/prompt', { method, result: computed.json, question: '继续追问' }, env, fresh)).status, 200, method);
  }
  const mcpFresh = (await import(`${pathToFileURL(join(output, 'worker.js')).href}?mcp-asteroids`)).default;
  asteroidRequests.length = 0;
  const mcpAsteroid = await request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'astrolabe', arguments: asteroidInput } }, env, mcpFresh);
  assert.equal(mcpAsteroid.status, 200);
  assert.deepEqual(mcpAsteroid.json.result.structuredContent, localResult);
  assert.equal(asteroidRequests.length, 4, '远程 MCP 首次调用应按需加载小行星星历');
  const mcpFollow = await request('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'reprompt', arguments: { method: 'astrolabe', result: mcpAsteroid.json.result.structuredContent, question: '继续追问' } } }, env, mcpFresh);
  assert.equal(mcpFollow.status, 200); assert.match(mcpFollow.json.result.structuredContent.prompt.text, /继续追问/);
  assert.equal(asteroidRequests.length, 4);
  const { version: packageVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const expected = Object.keys(methodExamples);
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.version, packageVersion, '/api/health version 应与 package.json 一致');
  const methods = await request('/api/methods');
  assert.deepEqual(methods.json.methods, expected);
  const schema = await request('/api/schema');
  assert.deepEqual(Object.keys(schema.json.methods), expected);
  assert.deepEqual(schema.json.reprompt.properties.method.enum, expected);
  const catalog = await request('/api/prompts');
  assert.deepEqual(Object.keys(catalog.json.methods), expected);
  const oneSchema = await request('/api/schema?method=tarot');
  const oneCatalog = await request('/api/prompts?method=tarot');
  assert.equal(oneSchema.status, 200); assert.deepEqual(Object.keys(oneSchema.json.methods), ['tarot']);
  assert.deepEqual(oneSchema.json.methods.tarot, schema.json.methods.tarot);
  assert.deepEqual(oneSchema.json.reprompt.properties.method.enum, ['tarot']);
  assert.equal(oneCatalog.status, 200); assert.deepEqual(oneCatalog.json.methods, { tarot: catalog.json.methods.tarot });
  assert.equal((await request('/api/schema?method=tarot&method=liuyao')).status, 400);
  assert.equal((await request('/api/prompts?method=unknown')).status, 400);

  for (const [method, input] of Object.entries(methodExamples)) {
    const computed = await request('/api/calculate', { method, input: { ...input, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `${method} 计算失败`);
    const next = await request('/api/prompt', { method, result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `${method} 追问失败`);
    assert.match(next.json.prompt.text, /继续追问/);
  }
  const baziTimelineInput = { ...methodExamples.bazi, timelineYear: 2024, currentTime: '2025-01-01T00:00:00Z' };
  const baziTimeline = await request('/api/calculate', { method: 'bazi', input: baziTimelineInput });
  assert.equal(baziTimeline.status, 200);
  assert.equal(baziTimeline.json.data.timeline.segments.length, 12);
  const baziTimelineFollow = await request('/api/prompt', { method: 'bazi', result: baziTimeline.json, question: '继续问' });
  assert.equal(baziTimelineFollow.status, 200); assert.match(baziTimelineFollow.json.prompt.text, /2024立春年流月时间线/);
  const baziTimelineMcp = await request('/mcp', { jsonrpc: '2.0', id: 50, method: 'tools/call', params: { name: 'bazi', arguments: baziTimelineInput } });
  assert.deepEqual(baziTimelineMcp.json.result.structuredContent.data.timeline, baziTimeline.json.data.timeline);
  for (const [method, input] of [
    ['almanac', { question: '问题', topic: 'travel', startDate: '2057-09-28', endDate: '2057-09-28' }],
    ['qimen', { question: '问题', range: { start: '2057-09-27T15:30:00Z', end: '2057-09-27T16:30:00Z' }, qimen: { scope: 'month' } }],
  ]) {
    const result = await request('/api/calculate', { method, input });
    assert.equal(result.status, 200, method); assert.match(result.json.prompt.text, /香港天文台预测中相差一天/);
    const follow = await request('/api/prompt', { method, result: result.json, question: '继续问' });
    assert.equal(follow.status, 200, method); assert.match(follow.json.prompt.text, /香港天文台预测中相差一天/);
  }
  for (const calendar of calendarExamples) {
    const input = { question: '问题', calendar };
    const result = await request('/api/calculate', { method: 'calendar', input });
    assert.equal(result.status, 200, `${calendar.kind} 计算失败`);
    assert.equal(result.json.data.result.kind, calendar.kind);
    assert.equal((await request('/api/prompt', { method: 'calendar', result: result.json, question: '继续问' })).status, 200);
    const mcp = await request('/mcp', { jsonrpc: '2.0', id: 51, method: 'tools/call', params: { name: 'calendar', arguments: input } });
    assert.equal(mcp.json.result.structuredContent.data.result.kind, calendar.kind);
  }
  const zhouyiSearch = await request('/api/calculate', { method: 'zhouyi', input: { query: { kind: 'search', text: '天行健' }, question: '问题' } });
  assert.equal(zhouyiSearch.status, 200);
  assert.ok(zhouyiSearch.json.data.result.items.some((item) => item.id === 1));
  for (const method of ['liuyao', 'meihua']) {
    const result = await request('/api/calculate', { method, input: { ...methodExamples[method], prompt: { includeClassics: true } } });
    assert.equal(result.status, 200); assert.match(result.json.prompt.text, /经文来源.*CC BY-SA 4\.0/);
    const follow = await request('/api/prompt', { method, result: result.json, question: '继续问', prompt: { includeClassics: true } });
    assert.equal(follow.status, 200); assert.match(follow.json.prompt.text, /经文来源/);
  }
  const missingStaticWorker = (await import(`${pathToFileURL(join(output, 'worker.js')).href}?missing-static`)).default;
  const missingStaticRes = await request('/api/calculate', { method: 'zhuge', input: methodExamples.zhuge }, { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } }, missingStaticWorker);
  assert.equal(missingStaticRes.status, 503);
  assert.match(missingStaticRes.json.error, /静态典籍资源缺失或无效/);
  const missingDictionary = await request('/api/calculate', { method: 'character-query', input: methodExamples['character-query'] }, { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } });
  assert.equal(missingDictionary.status, 503);
  assert.match(missingDictionary.json.error, /字库资源缺失或无效/);
  const characterSearch = await request('/api/calculate', { method: 'character-query', input: { question: '问题', query: { kind: 'search', wuxing: '木', limit: 20 } } });
  assert.equal(characterSearch.status, 200);
  assert.equal(characterSearch.json.data.result.items.length, 20);
  assert.ok(characterSearch.json.data.result.items.every((item) => item.wuxing === '木' && item.definition));
  let dictionaryReads = 0;
  const measuredEnv = { ASSETS: { fetch: async (request) => { dictionaryReads++; return env.ASSETS.fetch(request); } } };
  const manyNames = await request('/api/calculate', { method: 'chinese-naming', input: { surname: '张', limit: 50, question: '问题' } }, measuredEnv);
  assert.equal(manyNames.status, 200); assert.equal(manyNames.json.data.candidates.length, 50);
  assert.ok(dictionaryReads <= 34, `姓名候选应批量读取字库（含 2 个索引文件与最多 32 个分片），实际读取 ${dictionaryReads} 次`);
  const namingBirth = { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timeZoneId: 'America/New_York', timeStandard: 'true-solar', longitude: -74 };
  const namingRange = await request('/api/calculate', { method: 'chinese-name', input: { fullName: '张知远', birth: namingBirth, question: '问题' } });
  assert.equal(namingRange.status, 200); assert.ok(namingRange.json.data.birthContext.segments.length > 1);
  assert.match(namingRange.json.prompt.text, /真太阳时/);
  assert.equal((await request('/api/prompt', { method: 'chinese-name', result: namingRange.json, question: '继续追问' })).status, 200);
  const namingWindow = { start: '2024-02-04T16:20:00+08:00', end: '2024-02-04T16:35:00+08:00' };
  const namingWindowResult = await request('/api/calculate', { method: 'chinese-name', input: { fullName: '张知远', birthRange: namingWindow, question: '问题' } });
  assert.equal(namingWindowResult.status, 200); assert.equal(namingWindowResult.json.data.birthContext.segments.length, 2);
  assert.equal((await request('/api/prompt', { method: 'chinese-name', result: namingWindowResult.json, question: '继续追问' })).status, 200);
  const namingWindowMcp = await request('/mcp', { jsonrpc: '2.0', id: 49, method: 'tools/call', params: { name: 'chinese-name', arguments: { fullName: '张知远', birthRange: namingWindow, question: '问题' } } });
  assert.equal(namingWindowMcp.status, 200); assert.deepEqual(namingWindowMcp.json.result.structuredContent.data.birthContext, namingWindowResult.json.data.birthContext);
  const reversed = await request('/api/calculate', { method: 'bazi-reverse', input: { ...methodExamples['bazi-reverse'], startYear: 1900, endYear: 2100 } });
  assert.equal(reversed.status, 200); assert.equal(reversed.json.data.candidateCount, 3);
  const baziRangeInput = { question: '问题', birthRange: reversed.json.data.candidates[2].birthRange, gender: 'female' };
  const baziRange = await request('/api/calculate', { method: 'bazi', input: baziRangeInput });
  assert.equal(baziRange.status, 200); assert.equal(baziRange.json.data.chart, null);
  assert.ok(baziRange.json.data.unknown.segments.every((segment) => segment.shensha.included.length === 71));
  const baziRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 491, method: 'tools/call', params: { name: 'bazi', arguments: baziRangeInput } });
  assert.deepEqual(baziRangeMcp.json.result.structuredContent.data, baziRange.json.data);
  assert.equal((await request('/api/prompt', { method: 'bazi', result: baziRange.json, question: '继续追问' })).status, 200);
  const namingFromReverse = await request('/api/calculate', { method: 'chinese-naming', input: { surname: '张', limit: 3, question: '问题', birthRange: reversed.json.data.candidates[2].birthRange } });
  assert.equal(namingFromReverse.status, 200); assert.ok(namingFromReverse.json.data.birthContext.segments.every((item) => item.pillars.join(' ') === '甲辰 丙寅 戊戌 庚申'));
  const returnLocation = { latitude: 40.7128, longitude: -74.006 };
  const relocatedInput = { ...methodExamples['astrolabe'], flow: { reference: { kind: 'year', year: 2025 }, techniques: ['solar-return'], solarReturnLocation: returnLocation } };
  const relocated = await request('/api/calculate', { method: 'astrolabe', input: relocatedInput });
  assert.equal(relocated.status, 200);
  assert.deepEqual(relocated.json.data.flow.solarReturn.location, { ...returnLocation, meaning: '指定地点' });
  const relocatedFollow = await request('/api/prompt', { method: 'astrolabe', result: relocated.json, question: '继续问' });
  assert.equal(relocatedFollow.status, 200); assert.match(relocatedFollow.json.prompt.text, /指定地点/);
  const relocatedMcp = await request('/mcp', { jsonrpc: '2.0', id: 55, method: 'tools/call', params: { name: 'astrolabe', arguments: relocatedInput } });
  assert.deepEqual(relocatedMcp.json.result.structuredContent.data.flow.solarReturn.location, { ...returnLocation, meaning: '指定地点' });
  const astroInput = { ...methodExamples['astrolabe'], options: { includeAsteroids: true } };
  const astro = await request('/api/calculate', { method: 'astrolabe', input: astroInput });
  assert.equal(astro.status, 200); assert.equal(astro.json.data.points.length, 17);
  assert.equal(astro.json.data.distributions.elements.reduce((sum, item) => sum + item.members.length, 0), 10);
  assert.ok(Array.isArray(astro.json.data.patterns)); assert.match(astro.json.prompt.text, /十大星体格局/);
  const astroMcp = await request('/mcp', { jsonrpc: '2.0', id: 35, method: 'tools/call', params: { name: 'astrolabe', arguments: astroInput } });
  assert.equal(astroMcp.status, 200); assert.equal(astroMcp.json.result.structuredContent.data.points.length, 17);
  assert.equal((await request('/api/prompt', { method: 'astrolabe', result: astro.json, question: '继续问' })).status, 200);
  const astroFlowInput = { ...methodExamples['astrolabe'], flow: { reference: { kind: 'day', year: 2025, month: 5, day: 15 } } };
  const astroFlow = await request('/api/calculate', { method: 'astrolabe', input: astroFlowInput });
  assert.equal(astroFlow.status, 200); assert.equal(astroFlow.json.data.flow.reference.utcDateTime, '2025-05-15T04:00:00.000Z');
  assert.equal(astroFlow.json.data.flow.solarReturn.status, 'calculated'); assert.equal(astroFlow.json.data.flow.secondary.status, 'calculated');
  const astroFlowMcp = await request('/mcp', { jsonrpc: '2.0', id: 37, method: 'tools/call', params: { name: 'astrolabe', arguments: astroFlowInput } });
  assert.equal(astroFlowMcp.status, 200); assert.equal(astroFlowMcp.json.result.structuredContent.data.flow.solarArc.status, 'calculated');
  assert.equal((await request('/api/prompt', { method: 'astrolabe', result: astroFlow.json, question: '继续问' })).status, 200);
  const periodInput = { ...astroFlowInput, flow: { ...astroFlowInput.flow, techniques: ['transit'], period: { start: '2025-03-01T00:00:00Z', end: '2025-03-03T00:00:00Z', pageDays: 1, bodies: ['sun', 'moon', 'mercury'] } } };
  const periodFirst = await request('/api/calculate', { method: 'astrolabe', input: periodInput });
  assert.equal(periodFirst.status, 200); assert.equal(periodFirst.json.data.flow.period.page.nextCursor, '2025-03-02T00:00:00.000Z');
  const periodNextInput = { ...periodInput, flow: { ...periodInput.flow, period: { ...periodInput.flow.period, cursor: periodFirst.json.data.flow.period.page.nextCursor } } };
  const periodNext = await request('/api/calculate', { method: 'astrolabe', input: periodNextInput });
  assert.equal(periodNext.status, 200); assert.equal(periodNext.json.data.flow.period.page.nextCursor, null);
  const periodMcp = await request('/mcp', { jsonrpc: '2.0', id: 38, method: 'tools/call', params: { name: 'astrolabe', arguments: periodInput } });
  assert.equal(periodMcp.status, 200); assert.deepEqual(periodMcp.json.result.structuredContent.data.flow.period.events, periodFirst.json.data.flow.period.events);
  assert.equal((await request('/api/prompt', { method: 'astrolabe', result: periodFirst.json, question: '继续问' })).status, 200);
  const astroRangeInput = { ...methodExamples['astrolabe-range'], range: { ...methodExamples['astrolabe-range'].range, end: '2024-02-19T11:24:52+08:00', pageSize: 2 }, flow: { reference: { kind: 'year', year: 2025 }, techniques: ['secondary', 'solar-arc'] } };
  const astroRange = await request('/api/calculate', { method: 'astrolabe-range', input: astroRangeInput });
  assert.equal(astroRange.status, 200); assert.equal(astroRange.json.data.range.nextCursor, 2);
  assert.equal(astroRange.json.data.branches[0].first.flow.secondary.status, 'calculated');
  assert.ok(astroRange.json.data.branches[0].first.patterns.length > 0);
  const astroRangeNext = await request('/api/calculate', { method: 'astrolabe-range', input: { ...astroRangeInput, range: { ...astroRangeInput.range, cursor: 2 } } });
  assert.equal(astroRangeNext.status, 200); assert.equal(astroRangeNext.json.data.range.nextCursor, null);
  const astroRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 39, method: 'tools/call', params: { name: 'astrolabe-range', arguments: astroRangeInput } });
  assert.equal(astroRangeMcp.status, 200); assert.deepEqual(astroRangeMcp.json.result.structuredContent.data.range, astroRange.json.data.range);
  assert.equal((await request('/api/prompt', { method: 'astrolabe-range', result: astroRange.json, question: '继续问' })).status, 200);
  const alteredAstroRange = structuredClone(astroRange.json); alteredAstroRange.data.branches[0].first.points[0].longitude += 1;
  assert.equal((await request('/api/prompt', { method: 'astrolabe-range', result: alteredAstroRange, question: '继续问' })).status, 400);
  const astroRangePeriodInput = { ...astroRangeInput, range: { ...astroRangeInput.range, pageSize: 1 }, flow: { reference: { kind: 'year', year: 2025 }, techniques: ['transit'], period: { start: '2025-03-14T00:00:00Z', end: '2025-03-16T00:00:00Z', pageDays: 1, kinds: ['moon_phase', 'eclipse'] } } };
  const astroRangePeriod = await request('/api/calculate', { method: 'astrolabe-range', input: astroRangePeriodInput });
  assert.equal(astroRangePeriod.status, 200); assert.equal(astroRangePeriod.json.data.range.nextCursor, 1);
  assert.equal(astroRangePeriod.json.data.branches[0].first.flow.period.page.nextCursor, '2025-03-15T00:00:00.000Z');
  assert.ok(Object.keys(astroRangePeriod.json.data.branches[0].metrics).some((key) => key.startsWith('flow.period.events.') && key.endsWith('.utcTimestamp')));
  const astroRangePeriodMcp = await request('/mcp', { jsonrpc: '2.0', id: 40, method: 'tools/call', params: { name: 'astrolabe-range', arguments: astroRangePeriodInput } });
  assert.equal(astroRangePeriodMcp.status, 200); assert.deepEqual(astroRangePeriodMcp.json.result.structuredContent.data.range, astroRangePeriod.json.data.range);
  assert.equal((await request('/api/prompt', { method: 'astrolabe-range', result: astroRangePeriod.json, question: '继续问', prompt: { eventDetail: 'full' } })).status, 200);
  const pairInput = methodExamples['astrolabe-synastry'];
  const pair = await request('/api/calculate', { method: 'astrolabe-synastry', input: pairInput });
  assert.equal(pair.status, 200); assert.equal(pair.json.data.counts.selectedPoints1, 18); assert.equal(pair.json.data.overlays.length, 36);
  const pairMcp = await request('/mcp', { jsonrpc: '2.0', id: 36, method: 'tools/call', params: { name: 'astrolabe-synastry', arguments: pairInput } });
  assert.equal(pairMcp.status, 200); assert.deepEqual(pairMcp.json.result.structuredContent.data.counts, pair.json.data.counts);
  assert.equal((await request('/api/prompt', { method: 'astrolabe-synastry', result: pair.json, question: '继续问' })).status, 200);
  const bazhaiInput = { ...methodExamples.bazhai, currentTime: '2025-01-01T00:00:00Z' };
  const bazhaiHttp = await request('/api/calculate', { method: 'bazhai', input: bazhaiInput });
  const bazhaiMcp = await request('/mcp', { jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'bazhai', arguments: bazhaiInput } });
  assert.equal(bazhaiHttp.status, 200);
  assert.deepEqual(bazhaiMcp.json.result.structuredContent.data, bazhaiHttp.json.data);
  assert.equal(bazhaiHttp.json.data.measurement.stability, '宅卦不稳定');
  assert.ok(bazhaiHttp.json.data.housePalaces.every((house) => house.starPalaces.length === 8));
  const alteredBazhai = structuredClone(bazhaiHttp.json); alteredBazhai.data.houses[0].houseGua = '伪造';
  assert.equal((await request('/api/prompt', { method: 'bazhai', result: alteredBazhai, question: '追问' })).status, 400);
  const xuanInput = { ...methodExamples.xuankong, currentTime: '2025-01-01T00:00:00Z' };
  const xuanHttp = await request('/api/calculate', { method: 'xuankong', input: xuanInput });
  const xuanMcp = await request('/mcp', { jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'xuankong', arguments: xuanInput } });
  assert.equal(xuanHttp.status, 200);
  assert.deepEqual(xuanMcp.json.result.structuredContent.data, xuanHttp.json.data);
  assert.equal(xuanHttp.json.data.charts[0].palaces.length, 9);
  assert.equal(xuanHttp.json.data.charts[0].castleGate.candidates.length, 2);
  const alteredXuan = structuredClone(xuanHttp.json); alteredXuan.data.charts[0].plates.shan[0] = 99;
  assert.equal((await request('/api/prompt', { method: 'xuankong', result: alteredXuan, question: '追问' })).status, 400);
  const xuanBoundary = await request('/api/calculate', { method: 'xuankong', input: { question: '问题', construction: { year: 2024 }, orientation: { kind: 'degree', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 } } });
  assert.equal(xuanBoundary.status, 200); assert.equal(xuanBoundary.json.data.charts.length, 4);
  assert.equal((await request('/api/calculate', { method: 'xuankong', input: { question: '问题', construction: { year: 2008 }, orientation: { kind: 'mountain', sitMountain: '子' }, mode: '替卦' } })).status, 400);
  const residentialInput = { question: '问题', currentTime: '2025-01-01T00:00:00Z', person: { kind: 'birth', year: 2024, month: 2, day: 4, gender: 'female', timezone: 8 }, construction: { year: 2024 }, orientation: { kind: 'degree', reading: 'facing', degree: 202.5, northReference: 'true', uncertaintyDegrees: 1 } };
  const residentialHttp = await request('/api/calculate', { method: 'residential', input: residentialInput });
  const residentialMcp = await request('/mcp', { jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'residential', arguments: residentialInput } });
  assert.equal(residentialHttp.status, 200);
  assert.deepEqual(residentialMcp.json.result.structuredContent.data, residentialHttp.json.data);
  assert.equal(residentialHttp.json.data.links.length, 8);
  assert.ok(residentialHttp.json.data.links.every((link) => link.directions.length === 8));
  assert.ok(residentialHttp.json.data.housePalaces.every((house) => house.starPalaces.length === 8));
  assert.ok(residentialHttp.json.data.xuankong.charts.every((chart) => chart.castleGate.candidates.length === 2));
  assert.equal((await request('/api/prompt', { method: 'residential', result: residentialHttp.json, question: '追问' })).status, 200);
  const alteredResidential = structuredClone(residentialHttp.json); alteredResidential.data.links[0].directions[0].shanStar = 99;
  assert.equal((await request('/api/prompt', { method: 'residential', result: alteredResidential, question: '追问' })).status, 400);
  const almanacInput = { ...methodExamples.almanac, currentTime: '2025-01-01T00:00:00Z' };
  const almanacHttp = await request('/api/calculate', { method: 'almanac', input: almanacInput });
  const almanacMcp = await request('/mcp', { jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'almanac', arguments: almanacInput } });
  assert.equal(almanacHttp.status, 200);
  assert.deepEqual(almanacMcp.json.result.structuredContent.data, almanacHttp.json.data);
  assert.equal(almanacHttp.json.data.days.length, 3);
  assert.equal(almanacHttp.json.data.days[0].hours.length, 13);
  const alteredAlmanac = structuredClone(almanacHttp.json); alteredAlmanac.data.days[0].hours[0].ganzhi = '伪造';
  assert.equal((await request('/api/prompt', { method: 'almanac', result: alteredAlmanac, question: '追问' })).status, 400);
  const personAlmanacInput = { ...almanacInput, startDate: '2024-02-03', endDate: '2024-02-04', weekendPreference: 'prefer', timePreferences: ['work-hours', 'morning'], participants: [{ name: '甲', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 } }] };
  const personAlmanac = await request('/api/calculate', { method: 'almanac', input: personAlmanacInput });
  const personAlmanacMcp = await request('/mcp', { jsonrpc: '2.0', id: 25, method: 'tools/call', params: { name: 'almanac', arguments: personAlmanacInput } });
  assert.equal(personAlmanac.status, 200);
  assert.deepEqual(personAlmanacMcp.json.result.structuredContent.data, personAlmanac.json.data);
  assert.equal(personAlmanac.json.data.days[0].fourTermination, '立春');
  assert.equal(personAlmanac.json.data.days[1].jieBoundary.name, '立春');
  assert.ok(personAlmanac.json.data.days[0].gods.length > 0);
  assert.ok(personAlmanac.json.data.days[0].screening.reasons.some((reason) => reason.source === '四离四绝'));
  assert.equal(personAlmanac.json.data.days[0].traditionalFacts.annualDirections.length, 12);
  assert.equal(personAlmanac.json.data.days[0].preference.matchesWeekend, true);
  assert.equal(personAlmanac.json.data.days[0].hours[0].preference.withinWorkHours, false);
  assert.equal(personAlmanac.json.data.participants[0].variants.length, 3);
  assert.equal((await request('/api/prompt', { method: 'almanac', result: personAlmanac.json, question: '追问' })).status, 200);
  const alteredPersonAlmanac = structuredClone(personAlmanac.json); alteredPersonAlmanac.data.participants[0].relationsByBranch[0].outcomes[0].yearBranch = '伪造';
  assert.equal((await request('/api/prompt', { method: 'almanac', result: alteredPersonAlmanac, question: '追问' })).status, 400);
  const qizhengInput = { ...methodExamples.qizheng, currentTime: '2025-01-01T00:00:00Z' };
  const qizhengHttp = await request('/api/calculate', { method: 'qizheng', input: qizhengInput });
  const qizhengMcp = await request('/mcp', { jsonrpc: '2.0', id: 26, method: 'tools/call', params: { name: 'qizheng', arguments: qizhengInput } });
  assert.equal(qizhengHttp.status, 200);
  assert.equal(qizhengMcp.json.result.structuredContent.data.stars.length, 11);
  assert.equal(qizhengHttp.json.data.mansionBoundaries.length, 28);
  assert.equal(qizhengHttp.json.data.shensha.stars.length, 7);
  assert.ok(['昼生', '夜生'].includes(qizhengHttp.json.data.enNan.sect));
  assert.ok(qizhengHttp.json.data.moonPhase.previous.utcTimestamp < qizhengHttp.json.data.basis.utcTimestamp);
  assert.ok(qizhengHttp.json.data.illumination.sunriseSunset.crossings.length > 0);
  assert.deepEqual(qizhengMcp.json.result.structuredContent.data.stars.map((star) => star.name), qizhengHttp.json.data.stars.map((star) => star.name));
  assert.equal((await request('/api/prompt', { method: 'qizheng', result: qizhengHttp.json, question: '追问' })).status, 200);
  const alteredQizheng = structuredClone(qizhengHttp.json); alteredQizheng.data.stars[0].longitude += 1;
  assert.equal((await request('/api/prompt', { method: 'qizheng', result: alteredQizheng, question: '追问' })).status, 400);
  const solarQizheng = await request('/api/calculate', { method: 'qizheng', input: { ...qizhengInput, birth: { ...qizhengInput.birth, timeStandard: 'true-solar' } } });
  assert.equal(solarQizheng.status, 200); assert.equal(solarQizheng.json.data.basis.palaceTimeStandard, 'true-solar');
  const qizhengFlowInput = { ...qizhengInput, gender: 'female', flow: { kind: 'year', year: 2026 }, prompt: { topicId: 'timing', scope: 'yearly' } };
  const qizhengFlow = await request('/api/calculate', { method: 'qizheng', input: qizhengFlowInput });
  const qizhengFlowMcp = await request('/mcp', { jsonrpc: '2.0', id: 27, method: 'tools/call', params: { name: 'qizheng', arguments: qizhengFlowInput } });
  assert.equal(qizhengFlow.status, 200);
  assert.equal(qizhengFlowMcp.json.result.structuredContent.data.flowing.stars.length, 11);
  assert.equal(qizhengFlow.json.data.flowing.time.localDateTime, '2026-02-04T04:02:08');
  assert.equal(qizhengFlow.json.data.timeLords.majorLimitStatus, '按实测命度起洞微大限');
  assert.equal((await request('/api/prompt', { method: 'qizheng', result: qizhengFlow.json, question: '追问', prompt: { scope: 'natal' } })).status, 200);
  const alteredQizhengFlow = structuredClone(qizhengFlow.json); alteredQizhengFlow.data.flowing.stars[0].longitude += 1;
  assert.equal((await request('/api/prompt', { method: 'qizheng', result: alteredQizhengFlow, question: '追问' })).status, 400);
  assert.equal(qizhengPeriodRequests.length, 0, '单点算盘不应读取周期分片');
  const qizhengPeriodInput = { ...qizhengFlowInput, periodEvents: true };
  const qizhengPeriod = await request('/api/calculate', { method: 'qizheng', input: qizhengPeriodInput });
  const qizhengPeriodMcp = await request('/mcp', { jsonrpc: '2.0', id: 28, method: 'tools/call', params: { name: 'qizheng', arguments: qizhengPeriodInput } });
  assert.equal(qizhengPeriod.status, 200, JSON.stringify(qizhengPeriod.json));
  assert.deepEqual(qizhengPeriodRequests, [`/qizheng-period-data/${qizhengPeriods.version}/shard-2025-2049.json`]);
  assert.ok(qizhengPeriod.json.data.flowing.period.events.length > 0);
  assert.equal(qizhengPeriodMcp.json.result.structuredContent.data.flowing.period.events.length, qizhengPeriod.json.data.flowing.period.events.length);
  assert.equal((await request('/api/prompt', { method: 'qizheng', result: qizhengPeriod.json, question: '全部事件', prompt: { eventDetail: 'full' } })).status, 200);
  assert.equal(qizhengPeriodRequests.length, 1, '同一实例的年度算盘和追问应复用周期分片');
  const alteredQizhengPeriod = structuredClone(qizhengPeriod.json); alteredQizhengPeriod.data.flowing.period.events[0].movingStar = '伪造';
  assert.equal((await request('/api/prompt', { method: 'qizheng', result: alteredQizhengPeriod, question: '追问' })).status, 400);
  const rangeFlowInput = { ...methodExamples['qizheng-range'], gender: 'female', flow: { kind: 'year', year: 2026 }, prompt: { topicId: 'timing', scope: 'yearly' } };
  const rangeFlow = await request('/api/calculate', { method: 'qizheng-range', input: rangeFlowInput });
  const rangeFlowMcp = await request('/mcp', { jsonrpc: '2.0', id: 29, method: 'tools/call', params: { name: 'qizheng-range', arguments: rangeFlowInput } });
  assert.equal(rangeFlow.status, 200);
  assert.deepEqual(rangeFlowMcp.json.result.structuredContent.data, rangeFlow.json.data);
  assert.equal(rangeFlow.json.data.branches[0].first.flowing.stars.length, 11);
  assert.equal(rangeFlow.json.data.branches[0].first.timeLords.majorLimitStatus, '按实测命度起洞微大限');
  assert.equal((await request('/api/prompt', { method: 'qizheng-range', result: rangeFlow.json, question: '追问' })).status, 200);
  const alteredRangeFlow = structuredClone(rangeFlow.json); alteredRangeFlow.data.branches[0].first.flowing.stars[0].longitude += 1;
  assert.equal((await request('/api/prompt', { method: 'qizheng-range', result: alteredRangeFlow, question: '追问' })).status, 400);
  const rangePeriodInput = { ...methodExamples['qizheng-range'], flow: { kind: 'day', year: 2026, month: 6, day: 15 }, periodEvents: true };
  const rangePeriod = await request('/api/calculate', { method: 'qizheng-range', input: rangePeriodInput });
  const rangePeriodMcp = await request('/mcp', { jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'qizheng-range', arguments: rangePeriodInput } });
  assert.equal(rangePeriod.status, 200);
  assert.equal(rangePeriod.json.data.range.nextCursor, 1);
  assert.ok(rangePeriod.json.data.branches[0].first.flowing.period.events.length > 0);
  assert.deepEqual(rangePeriodMcp.json.result.structuredContent.data, rangePeriod.json.data);
  assert.equal((await request('/api/prompt', { method: 'qizheng-range', result: rangePeriod.json, question: '追问' })).status, 200);
  const alteredRangePeriod = structuredClone(rangePeriod.json); alteredRangePeriod.data.branches[0].first.flowing.period.events[0].utcTimestamp += 1000;
  assert.equal((await request('/api/prompt', { method: 'qizheng-range', result: alteredRangePeriod, question: '追问' })).status, 400);
  const ziweiInput = { ...methodExamples['ziwei'], prompt: { scope: 'yearly', topic: 'career-wealth', schools: ['sanhe', 'sihua'] } };
  const ziweiHttp = await request('/api/calculate', { method: 'ziwei', input: ziweiInput });
  const ziweiMcp = await request('/mcp', { jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'ziwei', arguments: ziweiInput } });
  assert.equal(ziweiHttp.status, 200);
  assert.equal(ziweiHttp.json.data.natal.palaces.length, 12);
  assert.deepEqual(ziweiMcp.json.result.structuredContent.data, ziweiHttp.json.data);
  assert.match(ziweiHttp.json.prompt.text, /事业财运/);
  assert.equal((await request('/api/prompt', { method: 'ziwei', result: ziweiHttp.json, question: '追问' })).status, 200);
  const alteredZiwei = structuredClone(ziweiHttp.json); alteredZiwei.data.natal.palaces[0].name = '伪造';
  assert.equal((await request('/api/prompt', { method: 'ziwei', result: alteredZiwei, question: '追问' })).status, 400);
  const ziweiUnknownInput = { ...ziweiInput, birth: { ...ziweiInput.birth, clock: { kind: 'shichen', index: 7 }, timeStandard: 'true-solar', longitude: 87.6 } };
  const ziweiUnknown = await request('/api/calculate', { method: 'ziwei', input: ziweiUnknownInput });
  const ziweiUnknownMcp = await request('/mcp', { jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'ziwei', arguments: ziweiUnknownInput } });
  assert.equal(ziweiUnknown.status, 200);
  assert.ok(ziweiUnknown.json.data.unknown.candidates.length >= 2);
  assert.deepEqual(ziweiUnknownMcp.json.result.structuredContent.data, ziweiUnknown.json.data);
  assert.equal((await request('/api/prompt', { method: 'ziwei', result: ziweiUnknown.json, question: '追问', prompt: { candidateIndex: 0 } })).status, 200);
  const alteredZiweiUnknown = structuredClone(ziweiUnknown.json); alteredZiweiUnknown.data.unknown.candidates[0].chart.natal.palaces[0].name = '伪造';
  assert.equal((await request('/api/prompt', { method: 'ziwei', result: alteredZiweiUnknown, question: '追问' })).status, 400);
  const ziweiPairInput = { ...methodExamples['ziwei-synastry'], person1: { ...methodExamples['ziwei-synastry'].person1, birth: { ...methodExamples['ziwei-synastry'].person1.birth, clock: { kind: 'unknown' } } }, comparisonPage: { limit: 10 } };
  const ziweiPair = await request('/api/calculate', { method: 'ziwei-synastry', input: ziweiPairInput });
  const ziweiPairMcp = await request('/mcp', { jsonrpc: '2.0', id: 33, method: 'tools/call', params: { name: 'ziwei-synastry', arguments: ziweiPairInput } });
  assert.equal(ziweiPair.status, 200);
  assert.equal(ziweiPair.json.data.comparison.total, 13);
  assert.equal(ziweiPair.json.data.comparison.variable.length, 10);
  assert.equal(ziweiPair.json.data.comparison.page.nextOffset, 10);
  assert.deepEqual(ziweiPairMcp.json.result.structuredContent.data, ziweiPair.json.data);
  assert.equal((await request('/api/prompt', { method: 'ziwei-synastry', result: ziweiPair.json, question: '追问' })).status, 200);
  const alteredZiweiPair = structuredClone(ziweiPair.json); alteredZiweiPair.data.comparison.variable[0].count += 1;
  assert.equal((await request('/api/prompt', { method: 'ziwei-synastry', result: alteredZiweiPair, question: '追问' })).status, 400);
  const combinedInput = { ...methodExamples['bazi-ziwei'], birth: { ...methodExamples['bazi-ziwei'].birth, year: 2024, month: 2, day: 4, clock: { kind: 'unknown' } }, prompt: { topic: 'career' } };
  const combined = await request('/api/calculate', { method: 'bazi-ziwei', input: combinedInput });
  const combinedMcp = await request('/mcp', { jsonrpc: '2.0', id: 34, method: 'tools/call', params: { name: 'bazi-ziwei', arguments: combinedInput } });
  assert.equal(combined.status, 200);
  assert.equal(combined.json.data.alignment.kind, 'candidates');
  assert.ok(combined.json.data.alignment.candidates.length >= 14);
  assert.equal(combined.json.data.themes.length, 10);
  assert.match(combined.json.prompt.text, /【八字本命神煞】[\s\S]*各候选共同/);
  assert.deepEqual(combinedMcp.json.result.structuredContent.data, combined.json.data);
  assert.equal((await request('/api/prompt', { method: 'bazi-ziwei', result: combined.json, question: '追问', prompt: { candidateIndex: 0 } })).status, 200);
  const alteredCombined = structuredClone(combined.json); alteredCombined.data.alignment.candidates[0].baziIndex += 1;
  assert.equal((await request('/api/prompt', { method: 'bazi-ziwei', result: alteredCombined, question: '追问' })).status, 400);
  const baziInput = { ...methodExamples['bazi'], currentTime: '2025-01-01T00:00:00Z' };
  const baziShensha = await request('/api/calculate', { method: 'bazi', input: baziInput });
  assert.equal(baziShensha.status, 200); assert.equal(baziShensha.json.data.chart.shensha.included.length, 71);
  assert.match(baziShensha.json.prompt.text, /本命神煞（71项）/);
  assert.equal(baziShensha.json.data.located.shensha.included.length, 50);
  assert.match(baziShensha.json.prompt.text, /【岁运神煞】[\s\S]*流年丙午/);
  baziInput.prompt = { topic: 'career', schools: ['ziping', 'mangpai'] };
  const baziHttp = await request('/api/calculate', { method: 'bazi', input: baziInput });
  const baziMcp = await request('/mcp', { jsonrpc: '2.0', id: 15, method: 'tools/call', params: { name: 'bazi', arguments: baziInput } });
  assert.equal(baziHttp.status, 200);
  assert.deepEqual(baziMcp.json.result.structuredContent.data, baziHttp.json.data);
  assert.match(baziHttp.json.prompt.text, /【主题：事业】/);
  assert.match(baziHttp.json.prompt.text, /子平派/);
  assert.match(baziHttp.json.prompt.text, /【局势要点】/);
  assert.match(baziHttp.json.prompt.text, /【日主旺衰条件模型】/);
  assert.match(baziHttp.json.prompt.text, /【普通月令取格候选】/);
  assert.match(baziHttp.json.prompt.text, /【格局组合与互制关系】/);
  assert.match(baziHttp.json.prompt.text, /【调候条件候选】/);
  assert.match(baziHttp.json.prompt.text, /【司权、病药与通关候选】/);
  assert.match(baziHttp.json.prompt.text, /【用神裁定与落位】/);
  assert.match(baziHttp.json.prompt.text, /【格局透干与根气条件】/);
  assert.ok(baziHttp.json.prompt.text.includes(baziHttp.json.data.chart.ordinaryPattern.candidate));
  assert.ok(baziHttp.json.prompt.text.includes(baziHttp.json.data.chart.strength.status));
  assert.equal(catalog.json.methods['bazi'].topics.length, 25);
  assert.equal(baziHttp.json.data.located.evidence.comparisons.length, 30);
  const baziYearPrompt = await request('/api/prompt', { method: 'bazi', result: baziHttp.json, question: '追问', prompt: { scope: 'year' } });
  assert.equal(baziYearPrompt.status, 200);
  const baziFullPrompt = await request('/api/prompt', { method: 'bazi', result: baziHttp.json, question: '追问', prompt: { detailMode: 'full' } });
  assert.equal(baziFullPrompt.status, 200);
  assert.match(baziFullPrompt.json.prompt.text, /【取用基础取向】/);
  assert.match(baziFullPrompt.json.prompt.text, /【调候条件协调】/);
  assert.match(baziFullPrompt.json.prompt.text, /并非最终用神或喜忌/);
  if (baziHttp.json.data.chart.climate.candidates.length) assert.match(baziFullPrompt.json.prompt.text, /说明：/);
  const baziYearSection = baziYearPrompt.json.prompt.text.split('【指定时刻岁运】')[1].split('【主题：')[0];
  assert.match(baziYearSection, /流年/);
  assert.doesNotMatch(baziYearSection, /流月|流日|流时/);
  const alteredBazi = structuredClone(baziHttp.json); alteredBazi.data.chart.pillars.day.ganZhi = '伪造';
  assert.equal((await request('/api/prompt', { method: 'bazi', result: alteredBazi, question: '追问' })).status, 400);
  const transformInput = { ...baziInput, birth: { ...baziInput.birth, day: 7 } };
  const transformHttp = await request('/api/calculate', { method: 'bazi', input: transformInput });
  const transformMcp = await request('/mcp', { jsonrpc: '2.0', id: 151, method: 'tools/call', params: { name: 'bazi', arguments: transformInput } });
  assert.equal(transformHttp.status, 200);
  assert.deepEqual(transformMcp.json.result.structuredContent.data, transformHttp.json.data);
  assert.equal(transformHttp.json.data.chart.transformation.status, '合绊（合而不化）');
  assert.match(transformHttp.json.prompt.text, /丁壬化木格/);
  const alteredTransform = structuredClone(transformHttp.json); alteredTransform.data.chart.transformation.status = '成化';
  assert.equal((await request('/api/prompt', { method: 'bazi', result: alteredTransform, question: '追问' })).status, 400);
  const quzhiInput = { ...baziInput, birth: { year: 1980, month: 1, day: 3, clock: { kind: 'exact', hour: 6, minute: 0, second: 0 }, timezone: 8 } };
  const quzhiHttp = await request('/api/calculate', { method: 'bazi', input: quzhiInput });
  const quzhiMcp = await request('/mcp', { jsonrpc: '2.0', id: 152, method: 'tools/call', params: { name: 'bazi', arguments: quzhiInput } });
  assert.equal(quzhiHttp.status, 200);
  assert.deepEqual(quzhiMcp.json.result.structuredContent.data, quzhiHttp.json.data);
  assert.equal(quzhiHttp.json.data.chart.quzhi.route, '亥卯未木局');
  assert.equal(quzhiHttp.json.data.chart.patternOverview.pattern, '曲直格');
  assert.match(quzhiHttp.json.prompt.text, /【曲直格条件】/);
  const alteredQuzhi = structuredClone(quzhiHttp.json); alteredQuzhi.data.chart.quzhi.status = '存在反证';
  assert.equal((await request('/api/prompt', { method: 'bazi', result: alteredQuzhi, question: '追问' })).status, 400);
  const congerInput = { ...baziInput, birth: { year: 1987, month: 2, day: 23, clock: { kind: 'exact', hour: 8, minute: 0, second: 0 }, timezone: 8 } };
  const congerHttp = await request('/api/calculate', { method: 'bazi', input: congerInput });
  const congerMcp = await request('/mcp', { jsonrpc: '2.0', id: 153, method: 'tools/call', params: { name: 'bazi', arguments: congerInput } });
  assert.equal(congerHttp.status, 200);
  assert.deepEqual(congerMcp.json.result.structuredContent.data, congerHttp.json.data);
  assert.equal(congerHttp.json.data.chart.conger.route, '三会食伤成气');
  assert.equal(congerHttp.json.data.chart.patternOverview.pattern, '从儿格');
  assert.match(congerHttp.json.prompt.text, /【从儿与从财条件】/);
  const alteredConger = structuredClone(congerHttp.json); alteredConger.data.chart.conger.status = '存在反证';
  assert.equal((await request('/api/prompt', { method: 'bazi', result: alteredConger, question: '追问' })).status, 400);
  const extremeInput = { ...baziInput, birth: { year: 1981, month: 9, day: 13, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 } };
  const extremeHttp = await request('/api/calculate', { method: 'bazi', input: extremeInput });
  const extremeMcp = await request('/mcp', { jsonrpc: '2.0', id: 154, method: 'tools/call', params: { name: 'bazi', arguments: extremeInput } });
  assert.equal(extremeHttp.status, 200);
  assert.deepEqual(extremeMcp.json.result.structuredContent.data, extremeHttp.json.data);
  assert.equal(extremeHttp.json.data.chart.patternOverview.pattern, '从势格');
  assert.match(extremeHttp.json.prompt.text, /【专旺与通用从格条件】/);
  const alteredExtreme = structuredClone(extremeHttp.json); alteredExtreme.data.chart.extreme.status = '存在反证';
  assert.equal((await request('/api/prompt', { method: 'bazi', result: alteredExtreme, question: '追问' })).status, 400);
  const unknownInput = { question: '问题', birth: { year: 2024, month: 11, day: 3, clock: { kind: 'unknown' }, timeZoneId: 'America/New_York' }, currentTime: '2025-01-01T00:00:00Z' };
  const unknownHttp = await request('/api/calculate', { method: 'bazi', input: unknownInput });
  const unknownMcp = await request('/mcp', { jsonrpc: '2.0', id: 16, method: 'tools/call', params: { name: 'bazi', arguments: unknownInput } });
  assert.equal(unknownHttp.status, 200);
  assert.deepEqual(unknownMcp.json.result.structuredContent.data, unknownHttp.json.data);
  assert.equal(unknownHttp.json.data.unknown.source.endTimestamp - unknownHttp.json.data.unknown.source.startTimestamp, 25 * 3600_000);
  assert.deepEqual(unknownHttp.json.data.unknown.possibleStrengths, [...new Set(unknownHttp.json.data.unknown.segments.map((segment) => segment.strength.status))]);
  assert.equal((await request('/api/prompt', { method: 'bazi', result: unknownHttp.json, question: '追问' })).status, 200);
  const shichenInput = { question: '问题', birth: { year: 2024, month: 2, day: 4, clock: { kind: 'shichen', index: 8 }, timezone: 8 }, currentTime: '2025-01-01T00:00:00Z' };
  const shichenHttp = await request('/api/calculate', { method: 'bazi', input: shichenInput });
  const shichenMcp = await request('/mcp', { jsonrpc: '2.0', id: 17, method: 'tools/call', params: { name: 'bazi', arguments: shichenInput } });
  assert.equal(shichenHttp.status, 200);
  assert.deepEqual(shichenMcp.json.result.structuredContent.data, shichenHttp.json.data);
  assert.equal(shichenHttp.json.data.unknown.common.year, null);
  assert.equal((await request('/api/prompt', { method: 'bazi', result: shichenHttp.json, question: '追问' })).status, 200);
  const dualGenderInput = { ...methodExamples['bazi-synastry'], person1: { ...methodExamples['bazi-synastry'].person1, gender: 'female' } };
  const dualGender = await request('/api/calculate', { method: 'bazi-synastry', input: dualGenderInput });
  assert.equal(dualGender.status, 200); assert.equal(dualGender.json.data.charts.person1.shensha.included.length, 71); assert.equal(dualGender.json.data.charts.person2.shensha.included.length, 69);
  assert.match(dualGender.json.prompt.text, /元辰、铁扫帚因未提供性别未计算/);
  const dualGenderMcp = await request('/mcp', { jsonrpc: '2.0', id: 181, method: 'tools/call', params: { name: 'bazi-synastry', arguments: dualGenderInput } });
  assert.deepEqual(dualGenderMcp.json.result.structuredContent.data, dualGender.json.data);
  const dualInput = { ...methodExamples['bazi-synastry'], currentTime: '2025-01-01T00:00:00Z' };
  const dualHttp = await request('/api/calculate', { method: 'bazi-synastry', input: dualInput });
  const dualMcp = await request('/mcp', { jsonrpc: '2.0', id: 18, method: 'tools/call', params: { name: 'bazi-synastry', arguments: dualInput } });
  assert.match(dualHttp.json.prompt.text, /【双方本命神煞】[\s\S]*元辰、铁扫帚因未提供性别未计算/);
  assert.equal(dualHttp.status, 200);
  assert.deepEqual(dualMcp.json.result.structuredContent.data, dualHttp.json.data);
  assert.equal(dualHttp.json.data.compatibility.comparisons.length, 16);
  const alteredDual = structuredClone(dualHttp.json); alteredDual.data.compatibility.tenGodMappings[0].stemTenGod = '伪造';
  assert.equal((await request('/api/prompt', { method: 'bazi-synastry', result: alteredDual, question: '追问' })).status, 400);
  const candidateDualInput = { question: '问题', currentTime: '2025-01-01T00:00:00Z',
    person1: { year: 2024, month: 2, day: 4, timezone: 8, clock: { kind: 'shichen', index: 8 }, candidateIndex: 0 },
    person2: { year: 2024, month: 11, day: 3, timeZoneId: 'America/New_York', clock: { kind: 'unknown' }, candidateIndex: 0 } };
  const candidateDualHttp = await request('/api/calculate', { method: 'bazi-synastry', input: candidateDualInput });
  const candidateDualMcp = await request('/mcp', { jsonrpc: '2.0', id: 19, method: 'tools/call', params: { name: 'bazi-synastry', arguments: candidateDualInput } });
  assert.equal(candidateDualHttp.status, 200);
  assert.deepEqual(candidateDualMcp.json.result.structuredContent.data, candidateDualHttp.json.data);
  assert.ok(candidateDualHttp.json.data.charts.person1.candidate.total >= 2);
  assert.match(candidateDualHttp.json.prompt.text, /仅分析所选候选组合/);
  assert.equal((await request('/api/prompt', { method: 'bazi-synastry', result: candidateDualHttp.json, question: '追问' })).status, 200);
  const compareInput = { ...candidateDualInput, compareCandidates: true };
  const compareHttp = await request('/api/calculate', { method: 'bazi-synastry', input: compareInput });
  const compareMcp = await request('/mcp', { jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'bazi-synastry', arguments: compareInput } });
  assert.equal(compareHttp.status, 200);
  assert.deepEqual(compareMcp.json.result.structuredContent.data, compareHttp.json.data);
  assert.equal(compareHttp.json.data.candidateComparison.total, compareHttp.json.data.charts.person1.candidate.total * compareHttp.json.data.charts.person2.candidate.total);
  assert.match(compareHttp.json.prompt.text, /不按时段长度或出生概率加权/);
  assert.equal((await request('/api/prompt', { method: 'bazi-synastry', result: compareHttp.json, question: '追问', prompt: { detailMode: 'full' } })).status, 200);
  const pagedInput = { ...compareInput, comparisonPage: { offset: 1, limit: 1 } };
  const pagedHttp = await request('/api/calculate', { method: 'bazi-synastry', input: pagedInput });
  const pagedMcp = await request('/mcp', { jsonrpc: '2.0', id: 201, method: 'tools/call', params: { name: 'bazi-synastry', arguments: pagedInput } });
  assert.equal(pagedHttp.status, 200);
  assert.equal(pagedHttp.json.data.candidateComparison.page.offset, 1);
  assert.deepEqual(pagedMcp.json.result.structuredContent.data, pagedHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'bazi-synastry', result: pagedHttp.json, question: '追问' })).status, 200);
  const alteredComparison = structuredClone(compareHttp.json); alteredComparison.data.candidateComparison.total++;
  assert.equal((await request('/api/prompt', { method: 'bazi-synastry', result: alteredComparison, question: '追问' })).status, 400);
  const lifetimeInput = { ...methodExamples['qimen-lifetime'], currentTime: '2025-01-01T00:00:00Z' };
  const lifetimeHttp = await request('/api/calculate', { method: 'qimen-lifetime', input: lifetimeInput });
  const lifetimeMcp = await request('/mcp', { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: lifetimeInput } });
  assert.equal(lifetimeHttp.status, 200);
  assert.deepEqual(lifetimeMcp.json.result.structuredContent.data, lifetimeHttp.json.data);
  const alteredLifetime = structuredClone(lifetimeHttp.json); alteredLifetime.data.stages[1].title = '伪造';
  assert.equal((await request('/api/prompt', { method: 'qimen-lifetime', result: alteredLifetime, question: '追问' })).status, 400);
  const dynamicInput = { ...lifetimeInput, periodRange: { startDate: '2026-01-01', endDate: '2026-12-31' } };
  const dynamicHttp = await request('/api/calculate', { method: 'qimen-lifetime', input: dynamicInput });
  const dynamicMcp = await request('/mcp', { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: dynamicInput } });
  assert.equal(dynamicHttp.status, 200);
  assert.ok(dynamicHttp.json.data.dynamicFacts.some((fact) => fact.kind === 'daily'));
  assert.deepEqual(dynamicMcp.json.result.structuredContent.data, dynamicHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen-lifetime', result: dynamicHttp.json, question: '追问' })).status, 200);
  const birthRangeInput = { question: '问题', currentTime: '2025-01-01T00:00:00Z', birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 0, second: 0, timezone: 8 }, birthRange: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z', index: 4392 } };
  const birthRangeHttp = await request('/api/calculate', { method: 'qimen-lifetime', input: birthRangeInput });
  const birthRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'qimen-lifetime', arguments: birthRangeInput } });
  assert.equal(birthRangeHttp.status, 200);
  assert.equal(birthRangeHttp.json.data.birthRange.nextIndex, 4393);
  assert.equal(birthRangeHttp.json.data.baseChart.timeInfo.solarTerm, '雨水');
  assert.deepEqual(birthRangeMcp.json.result.structuredContent.data, birthRangeHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen-lifetime', result: birthRangeHttp.json, question: '追问' })).status, 200);
  const liurenInput = { ...methodExamples.liuren, currentTime: '2025-01-01T00:00:00Z' };
  const liurenHttp = await request('/api/calculate', { method: 'liuren', input: liurenInput });
  const liurenMcp = await request('/mcp', { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'liuren', arguments: liurenInput } });
  assert.equal(liurenMcp.status, 200);
  assert.deepEqual(liurenMcp.json.result.structuredContent.data, liurenHttp.json.data);
  const altered = structuredClone(liurenHttp.json);
  altered.data.threeTransmissions[0].branch = '伪造';
  assert.equal((await request('/api/prompt', { method: 'liuren', result: altered, question: '继续追问' })).status, 400);
  for (const meihua of [
    { method: 'time' }, { method: 'sound', soundCount: 5 },
    { method: 'character', characterText: '天地', characterStrokeCounts: [4, 6] },
    { method: 'direction', direction: 'east', objectType: 'fire' }, { method: 'random' },
  ]) {
    const computed = await request('/api/calculate', { method: 'meihua', input: { question: '问题', meihua, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `梅花 ${meihua.method} 计算失败`);
    const next = await request('/api/prompt', { method: 'meihua', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `梅花 ${meihua.method} 追问失败`);
    assert.ok(next.json.prompt.text.includes(computed.json.data.originalName));
    assert.doesNotMatch(JSON.stringify(computed.json), /"(?:seed|samples|randomTrace|randomTraceStatus)"|随机轨迹|随机种子|\breplay\b|重放/i);
  }
  const meihuaMcp = await request('/mcp', { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'meihua', arguments: methodExamples.meihua } });
  assert.equal(meihuaMcp.status, 200);
  assert.equal(meihuaMcp.json.result.structuredContent.data.calculation.number, 135);
  for (const method of ['time', 'coins', 'yarrow']) {
    const computed = await request('/api/calculate', { method: 'liuyao', input: { question: '问题', liuyao: { method }, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `六爻 ${method} 计算失败`);
    const next = await request('/api/prompt', { method: 'liuyao', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `六爻 ${method} 追问失败`);
    assert.ok(next.json.prompt.text.includes(computed.json.data.originalName));
    assert.doesNotMatch(JSON.stringify(computed.json), /"(?:seed|samples|randomTrace|randomTraceStatus)"|随机轨迹|随机种子|\breplay\b|重放/i);
    const modified = structuredClone(computed.json);
    modified.data.yaosDetail[0].sixRelative = '伪造';
    assert.equal((await request('/api/prompt', { method: 'liuyao', result: modified, question: '追问' })).status, 400);
  }
  const liuyaoMcp = await request('/mcp', { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'liuyao', arguments: methodExamples.liuyao } });
  assert.equal(liuyaoMcp.status, 200);
  assert.deepEqual(liuyaoMcp.json.result.structuredContent.data.yaoArray, methodExamples.liuyao.liuyao.yaos);
  for (const scope of ['month', 'day', 'hour']) {
    const input = { question: '问题', taiyi: { scope, date: '2024-06-21T12:00:00Z' }, currentTime: '2025-01-01T00:00:00Z' };
    const computed = await request('/api/calculate', { method: 'taiyi', input });
    assert.equal(computed.status, 200, `太乙${scope}计计算失败`);
    assert.equal(computed.json.data.chart.scope, scope);
    const next = await request('/api/prompt', { method: 'taiyi', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `太乙${scope}计追问失败`);
    const altered = structuredClone(computed.json); altered.data.chart.lordCount++;
    assert.equal((await request('/api/prompt', { method: 'taiyi', result: altered, question: '追问' })).status, 400);
  }
  const taiyiMcp = await request('/mcp', { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'taiyi', arguments: { question: '问题', taiyi: { scope: 'hour', date: '2024-06-21T12:00:00Z' } } } });
  assert.equal(taiyiMcp.status, 200);
  assert.equal(taiyiMcp.json.result.structuredContent.data.chart.scope, 'hour');
  for (const scope of ['hour', 'day', 'month', 'year']) for (const method of ['zhuanpan', 'feipan']) {
    const input = { question: '问题', qimen: { scope, method, ...(['hour', 'day'].includes(scope) ? { juMethod: 'zhirun' } : {}) }, currentTime: '2025-01-01T00:00:00Z' };
    const computed = await request('/api/calculate', { method: 'qimen', input });
    assert.equal(computed.status, 200, `奇门 ${scope}/${method} 计算失败`);
    assert.equal(computed.json.data.scope, scope);
    assert.equal((await request('/api/prompt', { method: 'qimen', result: computed.json, question: '继续追问' })).status, 200);
    const altered = structuredClone(computed.json); altered.data.jiuGongGe[0].renPan.door = '伪造';
    assert.equal((await request('/api/prompt', { method: 'qimen', result: altered, question: '追问' })).status, 400);
  }
  const qimenMcp = await request('/mcp', { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'qimen', arguments: methodExamples.qimen } });
  assert.equal(qimenMcp.status, 200);
  assert.equal(qimenMcp.json.result.structuredContent.data.scope, 'hour');
  const solarInput = { question: '问题', divinationTime: '2024-02-04T08:30:00Z', qimen: { method: 'feipan', scope: 'hour', juMethod: 'zhirun', timeStandard: 'true-solar', longitude: 116.4 } };
  const solarHttp = await request('/api/calculate', { method: 'qimen', input: solarInput });
  const solarMcp = await request('/mcp', { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'qimen', arguments: solarInput } });
  assert.equal(solarHttp.status, 200);
  const solarHttpData = structuredClone(solarHttp.json.data);
  const solarMcpData = structuredClone(solarMcp.json.result.structuredContent.data);
  assert.ok(Number.isFinite(solarHttpData.timestamp));
  for (const { pointSnapshotTime } of [solarHttpData, solarMcpData]) {
    assert.equal(pointSnapshotTime.version, 1);
    assert.equal(pointSnapshotTime.divinationTime, solarInput.divinationTime);
    assert.equal(pointSnapshotTime.timestamp, solarHttpData.timestamp);
    const currentTimestamp = Date.parse(pointSnapshotTime.currentTime);
    assert.ok(Number.isFinite(currentTimestamp));
    assert.equal(pointSnapshotTime.currentTime, new Date(currentTimestamp).toISOString());
    delete pointSnapshotTime.currentTime;
  }
  assert.deepEqual(solarMcpData, solarHttpData);
  assert.match(solarHttp.json.prompt.text, /真太阳时/);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: solarHttp.json, question: '继续追问' })).status, 200);
  const alteredSolar = structuredClone(solarHttp.json); alteredSolar.data.timeContext.longitude++;
  assert.equal((await request('/api/prompt', { method: 'qimen', result: alteredSolar, question: '追问' })).status, 400);
  const rangeInput = { question: '问题', range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' }, qimen: { method: 'feipan', scope: 'hour' } };
  const rangeHttp = await request('/api/calculate', { method: 'qimen', input: rangeInput });
  const rangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'qimen', arguments: rangeInput } });
  assert.equal(rangeHttp.status, 200);
  assert.equal(rangeHttp.json.data.branches.length, 2);
  assert.deepEqual(rangeMcp.json.result.structuredContent.data, rangeHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: rangeHttp.json, question: '继续追问' })).status, 200);
  const alteredRange = structuredClone(rangeHttp.json); alteredRange.data.branches[0].data.zhiFu = '伪造';
  assert.equal((await request('/api/prompt', { method: 'qimen', result: alteredRange, question: '追问' })).status, 400);
  const solarRangeInput = { ...rangeInput, qimen: { ...rangeInput.qimen, timeStandard: 'true-solar', longitude: 116.4 } };
  const solarRange = await request('/api/calculate', { method: 'qimen', input: solarRangeInput });
  const solarRangeMcp = await request('/mcp', { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'qimen', arguments: solarRangeInput } });
  assert.equal(solarRange.status, 200);
  assert.equal(solarRange.json.data.branches.length, 3);
  assert.deepEqual(solarRangeMcp.json.result.structuredContent.data, solarRange.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: solarRange.json, question: '继续追问' })).status, 200);
  const civilInput = { question: '问题', range: { start: '2024-11-03T05:59:58Z', end: '2024-11-03T06:00:02Z' }, qimen: { timeStandard: 'civil', timeZoneId: 'America/New_York' } };
  const civilHttp = await request('/api/calculate', { method: 'qimen', input: civilInput });
  const civilMcp = await request('/mcp', { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'qimen', arguments: civilInput } });
  assert.equal(civilHttp.status, 200);
  assert.deepEqual(civilHttp.json.data.branches.map((branch) => branch.data.timezoneOffsetMinutes), [-240, -300]);
  assert.deepEqual(civilMcp.json.result.structuredContent.data, civilHttp.json.data);
  assert.equal((await request('/api/prompt', { method: 'qimen', result: civilHttp.json, question: '继续追问' })).status, 200);
  for (const huangji of [
    { mode: 'datetime', date: '2025-12-21T15:03:05Z' },
    { mode: 'coordinate', epochYear: 500, elapsedYears: 360 },
    { mode: 'reference', table: 'historical-era', shiIndex: 2190 },
    { mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-07-01T12:00:00', timeZoneId: 'America/New_York' },
    { mode: 'six-day', calendarModel: 'six-day-explicit-epoch', dateTime: '2026-08-24T15:30:00+08:00', epochDateTime: '2026-08-20T00:00:00+08:00' },
  ]) {
    const computed = await request('/api/calculate', { method: 'huangji-jingshi', input: { question: '问题', huangji, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `皇极 ${huangji.mode} 计算失败`);
    const next = await request('/api/prompt', { method: 'huangji-jingshi', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `皇极 ${huangji.mode} 追问失败`);
  }
  for (const jinkoujue of [{ method: 'time' }, { method: 'number', number: 15 }, { method: 'random' }]) {
    const computed = await request('/api/calculate', { method: 'jinkoujue', input: { question: '问题', jinkoujue, currentTime: '2025-01-01T00:00:00Z' } });
    assert.equal(computed.status, 200, `金口诀 ${jinkoujue.method} 计算失败`);
    assert.doesNotMatch(JSON.stringify(computed.json), /"(?:seed|randomTrace|randomFacts|randomTraceFact)"/i);
    const next = await request('/api/prompt', { method: 'jinkoujue', result: computed.json, question: '继续追问' });
    assert.equal(next.status, 200, `金口诀 ${jinkoujue.method} 追问失败`);
  }
  assert.equal((await request('/api/calculate', { method: 'bazi-independent', input: methodExamples.bazi })).status, 400);
  const tools = await request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  assert.deepEqual(tools.json.result.tools.map((item) => item.name), [...expected, 'reprompt', 'prompt_catalog']);
  const called = await request('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'zhuge', arguments: methodExamples.zhuge } });
  assert.equal(called.json.result.structuredContent.data.number, 50);
  const restricted = { ...env, ENABLED_METHODS: 'tarot' };
  assert.equal((await request('/api/schema?method=liuyao', undefined, restricted)).status, 400);
  assert.equal((await request('/api/prompts?method=liuyao', undefined, restricted)).status, 400);
  const restrictedSchema = await request('/api/schema', undefined, restricted);
  assert.deepEqual(restrictedSchema.json.reprompt.properties.method.enum, ['tarot']);
  const restrictedTools = await request('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }, restricted);
  assert.deepEqual(restrictedTools.json.result.tools.find((item) => item.name === 'reprompt').inputSchema.properties.method.enum, ['tarot']);
  assert.deepEqual(restrictedTools.json.result.tools.find((item) => item.name === 'prompt_catalog').inputSchema.properties.method.enum, ['tarot']);
  assert.equal((await request('/api/methods', undefined, { ...env, ENABLED_METHODS: 'bazi-independent' })).status, 500);
  assert.equal((await request('/api/methods', undefined, { ...env, ACCESS_TOKEN: 'test-token' })).status, 401);
  console.log(`独立术数网页及 Worker：旧核心未打包；${expected.length} 项计算、追问、目录、MCP 与访问控制通过。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wranglerManifest = fileURLToPath(import.meta.resolve('wrangler/package.json'));
  const { bin } = JSON.parse(await readFile(wranglerManifest, 'utf8'));
  const wrangler = join(dirname(wranglerManifest), bin.wrangler);
  const output = await mkdtemp(join(tmpdir(), 'mingyu-worker-profile-'));
  try {
    await checkWorkerProfile(output, wrangler);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}
