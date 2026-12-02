import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { isValidElement, type ReactNode } from 'react';
import { exportFloorPlanCanvas } from '../src/app/components/fengshui/exportFloorPlanCanvas';
import { EXTERNAL_AI_JUMP_CHANGED_EVENT, EXTERNAL_AI_JUMP_STORAGE_KEY } from '../src/external-ai-share';
import { downloadOfflinePack, type PwaOfflineManifest } from '../src/lib/pwa';
import { CASES_STORE_EVENT, HISTORY_RECORDS_EVENT, ensureDivinationHistoryReady, loadDivinationRecords } from '../src/v2-ui/cases-store';
import { importLocalDataBackup } from '../src/v2-ui/data-backup';
import { DIVINATION_RECORDS_STORAGE_KEY, encodeBackupPayload } from '../src/v2-ui/history-codec';
import { getHistoryResultFromDb } from '../src/v2-ui/history-tx';
import { LEGACY_HISTORY_MIGRATED_KEY, LEGACY_SYNC_MIGRATED_KEY, migrateLegacyHistoryToDb, migrateLegacySyncStorage } from '../src/v2-ui/legacy-migration';
import { WEB_AI_STORAGE_KEYS } from '../src/web-ai';
import { GLOBAL_RULES_CHANGED_EVENT, GLOBAL_RULES_STORAGE_KEY } from '../src/web-settings';

function stubProperty(t: TestContext, target: object, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  });
}

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem(key) { values.delete(key); },
    setItem(key, value) { values.set(key, value); },
  };
}

function fakeHistoryDb(t: TestContext, transaction: (storeName: string) => object) {
  const request: { result: object; onsuccess?: () => void } = { result: { transaction } };
  stubProperty(t, globalThis, 'indexedDB', {
    open() {
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  });
}

const coreAssets = ['first', 'second', 'third'].map((name) => ({ url: `/assets/${name}.js`, bytes: 12 }));
const offlineManifest: PwaOfflineManifest = {
  version: 'abcd1234', coreCount: coreAssets.length, coreBytes: 36,
  coreAssets, characterCount: 0, characterBytes: 0, characterAssets: [],
};

function testCache(put: Cache['put']): CacheStorage {
  return { keys: async () => [], open: async () => ({ put }) } as unknown as CacheStorage;
}

test('离线下载在没有 AbortSignal.any 时传递用户取消原因并停止请求', async (t) => {
  stubProperty(t, AbortSignal, 'any', undefined);
  stubProperty(t, AbortSignal.prototype, 'throwIfAborted', undefined);
  const user = new AbortController();
  const reason = new Error('user canceled');
  const fetched: string[] = [];
  let downloadSignal: AbortSignal | null | undefined;
  const cacheStorage = testCache(async () => assert.fail('Canceled response was cached'));
  const fetcher: typeof fetch = async (url, options) => {
    fetched.push(String(url));
    downloadSignal = options?.signal;
    user.abort(reason);
    return new Response('export {};', { headers: { 'content-type': 'text/javascript' } });
  };
  const options = { signal: user.signal, cacheStorage, fetcher, concurrency: 1 };
  const canceled = { downloaded: 0, skipped: 0, failed: 0 };
  assert.deepEqual(await downloadOfflinePack(offlineManifest, 'core', undefined, options), canceled);
  assert.deepEqual(await downloadOfflinePack(offlineManifest, 'core', undefined, options), canceled);
  assert.deepEqual(fetched, [coreAssets[0]!.url]);
  assert.equal(downloadSignal?.aborted, true);
  assert.equal(downloadSignal?.reason, reason);
  assert.equal(getEventListeners(user.signal, 'abort').length, 0);
});

test('离线下载配额用尽时中止其他工作循环并清理备用监听器', { timeout: 2000 }, async (t) => {
  stubProperty(t, AbortSignal, 'any', undefined);
  const user = new AbortController();
  const fetched: string[] = [];
  let inFlightAborted = false;
  const cacheStorage = testCache(async () => { throw new DOMException('quota full', 'QuotaExceededError'); });
  const result = await downloadOfflinePack(offlineManifest, 'core', undefined, {
    cacheStorage, signal: user.signal, concurrency: 2,
    fetcher: async (input, options) => {
      const url = String(input);
      fetched.push(url);
      if (url === coreAssets[0]!.url) {
        return new Response('export {};', { headers: { 'content-type': 'text/javascript' } });
      }
      assert.equal(getEventListeners(user.signal, 'abort').length, 1);
      return new Promise<Response>((_, reject) => {
        const signal = options?.signal;
        assert.ok(signal);
        signal.addEventListener('abort', () => {
          inFlightAborted = true;
          reject(signal.reason);
        }, { once: true });
      });
    },
  });
  assert.deepEqual(result, { downloaded: 0, skipped: 0, failed: 1 });
  assert.deepEqual(fetched, coreAssets.slice(0, 2).map(({ url }) => url));
  assert.equal(inFlightAborted, true);
  assert.equal(user.signal.aborted, false);
  assert.equal(getEventListeners(user.signal, 'abort').length, 0);
});

function mockModule(t: TestContext, parent: string, modules: Record<string, () => object>) {
  const bridge = `r3StorageHardening:${parent}`;
  const exports: Record<string, object> = {};
  stubProperty(t, globalThis, bridge, exports);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL?.endsWith(parent) || !Object.hasOwn(modules, specifier)) return next(specifier, context);
      const replacement = exports[specifier] = modules[specifier]!();
      const source = Object.keys(replacement).map((name) =>
        `export const ${name} = globalThis[${JSON.stringify(bridge)}][${JSON.stringify(specifier)}].${name};`,
      ).join('\n');
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    },
  });
  t.after(() => hook.deregister());
}

