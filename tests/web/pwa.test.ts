import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, afterEach, describe, it, type TestContext } from 'node:test';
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
import {
  applyDocumentFaviconLink,
  BUILT_IN_FAVICON_PALETTE,
  buildSealFaviconDataUrl,
  inferFaviconMimeType,
  resetFaviconSyncStateForTests,
  resolveThemeFaviconColors,
  syncDocumentFavicon,
} from '../../src/app/theme-favicon';
import { loadAssetManifest, setCustomAssetOriginOverride } from '../../src/web/remote-assets';
import { registerHooks } from 'node:module';
import { resetPreloadCacheForTest, schedulePostMountIdlePrefetch, shouldAllowIdlePrefetch } from '../../src/app/preload-scheduler';
import { spawnSync } from 'node:child_process';
import { createElement, type ReactElement } from 'react';
import { prerender } from 'react-dom/static';
import * as runesMeta from '../../src/systems/runes-meta';
import * as runesEngine from '../../src/systems/runes';
import * as yapaiMeta from '../../src/systems/yapai-meta';
import * as yapaiEngine from '../../src/systems/yapai';
import * as ziweiCardsMeta from '../../src/systems/ziwei-cards-meta';
import * as ziweiCardsEngine from '../../src/systems/ziwei-cards';
import { lookupMetaphysicsTerm } from '../../src/systems/terms';
import { resolveObjectURL } from 'node:buffer';
import { zhouyiInput } from '../../src/schemas/reference';
import { exportAllDivinationRecordsForBackup, loadDivinationRecordResult, saveDivinationRecord } from '../../src/web/workspace/cases-store';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { computeMobileKeyboardMetrics } from '../../src/app/hooks/useMobileViewportKeyboard';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkspaceNavigation } from '../../src/app/views/WorkspaceNavigation';
import { FoldableDuoDock } from '../../src/app/views/FoldableDuoDock';
import { Home } from 'lucide-react';
import { initScrollFadeFallback, syncElementScrollFade } from '../../src/lib/scroll-fade-fallback';
import { computeDropdownPosition } from '../../src/components/ui/select-utils';

