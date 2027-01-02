import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { methodExamples } from '../method-examples.mjs';
import { staticDataSpecs } from '../static-data-version.mjs';

export function resolveDynamicManifestEntry(manifest, sourcePath) {
  const name = sourcePath.split('/').at(-1).replace(/\.[^.]+$/, '');
  const exact = Object.entries(manifest).filter(([key, entry]) =>
    entry.isDynamicEntry && (key === sourcePath || entry.src === sourcePath));
  if (exact.length) {
    assert.equal(exact.length, 1, `构建清单中应有唯一动态入口：${sourcePath}（${exact.map(([key]) => key).join(', ')}）`);
    return exact[0][0];
  }
  const byFlag = Object.entries(manifest).filter(([, entry]) =>
    entry.isDynamicEntry && !entry.src && entry.name === name);
  if (byFlag.length) {
    assert.equal(byFlag.length, 1, `构建清单中应有唯一动态入口：${sourcePath}（${byFlag.map(([key]) => key).join(', ')}）`);
    return byFlag[0][0];
  }
  // Vite 8 / Rolldown may omit isDynamicEntry/src when a dynamically imported module also serves static importers.
  const calcEntries = sourcePath.startsWith('src/systems/')
    ? Object.entries(manifest).filter(([, entry]) => entry.name === 'calculate' && Array.isArray(entry.dynamicImports))
    : [];
  const scopeEntries = calcEntries.length ? calcEntries : Object.values(manifest).map((entry) => ['', entry]);
  const dynamicRefs = new Set(scopeEntries.flatMap(([, entry]) => entry.dynamicImports ?? []));
  const byRef = Object.entries(manifest).filter(([key, entry]) =>
    dynamicRefs.has(key) && !entry.src && entry.name === name);
  assert.equal(byRef.length, 1, `构建清单中应有唯一动态入口：${sourcePath}（${byRef.map(([key]) => key).join(', ')}）`);
  return byRef[0][0];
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
  const key = resolveDynamicManifestEntry(manifest, 'src/app/components/result/ResultWorkbench.tsx');
  const deps = [...collectStaticManifestDeps(manifest, key)];
  for (const forbidden of ['vendor-zod', 'location', 'local-agent', 'multi-hecan', 'situation-digest',
    'ResultAiAssistant', 'ResultPromptDrawer', 'ResultAdvancedControls', 'date-field-dialog', 'date-picker-', 'SingleChartAiPanel',
    'ReadingSchoolFields', 'runes-meta', 'ziwei-cards-meta', 'tarot-spreads-meta', 'yapai-meta', 'feature-tokens', 'date-field']) {
    assert.ok(
      !deps.some((dep) => dep.includes(forbidden) || manifest[dep].file.includes(forbidden)),
      `ResultWorkbench.tsx 不应静态依赖 ${forbidden}：${deps.join(', ')}`,
    );
  }
  return deps;
}

function closureFiles(manifest, depKeys) {
  return new Set([...depKeys].flatMap((dep) => [manifest[dep].file, ...manifest[dep].css ?? []]));
}

async function measureFiles(root, files) {
  let raw = 0;
  let gzip = 0;
  for (const relPath of files) {
    const contents = await readFile(join(root, 'dist', relPath));
    raw += contents.length;
    gzip += gzipSync(contents).length;
  }
  return { raw, gzip };
}

function reportSize(label, files, { raw, gzip }) {
  console.log(`${label}：${files.size} 个文件，${(raw / 1024).toFixed(1)} KiB raw / ${(gzip / 1024).toFixed(1)} KiB gzip`);
}

