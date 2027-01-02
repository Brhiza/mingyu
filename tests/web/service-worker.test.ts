import { hookHarness, mockImports } from './react-harness';
import { installHistoryDb } from '../fixtures/history-db';
import { setGlobal, createMemoryStorage, installStorage } from '../fixtures/browser';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, describe, type TestContext } from 'node:test';
import vm, { runInNewContext } from 'node:vm';
import { registerHooks } from 'node:module';
import {
  downloadOfflinePack,
  inspectOfflinePackStatus,
  type PwaOfflineManifest,
  fetchOfflineManifest,
  applyPwaUpdate,
  initPwaLifecycle,
} from '../../src/lib/pwa';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { createHash, webcrypto } from 'node:crypto';
import { restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { browserAsteroidData } from '../../src/data/loaders/asteroid-data';
import { browserCharacterIndex, browserCharacterShard } from '../../src/data/loaders/character-data';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { renderMarkdownContent } from '../../src/web/markdown-renderer';
import { browserQizhengPeriodDataset } from '../../src/data/loaders/qizheng-period-data';
import {
  ASSET_CACHE_NAME,
  clearAllCachedPackages,
  deleteCachedPackage,
  ensureAssetPackage,
  loadAssetManifest,
  validateRemoteAssetManifest,
  warmAssetPackageInBackground,
  getRemoteSkins,
  getSkinLogoUrl,
  setCustomAssetOriginOverride,
} from '../../src/web/remote-assets';
import {
  getPersonalCaseById,
  loadTemporaryCase,
  savePersonalCase,
  saveTemporaryCase,
  setActiveCaseId,
  createDefaultPersonalCase,
  decodeHistoryInput,
  loadCompatibilityRecords,
  loadDivinationRecordResult,
  upsertCompatibilityRecord,
  CASES_STORE_EVENT,
  HISTORY_RECORDS_EVENT,
  ensureDivinationHistoryReady,
  loadDivinationRecords,
  MAX_DIVINATION_RECORDS,
  saveDivinationRecord,
} from '../../src/web/workspace/cases-store';
import { computeTimeReverseCandidates, createEmptyTimeReverseDraft } from '../../src/web/workspace/time-reverse';
import { createDefaultHouseProfile, loadHouseProfilesStore, parseHouseYear, saveHouseProfilesStore } from '../../src/app/components/fengshui/fengshui-store';
import { canIdlePreloadCalculator } from '../../src/app/preload-scheduler';
import { applyLocalAgentRecommendationAction, openVisualResultFromAgentAction } from '../../src/app/workspace-agent-actions';
import { OFFLINE_CARD_BACKS, isOfflineManifestItem } from '../../src/lib/offline-manifest-rules';
import { solarIllumination } from '../../src/systems/astronomy/solar-illumination';
import { solarNoons } from '../../src/systems/astronomy/solar-noon';
import { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import {
  type AgentToolTrace,
  AGENT_SESSIONS_STORAGE_KEY,
  commitAgentSessions,
  createEmptyAgentSession,
  loadAgentSessions,
  onAgentSessionsChange,
} from '../../src/web/web-agent-storage';
import { getEventListeners } from 'node:events';
import { isValidElement, type ReactNode, createElement } from 'react';
import { exportFloorPlanCanvas } from '../../src/app/components/fengshui/exportFloorPlanCanvas';
import { EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY } from '../../src/web/external-ai-share';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { getHistoryResultFromDb } from '../../src/web/workspace/history-tx';
import { GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY, DEFAULT_GLOBAL_RULES, loadGlobalRules } from '../../src/web/web-settings';
import { renderToStaticMarkup } from 'react-dom/server';
import { currentLiveDivinationSnapshot } from '../../src/app/components/divination/useAutoDivinationHistory';
import { CardBackTile, waitForCardBatch } from '../../src/app/components/divination/CardDrawStudio';
import { buildDivinationPayload, validateDivinationFormInput, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import { getZiweiCardsSpreadList, YAPAI_SPREAD_LIST } from '../../src/app/components/divination/divination-shared';
import {
  CUSTOM_SHORTCUT_CATALOG,
  DIVINATION_CARDS_SUB_ITEMS,
  DIVINATION_FLAT_ITEMS,
  HOME_INSTANT_CAST_CATALOG,
  resolveDivinationTopTab,
} from '../../src/app/workspace-catalog';
import { quickExecuteHomeTileAction, type HomeExecutionDeps } from '../../src/app/workspace-home-actions';
import { createShuffledYapaiDeck, createShuffledZiweiCardsDeck, drawNext } from '../../src/interactive';
import { yapaiInput, ziweiCardsInput } from '../../src/schemas/divination';
import { resolveApiOrigin, resolveBrandConfig } from '../../src/brand-config';
import { methodIds } from '../../src/schemas/index';
import {
  changeWebAiDraftBaseUrl,
  deleteWebAiProfile,
  diagnoseWebAiConnection,
  normalizeWebAiDraft,
  readWebAiConfig,
  saveWebAiProfile,
  WEB_AI_STORAGE_KEYS,
  writeWebAiConfig,
} from '../../src/web/web-ai';
import { runRangeScanInBackground } from '../../src/workers/range-runner';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../../scripts/generate-api-docs';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';
import viteConfig from '../../vite.config';

describe("service worker", () => {
  const VERSION = 'ab12cd34';
  const ORIGIN = 'https://mingyu.example';
  const SHELL = `mingyu-v2-static-${VERSION}`;
  const PACK = `mingyu-v2-runtime-${VERSION}`;
  const MEDIA = `mingyu-v2-media-${VERSION}`;
  const MANIFEST = '/pwa-offline-manifest.json';
  const ENTRY = '/assets/index-unit.js';
  const STYLE = '/assets/index-unit.css';
  const HTML = `<!doctype html><script type="module" src="${ENTRY}"></script><link rel="stylesheet" href="${STYLE}">`;
  const DATA = `/static-data/${'a'.repeat(64)}/yilin.json`;
  const QIZHENG = `/qizheng-period-data/${'b'.repeat(64)}/shard-2025-2049.json`;
  const REVISION_HEADER = 'x-mingyu-qizheng-cache-revision';
  const ICON = '/pwa-maskable-512x512.png';

  function asset(body: string | Uint8Array, type: string, status = 200) {
    return new Response(body, { status, headers: { 'content-type': type } });
  }

  function shellResponse(url: string) {
    if (url === MANIFEST) return asset(JSON.stringify({ version: VERSION, shellAssets: [ENTRY, STYLE] }), 'application/json');
    if (url === '/') return asset(HTML, 'text/html');
    if (url.endsWith('.js')) return asset('export {};', 'text/javascript');
    if (url.endsWith('.css')) return asset('body {}', 'text/css');
    if (url.endsWith('.webmanifest')) return asset('{}', 'application/manifest+json');
    if (url.endsWith('.png')) return asset(new Uint8Array([137, 80, 78, 71]), 'image/png');
    return asset('missing', 'text/plain', 404);
  }

  const workerTemplate = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

  function startWorker(
    network: (url: string, init?: RequestInit) => Response | Promise<Response> = shellResponse,
    options: { clients?: Array<{ id: string }>; assetOrigin?: string } = {},
  ) {
    const workerCode = workerTemplate
      .replace('__MINGYU_SW_VERSION__', VERSION)
      .replace('__MINGYU_ASSET_ORIGIN__', () => options.assetOrigin ?? 'https://assets.example');
    const buckets = new Map<string, Map<string, Response>>();
    const listeners = new Map<string, (event: any) => void>();
    const requests: string[] = [];
    const lifecycle = { claims: 0, skips: 0 };
    const cacheKey = (request: string | Request) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
    const bucket = (name: string) => {
      let entries = buckets.get(name);
      if (!entries) {
        entries = new Map();
        buckets.set(name, entries);
      }
      return entries;
    };
    runInNewContext(workerCode, {
      self: {
        location: { origin: ORIGIN },
        addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
        clients: {
          claim: async () => { lifecycle.claims++; },
          matchAll: async () => options.clients ?? [],
        },
        skipWaiting: async () => { lifecycle.skips++; },
      },
      caches: {
        keys: async () => [...buckets.keys()],
        delete: async (name: string) => buckets.delete(name),
        match: async (request: string | Request, { cacheName }: { cacheName: string }) =>
          buckets.get(cacheName)?.get(cacheKey(request))?.clone(),
        open: async (name: string) => {
          const entries = bucket(name);
          return {
            match: async (request: string | Request) => entries.get(cacheKey(request))?.clone(),
            put: async (request: string | Request, response: Response) => { entries.set(cacheKey(request), response); },
            delete: async (request: string | Request) => entries.delete(cacheKey(request)),
            keys: async () => Array.from(entries.keys(), (url) => ({ url })),
          };
        },
      },
      fetch: async (request: string | Request, init?: RequestInit) => {
        const url = typeof request === 'string' ? request : new URL(request.url).pathname;
        requests.push(url);
        return network(url, init);
      },
      AbortController, Headers, Response, URL, crypto, setTimeout, clearTimeout, console,
    }, { filename: 'sw.js' });

    async function dispatch(name: string, event: object = {}) {
      const pending: Promise<unknown>[] = [];
      listeners.get(name)!({ ...event, waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
      await Promise.all(pending);
    }
    return {
      buckets, lifecycle, requests, dispatch,
      async checkShell() {
        let reply: { version: string; shell: boolean } | undefined;
        await dispatch('message', {
          data: { type: 'CHECK_OFFLINE_SHELL' },
          ports: [{ postMessage: (value: typeof reply) => { reply = value; } }],
        });
        assert.equal(reply?.version, VERSION);
        return reply?.shell;
      },
      fetch(path: string, options: { mode?: string; method?: string; cache?: string; destination?: string } = {}) {
        let response: Promise<Response> | undefined;
        listeners.get('fetch')!({
          request: { url: cacheKey(path), method: 'GET', ...options },
          respondWith: (value: Promise<Response>) => { response = value; },
        });
        return response;
      },
      put(name: string, path: string, response: Response) { bucket(name).set(cacheKey(path), response); },
      get(name: string, path: string) { return buckets.get(name)?.get(cacheKey(path))?.clone(); },
      remove(name: string, path: string) { return buckets.get(name)?.delete(cacheKey(path)); },
    };
  }

  test('install publishes a complete versioned shell and requires an explicit activation request', async () => {
    const sw = startWorker();
    assert.equal(await sw.checkShell(), false);
    await sw.dispatch('install');
    assert.equal(await sw.checkShell(), true);
    assert.equal(await sw.get(SHELL, '/index.html')?.text(), HTML);
    assert.equal(sw.lifecycle.skips, 0);
    await sw.dispatch('message', { data: { type: 'OTHER' } });
    assert.equal(sw.lifecycle.skips, 0);
    await sw.dispatch('message', { data: { type: 'SKIP_WAITING' } });
    assert.equal(sw.lifecycle.skips, 1);

    sw.remove(SHELL, ICON);
    assert.equal(await sw.checkShell(), false);
    sw.put(SHELL, ICON, asset('html fallback', 'text/html'));
    assert.equal(await sw.checkShell(), false);
  });

  test('installation drains earlier responses before the browser releases later requests', async () => {
    let released = false;
    const sw = startWorker(async url => {
      if (url === ENTRY) {
        await new Promise<void>(resolve => setImmediate(resolve));
        released = Boolean(sw.get(SHELL, ICON));
        if (!released) throw new Error('Earlier response has not been consumed');
        assert.equal(sw.get(SHELL, MANIFEST), undefined);
      }
      return shellResponse(url);
    });
    await sw.dispatch('install');
    assert.ok(released);
    assert.equal(await sw.checkShell(), true);
  });

  test('install rejects incomplete, mismatched, empty, and wrong-MIME application shells', async () => {
    for (const [path, response, expected] of [
      [ICON, asset('missing', 'text/plain', 404), /Missing offline shell asset/],
      [STYLE, asset(HTML, 'text/html'), /Missing offline shell asset/],
      [ENTRY, asset('', 'text/javascript'), /Missing offline shell asset/],
      ['/theme-init.js', asset('', 'text/javascript'), /Missing offline shell asset/],
      [ICON, asset('', 'image/png'), /Missing offline shell asset/],
      ['/', asset(HTML.replace(STYLE, '/assets/index-old.css'), 'text/html'), /does not match/],
      ['/', asset(HTML.replace(ENTRY, ENTRY + '.old'), 'text/html'), /does not match/],
      [MANIFEST, asset(JSON.stringify({ version: VERSION, shellAssets: [ENTRY, ENTRY, STYLE] }), 'application/json'), /does not match/],
      ['/', asset('<script src="/assets/index-other.js"></script>', 'text/html'), /does not match/],
      [MANIFEST, asset(JSON.stringify({ version: 'differed', shellAssets: [ENTRY, STYLE] }), 'application/json'), /does not match/],
    ] as const) {
      const sw = startWorker((url) => url === path ? response.clone() : shellResponse(url));
      await assert.rejects(sw.dispatch('install'), expected);
      assert.equal(sw.get(SHELL, MANIFEST), undefined);
      assert.equal(await sw.checkShell(), false);
    }
  });

  test('已安装的离线首页引用旧样式或空主题脚本时不能报告就绪', async () => {
    const sw = startWorker();
    await sw.dispatch('install');
    sw.put(SHELL, '/index.html', asset(HTML.replace(STYLE, '/assets/index-old.css'), 'text/html'));
    assert.equal(await sw.checkShell(), false);
    sw.put(SHELL, '/index.html', asset(HTML, 'text/html'));
    assert.equal(await sw.checkShell(), true);
    sw.put(SHELL, '/theme-init.js', asset('', 'text/javascript'));
    assert.equal(await sw.checkShell(), false);
  });

  test('activation removes obsolete build caches when idle and keeps prior asset caches for open tabs', async () => {
    const sw = startWorker();
    await sw.dispatch('install');
    for (const name of [PACK, MEDIA, 'mingyu-v2-static-old', 'mingyu-v2-runtime-old', 'mingyu-v2-data-v1', 'external-cache', 'mingyu-remote-assets-v1']) {
      sw.put(name, DATA, asset('{}', 'application/json'));
    }
    await sw.dispatch('activate');
    assert.equal(sw.lifecycle.claims, 1);
    assert.deepEqual([...sw.buckets.keys()].sort(), [SHELL, PACK, MEDIA, 'external-cache', 'mingyu-remote-assets-v1'].sort());
    assert.equal(await sw.checkShell(), true);

    const clients = [{ id: 'tab-old' }];
    const liveSw = startWorker(() => {
      throw new Error('offline');
    }, { clients });
    liveSw.put(SHELL, MANIFEST, asset(JSON.stringify({ version: VERSION, shellAssets: [ENTRY, STYLE] }), 'application/json'));
    liveSw.put('mingyu-v2-runtime-old', '/assets/bazi-old.js', asset('export const old = 1;', 'text/javascript'));
    liveSw.put('mingyu-v2-static-old', '/assets/index-old.js', asset('export {};', 'text/javascript'));
    liveSw.put('mingyu-v2-media-old', '/cards/back.webp', asset(new Uint8Array([1]), 'image/webp'));
    liveSw.put('mingyu-v2-runtime-old', DATA, asset('{"old":true}', 'application/json'));
    await liveSw.dispatch('activate');
    assert.deepEqual(await (await liveSw.fetch(DATA))?.json(), { old: true });
    assert.equal(liveSw.get(PACK, DATA), undefined);
    await assert.rejects(liveSw.fetch(DATA, { cache: 'reload' })!, /offline/);
    await assert.rejects(liveSw.fetch(DATA, { cache: 'no-store' })!, /offline/);
    assert.equal(liveSw.buckets.has('mingyu-v2-runtime-old'), true);
    assert.equal(liveSw.buckets.has('mingyu-v2-static-old'), true);
    assert.equal(liveSw.buckets.has('mingyu-v2-media-old'), true);
    assert.equal(await (await liveSw.fetch('/assets/bazi-old.js'))?.text(), 'export const old = 1;');

    const prune = () => new Promise<{ removed?: number }>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = ({ data }) => {
        channel.port1.close();
        channel.port2.close();
        resolve(data as { removed?: number });
      };
      void liveSw.dispatch('message', { data: { type: 'PRUNE_OBSOLETE_CACHES' }, ports: [channel.port2] });
    });
    liveSw.put('mingyu-v2-static-waiting', ENTRY, asset('export {};', 'text/javascript'));
    liveSw.put('mingyu-v2-static-waiting', '/assets/waiting.js', asset('export {};', 'text/javascript'));
    await assert.rejects(liveSw.fetch('/assets/waiting.js')!, /offline/);
    clients.push({ id: 'tab-new' });
    assert.equal((await prune()).removed, 0);
    assert.equal(await (await liveSw.fetch('/assets/bazi-old.js'))?.text(), 'export const old = 1;');
    clients.shift();
    assert.equal((await prune()).removed, 3);
    await assert.rejects(liveSw.fetch(DATA)!, /offline/);
    assert.ok(liveSw.buckets.has('mingyu-v2-static-waiting'));
    assert.equal(liveSw.buckets.has('mingyu-v2-runtime-old'), false);
    assert.equal(liveSw.buckets.has('mingyu-v2-static-old'), false);
    assert.equal(liveSw.buckets.has('mingyu-v2-media-old'), false);
    assert.equal(liveSw.buckets.has(SHELL), true);

    // Activate with multiple prior versions: keep only the latest prior version and delete older ones immediately.
    const multiClients = [{ id: 'tab-a' }, { id: 'tab-b' }];
    const multiSw = startWorker(() => {
      throw new Error('offline');
    }, { clients: multiClients });
    multiSw.put('mingyu-v2-static-old1', '/assets/index-old1.js', asset('export {};', 'text/javascript'));
    multiSw.put('mingyu-v2-runtime-old1', '/assets/chunk-old1.js', asset('export {};', 'text/javascript'));
    multiSw.put('mingyu-v2-static-old2', '/assets/index-old2.js', asset('export {};', 'text/javascript'));
    multiSw.put('mingyu-v2-runtime-old2', '/assets/chunk-old2.js', asset('export {};', 'text/javascript'));
    multiSw.put('mingyu-v2-media-old2', '/cards/back.webp', asset(new Uint8Array([1]), 'image/webp'));
    await multiSw.dispatch('activate');
    assert.equal(multiSw.buckets.has('mingyu-v2-static-old1'), false);
    assert.equal(multiSw.buckets.has('mingyu-v2-runtime-old1'), false);
    assert.equal(multiSw.buckets.has('mingyu-v2-static-old2'), true);
    assert.equal(multiSw.buckets.has('mingyu-v2-runtime-old2'), true);
    assert.equal(multiSw.buckets.has('mingyu-v2-media-old2'), true);

    const pruneFrom = (sourceId: string, leaving: boolean) => new Promise<{ removed?: number }>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = ({ data }) => {
        channel.port1.close();
        channel.port2.close();
        resolve(data as { removed?: number });
      };
      void multiSw.dispatch('message', {
        data: leaving ? { type: 'PRUNE_OBSOLETE_CACHES', leaving: true } : { type: 'PRUNE_OBSOLETE_CACHES' },
        source: { id: sourceId },
        ports: [channel.port2],
      });
    });
    // Non-leaving heartbeat from an open retained tab must preserve its caches.
    assert.equal((await pruneFrom('tab-a', false)).removed, 0);
    // Leaving tab-a still keeps caches while tab-b remains open.
    assert.equal((await pruneFrom('tab-a', true)).removed, 0);
    multiClients.shift();
    // Last retained tab leaving via pagehide excludes event.source.id and prunes immediately.
    assert.equal((await pruneFrom('tab-b', false)).removed, 0);
    assert.equal((await pruneFrom('tab-b', true)).removed, 3);
    assert.equal(multiSw.buckets.has('mingyu-v2-static-old2'), false);
  });

  test('offline navigation and manifest use the installed shell while API, MCP, and downloads bypass caching', async () => {
    let mode: 'online' | 'offline' | 'unavailable' | 'wrong-type' = 'online';
    const sw = startWorker((url) => {
      if (mode === 'offline') throw Error('offline');
      if (mode === 'unavailable') return asset('unavailable', 'text/plain', 503);
      if (mode === 'wrong-type') return asset('{"wrong":true}', 'application/json');
      return shellResponse(url);
    });
    await sw.dispatch('install');
    for (const state of ['offline', 'unavailable', 'wrong-type'] as const) {
      mode = state;
      assert.equal(await (await sw.fetch('/chart', { mode: 'navigate' }))?.text(), HTML);
    }
    mode = 'offline';
    assert.equal((await (await sw.fetch(MANIFEST))?.json()).version, VERSION);
    assert.equal(await (await sw.fetch(ENTRY))?.text(), 'export {};');
    for (const path of ['/api/health', '/api-docs', '/api-docs.md', '/openapi.json', '/mcp?mode=router', '/downloads/mingyu.mjs']) {
      assert.equal(sw.fetch(path, { mode: 'navigate' }), undefined, path);
    }
    assert.equal(sw.fetch('/chart', { method: 'POST' }), undefined);
    assert.equal(sw.fetch('https://other.example/assets/index-unit.js'), undefined);
    sw.remove(SHELL, '/index.html');
    const fallback = await sw.fetch('/chart', { mode: 'navigate' });
    assert.equal(fallback?.status, 503);
    assert.match(await fallback!.text(), /当前离线/);
  });

  test('versioned data and media keep correct MIME responses and bypass the cache on reload and no-store', async () => {
    let body = '{"version":1}';
    let mime = 'application/json';
    const sw = startWorker((url, init) => {
      if (url === DATA) {
        if (init) assert.equal(init.cache, 'no-store');
        return asset(body, mime);
      }
      return asset('image', 'image/webp');
    });
    assert.deepEqual(await (await sw.fetch(DATA))?.json(), { version: 1 });
    mime = 'text/html';
    body = HTML;
    assert.deepEqual(await (await sw.fetch(DATA))?.json(), { version: 1 });
    assert.equal(await (await sw.fetch(DATA, { cache: 'reload' }))?.text(), HTML);
    assert.deepEqual(await sw.get(PACK, DATA)?.json(), { version: 1 });
    mime = 'application/json';
    body = '{"version":2}';
    assert.deepEqual(await (await sw.fetch(DATA, { cache: 'no-store' }))?.json(), { version: 2 });
    assert.deepEqual(await sw.get(PACK, DATA)?.json(), { version: 1 });
    assert.deepEqual(await (await sw.fetch(DATA, { cache: 'reload' }))?.json(), { version: 2 });
    assert.deepEqual(await sw.get(PACK, DATA)?.json(), { version: 2 });

    const cardBack = '/cards/lenormand/back.webp';
    sw.put(PACK, cardBack, asset('preloaded card back', 'image/webp'));
    assert.equal(await (await sw.fetch(cardBack))?.text(), 'preloaded card back');
    for (let index = 0; index <= 256; index++) await sw.fetch(`/cards/tarot/${index}.webp`);
    assert.equal(sw.buckets.get(MEDIA)?.size, 256);
    assert.equal(sw.get(MEDIA, '/cards/tarot/0.webp'), undefined);
    assert.equal(await sw.get(PACK, cardBack)?.text(), 'preloaded card back');
  });

  test('Qizheng eviction removes only the reported cache revision', async () => {
    const sw = startWorker(() => asset('{"valid":"shard"}', 'application/json'));
    const first = await sw.fetch(QIZHENG);
    const second = await sw.fetch(QIZHENG, { cache: 'reload' });
    const old = first?.headers.get(REVISION_HEADER);
    const current = second?.headers.get(REVISION_HEADER);
    assert.ok(old && current);
    assert.notEqual(current, old);
    const evict = (revision: string, version: string, digest?: string) => sw.dispatch('message', {
      data: { type: 'MINGYU_EVICT_QIZHENG_SHARD', url: QIZHENG, version, revision, digest },
    });
    await evict(old, 'b'.repeat(64));
    await evict(current, 'a'.repeat(64));
    await evict(current, 'b'.repeat(64), '0'.repeat(64));
    assert.equal(sw.get(PACK, QIZHENG)?.headers.get(REVISION_HEADER), current);
    await evict(current, 'b'.repeat(64));
    assert.equal(sw.get(PACK, QIZHENG), undefined);
  });

  test('the image proxy rejects invalid URLs and verifies downloaded and cached bytes', async () => {
    const { createHash } = await import('node:crypto');
    const body = 'test webp bytes';
    const hash = createHash('sha256').update(body).digest('hex');
    const source = `https://assets.example/divination-themes/jade/logo.webp?asset=${hash}`;
    const proxy = (url: string) => '/_mingyu/remote-image?src=' + encodeURIComponent(url);
    let delivered = 'forged bytes';
    const sw = startWorker((url, init) => {
      assert.equal(url, source);
      assert.equal(init?.mode, 'cors');
      assert.equal(init?.credentials, 'omit');
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.referrerPolicy, 'no-referrer');
      return asset(delivered, 'image/webp');
    });
    const image = { destination: 'image' };
    const bucket = 'mingyu-remote-images-v1';
    const forged = asset('poisoned cache', 'image/webp');
    forged.headers.set('x-mingyu-verified', 'true');
    sw.put(bucket, source, forged);
    assert.equal((await sw.fetch(proxy(source)))?.status, 404);
    for (const url of [source.replace('https:', 'http:'), source + '&extra=1', source.replace('logo.webp', 'secret.webp'), source.replace('assets.example', 'user@assets.example')]) {
      assert.equal((await sw.fetch(proxy(url), image))?.status, 404);
    }
    assert.deepEqual(sw.requests, []);
    assert.equal((await sw.fetch(proxy(source), image))?.status, 404);
    delivered = body;
    assert.equal(await (await sw.fetch(proxy(source), image))?.text(), body);
    delivered = 'wrong network bytes';
    assert.equal(await (await sw.fetch(proxy(source), image))?.text(), body);
    assert.equal(sw.requests.length, 2);
  });

  test('skin eviction aborts only matching in-flight image requests and preserves the other skin', async () => {
    const { createHash } = await import('node:crypto');
    const body = 'test webp bytes';
    const hash = createHash('sha256').update(body).digest('hex');
    const sources = ['jade', 'amber'].map((name) => `https://assets.example/divination-themes/${name}/logo.webp?asset=${hash}`);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const seen = new Map<string, AbortSignal>();
    const sw = startWorker(async (url, init) => {
      assert.ok(init?.signal);
      seen.set(url, init.signal);
      if (seen.size === 2) started.resolve();
      await release.promise;
      return asset(body, 'image/webp');
    });
    const pending = sources.map((src) => sw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(src), { destination: 'image' }));
    await started.promise;
    let acknowledged = false;
    await sw.dispatch('message', {
      data: { type: 'MINGYU_EVICT_REMOTE_IMAGES', prefix: '/divination-themes/jade/' },
      ports: [{ postMessage: (saved: boolean) => { acknowledged = saved; } }],
    });
    assert.equal(acknowledged, true);
    assert.equal(seen.get(sources[0])?.aborted, true);
    assert.equal(seen.get(sources[1])?.aborted, false);
    release.resolve();
    assert.deepEqual((await Promise.all(pending)).map((response) => response?.status), [404, 200]);
    assert.equal(sw.get('mingyu-remote-images-v1', sources[0]), undefined);
    assert.equal(await sw.get('mingyu-remote-images-v1', sources[1])?.text(), body);
  });

  test('remote image cache eviction is bounded and does not trim explicitly downloaded theme packs', async () => {
    const { createHash } = await import('node:crypto');
    const bytes = 'test webp bytes';
    const hash = createHash('sha256').update(bytes).digest('hex');
    const sw = startWorker(() => asset(bytes, 'image/webp'));
    const pack = 'mingyu-remote-assets-v1';
    const runtime = 'mingyu-remote-images-v1';
    const sources = Array.from({ length: 266 }, (_, index) =>
      `https://assets.example/divination-themes/jade/cards/tarot/${index}.webp?asset=${hash}`);
    for (const source of sources.slice(0, -1)) {
      sw.put(pack, source, asset(bytes, 'image/webp'));
      sw.put(runtime, source, asset(bytes, 'image/webp'));
    }
    const latest = sources.at(-1)!;
    const downloaded = await sw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(latest), { destination: 'image' });
    assert.equal(downloaded?.status, 200);
    assert.equal(sw.buckets.get(pack)?.size, 265);
    assert.equal(sw.buckets.get(runtime)?.size, 128);
  });

  test('service worker accepts uppercase WebP MIME, cancels discarded streams, and survives corrupt retained cache metadata', async () => {
    const { createHash } = await import('node:crypto');
    const body = 'uppercase webp bytes';
    const hash = createHash('sha256').update(body).digest('hex');
    const source = `https://assets.example/divination-themes/jade/logo.webp?asset=${hash}`;
    const proxy = '/_mingyu/remote-image?src=' + encodeURIComponent(source);
    const canceled: string[] = [];
    const tracked = (label: string, content: string, type: string, status = 200) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(content));
          controller.close();
        },
        cancel() {
          canceled.push(label);
        },
      });
      return new Response(stream, { status, headers: { 'content-type': type } });
    };

    const sw = startWorker((url) => {
      if (url === source) return tracked('remote-ok', body, 'IMAGE/WEBP; charset=utf-8');
      if (url === '/bad-remote') return tracked('remote-bad', 'nope', 'text/html');
      if (url === '/chart') return tracked('nav-503', 'unavailable', 'text/plain', 503);
      if (url === QIZHENG) return asset('{"ok":true}', 'application/json');
      return shellResponse(url);
    });
    await sw.dispatch('install');

    const okImage = await sw.fetch(proxy, { destination: 'image' });
    assert.equal(okImage?.status, 200);
    assert.equal(await okImage?.text(), body);

    const wrongSource = `https://assets.example/divination-themes/amber/logo.webp?asset=${hash}`;
    sw.put('mingyu-remote-images-v1', wrongSource, tracked('cache-bad-mime', 'bad', 'text/plain'));
    sw.put('mingyu-remote-images-v1', wrongSource, tracked('cache-bad-status', 'bad', 'image/webp', 500));
    const swBad = startWorker(() => tracked('net-bad-mime', 'bad', 'text/plain', 200));
    assert.equal((await swBad.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(wrongSource), { destination: 'image' }))?.status, 404);
    assert.ok(canceled.includes('net-bad-mime'));

    const navFallback = await sw.fetch('/chart', { mode: 'navigate' });
    assert.equal(await navFallback?.text(), HTML);
    assert.ok(canceled.includes('nav-503'));

    // Navigation 408/429 and non-HTML 4xx must fall back to the offline shell; HTML 404 passes through.
    let navInstalled = false;
    const navSw = startWorker((url) => {
      if (url === '/timeout') return asset('timeout', 'text/html', 408);
      if (url === '/ratelimit') return asset('slow down', 'text/html', 429);
      if (url === '/api-like-404') return asset('{"error":"missing"}', 'application/json', 404);
      if (url === '/html-404') return asset('<h1>not found</h1>', 'text/html', 404);
      if (navInstalled && url === '/favicon.png') return asset('missing', 'text/plain', 404);
      return shellResponse(url);
    });
    await navSw.dispatch('install');
    navInstalled = true;
    assert.equal(await (await navSw.fetch('/timeout', { mode: 'navigate' }))?.text(), HTML);
    assert.equal(await (await navSw.fetch('/ratelimit', { mode: 'navigate' }))?.text(), HTML);
    assert.equal(await (await navSw.fetch('/api-like-404', { mode: 'navigate' }))?.text(), HTML);
    const real404 = await navSw.fetch('/html-404', { mode: 'navigate' });
    assert.equal(real404?.status, 404);
    assert.equal(await real404?.text(), '<h1>not found</h1>');
    assert.equal((await navSw.fetch('/favicon.png'))?.status, 404);

    // Remote image proxy enforces allowlisted origin and 8MB streaming limit.
    const evilSource = `https://evil.example/divination-themes/jade/logo.webp?asset=${hash}`;
    assert.equal((await sw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(evilSource), { destination: 'image' }))?.status, 404);
    const closedSw = startWorker(() => { throw new Error('must not fetch'); }, { assetOrigin: '' });
    assert.equal((await closedSw.fetch(proxy, { destination: 'image' }))?.status, 404);
    assert.deepEqual(closedSw.requests, []);

    const bigSource = `https://assets.example/divination-themes/jade/banner.webp?asset=${hash}`;
    const bigHeaderSw = startWorker(() => new Response(new Uint8Array(1), {
      status: 200,
      headers: { 'content-type': 'image/webp', 'content-length': String(8 * 1024 * 1024 + 1) },
    }));
    assert.equal((await bigHeaderSw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(bigSource), { destination: 'image' }))?.status, 404);

    let streamCanceled = false;
    let sentChunks = 0;
    const bigStreamSw = startWorker(() => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sentChunks >= 10) {
          controller.close();
          return;
        }
        sentChunks++;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
      cancel() { streamCanceled = true; },
    }, { highWaterMark: 0 }), { status: 200, headers: { 'content-type': 'image/webp' } }));
    assert.equal((await bigStreamSw.fetch('/_mingyu/remote-image?src=' + encodeURIComponent(bigSource), { destination: 'image' }))?.status, 404);
    assert.equal(streamCanceled, true);
    assert.equal(sentChunks, 9);

    // Corrupted retained-builds metadata must resolve prune with 0 instead of rejecting.
    sw.put(SHELL, '/_mingyu/retained-builds', asset('{"retained":"not-array","clientIds":null}', 'application/json'));
    let pruned: { removed?: number } | undefined;
    await sw.dispatch('message', {
      data: { type: 'PRUNE_OBSOLETE_CACHES' },
      ports: [{ postMessage: (value: { removed?: number }) => { pruned = value; } }],
    });
    assert.equal(pruned?.removed, 0);
  });
});

