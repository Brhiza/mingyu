import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_PERSONAL_CASES, PERSONAL_CASES_STORAGE_KEY, createDefaultPersonalCase, encodeBackupPayload,
} from '../../src/web/workspace/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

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
  let deniedKey: string | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key === deniedKey) throw new DOMException('Storage full', 'QuotaExceededError');
    if (key !== ACTIVE_CASE_ID_STORAGE_KEY) return;
    const save = saveFromOtherTab;
    saveFromOtherTab = undefined;
    save?.();
  });
  const { deletePersonalCase, loadPersonalCases, personalCaseRecencyKey, savePersonalCase, setActiveCaseId } =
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
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), afterEdit);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'A');
  assert.equal(selected.updatedAt, old);
  assert.ok(selected.lastUsedAt && selected.lastUsedAt > old);
  assert.equal(storage.getItem(personalCaseRecencyKey('A')), selected.lastUsedAt);
  storage.setItem(personalCaseRecencyKey('B'), old);
  const cases = new Map(loadPersonalCases().map((person) => [person.id, person]));
  assert.equal(cases.get('A')?.lastUsedAt, selected.lastUsedAt);
  assert.deepEqual([cases.get('B')?.year, cases.get('B')?.month, cases.get('B')?.day], ['1994', '3', '17']);
  assert.equal(cases.get('B')?.lastUsedAt, cases.get('B')?.updatedAt);

  const backup = await buildLocalDataBackupAsync(storage);
  assert.equal(Object.hasOwn(backup.items, personalCaseRecencyKey('A')), false);
  const exported = JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!) as typeof first[];
  assert.equal(exported.find(({ id }) => id === 'A')?.lastUsedAt, selected.lastUsedAt);
  deletePersonalCase('A');
  assert.equal(storage.getItem(personalCaseRecencyKey('A')), null);
  storage.clear();
  assert.equal(storage.getItem(personalCaseRecencyKey('B')), null);
  assert.equal((await importLocalDataBackupAsync(JSON.stringify(backup), storage)).personalCasesAdded, 2);
  assert.equal(loadPersonalCases().find(({ id }) => id === 'A')?.lastUsedAt, selected.lastUsedAt);

  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first]));
  deniedKey = personalCaseRecencyKey('A');
  assert.equal(setActiveCaseId('A').lastUsedAt, old);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), 'A');
});

