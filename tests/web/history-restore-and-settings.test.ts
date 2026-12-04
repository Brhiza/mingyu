import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { DIVINATION_RECORDS_STORAGE_KEY } from '../../src/web/workspace/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  const registry = `r8-test:${t.name}`;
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

function memoryStorage(t: TestContext, beforeWrite: (key: string, value: string) => void = () => {}) {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) { beforeWrite(key, value); values.set(key, value); },
    removeItem: (key: string) => values.delete(key),
  } as Storage;
  setGlobal(t, 'localStorage', storage);
  return storage;
}

function memoryHistoryDb(t: TestContext) {
  type Row = { id: string; result?: unknown; independentDraw?: true };
  const metadata = new Map<string, Row>();
  const originals = new Map<string, Row>();
  const stores = new Map([[HISTORY_META_STORE, metadata], [HISTORY_RESULT_STORE, originals]]);
  let abortWrite = false;
  function request<T>(result: T) {
    const pending = { result, onsuccess() {} };
    queueMicrotask(() => pending.onsuccess());
    return pending;
  }
  const db = {
    transaction(_names: string | string[], mode: IDBTransactionMode) {
      const shouldAbort = mode === 'readwrite' && abortWrite;
      if (shouldAbort) abortWrite = false;
      const writes: (() => void)[] = [];
      const tx = {
        oncomplete() {},
        onabort() {},
        objectStore(name: string) {
          const rows = stores.get(name)!;
          return {
            getAll: () => request([...rows.values()]),
            get: (id: string) => request(rows.get(id)),
            put: (row: Row) => { writes.push(() => rows.set(row.id, structuredClone(row))); },
            delete: (id: string) => { writes.push(() => rows.delete(id)); },
          };
        },
      };
      setImmediate(() => {
        if (shouldAbort) {
          tx.onabort();
          return;
        }
        for (const write of writes) write();
        tx.oncomplete();
      });
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', { open: () => request(db) });
  return { metadata, originals, abortNextWrite() { abortWrite = true; } };
}

test('IndexedDB import preserves an independent draw marked by a local restore after mirror quota trimming', async (t) => {
  let quota = false;
  const storage = memoryStorage(t, (key, value) => {
    if (quota && key === DIVINATION_RECORDS_STORAGE_KEY && value !== '[]') {
      throw new DOMException('Storage full', 'QuotaExceededError');
    }
  });
  const { metadata, originals } = memoryHistoryDb(t);
  const { importDivinationRecords, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
  const { BACKUP_FORMAT_TAG, buildLocalDataBackupAsync, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
  const record = {
    id: 'local-marker', method: 'tarot' as const, methodLabel: '塔罗', type: 'divination' as const,
    question: '工作如何', inputJson: '{"question":"工作如何"}', result: { data: { cards: ['世界'] } },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal((await importDivinationRecords([record], storage)).added, 1);
  const backup = importLocalDataBackup(JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: { [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ ...record, result: undefined, independentDraw: true }]) },
  }), storage);
  assert.equal(backup.historyAdded, 1);
  assert.equal(metadata.get(record.id)?.independentDraw, undefined);
  const original = originals.get(record.id);
  assert.ok(original);
  assert.deepEqual(await importDivinationRecords([record], storage), { added: 0, conflicts: 0, failed: false });
  assert.equal(metadata.get(record.id)?.independentDraw, true);
  assert.equal(originals.get(record.id), original);

  quota = true;
  await saveDivinationRecord({ ...record, id: 'ordinary' });
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), '[]');
  await saveDivinationRecord({ ...record, id: 'ordinary-replacement' });
  const exported = JSON.parse((await buildLocalDataBackupAsync(storage)).items[DIVINATION_RECORDS_STORAGE_KEY]!);
  assert.deepEqual(exported.map(({ id }: { id: string }) => id).sort(), [record.id, 'ordinary-replacement']);
  const draw = exported.find(({ id }: { id: string }) => id === record.id);
  assert.equal(draw.independentDraw, true);
  assert.deepEqual(draw.result, record.result);
});

