import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  clearOfflinePackCache,
  detectPwaInstallPlatform,
  downloadOfflinePack,
  fetchOfflineManifest,
  getCurrentDocumentEntryScript,
  inspectOfflinePackStatus,
  PWA_UPDATE_CHECK_INTERVAL_MS,
  shouldAllowAutoOfflineWarm,
  shouldSilentlyActivateWaitingWorker,
  type PwaOfflineManifest,
} from '../../src/lib/pwa.ts';
import { OFFLINE_CARD_BACKS } from '../../src/lib/offline-manifest-rules';
import { calculate } from '../../src/core.ts';
import { parseQizhengPeriodShard, qizhengPeriodDataVersion } from '../../src/data/loaders/qizheng-period-data.ts';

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
    if (url.includes('/asteroid-data/')) return Response.json({ jd0: 2451545, seg_days: 4, segments: [[[1], [2], [3]]] });
    if (url.endsWith('/index.json')) {
      return Response.json({ glyphs: { 一: 0 }, records: [['一', '一', '一', 1, null, null, null, null, null, null, null, null, true]] });
    }
    if (url.endsWith('/definitions-00.json')) return Response.json({ 0: '释义' });
    return Response.json({ ok: true });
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
  assert.ok(buckets.get('mingyu-v2-runtime-abcd1234')?.has('/static-data/hash1/yilin.json'));
  assert.ok(buckets.get('mingyu-v2-runtime-abcd1234')?.has('/asteroid-data/hash2/ceres.json'));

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

test('public/_headers 要求未加哈希的主题初始化脚本重新验证缓存', () => {
  const headers = readFileSync(join(process.cwd(), 'public', '_headers'), 'utf8');
  assert.match(headers, /^\/theme-init\.js\r?\n[ \t]+Cache-Control: no-cache\s*$/m);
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

test('离线清单允许七政周期分片且完成离线准备后可断网完成 2026 年全年周期排盘', async () => {
  const shardUrl = `/qizheng-period-data/${qizhengPeriodDataVersion}/shard-2025-2049.json`;
  const shardRaw = readFileSync(
    join(process.cwd(), 'src/systems/qizheng/period-data/shard-2025-2049.json'),
    'utf8',
  );
  const shellAssets = ['/assets/index-test.js', '/assets/index-test.css'];
  const required = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 }));
  const validManifest: PwaOfflineManifest = {
    version: 'abcd1234',
    shellAssets,
    coreCount: 1 + required.length,
    coreBytes: Buffer.byteLength(shardRaw) + required.length,
    characterCount: 0,
    characterBytes: 0,
    coreAssets: [{ url: shardUrl, bytes: Buffer.byteLength(shardRaw) }, ...required],
    characterAssets: [],
  };

  const accepted = await fetchOfflineManifest(async () => Response.json(validManifest));
  assert.ok(accepted, '合法的七政周期分片路径应通过离线清单校验');
  assert.equal(accepted.coreAssets[0]?.url, shardUrl);

  for (const badUrl of [
    '/qizheng-period-data/short/shard-2025-2049.json',
    `/qizheng-period-data/${qizhengPeriodDataVersion}/../secret.json`,
  ]) {
    const rejected = await fetchOfflineManifest(async () =>
      Response.json({
        ...validManifest,
        coreAssets: [{ url: badUrl, bytes: 10 }, ...required],
      }),
    );
    assert.equal(rejected, null, `非法路径应被拒绝：${badUrl}`);
  }

  const { cacheStorage, buckets } = createMemoryCacheStorage();
  const staticCache = await cacheStorage.open('mingyu-v2-static-abcd1234');
  await staticCache.put(shellAssets[0], new Response('x', { headers: { 'content-type': 'text/javascript' } }));
  await staticCache.put(shellAssets[1], new Response('x', { headers: { 'content-type': 'text/css' } }));
  const dataCache = await cacheStorage.open('mingyu-v2-runtime-abcd1234');
  for (const url of OFFLINE_CARD_BACKS) {
    await dataCache.put(url, new Response('x', { headers: { 'content-type': 'image/webp' } }));
  }
  const downloadRes = await downloadOfflinePack(accepted, 'core', undefined, {
    cacheStorage,
    fetcher: async (input) => {
      assert.equal(input, shardUrl);
      return new Response(shardRaw, { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.deepEqual(downloadRes, { downloaded: 1, skipped: required.length, failed: 0 });
  assert.ok(buckets.get('mingyu-v2-runtime-abcd1234')?.has(shardUrl));
  assert.equal((await inspectOfflinePackStatus(accepted, cacheStorage)).coreCached, 1 + required.length);

  const offlineLoader = async (shard: string) => {
    const url = `/qizheng-period-data/${qizhengPeriodDataVersion}/${shard}.json`;
    const bucket = await cacheStorage.open('mingyu-v2-runtime-abcd1234');
    const cached = await bucket.match(url);
    if (!cached) throw new Error(`离线缓存缺少七政分片：${url}`);
    return parseQizhengPeriodShard(cached);
  };

  const qizhengInput = {
    question: '2026 年全年周期离线测试',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
    flow: { kind: 'year' as const, year: 2026 },
    periodEvents: true,
  };

  const offlineResult = await calculate('qizheng', qizhengInput, { qizhengPeriodData: offlineLoader });
  assert.equal(offlineResult.method, 'qizheng');
  assert.ok(offlineResult.data.flowing?.period?.events.length > 0);

  await clearOfflinePackCache(cacheStorage);
  await assert.rejects(
    () => calculate('qizheng', qizhengInput, { qizhengPeriodData: offlineLoader }),
    /离线缓存缺少七政分片/,
  );
});

test('offline pack readiness is derived from the active worker and the current cache contents', async (t) => {
  const { prepareOfflinePack, getPwaSnapshot, hasControlledOfflineShell } = await import('../../src/lib/pwa.ts?readiness');
  const version = 'a11ce001';
  const shellAssets = ['/assets/index-test.js', '/assets/index-test.css'];
  const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 17 }));
  const manifest = { version, shellAssets, coreAssets, characterAssets: [] };
  const controller = {
    postMessage(_: unknown, [port]: MessagePort[]) { port.postMessage({ version, shell: true }); },
  } as unknown as ServiceWorker;
  const workers = { controller: null as ServiceWorker | null };
  let online = true;
  const { cacheStorage } = createMemoryCacheStorage();
  const fetched: string[] = [];
  const fetcher: typeof fetch = async (url) => {
    const path = String(url);
    if (path === '/pwa-offline-manifest.json') return new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/json' } });
    assert.equal(online, true);
    fetched.push(path);
    const mime = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'image/webp';
    return new Response('body', { headers: { 'content-type': mime } });
  };
  for (const [key, value] of Object.entries({
    navigator: { serviceWorker: workers, get onLine() { return online; } },
    fetch: fetcher,
    caches: cacheStorage,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key));
  }

  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'idle');
  assert.deepEqual(fetched, []);
  workers.controller = controller;
  assert.equal(await hasControlledOfflineShell('wrong-version', workers), false);
  const pending = hasControlledOfflineShell(version, workers);
  workers.controller = null;
  assert.equal(await pending, false);
  workers.controller = controller;

  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(getPwaSnapshot().offlinePercent, 100);
  assert.deepEqual(fetched.sort(), coreAssets.map(({ url }) => url).sort());

  online = false;
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  await (await cacheStorage.open(`mingyu-v2-runtime-${version}`)).delete(OFFLINE_CARD_BACKS[0]);
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'paused');

  online = true;
  await prepareOfflinePack();
  assert.equal(getPwaSnapshot().offlinePhase, 'ready');
  assert.equal(fetched.at(-1), OFFLINE_CARD_BACKS[0]);
});