describe("offline cache inspection", () => {
  test('card studio uses the public spread metadata for every supported deck', async (t) => {
    const { registerHooks } = await import('node:module');
    const loaded = new Set<string>();
    const hook = registerHooks({ load(url, context, next) {
      if (url.includes('/src/systems/')) loaded.add(url.split('/').at(-1)!);
      if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
      return next(url, context);
    } });
    t.after(() => hook.deregister());
    const shared = await import('../../src/app/components/divination/divination-shared');
    const tarot = await import('../../src/systems/tarot-spreads-meta');
    const lenormand = await import('../../src/systems/lenormand-spreads-meta');
    assert.strictEqual(shared.TAROT_SPREAD_LIST, tarot.TAROT_SPREAD_LIST);
    assert.strictEqual(shared.LENORMAND_SPREAD_LIST, lenormand.LENORMAND_SPREAD_LIST);
    assert.ok(shared.getRunesSpreadList().some(({ id }) => id === 'three'));
    assert.ok(shared.getZiweiCardsSpreadList().some(({ id }) => id === 'three'));
    for (const engine of ['tarot.ts', 'lenormand.ts', 'runes.ts', 'ziwei-cards.ts', 'yapai.ts']) assert.equal(loaded.has(engine), false, engine);
  });

  const coreUrl = '/static-data/version/tables.json';
  const charactersUrl = '/character-data/version/index.json';
  const offlineManifest: PwaOfflineManifest = {
    version: 'abcd1234',
    coreCount: 1, coreBytes: 100, coreAssets: [{ url: coreUrl, bytes: 100 }],
    characterCount: 1, characterBytes: 200, characterAssets: [{ url: charactersUrl, bytes: 200 }],
  };

  function offlineCache(onMatch?: (path: string) => void) {
    const responses = new Map<string, Response>();
    const reads: string[] = [];
    const bucket = {
      async match(path: string) {
        reads.push(path);
        onMatch?.(path);
        return responses.get(path)?.clone();
      },
      async put(path: string, response: Response) { responses.set(path, response.clone()); },
      async delete(path: string) { return responses.delete(path); },
    };
    const cacheStorage = {
      keys: async () => ['mingyu-v2-runtime-abcd1234'],
      open: async () => bucket,
    } as unknown as CacheStorage;
    return { responses, reads, cacheStorage };
  }

  test('offline inspection scopes reads and counts only the selected build', async () => {
    const { responses, reads, cacheStorage } = offlineCache();
    responses.set(coreUrl, Response.json({ ready: true }));
    responses.set(charactersUrl, Response.json({ ready: true }));
    const core = await inspectOfflinePackStatus(offlineManifest, cacheStorage, { scope: 'core' });
    assert.equal(core.coreCached, 1);
    assert.equal(core.coreCachedBytes, 100);
    assert.equal(core.characterCached, 0);
    assert.deepEqual(reads, [coreUrl]);
    const all = await inspectOfflinePackStatus(offlineManifest, cacheStorage);
    assert.equal(all.characterCached, 1);
    assert.equal(all.characterCachedBytes, 200);
    const next = await inspectOfflinePackStatus({ ...offlineManifest, version: 'feed1234' }, cacheStorage);
    assert.equal(next.coreCached, 0);
    assert.equal(next.characterCached, 0);
  });

  test('deep offline inspection detects corruption and a later download repairs it', async () => {
    const { responses, cacheStorage } = offlineCache();
    const inspect = (deepVerify = true) => inspectOfflinePackStatus(offlineManifest, cacheStorage, { scope: 'core', deepVerify });
    responses.set(coreUrl, new Response('{broken', { headers: { 'content-type': 'application/json' } }));
    assert.equal((await inspect()).coreCached, 0);
    assert.ok(responses.has(coreUrl));

    const download = (fetcher: typeof fetch) => downloadOfflinePack(offlineManifest, 'core', undefined, { cacheStorage, fetcher });
    assert.deepEqual(await download(async () => new Response('{broken', {
      headers: { 'content-type': 'application/json' },
    })), { downloaded: 0, skipped: 0, failed: 1 });
    assert.ok(responses.has(coreUrl));

    const repair: typeof fetch = async () => Response.json({ repaired: true });
    assert.deepEqual(await download(repair), { downloaded: 1, skipped: 0, failed: 0 });
    const validated = responses.get(coreUrl);
    assert.ok(validated);
    responses.set(coreUrl, new Response('{broken', { headers: validated.headers }));
    assert.equal((await inspect(false)).coreCached, 1);
    assert.equal((await inspect()).coreCached, 0);
    assert.ok(responses.has(coreUrl));
    assert.deepEqual(await download(repair), { downloaded: 1, skipped: 0, failed: 0 });
    assert.equal((await inspect()).coreCached, 1);
  });

  test('aborting offline inspection stops it before reading the next asset', async () => {
    const controller = new AbortController();
    const reason = new Error('inspection canceled');
    const { responses, cacheStorage, reads } = offlineCache(() => controller.abort(reason));
    responses.set(coreUrl, new Response('{broken', { headers: { 'content-type': 'application/json' } }));
    await assert.rejects(inspectOfflinePackStatus(offlineManifest, cacheStorage, { signal: controller.signal }), reason);
    assert.deepEqual(reads, [coreUrl]);
    assert.equal(responses.has(coreUrl), true);
  });

  test('backup backfill keeps independentDraw sticky in localStorage and IndexedDB, including marker-only imports', async (t) => {
    const { importDivinationRecords, exportAllDivinationRecordsForBackup, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
    const original = { data: { cards: ['世界'] } };
    const differentResult = { data: { cards: ['星星'] } };
    const record = {
      id: 'independent', type: 'divination', method: 'tarot', methodLabel: '塔罗', question: '工作如何',
      inputJson: '{"question":"工作如何"}', updatedAt: '2025-01-01T00:00:00.000Z',
    };

    for (const useIndexedDb of [false, true]) {
      await t.test(useIndexedDb ? 'IndexedDB' : 'localStorage', async (subtest) => {
        const storage = installStorage(subtest);
        const db = useIndexedDb ? installHistoryDb(subtest) : undefined;
        if (!db) setGlobal(subtest, 'indexedDB', undefined);
        const tagged = { ...record, id: 'already-marked', independentDraw: true };
        const complete = { ...record, id: 'already-complete', result: original, pinned: true };
        const markerOnly = { ...complete, id: 'marker-only' };
        const rows = [{ ...record, pinned: true }, tagged, complete, markerOnly];
        if (db) {
          for (const { result, ...meta } of rows.map((row) => ({ result: undefined, ...row }))) {
            db.metadata.set(meta.id, meta);
            if (result) db.originals.set(meta.id, { id: meta.id, updatedAt: meta.updatedAt, result });
          }
        } else storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(rows));

        const result = await importDivinationRecords([
          { ...record, result: original, independentDraw: true },
          { ...record, id: tagged.id, result: original },
          { ...complete, result: differentResult, independentDraw: true },
          { ...record, id: markerOnly.id, independentDraw: true },
        ], storage);
        assert.deepEqual(result, { added: 3, conflicts: 1, failed: false });
        const incompatible = await importDivinationRecords([
          { ...record, id: complete.id, question: '不同问题', independentDraw: true },
        ], storage);
        assert.equal(incompatible.added, 0);

        const restored = await exportAllDivinationRecordsForBackup(storage);
        assert.equal(restored.length, 4);
        for (const row of restored) {
          assert.equal(row.independentDraw, row.id === complete.id ? undefined : true);
          assert.deepEqual(row.result, original);
          assert.equal(row.pinned, row.id !== tagged.id);
          if (db) assert.equal(Reflect.get(db.metadata.get(row.id)!, 'independentDraw'), row.id === complete.id ? undefined : true);
        }
        await saveDivinationRecord({ ...record, id: 'ordinary', result: original });
        const saved = await exportAllDivinationRecordsForBackup(storage);
        // `complete` rejected the conflicting `independentDraw: true` import so it stays ordinary and deduplicates into `ordinary`, inheriting `pinned: true`.
        assert.equal(saved.length, 4);
        assert.equal(saved.find((row) => row.id === record.id)?.pinned, true);
        assert.equal(saved.find((row) => row.id === record.id)?.independentDraw, true);
        assert.equal(saved.find((row) => row.id === 'ordinary')?.pinned, true);
      });
    }
  });

  class TestElement extends EventTarget {
    children: TestElement[] = [];
    classList = { toggle() {}, remove() {} };
    textContent = '';
    value = '';
    attributes = new Map<string, string>();

    constructor(readonly tag: string) { super(); }
    setAttribute(key: string, value: string) { this.attributes.set(key, value); }
    getAttribute(key: string) { return this.attributes.get(key) ?? null; }
    removeAttribute(key: string) { this.attributes.delete(key); }
    append(...children: TestElement[]) { this.children.push(...children); }
    appendChild(child: TestElement) { this.append(child); }
    replaceChildren(...children: TestElement[]) { this.children = children; }
    querySelectorAll(selector: string): TestElement[] {
      return this.children.flatMap((child) => [
        ...(child.tag === selector ? [child] : []), ...child.querySelectorAll(selector),
      ]);
    }
    querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  }

  test('restoring the backup accent updates workspace preferences and survives immediate Settings dismissal', async (t) => {
    const preferences = hookHarness(t);
    const modal = hookHarness(t);
    const storage = installStorage(t);
    const root = new TestElement('html');
    setGlobal(t, 'document', { documentElement: root });
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, requestAnimationFrame: () => 1 }));
    setGlobal(t, 'navigator', { onLine: false });
    mockImports(t, {
      'useWorkspacePreferences.ts': { react: preferences.hooks },
      'SettingsModal.tsx': { react: modal.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
    });
    const catalog = await import('../../src/app/workspace-catalog');
    const { useWorkspacePreferences } = await import('../../src/app/hooks/useWorkspacePreferences');
    const { SettingsModal } = await import('../../src/app/components/SettingsModal');
    const { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const original = { ...catalog.DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
    catalog.saveWorkspacePreferences(original);
    const saved = preferences.render(useWorkspacePreferences);
    assert.equal(saved.preferences.theme, 'jade');
    const closeHandlerRef = { current: null as (() => void) | null };
    let closed = false;
    modal.render(() => SettingsModal({
      open: true, preferences: saved.preferences, closeHandlerRef,
      birthPlaceModal: {} as never, onOpenChange: () => { closed = true; },
      onSaveAll() {}, onOpenAiConnect() {},
    }));

    catalog.applyWorkspaceTheme('blossom');
    assert.equal(preferences.render(useWorkspacePreferences).preferences.theme, 'jade');
    const restored = await importLocalDataBackupAsync(JSON.stringify({
      format: BACKUP_FORMAT_TAG, schemaVersion: 1,
      items: { mingyu_workspace_preferences_v5: JSON.stringify({ ...original, theme: 'indigo' }) },
    }));
    assert.equal(restored.settingsRestored, 1);
    assert.equal(root.getAttribute('data-accent-theme'), 'indigo');
    assert.ok(closeHandlerRef.current);
    closeHandlerRef.current();
    assert.equal(closed, true);
    assert.equal(root.getAttribute('data-accent-theme'), 'indigo');
    assert.equal(preferences.render(useWorkspacePreferences).preferences.theme, 'indigo');
  });
});