test('an ordinary IndexedDB save persists an offline marker-only restore before trimming the local mirror', async (t) => {
  let quota = false;
  const storage = memoryStorage(t, (key, value) => {
    if (quota && key === DIVINATION_RECORDS_STORAGE_KEY && value !== '[]') {
      throw new DOMException('Storage full', 'QuotaExceededError');
    }
  });
  const { metadata, originals } = memoryHistoryDb(t);
  const { exportAllDivinationRecordsForBackup, importDivinationRecords, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
  const record = {
    id: 'offline-marker', method: 'tarot' as const, question: '工作如何', inputJson: '{"question":"工作如何"}',
    result: { data: { cards: ['世界'] } },
  };
  const saved = await saveDivinationRecord(record);
  assert.ok(saved);
  const original = originals.get(record.id);
  assert.ok(original);
  await t.test('restore a marker while IndexedDB is unavailable', async (offline) => {
    setGlobal(offline, 'indexedDB', undefined);
    assert.equal((await importDivinationRecords([{ ...saved, independentDraw: true }], storage)).added, 1);
    assert.equal(JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!)[0].independentDraw, true);
  });
  assert.equal(metadata.get(record.id)?.independentDraw, undefined);

  quota = true;
  assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary' }))?.id, 'ordinary');
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), '[]');
  assert.equal(metadata.get(record.id)?.independentDraw, true);
  assert.equal(originals.get(record.id), original);

  assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary-replacement' }))?.id, 'ordinary-replacement');
  const exported = await exportAllDivinationRecordsForBackup(storage);
  assert.deepEqual(exported.map(({ id }) => id).sort(), [record.id, 'ordinary-replacement']);
  assert.equal(exported.find(({ id }) => id === record.id)?.independentDraw, true);
});

test('an aborted IndexedDB save keeps a local-only independent-draw marker through mirror trimming', async (t) => {
  const { exportAllDivinationRecordsForBackup, importDivinationRecords, saveDivinationRecord } = await import('../../src/web/workspace/cases-store');
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
  const record = {
    id: 'original-draw', method: 'tarot' as const, question: '工作如何', inputJson: '{"question":"工作如何"}',
    result: { data: { cards: ['世界'] } }, updatedAt: '2020-01-01T00:00:00.000Z',
  };

  for (const limit of ['mirror cap', 'localStorage quota']) {
    await t.test(limit, async (subtest) => {
      let quota = false;
      let quotaRejections = 0;
      const storage = memoryStorage(subtest, (key, value) => {
        if (quota && key === DIVINATION_RECORDS_STORAGE_KEY && JSON.parse(value).length > 2) {
          quotaRejections++;
          throw new DOMException('Storage full', 'QuotaExceededError');
        }
      });
      const { metadata, originals, abortNextWrite } = memoryHistoryDb(subtest);
      const fillers = Array.from({ length: limit === 'mirror cap' ? 30 : 2 }, (_, i) => ({
        ...record, id: `filler-${i}`, question: `其他问题 ${i}`, updatedAt: '2020-01-02T00:00:00.000Z',
        ...(i === 0 ? { independentDraw: true } : {}),
      }));
      assert.equal((await importDivinationRecords([record, ...fillers], storage)).added, fillers.length + 1);
      const original = originals.get(record.id);
      assert.ok(original);
      const restore = importLocalDataBackup(JSON.stringify({
        format: BACKUP_FORMAT_TAG, schemaVersion: 1,
        items: { [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ ...record, result: undefined, independentDraw: true }]) },
      }), storage);
      assert.equal(restore.historyAdded, 1);
      const mirror = () => JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as
        { id: string; independentDraw?: true; result?: unknown; fullResult?: unknown }[];
      assert.equal(mirror().find(({ id }) => id === record.id)?.independentDraw, true);
      assert.equal(metadata.get(record.id)?.independentDraw, undefined);

      abortNextWrite();
      quota = limit === 'localStorage quota';
      assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary' }))?.id, 'ordinary');
      assert.equal(metadata.has('ordinary'), false);
      assert.equal(metadata.get(record.id)?.independentDraw, undefined);
      assert.equal(quotaRejections, quota ? 1 : 0);
      const rows = mirror();
      assert.equal(rows.length, quota ? 2 : 30);
      assert.ok(rows.some(({ id }) => id === 'ordinary'));
      const marker = rows.find(({ id }) => id === record.id);
      assert.equal(marker?.independentDraw, true);
      assert.equal(marker?.result, undefined);
      assert.equal(marker?.fullResult, undefined);

      assert.equal((await saveDivinationRecord({ ...record, id: 'ordinary-replacement' }))?.id, 'ordinary-replacement');
      assert.equal(metadata.get(record.id)?.independentDraw, true);
      assert.equal(originals.get(record.id), original);
      const exported = await exportAllDivinationRecordsForBackup(storage);
      assert.equal(exported.some(({ id }) => id === 'ordinary'), false);
      assert.ok(exported.some(({ id }) => id === 'ordinary-replacement'));
      const draw = exported.find(({ id }) => id === record.id);
      assert.equal(draw?.independentDraw, true);
      assert.deepEqual(draw?.result, record.result);
    });
  }
});

