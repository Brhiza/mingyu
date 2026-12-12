import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, type TestContext, describe } from 'node:test';
import { LunarYear } from 'tyme4ts';
import { BUILTIN_AI_BASE_URL, type AgentApiMessage } from '../../src/ai';
import { bindStreamingChartReading, type ChartReadingFrame } from '../../src/app/components/shared/useStreamingChartReading';
import {
  commitHouseProfilesStore,
  createDefaultFloorPlan,
  createDefaultHouseProfile,
  loadFloorPlanImageBlob,
  loadHouseProfilesStore,
  PROFILES_STORAGE_KEY,
  saveFloorPlanImageBlob,
  subscribeHouseProfilesStore,
  updateHouseProfile,
  type HouseProfile,
} from '../../src/app/components/fengshui/fengshui-store';
import {
  ASSET_CACHE_NAME,
  deleteCachedPackage,
  ensureAssetPackage,
  warmAssetPackageInBackground,
  getSkinBannerUrl,
  getSkinRuneCardBackUrl,
  getSkinRuneCardUrl,
  loadAssetManifest,
  waitForBackgroundWarmup,
} from '../../src/web/remote-assets';
import { lunarBirthMonthLength } from '../../src/systems/lunar-birth-date';
import {
  getPersonalCaseById,
  PersonalCaseConflictError,
  savePersonalCase,
  savePersonalCaseDrafts,
  withCaseRecordsWriteLock,
  deletePersonalCase,
  saveDivinationRecord,
  setActiveCaseId,
  togglePersonalCasePin,
  upsertPersonalCase,
  createDefaultPersonalCase,
  loadDivinationRecords,
  upsertCompatibilityRecord,
} from '../../src/web/workspace/cases-store';
import {
  buildLocalDataBackupAsync,
  importLocalDataBackupAsync,
  downloadLocalDataBackupAsync,
  HISTORY_DB_BACKUP_UNAVAILABLE,
  BACKUP_FORMAT_TAG,
} from '../../src/web/workspace/data-backup';
import { validateFloorPlanImage } from '../../src/web/workspace/floor-plan-backup';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { setBuiltinAiToken, setWebAiMode, WEB_AI_STORAGE_KEYS, WebAiModeChangedError } from '../../src/web/web-ai';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { calculate } from '../../src/core';
import { lookupMetaphysicsTerm } from '../../src/systems/terms';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  MAX_PERSONAL_CASES,
} from '../../src/web/workspace/case-codec';
import { SettingsDataTab } from '../../src/app/components/settings/SettingsDataTab';
import { loadGlobalRules } from '../../src/web/web-settings';
import { filterHistoryItems } from '../../src/app/components/history-items';
import { CUSTOM_ORACLE_LABEL } from '../../src/app/workspace-catalog';
import {
  normalizeDivinationAlias,
  buildWorkspaceUrl,
  parseWorkspaceLocation,
  saveResultSnapshot,
  type StoredResultSnapshot,
} from '../../src/app/workspace-router';
import {
  LEGACY_SYDF_ACTIVE_CASE_KEY,
  LEGACY_SYDF_AI_KEYS_KEY,
  LEGACY_SYDF_CASES_KEY,
  LEGACY_SYDF_GUANGXING_BIRTH_KEY,
  LEGACY_SYDF_HISTORY_KEYS,
  LEGACY_SYDF_PREFERENCES_KEY,
  LEGACY_V1_ACTIVE_CASE_KEY,
  LEGACY_V1_AI_SETTINGS_KEY,
  LEGACY_V1_COMPAT_KEY,
  LEGACY_V1_HISTORY_KEY,
  LEGACY_V1_PERSONAL_CASES_KEY,
  detectLegacySydfStorage,
  ensureLegacySydfMigrated,
  hasAnyLegacySydfStorageKey,
  hasLegacyProfileKeys,
  importLegacySydfDataAsync,
} from '../../src/web/workspace/legacy-sydf-import';
import { resolveBoardPayload } from '../../src/app/components/boards/shared/types';
import { OFFLINE_CARD_BACKS } from '../../src/lib/offline-manifest-rules';
import { buildInitialRangeSeed, resolveScanEndpoints } from '../../src/app/components/BirthRangeScanPanel';
import { buildCompatibilityRestoreContext, matchesResultSnapshot, restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { launchExternalAiClient } from '../../src/web/external-ai-share';
import { clearOfflinePackCache, getPwaSnapshot, prepareOfflinePack } from '../../src/lib/pwa';
import { randomDivinationMethods } from '../../src/core/random-methods';
import { buildCompatibilityChartPayload, buildPersonalChartPayload } from '../../src/web/workspace/chart-payloads';
import { runMultiCompat, type CompatComputedEntry } from '../../src/web/workspace/multi-compat';
import { resultInputKey, ResultCache } from '../../src/web/workspace/result-cache';
import { createEmptyAgentSession, commitAgentSessions, loadAgentSessions, mergeCompletedAgentTurn } from '../../src/web/web-agent-storage';
import { hasReportContent } from '../../src/web/web-report';

describe("backup and asset recovery", () => {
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

  function setGlobal(t: TestContext, name: string, value: unknown) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function setupMemoryStorage(t: TestContext, blockedKeys = new Set<string>()) {
    const entries = new Map<string, string>();
    const storage: Storage = {
      get length() { return entries.size; },
      getItem: (key) => entries.get(key) ?? null,
      key: (index) => [...entries.keys()][index] ?? null,
      clear: () => entries.clear(),
      removeItem: (key) => { entries.delete(key); },
      setItem: (key, value) => {
        if (blockedKeys.has(key)) throw new DOMException('quota', 'QuotaExceededError');
        entries.set(key, value);
      },
    };
    setGlobal(t, 'localStorage', storage);
    return storage;
  }

  test('IndexedDB 无法打开时拒绝写入脏镜像并阻止假全量导出，仍支持显式仅本地备份导出', async (t) => {
    const storage = setupMemoryStorage(t);
    setGlobal(t, 'indexedDB', {
      open() {
        const request = {
          error: new DOMException('blocked', 'UnknownError'),
          onerror: null as (() => void) | null,
          onsuccess: null as (() => void) | null,
          onupgradeneeded: null as (() => void) | null,
        };
        queueMicrotask(() => request.onerror?.());
        return request;
      },
    });

    const savedCase = upsertPersonalCase({ name: '本地档案' });
    const input = { question: '本地兜底导出测试' };
    const result = await calculate('tarot', input);
    assert.equal(await saveDivinationRecord({
      method: 'tarot',
      question: input.question,
      inputJson: JSON.stringify(input),
      result,
    }), null);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

    await assert.rejects(
      () => buildLocalDataBackupAsync(),
      (err: unknown) =>
        err instanceof Error &&
        (err as Error & { code?: string }).code === HISTORY_DB_BACKUP_UNAVAILABLE &&
        /无法读取 IndexedDB 中的完整占卜历史/.test(err.message),
    );

    const localOnly = await buildLocalDataBackupAsync(undefined, { localOnly: true });
    const cases = JSON.parse(localOnly.items[PERSONAL_CASES_STORAGE_KEY]!);
    assert.equal(cases[0]?.id, savedCase.id);
    assert.equal(localOnly.items[DIVINATION_RECORDS_STORAGE_KEY], undefined);

    let downloadedName = '';
    const fakeAnchor = {
      href: '',
      download: '',
      click() { downloadedName = this.download; },
      remove() {},
    };
    setGlobal(t, 'document', {
      createElement: () => fakeAnchor,
      body: { appendChild() {} },
    });
    const BaseUrl = URL;
    class FakeUrl extends BaseUrl {
      static createObjectURL() { return 'blob:r14-local-only'; }
      static revokeObjectURL() {}
    }
    setGlobal(t, 'URL', FakeUrl);

    const downloadInfo = await downloadLocalDataBackupAsync(undefined, { localOnly: true });
    assert.match(downloadInfo.fileName, /^mingyu-local-only-backup-\d{4}-\d{2}-\d{2}\.json$/);
    assert.equal(downloadedName, downloadInfo.fileName);

    const markup = renderToStaticMarkup(createElement(SettingsDataTab, {
      open: true,
      hasRemoteAssets: false,
      onRulesRestored: () => loadGlobalRules(),
    }));
    assert.match(markup, /导出备份/);
  });

  test('仅切换/打开已有档案时最近使用时间写入失败不阻断打开，真实编辑删除仍严格报错', (t) => {
    const blocked = new Set<string>();
    const storage = setupMemoryStorage(t, blocked);
    t.mock.timers.enable({ apis: ['Date'] });

    const first = upsertPersonalCase({ name: '档案甲' });
    const second = upsertPersonalCase({ name: '档案乙' });
    t.mock.timers.tick(1);
    assert.equal(setActiveCaseId(second.id).id, second.id);

    blocked.add(PERSONAL_CASES_STORAGE_KEY);
    const selected = setActiveCaseId(first.id);
    assert.equal(selected.id, first.id);
    assert.equal(selected.name, '档案甲');
    assert.equal(selected.lastUsedAt, first.lastUsedAt);
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), first.id);

    assert.throws(() => upsertPersonalCase({ name: '档案丙' }), /档案保存失败/);
    assert.throws(() => togglePersonalCasePin(first.id), /档案保存失败/);
    assert.throws(() => deletePersonalCase(first.id), /档案保存失败/);

    blocked.delete(PERSONAL_CASES_STORAGE_KEY);
    blocked.add(ACTIVE_CASE_ID_STORAGE_KEY);
    assert.throws(() => setActiveCaseId(second.id), /无法保存当前选中的档案/);
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), first.id);
  });

  test('术语百科先按原始标题精确匹配再去除括号，太阳/月亮（行星）可直达词条', () => {
    assert.equal(lookupMetaphysicsTerm('太阳（行星）')?.term, '太阳（行星）');
    assert.equal(lookupMetaphysicsTerm('月亮（行星）')?.term, '月亮（行星）');
    assert.equal(lookupMetaphysicsTerm('太阳（行星）', { category: '占星' })?.term, '太阳（行星）');
    assert.equal(lookupMetaphysicsTerm('太阳（行星）', { category: '紫微' })?.term, '太阳（行星）');
    assert.equal(lookupMetaphysicsTerm('太阳', { category: '占星' })?.term, '太阳（行星）');
    assert.equal(lookupMetaphysicsTerm('太阳', { category: '紫微' })?.term, '太阳星');
  });

  function createMemoryStorage(initial: Record<string, string> = {}): Storage {
    const map = new Map<string, string>(Object.entries(initial));
    return {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.has(key) ? map.get(key)! : null;
      },
      key(index: number) {
        return Array.from(map.keys())[index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };
  }

  test('本地数据备份默认排除 AI 密钥等敏感字段，保留档案、历史与偏好', async () => {
    const storage = createMemoryStorage({
      'mingyu.v2.personal.cases': JSON.stringify([{ id: 'c1', name: '张三' }]),
      'mingyu.v2.history.records': JSON.stringify([{ id: 'h1', method: 'liuyao' }]),
      'mingyu-theme-mode': 'dark',
      'mingyu.v2.ai.apiKey': 'sk-secret-do-not-export',
      'mingyu.v2.ai.baseUrl': 'https://api.example.com/v1',
    });

    const backup = await buildLocalDataBackupAsync(storage);
    assert.equal(backup.format, BACKUP_FORMAT_TAG);
    assert.ok('mingyu.v2.personal.cases' in backup.items);
    assert.ok('mingyu.v2.history.records' in backup.items);
    assert.equal(backup.items['mingyu-theme-mode'], 'dark');
    assert.equal('mingyu.v2.ai.apiKey' in backup.items, false);
    assert.equal('mingyu.v2.ai.baseUrl' in backup.items, false);
  });

  test('导入备份支持按 ID 合并去重，不覆盖已有档案且忽略未授权键', async () => {
    const source = createMemoryStorage({
      'mingyu.v2.personal.cases': JSON.stringify([
        { id: 'c1', name: '张三', year: 1990, month: 1, day: 1 },
        { id: 'c2', name: '李四', year: 1992, month: 6, day: 15 },
      ]),
      'mingyu.v2.compatibility.records': JSON.stringify([{
        id: 'cmp1', name: '合盘甲',
        person1: { id: 'c1', name: '张三', year: '1990', month: '1', day: '1' },
        person2: { id: 'c2', name: '李四', year: '1992', month: '6', day: '15' },
      }]),
      'mingyu-theme-mode': 'dark',
    });
    const backup = await buildLocalDataBackupAsync(source);
    backup.items['mingyu.v2.ai.apiKey'] = 'sk-injected';

    const target = createMemoryStorage({
      'mingyu.v2.personal.cases': JSON.stringify([{ id: 'c1', name: '张三（本机版）', year: 1990, month: 1, day: 1 }]),
    });

    const summary = await importLocalDataBackupAsync(JSON.stringify(backup), target);
    assert.equal(summary.personalCasesAdded, 1);
    assert.equal(summary.compatibilityAdded, 1);
    assert.equal(summary.settingsRestored, 1);

    const cases = JSON.parse(target.getItem('mingyu.v2.personal.cases') ?? '[]') as Array<{
      id: string;
      name: string;
    }>;
    assert.equal(cases.length, 2);
    assert.equal(cases[0]?.name, '张三（本机版）');
    assert.equal(cases[1]?.name, '李四');
    assert.equal(target.getItem('mingyu.v2.ai.apiKey'), null);
  });

  test('无效备份文本抛出明确中文提示', async () => {
    const target = createMemoryStorage();
    await assert.rejects(() => importLocalDataBackupAsync('not-json', target), /格式无效/);
    await assert.rejects(
      () => importLocalDataBackupAsync(JSON.stringify({ format: 'other', items: {} }), target),
      /不是有效的命语本地备份文件/,
    );
  });
});

