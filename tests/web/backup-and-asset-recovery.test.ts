import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';

import { LunarYear } from 'tyme4ts';
import { BUILTIN_AI_BASE_URL } from '../../src/ai';
import { bindStreamingChartReading, type ChartReadingFrame } from '../../src/app/components/shared/useStreamingChartReading';
import {
  commitHouseProfilesStore, createDefaultFloorPlan, createDefaultHouseProfile, loadFloorPlanImageBlob,
  loadHouseProfilesStore, PROFILES_STORAGE_KEY, saveFloorPlanImageBlob, subscribeHouseProfilesStore, updateHouseProfile,
  type HouseProfile,
} from '../../src/app/components/fengshui/fengshui-store';

import { ASSET_CACHE_NAME, deleteCachedPackage, ensureAssetPackage, warmAssetPackageInBackground } from '../../src/web/remote-assets';
import { lunarBirthMonthLength } from '../../src/systems/lunar-birth-date';

import { getPersonalCaseById, PersonalCaseConflictError, savePersonalCase, savePersonalCaseDrafts, withCaseRecordsWriteLock } from '../../src/web/workspace/cases-store';
import { buildLocalDataBackupAsync, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { validateFloorPlanImage } from '../../src/web/workspace/floor-plan-backup';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';

import { setBuiltinAiToken, setWebAiMode, WEB_AI_STORAGE_KEYS, WebAiModeChangedError } from '../../src/web/web-ai';

function replaceGlobal(t: TestContext, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(() => original ? Object.defineProperty(globalThis, key, original) : Reflect.deleteProperty(globalThis, key));
}

function lockManager() {
  const queues = new Map<string, Promise<unknown>>();
  return {
    request<T>(name: string, options: unknown, callback?: () => T): Promise<T> {
      const work = callback ?? options as () => T;
      const current = (queues.get(name) ?? Promise.resolve()).then(work);
      queues.set(name, current.catch(() => {}));
      return current;
    },
  };
}

function browser(t: TestContext) {
  const rows = new Map<string, string>();
  const storage: Storage = {
    get length() { return rows.size; },
    getItem: (key) => rows.get(key) ?? null,
    key: (index) => [...rows.keys()][index] ?? null,
    setItem: (key, value) => { rows.set(key, value); },
    removeItem: (key) => { rows.delete(key); },
    clear: () => rows.clear(),
  };
  const locks = lockManager();
  const window = Object.assign(new EventTarget(), { localStorage: storage, navigator: { locks } });
  const emitStorage = (key: string) => window.dispatchEvent(Object.assign(new Event('storage'), { key }));
  replaceGlobal(t, 'window', window);
  replaceGlobal(t, 'localStorage', storage);
  replaceGlobal(t, 'navigator', window.navigator);
  replaceGlobal(t, 'indexedDB', undefined);
  return { storage, emitStorage, locks };
}

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWfoAAAAASUVORK5CYII=', 'base64');

function floorPlanDb(t: TestContext) {
  const rows = new Map<string, unknown>();
  const request = (result: unknown) => {
    const request = { result, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  };
  replaceGlobal(t, 'createImageBitmap', async (blob: Blob) => {
    if (!Buffer.from(await blob.arrayBuffer()).equals(png)) throw new Error('decode failed');
    return { width: 1, height: 1, close() {} };
  });
  replaceGlobal(t, 'indexedDB', {
    open() {
      return request({
        close() {},
        transaction() {
          const tx = {
            oncomplete() {},
            objectStore: () => ({
              get: (key: string) => request(rows.get(key)),
              getAll: () => request([]),
              put: (value: unknown, key: string) => { rows.set(key, value); return request(key); },
              delete: (key: string) => { rows.delete(key); return request(undefined); },
            }),
          };
          setImmediate(() => tx.oncomplete());
          return tx;
        },
      });
    },
  });
  return rows;
}

const plan = (id: string, imageId?: string) => createDefaultHouseProfile({
  id,
  floorPlan: { ...createDefaultFloorPlan(), imageId, imageName: imageId ? 'plan.png' : '' },
});

function planSettings(...profiles: HouseProfile[]) {
  return JSON.stringify({ version: 1, activeId: profiles[0]!.id, profiles });
}

const planBackup = (...profiles: HouseProfile[]) => encodeBackupPayload({ [PROFILES_STORAGE_KEY]: planSettings(...profiles) });
const pngBlob = () => new Blob([png], { type: 'image/png' });

test('house edits queued during a restore reread profiles by ID and both settings events refresh the view', async (t) => {
  const { storage, emitStorage } = browser(t);
  floorPlanDb(t);
  const openProfile = plan('already-open');
  storage.setItem(PROFILES_STORAGE_KEY, planSettings(openProfile));
  const observed: string[][] = [];
  const unsubscribe = subscribeHouseProfilesStore((store) => observed.push(store.profiles.map(({ id }) => id)));
  try {
    const restoring = importLocalDataBackupAsync(JSON.stringify(planBackup(plan('incoming'))));
    const saving = commitHouseProfilesStore((live) => updateHouseProfile(live, openProfile.id, (profile) => ({
      ...profile, notes: 'Edited with the previous workbench still open',
    })));
    assert.deepEqual((await restoring).failedItems, []);
    assert.ok(await saving);
    const stored = loadHouseProfilesStore();
    assert.deepEqual(stored.profiles.map(({ id }) => id), [openProfile.id, 'incoming']);
    assert.match(stored.profiles[0]!.notes, /previous workbench/);
    assert.deepEqual(observed, [[openProfile.id, 'incoming']]);

    storage.setItem(PROFILES_STORAGE_KEY, planSettings(...stored.profiles, plan('other-tab')));
    emitStorage('unrelated');
    assert.equal(observed.length, 1);
    emitStorage(PROFILES_STORAGE_KEY);
    assert.deepEqual(observed.at(-1), [openProfile.id, 'incoming', 'other-tab']);
  } finally {
    unsubscribe();
  }
});

test('complete backups repair missing and undecodable blobs while retaining local plan edits', async (t) => {
  const { storage } = browser(t);
  const images = floorPlanDb(t);
  const profiles = [plan('missing', 'missing-image'), plan('corrupt', 'corrupt-image')];
  storage.setItem(PROFILES_STORAGE_KEY, planSettings(...profiles));
  await saveFloorPlanImageBlob('missing-image', pngBlob());
  await saveFloorPlanImageBlob('corrupt-image', pngBlob());
  const backup = await buildLocalDataBackupAsync();
  assert.deepEqual(backup.floorPlanImages?.map(({ profileId }) => profileId), ['missing', 'corrupt']);
  images.delete('profile:missing-image');
  images.set('profile:corrupt-image', new Blob([png.subarray(0, 8)], { type: 'image/png' }));
  storage.setItem(PROFILES_STORAGE_KEY, planSettings(...profiles.map((profile) => ({ ...profile, notes: 'local edits' }))));

  const report = await importLocalDataBackupAsync(JSON.stringify(backup));
  assert.equal(report.floorPlanImagesMissing, 0);
  for (const profile of loadHouseProfilesStore().profiles) {
    const { imageId } = profile.floorPlan;
    assert.ok(imageId);
    assert.notEqual(imageId, profile.id + '-image');
    assert.equal(profile.notes, 'local edits');
    assert.deepEqual(Buffer.from(await (await loadFloorPlanImageBlob(imageId))!.arrayBuffer()), png);
  }
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup))).floorPlanImagesMissing, 0);
  assert.equal(images.size, 2);
});