describe("offline download and workspace failures", () => {
  function storage() {
    const values = new Map<string, string>();
    return {
      get length() { return values.size; },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
  }

  test('逆推绑定命主与版本，切档后的旧回调和排队期间改版均无法写盘', async (t) => {
    const localStorage = storage();
    const lockEntered = Promise.withResolvers<void>();
    const releaseLock = Promise.withResolvers<void>();
    let pause = false;
    const window = Object.assign(new EventTarget(), {
      navigator: { locks: { async request<T>(_key: string, write: () => T) {
        if (pause) {
          lockEntered.resolve();
          await releaseLock.promise;
        }
        return write();
      } } },
    });
    setGlobal(t, 'window', window);
    setGlobal(t, 'localStorage', localStorage);

    // Preserve refs and memo identities across renders of the actual execution hook.
    let cursor = 0;
    const slots: Array<{ deps: readonly unknown[]; value: unknown; cleanup?: () => void }> = [];
    function useMemo<T>(make: () => T, deps: readonly unknown[]) {
      const i = cursor++;
      const old = slots[i];
      if (old && deps.length === old.deps.length && deps.every((dep, n) => Object.is(dep, old.deps[n]))) return old.value as T;
      old?.cleanup?.();
      const value = make();
      slots[i] = { deps, value };
      return value;
    }
    const hooks = {
      useMemo,
      useRef: <T>(value: T) => useMemo(() => ({ current: value }), []),
      useState: <T>(value: T | (() => T)) => [typeof value === 'function' ? (value as () => T)() : value, () => {}],
      useEffect() {},
      useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
      useLayoutEffect(make: () => void | (() => void), deps: readonly unknown[]) {
        const i = cursor;
        const cleanup = useMemo(make, deps);
        if (typeof cleanup === 'function') slots[i].cleanup = cleanup;
      },
    };
    const globalKey = '__batch2ReverseHooks';
    setGlobal(t, globalKey, hooks);
    const hook = registerHooks({
      resolve(specifier, context, next) {
        if (specifier !== 'react' || !context.parentURL?.includes('useWorkspaceExecution.ts')) return next(specifier, context);
        const source = Object.keys(hooks).map((key) => `export const ${key} = globalThis.${globalKey}.${key};`).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      },
    });
    t.after(() => hook.deregister());

    const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
    const a = savePersonalCase({ name: '命主 A', year: '1990', month: '5', day: '15' });
    const b = savePersonalCase({ name: '命主 B', year: '2000', month: '6', day: '21' });
    const routes: string[] = [];
    const generation = createAsyncGeneration();
    let context = { person: { ...a, day: '16' }, role: 'self' as const } as { person: typeof a; role: 'self' } | null;
    const form = (seededPerson: typeof a) => {
      cursor = 0;
      return useWorkspaceExecution(
        { resultOpenGeneration: generation }, { personalCases: [], setStoreRevision() {} },
        { routeStateRef: { current: { activeRoute: 'time-reverse' } }, navigateToRoute: (route: string) => routes.push(route) } as never,
        { isCompatibilityMode: false, preferredPersonalChartTab: 'bazi' } as never, {} as never,
        { timeReverseContext: context, setTimeReverseContext: (next: typeof context) => { context = next; } } as never,
        { seededPerson, setEphemeralSelfSeed() {} },
      );
    };
    const notices: string[] = [];
    window.addEventListener('mingyu:toast', (event) => notices.push((event as CustomEvent).detail.message));

    setActiveCaseId(a.id);
    const old = form(a);
    assert.equal(old.timeReverseTarget.person.day, '16');
    const known = createEmptyTimeReverseDraft(old.timeReverseTarget.person).known;
    const result = await computeTimeReverseCandidates(known);
    assert.equal(result?.targetCaseId, a.id);
    assert.ok(result!.candidates.length);
    assert.ok(result!.candidates.every((candidate) => candidate.targetCaseId === a.id && candidate.targetCaseUpdatedAt === a.updatedAt));
    const controller = new AbortController();
    const cancelled = computeTimeReverseCandidates(known, controller.signal);
    controller.abort();
    await assert.rejects(cancelled, { name: 'AbortError' });
    const temporary = createEmptyTimeReverseDraft().known;
    assert.equal(temporary.targetCaseId, null);
    assert.equal(temporary.targetCaseUpdatedAt, null);

    setActiveCaseId(b.id);
    const current = form(b);
    assert.equal(context, null);
    assert.equal(current.timeReverseTarget.person.day, '21');
    await current.handleApplyShichenFromReverse(3, known, false);
    await old.handleApplyShichenFromReverse(3, known, false);
    assert.equal(getPersonalCaseById(b.id)?.day, '21');
    assert.equal(getPersonalCaseById(a.id)?.day, '15');

    pause = true;
    const bDraft = createEmptyTimeReverseDraft(b).known;
    const pending = current.handleApplyShichenFromReverse(3, bDraft, false);
    await lockEntered.promise;
    const edited = savePersonalCase({ year: '2001' }, b.id);
    releaseLock.resolve();
    await pending;
    assert.equal(getPersonalCaseById(b.id)?.updatedAt, edited.updatedAt);
    assert.equal(getPersonalCaseById(b.id)?.year, '2001');
    assert.deepEqual(routes, []);
    assert.equal(notices.filter((notice) => /版本已变更/.test(notice)).length, 3);

    pause = false;
    await form(edited).handleApplyShichenFromReverse(3, createEmptyTimeReverseDraft(edited).known, false);
    assert.equal(getPersonalCaseById(b.id)?.timeIndex, 3);
    assert.deepEqual(routes, ['chart-input']);

    setActiveCaseId(null);
    const temp = saveTemporaryCase({ year: '1988' });
    const tempForm = form(temp);
    const newerTemp = saveTemporaryCase({ year: '1989' });
    await tempForm.handleApplyShichenFromReverse(4, createEmptyTimeReverseDraft(temp).known, false);
    assert.equal(loadTemporaryCase().updatedAt, newerTemp.updatedAt);
    assert.equal(loadTemporaryCase().year, '1989');
    assert.equal(notices.filter((notice) => /版本已变更/.test(notice)).length, 4);
  });

  test('Markdown 对宽表、长表、累计节点和嵌套深度降级为有限纯文本', (t) => {
    class Element {
      children: Element[] = [];
      textContent = '';
      className = '';
      constructor(readonly tag: string) {}
      append(...children: Element[]) { this.children.push(...children); }
    }
    let created = 0;
    const element = (tag: string) => { created++; return new Element(tag); };
    setGlobal(t, 'document', {
      createElement: element,
      createTextNode: (value: string) => Object.assign(element('#text'), { textContent: value }),
    });
    const table = (columns: number, rows: number) =>
      [`|${'头|'.repeat(columns)}`, `|${'--|'.repeat(columns)}`, ...Array(rows).fill('|甲|')].join('\n');
    const oversized = [
      table(1000, 1000),
      table(2, 401),
      table(40, 110),
      '**粗体**\n\n'.repeat(2000),
      `${'> '.repeat(13)}深层引用`,
    ];
    assert.ok(oversized[0].length < 10_000);
    for (const markdown of oversized) {
      const host = new Element('div');
      created = 0;
      renderMarkdownContent(host as never, markdown);
      assert.deepEqual(host.children.map((node) => node.tag), ['pre']);
      assert.match(host.children[0].textContent, /渲染上限.*纯文本/);
      assert.ok(host.children[0].textContent.length <= 4040);
      assert.ok(created <= 4001);
    }
    const host = new Element('div');
    renderMarkdownContent(host as never, table(2, 2));
    assert.equal(host.children[0].className, 'markdown-table-wrap');
  });

  const origin = 'https://mingyu.example';

  function memoryCaches(beforePut?: (url: string) => Promise<void>) {
    const stores = new Map<string, Map<string, Response>>();
    const key = (input: string | { url: string }) => new URL(typeof input === 'string' ? input : input.url, origin).href;
    const storage = {
      keys: async () => [...stores.keys()],
      has: async (name: string) => stores.has(name),
      delete: async (name: string) => stores.delete(name),
      async open(name: string) {
        const bucket = stores.get(name) ?? new Map<string, Response>();
        stores.set(name, bucket);
        return {
          keys: async () => [...bucket.keys()].map((url) => new Request(url)),
          match: async (input: string | Request) => bucket.get(key(input))?.clone(),
          delete: async (input: string | Request) => bucket.delete(key(input)),
          async put(input: string | Request, response: Response) {
            const url = key(input);
            await beforePut?.(url);
            bucket.set(url, response.clone());
          },
        };
      },
    };
    return storage as unknown as CacheStorage;
  }

  const periodModel = { coarse: 0, node: Buffer.alloc(15).toString('base64'), stations: '', ingresses: '' };
  const qizheng = { years: { 2026: { start: 0, end: 1, planets: Buffer.alloc(72).toString('base64'), true: periodModel, mean: periodModel } } };
  const asteroid = { jd0: 2451545, seg_days: 4, segments: [[[1], [2], [3]]] };
  const characterIndex = { glyphs: { 一: 0 }, records: [['一', '一', '一', 1, null, null, null, null, null, null, null, null, true]] };
  const fixtures = [
    ['/qizheng-period-data/v/shard.json', { years: { 2026: { start: 0, end: 1, planets: 'AA==' } } }, qizheng],
    ['/asteroid-data/v/ceres.json', { ...asteroid, segments: [[['bad'], [2], [3]]] }, asteroid],
    ['/character-data/v/definitions-01.json', { 1: 5 }, { 1: '字义' }],
    ['/character-data/v/index.json', { ...characterIndex, glyphs: { 一: 10 } }, characterIndex],
    ['/character-data/v/search-order.json', [-1], [0]],
  ] as const;

  test('消费端只在分片格式无效时绕缓存重取一次，合法分片进入内存缓存', async (t) => {
    const calls = new Map<string, Array<RequestCache | undefined>>();
    t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
      const name = url.split('/').at(-1)!;
      const requests = calls.get(name) ?? [];
      calls.set(name, requests);
      requests.push(init?.cache);
      if (name === 'invalid.json') return Response.json({ years: {} });
      const data = fixtures.find(([path]) => path.endsWith('/' + name))!;
      const [, invalid, valid] = data;
      return Response.json(init?.cache === 'reload' ? valid : name === 'search-order.json' ? [99] : invalid);
    });
    assert.deepEqual(await browserQizhengPeriodDataset('shard'), qizheng);
    assert.deepEqual(await browserQizhengPeriodDataset('shard'), qizheng);
    assert.deepEqual(await browserAsteroidData('ceres'), asteroid);
    assert.deepEqual(await browserCharacterShard('definitions', 1), { 1: '字义' });
    assert.deepEqual(await browserCharacterIndex(), { index: characterIndex, searchOrder: [0] });
    await assert.rejects(browserQizhengPeriodDataset('invalid'), /格式无效/);
    assert.equal(calls.size, 6);
    for (const requests of calls.values()) assert.deepEqual(requests, [undefined, 'reload']);
  });

  const imagePath = '/divination-themes/batch/logo.webp';
  const imageHash = createHash('sha256').update('asset').digest('hex');
  const packageId = 'theme:batch';
  const manifest = { version: 1, packages: { [packageId]: {
    fingerprint: imageHash, files: [{ path: imagePath, hash: imageHash, bytes: 5 }],
  } } };
  const assetResponse = () => new Response('asset', { headers: { 'content-type': 'image/webp' } });

  test('远程资源超限即时取消流，清单限制文件数和资源包总字节', async () => {
    const excess = (chunks: number[], type: string) => {
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) { const size = chunks.shift(); if (size) controller.enqueue(new Uint8Array(size)); },
        cancel() { cancelled = true; },
      });
      return { response: new Response(stream, { headers: { 'content-type': type } }), cancelled: () => cancelled };
    };
    const largeManifest = excess([1024 * 1024, 1], 'application/json');
    await assert.rejects(loadAssetManifest({ origin: 'https://large-manifest.example', fetcher: async () => largeManifest.response }), /字节上限/);
    assert.ok(largeManifest.cancelled());

    const largeAsset = excess([3, 3], 'image/webp');
    const cacheStorage = memoryCaches();
    await assert.rejects(ensureAssetPackage(packageId, {
      origin: 'https://large-asset.example', cacheStorage,
      fetcher: async (input) => String(input).endsWith('manifest.json') ? Response.json(manifest) : largeAsset.response,
    }), /字节上限/);
    assert.ok(largeAsset.cancelled());
    assert.equal((await (await cacheStorage.open(ASSET_CACHE_NAME)).keys()).length, 0);

    const oversized = (count: number, bytes: number) => ({ version: 1, packages: { [packageId]: {
      fingerprint: imageHash, files: Array.from({ length: count }, (_, n) => ({
        path: `/divination-themes/batch/cards/tarot/${n}.webp`, hash: imageHash, bytes,
      })),
    } } });
    assert.equal(validateRemoteAssetManifest(oversized(1, 8 * 1024 * 1024 + 1)), null);
    assert.equal(validateRemoteAssetManifest(oversized(17, 8 * 1024 * 1024)), null);
    assert.equal(validateRemoteAssetManifest(oversized(1025, 1)), null);
  });

  test('删除使尚在拉取的预热过期，清理等待已经提交的 put 并拒绝期间新任务', async () => {
    const cdn = 'https://eviction.example';
    const fetchStarted = Promise.withResolvers<void>();
    const lateFetch = Promise.withResolvers<Response>();
    const putStarted = Promise.withResolvers<void>();
    const releasePut = Promise.withResolvers<void>();
    let puts = 0;
    const cacheStorage = memoryCaches(async (url) => {
      if (!url.includes(imagePath)) return;
      puts++;
      if (puts === 1) {
        putStarted.resolve();
        await releasePut.promise;
      }
    });
    const fetcher: typeof fetch = async (input) => {
      if (String(input).endsWith('manifest.json')) return Response.json(manifest);
      fetchStarted.resolve();
      return lateFetch.promise; // Deliberately ignore AbortSignal.
    };
    const options = { origin: cdn, cacheStorage, fetcher };
    const warming = warmAssetPackageInBackground(packageId, options);
    await fetchStarted.promise;
    assert.equal(await deleteCachedPackage(packageId, options), 0);
    lateFetch.resolve(assetResponse());
    await warming;
    assert.equal(puts, 0);

    const downloading = ensureAssetPackage(packageId, { ...options, fetcher: async () => assetResponse() });
    const rejectedDownload = assert.rejects(downloading, { name: 'AbortError' });
    await putStarted.promise;
    const clearing = clearAllCachedPackages({ cacheStorage });
    await assert.rejects(ensureAssetPackage(packageId, options), { name: 'AbortError' });
    await warmAssetPackageInBackground(packageId, options);
    releasePut.resolve();
    await rejectedDownload;
    assert.equal(await clearing, true);
    assert.equal((await (await cacheStorage.open(ASSET_CACHE_NAME)).keys()).length, 0);
    assert.equal((await ensureAssetPackage(packageId, { ...options, fetcher: async () => assetResponse() })).downloaded, 1);
  });

  test('错误术数链接保留同 ID 的原盘快照，历史确实消失后才清理', async (t) => {
    const localStorage = storage();
    const sessionStorage = storage();
    setGlobal(t, 'localStorage', localStorage);
    setGlobal(t, 'sessionStorage', sessionStorage);
    setGlobal(t, 'indexedDB', undefined);
    setGlobal(t, 'window', { sessionStorage, history: { state: { mingyuResultEntryId: 'entry' } } });
    const ref = '?mode=divination&record=batch-record';
    const prefs = { defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao' } as const;
    const correct = parseWorkspaceLocation('/result/meihua', ref, prefs);
    const wrong = parseWorkspaceLocation('/result/liuyao', ref, prefs);
    const version = '2026-01-01T00:00:00.000Z';
    localStorage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([{
      id: 'batch-record', method: 'meihua', question: '原问题', createdAt: version, updatedAt: version, inputJson: '{}',
    }]));
    saveResultSnapshot({
      entryId: 'entry', url: correct.canonicalPath, mode: 'divination', activeMethod: 'meihua',
      featureId: 'meihua', domainHint: 'divination', recordId: 'batch-record', recordUpdatedAt: version,
      initialResult: { data: { source: '原盘' } }, viewState: { promptMode: 'same' } as never,
    });
    const original = loadResultSnapshot('entry');
    assert.ok(original);
    const opened: unknown[] = [];
    const deps: Parameters<typeof restoreResultFromLocationAction>[0] = {
      activeResultMetaRef: { current: { mode: 'divination', featureId: 'meihua', domainHint: 'divination' } },
      isCurrent: () => true, setCompatibilityMethod() {}, setPreferredPersonalChartTab() {},
      navigateToRoute() { opened.push('fallback'); },
      async openResult(ctx) { opened.push(ctx.initialResult); },
    };
    await restoreResultFromLocationAction(deps, wrong);
    assert.deepEqual(opened, ['fallback']);
    assert.deepEqual(loadResultSnapshot('entry'), original);
    await restoreResultFromLocationAction(deps, correct);
    assert.deepEqual(opened[1], original.initialResult);
    localStorage.setItem(DIVINATION_RECORDS_STORAGE_KEY, '{unreadable');
    await restoreResultFromLocationAction(deps, wrong);
    assert.deepEqual(loadResultSnapshot('entry'), original);
    localStorage.removeItem(DIVINATION_RECORDS_STORAGE_KEY);
    await restoreResultFromLocationAction(deps, wrong);
    assert.equal(loadResultSnapshot('entry'), null);
  });
});

