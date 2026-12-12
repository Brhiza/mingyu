import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { test, type TestContext, describe } from 'node:test';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  DIVINATION_RECORDS_STORAGE_KEY,
  MAX_PERSONAL_CASES,
  PERSONAL_CASES_STORAGE_KEY,
  createDefaultPersonalCase,
} from '../../src/web/workspace/case-codec';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSettingsWriteLock, withSettingsWriteLock, type SettingsLockToken } from '../../src/lib/settings-lock';
import { getRemoteSkinsVersion, REMOTE_SKINS_LOADED_EVENT, setCustomAssetOriginOverride } from '../../src/web/remote-assets';
import { loadStoredSingleReadings, removeStoredSingleReading, saveStoredSingleReading, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { subscribeWebAiConfig, WEB_AI_CHANGED_EVENT, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import { AGENT_SESSIONS_STORAGE_KEY } from '../../src/web/web-agent-storage';
import { getPersonalCaseById, onCasesStoreChange, savePersonalCase, setActiveCaseId } from '../../src/web/workspace/cases-store';
import { PROFILES_STORAGE_KEY } from '../../src/web/workspace/fengshui-store';
import { DISPLAY_THEME_MODE_STORAGE_KEY, THEME_CHANGED_EVENT } from '../../src/web/workspace/workspace-preferences';
import { subscribeSkinAssets, useSkinArtworkVersion } from '../../src/app/hooks/useSkinArtwork';

describe("cross tab cases and history", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
    const registry = `r7-test:${t.name}`;
    setGlobal(t, registry, modules);
    const hook = registerHooks({
      resolve(specifier, context, next) {
        const parent = context.parentURL?.split('/').at(-1) ?? '';
        const replacement = modules[parent]?.[specifier];
        if (!replacement) return next(specifier, context);
        const path = [registry, parent, specifier].map((part) => `[${JSON.stringify(part)}]`).join('');
        const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      },
    });
    t.after(() => hook.deregister());
  }

  const entry = '/assets/index-r7.js';

  const theme = '/theme-init.js';
  const script = 'export const ready = true;';
  const corruptScript = script.replace('true', '????');

  function memoryStorage(t: TestContext, beforeWrite = (_key: string) => {}) {
    const values = new Map<string, string>();
    const storage: Storage = {
      get length() { return values.size; },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem(key: string, value: string) { beforeWrite(key); values.set(key, value); },
      removeItem: (key: string) => values.delete(key),
      clear: () => values.clear(),
    };
    setGlobal(t, 'localStorage', storage);
    return storage;
  }

  test('selecting case A preserves a birth edit to case B committed by another tab', async (t) => {
    let saveFromOtherTab: (() => void) | undefined;
    let blockRecencyWrite = false;
    const storage = memoryStorage(t, (key) => {
      if (key === PERSONAL_CASES_STORAGE_KEY && blockRecencyWrite) {
        throw new DOMException('Storage full', 'QuotaExceededError');
      }
      if (key !== ACTIVE_CASE_ID_STORAGE_KEY) return;
      const save = saveFromOtherTab;
      saveFromOtherTab = undefined;
      save?.();
    });
    const { deletePersonalCase, loadPersonalCases, savePersonalCase, setActiveCaseId } =
      await import('../../src/web/workspace/cases-store');
    const { buildLocalDataBackupAsync, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const old = '2020-01-01T00:00:00.000Z';
    const first = createDefaultPersonalCase({ id: 'A', year: '1990', updatedAt: old, lastUsedAt: old });
    const second = createDefaultPersonalCase({ id: 'B', year: '1991', updatedAt: old, lastUsedAt: old });
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first, second]));
    let afterEdit: string | null = null;
    saveFromOtherTab = () => {
      savePersonalCase({ year: '1994', month: '3', day: '17' }, 'B');
      afterEdit = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
    };

    const selected = setActiveCaseId('A');
    assert.ok(afterEdit);
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'A');
    assert.equal(selected.updatedAt, old);
    assert.ok(selected.lastUsedAt && selected.lastUsedAt > old);
    const cases = new Map(loadPersonalCases().map((person) => [person.id, person]));
    assert.equal(cases.get('A')?.lastUsedAt, selected.lastUsedAt);
    assert.deepEqual([cases.get('B')?.year, cases.get('B')?.month, cases.get('B')?.day], ['1994', '3', '17']);
    assert.equal(cases.get('B')?.lastUsedAt, cases.get('B')?.updatedAt);

    const backup = await buildLocalDataBackupAsync(storage);
    const exported = JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!) as typeof first[];
    assert.equal(exported.find(({ id }) => id === 'A')?.lastUsedAt, selected.lastUsedAt);
    deletePersonalCase('A');
    storage.clear();
    assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup), storage)).personalCasesAdded, 2);
    assert.equal(loadPersonalCases().find(({ id }) => id === 'A')?.lastUsedAt, selected.lastUsedAt);

    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first]));
    blockRecencyWrite = true;
    assert.equal(setActiveCaseId('A').lastUsedAt, old);
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'A');
  });

  test('cross-tab case saves preserve both edits and a later deletion through stale array writes', async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } = await import('../../src/web/workspace/cases-store');
    const { buildLocalDataBackupAsync, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const old = '2020-01-01T00:00:00.000Z';
    const first = createDefaultPersonalCase({ id: 'A', year: '1990', updatedAt: old });
    const second = createDefaultPersonalCase({ id: 'B', year: '1991', updatedAt: old });
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first, second]));
    const interceptSecondRead = (run: () => void) => {
      const getItem = storage.getItem;
      let reads = 0;
      const pause = t.mock.method(storage, 'getItem', (key: string) => {
        if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
          pause.mock.restore();
          run();
        }
        return getItem(key);
      });
    };

    interceptSecondRead(() => savePersonalCase({ year: '1995' }, 'B'));
    savePersonalCase({ year: '1996' }, 'A');
    const birthYears = (rows: Array<{ id: string; year: string }>) =>
      Object.fromEntries(rows.map(({ id, year }) => [id, year]));
    assert.deepEqual(birthYears(loadPersonalCases()), { A: '1996', B: '1995' });
    const backup = await buildLocalDataBackupAsync(storage);
    assert.deepEqual(Object.keys(backup.items), [PERSONAL_CASES_STORAGE_KEY]);
    assert.deepEqual(birthYears(JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!)), { A: '1996', B: '1995' });

    interceptSecondRead(() => togglePersonalCasePin('B'));
    savePersonalCase({ year: '1997' }, 'A');
    assert.equal(loadPersonalCases().find(({ id }) => id === 'B')?.pinned, true);

    interceptSecondRead(() => deletePersonalCase('B'));
    savePersonalCase({ year: '1998' }, 'A');
    assert.deepEqual(birthYears(loadPersonalCases()), { A: '1998' });
    const afterDeletion = await buildLocalDataBackupAsync(storage);
    assert.deepEqual(birthYears(JSON.parse(afterDeletion.items[PERSONAL_CASES_STORAGE_KEY]!)), { A: '1998' });

    assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup), storage)).personalCasesAdded, 1);
    assert.deepEqual(birthYears(loadPersonalCases()), { A: '1998', B: '1995' });
    storage.clear();
    assert.deepEqual(loadPersonalCases(), []);

    interceptSecondRead(() => savePersonalCase({ name: 'Second tab', year: '1991' }));
    savePersonalCase({ name: 'First tab', year: '1990' });
    const names = (rows: Array<{ name: string }>) => rows.map(({ name }) => name).sort();
    assert.deepEqual(names(loadPersonalCases()), ['First tab', 'Second tab']);
    assert.deepEqual(names(JSON.parse((await buildLocalDataBackupAsync(storage)).items[PERSONAL_CASES_STORAGE_KEY]!)),
      ['First tab', 'Second tab']);
  });

  test('an evicted per-case record stays removed when capacity becomes available again', async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases, savePersonalCase } = await import('../../src/web/workspace/cases-store');
    const oldest = savePersonalCase({ name: 'Oldest' });
    const newer = new Date(Date.parse(oldest.updatedAt) + 1000).toISOString();
    const otherCases = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
      createDefaultPersonalCase({ id: `case-${index}`, updatedAt: newer, lastUsedAt: newer }));
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([oldest, ...otherCases]));

    const added = savePersonalCase({ name: 'Newest' });
    assert.equal(loadPersonalCases().length, MAX_PERSONAL_CASES);
    const remaining = deletePersonalCase(added.id);
    assert.equal(remaining.length, MAX_PERSONAL_CASES - 1);
    assert.equal(remaining.some(({ id }) => id === oldest.id), false);
  });

  test('concurrent saves into the last personal-case slot survive backup, restore, and legacy 3-key migration', async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases, readStoredPersonalCaseRows, savePersonalCase } =
      await import('../../src/web/workspace/cases-store');
    const { buildLocalDataBackupAsync, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const baseTime = Date.parse('2020-01-01T00:00:00.000Z');
    const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) => {
      const time = new Date(baseTime + index).toISOString();
      return createDefaultPersonalCase({ id: `original-${index}`, pinned: index === 0, createdAt: time, updatedAt: time });
    });
    const [pinned, recentlyUsed, oldestUnpinned] = originals;
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
    storage.setItem(`mingyu.v2.personalCaseRecency:${recentlyUsed.id}`, '2021-01-01T00:00:00.000Z');

    let tabB: ReturnType<typeof savePersonalCase> | undefined;
    const getItem = storage.getItem;
    let reads = 0;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
        pause.mock.restore();
        tabB = savePersonalCase({ name: 'Tab B' });
      }
      return getItem(key);
    });
    const tabA = savePersonalCase({ name: 'Tab A' });
    assert.ok(tabB);
    const ids = (rows: unknown[]) => rows.map((row) => (row as { id: string }).id);
    const expected = ids(loadPersonalCases());
    assert.equal(expected.length, MAX_PERSONAL_CASES);
    assert.equal(expected[0], pinned.id);
    assert.ok(expected.includes(recentlyUsed.id));
    assert.deepEqual(new Set(expected.slice(1, 3)), new Set([tabA.id, tabB.id]));
    assert.ok(!expected.includes(oldestUnpinned.id));
    assert.equal(storage.getItem(`mingyu.v2.personalCaseRecency:${recentlyUsed.id}`), null);

    const backup = await buildLocalDataBackupAsync(storage);
    assert.deepEqual(ids(JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!)), expected);
    assert.equal(deletePersonalCase(tabA.id).length, MAX_PERSONAL_CASES - 1);

    storage.clear();
    const restored = await importLocalDataBackupAsync(JSON.stringify(backup), storage);
    assert.equal(restored.personalCasesAdded, MAX_PERSONAL_CASES);
    assert.deepEqual(restored.failedItems, []);
    assert.deepEqual(ids(loadPersonalCases()), expected);

    // One-time migration folds legacy per-case + recency keys into the single cases array and removes old keys.
    const oversized = JSON.stringify([tabA, ...originals, tabB]);
    storage.clear();
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([tabA, ...originals]));
    storage.setItem(`mingyu.v2.personalCase:${tabB.id}`, JSON.stringify(tabB));
    storage.setItem(`mingyu.v2.personalCaseRecency:${recentlyUsed.id}`, '2021-01-01T00:00:00.000Z');
    assert.deepEqual(ids(readStoredPersonalCaseRows(storage)), expected);
    assert.deepEqual(ids(loadPersonalCases()), expected);
    assert.equal(storage.getItem(`mingyu.v2.personalCase:${tabB.id}`), null);
    assert.equal(storage.getItem(`mingyu.v2.personalCaseRecency:${recentlyUsed.id}`), null);

    storage.clear();
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
    storage.setItem(`mingyu.v2.personalCaseRecency:${recentlyUsed.id}`, '2021-01-01T00:00:00.000Z');
    const legacy = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({ [PERSONAL_CASES_STORAGE_KEY]: oversized })), storage);
    assert.equal(legacy.personalCasesAdded, 1);
    assert.equal(legacy.personalCasesSkippedCapacity, 1);
    assert.deepEqual(new Set(ids(loadPersonalCases())), new Set([...originals.map(({ id }) => id), tabA.id]));
  });

  test('a concurrent save that loses the last slot preserves the winner cleanly in the single key', async (t) => {
    const storage = memoryStorage(t);
    const { loadPersonalCases, savePersonalCase } = await import('../../src/web/workspace/cases-store');
    const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
      createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true, createdAt: '2020-01-01T00:00:00.000Z' }));
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2021-01-01T00:00:00.000Z') });

    let tabB: ReturnType<typeof savePersonalCase> | undefined;
    const getItem = storage.getItem;
    let reads = 0;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
        pause.mock.restore();
        t.mock.timers.tick(1);
        tabB = savePersonalCase({ name: 'Tab B', pinned: true });
      }
      return getItem(key);
    });
    assert.throws(() => savePersonalCase({ name: 'Tab A' }), {
      message: '档案已达上限，请取消置顶或删除一条档案后重试。',
    });

    assert.ok(tabB);
    const cases = loadPersonalCases();
    assert.deepEqual(cases.slice(0, -1).map(({ id }) => id).sort(), originals.map(({ id }) => id).sort());
    assert.equal(cases.at(-1)?.id, tabB.id);
    const caseKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key) => key?.startsWith('mingyu.v2.personalCase:'));
    assert.deepEqual(caseKeys, []);
    assert.ok(!storage.getItem(PERSONAL_CASES_STORAGE_KEY)?.includes('Tab A'));
  });

  test('personal case mutations leave legacy cases intact after storage read failures', async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } =
      await import('../../src/web/workspace/cases-store');
    const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
      createDefaultPersonalCase({ id: `legacy-${index}` }));
    const legacy = JSON.stringify(originals);
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, legacy);

    const getItem = storage.getItem;
    const cause = new DOMException('Storage read failed', 'InvalidStateError');
    let faultKey: string | undefined;
    t.mock.method(storage, 'getItem', (key: string) => {
      if (key === faultKey) {
        faultKey = undefined;
        throw cause;
      }
      return getItem(key);
    });
    const readError = /读取本地档案失败/;
    for (const mutate of [
      () => savePersonalCase({ name: 'New case' }),
      () => savePersonalCase({ year: '2000' }, originals[0].id),
      () => deletePersonalCase(originals[0].id),
      () => togglePersonalCasePin(originals[0].id),
    ]) {
      faultKey = PERSONAL_CASES_STORAGE_KEY;
      assert.throws(mutate, readError);
      assert.equal(faultKey, undefined);
      assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), legacy);
      assert.equal(storage.length, 1);
    }

    const enumerate = t.mock.method(storage, 'key', () => { throw cause; });
    assert.throws(() => savePersonalCase({}), readError);
    enumerate.mock.restore();
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), legacy);
    assert.equal(storage.length, 1);

    faultKey = PERSONAL_CASES_STORAGE_KEY;
    assert.deepEqual(loadPersonalCases(), []);
    assert.equal(loadPersonalCases().length, originals.length);
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, '{}');
    assert.throws(() => savePersonalCase({}), readError);
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), '{}');
  });

  test('a capacity eviction aborts when another tab pins or preserves a fresher peer edit over older unpinned records', async (t) => {
    const storage = memoryStorage(t);
    const { loadPersonalCases, savePersonalCase, togglePersonalCasePin } = await import('../../src/web/workspace/cases-store');
    const old = '2020-01-01T00:00:00.000Z';
    const older = '2019-01-01T00:00:00.000Z';
    const pinned = Array.from({ length: MAX_PERSONAL_CASES - 2 }, (_, index) =>
      createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true, createdAt: old, updatedAt: old }));
    const extraPinned = createDefaultPersonalCase({ id: 'pinned-extra', pinned: true, createdAt: old, updatedAt: old });
    const oldest = createDefaultPersonalCase({ id: 'oldest', createdAt: older, updatedAt: older });
    const candidate = createDefaultPersonalCase({ id: 'X', createdAt: old, updatedAt: old });
    const capacityError = { message: '档案已达上限，请取消置顶或删除一条档案后重试。' };

    // Case 1: peer pins the last unpinned record before commit -> CAS retry aborts on capacity.
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([...pinned, extraPinned, candidate]));
    let reads = 0;
    const getItem = storage.getItem;
    const pausePin = t.mock.method(storage, 'getItem', (currentKey: string) => {
      if (currentKey === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
        pausePin.mock.restore();
        togglePersonalCasePin(candidate.id);
      }
      return getItem(currentKey);
    });
    assert.throws(() => savePersonalCase({ name: 'Tab A' }), capacityError);
    let cases = loadPersonalCases();
    assert.equal(cases.length, MAX_PERSONAL_CASES);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.pinned, true);
    assert.equal(cases.some(({ name }) => name === 'Tab A'), false);

    // Case 2: peer edits candidate making it newer -> CAS retry evicts the actually oldest unpinned record instead.
    storage.clear();
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([...pinned, oldest, candidate]));
    reads = 0;
    const pauseEdit = t.mock.method(storage, 'getItem', (currentKey: string) => {
      if (currentKey === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
        pauseEdit.mock.restore();
        savePersonalCase({ year: '1998' }, candidate.id);
      }
      return getItem(currentKey);
    });
    const saved = savePersonalCase({ name: 'Tab A' });
    cases = loadPersonalCases();
    assert.equal(cases.length, MAX_PERSONAL_CASES);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.year, '1998');
    assert.equal(cases.some(({ id }) => id === saved.id), true);
    assert.equal(cases.some(({ id }) => id === oldest.id), false);
  });

  test('backup import rolls back its capacity eviction if another tab edits the candidate', async (t) => {
    const storage = memoryStorage(t);
    const { loadPersonalCases, savePersonalCase } = await import('../../src/web/workspace/cases-store');
    const { importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const old = '2020-01-01T00:00:00.000Z';
    const pinned = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
      createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true }));
    const candidate = createDefaultPersonalCase({ id: 'eviction-candidate', year: '1990', createdAt: old, updatedAt: old });
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([...pinned, candidate]));
    const incoming = createDefaultPersonalCase({ id: 'from-backup', pinned: true });
    const backup = encodeBackupPayload({ [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify([incoming]) });
    const getItem = storage.getItem;
    let reads = 0;
    const pause = t.mock.method(storage, 'getItem', (key: string) => {
      if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
        pause.mock.restore();
        savePersonalCase({ year: '1998' }, candidate.id);
      }
      return getItem(key);
    });

    const summary = await importLocalDataBackupAsync(JSON.stringify(backup), storage);

    assert.equal(summary.personalCasesAdded, 0);
    assert.deepEqual(summary.failedItems, [PERSONAL_CASES_STORAGE_KEY]);
    const cases = loadPersonalCases();
    assert.equal(cases.length, MAX_PERSONAL_CASES);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.year, '1998');
    assert.equal(cases.some(({ id }) => id === incoming.id), false);
  });

  for (const action of ['edit', 'pin'] as const) {
    test(`an in-flight case ${action} respects a peer delete`, async (t) => {
      const storage = memoryStorage(t);
      const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } =
        await import('../../src/web/workspace/cases-store');
      const person = savePersonalCase({ year: '1990' });
      if (action === 'pin') togglePersonalCasePin(person.id);
      const getItem = storage.getItem;
      let reads = 0;
      const pause = t.mock.method(storage, 'getItem', (key: string) => {
        if (key === PERSONAL_CASES_STORAGE_KEY && ++reads === 2) {
          pause.mock.restore();
          deletePersonalCase(person.id);
        }
        return getItem(key);
      });

      assert.throws(() => action === 'pin'
        ? togglePersonalCasePin(person.id)
        : savePersonalCase({ year: '1991' }, person.id), {
        message: '此档案已删除，无法保存原记录。可将当前资料另存为新档案。',
      });
      const listed = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY)!);
      assert.deepEqual(listed, []);
      assert.deepEqual(loadPersonalCases(), []);
    });
  }

  test('compatibility mutations preserve the stored records after failed or corrupt reads', async (t) => {
    const storage = memoryStorage(t);
    const { deleteCompatibilityRecord, loadCompatibilityRecords, upsertCompatibilityRecord } =
      await import('../../src/web/workspace/cases-store');
    const first = upsertCompatibilityRecord({ name: '甲' }, { name: '乙' });
    const second = upsertCompatibilityRecord({ name: '丙' }, { name: '丁' });
    const original = storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!;
    const getItem = storage.getItem;
    let failNextRead = false;
    t.mock.method(storage, 'getItem', (key: string) => {
      if (failNextRead && key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
        failNextRead = false;
        throw new DOMException('Storage read failed', 'InvalidStateError');
      }
      return getItem(key);
    });
    for (const mutate of [
      () => upsertCompatibilityRecord({ name: '甲' }, { name: '乙' }, { question: '更改' }),
      () => deleteCompatibilityRecord(first.id),
    ]) {
      storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, original);
      failNextRead = true;
      assert.throws(mutate, /读取本地合盘记录失败/);
      assert.equal(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY), original);
      for (const raw of ['{}', '[']) {
        storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, raw);
        assert.throws(mutate, /本地合盘记录数据损坏/);
        assert.equal(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY), raw);
        assert.deepEqual(loadCompatibilityRecords(), []);
      }
    }
    storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, JSON.stringify([null, first, second]));
    failNextRead = true;
    assert.deepEqual(loadCompatibilityRecords(), []);
    assert.deepEqual(deleteCompatibilityRecord(first.id).map(({ id }) => id), [second.id]);
    assert.deepEqual(JSON.parse(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY)!), JSON.parse(JSON.stringify([second])));
  });

  test('compatibility upsert, deletion and backup import preserve peer mutations', async (t) => {
    const storage = memoryStorage(t);
    const { deleteCompatibilityRecord, loadCompatibilityRecords, upsertCompatibilityRecord } =
      await import('../../src/web/workspace/cases-store');
    const { buildLocalDataBackupAsync, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const savePair = (name: string, question?: string) =>
      upsertCompatibilityRecord({ name }, { name: 'Partner' }, { question });
    const deleted = savePair('Deleted');
    const edited = savePair('Edited', 'Original');
    const getItem = storage.getItem;
    let peerMutation: (() => void) | undefined;
    t.mock.method(storage, 'getItem', (key: string) => {
      const value = getItem(key);
      if (key === COMPATIBILITY_RECORDS_STORAGE_KEY) {
        const run = peerMutation;
        peerMutation = undefined;
        run?.();
      }
      return value;
    });

    peerMutation = () => {
      deleteCompatibilityRecord(deleted.id);
      savePair('Edited', 'Peer edit');
    };
    const added = savePair('New');
    const records = loadCompatibilityRecords();
    assert.deepEqual(new Set(records.map(({ id }) => id)), new Set([added.id, edited.id]));
    assert.equal(records.find(({ id }) => id === edited.id)?.question, 'Peer edit');

    peerMutation = () => { deleteCompatibilityRecord(added.id); };
    assert.throws(() => savePair('New', 'Stale edit'), /该合盘记录已删除/);
    assert.deepEqual(loadCompatibilityRecords().map(({ id }) => id), [edited.id]);

    const toDelete = savePair('Delete while saving');
    peerMutation = () => { savePair('Edited', 'Survives local delete'); };
    assert.equal(deleteCompatibilityRecord(toDelete.id)[0]?.question, 'Survives local delete');

    const backup = encodeBackupPayload({
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([edited, added]),
    });
    peerMutation = () => { deleteCompatibilityRecord(edited.id); };
    const restored = await importLocalDataBackupAsync(JSON.stringify(backup), storage);
    assert.equal(restored.compatibilityAdded, 1);
    assert.deepEqual(restored.failedItems, []);
    const exported = JSON.parse((await buildLocalDataBackupAsync(storage)).items[COMPATIBILITY_RECORDS_STORAGE_KEY]!) as Array<{ id: string }>;
    assert.deepEqual(exported.map(({ id }) => id), [added.id]);
  });

  function memoryHistoryDb(t: TestContext) {
    const metadata = new Map<string, { id: string; independentDraw?: true }>();
    const originals = new Map<string, { id: string; result: unknown }>();
    const request = <T>(result: T) => {
      const pending = { result, onsuccess() {} };
      queueMicrotask(() => pending.onsuccess());
      return pending;
    };
    const db = {
      transaction() {
        let aborted = false;
        const tx = {
          oncomplete() {},
          onabort() {},
          abort() {
            aborted = true;
            this.onabort();
          },
          objectStore(name: string) {
            assert.ok(name === HISTORY_META_STORE || name === HISTORY_RESULT_STORE);
            const rows = name === HISTORY_META_STORE ? metadata : originals;
            return {
              getAll: () => request([...rows.values()]),
              get: (id: string) => request(rows.get(id)),
              put: (row: { id: string; result: unknown }) => rows.set(row.id, structuredClone(row)),
              delete: (id: string) => rows.delete(id),
            };
          },
        };
        setImmediate(() => { if (!aborted) tx.oncomplete(); });
        return tx;
      },
    };
    setGlobal(t, 'indexedDB', { open: () => request(db) });
    return metadata;
  }

  test('history saves and deletes migrate legacy local records once and operate solely on IndexedDB', async (t) => {
    const storage = memoryStorage(t);
    const database = memoryHistoryDb(t);
    const { deleteDivinationRecord, loadDivinationRecordResult, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
    const raw = JSON.stringify([{
      id: 'local-only', type: 'divination', method: 'tarot', question: '本地原盘',
      result: { data: { cards: ['世界'] } },
    }]);
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
    const entry = {
      id: 'db-only', method: 'tarot' as const, question: '数据库原盘',
      result: { data: { cards: ['星星'] } },
    };
    assert.equal((await saveDivinationRecord(entry))?.id, 'db-only');
    assert.equal(database.has('db-only'), true);
    assert.equal(database.has('local-only'), true);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

    assert.deepEqual((await deleteDivinationRecord('db-only')).map(({ id }) => id), ['local-only']);
    assert.equal(Object.hasOwn(database.get('db-only')!, 'tombstoned'), true);
    assert.deepEqual(await loadDivinationRecordResult('local-only'), { data: { cards: ['世界'] } });
  });

  test('async history import rejects unreadable or corrupt legacy local history before mutating IndexedDB', async (t) => {
    const storage = memoryStorage(t);
    const database = memoryHistoryDb(t);
    const { importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const record = {
      id: 'local-only', type: 'divination', method: 'tarot', question: '本地原盘',
      result: { data: { cards: ['世界'] } },
    };
    const raw = JSON.stringify([record]);
    const incoming = { ...record, id: 'imported', question: '导入原盘' };
    const backup = JSON.stringify(encodeBackupPayload({ [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([incoming]) }));
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
    const getItem = storage.getItem.bind(storage);
    const cause = new DOMException('Storage read failed', 'InvalidStateError');
    storage.getItem = (key) => {
      if (key === DIVINATION_RECORDS_STORAGE_KEY) throw cause;
      return getItem(key);
    };

    await assert.rejects(importLocalDataBackupAsync(backup, storage), { message: /读取本地备份记录失败/, cause });
    assert.equal(database.has(incoming.id), false);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

    storage.getItem = getItem;
    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, '[');
    await assert.rejects(importLocalDataBackupAsync(backup, storage), /读取本地备份记录失败/);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), '[');

    storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
    storage.getItem = (key) => {
      if (key === DIVINATION_RECORDS_STORAGE_KEY) throw new DOMException('Storage access denied', 'SecurityError');
      return getItem(key);
    };
    const policyBackup = JSON.stringify(encodeBackupPayload({
      [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ ...incoming, id: 'policy-import' }]),
    }));
    const restored = await importLocalDataBackupAsync(policyBackup, storage);
    assert.equal(restored.historyAdded, 1);
    assert.deepEqual(restored.failedItems, []);
    assert.equal(database.has('policy-import'), true);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);
  });

  test('backup export migrates local history once and falls back cleanly on SecurityError while rejecting non-policy read errors', async (t) => {
    const storage = memoryStorage(t);
    const database = memoryHistoryDb(t);
    const dbFactory = globalThis.indexedDB;
    const { exportAllDivinationRecordsForBackup, loadDivinationRecords, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
    const { buildLocalDataBackupAsync, downloadLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const getItem = storage.getItem.bind(storage);
    let readError: Error | DOMException | undefined;
    storage.getItem = (key) => {
      if (readError && key === DIVINATION_RECORDS_STORAGE_KEY) throw readError;
      return getItem(key);
    };

    const localResult = { data: { cards: ['世界'] } };
    const dbResult = { data: { cards: ['星星'] } };
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
    assert.ok(await saveDivinationRecord({ id: 'local-cast', method: 'tarot', question: '第一问', result: localResult }));
    globalThis.indexedDB = dbFactory;
    assert.ok(await saveDivinationRecord({ id: 'db-cast', method: 'tarot', question: '第二问', result: dbResult }));
    assert.equal(database.has('local-cast'), true);
    assert.equal(database.has('db-cast'), true);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

    const failure = { message: '读取本地备份记录失败，请检查浏览器存储状态后重试。' };
    for (const cause of [
      new Error('Storage read failed'),
      new TypeError('Invalid storage read'),
      new DOMException('Storage quota exceeded', 'QuotaExceededError'),
      new DOMException('Invalid storage data', 'DataError'),
    ]) {
      readError = cause;
      await assert.rejects(exportAllDivinationRecordsForBackup(), { ...failure, cause });
      await assert.rejects(buildLocalDataBackupAsync(), failure);
    }
    await assert.rejects(downloadLocalDataBackupAsync(), failure);

    for (const cause of [
      new DOMException('Storage access denied', 'SecurityError'),
      Object.assign(new Error('Storage access denied'), { name: 'SecurityError' }),
    ]) {
      readError = cause;
      const backup = await buildLocalDataBackupAsync();
      const records = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!) as Array<{ id: string; result: unknown }>;
      assert.deepEqual(Object.fromEntries(records.map(({ id, result }) => [id, result])), {
        'local-cast': localResult, 'db-cast': dbResult,
      });
    }
    await assert.rejects(downloadLocalDataBackupAsync(undefined, { localOnly: true }), failure);
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
    await assert.rejects(buildLocalDataBackupAsync(), failure);
    assert.deepEqual(loadDivinationRecords(), []);
    globalThis.indexedDB = dbFactory;

    readError = undefined;
    for (const corrupt of ['[', '{}', '[null]']) {
      storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, corrupt);
      await assert.rejects(buildLocalDataBackupAsync(), failure);
      await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), failure);
    }
    storage.removeItem(DIVINATION_RECORDS_STORAGE_KEY);
    const backup = await buildLocalDataBackupAsync();
    const records = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!) as Array<{ id: string; result: unknown }>;
    assert.deepEqual(Object.fromEntries(records.map(({ id, result }) => [id, result])), {
      'local-cast': localResult, 'db-cast': dbResult,
    });
  });

  test('backup export fails on unreadable or corrupt local cases, sessions and settings', async (t) => {
    const storage = memoryStorage(t);
    memoryHistoryDb(t);
    const dbFactory = globalThis.indexedDB;
    const {
      BACKUP_ARRAY_KEYS, BACKUP_SCALAR_KEYS, buildLocalDataBackupAsync,
    } = await import('../../src/web/workspace/data-backup');
    const getItem = storage.getItem.bind(storage);
    let unreadableKey = '';
    let cause = new DOMException('Storage read failed', 'InvalidStateError');
    storage.getItem = (key) => {
      if (key === unreadableKey) throw cause;
      return getItem(key);
    };
    const failure = { message: '读取本地备份记录失败，请检查浏览器存储状态后重试。', cause };
    for (const key of [...BACKUP_ARRAY_KEYS, ...BACKUP_SCALAR_KEYS]) {
      unreadableKey = key;
      await assert.rejects(buildLocalDataBackupAsync(storage), failure);
      await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), failure);
    }
    unreadableKey = '';

    for (const key of [
      ...BACKUP_ARRAY_KEYS.filter((key) => key !== DIVINATION_RECORDS_STORAGE_KEY),
      'mingyu.v2.externalAiJump.v1',
      'mingyu_workspace_preferences_v5',
      'mingyu:global-rules:v1',
    ]) {
      for (const corrupt of ['', '{', 'null']) {
        storage.setItem(key, corrupt);
        await assert.rejects(buildLocalDataBackupAsync(storage), /本地备份数据损坏/);
        await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), /本地备份数据损坏/);
      }
      storage.removeItem(key);
    }

    unreadableKey = PERSONAL_CASES_STORAGE_KEY;
    cause = new DOMException('Storage access blocked', 'SecurityError');
    const denied = { ...failure, cause };
    storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, '[]');
    assert.deepEqual((await buildLocalDataBackupAsync()).items, { [COMPATIBILITY_RECORDS_STORAGE_KEY]: '[]' });
    await assert.rejects(buildLocalDataBackupAsync(storage, { localOnly: true }), denied);
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined });
    await assert.rejects(buildLocalDataBackupAsync(), denied);
    Object.defineProperty(globalThis, 'indexedDB', { value: dbFactory });

    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw cause; } });
    assert.deepEqual((await buildLocalDataBackupAsync()).items, {});
    await assert.rejects(buildLocalDataBackupAsync(undefined, { localOnly: true }), denied);
    cause = new DOMException('Storage getter failed', 'InvalidStateError');
    await assert.rejects(buildLocalDataBackupAsync(), { ...failure, cause });
  });

  class TestElement extends EventTarget {
    children: TestElement[] = [];
    classList = { toggle() {}, remove() {} };
    attributes = new Map<string, string>();
    hidden = false;
    textContent = '';
    value = '';

    constructor(readonly tag: string) { super(); }
    setAttribute(key: string, value: string) { this.attributes.set(key, value); }
    getAttribute(key: string) { return this.attributes.get(key) ?? null; }
    removeAttribute(key: string) { this.attributes.delete(key); }
    append(...children: TestElement[]) { this.children.push(...children); }
    appendChild(child: TestElement) { this.append(child); }
    replaceChildren(...children: TestElement[]) { this.children = children; }
    querySelectorAll(tag: string): TestElement[] {
      return this.children.flatMap((child) => [
        ...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag),
      ]);
    }
    querySelector(tag: string) { return this.querySelectorAll(tag)[0] ?? null; }
  }

  function reactHarness(t: TestContext) {
    const slots: unknown[] = [];
    const effects = new Map<number, { deps?: readonly unknown[]; cleanup?: () => void }>();
    const queue: (() => void)[] = [];
    let cursor = 0;
    const useState = <T>(initial: T | (() => T)) => {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
      return [slots[slot] as T, (value: T | ((current: T) => T)) => {
        slots[slot] = typeof value === 'function' ? (value as (current: T) => T)(slots[slot] as T) : value;
      }] as const;
    };
    const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
      const slot = cursor++;
      const previous = effects.get(slot);
      if (deps && previous?.deps?.length === deps.length &&
          deps.every((value, i) => Object.is(previous.deps?.[i], value))) return;
      queue.push(() => {
        previous?.cleanup?.();
        const cleanup = run();
        effects.set(slot, { deps, cleanup: cleanup || undefined });
      });
    };
    t.after(() => [...effects.values()].reverse().forEach(({ cleanup }) => cleanup?.()));
    return {
      hooks: {
        useState, useEffect, useLayoutEffect: useEffect,
        useRef: <T>(current: T) => useState({ current })[0],
        useCallback: <T>(callback: T) => useState(() => callback)[0],
        useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
      },
      render<T>(component: () => T) {
        cursor = 0;
        const view = component();
        queue.splice(0).forEach((run) => run());
        return view;
      },
    };
  }

  function findReactProps(tree: unknown, predicate: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const found = findReactProps(child, predicate);
        if (found) return found;
      }
    } else if (tree && typeof tree === 'object' && 'props' in tree) {
      const props = tree.props as Record<string, unknown>;
      return predicate(props) ? props : findReactProps(props.children, predicate);
    }
  }

  test('backup import refreshes default chart, default divination method and settings saved after reopening', async (t) => {
    const workspace = reactHarness(t);
    const modal = reactHarness(t);
    const storage = memoryStorage(t);
    const root = new TestElement('html');
    setGlobal(t, 'document', { documentElement: root });
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, requestAnimationFrame: () => 1 }));
    setGlobal(t, 'navigator', { onLine: false });
    mockImports(t, {
      'useWorkspacePreferences.ts': { react: workspace.hooks },
      'SettingsModal.tsx': { react: modal.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
    });
    const catalog = await import('../../src/app/workspace-catalog');
    const { useWorkspacePreferences } = await import('../../src/app/hooks/useWorkspacePreferences');
    const { SettingsModal } = await import('../../src/app/components/SettingsModal');
    const { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
    const rules = await import('../../src/web/web-settings');
    const initial = { ...catalog.DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
    catalog.saveWorkspacePreferences(initial);
    const current = () => workspace.render(useWorkspacePreferences).preferences;
    assert.deepEqual(current(), initial);
    let savedRules: ReturnType<typeof rules.loadGlobalRules> | undefined;
    let open = true;
    const show = (preferences = current()) => modal.render(() => SettingsModal({
      open, preferences, birthPlaceModal: {} as never, onOpenAiConnect() {},
      onOpenChange(next) { open = next; },
      onSaveAll(nextPrefs, nextRules) {
        catalog.saveWorkspacePreferences(nextPrefs);
        savedRules = nextRules;
      },
    }));
    show();
    catalog.applyWorkspaceTheme('blossom');
    assert.deepEqual(current(), initial);

    const next = { ...initial, defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' };
    const importedRules = { prompt: { includeClassics: !rules.DEFAULT_GLOBAL_RULES.prompt.includeClassics } };
    const backup = await importLocalDataBackupAsync(JSON.stringify({
      format: BACKUP_FORMAT_TAG, schemaVersion: 1,
      items: {
        mingyu_workspace_preferences_v5: JSON.stringify(next),
        'mingyu-theme-mode': 'dark',
        [rules.GLOBAL_RULES_STORAGE_KEY]: JSON.stringify(importedRules),
      },
    }));
    assert.equal(backup.settingsRestored, 3);
    // The open form sees restored values even before its parent re-renders with updated preferences.
    const updated = findReactProps(show(initial), (props) => 'draft' in props && 'colorScheme' in props);
    assert.deepEqual(updated?.draft, next);
    assert.equal(updated?.colorScheme, 'dark');
    assert.deepEqual(current(), next);
    open = false;
    show();
    open = true;
    show();
    const done = findReactProps(show(), (props) => props.children === '完成');
    assert.equal(typeof done?.onClick, 'function');
    (done!.onClick as () => void)();
    assert.equal(open, false);
    assert.deepEqual(catalog.readWorkspacePreferences(), next);
    assert.equal(savedRules, undefined);
    assert.equal(rules.loadGlobalRules().prompt.includeClassics, importedRules.prompt.includeClassics);
  });
});