describe("pwa", () => {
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

  describe('theme favicon', () => {
    interface MockLinkNode {
      tagName: string;
      attrs: Map<string, string>;
      parent: MockHeadNode | null;
      getAttribute(name: string): string | null;
      setAttribute(name: string, value: string): void;
      remove(): void;
    }

    class MockHeadNode {
      children: MockLinkNode[] = [];

      appendChild(node: MockLinkNode): MockLinkNode {
        node.parent = this;
        this.children.push(node);
        return node;
      }

      insertBefore(newNode: MockLinkNode, refNode: MockLinkNode | null): MockLinkNode {
        newNode.parent = this;
        if (!refNode) {
          this.children.push(newNode);
          return newNode;
        }
        const idx = this.children.indexOf(refNode);
        if (idx === -1) {
          this.children.push(newNode);
        } else {
          this.children.splice(idx, 0, newNode);
        }
        return newNode;
      }

      querySelectorAll<T = MockLinkNode>(selector: string): T[] {
        if (selector !== 'link[rel="icon"]') {
          return [];
        }
        return this.children.filter(
          (node) => node.tagName === 'link' && node.getAttribute('rel') === 'icon',
        ) as unknown as T[];
      }
    }

    function createMockLink(rel: string, href: string, type?: string): MockLinkNode {
      const attrs = new Map<string, string>([
        ['rel', rel],
        ['href', href],
      ]);
      if (type) attrs.set('type', type);
      const node: MockLinkNode = {
        tagName: 'link',
        attrs,
        parent: null,
        getAttribute(name: string) {
          return attrs.get(name) ?? null;
        },
        setAttribute(name: string, value: string) {
          attrs.set(name, value);
        },
        remove() {
          if (!node.parent) return;
          const idx = node.parent.children.indexOf(node);
          if (idx !== -1) node.parent.children.splice(idx, 1);
          node.parent = null;
        },
      };
      return node;
    }

    function createMockDocument(initialLinks: MockLinkNode[] = []): {
      doc: Document;
      head: MockHeadNode;
    } {
      const head = new MockHeadNode();
      for (const link of initialLinks) {
        head.appendChild(link);
      }
      const doc = {
        head,
        documentElement: {},
        createElement(tag: string) {
          return createMockLink('', '');
          void tag;
        },
      } as unknown as Document;
      return { doc, head };
    }

    afterEach(() => {
      setCustomAssetOriginOverride(null);
      resetFaviconSyncStateForTests();
    });

    async function enableSkinArtwork(t: import('node:test').TestContext, ...ids: string[]) {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { controller: {} } } });
      t.after(() => {
        if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
        else Reflect.deleteProperty(globalThis, 'navigator');
      });
      const hash = 'a'.repeat(20);
      setCustomAssetOriginOverride('https://assets.example.com');
      await loadAssetManifest({ forceRefresh: true, fetcher: async () => Response.json({
        version: 1,
        packages: Object.fromEntries(ids.map((id) => [`theme:${id}`, {
          fingerprint: hash, files: [{ path: `/divination-themes/${id}/logo.webp`, hash, bytes: 1 }],
        }])),
      }) });
    }
      
    describe('theme-favicon', () => {
      it('生成带渐变色和 XML 转义的印章 SVG Data URL', () => {
        const url = buildSealFaviconDataUrl({
          char: '时月',
          accent: '#1f6f5b',
          accentStrong: '#185c4b',
          contrast: '#ffffff',
        });
        assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
        const decoded = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length));
        assert.ok(decoded.includes('viewBox="0 0 64 64"'));
        assert.ok(decoded.includes('stop-color="#1f6f5b"'));
        assert.ok(decoded.includes('stop-color="#185c4b"'));
        assert.ok(decoded.includes('>时</text>'));
        assert.ok(!decoded.includes('>时月</text>'));

        const escaped = buildSealFaviconDataUrl({
          char: '<&>',
          accent: '#111',
          accentStrong: '#222',
        });
        const decodedEscaped = decodeURIComponent(
          escaped.slice('data:image/svg+xml;charset=utf-8,'.length),
        );
        assert.ok(decodedEscaped.includes('>&lt;</text>'));
      });

      it('按内置色表和计算样式解析主题颜色并保留兜底', () => {
        assert.deepEqual(resolveThemeFaviconColors('jade'), BUILT_IN_FAVICON_PALETTE.jade);
        assert.deepEqual(resolveThemeFaviconColors('unknown-theme'), BUILT_IN_FAVICON_PALETTE.blossom);

        const mockStyle = {
          getPropertyValue(name: string) {
            if (name === '--accent') return ' #d95d48 ';
            if (name === '--accent-strong') return ' #9e2d20 ';
            if (name === '--accent-contrast') return ' #faf6ee ';
            return '';
          },
        };
        assert.deepEqual(resolveThemeFaviconColors('blossom', mockStyle), {
          accent: '#d95d48',
          accentStrong: '#9e2d20',
          contrast: '#faf6ee',
        });
      });

      it('推断图标 MIME 类型并在替换 icon 时保留 apple-touch-icon 与 manifest', () => {
        assert.equal(inferFaviconMimeType('data:image/svg+xml;charset=utf-8,abc'), 'image/svg+xml');
        assert.equal(inferFaviconMimeType('https://assets.example.com/logo.webp?asset=123'), 'image/webp');
        assert.equal(inferFaviconMimeType('/favicon.ico'), 'image/x-icon');
        assert.equal(inferFaviconMimeType('/favicon.png'), 'image/png');

        const iconLink = createMockLink('icon', '/favicon.png', 'image/png');
        const appleLink = createMockLink('apple-touch-icon', '/apple-touch-icon.png');
        const manifestLink = createMockLink('manifest', '/manifest.webmanifest');
        const { doc, head } = createMockDocument([iconLink, appleLink, manifestLink]);

        const changed = applyDocumentFaviconLink('https://assets.example.com/logo.webp', 'image/webp', doc);
        assert.equal(changed, true);
        assert.equal(head.children.length, 3);
        assert.equal(head.children[0].getAttribute('rel'), 'icon');
        assert.equal(head.children[0].getAttribute('type'), 'image/webp');
        assert.equal(head.children[0].getAttribute('href'), 'https://assets.example.com/logo.webp');
        assert.equal(head.children[1], appleLink);
        assert.equal(head.children[2], manifestLink);

        const duplicate = applyDocumentFaviconLink('https://assets.example.com/logo.webp', 'image/webp', doc);
        assert.equal(duplicate, false);
      });

      it('内置纯色主题同步设置印章 SVG 图标', () => {
        const iconLink = createMockLink('icon', '/favicon.png', 'image/png');
        const { doc, head } = createMockDocument([iconLink]);

        syncDocumentFavicon('indigo', { doc, sealChar: '命' });
        const icon = head.children[0];
        assert.equal(icon.getAttribute('type'), 'image/svg+xml');
        const href = icon.getAttribute('href') ?? '';
        assert.ok(href.startsWith('data:image/svg+xml;charset=utf-8,'));
        assert.ok(decodeURIComponent(href).includes('#2b5b84'));
      });

      it('远程皮肤先印章兜底、加载成功后切到 logo.webp 且再次切回命中缓存', async (t) => {
        await enableSkinArtwork(t, 'leopard');
        const iconLink = createMockLink('icon', '/favicon.png', 'image/png');
        const { doc, head } = createMockDocument([iconLink]);

        let resolveLoad!: (ok: boolean) => void;
        let loadCalls = 0;
        syncDocumentFavicon('leopard', {
          doc,
          sealChar: '时',
          preloadImage: () => {
            loadCalls += 1;
            return new Promise<boolean>((resolve) => {
              resolveLoad = resolve;
            });
          },
        });

        assert.equal(loadCalls, 1);
        assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');

        resolveLoad(true);
        await Promise.resolve();
        await Promise.resolve();

        assert.equal(head.children[0].getAttribute('type'), 'image/webp');
        assert.equal(
          head.children[0].getAttribute('href'),
          `/_mingyu/remote-image?src=${encodeURIComponent('https://assets.example.com/divination-themes/leopard/logo.webp?asset=' + 'a'.repeat(20))}`,
        );

        syncDocumentFavicon('jade', { doc, sealChar: '时' });
        assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');

        syncDocumentFavicon('leopard', {
          doc,
          sealChar: '时',
          preloadImage: () => {
            loadCalls += 1;
            return Promise.resolve(true);
          },
        });
        assert.equal(loadCalls, 1);
        assert.equal(head.children[0].getAttribute('type'), 'image/webp');
      });

      it('远程皮肤预加载失败保留印章，且快速切走时旧异步结果不会覆盖新主题', async (t) => {
        await enableSkinArtwork(t, 'broken-skin', 'slow-skin');
        const { doc, head } = createMockDocument([createMockLink('icon', '/favicon.png', 'image/png')]);

        syncDocumentFavicon('broken-skin', {
          doc,
          sealChar: '命',
          preloadImage: () => Promise.resolve(false),
        });
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');

        let resolveSlowSkin!: (ok: boolean) => void;
        syncDocumentFavicon('slow-skin', {
          doc,
          sealChar: '命',
          preloadImage: () =>
            new Promise<boolean>((resolve) => {
              resolveSlowSkin = resolve;
            }),
        });
        syncDocumentFavicon('amber', { doc, sealChar: '命' });
        const amberHref = head.children[0].getAttribute('href');

        resolveSlowSkin(true);
        await Promise.resolve();
        await Promise.resolve();

        assert.equal(head.children[0].getAttribute('type'), 'image/svg+xml');
        assert.equal(head.children[0].getAttribute('href'), amberHref);
      });
    });
  });
});