test('旧历史引擎加载失败时保留进度，重试时最多并行重算四条', async (t) => {
  let engineLoads = 0;
  let active = 0;
  let peak = 0;
  mockModule(t, '/legacy-migration.ts', {
    '../calculate': () => {
      if (++engineLoads === 1) throw new Error('Offline calculation chunk');
      return {
        async calculate(method: string, payload: { ssgw: { number: number } }) {
          assert.equal(method, 'ssgw');
          peak = Math.max(peak, ++active);
          await new Promise<void>((resolve) => setImmediate(resolve));
          active--;
          return { data: { number: payload.ssgw.number } };
        },
      };
    },
  });
  const source = 'shiyue-history';
  const sourceMarker = `${LEGACY_HISTORY_MIGRATED_KEY}:${source}`;
  const legacyRows = Array.from({ length: 9 }, (_, i) => ({
    id: `legacy-${i}`, kind: 'ssgw', question: `Question ${i}`, result: { number: i + 1 },
  }));
  const progress = JSON.stringify([legacyRows[0]!.id]);
  const storage = memoryStorage({ [source]: JSON.stringify(legacyRows), [sourceMarker]: progress });
  assert.deepEqual(await migrateLegacyHistoryToDb(storage), { skipped: false, historyAdded: 0 });
  assert.equal(engineLoads, 1);
  assert.equal(storage.getItem(sourceMarker), progress);
  assert.equal(storage.getItem(LEGACY_HISTORY_MIGRATED_KEY), null);
  assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

  assert.deepEqual(await migrateLegacyHistoryToDb(storage), { skipped: false, historyAdded: 8 });
  assert.equal(peak, 4);
  assert.equal(storage.getItem(sourceMarker), '1');
  assert.equal(storage.getItem(LEGACY_HISTORY_MIGRATED_KEY), '1');
  const migrated = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!) as Array<{ inputJson: string }>;
  assert.equal(migrated.length, 8);
  assert.ok(migrated.every(({ inputJson }) => !JSON.parse(inputJson).legacySnapshotOnly));
});