describe("web sync and cas hardening", () => {
  function installBrowserEnv(t: test.TestContext) {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    const store = new Map<string, string>();
    const storage: Storage = {
      get length() { return store.size; },
      clear() { store.clear(); },
      getItem(key: string) { return store.has(key) ? store.get(key)! : null; },
      key(index: number) { return Array.from(store.keys())[index] ?? null; },
      removeItem(key: string) { store.delete(key); },
      setItem(key: string, value: string) { store.set(key, String(value)); },
    };
    const win = Object.assign(new EventTarget(), { localStorage: storage });
    (globalThis as { window?: unknown }).window = win;
    (globalThis as { localStorage?: unknown }).localStorage = storage;
    t.after(() => {
      (globalThis as { window?: unknown }).window = prevWindow;
      (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    });
    return { win, storage };
  }

  function fireStorageEvent(win: EventTarget, key: string | null) {
    const ev = Object.assign(new Event('storage'), { key });
    win.dispatchEvent(ev);
  }

  test('subscribeWebAiConfig reacts to pendingWrite commit events and same-tab changes', (t) => {
    const { win } = installBrowserEnv(t);
    let calls = 0;
    const unsub = subscribeWebAiConfig(() => { calls += 1; });
    t.after(unsub);

    fireStorageEvent(win, 'unrelated.key');
    assert.equal(calls, 0);

    fireStorageEvent(win, 'mingyu.v2.ai.pendingWrite');
    assert.equal(calls, 1);

    fireStorageEvent(win, WEB_AI_STORAGE_KEYS.mode);
    assert.equal(calls, 2);

    win.dispatchEvent(new Event(WEB_AI_CHANGED_EVENT));
    assert.equal(calls, 3);
  });

  test('onCasesStoreChange ignores unrelated cross-tab keys and notifies on case/compat/clear events', (t) => {
    const { win } = installBrowserEnv(t);
    let calls = 0;
    const unsub = onCasesStoreChange(() => { calls += 1; });
    t.after(unsub);

    for (const unrelated of [DISPLAY_THEME_MODE_STORAGE_KEY, AGENT_SESSIONS_STORAGE_KEY, PROFILES_STORAGE_KEY, WEB_AI_STORAGE_KEYS.model]) {
      fireStorageEvent(win, unrelated);
    }
    assert.equal(calls, 0);

    fireStorageEvent(win, PERSONAL_CASES_STORAGE_KEY);
    fireStorageEvent(win, ACTIVE_CASE_ID_STORAGE_KEY);
    fireStorageEvent(win, COMPATIBILITY_RECORDS_STORAGE_KEY);
    fireStorageEvent(win, null);
    assert.equal(calls, 4);
  });

  test('setActiveCaseId skips recency overwrite when another tab concurrently edits PERSONAL_CASES_STORAGE_KEY', (t) => {
    const { storage } = installBrowserEnv(t);
    const saved = savePersonalCase({ name: '原名', year: '1992', month: '5', day: '10', timeIndex: 4 });
    const rawGet = storage.getItem.bind(storage);
    let injectedPeerEdit = false;
    let readsAfterActive = 0;
    storage.getItem = (key: string) => {
      const value = rawGet(key);
      if (key === PERSONAL_CASES_STORAGE_KEY && !injectedPeerEdit) {
        // setActiveCaseId reads PERSONAL_CASES_STORAGE_KEY via getPersonalCaseById, then again before recency write,
        // then writePersonalCaseRows re-reads liveRaw for CAS comparison.
        readsAfterActive += 1;
        if (readsAfterActive === 3 && value) {
          injectedPeerEdit = true;
          const rows = JSON.parse(value) as Array<{ id: string; name: string }>;
          rows[0]!.name = '并发改名';
          const updated = JSON.stringify(rows);
          storage.setItem(PERSONAL_CASES_STORAGE_KEY, updated);
          return updated;
        }
      }
      return value;
    };

    setActiveCaseId(saved.id);
    storage.getItem = rawGet;
    assert.equal(injectedPeerEdit, true);
    assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), saved.id);
    assert.equal(getPersonalCaseById(saved.id)?.name, '并发改名');
  });

  test('createSettingsWriteLock shares a single in-process serialization queue with withSettingsWriteLock', async (t) => {
    installBrowserEnv(t);
    const peerLock = createSettingsWriteLock();
    assert.equal(peerLock, withSettingsWriteLock);

    const gate = Promise.withResolvers<void>();
    const order: string[] = [];
    const first = withSettingsWriteLock(async () => {
      order.push('a-start');
      await gate.promise;
      order.push('a-end');
    });
    const second = peerLock(() => {
      order.push('b-run');
    });
    assert.deepEqual(order, ['a-start']);
    gate.resolve();
    await Promise.all([first, second]);
    assert.deepEqual(order, ['a-start', 'a-end', 'b-run']);
  });

  test('subscribeSkinAssets notifies once per controllerchange without re-dispatching REMOTE_SKINS_LOADED_EVENT', () => {
    const sw = new EventTarget();
    const host = Object.assign(new EventTarget(), { navigator: { serviceWorker: sw } });
    let skinEventCount = 0;
    let callbackCount = 0;
    host.addEventListener(REMOTE_SKINS_LOADED_EVENT, () => { skinEventCount += 1; });

    const unsub = subscribeSkinAssets(host as unknown as Window, () => { callbackCount += 1; });
    sw.dispatchEvent(new Event('controllerchange'));
    assert.equal(callbackCount, 1);
    assert.equal(skinEventCount, 0);

    host.dispatchEvent(new Event(THEME_CHANGED_EVENT));
    assert.equal(callbackCount, 2);
    unsub();
    sw.dispatchEvent(new Event('controllerchange'));
    assert.equal(callbackCount, 2);
  });

  test('useSkinArtworkVersion uses useSyncExternalStore without first-mount double render and detects pre-subscribe skin updates', (t) => {
    const { win } = installBrowserEnv(t);
    t.after(() => setCustomAssetOriginOverride(null));

    const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
      .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    let capturedSubscribe!: (listener: () => void) => () => void;
    let capturedGetSnapshot!: () => number;
    let capturedGetServerSnapshot: (() => number) | undefined;

    const prevH = dispatcher.H;
    dispatcher.H = {
      useSyncExternalStore<T>(subscribe: (listener: () => void) => () => void, getSnapshot: () => T, getServerSnapshot?: () => T) {
        capturedSubscribe = subscribe;
        capturedGetSnapshot = getSnapshot as () => number;
        capturedGetServerSnapshot = getServerSnapshot as (() => number) | undefined;
        return getSnapshot();
      },
    };
    let firstRenderValue!: number;
    try {
      firstRenderValue = useSkinArtworkVersion();
    } finally {
      dispatcher.H = prevH;
    }

    assert.equal(typeof capturedGetServerSnapshot, 'function');
    let notifyCount = 0;
    const unsub = capturedSubscribe(() => { notifyCount += 1; });
    t.after(unsub);
    // Zero first-mount double render: re-reading snapshot right after subscribe returns the exact same value.
    assert.equal(capturedGetSnapshot(), firstRenderValue);
    assert.equal(notifyCount, 0);

    // Event after subscribe increments snapshot and notifies listener once.
    win.dispatchEvent(new Event(THEME_CHANGED_EVENT));
    assert.equal(notifyCount, 1);
    const afterTheme = capturedGetSnapshot();
    assert.equal(afterTheme, firstRenderValue + 1);
    unsub();

    // Pre-subscribe remote skin update changes getRemoteSkinsVersion() and is reflected on next snapshot read.
    const versionBefore = getRemoteSkinsVersion();
    setCustomAssetOriginOverride('https://assets.example.test');
    assert.ok(getRemoteSkinsVersion() > versionBefore);
    assert.equal(capturedGetSnapshot(), afterTheme + 1);

    // SSR renderToStaticMarkup works cleanly with getServerSnapshot.
    function Probe() {
      return React.createElement('span', null, String(useSkinArtworkVersion()));
    }
    assert.match(renderToStaticMarkup(React.createElement(Probe)), /^<span>\d+<\/span>$/);
  });

  test('withSettingsWriteLock supports sync re-entrancy and async token forwarding while preserving FIFO isolation', async (t) => {
    const { win } = installBrowserEnv(t);
    // 1. Synchronous re-entrancy without Web Locks does not deadlock.
    const nestedSync = withSettingsWriteLock(() => withSettingsWriteLock(() => 'nested-ok'));
    assert.equal(nestedSync, 'nested-ok');

    // 2. Async token forwarding across await works while concurrent callers without token stay FIFO.
    const gate = Promise.withResolvers<void>();
    const order: string[] = [];
    let leakedToken!: SettingsLockToken;
    const outer = withSettingsWriteLock(async (token) => {
      leakedToken = token;
      order.push('outer-start');
      await gate.promise;
      const innerResult = withSettingsWriteLock(() => {
        order.push('inner-with-token');
        return 'inner-ok';
      }, { token });
      assert.equal(innerResult, 'inner-ok');
      order.push('outer-end');
      return 'outer-ok';
    });
    const concurrent = withSettingsWriteLock(() => {
      order.push('concurrent');
    });
    assert.deepEqual(order, ['outer-start']);
    gate.resolve();
    assert.equal(await outer, 'outer-ok');
    await concurrent;
    assert.deepEqual(order, ['outer-start', 'inner-with-token', 'outer-end', 'concurrent']);

    // 3. Expired token does not bypass an active lock held by another caller.
    const gate2 = Promise.withResolvers<void>();
    const order2: string[] = [];
    const holder = withSettingsWriteLock(async () => {
      order2.push('holder-start');
      await gate2.promise;
      order2.push('holder-end');
    });
    const staleTokenAttempt = withSettingsWriteLock(() => {
      order2.push('stale-token-ran');
    }, { token: leakedToken });
    assert.deepEqual(order2, ['holder-start']);
    gate2.resolve();
    await Promise.all([holder, staleTokenAttempt]);
    assert.deepEqual(order2, ['holder-start', 'holder-end', 'stale-token-ran']);

    // 4. Sync re-entrancy under a non-reentrant Web Locks mock does not deadlock.
    let held = false;
    let webLockCalls = 0;
    Object.defineProperty(win, 'navigator', {
      configurable: true,
      value: {
        locks: {
          async request<T>(_name: string, callback: () => T | Promise<T>): Promise<T> {
            if (held) throw new Error('deadlock: non-reentrant lock re-acquired');
            webLockCalls += 1;
            held = true;
            try {
              return await callback();
            } finally {
              held = false;
            }
          },
        },
      },
    });
    const webLockNested = await withSettingsWriteLock((token) =>
      withSettingsWriteLock(() => withSettingsWriteLock(() => 'web-lock-ok', { token })));
    assert.equal(webLockNested, 'web-lock-ok');
    assert.equal(webLockCalls, 1);
  });

  test('single-reading-storage retries CAS on concurrent edit and serializes via Web Locks when available', async (t) => {
    const { win, storage } = installBrowserEnv(t);
    const makeEntry = (key: string, content: string, updatedAt: string) => ({
      key,
      model: 'builtin',
      updatedAt,
      messages: [{ role: 'assistant' as const, content }],
    });

    // Sync return without Web Locks + CAS single-retry preserves peer edit.
    assert.equal(saveStoredSingleReading(makeEntry('first', '初版', '2026-12-01T00:00:00Z')), true);
    const rawGet = storage.getItem.bind(storage);
    let reads = 0;
    let injected = false;
    storage.getItem = (key: string) => {
      const val = rawGet(key);
      if (key === SINGLE_READINGS_STORAGE_KEY && !injected) {
        reads += 1;
        if (reads === 2 && val) {
          injected = true;
          const rows = JSON.parse(val) as unknown[];
          rows.push(makeEntry('peer', '并发写入', '2026-12-02T00:00:00Z'));
          const updated = JSON.stringify(rows);
          storage.setItem(SINGLE_READINGS_STORAGE_KEY, updated);
          return updated;
        }
      }
      return val;
    };
    assert.equal(saveStoredSingleReading(makeEntry('mine', '本标签写入', '2026-12-03T00:00:00Z')), true);
    storage.getItem = rawGet;
    assert.equal(injected, true);
    const keys = loadStoredSingleReadings().map((item) => item.key);
    assert.deepEqual(keys, ['mine', 'peer', 'first']);

    // With Web Locks present, save/remove serialize with withSettingsWriteLock.
    const queue: Array<() => void> = [];
    let locked = false;
    Object.defineProperty(win, 'navigator', {
      configurable: true,
      value: {
        locks: {
          request<T>(_name: string, callback: () => T | Promise<T>): Promise<T> {
            const run = () => {
              locked = true;
              return Promise.resolve().then(callback).finally(() => {
                locked = false;
                queue.shift()?.();
              });
            };
            if (!locked) return run();
            return new Promise<T>((resolve, reject) => {
              queue.push(() => { void run().then(resolve, reject); });
            });
          },
        },
      },
    });

    const gate = Promise.withResolvers<void>();
    const order: string[] = [];
    const hold = withSettingsWriteLock(async () => {
      order.push('backup-start');
      await gate.promise;
      order.push('backup-end');
    });
    const savePromise = saveStoredSingleReading(makeEntry('locked-save', '排队写', '2026-12-04T00:00:00Z'));
    assert.ok(savePromise instanceof Promise);
    const removePromise = removeStoredSingleReading('first');
    assert.ok(removePromise instanceof Promise);
    await Promise.resolve();
    assert.deepEqual(order, ['backup-start']);
    assert.deepEqual(loadStoredSingleReadings().map((item) => item.key), ['mine', 'peer', 'first']);
    gate.resolve();
    await hold;
    assert.equal(await savePromise, true);
    assert.equal(await removePromise, true);
    assert.deepEqual(order, ['backup-start', 'backup-end']);
    assert.deepEqual(loadStoredSingleReadings().map((item) => item.key), ['locked-save', 'mine', 'peer']);
  });
});