describe("preload recovery", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  test('vite:preloadError cancels the event only when a refresh is triggered', async (t) => {
    let refreshes = 0;
    const values = new Map<string, string>();
    const window = Object.assign(new EventTarget(), {
      sessionStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) },
      location: { reload: () => { refreshes++; } },
    });
    setGlobal(t, 'window', window);
    setGlobal(t, 'document', { getElementById: () => null, querySelector: () => null });
    const hook = registerHooks({
      load(url, context, next) {
        if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
        return next(url, context);
      },
    });
    t.after(() => hook.deregister());
    await import('../../src/web');
    assert.equal(window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })), false);
    assert.equal(window.dispatchEvent(new Event('vite:preloadError', { cancelable: true })), true);
    assert.equal(refreshes, 1);
  });

  test('动态导入返回 undefined 时不毒化 historyOpsPromise 且恢复后可重新保存', async (t) => {
    const storageMap = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value));
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    };
    setGlobal(t, 'localStorage', mockStorage);
    setGlobal(t, 'window', {
      localStorage: mockStorage,
      dispatchEvent: () => true,
    });

    let resolveUndefinedChunk = true;
    const hook = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier.includes('history-backup-ops') && resolveUndefinedChunk) {
          return {
            url: `mingyu-test://undefined-history-ops-${Date.now()}-${Math.random()}`,
            shortCircuit: true,
          };
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url.startsWith('mingyu-test://undefined-history-ops-')) {
          return {
            format: 'module',
            source: 'export default undefined;',
            shortCircuit: true,
          };
        }
        return nextLoad(url, context);
      },
    });
    t.after(() => hook.deregister());

    const storeMod = (await import(
      `../../src/web/workspace/cases-store?r40_test=${Date.now()}_${Math.random()}`
    )) as typeof import('../../src/web/workspace/cases-store');

    const firstSave = await storeMod.saveDivinationRecord({
      type: 'divination',
      method: 'liuyao',
      question: '模拟被取消的预加载返回 undefined',
      caseId: null,
      inputJson: '{}',
      result: { summary: { title: '测试', lines: [] }, prompt: { text: '测试' }, data: {} },
    });
    assert.equal(firstSave, null);
    assert.equal(await storeMod.loadDivinationRecordResult('missing-id'), undefined);
    assert.deepEqual(await storeMod.deleteDivinationRecord('missing-id'), []);

    resolveUndefinedChunk = false;
    const recoveredSave = await storeMod.saveDivinationRecord({
      type: 'divination',
      method: 'liuyao',
      question: '恢复后保存',
      caseId: null,
      inputJson: '{}',
      result: { summary: { title: '恢复', lines: [] }, prompt: { text: '恢复' }, data: {} },
    });
    assert.ok(recoveredSave && recoveredSave.id);
  });

  test('history-backup-ops 分片加载失败时不阻塞保存边界且不永久毒化后续重试', async (t) => {
    const storageMap = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value));
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    };
    setGlobal(t, 'localStorage', mockStorage);
    setGlobal(t, 'window', {
      localStorage: mockStorage,
      dispatchEvent: () => true,
    });

    let shouldFailHistoryLoad = true;
    const hook = registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier.includes('history-backup-ops') && shouldFailHistoryLoad) {
          return {
            url: `mingyu-test://failed-history-ops-${Date.now()}-${Math.random()}`,
            shortCircuit: true,
          };
        }
        return nextResolve(specifier, context);
      },
      load(url, context, nextLoad) {
        if (url.startsWith('mingyu-test://failed-history-ops-')) {
          throw new Error('Failed to fetch dynamically imported module');
        }
        return nextLoad(url, context);
      },
    });
    t.after(() => hook.deregister());

    const storeMod = (await import(
      `../../src/web/workspace/cases-store?r39_test=${Date.now()}_${Math.random()}`
    )) as typeof import('../../src/web/workspace/cases-store');

    const failedSave = await storeMod.saveDivinationRecord({
      type: 'divination',
      method: 'liuyao',
      question: '测试加载失败降级',
      caseId: null,
      inputJson: '{}',
      result: { summary: { title: '测试', lines: [] }, prompt: { text: '测试' }, data: {} },
    });
    assert.equal(failedSave, null);
    assert.equal(await storeMod.loadDivinationRecordResult('missing-id'), undefined);
    assert.deepEqual(await storeMod.deleteDivinationRecord('missing-id'), []);

    shouldFailHistoryLoad = false;
    const recoveredSave = await storeMod.saveDivinationRecord({
      type: 'divination',
      method: 'liuyao',
      question: '测试恢复保存',
      caseId: null,
      inputJson: '{}',
      result: { summary: { title: '恢复', lines: [] }, prompt: { text: '恢复' }, data: {} },
    });
    assert.ok(recoveredSave && recoveredSave.id);
  });

  test('shouldAllowIdlePrefetch 在省流量和 2G 弱网下禁用自动空闲预热', () => {
    assert.equal(shouldAllowIdlePrefetch(null), true);
    assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: '4g' }), true);
    assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: '3g' }), true);
    assert.equal(shouldAllowIdlePrefetch({ saveData: true, effectiveType: '4g' }), false);
    assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: '2g' }), false);
    assert.equal(shouldAllowIdlePrefetch({ saveData: false, effectiveType: 'slow-2g' }), false);
  });

  test('schedulePostMountIdlePrefetch 返回取消函数并在卸载时取消待执行定时器与空闲回调', () => {
    resetPreloadCacheForTest();
    const clearedTimers: unknown[] = [];
    const clearedIdles: number[] = [];
    const timers: Array<() => void> = [];

    const cancel = schedulePostMountIdlePrefetch(
      {
        setTimeout: ((cb: () => void) => {
          timers.push(cb);
          return 101 as unknown as ReturnType<typeof setTimeout>;
        }) as typeof setTimeout,
        clearTimeout: ((id: ReturnType<typeof setTimeout>) => {
          clearedTimers.push(id);
        }) as typeof clearTimeout,
        requestIdleCallback: () => 201,
        cancelIdleCallback: (id: number) => {
          clearedIdles.push(id);
        },
      },
    );

    assert.equal(timers.length, 1);
    timers[0]();
    cancel();
    assert.deepEqual(clearedTimers, [101]);
    assert.deepEqual(clearedIdles, [201]);
  });

  const srcUrl = new URL('../../src/', import.meta.url);

  function trackModuleLoads(t: TestContext) {
    const loaded = new Set<string>();
    const hook = registerHooks({
      load(url, context, nextLoad) {
        if (url.startsWith(srcUrl.href)) loaded.add(url.slice(srcUrl.href.length));
        // The browser handles the form's CSS imports.
        if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
        return nextLoad(url, context);
      },
    });
    t.after(() => hook.deregister());
    return loaded;
  }

  async function render(element: ReactElement) {
    const { prelude } = await prerender(element);
    return new Response(prelude).text();
  }

  test('card engines re-export their metadata by reference', () => {
    const pairs: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [ziweiCardsMeta, ziweiCardsEngine],
      [yapaiMeta, yapaiEngine],
      [runesMeta, runesEngine],
    ];
    for (const [metadata, engine] of pairs) {
      for (const [name, value] of Object.entries(metadata)) {
        assert.strictEqual(engine[name], value, name);
      }
    }
    assert.equal(ziweiCardsMeta.ZIWEI_CARDS.length, 28);
    assert.equal(yapaiMeta.YAPAI_TILES.length, 32);
    assert.equal(runesMeta.ELDER_FUTHARK_RUNES.length, 24);
    assert.ok(Object.isFrozen(runesMeta.ELDER_FUTHARK_RUNES[0]!.keywords));
  });

  test('card metadata loads without the card engines or natal chart engine', () => {
    const { stdout, status, stderr } = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      `import { registerHooks } from 'node:module';
    const loaded = [];
    registerHooks({ load(url, context, next) { loaded.push(url); return next(url, context); } });
    await Promise.all(['ziwei-cards-meta', 'yapai-meta', 'runes-meta'].map(name => import('./src/systems/' + name + '.ts')));
    console.log(JSON.stringify(loaded));`], { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    const modules = JSON.parse(stdout) as string[];
    assert.deepEqual(modules.filter((url) => url.includes('/src/')).map((url) => url.split('/src/').at(-1)).sort(), [
      'core/json-value.ts', 'systems/runes-meta.ts', 'systems/yapai-meta.ts', 'systems/yapai-settings.ts', 'systems/ziwei-cards-meta.ts',
    ]);
  });

  test('the synchronous glossary resolves Tarot, Yapai, Rune and Ziwei card terms', () => {
    const terms = [
      ['The Fool', '塔罗', '愚者', /大阿卡纳/],
      ['tian-a', '牙牌', '天牌', /朱 6 · 墨 6/],
      ['ᚠ', '卢恩', '费胡', /Fehu/],
      ['ziwei', '紫微', '紫微', /主星.*五行主土/],
    ] as const;
    for (const [query, category, name, detail] of terms) {
      const term = lookupMetaphysicsTerm(query, { category });
      assert.equal(term?.term, name);
      assert.equal(term.category, category);
      assert.match(term.detail, detail);
    }
  });

  test('the divination form loads the live chart and almanac independently', async (t) => {
    const loaded = trackModuleLoads(t);
    const { DivinationFormPanel } = await import('../../src/app/components/divination/DivinationFormPanel');
    const studios = [
      'CardDrawStudio',
      'ManualCastStudio',
      'SsgwRitualStudio',
      'SanshanShengbeiStudio',
      'LiveChartWorkbench',
      'AlmanacForm',
    ];
    const loadedStudios = () => studios.filter((name) => loaded.has(`app/components/divination/${name}.tsx`));
    assert.deepEqual(loadedStudios(), []);

    const live = await render(createElement(DivinationFormPanel, {
      method: 'horary',
      initialPayload: { question: '近期事业如何？' },
    }));
    assert.match(live, /近期事业如何？/);
    assert.deepEqual(loadedStudios(), ['LiveChartWorkbench']);

    const almanac = await render(createElement(DivinationFormPanel, {
      method: 'almanac',
      showSubmitButton: true,
      onSubmit() {},
    }));
    assert.match(almanac, /开始择日/);
    assert.deepEqual(loadedStudios(), ['LiveChartWorkbench', 'AlmanacForm']);
  });
});