describe("legacy sydf import", () => {
  function createMemoryStorage(initial: Record<string, string> = {}): Storage {
    const map = new Map<string, string>(Object.entries(initial));
    return {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.has(key) ? map.get(key)! : null;
      },
      key(index: number) {
        return Array.from(map.keys())[index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };
  }

  test('shiyue-oracle 路由别名归一及历史卡片保留「时月神谕」名称', () => {
    assert.equal(normalizeDivinationAlias('shiyue-oracle'), 'custom-oracle');
    assert.equal(normalizeDivinationAlias('custom-oracle'), 'custom-oracle');

    const items = filterHistoryItems(
      [
        {
          id: 'legacy-oracle-1',
          type: 'divination',
          method: 'shiyue-oracle',
          methodLabel: '',
          question: '今日行动指引',
          inputJson: '{"spreadId":"three","cardIds":[1,2,3]}',
          pinned: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      [],
      [],
      'all',
      '',
    );
    assert.equal(items.length, 1);
    assert.equal(items[0]?.badgeText, CUSTOM_ORACLE_LABEL);
  });

  test('一次性旧版 sydf 数据导入支持档案、活跃命主、历史回放、无效行跳过与明文 AI 密钥清理', async () => {
    const storage = createMemoryStorage({
      [LEGACY_SYDF_CASES_KEY]: JSON.stringify([
        {
          id: 'old-case-1',
          name: '林深',
          gender: 'female',
          dateType: 'lunar',
          isLeapMonth: false,
          date: '1994-08-15',
          time: '14:30',
          timeBasis: 'trueSolar',
          locationName: '浙江省 杭州市 西湖区',
          longitude: 120.13,
          latitude: 30.26,
          timezone: 8,
          isDefault: true,
        },
        {
          id: 'bad-case-1',
          name: '损坏日期',
          date: '1790-02-31',
        },
      ]),
      [LEGACY_SYDF_ACTIVE_CASE_KEY]: 'old-case-1',
      'shiyue-history': JSON.stringify([
        {
          id: 'old-hist-1',
          kind: 'shiyue-oracle',
          question: '事业方向抉择',
          summaryTitle: '三牌阵',
          spreadId: 'three',
          cardIds: [3, 9, 15],
          createdAt: '2026-02-01T10:00:00.000Z',
        },
        {
          id: 'old-hist-2',
          kind: 'liuyao',
          question: '近期求职',
          createdAt: '2026-02-02T10:00:00.000Z',
          result: { summary: { title: '山天大畜之泰' } },
        },
      ]),
      [LEGACY_SYDF_AI_KEYS_KEY]: JSON.stringify({ ch1: 'sk-old-key' }),
      [LEGACY_SYDF_PREFERENCES_KEY]: JSON.stringify({
        theme: 'yue',
        aiConfig: { baseUrl: 'https://api.example.com', apiKey: 'sk-legacy-inline' },
        aiChannels: [{ id: 'c1', apiKey: 'sk-chan-secret', model: 'gpt-4o' }],
      }),
    });

    const detectedBefore = detectLegacySydfStorage(storage);
    assert.equal(detectedBefore.hasLegacyData, true);
    assert.equal(detectedBefore.casesCount, 2);
    assert.equal(detectedBefore.historyCount, 2);
    assert.equal(detectedBefore.hasLegacyAiKeys, true);

    const summary = await importLegacySydfDataAsync({ storage });
    assert.equal(summary.personalCasesAdded, 1);
    assert.equal(summary.invalidCasesSkipped, 1);
    assert.equal(summary.historyAdded, 2);
    assert.equal(summary.legacyAiKeysCleared, true);

    // 因存在 1 条损坏档案，保留旧档案键防止误删，其余旧历史与密钥均已安全清理
    assert.ok(storage.getItem(LEGACY_SYDF_CASES_KEY) !== null);
    assert.equal(storage.getItem(LEGACY_SYDF_AI_KEYS_KEY), null);
    for (const key of LEGACY_SYDF_HISTORY_KEYS) {
      assert.equal(storage.getItem(key), null);
    }

    const sanitizedPrefs = JSON.parse(storage.getItem(LEGACY_SYDF_PREFERENCES_KEY) ?? '{}') as {
      theme?: string;
      aiConfig?: Record<string, unknown>;
      aiChannels?: Array<Record<string, unknown>>;
    };
    assert.equal(sanitizedPrefs.theme, 'yue');
    assert.equal('apiKey' in (sanitizedPrefs.aiConfig ?? {}), false);
    assert.equal('apiKey' in (sanitizedPrefs.aiChannels?.[0] ?? {}), false);

    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'old-case-1');
    const importedCases = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY) ?? '[]') as Array<{
      id: string;
      name: string;
      calendar: string;
      useTrueSolarTime: boolean;
    }>;
    assert.equal(importedCases.length, 1);
    assert.equal(importedCases[0]?.name, '林深');
    assert.equal(importedCases[0]?.calendar, 'lunar');
    assert.equal(importedCases[0]?.useTrueSolarTime, true);

    const importedHistory = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? '[]') as Array<{
      id: string;
      method: string;
      methodLabel: string;
      inputJson: string;
    }>;
    assert.equal(importedHistory.length, 2);
    const oracleRec = importedHistory.find((r) => r.id === 'old-hist-1');
    assert.equal(oracleRec?.method, 'custom-oracle');
    assert.equal(oracleRec?.methodLabel, CUSTOM_ORACLE_LABEL);
    assert.deepEqual(JSON.parse(oracleRec?.inputJson ?? '{}'), { spreadId: 'three', cardIds: [3, 9, 15] });
  });

  test('旧版 guangxing-birth 回退导入并在无失效行时清理旧键；档案满容时保留旧键', async () => {
    const cleanStorage = createMemoryStorage({
      [LEGACY_SYDF_GUANGXING_BIRTH_KEY]: JSON.stringify({
        name: '观星旧档',
        gender: 'male',
        date: '1991-03-12',
        time: '08:15',
      }),
    });
    const cleanSummary = await importLegacySydfDataAsync({ storage: cleanStorage });
    assert.equal(cleanSummary.personalCasesAdded, 1);
    assert.equal(cleanStorage.getItem(LEGACY_SYDF_GUANGXING_BIRTH_KEY), null);
    assert.equal(detectLegacySydfStorage(cleanStorage).hasLegacyData, false);

    const fullCases = Array.from({ length: MAX_PERSONAL_CASES }, (_, i) => ({
      id: `existing-${i}`,
      name: `已有${i}`,
      year: '1990',
      month: '1',
      day: '1',
    }));
    const fullStorage = createMemoryStorage({
      [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify(fullCases),
      [ACTIVE_CASE_ID_STORAGE_KEY]: 'existing-0',
      [LEGACY_SYDF_CASES_KEY]: JSON.stringify([{ id: 'extra-1', name: '溢出旧档', date: '1995-05-05' }]),
    });
    const fullSummary = await importLegacySydfDataAsync({ storage: fullStorage });
    assert.equal(fullSummary.personalCasesAdded, 0);
    assert.equal(fullSummary.personalCasesSkippedCapacity, 1);
    assert.ok(fullStorage.getItem(LEGACY_SYDF_CASES_KEY) !== null);
    assert.equal(fullStorage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'existing-0');
  });

  test('兼容旧版 sydf.cc 字符串时区、数字区县键与 React V1 本地档案/合盘/占卜自动迁移', async () => {
    const storage = createMemoryStorage({
      [LEGACY_SYDF_CASES_KEY]: JSON.stringify([
        {
          id: 'vue-str-tz',
          label: '张若虚',
          gender: '女',
          dateType: 'solar',
          date: '1993/04/09T08:00:00',
          time: '09:15',
          timeBasis: 'trueSolar',
          locationName: '北京市 海淀区',
          provinceId: '110000',
          cityId: '110100',
          regionId: '110108',
          timezone: '+08:00',
        },
        {
          id: 'vue-tokyo',
          name: '东京旧档',
          gender: 'male',
          dateType: 'solar',
          year: 1998,
          month: 11,
          day: 2,
          time: '12:30',
          locationName: '日本 东京',
          timezone: 'Asia/Tokyo',
        },
      ]),
      [LEGACY_V1_PERSONAL_CASES_KEY]: JSON.stringify([
        {
          id: 'v1-case-1',
          type: 'single',
          name: '旧版一期档案',
          gender: 'female',
          chartType: 'bazi',
          birthText: '公历 1996-05-18',
          updatedAt: '2026-03-01T00:00:00.000Z',
          input: {
            analysisMode: 'single',
            chartType: 'bazi',
            name: '旧版一期档案',
            gender: 'female',
            year: '1996',
            month: '5',
            day: '18',
            dateType: 'solar',
            isLeapMonth: false,
            timeIndex: 4,
            birthHour: '08',
            birthMinute: '20',
            birthSecond: '0',
            birthPlace: '上海市 黄浦区',
            birthLongitude: '121.47',
            birthLatitude: '31.23',
            useTrueSolarTime: true,
          },
        },
      ]),
      [LEGACY_V1_COMPAT_KEY]: JSON.stringify([
        {
          id: 'v1-compat-1',
          type: 'compatibility',
          name: '一期合盘',
          primaryName: '甲',
          partnerName: '乙',
          updatedAt: '2026-03-02T00:00:00.000Z',
          input: {
            chartType: 'bazi',
            gender: 'male',
            year: '1992',
            month: '3',
            day: '4',
            dateType: 'solar',
            isLeapMonth: false,
            timeIndex: 5,
            partnerGender: 'female',
            partnerYear: '1994',
            partnerMonth: '7',
            partnerDay: '9',
            partnerDateType: 'lunar',
            partnerIsLeapMonth: false,
            partnerTimeIndex: 6,
          },
        },
      ]),
      [LEGACY_V1_HISTORY_KEY]: JSON.stringify([
        {
          id: 'v1-hist-1',
          type: 'divination',
          method: 'meihua',
          question: '旧版梅花记录',
          updatedAt: '2026-03-03T00:00:00.000Z',
          draft: { num1: 3, num2: 5 },
        },
      ]),
      [LEGACY_V1_ACTIVE_CASE_KEY]: 'v1-case-1',
    });

    assert.equal(hasAnyLegacySydfStorageKey(storage), true);
    const detected = detectLegacySydfStorage(storage);
    assert.equal(detected.casesCount, 3);
    assert.equal(detected.compatibilityCount, 1);
    assert.equal(detected.historyCount, 1);

    const summary = await ensureLegacySydfMigrated(storage);
    assert.ok(summary);
    assert.equal(summary.personalCasesAdded, 3);
    assert.equal(summary.compatibilityAdded, 1);
    assert.equal(summary.historyAdded, 1);
    assert.equal(summary.invalidCasesSkipped, 0);
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'v1-case-1');
    assert.equal(hasAnyLegacySydfStorageKey(storage), false);

    const cases = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY) ?? '[]') as Array<{
      id: string;
      name: string;
      gender: string;
      districtId: string;
      timezone?: number;
      timeZoneId?: string;
      longitude?: number;
    }>;
    const haidian = cases.find((c) => c.id === 'vue-str-tz');
    assert.ok(haidian);
    assert.equal(haidian.name, '张若虚');
    assert.equal(haidian.gender, 'female');
    assert.equal(haidian.districtId, '北京市__北京市__海淀区');
    assert.equal(haidian.timezone, 8);
    assert.ok(typeof haidian.longitude === 'number');

    const tokyo = cases.find((c) => c.id === 'vue-tokyo');
    assert.equal(tokyo?.timeZoneId, 'Asia/Tokyo');
    assert.equal(tokyo?.timezone, undefined);

    const compat = JSON.parse(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY) ?? '[]') as Array<{ id: string }>;
    assert.equal(compat.length, 1);
    assert.equal(compat[0]?.id, 'v1-compat-1');
  });

  test('旧版迁移精准识别无效占位键、24:00/timeIndex、DST 消歧及历史别名与即时盘元数据', async () => {
    // 仅含空白 apiKey 或无有效日期的 guangxing-birth 时，不应误触迁移与横幅
    const noopStorage = createMemoryStorage({
      [LEGACY_SYDF_CASES_KEY]: '[]',
      [LEGACY_SYDF_GUANGXING_BIRTH_KEY]: JSON.stringify({ gender: 'male' }),
      [LEGACY_V1_AI_SETTINGS_KEY]: JSON.stringify({ apiKey: '   ', baseUrl: 'https://example.com' }),
    });
    assert.equal(hasLegacyProfileKeys(noopStorage), false);
    assert.equal(hasAnyLegacySydfStorageKey(noopStorage), false);
    assert.equal(detectLegacySydfStorage(noopStorage).hasLegacyData, false);

    // 仅历史记录或密钥时，hasAnyLegacySydfStorageKey 为 true 但 hasLegacyProfileKeys 为 false
    const historyOnly = createMemoryStorage({
      'shiyue-name-number-history': JSON.stringify([
        {
          id: 'nn-1',
          kind: 'kongming',
          question: '问前程',
          createdAt: '2026-03-04T08:00:00.000Z',
        },
      ]),
    });
    assert.equal(hasLegacyProfileKeys(historyOnly), false);
    assert.equal(hasAnyLegacySydfStorageKey(historyOnly), true);

    // 混合：24:00、timeIndex 回退、Asia/Shanghai 归一、V1 空 timeZoneId、DST 重复小时与不存在钟点、huangji/wuyun/instant 及 V1 AI 密钥
    const richStorage = createMemoryStorage({
      [LEGACY_SYDF_CASES_KEY]: JSON.stringify([
        {
          id: 'vue-2400',
          name: '夜半测试',
          date: '1995-07-10',
          time: '24:00',
          timezone: 'PRC',
        },
        {
          id: 'vue-time-idx',
          name: '时辰测试',
          date: '1991-06-01',
          timeIndex: 4,
          timezone: 'Asia/Shanghai',
        },
        {
          id: 'vue-dst-fold',
          name: '纽约回拨',
          date: '2023-11-05',
          time: '01:30',
          timezone: 'America/New_York',
        },
        {
          id: 'vue-dst-gap',
          name: '纽约春跳无效',
          date: '2023-03-12',
          time: '02:30',
          timezone: 'America/New_York',
        },
      ]),
      [LEGACY_V1_PERSONAL_CASES_KEY]: JSON.stringify([
        {
          id: 'v1-null-tz',
          name: '一期空时区',
          updatedAt: '2026-03-01T00:00:00.000Z',
          timeZoneId: null,
          input: {
            year: '1996',
            month: '5',
            day: '18',
            dateType: 'solar',
            timeIndex: 6,
            timeZoneId: '',
          },
        },
      ]),
      'shiyue-name-number-history': JSON.stringify([
        {
          id: 'h-kongming',
          kind: 'kongming',
          question: '问功名',
          createdAt: '2026-03-04T08:00:00.000Z',
        },
        {
          id: 'h-huangji',
          kind: 'huangji',
          question: '流年运势',
          createdAt: '2026-03-05T08:00:00.000Z',
        },
        {
          id: 'h-wuyun',
          kind: 'wuyun',
          question: '岁运调养',
          createdAt: '2026-03-06T08:00:00.000Z',
        },
        {
          id: 'h-instant',
          type: 'instant',
          instantType: 'qimen',
          timeStandard: 'true-solar',
          date: '2026-03-07',
          time: '10:15',
          createdAt: '2026-03-07T02:15:00.000Z',
        },
      ]),
      [LEGACY_V1_AI_SETTINGS_KEY]: JSON.stringify({
        enabled: true,
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-v1-secret-123',
        model: 'gpt-4o-mini',
      }),
    });

    const summary = await importLegacySydfDataAsync({ storage: richStorage });
    assert.equal(summary.personalCasesAdded, 4);
    assert.equal(summary.invalidCasesSkipped, 1);
    assert.equal(summary.historyAdded, 4);
    assert.equal(summary.legacyAiKeysCleared, true);

    const importedCases = JSON.parse(richStorage.getItem(PERSONAL_CASES_STORAGE_KEY) ?? '[]') as Array<{
      id: string;
      birthHour: string;
      birthMinute: string;
      timeIndex: number | string;
      timezone?: number;
      timeZoneId?: string;
    }>;
    const case2400 = importedCases.find((c) => c.id === 'vue-2400');
    assert.equal(case2400?.birthHour, '23');
    assert.equal(case2400?.birthMinute, '59');
    assert.equal(case2400?.timeIndex, 12);
    assert.equal(case2400?.timezone, 8);
    assert.equal(case2400?.timeZoneId, undefined);

    const caseIdx = importedCases.find((c) => c.id === 'vue-time-idx');
    assert.equal(caseIdx?.timeIndex, 4);
    assert.equal(caseIdx?.timezone, 8);

    const caseFold = importedCases.find((c) => c.id === 'vue-dst-fold');
    assert.equal(typeof caseFold?.timezone, 'number');
    assert.equal(caseFold?.timeZoneId, 'America/New_York');

    assert.ok(importedCases.some((c) => c.id === 'v1-null-tz'));
    assert.equal(richStorage.getItem('shiyue-name-number-history'), null);

    const history = JSON.parse(richStorage.getItem(DIVINATION_RECORDS_STORAGE_KEY) ?? '[]') as Array<{
      id: string;
      type: string;
      method: string;
      methodLabel: string;
      timeStandard?: string;
      inputJson: string;
    }>;
    assert.equal(history.find((r) => r.id === 'h-kongming')?.methodLabel, '孔明神数');
    assert.equal(history.find((r) => r.id === 'h-huangji')?.method, 'huangji-jingshi');
    assert.equal(history.find((r) => r.id === 'h-wuyun')?.method, 'wuyun-liuqi');
    const instantRow = history.find((r) => r.id === 'h-instant');
    assert.equal(instantRow?.type, 'instant');
    assert.equal(instantRow?.timeStandard, 'true-solar');
    assert.equal(JSON.parse(instantRow?.inputJson ?? '{}').date, '2026-03-07');

    const sanitizedAi = JSON.parse(richStorage.getItem(LEGACY_V1_AI_SETTINGS_KEY) ?? '{}') as Record<string, unknown>;
    assert.equal('apiKey' in sanitizedAi, false);
    assert.equal(sanitizedAi.model, 'gpt-4o-mini');
  });
});