test('cross-tab case saves preserve both edits and a later deletion through stale array writes', async (t) => {
  let fromOtherTab: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const write = fromOtherTab;
    fromOtherTab = undefined;
    write?.();
  });
  const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } = await import('../../src/web/workspace/cases-store');
  const { buildLocalDataBackup, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
  const old = '2020-01-01T00:00:00.000Z';
  const first = createDefaultPersonalCase({ id: 'A', year: '1990', updatedAt: old });
  const second = createDefaultPersonalCase({ id: 'B', year: '1991', updatedAt: old });
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([first, second]));

  fromOtherTab = () => savePersonalCase({ year: '1995' }, 'B');
  savePersonalCase({ year: '1996' }, 'A');
  const birthYears = (rows: Array<{ id: string; year: string }>) =>
    Object.fromEntries(rows.map(({ id, year }) => [id, year]));
  assert.deepEqual(birthYears(loadPersonalCases()), { A: '1996', B: '1995' });
  const backup = buildLocalDataBackup(storage);
  assert.deepEqual(Object.keys(backup.items), [PERSONAL_CASES_STORAGE_KEY]);
  assert.deepEqual(birthYears(JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!)), { A: '1996', B: '1995' });

  fromOtherTab = () => togglePersonalCasePin('B');
  savePersonalCase({ year: '1997' }, 'A');
  assert.equal(loadPersonalCases().find(({ id }) => id === 'B')?.pinned, true);

  fromOtherTab = () => deletePersonalCase('B');
  savePersonalCase({ year: '1998' }, 'A');
  assert.deepEqual(birthYears(loadPersonalCases()), { A: '1998' });
  const afterDeletion = buildLocalDataBackup(storage);
  assert.deepEqual(birthYears(JSON.parse(afterDeletion.items[PERSONAL_CASES_STORAGE_KEY]!)), { A: '1998' });

  assert.equal(importLocalDataBackup(JSON.stringify(backup), storage).personalCasesAdded, 1);
  assert.deepEqual(birthYears(loadPersonalCases()), { A: '1998', B: '1995' });
  storage.clear();
  assert.deepEqual(loadPersonalCases(), []);

  fromOtherTab = () => savePersonalCase({ name: 'Second tab', year: '1991' });
  savePersonalCase({ name: 'First tab', year: '1990' });
  const names = (rows: Array<{ name: string }>) => rows.map(({ name }) => name).sort();
  assert.deepEqual(names(loadPersonalCases()), ['First tab', 'Second tab']);
  assert.deepEqual(names(JSON.parse(buildLocalDataBackup(storage).items[PERSONAL_CASES_STORAGE_KEY]!)),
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

test('concurrent saves into the last personal-case slot survive backup and restore', async (t) => {
  let saveFromTabB: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const save = saveFromTabB;
    saveFromTabB = undefined;
    save?.();
  });
  const { deletePersonalCase, loadPersonalCases, mergeStoredPersonalCaseRows, personalCaseRecencyKey, savePersonalCase } =
    await import('../../src/web/workspace/cases-store');
  const { buildLocalDataBackup, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
  const baseTime = Date.parse('2020-01-01T00:00:00.000Z');
  const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) => {
    const time = new Date(baseTime + index).toISOString();
    return createDefaultPersonalCase({ id: `original-${index}`, pinned: index === 0, createdAt: time, updatedAt: time });
  });
  const [pinned, recentlyUsed, oldestUnpinned] = originals;
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  storage.setItem(personalCaseRecencyKey(recentlyUsed.id), '2021-01-01T00:00:00.000Z');

  let tabB: ReturnType<typeof savePersonalCase> | undefined;
  saveFromTabB = () => { tabB = savePersonalCase({ name: 'Tab B' }); };
  const tabA = savePersonalCase({ name: 'Tab A' });
  assert.ok(tabB);
  const ids = (rows: unknown[]) => rows.map((row) => (row as { id: string }).id);
  const expected = ids(loadPersonalCases());
  assert.equal(expected.length, MAX_PERSONAL_CASES);
  assert.equal(expected[0], pinned.id);
  assert.ok(expected.includes(recentlyUsed.id));
  assert.deepEqual(new Set(expected.slice(1, 3)), new Set([tabA.id, tabB.id]));
  assert.ok(!expected.includes(oldestUnpinned.id));
  const backup = buildLocalDataBackup(storage);
  assert.deepEqual(ids(JSON.parse(backup.items[PERSONAL_CASES_STORAGE_KEY]!)), expected);
  assert.equal(deletePersonalCase(tabA.id).length, MAX_PERSONAL_CASES - 1);

  storage.clear();
  const restored = importLocalDataBackup(JSON.stringify(backup), storage);
  assert.equal(restored.personalCasesAdded, MAX_PERSONAL_CASES);
  assert.deepEqual(restored.failedItems, []);
  assert.deepEqual(ids(loadPersonalCases()), expected);

  // Old backups could append the second tab's case after 200 other rows.
  const oversized = JSON.stringify([tabA, ...originals, tabB]);
  storage.clear();
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([tabA, ...originals]));
  storage.setItem(`mingyu.v2.personalCase:${tabB.id}`, JSON.stringify(tabB));
  storage.setItem(personalCaseRecencyKey(recentlyUsed.id), '2021-01-01T00:00:00.000Z');
  assert.deepEqual(ids(mergeStoredPersonalCaseRows([tabA, ...originals], storage)), expected);
  assert.deepEqual(ids(loadPersonalCases()), expected);
  assert.deepEqual(ids(JSON.parse(buildLocalDataBackup(storage).items[PERSONAL_CASES_STORAGE_KEY]!)), expected);

  storage.clear();
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  storage.setItem(personalCaseRecencyKey(recentlyUsed.id), '2021-01-01T00:00:00.000Z');
  const legacy = importLocalDataBackup(JSON.stringify(encodeBackupPayload({ [PERSONAL_CASES_STORAGE_KEY]: oversized })), storage);
  assert.equal(legacy.personalCasesAdded, 1);
  assert.equal(legacy.personalCasesSkippedCapacity, 1);
  assert.deepEqual(new Set(ids(loadPersonalCases())), new Set([...originals.map(({ id }) => id), tabA.id]));
});