test('import binds attachments to the owning plan and never claims a local image by an incoming key', async (t) => {
  const { storage } = browser(t);
  floorPlanDb(t);
  const existing = plan('owner', 'shared-key');
  storage.setItem(PROFILES_STORAGE_KEY, planSettings(existing));
  await saveFloorPlanImageBlob('shared-key', pngBlob());
  const suspect = plan('new', 'shared-key');
  const other = plan('other', 'shared-key');
  const attachment = { imageId: 'shared-key', mime: 'image/png', base64: png.toString('base64') };
  const report = await importLocalDataBackupAsync(JSON.stringify({
    ...planBackup(suspect, other),
    floorPlanImages: [{ ...attachment }, { ...attachment, profileId: 'new' }],
  }));
  assert.equal(report.floorPlanImagesMissing, 1);
  const store = loadHouseProfilesStore();
  assert.equal(store.profiles.find(({ id }) => id === 'other')?.floorPlan.imageId, '');
  const newImage = store.profiles.find(({ id }) => id === 'new')?.floorPlan.imageId;
  assert.ok(newImage && newImage !== 'shared-key');
  await commitHouseProfilesStore((live) => ({ ...live, profiles: live.profiles.filter(({ id }) => id !== 'new') }));
  assert.ok(await loadFloorPlanImageBlob('shared-key'));
  assert.equal(await loadFloorPlanImageBlob(newImage), undefined);

  const noAttachment = await importLocalDataBackupAsync(JSON.stringify(planBackup(plan('another', 'shared-key'))));
  assert.equal(noAttachment.floorPlanImagesMissing, 1);
  assert.equal(loadHouseProfilesStore().profiles.find(({ id }) => id === 'another')?.floorPlan.imageId, '');
});