describe("workspace restore and remote skins", () => {
  function setGlobal(t: TestContext, key: string, value: unknown) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  function memoryStorage() {
    const entries = new Map<string, string>();
    return { getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    } as Storage;
  }

  function memoryCacheStorage() {
    const buckets = new Map<string, Map<string, Response>>();
    const key = (request: RequestInfo | URL) => request instanceof Request ? request.url : String(request);
    return {
      async keys() { return [...buckets.keys()]; },
      async delete(name: string) { return buckets.delete(name); },
      async open(name: string) {
        const bucket = buckets.get(name) ?? new Map<string, Response>();
        buckets.set(name, bucket);
        return {
          async keys() { return [...bucket.keys()].map((url) => new Request(url)); },
          async put(request: RequestInfo | URL, response: Response) { bucket.set(key(request), response.clone()); },
          async match(request: RequestInfo | URL) { return bucket.get(key(request))?.clone(); },
          async delete(request: RequestInfo | URL) { return bucket.delete(key(request)); },
        };
      },
    } as CacheStorage;
  }

  function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  }

  test('出生时分、时辰与未知使用不同钟表类型，只有精确时分开启岁运', () => {
    const make = (timeIndex: '' | 'unknown' | 7) => createDefaultPersonalCase({ timeIndex });
    for (const person of [make(''), make('unknown')]) {
      const birth = buildPersonalChartPayload(person, 'bazi', '', { flowYear: 2028 });
      assert.deepEqual((birth.birth as { clock: unknown }).clock, { kind: 'unknown' });
      assert.equal(birth.referenceTime, undefined);
    }
    const approximate = { ...make(7), birthTimeKind: 'range' as const, birthHour: '14', birthMinute: '30' };
    const ziwei = buildPersonalChartPayload(approximate, 'ziwei', '', { flowYear: 2028 });
    assert.deepEqual((ziwei.birth as { clock: unknown }).clock, { kind: 'shichen', index: 7 });
    assert.equal(ziwei.referenceTime, undefined);
    const exact = { ...approximate, birthTimeKind: 'exact' as const, birthSecond: '27' };
    const input = buildPersonalChartPayload(exact, 'bazi', '', { flowYear: 2028 });
    assert.deepEqual((input.birth as { clock: unknown }).clock, { kind: 'exact', hour: 14, minute: 30, second: 27 });
    assert.equal(input.timelineYear, 2028);
    const syncYears = { startYear: 2028, endYear: 2030 };
    assert.equal(buildCompatibilityChartPayload(exact, approximate, 'ziwei-synastry', '', { syncYears }).syncYears, undefined);
    assert.equal(buildCompatibilityChartPayload(exact, approximate, 'astrolabe-synastry', '', { syncYears }).syncYears, undefined);
  });

  test('综合合盘用规范化输入缓存多年同步和命例字段，结果缓存按最近使用淘汰', async () => {
    const first = createDefaultPersonalCase({ name: '甲', birthHour: '14', birthMinute: '30', gender: 'male' });
    const second = createDefaultPersonalCase({ name: '乙', birthHour: '09', birthMinute: '12', gender: 'female' });
    const cache = new ResultCache<CompatComputedEntry>(3);
    const params = {
      person1: first, person2: second, relationship: 'career' as const, question: '合作',
      selectedSystems: ['bazi-synastry'] as ['bazi-synastry'],
    };
    const options = { cache, flowYear: 2028, syncYears: { startYear: 2028, endYear: 2030 } };
    const initial = await runMultiCompat({ ...params, options });
    const same = await runMultiCompat({ ...params, options });
    assert.equal(initial.computedMap['bazi-synastry'], same.computedMap['bazi-synastry']);
    const different = await runMultiCompat({
      ...params, options: { ...options, syncYears: { startYear: 2028, endYear: 2032 } },
    });
    assert.notEqual(initial.computedMap['bazi-synastry'], different.computedMap['bazi-synastry']);
    assert.deepEqual(different.computedMap['bazi-synastry']?.payload.syncYears, { startYear: 2028, endYear: 2032 });

    const overseas = { ...second, birthPlace: '纽约', latitude: 40.71, longitude: -74, timeZoneId: 'America/New_York' };
    const astroKey = (person = overseas, primary = first) =>
      resultInputKey('astrolabe-synastry', buildCompatibilityChartPayload(primary, person, 'astrolabe-synastry', '', options));
    for (const change of [
      { birthSecond: '19' }, { timeZoneId: 'America/Chicago' }, { latitude: 39.5 },
      { longitude: -73 }, { birthPlace: '布鲁克林' }, { useTrueSolarTime: true },
    ]) assert.notEqual(astroKey(overseas), astroKey({ ...overseas, ...change }));
    const lunar = { ...first, calendar: 'lunar' as const, year: '2023', month: '2', day: '1' };
    assert.notEqual(astroKey(overseas, lunar), astroKey(overseas, { ...lunar, isLeapMonth: true }));
    assert.equal(resultInputKey('maya', { x: { b: 2, a: 1 } }), resultInputKey('maya', { x: { a: 1, b: 2 } }));
    const lru = new ResultCache<number>(2).set('a', 1).set('b', 2);
    lru.get('a');
    lru.set('c', 3);
    assert.deepEqual([...lru.keys()], ['a', 'c']);
  });

  test('农历扫描复用公历换算，海外区间按端点各自的历史时区换算', () => {
    const seed = buildInitialRangeSeed(createDefaultPersonalCase({
      calendar: 'lunar', year: '2023', month: '2', day: '1', isLeapMonth: true,
      birthHour: '14', birthMinute: '30', birthSecond: '18',
      birthPlace: '纽约', timeZoneId: 'America/New_York', longitude: -74, latitude: 40.71,
    }));
    assert.equal(seed.birthDate, '2023-03-22');
    assert.equal(seed.startTime, '14:30:18');
    assert.deepEqual(seed.location!.zone, { timeZoneId: 'America/New_York' });
    const spring = resolveScanEndpoints('2024-03-10', '01:59:55', '03:00:03', seed.location!.zone);
    assert.equal(spring.start.timezone, -5);
    assert.equal(spring.end.timezone, -4);
    assert.equal(spring.end.utcTimestamp - spring.start.utcTimestamp, 8000);
    assert.throws(() => resolveScanEndpoints('2024-03-10', '01:59:55', '02:30:00', seed.location!.zone), /夏令时跳时/);
    assert.throws(() => resolveScanEndpoints('2024-11-03', '01:30:00', '02:30:00', seed.location!.zone), /夏令时回拨歧义/);
  });

  test('共享合盘历史恢复保留关系，快照同时匹配双人模式与记录身份', (t) => {
    setGlobal(t, 'localStorage', memoryStorage());
    const person = createDefaultPersonalCase({ name: '甲' });
    const partner = createDefaultPersonalCase({ name: '乙' });
    const record = upsertCompatibilityRecord(person, partner, { method: 'maya', relationship: 'career' });
    assert.equal(buildCompatibilityRestoreContext(record).compatibilityRelationship, 'career');
    const legacy = { ...record, relationship: undefined, inputJson: '{"relationship":"friendship"}' };
    assert.equal(buildCompatibilityRestoreContext(legacy).compatibilityRelationship, 'friendship');
    assert.equal(buildCompatibilityRestoreContext({ ...legacy, inputJson: '{"relationship":"invalid"}' }).compatibilityRelationship, undefined);
    const defaults = { defaultChartFeature: 'bazi' as const, defaultDivinationFeature: 'liuyao' as const };
    for (const method of ['suyao', 'maya', 'human-design'] as const) {
      for (const mode of ['personal', 'compatibility'] as const) {
        const url = buildWorkspaceUrl({ route: 'result', method, resultRef: { mode, recordId: 'rec' } });
        assert.ok(url.includes(`mode=${mode}`));
        assert.equal(parseWorkspaceLocation(url.split('?')[0]!, `?${url.split('?')[1]}`, defaults).resultRef?.mode, mode);
      }
    }
    const snapshot: StoredResultSnapshot = {
      mode: 'compatibility', activeMethod: 'maya', recordId: 'rec',
      url: '/result/maya?mode=compatibility&record=rec', featureId: 'compatibility', domainHint: 'personal-chart',
    };
    const parse = (query: string) => parseWorkspaceLocation('/result/maya', query, defaults);
    assert.ok(matchesResultSnapshot(snapshot, parse('?mode=compatibility&record=rec')));
    assert.equal(matchesResultSnapshot(snapshot, parse('?mode=personal&record=rec')), false);
    assert.equal(matchesResultSnapshot(snapshot, parse('?mode=compatibility&record=rec&case=c')), false);
    assert.equal(matchesResultSnapshot(snapshot, parse('?mode=compatibility')), false);
    const temporary = { ...snapshot, recordId: undefined, entryId: 'only-this-entry' };
    assert.equal(matchesResultSnapshot(temporary, parse('?mode=compatibility')), false);
    assert.ok(matchesResultSnapshot(temporary, parse('?mode=compatibility'), 'only-this-entry'));
  });

  test('恢复单项合盘快照同时传回流年、同步预设、关系和分项选择', async (t) => {
    const sessionStorage = memoryStorage();
    const localStorage = memoryStorage();
    setGlobal(t, 'localStorage', localStorage);
    setGlobal(t, 'window', { sessionStorage, history: { state: null } });
    const person1 = createDefaultPersonalCase({ id: 'p1', year: '1990' });
    const person2 = createDefaultPersonalCase({ id: 'p2', year: '1992' });
    const record = upsertCompatibilityRecord(person1, person2, {
      method: 'maya', question: '合盘', inputJson: '{}', relationship: 'friendship',
    });
    const url = `/result/maya?mode=compatibility&record=${record.id}`;
    const viewState = {
      compatibilityView: 'single' as const, flowYear: 2028, syncYearsPreset: 'next5' as const,
      relationship: 'friendship' as const, selectedCompatSystems: ['maya' as const],
    };
    const saved: StoredResultSnapshot = {
      url, mode: 'compatibility', activeMethod: 'maya', recordId: record.id, recordUpdatedAt: record.updatedAt,
      featureId: 'compatibility', domainHint: 'personal-chart', viewState,
      initialPayload: { person1: { year: 1990 }, person2: { year: 1992 } },
      initialResult: { data: { saved: true } },
    };
    saveResultSnapshot(saved);
    const parsed = parseWorkspaceLocation('/result/maya', `?mode=compatibility&record=${record.id}`, {
      defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao',
    });
    let opened = false;
    await restoreResultFromLocationAction({
      activeResultMetaRef: { current: { mode: 'personal', domainHint: 'personal-chart', featureId: 'bazi' } },
      setCompatibilityMethod: () => {},
      setPreferredPersonalChartTab: () => {},
      isCurrent: () => true,
      openResult: async (ctx, commit) => {
        commit();
        opened = true;
        assert.deepEqual(ctx.viewState, viewState);
        assert.deepEqual(ctx.initialResult, saved.initialResult);
      },
      navigateToRoute: () => assert.fail('已有匹配快照'),
    }, parsed);
    assert.equal(opened, true);
  });

  test('11 种随机起卦都传递真实分盘数据和子结果元信息', async () => {
    for (const method of randomDivinationMethods) {
      const result = await calculate('random-divination', {
        methods: [method], question: '行动建议', currentTime: '2026-06-15T12:00:00+08:00',
      });
      const selected = result.data.result;
      const payload = resolveBoardPayload('random-divination', result);
      assert.equal(payload.effectiveMethod, method);
      assert.equal(payload.data, selected.data);
      assert.equal(payload.result, selected);
    }
  });

  test('损坏星盘过滤非有限坐标，缺失核心宫位时保留可读文字报告', async (t) => {
    const point = { id: 'sun', name: '太阳', longitude: 27, degreeInSign: 27, sign: '白羊', house: 1 };
    const houses = Array.from({ length: 12 }, (_, i) => ({
      house: i + 1, longitude: i * 30, degreeInSign: 0, sign: '白羊',
    }));
    const data = { points: [null, { ...point, longitude: Infinity }, point], houses: [null, ...houses],
      derived: [null], aspects: [null, { name: '刑相', deviation: '坏字段' }], angles: [null, { name: 7 }] };
    const { loadBrowserStyles, renderBoard } = await import('./render-board');
    loadBrowserStyles(t);
    const { AstrolabeBoard } = await import('../../src/app/components/boards/astro/AstrolabeBoard');
    const valid = await renderBoard(AstrolabeBoard, { method: 'astrolabe', data, result: { data } });
    assert.match(valid, /太阳/);
    assert.doesNotMatch(valid, /Infinity|NaN/);
    const result = { data: { ...data, houses: houses.slice(1) }, summary: { title: '历史星盘' } };
    assert.equal(await renderBoard(AstrolabeBoard, { method: 'astrolabe', data: result.data, result }), '');
    assert.equal(hasReportContent(result, { method: 'astrolabe' }), true);
  });

  test('无 IndexedDB 时更新与新增历史保留本次盘面和其他记录盘面', async (t) => {
    setGlobal(t, 'indexedDB', undefined);
    setGlobal(t, 'localStorage', memoryStorage());
    const save = (id: string, value: number) => saveDivinationRecord({
      id, method: 'tarot', inputJson: JSON.stringify({ id }), question: id, result: { data: { value } },
    });
    await save('old', 1);
    await save('other', 2);
    await save('old', 3);
    await saveDivinationRecord({ id: 'old', method: 'tarot', inputJson: '{"id":"old"}', question: '更新元数据' });
    assert.deepEqual(loadDivinationRecords().map((r) => r.result), [{ data: { value: 3 } }, { data: { value: 2 } }]);
  });

  test('两个并发轮次按 ID 提交各自完整工具消息组，保留当前历史', () => {
    const storage = memoryStorage();
    const session = createEmptyAgentSession();
    const pending = (id: string) => ({ id, role: 'assistant' as const, content: '', createdAt: session.createdAt });
    session.messages = [
      { ...pending('user-a'), role: 'user', content: '甲' }, pending('a'),
      { ...pending('user-b'), role: 'user', content: '乙' }, pending('b'),
    ];
    commitAgentSessions(() => [session], storage);
    const group = (turn: string): AgentApiMessage[] => [
      { role: 'user', content: turn },
      { role: 'assistant', content: null, tool_calls: [{ id: turn, type: 'function', function: { name: 'calculate', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: turn, content: turn },
      { role: 'assistant', content: `回复 ${turn}` },
    ];
    for (const id of ['b', 'a', 'b']) {
      commitAgentSessions(([current]) => [mergeCompletedAgentTurn(current!, {
        ...pending(id), content: `回复 ${id}`, status: 'done',
      }, group(id), (history) => history)], storage);
    }
    const merged = loadAgentSessions(storage)[0]!;
    assert.deepEqual(merged.apiHistoryTurnIds, ['a', 'b']);
    assert.deepEqual(merged.apiHistory.map(({ role, content }) => [role, content]), [...group('a'), ...group('b')].map(({ role, content }) => [role, content]));
    assert.deepEqual(merged.messages.map(({ content }) => content), ['甲', '回复 a', '乙', '回复 b']);
  });

  test('户型图 Blob 写入等待房源事务提交，作废时中止事务', async (t) => {
    const opened = deferred();
    const request = { result: 'profile:house-a' };
    const transaction = {
      oncomplete: () => {},
      onabort: () => {},
      abort() { this.onabort(); },
      objectStore() {
        return { put(_blob: Blob, key: string) { assert.equal(key, 'profile:house-a'); opened.resolve(); return request; } };
      },
    };
    setGlobal(t, 'indexedDB', {
      open() {
        const opening = { onsuccess() {}, result: { transaction: () => transaction, close() {} } };
        queueMicrotask(() => opening.onsuccess());
        return opening;
      },
    });
    const controller = new AbortController();
    let finished = false;
    const write = saveFloorPlanImageBlob('house-a', new Blob(['plan']), controller.signal)
      .then(() => { finished = true; });
    await opened.promise;
    assert.equal(finished, false);
    controller.abort();
    await assert.rejects(write, { name: 'AbortError' });
    const retry = saveFloorPlanImageBlob('house-a', new Blob(['plan']));
    await new Promise<void>((resolve) => setImmediate(resolve));
    transaction.oncomplete();
    await retry;
  });

  const image = (body: string, headers?: Record<string, string>) =>
    new Response(body, { headers: { 'content-type': 'image/webp', ...headers } });
  const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20);
  const assetFile = (path: string, body: string) => ({ path, hash: digest(body), bytes: body.length });

  test('切换皮肤会抢占前序预热，失败批次中止并等待其余下载退出', async () => {
    const origin = 'https://assets-r2.example';
    const cacheStorage = memoryCacheStorage();
    const theme = assetFile('/divination-themes/yue/logo.webp', 'theme');
    const nextTheme = assetFile('/divination-themes/shi/logo.webp', 'shi');
    const failure = assetFile('/divination-themes/bad/logo.webp', 'expected');
    const late = assetFile('/divination-themes/bad/banner.webp', 'late');
    const packageFor = (...files: ReturnType<typeof assetFile>[]) => ({
      fingerprint: digest(files[0]!.hash), bytes: files.reduce((sum, file) => sum + file.bytes, 0), files,
    });
    const startedTheme = deferred();
    const finishTheme = deferred();
    const startedLate = deferred();
    const fail = deferred();
    const releaseLate = deferred();
    let lateSignal: AbortSignal | null | undefined;
    const fetcher: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/theme-assets-manifest.json') return Response.json({ version: 1, packages: {
        'theme:yue': packageFor(theme), 'theme:shi': packageFor(nextTheme), 'theme:bad': packageFor(failure, late),
      } });
      if (path === theme.path) {
        startedTheme.resolve();
        await finishTheme.promise;
        return image('theme');
      }
      if (path === nextTheme.path) {
        assert.equal(init?.signal?.aborted, false);
        return image('shi');
      }
      if (path === failure.path) { await fail.promise; return image('bad bytes'); }
      lateSignal = init?.signal;
      startedLate.resolve();
      await releaseLate.promise;
      return image('late');
    };
    const config = { origin, cacheStorage, fetcher };
    const skinWarm = warmAssetPackageInBackground('theme:yue', config);
    await startedTheme.promise;
    const nextWarm = warmAssetPackageInBackground('theme:shi', config);
    finishTheme.resolve();
    await skinWarm;
    await nextWarm;
    await waitForBackgroundWarmup();
    assert.equal((await ensureAssetPackage('theme:shi', config)).downloaded, 0);
    assert.equal((await ensureAssetPackage('theme:yue', config)).downloaded, 1);

    let rejected = false;
    const batch = ensureAssetPackage('theme:bad', config).catch((err) => { rejected = true; return err; });
    await startedLate.promise;
    const aborted = new Promise<void>((resolve) => lateSignal!.addEventListener('abort', () => resolve(), { once: true }));
    fail.resolve();
    await aborted;
    assert.equal(rejected, false);
    releaseLate.resolve();
    assert.match(String(await batch), /资源校验失败/);
    const cache = await cacheStorage.open('mingyu-remote-assets-v1');
    assert.equal(await cache.match(`${origin}${late.path}?asset=${late.hash}`), undefined);
  });

  test('清缓存后可手动重试离线准备，基础就绪包含默认牌背', async (t) => {
    const cacheStorage = memoryCacheStorage();
    const cardBack = '/cards/lenormand/back.webp';
    const storage = memoryStorage();
    setGlobal(t, 'window', { caches: cacheStorage });
    setGlobal(t, 'caches', cacheStorage);
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'navigator', { onLine: true, connection: { saveData: true }, serviceWorker: {
      controller: { postMessage: (_message: unknown, [port]: MessagePort[]) => port!.postMessage({ version: 'abcdef12', shell: true }) },
    } });
    const shellAssets = ['/assets/index-test.js', '/assets/index-test.css'];
    const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 4 }));
    setGlobal(t, 'fetch', async (url: string) => {
      if (url === '/pwa-offline-manifest.json') {
        return Response.json({ version: 'abcdef12', shellAssets, coreAssets, characterAssets: [] });
      }
      if (url.endsWith('.js')) return new Response('init', { headers: { 'content-type': 'text/javascript' } });
      if (url.endsWith('.css')) return new Response('body {}', { headers: { 'content-type': 'text/css' } });
      return image('back');
    });
    await clearOfflinePackCache();
    assert.equal(getPwaSnapshot().offlinePhase, 'idle');
    await prepareOfflinePack();
    assert.equal(getPwaSnapshot().offlinePhase, 'ready');
    assert.equal(await (await (await cacheStorage.open('mingyu-v2-runtime-abcdef12')).match(cardBack))?.text(), 'back');
  });

  test('外部 AI 弹窗被拦截仍复制并返回可直接打开的网页', async (t) => {
    let copied = '';
    setGlobal(t, 'navigator', { userAgent: '', clipboard: { async writeText(text: string) { copied = text; } } });
    setGlobal(t, 'window', { open: () => null });
    const webUrl = 'https://chat.example/';
    assert.deepEqual(await launchExternalAiClient({ webUrl }, '盘面提示词'), { copied: true, mode: 'none', webUrl });
    assert.equal(copied, '盘面提示词');
  });

  test('远程皮肤支持解析 banner.webp 与卢恩符文牌图/牌背回退', async (t) => {
    const origin = 'https://assets-runes.example';
    const bannerFile = assetFile('/divination-themes/gpt/banner.webp', 'banner');
    const tarotBack = assetFile('/divination-themes/gpt/cards/tarot/back.webp', 'tarot-back');
    const runeCard01 = assetFile('/divination-themes/gpt/cards/runes/01.webp', 'fehu');
    const runeCardSlug = assetFile('/divination-themes/gpt/cards/runes/uruz.webp', 'uruz');
    const runeBack = assetFile('/divination-themes/claude/cards/runes/back.webp', 'runes-back');
    const pkg = (...files: ReturnType<typeof assetFile>[]) => ({
      fingerprint: digest(files[0]!.hash),
      bytes: files.reduce((s, f) => s + f.bytes, 0),
      files,
    });

    setGlobal(t, 'localStorage', memoryStorage());
    setGlobal(t, 'navigator', {
      serviceWorker: { controller: { state: 'activated' } },
    });

    await loadAssetManifest({
      origin,
      forceRefresh: true,
      fetcher: async () =>
        Response.json({
          version: 1,
          packages: {
            'theme:gpt': pkg(bannerFile, tarotBack, runeCard01, runeCardSlug),
            'theme:claude': pkg(runeBack),
          },
        }),
    });

    assert.match(getSkinBannerUrl('gpt', origin) ?? '', /\/_mingyu\/remote-image\?src=/);
    assert.equal(getSkinBannerUrl('claude', origin), null);
    assert.match(getSkinRuneCardUrl('gpt', 1, 'fehu', origin) ?? '', /cards%2Frunes%2F01\.webp/);
    assert.match(getSkinRuneCardUrl('gpt', 2, 'uruz', origin) ?? '', /cards%2Frunes%2Furuz\.webp/);
    assert.equal(getSkinRuneCardUrl('gpt', 3, 'thurisaz', origin), null);
    assert.match(getSkinRuneCardBackUrl('claude', origin) ?? '', /cards%2Frunes%2Fback\.webp/);
    // 未单独提供 runes/back.webp 时回退到同皮肤 tarot/back.webp
    assert.match(getSkinRuneCardBackUrl('gpt', origin) ?? '', /cards%2Ftarot%2Fback\.webp/);
  });

  test('5 类抽牌术数统一抽牌方式文案归一', async (t) => {
    const { loadBrowserStyles } = await import('./render-board');
    loadBrowserStyles(t);
    const { formatCardDrawMethodLabel } = await import('../../src/app/components/boards/cards/card-spread');
    assert.equal(formatCardDrawMethodLabel('random'), '随机抽牌');
    assert.equal(formatCardDrawMethodLabel('随机不放回抽牌'), '随机抽牌');
    assert.equal(formatCardDrawMethodLabel('系统随机抽取（含正逆位）'), '随机抽牌');
    assert.equal(formatCardDrawMethodLabel('Fisher-Yates 洗牌'), '随机抽牌');
    assert.equal(formatCardDrawMethodLabel('interactive'), '逐张亲手抽牌');
    assert.equal(formatCardDrawMethodLabel('界面逐张亲手抽符'), '逐张亲手抽牌');
    assert.equal(formatCardDrawMethodLabel('界面逐张抽牌'), '逐张亲手抽牌');
    assert.equal(formatCardDrawMethodLabel('manual'), '手工录牌');
    assert.equal(formatCardDrawMethodLabel('按牌位手工录入'), '手工录牌');
    assert.equal(formatCardDrawMethodLabel('用户按牌位手工录入'), '手工录牌');
    assert.equal(formatCardDrawMethodLabel('random', 'ssgw'), '随机摇签');
    assert.equal(formatCardDrawMethodLabel('interactive', 'ssgw'), '摇筒亲抽');
    assert.equal(formatCardDrawMethodLabel('manual', 'ssgw'), '直录签号');
  });
});
