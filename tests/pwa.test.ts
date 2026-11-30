import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  clearOfflinePackCache,
  detectPwaInstallPlatform,
  downloadOfflinePack,
  inspectOfflinePackStatus,
  shouldAllowAutoOfflineWarm,
  type PwaOfflineManifest,
} from '../src/lib/pwa.ts';

function createMemoryCacheStorage(): {
  cacheStorage: CacheStorage;
  buckets: Map<string, Map<string, Response>>;
} {
  const buckets = new Map<string, Map<string, Response>>();

  const makeCache = (bucket: Map<string, Response>): Cache =>
    ({
      async match(request: RequestInfo | URL) {
        const key = typeof request === 'string' ? request : String(request);
        return bucket.get(key);
      },
      async put(request: RequestInfo | URL, response: Response) {
        const key = typeof request === 'string' ? request : String(request);
        bucket.set(key, response);
      },
      async delete(request: RequestInfo | URL) {
        const key = typeof request === 'string' ? request : String(request);
        return bucket.delete(key);
      },
      async keys() {
        return [...bucket.keys()].map((url) => new Request(url));
      },
    }) as unknown as Cache;

  const cacheStorage: CacheStorage = {
    async open(name: string) {
      let bucket = buckets.get(name);
      if (!bucket) {
        bucket = new Map();
        buckets.set(name, bucket);
      }
      return makeCache(bucket);
    },
    async match(request: RequestInfo | URL) {
      const key = typeof request === 'string' ? request : String(request);
      for (const bucket of buckets.values()) {
        const hit = bucket.get(key);
        if (hit) return hit;
      }
      return undefined;
    },
    async has(name: string) {
      return buckets.has(name);
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
    async keys() {
      return [...buckets.keys()];
    },
  } as unknown as CacheStorage;

  return { cacheStorage, buckets };
}

test('detectPwaInstallPlatform 正确识别各类安装平台与宿主环境', () => {
  assert.equal(
    detectPwaInstallPlatform({ isStandalone: true, hasDeferredPrompt: true }),
    'standalone',
  );
  assert.equal(
    detectPwaInstallPlatform({ isStandalone: false, hasDeferredPrompt: true }),
    'native-prompt',
  );
  assert.equal(
    detectPwaInstallPlatform({
      isStandalone: false,
      hasDeferredPrompt: false,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    }),
    'ios-safari',
  );
  assert.equal(
    detectPwaInstallPlatform({
      isStandalone: false,
      hasDeferredPrompt: false,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
    }),
    'ios-other',
  );
  assert.equal(
    detectPwaInstallPlatform({
      isStandalone: false,
      hasDeferredPrompt: false,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50',
    }),
    'in-app',
  );
  assert.equal(
    detectPwaInstallPlatform({
      isStandalone: false,
      hasDeferredPrompt: false,
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
      maxTouchPoints: 0,
    }),
    'unsupported',
  );
});

test('downloadOfflinePack 支持分桶存储、跳过已缓存项、中断取消与清理统计', async () => {
  const manifest: PwaOfflineManifest = {
    version: 'abcd1234',
    coreCount: 3,
    coreBytes: 350,
    characterCount: 2,
    characterBytes: 200,
    coreAssets: [
      { url: '/assets/index-1.js', bytes: 100 },
      { url: '/static-data/hash1/yilin.json', bytes: 150 },
      { url: '/asteroid-data/hash2/ceres.json', bytes: 100 },
    ],
    characterAssets: [
      { url: '/character-data/hash3/index.json', bytes: 80 },
      { url: '/character-data/hash3/definitions-00.json', bytes: 120 },
    ],
  };

  const { cacheStorage, buckets } = createMemoryCacheStorage();
  const runtimeBucket = await cacheStorage.open('mingyu-v2-runtime-abcd1234');
  await runtimeBucket.put('/assets/index-1.js', new Response('already-cached', { headers: { 'content-type': 'application/javascript' } }));

  const fetchedUrls: string[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    fetchedUrls.push(url);
    return new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const resCore = await downloadOfflinePack(manifest, 'core', undefined, {
    cacheStorage,
    fetcher,
    concurrency: 2,
  });
  assert.deepEqual(resCore, { downloaded: 2, skipped: 1, failed: 0 });
  assert.deepEqual(fetchedUrls.sort(), [
    '/asteroid-data/hash2/ceres.json',
    '/static-data/hash1/yilin.json',
  ]);
  assert.ok(buckets.get('mingyu-v2-data-v1')?.has('/static-data/hash1/yilin.json'));
  assert.ok(buckets.get('mingyu-v2-data-v1')?.has('/asteroid-data/hash2/ceres.json'));

  const statusAfterCore = await inspectOfflinePackStatus(manifest, cacheStorage);
  assert.equal(statusAfterCore.coreCached, 3);
  assert.equal(statusAfterCore.characterCached, 0);

  // AbortSignal 测试
  const ac = new AbortController();
  const resAborted = await downloadOfflinePack(manifest, 'characters', undefined, {
    cacheStorage,
    signal: ac.signal,
    fetcher: async (input) => {
      ac.abort();
      const url = typeof input === 'string' ? input : String(input);
      return new Response('{"ok":true}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
    concurrency: 1,
  });
  assert.ok(resAborted.downloaded <= 1);

  await clearOfflinePackCache(cacheStorage);
  const statusAfterClear = await inspectOfflinePackStatus(manifest, cacheStorage);
  assert.equal(statusAfterClear.coreCached, 0);
  assert.equal(statusAfterClear.characterCached, 0);
});

test('public/manifest.webmanifest 包含独立应用元数据、maskable 图标与快捷入口且文件存在', () => {
  const manifestPath = join(process.cwd(), 'public', 'manifest.webmanifest');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    id?: string;
    display?: string;
    display_override?: string[];
    launch_handler?: { client_mode?: string[] };
    icons?: Array<{ src: string; sizes: string; purpose?: string }>;
    shortcuts?: Array<{ name: string; url: string; icons?: Array<{ src: string }> }>;
  };

  assert.equal(manifest.id, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.display_override) && manifest.display_override.includes('standalone'));
  assert.ok(Array.isArray(manifest.launch_handler?.client_mode));

  const icons = manifest.icons ?? [];
  assert.ok(icons.some((i) => i.purpose === 'any' && i.sizes === '192x192'));
  assert.ok(icons.some((i) => i.purpose === 'any' && i.sizes === '512x512'));
  assert.ok(icons.some((i) => i.purpose === 'maskable' && i.sizes === '192x192'));
  assert.ok(icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'));

  for (const icon of icons) {
    const filePath = join(process.cwd(), 'public', icon.src.replace(/^\//, ''));
    assert.ok(existsSync(filePath), `缺少清单图标文件：${icon.src}`);
  }

  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 4);
  for (const sc of manifest.shortcuts) {
    assert.ok(sc.name && sc.url.startsWith('/'));
  }
});

test('shouldAllowAutoOfflineWarm 仅在在线且非省流量、非 2G 弱网时允许自动离线预热', () => {
  assert.equal(shouldAllowAutoOfflineWarm(null, false), false);
  assert.equal(shouldAllowAutoOfflineWarm({ saveData: true, effectiveType: '4g' }, true), false);
  assert.equal(shouldAllowAutoOfflineWarm({ saveData: false, effectiveType: '2g' }, true), false);
  assert.equal(shouldAllowAutoOfflineWarm({ saveData: false, effectiveType: 'slow-2g' }, true), false);
  assert.equal(shouldAllowAutoOfflineWarm({ saveData: false, effectiveType: '3g' }, true), true);
  assert.equal(shouldAllowAutoOfflineWarm({ saveData: false, effectiveType: '4g' }, true), true);
  assert.equal(shouldAllowAutoOfflineWarm(null, true), true);
});