test('a concurrent save that loses the last slot rolls back only its own case', async (t) => {
  let saveFromTabB: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const save = saveFromTabB;
    saveFromTabB = undefined;
    save?.();
  });
  const { loadPersonalCases, savePersonalCase } = await import('../../src/web/workspace/cases-store');
  const originals = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true, createdAt: '2020-01-01T00:00:00.000Z' }));
  storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(originals));
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2021-01-01T00:00:00.000Z') });

  let tabB: ReturnType<typeof savePersonalCase> | undefined;
  saveFromTabB = () => {
    t.mock.timers.tick(1);
    tabB = savePersonalCase({ name: 'Tab B' });
  };
  assert.throws(() => savePersonalCase({ name: 'Tab A' }), {
    message: '档案已达上限，请取消置顶或删除一条档案后重试。',
  });

  assert.ok(tabB);
  const cases = loadPersonalCases();
  assert.deepEqual(cases.slice(0, -1).map(({ id }) => id).sort(), originals.map(({ id }) => id).sort());
  assert.equal(cases.at(-1)?.id, tabB.id);
  const caseKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
    .filter((key) => key?.startsWith('mingyu.v2.personalCase:'));
  assert.deepEqual(caseKeys, [`mingyu.v2.personalCase:${tabB.id}`]);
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

  faultKey = `mingyu.v2.personalCase:${originals[0].id}`;
  assert.throws(() => savePersonalCase({}), readError);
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

test('a capacity eviction aborts when another tab pins or edits its chosen case', async (t) => {
  let concurrentEdit: (() => void) | undefined;
  const storage = memoryStorage(t, (key) => {
    if (key !== PERSONAL_CASES_STORAGE_KEY) return;
    const edit = concurrentEdit;
    concurrentEdit = undefined;
    edit?.();
  });
  const { loadPersonalCases, savePersonalCase, togglePersonalCasePin } = await import('../../src/web/workspace/cases-store');
  const old = '2020-01-01T00:00:00.000Z';
  const pinned = Array.from({ length: MAX_PERSONAL_CASES - 1 }, (_, index) =>
    createDefaultPersonalCase({ id: `pinned-${index}`, pinned: true, createdAt: old, updatedAt: old }));
  const candidate = createDefaultPersonalCase({ id: 'X', createdAt: old, updatedAt: old });
  const capacityError = { message: '档案已达上限，请取消置顶或删除一条档案后重试。' };
  for (const pin of [true, false]) {
    storage.clear();
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify([...pinned, candidate]));
    const edit = () => {
      if (pin) togglePersonalCasePin(candidate.id);
      else savePersonalCase({ year: '1998' }, candidate.id);
    };
    if (pin) {
      // The first tab read X to choose its eviction. Pin it before staging the deletion.
      const key = 'mingyu.v2.personalCase:X';
      let reads = 0;
      const getItem = storage.getItem;
      const pause = t.mock.method(storage, 'getItem', (currentKey: string) => {
        if (currentKey === key && ++reads === 2) {
          pause.mock.restore();
          edit();
        }
        return getItem(currentKey);
      });
    } else {
      concurrentEdit = edit;
    }
    assert.throws(() => savePersonalCase({ name: 'Tab A' }), capacityError);
    const cases = loadPersonalCases();
    assert.equal(cases.length, MAX_PERSONAL_CASES);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.pinned, pin);
    assert.equal(cases.find(({ id }) => id === candidate.id)?.year, pin ? candidate.year : '1998');
    assert.equal(cases.some(({ name }) => name === 'Tab A'), false);
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    assert.deepEqual(keys.filter((key) => key?.startsWith('mingyu.v2.personalCase:')), ['mingyu.v2.personalCase:X']);
  }
});