class TestElement extends EventTarget {
  classList = { toggle() {}, remove() {} };
  attributes = new Map<string, string>();
  hidden = false;
  textContent = '';
  value = '';

  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  getAttribute(key: string) { return this.attributes.get(key) ?? null; }
  removeAttribute(key: string) { this.attributes.delete(key); }
  append() {}
  appendChild() {}
  replaceChildren() {}
  querySelectorAll() { return []; }
}

function reactHarness(t: TestContext) {
  const slots: unknown[] = [];
  const effects = new Map<number, { deps: readonly unknown[]; cleanup?: () => void }>();
  const queue: (() => void)[] = [];
  let cursor = 0;
  const useState = <T>(initial: T | (() => T)) => {
    const slot = cursor++;
    if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [slots[slot] as T, (value: T | ((previous: T) => T)) => {
      slots[slot] = typeof value === 'function' ? (value as (previous: T) => T)(slots[slot] as T) : value;
    }] as const;
  };
  const useEffect = (run: () => void | (() => void), deps: readonly unknown[]) => {
    const slot = cursor++;
    const previous = effects.get(slot);
    if (previous?.deps.length === deps.length && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
    queue.push(() => {
      previous?.cleanup?.();
      effects.set(slot, { deps, cleanup: run() || undefined });
    });
  };
  t.after(() => [...effects.values()].reverse().forEach(({ cleanup }) => cleanup?.()));
  return {
    hooks: {
      useState, useEffect, useLayoutEffect: useEffect,
      useRef: <T>(current: T) => useState({ current })[0],
      useMemo: <T>(factory: () => T) => useState(factory)[0],
      useCallback: <T>(callback: T) => callback,
    },
    render<T>(component: () => T) {
      cursor = 0;
      const rendered = component();
      queue.splice(0).forEach((run) => run());
      return rendered;
    },
  };
}

function findProps(tree: unknown, matches: (props: Record<string, unknown>) => boolean): Record<string, unknown> | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, matches);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as Record<string, unknown>;
    return matches(props) ? props : findProps(props.children, matches);
  }
}

