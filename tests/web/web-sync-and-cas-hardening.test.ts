import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createSettingsWriteLock, withSettingsWriteLock, type SettingsLockToken } from '../../src/lib/settings-lock';
import { getRemoteSkinsVersion, REMOTE_SKINS_LOADED_EVENT, setCustomAssetOriginOverride } from '../../src/web/remote-assets';
import {
  loadStoredSingleReadings,
  removeStoredSingleReading,
  saveStoredSingleReading,
  SINGLE_READINGS_STORAGE_KEY,
} from '../../src/web/workspace/single-reading-storage';
import { subscribeWebAiConfig, WEB_AI_CHANGED_EVENT, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import { AGENT_SESSIONS_STORAGE_KEY } from '../../src/web/web-agent-storage';
import {
  ACTIVE_CASE_ID_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
} from '../../src/web/workspace/case-codec';
import {
  getPersonalCaseById,
  onCasesStoreChange,
  savePersonalCase,
  setActiveCaseId,
} from '../../src/web/workspace/cases-store';
import { PROFILES_STORAGE_KEY } from '../../src/web/workspace/fengshui-store';
import { DISPLAY_THEME_MODE_STORAGE_KEY, THEME_CHANGED_EVENT } from '../../src/web/workspace/workspace-preferences';
import { subscribeSkinAssets, useSkinArtworkVersion } from '../../src/app/hooks/useSkinArtwork';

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
