import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { setGlobal, installStorage } from '../fixtures/browser';
import {
  resetFaviconSyncStateForTests,
  syncDocumentFavicon,
} from '../../src/app/theme-favicon';
import {
  loadAssetManifest,
  setCustomAssetOriginOverride,
} from '../../src/web/remote-assets';
import {
  MAX_DIVINATION_RECORDS,
  saveDivinationRecord,
  exportAllDivinationRecordsForBackup,
} from '../../src/web/workspace/cases-store';
import {
  DIVINATION_RECORDS_STORAGE_KEY,
  decodePersonalCase,
} from '../../src/web/workspace/case-codec';
import {
  canonicalHistoryInput,
  matchesHistoryIdentity,
  planDivinationImport,
} from '../../src/web/workspace/divination-codec';
import { foldLegacyPersonalCaseKeys } from '../../src/web/workspace/cases-legacy-fold';

describe('audit regressions: workspace history and codecs', () => {
  test('pin-safe history dedup preserves pinned/other-case/annotated records and evicts unpinned first', async (t) => {
    const storage = installStorage(t);
    setGlobal(t, 'indexedDB', undefined);

    const baseResult = { data: { cards: ['太阳'] } };
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([{
      id: 'rec_old',
      type: 'divination',
      method: 'tarot',
      methodLabel: '塔罗',
      question: '事业走向',
      inputJson: '{"question":"事业走向"}',
      caseId: 'case_A',
      pinned: true,
      supplementaryInfo: '已升职',
      result: baseResult,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }]));

    await saveDivinationRecord({
      id: 'rec_new',
      method: 'tarot',
      question: '事业走向',
      inputJson: '{"question":"事业走向"}',
      caseId: 'case_B',
      result: baseResult,
    });
    const afterDedup = await exportAllDivinationRecordsForBackup(storage);
    assert.equal(afterDedup.length, 2);
    const oldRow = afterDedup.find((row) => row.id === 'rec_old');
    assert.equal(oldRow?.pinned, true);
    assert.equal(oldRow?.caseId, 'case_A');
    assert.equal(oldRow?.supplementaryInfo, '已升职');

    // Fill to MAX_DIVINATION_RECORDS with oldest row pinned
    const fullRows = Array.from({ length: MAX_DIVINATION_RECORDS }, (_, idx) => ({
      id: `r_${idx}`,
      type: 'divination',
      method: 'tarot',
      methodLabel: '塔罗',
      question: `问题 ${idx}`,
      inputJson: `{"i":${idx}}`,
      pinned: idx === MAX_DIVINATION_RECORDS - 1,
      result: baseResult,
      createdAt: new Date(Date.UTC(2025, 0, 1) + (MAX_DIVINATION_RECORDS - idx) * 60_000).toISOString(),
      updatedAt: new Date(Date.UTC(2025, 0, 1) + (MAX_DIVINATION_RECORDS - idx) * 60_000).toISOString(),
    }));
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(fullRows));
    await saveDivinationRecord({
      id: 'r_overflow',
      method: 'tarot',
      question: '新问题',
      inputJson: '{"i":"overflow"}',
      result: baseResult,
    });
    const afterEvict = await exportAllDivinationRecordsForBackup(storage);
    assert.equal(afterEvict.length, MAX_DIVINATION_RECORDS);
    assert.ok(afterEvict.some((row) => row.id === `r_${MAX_DIVINATION_RECORDS - 1}` && row.pinned));
  });

  test('divination-codec canonicalizes non-object JSON, normalizes empty caseId, and skips conflict independentDraw mutation', () => {
    assert.equal(canonicalHistoryInput('[1, 2, 3]'), '[1,2,3]');
    assert.equal(canonicalHistoryInput('"hello"'), '"hello"');
    assert.equal(canonicalHistoryInput('{bad'), undefined);

    const base = {
      id: 'x1',
      type: 'divination' as const,
      method: 'tarot',
      methodLabel: '塔罗',
      question: 'q',
      inputJson: '[1, 2]',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    };
    assert.equal(matchesHistoryIdentity({ ...base, caseId: '' }, { ...base, caseId: null }), true);
    assert.equal(matchesHistoryIdentity({ ...base, inputJson: '[1,2]' }, base), true);

    const plan = planDivinationImport(
      [base],
      new Set([base.id]),
      [{ meta: { ...base, independentDraw: true }, fullResult: { data: { cards: ['月亮'] } } }],
      new Set(),
      new Map([[base.id, { data: { cards: ['太阳'] } }]]),
    );
    assert.equal(plan.conflicts, 1);
    assert.equal(plan.entries.length, 0);
    assert.equal(plan.result[0]?.independentDraw, undefined);
  });

  test('cases-legacy-fold detects legacy keys added after removing an unrelated key at the same length', (t) => {
    const storage = installStorage(t);
    storage.setItem('mingyu.v2.personalCases', '[]');
    storage.setItem('unrelated', '1');
    assert.equal(foldLegacyPersonalCaseKeys([], storage).rows.length, 0);

    storage.removeItem('unrelated');
    storage.setItem('mingyu.v2.personalCase:c1', JSON.stringify({
      id: 'c1',
      name: '测试档案',
      calendar: 'solar',
      year: '1995',
      month: '5',
      day: '10',
      gender: 'male',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }));
    assert.equal(storage.length, 2);
    const folded = foldLegacyPersonalCaseKeys([], storage);
    assert.equal(folded.rows.length, 1);
    assert.deepEqual(folded.legacyKeys, ['mingyu.v2.personalCase:c1']);
  });

  test('case-codec accepts timeReverseBirthRange: null in strict mode and drops invalid v1 timeZoneId in tolerant mode', () => {
    const strictRow = {
      id: 'p1',
      name: '甲',
      calendar: 'solar',
      year: '1995',
      month: '5',
      day: '10',
      gender: 'male',
      timeReverseBirthRange: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    assert.ok(decodePersonalCase(strictRow, true));

    const v1BadTz = {
      caseVersion: 1,
      id: 'p2',
      name: '乙',
      input: { year: 1995, month: 5, day: 10, timeZoneId: 'Mars/Olympus' },
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    assert.equal(decodePersonalCase(v1BadTz, true), null);
    const tolerant = decodePersonalCase(v1BadTz, false);
    assert.ok(tolerant);
    assert.equal(tolerant?.timeZoneId, undefined);
  });
});

