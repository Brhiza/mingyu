import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isCompleteOfflineCore, isOfflineManifestItem } from '../../src/lib/offline-manifest-rules.ts';
import { asteroidAssets } from '../asteroid-version.mjs';
import { characterVersion } from '../character-version.mjs';
import { qizhengPeriodAssets } from '../qizheng-period-version.mjs';
import { staticDataAssets } from '../static-data-version.mjs';

export async function prepareWorkerAssets(root, homeClosureFiles, workerInputs) {
  const asteroidDirectory = join(root, 'src/systems/astrology/data');
  const asteroids = asteroidAssets(asteroidDirectory);
  const asteroidVersion = JSON.parse(await readFile(join(asteroidDirectory, 'version.json'), 'utf8')).version;
  assert.equal(asteroids.version, asteroidVersion, '小行星星历版本与内容不一致');
  for (const [name, contents] of Object.entries(asteroids.assets)) {
    assert.equal(await readFile(join(root, 'dist/asteroid-data', asteroidVersion, name), 'utf8'), contents, `星历资源不一致：${name}`);
  }
  const qizhengPeriods = qizhengPeriodAssets(root);
  assert.ok(!Object.keys(workerInputs).some((path) => path.includes('/qizheng/period-data/shard-')), '七政周期分片不应打入 Worker');
  for (const [name, contents] of Object.entries(qizhengPeriods.files)) {
    assert.deepEqual(await readFile(join(root, 'dist/qizheng-period-data', qizhengPeriods.version, name)), contents);
  }
  const offlineManifest = JSON.parse(await readFile(join(root, 'dist/pwa-offline-manifest.json'), 'utf8'));
  assert.match(String(offlineManifest.version ?? ''), /^[a-f0-9]{8}$/, 'pwa-offline-manifest.json version 格式无效');
  assert.ok(isCompleteOfflineCore(offlineManifest.coreAssets, offlineManifest.shellAssets), 'pwa-offline-manifest.json 核心资源不完整或重复');
  const shellAssetSet = new Set(offlineManifest.shellAssets);
  const homeClosureUrls = new Set([...homeClosureFiles].map((file) => `/${file}`));
  for (const url of homeClosureUrls) {
    assert.ok(shellAssetSet.has(url), `离线清单中的核心壳必须覆盖首页静态闭包：${url}`);
  }
  // 除首页静态闭包外，仅允许纳入纯壳离线必需的 PwaStatusBar / PortalModalsHost 及其静态依赖，防止 shellAssets 无序膨胀。
  const extraShellAssets = [...shellAssetSet].filter((url) => !homeClosureUrls.has(url));
  assert.ok(
    extraShellAssets.length <= 6,
    `离线清单中的额外核心壳资源超出上限（${extraShellAssets.length} > 6）：${extraShellAssets.join(', ')}`,
  );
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
    assert.deepEqual(await readFile(join(root, 'dist/static-data', staticDataVersion, name)), contents, `静态典籍资源不一致：${name}`);
  }
  const { version: dictionaryVersion } = JSON.parse(await readFile(join(root, 'src/data/characters/version.json'), 'utf8'));
  assert.equal(characterVersion(join(root, 'src/data/characters')), dictionaryVersion, '字库版本与内容不一致');
  for (const name of ['index.json', 'search-order.json']) {
    assert.deepEqual(await readFile(join(root, 'dist/character-data', dictionaryVersion, name)), await readFile(join(root, 'src/data/characters', name)), `静态字库索引不一致：${name}`);
  }
  for (const kind of ['definitions', 'references']) for (let shard = 0; shard < 32; shard++) {
    const name = `${kind}-${String(shard).padStart(2, '0')}.json`;
    assert.deepEqual(await readFile(join(root, 'dist/character-data', dictionaryVersion, name)), await readFile(join(root, 'src/data/characters', name)), `静态字库分片不一致：${name}`);
  }

  let missingAsteroid = false;
  const asteroidRequests = [];
  const qizhengPeriodRequests = [];
  const staticFileSet = new Set(Object.keys(staticAssetsBundle.files));
  const env = { ASSETS: { fetch: async (request) => {
    const path = new URL(request.url).pathname;
    if (path.startsWith(`/asteroid-data/${asteroidVersion}/`)) {
      asteroidRequests.push(path);
      if (missingAsteroid) return new Response('missing', { status: 404 });
      return new Response(await readFile(join(root, 'dist', path)), { headers: { 'content-type': 'application/json' } });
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
      return new Response(await readFile(join(root, 'dist', path)), { headers: { 'content-type': 'application/json' } });
    }
    if (new RegExp(`^/character-data/${dictionaryVersion}/(?:index|search-order|(?:definitions|references)-\\d\\d)\\.json$`).test(path)) {
      return new Response(await readFile(join(root, 'dist', path)), { headers: { 'content-type': 'application/json' } });
    }
    return new Response('asset');
  } } };
  return {
    env,
    asteroidRequests,
    qizhengPeriodRequests,
    qizhengPeriods,
    setMissingAsteroid(value) { missingAsteroid = value; },
  };
}