test('floor plan validation rejects renamed and truncated files consistently for export and import', async (t) => {
  const { storage } = browser(t);
  floorPlanDb(t);
  const profile = plan('truncated', 'truncated-id');
  const invalid = [
    new Blob(['GIF89a' + 'image body'], { type: 'image/png' }),
    new Blob([png.subarray(0, 8)], { type: 'image/png' }),
    new Blob([png.subarray(0, 40)], { type: 'image/png' }),
    new Blob([png], { type: 'image/jpeg' }),
  ];
  assert.deepEqual(await validateFloorPlanImage(pngBlob()), { mime: 'image/png', width: 1, height: 1 });
  for (const blob of invalid) {
    assert.equal(await validateFloorPlanImage(blob), undefined);
    storage.setItem(PROFILES_STORAGE_KEY, planSettings(profile));
    await saveFloorPlanImageBlob('truncated-id', blob);
    const backup = await buildLocalDataBackupAsync();
    assert.equal(backup.floorPlanImagesMissing, 1);
    assert.deepEqual(backup.floorPlanImages, []);
    storage.clear();
    const result = await importLocalDataBackupAsync(JSON.stringify({
      ...backup, floorPlanImages: [{ profileId: profile.id, imageId: 'truncated-id', mime: blob.type,
        base64: Buffer.from(await blob.arrayBuffer()).toString('base64') }],
    }));
    assert.equal(result.floorPlanImagesMissing, 1);
    assert.equal(loadHouseProfilesStore().profiles[0]!.floorPlan.imageId, '');
  }
});

test('case merges reject different edits to calendar and clock groups and validate the complete candidate', async (t) => {
  browser(t);
  const base = savePersonalCase({ year: '2025', month: '1', day: '28', birthHour: '8', birthMinute: '30' });
  const february = await withCaseRecordsWriteLock(() => savePersonalCase({ month: '2' }, base.id, base));
  await assert.rejects(withCaseRecordsWriteLock(() => savePersonalCase({ day: '31' }, base.id, base)), /出生日期.*重新打开/);
  await assert.rejects(withCaseRecordsWriteLock(() => savePersonalCase({ day: '31' }, base.id, february)), /公历日期不存在/);
  const precise = await withCaseRecordsWriteLock(() => savePersonalCase({ timezone: 8 }, base.id, february));
  await assert.rejects(withCaseRecordsWriteLock(() => savePersonalCase({ birthMinute: '45' }, base.id, february)), /时刻与地点/);
  await assert.rejects(withCaseRecordsWriteLock(() => savePersonalCase({ birthHour: '24' }, base.id, precise)), /时刻无效/);
  assert.deepEqual(getPersonalCaseById(base.id), precise);
  const merged = await withCaseRecordsWriteLock(() => savePersonalCase({ name: '保留二月' }, base.id, base));
  assert.equal(merged.month, '2');
  assert.equal(merged.timezone, 8);
});