describe('audit regressions: pwa, cache bounds, and release ci symmetry', () => {
  test('service worker caps REMOTE_IMAGE_CACHE at 128 entries and MEDIA_CACHE at 256 without trimming REMOTE_ASSET_CACHE', async () => {
    const VERSION = 'v-audit-bounds';
    const ORIGIN = 'https://mingyu.test';
    const MEDIA = `mingyu-v2-media-${VERSION}`;
    const REMOTE_PACK = 'mingyu-remote-assets-v1';
    const REMOTE_IMAGES = 'mingyu-remote-images-v1';
    const workerCode = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
      .replace('__MINGYU_SW_VERSION__', VERSION)
      .replace('__MINGYU_ASSET_ORIGIN__', 'https://assets.example');
    const bytes = 'test webp bytes';
    const hash = createHash('sha256').update(bytes).digest('hex');

    const buckets = new Map<string, Map<string, Response>>();
    const listeners = new Map<string, (event: any) => void>();
    const cacheKey = (request: string | Request) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
    const ensureBucket = (name: string) => {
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
        clients: { claim: async () => {}, matchAll: async () => [] },
        skipWaiting: async () => {},
      },
      caches: {
        keys: async () => [...buckets.keys()],
        delete: async (name: string) => buckets.delete(name),
        match: async (request: string | Request, { cacheName }: { cacheName: string }) =>
          buckets.get(cacheName)?.get(cacheKey(request))?.clone(),
        open: async (name: string) => {
          const entries = ensureBucket(name);
          return {
            match: async (request: string | Request) => entries.get(cacheKey(request))?.clone(),
            put: async (request: string | Request, response: Response) => { entries.set(cacheKey(request), response); },
            delete: async (request: string | Request) => entries.delete(cacheKey(request)),
            keys: async () => Array.from(entries.keys(), (url) => ({ url })),
          };
        },
      },
      fetch: async () => new Response(bytes, { status: 200, headers: { 'content-type': 'image/webp' } }),
      AbortController, Headers, Response, URL, crypto: webcrypto, setTimeout, clearTimeout, console,
    }, { filename: 'sw.js' });

    const swFetch = async (path: string, init: { destination?: string; mode?: string; cache?: string } = {}) => {
      let promise: Promise<Response> | undefined;
      listeners.get('fetch')!({
        request: {
          url: new URL(path, ORIGIN).href,
          method: 'GET',
          destination: init.destination ?? '',
          mode: init.mode ?? 'cors',
          cache: init.cache ?? 'default',
        },
        respondWith: (value: Promise<Response>) => { promise = value; },
      });
      return promise ? await promise : undefined;
    };

    const remotePack = ensureBucket(REMOTE_PACK);
    const remoteImages = ensureBucket(REMOTE_IMAGES);
    for (let index = 0; index < 140; index++) {
      const source = `https://assets.example/divination-themes/jade/cards/tarot/${index}.webp?asset=${hash}`;
      remotePack.set(cacheKey(source), new Response(bytes, { status: 200, headers: { 'content-type': 'image/webp' } }));
      remoteImages.set(cacheKey(source), new Response(bytes, { status: 200, headers: { 'content-type': 'image/webp' } }));
    }
    const latestRemote = `https://assets.example/divination-themes/jade/cards/tarot/latest.webp?asset=${hash}`;
    const remoteRes = await swFetch(`/_mingyu/remote-image?src=${encodeURIComponent(latestRemote)}`, { destination: 'image' });
    assert.equal(remoteRes?.status, 200);
    assert.equal(remotePack.size, 140);
    assert.equal(remoteImages.size, 128);
    assert.equal(remoteImages.has(cacheKey(latestRemote)), true);

    for (let index = 0; index <= 256; index++) {
      const res = await swFetch(`/cards/tarot/${index}.webp`);
      assert.equal(res?.status, 200);
    }
    assert.equal(buckets.get(MEDIA)?.size, 256);
    assert.equal(buckets.get(MEDIA)?.has(cacheKey('/cards/tarot/0.webp')), false);
    assert.equal(buckets.get(MEDIA)?.has(cacheKey('/cards/tarot/256.webp')), true);
  });

  test('initPwaLifecycle sends PRUNE_OBSOLETE_CACHES on visible visibilitychange and pagehide', async (t) => {
    const messages: unknown[] = [];
    const sw = Object.assign(new EventTarget(), {
      controller: { postMessage: (msg: unknown) => { messages.push(msg); } },
      register: async () => Object.assign(new EventTarget(), {
        waiting: null,
        installing: null,
        update: async () => {},
      }),
    });
    const media = Object.assign(new EventTarget(), { matches: false });
    const win = Object.assign(new EventTarget(), {
      matchMedia: () => media,
      location: { reload: () => {} },
      setTimeout,
      clearTimeout,
    });
    let visibilityState: DocumentVisibilityState = 'hidden';
    const doc = Object.assign(new EventTarget(), { readyState: 'complete' });
    Object.defineProperty(doc, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    });
    setGlobal(t, 'window', win);
    setGlobal(t, 'document', doc);
    setGlobal(t, 'navigator', { serviceWorker: sw, onLine: true });

    const pwa = await import('../../src/lib/pwa.ts?prune-lifecycle');
    pwa.initPwaLifecycle({ isProd: true });
    await new Promise(setImmediate);
    messages.length = 0;

    visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(messages, []);

    visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(messages, [{ type: 'PRUNE_OBSOLETE_CACHES' }]);

    messages.length = 0;
    win.dispatchEvent(new Event('pagehide'));
    assert.deepEqual(messages, [{ type: 'PRUNE_OBSOLETE_CACHES', leaving: true }]);
  });

  test('theme-favicon caps verifiedSkinFaviconUrls at 64 entries with LRU eviction', async (t) => {
    t.after(() => {
      setCustomAssetOriginOverride(null);
      resetFaviconSyncStateForTests();
    });
    setGlobal(t, 'navigator', { serviceWorker: { controller: {} } });

    const ids = Array.from({ length: 65 }, (_, index) => `skin-${index}`);
    const hash = 'a'.repeat(20);
    const loadManifestFor = (subset: string[]) => loadAssetManifest({
      forceRefresh: true,
      fetcher: async () => Response.json({
        version: 1,
        packages: Object.fromEntries(subset.map((id) => [`theme:${id}`, {
          fingerprint: hash,
          files: [{ path: `/divination-themes/${id}/logo.webp`, hash, bytes: 1 }],
        }])),
      }),
    });
    setCustomAssetOriginOverride('https://assets.example.com');
    await loadManifestFor(ids.slice(0, 64));

    const createLink = () => {
      const attrs = new Map<string, string>();
      return {
        getAttribute: (name: string) => attrs.get(name) ?? null,
        setAttribute: (name: string, value: string) => { attrs.set(name, value); },
        remove: () => {},
      };
    };
    const doc = {
      head: {
        querySelectorAll: () => [],
        insertBefore: () => {},
        appendChild: () => {},
      },
      documentElement: {},
      createElement: () => createLink(),
    } as unknown as Document;

    const loads: string[] = [];
    const preloadImage = async (url: string) => {
      loads.push(url);
      return true;
    };
    const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

    for (let index = 0; index < 64; index++) {
      syncDocumentFavicon(ids[index]!, { doc, preloadImage });
      await flush();
    }
    assert.equal(loads.length, 64);

    // Refresh skin-0 so skin-1 becomes the oldest entry.
    syncDocumentFavicon(ids[0]!, { doc, preloadImage });
    assert.equal(loads.length, 64);

    // Adding skin-64 (via refreshed manifest within MAX_PACKAGE_COUNT=64) evicts skin-1 while keeping skin-0 cached.
    await loadManifestFor([ids[0]!, ids[1]!, ids[64]!]);
    syncDocumentFavicon(ids[64]!, { doc, preloadImage });
    await flush();
    assert.equal(loads.length, 65);

    syncDocumentFavicon(ids[0]!, { doc, preloadImage });
    assert.equal(loads.length, 65);

    syncDocumentFavicon(ids[1]!, { doc, preloadImage });
    await flush();
    assert.equal(loads.length, 66);
  });

  test('qizheng-period-data caps browserShards at 16 settled LRU entries without evicting in-flight shards', async (t) => {
    const periodModel = { coarse: 0, node: Buffer.alloc(15).toString('base64'), stations: '', ingresses: '' };
    const validShard = {
      years: {
        2026: { start: 0, end: 1, planets: Buffer.alloc(72).toString('base64'), true: periodModel, mean: periodModel },
      },
    };
    const fetches: string[] = [];
    const deferred = new Map<string, () => void>();
    let holdFetches = false;

    t.mock.method(globalThis, 'fetch', async (url: string) => {
      const name = String(url).split('/').at(-1)!;
      fetches.push(name);
      if (holdFetches) {
        await new Promise<void>((resolve) => { deferred.set(name, resolve); });
      }
      return Response.json(validShard);
    });

    const { browserQizhengPeriodDataset } = await import('../../src/data/loaders/qizheng-period-data.ts?shard-bounds');

    // Fill 16 settled entries, refresh shard-0, then add shard-16 to evict shard-1 (not shard-0).
    for (let index = 0; index < 16; index++) {
      await browserQizhengPeriodDataset(`shard-lru-${index}`);
    }
    assert.equal(fetches.length, 16);

    await browserQizhengPeriodDataset('shard-lru-0');
    assert.equal(fetches.length, 16);

    await browserQizhengPeriodDataset('shard-lru-16');
    assert.equal(fetches.length, 17);

    await browserQizhengPeriodDataset('shard-lru-0');
    assert.equal(fetches.length, 17);

    await browserQizhengPeriodDataset('shard-lru-1');
    assert.equal(fetches.length, 18);

    // Hold 17 concurrent in-flight loads; none should be evicted while pending.
    holdFetches = true;
    const inflight = Array.from({ length: 17 }, (_, index) => browserQizhengPeriodDataset(`shard-flight-${index}`));
    assert.equal(deferred.size, 17);
    assert.equal(await Promise.race([
      browserQizhengPeriodDataset('shard-flight-0').then(() => 'resolved'),
      Promise.resolve('pending'),
    ]), 'pending');
    assert.equal(fetches.filter((name) => name === 'shard-flight-0.json').length, 1);

    for (const resolve of deferred.values()) resolve();
    await Promise.all(inflight);
    holdFetches = false;

    // After settling back to 16 entries, the oldest settled shard (shard-flight-0) was evicted.
    await browserQizhengPeriodDataset('shard-flight-16');
    assert.equal(fetches.filter((name) => name === 'shard-flight-16.json').length, 1);
    await browserQizhengPeriodDataset('shard-flight-0');
    assert.equal(fetches.filter((name) => name === 'shard-flight-0.json').length, 2);
  });

  test('release workflow checks delivery profile for both standalone CLI and packaged Skill CLI', () => {
    const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
    assert.match(workflow, /node scripts\/check-delivery-profile\.mjs "\$artifacts\/mingyu\.mjs" "\$extracted\/mcp"/);
    assert.match(workflow, /node scripts\/check-delivery-profile\.mjs "\$extracted\/skill\/mingyu\/scripts\/mingyu\.mjs" "\$extracted\/mcp"/);
  });
});