test('backup import rolls back its capacity eviction if another tab edits the candidate', async (t) => {
  const storage = memoryStorage(t);
  const { loadPersonalCases, savePersonalCase } = await import('../../src/web/workspace/cases-store');
  const { importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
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

  const summary = importLocalDataBackup(JSON.stringify(backup), storage);

  assert.equal(summary.personalCasesAdded, 0);
  assert.deepEqual(summary.failedItems, [PERSONAL_CASES_STORAGE_KEY]);
  const cases = loadPersonalCases();
  assert.equal(cases.length, MAX_PERSONAL_CASES);
  assert.equal(cases.find(({ id }) => id === candidate.id)?.year, '1998');
  assert.equal(cases.some(({ id }) => id === incoming.id), false);
});

for (const action of ['edit', 'pin', 'array-only edit'] as const) {
  test(`an in-flight case ${action} respects a peer delete`, async (t) => {
    const storage = memoryStorage(t);
    const { deletePersonalCase, loadPersonalCases, savePersonalCase, togglePersonalCasePin } =
      await import('../../src/web/workspace/cases-store');
    const person = savePersonalCase({ year: '1990' });
    if (action === 'pin') togglePersonalCasePin(person.id);
    const caseKey = `mingyu.v2.personalCase:${person.id}`;
    if (action === 'array-only edit') storage.removeItem(caseKey);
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
    const stored = JSON.parse(storage.getItem(caseKey)!);
    const listed = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY)!);
    assert.equal(stored, null);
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
  const { buildLocalDataBackup, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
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
  const restored = importLocalDataBackup(JSON.stringify(backup), storage);
  assert.equal(restored.compatibilityAdded, 1);
  assert.deepEqual(restored.failedItems, []);
  const exported = JSON.parse(buildLocalDataBackup(storage).items[COMPATIBILITY_RECORDS_STORAGE_KEY]!) as Array<{ id: string }>;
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

test('committed history saves and deletes preserve unrelated local originals when the mirror read fails', async (t) => {
  const storage = memoryStorage(t);
  const database = memoryHistoryDb(t);
  const { deleteDivinationRecord, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
  const raw = JSON.stringify([{
    id: 'local-only', type: 'divination', method: 'tarot', question: '本地原盘',
    result: { data: { cards: ['世界'] } },
  }]);
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, raw);
  const getItem = storage.getItem.bind(storage);
  const entry = {
    id: 'db-only', method: 'tarot' as const, question: '数据库原盘',
    result: { data: { cards: ['星星'] } },
  };
  let saving = true;
  let readFaults = 0;
  let corrupt = false;
  storage.getItem = (key) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY && (database.has(entry.id) && !Object.hasOwn(database.get(entry.id)!, 'tombstoned')) === saving) {
      readFaults++;
      if (corrupt) return '[';
      throw new DOMException('Storage read failed', 'InvalidStateError');
    }
    return getItem(key);
  };

  for (const invalidJson of [false, true]) {
    entry.id = `db-only-${invalidJson}`;
    corrupt = invalidJson;
    saving = true;
    readFaults = 0;
    assert.equal((await saveDivinationRecord(entry))?.id, entry.id);
    assert.equal(database.has(entry.id), true);
    assert.ok(readFaults > 0);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

    saving = false;
    readFaults = 0;
    assert.deepEqual((await deleteDivinationRecord(entry.id)).map(({ id }) => id), ['local-only']);
    assert.equal(Object.hasOwn(database.get(entry.id)!, 'tombstoned'), true);
    assert.ok(readFaults > 0);
    assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);
  }
});