test('case date checks match the calculation calendar throughout the supported archive years', (t) => {
  browser(t);
  for (let year = 1900; year <= 2199; year++) {
    const calendar = LunarYear.fromYear(year);
    for (const month of calendar.getMonths()) {
      assert.equal(lunarBirthMonthLength(year, Math.abs(month.getMonthWithLeap()), month.isLeap()), month.getDayCount());
    }
    for (let month = 1; month <= 12; month++) {
      if (month !== calendar.getLeapMonth()) assert.equal(lunarBirthMonthLength(year, month, true), 0);
    }
  }
  assert.throws(() => savePersonalCase({ calendar: 'lunar', year: '2025', month: '1', day: '1', isLeapMonth: true }), /农历日期不存在/);
  assert.throws(() => savePersonalCase({ calendar: 'lunar', year: '2057', month: '9', day: '1' }), /2057.*公历日期/);
});

test('saving two drafts of one compatibility case rejects both conflicts before committing one compatible revision', async (t) => {
  const { storage } = browser(t);
  const base = savePersonalCase({ name: 'Original', year: '2025', month: '1', day: '28' });
  const changes = (left: Partial<typeof base>, right: Partial<typeof base>) => withCaseRecordsWriteLock(() =>
    savePersonalCaseDrafts([{ input: left, baseCase: base }, { input: right, baseCase: base }], base.id));
  const before = [...Array(storage.length)].map((_, i) => [storage.key(i), storage.getItem(storage.key(i)!)]);
  await assert.rejects(changes({ name: 'First' }, { name: 'Second' }), PersonalCaseConflictError);
  await assert.rejects(changes({ month: '2' }, { day: '31' }), PersonalCaseConflictError);
  assert.deepEqual([...Array(storage.length)].map((_, i) => [storage.key(i), storage.getItem(storage.key(i)!)]), before);

  const saved = await changes({ name: 'Combined', month: '2' }, { gender: 'female', month: '2' });
  assert.equal(saved.name, 'Combined');
  assert.equal(saved.month, '2');
  assert.equal(saved.day, '28');
  assert.equal(saved.gender, 'female');
  assert.deepEqual(getPersonalCaseById(base.id), saved);
});

test('AI storage changes refresh mounted readers and a stale builtin draft cannot send the site token', async (t) => {
  const { storage, emitStorage } = browser(t);
  setWebAiMode('builtin');
  setBuiltinAiToken('site-test-token');
  let resynced = 0;
  let requests = 0;
  const cleanups: Array<() => void> = [];
  const hooks = {
    useState<T>(initialize: T | (() => T)) {
      return [typeof initialize === 'function' ? (initialize as () => T)() : initialize, () => {}];
    },
    useRef<T>(current: T) { return { current }; },
    useLayoutEffect() {},
    useEffect(effect: () => () => void) { cleanups.push(effect()); },
  } as unknown as Parameters<typeof bindStreamingChartReading>[0];
  const useReading = bindStreamingChartReading(hooks, async () => {
    requests++;
    return { content: 'Response', finishReason: 'stop' };
  });
  const reading = useReading(() => { resynced++; }, true);
  t.after(() => cleanups.forEach((cleanup) => cleanup()));
  const frames: ChartReadingFrame[] = [];
  storage.setItem(WEB_AI_STORAGE_KEYS.mode, 'custom');
  await reading.run({ baseUrl: BUILTIN_AI_BASE_URL, model: 'builtin', builtinToken: 'site-test-token' }, [], (frame) => frames.push(frame));
  assert.equal(requests, 0);
  assert.ok(frames.some((frame) => frame.phase === 'failed' && frame.error instanceof WebAiModeChangedError));

  emitStorage('other-setting');
  assert.equal(resynced, 0);
  emitStorage(WEB_AI_STORAGE_KEYS.mode);
  assert.equal(resynced, 1);
  await reading.run({ baseUrl: 'https://models.example/v1', model: 'custom', apiKey: 'provider-test-key' }, [], () => {});
  assert.equal(requests, 1);
});