describe("workspace history and offline manifest", () => {
  const historyKey = 'mingyu.v2.history.records';
  const compatibilityKey = 'mingyu.v2.compatibility.records';
  const backup = (items: Record<string, unknown[]>) => JSON.stringify({
    format: BACKUP_FORMAT_TAG,
    items: Object.fromEntries(Object.entries(items).map(([key, rows]) => [key, JSON.stringify(rows)])),
  });

  test('离线清单接受四张默认卡背及版本化分片，拒绝额外的卡面 URL', async () => {
    const backs = ['lenormand', 'runes', 'ziwei-cards', 'yapai'].map((deck) => `/cards/${deck}/back.webp`);
    assert.deepEqual(OFFLINE_CARD_BACKS, backs);
    const version = 'a'.repeat(64);
    const shellAssets = ['/assets/index-do7w.js', '/assets/index-do7w.css'];
    const coreAssets = [...backs, ...shellAssets, `/static-data/${version}/test.json`]
      .map((url) => ({ url, bytes: 10 }));
    const characterAssets = [{ url: `/character-data/${version}/index.json`, bytes: 20 }];
    assert.ok(coreAssets.every((item) => isOfflineManifestItem(item, 'core')));
    const manifest = { version: 'ab12cd34', coreAssets, characterAssets, shellAssets };
    assert.deepEqual(await fetchOfflineManifest(async () => Response.json(manifest)), {
      ...manifest, coreCount: 7, coreBytes: 70, characterCount: 1, characterBytes: 20,
    });
    const extra = { url: '/cards/tarot/back.webp', bytes: 10 };
    assert.equal(await fetchOfflineManifest(async () => Response.json({
      ...manifest, coreAssets: [...coreAssets, extra],
    })), null);
  });

  test('太阳光照使用真实夜间高度、交点和全部正午，并显示极昼极夜', async () => {
    const css = registerHooks({
      load(url, context, nextLoad) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
      },
    });
    const { solarIlluminationFacts } = await import('../../src/app/components/culture/AstroCalendarPanel')
      .finally(() => css.deregister());
    const place = { latitude: 39.928, longitude: 116.416, timezone: 8 };
    const summer = { year: 2026, month: 6, day: 21, timestamp: Date.parse('2026-06-21T01:00:00+08:00') };
    const real = solarIllumination({ ...summer, ...place });
    const noons = solarNoons(real.window.startUtcMs, real.window.endUtcMs, place.latitude, place.longitude, place.timezone);
    const facts = new Map(solarIlluminationFacts({
      kind: 'solar-illumination', ...real, apparentSolarNoons: [...noons, { ...noons[0]!, timezone: 7 }],
    }).map(({ label, values }) => [label, values]));
    assert.deepEqual(facts.get('昼夜'), ['夜间']);
    assert.deepEqual(facts.get('太阳高度角 / 方位角'), [
      `${real.sun.geometricAltitudeDegrees.toFixed(2)}° / ${real.sun.azimuthDegrees.toFixed(2)}°`,
    ]);
    assert.match(facts.get('太阳高度角 / 方位角')![0], /^-/);
    assert.match(facts.get('日出日落')![0], /^日出 /);
    assert.match(facts.get('日出日落')![1], /^日落 /);
    for (const label of ['民用曙暮光', '航海曙暮光', '天文曙暮光']) assert.equal(facts.get(label)?.length, 2);
    assert.equal(facts.get('视太阳正午')?.length, 2);
    const polar = { latitude: 85, longitude: 18, timezone: 1 };
    const polarSummer = { ...summer, timestamp: Date.parse('2026-06-21T01:00:00+01:00') };
    const winter = { ...summer, month: 12, timestamp: Date.parse('2026-12-21T01:00:00+01:00') };
    for (const [day, phase, status] of [[polarSummer, '极昼', '全天高于阈值'], [winter, '极夜', '全天低于阈值']] as const) {
      const rows = solarIlluminationFacts({ kind: 'solar-illumination', ...solarIllumination({ ...day, ...polar }), apparentSolarNoons: [] });
      assert.deepEqual(rows.find(({ label }) => label === '昼夜')?.values, [phase]);
      assert.deepEqual(rows.find(({ label }) => label === '日出日落')?.values, [status]);
      assert.deepEqual(rows.find(({ label }) => label === '视太阳正午')?.values, ['无']);
    }
  });

  test('合盘历史逐条隔离，并按双方完整时间和场景去重', async (t) => {
    const storage = createMemoryStorage();
    setGlobal(t, 'localStorage', storage);
    const first = createDefaultPersonalCase({ name: '甲', birthHour: '7', birthMinute: '15' });
    const second = createDefaultPersonalCase({ name: '乙', birthHour: '16', birthMinute: '23' });
    storage.setItem(compatibilityKey, JSON.stringify([null, { id: 'bad', person1: first }]));
    assert.deepEqual(loadCompatibilityRecords(), []);
    const firstChart = upsertCompatibilityRecord(first, second, { relationship: 'general' });
    const career = upsertCompatibilityRecord(first, second, { relationship: 'career' });
    const minute = upsertCompatibilityRecord(first, { ...second, birthMinute: '24' }, { relationship: 'career' });
    const hour = upsertCompatibilityRecord(first, { ...second, birthHour: '17' }, { relationship: 'career' });
    assert.equal(upsertCompatibilityRecord(first, second, { relationship: 'career' }).id, career.id);
    assert.equal(new Set([firstChart.id, career.id, minute.id, hour.id]).size, 4);
    const imported = await importLocalDataBackupAsync(backup({
      [compatibilityKey]: [{ id: 'no-partner', person1: first }, { ...career, id: 'saved', inputJson: null }],
    }), storage);
    assert.equal(imported.compatibilityAdded, 1);
    assert.deepEqual(imported.failedItems, [compatibilityKey]);
    assert.deepEqual(loadCompatibilityRecords().find(({ id }) => id === 'saved')?.person2.birthMinute, '23');
    for (const raw of [null, 'null', '[]', '12', 'bad json']) assert.deepEqual(decodeHistoryInput(raw), {});
    assert.deepEqual(decodeHistoryInput('{"cardIds":[1,2,3]}'), { cardIds: [1, 2, 3] });
  });

  test('IndexedDB 备份在同一事务补齐已存在的历史原盘，已有原盘继续保留', async (t) => {
    const storage = createMemoryStorage();
    setGlobal(t, 'localStorage', storage);
    const meta = new Map<string, { id: string; method: string; question: string; inputJson: string; updatedAt: string }>([['existing', {
      id: 'existing', method: 'tarot', question: '本地问题', inputJson: '{"spread":"three"}', updatedAt: '2025-06-01',
    }]]);
    const originals = new Map<string, { id: string; result: unknown }>();
    const writes: string[][] = [];
    const rows = (name: string) => name === HISTORY_META_STORE ? meta : originals;
    const database = {
      close() {},
      transaction(names: string | string[], mode: string) {
        const operations: string[] = [];
        if (mode === 'readwrite') {
          assert.deepEqual(names, [HISTORY_META_STORE, HISTORY_RESULT_STORE]);
          writes.push(operations);
        }
        const tx = {
          oncomplete() {},
          onabort() {},
          abort() { tx.onabort(); },
          objectStore(name: string) {
            const request = (result: unknown) => {
              const req = { result, onsuccess() {} };
              queueMicrotask(() => req.onsuccess());
              return req;
            };
            return {
              get(id: string) {
                operations.push(`read:${name}`);
                const req = request(rows(name).get(id));
                if (mode === 'readwrite') queueMicrotask(() => tx.oncomplete());
                return req;
              },
              getAll() {
                operations.push(`read:${name}`);
                return request([...rows(name).values()]);
              },
              put(value: { id: string }) {
                operations.push(`write:${name}`);
                (rows(name) as Map<string, unknown>).set(value.id, value);
              },
            };
          },
        };
        return tx;
      },
    };
    setGlobal(t, 'indexedDB', {
      open() {
        const request = { result: database, onsuccess() {} };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
    });

    const original = { data: { cards: ['first'] } };
    const entry = { id: 'existing', method: 'tarot', question: '本地问题', inputJson: '{"spread":"three"}', result: original };
    const conflict = await importLocalDataBackupAsync(backup({ [historyKey]: [{ ...entry, inputJson: '{"spread":"one"}' }] }));
    assert.equal(conflict.historyConflicts, 1);
    assert.equal(conflict.historyAdded, 0);
    assert.deepEqual(conflict.failedItems, [historyKey]);
    assert.equal(originals.has('existing'), false);
    assert.deepEqual(writes.shift(), [`read:${HISTORY_META_STORE}`, `read:${HISTORY_RESULT_STORE}`]);
    const imported = await importLocalDataBackupAsync(backup({ [historyKey]: [entry] }));
    assert.equal(imported.historyAdded, 1);
    assert.equal(imported.historyConflicts, 0);
    assert.deepEqual(imported.failedItems, []);
    assert.equal(meta.get('existing')?.question, '本地问题');
    assert.equal(meta.get('existing')?.inputJson, entry.inputJson);
    assert.deepEqual(originals.get('existing')?.result, original);
    assert.deepEqual(await loadDivinationRecordResult('existing'), original);
    assert.deepEqual(writes[0], [
      `read:${HISTORY_META_STORE}`, `read:${HISTORY_RESULT_STORE}`,
      `write:${HISTORY_META_STORE}`, `write:${HISTORY_RESULT_STORE}`,
    ]);
    const duplicate = await importLocalDataBackupAsync(backup({ [historyKey]: [{
      ...entry, result: { data: { cards: ['second'] } },
    }] }));
    assert.equal(duplicate.historyAdded, 0);
    assert.deepEqual(originals.get('existing')?.result, original);
  });

  test('Agent 原盘被新导航取代后不跳转，当前请求仍能打开', async () => {
    let generation = 1;
    const trace: AgentToolTrace = {
      id: 'result', name: 'tarot', label: '塔罗', status: 'success', argsText: '{}',
      method: 'tarot', question: '抽牌', fullResult: await (await import('../../src/core')).calculate('tarot', {
        question:'抽牌', currentTime:'2026-06-15T04:00:00Z',
      }),
    };
    const actions: string[] = [];
    const deps = {
      isCurrent: () => generation === 1,
      navigateToRoute: () => { actions.push('navigate'); },
      openResult: async () => { actions.push('open'); },
    };
    const stale = openVisualResultFromAgentAction(deps, trace);
    generation++;
    await stale;
    assert.deepEqual(actions, []);
    await openVisualResultFromAgentAction({ ...deps, isCurrent: () => true }, trace);
    assert.deepEqual(actions, ['navigate', 'open']);
  });

  test('Agent 合盘在动态加载后丢弃已过期的历史写入', async (t) => {
    const storage = createMemoryStorage();
    setGlobal(t, 'localStorage', storage);
    const profile = {
      year: 1995, month: 3, day: 15, gender: 'male', calendarType: 'solar',
      timeIndex: 4, timeKind: 'exact', hour: 7, minute: 26,
    } as const;
    let current = true;
    const submitted = applyLocalAgentRecommendationAction({
      isCurrent: () => current,
      seededPerson: createDefaultPersonalCase(),
      compatRelationship: 'general',
      pendingChartQuestionRef: { current: '' },
      setPartnerSeed() {},
      setCompatRelationship() {},
      setCompatibilityMethod() {},
      setPreferredPersonalChartTab() {},
      openHomeTileWorkbench() { assert.fail('过期请求打开了工作台'); },
      async executeDivination() { assert.fail('过期请求开始占卜'); },
      async quickExecuteHomeTile() { assert.fail('过期请求开始占卜'); },
      navigateToRoute() { assert.fail('过期请求修改了路由'); },
      async openResult() { assert.fail('过期请求打开了结果'); },
    }, {
      method: 'bazi-synastry', query: '双人合盘', isTwoPerson: true, structured: {},
      profiles: [{ ...profile, name: '甲' }, { ...profile, name: '乙' }],
    });
    current = false;
    await submitted;
    assert.equal(storage.getItem(compatibilityKey), null);
  });

  test('1864 年起的建成及入住年份可校验、保存和重新载入', (t) => {
    const localStorage = createMemoryStorage();
    setGlobal(t, 'window', { localStorage });
    for (const value of ['', '1', '188', '1863', '2101', 1884.5]) assert.equal(parseHouseYear(value), undefined);
    for (const value of ['1864', '1884', '2100']) assert.equal(parseHouseYear(value), Number(value));
    const house = createDefaultHouseProfile({ constructionYear: parseHouseYear('1884'), moveInYear: parseHouseYear('1886') });
    saveHouseProfilesStore({ version: 1, activeId: house.id, profiles: [house] });
    const restored = loadHouseProfilesStore().profiles[0]!;
    assert.equal(restored.constructionYear, 1884);
    assert.equal(restored.moveInYear, 1886);
  });

  test('空闲预热允许轻量默认项，避开需要天文星历的计算器', () => {
    for (const method of ['bazi', 'ziwei', 'liuyao', 'runes'] as const) assert.ok(canIdlePreloadCalculator(method));
    for (const method of ['calendar', 'horary', 'astrolabe', 'human-design', 'liuren', 'xiaoliuren'] as const) {
      assert.equal(canIdlePreloadCalculator(method), false);
    }
  });

  describe('offline download and backup safety', () => {
    function stubProperty(t: TestContext, target: object, key: string, value: unknown) {
      const original = Object.getOwnPropertyDescriptor(target, key);
      Object.defineProperty(target, key, { configurable: true, writable: true, value });
      t.after(() => {
        if (original) Object.defineProperty(target, key, original);
        else Reflect.deleteProperty(target, key);
      });
    }

    function fakeHistoryDb(t: TestContext, transaction: (storeName: string) => object) {
      const request: { result: object; onsuccess?: () => void } = { result: { transaction } };
      stubProperty(t, globalThis, 'indexedDB', {
        open() {
          queueMicrotask(() => request.onsuccess?.());
          return request;
        },
      });
    }

    const coreAssets = ['first', 'second', 'third'].map((name) => ({ url: `/assets/${name}.js`, bytes: 12 }));
    const offlineManifest: PwaOfflineManifest = {
      version: 'abcd1234', coreCount: coreAssets.length, coreBytes: 36,
      coreAssets, characterCount: 0, characterBytes: 0, characterAssets: [],
    };

    function testCache(put: Cache['put']): CacheStorage {
      return { keys: async () => [], open: async () => ({ put, match: async () => undefined }) } as unknown as CacheStorage;
    }

    test('离线下载在没有 AbortSignal.any 时传递用户取消原因并停止请求', async (t) => {
      stubProperty(t, AbortSignal, 'any', undefined);
      stubProperty(t, AbortSignal.prototype, 'throwIfAborted', undefined);
      const user = new AbortController();
      const reason = new Error('user canceled');
      const fetched: string[] = [];
      let downloadSignal: AbortSignal | null | undefined;
      const cacheStorage = testCache(async () => assert.fail('Canceled response was cached'));
      const fetcher: typeof fetch = async (url, options) => {
        fetched.push(String(url));
        downloadSignal = options?.signal;
        user.abort(reason);
        return new Response('export {};', { headers: { 'content-type': 'text/javascript' } });
      };
      const options = { signal: user.signal, cacheStorage, fetcher, concurrency: 1 };
      const canceled = { downloaded: 0, skipped: 0, failed: 0 };
      assert.deepEqual(await downloadOfflinePack(offlineManifest, 'core', undefined, options), canceled);
      assert.deepEqual(await downloadOfflinePack(offlineManifest, 'core', undefined, options), canceled);
      assert.deepEqual(fetched, [coreAssets[0]!.url]);
      assert.equal(downloadSignal?.aborted, true);
      assert.equal(downloadSignal?.reason, reason);
      assert.equal(getEventListeners(user.signal, 'abort').length, 0);
    });

    test('离线下载配额用尽时中止其他工作循环并清理备用监听器', { timeout: 2000 }, async (t) => {
      stubProperty(t, AbortSignal, 'any', undefined);
      const user = new AbortController();
      const fetched: string[] = [];
      let inFlightAborted = false;
      const cacheStorage = testCache(async () => { throw new DOMException('quota full', 'QuotaExceededError'); });
      const result = await downloadOfflinePack(offlineManifest, 'core', undefined, {
        cacheStorage, signal: user.signal, concurrency: 2,
        fetcher: async (input, options) => {
          const url = String(input);
          fetched.push(url);
          if (url === coreAssets[0]!.url) {
            return new Response('export {};', { headers: { 'content-type': 'text/javascript' } });
          }
          assert.equal(getEventListeners(user.signal, 'abort').length, 1);
          return new Promise<Response>((_, reject) => {
            const signal = options?.signal;
            assert.ok(signal);
            signal.addEventListener('abort', () => {
              inFlightAborted = true;
              reject(signal.reason);
            }, { once: true });
          });
        },
      });
      assert.deepEqual(result, { downloaded: 0, skipped: 0, failed: 1 });
      assert.deepEqual(fetched, coreAssets.slice(0, 2).map(({ url }) => url));
      assert.equal(inFlightAborted, true);
      assert.equal(user.signal.aborted, false);
      assert.equal(getEventListeners(user.signal, 'abort').length, 0);
    });

    function mockModule(t: TestContext, parent: string, modules: Record<string, () => object>) {
      const bridge = `r3StorageHardening:${parent}`;
      const exports: Record<string, object> = {};
      stubProperty(t, globalThis, bridge, exports);
      const hook = registerHooks({
        resolve(specifier, context, next) {
          if (!context.parentURL?.endsWith(parent) || !Object.hasOwn(modules, specifier)) return next(specifier, context);
          const replacement = exports[specifier] = modules[specifier]!();
          const source = Object.keys(replacement).map((name) =>
            `export const ${name} = globalThis[${JSON.stringify(bridge)}][${JSON.stringify(specifier)}].${name};`,
          ).join('\n');
          return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
        },
      });
      t.after(() => hook.deregister());
    }

    test('IndexedDB 只读事务中止或出错时历史原盘读取结束', { timeout: 2000 }, async (t) => {
      for (const event of ['onabort', 'onerror'] as const) {
        await t.test(event, async (t) => {
          const tx: { onabort?: () => void; onerror?: () => void; objectStore(): object } = {
            objectStore: () => ({ get: () => ({}) }),
          };
          fakeHistoryDb(t, () => {
            queueMicrotask(() => tx[event]?.());
            return tx;
          });
          assert.equal(await getHistoryResultFromDb('result-id'), undefined);
        });
      }
    });

    test('恢复本地备份刷新历史缓存并通知当前窗口的设置订阅者', async (t) => {
      const storage = createMemoryStorage();
      const browser = new EventTarget();
      stubProperty(t, globalThis, 'localStorage', storage);
      stubProperty(t, globalThis, 'window', browser);
      const metadata = new Map<string, { id: string; method: string }>();
      fakeHistoryDb(t, (_stores, mode) => {
        const rows = new Map(metadata);
        const tx = {
          oncomplete() {},
          onabort() {},
          abort() { tx.onabort(); },
          objectStore: () => ({
            getAll() {
              const request: { result: unknown[]; onsuccess?: () => void } = { result: [...rows.values()] };
              queueMicrotask(() => {
                request.onsuccess?.();
                if (mode === 'readwrite') {
                  metadata.clear();
                  for (const [id, row] of rows) metadata.set(id, row);
                  tx.oncomplete();
                }
              });
              return request;
            },
            put(value: { id: string; method: string }) { rows.set(value.id, value); },
            delete(id: string) { rows.delete(id); },
          }),
        };
        return tx;
      });
      assert.deepEqual(await ensureDivinationHistoryReady(true), []);

      const events: string[] = [];
      for (const type of [GLOBAL_RULES_CHANGED_EVENT, EXTERNAL_AI_JUMP_CHANGED_EVENT, CASES_STORE_EVENT, HISTORY_RECORDS_EVENT]) {
        browser.addEventListener(type, () => events.push(type));
      }
      const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
        [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ id: 'restored', method: 'qimen' }]),
        [GLOBAL_RULES_STORAGE_KEY]: '{}',
        [EXTERNAL_AI_JUMP_STORAGE_KEY]: '{"enabled":false,"clients":[]}',
      })));
      assert.equal(summary.historyAdded, 1);
      assert.deepEqual(summary.failedItems, []);
      await new Promise<void>((resolve) => setImmediate(resolve));
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.deepEqual(loadDivinationRecords().map(({ id }) => id), ['restored']);
      assert.ok(events.includes(GLOBAL_RULES_CHANGED_EVENT));
      assert.ok(events.includes(EXTERNAL_AI_JUMP_STORAGE_KEY ? EXTERNAL_AI_JUMP_CHANGED_EVENT : EXTERNAL_AI_JUMP_CHANGED_EVENT));
      assert.ok(events.includes(CASES_STORE_EVENT));
      assert.ok(events.includes(HISTORY_RECORDS_EVENT));
    });

    test('户型图导出限制像素与最长边，延迟释放下载地址', async (t) => {
      const timers: Array<{ cleanup: () => void; delay: number }> = [];
      const drawn: Array<[number, number]> = [];
      const revoked = t.mock.method(URL, 'revokeObjectURL', () => {});
      let downloadClicks = 0;
      stubProperty(t, globalThis, 'window', {
        setTimeout: (cleanup: () => void, delay: number) => timers.push({ cleanup, delay }),
      });
      stubProperty(t, globalThis, 'document', {
        body: { appendChild() {} },
        createElement(tag: string) {
          if (tag === 'a') return { click() { downloadClicks++; }, remove() {} };
          assert.equal(tag, 'canvas');
          return {
            width: 0,
            height: 0,
            getContext: () => ({
              drawImage: (_image: unknown, _x: number, _y: number, width: number, height: number) => drawn.push([width, height]),
            }),
            toBlob(callback: (blob: Blob) => void) {
              assert.deepEqual(drawn.at(-1), [this.width, this.height]);
              callback(new Blob(['PNG']));
            },
          };
        },
      });
      type ExportOptions = Parameters<typeof exportFloorPlanCanvas>[0];
      for (const [naturalWidth, naturalHeight] of [[5712, 4284], [4096, 4096], [320, 240]]) {
        await exportFloorPlanCanvas({
          imageUrl: 'floor.png', profileName: 'Floor',
          floorPlan: {} as ExportOptions['floorPlan'],
          compassSvg: {} as SVGSVGElement, compassRotation: 0, markerReportMap: new Map(),
          loadImage: async () => ({ naturalWidth, naturalHeight }) as HTMLImageElement,
        });
        const [width, height] = drawn.at(-1)!;
        assert.ok(Math.max(width, height) <= 4096);
        assert.ok(width * height <= 16_000_000);
      }
      assert.deepEqual(drawn, [[4096, 3072], [4000, 4000], [320, 240]]);
      assert.equal(downloadClicks, 3);
      assert.equal(revoked.mock.callCount(), 0);
      assert.deepEqual(timers.map(({ delay }) => delay), [30_000, 30_000, 30_000]);
      for (const { cleanup } of timers) cleanup();
      assert.equal(revoked.mock.callCount(), 3);
    });

    function findElement<T>(node: ReactNode, select: (props: Record<string, unknown>) => T | undefined): T | undefined {
      if (Array.isArray(node)) {
        for (const child of node) {
          const match = findElement(child, select);
          if (match !== undefined) return match;
        }
      } else if (isValidElement<Record<string, unknown>>(node)) {
        return select(node.props) ?? findElement(node.props.children as ReactNode, select);
      }
      return undefined;
    }

    test('周易查询只发布最新响应，组件卸载后忽略异步错误', async (t) => {
      const state: unknown[] = [];
      const effects: Array<() => void> = [];
      const cleanups: Array<() => void> = [];
      const pending: Array<PromiseWithResolvers<unknown>> = [];
      let cursor = 0;
      let updates = 0;
      function useEffect(mount: () => void | (() => void)) {
        if (state.length > cursor++) return;
        effects.push(() => {
          const cleanup = mount();
          if (cleanup) cleanups.push(cleanup);
        });
        state.push(undefined);
      }
      mockModule(t, '/ZhouyiLookupPanel.tsx', {
        './shared/PageSchoolSettingsButton': () => ({ PageSchoolSettingsButton: () => null, useGlobalRules: () => DEFAULT_GLOBAL_RULES }),
        react: () => ({
          useRef<T>(initial: T) {
            const index = cursor++;
            if (index === state.length) state.push({ current: initial });
            return state[index];
          },
          useState<T>(initial: T | (() => T)) {
            const index = cursor++;
            if (index === state.length) state.push(typeof initial === 'function' ? (initial as () => T)() : initial);
            return [state[index], (value: T) => { updates++; state[index] = value; }];
          },
          useCallback: (callback: () => void) => callback,
          useEffect,
          useLayoutEffect: useEffect,
        }),
        '../../workers/calc-runner': () => ({
          runCalculateInBackground: () => {
            const request = Promise.withResolvers<unknown>();
            pending.push(request);
            return request.promise;
          },
        }),
      });
      const { ZhouyiLookupPanel } = await import('../../src/app/components/ZhouyiLookupPanel');
      const render = () => {
        cursor = 0;
        const view = ZhouyiLookupPanel({});
        for (const run of effects.splice(0)) run();
        return view;
      };
      const findQuery = (view: ReactNode) => findElement(view, (props) => props.variant === 'primary' ? props : undefined)!;
      const runQuery = findQuery(render()).onClick as () => void;
      assert.equal(pending.length, 1);
      runQuery();
      runQuery();
      assert.equal(pending.length, 3);

      pending[1]!.reject(new Error('stale error'));
      await Promise.resolve();
      assert.equal(findQuery(render()).disabled, true);
      pending[2]!.resolve({ prompt: { text: 'latest result' } });
      await Promise.resolve();
      assert.equal(findQuery(render()).disabled, false);
      pending[0]!.resolve({ prompt: { text: 'stale result' } });
      await Promise.resolve();
      assert.equal(findElement(render(), (props) => typeof props.text === 'string' ? props.text : undefined), 'latest result');

      runQuery();
      for (const cleanup of cleanups) cleanup();
      const updatesAtUnmount = updates;
      pending[3]!.reject(new Error('unmounted error'));
      await Promise.resolve();
      assert.equal(updates, updatesAtUnmount);
    });
  });
});

