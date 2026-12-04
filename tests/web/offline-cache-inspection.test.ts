import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { downloadOfflinePack, inspectOfflinePackStatus, type PwaOfflineManifest } from '../../src/lib/pwa';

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