describe("offline startup and reading history", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function installStorage(t: TestContext) {
    const values = new Map<string, string>();
    const storage: Storage = {
      get length() { return values.size; },
      key: (i) => [...values.keys()][i] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
      removeItem: (key) => { values.delete(key); },
      clear: () => values.clear(),
    };
    setGlobal(t, 'localStorage', storage);
    return storage;
  }

  function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
    const name = `r4-ui:${t.name}`;
    setGlobal(t, name, modules);
    const hook = registerHooks({
      resolve(specifier, context, next) {
        const parent = context.parentURL?.split('/').at(-1) ?? '';
        const replacement = modules[parent]?.[specifier];
        if (!replacement) return next(specifier, context);
        const source = Object.keys(replacement).map((key) =>
          `export const ${key} = globalThis[${JSON.stringify(name)}][${JSON.stringify(parent)}][${JSON.stringify(specifier)}].${key};`,
        ).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      },
    });
    t.after(() => hook.deregister());
  }

  function hookHarness(t: TestContext) {
    const slots: unknown[] = [];
    const effects: Array<() => void> = [];
    const cleanups = new Map<number, () => void>();
    let cursor = 0;
    const equal = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) =>
      previous && next && previous.length === next.length && next.every((item, index) => Object.is(item, previous[index]));
    const useMemo = <T>(factory: () => T, deps: readonly unknown[]) => {
      const slot = cursor++;
      const entry = slots[slot] as { value: T; deps: readonly unknown[] } | undefined;
      if (entry && equal(entry.deps, deps)) return entry.value;
      const value = factory();
      slots[slot] = { value, deps };
      return value;
    };
    const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
      const slot = cursor++;
      if (equal(slots[slot] as readonly unknown[] | undefined, deps)) return;
      slots[slot] = deps;
      effects.push(() => {
        cleanups.get(slot)?.();
        const cleanup = run();
        if (cleanup) cleanups.set(slot, cleanup);
        else cleanups.delete(slot);
      });
    };
    const dispose = () => {
      for (const cleanup of cleanups.values()) cleanup();
      cleanups.clear();
      slots.length = 0;
    };
    t.after(dispose);
    return {
      hooks: {
        useMemo, useEffect, useLayoutEffect: useEffect,
        useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps),
        useRef: <T>(current: T) => useMemo(() => ({ current }), []),
        useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
        useId: () => 'test-model',
        useState<T>(initial: T | (() => T)) {
          const slot = cursor++;
          if (!Object.hasOwn(slots, slot)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
          return [slots[slot] as T, (value: T | ((previous: T) => T)) => {
            slots[slot] = typeof value === 'function' ? (value as (previous: T) => T)(slots[slot] as T) : value;
          }];
        },
      },
      render<T>(component: () => T) {
        cursor = 0;
        const tree = component();
        for (const run of effects.splice(0)) run();
        return tree;
      },
      dispose,
    };
  }

  type Props = Record<string, unknown>;
  function findProps(tree: unknown, match: (props: Props, type?: unknown) => boolean): Props | undefined {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const found = findProps(child, match);
        if (found) return found;
      }
    } else if (tree && typeof tree === 'object' && 'props' in tree) {
      const { props, type } = tree as { props: Props; type: unknown };
      return match(props, type) ? props : findProps(props.children, match);
    }
  }

  function click(tree: unknown, label: string) {
    const button = findProps(tree, (props) =>
      typeof props.onClick === 'function' &&
      (props.children === label || Boolean(findProps(props.children, (child) => child.children === label))));
    assert.ok(button, `missing button ${label}`);
    (button.onClick as () => void)();
  }

  const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

  function installHistoryDb(t: TestContext) {
    type Row = { id: string };
    const metadata = new Map<string, Row>();
    const originals = new Map<string, Row>();
    const request = <T>(result: T) => {
      const pending = { result, onsuccess() {} };
      queueMicrotask(() => pending.onsuccess());
      return pending;
    };
    const db = {
      failWrites: false,
      transaction(_stores: string | string[], mode: string) {
        const staged = new Map([
          [HISTORY_META_STORE, new Map(metadata)], [HISTORY_RESULT_STORE, new Map(originals)],
        ]);
        let aborted = false;
        const transaction = {
          oncomplete() {},
          onabort() {},
          abort() { aborted = true; transaction.onabort(); },
          objectStore(name: string) {
            const rows = staged.get(name);
            assert.ok(rows);
            return {
              getAll: () => request([...rows.values()]),
              get: (id: string) => request(rows.get(id)),
              put: (row: Row) => rows.set(row.id, structuredClone(row)),
              delete: (id: string) => rows.delete(id),
            };
          },
        };
        setImmediate(() => {
          if (aborted) return;
          if (mode === 'readwrite') {
            if (db.failWrites) {
              transaction.abort();
              return;
            }
            for (const [target, name] of [[metadata, HISTORY_META_STORE], [originals, HISTORY_RESULT_STORE]] as const) {
              target.clear();
              for (const [id, row] of staged.get(name)!) target.set(id, row);
            }
          }
          transaction.oncomplete();
        });
        return transaction;
      },
    };
    setGlobal(t, 'indexedDB', { open: () => request(db) });
    return db;
  }

  test('later workspace saves deduplicate ordinary records and preserve Home draws in all storage paths', async (t) => {
    installStorage(t);
    const result = { data: { cards: ['世界'] } };
    mockImports(t, {
      'workspace-home-actions.ts': { '../workers/calc-runner': { runCalculateInBackground: async () => result } },
    });
    const { quickExecuteHomeTileAction } = await import('../../src/app/workspace-home-actions');

    for (const path of ['localStorage', 'IndexedDB']) {
      await t.test(path, async (storageTest) => {
        const storage = installStorage(storageTest);
        const db = path === 'localStorage' ? undefined : installHistoryDb(storageTest);
        if (!db) setGlobal(storageTest, 'indexedDB', undefined);
        const draws: string[] = [];
        const deps: Parameters<typeof quickExecuteHomeTileAction>[0] = {
          isCurrent: () => true, personalCases: [],
          homeInstantTimeStandard: 'beijing', homeInstantPlace: { displayName: '', longitude: 0, latitude: 0 },
          openHomeTileWorkbench: () => assert.fail('expected a quick draw'),
          setPreferredPersonalChartTab() {}, setCurrentDivinationMethod() {},
          navigateToRoute(_route, options) {
            const id = options?.resultRef?.recordId;
            assert.ok(id);
            draws.push(id);
          },
          async openResult() {},
        };
        await quickExecuteHomeTileAction(deps, 'tarot', '工作如何');
        await quickExecuteHomeTileAction(deps, 'tarot', '工作如何');
        const backup = await exportAllDivinationRecordsForBackup(storage);
        const cast = backup.find(({ id }) => id === draws[0]);
        assert.ok(cast);
        assert.equal(backup.length, 2);
        assert.ok(backup.every((row) => Reflect.get(row, 'independentDraw') === true));

        const entry = { method: cast.method, question: cast.question, inputJson: cast.inputJson, result };
        assert.ok(await saveDivinationRecord({ ...entry, id: draws[0] }));
        assert.ok(await saveDivinationRecord({ ...entry, id: 'ordinary-first' }));
        assert.ok(await saveDivinationRecord({ ...entry, id: 'ordinary-second' }));
        assert.equal(await loadDivinationRecordResult('ordinary-first'), undefined);
        for (const id of [...draws, 'ordinary-second']) {
          assert.deepEqual(await loadDivinationRecordResult(id), result);
        }
        const saved = await exportAllDivinationRecordsForBackup(storage);
        assert.deepEqual(saved.map(({ id }) => id).sort(), [...draws, 'ordinary-second'].sort());
        assert.deepEqual(saved.filter((row) => Reflect.get(row, 'independentDraw') === true).map(({ id }) => id).sort(), draws.sort());
        if (db) {
          db.failWrites = true;
          assert.equal(await saveDivinationRecord({ ...entry, id: 'failed-db-write' }), null);
          assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
        }
      });
    }
  });

  test('Zhouyi result opening matches schema validation and keeps accepted alias spelling', async (t) => {
    const execution = hookHarness(t);
    mockImports(t, { 'useWorkspaceExecution.ts?zhouyi-history': { react: execution.hooks } });
    const { useWorkspaceExecution } = await import(new URL('../../src/app/hooks/useWorkspaceExecution.ts?zhouyi-history', import.meta.url).href);
    let opened: unknown;
    const handler = execution.render(() => useWorkspaceExecution(
      {} as never, {} as never, { navigateToRoute() {}, routeStateRef: { current: {} } } as never,
      {} as never, { openResult: (options: { initialPayload: unknown }) => { opened = options.initialPayload; } } as never,
      {} as never, {} as never,
    )).handleOpenZhouyiResult;

    const aliases = [
      ...'乾☰天兑☱泽离☲火震☳雷巽☴风坎☵水艮☶山坤☷地離兌風澤',
    ];
    const inputs = [
      ...aliases.flatMap((alias) => [alias, `　${alias}卦 `]),
      '乾 卦', '乾卦卦', '乾坤', '☷☰', 'constructor', '艮　卦', '卦', '', '离离离离离离离离离', null, 1, undefined,
    ].map((trigram) => ({ query: { kind: 'wings', trigram, wing: ' 说卦 ' }, outputLanguage: ' zh-TW ' }));
    const payloads = [
      ...inputs,
      { query: { kind: 'hexagram', name: ' 乾 ', line: 6 }, currentTime: '2024-02-29T12:34+08:00' },
      { query: { kind: 'hexagram', name: '乾', id: 1 } },
      { query: { kind: 'hexagram', id: 65 } },
      { query: { kind: 'search', text: '　元亨　', offset: 64, limit: 20 } },
      { query: { kind: 'search', text: '元亨', offset: 65 } },
      { query: { kind: 'search', text: '元亨' }, currentTime: '2023-02-29T00:00Z' },
      { query: { kind: 'search', text: '元亨', extra: true } },
    ];
    for (const input of payloads) {
      opened = undefined;
      handler(input, { data: {} });
      const expected = zhouyiInput.safeParse(input);
      assert.deepEqual(opened, expected.success ? expected.data : undefined, JSON.stringify(input));
    }
  });

  test('unmount abort persists buffered Fortune text before the first render frame', async (t) => {
    const harness = hookHarness(t);
    const storage = installStorage(t);
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage }));
    const cancelledFrames: number[] = [];
    setGlobal(t, 'requestAnimationFrame', () => 1);
    setGlobal(t, 'cancelAnimationFrame', (id: number) => cancelledFrames.push(id));
    const { buildFortuneCacheKey, hashFortuneInput, loadFortuneDataOnly } = await import('../../src/app/hooks/fortune-cache');
    const { readSavedFortuneReports } = await import('../../src/web/workspace/fortune-storage');
    const fixture = {
      ...await loadFortuneDataOnly({ scope: 'daily', year: 2030, month: 1, day: 1, selectedCase: null }),
      promptText: '【问题】\n今日如何？',
    };
    let streamSignal: AbortSignal | undefined;
    mockImports(t, {
      'FortunePage.tsx': { react: harness.hooks },
      'useFortuneAiReport.ts': {
        react: harness.hooks,
        '../../ai': {
          streamChat(_config: unknown, _messages: unknown, onChunk: (text: string) => void, signal: AbortSignal) {
            streamSignal = signal;
            onChunk('第一段');
            onChunk('和第二段');
            return new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
              onChunk('迟到文本');
              reject(signal.reason);
            }, { once: true }));
          },
        },
        '../../web/web-ai': {
          isWebAiConfigured: () => true, isWebAiEnabled: () => true, readWebAiConfig: () => ({}),
          subscribeWebAiConfig: () => () => {}, requireCurrentWebAiModeForConfig: () => {}, WebAiModeChangedError: class extends Error {},
        },
        '../hooks/fortune-cache': {
          buildFortuneCacheKey, hashFortuneInput, getCachedFortuneResult: () => fixture,
          ensureFortunePrompt: async () => fixture, resolveLuckySwatchHex: () => '#ffffff',
        },
      },
      'useFortuneCalculation.ts': { react: harness.hooks,
        '../hooks/fortune-cache': {
          buildFortuneCacheKey, hashFortuneInput, getCachedFortuneResult: () => fixture,
          ensureFortunePrompt: async () => fixture, resolveLuckySwatchHex: () => '#ffffff',
        },
      },
    });
    const { FortunePage } = await import('../../src/app/components/FortunePage');
    const render = () => {
      const section = findProps(harness.render(() => FortunePage({ cases: [], onBackHome() {} })),
        (props) => typeof props.onGenerateReport === 'function');
      assert.ok(section);
      return section;
    };

    (render().onGenerateReport as () => void)();
    assert.equal(streamSignal?.aborted, false);
    harness.dispose();
    assert.equal(streamSignal?.aborted, true);
    assert.deepEqual(cancelledFrames, [1]);
    const reports = Object.values(readSavedFortuneReports());
    assert.equal(reports.length, 1);
    assert.equal(reports[0]?.messages.at(-1)?.content, '第一段和第二段');
    await nextTurn();
    render();
    const restored = render();
    assert.deepEqual(restored.aiMessages, reports[0]?.messages);
    assert.match(String(restored.aiStatus), /已恢复上次部分报告/);
  });

  test('the first floor-plan export retains its image through unmount and releases it after download', async (t) => {
    const harness = hookHarness(t);
    const store = await import('../../src/app/components/fengshui/fengshui-store');
    const { computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
    const file = new Blob(['floor plan'], { type: 'image/png' });
    const exported = Promise.withResolvers<void>();
    let sourceUrl = '';
    let sourceDraws = 0;
    class ImageStub {
      naturalWidth = 640;
      naturalHeight = 480;
      onload?: () => void;
      onerror?: () => void;
      source?: string;

      set src(url: string) {
        const blob = resolveObjectURL(url);
        if (!blob) {
          this.onerror?.();
          return;
        }
        if (blob.type === 'image/png') sourceUrl = url;
        this.source = url;
        this.onload?.();
      }
    }
    setGlobal(t, 'Image', ImageStub);
    setGlobal(t, 'XMLSerializer', class { serializeToString() { return '<svg/>'; } });
    setGlobal(t, 'window', { setTimeout: (fn: () => void) => fn() });
    setGlobal(t, 'document', {
      body: { appendChild() {} },
      createElement(tag: string) {
        if (tag === 'a') return { click: () => exported.resolve(), remove() {} };
        assert.equal(tag, 'canvas');
        return {
          getContext: () => ({
            drawImage(image: ImageStub) { if (image.source === sourceUrl) sourceDraws++; },
            save() {}, translate() {}, rotate() {}, restore() {},
          }),
          toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])),
        };
      },
    });
    mockImports(t, {
      'FloorPlanOverlayTab.tsx': {
        react: harness.hooks,
        './fengshui-store': { ...store, loadFloorPlanImageBlob: async () => file },
      },
    });
    const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab');
    const profile = store.createDefaultHouseProfile();
    Object.assign(profile.floorPlan, {
      imageWidth: 640, imageHeight: 480, topDirection: 'north',
      showCompass: true, showNineGrid: false, showMarkers: false,
      showBazhaiLayer: false, showXuankongLayer: false,
    });
    const snapshot = computeWorkbenchSnapshot(profile);
    const render = () => harness.render(() => FloorPlanOverlayTab({
      profile, snapshot, isDefaultProfile: false, onUpdateProfile() {},
    }));
    render();
    await nextTurn();
    const view = render();
    const overlay = findProps(view, (props) => props.layers === profile.floorPlan);
    assert.ok(overlay);
    const svg = { cloneNode: () => svg, removeAttribute() {}, setAttribute() {} };
    (overlay.ref as { current: unknown }).current = svg;

    assert.ok(resolveObjectURL(sourceUrl));
    click(view, '导出标注图');
    harness.dispose();
    assert.ok(resolveObjectURL(sourceUrl), 'closing during import must keep the source URL alive');
    await exported.promise;
    await nextTurn();
    assert.equal(sourceDraws, 1);
    assert.equal(resolveObjectURL(sourceUrl), undefined);
  });

  test('selecting an accent in settings persists immediately and survives unmount', async (t) => {
    const settings = hookHarness(t);
    const general = hookHarness(t);
    const attributes = new Map<string, string>();
    const storage = installStorage(t);
    setGlobal(t, 'document', {
      documentElement: {
        getAttribute: (key: string) => attributes.get(key) ?? null,
        setAttribute: (key: string, value: string) => attributes.set(key, value),
        removeAttribute: (key: string) => attributes.delete(key),
      },
    });
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, requestAnimationFrame: () => 1 }));
    setGlobal(t, 'navigator', { onLine: false });
    const {
      DEFAULT_WORKSPACE_PREFERENCES,
      applyWorkspaceTheme,
      readWorkspacePreferences,
      saveWorkspacePreferences,
    } = await import('../../src/app/workspace-catalog');
    mockImports(t, {
      'SettingsModal.tsx': {
        react: settings.hooks,
        './settings/SettingsAiTab': { SettingsAiTab() {} },
      },
      'SettingsGeneralTab.tsx': { react: general.hooks },
    });
    const { SettingsModal } = await import('../../src/app/components/SettingsModal');
    const { SettingsGeneralTab } = await import('../../src/app/components/settings/SettingsGeneralTab');
    saveWorkspacePreferences({ ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' });
    applyWorkspaceTheme('jade');
    const savedThemes: string[] = [];
    const modal = settings.render(() => SettingsModal({
      open: true,
      preferences: { ...DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' },
      birthPlaceModal: {} as never,
      onOpenChange() { assert.fail('selecting a theme should not close settings'); },
      onSaveAll(nextPrefs) {
        assert.equal(readWorkspacePreferences().theme, nextPrefs.theme);
        saveWorkspacePreferences(nextPrefs);
        savedThemes.push(nextPrefs.theme);
      },
      onOpenAiConnect() {},
    }));
    const props = findProps(modal, (_props, component) => component === SettingsGeneralTab);
    assert.ok(props);
    const tab = general.render(() => SettingsGeneralTab(props as unknown as Parameters<typeof SettingsGeneralTab>[0]));
    const choice = findProps(tab, (props) => props.role === 'radio' && props['aria-checked'] === false);
    assert.ok(choice);
    (choice.onClick as () => void)();
    assert.equal(savedThemes.length, 1);
    assert.notEqual(savedThemes[0], 'jade');
    assert.equal(readWorkspacePreferences().theme, savedThemes[0]);
    assert.notEqual(attributes.get('data-accent-theme'), 'jade');
    settings.dispose();
    assert.equal(readWorkspacePreferences().theme, savedThemes[0]);
    assert.notEqual(attributes.get('data-accent-theme'), 'jade');
  });
});

