import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';

import { createAsyncGeneration } from '../../src/lib/async-generation';

import { loadDivinationRecords } from '../../src/web/workspace/cases-store';
import { BACKUP_FORMAT_TAG, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, saveGlobalRules } from '../../src/web/web-settings';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else Reflect.deleteProperty(globalThis, key);
  });
}

test('a mounted quick cast uses and saves the time standard and place from an imported backup', async (t) => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  const window = Object.assign(new EventTarget(), { localStorage: storage });
  setGlobal(t, 'window', window);
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'indexedDB', undefined);
  const initialRules = loadGlobalRules();
  saveGlobalRules(initialRules);

  // Retain hook state between renders while exercising the real execution and history code.
  let cursor = 0;
  const slots: unknown[] = [];
  let dispose: (() => void) | undefined;
  const useMemo = <T>(initialize: () => T): T => {
    const index = cursor++;
    if (!Object.hasOwn(slots, index)) slots[index] = initialize();
    return slots[index] as T;
  };
  const calculated: unknown[] = [];
  const mocks = {
    useMemo,
    useRef: <T>(current: T) => useMemo(() => ({ current })),
    useState<T>(initial: T | (() => T)) {
      const index = cursor;
      const value = useMemo(() => typeof initial === 'function' ? (initial as () => T)() : initial);
      return [value, (next: T) => { slots[index] = next; }];
    },
    useEffect: (setup: () => (() => void) | undefined) => useMemo(() => { dispose = setup(); }),
    useLayoutEffect: (setup: () => void) => useMemo(setup),
    async runCalculateInBackground(method: string, payload: unknown) {
      assert.equal(method, 'instant');
      calculated.push(payload);
      return { data: { calculated: true } };
    },
  };
  setGlobal(t, '__r10Mocks', mocks);
  const mockImports = registerHooks({
    resolve(specifier, context, next) {
      const parent = context.parentURL?.split('/').at(-1);
      const keys = parent === 'useWorkspaceExecution.ts' && specifier === 'react'
        ? ['useMemo', 'useRef', 'useState', 'useEffect', 'useLayoutEffect']
        : parent === 'workspace-home-actions.ts' && specifier === '../workers/calc-runner'
          ? ['runCalculateInBackground'] : [];
      if (!keys.length) return next(specifier, context);
      const source = keys.map((key) => `export const ${key} = globalThis.__r10Mocks.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
  });
  t.after(() => {
    dispose?.();
    mockImports.deregister();
  });

  const { useWorkspaceExecution } = await import('../../src/app/hooks/useWorkspaceExecution');
  const resultOpenGeneration = createAsyncGeneration();
  const render = () => {
    cursor = 0;
    return useWorkspaceExecution(
      { resultOpenGeneration },
      { personalCases: [], setStoreRevision() {} },
      { navigateToRoute() {}, routeStateRef: { current: {} } } as never,
      {} as never,
      { async openResult() {} } as never,
      {} as never,
      {} as never,
    );
  };
  const mounted = render();
  assert.equal(mounted.homeInstantTimeStandard, 'beijing');
  await mounted.quickExecuteHomeTile('instant-bazi', 'Before restore');
  assert.equal(loadDivinationRecords()[0]?.timeStandard, 'beijing');

  const place = { displayName: '乌鲁木齐市', longitude: 87.6168, latitude: 43.8256 };
  const restored = await importLocalDataBackupAsync(JSON.stringify({
    format: BACKUP_FORMAT_TAG, schemaVersion: 1,
    items: {
      [GLOBAL_RULES_STORAGE_KEY]: JSON.stringify({
        ...initialRules,
        time: {
          ...initialRules.time, defaultTimeStandard: 'true-solar',
          defaultPlaceDisplayName: place.displayName,
          defaultPlaceLongitude: place.longitude,
          defaultPlaceLatitude: place.latitude,
        },
      }),
    },
  }));
  assert.equal(restored.settingsRestored, 1);
  // Invoke the existing callback before any render can close over the restored state.
  await mounted.quickExecuteHomeTile('instant-bazi', 'After restore');
  const record = loadDivinationRecords().find(({ question }) => question === 'After restore');
  assert.equal(record?.timeStandard, 'true-solar');
  assert.ok(record?.inputJson);
  const input = JSON.parse(record.inputJson);
  assert.deepEqual(input, calculated[1]);
  const { timeStandard, locationName, longitude, latitude } = input.birth;
  assert.deepEqual({ timeStandard, locationName, longitude, latitude }, {
    timeStandard: 'true-solar', locationName: place.displayName, longitude: place.longitude, latitude: place.latitude,
  });
  const updated = render();
  assert.equal(updated.homeInstantTimeStandard, 'true-solar');
  assert.deepEqual(updated.homeInstantPlace, place);

  storage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(initialRules));
  const storageEvent = Object.assign(new Event('storage'), { key: GLOBAL_RULES_STORAGE_KEY });
  window.dispatchEvent(storageEvent);
  assert.equal(render().homeInstantTimeStandard, 'beijing');
  assert.deepEqual(render().homeInstantPlace, mounted.homeInstantPlace);
});
