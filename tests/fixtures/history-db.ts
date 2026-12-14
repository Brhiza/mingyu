import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setGlobal } from './browser';
import { HISTORY_DB_VERSION, HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

type Row = { id: string; updatedAt?: string; result?: unknown };

export function installHistoryDb(t: TestContext, existing: Row[] = []) {
  const metadata = new Map(existing.map(row => [row.id, row]));
  const originals = new Map<string, Row>();
  const deleted: string[] = [];
  const transactions: string[][] = [];
  const request = <T>(result: T, fail?: () => void) => {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => fail ? fail() : pending.onsuccess());
    return pending;
  };
  const db = {
    failWrites: false,
    failOriginalRead: false,
    opened: 0,
    closed: 0,
    close() { db.closed++; },
    transaction(stores: string | string[], mode: string) {
      const names = Array.isArray(stores) ? stores : [stores];
      transactions.push(names);
      const staged = new Map([
        [HISTORY_META_STORE, new Map(metadata)], [HISTORY_RESULT_STORE, new Map(originals)],
      ]);
      let aborted = false;
      const transaction = {
        oncomplete() {},
        onabort() {},
        abort() { aborted = true; transaction.onabort(); },
        objectStore(name: string) {
          assert.ok(names.includes(name));
          const rows = staged.get(name);
          assert.ok(rows);
          return {
            getAll: () => request([...rows.values()],
              name === HISTORY_RESULT_STORE && db.failOriginalRead ? transaction.abort : undefined),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => rows.set(row.id, structuredClone(row)),
            delete: (id: string) => { deleted.push(id); rows.delete(id); },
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
  setGlobal(t, 'indexedDB', {
    open(_name: string, version: number) {
      assert.equal(version, HISTORY_DB_VERSION);
      db.opened++;
      return request(db);
    },
  });
  return { db, metadata, originals, deleted, transactions };
}