test('an offline download deadline releases stalled headers and JSON body reads', async (t) => {
  const { cacheStorage, buckets } = createMemoryCacheStorage();
  const url = '/assets/test.json';
  const manifest = {
    version: 'a11ce001', coreAssets: [{ url, bytes: 10 }], characterAssets: [],
    coreCount: 1, coreBytes: 10, characterCount: 0, characterBytes: 0,
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const stall of ['headers', 'body']) {
    const started = Promise.withResolvers<void>();
    let signal: AbortSignal | null | undefined;
    let finishBody: (() => void) | undefined;
    const request = downloadOfflinePack(manifest, 'core', undefined, {
      cacheStorage,
      fetcher: async (_, init) => {
        signal = init?.signal;
        started.resolve();
        if (stall === 'headers') return new Promise<Response>(() => {});
        return new Response(new ReadableStream({ start(controller) {
          finishBody = () => {
            controller.enqueue(new TextEncoder().encode('{"late":true}'));
            controller.close();
          };
        } }), { headers: { 'content-type': 'application/json' } });
      },
    });
    await started.promise;
    await new Promise(setImmediate);
    t.mock.timers.tick(30_000);
    assert.deepEqual(await request, { downloaded: 0, skipped: 0, failed: 1 });
    assert.equal(signal?.aborted, true);
    finishBody?.();
    assert.equal(buckets.get('mingyu-v2-runtime-a11ce001')?.has(url), false);
  }
  assert.deepEqual(await downloadOfflinePack(manifest, 'core', undefined, { cacheStorage, fetcher: async () => Response.json({ ok: true }) }),
    { downloaded: 1, skipped: 0, failed: 0 });
});

test('前台更新检查节流为 3 分钟且仅对与当前页面匹配的等待中 SW 静默接管', () => {
  assert.equal(PWA_UPDATE_CHECK_INTERVAL_MS, 180_000);

  const entryScript = '/assets/index-BeZlIjR-.js';
  assert.equal(
    shouldSilentlyActivateWaitingWorker(entryScript, {
      shell: true,
      shellAssets: ['/assets/index-BeZlIjR-.css', entryScript],
    }),
    true,
  );
  assert.equal(
    shouldSilentlyActivateWaitingWorker('/assets/index-OldHash1.js', {
      shell: true,
      shellAssets: ['/assets/index-BeZlIjR-.css', entryScript],
    }),
    false,
  );
  assert.equal(
    shouldSilentlyActivateWaitingWorker(null, {
      shell: true,
      shellAssets: [entryScript],
    }),
    false,
  );
  assert.equal(
    shouldSilentlyActivateWaitingWorker(entryScript, {
      shell: false,
      shellAssets: [entryScript],
    }),
    false,
  );
  assert.equal(shouldSilentlyActivateWaitingWorker(entryScript, undefined), false);

  const fakeDoc = {
    querySelectorAll: () => [
      { getAttribute: () => '/theme-init.js' },
      { getAttribute: () => 'https://sydf.cc/assets/index-BeZlIjR-.js' },
    ],
  } as unknown as Document;
  assert.equal(getCurrentDocumentEntryScript(fakeDoc), entryScript);
  assert.equal(getCurrentDocumentEntryScript({ querySelectorAll: () => [] } as unknown as Document), null);
});