test('旧 AI 配置写入配额失败后补齐模型与启用状态', (t) => {
  const baseUrl = 'https://provider.example.com/v1';
  const storage = memoryStorage({
    'shiyue-preferences': JSON.stringify({ aiConfig: { enabled: true, baseUrl, model: 'test-model' } }),
  });
  const setItem = storage.setItem.bind(storage);
  t.mock.method(storage, 'setItem', (key: string, value: string) => {
    if (key === WEB_AI_STORAGE_KEYS.model) throw new DOMException('quota full', 'QuotaExceededError');
    setItem(key, value);
  });
  assert.equal(migrateLegacySyncStorage(storage).aiConfigured, false);
  assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.baseUrl), baseUrl);
  assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.model), null);
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '[]');
  t.mock.restoreAll();

  assert.equal(migrateLegacySyncStorage(storage).aiConfigured, true);
  assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.model), 'test-model');
  assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.enabled), 'true');
  assert.equal(storage.getItem(LEGACY_SYNC_MIGRATED_KEY), '1');
});

test('IndexedDB 只读事务中止或出错时历史原盘读取结束', { timeout: 2000 }, async (t) => {
  for (const event of ['onabort', 'onerror'] as const) {
    await t.test(event, async (t) => {
      const tx: { onabort?: () => void; onerror?: () => void; objectStore(): object } = {
        objectStore: () => ({ get: () => ({}) }),
      };
      fakeHistoryDb(t, () => {
        queueMicrotask(() => tx[event]?.());
        return tx;
      });
      assert.equal(await getHistoryResultFromDb('result-id'), undefined);
    });
  }
});

test('恢复本地备份刷新历史缓存并通知当前窗口的设置订阅者', async (t) => {
  const storage = memoryStorage();
  const browser = new EventTarget();
  stubProperty(t, globalThis, 'localStorage', storage);
  stubProperty(t, globalThis, 'window', browser);
  fakeHistoryDb(t, () => ({
    objectStore: () => ({
      getAll() {
        const request: { result: unknown[]; onsuccess?: () => void } = { result: [] };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    }),
  }));
  assert.deepEqual(await ensureDivinationHistoryReady(true), []);

  const events: string[] = [];
  for (const type of [GLOBAL_RULES_CHANGED_EVENT, EXTERNAL_AI_JUMP_CHANGED_EVENT, CASES_STORE_EVENT, HISTORY_RECORDS_EVENT]) {
    browser.addEventListener(type, () => events.push(type));
  }
  const summary = importLocalDataBackup(JSON.stringify(encodeBackupPayload({
    [DIVINATION_RECORDS_STORAGE_KEY]: JSON.stringify([{ id: 'restored', method: 'qimen' }]),
    [GLOBAL_RULES_STORAGE_KEY]: '{}',
    [EXTERNAL_AI_JUMP_STORAGE_KEY]: '{"enabled":false,"clients":[]}',
  })));
  assert.equal(summary.historyAdded, 1);
  assert.deepEqual(summary.failedItems, []);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(loadDivinationRecords().map(({ id }) => id), ['restored']);
  assert.ok(events.includes(GLOBAL_RULES_CHANGED_EVENT));
  assert.ok(events.includes(EXTERNAL_AI_JUMP_CHANGED_EVENT));
  assert.ok(events.includes(CASES_STORE_EVENT));
  assert.ok(events.includes(HISTORY_RECORDS_EVENT));
});

test('户型图导出限制像素与最长边，延迟释放下载地址', async (t) => {
  const timers: Array<{ cleanup: () => void; delay: number }> = [];
  const drawn: Array<[number, number]> = [];
  const revoked = t.mock.method(URL, 'revokeObjectURL', () => {});
  let downloadClicks = 0;
  stubProperty(t, globalThis, 'window', {
    setTimeout: (cleanup: () => void, delay: number) => timers.push({ cleanup, delay }),
  });
  stubProperty(t, globalThis, 'document', {
    body: { appendChild() {} },
    createElement(tag: string) {
      if (tag === 'a') return { click() { downloadClicks++; }, remove() {} };
      assert.equal(tag, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: (_image: unknown, _x: number, _y: number, width: number, height: number) => drawn.push([width, height]),
        }),
        toBlob(callback: (blob: Blob) => void) {
          assert.deepEqual(drawn.at(-1), [this.width, this.height]);
          callback(new Blob(['PNG']));
        },
      };
    },
  });
  type ExportOptions = Parameters<typeof exportFloorPlanCanvas>[0];
  for (const [naturalWidth, naturalHeight] of [[5712, 4284], [4096, 4096], [320, 240]]) {
    await exportFloorPlanCanvas({
      imageUrl: 'floor.png', profileName: 'Floor',
      floorPlan: {} as ExportOptions['floorPlan'],
      compassSvg: {} as SVGSVGElement, compassRotation: 0, markerReportMap: new Map(),
      loadImage: async () => ({ naturalWidth, naturalHeight }) as HTMLImageElement,
    });
    const [width, height] = drawn.at(-1)!;
    assert.ok(Math.max(width, height) <= 4096);
    assert.ok(width * height <= 16_000_000);
  }
  assert.deepEqual(drawn, [[4096, 3072], [4000, 4000], [320, 240]]);
  assert.equal(downloadClicks, 3);
  assert.equal(revoked.mock.callCount(), 0);
  assert.deepEqual(timers.map(({ delay }) => delay), [30_000, 30_000, 30_000]);
  for (const { cleanup } of timers) cleanup();
  assert.equal(revoked.mock.callCount(), 3);
});