export async function checkWebBundle(root) {
  const manifest = JSON.parse(await readFile(join(root, 'dist/.vite/manifest.json'), 'utf8'));
  const webSources = Object.keys(manifest);
  assert.ok(!webSources.some((path) => path.includes('src/legacy-') || path.includes('tests/legacy/') || path.includes('packages/core/')), '精简网页不得引用旧核心');
  assert.ok(!webSources.some((path) => /src\/data\/characters\/(?:index|search-order|(?:definitions|references)-\d\d)\.json$/.test(path)), '网页和 Worker 应共用静态字库，不重复打包索引、字义和原文');
  assert.ok(!webSources.some((path) => /src\/systems\/astrology\/data\/(ceres|pallas|juno|vesta)_cheb\.js$/.test(path)), '网页和 Worker 应共用小行星星历，不重复打包脚本');
  for (const spec of staticDataSpecs) {
    assert.ok(!webSources.includes(spec.relativePath), `网页主包不应静态打入静态典籍：${spec.relativePath}`);
  }
  const builtAssetFiles = await readdir(join(root, 'dist/assets'));
  const calcWorkerFile = builtAssetFiles.find((name) => /^calc\.worker-.*\.js$/.test(name));
  const rangeWorkerFile = builtAssetFiles.find((name) => /^range\.worker-.*\.js$/.test(name));
  assert.equal(calcWorkerFile, undefined, `常规算盘已回迁主线程按需加载，不应再生成 calc.worker：${calcWorkerFile}`);
  assert.ok(rangeWorkerFile, '独立网页缺少 range.worker 构建产物');
  const rangeWorkerStat = await stat(join(root, 'dist/assets', rangeWorkerFile));
  assert.ok(rangeWorkerStat.size < 100 * 1024, `range.worker 入口体积过大（应已拆分为按需导入）：${rangeWorkerStat.size} B`);
  const entryStaticImports = Array.isArray(manifest['index.html']?.imports) ? manifest['index.html'].imports : [];
  assert.ok(
    !entryStaticImports.some((imp) => /(?:^|[_/])(?:calculate|reprompt)-/.test(imp)),
    `首屏入口不应静态打入 calculate/reprompt：${entryStaticImports.join(', ')}`,
  );
  const homeDeps = collectStaticManifestDeps(manifest, 'index.html');
  const homeClosureFiles = closureFiles(manifest, homeDeps);
  for (const forbidden of ['ResultWorkbench', 'FoldableDuoDock', 'offline-pack', 'app-ai-report']) {
    assert.ok(![...homeDeps, ...homeClosureFiles].some((entry) => entry.includes(forbidden)), `首页不应静态依赖 ${forbidden}`);
  }
  for (const name of ['vendor-astronomy-engine', 'vendor-caelus']) {
    const file = builtAssetFiles.find((entry) => entry.startsWith(`${name}-`) && entry.endsWith('.js'));
    assert.ok(file, `缺少天文分片：${name}`);
    assert.ok(!homeClosureFiles.has(`assets/${file}`), `首页静态闭包不应加载 ${file}`);
    assert.ok((await stat(join(root, 'dist/assets', file))).size < 500_000, `天文分片超过 500 kB：${file}`);
  }
  const home = await measureFiles(root, homeClosureFiles);
  reportSize('首页静态闭包', homeClosureFiles, home);
  assert.ok(
    home.raw > 0 && home.raw < 1400 * 1024,
    `首页静态闭包原始体积超出红线（${(home.raw / 1024).toFixed(1)} KiB >= 1400 KiB）`,
  );
  assert.ok(
    home.gzip > 0 && home.gzip <= 235 * 1024,
    `首页静态闭包 gzip 体积超出预算（${(home.gzip / 1024).toFixed(1)} KiB > 235 KiB）`,
  );
  const idleEntry = resolveDynamicManifestEntry(manifest, 'src/app/views/WorkspaceInputRoutes.tsx');
  const idleDeps = collectStaticManifestDeps(manifest, idleEntry);
  const idleFiles = new Set([...closureFiles(manifest, idleDeps)].filter((file) => !homeClosureFiles.has(file)));
  const idle = await measureFiles(root, idleFiles);
  reportSize('首页空闲预取增量', idleFiles, idle);
  assert.ok(idleFiles.size <= 1 && idle.raw <= 32 * 1024 && idle.gzip <= 12 * 1024, '首页空闲预取最多新增 1 个文件、32 KiB raw / 12 KiB gzip');
  // 用清单区分同前缀的模块（如 ssgw-story），仍检查未登记在网页清单中的 Worker 副本。
  const chunkNames = new Map(Object.values(manifest).map((entry) => [entry.file, entry.name]));
  for (const chunkBase of ['huangji-tables', 'zhuge', 'ssgw', 'pillars']) {
    const matched = builtAssetFiles.filter((file) => {
      if (!file.endsWith('.js')) return false;
      const name = chunkNames.get(`assets/${file}`);
      return name ? name === chunkBase : file.startsWith(`${chunkBase}-`);
    });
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
  const resultFiles = new Set([...homeClosureFiles, ...closureFiles(manifest, checkResultPageClosure(manifest))]);
  reportSize('结果页静态闭包（含壳）', resultFiles, await measureFiles(root, resultFiles));
  checkDomainIsolationClosures(manifest);
  return { manifest, homeClosureFiles };
}

function matchesManifestChunk(manifest, dep, token) {
  const entry = manifest[dep];
  const file = String(entry?.file || '');
  if (token === 'ephemeris') {
    return entry?.name === 'ephemeris' || (file.includes('ephemeris-') && !file.includes('ephemeris-range-'));
  }
  return entry?.name === token || dep.includes(token) || file.includes(token);
}

function isHeavyEphemerisChunk(manifest, dep, cache) {
  if (cache.has(dep)) return cache.get(dep);
  const entry = manifest[dep];
  if (!entry || entry.name !== 'ephemeris') {
    cache.set(dep, false);
    return false;
  }
  const deps = collectStaticManifestDeps(manifest, dep);
  const heavy = [...deps].some((item) => matchesManifestChunk(manifest, item, 'vendor-caelus'));
  cache.set(dep, heavy);
  return heavy;
}

export function checkDomainIsolationClosures(manifest) {
  const heavyCache = new Map();
  const assertIsolated = (sourcePath, forbiddenTokens, { forbidHeavyEphemeris = false } = {}) => {
    const entryKey = resolveDynamicManifestEntry(manifest, sourcePath);
    const deps = [...collectStaticManifestDeps(manifest, entryKey)];
    if (forbidHeavyEphemeris) {
      const heavyHit = deps.find((dep) => isHeavyEphemerisChunk(manifest, dep, heavyCache));
      assert.equal(heavyHit, undefined, `${sourcePath} 不应静态依赖重型星历分片：${heavyHit}`);
    }
    for (const token of forbiddenTokens) {
      const hit = deps.find((dep) => matchesManifestChunk(manifest, dep, token));
      assert.equal(hit, undefined, `${sourcePath} 不应静态依赖 ${token}：${hit}`);
    }
  };

  // 东方/术数/风水/黄历/签占入口：严禁引入西占星历内核与牌卡数据
  const easternEntries = [
    'src/systems/bazi.ts',
    'src/systems/bazi-synastry.ts',
    'src/systems/bazi-ziwei.ts',
    'src/systems/ziwei.ts',
    'src/systems/liuyao.ts',
    'src/systems/liuren.ts',
    'src/systems/meihua.ts',
    'src/systems/qimen.ts',
    'src/systems/xiaoliuren.ts',
    'src/systems/taiyi.ts',
    'src/systems/jinkoujue.ts',
    'src/systems/wuyun.ts',
    'src/systems/almanac.ts',
    'src/systems/bazhai.ts',
    'src/systems/xuankong.ts',
    'src/systems/residential.ts',
    'src/systems/ssgw.ts',
    'src/systems/sanshan-shengbei.ts',
    'src/systems/zhuge.ts',
    'src/app/components/fengshui/FengShuiWorkbench.tsx',
  ];
  for (const sourcePath of easternEntries) {
    assertIsolated(sourcePath, ['vendor-caelus', 'tarot-data', 'lenormand-data'], { forbidHeavyEphemeris: true });
  }

  // 非天文计算子集（未依赖真太阳时/月相）亦不应拉取 astronomy-engine 或任何 ephemeris 分片
  for (const sourcePath of [
    'src/systems/taiyi.ts',
    'src/systems/wuyun.ts',
    'src/systems/almanac.ts',
    'src/systems/bazhai.ts',
    'src/systems/xuankong.ts',
    'src/systems/residential.ts',
    'src/systems/ssgw.ts',
    'src/systems/zhuge.ts',
    'src/app/components/fengshui/FengShuiWorkbench.tsx',
  ]) {
    assertIsolated(sourcePath, ['vendor-astronomy-engine', 'ephemeris']);
  }
  assertIsolated('src/systems/zhuge.ts', ['vendor-tyme', 'ephemeris-range']);

  // 已与紫微格局库解耦的八字入口：严禁引入 ziwei-patterns
  for (const sourcePath of ['src/systems/bazi.ts', 'src/systems/bazi-synastry.ts']) {
    assertIsolated(sourcePath, ['ziwei-patterns']);
  }

  // 牌卡、符文与签占面板入口：严禁引入 Zod、历法、星历及跨牌组数据（ziwei-cards 保留运行时 schema 校验除外）
  assertIsolated('src/app/components/divination/CardDrawStudio.tsx', ['vendor-zod', 'vendor-tyme', 'vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'tarot-data', 'lenormand-data', 'ephemeris', 'ephemeris-range'], { forbidHeavyEphemeris: true });
  assertIsolated('src/app/components/divination/CustomOraclePanel.tsx', ['vendor-zod', 'vendor-tyme', 'vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'tarot-data', 'lenormand-data', 'ephemeris', 'ephemeris-range'], { forbidHeavyEphemeris: true });
  assertIsolated('src/systems/tarot.ts', ['vendor-zod', 'vendor-tyme', 'vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'lenormand-data', 'ephemeris', 'ephemeris-range'], { forbidHeavyEphemeris: true });
  assertIsolated('src/systems/lenormand.ts', ['vendor-zod', 'vendor-tyme', 'vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'tarot-data', 'ephemeris', 'ephemeris-range'], { forbidHeavyEphemeris: true });
  assertIsolated('src/systems/runes.ts', ['vendor-zod', 'vendor-tyme', 'vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'tarot-data', 'lenormand-data', 'ephemeris', 'ephemeris-range'], { forbidHeavyEphemeris: true });
  assertIsolated('src/systems/yapai.ts', ['vendor-zod', 'vendor-tyme', 'vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'tarot-data', 'lenormand-data', 'ephemeris', 'ephemeris-range'], { forbidHeavyEphemeris: true });
  assertIsolated('src/systems/ssgw.ts', ['vendor-zod', 'ziwei-patterns', 'ephemeris-range']);
  assertIsolated('src/systems/ziwei-cards.ts', ['vendor-caelus', 'vendor-astronomy-engine', 'ziwei-patterns', 'tarot-data', 'lenormand-data', 'ephemeris'], { forbidHeavyEphemeris: true });

  // 已验证不含 Zod 的术数与占星入口：防止后续误引入 vendor-zod
  for (const sourcePath of [
    'src/systems/sanshan-shengbei.ts',
    'src/systems/liuren.ts',
    'src/systems/liuyao.ts',
    'src/systems/meihua.ts',
    'src/systems/qimen.ts',
    'src/systems/astrolabe.ts',
    'src/systems/vedic.ts',
    'src/systems/suyao.ts',
    'src/app/components/boards/astro/SuyaoBoard.tsx',
    'src/app/components/fengshui/FengShuiWorkbench.tsx',
    'src/systems/almanac.ts',
    'src/systems/zhuge.ts',
  ]) {
    assertIsolated(sourcePath, ['vendor-zod']);
  }

  // 西占/印占/宿曜入口：严禁引入牌卡数据
  for (const sourcePath of [
    'src/systems/astrolabe.ts',
    'src/systems/vedic.ts',
    'src/systems/suyao.ts',
    'src/systems/horary.ts',
    'src/systems/human-design.ts',
    'src/app/components/boards/astro/SuyaoBoard.tsx',
  ]) {
    assertIsolated(sourcePath, ['tarot-data', 'lenormand-data']);
  }
}

export function checkFortuneClosure(manifest) {
  const fortuneKey = resolveDynamicManifestEntry(manifest, 'src/systems/fortune.ts');
  const fortuneDeps = [...collectStaticManifestDeps(manifest, fortuneKey)];
  for (const forbidden of ['vendor-zod', 'situation-digest', 'astrolabe', 'bazi', 'ziwei']) {
    assert.ok(
      !fortuneDeps.some((dep) => dep.includes(forbidden) || String(manifest[dep]?.file || '').includes(forbidden)),
      `fortune.ts 不应静态依赖 ${forbidden}：${fortuneDeps.join(', ')}`,
    );
  }
}
