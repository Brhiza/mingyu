import assert from 'node:assert/strict';

import test, { type TestContext } from 'node:test';

import {
  deleteDivinationRecord, loadDivinationRecordResult, saveDivinationRecord,
  upsertCompatibilityRecord, upsertPersonalCase,
} from '../../src/web/workspace/cases-store';
import { buildLocalDataBackupAsync, importLocalDataBackup, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_DIVINATION_RECORDS, PERSONAL_CASES_STORAGE_KEY, encodeBackupPayload,
} from '../../src/web/workspace/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

const historyKey = DIVINATION_RECORDS_STORAGE_KEY;
const timestamp = '2024-01-01T00:00:00.000Z';
const plot = (id: string) => ({ data: { cards: [id] } });
const row = (id: string) => ({
  id, method: 'tarot', question: id, inputJson: JSON.stringify({ id }), createdAt: timestamp, updatedAt: timestamp,
});
const backup = (rows: unknown[]) => JSON.stringify(encodeBackupPayload({ [historyKey]: JSON.stringify(rows) }));

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(t: TestContext, blocked = new Set<string>()) {
  const entries = new Map<string, string>();
  const storage: Storage = {
    get length() { return entries.size; },
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    clear: () => entries.clear(),
    removeItem: (key) => { entries.delete(key); },
    setItem: (key, value) => {
      if (blocked.has(key)) throw new DOMException('quota', 'QuotaExceededError');
      entries.set(key, value);
    },
  };
  setGlobal(t, 'localStorage', storage);
  return storage;
}

function memoryHistoryDb(t: TestContext, existing: ReturnType<typeof row>[] = []) {
  type Row = { id: string; result?: unknown };
  const meta = new Map<string, Row>(existing.map((entry) => [entry.id, entry]));
  const results = new Map<string, Row>();
  const deleted: string[] = [];
  const db = {
    beforeCommit: undefined as (() => void) | undefined,
    failWrites: false,
    failOriginalRead: false,
    transaction(stores: string | string[], mode: string) {
      const staged = new Map([[HISTORY_META_STORE, new Map(meta)], [HISTORY_RESULT_STORE, new Map(results)]]);
      let aborted = false;
      const tx = {
        onabort() {},
        oncomplete() {},
        abort() { aborted = true; tx.onabort(); },
        objectStore(name: string) {
          assert.ok(stores.includes(name));
          const rows = staged.get(name)!;
          const request = <T>(result: T, failed = false) => {
            const req = { result, onsuccess() {} };
            queueMicrotask(() => {
              if (failed) tx.abort();
              else req.onsuccess();
            });
            return req;
          };
          return {
            getAll: () => request([...rows.values()], name === HISTORY_RESULT_STORE && db.failOriginalRead),
            get: (id: string) => request(rows.get(id)),
            put: (value: Row) => { rows.set(value.id, value); },
            delete: (id: string) => { deleted.push(id); rows.delete(id); },
          };
        },
      };
      setImmediate(() => {
        if (aborted) return;
        if (mode === 'readwrite') {
          if (db.failWrites) { tx.abort(); return; }
          db.beforeCommit?.();
          for (const [store, target] of [[HISTORY_META_STORE, meta], [HISTORY_RESULT_STORE, results]] as const) {
            target.clear();
            for (const [id, value] of staged.get(store)!) target.set(id, value);
          }
        }
        tx.oncomplete();
      });
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const request = { onsuccess() {}, result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  return { db, meta, results, deleted };
}

test('满容量备份导入保留所有已有盘及置顶，两个入口报告跳过数量', async (t) => {
  const storage = memoryStorage(t);
  const existing = Array.from({ length: MAX_DIVINATION_RECORDS }, (_, index) => ({
    ...row(String(index)), pinned: index === 0,
  }));
  const data = backup([{ ...row('newer'), updatedAt: '2026-10-01', result: plot('newer') }, row('another')]);
  const raw = JSON.stringify(existing);
  storage.setItem(historyKey, raw);
  const local = importLocalDataBackup(data, storage);
  assert.equal(local.historyAdded, 0);
  assert.equal(local.historySkippedCapacity, 2);
  assert.equal(storage.getItem(historyKey), raw);

  storage.removeItem(historyKey);
  const { meta, results, deleted } = memoryHistoryDb(t, existing.slice(0, -1));
  results.set('0', { id: '0', result: plot('0') });
  const persisted = await importLocalDataBackupAsync(data, storage);
  assert.equal(persisted.historyAdded, 1);
  assert.equal(persisted.historySkippedCapacity, 1);
  assert.equal(meta.size, MAX_DIVINATION_RECORDS);
  assert.equal((meta.get('0') as { pinned?: boolean }).pinned, true);
  assert.deepEqual(results.get('0')?.result, plot('0'));
  assert.equal(meta.has('another'), false);
  const full = await importLocalDataBackupAsync(backup([row('another')]), storage);
  assert.equal(full.historyAdded, 0);
  assert.equal(full.historySkippedCapacity, 1);
  assert.deepEqual(deleted, []);
});

test('降级保存和备份重写保留 replaces，重新读取时屏蔽被替换原盘', async (t) => {
  const storage = memoryStorage(t);
  const old = row('old');
  const { db, results } = memoryHistoryDb(t, [old]);
  results.set('old', { id: 'old', result: plot('old') });
  db.failWrites = true;
  const saved = await saveDivinationRecord({ ...old, id: 'replacement', result: plot('old') });
  assert.equal(saved?.id, 'replacement');
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!)[0].replaces, ['old']);

  // 降级环境可直接导入到同一个 localStorage 镜像。
  const restored = importLocalDataBackup(backup([row('other'), old]), storage);
  assert.equal(restored.historyAdded, 1);
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!).find(({ id }: { id: string }) => id === 'replacement').replaces, ['old']);
  db.failWrites = false;
  await saveDivinationRecord({ ...row('new'), result: plot('new') });
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!).find(({ id }: { id: string }) => id === 'replacement').replaces, ['old']);
  assert.equal(await loadDivinationRecordResult('old'), undefined);
  const exported = JSON.parse((await buildLocalDataBackupAsync(storage)).items[historyKey]);
  assert.deepEqual(exported.map(({ id }: { id: string }) => id).sort(), ['new', 'other', 'replacement']);
});