describe("card studios settings and offline", () => {
  function useStorage(t: TestContext, storage = createMemoryStorage()) {
    const browser = Object.assign(new EventTarget(), { localStorage: storage });
    setGlobal(t, 'window', browser);
    setGlobal(t, 'localStorage', storage);
    return { browser, storage };
  }

  function backup(items: Record<string, string>): string {
    return JSON.stringify({ format: BACKUP_FORMAT_TAG, schemaVersion: 1, items });
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  }

  test('新牌组可从牌卡分组和首页进入，牌背可用本地素材', () => {
    for (const method of ['ziwei-cards', 'yapai'] as const) {
      assert.equal(resolveDivinationTopTab(method), 'cards');
      assert.equal(DIVINATION_FLAT_ITEMS.find(({ id }) => id === method)?.group, 'cards');
      for (const catalog of [DIVINATION_CARDS_SUB_ITEMS, CUSTOM_SHORTCUT_CATALOG, HOME_INSTANT_CAST_CATALOG]) {
        assert.ok(catalog.some(({ id }) => id === method));
      }
      const markup = renderToStaticMarkup(createElement(CardBackTile, { deckTheme: method }));
      if (method === 'yapai') {
        assert.match(markup, /<img[^>]+src="\/cards\/yapai\/back\.webp"/);
        assert.match(markup, /alt="牙牌牌背"/);
      } else {
        assert.match(markup, /<svg/);
        assert.doesNotMatch(markup, /<img|<link|\bsrc=/);
      }
    }
  });

  test('首页一键起占将三种牌卡术数分发至各自引擎', async (t) => {
    useStorage(t);
    const opened: Parameters<HomeExecutionDeps['openResult']>[0][] = [];
    const deps: HomeExecutionDeps = {
      isCurrent: () => true,
      personalCases: [],
      homeInstantTimeStandard: 'beijing',
      homeInstantPlace: { displayName: '北京市', latitude: 39.9, longitude: 116.4 },
      openHomeTileWorkbench(id) { assert.fail(`未完成一键起占：${id}`); },
      setPreferredPersonalChartTab() {},
      setCurrentDivinationMethod() {},
      navigateToRoute() {},
      async openResult(result) { opened.push(result); },
    };
    const question = '事情如何发展？';
    const cases = [
      ['runes', { question, runes: { spread: 'three' } }],
      ['ziwei-cards', { question, ziweiCards: { spread: 'three' } }],
      ['yapai', { question, yapai: { spread: 'classic-three' } }],
    ] as const;
    for (const [method, expected] of cases) {
      await quickExecuteHomeTileAction(deps, method, ` ${question} `);
      const result = opened.at(-1);
      assert.equal(result?.activeMethod, method);
      assert.deepEqual(result?.initialPayload, expected);
      assert.equal((result?.initialResult as { method?: string })?.method, method);
    }
  });

  test('紫微牌仅在三张牌阵提交三才视角，逐张抽满后提交星牌字符串 ID', async () => {
    const form = {
      method: 'ziwei-cards',
      question: '事情如何发展？',
      timeMode: 'custom',
      customDate: '2026-08-24',
      customTime: '15:30',
      ziweiCardsSpread: 'three',
      ziweiCardsThreeMode: 'situation',
      ziweiCardsDeckScope: 'major',
      ziweiCardsEnableSihua: false,
      ziweiCardsDrawMode: 'interactive',
      ziweiCardsDrawnCards: [],
    } as DivinationFormStateSnapshot;
    assert.match(validateDivinationFormInput(form) ?? '', /全部 3 张牌/);
    const pending = ziweiCardsInput.parse(buildDivinationPayload(form));
    assert.equal(pending.divinationTime, '2026-08-24T15:30:00+08:00');
    assert.deepEqual(pending.ziweiCards, { spread: 'three', threeMode: 'situation', deckScope: 'major', enableSihua: false });
    assert.deepEqual(getZiweiCardsSpreadList('situation').find(({ id }) => id === 'three')?.positions, ['处境', '阻力', '建议']);

    const deck = await createShuffledZiweiCardsDeck({ deckScope: 'major' }, () => 0);
    assert.equal(deck.length, 14);
    assert.equal((await createShuffledZiweiCardsDeck({ deckScope: 'full' }, () => 0)).length, 28);
    for (let index = 0; index < 3; index += 1) {
      const { card } = await drawNext('ziwei-cards', 'three', form.ziweiCardsDrawnCards, undefined, {
        ziweiThreeMode: 'situation', ziweiDeckScope: 'major', preShuffledDeck: deck, pickIndex: index,
      });
      form.ziweiCardsDrawnCards.push(card);
    }
    assert.equal(validateDivinationFormInput(form), null);
    assert.deepEqual(form.ziweiCardsDrawnCards.map(({ position }) => position), ['处境', '阻力', '建议']);
    assert.deepEqual(ziweiCardsInput.parse(buildDivinationPayload(form)).ziweiCards, {
      ...pending.ziweiCards,
      manualCardIds: ['tianji', 'taiyang', 'wuqu'],
      selectionMode: 'interactive',
    });
    assert.deepEqual(ziweiCardsInput.parse(buildDivinationPayload({ ...form, ziweiCardsDrawMode: 'random' })).ziweiCards, {
      ...pending.ziweiCards,
      manualCardIds: ['tianji', 'taiyang', 'wuqu'],
      selectionMode: 'random',
    });
    assert.deepEqual(ziweiCardsInput.parse(buildDivinationPayload({
      ...form, ziweiCardsSpread: 'single', ziweiCardsDrawMode: 'manual',
      ziweiCardsDrawnCards: [{ id: 1, cardId: 'ziwei', name: '紫微', position: '核心' }],
    })).ziweiCards, {
      spread: 'single', deckScope: 'major', enableSihua: false, manualCardIds: ['ziwei'], selectionMode: 'manual',
    });
  });

  test('牙牌按牌阵校验抽取数量并保留数字 ID 与牌位顺序', async () => {
    const form = {
      method: 'yapai',
      question: '事情如何发展？',
      timeMode: 'current',
      liveNowDate: new Date('2026-08-24T07:30:00Z'),
      yapaiSpread: 'classic-three',
      yapaiDrawMode: 'interactive',
      yapaiDrawnCards: [],
    } as DivinationFormStateSnapshot;
    assert.match(validateDivinationFormInput(form) ?? '', /全部 9 张牌/);
    assert.deepEqual(yapaiInput.parse(buildDivinationPayload(form)).yapai, { spread: 'classic-three' });
    assert.deepEqual(YAPAI_SPREAD_LIST.map(({ id, cardCount }) => [id, cardCount]), [
      ['classic-three', 9], ['single-set', 3], ['pair', 2], ['classical-full', 96],
    ]);

    const deck = await createShuffledYapaiDeck(() => 0);
    assert.equal(deck.length, 32);
    for (let index = 0; index < 9; index += 1) {
      const { card } = await drawNext('yapai', 'classic-three', form.yapaiDrawnCards, undefined, {
        preShuffledDeck: deck, pickIndex: index,
      });
      form.yapaiDrawnCards.push(card);
    }
    assert.equal(validateDivinationFormInput(form), null);
    assert.deepEqual(form.yapaiDrawnCards.map(({ position }) => position), [
      '上副1', '上副2', '上副3', '中副1', '中副2', '中副3', '下副1', '下副2', '下副3',
    ]);
    assert.deepEqual(yapaiInput.parse(buildDivinationPayload(form)).yapai, {
      spread: 'classic-three', manualTileIds: [2, 3, 4, 5, 6, 7, 8, 9, 10], selectionMode: 'interactive',
    });
    assert.deepEqual(yapaiInput.parse(buildDivinationPayload({ ...form, yapaiDrawMode: 'random' })).yapai, {
      spread: 'classic-three', manualTileIds: [2, 3, 4, 5, 6, 7, 8, 9, 10], selectionMode: 'random',
    });
    assert.deepEqual(yapaiInput.parse(buildDivinationPayload({
      ...form, yapaiSpread: 'pair', yapaiDrawMode: 'manual', yapaiDrawnCards: form.yapaiDrawnCards.slice(0, 2),
    })).yapai, { spread: 'pair', manualTileIds: [2, 3], selectionMode: 'manual' });
  });

  test('跨源草稿清除密钥和模型，诊断使用校验后的草稿，末个方案可删除', async (t) => {
    const { storage } = useStorage(t);
    const saved = saveWebAiProfile({ baseUrl: 'https://first.example/v1', apiKey: 'key-A', model: 'model-A' });
    const draft = changeWebAiDraftBaseUrl(saved, 'https://FIRST.example:443/compatible/');
    assert.deepEqual(normalizeWebAiDraft(draft), {
      baseUrl: 'https://first.example/compatible', apiKey: 'key-A', model: 'model-A',
    });
    const changed = changeWebAiDraftBaseUrl(draft, ' https://second.example:444/v1/ ');
    assert.deepEqual(normalizeWebAiDraft(changed), {
      baseUrl: 'https://second.example:444/v1', apiKey: '', model: '',
    });
    assert.equal(changeWebAiDraftBaseUrl(draft, 'https://first.example@second.example').apiKey, '');
    assert.throws(() => normalizeWebAiDraft({ ...draft, baseUrl: 'https://first.example/?key=1' }));
    let requests = 0;
    await diagnoseWebAiConnection(changed, async (url, init) => {
      requests++;
      assert.equal(url, 'https://second.example:444/v1/models');
      assert.equal(new Headers(init?.headers).has('authorization'), false);
      return Response.json({ data: [{ id: 'model-B' }] });
    });
    assert.equal(requests, 1);
    assert.equal(readWebAiConfig().apiKey, 'key-A');

    storage.setItem(WEB_AI_STORAGE_KEYS.baseUrl, 'https://another.example/v1');
    assert.equal(readWebAiConfig().apiKey, '');
    writeWebAiConfig({ baseUrl: 'https://first.example/v1', apiKey: 'key-A', model: 'model-A' });
    assert.deepEqual(deleteWebAiProfile(saved.id), []);
    assert.deepEqual(readWebAiConfig(), { baseUrl: '', apiKey: '', model: '' });
    assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.activeProfileId), null);
    assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.credentials), null);
  });

  test('会话读取逐层剔除坏记录，按 ID 写入保留导入和其它标签页的会话', async (t) => {
    const { browser, storage } = useStorage(t);
    const a = createEmptyAgentSession();
    const b = createEmptyAgentSession();
    storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify([null, { id: 'bad' }, {
      ...a,
      messages: [null, {
        id: 'message', role: 'assistant', content: '已收内容', createdAt: a.createdAt, status: 'streaming',
        toolTraces: [null, { id: 4 }, {
          id: 'trace', name: 'calculate', label: '排盘', argsText: '{}', status: 'success',
          summary: { title: 13, tags: ['塔罗', 7], lines: null },
        }],
      }],
      apiHistory: [
        { role: 'tool', content: 'orphan', tool_call_id: 'missing' },
        { role: 'user', content: '问题' },
        { role: 'assistant', content: null, tool_calls: [{ id: 'incomplete', type: 'function', function: { name: 'calculate', arguments: '{}' } }] },
        { role: 'assistant', content: '完整回答' },
        { role: 'user', content: false },
      ],
    }]));
    const mounted = loadAgentSessions();
    assert.equal(mounted.length, 1);
    assert.equal(mounted[0].messages[0].status, 'stopped');
    assert.deepEqual(mounted[0].messages[0].toolTraces?.map((trace) => trace.summary?.tags), [['塔罗']]);
    assert.deepEqual(mounted[0].apiHistory.map(({ content }) => content), ['问题', '完整回答']);

    let updates = 0;
    const unsubscribe = onAgentSessionsChange(() => { updates++; });
    t.after(unsubscribe);
    const restored = await importLocalDataBackupAsync(backup({ [AGENT_SESSIONS_STORAGE_KEY]: JSON.stringify([b, b, { id: 'bad' }]) }));
    assert.equal(restored.chatSessionsAdded, 1);
    assert.deepEqual(restored.failedItems, [AGENT_SESSIONS_STORAGE_KEY]);
    assert.equal(updates, 1);
    browser.dispatchEvent(Object.assign(new Event('storage'), { key: AGENT_SESSIONS_STORAGE_KEY }));
    assert.equal(updates, 2);

    commitAgentSessions((current) => current.map((session) => session.id === mounted[0].id
      ? { ...session, title: '页面继续编辑' } : session));
    assert.deepEqual(loadAgentSessions().map(({ id }) => id), [a.id, b.id]);
    commitAgentSessions((current) => current.filter(({ id }) => id !== a.id));
    assert.deepEqual(loadAgentSessions().map(({ id }) => id), [b.id]);
    assert.equal(updates, 4);

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    assert.equal(commitAgentSessions(() => [{
      ...b,
      messages: [{ id: 'new', role: 'assistant', content: '', createdAt: b.createdAt, toolTraces: [
        { id: 'trace', name: 'calculate', label: '排盘', status: 'success', argsText: '{}', payload: cyclic },
      ] }],
    }]), null);
    assert.equal(loadAgentSessions()[0].messages.length, 0);
  });

  test('备份仅计实际保留的档案和对话，配额错误按数据键报告', async () => {
    const cases = 'mingyu.v2.personal.cases';
    const compatibility = 'mingyu.v2.compatibility.records';
    const history = 'mingyu.v2.history.records';
    const theme = 'mingyu-theme-mode';
    const storage = createMemoryStorage({}, key => {
      if ([compatibility, history, theme].includes(key)) throw new Error('quota');
    });
    storage.setItem(cases, JSON.stringify(Array.from({ length: 199 }, (_, id) => ({ id: String(id), year: 1990, month: 1, day: 1 }))));
    storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(Array.from({ length: 24 }, () => createEmptyAgentSession())));
    const summary = await importLocalDataBackupAsync(backup({
      [cases]: JSON.stringify([
        { id: 'a', year: 1990, month: 5, day: 15 },
        { id: 'b', year: 1992, month: 8, day: 12 },
      ]),
      [compatibility]: '[{"id":"c"}]',
      [AGENT_SESSIONS_STORAGE_KEY]: JSON.stringify([createEmptyAgentSession(), createEmptyAgentSession()]),
      [theme]: 'dark',
    }), storage);
    assert.equal(summary.personalCasesAdded, 1);
    assert.equal(summary.chatSessionsAdded, 1);
    assert.equal(summary.compatibilityAdded, 0);
    assert.equal(summary.historyAdded, 0);
    assert.equal(summary.settingsRestored, 0);
    assert.deepEqual(new Set(summary.failedItems), new Set([cases, compatibility, AGENT_SESSIONS_STORAGE_KEY, theme]));
    assert.equal(JSON.parse(storage.getItem(cases)!).length, 200);
    assert.equal(loadAgentSessions(storage).length, 25);
  });

  test('localStorage 中恢复的历史盘面在新增历史后仍可读取', async (t) => {
    const { storage } = useStorage(t);
    const history = 'mingyu.v2.history.records';
    const imported = { summary: { title: '原盘' }, data: { restored: true } };
    assert.equal((await importLocalDataBackupAsync(backup({
      [history]: JSON.stringify([{ id: 'restored-plot', method: 'tarot', result: imported }]),
    }))).historyAdded, 1);
    await saveDivinationRecord({ method: 'tarot', question: '新盘', inputJson: '{"new":true}', result: { data: { fresh: true } } });
    assert.equal(JSON.parse(storage.getItem(history)!)[1].id, 'restored-plot');
    assert.deepEqual(await loadDivinationRecordResult('restored-plot'), imported);
  });

  test('导入历史在同一 IndexedDB 事务提交写入与淘汰，中止不会更新镜像', async (t) => {
    const { storage } = useStorage(t);
    const history = 'mingyu.v2.history.records';
    const row = (id: string, updatedAt: string) => ({ id, method: 'tarot', createdAt: updatedAt, updatedAt });
    const meta = new Map(Array.from({ length: MAX_DIVINATION_RECORDS }, (_, index) => {
      const id = String(index);
      return [id, row(id, index ? '2024-01-01' : '2020-01-01')] as const;
    }));
    const results = new Map<string, unknown>([['0', { id: '0', result: 'old result' }]]);
    const operations: string[][] = [];
    let failDelete = true;

    const database = {
      close() {},
      transaction(stores: string[] | string, mode: string) {
        if (mode === 'readonly') {
          assert.equal(stores, HISTORY_META_STORE);
          return { objectStore: () => ({
            getAll() {
              const request = { result: [...meta.values()], onsuccess() {} };
              queueMicrotask(() => request.onsuccess());
              return request;
            },
          }) };
        }
        assert.deepEqual(stores, [HISTORY_META_STORE, HISTORY_RESULT_STORE]);
        assert.equal(mode, 'readwrite');
        const stagedMeta = new Map(meta);
        const stagedResults = new Map(results);
        const steps: string[] = [];
        operations.push(steps);
        let aborted = false;
        const tx = {
          oncomplete() {},
          onabort() {},
          abort() { aborted = true; tx.onabort(); },
          objectStore(name: string) {
            const rows = name === HISTORY_META_STORE ? stagedMeta : stagedResults as Map<string, { id: string }>;
            return {
              getAll() {
                const request = { result: [...rows.values()], onsuccess() {} };
                queueMicrotask(() => {
                  request.onsuccess();
                  if (aborted) return;
                  meta.clear();
                  for (const [id, value] of stagedMeta) meta.set(id, value);
                  results.clear();
                  for (const [id, value] of stagedResults) results.set(id, value);
                  tx.oncomplete();
                });
                return request;
              },
              put(value: ReturnType<typeof row>) { steps.push(`put:${name}`); rows.set(value.id, value); },
              delete(id: string) {
                steps.push(`delete:${name}`);
                if (failDelete && name === HISTORY_RESULT_STORE) throw new Error('abort transaction');
                rows.delete(id);
              },
            };
          },
        };
        return tx;
      },
    };
    setGlobal(t, 'indexedDB', {
      open() {
        const request = { onsuccess() {}, result: database };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
    });

    const data = backup({ [history]: JSON.stringify([
      { ...row('new', '2025-01-01'), result: { summary: { title: '新记录' }, data: { id: 'new' } } },
      row('too-old', '2019-01-01'),
    ]) });
    const preserved = await importLocalDataBackupAsync(data);
    assert.equal(preserved.historyAdded, 0);
    assert.equal(meta.size, MAX_DIVINATION_RECORDS);
    assert.equal(meta.has('new'), false);
    assert.equal(results.has('0'), true);

    meta.delete('4999');
    meta.set('0', { ...row('0', '2020-01-01') });
    const atomicData = backup({ [history]: JSON.stringify([
      { ...row('new', '2025-01-01'), result: { summary: { title: '新记录' }, data: { id: 'new' } } },
    ]) });
    const failed = await importLocalDataBackupAsync(atomicData);
    assert.equal(failed.historyAdded, 1);
    assert.equal(results.has('new'), true);
    assert.equal(meta.has('new'), true);
    assert.equal(storage.getItem(history), null);

    storage.removeItem(history);
    meta.delete('new');
    results.delete('new');
    const rolledBack = await (async () => {
      const { deleteDivinationRecord } = await import('../../src/web/workspace/cases-store');
      await deleteDivinationRecord('0');
      return results.has('0');
    })();
    assert.equal(rolledBack, true);
    assert.equal(storage.getItem(history), null);

    failDelete = false;
    const { deleteDivinationRecord } = await import('../../src/web/workspace/cases-store');
    await deleteDivinationRecord('0');
    assert.equal(results.has('0'), false);
    assert.ok(operations.at(-1)!.includes(`put:${HISTORY_META_STORE}`));
    assert.equal(Object.hasOwn(meta.get('0')!, 'tombstoned'), true);
    assert.ok(operations.at(-1)!.includes(`delete:${HISTORY_RESULT_STORE}`));
  });

  test('实时结果必须与当前盘面和提示词请求同时匹配', () => {
    const old = { boardSignature: 'board-1', calculationKey: 'question-1', result: { ok: true }, payload: { question: '旧问题' }, prompt: '旧提示词', question: '旧问题' };
    assert.equal(currentLiveDivinationSnapshot(old, 'board-1', 'question-1', true), old);
    assert.equal(currentLiveDivinationSnapshot(old, 'board-2', 'question-1', true), null);
    assert.equal(currentLiveDivinationSnapshot(old, 'board-1', 'question-2', true), null);
    assert.equal(currentLiveDivinationSnapshot(old, 'board-1', 'question-1', false), null);
  });

  test('取消范围扫描隔离迟到的 worker 消息，取消补抽立即结束定时等待', async (t) => {
    let worker: TestWorker;
    class TestWorker {
      request: { id: number } | undefined;
      onmessage?: (event: { data: unknown }) => void;
      terminated = false;
      constructor() { worker = this; }
      postMessage(request: { id: number }) { this.request = request; }
      terminate() { this.terminated = true; }
      send(type: string, extra: object) { this.onmessage?.({ data: { id: this.request?.id, type, ...extra } }); }
    }
    setGlobal(t, 'window', {});
    setGlobal(t, 'Worker', TestWorker);
    const scan = new AbortController();
    let progresses = 0;
    const result = runRangeScanInBackground('astrolabe-range', {}, { signal: scan.signal, onProgress: () => { progresses++; } });
    worker!.send('progress', { completed: 1, total: 10 });
    scan.abort();
    worker!.send('progress', { completed: 2, total: 10 });
    worker!.send('result', { result: 'stale' });
    await assert.rejects(result, { name: 'AbortError' });
    assert.equal(progresses, 1);
    assert.equal(worker!.terminated, true);

    const batch = new AbortController();
    const wait = waitForCardBatch(batch.signal, 30_000);
    batch.abort();
    await wait;
    await waitForCardBatch(batch.signal, 30_000);
  });

  test('全局设置读取和导入逐字段回退，合法值和旧版闰月设置保留', async (t) => {
    const { storage } = useStorage(t);
    const invalid = JSON.stringify({
      qimen: { juMethod: 'obsolete', feipanMode: 'all-fly' },
      ziwei: { fixLeap: false },
      astro: { houseSystem: 'unknown' },
      time: { defaultTimeStandard: 'invalid', defaultPlaceLongitude: 181, defaultPlaceLatitude: -40 },
      casting: { tarotReversalMode: 'wrong', tarotDeck: 'doujie' },
    });
    storage.setItem(GLOBAL_RULES_STORAGE_KEY, invalid);
    const expected = loadGlobalRules();
    assert.equal(expected.qimen.juMethod, DEFAULT_GLOBAL_RULES.qimen.juMethod);
    assert.equal(expected.qimen.feipanMode, 'all-fly');
    assert.equal(expected.ziwei.leapMonthMode, 'split-15');
    assert.equal('fixLeap' in expected.ziwei, false);
    assert.equal(expected.astro.houseSystem, 'placidus');
    assert.equal(expected.time.defaultTimeStandard, 'beijing');
    assert.equal(expected.time.defaultPlaceLongitude, DEFAULT_GLOBAL_RULES.time.defaultPlaceLongitude);
    assert.equal(expected.time.defaultPlaceLatitude, -40);
    assert.equal(expected.casting.tarotReversalMode, DEFAULT_GLOBAL_RULES.casting.tarotReversalMode);
    assert.equal('tarotDeck' in expected.casting, false);
    assert.equal((await importLocalDataBackupAsync(backup({ [GLOBAL_RULES_STORAGE_KEY]: invalid }))).settingsRestored, 1);
    assert.deepEqual(JSON.parse(storage.getItem(GLOBAL_RULES_STORAGE_KEY)!), expected);
  });

  function createCacheStorage(): CacheStorage {
    const buckets = new Map<string, Map<string, Response>>();
    const requestKey = (request: RequestInfo | URL) => request instanceof Request ? request.url : String(request);
    return {
      async open(name) {
        const bucket = buckets.get(name) ?? new Map<string, Response>();
        buckets.set(name, bucket);
        return {
          async put(request, response) { bucket.set(requestKey(request), response.clone()); },
          async match(request) { return bucket.get(requestKey(request))?.clone(); },
          async delete(request) { return bucket.delete(requestKey(request)); },
          async keys() { return [...bucket.keys()].map((url) => new Request(url)); },
        } as Cache;
      },
      async keys() { return [...buckets.keys()]; },
      async has(name) { return buckets.has(name); },
      async delete(name) { return buckets.delete(name); },
      async match(request) {
        for (const bucket of buckets.values()) {
          const response = bucket.get(requestKey(request));
          if (response) return response.clone();
        }
        return undefined;
      },
    };
  }

  const swOrigin = 'https://mingyu.example';

  const assetResponse = (body: string, mime: string, status = 200) =>
    new Response(body, { status, headers: { 'content-type': mime } });

  function serviceWorker(cacheStorage: CacheStorage, fetcher: typeof fetch, dataPrefixes: string[] = []) {
    const listeners = new Map<string, (event: Record<string, unknown>) => void>();
    vm.runInNewContext(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
      .replace('__MINGYU_SW_VERSION__', 'legacy01')
      .replace('__MINGYU_ASSET_ORIGIN__', 'https://assets.example')
      .replace("'__MINGYU_PRECACHE_ASSETS__'", "['/assets/current.js']")
      .replace("'__MINGYU_DATA_PREFIXES__'", JSON.stringify(dataPrefixes))
      .replace("'__MINGYU_CARD_BACKS__'", "['/cards/runes/back.webp']"), {
      self: {
        location: { origin: swOrigin },
        clients: { async claim() {} },
        addEventListener: (type: string, handler: (event: Record<string, unknown>) => void) => listeners.set(type, handler),
      },
      caches: cacheStorage, URL, Response, Headers, AbortController, fetch: fetcher, crypto: webcrypto, setTimeout, clearTimeout,
    });
    return {
      activate() {
        let pending!: Promise<unknown>;
        listeners.get('activate')!({ waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
        return pending;
      },
      install() {
        let pending!: Promise<unknown>;
        listeners.get('install')!({ waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
        return pending;
      },
      fetch(path: string, destination: string) {
        let pending!: Promise<Response>;
        listeners.get('fetch')!({
          request: { method: 'GET', url: new URL(path, swOrigin).href, mode: destination === 'document' ? 'navigate' : 'no-cors', destination },
          respondWith: (promise: Promise<Response>) => { pending = promise; },
        });
        assert.ok(pending);
        return pending;
      },
    };
  }

  test('PWA 只有预期的 waiting worker 接管确认后才刷新', async (t) => {
    const messages: unknown[] = [];
    const timers: Array<() => void> = [];
    let reloads = 0;
    const waiting = Object.assign(new EventTarget(), { state: 'installed', postMessage: (message: unknown) => messages.push(message) });
    const old = new EventTarget();
    const reg = Object.assign(new EventTarget(), { waiting });
    const service = Object.assign(new EventTarget(), { controller: old, register: async () => reg });
    const win = Object.assign(new EventTarget(), {
      location: { reload: () => { reloads++; } },
      setTimeout: (callback: () => void) => timers.push(callback),
    });
    setGlobal(t, 'window', win);
    setGlobal(t, 'document', Object.assign(new EventTarget(), { readyState: 'complete' }));
    setGlobal(t, 'navigator', { serviceWorker: service, onLine: false });
    initPwaLifecycle({ isProd: true });
    await Promise.resolve();
    applyPwaUpdate();
    assert.deepEqual(messages, [{ type: 'SKIP_WAITING' }]);
    service.dispatchEvent(new Event('controllerchange'));
    for (const callback of timers.splice(0)) callback();
    assert.equal(reloads, 0);
    service.controller = waiting;
    service.dispatchEvent(new Event('controllerchange'));
    service.dispatchEvent(new Event('controllerchange'));
    for (const callback of timers.splice(0)) callback();
    assert.equal(reloads, 1);
  });

  test('远程清单按源保存且晚到请求无法覆盖，冷启动从 SW 读取缓存资产', async (t) => {
    useStorage(t);
    const cdn = 'https://assets.example';
    const other = 'https://other-assets.example';
    setGlobal(t, 'navigator', { onLine: true, serviceWorker: { controller: {} } });
    setCustomAssetOriginOverride(cdn);
    t.after(() => setCustomAssetOriginOverride(null));
    const cacheStorage = createCacheStorage();
    const first = deferred<Response>();
    const logo = '/divination-themes/aurora/logo.webp';
    const card = '/divination-themes/aurora/cards/tarot/000.webp';
    const hash = (data: string) => createHash('sha256').update(data).digest('hex').slice(0, 20);
    const file = (path: string, body: string) => ({ path, bytes: body.length, hash: hash(body) });
    const manifest = (label: string, body: string) => ({
      version: 1,
      skins: [{ id: 'aurora', label, swatches: ['#abc', '#123456', '#fafafa'],
        tokens: { light: { '--accent': '#ff00ff', '--accent-soft': '#fff;color:red', '--font-sans': 'url(https://bad.example/)' } } }],
      packages: {
        'theme:aurora': { fingerprint: hash(label), bytes: body.length * 2, files: [
          file(logo, body), file('/divination-themes/aurora/../private.webp', body), file(card, body),
        ] },
      },
    });
    const slow = loadAssetManifest({ forceRefresh: true, fetcher: () => first.promise });
    const accepted = await loadAssetManifest({ forceRefresh: true, fetcher: async () => Response.json(manifest('最新', 'logo')) });
    first.resolve(Response.json(manifest('过期', 'old')));
    await slow;
    assert.equal(getRemoteSkins()[0].label, '最新');
    assert.deepEqual(getRemoteSkins()[0].tokens?.light, { '--accent': '#ff00ff' });
    assert.deepEqual(accepted?.packages['theme:aurora'].files.map(({ path }) => path), [logo, card]);
    assert.equal(await loadAssetManifest({ origin: 'http://assets.example' }), null);
    await loadAssetManifest({ origin: other, fetcher: async () => Response.json(manifest('其它源', 'else')) });
    assert.equal(getRemoteSkins()[0].label, '最新');

    const fetcher: typeof fetch = async (input) => assetResponse('logo', 'image/webp');
    assert.equal((await ensureAssetPackage('theme:aurora', { cacheStorage, fetcher })).downloaded, 2);
    const remoteBucket = await cacheStorage.open(ASSET_CACHE_NAME);
    assert.ok(await remoteBucket.match(`${cdn}${logo}?asset=${hash('logo')}`));
    await assert.rejects(ensureAssetPackage('theme:aurora', {
      cacheStorage: createCacheStorage(),
      fetcher: async () => assetResponse('fake', 'image/webp'),
    }), /校验失败/);
    setCustomAssetOriginOverride(other);
    assert.equal(getRemoteSkins()[0].label, '其它源');
    setCustomAssetOriginOverride(cdn);
    assert.equal(getRemoteSkins()[0].label, '最新');
    let network = 0;
    const worker = serviceWorker(cacheStorage, async () => { network++; throw new Error('offline'); });
    setGlobal(t, 'document', { documentElement: { getAttribute: (name: string) => (name === 'data-accent-theme' ? 'aurora' : null) } });
    const logoUrl = getSkinLogoUrl('aurora')!;
    const { getSkinTarotCardUrl } = await import('../../src/web/remote-assets');
    const cardUrl = getSkinTarotCardUrl('aurora', 0)!;
    assert.match(logoUrl, /^\/_mingyu\/remote-image\?/);
    assert.equal(await (await worker.fetch(logoUrl, 'image')).text(), 'logo');
    assert.equal(await (await worker.fetch(cardUrl, 'image')).text(), 'logo');
    assert.equal((await worker.fetch(cardUrl, 'script')).status, 404);
    assert.equal(network, 0);

    await warmAssetPackageInBackground('theme:missing', { cacheStorage, fetcher });
    await loadAssetManifest({ forceRefresh: true, fetcher: async () => Response.json({
      version: 1, packages: { 'theme:missing': {
        fingerprint: hash('retry'), bytes: 4, files: [file('/divination-themes/missing/logo.webp', 'logo')],
      } },
    }) });
    await warmAssetPackageInBackground('theme:missing', { cacheStorage, fetcher });
    assert.ok(await remoteBucket.match(`${cdn}/divination-themes/missing/logo.webp?asset=${hash('logo')}`));
  });

  test('品牌 HTML、浏览器配置和 API 文档采用同一解析，默认 OpenAPI 使用同源', (t) => {
    const brand = resolveBrandConfig({ VITE_APP_NAME: '甲<&"乙', VITE_APP_SLOGAN: '', VITE_APP_ORIGIN: 'https://brand.example/' });
    assert.equal(brand.appSlogan, '');
    assert.equal(brand.description, '甲<&"乙提供在线术数排盘与 AI 解读。');
    assert.equal(resolveApiOrigin('https://visited.example', brand), 'https://brand.example');
    assert.equal(resolveApiOrigin(undefined, { explicitAppOrigin: '' }), '/');
    assert.equal(resolveApiOrigin('https://visited.example', { explicitAppOrigin: '' }), 'https://visited.example');

    for (const [key, value] of Object.entries({
      VITE_APP_NAME: brand.appName, VITE_APP_FULL_NAME: brand.appFullName, VITE_APP_SLOGAN: '', VITE_APP_ORIGIN: brand.explicitAppOrigin,
    })) {
      const original = process.env[key];
      process.env[key] = value;
      t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
    }
    const config = viteConfig({ command: 'build', mode: 'production' });
    const plugin = config.plugins.find((item) => item && 'name' in item && item.name === 'mingyu-brand-config');
    assert.ok(plugin && typeof plugin.transformIndexHtml === 'function');
    const index = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    const html = plugin.transformIndexHtml(index);
    assert.match(html, /<title>甲&lt;&amp;"乙<\/title>/);
    assert.match(html, /content="甲&lt;&amp;&quot;乙提供在线术数排盘与 AI 解读。"/);
    const runtime = JSON.parse(config.define.__MINGYU_BRAND_CONFIG__);
    assert.equal(runtime.description, brand.description);
    assert.equal(runtime.explicitAppOrigin, brand.explicitAppOrigin);

    const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
    const api = generateOpenApiDocument(resolveApiOrigin(undefined, runtime));
    assert.equal(api.info.version, packageJson.version);
    assert.equal(api.servers[0].url, 'https://brand.example');
    const sameOrigin = generateOpenApiDocument().servers[0].url;
    assert.equal(sameOrigin, '/');
    assert.deepEqual(api.security, [{}, { bearerAuth: [] }]);
    for (const path of ['/api/health', '/api/methods', '/api/schema', '/api/prompts'] as const) {
      assert.ok(api.paths[path].get.responses['401']);
    }
    const md = generateApiDocsMarkdown(api.servers[0].url);
    assert.match(md, /https:\/\/brand\.example\/openapi\.json/);
    assert.match(md, new RegExp(`全部 ${methodIds.length} 种术数方法`));
    assert.match(md, /"full" \\\| "compact"/);
    assert.doesNotMatch(md, /your-mingyu-domain\.example|全量 42/);
    const brandedDocs = generateApiDocsHtml(api.servers[0].url);
    const sameOriginDocs = generateApiDocsHtml(sameOrigin);
    assert.match(brandedDocs, /data-configured-origin="https:\/\/brand\.example"/);
    assert.match(sameOriginDocs, /data-configured-origin="">\/<\/code>/);
    for (const docs of [brandedDocs, sameOriginDocs]) {
      const scripts = [...docs.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
      assert.deepEqual(scripts.map(([, attributes]) => attributes), [
        ' id="raw-markdown-data" type="application/json"',
        ' defer src="/api-docs/app.js"',
      ]);
      assert.equal(scripts[1][2], '');
    }
  });
});