test('async history import rejects failed reads without overwriting local-only originals', async (t) => {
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
  let reads = 0;
  let failAt = 1;
  storage.getItem = (key) => {
    if (key === DIVINATION_RECORDS_STORAGE_KEY && ++reads === failAt) throw cause;
    return getItem(key);
  };

  await assert.rejects(importLocalDataBackupAsync(backup, storage), { message: /读取本地占卜历史失败/, cause });
  assert.equal(database.has(incoming.id), false);
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

  reads = 0;
  const localOnlyStorage = { ...storage };
  await assert.rejects(importLocalDataBackupAsync(backup, localOnlyStorage), { message: /读取本地占卜历史失败/, cause });
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

  reads = 0;
  failAt = 2;
  await assert.rejects(importLocalDataBackupAsync(backup, storage), { message: /读取本地占卜历史失败/, cause });
  assert.equal(database.has(incoming.id), true);
  assert.equal(database.has(record.id), false);
  assert.equal(getItem(DIVINATION_RECORDS_STORAGE_KEY), raw);

  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, '[');
  await assert.rejects(importLocalDataBackupAsync(backup, storage), /本地占卜历史数据损坏/);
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

test('history preserves an IndexedDB independent draw after a quota failure leaves newer local metadata behind', async (t) => {
  let full = false;
  const storage = memoryStorage(t, (key) => {
    if (full && key === DIVINATION_RECORDS_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
  });
  const database = memoryHistoryDb(t);
  const { ensureDivinationHistoryReady, importDivinationRecords, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
  const { buildLocalDataBackupAsync } = await import('../../src/web/workspace/data-backup');
  const original = { data: { cards: ['世界'] } };
  const record = {
    id: 'independent', type: 'divination' as const, method: 'tarot' as const, methodLabel: '塔罗',
    question: '工作如何', inputJson: '{"question":"工作如何"}', result: original,
    updatedAt: '2025-01-01T00:00:00.000Z', summaryTitle: '较旧的元数据',
  };
  assert.equal((await importDivinationRecords([{ ...record, result: undefined }], storage)).added, 1);
  const local = { ...record, updatedAt: '2025-01-02T00:00:00.000Z', summaryTitle: '较新的本地元数据' };
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([local]));
  full = true;
  const imported = await importDivinationRecords([{ ...record, independentDraw: true }], storage);
  assert.equal(imported.added, 1);
  assert.equal(imported.failed, true);
  assert.equal(database.get(record.id)?.independentDraw, true);
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), JSON.stringify([local]));

  const newer = { ...local, updatedAt: '2025-01-03T00:00:00.000Z' };
  full = false;
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([newer]));
  const [hydrated] = await ensureDivinationHistoryReady(true);
  assert.equal(hydrated?.updatedAt, newer.updatedAt);
  assert.equal(hydrated?.independentDraw, true);
  const reimport = await importDivinationRecords([{ ...record, result: { data: { cards: ['星星'] } } }], storage);
  assert.equal(reimport.added, 0);
  const [exported] = JSON.parse((await buildLocalDataBackupAsync(storage)).items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.equal(exported.updatedAt, newer.updatedAt);
  assert.equal(exported.summaryTitle, local.summaryTitle);
  assert.equal(exported.independentDraw, true);
  assert.deepEqual(exported.result, original);

  await saveDivinationRecord({ ...record, id: 'ordinary' });
  const saved = JSON.parse((await buildLocalDataBackupAsync(storage)).items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.equal(saved.length, 2);
  assert.equal(saved.find((row: { id: string }) => row.id === record.id)?.independentDraw, true);
});

test('backup export falls back to IndexedDB only for policy-denied local history reads', async (t) => {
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
  assert.equal(database.has('local-cast'), false);
  assert.equal(database.has('db-cast'), true);

  const rawHistory = getItem(DIVINATION_RECORDS_STORAGE_KEY)!;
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
    const records = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!);
    assert.equal(records.length, 1);
    assert.equal(records[0].id, 'db-cast');
    assert.deepEqual(records[0].result, dbResult);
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
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, rawHistory);
  const backup = await buildLocalDataBackupAsync();
  const records = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.deepEqual(Object.fromEntries(records.map(({ id, result }: { id: string; result: unknown }) => [id, result])), {
    'local-cast': localResult, 'db-cast': dbResult,
  });
});

test('backup export fails on unreadable or corrupt local cases, sessions and settings', async (t) => {
  const storage = memoryStorage(t);
  memoryHistoryDb(t);
  const dbFactory = globalThis.indexedDB;
  const {
    BACKUP_ARRAY_KEYS, BACKUP_SCALAR_KEYS, buildLocalDataBackup, buildLocalDataBackupAsync,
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
    assert.throws(() => buildLocalDataBackup(storage), failure);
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
      assert.throws(() => buildLocalDataBackup(storage), /本地备份数据损坏/);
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
  assert.throws(() => buildLocalDataBackup(storage), denied);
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
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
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
  const backup = importLocalDataBackup(JSON.stringify({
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
  const save = findReactProps(show(), (props) => props.children === '保存设置');
  assert.equal(typeof save?.onClick, 'function');
  (save!.onClick as () => void)();
  assert.deepEqual(catalog.readWorkspacePreferences(), next);
  assert.equal(savedRules?.prompt.includeClassics, importedRules.prompt.includeClassics);
});
