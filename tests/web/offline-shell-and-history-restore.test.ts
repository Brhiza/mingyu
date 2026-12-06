import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/case-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(t: TestContext) {
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  } as Storage;
  setGlobal(t, 'localStorage', storage);
  return storage;
}

function memoryHistoryDb(t: TestContext) {
  type Row = { id: string; updatedAt: string; result?: unknown };
  const metadata = new Map<string, Row>();
  const results = new Map<string, Row>();
  const stores = new Map([[HISTORY_META_STORE, metadata], [HISTORY_RESULT_STORE, results]]);
  const request = <T>(result: T) => {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  };
  const db = {
    transaction() {
      const tx = {
        oncomplete() {},
        objectStore(name: string) {
          const rows = stores.get(name)!;
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => rows.set(row.id, structuredClone(row)),
            delete: (id: string) => rows.delete(id),
          };
        },
      };
      setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  return { metadata, results };
}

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
      const storage = memoryStorage(subtest);
      const db = useIndexedDb ? memoryHistoryDb(subtest) : undefined;
      if (!db) setGlobal(subtest, 'indexedDB', undefined);
      const tagged = { ...record, id: 'already-marked', independentDraw: true };
      const complete = { ...record, id: 'already-complete', result: original, pinned: true };
      const markerOnly = { ...complete, id: 'marker-only' };
      const rows = [{ ...record, pinned: true }, tagged, complete, markerOnly];
      if (db) {
        for (const { result, ...meta } of rows.map((row) => ({ result: undefined, ...row }))) {
          db.metadata.set(meta.id, meta);
          if (result) db.results.set(meta.id, { id: meta.id, updatedAt: meta.updatedAt, result });
        }
      } else storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify(rows));

      const result = await importDivinationRecords([
        { ...record, result: original, independentDraw: true },
        { ...record, id: tagged.id, result: original },
        { ...complete, result: differentResult, independentDraw: true },
        { ...record, id: markerOnly.id, independentDraw: true },
      ], storage);
      assert.deepEqual(result, { added: 4, conflicts: 1, failed: false });
      const incompatible = await importDivinationRecords([
        { ...record, id: complete.id, question: '不同问题', independentDraw: true },
      ], storage);
      assert.equal(incompatible.added, 0);

      const restored = await exportAllDivinationRecordsForBackup(storage);
      assert.equal(restored.length, 4);
      for (const row of restored) {
        assert.equal(row.independentDraw, true);
        assert.deepEqual(row.result, original);
        assert.equal(row.pinned, row.id !== tagged.id);
        if (db) assert.equal(Reflect.get(db.metadata.get(row.id)!, 'independentDraw'), true);
      }
      await saveDivinationRecord({ ...record, id: 'ordinary', result: original });
      const saved = await exportAllDivinationRecordsForBackup(storage);
      assert.equal(saved.length, 5);
      assert.equal(saved.find((row) => row.id === record.id)?.pinned, true);
      assert.equal(saved.find((row) => row.id === complete.id)?.pinned, true);
    });
  }
});

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const name = `r6-test:${t.name}`;
  setGlobal(t, name, modules);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1) ?? '';
      const replacement = modules[parent]?.[specifier];
      if (!replacement) return next(specifier, context);
      const path = [name, parent, specifier].map((key) => '[' + JSON.stringify(key) + ']').join('');
      const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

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

function reactHarness(t: TestContext) {
  const slots: unknown[] = [];
  const effects: (() => void)[] = [];
  const cleanups: (() => void)[] = [];
  let cursor = 0;
  const useState = <T>(initial: T | (() => T)) => {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [slots[slot] as T, (value: T | ((current: T) => T)) => {
      slots[slot] = typeof value === 'function' ? (value as (current: T) => T)(slots[slot] as T) : value;
    }] as const;
  };
  const useEffect = (run: () => void | (() => void)) => {
    const slot = cursor++;
    if (slot in slots) return;
    slots[slot] = true;
    effects.push(() => {
      const cleanup = run();
      if (cleanup) cleanups.push(cleanup);
    });
  };
  t.after(() => cleanups.reverse().forEach((cleanup) => cleanup()));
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
      effects.splice(0).forEach((run) => run());
      return view;
    },
  };
}

test('restoring the backup accent updates workspace preferences and survives immediate Settings dismissal', async (t) => {
  const preferences = reactHarness(t);
  const modal = reactHarness(t);
  const storage = memoryStorage(t);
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
  catalog.applyWorkspaceTheme('blossom');
  assert.ok(closeHandlerRef.current);
  closeHandlerRef.current();
  assert.equal(closed, true);
  assert.equal(root.getAttribute('data-accent-theme'), 'indigo');
  assert.equal(preferences.render(useWorkspacePreferences).preferences.theme, 'indigo');
});