test('在 IndexedDB 提交过程中接纳另一个标签页新增的镜像盘并应用删除集合', async (t) => {
  const storage = memoryStorage(t);
  const { db, meta } = memoryHistoryDb(t, [row('deleted')]);
  storage.setItem(historyKey, JSON.stringify([
    { ...row('deleted'), fullResult: plot('deleted') },
    { ...row('other-tab-deleted'), fullResult: plot('other-tab-deleted') },
  ]));
  db.beforeCommit = () => {
    storage.setItem(historyKey, JSON.stringify([
      { ...row('deleted'), fullResult: plot('deleted') },
      { ...row('other-tab-added'), fullResult: plot('other-tab-added') },
    ]));
  };
  const visible = await deleteDivinationRecord('deleted');
  assert.equal(Object.hasOwn(meta.get('deleted')!, 'tombstoned'), true);
  assert.deepEqual(visible.map(({ id }) => id), ['other-tab-added']);
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!).map(({ id }: { id: string }) => id), ['other-tab-added']);
});

test('档案配额失败保留 activeId，合盘及备份全量读取失败明确报错', async (t) => {
  const blocked = new Set<string>();
  const storage = memoryStorage(t, blocked);
  const saved = upsertPersonalCase({ name: '原档案' });
  blocked.add(PERSONAL_CASES_STORAGE_KEY);
  blocked.add(COMPATIBILITY_RECORDS_STORAGE_KEY);
  assert.throws(() => upsertPersonalCase({ name: '新档案' }), /档案保存失败/);
  assert.equal(storage.getItem(ACTIVE_CASE_ID_STORAGE_KEY), saved.id);
  assert.throws(() => upsertCompatibilityRecord(saved, { name: '另一方' }), /合盘记录保存失败/);
  assert.equal(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY), null);

  const { db, results } = memoryHistoryDb(t, [row('first')]);
  results.set('first', { id: 'first', result: plot('first') });
  assert.deepEqual(JSON.parse((await buildLocalDataBackupAsync()).items[historyKey])[0].result, plot('first'));
  db.failOriginalRead = true;
  await assert.rejects(buildLocalDataBackupAsync(), /无法读取 IndexedDB 中的完整占卜历史/);
});
