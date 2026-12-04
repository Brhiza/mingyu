import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createAsyncGeneration } from '../../src/lib/async-generation';

import test, { type TestContext } from 'node:test';
import { calculate } from '../../src/core';

import { deleteDivinationRecord, saveDivinationRecord } from '../../src/web/workspace/cases-store';
import { buildLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryIndexedDb(t: TestContext) {
  type Row = { id: string; result?: unknown };
  const meta = new Map<string, Row>();
  const results = new Map<string, Row>();
  const db = {
    transaction(stores: string | string[], mode: string) {
      const staged = new Map([[HISTORY_META_STORE, new Map(meta)], [HISTORY_RESULT_STORE, new Map(results)]]);
      const tx = {
        onabort() {},
        oncomplete() {},
        abort() { tx.onabort(); },
        objectStore(name: string) {
          assert.ok(stores.includes(name));
          const rows = staged.get(name)!;
          const request = <T>(result: T) => {
            const req = { result, onsuccess() {} };
            queueMicrotask(() => req.onsuccess());
            return req;
          };
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (value: Row) => { rows.set(value.id, value); },
            delete: (id: string) => { rows.delete(id); },
          };
        },
      };
      setImmediate(() => {
        if (mode === 'readwrite') {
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
  return { meta, results };
}

test('localStorage.getItem 抛错时 IndexedDB 保存、全量备份导出与删除仍正常工作', async (t) => {
  const { meta, results } = memoryIndexedDb(t);
  setGlobal(t, 'localStorage', {
    get length() { return 0; },
    key: () => null,
    clear() {},
    removeItem() {},
    getItem() { throw new DOMException('storage denied', 'SecurityError'); },
    setItem() { throw new DOMException('storage denied', 'SecurityError'); },
  });

  const input = { question: 'Storage 异常降级仍走主库' };
  const result = await calculate('tarot', input);
  const record = await saveDivinationRecord({
    method: 'tarot',
    question: input.question,
    inputJson: JSON.stringify(input),
    result,
  });
  assert.ok(record);
  assert.equal(meta.has(record.id), true);
  assert.equal(results.has(record.id), true);

  const backup = await buildLocalDataBackupAsync();
  const exported = JSON.parse(backup.items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.equal(exported.length, 1);
  assert.equal(exported[0]?.id, record.id);
  assert.deepEqual(exported[0]?.result?.data, JSON.parse(JSON.stringify(result.data)));

  const remaining = await deleteDivinationRecord(record.id);
  assert.equal(remaining.length, 0);
  assert.equal(Object.hasOwn(meta.get(record.id)!, 'tombstoned'), true);
});

test('合盘表单在分片加载期间变为无效时不保存命例', async (t) => {
  const reactStub = 'data:text/javascript,' + encodeURIComponent(`
    export const useRef = current => ({ current });
    export const useMemo = read => read();
    export const useState = initial => [typeof initial === 'function' ? initial() : initial, () => {}];
    export const useLayoutEffect = effect => { effect(); };
    export const useEffect = () => {};
  `);
  const loader = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'react' && context.parentURL?.includes('/useWorkspaceExecution.ts')) {
        return { url: reactStub, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => loader.deregister());
  const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
  const errors: string[] = [];
  let valid = true;
  let validations = 0;
  const workspace = {
    validate() {
      validations++;
      return valid ? { ok: true } : { ok: false, message: '出生资料已变更，请核对' };
    },
    persistIfRequested() { assert.fail('无效的命例不应写入'); },
  };
  const execution = useWorkspaceExecution(
    { resultOpenGeneration: createAsyncGeneration() },
    {} as never, { routeStateRef: { current: { activeRoute: 'workbench' } } } as never,
    { isCompatibilityMode: true } as never,
    { openResult() { assert.fail('无效的命例不应排盘'); } } as never,
    { personWorkspaceRef: { current: workspace }, setChartError: (error: string) => errors.push(error) } as never,
    {} as never,
  );
  const pending = execution.handleChartSubmit();
  assert.equal(validations, 1);
  valid = false;
  await pending;
  assert.equal(validations, 2);
  assert.deepEqual(errors, ['出生资料已变更，请核对']);
});