describe("mobile viewport keyboard", () => {
  describe('computeMobileKeyboardMetrics', () => {
    it('空闲收起状态不触发键盘抬升，并忽略 <= 40px 浏览器工具栏波动', () => {
      const idle = computeMobileKeyboardMetrics({
        layoutHeight: 844,
        visualHeight: 814,
        visualOffsetTop: 0,
        baselineHeight: 844,
        isInputFocused: false,
      });
      assert.equal(idle.visualBottomY, 814);
      assert.equal(idle.visualBottomInset, 0);
      assert.equal(idle.keyboardOpen, false);
      assert.equal(idle.visibleHeight, 814);
    });

    it('iOS Safari 键盘弹出且无视觉滚动（offsetTop = 0）时计算精确 visualBottomY', () => {
      const ios = computeMobileKeyboardMetrics({
        layoutHeight: 844,
        visualHeight: 508,
        visualOffsetTop: 0,
        baselineHeight: 844,
        isInputFocused: true,
      });
      assert.equal(ios.visualBottomY, 508);
      assert.equal(ios.visualBottomInset, 336);
      assert.equal(ios.keyboardOpen, true);
      assert.equal(ios.visibleHeight, 508);
    });

    it('iOS Safari 键盘弹出且伴随视口向上推滚（offsetTop > 0）时同步计入 offsetTop', () => {
      const iosScrolled = computeMobileKeyboardMetrics({
        layoutHeight: 844,
        visualHeight: 508,
        visualOffsetTop: 64,
        baselineHeight: 844,
        isInputFocused: true,
      });
      assert.equal(iosScrolled.visualBottomY, 572);
      assert.equal(iosScrolled.visualBottomInset, 272);
      assert.equal(iosScrolled.keyboardOpen, true);
      assert.equal(iosScrolled.visibleHeight, 508);
    });

    it('Android interactive-widget=resizes-content 压缩布局高度时 visualBottomY 紧贴可视底沿', () => {
      const android = computeMobileKeyboardMetrics({
        layoutHeight: 500,
        visualHeight: 500,
        visualOffsetTop: 0,
        baselineHeight: 844,
        isInputFocused: true,
      });
      assert.equal(android.visualBottomY, 500);
      assert.equal(android.visualBottomInset, 0);
      assert.equal(android.keyboardOpen, true);
      assert.equal(android.visibleHeight, 500);
    });
  });

  const noop = () => {};

  function createNavigationProps(activeRoute: 'home' | 'result' | 'chat' | 'divination-input') {
    return {
      route: {
        activeRoute,
        activeDomain: (activeRoute === 'chat' ? 'chat' : 'home') as 'home' | 'chat',
        preferredPersonalChartTab: 'bazi' as const,
        currentDivinationMethod: 'liuyao' as const,
      },
      dialogs: {
        setCaseEditorState: noop,
        pwa: { canNativeInstall: false, isStandalone: false, updateAvailable: false },
        handleInstallPwa: async () => false,
        openSettings: noop,
      },
      selection: {
        sortedCases: [],
        activeStoreCaseId: null,
        handleGlobalSelectCase: noop,
      },
      navigation: {
        navigateToRoute: noop,
      },
      browser: {
        showMobileBottomBar: activeRoute === 'home',
        domainTabs: [
          { id: 'home' as const, label: '首页', onClick: noop },
          { id: 'fortune' as const, label: '运势', onClick: noop },
          { id: 'personal-chart' as const, label: '命盘排盘', onClick: noop },
          { id: 'divination' as const, label: '占卜起卦', onClick: noop },
          { id: 'tools' as const, label: '工具箱', onClick: noop },
          { id: 'me' as const, label: '我的', onClick: noop },
        ],
        showMobileBack: activeRoute !== 'home',
        handleMobileBack: noop,
        resolveMobileTitle: () => '命语',
      },
      renderBrandSeal: () => createElement('span', null, '命'),
      children: createElement('main', null, 'content'),
    };
  }

  test('折叠屏移除左侧导航轨并启用 iPhone Duo 风格右下角悬浮导航', () => {
    const homeHtml = renderToStaticMarkup(createElement(WorkspaceNavigation, createNavigationProps('home')));
    assert.equal(homeHtml.includes('workspace-foldable-rail'), false);
    assert.equal(homeHtml.includes('data-testid="foldable-duo-dock"'), false);
    const renderDock = (activeRoute: string) => renderToStaticMarkup(createElement(FoldableDuoDock, {
      activeRoute, activeDomain: 'home',
      tabs: [{ id: 'home', label: '首页', compactLabel: '首页', Icon: Home, active: true, warm: noop, onClick: noop }],
      cases: [], activeCaseId: null, onSelectCase: noop, onOpenCaseManager: noop, onNewCase: noop,
      onGoHome: noop, onOpenHistory: noop, onOpenSettings: noop, canInstallPwa: false,
      onInstallPwa: noop, renderBrandSeal: () => createElement('span', null, '命'),
    }));
    const dockHtml = renderDock('home');
    assert.ok(dockHtml.includes('data-testid="foldable-duo-dock"'));
    assert.ok(dockHtml.includes('aria-label="折叠屏主导航"'));
    assert.ok(dockHtml.includes('aria-label="档案与快捷功能"'));
    assert.ok(dockHtml.includes('ws-duo-glass'));

    // 全高结果/占卜/独立对话工作台默认收缩为液态玻璃浮球，避免遮挡右下角分栏
    for (const immersiveRoute of ['result', 'divination-input', 'chat'] as const) {
      const html = renderDock(immersiveRoute);
      assert.ok(html.includes('data-testid="foldable-duo-dock"'));
      assert.ok(html.includes('aria-label="展开折叠屏导航"'));
      assert.equal(html.includes('aria-label="折叠屏主导航"'), false);
    }
  });

  function createMockElement(opts: {
    classes: string[];
    scrollTop?: number;
    scrollHeight?: number;
    clientHeight?: number;
    scrollLeft?: number;
    scrollWidth?: number;
    clientWidth?: number;
  }) {
    const classSet = new Set(opts.classes);
    const el = {
      scrollTop: opts.scrollTop ?? 0,
      scrollHeight: opts.scrollHeight ?? 100,
      clientHeight: opts.clientHeight ?? 100,
      scrollLeft: opts.scrollLeft ?? 0,
      scrollWidth: opts.scrollWidth ?? 100,
      clientWidth: opts.clientWidth ?? 100,
      classList: {
        contains: (cls: string) => classSet.has(cls),
        add: (cls: string) => { classSet.add(cls); },
        remove: (...classes: string[]) => { classes.forEach((cls) => classSet.delete(cls)); },
        toggle: (cls: string, force?: boolean) => {
          if (force === undefined) {
            if (classSet.has(cls)) classSet.delete(cls);
            else classSet.add(cls);
            return classSet.has(cls);
          }
          if (force) classSet.add(cls);
          else classSet.delete(cls);
          return force;
        },
      },
      matches: (selector: string) => selector.split(',').some((s) => classSet.has(s.trim().replace(/^\./, ''))),
    };
    return el as unknown as HTMLElement & {
      scrollTop: number;
      scrollHeight: number;
      clientHeight: number;
      scrollLeft: number;
      scrollWidth: number;
      clientWidth: number;
      classList: { contains: (cls: string) => boolean };
    };
  }

  test('支持原生 animation-timeline: scroll() 时跳过 JS 监听注册', () => {
    let listenerCount = 0;
    const mockWin = {
      CSS: { supports: (prop: string, val: string) => prop === 'animation-timeline' && val === 'scroll()' },
      addEventListener: () => { listenerCount++; },
      removeEventListener: () => {},
    } as unknown as Window;
    const mockDoc = {
      addEventListener: () => { listenerCount++; },
      removeEventListener: () => {},
      querySelectorAll: () => [],
    } as unknown as Document;

    const dispose = initScrollFadeFallback(mockWin, mockDoc);
    assert.equal(listenerCount, 0);
    dispose();
  });

  test('纵向与横向滚动容器在不同滚动位置下正确切换 is-fade-start 与 is-fade-end', () => {
    // 1. 未溢出：两端都不渐隐
    const yNoOverflow = createMockElement({ classes: ['ws-scroll-fade-y'], scrollHeight: 200, clientHeight: 200 });
    syncElementScrollFade(yNoOverflow);
    assert.equal(yNoOverflow.classList.contains('is-fade-start'), false);
    assert.equal(yNoOverflow.classList.contains('is-fade-end'), false);

    // 2. 纵向顶部：仅底部渐隐
    const yScrolled = createMockElement({ classes: ['ws-scroll-fade-y'], scrollTop: 0, scrollHeight: 500, clientHeight: 200 });
    syncElementScrollFade(yScrolled);
    assert.equal(yScrolled.classList.contains('is-fade-start'), false);
    assert.equal(yScrolled.classList.contains('is-fade-end'), true);

    // 3. 纵向中间：上下双向渐隐
    yScrolled.scrollTop = 120;
    syncElementScrollFade(yScrolled);
    assert.equal(yScrolled.classList.contains('is-fade-start'), true);
    assert.equal(yScrolled.classList.contains('is-fade-end'), true);

    // 4. 纵向底端：仅顶部渐隐
    yScrolled.scrollTop = 300;
    syncElementScrollFade(yScrolled);
    assert.equal(yScrolled.classList.contains('is-fade-start'), true);
    assert.equal(yScrolled.classList.contains('is-fade-end'), false);

    // 5. 横向中间与最右端
    const xScrolled = createMockElement({ classes: ['ws-scroll-fade-x'], scrollLeft: 40, scrollWidth: 400, clientWidth: 160 });
    syncElementScrollFade(xScrolled);
    assert.equal(xScrolled.classList.contains('is-fade-start'), true);
    assert.equal(xScrolled.classList.contains('is-fade-end'), true);

    xScrolled.scrollLeft = 240;
    syncElementScrollFade(xScrolled);
    assert.equal(xScrolled.classList.contains('is-fade-start'), true);
    assert.equal(xScrolled.classList.contains('is-fade-end'), false);
  });

  test('不支持 scroll() 时间轴时 initScrollFadeFallback 会同步初始状态并监听滚动与释放', () => {
    const OriginalElement = globalThis.Element;
    class MockElement {}
    Object.defineProperty(globalThis, 'Element', { value: MockElement, configurable: true, writable: true });
    try {
      const el = createMockElement({ classes: ['ws-scroll-fade-y'], scrollTop: 0, scrollHeight: 400, clientHeight: 160 });
      Object.setPrototypeOf(el, MockElement.prototype);
      const listeners = new Map<string, Set<(e: Event) => void>>();
      const mockWin = {
        CSS: { supports: () => false },
        requestAnimationFrame: (cb: FrameRequestCallback) => { cb(0); return 1; },
        cancelAnimationFrame: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as Window;
      const mockDoc = {
        body: null,
        querySelectorAll: () => [el],
        addEventListener: (type: string, fn: (e: Event) => void) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(fn);
        },
        removeEventListener: (type: string, fn: (e: Event) => void) => {
          listeners.get(type)?.delete(fn);
        },
      } as unknown as Document;

      const dispose = initScrollFadeFallback(mockWin, mockDoc);
      assert.equal(el.classList.contains('is-fade-start'), false);
      assert.equal(el.classList.contains('is-fade-end'), true);

      el.scrollTop = 100;
      for (const fn of listeners.get('scroll') ?? []) {
        fn({ target: el } as unknown as Event);
      }
      assert.equal(el.classList.contains('is-fade-start'), true);
      assert.equal(el.classList.contains('is-fade-end'), true);

      dispose();
      assert.equal(listeners.get('scroll')?.size ?? 0, 0);
    } finally {
      if (OriginalElement) {
        Object.defineProperty(globalThis, 'Element', { value: OriginalElement, configurable: true, writable: true });
      } else {
        Reflect.deleteProperty(globalThis, 'Element');
      }
    }
  });

  test('computeDropdownPosition 默认向下展开并保持安全宽度与左右留边', () => {
    const pos = computeDropdownPosition(
      { top: 100, bottom: 140, left: 20, width: 180 },
      { width: 1280, height: 800 },
      240,
    );
    assert.equal(pos.placement, 'bottom');
    assert.equal(pos.top, 146);
    assert.equal(pos.left, 20);
    assert.equal(pos.minWidth, 180);
    assert.ok(pos.maxHeight <= 320 && pos.maxHeight >= 120);
  });

  test('computeDropdownPosition 底部空间不足且上方充足时自动向上翻转', () => {
    const pos = computeDropdownPosition(
      { top: 710, bottom: 750, left: 40, width: 200 },
      { width: 1280, height: 800 },
      260,
    );
    assert.equal(pos.placement, 'top');
    assert.equal(pos.bottom, 800 - 710 + 6);
    assert.equal(pos.top, undefined);
  });

  test('computeDropdownPosition 窄屏靠近右侧时向左夹紧不超出视口', () => {
    const pos = computeDropdownPosition(
      { top: 120, bottom: 160, left: 300, width: 140 },
      { width: 390, height: 844 },
      220,
    );
    assert.equal(pos.placement, 'bottom');
    assert.ok(pos.left + pos.minWidth <= 390 - 8);
    assert.ok(pos.left >= 8);
  });
});