const siteOrigin = 'https://site.example';

function sharedCaches(beforePut?: (name: string, url: string) => Promise<void>) {
  const buckets = new Map<string, Map<string, Response>>();
  const key = (input: Request | string) => new URL(typeof input === 'string' ? input : input.url, siteOrigin).href;
  const tab = () => ({
    keys: async () => [...buckets.keys()],
    has: async (name: string) => buckets.has(name),
    delete: async (name: string) => buckets.delete(name),
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        keys: async () => [...bucket.keys()].map((url) => new Request(url)),
        match: async (input: Request | string) => bucket.get(key(input))?.clone(),
        async put(input: Request | string, response: Response) {
          await beforePut?.(name, key(input));
          bucket.set(key(input), response.clone());
        },
        delete: async (input: Request | string) => bucket.delete(key(input)),
      };
    },
  } as unknown as CacheStorage);
  return { tab };
}

test('skin deletion waits for another tab’s pending Cache.put and invalidates an older network download', async (t) => {
  browser(t);
  const origin = 'https://skin.example';
  const content = 'skin image fixture';
  const hash = createHash('sha256').update(content).digest('hex');
  const packageId = 'theme:bright';
  const path = '/divination-themes/bright/logo.webp';
  const oldWrite = Promise.withResolvers<void>();
  const finishWrite = Promise.withResolvers<void>();
  const networkStarted = Promise.withResolvers<void>();
  const finishNetwork = Promise.withResolvers<void>();
  const { tab } = sharedCaches(async (name) => {
    if (name !== ASSET_CACHE_NAME) return;
    oldWrite.resolve();
    await finishWrite.promise;
  });
  const a = tab(), b = tab(), c = tab();
  const manifest = { version: 1, packages: {
    [packageId]: { fingerprint: hash, bytes: content.length, files: [{ path, bytes: content.length, hash }] },
  } };
  const fetcher = async (input: RequestInfo | URL) =>
    String(input).includes('/logo.webp') ? new Response(content, { headers: { 'content-type': 'image/webp' } })
      : Response.json(manifest);
  const preheat = warmAssetPackageInBackground(packageId, { origin, fetcher, cacheStorage: b });
  await oldWrite.promise;
  const delayed: typeof fetch = async (input, init) => {
    if (String(input).includes('/logo.webp')) {
      networkStarted.resolve();
      await finishNetwork.promise;
    }
    return fetcher(input, init);
  };
  const download = ensureAssetPackage(packageId, { origin, fetcher: delayed, cacheStorage: c });
  const rejected = assert.rejects(download, { name: 'AbortError' });
  await networkStarted.promise;

  let deleted = false;
  const eviction = deleteCachedPackage(packageId, { origin, cacheStorage: a }).then((count) => {
    deleted = true;
    return count;
  });
  await new Promise(setImmediate);
  assert.equal(deleted, false);
  finishWrite.resolve();
  await preheat;
  assert.equal(await eviction, 1);
  finishNetwork.resolve();
  await rejected;
  assert.deepEqual(await (await a.open(ASSET_CACHE_NAME)).keys(), []);
  assert.equal((await ensureAssetPackage(packageId, { origin, fetcher, cacheStorage: b })).downloaded, 1);
});

const qizhengFile = 'shard-2025-2049';

const shard = JSON.parse(readFileSync(`src/systems/qizheng/period-data/${qizhengFile}.json`, 'utf8'));