function findElement<T>(node: ReactNode, select: (props: Record<string, unknown>) => T | undefined): T | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElement(child, select);
      if (match !== undefined) return match;
    }
  } else if (isValidElement<Record<string, unknown>>(node)) {
    return select(node.props) ?? findElement(node.props.children as ReactNode, select);
  }
  return undefined;
}

test('周易查询只发布最新响应，组件卸载后忽略异步错误', async (t) => {
  const state: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups: Array<() => void> = [];
  const pending: Array<PromiseWithResolvers<unknown>> = [];
  let cursor = 0;
  let updates = 0;
  function useEffect(mount: () => void | (() => void)) {
    if (state.length > cursor++) return;
    effects.push(() => {
      const cleanup = mount();
      if (cleanup) cleanups.push(cleanup);
    });
    state.push(undefined);
  }
  mockModule(t, '/ZhouyiLookupPanel.tsx', {
    react: () => ({
      useState<T>(initial: T | (() => T)) {
        const index = cursor++;
        if (index === state.length) state.push(typeof initial === 'function' ? (initial as () => T)() : initial);
        return [state[index], (value: T) => { updates++; state[index] = value; }];
      },
      useCallback: (callback: () => void) => callback,
      useEffect,
      useLayoutEffect: useEffect,
    }),
    '../../workers/calc-runner': () => ({
      runCalculateInBackground: () => {
        const request = Promise.withResolvers<unknown>();
        pending.push(request);
        return request.promise;
      },
    }),
  });
  const { ZhouyiLookupPanel } = await import('../src/app/components/ZhouyiLookupPanel');
  const render = () => {
    cursor = 0;
    const view = ZhouyiLookupPanel({});
    for (const run of effects.splice(0)) run();
    return view;
  };
  const findQuery = (view: ReactNode) => findElement(view, (props) => props.variant === 'primary' ? props : undefined)!;
  const runQuery = findQuery(render()).onClick as () => void;
  assert.equal(pending.length, 1);
  runQuery();
  runQuery();
  assert.equal(pending.length, 3);

  pending[1]!.reject(new Error('stale error'));
  await Promise.resolve();
  assert.equal(findQuery(render()).disabled, true);
  pending[2]!.resolve({ prompt: { text: 'latest result' } });
  await Promise.resolve();
  assert.equal(findQuery(render()).disabled, false);
  pending[0]!.resolve({ prompt: { text: 'stale result' } });
  await Promise.resolve();
  assert.equal(findElement(render(), (props) => typeof props.text === 'string' ? props.text : undefined), 'latest result');

  runQuery();
  for (const cleanup of cleanups) cleanup();
  const updatesAtUnmount = updates;
  pending[3]!.reject(new Error('unmounted error'));
  await Promise.resolve();
  assert.equal(updates, updatesAtUnmount);
});