test('backup resets an equal saved Settings draft, updates tab destinations and syncs the mounted Me switch', async (t) => {
  const workspace = reactHarness(t);
  const modal = reactHarness(t);
  const route = reactHarness(t);
  const navigation = reactHarness(t);
  const me = reactHarness(t);
  const storage = memoryStorage(t);
  const root = new TestElement();
  const themeObservers = new Set<() => void>();
  setGlobal(t, 'document', { documentElement: root });
  setGlobal(t, 'window', Object.assign(new EventTarget(), {
    localStorage: storage, location: { pathname: '/me', search: '' }, requestAnimationFrame: () => 1,
  }));
  setGlobal(t, 'navigator', { onLine: false });
  setGlobal(t, 'MutationObserver', class {
    constructor(private readonly callback: () => void) {}
    observe(target: unknown, options: MutationObserverInit) {
      assert.equal(target, root);
      assert.deepEqual(options.attributeFilter, ['data-theme']);
      themeObservers.add(this.callback);
    }
    disconnect() { themeObservers.delete(this.callback); }
  });
  mockImports(t, {
    'useWorkspacePreferences.ts': { react: workspace.hooks },
    'SettingsModal.tsx': { react: modal.hooks, './settings/SettingsAiTab': { SettingsAiTab() {} } },
    'useWorkspaceRouteState.ts': { react: route.hooks },
    'useWorkspaceBrowserNavigation.ts': {
      react: navigation.hooks,
      './useEdgeSwipeBack': { useEdgeSwipeBack() {} },
      './useModalBackDismiss': { closeWorkspacePortalModals() {} },
    },
    'MePage.tsx': { react: me.hooks },
  });
  const { useWorkspacePreferences } = await import('../../src/app/hooks/useWorkspacePreferences');
  const { useWorkspaceRouteState } = await import('../../src/app/hooks/useWorkspaceRouteState');
  const { useWorkspaceBrowserNavigation } = await import('../../src/app/hooks/useWorkspaceBrowserNavigation');
  const { SettingsModal } = await import('../../src/app/components/SettingsModal');
  const { MePage } = await import('../../src/app/components/MePage');
  const catalog = await import('../../src/app/workspace-catalog');
  const { BACKUP_FORMAT_TAG, importLocalDataBackup } = await import('../../src/web/workspace/data-backup');
  const initial = { ...catalog.DEFAULT_WORKSPACE_PREFERENCES, theme: 'jade' as const };
  catalog.saveWorkspacePreferences(initial);
  catalog.setDisplayThemeMode('light');
  const prefs = () => workspace.render(useWorkspacePreferences).preferences;
  const renderRoute = () => route.render(() => useWorkspaceRouteState(prefs()));
  const initialRoute = renderRoute();
  initialRoute.setPreferredPersonalChartTab('astrolabe');
  initialRoute.setCurrentDivinationMethod('tarot');
  let saved: typeof initial | undefined;
  const workspacePrefs = prefs();
  const settings = () => modal.render(() => SettingsModal({
    open: true, preferences: workspacePrefs, birthPlaceModal: {} as never,
    onOpenAiConnect() {}, onOpenChange() {}, onSaveAll(next) { saved = next as typeof initial; },
  }));
  const general = () => findProps(settings(), (props) => 'draft' in props && 'colorScheme' in props)!;
  const noop = () => {};
  const meSwitch = () => findProps(me.render(() => MePage({
    activeCase: null, caseCount: 0, historyCount: 0, aiActive: false,
    onOpenCases: noop, onNewCase: noop, onOpenCaseChart: noop, onOpenHistory: noop, onOpenTools: noop,
    onOpenFortune: noop, onOpenConnect: noop, onOpenSettings: noop,
  })), (props) => props['aria-label'] === '切换深色模式')!;
  assert.equal(meSwitch().checked, false);
  const staged = { ...initial, theme: 'indigo', defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' };
  (general().setDraft as (value: unknown) => void)(staged);
  catalog.applyWorkspaceTheme('indigo');
  assert.deepEqual(general().draft, staged);

  function restore(preferences: typeof workspacePrefs, mode: 'dark' | 'light') {
    return importLocalDataBackup(JSON.stringify({
      format: BACKUP_FORMAT_TAG, schemaVersion: 1,
      items: { mingyu_workspace_preferences_v5: JSON.stringify(preferences), 'mingyu-theme-mode': mode },
    }), storage);
  }
  assert.equal(restore(initial, 'dark').settingsRestored, 2);
  assert.deepEqual(general().draft, initial);
  assert.equal(general().colorScheme, 'dark');
  const save = findProps(settings(), (props) => props.children === '保存设置')!;
  (save.onClick as () => void)();
  assert.deepEqual(saved, initial);
  assert.equal(meSwitch().checked, true);
  assert.equal(renderRoute().preferredPersonalChartTab, initial.defaultChartFeature);
  assert.equal(renderRoute().currentDivinationMethod, initial.defaultDivinationFeature);

  const next = { ...initial, defaultChartFeature: 'ziwei', defaultDivinationFeature: 'tarot' } as const;
  assert.equal(restore(next, 'light').settingsRestored, 2);
  assert.equal(meSwitch().checked, false);
  catalog.setDisplayThemeMode('dark');
  for (const observer of themeObservers) observer();
  assert.equal(meSwitch().checked, true);

  const routeAfterRestore = renderRoute();
  assert.equal(routeAfterRestore.activeRoute, initialRoute.activeRoute);
  const destinations: string[] = [];
  const { domainTabs } = navigation.render(() => useWorkspaceBrowserNavigation(
    routeAfterRestore, {} as never, {} as never, prefs(), {} as never,
    { navigateToRoute: (_route, options) => { destinations.push(String(options?.method)); } } as Parameters<typeof useWorkspaceBrowserNavigation>[5],
    {} as never,
  ));
  domainTabs.find(({ id }) => id === 'personal-chart')!.onClick();
  domainTabs.find(({ id }) => id === 'divination')!.onClick();
  assert.deepEqual(destinations, ['ziwei', 'tarot']);
});
